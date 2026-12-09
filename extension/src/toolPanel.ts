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
import { iconFile, instanceKey, nextInstance, pageSlug, splitInstanceKey, tabTarget, tabTitle, type TabTarget } from './browse';
import { myTools } from './myTools';

/** The tab a slug opens in: a tool of the catalogue (or a page), else one of the user's own tools (myTools.ts). */
export function targetFor(slug: string): TabTarget | undefined {
  return tabTarget(loadCore().entries(), slug) ?? myTools()?.target(pageSlug(slug));
}

export interface OpenOptions {
  /** Text for the mode's first input. */
  input?: string;
  /** Open beside the editor and keep the focus there (tools run for Run Tool on Selection). */
  background?: boolean;
  /** Open in the editor group to the side. */
  toSide?: boolean;
  /** Open the tool in Bulk: once per row of a sheet, or per file (Run a Tool in Bulk…). */
  bulk?: boolean;
}

/** A second (third…) tab of a tool, and what it is called and starts from. */
interface TabExtras { instance?: string; title?: string; seed?: unknown; savedItemId?: string }

export class ToolPanel {
  static readonly viewType = 'devvy.tool';
  private static readonly open_ = new Map<string, ToolPanel>();
  /** Told when a tool tab is opened or shown, with its key (the tool id, or a page). */
  static onDidOpen: ((key: string) => void) | undefined;

  readonly host: AppHost;
  /** The tool (or page) this tab is for: `key` without the instance. */
  readonly tool: string;
  readonly instance: string;
  /** The name the user gave the tab (Rename Tab), if any. */
  private customTitle: string | undefined;
  /** Only for the first page load of a duplicate. */
  private seed: unknown;
  private savedItem: string | undefined;

  private constructor(readonly key: string, readonly panel: vscode.WebviewPanel, private readonly context: vscode.ExtensionContext, readonly slug: string, readonly target: TabTarget, extras: TabExtras = {}) {
    this.tool = target.key;
    this.instance = extras.instance ?? '';
    this.customTitle = extras.title?.trim() || undefined;
    this.seed = extras.seed;
    this.savedItem = extras.savedItemId;
    this.host = new AppHost(context, panel.webview, 'tool', () => vscode.workspace.workspaceFolders?.[0]?.uri, slug, () => ({
      ...(this.instance ? { instance: this.instance } : {}),
      ...(this.customTitle ? { title: this.customTitle } : {}),
      ...(this.seed !== undefined ? { seed: this.seed } : {}),
      ...(this.savedItem ? { savedItemId: this.savedItem } : {}),
    }));
    // The seed is in the page now; a later reload keeps the tab's own state instead.
    this.seed = undefined;
    panel.title = tabTitle(target.title, this.customTitle, this.instance);
    panel.iconPath = iconFor(context, target);
    ToolPanel.open_.set(key, this);
    panel.onDidChangeViewState(() => { if (panel.active) ToolPanel.lastActive = this; });
    if (panel.active) ToolPanel.lastActive = this;
    panel.onDidDispose(() => {
      this.host.dispose();
      if (ToolPanel.open_.get(key) === this) ToolPanel.open_.delete(key);
      if (ToolPanel.lastActive === this) ToolPanel.lastActive = undefined;
    });
  }

  private static lastActive: ToolPanel | undefined;

  /**
   * The saved item of the app's Collections this tab was opened from or last saved to, if any. Kept in
   * the webview's state, so opening the item after Reload Window still brings this tab to the front.
   */
  get savedItemId(): string | undefined { return this.savedItem; }
  set savedItemId(id: string | undefined) {
    if (id === this.savedItem) return;
    this.savedItem = id;
    this.host.send({ type: 'tabState', savedItemId: id ?? null });
  }

  /** Every open tool tab. */
  static all(): ToolPanel[] { return [...ToolPanel.open_.values()]; }
  /** The tool tab in front, if a tool tab is the active editor. */
  static active(): ToolPanel | undefined {
    return ToolPanel.all().find((t) => t.panel.active) ?? (ToolPanel.lastActive?.panel.active ? ToolPanel.lastActive : undefined);
  }
  /** The tab of a tool (by any of its slugs), if it is open: its first tab, else another of its tabs. */
  static find(slug: string): ToolPanel | undefined {
    const t = targetFor(slug);
    return t ? ToolPanel.ofTool(t.key) : undefined;
  }
  private static ofTool(tool: string): ToolPanel | undefined {
    return ToolPanel.open_.get(tool) ?? ToolPanel.all().find((p) => p.tool === tool);
  }

  /** The tab's name: the one the user gave it, else the tool's. */
  get title(): string { return this.panel.title; }
  get renamed(): boolean { return !!this.customTitle; }

  /** Give the tab a name of its own (empty: the tool's name again). Kept across reloads. */
  rename(name: string | undefined) {
    this.customTitle = name?.trim().slice(0, 120) || undefined;
    this.panel.title = tabTitle(this.target.title, this.customTitle, this.instance);
    this.host.send({ type: 'tabState', title: this.customTitle ?? null });
  }

  /** Another tab of the same tool, starting from what this one shows. */
  async duplicate(): Promise<ToolPanel> {
    const seed = await this.host.snapshot();
    const taken = ToolPanel.all().filter((p) => p.tool === this.tool).map((p) => p.instance);
    const instance = nextInstance(taken);
    const title = this.customTitle ? `${this.customTitle} (${instance})` : undefined;
    const panel = vscode.window.createWebviewPanel(ToolPanel.viewType, this.target.title,
      { viewColumn: this.panel.viewColumn ?? vscode.ViewColumn.Active, preserveFocus: false },
      { enableScripts: true, retainContextWhenHidden: true });
    const tab = new ToolPanel(instanceKey(this.tool, instance), panel, this.context, this.slug, this.target, { instance, title, seed: seed ?? undefined });
    ToolPanel.onDidOpen?.(this.tool);
    return tab;
  }

  /**
   * Open a saved item of the app's Collections (appCollections.ts) in a tab of its tool, with its
   * saved state: the tab that shows it already, else the tool's first tab if none is open, else
   * another tab of the tool, so a tab the user is working in is never overwritten. The page builds
   * the tab from the item (studio/src/platform/hostApp.ts, initToolView).
   */
  static openSaved(context: vscode.ExtensionContext, slug: string, item: { id: string; name: string }): ToolPanel | undefined {
    slug = pageSlug(slug);
    const target = targetFor(slug);
    if (!target) return undefined;
    const showing = ToolPanel.all().find((p) => p.tool === target.key && p.savedItemId === item.id);
    if (showing) { showing.panel.reveal(undefined, false); return showing; }
    const taken = ToolPanel.all().filter((p) => p.tool === target.key).map((p) => p.instance);
    const instance = taken.length ? nextInstance(taken) : '';
    const panel = vscode.window.createWebviewPanel(ToolPanel.viewType, target.title,
      { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
      { enableScripts: true, retainContextWhenHidden: true });
    const tab = new ToolPanel(instanceKey(target.key, instance), panel, context, slug, target, { instance, title: item.name, seed: { savedItem: item }, savedItemId: item.id });
    ToolPanel.onDidOpen?.(target.key);
    return tab;
  }

  /** Open a tool (or a page) in its tab, creating the tab if needed. Undefined for an unknown slug. */
  static open(context: vscode.ExtensionContext, slug: string, opts: OpenOptions = {}): ToolPanel | undefined {
    slug = pageSlug(slug);
    const target = targetFor(slug);
    if (!target) { void vscode.window.showErrorMessage(`Devvy has no tool called "${slug}".`); return undefined; }
    const column = opts.toSide || opts.background ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;
    let tab = ToolPanel.ofTool(target.key);
    if (tab) {
      if (opts.toSide) tab.panel.reveal(vscode.ViewColumn.Beside, false);
      else if (!opts.background) tab.panel.reveal(undefined, false);
      // Another mode of the tool, or text for it: the page switches its one tab. (Not for a tool run
      // in the background for Run Tool on Selection, which leaves the tab as the user left it.)
      if (!opts.background && (slug !== target.key || opts.input !== undefined || opts.bulk)) tab.host.open({ slug, input: opts.input, ...(opts.bulk ? { bulk: true } : {}) });
    } else {
      const panel = vscode.window.createWebviewPanel(ToolPanel.viewType, target.title,
        { viewColumn: column, preserveFocus: !!opts.background },
        { enableScripts: true, retainContextWhenHidden: true });
      tab = new ToolPanel(target.key, panel, context, slug, target);
      if (opts.input !== undefined || opts.bulk) tab.host.open({ slug, input: opts.input, ...(opts.bulk ? { bulk: true } : {}) });
    }
    ToolPanel.onDidOpen?.(target.key);
    return tab;
  }

  /** After a restart, VS Code hands back a tool tab that was open. */
  static revive(panel: vscode.WebviewPanel, context: vscode.ExtensionContext, state: unknown) {
    const st = (state ?? {}) as { tool?: unknown; instance?: unknown; title?: unknown; savedItemId?: unknown };
    const slug = typeof st.tool === 'string' ? pageSlug(st.tool) : undefined;
    const target = slug ? targetFor(slug) : undefined;
    const instance = target && typeof st.instance === 'string' ? splitInstanceKey(instanceKey(target.key, st.instance)).instance : '';
    const key = target ? instanceKey(target.key, instance) : '';
    // A tab of a tool that is gone, or one already open: close it.
    if (!target || ToolPanel.open_.has(key)) { panel.dispose(); return; }
    new ToolPanel(key, panel, context, slug!, target, {
      instance, title: typeof st.title === 'string' ? st.title : undefined,
      savedItemId: typeof st.savedItemId === 'string' && st.savedItemId ? st.savedItemId : undefined,
    });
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
