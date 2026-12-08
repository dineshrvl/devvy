import { defineTool, Idle, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { ACCEPT, safeName } from './_ooxml';
import { baseName, type Cells, type Mark, type WorkBook, type XLSXT } from './_excel';

const BOOK = { id: 'file', kind: 'file' as const, accept: ACCEPT.sheet, label: 'Spreadsheet (.xlsx, .xls, .ods, .csv)' };
const XLSX_ONLY = { id: 'file', kind: 'file' as const, accept: ACCEPT.xlsx, label: 'Excel workbook (.xlsx, .xlsm)' };
const SHEET: OptionSpec = { id: 'sheet', label: 'Sheet', kind: 'text', default: '', placeholder: 'first sheet', help: 'The name on the sheet tab, or its position counting from 1. Leave empty for the first sheet.' };
const HEADER: OptionSpec = { id: 'header', label: 'First row holds column names', kind: 'toggle', default: true };
const VALUES_NOTE = 'The result is a new workbook built from the cell values: numbers, dates, text, number formats and column widths are kept, and formulas in sheets that are not changed are kept. Cell colours, fonts, borders, charts, pictures and conditional formatting are not carried over. To change a workbook and keep all of that, edit it in SheetVue.';
const PKG_NOTE = 'The change is made inside the original file, so everything else (styles, charts, pictures, formulas, macros) stays exactly as it was. Only .xlsx and .xlsm files are accepted; save an .xls or .ods file as .xlsx first.';
const COLUMN_HELP = 'Give a column by its header text, its letter (A, B, AA) or its number counting from 1.';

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

export default defineTool({
  id: 'excel-tools', name: 'Excel Tools', category: 'office', icon: 'TableProperties', usesBackendWhenAvailable: true,
  description: 'Merge, split, combine and compare workbooks, remove duplicates, clean data, pivot and unpivot, find and replace, audit formulas and links, turn formulas into values, remove protection and metadata.',
  keywords: ['excel', 'xlsx', 'spreadsheet', 'workbook', 'merge', 'split', 'compare', 'duplicates', 'clean', 'pivot', 'unpivot', 'transpose', 'protection', 'password', 'metadata'],
  modes: [
    { id: 'xlsx-merge', name: 'Merge workbooks', description: 'Put the sheets of several files into one workbook, or stack their rows into one table.', keywords: ['combine excel files', 'append', 'consolidate', 'merge csv', 'stack'],
      inputs: [{ id: 'files', kind: 'file', accept: ACCEPT.sheet, multiple: true, label: 'Spreadsheets to merge', hint: 'Files are taken in the order listed.' }],
      options: [
        { id: 'how', label: 'Merge as', kind: 'select', default: 'sheets', choices: [{ value: 'sheets', label: 'Sheets side by side in one workbook' }, { value: 'append', label: 'Rows appended into one sheet' }] },
        { id: 'which', label: 'Take from each file', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'Every sheet' }, { value: 'first', label: 'Only the first sheet' }] },
        { ...HEADER, showIf: (o) => o.how === 'append', help: 'On: columns are matched by their header text, so files with columns in a different order, or with extra columns, line up correctly. Off: columns are matched by position.' },
        { id: 'source', label: 'Add a column naming the source file', kind: 'toggle', default: true, showIf: (o) => o.how === 'append' }],
      help: {
        summary: 'Joins several spreadsheets. Sheets side by side copies every sheet into one workbook. Rows appended stacks the rows of all files into a single table, which is what you want for monthly exports that share the same columns.',
        steps: ['Add the files (.xlsx, .xls, .ods, .csv or .tsv, mixed freely).', 'Choose how to merge. For Rows appended, leave the header option on when the files have a header row.', 'Download the merged workbook. The Summary tab lists what came from each file.'],
        example: { input: 'jan.csv with Name,Total and feb.csv with Total,Name,Region', output: 'One sheet with Source file | Name | Total | Region; January rows have an empty Region.' },
        notes: ['Header matching ignores upper and lower case and spaces around the name. Empty rows are skipped.', 'With sheets side by side, a sheet name already in use gets the file name in front, cut to Excel\'s 31 characters.', VALUES_NOTE],
      },
      run: async (ctx) => {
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
      } },
    { id: 'xlsx-split', name: 'Split a sheet', description: 'Split one sheet into several files or sheets, by the values in a column or every N rows.', keywords: ['split excel', 'split by column', 'split rows', 'one file per value', 'chunk'],
      inputs: [BOOK],
      options: [SHEET, HEADER,
        { id: 'by', label: 'Split by', kind: 'select', default: 'column', choices: [{ value: 'column', label: 'Each distinct value in a column' }, { value: 'rows', label: 'A fixed number of rows' }, { value: 'sheets', label: 'Each sheet of the workbook into its own file' }] },
        { id: 'column', label: 'Column', kind: 'text', default: '', placeholder: 'Region or C', showIf: (o) => o.by === 'column', help: COLUMN_HELP },
        { id: 'rows', label: 'Rows per part', kind: 'number', default: 1000, min: 1, showIf: (o) => o.by === 'rows' },
        { id: 'out', label: 'Write parts as', kind: 'select', default: 'files', showIf: (o) => o.by !== 'sheets', choices: [{ value: 'files', label: 'Separate .xlsx files' }, { value: 'sheets', label: 'Sheets of one workbook' }, { value: 'csv', label: 'Separate .csv files' }] }],
      help: {
        summary: 'Breaks a large sheet into parts: one part for each distinct value of a column (one file per region, per customer, per month), or parts of a fixed number of rows. It can also save every sheet of a workbook as its own file.',
        steps: ['Choose the file and, if it is not the first sheet, name the sheet.', 'For a split by column, type the column\'s header text or letter.', 'Run. Each part repeats the header row. Use the zip button to download all parts at once.'],
        notes: ['Parts are named after the column value; characters that are not allowed in file names are replaced. Rows with an empty value go to a part called (blank).', 'A split by column into sheets is limited by Excel\'s 31-character sheet names; values that are longer are cut and numbered.', VALUES_NOTE],
      },
      run: async (ctx) => {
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
      } },
    { id: 'xlsx-combine-sheets', name: 'Combine sheets into one', description: 'Stack every sheet of a workbook into a single sheet, matching columns by header.', keywords: ['consolidate sheets', 'merge tabs', 'append sheets', 'stack sheets'],
      inputs: [BOOK],
      options: [{ ...HEADER, help: 'On: columns are matched by header text across sheets. Off: by position.' },
        { id: 'source', label: 'Add a column with the sheet name', kind: 'toggle', default: true },
        { id: 'hidden', label: 'Include hidden sheets', kind: 'toggle', default: false }],
      help: {
        summary: 'Turns a workbook with one sheet per month, region or person into a single table, with a column that says which sheet each row came from.',
        notes: ['Columns are matched by header text, ignoring case. A column that exists in only some sheets is left empty for the others.', VALUES_NOTE],
      },
      run: async (ctx) => {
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
      } },
    { id: 'xlsx-compare', name: 'Compare two workbooks', description: 'Cell-level differences per sheet, as a table and as a workbook with the changes highlighted.', keywords: ['diff excel', 'spreadsheet diff', 'what changed', 'compare versions', 'compare csv'],
      inputs: [{ id: 'a', kind: 'file', accept: ACCEPT.sheet, label: 'Original (before)' }, { id: 'b', kind: 'file', accept: ACCEPT.sheet, label: 'Changed (after)' }],
      options: [
        { id: 'key', label: 'Match rows by column', kind: 'text', secret: false, default: '', placeholder: 'by position', help: `Leave empty to compare cell by cell in place (A1 with A1). Enter a column that identifies each row, such as an ID, and rows are matched by that value instead, so inserted, deleted or re-sorted rows are reported as such rather than as hundreds of changed cells. ${COLUMN_HELP}` },
        { id: 'what', label: 'Compare', kind: 'select', default: 'values', choices: [{ value: 'values', label: 'Values' }, { value: 'formulas', label: 'Formulas where a cell has one, values elsewhere' }] }],
      help: {
        summary: 'Shows what differs between two versions of a workbook. Sheets are paired by name. You get a count per sheet, a table of every differing cell with its old and new value, and a copy of the newer workbook with the differences coloured.',
        steps: ['Choose the original file and the changed file.', 'If rows may have been inserted, deleted or sorted, enter the column that identifies a row (for example ID) in Match rows by column.', 'Read the Differences tab, or download the highlighted workbook: yellow is changed, green is added, red is removed (the old value is written back into the cell so you can see it).'],
        notes: ['Numbers are equal when they match to nine significant digits, so tiny floating-point noise is not reported. Text is compared exactly, including case and spaces.', 'Formatting changes (colours, fonts, widths) are not compared, only cell content.', 'With a key column, rows that exist only in the original are listed at the bottom of the highlighted sheet in red. Rows with a repeated key are matched once, in order.', 'A sheet that exists in only one file is reported in the summary and not compared cell by cell.', 'The highlighted workbook carries values only, not the original formatting.'],
      },
      run: async (ctx) => {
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
      } },
    { id: 'xlsx-remove-duplicates', name: 'Remove duplicate rows', description: 'Drop rows that repeat, judged on all columns or on the ones you name.', keywords: ['dedupe', 'unique rows', 'distinct', 'duplicate rows'],
      inputs: [BOOK],
      options: [SHEET, HEADER,
        { id: 'columns', label: 'Compare only these columns', kind: 'text', default: '', placeholder: 'all columns', help: `A comma-separated list, for example Email, Phone. Two rows are duplicates when they match in every listed column. ${COLUMN_HELP}` },
        { id: 'ignoreCase', label: 'Ignore upper and lower case', kind: 'toggle', default: false },
        { id: 'trim', label: 'Ignore spaces around values', kind: 'toggle', default: true },
        { id: 'keep', label: 'Keep', kind: 'select', default: 'first', choices: [{ value: 'first', label: 'The first of each set' }, { value: 'last', label: 'The last of each set' }] }],
      help: {
        summary: 'Removes repeated rows from a sheet, like Excel\'s Remove Duplicates, and also lists which rows were removed so you can check them.',
        example: { input: 'Email column with a@x.com, A@x.com, b@x.com and Ignore case on', output: 'Rows 2 and 4 kept; row 3 removed.' },
        notes: ['Row numbers in the Removed rows tab are the row numbers of the original sheet.', VALUES_NOTE],
      },
      run: async (ctx) => {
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
      } },
    { id: 'xlsx-clean', name: 'Clean data', description: 'Trim spaces, turn numbers and dates stored as text into real ones, and remove empty rows and columns.', keywords: ['trim', 'numbers stored as text', 'fix dates', 'empty rows', 'blank columns', 'non-breaking space', 'tidy'],
      inputs: [BOOK],
      options: [
        { id: 'sheets', label: 'Sheets', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'All sheets' }, { value: 'one', label: 'One sheet' }] }, { ...SHEET, showIf: (o) => o.sheets === 'one' }, HEADER,
        { id: 'trim', label: 'Trim spaces and collapse repeated spaces', kind: 'toggle', default: true },
        { id: 'invisible', label: 'Remove invisible characters', kind: 'toggle', default: true, help: 'Zero-width spaces, soft hyphens and control characters are removed, and non-breaking spaces become ordinary spaces. These often arrive with data copied from web pages and stop lookups from matching.' },
        { id: 'numbers', label: 'Turn numbers stored as text into numbers', kind: 'toggle', default: true, help: 'Text such as 1234.5, 1,234.50 or 12% becomes a number. Text with leading zeros (007) or more than 15 digits is left alone so codes and card numbers are not damaged.' },
        { id: 'dates', label: 'Turn date text into dates', kind: 'select', default: 'iso', choices: [{ value: 'off', label: 'No' }, { value: 'iso', label: 'Only 2024-03-31 style' }, { value: 'dmy', label: 'Also 31/03/2024 (day first)' }, { value: 'mdy', label: 'Also 03/31/2024 (month first)' }], help: 'Converted dates are shown as yyyy-mm-dd so every date in the column looks the same.' },
        { id: 'emptyRows', label: 'Remove empty rows', kind: 'toggle', default: true }, { id: 'emptyColumns', label: 'Remove empty columns', kind: 'toggle', default: true }],
      help: {
        summary: 'Fixes the usual problems in exported or hand-typed data in one pass, and reports how many cells each fix touched.',
        example: { input: '"  Ada  Lovelace " | "1,234.50" | "2024-03-31" (all text)', output: '"Ada Lovelace" | 1234.5 (number) | 31 March 2024 (date)' },
        notes: ['The header row is never converted to numbers or dates.', 'Cells that already hold real numbers or dates are not touched. Formulas are kept.', VALUES_NOTE],
      },
      run: async (ctx) => {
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
      } },
    { id: 'xlsx-unpivot', name: 'Unpivot (wide to long)', description: 'Turn columns such as Jan, Feb, Mar into rows of name and value.', keywords: ['melt', 'wide to long', 'normalise', 'columns to rows', 'tidy data'],
      inputs: [BOOK],
      options: [SHEET,
        { id: 'ids', label: 'Columns to keep as they are', kind: 'text', default: '1', placeholder: 'Product, Region', help: `The columns that identify a row. Every other column is turned into rows. Comma-separated. ${COLUMN_HELP}` },
        { id: 'variable', label: 'Name for the new name column', kind: 'text', default: 'Attribute' }, { id: 'value', label: 'Name for the new value column', kind: 'text', default: 'Value' },
        { id: 'skipEmpty', label: 'Skip empty cells', kind: 'toggle', default: true }],
      help: {
        summary: 'Reshapes a cross-tab into a list: each value cell becomes its own row with the column heading beside it. Databases, pivot tables and charts want data in this long form.',
        example: { input: 'Product | Jan | Feb\nPen | 10 | 12', output: 'Product | Attribute | Value\nPen | Jan | 10\nPen | Feb | 12' },
        notes: ['The first row must hold the column names.', VALUES_NOTE],
      },
      run: async (ctx) => {
        const { f, E, X, wb } = await load(ctx);
        const D = await import('./_excelData');
        const name = E.findSheet(wb, ctx.opt.sheet);
        const cells = E.sheetCells(X, wb.Sheets[name]);
        const ids = D.findColumns(String(ctx.opt.ids || '1'), D.columnNames(cells, true));
        const long = D.unpivot(cells, ids, { variable: ctx.opt.variable, value: ctx.opt.value, skipEmpty: ctx.opt.skipEmpty !== false });
        const out = X.utils.book_new(); const ws = E.cellsToSheet(X, long); E.autoWidths(X, ws); E.setFilter(X, ws);
        X.utils.book_append_sheet(out, ws, E.sheetName(`${name} long`));
        return result(await E.writeBook(X, out, { header: true, freeze: true }), outName(f, '-unpivot'), [['Rows before', Math.max(0, cells.length - 1)], ['Rows after', long.length - 1], ['Columns turned into rows', D.widthOf(cells) - ids.length]]);
      } },
    { id: 'xlsx-pivot', name: 'Pivot (summarise)', description: 'Summarise a table by one or more fields, with an optional column field, like a pivot table.', keywords: ['pivot table', 'group by', 'summarise', 'cross tab', 'long to wide', 'aggregate', 'subtotal'],
      inputs: [BOOK],
      options: [SHEET,
        { id: 'rows', label: 'Row fields', kind: 'text', default: '', placeholder: 'Region, Product', help: `One row is made for each distinct combination of these columns. Comma-separated. ${COLUMN_HELP}` },
        { id: 'columns', label: 'Column field (optional)', kind: 'text', default: '', placeholder: 'Month', help: 'Each distinct value of this column becomes a column of the result.' },
        { id: 'values', label: 'Value field', kind: 'text', default: '', placeholder: 'Amount' },
        { id: 'agg', label: 'Summarise by', kind: 'select', default: 'sum', choices: [{ value: 'sum', label: 'Sum' }, { value: 'count', label: 'Count of non-empty cells' }, { value: 'average', label: 'Average' }, { value: 'min', label: 'Smallest' }, { value: 'max', label: 'Largest' }, { value: 'distinct', label: 'Count of distinct values' }, { value: 'first', label: 'First value (reshape without summarising)' }] },
        { id: 'totals', label: 'Add totals', kind: 'toggle', default: true }],
      help: {
        summary: 'Builds a summary table from a list: group the rows by one or more fields, optionally spread a second field across the columns, and total a value field. The result is plain values, so it can be sent on or loaded anywhere.',
        steps: ['Choose the file. The first row must hold the column names.', 'Enter the row fields and the value field. Add a column field for a cross-tab.', 'Pick how to summarise and run.'],
        example: { input: 'Region | Month | Amount\nNorth | Jan | 10\nNorth | Feb | 5\nSouth | Jan | 7', output: 'Region | Jan | Feb | Total\nNorth | 10 | 5 | 15\nSouth | 7 |  | 7\nTotal | 17 | 5 | 22' },
        notes: ['Sum, average, smallest and largest use number cells only; text in the value field is ignored by them.', 'Rows and columns appear in the order their values are first seen. Sort the source first for a different order.', 'This writes static values. For a pivot table that updates when the data changes, use the pivot table in SheetVue or Excel.'],
      },
      run: async (ctx) => {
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
      } },
    { id: 'xlsx-transpose', name: 'Transpose', description: 'Swap rows and columns of a sheet.', keywords: ['rotate', 'flip rows and columns', 'rows to columns'],
      inputs: [BOOK], options: [SHEET],
      help: { summary: 'Turns rows into columns and columns into rows, so the first row becomes the first column.', notes: ['Formulas are replaced by their values, because their cell references would point to the wrong cells after the swap. Merged cells are unmerged.', 'A sheet may have at most 16,384 columns, so a sheet with more rows than that cannot be transposed.', VALUES_NOTE] },
      run: async (ctx) => {
        const { f, E, X, wb } = await load(ctx);
        const D = await import('./_excelData');
        const name = E.findSheet(wb, ctx.opt.sheet);
        const before = E.sheetCells(X, wb.Sheets[name]);
        if (before.length > 16384) throw new Error(`This sheet has ${before.length} rows; a sheet can have at most 16,384 columns, so it cannot be transposed.`);
        const blob = await rewrite(X, E, wb, [name], (cells) => D.transpose(cells));
        return result(blob, outName(f, '-transposed'), [['Before', `${before.length} rows x ${D.widthOf(before)} columns`], ['After', `${D.widthOf(before)} rows x ${before.length} columns`]]);
      } },
    { id: 'xlsx-find-replace', name: 'Find and replace across sheets', description: 'Replace text in every sheet of a workbook at once, with plain text or a regular expression.', keywords: ['search and replace', 'bulk replace', 'regex', 'rename in workbook'],
      inputs: [XLSX_ONLY],
      options: [
        { id: 'find', label: 'Find', kind: 'text', default: '' }, { id: 'replace', label: 'Replace with', kind: 'text', default: '' },
        { id: 'regex', label: 'Regular expression', kind: 'toggle', default: false, help: 'Treat Find as a JavaScript regular expression. In Replace with, $1 and $2 insert captured groups.' },
        { id: 'matchCase', label: 'Match case', kind: 'toggle', default: false },
        { id: 'wholeCell', label: 'Match the whole cell only', kind: 'toggle', default: false },
        { id: 'formulas', label: 'Also inside formulas', kind: 'toggle', default: false, help: 'Replaces within formula text too, for example to point formulas at a renamed sheet. Stored results are not recalculated here; Excel recalculates when the file is opened.' }],
      help: {
        summary: 'Replaces text in all sheets of a workbook in one go and tells you how many cells changed. Formatting, charts and everything else in the file are left untouched.',
        steps: ['Choose the workbook and type what to find and what to put in its place.', 'Run, then check the Changes tab, which shows the first 50 values before and after.', 'Download the workbook.'],
        example: { input: 'Find: Ltd\\.?$   Replace: Limited   (Regular expression on)', output: '"Acme Ltd." becomes "Acme Limited"' },
        notes: ['Text cells are searched in every sheet, including hidden ones. Numbers and dates are not text and are not changed; nor are sheet names, comments, headers and footers or text in charts and shapes.', 'Cells that share the same text are stored once in an .xlsx, so the count is of distinct texts changed, which can be lower than the number of cells you see change.', 'Inside a cell with mixed formatting (part bold, say), a match within one formatted part keeps the formatting. A match that spans parts takes the formatting of the part where it starts.', PKG_NOTE],
      },
      run: async (ctx) => {
        if (!ctx.files.file?.[0]) throw new Idle('Choose a workbook to begin');
        if (!ctx.opt.find) throw new Idle('Enter the text to find');
        const { f, O, zip, P } = await loadPkg(ctx);
        const r = await P.findReplace(zip, { find: ctx.opt.find, replace: ctx.opt.replace ?? '', regex: !!ctx.opt.regex, matchCase: !!ctx.opt.matchCase, wholeCell: !!ctx.opt.wholeCell, formulas: !!ctx.opt.formulas });
        return result(await O.savePackage(zip, 'xlsx'), xlsxName(f, '-replaced'), [['Distinct texts changed', r.strings], ['Replacements in text', r.replacements], ['Replacements in formulas', r.formulas]],
          [{ title: 'Changes', output: { kind: 'table', columns: ['Before', 'After'], rows: r.samples } }]);
      } },
    { id: 'xlsx-audit', name: 'List formulas, names, links and hidden parts', description: 'Every formula, named range, external link, hidden sheet and data-validation rule in a workbook.', keywords: ['audit', 'list formulas', 'named ranges', 'defined names', 'external links', 'hidden sheets', 'very hidden', 'data validation', 'inspect workbook'],
      inputs: [XLSX_ONLY],
      help: {
        summary: 'Lays out what is inside a workbook besides the visible values: all formulas, the defined names, links to other files or the web, sheets that are hidden, and the data-validation rules. Use it before sharing a file or when taking over someone else\'s workbook.',
        notes: ['Hidden sheets come in two kinds. "hidden" can be shown again from the sheet tab menu in Excel. "veryHidden" does not appear in that menu at all and can only be shown from the VBA editor or a tool such as this one.', 'External links are relationships to things outside the file: other workbooks used in formulas, hyperlinks, linked pictures and data connections. They can reveal file paths and server names.', 'The formula list shows at most 10,000 formulas; the Summary tab gives the full count. Nothing in the file is changed.'],
      },
      run: async (ctx) => {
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
      } },
    { id: 'xlsx-formulas-to-values', name: 'Convert formulas to values', description: 'Replace every formula with its last calculated result, keeping all formatting.', keywords: ['paste values', 'remove formulas', 'flatten formulas', 'static values', 'freeze values'],
      inputs: [XLSX_ONLY],
      options: [{ id: 'sheet', label: 'Only this sheet', kind: 'text', default: '', placeholder: 'all sheets', help: 'The exact name on the sheet tab. Leave empty to convert every sheet.' }],
      help: {
        summary: 'Makes a copy of the workbook in which each formula cell holds the number or text it last showed. Use it to send results without the workings, to break links to other workbooks, or to stop values changing.',
        notes: ['The values are the results stored in the file when it was last saved in Excel. This tool does not recalculate. A file written by a program that does not store results has formula cells with no value; those become empty and are counted in the summary.', 'Defined names, data validation and conditional-formatting rules that contain formulas are left in place.', PKG_NOTE],
      },
      run: async (ctx) => {
        const { f, O, zip, P } = await loadPkg(ctx);
        const want = String(ctx.opt.sheet ?? '').trim();
        const all = await P.sheetParts(zip);
        if (want && !all.some((s) => s.name === want)) throw new Error(`There is no sheet "${want}". This workbook has: ${all.map((s) => s.name).join(', ')}.`);
        const r = await P.formulasToValues(zip, want ? [want] : undefined);
        const total = r.reduce((a, b) => a + b.formulas, 0);
        return result(await O.savePackage(zip, 'xlsx'), xlsxName(f, '-values'), [['Formulas converted', total], ['Formula cells that had no stored value', r.reduce((a, b) => a + b.noValue, 0)], ...r.filter((s) => s.formulas).map((s): [string, string] => [s.sheet, `${s.formulas} formulas`])]);
      } },
    { id: 'xlsx-unprotect', name: 'Remove sheet protection', description: 'Remove editing restrictions (sheet and workbook-structure protection) from a workbook you own.', keywords: ['unprotect sheet', 'unlock cells', 'forgot sheet password', 'workbook structure', 'read-only recommended'],
      inputs: [XLSX_ONLY],
      help: {
        summary: 'Removes editing restrictions from a workbook: "Protect Sheet" (locked cells), "Protect Workbook" (locked structure, so sheets cannot be added, renamed or unhidden), ranges that need a password to edit, and the "read-only recommended" prompt. Use it on your own files when the protection password is lost.',
        notes: [
          'This removes editing restrictions, not a file-open password. Sheet protection does not encrypt anything: the file can already be opened and read by anyone, and the restriction is only a flag inside it, which is why it can be removed without the password. A workbook that asks for a password before it opens is encrypted and is a different matter: use Remove file-open password, which needs the password.',
          'Only use this on workbooks you own or are allowed to change.',
          PKG_NOTE,
        ],
      },
      run: async (ctx) => {
        const { f, O, zip, P } = await loadPkg(ctx);
        const r = await P.unprotect(zip);
        const nothing = !r.sheets.length && !r.workbook && !r.readOnly;
        return result(await O.savePackage(zip, 'xlsx'), xlsxName(f, '-unprotected'), [['Result', nothing ? 'This workbook had no protection to remove' : 'Protection removed'], ['Sheets unprotected', r.sheets.join(', ') || 'none'], ['Workbook structure protection', r.workbook ? 'removed' : 'was not set'], ['Password-protected ranges removed', r.ranges], ['Read-only recommendation', r.readOnly ? 'removed' : 'was not set']]);
      } },
    { id: 'office-remove-open-password', name: 'Remove file-open password', runsOn: 'backend', description: 'Decrypt a password-protected Excel, Word or PowerPoint file when you know the password.', keywords: ['decrypt excel', 'remove password', 'unlock workbook', 'password to open', 'encrypted xlsx', 'encrypted docx'],
      inputs: [{ id: 'file', kind: 'file', accept: ACCEPT.office, label: 'Password-protected file (.xlsx, .docx, .pptx)' }],
      options: [{ id: 'password', label: 'Password', kind: 'text', default: '', help: 'The password that opens the file. It is sent with the file to the Devvy backend on this computer and is not stored.' }],
      help: {
        summary: 'Takes a workbook, document or presentation that asks for a password when opened and saves a copy that opens without one. You must know the password: the file is truly encrypted and cannot be opened without it.',
        steps: ['Choose the file and type its password.', 'Run. The decrypted copy is checked to be a valid Office file before it is returned.'],
        notes: [
          'This runs on the Devvy backend, which must be running. The file and the password are sent to it; nothing is kept after the response.',
          'Supported: the standard encryption of Office 2010 and later ("agile" encryption, AES) and of Office 2007 ("standard" encryption, AES-128). The older binary formats (.xls, .doc, .ppt) are not supported.',
          'Setting a file-open password is not available. openpyxl, python-docx and python-pptx cannot write encrypted files, and Devvy does not ship an encryptor it cannot verify against Office itself. To add a password, use File > Info > Protect > Encrypt with Password in Excel, Word or PowerPoint, or File > Save As with "Save with password" in LibreOffice.',
          'A password that only restricts editing (sheet protection) is a different thing: use Remove sheet protection.',
        ],
      },
      run: async (ctx) => {
        const f = ctx.files.file?.[0];
        if (!f) throw new Idle('Choose a password-protected file');
        if (!ctx.opt.password) throw new Idle('Enter the password');
        const form = new FormData();
        form.append('file', f, f.name); form.append('password', String(ctx.opt.password));
        const blob = await ctx.api.blob('/studio/office/decrypt', form, ctx.signal);
        return { kind: 'files', files: [{ blob, filename: f.name.replace(/(\.[^.]+)$/, '-unlocked$1') }] };
      } },
    { id: 'xlsx-properties', name: 'Workbook properties and metadata removal', description: 'Show a workbook\'s properties, or remove the author, company and other personal details.', keywords: ['metadata', 'author', 'last modified by', 'remove personal information', 'document inspector', 'properties'],
      inputs: [XLSX_ONLY],
      options: [{ id: 'action', label: 'Action', kind: 'select', default: 'show', choices: [{ value: 'show', label: 'Show properties' }, { value: 'remove', label: 'Remove personal metadata' }] }],
      help: {
        summary: 'Shows who created and last saved a workbook, with which program and when. Remove personal metadata saves a copy without those details, like Excel\'s Document Inspector.',
        notes: ['Removed: author, last modified by, title, subject, keywords, comments, category, company, manager, custom properties, the saved file path, and the author names on cell comments (replaced by "Author"). Created and modified dates are kept.', 'Not removed: the content itself. Names typed into cells, hidden sheets, defined names and links to other files stay; check them with "List formulas, names, links and hidden parts".', PKG_NOTE],
      },
      run: async (ctx) => {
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
      } },
  ],
});
