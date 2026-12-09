import { defineTool, Idle, type OptionSpec, type Output } from '~/core/types';
import { fmt, text } from '~/tools/_shared/files';
import {
  columnIndex, columnList, columnStats, CSV_SAMPLE, DELIMITER_CHOICES, delimiterName, isMissing, jsonToTable, matchCell, missingSet,
  parseCsv, sortRows, tableToJson, toCsv, type Operator, type Parsed, type ParseOptions, type Table,
} from './_csv';
import { parseCsvAsync } from './_parse';
import { JOIN_KINDS, joinTables, readTableFile, type JoinKind } from './_join';

const fileIn = { id: 'file', kind: 'file' as const, label: 'Or a CSV file', accept: '.csv,.tsv,.tab,.txt,text/csv,text/tab-separated-values,text/plain',
  hint: 'For large files: read in a background thread, so the page stays responsive. A file here is used instead of the text above.' };
const src = [{ id: 'src', kind: 'code' as const, language: 'csv', label: 'CSV', sample: CSV_SAMPLE }, fileIn];
type Ctx = { input: Record<string, string>; files?: Record<string, File[]>; opt: Record<string, any>; signal?: AbortSignal };
/** The chosen file when there is one, otherwise the text. Idle when both are empty. */
function source(ctx: Ctx): File | string { return ctx.files?.file?.[0] ?? text(ctx as any); }
/** Parse the input off the main thread when it is large. */
const parse = (ctx: Ctx, o: ParseOptions) => parseCsvAsync(source(ctx), { ...o, signal: ctx.signal });
/** Results too large for the on-screen editor are offered as a file instead. */
const BIG_OUTPUT = 1_500_000;
const codeOut = (value: string, filename: string, language?: string): Output =>
  (value.length > BIG_OUTPUT ? { kind: 'files', files: [{ blob: new Blob([value], { type: 'text/plain;charset=utf-8' }), filename }] } : { kind: 'code', language, value, filename });
const inDelim: OptionSpec = { id: 'delimiter', label: 'Separator in the input', kind: 'select', default: 'auto', help: 'The character between values. Leave on Detect unless the columns come out wrong.', choices: [{ value: 'auto', label: 'Detect' }, ...DELIMITER_CHOICES] };
const headerOpt: OptionSpec = { id: 'header', label: 'First row holds column names', kind: 'toggle', default: true, help: 'Turn off when the first row is data. The columns are then called Column 1, Column 2 and so on.' };

async function read(ctx: Ctx, header = true): Promise<Parsed> {
  const t = await parse(ctx, { delimiter: ctx.opt.delimiter, header: ctx.opt.header ?? header });
  if (!t.columns.length) throw new Idle();
  return t;
}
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
const OPS: { value: Operator | 'none'; label: string }[] = [
  { value: 'none', label: 'No filter' }, { value: 'contains', label: 'contains' }, { value: 'not-contains', label: 'does not contain' }, { value: 'equals', label: 'equals' },
  { value: 'not-equals', label: 'does not equal' }, { value: 'starts', label: 'starts with' }, { value: 'ends', label: 'ends with' }, { value: 'gt', label: 'is greater than' },
  { value: 'gte', label: 'is at least' }, { value: 'lt', label: 'is less than' }, { value: 'lte', label: 'is at most' }, { value: 'empty', label: 'is empty' }, { value: 'not-empty', label: 'is not empty' },
  { value: 'regex', label: 'matches pattern' },
];
const COL_HELP = 'Use the column name, or its number counting from 1.';

export default defineTool({
  id: 'csv-tools', name: 'CSV Tools', category: 'data', icon: 'Table',
  description: 'Format, check, clean, convert, sort, filter, join and reshape CSV text or files, and see what each column holds. Large input is parsed in a background thread on this device.',
  keywords: ['spreadsheet', 'tsv', 'delimited', 'comma separated'],
  modes: [
    { id: 'csv-formatter', name: 'Format', inputs: src, keywords: ['pretty', 'align', 'beautify'],
      help: {
        summary: 'Rewrites CSV neatly, or lays it out so people can read it. CSV (comma-separated values) is a plain-text table: one row per line, with the values separated by commas. Choose tidy CSV for a clean file, aligned columns for reading or pasting into a message, or a Markdown table for documentation.',
        example: { input: 'name,city,age\nAda,London,36\nLinus,Helsinki,28', output: 'name  | city     | age\n------+----------+----\nAda   | London   | 36\nLinus | Helsinki | 28', note: 'With Output set to "Aligned columns".' },
        notes: [
          'Tidy CSV keeps the data and normalises the writing: quotes only where they are needed, one line ending style, no empty lines, and short rows padded to the full width.',
          'Aligned columns and Markdown tables are for reading. They are no longer CSV and cannot be loaded back as data reliably. Aligned columns need a fixed-width font.',
          'Line breaks inside a value become a space in aligned output and <br> in a Markdown table.',
          'A file chosen under "Or a CSV file" is used instead of the pasted text. Remove the file to go back to the text.',
          'A result longer than about 1.5 million characters is offered as a file to download, not shown on screen.',
        ] },
      options: [inDelim,
        { id: 'style', label: 'Output', kind: 'select', default: 'csv', choices: [{ value: 'csv', label: 'Tidy CSV' }, { value: 'aligned', label: 'Aligned columns' }, { value: 'markdown', label: 'Markdown table' }] },
        { id: 'quotes', label: 'Quote every value', kind: 'toggle', showIf: (o) => o.style === 'csv', help: 'Puts double quotes around all values. Normally only values containing the separator, a quote or a line break are quoted.' },
        { id: 'trim', label: 'Trim spaces around values', kind: 'toggle', default: true }, headerOpt],
      run: async (ctx) => {
        const p = await read(ctx);
        const t: Table = ctx.opt.trim ? { columns: p.columns, rows: p.rows.map((r) => r.map((c) => c.trim())) } : p;
        if (ctx.opt.style === 'aligned') return codeOut(alignedText(t), 'data.txt');
        if (ctx.opt.style === 'markdown') {
          const cell = (c: string) => c.replace(/\|/g, '\\|').replace(/\n/g, '<br>');
          return codeOut([`| ${t.columns.map(cell).join(' | ')} |`, `| ${t.columns.map(() => '---').join(' | ')} |`, ...t.rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n'), 'table.md', 'markdown');
        }
        return csvOut(t, outDelim(ctx, p), { quotes: ctx.opt.quotes, header: ctx.opt.header });
      } },
    { id: 'csv-validator', name: 'Validate', inputs: src, keywords: ['check', 'lint', 'errors'], options: [inDelim, headerOpt],
      help: {
        summary: 'Checks a CSV file for the faults that make imports fail: rows with too many or too few values, broken quotes, and missing or repeated column names. Use it before loading a file into a database, a spreadsheet or another system.',
        steps: [
          'Paste the CSV or choose a file.',
          'Read the verdict on the Result tab.',
          'Open the Problems tab for the row number and description of each finding. Row 1 is the first line of the file.',
        ],
        notes: [
          'Problems to fix: a row with a different number of values from the rest, a quote that is never closed, a column with no name, and a column name used twice.',
          'Minor notes, which do not make the file invalid: empty lines, and values with spaces before or after them.',
          'The check is about structure only. It does not know what the values should be, so a wrong date or a misspelt name passes.',
          'The "expected" count in a message is the number of column names in the header row. A row wider than the header is reported with its real width, for example "Has 5 fields, expected 4", and the columns beyond the header are reported as having no name.',
          'Column names are compared without regard to capital letters, so "Name" and "name" count as the same name.',
          'A file chosen under "Or a CSV file" is used instead of the pasted text. Remove the file to go back to the text.',
        ] },
      run: async (ctx) => {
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
      } },
    { id: 'csv-cleaner', name: 'Clean', inputs: src, keywords: ['tidy', 'trim', 'fix'],
      help: {
        summary: 'Fixes the common untidiness in a CSV file in one pass: stray spaces, empty rows and columns, and repeated rows. Use it on exports from spreadsheets and forms before analysing or importing them.',
        example: { input: 'First Name, startDate ,empty\n Ada   Lovelace ,2019,\n,,\nAda Lovelace,2019,', output: 'first_name,start_date\nAda Lovelace,2019', note: 'With Column names set to snake_case. The second data row became a duplicate once its spaces were tidied.' },
        notes: [
          'The What changed tab counts what was removed. Check it before replacing your file.',
          'Rows count as duplicates when every value matches after spaces are trimmed. Capital letters matter. The first copy is kept.',
          'A column is empty when it has no value in any row, even if it has a name.',
          '"Collapse repeated spaces" also turns line breaks and tabs inside a value into a single space.',
          'The first row is always treated as column names. Rows shorter than the header are padded with empty values.',
          'The separator is detected from the input unless you choose one, and the result is written with the same separator.',
        ] },
      options: [
        { id: 'trim', label: 'Trim spaces around values', kind: 'toggle', default: true },
        { id: 'collapse', label: 'Collapse repeated spaces', kind: 'toggle', default: true },
        { id: 'emptyRows', label: 'Remove empty rows', kind: 'toggle', default: true },
        { id: 'emptyColumns', label: 'Remove empty columns', kind: 'toggle', default: true },
        { id: 'duplicates', label: 'Remove duplicate rows', kind: 'toggle', default: true },
        { id: 'headers', label: 'Column names', kind: 'select', default: 'keep', help: 'Rewrites the names in the first row. snake_case turns "First Name" and "firstName" into first_name, which suits databases and code.', choices: [{ value: 'keep', label: 'Leave as they are' }, { value: 'snake', label: 'snake_case' }, { value: 'lower', label: 'lower case' }, { value: 'title', label: 'Title Case' }] },
        inDelim],
      run: async (ctx) => {
        const p = await parse(ctx, { delimiter: ctx.opt.delimiter, keepEmptyRows: true });
        if (!p.columns.length) throw new Idle();
        const r = cleanCsv(p, ctx.opt);
        return { kind: 'multi', parts: [
          { title: 'Clean CSV', output: csvOut(r.table, outDelim(ctx, p), { filename: 'clean.csv' }) },
          { title: 'What changed', output: summary([['Rows kept', r.table.rows.length], ['Rows before', p.rows.length], ...Object.entries(r.removed).map(([k, n]) => [`${k} removed`, n] as [string, number]), ['Uneven rows padded', p.ragged.length]]) },
        ] };
      } },
    { id: 'csv-delimiter-converter', name: 'Change separator', inputs: src, keywords: ['delimiter', 'semicolon', 'pipe'],
      help: {
        summary: 'Rewrites a delimited file with a different character between the values: comma, semicolon, tab or pipe (|). Use it when a program expects another separator, for example a spreadsheet set to a European locale, which reads semicolons.',
        example: { input: 'name,note\nAda,"likes tea, coffee"\nLinus,"a;b"', output: 'name;note\nAda;likes tea, coffee\nLinus;"a;b"', note: 'Quotes are added or removed as the new separator requires, so no value is split or joined.' },
        notes: [
          'Every row is converted as it is, the first row included. Empty lines are dropped.',
          'Only the separator changes. Decimal commas inside numbers are not converted to decimal points.',
          'A file chosen under "Or a CSV file" is used instead of the pasted text. Remove the file to go back to the text.',
        ] },
      options: [{ ...inDelim, label: 'From' } as OptionSpec,
        { id: 'to', label: 'To', kind: 'select', default: 'semicolon', choices: DELIMITER_CHOICES },
        { id: 'quotes', label: 'Quote every value', kind: 'toggle' }],
      run: async (ctx) => { const p = await parse(ctx, { delimiter: ctx.opt.delimiter, header: false }); if (!p.rows.length) throw new Idle(); return csvOut({ columns: [], rows: p.rows }, ctx.opt.to, { quotes: ctx.opt.quotes, header: false }); } },
    { id: 'csv-to-tsv', name: 'CSV to TSV', inputs: src, keywords: ['tab separated'], description: 'Tab-separated text pastes straight into spreadsheet cells.',
      help: {
        summary: 'Converts CSV to TSV (tab-separated values), where a tab character sits between the values. Tab-separated text pastes straight into the cells of a spreadsheet, each value in its own cell.',
        example: { input: 'name,note\nAda,"likes tea, coffee"', output: 'name<Tab>note\nAda<Tab>likes tea, coffee', note: '<Tab> stands for one tab character.' },
        notes: [
          'The separator of the input is detected, so semicolon and pipe files work too.',
          'A value that itself contains a tab or a line break is put in quotes. Some simple TSV readers do not understand quotes.',
          'A file chosen under "Or a CSV file" is used instead of the pasted text. Remove the file to go back to the text.',
        ] },
      run: async (ctx) => { const p = await parse(ctx, { header: false }); if (!p.rows.length) throw new Idle(); return csvOut({ columns: [], rows: p.rows }, 'tab', { header: false, filename: 'data.tsv' }); } },
    { id: 'tsv-to-csv', name: 'TSV to CSV', keywords: ['tab separated'],
      help: {
        summary: 'Converts tab-separated text to comma-separated CSV. Cells copied from a spreadsheet are tab-separated, so this turns a copied range into a CSV file.',
        example: { input: 'city<Tab>population\nLisbon<Tab>545,000', output: 'city,population\nLisbon,"545,000"', note: '<Tab> stands for one tab character. The value with a comma is quoted so it stays one value.' },
        notes: [
          'The input must be separated by tabs. Text aligned with spaces is read as one column.',
          'A file chosen under "Or a TSV file" is used instead of the pasted text.',
        ] },
      inputs: [{ id: 'src', kind: 'code', label: 'TSV', sample: 'city\tcountry\tpopulation\nLisbon\tPortugal\t545,000\nOslo\tNorway\t709,000\nLima\tPeru\t10,092,000' }, { ...fileIn, label: 'Or a TSV file' }],
      options: [{ id: 'quotes', label: 'Quote every value', kind: 'toggle' }],
      run: async (ctx) => { const p = await parse(ctx, { delimiter: 'tab', header: false }); if (!p.rows.length) throw new Idle(); return csvOut({ columns: [], rows: p.rows }, 'comma', { quotes: ctx.opt.quotes, header: false }); } },
    { id: 'csv-to-json', name: 'CSV to JSON', inputs: src,
      help: {
        summary: 'Converts a CSV table to JSON, the data format most web services and programs exchange. Each row becomes one object whose keys are the column names.',
        example: { input: 'name,city,age\nAda,London,36', output: '[\n  {\n    "name": "Ada",\n    "city": "London",\n    "age": 36\n  }\n]' },
        notes: [
          '"List of rows" writes each row as a plain list, with the column names as the first row. "One list per column" writes one entry per column holding all its values.',
          'With real values on, only plain numbers and the words true and false are converted. Numbers with a leading zero, with more than 15 digits or with thousands separators stay as text, so codes and long IDs are not damaged. "yes" and "no" stay as text.',
          'Two columns with the same name collide in the object shapes: only the last one is kept. Rename one first.',
          'A file chosen under "Or a CSV file" is used instead of the pasted text. Remove the file to go back to the text.',
          'A result longer than about 1.5 million characters is offered as a file to download, not shown on screen.',
        ] },
      options: [
        { id: 'shape', label: 'Shape', kind: 'select', default: 'objects', help: 'How the table is arranged in the JSON. A list of objects is what most programs expect.', choices: [{ value: 'objects', label: 'List of objects' }, { value: 'arrays', label: 'List of rows' }, { value: 'columns', label: 'One list per column' }] },
        { id: 'typed', label: 'Turn numbers and true/false into real values', kind: 'toggle', default: true, help: 'Empty cells become null. Values such as 007 stay as text.' },
        { id: 'indent', label: 'Indentation', kind: 'select', default: '2', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: '0', label: 'None' }] },
        inDelim, headerOpt],
      run: async (ctx) => codeOut(tableToJson(await read(ctx), { shape: ctx.opt.shape, typed: ctx.opt.typed, indent: Number(ctx.opt.indent) }), 'data.json', 'json') },
    { id: 'json-to-csv', name: 'JSON to CSV',
      inputs: [{ id: 'src', kind: 'code', language: 'json', label: 'JSON', sample: '[\n  { "id": 1, "name": "Ada", "address": { "city": "London", "zip": "N1" }, "tags": ["maths", "code"] },\n  { "id": 2, "name": "Linus", "address": { "city": "Helsinki" }, "active": true }\n]' }],
      help: {
        summary: 'Converts JSON to a CSV table that opens in a spreadsheet. Each object in the list becomes a row and each key becomes a column.',
        example: { input: '[{"id":1,"name":"Ada","address":{"city":"London"},"tags":["maths","code"]},\n {"id":2,"name":"Linus","active":true}]', output: 'id,name,address.city,tags,active\n1,Ada,London,maths; code,\n2,Linus,,,true' },
        notes: [
          'The input should be a list of objects. A single object becomes one row, a list of lists is read as rows with the first as column names, and an object that holds exactly one list of objects is unwrapped to that list.',
          'Columns are the keys of all objects together, in the order first seen. A key missing from an object leaves an empty cell.',
          'Nested objects become columns named with dots, such as address.city. A list of plain values is joined with "; ". A list of objects is kept as JSON text in one cell.',
          'With "Spread nested objects into columns" off, every nested object or list is written as JSON text in one cell.',
          'null becomes an empty cell, so null and an empty string cannot be told apart afterwards.',
        ] },
      options: [
        { id: 'to', label: 'Separator', kind: 'select', default: 'comma', choices: DELIMITER_CHOICES },
        { id: 'flatten', label: 'Spread nested objects into columns', kind: 'toggle', default: true, help: 'address.city becomes its own column.' },
        { id: 'header', label: 'Include column names', kind: 'toggle', default: true },
        { id: 'quotes', label: 'Quote every value', kind: 'toggle' }],
      run: (ctx) => {
        const raw = text(ctx);
        let json: unknown;
        try { json = JSON.parse(raw); } catch (e) { throw new Error(`The input is not valid JSON: ${(e as Error).message}`); }
        const t = jsonToTable(json, { flatten: ctx.opt.flatten });
        if (!t.columns.length) throw new Error('The JSON list is empty, so there are no rows to write.');
        return csvOut(t, ctx.opt.to, { quotes: ctx.opt.quotes, header: ctx.opt.header });
      } },
    { id: 'csv-duplicates', name: 'Duplicates', inputs: src, keywords: ['dedupe', 'unique rows', 'repeated'],
      help: {
        summary: 'Finds rows that appear more than once in a CSV file. It can give you the file with the extra copies removed, or only the extra copies so you can inspect them. Name columns to treat rows as duplicates when only those match, for example the same email address.',
        example: { input: 'id,name\n1,Ada\n2,Grace\n1,Ada', output: 'id,name\n1,Ada\n2,Grace' },
        notes: [
          'The first copy of each row is kept and later copies are removed. Row order does not change.',
          'Spaces around values are ignored when comparing. Capital letters matter unless "Ignore upper and lower case" is on.',
          '"Only the duplicates" lists the later copies, not the first occurrence of each.',
          'In the Summary tab, "Values that repeat" is the number of different rows (or column values) that occur more than once.',
          'The separator is detected from the input unless you choose one, and the result is written with the same separator.',
        ] },
      options: [
        { id: 'action', label: 'Show', kind: 'select', default: 'remove', help: 'What the first tab holds.', choices: [{ value: 'remove', label: 'File without duplicates' }, { value: 'show', label: 'Only the duplicates' }] },
        { id: 'cols', label: 'Compare these columns', kind: 'text', placeholder: 'All columns', help: `Separate names with commas. ${COL_HELP}` },
        { id: 'ci', label: 'Ignore upper and lower case', kind: 'toggle' }, inDelim],
      run: async (ctx) => {
        const p = await read(ctx);
        const d = findDuplicates(p, columnList(p, String(ctx.opt.cols ?? '')), !!ctx.opt.ci);
        return { kind: 'multi', parts: [
          { title: ctx.opt.action === 'show' ? `Duplicates (${fmt(d.duplicates.length)})` : `Without duplicates (${fmt(d.unique.length)} rows)`,
            output: csvOut({ columns: p.columns, rows: ctx.opt.action === 'show' ? d.duplicates : d.unique }, outDelim(ctx, p), { filename: ctx.opt.action === 'show' ? 'duplicates.csv' : 'unique.csv' }) },
          { title: 'Summary', output: summary([['Duplicate rows', d.duplicates.length], ['Rows in the file', p.rows.length], ['Rows after removal', d.unique.length], ['Values that repeat', d.groups]]) },
        ] };
      } },
    { id: 'csv-missing', name: 'Missing values', inputs: src, keywords: ['empty cells', 'null', 'blank', 'fill'],
      help: {
        summary: 'Finds the gaps in a CSV file: empty cells and placeholders such as N/A or null. It can report them, remove the rows that have them, or fill them with a value of your choice.',
        steps: [
          'Paste the CSV or choose a file. The report shows how many values each column lacks and which rows have gaps.',
          'To change the data, set Do to "Remove rows with a missing value" or "Fill missing values".',
          'To act on some columns only, name them under "Only these columns".',
        ],
        notes: [
          'Placeholders are matched as whole cell values, ignoring capital letters and surrounding spaces. Edit "Also count as missing" to match your file; a real value of "-" or "none" would otherwise count as missing.',
          'In the By column table, "Present" is the number of rows that already had a value in that column, and "Missing" is the number that did not. Both describe the file as it came in.',
          'With "Fill missing values", the By column table gains a "Filled by this run" column and the Summary tab gives the total number of cells that were filled.',
          'Row numbers count the header as row 1, so the first data row is row 2.',
          'Filling puts the same text in every gap. It does not calculate averages or copy the value from the row above.',
          'The By column report always covers every column, whatever is entered under "Only these columns".',
        ] },
      options: [
        { id: 'action', label: 'Do', kind: 'select', default: 'report', choices: [{ value: 'report', label: 'Report missing values' }, { value: 'drop', label: 'Remove rows with a missing value' }, { value: 'fill', label: 'Fill missing values' }] },
        { id: 'fill', label: 'Fill with', kind: 'text', default: '0', showIf: (o) => o.action === 'fill' },
        { id: 'cols', label: 'Only these columns', kind: 'text', placeholder: 'All columns', help: COL_HELP, showIf: (o) => o.action !== 'report' },
        { id: 'tokens', label: 'Also count as missing', kind: 'text', default: 'NA, N/A, null, none, NaN, -', help: 'Empty cells always count.' }, inDelim],
      run: async (ctx) => {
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
      } },
    { id: 'csv-sort-filter', name: 'Sort and filter', inputs: src, keywords: ['order', 'query', 'where'],
      help: {
        summary: 'Keeps only the rows of a CSV file that meet a condition, and puts them in order by one column. Use it to pull out one department, one date range or the top ten of something.',
        steps: [
          'Paste the CSV or choose a file.',
          'To filter, name the column, choose a comparison and enter the value. Choose "No filter" to keep every row.',
          'To sort, name a column under "Sort by column". Leave it empty to keep the original order.',
          'Set "Keep at most" to cut the result to the first rows, for example 10 for a top ten.',
        ],
        example: { input: 'The sample file with Sort by column: salary, Largest first, department equals Engineering', output: 'The four Engineering rows: Grace Hopper (131500) twice, then Ada Lovelace (125000), then the row whose salary is N/A.' },
        notes: [
          'Numbers are compared as numbers, including values with thousands separators, currency signs or a % sign. Other values are compared as text.',
          'When more than half of the filled cells in the sort column are numbers, the numbers come first in the chosen order and text such as N/A goes after them, in both directions. In a column that is mostly text, a number counts as smaller than any text.',
          'Empty cells always go last, in both directions.',
          '"is greater than" and the similar comparisons against a number skip cells that are not numbers. Dates written year first (2021-09-01) compare correctly as text.',
          '"matches pattern" takes a regular expression, a pattern language for text. For example ^A matches values that start with A.',
          'Only one filter and one sort column are available here. For several of each, use CSV Studio.',
          'The filter runs first, then the sort, then the row limit.',
        ] },
      options: [
        { id: 'sort', label: 'Sort by column', kind: 'text', default: 'salary', placeholder: 'No sorting', help: COL_HELP },
        { id: 'dir', label: 'Order', kind: 'select', default: 'desc', choices: [{ value: 'asc', label: 'Smallest first' }, { value: 'desc', label: 'Largest first' }] },
        { id: 'fcol', label: 'Filter column', kind: 'text', default: 'department', placeholder: 'Column name', help: COL_HELP },
        { id: 'op', label: 'Keep rows where it', kind: 'select', default: 'equals', choices: OPS },
        { id: 'value', label: 'Value', kind: 'text', default: 'Engineering', showIf: (o) => !['none', 'empty', 'not-empty'].includes(o.op) },
        { id: 'cs', label: 'Match case', kind: 'toggle', help: 'Applies to the filter only. When off, "engineering" matches "Engineering".' },
        { id: 'limit', label: 'Keep at most', kind: 'number', default: 0, min: 0, step: 1, unit: 'rows', help: '0 keeps every row.' }, inDelim],
      run: async (ctx) => {
        const p = await read(ctx), o = ctx.opt;
        let rows = p.rows;
        if (o.op !== 'none' && String(o.fcol ?? '').trim()) { const i = columnIndex(p, o.fcol); rows = rows.filter((r) => matchCell(r[i] ?? '', o.op, String(o.value ?? ''), !!o.cs)); }
        if (String(o.sort ?? '').trim()) rows = sortRows(rows, columnIndex(p, o.sort), o.dir === 'desc');
        if (Number(o.limit) > 0) rows = rows.slice(0, Number(o.limit));
        return { kind: 'multi', parts: [
          { title: `${fmt(rows.length)} of ${fmt(p.rows.length)} rows`, output: csvOut({ columns: p.columns, rows }, outDelim(ctx, p), { filename: 'filtered.csv' }) },
          { title: 'Table', output: { kind: 'table', columns: p.columns, rows, filename: 'filtered.csv' } },
        ] };
      } },
    { id: 'csv-merge-columns', name: 'Merge columns', inputs: src, keywords: ['combine', 'join', 'concatenate'],
      help: {
        summary: 'Joins two or more columns of a CSV file into one, with text of your choice between the values. Use it to build a full name from first and last name, or an address from its parts.',
        example: { input: 'first,last,age\nAda,Lovelace,36   (Columns: first, last · Between: a space · Name: full_name)', output: 'full_name,age\nAda Lovelace,36' },
        notes: [
          'The new column takes the place of the leftmost merged column. The originals are removed unless "Keep the original columns" is on.',
          'Empty values are left out, so no stray separator appears where a value is missing.',
          'Without a name, the new column is named after the merged ones joined with underscores, for example first_last.',
        ] },
      options: [
        { id: 'cols', label: 'Columns to merge', kind: 'text', default: 'name, department', help: `In the order they should appear. ${COL_HELP}` },
        { id: 'sep', label: 'Put between the values', kind: 'text', default: ' - ' },
        { id: 'name', label: 'Name of the new column', kind: 'text', placeholder: 'Made from the merged names' },
        { id: 'keep', label: 'Keep the original columns', kind: 'toggle' }, inDelim],
      run: async (ctx) => { const p = await read(ctx); return csvOut(mergeColumns(p, columnList(p, String(ctx.opt.cols ?? '')), String(ctx.opt.sep ?? ''), String(ctx.opt.name ?? '').trim(), !!ctx.opt.keep), outDelim(ctx, p)); } },
    { id: 'csv-split-column', name: 'Split a column', inputs: src, keywords: ['separate', 'text to columns'],
      help: {
        summary: 'Breaks one column of a CSV file into several at a chosen character, such as a space, comma or hyphen. Use it to separate first and last names, or a code such as AB-1234 into its parts.',
        example: { input: 'name,age\nAda King Lovelace,36\nCher,70   (Split at: a space · Most parts: 2)', output: 'first_name,last_name,age\nAda,King Lovelace,36\nCher,,70' },
        notes: [
          'With "Most parts" set, text after the last allowed split stays together in the final part. Rows with fewer parts get empty cells.',
          'The number of new columns is set by the row with the most parts. Columns without a name from you are numbered, for example name_3.',
          'Each part is trimmed of surrounding spaces.',
          'With a pattern and a part limit, the text kept in the last part is rejoined with single spaces, so the original separators there are lost.',
        ] },
      options: [
        { id: 'col', label: 'Column to split', kind: 'text', default: 'name', help: COL_HELP },
        { id: 'sep', label: 'Split at', kind: 'text', default: ' ', help: 'A space by default.' },
        { id: 'regex', label: 'Split at a pattern (regular expression)', kind: 'toggle', help: 'Reads "Split at" as a pattern. For example [,;] splits at a comma or a semicolon, and \\s+ at any run of spaces.' },
        { id: 'names', label: 'Names of the new columns', kind: 'text', default: 'first_name, last_name', placeholder: 'Numbered automatically' },
        { id: 'max', label: 'Most parts', kind: 'number', default: 2, min: 0, step: 1, help: '0 for no limit. Extra text stays in the last part.' },
        { id: 'keep', label: 'Keep the original column', kind: 'toggle' }, inDelim],
      run: async (ctx) => {
        const p = await read(ctx), o = ctx.opt;
        if (o.sep === '' || o.sep === undefined) throw new Error('Enter the text to split at, for example a space or a comma.');
        let sep: string | RegExp = String(o.sep);
        if (o.regex) { try { sep = new RegExp(String(o.sep), 'u'); } catch (e) { throw new Error(`The split pattern is not valid: ${(e as Error).message}`); } }
        return csvOut(splitColumn(p, columnIndex(p, o.col), sep, { names: String(o.names ?? '').split(',').map((s) => s.trim()).filter(Boolean), max: Number(o.max) || 0, keep: !!o.keep }), outDelim(ctx, p));
      } },
    { id: 'csv-analyzer', name: 'Analyse columns', inputs: src, keywords: ['profile', 'summary', 'statistics', 'data types', 'describe'],
      help: {
        summary: 'Gives an overview of an unfamiliar CSV file: what kind of data each column holds, how many values are missing or distinct, the range and average of number columns, and the most common values. Use it as a first look before cleaning or importing a file.',
        notes: [
          'Type is worked out from the values: integer (whole numbers), number, boolean (true, false, yes, no), date, or text. "mixed" means the column holds several kinds and less than 90% of it is text.',
          'Mean, median and standard deviation are given for number columns only. For other columns Min and Max are the first and last values in character order, where capital letters come before lower-case ones.',
          'Numbers with thousands separators, currency signs, a % sign or brackets for negatives are understood.',
          'Most common shows the top three values with their counts.',
          'Dates are recognised by their shape only. They are not checked against the calendar.',
          'The File tab adds totals for the whole file, including duplicate and uneven rows.',
        ] },
      options: [{ id: 'tokens', label: 'Count as missing', kind: 'text', default: 'NA, N/A, null, none, NaN, -', help: 'Empty cells always count.' }, inDelim],
      run: async (ctx) => {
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
      } },
    { id: 'csv-join', name: 'Join two files', keywords: ['vlookup', 'xlookup', 'merge files', 'merge csv', 'join csv', 'join excel', 'lookup', 'left join', 'inner join', 'combine on key', 'match columns', 'power query merge'],
      description: 'VLOOKUP across two CSV or Excel files: match rows on a key column and bring the other file’s columns across.',
      help: {
        summary: 'Matches the rows of two files on a shared key, such as an ID or an email address, and puts the columns of file B next to the matching rows of file A. It does what VLOOKUP, XLOOKUP or a Power Query merge does, without formulas, and can also list the rows that have no match.',
        steps: [
          'Paste or choose file A (the main list) and file B (the lookup table). Files can be CSV, TSV or Excel; the first sheet is used unless you name one.',
          'Enter the key column of each file. If both use the same name, fill in only the first.',
          'Pick the kind of join. Left keeps every row of A, as VLOOKUP does; Inner keeps only matches; the two "Only in" choices list the rows without a match.',
          'Optionally name the columns of B to bring across. The result can be copied or downloaded as CSV.',
        ],
        example: { input: 'A: id,name / 1,Ada / 2,Linus\nB: id,team / 1,Core', output: 'id,name,team / 1,Ada,Core / 2,Linus,', note: 'Left join on id. Linus has no row in B, so his team is empty.' },
        notes: [
          'Keys are compared as text. Spaces around them are ignored unless you turn that off; turn on "Ignore case" for emails and names.',
          'For a key made of several columns, list them separated by commas, in the same order for both files.',
          'When a key appears more than once in B, every match gives a row, as in SQL. Choose "First match only" to behave like VLOOKUP.',
          'A column of B whose name is already used in A gets " (B)" after its name.',
          'Both files are read on this device. Excel cells are read as they are displayed, with dates as yyyy-mm-dd.',
        ] },
      inputs: [
        { id: 'a', kind: 'code', language: 'csv', label: 'File A (CSV)', sample: 'id,name,email\n1,Ada Lovelace,ada@example.com\n2,Linus Torvalds,linus@example.com\n3,Grace Hopper,grace@example.com\n4,Alan Turing,alan@example.com' },
        { id: 'b', kind: 'code', language: 'csv', label: 'File B (CSV)', sample: 'id,team,office\n1,Engines,London\n3,Compilers,Arlington\n5,Kernel,Portland' },
        { id: 'fileA', kind: 'file', label: 'Or file A', accept: '.csv,.tsv,.txt,.xlsx,.xlsm,.xls,.ods', hint: 'CSV, TSV or Excel. Used instead of the text above.' },
        { id: 'fileB', kind: 'file', label: 'Or file B', accept: '.csv,.tsv,.txt,.xlsx,.xlsm,.xls,.ods', hint: 'CSV, TSV or Excel. Used instead of the text above.' },
      ],
      options: [
        { id: 'keyA', label: 'Key column in A', kind: 'text', default: 'id', help: `${COL_HELP} Several columns: separate them with commas.` },
        { id: 'keyB', label: 'Key column in B', kind: 'text', placeholder: 'Same as in A', help: 'Leave empty when it has the same name as in A.' },
        { id: 'kind', label: 'Join', kind: 'select', default: 'left', choices: JOIN_KINDS },
        { id: 'columnsB', label: 'Columns of B to bring across', kind: 'text', placeholder: 'All except the key', help: `Separate names with commas. ${COL_HELP}`, showIf: (o) => !String(o.kind ?? '').endsWith('anti') },
        { id: 'duplicates', label: 'When a key is in B more than once', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'A row for every match (SQL)' }, { value: 'first', label: 'First match only (VLOOKUP)' }] },
        { id: 'ci', label: 'Ignore case in keys', kind: 'toggle' },
        { id: 'trim', label: 'Ignore spaces around keys', kind: 'toggle', default: true },
        { id: 'sheetA', label: 'Sheet in Excel file A', kind: 'text', placeholder: 'First sheet' },
        { id: 'sheetB', label: 'Sheet in Excel file B', kind: 'text', placeholder: 'First sheet' },
      ],
      run: async (ctx) => {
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
      } },
  ],
});
