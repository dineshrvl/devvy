/**
 * SheetVue with a stand-in for the Luckysheet grid and the file service mocked: what it hands
 * the grid, what it writes to files, how tabs share the one grid, and draft restore.
 * The grid itself (editing, formula evaluation, rendering) can only be checked in a browser.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as XLSX from 'xlsx';
import type { ToolViewProps } from '~/core/types';
import { useStore } from '~/state/store';
import * as files from '~/platform/files';
import { _resetDraftsForTests, draftId, getDraft, putDraft } from '@/lib/drafts';
import { seedLegacyTab } from '@/tabState';
import { toGrid, emptySheet } from '@/sheet/model';
import sheetTools from './office';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('~/platform/files', async (original) => ({
  ...(await original<typeof import('~/platform/files')>()),
  openFile: vi.fn(), saveFile: vi.fn(), saveFileAs: vi.fn(), saveSupport: vi.fn(() => 'in-place'),
}));
const openFile = vi.mocked(files.openFile); const saveFile = vi.mocked(files.saveFile); const saveFileAs = vi.mocked(files.saveFileAs);

// The one grid of the page: remembers what it was created with, like the real engine.
// Like the real engine it copies what it is given and works on a full 2D `data` grid per sheet
// (leaving the sparse `celldata` it was loaded from behind, stale).
let held: any = null;
function asGrid(sheet: any) {
  const copy = structuredClone(sheet);
  if (!Array.isArray(copy.data) || !copy.data.length) {
    const rows = Math.max(4, ...(copy.celldata ?? []).map((x: any) => x.r + 1)); const cols = Math.max(3, ...(copy.celldata ?? []).map((x: any) => x.c + 1));
    copy.data = Array.from({ length: rows }, () => new Array(cols).fill(null));
    for (const x of copy.celldata ?? []) copy.data[x.r][x.c] = x.v;
  }
  return { ...copy, load: '1', visibledatarow: [20, 40] };
}
const grid = {
  create: vi.fn((o: any) => { held = { hook: o.hook, sheets: o.data.map(asGrid) }; }), destroy: vi.fn(() => { held = null; }), resize: vi.fn(), exitEditMode: vi.fn(),
  getAllSheets: vi.fn((): any[] => (held ? held.sheets : [])),
};
const lastCreate = () => grid.create.mock.calls[grid.create.mock.calls.length - 1][0];
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

const mounted: { root: Root; host: HTMLElement }[] = [];
let View: ComponentType<ToolViewProps>;
async function mount(tabId: string) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const before = grid.create.mock.calls.length;
  await act(async () => { root.render(createElement(View, { tabId, fullscreen: false })); });
  // The engine module is loaded on demand: give the tab on screen time to draw its grid.
  for (let i = 0; i < 100 && useStore.getState().activeTabId === tabId && grid.create.mock.calls.length === before; i++) await wait(20);
  await wait(30);
  const m = { root, host };
  mounted.push(m);
  return m;
}
async function unmount(m: { root: Root; host: HTMLElement }) {
  await act(async () => { m.root.unmount(); });
  m.host.remove();
  mounted.splice(mounted.indexOf(m), 1);
}
const tabs = (...ids: string[]) => ids.map((id) => ({ id, toolId: 'sheet-vue', entry: 'sheet-vue', values: {} }));
const show = async (ids: string[], activeId: string) => { await act(async () => { useStore.setState({ tabs: tabs(...ids) as any, activeTabId: activeId }); }); await wait(60); };

function xlsxBytes(): Uint8Array {
  const ws = XLSX.utils.aoa_to_sheet([[1, 'a,b'], [2, null], [null, null], ['Total', null]]);
  ws.A3 = { t: 'n', v: 3, f: 'SUM(A1:A2)' };
  ws['!merges'] = [{ s: { r: 3, c: 0 }, e: { r: 3, c: 1 } }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Numbers');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
}
const opened = (name: string, bytes: Uint8Array, writable = true) => ({ ref: { name, handle: writable ? { h: name } : undefined, writable }, bytes, file: new File([bytes as BlobPart], name) });
const button = (host: ParentNode, label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
const click = async (el: Element | null | undefined) => { expect(el, 'element to click').toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(20); };
const cellOf = (sheet: any, r: number, c: number) => (Array.isArray(sheet.data) && sheet.data.length ? sheet.data[r]?.[c] : sheet.celldata.find((x: any) => x.r === r && x.c === c)?.v);
/** Make an edit the way the grid reports one. */
async function edit(fn: (sheets: any[]) => void) {
  await wait(950); // the screen ignores the grid's own start-up events
  fn(held.sheets);
  await act(async () => { held.hook.updated(); });
  await wait(20);
}

beforeAll(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (window as any).luckysheet = grid;
  View = (await sheetTools[0].view!()).default as ComponentType<ToolViewProps>;
});
beforeEach(async () => {
  vi.clearAllMocks(); localStorage.clear(); _resetDraftsForTests(); held = null;
  vi.mocked(files.saveSupport).mockReturnValue('in-place');
  saveFile.mockImplementation(async (ref) => ref ?? { name: 'x', writable: true });
  saveFileAs.mockImplementation(async (name) => ({ name, handle: { h: name }, writable: true }));
  const { _sessions } = await import('@/tools/SheetVue');
  _sessions.clear();
  for (const id of ['A', 'B']) seedLegacyTab({ tabId: id, id: 'sheet-vue', name: 'SheetVue', data: {} });
  localStorage.clear();
  useStore.setState({ tabs: tabs('A') as any, activeTabId: 'A' });
});
afterEach(async () => { for (const m of [...mounted]) await unmount(m); document.body.querySelectorAll('[role=alertdialog]').forEach((n) => n.remove()); });

describe('SheetVue', () => {
  it('starts with an empty workbook in its own container, formulas recalculated on load', async () => {
    const { host } = await mount('A');
    expect(grid.create).toHaveBeenCalledTimes(1);
    const o = lastCreate();
    expect(o.container).toBe('luckysheet-A');
    expect(host.querySelector(`#${o.container}`)).not.toBeNull();
    expect(o.forceCalculation).toBe(true);
    expect(o.plugins).toEqual([]);
    expect(o.showtoolbarConfig).toMatchObject({ pivotTable: true, sortAndFilter: true, conditionalFormat: true, dataVerification: true, findAndReplace: true, chart: false, print: false });
    expect(o.data).toHaveLength(1);
    expect(o.data[0].name).toBe('Sheet1');
    expect(typeof o.hook.updated).toBe('function');
    expect(host.querySelector('[data-testid=doc-name]')!.textContent).toBe('Untitled.xlsx');
    expect(host.querySelector('[data-testid=doc-dirty]')).toBeNull();
  });

  it('opens an .xlsx from disk and saves edits back to the same file as .xlsx', async () => {
    const { host } = await mount('A');
    openFile.mockResolvedValueOnce(opened('numbers.xlsx', xlsxBytes()));
    await click(button(host, 'Open'));
    expect(grid.create).toHaveBeenCalledTimes(2);
    const sheet = lastCreate().data[0];
    expect(lastCreate().title).toBe('numbers.xlsx');
    expect(sheet.name).toBe('Numbers');
    expect(cellOf(sheet, 0, 1).v).toBe('a,b');
    expect(cellOf(sheet, 2, 0)).toMatchObject({ v: 3, f: '=SUM(A1:A2)' });
    expect(sheet.config.merge).toEqual({ '3_0': { r: 3, c: 0, rs: 1, cs: 2 } });
    expect(host.querySelector('[data-testid=doc-name]')!.textContent).toBe('numbers.xlsx');
    expect(host.querySelector('[data-testid=doc-dirty]')).toBeNull();

    await edit((sheets) => { cellOf(sheets[0], 0, 0).v = 41; cellOf(sheets[0], 0, 0).m = '41'; });
    expect(host.querySelector('[data-testid=doc-dirty]')).not.toBeNull();

    // Ctrl+S
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true })); });
    await wait(30);
    expect(grid.exitEditMode).toHaveBeenCalled();
    expect(saveFile).toHaveBeenCalledTimes(1);
    const [ref, data, types, suggested] = saveFile.mock.calls[0];
    expect(ref).toMatchObject({ name: 'numbers.xlsx', writable: true });
    expect(types).toEqual([files.FILE_TYPES.excel]);
    expect(suggested).toBe('numbers.xlsx');
    const back = XLSX.read(data as Uint8Array, { type: 'array', cellFormula: true });
    expect(back.Sheets.Numbers.A1.v).toBe(41);
    expect(back.Sheets.Numbers.A3.f).toBe('SUM(A1:A2)');
    expect(back.Sheets.Numbers['!merges']).toEqual([{ s: { r: 3, c: 0 }, e: { r: 3, c: 1 } }]);
    expect(host.querySelector('[data-testid=doc-dirty]')).toBeNull();
  });

  it('saves a CSV back as CSV with the delimiter it was opened with', async () => {
    const { host } = await mount('A');
    openFile.mockResolvedValueOnce(opened('people.csv', new TextEncoder().encode('name;qty\nAnn;1.50\n"Smith; J";007\n')));
    await click(button(host, 'Open'));
    expect(host.querySelector('[data-testid=sheet-notes]')!.textContent).toMatch(/2 columns, split on semicolon \(detected\)/);
    await edit((sheets) => { cellOf(sheets[0], 1, 0).v = 'Anna'; cellOf(sheets[0], 1, 0).m = 'Anna'; });
    await click(host.querySelector('[data-testid=sheet-save]'));
    expect(saveFile).toHaveBeenCalledTimes(1);
    expect(saveFile.mock.calls[0][1]).toBe('name;qty\nAnna;1.50\n"Smith; J";007');
    expect(saveFile.mock.calls[0][2]).toEqual([files.FILE_TYPES.csv]);
  });

  it('Save As writes the chosen format and the tab then follows the new file', async () => {
    const { host } = await mount('A');
    openFile.mockResolvedValueOnce(opened('people.csv', new TextEncoder().encode('id,name\n1,Ann\n')));
    await click(button(host, 'Open'));
    await click(host.querySelector('[data-testid=sheet-saveas]'));
    expect([...host.querySelectorAll('[role=menuitem]')].map((b) => b.textContent)).toEqual(['Excel workbook (.xlsx)', 'CSV, active sheet (.csv)', 'TSV, active sheet (.tsv)', 'JSON (.json)']);
    await click(host.querySelector('[data-testid=saveas-json]'));
    expect(saveFileAs).toHaveBeenCalledTimes(1);
    expect(saveFileAs.mock.calls[0][0]).toBe('people.json');
    expect(JSON.parse(saveFileAs.mock.calls[0][1] as string)).toEqual([{ id: 1, name: 'Ann' }]);
    expect(saveFileAs.mock.calls[0][2]).toEqual([files.FILE_TYPES.json]);
    expect(host.querySelector('[data-testid=doc-name]')!.textContent).toBe('people.json');

    await click(host.querySelector('[data-testid=sheet-saveas]'));
    await click(host.querySelector('[data-testid=saveas-xlsx]'));
    expect(saveFileAs.mock.calls[1][0]).toBe('people.xlsx');
    expect(XLSX.read(saveFileAs.mock.calls[1][1] as Uint8Array, { type: 'array' }).Sheets.people.B2.v).toBe('Ann');
    // Save now writes .xlsx to the new file
    await click(host.querySelector('[data-testid=sheet-save]'));
    expect(saveFile.mock.calls[0][0]).toMatchObject({ name: 'people.xlsx' });
    expect(saveFile.mock.calls[0][1]).toBeInstanceOf(Uint8Array);
  });

  it('saves a format it cannot write back (.xls) as a new .xlsx', async () => {
    const { host } = await mount('A');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[1, 2]]), 'Old');
    openFile.mockResolvedValueOnce(opened('old.xls', new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xls' }))));
    await click(button(host, 'Open'));
    expect(host.querySelector('[data-testid=sheet-notes]')!.textContent).toMatch(/cannot be written back/);
    await click(host.querySelector('[data-testid=sheet-save]'));
    expect(saveFile).not.toHaveBeenCalled();
    expect(saveFileAs.mock.calls[0][0]).toBe('old.xlsx');
  });

  it('says Download where the platform cannot write files', async () => {
    vi.mocked(files.saveSupport).mockReturnValue('download');
    const { host } = await mount('A');
    expect(host.querySelector('[data-testid=sheet-save]')!.textContent).toBe('Download');
    expect(host.querySelector('[data-testid=sheet-saveas]')!.textContent).toBe('Download as');
  });

  it('exports through the file service', async () => {
    const { host } = await mount('A');
    openFile.mockResolvedValueOnce(opened('t.csv', new TextEncoder().encode('a,b\n1,"x,y"\n')));
    await click(button(host, 'Open'));
    for (const id of ['export-csv', 'export-tsv', 'export-json-rows', 'export-xlsx']) { await click(host.querySelector('[data-testid=sheet-export]')); await click(host.querySelector(`[data-testid=${id}]`)); }
    expect(saveFileAs.mock.calls.map((c) => c[0])).toEqual(['t.csv', 't.tsv', 't.json', 't.xlsx']);
    expect(saveFileAs.mock.calls[0][1]).toBe('﻿a,b\r\n1,"x,y"');
    expect(saveFileAs.mock.calls[1][1]).toBe('a\tb\r\n1\tx,y');
    expect(JSON.parse(saveFileAs.mock.calls[2][1] as string)).toEqual([['a', 'b'], [1, 'x,y']]);
    // an export does not change which file the tab saves to
    expect(host.querySelector('[data-testid=doc-name]')!.textContent).toBe('t.csv');
  });

  it('asks before replacing a workbook with unsaved changes', async () => {
    const { host } = await mount('A');
    await edit((sheets) => { sheets[0].data[0][0] = { v: 'work', m: 'work' }; });
    openFile.mockResolvedValue(opened('numbers.xlsx', xlsxBytes()));
    await click(button(host, 'Open'));
    const dialog = () => document.body.querySelector('[role=alertdialog]');
    expect(dialog()!.textContent).toMatch(/Replace Untitled\.xlsx with numbers\.xlsx\?/);
    await click(button(dialog()!, 'Cancel'));
    expect(grid.create).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid=doc-name]')!.textContent).toBe('Untitled.xlsx');
    await click(button(host, 'Open'));
    await click(button(dialog()!, 'Discard changes'));
    expect(lastCreate().title).toBe('numbers.xlsx');
    expect(host.querySelector('[data-testid=doc-dirty]')).toBeNull();
  });

  it('keeps a draft in the drafts store and restores it after a reload, with the file to save back to', async () => {
    let m = await mount('A');
    openFile.mockResolvedValueOnce(opened('numbers.xlsx', xlsxBytes()));
    await click(button(m.host, 'Open'));
    await edit((sheets) => { cellOf(sheets[0], 0, 0).v = 99; });
    await wait(1350);
    const draft = await getDraft<any>(draftId('sheet', 'A'));
    expect(draft).toMatchObject({ name: 'numbers.xlsx', dirty: true, format: 'xlsx', ref: { name: 'numbers.xlsx', writable: true } });
    expect(cellOf(draft!.payload.sheets[0], 0, 0).v).toBe(99);
    expect(JSON.stringify(draft)).not.toContain('visibledatarow');
    expect(draft!.payload.sheets[0].data).toBeUndefined(); // stored sparse, not as the grid's padded rows

    // "reload": the page's memory is gone, the drafts store is not
    await unmount(m);
    (await import('@/tools/SheetVue'))._sessions.clear();
    grid.create.mockClear();
    m = await mount('A');
    const o = lastCreate();
    expect(o.title).toBe('numbers.xlsx');
    expect(cellOf(o.data[0], 0, 0).v).toBe(99);
    expect(cellOf(o.data[0], 2, 0).f).toBe('=SUM(A1:A2)');
    expect(m.host.querySelector('[data-testid=sheet-restored]')!.textContent).toMatch(/Unsaved changes to numbers\.xlsx/);
    expect(m.host.querySelector('[data-testid=doc-dirty]')).not.toBeNull();
    await click(m.host.querySelector('[data-testid=sheet-save]'));
    expect(saveFile.mock.calls[0][0]).toMatchObject({ name: 'numbers.xlsx', writable: true });
    expect((await getDraft<any>(draftId('sheet', 'A')))!.dirty).toBe(false);
    expect(m.host.querySelector('[data-testid=sheet-restored]')).toBeNull();
  });

  it('offers the unsaved draft of a closed tab in another SheetVue tab', async () => {
    const s = emptySheet('Lost');
    s.celldata = [{ r: 0, c: 0, v: { v: 'kept', m: 'kept' } }];
    await putDraft({ id: draftId('sheet', 'gone'), kind: 'sheet', tabId: 'gone', name: 'lost.xlsx', savedAt: Date.now(), dirty: true, ref: null, format: 'xlsx', payload: { sheets: [s] } });
    await putDraft({ id: draftId('sheet', 'clean'), kind: 'sheet', tabId: 'clean', name: 'clean.xlsx', savedAt: Date.now(), dirty: false, ref: null, format: 'xlsx', payload: { sheets: [s] } });
    const { host } = await mount('A');
    await wait(30);
    const banner = host.querySelector('[data-testid=draft-banner]')!;
    expect(banner.textContent).toMatch(/lost\.xlsx/);
    expect(host.querySelectorAll('[data-testid=draft-banner]')).toHaveLength(1);
    expect(await getDraft(draftId('sheet', 'clean'))).toBeNull();
    await click(button(banner, 'Restore'));
    expect(lastCreate().title).toBe('lost.xlsx');
    expect(toGrid(lastCreate().data[0])).toEqual([['kept']]);
    expect(host.querySelector('[data-testid=doc-dirty]')).not.toBeNull();
    expect(host.querySelector('[data-testid=draft-banner]')).toBeNull();
  });

  it('lets several tabs be open: the grid moves to the tab on screen and each keeps its workbook', async () => {
    await show(['A', 'B'], 'A');
    const a = await mount('A');
    const b = await mount('B');
    expect(grid.create).toHaveBeenCalledTimes(1);
    expect(lastCreate().container).toBe('luckysheet-A');
    expect(a.host.querySelector('#luckysheet-A')).not.toBeNull();
    expect(b.host.querySelector('#luckysheet-B')).not.toBeNull();
    await edit((sheets) => { sheets[0].data[0][0] = { v: 'from A', m: 'from A' }; });

    await show(['A', 'B'], 'B');
    expect(grid.destroy).toHaveBeenCalled();
    expect(lastCreate().container).toBe('luckysheet-B');
    expect(toGrid(lastCreate().data[0])).toEqual([]);
    await edit((sheets) => { sheets[0].data[1][1] = { v: 'from B', m: 'from B' }; });

    await show(['A', 'B'], 'A');
    expect(lastCreate().container).toBe('luckysheet-A');
    expect(toGrid(lastCreate().data[0])).toEqual([['from A']]);
    await show(['A', 'B'], 'B');
    expect(toGrid(lastCreate().data[0])).toEqual([[null, null], [null, 'from B']]);
    expect(a.host.querySelector('[data-testid=doc-dirty]')).not.toBeNull();
    expect(b.host.querySelector('[data-testid=doc-dirty]')).not.toBeNull();

    // Ctrl+S saves only the tab on screen
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true })); });
    await wait(30);
    expect(saveFile).toHaveBeenCalledTimes(1);
    expect(XLSX.read(saveFile.mock.calls[0][1] as Uint8Array, { type: 'array' }).Sheets.Sheet1.B2.v).toBe('from B');
    expect(b.host.querySelector('[data-testid=doc-dirty]')).toBeNull();
    expect(a.host.querySelector('[data-testid=doc-dirty]')).not.toBeNull();
  });

  it('opens what a v1 collection item stored in the tab state', async () => {
    seedLegacyTab({ tabId: 'A', id: 'sheet-vue', name: 'SheetVue', data: { fileName: 'saved.xlsx', sheetData: [{ name: 'Old', index: 0, order: 0, status: 1, config: {}, data: [[{ v: 5, m: '5' }, null]] }] } });
    await mount('A');
    expect(lastCreate().title).toBe('saved.xlsx');
    expect(lastCreate().data[0].data[0][0].v).toBe(5);
  });
});
