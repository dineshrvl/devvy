import { defineTool, Idle } from '~/core/types';
import { text } from '~/tools/_shared/files';
import { estimatePassphrase, guessRate, timeToCrack } from '~/tools/files/_crypto';
import { DEFAULT_KDF_PRESET, KDF_PRESETS, checkKdf, deriveAesKey, kdfLabel, presetKdf, type Kdf } from '~/tools/files/_kdf';

/**
 * Format of the encrypted text written today ("DVY2"): base64 of
 *   "DVY2" (4) | KDF id (1; 2 = Argon2id v1.3, 1 = PBKDF2-HMAC-SHA-256) | Argon2 lanes (1) | reserved (2)
 *   | cost 1 (uint32 BE: Argon2 passes, or PBKDF2 rounds) | cost 2 (uint32 BE: Argon2 memory in KiB, 0 for PBKDF2)
 *   | salt (16) | IV (12) | AES-256-GCM ciphertext and tag.
 * The first 32 bytes (everything before the IV) are the additional authenticated data, so the recorded
 * key derivation settings cannot be changed. Everything needed to decrypt, apart from the passphrase, travels with the message.
 * The passphrase is Unicode-normalised (NFKC) and UTF-8 encoded before the key derivation gives the 256-bit key.
 *
 * Older blocks ("DVY1", PBKDF2 only, still read): "DVY1" (4) | PBKDF2 rounds (uint32 BE) | salt (16) | IV (12) | ciphertext and tag, no additional data.
 */
export const FORMAT_ROWS: [string, string, string][] = [
  ['0', '4', 'Magic "DVY2" (44 56 59 32)'],
  ['4', '1', 'Key derivation function: 2 = Argon2id v1.3, 1 = PBKDF2-HMAC-SHA-256'],
  ['5', '1', 'Argon2 parallelism (lanes); 0 for PBKDF2'],
  ['6', '2', 'Reserved (0)'],
  ['8', '4', 'Argon2 time cost (passes), or PBKDF2 rounds; unsigned 32-bit, big endian'],
  ['12', '4', 'Argon2 memory cost in KiB; 0 for PBKDF2'],
  ['16', '16', 'Salt, random'],
  ['32', '12', 'AES-GCM nonce (IV), random'],
  ['44', 'n + 16', 'AES-256-GCM ciphertext followed by the 128-bit tag'],
];
/** The older PBKDF2-only block, which Decrypt still reads. */
export const FORMAT_ROWS_V1: [string, string, string][] = [
  ['0', '4', 'Magic "DVY1" (44 56 59 31)'],
  ['4', '4', 'PBKDF2 rounds, unsigned 32-bit, big endian'],
  ['8', '16', 'Salt, random'],
  ['24', '12', 'AES-GCM nonce (IV), random'],
  ['36', 'n + 16', 'AES-256-GCM ciphertext followed by the 128-bit tag'],
];
export const FORMAT_NOTE = 'The block is standard base64 of the bytes below. Key = Argon2id (version 1.3, RFC 9106) or PBKDF2-HMAC-SHA-256 over the passphrase as NFKC UTF-8 with the salt and costs from the header, giving 32 bytes. Bytes 0 to 31 are the additional authenticated data of AES-256-GCM. Any tool with Argon2id and AES-GCM (Python argon2-cffi and cryptography, libsodium, Go x/crypto) can decrypt it.';
const MAGIC = [0x44, 0x56, 0x59, 0x31];
const MAGIC2 = [0x44, 0x56, 0x59, 0x32];
const HEADER = 4 + 4 + 16 + 12;
const HEADER2 = 44, AAD2 = 32;
// OWASP Password Storage Cheat Sheet (2023 onwards): at least 600,000 rounds for PBKDF2-HMAC-SHA-256.
export const DEFAULT_ITERATIONS = 600_000;

const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('This device does not offer the Web Crypto API, so text cannot be encrypted here.');
  return s;
};

export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  let bin: string;
  try { bin = atob(clean); } catch { throw new Error('This is not text made by Encrypt Text. It should be one block of base64 letters and digits.'); }
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Encrypt with the given key derivation (Argon2id with OWASP parameters by default) as a "DVY2" block. A number is a PBKDF2 round count and writes the older "DVY1" block. */
export async function encryptText(plain: string, passphrase: string, kdf: Kdf | number = presetKdf(DEFAULT_KDF_PRESET)): Promise<string> {
  // A bare round count asks for the older PBKDF2 block, which earlier versions of this tool read.
  if (typeof kdf === 'number') return encryptTextV1(plain, passphrase, kdf);
  const k: Kdf = kdf;
  checkKdf(k);
  const head = new Uint8Array(HEADER2);
  head.set(MAGIC2, 0);
  const v = new DataView(head.buffer);
  if (k.kind === 'argon2id') { head[4] = 2; head[5] = k.lanes; v.setUint32(8, k.time); v.setUint32(12, k.memoryKiB); }
  else { head[4] = 1; v.setUint32(8, k.iterations); }
  crypto.getRandomValues(head.subarray(16, 44) as Uint8Array<ArrayBuffer>);
  const key = await deriveAesKey(passphrase, head.subarray(16, 32), k);
  const cipher = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: head.subarray(32, 44) as BufferSource, additionalData: head.subarray(0, AAD2) as BufferSource }, key, new TextEncoder().encode(plain) as BufferSource));
  const out = new Uint8Array(HEADER2 + cipher.length);
  out.set(head, 0); out.set(cipher, HEADER2);
  return toBase64(out);
}

/** The key derivation recorded in a block, without decrypting it. */
export function blockKdf(encoded: string): Kdf {
  const bytes = fromBase64(encoded.trim());
  const is = (m: number[]) => m.every((b, i) => bytes[i] === b);
  const dv = new DataView(bytes.buffer, bytes.byteOffset);
  if (is(MAGIC2) && bytes.length >= HEADER2 + 16) {
    if (bytes[4] === 2) return { kind: 'argon2id', lanes: bytes[5], time: dv.getUint32(8), memoryKiB: dv.getUint32(12) };
    if (bytes[4] === 1) return { kind: 'pbkdf2', iterations: dv.getUint32(8) };
    throw new Error(`This block uses a key derivation function (number ${bytes[4]}) that this version does not know. Update the app to read it.`);
  }
  if (is(MAGIC) && bytes.length >= HEADER + 16) return { kind: 'pbkdf2', iterations: dv.getUint32(4) };
  throw new Error('This is not text made by Encrypt Text. Paste the whole encrypted block, starting with "RFZZMg" or "RFZZMQ".');
}

export async function decryptText(encoded: string, passphrase: string): Promise<string> {
  const bytes = fromBase64(encoded.trim());
  const kdf = blockKdf(encoded);
  try { checkKdf(kdf); } catch (e) { throw new Error(/more than a browser/.test((e as Error).message) ? (e as Error).message : 'The encrypted text is damaged: its settings cannot be read.'); }
  const v2 = bytes[3] === 0x32;
  const key = await deriveAesKey(passphrase, v2 ? bytes.slice(16, 32) : bytes.slice(8, 24), kdf);
  try {
    const plain = v2
      ? await subtle().decrypt({ name: 'AES-GCM', iv: bytes.slice(32, HEADER2) as BufferSource, additionalData: bytes.slice(0, AAD2) as BufferSource }, key, bytes.slice(HEADER2) as BufferSource)
      : await subtle().decrypt({ name: 'AES-GCM', iv: bytes.slice(24, HEADER) as BufferSource }, key, bytes.slice(HEADER) as BufferSource);
    return new TextDecoder('utf-8', { fatal: true }).decode(plain);
  } catch {
    throw new Error('Could not decrypt. The passphrase is wrong, or the encrypted text was changed or cut short.');
  }
}

/** Writes the older "DVY1" PBKDF2 block. Kept so that reading old blocks stays tested. */
export async function encryptTextV1(plain: string, passphrase: string, iterations = DEFAULT_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, { kind: 'pbkdf2', iterations });
  const cipher = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, new TextEncoder().encode(plain) as BufferSource));
  const out = new Uint8Array(HEADER + cipher.length);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint32(4, iterations);
  out.set(salt, 8); out.set(iv, 24); out.set(cipher, HEADER);
  return toBase64(out);
}

export function passphraseStrength(p: string): string {
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  const words = p.trim().split(/\s+/).length;
  if (p.length >= 20 || (words >= 4 && p.length >= 16)) return 'Strong';
  if (p.length >= 12 && kinds >= 3) return 'Good';
  if (p.length >= 8) return 'Weak: use a longer passphrase, for example four random words';
  return 'Very weak: easy to guess';
}

const pass = { id: 'pass', label: 'Passphrase', kind: 'text' as const, placeholder: 'Type a passphrase', help: 'Not stored with the result. Without it the text cannot be recovered.' };

export default defineTool({
  id: 'text-encryption', name: 'Encrypt Text', category: 'text', icon: 'LockKeyhole',
  description: 'Lock text with a passphrase using AES-256-GCM, and unlock it again. Nothing leaves this device.',
  keywords: ['aes', 'cipher', 'password', 'secret message'],
  modes: [
    { id: 'encrypt-text', name: 'Encrypt', inputs: [{ id: 'src', kind: 'code', label: 'Text to protect', sample: 'Meet at the old pier at 9.\nBring the blue folder.' }],
      description: 'AES-256-GCM with a key made from your passphrase by Argon2id (19 MiB, 2 passes: the OWASP recommendation) or, if you choose, PBKDF2-HMAC-SHA-256. The block differs on every run; its byte layout is documented in the Format tab so other tools can decrypt it.',
      help: {
        summary: 'Turns text into a scrambled block that can only be read again with the passphrase you choose. Use it to send a private note over email or chat, or to keep one in a place others can see.',
        steps: [
          'Type or paste the text to protect.',
          'Enter a passphrase. Several unrelated words are stronger and easier to remember than one short password.',
          'Copy the encrypted block and send or store it.',
          'Give the passphrase to the reader by a different route, for example in person or by phone. They paste the block into Decrypt.',
        ],
        notes: [
          'There is no recovery. If the passphrase is lost, the text cannot be read by anyone.',
          'The protection is only as strong as the passphrase. The Details tab estimates how long guessing it would take.',
          'The block changes every time the tool runs, even for the same text and passphrase. Every version decrypts correctly.',
          'The block is about a third longer than the text plus 60 bytes of overhead. It reveals the length of the text but nothing else about it.',
          'The method is AES-256-GCM, a standard cipher that also detects any change to the block. The Format tab documents the layout so other software can decrypt it.',
          'Key derivation is how the passphrase becomes the key. The default is Argon2id with the parameters OWASP recommends (19 MiB of memory, 2 passes, 1 lane). It makes every guess need that much memory, which takes away most of the advantage of graphics cards. PBKDF2-HMAC-SHA-256 at 600,000 rounds is offered for readers who only have PBKDF2.',
          'The block records which key derivation was used and its parameters: after the 4-byte mark "DVY2" come 1 byte for the function (2 = Argon2id, 1 = PBKDF2), 1 byte lanes, 2 reserved bytes, 4 bytes passes or rounds, 4 bytes memory in KiB, the 16-byte salt, the 12-byte nonce, then the ciphertext and tag. Those first 32 bytes are authenticated, so the settings cannot be weakened in transit. Decrypt reads them; there is nothing to choose.',
          'Blocks made before this format ("DVY1", starting "RFZZMQ", PBKDF2 only) still decrypt.',
        ] },
      options: [pass,
        { id: 'kdf', label: 'Key derivation', kind: 'select', default: DEFAULT_KDF_PRESET, choices: KDF_PRESETS.map(({ value, label }) => ({ value, label })),
          help: 'How the passphrase becomes the key. More memory and passes make each guess slower for an attacker and decryption a little slower for the reader. The choice is stored in the block.' },
        { id: 'wrap', label: 'Wrap lines at 64 characters', kind: 'toggle', help: 'Breaks the block into short lines so it fits in an email or a printed page. Decrypt ignores the line breaks.' }],
      run: async (ctx) => {
        const s = text(ctx);
        if (!ctx.opt.pass) throw new Idle('Enter a passphrase');
        const kdf = presetKdf(ctx.opt.kdf);
        let out = await encryptText(s, String(ctx.opt.pass), kdf.kind === 'pbkdf2' ? kdf.iterations : kdf);
        if (ctx.opt.wrap) out = out.replace(/(.{64})/g, '$1\n').trim();
        const est = estimatePassphrase(String(ctx.opt.pass));
        return { kind: 'multi', parts: [
          { title: 'Encrypted text', output: { kind: 'code', value: out, filename: 'encrypted.txt' } },
          { title: 'Details', output: { kind: 'kv', rows: [
            { label: 'Passphrase strength', value: `${est.label} (about ${Math.round(est.bits)} bits)`, hint: est.warnings[0] ?? passphraseStrength(String(ctx.opt.pass)) },
            { label: 'Time to guess it', value: timeToCrack(est.bits, guessRate(kdf)), hint: `An attacker with ten fast graphics cards against ${kdf.kind === 'argon2id' ? 'Argon2id at these settings' : `${kdf.iterations.toLocaleString('en-US')} PBKDF2 rounds per guess`}. An estimate, not a guarantee.` },
            { label: 'Cipher', value: 'AES-256-GCM', hint: 'Authenticated: any change to the block is detected on decryption' },
            { label: 'Key from passphrase', value: `${kdfLabel(kdf)}, 16-byte random salt`, hint: 'Recorded in the block, so Decrypt needs only the passphrase' },
            { label: 'Layout', value: kdf.kind === 'argon2id' ? 'base64( "DVY2" | KDF id | lanes | 0 0 | passes | memory KiB | 16-byte salt | 12-byte IV | ciphertext + tag )' : 'base64( "DVY1" | rounds | 16-byte salt | 12-byte IV | ciphertext + tag )' }] } },
          { title: 'Format', output: { kind: 'multi', parts: [
            { title: 'Byte layout (DVY2)', output: { kind: 'table', columns: ['Offset', 'Bytes', 'Content'], rows: FORMAT_ROWS, filename: 'encrypt-text-format.csv' } },
            { title: 'Older layout (DVY1, PBKDF2)', output: { kind: 'table', columns: ['Offset', 'Bytes', 'Content'], rows: FORMAT_ROWS_V1, filename: 'encrypt-text-format-v1.csv' } },
            { title: 'How to decrypt elsewhere', output: { kind: 'code', value: `${FORMAT_NOTE}\n\nPython (pip install argon2-cffi cryptography):\n\nimport base64, unicodedata\nfrom argon2.low_level import hash_secret_raw, Type\nfrom cryptography.hazmat.primitives import hashes\nfrom cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\n\nraw = base64.b64decode(block)\npw = unicodedata.normalize("NFKC", passphrase).encode()\nif raw[:4] == b"DVY2":\n    kdf, lanes = raw[4], raw[5]\n    cost1, cost2 = int.from_bytes(raw[8:12], "big"), int.from_bytes(raw[12:16], "big")\n    salt, iv = raw[16:32], raw[32:44]\n    if kdf == 2:\n        key = hash_secret_raw(pw, salt, time_cost=cost1, memory_cost=cost2, parallelism=lanes, hash_len=32, type=Type.ID)\n    else:\n        key = PBKDF2HMAC(hashes.SHA256(), 32, salt, cost1).derive(pw)\n    print(AESGCM(key).decrypt(iv, raw[44:], raw[:32]).decode())\nelse:  # the older "DVY1" block\n    assert raw[:4] == b"DVY1"\n    rounds = int.from_bytes(raw[4:8], "big")\n    key = PBKDF2HMAC(hashes.SHA256(), 32, raw[8:24], rounds).derive(pw)\n    print(AESGCM(key).decrypt(raw[24:36], raw[36:], None).decode())\n`, filename: 'format.txt' } }] } },
        ] };
      } },
    { id: 'decrypt-text', name: 'Decrypt',
      help: {
        summary: 'Turns a block made by Encrypt back into the original text. You need the exact passphrase that was used to encrypt it.',
        steps: [
          'Paste the whole encrypted block. It starts with "RFZZMg" (or "RFZZMQ" for blocks made by older versions).',
          'Enter the passphrase. Capital letters and spaces matter.',
        ],
        notes: [
          'Only blocks made by this tool are read. Text encrypted by other programs is not supported.',
          'A wrong passphrase and a damaged or shortened block give the same error. The tool cannot tell which it is.',
          'Spaces and line breaks added to the block by an email program do not matter. Missing or changed characters do.',
          'There is no limit on attempts and no way to recover a forgotten passphrase.',
          'The key derivation (Argon2id or PBKDF2) and its settings are read from the block. A block made with a large Argon2id memory setting needs that much free memory here; a phone may not manage 256 MiB.',
        ] },
      description: 'Reads blocks made by Encrypt: "DVY2" (Argon2id or PBKDF2, parameters read from the block) and the older "DVY1" (PBKDF2, any round count). A wrong passphrase and a changed block both fail the AES-GCM check.', inputs: [{ id: 'src', kind: 'code', label: 'Encrypted text', placeholder: 'Paste the encrypted block here' }],
      options: [pass],
      run: async (ctx) => {
        const s = text(ctx);
        if (!ctx.opt.pass) throw new Idle('Enter the passphrase');
        return { kind: 'code', value: await decryptText(s, String(ctx.opt.pass)), filename: 'decrypted.txt' };
      } },
  ],
});
