import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type G = { __DEVVY_ENGINE__?: { url: string; key?: string }; __DEVVY_BACKEND_URL__?: string };
const g = globalThis as G;
const realFetch = globalThis.fetch;

/** A fake engine on 127.0.0.1:47701 (47700 is someone else's), answering pairing like backend/pairing.py. */
function fakeEngine(opts: { running?: boolean; answer?: 'allowed' | 'denied' | 'expired'; pendingPolls?: number; requestStatus?: number } = {}) {
  const st = { running: opts.running ?? true, tokens: new Set<string>(), polls: 0, calls: [] as string[] };
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    const token = new Headers(init?.headers).get('X-Devvy-Pair');
    st.calls.push(`${method} ${url}${token ? ` [${token}]` : ''}`);
    if (url.startsWith('http://127.0.0.1:47700/')) return new Response('not devvy', { status: 404 });
    if (!st.running || !url.startsWith('http://127.0.0.1:47701/')) throw new TypeError('Failed to fetch');
    const path = url.slice('http://127.0.0.1:47701'.length);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (path === '/api/pair/hello') return json({ devvy: true, pairing: true });
    if (path === '/api/pair/request') return opts.requestStatus ? json({ detail: 'Open the Devvy desktop app', code: 'pair_no_prompt' }, opts.requestStatus) : json({ id: 'r1', code: 'K7Q-4MD', expires_in: 120 });
    if (path === '/api/pair/status/r1') {
      if (st.polls++ < (opts.pendingPolls ?? 1)) return json({ state: 'pending', code: 'K7Q-4MD' });
      const answer = opts.answer ?? 'allowed';
      if (answer === 'allowed') { st.tokens.add('dvp_t1'); return json({ state: 'allowed', code: 'K7Q-4MD', token: 'dvp_t1' }); }
      return json({ state: answer, code: 'K7Q-4MD' });
    }
    if (path === '/api/pair/me') {
      if (!token || !st.tokens.has(token)) return json({ detail: 'not connected', code: 'pair_invalid' }, 401);
      if (method === 'DELETE') { st.tokens.delete(token); return json({ revoked: true }); }
      return json({ paired: true });
    }
    if (path.startsWith('/api/')) return token && st.tokens.has(token) ? json({ ok: true }) : json({ detail: 'no' }, 401);
    return json({}, 404);
  });
  return { f: f as unknown as typeof fetch, st };
}

async function load(hosted = true) {
  vi.resetModules();
  vi.stubEnv('VITE_HOSTED', hosted ? '1' : '');
  vi.stubEnv('VITE_BACKEND_URL', 'https://api.thedevvy.com');
  return import('./localEngine');
}

beforeEach(() => { localStorage.clear(); delete g.__DEVVY_ENGINE__; delete g.__DEVVY_BACKEND_URL__; });
afterEach(() => { globalThis.fetch = realFetch; vi.unstubAllEnvs(); });

describe('Use Devvy on this computer (hosted pairing)', () => {
  it('finds the engine, waits for the user, keeps the token and points every tool at this computer', async () => {
    const m = await load();
    const { f, st } = fakeEngine({ pendingPolls: 2 });
    globalThis.fetch = f;
    const seen: string[] = [];
    const unsub = m.useLocalEngine.subscribe((s) => { if (seen[seen.length - 1] !== s.phase) seen.push(s.phase); });
    expect(await m.startPairing(f, 1)).toBe('allowed');
    unsub();
    expect(seen).toEqual(['finding', 'waiting', 'allowed']);
    expect(m.useLocalEngine.getState()).toMatchObject({ status: 'connected', port: 47701, code: 'K7Q-4MD' });
    expect(m.readSaved()).toMatchObject({ port: 47701, token: 'dvp_t1' });
    expect(g.__DEVVY_BACKEND_URL__).toBe('http://127.0.0.1:47701');
    const { backendUrl } = await import('./api');
    expect(backendUrl()).toBe('http://127.0.0.1:47701');
    // The token goes on requests to this computer's engine, and nowhere else.
    await fetch('http://127.0.0.1:47701/api/studio/http/grpc/reflect', { method: 'POST' });
    await fetch('https://api.thedevvy.com/api/').catch(() => undefined);
    expect(st.calls.slice(-2)).toEqual(['POST http://127.0.0.1:47701/api/studio/http/grpc/reflect [dvp_t1]', 'GET https://api.thedevvy.com/api/']);
    expect(m.localEngineActive()).toBe(true);
  });

  it('says so when Devvy is not running, the user says no, or nobody can ask', async () => {
    const m = await load();
    expect(await m.startPairing(fakeEngine({ running: false }).f, 1)).toBe('not-found');
    expect(await m.startPairing(fakeEngine({ answer: 'denied' }).f, 1)).toBe('denied');
    expect(await m.startPairing(fakeEngine({ answer: 'expired' }).f, 1)).toBe('expired');
    expect(await m.startPairing(fakeEngine({ requestStatus: 409 }).f, 1)).toBe('error');
    expect(m.useLocalEngine.getState().error).toMatch(/desktop app/);
    expect(m.readSaved()).toBeNull();
    expect(m.useLocalEngine.getState().status).toBe('off');
  });

  it('at start: uses this computer when the engine answers, falls back to the public API when it does not', async () => {
    let m = await load();
    const eng = fakeEngine();
    eng.st.tokens.add('dvp_t1');
    localStorage.setItem('devvy-local-engine', JSON.stringify({ port: 47701, token: 'dvp_t1', pairedAt: 1 }));
    expect(await m.prepareLocalEngine(eng.f)).toBe('connected');
    expect(g.__DEVVY_ENGINE__?.url).toBe('http://127.0.0.1:47701');
    expect(g.__DEVVY_BACKEND_URL__).toBe('http://127.0.0.1:47701');

    // Closed: heavy tools go back to the public API, and the status bar says it is not running.
    m = await load();
    eng.st.running = false;
    expect(await m.prepareLocalEngine(eng.f)).toBe('offline');
    expect(g.__DEVVY_ENGINE__).toBeUndefined();
    expect(g.__DEVVY_BACKEND_URL__).toBe('https://api.thedevvy.com');
    expect(m.useLocalEngine.getState().status).toBe('offline');
    expect(m.readSaved()).not.toBeNull(); // kept for when it is back
  });

  it('forgets a pairing the engine no longer knows (disconnected in Devvy or expired)', async () => {
    const m = await load();
    localStorage.setItem('devvy-local-engine', JSON.stringify({ port: 47701, token: 'dvp_gone', pairedAt: 1 }));
    expect(await m.prepareLocalEngine(fakeEngine().f)).toBe('off');
    expect(m.readSaved()).toBeNull();
    expect(m.useLocalEngine.getState().revoked).toBe(true);
  });

  it('Disconnect revokes the token on the engine and forgets it', async () => {
    const m = await load();
    const eng = fakeEngine();
    await m.startPairing(eng.f, 1);
    await m.disconnectLocal(eng.f);
    expect(eng.st.calls).toContain('DELETE http://127.0.0.1:47701/api/pair/me [dvp_t1]');
    expect(eng.st.tokens.size).toBe(0);
    expect(m.readSaved()).toBeNull();
    expect(m.useLocalEngine.getState().status).toBe('off');
    expect(g.__DEVVY_BACKEND_URL__).toBe('https://api.thedevvy.com');
  });

  it('never probes the computer on its own, and does nothing outside the web app', async () => {
    let m = await load();
    const eng = fakeEngine();
    expect(await m.prepareLocalEngine(eng.f)).toBe('off');
    expect(eng.st.calls).toEqual([]);
    m = await load(false);
    localStorage.setItem('devvy-local-engine', JSON.stringify({ port: 47701, token: 'dvp_t1', pairedAt: 1 }));
    expect(await m.prepareLocalEngine(eng.f)).toBe('off');
    expect(eng.st.calls).toEqual([]);
  });

  it('knows Safari cannot reach the computer', async () => {
    const m = await load();
    expect(m.browserSupported('Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15')).toBe(false);
    expect(m.browserSupported('Mozilla/5.0 (iPhone) AppleWebKit CriOS/131 Safari/604.1')).toBe(false);
    expect(m.browserSupported('Mozilla/5.0 (Windows) AppleWebKit Chrome/131.0 Safari/537.36')).toBe(true);
    expect(m.browserSupported('Mozilla/5.0 (Windows) AppleWebKit Chrome/131.0 Safari/537.36 Edg/131.0')).toBe(true);
    expect(m.browserSupported('Mozilla/5.0 (X11; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe(true);
  });
});

describe('desktop prompt', () => {
  it('asks once per request and sends the answer', async () => {
    const { promptOnce, promptText } = await import('./pairPrompt');
    const req = { id: 'r1', code: 'K7Q-4MD', origin: 'https://app.thedevvy.com', label: 'Chrome on this computer', created: 1 };
    const decided: unknown[] = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/admin/pending')) return new Response(JSON.stringify({ requests: [req] }));
      decided.push(JSON.parse(String(init?.body)));
      return new Response('{}');
    }) as unknown as typeof fetch;
    const ask = vi.fn(async () => true);
    const asked = new Set<string>();
    expect(await promptOnce({ fetch: f, base: () => 'http://127.0.0.1:1', ask, owner: 'desktop' }, asked, 0)).toBe(1);
    expect(await promptOnce({ fetch: f, base: () => 'http://127.0.0.1:1', ask, owner: 'desktop' }, asked, 0)).toBe(0);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(decided).toEqual([{ id: 'r1', allow: true }]);
    const t = promptText(req);
    expect(t.title).toBe('app.thedevvy.com wants to use Devvy on this computer');
    expect(t.message).toContain('K7Q-4MD');
    expect(t.message).toContain('https://app.thedevvy.com');
    // A prompt that fails counts as Deny.
    const fails = vi.fn(async () => { throw new Error('no dialog'); });
    await promptOnce({ fetch: f, base: () => 'http://127.0.0.1:1', ask: fails, owner: 'desktop' }, new Set(), 0);
    expect(decided[1]).toEqual({ id: 'r1', allow: false });
  });
});
