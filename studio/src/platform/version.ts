/**
 * The app's version, and whether a newer one has been released. Checked at start and then at most
 * once a day (Settings, About, "Check for updates" checks now); never blocks the app.
 *
 * Where the answer comes from:
 * - The public desktop app: the latest GitHub release's update.json, read by the app itself
 *   (src-tauri/src/appupdate.rs; the page cannot read GitHub's downloads). It lists each platform's
 *   installer with its sha256, and "Update now" downloads, checks and runs it (docs/guide/install.md).
 *   With "Automatic" (Settings, About; the default) a new version is downloaded and checked in the
 *   background as soon as it is found, and installed when the user chooses "Restart to update" (on
 *   macOS also when the app is quit). With "Ask first" nothing is downloaded until "Update now".
 *   Nothing restarts by itself.
 * - A company edition with an `updateUrl` (edition.json): the company's own server, a Tauri updater
 *   latest.json. A build with the updater compiled in (src-tauri/src/updater.rs) installs in the app.
 * - Anything else: the website's /releases/latest.json, and a link to the release.
 */
import { create } from 'zustand';
import { SERVERS } from './servers';
import { editionUpdateUrl, hidesDevvy } from './edition';
import { isDesktop } from './files';

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

export interface Installer { file: string; size?: number; kind: 'nsis' | 'dmg' | 'deb' }

export interface Release {
  version: string; released?: string; notes?: string; url: string;
  /** How it installs in the app: 'edition' (the company's updater, edition_update_install), 'app' (app_update_install). Otherwise: a link. */
  install?: 'edition' | 'app';
  /** The public desktop app: this computer's installer in the release. */
  installer?: Installer;
  /** The public desktop app: the release has no installer for this computer (yet), so it is not offered. */
  noInstaller?: boolean;
  /** The public desktop app: this computer's kind, as update.json names it (windows-x64, macos-arm64, linux-x64). */
  platform?: string;
}

/** What installing did (appupdate.rs Outcome). */
export type Outcome =
  | { kind: 'restarting'; version: string }
  | { kind: 'opened'; version: string; path: string; platform: string };

/** -1, 0 or 1, comparing dotted numeric versions; a leading v and anything after a '-' are ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.trim().replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const x = parts(a); const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

const VERSION_RE = /^v?\d+(\.\d+){1,3}$/;
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** A release from the website's latest.json or a release's update.json; null when it is not one. */
export function parseRelease(j: unknown): Release | null {
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  if (typeof o.version !== 'string' || !VERSION_RE.test(o.version)) return null;
  if (typeof o.url !== 'string' || !/^https:\/\//.test(o.url)) return null;
  return { version: o.version.replace(/^v/, ''), released: str(o.released) || undefined, notes: str(o.notes) || undefined, url: o.url };
}

/** The desktop app's answer (app_update_check): the release, installable when it has this computer's installer. */
export function fromOffer(o: unknown): Release | null {
  const parsed = parseRelease(o);
  if (!parsed) return null;
  const platform = str((o as { platform?: unknown }).platform);
  const r: Release = platform ? { ...parsed, platform } : parsed;
  const inst = (o as { installer?: unknown }).installer as Partial<Installer> | null | undefined;
  if (inst && typeof inst.file === 'string' && (inst.kind === 'nsis' || inst.kind === 'dmg' || inst.kind === 'deb')) {
    return { ...r, install: 'app', installer: { file: inst.file, size: typeof inst.size === 'number' ? inst.size : undefined, kind: inst.kind } };
  }
  return { ...r, noInstaller: true };
}

/** Whether this app looks for updates: the desktop app (the web app is always current, VS Code updates
 * through its marketplace), and in a company edition only with its own update server (edition.json updateUrl). */
export const updatesHere = (): boolean => isDesktop() && (!hidesDevvy() || !!editionUpdateUrl());

const KEY = 'devvy.update';
const DAY = 24 * 3600 * 1000;
/** "Automatic" or "Ask first" (Settings, About): 'off' is Ask first, anything else Automatic. */
const AUTO_KEY = 'devvy.update.auto';

function savedAuto(): boolean {
  try { return localStorage.getItem(AUTO_KEY) === 'on'; } catch { return false; }
}

/** What the desktop app answers when a download is kept for the install (appupdate.rs Ready). */
interface Ready { version: string; file?: string; on_quit?: boolean }

export type CheckResult = 'newer' | 'current' | 'failed';
export type Phase = 'idle' | 'downloading' | 'installing' | 'done' | 'error';

interface UpdateState {
  /** A newer release this app can get (in the desktop app: one with an installer for this computer). */
  available: Release | null;
  /** The latest release seen, newer or not (Settings shows it). */
  latest: Release | null;
  checkedAt: number | null;
  checking: boolean;
  dismissed: string | null;
  /** The update dialog (shell/UpdateDialog.tsx). */
  dialogOpen: boolean;
  phase: Phase;
  progress: { done: number; total?: number } | null;
  error: string | null;
  outcome: Outcome | null;
  /** The version that is downloaded and checked, waiting for "Restart to update" (the public desktop app). */
  ready: string | null;
  /** Quitting the app installs the downloaded version too (macOS, with Automatic chosen). */
  readyOnQuit: boolean;
  /** Download a new version as soon as it is found. On unless the user chose "Ask first". */
  auto: boolean;
  check(force?: boolean): Promise<CheckResult>;
  /** Fetch and check the new version now and keep it for the install. Rejects when the download fails. */
  download(): Promise<void>;
  /** Install the kept download, or download it first; the app then restarts or opens the installer. */
  install(): Promise<void>;
  setAuto(on: boolean): void;
  cancel(): void;
  dismiss(): void;
  openDialog(open: boolean): void;
}

function saved(): { at?: number; release?: Release; dismissed?: string } {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}

const invoke = async <T,>(cmd: string, args?: Record<string, unknown>): Promise<T> => (await import('@tauri-apps/api/core')).invoke<T>(cmd, args);
const message = (e: unknown) => String((e as Error)?.message ?? e ?? 'Unknown error');

/** The latest release for this app: undefined when it could not be read. */
async function readLatest(): Promise<Release | null | undefined> {
  if (isDesktop()) {
    try {
      return fromOffer(await invoke<unknown>('app_update_check'));
    } catch (e) {
      // A build without the command (older Rust side) reads the website instead; otherwise offline.
      if (!/not found|unknown command/i.test(message(e))) return undefined;
    }
  }
  // The open-source line has no release feed: the extensions update through their marketplaces.
  if (!SERVERS.releasesFeed) return undefined;
  try {
    const r = await fetch(SERVERS.releasesFeed, { cache: 'no-store' });
    return r.ok ? parseRelease(await r.json()) : undefined;
  } catch { return undefined; }
}

/** A newer release, unless the desktop app found no installer for this computer in it (a build may lack one). */
export const offered = (r: Release | null | undefined, current = APP_VERSION): Release | null =>
  r && !r.noInstaller && compareVersions(r.version, current) > 0 ? r : null;

/** Follow the desktop app's download events in `progress` while a download runs. Returns the function that stops it. */
async function followProgress(set: (p: Partial<UpdateState>) => void, get: () => UpdateState): Promise<() => void> {
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<{ done: number; total?: number | null }>('app-update-progress', (e) => {
      if (get().phase === 'downloading') set({ progress: { done: e.payload.done, total: e.payload.total ?? undefined } });
    });
  } catch { return () => {}; /* no progress events: the bar stays indeterminate */ }
}

export const useUpdate = create<UpdateState>((set, get) => ({
  available: null,
  latest: saved().release ?? null,
  checkedAt: saved().at ?? null,
  checking: false,
  dismissed: saved().dismissed ?? null,
  dialogOpen: false,
  phase: 'idle',
  progress: null,
  error: null,
  outcome: null,
  ready: null,
  readyOnQuit: false,
  auto: savedAuto(),
  async check(force = false) {
    const s = saved();
    let release = s.release ?? null;
    let result: CheckResult = 'current';
    set({ checking: true });
    try {
      if (editionUpdateUrl()) {
        // The company's own update server: checked at each start (it is on the company network).
        release = await editionRelease(editionUpdateUrl()!);
        localStorage.setItem(KEY, JSON.stringify({ ...s, at: Date.now() }));
      } else if (force || !s.at || Date.now() - s.at > DAY || Date.now() < s.at) {
        const r = await readLatest();
        if (r === undefined) result = 'failed';
        else release = r;
        localStorage.setItem(KEY, JSON.stringify({ ...s, at: Date.now(), release }));
      }
    } finally {
      const available = offered(release);
      set({ checking: false, available, latest: release, checkedAt: saved().at ?? Date.now() });
      if (result !== 'failed') result = available ? 'newer' : 'current';
      // Automatic: fetch it in the background, so that the restart is all that is left. A failed
      // download is not reported: the status bar still offers the update, and the next check tries
      // again. A version the user hid is left alone.
      const { auto, ready, phase, dismissed } = get();
      if (available?.install === 'app' && auto && dismissed !== available.version && ready !== available.version && phase === 'idle') void get().download().catch(() => {});
    }
    return result;
  },
  async download() {
    const a = get().available;
    if (a?.install !== 'app' || get().ready === a.version || get().phase !== 'idle') return;
    set({ phase: 'downloading', progress: { done: 0, total: a.installer?.size }, error: null, outcome: null });
    const stop = await followProgress(set, get);
    try {
      const got = await invoke<Ready | null>('app_update_download', { auto: get().auto });
      set({ phase: 'idle', progress: null, ...(got ? { ready: got.version, readyOnQuit: !!got.on_quit } : {}) });
    } catch (e) {
      set({ phase: 'idle', progress: null });
      throw e;
    } finally {
      stop();
    }
  },
  async install() {
    const a = get().available;
    if (!a) return;
    if (a.install === 'edition') { await invoke('edition_update_install'); return; }
    if (a.install !== 'app' || get().phase === 'downloading' || get().phase === 'installing') return;
    // Already downloaded and checked: only the install is left (the app checks the file once more).
    const have = get().ready === a.version;
    set({ phase: have ? 'installing' : 'downloading', progress: have ? null : { done: 0, total: a.installer?.size }, error: null, outcome: null });
    const stop = await followProgress(set, get);
    try {
      const outcome = await invoke<Outcome>('app_update_install');
      // Restarting: the app closes. Opened (a disk image or a .deb for the user to finish): the download is kept.
      set({ phase: 'done', outcome, ...(outcome.kind === 'restarting' ? { ready: null, readyOnQuit: false } : {}) });
    } catch (e) {
      const m = message(e);
      // A failed install keeps the download in the app: "Try again" does not fetch it a second time.
      set(/cancelled/i.test(m) ? { phase: 'idle', progress: null } : { phase: 'error', error: m, progress: null });
    } finally {
      stop();
    }
  },
  setAuto(on) {
    try { localStorage.setItem(AUTO_KEY, on ? 'on' : 'off'); } catch { /* private mode: for this session only */ }
    set({ auto: on, ...(on ? {} : { readyOnQuit: false }) });
    // The app is told too: with Ask first, quitting never installs a download it still holds.
    // It answers whether quitting installs what it holds now.
    if (isDesktop() && !editionUpdateUrl()) void invoke<boolean>('app_update_auto', { on }).then((q) => { if (get().auto === on) set({ readyOnQuit: q === true && !!get().ready }); }).catch(() => {});
    if (on) void get().check().catch(() => {});
  },
  cancel() {
    if (get().phase === 'downloading') void invoke('app_update_cancel').catch(() => {});
  },
  dismiss() {
    const v = get().available?.version ?? null;
    localStorage.setItem(KEY, JSON.stringify({ ...saved(), dismissed: v }));
    set({ dismissed: v });
  },
  openDialog(open) {
    // Closing while downloading keeps the download going; the status bar shows it.
    set(open ? { dialogOpen: true } : { dialogOpen: false, ...(get().phase === 'downloading' || get().phase === 'installing' ? {} : { phase: 'idle', error: null }) });
  },
}));

/** The release on an edition's update server: from the desktop updater when compiled in, else its latest.json. */
export async function editionRelease(updateUrl: string, opts: { fetcher?: typeof fetch; invoke?: (cmd: string) => Promise<unknown> } = {}): Promise<Release | null> {
  const folder = updateUrl.replace(/[^/]*$/, '');
  try {
    const call = opts.invoke ?? ((cmd: string) => invoke<unknown>(cmd));
    const u = await call('edition_update_check') as { version: string; notes?: string; date?: string } | null;
    return u ? { version: u.version, notes: u.notes, released: u.date, url: folder, install: 'edition' } : null;
  } catch { /* no updater in this build: read the file */ }
  try {
    const r = await (opts.fetcher ?? fetch)(updateUrl, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j || typeof j.version !== 'string') return null;
    return { version: j.version.replace(/^v/, ''), notes: typeof j.notes === 'string' ? j.notes : undefined, released: j.pub_date, url: folder };
  } catch { return null; }
}

/** The button that installs a version already downloaded: the app restarts for it, except on Linux, where the software installer opens. */
export const installLabel = (r: Pick<Release, 'installer'> | null | undefined): string => (r?.installer?.kind === 'deb' ? 'Install update' : 'Restart to update');

/** What "Automatic" and "Ask first" do on this computer, in a sentence (Settings, About). */
export function autoHint(auto: boolean, platform: string | undefined, name: string): string {
  if (!auto) return 'You are told about a new version and choose when to download and install it.';
  if (platform?.startsWith('macos')) return `A new version is downloaded in the background and installed when you restart or quit ${name}.`;
  if (platform?.startsWith('linux')) return 'A new version is downloaded in the background; you choose when your software installer installs it.';
  return `A new version is downloaded in the background and installed when you choose Restart to update. ${name} never restarts by itself.`;
}

/** "2 min ago", "3 h ago", "yesterday"…, for "Last checked". */
export function ago(at: number | null, now = Date.now()): string {
  if (!at) return 'never';
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
