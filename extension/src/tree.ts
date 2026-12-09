/**
 * The Devvy view in the activity bar: a browser for the tools. Favourites and recently opened tools
 * first (kept in the extension's global state), then every tool by category, or by team or industry
 * (devvy.tools.groupBy; toolGroups.ts). A company edition with business functions shows them as the
 * first level by default (Function ▸ Category ▸ Tool). With "My team" set (devvy.myTeam, devvy.myIndustry; myTeam.ts) a
 * pinned "For <team>" section with its starter set comes first. Clicking a tool opens it
 * in its own editor tab (toolPanel.ts); right-click opens it to the side or adds it to the favourites.
 */
import * as vscode from 'vscode';
import { loadCore, type AudienceInfo, type CategoryInfo, type EntryInfo, type FunctionInfo } from './core';
import { CATEGORY_NAMES, FAVORITES_KEY, IN_SETTINGS, RECENT_OPENED_KEY, favoriteEntry, pushRecent, setFavorite, toolContext } from './browse';
import type { SyncHub } from './sync';
import { ACCESS_KEY, allowedOnly, roleAllows, type ToolAccessRule } from './access';
import { treeIcon } from './toolPanel';
import { cleanGroupBy, functionGroups, groupCodicon, groupTools, topGroups, type GroupBy, type Group } from './toolGroups';
import { pinnedEntry, pinnedSlugs, pinnedTitle, sameTeam, type MyTeam } from './myTeam';


export type Node =
  | { kind: 'section'; id: 'favorites' | 'recent' | 'mine' }
  /** A folder: a category (`cat` set, the default grouping) or a team, industry or sub-group. */
  | { kind: 'category'; group: Group; cat?: CategoryInfo; count: number }
  | { kind: 'tool'; entry: EntryInfo; text: boolean; fav: boolean; parent: string };

export class ToolsTree implements vscode.TreeDataProvider<Node> {
  private tools: EntryInfo[] | undefined;
  private cats: CategoryInfo[] = [];
  private audiences: AudienceInfo[] | undefined;
  private functions: FunctionInfo[] = [];
  /** How the folders are made (devvy.tools.groupBy); set by the extension from the setting. */
  groupBy: GroupBy = 'category';
  /** My team and My industry (devvy.myTeam, devvy.myIndustry); set by the extension from the settings. */
  myTeam: MyTeam = { team: null, industry: null };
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

  /** Group the folders another way (the setting changed). */
  setGroupBy(v: unknown) {
    const next = cleanGroupBy(v);
    if (next === this.groupBy) return;
    this.groupBy = next;
    this.changed.fire(undefined);
  }

  /** Pin another team's tools, or none (the settings changed). */
  setMyTeam(v: MyTeam) {
    if (sameTeam(v, this.myTeam)) return;
    this.myTeam = { team: v.team, industry: v.industry };
    this.changed.fire(undefined);
  }

  /** The teams and industries the core knows (for checking a setting's value). */
  get audienceList(): AudienceInfo[] | undefined { this.load(); return this.audiences; }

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
    this.audiences = core.audiences?.();
    this.functions = core.functions?.() ?? [];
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
      const sections: Node[] = [];
      if (this.pinned(access).length) sections.push({ kind: 'section', id: 'mine' });
      if (favs.size) sections.push({ kind: 'section', id: 'favorites' });
      if (this.recent.length) sections.push({ kind: 'section', id: 'recent' });
      const groups = this.groupBy === 'category' && this.functions.length ? functionGroups(this.functions, tools) : topGroups(this.groupBy, tools, this.cats, this.audiences);
      return [...sections, ...groups.map((group): Node => ({ kind: 'category', group, cat: this.cats.find((c) => group.key === `category:${c.id}`), count: group.count }))];
    }
    if (node.kind === 'section' && node.id === 'mine') {
      const all = loadCore().entries();
      return this.pinned(access).map((slug) => pinnedEntry(all, slug)!).map((e) => this.row(e, 'mine', favs));
    }
    if (node.kind === 'section') {
      const all = loadCore().entries();
      const ids = node.id === 'favorites' ? this.favorites : this.recent;
      // A mode starred in the app is listed as that mode; each row once (tree ids must be unique).
      const rows = ids.map((id) => favoriteEntry(all, id)).filter((e): e is EntryInfo => !!e && roleAllows(access, e));
      return [...new Map(rows.map((e) => [e.slug, e])).values()].map((e) => this.row(e, node.id, favs));
    }
    if (node.kind === 'category') {
      // A category's rows keep their old ids (`data/json-tools`), so the view keeps what was expanded and selected.
      const parent = node.cat ? node.cat.id : node.group.key;
      const sub = (node.group.groups ?? []).map((group): Node => ({ kind: 'category', group, count: group.count }));
      return [...sub, ...groupTools(node.group, tools).map((e) => this.row(e, parent, favs))];
    }
    return [];
  }

  /** My team's pinned slugs that the active role allows (none with no team set: the tree is as it always was). */
  private pinned(access: ToolAccessRule | undefined): string[] {
    if (!this.myTeam.team && !this.myTeam.industry) return [];
    this.load();
    const all = loadCore().entries();
    return pinnedSlugs(this.myTeam, this.audiences, (slug) => { const e = pinnedEntry(all, slug); return !!e && !IN_SETTINGS(e) && roleAllows(access, e); });
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === 'section' && node.id === 'mine') {
      const t = pinnedTitle(this.myTeam, this.audiences);
      const item = new vscode.TreeItem(t.label, vscode.TreeItemCollapsibleState.Expanded);
      item.id = 'section:mine';
      if (t.description) item.description = t.description;
      item.iconPath = new vscode.ThemeIcon(groupCodicon(t.icon ?? ''));
      item.tooltip = 'Your team’s starter tools. Change it with Devvy: Choose My Team…';
      item.contextValue = 'devvySection mine';
      return item;
    }
    if (node.kind === 'section') {
      const fav = node.id === 'favorites';
      const item = new vscode.TreeItem(fav ? 'Favorites' : 'Recent', vscode.TreeItemCollapsibleState.Expanded);
      item.id = `section:${node.id}`;
      item.iconPath = new vscode.ThemeIcon(fav ? 'star-full' : 'history');
      item.contextValue = `devvySection ${node.id}`;
      return item;
    }
    if (node.kind === 'category') {
      const item = new vscode.TreeItem(node.group.name, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = node.group.key;
      item.description = String(node.count);
      item.iconPath = node.cat ? treeIcon(this.context, node.cat.icon, node.cat.hue) ?? vscode.ThemeIcon.Folder
        : node.group.lucide ? treeIcon(this.context, node.group.icon, node.group.hue) ?? vscode.ThemeIcon.Folder
        : new vscode.ThemeIcon(groupCodicon(node.group.key));
      item.contextValue = node.cat ? 'devvyCategory' : 'devvyGroup';
      return item;
    }
    const e = node.entry;
    const item = new vscode.TreeItem(e.name, vscode.TreeItemCollapsibleState.None);
    item.id = `${node.parent}/${e.slug}`;
    const inSection = node.parent === 'favorites' || node.parent === 'recent' || node.parent === 'mine';
    if (inSection) item.description = this.cats.find((c) => c.id === e.category)?.name ?? e.category;
    const tip = new vscode.MarkdownString(`**${e.name}**${node.fav ? ' $(star-full)' : ''}\n\n${e.description}`, true);
    item.tooltip = tip;
    item.iconPath = treeIcon(this.context, e.icon, e.hue) ?? new vscode.ThemeIcon('tools');
    item.contextValue = toolContext({ text: node.text, fav: node.fav });
    item.command = { command: 'devvy.openTool', title: 'Open', arguments: [e.slug] };
    return item;
  }
}
