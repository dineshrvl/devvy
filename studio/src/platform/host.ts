/**
 * The app running inside a host editor (the VS Code extension's webviews).
 *
 * The extension injects `window.__DEVVY_HOST__` before the app loads and talks to it with
 * postMessage. Everything here is inert in the browser and the desktop app: `inHost()` is false.
 *
 * What the host provides:
 * - Files: open and save dialogs, and writing back to a file the editor opened (see platform/files).
 * - Launch files: a document the user opened in the editor, handed to the viewer that shows it
 *   (`useLaunchFile`).
 * - Downloads: any download becomes a save dialog in the editor, since webviews cannot download.
 * - Theme: the editor's light or dark theme.
 * - Running tools for the extension when they need a DOM (see `run` messages).
 *
 * The message protocol is shared with extension/src/protocol.ts; keep the two in step.
 *
 * The JetBrains plugin (jetbrains/) hosts the same app with the same messages over another channel
 * (platform/jetbrains.ts): `kind: 'jetbrains'`.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { hostedJetbrainsConfig, jetbrainsChannel } from './jetbrains';

export interface HostConfig {
  /** 'vscode': the VS Code extension's webviews. 'jetbrains': the JetBrains plugin's tool window (JCEF). */
  kind: 'vscode' | 'jetbrains';
  /**
   * 'panel': the full app. 'document': one file in a custom editor, without the app's chrome.
   * 'tool': one tool in its own editor tab, without the app's chrome (the editor's tabs replace the app's).
   */
  view: 'panel' | 'document' | 'tool';
  /** For 'tool': the slug the tab shows (a screen, mode or alias), or a page: '@settings', '@variables'. */
  tool?: string;
  backendUrl?: string;
  /** The local engine's key (platform/engine.ts); sent only to backendUrl. */
  engineKey?: string;
  /** Follow the editor theme ('auto') or force one. */
  theme?: 'auto' | 'light' | 'dark';
  /** Extra origins the webview's content policy lets previews load from (devvy.previewHosts, extension/src/html.ts). */
  previewHosts?: string[];
  /** For 'tool': a second (third…) tab of the same tool, which keeps its state apart ('2', '3'…). */
  instance?: string;
  /**
   * JetBrains, for 'tool': the tab is a studio's (core/nav.ts), opened on `tool` in `section`: it shows
   * the studio's sections, and every screen the studio lists opens in this tab (the IDE keys the tab by studio).
   */
  studio?: string;
  section?: string;
  /** For a duplicated tool tab: the tab it starts from (`TabSeed`, platform/hostApp.ts). */
  seed?: unknown;
  /** The editor, its version and the extension's ("Cursor", "1.2.3", "0.4.0"), for "Report this" (platform/report.ts). */
  editor?: { name: string; version: string; extension?: string };
  /**
   * JetBrains: the IDE's light or dark theme when the page loads (later changes come as 'theme'
   * messages; the IDE has no body classes like VS Code's).
   */
  ideTheme?: 'light' | 'dark';
  /** The host allows no network use (the JetBrains plugin's default): no update checks or online calls. */
  offline?: boolean;
  /** JetBrains: the page is a company's hosted app the plugin opened, not the copy bundled in the plugin. */
  hosted?: boolean;
}

/** A file the host read for the app. `id` is the host's handle for writing it back. */
export interface HostFile { id: string; name: string; bytes: Uint8Array; writable: boolean }

interface VsCodeApi { postMessage(msg: unknown, transfer?: Transferable[]): void; getState?(): unknown }

declare global {
  interface Window {
    __DEVVY_HOST__?: HostConfig;
    acquireVsCodeApi?: () => VsCodeApi;
  }
}

/**
 * A hosted page the JetBrains plugin opened says so in its address (`?devvy-host=jetbrains`): set the
 * config before anything reads it, as the plugin cannot put it in a page it does not serve.
 */
if (typeof window !== 'undefined' && !window.__DEVVY_HOST__ && typeof location !== 'undefined') {
  const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
  const jb = hostedJetbrainsConfig(location.search, env.VITE_HOSTED === '1' || env.VITE_HOSTED === 'true');
  if (jb) window.__DEVVY_HOST__ = jb;
}

export const hostConfig = (): HostConfig | undefined => (typeof window !== 'undefined' ? window.__DEVVY_HOST__ : undefined);
/** In the JetBrains plugin's tool window. */
export const inJetBrains = (): boolean => hostConfig()?.kind === 'jetbrains';
/** The host allows no network use: skip update checks and other online calls. */
export const hostOffline = (): boolean => hostConfig()?.offline === true;
/** The editor's name for messages: "VS Code" or "the IDE". */
export const hostEditorName = (): string => (inJetBrains() ? 'the IDE' : 'VS Code');
export const inHost = (): boolean => !!hostConfig();
export const isDocumentView = (): boolean => hostConfig()?.view === 'document';
/** One tool in its own editor tab (the extension's tool tabs). */
export const isToolView = (): boolean => hostConfig()?.view === 'tool';
/** The app shows one tool and none of its own chrome: a tool tab or a document editor. */
export const isSingleToolView = (): boolean => isDocumentView() || isToolView();
/** The slug or page a tool tab shows. */
export const hostTool = (): string | undefined => (isToolView() ? hostConfig()?.tool : undefined);
/** For a studio's editor tab (JetBrains): the studio's id and the section it opened on. */
export const hostStudio = (): { studio: string; section?: string } | undefined => {
  const c = isToolView() ? hostConfig() : undefined;
  const ok = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
  return c && ok(c.studio) ? { studio: c.studio, ...(ok(c.section) ? { section: c.section } : {}) } : undefined;
};
/** Which tab of its tool this is, for a duplicated tool tab ('' for the first). */
export const hostInstance = (): string => {
  const i = isToolView() ? hostConfig()?.instance : undefined;
  return typeof i === 'string' && /^[\w-]{1,20}$/.test(i) ? i : '';
};

let vscode: VsCodeApi | null = null;
function channel(): VsCodeApi {
  if (!vscode && inJetBrains()) vscode = jetbrainsChannel();
  if (!vscode) {
    if (!window.acquireVsCodeApi) throw new Error('Not running in an editor.');
    vscode = window.acquireVsCodeApi();
  }
  return vscode;
}

export function post(msg: Record<string, unknown>) { channel().postMessage(msg); }

// ---- requests and replies ----

let seq = 0;
const pending = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void }>();

/**
 * Replies are taken from the first request on, not only once the app has started (startHost): the
 * startup asks the editor for secret values before the app's code is loaded, and the editor answers
 * at once. A reply with no listener yet would be lost and the start would wait for its time-out.
 */
let listening = false;
function listenForReplies() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('message', (ev: MessageEvent) => {
    const msg = ev.data;
    if (!msg || typeof msg !== 'object' || msg.type !== 'reply') return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error || 'The editor could not do that.'));
  });
}

/** Ask the host to do something and wait for its answer. */
export function request<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  listenForReplies();
  const id = `r${++seq}`;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    post({ type: 'request', id, method, params });
  });
}

// ---- launch files ----

const launch = new Map<string, HostFile>();
const launchListeners = new Set<(tabId: string) => void>();

/** Hand `file` to the tool open in `tabId`. Its view picks it up with `useLaunchFile`. */
export function setLaunchFile(tabId: string, file: HostFile) {
  launch.set(tabId, file);
  launchListeners.forEach((l) => l(tabId));
}

export function takeLaunchFile(tabId: string): HostFile | undefined {
  const f = launch.get(tabId);
  launch.delete(tabId);
  return f;
}

/** Call `onFile` with a file the editor opened in this tab: on mount, and whenever another arrives. */
export function useLaunchFile(tabId: string, onFile: (file: HostFile) => void) {
  const cb = useRef(onFile);
  cb.current = onFile;
  useEffect(() => {
    if (!inHost()) return undefined;
    const take = () => { const f = takeLaunchFile(tabId); if (f) cb.current(f); };
    take();
    const l = (id: string) => { if (id === tabId) take(); };
    launchListeners.add(l);
    return () => { launchListeners.delete(l); };
  }, [tabId]);
}

/** A `File` for a host file, for views that load from `File`. */
export const hostFileToFile = (f: HostFile, type = ''): File => new File([f.bytes as BlobPart], f.name, { type });

// ---- downloads ----

async function saveBlob(blob: Blob, filename: string) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await request('saveAs', { suggestedName: filename, bytes });
}

/** Save a download through the editor's save dialog. */
/** Open a web page in the user's browser, wherever the app is running. */
export async function openExternal(url: string): Promise<void> {
  if (inHost()) { await request('openExternal', { url }); return; }
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    // The desktop app: its open_external command (src-tauri/src/opener.rs) hands the link to the
    // default browser (a page in the app's own window cannot open one).
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('open_external', { url });
      return;
    } catch (e) { console.warn('[devvy] could not open the link', e); }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function hostDownload(blob: Blob, filename: string) {
  saveBlob(blob, filename).catch((e) => console.error('[devvy] save failed', e));
}

/** Catch downloads the app starts with `<a download>` (directly or through libraries) and save them through the host. */
function interceptDownloads() {
  const handle = (a: HTMLAnchorElement): boolean => {
    if (!a.hasAttribute('download') || !a.href) return false;
    const name = a.getAttribute('download') || a.href.split('/').pop() || 'download';
    fetch(a.href).then((r) => r.blob()).then((b) => saveBlob(b, name)).catch((e) => console.error('[devvy] download failed', e));
    return true;
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function patched(this: HTMLAnchorElement) {
    if (!handle(this)) click.call(this);
  };
  const dispatch = HTMLAnchorElement.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function patched(this: HTMLAnchorElement, ev: Event) {
    if (ev.type === 'click' && handle(this)) return false;
    return dispatch.call(this, ev);
  };
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[download]') as HTMLAnchorElement | null;
    if (a && handle(a)) e.preventDefault();
  }, true);
}

// ---- theme ----

/** devvy.theme as changed after the page loaded (the extension sends it); else the page's config. */
let themeSetting: HostConfig['theme'];
/** JetBrains: the IDE's theme, as last sent. */
let ideTheme: 'light' | 'dark' | undefined;

export function editorTheme(): 'light' | 'dark' {
  const forced = themeSetting ?? hostConfig()?.theme;
  if (forced === 'light' || forced === 'dark') return forced;
  if (inJetBrains()) return ideTheme ?? (hostConfig()?.ideTheme === 'light' ? 'light' : 'dark');
  const c = document.body.classList;
  return c.contains('vscode-light') || c.contains('vscode-high-contrast-light') ? 'light' : 'dark';
}

// ---- incoming messages ----

export interface OpenMessage {
  type: 'open';
  /** Screen, mode or alias slug. */
  slug: string;
  file?: HostFile;
  /** Text for the mode's first input. */
  input?: string;
  /** Values for the mode's inputs and options, by id (an AI tool opened it: extension/src/aiHost.ts). */
  inputs?: Record<string, string>;
  opt?: Record<string, unknown>;
  /** A saved workflow to open (with the slug 'workflows'). */
  workflow?: string;
  /** Open the tool in Bulk (core/bulk.ts): VS Code's "Run a Tool in Bulk…". */
  bulk?: boolean;
  /** JetBrains: open it in this studio and section (where the IDE's search and tool tree placed it). */
  studio?: string;
  section?: string;
}
export interface RunMessage { type: 'run'; id: string; slug: string; text: string; opt?: Record<string, unknown> }

export interface HostHandlers {
  open(msg: OpenMessage): void;
  run(msg: RunMessage): Promise<unknown>;
  theme(theme: 'light' | 'dark'): void;
  /** What every window shares changed in another editor tab (state/panelStorage.ts). */
  shared?(name: string, value: string): void;
  /** The favourites changed in the editor (its sidebar or another tab). */
  favorites?(list: string[]): void;
  /** The API Client's collection changed in another tab. */
  collection?(collection: unknown): void;
  /** devvy.myTeam / devvy.myIndustry changed in the editor (platform/hostTeam.ts). */
  myTeam?(v: { team?: unknown; industry?: unknown }): void;
  /** Open a saved request of the collection in this tab. */
  openSaved?(id: string): void;
  /** This tab's state, for a copy of it in a new tab (Duplicate Tab). */
  snapshot?(): unknown;
  /** The app's Collections changed in another tab or the editor's sidebar (extension/src/appCollections.ts). */
  appCollections?(): void;
  /** What this tab would save to a collection, or why it cannot (Save Tab to Collection in the editor). */
  tabData?(): unknown;
  /** The editor's saved data file changed (an AI tool changed workflows): read it again. */
  storeChanged?(): void;
  /** Show the app's tool search; the tool picked there opens with `input` as its text (JetBrains). */
  pick?(p: { input?: string; query?: string }): void;
}

let started = false;

/**
 * Checks that what the app needs works in this webview: loading its own files from the page and
 * from workers, module workers, and WebAssembly. Shown by the extension's "Devvy: Diagnostics".
 */
async function selfTest(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const asset = new URL('index.html', document.baseURI).href;
  const step = async (name: string, fn: () => Promise<string>) => {
    try { out[name] = await Promise.race([fn(), new Promise<string>((_, rej) => setTimeout(() => rej(new Error('timed out')), 8000))]); }
    catch (e) { out[name] = `FAIL ${(e as Error)?.message ?? e}`; }
  };
  await step('page fetch', async () => `ok ${(await fetch(asset)).status}`);
  await step('module worker', async () => {
    const { default: SelfTest } = await import('./selftest.worker?worker');
    const r = await new Promise<Record<string, string>>((resolve, reject) => {
      const w = new SelfTest();
      w.onmessage = (e: MessageEvent) => { w.terminate(); resolve(e.data); };
      w.onerror = (e: ErrorEvent) => { w.terminate(); reject(new Error(e.message || 'worker error')); };
      w.postMessage('go');
    });
    Object.assign(out, r);
    return 'ok';
  });
  await step('wasm', async () => { await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); return 'ok'; });
  // What a tool tab keeps for a restart (extension/src/html.ts bootstrap): its tool, name and saved item.
  try {
    const st = (channel().getState?.() ?? {}) as Record<string, unknown>;
    out['tab state'] = 'ok ' + JSON.stringify({ tool: st.tool, instance: st.instance, title: st.title, savedItemId: st.savedItemId });
  } catch { /* not in an editor */ }
  return out;
}

/** Errors the page hit (uncaught errors, rejected promises, blocked resources), newest last. */
const pageErrors: string[] = [];
function recordErrors() {
  const add = (m: string) => { pageErrors.push(m.slice(0, 500)); if (pageErrors.length > 50) pageErrors.shift(); };
  window.addEventListener('error', (e) => add(`error: ${e.message || (e.target as Element | null)?.outerHTML?.slice(0, 200) || 'resource failed'}`), true);
  window.addEventListener('unhandledrejection', (e) => add(`rejection: ${(e.reason as Error)?.message ?? String(e.reason)}`));
  document.addEventListener('securitypolicyviolation', (e) => add(`csp: ${e.violatedDirective} blocked ${e.blockedURI}`));
}

// ---- full screen (the editor's; extension/src/fullScreen.ts) ----

export type HostFullScreen = 'off' | 'tab' | 'window' | 'zen';
let fullScreenMode: HostFullScreen = 'off';
const fullScreenListeners = new Set<() => void>();
/** For the extension's message, and the tests. */
export function setHostFullScreen(mode: HostFullScreen) {
  if (mode === fullScreenMode) return;
  fullScreenMode = mode;
  fullScreenListeners.forEach((l) => l());
}
/** The editor's full screen mode for this tab: 'off', or how the tab fills the screen. */
export function useHostFullScreen(): HostFullScreen {
  return useSyncExternalStore((l) => { fullScreenListeners.add(l); return () => { fullScreenListeners.delete(l); }; }, () => fullScreenMode);
}
/** Ask the editor to go full screen (it asks how) or, with 'exit', to leave it. */
export function requestFullScreen(exit = false): Promise<unknown> {
  return request('fullscreen', exit ? { mode: 'exit' } : {});
}

/**
 * Whether the editor's window fills the screen. A page in a frame reads the window's outer size, so
 * this is the editor's own window. Undefined where it cannot be measured.
 */
export function windowFillsScreen(w: Pick<Window, 'outerWidth' | 'outerHeight' | 'screen'> = window): boolean | undefined {
  const { width, height } = w.screen ?? { width: 0, height: 0 };
  if (!width || !height || !w.outerWidth || !w.outerHeight) return undefined;
  return Math.abs(w.outerWidth - width) <= 2 && Math.abs(w.outerHeight - height) <= 2;
}

/**
 * Tell the editor when its window starts or stops filling the screen, so its full screen mode follows
 * VS Code's own commands (extension/src/fullScreen.ts `observed`, #36). Returns a function that stops it.
 */
export function reportWindowState(w: Window = window): () => void {
  let last: boolean | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    const full = windowFillsScreen(w);
    if (full === undefined || full === last) return;
    last = full;
    post({ type: 'windowState', fullScreen: full });
  };
  // Settle first: a window going full screen resizes in steps.
  const onResize = () => { clearTimeout(timer); timer = setTimeout(check, 250); };
  w.addEventListener('resize', onResize);
  check();
  return () => { clearTimeout(timer); w.removeEventListener('resize', onResize); };
}

// ---- Share (the editor's "Devvy: Share…" on this tab; extension/src/share.ts) ----

const shareRequests = new Set<() => void>();
/** The editor asked this tab to open its Share dialog. Returns a function that stops listening. */
export function onShareRequest(l: () => void): () => void {
  shareRequests.add(l);
  return () => { shareRequests.delete(l); };
}

/** Connect the app to the host. Call once at startup; does nothing outside a host. */
export function startHost(handlers: HostHandlers) {
  if (!inHost() || started) return;
  started = true;
  listenForReplies();
  recordErrors();
  interceptDownloads();
  if (window.__DEVVY_HOST__?.kind === 'vscode') reportWindowState();

  window.addEventListener('message', (ev: MessageEvent) => {
    const msg = ev.data;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    switch (msg.type) {
      case 'reply': return;  // listenForReplies
      case 'open': handlers.open(msg as OpenMessage); return;
      // JetBrains' "Run Tool on Selection…" and "Open Tool…": the app's search, then the picked tool gets the text.
      case 'pick': handlers.pick?.({ input: typeof msg.input === 'string' ? msg.input : undefined, query: typeof msg.query === 'string' ? msg.query : undefined }); return;
      case 'run': {
        const m = msg as RunMessage;
        handlers.run(m).then(
          (result) => post({ type: 'runResult', id: m.id, ok: true, result }),
          (e) => post({ type: 'runResult', id: m.id, ok: false, error: (e as Error)?.message || String(e) }),
        );
        return;
      }
      case 'theme': {
        // devvy.theme changed in the editor's settings: follow it now, without reopening the view.
        if (msg.setting === 'auto' || msg.setting === 'light' || msg.setting === 'dark') { themeSetting = msg.setting; handlers.theme(editorTheme()); return; }
        if (inJetBrains()) { ideTheme = msg.theme === 'light' ? 'light' : 'dark'; handlers.theme(editorTheme()); return; }
        handlers.theme(msg.theme === 'light' ? 'light' : 'dark');
        return;
      }
      case 'shared': if (typeof msg.name === 'string' && typeof msg.value === 'string') handlers.shared?.(msg.name, msg.value); return;
      case 'favorites': if (Array.isArray(msg.list)) handlers.favorites?.(msg.list.filter((x: unknown) => typeof x === 'string')); return;
      case 'collection': handlers.collection?.(msg.collection); return;
      case 'myTeam': handlers.myTeam?.({ team: msg.team, industry: msg.industry }); return;
      case 'openSaved': if (typeof msg.id === 'string') handlers.openSaved?.(msg.id); return;
      case 'snapshot': {
        let seed: unknown = null;
        try { seed = handlers.snapshot?.() ?? null; } catch { seed = null; }
        post({ type: 'snapshotResult', id: msg.id, seed });
        return;
      }
      case 'appCollections': handlers.appCollections?.(); return;
      case 'share': shareRequests.forEach((l) => l()); return;
      case 'storeChanged': handlers.storeChanged?.(); return;
      case 'fullscreen': if (msg.mode === 'off' || msg.mode === 'tab' || msg.mode === 'window' || msg.mode === 'zen') setHostFullScreen(msg.mode); return;
      case 'tabData': {
        let data: unknown = null;
        try { data = handlers.tabData?.() ?? null; } catch (e) { data = { reason: (e as Error)?.message || String(e) }; }
        post({ type: 'tabDataResult', id: msg.id, data });
        return;
      }
      case 'selfTest': { void selfTest().then((result) => post({ type: 'selfTestResult', id: msg.id, result })); return; }
      case 'probe': {
        // For the extension's tests and the "Devvy: Inspect" command: what is on screen, optionally after a key press.
        const key = typeof msg.key === 'string' ? msg.key : '';
        if (key) {
          const target = (document.activeElement as HTMLElement | null) ?? document.body;
          target.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: !!msg.ctrl, metaKey: !!msg.meta, shiftKey: !!msg.shift, bubbles: true, cancelable: true }));
        }
        setTimeout(() => post({ type: 'probeResult', id: msg.id, text: (document.body.innerText || '').slice(0, 20000), errors: [...pageErrors] }), key ? 300 : 0);
        return;
      }
      default:
    }
  });

  // The editor swaps body classes when its theme changes.
  // Watched whatever devvy.theme says now: it can change to "auto" while the view is open (editorTheme keeps a forced one).
  new MutationObserver(() => handlers.theme(editorTheme())).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  handlers.theme(editorTheme());
  post({ type: 'ready' });
}

/** What to do when the local engine (backend) cannot be reached, worded for where the app runs. */
export function engineDownHint(): string {
  if (inJetBrains()) return 'The Devvy engine is not running. In the IDE, open Settings > Tools > Devvy Studio to start it, or use Tools > Devvy Studio > Install Engine from File….';
  if (inHost()) return 'The Devvy engine is not running. Open the Command Palette and run "Devvy: Set up the engine" (or "Devvy: Engine status" to see why it stopped).';
  if (typeof window !== 'undefined' && (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__) return 'The Devvy engine is not running. Restart Devvy Studio; if it still does not start, open Settings > Backend.';
  return 'The Devvy backend is not running. Install the free desktop app or the VS Code extension, which start it for you.';
}
