/** JSON and PDF output of a workbook, and reading a JSON file back into one. */
import { cellRaw, cellText, colName, emptySheet, fontName, forEachCell, toGrid, toHex6, usedSize, DEFAULT_COLS, DEFAULT_ROWS, type LCell, type LSheet } from './model';
import { bordersOf } from './xlsx-write';
import { typedCell } from './delimited';

export interface JsonOptions {
  /** 'records': first row is the header, each later row an object. 'rows': arrays of values. */
  shape?: 'records' | 'rows';
  /** All sheets as `{ "Sheet name": [...] }`, or only the active one as a plain array. */
  allSheets?: boolean;
  values?: 'raw' | 'text';
  indent?: number;
}

export function sheetToRecords(sheet: LSheet, values: 'raw' | 'text' = 'raw'): Record<string, unknown>[] {
  const grid = toGrid(sheet, values);
  if (!grid.length) return [];
  const seen = new Map<string, number>();
  const header = grid[0].map((h, i) => {
    const base = h === null || h === '' ? colName(i) : String(h);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}_${n}`;
  });
  return grid.slice(1).filter((row) => row.some((v) => v !== null && v !== '')).map((row) => Object.fromEntries(header.map((h, i) => [h, row[i] ?? null])));
}

/** The marker of SheetVue's own JSON workbook format, which keeps everything: formulas, formats, layout, charts, names. */
export const FULL_JSON = 'sheetvue-workbook';
/** The whole workbook as JSON that SheetVue opens again without loss. */
export function workbookToFullJson(sheets: LSheet[], names: Record<string, string> = {}, indent = 0): string {
  const compact = sheets.map((s) => {
    const celldata: NonNullable<LSheet['celldata']> = [];
    forEachCell(s, (r, c, v) => { celldata.push({ r, c, v }); });
    const { data: _data, ...rest } = s;
    for (const k of ['visibledatarow', 'visibledatacolumn', 'ch_width', 'rh_height', 'load', 'luckysheet_select_save', 'luckysheet_selection_range', 'jfgird_select_save', 'scrollLeft', 'scrollTop']) delete (rest as any)[k];
    return { ...rest, celldata, row: Array.isArray(s.data) && s.data.length ? s.data.length : s.row, column: Array.isArray(s.data) && s.data[0] ? s.data[0].length : s.column };
  });
  return JSON.stringify({ format: FULL_JSON, version: 1, names, sheets: compact }, null, indent || undefined);
}

export function workbookToJson(sheets: LSheet[], active: LSheet, o: JsonOptions = {}): string {
  const one = (s: LSheet) => (o.shape === 'rows' ? toGrid(s, o.values ?? 'raw') : sheetToRecords(s, o.values ?? 'raw'));
  const value = o.allSheets ? Object.fromEntries(sheets.map((s) => [s.name, one(s)])) : one(active);
  return JSON.stringify(value, null, o.indent ?? 2);
}

function sheetFromRows(name: string, rows: unknown[][]): LSheet {
  const sheet = emptySheet(String(name).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1');
  const celldata: NonNullable<LSheet['celldata']> = [];
  let cols = 0;
  rows.forEach((row, r) => {
    if (!Array.isArray(row)) return;
    if (row.length > cols) cols = row.length;
    row.forEach((v, c) => {
      let cell: LCell | null = null;
      if (v === null || v === undefined || v === '') cell = null;
      else if (typeof v === 'number') cell = isFinite(v) ? { v, m: String(v), ct: { fa: 'General', t: 'n' } } : { v: String(v), m: String(v), ct: { fa: 'General', t: 'g' } };
      else if (typeof v === 'boolean') cell = { v, m: v ? 'TRUE' : 'FALSE', ct: { fa: 'General', t: 'b' } };
      else if (typeof v === 'string') cell = typedCell(v, { typed: false });
      else cell = { v: JSON.stringify(v), m: JSON.stringify(v), ct: { fa: '@', t: 's' } };
      if (cell) { if (cell.ct?.fa === '@' && typeof v === 'string') cell.ct = { fa: 'General', t: 'g' }; celldata.push({ r, c, v: cell }); }
    });
  });
  sheet.celldata = celldata;
  sheet.row = Math.max(DEFAULT_ROWS, rows.length + 20);
  sheet.column = Math.max(DEFAULT_COLS, cols + 5);
  return sheet;
}

function rowsFrom(value: unknown): unknown[][] | null {
  if (!Array.isArray(value)) return null;
  if (value.every((r) => Array.isArray(r))) return value as unknown[][];
  if (value.every((r) => r && typeof r === 'object' && !Array.isArray(r))) {
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const rec of value as Record<string, unknown>[]) for (const k of Object.keys(rec)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
    return [keys, ...(value as Record<string, unknown>[]).map((rec) => keys.map((k) => rec[k] ?? null))];
  }
  return value.map((v) => [v]);
}

/** A JSON document as sheets: an array of objects or of arrays is one sheet; an object of such arrays is one sheet per key. */
export function jsonToSheets(text: string, name = 'Sheet1'): LSheet[] { return jsonToWorkbook(text, name).sheets; }

/** As `jsonToSheets`, and SheetVue's own workbook JSON comes back whole, with its defined names. */
export function jsonToWorkbook(text: string, name = 'Sheet1'): { sheets: LSheet[]; names?: Record<string, string>; full?: boolean } {
  const value = JSON.parse(text);
  if (value && typeof value === 'object' && value.format === FULL_JSON && Array.isArray(value.sheets) && value.sheets.length && value.sheets.every((s: any) => s && typeof s.name === 'string' && Array.isArray(s.celldata))) {
    const sheets = (value.sheets as LSheet[]).map((s, i) => ({ ...s, config: s.config ?? {}, index: s.index ?? String(i), order: s.order ?? i, status: s.status ?? (i === 0 ? 1 : 0) }));
    return { sheets, names: value.names && typeof value.names === 'object' ? value.names : undefined, full: true };
  }
  return { sheets: plainJsonToSheets(value, name) };
}

function plainJsonToSheets(value: unknown, name: string): LSheet[] {
  const direct = rowsFrom(value);
  if (direct) return [sheetFromRows(name, direct)];
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, rowsFrom(v)] as const).filter(([, rows]) => rows);
    if (entries.length) return entries.map(([k, rows], i) => { const s = sheetFromRows(k, rows!); s.order = i; s.index = String(i); s.status = i === 0 ? 1 : 0; return s; });
    return [sheetFromRows(name, [Object.keys(value as object), Object.values(value as object)])];
  }
  throw new Error('This JSON is a single value. A spreadsheet needs an array of rows or of objects.');
}

/* ------------------------------------ PDF ------------------------------------ */

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const BORDER_CSS = ['', '1px solid', '1px dotted', '1px dotted', '1px dashed', '1px dashed', '1px dashed', '3px double', '2px solid', '2px dashed', '2px dashed', '2px dashed', '2px dashed', '3px solid'];

/**
 * A sheet as an HTML table that keeps what a print needs: column widths, merged cells, fonts,
 * fills, borders, alignment and number formats as shown. Used for PDF output.
 */
export function sheetToHtmlTable(sheet: LSheet): string {
  const { rows, cols } = usedSize(sheet);
  if (!rows || !cols) return '<p>(empty sheet)</p>';
  const cells = new Map<string, LCell>();
  forEachCell(sheet, (r, c, cell) => { if (r < rows && c < cols) cells.set(`${r}_${c}`, cell); });
  const borders = bordersOf(sheet);
  const cfg = sheet.config ?? {};
  const hiddenRow = (r: number) => !!cfg.rowhidden && r in cfg.rowhidden;
  const hiddenCol = (c: number) => !!cfg.colhidden && c in cfg.colhidden;
  const width = (c: number) => Number(cfg.columnlen?.[c] ?? sheet.defaultColWidth ?? 73);
  let html = '<table><colgroup>';
  for (let c = 0; c < cols; c++) if (!hiddenCol(c)) html += `<col style="width:${width(c)}px">`;
  html += '</colgroup>';
  for (let r = 0; r < rows; r++) {
    if (hiddenRow(r)) continue;
    const h = cfg.rowlen?.[r];
    html += `<tr${h ? ` style="height:${Number(h)}px"` : ''}>`;
    for (let c = 0; c < cols; c++) {
      if (hiddenCol(c)) continue;
      const cell = cells.get(`${r}_${c}`);
      const mc = cell?.mc;
      if (mc && (mc.r !== r || mc.c !== c)) continue;
      const st: string[] = [];
      if (cell) {
        const bg = toHex6(cell.bg as string); if (bg) st.push(`background:#${bg}`);
        const fc = toHex6(cell.fc as string); if (fc) st.push(`color:#${fc}`);
        if (Number(cell.bl)) st.push('font-weight:700');
        if (Number(cell.it)) st.push('font-style:italic');
        const deco = [Number(cell.un) ? 'underline' : '', Number(cell.cl) ? 'line-through' : ''].filter(Boolean).join(' ');
        if (deco) st.push(`text-decoration:${deco}`);
        if (cell.fs) st.push(`font-size:${Number(cell.fs)}pt`);
        const ff = fontName(cell.ff); if (ff) st.push(`font-family:'${ff.replace(/'/g, '')}',sans-serif`);
        const raw = cellRaw(cell);
        const ht = cell.ht === undefined || cell.ht === null || cell.ht === '' ? (typeof raw === 'number' ? 2 : 1) : Number(cell.ht);
        st.push(`text-align:${ht === 0 ? 'center' : ht === 2 ? 'right' : 'left'}`);
        const vt = cell.vt === undefined || cell.vt === null || cell.vt === '' ? 2 : Number(cell.vt);
        st.push(`vertical-align:${vt === 0 ? 'middle' : vt === 1 ? 'top' : 'bottom'}`);
        if (Number(cell.tb) === 2) st.push('white-space:pre-wrap'); else st.push('white-space:nowrap');
      }
      const b = borders.get(`${r}_${c}`);
      if (b) for (const [k, cssSide] of [['l', 'left'], ['r', 'right'], ['t', 'top'], ['b', 'bottom']] as const) { const s = b[k]; if (s && BORDER_CSS[s.style]) st.push(`border-${cssSide}:${BORDER_CSS[s.style]} #${toHex6(s.color) ?? '000000'}`); }
      const span = mc ? `${mc.rs && mc.rs > 1 ? ` rowspan="${mc.rs}"` : ''}${mc.cs && mc.cs > 1 ? ` colspan="${mc.cs}"` : ''}` : '';
      html += `<td${span}${st.length ? ` style="${st.join(';')}"` : ''}>${escHtml(cellText(cell))}</td>`;
    }
    html += '</tr>';
  }
  return `${html}</table>`;
}

export interface PdfOptions { title: string; landscape?: boolean; pageSize?: 'A4' | 'A3' | 'Letter' | 'Legal'; gridlines?: boolean; allSheets?: boolean }

export function workbookToPrintHtml(sheets: LSheet[], o: PdfOptions): string {
  const visible = sheets.filter((s) => !s.hide);
  const body = visible.map((s, i) => `<section${i ? ' class="break"' : ''}>${visible.length > 1 ? `<h2>${escHtml(s.name)}</h2>` : ''}${sheetToHtmlTable(s)}</section>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(o.title)}</title><style>
*{box-sizing:border-box} body{margin:0;font:10pt Calibri,Arial,Helvetica,sans-serif;color:#000;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
h2{font-size:11pt;margin:0 0 6pt} section.break{break-before:page;page-break-before:always}
table{border-collapse:collapse;table-layout:fixed} td{padding:1px 3px;overflow:hidden;${o.gridlines === false ? '' : 'border:0.5px solid #d4d4d4;'}height:19px}
tr{break-inside:avoid;page-break-inside:avoid}
</style></head><body>${body}</body></html>`;
}

/**
 * PDF on the device, for when the backend's browser engine is not available: a plain grid of
 * the cell text drawn with jsPDF (text stays selectable; fills, fonts and merged cells are not drawn).
 */
export async function sheetsToPdfOnDevice(sheets: LSheet[], o: PdfOptions): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const format = (o.pageSize ?? 'A4').toLowerCase();
  const doc = new jsPDF({ orientation: o.landscape ? 'landscape' : 'portrait', unit: 'pt', format });
  let font = 'helvetica';
  try {
    const { useNotoSans, notoSansCovers } = await import('~/tools/_shared/pdf-export');
    const sample = sheets.map((s) => toGrid(s, 'text').slice(0, 400).map((r) => r.join('')).join('')).join('');
    if (/[^\u0000-ÿ]/.test(sample) && notoSansCovers(sample.slice(0, 20000))) { await useNotoSans(doc); font = 'NotoSans'; }
  } catch { /* the built-in font is used */ }
  const W = doc.internal.pageSize.getWidth(); const H = doc.internal.pageSize.getHeight();
  const margin = 28; const rowH = 14; const size = 8;
  doc.setFont(font, 'normal'); doc.setFontSize(size);
  let first = true;
  for (const sheet of sheets.filter((s) => !s.hide)) {
    const grid = toGrid(sheet, 'text');
    const cols = grid.reduce((n, r) => Math.max(n, r.length), 0);
    if (!cols) continue;
    const widths = Array.from({ length: cols }, (_, c) => Math.max(24, Math.min(220, Number(sheet.config?.columnlen?.[c] ?? 73) * 0.75)));
    // Columns that do not fit across one page continue on following pages.
    const bands: [number, number][] = [];
    for (let c = 0; c < cols;) { let w = 0; const start = c; while (c < cols && (w + widths[c] <= W - margin * 2 || c === start)) { w += widths[c]; c++; } bands.push([start, c]); }
    const perPage = Math.max(1, Math.floor((H - margin * 2 - 16) / rowH));
    for (let top = 0; top < grid.length; top += perPage) for (const [c0, c1] of bands) {
      if (!first) doc.addPage(format, o.landscape ? 'landscape' : 'portrait');
      first = false;
      doc.setFontSize(7); doc.setTextColor(110);
      doc.text(`${o.title}  ·  ${sheet.name}`, margin, margin - 8);
      doc.setFontSize(size); doc.setTextColor(0); doc.setDrawColor(200); doc.setLineWidth(0.4);
      let y = margin;
      for (let r = top; r < Math.min(grid.length, top + perPage); r++) {
        let x = margin;
        for (let c = c0; c < c1; c++) {
          const w = widths[c];
          if (o.gridlines !== false) doc.rect(x, y, w, rowH);
          const v = grid[r][c];
          if (v !== null && v !== '') {
            let text = String(v).replace(/\s*\n\s*/g, ' ');
            while (text.length > 1 && doc.getTextWidth(text) > w - 5) text = text.slice(0, -2);
            const numeric = typeof cellRawAt(sheet, r, c) === 'number';
            doc.text(text, numeric ? x + w - 3 : x + 3, y + rowH - 4, numeric ? { align: 'right' } : undefined);
          }
          x += w;
        }
        y += rowH;
      }
    }
  }
  return doc.output('blob');
}

const rawCache = new WeakMap<LSheet, Map<string, unknown>>();
function cellRawAt(sheet: LSheet, r: number, c: number): unknown {
  let m = rawCache.get(sheet);
  if (!m) { m = new Map(); const mm = m; forEachCell(sheet, (rr, cc, cell) => { mm.set(`${rr}_${cc}`, cellRaw(cell)); }); rawCache.set(sheet, m); }
  return m.get(`${r}_${c}`);
}
