import { describe, expect, it } from 'vitest';
import { harRows, parseHar, REDACTED, sanitizeHar, sensitiveCounts, waterfallHtml } from './_har';
import harTools, { HAR_SAMPLE } from './har';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';

const run = async (id: string, src: string, opt: Record<string, unknown> = {}) => {
  const mode = harTools.modes!.find((m) => m.id === id)!;
  return await mode.run({ input: { src }, opt: { ...withDefaults(mode), ...opt }, files: {}, api: {} as any, signal: new AbortController().signal }) as Output;
};

describe('HAR reading', () => {
  it('lists requests with timing and size', () => {
    const rows = harRows(parseHar(HAR_SAMPLE));
    expect(rows.map((r) => [r.method, r.status, r.host])).toEqual([['GET', 200, 'app.example.com'], ['POST', 401, 'app.example.com'], ['GET', 200, 'cdn.example.com']]);
    expect(rows[0].size).toBe(412);
    expect(rows[2].size).toBe(15022);
    expect(rows[1].start).toBe(210);
    expect(rows[1].wait).toBe(610);
    expect(waterfallHtml(rows)).toContain('cdn.example.com');
  });
  it('refuses what is not a HAR', () => {
    expect(() => parseHar('{"a":1}')).toThrow();
    expect(() => parseHar('nope')).toThrow();
  });
  it('counts the secrets it holds', () => {
    const s = sensitiveCounts(parseHar(HAR_SAMPLE));
    expect(s.cookies).toBeGreaterThan(0);
    expect(s.authHeaders).toBe(1);
    expect(s.tokens).toBeGreaterThan(0);
  });
});

describe('HAR sanitiser', () => {
  it('removes cookies, auth headers, URL tokens and secret body fields', () => {
    const { har, report } = sanitizeHar(parseHar(HAR_SAMPLE));
    const text = JSON.stringify(har);
    for (const secret of ['eyJhbGciOiJIUzI1NiJ9', 's%3A8f2b1c', 's%3A9a7c', 'hunter2', 'rt_5f1e9a']) expect(text).not.toContain(secret);
    const e = har.log.entries[0];
    expect(e.request.url).toBe(`https://app.example.com/api/me?access_token=${encodeURIComponent(REDACTED)}&lang=en`);
    expect(e.request.headers.find((h) => h.name === 'Accept')?.value).toBe('application/json');
    expect(e.request.headers.find((h) => h.name === 'Authorization')?.value).toBe(REDACTED);
    expect(text).toContain('sam@example.com');
    expect(text).toContain('invalid_credentials');
    expect(report.cookies).toBeGreaterThan(0);
    expect(report.names.get('password')).toBe(1);
  });
  it('leaves the original untouched and honours the switches', () => {
    const src = parseHar(HAR_SAMPLE);
    const { har } = sanitizeHar(src, { cookies: false, authHeaders: false, queryParams: false, bodies: false, removeResponseBodies: true, removePostData: true });
    expect(JSON.stringify(src)).toContain('hunter2');
    expect(har.log.entries[0].request.headers.find((h) => h.name === 'Cookie')?.value).toBe('sid=s%3A8f2b1c; theme=dark');
    expect(JSON.stringify(har)).not.toContain('hunter2');
    expect(JSON.stringify(har)).not.toContain('refresh_token');
  });
  it('redacts extra names and the :path pseudo-header query', () => {
    const h = parseHar(JSON.stringify({ log: { entries: [{ startedDateTime: '2024-01-01T00:00:00Z', time: 1,
      request: { method: 'GET', url: 'https://a.test/x?tenant=acme&code=abc123', headers: [{ name: ':path', value: '/x?tenant=acme&code=abc123' }, { name: 'X-Tenant', value: 'acme' }], queryString: [{ name: 'tenant', value: 'acme' }, { name: 'code', value: 'abc123' }], cookies: [] },
      response: { status: 302, headers: [], cookies: [], content: { size: 0, mimeType: '' }, redirectURL: 'https://a.test/cb#access_token=zzz' }, timings: { wait: 1 } }] } }));
    const { har } = sanitizeHar(h, { extraNames: 'x-tenant, tenant' });
    const t = JSON.stringify(har);
    for (const s of ['abc123', 'acme', 'zzz']) expect(t).not.toContain(s);
    expect(har.log.entries[0].request.headers[0].value.startsWith('/x?')).toBe(true);
  });
});

describe('modes', () => {
  it('the viewer warns about secrets', async () => {
    const o = await run('har-viewer', HAR_SAMPLE);
    const sum = o.kind === 'multi' ? o.parts[0].output : undefined;
    expect(sum?.kind === 'kv' && sum.rows.find((r) => r.label === 'Requests')?.hint).toBe('1 failed (status 400 or above, or no response)');
    expect(sum?.kind === 'kv' && sum.rows.find((r) => r.label === 'Sensitive data')?.value).not.toBe('None found');
  });
  it('the sanitiser gives a file that still parses', async () => {
    const o = await run('har-sanitizer', HAR_SAMPLE);
    const code = o.kind === 'multi' ? o.parts[1].output : undefined;
    if (code?.kind !== 'code') throw new Error('expected code');
    expect(code.filename).toBe('session.sanitized.har');
    expect(harRows(parseHar(code.value))).toHaveLength(3);
  });
});
