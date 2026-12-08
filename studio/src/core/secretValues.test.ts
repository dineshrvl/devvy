/** Secret values held in memory: saved without them, loaded with them, missing while not loaded. */
import { afterEach, describe, expect, it } from 'vitest';
import { forStorage, pendingSecretNames, resetSecretValuesForTests, secretValues, withSecretValues } from './secretValues';
import { resolveTemplate, type Environment } from './variables';

afterEach(() => resetSecretValuesForTests());

const envs: Environment[] = [{ id: 'e', name: 'E', vars: [
  { key: 'host', value: 'example.com' },
  { key: 'token', value: 'tok-123', secret: true, sid: 'v.1', stored: 'keychain' },
  { key: 'legacy', value: 'plain-secret', secret: true },
] }];

describe('secret values', () => {
  it('are saved without their values only when kept in a secure store', () => {
    const out = forStorage(envs);
    expect(out[0].vars.map((v) => v.value)).toEqual(['example.com', '', 'plain-secret']);
    expect(envs[0].vars[1].value).toBe('tok-123');   // the state itself is untouched
  });

  it('come back from memory when loaded, and count as missing until then', () => {
    const saved = forStorage(envs);
    expect(resolveTemplate('{{host}} {{token}}', saved[0].vars)).toEqual({ text: 'example.com {{token}}', missing: ['token'] });
    expect(pendingSecretNames(saved)).toEqual(['token']);
    secretValues.set('v.1', 'tok-123');
    expect(resolveTemplate('{{token}}', saved[0].vars).text).toBe('tok-123');   // even from a list read before loading
    expect(withSecretValues(saved)[0].vars[1].value).toBe('tok-123');
    expect(pendingSecretNames(saved)).toEqual([]);
  });
});
