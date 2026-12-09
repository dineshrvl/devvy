import { describe, expect, it } from 'vitest';
import { argon2Check, argon2Hash, bcryptCheck, bcryptHash, parseArgon2, parseBcrypt, passwordHashKind } from './_password';
import hashing from './hash';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';

const run = async (id: string, input: Record<string, string>, opt: Record<string, unknown> = {}) => {
  const mode = hashing.modes!.find((m) => m.id === id)!;
  return await mode.run({ input, opt: { ...withDefaults(mode), ...opt }, files: {}, api: {} as any, signal: new AbortController().signal }) as Output;
};
const first = (o: Output) => (o.kind === 'kv' ? o.rows[0].value : '');

describe('bcrypt', () => {
  it('makes a $2b$ hash that verifies, with a fresh salt each time', async () => {
    const h = await bcryptHash('hunter2', 4);
    expect(h).toMatch(/^\$2b\$04\$[./A-Za-z0-9]{53}$/);
    expect(parseBcrypt(h)).toMatchObject({ version: '2b', cost: 4 });
    expect(await bcryptCheck('hunter2', h)).toBe(true);
    expect(await bcryptCheck('hunter3', h)).toBe(false);
    expect(await bcryptHash('hunter2', 4)).not.toBe(h);
  });
  it('verifies hashes written by other libraries ($2a$, $2y$)', async () => {
    // From the OpenBSD test vectors: "U*U" with cost 5.
    const known = '$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW';
    expect(await bcryptCheck('U*U', known)).toBe(true);
    expect(await bcryptCheck('U*U', known.replace('$2a$', '$2y$'))).toBe(true);
    expect(await bcryptCheck('U*V', known)).toBe(false);
  });
  it('explains bad input', async () => {
    await expect(bcryptCheck('x', 'not a hash')).rejects.toThrow(/not a bcrypt hash/);
    await expect(bcryptHash('x', 3)).rejects.toThrow(/4 to 31/);
  });
  it('the mode hashes and verifies', async () => {
    const h = first(await run('bcrypt-hash', { src: 'pw' }, { cost: 4 }));
    expect(h).toMatch(/^\$2b\$04\$/);
    expect(first(await run('bcrypt-hash', { src: 'pw' }, { action: 'verify', hash: h }))).toBe('Match');
    expect(first(await run('bcrypt-hash', { src: 'nope' }, { action: 'verify', hash: h }))).toBe('No match');
  });
});

describe('Argon2', () => {
  it('makes an encoded hash with the chosen settings that verifies', async () => {
    const h = await argon2Hash('hunter2', { memoryKiB: 64, iterations: 1, parallelism: 1, hashLength: 16 });
    expect(h).toMatch(/^\$argon2id\$v=19\$m=64,t=1,p=1\$/);
    expect(parseArgon2(h)).toEqual({ variant: 'argon2id', version: 19, memoryKiB: 64, iterations: 1, parallelism: 1 });
    expect(await argon2Check('hunter2', h)).toBe(true);
    expect(await argon2Check('hunter3', h)).toBe(false);
    expect(passwordHashKind(h)).toBe('argon2');
  });
  it('makes Argon2i and checks the settings', async () => {
    expect(await argon2Hash('x', { variant: 'argon2i', memoryKiB: 32, iterations: 1 })).toMatch(/^\$argon2i\$/);
    await expect(argon2Hash('x', { memoryKiB: 4 })).rejects.toThrow(/at least 8 KiB/);
    await expect(argon2Check('x', '$2b$10$abc')).rejects.toThrow(/not an encoded Argon2 hash/);
  });
  it('the mode hashes with defaults and verifies', async () => {
    const h = first(await run('argon2-hash', { src: 'pw' }, { memory: 256, iterations: 1 }));
    expect(h).toMatch(/^\$argon2id\$v=19\$m=256,t=1,p=1\$/);
    expect(first(await run('argon2-hash', { src: 'pw' }, { action: 'verify', hash: h }))).toBe('Match');
  });
});
