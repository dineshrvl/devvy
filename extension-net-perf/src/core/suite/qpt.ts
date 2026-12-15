/**
 * Reading QPT YAML into a Suite. Compatible with QPT's files as they are, with its gaps closed:
 *  - k6_tests / jmeter_tests run without `tool:` (QPT skipped them silently);
 *  - a step's `agent:` may be a name or a weighted map { us-east: { weight: 60, concurrency: 300 } };
 *  - workflow `concurrency` (users per step when `threads` is not set), `iteration_config.delay_between`
 *    (think time) and `monitoring.influxdb` (live metrics) do what QPT's docs say;
 *  - convention over configuration: a step without code runs `def <step name>(context)` from
 *    performance_scripts.py, or agent_scripts/<step name>.py, next to the YAML (then the working folder);
 *  - missing files are errors, never an empty script; string priorities are accepted (and not needed);
 *  - workflow tags come from a comment on the workflow's own line only (`login_flow: # sanity, load`).
 * Keys that do nothing here are listed in suite.notes, so nothing is ignored silently.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as yaml from 'js-yaml';
import type { AgentShare, HttpCall, Step, Suite, TemporalCall, Workflow } from './model';

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const int = (x: unknown, d: number, min = 1) => { const n = Math.round(Number(x)); return Number.isFinite(n) && n >= min ? n : d; };
const str = (x: unknown, d = '') => (x === undefined || x === null ? d : String(x));

export class SuiteError extends Error {}

/** Tags from a comment on a workflow key's line: `  load_eu: # sanity, load` → { load_eu: [sanity, load] }. */
export function inlineTags(text: string, keys: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const lines = text.split('\n');
  let inWorkflows = false, indent = -1;
  for (const line of lines) {
    if (/^workflows\s*:/.test(line)) { inWorkflows = true; indent = -1; continue; }
    if (/^\S/.test(line)) { inWorkflows = false; continue; }
    if (!inWorkflows) continue;
    const m = /^(\s+)([\w.-]+)\s*:\s*#\s*(.+)$/.exec(line);
    const lead = /^(\s*)\S/.exec(line)?.[1].length ?? 0;
    if (indent < 0 && line.trim() && !line.trim().startsWith('#')) indent = lead;
    if (m && m[1].length === indent && keys.includes(m[2])) out[m[2]] = m[3].split(',').map((t) => t.trim().toLowerCase()).filter((t) => /^[\w.-]+$/.test(t));
  }
  return out;
}

function headersOf(x: unknown): Record<string, string> {
  const h: Record<string, string> = {};
  if (isObj(x)) for (const [k, v] of Object.entries(x)) h[k] = str(v);
  return h;
}

function callsOf(list: unknown, fallbackName: string): HttpCall[] {
  const arr = Array.isArray(list) ? list : [];
  return arr.filter(isObj).filter((s) => s.url).map((s, i) => ({ name: str(s.name, `${fallbackName} ${i + 1}`), url: str(s.url), method: str(s.method, 'GET').toUpperCase(), headers: headersOf(s.headers), ...(s.body !== undefined ? { body: s.body } : {}) }));
}

function agentsOf(x: unknown, where: string, notes: string[]): Record<string, AgentShare> {
  if (x === undefined || x === null || x === '' || x === 'local') return {};
  if (typeof x === 'string') return { [x]: { weight: 1 } };
  if (Array.isArray(x)) return Object.fromEntries(x.map((a) => [str(a), { weight: 1 }]));
  if (isObj(x)) {
    const out: Record<string, AgentShare> = {};
    for (const [k, v] of Object.entries(x)) {
      const o = isObj(v) ? v : { weight: v };
      if (o.ramp_up !== undefined) notes.push(`${where}: agent ${k} ramp_up is not used yet.`);
      out[k] = { weight: Number(o.weight) > 0 ? Number(o.weight) : 1, ...(o.concurrency !== undefined ? { concurrency: int(o.concurrency, 1) } : {}) };
    }
    return out;
  }
  throw new SuiteError(`${where}: agent must be a name or a map of names to weights.`);
}

/** The file, relative to the YAML's folder or one of its parents (a project root), then the working folder. */
function findFile(rel: string, dir: string): string | undefined {
  const bases: string[] = [];
  for (let d = dir, i = 0; i < 4; i++) { bases.push(d); const up = path.dirname(d); if (up === d) break; d = up; }
  bases.push(process.cwd());
  for (const base of bases) { const p = path.resolve(base, rel); if (fs.existsSync(p) && fs.statSync(p).isFile()) return p; }
  return undefined;
}

const KNOWN_STEP = new Set(['protos', 'proto_file', 'address', 'namespace', 'workflow', 'workflow_type', 'task_queue', 'input', 'tls', 'wait_for_result', 'details', 'workflow_timeout', 'id_prefix', 'retries', 'retry_policy', 'parallel', 'skip_on_failure', 'name', 'action', 'agent', 'iterations', 'threads', 'group', 'url', 'method', 'body', 'headers', 'k6_config', 'jmeter_config', 'k6_script_file', 'jmx_file', 'code', 'code_file', 'context', 'tags', 'timeout', 'priority', 'iteration_config', 'concurrency', 'language', 'think_time', 'wait_for', 'description']);

/* ---------- the short form ---------- */

const METHOD_LINE = /^\s*(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)(?:\s+([\s\S]+))?$/i;

/** "us-east=60, eu-west=40" or "us-east" → an agent map. */
function agentShorthand(x: unknown): unknown {
  if (typeof x !== 'string' || !/[=:,]/.test(x)) return x;
  const out: Obj = {};
  for (const part of x.split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = /^([\w.-]+)\s*(?:[=:]\s*(\d+(?:\.\d+)?)%?)?$/.exec(part);
    if (!m) throw new SuiteError(`"on: ${x}": use names with shares, like us-east=60, eu-west=40.`);
    out[m[1]] = { weight: m[2] ? Number(m[2]) : 1 };
  }
  return out;
}

function nameOfCall(method: string, url: string): string {
  try { const u = new URL(url); return `${method.toUpperCase()} ${u.pathname}${u.search ? '?…' : ''}`; } catch { return `${method.toUpperCase()} ${url}`; }
}

/**
 * Short steps, expanded to the long form:
 *   - GET https://host/path                    an api_call (name: "GET /path")
 *   - POST https://host/login {"user": "ann"}  with a JSON (or text) body
 *   - { request: "GET https://…", users: 5, repeat: 3, on: "us-east=60, eu-west=40", wait: 1 }
 *   - { run: file.k6.js | plan.jmx | step.py | step.sh }
 *   - { python: warm_cache }                   def warm_cache(context) in performance_scripts.py
 *   - { browser: https://app/ , wait_for: "#main" }
 *   - { parallel: [ …steps… ] }                these steps at the same time
 */
export function expandSteps(list: unknown[], where: string): Obj[] {
  const out: Obj[] = [];
  let g = 0;
  for (const item of list) {
    if (isObj(item) && Array.isArray(item.parallel)) {
      g++;
      for (const x of expandSteps(item.parallel, where)) out.push({ ...x, group: x.group ?? `parallel-${g}` });
      continue;
    }
    out.push(expandStep(item, where));
  }
  return out;
}

function expandStep(item: unknown, where: string): Obj {
  if (typeof item === 'string') item = { request: item };
  if (!isObj(item)) throw new SuiteError(`${where}: a step must be a line like "GET https://…" or a map.`);
  const o: Obj = { ...item };
  const alias = (from: string, to: string) => { if (o[from] !== undefined && o[to] === undefined) { o[to] = o[from]; delete o[from]; } };
  alias('users', 'threads'); alias('repeat', 'iterations'); alias('on', 'agent'); alias('wait', 'think_time');
  if (o.agent !== undefined) o.agent = agentShorthand(o.agent);
  if (typeof o.request === 'string') {
    const m = METHOD_LINE.exec(o.request);
    if (!m) throw new SuiteError(`${where}: "${o.request}" should look like GET https://host/path (optionally a body after the URL).`);
    o.action ??= 'api_call'; o.method ??= m[1].toUpperCase(); o.url ??= m[2];
    if (m[3] !== undefined && o.body === undefined) { const b = m[3].trim(); try { o.body = JSON.parse(b); } catch { o.body = b; } }
    o.name ??= nameOfCall(String(o.method), String(o.url));
    delete o.request;
  }
  if (typeof o.run === 'string') {
    const f = o.run;
    if (/\.jmx$/i.test(f)) o.jmx_file ??= f;
    else if (/\.(m?js|ts)$/i.test(f)) o.k6_script_file ??= f;
    else if (/\.py$/i.test(f)) o.code_file ??= f;
    else if (/\.(sh|bash)$/i.test(f)) { o.code_file ??= f; o.language ??= 'shell'; }
    else throw new SuiteError(`${where}: run: ${f} should be a .js (k6), .jmx, .py or .sh file.`);
    o.name ??= f.split(/[\\/]/).pop();
    delete o.run;
  }
  if (typeof o.python === 'string') { o.name ??= o.python; delete o.python; }
  if (typeof o.temporal === 'string') { o.action ??= 'temporal'; o.address ??= o.temporal; delete o.temporal; }
  if (typeof o.browser === 'string') { o.action ??= 'browser'; o.url ??= o.browser; o.name ??= `open ${nameOfCall('GET', String(o.browser)).slice(4)}`; delete o.browser; }
  return o;
}

function stepOf(raw: Obj, wf: string, wfConcurrency: number | undefined, dir: string, notes: string[]): Step {
  const dir0 = dir;
  const name = str(raw.name, 'unnamed_step');
  const where = `${wf} › ${name}`;
  for (const k of Object.keys(raw)) if (!KNOWN_STEP.has(k)) notes.push(`${where}: "${k}" is not used.`);
  if (raw.priority !== undefined) notes.push(`${where}: priority is not needed (steps are not queued).`);
  const ic = isObj(raw.iteration_config) ? raw.iteration_config : {};
  if (ic.fail_on_error !== undefined || ic.track_individual !== undefined) notes.push(`${where}: iteration_config fail_on_error / track_individual are not used (every call is recorded).`);
  const base: Step = {
    name, action: 'api_call', group: raw.group !== undefined ? str(raw.group) : undefined,
    iterations: int(raw.iterations, 1), threads: int(raw.threads ?? raw.concurrency ?? wfConcurrency, 1),
    agents: agentsOf(raw.agent, where, notes), calls: [], thinkTime: Number(ic.delay_between ?? raw.think_time) > 0 ? Number(ic.delay_between ?? raw.think_time) : 0,
    ...(raw.timeout !== undefined ? { timeoutSec: int(raw.timeout, 300) } : {}),
    ...(raw.retries !== undefined || isObj(raw.retry_policy) ? { retries: int(raw.retries ?? (raw.retry_policy as Obj).max_attempts, 1) } : {}),
    tags: isObj(raw.tags) ? Object.fromEntries(Object.entries(raw.tags).map(([k, v]) => [k, str(v)])) : {},
  };
  const action = str(raw.action, 'custom');
  const file = (key: string) => {
    const rel = str(raw[key]);
    const p = findFile(rel, dir);
    if (!p) throw new SuiteError(`${where}: ${key} ${rel} was not found (looked next to the YAML and in the working folder).`);
    return p;
  };
  if (raw.k6_script_file) return { ...base, action: 'k6_script', file: file('k6_script_file') };
  if (raw.jmx_file) return { ...base, action: 'jmeter_test', file: file('jmx_file') };
  switch (action) {
    case 'api_call':
      if (!raw.url) throw new SuiteError(`${where}: api_call needs a url.`);
      return { ...base, calls: [{ name, url: str(raw.url), method: str(raw.method, 'GET').toUpperCase(), headers: headersOf(raw.headers), ...(raw.body !== undefined ? { body: raw.body } : {}) }] };
    case 'k6_test': {
      const k = isObj(raw.k6_config) ? raw.k6_config : {};
      const calls = callsOf(k.scenarios, name);
      if (!calls.length && raw.url) calls.push({ name, url: str(raw.url), method: str(raw.method, 'GET').toUpperCase(), headers: headersOf(raw.headers) });
      if (!calls.length) throw new SuiteError(`${where}: k6_test needs k6_config.scenarios (or k6_script_file).`);
      const opts = isObj(k.options) ? { ...k.options } : {};
      for (const key of ['vus', 'duration', 'stages', 'iterations'] as const) if (k[key] !== undefined && opts[key] === undefined) { opts[key] = k[key]; notes.push(`${where}: k6_config.${key} read as k6_config.options.${key}.`); }
      return { ...base, action: 'k6_test', calls, k6Options: opts };
    }
    case 'jmeter_test': {
      const j = isObj(raw.jmeter_config) ? raw.jmeter_config : {};
      const tg = isObj(j.thread_group_config) ? j.thread_group_config : {};
      const calls = callsOf(j.scenarios, name);
      if (!calls.length) throw new SuiteError(`${where}: jmeter_test needs jmeter_config.scenarios (or jmx_file).`);
      if (tg.ramp_time !== undefined) notes.push(`${where}: ramp_time is not used yet; all threads start together.`);
      return { ...base, action: 'api_call', calls, threads: int(tg.num_threads ?? tg.threads, base.threads), iterations: int(tg.loops, base.iterations) };
    }
    case 'temporal': {
      const address = str(raw.address);
      if (!/^[\w.-]+:\d{1,5}$/.test(address)) throw new SuiteError(`${where}: temporal needs the frontend address as host:port (e.g. localhost:7233).`);
      const workflow = str(raw.workflow ?? raw.workflow_type);
      if (!workflow) throw new SuiteError(`${where}: temporal needs workflow: the workflow type to start.`);
      const taskQueue = str(raw.task_queue);
      if (!taskQueue) throw new SuiteError(`${where}: temporal needs task_queue: the queue your workers poll.`);
      const t: TemporalCall = { address, namespace: str(raw.namespace, 'default'), workflow, taskQueue, ...(raw.input !== undefined ? { input: raw.input } : {}), tls: raw.tls === true, waitForResult: raw.wait_for_result !== false, details: raw.details !== false, timeoutSec: int(raw.workflow_timeout, 300), idPrefix: str(raw.id_prefix, 'dmeter') };
      if (raw.protos !== undefined) {
        const rel = str(raw.protos);
        const dir = [dir0, process.cwd()].map((b) => path.resolve(b, rel)).find((p) => fs.existsSync(p) && fs.statSync(p).isDirectory());
        if (!dir) throw new SuiteError(`${where}: protos ${rel} is not a folder (Temporal's .proto files, from github.com/temporalio/api).`);
        const file = str(raw.proto_file, 'temporal/api/workflowservice/v1/service.proto');
        if (!fs.existsSync(path.join(dir, file))) throw new SuiteError(`${where}: ${file} is not in ${rel}.`);
        t.protos = { dir, file };
      }
      if (!/^[\w.-]{1,40}$/.test(t.idPrefix)) throw new SuiteError(`${where}: id_prefix may use letters, digits, dots and dashes only.`);
      return { ...base, name: str(raw.name, `${workflow}`), action: 'temporal', temporal: t };
    }
    case 'browser':
    case 'navigate':
      if (!raw.url) throw new SuiteError(`${where}: a browser step needs a url.`);
      return { ...base, action: 'browser', page: { url: str(raw.url), ...(raw.wait_for ? { waitFor: str(raw.wait_for) } : {}) } };
    default: {
      // Python: inline code, a code file, or by convention from the step name.
      const context = isObj(raw.context) ? raw.context : {};
      if (raw.code) return { ...base, action: 'python', code: str(raw.code), context };
      if (raw.code_file) {
        const p = file('code_file');
        const lang = str(raw.language, /\.(sh|bash)$/i.test(p) ? 'shell' : 'python');
        if (lang !== 'python' && lang !== 'shell' && lang !== 'bash') throw new SuiteError(`${where}: code files can be Python or shell (language: ${lang}).`);
        return { ...base, action: lang === 'python' ? 'python' : 'shell', file: p, context };
      }
      const conv = findFile('performance_scripts.py', dir);
      if (conv && new RegExp(`^(async\\s+)?def\\s+${name.replace(/[^\w]/g, '')}\\s*\\(`, 'm').test(fs.readFileSync(conv, 'utf8'))) return { ...base, action: 'python', file: conv, func: name, context };
      const own = findFile(path.join('agent_scripts', `${name}.py`), dir);
      if (own) return { ...base, action: 'python', file: own, context };
      throw new SuiteError(`${where}: nothing to run. Give it an action (api_call, k6_test, jmeter_test, browser), code, code_file, or a def ${name}(context) in performance_scripts.py.`);
    }
  }
}

/** Top-level keys repeated in one file (YAML keeps only the last): each block read on its own. */
function blocksOf(text: string, key: string): string[] {
  const lines = text.split('\n');
  const starts = lines.map((l, i) => (new RegExp(`^${key}\\s*:`).test(l) ? i : -1)).filter((i) => i >= 0);
  return starts.map((st) => { let e = st + 1; while (e < lines.length && !/^\S/.test(lines[e]) || (e < lines.length && /^#/.test(lines[e]))) e++; return lines.slice(st, e).join('\n'); });
}

function temporalWorkflows(text: string, doc: Obj, notes: string[]): Obj {
  const blocks = blocksOf(text, 'temporal');
  if (blocks.length <= 1) return isObj(doc.temporal) && isObj(doc.temporal.workflows) ? doc.temporal.workflows : {};
  notes.push(`temporal: the file has ${blocks.length} temporal sections; all of them are read (YAML alone would keep only the last).`);
  const out: Obj = {};
  for (const b of blocks) { try { const d = yaml.load(b, { json: true }); if (isObj(d) && isObj(d.temporal) && isObj(d.temporal.workflows)) Object.assign(out, d.temporal.workflows); } catch { /* reported by the full parse */ } }
  return out;
}

/**
 * Request lines are written as they read (`- POST https://h/login {"user": "ann"}`), which YAML alone would
 * take as a mapping: such lines are quoted before parsing. Quoted lines and other YAML are left as they are.
 */
export function quoteRequestLines(text: string): string {
  return text.split('\n').map((line) => {
    const m = /^(\s*-\s+|\s*(?:-\s+)?request:\s+)((?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\S.*?)\s*(#[^"'{}]*)?$/i.exec(line);
    return m ? `${m[1]}${JSON.stringify(m[2])}${m[3] ? ` ${m[3]}` : ''}` : line;
  }).join('\n');
}

export function loadQpt(text: string, file: string): Suite {
  let doc: unknown;
  text = quoteRequestLines(text);
  try { doc = yaml.load(text, { json: true }); } catch (e) { throw new SuiteError(`Not valid YAML: ${(e as Error).message}`); }
  if (!isObj(doc)) throw new SuiteError('The file has no test definition.');
  const dir = path.dirname(path.resolve(file));
  const notes: string[] = [];
  const info = isObj(doc.test_info) ? doc.test_info : {};
  const rep = isObj(doc.reporting) ? doc.reporting : {};
  const include = Array.isArray(rep.include) ? rep.include.map(String) : ['playwright', 'k6', 'jmeter'];
  const workflows: Workflow[] = [];
  const thresholds: Suite['thresholds'] = [];
  const addThresholds = (o: unknown) => { if (isObj(o)) for (const [metric, list] of Object.entries(o)) for (const x of Array.isArray(list) ? list : [list]) { const expr = typeof x === 'string' ? x : isObj(x) ? str(x.threshold) : ''; if (expr) thresholds.push({ metric, expr }); } };

  if (isObj(doc.k6_tests) && include.includes('k6')) for (const [key, t] of Object.entries(doc.k6_tests)) {
    if (!isObj(t)) continue;
    const calls = callsOf(t.scenarios, key);
    if (!calls.length) throw new SuiteError(`k6_tests.${key}: needs scenarios with a url.`);
    const options: Obj = { vus: 10, duration: '30s', ...(isObj(t.options) ? t.options : {}) };
    if (!isObj(t.options) || !('thresholds' in t.options)) options.thresholds = { http_req_duration: ['p(95)<500'], http_req_failed: ['rate<0.01'] };
    addThresholds(options.thresholds);
    delete (options as Obj).thresholds;
    workflows.push({ key, name: key, tags: [], iterations: 1, steps: [{ name: key, action: 'k6_test', iterations: 1, threads: 1, agents: agentsOf(t.agent, `k6_tests.${key}`, notes), calls, k6Options: options, thinkTime: t.think_time !== undefined ? Number(t.think_time) : 1, tags: {} }] });
  }
  if (isObj(doc.jmeter_tests) && include.includes('jmeter')) for (const [key, t] of Object.entries(doc.jmeter_tests)) {
    if (!isObj(t)) continue;
    const tg = isObj(t.thread_group_config) ? t.thread_group_config : {};
    if (t.jmx_file) { const p = findFile(str(t.jmx_file), dir); if (!p) throw new SuiteError(`jmeter_tests.${key}: ${str(t.jmx_file)} was not found.`); workflows.push({ key, name: key, tags: [], iterations: 1, steps: [{ name: key, action: 'jmeter_test', file: p, iterations: 1, threads: 1, agents: agentsOf(t.agent, key, notes), calls: [], thinkTime: 0, tags: {} }] }); continue; }
    const calls = callsOf(t.scenarios, key);
    if (!calls.length) throw new SuiteError(`jmeter_tests.${key}: needs scenarios with a url (or jmx_file).`);
    if (tg.ramp_time !== undefined || tg.duration !== undefined) notes.push(`jmeter_tests.${key}: ramp_time and duration are not used yet; loops sets the length (as in QPT).`);
    const threads = int(tg.num_threads, 10);
    workflows.push({ key, name: key, tags: [], iterations: int(tg.loops, 1), steps: calls.map((c) => ({ name: c.name, action: 'api_call' as const, iterations: 1, threads, agents: agentsOf(t.agent, key, notes), calls: [c], thinkTime: 0, tags: {} })) });
  }
  if (doc.ui_tests !== undefined && include.includes('playwright')) {
    const ui = isObj(doc.ui_tests) ? doc.ui_tests : {};
    for (const [key, list] of Object.entries(ui)) {
      const steps: Step[] = [];
      for (const item of Array.isArray(list) ? list : []) {
        if (!isObj(item)) continue;
        for (const [act, cfgRaw] of Object.entries(item)) {
          const c = isObj(cfgRaw) ? cfgRaw : {};
          const pc = isObj(c.performance_config) && isObj(c.performance_config.ui) ? c.performance_config.ui : {};
          if (act === 'measure_page_load') steps.push({ name: str(c.name, str(c.url)), action: 'browser', page: { url: str(c.url) }, iterations: int(c.iterations ?? pc.iterations, 1), threads: int(pc.concurrent_users, 1), agents: {}, calls: [], thinkTime: 0, tags: {} });
          else if (act === 'measure_request' || act === 'measure_concurrent') steps.push({ name: str(c.name, str(c.url)), action: 'api_call', calls: [{ name: str(c.name, str(c.url)), url: str(c.url), method: str(c.method, 'GET').toUpperCase(), headers: headersOf(c.headers), ...(c.body !== undefined ? { body: c.body } : {}) }], iterations: int(c.iterations, 1), threads: int(c.concurrent_users, 1), agents: {}, thinkTime: 0, tags: {} });
          else notes.push(`ui_tests.${key}: ${act} is not known.`);
        }
      }
      if (steps.length) workflows.push({ key: `ui_${key}`, name: key, tags: [], iterations: 1, steps });
    }
  }
  if (Array.isArray(doc.steps)) {
    // The shortest suite: steps at the top level (with users / repeat / on), one workflow named after the test.
    const key = str(doc.name ?? info.test_suite_name, path.basename(file).replace(/\.(suite|dmeter)?\.?ya?ml$/i, '') || 'test');
    const steps = expandSteps(doc.steps, key).map((x) => ({ ...x, ...(doc.on !== undefined && x.agent === undefined ? { agent: agentShorthand(doc.on) } : {}) }));
    const conc = doc.users ?? doc.concurrency;
    workflows.push({ key, name: key, tags: Array.isArray(doc.tags) ? doc.tags.map(String) : [], iterations: int(doc.repeat ?? doc.iterations, 1), steps: steps.map((x) => stepOf(x, key, conc === undefined ? undefined : int(conc, 1), dir, notes)) });
  }
  if (isObj(doc.workflows)) {
    const tags = inlineTags(text, Object.keys(doc.workflows));
    for (const [key, w] of Object.entries(doc.workflows)) {
      if (!isObj(w)) continue;
      const steps = expandSteps(Array.isArray(w.steps) ? w.steps : [], `workflows.${key}`);
      if (!steps.length) throw new SuiteError(`workflows.${key}: has no steps.`);
      if (w.users !== undefined && w.concurrency === undefined) w.concurrency = w.users;
      if (w.repeat !== undefined && w.iterations === undefined) w.iterations = w.repeat;
      for (const k of ['description', 'aggregator']) if (w[k] !== undefined && k !== 'description') notes.push(`workflows.${key}: ${k} is not used.`);
      const conc = w.concurrency ?? w.concurrent_users;
      workflows.push({ key, name: str(w.name, key), group: w.group !== undefined ? str(w.group) : undefined, tags: tags[key] ?? (Array.isArray(w.tags) ? w.tags.map(String) : []), iterations: int(w.iterations, 1), steps: steps.map((s) => stepOf(s, key, conc === undefined ? undefined : int(conc, 1), dir, notes)) });
    }
  }

  const agents: Suite['agents'] = {};
  if (isObj(doc.agents)) for (const [k, a] of Object.entries(doc.agents)) {
    const o = isObj(a) ? a : {};
    const meta = isObj(o.metadata) ? o.metadata : {};
    agents[k] = { name: k, ...(o.endpoint ? { endpoint: str(o.endpoint) } : {}), labels: [meta.region, ...(Array.isArray(meta.capabilities) ? meta.capabilities : [])].filter(Boolean).map(String) };
    if (o.endpoint) notes.push(`agents.${k}: runs on the load node named or labelled "${k}" over SSH; the HTTP endpoint is not used.`);
  }
  const outputs: string[] = [];
  const mon = isObj(doc.monitoring) && isObj(doc.monitoring.influxdb) ? doc.monitoring.influxdb : undefined;
  if (mon && mon.enabled !== false && mon.url) outputs.push(`influxdb=${str(mon.url).replace(/\/$/, '')}/${str(mon.database, 'k6')}`);
  else if (process.env.INFLUXDB_URL) outputs.push(`influxdb=${process.env.INFLUXDB_URL.replace(/\/$/, '')}/${process.env.INFLUXDB_DB ?? 'k6'}`);
  addThresholds(doc.thresholds);
  // Temporal workflows: activities in order (adjacent `parallel: true` ones together), with retries.
  const temporal = temporalWorkflows(text, doc, notes);
  for (const [key, t] of Object.entries(temporal)) {
    if (!isObj(t)) continue;
    const acts = (Array.isArray(t.activities) ? t.activities : []).filter(isObj);
    let g = 0;
    const steps = acts.map((a, i) => {
      const prevParallel = i > 0 && acts[i - 1].parallel === true;
      if (!(a.parallel === true && prevParallel)) g++;
      return stepOf({ ...a, ...(a.parallel === true ? { group: `p${g}` } : {}) }, `temporal.${key}`, undefined, dir, notes);
    });
    if (steps.length) workflows.push({ key, name: key, tags: ['temporal'], iterations: 1, steps });
    if (t.signals !== undefined) notes.push(`temporal.${key}: signals are not used.`);
  }
  if (Object.keys(temporal).length) notes.push('temporal: activities run as workflow steps, in order, with retries; resuming a stopped run is not supported yet.');
  if (!workflows.length) throw new SuiteError('Nothing to run: no k6_tests, jmeter_tests, ui_tests, workflows or temporal workflows.');
  if (info.execution_mode !== undefined) notes.push('test_info.execution_mode: not needed (every node runs its share and streams results live).');

  return {
    name: str(info.test_suite_name ?? doc.name, path.basename(file).replace(/\.ya?ml$/i, '')), dir, workflows, agents, thresholds, outputs,
    report: { ...(rep.output_dir ? { dir: str(rep.output_dir) } : {}), ...(rep.report_name ? { name: str(rep.report_name) } : {}) },
    notes: [...new Set(notes)],
  };
}
