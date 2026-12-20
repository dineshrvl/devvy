/**
 * One webview running the Devvy app: serves the page, answers the app's file requests and runs
 * tools in it. Used by the Studio panel, every tool tab and every custom editor.
 *
 * Files: the app can only write to files the extension handed it (opened in the editor, or chosen
 * by the user in an open or save dialog). Each gets an opaque id; a write to any other id fails.
 */
import { userStore } from './userStore';
import { myTools } from './myTools';
import * as vscode from 'vscode';
import * as path from 'node:path';
import { buildPage, makeNonce } from './html';
import { previewHost, previewHostList } from './previewHosts';
import { isFromApp, type FileTypeFilter, type FromApp, type HostConfig, type HostFile, type OpenMsg, type PlainOutput, type ToApp } from './protocol';
import { engine } from './engine';
import { editorInfo, openExternalUrl } from './report';
import { openShareUrl } from './share';
import { settings } from './settings';
import { SETTINGS_SECTIONS } from './browse';
import { readRule, type ToolAccessRule } from './access';
import { handleSecrets } from './secretVars';
import { handleRestFolder } from './restFolder';
import type { SyncHub } from './sync';
import type { AppCollections } from './appCollections';
import type { TabData } from './protocol';
import type { FullScreenMode } from './fullScreen';
import { SUPPORT_EMAIL } from './forms';

/** A mailto: link to the support address of this line, and to nobody else. */
export const isSupportMailto = (url: string): boolean =>
  !!SUPPORT_EMAIL && url.toLowerCase().startsWith(`mailto:${SUPPORT_EMAIL.toLowerCase()}`) && /^(\?|$)/.test(url.slice(`mailto:${SUPPORT_EMAIL}`.length));

export interface RunReply { output?: PlainOutput; ms?: number; idle?: string }

let indexHtmlCache: string | undefined;
/** Every open Devvy view, to pass changes to the state they share from one to the others. */
const liveHosts = new Set<AppHost>();
/** How many Devvy views are open (idleStop.ts stops our engine when none has been for a while). */
export const openViews = (): number => liveHosts.size;

export class AppHost implements vscode.Disposable {
  /** Told when the app sends the active role's tool access rule (extension.ts keeps it, access.ts). */
  static onToolAccess: ((rule: ToolAccessRule) => void) | undefined;
  /** Favourites and the API Client's collection, shared with the sidebar (sync.ts; set by extension.ts). */
  static sync: SyncHub | undefined;
  /** The app's Collections, kept by the extension (appCollections.ts; set by extension.ts). */
  static appCollections: AppCollections | undefined;
  /** The app's saved state as AI tools change it (aiRecords.ts): told of each view's changes. */
  static appState: { noteShared(name: string, value: string): void } | undefined;
  /** The full screen mode Devvy is in (tabCommands.ts), told to each page when it starts. */
  static fullScreen: FullScreenMode = 'off';
  /** A page measured whether the window fills the screen (tabCommands.ts follows VS Code's full screen with it). */
  static onWindowState: ((fullScreen: boolean) => void) | undefined;
  /** The page's My team and My industry (myTeam.ts): answered with the values the page should keep. */
  static onMyTeam: ((params: Record<string, unknown>) => Promise<unknown>) | undefined;
  /** Opt-in anonymous usage counts (usage.ts): tool uses from the page, and its Settings switch. */
  static usage: { handle(params: Record<string, unknown>): Promise<unknown> } | undefined;

  /**
   * Reload every open Devvy view but document editors (which would lose unsaved edits), so each takes
   * the saved data again (after Import, backup.ts). Returns how many were reloaded.
   */
  static reloadAll(): number {
    let n = 0;
    for (const h of liveHosts) if (h.view !== 'document') { h.reload(); n++; }
    return n;
  }

  /** Send a message to every open Devvy view but `except`. */
  static broadcast(msg: ToApp, except?: unknown) {
    for (const h of liveHosts) if (h !== except) h.send(msg);
  }

  private ready = false;
  private queue: ToApp[] = [];
  private readonly files = new Map<string, vscode.Uri>();
  private readonly runs = new Map<string, { resolve: (r: RunReply) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private readonly disposables: vscode.Disposable[] = [];
  private seq = 0;
  private disposed = false;
  /** Timers of requests to the page that are waiting for its answer (cleared on dispose). */
  private readonly timers = new Set<NodeJS.Timeout>();
  private later(fn: () => void, ms: number): NodeJS.Timeout {
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
    return t;
  }
  private cancel(t: NodeJS.Timeout) { clearTimeout(t); this.timers.delete(t); }
  private readyWaiters: (() => void)[] = [];
  private readonly probes = new Map<string, (text: string) => void>();
  /** Errors the app reported with its last probe answer. */
  lastErrors: string[] = [];
  /** Files the app wrote, newest last (for tests and the output log). */
  readonly writes: string[] = [];
  /** The backend the page was built with: the app reads it once, at load. */
  private pageBackend: { url: string; key?: string } = { url: '' };
  private reloadWhenIdle = false;
  private readonly appRoot: vscode.Uri;

  constructor(
    private readonly context: vscode.ExtensionContext,
    readonly webview: vscode.Webview,
    private readonly view: HostConfig['view'],
    /** Where save dialogs start: the document's folder for an editor, the workspace for the panel. */
    private readonly saveFolder: () => vscode.Uri | undefined,
    /** For a tool tab: the slug it opens, or a page ('@settings', '@variables'). */
    private readonly tool?: string,
    /** More for the page's config, read each time the page is built (a tool tab's instance, name, seed). */
    private readonly extra?: () => Partial<HostConfig>,
  ) {
    const appRoot = this.appRoot = vscode.Uri.joinPath(context.extensionUri, 'media', 'app');
    webview.options = { enableScripts: true, localResourceRoots: [appRoot] };
    webview.html = this.page(appRoot);
    this.disposables.push(webview.onDidReceiveMessage((m) => this.receive(m)));
    liveHosts.add(this);
  }

  private page(appRoot: vscode.Uri): string {
    indexHtmlCache ??= require('node:fs').readFileSync(path.join(appRoot.fsPath, 'index.html'), 'utf8') as string;
    const s = settings();
    // The engine in use (its address and key), else the configured address (never an old engine there).
    const conn = engine().current;
    this.pageBackend = { url: engine().pageBackendUrl(), key: conn?.key };
    return buildPage({
      indexHtml: indexHtmlCache,
      appUri: this.webview.asWebviewUri(appRoot).toString().replace(/\/$/, ''),
      cspSource: this.webview.cspSource,
      nonce: makeNonce(),
      config: { kind: 'vscode', view: this.view, ...(this.tool ? { tool: this.tool } : {}), backendUrl: this.pageBackend.url, engineKey: this.pageBackend.key, theme: s.theme, previewHosts: s.previewHosts, editor: editorInfo(), ...(this.extra?.() ?? {}) },
      // The full app and tool tabs keep their state across reloads and restarts; a document editor reopens its file.
      persist: this.view !== 'document',
    });
  }

  /** Whether the page was built for another backend than `conn`. */
  stale(conn: { url: string; key?: string }): boolean {
    return conn.url !== this.pageBackend.url || conn.key !== this.pageBackend.key;
  }

  /**
   * Reload the page so the app picks up a new backend (the engine started after the view opened,
   * or restarted on another port): the app reads its backend address once, at load. Waits for
   * tools running in it to finish. Only for the panel and tool tabs, whose state survives a reload.
   */
  reload() {
    if (this.runs.size) { this.reloadWhenIdle = true; return; }
    this.reloadWhenIdle = false;
    this.ready = false;
    this.webview.html = this.page(this.appRoot);
  }

  /** Resolves once the app has started and can take messages. */
  whenReady(): Promise<void> {
    return this.ready || this.disposed ? Promise.resolve() : new Promise((r) => this.readyWaiters.push(r));
  }

  send(msg: ToApp) {
    if (!this.ready) { this.queue.push(msg); return; }
    void this.webview.postMessage(msg);
  }

  /** Register a file the app may write back to, and get its id. */
  grant(uri: vscode.Uri): string {
    for (const [id, u] of this.files) if (u.toString() === uri.toString()) return id;
    const id = `f${++this.seq}-${Math.random().toString(36).slice(2, 8)}`;
    this.files.set(id, uri);
    return id;
  }

  async fileFor(uri: vscode.Uri, writable: boolean): Promise<HostFile> {
    // readFile can return a Node Buffer: a view into a larger shared pool. postMessage sends the
    // whole underlying ArrayBuffer, so the app would get the wrong bytes. Copy into a buffer of its own.
    const bytes = ownBuffer(await vscode.workspace.fs.readFile(uri));
    const canWrite = writable && vscode.workspace.fs.isWritableFileSystem(uri.scheme) !== false;
    return { id: this.grant(uri), name: path.basename(uri.path), bytes, writable: canWrite };
  }

  open(msg: Omit<OpenMsg, 'type'>) { this.send({ type: 'open', ...msg }); }

  /** Run a text tool in the app (for tools that need a browser). */
  run(slug: string, text: string, timeoutMs = 60_000): Promise<RunReply> {
    const id = `run${++this.seq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.runs.delete(id); reject(new Error('The tool did not answer in time.')); }, timeoutMs);
      this.runs.set(id, { resolve, reject, timer });
      this.send({ type: 'run', id, slug, text });
    });
  }

  /** The app's visible text, optionally after pressing a key in it. */
  probe(key?: { key: string; ctrl?: boolean; meta?: boolean; shift?: boolean }, timeoutMs = 10_000): Promise<string> {
    const id = `probe${++this.seq}`;
    return new Promise((resolve, reject) => {
      const timer = this.later(() => { this.probes.delete(id); reject(new Error('The app did not answer.')); }, timeoutMs);
      this.probes.set(id, (t) => { this.cancel(timer); resolve(t); });
      this.send({ type: 'probe', id, ...key });
    });
  }

  private readonly selfTests = new Map<string, (r: Record<string, string>) => void>();
  private readonly snapshots = new Map<string, (seed: unknown) => void>();

  /** The page's tab as a starting point for a copy (Duplicate Tab); null when it has none to give. */
  snapshot(timeoutMs = 5000): Promise<unknown> {
    const id = `snap${++this.seq}`;
    return new Promise((resolve) => {
      const timer = this.later(() => { this.snapshots.delete(id); resolve(null); }, timeoutMs);
      this.snapshots.set(id, (seed) => { this.cancel(timer); resolve(seed); });
      this.send({ type: 'snapshot', id });
    });
  }

  private readonly tabDatas = new Map<string, (data: TabData | null) => void>();

  /** What the page's tab would save to a collection; null when the page did not answer. */
  tabData(timeoutMs = 5000): Promise<TabData | null> {
    const id = `tab${++this.seq}`;
    return new Promise((resolve) => {
      const timer = this.later(() => { this.tabDatas.delete(id); resolve(null); }, timeoutMs);
      this.tabDatas.set(id, (data) => { this.cancel(timer); resolve(data); });
      this.send({ type: 'tabData', id });
    });
  }

  /** Ask the app to check workers, file loading and WebAssembly in this webview. */
  selfTest(): Promise<Record<string, string>> {
    const id = `self${++this.seq}`;
    return new Promise((resolve, reject) => {
      const timer = this.later(() => { this.selfTests.delete(id); reject(new Error('The app did not answer.')); }, 30_000);
      this.selfTests.set(id, (r) => { this.cancel(timer); resolve(r); });
      if (this.disposed) { this.cancel(timer); this.selfTests.delete(id); reject(new Error('The Devvy view was closed.')); }
      this.send({ type: 'selfTest', id });
    });
  }

  private receive(m: unknown) {
    if (!isFromApp(m)) return;
    const msg = m as FromApp;
    if (msg.type === 'ready') {
      this.ready = true;
      const q = this.queue; this.queue = [];
      if (AppHost.fullScreen !== 'off') q.unshift({ type: 'fullscreen', mode: AppHost.fullScreen });
      q.forEach((x) => void this.webview.postMessage(x));
      this.readyWaiters.splice(0).forEach((r) => r());
      return;
    }
    if (msg.type === 'windowState') { AppHost.onWindowState?.(msg.fullScreen); return; }
    if (msg.type === 'shared') {
      // Variables, favourites, theme…: each view keeps its own copy, so pass the change on.
      for (const h of liveHosts) if (h !== this) h.send({ type: 'shared', name: msg.name, value: msg.value });
      // My Tools among them: the sidebar names and opens saved items of the user's own tools (myTools.ts).
      myTools()?.noteShared(msg.name, msg.value);
      AppHost.appState?.noteShared(msg.name, msg.value);
      return;
    }
    if (msg.type === 'snapshotResult') {
      const p = this.snapshots.get(msg.id);
      this.snapshots.delete(msg.id);
      p?.(msg.seed);
      return;
    }
    if (msg.type === 'tabDataResult') {
      const p = this.tabDatas.get(msg.id);
      this.tabDatas.delete(msg.id);
      p?.(msg.data && typeof msg.data === 'object' ? msg.data : null);
      return;
    }
    if (msg.type === 'selfTestResult') {
      const p = this.selfTests.get(msg.id);
      this.selfTests.delete(msg.id);
      p?.(msg.result);
      return;
    }
    if (msg.type === 'probeResult') {
      const p = this.probes.get(msg.id);
      this.probes.delete(msg.id);
      this.lastErrors = msg.errors ?? [];
      p?.(msg.text);
      return;
    }
    if (msg.type === 'runResult') {
      const p = this.runs.get(msg.id);
      if (!p) return;
      this.runs.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.result ?? {}); else p.reject(new Error(msg.error || 'The tool failed.'));
      if (this.reloadWhenIdle && !this.runs.size) setTimeout(() => this.reload(), 0);
      return;
    }
    if (msg.type === 'request') {
      this.handle(msg.method, msg.params ?? {}).then(
        (result) => this.reply(msg.id, true, result),
        (e: unknown) => this.reply(msg.id, false, undefined, (e as Error)?.message || String(e)),
      );
    }
  }

  private reply(id: string, ok: boolean, result?: unknown, error?: string) {
    void this.webview.postMessage({ type: 'reply', id, ok, result, error } satisfies ToApp);
  }

  private async handle(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'openDialog': {
        const types = (params.types as FileTypeFilter[] | undefined) ?? [];
        const picked = await vscode.window.showOpenDialog({ canSelectMany: false, defaultUri: this.saveFolder(), filters: filters(types) });
        if (!picked?.[0]) return null;
        return this.fileFor(picked[0], true);
      }
      case 'openFiles': {
        // Bulk (studio/src/workbench/bulk): many files, or every file in a folder (not its sub-folders' hidden files).
        const folder = params.folder === true;
        const picked = await vscode.window.showOpenDialog({ canSelectMany: !folder, canSelectFiles: !folder, canSelectFolders: folder, defaultUri: this.saveFolder(),
          openLabel: folder ? 'Use this folder' : 'Add files' });
        if (!picked?.length) return null;
        const uris = folder ? await filesIn(picked[0], MAX_BULK_FILES) : picked.slice(0, MAX_BULK_FILES);
        const out: HostFile[] = [];
        for (const uri of uris) {
          const f = await this.fileFor(uri, false);
          // The path inside the folder, for {folder} in Bulk's file names.
          if (folder) (f as HostFile & { path?: string }).path = path.relative(picked[0].path, uri.path);
          out.push(f);
        }
        return out;
      }
      case 'write': {
        const uri = this.files.get(String(params.id));
        if (!uri) throw new Error('This file was not opened through the editor, so it cannot be written. Use Save As.');
        await vscode.workspace.fs.writeFile(uri, toBytes(params.bytes));
        this.writes.push(uri.toString());
        return { ok: true };
      }
      case 'saveAs': {
        const name = sanitiseName(String(params.suggestedName || 'untitled'));
        const folder = this.saveFolder();
        const target = await vscode.window.showSaveDialog({
          defaultUri: folder ? vscode.Uri.joinPath(folder, name) : undefined,
          filters: filters((params.types as FileTypeFilter[] | undefined) ?? []),
          saveLabel: 'Save',
        });
        if (!target) return null;
        await vscode.workspace.fs.writeFile(target, toBytes(params.bytes));
        void vscode.window.showInformationMessage(`Saved ${path.basename(target.path)}`, 'Open').then((a) => {
          if (a === 'Open') void vscode.commands.executeCommand('vscode.open', target);
        });
        return { id: this.grant(target), name: path.basename(target.path) };
      }
      case 'ensureEngine': {
        // A tool in the page could not reach the engine: set it up or start it. When it comes up,
        // the panel reloads with the new address (extension.ts), so only the outcome is returned.
        const conn = await engine().ensure({ interactive: true });
        return { ok: !!conn, url: conn?.url };
      }
      case 'engine': {
        // Settings → Engine (studio/src/shell/EngineSection.tsx): which engine this window uses, and
        // Start / Stop / Restart / Diagnostics through the extension, which started it.
        const op = String(params.op ?? 'info');
        const e = engine();
        if (op === 'start') { const c = await e.ensure({ interactive: true }); return { ...engineInfo(e), ok: !!c }; }
        if (op === 'restart') { const c = await e.restart(); return { ...engineInfo(e), ok: !!c }; }
        if (op === 'stop') { const r = await e.stop(); return { ...engineInfo(e), ok: r.stopped, message: r.message }; }
        if (op === 'diagnostics') { void vscode.commands.executeCommand('devvy.diagnostics'); return { ok: true }; }
        if (op === 'info') { if (!e.current) await e.discover(); return engineInfo(e); }
        throw new Error('Unknown engine request.');
      }
      case 'openExternal': {
        const url = String(params.url || '');
        // https pages, and an email to the Devvy team (the fallback when a form cannot reach the server; no such address in the open-source line).
        if (!/^https:\/\//i.test(url) && !isSupportMailto(url)) throw new Error('Only https links can be opened.');
        return openExternalUrl(url);
      }
      case 'openShare': {
        // Share (studio/src/components/ShareDialog.tsx): only the share sites, mailto: and slack://open.
        return openShareUrl(params.url);
      }
      case 'openTool': {
        // A tool linked to another one: it opens in an editor tab of its own.
        const slug = String(params.slug ?? '');
        if (!/^@?[\w.-]{1,120}$/.test(slug)) throw new Error('No such tool.');
        // Home's "Do it in bulk" in a tool tab: the other tool opens in its own tab, in Bulk.
        await vscode.commands.executeCommand(params.bulk === true ? 'devvy.runToolInBulk' : 'devvy.openTool', slug);
        return { ok: true };
      }
      case 'setToolAccess': {
        // The app's tool access by role changed or it started: filter what the extension lists.
        const rule = readRule(params);
        if (!rule) throw new Error('Not a tool access rule.');
        AppHost.onToolAccess?.(rule);
        return { ok: true };
      }
      case 'openPanel': {
        // Settings, or one of its sections ('variables', 'connections', 'cloud', 'tools', 'access').
        const panel = String(params.panel ?? '');
        if (panel !== 'settings' && !(SETTINGS_SECTIONS as readonly string[]).includes(panel)) throw new Error('No such page.');
        await vscode.commands.executeCommand('devvy.openTool', panel === 'settings' ? '@settings' : `@settings/${panel}`);
        return { ok: true };
      }
      case 'favorites': {
        // The page's favourites (studio/src/platform/hostSync.ts): the list it should have is the answer.
        if (!AppHost.sync) return { list: params.list };
        return { list: await AppHost.sync.favoritesFromApp(params, this) };
      }
      case 'collection': {
        if (!AppHost.sync) return { collection: params.collection };
        return { collection: await AppHost.sync.collectionFromApp(params, this) };
      }
      case 'openCollectionItem': {
        // A saved request opened from another screen (a gRPC step in the API Client): open it in its own tab.
        const id = String(params.id ?? '');
        await vscode.commands.executeCommand('devvy.openCollectionItem', id);
        return { ok: true };
      }
      case 'fullscreen': {
        // The tool's full screen button (tabCommands.ts, fullScreen.ts): no mode asks how; 'exit' leaves it.
        const mode = await vscode.commands.executeCommand('devvy.fullScreen', typeof params.mode === 'string' ? params.mode : undefined);
        return { ok: true, mode };
      }
      case 'backup': {
        // Settings' Export and Import buttons (backupCommands.ts): the editor asks where.
        await vscode.commands.executeCommand(params.op === 'import' ? 'devvy.importData' : 'devvy.exportData');
        return { ok: true };
      }
      case 'restFolder':
        // The API Client's collection folder (restFolder.ts): only folders picked here or in the workspace.
        return handleRestFolder(params, this.saveFolder());
      case 'myTeam':
        // My team and My industry, the same as devvy.myTeam / devvy.myIndustry (myTeam.ts).
        if (!AppHost.onMyTeam) return { team: params.team ?? null, industry: params.industry ?? null };
        return AppHost.onMyTeam(params);
      case 'usage':
        // Opt-in usage counts (usage.ts): 'use' counts a built-in tool, 'get'/'set'/'show' are Settings'.
        if (!AppHost.usage) return { enabled: false, setting: false, telemetryOff: false, pending: null, today: {} };
        return AppHost.usage.handle(params);
      case 'appCollections':
        // The app's Collections: kept by the extension in the data folder, the same in every view.
        if (!AppHost.appCollections) throw new Error('Collections are not available yet.');
        return AppHost.appCollections.handle(params, this);
      case 'store': {
        // The app's saved data, in a file in the Devvy data folder (userStore.ts): no engine needed,
        // and it outlives the extension. My Tools are in it (myTools.ts).
        const r = await userStore().handle(params);
        if (params.op === 'put') myTools()?.check();
        return r;
      }
      case 'secrets':
        // Secret variable values while no engine runs: VS Code's SecretStorage (the system keychain).
        return handleSecrets(this.context.secrets, params);
      case 'previewHosts': {
        // A preview was blocked from a host: add it to devvy.previewHosts. The settings change
        // reloads the views (extension.ts), so the page is rebuilt with the host allowed.
        const cfg = vscode.workspace.getConfiguration('devvy');
        const current = previewHostList(cfg.get('previewHosts'));
        if (params.op !== 'add') return { hosts: current, added: false };
        const host = previewHost(params.host);
        if (!host) throw new Error('Only an https address can be allowed (http is fine for localhost).');
        if (current.includes(host)) return { hosts: current, added: false };
        // Change the list where it is already set (a workspace's own settings), otherwise the user's.
        const inspected = cfg.inspect<unknown[]>('previewHosts');
        const target = inspected?.workspaceValue !== undefined || inspected?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await cfg.update('previewHosts', [...current, host], target);
        return { hosts: [...current, host], added: true };
      }
      default:
        throw new Error(`Unknown request ${method}`);
    }
  }

  dispose() {
    for (const p of this.runs.values()) { clearTimeout(p.timer); p.reject(new Error('The Devvy view was closed.')); }
    this.runs.clear();
    // Requests to the page that can no longer be answered: settle them now, so nothing waits for a
    // closed view (and its timers and callbacks are let go).
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const p of this.probes.values()) p('');
    this.probes.clear();
    for (const p of this.snapshots.values()) p(null);
    this.snapshots.clear();
    for (const p of this.tabDatas.values()) p(null);
    this.tabDatas.clear();
    this.selfTests.clear();
    this.readyWaiters.splice(0).forEach((r) => r());
    this.queue = [];
    this.disposed = true;
    liveHosts.delete(this);
    this.disposables.forEach((d) => d.dispose());
  }
}

/** Most files one Bulk pick hands to the page (studio/src/core/bulk.ts allows 5,000 file results a run). */
export const MAX_BULK_FILES = 5000;

/** The files in a folder and its sub-folders, leaving out hidden ones (a name starting with a dot), up to `max`. */
export async function filesIn(dir: vscode.Uri, max: number): Promise<vscode.Uri[]> {
  const out: vscode.Uri[] = [];
  const walk = async (d: vscode.Uri, depth: number) => {
    if (depth > 8 || out.length >= max) return;
    const entries = (await vscode.workspace.fs.readDirectory(d)).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
    for (const [name, type] of entries) {
      if (out.length >= max) return;
      if (name.startsWith('.')) continue;
      const uri = vscode.Uri.joinPath(d, name);
      if (type & vscode.FileType.Directory) await walk(uri, depth + 1);
      else if (type & vscode.FileType.File) out.push(uri);
    }
  };
  await walk(dir, 0);
  return out;
}

function filters(types: FileTypeFilter[]): Record<string, string[]> | undefined {
  if (!types.length) return undefined;
  const out: Record<string, string[]> = {};
  for (const t of types) if (t?.description && Array.isArray(t.extensions)) out[t.description] = t.extensions;
  out['All files'] = ['*'];
  return out;
}

/** Bytes from the webview arrive as a Uint8Array, or as a plain object of indices from older hosts. */
export function toBytes(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (typeof v === 'string') return new TextEncoder().encode(v);
  if (v && typeof v === 'object') return Uint8Array.from(Object.values(v as Record<string, number>));
  return new Uint8Array();
}

/** The same bytes in an ArrayBuffer of exactly their length (safe to post to a webview). */
export function ownBuffer(b: Uint8Array): Uint8Array {
  return b.byteOffset === 0 && b.byteLength === b.buffer.byteLength && !(typeof Buffer !== 'undefined' && Buffer.isBuffer(b)) ? b : new Uint8Array(b);
}

/** A file name the app suggested, without folders. */
export function sanitiseName(name: string): string {
  const base = name.split(/[\\/]/).pop() || 'untitled';
  return base.replace(/[<>:"|?*\u0000-\u001f]/g, '_').slice(0, 200) || 'untitled';
}

/** What Settings → Engine shows about the engine this window uses. */
function engineInfo(e: ReturnType<typeof engine>) {
  const c = e.current;
  return {
    source: c?.source ?? null, owner: c?.owner ?? null, url: c?.url ?? null, version: c?.version ?? null,
    running: !!c, installed: !!e.installedBin(),
  };
}
