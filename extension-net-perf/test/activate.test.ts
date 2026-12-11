/** Activation with a stand-in for the vscode module: every contributed command is registered, the status bar shows, the panel's page is safe. */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const registered = new Map<string, (...a: unknown[]) => unknown>();
const status = { text: '', tooltip: '', command: '', name: '', show: vi.fn(), hide: vi.fn() };
const posted: unknown[] = [];
let html = '';
const state = new Map<string, unknown>();
const trees = new Map<string, any>();

vi.mock('vscode', () => {
  const panel = {
    webview: {
      set html(v: string) { html = v; }, get html() { return html; },
      cspSource: 'vscode-resource:', asWebviewUri: (u: { path: string }) => `vscode-resource:${u.path}`,
      onDidReceiveMessage: (fn: (m: unknown) => void) => { (panel as any).receive = fn; },
      postMessage: async (m: unknown) => { posted.push(m); return true; },
    },
    onDidDispose: () => undefined, reveal: () => undefined, iconPath: undefined,
  };
  return {
    commands: { registerCommand: (id: string, fn: (...a: unknown[]) => unknown) => { registered.set(id, fn); return { dispose() {} }; }, executeCommand: vi.fn() },
    window: { createStatusBarItem: () => status, createWebviewPanel: () => panel, showInformationMessage: vi.fn(async () => undefined), activeTextEditor: undefined, registerTreeDataProvider: (id: string, p: unknown) => { trees.set(id, p); return { dispose() {} }; } },
    workspace: { getConfiguration: () => ({ get: () => undefined }), onDidChangeConfiguration: () => ({ dispose() {} }) },
    Uri: { joinPath: (_b: unknown, ...p: string[]) => ({ path: p.join('/') }), file: (p: string) => ({ path: p }) },
    StatusBarAlignment: { Right: 2 }, TreeItemCollapsibleState: { None: 0, Expanded: 2 },
    TreeItem: class { constructor(public label: string, public collapsibleState: number) {} }, ThemeIcon: class { constructor(public id: string) {} },
    EventEmitter: class { event = () => ({ dispose() {} }); fire() {} }, ViewColumn: { Active: -1 },
    env: { clipboard: { writeText: vi.fn() } },
    __panel: panel,
  };
});

describe('activation', () => {
  it('registers every command the manifest contributes and shows the status bar item', async () => {
    const { activate } = await import('../src/extension');
    const ctx = { subscriptions: [] as unknown[], extensionUri: { path: '/ext' }, globalState: { get: (k: string, d: unknown) => state.get(k) ?? d, update: async (k: string, v: unknown) => { state.set(k, v); } } };
    activate(ctx as never);
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
    const contributed = pkg.contributes.commands.map((c: { command: string }) => c.command).sort();
    expect([...registered.keys()].sort()).toEqual(contributed);
    expect(status.show).toHaveBeenCalled();
    expect(status.text).toBe('$(dashboard) Speed test');
    expect(status.command).toBe('netPerf.runSpeed');
  });

  it('opens the panel with a page that cannot reach the network and loads only its own script', async () => {
    await registered.get('netPerf.timeUrl')!('https://example.com');
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/connect-src/);
    expect(html).toMatch(/<script nonce="[^"]+" src="vscode-resource:dist\/webview.js"><\/script>/);
    const vscode = await import('vscode') as any;
    vscode.__panel.receive({ type: 'ready' });
    await new Promise((r) => setTimeout(r, 0));
    expect(posted[0]).toMatchObject({ type: 'init', view: 'timing', urls: ['https://example.com'], autoRun: 'timing', server: 'Cloudflare (speed.cloudflare.com)', repeats: 10 });
  });
  it('fills the side bar view with the actions', async () => {
    const tree = trees.get('netPerf.home');
    expect(tree).toBeTruthy();
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
    expect(pkg.contributes.views.netPerf[0].id).toBe('netPerf.home');
    const kids = tree.getChildren();
    expect(kids.map((k: any) => k.command?.command)).toEqual(['netPerf.runSpeed', 'netPerf.timeUrl', 'netPerf.open']);
    expect(tree.getTreeItem(kids[0]).label).toBe('Run speed test');
  });
});
