import { describe, expect, it } from 'vitest';
import tool from './excel-convert';
import { asFile, filesOf, part, run } from './_testkit';
import { D_2024_03_31, grid, makeXlsx, partText, readXlsx } from './_excelTestkit';
import { detectCell, serialToIso } from './_excel';
import { htmlTables, inferColumn, markdownTables, toDelimited, toSql } from './_excelExport';

const book = () => makeXlsx({
  People: [['Name', 'Joined', 'Score', 'Passed', 'Note'], ['Ada', { t: 'n', v: D_2024_03_31, z: 'd-mmm-yy' }, { t: 'n', v: 91.5, z: '0.00' }, true, 'likes "pi", a lot'], ['Żaneta', { t: 'n', v: D_2024_03_31 + 0.5, z: 'yyyy-mm-dd hh:mm' }, 7, false, null]],
  Stock: [['Item', 'Qty'], ['Pen', 12]],
});
const code = async (mode: string, opt = {}, files = { file: [book()] }) => part(await run(tool, mode, files, opt), 'code').value;

describe('type detection', () => {
  it('keeps codes intact and types the rest', () => {
    expect(detectCell('007')).toEqual({ t: 's', v: '007' });
    expect(detectCell('12345678901234567890')?.t).toBe('s');
    expect(detectCell('1,234.50')).toEqual({ t: 'n', v: 1234.5, z: '#,##0.00' });
    expect(detectCell('12.5%')).toEqual({ t: 'n', v: 0.125, z: '0.00%' });
    expect(detectCell('-3e2')).toEqual({ t: 'n', v: -300 });
    expect(detectCell('TRUE')).toEqual({ t: 'b', v: true });
    expect(detectCell('2024-03-31')).toEqual({ t: 'n', v: D_2024_03_31, z: 'yyyy-mm-dd' });
    expect(detectCell('2024-02-30')?.t).toBe('s');
    expect(detectCell('31/03/2024')?.t).toBe('s');
    expect(detectCell('31/03/2024', { dayFirst: true })?.v).toBe(D_2024_03_31);
    expect(detectCell('03/31/2024', { dayFirst: false })?.v).toBe(D_2024_03_31);
    expect(serialToIso(D_2024_03_31)).toBe('2024-03-31');
    expect(serialToIso(D_2024_03_31 + 0.5)).toBe('2024-03-31T12:00:00');
  });
});

describe('workbook to text formats', () => {
  it('CSV: typed values, quoting, one sheet or all', async () => {
    expect(await code('xlsx-to-csv')).toBe('Name,Joined,Score,Passed,Note\nAda,2024-03-31,91.5,TRUE,"likes ""pi"", a lot"\nŻaneta,2024-03-31T12:00:00,7,FALSE,\n');
    expect(await code('xlsx-to-csv', { values: 'formatted', delimiter: ';' })).toContain('Ada;31-Mar-24;91.50;TRUE');
    expect(await code('xlsx-to-csv', { sheets: 'named', sheetName: 'stock' })).toBe('Item,Qty\nPen,12\n');
    const all = filesOf(await run(tool, 'xlsx-to-csv', { file: [book()] }, { sheets: 'all', bom: true }));
    expect(all.map((f) => f.filename)).toEqual(['book-People.csv', 'book-Stock.csv']);
    expect(new Uint8Array(await all[1].blob.arrayBuffer()).slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
    await expect(code('xlsx-to-csv', { sheets: 'named', sheetName: 'Nope' })).rejects.toThrow(/no sheet "Nope".*People, Stock/);
    expect(toDelimited([['=cmd()', -5]], ',', { guardFormulas: true })).toBe("'=cmd(),-5\n");
  });
  it('TSV, JSON, Markdown, XML, HTML', async () => {
    expect(await code('xlsx-to-tsv', { sheets: 'named', sheetName: '2' })).toBe('Item\tQty\nPen\t12\n');
    expect(JSON.parse(await code('xlsx-to-json'))).toEqual([{ Name: 'Ada', Joined: '2024-03-31', Score: 91.5, Passed: true, Note: 'likes "pi", a lot' }, { Name: 'Żaneta', Joined: '2024-03-31T12:00:00', Score: 7, Passed: false, Note: null }]);
    expect(JSON.parse(await code('xlsx-to-json', { empty: 'omit' }))[1]).not.toHaveProperty('Note');
    expect(JSON.parse(await code('xlsx-to-json', { sheets: 'all', shape: 'arrays' })).Stock).toEqual([['Item', 'Qty'], ['Pen', 12]]);
    expect(JSON.parse(await code('xlsx-to-json', { types: 'formatted' }))[0].Score).toBe('91.50');
    expect(await code('xlsx-to-markdown', { sheets: 'named', sheetName: 'Stock' })).toBe('| Item | Qty |\n| ---- | --: |\n| Pen  |  12 |\n');
    expect(await code('xlsx-to-xml', { sheets: 'named', sheetName: 'Stock' })).toBe('<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n  <row>\n    <Item>Pen</Item>\n    <Qty>12</Qty>\n  </row>\n</rows>\n');
    const html = part(await run(tool, 'xlsx-to-html', { file: [book()] }, { page: 'table' }), 'html');
    expect(html.source).toContain('<th>Name</th>');
    expect(html.source).toContain('<td class="n">91.5</td>');
    expect(html.source).toContain('likes &quot;pi&quot;');
  });
  it('SQL: inferred types per dialect', async () => {
    const pg = await code('xlsx-to-sql');
    expect(pg).toContain('CREATE TABLE "people" (\n  "name" TEXT NOT NULL,\n  "joined" TIMESTAMP NOT NULL,\n  "score" NUMERIC NOT NULL,\n  "passed" BOOLEAN NOT NULL,\n  "note" TEXT\n);');
    expect(pg).toContain(`('Ada', '2024-03-31', 91.5, TRUE, 'likes "pi", a lot')`);
    expect(pg).toContain(`('Żaneta', '2024-03-31 12:00:00', 7, FALSE, NULL)`);
    const ms = await code('xlsx-to-sql', { dialect: 'sqlserver', sheets: 'named', sheetName: 'Stock', table: 'My Stock', drop: true });
    expect(ms).toBe("DROP TABLE IF EXISTS [my_stock];\n\nCREATE TABLE [my_stock] (\n  [item] NVARCHAR(255) NOT NULL,\n  [qty] INT NOT NULL\n);\n\nINSERT INTO [my_stock] ([item], [qty]) VALUES (N'Pen', 12);\n");
    expect(toSql([['a'], ["O'Brien\\"]], { dialect: 'mysql', create: false })).toBe("INSERT INTO `data` (`a`) VALUES ('O''Brien\\\\');\n");
    expect(inferColumn([1, 3000000000, null]).type).toBe('bigint');
    expect(inferColumn([1, 'x']).type).toBe('text');
  });
  it('PDF through the backend browser engine gets a table per sheet', async () => {
    let sent = '';
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)).html; return new Response(new Blob(['%PDF-1.7'])); }) as never;
    try {
      const out = await run(tool, 'xlsx-to-pdf', { file: [book()] }, {}, {}, { base: 'http://x', json: async () => ({ available: true }) });
      expect(part(out, 'kv').rows.find((r) => r.label === 'Method')!.value).toMatch(/browser engine/);
      expect(sent).toContain('<h2>People</h2>');
      expect(sent).toContain('<thead><tr><th>Name</th>');
      expect(sent).toContain('<td class="n">91.50</td>');
    } finally { globalThis.fetch = realFetch; }
  });
  it('PDF on this device when the backend is off', async () => {
    const out = await run(tool, 'xlsx-to-pdf', { file: [book()] });
    const [pdf] = filesOf(out);
    expect(pdf.filename).toBe('book.pdf');
    const { PDFDocument } = await import('pdf-lib');
    expect((await PDFDocument.load(new Uint8Array(await pdf.blob.arrayBuffer()))).getPageCount()).toBe(2);
    expect(part(out, 'kv').rows.find((r) => r.label === 'Method')!.value).toMatch(/plain grid/);
  });
});

describe('text formats to workbook', () => {
  it('CSV: types, header style, frozen row, filter, widths', async () => {
    const out = await run(tool, 'csv-to-xlsx', {}, {}, { src: 'id;joined;share;name\n007;2024-03-31;12,5%;"Ada; L"\n8;x;1.234,5;Bo\n' });
    const [f] = filesOf(out);
    expect(f.filename).toBe('data.xlsx');
    const wb = await readXlsx(f.blob);
    const ws = wb.Sheets[wb.SheetNames[0]];
    expect(ws.A2).toMatchObject({ t: 's', v: '007' });
    expect(ws.B2).toMatchObject({ t: 'n', v: D_2024_03_31 });
    expect(ws.B2.w).toBe('2024-03-31');
    expect(ws.D2.v).toBe('Ada; L');
    expect(ws.A3).toMatchObject({ t: 'n', v: 8 });
    expect(ws['!autofilter']?.ref).toBe('A1:D3');
    const sheet = await partText(f.blob, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    const styled = /<c r="A1" t="str" s="(\d+)"/.exec(sheet) ?? /<c r="A1"[^>]* s="(\d+)"/.exec(sheet);
    expect(styled).toBeTruthy();
    const styles = await partText(f.blob, 'xl/styles.xml');
    expect(styles).toContain('<b/>');
    expect(styles).toContain('FFD9E1F2');
    expect(part(out, 'kv').rows.find((r) => r.label.startsWith('Stored as'))!.value).toBe('2');
  });
  it('CSV files become sheets; detection can be turned off', async () => {
    const out = await run(tool, 'csv-to-xlsx', { file: [asFile('a,b\n1,2\n', 'north.csv'), asFile('a\tb\n3\t4\n', 'south.tsv')] }, { detect: false, styleHeader: false, freeze: false });
    const wb = await readXlsx(filesOf(out)[0].blob);
    expect(wb.SheetNames).toEqual(['north', 'south']);
    expect(grid(wb, 'south')).toEqual([['a', 'b'], ['3', '4']]);
  });
  it('JSON: nested keys, arrays, several sheets', async () => {
    const out = await run(tool, 'json-to-xlsx', {}, {}, { src: JSON.stringify({ people: [{ name: 'Ada', address: { city: 'London' }, tags: ['a', 'b'], born: '1990-12-10', id: '007' }, { name: 'Bo', extra: 1 }], stock: [['Pen', 12]] }) });
    const wb = await readXlsx(filesOf(out)[0].blob);
    expect(wb.SheetNames).toEqual(['people', 'stock']);
    expect(grid(wb, 'people')[0]).toEqual(['name', 'address.city', 'tags', 'born', 'id', 'extra']);
    expect(wb.Sheets.people.B2.v).toBe('London');
    expect(wb.Sheets.people.C2.v).toBe('a, b');
    expect(wb.Sheets.people.D2.t).toBe('n');
    expect(wb.Sheets.people.E2).toMatchObject({ t: 's', v: '007' });
    expect(wb.Sheets.people.F3.v).toBe(1);
    await expect(run(tool, 'json-to-xlsx', {}, {}, { src: '{oops' })).rejects.toThrow(/not valid JSON/);
  });
  it('HTML tables and Markdown tables', async () => {
    expect(htmlTables('<table id="t"><tr><th colspan="2">Head</th></tr><tr><td rowspan="2">a</td><td>b<br>c</td></tr><tr><td>d</td></tr></table>')[0]).toEqual({ name: 't', rows: [['Head', ''], ['a', 'b\nc'], ['', 'd']] });
    const h = await run(tool, 'html-table-to-xlsx', {}, {}, { src: '<h1>x</h1><table><caption>Prices</caption><tr><th>Item</th><th>Price</th></tr><tr><td>Pen</td><td>1.50</td></tr></table>' });
    const hw = await readXlsx(filesOf(h)[0].blob);
    expect(hw.SheetNames).toEqual(['Prices']);
    expect(grid(hw)).toEqual([['Item', 'Price'], ['Pen', 1.5]]);
    expect(markdownTables('## Stock\n\n| **Item** | Qty |\n|---|--:|\n| a \\| b | 2 |\n| `x|y` | [l](http://e) |\n')).toEqual([{ name: 'Stock', rows: [['Item', 'Qty'], ['a | b', '2'], ['x|y', 'l']] }]);
    const m = await run(tool, 'markdown-table-to-xlsx', {}, {}, { src: '| Item | Qty |\n| --- | --- |\n| Pen | 12 |\n' });
    expect(grid(await readXlsx(filesOf(m)[0].blob))).toEqual([['Item', 'Qty'], ['Pen', 12]]);
    await expect(run(tool, 'markdown-table-to-xlsx', {}, {}, { src: 'no table here' })).rejects.toThrow(/No Markdown table/);
  });
});
