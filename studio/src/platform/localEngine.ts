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
import { SERVERS } from './servers';

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;

/** The discovery ports the engine listens on (backend/engine.py PAIR_PORTS). */
export const LOCAL_PORTS: number[] = (env.VITE_LOCAL_ENGINE_PORTS ?? '47700,47701,47702')
  .split(',').map((p) => Number(p.trim())).filter((p) => Number.isInteger(p) && p > 0 && p < 65536);
export const DOWNLOAD_PAGE = SERVERS.downloadPage;
/** "Trouble connecting?": the guide, with the steps for each browser. */
export const LOCAL_HELP_URL = 'https://github.com/dineshrvl/devvy/blob/main/docs/guide/web-app-local.md#if-it-says-devvy-is-not-running';
const STORE_KEY = 'devvy-local-engine';
const POLL_MS = 1000;
const CHECK_MS = 15000;

export type LocalStatus = 'off' | 'checking' | 'connected' | 'offline';
/**
 * 'not-found': nothing answered on the discovery ports. 'blocked': the browser itself refused this
 * site access to apps on this computer (Local Network Access, Chrome 142 and later; Firefox 151).
 */
export type PairPhase = 'idle' | 'finding' | 'not-found' | 'blocked' | 'waiting' | 'allowed' | 'denied' | 'expired' | 'error';
/** The browser's "apps on this device" permission for this site (Local Network Access), when it says. */
export type LoopbackAccess = 'granted' | 'prompt' | 'denied' | 'unknown';
/** Which browser, for the steps to allow access: they differ. */
export type BrowserKind = 'chrome' | 'edge' | 'brave' | 'opera' | 'firefox' | 'safari' | 'other';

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
  /** Who started the engine that answered: 'vscode', 'desktop', 'manual' (backend/engine.py --owner). */
  owner: string | null;
  /** The browser's local network permission for this site, as last read. */
  access: LoopbackAccess;
  set(p: Partial<LocalState>): void;
}

export const useLocalEngine = create<LocalState>((set) => ({
  status: 'off', port: null, dialog: false, phase: 'idle', code: null, error: null, revoked: false, owner: null, access: 'unknown',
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

const ua = () => (typeof navigator !== 'undefined' ? navigator.userAgent : '');

/** The browser, from its user agent (Brave says so only through navigator.brave). */
export function browserKind(agent: string = ua(), brave: boolean = typeof navigator !== 'undefined' && 'brave' in navigator): BrowserKind {
  if (!browserSupported(agent)) return 'safari';
  if (/Firefox\//.test(agent)) return 'firefox';
  if (/Edg\//.test(agent)) return 'edge';
  if (/OPR\//.test(agent)) return 'opera';
  if (brave) return 'brave';
  if (/(Chrome|Chromium)\//.test(agent)) return 'chrome';
  return 'other';
}

/** Chromium's major version (Chrome, Edge, Brave, Opera, Arc), or 0. */
export function chromiumMajor(agent: string = ua()): number {
  const m = /(?:Chrome|Chromium)\/(\d+)/.exec(agent);
  return m ? Number(m[1]) : 0;
}

/**
 * Whether this browser may ask (or refuse) before a website reaches 127.0.0.1: Chromium 142 and
 * later (Local Network Access), Brave (its own localhost permission), Firefox 151 and later.
 */
export function browserGatesLoopback(agent: string = ua(), kind: BrowserKind = browserKind(agent)): boolean {
  if (kind === 'brave') return true;
  if (kind === 'firefox') { const m = /Firefox\/(\d+)/.exec(agent); return !!m && Number(m[1]) >= 151; }
  return chromiumMajor(agent) >= 142;
}

/**
 * The browser's permission for this site to reach apps on this computer. Chrome names it
 * 'loopback-network' (127.0.0.1); the older combined name 'local-network-access' is not queried:
 * Chrome's guide says it crashes the renderer of some older versions. 'unknown' when the browser
 * does not say (Firefox, Safari, older Chrome).
 */
export async function loopbackAccess(nav: { permissions?: Permissions } | undefined = typeof navigator !== 'undefined' ? navigator : undefined): Promise<LoopbackAccess> {
  if (!nav?.permissions?.query) return 'unknown';
  try {
    const s = await nav.permissions.query({ name: 'loopback-network' as PermissionName });
    return s.state === 'granted' || s.state === 'prompt' || s.state === 'denied' ? s.state : 'unknown';
  } catch { return 'unknown'; }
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
/** How long the first look waits: long enough for the user to answer the browser's own prompt. */
export const PROMPT_WAIT_MS = 60_000;
const QUICK_MS = 1500;

/**
 * Every request to the engine on this computer says it goes to the loopback address space
 * (Local Network Access): with the user's permission, Chrome then exempts http://127.0.0.1 from
 * mixed content checks. Browsers that do not know the option ignore it.
 */
const loopback = (init: RequestInit = {}): RequestInit => ({ ...init, targetAddressSpace: 'loopback' } as RequestInit);

/** A page served from this computer (development) is never asked about reaching it. */
const pageOnThisComputer = () => typeof location !== 'undefined' && /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(location.hostname);

/** blocked: the browser refused this site access to 127.0.0.1 (so "nothing answered" says nothing). */
export interface Found { port: number | null; owner: string | null; access: LoopbackAccess; blocked: boolean }

/**
 * Look for the engine on the discovery ports. The first request may make the browser ask the user
 * to let this site reach apps on this computer, and it waits for that answer (PROMPT_WAIT_MS)
 * unless the permission is already granted; once answered, the other ports are quick.
 */
export async function discoverEngine(f: Fetch = fetch, access: () => Promise<LoopbackAccess> = loopbackAccess): Promise<Found> {
  let state = await access();
  let first = true;
  for (const port of LOCAL_PORTS) {
    const wait = first && state !== 'granted' ? PROMPT_WAIT_MS : QUICK_MS;
    first = false;
    let threw = false;
    try {
      const r = await f(`${localUrl(port)}/api/pair/hello`, loopback({ signal: timeout(wait) }));
      const j = r.ok ? await r.json().catch(() => null) : null;
      if (j?.devvy === true) return { port, owner: typeof j.owner === 'string' ? j.owner : null, access: await access(), blocked: false };
    } catch { threw = true; /* not there, or the browser refused */ }
    // The browser refused: the user chose Block, or closed its question without Allow (the state is
    // still 'prompt' after a failed request to 127.0.0.1, which Chrome asks about before it
    // connects; a page on this computer itself is never asked). The other ports would fail the same way.
    state = await access();
    if (state === 'denied' || (state === 'prompt' && threw && !pageOnThisComputer())) return { port: null, owner: null, access: state, blocked: true };
  }
  return { port: null, owner: null, access: state, blocked: false };
}

/** The first discovery port where a Devvy engine answers, or null. */
export async function findEngine(f: Fetch = fetch): Promise<number | null> {
  return (await discoverEngine(f)).port;
}

/** Check the saved pairing: 'ok', 'revoked' (the engine no longer knows this token) or 'down'. */
export async function checkSaved(saved: Saved, f: Fetch = fetch): Promise<'ok' | 'revoked' | 'down'> {
  try {
    const r = await f(`${localUrl(saved.port)}/api/pair/me`, loopback({ headers: { [PAIR_HEADER]: saved.token }, signal: timeout(QUICK_MS) }));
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
export async function startPairing(f: Fetch = fetch, pollMs = POLL_MS, access: () => Promise<LoopbackAccess> = loopbackAccess): Promise<PairPhase> {
  const mine = ++attempt;
  const set = (p: Partial<LocalState>) => { if (mine === attempt) useLocalEngine.getState().set(p); };
  set({ phase: 'finding', code: null, error: null, revoked: false, owner: null });
  const found = await discoverEngine(f, async () => { const a = await access(); set({ access: a }); return a; });
  const port = found.port;
  if (port === null) {
    const phase: PairPhase = found.blocked ? 'blocked' : 'not-found';
    set({ phase });
    return phase;
  }
  set({ owner: found.owner });
  let req: { id: string; code: string; expires_in?: number };
  try {
    const r = await f(`${localUrl(port)}/api/pair/request`, loopback({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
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
      const r = await f(`${localUrl(port)}/api/pair/status/${encodeURIComponent(req.id)}`, loopback());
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
    try { await f(`${localUrl(saved.port)}/api/pair/me`, loopback({ method: 'DELETE', headers: { [PAIR_HEADER]: saved.token }, signal: timeout(2500) })); } catch { /* not running: forgotten here anyway */ }
  }
  save(null);
  pointAtHosted();
  useLocalEngine.getState().set({ status: 'off', port: null, phase: 'idle', code: null });
}

/** Open the "Use Devvy on this computer" dialog. */
export const openLocalDialog = () => useLocalEngine.getState().set({ dialog: true });
