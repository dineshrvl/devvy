/**
 * Real-file behaviour of the data screens, with the file service (~/platform/files) mocked:
 * Code Compare sides open from and save back to files, Data Generator and the JSON
 * comparison screens save their output through the Save dialog.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';
import type { ToolViewProps } from '~/core/types';
import { useStore } from '~/state/store';
import * as files from '~/platform/files';
import data from './data';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('~/platform/files', async (original) => ({
  ...(await original<typeof import('~/platform/files')>()),
  openFile: vi.fn(), saveFile: vi.fn(), saveFileAs: vi.fn(), saveSupport: vi.fn(() => 'in-place'),
}));

// A stand-in diff editor that reports edits and focus the way Monaco does.
const side = () => ({ value: '', change: null as null | (() => void), focus: null as null | (() => void) });
const fake = { original: side(), modified: side() };
const half = (s: ReturnType<typeof side>) => ({
  getValue: () => s.value,
  onDidChangeModelContent: (cb: () => void) => { s.change = cb; },
  onDidFocusEditorText: (cb: () => void) => { s.focus = cb; },
});
vi.mock('@monaco-editor/react', async () => {
  const React = await import('react');
  const Stub = (p: { value?: string }) => React.createElement('textarea', { 'data-testid': 'editor', readOnly: true, value: p.value ?? '' });
  const Diff = (p: { original?: string; modified?: string; onMount?: (e: unknown) => void }) => {
    React.useEffect(() => { p.onMount?.({ getOriginalEditor: () => half(fake.original), getModifiedEditor: () => half(fake.modified), getLineChanges: () => [], onDidUpdateDiff: () => {} }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return React.createElement('div', { 'data-testid': 'diff', 'data-original': p.original ?? '', 'data-modified': p.modified ?? '' });
  };
  return { default: Stub, Editor: Stub, DiffEditor: Diff, loader: { config: () => {} }, useMonaco: () => null };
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

const openFile = vi.mocked(files.openFile), saveFile = vi.mocked(files.saveFile), saveFileAs = vi.mocked(files.saveFileAs);
const opened = (name: string, text: string): files.OpenedFile => ({ ref: { name, handle: `h:${name}`, writable: true }, bytes: new TextEncoder().encode(text), file: new File([text], name) });

let root: Root | null = null;
let host: HTMLElement;
async function mount(id: string, tabId: string) {
  const s = data.find((x) => x.id === id)!;
  const View = (await (s.view ?? s.modes![0].view)!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  useStore.setState({ activeTabId: tabId });
  await act(async () => { root!.render(createElement(TooltipP.Provider, null, createElement(View, { tabId, fullscreen: false }))); });
  await wait(30);
}
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const byLabel = (label: string) => host.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
const byText = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
const click = async (b: HTMLElement) => { await act(async () => { b.click(); }); await wait(10); };
const pane = (s: 'left' | 'right') => host.querySelector(`[data-side="${s}"]`)!;
const diff = () => host.querySelector('[data-testid="diff"]') as HTMLElement;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).Worker = FakeWorker;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(files.saveSupport).mockReturnValue('in-place');
  saveFile.mockImplementation(async (ref) => ref ?? null);
  saveFileAs.mockImplementation(async (name) => ({ name, handle: `h:${name}`, writable: true }));
  fake.original = side(); fake.modified = side();
});
afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null; posted.length = 0; lastWorker = null;
  localStorage.clear();
});

describe('Code Compare files', () => {
  it('opens a file on one side, marks edits as unsaved and saves back to that file', async () => {
    await mount('code-compare', 'cc1');
    expect(pane('left').querySelector('[data-testid="doc-name"]')!.textContent).toBe('left.txt');

    openFile.mockResolvedValueOnce(opened('a.js', 'const a = 1;\n'));
    await click(byLabel('Open a file on the left'));
    expect(openFile).toHaveBeenCalledWith([]);
    expect(diff().dataset.original).toBe('const a = 1;\n');
    expect(diff().dataset.modified).toBe('');
    expect(pane('left').querySelector('[data-testid="doc-name"]')!.textContent).toBe('a.js');
    expect(pane('right').querySelector('[data-testid="doc-name"]')!.textContent).toBe('right.txt');
    expect(pane('left').querySelector('[data-testid="doc-dirty"]')).toBeNull();

    // the user types on the left
    fake.original.value = 'const a = 2;\n';
    await act(async () => { fake.original.change!(); });
    expect(diff().dataset.original).toBe('const a = 2;\n');
    expect(pane('left').querySelector('[data-testid="doc-dirty"]')).not.toBeNull();
    expect(pane('right').querySelector('[data-testid="doc-dirty"]')).toBeNull();

    await click(byLabel('Save the left side to its file'));
    expect(saveFile).toHaveBeenCalledTimes(1);
    expect(saveFile.mock.calls[0][0]).toMatchObject({ name: 'a.js', handle: 'h:a.js' });
    expect(saveFile.mock.calls[0][1]).toBe('const a = 2;\n');
    expect(pane('left').querySelector('[data-testid="doc-dirty"]')).toBeNull();
  });

  it('Ctrl+S saves only the side that has focus', async () => {
    await mount('code-compare', 'cc2');
    openFile.mockResolvedValueOnce(opened('a.js', 'A'));
    await click(byLabel('Open a file on the left'));
    openFile.mockResolvedValueOnce(opened('b.js', 'B'));
    await click(byLabel('Open a file on the right'));
    expect(diff().dataset.modified).toBe('B');

    const ctrlS = () => act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 10)); });
    await act(async () => { fake.original.focus!(); });
    await ctrlS();
    expect(saveFile).toHaveBeenCalledTimes(1);
    expect(saveFile.mock.calls[0][0]).toMatchObject({ name: 'a.js' });
    expect(saveFile.mock.calls[0][1]).toBe('A');

    await act(async () => { fake.modified.focus!(); });
    await ctrlS();
    expect(saveFile).toHaveBeenCalledTimes(2);
    expect(saveFile.mock.calls[1][0]).toMatchObject({ name: 'b.js' });
    expect(saveFile.mock.calls[1][1]).toBe('B');
  });

  it('saves the unified diff through the Save dialog as a patch file', async () => {
    await mount('code-compare', 'cc3');
    openFile.mockResolvedValueOnce(opened('a.js', 'one\n'));
    await click(byLabel('Open a file on the left'));
    openFile.mockResolvedValueOnce(opened('a.js', 'two\n'));
    await click(byLabel('Open a file on the right'));
    await click(byText('Unified diff'));
    await wait(50);
    await click(byLabel('Save As'));
    expect(saveFileAs).toHaveBeenCalledTimes(1);
    const [name, text, types] = saveFileAs.mock.calls[0];
    expect(name).toBe('a.js.patch');
    expect(text).toContain('-one');
    expect(text).toContain('+two');
    expect(types![0].extensions).toEqual(['patch', 'diff']);
  });

  it('says Download where the browser cannot write files', async () => {
    vi.mocked(files.saveSupport).mockReturnValue('download');
    await mount('code-compare', 'cc4');
    expect(byLabel('Download the left side')).not.toBeNull();
    expect(byLabel('Save the left side as a new file')).toBeNull();
  });
});

describe('Data Generator files', () => {
  const finish = async () => {
    await wait(450);
    const msg = posted.find((m) => m.type === 'generate');
    const blob = new Blob(['[{"id":1}]']);
    await act(async () => { lastWorker.onmessage({ data: { type: 'done', id: posted.filter((m) => m.type === 'generate').at(-1).id, blob, preview: '[{"id":1}]', previewRows: 1, previewFormat: msg.format, rows: 100, bytes: 10, columns: ['id'], elapsed: 5 } }); });
    return blob;
  };

  it('saves the generated output with Save As, named after the table and typed by format', async () => {
    await mount('data-generator', 'dg1');
    const blob = await finish();
    await click(byText('Save As'));
    expect(saveFileAs).toHaveBeenCalledTimes(1);
    expect(saveFileAs.mock.calls[0][0]).toBe('users.json');
    expect(saveFileAs.mock.calls[0][1]).toBe(blob);
    expect(saveFileAs.mock.calls[0][2]).toEqual([files.FILE_TYPES.json]);
  });

  it('uses the SQL file type for SQL output and Download where files cannot be written', async () => {
    vi.mocked(files.saveSupport).mockReturnValue('download');
    localStorage.setItem('devvy:legacy:dg2', JSON.stringify({ tabId: 'dg2', id: 'data-generator', name: 'Data Generator', data: { format: 'sql', fopts: { table: 'orders' } } }));
    await mount('data-generator', 'dg2');
    await finish();
    await click(byText('Download'));
    expect(saveFileAs.mock.calls[0][0]).toBe('orders.sql');
    expect(saveFileAs.mock.calls[0][2]![0].extensions).toEqual(['sql']);
  });

  it('saves the field template to a file and opens it again', async () => {
    await mount('data-generator', 'dg3');
    await click(byText('Save template as'));
    const [name, text, types] = saveFileAs.mock.calls[0];
    expect(name).toBe('fields.datagen.json');
    expect(types).toEqual([files.FILE_TYPES.json]);
    const saved = JSON.parse(text as string);
    expect(saved.fields.length).toBeGreaterThan(5);

    const mine = { name: 'Two fields', fields: [{ name: 'code', type: 'uuid', opts: {}, nullPct: 0 }, { name: 'qty', type: 'int', opts: { min: 1, max: 3 }, nullPct: 0 }] };
    openFile.mockResolvedValueOnce(opened('two.datagen.json', JSON.stringify(mine)));
    await click(byText('Open template'));
    expect(openFile).toHaveBeenCalledWith([files.FILE_TYPES.json]);
    expect(host.textContent).toContain('2 fields');
    expect((host.querySelector('input[placeholder="Template name"]') as HTMLInputElement).value).toBe('Two fields');
    expect([...host.querySelectorAll('input[aria-label="Field name"]')].map((i) => (i as HTMLInputElement).value)).toEqual(['code', 'qty']);

    openFile.mockResolvedValueOnce(opened('bad.json', '{"nope":1}'));
    await click(byText('Open template'));
    expect(host.textContent).toContain('2 fields'); // a file that is not a template changes nothing
  });
});

describe('JSON Compare files', () => {
  it('opens each side through the file service and saves the report through the Save dialog', async () => {
    await mount('json-compare', 'jc1');
    openFile.mockResolvedValueOnce(opened('left.json', '{"a":1}'));
    await click(host.querySelectorAll('button[aria-label="Open a file"]')[0] as HTMLElement);
    openFile.mockResolvedValueOnce(opened('right.json', '{"a":2}'));
    await click(host.querySelectorAll('button[aria-label="Open a file"]')[1] as HTMLElement);
    expect(openFile).toHaveBeenCalledTimes(2);
    expect([...host.querySelectorAll('textarea')].map((t) => t.value)).toEqual(['{"a":1}', '{"a":2}']);
    await wait(450);
    const msg = posted.find((m) => m.type === 'compare');
    expect(msg).toMatchObject({ left: '{"a":1}', right: '{"a":2}' });
    await act(async () => {
      lastWorker.onmessage({ data: { type: 'result', id: msg.id, payload: {
        summary: { added: 0, removed: 0, changed: 1, moved: 0, total: 1 }, byField: [], fieldCount: 0, keys: {}, truncated: false,
        rows: [{ i: 0, op: 'changed', label: '$.a', field: '$.a', l: '1', r: '2', ll: 2, rl: 2, lp: 0, rp: 0 }], rowsCapped: false,
        leftView: '{}', rightView: '{}', viewSkipped: false, sizes: { left: 7, right: 7 }, elapsed: 1 } } });
    });
    await click(byText('JSON Patch'));
    const exp = posted.find((m) => m.type === 'export');
    await act(async () => { lastWorker.onmessage({ data: { type: 'export', id: exp.id, format: 'patch', text: '[]' } }); });
    await click(byLabel('Save As'));
    expect(saveFileAs).toHaveBeenCalledWith('json-compare.patch.json', '[]', [files.FILE_TYPES.json]);
  });
});
