/**
 * Dmeter headless: run Test Plans from a terminal or CI, on this machine or on SSH nodes, with the same
 * core as the extension (no VS Code needed).
 *
 *   node dist/cli.js run script.js [--nodes nodes.json] [--weights us-east=60,eu-west=40] [-e NAME=value]…
 *   node dist/cli.js run plan.jmx [--nodes nodes.json] [--labels a,b] [--out dir] [-J name=value]…
 *   node dist/cli.js convert plan.jmx [-o plan.k6.js]
 *   node dist/cli.js nodes test|install-k6 --nodes nodes.json [--upload]
 *
 * Secrets: the plan's ${__env(NAME)} values come from this process's environment. Node passwords and key
 * passphrases: DMETER_NODE_<ID>_PASSWORD, _PASSPHRASE, _JUMP_PASSWORD, _JUMP_PASSPHRASE. Host keys are
 * pinned in ~/.dmeter/known_hosts.json; unknown keys are refused unless --accept-new-host-keys is given
 * (changed keys are always refused). Exit code: 0 passed, 1 pass/fail criteria not met, 2 error or stopped.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { downloadK6, findK6, installedPath } from './core/k6/k6bin';
import { isPrivateHost } from './core/k6/safety';
import { runDistributed, type Tunnel } from './core/distributed/distRun';
import { MemoryKnownHosts, type PinnedKey } from './core/distributed/knownHosts';
import { installK6, testConnection } from './core/distributed/nodeOps';
import { nodesWithLabels, normalizeNode, validateNode, type NodeConfig, type SecretStore } from './core/distributed/nodes';
import { connectNode, type ConnectHooks } from './core/distributed/ssh';
import { jmxToPlan } from './core/plan/jmx';
import { planToK6 } from './core/plan/k6gen';
import { rows, str } from './core/plan/model';
import { planReportHtml } from './core/run/planReport';
import { runPlanLocally } from './core/run/planRun';
import { preparePlanRun } from './core/run/prepare';
import { RunSession, type SessionTick } from './core/run/session';
import { recoverOrphans } from './core/run/recover';
import { PlanStats } from './core/run/planStats';
import { inspectScript, parseWeights, pickNodes, prepareScript } from './core/script/scriptRun';
import { loadQpt } from './core/suite/qpt';
import { compareTicks, readSummary } from './core/run/compare';
import { insightsOf } from './core/run/insights';
import { runReportHtml } from './core/run/runReport';
import { anthropicProvider, explainRun, writeSuite } from './core/ai/ai';
import { runSuite } from './core/suite/engine';
import { hostsOfScript } from './core/k6/safety';

/** ~/.dmeter, or DMETER_HOME. */
const home = () => process.env.DMETER_HOME || path.join(os.homedir(), '.dmeter');
const locksDir = () => path.join(home(), 'locks');

interface Args { _: string[]; flags: Record<string, string[]> }
function parseArgs(argv: string[]): Args {
  const out: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const m = /^--?([\w-]+)(?:=(.*))?$/.exec(a);
    if (!m || /^-\d/.test(a)) { out._.push(a); continue; }
    const k = m[1];
    const boolFlag = ['explain', 'everywhere', 'accept-new-host-keys', 'keep-remote', 'quiet', 'upload', 'help', 'h', 'yes'].includes(k);
    const v = m[2] ?? (boolFlag ? 'true' : argv[++i] ?? '');
    (out.flags[k] ??= []).push(v);
  }
  return out;
}

const HELP = `Dmeter (headless): distributed load testing for APIs, powered by k6.

  dmeter run <script.js> [options]      run any k6 script here, or on SSH nodes with --nodes
      --nodes <nodes.json>              split the load over these nodes (execution segments)
      --labels <a,b>                    only nodes with one of these labels
      --weights <a=60,b=40>             share of the load per node name or label (default: max VUs)
      -e <NAME=value>                   a variable the script reads as __ENV.NAME
      --file <path>                     also upload this file (one the script opens by a computed name)
      --also-out <output>               another k6 output on every node, e.g. influxdb=http://host:8086/k6
      --compare <results dir>           compare with an earlier run (its folder with summary.json); a regression exits 1
  dmeter run <suite.yml> [options]      run a test suite (QPT YAML: k6_tests, jmeter_tests, ui_tests, workflows,
                                        temporal), steps on the agents they name (load nodes by name or label)
      --tags <a,b> / --exclude-tags <c> only workflows with / without these tags
      --everywhere                      steps without an agent run on all --nodes instead of here
  dmeter run <plan.jmx> [options]       run a JMeter Test Plan (same options, plus -J name=value)
      --out <dir>                       results folder (default ./dmeter-results/<time>)
      -J <name=value>                   a property, read with \${__P(name)}
      --k6 <path>                       the k6 program (default: k6 on the PATH, else ~/.dmeter/bin/k6)
      --tunnel <nodePort:host:port>     reverse tunnel: node 127.0.0.1:nodePort reaches host:port from here
      --accept-new-host-keys            pin host keys seen for the first time (changed keys are refused)
      --keep-remote                     keep the run folders on the nodes
      --raw-max-mb <n>                  cap the raw results on disk (default 1024)
      --yes                             do not ask before loading public hosts
  dmeter ai write "<description>" [-o file.suite.yml]   write a test suite with Claude (credentials: ANTHROPIC_API_KEY or ant auth login)
  (any run) --explain                   add Claude's explanation of the results (sends the run's aggregate numbers to Claude)
  dmeter convert <plan.jmx> [-o out.k6.js]  write the plan's k6 script
  dmeter nodes test --nodes <nodes.json>     connect to each node: latency, system, k6
  dmeter nodes install-k6 --nodes <nodes.json> [--upload]  install the pinned k6 on each node (checked on the node)

Not affiliated with or endorsed by the Apache Software Foundation; Apache JMeter is a trademark of the ASF.`;

const log = (s: string) => process.stderr.write(`${s}\n`);

function loadNodes(file: string, labels: string[]): NodeConfig[] {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list = (Array.isArray(raw) ? raw : raw.nodes ?? []).map((n: Partial<NodeConfig>, i: number) => normalizeNode({ ...n, id: n.id ?? `node${i + 1}` }));
  for (const n of list) { const e = validateNode(n); if (e.length) throw new Error(`Node ${n.name || n.host}: ${e.join(' ')}`); }
  for (const n of list) if (n.keyPath && !path.isAbsolute(n.keyPath) && !n.keyPath.startsWith('~')) n.keyPath = path.resolve(path.dirname(file), n.keyPath);
  return nodesWithLabels(list, labels);
}

function hooksFor(acceptNew: boolean): { hooks: ConnectHooks; save: () => void } {
  const file = path.join(home(), 'known_hosts.json');
  let data: Record<string, PinnedKey> = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const known = new MemoryKnownHosts(data);
  const secrets: SecretStore = {
    get: async (k) => { const m = /^dmeter\.node\.(.+)\.(password|passphrase|jump-password|jump-passphrase)$/.exec(k); return m ? process.env[`DMETER_NODE_${m[1].toUpperCase().replace(/[^A-Z0-9]/g, '_')}_${m[2].toUpperCase().replace('-', '_')}`] : undefined; },
    set: async () => undefined, delete: async () => undefined,
  };
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); fs.writeFileSync(file, JSON.stringify(known.data, null, 2), { mode: 0o600 }); };
  return { hooks: { knownHosts: known, secrets, confirmHostKey: acceptNew ? async (h, k) => { log(`Pinned the host key of ${h}: ${k.type} ${k.fingerprint}`); return true; } : undefined }, save };
}

async function k6Bin(flag?: string): Promise<string> {
  if (flag) return flag;
  const cache = home();
  const found = await findK6(process.env.DMETER_K6, cache);
  if (found) return found.bin;
  if (fs.existsSync(path.join(cache, 'bin', 'k6'))) return path.join(cache, 'bin', 'k6');
  log('k6 was not found: downloading the pinned version (checked by sha256)…');
  return fs.existsSync(installedPath(cache)) ? installedPath(cache) : downloadK6(cache);
}

const fmt = (v: number) => (Number.isFinite(v) ? (v >= 100 ? v.toFixed(0) : v.toFixed(1)) : '-');

function printTable(t: SessionTick) {
  const rowsOut = [...t.stats.rows, t.stats.total];
  const head = ['Label', 'Samples', 'Avg', 'Med', '90%', '95%', '99%', 'Min', 'Max', 'Error %', 'Thr/s'];
  const data = rowsOut.map((r) => [r.label.slice(0, 40), String(r.count), fmt(r.avg), fmt(r.med), fmt(r.p90), fmt(r.p95), fmt(r.p99), fmt(r.min), fmt(r.max), r.errPct.toFixed(2), fmt(r.rps)]);
  const w = head.map((h, i) => Math.max(h.length, ...data.map((d) => d[i].length)));
  const line = (c: string[]) => c.map((x, i) => (i ? x.padStart(w[i]) : x.padEnd(w[i]))).join('  ');
  process.stdout.write(`${line(head)}\n${data.map(line).join('\n')}\n`);
  for (const th of t.thresholds) process.stdout.write(`${th.ok === false ? 'FAIL' : th.ok ? 'pass' : 'n/a '}  ${th.metric}: ${th.expr}\n`);
  for (const n of t.nodes ?? []) process.stdout.write(`node ${n.name} [${n.segment}] ${n.state}${n.message ? `: ${n.message}` : ''}\n`);
}

async function cmdRun(a: Args): Promise<number> {
  const file = a._[1];
  if (!file) { log(HELP); return 2; }
  if (/\.(m?js|cjs|ts)$/i.test(file)) return cmdRunScript(a, path.resolve(file));
  if (/\.ya?ml$/i.test(file)) return cmdRunSuite(a, path.resolve(file));
  const planPath = path.resolve(file);
  const { plan, report } = jmxToPlan(fs.readFileSync(planPath, 'utf8'));
  for (const u of report.unsupported) log(`Kept, not run: ${u.path} (${u.element})`);
  for (const n of report.notes) log(n);
  for (const s of report.secrets) log(`A secret was found in the file (${s.where}); it runs from the environment variable ${s.name}.`);
  const props: Record<string, string> = {};
  for (const j of a.flags.J ?? []) { const i = j.indexOf('='); if (i > 0) props[j.slice(0, i)] = j.slice(i + 1); }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = path.resolve(a.flags.out?.[0] ?? path.join('dmeter-results', stamp));
  // Runs an earlier, killed dmeter left behind: stop their k6, keep their partial results.
  for (const r of await recoverOrphans(locksDir())) log(`${r.tick.message} (${r.orphan.lock.workDir})`);
  const work = path.join(out, '.work');
  const prep = preparePlanRun(plan, { planDir: path.dirname(planPath), runDir: work, gen: { properties: props } });
  for (const w of prep.gen.warnings) log(`Warning: ${w}`);
  if (prep.missing.length) { log(`Data files not found: ${prep.missing.join(', ')}`); return 2; }
  const publicHosts = prep.gen.hosts.filter((h) => !isPrivateHost(h));
  if (publicHosts.length && !a.flags.yes) { log(`This plan loads public hosts (${publicHosts.join(', ')}). Load test only what you own or may test; add --yes to go ahead.`); return 2; }
  const secretEnv: Record<string, string> = {};
  for (const n of prep.envNames) if (process.env[n] !== undefined) secretEnv[n] = process.env[n]!;
  const nodesFile = a.flags.nodes?.[0];
  const runId = `cli-${stamp.toLowerCase()}-${process.pid}`;
  const session = new RunSession(runId, plan.name, nodesFile ? 'distributed' : 'local', {}, out);
  const rawMaxBytes = (Number(a.flags['raw-max-mb']?.[0]) || 1024) * 1024 * 1024;
  let lastPrint = 0;
  session.subscribe((t) => {
    if (a.flags.quiet || Date.now() - lastPrint < 5000) return;
    lastPrint = Date.now();
    log(`[${t.state}] ${fmt(t.stats.elapsed)} s · threads ${t.stats.vus} · ${t.stats.count} samples · ${fmt(t.stats.rps)}/s · avg ${fmt(t.stats.avg)} ms · p95 ${fmt(t.stats.p95)} ms · errors ${t.stats.errPct.toFixed(2)} %`);
  });
  let interrupts = 0;
  process.on('SIGTERM', () => { log('Terminated: stopping the run.'); void session.abortFn(); });
  process.on('SIGINT', () => { interrupts++; if (interrupts === 1) { log('Shutting down (graceful); press Ctrl+C again to stop now.'); session.shutdown(); } else session.stop(); });
  if (nodesFile) {
    const nodes = loadNodes(path.resolve(nodesFile), (a.flags.labels?.[0] ?? '').split(',').map((s) => s.trim()).filter(Boolean));
    if (!nodes.length) { log('No nodes to run on.'); return 2; }
    const { hooks, save } = hooksFor(!!a.flags['accept-new-host-keys']);
    const tunnels: Tunnel[] = (a.flags.tunnel ?? []).map((t) => { const m = /^(\d+):([^:]+):(\d+)$/.exec(t); if (!m) throw new Error(`--tunnel ${t}: use nodePort:host:port`); return { remotePort: Number(m[1]), host: m[2], port: Number(m[3]) }; });
    const thresholds = rows(plan.props.thresholds).map((r) => ({ metric: str(r.metric as string), expr: str(r.expr as string) })).filter((t) => t.metric && t.expr);
    await runDistributed(session, { runId, nodes, hooks, script: prep.gen.script, files: prep.files, secretEnv, vars: {}, workDir: out, tunnels, thresholds, keepRemote: !!a.flags['keep-remote'], rawMaxBytes, locksDir: locksDir() });
    fs.rmSync(work, { recursive: true, force: true });
    save();
  } else {
    await runPlanLocally(session, { bin: await k6Bin(a.flags.k6?.[0]), script: prep.scriptPath, workDir: out, secretEnv, rawMaxBytes, locksDir: locksDir(), tempDir: work });
  }
  const t = session.tick();
  fs.writeFileSync(path.join(out, 'report.html'), planReportHtml(t, session.samples));
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ ...t, samples: undefined, log: undefined }, null, 2));
  fs.writeFileSync(path.join(out, 'samples.json'), JSON.stringify(session.samples, null, 1));
  printTable(t);
  log(`${t.state.toUpperCase()}${t.message ? `: ${t.message.replace(/\.$/, '')}` : ''}. Results: ${out}`);
  return t.state === 'passed' ? 0 : t.state === 'failed' ? 1 : 2;
}

function kvFlags(list: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const j of list) { const i = j.indexOf('='); if (i > 0) out[j.slice(0, i)] = j.slice(i + 1); }
  return out;
}

/** A results summary, the HTML report and the exit code, for any finished session. */
async function finishCli(session: RunSession, out: string, compareWith?: string, explain = false): Promise<number> {
  const t = session.tick();
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ ...t, samples: undefined, log: undefined }, null, 2));
  let comparison = null;
  if (compareWith) {
    const p = path.resolve(compareWith);
    const base = readSummary(fs.existsSync(p) && fs.statSync(p).isFile() ? path.dirname(p) : p);
    if (!base) log(`Cannot compare: no summary.json in ${compareWith}.`);
    else comparison = compareTicks(t.stats, base.stats, { id: base.id, name: base.name, startedAt: base.startedAt });
  }
  const insights = insightsOf(t, comparison);
  fs.writeFileSync(path.join(out, 'report.html'), runReportHtml(t, { insights, comparison }));
  if (explain) {
    try { const text = await explainRun(anthropicProvider({ model: process.env.DMETER_AI_MODEL }), t, insights, comparison); fs.writeFileSync(path.join(out, 'explanation.md'), `${text}\n`); process.stdout.write(`\nExplanation (Claude)\n${text}\n`); }
    catch (e) { log(`No explanation: ${(e as Error).message}`); }
  }
  printTable(t);
  if (t.stats.checks && t.stats.checks.passes + t.stats.checks.fails) process.stdout.write(`checks: ${t.stats.checks.passes} passed, ${t.stats.checks.fails} failed\n`);
  const mark: Record<string, string> = { bad: '✗', warn: '!', good: '✓', info: '·' };
  process.stdout.write(`\nInsights\n${insights.map((i) => `  ${mark[i.level]} ${i.title}\n    ${i.detail}`).join('\n')}\n`);
  log(`${t.state.toUpperCase()}${t.message ? `: ${t.message.replace(/\.$/, '')}` : ''}. Results: ${out} (report.html)`);
  // A regression against the baseline fails the run in CI, like a threshold.
  if (comparison && t.state === 'passed' && comparison.slower > 0 && process.env.DMETER_FAIL_ON_REGRESSION !== '0') { log(`${comparison.slower} regression(s) against ${compareWith}: exit code 1 (set DMETER_FAIL_ON_REGRESSION=0 to only report them).`); return 1; }
  return t.state === 'passed' ? 0 : t.state === 'failed' ? 1 : 2;
}

async function cmdRunScript(a: Args, entry: string): Promise<number> {
  const prep = prepareScript(entry, (a.flags.file ?? []).map((f) => path.resolve(f)));
  for (const w of prep.warnings) log(`Warning: ${w}`);
  if (prep.errors.length) { prep.errors.forEach(log); return 2; }
  const publicHosts = prep.hosts.filter((h) => !isPrivateHost(h));
  if (publicHosts.length && !a.flags.yes) { log(`This script loads public hosts (${publicHosts.join(', ')}). Load test only what you own or may test; add --yes to go ahead.`); return 2; }
  const vars = kvFlags(a.flags.e);
  // Variables the script reads that are not given with -e: from this process's environment (secrets).
  const secretEnv: Record<string, string> = {};
  for (const n of prep.bundle.envNames) if (!(n in vars) && process.env[n] !== undefined) secretEnv[n] = process.env[n]!;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = path.resolve(a.flags.out?.[0] ?? path.join('dmeter-results', stamp));
  fs.mkdirSync(out, { recursive: true });
  for (const r of await recoverOrphans(locksDir())) log(`${r.tick.message} (${r.orphan.lock.workDir})`);
  const nodesFile = a.flags.nodes?.[0];
  const runId = `cli-${stamp.toLowerCase()}-${process.pid}`;
  const session = new RunSession(runId, path.basename(entry), nodesFile ? 'distributed' : 'local', {}, out);
  session.stats = new PlanStats('k6');
  const rawMaxBytes = (Number(a.flags['raw-max-mb']?.[0]) || 1024) * 1024 * 1024;
  let lastPrint = 0;
  session.subscribe((t) => {
    if (a.flags.quiet || Date.now() - lastPrint < 5000) return;
    lastPrint = Date.now();
    log(`[${t.state}] ${fmt(t.stats.elapsed)} s · VUs ${t.stats.vus} · ${t.stats.count} requests · ${fmt(t.stats.rps)}/s · avg ${fmt(t.stats.avg)} ms · p95 ${fmt(t.stats.p95)} ms · errors ${t.stats.errPct.toFixed(2)} %`);
  });
  let interrupts = 0;
  process.on('SIGTERM', () => { log('Terminated: stopping the run.'); void session.abortFn(); });
  process.on('SIGINT', () => { interrupts++; if (interrupts === 1) { log('Shutting down (graceful); press Ctrl+C again to stop now.'); session.shutdown(); } else session.stop(); });
  const bin = await k6Bin(a.flags.k6?.[0]);
  if (nodesFile) {
    const all = loadNodes(path.resolve(nodesFile), (a.flags.labels?.[0] ?? '').split(',').map((s) => s.trim()).filter(Boolean));
    const { nodes, weights } = pickNodes(all, a.flags.weights?.[0] ? parseWeights(a.flags.weights[0]) : undefined);
    if (!nodes.length) { log('No nodes to run on.'); return 2; }
    const info = await inspectScript(bin, entry, secretEnv, vars);
    if (info.usesBrowser) log('This script drives a browser (k6 browser): each node needs Chromium or Chrome installed.');
    const { hooks, save } = hooksFor(!!a.flags['accept-new-host-keys']);
    const tunnels: Tunnel[] = (a.flags.tunnel ?? []).map((t) => { const m = /^(\d+):([^:]+):(\d+)$/.exec(t); if (!m) throw new Error(`--tunnel ${t}: use nodePort:host:port`); return { remotePort: Number(m[1]), host: m[2], port: Number(m[3]) }; });
    await runDistributed(session, { runId, nodes, weights, hooks, script: prep.source, scriptName: prep.bundle.entry, files: prep.bundle.files, secretEnv, vars, workDir: out, tunnels, thresholds: info.thresholds, keepRemote: !!a.flags['keep-remote'], rawMaxBytes, locksDir: locksDir(), extraOutputs: a.flags['also-out'] });
    save();
  } else {
    await runPlanLocally(session, { bin, script: entry, workDir: out, secretEnv, vars, rawMaxBytes, locksDir: locksDir() });
  }
  return finishCli(session, out, a.flags.compare?.[0], !!a.flags.explain);
}

async function cmdRunSuite(a: Args, file: string): Promise<number> {
  const suite = loadQpt(fs.readFileSync(file, 'utf8'), file);
  for (const n of suite.notes) log(`Note: ${n}`);
  const hosts = [...new Set(suite.workflows.flatMap((w) => w.steps.flatMap((s) => [...s.calls.map((c) => c.url), s.page?.url ?? ''])).filter(Boolean).flatMap((u) => hostsOfScript(`http.get(${JSON.stringify(u)})`)))];
  const publicHosts = hosts.filter((h) => !isPrivateHost(h));
  if (publicHosts.length && !a.flags.yes) { log(`This suite loads public hosts (${publicHosts.join(', ')}). Load test only what you own or may test; add --yes to go ahead.`); return 2; }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = path.resolve(a.flags.out?.[0] ?? suite.report.dir ?? path.join('dmeter-results', stamp));
  fs.mkdirSync(out, { recursive: true });
  for (const r of await recoverOrphans(locksDir())) log(`${r.tick.message} (${r.orphan.lock.workDir})`);
  const nodes = a.flags.nodes?.[0] ? loadNodes(path.resolve(a.flags.nodes[0]), (a.flags.labels?.[0] ?? '').split(',').map((s) => s.trim()).filter(Boolean)) : [];
  const { hooks, save } = hooksFor(!!a.flags['accept-new-host-keys']);
  const session = new RunSession(`cli-${stamp.toLowerCase()}-${process.pid}`, suite.name, nodes.length ? 'distributed' : 'local', {}, out);
  session.stats = new PlanStats('k6');
  let lastPrint = 0;
  session.subscribe((t) => {
    if (a.flags.quiet || Date.now() - lastPrint < 5000) return;
    lastPrint = Date.now();
    log(`[${t.state}] ${fmt(t.stats.elapsed)} s · VUs ${t.stats.vus} · ${t.stats.count} calls · ${fmt(t.stats.rps)}/s · avg ${fmt(t.stats.avg)} ms · p95 ${fmt(t.stats.p95)} ms · errors ${t.stats.errPct.toFixed(2)} %`);
  });
  let interrupts = 0;
  process.on('SIGTERM', () => { log('Terminated: stopping the run.'); void session.abortFn(); });
  process.on('SIGINT', () => { interrupts++; if (interrupts === 1) { log('Shutting down (graceful); press Ctrl+C again to stop now.'); session.shutdown(); } else session.stop(); });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (/^[A-Z][A-Z0-9_]*$/.test(k) && v !== undefined && suite.workflows.some((w) => w.steps.some((s) => (s.code ?? '').includes(k)))) env[k] = v;
  const outputs = a.flags['also-out'] ?? [];
  suite.outputs.push(...outputs);
  await runSuite(session, suite, {
    k6Bin: () => k6Bin(a.flags.k6?.[0]), runLocal: runPlanLocally, runDistributed, prepareScript, inspectScript, hooks, nodes,
    defaultNodes: a.flags.everywhere ? nodes : undefined, locksDir: locksDir(), env, vars: kvFlags(a.flags.e),
    rawMaxBytes: (Number(a.flags['raw-max-mb']?.[0]) || 1024) * 1024 * 1024,
    filter: { tags: (a.flags.tags?.[0] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean), excludeTags: (a.flags['exclude-tags']?.[0] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) },
  });
  save();
  for (const l of session.logTail) if (!a.flags.quiet) log(l);
  return finishCli(session, out, a.flags.compare?.[0], !!a.flags.explain);
}

async function cmdConvert(a: Args): Promise<number> {
  const file = a._[1];
  if (!file) { log(HELP); return 2; }
  const { plan } = jmxToPlan(fs.readFileSync(file, 'utf8'));
  const g = planToK6(plan);
  for (const w of g.warnings) log(`Warning: ${w}`);
  const o = a.flags.o?.[0];
  if (o) fs.writeFileSync(o, g.script); else process.stdout.write(g.script);
  return 0;
}

async function cmdNodes(a: Args): Promise<number> {
  const what = a._[1];
  const file = a.flags.nodes?.[0];
  if (!file || !['test', 'install-k6'].includes(what)) { log(HELP); return 2; }
  const nodes = loadNodes(path.resolve(file), (a.flags.labels?.[0] ?? '').split(',').filter(Boolean));
  const { hooks, save } = hooksFor(!!a.flags['accept-new-host-keys']);
  let bad = 0;
  for (const n of nodes) {
    try {
      const c = await connectNode(n, hooks);
      try {
        if (what === 'test') { const r = await testConnection(c); log(`${n.name}: ${r.latencyMs} ms · ${r.os} ${r.arch} · ${r.cpus} CPUs · ${r.memMB} MB · k6 ${r.k6Version || 'not found'}${r.k6Version && r.k6Version !== r.k6Pinned ? ` (Dmeter expects ${r.k6Pinned})` : ''} · clock ${r.clockOffsetMs} ms`); }
        else log(`${n.name}: ${await installK6(c, { source: a.flags.upload ? 'upload' : 'download', getArchive: async (_f, url) => Buffer.from(await (await fetch(url)).arrayBuffer()) })}`);
      } finally { c.close(); }
    } catch (e) { bad++; log(`${n.name}: ${(e as Error).message}`); }
  }
  save();
  return bad ? 2 : 0;
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const a = parseArgs(argv);
  if (!a._.length || a.flags.help || a.flags.h) { log(HELP); return a._.length ? 0 : 2; }
  switch (a._[0]) {
    case 'run': return cmdRun(a);
    case 'convert': return cmdConvert(a);
    case 'nodes': return cmdNodes(a);
    case 'ai': {
      if (a._[1] !== 'write' || !a._[2]) { log(HELP); return 2; }
      const o = a.flags.o?.[0] ?? 'ai.suite.yml';
      const { yaml, notes } = await writeSuite(anthropicProvider({ model: process.env.DMETER_AI_MODEL }), a._.slice(2).join(' '), o);
      fs.writeFileSync(o, yaml);
      notes.forEach((n) => log(`Note: ${n}`));
      log(`Wrote ${o}. Check the URLs and the load, then: dmeter run ${o}`);
      return 0;
    }
    default: log(HELP); return 2;
  }
}

if (require.main === module) main().then((code) => process.exit(code), (e) => { log(`Error: ${(e as Error).message}`); process.exit(2); });
