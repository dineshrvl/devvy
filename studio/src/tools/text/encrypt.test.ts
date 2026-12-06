import { describe, expect, it } from 'vitest';
import { decryptText, encryptText, fromBase64, passphraseStrength, toBase64 } from './encrypt';

describe('encrypt text', () => {
  it('round-trips text, including non-Latin characters', async () => {
    const secret = 'Meet at 9 — 日本語 🔐\nline two';
    const enc = await encryptText(secret, 'correct horse', 1000);
    expect(enc.startsWith('RFZZMQ')).toBe(true);
    expect(enc).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(await decryptText(enc, 'correct horse')).toBe(secret);
    expect(await decryptText(`  ${enc.replace(/(.{20})/g, '$1\n')}  `, 'correct horse')).toBe(secret);
  });
  it('gives a different block each time', async () => {
    expect(await encryptText('x', 'p', 1000)).not.toBe(await encryptText('x', 'p', 1000));
  });
  it('stores the settings in the block', async () => {
    const bytes = fromBase64(await encryptText('x', 'p', 4321));
    expect(new DataView(bytes.buffer).getUint32(4)).toBe(4321);
    expect(bytes.length).toBe(36 + 1 + 16);
  });
  it('explains failures in plain words', async () => {
    const enc = await encryptText('secret', 'right', 1000);
    await expect(decryptText(enc, 'wrong')).rejects.toThrow(/passphrase is wrong/);
    const bytes = fromBase64(enc); bytes[bytes.length - 1] ^= 1;
    await expect(decryptText(toBase64(bytes), 'right')).rejects.toThrow(/changed or cut short/);
    await expect(decryptText('aGVsbG8gd29ybGQ=', 'x')).rejects.toThrow(/not text made by Encrypt Text/);
    await expect(decryptText('***', 'x')).rejects.toThrow(/not text made by Encrypt Text/);
  });
  it('rates passphrases', () => {
    expect(passphraseStrength('abc')).toMatch(/Very weak/);
    expect(passphraseStrength('correct horse battery staple')).toBe('Strong');
  });
});
