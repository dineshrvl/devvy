import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
let handler: ((e: { payload: { url: string; key: string } }) => void) | null = null;
vi.mock('@tauri-apps/api/core', () => ({ invoke: (cmd: string) => invoke(cmd) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async (_name: string, cb: typeof handler) => { handler = cb; return () => undefined; }) }));
const health = vi.fn();
vi.mock('./api', () => ({ api: { health: () => health() } }));

import { followEngine, restartEngine, engineStatus } from './desktopEngine';
import { useStore } from '~/state/store';

const w = window as unknown as Record<string, unknown>;

beforeEach(() => { w.__TAURI_INTERNALS__ = {}; invoke.mockReset(); health.mockReset(); handler = null; });
afterEach(() => { delete w.__TAURI_INTERNALS__; delete w.__DEVVY_ENGINE__; delete w.__DEVVY_BACKEND_URL__; });

describe('desktop engine', () => {
  it('does nothing outside the desktop app', async () => {
    delete w.__TAURI_INTERNALS__;
    expect(await engineStatus()).toBeNull();
    followEngine();
    await new Promise((r) => setTimeout(r, 0));
    expect(handler).toBeNull();
  });

  it('restarts and waits for the backend to answer', async () => {
    invoke.mockResolvedValue({ state: 'starting', url: 'http://127.0.0.1:4000', owner: 'desktop', restarts: 0 });
    health.mockResolvedValueOnce(false).mockResolvedValue(true);
    useStore.getState().set({ backendUp: false });
    vi.useFakeTimers();
    const p = restartEngine();
    expect(useStore.getState().backendUp).toBeNull();
    await vi.runAllTimersAsync();
    const st = await p;
    vi.useRealTimers();
    expect(invoke).toHaveBeenCalledWith('engine_restart');
    expect(st.state).toBe('starting');
    expect(useStore.getState().backendUp).toBe(true);
  });

  it('does not wait when there is no engine', async () => {
    invoke.mockResolvedValue({ state: 'missing', url: null, owner: null, restarts: 0 });
    health.mockResolvedValue(false);
    expect((await restartEngine()).state).toBe('missing');
    expect(health).toHaveBeenCalledTimes(1);
    expect(useStore.getState().backendUp).toBe(false);
  });

  it('follows the engine to a new address', async () => {
    health.mockResolvedValue(true);
    followEngine();
    await vi.waitFor(() => expect(handler).not.toBeNull());
    handler!({ payload: { url: 'http://127.0.0.1:5000/', key: 'k' } });
    expect(w.__DEVVY_ENGINE__).toEqual({ url: 'http://127.0.0.1:5000', key: 'k' });
    expect(w.__DEVVY_BACKEND_URL__).toBe('http://127.0.0.1:5000');
    await vi.waitFor(() => expect(useStore.getState().backendUp).toBe(true));
  });
});
