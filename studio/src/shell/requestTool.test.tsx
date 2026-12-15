/**
 * "Request a tool" is part of the free message ("Need a tool we don't have? Ask, and we build it
 * free"): reachable from the sidebar rail, the Help menu, the command palette, and every empty search.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { useStore } from '~/state/store';
import { useRequestTool } from './RequestTool';

vi.setConfig({ testTimeout: 30000 });
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (Element.prototype as any).scrollIntoView ??= () => {};
});

let root: Root | null = null, host: HTMLDivElement;
beforeEach(() => { useRequestTool.setState({ open: false, tool: '' }); vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch')); });
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; localStorage.clear(); vi.restoreAllMocks(); });

async function render(node: React.ReactNode) {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider>{node}</Tooltip.Provider>); });
}
function typeInto(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const NONSENSE = 'zzqxw frobnicator';

describe('Request a tool', () => {
  it('the tools pane: an empty search shows the request link, prefilled', async () => {
    const { ToolsPane } = await import('./ToolsPane');
    await render(<ToolsPane />);
    typeInto(host.querySelector<HTMLInputElement>('input[aria-label="Filter tools"]')!, NONSENSE);
    await act(async () => {});
    expect(host.textContent).toContain('No tool for that yet');
    const link = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('we build it free'))!;
    expect(link).toBeTruthy();
    await act(async () => { link.click(); });
    expect(useRequestTool.getState()).toMatchObject({ open: true, tool: NONSENSE });
  });

  it('the command palette: a Request a tool row, and the empty search offers it', async () => {
    const { Palette } = await import('./Palette');
    useStore.setState({ paletteOpen: true, tabs: [], activeTabId: null });
    await render(<Palette />);
    const row = () => [...document.querySelectorAll<HTMLElement>('[cmdk-item]')].find((i) => i.textContent?.includes('Request'));
    expect(row()?.textContent).toContain('Request a tool');
    typeInto(document.querySelector<HTMLInputElement>('[cmdk-input]')!, NONSENSE);
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    expect(document.body.textContent).toContain('No tool for that yet');
    await act(async () => { row()!.click(); });
    expect(useRequestTool.getState()).toMatchObject({ open: true, tool: NONSENSE });
  });

  it('the sidebar rail has a Request a tool button', async () => {
    const { IconPane } = await import('./Shell');
    await render(<IconPane />);
    const b = host.querySelector<HTMLButtonElement>('button[aria-label="Request a tool"]')!;
    expect(b).toBeTruthy();
    await act(async () => { b.click(); });
    expect(useRequestTool.getState().open).toBe(true);
  });
});
