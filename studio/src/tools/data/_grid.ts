/**
 * The model behind CSV Studio: column types, typed filters, multi-column sort, find and replace,
 * edits with undo, and export. Everything here is plain data in, plain data out, so it can be tested
 * without a page. Edits change the table in place (a 100 MB file cannot be copied per keystroke) and
 * return the operation that reverses them.
 */
import Papa from 'papaparse';
import { cellType, matchCell, toNumber, typedValue, type ColumnType, type Operator, type Table } from './_csv';

// ---------- column types ----------

export interface ColumnInfo { type: ColumnType; /** Dates such as 31/12/2024 put the day first. */ dayFirst: boolean }

const DMY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/;
/** Milliseconds for a date cell, or NaN. Reads ISO dates, 12/31/2024 or 31/12/2024 (by `dayFirst`), and "3 Mar 2024". */
export function toTime(v: string, dayFirst = false): number {
  const s = (v ?? '').trim();
  if (!s) return NaN;
  const m = DMY.exec(s);
  if (m) {
    let d = Number(m[dayFirst ? 1 : 2]), mo = Number(m[dayFirst ? 2 : 1]);
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    let y = Number(m[3]);
    if (m[3].length <= 2) y += y < 70 ? 2000 : 1900;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return NaN;
    return Date.UTC(y, mo - 1, d);
  }
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) { const [y, mo, d] = s.split('-').map(Number); return Date.UTC(y, mo - 1, d); }
  if (!/\d{4}/.test(s) || !/^[\dA-Za-z]/.test(s) || /^[+-]?[\d.,]+$/.test(s)) return NaN;
  const t = Date.parse(/^\d{4}-\d{1,2}-\d{1,2}[T ]/.test(s) ? s.replace(' ', 'T') : `${s} UTC`);
  return isNaN(t) ? Date.parse(s) : t;
}

/** The type of each column, judged from a sample spread across the whole file. */
export function detectTypes(t: Table, sampleSize = 2000): ColumnInfo[] {
  const n = t.rows.length, step = Math.max(1, Math.floor(n / sampleSize));
  return t.columns.map((_, c) => {
    const counts: Record<string, number> = {};
    let filled = 0, dayFirst = false;
    for (let i = 0; i < n; i += step) {
      const v = t.rows[i][c] ?? '';
      if (v.trim() === '') continue;
      filled++;
      const ty = cellType(v);
      counts[ty] = (counts[ty] ?? 0) + 1;
      if (ty === 'date') { const m = DMY.exec(v.trim()); if (m && Number(m[1]) > 12) dayFirst = true; }
    }
    if (!filled) return { type: 'empty', dayFirst };
    const kinds = Object.keys(counts);
    let type: ColumnType;
    if (kinds.length === 1) type = kinds[0] as ColumnType;
    else if (kinds.every((k) => k === 'integer' || k === 'number')) type = 'number';
    else {
      // A few stray values (a "N/A" among numbers) should not hide what the column is.
      const numeric = (counts.integer ?? 0) + (counts.number ?? 0);
      if (numeric / filled >= 0.95) type = counts.number ? 'number' : 'integer';
      else if ((counts.date ?? 0) / filled >= 0.95) type = 'date';
      else if ((counts.boolean ?? 0) / filled >= 0.95) type = 'boolean';
      else type = (counts.text ?? 0) / filled >= 0.9 ? 'text' : 'mixed';
    }
    return { type, dayFirst };
  });
}
export const isNumeric = (i?: ColumnInfo) => i?.type === 'integer' || i?.type === 'number';

// ---------- filters ----------

export type FilterOp = Operator | 'between' | 'before' | 'after' | 'on' | 'is-true' | 'is-false' | 'in';
export interface ColumnFilter { col: number; op: FilterOp; value?: string; value2?: string; values?: string[]; caseSensitive?: boolean }

const L = (value: FilterOp, label: string) => ({ value, label });
const EMPTY_OPS = [L('in', 'is one of'), L('empty', 'is empty'), L('not-empty', 'is not empty')];
/** The filter choices that make sense for a column of each type. */
export function filterOps(type: ColumnType): { value: FilterOp; label: string }[] {
  if (type === 'integer' || type === 'number') return [L('equals', '='), L('not-equals', '≠'), L('gt', '>'), L('gte', '≥'), L('lt', '<'), L('lte', '≤'), L('between', 'between'), ...EMPTY_OPS];
  if (type === 'date') return [L('on', 'on'), L('before', 'before'), L('after', 'after'), L('between', 'between'), ...EMPTY_OPS];
  if (type === 'boolean') return [L('is-true', 'is true / yes'), L('is-false', 'is false / no'), ...EMPTY_OPS];
  return [L('contains', 'contains'), L('not-contains', 'does not contain'), L('equals', 'equals'), L('not-equals', 'does not equal'), L('starts', 'starts with'), L('ends', 'ends with'),
    L('regex', 'matches pattern'), ...EMPTY_OPS];
}
export const needsValue = (op: FilterOp) => !['empty', 'not-empty', 'is-true', 'is-false', 'in'].includes(op);
/** A filter is skipped until it has what it needs, so a half-typed filter does not empty the grid. */
export const filterReady = (f: ColumnFilter) => (f.op === 'in' ? !!f.values?.length : f.op === 'between' ? !!(f.value?.trim() || f.value2?.trim()) : !needsValue(f.op) || !!f.value?.trim());

const DAY = 86_400_000;
/** A test for one cell. Built once per filter so patterns and bounds are not parsed again for every row. */
export function filterTest(f: ColumnFilter, info?: ColumnInfo): (cell: string) => boolean {
  const v = f.value ?? '', v2 = f.value2 ?? '';
  switch (f.op) {
    case 'is-true': return (c) => /^(true|yes|y|1)$/i.test(c.trim());
    case 'is-false': return (c) => /^(false|no|n|0)$/i.test(c.trim());
    case 'in': { const set = new Set(f.values ?? []); return (c) => set.has(c); }
    case 'regex': {
      let re: RegExp;
      try { re = new RegExp(v, f.caseSensitive ? 'u' : 'iu'); } catch (e) { throw new Error(`The filter pattern is not valid: ${(e as Error).message}`); }
      return (c) => re.test(c);
    }
    case 'before': case 'after': case 'on': {
      const day = Math.floor(toTime(v, info?.dayFirst) / DAY);
      if (isNaN(day)) throw new Error(`"${v}" is not a date. Use a form such as 2024-03-31.`);
      return (c) => { const d = Math.floor(toTime(c, info?.dayFirst) / DAY); return !isNaN(d) && (f.op === 'on' ? d === day : f.op === 'before' ? d < day : d > day); };
    }
    case 'between': {
      const date = info?.type === 'date';
      const read = (s: string) => (date ? Math.floor(toTime(s, info?.dayFirst) / DAY) : toNumber(s));
      const lo = v.trim() ? read(v) : -Infinity, hi = v2.trim() ? read(v2) : Infinity;
      if (isNaN(lo) || isNaN(hi)) throw new Error(date ? 'Enter the dates in a form such as 2024-03-31.' : 'Enter numbers for the range.');
      return (c) => { const x = read(c); return !isNaN(x) && x >= lo && x <= hi; };
    }
    default: { const op = f.op as Operator; return (c) => matchCell(c, op, v, !!f.caseSensitive); }
  }
}

// ---------- sort and view ----------

export interface SortKey { col: number; desc: boolean }
export interface ViewOptions { query?: string; filters?: ColumnFilter[]; sort?: SortKey[]; infos?: ColumnInfo[] }

/**
 * The row numbers to show, in order: rows that pass the search and every filter, sorted by each key in turn.
 * Sort values are read once per row, not once per comparison, which keeps a million-row sort to about a second.
 */
export function computeView(t: Table, o: ViewOptions = {}): Int32Array {
  const rows = t.rows, n = rows.length;
  const words = (o.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const tests = (o.filters ?? []).filter(filterReady).filter((f) => f.col >= 0 && f.col < t.columns.length).map((f) => ({ col: f.col, test: filterTest(f, o.infos?.[f.col]) }));
  let out = new Int32Array(n), k = 0;
  for (let i = 0; i < n; i++) {
    const r = rows[i];
    let ok = true;
    for (const f of tests) if (!f.test(r[f.col] ?? '')) { ok = false; break; }
    if (ok && words.length) { const hay = r.join('\u0001').toLowerCase(); for (const w of words) if (!hay.includes(w)) { ok = false; break; } }
    if (ok) out[k++] = i;
  }
  out = out.subarray(0, k);
  const keys = (o.sort ?? []).filter((s) => s.col >= 0 && s.col < t.columns.length);
  if (!keys.length || k < 2) return out;
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  // Per key: 0 = number or date, 1 = other text, 2 = empty (always last), with the number read ahead of time.
  const prepared = keys.map(({ col, desc }) => {
    const info = o.infos?.[col];
    const kind = new Uint8Array(n), num = new Float64Array(n);
    for (let j = 0; j < k; j++) {
      const i = out[j], v = rows[i][col] ?? '';
      if (v.trim() === '') { kind[i] = 2; continue; }
      const x = info?.type === 'date' ? toTime(v, info.dayFirst) : toNumber(v);
      if (isNaN(x)) kind[i] = 1; else num[i] = x;
    }
    return { col, sign: desc ? -1 : 1, kind, num };
  });
  return out.sort((a, b) => {
    for (const p of prepared) {
      const ka = p.kind[a], kb = p.kind[b];
      if (ka === 2 || kb === 2) { if (ka !== kb) return ka === 2 ? 1 : -1; continue; }
      if (ka !== kb) return ka - kb; // numbers, then text, in both directions
      const c = ka === 0 ? p.num[a] - p.num[b] : collator.compare(rows[a][p.col], rows[b][p.col]);
      if (c) return c * p.sign;
    }
    return a - b;
  });
}

/** Next sort state when a column heading is clicked: ascending, descending, off. With `add`, other keys are kept. */
export function toggleSort(sort: SortKey[], col: number, add = false): SortKey[] {
  const at = sort.findIndex((s) => s.col === col), cur = sort[at];
  const next = !cur ? { col, desc: false } : cur.desc ? null : { col, desc: true };
  if (!add) return next ? [next] : [];
  if (at < 0) return next ? [...sort, next] : sort;
  return next ? sort.map((s, i) => (i === at ? next : s)) : sort.filter((_, i) => i !== at);
}

// ---------- edits with undo ----------

export type Op =
  | { kind: 'cells'; changes: [row: number, col: number, value: string][] }
  | { kind: 'insert-rows'; at: number; rows: string[][] }
  | { kind: 'delete-rows'; indices: number[] }
  | { kind: 'restore-rows'; entries: [index: number, row: string[]][] }
  | { kind: 'insert-col'; at: number; name: string; values?: string[] }
  | { kind: 'delete-col'; at: number }
  | { kind: 'move-col'; from: number; to: number }
  | { kind: 'rename-col'; at: number; name: string };

/** Apply an edit to the table in place and return the edit that undoes it. */
export function applyOp(t: Table, op: Op): Op {
  switch (op.kind) {
    case 'cells': {
      const back: [number, number, string][] = [];
      for (const [r, c, v] of op.changes) { const row = t.rows[r]; if (!row) continue; back.push([r, c, row[c] ?? '']); row[c] = v; }
      return { kind: 'cells', changes: back.reverse() };
    }
    case 'insert-rows': {
      const at = Math.max(0, Math.min(t.rows.length, op.at));
      t.rows.splice(at, 0, ...op.rows.map((r) => t.columns.map((_, i) => r[i] ?? '')));
      return { kind: 'delete-rows', indices: op.rows.map((_, i) => at + i) };
    }
    case 'delete-rows': {
      const gone = new Set(op.indices);
      const entries: [number, string[]][] = [];
      const keep: string[][] = [];
      t.rows.forEach((r, i) => { if (gone.has(i)) entries.push([i, r]); else keep.push(r); });
      t.rows = keep;
      return { kind: 'restore-rows', entries };
    }
    case 'restore-rows': {
      const entries = [...op.entries].sort((a, b) => a[0] - b[0]);
      const out: string[][] = [];
      let src = 0, e = 0;
      const total = t.rows.length + entries.length;
      for (let i = 0; i < total; i++) out.push(e < entries.length && (entries[e][0] === i || src >= t.rows.length) ? entries[e++][1] : t.rows[src++]);
      t.rows = out;
      return { kind: 'delete-rows', indices: entries.map((x) => x[0]) };
    }
    case 'insert-col': {
      const at = Math.max(0, Math.min(t.columns.length, op.at));
      t.columns.splice(at, 0, op.name);
      const vals = op.values;
      for (let i = 0; i < t.rows.length; i++) t.rows[i].splice(at, 0, vals ? vals[i] ?? '' : '');
      return { kind: 'delete-col', at };
    }
    case 'delete-col': {
      const [name] = t.columns.splice(op.at, 1);
      const values = new Array<string>(t.rows.length);
      for (let i = 0; i < t.rows.length; i++) values[i] = t.rows[i].splice(op.at, 1)[0] ?? '';
      return { kind: 'insert-col', at: op.at, name, values };
    }
    case 'move-col': {
      const move = (a: string[]) => { const [x] = a.splice(op.from, 1); a.splice(op.to, 0, x); };
      move(t.columns);
      for (const r of t.rows) move(r);
      return { kind: 'move-col', from: op.to, to: op.from };
    }
    case 'rename-col': {
      const old = t.columns[op.at];
      t.columns[op.at] = op.name;
      return { kind: 'rename-col', at: op.at, name: old };
    }
  }
}
/** True for edits that add, remove or move rows or columns (the view has to be worked out again). */
export const isStructural = (op: Op) => op.kind !== 'cells' && op.kind !== 'rename-col';

/** Where each column lands after an edit: its new position, or -1 when it was removed. Keeps filters and sort keys on the right columns. */
export function columnMap(op: Op): (col: number) => number {
  if (op.kind === 'insert-col') return (i) => (i >= op.at ? i + 1 : i);
  if (op.kind === 'delete-col') return (i) => (i === op.at ? -1 : i > op.at ? i - 1 : i);
  if (op.kind === 'move-col') {
    const { from, to } = op;
    return (i) => (i === from ? to : from < to && i > from && i <= to ? i - 1 : from > to && i >= to && i < from ? i + 1 : i);
  }
  return (i) => i;
}

/** A column name that is not in use yet: "Column 4", or "name 2" for a copy. */
export function freshName(columns: string[], base?: string): string {
  const used = new Set(columns.map((c) => c.toLowerCase()));
  for (let i = base ? 2 : columns.length + 1; ; i++) { const name = base ? `${base} ${i}` : `Column ${i}`; if (!used.has(name.toLowerCase())) return name; }
}

// ---------- find and replace ----------

export interface FindOptions { query: string; regex?: boolean; caseSensitive?: boolean; wholeCell?: boolean; /** Limit to these columns; all when empty. */ cols?: number[] }

/** A pattern for the search, or null when there is nothing to look for. Throws a readable error for a bad expression. */
export function findPattern(o: FindOptions): RegExp | null {
  if (!o.query) return null;
  const body = o.regex ? o.query : o.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try { return new RegExp(o.wholeCell ? `^(?:${body})$` : body, `g${o.caseSensitive ? '' : 'i'}u`); }
  catch (e) { throw new Error(`The search pattern is not valid: ${(e as Error).message}`); }
}
const hit = (re: RegExp, s: string) => { re.lastIndex = 0; return re.test(s); };

/** Number of cells in the shown rows that match. */
export function countMatches(t: Table, order: ArrayLike<number>, o: FindOptions): number {
  const re = findPattern(o);
  if (!re) return 0;
  const cols = o.cols?.length ? o.cols : t.columns.map((_, i) => i);
  let n = 0;
  for (let k = 0; k < order.length; k++) { const r = t.rows[order[k]]; for (const c of cols) if (hit(re, r[c] ?? '')) n++; }
  return n;
}

/** The next matching cell after (or before) a position in the shown rows, wrapping round. `pos` indexes `order`. */
export function findNext(t: Table, order: ArrayLike<number>, o: FindOptions, from: { pos: number; col: number } | null, back = false): { pos: number; col: number } | null {
  const re = findPattern(o);
  const n = order.length;
  if (!re || !n) return null;
  const cols = o.cols?.length ? [...o.cols].sort((a, b) => a - b) : t.columns.map((_, i) => i);
  const width = cols.length, total = n * width;
  let start = 0;
  if (from) {
    const ci = cols.findIndex((c) => c >= from.col);
    const flat = from.pos * width + (ci < 0 ? width : ci);
    start = back ? flat - 1 : cols[ci] === from.col ? flat + 1 : flat;
  } else if (back) start = total - 1;
  for (let step = 0; step < total; step++) {
    const f = (((back ? start - step : start + step) % total) + total) % total;
    const pos = Math.floor(f / width), col = cols[f % width];
    if (hit(re, t.rows[order[pos]][col] ?? '')) return { pos, col };
  }
  return null;
}

/** The cell edits that replace every match in the shown rows. With a pattern, $1 and $& work in the replacement. */
export function replaceChanges(t: Table, order: ArrayLike<number>, o: FindOptions, replacement: string): [number, number, string][] {
  const re = findPattern(o);
  if (!re) return [];
  const cols = o.cols?.length ? o.cols : t.columns.map((_, i) => i);
  const changes: [number, number, string][] = [];
  for (let k = 0; k < order.length; k++) {
    const i = order[k], r = t.rows[i];
    for (const c of cols) {
      const v = r[c] ?? '';
      if (!hit(re, v)) continue;
      re.lastIndex = 0;
      const next = o.regex ? v.replace(re, replacement) : v.replace(re, () => replacement);
      if (next !== v) changes.push([i, c, next]);
    }
  }
  return changes;
}

// ---------- export ----------

export type ExportFormat = 'csv' | 'tsv' | 'json' | 'sql' | 'xlsx';
export interface ExportOptions { infos?: ColumnInfo[]; tableName?: string; dialect?: 'standard' | 'mysql' | 'sqlserver'; onProgress?: (share: number) => void; signal?: AbortSignal }
export const EXPORTS: Record<ExportFormat, { label: string; ext: string; mime: string }> = {
  csv: { label: 'CSV', ext: 'csv', mime: 'text/csv' },
  tsv: { label: 'TSV (tab separated)', ext: 'tsv', mime: 'text/tab-separated-values' },
  json: { label: 'JSON', ext: 'json', mime: 'application/json' },
  sql: { label: 'SQL (CREATE TABLE and INSERT)', ext: 'sql', mime: 'application/sql' },
  xlsx: { label: 'Excel workbook', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
};
export const XLSX_MAX_ROWS = 1_048_575;

const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
export function sqlIdent(name: string, dialect: ExportOptions['dialect'] = 'standard'): string {
  const n = name.trim() || 'column';
  if (dialect === 'mysql') return `\`${n.replace(/`/g, '``')}\``;
  if (dialect === 'sqlserver') return `[${n.replace(/]/g, ']]')}]`;
  return `"${n.replace(/"/g, '""')}"`;
}
export function sqlColumnType(info: ColumnInfo | undefined, dialect: ExportOptions['dialect'] = 'standard'): string {
  switch (info?.type) {
    case 'integer': return 'BIGINT';
    case 'number': return dialect === 'standard' ? 'DOUBLE PRECISION' : dialect === 'mysql' ? 'DOUBLE' : 'FLOAT';
    case 'boolean': return dialect === 'sqlserver' ? 'BIT' : 'BOOLEAN';
    default: return dialect === 'sqlserver' ? 'NVARCHAR(MAX)' : 'TEXT'; // dates stay text unless every value is ISO; see sqlValue
  }
}
/** One SQL literal. Empty cells become NULL; numbers and booleans are written bare only in columns of that type. */
export function sqlValue(v: string, info: ColumnInfo | undefined, dialect: ExportOptions['dialect'] = 'standard'): string {
  const s = v.trim();
  if (s === '') return 'NULL';
  if (isNumeric(info) && PLAIN_NUMBER.test(s)) return s.replace(/^\+/, '');
  if (isNumeric(info)) { const n = toNumber(s); return isNaN(n) ? 'NULL' : String(n); }
  if (info?.type === 'boolean') { const yes = /^(true|yes)$/i.test(s); return dialect === 'sqlserver' ? (yes ? '1' : '0') : yes ? 'TRUE' : 'FALSE'; }
  return `${dialect === 'sqlserver' ? 'N' : ''}'${v.replace(/'/g, "''")}'`;
}
export function sqlHeader(t: Table, o: ExportOptions = {}): string {
  const name = sqlIdent(o.tableName || 'data', o.dialect);
  return `CREATE TABLE ${name} (\n${t.columns.map((c, i) => `  ${sqlIdent(c, o.dialect)} ${sqlColumnType(o.infos?.[i], o.dialect)}`).join(',\n')}\n);\n\n`;
}
function sqlInsert(t: Table, rows: string[][], o: ExportOptions): string {
  if (!rows.length) return '';
  const head = `INSERT INTO ${sqlIdent(o.tableName || 'data', o.dialect)} (${t.columns.map((c) => sqlIdent(c, o.dialect)).join(', ')}) VALUES\n`;
  return `${head}${rows.map((r) => `  (${t.columns.map((_, i) => sqlValue(r[i] ?? '', o.infos?.[i], o.dialect)).join(', ')})`).join(',\n')};\n`;
}

const pause = () => new Promise<void>((r) => setTimeout(r, 0));
const BATCH = 20_000;
/**
 * The shown rows as a file. Text formats are written in batches with a pause between them, so the page
 * keeps responding and memory holds the output once, not twice.
 */
export async function exportTable(format: ExportFormat, t: Table, order: ArrayLike<number>, o: ExportOptions = {}): Promise<Blob> {
  const n = order.length;
  const check = () => { if (o.signal?.aborted) { const e = new Error('Cancelled'); e.name = 'AbortError'; throw e; } };
  if (format === 'xlsx') {
    if (n > XLSX_MAX_ROWS) throw new Error(`An Excel sheet holds at most ${XLSX_MAX_ROWS.toLocaleString()} rows; this view has ${n.toLocaleString()}. Filter the rows first, or export CSV.`);
    const XLSX = await import('xlsx');
    const aoa: unknown[][] = new Array(n + 1);
    aoa[0] = t.columns;
    for (let k = 0; k < n; k++) {
      const r = t.rows[order[k]];
      aoa[k + 1] = r.map((v, i) => {
        const info = o.infos?.[i];
        if (isNumeric(info)) { const x = toNumber(v); return isNaN(x) || v.replace(/\D/g, '').length > 15 ? v : /%\s*$/.test(v) ? v : x; }
        if (info?.type === 'boolean' && /^(true|false)$/i.test(v.trim())) return v.trim().toLowerCase() === 'true';
        return v;
      });
      if (k % BATCH === BATCH - 1) { o.onProgress?.((k / n) * 0.5); await pause(); check(); }
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = t.columns.map((c, i) => { let w = c.length; for (let k = 0; k < Math.min(n, 200); k++) w = Math.max(w, (t.rows[order[k]][i] ?? '').length); return { wch: Math.min(60, w + 2) }; });
    if (n) ws['!autofilter'] = { ref: ws['!ref'] as string };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, (o.tableName || 'Data').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Data');
    o.onProgress?.(0.6); await pause(); check();
    return new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true })], { type: EXPORTS.xlsx.mime });
  }
  const parts: string[] = [];
  const delimiter = format === 'tsv' ? '\t' : ',';
  if (format === 'csv' || format === 'tsv') parts.push(Papa.unparse([t.columns], { delimiter, newline: '\n' }));
  else if (format === 'json') parts.push('[');
  else parts.push(sqlHeader(t, o));
  for (let k = 0; k < n; k += BATCH) {
    const rows: string[][] = [];
    for (let j = k; j < Math.min(n, k + BATCH); j++) rows.push(t.rows[order[j]]);
    if (format === 'csv' || format === 'tsv') parts.push(`\n${Papa.unparse(rows, { delimiter, newline: '\n' })}`);
    else if (format === 'json') parts.push(`${k ? ',' : ''}\n${rows.map((r) => `  ${JSON.stringify(Object.fromEntries(t.columns.map((c, i) => [c, typedValue(r[i] ?? '')])))}`).join(',\n')}`);
    else for (let j = 0; j < rows.length; j += 500) parts.push(sqlInsert(t, rows.slice(j, j + 500), o));
    o.onProgress?.(Math.min(1, (k + BATCH) / n));
    if (k + BATCH < n) { await pause(); check(); }
  }
  if (format === 'json') parts.push(n ? '\n]\n' : ']\n');
  else if (format !== 'sql') parts.push('\n');
  return new Blob(parts, { type: `${EXPORTS[format].mime};charset=utf-8` });
}



/** The whole table as delimited text in file order, written in batches so a very large table does not block the page. */
export async function serializeTable(t: Table, delimiter = ',', header = true): Promise<Blob> {
  const parts: string[] = [];
  if (header) parts.push(`${Papa.unparse([t.columns], { delimiter, newline: '\n' })}\n`);
  for (let k = 0; k < t.rows.length; k += BATCH) {
    parts.push(`${Papa.unparse(t.rows.slice(k, k + BATCH), { delimiter, newline: '\n' })}\n`);
    if (k + BATCH < t.rows.length) await pause();
  }
  return new Blob(parts, { type: `${delimiter === '\t' ? 'text/tab-separated-values' : 'text/csv'};charset=utf-8` });
}
