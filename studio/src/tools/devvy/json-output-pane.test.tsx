/** The output pane of the JSON tools (Path Extract, Aggregator, Filter, Path Finder) in a narrow editor tab. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';

vi.setConfig({ testTimeout: 30000 });

vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('textarea', { readOnly: true, value: p.value ?? '' });
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});

let root: Root | null = null;
let host: HTMLElement | null = null;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
afterEach(async () => { if (root) await act(async () => { root!.unmount(); }); host?.remove(); root = null; host = null; });

describe('JSON tools output pane', () => {
  it('keeps the format tabs in their own scrolling strip, apart from Copy and Download', async () => {
    const { OutputPane } = await import('@/json/ui');
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    await act(async () => {
      root!.render(createElement(TooltipP.Provider, null, createElement(OutputPane as any, {
        client: null, result: null, busy: true, filename: 'extract.json', head: createElement('span', { 'data-testid': 'tabs' }, 'JSON Minified NDJSON CSV'),
      })));
    });
    const strip = host.querySelector('[data-testid="output-head"]')!;
    expect(strip.className).toContain('overflow-x-auto');
    expect(strip.className).toContain('min-w-0');
    expect(strip.querySelector('[data-testid="tabs"]')).toBeTruthy();
    expect(strip.textContent).toContain('Working...');
    expect(strip.querySelector('[aria-label="Copy"]')).toBeNull();
    expect(host.querySelector('[aria-label="Copy"]')).toBeTruthy();
  });
});
