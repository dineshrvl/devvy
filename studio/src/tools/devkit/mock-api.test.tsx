import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import { findEntry } from '~/core/registry';
import { useStore } from '~/state/store';
import {
  EXAMPLE, MOCK_SERVER, bodyWarning, curlFor, draftProblems, endpointFromExchange, exampleUrl, expiryFromChoice, findEndpoint, hosted,
  loadHosted, local, matchPath, newEndpoint, pathError, saveHosted, setPendingEndpoint, textToHeaders, headersToText, timeLeft, type HostedMock,
} from './_mockApi';

vi.setConfig({ testTimeout: 30000 });

const EPS = [
  newEndpoint({ path: '/users' }),
  newEndpoint({ path: '/users/me' }),
  newEndpoint({ path: '/users/:id' }),
  newEndpoint({ method: 'POST', path: '/users' }),
  newEndpoint({ method: 'ANY', path: '/files/*' }),
  newEndpoint({ method: 'DELETE', path: '/users/:id' }),
];

describe('mock api paths', () => {
  it('accepts literals, :params and a final *, and refuses the rest', () => {
    for (const ok of ['/', '/users', '/users/:id', '/a/b-c_d.e~f', '/files/*', '/v1/:org/:repo/*']) expect(pathError(ok), ok).toBe('');
    for (const bad of ['users', '/a/../b', '/a/./b', '/*/x', '/:1x', '/:id/:id', '/a b', '/<x>', '/' + 'x/'.repeat(21)]) expect(pathError(bad), bad).not.toBe('');
  });

  it('matches like the server: literals before params before *, then a named method before ANY', () => {
    expect(matchPath('/users/:id', '/users/42/')).toEqual({ id: '42' });
    expect(matchPath('/users/:id', '/users')).toBeNull();
    expect(matchPath('/files/*', '/files/a/b')).toEqual({ '*': 'a/b' });
    expect(findEndpoint(EPS, 'GET', '/users/me').index).toBe(1);
    expect(findEndpoint(EPS, 'GET', '/users/7')).toMatchObject({ index: 2, params: { id: '7' } });
    expect(findEndpoint(EPS, 'POST', '/users').index).toBe(3);
    expect(findEndpoint(EPS, 'PATCH', '/files/x').index).toBe(4);
    expect(findEndpoint(EPS, 'HEAD', '/users').index).toBe(0);
    const miss = findEndpoint(EPS, 'PUT', '/users/7');
    expect(miss.index).toBe(-1);
    expect(miss.allowed.sort()).toEqual(['DELETE', 'GET']);
    expect(findEndpoint(EPS, 'GET', '/nope')).toMatchObject({ index: -1, allowed: [] });
  });
});

describe('mock api checks', () => {
  it('passes the example and catches problems before saving', () => {
    expect(draftProblems(EXAMPLE, 'local')).toEqual([]);
    expect(draftProblems(EXAMPLE, 'hosted')).toEqual([]);
    const big = { name: 'x', endpoints: [newEndpoint({ body: 'x'.repeat(65 * 1024) })] };
    expect(draftProblems(big, 'local')).toEqual([]);
    expect(draftProblems(big, 'hosted').join()).toMatch(/over 64 KB/);
    const many = { name: 'x', endpoints: Array.from({ length: 21 }, (_, i) => newEndpoint({ path: `/p${i}` })) };
    expect(draftProblems(many, 'hosted').join()).toMatch(/at most 20 endpoints/);
    const cookie = { name: 'x', endpoints: [newEndpoint({ headers: { 'Set-Cookie': 'a=b' } })] };
    expect(draftProblems(cookie, 'local')).toEqual([]);
    expect(draftProblems(cookie, 'hosted').join()).toMatch(/not allowed on a shareable mock/);
    const bad = { name: '', endpoints: [newEndpoint({ status: 99, headers: { 'Content-Type': 'text/html' }, delay_ms: 99_999 }), newEndpoint()] };
    const p = draftProblems(bad, 'local').join('\n');
    expect(p).toMatch(/Give the mock a name/);
    expect(p).toMatch(/between 200 and 599/);
    expect(p).toMatch(/set by the mock server/);
    expect(p).toMatch(/delay/);
    expect(p).toMatch(/listed twice/);
  });

  it('warns about a JSON body that does not parse, templates aside', () => {
    expect(bodyWarning(newEndpoint({ body: '{"id": {{params.id}}}' }))).toBe('');
    expect(bodyWarning(newEndpoint({ body: '{"id": ' }))).toMatch(/not valid JSON/);
    expect(bodyWarning(newEndpoint({ content_type: 'text', body: '{' }))).toBe('');
  });

  it('reads and writes headers as lines', () => {
    expect(textToHeaders('X-A: 1\nbad line\n X-B :  two words \n')).toEqual({ 'X-A': '1', 'X-B': 'two words' });
    expect(headersToText({ 'X-A': '1', 'X-B': '2' })).toBe('X-A: 1\nX-B: 2');
  });
});

describe('mock api helpers', () => {
  it('builds example addresses and curl commands', () => {
    const ep = newEndpoint({ method: 'POST', path: '/users/:id/files/*' });
    expect(exampleUrl('http://127.0.0.1:9/api/studio/mock/abc/', ep)).toBe('http://127.0.0.1:9/api/studio/mock/abc/users/1/files/example');
    expect(curlFor('https://x/y', ep)).toBe(`curl -i -X POST 'https://x/y' -H 'Content-Type: application/json' -d '{"name": "Ann"}'`);
    expect(curlFor('https://x/y', newEndpoint())).toBe(`curl -i 'https://x/y'`);
  });

  it('turns a response from the API client into an endpoint', () => {
    const ep = endpointFromExchange({ method: 'get', url: 'https://api.example.com/v1/users/42?x=1', status: 200,
      headers: [['Content-Type', 'application/json'], ['X-Total', '3'], ['Set-Cookie', 's=1'], ['Access-Control-Allow-Origin', '*']], body: '{"id":42}' });
    expect(ep).toMatchObject({ method: 'GET', path: '/v1/users/42', status: 200, content_type: 'json', body: '{"id":42}', headers: { 'X-Total': '3' } });
    expect(endpointFromExchange({ method: 'DELETE', url: '{{base}}/items/{{id}}', status: 204, body: 'x' })).toMatchObject({ path: '/items/:id', status: 204, body: '' });
    expect(endpointFromExchange({ method: 'BREW', url: 'not a url', status: 101, headers: [['content-type', 'text/html']], body: '<p>' })).toMatchObject({ method: 'GET', status: 200, content_type: 'text' });
  });

  it('works out expiry times', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(expiryFromChoice('', now)).toBeNull();
    expect(expiryFromChoice('60', now)).toBe('2026-01-01T01:00:00Z');
    expect(timeLeft(null, now)).toBe('No expiry');
    expect(timeLeft('2026-01-01T00:20:00Z', now)).toBe('Expires in 20 min');
    expect(timeLeft('2026-01-02T00:00:00Z', now)).toBe('Expires in 24 h');
    expect(timeLeft('2026-01-08T00:00:00Z', now)).toBe('Expires in 7 days');
    expect(timeLeft('2025-12-31T00:00:00Z', now)).toBe('Expired');
  });
});

describe('mock api clients', () => {
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

  it('creates, updates and deletes a shareable mock with its token', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: 'abc', url: `${MOCK_SERVER}/mock/abc`, token: 't0k', name: 'X', endpoints: [], expires_at: '2030-01-01T00:00:00Z' }), { status: 201 });
    }));
    const m = await hosted.create({ name: ' X ', endpoints: [newEndpoint({ path: 'users//:id/' })] }, '60') as HostedMock;
    expect(calls[0].url).toBe(`${MOCK_SERVER}/api/licensing/mocks`);
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ name: 'X', expires_in_minutes: 60, endpoints: [{ path: '/users/:id' }] });
    expect(new Headers(calls[0].init.headers).get('authorization')).toBeNull();
    await hosted.update(m, { name: 'X', endpoints: [] }, '');
    expect(calls[1].init.method).toBe('PUT');
    expect(new Headers(calls[1].init.headers).get('authorization')).toBe('Bearer t0k');
    expect(JSON.parse(String(calls[1].init.body))).not.toHaveProperty('expires_in_minutes');
    await hosted.remove(m);
    expect(calls[2]).toMatchObject({ url: `${MOCK_SERVER}/api/licensing/mocks/abc`, init: { method: 'DELETE' } });
    saveHosted([m]);
    expect(loadHosted()[0].token).toBe('t0k');
  });

  it('passes the server\'s reason on', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: 'Too many mocks.' }), { status: 429 })));
    await expect(hosted.create(EXAMPLE, '60')).rejects.toThrow('Too many mocks.');
  });

  it('keeps local mocks on the engine', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      return new Response(JSON.stringify({ mocks: [] }), { status: 200 });
    }));
    await local.list();
    await local.create(EXAMPLE, true, null);
    await local.remove('0123456789abcdef0123');
    expect(calls.map((c) => c.replace(/^(\w+) .*?\/api/, '$1 /api'))).toEqual([
      'GET /api/studio/mock/_manage/mocks', 'POST /api/studio/mock/_manage/mocks', 'DELETE /api/studio/mock/_manage/mocks/0123456789abcdef0123']);
  });
});

describe('mock api screen', () => {
  let root: Root | null = null, host: HTMLDivElement;
  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  });
  afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); vi.unstubAllGlobals(); localStorage.clear(); });

  async function mount() {
    const View = (await findEntry('mock-api')!.tool.view!()).default as ComponentType<ToolViewProps>;
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><View tabId="t1" fullscreen={false} /></Tooltip.Provider>); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    return host;
  }
  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

  it('publishes a shareable mock and shows its address', async () => {
    useStore.setState({ backendUp: false });
    const posted: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      posted.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ id: 'abcd', url: 'https://api.thedevvy.com/mock/abcd', token: 'tok', name: 'Users API', endpoints: [], expires_at: new Date(Date.now() + 7 * 864e5).toISOString() }), { status: 201 });
    }));
    const el = await mount();
    expect(el.textContent).toContain('Make a fake API');
    await act(async () => { button(el, 'Start from an example').click(); });
    expect(el.querySelectorAll('[data-testid="mock-endpoint"]').length).toBe(4);
    // The backend is off, so the new mock is a shareable one.
    expect(el.textContent).toContain('anyone with the link can call it');
    await act(async () => { (el.querySelector('[data-testid="mock-save"]') as HTMLButtonElement).click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(posted[0]).toMatchObject({ name: 'Users API', expires_in_minutes: 10080 });
    expect(el.querySelector('[data-testid="mock-base"]')?.textContent).toBe('https://api.thedevvy.com/mock/abcd');
    expect(el.querySelectorAll('[data-testid="mock-item"]').length).toBe(1);
    expect(loadHosted()[0].token).toBe('tok');
    expect(el.textContent).toContain('for example https://api.thedevvy.com/mock/abcd/users.');
    // An endpoint whose path cannot be called is not used as the example.
    const path = el.querySelector('input[aria-label="Path"]') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(path, 'users no slash');
      path.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(el.textContent).toContain('A path starts with /.');
    expect(el.textContent).toContain('for example https://api.thedevvy.com/mock/abcd/users/1.');
  });

  it('opens with a response handed over from the API client', async () => {
    useStore.setState({ backendUp: false });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    setPendingEndpoint(newEndpoint({ path: '/from/client', body: '{"ok": true}' }));
    const el = await mount();
    const paths = [...el.querySelectorAll('input[aria-label="Path"]')].map((i) => (i as HTMLInputElement).value);
    expect(paths).toEqual(['/from/client']);
  });

  it('deletes a local mock in a VS Code webview, where window.confirm is blocked (#16)', async () => {
    useStore.setState({ backendUp: true });
    // VS Code webviews are sandboxed without allow-modals: confirm() returns false at once and shows nothing.
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    let mocks = [{ id: '0123456789abcdef0123', name: 'Shop', enabled: true, expires_at: null, expired: false, path: '/api/studio/mock/0123456789abcdef0123', created_at: '', updated_at: '', endpoints: [newEndpoint()] }];
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const m = init?.method ?? 'GET';
      calls.push(`${m} ${url.replace(/^.*?\/api/, '/api')}`);
      if (m === 'DELETE') { mocks = []; return new Response('{"ok": true}', { status: 200 }); }
      return new Response(JSON.stringify({ mocks }), { status: 200 });
    }));
    const el = await mount();
    expect(el.querySelectorAll('[data-testid="mock-item"]').length).toBe(1);
    await act(async () => { (el.querySelector('[data-testid="mock-item"]') as HTMLButtonElement).click(); });
    await act(async () => { button(el, 'Delete').click(); });
    // The screen asks in the page itself, then deletes.
    await act(async () => { button(el, 'Delete mock').click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(calls).toContain('DELETE /api/studio/mock/_manage/mocks/0123456789abcdef0123');
    expect(el.querySelectorAll('[data-testid="mock-item"]').length).toBe(0);
    confirmSpy.mockRestore();
  });
});
