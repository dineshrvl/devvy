/** The engine's secure store: an unreachable engine is BackendDown, like every other engine call. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackendDown } from './api';
import { engineSecrets } from './secureStore';

afterEach(() => { vi.restoreAllMocks(); });

describe('engine secure store', () => {
  it('reports an unreachable engine as BackendDown', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(engineSecrets.load()).rejects.toBeInstanceOf(BackendDown);
    await expect(engineSecrets.write({ a: '1' }, [])).rejects.toBeInstanceOf(BackendDown);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    await expect(engineSecrets.load()).rejects.toBeInstanceOf(BackendDown);
  });
  it('keeps the engine\'s own answers', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }));
    await expect(engineSecrets.load()).rejects.toThrow(/cannot keep secrets/);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ kind: 'keychain', persistent: true, values: { a: '1' } }), { status: 200 }));
    expect(await engineSecrets.load()).toEqual({ where: 'keychain', persistent: true, values: { a: '1' } });
  });
});
