/**
 * The API Client screen with what came over from the HTTP Client: its stored requests appear on
 * first load, the Extract tab sets variables from a response, and a JSON body can be filtered.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import RestApiTester from '@/components/RestApiTester';
import { defaultState } from '@/api/rest-model';
import { loadCollection } from '@/api/rest-io';
import { HTTP_CLIENT_KEYS, MIGRATED_KEY } from '@/api/rest-migrate';
import { currentVars } from '@/apitools/engine';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('pre', { 'data-testid': 'editor' }, p.value ?? '');
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});

let root: Root | null = null; let host: HTMLElement | null = null;
const wait = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const text = () => host!.textContent ?? '';
const button = (label: string) => [...host!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(); };
const q = (sel: string) => host!.querySelector(sel);
const type = async (el: Element | null, value: string) => {
  expect(el).toBeTruthy();
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { set.call(el, value); el!.dispatchEvent(new Event('input', { bubbles: true })); });
};

let n = 0;
async function mount(data: Record<string, unknown>) {
  const tabId = `merge-${++n}`;
  function Wrap() {
    const [tabs, setTabs] = useState<any[]>([{ tabId, data }]);
    return createElement(Tooltip.Provider, null, createElement('div', { style: { height: 800 } }, createElement(RestApiTester as any, { tab: tabs[0], setTabs })));
  }
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(Wrap)); });
  await wait();
}
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); root = null; host = null; vi.unstubAllGlobals(); });

describe('API Client: merged from the HTTP Client', () => {
  it('shows the HTTP Client requests after the first load, once', async () => {
    localStorage.clear();
    localStorage.setItem(HTTP_CLIENT_KEYS.collections, JSON.stringify([{ id: 'c', name: 'Shop', requests: [{ id: 'r', name: 'List orders', state: { method: 'GET', url: 'https://shop.test/orders', headers: [], params: [] } }] }]));
    await mount({ ...defaultState() });
    expect(text()).toContain('Shop');
    expect(text()).toContain('List orders');
    expect(localStorage.getItem(MIGRATED_KEY)).toBeTruthy();
    expect(localStorage.getItem(HTTP_CLIENT_KEYS.collections)).toBeNull();
    await act(async () => { root?.unmount(); }); host?.remove();
    await mount({ ...defaultState() });
    expect(loadCollection().requests).toHaveLength(1);
  });

  it('sets a variable from the response with the Extract tab, and filters the JSON body', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (!String(url).includes('/api/studio/http/send')) return new Response('{}', { status: 200 });
      return new Response(JSON.stringify({ status: 200, status_text: 'OK', headers: [['content-type', 'application/json']], elapsed_ms: 3, size: 30, body: btoa('{"token":"T-9","items":[{"id":1},{"id":2}]}') }), { status: 200 });
    }));
    await mount({ ...defaultState(), url: 'https://api.test/login' });
    await click(button('Extract'));
    expect(q('[data-testid="extract-panel"]')).toBeTruthy();
    await click(button('Add a value to extract'));
    await type(q('[aria-label="Variable name"]'), 'token');
    await type(q('[aria-label="What to extract"]'), '$.token');
    expect(button('Extract 1')).toBeTruthy();
    await click(q('[data-testid="send-button"]'));
    await wait(80);
    expect(currentVars().environment.token).toBe('T-9');
    expect(text()).toMatch(/Console 1/);
    await type(q('[data-testid="body-filter"]'), '$.items[*].id');
    expect(q('[data-testid="editor"]')?.textContent).toBe('[\n  1,\n  2\n]');
    await type(q('[data-testid="body-filter"]'), '');
    expect(q('[data-testid="editor"]')?.textContent).toContain('"token": "T-9"');
  });
});
