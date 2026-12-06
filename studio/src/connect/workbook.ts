/**
 * The neutral workbook model the backend reads Google Sheets (and .xlsx / .csv files) into, and
 * conversion to and from the SheetJS workbook shape so any tool that already works with SheetJS
 * can read and write cloud spreadsheets.
 *
 *   const { workbook } = await connectApi.sheetsRead(account, id);
 *   const wb = toSheetJS(workbook);            // XLSX.WorkBook: XLSX.write(wb, ...), sheet_to_json(...)
 *   await connectApi.sheetsWrite(account, fromSheetJS(wb), { id, ifRevision });
 */
import type { CellObject, WorkBook, WorkSheet } from 'xlsx';

export interface CloudCellStyle {
  b?: boolean; i?: boolean; u?: boolean; st?: boolean;
  /** Text colour and background as #rrggbb. */
  c?: string; bg?: string;
  h?: 'left' | 'center' | 'right'; va?: 'top' | 'middle' | 'bottom';
  wrap?: boolean; sz?: number; font?: string;
}
export interface CloudCell {
  /** The value. For a formula cell, the last calculated value. Dates are serial numbers with a date format in `z`. */
  v?: string | number | boolean | null;
  /** The formula, with its leading "=". */
  f?: string;
  /** Number format, e.g. "0.00" or "yyyy-mm-dd". */
  z?: string;
  /** The text as displayed. */
  w?: string;
  /** "e" marks an error value. */
  t?: 'e';
  s?: CloudCellStyle;
}
export interface CloudSheet {
  name: string;
  /** Google's sheet id. Keep it when writing back so a renamed sheet is renamed, not replaced. */
  id?: number;
  cells: Record<string, CloudCell>;
  /** Merged ranges as "A1:B2". */
  merges?: string[];
  frozen?: { rows: number; cols: number } | null;
  /** Pixel sizes by zero-based index. */
  colWidths?: Record<string, number>;
  rowHeights?: Record<string, number>;
  rows?: number; cols?: number;
  hidden?: boolean;
}
export interface CloudWorkbook { title?: string; id?: string; url?: string; sheets: CloudSheet[] }

const A1 = /^([A-Z]+)(\d+)$/;
export function colName(c: number): string {
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export function colIndex(name: string): number {
  let n = 0;
  for (const ch of name) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}
export const a1 = (r: number, c: number) => `${colName(c)}${r + 1}`;
export function rc(addr: string): [number, number] {
  const m = A1.exec(addr);
  if (!m) throw new Error(`Bad cell address ${addr}`);
  return [Number(m[2]) - 1, colIndex(m[1])];
}
/** Rows and columns needed to hold every cell. */
export function extent(sheet: CloudSheet): [number, number] {
  let rows = 0, cols = 0;
  for (const addr of Object.keys(sheet.cells)) { const [r, c] = rc(addr); rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
  return [rows, cols];
}
/** The text a person sees in a cell. */
export function displayText(cell?: CloudCell | null): string {
  if (!cell) return '';
  if (cell.w != null) return String(cell.w);
  if (cell.v == null) return '';
  return typeof cell.v === 'boolean' ? (cell.v ? 'TRUE' : 'FALSE') : String(cell.v);
}

const rgb = (hex?: string) => (hex ? { rgb: hex.replace('#', '').toUpperCase() } : undefined);

/** Convert to a SheetJS workbook. Values, formulas, number formats, merges, column widths and frozen panes carry over; basic styles are set in the `s` shape the styling builds of SheetJS read. */
export function toSheetJS(model: CloudWorkbook): WorkBook {
  const wb: WorkBook = { SheetNames: [], Sheets: {}, Props: model.title ? { Title: model.title } : undefined };
  const visibility: { name: string; Hidden: 0 | 1 }[] = [];
  for (const sheet of model.sheets) {
    const ws: WorkSheet = {};
    const [rows, cols] = extent(sheet);
    for (const [addr, cell] of Object.entries(sheet.cells)) {
      const out: CellObject = { t: 'z' };
      const v = cell.v;
      if (cell.t === 'e') { out.t = 'e'; out.v = 0x2a; out.w = String(v ?? '#N/A'); }
      else if (typeof v === 'number') { out.t = 'n'; out.v = v; }
      else if (typeof v === 'boolean') { out.t = 'b'; out.v = v; }
      else if (v != null && v !== '') { out.t = 's'; out.v = String(v); }
      else if (cell.f) out.t = 'n';
      if (cell.f) out.f = cell.f.replace(/^=/, '');
      if (cell.z) out.z = cell.z;
      if (cell.w != null && cell.t !== 'e') out.w = cell.w;
      if (cell.s) {
        const s = cell.s;
        out.s = {
          font: { bold: s.b || undefined, italic: s.i || undefined, underline: s.u || undefined, strike: s.st || undefined, color: rgb(s.c), sz: s.sz, name: s.font },
          fill: s.bg ? { patternType: 'solid', fgColor: rgb(s.bg) } : undefined,
          alignment: (s.h || s.va || s.wrap) ? { horizontal: s.h, vertical: s.va === 'middle' ? 'center' : s.va, wrapText: s.wrap || undefined } : undefined,
        };
      }
      if (out.t === 'z' && !out.s && !out.z) continue;
      ws[addr] = out;
    }
    ws['!ref'] = rows && cols ? `A1:${a1(rows - 1, cols - 1)}` : 'A1';
    if (sheet.merges?.length) {
      ws['!merges'] = sheet.merges.map((m) => { const [a, b] = m.split(':'); const [r1, c1] = rc(a); const [r2, c2] = rc(b ?? a); return { s: { r: r1, c: c1 }, e: { r: r2, c: c2 } }; });
    }
    if (sheet.colWidths && Object.keys(sheet.colWidths).length) {
      const widths: { wpx?: number }[] = [];
      for (const [c, px] of Object.entries(sheet.colWidths)) widths[Number(c)] = { wpx: px };
      ws['!cols'] = Array.from(widths, (w) => w ?? {});
    }
    if (sheet.rowHeights && Object.keys(sheet.rowHeights).length) {
      const heights: { hpx?: number }[] = [];
      for (const [r, px] of Object.entries(sheet.rowHeights)) heights[Number(r)] = { hpx: px };
      ws['!rows'] = Array.from(heights, (h) => h ?? {});
    }
    if (sheet.frozen && (sheet.frozen.rows || sheet.frozen.cols)) {
      (ws as any)['!freeze'] = { xSplit: sheet.frozen.cols, ySplit: sheet.frozen.rows };
      (ws as any)['!views'] = [{ state: 'frozen', xSplit: sheet.frozen.cols, ySplit: sheet.frozen.rows }];
    }
    wb.SheetNames.push(sheet.name);
    wb.Sheets[sheet.name] = ws;
    visibility.push({ name: sheet.name, Hidden: sheet.hidden ? 1 : 0 });
  }
  wb.Workbook = { Sheets: visibility };
  return wb;
}

const hex = (color?: { rgb?: string }) => (color?.rgb && /^[0-9a-f]{6,8}$/i.test(color.rgb) ? `#${color.rgb.slice(-6).toLowerCase()}` : undefined);

/** Convert a SheetJS workbook to the neutral model. Pass `ids` (sheet name to Google sheet id, from the workbook that was read) so renamed sheets keep their identity. */
export function fromSheetJS(wb: WorkBook, ids: Record<string, number> = {}): CloudWorkbook {
  const model: CloudWorkbook = { sheets: [] };
  if (wb.Props?.Title) model.title = wb.Props.Title;
  wb.SheetNames.forEach((name, index) => {
    const ws = wb.Sheets[name] ?? {};
    const sheet: CloudSheet = { name, cells: {} };
    if (ids[name] !== undefined) sheet.id = ids[name];
    for (const addr of Object.keys(ws)) {
      if (addr[0] === '!' || !A1.test(addr)) continue;
      const c = ws[addr] as CellObject;
      const out: CloudCell = {};
      if (c.f) out.f = `=${c.f}`;
      if (c.t === 'e') { out.v = c.w ?? '#ERROR!'; out.t = 'e'; }
      else if (c.t === 'd' && c.v instanceof Date) { out.v = dateToSerial(c.v); if (!c.z) out.z = 'yyyy-mm-dd'; }
      else if (c.t === 'n' || c.t === 'b' || c.t === 's') { if (c.v !== undefined && c.v !== '') out.v = c.v as string | number | boolean; }
      if (c.z && c.z !== 'General') out.z = String(c.z);
      if (c.w != null && c.t !== 'e' && (out.v !== undefined || out.f)) out.w = c.w;
      const s = c.s as any;
      if (s && typeof s === 'object') {
        const st: CloudCellStyle = {};
        if (s.font?.bold) st.b = true;
        if (s.font?.italic) st.i = true;
        if (s.font?.underline) st.u = true;
        if (s.font?.strike) st.st = true;
        const fc = hex(s.font?.color); if (fc && fc !== '#000000') st.c = fc;
        if (s.font?.sz) st.sz = s.font.sz;
        if (s.font?.name) st.font = s.font.name;
        const bg = s.fill?.patternType === 'solid' ? hex(s.fill.fgColor) : undefined; if (bg) st.bg = bg;
        if (['left', 'center', 'right'].includes(s.alignment?.horizontal)) st.h = s.alignment.horizontal;
        if (['top', 'center', 'bottom'].includes(s.alignment?.vertical)) st.va = s.alignment.vertical === 'center' ? 'middle' : s.alignment.vertical;
        if (s.alignment?.wrapText) st.wrap = true;
        if (Object.keys(st).length) out.s = st;
      }
      if (Object.keys(out).length) sheet.cells[addr] = out;
    }
    const merges = ws['!merges'];
    if (merges?.length) sheet.merges = merges.map((m) => `${a1(m.s.r, m.s.c)}:${a1(m.e.r, m.e.c)}`).sort();
    const cols = ws['!cols'];
    if (cols?.length) {
      const widths: Record<string, number> = {};
      cols.forEach((col, i) => { const px = col?.wpx ?? (col?.wch ? Math.round(col.wch * 7 + 5) : undefined); if (px) widths[String(i)] = px; });
      if (Object.keys(widths).length) sheet.colWidths = widths;
    }
    const rows = ws['!rows'];
    if (rows?.length) {
      const heights: Record<string, number> = {};
      rows.forEach((row, i) => { const px = row?.hpx ?? (row?.hpt ? Math.round(row.hpt * 4 / 3) : undefined); if (px) heights[String(i)] = px; });
      if (Object.keys(heights).length) sheet.rowHeights = heights;
    }
    const fr = (ws as any)['!freeze'] ?? (ws as any)['!views']?.[0];
    if (fr && (fr.xSplit || fr.ySplit)) sheet.frozen = { rows: Number(fr.ySplit) || 0, cols: Number(fr.xSplit) || 0 };
    if (wb.Workbook?.Sheets?.[index]?.Hidden) sheet.hidden = true;
    model.sheets.push(sheet);
  });
  return model;
}

/** Days since 1899-12-30, the serial number Excel and Google Sheets use. */
export function dateToSerial(d: Date): number {
  return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - Date.UTC(1899, 11, 30)) / 86400000;
}

/** One sheet as CSV, using the displayed text of each cell. */
export function sheetToCsv(sheet: CloudSheet, delimiter = ','): string {
  const [rows, cols] = extent(sheet);
  const grid: string[][] = Array.from({ length: rows }, () => Array<string>(cols).fill(''));
  for (const [addr, cell] of Object.entries(sheet.cells)) { const [r, c] = rc(addr); grid[r][c] = displayText(cell); }
  const esc = (s: string) => (s.includes('"') || s.includes(delimiter) || /[\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return grid.map((row) => { let end = row.length; while (end && row[end - 1] === '') end--; return row.slice(0, end).map(esc).join(delimiter); }).join('\n') + (rows ? '\n' : '');
}

/** A rectangular grid of displayed text, for previews. */
export function sheetToGrid(sheet: CloudSheet, maxRows = 200, maxCols = 50): { grid: string[][]; rows: number; cols: number } {
  const [rows, cols] = extent(sheet);
  const R = Math.min(rows, maxRows), C = Math.min(cols, maxCols);
  const grid: string[][] = Array.from({ length: R }, () => Array<string>(C).fill(''));
  for (const [addr, cell] of Object.entries(sheet.cells)) { const [r, c] = rc(addr); if (r < R && c < C) grid[r][c] = cell.f && cell.v == null ? cell.f : displayText(cell); }
  return { grid, rows, cols };
}
