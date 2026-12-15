/**
 * The host side of the Dmeter Test Plan page, free of any editor API: it answers the page's messages
 * (src/ui/planProtocol.ts) with the core (plan model, JMX, k6 generation, local and distributed runs,
 * nodes) through small ports for storage, secrets, dialogs and logging. The VS Code panel is a thin adapter
 * around it; a desktop shell would be another.
 *
 * Runs belong to this object, not to a page: a page that closes or reloads reattaches to the running
 * session. Each page gets at most one tick per interval, nothing while hidden, one snapshot when shown.
 * The SSH and JMX modules are loaded on first use.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { normalizeNode, validateNode, type NodeConfig, type SecretStore } from '../distributed/nodes';
import { hostKeyId, type KnownHostsStore, type PinnedKey } from '../distributed/knownHosts';
import { hostsNeedingConfirmation, hostsOfScript } from '../k6/safety';
import type { RunRecord } from '../k6/results';
import { newPlan, normalizePlan, rows, str, type PlanNode } from '../plan/model';
import { SessionRegistry, RunSession, type TickPump } from '../run/session';
import type { FromPlanPage, NodeView, PlanDoc, RunInfo, RunTarget, ScriptRunOptions, ToPlanPage } from '../../ui/planProtocol';
import { PlanStats } from '../run/planStats';
import { listHistory, readSummary } from '../run/compare';

export interface KeyValue { get<T>(key: string, d: T): T; update(key: string, v: unknown): Thenable<void> | Promise<void> }
export interface Dialogs {
  openFile(o: { title: string; filters: Record<string, string[]> }): Promise<string | undefined>;
  saveFile(o: { title: string; defaultPath: string; filters: Record<string, string[]> }): Promise<string | undefined>;
  /** A modal question; resolves to the chosen action or undefined. */
  confirm(message: string, detail: string | undefined, ...actions: string[]): Promise<string | undefined>;
  input(o: { title: string; prompt: string; password?: boolean; value?: string }): Promise<string | undefined>;
  /** Show a text (the k6 script) in an editor, if the host has one. */
  openText?(content: string, language: string): Promise<void>;
  /** Open a file with the system (the HTML report). */
  openPath?(file: string): Promise<void>;
}
export interface Logger { info(s: string): void; error(s: string): void }
export interface HostPorts {
  kv: KeyValue;
  secrets: SecretStore;
  dialogs: Dialogs;
  log: Logger;
  /** Where run folders and locks go. */
  storageDir: string;
  /** The local k6 program (found or downloaded). */
  k6Bin(): Promise<string>;
  /** Keep a finished run in the history. */
  saveRun?(r: RunRecord): Promise<void>;
  /** A run started or ended (status bar). */
  onSession?(s: RunSession): void;
  settings(): { rawMaxMB: number; resultsTreeMax: number; heapLimitMB: number };
  /** The AI model when AI is turned on (null when off). */
  ai?(): Promise<import('../ai/ai').AiProvider | null>;
  aiEnabled?(): boolean;
  /** The page switched views (the panel can retitle itself). */
  onView?(view: 'plan' | 'nodes'): void;
}

/** SSH, JMX, k6 generation and the runners: loaded on first use (a separate file in the extension build). */
const heavy = () => import('./heavy');
/** The heavy part for the editor adapters (suite checks, AI): one file, loaded on first use. */
export const loadHeavy = () => heavy();

const NODES = 'dmeter.nodes', KNOWN = 'dmeter.knownHosts', CONFIRMED = 'netPerf.k6.confirmedHosts', LAST_PLAN = 'dmeter.lastPlan';
export const envSecretKey = (name: string) => `dmeter.env.${name}`;

class KvKnownHosts implements KnownHostsStore {
  constructor(private kv: KeyValue) {}
  private all() { return this.kv.get<Record<string, PinnedKey>>(KNOWN, {}); }
  get(h: string) { return this.all()[h]; }
  set(h: string, k: PinnedKey) { return this.kv.update(KNOWN, { ...this.all(), [h]: k }) as Promise<void>; }
  remove(h: string) { const a = { ...this.all() }; delete a[h]; return this.kv.update(KNOWN, a) as Promise<void>; }
}

interface Page { post(m: ToPlanPage): void; pump?: TickPump; visible: boolean; runId?: string }
export interface PageConnection { receive(m: FromPlanPage): Promise<void>; setVisible(v: boolean): void; dispose(): void }

export class PlanHost {
  readonly registry = new SessionRegistry();
  private pages = new Set<Page>();
  private doc: PlanDoc;
  private reports = new Map<string, { k6?: string; at: string } & Record<string, unknown>>();
  /** A tab to show on the next page that opens (Load Nodes). */
  private pendingTab?: string;
  /** Show a tab: on the open pages now, or on the next page that opens. */
  showTab(tab: string) { if (this.pages.size) for (const pg of this.pages) pg.post({ type: 'tab', tab }); else this.pendingTab = tab; }
  /** Script and suite runs: what they ran, to show it and to start it again. */
  private launches = new Map<string, { kind: 'script' | 'suite' | 'jmx'; file: string; opts: ScriptRunOptions }>();
  readonly known: KnownHostsStore;
  constructor(private p: HostPorts) {
    this.doc = p.kv.get<PlanDoc | null>(LAST_PLAN, null) ?? { plan: newPlan() };
    try { this.doc.plan = normalizePlan(this.doc.plan); } catch { this.doc = { plan: newPlan() }; }
    this.known = new KvKnownHosts(p.kv);
  }
  get locksDir() { return path.join(this.p.storageDir, 'locks'); }

  connect(post: (m: ToPlanPage) => void): PageConnection {
    const page: Page = { post, visible: true };
    this.pages.add(page);
    return {
      receive: (m) => this.receive(page, m).catch((e) => post({ type: 'toast', message: (e as Error).message, kind: 'error' })),
      setVisible: (v) => { page.visible = v; page.pump?.setVisible(v); },
      dispose: () => { page.pump?.dispose(); this.pages.delete(page); },
    };
  }

  private attach(page: Page, id?: string) {
    if (id && !this.registry.get(id)) {
      // A run of an earlier session: its saved results, as a finished run.
      const t = readSummary(path.join(this.runsDir, id));
      if (t) {
        page.pump?.dispose(); page.pump = undefined; page.runId = id;
        page.post({ type: 'tick', tick: { ...t, log: t.log ?? [], samples: [], samplesTotal: 0 } });
        if (!this.launches.has(id)) { try { const m = JSON.parse(fs.readFileSync(path.join(this.runsDir, id, 'meta.json'), 'utf8')); if (m.file && fs.existsSync(m.file)) this.launches.set(id, { kind: m.kind, file: m.file, opts: {} }); } catch { /* no meta */ } }
        return;
      }
    }
    const s = (id ? this.registry.get(id) : undefined) ?? this.registry.active[0] ?? this.registry.latest;
    page.pump?.dispose();
    page.pump = undefined;
    if (!s) return;
    page.runId = s.id;
    page.pump = s.attach((tick) => page.post({ type: 'tick', tick }), 1000, page.visible);
  }

  private toast(page: Page | undefined, message: string, kind: 'info' | 'error' = 'info') { (page ? [page] : [...this.pages]).forEach((x) => x.post({ type: 'toast', message, kind })); }

  /* ---------- nodes ---------- */

  nodes(): NodeConfig[] { return this.p.kv.get<NodeConfig[]>(NODES, []); }
  private async nodeViews(): Promise<NodeView[]> {
    return Promise.all(this.nodes().map(async (n) => ({
      ...n,
      hasPassword: (await this.p.secrets.get(`dmeter.node.${n.id}.password`)) !== undefined,
      hasPassphrase: (await this.p.secrets.get(`dmeter.node.${n.id}.passphrase`)) !== undefined,
      hasJumpPassword: (await this.p.secrets.get(`dmeter.node.${n.id}.jump-password`)) !== undefined,
      pinnedKey: this.known.get(hostKeyId(n.host, n.port)),
      report: this.reports.get(n.id) as NodeView['report'],
    })));
  }
  private async sendNodes() { const nodes = await this.nodeViews(); for (const pg of this.pages) pg.post({ type: 'nodes', nodes }); }

  private hooks() {
    return {
      knownHosts: this.known, secrets: this.p.secrets,
      confirmHostKey: async (host: string, k: PinnedKey) => (await this.p.dialogs.confirm(`Trust the SSH host ${host}?`, `This host is not known yet. Its key: ${k.type} ${k.fingerprint}. Compare it with the server's own fingerprint (ssh-keygen -lf /etc/ssh/ssh_host_*_key.pub) before you trust it; Dmeter pins it and refuses a changed key later.`, 'Trust and pin')) === 'Trust and pin',
    };
  }

  private async withNode<T>(page: Page, id: string, text: string, fn: (n: NodeConfig) => Promise<T>): Promise<T | undefined> {
    const n = this.nodes().find((x) => x.id === id);
    if (!n) return undefined;
    page.post({ type: 'nodeBusy', id, busy: true, text });
    try { return await fn(n); } catch (e) { this.toast(page, `${n.name}: ${(e as Error).message}`, 'error'); return undefined; } finally { page.post({ type: 'nodeBusy', id, busy: false }); }
  }

  /* ---------- runs ---------- */

  get runsDir() { return path.join(this.p.storageDir, 'runs'); }

  /** Insights and a comparison for a finished run (in memory or on disk). baseId '' = no comparison. */
  async analyse(id: string, baseId?: string) {
    const { compareTicks, listHistory, readSummary, defaultBaseline, insightsOf } = await heavy();
    const live = this.registry.get(id);
    const t = live?.final ? live.tick() : readSummary(path.join(this.runsDir, id));
    if (!t || !['passed', 'failed', 'stopped', 'error', 'interrupted'].includes(t.state)) return null;
    const history = listHistory(this.runsDir);
    const me = history.find((h) => h.id === id);
    const base = baseId === '' ? undefined : baseId ? history.find((h) => h.id === baseId) : defaultBaseline(history, { id, name: t.name, startedAt: t.startedAt, file: me?.file ?? this.launches.get(id)?.file });
    const bt = base ? readSummary(base.dir) : null;
    const comparison = bt ? compareTicks(t.stats, bt.stats, { id: base!.id, name: base!.name, startedAt: base!.startedAt }) : null;
    return { insights: insightsOf(t, comparison), comparison, history: history.filter((h) => h.id !== id).map(({ id: i, name, state, startedAt, count, p95 }) => ({ id: i, name, state, startedAt, count, p95 })) };
  }

  runInfos(): RunInfo[] {
    const live = this.registry.all().map((s): RunInfo => { const l = this.launches.get(s.id); return { id: s.id, name: s.name, state: s.state, kind: l?.kind === 'jmx' || !l ? 'plan' : l.kind, file: l?.file, again: !!l }; });
    // Finished runs of earlier sessions (on disk), oldest first like the live ones.
    const past = listHistory(this.runsDir, 30).filter((h) => !live.some((x) => x.id === h.id)).reverse()
      .map((h): RunInfo => ({ id: h.id, name: h.name, state: h.state, kind: (h.kind === 'jmx' ? 'plan' : h.kind) as RunInfo['kind'], file: h.file, again: !!h.file && fs.existsSync(h.file) }));
    return [...past, ...live];
  }
  private announce(current?: string) { const runs = this.runInfos(); for (const pg of this.pages) pg.post({ type: 'runs', runs, current }); }

  /** Values for __ENV names the user stored (secret storage), asking once for missing ones. */
  private async envValues(names: string[], given: Record<string, string>): Promise<Record<string, string> | null> {
    const env: Record<string, string> = {};
    for (const n of names) {
      if (n in given || /^(DMETER_|K6_)/.test(n)) continue;
      // Dmeter's own store, then the Hub builder's (the same secret storage), before asking.
      let v = (await this.p.secrets.get(envSecretKey(n))) ?? (await this.p.secrets.get(`netPerf.secret.${n}`));
      if (v === undefined) {
        v = await this.p.dialogs.input({ title: `Value of ${n}`, prompt: `The script reads __ENV.${n}. Kept in the secret storage, given to k6 in its environment, never written to a file. Leave empty if it has a default.`, password: true });
        if (v === undefined) return null;
        await this.p.secrets.set(envSecretKey(n), v);
      }
      if (v !== '') env[n] = v;
    }
    return env;
  }

  /** Public hosts need a yes once (the same list as plans and the Hub). */
  private async hostsOk(hosts: string[]): Promise<boolean> {
    const ask = hostsNeedingConfirmation(hosts, false, this.p.kv.get<string[]>(CONFIRMED, []));
    if (!ask.length) return true;
    const ok = await this.p.dialogs.confirm(`Load test ${ask.join(', ')}?`, 'These are public hosts. Load test only systems you own or have permission to test.', 'I may test these hosts');
    if (ok !== 'I may test these hosts') return false;
    await this.p.kv.update(CONFIRMED, [...new Set([...this.p.kv.get<string[]>(CONFIRMED, []), ...ask])]);
    return true;
  }

  private newRun(name: string, mode: 'local' | 'distributed', kind: 'script' | 'suite' | 'jmx', file: string, opts: ScriptRunOptions): RunSession {
    const runId = `${kind[0]}${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`;
    const runDir = path.join(this.p.storageDir, 'runs', runId);
    fs.mkdirSync(runDir, { recursive: true });
    const s = this.registry.add(new RunSession(runId, name, mode, { max: this.p.settings().resultsTreeMax }, runDir));
    if (kind !== 'jmx') s.stats = new PlanStats('k6');
    this.launches.set(runId, { kind, file, opts });
    try { fs.writeFileSync(path.join(runDir, 'meta.json'), JSON.stringify({ kind, file })); } catch { /* history works without it */ }
    for (const pg of this.pages) this.attach(pg, s.id);
    this.announce(s.id);
    this.p.onSession?.(s);
    return s;
  }

  /** Any k6 script: here, or split over load nodes (by weight). Its local modules and data files go along. */
  async startScript(file: string, opts: ScriptRunOptions = {}): Promise<RunSession | undefined> {
    const { prepareScript, inspectScript, pickNodes, runDistributed, runPlanLocally } = await heavy();
    const prep = prepareScript(file);
    for (const w of prep.warnings) this.p.log.info(w);
    if (prep.errors.length) throw new Error(prep.errors.join('; '));
    if (!(await this.hostsOk(prep.hosts))) return undefined;
    const env = await this.envValues(prep.bundle.envNames, opts.vars ?? {});
    if (!env) return undefined;
    const chosen = this.nodes().filter((n) => opts.nodeIds?.includes(n.id));
    const { nodes, weights } = opts.weights && Object.keys(opts.weights).length ? pickNodes(chosen, opts.weights) : { nodes: chosen, weights: undefined };
    if (opts.nodeIds?.length && !nodes.length) throw new Error('None of the chosen nodes matches the weights.');
    const s = this.newRun(path.basename(file), nodes.length ? 'distributed' : 'local', 'script', file, opts);
    const set = this.p.settings();
    const exec = async () => {
      const bin = await this.p.k6Bin();
      if (nodes.length) {
        const info = await inspectScript(bin, file, env, opts.vars ?? {});
        if (info.usesBrowser) s.log('This script drives a browser (k6 browser): each node needs Chromium or Chrome installed.');
        await runDistributed(s, { runId: s.id, nodes, weights, hooks: this.hooks(), script: prep.source, scriptName: prep.bundle.entry, files: prep.bundle.files, secretEnv: env, vars: opts.vars, workDir: s.workDir!, thresholds: info.thresholds, rawMaxBytes: set.rawMaxMB * 1048576, locksDir: this.locksDir, extraOutputs: opts.outputs });
      } else {
        await runPlanLocally(s, { bin, script: file, workDir: s.workDir!, secretEnv: env, vars: opts.vars, rawMaxBytes: set.rawMaxMB * 1048576, locksDir: this.locksDir, heapLimitBytes: set.heapLimitMB * 1048576 });
      }
    };
    void exec().catch((e) => { s.log(String((e as Error).message)); s.finish('error', (e as Error).message); }).finally(() => this.finished(s, prep.hosts, prep.source));
    return s;
  }

  /** A .jmx file as it is, without opening the editor: here, or split over the chosen load nodes. */
  async startJmx(file: string, opts: ScriptRunOptions = {}): Promise<RunSession | undefined> {
    const { jmxToPlan, preparePlanRun, runDistributed, runPlanLocally } = await heavy();
    const { plan, report } = jmxToPlan(fs.readFileSync(file, 'utf8'));
    const work = path.join(this.p.storageDir, 'runs', `jmx-${Date.now().toString(36)}`);
    const prep = preparePlanRun(plan, { planDir: path.dirname(file), runDir: work });
    if (prep.missing.length) { fs.rmSync(work, { recursive: true, force: true }); throw new Error(`Data files not found: ${prep.missing.join(', ')}`); }
    if (!(await this.hostsOk(prep.gen.hosts))) { fs.rmSync(work, { recursive: true, force: true }); return undefined; }
    const env = await this.secretEnv(plan, prep.envNames);
    if (!env) { fs.rmSync(work, { recursive: true, force: true }); return undefined; }
    const nodes = this.nodes().filter((n) => opts.nodeIds?.includes(n.id));
    const s = this.newRun(plan.name || path.basename(file), nodes.length ? 'distributed' : 'local', 'jmx', file, opts);
    for (const u of report.unsupported) s.log(`Kept, not run: ${u.path} (${u.element})`);
    for (const w of prep.gen.warnings) s.log(`Warning: ${w}`);
    const set = this.p.settings();
    const thresholds = rows(plan.props.thresholds).map((r) => ({ metric: str(r.metric as string), expr: str(r.expr as string) })).filter((t) => t.metric && t.expr);
    const exec = async () => {
      if (nodes.length) await runDistributed(s, { runId: s.id, nodes, hooks: this.hooks(), script: prep.gen.script, files: prep.files, secretEnv: env, workDir: s.workDir!, thresholds, rawMaxBytes: set.rawMaxMB * 1048576, locksDir: this.locksDir });
      else await runPlanLocally(s, { bin: await this.p.k6Bin(), script: prep.scriptPath, workDir: s.workDir!, secretEnv: env, rawMaxBytes: set.rawMaxMB * 1048576, locksDir: this.locksDir, tempDir: work, heapLimitBytes: set.heapLimitMB * 1048576 });
    };
    void exec().catch((e) => { s.log(String((e as Error).message)); s.finish('error', (e as Error).message); }).finally(() => { fs.rmSync(work, { recursive: true, force: true }); void this.finished(s, prep.gen.hosts, prep.gen.script); });
    return s;
  }

  /** A suite (QPT YAML): its workflows and steps on the agents they name, as one run. */
  async startSuite(file: string, opts: ScriptRunOptions = {}): Promise<RunSession | undefined> {
    const { loadQpt, runSuite, runDistributed, runPlanLocally, prepareScript, inspectScript } = await heavy();
    const suite = loadQpt(fs.readFileSync(file, 'utf8'), file);
    const urls = suite.workflows.flatMap((w) => w.steps.flatMap((st) => [...st.calls.map((c) => c.url), st.page?.url ?? ''])).filter(Boolean);
    if (!(await this.hostsOk([...new Set(urls.flatMap((u) => hostsOfScript(`http.get(${JSON.stringify(u)})`)))]))) return undefined;
    const all = this.nodes();
    const chosen = opts.nodeIds?.length ? all.filter((n) => opts.nodeIds!.includes(n.id)) : all;
    const usesAgents = suite.workflows.some((w) => w.steps.some((st) => Object.keys(st.agents).some((k) => k !== 'local')));
    const s = this.newRun(suite.name, usesAgents || opts.everywhere ? 'distributed' : 'local', 'suite', file, opts);
    suite.outputs.push(...(opts.outputs ?? []));
    const set = this.p.settings();
    void runSuite(s, suite, {
      k6Bin: () => this.p.k6Bin(), runLocal: runPlanLocally, runDistributed, prepareScript, inspectScript, hooks: this.hooks(), nodes: chosen,
      defaultNodes: opts.everywhere ? chosen : undefined, locksDir: this.locksDir, vars: opts.vars, rawMaxBytes: set.rawMaxMB * 1048576,
      filter: { tags: opts.tags, excludeTags: opts.excludeTags },
    }).catch((e) => { s.log(String((e as Error).message)); s.finish('error', (e as Error).message); }).finally(() => this.finished(s, urls, fs.readFileSync(file, 'utf8')));
    return s;
  }

  private async secretEnv(plan: PlanNode, names: string[], page?: Page): Promise<Record<string, string> | null> {
    const env: Record<string, string> = {};
    for (const n of names) {
      // Only values the user stored for this purpose: the editor's own environment is never handed to k6.
      let v = await this.p.secrets.get(envSecretKey(n));
      if (v === undefined) {
        v = await this.p.dialogs.input({ title: `Value of ${n}`, prompt: `The plan reads \${__env(${n})}. Kept in the secret storage, given to k6 in its environment, never written to a file.`, password: true });
        if (v === undefined) { this.toast(page, `Not started: ${n} has no value.`, 'error'); return null; }
        await this.p.secrets.set(envSecretKey(n), v);
      }
      env[n] = v;
    }
    void plan;
    return env;
  }

  async start(page: Page, plan: PlanNode, target: RunTarget, editedScript?: string): Promise<RunSession | undefined> {
    const planKey = this.doc.path ?? plan.id;
    const running = this.registry.activeFor(planKey);
    if (running && !target.allowParallel && (await this.p.dialogs.confirm(`"${plan.name}" is already running.`, 'Start a second run of the same plan at the same time?', 'Start another')) !== 'Start another') {
      this.attach(page, running.id);
      return undefined;
    }
    const { preparePlanRun } = await heavy();
    const runId = `p${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`;
    const runDir = path.join(this.p.storageDir, 'plan-runs', runId);
    const work = path.join(runDir, '.work');
    const planDir = this.doc.path ? path.dirname(this.doc.path) : this.p.storageDir;
    const prep = preparePlanRun(plan, { planDir, runDir: work });
    if (editedScript) fs.writeFileSync(prep.scriptPath, editedScript);
    if (prep.missing.length) { fs.rmSync(runDir, { recursive: true, force: true }); this.toast(page, `Data files not found: ${prep.missing.join(', ')}`, 'error'); return undefined; }
    // Public hosts: ask once per host (the same list as the 0.3.0 tests), unless the run is smoke-sized.
    const sh = prep.gen.shape;
    const hosts = [...new Set([...prep.gen.hosts, ...(editedScript ? hostsOfScript(editedScript) : [])])];
    const ask = hostsNeedingConfirmation(hosts, !editedScript && sh.vus <= 1 && sh.iterations > 0 && sh.iterations <= 5, this.p.kv.get<string[]>(CONFIRMED, []));
    if (ask.length) {
      const ok = await this.p.dialogs.confirm(`Load test ${ask.join(', ')}?`, 'These are public hosts. Load test only systems you own or have permission to test.', 'I may test these hosts');
      if (ok !== 'I may test these hosts') { fs.rmSync(runDir, { recursive: true, force: true }); return undefined; }
      await this.p.kv.update(CONFIRMED, [...new Set([...this.p.kv.get<string[]>(CONFIRMED, []), ...ask])]);
    }
    const env = await this.secretEnv(plan, prep.envNames, page);
    if (!env) { fs.rmSync(runDir, { recursive: true, force: true }); return undefined; }
    const set = this.p.settings();
    const nodes = target.where === 'nodes' ? this.nodes().filter((n) => (target.nodeIds?.length ? target.nodeIds.includes(n.id) : true) && (!target.labels?.length || n.labels.some((l) => target.labels!.includes(l)))) : [];
    if (target.where === 'nodes' && !nodes.length) { this.toast(page, 'No nodes selected.', 'error'); return undefined; }
    const s = this.registry.add(new RunSession(runId, plan.name, nodes.length ? 'distributed' : 'local', { max: set.resultsTreeMax }, runDir));
    s.planKey = planKey;
    for (const pg of this.pages) this.attach(pg, s.id);
    this.p.onSession?.(s);
    const thresholds = rows(this.doc.plan.id === plan.id ? plan.props.thresholds : plan.props.thresholds).map((r) => ({ metric: str(r.metric as string), expr: str(r.expr as string) })).filter((t) => t.metric && t.expr);
    const exec = async () => {
      if (nodes.length) {
        const { runDistributed } = await heavy();
        await runDistributed(s, { runId, nodes, hooks: this.hooks(), script: editedScript ?? prep.gen.script, files: prep.files, secretEnv: env, workDir: runDir, tunnels: target.tunnels, thresholds, rawMaxBytes: set.rawMaxMB * 1048576, locksDir: this.locksDir });
        fs.rmSync(work, { recursive: true, force: true });
      } else {
        const { runPlanLocally } = await heavy();
        await runPlanLocally(s, { bin: await this.p.k6Bin(), script: prep.scriptPath, workDir: runDir, secretEnv: env, rawMaxBytes: set.rawMaxMB * 1048576, locksDir: this.locksDir, tempDir: work, heapLimitBytes: set.heapLimitMB * 1048576 });
      }
    };
    void exec().catch((e) => { s.log(String((e as Error).message)); s.finish('error', (e as Error).message); }).finally(() => this.finished(s, prep.gen.hosts, editedScript ?? prep.gen.script));
    return s;
  }

  private async finished(s: RunSession, hosts: string[], script: string) {
    try {
      const { planReportHtml, planRunRecord, runReportHtml } = await heavy();
      const t = s.tick();
      if (s.workDir) {
        fs.writeFileSync(path.join(s.workDir, 'summary.json'), JSON.stringify({ ...t, log: undefined, samples: undefined }, null, 2));
        s.reportPath = path.join(s.workDir, 'report.html');
        if (this.launches.has(s.id)) { const a = await this.analyse(s.id); fs.writeFileSync(s.reportPath, runReportHtml(t, { insights: a?.insights, comparison: a?.comparison })); }
        else fs.writeFileSync(s.reportPath, planReportHtml(t, s.samples));
      }
      await this.p.saveRun?.(planRunRecord(t, { id: s.id, hosts, script }));
    } catch (e) { this.p.log.error(`Saving the run: ${(e as Error).message}`); }
    s.emit();
    this.p.onSession?.(s);
    this.announce();
  }

  /** At start: runs a crashed editor left behind. Their k6 is stopped after asking; results kept as Interrupted. */
  async recover(): Promise<number> {
    const { findOrphans, stopOrphan } = await heavy();
    const orphans = await findOrphans(this.locksDir);
    if (!orphans.length) return 0;
    const live = orphans.filter((o) => o.k6Running);
    let stop = false;
    if (live.length) stop = (await this.p.dialogs.confirm(`k6 is still running for ${live.length} Dmeter run(s) from a session that ended unexpectedly.`, live.map((o) => `${o.lock.name} (k6 pid ${o.lock.k6Pid}, started ${o.lock.startedAt})`).join('\n'), 'Stop them')) === 'Stop them';
    const { recoverOrphans } = await heavy();
    const rec = await recoverOrphans(this.locksDir, { stopK6: async (o) => (stop ? stopOrphan(o) : false) });
    const { planRunRecord } = await heavy();
    for (const r of rec) await this.p.saveRun?.(planRunRecord(r.tick, { id: r.orphan.lock.runId })).catch(() => undefined);
    this.p.log.info(`Recovered ${rec.length} interrupted run(s).`);
    return rec.length;
  }

  /** Closing: end every run within the budget (k6 children, SSH, files). */
  async dispose(budgetMs = 4000) { await this.registry.abortAll(budgetMs); for (const pg of this.pages) pg.pump?.dispose(); this.pages.clear(); }

  stopActive(hard = true) { for (const s of this.registry.active) (hard ? s.stop() : s.shutdown()); }

  /* ---------- messages ---------- */

  private async receive(page: Page, m: FromPlanPage) {
    switch (m.type) {
      case 'ready':
        page.post({ type: 'init', doc: this.doc, nodes: await this.nodeViews(), runs: this.runInfos(), tickMs: 1000, ai: !!this.p.aiEnabled?.(), tab: this.pendingTab });
        this.pendingTab = undefined;
        this.attach(page);
        break;
      case 'plan:new': this.setDoc({ plan: newPlan() }); break;
      case 'plan:open': {
        const f = await this.p.dialogs.openFile({ title: 'Open a JMeter Test Plan', filters: { 'JMeter Test Plan': ['jmx'] } });
        if (f) await this.openFile(f);
        break;
      }
      case 'plan:changed': this.doc = { ...this.doc, plan: normalizePlan(m.plan), dirty: true }; void this.p.kv.update(LAST_PLAN, this.doc); break;
      case 'plan:save': {
        const plan = normalizePlan(m.plan);
        let file = m.saveAs ? undefined : this.doc.path;
        if (!file) file = await this.p.dialogs.saveFile({ title: 'Save the Test Plan', defaultPath: `${plan.name.replace(/[^\w.-]+/g, '_') || 'plan'}.jmx`, filters: { 'JMeter Test Plan': ['jmx'] } });
        if (!file) return;
        const { planToJmx, extractSecrets } = await heavy();
        const { planToK6 } = await heavy();
        // Literal passwords and auth headers never reach a file: they move to the secret storage and the
        // plan reads them with ${__env(NAME)}.
        const moved = extractSecrets(plan);
        for (const x of moved) await this.p.secrets.set(envSecretKey(x.name), x.value);
        if (moved.length) { this.toast(page, `Moved ${moved.length} secret(s) to the secret storage: ${moved.map((x) => x.name).join(', ')}.`); this.setDoc({ plan, path: this.doc.path }); }
        fs.writeFileSync(file, planToJmx(plan));
        const scriptPath = file.replace(/\.jmx$/i, '') + '.k6.js';
        fs.writeFileSync(scriptPath, planToK6(plan, { fileName: (f) => f }).script);
        this.doc = { plan, path: file, dirty: false };
        await this.p.kv.update(LAST_PLAN, this.doc);
        page.post({ type: 'saved', path: file, scriptPath });
        break;
      }
      case 'plan:script': {
        const { planToK6 } = await heavy();
        const { loadIncludes } = await heavy();
        const plan = normalizePlan(m.plan);
        const g = planToK6(plan, { includes: this.doc.path ? loadIncludes(plan, path.dirname(this.doc.path)) : {} });
        page.post({ type: 'script', script: g.script, warnings: g.warnings, seq: m.seq });
        break;
      }
      case 'plan:scriptEditor': await this.p.dialogs.openText?.(m.script, 'javascript'); break;
      case 'plan:secrets': {
        const { envNamesOfPlan } = await heavy();
        const names: Record<string, boolean> = {};
        for (const n of envNamesOfPlan(normalizePlan(m.plan))) names[n] = (await this.p.secrets.get(envSecretKey(n))) !== undefined;
        page.post({ type: 'secretState', names });
        break;
      }
      case 'plan:secret': {
        if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(m.name)) return;
        const v = await this.p.dialogs.input({ title: `Value of ${m.name}`, prompt: 'Kept in the secret storage; given to k6 in its environment. Empty removes it.', password: true });
        if (v === undefined) return;
        if (v === '') await this.p.secrets.delete(envSecretKey(m.name)); else await this.p.secrets.set(envSecretKey(m.name), v);
        page.post({ type: 'secretState', names: { [m.name]: v !== '' } });
        break;
      }
      case 'run:start': await this.start(page, normalizePlan(m.plan), m.target, m.script); break;
      case 'run:stop': this.registry.get(m.id)?.stop(); break;
      case 'run:explain': {
        const ai = await this.p.ai?.();
        if (!ai) { page.post({ type: 'explanation', id: m.id, error: 'AI is turned off (setting dmeter.ai.enabled).' }); break; }
        const a = await this.analyse(m.id, m.baseId);
        const live = this.registry.get(m.id);
        const t = live?.final ? live.tick() : readSummary(path.join(this.runsDir, m.id));
        if (!a || !t) { page.post({ type: 'explanation', id: m.id, error: 'Only finished runs can be explained.' }); break; }
        try { const { explainRun } = await heavy(); page.post({ type: 'explanation', id: m.id, text: await explainRun(ai, t, a.insights, a.comparison), by: ai.name }); }
        catch (e) { page.post({ type: 'explanation', id: m.id, error: (e as Error).message }); }
        break;
      }
      case 'view:plan': this.p.onView?.('plan'); break;
      case 'run:analyse': { const a = await this.analyse(m.id, m.baseId); if (a) page.post({ type: 'analysis', id: m.id, ...a }); break; }
      case 'run:again': { const l = this.launches.get(m.id); if (l) await (l.kind === 'suite' ? this.startSuite(l.file, l.opts) : l.kind === 'jmx' ? this.startJmx(l.file, l.opts) : this.startScript(l.file, l.opts)); break; }
      case 'run:shutdown': this.registry.get(m.id)?.shutdown(); break;
      case 'run:attach': this.attach(page, m.id); break;
      case 'run:sample': page.post({ type: 'sample', sample: this.registry.get(m.runId)?.sample(m.sampleId) ?? null }); break;
      case 'run:report': {
        const s = this.registry.get(m.id);
        if (!s) {
          const file = path.join(this.runsDir, m.id, 'report.html');
          if (fs.existsSync(file)) { const dest = await this.p.dialogs.saveFile({ title: 'Save the HTML report', defaultPath: `${m.id}.html`, filters: { HTML: ['html'] } }); if (dest) { fs.copyFileSync(file, dest); await this.p.dialogs.openPath?.(dest); } }
          return;
        }
        if (!s?.final) { this.toast(page, 'The report is written when the run ends.'); return; }
        const dest = await this.p.dialogs.saveFile({ title: 'Save the HTML report', defaultPath: `${s.name.replace(/[^\w.-]+/g, '_')}-${s.id}.html`, filters: { HTML: ['html'] } });
        if (!dest) return;
        const { planReportHtml, runReportHtml } = await heavy();
        if (this.launches.has(s.id)) { const a = await this.analyse(s.id); fs.writeFileSync(dest, runReportHtml(s.tick(), { insights: a?.insights, comparison: a?.comparison })); }
        else fs.writeFileSync(dest, planReportHtml(s.tick(), s.samples));
        await this.p.dialogs.openPath?.(dest);
        break;
      }
      case 'nodes:save': {
        const n = normalizeNode({ ...m.node, id: m.node.id || `n${Date.now().toString(36)}` });
        const e = validateNode(n);
        if (e.length) { this.toast(page, e.join(' '), 'error'); return; }
        const list = this.nodes().filter((x) => x.id !== n.id);
        const at = this.nodes().findIndex((x) => x.id === n.id);
        list.splice(at < 0 ? list.length : at, 0, n);
        await this.p.kv.update(NODES, list);
        await this.sendNodes();
        break;
      }
      case 'nodes:remove': {
        const n = this.nodes().find((x) => x.id === m.id);
        if (!n || (await this.p.dialogs.confirm(`Remove the node ${n.name}?`, 'Its stored password and passphrase are removed too.', 'Remove')) !== 'Remove') return;
        await this.p.kv.update(NODES, this.nodes().filter((x) => x.id !== m.id));
        for (const w of ['password', 'passphrase', 'jump-password', 'jump-passphrase']) await this.p.secrets.delete(`dmeter.node.${m.id}.${w}`);
        await this.sendNodes();
        break;
      }
      case 'nodes:secret': {
        const n = this.nodes().find((x) => x.id === m.id);
        if (!n) return;
        const v = await this.p.dialogs.input({ title: `${n.name}: ${m.what.replace('-', ' ')}`, prompt: 'Kept in the secret storage. Empty removes it.', password: true });
        if (v === undefined) return;
        if (v === '') await this.p.secrets.delete(`dmeter.node.${m.id}.${m.what}`); else await this.p.secrets.set(`dmeter.node.${m.id}.${m.what}`, v);
        await this.sendNodes();
        break;
      }
      case 'nodes:test':
        await this.withNode(page, m.id, 'Testing…', async (n) => {
          const { connectNode } = await heavy();
          const { testConnection } = await heavy();
          const c = await connectNode(n, this.hooks());
          try { this.reports.set(n.id, { ...(await testConnection(c)), at: new Date().toISOString() }); } finally { c.close(); }
        });
        await this.sendNodes();
        break;
      case 'nodes:installK6':
        await this.withNode(page, m.id, 'Installing k6…', async (n) => {
          const { connectNode } = await heavy();
          const { installK6 } = await heavy();
          const c = await connectNode(n, this.hooks());
          try {
            const out = await installK6(c, { source: m.source, getArchive: async (_f, url) => Buffer.from(await (await fetch(url)).arrayBuffer()) });
            this.toast(page, `${n.name}: ${out}`);
          } finally { c.close(); }
        });
        await this.sendNodes();
        break;
      case 'nodes:forgetKey': {
        const n = this.nodes().find((x) => x.id === m.id);
        if (!n) return;
            await this.known.remove(hostKeyId(n.host, n.port));
        await this.sendNodes();
        break;
      }
    }
  }

  async openFile(file: string) {
    const { jmxToPlan } = await heavy();
    const { plan, report } = jmxToPlan(fs.readFileSync(file, 'utf8'));
    // Secrets found in the file go to the secret storage; the plan reads them with ${__env(NAME)}.
    for (const s of report.secrets) await this.p.secrets.set(envSecretKey(s.name), s.value);
    this.setDoc({ plan, path: file }, { ...report, secrets: report.secrets.map((s) => ({ ...s, value: '' })) });
  }

  private setDoc(doc: PlanDoc, report?: import('./heavy').ImportReport) {
    this.doc = doc;
    void this.p.kv.update(LAST_PLAN, doc);
    for (const pg of this.pages) pg.post({ type: 'doc', doc, report });
  }
}
