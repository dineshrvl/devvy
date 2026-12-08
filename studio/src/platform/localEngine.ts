/**
 * "Use Devvy on this computer": the hosted web app (VITE_HOSTED=1) paired with the engine the
 * desktop app or the VS Code extension runs on the visitor's own computer. See
 * docs/guide/web-app-local.md and backend/pairing.py.
 *
 * Nothing here runs until the visitor asks for it: the page never probes the computer on its own,
 * except to check an engine it was already paired with.
 *
 * 1. Find the engine on its fixed discovery port (LOCAL_PORTS) with GET /api/pair/hello.
 * 2. POST /api/pair/request: the engine answers with a short code, and the desktop app (or VS Code)
 *    asks the user to allow this website, showing the same code.
 * 3. Poll GET /api/pair/status/<id> until the user answers; on Allow the token comes back once and
 *    is kept in localStorage for this origin, and only there (persist.ts never copies it to the
 *    engine's database).
 * 4. From then on, when the engine answers, backendUrl() is the engine and every request to it
 *    carries the token (platform/engine.ts installPairToken). When it does not answer, the app
 *    falls back to the public API for heavy tools and says "Devvy on this computer is not running".
 */
import { create } from 'zustand';
import { installPairToken, PAIR_HEADER } from './engine';
import { HOSTED, hostedBackendUrl } from './hosted';

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;

/** The discovery ports the engine listens on (backend/engine.py PAIR_PORTS). */
export const LOCAL_PORTS: number[] = (env.VITE_LOCAL_ENGINE_PORTS ?? '47700,47701,47702')
  .split(',').map((p) => Number(p.trim())).filter((p) => Number.isInteger(p) && p > 0 && p < 65536);
export const DOWNLOAD_PAGE = 'https://thedevvy.com/download/';
const STORE_KEY = 'devvy-local-engine';
const POLL_MS = 1000;
const CHECK_MS = 15000;

export type LocalStatus = 'off' | 'checking' | 'connected' | 'offline';
export type PairPhase = 'idle' | 'finding' | 'not-found' | 'waiting' | 'allowed' | 'denied' | 'expired' | 'error';

interface Saved { port: number; token: string; pairedAt: number }

interface LocalState {
  status: LocalStatus;
  port: number | null;
  /** The pairing dialog. */
  dialog: boolean;
  phase: PairPhase;
  code: string | null;
  error: string | null;
  /** Shown once after the engine said this website is no longer connected. */
  revoked: boolean;
  set(p: Partial<LocalState>): void;
}

export const useLocalEngine = create<LocalState>((set) => ({
  status: 'off', port: null, dialog: false, phase: 'idle', code: null, error: null, revoked: false,
  set: (p) => set(p),
}));

type Fetch = typeof fetch;
const g = globalThis as { __DEVVY_ENGINE__?: { url: string; key?: string }; __DEVVY_BACKEND_URL__?: string };
export const localUrl = (port: number) => `http://127.0.0.1:${port}`;

export function readSaved(): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
    return v && typeof v.token === 'string' && Number.isInteger(v.port) ? v : null;
  } catch { return null; }
}
function save(v: Saved | null) {
  try { if (v) localStorage.setItem(STORE_KEY, JSON.stringify(v)); else localStorage.removeItem(STORE_KEY); } catch { /* storage blocked */ }
}

/** Safari (and every browser on iOS) blocks http://127.0.0.1 from an https page: pairing cannot work there. */
export function browserSupported(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  if (/iPhone|iPad|iPod/.test(ua)) return false;
  const safari = /Safari\//.test(ua) && !/(Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS)\//.test(ua);
  return !safari;
}

/** True when tools should use the engine on this computer now. */
export const localEngineActive = (): boolean => useLocalEngine.getState().status === 'connected';
/** Hook: on the web app, without a connected engine on this computer (tools that need one say so). */
export function useWebOnly(): boolean {
  const status = useLocalEngine((s) => s.status);
  return HOSTED && status !== 'connected';
}

/** Point every tool at the engine on this computer, with the token on each request. */
function pointAtLocal(port: number, token: string) {
  const url = localUrl(port);
  g.__DEVVY_ENGINE__ = { url };
  g.__DEVVY_BACKEND_URL__ = url;
  installPairToken(url, token);
}

/** Back to the public API (heavy tools) or to no backend. */
function pointAtHosted() {
  if (g.__DEVVY_ENGINE__ && !g.__DEVVY_ENGINE__.key) delete g.__DEVVY_ENGINE__;
  g.__DEVVY_BACKEND_URL__ = hostedBackendUrl();
  installPairToken(null);
}

const timeout = (ms: number) => (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(ms) : undefined);

/** The first discovery port where a Devvy engine answers, or null. */
export async function findEngine(f: Fetch = fetch): Promise<number | null> {
  for (const port of LOCAL_PORTS) {
    try {
      const r = await f(`${localUrl(port)}/api/pair/hello`, { signal: timeout(1500) });
      if (r.ok && (await r.json())?.devvy === true) return port;
    } catch { /* not there */ }
  }
  return null;
}

/** Check the saved pairing: 'ok', 'revoked' (the engine no longer knows this token) or 'down'. */
export async function checkSaved(saved: Saved, f: Fetch = fetch): Promise<'ok' | 'revoked' | 'down'> {
  try {
    const r = await f(`${localUrl(saved.port)}/api/pair/me`, { headers: { [PAIR_HEADER]: saved.token }, signal: timeout(1500) });
    if (r.ok) return 'ok';
    return r.status === 401 || r.status === 403 ? 'revoked' : 'down';
  } catch { return 'down'; }
}

async function apply(f: Fetch): Promise<LocalStatus> {
  const saved = readSaved();
  const st = useLocalEngine.getState();
  if (!saved) { pointAtHosted(); st.set({ status: 'off', port: null }); return 'off'; }
  const verdict = await checkSaved(saved, f);
  if (verdict === 'ok') { pointAtLocal(saved.port, saved.token); st.set({ status: 'connected', port: saved.port }); return 'connected'; }
  if (verdict === 'revoked') { save(null); pointAtHosted(); st.set({ status: 'off', port: null, revoked: true }); return 'off'; }
  pointAtHosted();
  st.set({ status: 'offline', port: saved.port });
  return 'offline';
}

/**
 * At start, before the app loads (main.tsx): if this browser was paired, use the engine on this
 * computer when it answers. Tools read the backend address when they load, so this comes first.
 */
export async function prepareLocalEngine(f: Fetch = fetch): Promise<LocalStatus> {
  if (!HOSTED || !readSaved()) return 'off';
  useLocalEngine.getState().set({ status: 'checking' });
  return apply(f);
}

let watching: ReturnType<typeof setInterval> | null = null;
/** Follow the engine while the page is open: it can be closed and started again. */
export function watchLocalEngine(f: Fetch = fetch): void {
  if (!HOSTED || watching) return;
  watching = setInterval(() => {
    if (!readSaved()) return;
    const before = useLocalEngine.getState().status;
    void apply(f).then((now) => {
      // Tools that read the address when they loaded keep the old one: a reload brings them along.
      if (before === 'offline' && now === 'connected') useLocalEngine.getState().set({ error: null });
    });
  }, CHECK_MS);
}
export function stopWatching() { if (watching) clearInterval(watching); watching = null; }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let attempt = 0;

/**
 * Pair this browser with the engine on this computer. Resolves when the user has answered (or the
 * request ended); the dialog follows useLocalEngine's phase and code.
 */
export async function startPairing(f: Fetch = fetch, pollMs = POLL_MS): Promise<PairPhase> {
  const mine = ++attempt;
  const set = (p: Partial<LocalState>) => { if (mine === attempt) useLocalEngine.getState().set(p); };
  set({ phase: 'finding', code: null, error: null, revoked: false });
  const port = await findEngine(f);
  if (port === null) { set({ phase: 'not-found' }); return 'not-found'; }
  let req: { id: string; code: string; expires_in?: number };
  try {
    const r = await f(`${localUrl(port)}/api/pair/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { set({ phase: 'error', error: typeof j.detail === 'string' ? j.detail : `The engine said ${r.status}.` }); return 'error'; }
    req = j;
  } catch {
    set({ phase: 'error', error: 'Devvy on this computer did not answer. Is it still running?' });
    return 'error';
  }
  set({ phase: 'waiting', code: req.code });
  const until = Date.now() + ((req.expires_in ?? 120) + 5) * 1000;
  while (Date.now() < until) {
    if (mine !== attempt) return 'idle';
    await sleep(pollMs);
    let s: { state: string; token?: string };
    try {
      const r = await f(`${localUrl(port)}/api/pair/status/${encodeURIComponent(req.id)}`);
      if (!r.ok) { set({ phase: 'expired' }); return 'expired'; }
      s = await r.json();
    } catch { continue; }
    if (s.state === 'pending') continue;
    if (s.state === 'allowed' && s.token) {
      save({ port, token: s.token, pairedAt: Date.now() });
      pointAtLocal(port, s.token);
      set({ phase: 'allowed', status: 'connected', port });
      return 'allowed';
    }
    const phase: PairPhase = s.state === 'denied' ? 'denied' : 'expired';
    set({ phase });
    return phase;
  }
  set({ phase: 'expired' });
  return 'expired';
}

/** Stop waiting for an answer (the dialog was closed). */
export function cancelPairing() { attempt++; useLocalEngine.getState().set({ phase: 'idle', code: null }); }

/** "Disconnect": revoke this browser's token on the engine (if it answers) and forget it here. */
export async function disconnectLocal(f: Fetch = fetch): Promise<void> {
  const saved = readSaved();
  if (saved) {
    try { await f(`${localUrl(saved.port)}/api/pair/me`, { method: 'DELETE', headers: { [PAIR_HEADER]: saved.token }, signal: timeout(2500) }); } catch { /* not running: forgotten here anyway */ }
  }
  save(null);
  pointAtHosted();
  useLocalEngine.getState().set({ status: 'off', port: null, phase: 'idle', code: null });
}

/** Open the "Use Devvy on this computer" dialog. */
export const openLocalDialog = () => useLocalEngine.getState().set({ dialog: true });
