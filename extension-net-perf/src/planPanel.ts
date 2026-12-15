/**
 * VS Code adapter of the Dmeter Test Plan page: a webview panel around the editor-free PlanHost (core).
 * Ports: global state (nodes, pinned host keys), SecretStorage (node passwords, ${__env} values), native
 * dialogs, the output channel, the run history. The page is not kept alive while hidden (no memory held
 * by a hidden page); it reattaches to the running session when shown again. A status bar item shows a
 * running test (elapsed, VUs, throughput) and stops it on click.
 */
import * as vscode from 'vscode';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { PlanHost } from './core/app/planHost';
import type { RunSession, TickPump } from './core/run/session';
import type { FromPlanPage, ToPlanPage } from './ui/planProtocol';
import type { PerfService } from './perfService';
import { aiPorts } from './aiPorts';

const cfg = () => vscode.workspace.getConfiguration('dmeter');
let host: PlanHost | undefined;
let output: vscode.OutputChannel | undefined;

export function planHost(ctx: vscode.ExtensionContext, svc: PerfService): PlanHost {
  if (host) return host;
  output = vscode.window.createOutputChannel('Dmeter');
  ctx.subscriptions.push(output);
  const status = new RunStatus();
  ctx.subscriptions.push(status);
  host = new PlanHost({
    kv: ctx.globalState,
    secrets: { get: async (k) => ctx.secrets.get(k), set: async (k, v) => ctx.secrets.store(k, v), delete: async (k) => ctx.secrets.delete(k) },
    log: { info: (s) => output?.appendLine(s), error: (s) => output?.appendLine(`Error: ${s}`) },
    storageDir: path.join(ctx.globalStorageUri.fsPath, 'dmeter'),
    k6Bin: async () => { const k = await svc.ensureK6(true); if (!k) throw new Error('k6 is needed to run a plan.'); return k.bin; },
    saveRun: async (r) => { await svc.runs.put(r); svc.runsChanged(); },
    onSession: (s) => status.track(s),
    ...aiPorts(ctx),
    onView: (v) => { if (PlanPanel.current) PlanPanel.current.panel.title = v === 'nodes' ? 'Dmeter: Load Nodes' : 'Dmeter Test Plan'; },
    settings: () => ({ rawMaxMB: Number(cfg().get('run.rawMaxMB')) || 1024, resultsTreeMax: Number(cfg().get('run.resultsTreeMax')) || 200, heapLimitMB: Number(cfg().get('run.heapWatchdogMB')) || 512 }),
    dialogs: {
      openFile: async (o) => (await vscode.window.showOpenDialog({ title: o.title, canSelectMany: false, filters: o.filters }))?.[0]?.fsPath,
      saveFile: async (o) => (await vscode.window.showSaveDialog({ title: o.title, defaultUri: vscode.Uri.file(path.isAbsolute(o.defaultPath) ? o.defaultPath : path.join(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? homedir(), o.defaultPath)), filters: o.filters }))?.fsPath,
      confirm: async (message, detail, ...actions) => vscode.window.showWarningMessage(message, { modal: true, detail }, ...actions),
      input: async (o) => vscode.window.showInputBox({ title: o.title, prompt: o.prompt, password: o.password, value: o.value, ignoreFocusOut: true }),
      openText: async (content, language) => { await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content, language })); },
      openPath: async (f) => { await vscode.env.openExternal(vscode.Uri.file(f)); },
    },
  });
  return host;
}

/** The host if Dmeter's plan side was used in this window (deactivate needs nothing otherwise). */
export const currentPlanHost = () => host;

/** Status bar item while a run is going: elapsed, VUs, throughput; click stops it. One tick per second. */
class RunStatus implements vscode.Disposable {
  private item?: vscode.StatusBarItem;
  private pump?: TickPump;
  track(s: RunSession) {
    if (s.final) { if (!host?.registry.active.length) this.hide(); return; }
    this.pump?.dispose();
    if (!this.item) {
      this.item = vscode.window.createStatusBarItem('dmeter.run', vscode.StatusBarAlignment.Left, 50);
      this.item.name = 'Dmeter run';
      this.item.command = 'dmeter.stopRun';
    }
    this.item.show();
    this.pump = s.attach((t) => {
      if (!this.item) return;
      const e = Math.round(t.stats.elapsed);
      if (['passed', 'failed', 'stopped', 'error', 'interrupted'].includes(t.state)) { setTimeout(() => this.track(s), 0); return; }
      this.item.text = `$(pulse) Dmeter ${Math.floor(e / 60)}:${String(e % 60).padStart(2, '0')} · ${t.stats.vus} VUs · ${t.stats.rps.toFixed(1)}/s${t.stats.errPct ? ` · ${t.stats.errPct.toFixed(1)}% err` : ''}`;
      this.item.tooltip = `${t.name}: ${t.state}${t.mode === 'distributed' ? ` on ${t.nodes?.length ?? 0} nodes` : ''}. Click to stop.`;
    }, 1000);
  }
  hide() { this.pump?.dispose(); this.pump = undefined; this.item?.dispose(); this.item = undefined; }
  dispose() { this.hide(); }
}

export class PlanPanel {
  static current: PlanPanel | undefined;
  private conn;
  private disposables: vscode.Disposable[] = [];

  static show(ctx: vscode.ExtensionContext, svc: PerfService, file?: string, tab?: string) {
    const h = planHost(ctx, svc);
    if (tab) h.showTab(tab);
    if (!PlanPanel.current) {
      const panel = vscode.window.createWebviewPanel('dmeter.plan', 'Dmeter Test Plan', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: false, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'dist')] });
      panel.iconPath = vscode.Uri.joinPath(ctx.extensionUri, 'media', 'icon.png');
      PlanPanel.current = new PlanPanel(ctx, h, panel);
    } else PlanPanel.current.panel.reveal();
    PlanPanel.current.panel.title = tab === 'nodes' ? 'Dmeter: Load Nodes' : 'Dmeter Test Plan';
    if (file) void h.openFile(file).catch((e) => vscode.window.showErrorMessage(`Dmeter: ${(e as Error).message}`));
    return PlanPanel.current;
  }

  /** After a window reload VS Code gives the panel back; the page reattaches to any running session. */
  static revive(ctx: vscode.ExtensionContext, svc: PerfService, panel: vscode.WebviewPanel) {
    panel.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'dist')] };
    PlanPanel.current?.panel.dispose();
    PlanPanel.current = new PlanPanel(ctx, planHost(ctx, svc), panel);
  }

  private constructor(private ctx: vscode.ExtensionContext, h: PlanHost, readonly panel: vscode.WebviewPanel) {
    this.conn = h.connect((m: ToPlanPage) => { void panel.webview.postMessage(m); });
    panel.webview.html = this.html();
    this.disposables.push(
      panel.webview.onDidReceiveMessage((m: FromPlanPage) => this.conn.receive(m)),
      panel.onDidChangeViewState(() => this.conn.setVisible(panel.visible)),
      panel.onDidDispose(() => { PlanPanel.current = undefined; this.conn.dispose(); for (const d of this.disposables) d.dispose(); }),
    );
  }

  private html(): string {
    const nonce = randomBytes(16).toString('base64');
    const js = this.panel.webview.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'dist', 'plan.js'));
    const csp = `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}' ${this.panel.webview.cspSource}`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"></div><div id="toast" hidden></div>
<script nonce="${nonce}" src="${js}"></script></body></html>`;
  }
}

