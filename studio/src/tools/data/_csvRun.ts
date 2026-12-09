// Run functions of csv.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { fmt, text } from '~/tools/_shared/files';
import { columnIndex, columnList, columnStats, delimiterName, isMissing, jsonToTable, matchCell, missingSet, parseCsv, sortRows, toCsv, type Parsed, type Table } from './_csv';
import { joinTables, readTableFile, type JoinKind } from './_join';
import { source, parse, read } from './csv';
/** Results too large for the on-screen editor are offered as a file instead. */
const BIG_OUTPUT = 1_500_000;
export const codeOut = (value: string, filename: string, language?: string): Output =>
  (value.length > BIG_OUTPUT ? { kind: 'files', files: [{ blob: new Blob([value], { type: 'text/plain;charset=utf-8' }), filename }] } : { kind: 'code', language, value, filename });
const csvOut = (t: Table, delimiter = 'comma', extra: { quotes?: boolean; header?: boolean; filename?: string } = {}): Output =>
  codeOut(toCsv(t, { delimiter, ...extra }), extra.filename ?? (delimiter === 'tab' ? 'data.tsv' : 'data.csv'), delimiter === 'comma' ? 'csv' : 'plaintext');
const outDelim = (ctx: { opt: Record<string, any> }, t: Parsed) => (ctx.opt.delimiter && ctx.opt.delimiter !== 'auto' ? ctx.opt.delimiter : delimiterName(t.delimiter));

/** Fixed-width text view of a table, for reading in a monospaced font. */
export function alignedText(t: Table): string {
  const all = [t.columns, ...t.rows];
  const width = t.columns.map((_, i) => Math.max(...all.map((r) => Array.from(r[i] ?? '').length)));
  const line = (r: string[]) => r.map((c, i) => (c ?? '').replace(/\n/g, ' ') + ' '.repeat(width[i] - Array.from(c ?? '').length)).join(' | ').trimEnd();
  return [line(t.columns), width.map((w) => '-'.repeat(w)).join('-+-'), ...t.rows.map(line)].join('\n');
}

export interface Problem { row: number | string; problem: string }
export function validateCsv(textIn: string, o: { delimiter?: string; header?: boolean } = {}): { parsed: Parsed; problems: Problem[] } {
  const raw = parseCsv(textIn, { ...o, header: false, keepEmptyRows: true });
  return checkCsv(parseCsv(textIn, { ...o, keepEmptyRows: true }), raw.rows[0], emptyLineNumbers(textIn), o);
}
/** Line numbers of empty lines after the first, ignoring line breaks at the very end. Scans in place, so a very large text is not split into an array. */
export function emptyLineNumbers(s: string, limit = 10_000): number[] {
  const out: number[] = [];
  let end = s.length;
  while (end > 0 && (s.charCodeAt(end - 1) === 10 || s.charCodeAt(end - 1) === 13)) end--;
  let line = 1, start = 0;
  for (let i = 0; i <= end && out.length < limit; i++) {
    const ch = i < end ? s.charCodeAt(i) : 10;
    if (ch !== 10 && ch !== 13) continue;
    if (line > 1 && s.slice(start, i).trim() === '') out.push(line);
    if (ch === 13 && i + 1 < end && s.charCodeAt(i + 1) === 10) i++;
    line++; start = i + 1;
  }
  return out;
}
/** The checks behind the validator, on input that has already been parsed. `emptyLines` are line numbers; `head` is the raw first row. */
export function checkCsv(parsed: Parsed, head: string[] | undefined, emptyLines: number[], o: { header?: boolean } = {}): { parsed: Parsed; problems: Problem[] } {
  const problems: Problem[] = parsed.errors.map((e) => ({ row: e.row, problem: e.message }));
  if (o.header !== false && head) {
    head.forEach((h, i) => { if (!h.trim()) problems.push({ row: 1, problem: `Column ${i + 1} has no name` }); });
    const seen = new Map<string, number>();
    head.forEach((h, i) => { const k = h.trim().toLowerCase(); if (!k) return; if (seen.has(k)) problems.push({ row: 1, problem: `Column name "${h.trim()}" is used twice (columns ${seen.get(k)! + 1} and ${i + 1})` }); else seen.set(k, i); });
  }
  for (const row of emptyLines) problems.push({ row, problem: 'Empty line' });
  // The header's own width, not `columns.length`: a row wider than the header widens `columns` to its own size.
  const expectedFields = parsed.expected ?? parsed.columns.length;
  for (const r of parsed.ragged) problems.push({ row: r.row, problem: `Has ${r.fields} ${r.fields === 1 ? 'field' : 'fields'}, expected ${o.header === false ? 'the same as the widest row' : expectedFields}` });
  parsed.rows.forEach((r, i) => r.forEach((c, j) => { if (c !== c.trim() && c.trim()) problems.push({ row: i + (o.header === false ? 1 : 2), problem: `"${parsed.columns[j]}" has spaces around the value` }); }));
  problems.sort((a, b) => Number(a.row) - Number(b.row));
  return { parsed, problems };
}

export interface CleanCsvOptions { trim?: boolean; collapse?: boolean; emptyRows?: boolean; emptyColumns?: boolean; duplicates?: boolean; headers?: 'keep' | 'snake' | 'lower' | 'title' }
export function cleanCsv(t: Table, o: CleanCsvOptions): { table: Table; removed: Record<string, number> } {
  let { columns, rows } = t;
  const removed: Record<string, number> = {};
  const fix = (c: string) => { let v = c; if (o.collapse) v = v.replace(/\s+/g, ' '); if (o.trim) v = v.trim(); return v; };
  rows = rows.map((r) => r.map(fix));
  columns = columns.map((c) => c.replace(/\s+/g, ' ').trim());
  if (o.headers === 'snake') columns = columns.map((c) => c.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || 'column');
  else if (o.headers === 'lower') columns = columns.map((c) => c.toLowerCase());
  else if (o.headers === 'title') columns = columns.map((c) => c.replace(/[_-]+/g, ' ').replace(/\b\p{L}/gu, (m) => m.toUpperCase()));
  if (o.emptyRows) { const n = rows.length; rows = rows.filter((r) => r.some((c) => c.trim() !== '')); removed['Empty rows'] = n - rows.length; }
  if (o.emptyColumns) {
    const keep = columns.map((_, i) => rows.some((r) => (r[i] ?? '').trim() !== ''));
    removed['Empty columns'] = keep.filter((k) => !k).length;
    columns = columns.filter((_, i) => keep[i]); rows = rows.map((r) => r.filter((_, i) => keep[i]));
  }
  if (o.duplicates) { const n = rows.length; rows = findDuplicates({ columns, rows }, []).unique; removed['Duplicate rows'] = n - rows.length; }
  return { table: { columns, rows }, removed };
}

export function findDuplicates(t: Table, cols: number[], ignoreCase = false): { unique: string[][]; duplicates: string[][]; groups: number } {
  const key = (r: string[]) => { const k = (cols.length ? cols.map((i) => r[i] ?? '') : r).map((c) => c.trim()).join('\u0001'); return ignoreCase ? k.toLowerCase() : k; };
  const seen = new Map<string, number>();
  const unique: string[][] = [], duplicates: string[][] = [];
  for (const r of t.rows) { const k = key(r); const n = seen.get(k) ?? 0; seen.set(k, n + 1); (n ? duplicates : unique).push(r); }
  return { unique, duplicates, groups: [...seen.values()].filter((n) => n > 1).length };
}

export function mergeColumns(t: Table, cols: number[], sep: string, name: string, keep = false): Table {
  if (cols.length < 2) throw new Error('Name at least two columns to merge, separated by commas.');
  const at = Math.min(...cols);
  const drop = new Set(keep ? [] : cols);
  const build = (r: string[], merged: string) => { const out: string[] = []; r.forEach((c, i) => { if (i === at) out.push(merged); if (!drop.has(i)) out.push(c); }); return out; };
  return { columns: build(t.columns, name || cols.map((i) => t.columns[i]).join('_')), rows: t.rows.map((r) => build(r, cols.map((i) => r[i] ?? '').filter((v) => v !== '').join(sep))) };
}

export function splitColumn(t: Table, col: number, sep: string | RegExp, o: { names?: string[]; max?: number; keep?: boolean; trim?: boolean } = {}): Table {
  const parts = t.rows.map((r) => {
    let p = (r[col] ?? '') === '' ? [''] : (r[col] ?? '').split(sep as any);
    if (o.max && o.max > 0 && p.length > o.max) {
      // Keep the remainder in the last part instead of dropping it.
      const head = p.slice(0, o.max - 1);
      const rest = typeof sep === 'string' ? p.slice(o.max - 1).join(sep) : (r[col] ?? '').split(sep).slice(o.max - 1).join(' ');
      p = [...head, rest];
    }
    return o.trim === false ? p : p.map((x) => x.trim());
  });
  const width = Math.max(1, ...parts.map((p) => p.length));
  const names = Array.from({ length: width }, (_, i) => o.names?.[i] || `${t.columns[col]}_${i + 1}`);
  const build = (r: string[], add: string[]) => { const out: string[] = []; r.forEach((c, i) => { if (i === col) { if (o.keep) out.push(c); out.push(...add); } else out.push(c); }); return out; };
  return { columns: build(t.columns, names), rows: t.rows.map((r, i) => build(r, Array.from({ length: width }, (_, k) => parts[i][k] ?? ''))) };
}

const summary = (rows: [string, string | number][]): Output => ({ kind: 'kv', hero: true, rows: rows.map(([label, value]) => ({ label, value: typeof value === 'number' ? fmt(value) : value })) });
const num = (n: number | null, d = 4) => (n === null ? '' : fmt(n, d));

export async function runCsvFormatter(ctx: RunContext): Promise<Output> {
  const p = await read(ctx);
  const t: Table = ctx.opt.trim ? { columns: p.columns, rows: p.rows.map((r) => r.map((c) => c.trim())) } : p;
  if (ctx.opt.style === 'aligned') return codeOut(alignedText(t), 'data.txt');
  if (ctx.opt.style === 'markdown') {
    const cell = (c: string) => c.replace(/\|/g, '\\|').replace(/\n/g, '<br>');
    return codeOut([`| ${t.columns.map(cell).join(' | ')} |`, `| ${t.columns.map(() => '---').join(' | ')} |`, ...t.rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n'), 'table.md', 'markdown');
  }
  return csvOut(t, outDelim(ctx, p), { quotes: ctx.opt.quotes, header: ctx.opt.header });
}

export async function runCsvValidator(ctx: RunContext): Promise<Output> {
  const o = { delimiter: ctx.opt.delimiter, header: ctx.opt.header };
  const full = await parse(ctx, { ...o, keepEmptyRows: true });
  if (!full.columns.length) throw new Idle();
  const input = source(ctx);
  const emptyLines = emptyLineNumbers(typeof input === 'string' ? input : await input.text());
  // The raw first row only needs the start of the input.
  const start = typeof input === 'string' ? input.slice(0, 65_536) : await input.slice(0, 65_536).text();
  const first = o.header === false ? undefined : parseCsv(start, { delimiter: full.delimiter, header: false, keepEmptyRows: true }).rows[0];
  const head = first && [...first, ...Array(Math.max(0, full.columns.length - first.length)).fill('')];
  const { parsed, problems } = checkCsv(full, head, emptyLines, o);
  const serious = problems.filter((p) => !/spaces around|Empty line/.test(p.problem)).length;
  return { kind: 'multi', parts: [
    { title: 'Result', output: summary([
      ['Verdict', !problems.length ? 'Valid CSV, no problems found' : serious ? `${fmt(serious)} ${serious === 1 ? 'problem' : 'problems'} to fix` : 'Valid CSV, with minor notes'],
      ['Rows', parsed.rows.filter((r) => r.some((c) => c !== '')).length], ['Columns', parsed.columns.length], ['Separator', delimiterName(parsed.delimiter)],
      ['Problems', serious], ['Minor notes', problems.length - serious]]) },
    { title: `Problems (${problems.length})`, output: { kind: 'table', columns: ['Row', 'Problem'], rows: problems.map((p) => [p.row, p.problem]), filename: 'csv-problems.csv' } },
  ] };
}

export async function runCsvCleaner(ctx: RunContext): Promise<Output> {
  const p = await parse(ctx, { delimiter: ctx.opt.delimiter, keepEmptyRows: true });
  if (!p.columns.length) throw new Idle();
  const r = cleanCsv(p, ctx.opt);
  return { kind: 'multi', parts: [
    { title: 'Clean CSV', output: csvOut(r.table, outDelim(ctx, p), { filename: 'clean.csv' }) },
    { title: 'What changed', output: summary([['Rows kept', r.table.rows.length], ['Rows before', p.rows.length], ...Object.entries(r.removed).map(([k, n]) => [`${k} removed`, n] as [string, number]), ['Uneven rows padded', p.ragged.length]]) },
  ] };
}

export async function runCsvDelimiterConverter(ctx: RunContext): Promise<Output> { const p = await parse(ctx, { delimiter: ctx.opt.delimiter, header: false }); if (!p.rows.length) throw new Idle(); return csvOut({ columns: [], rows: p.rows }, ctx.opt.to, { quotes: ctx.opt.quotes, header: false }); }

export async function runCsvToTsv(ctx: RunContext): Promise<Output> { const p = await parse(ctx, { header: false }); if (!p.rows.length) throw new Idle(); return csvOut({ columns: [], rows: p.rows }, 'tab', { header: false, filename: 'data.tsv' }); }

export async function runTsvToCsv(ctx: RunContext): Promise<Output> { const p = await parse(ctx, { delimiter: 'tab', header: false }); if (!p.rows.length) throw new Idle(); return csvOut({ columns: [], rows: p.rows }, 'comma', { quotes: ctx.opt.quotes, header: false }); }

export function runJsonToCsv(ctx: RunContext): Output | Promise<Output> {
  const raw = text(ctx);
  let json: unknown;
  try { json = JSON.parse(raw); } catch (e) { throw new Error(`The input is not valid JSON: ${(e as Error).message}`); }
  const t = jsonToTable(json, { flatten: ctx.opt.flatten });
  if (!t.columns.length) throw new Error('The JSON list is empty, so there are no rows to write.');
  return csvOut(t, ctx.opt.to, { quotes: ctx.opt.quotes, header: ctx.opt.header });
}

export async function runCsvDuplicates(ctx: RunContext): Promise<Output> {
  const p = await read(ctx);
  const d = findDuplicates(p, columnList(p, String(ctx.opt.cols ?? '')), !!ctx.opt.ci);
  return { kind: 'multi', parts: [
    { title: ctx.opt.action === 'show' ? `Duplicates (${fmt(d.duplicates.length)})` : `Without duplicates (${fmt(d.unique.length)} rows)`,
      output: csvOut({ columns: p.columns, rows: ctx.opt.action === 'show' ? d.duplicates : d.unique }, outDelim(ctx, p), { filename: ctx.opt.action === 'show' ? 'duplicates.csv' : 'unique.csv' }) },
    { title: 'Summary', output: summary([['Duplicate rows', d.duplicates.length], ['Rows in the file', p.rows.length], ['Rows after removal', d.unique.length], ['Values that repeat', d.groups]]) },
  ] };
}

export async function runCsvMissing(ctx: RunContext): Promise<Output> {
  const p = await read(ctx);
  const set = missingSet(String(ctx.opt.tokens ?? ''));
  const report: Output = { kind: 'table', filename: 'missing-values.csv', columns: ['Column', 'Missing', 'Share', 'Present'],
    rows: p.columns.map((c, i) => { const n = p.rows.filter((r) => isMissing(r[i], set)).length; return [c, n, `${fmt(p.rows.length ? (n * 100) / p.rows.length : 0, 1)}%`, p.rows.length - n]; }) };
  const only = columnList(p, String(ctx.opt.cols ?? ''));
  const cols = only.length ? only : p.columns.map((_, i) => i);
  if (ctx.opt.action === 'fill') {
    // Cells this run filled: the missing cells of the chosen columns only.
    report.columns.push('Filled by this run');
    report.rows.forEach((r, i) => r.push(cols.includes(i) ? (r[1] as number) : 0));
  }
  const bad = (r: string[]) => cols.some((i) => isMissing(r[i], set));
  const incomplete = p.rows.filter(bad);
  if (ctx.opt.action === 'report') {
    const rowNo = new Map(p.rows.map((r, i) => [r, i + 2]));
    return { kind: 'multi', parts: [
      { title: 'By column', output: report },
      { title: `Rows with gaps (${fmt(incomplete.length)})`, output: { kind: 'table', filename: 'rows-with-gaps.csv', columns: ['Row', 'Missing in', ...p.columns],
        rows: incomplete.map((r) => [rowNo.get(r)!, p.columns.filter((_, i) => isMissing(r[i], set)).join(', '), ...r]) } },
      { title: 'Summary', output: summary([['Rows with a missing value', incomplete.length], ['Complete rows', p.rows.length - incomplete.length], ['Missing cells', p.rows.reduce((n, r) => n + r.filter((c) => isMissing(c, set)).length, 0)], ['Rows', p.rows.length]]) },
    ] };
  }
  const rows = ctx.opt.action === 'drop' ? p.rows.filter((r) => !bad(r)) : p.rows.map((r) => r.map((c, i) => (cols.includes(i) && isMissing(c, set) ? String(ctx.opt.fill ?? '') : c)));
  return { kind: 'multi', parts: [
    { title: ctx.opt.action === 'drop' ? `Complete rows (${fmt(rows.length)})` : 'Filled CSV', output: csvOut({ columns: p.columns, rows }, outDelim(ctx, p)) },
    { title: 'By column', output: report },
    ...(ctx.opt.action === 'fill' ? [{ title: 'Summary', output: summary([
      ['Cells filled by this run', report.rows.reduce((n, r) => n + (r[4] as number), 0)], ['Filled with', String(ctx.opt.fill ?? '') === '' ? '(empty text)' : String(ctx.opt.fill)],
      ['Rows that had a gap filled', incomplete.length], ['Rows', p.rows.length]]) }] : []),
  ] };
}

export async function runCsvSortFilter(ctx: RunContext): Promise<Output> {
  const p = await read(ctx), o = ctx.opt;
  let rows = p.rows;
  if (o.op !== 'none' && String(o.fcol ?? '').trim()) { const i = columnIndex(p, o.fcol); rows = rows.filter((r) => matchCell(r[i] ?? '', o.op, String(o.value ?? ''), !!o.cs)); }
  if (String(o.sort ?? '').trim()) rows = sortRows(rows, columnIndex(p, o.sort), o.dir === 'desc');
  if (Number(o.limit) > 0) rows = rows.slice(0, Number(o.limit));
  return { kind: 'multi', parts: [
    { title: `${fmt(rows.length)} of ${fmt(p.rows.length)} rows`, output: csvOut({ columns: p.columns, rows }, outDelim(ctx, p), { filename: 'filtered.csv' }) },
    { title: 'Table', output: { kind: 'table', columns: p.columns, rows, filename: 'filtered.csv' } },
  ] };
}

export async function runCsvMergeColumns(ctx: RunContext): Promise<Output> { const p = await read(ctx); return csvOut(mergeColumns(p, columnList(p, String(ctx.opt.cols ?? '')), String(ctx.opt.sep ?? ''), String(ctx.opt.name ?? '').trim(), !!ctx.opt.keep), outDelim(ctx, p)); }

export async function runCsvSplitColumn(ctx: RunContext): Promise<Output> {
  const p = await read(ctx), o = ctx.opt;
  if (o.sep === '' || o.sep === undefined) throw new Error('Enter the text to split at, for example a space or a comma.');
  let sep: string | RegExp = String(o.sep);
  if (o.regex) { try { sep = new RegExp(String(o.sep), 'u'); } catch (e) { throw new Error(`The split pattern is not valid: ${(e as Error).message}`); } }
  return csvOut(splitColumn(p, columnIndex(p, o.col), sep, { names: String(o.names ?? '').split(',').map((s) => s.trim()).filter(Boolean), max: Number(o.max) || 0, keep: !!o.keep }), outDelim(ctx, p));
}

export async function runCsvAnalyzer(ctx: RunContext): Promise<Output> {
  const p = await read(ctx);
  const set = missingSet(String(ctx.opt.tokens ?? ''));
  const stats = p.columns.map((_, i) => columnStats(p, i, set, 3));
  return { kind: 'multi', parts: [
    { title: 'Columns', output: { kind: 'table', filename: 'column-analysis.csv',
      columns: ['Column', 'Type', 'Filled', 'Missing', 'Unique', 'Min', 'Max', 'Mean', 'Median', 'Std dev', 'Most common'],
      rows: stats.map((s) => [s.name, s.type, s.count, s.missing, s.unique, s.min, s.max, num(s.mean), num(s.median), num(s.stdev), s.top.map(([v, n]) => `${v} (${n})`).join(', ')]) } },
    { title: 'File', output: summary([['Rows', p.rows.length], ['Columns', p.columns.length], ['Separator', delimiterName(p.delimiter)],
      ['Number columns', stats.filter((s) => s.type === 'integer' || s.type === 'number').length], ['Text columns', stats.filter((s) => s.type === 'text').length],
      ['Date columns', stats.filter((s) => s.type === 'date').length], ['Missing cells', stats.reduce((n, s) => n + s.missing, 0)],
      ['Duplicate rows', findDuplicates(p, []).duplicates.length], ['Uneven rows', p.ragged.length]]) },
  ] };
}

export async function runCsvJoin(ctx: RunContext): Promise<Output> {
  const side = async (code: string, file: string, sheet: string) => {
    const f = ctx.files?.[file]?.[0];
    if (f) return readTableFile(f, String(ctx.opt[sheet] ?? ''));
    const t = ctx.input[code] ?? '';
    return t.trim() ? parseCsv(t) : null;
  };
  const a = await side('a', 'fileA', 'sheetA'), b = await side('b', 'fileB', 'sheetB');
  if (!a || !b || !a.columns.length || !b.columns.length) throw new Idle(!a && !b ? '' : 'Add both files');
  const r = joinTables(a, b, { kind: ctx.opt.kind as JoinKind, keyA: String(ctx.opt.keyA ?? ''), keyB: String(ctx.opt.keyB ?? ''), columnsB: String(ctx.opt.columnsB ?? ''),
    ignoreCase: !!ctx.opt.ci, trim: ctx.opt.trim !== false, duplicates: ctx.opt.duplicates === 'first' ? 'first' : 'all' });
  const s = r.stats;
  return { kind: 'multi', parts: [
    { title: `Result (${fmt(s.rows)} rows)`, output: { kind: 'table', columns: r.table.columns, rows: r.table.rows, filename: 'joined.csv' } },
    { title: 'Summary', output: summary([['Rows in the result', s.rows], ['Rows in A', s.rowsA], ['Rows of A with a match', s.matchedA], ['Rows of A without a match', s.unmatchedA],
      ['Rows in B', s.rowsB], ['Rows of B not used', s.unmatchedB], ['Keys repeated in B', s.duplicateKeysB]]) },
  ] };
}
