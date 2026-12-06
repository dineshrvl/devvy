/** The REST API Tester's cookie jar: the pure helpers and the client for the backend routes. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CookieJarUnavailable, cookieApi, cookieHeaderPreview, cookieReport, domainMatches, emptyCookie, expiryLabel, filterCookies, fromLocalInput, groupByDomain,
  isExpired, jarFields, jarIdFor, matchingCookies, normaliseDomain, pathMatches, toLocalInput, validateCookie, type StoredCookie,
} from '@/api/rest-cookies';

const ck = (p: Partial<StoredCookie>): StoredCookie => ({ ...emptyCookie('example.com'), name: 'a', value: '1', ...p });
const NOW = Date.parse('2026-06-01T12:00:00Z');

describe('cookie jar helpers', () => {
  it('names one jar per environment', () => {
    expect(jarIdFor('e1')).toBe('env:e1');
    expect(jarIdFor(null)).toBe('default');
    expect(jarIdFor('  ')).toBe('default');
    expect(jarFields('env:e1')).toEqual({ cookie_jar: 'env:e1', send_cookies: true, store_cookies: true });
    expect(jarFields('default', { send: false, store: false })).toEqual({ cookie_jar: 'default', send_cookies: false, store_cookies: false });
  });

  it('knows when a cookie has expired', () => {
    expect(isExpired(ck({ expires: null }), NOW)).toBe(false);
    expect(isExpired(ck({ expires: '2026-06-01T11:59:59Z' }), NOW)).toBe(true);
    expect(isExpired(ck({ expires: '2026-06-01T12:00:01Z' }), NOW)).toBe(false);
    expect(expiryLabel(ck({ expires: null }), NOW)).toBe('Session');
    expect(expiryLabel(ck({ expires: '2026-06-04T12:00:00Z' }), NOW)).toBe('In 3 d');
    expect(expiryLabel(ck({ expires: '2026-06-01T10:00:00Z' }), NOW)).toBe('Expired 2 h ago');
  });

  it('groups by domain and filters', () => {
    const list = [ck({ name: 'z', domain: 'b.test' }), ck({ name: 'b', domain: 'a.test', path: '/x' }), ck({ name: 'a', domain: 'a.test', path: '/x' }), ck({ name: 'c', domain: 'a.test', path: '/' })];
    const g = groupByDomain(list);
    expect(g.map((x) => x.domain)).toEqual(['a.test', 'b.test']);
    expect(g[0].cookies.map((c) => c.name)).toEqual(['c', 'a', 'b']);
    expect(filterCookies(list, 'B.TEST').map((c) => c.name)).toEqual(['z']);
    expect(filterCookies(list, '  ')).toHaveLength(4);
  });

  it('matches domains and paths as RFC 6265 does', () => {
    expect(domainMatches('example.com', { domain: 'example.com', hostOnly: true })).toBe(true);
    expect(domainMatches('api.example.com', { domain: 'example.com', hostOnly: true })).toBe(false);
    expect(domainMatches('api.example.com', { domain: 'example.com', hostOnly: false })).toBe(true);
    expect(domainMatches('badexample.com', { domain: 'example.com', hostOnly: false })).toBe(false);
    expect(domainMatches('10.0.0.1', { domain: '0.0.1', hostOnly: false })).toBe(false);
    expect(pathMatches('/a/b', '/a')).toBe(true);
    expect(pathMatches('/ab', '/a')).toBe(false);
    expect(pathMatches('/a', '/a/')).toBe(false);
    expect(pathMatches('/a/b', '/a/')).toBe(true);
    expect(pathMatches('', '/')).toBe(true);
  });

  it('previews the Cookie header for a URL in sending order', () => {
    const list = [
      ck({ name: 'root', created: '2026-01-01T00:00:02Z' }),
      ck({ name: 'older', created: '2026-01-01T00:00:01Z' }),
      ck({ name: 'deep', path: '/v1/users', created: '2026-01-01T00:00:03Z' }),
      ck({ name: 'sec', secure: true, created: '2026-01-01T00:00:04Z' }),
      ck({ name: 'wide', domain: 'example.com', hostOnly: false, created: '2026-01-01T00:00:05Z' }),
      ck({ name: 'gone', expires: '2020-01-01T00:00:00Z' }),
      ck({ name: 'other', domain: 'other.test' }),
    ];
    expect(cookieHeaderPreview(list, 'https://example.com/v1/users/7?x=1', NOW)).toBe('deep=1; older=1; root=1; sec=1; wide=1');
    expect(cookieHeaderPreview(list, 'http://example.com/', NOW)).toBe('older=1; root=1; wide=1');
    expect(cookieHeaderPreview(list, 'http://API.example.com:8080/', NOW)).toBe('wide=1');
    expect(cookieHeaderPreview(list, 'example.com/v1', NOW)).toBe('older=1; root=1; wide=1');
    expect(cookieHeaderPreview(list, 'ftp://example.com/', NOW)).toBe('');
    expect(cookieHeaderPreview(list, 'http://', NOW)).toBe('');
    expect(matchingCookies([ck({ name: 's', domain: 'localhost', secure: true })], 'http://localhost:3000/')).toHaveLength(1);
    expect(matchingCookies([ck({ name: 's', domain: '127.0.0.1', secure: true })], 'http://127.0.0.1:3000/')).toHaveLength(1);
  });

  it('validates a typed cookie with plain messages', () => {
    expect(validateCookie(ck({}))).toEqual({});
    expect(validateCookie(ck({ name: ' ' })).name).toBe('Give the cookie a name.');
    expect(validateCookie(ck({ name: 'a b' })).name).toMatch(/cannot contain spaces/);
    expect(validateCookie(ck({ value: 'x;y' })).value).toMatch(/semicolon/);
    expect(validateCookie(ck({ value: 'x'.repeat(5000) })).value).toMatch(/4096 bytes/);
    expect(validateCookie(ck({ domain: '' })).domain).toMatch(/Give the cookie a domain/);
    expect(validateCookie(ck({ domain: 'example.com/path' })).domain).toMatch(/without a port or path/);
    expect(validateCookie(ck({ domain: 'localhost', hostOnly: false })).domain).toMatch(/single-label/);
    expect(validateCookie(ck({ domain: 'localhost' }))).toEqual({});
    expect(validateCookie(ck({ domain: 'https://Api.Example.com/x' }))).toEqual({});
    expect(validateCookie(ck({ domain: '127.0.0.1' }))).toEqual({});
    expect(validateCookie(ck({ path: 'x' })).path).toMatch(/must start with \//);
    expect(validateCookie(ck({ expires: 'soon' })).expires).toMatch(/not a date/);
    expect(validateCookie(ck({ name: '__Secure-a' })).secure).toMatch(/__Secure-/);
    expect(validateCookie(ck({ name: '__Host-a', secure: true, path: '/x' })).secure).toMatch(/__Host-/);
    expect(validateCookie(ck({ name: '__Host-a', secure: true }))).toEqual({});
    expect(normaliseDomain(' .Example.COM. ')).toBe('example.com');
    expect(normaliseDomain('https://api.example.com:8443/x')).toBe('api.example.com');
  });

  it('round-trips a local date-time', () => {
    const iso = '2031-03-04T05:06:07Z';
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(toLocalInput(null)).toBe('');
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('nope')).toBeNull();
  });

  it('reads the cookie fields of a send response, and copes with an older backend', () => {
    expect(cookieReport({})).toEqual({ jar: null, sent: [], stored: [], rejected: [] });
    const r = cookieReport({ cookie_jar: 'env:a', cookies_sent: [{ name: 'a', value: '1', domain: 'x.test', path: '/', source: 'jar', hop: 0 }],
      cookies_stored: [{ name: 's', value: 'v', domain: 'x.test', host_only: false, path: '/', expires: null, secure: true, http_only: true, same_site: 'Lax', created: '2026-01-01T00:00:00Z', action: 'updated' }],
      cookies_rejected: [{ name: 'b', reason: 'Domain "y.test" does not match the host x.test.' }] });
    expect(r.jar).toBe('env:a');
    expect(r.sent[0].name).toBe('a');
    expect(r.stored[0]).toMatchObject({ name: 's', hostOnly: false, httpOnly: true, sameSite: 'Lax', action: 'updated' });
    expect(r.rejected[0].reason).toMatch(/does not match/);
  });
});

describe('cookie jar client', () => {
  afterEach(() => vi.unstubAllGlobals());
  const calls: { url: string; method: string; body: any }[] = [];
  const net = (reply: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
    calls.length = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: any, init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return reply(String(input), init);
    }));
  };
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
  const wire = { name: 'sid', value: 'abc', domain: 'api.test', host_only: true, path: '/', expires: '2031-01-01T00:00:00Z', secure: true, http_only: true, same_site: 'Strict', created: '2026-01-01T00:00:00Z', expired: false };

  it('lists a jar', async () => {
    net(() => json({ jar: 'env:a', count: 1, cookies: [wire] }));
    const list = await cookieApi.list('env:a');
    expect(calls[0].url).toMatch(/\/api\/studio\/http\/cookies\?jar=env%3Aa$/);
    expect(list).toEqual([{ name: 'sid', value: 'abc', domain: 'api.test', hostOnly: true, path: '/', expires: '2031-01-01T00:00:00Z', secure: true, httpOnly: true, sameSite: 'Strict', created: '2026-01-01T00:00:00Z' }]);
  });

  it('saves a cookie, with the old key when it was renamed', async () => {
    net(() => json({ jar: 'j', action: 'updated', cookie: { ...wire, name: 'sid2' } }));
    const saved = await cookieApi.save('j', { ...emptyCookie(), name: ' sid2 ', value: 'abc', domain: 'api.test', path: '', secure: true, httpOnly: true, sameSite: 'Strict', expires: '2031-01-01T00:00:00Z' }, { name: 'sid', domain: 'api.test', path: '/' });
    expect(calls[0].method).toBe('PUT');
    expect(calls[0].url).toMatch(/\/api\/studio\/http\/cookies$/);
    expect(calls[0].body).toEqual({ jar: 'j', name: 'sid2', value: 'abc', domain: 'api.test', path: '/', expires: '2031-01-01T00:00:00Z', secure: true, http_only: true, same_site: 'Strict', host_only: true, replace: { name: 'sid', domain: 'api.test', path: '/' } });
    expect(saved.name).toBe('sid2');
  });

  it('deletes one cookie, a domain, or the whole jar', async () => {
    net(() => json({ removed: 2 }));
    expect(await cookieApi.remove('j', { name: 'a', domain: 'x.test', path: '/p' })).toBe(2);
    await cookieApi.clearDomain('j', 'x.test');
    await cookieApi.clear('j');
    expect(calls.map((c) => c.method)).toEqual(['DELETE', 'DELETE', 'DELETE']);
    expect(calls[0].url).toMatch(/cookies\?jar=j&name=a&domain=x\.test&path=%2Fp$/);
    expect(calls[1].url).toMatch(/cookies\?jar=j&domain=x\.test$/);
    expect(calls[2].url).toMatch(/cookies\?jar=j$/);
  });

  it('reports a backend that is off, one that needs a restart, and a plain error', async () => {
    net(() => { throw new TypeError('Failed to fetch'); });
    await expect(cookieApi.list('j')).rejects.toMatchObject({ name: 'CookieJarUnavailable', reason: 'offline' });
    net(() => json({ detail: 'Not Found' }, 404));
    const err = await cookieApi.list('j').catch((e) => e);
    expect(err).toBeInstanceOf(CookieJarUnavailable);
    expect(err.reason).toBe('old');
    expect(err.message).toBe('Restart the Devvy backend to load the cookie jar.');
    await expect(cookieApi.engine()).rejects.toBeInstanceOf(CookieJarUnavailable);
    net(() => json({ detail: 'Give the cookie a name.' }, 400));
    await expect(cookieApi.save('j', emptyCookie('x.test'))).rejects.toThrow('Give the cookie a name.');
    net(() => json({ detail: [{ msg: 'Field required' }] }, 422));
    await expect(cookieApi.list('j')).rejects.toThrow('Field required');
  });

  it('never touches localStorage', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem');
    net(() => json({ jar: 'j', count: 1, cookies: [wire] }));
    await cookieApi.list('j');
    await cookieApi.save('j', { ...emptyCookie('api.test'), name: 'a', value: 'secret' });
    expect(set).not.toHaveBeenCalled();
    set.mockRestore();
  });
});
