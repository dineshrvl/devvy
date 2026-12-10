/**
 * Mounts the JSON diff, data and code compare screens inside the providers the app shell
 * gives them, and drives the comparison screen through a stand-in worker.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';
import type { ToolViewProps } from '~/core/types';
import data from './data';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string; original?: string; modified?: string }) => createElement('textarea', { 'data-testid': 'editor', readOnly: true, value: p.value ?? `${p.original ?? ''}|${p.modified ?? ''}` });
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});

const posted: any[] = [];
let lastWorker: any = null;
class FakeWorker {
  onmessage: ((e: { data: any }) => void) | null = null;
  onerror: unknown = null;
  constructor() { lastWorker = this; }
  postMessage(m: any) { posted.push(m); }
  terminate() {}
}

const MINE = ['smart-json-diff', 'json-compare', 'data-generator', 'data-compare', 'code-compare'];
const screens = data.filter((s) => MINE.includes(s.id));
let root: Root | null = null;
let host: HTMLElement | null = null;

async function mount(id: string, tabId = `t-${id}`) {
  const screen = screens.find((s) => s.id === id)!;
  const View = (await (screen.view ?? screen.modes![0].view)!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(TooltipP.Provider, null, createElement(View, { tabId, fullscreen: false }))); });
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  return host;
}
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).Worker = FakeWorker;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null; host = null; posted.length = 0; lastWorker = null;
  localStorage.clear();
});

describe('data screens', () => {
  it('covers the five screens of this slice', () => { expect(screens.map((s) => s.id).sort()).toEqual([...MINE].sort()); });

  it.each(MINE)('%s mounts with the v2 look', async (id) => {
    const el = await mount(id);
    const html = el.innerHTML;
    expect(el.querySelector('.devvy-legacy')).not.toBeNull();
    expect(el.querySelectorAll('button').length).toBeGreaterThan(2);
    // no v1 colours or CSS variables left
    expect(html).not.toMatch(/(bg|text|border)-(gray|slate|zinc|blue|green|red|yellow)-\d/);
    expect(html).not.toMatch(/var\(--(bg|text|border|accent|status)-/);
    expect(html).not.toContain('tool-header');
  });

  it('JSON Compare sends both sides and the options to the worker and shows the result', async () => {
    localStorage.setItem('devvy:legacy:cmp', JSON.stringify({ tabId: 'cmp', id: 'json-compare', name: 'JSON Compare', data: { left: '{"a":1}', right: '{"a":2}', options: { ignore: 'ts', tolerance: 0.5 } } }));
    const el = await mount('json-compare', 'cmp');
    await wait(500); // live comparison starts shortly after mount
    const msg = posted.find((m) => m.type === 'compare');
    expect(msg).toMatchObject({ left: '{"a":1}', right: '{"a":2}', options: { arrays: 'index', ignore: ['ts'], tolerance: 0.5 }, view: { align: false } });
    await act(async () => {
      lastWorker.onmessage({ data: { type: 'result', id: msg.id, payload: {
        summary: { added: 0, removed: 0, changed: 1, moved: 0, total: 1 }, byField: [{ field: '$.a', added: 0, removed: 0, changed: 1, moved: 0, total: 1 }], fieldCount: 1, keys: {},
        truncated: false, rows: [{ i: 0, op: 'changed', label: '$.a', field: '$.a', l: '1', r: '2', ll: 2, rl: 2, lp: 0, rp: 0 }], rowsCapped: false,
        leftView: '{\n  "a": 1\n}', rightView: '{\n  "a": 2\n}', viewSkipped: false, sizes: { left: 7, right: 7 }, elapsed: 3 } } });
    });
    expect(el.textContent).toContain('1 differences');
    expect(el.textContent).toContain('$.a');
    // asking for the patch goes to the worker; the answer is shown with Copy and Download
    const tab = [...el.querySelectorAll('button')].find((b) => b.textContent === 'JSON Patch')!;
    await act(async () => { tab.click(); });
    const exp = posted.find((m) => m.type === 'export');
    expect(exp).toMatchObject({ format: 'patch' });
    await act(async () => { lastWorker.onmessage({ data: { type: 'export', id: exp.id, format: 'patch', text: '[{"op":"replace","path":"/a","value":2}]' } }); });
    expect([...el.querySelectorAll('textarea')].some((t) => t.value.includes('"replace"'))).toBe(true);
    expect(el.querySelector('button[aria-label="Download"]')).not.toBeNull();
    expect(el.querySelector('button[aria-label="Copy"]')).not.toBeNull();
  });

  it('Smart JSON Diff defaults to matching by key with an aligned view', async () => {
    localStorage.setItem('devvy:legacy:sjd', JSON.stringify({ tabId: 'sjd', id: 'smart-json-diff', name: 'Smart JSON Diff', data: { left: '[{"id":1}]', right: '[{"id":1}]' } }));
    await mount('smart-json-diff', 'sjd');
    await wait(500);
    expect(posted.find((m) => m.type === 'compare')).toMatchObject({ options: { arrays: 'key', autoKey: true }, view: { align: true } });
  });

  it('Data Generator asks the worker for rows and does not store the output in the tab', async () => {
    const el = await mount('data-generator', 'gen');
    await wait(450);
    const msg = posted.find((m) => m.type === 'generate');
    expect(msg).toMatchObject({ mode: 'fields', count: 100, format: 'json', locale: 'en', seed: 123 });
    expect(msg.fields.length).toBeGreaterThan(5);
    await act(async () => { lastWorker.onmessage({ data: { type: 'done', id: msg.id, blob: new Blob(['[]']), preview: '[{"id":1}]', previewRows: 1, previewFormat: 'json', rows: 100, bytes: 2, columns: ['id'], elapsed: 5 } }); });
    expect(el.textContent).toContain('100 rows');
    await wait(500);
    const stored = JSON.parse(localStorage.getItem('devvy:legacy:gen')!);
    expect(stored.data.fields.length).toBe(msg.fields.length);
    expect(JSON.stringify(stored)).not.toContain('"preview"');
    expect(stored.data.output).toBeUndefined();
  });

  it('Data Generator gives field options a box of their own width, so they cannot run under "Null %"', async () => {
    const el = await mount('data-generator', 'gen-layout');
    const boxes = [...el.querySelectorAll('[data-role="field-options"]')];
    // The sample has options on some fields (Sequence: start, step, prefix) and none on others (first name).
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes.length).toBeLessThan(el.querySelectorAll('[aria-label="Field name"]').length);
    for (const b of boxes) { expect(b.className).toContain('min-w-[min(100%,20rem)]'); expect(b.className).not.toContain('min-w-0'); }
  });

  it('Data Compare has no Databases tab and says what it compares', async () => {
    const el = await mount('data-compare');
    expect(el.textContent).toContain('Open two files to compare');
    expect([...el.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Databases');
    expect([...el.querySelectorAll('button')].filter((b) => b.textContent === 'Paste')).toHaveLength(2);
    expect(el.textContent).toContain('Databases are not connected to');
  });

  it('Data Compare reads a table pasted onto a side', async () => {
    posted.length = 0;
    const el = await mount('data-compare', 'dc-paste');
    const left = el.querySelector('[aria-label^="Left table"]')!;
    const ev = new Event('paste', { bubbles: true, cancelable: true }) as any;
    ev.clipboardData = { files: [], getData: (t: string) => (t === 'text/plain' ? 'id\tname\n1\tAcme\n' : '') };
    await act(async () => { left.dispatchEvent(ev); });
    const msg = posted.find((m) => m.type === 'load');
    expect(msg).toMatchObject({ side: 'left' });
    expect(msg.file.name).toBe('pasted-left.tsv');
    expect(await msg.file.text()).toBe('id\tname\n1\tAcme\n');
  });

  it('a Data Compare tab saved on the old Databases tab opens on the comparison', async () => {
    localStorage.setItem('devvy:legacy:dc-old', JSON.stringify({ tabId: 'dc-old', id: 'data-compare', name: 'Data Compare', data: { source: 'connections' } }));
    const el = await mount('data-compare', 'dc-old');
    expect(el.textContent).toContain('Open two files to compare');
    expect(el.textContent).not.toContain('not available yet');
  });

  it('Code Compare shows what to set up when no repository is saved', async () => {
    const el = await mount('code-compare');
    const tab = [...el.querySelectorAll('button')].find((b) => b.textContent === 'One file from Git')!;
    await act(async () => { tab.click(); });
    expect(el.textContent).toContain('No Git repository is set up');
    expect(el.textContent).toContain('Open Connections');
    expect(el.textContent).toContain('Compares one file at two branches, tags or commits');
    expect(el.textContent).toContain('Bitbucket Server / Data Center is not supported');
  });
});
