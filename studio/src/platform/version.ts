/**
 * The app's version, and whether a newer one has been released. Checked at start and then at most
 * once a day (Settings, About, "Check for updates" checks now); never blocks the app.
 *
 * Where the answer comes from:
 * - The public desktop app: the latest GitHub release's update.json, read by the app itself
 *   (src-tauri/src/appupdate.rs; the page cannot read GitHub's downloads). It lists each platform's
 *   installer with its sha256, and "Update now" downloads, checks and runs it (docs/guide/install.md).
 * - A company edition with an `updateUrl` (edition.json): the company's own server, a Tauri updater
 *   latest.json. A build with the updater compiled in (src-tauri/src/updater.rs) installs in the app.
 * - Anything else: the website's /releases/latest.json, and a link to the release.
 */
import { create } from 'zustand';
import { SITE_URL } from './hosted';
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
  const r = parseRelease(o);
  if (!r) return null;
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

export type CheckResult = 'newer' | 'current' | 'failed';
export type Phase = 'idle' | 'downloading' | 'done' | 'error';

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
  check(force?: boolean): Promise<CheckResult>;
  install(): Promise<void>;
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
  try {
    const r = await fetch(`${SITE_URL}/releases/latest.json`, { cache: 'no-store' });
    return r.ok ? parseRelease(await r.json()) : undefined;
  } catch { return undefined; }
}

/** A newer release, unless the desktop app found no installer for this computer in it (a build may lack one). */
export const offered = (r: Release | null | undefined, current = APP_VERSION): Release | null =>
  r && !r.noInstaller && compareVersions(r.version, current) > 0 ? r : null;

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
    }
    return result;
  },
  async install() {
    const a = get().available;
    if (!a) return;
    if (a.install === 'edition') { await invoke('edition_update_install'); return; }
    if (a.install !== 'app' || get().phase === 'downloading') return;
    set({ phase: 'downloading', progress: { done: 0, total: a.installer?.size }, error: null, outcome: null });
    let stop: (() => void) | undefined;
    try {
      const { listen } = await import('@tauri-apps/api/event');
      stop = await listen<{ done: number; total?: number | null }>('app-update-progress', (e) => {
        if (get().phase === 'downloading') set({ progress: { done: e.payload.done, total: e.payload.total ?? undefined } });
      });
    } catch { /* no progress events: the bar stays indeterminate */ }
    try {
      const outcome = await invoke<Outcome>('app_update_install');
      set({ phase: 'done', outcome });
    } catch (e) {
      const m = message(e);
      set(/cancelled/i.test(m) ? { phase: 'idle', progress: null } : { phase: 'error', error: m, progress: null });
    } finally {
      stop?.();
    }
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
    set(open ? { dialogOpen: true } : { dialogOpen: false, ...(get().phase === 'downloading' ? {} : { phase: 'idle', error: null }) });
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
