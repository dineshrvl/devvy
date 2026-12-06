/**
 * X.509 for the SSL Certificate Generator: keys, certificates, signing requests, a local CA,
 * PKCS#12 and a decoder. Keys are generated and used through WebCrypto (off the main thread,
 * RSA, ECDSA and Ed25519); the ASN.1 structures are built with node-forge's encoder, which
 * on its own only knows RSA certificates.
 */
import forge from 'node-forge';

const asn1 = forge.asn1;
const { Class, Type } = asn1;
const U = Class.UNIVERSAL;

export type KeyAlg = 'RSA-2048' | 'RSA-3072' | 'RSA-4096' | 'EC-P256' | 'EC-P384' | 'Ed25519';
export type HashAlg = 'SHA-256' | 'SHA-384' | 'SHA-512';
export type KeyKind = 'rsa' | 'ec' | 'ed25519';
export interface Subject { CN?: string; O?: string; OU?: string; C?: string; ST?: string; L?: string; E?: string }
export interface San { type: 'dns' | 'ip' | 'email' | 'uri'; value: string }
export const KEY_USAGES = ['digitalSignature', 'nonRepudiation', 'keyEncipherment', 'dataEncipherment', 'keyAgreement', 'keyCertSign', 'cRLSign'] as const;
export const EXT_KEY_USAGES = ['serverAuth', 'clientAuth', 'codeSigning', 'emailProtection', 'timeStamping'] as const;
export interface CertSpec {
  subject: Subject; sans: San[];
  keyUsage: string[]; extKeyUsage: string[];
  isCA: boolean; pathLen?: number | null;
  notBefore: Date; notAfter: Date;
  /** Hex. Empty: a random 127-bit serial. */
  serialHex?: string;
  hash: HashAlg;
}
export interface KeyPair { alg: KeyAlg; kind: KeyKind; curve?: 'P-256' | 'P-384'; pkcs8: Uint8Array; spki: Uint8Array }
export interface Signer { kind: KeyKind; curve?: 'P-256' | 'P-384'; pkcs8: Uint8Array }

const OID = {
  rsa: '1.2.840.113549.1.1.1', ec: '1.2.840.10045.2.1', ed25519: '1.3.101.112', p256: '1.2.840.10045.3.1.7', p384: '1.3.132.0.34', p521: '1.3.132.0.35',
  extensionRequest: '1.2.840.113549.1.9.14', ski: '2.5.29.14', aki: '2.5.29.35',
};
const SIG_OID: Record<string, string> = {
  'rsa:SHA-256': '1.2.840.113549.1.1.11', 'rsa:SHA-384': '1.2.840.113549.1.1.12', 'rsa:SHA-512': '1.2.840.113549.1.1.13',
  'ec:SHA-256': '1.2.840.10045.4.3.2', 'ec:SHA-384': '1.2.840.10045.4.3.3', 'ec:SHA-512': '1.2.840.10045.4.3.4', ed25519: OID.ed25519,
};
const SIG_NAME: Record<string, { name: string; kind: KeyKind; hash?: HashAlg }> = {
  '1.2.840.113549.1.1.5': { name: 'sha1WithRSAEncryption', kind: 'rsa' }, '1.2.840.113549.1.1.11': { name: 'sha256WithRSAEncryption', kind: 'rsa', hash: 'SHA-256' },
  '1.2.840.113549.1.1.12': { name: 'sha384WithRSAEncryption', kind: 'rsa', hash: 'SHA-384' }, '1.2.840.113549.1.1.13': { name: 'sha512WithRSAEncryption', kind: 'rsa', hash: 'SHA-512' },
  '1.2.840.113549.1.1.10': { name: 'RSASSA-PSS', kind: 'rsa' },
  '1.2.840.10045.4.3.2': { name: 'ecdsa-with-SHA256', kind: 'ec', hash: 'SHA-256' }, '1.2.840.10045.4.3.3': { name: 'ecdsa-with-SHA384', kind: 'ec', hash: 'SHA-384' },
  '1.2.840.10045.4.3.4': { name: 'ecdsa-with-SHA512', kind: 'ec', hash: 'SHA-512' }, [OID.ed25519]: { name: 'Ed25519', kind: 'ed25519' },
};
const CURVE_NAME: Record<string, string> = { [OID.p256]: 'P-256 (prime256v1)', [OID.p384]: 'P-384 (secp384r1)', [OID.p521]: 'P-521 (secp521r1)' };

/* ----- bytes ----- */
export const toBin = (u8: Uint8Array): string => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return s; };
export const fromBin = (s: string): Uint8Array => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
export const toHex = (u8: Uint8Array, sep = '') => [...u8].map((b) => b.toString(16).padStart(2, '0')).join(sep);
const parse = (der: Uint8Array | string) => asn1.fromDer(typeof der === 'string' ? der : toBin(der), { decodeBitStrings: false } as any);
const derOf = (node: forge.asn1.Asn1): Uint8Array => fromBin(asn1.toDer(node).getBytes());
const oidNode = (oid: string) => asn1.create(U, Type.OID, false, asn1.oidToDer(oid).getBytes());
const seq = (...items: forge.asn1.Asn1[]) => asn1.create(U, Type.SEQUENCE, true, items);
const oidOf = (node: forge.asn1.Asn1) => asn1.derToOid(node.value as string);
const buf = (u8: Uint8Array): ArrayBuffer => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;

export function pem(label: string, der: Uint8Array): string {
  const b64 = forge.util.encode64(toBin(der));
  return `-----BEGIN ${label}-----\n${b64.match(/.{1,64}/g)!.join('\n')}\n-----END ${label}-----\n`;
}
export interface PemBlock { label: string; der: Uint8Array; headers: string }
export function readPem(text: string): PemBlock[] {
  const out: PemBlock[] = [];
  const re = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const body = m[2].replace(/\r/g, '');
    const split = body.includes(':') ? body.lastIndexOf('\n\n') : -1;
    const headers = split >= 0 ? body.slice(0, split).trim() : '';
    out.push({ label: m[1], headers, der: fromBin(forge.util.decode64((split >= 0 ? body.slice(split) : body).replace(/\s+/g, ''))) });
  }
  return out;
}

/** Length of the TLV that starts at `at` (header and contents). */
function tlvLength(u8: Uint8Array, at: number): number {
  let i = at + 1; let len = u8[i++];
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let k = 0; k < n; k++) len = len * 256 + u8[i++]; }
  return i - at + len;
}
/** The bytes of the first element inside the outer SEQUENCE: exactly what was signed. */
function signedPart(der: Uint8Array): Uint8Array {
  let i = 1; const first = der[i++];
  if (first & 0x80) i += first & 0x7f;
  return der.subarray(i, i + tlvLength(der, i));
}

/* ----- keys ----- */
const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('This environment has no WebCrypto, which key generation needs.');
  return s;
};
const genParams = (alg: KeyAlg, hash: HashAlg): any =>
  alg.startsWith('RSA') ? { name: 'RSASSA-PKCS1-v1_5', modulusLength: Number(alg.slice(4)), publicExponent: new Uint8Array([1, 0, 1]), hash }
    : alg === 'EC-P256' ? { name: 'ECDSA', namedCurve: 'P-256' } : alg === 'EC-P384' ? { name: 'ECDSA', namedCurve: 'P-384' } : { name: 'Ed25519' };
const importParams = (s: { kind: KeyKind; curve?: string }, hash: HashAlg): any =>
  s.kind === 'rsa' ? { name: 'RSASSA-PKCS1-v1_5', hash } : s.kind === 'ec' ? { name: 'ECDSA', namedCurve: s.curve } : { name: 'Ed25519' };
const signParams = (s: { kind: KeyKind }, hash: HashAlg): any => (s.kind === 'rsa' ? { name: 'RSASSA-PKCS1-v1_5' } : s.kind === 'ec' ? { name: 'ECDSA', hash } : { name: 'Ed25519' });

export async function ed25519Supported(): Promise<boolean> {
  try { await subtle().generateKey({ name: 'Ed25519' } as any, true, ['sign', 'verify']); return true; } catch { return false; }
}

export async function generateKeyPair(alg: KeyAlg): Promise<KeyPair> {
  let pair: CryptoKeyPair;
  try { pair = (await subtle().generateKey(genParams(alg, 'SHA-256'), true, ['sign', 'verify'])) as CryptoKeyPair; }
  catch (e) { throw new Error(alg === 'Ed25519' ? 'This browser cannot generate Ed25519 keys. Choose ECDSA P-256 or RSA.' : `Key generation failed: ${(e as Error).message}`); }
  const [pkcs8, spki] = await Promise.all([subtle().exportKey('pkcs8', pair.privateKey), subtle().exportKey('spki', pair.publicKey)]);
  return { alg, kind: alg.startsWith('RSA') ? 'rsa' : alg === 'Ed25519' ? 'ed25519' : 'ec', curve: alg === 'EC-P256' ? 'P-256' : alg === 'EC-P384' ? 'P-384' : undefined, pkcs8: new Uint8Array(pkcs8), spki: new Uint8Array(spki) };
}

function algOfKeyInfo(algId: forge.asn1.Asn1): { kind: KeyKind; curve?: 'P-256' | 'P-384'; curveOid?: string } {
  const parts = algId.value as forge.asn1.Asn1[];
  const oid = oidOf(parts[0]);
  if (oid === OID.rsa) return { kind: 'rsa' };
  if (oid === OID.ed25519) return { kind: 'ed25519' };
  if (oid === OID.ec) {
    const curveOid = parts[1] && parts[1].type === Type.OID ? oidOf(parts[1]) : '';
    return { kind: 'ec', curveOid, curve: curveOid === OID.p256 ? 'P-256' : curveOid === OID.p384 ? 'P-384' : undefined };
  }
  throw new Error(`Unsupported key algorithm (${oid}). RSA, ECDSA P-256 / P-384 and Ed25519 keys are supported.`);
}

/** Read a private key from PEM: PKCS#8, encrypted PKCS#8, traditional RSA or EC (SEC1). */
export function readPrivateKey(text: string, passphrase = ''): Signer {
  const blocks = readPem(text);
  const block = blocks.find((b) => /PRIVATE KEY/.test(b.label));
  if (!block) throw new Error('No private key found. Paste a PEM block that starts with -----BEGIN PRIVATE KEY----- (or RSA / EC / ENCRYPTED PRIVATE KEY).');
  let info: forge.asn1.Asn1;
  if (block.label === 'ENCRYPTED PRIVATE KEY') {
    if (!passphrase) throw new Error('This private key is encrypted. Enter its passphrase.');
    const dec = forge.pki.decryptPrivateKeyInfo(asn1.fromDer(toBin(block.der)), passphrase);
    if (!dec) throw new Error('The passphrase does not open this private key.');
    info = parse(asn1.toDer(dec).getBytes());
  } else if (block.label === 'RSA PRIVATE KEY') {
    if (/ENCRYPTED/.test(block.headers)) {
      const key = forge.pki.decryptRsaPrivateKey(text.slice(text.indexOf('-----BEGIN RSA')), passphrase);
      if (!key) throw new Error(passphrase ? 'The passphrase does not open this private key.' : 'This private key is encrypted. Enter its passphrase.');
      info = parse(asn1.toDer(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(key))).getBytes());
    } else info = seq(asn1.create(U, Type.INTEGER, false, '\x00'), seq(oidNode(OID.rsa), asn1.create(U, Type.NULL, false, '')), asn1.create(U, Type.OCTETSTRING, false, toBin(block.der)));
  } else if (block.label === 'EC PRIVATE KEY') {
    const sec1 = parse(block.der); const items = sec1.value as forge.asn1.Asn1[];
    const params = items.find((x) => x.tagClass === Class.CONTEXT_SPECIFIC && x.type === 0);
    if (!params) throw new Error('This EC key does not name its curve. Convert it to PKCS#8 first (openssl pkcs8 -topk8 -nocrypt).');
    info = seq(asn1.create(U, Type.INTEGER, false, '\x00'), seq(oidNode(OID.ec), (params.value as forge.asn1.Asn1[])[0]), asn1.create(U, Type.OCTETSTRING, false, toBin(block.der)));
  } else info = parse(block.der);
  const a = algOfKeyInfo((info.value as forge.asn1.Asn1[])[1]);
  if (a.kind === 'ec' && !a.curve) throw new Error('Only the P-256 and P-384 curves are supported for signing.');
  return { kind: a.kind, curve: a.curve, pkcs8: derOf(info) };
}

function rawToDerSig(raw: Uint8Array): Uint8Array {
  const half = raw.length / 2;
  const int = (b: Uint8Array) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; let v = toBin(b.subarray(i)); if (v.charCodeAt(0) & 0x80) v = `\x00${v}`; return asn1.create(U, Type.INTEGER, false, v); };
  return derOf(seq(int(raw.subarray(0, half)), int(raw.subarray(half))));
}
function derToRawSig(der: Uint8Array, size: number): Uint8Array {
  const parts = parse(der).value as forge.asn1.Asn1[];
  const out = new Uint8Array(size * 2);
  parts.forEach((p, i) => { let b = fromBin(p.value as string); while (b.length > size && b[0] === 0) b = b.subarray(1); out.set(b, i * size + size - b.length); });
  return out;
}

async function sign(signer: Signer, hash: HashAlg, data: Uint8Array): Promise<Uint8Array> {
  const key = await subtle().importKey('pkcs8', buf(signer.pkcs8), importParams(signer, hash), false, ['sign']);
  const sig = new Uint8Array(await subtle().sign(signParams(signer, hash), key, buf(data)));
  return signer.kind === 'ec' ? rawToDerSig(sig) : sig;
}
const sigAlgId = (signer: Signer, hash: HashAlg) => {
  const oid = signer.kind === 'ed25519' ? SIG_OID.ed25519 : SIG_OID[`${signer.kind}:${hash}`];
  return signer.kind === 'rsa' ? seq(oidNode(oid), asn1.create(U, Type.NULL, false, '')) : seq(oidNode(oid));
};

/** Check a signature made over `data` with the public key in `spki`. null: the algorithm cannot be checked here. */
export async function verify(spki: Uint8Array, sigOid: string, signature: Uint8Array, data: Uint8Array): Promise<boolean | null> {
  const alg = SIG_NAME[sigOid];
  if (!alg || (alg.kind !== 'ed25519' && !alg.hash)) return null;
  try {
    const info = algOfKeyInfo((parse(spki).value as forge.asn1.Asn1[])[0]);
    if (info.kind !== alg.kind || (info.kind === 'ec' && !info.curve)) return null;
    const key = await subtle().importKey('spki', buf(spki), importParams(info, alg.hash ?? 'SHA-256'), false, ['verify']);
    const sig = info.kind === 'ec' ? derToRawSig(signature, info.curve === 'P-384' ? 48 : 32) : signature;
    return await subtle().verify(signParams(info, alg.hash ?? 'SHA-256'), key, buf(sig), buf(data));
  } catch { return null; }
}

/* ----- names and extensions ----- */
const NAME_ORDER: [keyof Subject, string, number][] = [
  ['C', 'countryName', Type.PRINTABLESTRING], ['ST', 'stateOrProvinceName', Type.UTF8], ['L', 'localityName', Type.UTF8], ['O', 'organizationName', Type.UTF8],
  ['OU', 'organizationalUnitName', Type.UTF8], ['CN', 'commonName', Type.UTF8], ['E', 'emailAddress', Type.IA5STRING],
];
export function nameToAsn1(subject: Subject): forge.asn1.Asn1 {
  const attrs = NAME_ORDER.filter(([k]) => (subject[k] ?? '').trim()).map(([k, name, tag]) => ({ name, value: subject[k]!.trim(), valueTagClass: tag as any }));
  const c = forge.pki.createCertificate();
  c.setSubject(attrs as any);
  return forge.pki.distinguishedNameToAsn1(c.subject as any);
}

const isIp = (v: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(v) || (v.includes(':') && /^[0-9a-fA-F:.]+$/.test(v));
/** Guess what a subject alternative name is from how it looks. */
export function sanOf(value: string): San {
  const v = value.trim();
  if (/^(dns|ip|email|uri):/i.test(v)) { const i = v.indexOf(':'); return { type: v.slice(0, i).toLowerCase() as San['type'], value: v.slice(i + 1).trim() }; }
  if (isIp(v)) return { type: 'ip', value: v };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return { type: 'uri', value: v };
  if (/^[^@\s]+@[^@\s]+$/.test(v)) return { type: 'email', value: v };
  return { type: 'dns', value: v };
}
export const parseSans = (text: string): San[] => text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).map(sanOf);

function keyId(spki: Uint8Array): string {
  const bits = (parse(spki).value as forge.asn1.Asn1[])[1].value as string;
  return forge.md.sha1.create().update(bits.slice(1)).digest().getBytes();
}

function extensionsAsn1(spec: Pick<CertSpec, 'sans' | 'keyUsage' | 'extKeyUsage' | 'isCA' | 'pathLen'>, subjectSpki: Uint8Array | null, issuerSpki: Uint8Array | null, forCsr = false): forge.asn1.Asn1 | null {
  const exts: any[] = [];
  if (!forCsr || spec.isCA) {
    const bc: any = { name: 'basicConstraints', critical: true, cA: !!spec.isCA };
    if (spec.isCA && spec.pathLen !== null && spec.pathLen !== undefined && spec.pathLen >= 0) bc.pathLenConstraint = spec.pathLen;
    exts.push(bc);
  }
  if (spec.keyUsage.length) exts.push({ name: 'keyUsage', critical: true, ...Object.fromEntries(spec.keyUsage.map((k) => [k, true])) });
  if (spec.extKeyUsage.length) exts.push({ name: 'extKeyUsage', ...Object.fromEntries(spec.extKeyUsage.map((k) => [k, true])) });
  if (spec.sans.length) {
    exts.push({ name: 'subjectAltName', altNames: spec.sans.map((s) => (s.type === 'ip' ? { type: 7, ip: s.value } : { type: s.type === 'dns' ? 2 : s.type === 'email' ? 1 : 6, value: s.value })) });
  }
  if (subjectSpki) exts.push({ id: OID.ski, name: 'subjectKeyIdentifier', value: asn1.toDer(asn1.create(U, Type.OCTETSTRING, false, keyId(subjectSpki))).getBytes() });
  if (issuerSpki) exts.push({ id: OID.aki, name: 'authorityKeyIdentifier', value: asn1.toDer(seq(asn1.create(Class.CONTEXT_SPECIFIC, 0, false, keyId(issuerSpki)))).getBytes() });
  if (!exts.length) return null;
  const c = forge.pki.createCertificate();
  try { c.setExtensions(exts); }
  catch (e) { throw new Error(/ip/i.test(String((e as Error).message)) ? 'A subject alternative name is not a valid IP address.' : `An extension is not valid: ${(e as Error).message}`); }
  // forge returns the [3] wrapper a certificate uses; callers add their own wrapper around the SEQUENCE
  return ((forge.pki as any).certificateExtensionsToAsn1(c.extensions as any).value as forge.asn1.Asn1[])[0];
}

function serialNode(hex?: string): forge.asn1.Asn1 {
  let h = (hex ?? '').replace(/[^0-9a-fA-F]/g, '');
  if (!h) { const r = globalThis.crypto.getRandomValues(new Uint8Array(16)); r[0] = (r[0] & 0x7f) | 0x01; h = toHex(r); }
  if (h.length % 2) h = `0${h}`;
  h = h.replace(/^(00)+(?=..)/, '');
  if (parseInt(h.slice(0, 2), 16) & 0x80) h = `00${h}`;
  return asn1.create(U, Type.INTEGER, false, forge.util.hexToBytes(h));
}
const timeNode = (d: Date) => (d.getUTCFullYear() < 2050 ? asn1.create(U, Type.UTCTIME, false, asn1.dateToUtcTime(d)) : asn1.create(U, Type.GENERALIZEDTIME, false, asn1.dateToGeneralizedTime(d)));

/* ----- building ----- */
export interface Issuer { name: forge.asn1.Asn1; spki: Uint8Array; signer: Signer }

/** Create a certificate for `subjectSpki`. Without an issuer it is self-signed with `selfSigner`. */
export async function createCertificate(spec: CertSpec, subjectSpki: Uint8Array, selfSigner: Signer | null, issuer?: Issuer, subjectName?: forge.asn1.Asn1): Promise<Uint8Array> {
  if (!(spec.notAfter > spec.notBefore)) throw new Error('The certificate must end after it starts.');
  const name = subjectName ?? nameToAsn1(spec.subject);
  if (!(name.value as unknown[]).length && !spec.sans.length) throw new Error('Give the certificate a common name or at least one subject alternative name.');
  const signer = issuer?.signer ?? selfSigner;
  if (!signer) throw new Error('No key to sign the certificate with.');
  const exts = extensionsAsn1(spec, subjectSpki, issuer ? issuer.spki : subjectSpki);
  const tbs = seq(
    asn1.create(Class.CONTEXT_SPECIFIC, 0, true, [asn1.create(U, Type.INTEGER, false, '\x02')]),
    serialNode(spec.serialHex), sigAlgId(signer, spec.hash), issuer?.name ?? name,
    seq(timeNode(spec.notBefore), timeNode(spec.notAfter)), name, parse(subjectSpki),
    ...(exts ? [asn1.create(Class.CONTEXT_SPECIFIC, 3, true, [exts])] : []),
  );
  const sig = await sign(signer, spec.hash, derOf(tbs));
  return derOf(seq(tbs, sigAlgId(signer, spec.hash), asn1.create(U, Type.BITSTRING, false, `\x00${toBin(sig)}`)));
}

export async function createCsr(spec: Pick<CertSpec, 'subject' | 'sans' | 'keyUsage' | 'extKeyUsage' | 'isCA' | 'pathLen' | 'hash'>, key: KeyPair): Promise<Uint8Array> {
  const exts = extensionsAsn1(spec, null, null, true);
  const attrs = exts ? [seq(oidNode(OID.extensionRequest), asn1.create(U, Type.SET, true, [exts]))] : [];
  const info = seq(asn1.create(U, Type.INTEGER, false, '\x00'), nameToAsn1(spec.subject), parse(key.spki), asn1.create(Class.CONTEXT_SPECIFIC, 0, true, attrs));
  const sig = await sign(key, spec.hash, derOf(info));
  return derOf(seq(info, sigAlgId(key, spec.hash), asn1.create(U, Type.BITSTRING, false, `\x00${toBin(sig)}`)));
}

/* ----- key formats ----- */
/** The traditional PEM form: "RSA PRIVATE KEY" (PKCS#1) or "EC PRIVATE KEY" (SEC1). Ed25519 has none. */
export function traditionalKeyPem(key: { kind: KeyKind; pkcs8: Uint8Array }): string | null {
  const info = parse(key.pkcs8).value as forge.asn1.Asn1[];
  const inner = fromBin(info[2].value as string);
  if (key.kind === 'rsa') return pem('RSA PRIVATE KEY', inner);
  if (key.kind === 'ec') {
    const items = [...(parse(inner).value as forge.asn1.Asn1[])];
    if (!items.some((x) => x.tagClass === Class.CONTEXT_SPECIFIC && x.type === 0)) {
      const curve = ((info[1].value as forge.asn1.Asn1[])[1]);
      items.splice(2, 0, asn1.create(Class.CONTEXT_SPECIFIC, 0, true, [curve]));
    }
    return pem('EC PRIVATE KEY', derOf(seq(...items)));
  }
  return null;
}
/** PKCS#8 encrypted with a passphrase (PBES2, AES-256-CBC, PBKDF2). */
export function encryptedKeyPem(pkcs8: Uint8Array, passphrase: string): string {
  const enc = forge.pki.encryptPrivateKeyInfo(asn1.fromDer(toBin(pkcs8)), passphrase, { algorithm: 'aes256', count: 100_000, prfAlgorithm: 'sha256' } as any);
  return pem('ENCRYPTED PRIVATE KEY', derOf(enc));
}

/**
 * PKCS#12 (.pfx / .p12) with the key and the certificate chain. forge builds the container;
 * its RSA-only conversions are replaced for the call so EC and Ed25519 keys work too.
 */
export function pkcs12(pkcs8: Uint8Array, certsDer: Uint8Array[], password: string, friendlyName = ''): Uint8Array {
  const pki = forge.pki as any;
  const saved = { privateKeyToAsn1: pki.privateKeyToAsn1, wrapRsaPrivateKey: pki.wrapRsaPrivateKey, certificateToAsn1: pki.certificateToAsn1 };
  try {
    pki.privateKeyToAsn1 = (k: any) => k.__asn1;
    pki.wrapRsaPrivateKey = (a: any) => a;
    pki.certificateToAsn1 = (c: any) => c.__asn1;
    const p12 = forge.pkcs12.toPkcs12Asn1({ __asn1: asn1.fromDer(toBin(pkcs8)) } as any, certsDer.map((d) => ({ __asn1: asn1.fromDer(toBin(d)) })) as any, password,
      { algorithm: '3des', generateLocalKeyId: true, ...(friendlyName ? { friendlyName } : {}) });
    return derOf(p12);
  } finally { Object.assign(pki, saved); }
}

export async function fingerprint(der: Uint8Array, hash: 'SHA-1' | 'SHA-256'): Promise<string> {
  return toHex(new Uint8Array(await subtle().digest(hash, buf(der))), ':').toUpperCase();
}

/* ----- decoding ----- */
export interface DecodedName { text: string; parts: { key: string; value: string }[]; asn1: forge.asn1.Asn1 }
export interface DecodedKey { algorithm: string; kind: KeyKind | 'other'; bits?: number; curve?: string; spki: Uint8Array }
export interface DecodedExt { id: string; name: string; critical: boolean; text: string }
export interface Decoded {
  type: 'certificate' | 'csr'; der: Uint8Array;
  version: number; serial?: string; signatureAlgorithm: string; signatureOid: string;
  subject: DecodedName; issuer?: DecodedName; notBefore?: Date; notAfter?: Date;
  publicKey: DecodedKey; extensions: DecodedExt[]; sans: San[]; isCA: boolean; selfIssued: boolean;
  /** true / false, or null when this signature algorithm cannot be checked in the browser. */
  signatureValid?: boolean | null;
  signed: Uint8Array; signature: Uint8Array;
}

function decodeName(node: forge.asn1.Asn1): DecodedName {
  const attrs = (forge.pki as any).RDNAttributesAsArray(node as any) as any[];
  const parts = attrs.map((a) => ({ key: a.shortName ?? a.name ?? a.type, value: String(a.valueTagClass === Type.UTF8 ? forge.util.decodeUtf8(a.value) : a.value) }));
  return { text: parts.map((p) => `${p.key}=${p.value}`).join(', '), parts, asn1: node };
}
function decodeKey(spkiNode: forge.asn1.Asn1): DecodedKey {
  const spki = derOf(spkiNode); const parts = spkiNode.value as forge.asn1.Asn1[];
  const oid = oidOf((parts[0].value as forge.asn1.Asn1[])[0]);
  if (oid === OID.rsa) {
    const rsa = parse((parts[1].value as string).slice(1)).value as forge.asn1.Asn1[];
    let n = rsa[0].value as string; while (n.charCodeAt(0) === 0) n = n.slice(1);
    return { algorithm: 'RSA', kind: 'rsa', bits: n.length * 8 - (Math.clz32(n.charCodeAt(0)) - 24), spki };
  }
  if (oid === OID.ec) { const c = oidOf((parts[0].value as forge.asn1.Asn1[])[1]); return { algorithm: 'ECDSA', kind: 'ec', curve: CURVE_NAME[c] ?? c, bits: c === OID.p256 ? 256 : c === OID.p384 ? 384 : c === OID.p521 ? 521 : undefined, spki }; }
  if (oid === OID.ed25519) return { algorithm: 'Ed25519', kind: 'ed25519', bits: 256, spki };
  return { algorithm: oid, kind: 'other', spki };
}
const GN = ['otherName', 'email', 'DNS', 'x400', 'dirName', 'ediParty', 'URI', 'IP', 'registeredID'];
function decodeExtensions(extSeq: forge.asn1.Asn1 | undefined): { list: DecodedExt[]; sans: San[]; isCA: boolean } {
  const out = { list: [] as DecodedExt[], sans: [] as San[], isCA: false };
  if (!extSeq) return out;
  let exts: any[] = [];
  try { exts = (extSeq.value as forge.asn1.Asn1[]).map((x) => (forge.pki as any).certificateExtensionFromAsn1(x)); } catch { return out; }
  for (const e of exts) {
    let text: string;
    if (e.name === 'basicConstraints') { out.isCA = !!e.cA; text = `CA: ${e.cA ? 'yes' : 'no'}${e.pathLenConstraint !== undefined ? `, path length ${e.pathLenConstraint}` : ''}`; }
    else if (e.name === 'keyUsage') text = KEY_USAGES.filter((k) => e[k]).concat((['encipherOnly', 'decipherOnly'] as any[]).filter((k) => e[k])).join(', ') || '(none)';
    else if (e.name === 'extKeyUsage') text = Object.keys(e).filter((k) => e[k] === true && k !== 'critical').join(', ') || '(none)';
    else if (e.name === 'subjectAltName' || e.name === 'issuerAltName') {
      const names = (e.altNames ?? []).map((a: any) => ({ t: a.type as number, v: a.type === 7 ? a.ip ?? toHex(fromBin(a.value)) : a.value }));
      text = names.map((n: any) => `${GN[n.t] ?? n.t}: ${n.v}`).join(', ');
      if (e.name === 'subjectAltName') out.sans = names.filter((n: any) => [1, 2, 6, 7].includes(n.t)).map((n: any) => ({ type: n.t === 2 ? 'dns' : n.t === 7 ? 'ip' : n.t === 1 ? 'email' : 'uri', value: String(n.v) }));
    } else if (e.name === 'subjectKeyIdentifier') text = (e.subjectKeyIdentifier ?? '').replace(/(..)(?=.)/g, '$1:').toUpperCase();
    else if (e.id === OID.aki) {
      try { const k = (parse(e.value).value as forge.asn1.Asn1[]).find((x) => x.type === 0); text = k ? `keyid: ${toHex(fromBin(k.value as string), ':').toUpperCase()}` : toHex(fromBin(e.value)); }
      catch { text = toHex(fromBin(e.value)); }
    } else text = toHex(fromBin(e.value ?? '')).replace(/(.{64})/g, '$1\n');
    out.list.push({ id: e.id, name: e.name ?? e.id, critical: !!e.critical, text });
  }
  return out;
}
const timeOf = (n: forge.asn1.Asn1) => (n.type === Type.UTCTIME ? asn1.utcTimeToDate(n.value as string) : asn1.generalizedTimeToDate(n.value as string));

export async function decodeDer(der: Uint8Array, hint?: 'certificate' | 'csr'): Promise<Decoded> {
  let root: forge.asn1.Asn1;
  try { root = parse(der); } catch { throw new Error('This is not valid DER / PEM data.'); }
  const top = root.value as forge.asn1.Asn1[];
  if (!Array.isArray(top) || top.length !== 3 || !Array.isArray(top[0].value)) throw new Error('This is not a certificate or a certificate signing request.');
  const body = top[0].value as forge.asn1.Asn1[];
  const signatureOid = oidOf((top[1].value as forge.asn1.Asn1[])[0]);
  const signature = fromBin((top[2].value as string).slice(1));
  const signed = signedPart(der);
  const base = { der, signatureOid, signatureAlgorithm: SIG_NAME[signatureOid]?.name ?? signatureOid, signed, signature };
  const first = body[0];
  const looksCsr = hint === 'csr' || (first.tagClass === U && first.type === Type.INTEGER && body.length <= 4 && Array.isArray(body[1].value) && Array.isArray(body[2].value) && !(body[2].value as forge.asn1.Asn1[]).some((x) => x.type === Type.UTCTIME));
  if (looksCsr && hint !== 'certificate') {
    const publicKey = decodeKey(body[2]);
    let extSeq: forge.asn1.Asn1 | undefined;
    for (const attr of ((body[3]?.value ?? []) as forge.asn1.Asn1[])) {
      const a = attr.value as forge.asn1.Asn1[];
      if (oidOf(a[0]) === OID.extensionRequest) extSeq = (a[1].value as forge.asn1.Asn1[])[0];
    }
    const ex = decodeExtensions(extSeq);
    return { ...base, type: 'csr', version: (first.value as string).charCodeAt(0) + 1, subject: decodeName(body[1]), publicKey, extensions: ex.list, sans: ex.sans, isCA: ex.isCA, selfIssued: false,
      signatureValid: await verify(publicKey.spki, signatureOid, signature, signed) };
  }
  let i = 0; let version = 1;
  if (first.tagClass === Class.CONTEXT_SPECIFIC && first.type === 0) { version = ((first.value as forge.asn1.Asn1[])[0].value as string).charCodeAt(0) + 1; i = 1; }
  const serial = toHex(fromBin(body[i].value as string), ':').toUpperCase();
  const issuer = decodeName(body[i + 2]); const validity = body[i + 3].value as forge.asn1.Asn1[]; const subject = decodeName(body[i + 4]);
  const publicKey = decodeKey(body[i + 5]);
  const extWrap = body.slice(i + 6).find((x) => x.tagClass === Class.CONTEXT_SPECIFIC && x.type === 3);
  const ex = decodeExtensions(extWrap ? (extWrap.value as forge.asn1.Asn1[])[0] : undefined);
  const selfIssued = toBin(derOf(body[i + 2])) === toBin(derOf(body[i + 4]));
  return { ...base, type: 'certificate', version, serial, issuer, subject, notBefore: timeOf(validity[0]), notAfter: timeOf(validity[1]), publicKey, extensions: ex.list, sans: ex.sans, isCA: ex.isCA, selfIssued,
    signatureValid: selfIssued ? await verify(publicKey.spki, signatureOid, signature, signed) : undefined };
}

/** Decode the first certificate or CSR found in PEM text (or base64 DER). */
export async function decodeText(text: string): Promise<Decoded[]> {
  const blocks = readPem(text).filter((b) => /CERTIFICATE/.test(b.label));
  if (blocks.length) return Promise.all(blocks.map((b) => decodeDer(b.der, /REQUEST/.test(b.label) ? 'csr' : 'certificate')));
  const compact = text.replace(/\s+/g, '');
  if (compact.length > 100 && compact.startsWith('MI') && /^[A-Za-z0-9+/=]+$/.test(compact)) return [await decodeDer(fromBin(forge.util.decode64(compact)))];
  if (/PRIVATE KEY/.test(text)) throw new Error('That is a private key, not a certificate. Paste a CERTIFICATE or CERTIFICATE REQUEST block.');
  throw new Error('No certificate found. Paste a PEM block that starts with -----BEGIN CERTIFICATE----- or -----BEGIN CERTIFICATE REQUEST-----.');
}

/** A readable summary, in the spirit of `openssl x509 -text`. */
export function describe(d: Decoded, prints?: { sha1: string; sha256: string }): string {
  const L: string[] = [];
  L.push(d.type === 'certificate' ? `Certificate (X.509 v${d.version})` : `Certificate signing request (PKCS#10 v${d.version})`);
  if (d.serial) L.push(`Serial number:        ${d.serial}`);
  L.push(`Signature algorithm:  ${d.signatureAlgorithm}`);
  if (d.issuer) L.push(`Issuer:               ${d.issuer.text || '(empty)'}`);
  if (d.notBefore && d.notAfter) {
    const days = Math.round((d.notAfter.getTime() - d.notBefore.getTime()) / 86_400_000);
    L.push(`Valid from:           ${d.notBefore.toISOString()}`, `Valid until:          ${d.notAfter.toISOString()}  (${days} days)`);
  }
  L.push(`Subject:              ${d.subject.text || '(empty)'}`);
  L.push(`Public key:           ${d.publicKey.algorithm}${d.publicKey.curve ? ` ${d.publicKey.curve}` : d.publicKey.bits ? ` ${d.publicKey.bits} bits` : ''}`);
  if (d.type === 'certificate') L.push(`Self-issued:          ${d.selfIssued ? 'yes' : 'no'}`);
  if (d.signatureValid !== undefined) L.push(`Signature:            ${d.signatureValid === null ? 'not checked (algorithm not available here)' : d.signatureValid ? 'valid' : 'NOT valid'}`);
  if (d.extensions.length) {
    L.push('', d.type === 'csr' ? 'Requested extensions:' : 'Extensions:');
    for (const e of d.extensions) L.push(`  ${e.name}${e.critical ? ' (critical)' : ''}`, ...e.text.split('\n').map((t) => `      ${t}`));
  }
  if (prints) L.push('', `SHA-256 fingerprint:  ${prints.sha256}`, `SHA-1 fingerprint:    ${prints.sha1}`);
  return L.join('\n');
}

/* ----- one call for the screen ----- */
export type Mode = 'self' | 'csr' | 'ca' | 'sign';
export interface GenerateInput {
  mode: Mode; keyAlg: KeyAlg; spec: CertSpec;
  /** Local CA mode: the CA to create. */
  ca?: { subject: Subject; days: number; keyAlg: KeyAlg; pathLen: number | null };
  /** Sign mode: an existing CA certificate and key, and the CSR to sign. */
  caCertPem?: string; caKeyPem?: string; caKeyPassphrase?: string; csrPem?: string; copyCsrExtensions?: boolean;
}
export interface Generated {
  certDer?: Uint8Array; csrDer?: Uint8Array; key?: KeyPair;
  caCertDer?: Uint8Array; caKey?: KeyPair;
  /** Leaf first, then the CA. */
  chainDer: Uint8Array[];
}

export async function generate(input: GenerateInput): Promise<Generated> {
  const { spec } = input;
  if (input.mode === 'csr') {
    const key = await generateKeyPair(input.keyAlg);
    return { key, csrDer: await createCsr(spec, key), chainDer: [] };
  }
  if (input.mode === 'self') {
    const key = await generateKeyPair(input.keyAlg);
    const certDer = await createCertificate(spec, key.spki, key);
    return { key, certDer, chainDer: [certDer] };
  }
  if (input.mode === 'ca') {
    const ca = input.ca!;
    const caKey = await generateKeyPair(ca.keyAlg);
    const caSpec: CertSpec = { subject: ca.subject, sans: [], keyUsage: ['keyCertSign', 'cRLSign', 'digitalSignature'], extKeyUsage: [], isCA: true, pathLen: ca.pathLen,
      notBefore: spec.notBefore, notAfter: new Date(spec.notBefore.getTime() + ca.days * 86_400_000), hash: spec.hash };
    const caCertDer = await createCertificate(caSpec, caKey.spki, caKey);
    const key = await generateKeyPair(input.keyAlg);
    const certDer = await createCertificate({ ...spec, isCA: false }, key.spki, null, { name: nameToAsn1(ca.subject), spki: caKey.spki, signer: caKey });
    return { key, certDer, caKey, caCertDer, chainDer: [certDer, caCertDer] };
  }
  // sign a CSR (or a fresh key) with an existing CA
  const caBlock = readPem(input.caCertPem ?? '').find((b) => b.label === 'CERTIFICATE');
  if (!caBlock) throw new Error('Paste the CA certificate (a -----BEGIN CERTIFICATE----- block).');
  const caCert = await decodeDer(caBlock.der, 'certificate');
  if (!caCert.isCA) throw new Error('The certificate you pasted is not a CA (basicConstraints CA is not set), so certificates signed with it will be rejected.');
  const signer = readPrivateKey(input.caKeyPem ?? '', input.caKeyPassphrase ?? '');
  const issuer: Issuer = { name: caCert.subject.asn1, spki: caCert.publicKey.spki, signer };
  const probe = await sign(signer, spec.hash, new Uint8Array([1, 2, 3]));
  const probeOk = await verify(caCert.publicKey.spki, signer.kind === 'ed25519' ? SIG_OID.ed25519 : SIG_OID[`${signer.kind}:${spec.hash}`], probe, new Uint8Array([1, 2, 3]));
  if (probeOk === false) throw new Error('The private key does not belong to the CA certificate.');
  const csrBlock = readPem(input.csrPem ?? '').find((b) => /CERTIFICATE REQUEST/.test(b.label));
  if (csrBlock) {
    const csr = await decodeDer(csrBlock.der, 'csr');
    if (csr.signatureValid === false) throw new Error('The signature of the CSR is not valid: it was changed or damaged.');
    const sans = input.copyCsrExtensions !== false && csr.sans.length ? csr.sans : spec.sans;
    const certDer = await createCertificate({ ...spec, sans, isCA: false }, csr.publicKey.spki, null, issuer, csr.subject.asn1);
    return { certDer, caCertDer: caBlock.der, chainDer: [certDer, caBlock.der] };
  }
  const key = await generateKeyPair(input.keyAlg);
  const certDer = await createCertificate({ ...spec, isCA: false }, key.spki, null, issuer);
  return { key, certDer, caCertDer: caBlock.der, chainDer: [certDer, caBlock.der] };
}
