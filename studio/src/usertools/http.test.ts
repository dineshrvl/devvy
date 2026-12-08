/** HTTP tools: request templates, response mapping and the two ways a request travels. */
import { describe, expect, it, vi } from 'vitest';
import type { HttpToolSpec } from '~/state/store';
import { asOutput, buildHttpRequest, fillTemplate, mapReply, pickPath, sendHttp, type HttpReply } from './http';

const spec = (over: Partial<HttpToolSpec> = {}): HttpToolSpec => ({ method: 'POST', url: 'https://api.test/run', headers: [], body: '', timeoutSeconds: 30, ...over });
const ctx = { input: 'Hello "world" & co', options: { lang: 'en', n: 3, on: true }, vars: { baseUrl: 'https://svc.test', token: 'abc' } };
const reply = (body: unknown, over: Partial<HttpReply> = {}): HttpReply => ({ status: 200, statusText: 'OK', headers: { 'content-type': typeof body === 'string' ? 'text/plain' : 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body), ms: 5, ...over });

describe('templates', () => {
  it('fills input, options and variables, with url, json and trim filters', () => {
    expect(fillTemplate('{{baseUrl}}/x?q={{input | url}}&l={{options.lang}}&n={{ options.n }}', ctx).text)
      .toBe('https://svc.test/x?q=Hello%20%22world%22%20%26%20co&l=en&n=3');
    expect(fillTemplate('{"text": {{input | json}}, "on": {{options.on | json}}}', ctx).text).toBe('{"text": "Hello \\"world\\" & co", "on": true}');
    expect(fillTemplate('[{{input|trim}}]', { ...ctx, input: '  x  ' }).text).toBe('[x]');
  });
  it('leaves unknown names as written and reports them; secrets the tool may not read are reported apart', () => {
    const r = fillTemplate('{{nope}} {{options.missing}} {{apiKey}}', ctx, new Set(['apiKey']));
    expect(r.text).toBe('{{nope}} {{options.missing}} {{apiKey}}');
    expect(r.missing).toEqual(['nope', 'options.missing']);
    expect(r.secrets).toEqual(['apiKey']);
  });
});

describe('building the request', () => {
  it('fills the URL, headers and body, and sets a content type for a JSON body', () => {
    const r = buildHttpRequest(spec({ url: '{{baseUrl}}/convert', headers: [{ name: 'Authorization', value: 'Bearer {{token}}' }], body: '{ "text": {{input | json}} }', timeoutSeconds: 12 }), ctx);
    expect(r).toEqual({ method: 'POST', url: 'https://svc.test/convert', headers: { Authorization: 'Bearer abc', 'Content-Type': 'application/json' }, body: '{ "text": "Hello \\"world\\" & co" }', timeoutS: 12, followRedirects: true, verifyTls: true });
  });
  it('sends no body with GET, and keeps a content type the user set', () => {
    expect(buildHttpRequest(spec({ method: 'get', body: 'ignored' }), ctx)).toMatchObject({ method: 'GET', body: undefined, headers: {} });
    expect(buildHttpRequest(spec({ body: 'plain {{input}}', headers: [{ name: 'content-type', value: 'text/x' }] }), ctx).headers).toEqual({ 'content-type': 'text/x' });
  });
  it('refuses a secret variable the tool was not allowed, and addresses that are not http(s)', () => {
    expect(() => buildHttpRequest(spec({ headers: [{ name: 'X-Key', value: '{{apiKey}}' }] }), ctx, new Set(['apiKey']))).toThrow(/secret variable \{\{apiKey\}\}.*Use secret variables/);
    expect(() => buildHttpRequest(spec({ url: 'file:///etc/passwd' }), ctx)).toThrow('Only http and https');
    expect(() => buildHttpRequest(spec({ url: '{{nothing}}/x' }), ctx)).toThrow(/not a full URL/);
    expect(() => buildHttpRequest(spec({ method: 'TRACE' }), ctx)).toThrow('Unsupported method');
  });
  it('keeps the timeout between 1 and 300 seconds', () => {
    expect(buildHttpRequest(spec({ timeoutSeconds: 9999 }), ctx).timeoutS).toBe(300);
    expect(buildHttpRequest(spec({ timeoutSeconds: 0 }), ctx).timeoutS).toBe(30);
  });
});

describe('the reply', () => {
  it('picks a path, with or without $', () => {
    const v = { data: { items: [{ name: 'a' }, { name: 'b' }], 'odd key': 1 } };
    expect(pickPath(v, 'data.items[1].name')).toBe('b');
    expect(pickPath(v, '$.data.items[0]')).toEqual({ name: 'a' });
    expect(pickPath(v, 'data["odd key"]')).toBe(1);
    expect(pickPath(v, '')).toBe(v);
    expect(() => pickPath(v, 'data.nothing')).toThrow('The reply has nothing at data.nothing.');
    expect(() => pickPath(v, 'data..x')).toThrow(/is not a path/);
  });
  it('parses JSON, applies the response path, and fails on error statuses with the start of the body', () => {
    expect(mapReply(reply({ result: { text: 'ok' } }), { responsePath: 'result.text' })).toBe('ok');
    expect(mapReply(reply('plain text'), {})).toBe('plain text');
    expect(mapReply(reply('{"a":1}', { headers: {} }), {})).toEqual({ a: 1 });
    expect(() => mapReply(reply({ error: 'bad input' }, { status: 422, statusText: 'Unprocessable' }), {})).toThrow('The service answered 422 Unprocessable: {"error":"bad input"}');
  });
  it('shows text as it is and anything else as indented JSON', () => {
    expect(asOutput('x')).toEqual({ text: 'x', json: false });
    expect(asOutput({ a: 1 })).toEqual({ text: '{\n  "a": 1\n}', json: true });
  });
});

describe('sending', () => {
  const req = buildHttpRequest(spec({ body: '{"a":1}' }), ctx);
  it('goes through the backend proxy when it runs', async () => {
    const backendSend = vi.fn(async () => ({ status: 201, status_text: 'Created', headers: [['Content-Type', 'application/json']], body: btoa('{"ok":true}'), elapsed_ms: 7 }));
    const fetch = vi.fn();
    const r = await sendHttp(req, { viaBackend: true, backendSend, fetch: fetch as never }, new AbortController().signal);
    expect(backendSend).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST', url: 'https://api.test/run', body: '{"a":1}', timeout: 30 }), expect.anything());
    expect(fetch).not.toHaveBeenCalled();
    expect(r).toMatchObject({ status: 201, body: '{"ok":true}', headers: { 'content-type': 'application/json' }, via: 'backend' });
  });
  it('goes direct without the backend, and explains CORS when the browser blocks it', async () => {
    const ok = vi.fn(async () => new Response('hi', { status: 200, headers: { 'Content-Type': 'text/plain' } }));
    expect(await sendHttp(req, { viaBackend: false, fetch: ok as never }, new AbortController().signal)).toMatchObject({ status: 200, body: 'hi', via: 'direct' });
    const blocked = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await expect(sendHttp(req, { viaBackend: false, fetch: blocked as never }, new AbortController().signal)).rejects.toThrow(/CORS/);
  });
  it("honours the tool's redirect and TLS settings on both paths", async () => {
    expect(req).toMatchObject({ followRedirects: true, verifyTls: true });
    const strict = buildHttpRequest(spec({ followRedirects: false, verifyTls: false }), ctx);
    expect(strict).toMatchObject({ followRedirects: false, verifyTls: false });
    const backendSend = vi.fn(async () => ({ status: 302, status_text: 'Found', headers: [['Location', '/x']], body: '', elapsed_ms: 1 }));
    await sendHttp(strict, { viaBackend: true, backendSend }, new AbortController().signal);
    expect(backendSend).toHaveBeenCalledWith(expect.objectContaining({ follow_redirects: false, verify_tls: false }), expect.anything());
    await sendHttp(req, { viaBackend: true, backendSend }, new AbortController().signal);
    expect(backendSend).toHaveBeenLastCalledWith(expect.objectContaining({ follow_redirects: true, verify_tls: true }), expect.anything());
    const f = vi.fn(async (_u: string, _init: RequestInit) => new Response('', { status: 200 }));
    await sendHttp(strict, { viaBackend: false, fetch: f as never }, new AbortController().signal);
    expect(f.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
    await sendHttp(req, { viaBackend: false, fetch: f as never }, new AbortController().signal);
    expect(f.mock.calls[1][1]).toMatchObject({ redirect: 'follow' });
  });
});
