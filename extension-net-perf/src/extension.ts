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
import { AI_KEY, aiEnabled, aiPorts } from './aiPorts';
import { curlScript, quickScript, writeQuick } from './simple';
import { envSecretKey, loadHeavy } from './core/app/planHost';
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

/** Simple (default) or Advanced: what the sidebar and the buttons above files offer. */
export const isAdvanced = () => vscode.workspace.getConfiguration('dmeter').get<string>('mode') === 'advanced';
/** Created on activation: the CodeLens buttons change with the mode. */
let lensChanged: vscode.EventEmitter<void> | undefined;
const lensEvent: vscode.Event<void> = (listener, thisArg, disposables) => { lensChanged ??= new vscode.EventEmitter<void>(); return lensChanged.event(listener, thisArg, disposables); };

/** "Run" above k6 scripts (JavaScript files that import k6); more in Advanced mode. */
class K6Lens implements vscode.CodeLensProvider {
  onDidChangeCodeLenses = lensEvent;
  provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
    const text = doc.getText();
    if (!looksLikeK6(text)) return [];
    const r = new vscode.Range(0, 0, 0, 0);
    return [
      new vscode.CodeLens(r, { title: '$(play) Run', command: 'netPerf.runScript', arguments: [doc.uri] }),
      ...(isAdvanced() ? [
        new vscode.CodeLens(r, { title: 'Run on load nodes…', command: 'dmeter.runScriptOnNodes', arguments: [doc.uri] }),
        new vscode.CodeLens(r, { title: 'Open in the test builder', command: 'netPerf.openInBuilder', arguments: [doc.uri] }),
      ] : []),
    ];
  }
}

/** A test suite: YAML with workflows, k6_tests, jmeter_tests, ui_tests or temporal at the top level. */
export const SUITE_RE = /^(workflows|k6_tests|jmeter_tests|ui_tests|temporal)\s*:/m;

/** A starting point for a new suite. */
const SUITE_TEMPLATE = `# A Dmeter test suite. Press "Run suite" above (or ▶ in the Dmeter sidebar).
name: My API journey
users: 5          # people using it at the same time
repeat: 10        # journeys per person

steps:
  - POST https://test.example.com/login {"user": "demo"}
  - GET https://test.example.com/cart
  - parallel:                                  # these run at the same time
      - GET https://test.example.com/products
      - GET https://test.example.com/recommendations
  # - run: checkout.k6.js                      # your own k6 script, a .jmx plan, a .py or .sh file
  # - python: warm_cache                       # def warm_cache(context) in performance_scripts.py
  # - browser: https://test.example.com/       # open the page in a real browser (k6 browser)

thresholds:                                    # pass/fail
  "step{step:POST /login}": ["p(95)<800"]      # 95 % of logins under 800 ms
  http_req_failed: ["rate<0.01"]               # under 1 % errors

# Advanced: several workflows, agents with weights, tags. Spread a step over your load nodes:
#   - request: GET https://test.example.com/search?q=shoes
#     users: 100
#     on: us-east=60, eu-west=40
`;

/** "Run suite" above test suites (QPT YAML). */
/**
 * Problems in suite files, shown in the editor as you save: the same checks as a run (YAML, steps with nothing
 * to run, files not found, unknown keys). Starts with the first suite file Dmeter sees; nothing before that.
 */
let suiteDiag: vscode.DiagnosticCollection | undefined;
const SUITE_NAME_RE = /\.(suite|dmeter)\.ya?ml$|(^|[\\/])dmeter\.ya?ml$/i;
export const isSuite = (fileName: string, text: string) => SUITE_RE.test(text) || (SUITE_NAME_RE.test(fileName) && /^steps\s*:/m.test(text));
function lineOf(doc: vscode.TextDocument, msg: string): number {
  const pos = /\((\d+):(\d+)\)/.exec(msg);
  if (pos) return Math.max(0, Number(pos[1]) - 1);
  const text = doc.getText();
  for (const key of [...msg.matchAll(/(?:›\s*|\.|"|\b)([\w./-][\w ./:?=-]{2,})/g)].map((m) => m[1].trim()).reverse()) {
    const i = text.indexOf(key);
    if (i >= 0) return doc.positionAt(i).line;
  }
  return 0;
}
async function checkSuite(doc: vscode.TextDocument) {
  if (!suiteDiag || !isSuite(doc.fileName, doc.getText())) return;
  const { loadQpt } = await loadHeavy();
  const out: vscode.Diagnostic[] = [];
  const at = (msg: string, sev: vscode.DiagnosticSeverity) => { const l = lineOf(doc, msg); const d = new vscode.Diagnostic(doc.lineAt(Math.min(l, doc.lineCount - 1)).range, msg, sev); d.source = 'Dmeter'; out.push(d); };
  try { const s = loadQpt(doc.getText(), doc.fileName); for (const n of s.notes) at(n, vscode.DiagnosticSeverity.Information); }
  catch (e) { at((e as Error).message.split('\n')[0], vscode.DiagnosticSeverity.Error); }
  suiteDiag.set(doc.uri, out);
}
function watchSuites(ctx: vscode.ExtensionContext) {
  if (suiteDiag || typeof vscode.languages.createDiagnosticCollection !== 'function') return;
  suiteDiag = vscode.languages.createDiagnosticCollection('dmeter');
  ctx.subscriptions.push(suiteDiag,
    vscode.workspace.onDidSaveTextDocument((d) => void checkSuite(d)),
    vscode.workspace.onDidOpenTextDocument((d) => void checkSuite(d)),
    vscode.workspace.onDidCloseTextDocument((d) => suiteDiag?.delete(d.uri)));
}

class SuiteLens implements vscode.CodeLensProvider {
  constructor(private ctx?: vscode.ExtensionContext) {}
  onDidChangeCodeLenses = lensEvent;
  provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
    const text = doc.getText();
    if (!isSuite(doc.fileName ?? '', text)) return [];
    if (this.ctx && !suiteDiag) { watchSuites(this.ctx); void checkSuite(doc); }
    const r = new vscode.Range(0, 0, 0, 0);
    const wfBlock = /^workflows\s*:\s*\n((?:[ \t]+.*\n?|\s*\n)*)/m.exec(text)?.[1] ?? '';
    const wfIndent = /^([ \t]+)\S/m.exec(wfBlock)?.[1].length ?? 2;
    const wf = /^workflows\s*:/m.test(text) ? (wfBlock.match(new RegExp(`^[ \\t]{${wfIndent}}[\\w.-]+\\s*:`, 'gm')) ?? []).length : 1;
    const steps = (text.match(/^\s*-\s+(name\s*:|request\s*:|run\s*:|python\s*:|browser\s*:|"?(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s)/gm) ?? []).length;
    return [
      new vscode.CodeLens(r, { title: '$(play) Run suite', command: 'dmeter.runSuite', arguments: [doc.uri] }),
      ...(isAdvanced() ? [new vscode.CodeLens(r, { title: 'Run with options…', command: 'dmeter.runSuiteWith', arguments: [doc.uri] })] : []),
      new vscode.CodeLens(r, { title: `${wf} workflow(s) · ${steps} step(s): show runs`, command: 'dmeter.openRuns', arguments: [] }),
    ];
  }
}

export function activate(ctx: vscode.ExtensionContext) {
  void Promise.resolve(vscode.commands.executeCommand?.('setContext', 'dmeter.advanced', isAdvanced())).catch(() => undefined);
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
    if (!isSuite(doc.fileName, doc.getText())) return void vscode.window.showWarningMessage('This YAML has no steps, workflows, k6_tests, jmeter_tests, ui_tests or temporal section.');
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
    vscode.commands.registerCommand('dmeter.openPlan', () => PlanPanel.show(ctx, svc, undefined, 'props')),
    vscode.commands.registerCommand('dmeter.openJmx', (arg?: vscode.Uri) => {
      const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
      PlanPanel.show(ctx, svc, uri?.scheme === 'file' && /\.jmx$/i.test(uri.fsPath) ? uri.fsPath : undefined);
    }),
    vscode.commands.registerCommand('dmeter.runJmx', async (arg?: vscode.Uri) => {
      const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
      if (!uri || !/\.jmx$/i.test(uri.fsPath)) return void vscode.window.showInformationMessage('Pick a .jmx file.');
      await launch(() => planHost(ctx, svc).startJmx(uri.fsPath));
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
      const root = vscode.workspace.workspaceFolders?.[0]?.uri;
      const target = await vscode.window.showSaveDialog({ title: 'New test suite', defaultUri: root ? vscode.Uri.joinPath(root, 'perf.suite.yml') : undefined, filters: { 'Test suite': ['yml', 'yaml'] } });
      if (!target) return;
      await vscode.workspace.fs.writeFile(target, Buffer.from(SUITE_TEMPLATE, 'utf8'));
      await vscode.window.showTextDocument(target, { preview: false });
      tree.rescanSuites();
    }),
    vscode.commands.registerCommand('dmeter.runFile', async (arg?: vscode.Uri) => {
      const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
      if (!uri) { void vscode.commands.executeCommand('dmeter.quickTest'); return; }
      if (/\.jmx$/i.test(uri.fsPath)) return vscode.commands.executeCommand('dmeter.runJmx', uri);
      const doc = await vscode.workspace.openTextDocument(uri);
      if (doc.isDirty) await doc.save();
      const text = doc.getText();
      if (/\.ya?ml$/i.test(uri.fsPath) && isSuite(uri.fsPath, text)) return runSuite(uri, false);
      if (looksLikeK6(text)) return vscode.commands.executeCommand('netPerf.runScript', uri);
      const a = await vscode.window.showInformationMessage('This file is not a k6 script, a .jmx plan or a test suite. Start a quick test instead?', 'Quick test');
      if (a) void vscode.commands.executeCommand('dmeter.quickTest');
    }),
    vscode.commands.registerCommand('dmeter.quickTest', async (arg?: string) => {
      const guess = typeof arg === 'string' ? arg : urlFromEditor();
      const url = guess && /^https?:\/\//i.test(guess) ? guess : await askUrl('Quick test: which address?');
      if (!url) return;
      const file = writeQuick(path.join(ctx.globalStorageUri.fsPath, 'dmeter'), (() => { try { return new URL(url).host; } catch { return 'url'; } })(), quickScript(url));
      await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
      await launch(() => planHost(ctx, svc).startScript(file));
    }),
    vscode.commands.registerCommand('dmeter.fromCurl', async () => {
      const clip = (await vscode.env.clipboard.readText()).trim();
      const cmd = await vscode.window.showInputBox({ title: 'Paste a curl command', prompt: 'From your browser\'s DevTools (Copy as cURL), Postman or a terminal. Header secrets go to the secret storage, never into the file.', value: /^curl\s/i.test(clip) ? clip : '', ignoreFocusOut: true, validateInput: (v) => (/^\s*curl(\.exe)?\s/i.test(v) ? undefined : 'Starts with curl') });
      if (!cmd) return;
      try {
        const c = curlScript(cmd);
        const h = planHost(ctx, svc);
        for (const sec of c.secrets) await ctx.secrets.store(envSecretKey(sec.name), sec.value);
        const file = writeQuick(path.join(ctx.globalStorageUri.fsPath, 'dmeter'), c.name, c.script);
        await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
        for (const n of c.notes) void vscode.window.showInformationMessage(`Dmeter: ${n}`);
        await launch(() => h.startScript(file));
      } catch (e) { void vscode.window.showErrorMessage(`Dmeter: ${(e as Error).message}`); }
    }),
    vscode.commands.registerCommand('dmeter.aiSetKey', async () => {
      const k = await vscode.window.showInputBox({ title: 'Claude API key', prompt: 'From console.anthropic.com. Kept in the editor\'s secret storage; sent only to the Anthropic API. Empty: remove it.', password: true, ignoreFocusOut: true });
      if (k === undefined) return;
      if (k.trim()) await ctx.secrets.store(AI_KEY, k.trim()); else await ctx.secrets.delete(AI_KEY);
      void vscode.window.showInformationMessage(k.trim() ? 'Dmeter: Claude API key saved.' : 'Dmeter: Claude API key removed.');
    }),
    vscode.commands.registerCommand('dmeter.aiWriteSuite', async () => {
      if (!aiEnabled()) {
        const a = await vscode.window.showInformationMessage('AI authoring is turned off. It sends your description to the AI model you choose (Claude or the editor\'s own).', 'Open settings');
        if (a) void vscode.commands.executeCommand('workbench.action.openSettings', 'dmeter.ai');
        return;
      }
      const description = await vscode.window.showInputBox({ title: 'Describe the load test', prompt: 'e.g. 50 users log in at https://shop.test, browse products and recommendations at the same time, then check out; login under 500 ms', ignoreFocusOut: true });
      if (!description?.trim()) return;
      const ai = await aiPorts(ctx).ai();
      if (!ai) return void vscode.window.showErrorMessage('Dmeter: no AI model is available.');
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Dmeter: writing the suite with ${ai.name}…` }, async () => {
        try {
          const { writeSuite } = await loadHeavy();
          const { yaml, notes } = await writeSuite(ai, description);
          const root = vscode.workspace.workspaceFolders?.[0]?.uri;
          const target = await vscode.window.showSaveDialog({ title: 'Save the generated suite', defaultUri: root ? vscode.Uri.joinPath(root, 'ai.suite.yml') : undefined, filters: { 'Test suite': ['yml', 'yaml'] } });
          if (!target) { await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'yaml', content: yaml })); return; }
          await vscode.workspace.fs.writeFile(target, Buffer.from(`# Written by AI from: ${description.replace(/\n/g, ' ')}\n# Check the URLs and the load before running it.\n${yaml}`, 'utf8'));
          await vscode.window.showTextDocument(target, { preview: false });
          tree.rescanSuites();
          if (notes.length) void vscode.window.showInformationMessage(`Dmeter: ${notes.join(' ')}`);
        } catch (e) { void vscode.window.showErrorMessage(`Dmeter: ${(e as Error).message}`); }
      });
    }),
    vscode.commands.registerCommand('dmeter.guide', () => vscode.commands.executeCommand('workbench.action.openWalkthrough', `${ctx.extension?.id ?? 'Devvy.devvy-net-perf'}#dmeter.start`, false)),
    vscode.commands.registerCommand('dmeter.modeAdvanced', () => vscode.workspace.getConfiguration('dmeter').update('mode', 'advanced', vscode.ConfigurationTarget.Global)),
    vscode.commands.registerCommand('dmeter.modeSimple', () => vscode.workspace.getConfiguration('dmeter').update('mode', 'simple', vscode.ConfigurationTarget.Global)),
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
    vscode.commands.registerCommand('dmeter.nodes', () => { PlanPanel.show(ctx, svc, undefined, 'nodes'); }),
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
      await launch(() => planHost(ctx, svc).startScript(f.path));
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
    vscode.languages.registerCodeLensProvider([{ language: 'yaml' }, { pattern: '**/*.{yml,yaml}' }], new SuiteLens(ctx)),
    ...(typeof vscode.workspace.onDidChangeConfiguration === 'function' ? [vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('dmeter.mode')) return;
      void vscode.commands.executeCommand('setContext', 'dmeter.advanced', isAdvanced());
      lensChanged?.fire(); tree.refresh();
    })] : []),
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
  if (!ctx.globalState.get('dmeter.welcomed.v5')) {
    void ctx.globalState.update('dmeter.welcomed.v5', true);
    void vscode.window.showInformationMessage('Dmeter: performance numbers in one click. Press ▶ Run above any k6 script, .jmx plan or test suite, or start a quick test from a URL or a curl. Suites, load nodes and Test Plans are in Advanced mode.', 'How to use', 'Quick test')
      .then((pick) => { if (pick === 'Quick test') void vscode.commands.executeCommand('dmeter.quickTest'); else if (pick) void vscode.commands.executeCommand('dmeter.guide'); });
  }
}

/** Window closing, reload, update or disable: end every run now (k6 children, SSH, files), within the budget. */
export async function deactivate(): Promise<void> {
  await currentPlanHost()?.dispose(4000);
}
