/**
 * The Collections view in the Devvy sidebar: the API Client's saved requests and gRPC steps, by folder.
 * The list is the one the extension keeps in step with every Devvy tab (sync.ts), so it shows with no
 * tab open. Clicking a request opens it in its tool's tab (the API Client, or the gRPC Tester).
 */
import * as vscode from 'vscode';
import { describeRequest, groupCollection, type CollectionGroup, type SavedRequest, type SyncHub } from './sync';

export type CollectionNode =
  | { kind: 'folder'; group: CollectionGroup }
  | { kind: 'request'; request: SavedRequest; folder: string };

export class CollectionsTree implements vscode.TreeDataProvider<CollectionNode> {
  private readonly changed = new vscode.EventEmitter<CollectionNode | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(private readonly hub: SyncHub) {
    hub.onDidChange(() => this.changed.fire(undefined));
  }

  refresh() { this.changed.fire(undefined); }

  getChildren(node?: CollectionNode): CollectionNode[] {
    const groups = groupCollection(this.hub.collection);
    if (!node) {
      // No folders: the requests themselves, without a "No folder" row around them.
      if (groups.length === 1 && !groups[0].folder) return groups[0].requests.map((request) => ({ kind: 'request', request, folder: '' }));
      return groups.map((group): CollectionNode => ({ kind: 'folder', group }));
    }
    if (node.kind === 'folder') return node.group.requests.map((request) => ({ kind: 'request', request, folder: node.group.folder?.id ?? '' }));
    return [];
  }

  getTreeItem(node: CollectionNode): vscode.TreeItem {
    if (node.kind === 'folder') {
      const f = node.group.folder;
      const item = new vscode.TreeItem(f?.name ?? 'No folder', vscode.TreeItemCollapsibleState.Expanded);
      item.id = `folder:${f?.id ?? ''}`;
      item.description = String(node.group.requests.length);
      item.iconPath = vscode.ThemeIcon.Folder;
      item.contextValue = 'devvyCollectionFolder';
      return item;
    }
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
}
