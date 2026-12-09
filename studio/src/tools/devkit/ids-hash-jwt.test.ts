import { describe, expect, it } from 'vitest';
import { ALGOS } from './hash';
import { digest, digestFile, keyBytes } from './_hashRun';
import { inspectId, makeUuids, ulid, ulidFactory } from './generators';
import { decodeJwt, jwtWarnings, signJwt, verifyJwt } from './jwt';

const enc = (s: string) => new TextEncoder().encode(s);

describe('hash algorithms', () => {
  it('matches published test vectors', async () => {
    expect(await digest('SHA-224', enc('abc'))).toBe('23097d223405d8228642a477bda255b32aadbce4bda0b3f7e36c9da7');
    expect(await digest('SHA3-256', enc('abc'))).toBe('3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532');
    expect(await digest('SHA3-512', enc('abc'))).toMatch(/^b751850b1a57168a5693cd924b6b096e08f621827444f70d884f5d0240d2712e/);
    expect(await digest('BLAKE2b-512', enc('abc'))).toMatch(/^ba80a53f981c4d0d6a2797b69f12f6e94c212f14685ac4b74b12bb6fdbffa2d1/);
    expect(await digest('BLAKE3', enc(''))).toBe('af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262');
    expect(await digest('RIPEMD-160', enc('abc'))).toBe('8eb208f7e05d987a9b044a8e98c6b087f15a0bfc');
    expect(await digest('xxHash64', enc(''))).toBe('ef46db3751d8e999');
    expect(await digest('CRC32C', enc('123456789'))).toBe('e3069283');
  });
  it('reads HMAC keys as text, hex or Base64', async () => {
    expect(Array.from(keyBytes('4a 65:66-65', 'hex'))).toEqual([0x4a, 0x65, 0x66, 0x65]);
    expect(Array.from(keyBytes('SmVmZQ==', 'base64'))).toEqual([0x4a, 0x65, 0x66, 0x65]);
    expect(() => keyBytes('xyz', 'hex')).toThrow(/hex/);
    expect(await digest('SHA-256', enc('what do ya want for nothing?'), 'hex', keyBytes('4a656665', 'hex'))).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    await expect(digest('BLAKE3', enc('a'), 'hex', enc('k'))).rejects.toThrow(/BLAKE3/);
  });
  it('hashes a file with every algorithm in one pass', async () => {
    const d = await digestFile(new Blob([enc('abc')]), ALGOS);
    expect(Object.keys(d)).toEqual([...ALGOS]);
    expect(d['SHA-256']).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('ULID and UUID inspection', () => {
  it('encodes a ULID from time and random bytes', () => {
    expect(ulid(0, new Uint8Array(10))).toBe('00000000000000000000000000');
    expect(ulid(0xffffffffffff, new Uint8Array(10).fill(255))).toBe('7ZZZZZZZZZZZZZZZZZZZZZZZZZ');
    expect(ulid(1469918176385, new Uint8Array(10)).slice(0, 10)).toBe('01ARYZ6S41');
    expect(() => ulid(-1, new Uint8Array(10))).toThrow();
  });
  it('stays ordered within one millisecond', () => {
    const make = ulidFactory(() => 1700000000000, () => new Uint8Array(10).fill(255).fill(0, 0, 1));
    const a = make(), b = make(), c = make();
    expect(a < b && b < c).toBe(true);
    expect(a.slice(0, 10)).toBe(b.slice(0, 10));
  });
  it('generates ULIDs and the max UUID', async () => {
    const list = await makeUuids({ version: 'ulid', count: 50 });
    expect(list.every((x) => /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(x))).toBe(true);
    expect([...list].sort()).toEqual(list);
    expect(await makeUuids({ version: 'max', count: 1 })).toEqual(['ffffffff-ffff-ffff-ffff-ffffffffffff']);
  });
  const get = (rows: { label: string; value: string }[], l: string) => rows.find((r) => r.label === l)?.value;
  it('decodes versions, times and nodes', () => {
    const v1 = inspectId('c232ab00-9414-11ec-b3c8-9f6bdeced846');
    expect(get(v1, 'Version')).toBe('1 (time and node)'); expect(get(v1, 'Time')).toBe('2022-02-22T19:22:22.000Z'); expect(get(v1, 'Node')).toBe('9f:6b:de:ce:d8:46');
    const v6 = inspectId('1EC9414C-232A-6B00-B3C8-9F6BDECED846');
    expect(get(v6, 'Time')).toBe('2022-02-22T19:22:22.000Z');
    const v7 = inspectId('{017f22e2-79b0-7cc3-98c4-dc0c0c07398f}');
    expect(get(v7, 'Version')).toBe('7 (Unix time, ordered)'); expect(get(v7, 'Time')).toBe('2022-02-22T19:22:22.000Z');
    expect(get(inspectId('urn:uuid:919108f7-52d1-4320-9bac-f847db4148a8'), 'Version')).toBe('4 (random)');
    expect(get(inspectId('00000000-0000-0000-0000-000000000000'), 'Kind')).toMatch(/Nil/);
    const u = inspectId('01ARYZ6S410000000000000000');
    expect(get(u, 'Kind')).toBe('ULID'); expect(get(u, 'Unix time')).toBe('1469918176385 ms');
    expect(() => inspectId('nope')).toThrow(/UUID/);
  });
});

describe('JWT keys and warnings', () => {
  it('verifies with a JWK and picks a key from a JWKS by kid', async () => {
    const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pub = await crypto.subtle.exportKey('jwk', publicKey), priv = await crypto.subtle.exportKey('jwk', privateKey);
    const other = await crypto.subtle.exportKey('jwk', (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])).publicKey);
    const token = await signJwt({ sub: 'a' }, { alg: 'ES256', privateKey: JSON.stringify(priv), header: { kid: 'k2' } });
    expect((await verifyJwt(token, { publicKey: JSON.stringify(pub) })).ok).toBe(true);
    expect((await verifyJwt(token, { publicKey: JSON.stringify(priv) })).ok).toBe(true);
    expect((await verifyJwt(token, { publicKey: JSON.stringify({ keys: [{ ...other, kid: 'k1' }, { ...pub, kid: 'k2' }] }) })).ok).toBe(true);
    expect((await verifyJwt(token, { publicKey: JSON.stringify(other) })).ok).toBe(false);
    await expect(verifyJwt(token, { publicKey: JSON.stringify({ keys: [{ ...other, kid: 'k1' }, { ...other, kid: 'k3' }] }) })).rejects.toThrow(/kid "k2"/);
    await expect(signJwt({}, { alg: 'ES256', privateKey: JSON.stringify(pub) })).rejects.toThrow(/private JWK/);
  });
  it('points out suspicious claims', async () => {
    const t = await signJwt({ exp: 1700000000000, iat: '5', nbf: 10 }, { alg: 'HS256', secret: 'x'.repeat(32), header: { jku: 'https://evil.example/keys' } });
    const w = jwtWarnings(decodeJwt(t));
    expect(w.some((x) => /milliseconds/.test(x))).toBe(true);
    expect(w.some((x) => /iat must be a number/.test(x))).toBe(true);
    expect(w.some((x) => /jku/.test(x))).toBe(true);
    const ok = await signJwt({ sub: '1', iat: 1700000000, exp: 1700003600 }, { alg: 'HS256', secret: 'x'.repeat(32) });
    expect(jwtWarnings(decodeJwt(ok))).toEqual([]);
  });
});
