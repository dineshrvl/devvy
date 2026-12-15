/**
 * The Perf Hub: one editor tab for load tests. Dashboard (every test's latest status, trends, regressions),
 * collections (folders, scenarios, environments, run a test, folder or collection), the test builder
 * (REST, GraphQL, SOAP, gRPC, WebSocket, scenarios; imports; the generated k6 script), runs (queue, live
 * view, history, details, reports) and comparisons. The page never touches the network: every request,
 * file and k6 run happens here, in the extension host.
 */
import * as vscode from 'vscode';
import { RunPanel } from './runPanel';
import { planHost } from './planPanel';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { AS_WRITTEN, newCollection, normalizeCollection, slug, type Collection } from './core/k6/collections';
import { ciExport, importResults } from './core/k6/ci';
import { readSpecFrom } from './core/k6/generate';
import { fromCurl, fromHar, fromOpenApi, fromPostman, listOperations, looksLikeK6, parseOpenApi, type Imported } from './core/k6/importers';
import { K6_VERSION } from './core/k6/k6bin';
import { blankStep, newSpec, normalizeSpec, type GrpcStep, type Protocol, type TestSpec } from './core/k6/model';
import { loadProtoFiles, reflectMethods, sampleMessage, type ProtoSet } from './core/k6/proto';
import { endpointsCsv, runsCsv, type RunRecord } from './core/k6/results';
import { batchHtml, compareHtml, junitXml, runHtml, runMarkdown } from './core/k6/reports';
import { buildEnvelope, parseWsdl, type Wsdl } from './core/k6/wsdl';
import { PRESETS, presetProfile, presetThresholds } from './core/k6/profiles';
import type { PerfService } from './perfService';

type Msg = { type: string; [k: string]: any };

export interface BuilderOpen { spec?: TestSpec; script?: string; file?: string; collectionId?: string; testId?: string; protocol?: Protocol }

export class PerfHub {
  static current: PerfHub | undefined;
  private ready = false;
  private pending: Msg[] = [];
  private wsdl: Wsdl | null = null;
  private subs: vscode.Disposable[] = [];

  static show(ctx: vscode.ExtensionContext, svc: PerfService, open?: { tab?: string; run?: string; builder?: BuilderOpen }) {
    if (!PerfHub.current) {
      const panel = vscode.window.createWebviewPanel('netPerf.hub', 'Dmeter Hub', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'dist')] });
      panel.iconPath = vscode.Uri.joinPath(ctx.extensionUri, 'media', 'icon.png');
      PerfHub.current = new PerfHub(ctx, svc, panel);
    } else PerfHub.current.panel.reveal();
    const h = PerfHub.current;
    if (open?.builder) void h.openBuilder(open.builder);
    else if (open?.run) h.openRun(open.run);
    else if (open?.tab) h.send({ type: 'tab', tab: open.tab });
    return h;
  }

  private constructor(private ctx: vscode.ExtensionContext, private svc: PerfService, private panel: vscode.WebviewPanel) {
    panel.webview.html = this.html();
    panel.webview.onDidReceiveMessage((m: Msg) => this.receive(m).catch((e) => this.toast((e as Error).message, 'error')));
    panel.onDidDispose(() => { PerfHub.current = undefined; for (const s of this.subs) s.dispose(); });
    this.subs.push(
      svc.onChange((what) => { if (what === 'queue') this.send({ type: 'queue', items: svc.queue.items }); else this.sendState(); }),
      svc.onLive((l) => this.send({ type: 'live', itemId: l.itemId, snapshot: l.snapshot, log: svc.logs.get(l.itemId)?.slice(-3000) ?? '' })),
    );
    this.sendState();
  }

  send(m: Msg) { if (this.ready) void this.panel.webview.postMessage(m); else this.pending.push(m); }
  private toast(message: string, kind: 'info' | 'error' = 'info') { this.send({ type: 'toast', message, kind }); }

  sendState() {
    const k = this.svc.k6;
    const c = vscode.workspace.getConfiguration('netPerf');
    this.send({
      type: 'state', collections: this.svc.collections().list(), runs: this.svc.runs.index(), baselines: this.svc.runs.baselines(), queue: this.svc.queue.items,
      k6: k ? { version: k.version, source: k.source } : null, pinned: K6_VERSION, root: this.svc.root, inWorkspace: this.svc.inWorkspace,
      settings: { concurrency: this.svc.queue.concurrency, keep: Number(c.get('runs.keep')) || 200, keepDays: Number(c.get('runs.keepDays')) || 0, scheduleEnabled: c.get('schedule.enabled') === true, ...this.svc.regressionConfig() },
      presets: PRESETS, regressions: Object.fromEntries(this.svc.runs.index().slice(0, 300).map((e) => [e.id, this.svc.regressionsFor(e.id).list.map((x) => x.message)]).filter(([, v]) => (v as string[]).length)),
    });
  }

  openRun(id: string) {
    const r = this.svc.runs.get(id);
    if (!r) { this.toast('That run is no longer in the history.', 'error'); return; }
    const reg = this.svc.regressionsFor(id);
    this.send({ type: 'run', record: r, regressions: reg.list, refKind: reg.kind, baselineId: reg.baselineId });
  }

  async openBuilder(o: BuilderOpen) {
    let spec = o.spec, script = o.script, custom = false;
    if (!spec && script) { const s = readSpecFrom(script); if (s) spec = normalizeSpec(s); else custom = true; }
    if (!spec) spec = newSpec(o.protocol ?? 'http');
    spec = normalizeSpec(spec);
    if (!custom) script = this.svc.generate(spec, o.file);
    const secrets = await Promise.all(spec.secrets.map(async (n) => [n, await this.svc.hasSecret(n)] as const));
    this.send({ type: 'builder', spec, script, custom, file: o.file, collectionId: o.collectionId, testId: o.testId, secretsSet: Object.fromEntries(secrets) });
  }

  private async pickFile(filters: Record<string, string[]>, title: string): Promise<string | undefined> {
    const u = await vscode.window.showOpenDialog({ canSelectMany: false, filters, title, defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri });
    return u?.[0]?.fsPath;
  }

  private async saveAs(name: string, data: string | Buffer, filters: Record<string, string[]>) {
    const base = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(homedir());
    const uri = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.joinPath(base, name), filters });
    if (uri) { await vscode.workspace.fs.writeFile(uri, typeof data === 'string' ? Buffer.from(data, 'utf8') : data); void vscode.window.setStatusBarMessage(`Saved ${path.basename(uri.fsPath)}`, 3000); }
  }

  private async sendImported(imp: Imported, replace: boolean) {
    for (const s of imp.secrets) if (s.value) await this.svc.storeSecret(s.name, s.value);
    this.send({ type: 'imported', steps: imp.steps, env: imp.env, secrets: imp.secrets.map((s) => s.name), notes: imp.notes, replace });
  }

  async receive(m: Msg) {
    const store = this.svc.collections();
    switch (m.type) {
      case 'ready': this.ready = true; for (const p of this.pending.splice(0)) void this.panel.webview.postMessage(p); this.sendState(); void this.svc.getK6().then(() => this.sendState()); break;
      case 'refresh': await this.svc.refreshK6(); this.sendState(); break;
      case 'k6:download': await this.svc.download(); this.sendState(); break;
      case 'settings': void vscode.commands.executeCommand('workbench.action.openSettings', m.query ?? 'netPerf'); break;

      /* builder */
      case 'builder:new': await this.openBuilder({ protocol: m.protocol }); break;
      case 'builder:generate': this.send({ type: 'script', script: this.svc.generate(m.spec, m.file), seq: m.seq }); break;
      case 'builder:preset': this.send({ type: 'preset', load: presetProfile(m.preset), thresholds: presetThresholds(m.preset, m.metric, m.failedMetric) }); break;
      case 'builder:copy': await vscode.env.clipboard.writeText(m.script); void vscode.window.setStatusBarMessage('Copied the k6 script', 2000); break;
      case 'builder:export': await this.saveAs(`${slug(m.name || 'test')}.k6.js`, m.script, { 'k6 script': ['js'] }); break;
      case 'builder:openEditor': {
        if (m.file && fs.existsSync(m.file)) { await vscode.window.showTextDocument(vscode.Uri.file(m.file)); break; }
        const doc = await vscode.workspace.openTextDocument({ language: 'javascript', content: m.script });
        await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
        break;
      }
      case 'builder:secret': if (await this.svc.promptSecret(m.name)) this.send({ type: 'secretSet', name: m.name, set: await this.svc.hasSecret(m.name) }); break;
      case 'builder:run': {
        const spec = m.custom ? null : normalizeSpec(m.spec);
        const name = m.name || spec?.name || 'k6 script';
        // One test from the builder: the shared engine and the Run page, like every other run. Tests with proto
        // files on disk keep the Hub's own runner (their paths are relative to the test's folder).
        const needsFiles = !!spec && spec.steps.some((st) => st.type === 'grpc' && st.protoFiles.length);
        if (!needsFiles) {
          const dir = path.join(this.ctx.globalStorageUri.fsPath, 'dmeter', 'quick-tests');
          fs.mkdirSync(dir, { recursive: true });
          const file = path.join(dir, `${name.replace(/[^\w.-]+/g, '-').slice(0, 40) || 'test'}.k6.js`);
          fs.writeFileSync(file, m.script);
          try { if (await planHost(this.ctx, this.svc).startScript(file)) RunPanel.show(this.ctx, this.svc); }
          catch (e) { void vscode.window.showErrorMessage(`Dmeter: ${(e as Error).message}`); }
          break;
        }
        const items = await this.svc.enqueue([this.svc.adhocTarget({ script: m.script, spec, name, file: m.file })], { tags: m.tags ?? [], notes: '' });
        if (items.length) this.send({ type: 'tab', tab: 'runs', select: items[0].id });
        break;
      }
      case 'builder:save': {
        let colId: string = m.collectionId;
        if (!colId || !store.get(colId)) {
          const cols = store.list();
          const pick = cols.length ? await vscode.window.showQuickPick([...cols.map((c) => ({ label: c.name, id: c.id })), { label: '$(add) New collection…', id: '' }], { title: 'Save the test in which collection?' }) : { label: '', id: '' };
          if (!pick) break;
          if (!pick.id) {
            const nm = await vscode.window.showInputBox({ title: 'New collection', value: cols.length ? '' : 'My tests', prompt: 'A collection groups tests (and their scenarios and environments).' });
            if (!nm) break;
            const c = newCollection(nm); store.save(c); colId = c.id;
          } else colId = pick.id;
        }
        const c = store.get(colId)!;
        const existing = m.testId ? c.tests.find((t) => t.id === m.testId) : undefined;
        const file = existing ? store.abs(existing.file) : store.abs(store.freeFile(m.name || 'test'));
        const script = m.custom ? m.script : this.svc.generate(m.spec, file);
        const { test } = store.saveTest(colId, script, { name: m.name || 'Test', folder: m.folder ?? existing?.folder ?? '', testId: existing?.id, file: path.relative(store.root, file).split(path.sep).join('/') });
        this.svc.collectionsChanged();
        this.toast(`Saved "${test.name}" in ${c.name} (${test.file}).`);
        await this.openBuilder({ script, file, collectionId: colId, testId: test.id });
        break;
      }
      case 'builder:import': await this.importInto(m.kind, m.text, m.replace !== false); break;

      /* SOAP */
      case 'soap:load': {
        let text: string;
        const src = String(m.source ?? '').trim();
        if (/^https?:\/\//i.test(src)) {
          const r = await fetch(src, { headers: { accept: 'text/xml, application/xml, */*' }, signal: AbortSignal.timeout(20000) });
          if (!r.ok) throw new Error(`Getting the WSDL failed: HTTP ${r.status}`);
          text = await r.text();
        } else {
          const f = src && fs.existsSync(src) ? src : await this.pickFile({ WSDL: ['wsdl', 'xml'] }, 'Open a WSDL file');
          if (!f) break;
          text = fs.readFileSync(f, 'utf8');
        }
        this.wsdl = parseWsdl(text);
        if (!this.wsdl.operations.length) throw new Error('No SOAP operations in this WSDL.');
        this.send({ type: 'wsdl', operations: this.wsdl.operations.map((o) => ({ id: o.id, label: `${o.service} › ${o.port} › ${o.operation} (SOAP ${o.version})`, version: o.version })) });
        break;
      }
      case 'soap:pick': {
        const op = this.wsdl?.operations.find((o) => o.id === m.id);
        if (!op || !this.wsdl) break;
        const version = m.version === '1.2' ? '1.2' : m.version === '1.1' ? '1.1' : op.version;
        this.send({ type: 'soapOp', stepIndex: m.stepIndex, envelope: buildEnvelope(this.wsdl, op, version), action: op.soapAction, version, url: op.address, name: op.operation });
        break;
      }

      /* gRPC */
      case 'grpc:addProto': {
        const u = await vscode.window.showOpenDialog({ canSelectMany: true, filters: { 'Protocol Buffers': ['proto'] }, title: 'Add .proto files', defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri });
        if (u?.length) this.send({ type: 'grpcProto', stepIndex: m.stepIndex, files: u.map((x) => x.fsPath), importPaths: [...new Set(u.map((x) => path.dirname(x.fsPath)))] });
        break;
      }
      case 'grpc:list': {
        const st = m.step as GrpcStep;
        let set: ProtoSet;
        if (st.reflect) set = await reflectMethods(st.address.replace(/^\w+:\/\//, ''), !st.plaintext);
        else {
          const base = m.file ? path.dirname(m.file) : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
          const abs = (p: string) => (path.isAbsolute(p) ? p : path.resolve(base, p));
          set = loadProtoFiles(st.protoFiles.map(abs), st.importPaths.map(abs));
        }
        this.send({ type: 'grpcMethods', stepIndex: m.stepIndex, methods: set.methods.map((x) => ({ full: x.full, input: x.input, stream: x.clientStream || x.serverStream, sample: JSON.stringify(sampleMessage(set, x.input), null, 2) })) });
        break;
      }

      /* collections */
      case 'collection:new': {
        const nm = await vscode.window.showInputBox({ title: 'New collection', prompt: 'Name' });
        if (nm) { store.save(newCollection(nm)); this.svc.collectionsChanged(); }
        break;
      }
      case 'collection:update': store.save(normalizeCollection(m.collection)); this.svc.collectionsChanged(); break;
      case 'collection:delete': {
        const c = store.get(m.id);
        if (!c) break;
        const yes = await vscode.window.showWarningMessage(`Delete the collection "${c.name}"?`, { modal: true, detail: 'Its test scripts stay in the tests folder.' }, 'Delete');
        if (yes) { store.remove(c.id); this.svc.collectionsChanged(); }
        break;
      }
      case 'collection:export': {
        const b = store.exportBundle(m.id);
        await this.saveAs(`${slug(b.collection.name)}.devvy-perf.json`, JSON.stringify(b, null, 2), { 'Dmeter collection': ['json'] });
        break;
      }
      case 'collection:import': {
        const f = await this.pickFile({ 'Dmeter collection': ['json'] }, 'Import a collection');
        if (!f) break;
        const c = store.importBundle(JSON.parse(fs.readFileSync(f, 'utf8')));
        this.svc.collectionsChanged();
        this.toast(`Imported "${c.name}" (${c.tests.length} tests).`);
        break;
      }
      case 'collection:secret': if (await this.svc.promptSecret(m.name, m.collectionId, m.environment)) this.toast(`Secret ${m.name} saved for ${m.environment}.`); break;
      case 'test:open': {
        const c = store.get(m.collectionId), t = c?.tests.find((x) => x.id === m.testId);
        if (!c || !t) break;
        const file = store.abs(t.file);
        if (m.editor) { await vscode.window.showTextDocument(vscode.Uri.file(file)); break; }
        await this.openBuilder({ script: fs.readFileSync(file, 'utf8'), file, collectionId: c.id, testId: t.id });
        this.send({ type: 'tab', tab: 'builder' });
        break;
      }
      case 'test:remove': {
        const c = store.get(m.collectionId);
        const t = c?.tests.find((x) => x.id === m.testId);
        if (!c || !t) break;
        const pick = await vscode.window.showWarningMessage(`Remove "${t.name}" from ${c.name}?`, { modal: true }, 'Remove', 'Remove and delete the script');
        if (!pick) break;
        c.tests = c.tests.filter((x) => x.id !== t.id);
        store.save(c);
        if (pick === 'Remove and delete the script') fs.rmSync(store.abs(t.file), { force: true });
        this.svc.collectionsChanged();
        break;
      }
      case 'test:add': {
        const f = await this.pickFile({ 'k6 script': ['js'] }, 'Add an existing k6 script');
        if (!f) break;
        const text = fs.readFileSync(f, 'utf8');
        if (!looksLikeK6(text)) throw new Error('That file does not import k6.');
        const c = store.get(m.collectionId);
        if (!c) break;
        store.saveTest(c.id, text, { name: path.basename(f).replace(/\.(k6\.)?js$/, ''), folder: m.folder ?? '' });
        this.svc.collectionsChanged();
        break;
      }

      /* runs */
      case 'run:test': await this.svc.enqueue([{ collectionId: m.collectionId, testId: m.testId, scenario: m.scenario || AS_WRITTEN, environment: m.environment, label: m.label ?? 'test' }], { tags: m.tags ?? [], notes: m.notes ?? '' }); break;
      case 'run:collection': {
        const c = store.get(m.collectionId);
        if (!c) break;
        this.svc.queue.setConcurrency(m.parallel ? Math.max(1, Number(m.parallel)) : this.svc.queue.concurrency);
        await this.svc.enqueue(this.svc.collectionTargets(c, m.scenario || AS_WRITTEN, m.environment, m.folder), { tags: m.tags ?? [], notes: m.notes ?? '' });
        break;
      }
      case 'queue:cancel': this.svc.queue.cancel(m.id); break;
      case 'queue:stopAll': this.svc.queue.stopAll(); break;
      case 'queue:rerun': {
        const it = this.svc.queue.items.find((i) => i.id === m.id);
        if (!it) break;
        await this.svc.enqueue([{ collectionId: it.collectionId, testId: it.testId, scenario: m.scenario ?? it.scenario, environment: it.environment, scriptPath: it.scriptPath, label: it.label }], { tags: it.tags, notes: it.notes });
        break;
      }
      case 'queue:rerunFailed': {
        const failed = this.svc.queue.items.filter((i) => i.batchId === m.batchId && ['failed', 'error', 'stopped', 'cancelled'].includes(i.status));
        await this.svc.enqueue(failed.map((i) => ({ collectionId: i.collectionId, testId: i.testId, scenario: i.scenario, environment: i.environment, scriptPath: i.scriptPath, label: i.label })), { tags: failed[0]?.tags, notes: failed[0]?.notes });
        break;
      }
      case 'queue:clear': this.svc.queue.clearFinished(); break;
      case 'queue:concurrency': this.svc.queue.setConcurrency(m.n); await vscode.workspace.getConfiguration('netPerf').update('runs.concurrency', this.svc.queue.concurrency, vscode.ConfigurationTarget.Global); break;
      case 'run:rerun': {
        const r = this.svc.runs.get(m.id);
        if (!r) break;
        if (r.collectionId && r.testId && !r.testId.includes(':')) await this.svc.enqueue([{ collectionId: r.collectionId, testId: r.testId, scenario: m.scenario ?? r.scenario, environment: r.environment, label: r.name }], { tags: r.tags, notes: r.notes });
        else if (r.testId?.startsWith('file:')) await this.svc.enqueue([{ scriptPath: r.testId.slice(5), label: r.name }]);
        else this.toast('Builder runs are run again from the builder.', 'error');
        break;
      }
      case 'run:open': this.openRun(m.id); break;
      case 'run:update': await this.svc.runs.update(m.id, { tags: m.tags, notes: m.notes }); this.sendState(); break;
      case 'run:delete': {
        const yes = await vscode.window.showWarningMessage(`Delete ${m.ids.length} run(s) from the history?`, { modal: true }, 'Delete');
        if (yes) { await this.svc.runs.remove(m.ids); this.sendState(); }
        break;
      }
      case 'run:baseline': await this.svc.setBaseline(m.id, m.on); this.openRun(m.id); break;
      case 'run:export': await this.exportRun(m.id, m.format); break;
      case 'runs:export': {
        const idx = this.svc.runs.index();
        if (m.format === 'csv') await this.saveAs('perf-runs.csv', runsCsv(idx), { CSV: ['csv'] });
        else await this.saveAs('perf-runs.json', JSON.stringify(idx, null, 2), { JSON: ['json'] });
        break;
      }
      case 'batch:report': {
        const f = m.format ?? (await vscode.window.showQuickPick([{ label: 'HTML report', id: 'html' }, { label: 'JUnit XML (CI)', id: 'junit' }, { label: 'Markdown (copied, for a pull request)', id: 'md' }, { label: 'JSON', id: 'json' }], { title: `Report of ${m.ids.length} run(s)` }))?.id;
        if (f) await this.exportBatch(m.ids, f, m.title);
        break;
      }
      case 'compare': {
        const a = this.svc.runs.get(m.a), b = this.svc.runs.get(m.b);
        if (!a || !b) throw new Error('Pick two runs that are still in the history.');
        if (m.export) await this.saveAs(`compare-${slug(a.name)}-${slug(b.name)}.html`, compareHtml(a, b), { HTML: ['html'] });
        else this.send({ type: 'compareData', a, b });
        break;
      }
      case 'retention': {
        const c = vscode.workspace.getConfiguration('netPerf');
        await c.update('runs.keep', Math.max(0, Number(m.keep) || 0), vscode.ConfigurationTarget.Global);
        await c.update('runs.keepDays', Math.max(0, Number(m.keepDays) || 0), vscode.ConfigurationTarget.Global);
        await this.svc.runs.applyRetention({ keepRuns: Number(m.keep) || 0, keepDays: Number(m.keepDays) || 0 });
        this.sendState();
        break;
      }

      /* CI */
      case 'ci:export': await this.exportCi(m.collectionId, m.scenario, m.environment); break;
      case 'ci:import': {
        const u = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, title: 'Import run results (a folder with *.summary.json files)' });
        if (!u?.[0]) break;
        const recs = importResults(u[0].fsPath, store.list(), undefined);
        if (!recs.length) throw new Error('No k6 summary files (*.summary.json from --summary-export) in that folder.');
        await this.svc.importRecords(recs);
        this.toast(`Imported ${recs.length} run(s).`);
        break;
      }
    }
  }

  private async importInto(kind: string, text: string | undefined, replace: boolean) {
    const read = async (filters: Record<string, string[]>, title: string) => { const f = await this.pickFile(filters, title); return f ? fs.readFileSync(f, 'utf8') : undefined; };
    switch (kind) {
      case 'curl': if (text?.trim()) await this.sendImported(fromCurl(text), replace); break;
      case 'openapi': {
        const t = text?.trim() ? text : await read({ OpenAPI: ['json', 'yaml', 'yml'] }, 'Open an OpenAPI 3 document');
        if (!t) break;
        const doc = parseOpenApi(t);
        const ops = listOperations(doc);
        const picked = await vscode.window.showQuickPick(ops.map((o) => ({ label: `${o.method} ${o.path}`, description: o.summary, detail: o.tag || undefined, id: o.id })), { canPickMany: true, title: `Pick operations (${ops.length})`, matchOnDescription: true });
        if (!picked?.length) break;
        await this.sendImported(fromOpenApi(doc, picked.map((p) => p.id)), replace);
        break;
      }
      case 'postman': { const t = await read({ 'Postman collection': ['json'] }, 'Open a Postman collection (v2.1)'); if (t) await this.sendImported(fromPostman(t), replace); break; }
      case 'har': {
        const t = await read({ HAR: ['har', 'json'] }, 'Open a HAR file');
        if (!t) break;
        const skip = await vscode.window.showQuickPick(['Skip images, styles, scripts and fonts', 'Keep every request'], { title: 'Which requests?' });
        if (!skip) break;
        await this.sendImported(fromHar(t, { skipStatic: skip.startsWith('Skip') }), replace);
        break;
      }
      case 'k6': {
        const f = await this.pickFile({ 'k6 script': ['js'] }, 'Open a k6 script');
        if (!f) break;
        const t = fs.readFileSync(f, 'utf8');
        if (!looksLikeK6(t)) throw new Error('That file does not import k6.');
        await this.openBuilder({ script: t, file: f });
        break;
      }
    }
  }

  private async exportRun(id: string, format: string) {
    const r = this.svc.runs.get(id);
    if (!r) return;
    const base = `${slug(r.name)}-${r.at.slice(0, 16).replace(/[:T]/g, '-')}`;
    const reg = this.svc.regressionsFor(id);
    const baseline = reg.baselineId ? this.svc.runs.get(reg.baselineId) : undefined;
    switch (format) {
      case 'html': await this.saveAs(`${base}.html`, runHtml(r, { baseline, regressions: reg.list }), { HTML: ['html'] }); break;
      case 'md': {
        const md = runMarkdown([r], new Map([[r.id, { regressions: reg.list }]]));
        await vscode.env.clipboard.writeText(md);
        const pick = await vscode.window.showInformationMessage('Markdown summary copied (paste it into a pull request).', 'Save as file…');
        if (pick) await this.saveAs(`${base}.md`, md, { Markdown: ['md'] });
        break;
      }
      case 'json': await this.saveAs(`${base}.json`, JSON.stringify(r, null, 2), { JSON: ['json'] }); break;
      case 'csv': await this.saveAs(`${base}-requests.csv`, endpointsCsv(r), { CSV: ['csv'] }); break;
      case 'junit': await this.saveAs(`${base}.junit.xml`, junitXml([r]), { 'JUnit XML': ['xml'] }); break;
    }
  }

  private async exportBatch(ids: string[], format: string, title = 'Collection run') {
    const runs = ids.map((i) => this.svc.runs.get(i)).filter((r): r is RunRecord => !!r);
    if (!runs.length) return;
    const base = slug(title);
    if (format === 'html') await this.saveAs(`${base}.html`, batchHtml(title, runs), { HTML: ['html'] });
    else if (format === 'junit') await this.saveAs(`${base}.junit.xml`, junitXml(runs, title), { 'JUnit XML': ['xml'] });
    else if (format === 'json') await this.saveAs(`${base}.json`, JSON.stringify(runs, null, 2), { JSON: ['json'] });
    else { const md = runMarkdown(runs, new Map(runs.map((r) => [r.id, { regressions: this.svc.regressionsFor(r.id).list }]))); await vscode.env.clipboard.writeText(md); this.toast('Markdown summary copied.'); }
  }

  private async exportCi(colId: string, scenario: string, environment?: string) {
    const store = this.svc.collections();
    const c = store.get(colId);
    if (!c) return;
    const outDir = path.join(store.root, 'ci', `${slug(c.name)}-${slug(scenario)}`);
    const ws = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const outRel = ws && outDir.startsWith(ws) ? path.relative(ws, outDir).split(path.sep).join('/') : outDir;
    const x = ciExport(c, scenario, environment, (f) => fs.readFileSync(store.abs(f), 'utf8'), outDir, store.root, outRel);
    fs.mkdirSync(outDir, { recursive: true });
    for (const [n, content] of Object.entries(x.files)) fs.writeFileSync(path.join(outDir, n), content, n.endsWith('.sh') ? { mode: 0o755 } : undefined);
    fs.writeFileSync(path.join(outDir, 'github-actions.yml'), x.github);
    fs.writeFileSync(path.join(outDir, 'gitlab-ci.yml'), x.gitlab);
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(outDir, 'github-actions.yml')));
    await vscode.window.showTextDocument(doc);
    this.toast(`CI files written to ${outRel}: run-perf.sh, the scripts, and GitHub Actions / GitLab CI snippets. Import the results folder from CI with "Import run results".`);
  }

  private html(): string {
    const nonce = randomBytes(16).toString('base64');
    const js = this.panel.webview.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'dist', 'hub.js'));
    const csp = `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}' ${this.panel.webview.cspSource}`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${HUB_CSS}</style></head><body>
<nav role="tablist" id="tabs"></nav><div id="toast" hidden></div><main id="main"></main>
<script nonce="${nonce}" src="${js}"></script></body></html>`;
  }
}

// Seen by the test: blank steps for every protocol are valid.
export const PROTOCOL_STEPS = (['http', 'graphql', 'soap', 'grpc', 'ws'] as Protocol[]).map(blankStep);

const HUB_CSS = `body{font:13px var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0;padding:0 18px 30px}
nav{display:flex;gap:2px;border-bottom:1px solid var(--vscode-panel-border);position:sticky;top:0;background:var(--vscode-editor-background);padding-top:8px;z-index:5;align-items:center}
nav button{background:none;border:0;border-bottom:2px solid transparent;color:var(--vscode-foreground);padding:6px 12px;cursor:pointer;opacity:.75;font:inherit}nav button[aria-selected=true]{border-bottom-color:var(--vscode-focusBorder);opacity:1}
nav .k6{margin-left:auto;font-size:12px;opacity:.8}
button,.btn{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);border:0;border-radius:2px;padding:4px 10px;cursor:pointer;font:inherit}
button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}button.link{background:none;color:var(--vscode-textLink-foreground);padding:0 4px}button.danger{color:var(--vscode-errorForeground)}button:disabled{opacity:.5;cursor:default}
input,select,textarea{background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,var(--vscode-panel-border));font:12px var(--vscode-editor-font-family);padding:3px 5px;box-sizing:border-box}
select{background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground)}textarea{width:100%;min-height:70px}
h2{font-size:14px;margin:18px 0 8px}h3{font-size:12px;margin:14px 0 6px;opacity:.9}.muted{opacity:.7}.small{font-size:11px}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}.grow{flex:1}
.cols{display:grid;grid-template-columns:minmax(380px,1fr) minmax(380px,1fr);gap:18px}@media (max-width:900px){.cols{grid-template-columns:1fr}}
.card{border:1px solid var(--vscode-panel-border);border-radius:4px;padding:8px 10px;margin:6px 0}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px;margin:8px 0}.cards .card{margin:0}.cards .l{font-size:11px;opacity:.7}.cards .v{font-size:16px;font-weight:600;font-variant-numeric:tabular-nums}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;margin:4px 0}th,td{text-align:left;padding:3px 6px;border-bottom:1px solid var(--vscode-panel-border);vertical-align:middle}th{font-weight:normal;opacity:.7;font-size:12px}
tr.sel td{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}tr.click{cursor:pointer}tr.click:hover td{background:var(--vscode-list-hoverBackground)}
.st{display:inline-block;padding:0 7px;border-radius:9px;font-size:11px;font-weight:600;color:#fff;background:#8a8a8a}.st-passed{background:var(--vscode-testing-iconPassed,#2ea043)}.st-failed,.st-error{background:var(--vscode-testing-iconFailed,#e5534b)}.st-running{background:var(--vscode-progressBar-background,#3794ff)}.st-queued{background:#6e7681}
.bad{color:var(--vscode-errorForeground)}.good{color:var(--vscode-testing-iconPassed)}.warn{color:var(--vscode-editorWarning-foreground)}
pre{font:12px var(--vscode-editor-font-family);background:var(--vscode-textCodeBlock-background);padding:8px;overflow:auto;max-height:260px;white-space:pre-wrap}
#script{width:100%;min-height:420px;font:12px/1.4 var(--vscode-editor-font-family);white-space:pre;tab-size:2}
.step{border:1px solid var(--vscode-panel-border);border-left:3px solid var(--vscode-focusBorder);border-radius:4px;padding:8px;margin:8px 0}
.kv{display:grid;grid-template-columns:1fr 2fr auto;gap:4px;margin:4px 0}.kv4{grid-template-columns:1fr 1fr 2fr auto}
#toast{position:fixed;right:16px;bottom:16px;max-width:520px;padding:8px 12px;border-radius:4px;background:var(--vscode-notifications-background);color:var(--vscode-notifications-foreground);border:1px solid var(--vscode-notifications-border,var(--vscode-panel-border));z-index:9}#toast.error{border-color:var(--vscode-inputValidation-errorBorder)}
.tree .folder{font-weight:600;margin-top:8px}.tag{display:inline-block;border:1px solid var(--vscode-panel-border);border-radius:9px;padding:0 6px;font-size:11px;margin-right:3px}
details>summary{cursor:pointer;margin:4px 0}.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:12px}`;
