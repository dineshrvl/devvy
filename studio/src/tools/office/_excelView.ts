/** The read-only model behind the Excel Viewer: a sheet's cells, and filter, sort, search and inspect over them. */
import { formatCell, isDateCell, is1904, serialToIso, sheetCells, type Cell, type Cells, type WorkBook, type XLSXT } from './_excel';
import { colLetter } from './_excelData';

export interface SheetView { name: string; state: 'visible' | 'hidden' | 'veryHidden'; cells: Cells; rows: number; cols: number; widths: number[]; merges: number; formulas: number; date1904: boolean }
export const MAX_COLS = 200;

export function sheetView(X: XLSXT, wb: WorkBook, name: string): SheetView {
  const ws = wb.Sheets[name];
  const cells = sheetCells(X, ws);
  const cols = Math.min(MAX_COLS, cells.reduce((m, r) => Math.max(m, r.length), 0));
  let formulas = 0;
  for (const r of cells) for (const c of r) if (c?.f) formulas++;
  const widths = Array.from({ length: cols }, (_, i) => {
    const info = ws?.['!cols']?.[i];
    const px = info?.wpx ?? (info?.wch ? info.wch * 7 + 12 : info?.width ? info.width * 7 + 5 : 0);
    if (px) return Math.max(40, Math.min(420, Math.round(px)));
    // No stored width: size the column from its first rows.
    let longest = 4;
    for (let r = 0; r < Math.min(cells.length, 60); r++) longest = Math.max(longest, Math.min(48, formatCell(X, cells[r][i]).length));
    return Math.round(longest * 7.2 + 18);
  });
  const hidden = wb.Workbook?.Sheets?.[wb.SheetNames.indexOf(name)]?.Hidden ?? 0;
  return { name, state: hidden === 2 ? 'veryHidden' : hidden === 1 ? 'hidden' : 'visible', cells, rows: cells.length, cols, widths, merges: ws?.['!merges']?.length ?? 0, formulas, date1904: is1904(wb) };
}

export interface Arrange { header: boolean; filters: Record<number, string>; sort: { col: number; dir: 'asc' | 'desc' } | null }
const rank = (c: Cell | undefined) => (!c || c.v == null || c.v === '' ? 3 : c.t === 'n' ? 0 : c.t === 'b' ? 2 : 1);
export function compareCells(a: Cell | undefined, b: Cell | undefined): number {
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 0) return (a!.v as number) - (b!.v as number);
  if (ra === 3) return 0;
  return String(a!.v).localeCompare(String(b!.v), undefined, { numeric: true, sensitivity: 'base' });
}
/** Row indexes to show, in order: the header row (when there is one) is left out; filters keep rows whose cell text contains the filter text. */
export function arrangeRows(X: XLSXT, view: SheetView, a: Arrange): number[] {
  const active = Object.entries(a.filters).filter(([, v]) => v.trim()).map(([k, v]) => [+k, v.trim().toLowerCase()] as const);
  let rows: number[] = [];
  for (let r = a.header ? 1 : 0; r < view.rows; r++) {
    if (active.every(([c, q]) => formatCell(X, view.cells[r][c]).toLowerCase().includes(q))) rows.push(r);
  }
  if (a.sort) {
    const { col, dir } = a.sort;
    const sign = dir === 'asc' ? 1 : -1;
    rows = rows.map((r, i) => ({ r, i })).sort((x, y) => {
      const cx = view.cells[x.r][col], cy = view.cells[y.r][col];
      // Empty cells stay at the bottom in both directions.
      if (rank(cx) === 3 || rank(cy) === 3) return rank(cx) - rank(cy) || x.i - y.i;
      return sign * compareCells(cx, cy) || x.i - y.i;
    }).map((x) => x.r);
  }
  return rows;
}
/** Cells whose shown text or formula contains the query, in reading order over the given rows. */
export function findCells(X: XLSXT, view: SheetView, rows: number[], query: string, limit = 5000): { r: number; c: number }[] {
  const q = query.trim().toLowerCase();
  const out: { r: number; c: number }[] = [];
  if (!q) return out;
  for (const r of rows) {
    const row = view.cells[r];
    for (let c = 0; c < view.cols; c++) {
      const cell = row[c];
      if (!cell) continue;
      if (formatCell(X, cell).toLowerCase().includes(q) || (cell.f && cell.f.toLowerCase().includes(q))) { out.push({ r, c }); if (out.length >= limit) return out; }
    }
  }
  return out;
}
const TYPES: Record<string, string> = { n: 'Number', s: 'Text', b: 'Boolean (TRUE/FALSE)', e: 'Error', d: 'Date', z: 'Empty' };
/** What the inspector shows for one cell. */
export function inspectCell(X: XLSXT, view: SheetView, r: number, c: number): { label: string; value: string }[] {
  const cell = view.cells[r]?.[c];
  const ref = `${colLetter(c)}${r + 1}`;
  if (!cell) return [{ label: 'Cell', value: ref }, { label: 'Value', value: '(empty)' }];
  const date = isDateCell(X, cell);
  const rows = [
    { label: 'Cell', value: ref },
    { label: 'Shown as', value: formatCell(X, cell) },
    { label: 'Stored value', value: cell.t === 'b' ? (cell.v ? 'TRUE' : 'FALSE') : String(cell.v ?? '') },
    { label: 'Type', value: date ? `Date (stored as the number ${cell.v}; ${serialToIso(cell.v as number, view.date1904)})` : TYPES[cell.t] ?? cell.t },
    { label: 'Formula', value: cell.f ? `=${cell.f}` : '(none: a typed value)' },
    { label: 'Number format', value: String(cell.z ?? 'General') },
  ];
  if (cell.l?.Target) rows.push({ label: 'Link', value: cell.l.Target });
  if (cell.c?.length) rows.push({ label: 'Comment', value: cell.c.map((x) => `${x.a ? `${x.a}: ` : ''}${x.t ?? ''}`).join(' | ') });
  return rows;
}
