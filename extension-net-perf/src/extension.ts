/**
 * Devvy Net Perf: an internet speed test and curl-style HTTP timing inside VS Code. Everything runs on
 * this computer; nothing is sent anywhere but the test server or the URLs you time. No telemetry.
 */
import * as vscode from 'vscode';
import { checkUrl } from '../../studio/src/tools/network/_curlTiming';
import { fmtMbps, type SpeedResult } from '../../studio/src/tools/network/_speed';
import { NetPerfPanel } from './panel';
import { urlAt } from './urlAt';
import { NetPerfTree } from './sidebar';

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
    status.name = 'Net Perf';
    status.command = 'netPerf.runSpeed';
    ctx.subscriptions.push(status);
  }
  const last = r ?? ctx.globalState.get<SpeedResult[]>('netPerf.history', [])[0];
  status.text = last ? statusText(last) : '$(dashboard) Speed test';
  status.tooltip = last ? `Last speed test: ${new Date(last.at).toLocaleString()}, ${last.server}. Click to test again.` : 'Run an internet speed test';
  status.show();
}

export function activate(ctx: vscode.ExtensionContext) {
  const tree = new NetPerfTree(ctx);
  const onResult = (r: SpeedResult) => { updateStatus(ctx, r); tree.refresh(); };
  const open = (view: 'speed' | 'timing', opts: { urls?: string[]; autoRun?: 'speed' | 'timing' } = {}) => NetPerfPanel.show(ctx, onResult, view, opts);

  ctx.subscriptions.push(
    vscode.commands.registerCommand('netPerf.open', () => open('speed')),
    vscode.commands.registerCommand('netPerf.runSpeed', () => open('speed', { autoRun: 'speed' })),
    vscode.commands.registerCommand('netPerf.timeUrl', async (arg?: string) => {
      const url = typeof arg === 'string' ? arg : await vscode.window.showInputBox({
        title: 'Time a URL', prompt: 'An http:// or https:// address', value: 'https://',
        validateInput: (v) => { try { checkUrl(v); return undefined; } catch (e) { return (e as Error).message; } },
      });
      if (url) open('timing', { urls: [url.trim()], autoRun: 'timing' });
    }),
    vscode.commands.registerCommand('netPerf.timeUrlAtCursor', () => {
      const ed = vscode.window.activeTextEditor;
      if (!ed) return void vscode.window.showInformationMessage('Open a file and put the cursor on a URL.');
      const sel = ed.document.getText(ed.selection).trim();
      const pos = ed.selection.active;
      const url = /^https?:\/\/\S+$/i.test(sel) ? sel : urlAt(ed.document.lineAt(pos.line).text, pos.character);
      if (!url) return void vscode.window.showInformationMessage('No http:// or https:// URL on this line.');
      open('timing', { urls: [url], autoRun: 'timing' });
    }),
    vscode.window.registerTreeDataProvider('netPerf.home', tree),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('netPerf.statusBar')) updateStatus(ctx); }),
  );
  updateStatus(ctx);
  // First run: say where Net Perf lives, once.
  if (!ctx.globalState.get('netPerf.welcomed')) {
    void ctx.globalState.update('netPerf.welcomed', true);
    void vscode.window.showInformationMessage('Net Perf is installed: use the gauge icon in the Activity Bar, the "Speed test" item in the status bar, or "Net Perf:" commands.', 'Run speed test', 'Time a URL…')
      .then((pick) => { if (pick === 'Run speed test') void vscode.commands.executeCommand('netPerf.runSpeed'); else if (pick) void vscode.commands.executeCommand('netPerf.timeUrl'); });
  }
}

export function deactivate() { /* nothing to clean up: the panel stops its tests when it closes */ }
