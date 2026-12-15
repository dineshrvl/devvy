/**
 * Dmeter: JMeter-style Test Plans that run on k6 (the Test Plan editor, .jmx import/export, live reports,
 * distributed runs over SSH), the Hub (k6 test builder, collections, runs, reports) and network speed
 * measurements. Everything runs on this computer or on load nodes you configure; nothing is sent anywhere
 * but the servers you test. No telemetry (k6's usage report is turned off too). Not affiliated with the
 * Apache Software Foundation; Apache JMeter is a trademark of the ASF.
 *
 * Cost when idle: nothing. Activation happens only on Dmeter's commands, views and panels (never at
 * startup); no timer, watcher or connection runs until a feature is used; SSH, JMX and k6 generation are
 * loaded on first use. deactivate() ends every run (k6 children, SSH connections, files) within its budget.
 */
import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { checkUrl } from '../../studio/src/tools/network/_curlTiming';
import { fmtMbps, type SpeedResult } from '../../studio/src/tools/network/_speed';
import { NetPerfPanel } from './panel';
import { urlAt } from './urlAt';
import { NetPerfTree } from './sidebar';
import type { NetTool, View } from './protocol';
import { PerfService } from './perfService';
import { PerfHub } from './hub';
import { currentPlanHost, PlanPanel, planHost } from './planPanel';
import { RunPanel } from './runPanel';
import type { ScriptRunOptions } from './ui/planProtocol';
import { blankHttp, newSpec, type Protocol } from './core/k6/model';
import { looksLikeK6 } from './core/k6/importers';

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
    status.name = 'Dmeter speed test';
    status.command = 'netPerf.runSpeed';
    ctx.subscriptions.push(status);
  }
  const last = r ?? ctx.globalState.get<SpeedResult[]>('netPerf.history', [])[0];
  status.text = last ? statusText(last) : '$(dashboard) Speed test';
  status.tooltip = last ? `Last speed test: ${new Date(last.at).toLocaleString()}, ${last.server}. Click to test again.` : 'Run an internet speed test';
  status.show();
}

/** "Run with Dmeter" above k6 scripts (JavaScript files that import k6). */
class K6Lens implements vscode.CodeLensProvider {
  provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
    const text = doc.getText();
    if (!looksLikeK6(text)) return [];
    const r = new vscode.Range(0, 0, 0, 0);
    return [
      new vscode.CodeLens(r, { title: '$(play) Run with Dmeter', command: 'netPerf.runScript', arguments: [doc.uri] }),
      new vscode.CodeLens(r, { title: 'Run on load nodes…', command: 'dmeter.runScriptOnNodes', arguments: [doc.uri] }),
      new vscode.CodeLens(r, { title: 'Open in the test builder', command: 'netPerf.openInBuilder', arguments: [doc.uri] }),
    ];
  }
}

/** A test suite: YAML with workflows, k6_tests, jmeter_tests, ui_tests or temporal at the top level. */
export const SUITE_RE = /^(workflows|k6_tests|jmeter_tests|ui_tests|temporal)\s*:/m;

/** A starting point for a new suite. */
const SUITE_TEMPLATE = `# A Dmeter test suite. Run it with "Run suite" above, or from the Dmeter sidebar.
test_info:
  test_suite_name: "My API journeys"

workflows:
  checkout:            # smoke, load   (tags: pick with "Run with options…")
    iterations: 10     # journeys per virtual user
    steps:
      - name: login
        action: api_call
        method: POST
        url: "https://test.example.com/login"
        body: { user: "demo" }
        threads: 5     # concurrent users for this step
      - name: browse
        action: api_call
        url: "https://test.example.com/products"
        threads: 5
        group: parallel      # steps in the same group run together
      - name: recommendations
        action: api_call
        url: "https://test.example.com/recommendations"
        threads: 5
        group: parallel
      # A step on your load nodes (SSH), split by weight:
      # - name: search
      #   action: api_call
      #   url: "https://test.example.com/search?q=shoes"
      #   threads: 100
      #   agent:
      #     us-east: { weight: 60 }
      #     eu-west: { weight: 40 }
      # Your own Python: def warm_cache(context) in performance_scripts.py next to this file
      # - name: warm_cache
      #   context: { url: "https://test.example.com" }

thresholds:
  "step{step:login}": ["p(95)<800"]
  http_req_failed: ["rate<0.01"]
`;

/** "Run suite" above test suites (QPT YAML). */
class SuiteLens implements vscode.CodeLensProvider {
  provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
    const text = doc.getText();
    if (!SUITE_RE.test(text)) return [];
    const r = new vscode.Range(0, 0, 0, 0);
    const wf = (text.match(/^\s{2}[\w.-]+\s*:\s*(#.*)?$/gm) ?? []).length;
    const steps = (text.match(/^\s*-\s*name\s*:/gm) ?? []).length;
    return [
      new vscode.CodeLens(r, { title: '$(play) Run suite', command: 'dmeter.runSuite', arguments: [doc.uri] }),
      new vscode.CodeLens(r, { title: 'Run with options…', command: 'dmeter.runSuiteWith', arguments: [doc.uri] }),
      new vscode.CodeLens(r, { title: `${wf} workflow(s) · ${steps} step(s): show runs`, command: 'dmeter.openRuns', arguments: [] }),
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

  /** Start a run and show it; errors as messages. */
  const launch = async (start: () => Promise<unknown>) => {
    try {
      const s = await start();
      if (s) { RunPanel.show(ctx, svc); tree.refresh(); }
    } catch (e) { void vscode.window.showErrorMessage(`Dmeter: ${(e as Error).message}`); }
  };
  const runSuite = async (arg: vscode.Uri | undefined, ask: boolean) => {
    const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
    if (!uri) return void vscode.window.showInformationMessage('Open a test suite (YAML) first.');
    const doc = await vscode.workspace.openTextDocument(uri);
    if (doc.isDirty) await doc.save();
    if (!SUITE_RE.test(doc.getText())) return void vscode.window.showWarningMessage('This YAML has no workflows, k6_tests, jmeter_tests, ui_tests or temporal section.');
    const h = planHost(ctx, svc);
    const opts: ScriptRunOptions = {};
    if (ask) {
      const tags = [...new Set([...doc.getText().matchAll(/^\s{2}[\w.-]+\s*:\s*#\s*(.+)$/gm)].flatMap((m) => m[1].split(',').map((t) => t.trim().toLowerCase()).filter((t) => /^[\w.-]+$/.test(t))))];
      if (tags.length) {
        const t = await vscode.window.showQuickPick(tags.map((x) => ({ label: x })), { title: 'Only workflows with these tags (none picked: all)', canPickMany: true, ignoreFocusOut: true });
        if (t === undefined) return;
        if (t.length) opts.tags = t.map((x) => x.label);
      }
      const nodes = h.nodes();
      if (nodes.length) {
        const ALL = '$(server-process) Steps without an agent also run on the chosen nodes';
        const p = await vscode.window.showQuickPick([
          { label: ALL, id: '', picked: false },
          ...nodes.map((n) => ({ label: n.name, description: `${n.user}@${n.host}${n.labels.length ? ` · ${n.labels.join(', ')}` : ''}`, id: n.id, picked: true })),
        ], { title: 'Load nodes the suite\'s agents can use (by name or label)', canPickMany: true, ignoreFocusOut: true });
        if (p === undefined) return;
        opts.nodeIds = p.filter((x) => x.id).map((x) => x.id);
        opts.everywhere = p.some((x) => x.label === ALL);
      }
      const out = await vscode.window.showInputBox({ title: 'Live metrics to InfluxDB (optional)', prompt: 'e.g. http://localhost:8086/k6 for Grafana dashboards. Empty: none.', ignoreFocusOut: true, validateInput: (v) => (!v.trim() || /^https?:\/\/[\w.:@/-]+$/.test(v.trim()) ? undefined : 'An http(s):// address') });
      if (out === undefined) return;
      if (out.trim()) opts.outputs = [`influxdb=${out.trim()}`];
    }
    await launch(() => h.startSuite(uri.fsPath, opts));
  };

  ctx.subscriptions.push(
    vscode.commands.registerCommand('dmeter.openPlan', () => PlanPanel.show(ctx, svc)),
    vscode.commands.registerCommand('dmeter.openJmx', (arg?: vscode.Uri) => {
      const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
      PlanPanel.show(ctx, svc, uri?.scheme === 'file' && /\.jmx$/i.test(uri.fsPath) ? uri.fsPath : undefined);
    }),
    vscode.commands.registerCommand('dmeter.runJmx', async (arg?: vscode.Uri) => {
      const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
      if (!uri || !/\.jmx$/i.test(uri.fsPath)) return void vscode.window.showInformationMessage('Pick a .jmx file.');
      PlanPanel.show(ctx, svc, uri.fsPath);
      void vscode.window.showInformationMessage('Dmeter: the plan is open. Press Start (Ctrl+R in the editor) to run it here or on your nodes.');
    }),
    vscode.commands.registerCommand('dmeter.stopRun', async () => {
      const h = currentPlanHost();
      const act = h?.registry.active ?? [];
      if (!act.length) return void vscode.window.showInformationMessage('No Dmeter test plan is running.');
      const pick = await vscode.window.showWarningMessage(`Stop ${act.map((s) => `"${s.name}"`).join(', ')}?`, { detail: 'Shutdown lets running iterations finish and runs teardown; Stop ends k6 now.' }, 'Shutdown', 'Stop now');
      if (pick) h!.stopActive(pick === 'Stop now');
    }),
    vscode.window.registerWebviewPanelSerializer('dmeter.run', { deserializeWebviewPanel: async (panel) => RunPanel.revive(ctx, svc, panel) }),
    vscode.commands.registerCommand('dmeter.runSuiteItem', (n?: { suiteUri?: vscode.Uri }) => runSuite(n?.suiteUri, false)),
    vscode.commands.registerCommand('dmeter.newSuite', async () => {
      const doc = await vscode.workspace.openTextDocument({ language: 'yaml', content: SUITE_TEMPLATE });
      await vscode.window.showTextDocument(doc);
    }),
    vscode.commands.registerCommand('dmeter.openRuns', () => { RunPanel.show(ctx, svc); }),
    vscode.commands.registerCommand('dmeter.runSuite', async (arg?: vscode.Uri) => runSuite(arg, false)),
    vscode.commands.registerCommand('dmeter.runSuiteWith', async (arg?: vscode.Uri) => runSuite(arg, true)),
    vscode.commands.registerCommand('dmeter.runScriptOnNodes', async (arg?: vscode.Uri) => {
      const f = await fileOf(arg);
      if (!f) return;
      if (!looksLikeK6(f.text)) return void vscode.window.showWarningMessage('This file does not import k6.');
      const h = planHost(ctx, svc);
      const nodes = h.nodes();
      if (!nodes.length) {
        const a = await vscode.window.showInformationMessage('No load nodes yet. Add machines you can reach over SSH; Dmeter installs k6 on them.', 'Add load nodes');
        if (a) await vscode.commands.executeCommand('dmeter.nodes');
        return;
      }
      const picked = await vscode.window.showQuickPick(nodes.map((n) => ({ label: n.name, description: `${n.user}@${n.host}${n.labels.length ? ` · ${n.labels.join(', ')}` : ''}`, detail: n.maxVUs ? `max ${n.maxVUs} VUs (its share of the load)` : undefined, picked: true, id: n.id })), { title: 'Run on which load nodes?', canPickMany: true, ignoreFocusOut: true });
      if (!picked?.length) return;
      const w = await vscode.window.showInputBox({ title: 'Share of the load (optional)', prompt: 'Node names or labels with their share, e.g. us-east=60, eu-west=40. Empty: by each node\'s max VUs, else equal.', ignoreFocusOut: true,
        validateInput: (v) => (!v.trim() || /^\s*[\w.-]+\s*[=:]\s*\d+(\.\d+)?%?\s*(,\s*[\w.-]+\s*[=:]\s*\d+(\.\d+)?%?\s*)*$/.test(v) ? undefined : 'Like us-east=60, eu-west=40') });
      if (w === undefined) return;
      const weights: Record<string, number> = {};
      for (const part of w.split(',').map((x) => x.trim()).filter(Boolean)) { const [k, v] = part.split(/[=:]/); weights[k.trim()] = Number(v.replace('%', '')); }
      await launch(() => h.startScript(f.path, { nodeIds: picked.map((p) => p.id), weights }));
    }),
    vscode.window.registerWebviewPanelSerializer('dmeter.plan', { deserializeWebviewPanel: async (panel) => PlanPanel.revive(ctx, svc, panel) }),
    vscode.commands.registerCommand('dmeter.nodes', () => { PlanPanel.show(ctx, svc); }),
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
    vscode.languages.registerCodeLensProvider([{ language: 'yaml' }, { pattern: '**/*.{yml,yaml}' }], new SuiteLens()),
    svc.onChange((what) => { if (what !== 'queue') tree.refresh(); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('netPerf.statusBar')) updateStatus(ctx);
      if (e.affectsConfiguration('netPerf.k6.path')) void svc.refreshK6();
      if (e.affectsConfiguration('netPerf.perf.storage')) tree.refresh();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => tree.refresh()),
  );
  updateStatus(ctx);
  // A run that a crashed or killed window left behind: offer to stop its k6, keep its partial results.
  const locks = path.join(ctx.globalStorageUri.fsPath, 'dmeter', 'locks');
  let hasLocks = false;
  try { hasLocks = fs.readdirSync(locks).some((f) => f.endsWith('.json')); } catch { /* none */ }
  if (hasLocks) void planHost(ctx, svc).recover().then((n) => { if (n) { svc.runsChanged(); void vscode.window.showInformationMessage(`Dmeter: ${n} run(s) were interrupted when the editor closed unexpectedly. Their partial results are in the run history.`); } }, () => undefined);
  // First run (or first since the rename): say where things are, once.
  if (!ctx.globalState.get('dmeter.welcomed.v4')) {
    void ctx.globalState.update('dmeter.welcomed.v4', true);
    void vscode.window.showInformationMessage('Dmeter: distributed load testing for APIs. Build a test in a form, import it from curl, OpenAPI, Postman or HAR, or run your own k6 script. Coming from JMeter? Open your .jmx files as Test Plans.', 'New Load Test', 'Open the Hub')
      .then((pick) => { if (pick === 'New Load Test') void vscode.commands.executeCommand('netPerf.newTest'); else if (pick) void vscode.commands.executeCommand('netPerf.openHub'); });
  }
}

/** Window closing, reload, update or disable: end every run now (k6 children, SSH, files), within the budget. */
export async function deactivate(): Promise<void> {
  await currentPlanHost()?.dispose(4000);
}
