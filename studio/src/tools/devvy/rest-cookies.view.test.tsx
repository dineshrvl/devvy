/** The Cookies manager of the REST API Tester mounted in jsdom, with the backend stubbed by an in-memory jar. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import RestCookies from '@/api/RestCookies';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('pre', null, p.value ?? '');
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});

let root: Root | null = null;
let host: HTMLElement | null = null;
const wait = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const text = () => host!.textContent ?? '';
const byLabel = (label: string) => [...document.querySelectorAll('button, input')].find((b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label) as HTMLElement | undefined;
const click = async (el: Element | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(); };
const type = async (label: string, value: string) => {
  const el = byLabel(label) as HTMLInputElement; expect(el).toBeTruthy();
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};

type Wire = Record<string, any>;
let store: Wire[] = [];
let calls: { method: string; url: string; body: any }[] = [];
let mode: 'ok' | 'old' | 'offline' = 'ok';
const wire = (p: Wire): Wire => ({ value: 'v', host_only: true, path: '/', expires: null, secure: false, http_only: false, same_site: '', created: '2026-01-01T00:00:00Z', ...p });
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
function network() {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: any, init?: RequestInit) => {
    const url = new URL(String(input)); const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url: url.pathname + url.search, body });
    if (mode === 'offline') throw new TypeError('Failed to fetch');
    if (!url.pathname.endsWith('/http/cookies')) return json({});
    if (mode === 'old') return json({ detail: 'Not Found' }, 404);
    const q = url.searchParams;
    if (method === 'GET') return json({ jar: q.get('jar'), count: store.length, cookies: store });
    if (method === 'PUT') {
      const { jar: _jar, replace, ...c } = body;
      if (!c.name) return json({ detail: 'Give the cookie a name.' }, 400);
      const same = (a: Wire, b: Wire) => a.name === b.name && a.domain === b.domain && a.path === b.path;
      store = store.filter((x) => !same(x, c) && !(replace && same(x, replace)));
      store.push(wire(c));
      return json({ action: 'added', cookie: wire(c) });
    }
    const before = store.length;
    store = store.filter((x) => !((!q.get('domain') || x.domain === q.get('domain')) && (!q.get('name') || x.name === q.get('name')) && (!q.get('path') || x.path === q.get('path'))));
    return json({ removed: before - store.length });
  }));
}
async function mount(props: Record<string, unknown> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(Tooltip.Provider, null, createElement(RestCookies as any, { jar: 'env:e1', envName: 'Staging', ...props }))); });
  await wait();
}

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  (Element.prototype as any).hasPointerCapture ??= () => false;
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
beforeEach(() => {
  localStorage.clear(); mode = 'ok';
  store = [wire({ name: 'sid', value: 'top-secret-value', domain: 'api.test', secure: true, http_only: true, same_site: 'Lax' }), wire({ name: 'old', domain: 'api.test', path: '/v1', expires: '2020-01-01T00:00:00Z' }),
    wire({ name: 'theme', value: 'dark', domain: 'shop.test', host_only: false })];
  network();
});
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); root = null; host = null; vi.unstubAllGlobals(); });

describe('Cookies manager', () => {
  it('lists the jar by domain, marks expired cookies and hides values until asked', async () => {
    await mount({ url: 'https://api.test/v1/users' });
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/studio/http/cookies?jar=env%3Ae1' });
    expect([...document.querySelectorAll('[data-testid="cookie-domain"]')].map((s) => s.querySelector('button')!.textContent)).toEqual(['api.test2', 'shop.test1']);
    expect(document.querySelector('[data-testid="cookie-count"]')!.textContent).toBe('3 cookies, 1 expired');
    expect(text()).toContain('Staging');
    expect(text()).toContain('Expired');
    expect(text()).toContain('HttpOnly');
    expect(text()).toContain('SameSite Lax');
    expect(text()).toContain('Subdomains');
    expect(text()).not.toContain('top-secret-value');
    expect(document.querySelector('[data-testid="cookie-preview"]')!.textContent).toContain('with the next request: sid');
    await click(byLabel('Show the value of sid'));
    expect(text()).toContain('top-secret-value');
    expect(text()).toMatch(/kept in the Devvy backend's memory/);
    expect(text()).toMatch(/not written to this device's storage/);
    expect(JSON.stringify({ ...localStorage })).not.toContain('top-secret-value');
  });

  it('searches', async () => {
    await mount();
    await type('Search cookies', 'theme');
    expect(document.querySelectorAll('[data-testid="cookie-row"]')).toHaveLength(1);
    await type('Search cookies', 'nothing-here');
    expect(text()).toContain('No cookie matches "nothing-here".');
  });

  it('adds a cookie after checking it', async () => {
    await mount();
    await click(byLabel('Add'));
    await click(byLabel('Add cookie'));
    expect(text()).toContain('Give the cookie a name.');
    expect(text()).toContain('Give the cookie a domain');
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    await type('Name', 'token');
    await type('Domain', 'https://New.Test/login');
    await type('Value', 'abc123');
    await click(byLabel('Add cookie'));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body).toEqual({ jar: 'env:e1', name: 'token', value: 'abc123', domain: 'new.test', path: '/', expires: null, secure: false, http_only: false, same_site: '', host_only: true });
    expect(document.querySelector('[data-testid="cookie-form"]')).toBeNull();
    expect(text()).toContain('new.test');
    expect(document.querySelector('[data-testid="cookie-count"]')!.textContent).toContain('4 cookies');
  });

  it('edits a cookie and tells the backend which one it replaces when the path changes', async () => {
    await mount();
    await click(byLabel('Edit theme'));
    expect((byLabel('Value') as HTMLInputElement).value).toBe('dark');
    await type('Value', 'light');
    await type('Path', '/shop');
    await click(byLabel('At a date and time'));
    await type('Expires at', '2031-05-06T07:08:09');
    await click(byLabel('Save changes'));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body).toMatchObject({ name: 'theme', value: 'light', domain: 'shop.test', path: '/shop', host_only: false, replace: { name: 'theme', domain: 'shop.test', path: '/' } });
    expect(put.body.expires).toBe(new Date('2031-05-06T07:08:09').toISOString().replace('.000Z', 'Z'));
    expect(store.filter((c) => c.name === 'theme')).toHaveLength(1);
  });

  it('deletes one cookie, a domain after confirming, and everything after confirming', async () => {
    await mount();
    await click(byLabel('Delete old'));
    expect(calls.at(-2)).toMatchObject({ method: 'DELETE', url: '/api/studio/http/cookies?jar=env%3Ae1&name=old&domain=api.test&path=%2Fv1' });
    expect(document.querySelectorAll('[data-testid="cookie-row"]')).toHaveLength(2);

    await click(byLabel('Delete the cookies of api.test'));
    expect(document.body.textContent).toContain('Delete the cookies of api.test?');
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
    await click(byLabel('Delete cookies'));
    expect(calls.filter((c) => c.method === 'DELETE').at(-1)!.url).toBe('/api/studio/http/cookies?jar=env%3Ae1&domain=api.test');
    expect(document.querySelectorAll('[data-testid="cookie-row"]')).toHaveLength(1);

    await click(byLabel('Delete all cookies'));
    expect(document.body.textContent).toContain('Delete every cookie in this jar?');
    await click(byLabel('Cancel'));
    expect(document.querySelectorAll('[data-testid="cookie-row"]')).toHaveLength(1);
    await click(byLabel('Delete all cookies'));
    await click(byLabel('Delete all'));
    expect(calls.filter((c) => c.method === 'DELETE').at(-1)!.url).toBe('/api/studio/http/cookies?jar=env%3Ae1');
    expect(text()).toContain('No cookies yet');
  });

  it('refreshes, and reads the other jar when the environment changes', async () => {
    await mount();
    store.push(wire({ name: 'fresh', domain: 'api.test' }));
    await click(byLabel('Refresh'));
    expect(document.querySelectorAll('[data-testid="cookie-row"]')).toHaveLength(4);
    await act(async () => { root!.render(createElement(Tooltip.Provider, null, createElement(RestCookies as any, { jar: 'default', envName: '' }))); });
    await wait();
    expect(calls.at(-1)!.url).toBe('/api/studio/http/cookies?jar=default');
    expect(text()).toContain('No environment');
  });

  it('says so when the backend needs a restart, and when it is off', async () => {
    mode = 'old';
    const onClose = vi.fn();
    await mount({ onClose });
    expect(text()).toContain('Restart the Devvy backend to load the cookie jar');
    expect(byLabel('Add')).toBeUndefined();
    mode = 'ok';
    await click(byLabel('Try again'));
    expect(document.querySelectorAll('[data-testid="cookie-row"]')).toHaveLength(3);
    await click(byLabel('Close'));
    expect(onClose).toHaveBeenCalled();
    mode = 'offline';
    await click(byLabel('Refresh'));
    expect(text()).toContain('The Devvy backend is not running');
    expect(document.querySelectorAll('[data-testid="cookie-row"]')).toHaveLength(0);
  });
});
