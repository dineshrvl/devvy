/**
 * Turning a passphrase into a 256-bit key. Two key derivation functions (KDFs):
 *  - Argon2id (RFC 9106), the default for new files and text. It needs a set amount of memory for every guess,
 *    which takes away most of the advantage of graphics cards and custom chips. Computed with hash-wasm
 *    (WebAssembly embedded in the app bundle; nothing is downloaded).
 *  - PBKDF2-HMAC-SHA-256, the older choice, kept so that everything encrypted before still opens and for
 *    exchange with tools that have no Argon2.
 * The passphrase is Unicode-normalised (NFKC) and UTF-8 encoded for both.
 */
export type Kdf =
  | { kind: 'argon2id'; /** passes over the memory */ time: number; /** memory in KiB */ memoryKiB: number; /** parallelism (lanes) */ lanes: number }
  | { kind: 'pbkdf2'; iterations: number };

/** OWASP Password Storage Cheat Sheet: Argon2id with 19 MiB of memory, 2 passes, 1 lane is the recommended minimum. */
export const ARGON2_OWASP: Kdf = { kind: 'argon2id', time: 2, memoryKiB: 19456, lanes: 1 };
export const KDF_PRESETS: { value: string; label: string; kdf: Kdf }[] = [
  { value: 'argon2id-19', label: 'Argon2id, 19 MiB, 2 passes (OWASP recommendation)', kdf: ARGON2_OWASP },
  { value: 'argon2id-64', label: 'Argon2id, 64 MiB, 3 passes (stronger, slower)', kdf: { kind: 'argon2id', time: 3, memoryKiB: 65536, lanes: 1 } },
  { value: 'argon2id-256', label: 'Argon2id, 256 MiB, 3 passes (strongest; needs a device with spare memory)', kdf: { kind: 'argon2id', time: 3, memoryKiB: 262144, lanes: 1 } },
  { value: 'pbkdf2-600k', label: 'PBKDF2-SHA-256, 600,000 rounds (for older versions and other tools)', kdf: { kind: 'pbkdf2', iterations: 600_000 } },
];
export const DEFAULT_KDF_PRESET = 'argon2id-19';
export const presetKdf = (value: unknown): Kdf => (KDF_PRESETS.find((p) => p.value === value) ?? KDF_PRESETS[0]).kdf;

export function kdfLabel(k: Kdf): string {
  return k.kind === 'argon2id'
    ? `Argon2id, ${(k.memoryKiB / 1024).toLocaleString('en-US', { maximumFractionDigits: 1 })} MiB of memory, ${k.time} ${k.time === 1 ? 'pass' : 'passes'}, ${k.lanes} ${k.lanes === 1 ? 'lane' : 'lanes'}`
    : `PBKDF2-HMAC-SHA-256, ${k.iterations.toLocaleString('en-US')} rounds`;
}

/** Refuses parameters that are damaged or that no browser tab could compute. */
export function checkKdf(k: Kdf): void {
  if (k.kind === 'pbkdf2') { if (!(k.iterations >= 1 && k.iterations <= 20_000_000)) throw new Error('The key settings in the header are damaged.'); return; }
  if (!(k.time >= 1 && k.time <= 64 && k.lanes >= 1 && k.lanes <= 16 && k.memoryKiB >= 8 * k.lanes)) throw new Error('The key settings in the header are damaged.');
  if (k.memoryKiB > 2 * 1024 * 1024) throw new Error(`This was encrypted with Argon2id using ${(k.memoryKiB / 1048576).toFixed(1)} GiB of memory per attempt, which is more than a browser can give. Decrypt it with the tool that made it.`);
}

export async function deriveKeyBytes(passphrase: string, salt: Uint8Array, k: Kdf): Promise<Uint8Array> {
  checkKdf(k);
  const password = new TextEncoder().encode(passphrase.normalize('NFKC'));
  if (k.kind === 'argon2id') {
    const { argon2id } = await import('hash-wasm');
    try {
      return await argon2id({ password, salt, parallelism: k.lanes, iterations: k.time, memorySize: k.memoryKiB, hashLength: 32, outputType: 'binary' });
    } catch (e) {
      if (/memory|allocat|grow/i.test(String((e as Error)?.message))) throw new Error(`This device could not set aside the ${(k.memoryKiB / 1024).toFixed(0)} MiB of memory that the key derivation needs. Close other tabs and try again, or use a lower setting.`);
      throw e;
    }
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('This device does not offer the Web Crypto API, so nothing can be encrypted here.');
  const material = await subtle.importKey('raw', password as BufferSource, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: k.iterations }, material, 256));
}

export async function deriveAesKey(passphrase: string, salt: Uint8Array, k: Kdf): Promise<CryptoKey> {
  const raw = await deriveKeyBytes(passphrase, salt, k);
  try { return await crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
  finally { raw.fill(0); }
}

/**
 * Guesses per second for an attacker with ten high-end graphics cards. PBKDF2: one such card computes roughly
 * nine billion HMAC-SHA-256 rounds a second. Argon2id: the card is limited by memory traffic, about 250 million
 * KiB-passes a second (in line with published hashcat figures of one to two thousand guesses a second at
 * 64 MiB and 3 passes). Orders of magnitude, not measurements.
 */
export function kdfGuessRate(k: Kdf): number {
  return k.kind === 'argon2id' ? (2.5e8 * 10) / Math.max(1, k.memoryKiB * k.time) : (9e9 * 10) / Math.max(1, k.iterations);
}
