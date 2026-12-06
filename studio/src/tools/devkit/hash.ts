import { defineTool, Idle } from '~/core/types';
import { oneFile } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { fromBase64, toBase64 } from './_random';

export const ALGOS = ['MD5', 'SHA-1', 'SHA-224', 'SHA-256', 'SHA-384', 'SHA-512', 'SHA3-256', 'SHA3-512', 'BLAKE2b-512', 'BLAKE3', 'RIPEMD-160', 'xxHash64', 'CRC32', 'CRC32C'] as const;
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

const formatOpt = { id: 'format', label: 'Output', kind: 'select' as const, default: 'hex', help: 'How the hash is written: lower-case hex (the usual form), upper-case hex, or Base64.', choices: [{ value: 'hex', label: 'hex' }, { value: 'HEX', label: 'HEX' }, { value: 'base64', label: 'Base64' }] };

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

export default defineTool({
  id: 'hashing', name: 'Hash Generator', category: 'security', icon: 'Hash',
  description: 'MD5, SHA-1, SHA-2, SHA-3, BLAKE2b, BLAKE3, RIPEMD-160, xxHash64, CRC32 and CRC32C digests of text or files of any size, with optional HMAC. Everything is computed on this device.',
  keywords: ['checksum', 'digest', 'md5', 'sha256', 'hmac', 'blake3', 'blake2', 'sha3', 'xxhash', 'crc32c', 'ripemd', 'sha224'],
  modes: [
    { id: 'hash-generator', name: 'Text hash',
      help: {
        summary: 'A hash is a short fixed-length fingerprint of some data: the same text always gives the same hash, and any change gives a completely different one. This shows the hash of your text under 14 algorithms at once, including MD5, SHA-1, SHA-256 and CRC32 (a short checksum used to detect accidental errors).',
        steps: [
          'Type or paste the text. Every hash updates as you type.',
          'Copy the row for the algorithm you need. SHA-256 is the usual choice today.',
          'For a keyed hash, turn on HMAC and enter the secret key.',
        ],
        example: { input: 'The quick brown fox jumps over the lazy dog', output: 'MD5      9e107d9d372bb6826bd81d3542a419d6\nSHA-256  d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592' },
        notes: [
          'Every character counts, including spaces and a line break at the end. If your result differs from another tool\'s, turn on "Ignore a trailing newline" or check for extra whitespace.',
          'Text is hashed as UTF-8.',
          'A hash cannot be turned back into the text. It is not encryption.',
          'MD5 and SHA-1 are broken for security use: keep them for checksums and old systems only. CRC32 and xxHash64 only detect accidental changes.',
          'Do not store passwords with any of these. Passwords need a slow, salted algorithm such as bcrypt or Argon2.',
          'HMAC (a hash mixed with a secret key, used to sign webhooks and API requests) is not available for CRC32, CRC32C, xxHash64 or BLAKE3, so those rows are left out.',
        ],
      },
      keywords: ['md5', 'sha1', 'sha256', 'sha512', 'crc32', 'hmac', 'checksum'],
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'The quick brown fox jumps over the lazy dog' }],
      options: [
        formatOpt,
        { id: 'hmac', label: 'HMAC', help: 'Sign the text with a secret key.', kind: 'toggle' },
        { id: 'key', label: 'HMAC key', kind: 'text', default: 'secret', showIf: (o) => !!o.hmac },
        { id: 'keyFormat', label: 'Key is', kind: 'select', default: 'text', showIf: (o) => !!o.hmac, choices: [{ value: 'text', label: 'Text (UTF-8)' }, { value: 'hex', label: 'Hex' }, { value: 'base64', label: 'Base64' }] },
        { id: 'trim', label: 'Ignore a trailing newline', kind: 'toggle', help: 'Leaves one line break at the very end of the text out of the hash.' },
      ],
      run: async ({ input, opt }) => {
        let s = input.src ?? '';
        if (!s) throw new Idle();
        if (opt.trim) s = s.replace(/\r?\n$/, '');
        const data = new TextEncoder().encode(s);
        const key = opt.hmac ? keyBytes(String(opt.key ?? ''), opt.keyFormat) : undefined;
        if (opt.hmac && !key!.length) throw new Error('Enter an HMAC key.');
        const algos = ALGOS.filter((a) => !(opt.hmac && NO_HMAC.includes(a)));
        const rows = await Promise.all(algos.map(async (a) => ({ label: opt.hmac ? `HMAC-${a}` : a, value: await digest(a, data, opt.format, key) })));
        return { kind: 'kv', rows: [...rows, { label: 'Input size', value: `${data.length.toLocaleString()} bytes (UTF-8)` }] };
      } },
    { id: 'file-hash', name: 'File checksum',
      help: {
        summary: 'Calculates the checksum of a file: a fingerprint that changes if even one byte of the file changes. Use it to confirm that a download is complete and has not been altered, by comparing with the checksum the publisher lists.',
        steps: [
          'Add the file.',
          'Paste the publisher\'s checksum into "Expected checksum".',
          'Read the Comparison row at the top: Match names the algorithm that agreed. No match means the file is different, or that the checksum was made with an algorithm that was not calculated; the row says which.',
        ],
        notes: [
          'The file is read on this device in 4 MB pieces, so files of many gigabytes work without filling memory. They take a while; choosing fewer algorithms is faster.',
          'The expected checksum can be hex in any case or Base64, whatever Output is set to. Spaces around it, a prefix such as "sha256:" or "sha256-", and a file name after it are ignored.',
          'When nothing matches, the Comparison row says which algorithm the expected value belongs to, judged by its length. Several algorithms share a length (SHA-256, SHA3-256 and BLAKE3 are all 256 bits), so it may name more than one.',
          'A match proves the file equals the one the checksum was made from. It only proves the file is genuine if you got the checksum from a source you trust.',
          'There is no HMAC option for files.',
        ],
      },
      description: 'The file is read on this device and never uploaded.', keywords: ['checksum', 'verify download', 'sha256sum', 'md5sum'],
      inputs: [{ id: 'file', kind: 'file', hint: 'Any file, any size' }],
      options: [
        formatOpt,
        { id: 'set', label: 'Algorithms', kind: 'select', default: 'common', choices: [{ value: 'common', label: 'Common (MD5, SHA-1, SHA-2, SHA3-256, CRC32)' }, { value: 'all', label: `All ${ALGOS.length}` }], help: 'The file is read once in 4 MB pieces, so files of many gigabytes work without filling memory.' },
        { id: 'expected', label: 'Expected checksum', kind: 'text', placeholder: 'Paste a checksum to compare', help: 'Hex (any case) or Base64, whatever Output is set to. Compared with every digest. A whole sha256sum line (checksum then file name) also works.' },
      ],
      run: async (ctx) => {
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
      } },
  ],
});
