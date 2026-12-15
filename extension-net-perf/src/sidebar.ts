/** The Dmeter side bar: load and API tests (collections, recent runs), network speed tools, and k6's status. */
import * as vscode from 'vscode';
import { fmtMbps, type SpeedResult } from '../../studio/src/tools/network/_speed';
import type { PerfService } from './perfService';

const HISTORY = 'netPerf.history';

export type Node = { kind: 'action' | 'group' | 'result' | 'test' | 'run'; id?: string; label: string; description?: string; icon: string; command?: vscode.Command; tooltip?: string; children?: () => Node[]; context?: string; collectionId?: string; testId?: string; suiteUri?: vscode.Uri };

/** Icon → theme colour: run green, quick yellow, curl and AI purple, runs and results blue, install and plans orange. */
const ICON_COLOURS: Record<string, string> = {
  play: 'charts.green', zap: 'charts.yellow', clippy: 'charts.purple', 'graph-line': 'charts.blue', dashboard: 'charts.orange', 'cloud-download': 'charts.orange',
  rocket: 'charts.blue', checklist: 'charts.green', tools: 'charts.purple', 'list-tree': 'charts.orange', pulse: 'charts.blue', globe: 'charts.blue',
  'symbol-structure': 'charts.purple', 'symbol-namespace': 'charts.orange', 'symbol-interface': 'charts.green', plug: 'charts.yellow', 'list-ordered': 'charts.blue',
  sparkle: 'charts.purple', 'server-environment': 'charts.yellow', 'new-file': 'charts.green', history: 'charts.blue', 'folder-library': 'charts.yellow', folder: 'charts.yellow',
  beaker: 'charts.green', pass: 'testing.iconPassed', error: 'testing.iconFailed', check: 'testing.iconPassed', book: 'charts.blue', 'settings-gear': 'charts.foreground',
};
const act = (label: string, icon: string, command: string, args: unknown[] = [], description?: string): Node => ({ kind: 'action', label, icon, description, command: { command, title: label, arguments: args } });

export class NetPerfTree implements vscode.TreeDataProvider<Node> {
  private changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  constructor(private ctx: vscode.ExtensionContext, private svc?: PerfService) {}
  refresh() { this.changed.fire(undefined); }
  /** Suite files in the workspace (found when the group is first shown; refreshed on save). */
  private suites: { uri: vscode.Uri; rel: string }[] | null = null;
  private scanning = false;
  rescanSuites() { this.suites = null; this.refresh(); }
  private watching?: vscode.Disposable;
  private async scanSuites() {
    if (this.scanning) return;
    this.scanning = true;
    try {
      // From the first look at the group on: a saved suite file updates the list (nothing before that).
      if (!this.watching && typeof vscode.workspace.onDidSaveTextDocument === 'function') {
        this.watching = vscode.workspace.onDidSaveTextDocument((d) => { if (/\.ya?ml$/i.test(d.fileName)) this.rescanSuites(); });
        this.ctx.subscriptions.push(this.watching);
      }
      if (typeof vscode.workspace.findFiles !== 'function') { this.suites = []; return; }
      const files = await vscode.workspace.findFiles('**/*.{yml,yaml}', '**/{node_modules,.git,dist,out,build,.venv,venv}/**', 400);
      const out: { uri: vscode.Uri; rel: string }[] = [];
      for (const uri of files) {
        try {
          const st = await vscode.workspace.fs.stat(uri);
          if (st.size > 512 * 1024) continue;
          const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
          if (/^(workflows|k6_tests|jmeter_tests|ui_tests|temporal)\s*:/m.test(text) || (/\.(suite|dmeter)\.ya?ml$|(^|[\\/])dmeter\.ya?ml$/i.test(uri.fsPath) && /^steps\s*:/m.test(text))) out.push({ uri, rel: vscode.workspace.asRelativePath(uri) });
        } catch { /* unreadable */ }
      }
      this.suites = out.sort((a, b) => a.rel.localeCompare(b.rel));
    } catch { this.suites = []; } finally { this.scanning = false; this.refresh(); }
  }
  private suiteNodes(): Node[] {
    if (this.suites === null) void this.scanSuites();
    const list = this.suites ?? [];
    return [
      act('Show runs', 'graph-line', 'dmeter.openRuns', [], 'live and past runs'),
      act('New suite…', 'new-file', 'dmeter.newSuite', [], 'workflows, steps, agents'),
      ...(vscode.workspace.getConfiguration?.('dmeter.ai')?.get<boolean>('enabled') ? [act('Write a suite with AI…', 'sparkle', 'dmeter.aiWriteSuite', [], 'describe it')] : []),
      ...list.map((x) => ({ kind: 'test' as const, id: `suite:${x.rel}`, label: x.rel.split('/').pop()!, description: x.rel.includes('/') ? x.rel.slice(0, x.rel.lastIndexOf('/')) : undefined, icon: 'checklist', tooltip: `${x.rel}: click to open, ▶ to run`, context: 'dmeter.suite', suiteUri: x.uri, command: { command: 'vscode.open', title: 'Open', arguments: [x.uri] } })),
      ...(this.suites === null ? [{ kind: 'action' as const, label: 'Looking for suites…', icon: 'loading~spin' }] : list.length ? [] : [{ kind: 'action' as const, label: 'No suite files in this workspace', icon: 'info', description: 'YAML with workflows: or k6_tests:' }]),
      act('Load nodes (SSH)…', 'server-environment', 'dmeter.nodes', [], 'agents for distributed runs'),
    ];
  }

  getTreeItem(n: Node): vscode.TreeItem {
    // Colour by kind of action (theme chart colours, so light and dark themes both work).
    const item = new vscode.TreeItem(n.label, n.kind === 'group' ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None);
    if (n.kind === 'group' && n.id && ['collections', 'runs', 'speedHistory'].includes(n.id)) item.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
    if (n.kind === 'group' && n.id?.startsWith('col:')) item.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
    const colour = ICON_COLOURS[n.icon.replace(/~spin$/, '')];
    item.iconPath = colour && typeof vscode.ThemeColor === 'function' ? new vscode.ThemeIcon(n.icon, new vscode.ThemeColor(colour)) : new vscode.ThemeIcon(n.icon);
    item.description = n.description;
    item.tooltip = n.tooltip;
    item.command = n.command;
    item.contextValue = n.context;
    item.id = n.id;
    return item;
  }

  getChildren(n?: Node): Node[] {
    if (!n) {
      if (vscode.workspace.getConfiguration?.('dmeter')?.get<string>('mode') !== 'advanced') return this.simpleRoot();
      return [
        { kind: 'group', id: 'load', label: 'Load & API tests', icon: 'rocket', children: () => this.loadNodes() },
        { kind: 'group', id: 'suites', label: 'Suites & workflows', icon: 'checklist', children: () => this.suiteNodes() },
        { kind: 'group', id: 'k6', label: 'k6', icon: 'tools', children: () => this.k6Nodes() },
        { kind: 'group', id: 'net', label: 'Network speed', icon: 'dashboard', children: () => this.netNodes() },
        { kind: 'group', id: 'plans', label: 'Test Plans (.jmx)', icon: 'list-tree', children: () => [
          act('Open the Test Plan editor', 'list-tree', 'dmeter.openPlan', [], 'tree, run, reports'),
          act('Load nodes (SSH)…', 'server-environment', 'dmeter.nodes', [], 'distributed runs'),
        ] },
      ];
    }
    return n.children?.() ?? [];
  }

  /** Simple mode: run what is open, a quick test, a URL, a curl; recent runs. Everything else is in Advanced. */
  private simpleRoot(): Node[] {
    // k6 runs the tests: if it is missing, installing it comes first (one click, no paths).
    if (this.svc && !this.svc.k6 && !this.svc.k6Looked) void this.svc.getK6();
    const install = this.svc && !this.svc.k6 && this.svc.k6Looked ? [act('Install k6 to run tests', 'cloud-download', 'netPerf.downloadK6', [], 'one time, about 30 MB')] : [];
    const out: Node[] = [
      ...install,
      act('Run this file', 'play', 'dmeter.runFile', [], 'k6 script, .jmx or suite'),
      act('Quick test…', 'zap', 'dmeter.quickTest', [], 'a URL, 5 users, 30 s'),
      act('Paste a curl…', 'clippy', 'dmeter.fromCurl', [], 'from DevTools or Postman'),
      act('Show runs', 'graph-line', 'dmeter.openRuns', [], 'results'),
      act('Internet speed test', 'dashboard', 'netPerf.runSpeed'),
      act('How to use Dmeter', 'book', 'dmeter.guide', [], 'a short guide'),
    ];
    const runs = this.svc?.runs.index() ?? [];
    if (runs.length) out.push({ kind: 'group', id: 'runs', label: 'Recent runs', icon: 'history', description: `${runs.length}`, children: () => runs.slice(0, 10).map((r) => ({
      kind: 'run' as const, id: `srun:${r.id}`, label: r.name, icon: r.status === 'passed' ? 'pass' : r.status === 'failed' || r.status === 'error' ? 'error' : 'circle-slash',
      description: `${isFinite(r.p95) ? `p95 ${Math.round(r.p95)} ms · ` : ''}${new Date(r.at).toLocaleString()}`, command: { command: 'netPerf.openHub', title: 'Open', arguments: [{ run: r.id }] },
    })) });
    out.push(act('More: suites, load nodes, Test Plans…', 'settings-gear', 'dmeter.modeAdvanced', [], 'Advanced mode'));
    return out;
  }

  private loadNodes(): Node[] {
    const out: Node[] = [
      act('How to use Dmeter', 'book', 'dmeter.guide', [], 'a short guide'),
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
    if (k) return [{ kind: 'action', label: `k6 ${k.version}`, description: k.source === 'downloaded' ? 'installed by Dmeter' : k.source === 'path' ? 'on the PATH' : 'your own copy', icon: 'check' }];
    return [act('Install k6', 'cloud-download', 'netPerf.downloadK6', [], 'one time, about 30 MB')];
  }
}
