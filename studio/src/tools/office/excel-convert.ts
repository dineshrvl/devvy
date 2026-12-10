import { defineTool, Idle, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { ACCEPT, blobOf, safeName } from './_ooxml';
import { SHEET_OPTIONS, baseName } from './_excelNames';
import type { Detect, Plain, WorkBook, WorkSheet, XLSXT } from './_excel';

const BOOK_INPUT = { id: 'file', kind: 'file' as const, accept: ACCEPT.sheet, label: 'Spreadsheet (.xlsx, .xls, .ods, .csv)' };
const VALUES: OptionSpec = { id: 'values', label: 'Cell values', kind: 'select', default: 'typed', choices: [{ value: 'typed', label: 'Stored values (full precision, ISO dates)' }, { value: 'formatted', label: 'As displayed in the sheet' }],
  help: 'Stored values gives numbers at full precision and dates as 2024-03-31. As displayed gives the text Excel shows, for example 1,234.50 or 31-Mar-24.' };
const HEADER: OptionSpec = { id: 'header', label: 'First row holds column names', kind: 'toggle', default: true };
const READ_NOTE = 'Reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv and .tsv. Formulas are exported as their last calculated result. Hidden sheets are included when All sheets is chosen.';

async function open(ctx: RunContext) {
  const f = ctx.files.file?.[0];
  if (!f) throw new Idle('Choose a spreadsheet to begin');
  const E = await import('./_excel');
  const X = await E.loadXlsx();
  const wb = await E.readBook(X, f);
  return { f, E, X, wb, names: E.pickSheets(wb, ctx.opt) };
}
/** One text result per chosen sheet: a single sheet is shown as text, several are listed as files. */
async function textOut(ctx: RunContext, ext: string, language: string, mime: string, make: (rows: Plain[][], name: string) => string): Promise<Output> {
  const { f, E, X, wb, names } = await open(ctx);
  const values = ctx.opt.values === 'formatted' ? 'formatted' : 'typed';
  const made = names.map((n) => ({ name: n, text: make(E.sheetTable(X, wb, wb.Sheets[n], values), n) }));
  if (made.length === 1) return { kind: 'code', value: made[0].text, language, filename: `${baseName(f.name)}${names[0] !== wb.SheetNames[0] || wb.SheetNames.length > 1 ? `-${safeName(names[0])}` : ''}.${ext}` };
  return { kind: 'files', files: made.map((m) => ({ blob: blobOf(m.text, mime), filename: `${baseName(f.name)}-${safeName(m.name)}.${ext}` })) };
}

// ---- text in -> workbook -------------------------------------------------------------------------
const BUILD_OPTIONS: OptionSpec[] = [
  { id: 'detect', label: 'Detect numbers, dates and TRUE/FALSE', kind: 'toggle', default: true, help: 'On: 1234.5, 1,234.50, 12%, 2024-03-31 and TRUE become real numbers, dates and booleans. Values with leading zeros (007) and numbers longer than 15 digits always stay text so they are not damaged. Off: every cell is text.' },
  { id: 'dates', label: 'Dates written as 31/03/2024', kind: 'select', default: 'text', showIf: (o) => o.detect !== false, choices: [{ value: 'text', label: 'Leave as text' }, { value: 'dmy', label: 'Read as day/month/year' }, { value: 'mdy', label: 'Read as month/day/year' }],
    help: 'ISO dates (2024-03-31) are always recognised. Slash and dot dates are ambiguous, so say which order the file uses or leave them as text.' },
  { id: 'styleHeader', label: 'Bold, shaded header row', kind: 'toggle', default: true },
  { id: 'freeze', label: 'Freeze the header row', kind: 'toggle', default: true },
  { id: 'filter', label: 'Add filter buttons to the header', kind: 'toggle', default: true },
  { id: 'widths', label: 'Fit column widths to the content', kind: 'toggle', default: true },
];
const detectOf = (opt: Record<string, any>): Detect | false => (opt.detect === false ? false : { numbers: true, dates: true, booleans: true, dayFirst: opt.dates === 'dmy' ? true : opt.dates === 'mdy' ? false : undefined });

async function buildOut(ctx: RunContext, tables: { name: string; rows: (string | Plain)[][]; merges?: { s: { r: number; c: number }; e: { r: number; c: number } }[] }[], filename: string): Promise<Output> {
  const E = await import('./_excel');
  const X = await E.loadXlsx();
  const detect = detectOf(ctx.opt);
  const header = ctx.opt.header !== false;
  const wb = X.utils.book_new();
  let cells = 0, typed = 0;
  for (const t of tables) {
    if (!t.rows.length) continue;
    const grid = t.rows.map((r, i) => r.map((v) => {
      if (v == null || v === '') return undefined;
      const c = typeof v === 'string' ? (detect === false || (header && i === 0) ? ({ t: 's', v } as const) : E.detectCell(v, detect)) : E.cellOf(v);
      cells++; if (c && c.t !== 's') typed++;
      return c;
    }));
    const ws: WorkSheet = E.cellsToSheet(X, grid);
    if (t.merges?.length) ws['!merges'] = t.merges;
    if (ctx.opt.widths !== false) E.autoWidths(X, ws);
    if (ctx.opt.filter !== false && header) E.setFilter(X, ws);
    X.utils.book_append_sheet(wb, ws, E.sheetName(t.name, wb.SheetNames));
  }
  if (!wb.SheetNames.length) throw new Error('No rows were found in the input.');
  const blob = await E.writeBook(X, wb, { header: header && ctx.opt.styleHeader !== false, freeze: header && ctx.opt.freeze !== false });
  return { kind: 'multi', parts: [
    { title: 'Workbook', output: { kind: 'files', files: [{ blob, filename }] } },
    { title: 'Summary', output: { kind: 'kv', rows: [
      { label: 'Sheets', value: wb.SheetNames.join(', ') },
      { label: 'Rows', value: tables.map((t) => t.rows.length).join(' + ') },
      { label: 'Cells with a value', value: String(cells) },
      { label: 'Stored as number, date or boolean', value: String(typed) },
    ] } },
  ] };
}
async function sourceText(ctx: RunContext, what: string): Promise<{ text: string; name: string }[]> {
  const files = ctx.files.file ?? [];
  if (files.length) return Promise.all(files.map(async (f) => ({ text: (await f.text()).replace(/^﻿/, ''), name: f.name })));
  const src = ctx.input.src ?? '';
  if (!src.trim()) throw new Idle(`Choose a file or paste ${what}`);
  return [{ text: src, name: '' }];
}

export default defineTool({
  id: 'excel-convert', name: 'Excel Convert', category: 'office', icon: 'FileSpreadsheet', usesBackendWhenAvailable: true,
  description: 'Convert Excel workbooks to CSV, TSV, JSON, HTML, Markdown, SQL, XML and PDF, build .xlsx files from CSV, TSV, JSON, HTML tables, Markdown tables and Word tables, and change between Excel, XLS, OpenDocument (.ods) and Apple Numbers.',
  keywords: ['excel', 'xlsx', 'xls', 'ods', 'spreadsheet', 'workbook', 'convert', 'csv', 'json', 'sql', 'xml', 'markdown', 'pdf', 'numbers', 'opendocument', 'word table'],
  aliases: [
    ...([['ods', 'xlsx', 'ODS', 'Excel'], ['xlsx', 'ods', 'Excel', 'ODS'], ['xls', 'xlsx', 'XLS', 'XLSX'], ['xlsx', 'xls', 'XLSX', 'XLS'], ['numbers', 'xlsx', 'Numbers', 'Excel'], ['numbers', 'csv', 'Numbers', 'CSV'], ['ods', 'csv', 'ODS', 'CSV'], ['csv', 'ods', 'CSV', 'ODS']] as const)
      .map(([a, b, x, y]) => ({ id: `${a}-to-${b}`, name: `${x} to ${y}`, mode: 'spreadsheet-convert', opt: { to: b }, nameOnly: true, keywords: [`${x.toLowerCase()} to ${y.toLowerCase()}`, `convert ${x.toLowerCase()}`] })),
    { id: 'ods-to-pdf', name: 'ODS to PDF', mode: 'xlsx-to-pdf', nameOnly: true, keywords: ['opendocument spreadsheet to pdf'] },
    { id: 'word-table-to-excel', name: 'Word table to Excel', mode: 'docx-tables-to-xlsx', nameOnly: true, keywords: ['docx table to xlsx', 'word to excel', 'copy table from word'] },
    { id: 'docx-to-xlsx', name: 'Word to Excel', mode: 'docx-tables-to-xlsx', nameOnly: true, keywords: ['docx to excel'] },
  ],
  modes: [
    { id: 'xlsx-to-csv', name: 'Excel to CSV', description: 'One CSV file per sheet, or every sheet at once.', keywords: ['xls to csv', 'ods to csv', 'export csv', 'semicolon'],
      inputs: [BOOK_INPUT],
      options: [...SHEET_OPTIONS, VALUES,
        { id: 'delimiter', label: 'Separator', kind: 'select', default: ',', choices: [{ value: ',', label: 'Comma' }, { value: ';', label: 'Semicolon' }, { value: '|', label: 'Pipe' }], help: 'Excel in many European locales expects semicolons.' },
        { id: 'bom', label: 'Add a UTF-8 mark so Excel shows accents correctly', kind: 'toggle', default: false, help: 'Adds the byte order mark at the start of each downloaded file. Excel on Windows needs it to read non-English characters in a CSV; most other programs do not.' },
        { id: 'quoteAll', label: 'Quote every value', kind: 'toggle', default: false },
        { id: 'guard', label: 'Neutralise text that starts with = + - @', kind: 'toggle', default: false, help: 'Puts an apostrophe before such text so a spreadsheet program does not run it as a formula when the CSV is opened. Turn on for files that contain text typed by other people.' }],
      help: {
        summary: 'Turns each sheet of a workbook into a CSV file (comma-separated text), the format almost every database, script and import screen accepts.',
        steps: ['Choose the workbook.', 'Pick First sheet, All sheets, or one sheet by its name or number.', 'With one sheet the CSV is shown and can be copied or downloaded. With All sheets you get one file per sheet, named after the sheet, and a button that zips them.'],
        example: { input: 'A sheet with Name | Joined | Score and Ada | 31-Mar-24 | 91.50', output: 'Name,Joined,Score\nAda,2024-03-31,91.5', note: 'With Cell values set to As displayed the same row is Ada,31-Mar-24,91.50.' },
        notes: [READ_NOTE, 'Values are quoted only when they contain the separator, a quote or a line break. Empty rows at the bottom and empty columns at the right are left out.', 'CSV holds values only: formulas, formatting, merged cells and column widths are not carried over.'],
      },
      run: async (ctx) => {
        const d = String(ctx.opt.delimiter || ',');
        const { toDelimited } = await import('./_excelExport');
        const out = await textOut(ctx, 'csv', 'plaintext', 'text/csv', (rows) => toDelimited(rows, d, { quoteAll: !!ctx.opt.quoteAll, guardFormulas: !!ctx.opt.guard }));
        if (!ctx.opt.bom) return out;
        if (out.kind === 'files') return { kind: 'files', files: await Promise.all(out.files.map(async (f) => ({ filename: f.filename, blob: blobOf(`﻿${await f.blob.text()}`, 'text/csv') }))) };
        return out.kind === 'code' ? { kind: 'files', files: [{ blob: blobOf(`﻿${out.value}`, 'text/csv'), filename: out.filename ?? 'sheet.csv' }] } : out;
      } },
    { id: 'xlsx-to-tsv', name: 'Excel to TSV', description: 'Tab-separated text, per sheet or for all sheets.', keywords: ['tab separated', 'tab delimited', 'xls to tsv'],
      inputs: [BOOK_INPUT], options: [...SHEET_OPTIONS, VALUES],
      help: {
        summary: 'Turns each sheet into tab-separated text (TSV). Paste it straight into another spreadsheet or use it where values contain many commas.',
        notes: [READ_NOTE, 'A value that itself contains a tab or a line break is quoted, as in CSV.'],
      },
      run: async (ctx) => { const { toDelimited } = await import('./_excelExport'); return textOut(ctx, 'tsv', 'plaintext', 'text/tab-separated-values', (rows) => toDelimited(rows, '\t')); } },
    { id: 'xlsx-to-json', name: 'Excel to JSON', description: 'Rows as objects keyed by the header, or as arrays, with real numbers, booleans and ISO dates.', keywords: ['xls to json', 'spreadsheet to json', 'array of objects'],
      inputs: [BOOK_INPUT],
      options: [...SHEET_OPTIONS,
        { id: 'shape', label: 'Each row as', kind: 'select', default: 'objects', choices: [{ value: 'objects', label: 'An object keyed by column name' }, { value: 'arrays', label: 'An array of values' }] },
        { ...HEADER, showIf: (o) => o.shape !== 'arrays' },
        { id: 'types', label: 'Value types', kind: 'select', default: 'typed', choices: [{ value: 'typed', label: 'Numbers, booleans and ISO dates' }, { value: 'formatted', label: 'Everything as the text shown in the sheet' }] },
        { id: 'empty', label: 'Empty cells', kind: 'select', default: 'null', choices: [{ value: 'null', label: 'null' }, { value: 'omit', label: 'Leave the key out' }, { value: 'string', label: 'Empty text ""' }] },
        { id: 'indent', label: 'Indent', kind: 'select', default: '2', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: '0', label: 'Compact, one line' }] }],
      help: {
        summary: 'Turns a sheet into JSON. With objects, the first row gives the key names and every later row becomes one object.',
        example: { input: 'Name | Score | Passed\nAda | 91.5 | TRUE', output: '[\n  {\n    "Name": "Ada",\n    "Score": 91.5,\n    "Passed": true\n  }\n]' },
        notes: [READ_NOTE, 'With All sheets the result is one object with a key per sheet name.', 'Repeated column names get a number (Name, Name 2) and unnamed columns become Column 3 and so on. Completely empty rows are skipped in object form.', 'Dates are written as text in ISO form (2024-03-31, or 2024-03-31T14:30:00 when the cell has a time).'],
      },
      run: async (ctx) => {
        const { f, E, X, wb, names } = await open(ctx);
        const { toJsonValue } = await import('./_excelExport');
        const o = { header: ctx.opt.header !== false, shape: ctx.opt.shape, empty: ctx.opt.empty, indent: +ctx.opt.indent } as const;
        const one = (n: string) => toJsonValue(E.sheetTable(X, wb, wb.Sheets[n], ctx.opt.types === 'formatted' ? 'formatted' : 'typed'), o);
        const value = names.length === 1 ? one(names[0]) : Object.fromEntries(names.map((n) => [n, one(n)]));
        return { kind: 'code', language: 'json', value: JSON.stringify(value, null, +ctx.opt.indent || undefined), filename: `${baseName(f.name)}.json` };
      } },
    { id: 'xlsx-to-html', name: 'Excel to HTML table', description: 'A clean HTML table per sheet, with a preview.', keywords: ['html table', 'web page', 'xls to html'],
      inputs: [BOOK_INPUT],
      options: [...SHEET_OPTIONS, VALUES, HEADER,
        { id: 'page', label: 'Output', kind: 'select', default: 'page', choices: [{ value: 'page', label: 'A complete page with simple styling' }, { value: 'table', label: 'Only the <table> markup' }] }],
      help: {
        summary: 'Turns sheets into HTML tables you can paste into a web page, an email or a CMS. The preview shows how it looks; Copy gives the markup.',
        notes: [READ_NOTE, 'The table carries cell text only. Number cells get class="n" so they can be right-aligned. Cell colours, fonts and merged cells are not reproduced; for a faithful look use Excel to PDF.'],
      },
      run: async (ctx) => {
        const { f, E, X, wb, names } = await open(ctx);
        const { toHtmlTable, htmlPage } = await import('./_excelExport');
        const tables = names.map((n) => toHtmlTable(E.sheetTable(X, wb, wb.Sheets[n], ctx.opt.values === 'formatted' ? 'formatted' : 'typed'), { header: ctx.opt.header !== false, caption: names.length > 1 ? n : undefined }));
        const page = htmlPage(tables, baseName(f.name));
        return { kind: 'html', html: page, source: ctx.opt.page === 'table' ? tables.join('\n\n') : page, filename: `${baseName(f.name)}.html` };
      } },
    { id: 'xlsx-to-markdown', name: 'Excel to Markdown table', description: 'A Markdown pipe table, aligned and ready to paste into a README or a wiki.', keywords: ['md table', 'github table', 'readme'],
      inputs: [BOOK_INPUT], options: [...SHEET_OPTIONS, { ...VALUES, default: 'formatted' }, HEADER],
      help: {
        summary: 'Turns a sheet into a Markdown table. Columns are padded so the source is readable, and columns that hold only numbers are right-aligned.',
        example: { input: 'Item | Qty\nPen | 12', output: '| Item | Qty |\n| ---- | --: |\n| Pen  |  12 |' },
        notes: [READ_NOTE, 'A | inside a cell is escaped and a line break becomes <br>. With All sheets each table gets a heading with the sheet name.'],
      },
      run: async (ctx) => {
        const { f, E, X, wb, names } = await open(ctx);
        const { toMarkdown } = await import('./_excelExport');
        const parts = names.map((n) => `${names.length > 1 ? `## ${n}\n\n` : ''}${toMarkdown(E.sheetTable(X, wb, wb.Sheets[n], ctx.opt.values === 'typed' ? 'typed' : 'formatted'), { header: ctx.opt.header !== false, typed: E.sheetTable(X, wb, wb.Sheets[n], 'typed') })}`);
        return { kind: 'code', language: 'markdown', value: parts.join('\n'), filename: `${baseName(f.name)}.md` };
      } },
    { id: 'xlsx-to-sql', name: 'Excel to SQL', description: 'CREATE TABLE with inferred column types and INSERT statements, for five database dialects.', keywords: ['insert statements', 'create table', 'postgres', 'mysql', 'sqlite', 'sql server', 'oracle', 'import to database'],
      inputs: [BOOK_INPUT],
      options: [...SHEET_OPTIONS,
        { id: 'dialect', label: 'Database', kind: 'select', default: 'postgres', choices: [{ value: 'postgres', label: 'PostgreSQL' }, { value: 'mysql', label: 'MySQL / MariaDB' }, { value: 'sqlite', label: 'SQLite' }, { value: 'sqlserver', label: 'SQL Server' }, { value: 'oracle', label: 'Oracle' }] },
        { id: 'table', label: 'Table name', kind: 'text', default: '', placeholder: 'the sheet name', help: 'Left empty, each table is named after its sheet. Names are lower-cased and spaces become underscores.' },
        { id: 'create', label: 'Include CREATE TABLE', kind: 'toggle', default: true },
        { id: 'drop', label: 'Include DROP TABLE first', kind: 'toggle', default: false },
        { id: 'batch', label: 'Rows per INSERT', kind: 'number', default: 500, min: 1, max: 1000, help: 'Several rows per statement load much faster. Oracle always gets one row per statement.' }],
      help: {
        summary: 'Writes the SQL that recreates a sheet as a database table: a CREATE TABLE statement with a type worked out for each column, then INSERT statements for the rows. The first row must hold the column names.',
        example: { input: 'Name | Joined | Score\nAda | 2024-03-31 | 91.5', output: 'CREATE TABLE "sheet1" (\n  "name" TEXT NOT NULL,\n  "joined" DATE NOT NULL,\n  "score" NUMERIC NOT NULL\n);\n\nINSERT INTO "sheet1" ("name", "joined", "score") VALUES (\'Ada\', \'2024-03-31\', 91.5);' },
        notes: [READ_NOTE, 'Types: a column of whole numbers is INTEGER (BIGINT past 2,147,483,647), other numbers are NUMERIC or DECIMAL, TRUE/FALSE is BOOLEAN (BIT or 0/1 where the database has no boolean), date cells are DATE or TIMESTAMP, anything mixed is text. A column with no empty cells is NOT NULL.', 'Quotes in text are doubled, and backslashes too for MySQL. Identifiers are quoted in the style of the chosen database. Review the script before running it against real data.'],
      },
      run: async (ctx) => {
        const { toSql } = await import('./_excelExport');
        const { f, E, X, wb, names } = await open(ctx);
        const sql = names.map((n) => toSql(E.sheetTable(X, wb, wb.Sheets[n], 'typed'), { table: (names.length === 1 && String(ctx.opt.table || '').trim()) || n, dialect: ctx.opt.dialect, create: ctx.opt.create !== false, drop: !!ctx.opt.drop, batch: +ctx.opt.batch || 500 }));
        return { kind: 'code', language: 'sql', value: sql.join('\n'), filename: `${baseName(f.name)}.sql` };
      } },
    { id: 'xlsx-to-xml', name: 'Excel to XML', description: 'One element per row with the column names as child elements or attributes.', keywords: ['xml export', 'xls to xml'],
      inputs: [BOOK_INPUT],
      options: [...SHEET_OPTIONS, VALUES, HEADER,
        { id: 'root', label: 'Root element', kind: 'text', default: 'rows' }, { id: 'row', label: 'Row element', kind: 'text', default: 'row' },
        { id: 'attributes', label: 'Values as attributes instead of child elements', kind: 'toggle', default: false }],
      help: {
        summary: 'Turns a sheet into a simple XML document: a root element holding one element per row.',
        example: { input: 'Name | Score\nAda | 91.5', output: '<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n  <row>\n    <Name>Ada</Name>\n    <Score>91.5</Score>\n  </row>\n</rows>' },
        notes: [READ_NOTE, 'Column names are made into valid element names: characters XML does not allow become underscores and a name that starts with a digit gets a leading underscore. With All sheets, each sheet becomes its own file.', 'This is plain data XML, not the Excel 2003 "XML Spreadsheet" format.'],
      },
      run: async (ctx) => { const { toXml } = await import('./_excelExport'); return textOut(ctx, 'xml', 'xml', 'application/xml', (rows) => toXml(rows, { header: ctx.opt.header !== false, root: ctx.opt.root, row: ctx.opt.row, attributes: !!ctx.opt.attributes })); } },
    { id: 'xlsx-to-pdf', name: 'Excel to PDF', usesBackendWhenAvailable: true, live: false, description: 'Print sheets to PDF as tables, with the header row repeated on every page.', keywords: ['xls to pdf', 'spreadsheet to pdf', 'print sheet'],
      inputs: [BOOK_INPUT],
      options: [{ ...SHEET_OPTIONS[0], default: 'all' }, SHEET_OPTIONS[1],
        { id: 'pageSize', label: 'Paper', kind: 'select', default: 'A4', choices: ['A4', 'A3', 'A5', 'Letter', 'Legal', 'Tabloid'].map((v) => ({ value: v, label: v })) },
        { id: 'orientation', label: 'Orientation', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic (landscape for wide sheets)' }, { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }] },
        { id: 'repeatHeader', label: 'Repeat the first row on every page', kind: 'toggle', default: true },
        { id: 'engine', label: 'Convert with', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Best available' }, { value: 'device', label: 'This device only' }], help: 'Best available sends the sheet content to the Devvy backend on this computer when it is running, for a better result. This device only never sends anything.' }],
      help: {
        summary: 'Makes a PDF of the chosen sheets. Each sheet starts on a new page as a table of the values as they are displayed, and the Summary tab says which method was used.',
        notes: [
          'With the Devvy backend running, its browser engine prints the tables: merged cells are joined, long text wraps, every script is drawn and the text can be selected. Without it the PDF is drawn on this device as a plain grid: long values are cut to the column width and characters outside Latin, Greek and Cyrillic may show as "?".',
          'This is a table print, not a copy of Excel\'s own print layout: cell colours, fonts, borders, charts, pictures, print areas and page breaks set in Excel are not reproduced. For that, print to PDF from Excel or from SheetVue.',
          'Hidden rows and columns are left out. Very wide sheets are printed in a smaller type size; past about 20 columns consider landscape A3.',
        ],
      },
      run: async (ctx) => {
        const { f, wb, names } = await open(ctx);
        const P = await import('./_excelPdf');
        const r = await P.xlsxToPdfBlob(f, ctx.api, ctx.signal, { pageSize: ctx.opt.pageSize, orientation: ctx.opt.orientation, sheets: names, repeatHeader: ctx.opt.repeatHeader !== false, device: ctx.opt.engine === 'device' });
        return { kind: 'multi', parts: [{ title: 'PDF', output: { kind: 'files', files: [{ blob: r.blob, filename: `${baseName(f.name)}.pdf` }] } },
          { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Sheets printed', value: names.join(', ') }, { label: 'Sheets in the workbook', value: String(wb.SheetNames.length) }, { label: 'Method', value: r.engine }] } }] };
      } },

    { id: 'csv-to-xlsx', name: 'CSV or TSV to Excel', description: 'Build an .xlsx from delimited text, with real numbers and dates, a styled header, filters and fitted columns.', keywords: ['csv to excel', 'tsv to excel', 'txt to xlsx', 'import csv', 'semicolon'],
      inputs: [{ id: 'file', kind: 'file', accept: '.csv,.tsv,.tab,.txt,text/csv,text/plain', multiple: true, label: 'CSV or TSV files', hint: 'Several files become several sheets of one workbook.' }, { id: 'src', kind: 'code', label: 'or paste the text', language: 'plaintext', placeholder: 'name,joined,score\nAda,2024-03-31,91.5' }],
      options: [{ id: 'delimiter', label: 'Separator', kind: 'select', default: '', choices: [{ value: '', label: 'Detect' }, { value: ',', label: 'Comma' }, { value: ';', label: 'Semicolon' }, { value: 'tab', label: 'Tab' }, { value: '|', label: 'Pipe' }] }, HEADER, ...BUILD_OPTIONS],
      help: {
        summary: 'Turns CSV or TSV text into a real Excel workbook. Unlike opening a CSV in Excel directly, nothing is guessed silently: codes with leading zeros stay intact and you choose how ambiguous dates are read.',
        steps: ['Choose one or more files, or paste the text.', 'Check the Summary tab: it shows how many cells became numbers, dates or booleans.', 'Download the workbook from the Workbook tab.'],
        example: { input: 'id,joined,score\n007,2024-03-31,91.5', output: 'A workbook where 007 is text, 2024-03-31 is a date cell and 91.5 is a number.' },
        notes: ['Files are read as UTF-8. The separator is detected from the first lines unless you set it. Quoted values may contain separators and line breaks.', 'Each file becomes a sheet named after the file. Sheet names are cut to Excel\'s limit of 31 characters.', 'An .xlsx sheet holds at most 1,048,576 rows and 16,384 columns.'],
      },
      run: async (ctx) => {
        const src = await sourceText(ctx, 'CSV text');
        const E = await import('./_excel');
        const tables = await Promise.all(src.map(async (s, i) => ({ name: baseName(s.name) || `Sheet${i + 1}`, rows: (await E.parseDelimited(s.text, String(ctx.opt.delimiter ?? '') || (/\.(tsv|tab)$/i.test(s.name) ? '\t' : ''))).rows })));
        return buildOut(ctx, tables, `${baseName(src[0].name) || 'data'}.xlsx`);
      } },
    { id: 'json-to-xlsx', name: 'JSON to Excel', description: 'Build an .xlsx from an array of objects or arrays; nested objects become dotted columns.', keywords: ['json to excel', 'json to spreadsheet', 'api response to excel'],
      inputs: [{ id: 'file', kind: 'file', accept: '.json,application/json', label: 'JSON file' }, { id: 'src', kind: 'code', label: 'or paste JSON', language: 'json', placeholder: '[{"name":"Ada","score":91.5}]' }],
      options: BUILD_OPTIONS.filter((o) => o.id !== 'detect' && o.id !== 'dates').concat([{ id: 'detect', label: 'Turn ISO date text into date cells', kind: 'toggle', default: true, help: 'JSON has no date type. On: text such as "2024-03-31" or "2024-03-31T14:30:00" becomes a date cell. JSON numbers and booleans always keep their type; other text stays text.' }]),
      help: {
        summary: 'Turns JSON into a workbook. An array of objects becomes one sheet with a column per key; an object holding several arrays becomes one sheet per key.',
        example: { input: '[{"name":"Ada","address":{"city":"London"},"tags":["a","b"]}]', output: 'Columns: name | address.city | tags, with the row Ada | London | a, b' },
        notes: ['Columns appear in the order their keys are first seen. Nested objects are flattened to dotted column names; arrays of plain values are joined with commas and arrays of objects are kept as JSON text in the cell.', 'An array of arrays is written as it is, row by row.'],
      },
      run: async (ctx) => {
        const [src] = await sourceText(ctx, 'JSON');
        let value: unknown;
        try { value = JSON.parse(src.text); } catch (e) { throw new Error(`This is not valid JSON: ${(e as Error).message}`); }
        const { jsonTables } = await import('./_excelExport');
        const E = await import('./_excel');
        const dates = ctx.opt.detect !== false;
        const tables = jsonTables(value);
        // JSON values keep their own types; only ISO date text is converted, and only when asked.
        const X = await E.loadXlsx();
        const wb = X.utils.book_new();
        for (const t of tables) {
          const grid = t.rows.map((r, i) => r.map((v) => (typeof v === 'string' && dates && i > 0 ? E.detectCell(v, { numbers: false, booleans: false, dates: true }) : E.cellOf(v))));
          const ws = E.cellsToSheet(X, grid);
          if (ctx.opt.widths !== false) E.autoWidths(X, ws);
          if (ctx.opt.filter !== false) E.setFilter(X, ws);
          X.utils.book_append_sheet(wb, ws, E.sheetName(t.name, wb.SheetNames));
        }
        const blob = await E.writeBook(X, wb, { header: ctx.opt.styleHeader !== false, freeze: ctx.opt.freeze !== false });
        return { kind: 'multi', parts: [{ title: 'Workbook', output: { kind: 'files', files: [{ blob, filename: `${baseName(src.name) || 'data'}.xlsx` }] } },
          { title: 'Summary', output: { kind: 'kv', rows: tables.map((t) => ({ label: t.name, value: `${Math.max(0, t.rows.length - 1)} rows, ${t.rows[0]?.length ?? 0} columns` })) } }] };
      } },
    { id: 'html-table-to-xlsx', name: 'HTML table to Excel', description: 'Every <table> in a page or snippet becomes a sheet.', keywords: ['html to excel', 'web table to excel', 'copy table from website'],
      inputs: [{ id: 'file', kind: 'file', accept: '.html,.htm,text/html', label: 'HTML file' }, { id: 'src', kind: 'code', label: 'or paste HTML', language: 'html', placeholder: '<table><tr><th>Name</th><th>Score</th></tr><tr><td>Ada</td><td>91.5</td></tr></table>' }],
      options: [HEADER, ...BUILD_OPTIONS],
      help: {
        summary: 'Pulls the tables out of HTML and writes them to a workbook, one sheet per table. Use it for a saved web page or for table markup copied from a page\'s source.',
        notes: ['A cell that spans several columns or rows keeps its text in the first cell and leaves the others empty. Tags inside a cell are dropped and <br> becomes a line break. Nested tables are each read as their own sheet.', 'A sheet is named after the table\'s caption or id when it has one, otherwise Table 1, Table 2 and so on.', 'The HTML is parsed, never run: scripts in it do nothing and nothing is fetched from the web.'],
      },
      run: async (ctx) => {
        const [src] = await sourceText(ctx, 'HTML');
        const { htmlTables } = await import('./_excelExport');
        const tables = htmlTables(src.text);
        if (!tables.length) throw new Error('No <table> with content was found in this HTML.');
        return buildOut(ctx, tables, `${baseName(src.name) || 'tables'}.xlsx`);
      } },
    { id: 'spreadsheet-convert', name: 'Excel, XLS, ODS and Numbers formats', live: false, usesBackendWhenAvailable: true,
      description: 'Change a workbook between Excel (.xlsx), Excel 97-2003 (.xls), OpenDocument (.ods), Apple Numbers and CSV.',
      keywords: ['ods to xlsx', 'xlsx to ods', 'xls to xlsx', 'xlsx to xls', 'numbers to excel', 'numbers to csv', 'opendocument spreadsheet', 'libreoffice calc', 'old excel', 'save as xls'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: '.xlsx,.xlsm,.xlsb,.xls,.ods,.fods,.numbers,.csv,.tsv,application/vnd.oasis.opendocument.spreadsheet,application/vnd.ms-excel', label: 'Spreadsheet (.xlsx, .xls, .ods, .numbers, .csv)' }],
      options: [
        { id: 'to', label: 'To', kind: 'select', default: 'xlsx', choices: [{ value: 'xlsx', label: 'Excel (.xlsx)' }, { value: 'ods', label: 'OpenDocument (.ods)' }, { value: 'xls', label: 'Excel 97-2003 (.xls)' }, { value: 'csv', label: 'CSV' }] },
        ...SHEET_OPTIONS,
        { id: 'engine', label: 'Convert with', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Best available' }, { value: 'device', label: 'This device only' }, { value: 'libreoffice', label: 'LibreOffice on the Devvy engine' }],
          help: 'Best available uses LibreOffice on the Devvy engine when it is installed, which keeps formatting and charts, and this device otherwise. This device only never sends the file anywhere.' },
      ],
      help: {
        summary: 'Saves a workbook in another spreadsheet format: OpenDocument for LibreOffice, Excel 97-2003 for old software, .xlsx from .xls, .ods or Apple Numbers, or CSV.',
        notes: [
          'On this device (SheetJS): values, formulas, sheet names and number formats are carried over; cell colours, borders, column widths, charts, pictures, comments and macros are not.',
          'With the Devvy desktop app running and LibreOffice installed, Best available converts with LibreOffice, which keeps the formatting, merged cells and charts. CSV and TSV input is always read on this device.',
          'Apple Numbers files are read on this device for recent versions; when one cannot be read, LibreOffice on the engine usually can.',
          'CSV gives one file per sheet chosen under Sheets, encoded as UTF-8 with a byte-order mark so Excel opens accents correctly.',
        ],
      },
      run: async (ctx) => (await import('./_sheetConvert')).runSpreadsheetConvert(ctx) },
    { id: 'docx-tables-to-xlsx', name: 'Word tables to Excel', live: false,
      description: 'Every table in a Word document becomes a sheet, with merged cells kept merged.',
      keywords: ['word table to excel', 'docx table to xlsx', 'extract tables from word', 'word to excel'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: ACCEPT.docx, label: 'Word document (.docx)' }],
      options: [HEADER, ...BUILD_OPTIONS],
      help: {
        summary: 'Copies the tables out of a Word document into a workbook, one sheet per table, so the figures can be sorted, filtered and added up.',
        notes: [
          'Cells merged across or down stay merged in the sheet. A cell with several paragraphs keeps them as lines in one cell. A table inside a table cell gets its own sheet.',
          'A sheet is named after the caption above its table when that starts with "Table", otherwise Table 1, Table 2 and so on.',
          'Everything runs on this device. For tables in a PDF use PDF to Excel; for a picture of a table use Image to Excel in Image to Text.',
        ],
      },
      run: async (ctx) => {
        const f = ctx.files.file?.[0];
        if (!f) throw new Idle('Choose a Word document');
        const { docxTables } = await import('./_sheetConvert');
        const tables = await docxTables(f);
        if (!tables.length) throw new Error('This Word document has no tables.');
        return buildOut(ctx, tables, `${baseName(f.name) || 'tables'}.xlsx`);
      } },
    { id: 'markdown-table-to-xlsx', name: 'Markdown table to Excel', description: 'Pipe tables in Markdown text become sheets.', keywords: ['md table to excel', 'github table to excel'],
      inputs: [{ id: 'file', kind: 'file', accept: '.md,.markdown,.txt,text/markdown,text/plain', label: 'Markdown file' }, { id: 'src', kind: 'code', label: 'or paste Markdown', language: 'markdown', placeholder: '| Name | Score |\n| ---- | ----: |\n| Ada  | 91.5 |' }],
      options: [...BUILD_OPTIONS],
      help: {
        summary: 'Finds the pipe tables in Markdown text and writes each one to its own sheet.',
        notes: ['A table needs a header line followed by a line of dashes, as in GitHub Markdown. Bold, italic, code and link marks are removed from the cell text; \\| is read as a literal |.', 'A sheet is named after the nearest heading above its table, otherwise Table 1, Table 2 and so on.'],
      },
      run: async (ctx) => {
        const [src] = await sourceText(ctx, 'a Markdown table');
        const { markdownTables } = await import('./_excelExport');
        const tables = markdownTables(src.text);
        if (!tables.length) throw new Error('No Markdown table was found. A table needs a header row and a line of dashes under it.');
        return buildOut({ ...ctx, opt: { ...ctx.opt, header: true } }, tables, `${baseName(src.name) || 'tables'}.xlsx`);
      } },
  ],
});
export type { WorkBook, XLSXT };
