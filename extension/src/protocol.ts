/**
 * Messages between the extension and the Devvy app in its webviews.
 * The app's side is studio/src/platform/host.ts; keep the two in step.
 */

/** A file handed to the app. `id` is the extension's handle for writing it back. */
export interface HostFile { id: string; name: string; bytes: Uint8Array; writable: boolean }

/** Injected as window.__DEVVY_HOST__ before the app loads. */
export interface HostConfig {
  kind: 'vscode';
  /** 'panel': the full app. 'document': a custom editor. 'tool': one tool in its own editor tab. */
  view: 'panel' | 'document' | 'tool';
  /** For 'tool': the slug it opens (a screen, mode or alias), or a page: '@settings', '@variables'. */
  tool?: string;
  backendUrl?: string;
  /** The local engine's key, sent only to backendUrl (studio/src/platform/engine.ts). */
  engineKey?: string;
  theme?: 'auto' | 'light' | 'dark';
  /** For 'tool': a second (third…) tab of the same tool ('2', '3'…), which keeps its state apart. */
  instance?: string;
  /** For 'tool': the name the user gave the tab (Rename Tab), kept in the webview's state for reloads. */
  title?: string;
  /** For a duplicated tool tab: the tab it starts from, as the source tab's page gave it (snapshot). */
  seed?: unknown;
  /** The editor, its version and this extension's, for "Report this" (studio/src/platform/report.ts). */
  editor?: { name: string; version: string; extension?: string };
  /** For 'tool': the saved item of the app's Collections the tab shows, kept in the webview's state for reloads. */
  savedItemId?: string;
  /** Extra origins the user allowed previews to load from (devvy.previewHosts, previewHosts.ts). */
  previewHosts?: string[];
}

export type PlainOutput =
  | { kind: 'text'; value: string; language?: string; filename?: string }
  | { kind: 'binary'; base64: string; filename: string; mime: string }
  | { kind: 'files'; files: { base64: string; filename: string; mime: string }[] }
  | { kind: 'multi'; parts: { title: string; output: PlainOutput }[] };

// ---- extension → app ----
/**
 * Open a tool (or switch the tab to it). `input`: text for the mode's first input; `inputs`: text inputs
 * by id; `opt`: options by id; `workflow`: on the Workflows screen, the workflow to show (aiHost.ts).
 */
export interface OpenMsg { type: 'open'; slug: string; file?: HostFile; input?: string; inputs?: Record<string, string>; opt?: Record<string, unknown>; workflow?: string;
  /** Open the tool in Bulk (studio/src/core/bulk.ts): Run a Tool in Bulk…. */
  bulk?: boolean }
/** Saved data in the editor's file changed outside the views (the editor's AI, aiRecords.ts): read it again. */
export interface StoreChangedMsg { type: 'storeChanged' }
export interface RunMsg { type: 'run'; id: string; slug: string; text: string; opt?: Record<string, unknown> }
export interface ReplyMsg { type: 'reply'; id: string; ok: boolean; result?: unknown; error?: string }
/** `theme`: the editor's light or dark. `setting`: devvy.theme changed while the view is open (the page follows it). */
export interface ThemeMsg { type: 'theme'; theme?: 'light' | 'dark'; setting?: 'auto' | 'light' | 'dark' }
export interface ProbeMsg { type: 'probe'; id: string; key?: string; ctrl?: boolean; meta?: boolean; shift?: boolean }
export interface SelfTestMsg { type: 'selfTest'; id: string }
/** Both ways: the saved state every Devvy view shares changed in one of them (studio/src/state/panelStorage.ts). */
export interface SharedMsg { type: 'shared'; name: string; value: string }
/** The favourites (tool, screen or mode slugs) changed in the sidebar or another tab (sync.ts). */
export interface FavoritesMsg { type: 'favorites'; list: string[] }
/** The API Client's collection changed in another tab (sync.ts). */
export interface CollectionMsg { type: 'collection'; collection: unknown }
/** Open a saved request of the collection (sent with the collection, so a new tab has it). */
export interface OpenSavedMsg { type: 'openSaved'; id: string; collection: unknown }
/** Ask the page for its tab, to start a duplicate from (answered with snapshotResult). */
export interface SnapshotMsg { type: 'snapshot'; id: string }
/** Read by the page's bootstrap (html.ts): keep these in the webview's state, for reloads. */
/** What the tool tab keeps in its webview state changed: its name, or the saved item it shows. A field left out is kept. */
export interface TabStateMsg { type: 'tabState'; title?: string | null; savedItemId?: string | null }
/** The app's Collections (saved tabs of any tool) changed: read them again (appCollections.ts). */
export interface AppCollectionsMsg { type: 'appCollections' }
/** Ask the page what its tab would save to a collection (answered with tabDataResult). */
export interface TabDataMsg { type: 'tabData'; id: string }
/** Devvy's full screen mode changed (fullScreen.ts): the tool header shows Full screen or Exit full screen. */
export interface FullScreenMsg { type: 'fullscreen'; mode: 'off' | 'tab' | 'window' | 'zen' }
/** devvy.myTeam / devvy.myIndustry changed (myTeam.ts): the page's My team follows. */
export interface MyTeamMsg { type: 'myTeam'; team: string | null; industry: string | null }
/** "Devvy: Share…" on this tab (share.ts): open the tool's Share dialog. */
export interface ShareMsg { type: 'share' }
export type ToApp = ShareMsg | MyTeamMsg | FullScreenMsg | OpenMsg | RunMsg | ReplyMsg | ThemeMsg | ProbeMsg | SelfTestMsg | SharedMsg | FavoritesMsg | CollectionMsg | OpenSavedMsg | SnapshotMsg | TabStateMsg | AppCollectionsMsg | TabDataMsg | StoreChangedMsg;

// ---- app → extension ----
// 'secrets': secret variable values kept in VS Code's SecretStorage while no engine runs (secretVars.ts).
export interface ReadyMsg { type: 'ready' }
// 'favorites', 'collection': the page's copy (sync.ts); 'openCollectionItem': a saved request to open in its tab;
// 'myTeam': the page's My team and My industry (myTeam.ts), answered with the values to keep;
// 'restFolder': the API Client's collection folder: pick, read, write, pending (restFolder.ts);
// 'fullscreen': full screen ({mode}: 'tab', 'window', 'zen', 'exit'; none: ask how, or leave it); 'appCollections': the app's Collections (appCollections.ts).
export interface RequestMsg {
  type: 'request'; id: string;
  method: 'openDialog' | 'openFiles' | 'write' | 'saveAs' | 'ensureEngine' | 'openExternal' | 'openTool' | 'openPanel' | 'setToolAccess' | 'secrets' | 'favorites' | 'collection' | 'openCollectionItem' | 'fullscreen' | 'appCollections' | 'backup' | 'myTeam' | 'openShare' | 'restFolder';
  params: Record<string, unknown>;
}
export interface RunResultMsg {
  type: 'runResult'; id: string; ok: boolean; error?: string;
  result?: { output?: PlainOutput; ms?: number; idle?: string };
}
export interface ProbeResultMsg { type: 'probeResult'; id: string; text: string; errors?: string[] }
export interface SelfTestResultMsg { type: 'selfTestResult'; id: string; result: Record<string, string> }
export interface SnapshotResultMsg { type: 'snapshotResult'; id: string; seed: unknown }
/**
 * What the page's tab saves to a collection: the tool id and state (studio/src/collections/tabs.ts),
 * or why it cannot be saved.
 */
/** `note`: what saving it means when it is not the tab's contents (a shortcut to a tool that keeps its state to itself). */
export interface TabData { tool_id?: string; tool_data?: Record<string, unknown>; name?: string; savedItemId?: string; reason?: string; note?: string }
export interface TabDataResultMsg { type: 'tabDataResult'; id: string; data: TabData | null }
/** Whether the window fills the screen, as the page measures it; sent when it changes (fullScreen.ts `observed`). */
export interface WindowStateMsg { type: 'windowState'; fullScreen: boolean }
export type FromApp = ReadyMsg | RequestMsg | RunResultMsg | ProbeResultMsg | SelfTestResultMsg | SharedMsg | SnapshotResultMsg | TabDataResultMsg | WindowStateMsg;

export interface FileTypeFilter { description: string; extensions: string[] }

export function isFromApp(m: unknown): m is FromApp {
  if (!m || typeof m !== 'object') return false;
  const t = (m as { type?: unknown }).type;
  if (t === 'ready') return true;
  if (t === 'windowState') return typeof (m as WindowStateMsg).fullScreen === 'boolean';
  if (t === 'request') return typeof (m as RequestMsg).id === 'string' && typeof (m as RequestMsg).method === 'string';
  if (t === 'runResult' || t === 'probeResult' || t === 'selfTestResult' || t === 'snapshotResult' || t === 'tabDataResult') return typeof (m as RunResultMsg).id === 'string';
  if (t === 'shared') return typeof (m as SharedMsg).name === 'string' && typeof (m as SharedMsg).value === 'string' && (m as SharedMsg).value.length < 5_000_000;
  return false;
}

/** The text to put in an editor for a result, or undefined when it is only binary. */
export function plainText(o: PlainOutput): { value: string; language?: string } | undefined {
  if (o.kind === 'text') return { value: o.value, language: o.language };
  if (o.kind === 'multi') for (const p of o.parts) { const t = plainText(p.output); if (t) return t; }
  return undefined;
}

/** Every binary file in a result. */
export function plainFiles(o: PlainOutput): { base64: string; filename: string; mime: string }[] {
  if (o.kind === 'binary') return [{ base64: o.base64, filename: o.filename, mime: o.mime }];
  if (o.kind === 'files') return o.files;
  if (o.kind === 'multi') return o.parts.flatMap((p) => plainFiles(p.output));
  return [];
}
