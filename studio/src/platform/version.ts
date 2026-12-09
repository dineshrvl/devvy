/**
 * The app's version, and whether a newer one has been released. The website publishes
 * /releases/latest.json; the app checks it at most once a day and never blocks on it.
 *
 * A company edition with an `updateUrl` (edition.json) checks the company's own server instead: a
 * Tauri updater latest.json. A desktop build with the updater compiled in (src-tauri/src/updater.rs)
 * downloads, verifies and installs the update in the app; any other build links to the release folder.
 */
import { create } from 'zustand';
import { SITE_URL } from './hosted';
import { editionUpdateUrl } from './edition';

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

export interface Release { version: string; released?: string; notes?: string; url: string; /** Installs in the app (edition_update_install). */ install?: boolean }

/** -1, 0 or 1, comparing dotted numeric versions; anything after a '-' is ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const x = parts(a); const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

const KEY = 'devvy.update';
const DAY = 24 * 3600 * 1000;

interface UpdateState { available: Release | null; dismissed: string | null; check(force?: boolean): Promise<void>; install(): Promise<void>; dismiss(): void }

function saved(): { at?: number; release?: Release; dismissed?: string } {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}

export const useUpdate = create<UpdateState>((set, get) => ({
  available: null,
  dismissed: saved().dismissed ?? null,
  async check(force = false) {
    const s = saved();
    let release = s.release;
    if (editionUpdateUrl()) {
      // The company's own update server: checked at each start (it is on the company network).
      release = (await editionRelease(editionUpdateUrl()!)) ?? undefined;
    } else if (force || !s.at || Date.now() - s.at > DAY) {
      try {
        const r = await fetch(`${SITE_URL}/releases/latest.json`, { cache: 'no-store' });
        if (r.ok) {
          const j = await r.json();
          if (j && typeof j.version === 'string' && typeof j.url === 'string' && /^https:\/\//.test(j.url)) release = { version: j.version, released: j.released, notes: j.notes, url: j.url };
        }
      } catch { /* offline: try again next time */ }
      localStorage.setItem(KEY, JSON.stringify({ ...s, at: Date.now(), release }));
    }
    set({ available: release && compareVersions(release.version, APP_VERSION) > 0 ? release : null });
  },
  async install() {
    const core = await import('@tauri-apps/api/core');
    await core.invoke('edition_update_install');
  },
  dismiss() {
    const v = get().available?.version ?? null;
    localStorage.setItem(KEY, JSON.stringify({ ...saved(), dismissed: v }));
    set({ dismissed: v });
  },
}));

/** The release on an edition's update server: from the desktop updater when compiled in, else its latest.json. */
export async function editionRelease(updateUrl: string, opts: { fetcher?: typeof fetch; invoke?: (cmd: string) => Promise<unknown> } = {}): Promise<Release | null> {
  const folder = updateUrl.replace(/[^/]*$/, '');
  try {
    const invoke = opts.invoke ?? (async (cmd: string) => (await import('@tauri-apps/api/core')).invoke(cmd));
    const u = await invoke('edition_update_check') as { version: string; notes?: string; date?: string } | null;
    return u ? { version: u.version, notes: u.notes, released: u.date, url: folder, install: true } : null;
  } catch { /* no updater in this build: read the file */ }
  try {
    const r = await (opts.fetcher ?? fetch)(updateUrl, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j || typeof j.version !== 'string') return null;
    return { version: j.version.replace(/^v/, ''), notes: typeof j.notes === 'string' ? j.notes : undefined, released: j.pub_date, url: folder };
  } catch { return null; }
}
