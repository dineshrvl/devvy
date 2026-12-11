/** The Net Perf side bar: the actions, and the last speed tests (newest first). */
import * as vscode from 'vscode';
import { fmtMbps, type SpeedResult } from '../../studio/src/tools/network/_speed';

const HISTORY = 'netPerf.history';

type Node = { kind: 'action' | 'group' | 'result'; label: string; description?: string; icon: string; command?: vscode.Command; tooltip?: string };

export class NetPerfTree implements vscode.TreeDataProvider<Node> {
  private changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  constructor(private ctx: vscode.ExtensionContext) {}
  refresh() { this.changed.fire(undefined); }

  getTreeItem(n: Node): vscode.TreeItem {
    const item = new vscode.TreeItem(n.label, n.kind === 'group' ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None);
    item.iconPath = new vscode.ThemeIcon(n.icon);
    item.description = n.description;
    item.tooltip = n.tooltip;
    item.command = n.command;
    return item;
  }

  getChildren(n?: Node): Node[] {
    if (!n) {
      const actions: Node[] = [
        { kind: 'action', label: 'Run speed test', icon: 'dashboard', description: 'download, upload, latency', command: { command: 'netPerf.runSpeed', title: 'Run speed test' } },
        { kind: 'action', label: 'Time a URL…', icon: 'watch', description: 'DNS, TLS, TTFB, jitter', command: { command: 'netPerf.timeUrl', title: 'Time a URL' } },
        { kind: 'action', label: 'Open Net Perf', icon: 'pulse', command: { command: 'netPerf.open', title: 'Open' } },
      ];
      const has = this.ctx.globalState.get<SpeedResult[]>(HISTORY, []).length > 0;
      return has ? [...actions, { kind: 'group', label: 'Recent speed tests', icon: 'history' }] : actions;
    }
    if (n.kind !== 'group') return [];
    return this.ctx.globalState.get<SpeedResult[]>(HISTORY, []).slice(0, 10).map((r) => ({
      kind: 'result' as const,
      label: `↓ ${fmtMbps(r.downloadMbps)}${isFinite(r.uploadMbps) ? ` ↑ ${fmtMbps(r.uploadMbps)}` : ''} Mbit/s`,
      description: `${isFinite(r.idle.median) ? `${Math.round(r.idle.median)} ms · ` : ''}${new Date(r.at).toLocaleString()}`,
      tooltip: `${r.server}`,
      icon: 'graph-line',
      command: { command: 'netPerf.open', title: 'Open' },
    }));
  }
}
