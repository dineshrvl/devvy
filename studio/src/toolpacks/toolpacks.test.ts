import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/usertools/sandbox', () => ({
  runUserCode: vi.fn(async (code: string, data: { input: string }) => ({ ok: true, text: `ran:${data.input}`, logs: [], code })),
}));

import { getTool, searchEntries } from '~/core/registry';
import { useLicence, type LicenceStatus } from '~/platform/license';
import { runUserCode } from '~/usertools/sandbox';
import { lockedLabel, packState } from './rules';
import { checkForPacks, installToken, loadInstalled, usePacks, addOrgKey, indexUrl } from './store';
import { compareVersions, PACK_CONTEXT, PackError, setTestKeys, verifyPack, type ToolPack } from './verify';
import keysCopy from './keys.json';
import pyFixture from './fixtures/python-signed.json';

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function keypair() {
  const kp = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const pub = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
  return { priv: kp.privateKey, pub };
}

async function sign(body: object, priv: CryptoKey, context = PACK_CONTEXT) {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const msg = new Uint8Array([...new TextEncoder().encode(context), ...bytes]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, priv, msg));
  return `${b64u(bytes)}.${b64u(sig)}`;
}

const pack = (over: Partial<ToolPack> = {}) => ({
  kid: 'test', typ: 'toolpack', id: 'example', name: 'Example pack', version: '1.0.0', released: '2026-12-01',
  channel: 'public', minPlan: 'community', category: 'text',
  tools: [{ id: 'slugify', name: 'Slugify (pack example)', description: 'Slugs', inputLanguage: 'plaintext', outputLanguage: 'plaintext', options: [], code: 'return input.toLowerCase()' }],
  ...over,
});

const status = (plan: 'community' | 'pro' | 'enterprise') =>
  ({ plan, pro: plan !== 'community', enterprise: plan === 'enterprise', activated: plan !== 'community' } as unknown as LicenceStatus);

let devvy: Awaited<ReturnType<typeof keypair>>;

beforeEach(async () => {
  devvy ??= await keypair();
  setTestKeys({ test: devvy.pub });
  localStorage.clear();
  usePacks.setState({ installed: [], orgKeys: {}, lastCheck: 0, status: '', busy: false });
  useLicence.setState({ status: null });
  vi.mocked(runUserCode).mockClear();
});

describe('verification', () => {
  it('a valid pack verifies, registers and is searchable', async () => {
    const token = await sign(pack(), devvy.priv);
    const p = await installToken(token);
    expect(p.id).toBe('example');
    const tool = getTool('pack-example-slugify');
    expect(tool?.name).toBe('Slugify (pack example)');
    expect(tool?.category).toBe('text');
    expect(tool?.description).toMatch(/^(New|Pack) · /);
    expect(searchEntries('slugify pack').some((e) => e.tool.id === 'pack-example-slugify')).toBe(true);
  });

  it('rejects a tampered pack', async () => {
    const token = await sign(pack({ minPlan: 'pro' }), devvy.priv);
    const [, sig] = token.split('.');
    const forged = `${b64u(new TextEncoder().encode(JSON.stringify(pack({ minPlan: 'community' }))))}.${sig}`;
    await expect(verifyPack(forged)).rejects.toThrow(/altered/);
  });

  it('rejects an unknown kid, a wrong typ and a licence-context signature', async () => {
    await expect(verifyPack(await sign(pack({ kid: 'nope' }), devvy.priv))).rejects.toThrow(/does not know/);
    await expect(verifyPack(await sign({ ...pack(), typ: 'licence' }, devvy.priv))).rejects.toThrow(PackError);
    await expect(verifyPack(await sign(pack(), devvy.priv, 'devvy-studio-license-v1.'))).rejects.toThrow(/altered/);
  });

  it('rejects secrets and undeclared network', async () => {
    const t = pack().tools[0];
    await expect(verifyPack(await sign(pack({ tools: [{ ...t, allowSecrets: true } as any] }), devvy.priv))).rejects.toThrow(/secrets/);
    await expect(verifyPack(await sign(pack({ tools: [{ ...t, allowNetwork: true }] }), devvy.priv))).rejects.toThrow(/network/);
    const ok = await verifyPack(await sign(pack({ permissions: { network: true }, tools: [{ ...t, allowNetwork: true }] }), devvy.priv));
    expect(ok.tools[0].allowNetwork).toBe(true);
  });

  it('verifies a token made by backend/scripts/sign_toolpack.py', async () => {
    const p = await verifyPack(pyFixture.token, { devvy: { [pyFixture.kid]: pyFixture.publicKey } });
    expect(p.tools[0].name).toBe('Slugify (pack example)');
  });

  it('ships the same Devvy keys as the backend', () => {
    const backend = JSON.parse(readFileSync(resolve(__dirname, '../../../backend/licensing/public_keys.json'), 'utf8'));
    expect(keysCopy.keys).toEqual(backend.keys);
  });
});

describe('org packs', () => {
  it('need an added org key and Enterprise', async () => {
    const org = await keypair();
    const token = await sign(pack({ id: 'acme', channel: 'org', org: 'Acme', kid: 'acme-1' }), org.priv);
    useLicence.setState({ status: status('enterprise') });
    await expect(installToken(token)).rejects.toThrow(/company's pack key/);
    // Devvy's own key never vouches for an org pack.
    await expect(installToken(await sign(pack({ id: 'acme', channel: 'org', kid: 'test' }), devvy.priv))).rejects.toThrow(PackError);
    await addOrgKey(`acme-1:${org.pub}`);
    useLicence.setState({ status: status('pro') });
    await expect(installToken(token)).rejects.toThrow(/Enterprise/);
    useLicence.setState({ status: status('enterprise') });
    await installToken(token);
    expect(getTool('pack-acme-slugify')?.description).toMatch(/^Company · /);
    // Dropping to Pro locks it again.
    useLicence.setState({ status: status('pro') });
    const { registerAll } = await import('./store');
    registerAll();
    expect(getTool('pack-acme-slugify')).toBeUndefined();
  });
});

describe('plan rules', () => {
  const today = '2026-12-06';
  const p = (over: Partial<ToolPack>) => ({ ...pack(), ...over }) as ToolPack;
  it('public packs are free for everyone as soon as they are released; Enterprise packs need Enterprise', () => {
    expect(packState(p({ minPlan: 'community' }), null, today)).toBe('active');
    // An old "pro" pack (early access) is free now: no early-access window.
    expect(packState(p({ minPlan: 'pro', freeFrom: '2027-03-01' }), null, today)).toBe('active');
    expect(packState(p({ minPlan: 'pro' }), null, today)).toBe('active');
    expect(packState(p({ minPlan: 'enterprise' }), null, today)).toBe('locked');
    expect(packState(p({ minPlan: 'enterprise' }), status('pro'), today)).toBe('locked');
    expect(packState(p({ minPlan: 'enterprise' }), status('enterprise'), today)).toBe('active');
    expect(packState(p({ minPlan: 'enterprise', freeFrom: '2026-12-06' }), null, today)).toBe('active');
    expect(packState(p({ channel: 'org' }), status('pro'), today)).toBe('org-locked');
    expect(lockedLabel(p({ minPlan: 'enterprise', freeFrom: '2027-03-01' }))).toMatch(/^Enterprise · free for everyone from /);
    expect(lockedLabel(p({ minPlan: 'enterprise' }))).not.toContain('Pro');
  });

  it('a locked pack is listed but its tools are not registered', async () => {
    await installToken(await sign(pack({ id: 'later', minPlan: 'enterprise', freeFrom: '2999-01-01' }), devvy.priv));
    expect(usePacks.getState().installed.map((x) => x.pack.id)).toEqual(['later']);
    expect(getTool('pack-later-slugify')).toBeUndefined();
    useLicence.setState({ status: status('enterprise') });
    (await import('./store')).registerAll();
    expect(getTool('pack-later-slugify')).toBeDefined();
  });
});

describe('updates and storage', () => {
  it('an update must be newer', async () => {
    await installToken(await sign(pack({ version: '1.2.0' }), devvy.priv));
    await expect(installToken(await sign(pack({ version: '1.2.0' }), devvy.priv))).rejects.toThrow(/not newer/);
    await expect(installToken(await sign(pack({ version: '1.1.9' }), devvy.priv))).rejects.toThrow(/not newer/);
    await installToken(await sign(pack({ version: '1.10.0' }), devvy.priv));
    expect(usePacks.getState().installed[0].pack.version).toBe('1.10.0');
    expect(compareVersions('2.0.0-beta.1', '2.0.0')).toBe(-1);
  });

  it('re-verifies stored packs on load and drops altered ones', async () => {
    const good = await sign(pack(), devvy.priv);
    const bad = `${b64u(new TextEncoder().encode(JSON.stringify(pack({ id: 'evil' }))))}.${good.split('.')[1]}`;
    localStorage.setItem('devvy-toolpacks', JSON.stringify({ tokens: [good, bad], orgKeys: {}, lastCheck: 0 }));
    await loadInstalled();
    expect(usePacks.getState().installed.map((x) => x.pack.id)).toEqual(['example']);
    expect(getTool('pack-example-slugify')).toBeDefined();
    expect(getTool('pack-evil-slugify')).toBeUndefined();
  });
});

describe('sandbox', () => {
  it('pack tools run through runUserCode without secrets or network', async () => {
    await installToken(await sign(pack(), devvy.priv));
    const tool = getTool('pack-example-slugify')!;
    const out = await tool.modes![0].run({ input: { src: 'Hello World' }, files: {}, opt: {}, api: {} as any, signal: new AbortController().signal });
    expect(runUserCode).toHaveBeenCalledTimes(1);
    const [code, data, opts] = vi.mocked(runUserCode).mock.calls[0];
    expect(code).toBe('return input.toLowerCase()');
    expect(data.input).toBe('Hello World');
    expect(opts?.allowNetwork).toBe(false);
    expect(out).toMatchObject({ kind: 'code', value: 'ran:Hello World' });
  });
});

describe('delivery', () => {
  it('fetches the index and installs new packs, at most every 6 hours', async () => {
    const token = await sign(pack(), devvy.priv);
    const fetchMock = vi.fn(async (url: string) => {
      if (url === indexUrl()) return new Response(JSON.stringify({ version: 1, packs: [{ id: 'example', name: 'Example', version: '1.0.0', url: 'example-1.0.0.devvypack', channel: 'public' }] }));
      if (url.endsWith('/packs/example-1.0.0.devvypack')) return new Response(token);
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const r = await checkForPacks({ now: 1_000_000_000_000 });
      expect(r.added).toEqual(['Example pack']);
      expect(getTool('pack-example-slugify')).toBeDefined();
      fetchMock.mockClear();
      await checkForPacks({ now: 1_000_000_000_000 + 3600_000 });
      expect(fetchMock).not.toHaveBeenCalled();
      await checkForPacks({ now: 1_000_000_000_000 + 7 * 3600_000 });
      expect(fetchMock).toHaveBeenCalledTimes(1); // index only: the installed version is current
    } finally { vi.unstubAllGlobals(); }
  });

  it('network failures are silent apart from the status line', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    try {
      await expect(checkForPacks({ force: true })).resolves.toMatchObject({ failed: 1 });
      expect(usePacks.getState().status).toMatch(/Could not reach/);
    } finally { vi.unstubAllGlobals(); }
  });
});
