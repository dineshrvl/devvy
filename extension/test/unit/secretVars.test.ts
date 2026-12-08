/** Secret variable values in VS Code's SecretStorage while no engine runs (src/secretVars.ts). */
import { describe, expect, it } from 'vitest';
import { handleSecrets, type SecretStorageLike } from '../../src/secretVars';

function storage(): SecretStorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k),
    store: async (k, v) => { data.set(k, v); },
    delete: async (k) => { data.delete(k); },
  };
}

describe('secret variables in the editor\'s secret storage', () => {
  it('stores, lists and deletes values by id', async () => {
    const s = storage();
    expect(await handleSecrets(s, { op: 'list' })).toEqual({ values: {} });
    await handleSecrets(s, { op: 'write', put: { 'v.abc': 'tok-1', 'conn.llm_config': '{"apiKey":"k"}' } });
    expect(await handleSecrets(s, { op: 'list' })).toEqual({ values: { 'v.abc': 'tok-1', 'conn.llm_config': '{"apiKey":"k"}' } });
    await handleSecrets(s, { op: 'write', put: { 'v.abc': 'tok-2' }, delete: ['conn.llm_config'] });
    expect(await handleSecrets(s, { op: 'list' })).toEqual({ values: { 'v.abc': 'tok-2' } });
    await handleSecrets(s, { op: 'write', delete: ['v.abc'] });
    expect(s.data.size).toBe(0);   // the index goes too
  });

  it('keeps every write when several views write at once', async () => {
    const s = storage();
    await Promise.all(Array.from({ length: 20 }, (_, i) => handleSecrets(s, { op: 'write', put: { [`v.${i}`]: `x${i}` } })));
    const { values } = await handleSecrets(s, { op: 'list' }) as { values: Record<string, string> };
    expect(Object.keys(values)).toHaveLength(20);
  });

  it('refuses bad ids, values and requests', async () => {
    const s = storage();
    await expect(handleSecrets(s, { op: 'write', put: { '../x': 'v' } })).rejects.toThrow(/id/);
    await expect(handleSecrets(s, { op: 'write', put: { a: 5 } })).rejects.toThrow(/large/);
    await expect(handleSecrets(s, { op: 'write', put: { a: 'x'.repeat(1024 * 1024 + 1) } })).rejects.toThrow(/large/);
    await expect(handleSecrets(s, { op: 'write', delete: [{}] })).rejects.toThrow(/id/);
    await expect(handleSecrets(s, { op: 'drop' })).rejects.toThrow(/Unknown/);
    expect(s.data.size).toBe(0);
  });
});
