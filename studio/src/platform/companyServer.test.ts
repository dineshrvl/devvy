/** The company server on the client: where tools run, sign-in (device flow and cookie + CSRF), the token
 * in the keychain, keeping data in step with a mock server, offline, first-sign-in upload, sign-out. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const keychain = vi.hoisted(() => ({ available: true, put: [] as [string, string][], del: [] as string[] }));
vi.mock('~/state/secrets', async () => {
  const { secretValues } = await import('~/core/secretValues');
  return {
    secureAvailable: () => keychain.available,
    putSecret: (id: string, v: string) => { keychain.put.push([id, v]); secretValues.set(id, v); },
    deleteSecret: (id: string) => { keychain.del.push(id); secretValues.delete(id); },
  };
});
const opened = vi.hoisted(() => [] as string[]);
vi.mock('./host', async (orig) => ({ ...(await orig<typeof import('./host')>()), openExternal: async (u: string) => { opened.push(u); } }));

import { secretValues } from '~/core/secretValues';
import {
  answerUpload, cleanUrl, companyCall, installCompanyAuth, refreshMe, removeMyData, resetCompanyForTests, saveSettings, setToolRunsOn, signIn,
  signOut, startCompany, startSync, toolsRunOn, useCompany,
} from './companyServer';
import { changed, flush, resetPersistenceForTests, type StoreItem } from './persist';

const URL_ = 'https://devvy.corp';
interface Srv { db: Map<string, StoreItem>; token: string; polls: number; down: boolean; csrf: string | null; calls: { url: string; method: string; headers: Headers }[]; refreshed: number; deleted: boolean }
let srv: Srv;
let realFetch: typeof fetch;

function serve() {
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    srv.calls.push({ url, method, headers });
    if (!url.startsWith(URL_)) return new Response('{}', { status: 200 });
    const path = url.slice(URL_.length);
    const authed = headers.get('Authorization') === `Bearer ${srv.token}` || (srv.csrf !== null);
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (path === '/api/company/auth/device') return json({ device_code: 'dc', user_code: 'ABCD-EFGH', verification_uri_complete: `${URL_}/api/company/auth/device/verify?code=ABCD-EFGH`, interval: 0, expires_in: 60 });
    if (path === '/api/company/auth/token') return ++srv.polls < 2 ? json({ error: 'authorization_pending' }, 400) : json({ access_token: srv.token, expires_in: 3600, user: {} });
    if (!authed) return json({ detail: { message: 'Sign in', code: 'signin' } }, 401);
    if (path === '/api/company/me') return json({ user: { id: 'u1', email: 'alice@corp', name: 'Alice' }, access: { roles: ['everyone'], tools: ['*'], areas: [], admin: false }, csrf: srv.csrf, kind: srv.csrf ? 'cookie' : 'token' });
    if (path === '/api/company/token/refresh') { srv.refreshed++; srv.token = `T${srv.refreshed + 1}`; return json({ access_token: srv.token, expires_in: 3600 }); }
    if (path === '/api/company/logout') return json({ ok: true });
    if (path === '/api/company/me/data' && method === 'DELETE') { srv.deleted = true; srv.db.clear(); return json({ ok: true }); }
    if (path === '/api/studio/store') {
      if (srv.down) return json({ detail: 'down' }, 503);
      if (method === 'GET') return json({ items: [...srv.db.values()] });
      for (const it of JSON.parse(String(init!.body)).items as StoreItem[]) {
        const k = `${it.ns}/${it.key}`;
        if (!srv.db.has(k) || it.updated > srv.db.get(k)!.updated) srv.db.set(k, it);
      }
      return json({ saved: 1 });
    }
    return json({ detail: 'Not found' }, 404);
  });
  globalThis.fetch = f as unknown as typeof fetch;
}

beforeEach(() => {
  realFetch = globalThis.fetch;
  localStorage.clear();
  secretValues.clear();
  keychain.available = true; keychain.put = []; keychain.del = [];
  opened.length = 0;
  srv = { db: new Map(), token: 'T1', polls: 0, down: false, csrf: null, calls: [], refreshed: 0, deleted: false };
  resetPersistenceForTests();
  resetCompanyForTests();
  serve();
});
afterEach(() => { resetPersistenceForTests(); resetCompanyForTests(); globalThis.fetch = realFetch; });

describe('where tools run', () => {
  it('is this computer without a company server, and follows the device and per-tool choices', () => {
    expect(toolsRunOn('nms')).toBe('local');
    saveSettings({ url: URL_, where: 'company' });
    expect(toolsRunOn('nms')).toBe('company');
    setToolRunsOn('nms', 'local');
    expect(toolsRunOn('nms')).toBe('local');
    expect(toolsRunOn('other')).toBe('company');
    setToolRunsOn('nms', null);
    expect(toolsRunOn('nms')).toBe('company');
    // Saved on this device, never synced (persist.ts SKIP).
    expect(JSON.parse(localStorage.getItem('devvy-company')!).where).toBe('company');
  });

  it('accepts only https addresses (http for localhost)', () => {
    expect(cleanUrl('https://devvy.corp/some/path')).toBe('https://devvy.corp');
    expect(cleanUrl('http://devvy.corp')).toBe('');
    expect(cleanUrl('http://localhost:8000')).toBe('http://localhost:8000');
    expect(cleanUrl('nonsense')).toBe('');
  });
});

describe('signing in from the desktop app and VS Code', () => {
  it('opens the browser, waits for the person to allow it, keeps the token in the keychain, and asks before sending data', async () => {
    saveSettings({ url: URL_ });
    expect(await signIn('desktop')).toBe(true);
    expect(opened[0]).toBe(`${URL_}/api/company/auth/device/verify?code=ABCD-EFGH`);
    const st = useCompany.getState();
    expect(st.status).toBe('signed-in');
    expect(st.user?.email).toBe('alice@corp');
    expect(keychain.put[0][0]).toBe('company.token');
    expect(JSON.parse(keychain.put[0][1])).toMatchObject({ url: URL_, token: 'T1' });
    expect(st.askUpload).toBe(true);
  }, 15_000);

  it('sends the bearer token to the company server only', async () => {
    saveSettings({ url: URL_ });
    await signIn('vscode');
    installCompanyAuth();
    await fetch(`${URL_}/api/studio/pdf/merge`, { method: 'POST' });
    await fetch('https://elsewhere.test/x');
    const toServer = srv.calls.find((c) => c.url.endsWith('/pdf/merge'))!;
    const elsewhere = srv.calls.find((c) => c.url.startsWith('https://elsewhere'))!;
    expect(toServer.headers.get('Authorization')).toBe('Bearer T1');
    expect(elsewhere.headers.get('Authorization')).toBeNull();
  }, 15_000);

  it('uses the saved token at start, refreshing it when it is about to end', async () => {
    saveSettings({ url: URL_ });
    secretValues.set('company.token', JSON.stringify({ url: URL_, token: 'T1', expires: Date.now() + 30_000 }));
    await startCompany();
    expect(srv.refreshed).toBe(1);
    expect(useCompany.getState().status).toBe('signed-in');
    expect(JSON.parse(secretValues.get('company.token')!).token).toBe('T2');
  });

  it('a token for another server is not used', async () => {
    saveSettings({ url: URL_ });
    secretValues.set('company.token', JSON.stringify({ url: 'https://other.corp', token: 'T1', expires: Date.now() + 3600_000 }));
    await startCompany();
    expect(useCompany.getState().status).toBe('signed-out');
  });

  it('a 401 signs this device out', async () => {
    saveSettings({ url: URL_ });
    await signIn();
    srv.token = 'changed-on-the-server';
    await expect(companyCall('GET', '/company/me')).rejects.toThrow();
    expect(useCompany.getState().status).toBe('signed-out');
    expect(keychain.del).toContain('company.token');
  }, 15_000);
});

describe('the web app on the company server (cookie session)', () => {
  it('adds the CSRF token to requests that change something', async () => {
    saveSettings({ url: URL_ });
    srv.csrf = 'csrf-1';
    await refreshMe();
    installCompanyAuth();
    await fetch(`${URL_}/api/studio/store`, { method: 'POST', body: '{"items":[]}' });
    await fetch(`${URL_}/api/studio/store`);
    const [post, get] = srv.calls.filter((c) => c.url.endsWith('/api/studio/store')).slice(-2);
    expect(post.headers.get('X-Devvy-CSRF')).toBe('csrf-1');
    expect(get.headers.get('X-Devvy-CSRF')).toBeNull();
  });
});

describe('keeping data on the server', () => {
  async function signedIn() {
    saveSettings({ url: URL_ });
    srv.csrf = 'c';
    await refreshMe();
  }

  it('first sign-in: uploads this device\'s data only when the person agrees, then keeps it in step', async () => {
    localStorage.setItem('devvy-studio-v2', '{"state":{"favorites":["json-formatter"]}}');
    await signedIn();
    expect(useCompany.getState().askUpload).toBe(true);
    expect(srv.db.size).toBe(0);
    await answerUpload(true);
    expect(srv.db.get('ls/devvy-studio-v2')?.value).toContain('json-formatter');
    // The device's own choices and credentials never go.
    expect([...srv.db.keys()].some((k) => k.includes('devvy-company'))).toBe(false);
    localStorage.setItem('devvy:rest:history', '[1]');
    await flush();
    await new Promise((r) => setTimeout(r, 450));
    expect(srv.db.get('ls/devvy:rest:history')?.value).toBe('[1]');
    // Next start on this device: no question again.
    resetCompanyForTests();
    await refreshMe();
    expect(useCompany.getState().askUpload).toBe(false);
  });

  it('"not now" keeps this device\'s data here', async () => {
    localStorage.setItem('devvy-studio-v2', '{"state":{"favorites":["a"]}}');
    await signedIn();
    await answerUpload(false);
    expect(srv.db.size).toBe(0);
    resetCompanyForTests();
    await refreshMe();
    expect(useCompany.getState().askUpload).toBe(false);
    expect(srv.db.size).toBe(0);
  });

  it('takes newer data from the server, and works offline from this device\'s copy', async () => {
    srv.db.set('ls/devvy:rest:collection', { ns: 'ls', key: 'devvy:rest:collection', value: '{"requests":[1]}', updated: Date.now() + 1000 });
    localStorage.setItem('devvy:regex:state', '{"p":"a"}');
    await signedIn();
    srv.down = true;
    expect(await answerUpload(true)).toBeUndefined();
    // Offline: nothing lost, nothing applied yet.
    expect(localStorage.getItem('devvy:regex:state')).toBe('{"p":"a"}');
    expect(localStorage.getItem('devvy:rest:collection')).toBeNull();
    srv.down = false;
    const user = useCompany.getState().user!;
    const applied = await startSync(user);
    expect(applied.map((a) => a.key)).toContain('devvy:rest:collection');
    expect(localStorage.getItem('devvy:rest:collection')).toBe('{"requests":[1]}');
    expect(srv.db.get('ls/devvy:regex:state')?.value).toBe('{"p":"a"}');
  });

  it('signing out stops sending; removing my data clears the server and signs out', async () => {
    await signedIn();
    await answerUpload(true);
    await signOut();
    expect(useCompany.getState().status).toBe('signed-out');
    localStorage.setItem('devvy:rest:history', '[2]');
    changed('ls', 'devvy:rest:history', '[2]');
    await flush();
    expect(srv.db.has('ls/devvy:rest:history')).toBe(false);
    await signedIn();
    await removeMyData();
    expect(srv.deleted).toBe(true);
    expect(useCompany.getState().status).toBe('signed-out');
  });
});
