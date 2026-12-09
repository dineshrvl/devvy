// Run functions of excel-tools.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { safeName } from './_ooxml';
import { baseName } from './_excelNames';
import type { Cells, Mark, WorkBook, XLSXT } from './_excel';

async function load(ctx: RunContext, id = 'file') {
  const f = ctx.files[id]?.[0];
  if (!f) throw new Idle('Choose a spreadsheet to begin');
  const E = await import('./_excel');
  const X = await E.loadXlsx();
  return { f, E, X, wb: await E.readBook(X, f) };
}
async function loadPkg(ctx: RunContext) {
  const f = ctx.files.file?.[0];
  if (!f) throw new Idle('Choose a workbook to begin');
  const O = await import('./_ooxml');
  return { f, O, zip: await O.openPackage(f, 'xlsx'), P: await import('./_excelPkg') };
}
const outName = (f: File, suffix: string) => `${baseName(f.name)}${suffix}.xlsx`;
const xlsxName = (f: File, suffix: string) => `${baseName(f.name)}${suffix}.${/\.xlsm$/i.test(f.name) ? 'xlsm' : 'xlsx'}`;
const kv = (rows: [string, string | number][]): Output => ({ kind: 'kv', rows: rows.map(([label, value]) => ({ label, value: String(value) })) });
const result = (blob: Blob, filename: string, rows: [string, string | number][], extra: { title: string; output: Output }[] = []): Output => ({ kind: 'multi', parts: [
  { title: 'Workbook', output: { kind: 'files', files: [{ blob, filename }] } }, { title: 'Summary', output: kv(rows) }, ...extra] });

/** Replace the cells of one sheet (or of every sheet) and write the workbook back out. */
async function rewrite(X: XLSXT, E: typeof import('./_excel'), wb: WorkBook, names: string[], fn: (cells: Cells, name: string) => Cells, finish: { header?: boolean } = {}): Promise<Blob> {
  const touched: number[] = [];
  for (const n of names) {
    const cells = fn(E.sheetCells(X, wb.Sheets[n]), n);
    const ws = E.cellsToSheet(X, cells);
    E.autoWidths(X, ws);
    wb.Sheets[n] = ws;
    touched.push(wb.SheetNames.indexOf(n));
  }
  return E.writeBook(X, wb, finish.header ? { header: touched, freeze: touched } : {});
}

export async function runXlsxMerge(ctx: RunContext): Promise<Output> {
  const files = ctx.files.files ?? [];
  if (files.length < 1) throw new Idle('Add the files to merge');
  const E = await import('./_excel');
  const X = await E.loadXlsx();
  const books = [];
  for (const f of files) { ctx.signal.throwIfAborted(); books.push({ f, wb: await E.readBook(X, f) }); }
  const pick = (wb: WorkBook) => (ctx.opt.which === 'first' ? wb.SheetNames.slice(0, 1) : wb.SheetNames);
  if (ctx.opt.how === 'append') {
    const D = await import('./_excelData');
    const multi = books.some((b) => pick(b.wb).length > 1);
    const tables = books.flatMap((b) => pick(b.wb).map((n) => ({ source: multi ? `${b.f.name} / ${n}` : b.f.name, cells: E.sheetCells(X, b.wb.Sheets[n]) })));
    const r = D.appendTables(tables, { header: ctx.opt.header !== false, sourceColumn: ctx.opt.source !== false ? 'Source file' : undefined });
    const wb = X.utils.book_new();
    const ws = E.cellsToSheet(X, r.cells);
    E.autoWidths(X, ws);
    if (ctx.opt.header !== false) E.setFilter(X, ws);
    X.utils.book_append_sheet(wb, ws, 'Merged');
    return result(await E.writeBook(X, wb, { header: ctx.opt.header !== false, freeze: ctx.opt.header !== false }), 'merged.xlsx',
      [['Files', files.length], ['Rows', r.rows.reduce((a, b) => a + b, 0)], ['Columns', r.columns.length], ...tables.map((t, i): [string, string] => [t.source, `${r.rows[i]} rows`])]);
  }
  const wb = X.utils.book_new();
  const rows: [string, string][] = [];
  for (const b of books) for (const n of pick(b.wb)) {
    const name = E.sheetName(wb.SheetNames.some((s) => s.toLowerCase() === n.toLowerCase()) ? `${baseName(b.f.name)} ${n}` : n, wb.SheetNames);
    X.utils.book_append_sheet(wb, b.wb.Sheets[n], name);
    rows.push([name, `from ${b.f.name}`]);
  }
  return result(await E.writeBook(X, wb), 'merged.xlsx', [['Files', files.length], ['Sheets', wb.SheetNames.length], ...rows]);
}

export async function runXlsxSplit(ctx: RunContext): Promise<Output> {
  const { f, E, X, wb } = await load(ctx);
  const D = await import('./_excelData');
  const header = ctx.opt.header !== false;
  let parts: { key: string; cells?: Cells; ws?: import('./_excel').WorkSheet }[];
  if (ctx.opt.by === 'sheets') parts = wb.SheetNames.map((n) => ({ key: n, ws: wb.Sheets[n] }));
  else {
    const cells = E.sheetCells(X, wb.Sheets[E.findSheet(wb, ctx.opt.sheet)]);
    if (ctx.opt.by === 'rows') parts = D.splitByRows(cells, +ctx.opt.rows || 1000, header).map((c, i) => ({ key: `part-${String(i + 1).padStart(3, '0')}`, cells: c }));
    else {
      if (!String(ctx.opt.column ?? '').trim()) throw new Idle('Enter the column to split by');
      parts = D.splitByColumn(cells, D.findColumn(ctx.opt.column, D.columnNames(cells, header)), header);
    }
  }
  if (!parts.length) throw new Error('The sheet has no rows to split.');
  if (parts.length > 2000) throw new Error(`That would make ${parts.length} parts. Choose a column with fewer distinct values.`);
  const sheetOf = (p: (typeof parts)[number]) => { if (p.ws) return p.ws; const ws = E.cellsToSheet(X, p.cells!); E.autoWidths(X, ws); return ws; };
  const count = (p: (typeof parts)[number]) => (p.cells ? `${p.cells.length - (header ? 1 : 0)} rows` : 'sheet');
  if (ctx.opt.out === 'sheets' && ctx.opt.by !== 'sheets') {
    const out = X.utils.book_new();
    for (const p of parts) X.utils.book_append_sheet(out, sheetOf(p), E.sheetName(p.key, out.SheetNames));
    return result(await E.writeBook(X, out, { header, freeze: header }), outName(f, '-split'), [['Parts', parts.length], ...parts.map((p): [string, string] => [p.key, count(p)])]);
  }
  const files: { blob: Blob; filename: string }[] = [];
  const { toDelimited } = await import('./_excelExport');
  for (const p of parts) {
    ctx.signal.throwIfAborted();
    const ws = sheetOf(p);
    if (ctx.opt.out === 'csv' && ctx.opt.by !== 'sheets') { const one = X.utils.book_new(); X.utils.book_append_sheet(one, ws, 'Sheet1'); files.push({ blob: new Blob([toDelimited(E.sheetTable(X, one, ws, 'typed'))], { type: 'text/csv' }), filename: `${baseName(f.name)}-${safeName(p.key)}.csv` }); continue; }
    const one = X.utils.book_new();
    X.utils.book_append_sheet(one, ws, E.sheetName(p.key));
    files.push({ blob: await E.writeBook(X, one, p.cells ? { header, freeze: header } : {}), filename: `${baseName(f.name)}-${safeName(p.key)}.xlsx` });
  }
  return { kind: 'multi', parts: [{ title: 'Files', output: { kind: 'files', files } }, { title: 'Summary', output: kv([['Parts', parts.length], ...parts.map((p): [string, string] => [p.key, count(p)])]) }] };
}

export async function runXlsxCombineSheets(ctx: RunContext): Promise<Output> {
  const { f, E, X, wb } = await load(ctx);
  const D = await import('./_excelData');
  const header = ctx.opt.header !== false;
  const names = wb.SheetNames.filter((_, i) => ctx.opt.hidden || !wb.Workbook?.Sheets?.[i]?.Hidden);
  const tables = names.map((n) => ({ source: n, cells: E.sheetCells(X, wb.Sheets[n]) })).filter((t) => t.cells.length);
  if (!tables.length) throw new Error('This workbook has no visible sheets with data.');
  const r = D.appendTables(tables, { header, sourceColumn: ctx.opt.source !== false ? 'Sheet' : undefined });
  const out = X.utils.book_new();
  const ws = E.cellsToSheet(X, r.cells);
  E.autoWidths(X, ws);
  if (header) E.setFilter(X, ws);
  X.utils.book_append_sheet(out, ws, 'Combined');
  return result(await E.writeBook(X, out, { header, freeze: header }), outName(f, '-combined'), [['Sheets combined', tables.length], ['Rows', r.rows.reduce((a, b) => a + b, 0)], ['Columns', r.columns.length], ...tables.map((t, i): [string, string] => [t.source, `${r.rows[i]} rows`])]);
}

export async function runXlsxCompare(ctx: RunContext): Promise<Output> {
  const fa = ctx.files.a?.[0], fb = ctx.files.b?.[0];
  if (!fa || !fb) throw new Idle('Choose the two workbooks to compare');
  const E = await import('./_excel'), D = await import('./_excelData');
  const X = await E.loadXlsx();
  const [a, b] = [await E.readBook(X, fa), await E.readBook(X, fb)];
  const lower = (s: string) => s.toLowerCase();
  // Two single-sheet files (CSV exports, say) are compared with each other whatever the sheets are called.
  const single = a.SheetNames.length === 1 && b.SheetNames.length === 1;
  const out = X.utils.book_new();
  const marks: Record<number, Record<string, Mark>> = {};
  const diffs: import('./_excelData').Diff[] = [];
  const summary: [string, string][] = [];
  for (const n of b.SheetNames) {
    const an = single ? a.SheetNames[0] : a.SheetNames.find((s) => lower(s) === lower(n));
    if (!an) { summary.push([n, 'only in the changed workbook']); X.utils.book_append_sheet(out, b.Sheets[n], n); continue; }
    const ca = E.sheetCells(X, a.Sheets[an]), cb = E.sheetCells(X, b.Sheets[n]);
    const key = String(ctx.opt.key ?? '').trim() ? D.findColumn(ctx.opt.key, D.columnNames(cb, true)) : null;
    const d = D.compareSheets(X, n, ca, cb, { key, formulas: ctx.opt.what === 'formulas' });
    const ws = E.cellsToSheet(X, d.cells);
    E.autoWidths(X, ws);
    X.utils.book_append_sheet(out, ws, n);
    marks[out.SheetNames.length - 1] = d.marks;
    diffs.push(...d.diffs);
    const c = (k: string) => d.diffs.filter((x) => x.kind === k).length;
    summary.push([n, d.diffs.length ? `${c('changed')} changed, ${c('added')} added, ${c('removed')} removed` : 'identical']);
  }
  if (!single) for (const n of a.SheetNames) if (!b.SheetNames.some((s) => lower(s) === lower(n))) summary.push([n, 'only in the original workbook']);
  const keyed = diffs.some((d) => d.row != null);
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: [{ label: 'Differing cells', value: String(diffs.length) }, ...summary.map(([label, value]) => ({ label, value }))] } },
    { title: 'Differences', output: { kind: 'table', filename: 'differences.csv', columns: ['Sheet', 'Cell', ...(keyed ? ['Row key'] : []), 'Change', 'Before', 'After'], rows: diffs.slice(0, 20000).map((d) => [d.sheet, d.cell, ...(keyed ? [d.row ?? ''] : []), d.kind, d.before, d.after]) } },
    { title: 'Highlighted workbook', output: { kind: 'files', files: [{ blob: await E.writeBook(X, out, { marks }), filename: `${baseName(fb.name)}-compared.xlsx` }] } },
  ] };
}

export async function runXlsxRemoveDuplicates(ctx: RunContext): Promise<Output> {
  const { f, E, X, wb } = await load(ctx);
  const D = await import('./_excelData');
  const name = E.findSheet(wb, ctx.opt.sheet), header = ctx.opt.header !== false;
  const cells = E.sheetCells(X, wb.Sheets[name]);
  const cols = String(ctx.opt.columns ?? '').trim() ? D.findColumns(ctx.opt.columns, D.columnNames(cells, header)) : [];
  const r = D.removeDuplicates(cells, cols, { header, ignoreCase: !!ctx.opt.ignoreCase, trim: ctx.opt.trim !== false, keep: ctx.opt.keep });
  const blob = await rewrite(X, E, wb, [name], () => r.cells, { header });
  const names = D.columnNames(cells, header);
  return result(blob, outName(f, '-unique'), [['Rows before', cells.length - (header ? 1 : 0)], ['Duplicates removed', r.removed.length], ['Rows after', r.cells.length - (header ? 1 : 0)]],
    [{ title: 'Removed rows', output: { kind: 'table', filename: 'removed-rows.csv', columns: ['Row', ...names], rows: r.removed.slice(0, 5000).map((n) => [n, ...names.map((_, i) => E.formatCell(X, cells[n - 1][i]))]) } }]);
}

export async function runXlsxClean(ctx: RunContext): Promise<Output> {
  const { f, E, X, wb } = await load(ctx);
  const D = await import('./_excelData');
  const names = ctx.opt.sheets === 'one' ? [E.findSheet(wb, ctx.opt.sheet)] : wb.SheetNames.slice();
  const total = { trimmed: 0, numbers: 0, dates: 0, rows: 0, columns: 0, invisible: 0 };
  const blob = await rewrite(X, E, wb, names, (cells) => {
    const r = D.cleanCells(X, cells, { trim: ctx.opt.trim !== false, invisible: ctx.opt.invisible !== false, numbers: ctx.opt.numbers !== false, dates: ctx.opt.dates, emptyRows: ctx.opt.emptyRows !== false, emptyColumns: ctx.opt.emptyColumns !== false, header: ctx.opt.header !== false });
    (Object.keys(total) as (keyof typeof total)[]).forEach((k) => { total[k] += r.stats[k]; });
    return r.cells;
  });
  return result(blob, outName(f, '-clean'), [['Sheets cleaned', names.length], ['Cells trimmed', total.trimmed], ['Cells with invisible characters fixed', total.invisible], ['Text turned into numbers', total.numbers], ['Text turned into dates', total.dates], ['Empty rows removed', total.rows], ['Empty columns removed', total.columns]]);
}

export async function runXlsxUnpivot(ctx: RunContext): Promise<Output> {
  const { f, E, X, wb } = await load(ctx);
  const D = await import('./_excelData');
  const name = E.findSheet(wb, ctx.opt.sheet);
  const cells = E.sheetCells(X, wb.Sheets[name]);
  const ids = D.findColumns(String(ctx.opt.ids || '1'), D.columnNames(cells, true));
  const long = D.unpivot(cells, ids, { variable: ctx.opt.variable, value: ctx.opt.value, skipEmpty: ctx.opt.skipEmpty !== false });
  const out = X.utils.book_new(); const ws = E.cellsToSheet(X, long); E.autoWidths(X, ws); E.setFilter(X, ws);
  X.utils.book_append_sheet(out, ws, E.sheetName(`${name} long`));
  return result(await E.writeBook(X, out, { header: true, freeze: true }), outName(f, '-unpivot'), [['Rows before', Math.max(0, cells.length - 1)], ['Rows after', long.length - 1], ['Columns turned into rows', D.widthOf(cells) - ids.length]]);
}

export async function runXlsxPivot(ctx: RunContext): Promise<Output> {
  if (!ctx.files.file?.[0]) throw new Idle('Choose a spreadsheet to begin');
  if (!String(ctx.opt.rows ?? '').trim() || !String(ctx.opt.values ?? '').trim()) throw new Idle('Enter the row fields and the value field');
  const { f, E, X, wb } = await load(ctx);
  const D = await import('./_excelData');
  const name = E.findSheet(wb, ctx.opt.sheet);
  const cells = E.sheetCells(X, wb.Sheets[name]);
  const cols = D.columnNames(cells, true);
  const table = D.pivot(X, cells, D.findColumns(ctx.opt.rows, cols), String(ctx.opt.columns ?? '').trim() ? D.findColumn(ctx.opt.columns, cols) : null, D.findColumn(ctx.opt.values, cols), ctx.opt.agg, ctx.opt.totals !== false);
  const out = X.utils.book_new(); const ws = E.cellsToSheet(X, table); E.autoWidths(X, ws);
  X.utils.book_append_sheet(out, ws, 'Pivot');
  const blob = await E.writeBook(X, out, { header: true, freeze: true });
  return { kind: 'multi', parts: [
    { title: 'Result', output: { kind: 'table', filename: 'pivot.csv', columns: table[0].map((c) => E.formatCell(X, c)), rows: table.slice(1).map((r) => table[0].map((_, i) => (r[i]?.t === 'n' && !E.isDateCell(X, r[i]) ? (r[i]!.v as number) : E.formatCell(X, r[i])))) } },
    { title: 'Workbook', output: { kind: 'files', files: [{ blob, filename: outName(f, '-pivot') }] } }] };
}

export async function runXlsxTranspose(ctx: RunContext): Promise<Output> {
  const { f, E, X, wb } = await load(ctx);
  const D = await import('./_excelData');
  const name = E.findSheet(wb, ctx.opt.sheet);
  const before = E.sheetCells(X, wb.Sheets[name]);
  if (before.length > 16384) throw new Error(`This sheet has ${before.length} rows; a sheet can have at most 16,384 columns, so it cannot be transposed.`);
  const blob = await rewrite(X, E, wb, [name], (cells) => D.transpose(cells));
  return result(blob, outName(f, '-transposed'), [['Before', `${before.length} rows x ${D.widthOf(before)} columns`], ['After', `${D.widthOf(before)} rows x ${before.length} columns`]]);
}

export async function runXlsxFindReplace(ctx: RunContext): Promise<Output> {
  if (!ctx.files.file?.[0]) throw new Idle('Choose a workbook to begin');
  if (!ctx.opt.find) throw new Idle('Enter the text to find');
  const { f, O, zip, P } = await loadPkg(ctx);
  const r = await P.findReplace(zip, { find: ctx.opt.find, replace: ctx.opt.replace ?? '', regex: !!ctx.opt.regex, matchCase: !!ctx.opt.matchCase, wholeCell: !!ctx.opt.wholeCell, formulas: !!ctx.opt.formulas });
  return result(await O.savePackage(zip, 'xlsx'), xlsxName(f, '-replaced'), [['Distinct texts changed', r.strings], ['Replacements in text', r.replacements], ['Replacements in formulas', r.formulas]],
    [{ title: 'Changes', output: { kind: 'table', columns: ['Before', 'After'], rows: r.samples } }]);
}

export async function runXlsxAudit(ctx: RunContext): Promise<Output> {
  const { f, zip, P } = await loadPkg(ctx);
  const E = await import('./_excel');
  const X = await E.loadXlsx();
  const wb = await E.readBook(X, f);
  const formulas: (string | number)[][] = [];
  let count = 0;
  for (const n of wb.SheetNames) {
    const ws = wb.Sheets[n];
    for (const ref of Object.keys(ws)) { if (ref[0] === '!') continue; const c = ws[ref] as import('./_excel').Cell; if (!c.f) continue; count++; if (formulas.length < 10000) formulas.push([n, ref, `=${c.f}`, E.formatCell(X, c)]); }
  }
  const parts = await P.sheetParts(zip);
  const hidden = parts.filter((p) => p.state !== 'visible');
  const links = await P.externalLinks(zip), validations = await P.listValidations(zip);
  const names = (wb.Workbook?.Names ?? []).map((n) => [n.Name, n.Ref ?? '', n.Sheet != null ? wb.SheetNames[n.Sheet] ?? '' : 'Workbook', (n as { Hidden?: boolean }).Hidden ? 'yes' : '']);
  const protectedSheets: string[] = [];
  for (const p of parts) { const xml = await zip.file(p.path)?.async('string'); if (xml && /<sheetProtection\b/.test(xml)) protectedSheets.push(p.name); }
  const macros = Object.keys(zip.files).some((p) => /vbaProject\.bin$/i.test(p));
  return { kind: 'multi', parts: [
    { title: 'Summary', output: kv([['Sheets', parts.length], ['Hidden sheets', hidden.length ? hidden.map((h) => `${h.name} (${h.state})`).join(', ') : 'none'], ['Formulas', count], ['Named ranges', names.length], ['External links', links.length], ['Data-validation rules', validations.length], ['Protected sheets', protectedSheets.join(', ') || 'none'], ['Macros (VBA project)', macros ? 'PRESENT: this file contains macros' : 'none']]) },
    { title: 'Formulas', output: { kind: 'table', filename: 'formulas.csv', columns: ['Sheet', 'Cell', 'Formula', 'Last value'], rows: formulas } },
    { title: 'Named ranges', output: { kind: 'table', filename: 'names.csv', columns: ['Name', 'Refers to', 'Scope', 'Hidden'], rows: names } },
    { title: 'External links', output: { kind: 'table', filename: 'links.csv', columns: ['Found in', 'Kind', 'Target'], rows: links.map((l) => [l.part, l.kind, l.target]) } },
    { title: 'Sheets', output: { kind: 'table', columns: ['Sheet', 'State', 'Kind'], rows: parts.map((p) => [p.name, p.state, p.kind]) } },
    { title: 'Data validation', output: { kind: 'table', filename: 'validations.csv', columns: ['Sheet', 'Range', 'Type', 'Rule', 'Messages'], rows: validations.map((v) => [v.sheet, v.range, v.type, v.rule, v.message]) } },
  ] };
}

export async function runXlsxFormulasToValues(ctx: RunContext): Promise<Output> {
  const { f, O, zip, P } = await loadPkg(ctx);
  const want = String(ctx.opt.sheet ?? '').trim();
  const all = await P.sheetParts(zip);
  if (want && !all.some((s) => s.name === want)) throw new Error(`There is no sheet "${want}". This workbook has: ${all.map((s) => s.name).join(', ')}.`);
  const r = await P.formulasToValues(zip, want ? [want] : undefined);
  const total = r.reduce((a, b) => a + b.formulas, 0);
  return result(await O.savePackage(zip, 'xlsx'), xlsxName(f, '-values'), [['Formulas converted', total], ['Formula cells that had no stored value', r.reduce((a, b) => a + b.noValue, 0)], ...r.filter((s) => s.formulas).map((s): [string, string] => [s.sheet, `${s.formulas} formulas`])]);
}

export async function runXlsxUnprotect(ctx: RunContext): Promise<Output> {
  const { f, O, zip, P } = await loadPkg(ctx);
  const r = await P.unprotect(zip);
  const nothing = !r.sheets.length && !r.workbook && !r.readOnly;
  return result(await O.savePackage(zip, 'xlsx'), xlsxName(f, '-unprotected'), [['Result', nothing ? 'This workbook had no protection to remove' : 'Protection removed'], ['Sheets unprotected', r.sheets.join(', ') || 'none'], ['Workbook structure protection', r.workbook ? 'removed' : 'was not set'], ['Password-protected ranges removed', r.ranges], ['Read-only recommendation', r.readOnly ? 'removed' : 'was not set']]);
}

export async function runOfficeRemoveOpenPassword(ctx: RunContext): Promise<Output> {
  const f = ctx.files.file?.[0];
  if (!f) throw new Idle('Choose a password-protected file');
  if (!ctx.opt.password) throw new Idle('Enter the password');
  const form = new FormData();
  form.append('file', f, f.name); form.append('password', String(ctx.opt.password));
  const blob = await ctx.api.blob('/studio/office/decrypt', form, ctx.signal);
  return { kind: 'files', files: [{ blob, filename: f.name.replace(/(\.[^.]+)$/, '-unlocked$1') }] };
}

export async function runXlsxProperties(ctx: RunContext): Promise<Output> {
  const { f, O, zip, P } = await loadPkg(ctx);
  const props = await O.readProps(zip);
  const parts = await P.sheetParts(zip);
  const rows: [string, string][] = [['Title', props.title], ['Subject', props.subject], ['Author', props.creator], ['Last modified by', props.lastModifiedBy], ['Created', props.created], ['Modified', props.modified], ['Keywords', props.keywords], ['Comments', props.description], ['Category', props.category], ['Company', props.company], ['Manager', props.manager], ['Application', [props.application, props.appVersion].filter(Boolean).join(' ')], ['Sheets', parts.map((p) => p.name).join(', ')]];
  if (ctx.opt.action !== 'remove') return kv(rows.map(([k, v]) => [k, v || '-']));
  const removed = await O.scrubProps(zip);
  let authors = 0, paths = 0;
  for (const path of Object.keys(zip.files)) {
    if (/^xl\/comments\d*\.xml$/.test(path) || /^xl\/threadedComments\//.test(path) || /^xl\/persons\//.test(path)) {
      const xml = await zip.file(path)!.async('string');
      const next = xml.replace(/<author>([^<]*)<\/author>/g, (m, a) => { if (a && a !== 'Author') authors++; return '<author>Author</author>'; }).replace(/(<person\b[^>]*displayName=")[^"]*"/g, (_m, a) => { authors++; return `${a}Author"`; }).replace(/(userId|providerId)="[^"]*"/g, '$1=""');
      if (next !== xml) zip.file(path, next);
    }
  }
  const wbXml = await zip.file('xl/workbook.xml')!.async('string');
  const cleaned = wbXml.replace(/<mc:AlternateContent\b[^>]*>(?:(?!<\/mc:AlternateContent>)[\s\S])*?absPath[\s\S]*?<\/mc:AlternateContent>/g, () => { paths++; return ''; }).replace(/<x15ac:absPath\b[^>]*\/>/g, () => { paths++; return ''; });
  if (cleaned !== wbXml) zip.file('xl/workbook.xml', cleaned);
  return result(await O.savePackage(zip, 'xlsx'), xlsxName(f, '-clean'), [['Properties cleared', removed.join(', ') || 'none held a value'], ['Comment authors replaced', authors], ['Saved file path removed', paths ? 'yes' : 'none stored']],
    [{ title: 'Before', output: kv(rows.map(([k, v]) => [k, v || '-'])) }]);
}
