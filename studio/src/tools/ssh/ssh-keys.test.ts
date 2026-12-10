/**
 * SSH keys: every format read, fingerprints, conversions that read back to the same key, and
 * passphrase-protected keys. The fixtures were made with Python's `cryptography` and an independent
 * PuTTY .ppk writer (fingerprints worked out there too), so these check against another implementation.
 */
import { describe, expect, it } from 'vitest';
import fx from './ssh-keys.fixtures.json';
import { convertKey, describeKey, keyStrength, OUT_FORMATS, randomart, readKey, sniffKey, type OutFormat } from './_keys';
import { b64encode } from './_wire';

const PASS = fx.passphrase;
const NAMES = ['ed25519', 'rsa', 'ecdsa'] as const;

describe('reading keys', () => {
  for (const name of NAMES) {
    const f = fx[name] as Record<string, string>;
    it(`${name}: reads every format to the same public key`, async () => {
      const want = f.sha256;
      const plain = ['pub', 'spki', 'openssh', 'pkcs8', 'ppk2', 'ppk3', ...(f.traditional ? ['traditional'] : [])];
      for (const k of plain) {
        const key = await readKey(f[k]);
        const d = await describeKey(key);
        expect(d.sha256, k).toBe(want);
        expect(d.md5, k).toBe(f.md5);
      }
      const locked = ['openssh_enc', 'pkcs8_enc', 'ppk2_enc', 'ppk3_enc', ...(f.traditional_enc ? ['traditional_enc'] : [])];
      for (const k of locked) {
        const key = await readKey(f[k]);
        expect(key.locked, k).toBeTruthy();
        const open = await readKey(f[k], PASS);
        expect(open.priv, k).toBeTruthy();
        expect((await describeKey(open)).sha256, k).toBe(want);
        await expect(readKey(f[k], 'wrong'), k).rejects.toThrow(/passphrase|MAC|decrypt|Invalid|wrong/i);
      }
    }, 30_000);
  }

  it('describes type, size, comment and strength', async () => {
    const rsa = await describeKey(await readKey(fx.rsa.pub));
    expect(rsa).toMatchObject({ label: 'RSA', bits: 2048, comment: 'me@example', isPrivate: false });
    expect(rsa.strength?.level).toBe('weak');
    const ec = await describeKey(await readKey(fx.ecdsa.ppk3));
    expect(ec).toMatchObject({ label: 'ECDSA', bits: 256, curve: 'nistp256', comment: 'me@example', isPrivate: true });
    expect(keyStrength('ssh-dss', 1024).level).toBe('broken');
    expect(keyStrength('ssh-ed25519', 256).level).toBe('good');
  });

  it('draws randomart in the OpenSSH frame', async () => {
    const d = await describeKey(await readKey(fx.ed25519.pub));
    const lines = d.art!.split('\n');
    expect(lines).toHaveLength(11);
    expect(lines[0]).toBe('+--[ED25519 256]--+');
    expect(lines[10]).toBe('+----[SHA256]-----+');
    expect(d.art).toContain('S');
    expect(d.art).toContain('E');
    // The same input always gives the same picture.
    expect(randomart(new Uint8Array(32), 'ssh-rsa', 4096)).toBe(randomart(new Uint8Array(32), 'ssh-rsa', 4096));
  });

  it('sniffs formats and refuses what is not a key', async () => {
    expect(sniffKey(fx.rsa.ppk2).format).toBe('ppk');
    expect(sniffKey(fx.rsa.openssh)).toEqual({ format: 'openssh-private', private: true });
    expect(sniffKey('hello').format).toBeNull();
    await expect(readKey('hello')).rejects.toThrow(/not a key/);
  });
});

describe('converting keys', () => {
  for (const name of NAMES) {
    it(`${name}: every output format reads back to the same key`, async () => {
      const key = await readKey(fx[name].openssh);
      key.comment = 'me@example';
      const want = (await describeKey(key)).sha256;
      for (const o of OUT_FORMATS) {
        if (o.value === 'pem-rsa-public' && name !== 'rsa') { await expect(convertKey(key, o.value)).rejects.toThrow(/RSA only/); continue; }
        const text = await convertKey(key, o.value as OutFormat);
        const back = await readKey(text);
        expect((await describeKey(back)).sha256, o.value).toBe(want);
        if (o.private) expect(back.priv, o.value).toBeTruthy();
      }
    }, 30_000);
  }

  it('writes the private fields unchanged (OpenSSH -> .ppk -> OpenSSH)', async () => {
    const key = await readKey(fx.rsa.openssh);
    const viaPpk = await readKey(await convertKey(key, 'ppk3'));
    const viaPem = await readKey(await convertKey(key, 'pem-private'));
    for (const k of [viaPpk, viaPem]) {
      expect(k.priv?.kind).toBe('rsa');
      if (k.priv?.kind === 'rsa' && key.priv?.kind === 'rsa') {
        expect(b64encode(k.priv.d)).toBe(b64encode(key.priv.d));
        expect(b64encode(k.priv.iqmp)).toBe(b64encode(key.priv.iqmp));
      }
    }
  });

  it('matches the RFC 4716 layout', async () => {
    const t = await convertKey(await readKey(fx.ed25519.pub), 'rfc4716');
    expect(t).toMatch(/^---- BEGIN SSH2 PUBLIC KEY ----\nComment: "me@example"\nAAAA/);
    expect(t.trim().endsWith('---- END SSH2 PUBLIC KEY ----')).toBe(true);
  });

  it('asks for the passphrase before converting a locked key', async () => {
    await expect(convertKey(await readKey(fx.ed25519.openssh_enc), 'ppk3')).rejects.toThrow(/passphrase/);
  });
});
