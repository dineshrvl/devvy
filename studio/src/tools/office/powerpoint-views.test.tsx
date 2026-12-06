/** Mount tests for the two PowerPoint custom views, and the registry entries that open them. */
import { afterEach, beforeAll, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import PptxViewerView from './_PptxViewerView';
import PptxSlidesView from './_PptxSlidesView';
import viewer from './powerpoint-viewer';
import organiser from './powerpoint-slides';
import { findEntry } from '~/core/registry';

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); });
function mount(view: unknown) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(Tooltip.Provider, null, createElement(view as never, { tabId: 't', fullscreen: false }))));
}
const button = (label: RegExp) => [...host.querySelectorAll('button')].find((b) => label.test(b.getAttribute('aria-label') ?? '') || label.test(b.textContent ?? ''));

it('the viewer starts empty with its controls disabled', () => {
  mount(PptxViewerView);
  expect(host.textContent).toContain('Open a presentation');
  expect(host.textContent).toContain('0 / 0');
  expect(button(/^Present$/)!.disabled).toBe(true);
  expect(button(/^PDF$/)!.disabled).toBe(true);
  expect(button(/Open a \.pptx file/)).toBeTruthy();
});

it('the organiser starts empty with nothing to save', () => {
  mount(PptxSlidesView);
  expect(host.textContent).toContain('Open a presentation to rearrange');
  expect(button(/^(Save|Download)$/)!.disabled).toBe(true);
  expect(button(/^Delete$/)!.disabled).toBe(true);
});

it('both screens and their aliases are found by search slugs and documented', () => {
  for (const t of [viewer, organiser]) {
    expect(t.category).toBe('office');
    expect(t.help?.summary).toBeTruthy();
    expect(t.help!.steps!.length).toBeGreaterThan(2);
    for (const a of [t.id, ...t.aliases!.map((x) => x.id)]) expect(findEntry(a)?.tool.id, a).toBe(t.id);
  }
  for (const slug of ['pptx-merge', 'markdown-to-pptx', 'pdf-to-pptx', 'pptx-compress-images']) expect(findEntry(slug)?.mode?.id).toBe(slug);
});
