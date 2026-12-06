/**
 * The real spreadsheet engine (the bundled Luckysheet scripts, not a stand-in) running in jsdom
 * with a canvas that draws nothing. Checks what can be checked without a screen: the engine
 * starts from the app's own files, takes the workbooks SheetVue's readers produce, calculates
 * formulas, and hands back what the writers need. Rendering and mouse work need a browser.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { snapshotSheet, toGrid, type LSheet } from '@/sheet/model';
import { readSpreadsheet } from '@/sheet/xlsx-read';
import { writeXlsx } from '@/sheet/xlsx-write';
import { readDelimited } from '@/sheet/delimited';
import { formulaConstants, gridReady } from '@/sheet/engine';
import { dateText, meets, watchFunctionTable } from '@/sheet/functions';

const require = createRequire(import.meta.url);
const dist = require.resolve('luckysheet/package.json').replace(/package\.json$/, 'dist/');
const w = window as any;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeCanvas() {
  const ctx: any = new Proxy({}, {
    get(t: any, k: string) {
      if (k in t) return t[k];
      if (k === 'measureText') return (s: string) => ({ width: String(s).length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (k === 'canvas') return { width: 800, height: 600 };
      return () => undefined;
    },
    set(t: any, k: string, v: unknown) { t[k] = v; return true; },
  });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as any;
}

let ok = true;
async function create(sheets: LSheet[]) {
  try { w.luckysheet.destroy(); } catch { /* first */ }
  formulaConstants();
  watchFunctionTable(w);
  w.luckysheet.create({ container: 'grid', lang: 'en', data: sheets.map(gridReady), showinfobar: false, forceCalculation: true, plugins: [] });
  await wait(400);
}
const sheetsNow = (): LSheet[] => w.luckysheet.getAllSheets().map(snapshotSheet);

beforeAll(async () => {
  fakeCanvas();
  for (const k of ['offsetWidth', 'clientWidth']) Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get() { return 1200; } });
  for (const k of ['offsetHeight', 'clientHeight']) Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get() { return 800; } });
  w.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  w.matchMedia ??= (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  Element.prototype.scrollIntoView ??= () => {};
  const host = document.createElement('div');
  host.id = 'grid'; host.style.cssText = 'width:1200px;height:800px;position:absolute';
  document.body.appendChild(host);
  try {
    (0, eval)(readFileSync(`${dist}plugins/js/plugin.js`, 'utf8'));
    (0, eval)(readFileSync(`${dist}luckysheet.umd.js`, 'utf8'));
  } catch (e) { ok = false; console.warn('engine did not load in jsdom:', (e as Error).message); }
}, 60_000);

describe('bundled spreadsheet engine', () => {
  it('starts from the files in the package, with no network', () => {
    expect(ok).toBe(true);
    expect(typeof w.luckysheet?.create).toBe('function');
    expect(typeof w.jQuery).toBe('function');
    for (const fn of ['destroy', 'getAllSheets', 'resize', 'exitEditMode', 'setCellValue', 'getCellValue', 'setRangeFilter', 'setRangeSort', 'setRangeMerge', 'setHorizontalFrozen']) expect(typeof w.luckysheet[fn], fn).toBe('function');
  });

  it('takes a workbook read from .xlsx, recalculates its formulas and gives back a writable workbook', async () => {
    const ws = XLSX.utils.aoa_to_sheet([['Item', 'Qty', 'Price', 'Total'], ['Pen', 3, 1.5, 0], ['Ink', 2, 4, 0], ['Sum', null, null, 0]]);
    ws.D2 = { t: 'n', v: 0, f: 'B2*C2' }; ws.D3 = { t: 'n', v: 0, f: 'B3*C3' }; ws.D4 = { t: 'n', v: 0, f: 'SUM(D2:D3)' };
    ws['!merges'] = [{ s: { r: 3, c: 0 }, e: { r: 3, c: 2 } }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Orders');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['x']]), 'Second');
    const { sheets } = readSpreadsheet(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })), 'orders.xlsx');
    await create(sheets);
    const live = sheetsNow();
    expect(live.map((s) => s.name)).toEqual(['Orders', 'Second']);
    const grid = toGrid(live[0]);
    // the cached results in the file were 0: these are the engine's own calculations
    expect(grid[1][3]).toBe(4.5);
    expect(grid[2][3]).toBe(8);
    expect(grid[3][3]).toBe(12.5);
    expect(live[0].config.merge).toEqual({ '3_0': { r: 3, c: 0, rs: 1, cs: 3 } });

    // an edit recalculates dependants
    w.luckysheet.setCellValue(1, 1, 10);
    await wait(100);
    const after = toGrid(sheetsNow()[0]);
    expect(after[1][3]).toBe(15);
    expect(after[3][3]).toBe(23);

    const back = XLSX.read(writeXlsx(sheetsNow()), { type: 'array', cellFormula: true });
    expect(back.SheetNames).toEqual(['Orders', 'Second']);
    expect(back.Sheets.Orders.D4).toMatchObject({ v: 23, f: 'SUM(D2:D3)' });
    expect(back.Sheets.Orders.B2.v).toBe(10);
    expect(back.Sheets.Orders['!merges']).toEqual([{ s: { r: 3, c: 0 }, e: { r: 3, c: 2 } }]);
  }, 30_000);

  it('evaluates the common function families, including the repaired and added functions', async () => {
    const formulas: [string, unknown][] = [
      ['=SUM(A2:A5)', 10], ['=AVERAGE(A2:A5)', 2.5], ['=IF(A2<A3,"yes","no")', 'yes'], ['=CONCATENATE(B2,"-",UPPER(B3))', 'apple-BANANA'],
      ['=COUNTIF(A2:A5,">2")', 2], ['=ROUND(10/3,2)', 3.33], ['=INDEX(B2:B5,MATCH(4,A2:A5,0))', 'date'], ['=IFERROR(1/0,"div")', 'div'],
      ['=SUMIFS(A2:A5,A2:A5,">1")', 9], ['=COUNTIFS(A2:A5,">1",A2:A5,"<4")', 2], ['=SUMPRODUCT(A2:A5,A2:A5)', 30], ['=LEFT(B2,3)&RIGHT(B3,2)', 'appna'],
      ['=HLOOKUP("t",A1:C2,2,FALSE)', 'apple'], ['=ROUND(PMT(0.06/12,360,-300000),2)', 1798.65],
      // TRUE and FALSE as bare words: #NAME? in the engine as shipped
      ['=VLOOKUP(3,A2:B5,2,FALSE)', 'cherry'], ['=AND(TRUE,A2=1)', true], ['=IF(FALSE,1,2)', 2],
      // repaired
      ['=SUMIF(A2:A5,">1")', 9], ['=SUMIF(A2:A5,">1",A2:A5)', 9], ['=YEAR(DATE(2024,2,29))', 2024], ['=MONTH(DATE(2024,14,1))', 2], ['=DAYS(DATE(2024,3,1),DATE(2024,2,1))', 29],
      ['=DATE(2024,2,29)', 45351], ['=EDATE(DATE(2024,1,31),1)', 45351],
      // added
      ['=XLOOKUP("cherry",B2:B5,A2:A5)', 3], ['=XLOOKUP(9,A2:A5,B2:B5,"none")', 'none'], ['=XLOOKUP(2.5,A2:A5,B2:B5,"",-1)', 'Banana'], ['=XLOOKUP("b*",B2:B5,A2:A5,"",2)', 2],
      ['=XMATCH(3,A2:A5)', 3], ['=IFS(A2>1,"big",A3>1,"second")', 'second'], ['=SWITCH(A3,1,"one",2,"two","other")', 'two'], ['=IFNA(VLOOKUP(9,A2:B5,2,FALSE),"missing")', 'missing'],
      ['=TEXTJOIN("-",TRUE,B2:B5)', 'apple-Banana-cherry-date'], ['=MAXIFS(A2:A5,B2:B5,"<>date")', 3], ['=MINIFS(A2:A5,A2:A5,">1")', 2], ['=XOR(TRUE,FALSE)', true],
    ];
    const csv = ['n,t,f', '1,apple,', '2,Banana,', '3,cherry,', '4,date,', ...formulas.map(([f]) => `,,"${f.replace(/"/g, '""')}"`)].join('\n');
    const { sheet } = readDelimited(csv, 'F', { formulas: true });
    await create([sheet]);
    const live = sheetsNow()[0];
    const col = toGrid(live).slice(5).map((r) => r[2]);
    expect(Object.fromEntries(formulas.map(([f], i) => [f, col[i]]))).toEqual(Object.fromEntries(formulas));
    // DATE gives a date cell, not a bare number
    const dateCell = live.data![5 + formulas.findIndex(([f]) => f === '=DATE(2024,2,29)')][2]!;
    expect(dateCell).toMatchObject({ m: '2024-02-29', ct: { t: 'd' } });
  }, 30_000);

  it('matches criteria and builds dates the way Excel does', () => {
    expect([meets(5, '>3'), meets(5, '<=5'), meets(5, '<>5'), meets('apple', 'a*'), meets('Apple', 'apple'), meets('', ''), meets(null, '<>'), meets('x', '<>'), meets(3, 3), meets('3', '=3'), meets('b', '>a'), meets(null, '>0')])
      .toEqual([true, true, false, true, true, true, false, true, true, true, true, false]);
    expect([dateText(2024, 2, 29), dateText(2023, 2, 29), dateText(24, 1, 1), dateText(2024, 0, 0), dateText('x', 1, 1), dateText(10000, 1, 1)])
      .toEqual(['2024-02-29', '2023-03-01', '1924-01-01', '2023-11-30', '#VALUE!', '#NUM!']);
  });

  it('applies and reports freeze, filter, sort, number formats and merges through its API', async () => {
    const { sheet } = readDelimited('name,qty\nb,2\na,3\nc,1\n', 'S');
    await create([sheet]);
    w.luckysheet.setHorizontalFrozen(false);
    w.luckysheet.setRangeFilter('open', { range: 'A1:B4' });
    w.luckysheet.setRangeMerge('all', { range: 'D1:E2' });
    w.luckysheet.setCellFormat(1, 1, 'ct', { fa: '0.00', t: 'n' });
    w.luckysheet.setCellFormat(0, 0, 'bl', 1);
    w.luckysheet.setCellFormat(0, 0, 'bg', '#ffff00');
    await wait(100);
    let s = sheetsNow()[0];
    expect(s.frozen).toMatchObject({ type: 'row' });
    expect(s.filter_select).toMatchObject({ row: [0, 3], column: [0, 1] });
    expect(s.config.merge).toHaveProperty('0_3');
    w.luckysheet.setRangeSort('asc', { range: 'A2:B4' });
    await wait(100);
    s = sheetsNow()[0];
    expect(toGrid(s).map((r) => r[0])).toEqual(['name', 'a', 'b', 'c']);

    const again = readSpreadsheet(writeXlsx([s]), 's.xlsx').sheets[0];
    expect(again.frozen).toEqual({ type: 'row' });
    expect(again.filter_select).toEqual({ row: [0, 3], column: [0, 1] });
    expect(again.config.merge).toHaveProperty('0_3');
    const a1 = again.celldata!.find((x) => x.r === 0 && x.c === 0)!.v!;
    expect(a1).toMatchObject({ v: 'name', bl: 1, bg: '#FFFF00' });
  }, 30_000);

  it('runs conditional formatting, data validation, find and replace, and builds a pivot table', async () => {
    const { sheet } = readDelimited('region,product,qty\nN,pen,2\nS,pen,3\nN,ink,5\nS,ink,1\n', 'S');
    await create([sheet]);
    const L = w.luckysheet;
    const range = { row: [1, 4], column: [2, 2] };
    L.setRangeConditionalFormatDefault('greaterThan', [2], { format: { textColor: '#ff0000', cellColor: '#ffff00' }, cellrange: range });
    L.setRangeConditionalFormat('colorGradation', { format: ['rgb(99, 190, 123)', 'rgb(255, 235, 132)', 'rgb(248, 105, 107)'], cellrange: range });
    L.setDataVerification({ type: 'dropdown', value1: 'pen,ink', hintShow: true, hintText: 'pick' }, { range: 'B2:B5' });
    expect(L.find('pen').map((c: any) => [c.row, c.column])).toEqual([[1, 1], [2, 1]]);
    L.replace('pen', 'pencil');
    await wait(100);
    const s = sheetsNow()[0];
    expect(toGrid(s).map((r) => r[1])).toEqual(['product', 'pencil', 'pencil', 'ink', 'ink']);
    expect(s.luckysheet_conditionformat_save).toMatchObject([{ type: 'default', conditionName: 'greaterThan', conditionValue: [2] }, { type: 'colorGradation' }]);
    expect(s.dataVerification?.['1_1']).toMatchObject({ type: 'dropdown', value1: 'pen,ink' });
    // both survive a trip through .xlsx
    const again = readSpreadsheet(writeXlsx([s]), 's.xlsx').sheets[0];
    expect(again.luckysheet_conditionformat_save).toMatchObject([{ type: 'default', conditionName: 'greaterThan', conditionValue: [2], cellrange: [range] }, { type: 'colorGradation', cellrange: [range] }]);
    expect(again.dataVerification?.['4_1']).toMatchObject({ type: 'dropdown', value1: 'pen,ink', hintText: 'pick' });

    // pivot table: select the data, press the toolbar's pivot button
    L.setRangeShow('A1:C5');
    w.$('#luckysheet-pivot-btn-title').click();
    await wait(300);
    const pivot = w.luckysheet.getAllSheets().find((x: any) => x.isPivotTable);
    expect(pivot).toBeTruthy();
    expect(pivot.pivotTable.pivot_select_save).toMatchObject({ row: [0, 4], column: [0, 2] });
    expect(pivot.pivotTable).toHaveProperty('pivotDatas');
  }, 30_000);

  it('can be destroyed and created again in another container (how tabs share it)', async () => {
    const other = document.createElement('div');
    other.id = 'grid2'; document.body.appendChild(other);
    w.luckysheet.destroy();
    expect(document.getElementById('grid')!.childElementCount).toBe(0);
    w.luckysheet.create({ container: 'grid2', lang: 'en', data: [readDelimited('a\n1\n', 'Two').sheet], showinfobar: false });
    await wait(300);
    expect(other.querySelector('.luckysheet')).not.toBeNull();
    expect(sheetsNow().map((x) => x.name)).toEqual(['Two']);
    w.luckysheet.destroy();
  }, 30_000);
});
