/**
 * Tool tabs: each Devvy tool in an editor tab of its own, titled with the tool's name and icon, so
 * VS Code's tabs, splits and groups do the work the app's own tab bar does in the full app. One tab
 * per tool: opening a tool that is open shows its tab (switching it to the mode asked for).
 *
 * The page in each tab is the app in its single-tool view (studio/src/shell/SingleTool.tsx): the
 * tool, without the app's icon rail, side panel, tab bar, top bar or status bar. Tabs come back after
 * a restart with their state (WebviewPanelSerializer in extension.ts; the page keeps its tool's slug
 * in its webview state).
 */
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { AppHost } from './appHost';
import { loadCore } from './core';
import { iconFile, pageSlug, tabTarget, type TabTarget } from './browse';

export interface OpenOptions {
  /** Text for the mode's first input. */
  input?: string;
  /** Open beside the editor and keep the focus there (tools run for Run Tool on Selection). */
  background?: boolean;
  /** Open in the editor group to the side. */
  toSide?: boolean;
}

export class ToolPanel {
  static readonly viewType = 'devvy.tool';
  private static readonly open_ = new Map<string, ToolPanel>();
  /** Told when a tool tab is opened or shown, with its key (the tool id, or a page). */
  static onDidOpen: ((key: string) => void) | undefined;

  readonly host: AppHost;

  private constructor(readonly key: string, readonly panel: vscode.WebviewPanel, context: vscode.ExtensionContext, slug: string, target: TabTarget) {
    this.host = new AppHost(context, panel.webview, 'tool', () => vscode.workspace.workspaceFolders?.[0]?.uri, slug);
    panel.title = target.title;
    panel.iconPath = iconFor(context, target);
    ToolPanel.open_.set(key, this);
    panel.onDidDispose(() => { this.host.dispose(); if (ToolPanel.open_.get(key) === this) ToolPanel.open_.delete(key); });
  }

  /** Every open tool tab. */
  static all(): ToolPanel[] { return [...ToolPanel.open_.values()]; }
  /** The tab of a tool (by any of its slugs), if it is open. */
  static find(slug: string): ToolPanel | undefined {
    const t = tabTarget(loadCore().entries(), slug);
    return t ? ToolPanel.open_.get(t.key) : undefined;
  }

  /** Open a tool (or a page) in its tab, creating the tab if needed. Undefined for an unknown slug. */
  static open(context: vscode.ExtensionContext, slug: string, opts: OpenOptions = {}): ToolPanel | undefined {
    slug = pageSlug(slug);
    const target = tabTarget(loadCore().entries(), slug);
    if (!target) { void vscode.window.showErrorMessage(`Devvy has no tool called "${slug}".`); return undefined; }
    const column = opts.toSide || opts.background ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;
    let tab = ToolPanel.open_.get(target.key);
    if (tab) {
      if (opts.toSide) tab.panel.reveal(vscode.ViewColumn.Beside, false);
      else if (!opts.background) tab.panel.reveal(undefined, false);
      // Another mode of the tool, or text for it: the page switches its one tab. (Not for a tool run
      // in the background for Run Tool on Selection, which leaves the tab as the user left it.)
      if (!opts.background && (slug !== target.key || opts.input !== undefined)) tab.host.open({ slug, input: opts.input });
    } else {
      const panel = vscode.window.createWebviewPanel(ToolPanel.viewType, target.title,
        { viewColumn: column, preserveFocus: !!opts.background },
        { enableScripts: true, retainContextWhenHidden: true });
      tab = new ToolPanel(target.key, panel, context, slug, target);
      if (opts.input !== undefined) tab.host.open({ slug, input: opts.input });
    }
    ToolPanel.onDidOpen?.(target.key);
    return tab;
  }

  /** After a restart, VS Code hands back a tool tab that was open. */
  static revive(panel: vscode.WebviewPanel, context: vscode.ExtensionContext, state: unknown) {
    const saved = (state as { tool?: unknown } | undefined)?.tool;
    const slug = typeof saved === 'string' ? pageSlug(saved) : undefined;
    const target = slug ? tabTarget(loadCore().entries(), slug) : undefined;
    // A tab of a tool that is gone, or a second tab of one already open: close it.
    if (!target || ToolPanel.open_.has(target.key)) { panel.dispose(); return; }
    new ToolPanel(target.key, panel, context, slug!, target);
  }
}

function iconFor(context: vscode.ExtensionContext, t: TabTarget): vscode.Uri | { light: vscode.Uri; dark: vscode.Uri } {
  const dir = vscode.Uri.joinPath(context.extensionUri, 'media', 'icons');
  const light = vscode.Uri.joinPath(dir, iconFile(t.icon, t.hue, 'light'));
  const dark = vscode.Uri.joinPath(dir, iconFile(t.icon, t.hue, 'dark'));
  if (fs.existsSync(light.fsPath) && fs.existsSync(dark.fsPath)) return { light, dark };
  return vscode.Uri.joinPath(context.extensionUri, 'media', 'icon.png');
}

/** The icon files for a tree row, if they were built. */
export function treeIcon(context: vscode.ExtensionContext, icon: string | undefined, hue: number | undefined): { light: vscode.Uri; dark: vscode.Uri } | undefined {
  if (!icon || hue === undefined) return undefined;
  const dir = vscode.Uri.joinPath(context.extensionUri, 'media', 'icons');
  const light = vscode.Uri.joinPath(dir, iconFile(icon, hue, 'light'));
  const dark = vscode.Uri.joinPath(dir, iconFile(icon, hue, 'dark'));
  return fs.existsSync(light.fsPath) ? { light, dark } : undefined;
}
