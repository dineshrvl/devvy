import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import { findEntry } from '~/core/registry';
import { useStore } from '~/state/store';
import { resetScreenStates, seedScreenState } from '~/state/screenState';
import {
  KEY_HOSTED, MOCK_SERVER, endpointFromExchange, expiryFromChoice, hosted, loadDrafts, loadHosted, local, newEndpoint, routeFromEndpoint,
  saveHosted, setPendingEndpoint, timeLeft,
} from './_mockApi';
import {
  basePathError, curlFor, docProblems, exampleDoc, exampleUrl, exportFile, findRoute, fromOpenApi, headersToText, importText, legacyEndpoints, matchPath,
  migrateDoc, newDoc, newReply, newRoute, newRule, pathError, regexError, shadowedBy, textToHeaders, toPayload, bodyWarning,
} from './_mockModel';

vi.setConfig({ testTimeout: 30000 });

const R = (path: string, method = 'GET', patch = {}) => newRoute({ path, method: method as never, ...patch });

describe('mock api paths and routes', () => {
  it('accepts literals, :params and a final *, and refuses the rest', () => {
    for (const ok of ['/', '/users', '/users/:id', '/a/b-c_d.e~f', '/files/*', '/v1/:org/:repo/*']) expect(pathError(ok), ok).toBe('');
    for (const bad of ['users', '/a/../b', '/a/./b', '/*/x', '/:1x', '/:id/:id', '/a b', '/<x>', '/' + 'x/'.repeat(21)]) expect(pathError(bad), bad).not.toBe('');
    expect(basePathError('/api/v1')).toBe('');
    expect(basePathError('/api/:v')).toMatch(/fixed text/);
  });

  it('matches routes top to bottom, skipping the ones turned off, like the server', () => {
    const routes = [R('/users/me'), R('/users/:id'), R('/users', 'POST'), R('/files/*', 'ANY'), R('/users/:id', 'DELETE', { enabled: false })];
    expect(matchPath('/users/:id', '/users/42/')).toEqual({ id: '42' });
    expect(matchPath('/files/*', '/files/a/b')).toEqual({ '*': 'a/b' });
    expect(findRoute(routes, 'GET', '/users/me').index).toBe(0);
    expect(findRoute(routes, 'GET', '/users/7')).toMatchObject({ index: 1, params: { id: '7' } });
    expect(findRoute(routes, 'PATCH', '/files/x').index).toBe(3);
    expect(findRoute(routes, 'HEAD', '/users/1').index).toBe(1);
    expect(findRoute(routes, 'DELETE', '/users/7')).toMatchObject({ index: -1, allowed: ['GET'] });
    expect(findRoute(routes, 'GET', '/nope')).toMatchObject({ index: -1, allowed: [] });
  });

  it('says when an earlier route answers everything a later one would', () => {
    const routes = [R('/users/:id'), R('/users/me'), R('/files/*', 'ANY'), R('/files/a', 'POST'), R('/users/me', 'POST')];
    expect(shadowedBy(routes, 1)).toBe(0);
    expect(shadowedBy(routes, 3)).toBe(2);
    expect(shadowedBy(routes, 4)).toBe(-1);
    expect(shadowedBy([R('/users/me'), R('/users/:id')], 1)).toBe(-1);
  });

  it('builds example addresses and curl commands', () => {
    expect(exampleUrl('http://127.0.0.1:9/api/studio/mock/abc/', '/users/:id/files/*')).toBe('http://127.0.0.1:9/api/studio/mock/abc/users/1/files/example');
    expect(curlFor('https://x/y', 'POST')).toBe(`curl -i -X POST 'https://x/y' -H 'Content-Type: application/json' -d '{"name": "Ann"}'`);
    expect(curlFor('https://x/y', 'ANY')).toBe(`curl -i 'https://x/y'`);
  });
});

describe('mock api model', () => {
  it('opens version 1 mocks as routes, in the order they used to match', () => {
    const d = migrateDoc({ name: 'Old', endpoints: [{ path: '/users/:id', body: 'p', status: 200 }, { path: '/users/me', body: 'm', note: 'me' }, { method: 'post', path: '/users', content_type: 'text' }] });
    expect(d.routes.map((r) => `${r.method} ${r.path}`)).toEqual(['POST /users', 'GET /users/me', 'GET /users/:id']);
    expect(d.routes[1]).toMatchObject({ note: 'me', enabled: true, mode: 'rules' });
    expect(d.routes[1].responses).toHaveLength(1);
    expect(d.routes[1].responses[0]).toMatchObject({ body: 'm', default: true });
    expect(d.routes[0].responses[0].content_type).toBe('text');
    expect(d.settings).toEqual({ base_path: '', cors: true, delay_ms: 0 });
    // Version 2 and exported files keep everything; junk gets defaults.
    const v2 = exampleDoc();
    expect(migrateDoc(toPayload(v2)).routes.map((r) => r.id)).toEqual(v2.routes.map((r) => r.id));
    expect(migrateDoc(JSON.parse(exportFile(v2))).env).toEqual([{ name: 'COMPANY', value: 'Acme' }]);
    const junk = migrateDoc({ name: 5, routes: [{ method: 'BREW', responses: [{ status: 'x', content_type: 'html', rules: [{ op: 'eval' }] }] }, null], settings: { cors: 'no' } });
    expect(junk.name).toBe('My mock');
    expect(junk.routes[0]).toMatchObject({ method: 'GET', path: '/' });
    expect(junk.routes[0].responses[0]).toMatchObject({ status: 200, content_type: 'json', rules: [{ target: 'query', op: 'equals' }] });
    expect(migrateDoc(undefined).routes).toEqual([]);
  });

  it('sends version 2 and still describes each route as an endpoint for older apps', () => {
    const d = exampleDoc();
    const p = toPayload({ ...d, settings: { ...d.settings, base_path: 'api//v1/' }, env: [...d.env, { name: ' ', value: 'x' }] });
    expect(p.env).toEqual({ COMPANY: 'Acme' });
    expect(p.settings.base_path).toBe('/api/v1');
    expect(p.routes[1].responses.map((r) => r.name)).toEqual(['Not found', 'User']);
    const legacy = legacyEndpoints(d);
    expect(legacy[1]).toMatchObject({ path: '/users/:id', body: expect.stringContaining('User {{request.params.id}}') });
    expect(legacy[3]).toMatchObject({ status: 204, content_type: 'text', body: '' });
  });

  it('checks a mock before saving, with tighter limits for a shareable one', () => {
    expect(docProblems(exampleDoc(), 'local')).toEqual([]);
    expect(docProblems(exampleDoc(), 'hosted')).toEqual([]);
    const big = newDoc('x', [R('/x', 'GET', { responses: [newReply({ body: 'x'.repeat(65 * 1024) })] })]);
    expect(docProblems(big, 'local')).toEqual([]);
    expect(docProblems(big, 'hosted').map((p) => p.text).join()).toMatch(/over 64 KB/);
    const many = newDoc('x', Array.from({ length: 21 }, (_, i) => R(`/p${i}`)));
    expect(docProblems(many, 'hosted').map((p) => p.text).join()).toMatch(/at most 20 routes/);
    const cookie = newDoc('x', [R('/x', 'GET', { responses: [newReply({ headers: { 'Set-Cookie': 'a=b' } })] })]);
    expect(docProblems(cookie, 'local')).toEqual([]);
    expect(docProblems(cookie, 'hosted')[0].text).toMatch(/not allowed on a shareable mock/);
    const bad = { ...newDoc('', [R('nope', 'GET', { responses: [newReply({ status: 99, headers: { 'Content-Type': 'x' }, rules: [newRule({ key: '' }), newRule({ target: 'body', op: 'regex', value: '(a+)+' })] })] })]),
      env: [{ name: '1X', value: '' }], settings: { base_path: '/:x', cors: true, delay_ms: 99_999 } };
    const t = docProblems(bad, 'local').map((p) => p.text).join('\n');
    for (const want of [/Give the mock a name/, /starts with \//, /between 200 and 599/, /set by the mock server/, /needs a name to look at/, /repeated group/, /Variable names/, /Base path/, /every answer/]) expect(t).toMatch(want);
    expect(docProblems(bad, 'local').find((p) => /starts with/.test(p.text))?.routeId).toBe(bad.routes[0].id);
  });

  it('allows the same regular expressions as the server', () => {
    for (const ok of [String.raw`^\d+$`, 'admin|root', String.raw`^[a-z]+-\d{2,4}$`, '(ab)?c', '(?:x|y)z', '(?i)hello', '[*+(]', String.raw`\w+\s*\w+x`, 'a{3}']) expect(regexError(ok), ok).toBe('');
    for (const bad of ['(a+)+$', '(a|aa)*', String.raw`(\w+\s?)*`, String.raw`(a)\1`, '(?=a)b', '(?<!x)y', 'a*b*c*d*', '[', 'x'.repeat(201), '(ab){2,50}']) expect(regexError(bad), bad).not.toBe('');
    expect(regexError('a*b*c*')).toBe('');
    expect(regexError('a*b*c*', 2)).toMatch(/open-ended/);
  });

  it('warns about a JSON body that does not parse, templates aside', () => {
    expect(bodyWarning({ content_type: 'json', body: '{"id": {{request.params.id}}, "n": "{{randomInt 1 5}}"}' })).toBe('');
    expect(bodyWarning({ content_type: 'json', body: '{"id": ' })).toMatch(/not valid JSON/);
    expect(bodyWarning({ content_type: 'text', body: '{' })).toBe('');
  });

  it('reads and writes headers as lines', () => {
    expect(textToHeaders('X-A: 1\nbad line\n X-B :  two words \n')).toEqual({ 'X-A': '1', 'X-B': 'two words' });
    expect(headersToText({ 'X-A': '1', 'X-B': '2' })).toBe('X-A: 1\nX-B: 2');
  });
});

describe('mock api import and export', () => {
  it('round-trips its own file and refuses files from a newer version', () => {
    const d = exampleDoc();
    const text = exportFile(d, new Date('2026-01-01T00:00:00Z'));
    expect(JSON.parse(text)).toMatchObject({ format: 'devvy-mock', version: 2, exported_at: '2026-01-01T00:00:00.000Z', mock: { name: 'Users API' } });
    const back = importText(text);
    expect(back.format).toBe('Devvy mock');
    expect(toPayload(back.docs[0])).toEqual(toPayload(d));
    expect(() => importText(JSON.stringify({ format: 'devvy-mock', version: 9, mock: {} }))).toThrow(/newer version/);
    expect(importText(JSON.stringify({ name: 'v1', endpoints: [{ path: '/a' }] })).docs[0].routes[0].path).toBe('/a');
    expect(() => importText('')).toThrow(/empty/);
    expect(() => importText('{"info": {}, "item": []}')).toThrow(/Postman collections cannot be imported yet/);
    expect(() => importText('{"log": {"entries": []}}')).toThrow(/HAR files cannot be imported yet/);
    expect(() => importText('[1, 2]')).toThrow(/no mock in it/);
    expect(() => importText('{"a": ')).toThrow();
  });

  it('turns an OpenAPI 3 document into routes with its example responses', () => {
    const yamlDoc = `
openapi: 3.0.3
info: { title: Pet Store }
servers: [{ url: 'https://pets.example.com/v1' }]
paths:
  /pets/{petId}:
    get:
      summary: One pet
      responses:
        '200':
          description: The pet
          content:
            application/json:
              example: { id: 1, name: Rex }
        '404':
          description: No such pet
          content:
            application/json:
              examples:
                missing: { value: { error: not found } }
  /pets:
    post:
      responses:
        '201':
          description: Made
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
    delete:
      responses:
        '204': { description: Gone }
components:
  schemas:
    Pet:
      type: object
      properties:
        id: { type: integer }
        name: { type: string }
        tags: { type: array, items: { type: string, enum: [a, b] } }
        born: { type: string, format: date }
`;
    const got = importText(yamlDoc);
    expect(got.format).toBe('OpenAPI 3');
    const d = got.docs[0];
    expect(d.name).toBe('Pet Store');
    expect(d.settings.base_path).toBe('/v1');
    expect(d.routes.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /pets/:petId', 'POST /pets', 'DELETE /pets']);
    expect(d.routes[0].note).toBe('One pet');
    expect(d.routes[0].responses.map((r) => [r.status, r.name, r.default])).toEqual([[200, 'The pet', true], [404, 'No such pet', false]]);
    expect(JSON.parse(d.routes[0].responses[0].body)).toEqual({ id: 1, name: 'Rex' });
    expect(JSON.parse(d.routes[0].responses[1].body)).toEqual({ error: 'not found' });
    expect(JSON.parse(d.routes[1].responses[0].body)).toEqual({ id: 0, name: 'string', tags: ['a'], born: '2026-01-01' });
    expect(d.routes[2].responses[0]).toMatchObject({ status: 204, content_type: 'empty', body: '' });
    expect(docProblems(d, 'hosted')).toEqual([]);
    // Swagger 2 too.
    const sw = fromOpenApi({ swagger: '2.0', basePath: '/api', info: { title: 'Old' }, paths: { '/a': { get: { responses: { 200: { examples: { 'application/json': { ok: true } } } } } } } });
    expect(sw.format).toBe('Swagger 2');
    expect(sw.docs[0].settings.base_path).toBe('/api');
    expect(JSON.parse(sw.docs[0].routes[0].responses[0].body)).toEqual({ ok: true });
    expect(() => fromOpenApi({ openapi: '3.0.0', paths: {} })).toThrow(/no paths/);
  });
});

describe('mock api helpers', () => {
  it('turns a response from the API client into a route', () => {
    const ep = endpointFromExchange({ method: 'get', url: 'https://api.example.com/v1/users/42?x=1', status: 200,
      headers: [['Content-Type', 'application/json'], ['X-Total', '3'], ['Set-Cookie', 's=1'], ['Access-Control-Allow-Origin', '*']], body: '{"id":42}' });
    expect(ep).toMatchObject({ method: 'GET', path: '/v1/users/42', status: 200, content_type: 'json', body: '{"id":42}', headers: { 'X-Total': '3' } });
    expect(endpointFromExchange({ method: 'DELETE', url: '{{base}}/items/{{id}}', status: 204, body: 'x' })).toMatchObject({ path: '/items/:id', status: 204, body: '' });
    expect(endpointFromExchange({ method: 'BREW', url: 'not a url', status: 101, headers: [['content-type', 'text/html']], body: '<p>' })).toMatchObject({ method: 'GET', status: 200, content_type: 'text' });
    const r = routeFromEndpoint(ep);
    expect(r).toMatchObject({ method: 'GET', path: '/v1/users/42', responses: [{ status: 200, body: '{"id":42}', default: true }] });
    expect(routeFromEndpoint(newEndpoint({ status: 204, body: '' })).responses[0].content_type).toBe('empty');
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
      return new Response(JSON.stringify({ id: 'abc', url: `${MOCK_SERVER}/mock/abc`, token: 't0k', name: 'X', routes: [], expires_at: '2030-01-01T00:00:00Z' }), { status: 201 });
    }));
    const d = newDoc(' X ', [R('users//:id/')]);
    d.env = [{ name: 'A', value: '1' }];
    const m = await hosted.create(d, '60');
    expect(calls[0].url).toBe(`${MOCK_SERVER}/api/licensing/mocks`);
    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent).toMatchObject({ name: 'X', expires_in_minutes: 60, routes: [{ path: '/users/:id' }], env: { A: '1' }, settings: { cors: true } });
    expect(new Headers(calls[0].init.headers).get('authorization')).toBeNull();
    await hosted.update(m, d, '');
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
    await expect(hosted.create(exampleDoc(), '60')).rejects.toThrow('Too many mocks.');
  });

  it('keeps local mocks on the engine and reads their log', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      return new Response(JSON.stringify({ mocks: [], entries: [], last: 0 }), { status: 200 });
    }));
    await local.list();
    await local.create(exampleDoc(), { enabled: true, expires_at: null, folder: null });
    await local.logs('0123456789abcdef0123', 7);
    await local.remove('0123456789abcdef0123');
    expect(calls.map((c) => c.replace(/^(\w+) .*?\/api/, '$1 /api'))).toEqual([
      'GET /api/studio/mock/_manage/mocks', 'POST /api/studio/mock/_manage/mocks', 'GET /api/studio/mock/_manage/mocks/0123456789abcdef0123/logs?after=7',
      'DELETE /api/studio/mock/_manage/mocks/0123456789abcdef0123']);
  });
});

// ---- the workspace ----

/** The engine's mock routes, in memory. */
function fakeEngine(seed: Record<string, unknown>[] = []) {
  const mocks = new Map<string, any>(seed.map((m) => [m.id as string, m]));
  const calls: string[] = [];
  let n = 0;
  const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = new URL(url, 'http://127.0.0.1').pathname;
    calls.push(`${method} ${path.replace(/^.*?\/api\//, '/api/')}`);
    const m = /\/api\/studio\/mock\/_manage\/mocks(?:\/([0-9a-f]{20}))?(\/logs)?$/.exec(path);
    if (!m) return reply({ detail: 'Not found' }, 404);
    const [, id, logs] = m;
    if (logs) return reply({ entries: [], last: 0 });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (!id && method === 'GET') return reply({ mocks: [...mocks.values()] });
    if (!id && method === 'POST') {
      const nid = (++n).toString(16).padStart(20, '0');
      const rec = { ...body, id: nid, path: `/api/studio/mock/${nid}`, expired: false, created_at: `2026-01-0${n}`, updated_at: '' };
      mocks.set(nid, rec);
      return reply(rec);
    }
    if (!mocks.has(id)) return reply({ detail: 'No such mock. It may have been deleted.' }, 404);
    if (method === 'PUT') { const rec = { ...mocks.get(id), ...body }; mocks.set(id, rec); return reply(rec); }
    if (method === 'DELETE') { mocks.delete(id); return reply({ ok: true }); }
    return reply({ detail: 'Not allowed' }, 405);
  });
  return { mocks, calls, fn };
}

describe('mock api workspace', () => {
  let root: Root | null = null, host: HTMLDivElement;
  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  });
  beforeEach(() => { Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true }); });
  afterEach(() => { unmount(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); resetScreenStates(); useStore.setState({ backendUp: null }); });

  function unmount() { act(() => root?.unmount()); root = null; host?.remove(); }
  async function mount(tabId = 't1') {
    unmount();
    const View = (await findEntry('mock-api')!.tool.view!()).default as ComponentType<ToolViewProps>;
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><View tabId={tabId} fullscreen={false} /></Tooltip.Provider>); });
    await settle();
    return host;
  }
  const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const all = (el: HTMLElement, sel: string) => [...el.querySelectorAll(sel)] as HTMLElement[];
  const button = (el: HTMLElement, label: string) => {
    const b = all(el, 'button').find((x) => x.textContent?.trim() === label || x.getAttribute('aria-label') === label);
    if (!b) throw new Error(`No button "${label}" in: ${all(el, 'button').map((x) => x.textContent?.trim() || x.getAttribute('aria-label')).join(' | ')}`);
    return b as HTMLButtonElement;
  };
  const click = async (el: HTMLElement, label: string) => { await act(async () => { button(el, label).click(); }); await settle(); };
  const input = (el: HTMLElement, sel: string) => el.querySelector(sel) as HTMLInputElement;
  async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
  }
  const routes = (el: HTMLElement) => all(el, '[data-testid="mock-route"]').map((r) => [...r.children].map((c) => c.textContent).filter(Boolean).join(' '));

  it('creates a mock on this computer, opens it in a tab, adds a route, a response and a rule, and keeps them', async () => {
    useStore.setState({ backendUp: true });
    const engine = fakeEngine();
    vi.stubGlobal('fetch', engine.fn);
    let el = await mount();
    expect(el.textContent).toContain('No mock servers yet');
    await click(el, 'New mock');
    expect(engine.mocks.size).toBe(1);
    expect(all(el, '[data-testid="mock-tab"]').map((t) => t.textContent)).toEqual(['My mock']);
    expect(el.querySelector('[data-testid="mock-base"]')?.textContent).toMatch(/\/api\/studio\/mock\/0{19}1$/);
    // A second mock opens in its own tab.
    await click(el, 'New mock');
    expect(all(el, '[data-testid="mock-tab"]').map((t) => t.textContent)).toEqual(['My mock', 'My mock 2']);
    await act(async () => { all(el, '[data-testid="mock-tab"]')[0].click(); });

    await click(el, 'Add route');
    await type(input(el, 'input[aria-label="Path"]'), '/users/:id');
    expect(routes(el)).toEqual(['GET /hello', 'GET /users/:id']);
    await click(el, 'Add response');
    expect(all(el, '[data-testid="mock-reply-tab"]')).toHaveLength(2);
    await type(input(el, 'input[aria-label="Status"]'), '403');
    await type(input(el, 'input[aria-label="Response name"]'), 'Admins only');
    expect(el.textContent).toContain('No rules: this response only answers if it is the default.');
    await click(el, 'Add rule');
    await type(input(el, 'input[aria-label="Rule name"]'), 'role');
    await type(input(el, 'input[aria-label="Rule value"]'), 'admin');
    await click(el, 'Add rule');
    expect(all(el, '[data-testid="mock-rule"]')).toHaveLength(2);
    // An unfinished rule stops saving, and says why.
    await settle(900);
    expect(el.querySelector('[data-testid="mock-save-state"]')?.textContent).toBe('Not saved: fix 1 problem');
    expect(el.textContent).toContain('rule 2 needs a name to look at');
    await act(async () => { (all(el, 'button[aria-label="Remove rule"]')[1] as HTMLButtonElement).click(); });
    // Saved by itself shortly after.
    await settle(900);
    const saved = engine.mocks.get('00000000000000000001');
    expect(saved.routes.map((r: any) => r.path)).toEqual(['/hello', '/users/:id']);
    expect(saved.routes[1].responses[1]).toMatchObject({ status: 403, name: 'Admins only', rules: [{ target: 'query', key: 'role', op: 'equals', value: 'admin' }] });
    expect(el.querySelector('[data-testid="mock-save-state"]')?.textContent).toBe('Saved');

    // Variables and settings.
    await click(el, 'Environment');
    await click(el, 'Add variable');
    await type(input(el, 'input[aria-label="Variable name"]'), 'TEAM');
    await type(input(el, 'input[aria-label="Variable value"]'), 'core');
    await click(el, 'Settings');
    await type(input(el, 'input[aria-label="Base path"]'), '/api/v1');
    await settle(900);
    expect(engine.mocks.get('00000000000000000001')).toMatchObject({ env: { TEAM: 'core' }, settings: { base_path: '/api/v1', cors: true } });

    // Reopen the tool: the mocks are listed; opening one shows what was saved.
    unmount();
    resetScreenStates();
    el = await mount('t2');
    expect(all(el, '[data-testid="mock-item"]').map((i) => i.textContent)).toEqual(['My mock2 routes · This computer', 'My mock 21 route · This computer']);
    expect(all(el, '[data-testid="mock-tab"]')).toHaveLength(0);
    await act(async () => { all(el, '[data-testid="mock-item"]')[0].click(); });
    await settle();
    expect(routes(el)).toEqual(['GET /hello', 'GET /users/:id 2']);
    await act(async () => { all(el, '[data-testid="mock-route"]')[1].click(); });
    await act(async () => { all(el, '[data-testid="mock-reply-tab"]')[1].click(); });
    expect(input(el, 'input[aria-label="Rule value"]').value).toBe('admin');
  });

  it('deletes a mock from the list with a question in the page (VS Code blocks confirm), and it stays deleted (#16)', async () => {
    useStore.setState({ backendUp: true });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const engine = fakeEngine([
      { id: '0123456789abcdef0123', name: 'Shop', enabled: true, expires_at: null, expired: false, folder: null, path: '/api/studio/mock/0123456789abcdef0123', created_at: '1', routes: [newRoute()] },
      { id: '0123456789abcdef0124', name: 'Other', enabled: true, expires_at: null, expired: false, folder: null, path: '/api/studio/mock/0123456789abcdef0124', created_at: '2', routes: [newRoute()] },
    ]);
    vi.stubGlobal('fetch', engine.fn);
    let el = await mount();
    await act(async () => { all(el, '[data-testid="mock-item"]')[0].click(); });
    await settle();
    expect(all(el, '[data-testid="mock-tab"]')).toHaveLength(1);
    await click(el, 'More actions for Shop');
    await click(el, 'Delete');
    expect(el.querySelector('[role="alertdialog"]')?.textContent).toContain('Delete "Shop"? Its address stops working.');
    await act(async () => { (el.querySelector('[role="alertdialog"] button.border') as HTMLButtonElement).click(); });
    await settle();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(engine.calls).toContain('DELETE /api/studio/mock/_manage/mocks/0123456789abcdef0123');
    expect(all(el, '[data-testid="mock-item"]').map((i) => i.textContent?.split('1 route')[0])).toEqual(['Other']);
    expect(all(el, '[data-testid="mock-tab"]')).toHaveLength(0);
    // Reopening the tool: still gone.
    unmount();
    el = await mount('t3');
    expect(all(el, '[data-testid="mock-item"]')).toHaveLength(1);

    // From Settings too; a mock deleted elsewhere in the meantime is simply gone.
    await act(async () => { all(el, '[data-testid="mock-item"]')[0].click(); });
    await settle();
    await click(el, 'Settings');
    await click(el, 'Delete mock');
    engine.mocks.clear();
    await act(async () => { (el.querySelector('[role="alertdialog"] button.border') as HTMLButtonElement).click(); });
    await settle();
    expect(all(el, '[data-testid="mock-item"]')).toHaveLength(0);
    expect(el.textContent).not.toContain('Not deleted');
  });

  it('deletes a shareable mock on the server and from this device', async () => {
    useStore.setState({ backendUp: false });
    const later = new Date(Date.now() + 864e5).toISOString();
    saveHosted([{ id: 'h1', url: `${MOCK_SERVER}/mock/h1`, token: 'tok', name: 'Shared', expires_at: later, created_at: '', updated_at: '', endpoints: [{ path: '/a' }] } as any]);
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      return new Response(JSON.stringify({ ok: true, id: 'h1', name: 'Shared', routes: [], expires_at: later }), { status: 200 });
    }));
    const el = await mount();
    await click(el, 'More actions for Shared');
    await click(el, 'Delete');
    await act(async () => { (el.querySelector('[role="alertdialog"] button.border') as HTMLButtonElement).click(); });
    await settle();
    expect(calls).toContain(`DELETE ${MOCK_SERVER}/api/licensing/mocks/h1`);
    expect(loadHosted()).toEqual([]);
    expect(localStorage.getItem(KEY_HOSTED)).toBe('[]');
    expect(all(el, '[data-testid="mock-item"]')).toHaveLength(0);
  });

  it('publishes a shareable draft when there is no engine, and opens mocks kept by the previous version', async () => {
    useStore.setState({ backendUp: false });
    const later = new Date(Date.now() + 7 * 864e5).toISOString();
    // A shareable mock kept by the previous version: endpoints only.
    saveHosted([{ id: 'old1', url: `${MOCK_SERVER}/mock/old1`, token: 'tk', name: 'Old shop', expires_at: later, created_at: '', updated_at: '',
      endpoints: [{ method: 'GET', path: '/items/:id', status: 200, content_type: 'json', headers: {}, body: '{}', delay_ms: 0, note: '' },
        { method: 'GET', path: '/items/new', status: 200, content_type: 'json', headers: {}, body: '{}', delay_ms: 0, note: '' }] } as any]);
    const posted: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posted.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: 'abcd', url: `${MOCK_SERVER}/mock/abcd`, token: 'tok', name: 'Users API', routes: posted[0].routes, expires_at: later }), { status: 201 });
      }
      return new Response(JSON.stringify({ id: 'old1', name: 'Old shop', expires_at: later }), { status: 200 });
    }));
    const el = await mount();
    await act(async () => { all(el, '[data-testid="mock-item"]')[0].click(); });
    await settle();
    expect(routes(el)).toEqual(['GET /items/new', 'GET /items/:id']);

    await click(el, 'Close Old shop');
    await click(el, 'Start from an example');
    expect(el.textContent).toContain('Not published yet');
    expect(el.textContent).toContain('anyone with the link can call it');
    expect(loadDrafts()).toHaveLength(1);
    await act(async () => { (el.querySelector('[data-testid="mock-publish"]') as HTMLButtonElement).click(); });
    await settle();
    expect(posted[0]).toMatchObject({ name: 'Users API', expires_in_minutes: 10080, env: { COMPANY: 'Acme' } });
    expect(posted[0].routes[1].responses[0].rules).toEqual([{ target: 'param', key: 'id', op: 'equals', value: '0' }]);
    expect(el.querySelector('[data-testid="mock-base"]')?.textContent).toBe(`${MOCK_SERVER}/mock/abcd`);
    expect(loadHosted().map((h) => h.token)).toEqual(['tk', 'tok']);
    expect(loadDrafts()).toEqual([]);
    expect(all(el, '[data-testid="mock-tab"]').map((t) => t.textContent)).toEqual(['Users API']);
    // Changes to a shareable mock wait for Publish changes, and survive a reload meanwhile.
    await type(input(el, 'input[aria-label="Path"]'), '/people');
    expect(el.querySelector('[data-testid="mock-save-state"]')?.textContent).toBe('Changes not published');
    await settle(400);
    expect(migrateDoc((loadHosted()[1] as any).pending).routes[0].path).toBe('/people');
    expect(loadHosted()[1].routes).toEqual(posted[0].routes);
  });

  it('opens with a response handed over from the API client', async () => {
    useStore.setState({ backendUp: false });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    setPendingEndpoint(newEndpoint({ path: '/from/client', body: '{"ok": true}' }));
    const el = await mount();
    expect(input(el, 'input[aria-label="Path"]').value).toBe('/from/client');
    expect(all(el, '[data-testid="mock-tab"]').map((t) => t.textContent)).toEqual(['Mock from a response']);
  });

  it('reopens the mocks a tab had open (a copy of the tab, or the screen coming back)', async () => {
    useStore.setState({ backendUp: true });
    const engine = fakeEngine([
      { id: '0123456789abcdef0123', name: 'A', enabled: true, expires_at: null, expired: false, path: '/api/studio/mock/0123456789abcdef0123', created_at: '1', routes: [newRoute()] },
      { id: '0123456789abcdef0124', name: 'B', enabled: true, expires_at: null, expired: false, path: '/api/studio/mock/0123456789abcdef0124', created_at: '2', routes: [newRoute()] },
    ]);
    vi.stubGlobal('fetch', engine.fn);
    seedScreenState('t9', { version: 2, open: ['local:0123456789abcdef0124', 'local:0123456789abcdef0123', 'local:gone'], active: 'local:0123456789abcdef0123' });
    const el = await mount('t9');
    expect(all(el, '[data-testid="mock-tab"]').map((t) => t.textContent)).toEqual(['B', 'A']);
    expect(el.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('A');
    expect(loadDrafts()).toEqual([]);  // nothing copied
  });

  it('fits a narrow editor: the list folds away and comes back', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 700, configurable: true });
    useStore.setState({ backendUp: true });
    vi.stubGlobal('fetch', fakeEngine().fn);
    const el = await mount();
    await click(el, 'New mock');
    expect(el.querySelector('[data-testid="mock-sidebar"]')).toBeNull();
    await click(el, 'Show the list of mocks');
    expect(el.querySelector('[data-testid="mock-sidebar"]')).not.toBeNull();
    await act(async () => { all(el, '[data-testid="mock-item"]')[0].click(); });
    await settle();
    expect(el.querySelector('[data-testid="mock-sidebar"]')).toBeNull();
  });
});
