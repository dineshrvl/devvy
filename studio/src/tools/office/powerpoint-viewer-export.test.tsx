import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import PptxViewerView from './_PptxViewerView';
import { makeDeck } from './_pptxTestkit';

// The slides cannot be drawn on this device: picture export must say so instead of doing nothing.
vi.mock('./_pptxPdf', () => ({ renderSlides: async () => { throw new Error('no canvas here'); } }));

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); });
const button = (label: RegExp) => [...host.querySelectorAll('button')].find((b) => label.test(b.getAttribute('aria-label') ?? '') || label.test(b.textContent ?? ''));

it('the viewer disables PNG and JPG and says why when the slides could not be drawn', async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(Tooltip.Provider, null, createElement(PptxViewerView as never, { tabId: 't', fullscreen: false }))));
  const file = await makeDeck();
  const ev = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { files: [file], items: [], types: ['Files'] } });
  await act(async () => { host.firstElementChild!.dispatchEvent(ev); });
  for (let k = 0; k < 50 && !host.textContent?.includes('1 / '); k++) await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
  expect(host.textContent).toContain('1 / 4');
  expect(button(/^PNG$/)!.disabled).toBe(true);
  expect(button(/^JPG$/)!.disabled).toBe(true);
  expect(button(/^PNG$/)!.title).toMatch(/no canvas here.*cannot be saved as pictures/);
  expect(host.textContent).toContain('PNG and JPG are not available');
  expect(button(/^PDF$/)!.disabled).toBe(false);
});
