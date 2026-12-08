/**
 * The REST API Tester screen mounted in jsdom with the network stubbed: a request with scripts
 * and checks, where secrets end up, the auth types, the runner and the WebSocket / SSE mode.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { withoutSecrets } from '@/tabState';
import RestApiTester from '@/components/RestApiTester';
import { defaultState } from '@/api/rest-model';
import { saveCollection } from '@/api/rest-io';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('pre', { 'data-testid': 'editor' }, p.value ?? '');
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});
// jsdom has no Worker, so the sandbox is replaced by the same wrapped code run in this realm.
vi.mock('~/usertools/sandbox', async () => {
  const run = async (code: string, data: { input: string }) => {
    const logs: string[] = [];
    const con = { log: (...a: unknown[]) => logs.push(a.join(' ')), info: () => {}, warn: () => {}, error: () => {} };
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    try { return { ok: true, text: JSON.stringify(await new AsyncFunction('input', 'options', 'vars', 'console', code)(data.input, {}, {}, con)), json: true, logs }; }
    catch (e) { return { ok: false, error: String((e as Error).message), logs }; }
  };
  return { runUserCode: run };
});

let root: Root | null = null; let host: HTMLElement | null = null; let tabNow: any = null;
const wait = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const text = () => host!.textContent ?? '';
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(); };
const q = (sel: string) => host!.querySelector(sel);

let n = 0;
async function mount(data: Record<string, unknown>) {
  const tabId = `rest-${++n}`;
  function Wrap() {
    const [tabs, setTabs] = useState<any[]>([{ tabId, data }]);
    tabNow = tabs[0];
    return createElement(Tooltip.Provider, null, createElement('div', { style: { height: 800 } }, createElement(RestApiTester as any, { tab: tabs[0], setTabs })));
  }
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(Wrap)); });
  await wait();
}
let calls: any[] = [];
const proxy = (answer: (payload: any) => Record<string, unknown>) => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!String(url).includes('/api/studio/http/send')) return new Response('{}', { status: 200 });
    const payload = JSON.parse(String(init?.body)); calls.push(payload);
    const a = answer(payload);
    return new Response(JSON.stringify({ status: 200, status_text: 'OK', headers: [['content-type', 'application/json']], elapsed_ms: 7, size: 0, ...a, body: btoa(typeof a.body === 'string' ? a.body : JSON.stringify(a.body ?? {})) }), { status: 200 });
  }));
};

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); root = null; host = null; vi.unstubAllGlobals(); });

describe('REST API Tester screen', () => {
  it('sends with scripts, shows script tests and console output, and uses the cookie jar', async () => {
    proxy(() => ({ body: { id: 5 }, cookie_jar: 'env:default', cookies_sent: [], cookies_stored: [{ name: 'sid', value: 'x', domain: 'a.test', path: '/', action: 'added' }], cookies_rejected: [] }));
    await mount({ ...defaultState(), url: 'https://a.test/items', preScript: "pm.request.headers.set('X-Pre', '1');", postScript: "pm.test('has id', () => pm.expect(pm.response.json().id).to.equal(5)); console.log('done');",
      tests: [{ id: 't', type: 'status', target: '', expected: '201', enabled: true }] });
    await click(q('[data-testid="send-button"]'));
    await wait(80);
    expect(calls.length).toBe(1);
    expect(calls[0].headers['X-Pre']).toBe('1');
    expect(calls[0].cookie_jar).toBe('env:default');
    expect(calls[0].send_cookies).toBe(true);
    expect(text()).toContain('1/2 tests');
    expect(text()).toContain('has id');
    expect(text()).toMatch(/Console 1/);
    await click(button('Cookies 0'));
    expect(q('[data-testid="jar-report"]')?.textContent).toContain('stored sid (added)');
  });
  it('fills in the request when a curl command is pasted into the URL, as in Postman', async () => {
    proxy(() => ({ body: { ok: true } }));
    await mount({ ...defaultState() });
    const input = q('[data-testid="url-input"]') as HTMLInputElement;
    const paste = (txt: string) => {
      const ev = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'clipboardData', { value: { getData: () => txt } });
      return ev;
    };
    // A plain URL is pasted as usual.
    const plain = paste('https://a.test/x');
    await act(async () => { input.dispatchEvent(plain); });
    expect(plain.defaultPrevented).toBe(false);
    const ev = paste(`curl -X POST 'https://a.test/items?x=1' -H 'Content-Type: application/json' -H 'X-Trace: 7' --data '{"name":"pen"}'`);
    await act(async () => { input.dispatchEvent(ev); });
    await wait();
    expect(ev.defaultPrevented).toBe(true);
    expect((q('[data-testid="url-input"]') as HTMLInputElement).value).toBe('https://a.test/items?x=1');
    await click(q('[data-testid="send-button"]'));
    await wait(80);
    expect(calls.length).toBe(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers['X-Trace']).toBe('7');
    expect(JSON.stringify(calls[0])).toContain('pen');
  });
  it('keeps auth secrets and tokens out of what is stored', async () => {
    proxy((p) => (String(p.url).includes('/token') ? { body: { access_token: 'AT-SECRET', refresh_token: 'RT-SECRET', expires_in: 600 } } : { body: {} }));
    await mount({ ...defaultState(), url: 'https://a.test/x', authType: 'oauth2', authMeta: { ...defaultState().authMeta, tokenUrl: 'https://id.test/token', clientId: 'app', grant: 'client_credentials' } });
    await click(button('Auth on'));
    expect(text()).toContain('Client credentials');
    await click(q('[data-testid="get-token"]'));
    await wait(60);
    expect(tabNow.data.__secret.accessToken).toBe('AT-SECRET');
    expect(tabNow.data.__secret.tokenExpiresAt).toBeGreaterThan(Date.now());
    const stored = JSON.stringify(withoutSecrets(tabNow)) + JSON.stringify({ ...localStorage });
    expect(stored).not.toContain('AT-SECRET');
    expect(stored).not.toContain('RT-SECRET');
    await click(q('[data-testid="send-button"]'));
    await wait(60);
    expect(calls[calls.length - 1].headers.Authorization).toBe('Bearer AT-SECRET');
    expect(JSON.stringify({ ...localStorage })).not.toContain('AT-SECRET');
  });
  it('explains the redirect URI for the authorization-code grant and says NTLM is not supported', async () => {
    await mount({ ...defaultState(), url: 'https://a.test/x', authType: 'oauth2', authMeta: { ...defaultState().authMeta, grant: 'authorization_code' } });
    await click(button('Auth on'));
    expect(text()).toContain('Redirect URI');
    expect(text()).toContain('Register exactly this address');
    expect(text()).toContain('Use PKCE (S256)');
    expect((q('input[placeholder$="/oauth-callback.html"]') as HTMLInputElement)).toBeTruthy();
    await act(async () => { root?.unmount(); }); host?.remove();
    await mount({ ...defaultState(), url: 'https://a.test/x', authType: 'ntlm' });
    await click(button('Auth on'));
    expect(text()).toContain('NTLM (Windows integrated sign-in) is not supported');
    proxy(() => ({ body: {} }));
    await click(q('[data-testid="send-button"]'));
    expect(calls.length).toBe(0);
    expect(text()).toContain('NTLM is not supported');
  });
  it('runs a folder in the runner and offers the reports', async () => {
    proxy((p) => ({ status: String(p.url).endsWith('/b') ? 500 : 200, body: {} }));
    const req = (name: string) => ({ id: name, folderId: 'f', name, request: { ...defaultState(), name, bodyType: 'none' as const, url: `https://a.test/${name}`, tests: [{ id: 't', type: 'status' as const, target: '', expected: '200', enabled: true }] } });
    saveCollection({ folders: [{ id: 'f', name: 'Smoke' }], requests: [req('a'), req('b')] });
    await mount({ ...defaultState() });
    await click(q('[data-testid="open-runner"]'));
    expect(q('[data-testid="rest-runner"]')).toBeTruthy();
    await click(q('[data-testid="run-start"]'));
    await wait(120);
    expect(calls.map((c) => c.url)).toEqual(['https://a.test/a', 'https://a.test/b']);
    const results = q('[data-testid="run-results"]')!.textContent!;
    expect(results).toContain('1 failed test');
    expect(text()).toContain('1/2 tests passed');
    expect(button('JUnit XML')).toBeTruthy();
    expect(button('HTML')).toBeTruthy();
  });
  it('switches to the WebSocket / SSE client and back, and shows the Scripts tab', async () => {
    await mount({ ...defaultState(), url: 'https://a.test/x' });
    await click(button('Scripts'));
    expect(q('[data-testid="scripts-panel"]')).toBeTruthy();
    await click(button('Script API'));
    expect(text()).toContain('pm.collectionVariables');
    await click(button('WebSocket / SSE'));
    expect(q('[data-testid="send-button"]')).toBeNull();
    expect(tabNow.data.kind).toBe('realtime');
    expect(text()).toMatch(/Connect/);
    await click(button('HTTP'));
    expect(q('[data-testid="send-button"]')).toBeTruthy();
  });
  it('wraps the collection header so import, export and run stay reachable in a narrow sidebar', async () => {
    await mount({ ...defaultState(), url: 'https://a.test/x' });
    const head = q('[data-testid="rest-sidebar-head"]')!;
    expect(head.className).toContain('flex-wrap');
    expect(head.querySelector('[aria-label^="Import a file"]')).toBeTruthy();
  });
});
