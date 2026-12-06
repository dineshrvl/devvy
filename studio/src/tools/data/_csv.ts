/** CSV helpers shared by the CSV modes, CSV Studio and the chart view. Parsing and writing use Papa Parse. */
import Papa from 'papaparse';

export interface Table { columns: string[]; rows: string[][] }
export interface Parsed extends Table { delimiter: string; errors: { row: number; message: string }[]; ragged: { row: number; fields: number }[];
  /** Fields a row should have: the header's own width, or the widest row when there is no header. `columns` can be wider than this when a row overflows the header. */
  expected?: number }

export const DELIMITERS: Record<string, string> = { comma: ',', semicolon: ';', tab: '\t', pipe: '|', colon: ':', space: ' ' };
export const DELIMITER_CHOICES = [
  { value: 'comma', label: 'Comma ,' }, { value: 'semicolon', label: 'Semicolon ;' }, { value: 'tab', label: 'Tab' }, { value: 'pipe', label: 'Pipe |' },
];
export const delimiterName = (d: string) => ({ ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe', ':': 'colon', ' ': 'space' } as Record<string, string>)[d] ?? JSON.stringify(d);

export interface ParseOptions { delimiter?: string; header?: boolean; keepEmptyRows?: boolean }

/** Turn raw parsed rows into a header and padded rows; uneven rows are reported in `ragged`. */
export function buildParsed(data: string[][], delimiter: string, errors: Parsed['errors'], o: ParseOptions = {}): Parsed {
  if (!data.length) return { columns: [], rows: [], delimiter: delimiter || ',', errors, ragged: [] };
  let width = 0;
  for (const r of data) if (r.length > width) width = r.length;
  const header = o.header !== false;
  const first = header ? data[0] : Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
  const columns = Array.from({ length: width }, (_, i) => (first[i] ?? '').trim() || `Column ${i + 1}`);
  const body = header ? data.slice(1) : data;
  const expected = header ? data[0].length : width;
  const ragged: Parsed['ragged'] = [];
  for (let i = 0; i < body.length; i++) {
    const r = body[i];
    if (r.length !== expected && !(r.length === 1 && r[0] === '')) ragged.push({ row: i + (header ? 2 : 1), fields: r.length });
    if (r.length !== width) body[i] = [...r, ...Array(width - r.length).fill('')];
  }
  return { columns, rows: body, delimiter: delimiter || ',', errors, ragged, expected };
}

/** Parse CSV text into a header and rows of strings. Rows are padded to the header width; uneven rows are reported in `ragged`. */
export function parseCsv(text: string, o: ParseOptions = {}): Parsed {
  const delimiter = o.delimiter && o.delimiter !== 'auto' ? DELIMITERS[o.delimiter] ?? o.delimiter : '';
  const res = Papa.parse<string[]>(text.replace(/^\uFEFF/, '').replace(/\r?\n$/, ''), { delimiter, skipEmptyLines: o.keepEmptyRows ? false : 'greedy', header: false });
  const errors = res.errors.filter((e) => e.code !== 'UndetectableDelimiter').map((e) => ({ row: (e.row ?? 0) + 1, message: e.message }));
  return buildParsed(res.data as string[][], res.meta.delimiter || ',', errors, o);
}

export function toCsv(t: Table, o: { delimiter?: string; quotes?: boolean; header?: boolean } = {}): string {
  const delimiter = o.delimiter ? DELIMITERS[o.delimiter] ?? o.delimiter : ',';
  return Papa.unparse({ fields: t.columns, data: t.rows }, { delimiter, quotes: !!o.quotes, header: o.header !== false, newline: '\n' });
}

/** Find a column by name (case-insensitive), or by its number starting at 1. */
export function columnIndex(t: Table, ref: string | number): number {
  const s = String(ref ?? '').trim();
  if (!s) throw new Error(`Enter a column name. This file has: ${t.columns.join(', ')}`);
  let i = t.columns.indexOf(s);
  if (i < 0) i = t.columns.findIndex((c) => c.toLowerCase() === s.toLowerCase());
  if (i < 0 && /^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= t.columns.length) i = Number(s) - 1;
  if (i < 0) throw new Error(`There is no column called "${s}". This file has: ${t.columns.join(', ')}`);
  return i;
}
export const columnList = (t: Table, refs: string): number[] => refs.split(',').map((s) => s.trim()).filter(Boolean).map((r) => columnIndex(t, r));

const MISSING_DEFAULT = ['', 'na', 'n/a', 'null', 'none', 'nan', '-', '--', '?', 'undefined', '#n/a'];
export const missingSet = (tokens?: string) => new Set(tokens === undefined ? MISSING_DEFAULT : ['', ...tokens.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)]);
export const isMissing = (v: string, set: Set<string> = missingSet()) => set.has((v ?? '').trim().toLowerCase());

/** A number from a cell, or NaN. Accepts thousands separators, currency signs, percent signs and brackets for negatives. */
export function toNumber(v: string): number {
  let s = (v ?? '').trim();
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/^[$€£¥₹]\s*/, '').replace(/\s*%$/, '');
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return NaN;
  const n = Number(s);
  return neg ? -n : n;
}

const DATE_RE = /^\d{4}-\d{1,2}-\d{1,2}([T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$|^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$|^[A-Za-z]{3,9} \d{1,2},? \d{4}$|^\d{1,2} [A-Za-z]{3,9} \d{4}$/;
export type ColumnType = 'empty' | 'integer' | 'number' | 'boolean' | 'date' | 'text' | 'mixed';

export function cellType(v: string): Exclude<ColumnType, 'empty' | 'mixed'> {
  const s = v.trim();
  if (/^(true|false|yes|no)$/i.test(s)) return 'boolean';
  const n = toNumber(s);
  if (!isNaN(n)) return /^[+-]?\d+$/.test(s.replace(/,/g, '')) ? 'integer' : 'number';
  if (DATE_RE.test(s)) return 'date';
  return 'text';
}

export interface ColumnStats {
  name: string; type: ColumnType; count: number; missing: number; unique: number;
  min: string; max: string; mean: number | null; median: number | null; sum: number | null; stdev: number | null;
  shortest: number; longest: number; top: [string, number][];
}

export function median(sorted: number[]): number {
  const n = sorted.length;
  return n ? (n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) : NaN;
}

export function columnStats(t: Table, col: number, missing: Set<string> = missingSet(), topN = 8): ColumnStats {
  const types = new Map<string, number>();
  const freq = new Map<string, number>();
  const nums: number[] = [];
  let miss = 0, shortest = Infinity, longest = 0, lo = '', hi = '', seen = false;
  for (const r of t.rows) {
    const v = r[col] ?? '';
    if (isMissing(v, missing)) { miss++; continue; }
    const ty = cellType(v);
    types.set(ty, (types.get(ty) ?? 0) + 1);
    freq.set(v, (freq.get(v) ?? 0) + 1);
    if (ty === 'integer' || ty === 'number') nums.push(toNumber(v));
    shortest = Math.min(shortest, v.length); longest = Math.max(longest, v.length);
    if (!seen || v < lo) lo = v;
    if (!seen || v > hi) hi = v;
    seen = true;
  }
  const count = t.rows.length - miss;
  let type: ColumnType = 'empty';
  if (count) {
    const kinds = [...types.keys()];
    if (kinds.length === 1) type = kinds[0] as ColumnType;
    else if (kinds.every((k) => k === 'integer' || k === 'number')) type = 'number';
    else type = (types.get('text') ?? 0) / count >= 0.9 ? 'text' : 'mixed';
  }
  const numeric = (type === 'integer' || type === 'number') && nums.length > 0;
  nums.sort((a, b) => a - b);
  const sum = nums.reduce((a, b) => a + b, 0);
  const mean = numeric ? sum / nums.length : null;
  const stdev = numeric && nums.length > 1 ? Math.sqrt(nums.reduce((a, b) => a + (b - mean!) ** 2, 0) / (nums.length - 1)) : null;
  return {
    name: t.columns[col], type, count, missing: miss, unique: freq.size,
    min: numeric ? String(nums[0]) : lo, max: numeric ? String(nums[nums.length - 1]) : hi,
    mean, median: numeric ? median(nums) : null, sum: numeric ? sum : null, stdev,
    shortest: count ? shortest : 0, longest,
    top: [...freq.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, topN),
  };
}

/** Compare two cells: numbers by value when both are numbers, otherwise as text. Empty cells sort last. */
export function compareCells(a: string, b: string): number {
  const ea = a.trim() === '', eb = b.trim() === '';
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  const x = toNumber(a), y = toNumber(b);
  if (!isNaN(x) && !isNaN(y)) return x - y;
  if (!isNaN(x)) return -1;
  if (!isNaN(y)) return 1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}
/**
 * Sort rows by one column. Empty cells stay last in both directions. In a column where more than half of the
 * filled cells are numbers, the numbers come first in the chosen direction and other text follows them in both
 * directions, so a stray "N/A" never ranks above the largest number.
 */
export function sortRows(rows: string[][], col: number, descending = false): string[][] {
  const cells = rows.map((r) => r[col] ?? '');
  const empty = cells.map((c) => c.trim() === '');
  const numeric = cells.map((c, i) => !empty[i] && !isNaN(toNumber(c)));
  const filled = empty.filter((e) => !e).length;
  const mostlyNumeric = numeric.filter(Boolean).length * 2 > filled;
  const idx = rows.map((_, i) => i);
  idx.sort((i, j) => {
    if (empty[i] || empty[j]) return empty[i] === empty[j] ? i - j : empty[i] ? 1 : -1;
    if (mostlyNumeric && numeric[i] !== numeric[j]) return numeric[i] ? -1 : 1;
    const c = compareCells(cells[i], cells[j]);
    return (descending ? -c : c) || i - j;
  });
  return idx.map((i) => rows[i]);
}

export type Operator = 'contains' | 'not-contains' | 'equals' | 'not-equals' | 'starts' | 'ends' | 'gt' | 'gte' | 'lt' | 'lte' | 'empty' | 'not-empty' | 'regex';
export function matchCell(cell: string, op: Operator, value: string, caseSensitive = false): boolean {
  const c = caseSensitive ? cell : cell.toLowerCase(), v = caseSensitive ? value : value.toLowerCase();
  switch (op) {
    case 'contains': return c.includes(v);
    case 'not-contains': return !c.includes(v);
    case 'equals': { const x = toNumber(cell), y = toNumber(value); return !isNaN(x) && !isNaN(y) ? x === y : c.trim() === v.trim(); }
    case 'not-equals': return !matchCell(cell, 'equals', value, caseSensitive);
    case 'starts': return c.startsWith(v);
    case 'ends': return c.endsWith(v);
    case 'empty': return cell.trim() === '';
    case 'not-empty': return cell.trim() !== '';
    case 'regex': try { return new RegExp(value, caseSensitive ? 'u' : 'iu').test(cell); } catch (e) { throw new Error(`The filter pattern is not valid: ${(e as Error).message}`); }
    default: {
      const x = toNumber(cell), y = toNumber(value);
      // Against a number, only numeric cells can be greater or smaller; text is compared with text.
      const cmp = !isNaN(x) && !isNaN(y) ? x - y : cell.trim() === '' || !isNaN(y) ? NaN : compareCells(cell, value);
      if (isNaN(cmp)) return false;
      return op === 'gt' ? cmp > 0 : op === 'gte' ? cmp >= 0 : op === 'lt' ? cmp < 0 : cmp <= 0;
    }
  }
}

/** Rows where any cell contains every word of the query. */
export function searchRows(rows: string[][], query: string): string[][] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => { const hay = r.join('\u0001').toLowerCase(); return words.every((w) => hay.includes(w)); });
}

/** Convert a cell to a JSON value when its meaning is clear. */
export function typedValue(v: string): string | number | boolean | null {
  const s = v.trim();
  if (s === '') return null;
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s) && !/^[+-]?0\d/.test(s) && s.replace(/\D/g, '').length <= 15) return Number(s);
  return v;
}
export function tableToJson(t: Table, o: { shape?: 'objects' | 'arrays' | 'columns'; typed?: boolean; indent?: number } = {}): string {
  const val = (v: string) => (o.typed === false ? v : typedValue(v));
  let out: unknown;
  if (o.shape === 'arrays') out = [t.columns, ...t.rows.map((r) => r.map(val))];
  else if (o.shape === 'columns') out = Object.fromEntries(t.columns.map((c, i) => [c, t.rows.map((r) => val(r[i] ?? ''))]));
  else out = t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, val(r[i] ?? '')])));
  return JSON.stringify(out, null, o.indent ?? 2);
}

function flatten(v: unknown, prefix: string, out: Record<string, string>) {
  if (v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length) {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) flatten(x, prefix ? `${prefix}.${k}` : k, out);
  } else if (Array.isArray(v) && v.some((x) => x !== null && typeof x === 'object')) out[prefix] = JSON.stringify(v);
  else if (Array.isArray(v)) out[prefix] = v.join('; ');
  else out[prefix] = v === null || v === undefined ? '' : typeof v === 'object' ? '' : String(v);
}
/** JSON to a table. Accepts an array of objects, an array of arrays, one object, or an object that holds one array. */
export function jsonToTable(json: unknown, o: { flatten?: boolean } = {}): Table {
  let data = json;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const arrays = Object.values(data as object).filter((v) => Array.isArray(v) && v.length && typeof v[0] === 'object');
    data = arrays.length === 1 ? arrays[0] : [data];
  }
  if (!Array.isArray(data)) throw new Error('The JSON must be a list of objects, for example [{"name": "Ada"}, {"name": "Linus"}].');
  if (!data.length) return { columns: [], rows: [] };
  if (data.every((r) => Array.isArray(r))) {
    const [head, ...rest] = data as unknown[][];
    return { columns: head.map(String), rows: rest.map((r) => head.map((_, i) => (r[i] === null || r[i] === undefined ? '' : typeof r[i] === 'object' ? JSON.stringify(r[i]) : String(r[i])))) };
  }
  const columns: string[] = [];
  const seen = new Set<string>();
  const flat = data.map((item) => {
    const rec: Record<string, string> = {};
    if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
      if (o.flatten === false) for (const [k, v] of Object.entries(item)) rec[k] = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      else flatten(item, '', rec);
    } else rec.value = item === null || item === undefined ? '' : String(item);
    for (const k of Object.keys(rec)) if (!seen.has(k)) { seen.add(k); columns.push(k); }
    return rec;
  });
  return { columns, rows: flat.map((rec) => columns.map((c) => rec[c] ?? '')) };
}

export const CSV_SAMPLE = `id,name,department,salary,start_date,email
1,Ada Lovelace,Engineering,125000,2019-03-14,ada@example.com
2,Grace Hopper,Engineering,131500,2017-11-02,grace@example.com
3,Alan Turing,Research,118000,2020-06-23,
4,Katherine Johnson,Research,122750,2018-01-15,katherine@example.com
5,Linus Torvalds,Engineering,N/A,2021-09-01,linus@example.com
6,Margaret Hamilton,Operations,99000,2016-05-30,margaret@example.com
2,Grace Hopper,Engineering,131500,2017-11-02,grace@example.com
7,Tim Berners-Lee,Operations,104200,2022-02-11,tim@example.com
`;
