/**
 * Excel Tools and conversions on files written by other programs: an .xlsx from openpyxl (emoji as
 * character references, formulas saved without results), CSV in UTF-16 and in Windows-1252.
 */
import { describe, expect, it } from 'vitest';
import tools from './excel-tools';
import convert from './excel-convert';
import { asFile, filesOf, part, run } from './_testkit';
import { grid, makeXlsx, readXlsx } from './_excelTestkit';
import { OPENPYXL_FIXTURE } from '../devvy/_sheet-openpyxl-fixture';

const openpyxl = () => asFile(Uint8Array.from(atob(OPENPYXL_FIXTURE), (c) => c.charCodeAt(0)), 'rich.xlsx');
const EMOJI_TEXT = 'Zürich 東京 😀 مرحبا';
function utf16(text: string, name: string): File {
  const b = new Uint8Array(2 + text.length * 2);
  b[0] = 0xff; b[1] = 0xfe;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); b[2 + i * 2] = c & 0xff; b[3 + i * 2] = c >> 8; }
  return asFile(b, name);
}

describe('files from other programs', () => {
  it('converts an openpyxl workbook to CSV with its emoji intact', async () => {
    const csv = part(await run(convert, 'xlsx-to-csv', { file: [openpyxl()] }), 'code').value;
    expect(csv.split('\n')[1]).toBe(`North,1234.5,0.25,2024-01-15,${EMOJI_TEXT},FALSE`);
  });

  it('merges a UTF-16 CSV, a Windows-1252 CSV and an .xlsx', async () => {
    const cp1252 = asFile(new Uint8Array([0x4e, 0x61, 0x6d, 0x65, 0x0a, 0x43, 0xe9, 0x6c, 0x69, 0x6e, 0x65, 0x0a]), 'old.csv');   // "Name\nCéline\n"
    const out = await run(tools, 'xlsx-merge', { files: [utf16('Name\r\nÅsa 😀\r\n', 'u16.csv'), cp1252, makeXlsx({ S: [['Name'], ['Bo']] }, 'x.xlsx')] }, { how: 'append', source: false });
    expect(grid(await readXlsx(filesOf(out)[0].blob))).toEqual([['Name'], ['Åsa 😀'], ['Céline'], ['Bo']]);
  });

  it('compares an openpyxl workbook with an edited copy', async () => {
    const edited = makeXlsx({ Sales: [['Region', 'Amount'], ['North', 1300]] }, 'b.xlsx');
    const out = await run(tools, 'xlsx-compare', { a: [openpyxl()], b: [edited] });
    const rows = part(out, 'table').rows;
    expect(rows).toContainEqual(['Sales', 'B2', 'changed', '$1,234.50', '1300']);
    expect(rows.find((r) => r[1] === 'E2')?.[3]).toBe(EMOJI_TEXT);
  });
});
