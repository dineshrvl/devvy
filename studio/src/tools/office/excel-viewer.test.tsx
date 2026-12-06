import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import View from './_ExcelViewerView';
import tool from './excel-viewer';
import { arrangeRows, compareCells, findCells, inspectCell, sheetView } from './_excelView';
import { D_2024_03_31, makeXlsx, XLSX } from './_excelTestkit';
import { readBook } from './_excel';
import { useStore } from '~/state/store';

const file = () => makeXlsx({
  People: [['Name', 'Joined', 'Score'], ['Cy', { t: 'n', v: D_2024_03_31, z: 'd-mmm-yy' }, 7], ['ada', null, { t: 'n', v: 91.5, z: '0.00', f: 'B9*2' }], ['Bo', 'n/a', 10]],
  Hidden: [['x']],
}, 'people.xlsx', (wb) => { wb.Workbook = { Sheets: [{}, { Hidden: 1 }] }; });

describe('viewer model', () => {
  it('builds a sheet, filters, sorts, searches and inspects', async () => {
    const wb = await readBook(XLSX, file());
    const v = sheetView(XLSX, wb, 'People');
    expect([v.rows, v.cols, v.formulas, v.state]).toEqual([4, 3, 1, 'visible']);
    expect(sheetView(XLSX, wb, 'Hidden').state).toBe('hidden');
    const base = { header: true, filters: {}, sort: null };
    expect(arrangeRows(XLSX, v, base)).toEqual([1, 2, 3]);
    expect(arrangeRows(XLSX, v, { ...base, header: false })).toEqual([0, 1, 2, 3]);
    expect(arrangeRows(XLSX, v, { ...base, sort: { col: 0, dir: 'asc' } })).toEqual([2, 3, 1]);
    expect(arrangeRows(XLSX, v, { ...base, sort: { col: 2, dir: 'desc' } })).toEqual([2, 3, 1]);
    // numbers before text, empty last in both directions
    expect(arrangeRows(XLSX, v, { ...base, sort: { col: 1, dir: 'asc' } })).toEqual([1, 3, 2]);
    expect(arrangeRows(XLSX, v, { ...base, sort: { col: 1, dir: 'desc' } })).toEqual([3, 1, 2]);
    expect(arrangeRows(XLSX, v, { ...base, filters: { 0: 'A', 2: '9' } })).toEqual([2]);
    expect(findCells(XLSX, v, [1, 2, 3], 'b')).toEqual([{ r: 2, c: 2 }, { r: 3, c: 0 }]);
    expect(findCells(XLSX, v, [1, 2, 3], 'mar')).toEqual([{ r: 1, c: 1 }]);
    expect(compareCells({ t: 's', v: 'a10' }, { t: 's', v: 'a9' })).toBeGreaterThan(0);
    const f = Object.fromEntries(inspectCell(XLSX, v, 2, 2).map((r) => [r.label, r.value]));
    expect(f).toMatchObject({ Cell: 'C3', 'Shown as': '91.50', 'Stored value': '91.5', Type: 'Number', Formula: '=B9*2', 'Number format': '0.00' });
    expect(inspectCell(XLSX, v, 1, 1).find((r) => r.label === 'Type')!.value).toBe(`Date (stored as the number ${D_2024_03_31}; 2024-03-31)`);
    expect(inspectCell(XLSX, v, 2, 1)[1].value).toBe('(empty)');
  });
});

describe('viewer screen', () => {
  let root: Root | null = null, host: HTMLDivElement;
  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  });
  afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); });
  const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };
  const button = (label: RegExp) => [...host.querySelectorAll('button')].find((b) => label.test(b.getAttribute('aria-label') ?? '') || label.test(b.textContent ?? ''))!;
  const type = (input: HTMLInputElement, value: string) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; act(() => { set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); }); };
  const drop = async (f: File) => {
    const ev = new Event('drop', { bubbles: true }) as Event & { dataTransfer?: unknown };
    ev.dataTransfer = { files: [f] };
    act(() => { host.firstElementChild!.dispatchEvent(ev); });
    await settle();
  };
  const body = () => [...host.querySelectorAll('[role="row"][aria-rowindex]')].map((r) => [...r.querySelectorAll('[role="gridcell"]')].map((c) => c.textContent));

  it('opens a dropped workbook, switches sheets, sorts, filters, searches and inspects', async () => {
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    act(() => root!.render(createElement(Tooltip.Provider, null, createElement(View, { tabId: 't', fullscreen: false }))));
    expect(host.textContent).toContain('Open a spreadsheet to view it');
    await drop(file());
    expect(host.textContent).toContain('people.xlsx');
    expect(host.textContent).toContain('3 of 3 rows · 3 columns · 1 formulas');
    expect([...host.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(['People', 'Hidden (hidden)']);
    expect(body()).toEqual([['Cy', '31-Mar-24', '7'], ['ada', '', '91.50'], ['Bo', 'n/a', '10']]);

    act(() => { button(/Sort by column C/).click(); });
    expect(body().map((r) => r[0])).toEqual(['Cy', 'Bo', 'ada']);
    act(() => { button(/Sort by column C/).click(); });
    expect(body().map((r) => r[0])).toEqual(['ada', 'Bo', 'Cy']);

    act(() => { button(/Show column filters/).click(); });
    type(host.querySelector<HTMLInputElement>('input[aria-label="Filter column Name"]')!, 'o');
    expect(body().map((r) => r[0])).toEqual(['Bo']);
    expect(host.textContent).toContain('1 of 3 rows');
    act(() => { button(/Clear filters and sort/).click(); });
    expect(body()).toHaveLength(3);

    type(host.querySelector<HTMLInputElement>('input[aria-label="Search this sheet"]')!, '91');
    await settle(2);
    expect(host.textContent).toContain('1 of 1');
    const inspector = host.querySelector('[aria-label="Cell inspector"]')!;
    expect(inspector.textContent).toContain('C3');
    expect(inspector.textContent).toContain('=B9*2');
    expect(inspector.textContent).toContain('0.00');

    act(() => { ([...host.querySelectorAll('[role="tab"]')][1] as HTMLElement).click(); });
    expect(body()).toEqual([]);
    expect(host.textContent).toContain('0 of 0 rows');

    const openEntry = vi.fn();
    const real = useStore.getState().openEntry;
    useStore.setState({ openEntry } as never);
    act(() => { button(/Open in SheetVue to edit/).click(); });
    expect(openEntry).toHaveBeenCalledWith('sheet-vue');
    useStore.setState({ openEntry: real } as never);
  });
  it('explains a file it cannot read', async () => {
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    act(() => root!.render(createElement(Tooltip.Provider, null, createElement(View, { tabId: 't', fullscreen: false }))));
    await drop(new File([new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9])], 'bad.xlsx'));
    expect(host.querySelector('[role="alert"]')!.textContent).toMatch(/could not be read as a spreadsheet/);
  });
  it('has help that covers every alias', () => {
    const text = JSON.stringify(tool.help);
    for (const a of tool.aliases!) expect(text.toLowerCase()).toContain(a.name.split(' (')[0].toLowerCase().slice(0, 12));
  });
});
