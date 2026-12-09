import { describe, expect, it, vi } from 'vitest';
import { listPaired, pairPortProblem, promptOnce, promptText, revokePaired, startPrompter, type PairRequest } from '../../src/pairPrompt';

const req: PairRequest = { id: 'r1', code: 'K7Q-4MD', origin: 'https://app.thedevvy.com', label: 'Chrome on this computer', created: 1 };

/** A fake engine: pending requests for VS Code, and the decisions it was sent. */
function fakeEngine(pending: PairRequest[] = [req]) {
  const calls: { url: string; key: string | null; body?: unknown; method: string }[] = [];
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const key = new Headers(init?.headers).get('X-Devvy-Key');
    calls.push({ url, key, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (key !== 'k1') return new Response('{"detail":"no"}', { status: 401 });
    if (url.includes('/api/pair/admin/pending')) return new Response(JSON.stringify({ requests: pending }));
    if (url.includes('/api/pair/admin/tokens') && (init?.method ?? 'GET') === 'GET') {
      return new Response(JSON.stringify({ tokens: [{ id: 't1', origin: 'https://app.thedevvy.com', label: 'Chrome on this computer', created: 1, last_used: 2 }] }));
    }
    return new Response('{}');
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('pairing prompt in VS Code', () => {
  it('asks as VS Code, with the website and the code, and sends Allow with the engine key', async () => {
    const { f, calls } = fakeEngine();
    const ask = vi.fn(async () => 'Allow');
    const n = await promptOnce({ conn: () => ({ url: 'http://127.0.0.1:5000', key: 'k1' }), ask, fetch: f }, new Set(), 0);
    expect(n).toBe(1);
    expect(calls[0].url).toBe('http://127.0.0.1:5000/api/pair/admin/pending?owner=vscode&wait=0');
    expect(calls[0].key).toBe('k1');
    const [message, asked] = ask.mock.calls[0] as unknown as [string, PairRequest];
    expect(asked.id).toBe('r1');
    expect(message).toContain('app.thedevvy.com wants to use Devvy on this computer');
    expect(message).toContain('K7Q-4MD');
    expect(calls[1]).toMatchObject({ url: 'http://127.0.0.1:5000/api/pair/admin/decide', method: 'POST', key: 'k1', body: { id: 'r1', allow: true } });
  });

  it('treats Deny, a dismissed prompt and a failed prompt as Deny, and asks once per request', async () => {
    for (const answer of [async () => 'Deny', async () => undefined, async () => { throw new Error('closed'); }]) {
      const { f, calls } = fakeEngine();
      const asked = new Set<string>();
      const deps = { conn: () => ({ url: 'http://127.0.0.1:5000', key: 'k1' }), ask: vi.fn(answer), fetch: f };
      await promptOnce(deps, asked, 0);
      await promptOnce(deps, asked, 0);
      expect(deps.ask).toHaveBeenCalledTimes(1);
      expect(calls.filter((c) => c.url.endsWith('/decide')).map((c) => c.body)).toEqual([{ id: 'r1', allow: false }]);
    }
  });

  it('asks nothing without an engine, and stops when disposed', async () => {
    const { f, calls } = fakeEngine();
    const sleep = vi.fn(async () => undefined);
    const ask = vi.fn(async () => 'Allow');
    expect(await promptOnce({ conn: () => undefined, ask, fetch: f, sleep }, new Set(), 0)).toBe(0);
    expect(calls).toEqual([]);
    let rounds = 0;
    const p = startPrompter({ conn: () => { rounds++; return undefined; }, ask, fetch: f, sleep: async () => { await new Promise((r) => setTimeout(r, 1)); } });
    await new Promise((r) => setTimeout(r, 20));
    p.dispose();
    const after = rounds;
    await new Promise((r) => setTimeout(r, 20));
    expect(rounds).toBeLessThanOrEqual(after + 1);
    expect(ask).not.toHaveBeenCalled();
  });

  it('lists and disconnects connected websites with the engine key', async () => {
    const { f, calls } = fakeEngine();
    const c = { url: 'http://127.0.0.1:5000', key: 'k1' };
    expect((await listPaired(c, f))[0]).toMatchObject({ id: 't1', origin: 'https://app.thedevvy.com' });
    await revokePaired(c, 't1', f);
    expect(calls.at(-1)).toMatchObject({ url: 'http://127.0.0.1:5000/api/pair/admin/tokens/t1', method: 'DELETE', key: 'k1' });
    expect(promptText(req)).toContain('Code: K7Q-4MD');
  });
});

describe('can the web app find this engine (engine.json pair_port)', () => {
  it('says nothing when the engine has a discovery port, and explains when it has none', () => {
    expect(pairPortProblem(JSON.stringify({ url: 'http://127.0.0.1:5', pair_port: 47700 }))).toBeUndefined();
    expect(pairPortProblem(JSON.stringify({ url: 'http://127.0.0.1:5', pair_port: null }))).toMatch(/47700-47702.*in use/);
    expect(pairPortProblem(JSON.stringify({ url: 'http://127.0.0.1:5' }))).toMatch(/older than website connections/);
    expect(pairPortProblem(undefined)).toBeUndefined();
    expect(pairPortProblem('not json')).toBeUndefined();
  });
});
