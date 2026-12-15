/**
 * VS Code adapter of the Dmeter Run page (src/webview/run.ts): live and finished runs of suites, k6 scripts
 * and Test Plans, from the same editor-free host as the Test Plan page. Not kept alive while hidden; it
 * reattaches to the running session when shown again.
 */
import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { planHost } from './planPanel';
import type { PerfService } from './perfService';
import type { FromPlanPage, ToPlanPage } from './ui/planProtocol';

export class RunPanel {
  static current: RunPanel | undefined;
  private conn;
  private disposables: vscode.Disposable[] = [];

  static show(ctx: vscode.ExtensionContext, svc: PerfService, runId?: string): RunPanel {
    const h = planHost(ctx, svc);
    if (!RunPanel.current) {
      const panel = vscode.window.createWebviewPanel('dmeter.run', 'Dmeter Run', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: false, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'dist')] });
      panel.iconPath = vscode.Uri.joinPath(ctx.extensionUri, 'media', 'icon.png');
      RunPanel.current = new RunPanel(ctx, h, panel);
    } else RunPanel.current.panel.reveal(undefined, true);
    if (runId) void RunPanel.current.conn.receive({ type: 'run:attach', id: runId });
    return RunPanel.current;
  }

  static revive(ctx: vscode.ExtensionContext, svc: PerfService, panel: vscode.WebviewPanel) {
    panel.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'dist')] };
    RunPanel.current?.panel.dispose();
    RunPanel.current = new RunPanel(ctx, planHost(ctx, svc), panel);
  }

  private constructor(private ctx: vscode.ExtensionContext, h: ReturnType<typeof planHost>, readonly panel: vscode.WebviewPanel) {
    this.conn = h.connect((m: ToPlanPage) => { void panel.webview.postMessage(m); });
    panel.webview.html = this.html();
    this.disposables.push(
      panel.webview.onDidReceiveMessage((m: FromPlanPage) => this.conn.receive(m)),
      panel.onDidChangeViewState(() => this.conn.setVisible(panel.visible)),
      panel.onDidDispose(() => { RunPanel.current = undefined; this.conn.dispose(); for (const d of this.disposables) d.dispose(); }),
    );
  }

  private html(): string {
    const nonce = randomBytes(16).toString('base64');
    const js = this.panel.webview.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'dist', 'run.js'));
    const csp = `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}' ${this.panel.webview.cspSource}`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"></div><div id="toast" hidden></div>
<script nonce="${nonce}" src="${js}"></script></body></html>`;
  }
}
