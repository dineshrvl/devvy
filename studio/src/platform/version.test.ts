import { afterEach, describe, expect, it, vi } from 'vitest';
import { ago, APP_VERSION, compareVersions, fromOffer, offered, parseRelease, useUpdate } from './version';

describe('versions', () => {
  it('compares dotted versions numerically', () => {
    expect(compareVersions('2.10.0', '2.9.9')).toBe(1);
    expect(compareVersions('v2.0.0', '2.0')).toBe(0);
    expect(compareVersions('2.0.0-rc.1', '2.0.1')).toBe(-1);
  });
  it('sees every per-build version as newer than the old 2.0.0 builds, and orders builds', () => {
    expect(compareVersions('2.0.24', '2.0.0')).toBe(1);
    expect(compareVersions('2.0.100', '2.0.99')).toBe(1);
    expect(compareVersions('2.1.30', '2.0.99')).toBe(1);
    expect(compareVersions('2.0.24', '2.0.24')).toBe(0);
    // A release tag from before (v2.0.0-build.23) is 2.0.0: not newer than an installed 2.0.0.
    expect(compareVersions('v2.0.0-build.23', '2.0.0')).toBe(0);
  });
  it('tells the time since the last check', () => {
    const now = 10_000_000_000;
    expect(ago(null, now)).toBe('never');
    expect(ago(now - 5_000, now)).toBe('just now');
    expect(ago(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(ago(now - 3 * 3600_000, now)).toBe('3 h ago');
    expect(ago(now - 30 * 3600_000, now)).toBe('yesterday');
  });
});

describe('release information', () => {
  const update = {
    version: '2.0.24', tag: 'v2.0.24', released: '2026-12-11', notes: 'New\n\n- **A** thing',
    url: 'https://github.com/dineshrvl/devvy/releases/tag/v2.0.24',
    platforms: { 'windows-x64': { file: 'Devvy-Studio_x64-setup.exe', url: 'https://github.com/x', sha256: 'a'.repeat(64), size: 5 } },
  };
  it('reads the website latest.json and update.json alike', () => {
    expect(parseRelease({ version: '2.0.0', released: '2026-12-06', notes: '', url: 'https://github.com/dineshrvl/devvy/releases/latest' }))
      .toEqual({ version: '2.0.0', released: '2026-12-06', notes: undefined, url: 'https://github.com/dineshrvl/devvy/releases/latest' });
    expect(parseRelease(update)).toEqual({ version: '2.0.24', released: '2026-12-11', notes: 'New\n\n- **A** thing', url: update.url });
    expect(parseRelease({ ...update, version: 'v2.0.25' })?.version).toBe('2.0.25');
  });
  it('refuses what is not a release', () => {
    for (const bad of [null, 'x', [], {}, { version: '2.0.24' }, { ...update, url: 'javascript:alert(1)' }, { ...update, url: 'http://example.com' }, { ...update, version: 'latest' }, { ...update, version: 7 }]) {
      expect(parseRelease(bad)).toBeNull();
    }
  });
  it('makes the desktop answer installable only with this computer\'s installer', () => {
    const offer = { version: '2.0.24', released: '2026-12-11', notes: 'n', url: update.url, current: '2.0.0', newer: true, platform: 'windows-x64', installer: { file: 'Devvy-Studio_x64-setup.exe', size: 5, kind: 'nsis' } };
    expect(fromOffer(offer)).toMatchObject({ version: '2.0.24', install: 'app', installer: { file: 'Devvy-Studio_x64-setup.exe', size: 5, kind: 'nsis' } });
    const none = fromOffer({ ...offer, installer: null });
    expect(none).toMatchObject({ version: '2.0.24', noInstaller: true });
    expect(none?.install).toBeUndefined();
    expect(fromOffer({ ...offer, installer: { file: 'x.msi', kind: 'msi' } })?.install).toBeUndefined();
    expect(offered(fromOffer(offer), '2.0.0')?.version).toBe('2.0.24');
    expect(offered(none, '2.0.0')).toBeNull();
    expect(offered(fromOffer(offer), '2.0.24')).toBeNull();
    expect(offered(parseRelease(update), '2.0.0')?.install).toBeUndefined();
  });
});

describe('checking', () => {
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
  it('reports a newer release once, and ignores bad or older ones', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: '99.0.0', url: 'https://example.com/r' }))));
    expect(await useUpdate.getState().check(true)).toBe('newer');
    expect(useUpdate.getState().available?.version).toBe('99.0.0');
    expect(useUpdate.getState().checkedAt).toBeGreaterThan(0);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: APP_VERSION, url: 'https://example.com/r' }))));
    expect(await useUpdate.getState().check(true)).toBe('current');
    expect(useUpdate.getState().available).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: '99.0.0', url: 'javascript:alert(1)' }))));
    await useUpdate.getState().check(true);
    expect(useUpdate.getState().available).toBeNull();
  });
  it('says when it could not check, and keeps what it knew', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: '99.0.0', url: 'https://example.com/r' }))));
    await useUpdate.getState().check(true);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await useUpdate.getState().check(true)).toBe('failed');
    expect(useUpdate.getState().available?.version).toBe('99.0.0');
  });
  it('reads the release at most once a day unless asked', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ version: '99.0.0', url: 'https://example.com/r' })));
    vi.stubGlobal('fetch', f);
    await useUpdate.getState().check();
    await useUpdate.getState().check();
    expect(f).toHaveBeenCalledTimes(1);
    await useUpdate.getState().check(true);
    expect(f).toHaveBeenCalledTimes(2);
  });
});
