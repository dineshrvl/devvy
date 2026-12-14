/** The Dmeter side bar: load and API tests (collections, recent runs), network speed tools, and k6's status. */
import * as vscode from 'vscode';
import { fmtMbps, type SpeedResult } from '../../studio/src/tools/network/_speed';
import type { PerfService } from './perfService';

const HISTORY = 'netPerf.history';

export type Node = { kind: 'action' | 'group' | 'result' | 'test' | 'run'; id?: string; label: string; description?: string; icon: string; command?: vscode.Command; tooltip?: string; children?: () => Node[]; context?: string; collectionId?: string; testId?: string };

const act = (label: string, icon: string, command: string, args: unknown[] = [], description?: string): Node => ({ kind: 'action', label, icon, description, command: { command, title: label, arguments: args } });

export class NetPerfTree implements vscode.TreeDataProvider<Node> {
  private changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  constructor(private ctx: vscode.ExtensionContext, private svc?: PerfService) {}
  refresh() { this.changed.fire(undefined); }

  getTreeItem(n: Node): vscode.TreeItem {
    const item = new vscode.TreeItem(n.label, n.kind === 'group' ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None);
    if (n.kind === 'group' && n.id && ['collections', 'runs', 'speedHistory'].includes(n.id)) item.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
    if (n.kind === 'group' && n.id?.startsWith('col:')) item.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
    item.iconPath = new vscode.ThemeIcon(n.icon);
    item.description = n.description;
    item.tooltip = n.tooltip;
    item.command = n.command;
    item.contextValue = n.context;
    item.id = n.id;
    return item;
  }

  getChildren(n?: Node): Node[] {
    if (!n) {
      return [
        { kind: 'group', id: 'plans', label: 'Test Plans (JMeter-style)', icon: 'list-tree', children: () => [
          act('Open the Test Plan editor', 'list-tree', 'dmeter.openPlan', [], 'tree, run, reports'),
          act('Load nodes (SSH)…', 'server-environment', 'dmeter.nodes', [], 'distributed runs'),
        ] },
        { kind: 'group', id: 'load', label: 'Load & API tests', icon: 'rocket', children: () => this.loadNodes() },
        { kind: 'group', id: 'net', label: 'Network speed', icon: 'dashboard', children: () => this.netNodes() },
        { kind: 'group', id: 'k6', label: 'k6', icon: 'tools', children: () => this.k6Nodes() },
      ];
    }
    return n.children?.() ?? [];
  }

  private loadNodes(): Node[] {
    const out: Node[] = [
      act('Open the Hub', 'pulse', 'netPerf.openHub', [], 'dashboard, runs, reports'),
      act('New REST / HTTP test', 'globe', 'netPerf.newTest', ['http']),
      act('New GraphQL test', 'symbol-structure', 'netPerf.newTest', ['graphql']),
      act('New SOAP test', 'symbol-namespace', 'netPerf.newTest', ['soap']),
      act('New gRPC test', 'symbol-interface', 'netPerf.newTest', ['grpc']),
      act('New WebSocket test', 'plug', 'netPerf.newTest', ['ws']),
      act('New multi-step scenario', 'list-ordered', 'netPerf.newTest', ['scenario']),
      act('Import…', 'cloud-download', 'netPerf.importTest', [], 'curl, OpenAPI, Postman, HAR, k6'),
    ];
    if (!this.svc) return out;
    let cols: ReturnType<ReturnType<PerfService['collections']>['list']> = [];
    try { cols = this.svc.collections().list(); } catch { /* no storage yet */ }
    out.push({ kind: 'group', id: 'collections', label: 'Saved tests', icon: 'folder-library', description: `${cols.reduce((a, c) => a + c.tests.length, 0)} in ${cols.length} collection(s)`, children: () => cols.map((c) => ({
      kind: 'group' as const, id: `col:${c.id}`, label: c.name, icon: 'folder', description: `${c.tests.length} tests`, context: 'netPerf.collection', collectionId: c.id,
      children: () => c.tests.map((t) => ({ kind: 'test' as const, id: `test:${c.id}:${t.id}`, label: t.name, description: t.folder || undefined, icon: 'beaker', tooltip: t.file, context: 'netPerf.test', collectionId: c.id, testId: t.id, command: { command: 'netPerf.openTest', title: 'Open', arguments: [c.id, t.id] } })),
    })) });
    const runs = this.svc.runs.index();
    out.push({ kind: 'group', id: 'runs', label: 'Recent runs', icon: 'history', description: runs.length ? `${runs.length}` : undefined, children: () => runs.slice(0, 15).map((r) => ({
      kind: 'run' as const, id: `run:${r.id}`, label: r.name, icon: r.status === 'passed' ? 'pass' : r.status === 'failed' || r.status === 'error' ? 'error' : 'circle-slash',
      description: `${isFinite(r.p95) ? `p95 ${Math.round(r.p95)} ms · ` : ''}${new Date(r.at).toLocaleString()}`, tooltip: `${r.status}${r.scenario ? ` · ${r.scenario}` : ''}`,
      command: { command: 'netPerf.openHub', title: 'Open', arguments: [{ run: r.id }] },
    })) });
    return out;
  }

  private netNodes(): Node[] {
    const list: Node[] = [
      act('Run speed test', 'dashboard', 'netPerf.runSpeed', [], 'download, upload, latency'),
      act('Time a URL…', 'watch', 'netPerf.timeUrl', [], 'DNS, TLS, TTFB, jitter'),
      act('DNS lookup timing', 'symbol-key', 'netPerf.openTool', ['dns']),
      act('TCP connect latency', 'plug', 'netPerf.openTool', ['tcp']),
      act('TLS handshake & certificate', 'lock', 'netPerf.openTool', ['tls']),
      act('WebSocket round trip', 'arrow-swap', 'netPerf.openTool', ['ws']),
      act('gRPC unary latency', 'symbol-interface', 'netPerf.openTool', ['grpc']),
      act('Throughput of a URL', 'cloud-download', 'netPerf.openTool', ['throughput'], 'compare several'),
    ];
    const hist = this.ctx.globalState.get<SpeedResult[]>(HISTORY, []);
    if (hist.length) list.push({ kind: 'group', id: 'speedHistory', label: 'Recent speed tests', icon: 'history', children: () => hist.slice(0, 10).map((r) => ({
      kind: 'result' as const, label: `↓ ${fmtMbps(r.downloadMbps)}${isFinite(r.uploadMbps) ? ` ↑ ${fmtMbps(r.uploadMbps)}` : ''} Mbit/s`,
      description: `${isFinite(r.idle.median) ? `${Math.round(r.idle.median)} ms · ` : ''}${new Date(r.at).toLocaleString()}`, tooltip: `${r.server}`, icon: 'graph-line',
      command: { command: 'netPerf.open', title: 'Open' },
    })) });
    return list;
  }

  private k6Nodes(): Node[] {
    const k = this.svc?.k6;
    if (k) return [{ kind: 'action', label: `k6 ${k.version}`, description: k.source === 'downloaded' ? 'downloaded' : k.source === 'path' ? 'on the PATH' : 'netPerf.k6.path', icon: 'check', command: { command: 'workbench.action.openSettings', title: 'Settings', arguments: ['netPerf.k6'] } }];
    return [act('Download k6', 'cloud-download', 'netPerf.downloadK6', [], 'needed for load tests'), act('Set the k6 path…', 'gear', 'workbench.action.openSettings', ['netPerf.k6.path'])];
  }
}
