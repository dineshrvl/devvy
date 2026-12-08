/**
 * Spreadsheet plumbing on SheetJS: read any workbook or delimited text, detect cell types, and write
 * .xlsx files with a styled header, frozen first row, filter and column widths. Import inside `run`.
 *
 * Dates are kept as Excel serial numbers with a date number format, never as JS Date objects, so a
 * value never shifts with the time zone of the device.
 */
import type * as XLSXNS from 'xlsx';
import { Idle } from '~/core/types';
import { blobOf, bytesOf, MIME, NS, parseXml, xmlString } from './_ooxml';

export type XLSXT = typeof XLSXNS;
export type WorkBook = XLSXNS.WorkBook;
export type WorkSheet = XLSXNS.WorkSheet;
export type Cell = XLSXNS.CellObject;
export type Cells = (Cell | undefined)[][];
export type Plain = string | number | boolean | null;

export const loadXlsx = (): Promise<XLSXT> => import('xlsx');

const TEXT_EXT = /\.(csv|tsv|tab|txt)$/i;
export const baseName = (name: string) => name.replace(/\.[^.]+$/, '');
/** Sheet names: at most 31 characters, none of \ / ? * [ ] :, unique in the workbook. */
export function sheetName(want: string, taken: string[] = []): string {
  const base = (want.replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim() || 'Sheet').slice(0, 31);
  let name = base;
  for (let i = 2; taken.some((t) => t.toLowerCase() === name.toLowerCase()); i++) { const tail = ` (${i})`; name = base.slice(0, 31 - tail.length) + tail; }
  return name;
}

// ---- dates ---------------------------------------------------------------------------------------
/** Excel serial number for a UTC date. */
export const toSerial = (y: number, m: number, d: number, hh = 0, mm = 0, ss = 0) => Date.UTC(y, m - 1, d, hh, mm, ss) / 86400000 + 25569;
/** ISO text for an Excel serial: a date when it has no time part, otherwise date and time. */
export function serialToIso(serial: number, date1904 = false): string {
  const ms = Math.round((serial + (date1904 ? 1462 : 0) - 25569) * 86400000);
  const d = new Date(ms);
  if (isNaN(d.getTime())) return String(serial);
  const iso = d.toISOString();
  if (serial < 1) return iso.slice(11, 19);
  return ms % 86400000 === 0 ? iso.slice(0, 10) : iso.slice(0, 19);
}
export const isDateCell = (X: XLSXT, c: Cell | undefined): boolean => !!c && c.t === 'n' && typeof c.z === 'string' && c.z !== 'General' && X.SSF.is_date(c.z);

// ---- type detection ------------------------------------------------------------------------------
export interface Detect { numbers?: boolean; dates?: boolean; booleans?: boolean; dayFirst?: boolean }
const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const THOUSANDS = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z)?)?$/;
const DMY = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/;
const validDate = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate() && y >= 1900 && y <= 9999;

/** The typed cell for a piece of text. Leading zeros, numbers over 15 digits and anything unrecognised stay text. */
export function detectCell(raw: string, o: Detect = { numbers: true, dates: true, booleans: true }): Cell | undefined {
  if (raw === '' || raw == null) return undefined;
  const s = raw.trim();
  if (o.numbers !== false && s) {
    const pct = s.endsWith('%') ? s.slice(0, -1).trim() : null;
    const body = (pct ?? s);
    const plain = THOUSANDS.test(body) ? body.replace(/,/g, '') : body;
    if (NUM.test(plain)) {
      const digits = plain.replace(/[eE].*$/, '').replace(/[^\d]/g, '');
      const leadingZero = /^[+-]?0\d/.test(plain);
      if (!leadingZero && digits.replace(/^0+/, '').length <= 15) {
        const n = Number(plain);
        if (isFinite(n)) {
          if (pct != null) return { t: 'n', v: n / 100, z: /\./.test(plain) ? '0.00%' : '0%' };
          return THOUSANDS.test(body) ? { t: 'n', v: n, z: /\./.test(plain) ? '#,##0.00' : '#,##0' } : { t: 'n', v: n };
        }
      }
    }
  }
  if (o.booleans !== false && /^(true|false)$/i.test(s)) return { t: 'b', v: s.toLowerCase() === 'true' };
  if (o.dates !== false) {
    let m = ISO.exec(s);
    if (m && validDate(+m[1], +m[2], +m[3])) {
      const time = m[4] != null;
      return { t: 'n', v: toSerial(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)), z: time ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd' };
    }
    m = o.dayFirst == null ? null : DMY.exec(s);
    if (m) {
      const [d, mo] = o.dayFirst ? [+m[1], +m[2]] : [+m[2], +m[1]];
      if (validDate(+m[3], mo, d)) return { t: 'n', v: toSerial(+m[3], mo, d), z: 'yyyy-mm-dd' };
    }
  }
  return { t: 's', v: raw };
}

// ---- reading -------------------------------------------------------------------------------------
/** Text of a delimited file: UTF-8 (with or without a byte order mark), UTF-16 with its mark, else Windows-1252 (old Excel exports). */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}
export interface ParsedText { rows: string[][]; delimiter: string }
export async function parseDelimited(text: string, delimiter = ''): Promise<ParsedText> {
  const { default: Papa } = await import('papaparse');
  const r = Papa.parse<string[]>(text.replace(/^﻿/, ''), { delimiter: delimiter === 'tab' ? '\t' : delimiter, skipEmptyLines: 'greedy' });
  return { rows: r.data as string[][], delimiter: r.meta.delimiter };
}
export function textRowsToSheet(X: XLSXT, rows: string[][], detect: Detect | false, headerRow = true): WorkSheet {
  const cells: Cells = rows.map((r, i) => r.map((v) => (v === '' || v == null ? undefined : detect === false || (headerRow && i === 0) ? { t: 's', v: String(v) } as Cell : detectCell(String(v), detect))));
  return cellsToSheet(X, cells);
}

/** Read a workbook: .xlsx, .xlsm, .xlsb, .xls, .ods, or delimited text (.csv, .tsv, .txt). */
export async function readBook(X: XLSXT, file: Blob & { name?: string }, opts: { detect?: Detect | false; delimiter?: string } = {}): Promise<WorkBook> {
  const name = file.name ?? '';
  if (TEXT_EXT.test(name) || /^text\//.test(file.type)) {
    const text = decodeText(await bytesOf(file));
    const parsed = await parseDelimited(text, opts.delimiter ?? (/\.(tsv|tab)$/i.test(name) ? '\t' : ''));
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, textRowsToSheet(X, parsed.rows, opts.detect ?? {}), sheetName(baseName(name) || 'Sheet1'));
    return wb;
  }
  let wb: WorkBook;
  const { fillMissingResults } = await import('./_excelCalc');
  try {
    const { withAstralCharacters } = await import('~/legacy/sheet/xml-chars');
    // Stubs keep formulas saved without a result (files written by programs); fillMissingResults works those results out.
    wb = X.read(withAstralCharacters(await bytesOf(file)), { type: 'array', cellNF: true, cellFormula: true, cellDates: false, cellStyles: false, bookVBA: false, sheetStubs: true });
  } catch (e) {
    const msg = (e as Error)?.message ?? '';
    if (/password/i.test(msg)) throw new Error('This workbook is protected with a file-open password. Remove the password first (Excel Tools, Remove file-open password), then choose it again.');
    throw new Error('This file could not be read as a spreadsheet. Supported: .xlsx, .xlsm, .xlsb, .xls, .ods, .csv and .tsv.');
  }
  fillMissingResults(X, wb);
  return wb;
}
export const firstFile = (files: File[] | undefined): File => { const f = files?.[0]; if (!f) throw new Idle('Choose a file to begin'); return f; };

/** The cells of a sheet as a dense grid of SheetJS cell objects (undefined where empty). */
export function sheetCells(X: XLSXT, ws: WorkSheet | undefined): Cells {
  if (!ws || !ws['!ref']) return [];
  const range = X.utils.decode_range(ws['!ref']);
  const out: Cells = [];
  for (let r = 0; r <= range.e.r; r++) {
    const row: (Cell | undefined)[] = [];
    for (let c = 0; c <= range.e.c; c++) {
      const cell = ws[X.utils.encode_cell({ r, c })] as Cell | undefined;
      row.push(cell && cell.t !== 'z' && cell.v !== undefined ? cell : undefined);
    }
    out.push(row);
  }
  return out;
}
/** What the cell shows on screen. */
export const shown = (c: Cell | undefined): string => (c ? c.w ?? (c.t === 'b' ? (c.v ? 'TRUE' : 'FALSE') : String(c.v ?? '')) : '');
/** What the cell shows, applying its number format when the file did not store the formatted text. */
export function formatCell(X: XLSXT, c: Cell | undefined): string {
  if (!c || c.v == null) return '';
  if (c.w != null) return c.w;
  if (c.t === 'n' && c.z && c.z !== 'General') { try { return X.SSF.format(String(c.z), c.v); } catch { /* unknown format */ } }
  return shown(c);
}
/** A plain value: numbers, booleans, text, ISO text for dates, null for empty. */
export function plainOf(X: XLSXT, c: Cell | undefined, date1904 = false): Plain {
  if (!c || c.v == null) return null;
  if (c.t === 'n') return isDateCell(X, c) ? serialToIso(c.v as number, date1904) : (c.v as number);
  if (c.t === 'b') return !!c.v;
  if (c.t === 'e') return shown(c) || '#ERROR';
  if (c.v instanceof Date) return c.v.toISOString();
  return String(c.v);
}
export const is1904 = (wb: WorkBook) => !!wb.Workbook?.WBProps?.date1904;
/** A sheet as rows of plain values (`typed`) or of the text each cell shows (`formatted`). */
export function sheetTable(X: XLSXT, wb: WorkBook, ws: WorkSheet, values: 'typed' | 'formatted' = 'typed'): Plain[][] {
  const d = is1904(wb);
  return trimGrid(sheetCells(X, ws).map((row) => row.map((c) => (values === 'formatted' ? (c ? formatCell(X, c) : null) : plainOf(X, c, d)))));
}
/** Drop empty rows at the bottom and empty columns at the right. */
export function trimGrid<T>(rows: (T | null | undefined)[][]): T[][] {
  const filled = (v: unknown) => v != null && v !== '';
  let lastRow = -1, lastCol = -1;
  rows.forEach((r, i) => { for (let c = r.length - 1; c >= 0; c--) if (filled(r[c])) { lastRow = i; if (c > lastCol) lastCol = c; break; } });
  return rows.slice(0, lastRow + 1).map((r) => Array.from({ length: lastCol + 1 }, (_, c) => (r[c] ?? null) as T));
}

// ---- writing -------------------------------------------------------------------------------------
/** Build a sheet from a grid of cell objects. Formulas and number formats on the cells are kept. */
export function cellsToSheet(X: XLSXT, cells: Cells): WorkSheet {
  const ws: WorkSheet = {};
  let maxC = 0;
  cells.forEach((row, r) => row.forEach((c, i) => {
    if (!c || c.v == null) return;
    const out: Cell = { t: c.t, v: c.v };
    if (c.z && c.z !== 'General') out.z = c.z;
    if (c.f) out.f = c.f;
    if (c.l) out.l = c.l;
    ws[X.utils.encode_cell({ r, c: i })] = out;
    if (i > maxC) maxC = i;
  }));
  ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, cells.length - 1), c: maxC } });
  return ws;
}
/** A cell object for a plain value. */
export const cellOf = (v: Plain | undefined): Cell | undefined => (v == null || v === '' ? undefined : typeof v === 'number' ? { t: 'n', v } : typeof v === 'boolean' ? { t: 'b', v } : { t: 's', v: String(v) });
export const plainToSheet = (X: XLSXT, rows: Plain[][]): WorkSheet => cellsToSheet(X, rows.map((r) => r.map(cellOf)));

/** Column widths from the longest value in each column (first 3,000 rows), between 6 and 60 characters. */
export function autoWidths(X: XLSXT, ws: WorkSheet): void {
  if (!ws['!ref']) return;
  const range = X.utils.decode_range(ws['!ref']);
  const cols: { wch: number }[] = [];
  for (let c = 0; c <= range.e.c; c++) {
    let w = 6;
    for (let r = 0; r <= Math.min(range.e.r, 3000); r++) {
      const cell = ws[X.utils.encode_cell({ r, c })] as Cell | undefined;
      if (!cell) continue;
      const len = (cell.w ?? (isDateCell(X, cell) ? String(cell.z ?? '') : String(cell.v ?? ''))).split('\n').reduce((m, l) => Math.max(m, l.length), 0);
      if (len + 2 > w) w = len + 2;
    }
    cols.push({ wch: Math.min(60, w) });
  }
  ws['!cols'] = cols;
}
export function setFilter(X: XLSXT, ws: WorkSheet): void { if (ws['!ref']) ws['!autofilter'] = { ref: ws['!ref'] }; }

export type Mark = 'header' | 'changed' | 'added' | 'removed';
const FILLS: Record<Mark, string> = { header: 'FFD9E1F2', changed: 'FFFFF2CC', added: 'FFC6EFCE', removed: 'FFFFC7CE' };
export interface Finish {
  /** Bold text on a light fill for row 1 of these sheets (indexes), or of every sheet when true. */
  header?: boolean | number[];
  /** Keep row 1 in view while scrolling. */
  freeze?: boolean | number[];
  /** Cell highlights: sheet index -> cell reference -> colour. */
  marks?: Record<number, Record<string, Mark>>;
}

/**
 * Write a workbook as .xlsx. SheetJS writes values, formulas, number formats, widths and filters;
 * the header style, frozen row and highlights are then added to the package directly.
 */
export async function writeBook(X: XLSXT, wb: WorkBook, finish: Finish = {}): Promise<Blob> {
  if (!wb.SheetNames.length) throw new Error('There is nothing to write: the result has no sheets.');
  const bytes = new Uint8Array(X.write(wb, { type: 'array', bookType: 'xlsx', compression: true, bookSST: true }) as ArrayBuffer);
  const want = (v: boolean | number[] | undefined, i: number) => (Array.isArray(v) ? v.includes(i) : !!v);
  const any = wb.SheetNames.some((_, i) => want(finish.header, i) || want(finish.freeze, i) || finish.marks?.[i]);
  if (!any) return blobOf(bytes, MIME.xlsx);
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const styles = parseXml(await zip.file('xl/styles.xml')!.async('string'));
  const one = (local: string) => styles.getElementsByTagNameNS(NS.s, local)[0]!;
  const fonts = one('fonts'), fills = one('fills'), xfs = one('cellXfs');
  const el = (local: string, attrs: Record<string, string> = {}) => { const e = styles.createElementNS(NS.s, local); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const bump = (parent: Element) => { parent.setAttribute('count', String(parent.children.length)); return parent.children.length - 1; };
  let boldFont = -1;
  const fillIds = new Map<Mark, number>(), xfIds = new Map<string, number>();
  const xfFor = (base: number, mark: Mark): number => {
    const key = `${base}:${mark}`;
    const hit = xfIds.get(key);
    if (hit != null) return hit;
    if (!fillIds.has(mark)) {
      const fill = el('fill'), pattern = el('patternFill', { patternType: 'solid' });
      pattern.append(el('fgColor', { rgb: FILLS[mark] }), el('bgColor', { indexed: '64' }));
      fill.append(pattern); fills.append(fill);
      fillIds.set(mark, bump(fills));
    }
    const xf = (xfs.children[base] ?? xfs.children[0]).cloneNode(true) as Element;
    xf.setAttribute('fillId', String(fillIds.get(mark))); xf.setAttribute('applyFill', '1');
    if (mark === 'header') {
      if (boldFont < 0) { const f = fonts.children[0].cloneNode(true) as Element; f.insertBefore(el('b'), f.firstChild); fonts.append(f); boldFont = bump(fonts); }
      xf.setAttribute('fontId', String(boldFont)); xf.setAttribute('applyFont', '1');
    }
    xfs.append(xf);
    const id = bump(xfs);
    xfIds.set(key, id);
    return id;
  };
  for (let i = 0; i < wb.SheetNames.length; i++) {
    const head = want(finish.header, i), freeze = want(finish.freeze, i), marks = finish.marks?.[i];
    if (!head && !freeze && !marks) continue;
    const path = `xl/worksheets/sheet${i + 1}.xml`;
    let xml = await zip.file(path)!.async('string');
    if (head || marks) {
      xml = xml.replace(/<c ([^>]*?)(\/?)>/g, (m, attrs: string, self: string) => {
        const r = /(?:^|\s)r="([A-Z]+)(\d+)"/.exec(attrs);
        if (!r) return m;
        const mark = marks?.[r[1] + r[2]] ?? (head && r[2] === '1' ? 'header' : undefined);
        if (!mark) return m;
        const s = /(?:^|\s)s="(\d+)"/.exec(attrs);
        const id = xfFor(s ? +s[1] : 0, mark);
        return `<c ${s ? attrs.replace(/(^|\s)s="\d+"/, `$1s="${id}"`) : `${attrs} s="${id}"`}${self}>`;
      });
    }
    if (freeze) xml = xml.replace(/<sheetView workbookViewId="0"\s*\/>/, '<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView>');
    zip.file(path, xml);
  }
  zip.file('xl/styles.xml', xmlString(styles));
  return blobOf(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), MIME.xlsx);
}

// ---- choosing sheets -----------------------------------------------------------------------------
export const SHEET_OPTIONS = [
  { id: 'sheets', label: 'Sheets', kind: 'select' as const, default: 'first', choices: [{ value: 'first', label: 'First sheet' }, { value: 'all', label: 'All sheets' }, { value: 'named', label: 'One sheet by name or number' }] },
  { id: 'sheetName', label: 'Sheet name or number', kind: 'text' as const, default: '', placeholder: 'Sales or 2', showIf: (o: Record<string, any>) => o.sheets === 'named', help: 'The name on the sheet tab, or its position counting from 1.' },
];
export function findSheet(wb: WorkBook, want: string): string {
  const w = String(want ?? '').trim();
  if (!w) return wb.SheetNames[0];
  const byName = wb.SheetNames.find((n) => n.toLowerCase() === w.toLowerCase());
  if (byName) return byName;
  if (/^\d+$/.test(w) && +w >= 1 && +w <= wb.SheetNames.length) return wb.SheetNames[+w - 1];
  throw new Error(`There is no sheet "${w}". This workbook has: ${wb.SheetNames.join(', ')}.`);
}
export function pickSheets(wb: WorkBook, opt: Record<string, any>): string[] {
  if (!wb.SheetNames.length) throw new Error('This workbook has no sheets.');
  if (opt.sheets === 'all') return wb.SheetNames.slice();
  if (opt.sheets === 'named') return [findSheet(wb, opt.sheetName)];
  return [wb.SheetNames[0]];
}

/** Unique, non-empty column names from a header row. */
export function headerNames(row: Plain[] | undefined, width: number): string[] {
  const seen = new Map<string, number>();
  return Array.from({ length: width }, (_, i) => {
    const base = String(row?.[i] ?? '').trim() || `Column ${i + 1}`;
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    return n > 1 ? `${base} ${n}` : base;
  });
}
/** Split a table into its column names and data rows. Without a header row the names are Column 1, Column 2 ... */
export function withHeader(rows: Plain[][], header: boolean): { columns: string[]; data: Plain[][] } {
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  return header ? { columns: headerNames(rows[0], width), data: rows.slice(1) } : { columns: headerNames(undefined, width), data: rows };
}
