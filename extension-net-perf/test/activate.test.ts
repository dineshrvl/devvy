/** Activation with a stand-in for the vscode module: every contributed command is registered, the status bar shows, the pages are safe, the side bar has its sections. */
import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const registered = new Map<string, (...a: unknown[]) => unknown>();
const status = { text: '', tooltip: '', command: '', name: '', show: vi.fn(), hide: vi.fn() };
const posted: unknown[] = [];
const htmls: string[] = [];
const state = new Map<string, unknown>();
const trees = new Map<string, any>();
const mode = { value: undefined as string | undefined };
const lenses: any[] = [];

vi.mock('vscode', () => {
  const mkPanel = () => {
    const panel: any = {
      webview: {
        set html(v: string) { htmls.push(v); }, get html() { return htmls[htmls.length - 1]; },
        cspSource: 'vscode-resource:', asWebviewUri: (u: { path: string }) => `vscode-resource:${u.path}`,
        onDidReceiveMessage: (fn: (m: unknown) => void) => { panel.receive = fn; },
        postMessage: async (m: unknown) => { posted.push(m); return true; },
      },
      onDidDispose: () => ({ dispose() {} }), onDidChangeViewState: () => ({ dispose() {} }), reveal: () => undefined, iconPath: undefined, visible: true,
    };
    panels.push(panel);
    return panel;
  };
  const panels: any[] = [];
  class Uri { constructor(public fsPath: string, public path = fsPath) {} static file(p: string) { return new Uri(p); } static joinPath(b: Uri, ...p: string[]) { return new Uri([b.fsPath, ...p].join('/'), p.join('/')); } }
  class EventEmitter { private l: ((x: unknown) => void)[] = []; event = (f: (x: unknown) => void) => { this.l.push(f); return { dispose() {} }; }; fire(x?: unknown) { for (const f of this.l) f(x); } }
  return {
    commands: { registerCommand: (id: string, fn: (...a: unknown[]) => unknown) => { registered.set(id, fn); return { dispose() {} }; }, executeCommand: vi.fn() },
    window: { createStatusBarItem: () => status, createOutputChannel: () => ({ appendLine: vi.fn(), dispose() {} }), registerWebviewPanelSerializer: () => ({ dispose() {} }), createWebviewPanel: mkPanel, showInformationMessage: vi.fn(async () => undefined), showWarningMessage: vi.fn(async () => undefined), activeTextEditor: undefined, registerTreeDataProvider: (id: string, p: unknown) => { trees.set(id, p); return { dispose() {} }; }, setStatusBarMessage: vi.fn() },
    languages: { registerCodeLensProvider: (_s: unknown, p: unknown) => { lenses.push(p); return { dispose() {} }; } },
    workspace: { getConfiguration: () => ({ get: (k: string) => (k === 'mode' ? mode.value : undefined), update: async () => undefined }), onDidChangeConfiguration: () => ({ dispose() {} }), onDidChangeWorkspaceFolders: () => ({ dispose() {} }), workspaceFolders: undefined },
    Uri, EventEmitter,
    StatusBarAlignment: { Left: 1, Right: 2 }, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 }, ProgressLocation: { Notification: 15 }, ConfigurationTarget: { Global: 1 },
    TreeItem: class { constructor(public label: string, public collapsibleState: number) {} }, ThemeIcon: class { constructor(public id: string) {} },
    CodeLens: class { constructor(public range: unknown, public command: unknown) {} }, Range: class { constructor(...a: number[]) { void a; } },
    ViewColumn: { Active: -1, Beside: -2 },
    env: { clipboard: { writeText: vi.fn() } },
    __panels: panels,
  };
});

const storage = mkdtempSync(join(tmpdir(), 'perf-act-'));

describe('activation', () => {
  it('registers every command the manifest contributes and shows the status bar item', async () => {
    const { activate } = await import('../src/extension');
    const ctx = {
      subscriptions: [] as unknown[], extensionUri: { fsPath: '/ext', path: '/ext' }, globalStorageUri: { fsPath: storage, path: storage },
      globalState: { get: (k: string, d: unknown) => state.get(k) ?? d, update: async (k: string, v: unknown) => { state.set(k, v); } },
      secrets: { get: async () => undefined, store: async () => undefined, delete: async () => undefined },
    };
    activate(ctx as never);
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
    const contributed = pkg.contributes.commands.map((c: { command: string }) => c.command).sort();
    expect([...registered.keys()].sort()).toEqual(contributed);
    // The extension id stays the same, so installs keep updating; the old commands still exist.
    expect(`${pkg.publisher}.${pkg.name}`).toBe('Devvy.devvy-net-perf');
    for (const c of ['netPerf.runSpeed', 'netPerf.timeUrl', 'netPerf.timeUrlAtCursor', 'netPerf.open']) expect(contributed).toContain(c);
    for (const c of pkg.contributes.commands) expect(c.category).toBe('Dmeter');
    for (const c of ['dmeter.openPlan', 'dmeter.openJmx', 'dmeter.runJmx', 'dmeter.stopRun', 'dmeter.nodes']) expect(contributed).toContain(c);
    // Zero idle cost: never activated at startup.
    expect(pkg.activationEvents).not.toContain('*');
    expect(pkg.activationEvents).not.toContain('onStartupFinished');
    expect(pkg.contributes.viewsContainers.activitybar[0].title).toBe('Dmeter');
    expect(pkg.displayName).toMatch(/^Dmeter: distributed load testing for APIs/);
    expect(status.show).toHaveBeenCalled();
    expect(status.text).toBe('$(dashboard) Speed test');
    expect(status.command).toBe('netPerf.runSpeed');
    for (const s of ['k6.path', 'runs.keep', 'schedule.enabled', 'speed.server', 'httpTiming.repeats']) expect(pkg.contributes.configuration.properties[`netPerf.${s}`]).toBeTruthy();
    expect(pkg.contributes.configuration.properties['netPerf.schedule.enabled'].default).toBe(false);
  });

  it('opens the network panel with a page that cannot reach the network and loads only its own script', async () => {
    await registered.get('netPerf.timeUrl')!('https://example.com');
    const html = htmls[htmls.length - 1];
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/connect-src/);
    expect(html).toMatch(/<script nonce="[^"]+" src="vscode-resource:dist\/webview.js"><\/script>/);
    for (const t of ['dns', 'tcp', 'tls', 'ws', 'grpc', 'throughput']) expect(html).toContain(`id="view-${t}"`);
    const vscode = await import('vscode') as any;
    vscode.__panels[0].receive({ type: 'ready' });
    await new Promise((r) => setTimeout(r, 0));
    expect(posted[0]).toMatchObject({ type: 'init', view: 'timing', urls: ['https://example.com'], autoRun: 'timing', server: 'Cloudflare (speed.cloudflare.com)', repeats: 10 });
  });

  it('opens the Perf Hub with the same security model', async () => {
    registered.get('netPerf.openHub')!();
    const html = htmls[htmls.length - 1];
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/connect-src|unsafe-eval/);
    expect(html).toMatch(/<script nonce="[^"]+" src="vscode-resource:dist\/hub.js"><\/script>/);
    const vscode = await import('vscode') as any;
    const hub = vscode.__panels[vscode.__panels.length - 1];
    posted.length = 0;
    hub.receive({ type: 'ready' });
    await new Promise((r) => setTimeout(r, 50));
    expect(posted.find((m: any) => m.type === 'state')).toMatchObject({ type: 'state', collections: [], runs: [], pinned: '2.4.0' });
    hub.receive({ type: 'builder:new', protocol: 'grpc' });
    await new Promise((r) => setTimeout(r, 50));
    const b: any = posted.find((m: any) => m.type === 'builder');
    expect(b.spec.steps[0].type).toBe('grpc');
    expect(b.script).toContain("import grpc from 'k6/net/grpc';");
  });

  it('fills the side bar with its sections, and offers CodeLens on k6 scripts only', async () => {
    const tree = trees.get('netPerf.home');
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
    expect(pkg.contributes.views.netPerf[0].id).toBe('netPerf.home');
    expect(pkg.contributes.viewsContainers.activitybar[0].title).toBe('Dmeter');
    // Simple mode (the default): run what is open, quick tests, a curl, runs; a way to Advanced.
    // Without k6 (as here), installing it comes first; the rest is the same either way.
    const simple = tree.getChildren().map((n: any) => n.command?.command).filter((c: string) => c && c !== 'netPerf.downloadK6');
    expect(simple).toEqual(['dmeter.runFile', 'dmeter.quickTest', 'dmeter.fromCurl', 'dmeter.openRuns', 'netPerf.runSpeed', 'dmeter.guide', 'dmeter.modeAdvanced']);
    expect(lenses[0].provideCodeLenses({ getText: () => "import http from 'k6/http';\nexport default function () {}" }).map((l: any) => l.command.command)).toEqual(['netPerf.runScript']);
    mode.value = 'advanced';
    const roots = tree.getChildren();
    expect(roots.map((r: any) => r.label)).toEqual(['Load & API tests', 'Suites & workflows', 'k6', 'Network speed', 'Test Plans (.jmx)']);
    expect(tree.getChildren(roots[4]).map((n: any) => n.command?.command)).toEqual(['dmeter.openPlan', 'dmeter.nodes']);
    expect(tree.getChildren(roots[1]).map((n: any) => n.command?.command).filter(Boolean)).toEqual(expect.arrayContaining(['dmeter.openRuns', 'dmeter.newSuite', 'dmeter.nodes']));
    roots.splice(1, 1);
    roots.pop();
    const load = tree.getChildren(roots[0]);
    expect(load.map((n: any) => n.command?.command).filter(Boolean)).toContain('netPerf.openHub');
    expect(load.map((n: any) => n.label)).toEqual(expect.arrayContaining(['New REST / HTTP test', 'New SOAP test', 'New gRPC test', 'Saved tests', 'Recent runs']));
    const net = tree.getChildren(roots[2]).map((n: any) => n.command?.command);
    expect(net).toEqual(expect.arrayContaining(['netPerf.runSpeed', 'netPerf.timeUrl', 'netPerf.openTool']));
    const k6 = tree.getChildren(roots[1]);
    expect(k6.length).toBeGreaterThan(0);
    const lens = lenses[0];
    expect(lens.provideCodeLenses({ getText: () => "import http from 'k6/http';\nexport default function () {}" }).map((l: any) => l.command.command)).toEqual(['netPerf.runScript', 'dmeter.runScriptOnNodes', 'netPerf.openInBuilder']);
    const suiteLens = lenses[1] as any;
    expect(suiteLens.provideCodeLenses({ getText: () => 'workflows:\n  checkout:\n    steps:\n      - name: login\n' }).map((l: any) => l.command.command)).toEqual(['dmeter.runSuite', 'dmeter.runSuiteWith', 'dmeter.openRuns']);
    expect(suiteLens.provideCodeLenses({ getText: () => 'name: ci\non: push\n' })).toHaveLength(0);
    mode.value = undefined;
    expect(lens.provideCodeLenses({ getText: () => "import x from 'react';" })).toHaveLength(0);
  });

  it('opens the Test Plan editor: no network for the page, typed messages, ticks reattach, deactivate is quick', async () => {
    posted.length = 0;
    await registered.get('dmeter.openPlan')!();
    const html = htmls[htmls.length - 1];
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/connect-src/);
    expect(html).toMatch(/<script nonce="[^"]+" src="vscode-resource:dist\/plan.js"><\/script>/);
    const vscode = await import('vscode') as any;
    const page = vscode.__panels[vscode.__panels.length - 1];
    await page.receive({ type: 'ready' });
    const init: any = posted.find((m: any) => m.type === 'init');
    expect(init.doc.plan.type).toBe('TestPlan');
    expect(init.nodes).toEqual([]);
    posted.length = 0;
    await page.receive({ type: 'plan:script', plan: init.doc.plan, seq: 3 });
    expect(posted.find((m: any) => m.type === 'script')).toMatchObject({ seq: 3 });
    // No node secrets in global state: a node saved from the page holds none.
    await page.receive({ type: 'nodes:save', node: { id: '', name: 'n', host: 'node1.example.com', port: 22, user: 'k6', auth: 'password', labels: [] } });
    const nodes: any = posted.find((m: any) => m.type === 'nodes');
    expect(nodes.nodes[0]).toMatchObject({ name: 'n', hasPassword: false });
    expect(JSON.stringify([...state.entries()])).not.toMatch(/password"\s*:\s*"/);
    const { deactivate } = await import('../src/extension');
    const t0 = Date.now();
    await deactivate();
    expect(Date.now() - t0).toBeLessThan(500);
  });
});
