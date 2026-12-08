import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import tool from './excel-tools';
import { replaceAcrossRuns } from './_excelPkg';
import { asFile, filesOf, part, run } from './_testkit';
import { D_2024_03_31, grid, makeXlsx, partText, readXlsx, XLSX } from './_excelTestkit';

const kvOf = (o: Parameters<typeof part>[0], label: string) => part(o, 'kv').rows.find((r) => r.label === label)?.value;
const book = async (o: Parameters<typeof filesOf>[0]) => readXlsx(filesOf(o)[0].blob);

/** Add raw parts to a SheetJS-written workbook, for the features SheetJS does not write. */
async function patch(file: File, fn: (z: JSZip) => Promise<void> | void): Promise<File> {
  const z = await JSZip.loadAsync(new Uint8Array(await file.arrayBuffer()));
  await fn(z);
  return asFile(await z.generateAsync({ type: 'uint8array' }), file.name);
}
const edit = async (z: JSZip, path: string, f: (s: string) => string) => { z.file(path, f(await z.file(path)!.async('string'))); };

describe('merge, split, combine', () => {
  it('appends rows with header matching and a source column', async () => {
    const out = await run(tool, 'xlsx-merge', { files: [asFile('Name,Total\nAda,10\n\nBo,5\n', 'jan.csv'), makeXlsx({ S: [['total', 'Name', 'Region'], [7, 'Cy', 'N']] }, 'feb.xlsx')] }, { how: 'append' });
    expect(grid(await book(out))).toEqual([['Source file', 'Name', 'Total', 'Region'], ['jan.csv', 'Ada', 10, null], ['jan.csv', 'Bo', 5, null], ['feb.xlsx', 'Cy', 7, 'N']]);
    expect(kvOf(out, 'Rows')).toBe('3');
  });
  it('puts sheets side by side and renames clashes', async () => {
    const out = await run(tool, 'xlsx-merge', { files: [makeXlsx({ Data: [['a'], [1]] }, 'one.xlsx'), makeXlsx({ Data: [['b'], [2]], Extra: [['c']] }, 'two.xlsx')] });
    const wb = await book(out);
    expect(wb.SheetNames).toEqual(['Data', 'two Data', 'Extra']);
    expect(grid(wb, 'two Data')).toEqual([['b'], [2]]);
  });
  it('splits by column value, by rows, and by sheet', async () => {
    const f = () => makeXlsx({ S: [['Region', 'Amt'], ['North', 1], ['South', 2], ['North', 3], [null, 4]] }, 'sales.xlsx');
    const byCol = filesOf(await run(tool, 'xlsx-split', { file: [f()] }, { column: 'region' }));
    expect(byCol.map((x) => x.filename)).toEqual(['sales-North.xlsx', 'sales-South.xlsx', 'sales-(blank).xlsx']);
    expect(grid(await readXlsx(byCol[0].blob))).toEqual([['Region', 'Amt'], ['North', 1], ['North', 3]]);
    const sheets = await book(await run(tool, 'xlsx-split', { file: [f()] }, { by: 'rows', rows: 3, out: 'sheets' }));
    expect(sheets.SheetNames).toEqual(['part-001', 'part-002']);
    expect(grid(sheets, 'part-002')).toEqual([['Region', 'Amt'], [null, 4]]);
    const csv = filesOf(await run(tool, 'xlsx-split', { file: [f()] }, { column: 'A', out: 'csv' }));
    expect(await csv[1].blob.text()).toBe('Region,Amt\nSouth,2\n');
    const perSheet = filesOf(await run(tool, 'xlsx-split', { file: [makeXlsx({ A: [[1]], B: [[2]] })] }, { by: 'sheets' }));
    expect(perSheet.map((x) => x.filename)).toEqual(['book-A.xlsx', 'book-B.xlsx']);
    await expect(run(tool, 'xlsx-split', { file: [f()] }, { column: 'Nope' })).rejects.toThrow(/no column "Nope"/);
  });
  it('combines sheets into one', async () => {
    const out = await run(tool, 'xlsx-combine-sheets', { file: [makeXlsx({ Jan: [['Name', 'Amt'], ['a', 1]], Feb: [['Amt', 'Name'], [2, 'b']], Hid: [['Name'], ['z']] }, 'b.xlsx', (wb) => { wb.Workbook = { Sheets: [{}, {}, { Hidden: 1 }] }; })] });
    expect(grid(await book(out))).toEqual([['Sheet', 'Name', 'Amt'], ['Jan', 'a', 1], ['Feb', 'b', 2]]);
  });
});

describe('compare', () => {
  const a = () => makeXlsx({ S: [['ID', 'Name', 'Amt'], [1, 'Ada', 10], [2, 'Bo', 20], [3, 'Cy', 30]], Old: [['x']] }, 'a.xlsx');
  it('by position', async () => {
    const out = await run(tool, 'xlsx-compare', { a: [a()], b: [makeXlsx({ S: [['ID', 'Name', 'Amt'], [1, 'Ada', 11], [2, 'Bo', null], [3, 'Cy', 30], [4, 'Di', 40]], New: [['y']] }, 'b.xlsx')] });
    expect(kvOf(out, 'Differing cells')).toBe('5');
    expect(kvOf(out, 'S')).toBe('1 changed, 3 added, 1 removed');
    expect(kvOf(out, 'New')).toBe('only in the changed workbook');
    expect(kvOf(out, 'Old')).toBe('only in the original workbook');
    expect(part(out, 'table').rows.slice(0, 2)).toEqual([['S', 'C2', 'changed', '10', '11'], ['S', 'C3', 'removed', '20', '']]);
    const [f] = filesOf(out);
    const sheet = await partText(f.blob, 'xl/worksheets/sheet1.xml'), styles = await partText(f.blob, 'xl/styles.xml');
    const fillOf = (ref: string) => { const s = new RegExp(`<c r="${ref}"[^>]* s="(\\d+)"`).exec(sheet)![1]; const xf = [...styles.matchAll(/<xf [^>]*xfId[^>]*\/?>/g)][+s][0]; const fill = /fillId="(\d+)"/.exec(xf)![1]; return [...styles.matchAll(/<fill>.*?<\/fill>/g)][+fill][0]; };
    expect(fillOf('C2')).toContain('FFFFF2CC');
    expect(fillOf('C3')).toContain('FFFFC7CE');
    expect(fillOf('A5')).toContain('FFC6EFCE');
    expect((await readXlsx(f.blob)).Sheets.S.C3.v).toBe(20);
  });
  it('by key column survives inserted and re-ordered rows', async () => {
    const out = await run(tool, 'xlsx-compare', { a: [a()], b: [makeXlsx({ S: [['ID', 'Amt', 'Name'], [3, 30, 'Cy'], [9, 90, 'New'], [1, 10, 'ADA']] }, 'b.xlsx')] }, { key: 'ID' });
    const rows = part(out, 'table').rows;
    expect(rows).toEqual([['S', 'A3', '9', 'added', '', '9'], ['S', 'B3', '9', 'added', '', '90'], ['S', 'C3', '9', 'added', '', 'New'], ['S', 'C4', '1', 'changed', 'Ada', 'ADA'], ['S', 'A5', '2', 'removed', '2', ''], ['S', 'B5', '2', 'removed', '20', ''], ['S', 'C5', '2', 'removed', 'Bo', '']]);
  });
  it('identical files', async () => {
    expect(kvOf(await run(tool, 'xlsx-compare', { a: [a()], b: [a()] }), 'Differing cells')).toBe('0');
  });
});

describe('data shaping', () => {
  it('removes duplicates on chosen columns', async () => {
    const f = makeXlsx({ S: [['Email', 'N'], ['a@x.com', 1], ['A@x.com ', 2], ['b@x.com', 3], ['a@x.com', 1]] });
    const strict = await run(tool, 'xlsx-remove-duplicates', { file: [f] });
    expect(kvOf(strict, 'Duplicates removed')).toBe('1');
    const loose = await run(tool, 'xlsx-remove-duplicates', { file: [f] }, { columns: 'Email', ignoreCase: true, keep: 'last' });
    expect(grid(await book(loose))).toEqual([['Email', 'N'], ['b@x.com', 3], ['a@x.com', 1]]);
    expect(part(loose, 'table').rows.map((r) => r[0])).toEqual([2, 3]);
  });
  it('cleans text, numbers, dates, empty rows and columns', async () => {
    const out = await run(tool, 'xlsx-clean', { file: [makeXlsx({ S: [['Name', null, 'Amt', 'When', 'Code'], ['  Ada  Lovelace ', null, '1,234.50', '31/03/2024', '007'], [null, null, null, null, null], ['Bo​', null, '12%', '2024-03-31', 'x']] })] }, { dates: 'dmy' });
    const wb = await book(out);
    expect(grid(wb)).toEqual([['Name', 'Amt', 'When', 'Code'], ['Ada Lovelace', 1234.5, D_2024_03_31, '007'], ['Bo', 0.12, D_2024_03_31, 'x']]);
    expect(wb.Sheets.S.C2.w).toBe('2024-03-31');
    expect([kvOf(out, 'Text turned into numbers'), kvOf(out, 'Text turned into dates'), kvOf(out, 'Empty rows removed'), kvOf(out, 'Empty columns removed')]).toEqual(['2', '2', '1', '1']);
  });
  it('unpivots, pivots and transposes', async () => {
    const wide = makeXlsx({ S: [['Product', 'Jan', 'Feb'], ['Pen', 10, 12], ['Ink', null, 3]] });
    expect(grid(await book(await run(tool, 'xlsx-unpivot', { file: [wide] }, { ids: 'Product', variable: 'Month', value: 'Qty' })))).toEqual([['Product', 'Month', 'Qty'], ['Pen', 'Jan', 10], ['Pen', 'Feb', 12], ['Ink', 'Feb', 3]]);
    const long = makeXlsx({ S: [['Region', 'Month', 'Amount'], ['North', 'Jan', 10], ['North', 'Feb', 5], ['South', 'Jan', 7], ['North', 'Jan', 1]] });
    const pv = await run(tool, 'xlsx-pivot', { file: [long] }, { rows: 'Region', columns: 'Month', values: 'Amount' });
    expect(grid(await book(pv))).toEqual([['Region', 'Jan', 'Feb', 'Total'], ['North', 11, 5, 16], ['South', 7, null, 7], ['Total', 18, 5, 23]]);
    expect(part(pv, 'table').rows[0]).toEqual(['North', 11, 5, 16]);
    const cnt = await run(tool, 'xlsx-pivot', { file: [long] }, { rows: 'A', values: 'Amount', agg: 'average', totals: false });
    expect(grid(await book(cnt))).toEqual([['Region', 'Average of Amount'], ['North', 16 / 3 === 5.333333333333333 ? 5.3333333333 : 5.3333333333], ['South', 7]]);
    expect(grid(await book(await run(tool, 'xlsx-transpose', { file: [wide] })))).toEqual([['Product', 'Pen', 'Ink'], ['Jan', 10, null], ['Feb', 12, 3]]);
  });
});

describe('edits inside the package', () => {
  const withFormulas = () => makeXlsx({ Calc: [['Item', 'Qty', 'Twice'], ['Acme Ltd.', 2, { t: 'n', v: 4, f: 'B2*2' }], ['Acme Ltd.', 3, { t: 'n', v: 6, f: 'SUM(B2:B3)+1' }]], Other: [['Ltd. is here'], [{ t: 's', v: 'x', f: 'Calc!A2' }]] }, 'calc.xlsx');
  it('replaces in rich text match by match, so one match across runs does not merge the cell', () => {
    // "World" is split over runs twice; "Hi" sits inside one run.
    expect(replaceAcrossRuns(['Hi Wo', 'rld and Wo', 'rld!'], /World/g, 'Earth')).toEqual(['Hi Earth', ' and Earth', '!']);
    expect(replaceAcrossRuns(['Hi ', 'bold', ' Hi'], /Hi/g, 'Yo')).toEqual(['Yo ', 'bold', ' Yo']);
    expect(replaceAcrossRuns(['ab', 'cd'], /(b)(c)/g, '$2$1')).toEqual(['acb', 'd']);
    expect(replaceAcrossRuns(['a', 'b'], /x*/g, '-')).toEqual(['-a', '-b-']);
    expect(['a', 'b'].join('').replace(/x*/g, '-')).toBe('-a-b-');
    expect(replaceAcrossRuns(['cost: ', '5'], /\d/g, '$$')).toEqual(['cost: ', '$']);
  });
  it('find and replace keeps the rest of the file', async () => {
    const out = await run(tool, 'xlsx-find-replace', { file: [withFormulas()] }, { find: 'Ltd\\.?$', replace: 'Limited', regex: true });
    const wb = await book(out);
    expect(grid(wb, 'Calc')[1][0]).toBe('Acme Limited');
    expect(wb.Sheets.Other.A1.v).toBe('Ltd. is here');
    expect(wb.Sheets.Calc.C2.f).toBe('B2*2');
    expect(kvOf(out, 'Replacements in text')).toBe('1'); // the two cells share one stored string
    const f2 = await run(tool, 'xlsx-find-replace', { file: [withFormulas()] }, { find: 'calc!', replace: 'Sums!', formulas: true });
    expect((await book(f2)).Sheets.Other.A2.f).toBe('Sums!A2');
    const inline = makeXlsx({ S: [['Acme Ltd.', 'ltd']] }, 'i.xlsx', undefined, false);
    const io = await run(tool, 'xlsx-find-replace', { file: [inline] }, { find: 'ltd', replace: 'Co & <Sons>', wholeCell: true });
    expect(grid(await book(io))).toEqual([['Acme Ltd.', 'Co & <Sons>']]);
    await expect(run(tool, 'xlsx-find-replace', { file: [withFormulas()] }, { find: '(', regex: true })).rejects.toThrow(/not a valid regular expression/);
  });
  it('formulas to values', async () => {
    const out = await run(tool, 'xlsx-formulas-to-values', { file: [withFormulas()] });
    const wb = await book(out);
    expect(wb.Sheets.Calc.C3).toMatchObject({ v: 6 });
    expect(wb.Sheets.Calc.C3.f).toBeUndefined();
    expect(wb.Sheets.Other.A2.f).toBeUndefined();
    expect(kvOf(out, 'Formulas converted')).toBe('3');
    const one = await book(await run(tool, 'xlsx-formulas-to-values', { file: [withFormulas()] }, { sheet: 'Other' }));
    expect(one.Sheets.Calc.C2.f).toBe('B2*2');
    expect(one.Sheets.Other.A2.f).toBeUndefined();
  });
  it('audit lists formulas, names, links, hidden sheets and validations', async () => {
    const f = await patch(makeXlsx({ Calc: [['a', { t: 'n', v: 2, f: '1+1' }]], Secret: [['s']] }, 'a.xlsx', (wb) => { wb.Workbook = { Sheets: [{}, { Hidden: 2 }], Names: [{ Name: 'Rate', Ref: 'Calc!$B$1' }] }; }), async (z) => {
      await edit(z, 'xl/worksheets/sheet1.xml', (s) => s.replace('</sheetData>', '</sheetData><sheetProtection sheet="1" password="CC1A"/><dataValidations count="1"><dataValidation type="list" sqref="A2:A9" promptTitle="Pick"><formula1>"Yes,No"</formula1></dataValidation></dataValidations><hyperlinks><hyperlink ref="A1" r:id="rId9"/></hyperlinks>'));
      z.file('xl/worksheets/_rels/sheet1.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/x" TargetMode="External"/></Relationships>');
      z.file('xl/vbaProject.bin', 'x');
    });
    const out = await run(tool, 'xlsx-audit', { file: [f] });
    expect(kvOf(out, 'Hidden sheets')).toBe('Secret (veryHidden)');
    expect(kvOf(out, 'Protected sheets')).toBe('Calc');
    expect(kvOf(out, 'Macros (VBA project)')).toMatch(/PRESENT/);
    expect(part(out, 'table', 'Formulas').rows).toEqual([['Calc', 'B1', '=1+1', '2']]);
    expect(part(out, 'table', 'Named ranges').rows[0].slice(0, 3)).toEqual(['Rate', 'Calc!$B$1', 'Workbook']);
    expect(part(out, 'table', 'External links').rows).toEqual([['xl/worksheets/sheet1.xml', 'hyperlink', 'https://example.com/x']]);
    expect(part(out, 'table', 'Data validation').rows).toEqual([['Calc', 'A2:A9', 'list', '"Yes,No"', 'Pick']]);
  });
  it('removes sheet and workbook protection', async () => {
    const f = await patch(makeXlsx({ A: [['x']], B: [['y']] }), async (z) => {
      await edit(z, 'xl/worksheets/sheet2.xml', (s) => s.replace('</sheetData>', '</sheetData><sheetProtection algorithmName="SHA-512" hashValue="abc" saltValue="def" spinCount="100000" sheet="1" objects="1"/><protectedRanges><protectedRange password="CC1A" sqref="A1" name="r"/></protectedRanges>'));
      await edit(z, 'xl/workbook.xml', (s) => s.replace('<sheets>', '<workbookProtection lockStructure="1" workbookPassword="CC1A"/><sheets>'));
    });
    const out = await run(tool, 'xlsx-unprotect', { file: [f] });
    const [res] = filesOf(out);
    expect(await partText(res.blob, 'xl/worksheets/sheet2.xml')).not.toMatch(/sheetProtection|protectedRange/);
    expect(await partText(res.blob, 'xl/workbook.xml')).not.toContain('workbookProtection');
    expect(kvOf(out, 'Sheets unprotected')).toBe('B');
    expect(kvOf(out, 'Workbook structure protection')).toBe('removed');
    expect((await readXlsx(res.blob)).Sheets.B.A1.v).toBe('y');
    expect(kvOf(await run(tool, 'xlsx-unprotect', { file: [makeXlsx({ A: [['x']] })] }), 'Result')).toMatch(/no protection/);
  });
  it('shows and removes metadata', async () => {
    const f = await patch(makeXlsx({ A: [['x']] }, 'm.xlsx', (wb) => { wb.Props = { Author: 'Ada L', Title: 'Budget', Company: 'Acme', LastAuthor: 'Bo' }; }), (z) => { z.file('xl/comments1.xml', '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>Ada L</author></authors></comments>'); });
    const shown = await run(tool, 'xlsx-properties', { file: [f] });
    expect(kvOf(shown, 'Author')).toBe('Ada L');
    expect(kvOf(shown, 'Company')).toBe('Acme');
    const out = await run(tool, 'xlsx-properties', { file: [f] }, { action: 'remove' });
    const [res] = filesOf(out);
    const z = await JSZip.loadAsync(new Uint8Array(await res.blob.arrayBuffer()));
    const all = (await Promise.all(Object.values(z.files).filter((e) => !e.dir).map((e) => e.async('string')))).join('\n');
    expect(all).not.toMatch(/Ada L|Acme|Budget|>Bo</);
    expect(kvOf(out, 'Comment authors replaced')).toBe('1');
    expect((await readXlsx(res.blob)).Sheets.A.A1.v).toBe('x');
  });
  it('reports a properties part it cannot read instead of calling it cleared', async () => {
    const f = await patch(makeXlsx({ A: [['x']] }, 'm.xlsx', (wb) => { wb.Props = { Author: 'Ada L' }; }), (z) => { z.file('docProps/core.xml', '<cp:coreProperties><dc:creator>Ada L</dc:creator'); });
    await expect(run(tool, 'xlsx-properties', { file: [f] }, { action: 'remove' })).rejects.toThrow(/docProps\/core\.xml in this file is not valid XML.*not changed/);
  });
  it('rejects a file that is not a workbook', async () => {
    await expect(run(tool, 'xlsx-unprotect', { file: [asFile('hello', 'x.xlsx')] })).rejects.toThrow(/could not be read/);
  });
  it('remove file-open password posts to the backend', async () => {
    let sent: FormData | null = null;
    const out = await run(tool, 'office-remove-open-password', { file: [asFile('x', 'locked.xlsx')] }, { password: 'pw' }, {}, { blob: async (path: string, form: FormData) => { sent = form; expect(path).toBe('/studio/office/decrypt'); return new Blob(['ok']); } });
    expect(filesOf(out)[0].filename).toBe('locked-unlocked.xlsx');
    expect(sent!.get('password')).toBe('pw');
    expect(XLSX.version).toBeTruthy();
  });
});
