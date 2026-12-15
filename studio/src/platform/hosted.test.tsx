import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { Tool } from '~/core/types';

vi.setConfig({ testTimeout: 30000 });

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); localStorage.clear(); vi.unstubAllEnvs(); vi.resetModules(); });

const tool: Tool = {
  id: 'hosted-test', name: 'Hosted test', description: 'A test screen', category: 'pdf',
  modes: [
    { id: 'hosted-client', name: 'On the device', inputs: [{ id: 'in', kind: 'code' }], run: ({ input }) => ({ kind: 'code', value: input.in ?? '' }) },
    { id: 'hosted-server', name: 'On the server', runsOn: 'backend', inputs: [{ id: 'in', kind: 'code' }], run: () => ({ kind: 'code', value: 'x' }) },
  ],
};

async function renderWorkbench(modeId: string) {
  const { default: Workbench } = await import('~/workbench/Workbench');
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<Tooltip.Provider><Workbench tool={tool} tab={{ id: 't1', toolId: tool.id, modeId, values: {} }} active /></Tooltip.Provider>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
}

describe('hosted mode', () => {
  it('is off unless VITE_HOSTED is set: server modes show the normal workbench', async () => {
    const hosted = await import('./hosted');
    expect(hosted.HOSTED).toBe(false);
    await renderWorkbench('hosted-server');
    expect(host.querySelector('[data-testid="hosted-gate"]')).toBeNull();
  });

  it('asks for an account on a server mode, never on a device mode', async () => {
    vi.stubEnv('VITE_HOSTED', '1');
    vi.resetModules();
    const hosted = await import('./hosted');
    expect(hosted.HOSTED).toBe(true);
    expect(hosted.accountsAvailable).toBe(false);
    // No hosted backend configured: the app must not probe the visitor's own machine.
    expect((globalThis as any).__DEVVY_BACKEND_URL__).toBe('https://backend.invalid');

    await renderWorkbench('hosted-server');
    const gate = host.querySelector('[data-testid="hosted-gate"]');
    expect(gate).not.toBeNull();
    expect(gate!.getAttribute('data-reach')).toBe('heavy');
    expect(gate!.textContent).toContain('On the server runs free in the desktop app');
    expect(gate!.textContent).not.toContain('Pro');
    expect(gate!.textContent).toContain('nothing is uploaded');
    expect(gate!.textContent).toContain('Get the desktop app');
    // Without accounts configured there is no online trial to offer.
    expect(gate!.textContent).not.toContain('free runs on our servers');
    act(() => root?.unmount()); root = null; host.remove();

    await renderWorkbench('hosted-client');
    expect(host.querySelector('[data-testid="hosted-gate"]')).toBeNull();

    // Signed in: the gate goes away.
    act(() => hosted.useAccount.getState().set({ user: { id: 'u', email: 'a@b.c' } }));
    act(() => root?.unmount()); root = null; host.remove();
    await renderWorkbench('hosted-server');
    expect(host.querySelector('[data-testid="hosted-gate"]')).toBeNull();
    delete (globalThis as any).__DEVVY_BACKEND_URL__;
  });

  it('says desktop-only tools are free in the desktop app, even when signed in', async () => {
    vi.stubEnv('VITE_HOSTED', '1');
    vi.resetModules();
    const { HostedGate } = await import('~/shell/HostedGate');
    const hosted = await import('./hosted');
    const docker: Tool = { ...tool, id: 'docker-ui', name: 'Docker', needsBackend: true };
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<HostedGate tool={docker} />); });
    const gate = host.querySelector('[data-testid="hosted-gate"]')!;
    expect(gate.getAttribute('data-reach')).toBe('desktop');
    expect(gate.textContent).toContain('Docker runs in the desktop app');
    expect(gate.textContent).toContain('It is free in the desktop app and in VS Code.');
    expect(gate.textContent).not.toContain('Get Pro');
    // A shared server must never run these, signed in or not.
    act(() => hosted.useAccount.getState().set({ user: { id: 'u', email: 'a@b.c' } }));
    let gated: boolean[] = [];
    function Probe() { gated = [hosted.useNeedsAccount(docker), hosted.useNeedsAccount({ ...tool, needsBackend: true })]; return null; }
    await act(async () => { root!.render(<Probe />); });
    expect(gated).toEqual([true, false]);
    delete (globalThis as any).__DEVVY_BACKEND_URL__;
  });

  it('nudges after heavy use, at most once a week', async () => {
    const hosted = await import('./hosted');
    const t0 = Date.UTC(2026, 0, 1);
    let shown = 0;
    for (let i = 0; i < 24; i++) if (hosted.recordToolOpen(t0)) shown++;
    expect(shown).toBe(0);
    expect(hosted.recordToolOpen(t0)).toBe(true);
    expect(hosted.useAccount.getState().nudge).toBe(true);
    hosted.dismissNudge();
    expect(hosted.recordToolOpen(t0 + 6 * 86400e3)).toBe(false);
    expect(hosted.recordToolOpen(t0 + 8 * 86400e3)).toBe(true);
  });

  it('runsOnServer covers screens that need the backend and backend modes', async () => {
    const { runsOnServer } = await import('./hosted');
    expect(runsOnServer({ ...tool, needsBackend: true })).toBe(true);
    expect(runsOnServer(tool, tool.modes![1])).toBe(true);
    expect(runsOnServer(tool, tool.modes![0])).toBe(false);
  });
});

describe('?tool= deep links', () => {
  it('opens the named tool and removes the parameter', async () => {
    const { openToolFromUrl } = await import('./deeplink');
    const { useStore } = await import('~/state/store');
    const { allEntries } = await import('~/core/registry');
    const slug = allEntries()[0].slug;
    window.history.replaceState(null, '', `/?tool=${slug}&x=1`);
    expect(openToolFromUrl()).toBe(slug);
    expect(window.location.search).toBe('?x=1');
    expect(useStore.getState().tabs.some((t) => t.entry === slug)).toBe(true);
    window.history.replaceState(null, '', '/?tool=no-such-tool');
    expect(openToolFromUrl()).toBeNull();
    expect(window.location.search).toBe('');
  });
});
