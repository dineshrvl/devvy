/** Mount test for CSV Studio: opens the sample, edits a cell, sorts, filters and undoes, all in jsdom. */
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import CsvStudioView from './_CsvStudioView';

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); localStorage.clear(); });
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 40)); }); };
const button = (label: RegExp) => [...host.querySelectorAll('button')].find((b) => label.test(b.getAttribute('aria-label') ?? '') || label.test(b.textContent ?? ''))!;
const click = (el: Element, init: MouseEventInit = {}) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init })); });
const cells = () => [...host.querySelectorAll('[role="gridcell"]')].map((c) => c.textContent);
const names = () => { const all = cells(); const out: string[] = []; for (let i = 1; i < all.length; i += 6) out.push(all[i]!); return out; };
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => { setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
}

it('opens, edits, sorts, filters and undoes', async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(Tooltip.Provider, null, createElement(CsvStudioView, { tabId: 't', fullscreen: false }))));
  expect(host.textContent).toContain('Open a CSV file');
  click(button(/^Sample$/));
  await settle();
  expect(host.textContent).toContain('8 rows · 6 columns · comma separated');
  expect(host.querySelectorAll('[role="columnheader"]')).toHaveLength(6);
  expect(names().slice(0, 2)).toEqual(['Ada Lovelace', 'Grace Hopper']);

  // Edit a cell, then undo it.
  const cell = [...host.querySelectorAll('[role="gridcell"]')][1];
  act(() => { cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
  const editor = host.querySelector<HTMLInputElement>('input[aria-label="Edit name"]')!;
  expect(editor.value).toBe('Ada Lovelace');
  type(editor, 'Augusta Ada King');
  act(() => { editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  expect(names()[0]).toBe('Augusta Ada King');
  click(button(/^Undo/));
  expect(names()[0]).toBe('Ada Lovelace');
  click(button(/^Redo/));
  expect(names()[0]).toBe('Augusta Ada King');
  click(button(/^Undo/));

  // Sort by department, then by salary as a second key.
  click(button(/^Sort by department/));
  click(button(/^Sort by salary/), { shiftKey: true });
  await settle(2);
  expect(names()).toEqual(['Ada Lovelace', 'Grace Hopper', 'Grace Hopper', 'Linus Torvalds', 'Margaret Hamilton', 'Tim Berners-Lee', 'Alan Turing', 'Katherine Johnson']);

  // The side panel shows the type and statistics of the picked column, and its top values filter the grid.
  expect(host.textContent).toContain('Column 2');
  click([...host.querySelectorAll('[role="columnheader"] button')].find((b) => b.textContent === 'department')!);
  await settle(2);
  expect(host.textContent).toContain('Most common');
  click([...host.querySelectorAll('aside button')].find((b) => /^Research/.test(b.textContent ?? ''))!);
  await settle(8);
  expect(host.textContent).toContain('2 of 8 rows');
  expect(names()).toEqual(['Alan Turing', 'Katherine Johnson']);

  // Remove the column; the filter on it goes too, and undo restores the column.
  click(button(/^Delete this column/));
  await settle(8);
  expect(host.querySelectorAll('[role="columnheader"]')).toHaveLength(5);
  expect(host.textContent).toContain('8 rows · 5 columns');
  click(button(/^Undo/));
  await settle(4);
  expect(host.querySelectorAll('[role="columnheader"]')).toHaveLength(6);
});

it('keeps the open table and its file when a dropped file cannot be read', async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(Tooltip.Provider, null, createElement(CsvStudioView, { tabId: 't', fullscreen: false }))));
  click(button(/^Sample$/));
  await settle();
  expect(host.textContent).toContain('8 rows · 6 columns');
  // An empty file has no rows: the sample stays open and is not now named (and saved) as the empty file.
  const ev = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { files: [new File([''], 'empty.csv', { type: 'text/csv' })], types: ['Files'] } });
  act(() => { host.querySelector('[role="grid"]')!.dispatchEvent(ev); });
  await settle();
  expect(host.textContent).toContain('8 rows · 6 columns');
  expect(host.textContent).not.toContain('empty.csv');
});

it('refuses a dropped binary file and keeps the open table', async () => {
  const { looksBinary } = await import('./_csv');
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  expect(looksBinary(png)).toBe(true);
  expect(looksBinary(new TextEncoder().encode('a,b\n1,"x\ty"\r\n'))).toBe(false);
  expect(looksBinary(new Uint8Array([0xff, 0xfe, 0x61, 0, 0x2c, 0]))).toBe(false); // UTF-16 text
  const { toast } = await import('sonner');
  const err = vi.spyOn(toast, 'error');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(Tooltip.Provider, null, createElement(CsvStudioView, { tabId: 't', fullscreen: false }))));
  click(button(/^Sample$/));
  await settle();
  const ev = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { files: [new File([png], 'photo.png', { type: 'image/png' })], types: ['Files'] } });
  act(() => { host.querySelector('[role="grid"]')!.dispatchEvent(ev); });
  await settle();
  expect(host.textContent).toContain('8 rows · 6 columns');
  expect(err).toHaveBeenCalledWith(expect.stringContaining('This looks like a binary file, not CSV/TSV text'));
});
