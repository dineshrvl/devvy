/**
 * CSV / TSV and other delimited text, to and from the workbook model.
 * Reading detects the encoding (UTF-8, UTF-16 by byte order mark) and the delimiter.
 */
import Papa from 'papaparse';
import { DEFAULT_COLS, DEFAULT_ROWS, activeSheet, dateToSerial, emptySheet, toGrid, type LCell, type LSheet } from './model';

export const DELIMITERS = [
  { value: ',', label: 'Comma  ,' }, { value: ';', label: 'Semicolon  ;' }, { value: '\t', label: 'Tab' }, { value: '|', label: 'Pipe  |' }, { value: ' ', label: 'Space' },
];
export const delimiterName = (d: string) => (d === '\t' ? 'tab' : d === ',' ? 'comma' : d === ';' ? 'semicolon' : d === '|' ? 'pipe' : d === ' ' ? 'space' : `"${d}"`);

export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/**
 * The delimiter that splits the first lines into the most consistent number of columns,
 * ignoring delimiters inside quotes. A `sep=;` first line (written by Excel) wins.
 */
export function detectDelimiter(text: string, candidates = [',', ';', '\t', '|']): string {
  const sep = /^sep=(.)\r?\n/i.exec(text);
  if (sep) return sep[1];
  const lines: string[] = [];
  let line = ''; let quoted = false;
  for (let i = 0; i < text.length && lines.length < 30; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    if ((ch === '\n' || ch === '\r') && !quoted) { if (line.trim()) lines.push(line); line = ''; if (ch === '\r' && text[i + 1] === '\n') i++; continue; }
    line += ch;
  }
  if (line.trim() && lines.length < 30) lines.push(line);
  if (!lines.length) return ',';
  let best = ','; let bestScore = -1;
  for (const d of candidates) {
    const counts = lines.map((l) => { let n = 0; let q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === d && !q) n++; } return n; });
    const first = counts[0];
    if (!first) continue;
    const same = counts.filter((c) => c === first).length / counts.length;
    const score = same * 1000 + Math.min(first, 200);
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

export interface DelimitedOptions {
  /** Empty or undefined: detect. */
  delimiter?: string;
  /** Turn text that looks like a number, date or boolean into that type (as Excel does). Default true. */
  typed?: boolean;
  /** Let a value that starts with "=" become a formula. Off by default: a CSV from an unknown source should not run formulas. */
  formulas?: boolean;
}

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const THOUSANDS = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/;

/** A text field as a typed cell. Leading zeros, long digit strings and anything ambiguous stay text. */
export function typedCell(text: string, o: DelimitedOptions = {}): LCell | null {
  if (text === '' || text === undefined || text === null) return null;
  const t = text.trim();
  if (o.formulas && t.length > 1 && t[0] === '=') return { f: t, v: '', m: '', ct: { fa: 'General', t: 'g' } };
  if (o.typed !== false && t !== '') {
    // The number format keeps the decimals as written, so "1.50" is still shown, and saved, as 1.50.
    const decimals = /\.(\d+)%?$/.exec(t)?.[1].length ?? 0;
    const zeros = decimals ? `.${'0'.repeat(decimals)}` : '';
    if (NUMBER.test(t) && !/^[+-]?0\d/.test(t) && t.replace(/\D/g, '').length <= 15) {
      const n = Number(t);
      if (isFinite(n)) return { v: n, m: /^\+|[eE]/.test(t) ? String(n) : t, ct: { fa: decimals && /0$/.test(t) && !/[eE]/.test(t) ? `0${zeros}` : 'General', t: 'n' } };
    }
    if (THOUSANDS.test(t)) { const n = Number(t.replace(/,/g, '')); return { v: n, m: t, ct: { fa: `#,##0${zeros}`, t: 'n' } }; }
    if (/^[+-]?\d+(\.\d+)?%$/.test(t)) { const n = Number((Number(t.slice(0, -1)) / 100).toPrecision(15)); return { v: n, m: t, ct: { fa: `0${zeros}%`, t: 'n' } }; }
    if (/^(true|false)$/i.test(t)) { const b = /^true$/i.test(t); return { v: b, m: b ? 'TRUE' : 'FALSE', ct: { fa: 'General', t: 'b' } }; }
    const d = ISO_DATE.exec(t);
    if (d) {
      const date = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(d[4] ?? 0), Number(d[5] ?? 0), Number(d[6] ?? 0));
      if (!isNaN(date.getTime()) && date.getMonth() === Number(d[2]) - 1) {
        const fa = d[4] === undefined ? 'yyyy-mm-dd' : d[6] === undefined ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd hh:mm:ss';
        return { v: dateToSerial(date), m: t.replace('T', ' '), ct: { fa, t: 'd' } };
      }
    }
  }
  return { v: text, m: text, ct: { fa: o.typed === false ? '@' : 'General', t: o.typed === false ? 's' : 'g' } };
}

export interface DelimitedResult { sheet: LSheet; delimiter: string; rows: number; columns: number; warnings: string[] }

export function readDelimited(text: string, sheetName = 'Sheet1', o: DelimitedOptions = {}): DelimitedResult {
  const warnings: string[] = [];
  let body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const sep = /^sep=(.)\r?\n/i.exec(body);
  if (sep) body = body.slice(sep[0].length);
  const delimiter = o.delimiter || (sep ? sep[1] : detectDelimiter(body));
  const parsed = Papa.parse<string[]>(body, { delimiter, skipEmptyLines: false, header: false });
  const fatal = parsed.errors.filter((e) => e.type === 'Quotes');
  if (fatal.length) warnings.push(`${fatal.length} row${fatal.length === 1 ? ' has' : 's have'} an unclosed quote; the text was read as far as it could be (first at row ${(fatal[0].row ?? 0) + 1}).`);
  const rows = parsed.data;
  while (rows.length && rows[rows.length - 1].every((v) => v === '' || v === undefined)) rows.pop();
  const sheet = emptySheet(sheetName.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1');
  const celldata: NonNullable<LSheet['celldata']> = [];
  let columns = 0;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (row.length > columns) columns = row.length;
    for (let c = 0; c < row.length; c++) { const cell = typedCell(row[c], o); if (cell) celldata.push({ r, c, v: cell }); }
  }
  sheet.celldata = celldata;
  sheet.row = Math.max(DEFAULT_ROWS, rows.length + 20);
  sheet.column = Math.max(DEFAULT_COLS, columns + 5);
  if (o.formulas) sheet.calcChain = celldata.filter((x) => x.v?.f).map((x) => ({ r: x.r, c: x.c, index: sheet.index, func: [true, '', x.v!.f], color: 'w', parent: null, chidren: {}, times: 0 }));
  return { sheet, delimiter, rows: rows.length, columns, warnings };
}

export interface WriteDelimitedOptions {
  delimiter?: string;
  /** 'text': what the cells show (formatted numbers and dates). 'raw': the underlying values. */
  values?: 'text' | 'raw';
  /** Start with a byte order mark so Excel reads UTF-8 correctly. Default true for CSV. */
  bom?: boolean;
  newline?: '\r\n' | '\n';
  /** End the last row with a line break too, as Excel does. */
  finalNewline?: boolean;
}

/** One sheet as delimited text. Fields are quoted when they contain the delimiter, a quote or a line break. */
export function writeDelimited(sheet: LSheet, o: WriteDelimitedOptions = {}): string {
  const delimiter = o.delimiter ?? ',';
  const newline = o.newline ?? '\r\n';
  const needsQuote = new RegExp(`["\\r\\n${delimiter === '\t' ? '\\t' : delimiter.replace(/[|\\{}()[\]^$+*?.]/g, '\\$&')}]|^\\s|\\s$`);
  const grid = toGrid(sheet, o.values ?? 'text');
  // Every row gets as many fields as the widest row, as Excel writes it: readers that expect a fixed
  // number of columns (database imports) refuse rows whose empty last fields were left off.
  let width = 0;
  for (const row of grid) {
    let last = row.length - 1;
    while (last >= 0 && (row[last] === null || row[last] === '')) last--;
    width = Math.max(width, last + 1);
  }
  const out = grid.map((row) => Array.from({ length: width }, (_, c) => {
    const v = row[c];
    const s = v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v);
    return needsQuote.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(delimiter)).join(newline);
  return (o.bom ? '﻿' : '') + out + (o.finalNewline && out ? newline : '');
}

export const sheetForText = (sheets: LSheet[]) => activeSheet(sheets);
