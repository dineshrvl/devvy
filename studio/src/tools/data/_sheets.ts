/**
 * Reading a CSV or Excel side for Reconcile & Match and the ageing report (skipping title lines above the
 * header), and writing results as an .xlsx with one sheet per outcome.
 */
import type { RunContext } from '~/core/types';
import { parseCsv, type Table } from './_csv';
import { parseCsvAsync } from './_parse';
import type { Sheet } from './_reconcile';

const SHEET_EXT = /\.(xlsx|xlsm|xlsb|xls|ods)$/i;

/** Header row after `skip` lines: unique names, blanks called Column N. */
function withHeader(rows: string[][], skip: number): Table | null {
  const body = rows.slice(Math.max(0, skip)).filter((r) => r.some((c) => String(c ?? '').trim() !== ''));
  if (!body.length) return null;
  const width = body.reduce((m, r) => Math.max(m, r.length), 0);
  const seen = new Map<string, number>();
  const columns = Array.from({ length: width }, (_, i) => {
    const base = String(body[0][i] ?? '').trim() || `Column ${i + 1}`;
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    return n > 1 ? `${base} ${n}` : base;
  });
  return { columns, rows: body.slice(1).map((r) => Array.from({ length: width }, (_, i) => String(r[i] ?? ''))) };
}

/** One side: a CSV or Excel file when one is chosen, otherwise the pasted text. Null when both are empty. */
export async function readSideTable(ctx: RunContext, code: string, file: string, sheet = '', skip = 0): Promise<Table | null> {
  const f = ctx.files?.[file]?.[0];
  if (f && SHEET_EXT.test(f.name)) {
    const E = await import('~/tools/office/_excel');
    const X = await E.loadXlsx();
    const wb = await E.readBook(X, f);
    const ws = wb.Sheets[E.findSheet(wb, sheet)];
    const rows = E.sheetTable(X, wb, ws).map((r) => r.map((v) => (v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v))));
    return withHeader(rows, skip);
  }
  const src: File | string = (f as File | undefined) ?? ctx.input[code] ?? '';
  if (typeof src === 'string' && !src.trim()) return null;
  // Parsed without a header so lines above the header can be skipped first.
  const p = typeof src === 'string' ? parseCsv(src, { header: false }) : await parseCsvAsync(src, { header: false, signal: ctx.signal });
  return withHeader(p.rows, skip);
}

/** An .xlsx file with one sheet per outcome; numbers and dates become real cells, codes with leading zeros stay text. */
export async function workbook(sheets: Sheet[], summary?: { label: string; value: string; hint?: string }[]): Promise<Blob> {
  const E = await import('~/tools/office/_excel');
  const X = await E.loadXlsx();
  const wb = X.utils.book_new();
  const add = (name: string, columns: string[], rows: string[][]) => {
    const cells = [columns.map((c) => E.cellOf(c)), ...rows.map((r) => r.map((v) => (v === '' ? undefined : E.detectCell(v, { numbers: true, dates: true, booleans: false }))))];
    const ws = E.cellsToSheet(X, cells);
    E.autoWidths(X, ws);
    E.setFilter(X, ws);
    X.utils.book_append_sheet(wb, ws, E.sheetName(name, wb.SheetNames));
  };
  if (summary) add('Summary', ['Item', 'Value', 'Note'], summary.map((r) => [r.label, r.value, r.hint ?? '']));
  for (const s of sheets) add(s.name, s.columns, s.rows);
  return E.writeBook(X, wb, { header: true, freeze: true });
}
