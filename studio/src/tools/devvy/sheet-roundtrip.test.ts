/**
 * Round trips of files written by other programs: open, pass through the real grid, edit, save, and read
 * the saved bytes back with SheetJS (an independent reader). Data loss here is the worst kind of bug.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import * as XLSX from 'xlsx';
import { openWorkbook, serializeWorkbook } from '@/sheet/workbook';
import { readSpreadsheet } from '@/sheet/xlsx-read';
import { followSheetRename, renameSheetInFormula, sheetRef } from '@/sheet/engine';
import { withAstralCharacters } from '@/sheet/xml-chars';
import { createGridForTests as create, loadEngineForTests, sheetsNow, wait } from './_sheet-harness';
import { OPENPYXL_FIXTURE, XLS_FIXTURE } from './_sheet-openpyxl-fixture';

const w = window as any;
const fixture = () => Uint8Array.from(atob(OPENPYXL_FIXTURE), (c) => c.charCodeAt(0));
const EMOJI_TEXT = 'Zürich 東京 😀 مرحبا';
const reread = (bytes: Uint8Array | string) => XLSX.read(bytes, { type: typeof bytes === 'string' ? 'string' : 'array', cellFormula: true, cellNF: true, cellStyles: true });
const sheetXml = (bytes: Uint8Array, n: number) => strFromU8(unzipSync(bytes)[`xl/worksheets/sheet${n}.xml`]);

beforeAll(() => { loadEngineForTests(); }, 60_000);

describe('an .xlsx written by openpyxl', () => {
  it('keeps formulas that were saved without their results, and the grid calculates them', async () => {
    const opened = openWorkbook(fixture(), 'rich.xlsx');
    const sales = opened.sheets[0];
    const at = (r: number, c: number) => sales.celldata!.find((x) => x.r === r && x.c === c)?.v;
    expect(at(6, 1)?.f).toBe('=SUM(B2:B5)');
    expect(at(7, 1)?.f).toBe("='Q2 Data'!B2*2");
    expect(at(8, 1)?.f).toBe("='Bob''s'!A1+1");
    expect(opened.sheets[1].celldata!.find((x) => x.r === 2 && x.c === 1)?.v?.f).toBe('=B2*3');

    await create(opened.sheets);
    const live = sheetsNow();
    const back = reread(serializeWorkbook(live, 'xlsx', { names: opened.names }) as Uint8Array);
    expect(back.Sheets.Sales.B7).toMatchObject({ f: 'SUM(B2:B5)', v: 1000247.25, z: '"$"#,##0.00' });
    expect(back.Sheets.Sales.B8).toMatchObject({ f: "'Q2 Data'!B2*2", v: 42 });
    expect(back.Sheets.Sales.B9).toMatchObject({ f: "'Bob''s'!A1+1", v: 42 });
    expect(back.Sheets['Q2 Data'].B3).toMatchObject({ f: 'B2*3', v: 63 });
  }, 30_000);

  it('reads an emoji written as a character reference as the emoji', () => {
    const { sheets } = readSpreadsheet(fixture(), 'rich.xlsx');
    expect(sheets[0].celldata!.find((x) => x.r === 1 && x.c === 4)?.v?.v).toBe(EMOJI_TEXT);
    // the work-around only rewrites what SheetJS gets wrong: a file without such references is passed through as it is
    const plain = new Uint8Array(XLSX.write(XLSX.utils.book_new(XLSX.utils.aoa_to_sheet([['😀 direct']])), { type: 'array', bookType: 'xlsx' }));
    expect(withAstralCharacters(plain)).toBe(plain);
    expect(withAstralCharacters(new Uint8Array([1, 2, 3]))).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('saves values, formats, sheet names, merges, widths, panes, links, validation and conditional formats', async () => {
    const opened = openWorkbook(fixture(), 'rich.xlsx');
    await create(opened.sheets);
    const bytes = serializeWorkbook(sheetsNow(), 'xlsx', { names: opened.names }) as Uint8Array;
    const back = reread(bytes);
    expect(back.SheetNames).toEqual(['Sales', 'Q2 Data', "Bob's", 'Hidden']);
    expect(back.Workbook?.Sheets?.[3]?.Hidden).toBeTruthy();
    const s = back.Sheets.Sales;
    expect(s.A1.v).toBe('Region');
    expect(s.B2).toMatchObject({ v: 1234.5, z: '"$"#,##0.00' });
    expect(s.B3.v).toBe(-987.25);
    expect(s.C3).toMatchObject({ v: 0.125, z: '0.0%' });
    expect(s.D3).toMatchObject({ v: 45351, z: 'yyyy-mm-dd' });          // 2024-02-29
    expect(s.D4.z).toBe('yyyy-mm-dd hh:mm');
    expect(s.E2.v).toBe(EMOJI_TEXT);
    expect(s.E3.v).toBe('00123');                                      // text stays text
    expect(s.E4.v).toBe('line1\nline2');
    expect(s.F1.v).toBe(true);
    expect(s['!merges']).toEqual([{ s: { r: 9, c: 0 }, e: { r: 9, c: 2 } }]);
    expect(s.A11.l?.Target).toBe('https://example.com/a?b=1&c=2');
    expect(Math.round(s['!cols']![0].wch ?? s['!cols']![0].width ?? 0)).toBeGreaterThanOrEqual(21);
    const xml = sheetXml(bytes, 1);
    expect(xml).toMatch(/<pane [^>]*xSplit="1"[^>]*ySplit="1"[^>]*state="frozen"/);
    expect(xml).toMatch(/<dataValidation [^>]*type="list"[^>]*sqref="G2:G5"/);
    expect(xml).toMatch(/<formula1>"Yes,No,Maybe"<\/formula1>/);
    expect(xml).toMatch(/<conditionalFormatting sqref="B2:B5"><cfRule type="cellIs"[^>]*operator="greaterThan"/);
  }, 30_000);

  it('edits: typed values, row and column insertion and deletion, recalculation, sheet rename and add, undo-free re-read', async () => {
    const opened = openWorkbook(fixture(), 'rich.xlsx');
    await create(opened.sheets);
    w.luckysheet.setCellValue(1, 1, 2000);                         // B2
    await wait(150);
    w.luckysheet.insertRow(3, { number: 1 });                      // a row above South's old row 4
    await wait(150);
    w.luckysheet.setCellValue(3, 0, 'Inserted');
    w.luckysheet.setCellValue(3, 1, 5);
    await wait(150);
    w.luckysheet.deleteColumn(5, 5);                               // F (the TRUE/FALSE column)
    await wait(150);
    w.luckysheet.setSheetName('Sales 2024', { order: 0 });
    await wait(150);
    const back = reread(serializeWorkbook(sheetsNow(), 'xlsx') as Uint8Array);
    expect(back.SheetNames[0]).toBe('Sales 2024');
    const s = back.Sheets['Sales 2024'];
    expect(s.A4.v).toBe('Inserted');
    // the total moved down a row, its range grew, and it includes both edits
    expect(s.B8.f).toBe('SUM(B2:B6)');
    expect(s.B8.v).toBe(2000 - 987.25 + 5 + 0 + 1000000);
    expect(s.F1).toBeUndefined();
    expect(s['!merges']).toEqual([{ s: { r: 10, c: 0 }, e: { r: 10, c: 2 } }]);
  }, 30_000);

  it('formulas that point at a renamed sheet follow the new name (the engine does not do it itself)', async () => {
    expect(sheetRef('Data')).toBe('Data');
    expect(sheetRef('Q2 Data')).toBe("'Q2 Data'");
    expect(sheetRef('AB12')).toBe("'AB12'");                       // would read as a cell
    expect(sheetRef("Bob's")).toBe("'Bob''s'");
    expect(renameSheetInFormula("='Q2 Data'!B2*2+SUM('q2 data'!A1:A3)", 'Q2 Data', 'Renamed')).toBe('=Renamed!B2*2+SUM(Renamed!A1:A3)');
    expect(renameSheetInFormula('=Data!A1&"Data!A1"&OtherData!A1', 'Data', 'New one')).toBe('=\'New one\'!A1&"Data!A1"&OtherData!A1');
    expect(renameSheetInFormula("='Bob''s'!A1+1", "Bob's", "Ann's")).toBe("='Ann''s'!A1+1");

    const opened = openWorkbook(fixture(), 'rich.xlsx');
    await create(opened.sheets);
    w.luckysheet.setSheetName('Renamed Q2', { order: 1 });
    expect(followSheetRename('Q2 Data', 'Renamed Q2')).toBe(1);
    await wait(150);
    const back = reread(serializeWorkbook(sheetsNow(), 'xlsx') as Uint8Array);
    expect(back.SheetNames[1]).toBe('Renamed Q2');
    expect(back.Sheets.Sales.B8).toMatchObject({ f: "'Renamed Q2'!B2*2", v: 42 });
    expect(back.Sheets.Sales.B9.f).toBe("'Bob''s'!A1+1");
  }, 30_000);
});

describe('an old .xls (Excel 97-2003, written by LibreOffice)', () => {
  it('opens with its values, formats, formulas and sheets, and Save writes a new .xlsx without losing them', async () => {
    const xls = Uint8Array.from(atob(XLS_FIXTURE), (c) => c.charCodeAt(0));
    const opened = openWorkbook(xls, 'rich.xls');
    expect(opened.format).toBeNull();                                       // never written back as .xls
    expect(opened.warnings.join(' ')).toMatch(/\.xls cannot be written back/);
    await create(opened.sheets);
    w.luckysheet.setCellValue(1, 1, 2000, { order: 0 });                   // B2
    await wait(150);
    const back = reread(serializeWorkbook(sheetsNow(), 'xlsx', { names: opened.names }) as Uint8Array);
    expect(back.SheetNames).toEqual(['Sales', 'Q2 Data', "Bob's", 'Hidden']);
    expect(back.Workbook?.Sheets?.[3]?.Hidden).toBeTruthy();
    const s = back.Sheets.Sales;
    expect(s.E2.v).toBe(EMOJI_TEXT);
    expect(s.E3.v).toBe('00123');
    expect(s.B2).toMatchObject({ v: 2000 });
    expect(s.B2.w).toBe('$2,000.00');
    expect(s.B7).toMatchObject({ f: 'SUM(B2:B5)', v: 2000 - 987.25 + 1000000 });
    expect(s.B8).toMatchObject({ f: "'Q2 Data'!B2*2", v: 42 });
    expect(s.B9).toMatchObject({ f: "'Bob''s'!A1+1", v: 42 });
    expect(s['!merges']).toEqual([{ s: { r: 9, c: 0 }, e: { r: 9, c: 2 } }]);
  }, 30_000);
});

describe('delimited text, saved back', () => {
  const bytesOf = (s: string) => new TextEncoder().encode(s);
  const roundTrip = async (bytes: Uint8Array, name: string) => {
    const o = openWorkbook(bytes, name);
    await create(o.sheets);
    return { o, out: serializeWorkbook(sheetsNow(), o.format!, { text: o.text }) as string };
  };

  it('keeps a UTF-8 BOM, CRLF and the final line break; rows keep their empty last fields', async () => {
    const src = '﻿name,amount,note\r\nAnn,12.5,\r\nBob,,x\r\n';
    const { out } = await roundTrip(bytesOf(src), 'a.csv');
    expect(out).toBe(src);
  }, 30_000);

  it('keeps semicolons, pipes and tabs, quoting where needed, and no final line break when there was none', async () => {
    for (const [name, src] of [['s.csv', 'a;b\n"x;y";2'], ['p.txt', 'a|b\nx,y|2\n'], ['t.tsv', 'a\tb\n"q\tr"\t2\n']] as const) {
      const { out } = await roundTrip(bytesOf(src), name);
      expect(out, name).toBe(src);
    }
  }, 30_000);

  it('reads UTF-16 with its byte order mark and saves it as UTF-8, saying so', async () => {
    const text = 'name,city\r\nAnn,' + EMOJI_TEXT + '\r\n';
    const le = new Uint8Array(2 + text.length * 2);
    le[0] = 0xff; le[1] = 0xfe;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); le[2 + i * 2] = c & 0xff; le[3 + i * 2] = c >> 8; }
    const { o, out } = await roundTrip(le, 'u16.csv');
    expect(o.warnings.join(' ')).toMatch(/UTF-16.*UTF-8/);
    expect(out).toBe(text);
  }, 30_000);
});
