// Run functions of hash.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { oneFile } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { fromBase64, toBase64 } from './_random';
import { argon2Check, argon2Hash, bcryptCheck, bcryptHash, parseArgon2, parseBcrypt, type Argon2Variant } from './_password';
import { ALGOS } from './hash';
/** The digests most download pages publish. */
export const COMMON_ALGOS = ['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512', 'SHA3-256', 'CRC32'] as const;
/** Checksums and unkeyed fast hashes have no standard HMAC form. */
const NO_HMAC: readonly string[] = ['CRC32', 'CRC32C', 'xxHash64', 'BLAKE3'];
export type Algo = typeof ALGOS[number];

async function hasher(algo: Algo) {
  const h = await import('hash-wasm');
  switch (algo) {
    case 'MD5': return h.createMD5();
    case 'SHA-1': return h.createSHA1();
    case 'SHA-224': return h.createSHA224();
    case 'SHA-256': return h.createSHA256();
    case 'SHA-384': return h.createSHA384();
    case 'SHA-512': return h.createSHA512();
    case 'SHA3-256': return h.createSHA3(256);
    case 'SHA3-512': return h.createSHA3(512);
    case 'BLAKE2b-512': return h.createBLAKE2b(512);
    case 'BLAKE3': return h.createBLAKE3(256);
    case 'RIPEMD-160': return h.createRIPEMD160();
    case 'xxHash64': return h.createXXHash64();
    case 'CRC32': return h.createCRC32();
    case 'CRC32C': return h.createCRC32(0x82f63b78);
  }
}

const enc = (bytes: Uint8Array, format: string) =>
  format === 'base64' ? toBase64(bytes) : format === 'HEX' ? hexOf(bytes).toUpperCase() : hexOf(bytes);
const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Digest of some bytes. With a key, the result is an HMAC (not available for CRC32). */
export async function digest(algo: Algo, data: Uint8Array, format = 'hex', hmacKey?: Uint8Array): Promise<string> {
  const h = await hasher(algo);
  if (hmacKey) {
    if (NO_HMAC.includes(algo)) throw new Error(`${algo} is a checksum or unkeyed fast hash and cannot be used for HMAC.`);
    const { createHMAC } = await import('hash-wasm');
    const m = await createHMAC(Promise.resolve(h), hmacKey);
    m.init(); m.update(data);
    return enc(m.digest('binary'), format);
  }
  h.init(); h.update(data);
  return enc(h.digest('binary'), format);
}

/** Digest of a file with every algorithm, reading it in chunks so large files do not fill memory. */
export async function digestFile(file: Blob, algos: readonly Algo[], format = 'hex', signal?: AbortSignal): Promise<Record<string, string>> {
  const hs = await Promise.all(algos.map(hasher));
  hs.forEach((h) => h.init());
  const CHUNK = 4 * 1024 * 1024;
  for (let off = 0; off < file.size; off += CHUNK) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const buf = new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer());
    hs.forEach((h) => h.update(buf));
  }
  return Object.fromEntries(algos.map((a, i) => [a, enc(hs[i].digest('binary'), format)]));
}

/** Read an HMAC key typed as text, hex or Base64. */
export function keyBytes(key: string, format = 'text'): Uint8Array {
  if (format === 'hex') {
    const h = key.replace(/^0x/i, '').replace(/[\s:,-]+/g, '');
    if (!/^([0-9a-f]{2})*$/i.test(h)) throw new Error('The key is not valid hex: use pairs of 0-9 and a-f.');
    return Uint8Array.from(h.match(/.{2}/g) ?? [], (x) => parseInt(x, 16));
  }
  if (format === 'base64') { try { return fromBase64(key.trim()); } catch { throw new Error('The key is not valid Base64.'); } }
  return new TextEncoder().encode(key);
}

/** Digest length in bytes for each algorithm. */
export const DIGEST_BYTES: Record<Algo, number> = { MD5: 16, 'SHA-1': 20, 'SHA-224': 28, 'SHA-256': 32, 'SHA-384': 48, 'SHA-512': 64, 'SHA3-256': 32, 'SHA3-512': 64, 'BLAKE2b-512': 64, BLAKE3: 32, 'RIPEMD-160': 20, xxHash64: 8, CRC32: 4, CRC32C: 4 };
const ALGO_PREFIX = /^(sha3?-?\d+(?:[-/]\d+)?|md5|crc32c?|blake\w*(?:-\d+)?|ripemd-?160|xxh(?:ash)?-?64)\s*[:=-]\s*/i;

/**
 * Every way an expected checksum could be read, as lower-case hex. Accepts hex in any case (with an optional 0x, colons or
 * an "sha256:" style prefix), Base64 or URL-safe Base64 (also "sha256-..." as used in integrity attributes), a whole
 * sha256sum line ("checksum  file") and a BSD-style line ("SHA256 (file) = checksum").
 */
export function expectedCandidates(raw: string): { hex: string; as: 'hex' | 'Base64' }[] {
  const out: { hex: string; as: 'hex' | 'Base64' }[] = [];
  const words = raw.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return out;
  // The checksum is the first word of a sha256sum line and the last word of a BSD-style line ("SHA256 (file) = checksum").
  const bsd = words.length >= 3 && words[words.length - 2] === '=';
  for (const word of [bsd ? words[words.length - 1] : words[0]]) {
    const w = word.replace(ALGO_PREFIX, '');
    const hex = w.replace(/^0x/i, '').replace(/:/g, '').toLowerCase();
    if (hex.length >= 8 && hex.length % 2 === 0 && /^[0-9a-f]+$/.test(hex)) out.push({ hex, as: 'hex' });
    if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(w) && w.replace(/=+$/, '').length % 4 !== 1) {
      try { const bytes = fromBase64(w); if (bytes.length >= 4) out.push({ hex: hexOf(bytes), as: 'Base64' }); } catch { /* not Base64 */ }
    }
  }
  return out;
}

export interface ChecksumResult { match: boolean; algo?: Algo; as?: 'hex' | 'Base64'; /** Algorithms whose digests have the length of the expected value. */ sameLength: Algo[]; message: string }
/** Compare an expected checksum, written as hex or Base64, with digests given as lower-case hex. The output format plays no part. */
export function compareChecksum(expected: string, hexDigests: Partial<Record<Algo, string>>): ChecksumResult {
  const cands = expectedCandidates(expected);
  const computed = Object.keys(hexDigests) as Algo[];
  for (const c of cands) {
    const algo = computed.find((a) => hexDigests[a]!.toLowerCase() === c.hex);
    if (algo) return { match: true, algo, as: c.as, sameLength: [algo], message: `Match (${algo})` };
  }
  if (!cands.length) return { match: false, sameLength: [], message: 'The expected value is not a checksum in hex or Base64.' };
  // Prefer the reading whose length belongs to a known algorithm; hex first, because that is how checksums are usually published.
  const read = cands.find((c) => ALGOS.some((a) => DIGEST_BYTES[a] === c.hex.length / 2)) ?? cands[0];
  const bytes = read.hex.length / 2;
  const sameLength = ALGOS.filter((a) => DIGEST_BYTES[a] === bytes);
  const checked = sameLength.filter((a) => computed.includes(a)), unchecked = sameLength.filter((a) => !computed.includes(a));
  const list = (a: readonly string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} or ${a[a.length - 1]}` : a[0]);
  const size = `${bytes * 8} bits (${read.as})`;
  let message: string;
  if (!sameLength.length) message = `The expected value is ${size} long, which is not the length of any algorithm here. Check that all of it was pasted.`;
  else if (!checked.length) message = `The expected value is ${size} long, the length of ${list(sameLength)}, which ${sameLength.length > 1 ? 'were' : 'was'} not calculated. Set Algorithms to "All" and run again.`;
  else message = `The expected value is ${size} long, the length of ${list(sameLength)}. It differs from this file's ${list(checked)}${unchecked.length ? `; ${list(unchecked)} ${unchecked.length > 1 ? 'were' : 'was'} not calculated (set Algorithms to "All" to include ${unchecked.length > 1 ? 'them' : 'it'})` : ''}.`;
  return { match: false, as: read.as, sameLength, message };
}
const hexBytes = (h: string) => Uint8Array.from(h.match(/.{2}/g) ?? [], (x) => parseInt(x, 16));

export async function runHashGenerator({ input, opt }: RunContext): Promise<Output> {
  let s = input.src ?? '';
  if (!s) throw new Idle();
  if (opt.trim) s = s.replace(/\r?\n$/, '');
  const data = new TextEncoder().encode(s);
  const key = opt.hmac ? keyBytes(String(opt.key ?? ''), opt.keyFormat) : undefined;
  if (opt.hmac && !key!.length) throw new Error('Enter an HMAC key.');
  const algos = ALGOS.filter((a) => !(opt.hmac && NO_HMAC.includes(a)));
  const rows = await Promise.all(algos.map(async (a) => ({ label: opt.hmac ? `HMAC-${a}` : a, value: await digest(a, data, opt.format, key) })));
  return { kind: 'kv', rows: [...rows, { label: 'Input size', value: `${data.length.toLocaleString()} bytes (UTF-8)` }] };
}

export async function runFileHash(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const algos: readonly Algo[] = ctx.opt.set === 'all' ? ALGOS : COMMON_ALGOS;
  // Digests are kept as hex for the comparison, so the Output format only changes how they are shown.
  const d = await digestFile(f, algos, 'hex', ctx.signal);
  const rows = algos.map((a) => ({ label: a, value: enc(hexBytes(d[a]), String(ctx.opt.format ?? 'hex')) }));
  const want = String(ctx.opt.expected ?? '').trim();
  const out = [];
  if (want) {
    const c = compareChecksum(want, d);
    out.push({ label: 'Comparison', value: c.match ? c.message : 'No match', hint: c.match ? (c.as === 'Base64' ? 'The expected value was read as Base64.' : undefined) : c.message });
  }
  return { kind: 'kv', hero: !!want, rows: [...out, ...rows, { label: 'File', value: f.name }, { label: 'Size', value: `${formatBytes(f.size)} (${f.size.toLocaleString()} bytes)` }] };
}

export async function runBcryptHash({ input, opt }: RunContext): Promise<Output> {
  const pw = input.src ?? '';
  if (!pw) throw new Idle();
  const bytes = new TextEncoder().encode(pw).length;
  const long = bytes > 72 ? [{ label: 'Warning', value: `The password is ${bytes} bytes; bcrypt uses only the first 72.` }] : [];
  if (opt.action === 'verify') {
    const h = String(opt.hash ?? '').trim();
    if (!h) throw new Idle('Paste the bcrypt hash to check');
    const ok = await bcryptCheck(pw, h);
    const info = parseBcrypt(h)!;
    return { kind: 'kv', hero: true, rows: [{ label: 'Result', value: ok ? 'Match' : 'No match', hint: ok ? 'The password is the one this hash was made from.' : 'The password does not produce this hash.' },
      { label: 'Version', value: `$${info.version}$` }, { label: 'Cost', value: `${info.cost} (${(2 ** info.cost).toLocaleString()} rounds)` }, ...long] };
  }
  const cost = Math.round(Number(opt.cost ?? 10));
  const t0 = performance.now();
  const h = await bcryptHash(pw, cost);
  return { kind: 'kv', hero: true, rows: [{ label: 'bcrypt hash', value: h }, { label: 'Cost', value: `${cost} (${(2 ** cost).toLocaleString()} rounds)` },
    { label: 'Time on this device', value: `${Math.round(performance.now() - t0)} ms` }, ...long] };
}

export async function runArgon2Hash({ input, opt }: RunContext): Promise<Output> {
  const pw = input.src ?? '';
  if (!pw) throw new Idle();
  if (opt.action === 'verify') {
    const h = String(opt.hash ?? '').trim();
    if (!h) throw new Idle('Paste the Argon2 hash to check');
    const ok = await argon2Check(pw, h);
    const i = parseArgon2(h)!;
    return { kind: 'kv', hero: true, rows: [{ label: 'Result', value: ok ? 'Match' : 'No match', hint: ok ? 'The password is the one this hash was made from.' : 'The password does not produce this hash.' },
      { label: 'Settings', value: `${i.variant}, ${i.memoryKiB.toLocaleString()} KiB, ${i.iterations} passes, ${i.parallelism} lanes, version ${i.version === 19 ? '1.3' : '1.0'}` }] };
  }
  const t0 = performance.now();
  const h = await argon2Hash(pw, { variant: opt.variant as Argon2Variant, memoryKiB: Math.round(Number(opt.memory)), iterations: Math.round(Number(opt.iterations)), parallelism: Math.round(Number(opt.parallelism)), hashLength: Math.round(Number(opt.length)) });
  return { kind: 'kv', hero: true, rows: [{ label: 'Argon2 hash', value: h }, { label: 'Time on this device', value: `${Math.round(performance.now() - t0)} ms` }] };
}
