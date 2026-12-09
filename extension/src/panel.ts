/** The Devvy Studio panel: the whole app in an editor tab. One at a time. */
import * as vscode from 'vscode';
import { AppHost } from './appHost';
import type { OpenMsg } from './protocol';

/** The product name: a company edition's (set by scripts/build.mjs with VITE_EDITION), or the public one. */
declare const __PRODUCT_NAME__: string | undefined;
const PRODUCT_NAME = typeof __PRODUCT_NAME__ === 'string' ? __PRODUCT_NAME__ : 'Devvy Studio';

export class StudioPanel {
  static current: StudioPanel | undefined;
  static readonly viewType = 'devvy.studio';

  readonly host: AppHost;

  private constructor(readonly panel: vscode.WebviewPanel, context: vscode.ExtensionContext) {
    this.host = new AppHost(context, panel.webview, 'panel', () => vscode.workspace.workspaceFolders?.[0]?.uri);
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'icon.png');
    panel.onDidDispose(() => { this.host.dispose(); if (StudioPanel.current === this) StudioPanel.current = undefined; });
  }

  /** Show the panel, creating it if needed. `background` keeps focus in the editor. */
  static show(context: vscode.ExtensionContext, opts: { background?: boolean } = {}): StudioPanel {
    if (StudioPanel.current) {
      if (!opts.background) StudioPanel.current.panel.reveal(undefined, false);
      return StudioPanel.current;
    }
    const panel = vscode.window.createWebviewPanel(StudioPanel.viewType, PRODUCT_NAME,
      { viewColumn: opts.background ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active, preserveFocus: !!opts.background },
      { enableScripts: true, retainContextWhenHidden: true });
    StudioPanel.current = new StudioPanel(panel, context);
    return StudioPanel.current;
  }

  /** After a window reload, VS Code hands back the panel that was open. */
  static revive(panel: vscode.WebviewPanel, context: vscode.ExtensionContext) {
    StudioPanel.current?.panel.dispose();
    StudioPanel.current = new StudioPanel(panel, context);
  }

  static open(context: vscode.ExtensionContext, msg: Omit<OpenMsg, 'type'>) {
    StudioPanel.show(context).host.open(msg);
  }
}
