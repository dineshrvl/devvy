/**
 * The Test Plan tree → a k6 script. Thread Groups become k6 scenarios (closed model: per-VU iterations or
 * ramping VUs; arrivals: arrival-rate executors), setUp/tearDown Thread Groups run in k6's setup() and
 * teardown(), and each element becomes a call into the embedded Dmeter runtime, with JMeter's scoping rules
 * (config, pre-processors, timers, post-processors and assertions apply to the samplers in their scope).
 * Pure: no file access; the caller passes CSV and include contents' names and reads files itself.
 */
import RUNTIME from './runtime.k6.js?raw';
import { TYPE } from './catalog';
import { bool, enabledChildren, rows, str, walk, type PlanNode } from './model';

export const PLAN_MARK = '// dmeter-plan: ';

export interface PlanGenOptions {
  /** Plans of Include Controllers, by the path written in them. */
  includes?: Record<string, PlanNode>;
  /** How a data file (CSV, upload, proto) is named in the script; default: as written in the plan. */
  fileName?: (path: string) => string;
  /** Results tree: override the plan's View Results Tree settings. */
  record?: { max: number; maxBody: number; errorsOnly: boolean; debug: boolean; vus?: number };
  /** Properties (like JMeter's -J): read with ${__P(name)}. */
  properties?: Record<string, string>;
}

export interface PlanScript {
  script: string;
  /** Files the script opens (paths as written in the plan): copy them next to the script to run it elsewhere. */
  files: string[];
  warnings: string[];
  /** Hosts the plan reaches, for the safety check (placeholders filled from the plan's variables). */
  hosts: string[];
  /** Peak users over all thread groups and the longest planned duration (s, 0 if bounded by loops only). */
  shape: { vus: number; seconds: number; iterations: number };
  scenarios: string[];
}

const J = (v: unknown) => JSON.stringify(v);
const ident = (s: string, i: number) => `${s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'group'}_${i}`;
const num = (s: string, d: number) => { const n = Number(s.trim()); return s.trim() !== '' && Number.isFinite(n) ? n : d; };

interface Scope {
  defaults: PlanNode[]; headers: PlanNode[]; auth: PlanNode[]; jar: string | null;
  pre: PlanNode[]; timers: PlanNode[]; post: PlanNode[]; assertions: PlanNode[];
}
const emptyScope = (): Scope => ({ defaults: [], headers: [], auth: [], jar: null, pre: [], timers: [], post: [], assertions: [] });

class Gen {
  warnings: string[] = [];
  files = new Set<string>();
  init: string[] = [];
  ids = 0;
  usesGrpc = false;
  usesWs = false;
  depth = 0;
  constructor(public plan: PlanNode, public o: PlanGenOptions) {}

  warn(n: PlanNode, msg: string) { const w = `${n.name}: ${msg}`; if (!this.warnings.includes(w)) this.warnings.push(w); }
  id(prefix: string) { return `${prefix}${this.ids++}`; }
  file(path: string) { this.files.add(path); return this.o.fileName ? this.o.fileName(path) : path; }

  /** A JavaScript snippet as a function of the JMeter-style objects. */
  fn(n: PlanNode): string | null {
    const lang = str(n.props.language) || 'javascript';
    if (lang !== 'javascript') { this.warn(n, `${lang} scripts run in JMeter only; Dmeter skips it (rewrite it in JavaScript to run it on k6).`); return null; }
    const name = this.id('js');
    this.init.push(`// ${n.name.replace(/[\r\n]+/g, ' ')}\nconst ${name} = function (o) {\n  const { vars, props, log, prev, ctx, Parameters, args, SampleResult, AssertionResult, OUT, sampler } = o;\n${str(n.props.script).split('\n').map((l) => `  ${l}`).join('\n')}\n};`);
    return name;
  }

  scopeWith(parent: Scope, kids: PlanNode[]): Scope {
    const s: Scope = { ...parent, defaults: [...parent.defaults], headers: [...parent.headers], auth: [...parent.auth], pre: [...parent.pre], timers: [...parent.timers], post: [...parent.post], assertions: [...parent.assertions] };
    for (const k of kids) {
      switch (TYPE.get(k.type)?.category) {
        case 'pre': s.pre.push(k); break;
        case 'timer': s.timers.push(k); break;
        case 'post': s.post.push(k); break;
        case 'assertion': s.assertions.push(k); break;
      }
      if (k.type === 'HttpDefaults') s.defaults.unshift(k);
      if (k.type === 'HeaderManager') s.headers.push(k);
      if (k.type === 'AuthManager') s.auth.unshift(k);
      if (k.type === 'CookieManager') s.jar = this.cookieJar(k);
    }
    return s;
  }

  cookieJar(n: PlanNode): string {
    const cached = (n as PlanNode & { _jar?: string })._jar;
    if (cached) return cached;
    const name = this.id('jar');
    (n as PlanNode & { _jar?: string })._jar = name;
    this.init.push(`let ${name} = null;\nfunction ${name}_reset() {\n  ${name} = new http.CookieJar();\n${rows(n.props.cookies).map((c) => `  ${name}.set(${J(`${c.secure ? 'https' : 'http'}://${str(c.domain as string) || 'localhost'}${str(c.path as string) || '/'}`)}, D.sub(${J(str(c.name as string))}), D.sub(${J(str(c.value as string))}), { domain: ${J(str(c.domain as string))}, path: ${J(str(c.path as string) || '/')}, secure: ${c.secure === true} });`).join('\n')}\n}`);
    return name;
  }

  /** Config that runs when its parent starts an iteration: variables, CSV lines, counters, random variables, cookies. */
  configStart(kids: PlanNode[], out: string[], tgLevel: boolean) {
    for (const k of kids) {
      const p = k.props;
      switch (k.type) {
        case 'UserDefinedVariables': if (!tgLevel) out.push(`D.setVars(${J(rows(p.variables).map((r) => [str(r.name as string), str(r.value as string)]))});`); break;
        case 'CsvDataSet': {
          const fname = str(p.filename);
          if (!fname) { this.warn(k, 'no file name.'); break; }
          const v = this.id('csv');
          this.init.push(`const ${v} = new SharedArray(${J(v + ':' + fname)}, () => D.parseCsv(open(${J(this.file(fname))}), ${J(str(p.delimiter) || ',')}, ${bool(p.quotedData)}));`);
          if (str(p.shareMode) === 'shareMode.group') this.warn(k, 'sharing mode "current thread group" runs as "all threads" (k6 shares the file across the test).');
          out.push(`D.csvNext(${J(v)}, ${v}, ${J({ names: str(p.variableNames).split(',').map((x) => x.trim()).filter(Boolean), ignoreFirst: bool(p.ignoreFirstLine), recycle: bool(p.recycle), stopThread: bool(p.stopThread), mode: str(p.shareMode) })});`);
          break;
        }
        case 'Counter': out.push(`D.counter(${J(k.id)}, ${J({ start: str(p.start), incr: str(p.incr), end: str(p.end), format: str(p.format), name: str(p.name), perUser: bool(p.perUser), resetOnIteration: bool(p.resetOnIteration) })});`); break;
        case 'RandomVariable': out.push(`D.randomVar(${J({ name: str(p.variableName), format: str(p.outputFormat), min: str(p.minimumValue), max: str(p.maximumValue) })});`); break;
        case 'CookieManager': if (bool(p.clearEachIteration) || tgLevel) out.push(bool(p.clearEachIteration) ? `${this.cookieJar(k)}_reset();` : `if (!${this.cookieJar(k)}) ${this.cookieJar(k)}_reset();`); break;
      }
    }
  }

  /** The statements of a controller's (or thread group's) children. */
  body(n: PlanNode, parent: Scope, tgLevel = false): string[] {
    const kids = enabledChildren(n);
    const scope = this.scopeWith(parent, kids);
    const out: string[] = [];
    this.configStart(kids, out, tgLevel);
    for (const k of kids) {
      const cat = TYPE.get(k.type)?.category;
      if (cat === 'sampler') out.push(...this.sampler(k, scope));
      else if (cat === 'controller') out.push(...this.controller(k, scope));
    }
    return out;
  }

  block(lines: string[]) { return lines.map((l) => `  ${l}`.replace(/\n/g, '\n  ')); }

  controller(n: PlanNode, scope: Scope): string[] {
    const p = n.props;
    const inner = () => this.block(this.body(n, scope));
    const branches = () => enabledChildren(n).filter((k) => ['sampler', 'controller'].includes(TYPE.get(k.type)?.category ?? ''));
    const sw = (expr: string) => {
      const kids = branches();
      const kidScope = this.scopeWith(scope, enabledChildren(n));
      const cfg: string[] = [];
      this.configStart(enabledChildren(n), cfg, false);
      return [...cfg, `switch (${expr}) {`, ...kids.flatMap((k, i) => [`  case ${i}: {`, ...this.block(this.block(TYPE.get(k.type)?.category === 'sampler' ? this.sampler(k, kidScope) : this.controller(k, kidScope))), '    break;', '  }']), '}'];
    };
    const c = `// ${TYPE.get(n.type)?.label}: ${n.name.replace(/[\r\n]+/g, ' ')}`;
    switch (n.type) {
      case 'SimpleController': return [c, '{', ...inner(), '}'];
      case 'LoopController': return [c, `for (let i = 0, n = D.loopCount(${J(str(p.loops))}); i < n; i++) {`, '  if (!D.loopBody(() => {', ...this.block(inner()), '  })) break;', '}'];
      case 'IfController': return [c, `if (D.ifCond(${J(str(p.condition))}, ${bool(p.useExpression)})) {`, ...inner(), '}'];
      case 'WhileController': return [c, `while (D.whileCond(${J(str(p.condition))})) {`, '  if (!D.loopBody(() => {', ...this.block(inner()), '  })) break;', '}'];
      case 'TransactionController': return [c, `D.tx(${J(n.name)}, ${bool(p.includeTimers)}, () => {`, ...inner(), '});'];
      case 'RandomController': return [c, ...sw(`D.pick(${branches().length})`)];
      case 'InterleaveController': return [c, ...sw(`D.interleave(${J(n.id)}, ${branches().length})`)];
      case 'RandomOrderController': return [c, `for (const k of D.shuffle(${branches().length})) {`, ...this.block(sw('k')), '}'];
      case 'SwitchController': return [c, ...sw(`D.switchIdx(${J(str(p.value))}, ${J(branches().map((k) => k.name))})`)];
      case 'ThroughputController': {
        if (str(p.style) === '0') {
          if (!bool(p.perThread)) this.warn(n, 'total executions are counted per user in Dmeter (k6 users share no memory).');
          return [c, `if (D.total(${J(n.id)}, ${J(str(p.max))})) {`, ...inner(), '}'];
        }
        return [c, `if (D.percent(${J(str(p.percent))})) {`, ...inner(), '}'];
      }
      case 'OnceOnlyController': return [c, `if (D.once(${J(n.id)})) {`, ...inner(), '}'];
      case 'ForEachController': return [c, `for (const v of D.forEachVals(${J(str(p.input))}, ${bool(p.separator)}, ${J(str(p.start))}, ${J(str(p.end))})) {`, `  D.V[D.sub(${J(str(p.output))})] = v;`, '  if (!D.loopBody(() => {', ...this.block(inner()), '  })) break;', '}'];
      case 'ModuleController': {
        const target = this.findModule(str(p.target));
        if (!target) { this.warn(n, `module ${str(p.target) || '(none)'} not found.`); return [`${c} (module not found)`]; }
        if (this.depth > 8) { this.warn(n, 'modules nest too deep (a loop?).'); return [`${c} (too deep)`]; }
        this.depth++;
        const lines = TYPE.get(target.type)?.category === 'sampler' ? this.sampler(target, scope) : this.body(target, scope);
        this.depth--;
        return [`${c} → ${str(p.target)}`, '{', ...this.block(lines), '}'];
      }
      case 'IncludeController': {
        const inc = this.o.includes?.[str(p.path)];
        if (!inc) { this.warn(n, `the file ${str(p.path) || '(none)'} was not loaded.`); return [`${c} (file not loaded)`]; }
        if (this.depth > 8) { this.warn(n, 'includes nest too deep (a loop?).'); return [`${c} (too deep)`]; }
        this.depth++;
        const frag = inc.type === 'TestPlan' ? (inc.children.find((x) => x.type === 'TestFragment' && x.enabled) ?? inc) : inc;
        const lines = this.body(frag, scope);
        this.depth--;
        return [`${c} → ${str(p.path)}`, '{', ...this.block(lines), '}'];
      }
      default: this.warn(n, 'not supported here.'); return [`${c} (not supported)`];
    }
  }

  findModule(path: string): PlanNode | null {
    const parts = path.split('/').map((s) => s.trim()).filter(Boolean);
    if (parts[0] === 'Test Plan' && parts[1] === this.plan.name) parts.shift();
    if (parts[0] === this.plan.name || parts[0] === 'Test Plan') parts.shift();
    let cur: PlanNode | undefined = this.plan;
    for (const part of parts) cur = cur?.children.find((c) => c.name === part);
    return cur && cur !== this.plan ? cur : null;
  }

  sampler(n: PlanNode, parent: Scope): string[] {
    const own = enabledChildren(n);
    const s = this.scopeWith(parent, own);
    const p = n.props;
    const out: string[] = [`// ${TYPE.get(n.type)?.label}: ${n.name.replace(/[\r\n]+/g, ' ')}`, '{'];
    const add = (l: string) => out.push(`  ${l}`);
    const cfg: string[] = [];
    this.configStart(own, cfg, false);
    cfg.forEach(add);
    // Pre-processors, then timers (summed, like JMeter), then the sample.
    for (const pre of s.pre) { const f = this.fn(pre); if (f) add(`D.snippet(${f}, ${J(str(pre.props.parameters))});`); }
    const delays = s.timers.map((t) => {
      const tp = t.props;
      switch (t.type) {
        case 'ConstantTimer': return `D.timer.constant(${J(str(tp.delay))})`;
        case 'UniformRandomTimer': return `D.timer.uniform(${J(str(tp.delay))}, ${J(str(tp.range))})`;
        case 'GaussianRandomTimer': return `D.timer.gaussian(${J(str(tp.delay))}, ${J(str(tp.range))})`;
        case 'PoissonRandomTimer': return `D.timer.poisson(${J(str(tp.delay))}, ${J(str(tp.range))})`;
        case 'ConstantThroughputTimer': return `D.timer.throughput(${J(t.id)}, ${J(str(tp.throughput))}, ${J(str(tp.calcMode))})`;
        default: return '';
      }
    }).filter(Boolean);
    if (delays.length) add(`D.wait(${delays.join(' + ')});`);
    const headers = s.headers.flatMap((h) => rows(h.props.headers).map((r) => [str(r.name as string), str(r.value as string)]));
    const http = () => ({
      defaults: s.defaults.map((d) => ({ protocol: str(d.props.protocol), domain: str(d.props.domain), port: str(d.props.port), path: str(d.props.path), params: rows(d.props.params).map((r) => ({ name: str(r.name as string), value: str(r.value as string), encode: r.encode === true })) })),
      headers, auth: s.auth.flatMap((a) => rows(a.props.auth)).map((r) => ({ url: str(r.url as string), username: str(r.username as string), password: str(r.password as string), mechanism: str(r.mechanism as string) })),
      timeout: str(p.responseTimeout) || s.defaults.map((d) => str(d.props.responseTimeout)).find(Boolean) || '',
    });
    const jar = s.jar ? `, jar: ${s.jar} || (${s.jar}_reset(), ${s.jar})` : ', jar: new http.CookieJar()';
    const opts = (o: object) => `${J(o).slice(0, -1)}${jar}}`;
    switch (n.type) {
      case 'HttpRequest': {
        const files = rows(p.files).filter((f) => str(f.path as string));
        let fileData = '';
        if (files.length) {
          const v = this.id('files');
          this.init.push(`const ${v} = {${files.map((f) => `${J(str(f.path as string))}: open(${J(this.file(str(f.path as string)))}, 'b')`).join(', ')}};`);
          fileData = v;
        }
        const r = { method: str(p.method), protocol: str(p.protocol), domain: str(p.domain), port: str(p.port), path: str(p.path), raw: str(p.bodyMode) === 'raw', body: str(p.body), multipart: bool(p.multipart), followRedirects: p.followRedirects !== false, params: rows(p.params).map((x) => ({ name: str(x.name as string), value: str(x.value as string), encode: x.encode === true })), files: files.map((f) => ({ path: str(f.path as string), param: str(f.param as string), mime: str(f.mime as string) })), ...http() };
        add(`const s = D.http(${J(n.name)}, ${opts(r).slice(0, -1)}${fileData ? `, fileData: ${fileData}` : ''}});`);
        break;
      }
      case 'GraphQLRequest':
        add(`const s = D.graphql(${J(n.name)}, ${opts({ method: str(p.method), protocol: str(p.protocol), domain: str(p.domain), port: str(p.port), path: str(p.path), operationName: str(p.operationName), query: str(p.query), variables: str(p.variables), followRedirects: p.followRedirects !== false, ...http() })});`);
        break;
      case 'SoapRequest':
        add(`const s = D.soap(${J(n.name)}, ${opts({ url: str(p.url), version: str(p.version), action: str(p.action), envelope: str(p.envelope), ...http() })});`);
        break;
      case 'GrpcRequest': {
        this.usesGrpc = true;
        const c = this.id('grpc');
        const protos = str(p.protoFolder).split(',').map((x) => x.trim()).filter(Boolean);
        const imports = str(p.importPaths).split(',').map((x) => x.trim()).filter(Boolean);
        const reflect = p.reflect === true || !protos.length;
        if (!reflect) for (const f of protos) this.file(f);
        this.init.push(`const ${c} = new grpc.Client();${reflect ? '' : `\n${c}.load(${J(imports.map((x) => this.o.fileName ? this.o.fileName(x) : x))}, ${protos.map((f) => J(this.o.fileName ? this.o.fileName(f) : f)).join(', ')});`}\nconst ${c}_state = { connected: false };`);
        add(`const s = D.grpc(${J(n.name)}, ${c}, ${c}_state, ${J({ host: str(p.host), port: str(p.port), method: str(p.method), request: str(p.request), metadata: str(p.metadata), tls: p.tls === true, reflect, deadline: str(p.deadline) })});`);
        break;
      }
      case 'WebSocketRequest':
        this.usesWs = true;
        add(`const s = D.ws(${J(n.name)}, ${J({ url: str(p.url), messages: rows(p.messages).map((m) => ({ send: str(m.send as string), expect: str(m.expect as string) })), headers: [...headers, ...rows(p.headers).map((r) => [str(r.name as string), str(r.value as string)])], sessionSeconds: str(p.sessionSeconds) })});`);
        break;
      case 'JsSampler': {
        const f = this.fn(n);
        if (!f) return [`// ${n.name}: skipped (not JavaScript)`];
        add(`const s = D.js(${J(n.name)}, ${f}, ${J(str(p.parameters))});`);
        break;
      }
      case 'DebugSampler': add(`const s = D.debug(${J(n.name)}, ${p.displayVariables !== false}, ${bool(p.displayProperties)});`); break;
      case 'FlowControlAction': return [`// Flow Control Action: ${n.name.replace(/[\r\n]+/g, ' ')}`, `D.flow(${J(str(p.action))}, ${J(str(p.target))}, ${J(str(p.duration))});`];
      default: this.warn(n, 'this sampler is not supported.'); return [`// ${n.name}: not supported`];
    }
    for (const post of s.post) {
      const q = post.props;
      switch (post.type) {
        case 'JsonExtractor': add(`D.extractJson(s, ${J(str(q.names))}, ${J(str(q.paths))}, ${J(str(q.matchNumbers))}, ${J(str(q.defaults))}, ${bool(q.concat)});`); break;
        case 'RegexExtractor': add(`D.extractRegex(s, ${J(str(q.field))}, ${J(str(q.refname))}, ${J(str(q.regex))}, ${J(str(q.template))}, ${J(str(q.matchNumber))}, ${J(str(q.default))}, ${bool(q.defaultEmpty)});`); break;
        case 'XPathExtractor': add(`D.extractXPath(s, ${J(str(q.refname))}, ${J(str(q.xpath))}, ${J(str(q.matchNumber))}, ${J(str(q.default))});`); break;
        case 'BoundaryExtractor': add(`D.extractBoundary(s, ${J(str(q.field))}, ${J(str(q.refname))}, ${J(str(q.left))}, ${J(str(q.right))}, ${J(str(q.matchNumber))}, ${J(str(q.default))}, ${bool(q.defaultEmpty)});`); break;
        case 'JsPostProcessor': { const f = this.fn(post); if (f) add(`D.jsPost(s, ${f}, ${J(str(q.parameters))});`); break; }
      }
    }
    for (const a of s.assertions) {
      const q = a.props;
      switch (a.type) {
        case 'ResponseAssertion': add(`D.assertResponse(s, ${J(a.name)}, ${J({ field: str(q.field), rule: str(q.rule), not: bool(q.not), or: bool(q.or), assumeSuccess: bool(q.assumeSuccess), patterns: rows(q.patterns).map((r) => str(r.value as string)), message: str(q.message) })});`); break;
        case 'JsonAssertion': add(`D.assertJson(s, ${J(a.name)}, ${J({ path: str(q.path), validate: bool(q.validate), regex: bool(q.regex), expected: str(q.expected), expectNull: bool(q.expectNull), invert: bool(q.invert) })});`); break;
        case 'XPathAssertion': add(`D.assertXPath(s, ${J(a.name)}, ${J(str(q.xpath))}, ${bool(q.negate)});`); break;
        case 'DurationAssertion': add(`D.assertDuration(s, ${J(a.name)}, ${J(str(q.duration))});`); break;
        case 'SizeAssertion': add(`D.assertSize(s, ${J(a.name)}, ${J(str(q.field))}, ${num(str(q.operator), 1)}, ${J(str(q.size))});`); break;
        case 'JsAssertion': { const f = this.fn(a); if (f) add(`D.assertJs(s, ${J(a.name)}, ${f}, ${J(str(a.props.parameters))});`); break; }
      }
    }
    add('D.end(s, TG);');
    out.push('}');
    return out;
  }
}

/** The JMeter open-model schedule → k6 ramping-arrival-rate (rates per minute). */
export function openModelStages(schedule: string): { startRate: number; stages: { duration: string; target: number }[] } | null {
  const toSec = (v: string) => {
    let total = 0;
    for (const m of v.matchAll(/(\d+(?:\.\d+)?)\s*(ms|s|sec|m|min|h|hour|d|day)?/gi)) {
      const k = (m[2] ?? 's').toLowerCase();
      total += Number(m[1]) * (k === 'ms' ? 0.001 : k.startsWith('m') ? 60 : k.startsWith('h') ? 3600 : k.startsWith('d') ? 86400 : 1);
    }
    return total;
  };
  const perMin = (v: string) => {
    const m = /^\s*(\d+(?:\.\d+)?)\s*(?:\/\s*(ms|s|sec|m|min|h|hour|d|day))?\s*$/i.exec(v);
    if (!m) return NaN;
    const k = (m[2] ?? 's').toLowerCase();
    return Number(m[1]) * (k === 'ms' ? 60000 : k.startsWith('m') ? 1 : k.startsWith('h') ? 1 / 60 : k.startsWith('d') ? 1 / 1440 : 60);
  };
  const toks = [...schedule.matchAll(/(rate|random_arrivals|even_arrivals|pause)\s*\(([^)]*)\)/gi)].map((m) => ({ k: m[1].toLowerCase(), v: m[2] }));
  if (!toks.length) return null;
  let rate = 0, startRate: number | null = null;
  const stages: { duration: string; target: number }[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.k === 'rate') { rate = perMin(t.v); if (!Number.isFinite(rate)) return null; if (startRate === null) startRate = rate; continue; }
    const secs = Math.max(1, Math.round(toSec(t.v)));
    if (t.k === 'pause') { stages.push({ duration: '0s', target: 0 }, { duration: `${secs}s`, target: 0 }); rate = 0; continue; }
    const next = toks.slice(i + 1).find((x) => x.k === 'rate');
    const target = next && toks.indexOf(next) === i + 1 ? perMin(next.v) : rate;
    if (startRate === null) startRate = rate;
    stages.push({ duration: `${secs}s`, target: Math.round(target) });
  }
  return { startRate: Math.round(startRate ?? 0), stages };
}

const fill1 = (s: string, vars: Record<string, string>, props: Record<string, string>) => s.replace(/\$\{(?:__P\(([^,)]+)(?:,([^)]*))?\)|(\w+))\}/g, (_m, p: string, d: string, v: string) => (v ? vars[v] ?? '' : props[p] ?? d ?? ''));
const fillAll = (s: string, vars: Record<string, string>, props: Record<string, string>) => { for (let i = 0; i < 5 && s.includes('${'); i++) s = fill1(s, vars, props); return s; };

/** Hosts the plan reaches, for the "may you load this host?" check. */
export function hostsOfPlan(plan: PlanNode, propsIn: Record<string, string> = {}): string[] {
  const vars: Record<string, string> = {};
  const props: Record<string, string> = { ...propsIn };
  walk(plan, (n) => {
    if (!n.enabled) return false;
    if (n.type === 'TestPlan' || n.type === 'UserDefinedVariables') for (const r of rows(n.props.variables)) vars[str(r.name as string)] ??= str(r.value as string);
    if (n.type === 'TestPlan') for (const r of rows(n.props.properties)) props[str(r.name as string)] ??= str(r.value as string);
  });
  const fill = (s: string) => fillAll(s, vars, props);
  const out = new Set<string>();
  const host = (u: string) => { try { return new URL(u).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { return ''; } };
  walk(plan, (n) => {
    if (!n.enabled) return false;
    const p = n.props;
    let h = '';
    if (n.type === 'HttpRequest' || n.type === 'GraphQLRequest' || n.type === 'HttpDefaults') {
      const path = fill(str(p.path));
      h = /^\w+:\/\//.test(path) ? host(path) : fill(str(p.domain)).toLowerCase();
    } else if (n.type === 'SoapRequest' || n.type === 'WebSocketRequest') h = host(fill(str(p.url)));
    else if (n.type === 'GrpcRequest') h = fill(str(p.host)).toLowerCase();
    if (h && !h.includes('${')) out.add(h);
  });
  return [...out];
}

/** Generate the k6 script of a plan. */
export function planToK6(plan: PlanNode, o: PlanGenOptions = {}): PlanScript {
  const g = new Gen(plan, o);
  const P = plan.props;
  const groups = enabledChildren(plan).filter((n) => TYPE.get(n.type)?.category === 'threads');
  const main = groups.filter((n) => n.type === 'ThreadGroup' || n.type === 'OpenModelThreadGroup');
  const setups = groups.filter((n) => n.type === 'SetupThreadGroup');
  const teardowns = groups.filter((n) => n.type === 'PostThreadGroup');
  if (!main.length) g.warnings.push('The plan has no enabled Thread Group: nothing will run.');
  if (bool(P.serialize) && main.length > 1) g.warnings.push('"Run Thread Groups consecutively": groups with a duration start one after another; groups bounded by loops only still start together.');
  const rootScope = g.scopeWith(emptyScope(), enabledChildren(plan));
  const listeners: PlanNode[] = [];
  walk(plan, (n) => { if (!n.enabled) return false; if (n.type === 'ViewResultsTree') listeners.push(n); });
  const vrt = listeners[0];
  const record = o.record ?? (bool(P.functionalMode)
    ? { max: 1000, maxBody: 65536, errorsOnly: false, debug: false, vus: 1 }
    : vrt ? { max: num(str(vrt.props.maxSamples), 100), maxBody: num(str(vrt.props.maxBody), 16384), errorsOnly: bool(vrt.props.errorsOnly), debug: bool(vrt.props.debug), vus: 2 } : { max: 0, maxBody: 0, errorsOnly: true, debug: false, vus: 0 });
  const planVars = rows(P.variables).map((r) => [str(r.name as string), str(r.value as string)]);
  const udvs = enabledChildren(plan).filter((n) => n.type === 'UserDefinedVariables').flatMap((n) => rows(n.props.variables).map((r) => [str(r.name as string), str(r.value as string)]));
  const properties: Record<string, string> = { ...Object.fromEntries(rows(P.properties).map((r) => [str(r.name as string), str(r.value as string)])), ...(o.properties ?? {}) };

  const scenarios: Record<string, Record<string, unknown>> = {};
  const fns: string[] = [];
  let vus = 0, seconds = 0, iterations = 0, offset = 0;
  const tgObj = (n: PlanNode, threads: number, stagger: number) => J({ name: n.name, onError: str(n.props.onError) || 'continue', threads, stagger, sameUser: n.props.sameUser !== false });
  const planCfg = enabledChildren(plan).filter((k) => ['CsvDataSet', 'Counter', 'RandomVariable', 'CookieManager'].includes(k.type));
  const groupBody = (n: PlanNode, scope: Scope) => {
    const initLines: string[] = [];
    g.configStart(enabledChildren(n).filter((k) => k.type === 'UserDefinedVariables'), initLines, false);
    const lines: string[] = [];
    g.configStart(planCfg, lines, true);
    lines.push(...g.body(n, scope, true));
    return { initLines, lines };
  };
  main.forEach((n, i) => {
    const p = n.props;
    const name = ident(n.name, i);
    const threads = Math.max(1, Math.round(num(str(p.threads), 1)));
    const rampUp = Math.max(0, num(str(p.rampUp), 0));
    const loops = Math.round(num(str(p.loops), 1));
    const duration = p.scheduler === true ? Math.max(0, num(str(p.duration), 0)) : 0;
    const delay = p.scheduler === true ? Math.max(0, num(str(p.delay), 0)) : 0;
    const exec = str(p.executor) || 'auto';
    const sc: Record<string, unknown> = { exec: name, startTime: `${delay + (bool(P.serialize) ? offset : 0)}s`, gracefulStop: '30s' };
    let stagger = 0;
    if (n.type === 'OpenModelThreadGroup') {
      const st = openModelStages(str(p.schedule));
      if (!st) g.warn(n, 'the schedule could not be read; it runs at 1 iteration per second for 1 minute.');
      Object.assign(sc, { executor: 'ramping-arrival-rate', startRate: st?.startRate ?? 60, timeUnit: '1m', stages: st?.stages ?? [{ duration: '60s', target: 60 }], preAllocatedVUs: Math.max(1, num(str(p.preAllocatedVUs), 10)), maxVUs: Math.max(1, num(str(p.maxVUs), 100)) });
      const secs = (st?.stages ?? []).reduce((s, x) => s + (parseInt(x.duration, 10) || 0), 0);
      vus = Math.max(vus, num(str(p.maxVUs), 100)); seconds = Math.max(seconds, delay + secs + offset); offset += secs;
    } else if (exec === 'constant-arrival-rate' || exec === 'ramping-arrival-rate') {
      const rate = Math.max(0, num(str(p.rate), 10));
      const maxVUs = Math.max(threads, num(str(p.maxVUs), threads * 2));
      const hold = duration || (loops > 0 ? Math.max(1, Math.ceil((threads * loops) / Math.max(rate, 0.001))) : 60);
      if (exec === 'constant-arrival-rate') Object.assign(sc, { executor: 'constant-arrival-rate', rate: Math.round(rate * 60), timeUnit: '1m', duration: `${hold}s`, preAllocatedVUs: threads, maxVUs });
      else Object.assign(sc, { executor: 'ramping-arrival-rate', startRate: 0, timeUnit: '1m', stages: [...(rampUp ? [{ duration: `${rampUp}s`, target: Math.round(rate * 60) }] : []), { duration: `${hold}s`, target: Math.round(rate * 60) }], preAllocatedVUs: threads, maxVUs });
      vus = Math.max(vus, maxVUs); seconds = Math.max(seconds, delay + offset + rampUp + hold); offset += rampUp + hold;
    } else if (exec === 'shared-iterations') {
      Object.assign(sc, { executor: 'shared-iterations', vus: threads, iterations: threads * Math.max(1, loops), maxDuration: `${duration || 24 * 3600}s` });
      vus = Math.max(vus, threads); iterations += threads * Math.max(1, loops); if (duration) { seconds = Math.max(seconds, delay + offset + duration); offset += duration; }
    } else if (loops < 0 || (duration && loops < 0)) {
      const hold = duration || 0;
      if (!hold) g.warn(n, 'loops forever with no duration: it runs until you stop it (k6 needs an end: 24 hours).');
      const total = hold || 24 * 3600;
      Object.assign(sc, { executor: 'ramping-vus', startVUs: rampUp ? 0 : threads, stages: [...(rampUp ? [{ duration: `${Math.min(rampUp, total)}s`, target: threads }] : []), { duration: `${Math.max(1, total - (rampUp ? Math.min(rampUp, total) : 0))}s`, target: threads }], gracefulRampDown: '0s' });
      vus = Math.max(vus, threads); seconds = Math.max(seconds, delay + offset + total); offset += total;
    } else {
      stagger = rampUp;
      Object.assign(sc, { executor: 'per-vu-iterations', vus: threads, iterations: Math.max(1, loops), maxDuration: `${duration ? duration : 24 * 3600}s` });
      vus = Math.max(vus, threads); iterations += threads * Math.max(1, loops);
      if (duration) { seconds = Math.max(seconds, delay + offset + duration); offset += duration; }
    }
    scenarios[name] = sc;
    const { initLines, lines } = groupBody(n, rootScope);
    const init = initLines.length ? `() => {\n${initLines.map((l) => `    ${l}`).join('\n')}\n  }` : 'null';
    fns.push(`// Thread Group: ${n.name.replace(/[\r\n]+/g, ' ')}\nconst TG_${name} = ${tgObj(n, threads, stagger)};\nexport function ${name}() {\n  const TG = TG_${name};\n  if (!D.iteration(TG, ${init})) return;\n  D.guard(TG, () => {\n${lines.map((l) => `    ${l.replace(/\n/g, '\n    ')}`).join('\n')}\n  });\n}`);
  });
  const once = (list: PlanNode[], fname: 'setup' | 'teardown') => {
    if (!list.length) return '';
    const parts = list.map((n) => {
      const threads = Math.max(1, Math.round(num(str(n.props.threads), 1)));
      const loops = Math.max(1, Math.round(num(str(n.props.loops), 1)));
      if (threads > 1) g.warn(n, `runs its ${threads} users one after another in k6's ${fname}() (one VU).`);
      const { initLines, lines } = groupBody(n, rootScope);
      return `  {\n    const TG = ${tgObj(n, threads, 0)};\n    for (let u = 0; u < ${threads * loops}; u++) {\n      if (!D.iteration(TG, ${initLines.length ? `() => {\n${initLines.map((l) => `        ${l}`).join('\n')}\n      }` : 'null'})) break;\n      D.guard(TG, () => {\n${lines.map((l) => `        ${l.replace(/\n/g, '\n        ')}`).join('\n')}\n      });\n    }\n  }`;
    });
    return fname === 'setup'
      ? `// setUp Thread Groups: run once before the load; properties they set reach every user.\nexport function setup() {\n${parts.join('\n')}\n  return { properties: Object.assign({}, D.P) };\n}`
      : `// tearDown Thread Groups: run once after the load.\nexport function teardown(data) {\n  D.adopt(data);\n${parts.join('\n')}\n}`;
  };
  const setupFn = once(setups, 'setup');
  const teardownFn = once(teardowns, 'teardown');
  if (setupFn) fns.forEach((f, i) => { fns[i] = f.replace(/^export function (\w+)\(\) \{\n/m, 'export function $1(data) {\n  D.adopt(data);\n'); });

  const thresholds: Record<string, unknown[]> = {};
  for (const r of rows(P.thresholds)) {
    const m = str(r.metric as string).trim(), e = str(r.expr as string).trim();
    if (!m || !e) continue;
    (thresholds[m] ??= []).push(r.abort === true ? { threshold: e, abortOnFail: true } : e);
  }
  const options = { scenarios, summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)', 'count'], setupTimeout: '300s', teardownTimeout: '300s', ...(Object.keys(thresholds).length ? { thresholds } : {}) };
  const cfg = { planName: plan.name, totalVUs: vus || 1, record, properties };
  const imports = [
    "import http from 'k6/http';", "import { check, sleep } from 'k6';", "import exec from 'k6/execution';", "import encoding from 'k6/encoding';",
    "import { Trend, Rate, Counter } from 'k6/metrics';", "import { SharedArray } from 'k6/data';",
    ...(g.usesGrpc ? ["import grpc from 'k6/net/grpc';"] : []), ...(g.usesWs ? ["import ws from 'k6/ws';"] : []),
  ];
  const header = [
    `// Generated by Dmeter from the Test Plan "${plan.name.replace(/[\r\n]+/g, ' ')}". Edit the plan (.jmx) rather than this file:`,
    '// it is written again each time the plan is saved.',
    `${PLAN_MARK}${J({ name: plan.name, scenarios: Object.keys(scenarios) })}`,
  ];
  const planInit = [...planVars, ...udvs].length ? `D.setVars(${J([...planVars, ...udvs])});` : '';
  const script = [
    ...header, '', ...imports, '', RUNTIME.trim(), '',
    `const D = dmeterRuntime({ http, check, sleep, exec, encoding, Trend, Rate, Counter${g.usesGrpc ? ', grpc' : ''}${g.usesWs ? ', ws' : ''} }, ${J(cfg)});`,
    planInit,
    ...g.init, '',
    `export const options = ${JSON.stringify(options, null, 2)};`, '',
    ...(setupFn ? [setupFn, ''] : []),
    ...fns.flatMap((f) => [f, '']),
    ...(teardownFn ? [teardownFn, ''] : []),
  ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
  return { script, files: [...g.files], warnings: g.warnings, hosts: hostsOfPlan(plan, properties), shape: { vus: vus || 0, seconds, iterations }, scenarios: Object.keys(scenarios) };
}
