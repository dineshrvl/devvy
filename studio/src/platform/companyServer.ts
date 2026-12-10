/**
 * The company server: a company's own Devvy backend in company server mode (backend/company/,
 * docs/guide/company-server.md). People sign in to it with the company's identity provider, and then
 *
 * - tools with a backend (onboarded tools: command, local http service, container) can run there
 *   instead of "This computer" (the local engine): "Where tools run", per device and per tool;
 * - their saved data (favourites, recent tools, collections, settings: platform/persist.ts items) is
 *   kept there for them, so it follows them to every device, if they agree on first sign-in.
 *
 * Where it is: Settings (this device), else the edition's `companyServer`, else (the web app built
 * with VITE_COMPANY_SERVER=1 and served by the company server) the page's own backend.
 *
 * Signing in:
 * - web app: the server's sign-in page; it sets an HttpOnly session cookie. Every request that
 *   changes something carries the session's CSRF token (X-Devvy-CSRF), added here to every fetch
 *   to the server's origin.
 * - desktop app and VS Code: a browser sign-in. The app shows a code, opens the server's page in the
 *   browser, the person allows it there, and the app gets a short-lived bearer token. The token is
 *   kept in the system keychain (state/secrets.ts putSecret, the same store as secret variables) and
 *   refreshed before it expires; Authorization: Bearer goes on requests to the server's origin only.
 *
 * Small on purpose (loaded with the app): the settings screen is shell/CompanyServer.tsx, lazy.
 */
import { backendUrl } from './api';
import { editionCompanyServer } from './edition';
import { HOSTED } from './hosted';
import { inHost, openExternal } from './host';
import { secretValues } from '~/core/secretValues';
import { deleteSecret, putSecret, secureAvailable } from '~/state/secrets';
import { companyConnected, companyMetBefore, connectCompany, disconnectCompany, type StoreItem } from './persist';

import { COMPANY_WEB, useCompany, readSettings, type CompanySettings, type CompanyUser, type CompanyAccess, type ToolsRunOn } from './companyState';

export { COMPANY_WEB, useCompany, readSettings };
export type { CompanySettings, CompanyUser, CompanyAccess, ToolsRunOn, CompanyStatus } from './companyState';

const TOKEN_ID = 'company.token';
const KEY = 'devvy-company';

/** Save this device's choices. */
export function saveSettings(p: Partial<CompanySettings>): void {
  const st = useCompany.getState();
  const next: CompanySettings = { url: st.url, where: st.where, perTool: st.perTool, sync: st.sync, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full or blocked */ }
  st.set(next);
}

export const cleanUrl = (u: string): string => {
  try {
    const x = new URL(u.trim());
    if (x.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(x.hostname)) return '';
    return x.origin;
  } catch { return ''; }
};

/** The company server's origin, or '' when there is none. */
export function companyUrl(): string {
  const s = useCompany.getState().url;
  if (s) return cleanUrl(s);
  const e = editionCompanyServer();
  if (e) return cleanUrl(e);
  if (COMPANY_WEB) return cleanUrl(backendUrl());
  return '';
}

/** The web app on the company server itself: tools always run there. */
export const onCompanyWeb = (): boolean => COMPANY_WEB || (HOSTED && !!companyUrl() && cleanUrl(backendUrl()) === companyUrl());

/** Where a tool runs on this device: its own choice, else the device's (the company web app: always the server). */
export function toolsRunOn(toolId?: string): ToolsRunOn {
  if (!companyUrl()) return 'local';
  if (onCompanyWeb()) return 'company';
  const st = useCompany.getState();
  return (toolId && st.perTool[toolId]) || st.where;
}

export function setToolRunsOn(toolId: string, where: ToolsRunOn | null): void {
  const perTool = { ...useCompany.getState().perTool };
  if (where) perTool[toolId] = where; else delete perTool[toolId];
  saveSettings({ perTool });
}

// ------------------------------------------------------------------------------------------ auth

interface Token { url: string; token: string; expires: number }
let token: Token | null = null;
let csrf: string | null = null;
const usesToken = () => !HOSTED || inHost();

function readToken(): Token | null {
  try {
    const raw = secretValues.get(TOKEN_ID);
    const t = raw ? JSON.parse(raw) : null;
    return t && typeof t.token === 'string' && typeof t.url === 'string' ? t : null;
  } catch { return null; }
}

function keepToken(t: Token | null) {
  token = t;
  try {
    // The system keychain when there is one; else this run only (signing in again next time).
    if (t && secureAvailable()) putSecret(TOKEN_ID, JSON.stringify(t));
    else if (!t && secretValues.has(TOKEN_ID)) deleteSecret(TOKEN_ID);
  } catch { /* kept in memory */ }
}

const originOf = (u: string) => { try { return new URL(u).origin; } catch { return ''; } };
const WRITE = /^(POST|PUT|PATCH|DELETE)$/i;

/** Headers the company server needs for this request: the bearer token, or the CSRF token on writes. */
export function companyHeaders(method = 'GET'): Record<string, string> {
  if (token && token.url === companyUrl()) return { Authorization: `Bearer ${token.token}` };
  if (csrf && WRITE.test(method)) return { 'X-Devvy-CSRF': csrf };
  return {};
}

/**
 * Every fetch to the company server's origin (tools, saved data, the server's own API) carries the
 * bearer token or the CSRF token; nothing goes anywhere else. Installed once.
 */
export function installCompanyAuth(): void {
  const f = globalThis.fetch as typeof fetch & { __devvyCompany?: boolean };
  if (!f || f.__devvyCompany) return;
  const base = f.bind(globalThis);
  const w = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const target = companyUrl();
    if (!target || originOf(url) !== target) return base(input, init);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const extra = companyHeaders(method);
    if (!Object.keys(extra).length) return base(input, { credentials: 'include', ...init });
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    for (const [k, v] of Object.entries(extra)) if (!headers.has(k)) headers.set(k, v);
    return base(input, { credentials: 'include', ...init, headers });
  }) as typeof fetch & { __devvyCompany?: boolean };
  w.__devvyCompany = true;
  globalThis.fetch = w;
}

/** A JSON call to the company server. Throws with the server's message; `status` on the error. */
export async function companyCall<T = any>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const url = companyUrl();
  if (!url) throw new Error('No company server is set up. Add its address in Settings › Where tools run.');
  installCompanyAuth();
  let r: Response;
  try {
    r = await fetch(`${url}/api${path}`, {
      method, signal, credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    const err = new Error('The company server did not answer. Check your network (or VPN) and try again.') as Error & { status?: number };
    err.status = 0;
    throw err;
  }
  if (r.status === 401) onSignedOut('Your sign-in to the company server ended. Sign in again.');
  if (!r.ok) {
    let msg = `The company server answered ${r.status}.`;
    let code: string | undefined;
    try {
      const j = await r.json();
      const d = j?.detail ?? j;
      if (typeof d === 'string') msg = d; else if (d?.message) { msg = d.message; code = d.code; }
    } catch { /* not JSON */ }
    const err = new Error(msg) as Error & { status?: number; code?: string };
    err.status = r.status; err.code = code;
    throw err;
  }
  return r.status === 204 ? (undefined as T) : r.json();
}

function onSignedOut(error: string | null) {
  const st = useCompany.getState();
  if (st.status !== 'signed-in') return;
  keepToken(null);
  csrf = null;
  disconnectCompany();
  st.set({ status: 'signed-out', user: null, access: null, error });
}

/** The key of this person's data on this server, for the first-meeting marks (persist.ts). */
export const syncKey = (user: CompanyUser) => `${companyUrl()}|${user.id}`;

/** Ask the server who is signed in; start keeping data in step when allowed. */
export async function refreshMe(): Promise<CompanyUser | null> {
  const st = useCompany.getState();
  try {
    const me = await companyCall<{ user: CompanyUser; access: CompanyAccess; csrf: string | null; kind: string }>('GET', '/company/me');
    csrf = me.csrf ?? null;
    st.set({ status: 'signed-in', user: me.user, access: me.access, error: null, code: null });
    void afterSignIn(me.user);
    return me.user;
  } catch (e) {
    const status = (e as { status?: number }).status;
    st.set({ status: status === 401 ? 'signed-out' : 'offline', user: status === 401 ? null : st.user, error: status === 401 || status === undefined ? null : (e as Error).message });
    return null;
  }
}

async function afterSignIn(user: CompanyUser): Promise<StoreItem[]> {
  const key = syncKey(user);
  const choice = useCompany.getState().sync[key];
  if (choice === undefined && !companyMetBefore(key)) { useCompany.getState().set({ askUpload: true }); return []; }
  if (choice === false) return [];
  return startSync(user);
}

/** Keep this device's saved data in step with the person's data on the server (persist.ts). */
export async function startSync(user: CompanyUser): Promise<StoreItem[]> {
  const { registerCollectionsSync } = await import('~/collections/sync');
  registerCollectionsSync();
  return connectCompany({
    get: async () => (await companyCall<{ items?: StoreItem[] }>('GET', '/studio/store')).items ?? [],
    put: async (items) => { await companyCall('POST', '/studio/store', { items }); },
  }, syncKey(user));
}

/** The first-sign-in question's answer: keep this device's data on the server (true), or not now. */
export async function answerUpload(upload: boolean): Promise<void> {
  const st = useCompany.getState();
  st.set({ askUpload: false });
  if (!st.user) return;
  saveSettings({ sync: { ...st.sync, [syncKey(st.user)]: upload } });
  if (upload) await startSync(st.user);
  else disconnectCompany();
}

/** Whether this device keeps the signed-in person's data on the server now. */
export const syncing = (): boolean => companyConnected();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let attempt = 0;

/**
 * Sign in. The web app goes to the server's sign-in page and comes back. The desktop app and VS Code
 * open it in the browser and wait for the person to allow this app there (the code shown in both).
 */
export async function signIn(client = inHost() ? 'vscode' : 'desktop'): Promise<boolean> {
  const url = companyUrl();
  const st = useCompany.getState();
  if (!url) { st.set({ error: 'Add the company server\'s address first.' }); return false; }
  if (!usesToken()) {
    const here = `${location.pathname}${location.search}${location.hash}`;
    window.location.assign(`${url}/api/company/auth/login?return=${encodeURIComponent(here)}`);
    return false;
  }
  const mine = ++attempt;
  st.set({ status: 'signing-in', error: null, code: null });
  try {
    const start = await companyCall<{ device_code: string; user_code: string; verification_uri_complete: string; interval: number; expires_in: number }>(
      'POST', '/company/auth/device', { client });
    st.set({ code: start.user_code });
    await openExternal(start.verification_uri_complete);
    const until = Date.now() + start.expires_in * 1000;
    let wait = Math.max(1, start.interval) * 1000;
    while (Date.now() < until && mine === attempt) {
      await sleep(wait);
      const r = await fetch(`${url}/api/company/auth/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device_code: start.device_code }) })
        .then((x) => x.json()).catch(() => ({ error: 'authorization_pending' }));
      if (r.access_token) {
        keepToken({ url, token: r.access_token, expires: Date.now() + r.expires_in * 1000 });
        scheduleRefresh();
        return (await refreshMe()) !== null;
      }
      if (r.error === 'slow_down') wait += 1000;
      else if (r.error !== 'authorization_pending') break;
    }
    if (mine === attempt) st.set({ status: 'signed-out', code: null, error: 'Sign-in was not completed. Try again.' });
    return false;
  } catch (e) {
    if (mine === attempt) st.set({ status: 'signed-out', code: null, error: (e as Error).message });
    return false;
  }
}

export function cancelSignIn(): void {
  attempt++;
  useCompany.getState().set({ status: 'signed-out', code: null });
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null;
/** Bearer tokens are short-lived: get a new one a few minutes before this one ends. */
function scheduleRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  if (!token) return;
  const due = Math.max(30_000, token.expires - Date.now() - 5 * 60_000);
  refreshTimer = setTimeout(() => { void refreshToken(); }, Math.min(due, 2 ** 31 - 1));
}

export async function refreshToken(): Promise<boolean> {
  if (!token) return false;
  try {
    const r = await companyCall<{ access_token: string; expires_in: number }>('POST', '/company/token/refresh');
    keepToken({ url: token.url, token: r.access_token, expires: Date.now() + r.expires_in * 1000 });
    scheduleRefresh();
    return true;
  } catch (e) {
    if ((e as { status?: number }).status === 0) { refreshTimer = setTimeout(() => { void refreshToken(); }, 60_000); }
    return false;
  }
}

/** Sign out on this device: the server forgets this session; the data on this device stays. */
export async function signOut(): Promise<void> {
  try { await companyCall('POST', '/company/logout'); } catch { /* signed out here all the same */ }
  const st = useCompany.getState();
  keepToken(null);
  csrf = null;
  disconnectCompany();
  st.set({ status: 'signed-out', user: null, access: null, error: null });
}

/** Remove everything the server keeps for this person (saved data, secrets, sessions), then sign out. */
export async function removeMyData(): Promise<void> {
  await companyCall('DELETE', '/company/me/data');
  const st = useCompany.getState();
  if (st.user) saveSettings({ sync: { ...st.sync, [syncKey(st.user)]: false } });
  keepToken(null);
  csrf = null;
  disconnectCompany();
  st.set({ status: 'signed-out', user: null, access: null, error: null });
}

/**
 * At start (app-main.tsx), after secret values are loaded: find the server, and whether this device
 * is signed in to it. Never blocks the app.
 */
export async function startCompany(): Promise<void> {
  const st = useCompany.getState();
  if (!companyUrl()) { st.set({ status: 'off' }); return; }
  installCompanyAuth();
  if (usesToken()) {
    const t = readToken();
    if (!t || t.url !== companyUrl()) { st.set({ status: 'signed-out' }); return; }
    token = t;
    if (t.expires < Date.now() + 60_000 && !(await refreshToken())) { keepToken(null); st.set({ status: 'signed-out' }); return; }
    scheduleRefresh();
  }
  st.set({ status: 'checking' });
  await refreshMe();
}

/** Tests only. */
export function resetCompanyForTests(): void {
  token = null; csrf = null; attempt++;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = null;
  useCompany.setState({ ...readSettings(), status: 'off', user: null, access: null, code: null, error: null, dialog: false, askUpload: false });
}
