import { afterEach, describe, expect, it, vi } from 'vitest';

// The hosted web app, not connected to Devvy on this computer: its server answers 404 for the request proxy.
const web = vi.hoisted(() => ({ hosted: true, paired: false }));
vi.mock('~/platform/hosted', () => ({ get HOSTED() { return web.hosted; } }));
vi.mock('~/platform/localEngine', () => ({ localEngineActive: () => web.paired }));

import { browserFallbackNote, send } from '@/api/rest-send';

const built = { method: 'GET', url: 'https://api.example.com/x', headers: [] as [string, string][], missing: [] } as any;
const opts = { timeout: 5, follow: true, verifyTls: true };

afterEach(() => { vi.unstubAllGlobals(); web.hosted = true; web.paired = false; });

describe('a refused request proxy is not reported as "backend not running"', () => {
  it('on the hosted web app, a 404 from the server says where the proxy runs', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"Not found"}', { status: 404 })));
    const err = (await send(built, 'proxy', opts).then(() => new Error('sent'), (e) => e)) as Error;
    expect(err.message).toMatch(/only in the desktop app or with Devvy on your computer/);
    expect(err.message).not.toMatch(/not running/);
  });

  it('engine Automatic falls back to the browser and says why', async () => {
    const fetch = vi.fn(async (url: string) => (String(url).includes('/api/studio/http/send') ? new Response('{}', { status: 404 }) : new Response('ok', { status: 200 })));
    vi.stubGlobal('fetch', fetch);
    const r = await send(built, 'auto', opts);
    expect(r.via).toBe('browser');
    expect(r.fallback).toBe('refused');
    expect(browserFallbackNote(r.fallback)).toMatch(/desktop app or with Devvy on your computer/);
  });

  it('a backend that cannot be reached is still "not running"', async () => {
    web.hosted = false;
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const err = (await send(built, 'proxy', opts).then(() => new Error('sent'), (e) => e)) as Error;
    expect(err.message).toMatch(/not running/);
    expect(browserFallbackNote('offline')).toMatch(/not running/);
  });
});
