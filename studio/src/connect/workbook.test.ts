import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { a1, colIndex, colName, dateToSerial, displayText, extent, fromSheetJS, rc, sheetToCsv, sheetToGrid, toSheetJS, type CloudWorkbook } from './workbook';

const MODEL: CloudWorkbook = {
  title: 'Budget',
  sheets: [
    { name: 'Plan', id: 7, cells: {
      A1: { v: 'Item', s: { b: true, bg: '#ffee00', h: 'center' } }, B1: { v: 1234.5, z: '#,##0.00', w: '1,234.50' }, C1: { v: true },
      A2: { f: '=B1*2', v: 2469 }, B2: { v: 46082, z: 'yyyy-mm-dd', w: '2026-03-01' }, C2: { v: '#DIV/0!', f: '=1/0', t: 'e' },
    }, merges: ['A4:C5'], frozen: { rows: 1, cols: 0 }, colWidths: { 1: 180 }, rowHeights: { 0: 40 } },
    { name: 'Notes', cells: { A1: { v: 'héllo, "世界"' } }, hidden: true },
  ],
};

describe('cell addresses', () => {
  it('converts both ways', () => {
    expect([0, 25, 26, 701, 702].map(colName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
    expect(colIndex('AB')).toBe(27);
    expect(rc('AB12')).toEqual([11, 27]);
    expect(a1(11, 27)).toBe('AB12');
    expect(() => rc('12A')).toThrow();
    expect(extent(MODEL.sheets[0])).toEqual([2, 3]);
  });
});

describe('workbook model and SheetJS', () => {
  it('becomes a SheetJS workbook with values, formulas, formats and layout', () => {
    const wb = toSheetJS(MODEL);
    expect(wb.SheetNames).toEqual(['Plan', 'Notes']);
    const ws = wb.Sheets.Plan;
    expect(ws['!ref']).toBe('A1:C2');
    expect(ws.A1).toMatchObject({ t: 's', v: 'Item' });
    expect(ws.A1.s.font.bold).toBe(true);
    expect(ws.A1.s.fill.fgColor.rgb).toBe('FFEE00');
    expect(ws.B1).toMatchObject({ t: 'n', v: 1234.5, z: '#,##0.00', w: '1,234.50' });
    expect(ws.C1).toMatchObject({ t: 'b', v: true });
    expect(ws.A2).toMatchObject({ t: 'n', v: 2469, f: 'B1*2' });
    expect(ws.C2.t).toBe('e');
    expect(ws['!merges']).toEqual([{ s: { r: 3, c: 0 }, e: { r: 4, c: 2 } }]);
    expect(ws['!cols']![1]).toEqual({ wpx: 180 });
    expect(ws['!rows']![0]).toEqual({ hpx: 40 });
    expect(wb.Workbook!.Sheets![1].Hidden).toBe(1);
  });

  it('comes back from SheetJS unchanged', () => {
    const back = fromSheetJS(toSheetJS(MODEL), { Plan: 7 });
    expect(back.title).toBe('Budget');
    expect(back.sheets[0].id).toBe(7);
    expect(back.sheets[0].cells.A1).toEqual(MODEL.sheets[0].cells.A1);
    expect(back.sheets[0].cells.B1).toEqual(MODEL.sheets[0].cells.B1);
    expect(back.sheets[0].cells.A2).toEqual({ f: '=B1*2', v: 2469 });
    expect(back.sheets[0].cells.B2).toEqual(MODEL.sheets[0].cells.B2);
    expect(back.sheets[0].cells.C2).toMatchObject({ f: '=1/0', t: 'e' });
    expect(back.sheets[0].merges).toEqual(['A4:C5']);
    expect(back.sheets[0].frozen).toEqual({ rows: 1, cols: 0 });
    expect(back.sheets[0].colWidths).toEqual({ 1: 180 });
    expect(back.sheets[1]).toMatchObject({ name: 'Notes', hidden: true, cells: { A1: { v: 'héllo, "世界"' } } });
  });

  it('survives being written to and read from a real .xlsx file by SheetJS', () => {
    const bytes = XLSX.write(toSheetJS(MODEL), { type: 'array', bookType: 'xlsx' });
    const back = fromSheetJS(XLSX.read(bytes, { type: 'array', cellFormula: true, cellNF: true }));
    const plan = back.sheets[0].cells;
    expect(plan.A1.v).toBe('Item');
    expect(plan.B1).toMatchObject({ v: 1234.5, z: '#,##0.00' });
    expect(plan.C1.v).toBe(true);
    expect(plan.A2).toMatchObject({ f: '=B1*2', v: 2469 });
    expect(plan.B2).toMatchObject({ v: 46082, z: 'yyyy-mm-dd' });
    expect(back.sheets[0].merges).toEqual(['A4:C5']);
    expect(back.sheets.map((s) => s.name)).toEqual(['Plan', 'Notes']);
    expect(back.sheets[1].cells.A1.v).toBe('héllo, "世界"');
  });

  it('reads what a tool built with SheetJS helpers', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['name', 'qty'], ['apple', 3], ['pear', null]]), 'Stock');
    wb.Sheets.Stock.C2 = { t: 'd', v: new Date(2026, 2, 1) };
    const model = fromSheetJS(wb);
    expect(model.sheets[0].cells).toEqual({ A1: { v: 'name' }, B1: { v: 'qty' }, A2: { v: 'apple' }, B2: { v: 3 }, A3: { v: 'pear' }, C2: { v: 46082, z: 'yyyy-mm-dd' } });
    expect(dateToSerial(new Date(2026, 2, 1, 12))).toBe(46082.5);
  });
});

describe('text views of a sheet', () => {
  it('writes CSV from displayed text, quoting where needed', () => {
    expect(sheetToCsv(MODEL.sheets[0])).toBe('Item,"1,234.50",TRUE\n2469,2026-03-01,#DIV/0!\n');
    expect(sheetToCsv(MODEL.sheets[1])).toBe('"héllo, ""世界"""\n');
    expect(sheetToCsv({ name: 'E', cells: {} })).toBe('');
    expect(sheetToCsv({ name: 'T', cells: { A1: { v: 'a' }, C2: { v: 'b' } } }, '\t')).toBe('a\n\t\tb\n');
    expect(displayText({ v: false })).toBe('FALSE');
    expect(displayText(null)).toBe('');
  });
  it('makes a bounded preview grid', () => {
    const g = sheetToGrid({ name: 'S', cells: { A1: { v: 1 }, C3: { v: 'x' }, Z99: { v: 'far' } } }, 3, 3);
    expect(g).toEqual({ grid: [['1', '', ''], ['', '', ''], ['', '', 'x']], rows: 99, cols: 26 });
  });
});
