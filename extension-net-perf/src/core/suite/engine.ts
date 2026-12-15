/**
 * Running a suite as one run: phases one after another, the workflows of a phase at the same time, the
 * segments of a workflow in order. Every part is a child run (k6 here, k6 on load nodes, a Python or shell
 * step) that shares the suite run's statistics, log and samples, so the whole suite reads as one live run
 * with a row per request, step and journey, a line per node, and one pass/fail verdict.
 *
 * Where a step runs: its agents (node name or label → weight / concurrency), else the run's default nodes,
 * else this machine. Threads are split over the agents by weight (largest remainder: the total is exact);
 * an agent's `concurrency` sets its threads directly.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ConnectHooks } from '../distributed/ssh';
import type { NodeConfig } from '../distributed/nodes';
import { RunSession, type RunState } from '../run/session';
import { evaluateThresholds } from '../run/thresholds';
import { journeyScript, k6TestScript, TEMPORAL_PROTO_DIR, type ThreadMap } from './compile';
import { phasesOf, type Step, type Suite, type Workflow } from './model';
import { runProcessStep } from './process';
import { jmxToPlan } from '../plan/jmx';
import { preparePlanRun } from '../run/prepare';

export interface EngineDeps {
  /** k6 here. */
  k6Bin(): Promise<string>;
  runLocal: typeof import('../run/planRun').runPlanLocally;
  runDistributed: typeof import('../distributed/distRun').runDistributed;
  prepareScript: typeof import('../script/scriptRun').prepareScript;
  inspectScript: typeof import('../script/scriptRun').inspectScript;
  hooks?: ConnectHooks;
  /** Load nodes the suite's agents map to (by name or label). */
  nodes: NodeConfig[];
  /** Nodes for steps without an agent (none: this machine). */
  defaultNodes?: NodeConfig[];
  locksDir?: string;
  rawMaxBytes?: number;
  /** Secrets for scripts (__ENV) and process steps. */
  env?: Record<string, string>;
  vars?: Record<string, string>;
  filter?: { tags?: string[]; excludeTags?: string[] };
}

export const LOCAL = 'local';
type Target = NodeConfig | typeof LOCAL;
const targetKey = (t: Target) => (t === LOCAL ? LOCAL : t.id);

/** Nodes for an agent key: a node's name or id, else every node with that label. */
export function nodesFor(key: string, nodes: NodeConfig[]): NodeConfig[] {
  const byName = nodes.filter((n) => n.name === key || n.id === key);
  return byName.length ? byName : nodes.filter((n) => n.labels.includes(key));
}

/** Split n into integer parts proportional to weights, summing to n (largest remainder). */
export function apportion(n: number, weights: number[]): number[] {
  if (!weights.length) return [];
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const raw = weights.map((w) => (n * w) / total);
  const out = raw.map(Math.floor);
  let rest = n - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rest > 0; k++, rest--) out[order[k % order.length][1]]++;
  return out;
}

/** Threads of a step per target. */
export function placeStep(step: Step, deps: Pick<EngineDeps, 'nodes' | 'defaultNodes'>): Map<string, { target: Target; threads: number }> {
  const out = new Map<string, { target: Target; threads: number }>();
  const add = (t: Target, n: number) => { if (n <= 0) return; const k = targetKey(t); const e = out.get(k); if (e) e.threads += n; else out.set(k, { target: t, threads: n }); };
  const keys = Object.keys(step.agents);
  if (!keys.length) {
    const d = deps.defaultNodes ?? [];
    if (!d.length) add(LOCAL, step.threads);
    else apportion(step.threads, d.map((n) => n.maxVUs ?? 1)).forEach((x, i) => add(d[i], x));
    return out;
  }
  const groups = keys.map((k) => {
    const ns = k === LOCAL ? [] : nodesFor(k, deps.nodes);
    if (k !== LOCAL && !ns.length) throw new Error(`Step "${step.name}": no load node is named or labelled "${k}". Add it to your nodes, or remove the agent to run the step here.`);
    return { key: k, nodes: ns, share: step.agents[k] };
  });
  const free = groups.filter((g) => g.share.concurrency === undefined);
  const freeThreads = apportion(step.threads, free.map((g) => g.share.weight));
  for (const g of groups) {
    const n = g.share.concurrency ?? freeThreads[free.indexOf(g)];
    if (g.key === LOCAL) { add(LOCAL, n); continue; }
    apportion(n, g.nodes.map(() => 1)).forEach((x, i) => add(g.nodes[i], x));
  }
  return out;
}

type Segment = { kind: 'journey'; steps: Step[] } | { kind: 'single'; step: Step };
export function segmentsOf(wf: Workflow): Segment[] {
  const out: Segment[] = [];
  for (const s of wf.steps) {
    const last = out[out.length - 1];
    if (s.action === 'api_call' || s.action === 'browser' || s.action === 'temporal') { if (last?.kind === 'journey') last.steps.push(s); else out.push({ kind: 'journey', steps: [s] }); }
    else out.push({ kind: 'single', step: s });
  }
  return out;
}

/** Every .proto under `dir`, as run-folder files under TEMPORAL_PROTO_DIR. */
function protoFiles(dir: string): { name: string; data: Buffer }[] {
  const out: { name: string; data: Buffer }[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.proto')) out.push({ name: `${TEMPORAL_PROTO_DIR}/${path.relative(dir, p).split(path.sep).join('/')}`, data: fs.readFileSync(p) }); } };
  walk(dir);
  if (out.length > 2000) throw new Error(`${dir} has more than 2000 .proto files.`);
  return out;
}

/** Steps (and journeys) with failures, for suites that set no pass/fail criteria. */
function failedSteps(s: RunSession): string[] {
  return s.stats.tick().rows.filter((r) => r.kind === 'step' && r.errors > 0 && r.label.startsWith('step: ') && !r.label.includes(' · ')).map((r) => `${r.label.slice(6)} (${r.errors} of ${r.count})`);
}

const RANK: Record<string, number> = { error: 4, stopped: 3, interrupted: 3, failed: 2, passed: 1 };

export async function runSuite(parent: RunSession, suite: Suite, deps: EngineDeps): Promise<void> {
  const phases = phasesOf(suite, deps.filter);
  if (!phases.length) { parent.finish('error', 'No workflow matches the tags.'); return; }
  const workDir = parent.workDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'dmeter-suite-'));
  const children = new Set<RunSession>();
  const outcomes: { name: string; state: RunState; message?: string }[] = [];
  let stopping: 'hard' | 'graceful' | null = null;
  let seq = 0;
  parent.state = 'running';
  parent.stopFn = (hard) => { stopping = hard ? 'hard' : 'graceful'; for (const c of children) (hard ? c.stop() : c.shutdown()); };
  parent.abortFn = async () => { stopping = 'hard'; await Promise.all([...children].map((c) => c.abortFn())); };
  for (const n of suite.notes) parent.log(`Note: ${n}`);

  const child = (name: string, mode: 'local' | 'distributed'): RunSession => {
    const id = `${parent.id}-${++seq}`;
    const c = new RunSession(id, name, mode, parent.limits, path.join(workDir, 'parts', String(seq)));
    fs.mkdirSync(c.workDir!, { recursive: true });
    c.stats = parent.stats;
    c.log = (t: string) => parent.log(t);
    c.addSample = (j: string, src: string) => parent.addSample(j, src);
    c.emit = () => { parent.nodes = [...children].flatMap((x) => x.nodes ?? []); parent.emit(); };
    children.add(c);
    return c;
  };
  const settle = async (c: RunSession, p: Promise<void>) => {
    try { await p; } catch (e) { c.finish('error', (e as Error).message); }
    await c.done;
    outcomes.push({ name: c.name, state: c.state, message: c.message });
    if (c.state === 'error') parent.log(`${c.name}: ${c.message ?? 'error'}`);
    children.delete(c);
  };

  /** Users a part runs, as k6's own vus points would say (k6 reports them once a second: short parts would show none). */
  const vusPoint = (source: string, v: number) => parent.stats.push(`${JSON.stringify({ type: 'Point', metric: 'vus', data: { time: new Date().toISOString(), value: v, tags: {} } })}\n`, source);
  /** One script on several targets: this machine and/or nodes, with a script per target. */
  const runOnTargets = async (label: string, targets: { target: Target; script: string; vus?: number }[], files: { name: string; data: Buffer }[] = []) => {
    const runs: Promise<void>[] = [];
    const local = targets.filter((t) => t.target === LOCAL);
    const remote = targets.filter((t) => t.target !== LOCAL) as { target: NodeConfig; script: string }[];
    for (const t of local) {
      const c = child(label, 'local');
      const file = path.join(c.workDir!, 'script.k6.js');
      fs.writeFileSync(file, t.script);
      for (const f of files) { fs.mkdirSync(path.dirname(path.join(c.workDir!, f.name)), { recursive: true }); fs.writeFileSync(path.join(c.workDir!, f.name), f.data); }
      const source = `this machine · ${label}`;
      if (t.vus) vusPoint(source, t.vus);
      runs.push(settle(c, deps.runLocal(c, { bin: await deps.k6Bin(), script: file, workDir: c.workDir!, secretEnv: deps.env, vars: deps.vars, locksDir: deps.locksDir, rawMaxBytes: deps.rawMaxBytes, source })).then(() => { if (t.vus) vusPoint(source, 0); }));
    }
    if (remote.length) {
      const c = child(label, 'distributed');
      runs.push(settle(c, deps.runDistributed(c, { runId: `s${Date.now().toString(36)}-${seq}`, nodes: remote.map((r) => r.target), hooks: deps.hooks!, script: remote[0].script, scripts: remote.map((r) => r.script), files, secretEnv: deps.env, vars: deps.vars, workDir: c.workDir!, locksDir: deps.locksDir, rawMaxBytes: deps.rawMaxBytes, extraOutputs: suite.outputs })));
    }
    await Promise.all(runs);
  };

  const runJourney = async (wf: Workflow, steps: Step[], iterations: number) => {
    const per = new Map<string, { target: Target; threads: ThreadMap }>();
    for (const s of steps) for (const [k, v] of placeStep(s, deps)) {
      const e = per.get(k) ?? { target: v.target, threads: new Map() };
      e.threads.set(s, v.threads);
      per.set(k, e);
    }
    const label = steps.length === wf.steps.length ? wf.name : `${wf.name} › ${steps[0].name}${steps.length > 1 ? ` +${steps.length - 1}` : ''}`;
    const protos = steps.find((s) => s.temporal?.protos)?.temporal?.protos;
    await runOnTargets(label, [...per.values()].map((p) => ({ target: p.target, script: journeyScript(wf, steps, p.threads, iterations), vus: Math.max(1, ...[...p.threads.values()]) })), protos ? protoFiles(protos.dir) : []);
  };

  const runSingle = async (wf: Workflow, s: Step) => {
    const label = wf.steps.length === 1 && wf.name === s.name ? wf.name : `${wf.name} › ${s.name}`;
    if (s.action === 'python' || s.action === 'shell') {
      const placed = [...placeStep(s, deps).values()];
      const c = child(label, placed.some((p) => p.target !== LOCAL) ? 'distributed' : 'local');
      await settle(c, runProcessStep(c, s, placed.map((p) => ({ node: p.target === LOCAL ? undefined : p.target, threads: p.threads })), { hooks: deps.hooks, env: deps.env, suiteDir: suite.dir }));
      return;
    }
    // k6_test / k6_script: the load comes from the script's options; agents split it by weight.
    const keys = Object.keys(s.agents);
    const nodeList = keys.length ? keys.filter((k) => k !== LOCAL).flatMap((k) => nodesFor(k, deps.nodes).map((n) => ({ n, w: s.agents[k].concurrency ?? s.agents[k].weight }))) : (deps.defaultNodes ?? []).map((n) => ({ n, w: n.maxVUs ?? 1 }));
    if (keys.length && keys.some((k) => k !== LOCAL && !nodesFor(k, deps.nodes).length)) throw new Error(`Step "${s.name}": no load node matches its agents (${keys.join(', ')}).`);
    let script: string, scriptName = 'plan.k6.js', files: { name: string; data: Buffer }[] = [], local: string | undefined;
    if (s.action === 'jmeter_test') {
      // A JMeter Test Plan: read, turned into k6 with its data files, run here or split over the nodes.
      const { plan, report } = jmxToPlan(fs.readFileSync(s.file!, 'utf8'));
      const work = path.join(workDir, 'jmx', String(++seq));
      const prep = preparePlanRun(plan, { planDir: path.dirname(s.file!), runDir: work });
      if (prep.missing.length) throw new Error(`${label}: data files not found: ${prep.missing.join(', ')}`);
      for (const u of report.unsupported) parent.log(`${label}: kept, not run: ${u.path} (${u.element})`);
      script = prep.gen.script; files = prep.files; local = prep.scriptPath;
    } else if (s.action === 'k6_script') {
      const prep = deps.prepareScript(s.file!);
      if (prep.errors.length) throw new Error(`${label}: ${prep.errors.join('; ')}`);
      script = prep.source; scriptName = prep.bundle.entry; files = prep.bundle.files; local = s.file;
      if (nodeList.length) {
        const info = await deps.inspectScript(await deps.k6Bin(), s.file!, deps.env, deps.vars).catch(() => null);
        if (info) suite.thresholds.push(...info.thresholds.filter((t) => !suite.thresholds.some((x) => x.metric === t.metric && x.expr === t.expr)));
      }
    } else script = k6TestScript(s);
    if (!nodeList.length) {
      const c = child(label, 'local');
      const file = local ?? path.join(c.workDir!, 'script.k6.js');
      if (!local) fs.writeFileSync(file, script);
      await settle(c, deps.runLocal(c, { bin: await deps.k6Bin(), script: file, workDir: c.workDir!, secretEnv: deps.env, vars: deps.vars, locksDir: deps.locksDir, rawMaxBytes: deps.rawMaxBytes, source: `this machine · ${label}` }));
      return;
    }
    const c = child(label, 'distributed');
    await settle(c, deps.runDistributed(c, { runId: `s${Date.now().toString(36)}-${seq}`, nodes: nodeList.map((x) => x.n), weights: nodeList.map((x) => Math.max(1, Math.round(x.w * 1000))), hooks: deps.hooks!, script, scriptName, files, secretEnv: deps.env, vars: deps.vars, workDir: c.workDir!, locksDir: deps.locksDir, rawMaxBytes: deps.rawMaxBytes, extraOutputs: suite.outputs }));
  };

  const runWorkflow = async (wf: Workflow) => {
    const segs = segmentsOf(wf);
    // One journey: k6 runs every iteration. Mixed tools: the workflow's steps run in order, iteration by iteration.
    if (segs.length === 1 && segs[0].kind === 'journey') { await runJourney(wf, segs[0].steps, wf.iterations); return; }
    for (let i = 0; i < wf.iterations && !stopping; i++) {
      if (wf.iterations > 1) parent.log(`${wf.name}: iteration ${i + 1} of ${wf.iterations}`);
      for (const seg of segs) {
        if (stopping) break;
        try {
          if (seg.kind === 'journey') await runJourney(wf, seg.steps, 1);
          else await runSingle(wf, seg.step);
        } catch (e) { outcomes.push({ name: wf.name, state: 'error', message: (e as Error).message }); parent.log(`${wf.name}: ${(e as Error).message}`); }
      }
    }
  };

  for (const ph of phases) {
    if (stopping) break;
    parent.log(`Phase ${ph.index + 1} of ${phases.length}: ${ph.workflows.map((w) => w.name).join(', ')}`);
    await Promise.all(ph.workflows.map((wf) => runWorkflow(wf).catch((e) => { outcomes.push({ name: wf.name, state: 'error', message: (e as Error).message }); parent.log(`${wf.name}: ${(e as Error).message}`); })));
  }

  parent.thresholds = evaluateThresholds(parent.stats, suite.thresholds);
  const worst = outcomes.reduce<{ state: RunState; message?: string } | null>((w, o) => (!w || (RANK[o.state] ?? 0) > (RANK[w.state] ?? 0) ? o : w), null);
  if (stopping) parent.finish('stopped');
  else if (worst && (worst.state === 'error' || worst.state === 'stopped' || worst.state === 'interrupted')) parent.finish('error', outcomes.filter((o) => o.state === 'error').map((o) => `${o.name}: ${o.message ?? 'error'}`).join('; ') || worst.message);
  else if (parent.thresholds.some((t) => t.ok === false)) parent.finish('failed', 'Pass/fail criteria (thresholds) not met.');
  else if (!suite.thresholds.length && failedSteps(parent).length) parent.finish('failed', `No pass/fail criteria set, and steps failed: ${failedSteps(parent).join(', ')}. Add thresholds to allow some errors.`);
  else if (worst?.state === 'failed') parent.finish('failed', outcomes.filter((o) => o.state === 'failed').map((o) => `${o.name}: ${o.message ?? 'failed'}`).join('; '));
  else parent.finish('passed');
}
