/**
 * What SheetVue does with files, kept apart from the screen so it can be tested: turn opened
 * bytes into a workbook, and a workbook into the bytes of a chosen format.
 */
import { FILE_TYPES, type FileType } from '~/platform/files';
import { activeSheet, emptySheet, type LSheet, type SheetFormat } from './model';
import { readSpreadsheet } from './xlsx-read';
import { writeXlsx } from './xlsx-write';
import { decodeText, delimiterName, readDelimited, writeDelimited, type DelimitedOptions } from './delimited';
import { jsonToWorkbook, workbookToFullJson, workbookToJson, type JsonOptions } from './export';
import { chartsOf } from './charts';

export const UNTITLED = 'Untitled.xlsx';
export const extOf = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
export const baseOf = (name: string) => name.replace(/\.[^./\\]+$/, '') || 'Untitled';
export const withExt = (name: string, ext: string) => `${baseOf(name)}.${ext}`;

/** How the text of an opened delimited file was written, so Save writes it back the same way. */
export interface TextInfo { delimiter: string; bom: boolean; newline: '\r\n' | '\n'; /** The text ended with a line break. */ final?: boolean }

export interface Opened {
  sheets: LSheet[];
  /** The format Save writes back in. Null when the file's own format cannot be written (.xls, .ods): Save then asks for a new .xlsx. */
  format: SheetFormat | null;
  /** Format the file came in, for the messages. */
  source: string;
  text?: TextInfo;
  /** Decoded text of a delimited file, kept so it can be read again with another delimiter. */
  sourceText?: string;
  /** Defined names of the workbook. */
  names?: Record<string, string>;
  /** True for SheetVue's own workbook JSON, which Save writes back whole. */
  fullJson?: boolean;
  warnings: string[];
}

const DELIMITED = new Set(['csv', 'tsv', 'tab', 'txt', 'psv', 'dsv']);

/** Read an opened or dropped file. Throws a plain message when it is not a spreadsheet. */
export function openWorkbook(bytes: Uint8Array, name: string, o: DelimitedOptions = {}): Opened {
  const ext = extOf(name);
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf;
  if (ext === 'json' && !zip) {
    const book = jsonToWorkbook(decodeText(bytes), baseOf(name));
    return { sheets: book.sheets, names: book.names, fullJson: !!book.full, format: 'json', source: 'json', warnings: [] };
  }
  if (DELIMITED.has(ext) && !zip && !ole) return openDelimitedText(decodeText(bytes), name, { delimiter: ext === 'tsv' || ext === 'tab' ? '\t' : ext === 'psv' ? '|' : undefined, ...o }, bytes);
  if (!zip && !ole && looksLikeText(bytes) && !/^\s*</.test(decodeText(bytes.subarray(0, 200)))) return openDelimitedText(decodeText(bytes), name, o, bytes);
  if (!bytes.length) throw new Error('The file is empty.');
  let wb;
  try { wb = readSpreadsheet(bytes, name); }
  catch (e) { throw new Error(/password|encrypt/i.test(String((e as Error).message)) ? 'The workbook is protected with a password. Remove the password in Excel and open it again.' : `This file could not be read as a spreadsheet (${(e as Error).message}).`); }
  if (!wb.sheets.length) throw new Error('The workbook has no sheets.');
  const format: SheetFormat | null = ext === 'xlsx' ? 'xlsx' : null;
  const warnings = [...wb.warnings];
  if (ext === 'xlsm') warnings.push('Macros in an .xlsm file are not kept. Save writes a new .xlsx so the original stays as it is.');
  else if (!format) warnings.push(`.${ext || 'this format'} cannot be written back. Save writes a new .xlsx so the original stays as it is.`);
  return { sheets: wb.sheets, names: wb.names, format, source: ext || 'xlsx', warnings };
}

function looksLikeText(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 4096);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return true;
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return true;
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return false;
  return n > 0;
}

export function openDelimitedText(text: string, name: string, o: DelimitedOptions = {}, bytes?: Uint8Array): Opened {
  const res = readDelimited(text, baseOf(name), o);
  const ext = extOf(name);
  const format: SheetFormat = res.delimiter === '\t' && ext !== 'csv' ? 'tsv' : 'csv';
  const bom = bytes ? (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) : text.charCodeAt(0) === 0xfeff;
  const warnings = [...res.warnings];
  if (bytes && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) warnings.push('The file was UTF-16. Save writes it as UTF-8.');
  return {
    sheets: [res.sheet], format, source: ext || 'csv', sourceText: text,
    text: { delimiter: res.delimiter, bom, newline: /\r\n/.test(text) || !/\n/.test(text) ? '\r\n' : '\n', final: /\n$/.test(text) },
    warnings: [`${res.rows.toLocaleString()} rows, ${res.columns} columns, split on ${delimiterName(res.delimiter)}${o.delimiter ? '' : ' (detected)'}.`, ...warnings],
  };
}

export const FORMATS: { value: SheetFormat; label: string; ext: string; type: FileType }[] = [
  { value: 'xlsx', label: 'Excel workbook (.xlsx)', ext: 'xlsx', type: FILE_TYPES.excel },
  { value: 'csv', label: 'CSV, active sheet (.csv)', ext: 'csv', type: FILE_TYPES.csv },
  { value: 'tsv', label: 'TSV, active sheet (.tsv)', ext: 'tsv', type: FILE_TYPES.tsv },
  { value: 'json', label: 'JSON (.json)', ext: 'json', type: FILE_TYPES.json },
];
export const formatInfo = (f: SheetFormat) => FORMATS.find((x) => x.value === f)!;
export const OPEN_TYPES: FileType[] = [
  { description: 'Spreadsheets and data', extensions: ['xlsx', 'xlsm', 'xls', 'xlsb', 'ods', 'csv', 'tsv', 'tab', 'txt', 'json'], mime: FILE_TYPES.excel.mime },
  FILE_TYPES.excel, FILE_TYPES.csv, FILE_TYPES.tsv, FILE_TYPES.json,
];

export interface SerializeOptions { text?: TextInfo; json?: JsonOptions & { full?: boolean }; names?: Record<string, string> }

/** The workbook in a format. Text formats hold the active sheet (JSON: every sheet when there are several). */
export function serializeWorkbook(sheets: LSheet[], format: SheetFormat, o: SerializeOptions = {}): Uint8Array | string {
  const list = sheets.length ? sheets : [emptySheet()];
  const active = activeSheet(list);
  switch (format) {
    case 'xlsx': return writeXlsx(list, { names: o.names });
    case 'csv': return writeDelimited(active, { delimiter: o.text && o.text.delimiter !== '\t' ? o.text.delimiter : ',', bom: o.text ? o.text.bom : true, newline: o.text?.newline ?? '\r\n', finalNewline: o.text?.final ?? true });
    case 'tsv': return writeDelimited(active, { delimiter: '\t', bom: o.text?.bom ?? false, newline: o.text?.newline ?? '\r\n', finalNewline: o.text?.final ?? true });
    case 'json': if (o.json?.full) return workbookToFullJson(list, o.names ?? {}, o.json.indent ?? 0);
      return workbookToJson(list, active, { allSheets: list.filter((s) => !s.hide).length > 1, ...o.json });
    default: throw new Error(`Unknown format ${String(format)}`);
  }
}

/** What saving in a text format leaves behind, so the user is told before it happens. */
export function lossNote(sheets: LSheet[], format: SheetFormat): string | null {
  if (format === 'xlsx') return sheets.some((s) => (s as any).isPivotTable) ? 'Pivot tables are written as the values they show, with a note on the sheet: Excel will see ordinary cells, not a pivot table.' : null;
  const many = sheets.filter((s) => !s.hide).length > 1;
  if (format === 'json') return 'JSON keeps values only: formulas, formatting and layout are not saved.';
  return `${format.toUpperCase()} keeps the text of ${many ? 'the active sheet only' : 'the cells'}: formulas, formatting${many ? ', the other sheets' : ''} and layout are not saved.`;
}

/** A cheap fingerprint of what the grid's hooks do not report (sheets added, renamed, moved, frozen, resized). */
export function structureKey(sheets: LSheet[] | null): string {
  if (!sheets) return '';
  return sheets.map((s) => [s.name, s.order, s.hide ? 1 : 0, s.color ?? '', JSON.stringify(s.frozen ?? null), s.zoomRatio ?? 1,
    Object.keys(s.config?.columnlen ?? {}).length, Object.keys(s.config?.rowlen ?? {}).length, Object.keys(s.config?.merge ?? {}).length,
    (s.config?.borderInfo ?? []).length, JSON.stringify(s.filter_select ?? null), (s.luckysheet_conditionformat_save ?? []).length,
    Object.keys(s.dataVerification ?? {}).length, Array.isArray((s as any).images) ? (s as any).images.length : Object.keys(((s as any).images ?? {})).length,
    JSON.stringify(chartsOf(s)), JSON.stringify((s as any).dvPrint ?? null), Array.isArray(s.data) ? s.data.length : 0, Array.isArray(s.data) && s.data[0] ? s.data[0].length : 0].join('~')).join('|');
}

/** Whether the workbook is small enough to also keep in the tab state (which is what "save to a collection" stores). */
export function fitsTabState(sheets: LSheet[], maxCells = 20_000): boolean {
  let n = 0;
  for (const s of sheets) {
    if (Array.isArray(s.data)) { for (const row of s.data) { if (!row) continue; for (const c of row) if (c) n++; if (n > maxCells) return false; } }
    else n += s.celldata?.length ?? 0;
    if (n > maxCells) return false;
  }
  return true;
}

/** Drop the grid's empty filler so a snapshot stored in the tab state stays small: 2D data to sparse cells. */
export function compactSheets(sheets: LSheet[]): LSheet[] {
  return sheets.map((s) => {
    if (!Array.isArray(s.data) || !s.data.length) return s;
    const celldata: NonNullable<LSheet['celldata']> = [];
    s.data.forEach((row, r) => { if (row) row.forEach((v, c) => { if (v) celldata.push({ r, c, v }); }); });
    const { data: _data, ...rest } = s;
    return { ...rest, celldata, row: s.data.length, column: s.data[0]?.length ?? 0 } as LSheet;
  });
}
