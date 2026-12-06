/** Certificates made here are checked with Node's own X.509 and key parsers, not with our decoder alone. */
import { describe, expect, it } from 'vitest';
import { X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto';
import forge from 'node-forge';
import {
  createCsr, decodeDer, decodeText, describe as describeCert, ed25519Supported, encryptedKeyPem, fingerprint, generate, generateKeyPair, parseSans, pem, pkcs12,
  readPem, readPrivateKey, sanOf, toBin, traditionalKeyPem, type CertSpec, type KeyAlg,
} from '@/misc/x509';

const day = 86_400_000;
const spec = (over: Partial<CertSpec> = {}): CertSpec => ({
  subject: { CN: 'dev.example.test', O: 'Exämple GmbH', OU: 'Platform', C: 'DE', ST: 'Berlin', L: 'Berlin', E: 'ops@example.test' },
  sans: parseSans('dev.example.test, *.dev.example.test, 127.0.0.1, ::1, ops@example.test, https://example.test/id'),
  keyUsage: ['digitalSignature', 'keyEncipherment'], extKeyUsage: ['serverAuth', 'clientAuth'], isCA: false, pathLen: null,
  notBefore: new Date(Date.UTC(2025, 0, 1)), notAfter: new Date(Date.UTC(2025, 0, 1) + 365 * day), hash: 'SHA-256', ...over,
});

describe('subject alternative names', () => {
  it('recognises DNS names, IP addresses, e-mail addresses and URIs', () => {
    expect(parseSans('a.test\n10.0.0.1; ::1, me@a.test, https://a.test/x, DNS:b.test, ip:1.2.3.4')).toEqual([
      { type: 'dns', value: 'a.test' }, { type: 'ip', value: '10.0.0.1' }, { type: 'ip', value: '::1' }, { type: 'email', value: 'me@a.test' },
      { type: 'uri', value: 'https://a.test/x' }, { type: 'dns', value: 'b.test' }, { type: 'ip', value: '1.2.3.4' },
    ]);
    expect(sanOf('*.a.test')).toEqual({ type: 'dns', value: '*.a.test' });
  });
});

describe.each<KeyAlg>(['RSA-2048', 'EC-P256', 'EC-P384', 'Ed25519'])('self-signed certificate with %s', (alg) => {
  it('is accepted by an independent parser and verifies with its own key', async () => {
    if (alg === 'Ed25519' && !(await ed25519Supported())) return;
    const g = await generate({ mode: 'self', keyAlg: alg, spec: spec({ hash: alg === 'EC-P384' ? 'SHA-384' : 'SHA-256', serialHex: '0a:1b:2c' }) });
    const x = new X509Certificate(Buffer.from(g.certDer!));
    expect(x.subject).toContain('CN=dev.example.test'); expect(x.subject).toContain('O=Exämple GmbH'); expect(x.subject).toContain('C=DE');
    expect(x.issuer).toBe(x.subject);
    expect(x.serialNumber).toBe('0A1B2C');
    expect(x.validFrom).toContain('Jan  1 00:00:00 2025'); expect(x.validTo).toContain('2026');
    expect(x.subjectAltName).toContain('DNS:dev.example.test'); expect(x.subjectAltName).toContain('DNS:*.dev.example.test');
    expect(x.subjectAltName).toContain('IP Address:127.0.0.1'); expect(x.subjectAltName).toMatch(/IP Address:(::1|0:0:0:0:0:0:0:1)/);
    expect(x.subjectAltName).toContain('email:ops@example.test'); expect(x.subjectAltName).toContain('URI:https://example.test/id');
    expect(x.ca).toBe(false);
    expect(x.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1', '1.3.6.1.5.5.7.3.2']);
    expect(x.checkHost('api.dev.example.test')).toBe('*.dev.example.test');
    expect(x.verify(x.publicKey)).toBe(true);
    // the private key is the pair of the certificate's public key, in every format we write
    const fromPkcs8 = createPrivateKey({ key: Buffer.from(g.key!.pkcs8), format: 'der', type: 'pkcs8' });
    expect(createPublicKey(fromPkcs8).export({ type: 'spki', format: 'der' }).equals(x.publicKey.export({ type: 'spki', format: 'der' }))).toBe(true);
    expect(x.checkPrivateKey(fromPkcs8)).toBe(true);
    const trad = traditionalKeyPem(g.key!);
    if (alg === 'Ed25519') expect(trad).toBeNull();
    else { expect(trad).toContain(alg.startsWith('RSA') ? 'BEGIN RSA PRIVATE KEY' : 'BEGIN EC PRIVATE KEY'); expect(x.checkPrivateKey(createPrivateKey(trad!))).toBe(true); }
    const enc = encryptedKeyPem(g.key!.pkcs8, 'correct horse');
    expect(enc).toContain('BEGIN ENCRYPTED PRIVATE KEY');
    expect(x.checkPrivateKey(createPrivateKey({ key: enc, passphrase: 'correct horse' }))).toBe(true);
    expect(() => createPrivateKey({ key: enc, passphrase: 'wrong' })).toThrow();
    // and our own reader takes them back
    expect(readPrivateKey(pem('PRIVATE KEY', g.key!.pkcs8)).kind).toBe(g.key!.kind);
    if (trad) expect(toBin(readPrivateKey(trad).pkcs8).length).toBeGreaterThan(30);
    expect(readPrivateKey(enc, 'correct horse').kind).toBe(g.key!.kind);
    expect(() => readPrivateKey(enc)).toThrow(/passphrase/);
  }, 30_000);
});

describe('decoder', () => {
  it('reads back what was written', async () => {
    const g = await generate({ mode: 'self', keyAlg: 'EC-P256', spec: spec() });
    const [d] = await decodeText(pem('CERTIFICATE', g.certDer!));
    expect(d.type).toBe('certificate'); expect(d.version).toBe(3);
    expect(d.subject.text).toBe('C=DE, ST=Berlin, L=Berlin, O=Exämple GmbH, OU=Platform, CN=dev.example.test, E=ops@example.test');
    expect(d.selfIssued).toBe(true); expect(d.signatureValid).toBe(true); expect(d.isCA).toBe(false);
    expect(d.publicKey).toMatchObject({ algorithm: 'ECDSA', bits: 256 });
    expect(d.signatureAlgorithm).toBe('ecdsa-with-SHA256');
    expect(d.sans).toHaveLength(6); expect(d.sans[2]).toEqual({ type: 'ip', value: '127.0.0.1' });
    expect(d.extensions.map((e) => e.name)).toEqual(['basicConstraints', 'keyUsage', 'extKeyUsage', 'subjectAltName', 'subjectKeyIdentifier', 'authorityKeyIdentifier']);
    expect(d.notAfter!.getTime() - d.notBefore!.getTime()).toBe(365 * day);
    const text = describeCert(d, { sha1: await fingerprint(d.der, 'SHA-1'), sha256: await fingerprint(d.der, 'SHA-256') });
    expect(text).toContain('Signature:            valid'); expect(text).toContain('digitalSignature, keyEncipherment'); expect(text).toMatch(/SHA-256 fingerprint: {2}([0-9A-F]{2}:){31}[0-9A-F]{2}/);
    expect(await fingerprint(d.der, 'SHA-256')).toBe(new X509Certificate(Buffer.from(d.der)).fingerprint256);
    // a tampered certificate no longer verifies
    const bad = new Uint8Array(g.certDer!); bad[bad.length - 5] ^= 0xff;
    expect((await decodeDer(bad)).signatureValid).toBe(false);
    await expect(decodeText('hello')).rejects.toThrow(/No certificate found/);
    await expect(decodeText(pem('PRIVATE KEY', g.key!.pkcs8))).rejects.toThrow(/private key/);
  });
  it('reads RSA key sizes and base64 DER without PEM armour', async () => {
    const g = await generate({ mode: 'self', keyAlg: 'RSA-2048', spec: spec({ hash: 'SHA-512' }) });
    const [d] = await decodeText(Buffer.from(g.certDer!).toString('base64'));
    expect(d.publicKey).toMatchObject({ algorithm: 'RSA', bits: 2048 });
    expect(d.signatureAlgorithm).toBe('sha512WithRSAEncryption'); expect(d.signatureValid).toBe(true);
  }, 30_000);
});

describe('signing requests and a local CA', () => {
  it('creates a CSR that verifies and carries the requested extensions', async () => {
    const g = await generate({ mode: 'csr', keyAlg: 'EC-P256', spec: spec() });
    const text = pem('CERTIFICATE REQUEST', g.csrDer!);
    const [d] = await decodeText(text);
    expect(d.type).toBe('csr'); expect(d.signatureValid).toBe(true); expect(d.subject.parts.find((p) => p.key === 'CN')!.value).toBe('dev.example.test');
    expect(d.sans.map((s) => s.value)).toContain('*.dev.example.test');
    expect(d.extensions.map((e) => e.name)).toEqual(['keyUsage', 'extKeyUsage', 'subjectAltName']);
    // forge can read RSA requests: an independent check of the structure
    const rsa = await generateKeyPair('RSA-2048');
    const csr = forge.pki.certificationRequestFromPem(pem('CERTIFICATE REQUEST', await createCsr(spec(), rsa)));
    expect(csr.verify()).toBe(true); expect(csr.subject.getField('CN').value).toBe('dev.example.test');
  }, 30_000);
  it('creates a CA and a leaf that chains to it', async () => {
    const g = await generate({ mode: 'ca', keyAlg: 'EC-P256', spec: spec(), ca: { subject: { CN: 'Dev Root CA', O: 'Example' }, days: 3650, keyAlg: 'EC-P384', pathLen: 0 } });
    const ca = new X509Certificate(Buffer.from(g.caCertDer!)); const leaf = new X509Certificate(Buffer.from(g.certDer!));
    expect(ca.ca).toBe(true); expect(ca.verify(ca.publicKey)).toBe(true);
    expect(leaf.ca).toBe(false); expect(leaf.issuer).toBe(ca.subject);
    expect(leaf.verify(ca.publicKey)).toBe(true); expect(leaf.checkIssued(ca)).toBe(true);
    expect(g.chainDer).toHaveLength(2);
    const d = await decodeDer(g.caCertDer!);
    expect(d.extensions.find((e) => e.name === 'basicConstraints')!.text).toBe('CA: yes, path length 0');
  });
  it('signs a pasted CSR with a pasted CA certificate and key, keeping the CSR subject and names', async () => {
    const root = await generate({ mode: 'self', keyAlg: 'RSA-2048', spec: spec({ subject: { CN: 'Pasted CA' }, sans: [], isCA: true, keyUsage: ['keyCertSign', 'cRLSign'], extKeyUsage: [] }) });
    const req = await generate({ mode: 'csr', keyAlg: 'EC-P256', spec: spec({ subject: { CN: 'svc.internal' }, sans: parseSans('svc.internal') }) });
    const input = { mode: 'sign' as const, keyAlg: 'EC-P256' as const, spec: spec({ sans: [] }), caCertPem: pem('CERTIFICATE', root.certDer!), csrPem: pem('CERTIFICATE REQUEST', req.csrDer!) };
    const out = await generate({ ...input, caKeyPem: encryptedKeyPem(root.key!.pkcs8, 'pw'), caKeyPassphrase: 'pw' });
    const leaf = new X509Certificate(Buffer.from(out.certDer!)); const ca = new X509Certificate(Buffer.from(root.certDer!));
    expect(out.key).toBeUndefined();
    expect(leaf.subject).toBe('CN=svc.internal'); expect(leaf.subjectAltName).toBe('DNS:svc.internal');
    expect(leaf.verify(ca.publicKey)).toBe(true); expect(leaf.checkIssued(ca)).toBe(true);
    expect(leaf.checkPrivateKey(createPrivateKey({ key: Buffer.from(req.key!.pkcs8), format: 'der', type: 'pkcs8' }))).toBe(true);
    // wrong key, non-CA certificate, damaged CSR
    const other = await generateKeyPair('RSA-2048');
    await expect(generate({ ...input, caKeyPem: pem('PRIVATE KEY', other.pkcs8) })).rejects.toThrow(/does not belong/);
    const notCa = await generate({ mode: 'self', keyAlg: 'EC-P256', spec: spec() });
    await expect(generate({ ...input, caCertPem: pem('CERTIFICATE', notCa.certDer!), caKeyPem: pem('PRIVATE KEY', notCa.key!.pkcs8) })).rejects.toThrow(/not a CA/);
    const broken = new Uint8Array(req.csrDer!); broken[broken.length - 3] ^= 1;
    await expect(generate({ ...input, caKeyPem: pem('PRIVATE KEY', root.key!.pkcs8), csrPem: pem('CERTIFICATE REQUEST', broken) })).rejects.toThrow(/not valid/);
    // without a CSR a new key is made
    const fresh = await generate({ ...input, csrPem: '', spec: spec(), caKeyPem: traditionalKeyPem(root.key!)! });
    expect(fresh.key).toBeDefined(); expect(new X509Certificate(Buffer.from(fresh.certDer!)).verify(ca.publicKey)).toBe(true);
  }, 60_000);
  it('rejects impossible input', async () => {
    await expect(generate({ mode: 'self', keyAlg: 'EC-P256', spec: spec({ notAfter: new Date(0) }) })).rejects.toThrow(/end after/);
    await expect(generate({ mode: 'self', keyAlg: 'EC-P256', spec: spec({ subject: {}, sans: [] }) })).rejects.toThrow(/common name/);
    expect(() => readPrivateKey('nothing here')).toThrow(/No private key/);
  });
});

describe('PKCS#12', () => {
  it.each<KeyAlg>(['RSA-2048', 'EC-P256'])('packs a %s key and chain that open with the password', async (alg) => {
    const g = await generate({ mode: 'ca', keyAlg: alg, spec: spec(), ca: { subject: { CN: 'P12 CA' }, days: 30, keyAlg: 'EC-P256', pathLen: null } });
    const p12 = pkcs12(g.key!.pkcs8, g.chainDer, 'secret', 'dev');
    const parsed = forge.asn1.fromDer(toBin(p12));
    expect(() => forge.pkcs12.pkcs12FromAsn1(parsed, true, 'wrong')).toThrow();
    if (alg.startsWith('RSA')) {
      const bag = forge.pkcs12.pkcs12FromAsn1(parsed, false, 'secret');
      expect(bag.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag]!).toHaveLength(2);
      expect(bag.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag]!).toHaveLength(1);
    }
    // forge's RSA-only helpers are put back afterwards
    expect(typeof forge.pki.privateKeyToAsn1(forge.pki.rsa.generateKeyPair(512).privateKey)).toBe('object');
    expect(readPem(pem('X', new Uint8Array([1, 2, 3])))[0]).toMatchObject({ label: 'X' });
  }, 60_000);
});

/* ----- the screen itself, mounted with real data (editors and charts are stand-ins) ----- */
import { afterEach, beforeAll, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('pre', { 'data-testid': 'editor' }, p.value ?? '');
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});
vi.mock('echarts-for-react', () => ({ default: () => createElement('div', { 'data-testid': 'chart' }) }));

let root: Root | null = null; let host: HTMLElement | null = null;
// React flushes updates when an act() scope ends, so wait in short slices to let chains of effects run
const settle = async (ms = 1200) => { for (let t = 0; t < ms; t += 60) await act(async () => { await new Promise((r) => setTimeout(r, 60)); }); };
async function mountView(load: () => Promise<{ default: unknown }>, tabId: string) {
  const View = (await load()).default as ComponentType<{ tabId: string; fullscreen: boolean }>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(View, { tabId, fullscreen: false })); });
  await settle();
  return host;
}
const editors = () => [...host!.querySelectorAll('[data-testid=editor]')].map((e) => e.textContent ?? '');
const click = async (label: string) => {
  const b = [...host!.querySelectorAll('button')].find((x) => x.textContent?.trim() === label || x.getAttribute('aria-label') === label);
  if (!b) throw new Error(`no button "${label}"`);
  await act(async () => { b.click(); }); await settle(300);
};
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  delete (globalThis as any).Worker; // the JSON client then runs its engine inline
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
afterEach(async () => { if (root) await act(async () => { root!.unmount(); }); host?.remove(); root = null; host = null; localStorage.clear(); });

describe('the screen', () => {
  it('generates a certificate, shows every output and keeps keys out of the saved tab', async () => {
    const h = await mountView(() => import('./_views/SSLCertGenerator'), 'ssl1');
    expect(h.textContent).toContain('Nothing generated yet');
    // the tab strip also has a "Generate" entry: the action button is the last one
    const go = [...h.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Generate').pop()!;
    await act(async () => { go.click(); }); await settle(900);
    expect(h.textContent).toContain('-----BEGIN CERTIFICATE-----');
    for (const label of ['Certificate', 'Private key', 'Key (SEC1)', 'Public key', 'Details']) expect([...h.querySelectorAll('button')].some((b) => b.textContent?.trim() === label), label).toBe(true);
    await click('Details');
    expect(h.textContent).toContain('Subject:              CN=localhost');
    expect(h.textContent).toContain('DNS: localhost, IP: 127.0.0.1, IP: ::1');
    expect(h.textContent).toContain('Signature:            valid');
    await click('Private key');
    expect(h.textContent).toContain('-----BEGIN PRIVATE KEY-----');
    await settle(600); // the Adapter stores the tab
    const stored = localStorage.getItem('devvy:legacy:ssl1') ?? '';
    expect(stored).toContain('"CN":"localhost"');
    expect(stored).not.toContain('PRIVATE KEY'); expect(stored).not.toContain('BEGIN CERTIFICATE');
  }, 30_000);
  it('decodes a pasted certificate', async () => {
    const g = await generate({ mode: 'self', keyAlg: 'EC-P256', spec: spec({ notBefore: new Date(Date.now() - day), notAfter: new Date(Date.now() + 90 * day) }) });
    const h = await mountView(() => import('./_views/SSLCertGenerator'), 'ssl2');
    await click('Decode');
    const area = h.querySelector('textarea[placeholder^="Paste one or more"]') as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(area, pem('CERTIFICATE', g.certDer!)); area.dispatchEvent(new Event('input', { bubbles: true })); });
    await settle(600);
    expect(h.textContent).toContain('dev.example.test'); expect(h.textContent).toContain('Self-signed'); expect(h.textContent).toMatch(/Valid, (89|90) days left/);
    expect(h.textContent).toContain('ecdsa-with-SHA256');
  }, 30_000);
});
