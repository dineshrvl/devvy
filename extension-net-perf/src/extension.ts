/**
 * Devvy Perf: load and API performance tests with k6 (REST, GraphQL, SOAP, gRPC, WebSocket, scenarios),
 * the Perf Hub (collections, runs, dashboard, reports), and network speed measurements (speed test, HTTP
 * timing, DNS, TCP, TLS, WebSocket, gRPC, throughput). Everything runs on this computer; nothing is sent
 * anywhere but the servers you test. No telemetry (k6's usage report is turned off too).
 */
import * as vscode from 'vscode';
import * as fs from 'node:fs';
import { checkUrl } from '../../studio/src/tools/network/_curlTiming';
import { fmtMbps, type SpeedResult } from '../../studio/src/tools/network/_speed';
import { NetPerfPanel } from './panel';
import { urlAt } from './urlAt';
import { NetPerfTree } from './sidebar';
import type { NetTool, View } from './protocol';
import { PerfService } from './perfService';
import { PerfHub } from './hub';
import { blankHttp, newSpec, type Protocol } from './k6/model';
import { looksLikeK6 } from './k6/importers';

let status: vscode.StatusBarItem | undefined;

/** The status bar text for a result: "↓ 245 ↑ 38 Mbit/s · 12 ms". */
export function statusText(r: Pick<SpeedResult, 'downloadMbps' | 'uploadMbps' | 'idle'>): string {
  const up = isFinite(r.uploadMbps) ? ` ↑ ${fmtMbps(r.uploadMbps)}` : '';
  const lat = isFinite(r.idle.median) ? ` · ${Math.round(r.idle.median)} ms` : '';
  return `$(dashboard) ↓ ${fmtMbps(r.downloadMbps)}${up} Mbit/s${lat}`;
}

function updateStatus(ctx: vscode.ExtensionContext, r?: SpeedResult) {
  const on = vscode.workspace.getConfiguration('netPerf').get('statusBar.enabled') !== false;
  if (!on) { status?.hide(); return; }
  if (!status) {
    status = vscode.window.createStatusBarItem('netPerf.status', vscode.StatusBarAlignment.Right, 90);
    status.name = 'Devvy Perf';
    status.command = 'netPerf.runSpeed';
    ctx.subscriptions.push(status);
  }
  const last = r ?? ctx.globalState.get<SpeedResult[]>('netPerf.history', [])[0];
  status.text = last ? statusText(last) : '$(dashboard) Speed test';
  status.tooltip = last ? `Last speed test: ${new Date(last.at).toLocaleString()}, ${last.server}. Click to test again.` : 'Run an internet speed test';
  status.show();
}

/** "Run with Devvy Perf" above k6 scripts (JavaScript files that import k6). */
class K6Lens implements vscode.CodeLensProvider {
  provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
    const text = doc.getText();
    if (!looksLikeK6(text)) return [];
    const r = new vscode.Range(0, 0, 0, 0);
    return [
      new vscode.CodeLens(r, { title: '$(play) Run with Devvy Perf', command: 'netPerf.runScript', arguments: [doc.uri] }),
      new vscode.CodeLens(r, { title: 'Open in the test builder', command: 'netPerf.openInBuilder', arguments: [doc.uri] }),
    ];
  }
}

export function activate(ctx: vscode.ExtensionContext) {
  const svc = new PerfService(ctx);
  const tree = new NetPerfTree(ctx, svc);
  const onResult = (r: SpeedResult) => { updateStatus(ctx, r); tree.refresh(); };
  const open = (view: View, opts: { urls?: string[]; autoRun?: 'speed' | 'timing' } = {}) => NetPerfPanel.show(ctx, onResult, view, opts);
  NetPerfPanel.k6 = () => svc.getK6();
  const hub = (o?: Parameters<typeof PerfHub.show>[2]) => PerfHub.show(ctx, svc, o);
  const fileOf = async (arg?: vscode.Uri) => {
    const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
    if (!uri) { void vscode.window.showInformationMessage('Open a k6 script first.'); return undefined; }
    const doc = await vscode.workspace.openTextDocument(uri);
    if (doc.isDirty) await doc.save();
    return { path: uri.fsPath, text: doc.getText() };
  };
  const loadTest = (url: string) => {
    const spec = newSpec('http', `Load test ${(() => { try { return new URL(url).host; } catch { return url; } })()}`);
    spec.steps = [{ ...blankHttp(url), name: (() => { try { return `GET ${new URL(url).pathname}`; } catch { return 'GET'; } })() }];
    spec.thresholds = [{ metric: 'http_req_duration', expr: 'p(95)<800' }, { metric: 'http_req_failed', expr: 'rate<0.01' }];
    hub({ builder: { spec } });
  };
  const urlFromEditor = () => {
    const ed = vscode.window.activeTextEditor;
    if (!ed) return undefined;
    const sel = ed.document.getText(ed.selection).trim();
    const pos = ed.selection.active;
    return /^https?:\/\/\S+$/i.test(sel) ? sel : urlAt(ed.document.lineAt(pos.line).text, pos.character);
  };
  const askUrl = (title: string) => vscode.window.showInputBox({
    title, prompt: 'An http:// or https:// address', value: 'https://',
    validateInput: (v) => { try { checkUrl(v); return undefined; } catch (e) { return (e as Error).message; } },
  });

  ctx.subscriptions.push(
    vscode.commands.registerCommand('netPerf.open', () => open('speed')),
    vscode.commands.registerCommand('netPerf.runSpeed', () => open('speed', { autoRun: 'speed' })),
    vscode.commands.registerCommand('netPerf.timeUrl', async (arg?: string) => {
      const url = typeof arg === 'string' ? arg : await askUrl('Time a URL');
      if (url) open('timing', { urls: [url.trim()], autoRun: 'timing' });
    }),
    vscode.commands.registerCommand('netPerf.timeUrlAtCursor', () => {
      if (!vscode.window.activeTextEditor) return void vscode.window.showInformationMessage('Open a file and put the cursor on a URL.');
      const url = urlFromEditor();
      if (!url) return void vscode.window.showInformationMessage('No http:// or https:// URL on this line.');
      open('timing', { urls: [url], autoRun: 'timing' });
    }),
    vscode.commands.registerCommand('netPerf.openTool', async (tool?: NetTool) => {
      const pick = tool ?? (await vscode.window.showQuickPick([{ label: 'DNS lookup timing', id: 'dns' }, { label: 'TCP connect latency', id: 'tcp' }, { label: 'TLS handshake and certificate', id: 'tls' }, { label: 'WebSocket round trip', id: 'ws' }, { label: 'gRPC unary latency', id: 'grpc' }, { label: 'Throughput of a URL', id: 'throughput' }], { title: 'Network measurement' }))?.id as NetTool | undefined;
      if (pick) open(pick);
    }),
    vscode.commands.registerCommand('netPerf.openHub', (arg?: { run?: string; tab?: string }) => hub(arg && typeof arg === 'object' ? arg : undefined)),
    vscode.commands.registerCommand('netPerf.newTest', async (p?: Protocol) => {
      const protocol = p ?? (await vscode.window.showQuickPick([{ label: 'REST / HTTP', id: 'http' }, { label: 'GraphQL', id: 'graphql' }, { label: 'SOAP', id: 'soap' }, { label: 'gRPC', id: 'grpc' }, { label: 'WebSocket', id: 'ws' }, { label: 'Multi-step scenario', id: 'scenario' }], { title: 'New load test' }))?.id as Protocol | undefined;
      if (protocol) hub({ builder: { protocol } });
    }),
    vscode.commands.registerCommand('netPerf.importTest', async () => {
      const kind = (await vscode.window.showQuickPick([{ label: 'curl command (paste it in the builder)', id: 'curl' }, { label: 'OpenAPI 3 document…', id: 'openapi' }, { label: 'Postman collection v2.1…', id: 'postman' }, { label: 'HAR file…', id: 'har' }, { label: 'k6 script…', id: 'k6' }, { label: 'Devvy Perf collection file…', id: 'collection' }], { title: 'Import' }))?.id;
      if (!kind) return;
      const h = hub({ builder: { protocol: 'http' } });
      if (kind === 'collection') h.send({ type: 'tab', tab: 'collections' });
      if (kind === 'curl') return;
      await h.receive(kind === 'collection' ? { type: 'collection:import' } : { type: 'builder:import', kind, replace: true });
    }),
    vscode.commands.registerCommand('netPerf.runScript', async (arg?: vscode.Uri) => {
      const f = await fileOf(arg);
      if (!f) return;
      if (!looksLikeK6(f.text)) return void vscode.window.showWarningMessage('This file does not import k6.');
      const items = await svc.enqueue([{ scriptPath: f.path, label: f.path.split(/[\\/]/).pop() ?? 'script' }]);
      if (items.length) hub({ tab: 'runs' });
    }),
    vscode.commands.registerCommand('netPerf.openInBuilder', async (arg?: vscode.Uri) => {
      const f = await fileOf(arg);
      if (f) hub({ builder: { script: f.text, file: f.path } });
    }),
    vscode.commands.registerCommand('netPerf.openTest', (colId: string, testId: string) => {
      const store = svc.collections();
      const t = store.get(colId)?.tests.find((x) => x.id === testId);
      if (!t) return;
      const file = store.abs(t.file);
      hub({ builder: { script: fs.readFileSync(file, 'utf8'), file, collectionId: colId, testId } });
    }),
    vscode.commands.registerCommand('netPerf.runTreeTest', async (n?: { collectionId?: string; testId?: string; label?: string }) => {
      if (n?.collectionId && n.testId) { if ((await svc.enqueue([{ collectionId: n.collectionId, testId: n.testId, scenario: 'As written', label: n.label ?? 'test' }])).length) hub({ tab: 'runs' }); }
      else if (n?.collectionId) {
        const c = svc.collections().get(n.collectionId);
        if (c && (await svc.enqueue(svc.collectionTargets(c, 'As written'))).length) hub({ tab: 'runs' });
      }
    }),
    vscode.commands.registerCommand('netPerf.runCollection', async () => {
      const cols = svc.collections().list();
      if (!cols.length) return void vscode.window.showInformationMessage('No collections yet: save a test from the builder first.');
      const c = (await vscode.window.showQuickPick(cols.map((x) => ({ label: x.name, description: `${x.tests.length} tests`, c: x })), { title: 'Run which collection?' }))?.c;
      if (!c) return;
      const sc = await vscode.window.showQuickPick([...new Set(['As written', ...c.tests.flatMap((t) => t.scenarios.map((s) => s.name))])], { title: 'Scenario' });
      if (!sc) return;
      const env = c.environments.length > 1 ? await vscode.window.showQuickPick(c.environments.map((e) => e.name), { title: 'Environment' }) : c.environments[0]?.name;
      if ((await svc.enqueue(svc.collectionTargets(c, sc, env))).length) hub({ tab: 'runs' });
    }),
    vscode.commands.registerCommand('netPerf.importRunResults', async () => {
      const h = hub({ tab: 'runs' });
      await h.receive({ type: 'ci:import' });
    }),
    vscode.commands.registerCommand('netPerf.loadTestUrl', async (arg?: string) => {
      const url = typeof arg === 'string' && arg ? arg : urlFromEditor() ?? await askUrl('Load test a URL');
      if (url) loadTest(url.trim());
    }),
    vscode.commands.registerCommand('netPerf.downloadK6', async () => { await svc.download(); tree.refresh(); }),
    vscode.window.registerTreeDataProvider('netPerf.home', tree),
    vscode.languages.registerCodeLensProvider([{ language: 'javascript' }, { language: 'typescript' }, { pattern: '**/*.k6.js' }], new K6Lens()),
    svc.onChange((what) => { if (what !== 'queue') tree.refresh(); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('netPerf.statusBar')) updateStatus(ctx);
      if (e.affectsConfiguration('netPerf.k6.path')) void svc.refreshK6();
      if (e.affectsConfiguration('netPerf.perf.storage')) tree.refresh();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => tree.refresh()),
  );
  updateStatus(ctx);
  void svc.refreshK6();
  // First run (or first since the rename): say where things are, once.
  if (!ctx.globalState.get('netPerf.welcomed.v3')) {
    void ctx.globalState.update('netPerf.welcomed.v3', true);
    void vscode.window.showInformationMessage('Devvy Perf: load and API tests with k6 (REST, GraphQL, SOAP, gRPC, WebSocket) and network speed tools, in the Activity Bar.', 'Open Perf Hub', 'Run speed test')
      .then((pick) => { if (pick === 'Open Perf Hub') void vscode.commands.executeCommand('netPerf.openHub'); else if (pick) void vscode.commands.executeCommand('netPerf.runSpeed'); });
  }
}

export function deactivate() { /* the service stops its runs through the extension's subscriptions */ }
