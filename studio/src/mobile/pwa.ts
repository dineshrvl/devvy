/**
 * The installable web app (PWA) side of the mobile edition: the service worker (public sw.js, built by
 * scripts/pwa.mjs), the browser's install prompt, keeping every tool for offline use, and files other
 * apps share into Devvy (the manifest's share_target: the service worker keeps them in a cache and
 * opens the app with ?share-target=1).
 */
import { create } from 'zustand';
import { keepFile } from './files';

interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

interface PwaState {
  installable: boolean;
  installed: boolean;
  offline: 'idle' | 'working' | 'done' | 'error';
  offlineProgress: number;
  set(p: Partial<PwaState>): void;
}
export const usePwa = create<PwaState>((set) => ({
  installable: false,
  installed: typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true),
  offline: 'idle', offlineProgress: 0,
  set: (p) => set(p),
}));

let deferred: BeforeInstallPromptEvent | null = null;
let started = false;

export function startPwa() {
  if (typeof window === 'undefined' || started) return;
  started = true;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BeforeInstallPromptEvent; usePwa.getState().set({ installable: true }); });
  window.addEventListener('appinstalled', () => { deferred = null; usePwa.getState().set({ installable: false, installed: true }); });
  // Only the mobile build ships a service worker; the web app tried with ?surface=mobile has none.
  if ('serviceWorker' in navigator && import.meta.env?.VITE_SURFACE === 'mobile' && !('__TAURI_INTERNALS__' in window)) {
    void navigator.serviceWorker.register(new URL('./sw.js', document.baseURI)).catch((e) => console.warn('[devvy] service worker', e));
  }
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  usePwa.getState().set({ installable: false, installed: outcome === 'accepted' });
  return outcome === 'accepted';
}

/** Fetch every file of the app (offline-manifest.json, written by the build) so every tool works offline. */
export async function keepAllOffline() {
  const st = usePwa.getState();
  st.set({ offline: 'working', offlineProgress: 0 });
  try {
    const list: string[] = await fetch(new URL('./offline-manifest.json', document.baseURI)).then((r) => r.json());
    const cache = await caches.open('devvy-assets');
    let done = 0;
    const queue = [...list];
    const worker = async () => {
      for (let url = queue.shift(); url; url = queue.shift()) {
        const abs = new URL(url, document.baseURI).toString();
        if (!(await cache.match(abs))) { try { await cache.add(abs); } catch { /* one file failed: keep going */ } }
        done++;
        usePwa.getState().set({ offlineProgress: done / list.length });
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    st.set({ offline: 'done', offlineProgress: 1 });
  } catch (e) {
    console.warn('[devvy] offline download', e);
    st.set({ offline: 'error' });
  }
}

/** Files shared into the app (the share target): moved from the service worker's cache into Files. Returns how many. */
export async function takeSharedFiles(): Promise<number> {
  const u = new URL(window.location.href);
  if (!u.searchParams.has('share-target')) return 0;
  u.searchParams.delete('share-target');
  window.history.replaceState(null, '', u.toString());
  if (typeof caches === 'undefined') return 0;
  try {
    const cache = await caches.open('devvy-share');
    const keys = await cache.keys();
    let n = 0;
    for (const req of keys) {
      const res = await cache.match(req);
      if (!res) continue;
      const name = decodeURIComponent(res.headers.get('x-devvy-name') ?? 'shared-file');
      await keepFile(await res.blob(), name, 'shared');
      await cache.delete(req);
      n++;
    }
    return n;
  } catch { return 0; }
}
