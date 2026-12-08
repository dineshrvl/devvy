import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import convert from './excel-convert';
import { readBook } from './_excel';
import { asFile, part, run } from './_testkit';
import { XLSX, makeXlsx } from './_excelTestkit';

const f = (formula: string): XLSX.CellObject => ({ t: 'n', v: 0, f: formula });
/** A workbook as openpyxl and other programs write it: formulas with an empty result (<v></v>). */
async function withoutResults(file: File): Promise<File> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  for (const name of Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
    zip.file(name, (await zip.file(name)!.async('string')).replace(/(<\/f>)<v>[^<]*<\/v>/g, '$1<v></v>'));
  }
  return asFile(await zip.generateAsync({ type: 'uint8array' }), file.name);
}
const book = () => withoutResults(makeXlsx({
  Data: [['Item', 'Qty', 'Price', 'Total'], ['Apple', 3, 1.5, f('B2*C2')], ['Pear', 2, 2.25, f('B3*C3')], ['Sum', f('SUM(B2:B3)'), null, f('SUM(D2:D3)')]],
  'Ünïcode sheet': [['Ψ', f('LEN(A1)'), f("Data!D4*2"), f('CONCATENATE("a",A1)'), f('IF(Data!B2>2,"big","small")'), f('1/0'), f('WEBSERVICE("x")'), f("'Ünïcode sheet'!B1+1"), f('_xlfn.XLOOKUP("Pear",Data!A2:A3,Data!D2:D3)')]],
}));

describe('formulas saved without a result', () => {
  it('converts them with the result Excel would show', async () => {
    const csv = part(await run(convert, 'xlsx-to-csv', { file: [await book()] }, {}), 'code').value;
    expect(csv.trim().split(/\r?\n/)).toEqual(['Item,Qty,Price,Total', 'Apple,3,1.5,4.5', 'Pear,2,2.25,4.5', 'Sum,5,,9']);
    const json = JSON.parse(part(await run(convert, 'xlsx-to-json', { file: [await book()] }, { sheets: 'all', header: false }), 'code').value);
    expect(JSON.stringify(json)).toContain('"Column 1":"Ψ","Column 2":1,"Column 3":18,"Column 4":"aΨ","Column 5":"big","Column 6":"#DIV/0!","Column 7":null,"Column 8":2,"Column 9":4.5');
  });
  it('keeps a formula it cannot work out, without a made-up result', async () => {
    const wb = await readBook(XLSX, await book());
    const ws = wb.Sheets['Ünïcode sheet'];
    expect(ws.G1.f).toBe('WEBSERVICE("x")');
    expect(ws.G1.v).toBeUndefined();
    expect(ws.B1).toMatchObject({ t: 'n', v: 1, f: 'LEN(A1)' });
    // Empty cells that the file only formats do not appear.
    expect(Object.keys(wb.Sheets.Data).filter((k) => k[0] !== '!')).toHaveLength(15);
  });
});
