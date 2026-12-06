/** Real .xlsx files for the Excel tests, built with SheetJS, and readers for results. */
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { asFile } from './_testkit';

export { XLSX };
export type Sheets = Record<string, (string | number | boolean | null | XLSX.CellObject)[][]>;
export function makeXlsx(sheets: Sheets, name = 'book.xlsx', tweak?: (wb: XLSX.WorkBook) => void, sharedStrings = true): File {
  const wb = XLSX.utils.book_new();
  for (const [n, rows] of Object.entries(sheets)) {
    const ws: XLSX.WorkSheet = {};
    let maxC = 0;
    rows.forEach((row, r) => row.forEach((v, c) => {
      if (v == null) return;
      ws[XLSX.utils.encode_cell({ r, c })] = typeof v === 'object' ? v : typeof v === 'number' ? { t: 'n', v } : typeof v === 'boolean' ? { t: 'b', v } : { t: 's', v };
      maxC = Math.max(maxC, c);
    }));
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, rows.length - 1), c: maxC } });
    XLSX.utils.book_append_sheet(wb, ws, n);
  }
  tweak?.(wb);
  return asFile(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', bookSST: sharedStrings })), name);
}
export async function readXlsx(blob: Blob): Promise<XLSX.WorkBook> {
  return XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array', cellNF: true, cellFormula: true });
}
/** Stored cell values row by row (dates stay serial numbers), null where empty. */
export function grid(wb: XLSX.WorkBook, sheet?: string): unknown[][] {
  const ws = wb.Sheets[sheet ?? wb.SheetNames[0]];
  if (!ws['!ref']) return [];
  const range = XLSX.utils.decode_range(ws['!ref']);
  const out: unknown[][] = [];
  for (let r = 0; r <= range.e.r; r++) { const row: unknown[] = []; for (let c = 0; c <= range.e.c; c++) row.push(ws[XLSX.utils.encode_cell({ r, c })]?.v ?? null); out.push(row); }
  return out;
}
export async function partText(blob: Blob, path: string): Promise<string> {
  const z = await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()));
  return (await z.file(path)?.async('string')) ?? '';
}
/** 2024-03-31 as an Excel serial. */
export const D_2024_03_31 = 45382;
