/** Mount test for the Business Documents view: it renders each document type in jsdom and keeps one draft per type. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { DOC_SPECS, storageKey } from './_docs';
import DocumentsView from './_DocumentsView';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => ({ default: () => null, Editor: () => null, DiffEditor: () => null, loader: { config: () => {} }, useMonaco: () => null }));

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); localStorage.clear(); });
function mount(entry?: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(Tooltip.Provider, null, createElement(DocumentsView, { tabId: 't', entry, fullscreen: false }))));
  return host;
}

describe('Business Documents view', () => {
  it('opens every document type from its alias with a filled preview', () => {
    for (const spec of DOC_SPECS) {
      const el = mount(spec.id);
      const paper = el.querySelector('.bdoc')!;
      expect(paper.querySelector('h1')!.textContent, spec.id).toBe(spec.title);
      expect(paper.textContent).toContain(`${spec.prefix}-0001`);
      expect(el.textContent).toContain('Download PDF');
      expect(localStorage.getItem(storageKey(spec.id))).toContain(`"type":"${spec.id}"`);
      act(() => root!.unmount()); root = null; el.remove();
    }
  });
  it('updates the preview and the saved draft as the form changes', () => {
    const el = mount('invoice-generator');
    const number = el.querySelector<HTMLInputElement>('input[value="INV-0001"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => { setter.call(number, 'INV-2042'); number.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(el.querySelector('.bdoc')!.textContent).toContain('INV-2042');
    expect(localStorage.getItem(storageKey('invoice-generator'))).toContain('INV-2042');
    act(() => root!.unmount()); root = null; el.remove();
    expect(mount('invoice-generator').querySelector('.bdoc')!.textContent).toContain('INV-2042');
  });
  it('hides prices on a packing slip', () => {
    const el = mount('packing-slip');
    expect(el.querySelector('.bdoc')!.textContent).not.toMatch(/[$]/);
    expect(el.textContent).toContain('SKU');
    expect(el.textContent).not.toContain('Adjustments');
  });
});
