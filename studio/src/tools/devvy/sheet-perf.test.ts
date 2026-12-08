/**
 * A workbook of 100,000 rows through SheetVue: the file round trip, the real engine building
 * and recalculating it, and the work SheetVue itself does after every edit and every 1.5 seconds.
 * jsdom has no drawing, so this measures everything except painting the canvas and scrolling,
 * which can only be timed in a browser. The limits are generous: they catch a change that makes
 * a step ten times slower, not day-to-day variation between machines.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { snapshotSheet, type LSheet } from '@/sheet/model';
import { writeXlsx } from '@/sheet/xlsx-write';
import { readSpreadsheet } from '@/sheet/xlsx-read';
import { readGrid } from '@/sheet/engine';
import { cloneGrid } from '@/sheet/functions';
import { structureKey } from '@/sheet/workbook';
import { selectionStats, findInWorkbook } from '@/sheet/data-tools';
import { chartData, newChart } from '@/sheet/charts';
import { DEFAULT_PRINT, planPages } from '@/sheet/print';
import { createGridForTests, loadEngineForTests, wait } from './_sheet-harness';

const ROWS = 100_000; const COLS = 6;
const w = window as any;
const timings: Record<string, number> = {};
const time = <T,>(name: string, fn: () => T): T => { const t = performance.now(); const r = fn(); timings[name] = Math.round((performance.now() - t) * 10) / 10; return r; };

function bigSheet(): LSheet {
  const celldata: NonNullable<LSheet['celldata']> = [];
  const head = ['id', 'region', 'qty', 'price', 'amount', 'note'];
  head.forEach((h, c) => celldata.push({ r: 0, c, v: { v: h, m: h, ct: { fa: 'General', t: 'g' }, bl: 1 } }));
  const regions = ['North', 'South', 'East', 'West'];
  for (let r = 1; r < ROWS; r++) {
    const qty = (r * 7) % 50; const price = ((r * 13) % 900) / 10;
    const vals: (string | number)[] = [r, regions[r % 4], qty, price, Math.round(qty * price * 100) / 100, `row ${r}`];
    vals.forEach((v, c) => celldata.push({ r, c, v: { v, m: String(v), ct: { fa: 'General', t: typeof v === 'number' ? 'n' : 'g' } } }));
  }
  // totals beside the table, and a formula on each of the first thousand rows
  celldata.push({ r: 0, c: 8, v: { f: `=SUM(C2:C${ROWS})`, v: 0 } as any }, { r: 1, c: 8, v: { f: `=COUNTIF(B2:B${ROWS},"East")`, v: 0 } as any }, { r: 2, c: 8, v: { f: `=AVERAGE(D2:D${ROWS})`, v: 0 } as any });
  for (let r = 1; r <= 1000; r++) celldata.push({ r, c: 7, v: { f: `=C${r + 1}*D${r + 1}`, v: 0 } as any });
  const calcChain = celldata.filter((x) => (x.v as any).f).map((x) => ({ r: x.r, c: x.c, index: '0', func: [true, 0, (x.v as any).f] }));
  return { name: 'Big', index: '0', order: 0, status: 1, celldata, calcChain, row: ROWS + 20, column: 20, config: {} };
}

beforeAll(() => { loadEngineForTests(); }, 60_000);

/**
 * Time limits catch real slow-downs on a normal machine. The deploy gate runs every test file at
 * once on a shared machine, so it sets PERF_SLACK to stretch the absolute limits there; the relative
 * checks (one cost against another) are not stretched.
 */
const SLACK = Math.max(1, Number(process.env.PERF_SLACK) || 1);
const within = (ms: number) => ms * SLACK;

describe('a workbook of 100,000 rows', () => {
  it('is written to .xlsx and read back in seconds', () => {
    const sheet = time('generate', bigSheet);
    expect(sheet.celldata!.length).toBeGreaterThan(600_000);
    const bytes = time('write .xlsx', () => writeXlsx([sheet]));
    const back = time('read .xlsx', () => readSpreadsheet(bytes, 'big.xlsx'));
    expect(back.sheets[0].celldata!.length).toBe(sheet.celldata!.length);
    expect(back.sheets[0].celldata!.find((x) => x.r === ROWS - 1 && x.c === 5)!.v!.v).toBe(`row ${ROWS - 1}`);
    expect(timings['write .xlsx']).toBeLessThan(within(30_000));
    expect(timings['read .xlsx']).toBeLessThan(within(60_000));
  }, 180_000);

  it('is built and recalculated by the engine, and SheetVue\'s own work per edit stays in milliseconds', async () => {
    const sheet = bigSheet();
    const t0 = performance.now();
    await createGridForTests([sheet], 50);
    timings['engine: build the grid and calculate 1,003 formulas'] = Math.round(performance.now() - t0 - 50);
    const L = w.luckysheet;
    const live = () => L.getluckysheetfile()[0];
    expect(live().data.length).toBeGreaterThanOrEqual(ROWS);
    expect(live().data[0][8].v).toBe(Array.from({ length: ROWS - 1 }, (_, i) => ((i + 1) * 7) % 50).reduce((a, b) => a + b, 0));
    expect(live().data[1][8].v).toBe(Math.floor((ROWS - 1 + 2) / 4));
    expect(live().data[1][7].v).toBeCloseTo(7 * 1.3, 9);

    // typing into a cell, the way the keyboard does it: once where no formula reads the cell, once under the column totals
    const type = (r: number, c: number, text: string) => { L.setRangeShow({ row: [r, r], column: [c, c] }); L.enterEditMode(); w.$('#luckysheet-rich-text-editor').text(text); L.exitEditMode(); };
    const before = live().data[0][8].v;
    let t1 = performance.now();
    type(60_000, 5, 'edited');
    timings['engine: type into a cell no formula reads'] = Math.round((performance.now() - t1) * 10) / 10;
    expect(live().data[60_000][5].v).toBe('edited');
    t1 = performance.now();
    type(50_000, 2, '1000');
    timings['engine: type into a cell that three whole-column formulas read'] = Math.round((performance.now() - t1) * 10) / 10;
    await wait(20);
    expect(live().data[0][8].v).toBe(before - ((50_000 * 7) % 50) + 1000);
    // the same through the engine's API, which SheetVue's own tools use
    t1 = performance.now();
    L.setCellValue(50_001, 5, 'api');
    timings['engine: set a cell through the API'] = Math.round((performance.now() - t1) * 10) / 10;
    // the copy the engine takes before each change, with its own copier and with SheetVue's
    const copy = time('copy of the sheet before an edit (SheetVue\'s copier)', () => cloneGrid(live().data));
    time('copy of the sheet before an edit (the engine\'s own copier)', () => w.$.extend(true, [], live().data));
    expect(copy[50_000][2]).toEqual(live().data[50_000][2]);
    expect(copy[50_000][2]).not.toBe(live().data[50_000][2]);

    // what SheetVue does after every edit (snapshot) and every 1.5 s (fingerprint): no copy of the cells
    const sheets = time('SheetVue: read the grid, snapshot and fingerprint', () => { const s = readGrid()!; const snap = s.map(snapshotSheet); structureKey(s); return snap; });
    expect(sheets[0].data).toBe(live().data); // the same rows, not a copy
    time('engine getAllSheets(), which SheetVue no longer calls', () => L.getAllSheets());
    expect(timings['SheetVue: read the grid, snapshot and fingerprint']).toBeLessThan(within(50));
    expect(timings['SheetVue: read the grid, snapshot and fingerprint'] * 20).toBeLessThan(timings['engine getAllSheets(), which SheetVue no longer calls']);

    // the status bar on a whole column, a chart over every row, the page cut, a search
    const stats = time('status bar: sum of a 100,000-row column', () => selectionStats(live(), [{ row: [0, ROWS - 1], column: [2, 2] }]));
    expect(stats).toMatchObject({ count: ROWS, numbers: ROWS - 1, sum: live().data[0][8].v });
    const data = time('chart: read 100,000 points', () => chartData(live(), { ...newChart(`A1:C${ROWS}`), headerRow: true }));
    expect(data.series[1].values.length).toBe(ROWS - 1);
    const plan = time('print: cut into pages', () => planPages(live(), DEFAULT_PRINT));
    expect(plan.pages.length).toBe(Math.ceil(ROWS / 48));
    const hits = time('find in all sheets', () => findInWorkbook([live()], 'row 99999'));
    expect(hits.map((h) => h.ref)).toEqual(['F100000']);
    for (const k of ['status bar: sum of a 100,000-row column', 'chart: read 100,000 points', 'print: cut into pages', 'find in all sheets']) expect(timings[k], k).toBeLessThan(within(3000));
    expect(timings['engine: type into a cell no formula reads']).toBeLessThan(within(3000));
    expect(timings['engine: type into a cell that three whole-column formulas read']).toBeLessThan(within(10_000));
    console.info(`100,000 rows x ${COLS} columns:\n${Object.entries(timings).map(([k, v]) => `  ${k}: ${v} ms`).join('\n')}`);
    if (process.env.SHEET_PERF_OUT) (await import('node:fs')).writeFileSync(process.env.SHEET_PERF_OUT, JSON.stringify(timings, null, 1));
    await wait(80); // the engine reports the last edit on a timer: let it finish before the grid goes
    try { L.destroy(); } catch { /* done */ }
  }, 240_000);
});
