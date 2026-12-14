/**
 * The extension host side of Devvy Perf's load tests: finding or downloading k6, the collections on disk,
 * the run queue and its executor, run history, secrets, the safety prompt, regressions and scheduled
 * re-runs. The Perf Hub, the side bar and the commands all use this one service.
 */
import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AS_WRITTEN, CollectionStore, newId, runVars, scenarioScript, slug, type Collection } from './core/k6/collections';
import { envNamesIn, generateScript, readSpecFrom } from './core/k6/generate';
import { assetFor, downloadK6, findK6, K6_VERSION, type K6Info } from './core/k6/k6bin';
import { normalizeSpec, type TestSpec } from './core/k6/model';
import { isSmokeSized } from './core/k6/profiles';
import { RunQueue, type Execution, type QueueItem, type RunTarget } from './core/k6/queue';
import { indexEntry, statusOf, type LiveSnapshot, type RunRecord } from './core/k6/results';
import { startRun } from './core/k6/runner';
import { hostsNeedingConfirmation, hostsOfScript, hostsOfSpec } from './core/k6/safety';
import { baselineKey, DEFAULT_REGRESSION, referenceFor, regressions, RunStore, type Regression } from './core/k6/store';

const CONFIRMED = 'netPerf.k6.confirmedHosts';
const SCHEDULE_STATE = 'netPerf.schedule.lastRun';
const cfg = () => vscode.workspace.getConfiguration('netPerf');

export interface AdhocRun { script: string; spec: TestSpec | null; name: string; file?: string }

export class PerfService {
  k6: K6Info | null = null;
  readonly queue: RunQueue;
  readonly runs: RunStore;
  readonly live = new Map<string, LiveSnapshot>();
  readonly logs = new Map<string, string>();
  private adhoc = new Map<string, AdhocRun>();
  private changed = new vscode.EventEmitter<'runs' | 'collections' | 'k6' | 'queue'>();
  readonly onChange = this.changed.event;
  private liveEv = new vscode.EventEmitter<{ itemId: string; snapshot: LiveSnapshot }>();
  readonly onLive = this.liveEv.event;
  private k6Checked: Promise<K6Info | null> | null = null;
  private timer: NodeJS.Timeout | undefined;

  constructor(private ctx: vscode.ExtensionContext) {
    this.runs = new RunStore(ctx.globalState, path.join(ctx.globalStorageUri.fsPath, 'runs'));
    this.queue = new RunQueue((it) => this.execute(it), Math.max(1, Number(cfg().get('runs.concurrency')) || 1));
    this.queue.onChange(() => this.changed.fire('queue'));
    // The schedule check runs only while scheduled runs are turned on (no timer otherwise).
    const sched = () => {
      const on = cfg().get('schedule.enabled') === true;
      if (on && !this.timer) { this.timer = setInterval(() => void this.scheduled(), 60_000); this.timer.unref?.(); }
      if (!on && this.timer) { clearInterval(this.timer); this.timer = undefined; }
    };
    sched();
    ctx.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('netPerf.schedule')) sched(); }));
    ctx.subscriptions.push({ dispose: () => { if (this.timer) clearInterval(this.timer); this.queue.stopAll(); } });
  }

  /* ---------- storage ---------- */

  get root(): string {
    const ws = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (ws && ws.scheme === 'file' && cfg().get('perf.storage') !== 'global') return path.join(ws.fsPath, '.devvy', 'perf');
    return path.join(this.ctx.globalStorageUri.fsPath, 'perf');
  }
  get inWorkspace() { return this.root.startsWith(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '\0'); }
  collections(): CollectionStore {
    const s = new CollectionStore(this.root);
    // Temporary run scripts never belong in git.
    const gi = path.join(this.root, '.gitignore');
    if (!fs.existsSync(gi)) { try { fs.mkdirSync(this.root, { recursive: true }); fs.writeFileSync(gi, 'tests/.devvy-run-*\nci/*/results/\n'); } catch { /* read-only */ } }
    return s;
  }
  collectionsChanged() { this.changed.fire('collections'); }
  runsChanged() { this.changed.fire('runs'); }

  /* ---------- k6 ---------- */

  refreshK6(): Promise<K6Info | null> {
    this.k6Checked = findK6(cfg().get<string>('k6.path'), this.ctx.globalStorageUri.fsPath).then((k) => { this.k6 = k; this.changed.fire('k6'); return k; });
    return this.k6Checked;
  }
  getK6(): Promise<K6Info | null> { return this.k6 ? Promise.resolve(this.k6) : this.k6Checked ?? this.refreshK6(); }

  /** k6, or (asking first when interactive) download the pinned version. */
  async ensureK6(interactive: boolean): Promise<K6Info | null> {
    const k = await this.getK6() ?? await this.refreshK6();
    if (k || !interactive) return k;
    const pick = await vscode.window.showInformationMessage(`Load tests run with k6, which was not found. Download k6 ${K6_VERSION} (about 30 MB, checked against its published sha256) into VS Code's storage for this extension?`, { modal: true, detail: 'k6 is open source (AGPL-3.0), downloaded from its GitHub releases, not bundled. Or install it yourself and set netPerf.k6.path.' }, 'Download k6', 'Set path…');
    if (pick === 'Set path…') { void vscode.commands.executeCommand('workbench.action.openSettings', 'netPerf.k6.path'); return null; }
    if (pick !== 'Download k6') return null;
    return this.download();
  }

  async download(): Promise<K6Info | null> {
    if (!assetFor()) { void vscode.window.showErrorMessage(`There is no k6 download for ${process.platform}/${process.arch} here: install k6 and set netPerf.k6.path.`); return null; }
    try {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Downloading k6 ${K6_VERSION}`, cancellable: true }, async (p, token) => {
        const ac = new AbortController();
        token.onCancellationRequested(() => ac.abort());
        let last = 0;
        await downloadK6(this.ctx.globalStorageUri.fsPath, (done, total) => { const pct = total ? Math.floor((done / total) * 100) : 0; if (pct > last) { p.report({ increment: pct - last, message: `${(done / 1e6).toFixed(1)} MB` }); last = pct; } }, ac.signal);
      });
    } catch (e) { void vscode.window.showErrorMessage(`k6 was not installed: ${(e as Error).message}`); return null; }
    const k = await this.refreshK6();
    if (k) void vscode.window.showInformationMessage(`k6 ${k.version} is ready.`);
    return k;
  }

  /* ---------- secrets ---------- */

  private secretKey(name: string, colId?: string, env?: string) { return colId && env ? `netPerf.secret.${colId}/${env}/${name}` : `netPerf.secret.${name}`; }
  async getSecret(name: string, colId?: string, env?: string): Promise<string | undefined> {
    return (colId && env ? await this.ctx.secrets.get(this.secretKey(name, colId, env)) : undefined) ?? await this.ctx.secrets.get(this.secretKey(name));
  }
  async hasSecret(name: string, colId?: string, env?: string) { return (await this.getSecret(name, colId, env)) !== undefined; }
  async promptSecret(name: string, colId?: string, env?: string): Promise<boolean> {
    const v = await vscode.window.showInputBox({ title: `Secret ${name}${env ? ` (${env})` : ''}`, prompt: 'Kept in VS Code\'s secret storage; given to k6 in its environment when a test runs, never written into a script.', password: true, ignoreFocusOut: true });
    if (v === undefined) return false;
    if (v === '') await this.ctx.secrets.delete(this.secretKey(name, colId, env)); else await this.ctx.secrets.store(this.secretKey(name, colId, env), v);
    return true;
  }
  async storeSecret(name: string, value: string) { if (value) await this.ctx.secrets.store(this.secretKey(name), value); }

  /* ---------- safety ---------- */

  confirmedHosts(): string[] { return this.ctx.globalState.get<string[]>(CONFIRMED, []); }

  /** Ask once per public host, before a run bigger than a smoke test. False when the user says no. */
  async confirmHosts(hosts: string[]): Promise<boolean> {
    if (!hosts.length) return true;
    const pick = await vscode.window.showWarningMessage(`Load test ${hosts.join(', ')}?`, {
      modal: true,
      detail: `This run is bigger than a smoke test, against ${hosts.length > 1 ? 'hosts that are' : 'a host that is'} not this computer or a private network. Only load test servers you own or have written permission to test: load from many virtual users can look like, and act like, an attack. You are asked once per host.`,
    }, 'I own it or may test it');
    if (pick !== 'I own it or may test it') return false;
    await this.ctx.globalState.update(CONFIRMED, [...new Set([...this.confirmedHosts(), ...hosts.map((h) => h.toLowerCase())])]);
    return true;
  }

  /** The hosts a target reaches and whether its load is smoke-sized. */
  targetShape(t: RunTarget): { hosts: string[]; smoke: boolean; name: string } {
    const store = this.collections();
    if (t.collectionId && t.testId) {
      const c = store.get(t.collectionId);
      const test = c?.tests.find((x) => x.id === t.testId);
      if (!c || !test) throw new Error('That test is no longer in the collection.');
      const src = store.readScript(test);
      const sc = test.scenarios.find((s) => s.name === t.scenario);
      const vars = runVars(c, t.environment, sc);
      const spec = readSpecFrom(src);
      const load = sc?.load ?? (spec ? normalizeSpec(spec).load : undefined);
      return { hosts: spec ? hostsOfSpec(normalizeSpec(spec), vars) : hostsOfScript(src, vars), smoke: load ? isSmokeSized(load) : false, name: test.name };
    }
    const a = t.scriptPath?.startsWith('adhoc:') ? this.adhoc.get(t.scriptPath.slice(6)) : undefined;
    const src = a?.script ?? (t.scriptPath ? fs.readFileSync(t.scriptPath, 'utf8') : '');
    const spec = a?.spec ?? readSpecFrom(src);
    return { hosts: spec ? hostsOfSpec(normalizeSpec(spec)) : hostsOfScript(src), smoke: spec ? isSmokeSized(normalizeSpec(spec).load) : false, name: t.label };
  }

  /* ---------- queueing ---------- */

  /** Register a script from the builder or an editor, to run once. */
  adhocTarget(a: AdhocRun): RunTarget {
    const token = newId();
    this.adhoc.set(token, a);
    return { scriptPath: `adhoc:${token}`, label: a.name };
  }

  /** Queue runs after checking k6 and the safety prompt. Returns the queued items (none when cancelled). */
  async enqueue(targets: RunTarget[], o: { tags?: string[]; notes?: string; interactive?: boolean } = {}): Promise<QueueItem[]> {
    if (!targets.length) return [];
    const interactive = o.interactive !== false;
    if (!(await this.ensureK6(interactive))) { if (interactive) void vscode.window.showWarningMessage('No k6: the run was not started.'); return []; }
    const ask = new Set<string>();
    for (const t of targets) {
      try { const s = this.targetShape(t); for (const h of hostsNeedingConfirmation(s.hosts, s.smoke, this.confirmedHosts())) ask.add(h); }
      catch (e) { void vscode.window.showErrorMessage((e as Error).message); return []; }
    }
    if (ask.size && (!interactive || !(await this.confirmHosts([...ask])))) {
      if (!interactive) void vscode.window.showWarningMessage(`Scheduled run skipped: confirm the hosts first (${[...ask].join(', ')}) by running it once yourself.`);
      return [];
    }
    return this.queue.enqueue(targets, o);
  }

  /** Targets for a whole collection or one folder of it, with a scenario. */
  collectionTargets(c: Collection, scenario: string, environment?: string, folder?: string): RunTarget[] {
    return c.tests.filter((t) => folder === undefined || t.folder === folder || t.folder.startsWith(`${folder}/`))
      .map((t) => ({ collectionId: c.id, testId: t.id, scenario: t.scenarios.some((s) => s.name === scenario) ? scenario : AS_WRITTEN, environment, label: t.name }));
  }

  /* ---------- running one item ---------- */

  private async execute(item: QueueItem): Promise<Execution> {
    const k6 = await this.getK6();
    if (!k6) throw new Error('k6 was not found.');
    const store = this.collections();
    let scriptFile: string, cleanup = () => undefined as void, vars: Record<string, string> = {}, secretNames: string[] = [], name = item.label;
    let colId: string | undefined, testId: string | undefined, scriptLabel = '';
    const shape = (() => { try { return this.targetShape(item); } catch { return { hosts: [] as string[] }; } })();
    if (item.collectionId && item.testId) {
      const c = store.get(item.collectionId), test = c?.tests.find((x) => x.id === item.testId);
      if (!c || !test) throw new Error('That test is no longer in the collection.');
      const abs = store.abs(test.file);
      const src = fs.readFileSync(abs, 'utf8');
      const sc = test.scenarios.find((s) => s.name === item.scenario);
      const content = scenarioScript(src, abs, sc, Number(cfg().get('k6.maxVUs')) || 1000);
      if (content === src) scriptFile = abs;
      else { scriptFile = path.join(path.dirname(abs), `.devvy-run-${item.id}.js`); fs.writeFileSync(scriptFile, content); cleanup = () => fs.rmSync(scriptFile, { force: true }); }
      vars = runVars(c, item.environment, sc);
      secretNames = [...new Set([...envNamesIn(content), ...(c.environments.find((e) => e.name === item.environment)?.secrets ?? [])])];
      name = test.name; colId = c.id; testId = test.id; scriptLabel = test.file;
    } else if (item.scriptPath?.startsWith('adhoc:')) {
      const a = this.adhoc.get(item.scriptPath.slice(6));
      if (!a) throw new Error('This run\'s script is gone (VS Code was restarted): run it again from the builder.');
      const dir = a.file ? path.dirname(a.file) : path.join(this.ctx.globalStorageUri.fsPath, 'tmp');
      fs.mkdirSync(dir, { recursive: true });
      scriptFile = path.join(dir, `.devvy-run-${item.id}.js`);
      fs.writeFileSync(scriptFile, a.script);
      cleanup = () => fs.rmSync(scriptFile, { force: true });
      secretNames = envNamesIn(a.script);
      testId = a.file ? `file:${a.file}` : `builder:${slug(a.name)}`; scriptLabel = a.file ?? '(builder)';
    } else if (item.scriptPath) {
      scriptFile = item.scriptPath;
      secretNames = envNamesIn(fs.readFileSync(scriptFile, 'utf8'));
      testId = `file:${scriptFile}`; scriptLabel = scriptFile;
    } else throw new Error('Nothing to run.');

    const secretEnv: Record<string, string> = {};
    for (const n of secretNames) { const v = await this.getSecret(n, colId, item.environment); if (v !== undefined) secretEnv[n] = v; }
    const workDir = path.join(this.ctx.globalStorageUri.fsPath, 'work', item.id);
    this.logs.set(item.id, '');
    let lastLive = 0;
    const h = startRun({
      bin: k6.bin, script: scriptFile, vars, secretEnv, workDir, snapshotMs: 1000,
      onSnapshot: (s) => { this.live.set(item.id, s); const now = Date.now(); if (now - lastLive > 900) { lastLive = now; this.liveEv.fire({ itemId: item.id, snapshot: s }); } },
      onLog: (t) => this.logs.set(item.id, ((this.logs.get(item.id) ?? '') + t).slice(-8000)),
    });
    const done = h.done.then(async (o) => {
      cleanup();
      fs.rmSync(workDir, { recursive: true, force: true });
      this.live.delete(item.id);
      const parts = o.agg.finish(o.summaryExport);
      const status = o.error ? 'error' : statusOf(o.exitCode, o.stopped, parts.thresholds);
      const errLine = o.error ?? (status === 'error' ? o.log.split('\n').filter((l) => /level=error|error|ERRO/i.test(l)).slice(-2).join(' ').slice(0, 400) || `k6 exited with code ${o.exitCode}` : undefined);
      const rec: RunRecord = {
        id: newId(), at: o.startedAt, finishedAt: o.finishedAt, name, testId, collectionId: colId, scenario: item.scenario, environment: item.environment, script: scriptLabel,
        k6Version: k6.version, source: 'local', status, exitCode: o.exitCode, tags: item.tags, notes: item.notes, hosts: shape.hosts, ...parts,
        log: status === 'error' || status === 'failed' ? o.log.slice(-4000) : undefined,
      };
      await this.runs.put(rec, { keepRuns: Number(cfg().get('runs.keep')) || 200, keepDays: Number(cfg().get('runs.keepDays')) || 0 });
      this.changed.fire('runs');
      this.notifyRegressions(rec);
      return { status, runId: rec.id, message: errLine };
    });
    return { done, stop: () => h.stop() };
  }

  /* ---------- regressions and baselines ---------- */

  regressionConfig() {
    const c = cfg();
    return { p95Pct: Number(c.get('regression.p95Percent')) || DEFAULT_REGRESSION.p95Pct, errRateAbs: (Number(c.get('regression.errorRatePoints')) || 1) / 100, rpsDropPct: Number(c.get('regression.rpsDropPercent')) || DEFAULT_REGRESSION.rpsDropPct };
  }

  regressionsFor(id: string): { list: Regression[]; kind?: 'baseline' | 'recent'; baselineId?: string } {
    const index = this.runs.index();
    const e = index.find((x) => x.id === id);
    if (!e) return { list: [] };
    const ref = referenceFor(e, index, this.runs.baselines());
    return { list: regressions(e, ref?.ref ?? null, this.regressionConfig()), kind: ref?.kind, baselineId: ref?.id };
  }

  private notifyRegressions(r: RunRecord) {
    const { list, kind } = this.regressionsFor(r.id);
    if (!list.length || cfg().get('regression.notify') === false) return;
    void vscode.window.showWarningMessage(`Perf regression in ${r.name}${r.scenario ? ` (${r.scenario})` : ''} vs ${kind === 'baseline' ? 'the baseline' : 'recent runs'}: ${list.map((x) => x.message).join('; ')}`, 'Open run').then((p) => { if (p) void vscode.commands.executeCommand('netPerf.openHub', { run: r.id }); });
  }

  async setBaseline(runId: string, on: boolean) {
    const e = this.runs.index().find((x) => x.id === runId);
    if (!e) return;
    await this.runs.setBaseline(on ? e : undefined, baselineKey(e.testId, e.scenario));
    this.changed.fire('runs');
  }

  async importRecords(records: RunRecord[]) {
    for (const r of records) await this.runs.put(r);
    await this.runs.applyRetention({ keepRuns: Number(cfg().get('runs.keep')) || 200, keepDays: Number(cfg().get('runs.keepDays')) || 0 });
    this.changed.fire('runs');
  }

  /* ---------- scheduled re-runs (off unless netPerf.schedule.enabled) ---------- */

  private async scheduled() {
    if (cfg().get('schedule.enabled') !== true) return;
    const last = this.ctx.globalState.get<Record<string, number>>(SCHEDULE_STATE, {});
    const now = Date.now();
    for (const c of this.collections().list()) {
      const s = c.schedule;
      if (!s?.enabled || !(s.everyMinutes >= 5)) continue;
      if (now - (last[c.id] ?? 0) < s.everyMinutes * 60_000) continue;
      if (this.queue.items.some((i) => i.collectionId === c.id && (i.status === 'queued' || i.status === 'running'))) continue;
      last[c.id] = now;
      await this.ctx.globalState.update(SCHEDULE_STATE, last);
      await this.enqueue(this.collectionTargets(c, s.scenario, s.environment), { tags: ['scheduled'], interactive: false });
    }
  }

  /** The builder's script for a spec, as it would be saved next to `file`. */
  generate(spec: TestSpec, file?: string): string {
    const s = normalizeSpec(spec);
    if (file) {
      // Proto paths relative to the script, so the saved test works on another computer.
      const rel = (p: string) => (path.isAbsolute(p) ? path.relative(path.dirname(file), p).split(path.sep).join('/') || '.' : p);
      for (const st of s.steps) if (st.type === 'grpc') { st.protoFiles = st.protoFiles.map(rel); st.importPaths = st.importPaths.map(rel); }
    }
    return generateScript(s, { maxVUs: Number(cfg().get('k6.maxVUs')) || 1000, scriptDir: file ? path.dirname(file) : undefined, relative: (from, to) => (path.isAbsolute(to) ? path.relative(from, to).split(path.sep).join('/') : to) });
  }

  indexEntryOf(r: RunRecord) { return indexEntry(r); }
}
