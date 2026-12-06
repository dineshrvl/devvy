/**
 * The app's version, and whether a newer one has been released. The website publishes
 * /releases/latest.json; the app checks it at most once a day and never blocks on it.
 */
import { create } from 'zustand';
import { SITE_URL } from './hosted';

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

export interface Release { version: string; released?: string; notes?: string; url: string }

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

interface UpdateState { available: Release | null; dismissed: string | null; check(force?: boolean): Promise<void>; dismiss(): void }

function saved(): { at?: number; release?: Release; dismissed?: string } {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}

export const useUpdate = create<UpdateState>((set, get) => ({
  available: null,
  dismissed: saved().dismissed ?? null,
  async check(force = false) {
    const s = saved();
    let release = s.release;
    if (force || !s.at || Date.now() - s.at > DAY) {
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
  dismiss() {
    const v = get().available?.version ?? null;
    localStorage.setItem(KEY, JSON.stringify({ ...saved(), dismissed: v }));
    set({ dismissed: v });
  },
}));
