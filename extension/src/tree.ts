/**
 * The Devvy view in the activity bar: a browser for the tools. Favourites and recently opened tools
 * first (kept in the extension's global state), then every tool by category. Clicking a tool opens it
 * in its own editor tab (toolPanel.ts); right-click opens it to the side or adds it to the favourites.
 */
import * as vscode from 'vscode';
import { loadCore, type CategoryInfo, type EntryInfo } from './core';
import { FAVORITES_KEY, IN_SETTINGS, RECENT_OPENED_KEY, favoriteEntry, pushRecent, setFavorite, toolContext } from './browse';
import type { SyncHub } from './sync';
import { ACCESS_KEY, allowedOnly, roleAllows, type ToolAccessRule } from './access';
import { treeIcon } from './toolPanel';

/** Categories for a core without categories() (the names the app uses). */
const CATEGORY_NAMES: Record<string, string> = {
  developer: 'Developer', data: 'Data', text: 'Text', api: 'API', devops: 'DevOps', office: 'Sheets & Office',
  security: 'Security', images: 'Images', pdf: 'PDF', media: 'Audio & Video', files: 'Files', design: 'Design',
  utilities: 'Utilities', business: 'Business', social: 'Social', workflows: 'Workflows', 'my-tools': 'My Tools',
};

export type Node =
  | { kind: 'section'; id: 'favorites' | 'recent' }
  | { kind: 'category'; cat: CategoryInfo; count: number }
  | { kind: 'tool'; entry: EntryInfo; text: boolean; fav: boolean; parent: string };

export class ToolsTree implements vscode.TreeDataProvider<Node> {
  private tools: EntryInfo[] | undefined;
  private cats: CategoryInfo[] = [];
  /** Screens with at least one text mode (Run on selection applies to them). */
  private textTools = new Set<string>();
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  /** Favourites go through the hub, which tells every open Devvy tab (sync.ts). */
  private hub: SyncHub | undefined;

  constructor(private readonly context: vscode.ExtensionContext) {}

  /** Keep the favourites in step with the app in every Devvy tab (the star in each tool's header). */
  useHub(hub: SyncHub): vscode.Disposable {
    this.hub = hub;
    const sub = hub.onDidChange(() => this.changed.fire(undefined));
    return { dispose: () => sub.dispose() };
  }

  get favorites(): string[] { return this.context.globalState.get<string[]>(FAVORITES_KEY, []); }
  get recent(): string[] { return this.context.globalState.get<string[]>(RECENT_OPENED_KEY, []); }
  /** The active role's tool access rule, as the app last sent it (access.ts). */
  get access(): ToolAccessRule | undefined { return this.context.globalState.get<ToolAccessRule>(ACCESS_KEY); }

  /** Keep the rule the app sent and list only what it allows. */
  async setAccess(rule: ToolAccessRule) {
    if (JSON.stringify(rule) === JSON.stringify(this.access)) return;
    await this.context.globalState.update(ACCESS_KEY, rule);
    this.changed.fire(undefined);
  }

  /** Star or unstar a tool. Unstarring also takes out a mode of it that was starred in the app. */
  async setFavorite(tool: string, on: boolean, slug?: string) {
    let next = setFavorite(this.favorites, tool, on);
    if (!on && slug && slug !== tool) next = setFavorite(next, slug, false);
    if (this.hub) await this.hub.setFavorites(next);
    else await this.context.globalState.update(FAVORITES_KEY, next);
    this.changed.fire(undefined);
  }

  async opened(tool: string) {
    if (tool.startsWith('@')) return;
    await this.context.globalState.update(RECENT_OPENED_KEY, pushRecent(this.recent, tool));
    this.changed.fire(undefined);
  }

  /** Read the favourites, recent tools and tool access again (after Import, backup.ts). */
  refresh() { this.changed.fire(undefined); }

  async clearRecent() {
    await this.context.globalState.update(RECENT_OPENED_KEY, []);
    this.changed.fire(undefined);
  }

  private load() {
    if (this.tools) return this.tools;
    const core = loadCore();
    this.textTools = new Set(core.textModes().map((m) => m.tool));
    // One row per screen: entries whose slug is the tool's own id.
    this.tools = core.entries().filter((e) => e.slug === e.tool && !IN_SETTINGS(e));
    this.cats = core.categories?.() ?? Object.entries(CATEGORY_NAMES).map(([id, name]) => ({ id, name, icon: '', hue: 0 }));
    return this.tools;
  }

  private row(entry: EntryInfo, parent: string, favs: Set<string>): Node {
    return { kind: 'tool', entry, text: this.textTools.has(entry.tool), fav: favs.has(entry.tool) || favs.has(entry.slug), parent };
  }

  getChildren(node?: Node): Node[] {
    const access = this.access;
    const tools = allowedOnly(access, this.load());
    const favs = new Set(this.favorites);
    if (!node) {
      const counts = new Map<string, number>();
      for (const t of tools) counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
      const sections: Node[] = [];
      if (favs.size) sections.push({ kind: 'section', id: 'favorites' });
      if (this.recent.length) sections.push({ kind: 'section', id: 'recent' });
      return [...sections, ...this.cats.filter((c) => counts.has(c.id)).map((cat): Node => ({ kind: 'category', cat, count: counts.get(cat.id)! }))];
    }
    if (node.kind === 'section') {
      const all = loadCore().entries();
      const ids = node.id === 'favorites' ? this.favorites : this.recent;
      // A mode starred in the app is listed as that mode; each row once (tree ids must be unique).
      const rows = ids.map((id) => favoriteEntry(all, id)).filter((e): e is EntryInfo => !!e && roleAllows(access, e));
      return [...new Map(rows.map((e) => [e.slug, e])).values()].map((e) => this.row(e, node.id, favs));
    }
    if (node.kind === 'category') {
      return tools.filter((t) => t.category === node.cat.id).sort((a, b) => a.name.localeCompare(b.name)).map((e) => this.row(e, node.cat.id, favs));
    }
    return [];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === 'section') {
      const fav = node.id === 'favorites';
      const item = new vscode.TreeItem(fav ? 'Favorites' : 'Recent', vscode.TreeItemCollapsibleState.Expanded);
      item.id = `section:${node.id}`;
      item.iconPath = new vscode.ThemeIcon(fav ? 'star-full' : 'history');
      item.contextValue = `devvySection ${node.id}`;
      return item;
    }
    if (node.kind === 'category') {
      const item = new vscode.TreeItem(node.cat.name, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = `category:${node.cat.id}`;
      item.description = String(node.count);
      item.iconPath = treeIcon(this.context, node.cat.icon, node.cat.hue) ?? vscode.ThemeIcon.Folder;
      item.contextValue = 'devvyCategory';
      return item;
    }
    const e = node.entry;
    const item = new vscode.TreeItem(e.name, vscode.TreeItemCollapsibleState.None);
    item.id = `${node.parent}/${e.slug}`;
    const inSection = node.parent === 'favorites' || node.parent === 'recent';
    if (inSection) item.description = this.cats.find((c) => c.id === e.category)?.name ?? e.category;
    const tip = new vscode.MarkdownString(`**${e.name}**${node.fav ? ' $(star-full)' : ''}\n\n${e.description}`, true);
    item.tooltip = tip;
    item.iconPath = treeIcon(this.context, e.icon, e.hue) ?? new vscode.ThemeIcon('tools');
    item.contextValue = toolContext({ text: node.text, fav: node.fav });
    item.command = { command: 'devvy.openTool', title: 'Open', arguments: [e.slug] };
    return item;
  }
}
