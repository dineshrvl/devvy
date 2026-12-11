/**
 * UI Recorder screen: for a page on another site, each platform offers a way to record that works
 * there, and its button opens the page the right way (no dead buttons): a recorder window in the
 * desktop app, the user's browser from an editor, a browser window on the web, and Playwright's
 * recorder through the local engine.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';

const tauri = vi.hoisted(() => ({
  invoke: vi.fn(async (_cmd: string, _args?: unknown): Promise<unknown> => 'ui-recorder-1'),
  handlers: {} as Record<string, (e: { payload: unknown }) => void>,
}));
const opened = vi.hoisted(() => [] as string[]);

vi.mock('@monaco-editor/react', () => ({ default: (p: { value: string }) => createElement('pre', { 'data-testid': 'code' }, p.value), loader: { config: () => {} } }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauri.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async (name: string, fn: (e: { payload: unknown }) => void) => { tauri.handlers[name] = fn; return () => { delete tauri.handlers[name]; }; }) }));
vi.mock('~/platform/host', async (orig) => ({ ...(await orig<typeof import('~/platform/host')>()), openExternal: vi.fn(async (u: string) => { opened.push(u); }) }));

import UiRecorder from '@/components/UiRecorder';

const URL_ = 'https://example.com/shop';
let root: Root | null = null; let el: HTMLDivElement;
type G = typeof globalThis & { __TAURI_INTERNALS__?: unknown; __DEVVY_HOST__?: unknown };
const g = globalThis as G;

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => { tauri.invoke.mockClear(); tauri.handlers = {}; opened.length = 0; });
afterEach(() => {
  act(() => root?.unmount()); root = null; el?.remove();
  delete g.__TAURI_INTERNALS__; delete g.__DEVVY_HOST__;
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

function Host() {
  const [tabs, setTabs] = useState([{ tabId: 't', data: { url: URL_ } }]);
  return createElement(UiRecorder, { tab: tabs[0], setTabs, editorTheme: 'vs' });
}
const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); };
/** Mount, and let the cross-origin page "load": the frame cannot be read, so the screen offers the other ways. */
async function mount() {
  el = document.createElement('div'); document.body.appendChild(el);
  root = createRoot(el);
  act(() => root!.render(createElement(Tooltip.Provider, null, createElement(Host))));
  const frame = el.querySelector('iframe')!;
  // As a browser does for a page of another origin: the frame's window cannot be read.
  Object.defineProperty(frame, 'contentWindow', { configurable: true, get: () => ({ get document() { throw new DOMException('Blocked a frame', 'SecurityError'); } }) });
  act(() => { frame.dispatchEvent(new Event('load')); });
  await settle();
  return el;
}
const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
const press = async (text: string) => { const b = button(text); expect(b, text).toBeTruthy(); act(() => b!.click()); await settle(); };
/** No engine, unless a test gives one. */
const noEngine = () => vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));

describe('UI Recorder on each platform', () => {
  it('desktop app: records in a recorder window, steps come back, closing the window ends it', async () => {
    g.__TAURI_INTERNALS__ = {};
    noEngine();
    await mount();
    expect(el.textContent).toContain('Record in a recorder window');
    expect(button('Open window')).toBeUndefined();
    await press('Record in a recorder window');
    expect(tauri.invoke).toHaveBeenCalledWith('recorder_open', { url: URL_, script: expect.stringContaining("invoke('recorder_event'") });
    expect(el.textContent).toContain('Recording in the recorder window');
    act(() => {
      tauri.handlers['recorder://event']({ payload: { label: 'ui-recorder-1', event: { kind: 'step', step: { type: 'url', url: URL_, at: 1 } } } });
      tauri.handlers['recorder://event']({ payload: { label: 'ui-recorder-1', event: { kind: 'step', step: { type: 'click', at: 2, locator: { tag: 'button', css: '#buy', id: 'buy', role: 'button', name: 'Buy' } } } } });
      // Another window's steps, and a step that is not one, are ignored.
      tauri.handlers['recorder://event']({ payload: { label: 'ui-recorder-9', event: { kind: 'step', step: { type: 'click', at: 3, locator: { tag: 'a', css: 'a' } } } } });
      tauri.handlers['recorder://event']({ payload: { label: 'ui-recorder-1', event: { kind: 'step', step: { type: 'eval', at: 4 } } } });
    });
    expect(el.textContent).toContain('Click button "Buy"');
    expect(el.textContent).not.toContain('Click a');
    act(() => tauri.handlers['recorder://closed']({ payload: 'ui-recorder-1' }));
    await settle();
    expect(el.textContent).not.toContain('Recording in the recorder window');
    expect(el.querySelector('[data-testid=code]')!.textContent).toContain("await page.locator('#buy').click();");
  });

  it('desktop app: Stop in the app closes the recorder window', async () => {
    g.__TAURI_INTERNALS__ = {};
    noEngine();
    await mount();
    await press('Record in a window'); // the toolbar's Record
    expect(tauri.invoke).toHaveBeenCalledWith('recorder_open', expect.anything());
    await press('Stop');
    expect(tauri.invoke).toHaveBeenCalledWith('recorder_close', { label: 'ui-recorder-1' });
  });

  it('VS Code: opens the page in the browser through the editor, never window.open', async () => {
    g.__DEVVY_HOST__ = { kind: 'vscode', view: 'panel' };
    noEngine();
    const open = vi.spyOn(window, 'open');
    await mount();
    await press('Open in browser');
    expect(opened).toEqual([URL_]);
    expect(open).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Paste steps');
    await press('Paste steps');
    const area = el.querySelector('textarea')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    act(() => { setter.call(area, JSON.stringify([{ type: 'click', at: 1, locator: { tag: 'button', css: '#ok', name: 'OK', role: 'button' } }])); area.dispatchEvent(new Event('input', { bubbles: true })); });
    await press('Import steps');
    expect(el.textContent).toContain('Click button "OK"');
  });

  it('web: opens a browser window, and says so when the browser blocks it', async () => {
    noEngine();
    const win = { close() {} } as unknown as Window;
    const open = vi.spyOn(window, 'open').mockReturnValueOnce(win).mockReturnValueOnce(null);
    await mount();
    expect(el.textContent).toContain('desktop app records any site');
    await press('Open window');
    expect(open).toHaveBeenCalledWith(URL_, 'devvy-recorder', expect.any(String));
    expect(el.textContent).toContain('opened');
    await press('Open window');
    expect(el.textContent).toContain('Allow pop-ups');
    expect(tauri.invoke).not.toHaveBeenCalled();
  });

  it('with the engine: records with Playwright and imports the script it wrote', async () => {
    g.__TAURI_INTERNALS__ = {};
    const script = "const page = await context.newPage();\n  await page.goto('https://example.com/shop');\n  await page.getByRole('button', { name: 'Add to cart' }).click();\n";
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string, init?: RequestInit) => {
      const path = new URL(u).pathname; calls.push(`${init?.method ?? 'GET'} ${path}`);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (path.endsWith('/codegen/check')) return json({ node: true, hint: '' });
      if (path.endsWith('/exec/codegen')) { expect(JSON.parse(String(init?.body))).toEqual({ url: URL_ }); return json({ id: 'abc' }); }
      if (path.endsWith('/codegen/abc')) return json({ state: 'done', script, error: '', hint: '' });
      return new Response('{}', { status: 404 });
    }));
    await mount();
    await press('Record with Playwright');
    expect(el.textContent).toContain('Recording in the Playwright window');
    await act(async () => { await new Promise((r) => setTimeout(r, 1100)); });
    await settle();
    expect(calls).toContain('POST /api/studio/exec/codegen');
    expect(el.textContent).toContain('Click button "Add to cart"');
    expect(el.querySelector('[data-testid=code]')!.textContent).toContain("await page.getByRole('button', { name: 'Add to cart' }).click();");
    expect(el.textContent).not.toContain('Recording in the Playwright window');
  });

  it('with the engine but no Node.js: says what to install', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ node: false, hint: 'Install Node.js 18 or later from https://nodejs.org' }), { status: 200 })));
    await mount();
    await press('Record with Playwright');
    expect(el.textContent).toContain('nodejs.org');
  });
});
