import { afterEach, describe, expect, it, vi } from 'vitest';
import { installEngineKey, setEngine } from './engine';

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; delete (globalThis as any).__DEVVY_ENGINE__; delete (globalThis as any).__DEVVY_BACKEND_URL__; });

describe('engine key', () => {
  it('goes only to the engine, on every kind of request', async () => {
    const seen: [string, string | null][] = [];
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      seen.push([url, new Headers(init?.headers).get('X-Devvy-Key')]);
      return new Response('{}');
    }) as any;
    setEngine('http://127.0.0.1:40221/', 'k1');
    await fetch('http://127.0.0.1:40221/api/studio/x', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    await fetch(new URL('http://127.0.0.1:40221/api/'));
    await fetch('https://example.com/api/');
    await fetch('http://127.0.0.1:9999/api/');
    expect(seen).toEqual([
      ['http://127.0.0.1:40221/api/studio/x', 'k1'],
      ['http://127.0.0.1:40221/api/', 'k1'],
      ['https://example.com/api/', null],
      ['http://127.0.0.1:9999/api/', null],
    ]);
    expect((globalThis as any).__DEVVY_BACKEND_URL__).toBe('http://127.0.0.1:40221');
    // A restarted engine on a new port: the old origin no longer gets the key, and fetch is wrapped once.
    setEngine('http://127.0.0.1:50000', 'k2');
    await fetch('http://127.0.0.1:40221/api/');
    await fetch('http://127.0.0.1:50000/api/');
    expect(seen.slice(-2)).toEqual([['http://127.0.0.1:40221/api/', null], ['http://127.0.0.1:50000/api/', 'k2']]);
  });

  it('does nothing without a key', () => {
    const f = globalThis.fetch;
    installEngineKey(undefined);
    expect(globalThis.fetch).toBe(f);
  });
});
