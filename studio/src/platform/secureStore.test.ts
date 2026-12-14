/** The engine's secure store: an unreachable engine is BackendDown, like every other engine call. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackendDown } from './api';
import { engineKeychainRetry, engineSecrets, KeychainBlocked } from './secureStore';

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
  it('turns a refused or unanswered keychain prompt into KeychainBlocked', async () => {
    const msg = 'Waiting for permission to read the keychain — answer the macOS prompt (choose Always Allow), then try again.';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ detail: msg }), { status: 503, headers: { 'X-Devvy-Keychain': 'waiting' } }));
    const e = await engineSecrets.load().catch((x) => x);
    expect(e).toBeInstanceOf(KeychainBlocked);
    expect(e.message).toBe(msg);
    expect(e.state).toBe('waiting');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ kind: 'memory', persistent: false, keychain: 'denied', message: 'Press Try again', values: {} }), { status: 200 }));
    await expect(engineSecrets.load()).rejects.toBeInstanceOf(KeychainBlocked);
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ keychain: 'ready' }), { status: 200 }));
    expect(await engineKeychainRetry()).toEqual({ keychain: 'ready' });
    expect(String(f.mock.calls.at(-1)?.[0])).toMatch(/\/api\/studio\/secrets\/keychain\/retry$/);
  });
});
