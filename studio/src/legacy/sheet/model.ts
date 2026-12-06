/**
 * The workbook model SheetVue works with. It is Luckysheet's own sheet JSON, so the grid can
 * take it as is; the readers and writers in this folder convert between it and files.
 */
export interface LCellType { fa?: string; t?: string; s?: LRun[] }
export interface LRun { v?: string; bl?: number; it?: number; cl?: number; un?: number; fc?: string; fs?: number; ff?: string | number }
export interface LCell {
  v?: string | number | boolean | null;
  m?: string | number | null;
  f?: string;
  ct?: LCellType;
  bg?: string | null; fc?: string; ff?: string | number; fs?: number;
  bl?: number; it?: number; cl?: number; un?: number;
  ht?: number | string; vt?: number | string; tb?: number | string; tr?: number | string; rt?: number;
  mc?: { r: number; c: number; rs?: number; cs?: number };
  /** A comment on the cell. */
  ps?: { left: number | null; top: number | null; width: number | null; height: number | null; value: string; isshow: boolean };
  [k: string]: unknown;
}
export interface LBorderSide { style: number; color: string }
export interface LSheet {
  name: string; index: string | number; order: number; status: number;
  color?: string; hide?: number;
  row?: number; column?: number;
  celldata?: { r: number; c: number; v: LCell | null }[];
  data?: (LCell | null)[][];
  config: {
    merge?: Record<string, { r: number; c: number; rs: number; cs: number }>;
    rowlen?: Record<string, number>; columnlen?: Record<string, number>;
    rowhidden?: Record<string, number>; colhidden?: Record<string, number>;
    borderInfo?: any[];
    [k: string]: unknown;
  };
  frozen?: { type: string; range?: { row_focus: number; column_focus: number } };
  calcChain?: any[];
  defaultRowHeight?: number; defaultColWidth?: number;
  zoomRatio?: number; showGridLines?: number | string;
  filter_select?: { row: [number, number]; column: [number, number] } | null;
  hyperlink?: Record<string, { linkType: string; linkAddress: string; linkTooltip?: string }>;
  dataVerification?: Record<string, any>;
  luckysheet_conditionformat_save?: any[];
  [k: string]: unknown;
}
export interface Workbook { sheets: LSheet[]; warnings: string[]; /** Defined names, e.g. { TaxRate: "Sheet1!$B$1" }. */ names?: Record<string, string> }

/** Formats SheetVue can write a workbook in. */
export type SheetFormat = 'xlsx' | 'csv' | 'tsv' | 'json';

export const DEFAULT_ROWS = 84;
export const DEFAULT_COLS = 60;

export const emptySheet = (name = 'Sheet1', order = 0): LSheet => ({ name, color: '', status: order === 0 ? 1 : 0, order, index: String(order), celldata: [], row: DEFAULT_ROWS, column: DEFAULT_COLS, config: {} });

/** Visit every non-empty cell, whether the sheet holds the grid's 2D `data` or sparse `celldata`. */
export function forEachCell(sheet: LSheet, fn: (r: number, c: number, cell: LCell) => void) {
  if (Array.isArray(sheet.data) && sheet.data.length) {
    for (let r = 0; r < sheet.data.length; r++) {
      const row = sheet.data[r];
      if (!row) continue;
      for (let c = 0; c < row.length; c++) { const cell = row[c]; if (cell) fn(r, c, cell); }
    }
  } else if (Array.isArray(sheet.celldata)) {
    for (const it of sheet.celldata) if (it && it.v && typeof it.v === 'object') fn(it.r, it.c, it.v);
  }
}

/** Value of a cell: rich-text cells have no `v`, so their runs are joined. */
export function cellRaw(cell: LCell | null | undefined): string | number | boolean | null {
  if (!cell) return null;
  if (cell.v !== undefined && cell.v !== null && cell.v !== '') return cell.v;
  if (cell.ct && Array.isArray(cell.ct.s)) { const t = cell.ct.s.map((p) => p.v ?? '').join(''); return t === '' ? null : t; }
  return null;
}
/** What the cell shows (formatted), falling back to the value. */
export function cellText(cell: LCell | null | undefined): string {
  if (!cell) return '';
  if (cell.ct && Array.isArray(cell.ct.s)) return cell.ct.s.map((p) => p.v ?? '').join('');
  if (cell.m !== undefined && cell.m !== null && cell.m !== '') return String(cell.m);
  const v = cellRaw(cell);
  return v === null ? '' : String(v);
}
const hasContent = (cell: LCell) => cellRaw(cell) !== null || typeof cell.f === 'string';

/** Rows and columns in use (by content). */
export function usedSize(sheet: LSheet): { rows: number; cols: number } {
  let rows = 0; let cols = 0;
  forEachCell(sheet, (r, c, cell) => { if (hasContent(cell) || cell.mc) { if (r + 1 > rows) rows = r + 1; if (c + 1 > cols) cols = c + 1; } });
  return { rows, cols };
}

/** The sheet as a dense grid of values (`raw`) or displayed text. */
export function toGrid(sheet: LSheet, mode: 'raw' | 'text' = 'raw'): (string | number | boolean | null)[][] {
  const { rows, cols } = usedSize(sheet);
  const grid: (string | number | boolean | null)[][] = Array.from({ length: rows }, () => new Array(cols).fill(null));
  forEachCell(sheet, (r, c, cell) => {
    if (r >= rows || c >= cols) return;
    grid[r][c] = mode === 'raw' ? cellRaw(cell) : (cellText(cell) === '' ? null : cellText(cell));
  });
  return grid;
}

// getAllSheets() returns live sheet objects that also hold view state the grid rebuilds on
// create. Leave it out of a snapshot so a restored sheet is built like a freshly opened one.
const RUNTIME_KEYS = ['visibledatarow', 'visibledatacolumn', 'ch_width', 'rh_height', 'load', 'celldata',
  'luckysheet_select_save', 'luckysheet_selection_range', 'jfgird_select_save', 'luckysheet_shiftpositon', 'scrollLeft', 'scrollTop'];
export function snapshotSheet(sheet: LSheet): LSheet {
  const copy: LSheet = { ...sheet };
  // A sheet the grid has not built yet holds its cells in `celldata` only: keep them.
  const built = Array.isArray(sheet.data) && sheet.data.length > 0;
  for (const k of RUNTIME_KEYS) if (k !== 'celldata' || built) delete copy[k];
  return copy;
}

export const activeSheet = (sheets: LSheet[]): LSheet => sheets.find((s) => Number(s.status) === 1) ?? sheets[0];

export const colName = (c: number): string => { let s = ''; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
export const cellRef = (r: number, c: number) => `${colName(c)}${r + 1}`;
export function parseRef(ref: string): { r: number; c: number } {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!m) return { r: 0, c: 0 };
  let c = 0;
  for (const ch of m[1].toUpperCase()) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]) - 1, c: c - 1 };
}
export function parseRange(ref: string): { s: { r: number; c: number }; e: { r: number; c: number } } {
  const [a, b] = ref.split(':');
  const s = parseRef(a); const e = b ? parseRef(b) : s;
  return { s: { r: Math.min(s.r, e.r), c: Math.min(s.c, e.c) }, e: { r: Math.max(s.r, e.r), c: Math.max(s.c, e.c) } };
}

/** Does a number format show a date or time? */
export function isDateFormat(fmt: string | undefined): boolean {
  if (!fmt || fmt === 'General' || fmt === '@') return false;
  const bare = fmt.replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').replace(/"[^"]*"/g, '').replace(/\\./g, '');
  return /[ymdhs]/i.test(bare) && !/^[#0?,.%E+\- ]+$/i.test(bare);
}

/** Excel serial date (1900 system) for a JS date in local time. */
export function dateToSerial(d: Date): number {
  const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  return (utc - Date.UTC(1899, 11, 30)) / 86_400_000;
}

/** Unit conversions between the grid (pixels) and Excel (character widths, points). */
export const pxToExcelWidth = (px: number) => Math.max(0, Math.round(((px - 5) / 7) * 100) / 100);
export const excelWidthToPx = (w: number) => Math.round(w * 7 + 5);
export const pxToPt = (px: number) => Math.round(px * 0.75 * 100) / 100;
export const ptToPx = (pt: number) => Math.round(pt / 0.75);

/** Names the grid's font list uses for numeric `ff` values. */
export const GRID_FONTS = ['Times New Roman', 'Arial', 'Tahoma', 'Verdana', 'Microsoft YaHei', 'SimSun', 'SimHei', 'KaiTi', 'FangSong', 'NSimSun', 'STXinwei', 'STXingkai', 'STLiti'];
export const fontName = (ff: string | number | undefined): string | undefined => (ff === undefined || ff === null ? undefined : typeof ff === 'number' || /^\d+$/.test(String(ff)) ? GRID_FONTS[Number(ff)] : String(ff));

/** '#rgb' / '#rrggbb' / 'rgb(r,g,b)' to 'RRGGBB'; undefined when it is not a colour. */
export function toHex6(color: string | null | undefined): string | undefined {
  if (!color) return undefined;
  const s = String(color).trim();
  let m = /^#?([0-9a-f]{6})$/i.exec(s);
  if (m) return m[1].toUpperCase();
  m = /^#?([0-9a-f]{3})$/i.exec(s);
  if (m) return m[1].split('').map((x) => x + x).join('').toUpperCase();
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
  if (m) return [m[1], m[2], m[3]].map((n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0')).join('').toUpperCase();
  return undefined;
}
