/** Settings shows the backend in use now, not the address the page started with. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';

vi.setConfig({ testTimeout: 60000 });

let root: Root | null = null, host: HTMLDivElement;
const g = globalThis as { __DEVVY_BACKEND_URL__?: string };
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); delete g.__DEVVY_BACKEND_URL__; vi.restoreAllMocks(); });

describe('Settings, Backend row', () => {
  it('shows the current backend address', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const { SettingsBody } = await import('./Settings');
    const { useLocalEngine } = await import('~/platform/localEngine');
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<TooltipP.Provider><SettingsBody /></TooltipP.Provider>); });
    expect(host.textContent).toContain('http://127.0.0.1:8001');
    g.__DEVVY_BACKEND_URL__ = 'http://127.0.0.1:47700';
    await act(async () => { useLocalEngine.getState().set({ status: 'connected', port: 47700 }); });
    expect(host.textContent).toContain('http://127.0.0.1:47700');
  });
});
