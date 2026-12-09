/** Settings → Engine: status, memory, helpers and the controls each app may use (platform/engineControl.ts). */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const hostRequest = vi.fn();
vi.mock('~/platform/host', async (orig) => ({ ...(await orig<typeof import('~/platform/host')>()), request: (...a: unknown[]) => hostRequest(...a) }));

vi.setConfig({ testTimeout: 60000 });

const MB = 1024 * 1024;
const g = globalThis as Record<string, unknown>;
let root: Root | null = null, host: HTMLDivElement;

beforeAll(() => {
  g.IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(async () => {
  act(() => root?.unmount()); root = null; host?.remove();
  delete g.__DEVVY_BACKEND_URL__; delete (window as any).__TAURI_INTERNALS__; delete (window as any).__DEVVY_HOST__;
  const { useLocalEngine } = await import('~/platform/localEngine');
  useLocalEngine.getState().set({ status: 'off' });
  vi.restoreAllMocks(); hostRequest.mockReset();
});

const status = (over: Record<string, unknown> = {}) => ({
  version: '2.0.0', pid: 4242, owner: 'desktop', owner_label: 'the Devvy desktop app', watched: true, remote: false,
  uptime_s: 3725, idle_s: 30, memory: { engine: 150 * MB, helpers: 32 * MB, total: 182 * MB }, cpu: { engine: 0.2, helpers: 0, total: 0.2 },
  helpers: [{ name: 'LibreOffice', count: 2, rss: 30 * MB }], open: { mocks_enabled: 2, websockets: 1 }, temp: { path: '/tmp/x', bytes: 3 * MB, files: 4 },
  ...over,
});

function mockEngine(st: unknown, onPost?: (path: string, init?: RequestInit) => Response) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (init?.method === 'POST' && onPost) return onPost(url, init);
    if (url.endsWith('/api/engine/status')) return st === null ? Promise.reject(new TypeError('Failed to fetch')) : new Response(JSON.stringify(st), { status: 200 });
    return new Response('{}', { status: 200 });
  });
  return calls;
}

async function render() {
  const { EngineSection } = await import('./EngineSection');
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<EngineSection />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  return host;
}
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label)) as HTMLButtonElement | undefined;

describe('Settings → Engine', () => {
  it('is not shown on the web without an engine', async () => {
    mockEngine(status());
    const el = await render();
    expect(el.textContent).toBe('');
  });

  it('desktop app, its own engine: memory, CPU, helpers, and every control', async () => {
    (window as any).__TAURI_INTERNALS__ = {};
    g.__DEVVY_BACKEND_URL__ = 'http://127.0.0.1:5123';
    const calls = mockEngine(status());
    const el = await render();
    expect(el.querySelector('[data-testid=engine-line]')?.textContent).toBe('Running · 2.0.0 · up 1 h 2 min');
    expect(el.querySelector('[data-testid=engine-memory]')?.textContent).toBe('182 MB (engine 150 MB, helpers 32 MB)');
    expect(el.querySelector('[data-testid=engine-cpu]')?.textContent).toContain('0.2%');
    expect(el.querySelector('[data-testid=engine-helpers]')?.textContent).toBe('LibreOffice ×2 30 MB');
    expect(el.textContent).toContain('2 mock APIs · 1 WebSocket · temp files 3 MB');
    expect(el.querySelector('[data-testid=engine-owner]')?.textContent).toContain('Started by this app');
    expect(button('Stop')?.disabled).toBe(false);
    expect(button('Restart')?.disabled).toBe(false);
    expect(button('Free memory')).toBeTruthy();
    expect(button('Copy diagnostics')).toBeTruthy();
    expect(new Headers(calls[0].init?.headers).get('X-Devvy-App')).toBe('desktop');
  });

  it('desktop app using the engine VS Code started: shared, Stop and Restart point there', async () => {
    (window as any).__TAURI_INTERNALS__ = {};
    g.__DEVVY_BACKEND_URL__ = 'http://127.0.0.1:5123';
    mockEngine(status({ owner: 'vscode' }));
    const el = await render();
    expect(el.querySelector('[data-testid=engine-owner]')?.textContent).toMatch(/^Shared: started by VS Code\. It stops when that VS Code window closes/);
    expect(button('Stop')?.disabled).toBe(true);
    expect(button('Restart')?.disabled).toBe(true);
    expect(button('Free memory')?.disabled).toBe(false);
  });

  it('VS Code: Stop goes through the extension, and Start shows when the engine is stopped', async () => {
    (window as any).__DEVVY_HOST__ = { kind: 'vscode', view: 'tool', backendUrl: 'http://127.0.0.1:5124', engineKey: 'k' };
    g.__DEVVY_BACKEND_URL__ = 'http://127.0.0.1:5124';
    hostRequest.mockImplementation(async (_m: string, p: { op: string }) => (
      p.op === 'stop' ? { ok: true, message: 'The Devvy engine is stopped.', source: null } : { source: 'ours', owner: 'vscode', url: 'http://127.0.0.1:5124', running: true, installed: true }));
    mockEngine(status({ owner: 'vscode' }));
    const el = await render();
    expect(el.querySelector('[data-testid=engine-owner]')?.textContent).toContain('Started by this VS Code window');
    expect(button('Diagnostics')).toBeTruthy();
    await act(async () => { button('Stop')!.click(); });
    expect(hostRequest).toHaveBeenCalledWith('engine', { op: 'stop' });

    act(() => root?.unmount()); host.remove();
    hostRequest.mockImplementation(async () => ({ source: null, owner: null, url: null, running: false, installed: true }));
    vi.restoreAllMocks();
    mockEngine(null);
    const el2 = await render();
    expect(el2.querySelector('[data-testid=engine-line]')?.textContent).toBe('Not running');
    expect(button('Start')).toBeTruthy();
  });

  it('web app paired with an engine: the engine explains why it will not stop', async () => {
    g.__DEVVY_BACKEND_URL__ = 'http://127.0.0.1:47700';
    const { useLocalEngine } = await import('~/platform/localEngine');
    useLocalEngine.getState().set({ status: 'connected', port: 47700 });
    const { toast } = await import('sonner');
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never);
    // Started by hand, no app watches it: Stop is offered; the engine refuses here for the test's sake.
    mockEngine(status({ owner: 'manual', watched: false }), () => new Response(JSON.stringify({ detail: { code: 'engine_owned', detail: 'This engine was started by the desktop app.' } }), { status: 409 }));
    const el = await render();
    expect(el.querySelector('[data-testid=engine-owner]')?.textContent).toContain('Started by hand');
    expect(button('Restart')?.disabled).toBe(true);
    expect(button('Start')).toBeUndefined();
    await act(async () => { button('Stop')!.click(); });
    expect(err).toHaveBeenCalledWith('This engine was started by the desktop app.');
  });

  it('a backend on another computer: no start or stop', async () => {
    (window as any).__TAURI_INTERNALS__ = {};
    g.__DEVVY_BACKEND_URL__ = 'https://runner.example.com';
    mockEngine(status({ remote: true, owner: 'remote', watched: false }));
    const el = await render();
    expect(el.querySelector('[data-testid=engine-owner]')?.textContent).toContain('another computer');
    expect(button('Stop')).toBeUndefined();
    expect(button('Restart')).toBeUndefined();
  });
});
