import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION, compareVersions, useUpdate } from './version';

describe('versions', () => {
  it('compares dotted versions numerically', () => {
    expect(compareVersions('2.10.0', '2.9.9')).toBe(1);
    expect(compareVersions('v2.0.0', '2.0')).toBe(0);
    expect(compareVersions('2.0.0-rc.1', '2.0.1')).toBe(-1);
  });
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
  it('reports a newer release once, and ignores bad or older ones', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: '99.0.0', url: 'https://example.com/r' }))));
    await useUpdate.getState().check(true);
    expect(useUpdate.getState().available?.version).toBe('99.0.0');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: APP_VERSION, url: 'https://example.com/r' }))));
    await useUpdate.getState().check(true);
    expect(useUpdate.getState().available).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: '99.0.0', url: 'javascript:alert(1)' }))));
    await useUpdate.getState().check(true);
    expect(useUpdate.getState().available).toBeNull();
  });
});
