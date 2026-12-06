/** Spreadsheet file reading and writing: real .xlsx bytes out and back in, CSV/TSV, JSON. */
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import * as XLSX from 'xlsx';
import { emptySheet, isDateFormat, toGrid, usedSize, type LCell, type LSheet } from '@/sheet/model';
import { writeXlsx, safeSheetNames, paneXml, bordersOf } from '@/sheet/xlsx-write';
import { readSpreadsheet, applyTint, frozenFromPane } from '@/sheet/xlsx-read';
import { detectDelimiter, readDelimited, writeDelimited, typedCell, decodeText } from '@/sheet/delimited';
import { jsonToSheets, sheetToRecords, workbookToJson, sheetToHtmlTable, workbookToPrintHtml } from '@/sheet/export';

const cellAt = (s: LSheet, r: number, c: number): LCell | undefined => s.celldata?.find((x) => x.r === r && x.c === c)?.v ?? undefined;

function sample(): LSheet[] {
  const a = emptySheet('Budget', 0);
  a.celldata = [
    { r: 0, c: 0, v: { v: 'Item', m: 'Item', bl: 1, bg: '#1F4E78', fc: '#FFFFFF', ht: 0, fs: 12, ff: 'Arial', ct: { fa: 'General', t: 'g' } } },
    { r: 0, c: 1, v: { v: 'Amount', m: 'Amount', bl: 1, it: 1, un: 1, cl: 1, ct: { fa: 'General', t: 'g' } } },
    { r: 1, c: 0, v: { v: 'Rent & "utilities" <a>', m: 'Rent', ct: { fa: 'General', t: 'g' }, tb: 2, vt: 1 } },
    { r: 1, c: 1, v: { v: 1234.5, m: '1,234.50', ct: { fa: '#,##0.00', t: 'n' } } },
    { r: 2, c: 0, v: { v: 'Share', m: 'Share', ct: { fa: 'General', t: 'g' } } },
    { r: 2, c: 1, v: { v: 0.125, m: '12.50%', ct: { fa: '0.00%', t: 'n' } } },
    { r: 3, c: 0, v: { v: 45000, m: '2023-03-15', ct: { fa: 'yyyy-mm-dd', t: 'd' } } },
    { r: 3, c: 1, v: { v: 1234.625, m: '1234.625', f: '=B2+B3', ct: { fa: '0.000', t: 'n' } } },
    { r: 4, c: 0, v: { v: true, m: 'TRUE', ct: { fa: 'General', t: 'b' } } },
    { r: 5, c: 0, v: { v: 'Total', m: 'Total', mc: { r: 5, c: 0, rs: 1, cs: 2 }, ct: { fa: 'General', t: 'g' } } },
    { r: 5, c: 1, v: { mc: { r: 5, c: 0 } } },
    { r: 6, c: 0, v: { v: 'site', m: 'site', ct: { fa: 'General', t: 'g' } } },
  ];
  a.config = {
    merge: { '5_0': { r: 5, c: 0, rs: 1, cs: 2 } },
    columnlen: { 0: 180, 1: 96 }, rowlen: { 0: 32 }, colhidden: { 3: 0 }, rowhidden: { 8: 0 },
    borderInfo: [
      { rangeType: 'range', borderType: 'border-all', style: 1, color: '#ff0000', range: [{ row: [0, 1], column: [0, 1] }] },
      { rangeType: 'cell', value: { row_index: 7, col_index: 2, b: { style: 13, color: '#00ff00' } } },
    ],
  };
  a.frozen = { type: 'rangeBoth', range: { row_focus: 0, column_focus: 0 } };
  a.color = '#ff8800';
  a.showGridLines = 0;
  a.filter_select = { row: [0, 4], column: [0, 1] };
  a.hyperlink = { '6_0': { linkType: 'external', linkAddress: 'https://example.com/?a=1&b=2', linkTooltip: 'Example' } };
  a.dataVerification = {
    '1_2': { type: 'dropdown', type2: null, value1: 'Yes,No,Maybe', value2: '' }, '2_2': { type: 'dropdown', type2: null, value1: 'Yes,No,Maybe', value2: '' },
    '1_3': { type: 'number_integer', type2: 'bw', value1: '1', value2: '10' },
  };
  a.luckysheet_conditionformat_save = [
    { type: 'default', cellrange: [{ row: [1, 4], column: [1, 1] }], format: { textColor: '#ff0000', cellColor: '#ffff00' }, conditionName: 'greaterThan', conditionRange: [], conditionValue: [100] },
    { type: 'default', cellrange: [{ row: [1, 4], column: [0, 0] }], format: { textColor: '#000000', cellColor: '#00ff00' }, conditionName: 'textContains', conditionRange: [], conditionValue: ['Rent'] },
    { type: 'default', cellrange: [{ row: [1, 4], column: [1, 1] }], format: { textColor: '#000000', cellColor: '#cccccc' }, conditionName: 'last10%', conditionRange: [], conditionValue: [20] },
    { type: 'colorGradation', cellrange: [{ row: [1, 4], column: [1, 1] }], format: ['rgb(99, 190, 123)', 'rgb(255, 235, 132)', 'rgb(248, 105, 107)'] },
    { type: 'dataBar', cellrange: [{ row: [1, 4], column: [1, 1] }], format: ['#638ec6', '#ffffff'] },
    { type: 'icons', cellrange: [{ row: [1, 4], column: [1, 1] }], format: { len: 3 } },
  ];
  const b = emptySheet('Data: [raw]/2', 1);
  b.celldata = [{ r: 2, c: 2, v: { v: 7, m: '7', ct: { fa: 'General', t: 'n' } } }, { r: 3, c: 2, v: { v: 14, m: '14', f: '=C3*2', ct: { fa: 'General', t: 'n' } } }];
  b.frozen = { type: 'rangeRow', range: { row_focus: 2, column_focus: 0 } };
  const c = emptySheet('Hidden', 2); c.hide = 1;
  c.celldata = [{ r: 0, c: 0, v: { v: 'x', m: 'x', ct: { fa: 'General', t: 'g' } } }];
  return [a, b, c];
}

describe('xlsx writer', () => {
  it('produces a workbook SheetJS reads: values, formulas, formats, merges, widths, sheets', () => {
    const wb = XLSX.read(writeXlsx(sample()), { type: 'array', cellFormula: true, cellNF: true, cellStyles: true });
    expect(wb.SheetNames).toEqual(['Budget', 'Data   raw  2', 'Hidden']);
    expect(wb.Workbook?.Sheets?.[2].Hidden).toBe(1);
    const ws = wb.Sheets.Budget;
    expect(ws.A1.v).toBe('Item');
    expect(ws.A2.v).toBe('Rent & "utilities" <a>');
    expect(ws.B2).toMatchObject({ t: 'n', v: 1234.5, z: '#,##0.00', w: '1,234.50' });
    expect(ws.B3).toMatchObject({ v: 0.125, w: '12.50%' });
    expect(ws.A4.v).toBe(45000);
    expect(isDateFormat(String(ws.A4.z))).toBe(true);
    expect(ws.B4).toMatchObject({ t: 'n', v: 1234.625, f: 'B2+B3' });
    expect(ws.A5).toMatchObject({ t: 'b', v: true });
    expect(ws['!merges']).toEqual([{ s: { r: 5, c: 0 }, e: { r: 5, c: 1 } }]);
    expect(ws['!cols']![0].width).toBe(25);
    expect(ws['!cols']![3].hidden).toBe(true);
    expect(ws['!rows']![0].hpt).toBe(24);
    expect(ws['!rows']![8].hidden).toBe(true);
    expect(ws['!autofilter']?.ref).toBe('A1:B5');
    expect(wb.Sheets['Data   raw  2'].C4.f).toBe('C3*2');
  });

  it('writes well-formed parts with styles, panes, validation and links', () => {
    const files = unzipSync(writeXlsx(sample()));
    const text = (p: string) => strFromU8(files[p]);
    const parser = new DOMParser();
    for (const p of Object.keys(files)) expect(parser.parseFromString(text(p), 'application/xml').querySelector('parsererror'), p).toBeNull();
    const s1 = text('xl/worksheets/sheet1.xml');
    expect(s1).toContain('<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>');
    expect(s1).toContain('showGridLines="0"');
    expect(s1).toContain('<tabColor rgb="FFFF8800"/>');
    expect(s1).toContain('<dataValidation type="list"');
    expect(s1).toContain('sqref="C2:C3"');
    expect(s1).toContain('<formula1>"Yes,No,Maybe"</formula1>');
    expect(s1).toContain('<dataValidation type="whole" operator="between"');
    expect(text('xl/worksheets/_rels/sheet1.xml.rels')).toContain('Target="https://example.com/?a=1&amp;b=2" TargetMode="External"');
    expect(text('xl/worksheets/sheet2.xml')).toContain('<pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>');
    const styles = text('xl/styles.xml');
    expect(styles).toContain('<fgColor rgb="FF1F4E78"/>');
    expect(styles).toContain('<b/><i/><strike/><u/>');
    expect(styles).toContain('<left style="thin"><color rgb="FFFF0000"/></left>');
    expect(styles).toContain('<bottom style="thick"><color rgb="FF00FF00"/></bottom>');
    expect(styles).toContain('formatCode="yyyy-mm-dd"');
    expect(styles).toContain('<dxfs count="3">');
    // sections of a worksheet must come in the order the schema fixes, or Excel reports the file as damaged
    expect(s1).toContain('<cfRule type="cellIs" operator="greaterThan" dxfId="0" priority="1"><formula>100</formula></cfRule>');
    expect(s1).toContain('<cfRule type="top10" rank="20" percent="1" bottom="1" dxfId="2" priority="3"/>');
    expect(s1).toContain('<colorScale><cfvo type="min"/><cfvo type="percentile" val="50"/><cfvo type="max"/><color rgb="FFF8696B"/><color rgb="FFFFEB84"/><color rgb="FF63BE7B"/></colorScale>');
    expect(s1).toContain('<cfRule type="iconSet" priority="6"><iconSet iconSet="3TrafficLights1"><cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="percent" val="67"/></iconSet></cfRule>');
    const order = ['<sheetPr', '<dimension', '<sheetViews', '<sheetFormatPr', '<cols', '<sheetData', '<autoFilter', '<mergeCells', '<conditionalFormatting', '<dataValidations', '<hyperlinks', '<pageMargins'].map((t) => s1.indexOf(t));
    expect(order.every((v) => v >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });

  it('round-trips through its own reader, styles and frozen panes included', () => {
    const { sheets, warnings } = readSpreadsheet(writeXlsx(sample()), 'budget.xlsx');
    expect(warnings).toEqual([]);
    expect(sheets.map((s) => s.name)).toEqual(['Budget', 'Data   raw  2', 'Hidden']);
    const [a, b, c] = sheets;
    expect(c.hide).toBe(1);
    expect(a.status).toBe(1);
    expect(cellAt(a, 0, 0)).toMatchObject({ v: 'Item', bl: 1, bg: '#1F4E78', fc: '#FFFFFF', ht: 0, fs: 12, ff: 'Arial' });
    expect(cellAt(a, 0, 1)).toMatchObject({ bl: 1, it: 1, un: 1, cl: 1 });
    expect(cellAt(a, 1, 0)).toMatchObject({ tb: 2, vt: 1 });
    expect(cellAt(a, 1, 1)).toMatchObject({ v: 1234.5, m: '1,234.50', ct: { fa: '#,##0.00', t: 'n' } });
    expect(cellAt(a, 3, 0)).toMatchObject({ v: 45000, ct: { fa: 'yyyy-mm-dd', t: 'd' } });
    expect(cellAt(a, 3, 1)).toMatchObject({ v: 1234.625, f: '=B2+B3' });
    expect(a.calcChain).toEqual([expect.objectContaining({ r: 3, c: 1, index: '0', func: [true, 1234.625, '=B2+B3'] })]);
    expect(cellAt(a, 4, 0)).toMatchObject({ v: true, ct: { t: 'b' } });
    expect(a.config.merge).toEqual({ '5_0': { r: 5, c: 0, rs: 1, cs: 2 } });
    expect(cellAt(a, 5, 0)?.mc).toEqual({ r: 5, c: 0, rs: 1, cs: 2 });
    expect(cellAt(a, 5, 1)).toEqual({ mc: { r: 5, c: 0 } });
    expect(a.config.columnlen).toMatchObject({ 0: 180, 1: 96 });
    expect(a.config.rowlen).toMatchObject({ 0: 32 });
    expect(a.config.colhidden).toHaveProperty('3');
    expect(a.config.rowhidden).toHaveProperty('8');
    expect(a.frozen).toEqual({ type: 'both' });
    expect(b.frozen).toEqual({ type: 'rangeRow', range: { row_focus: 2, column_focus: 0 } });
    expect(a.color).toBe('#FF8800');
    expect(a.showGridLines).toBe(0);
    expect(a.filter_select).toEqual({ row: [0, 4], column: [0, 1] });
    expect(a.hyperlink?.['6_0']).toMatchObject({ linkType: 'external', linkAddress: 'https://example.com/?a=1&b=2', linkTooltip: 'Example' });
    expect(a.dataVerification?.['2_2']).toMatchObject({ type: 'dropdown', value1: 'Yes,No,Maybe' });
    expect(a.dataVerification?.['1_3']).toMatchObject({ type: 'number_integer', type2: 'bw', value1: '1', value2: '10' });
    expect(a.luckysheet_conditionformat_save).toEqual([
      { type: 'default', cellrange: [{ row: [1, 4], column: [1, 1] }], format: { textColor: '#FF0000', cellColor: '#FFFF00' }, conditionName: 'greaterThan', conditionRange: [], conditionValue: [100] },
      { type: 'default', cellrange: [{ row: [1, 4], column: [0, 0] }], format: { textColor: '#000000', cellColor: '#00FF00' }, conditionName: 'textContains', conditionRange: [], conditionValue: ['Rent'] },
      { type: 'default', cellrange: [{ row: [1, 4], column: [1, 1] }], format: { textColor: '#000000', cellColor: '#CCCCCC' }, conditionName: 'last10%', conditionRange: [], conditionValue: [20] },
      { type: 'colorGradation', cellrange: [{ row: [1, 4], column: [1, 1] }], format: ['#63BE7B', '#FFEB84', '#F8696B'] },
      { type: 'dataBar', cellrange: [{ row: [1, 4], column: [1, 1] }], format: ['#638EC6', '#ffffff'] },
      { type: 'icons', cellrange: [{ row: [1, 4], column: [1, 1] }], format: { len: '3', leftMin: '0', top: '4' } },
    ]);
    const borders = bordersOf(a);
    expect(borders.get('0_0')).toEqual({ l: { style: 1, color: '#FF0000' }, r: { style: 1, color: '#FF0000' }, t: { style: 1, color: '#FF0000' }, b: { style: 1, color: '#FF0000' } });
    expect(borders.get('7_2')).toEqual({ b: { style: 13, color: '#00FF00' } });
    // a second trip changes nothing that matters
    const again = readSpreadsheet(writeXlsx(sheets), 'budget.xlsx').sheets;
    expect(toGrid(again[0])).toEqual(toGrid(a));
    expect(bordersOf(again[0]).get('0_0')).toEqual(borders.get('0_0'));
    expect(again[0].frozen).toEqual(a.frozen);
  });

  it('reads the 2D data the grid hands back as well as sparse cells', () => {
    const s = emptySheet('Live', 0);
    delete s.celldata;
    s.data = [[{ v: 1, m: '1', ct: { fa: 'General', t: 'n' } }, null], [null, { v: 2, m: '2', f: '=A1+1', ct: { fa: 'General', t: 'n' } }], [null, null]];
    expect(usedSize(s)).toEqual({ rows: 2, cols: 2 });
    const wb = XLSX.read(writeXlsx([s]), { type: 'array', cellFormula: true });
    expect(wb.Sheets.Live.A1.v).toBe(1);
    expect(wb.Sheets.Live.B2.f).toBe('A1+1');
  });

  it('reads a workbook written by another program (SheetJS), and an old .xls', () => {
    const ws = XLSX.utils.aoa_to_sheet([[1, 'a,b'], [2, null], [null, null], ['Total', null]]);
    ws.A3 = { t: 'n', v: 3, f: 'SUM(A1:A2)' };
    ws['!merges'] = [{ s: { r: 3, c: 0 }, e: { r: 3, c: 1 } }];
    ws['!cols'] = [{ wch: 20 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Numbers');
    const x = readSpreadsheet(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })), 'n.xlsx').sheets[0];
    expect(cellAt(x, 2, 0)).toMatchObject({ v: 3, f: '=SUM(A1:A2)' });
    expect(x.config.merge).toEqual({ '3_0': { r: 3, c: 0, rs: 1, cs: 2 } });
    expect(x.config.columnlen?.[0]).toBeGreaterThan(120);
    expect(x.row).toBeGreaterThanOrEqual(84);
    const old = readSpreadsheet(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xls' })), 'n.xls');
    expect(cellAt(old.sheets[0], 0, 1)?.v).toBe('a,b');
    expect(old.warnings.join(' ')).toMatch(/\.xls/);
  });

  it('keeps helpers honest', () => {
    expect(safeSheetNames(['a/b', 'A b', '', 'x'.repeat(40), 'x'.repeat(40)])).toEqual(['a b', 'A b (2)', 'Sheet3', 'x'.repeat(31), `${'x'.repeat(27)} (2)`]);
    expect(paneXml({ type: 'row' })).toContain('ySplit="1" topLeftCell="A2" activePane="bottomLeft"');
    expect(paneXml({ type: 'cancel' })).toBe('');
    expect(frozenFromPane(2, 0)).toEqual({ type: 'rangeColumn', range: { row_focus: 0, column_focus: 1 } });
    expect(applyTint('4472C4', 0)).toBe('4472C4');
    expect(applyTint('000000', 0.5)).toBe('808080');
    expect(applyTint('FFFFFF', -0.5)).toBe('808080');
    expect(isDateFormat('0.00')).toBe(false);
    expect(isDateFormat('[Red]#,##0')).toBe(false);
    expect(isDateFormat('m/d/yy')).toBe(true);
    expect(isDateFormat('[h]:mm:ss')).toBe(true);
    expect(isDateFormat('"day" 0')).toBe(false);
  });
});

describe('delimited text', () => {
  it('detects the delimiter, ignoring delimiters inside quotes', () => {
    expect(detectDelimiter('a,b,c\n1,2,3\n')).toBe(',');
    expect(detectDelimiter('a;b;c\n"1,5";2;3\n"2,5";3;4')).toBe(';');
    expect(detectDelimiter('a\tb\n1,5\t2\n')).toBe('\t');
    expect(detectDelimiter('a|b|c\n1|2|3')).toBe('|');
    expect(detectDelimiter('sep=;\na;b\n')).toBe(';');
    expect(detectDelimiter('"x, y, z";1\n"p, q";2\n')).toBe(';');
    expect(detectDelimiter('single')).toBe(',');
  });

  it('types values the way a spreadsheet does and leaves the ambiguous ones as text', () => {
    expect(typedCell('42')).toMatchObject({ v: 42, ct: { t: 'n' } });
    expect(typedCell('-1.5e3')).toMatchObject({ v: -1500 });
    expect(typedCell('007')).toMatchObject({ v: '007' });
    expect(typedCell('12345678901234567890')).toMatchObject({ v: '12345678901234567890' });
    // the number format keeps the decimals as written, so the text comes back unchanged on save
    expect(typedCell('1,234.5')).toMatchObject({ v: 1234.5, m: '1,234.5', ct: { fa: '#,##0.0' } });
    expect(typedCell('12.5%')).toMatchObject({ v: 0.125, m: '12.5%', ct: { fa: '0.0%' } });
    expect(typedCell('1.50')).toMatchObject({ v: 1.5, m: '1.50', ct: { fa: '0.00' } });
    expect(typedCell('1.5')).toMatchObject({ v: 1.5, m: '1.5', ct: { fa: 'General' } });
    expect(typedCell('TRUE')).toMatchObject({ v: true, ct: { t: 'b' } });
    expect(typedCell('2024-02-29')).toMatchObject({ v: 45351, ct: { fa: 'yyyy-mm-dd', t: 'd' } });
    expect(typedCell('2024-02-30')).toMatchObject({ v: '2024-02-30' });
    expect(typedCell('=1+1')).toMatchObject({ v: '=1+1' });
    expect(typedCell('=1+1', { formulas: true })).toMatchObject({ f: '=1+1' });
    expect(typedCell('42', { typed: false })).toMatchObject({ v: '42', ct: { fa: '@' } });
    expect(typedCell('')).toBeNull();
  });

  it('reads CSV and TSV with quotes, line breaks and a byte order mark, and writes them back', () => {
    const csv = '﻿name;note;qty\r\n"Smith; J";"line1\nline2";3\r\n"say ""hi""";;4,5\r\n\r\n';
    const res = readDelimited(csv, 'people');
    expect(res.delimiter).toBe(';');
    expect([res.rows, res.columns]).toEqual([3, 3]);
    expect(toGrid(res.sheet)).toEqual([['name', 'note', 'qty'], ['Smith; J', 'line1\nline2', 3], ['say "hi"', null, '4,5']]);
    expect(writeDelimited(res.sheet, { delimiter: ';', newline: '\n' })).toBe('name;note;qty\n"Smith; J";"line1\nline2";3\n"say ""hi""";;4,5');
    expect(writeDelimited(res.sheet, { delimiter: '\t', newline: '\n' }).split('\n').pop()).toBe('"say ""hi"""\t\t4,5');
    expect(writeDelimited(res.sheet, { bom: true }).charCodeAt(0)).toBe(0xfeff);
    expect(readDelimited('a,b\n1,2', 'x', { delimiter: '\t' }).columns).toBe(1);
    expect(readDelimited('a,"b\n1,2', 'x').warnings.length).toBe(1);
  });

  it('writes displayed text or raw values', () => {
    const s = emptySheet();
    s.celldata = [{ r: 0, c: 0, v: { v: 0.5, m: '50%', ct: { fa: '0%', t: 'n' } } }, { r: 0, c: 1, v: { v: ' padded', m: ' padded' } }];
    expect(writeDelimited(s)).toBe('50%," padded"');
    expect(writeDelimited(s, { values: 'raw' })).toBe('0.5," padded"');
  });

  it('decodes UTF-8, UTF-16 and falls back to Windows-1252', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe('a');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0x00]))).toBe('a');
    expect(decodeText(new TextEncoder().encode('é€'))).toBe('é€');
    expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe('café');
  });
});

describe('JSON and print output', () => {
  it('writes records or rows and reads both back', () => {
    const s = readDelimited('id,name,id\n1,Ann,x\n2,Bob,y\n', 'People').sheet;
    expect(sheetToRecords(s)).toEqual([{ id: 1, name: 'Ann', id_2: 'x' }, { id: 2, name: 'Bob', id_2: 'y' }]);
    expect(JSON.parse(workbookToJson([s], s, { shape: 'rows' }))).toEqual([['id', 'name', 'id'], [1, 'Ann', 'x'], [2, 'Bob', 'y']]);
    expect(Object.keys(JSON.parse(workbookToJson([s], s, { allSheets: true })))).toEqual(['People']);
    const back = jsonToSheets(JSON.stringify([{ a: 1, b: 'x' }, { a: 2, c: true }]));
    expect(toGrid(back[0])).toEqual([['a', 'b', 'c'], [1, 'x', null], [2, null, true]]);
    const multi = jsonToSheets(JSON.stringify({ One: [[1, 2]], Two: [{ k: '007' }] }));
    expect(multi.map((x) => x.name)).toEqual(['One', 'Two']);
    expect(toGrid(multi[1])).toEqual([['k'], ['007']]);
    expect(() => jsonToSheets('5')).toThrow(/single value/);
  });

  it('builds a print table with merges, styles and escaped text', () => {
    const [a] = sample();
    const html = sheetToHtmlTable(a);
    expect(html).toContain('colspan="2"');
    expect(html).toContain('background:#1F4E78');
    expect(html).toContain('Rent');
    expect(html).not.toContain('<a>');
    expect(html).toContain('border-left:1px solid #FF0000');
    const page = workbookToPrintHtml(sample(), { title: 'T <x>' });
    expect(page).toContain('<title>T &lt;x&gt;</title>');
    expect(page).not.toContain('Hidden</h2>');
    expect(page.match(/<section/g)!.length).toBe(2);
  });
});
