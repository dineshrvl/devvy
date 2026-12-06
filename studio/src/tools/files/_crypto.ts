/**
 * Encrypted file container. All integers are big-endian.
 *
 * Version 3 ("DVYENC03", written by this tool today) derives the key with Argon2id and records the function
 * and its parameters in the header. It is chunked, so files of any size are encrypted and decrypted a piece
 * at a time without loading them whole:
 *   0   8  magic "DVYENC03"
 *   8   1  key derivation function: 2 = Argon2id (version 1.3, RFC 9106)
 *   9   1  Argon2 parallelism (lanes)
 *   10  2  reserved, zero
 *   12  4  Argon2 time cost (passes)
 *   16  4  Argon2 memory cost in KiB
 *   20  16 random salt
 *   36  4  chunk size in bytes of plaintext (1 MiB by default)
 *   40  7  random nonce prefix
 *   47  1  reserved, zero
 *   48  .. chunks: each is up to one chunk of plaintext sealed with AES-256-GCM, followed by its 16-byte tag.
 * Chunk nonce (12 bytes) = nonce prefix, chunk counter (4), last-chunk flag (1). The whole header is
 * authenticated with every chunk. The counter stops chunks being reordered and the flag stops truncation.
 * The plaintext stream is: name length (2), name (UTF-8), type length (2), media type, then the file bytes.
 * Key = Argon2id(passphrase as NFKC UTF-8, salt, passes, memory, lanes) giving 32 bytes.
 *
 * Version 2 ("DVYENC02", PBKDF2; still read, and written when PBKDF2 is chosen): magic, PBKDF2-HMAC-SHA-256
 * iteration count (4), salt (16), chunk size (4), nonce prefix (7), reserved (1), then the same chunks. 40-byte header.
 *
 * Version 1 ("DVYENC01", older files, still decrypted): magic, iterations (4), salt (16), nonce (12), then
 * one AES-256-GCM ciphertext of the same plaintext stream with the header as additional data.
 */
import { ARGON2_OWASP, checkKdf, deriveAesKey, kdfGuessRate, type Kdf } from './_kdf';

const MAGIC1 = [0x44, 0x56, 0x59, 0x45, 0x4e, 0x43, 0x30, 0x31];
const MAGIC2 = [0x44, 0x56, 0x59, 0x45, 0x4e, 0x43, 0x30, 0x32];
const MAGIC3 = [0x44, 0x56, 0x59, 0x45, 0x4e, 0x43, 0x30, 0x33];
const HEADER = 40, HEADER3 = 48, TAG = 16;
/** OWASP's current minimum for PBKDF2-HMAC-SHA-256. */
export const DEFAULT_ITERATIONS = 600_000;
/** New files: Argon2id with OWASP's recommended parameters. */
export const DEFAULT_KDF: Kdf = ARGON2_OWASP;
export const CHUNK_SIZE = 1024 * 1024;

/** The layout of the current format as rows, for display next to the tool. */
export const FORMAT_ROWS: [string, string, string][] = [
  ['0', '8', 'Magic "DVYENC03"'],
  ['8', '1', 'Key derivation function: 2 = Argon2id v1.3'],
  ['9', '1', 'Argon2 parallelism (lanes)'],
  ['10', '2', 'Reserved (0)'],
  ['12', '4', 'Argon2 time cost (passes)'],
  ['16', '4', 'Argon2 memory cost in KiB'],
  ['20', '16', 'Random salt'],
  ['36', '4', 'Chunk size (plaintext bytes, 1 MiB)'],
  ['40', '7', 'Random nonce prefix'],
  ['47', '1', 'Reserved (0)'],
  ['48', '...', 'Chunks: AES-256-GCM ciphertext + 16-byte tag each'],
];
/** The PBKDF2 container, written when PBKDF2 is chosen and read from older files. */
export const FORMAT_ROWS_V2: [string, string, string][] = [
  ['0', '8', 'Magic "DVYENC02"'],
  ['8', '4', 'PBKDF2-HMAC-SHA-256 iteration count'],
  ['12', '16', 'Random salt'],
  ['28', '4', 'Chunk size (plaintext bytes, 1 MiB)'],
  ['32', '7', 'Random nonce prefix'],
  ['39', '1', 'Reserved (0)'],
  ['40', '...', 'Chunks: AES-256-GCM ciphertext + 16-byte tag each'],
];

type Progress = (done: number, total: number) => void;
const stop = (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); };
const WRONG = 'Wrong passphrase, or the file has been changed since it was encrypted.';

const deriveKey = (passphrase: string, salt: Uint8Array, iterations: number) => deriveAesKey(passphrase, salt, { kind: 'pbkdf2', iterations });
function metaBytes(name: string, type: string): Uint8Array {
  const enc = new TextEncoder();
  const nameBytes = enc.encode(name).subarray(0, 65535), typeBytes = enc.encode(type).subarray(0, 65535);
  const meta = new Uint8Array(4 + nameBytes.length + typeBytes.length);
  const v = new DataView(meta.buffer);
  v.setUint16(0, nameBytes.length); meta.set(nameBytes, 2);
  v.setUint16(2 + nameBytes.length, typeBytes.length); meta.set(typeBytes, 4 + nameBytes.length);
  return meta;
}
function readMeta(plain: Uint8Array): { name: string; type: string; start: number } {
  const pv = new DataView(plain.buffer, plain.byteOffset, plain.byteLength), dec = new TextDecoder();
  if (plain.length < 4) throw new Error('The file header is damaged.');
  const nameLen = pv.getUint16(0);
  if (4 + nameLen > plain.length) throw new Error('The file header is damaged.');
  const typeLen = pv.getUint16(2 + nameLen);
  const start = 4 + nameLen + typeLen;
  if (start > plain.length) throw new Error('The file header is damaged.');
  // eslint-disable-next-line no-control-regex
  const name = dec.decode(plain.subarray(2, 2 + nameLen)).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || 'decrypted-file';
  return { name, type: dec.decode(plain.subarray(4 + nameLen, start)), start };
}
function chunkNonce(prefix: Uint8Array, counter: number, last: boolean): Uint8Array {
  const n = new Uint8Array(12);
  n.set(prefix, 0);
  new DataView(n.buffer).setUint32(7, counter);
  n[11] = last ? 1 : 0;
  return n;
}
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

/**
 * Encrypts a file of any size in chunks. The result is a Blob made of the header and the sealed chunks.
 * `kdf` is the key derivation: Argon2id parameters write the version 3 container; a number is a PBKDF2
 * iteration count and writes the version 2 container that older versions of this tool read.
 */
export async function encryptBlob(data: Blob, name: string, type: string, passphrase: string, kdf: Kdf | number = DEFAULT_KDF, onProgress?: Progress, signal?: AbortSignal, chunkSize = CHUNK_SIZE): Promise<Blob> {
  if (!passphrase) throw new Error('Enter a passphrase.');
  const k: Kdf = typeof kdf === 'number' ? { kind: 'pbkdf2', iterations: kdf } : kdf;
  checkKdf(k);
  const meta = metaBytes(name, type);
  if (chunkSize <= meta.length) throw new Error('The chunk size is too small for this file name.');
  const v3 = k.kind === 'argon2id';
  const header = new Uint8Array(v3 ? HEADER3 : HEADER);
  const hv = new DataView(header.buffer);
  let salt: Uint8Array, prefix: Uint8Array;
  if (k.kind === 'argon2id') {
    header.set(MAGIC3, 0);
    header[8] = 2; header[9] = k.lanes;
    hv.setUint32(12, k.time); hv.setUint32(16, k.memoryKiB);
    salt = header.subarray(20, 36); hv.setUint32(36, chunkSize); prefix = header.subarray(40, 47);
  } else {
    header.set(MAGIC2, 0);
    hv.setUint32(8, k.iterations);
    salt = header.subarray(12, 28); hv.setUint32(28, chunkSize); prefix = header.subarray(32, 39);
  }
  crypto.getRandomValues(salt as Uint8Array<ArrayBuffer>); crypto.getRandomValues(prefix as Uint8Array<ArrayBuffer>);
  const key = await deriveAesKey(passphrase, salt, k);
  const total = meta.length + data.size;
  const parts: BlobPart[] = [header as BlobPart];
  for (let pos = 0, counter = 0; pos < total; pos += chunkSize, counter++) {
    stop(signal);
    if (counter > 0xfffffffe) throw new Error('This file is too large for the chunk size.');
    const end = Math.min(total, pos + chunkSize);
    let plain: Uint8Array;
    if (pos === 0) {
      plain = new Uint8Array(end);
      plain.set(meta, 0);
      plain.set(await bytesOf(data.slice(0, end - meta.length)), meta.length);
    } else plain = await bytesOf(data.slice(pos - meta.length, end - meta.length));
    const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: chunkNonce(prefix, counter, end === total) as BufferSource, additionalData: header as BufferSource }, key, plain as BufferSource);
    parts.push(sealed);
    onProgress?.(Math.max(0, end - meta.length), data.size);
  }
  return new Blob(parts, { type: 'application/octet-stream' });
}

const startsWith = (b: Uint8Array, magic: number[]) => magic.every((v, i) => b[i] === v);
export const isEncrypted = (b: Uint8Array) => b.length >= HEADER + TAG && (startsWith(b, MAGIC1) || startsWith(b, MAGIC2) || startsWith(b, MAGIC3));
/** Container version of a file from its first bytes: 1, 2, 3, or 0 when it is not one of ours. */
export const containerVersion = (b: Uint8Array): 0 | 1 | 2 | 3 => (b.length < 8 ? 0 : startsWith(b, MAGIC3) ? 3 : startsWith(b, MAGIC2) ? 2 : startsWith(b, MAGIC1) ? 1 : 0);

export interface Decrypted { blob: Blob; name: string; type: string; /** PBKDF2 rounds; 0 for an Argon2id file. */ iterations: number; kdf: Kdf; version: 1 | 2 | 3 }

/** Decrypts a container of any version, a chunk at a time for versions 2 and 3. The key derivation and its parameters are read from the header. */
export async function decryptBlob(file: Blob, passphrase: string, onProgress?: Progress, signal?: AbortSignal): Promise<Decrypted> {
  const first = file.size >= HEADER + TAG ? await bytesOf(file.slice(0, HEADER3)) : new Uint8Array(0);
  const version = containerVersion(first);
  if (!version) throw new Error('This file was not encrypted with this tool. It does not start with the expected header.');
  if (!passphrase) throw new Error('Enter the passphrase.');
  const size = version === 3 ? HEADER3 : HEADER;
  if (first.length < size) throw new Error('The file header is damaged.');
  const header = first.subarray(0, size);
  const hv = new DataView(header.buffer, header.byteOffset, header.byteLength);
  let kdf: Kdf, salt: Uint8Array;
  if (version === 3) {
    if (header[8] !== 2) throw new Error(`This file uses a key derivation function (number ${header[8]}) that this version of the tool does not know. Update the app to open it.`);
    kdf = { kind: 'argon2id', lanes: header[9], time: hv.getUint32(12), memoryKiB: hv.getUint32(16) };
    salt = header.subarray(20, 36);
  } else {
    kdf = { kind: 'pbkdf2', iterations: hv.getUint32(8) };
    if (kdf.iterations < 1000) throw new Error('The file header is damaged.');
    salt = header.subarray(12, 28);
  }
  try { checkKdf(kdf); } catch (e) { throw new Error(/more than a browser/.test((e as Error).message) ? (e as Error).message : 'The file header is damaged.'); }
  const iterations = kdf.kind === 'pbkdf2' ? kdf.iterations : 0;
  const key = await deriveAesKey(passphrase, salt, kdf);

  if (version === 1) {
    let plain: Uint8Array;
    try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: header.subarray(28, 40) as BufferSource, additionalData: header as BufferSource }, key, await file.slice(HEADER).arrayBuffer())); }
    catch { throw new Error(WRONG); }
    const m = readMeta(plain);
    onProgress?.(file.size, file.size);
    return { blob: new Blob([plain.subarray(m.start) as BlobPart], { type: m.type || 'application/octet-stream' }), name: m.name, type: m.type, iterations, kdf, version };
  }

  const chunkSize = hv.getUint32(version === 3 ? 36 : 28);
  const prefix = version === 3 ? header.subarray(40, 47) : header.subarray(32, 39);
  if (chunkSize < 16 || chunkSize > 256 * 1024 * 1024) throw new Error('The file header is damaged.');
  const step = chunkSize + TAG;
  const parts: BlobPart[] = [];
  let name = '', type = '';
  for (let pos = size, counter = 0; pos < file.size; pos += step, counter++) {
    stop(signal);
    const end = Math.min(file.size, pos + step);
    let plain: Uint8Array;
    try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: chunkNonce(prefix, counter, end === file.size) as BufferSource, additionalData: header as BufferSource }, key, await file.slice(pos, end).arrayBuffer())); }
    catch { throw new Error(counter === 0 ? WRONG : 'The file is damaged or incomplete: part of it failed the integrity check.'); }
    if (counter === 0) { const m = readMeta(plain); name = m.name; type = m.type; parts.push(plain.subarray(m.start) as BlobPart); }
    else parts.push(plain as BlobPart);
    onProgress?.(end, file.size);
  }
  return { blob: new Blob(parts, { type: type || 'application/octet-stream' }), name, type, iterations, kdf, version };
}

export async function encryptBytes(data: Uint8Array, name: string, type: string, passphrase: string, kdf: Kdf | number = DEFAULT_KDF, chunkSize = CHUNK_SIZE): Promise<Uint8Array> {
  return bytesOf(await encryptBlob(new Blob([data as BlobPart]), name, type, passphrase, kdf, undefined, undefined, chunkSize));
}
export async function decryptBytes(bytes: Uint8Array, passphrase: string): Promise<{ data: Uint8Array; name: string; type: string; iterations: number; kdf: Kdf; version: 1 | 2 | 3 }> {
  const r = await decryptBlob(new Blob([bytes as BlobPart]), passphrase);
  return { data: await bytesOf(r.blob), name: r.name, type: r.type, iterations: r.iterations, kdf: r.kdf, version: r.version };
}

/** Writes the older single-shot version 1 container. Kept so that reading old files stays tested. */
export async function encryptBytesV1(data: Uint8Array, name: string, type: string, passphrase: string, iterations = DEFAULT_ITERATIONS): Promise<Uint8Array> {
  const meta = metaBytes(name, type);
  const plain = new Uint8Array(meta.length + data.length);
  plain.set(meta, 0); plain.set(data, meta.length);
  const header = new Uint8Array(HEADER);
  header.set(MAGIC1, 0);
  new DataView(header.buffer).setUint32(8, iterations);
  crypto.getRandomValues(header.subarray(12, 40));
  const key = await deriveKey(passphrase, header.subarray(12, 28), iterations);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: header.subarray(28, 40) as BufferSource, additionalData: header as BufferSource }, key, plain as BufferSource));
  const out = new Uint8Array(HEADER + cipher.length);
  out.set(header, 0); out.set(cipher, HEADER);
  return out;
}

const COMMON = ('password 123456 123456789 12345678 12345 qwerty abc123 111111 123123 1234567890 1234567 letmein welcome monkey dragon football baseball iloveyou admin login master sunshine princess shadow superman ' +
  'michael jessica charlie trustno1 passw0rd password1 qwerty123 qwertyuiop 1q2w3e4r 1qaz2wsx zaq12wsx asdfgh asdfghjkl zxcvbnm starwars whatever freedom hello secret summer winter spring autumn batman ' +
  'access mustang jordan harley ranger hunter buster soccer hockey killer george andrew thomas robert daniel jennifer ashley nicole pepper ginger cookie cheese banana computer internet samsung google changeme default test guest root').split(' ');
const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890', 'abcdefghijklmnopqrstuvwxyz'];
const unleet = (s: string) => s.toLowerCase().replace(/[@4]/g, 'a').replace(/3/g, 'e').replace(/[1!|]/g, 'i').replace(/0/g, 'o').replace(/[5$]/g, 's').replace(/7/g, 't');

export interface StrengthEstimate { bits: number; level: 0 | 1 | 2 | 3 | 4; label: string; warnings: string[] }

/**
 * Estimates how many bits of guessing work a passphrase is worth to an attacker who tries likely
 * choices first: very common passwords, repeats, keyboard and alphabet runs, years and word phrases
 * are counted for what they are, and only the rest as random characters.
 */
export function estimatePassphrase(p: string): StrengthEstimate {
  const chars = [...p];
  const warnings: string[] = [];
  if (!chars.length) return { bits: 0, level: 0, label: '', warnings };
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/\d/.test(p)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(p)) pool += 33;
  const per = Math.log2(pool || 2);
  let bits: number;

  const low = p.toLowerCase(), plain = unleet(p);
  // Digits and symbols on the end are counted separately, before look-alike letters are undone.
  const rawStem = low.replace(/[\d\W_]+$/, ''), stem = unleet(rawStem), tail = low.length - rawStem.length;
  const rank = COMMON.indexOf(low) >= 0 ? COMMON.indexOf(low) : COMMON.indexOf(plain) >= 0 ? COMMON.indexOf(plain) : COMMON.indexOf(stem);
  const words = p.trim().split(/[\s\-_.,]+/).filter(Boolean);
  if (rank >= 0) {
    // A well-known password, perhaps with look-alike letters, capitals or digits on the end.
    bits = Math.log2(rank + 2) + (low !== plain ? 2 : 0) + (p !== low ? 2 : 0) + tail * 3.3;
    warnings.push('This is built on one of the most common passwords, which attackers try first.');
  } else if (words.length >= 3 && words.every((w) => /^\p{L}{2,}$/u.test(w))) {
    // A phrase of words: each is worth about one pick from a large word list, never more than its letters.
    bits = words.reduce((a, w) => a + Math.min(12.9, [...w].length * 2.2), 0) + (p !== low ? words.length : 0);
  } else {
    bits = 0;
    let patterns = false;
    for (let i = 0; i < chars.length;) {
      // A run of one repeated character.
      let j = i + 1;
      while (j < chars.length && chars[j] === chars[i]) j++;
      if (j - i >= 3) { bits += per + Math.log2(j - i); i = j; patterns = true; continue; }
      // A run along the alphabet, the digits or a keyboard row, in either direction.
      const lc = chars.map((c) => c.toLowerCase());
      let best = 0;
      for (const row of ROWS) for (const r of [row, [...row].reverse().join('')]) {
        const at = r.indexOf(lc[i]);
        if (at < 0) continue;
        let n = 1;
        while (i + n < lc.length && r[at + n] === lc[i + n]) n++;
        best = Math.max(best, n);
      }
      if (best >= 3) { bits += per + Math.log2(best) + 1; i += best; patterns = true; continue; }
      // A year.
      if (/^(19|20)\d\d/.test(p.slice(chars.slice(0, i).join('').length))) { bits += Math.log2(130); i += 4; patterns = true; continue; }
      bits += per; i++;
    }
    // The same block repeated, such as "abcabcabc".
    for (let n = 1; n <= chars.length / 2; n++) {
      if (chars.length % n === 0 && chars.slice(0, n).join('').repeat(chars.length / n) === p) { bits = Math.min(bits, n * per + Math.log2(chars.length / n)); patterns = true; break; }
    }
    if (patterns) warnings.push('Repeats, runs such as "abc" or "qwerty", and years add very little.');
  }
  if (chars.length < 12 && rank < 0) warnings.push('Short. Length helps more than unusual characters.');
  bits = Math.max(1, Math.round(bits));
  const level = bits < 35 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  return { bits, level, label: ['', 'Weak', 'Fair', 'Strong', 'Very strong'][level], warnings };
}
/** Estimated strength of a passphrase in bits. See `estimatePassphrase`. */
export const passphraseBits = (p: string): number => estimatePassphrase(p).bits;

/**
 * Guesses per second an attacker with ten high-end graphics cards manages. A number is a PBKDF2 round count
 * (one such card computes roughly nine billion PBKDF2-HMAC-SHA-256 rounds a second); see `kdfGuessRate` for Argon2id.
 */
export const guessRate = (kdf: number | Kdf) => kdfGuessRate(typeof kdf === 'number' ? { kind: 'pbkdf2', iterations: kdf } : kdf);

/** Average time to find a passphrase of the given strength at a guess rate, in plain words. */
export function timeToCrack(bits: number, perSecond: number): string {
  const seconds = Math.pow(2, Math.max(0, bits - 1)) / perSecond;
  if (seconds < 1) return 'under a second';
  const units: [number, string][] = [[31557600e9, 'billion years'], [31557600e6, 'million years'], [31557600e3, 'thousand years'], [31557600, 'years'], [86400, 'days'], [3600, 'hours'], [60, 'minutes'], [1, 'seconds']];
  if (seconds > 31557600e9 * 1e3) return 'far longer than the age of the universe';
  for (const [size, name] of units) if (seconds >= size) { const v = seconds / size; return `about ${v >= 10 ? Math.round(v).toLocaleString() : v.toFixed(1).replace(/\.0$/, '')} ${name}`; }
  return 'under a second';
}
