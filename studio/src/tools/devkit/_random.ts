/** Unbiased random helpers built on crypto.getRandomValues. */
export function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)));
  return out;
}

/** A uniformly random integer in [0, max) using rejection sampling. */
export function randomInt(max: number): number {
  if (max <= 1) return 0;
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % max;
}

export function randomFrom(alphabet: string, length: number): string {
  const chars = [...alphabet];
  if (!chars.length) throw new Error('Choose at least one kind of character.');
  let s = '';
  for (let i = 0; i < length; i++) s += chars[randomInt(chars.length)];
  return s;
}

export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export function toBase64(b: Uint8Array, url = false): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  const out = btoa(s);
  return url ? out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : out;
}
export function fromBase64(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, ''));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Clamp a count option to a whole number in a safe range. */
export function count(v: unknown, min: number, max: number, label = 'a count'): number {
  const n = Math.floor(Number(v));
  if (!isFinite(n)) throw new Error(`Enter ${label}.`);
  return Math.min(max, Math.max(min, n));
}

/** Bits of entropy for a random string of `length` characters over an alphabet of `size`. */
export const entropyBits = (size: number, length: number) => (size > 1 ? length * Math.log2(size) : 0);
