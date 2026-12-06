/** The Tools view in the Devvy sidebar: every tool by category; clicking one opens it in the Studio panel. */
import * as vscode from 'vscode';
import { loadCore, type EntryInfo } from './core';

const CATEGORY_NAMES: Record<string, string> = {
  developer: 'Developer', data: 'Data', text: 'Text', api: 'API', devops: 'DevOps', office: 'Sheets & Office',
  security: 'Security', images: 'Images', pdf: 'PDF', media: 'Audio & Video', files: 'Files', design: 'Design',
  utilities: 'Utilities', business: 'Business', social: 'Social', workflows: 'Workflows', 'my-tools': 'My Tools',
};

type Node = { kind: 'category'; id: string; count: number } | { kind: 'tool'; entry: EntryInfo; text: boolean };

export class ToolsTree implements vscode.TreeDataProvider<Node> {
  private tools: EntryInfo[] | undefined;
  private textSlugs = new Set<string>();

  private load() {
    if (this.tools) return this.tools;
    const core = loadCore();
    this.textSlugs = new Set(core.textModes().map((m) => m.id));
    // One row per screen: entries whose slug is the tool's own id.
    this.tools = core.entries().filter((e) => e.slug === e.tool);
    return this.tools;
  }

  getChildren(node?: Node): Node[] {
    const tools = this.load();
    if (!node) {
      const counts = new Map<string, number>();
      for (const t of tools) counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
      return Object.keys(CATEGORY_NAMES).filter((c) => counts.has(c)).map((id) => ({ kind: 'category', id, count: counts.get(id)! }));
    }
    if (node.kind === 'category') {
      return tools.filter((t) => t.category === node.id).sort((a, b) => a.name.localeCompare(b.name))
        .map((entry) => ({ kind: 'tool', entry, text: this.textSlugs.has(entry.slug) }));
    }
    return [];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === 'category') {
      const item = new vscode.TreeItem(CATEGORY_NAMES[node.id] ?? node.id, vscode.TreeItemCollapsibleState.Collapsed);
      item.description = String(node.count);
      item.contextValue = 'devvy.category';
      return item;
    }
    const item = new vscode.TreeItem(node.entry.name, vscode.TreeItemCollapsibleState.None);
    item.tooltip = node.entry.description;
    item.contextValue = node.text ? 'devvy.textTool' : 'devvy.tool';
    item.command = { command: 'devvy.openTool', title: 'Open', arguments: [node.entry.slug] };
    return item;
  }
}
