import { describe, expect, it } from 'vitest';
import { BRAND_CONTEXT, BrandError, hexToRgb, useBrand, verifyBrand } from './brand';

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function keypair() {
  const k = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const pub = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey)));
  const sign = async (body: object, ctx = BRAND_CONTEXT) => {
    const raw = new TextEncoder().encode(JSON.stringify(body));
    const msg = new Uint8Array([...new TextEncoder().encode(ctx), ...raw]);
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, k.privateKey, msg));
    return `${b64u(raw)}.${b64u(sig)}`;
  };
  return { pub, sign };
}
const acme = { typ: 'brand', kid: 't1', org: 'Acme Ltd', name: 'Acme Tools', accent: '#2563eb', hideDevvy: true };

describe('white-labelling', () => {
  it('accepts a signed brand and rejects altered, unknown-key and wrong-context ones', async () => {
    const { pub, sign } = await keypair();
    const keys = { t1: pub };
    const b = await verifyBrand(await sign(acme), keys);
    expect(b).toMatchObject({ name: 'Acme Tools', org: 'Acme Ltd', hideDevvy: true, accent: '#2563eb' });
    const token = await sign(acme);
    const forged = `${b64u(new TextEncoder().encode(JSON.stringify({ ...acme, name: 'Evil' })))}.${token.split('.')[1]}`;
    await expect(verifyBrand(forged, keys)).rejects.toBeInstanceOf(BrandError);
    await expect(verifyBrand(await sign(acme), { other: pub })).rejects.toThrow('key');
    await expect(verifyBrand(await sign(acme, 'devvy-studio-toolpack-v1.'), keys)).rejects.toThrow('altered');
    await expect(verifyBrand(await sign({ ...acme, accent: 'red' }), keys)).rejects.toThrow('#rrggbb');
    await expect(verifyBrand(await sign({ ...acme, logo: 'javascript:alert(1)' }), keys)).rejects.toThrow('logo');
  });
  it('converts the accent for the CSS variables', () => {
    expect(hexToRgb('#2563eb')).toBe('37 99 235');
  });
  it('an imported brand applies only on Enterprise', async () => {
    const { pub, sign } = await keypair();
    const { setTestKeys } = await import('~/toolpacks/verify');
    setTestKeys({ t1: pub });
    const token = await sign(acme);
    await useBrand.getState().importToken(token, false);
    expect(useBrand.getState().brand).toBeNull();
    expect(useBrand.getState().pending?.name).toBe('Acme Tools');
    await useBrand.getState().load(true);
    expect(useBrand.getState().brand?.name).toBe('Acme Tools');
    useBrand.getState().clear();
    expect(useBrand.getState().brand).toBeNull();
    setTestKeys({});
  });
});
