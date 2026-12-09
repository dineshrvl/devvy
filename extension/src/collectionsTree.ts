/**
 * The Collections view in the Devvy sidebar:
 * - "API requests": the API Client's saved requests and gRPC steps, by folder. The list is the one the
 *   extension keeps in step with every Devvy tab (sync.ts). Clicking a request opens it in its tool's
 *   tab (the API Client, or the gRPC Tester).
 * - The app's collections (appCollections.ts): saved tabs of any tool, in collections and folders, the
 *   same ones the Collections pane of Devvy Studio shows. Clicking a saved item opens its tool in a tab
 *   with the saved state.
 * Both show with no tab open.
 */
import * as vscode from 'vscode';
import { describeRequest, groupCollection, type CollectionGroup, type SavedRequest, type SyncHub } from './sync';
import { looseItems, type AppCollection, type AppCollections, type AppCollectionsData, type AppFolder, type AppSavedItem } from './appCollections';

export type CollectionNode =
  | { kind: 'requests' }
  | { kind: 'folder'; group: CollectionGroup }
  | { kind: 'request'; request: SavedRequest; folder: string }
  | { kind: 'appCollection'; collection: AppCollection }
  | { kind: 'appFolder'; folder: AppFolder }
  | { kind: 'appItem'; item: AppSavedItem };

/** What the tree shows for a saved item's tool: its name and icon, if this version has it. */
export type ToolLook = (toolId: string) => { title: string; icon?: vscode.TreeItem['iconPath'] } | undefined;

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

export class CollectionsTree implements vscode.TreeDataProvider<CollectionNode> {
  private readonly changed = new vscode.EventEmitter<CollectionNode | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(private readonly hub: SyncHub, private readonly app?: AppCollections, private readonly look: ToolLook = () => undefined) {
    hub.onDidChange(() => this.changed.fire(undefined));
    app?.onDidChange(() => this.changed.fire(undefined));
  }

  refresh() { this.changed.fire(undefined); }

  private appData(): AppCollectionsData {
    try { return this.app?.data() ?? { collections: [], folders: [], items: [] }; }
    catch { return { collections: [], folders: [], items: [] }; }
  }

  getChildren(node?: CollectionNode): CollectionNode[] {
    if (!node) {
      const requests: CollectionNode[] = this.hub.collection.requests.length ? [{ kind: 'requests' }] : [];
      return [...requests, ...[...this.appData().collections].sort(byName).map((collection): CollectionNode => ({ kind: 'appCollection', collection }))];
    }
    if (node.kind === 'requests') {
      const groups = groupCollection(this.hub.collection);
      // No folders: the requests themselves, without a "No folder" row around them.
      if (groups.length === 1 && !groups[0].folder) return groups[0].requests.map((request) => ({ kind: 'request', request, folder: '' }));
      return groups.map((group): CollectionNode => ({ kind: 'folder', group }));
    }
    if (node.kind === 'folder') return node.group.requests.map((request) => ({ kind: 'request', request, folder: node.group.folder?.id ?? '' }));
    if (node.kind === 'appCollection' || node.kind === 'appFolder') {
      const d = this.appData();
      const cid = node.kind === 'appCollection' ? node.collection.id : node.folder.collection_id;
      const parent = node.kind === 'appCollection' ? null : node.folder.id;
      const folders = d.folders.filter((f) => f.collection_id === cid && (f.parent_folder_id ?? null) === parent).sort(byName);
      const items = (parent === null ? looseItems(d, cid) : d.items.filter((i) => i.folder_id === parent)).sort(byName);
      return [...folders.map((folder): CollectionNode => ({ kind: 'appFolder', folder })), ...items.map((item): CollectionNode => ({ kind: 'appItem', item }))];
    }
    return [];
  }

  getTreeItem(node: CollectionNode): vscode.TreeItem {
    if (node.kind === 'requests') {
      const item = new vscode.TreeItem('API requests', vscode.TreeItemCollapsibleState.Expanded);
      item.id = 'requests';
      item.description = String(this.hub.collection.requests.length);
      item.tooltip = 'Requests and gRPC steps saved in the API Client';
      item.iconPath = new vscode.ThemeIcon('globe');
      item.contextValue = 'devvyCollectionRequests';
      return item;
    }
    if (node.kind === 'folder') {
      const f = node.group.folder;
      const item = new vscode.TreeItem(f?.name ?? 'No folder', vscode.TreeItemCollapsibleState.Expanded);
      item.id = `folder:${f?.id ?? ''}`;
      item.description = String(node.group.requests.length);
      item.iconPath = vscode.ThemeIcon.Folder;
      item.contextValue = 'devvyCollectionFolder';
      return item;
    }
    if (node.kind === 'request') {
      const r = node.request;
      const item = new vscode.TreeItem(r.name, vscode.TreeItemCollapsibleState.None);
      item.id = `request:${node.folder}/${r.id}`;
      item.description = describeRequest(r);
      item.tooltip = `${r.name}\n${describeRequest(r)}`;
      item.iconPath = new vscode.ThemeIcon(r.kind === 'grpc' ? 'server-process' : r.kind === 'ws' || r.kind === 'sse' ? 'radio-tower' : 'globe');
      item.contextValue = 'devvyCollectionRequest';
      item.command = { command: 'devvy.openCollectionItem', title: 'Open', arguments: [r.id] };
      return item;
    }
    if (node.kind === 'appCollection') {
      const c = node.collection;
      const item = new vscode.TreeItem(c.name, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = `app:${c.id}`;
      item.description = String(this.appData().items.filter((i) => i.collection_id === c.id).length);
      item.tooltip = c.description || c.name;
      item.iconPath = new vscode.ThemeIcon('bookmark');
      item.contextValue = 'devvyAppCollection';
      return item;
    }
    if (node.kind === 'appFolder') {
      const f = node.folder;
      const item = new vscode.TreeItem(f.name, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = `appFolder:${f.id}`;
      item.iconPath = vscode.ThemeIcon.Folder;
      item.contextValue = 'devvyAppFolder';
      return item;
    }
    const it = node.item;
    const tool = this.look(it.tool_id);
    const item = new vscode.TreeItem(it.name, vscode.TreeItemCollapsibleState.None);
    item.id = `appItem:${it.id}`;
    item.description = tool?.title ?? it.tool_id;
    item.tooltip = tool ? `${it.name}\nOpens in ${tool.title}` : `${it.name}\nSaved from ${it.tool_id}, which this version does not have`;
    item.iconPath = tool?.icon ?? new vscode.ThemeIcon(tool ? 'bookmark' : 'question');
    item.contextValue = 'devvyAppItem';
    item.command = { command: 'devvy.openAppCollectionItem', title: 'Open', arguments: [it.id] };
    return item;
  }
}
