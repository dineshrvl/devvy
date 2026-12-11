/**
 * A company edition's own catalog (edition.json catalogUrl and catalogKey): every app of the edition
 * is subscribed to it with no set-up, checks it with the edition's key, and cannot unsubscribe it.
 * And its desktop updates (edition.json updateUrl): platform/version.ts editionRelease.
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setEditionForTests, type EditionPayload } from '~/platform/edition';
import { editionRelease } from '~/platform/version';

const edition = (config: Partial<EditionPayload['config']>): EditionPayload => ({
  config: { id: 'acme', name: 'Acme Tools', shortName: 'Acme', logo: 'logo.svg', theme: { light: {}, dark: {} }, groups: [], ...config },
  tools: [],
});

afterEach(() => { setEditionForTests(null); localStorage.clear(); vi.resetModules(); });

describe("an edition's catalog", () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'jwk' }).x!;

  it('is subscribed in every app, checked with the edition key, and stays when unsubscribed', async () => {
    setEditionForTests(edition({ catalogUrl: 'https://tools.acme.test', catalogKey: `acme-1:${pub}` }));
    const m = await import('./catalog');
    const subs = m.useCatalogs.getState().subs;
    expect(subs).toEqual([{ url: 'https://tools.acme.test/api/catalog/catalog.json', name: 'Acme tools', auto: true, managed: true }]);
    expect(m.catalogKeys()).toEqual({ 'acme-1': pub });
    expect(m.hasSubscriptions()).toBe(true);
    const body = { typ: 'toolcatalog', kid: 'acme-1', id: 'acme', name: 'Acme tools', tools: [] };
    const raw = Buffer.from(JSON.stringify(body));
    const sig = sign(null, Buffer.concat([Buffer.from(m.CATALOG_CONTEXT), raw]), privateKey);
    const file = { format: 'devvy-tool-catalog', version: 1, token: `${raw.toString('base64url')}.${sig.toString('base64url')}` };
    const r = await m.checkCatalog(subs[0], { fetcher: (async () => new Response(JSON.stringify(file))) as typeof fetch });
    expect(r.sub.error).toBeUndefined();
    m.unsubscribe(subs[0].url);
    expect(m.useCatalogs.getState().subs).toHaveLength(1);
  });

  it('says what is wrong while the key is still a placeholder, and the public app has no catalog', async () => {
    setEditionForTests(edition({ catalogUrl: 'https://tools.acme.test', catalogKey: 'TODO-key' }));
    let m = await import('./catalog');
    expect(m.catalogKeys()).toEqual({});
    setEditionForTests(null); vi.resetModules();
    m = await import('./catalog');
    expect(m.useCatalogs.getState().subs).toEqual([]);
    expect(m.managedSubscription()).toBeNull();
  });
});

describe("an edition's desktop updates", () => {
  const url = 'https://tools.acme.test/releases/desktop/latest.json';
  it('asks the built-in updater first, and installs from it', async () => {
    const r = await editionRelease(url, { invoke: async () => ({ version: '2.1.0', notes: 'Fixes' }) });
    expect(r).toEqual({ version: '2.1.0', notes: 'Fixes', released: undefined, url: 'https://tools.acme.test/releases/desktop/', install: 'edition' });
    expect(await editionRelease(url, { invoke: async () => null })).toBeNull();
  });
  it('reads latest.json when the build has no updater, and links to the folder', async () => {
    const fetcher = (async () => new Response(JSON.stringify({ version: 'v2.2.0', notes: 'n', pub_date: '2026-12-01T00:00:00Z', platforms: {} }))) as typeof fetch;
    const r = await editionRelease(url, { invoke: async () => { throw new Error('no updater'); }, fetcher });
    expect(r).toEqual({ version: '2.2.0', notes: 'n', released: '2026-12-01T00:00:00Z', url: 'https://tools.acme.test/releases/desktop/' });
    expect(await editionRelease(url, { invoke: async () => { throw new Error('x'); }, fetcher: (async () => new Response('', { status: 404 })) as typeof fetch })).toBeNull();
  });
});
