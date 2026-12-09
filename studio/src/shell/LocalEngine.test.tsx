/** "Use Devvy on this computer": the dialog says which of the cases it is (issue #29). */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';

vi.setConfig({ testTimeout: 60000 });

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const OLD_CHROME = CHROME.replace('143.0', '131.0');
const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => {
  act(() => root?.unmount()); root = null; host?.remove();
  vi.restoreAllMocks(); vi.unstubAllEnvs();
  delete (navigator as any).brave;
});

async function show(state: Record<string, unknown>, ua = CHROME) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
  vi.resetModules();
  vi.stubEnv('VITE_HOSTED', '1');
  const { LocalEngineDialog } = await import('./LocalEngine');
  const { useLocalEngine } = await import('~/platform/localEngine');
  useLocalEngine.getState().set({ dialog: true, ...state });
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<TooltipP.Provider><LocalEngineDialog /></TooltipP.Provider>); });
  const dialog = document.querySelector('[data-testid="local-dialog"]') as HTMLElement;
  expect(dialog).toBeTruthy();
  return dialog;
}

describe('Use Devvy on this computer, messages', () => {
  it('nothing answered in a browser that asks first: says the browser may be blocking it, how to allow, and Check again', async () => {
    const d = await show({ phase: 'not-found', access: 'unknown' });
    const p = d.querySelector('[data-testid="local-problem"]')!.textContent!;
    expect(p).toMatch(/If the Devvy desktop app or VS Code with the Devvy extension is running/);
    expect(p).toMatch(/your browser may be blocking/);
    expect(p).toMatch(/Site settings/);
    expect(d.querySelector('[data-testid="local-connect"]')!.textContent).toBe('Check again');
    const help = d.querySelector('[data-testid="local-help"]') as HTMLAnchorElement;
    expect(help.href).toContain('docs/guide/web-app-local.md');
  });

  it('nothing answered and the browser allows this site: plainly not running', async () => {
    const d = await show({ phase: 'not-found', access: 'granted' });
    const p = d.querySelector('[data-testid="local-problem"]')!.textContent!;
    expect(p).toMatch(/^Devvy is not running on this computer/);
    expect(p).not.toMatch(/blocking/);
    // An older Chrome does not ask either.
    act(() => root?.unmount()); host.remove();
    const d2 = await show({ phase: 'not-found', access: 'unknown' }, OLD_CHROME);
    expect(d2.querySelector('[data-testid="local-problem"]')!.textContent).toMatch(/^Devvy is not running/);
  });

  it('the browser blocked this site: says so and how to allow it, per browser', async () => {
    let d = await show({ phase: 'blocked', access: 'denied' });
    expect(d.querySelector('[data-testid="local-blocked"]')!.textContent).toMatch(/Your browser blocked .* from reaching apps on this computer.*Site settings.*Allow.*Check again/);
    act(() => root?.unmount()); host.remove();
    (navigator as any).brave = { isBrave: async () => true };
    d = await show({ phase: 'blocked', access: 'denied' });
    expect(d.textContent).toContain('brave://settings/content/localhostAccess');
    act(() => root?.unmount()); host.remove();
    delete (navigator as any).brave;
    // The browser's question was closed without an answer.
    d = await show({ phase: 'blocked', access: 'prompt' });
    expect(d.querySelector('[data-testid="local-blocked"]')!.textContent).toMatch(/did not let .* Check again .* Allow when your browser asks/);
  });

  it('while looking: tells the user to allow the browser\'s own prompt', async () => {
    const d = await show({ phase: 'finding', access: 'prompt' });
    expect(d.querySelector('[data-testid="local-browser-asks"]')!.textContent).toMatch(/choose Allow/);
  });

  it('found the engine VS Code runs: says so, and where to answer', async () => {
    const d = await show({ phase: 'waiting', code: 'K7Q-4MD', owner: 'vscode' });
    expect(d.querySelector('[data-testid="local-owner"]')!.textContent).toBe('Found Devvy running in VS Code');
    expect(d.textContent).toContain('Waiting for your answer in VS Code');
  });

  it('pairing refused or expired in Devvy: says where', async () => {
    let d = await show({ phase: 'denied', owner: 'vscode' });
    expect(d.querySelector('[data-testid="local-problem"]')!.textContent).toMatch(/not allowed in VS Code/);
    act(() => root?.unmount()); host.remove();
    d = await show({ phase: 'expired', owner: 'desktop' });
    expect(d.querySelector('[data-testid="local-problem"]')!.textContent).toMatch(/Nobody answered in time.*desktop app/);
  });

  it('Safari: says it cannot work there and what to use instead', async () => {
    const d = await show({ phase: 'idle' }, SAFARI);
    expect(d.querySelector('[data-testid="local-unsupported"]')!.textContent).toMatch(/Safari.*Chrome, Edge or Firefox.*VS Code/);
  });
});
