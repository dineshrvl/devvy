/**
 * bcrypt_pbkdf, the key derivation OpenSSH uses for passphrase-protected private keys
 * ("openssh-key-v1" with kdfname "bcrypt"). A straight port of OpenBSD's bcrypt_pbkdf.c.
 *
 * Blowfish starts from the hexadecimal digits of pi. Instead of shipping its 4 KB table, the digits
 * are worked out once with BigInt (Machin's formula), which takes a few milliseconds, and checked
 * against the well-known first and last words.
 */
import { concat, digest, u32 } from './_wire';

let PI_WORDS: Uint32Array | null = null;

/** The first `n` 32-bit words of the fractional part of pi in hexadecimal. */
function piWords(n: number): Uint32Array {
  const bits = BigInt(n * 32 + 64);
  const one = 1n << bits;
  const atanInv = (x: bigint) => {
    let sum = 0n, term = one / x, k = 1n, sign = 1n;
    const x2 = x * x;
    while (term !== 0n) { sum += sign * (term / k); term /= x2; k += 2n; sign = -sign; }
    return sum;
  };
  const pi = 16n * atanInv(5n) - 4n * atanInv(239n);
  let frac = pi - 3n * one;
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    frac <<= 32n;
    out[i] = Number(frac >> bits);
    frac &= one - 1n;
  }
  return out;
}

function initial(): Uint32Array {
  if (!PI_WORDS) {
    PI_WORDS = piWords(18 + 1024);
    if (PI_WORDS[0] !== 0x243f6a88 || PI_WORDS[18] !== 0xd1310ba6 || PI_WORDS[1041] !== 0x3ac372e6) throw new Error('Blowfish tables could not be computed.');
  }
  return PI_WORDS;
}

class Blowfish {
  P: Uint32Array; S: Uint32Array;
  constructor() { const w = initial(); this.P = w.slice(0, 18); this.S = w.slice(18); }
  private F(x: number) {
    const S = this.S;
    return (((S[x >>> 24] + S[256 + ((x >>> 16) & 255)]) ^ S[512 + ((x >>> 8) & 255)]) + S[768 + (x & 255)]) >>> 0;
  }
  encipher(l: number, r: number): [number, number] {
    const P = this.P;
    l = (l ^ P[0]) >>> 0;
    for (let i = 1; i <= 16; i += 2) {
      r = (r ^ this.F(l) ^ P[i]) >>> 0;
      l = (l ^ this.F(r) ^ P[i + 1]) >>> 0;
    }
    return [(r ^ P[17]) >>> 0, l];
  }
  /** Blowfish_expandstate (data given) and Blowfish_expand0state (data null). */
  expand(key: Uint8Array, data: Uint8Array | null) {
    let j = 0;
    const word = (b: Uint8Array) => { let w = 0; for (let k = 0; k < 4; k++) { w = ((w << 8) | b[j]) >>> 0; j = (j + 1) % b.length; } return w; };
    for (let i = 0; i < 18; i++) this.P[i] = (this.P[i] ^ word(key)) >>> 0;
    j = 0;
    let l = 0, r = 0;
    const fill = (arr: Uint32Array, from: number, to: number) => {
      for (let i = from; i < to; i += 2) {
        if (data) { l = (l ^ word(data)) >>> 0; r = (r ^ word(data)) >>> 0; }
        [l, r] = this.encipher(l, r);
        arr[i] = l; arr[i + 1] = r;
      }
    };
    fill(this.P, 0, 18);
    fill(this.S, 0, 1024);
  }
}

const MAGIC = new TextEncoder().encode('OxychromaticBlowfishSwatDynamite');

function bcryptHash(sha2pass: Uint8Array, sha2salt: Uint8Array): Uint8Array {
  const bf = new Blowfish();
  bf.expand(sha2pass, sha2salt);
  for (let i = 0; i < 64; i++) { bf.expand(sha2salt, null); bf.expand(sha2pass, null); }
  const c = new Uint32Array(8);
  for (let i = 0; i < 8; i++) c[i] = ((MAGIC[i * 4] << 24) | (MAGIC[i * 4 + 1] << 16) | (MAGIC[i * 4 + 2] << 8) | MAGIC[i * 4 + 3]) >>> 0;
  for (let n = 0; n < 64; n++) for (let i = 0; i < 8; i += 2) [c[i], c[i + 1]] = bf.encipher(c[i], c[i + 1]);
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) { out[i * 4] = c[i] & 255; out[i * 4 + 1] = (c[i] >>> 8) & 255; out[i * 4 + 2] = (c[i] >>> 16) & 255; out[i * 4 + 3] = c[i] >>> 24; }
  return out;
}

export async function bcryptPbkdf(pass: Uint8Array, salt: Uint8Array, keylen: number, rounds: number): Promise<Uint8Array> {
  if (rounds < 1 || keylen < 1 || keylen > 1024) throw new Error('The key derivation settings are not valid.');
  const stride = Math.ceil(keylen / 32);
  let amt = Math.ceil(keylen / stride);
  const key = new Uint8Array(keylen);
  const sha2pass = await digest('SHA-512', pass);
  let left = keylen;
  for (let count = 1; left > 0; count++) {
    let tmp = bcryptHash(sha2pass, await digest('SHA-512', concat(salt, u32(count))));
    const out = tmp.slice();
    for (let i = 1; i < rounds; i++) {
      tmp = bcryptHash(sha2pass, await digest('SHA-512', tmp));
      for (let j = 0; j < 32; j++) out[j] ^= tmp[j];
    }
    amt = Math.min(amt, left);
    let i = 0;
    for (; i < amt; i++) {
      const dest = i * stride + (count - 1);
      if (dest >= keylen) break;
      key[dest] = out[i];
    }
    left -= i;
  }
  return key;
}
