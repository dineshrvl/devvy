import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { SlideFrame, type DeckView } from './_pptxView';

const watchers: ((entries: { isIntersecting: boolean }[]) => void)[] = [];
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { vi.unstubAllGlobals(); watchers.length = 0; });

it('copies a slide into a thumbnail only once it comes near the view', () => {
  vi.stubGlobal('IntersectionObserver', class { constructor(cb: (e: { isIntersecting: boolean }[]) => void) { watchers.push(cb); } observe() {} disconnect() {} });
  const pages = Array.from({ length: 3 }, (_, i) => { const d = document.createElement('div'); d.textContent = `slide ${i + 1}`; d.style.width = '960px'; return d; });
  const deck = { status: 'ready', slides: [], rendered: { pages, dispose() {} }, inches: { w: 10, h: 5.625 }, px: { w: 960, h: 540 } } as unknown as DeckView;
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() => root.render(createElement('div', null, pages.map((_, i) => createElement(SlideFrame, { key: i, deck, index: i, width: 160 })))));
  // Nothing is copied while the thumbnails are off screen.
  expect(host.textContent).toBe('');
  expect(watchers).toHaveLength(3);
  act(() => watchers[1]([{ isIntersecting: true }]));
  expect(host.textContent).toBe('slide 2');
  act(() => root.unmount());
});
