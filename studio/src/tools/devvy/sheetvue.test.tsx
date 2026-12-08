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
import { unzipSync, strFromU8 } from 'fflate';
import sheetTools from './office';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
// jsdom has no canvas: the chart library is replaced by a stand-in that records what it is asked to draw.
const drawn: any[] = [];
vi.mock('echarts', () => ({ init: () => ({ setOption: (o: any) => { drawn.push(o); }, resize() {}, dispose() {}, getDataURL: () => 'data:image/png;base64,AAAA' }) }));
const htmlToPdf = vi.fn();
vi.mock('~/tools/_shared/pdf-export', () => ({ htmlToPdf: (...a: unknown[]) => htmlToPdf(...a) }));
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
  create: vi.fn((o: any) => {
    held = { hook: o.hook, sheets: o.data.map(asGrid) };
    // the engine's cell area, which the chart layer follows
    const host = document.getElementById(o.container);
    if (host && !host.querySelector('#luckysheet-cell-main')) { const cells = document.createElement('div'); cells.id = 'luckysheet-cell-main'; host.appendChild(cells); }
  }),
  destroy: vi.fn(() => { held = null; document.getElementById('luckysheet-cell-main')?.remove(); }), resize: vi.fn(), exitEditMode: vi.fn(),
  getAllSheets: vi.fn((): any[] => (held ? held.sheets : [])),
  // what the screen's own tools use: the selection, and writing cells back
  getRange: vi.fn((): any[] => (held?.selection ? [held.selection] : [])),
  setRangeValue: vi.fn((rows: any[][], o: { range: string }) => { const m = /^([A-Z]+)(\d+)/.exec(o.range)!; const r0 = Number(m[2]) - 1; const c0 = m[1].charCodeAt(0) - 65; rows.forEach((row, r) => row.forEach((v, c) => { (held.sheets[0].data[r0 + r] ??= [])[c0 + c] = v; })); }),
  setCellValue: vi.fn((r: number, c: number, v: any, o?: { order?: number }) => { const sheet = held.sheets[o?.order ?? 0]; (sheet.data[r] ??= [])[c] = typeof v === 'string' && v.startsWith('=') ? { f: v, v: null } : { v, m: String(v) }; }),
  refreshFormula: vi.fn(), scroll: vi.fn(), setSheetActive: vi.fn(), setRangeShow: vi.fn(), setRangeFilter: vi.fn(), setRangeFormat: vi.fn(),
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
    expect(saveFile.mock.calls[0][1]).toBe('name;qty\nAnna;1.50\n"Smith; J";007\n'); // the final line break is kept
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
    expect(saveFileAs.mock.calls[0][1]).toBe('﻿a,b\r\n1,"x,y"\r\n');
    expect(saveFileAs.mock.calls[1][1]).toBe('a\tb\r\n1\tx,y\r\n');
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
    // written a moment after the edit: wait for it rather than a fixed time
    await vi.waitFor(async () => { expect(cellOf((await getDraft<any>(draftId('sheet', 'A')))?.payload?.sheets?.[0] ?? { celldata: [] }, 0, 0)?.v).toBe(99); }, { timeout: 10_000, interval: 200 });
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

  describe('charts, print, names and data tools', () => {
    const tableBytes = () => {
      const ws = XLSX.utils.aoa_to_sheet([['Month', 'North', 'South'], ['Jan', 10, 20], ['Feb', 15, 18], ['Feb', 15, 18], ['Mar', 12, 25]]);
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Sales');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Note'], ['March total']]), 'Notes');
      return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
    };
    const dialog = (id: string) => document.querySelector(`[data-testid=${id}]`) as HTMLElement | null;
    const type = async (el: Element | null, value: string) => {
      expect(el, 'field').toBeTruthy();
      const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value); el!.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); });
    };
    async function openTable() {
      const m = await mount('A');
      openFile.mockResolvedValueOnce(opened('sales.xlsx', tableBytes()));
      await click(button(m.host, 'Open'));
      await wait(950);
      return m;
    }
    const menu = async (host: HTMLElement, id: string, item: string) => { await click(host.querySelector(`[data-testid=${id}]`)); await click(host.querySelector(`[data-testid=${item}]`)); };

    it('has no chart add-on to download: the chart tool is its own', async () => {
      const { host } = await mount('A');
      expect(host.textContent).not.toMatch(/add-on|Element UI|Vuex/);
      expect(host.querySelector('[data-testid=sheet-chart-insert]')).not.toBeNull();
      expect(lastCreate().plugins).toEqual([]);
      const engine = await import('@/sheet/engine');
      expect(Object.keys(engine)).not.toContain('enableCharts');
      expect(Object.keys(engine)).not.toContain('CHART_DEPENDENCIES');
    });

    it('inserts a chart from the selection, keeps it with the workbook, and writes it to .xlsx as a real chart', async () => {
      const { host } = await openTable();
      held.selection = { row: [0, 4], column: [0, 2] };
      await click(host.querySelector('[data-testid=sheet-chart-insert]'));
      expect(dialog('chart-dialog')).not.toBeNull();
      expect((dialog('chart-range') as HTMLInputElement).value).toBe('A1:C5');
      expect(dialog('chart-dialog')!.textContent).toContain('2 series, 4 points, series in columns.');
      await type(dialog('chart-type'), 'line');
      await type(dialog('chart-title'), 'Sales by month');
      await click(dialog('chart-save'));
      expect(dialog('chart-dialog')).toBeNull();
      expect(held.sheets[0].dvCharts).toMatchObject([{ type: 'line', range: 'A1:C5', title: 'Sales by month', width: 480, height: 300 }]);
      // the chart is drawn over the grid from the cells, and drawn again when they change
      await wait(800);
      expect(host.querySelectorAll('[data-testid=sheet-chart]')).toHaveLength(1);
      const last = () => drawn[drawn.length - 1];
      expect(last().series.map((x: any) => [x.type, x.name, x.data])).toEqual([['line', 'North', [10, 15, 15, 12]], ['line', 'South', [20, 18, 18, 25]]]);
      expect(last().xAxis.data).toEqual(['Jan', 'Feb', 'Feb', 'Mar']);
      const before = drawn.length;
      held.sheets[0].data[1][1] = { v: 99, m: '99' };
      await act(async () => { held.hook.cellUpdated(); });
      await wait(50);
      expect(drawn.length).toBeGreaterThan(before);
      expect(last().series[0].data).toEqual([99, 15, 15, 12]);
      expect(host.querySelector('[data-testid=doc-dirty]')).not.toBeNull();
      // the draft holds it
      // (it is written a moment after the edit: wait for it, not for a fixed time, so a busy machine passes too)
      await vi.waitFor(async () => {
        expect(((await getDraft(draftId('sheet', 'A')))?.payload as any)?.sheets?.[0]?.dvCharts?.[0]?.title).toBe('Sales by month');
      }, { timeout: 10_000, interval: 200 });
      // and so does the saved file
      await click(host.querySelector('[data-testid=sheet-save]'));
      const files2 = unzipSync(saveFile.mock.calls[0][1] as Uint8Array);
      const chartPart = strFromU8(files2['xl/charts/chart1.xml']);
      expect(chartPart).toContain('<c:lineChart>');
      expect(chartPart).toContain('<a:t>Sales by month</a:t>');
      expect(chartPart).toContain('<c:f>Sales!$B$2:$B$5</c:f>');
      expect(strFromU8(files2['xl/worksheets/sheet1.xml'])).toContain('<drawing r:id="rId1"/>');
    });

    it('with one cell selected, charts the whole table; an empty sheet has nothing to chart', async () => {
      const { host } = await mount('A');
      await click(host.querySelector('[data-testid=sheet-chart-insert]'));
      expect(dialog('chart-dialog')).toBeNull();
      await unmount(mounted[0]);
      const b = await openTable();
      held.selection = { row: [2, 2], column: [1, 1] };
      await click(b.host.querySelector('[data-testid=sheet-chart-insert]'));
      expect((dialog('chart-range') as HTMLInputElement).value).toBe('A1:C5');
      await type(dialog('chart-range'), 'nonsense');
      expect((dialog('chart-save') as HTMLButtonElement).disabled).toBe(true);
    });

    it('sets up the page, previews the page breaks, and exports the PDF through the backend engine with that set-up', async () => {
      const { host } = await openTable();
      held.selection = { row: [3, 3], column: [0, 0] };
      await click(host.querySelector('[data-testid=sheet-print]'));
      expect(dialog('print-dialog')).not.toBeNull();
      expect(dialog('print-summary')!.textContent).toBe('1 page at 100%. Rows per page: 1-5.');
      await type(dialog('print-orientation'), 'l');
      await type(dialog('print-paper'), 'Letter');
      await type(dialog('print-repeat'), '1');
      await click(dialog('print-break'));
      expect(dialog('print-summary')!.textContent).toBe('2 pages at 100%. Rows per page: 2-3, 4-5.');
      expect(held.sheets[0].dvPrint).toMatchObject({ pageSize: 'Letter', landscape: true, repeatRows: 1, breaks: [3] });
      const preview = (dialog('print-preview') as HTMLIFrameElement).getAttribute('srcdoc')!;
      expect(preview.match(/<section class="pg"/g)).toHaveLength(2);
      expect(preview.match(/>Month</g)).toHaveLength(2); // the header row is on both pages
      htmlToPdf.mockResolvedValueOnce(new Blob(['%PDF-1.7'], { type: 'application/pdf' }));
      await click(dialog('print-pdf'));
      await wait(50);
      expect(htmlToPdf).toHaveBeenCalledTimes(1);
      const [, html, opts] = htmlToPdf.mock.calls[0];
      expect(opts).toMatchObject({ useCssPage: true, pageSize: 'Letter', landscape: true });
      expect(html).toContain('@page{size:279.4mm 215.9mm;margin:19mm 18mm 19mm 18mm}');
      expect(saveFileAs.mock.calls[0][0]).toBe('sales.pdf');
      // the set-up is saved in the workbook
      await click(button(dialog('print-dialog')!, 'Close'));
      await click(host.querySelector('[data-testid=sheet-save]'));
      const sheetXml = strFromU8(unzipSync(saveFile.mock.calls[0][1] as Uint8Array)['xl/worksheets/sheet1.xml']);
      expect(sheetXml).toContain('<pageSetup paperSize="1" orientation="landscape"/>');
      expect(sheetXml).toContain('<rowBreaks count="1" manualBreakCount="1"><brk id="3" max="16383" man="1"/></rowBreaks>');
    });

    it('falls back to a PDF drawn on the device when the backend engine is not running', async () => {
      const { host } = await openTable();
      htmlToPdf.mockResolvedValueOnce(null);
      await menu(host, 'sheet-export', 'export-pdf');
      await wait(300);
      expect(saveFileAs).toHaveBeenCalledTimes(1);
      const blob = saveFileAs.mock.calls[0][1] as Blob;
      expect(blob.type).toBe('application/pdf');
      expect(blob.size).toBeGreaterThan(500);
    });

    it('defines a named range, hands it to the formula engine and writes it to the file', async () => {
      const { host } = await openTable();
      held.selection = { row: [1, 4], column: [1, 1] };
      await menu(host, 'sheet-data', 'data-names');
      expect((dialog('name-ref') as HTMLInputElement).value).toBe('Sales!$B$2:$B$5');
      await type(dialog('name-name'), 'A1');
      expect((dialog('name-add') as HTMLButtonElement).disabled).toBe(true);
      expect(dialog('names-dialog')!.textContent).toContain('is not a cell address');
      await type(dialog('name-name'), 'North');
      await click(dialog('name-add'));
      expect(dialog('names-dialog')!.querySelectorAll('[data-testid=name-row]')).toHaveLength(1);
      const { definedNamesNow } = await import('@/sheet/functions');
      expect(definedNamesNow()).toEqual({ NORTH: 'Sales!$B$2:$B$5' });
      expect(grid.refreshFormula).toHaveBeenCalled();
      await click(button(dialog('names-dialog')!, 'Close'));
      await click(host.querySelector('[data-testid=sheet-save]'));
      expect(strFromU8(unzipSync(saveFile.mock.calls[0][1] as Uint8Array)['xl/workbook.xml'])).toContain('<definedName name="North">Sales!$B$2:$B$5</definedName>');
      // opening the file again brings the name back
      openFile.mockResolvedValueOnce(opened('again.xlsx', saveFile.mock.calls[0][1] as Uint8Array));
      await click(button(host, 'Open'));
      const { _sessions } = await import('@/tools/SheetVue');
      expect(_sessions.get('A').names).toEqual({ North: 'Sales!$B$2:$B$5' });
    });

    it('removes duplicate rows of the table', async () => {
      const { host } = await openTable();
      held.selection = { row: [0, 0], column: [0, 0] };
      await menu(host, 'sheet-data', 'data-dedupe');
      expect(dialog('dedupe-summary')!.textContent).toBe('1 duplicate row in A1:C5; 3 stay.');
      await click(dialog('dedupe-apply'));
      expect(grid.setRangeValue.mock.calls[0][1]).toEqual({ range: 'A1:C5' });
      expect(held.sheets[0].data.slice(0, 5).map((r: any[]) => r[0]?.v ?? null)).toEqual(['Month', 'Jan', 'Feb', 'Mar', null]);
      expect(dialog('dedupe-dialog')).toBeNull();
    });

    it('finds text in every sheet and replaces it everywhere', async () => {
      const { host } = await openTable();
      await menu(host, 'sheet-data', 'data-find');
      await type(dialog('findall-query'), 'mar');
      expect(dialog('findall-summary')!.textContent).toBe('2 cells in 2 sheets');
      expect([...dialog('findall-dialog')!.querySelectorAll('[data-testid=findall-hit]')].map((n) => n.textContent)).toEqual(['SalesA5Mar', 'NotesA2March total']);
      await type(dialog('findall-swap'), 'Apr');
      await click(dialog('findall-replace'));
      expect(grid.setCellValue.mock.calls.map((c) => [c[0], c[1], c[2], c[3]])).toEqual([[4, 0, 'Apr', { order: 0 }], [1, 0, 'Aprch total', { order: 1 }]]);
      expect(dialog('findall-summary')!.textContent).toBe('0 cells in 0 sheets');
    });

    it('applies a custom number format to the selection, with a preview of what it shows', async () => {
      const { host } = await openTable();
      held.selection = { row: [1, 4], column: [1, 1] };
      await menu(host, 'sheet-data', 'data-format');
      expect(dialog('format-sample')!.textContent).toBe('This cell shows: 10');
      await type(dialog('format-code'), '#,##0.00 "units"');
      expect(dialog('format-sample')!.textContent).toBe('This cell shows: 10.00 units');
      await click(dialog('format-apply'));
      expect(grid.setRangeFormat).toHaveBeenCalledWith('ct', { fa: '#,##0.00 "units"', t: 'n' }, { range: 'B2:B5' });
      const { formatSample } = await import('@/sheet/SheetPanels');
      expect([formatSample('yyyy-mm-dd', 45351), formatSample('0.0%', 0.285), formatSample('00000', 42), formatSample('[h]:mm', 1.5), formatSample('General', 7)]).toEqual(['2024-02-29', '28.5%', '00042', '36:00', '7']);
    });

    it('shows sum, average and count of the selection', async () => {
      const { host } = await openTable();
      held.selection = { row: [1, 4], column: [1, 2] };
      await act(async () => { held.hook.rangeSelect(); });
      await wait(200);
      expect(host.querySelector('[data-testid=sheet-stats]')!.textContent).toBe('Sum 133Average 16.625Min 10Max 25Count 8');
      held.selection = { row: [1, 1], column: [1, 1] };
      await act(async () => { held.hook.rangeSelect(); });
      await wait(200);
      expect(host.querySelector('[data-testid=sheet-stats]')).toBeNull();
    });

    it('exports the whole workbook as JSON that opens again with its charts and names', async () => {
      const { host } = await openTable();
      held.sheets[0].dvCharts = [{ id: 'c1', type: 'column', range: 'A1:C5', left: 10, top: 10, width: 400, height: 250, title: 'Kept' }];
      await menu(host, 'sheet-export', 'export-json-full');
      const text = saveFileAs.mock.calls[0][1] as string;
      expect(JSON.parse(text)).toMatchObject({ format: 'sheetvue-workbook', sheets: [{ name: 'Sales', dvCharts: [{ title: 'Kept' }] }, { name: 'Notes' }] });
      openFile.mockResolvedValueOnce(opened('whole.json', new TextEncoder().encode(text)));
      await click(button(host, 'Open'));
      expect(lastCreate().data.map((x: any) => x.name)).toEqual(['Sales', 'Notes']);
      expect(lastCreate().data[0].dvCharts[0].title).toBe('Kept');
      await wait(800);
      expect(host.querySelectorAll('[data-testid=sheet-chart]')).toHaveLength(1); // drawn without any further action
      // Save writes the same lossless format back
      await edit((sheets) => { sheets[0].data[1][1] = { v: 11, m: '11' }; });
      await click(host.querySelector('[data-testid=sheet-save]'));
      expect(JSON.parse(saveFile.mock.calls[0][1] as string).format).toBe('sheetvue-workbook');
    });
  });

  it('opens what a v1 collection item stored in the tab state', async () => {
    seedLegacyTab({ tabId: 'A', id: 'sheet-vue', name: 'SheetVue', data: { fileName: 'saved.xlsx', sheetData: [{ name: 'Old', index: 0, order: 0, status: 1, config: {}, data: [[{ v: 5, m: '5' }, null]] }] } });
    await mount('A');
    expect(lastCreate().title).toBe('saved.xlsx');
    expect(lastCreate().data[0].data[0][0].v).toBe(5);
  });
});
