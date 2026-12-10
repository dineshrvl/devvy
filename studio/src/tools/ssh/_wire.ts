/**
 * Byte helpers for the SSH tools: base64, hex, the SSH wire format (RFC 4251 strings and mpints),
 * a small DER reader and writer for PEM keys, and MD5 (for MD5 fingerprints and legacy PEM keys).
 * Plain functions, no dependencies, so the key tools load nothing else until they need it.
 */

const te = new TextEncoder();
const td = new TextDecoder();
export const utf8 = (s: string) => te.encode(s);
export const fromUtf8 = (b: Uint8Array) => td.decode(b);

export function b64encode(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64decode(s: string): Uint8Array {
  const clean = s.replace(/[\s]/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  if (!/^[A-Za-z0-9+/]*=*$/.test(padded)) throw new Error('This is not valid base64.');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const hex = (b: Uint8Array, sep = '') => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(sep);
export function fromHex(s: string): Uint8Array {
  const c = s.replace(/[\s:]/g, '');
  if (c.length % 2 || /[^0-9a-f]/i.test(c)) throw new Error('This is not valid hex.');
  return Uint8Array.from({ length: c.length / 2 }, (_, i) => parseInt(c.slice(i * 2, i * 2 + 2), 16));
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export const equalBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export const u32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
export const sshString = (v: Uint8Array | string) => { const b = typeof v === 'string' ? utf8(v) : v; return concat(u32(b.length), b); };
/** A non-negative big integer in SSH mpint form (from unsigned big-endian bytes). */
export function sshMpint(v: Uint8Array): Uint8Array {
  let i = 0;
  while (i < v.length && v[i] === 0) i++;
  let b = v.subarray(i);
  if (!b.length) return u32(0);
  if (b[0] & 0x80) b = concat(new Uint8Array([0]), b);
  return sshString(b);
}
/** Unsigned big-endian bytes without leading zeros. */
export function unsigned(v: Uint8Array): Uint8Array {
  let i = 0;
  while (i < v.length - 1 && v[i] === 0) i++;
  return v.subarray(i);
}
export function bitLength(v: Uint8Array): number {
  const b = unsigned(v);
  if (!b.length || (b.length === 1 && b[0] === 0)) return 0;
  return (b.length - 1) * 8 + (32 - Math.clz32(b[0]));
}

/** Reads SSH wire-format fields in order. Throws a readable error when the data runs out. */
export class Reader {
  pos = 0;
  constructor(readonly buf: Uint8Array) {}
  get left() { return this.buf.length - this.pos; }
  u32(): number {
    if (this.left < 4) throw new Error('The key data ends too early.');
    const b = this.buf, p = this.pos;
    this.pos += 4;
    return ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
  }
  u64(): bigint { const hi = this.u32(), lo = this.u32(); return (BigInt(hi) << 32n) | BigInt(lo); }
  bytes(n: number): Uint8Array {
    if (n > this.left) throw new Error('The key data ends too early.');
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  string(): Uint8Array { return this.bytes(this.u32()); }
  text(): string { return fromUtf8(this.string()); }
  /** An mpint as unsigned bytes (the sign byte dropped). */
  mpint(): Uint8Array { return unsigned(this.string()); }
}

// ---------- DER ----------

export interface Der { tag: number; body: Uint8Array; children?: Der[] }

export function derRead(buf: Uint8Array, start = 0): { node: Der; end: number } {
  if (start + 2 > buf.length) throw new Error('The DER data ends too early.');
  const tag = buf[start];
  let len = buf[start + 1], p = start + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n > 4 || p + n > buf.length) throw new Error('The DER length is not valid.');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[p + i];
    p += n;
  }
  if (p + len > buf.length) throw new Error('The DER data ends too early.');
  const body = buf.subarray(p, p + len);
  const node: Der = { tag, body };
  // SEQUENCE, SET and context-specific constructed tags hold children.
  if (tag === 0x30 || tag === 0x31 || (tag & 0xe0) === 0xa0) {
    node.children = [];
    let q = 0;
    while (q < body.length) { const r = derRead(body, q); node.children.push(r.node); q = r.end; }
  }
  return { node, end: p + len };
}
export const derParse = (buf: Uint8Array) => derRead(buf).node;

function derLen(n: number): Uint8Array {
  if (n < 0x80) return new Uint8Array([n]);
  const bytes: number[] = [];
  while (n > 0) { bytes.unshift(n & 255); n = Math.floor(n / 256); }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}
export const derTlv = (tag: number, body: Uint8Array) => concat(new Uint8Array([tag]), derLen(body.length), body);
export const derSeq = (...items: Uint8Array[]) => derTlv(0x30, concat(...items));
export function derInt(v: Uint8Array | number): Uint8Array {
  let b = typeof v === 'number' ? new Uint8Array([v]) : unsigned(v);
  if (!b.length) b = new Uint8Array([0]);
  if (b[0] & 0x80) b = concat(new Uint8Array([0]), b);
  return derTlv(0x02, b);
}
export const derOctets = (b: Uint8Array) => derTlv(0x04, b);
export const derBits = (b: Uint8Array) => derTlv(0x03, concat(new Uint8Array([0]), b));
export const derNull = () => new Uint8Array([0x05, 0x00]);
export function derOid(oid: string): Uint8Array {
  const parts = oid.split('.').map(Number);
  const out: number[] = [parts[0] * 40 + parts[1]];
  for (const p of parts.slice(2)) {
    const chunk: number[] = [p & 0x7f];
    let v = Math.floor(p / 128);
    while (v > 0) { chunk.unshift((v & 0x7f) | 0x80); v = Math.floor(v / 128); }
    out.push(...chunk);
  }
  return derTlv(0x06, new Uint8Array(out));
}
export function oidText(body: Uint8Array): string {
  const out = [Math.floor(body[0] / 40), body[0] % 40];
  let v = 0;
  for (const b of body.subarray(1)) { v = v * 128 + (b & 0x7f); if (!(b & 0x80)) { out.push(v); v = 0; } }
  return out.join('.');
}

export function pemWrap(label: string, der: Uint8Array, headers = ''): string {
  return `-----BEGIN ${label}-----\n${headers}${b64encode(der).match(/.{1,64}/g)?.join('\n') ?? ''}\n-----END ${label}-----\n`;
}

// ---------- MD5 (RFC 1321) ----------

const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

export function md5(data: Uint8Array): Uint8Array {
  const len = data.length;
  const total = ((len + 8) >>> 6) + 1;
  const buf = new Uint8Array(total * 64);
  buf.set(data);
  buf[len] = 0x80;
  const bits = len * 8;
  const dv = new DataView(buf.buffer);
  dv.setUint32(buf.length - 8, bits >>> 0, true);
  dv.setUint32(buf.length - 4, Math.floor(bits / 2 ** 32), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < buf.length; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      const s = S[(i >> 4) * 4 + (i % 4)];
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((v, i) => ov.setUint32(i * 4, v, true));
  return out;
}

export async function digest(alg: 'SHA-1' | 'SHA-256' | 'SHA-512', data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest(alg, data as BufferSource));
}
export async function hmac(alg: 'SHA-1' | 'SHA-256', key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  // WebCrypto refuses an empty HMAC key; HMAC pads keys with zeros, so one zero byte gives the same result.
  const k = await crypto.subtle.importKey('raw', (key.length ? key : new Uint8Array(1)) as BufferSource, { name: 'HMAC', hash: alg }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data as BufferSource));
}
