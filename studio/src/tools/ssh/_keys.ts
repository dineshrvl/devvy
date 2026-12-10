/**
 * SSH keys on the device: read public and private keys in every common format, describe them
 * (type, size, comment, SHA256 and MD5 fingerprints, randomart) and write them in another format.
 *
 * Reads: OpenSSH public lines, RFC 4716 (SSH2) public keys, OpenSSH private keys (openssh-key-v1,
 * also passphrase-protected: bcrypt_pbkdf with AES-CTR, AES-CBC or AES-GCM), PEM (PKCS#1, PKCS#8,
 * SEC1, DSA, SPKI; encrypted PEM through node-forge, loaded only then), PuTTY .ppk v2 and v3
 * (encrypted v3 through hash-wasm's Argon2, loaded only then), and OpenSSH certificates.
 * Writes: OpenSSH public and private, RFC 4716, PEM (PKCS#1, SEC1, PKCS#8, SPKI) and .ppk v2/v3.
 * Nothing leaves the device: there is no network call in this file.
 */
import { bcryptPbkdf } from './_bcrypt';
import {
  Reader, b64decode, b64encode, bitLength, concat, derBits, derInt, derNull, derOctets, derOid, derParse, derSeq, derTlv, digest, equalBytes, fromHex,
  fromUtf8, hex, hmac, md5, oidText, pemWrap, sshMpint, sshString, u32, unsigned, utf8, type Der,
} from './_wire';

export type PrivParts =
  | { kind: 'rsa'; n: Uint8Array; e: Uint8Array; d: Uint8Array; iqmp: Uint8Array; p: Uint8Array; q: Uint8Array }
  | { kind: 'ed25519'; pub: Uint8Array; seed: Uint8Array }
  | { kind: 'ecdsa'; curve: string; Q: Uint8Array; d: Uint8Array }
  | { kind: 'dsa'; p: Uint8Array; q: Uint8Array; g: Uint8Array; y: Uint8Array; x: Uint8Array };

export interface CertInfo {
  certType: 'user' | 'host'; serial: string; keyId: string; principals: string[]; validAfter: string; validBefore: string;
  criticalOptions: string[]; extensions: string[]; signingKeyType: string; signingKeyFingerprint?: string; signingKeyBlob: Uint8Array;
}

export interface SshKey {
  /** The SSH key type name: ssh-ed25519, ssh-rsa, ecdsa-sha2-nistp256, ssh-dss, sk-..., or a certificate type. */
  type: string;
  /** The public key in SSH wire format. Empty while an encrypted key whose file does not carry it is locked. */
  pub: Uint8Array;
  comment: string;
  /** The format it was read from, in words. */
  format: string;
  priv?: PrivParts;
  /** A private key that is protected by a passphrase and has not been unlocked. */
  locked?: { cipher: string; kdf: string };
  /** Was protected by a passphrase (now unlocked, or still locked). */
  encrypted?: boolean;
  cert?: CertInfo;
}

export const CURVES: Record<string, { oid: string; size: number; bits: number; jwk: string }> = {
  nistp256: { oid: '1.2.840.10045.3.1.7', size: 32, bits: 256, jwk: 'P-256' },
  nistp384: { oid: '1.3.132.0.34', size: 48, bits: 384, jwk: 'P-384' },
  nistp521: { oid: '1.3.132.0.35', size: 66, bits: 521, jwk: 'P-521' },
};
const OID = { rsa: '1.2.840.113549.1.1.1', ec: '1.2.840.10045.2.1', ed25519: '1.3.101.112', dsa: '1.2.840.10040.4.1' };
const curveByOid = (oid: string) => Object.entries(CURVES).find(([, c]) => c.oid === oid)?.[0];

export class NeedPassphrase extends Error {
  constructor(what = 'This private key is protected by a passphrase. Enter it to unlock the key on this device.') { super(what); }
}

// ---------------------------------------------------------------- public blobs

/** The fields of a public key blob, for size and curve. */
export function readPublicBlob(blob: Uint8Array): { type: string; bits: number; curve?: string; base: string; cert?: CertInfo } {
  const r = new Reader(blob);
  const type = r.text();
  const isCert = type.endsWith('-cert-v01@openssh.com');
  const base = type.replace('-cert-v01@openssh.com', '');
  if (isCert) r.string(); // nonce
  let bits = 0, curve: string | undefined;
  if (base === 'ssh-rsa') { r.mpint(); bits = bitLength(r.mpint()); }
  else if (base === 'ssh-ed25519' || base === 'sk-ssh-ed25519@openssh.com') { r.string(); bits = 256; if (base.startsWith('sk-')) r.string(); }
  else if (base.startsWith('ecdsa-sha2-') || base.startsWith('sk-ecdsa-sha2-')) { curve = r.text(); r.string(); bits = CURVES[curve]?.bits ?? 0; if (base.startsWith('sk-')) r.string(); }
  else if (base === 'ssh-dss') { bits = bitLength(r.mpint()); r.mpint(); r.mpint(); r.mpint(); }
  else if (base === 'ssh-ed448') { r.string(); bits = 448; }
  else return { type, bits: 0, base };
  let cert: CertInfo | undefined;
  if (isCert) {
    const serial = r.u64().toString();
    const ct = r.u32();
    const keyId = r.text();
    const principals = strings(r.string());
    const after = r.u64(), before = r.u64();
    const crit = optionList(r.string()), ext = optionList(r.string());
    r.string();
    const sigKey = r.string();
    let sigType = '';
    try { sigType = new Reader(sigKey).text(); } catch { /* empty */ }
    cert = { certType: ct === 2 ? 'host' : 'user', serial, keyId, principals, validAfter: certTime(after, true), validBefore: certTime(before, false),
      criticalOptions: crit, extensions: ext, signingKeyType: sigType, signingKeyBlob: sigKey };
  }
  return { type, bits, curve, base, cert };
}
function strings(b: Uint8Array): string[] { const r = new Reader(b), out: string[] = []; while (r.left) out.push(r.text()); return out; }
function optionList(b: Uint8Array): string[] {
  const r = new Reader(b), out: string[] = [];
  while (r.left) {
    const name = r.text(), data = r.string();
    let v = '';
    if (data.length) { try { v = new Reader(data).text(); } catch { v = hex(data); } }
    out.push(v ? `${name}=${v}` : name);
  }
  return out;
}
function certTime(t: bigint, after: boolean): string {
  if (after && t === 0n) return 'always';
  if (!after && t === 0xffffffffffffffffn) return 'forever';
  const ms = Number(t) * 1000;
  return Number.isFinite(ms) && ms < 8.64e15 ? new Date(ms).toISOString().replace('.000Z', 'Z') : t.toString();
}

/** The public key blob of a private key. */
export function publicBlob(p: PrivParts): Uint8Array {
  switch (p.kind) {
    case 'rsa': return concat(sshString('ssh-rsa'), sshMpint(p.e), sshMpint(p.n));
    case 'ed25519': return concat(sshString('ssh-ed25519'), sshString(p.pub));
    case 'ecdsa': return concat(sshString(`ecdsa-sha2-${p.curve}`), sshString(p.curve), sshString(p.Q));
    case 'dsa': return concat(sshString('ssh-dss'), sshMpint(p.p), sshMpint(p.q), sshMpint(p.g), sshMpint(p.y));
  }
}
const typeOfPriv = (p: PrivParts) => (p.kind === 'rsa' ? 'ssh-rsa' : p.kind === 'ed25519' ? 'ssh-ed25519' : p.kind === 'ecdsa' ? `ecdsa-sha2-${p.curve}` : 'ssh-dss');

/** The OpenSSH private-section fields of a key (after its type name). */
function opensshPrivFields(p: PrivParts): Uint8Array {
  switch (p.kind) {
    case 'rsa': return concat(sshMpint(p.n), sshMpint(p.e), sshMpint(p.d), sshMpint(p.iqmp), sshMpint(p.p), sshMpint(p.q));
    case 'ed25519': return concat(sshString(p.pub), sshString(concat(p.seed, p.pub)));
    case 'ecdsa': return concat(sshString(p.curve), sshString(p.Q), sshMpint(p.d));
    case 'dsa': return concat(sshMpint(p.p), sshMpint(p.q), sshMpint(p.g), sshMpint(p.y), sshMpint(p.x));
  }
}
function readOpensshPriv(r: Reader): PrivParts {
  const type = r.text();
  if (type === 'ssh-rsa') { const n = r.mpint(), e = r.mpint(), d = r.mpint(), iqmp = r.mpint(), p = r.mpint(), q = r.mpint(); return { kind: 'rsa', n, e, d, iqmp, p, q }; }
  if (type === 'ssh-ed25519') { const pub = r.string(), both = r.string(); return { kind: 'ed25519', pub, seed: both.subarray(0, 32) }; }
  if (type.startsWith('ecdsa-sha2-')) { const curve = r.text(), Q = r.string(), d = r.mpint(); return { kind: 'ecdsa', curve, Q, d }; }
  if (type === 'ssh-dss') { const p = r.mpint(), q = r.mpint(), g = r.mpint(), y = r.mpint(), x = r.mpint(); return { kind: 'dsa', p, q, g, y, x }; }
  throw new Error(`Private keys of type ${type} cannot be read here (security-key and certificate private keys stay with their device).`);
}

// ---------------------------------------------------------------- AES helpers

async function aesKey(name: string, key: Uint8Array, usage: KeyUsage) {
  return crypto.subtle.importKey('raw', key as BufferSource, { name }, false, [usage]);
}
/** AES-CBC without padding (SSH and PuTTY pad themselves; WebCrypto always expects PKCS#7). */
export async function aesCbcDecryptRaw(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  if (data.length % 16) throw new Error('The encrypted data is not a whole number of blocks.');
  if (!data.length) return data;
  const enc = await aesKey('AES-CBC', key, 'encrypt');
  const last = data.subarray(data.length - 16);
  // A block that decrypts to sixteen 0x10 bytes after the last one: WebCrypto then strips exactly it.
  const padBlock = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: last as BufferSource }, enc, new Uint8Array(16).fill(16) as BufferSource)).subarray(0, 16);
  const dec = await aesKey('AES-CBC', key, 'decrypt');
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv as BufferSource }, dec, concat(data, padBlock) as BufferSource));
}
async function aesCtr(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await aesKey('AES-CTR', key, 'decrypt');
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CTR', counter: iv as BufferSource, length: 128 }, k, data as BufferSource));
}

// ---------------------------------------------------------------- OpenSSH private keys

const OPENSSH_MAGIC = 'openssh-key-v1\0';
const CIPHERS: Record<string, { key: number; iv: number; mode: 'ctr' | 'cbc' | 'gcm'; block: number }> = {
  'aes128-ctr': { key: 16, iv: 16, mode: 'ctr', block: 16 }, 'aes192-ctr': { key: 24, iv: 16, mode: 'ctr', block: 16 }, 'aes256-ctr': { key: 32, iv: 16, mode: 'ctr', block: 16 },
  'aes128-cbc': { key: 16, iv: 16, mode: 'cbc', block: 16 }, 'aes192-cbc': { key: 24, iv: 16, mode: 'cbc', block: 16 }, 'aes256-cbc': { key: 32, iv: 16, mode: 'cbc', block: 16 },
  'aes128-gcm@openssh.com': { key: 16, iv: 12, mode: 'gcm', block: 16 }, 'aes256-gcm@openssh.com': { key: 32, iv: 12, mode: 'gcm', block: 16 },
};

async function readOpensshPrivate(der: Uint8Array, passphrase?: string): Promise<SshKey> {
  if (fromUtf8(der.subarray(0, OPENSSH_MAGIC.length)) !== OPENSSH_MAGIC) throw new Error('This is not an OpenSSH private key (the openssh-key-v1 header is missing).');
  const r = new Reader(der.subarray(OPENSSH_MAGIC.length));
  const cipher = r.text(), kdf = r.text(), kdfOpts = r.string();
  const nkeys = r.u32();
  if (nkeys !== 1) throw new Error(`The file holds ${nkeys} keys; only files with one key are supported.`);
  const pub = r.string().slice();
  const sealed = r.string();
  const tag = r.left >= 16 ? r.bytes(16) : new Uint8Array(0);
  const info = readPublicBlob(pub);
  const base: SshKey = { type: info.type, pub, comment: '', format: 'OpenSSH private key', encrypted: cipher !== 'none' };
  let plain = sealed;
  if (cipher !== 'none') {
    const c = CIPHERS[cipher];
    if (!c) throw new Error(`The key is encrypted with ${cipher}, which is not supported here. Decrypt it with ssh-keygen -p first.`);
    if (kdf !== 'bcrypt') throw new Error(`The key uses the ${kdf} key derivation, which is not supported here.`);
    if (passphrase === undefined || passphrase === '') return { ...base, locked: { cipher, kdf } };
    const kr = new Reader(kdfOpts);
    const salt = kr.string(), rounds = kr.u32();
    if (rounds > 1000) throw new Error(`The key asks for ${rounds} rounds of bcrypt, more than this tool will run.`);
    const km = await bcryptPbkdf(utf8(passphrase), salt, c.key + c.iv, rounds);
    const key = km.subarray(0, c.key), iv = km.subarray(c.key);
    try {
      plain = c.mode === 'ctr' ? await aesCtr(key, iv, sealed)
        : c.mode === 'cbc' ? await aesCbcDecryptRaw(key, iv, sealed)
          : new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128 }, await aesKey('AES-GCM', key, 'decrypt'), concat(sealed, tag) as BufferSource));
    } catch { throw new Error('Wrong passphrase.'); }
  }
  const pr = new Reader(plain);
  const c1 = pr.u32(), c2 = pr.u32();
  if (c1 !== c2) throw new Error(cipher === 'none' ? 'The private key is damaged (its check words differ).' : 'Wrong passphrase.');
  const priv = readOpensshPriv(pr);
  const comment = pr.text();
  return { ...base, priv, comment };
}

export function writeOpensshPrivate(k: SshKey, check = crypto.getRandomValues(new Uint8Array(4))): string {
  if (!k.priv) throw new Error('This is a public key; there is no private key to write.');
  let body = concat(check, check, sshString(typeOfPriv(k.priv)), opensshPrivFields(k.priv), sshString(k.comment));
  const pad = (8 - (body.length % 8)) % 8;
  body = concat(body, Uint8Array.from({ length: pad }, (_, i) => i + 1));
  const blob = concat(utf8(OPENSSH_MAGIC), sshString('none'), sshString('none'), sshString(''), u32(1), sshString(publicBlob(k.priv)), sshString(body));
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${b64encode(blob).match(/.{1,70}/g)!.join('\n')}\n-----END OPENSSH PRIVATE KEY-----\n`;
}

// ---------------------------------------------------------------- PEM / DER

const ints = (n: Der) => (n.children ?? []).map((c) => unsigned(c.body));
const big = (b: Uint8Array) => (b.length ? BigInt(`0x${hex(b)}`) : 0n);
function bytesOf(v: bigint, len = 0): Uint8Array {
  let h = v.toString(16);
  if (h.length % 2) h = `0${h}`;
  const b = fromHex(h);
  return len && b.length < len ? concat(new Uint8Array(len - b.length), b) : b;
}

function rsaFromPkcs1(der: Der): PrivParts {
  const [, n, e, d, p, q, , , iqmp] = ints(der);
  if (!q) throw new Error('This RSA private key is incomplete.');
  return { kind: 'rsa', n, e, d, p, q, iqmp };
}

async function ecPublicFromPrivate(curve: string, d: Uint8Array): Promise<Uint8Array> {
  const c = CURVES[curve];
  const pkcs8 = derSeq(derInt(0), derSeq(derOid(OID.ec), derOid(c.oid)), derOctets(derSeq(derInt(1), derOctets(bytesOf(big(d), c.size)))));
  const key = await crypto.subtle.importKey('pkcs8', pkcs8 as BufferSource, { name: 'ECDSA', namedCurve: c.jwk }, true, ['sign']);
  const jwk = await crypto.subtle.exportKey('jwk', key);
  return concat(new Uint8Array([4]), bytesOf(big(b64decode(jwk.x!)), c.size), bytesOf(big(b64decode(jwk.y!)), c.size));
}
async function ed25519PublicFromSeed(seed: Uint8Array): Promise<Uint8Array> {
  try {
    const pkcs8 = concat(new Uint8Array([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]), seed);
    const key = await crypto.subtle.importKey('pkcs8', pkcs8 as BufferSource, { name: 'Ed25519' }, true, ['sign']);
    return b64decode((await crypto.subtle.exportKey('jwk', key)).x!);
  } catch {
    const forge = (await import('node-forge')).default;
    const kp = forge.pki.ed25519.generateKeyPair({ seed: fromUtf8Latin1(seed) as any });
    return new Uint8Array(kp.publicKey as unknown as ArrayLike<number>);
  }
}
const fromUtf8Latin1 = (b: Uint8Array) => Array.from(b, (x) => String.fromCharCode(x)).join('');

async function ecFromSec1(der: Der, curveHint?: string): Promise<PrivParts> {
  const ch = der.children ?? [];
  const d = unsigned(ch[1].body);
  let curve = curveHint, Q: Uint8Array | undefined;
  for (const c of ch.slice(2)) {
    if (c.tag === 0xa0 && c.children?.[0]) curve = curveByOid(oidText(c.children[0].body)) ?? curve;
    if (c.tag === 0xa1 && c.children?.[0]) Q = c.children[0].body.subarray(1);
  }
  if (!curve) throw new Error('The curve of this EC key is not one SSH uses (P-256, P-384 or P-521).');
  return { kind: 'ecdsa', curve, d, Q: Q ?? await ecPublicFromPrivate(curve, d) };
}

async function fromPkcs8(der: Der): Promise<PrivParts> {
  const ch = der.children ?? [];
  const alg = ch[1]?.children ?? [];
  const oid = oidText(alg[0].body);
  const inner = ch[2].body;
  if (oid === OID.rsa) return rsaFromPkcs1(derParse(inner));
  if (oid === OID.ec) return ecFromSec1(derParse(inner), curveByOid(oidText(alg[1].body)));
  if (oid === OID.ed25519) { const seed = derParse(inner).body; return { kind: 'ed25519', seed, pub: await ed25519PublicFromSeed(seed) }; }
  if (oid === OID.dsa) {
    const [p, q, g] = ints(alg[1]);
    const x = unsigned(derParse(inner).body);
    return { kind: 'dsa', p, q, g, x, y: bytesOf(modPow(big(g), big(x), big(p))) };
  }
  throw new Error(`Keys with the algorithm ${oid} are not SSH keys.`);
}
function modPow(b: bigint, e: bigint, m: bigint): bigint {
  let r = 1n; b %= m;
  while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; }
  return r;
}

function fromSpki(der: Der): Uint8Array {
  const ch = der.children ?? [];
  const alg = ch[0].children ?? [];
  const oid = oidText(alg[0].body);
  const bits = ch[1].body.subarray(1);
  if (oid === OID.rsa) { const [n, e] = ints(derParse(bits)); return concat(sshString('ssh-rsa'), sshMpint(e), sshMpint(n)); }
  if (oid === OID.ed25519) return concat(sshString('ssh-ed25519'), sshString(bits));
  if (oid === OID.ec) {
    const curve = curveByOid(oidText(alg[1].body));
    if (!curve) throw new Error('The curve of this EC key is not one SSH uses.');
    return concat(sshString(`ecdsa-sha2-${curve}`), sshString(curve), sshString(bits));
  }
  if (oid === OID.dsa) { const [p, q, g] = ints(alg[1]); const y = unsigned(derParse(bits).body); return concat(sshString('ssh-dss'), sshMpint(p), sshMpint(q), sshMpint(g), sshMpint(y)); }
  throw new Error(`Keys with the algorithm ${oid} are not SSH keys.`);
}

interface PemBlock { label: string; headers: Record<string, string>; der: Uint8Array }
function readPem(text: string): PemBlock {
  const m = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/.exec(text);
  if (!m) throw new Error('The PEM block is not complete: the END line is missing or does not match BEGIN.');
  const headers: Record<string, string> = {};
  const body: string[] = [];
  for (const line of m[2].split(/\r?\n/)) {
    const h = /^([A-Za-z-]+):\s*(.*)$/.exec(line.trim());
    if (h) headers[h[1]] = h[2]; else body.push(line.trim());
  }
  return { label: m[1], headers, der: b64decode(body.join('')) };
}

async function forgeDer(fn: (forge: any) => any): Promise<Uint8Array> {
  const forge = (await import('node-forge')).default;
  const asn = fn(forge);
  if (!asn) throw new Error('Wrong passphrase.');
  const bytes: string = forge.asn1.toDer(asn).getBytes();
  return Uint8Array.from(bytes, (c) => c.charCodeAt(0));
}

/** Legacy OpenSSL encryption (Proc-Type: 4,ENCRYPTED with DEK-Info), any key type. */
async function decryptLegacyPem(block: PemBlock, passphrase: string): Promise<Uint8Array> {
  const [cipher, ivHex] = (block.headers['DEK-Info'] ?? '').split(',');
  const iv = fromHex(ivHex ?? '');
  const forge = (await import('node-forge')).default;
  const sizes: Record<string, [string, number]> = { 'AES-128-CBC': ['AES-CBC', 16], 'AES-192-CBC': ['AES-CBC', 24], 'AES-256-CBC': ['AES-CBC', 32], 'DES-EDE3-CBC': ['3DES-CBC', 24], 'DES-CBC': ['DES-CBC', 8] };
  const s = sizes[cipher?.toUpperCase()];
  if (!s) throw new Error(`The PEM key is encrypted with ${cipher}, which is not supported here.`);
  // EVP_BytesToKey with MD5 and one iteration, salted with the first 8 bytes of the IV.
  let key: Uint8Array = new Uint8Array(0), prev: Uint8Array = new Uint8Array(0);
  while (key.length < s[1]) { prev = md5(concat(prev, utf8(passphrase), iv.subarray(0, 8))); key = concat(key, prev); }
  const d = forge.cipher.createDecipher(s[0] as any, fromUtf8Latin1(key.subarray(0, s[1])));
  d.start({ iv: fromUtf8Latin1(iv) });
  d.update(forge.util.createBuffer(fromUtf8Latin1(block.der)));
  if (!d.finish()) throw new Error('Wrong passphrase.');
  const out = Uint8Array.from(d.output.getBytes() as string, (c) => c.charCodeAt(0));
  try { derParse(out); } catch { throw new Error('Wrong passphrase.'); }
  return out;
}

async function readPemKey(text: string, passphrase?: string): Promise<SshKey> {
  const block = readPem(text);
  const label = block.label;
  if (label === 'OPENSSH PRIVATE KEY') return readOpensshPrivate(block.der, passphrase);
  if (label === 'PUBLIC KEY') { const pub = fromSpki(derParse(block.der)); return { type: readPublicBlob(pub).type, pub, comment: '', format: 'PEM public key (SPKI)' }; }
  if (label === 'RSA PUBLIC KEY') { const [n, e] = ints(derParse(block.der)); const pub = concat(sshString('ssh-rsa'), sshMpint(e), sshMpint(n)); return { type: 'ssh-rsa', pub, comment: '', format: 'PEM RSA public key (PKCS#1)' }; }
  if (label === 'SSH2 ENCRYPTED PRIVATE KEY') throw new Error('ssh.com private keys are not supported. Convert it with puttygen or ssh-keygen -i first.');
  const encrypted = label === 'ENCRYPTED PRIVATE KEY' || /ENCRYPTED/.test(block.headers['Proc-Type'] ?? '');
  const fmt = label === 'RSA PRIVATE KEY' ? 'PEM RSA private key (PKCS#1)' : label === 'EC PRIVATE KEY' ? 'PEM EC private key (SEC1)'
    : label === 'DSA PRIVATE KEY' ? 'PEM DSA private key' : label === 'PRIVATE KEY' ? 'PEM private key (PKCS#8)' : label === 'ENCRYPTED PRIVATE KEY' ? 'PEM encrypted private key (PKCS#8)' : '';
  if (!fmt) throw new Error(`A PEM block labelled "${label}" is not an SSH key. Paste a key: BEGIN OPENSSH PRIVATE KEY, RSA PRIVATE KEY, PRIVATE KEY, PUBLIC KEY and similar.`);
  if (encrypted && !passphrase) return { type: label === 'RSA PRIVATE KEY' ? 'ssh-rsa' : label === 'EC PRIVATE KEY' ? 'ecdsa' : label === 'DSA PRIVATE KEY' ? 'ssh-dss' : 'unknown', pub: new Uint8Array(0), comment: '', format: fmt, encrypted: true, locked: { cipher: (block.headers['DEK-Info'] ?? 'PKCS#8 PBES2').split(',')[0], kdf: label === 'ENCRYPTED PRIVATE KEY' ? 'PBKDF2' : 'MD5 (OpenSSL legacy)' } };
  let der = block.der, kind = label;
  if (label === 'ENCRYPTED PRIVATE KEY') {
    der = await forgeDer((forge) => forge.pki.decryptPrivateKeyInfo(forge.asn1.fromDer(fromUtf8Latin1(block.der)), passphrase));
    kind = 'PRIVATE KEY';
  } else if (encrypted) der = await decryptLegacyPem(block, passphrase!);
  const node = derParse(der);
  const priv = kind === 'RSA PRIVATE KEY' ? rsaFromPkcs1(node)
    : kind === 'EC PRIVATE KEY' ? await ecFromSec1(node)
      : kind === 'DSA PRIVATE KEY' ? (() => { const [, p, q, g, y, x] = ints(node); return { kind: 'dsa', p, q, g, y, x } as PrivParts; })()
        : await fromPkcs8(node);
  const pub = publicBlob(priv);
  return { type: typeOfPriv(priv), pub, priv, comment: '', format: fmt, encrypted };
}

function rsaExtras(p: Extract<PrivParts, { kind: 'rsa' }>) {
  const d = big(p.d);
  return { dp: bytesOf(d % (big(p.p) - 1n)), dq: bytesOf(d % (big(p.q) - 1n)) };
}

export function writePem(k: SshKey, layout: 'traditional' | 'pkcs8'): string {
  const p = k.priv;
  if (!p) throw new Error('This is a public key; there is no private key to write.');
  const pkcs8 = (algId: Uint8Array, inner: Uint8Array) => pemWrap('PRIVATE KEY', derSeq(derInt(0), algId, derOctets(inner)));
  switch (p.kind) {
    case 'rsa': {
      const { dp, dq } = rsaExtras(p);
      const der = derSeq(derInt(0), derInt(p.n), derInt(p.e), derInt(p.d), derInt(p.p), derInt(p.q), derInt(dp), derInt(dq), derInt(p.iqmp));
      return layout === 'pkcs8' ? pkcs8(derSeq(derOid(OID.rsa), derNull()), der) : pemWrap('RSA PRIVATE KEY', der);
    }
    case 'ecdsa': {
      const c = CURVES[p.curve];
      const dBytes = bytesOf(big(p.d), c.size);
      if (layout === 'pkcs8') return pkcs8(derSeq(derOid(OID.ec), derOid(c.oid)), derSeq(derInt(1), derOctets(dBytes), derTlv(0xa1, derBits(p.Q))));
      return pemWrap('EC PRIVATE KEY', derSeq(derInt(1), derOctets(dBytes), derTlv(0xa0, derOid(c.oid)), derTlv(0xa1, derBits(p.Q))));
    }
    case 'ed25519': return pkcs8(derSeq(derOid(OID.ed25519)), derOctets(p.seed));
    case 'dsa': {
      if (layout === 'pkcs8') return pkcs8(derSeq(derOid(OID.dsa), derSeq(derInt(p.p), derInt(p.q), derInt(p.g))), derInt(p.x));
      return pemWrap('DSA PRIVATE KEY', derSeq(derInt(0), derInt(p.p), derInt(p.q), derInt(p.g), derInt(p.y), derInt(p.x)));
    }
  }
}

/** The public key as PEM: SPKI ("BEGIN PUBLIC KEY"), or PKCS#1 for RSA when asked. */
export function writePemPublic(k: SshKey, rsaPkcs1 = false): string {
  const r = new Reader(k.pub);
  const type = r.text();
  if (type === 'ssh-rsa') {
    const e = r.mpint(), n = r.mpint();
    const pk1 = derSeq(derInt(n), derInt(e));
    return rsaPkcs1 ? pemWrap('RSA PUBLIC KEY', pk1) : pemWrap('PUBLIC KEY', derSeq(derSeq(derOid(OID.rsa), derNull()), derBits(pk1)));
  }
  if (type === 'ssh-ed25519') return pemWrap('PUBLIC KEY', derSeq(derSeq(derOid(OID.ed25519)), derBits(r.string())));
  if (type.startsWith('ecdsa-sha2-')) { const curve = r.text(), Q = r.string(); return pemWrap('PUBLIC KEY', derSeq(derSeq(derOid(OID.ec), derOid(CURVES[curve].oid)), derBits(Q))); }
  if (type === 'ssh-dss') { const p = r.mpint(), q = r.mpint(), g = r.mpint(), y = r.mpint(); return pemWrap('PUBLIC KEY', derSeq(derSeq(derOid(OID.dsa), derSeq(derInt(p), derInt(q), derInt(g))), derBits(derInt(y)))); }
  throw new Error(`${type} keys have no PEM form.`);
}

// ---------------------------------------------------------------- RFC 4716 and OpenSSH public lines

export function writeOpensshPublic(k: SshKey): string { return `${readPublicBlob(k.pub).type} ${b64encode(k.pub)}${k.comment ? ` ${k.comment}` : ''}`; }

export function writeRfc4716(k: SshKey): string {
  const lines = ['---- BEGIN SSH2 PUBLIC KEY ----'];
  if (k.comment) {
    // Header lines are at most 72 bytes; longer ones continue with a backslash.
    const h = `Comment: "${k.comment.replace(/"/g, '\\"')}"`;
    const parts = h.match(/.{1,70}/g) ?? [h];
    parts.forEach((p, i) => lines.push(i < parts.length - 1 ? `${p}\\` : p));
  }
  lines.push(...(b64encode(k.pub).match(/.{1,70}/g) ?? []), '---- END SSH2 PUBLIC KEY ----');
  return `${lines.join('\n')}\n`;
}

function readRfc4716(text: string): SshKey {
  const m = /---- BEGIN SSH2 PUBLIC KEY ----([\s\S]*?)---- END SSH2 PUBLIC KEY ----/.exec(text);
  if (!m) throw new Error('The SSH2 public key block is not complete.');
  const raw = m[1].split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const joined: string[] = [];
  for (const l of raw) { if (joined.length && joined[joined.length - 1].endsWith('\\')) joined[joined.length - 1] = joined[joined.length - 1].slice(0, -1) + l; else joined.push(l); }
  let comment = '';
  const body: string[] = [];
  for (const l of joined) {
    const h = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(l);
    if (h) { if (h[1].toLowerCase() === 'comment') comment = h[2].replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"'); }
    else body.push(l);
  }
  const pub = b64decode(body.join(''));
  return { type: readPublicBlob(pub).type, pub, comment, format: 'RFC 4716 (SSH2) public key' };
}

/** One "type base64 comment" line, with or without authorized_keys options in front. */
export function readPublicLine(line: string): SshKey {
  const m = /(?:^|\s)((?:ssh|ecdsa|sk)-[\w.@-]+)\s+(AAAA[A-Za-z0-9+/=]+)(?:\s+(.*))?$/.exec(line.trim());
  if (!m) throw new Error('This is not an OpenSSH public key line (type, base64 key, comment).');
  const pub = b64decode(m[2]);
  const info = readPublicBlob(pub);
  if (info.type !== m[1]) throw new Error(`The line says ${m[1]} but the key inside is ${info.type}.`);
  return { type: info.type, pub, comment: (m[3] ?? '').trim(), format: info.cert ? 'OpenSSH certificate' : 'OpenSSH public key', cert: info.cert };
}

// ---------------------------------------------------------------- PuTTY .ppk

interface Ppk { version: 2 | 3; type: string; encryption: string; comment: string; pub: Uint8Array; priv: Uint8Array; mac: Uint8Array; headers: Record<string, string> }

function readPpkFile(text: string): Ppk {
  const lines = text.replace(/\r/g, '').split('\n');
  const headers: Record<string, string> = {};
  let pub = '', priv = '';
  for (let i = 0; i < lines.length; i++) {
    const m = /^([\w-]+):\s?(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (m[1] === 'Public-Lines' || m[1] === 'Private-Lines') {
      const n = Number(m[2]);
      const chunk = lines.slice(i + 1, i + 1 + n).join('');
      if (m[1] === 'Public-Lines') pub = chunk; else priv = chunk;
      i += n;
      continue;
    }
    headers[m[1]] = m[2];
  }
  const vKey = Object.keys(headers).find((k) => /^PuTTY-User-Key-File-\d$/.test(k));
  if (!vKey) throw new Error('This is not a PuTTY key file.');
  const version = Number(vKey.slice(-1));
  if (version !== 2 && version !== 3) throw new Error(`PuTTY key files of version ${version} are not supported (2 and 3 are).`);
  return { version, type: headers[vKey], encryption: headers.Encryption ?? 'none', comment: headers.Comment ?? '', pub: b64decode(pub), priv: b64decode(priv), mac: fromHex(headers['Private-MAC'] ?? ''), headers };
}

async function argon2(variant: string, pass: Uint8Array, salt: Uint8Array, memory: number, passes: number, parallelism: number, len: number): Promise<Uint8Array> {
  const hw = await import('hash-wasm');
  const fn = variant === 'Argon2i' ? hw.argon2i : variant === 'Argon2d' ? hw.argon2d : hw.argon2id;
  return fn({ password: pass, salt, memorySize: memory, iterations: passes, parallelism, hashLength: len, outputType: 'binary' });
}

const ppkMacData = (type: string, enc: string, comment: string, pub: Uint8Array, priv: Uint8Array) =>
  concat(sshString(type), sshString(enc), sshString(comment), sshString(pub), sshString(priv));

async function readPpk(text: string, passphrase?: string): Promise<SshKey> {
  const f = readPpkFile(text);
  const format = `PuTTY .ppk version ${f.version}`;
  const base: SshKey = { type: f.type, pub: f.pub, comment: f.comment, format, encrypted: f.encryption !== 'none' };
  let priv = f.priv, macKey: Uint8Array;
  if (f.encryption !== 'none' && f.encryption !== 'aes256-cbc') throw new Error(`The .ppk file uses ${f.encryption} encryption, which is not supported.`);
  if (f.encryption !== 'none' && !passphrase) return { ...base, locked: { cipher: f.encryption, kdf: f.version === 3 ? f.headers['Key-Derivation'] ?? 'Argon2id' : 'SHA-1' } };
  const pass = utf8(passphrase ?? '');
  if (f.version === 2) {
    macKey = await digest('SHA-1', concat(utf8('putty-private-key-file-mac-key'), f.encryption === 'none' ? new Uint8Array(0) : pass));
    if (f.encryption !== 'none') {
      const key = concat(await digest('SHA-1', concat(u32(0), pass)), await digest('SHA-1', concat(u32(1), pass))).subarray(0, 32);
      priv = await aesCbcDecryptRaw(key, new Uint8Array(16), priv);
    }
    if (!equalBytes(await hmac('SHA-1', macKey, ppkMacData(f.type, f.encryption, f.comment, f.pub, priv)), f.mac)) throw new Error(f.encryption === 'none' ? 'The .ppk file is damaged or was edited: its MAC does not match.' : 'Wrong passphrase.');
  } else {
    macKey = new Uint8Array(0);
    if (f.encryption !== 'none') {
      const mem = Number(f.headers['Argon2-Memory']), passes = Number(f.headers['Argon2-Passes']), par = Number(f.headers['Argon2-Parallelism']);
      if (!(mem > 0 && mem <= 1 << 20 && passes > 0 && passes <= 1000 && par > 0 && par <= 64)) throw new Error('The .ppk Argon2 settings are out of range.');
      const km = await argon2(f.headers['Key-Derivation'] ?? 'Argon2id', pass, fromHex(f.headers['Argon2-Salt'] ?? ''), mem, passes, par, 80);
      priv = await aesCbcDecryptRaw(km.subarray(0, 32), km.subarray(32, 48), priv);
      macKey = km.subarray(48, 80);
    }
    if (!equalBytes(await hmac('SHA-256', macKey, ppkMacData(f.type, f.encryption, f.comment, f.pub, priv)), f.mac)) throw new Error(f.encryption === 'none' ? 'The .ppk file is damaged or was edited: its MAC does not match.' : 'Wrong passphrase.');
  }
  const pr = new Reader(f.pub);
  pr.text();
  const r = new Reader(priv);
  let parts: PrivParts;
  if (f.type === 'ssh-rsa') { const e = pr.mpint(), n = pr.mpint(); const d = r.mpint(), p = r.mpint(), q = r.mpint(), iqmp = r.mpint(); parts = { kind: 'rsa', n, e, d, p, q, iqmp }; }
  else if (f.type === 'ssh-ed25519') parts = { kind: 'ed25519', pub: pr.string(), seed: r.string() };
  else if (f.type.startsWith('ecdsa-sha2-')) { const curve = pr.text(), Q = pr.string(); parts = { kind: 'ecdsa', curve, Q, d: r.mpint() }; }
  else if (f.type === 'ssh-dss') { const p = pr.mpint(), q = pr.mpint(), g = pr.mpint(), y = pr.mpint(); parts = { kind: 'dsa', p, q, g, y, x: r.mpint() }; }
  else throw new Error(`PuTTY keys of type ${f.type} are not supported.`);
  return { ...base, priv: parts };
}

function ppkPrivBlob(p: PrivParts): Uint8Array {
  switch (p.kind) {
    case 'rsa': return concat(sshMpint(p.d), sshMpint(p.p), sshMpint(p.q), sshMpint(p.iqmp));
    case 'ed25519': return sshString(p.seed);
    case 'ecdsa': return sshMpint(p.d);
    case 'dsa': return sshMpint(p.x);
  }
}

/** An unencrypted .ppk file (PuTTY asks for no passphrase; protect it in PuTTYgen if you want one). */
export async function writePpk(k: SshKey, version: 2 | 3): Promise<string> {
  if (!k.priv) throw new Error('A .ppk file holds a private key; this is a public key.');
  const type = typeOfPriv(k.priv), pub = publicBlob(k.priv), priv = ppkPrivBlob(k.priv);
  const macData = ppkMacData(type, 'none', k.comment, pub, priv);
  const mac = version === 2
    ? await hmac('SHA-1', await digest('SHA-1', utf8('putty-private-key-file-mac-key')), macData)
    : await hmac('SHA-256', new Uint8Array(0), macData);
  const lines = (b: Uint8Array) => b64encode(b).match(/.{1,64}/g) ?? [];
  const pl = lines(pub), vl = lines(priv);
  return [`PuTTY-User-Key-File-${version}: ${type}`, 'Encryption: none', `Comment: ${k.comment}`, `Public-Lines: ${pl.length}`, ...pl,
    `Private-Lines: ${vl.length}`, ...vl, `Private-MAC: ${hex(mac)}`, ''].join('\n');
}

// ---------------------------------------------------------------- read anything

export type KeyFormat = 'openssh-public' | 'rfc4716' | 'openssh-private' | 'pem' | 'ppk' | 'certificate';

/** What the text looks like, without reading it fully. */
export function sniffKey(text: string): { format: KeyFormat | null; private: boolean } {
  const t = text.trim();
  if (/^PuTTY-User-Key-File-\d:/m.test(t)) return { format: 'ppk', private: true };
  if (t.includes('---- BEGIN SSH2 PUBLIC KEY ----')) return { format: 'rfc4716', private: false };
  if (t.includes('-----BEGIN OPENSSH PRIVATE KEY-----')) return { format: 'openssh-private', private: true };
  const pem = /-----BEGIN ([A-Z0-9 ]+)-----/.exec(t);
  if (pem) return { format: 'pem', private: /PRIVATE/.test(pem[1]) };
  if (/(?:^|\s)(?:ssh|ecdsa|sk)-[\w.@-]+-cert-v01@openssh\.com\s+AAAA/.test(t)) return { format: 'certificate', private: false };
  if (/(?:^|\s)(?:ssh|ecdsa|sk)-[\w.@-]+\s+AAAA/.test(t)) return { format: 'openssh-public', private: false };
  return { format: null, private: false };
}

/** Read a key in any supported format. A passphrase-protected private key comes back `locked` when no passphrase is given. */
export async function readKey(text: string, passphrase?: string): Promise<SshKey> {
  const t = text.trim();
  const s = sniffKey(t);
  switch (s.format) {
    case 'ppk': return readPpk(t, passphrase);
    case 'rfc4716': return readRfc4716(t);
    case 'openssh-private': case 'pem': return readPemKey(t, passphrase);
    case 'certificate': case 'openssh-public': return readPublicLine(t.split(/\r?\n/).find((l) => /AAAA/.test(l)) ?? t);
    default: throw new Error('This is not a key Devvy recognises. Paste an OpenSSH public key (ssh-ed25519 AAAA...), a private key (BEGIN ... PRIVATE KEY), an SSH2 public key or a PuTTY .ppk file.');
  }
}

// ---------------------------------------------------------------- describe

export async function fingerprintSha256(blob: Uint8Array): Promise<string> {
  return `SHA256:${b64encode(await digest('SHA-256', blob)).replace(/=+$/, '')}`;
}
export const fingerprintMd5 = (blob: Uint8Array) => `MD5:${hex(md5(blob), ':')}`;

const RANDOMART_TYPE: Record<string, string> = { 'ssh-rsa': 'RSA', 'ssh-ed25519': 'ED25519', 'ssh-dss': 'DSA', 'sk-ssh-ed25519@openssh.com': 'ED25519-SK', 'ssh-ed448': 'ED448' };
export function shortType(type: string): string {
  const base = type.replace('-cert-v01@openssh.com', '');
  const name = RANDOMART_TYPE[base] ?? (base.startsWith('sk-ecdsa') ? 'ECDSA-SK' : base.startsWith('ecdsa') ? 'ECDSA' : base);
  return base !== type ? `${name}-CERT` : name;
}

/** OpenSSH's "drunken bishop" picture of a fingerprint, as ssh-keygen -lv prints it. */
export function randomart(hash: Uint8Array, type: string, bits: number, alg = 'SHA256'): string {
  const X = 17, Y = 9, aug = ' .o+=*BOX@%&#/^SE', len = aug.length - 1;
  const field = Array.from({ length: X }, () => new Array<number>(Y).fill(0));
  let x = 8, y = 4;
  for (const byte of hash) {
    let input = byte;
    for (let b = 0; b < 4; b++) {
      x += input & 1 ? 1 : -1;
      y += input & 2 ? 1 : -1;
      x = Math.min(Math.max(x, 0), X - 1);
      y = Math.min(Math.max(y, 0), Y - 1);
      if (field[x][y] < len - 2) field[x][y]++;
      input >>= 2;
    }
  }
  field[8][4] = len - 1;
  field[x][y] = len;
  let title = `[${shortType(type)} ${bits}]`;
  if (title.length > X) title = `[${shortType(type)}]`;
  const border = (label: string) => { const l = Math.floor((X - label.length) / 2); return `+${'-'.repeat(l)}${label}${'-'.repeat(X - l - label.length)}+`; };
  const rows = Array.from({ length: Y }, (_, j) => `|${Array.from({ length: X }, (_, i) => aug[Math.min(field[i][j], len)]).join('')}|`);
  return [border(title), ...rows, border(`[${alg}]`)].join('\n');
}

export type Strength = 'good' | 'ok' | 'weak' | 'broken';
/** How strong a key is today, with the reason. */
export function keyStrength(type: string, bits: number): { level: Strength; why: string } {
  const base = type.replace('-cert-v01@openssh.com', '');
  if (base === 'ssh-dss') return { level: 'broken', why: 'DSA keys are limited to 1024 bits and OpenSSH turned them off in 7.0 and removed them in 9.8. Replace it with an Ed25519 key.' };
  if (base === 'ssh-rsa') {
    if (bits < 2048) return { level: 'broken', why: `RSA ${bits} bits is too short to be safe. OpenSSH refuses RSA keys under 1024 bits and many servers require 2048. Replace it with Ed25519 or RSA 3072+.` };
    if (bits < 3072) return { level: 'weak', why: `RSA ${bits} bits is acceptable today but below the 3072 bits now recommended (NIST, ssh-keygen's default). Prefer Ed25519.` };
    return { level: 'ok', why: `RSA ${bits} bits. Fine; Ed25519 is smaller and faster.` };
  }
  if (base.includes('ed25519')) return { level: 'good', why: 'Ed25519: the recommended key type.' };
  if (base.includes('ecdsa')) return { level: 'ok', why: 'ECDSA on a NIST curve: fine and widely supported; Ed25519 is preferred.' };
  return { level: 'ok', why: '' };
}

export interface KeyDescription {
  type: string; label: string; bits: number; curve?: string; comment: string; format: string; isPrivate: boolean; encrypted: boolean; locked: boolean;
  sha256?: string; md5?: string; art?: string; strength?: { level: Strength; why: string }; cert?: CertInfo;
}

export async function describeKey(k: SshKey): Promise<KeyDescription> {
  const out: KeyDescription = { type: k.type, label: shortType(k.type), bits: 0, comment: k.comment, format: k.format, isPrivate: !!k.priv || !!k.locked, encrypted: !!k.encrypted, locked: !!k.locked };
  if (!k.pub.length) return out;
  const info = readPublicBlob(k.pub);
  out.bits = info.bits; out.curve = info.curve; out.cert = info.cert ?? k.cert;
  out.sha256 = await fingerprintSha256(k.pub);
  out.md5 = fingerprintMd5(k.pub);
  out.art = randomart(await digest('SHA-256', k.pub), info.type, info.bits);
  out.strength = keyStrength(info.type, info.bits);
  if (out.cert?.signingKeyBlob.length) out.cert.signingKeyFingerprint = await fingerprintSha256(out.cert.signingKeyBlob);
  return out;
}

export type OutFormat = 'openssh-public' | 'rfc4716' | 'pem-public' | 'pem-rsa-public' | 'openssh-private' | 'pem-private' | 'pkcs8' | 'ppk2' | 'ppk3';
export const OUT_FORMATS: { value: OutFormat; label: string; private: boolean; file: (c: string) => string }[] = [
  { value: 'openssh-public', label: 'OpenSSH public key (.pub)', private: false, file: () => 'id_key.pub' },
  { value: 'rfc4716', label: 'RFC 4716 / SSH2 public key', private: false, file: () => 'key_ssh2.pub' },
  { value: 'pem-public', label: 'PEM public key (SPKI)', private: false, file: () => 'public.pem' },
  { value: 'pem-rsa-public', label: 'PEM RSA public key (PKCS#1)', private: false, file: () => 'public-rsa.pem' },
  { value: 'openssh-private', label: 'OpenSSH private key', private: true, file: () => 'id_key' },
  { value: 'pem-private', label: 'PEM private key (PKCS#1 / SEC1)', private: true, file: () => 'private.pem' },
  { value: 'pkcs8', label: 'PEM private key (PKCS#8)', private: true, file: () => 'private-pkcs8.pem' },
  { value: 'ppk3', label: 'PuTTY .ppk version 3', private: true, file: () => 'key.ppk' },
  { value: 'ppk2', label: 'PuTTY .ppk version 2 (older PuTTY, WinSCP)', private: true, file: () => 'key.ppk' },
];

export async function convertKey(k: SshKey, to: OutFormat): Promise<string> {
  if (k.locked) throw new NeedPassphrase();
  switch (to) {
    case 'openssh-public': return `${writeOpensshPublic(k)}\n`;
    case 'rfc4716': return writeRfc4716(k);
    case 'pem-public': return writePemPublic(k);
    case 'pem-rsa-public': if (!k.type.startsWith('ssh-rsa')) throw new Error('PKCS#1 public keys are RSA only. Choose PEM public key (SPKI).'); return writePemPublic(k, true);
    case 'openssh-private': return writeOpensshPrivate(k);
    case 'pem-private': return writePem(k, 'traditional');
    case 'pkcs8': return writePem(k, 'pkcs8');
    case 'ppk2': return writePpk(k, 2);
    case 'ppk3': return writePpk(k, 3);
  }
}
