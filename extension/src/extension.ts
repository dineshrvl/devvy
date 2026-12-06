import * as vscode from 'vscode';
import * as path from 'node:path';
import { BackendStatus, PRICING_URL, SITE_URL } from './backend';
import { EngineManager, setEngineManager } from './engine';
import { loadCore, setCoreRoot } from './core';
import { editorFor, registerEditors, openEditors, EDITORS } from './editors';
import { StudioPanel } from './panel';
import { openSelectionInStudio, runLast, runOnSelection } from './selection';
import { ToolsTree } from './tree';
import { settings } from './settings';

export function activate(context: vscode.ExtensionContext) {
  setCoreRoot(context.extensionPath);
  const engine = new EngineManager(context.globalStorageUri.fsPath);
  setEngineManager(engine);
  activeEngine = engine;
  context.subscriptions.push(engine);
  void engine.whenDiscovered();
  const backend = new BackendStatus(engine);
  context.subscriptions.push(backend);
  // The app in the panel reads its backend once, at load: when the engine comes up (or moves to
  // another port after a restart) reload the panel, whose state survives a reload. Document
  // editors are left alone, since reloading would drop unsaved edits; they use the engine from
  // the next time they are opened.
  context.subscriptions.push(engine.onDidChange((conn) => {
    const host = StudioPanel.current?.host;
    if (conn && host?.stale(conn)) host.reload();
    void backend.check();
  }));

  registerEditors(context);
  context.subscriptions.push(vscode.window.registerWebviewPanelSerializer(StudioPanel.viewType, {
    async deserializeWebviewPanel(panel) { await engine.whenDiscovered(); StudioPanel.revive(panel, context); },
  }));
  context.subscriptions.push(vscode.window.createTreeView('devvy.tools', { treeDataProvider: new ToolsTree(), showCollapseAll: true }));

  const cmd = (id: string, fn: (...args: any[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  cmd('devvy.openStudio', () => { StudioPanel.show(context); });

  cmd('devvy.openTool', async (slug?: string) => {
    if (typeof slug !== 'string') {
      const entries = loadCore().entries();
      const picked = await vscode.window.showQuickPick(
        entries.map((e) => ({ label: e.name, description: e.name === e.toolName ? e.category : `${e.toolName} · ${e.category}`, detail: e.description, slug: e.slug })),
        { placeHolder: `Open one of ${entries.length} Devvy tools`, matchOnDescription: true, matchOnDetail: true });
      slug = picked?.slug;
    }
    if (slug) StudioPanel.open(context, { slug });
  });

  cmd('devvy.runOnSelection', (arg?: unknown) => runOnSelection(context, typeof arg === 'string' ? arg : treeSlug(arg)));
  cmd('devvy.runLast', () => runLast(context));
  cmd('devvy.openSelectionInStudio', () => openSelectionInStudio(context));
  cmd('devvy.backendStatus', () => backend.explain());
  cmd('devvy.engine.setup', async () => (await engine.discover()) ?? engine.setup());
  cmd('devvy.engine.restart', () => engine.restart());
  cmd('devvy.engine.status', () => engine.status());
  cmd('devvy.getPro', () => vscode.env.openExternal(vscode.Uri.parse(PRICING_URL)));
  cmd('devvy.requestTool', async () => {
    const tool = await vscode.window.showInputBox({ title: 'Request a tool', prompt: 'Which tool do you need? The request opens on thedevvy.com to send.', placeHolder: 'For example: CSV to Parquet' });
    if (!tool?.trim()) return;
    const q = new URLSearchParams({ tool: tool.trim().slice(0, 120), plan: backend.plan });
    void vscode.env.openExternal(vscode.Uri.parse(`${SITE_URL}/?${q.toString()}#request`));
  });

  cmd('devvy.diagnostics', async () => {
    const host = StudioPanel.show(context, { background: true }).host;
    await host.whenReady();
    const r = await host.selfTest();
    const up = await backend.check();
    const lines = [...Object.entries(r).map(([k, v]) => `${k}: ${v}`), `backend (${engine.current?.url ?? settings().backendUrl}${engine.current ? `, ${engine.current.source}` : ''}): ${up ? 'running' : 'not running'}`, `VS Code ${vscode.version}`];
    const doc = await vscode.workspace.openTextDocument({ content: `Devvy diagnostics\n\n${lines.join('\n')}\n`, language: 'plaintext' });
    await vscode.window.showTextDocument(doc, { preview: true });
    return r;
  });

  cmd('devvy.openWithDevvy', async (uri?: vscode.Uri) => {
    uri ??= vscode.window.activeTextEditor?.document.uri;
    if (!uri) return;
    const kind = editorFor(uri.path);
    if (!kind) { void vscode.window.showInformationMessage(`Devvy has no viewer for ${path.extname(uri.path) || 'this file'}.`); return; }
    await vscode.commands.executeCommand('vscode.openWith', uri, kind.viewType);
  });

  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration('devvy.backendUrl') || e.affectsConfiguration('devvy.checkBackend')) backend.start();
  }));

  void vscode.commands.executeCommand('setContext', 'devvy.hasLastTool', !!context.globalState.get('devvy.lastTool'));
  // The extension's API: used by its integration tests (test/vscode), not a public contract.
  return {
    editors: EDITORS.map((e) => e.viewType),
    core: () => loadCore(),
    panel: () => StudioPanel.current?.host,
    editor: (uri: vscode.Uri) => openEditors.get(uri.toString()),
    engine: () => engine,
  };
}

/** A tree row passed as the argument of an inline action. */
function treeSlug(arg: unknown): string | undefined {
  const e = (arg as { entry?: { slug?: string } } | undefined)?.entry;
  return typeof e?.slug === 'string' ? e.slug : undefined;
}

let activeEngine: EngineManager | undefined;

/** Stop the engine this window started (a shared one is left running). Disposables do the rest. */
export function deactivate() { activeEngine?.dispose(); activeEngine = undefined; }
