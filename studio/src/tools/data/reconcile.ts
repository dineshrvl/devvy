import { defineTool, Idle, type InputSpec, type Mode, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { fmt } from '~/tools/_shared/files';
import { toCsv, type Table } from './_csv';
import { readSideTable, workbook } from './_sheets';
import { runMatchJob } from './_match';
import { PRESETS, type PresetId, type Sheet } from './_reconcile';

const ACCEPT = '.csv,.tsv,.tab,.txt,.xlsx,.xlsm,.xlsb,.xls,.ods,text/csv';

async function bothSides(ctx: RunContext): Promise<{ a: Table; b: Table }> {
  const a = await readSideTable(ctx, 'a', 'fileA', String(ctx.opt.sheetA ?? ''), Number(ctx.opt.skipA ?? 0));
  const b = await readSideTable(ctx, 'b', 'fileB', String(ctx.opt.sheetB ?? ''), Number(ctx.opt.skipB ?? 0));
  if (!a || !b) throw new Idle(!a && !b ? '' : 'Add both files');
  return { a, b };
}

// ---- results -------------------------------------------------------------------------------------

const PREVIEW = 1000;
/** A sheet as a table tab. The count in the title is the sheet's rows unless `count` is given (a group spans several rows). */
const preview = (s: Sheet, title = s.name, count = s.rows.length): { title: string; output: Output } => ({
  title: s.rows.length > PREVIEW ? `${title} (${fmt(count)}, first ${fmt(PREVIEW)} rows shown)` : `${title} (${fmt(count)})`,
  output: { kind: 'table', columns: s.columns, rows: s.rows.slice(0, PREVIEW), filename: `${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv` },
});

const kv = (rows: { label: string; value: string; hint?: string }[]): Output => ({ kind: 'kv', hero: true, rows: rows.map((r) => (r.hint ? r : { label: r.label, value: r.value })) });

// ---- samples -------------------------------------------------------------------------------------

const SAMPLES: Record<PresetId, [string, string]> = {
  bank: [
    `Date,Description,Amount
01/03/2024,Deposit ACME LTD,5000.00
03/03/2024,CHQ 104512 Office rent,-1200.00
05/03/2024,Card payment STAPLES,-89.90
08/03/2024,Counter deposit 2 cheques,750.00
15/03/2024,Monthly account fee,-12.50
20/03/2024,Transfer from GLOBEX CORP,2300.00
28/03/2024,Direct debit City Electric,-145.20`,
    `Date,Reference,Details,Debit,Credit
2024-03-01,R-001,ACME Ltd receipt,5000.00,
2024-03-02,104512,Rent March,,1200.00
2024-03-05,P-332,Staples stationery,,89.90
2024-03-07,R-002,Cheque Initech,500.00,
2024-03-07,R-003,Cheque Umbrella,250.00,
2024-03-19,R-004,Globex invoice 2291,2300.00,
2024-03-29,P-340,City Electric March,,145.20
2024-03-30,104519,Cheque to Hooli,,640.00`],
  vendor: [
    `Date,Document,Type,Debit,Credit
02/01/2024,INV-00101,Invoice,1500.00,
15/01/2024,INV-00102,Invoice,820.50,
20/01/2024,PMT-5521,Payment,,1500.00
01/02/2024,INV-00103,Invoice,2310.00,
05/02/2024,INV-00104,Invoice,99.00,`,
    `Date,Invoice No,Description,Amount
2024-01-03,101,Supplier invoice,-1500.00
2024-01-16,102,Supplier invoice,-820.00
2024-01-21,,Payment to supplier,1500.00
2024-02-02,0103,Supplier invoice,-2130.00`],
  gstr2b: [
    `GSTIN of supplier,Trade/Legal name,Invoice number,Invoice date,Taxable Value,Integrated Tax,Central Tax,State/UT Tax
27AAACR5055K1Z7,Reliance Retail,RR/23-24/0451,05-03-2024,10000.00,0,900.00,900.00
29AABCT1332L1ZX,Tata Consultancy,TCS-7781,12-03-2024,50000.00,9000.00,0,0
07AAGFF2194N1Z1,Flipkart India,FK0099812,18-03-2024,2500.00,450.00,0,0
33AAACI1681G1ZN,Infosys,INF/1122,25-03-2024,8000.00,1440.00,0,0`,
    `Supplier GSTIN,Supplier name,Bill No,Bill date,Taxable value,IGST,CGST,SGST
27AAACR5055K1Z7,Reliance Retail Ltd,451,05/03/2024,10000,0,900,900
29AABCT1332L1ZX,TCS,TCS-7781,12/03/2024,30000,5400,0,0
29AABCT1332L1ZX,TCS,TCS-7781,12/03/2024,20000,3600,0,0
07AAGFF2194N1Z1,Flipkart,FK0099812,18/03/2024,2500,405,0,0
24AAACH7409R1Z3,Havells,HV-2231,28/03/2024,12000,2160,0,0`],
  stock: [
    `SKU,Description,Bin,Counted
A-100,Blue mug,B1,24
A-100,Blue mug,B7,6
A-101,Red mug,B1,12
B-200,Teapot,C3,4
C-300,Coasters (set),D2,50`,
    `Item code,Description,On hand
A-100,Blue mug,30
A-101,Red mug,15
B-200,Teapot,4
D-400,Tea towel,10`],
  marketplace: [
    `Order ID,Type,Amount
402-111,Principal,59.99
402-111,Commission,-9.00
402-111,Shipping fee,-3.50
402-222,Principal,24.50
402-222,Commission,-3.68
402-444,Principal,12.00`,
    `Order number,Order date,Total
402-111,2024-03-02,59.99
402-222,2024-03-03,24.50
402-333,2024-03-03,18.00`],
  generic: [
    `id,customer,amount,date
1001,Acme,250.00,2024-05-01
1002,Globex,99.90,2024-05-02
1003,Initech,1200.00,2024-05-02
1004,Umbrella,75.00,2024-05-03`,
    `ref,name,value,posted
1001,ACME Inc,250.00,2024-05-02
1002,Globex,99.00,2024-05-02
1005,Hooli,40.00,2024-05-04`],
};

// ---- reconcile modes -----------------------------------------------------------------------------

interface PresetDefaults {
  tolerance: number; tolerancePct: number; useDates: boolean; window: number; sign: string; amountDate: boolean;
  manyToOne: number; fuzzy: number; suggestTolerance: number; keyMode: 'exact' | 'document'; sumByKey: boolean;
}
const DEFAULTS: Record<PresetId, PresetDefaults> = {
  generic: { tolerance: 0, tolerancePct: 0, useDates: true, window: 3, sign: 'auto', amountDate: true, manyToOne: 0, fuzzy: 90, suggestTolerance: 0, keyMode: 'exact', sumByKey: false },
  bank: { tolerance: 0, tolerancePct: 0, useDates: true, window: 3, sign: 'auto', amountDate: true, manyToOne: 3, fuzzy: 0, suggestTolerance: 0, keyMode: 'exact', sumByKey: false },
  vendor: { tolerance: 1, tolerancePct: 0, useDates: false, window: 7, sign: 'auto', amountDate: true, manyToOne: 3, fuzzy: 85, suggestTolerance: 0, keyMode: 'document', sumByKey: false },
  gstr2b: { tolerance: 1, tolerancePct: 0, useDates: false, window: 3, sign: 'same', amountDate: false, manyToOne: 0, fuzzy: 85, suggestTolerance: 0, keyMode: 'document', sumByKey: true },
  stock: { tolerance: 0, tolerancePct: 0, useDates: false, window: 0, sign: 'same', amountDate: false, manyToOne: 0, fuzzy: 0, suggestTolerance: 0, keyMode: 'exact', sumByKey: true },
  marketplace: { tolerance: 0, tolerancePct: 0, useDates: false, window: 7, sign: 'same', amountDate: false, manyToOne: 0, fuzzy: 0, suggestTolerance: 0, keyMode: 'document', sumByKey: true },
};

const AUTO = 'Empty: found from the column names.';
function reconcileOptions(p: PresetId): OptionSpec[] {
  const d = DEFAULTS[p], [la, lb] = PRESETS[p].labels;
  const amountUnit = p === 'stock' ? 'units' : undefined;
  const opts: OptionSpec[] = [
    { id: 'keyA', label: `Key column in ${la}`, kind: 'text', default: '', placeholder: p === 'bank' ? 'none' : 'found from the headers', help: `${AUTO} Several columns: separate them with commas (GSTIN, Invoice number). "-" for none.` },
    { id: 'keyB', label: `Key column in ${lb}`, kind: 'text', default: '', placeholder: p === 'bank' ? 'none' : 'found from the headers', help: `${AUTO} Give the same number of columns as in ${la}.` },
    { id: 'amountA', label: `${p === 'stock' ? 'Quantity' : 'Amount'} column in ${la}`, kind: 'text', default: '', placeholder: 'found from the headers', help: `${AUTO} Add or subtract columns with spaces around + and -: "Credit - Debit" or "IGST + CGST + SGST".` },
    { id: 'amountB', label: `${p === 'stock' ? 'Quantity' : 'Amount'} column in ${lb}`, kind: 'text', default: '', placeholder: 'found from the headers', help: `${AUTO} Debit and credit columns are found too, as credit minus debit.` },
    { id: 'tolerance', label: 'Amounts may differ by', kind: 'number', default: d.tolerance, min: 0, step: 0.01, unit: amountUnit, help: 'Rounding, bank charges or FX differences. In the currency of the files.' },
    { id: 'tolerancePct', label: 'or by a percentage', kind: 'number', default: d.tolerancePct, min: 0, max: 100, step: 0.1, unit: '%', help: 'The larger of the two tolerances applies.' },
    { id: 'useDates', label: 'Compare dates', kind: 'toggle', default: d.useDates },
    { id: 'window', label: 'Dates may differ by', kind: 'number', default: d.window, min: 0, max: 366, unit: 'days', showIf: (o) => !!o.useDates, help: 'Clearing delays: a cheque written on the 28th may reach the bank on the 2nd.' },
    { id: 'dateA', label: `Date column in ${la}`, kind: 'text', default: '', placeholder: 'found from the headers', showIf: (o) => !!o.useDates },
    { id: 'dateB', label: `Date column in ${lb}`, kind: 'text', default: '', placeholder: 'found from the headers', showIf: (o) => !!o.useDates },
    { id: 'sign', label: 'Signs', kind: 'select', default: d.sign, help: 'Money in is + on a bank statement but often a debit in the books. Detect tries both and keeps the one that matches more rows.', choices: [
      { value: 'auto', label: 'Detect' }, { value: 'same', label: 'Same in both files' }, { value: 'opposite', label: `Opposite: ${lb} has the reverse sign` }, { value: 'ignore', label: 'Ignore signs (compare sizes)' }] },
    { id: 'amountDate', label: 'Also match rows without a matching key on amount and date', kind: 'toggle', default: d.amountDate, help: 'For rows whose key is empty on one side, such as payments with no invoice number. Without key columns, rows are always matched this way.' },
    { id: 'manyToOne', label: 'Lines that may add up to one', kind: 'number', default: d.manyToOne, min: 0, max: 8, help: 'Finds 2 up to this many lines on one side whose total equals one line on the other (a deposit of several cheques, one payment for several invoices), within the date window. 0 turns it off. Offered as suggestions.' },
    { id: 'sumByKey', label: 'Add up rows with the same key first', kind: 'toggle', default: d.sumByKey, help: 'For settlement lines per order, an invoice per tax rate, or stock counted in several bins.' },
    { id: 'keyMode', label: 'Keys', kind: 'select', default: d.keyMode, choices: [
      { value: 'document', label: 'Document numbers: ignore prefixes, punctuation and leading zeros (INV-00042 = 42)' }, { value: 'exact', label: 'Exact, ignoring case and spaces' }] },
    { id: 'fuzzy', label: 'Suggest pairs with similar keys from', kind: 'range', default: d.fuzzy, min: 0, max: 100, unit: '% similar', help: 'Typos and different prefixes or years ("RR/23-24/0451" and "451"). 0 turns it off.' },
    { id: 'suggestTolerance', label: 'Suggest pairs whose amounts differ by up to', kind: 'number', default: d.suggestTolerance, min: 0, step: 0.01, unit: amountUnit, help: 'Bank fees taken from a transfer, short payments. 0 turns it off.' },
    { id: 'accept', label: 'Accept suggestions', kind: 'text', default: '', placeholder: 'all, or 1, 3-5', help: 'Numbers from the Suggested tab. Accepted pairs move to Matched.' },
    { id: 'reject', label: 'Reject suggestions', kind: 'text', default: '', placeholder: '2, 6', help: 'Rejected pairs go back to the unmatched lists.' },
    { id: 'textA', label: `Description column in ${la}`, kind: 'text', default: '', placeholder: 'found from the headers', help: 'Used to choose between rows with the same amount. "-" for none.' },
    { id: 'textB', label: `Description column in ${lb}`, kind: 'text', default: '', placeholder: 'found from the headers' },
  ];
  if (p === 'bank') opts.push(
    { id: 'openingA', label: `${la} opening balance`, kind: 'text', default: '', placeholder: '0.00', help: 'For the closing and adjusted balances in the summary.' },
    { id: 'openingB', label: `${lb} opening balance`, kind: 'text', default: '', placeholder: '0.00' },
  );
  opts.push(
    { id: 'decimal', label: 'Decimal separator', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect' }, { value: 'point', label: 'Point (1,234.56)' }, { value: 'comma', label: 'Comma (1.234,56)' }] },
    { id: 'dateOrder', label: 'Dates with slashes or dots', kind: 'select', default: 'auto', help: 'ISO dates (2024-03-31) and dates with month names are always read correctly.', choices: [
      { value: 'auto', label: 'Detect' }, { value: 'dmy', label: 'Day first (31/03/2024)' }, { value: 'mdy', label: 'Month first (03/31/2024)' }, { value: 'ymd', label: 'Year first (24/03/31)' }] },
    { id: 'skipA', label: `Lines above the header in ${la}`, kind: 'number', default: 0, min: 0, max: 100, help: 'Bank exports often start with the account name and period.' },
    { id: 'skipB', label: `Lines above the header in ${lb}`, kind: 'number', default: 0, min: 0, max: 100 },
    { id: 'sheetA', label: `Sheet in Excel file ${la}`, kind: 'text', default: '', placeholder: 'first sheet' },
    { id: 'sheetB', label: `Sheet in Excel file ${lb}`, kind: 'text', default: '', placeholder: 'first sheet' },
  );
  return opts;
}

function reconcileInputs(p: PresetId): InputSpec[] {
  const [la, lb] = PRESETS[p].labels;
  return [
    { id: 'a', kind: 'code', language: 'csv', label: `${la} (CSV)`, sample: SAMPLES[p][0] },
    { id: 'b', kind: 'code', language: 'csv', label: `${lb} (CSV)`, sample: SAMPLES[p][1] },
    { id: 'fileA', kind: 'file', label: `Or the ${la.toLowerCase()} file`, accept: ACCEPT, hint: 'CSV or Excel, read on this device. Used instead of the text above.' },
    { id: 'fileB', kind: 'file', label: `Or the ${lb.toLowerCase()} file`, accept: ACCEPT, hint: 'CSV or Excel, read on this device. Used instead of the text above.' },
  ];
}

async function runReconcile(ctx: RunContext, p: PresetId): Promise<Output> {
  const { a, b } = await bothSides(ctx);
  const o = ctx.opt;
  const s = (v: unknown) => String(v ?? '');
  const out = await runMatchJob({ kind: 'reconcile', job: {
    a, b, preset: p, keyMode: o.keyMode === 'exact' ? 'exact' : 'document', sumByKey: !!o.sumByKey,
    decimal: o.decimal ?? 'auto', dateOrder: o.dateOrder ?? 'auto',
    sideA: { key: s(o.keyA), amount: s(o.amountA), date: s(o.dateA), text: s(o.textA), skip: Number(o.skipA ?? 0) },
    sideB: { key: s(o.keyB), amount: s(o.amountB), date: s(o.dateB), text: s(o.textB), skip: Number(o.skipB ?? 0) },
    match: {
      tolerance: Number(o.tolerance ?? 0), tolerancePct: Number(o.tolerancePct ?? 0), window: o.useDates ? Number(o.window ?? 0) : -1, sign: o.sign ?? 'auto',
      amountDate: !!o.amountDate, manyToOne: Number(o.manyToOne ?? 0), fuzzy: Number(o.fuzzy ?? 0), suggestTolerance: Number(o.suggestTolerance ?? 0),
      accept: s(o.accept), reject: s(o.reject),
    },
    openingA: s(o.openingA), openingB: s(o.openingB),
  } }, ctx.signal);
  const sh = out.sheets;
  const ordered = [sh.matched, sh.differences, sh.suggested, sh.unmatchedA, sh.unmatchedB, ...(sh.skipped.rows.length ? [sh.skipped] : [])];
  const xlsx = await workbook(ordered, out.summary);
  const base = { bank: 'bank-reconciliation', vendor: 'statement-reconciliation', gstr2b: 'gstr-2b-reconciliation', stock: 'stock-count-reconciliation', marketplace: 'settlement-reconciliation', generic: 'reconciliation' }[p];
  const parts: { title: string; output: Output }[] = [
    { title: 'Summary', output: kv(out.summary) },
    preview(sh.matched, 'Matched', out.counts.matched),
    ...(sh.differences.rows.length || PRESETS[p].key.length ? [preview(sh.differences, p === 'stock' ? 'Variances' : 'Differences', out.counts.differences)] : []),
    preview(sh.suggested, 'Suggested to review', out.counts.pending),
    preview(sh.unmatchedA),
    preview(sh.unmatchedB),
    ...(sh.skipped.rows.length ? [preview(sh.skipped)] : []),
    { title: 'Download', output: { kind: 'files', files: [{ blob: xlsx, filename: `${base}.xlsx` }] } },
  ];
  return { kind: 'multi', parts };
}

const COMMON_NOTES = [
  'Amounts are read with a decimal point or a decimal comma (detected per file, or set it), with any thousands separator, currency signs or codes, brackets or a trailing minus for negatives, and DR / CR.',
  'Dates are read as ISO (2024-03-31), day first or month first (detected from values above 12, or set it), with month names in several languages, or as Excel dates.',
  'Matching is one-to-one: each row is used once. Exact amounts and the nearest dates are paired first, so duplicates and repeated amounts pair up in date order and the extra rows stay unmatched.',
  'Suggestions (similar keys, small amount differences, several lines adding up to one) are never matched until you accept them: type their numbers, or "all", into Accept suggestions. The download follows your decisions.',
  'Large files are matched in a background thread, so the page stays responsive. Everything runs on this device; nothing is uploaded.',
  'The tolerances and date window are options of this tab: save the tab to a collection to reuse them next month.',
];

function reconcileMode(p: PresetId, m: Pick<Mode, 'id' | 'name' | 'description' | 'keywords' | 'help'>): Mode {
  return { ...m, inputs: reconcileInputs(p), options: reconcileOptions(p), help: { ...m.help, notes: [...(m.help?.notes ?? []), ...COMMON_NOTES] }, run: (ctx) => runReconcile(ctx, p) };
}

// ---- fuzzy match and dedupe ----------------------------------------------------------------------

const NAMES_A = `id,company,city
1,Acme Inc.,Boston
2,Globex Corporation,Springfield
3,Initech LLC,Austin
4,Umbrella Corp,Raccoon City
5,Hooli,Palo Alto
6,Wayne Enterprises,Gotham`;
const NAMES_B = `account,name,owner
A-17,ACME INC,Rita
A-22,Globex Corp.,Sam
A-31,Initech,Lee
A-40,Umbrela Corporation,Ann
A-51,Stark Industries,Tony
A-66,Enterprises Wayne,Bruce`;
const DEDUPE_SAMPLE = `id,company,city
1,Acme Inc.,Boston
2,ACME Inc,Boston
3,Acme Incorporated,Boston
4,Globex Corporation,Springfield
5,Globex Corp.,Springfield
6,Initech,Austin
7,Inittech,Austin
8,Hooli,Palo Alto
9,Wayne Enterprises,Gotham
10,Enterprises Wayne,Gotham`;

const fuzzyMatch: Mode = {
  id: 'fuzzy-match', name: 'Fuzzy match two lists',
  description: 'Match two lists of names, companies or addresses that are spelled differently, with a similarity score and a review queue.',
  keywords: ['fuzzy match', 'fuzzy lookup', 'fuzzy vlookup', 'fuzzy join', 'approximate match', 'match names', 'match company names', 'similar names', 'record linkage', 'entity resolution', 'token sort', 'levenshtein', 'match customer lists'],
  help: {
    summary: 'Pairs the rows of two lists whose names are the same or nearly the same: "Acme Inc." and "ACME INC", "Umbrella Corp" and "Umbrela Corporation". Exact matches after normalising are paired at once; similar ones are suggested with a score for you to accept or reject.',
    steps: [
      'Paste or choose list A and list B (CSV or Excel).',
      'Name the column to compare in each. Several columns (first name, last name) are joined with a space.',
      'Set the lowest similarity to suggest. 85 catches typos and abbreviations; lower finds more but with more wrong pairs.',
      'Read the Suggested tab, then type the numbers to accept or reject, or "all". Download the workbook, or list A with its matches.',
    ],
    example: { input: 'A: Umbrella Corp · B: Umbrela Corporation', output: 'Suggestion 1, score 94 (with legal suffixes ignored)' },
    notes: [
      'Normalising: case, accents, punctuation and word order are ignored ("Wayne Enterprises" = "Enterprises Wayne"); with "Ignore legal suffixes", Inc, Ltd, LLC, GmbH, Pvt and the like are dropped too.',
      'The score is a token-sort similarity from 0 to 100: 100 minus the edit distance as a share of the longer text, after sorting the words.',
      'Candidates are found through shared three-letter pieces, so 100,000 rows on each side are matched without comparing every pair. Large files run in a background thread.',
      'Each row of B is used once unless you turn that off; then B works as a lookup table, as VLOOKUP does.',
    ] },
  inputs: [
    { id: 'a', kind: 'code', language: 'csv', label: 'List A (CSV)', sample: NAMES_A },
    { id: 'b', kind: 'code', language: 'csv', label: 'List B (CSV)', sample: NAMES_B },
    { id: 'fileA', kind: 'file', label: 'Or file A', accept: ACCEPT, hint: 'CSV or Excel. Used instead of the text above.' },
    { id: 'fileB', kind: 'file', label: 'Or file B', accept: ACCEPT, hint: 'CSV or Excel. Used instead of the text above.' },
  ],
  options: [
    { id: 'keyA', label: 'Column to compare in A', kind: 'text', default: 'company', help: 'Name or number from 1. Several: separate with commas; they are joined with a space.' },
    { id: 'keyB', label: 'Column to compare in B', kind: 'text', default: 'name', placeholder: 'Same as in A' },
    { id: 'threshold', label: 'Suggest pairs from', kind: 'range', default: 85, min: 50, max: 100, unit: '% similar' },
    { id: 'legal', label: 'Ignore legal suffixes (Inc, Ltd, GmbH)', kind: 'toggle', default: true },
    { id: 'oneToOne', label: 'Use each row of B once', kind: 'toggle', default: true },
    { id: 'acceptAbove', label: 'Accept suggestions scoring at least', kind: 'number', default: 100, min: 50, max: 100, help: '100 accepts none on its own: you review them all.' },
    { id: 'accept', label: 'Accept suggestions', kind: 'text', default: '', placeholder: 'all, or 1, 3-5' },
    { id: 'reject', label: 'Reject suggestions', kind: 'text', default: '', placeholder: '2, 6' },
    { id: 'sheetA', label: 'Sheet in Excel file A', kind: 'text', default: '', placeholder: 'first sheet' },
    { id: 'sheetB', label: 'Sheet in Excel file B', kind: 'text', default: '', placeholder: 'first sheet' },
  ],
  run: async (ctx) => {
    const { a, b } = await bothSides(ctx);
    const o = ctx.opt;
    const out = await runMatchJob({ kind: 'fuzzy', job: {
      a, b, keyA: String(o.keyA ?? ''), keyB: String(o.keyB ?? ''), threshold: Number(o.threshold ?? 85), legal: o.legal !== false,
      oneToOne: o.oneToOne !== false, acceptAbove: o.acceptAbove === 100 || o.acceptAbove == null ? 101 : Number(o.acceptAbove), accept: String(o.accept ?? ''), reject: String(o.reject ?? ''),
    } }, ctx.signal);
    const sh = out.sheets;
    const xlsx = await workbook([sh.matched, sh.suggested, sh.unmatchedA, sh.unmatchedB, sh.joined], out.summary);
    return { kind: 'multi', parts: [
      { title: 'Summary', output: kv(out.summary) },
      preview(sh.suggested, 'Suggested to review', out.counts.pending),
      preview(sh.matched),
      preview(sh.unmatchedA), preview(sh.unmatchedB),
      { title: 'Download', output: { kind: 'files', files: [
        { blob: xlsx, filename: 'fuzzy-match.xlsx' },
        { blob: new Blob([toCsv(sh.joined)], { type: 'text/csv;charset=utf-8' }), filename: 'list-a-with-matches.csv' },
      ] } },
    ] };
  },
};

const fuzzyDedupe: Mode = {
  id: 'fuzzy-dedupe', name: 'Fuzzy dedupe and cluster',
  description: 'Find values in one column that mean the same thing ("Acme Inc." / "ACME, Inc"), grouped into clusters with a representative, to review before merging.',
  keywords: ['fuzzy dedupe', 'fuzzy duplicates', 'dedupe', 'deduplicate', 'near duplicates', 'cluster', 'clustering', 'openrefine', 'key collision', 'fingerprint', 'ngram', 'phonetic', 'soundex', 'clean company names', 'normalize names', 'merge duplicates'],
  help: {
    summary: 'Groups the spellings in a column that are probably the same thing into clusters, each with a representative (the most common spelling), and adds a cluster number to every row. Nothing is merged until you choose: review the clusters, keep apart the ones that are wrong, then download.',
    steps: [
      'Paste a CSV or choose a CSV or Excel file, and name the column (or columns) to compare.',
      'Choose a method. Similarity finds typos and abbreviations; Fingerprint only groups values that differ in case, punctuation or word order.',
      'Read the Clusters tab. Type the numbers of clusters that are not duplicates into "Keep apart".',
      'Download the rows with Cluster, Cluster size and Representative columns, or turn on "Replace with the representative".',
    ],
    example: { input: 'Acme Inc. · ACME Inc · Acme Incorporated · Initech · Inittech', output: 'Cluster 1: Acme Inc. (3 spellings), cluster 2: Initech (2)' },
    notes: [
      'Methods, as in OpenRefine: Fingerprint (key collision: case, accents, punctuation, word order and repeated words ignored), N-gram (letter pairs: also catches spacing such as "Mc Donald"), Phonetic (Soundex of each word: "Smith" and "Smyth") and Similarity (fingerprint, then token-sort similarity at or above the threshold).',
      'Clusters are built transitively: if A is like B and B like C, all three are one cluster. The Similarity column shows how close each spelling is to the representative, so a loose chain stands out.',
      'For 100,000 rows only the distinct spellings are compared, through shared three-letter pieces, in a background thread.',
    ] },
  inputs: [
    { id: 'src', kind: 'code', language: 'csv', label: 'CSV', sample: DEDUPE_SAMPLE },
    { id: 'file', kind: 'file', label: 'Or a CSV or Excel file', accept: ACCEPT, hint: 'Read on this device. Used instead of the text above.' },
  ],
  options: [
    { id: 'column', label: 'Column to compare', kind: 'text', default: 'company', help: 'Name or number from 1. Several (name, city): separate with commas; they are joined with a space.' },
    { id: 'method', label: 'Method', kind: 'select', default: 'similarity', choices: [
      { value: 'similarity', label: 'Similarity (typos and abbreviations)' }, { value: 'fingerprint', label: 'Fingerprint (case, punctuation, word order)' },
      { value: 'ngram', label: 'N-gram (spacing and small typos)' }, { value: 'phonetic', label: 'Phonetic (sounds alike)' }] },
    { id: 'threshold', label: 'Similar from', kind: 'range', default: 85, min: 50, max: 100, unit: '%', showIf: (o) => (o.method ?? 'similarity') === 'similarity' },
    { id: 'legal', label: 'Ignore legal suffixes (Inc, Ltd, GmbH)', kind: 'toggle', default: true },
    { id: 'reject', label: 'Keep apart', kind: 'text', default: '', placeholder: 'cluster numbers: 3, 7', help: 'Clusters that are not duplicates after all. Their spellings get numbers of their own (3.1, 3.2).' },
    { id: 'replace', label: 'Replace with the representative', kind: 'toggle', default: false, help: 'Writes the representative into the compared column instead of adding a column. Only with one compared column.' },
    { id: 'sheet', label: 'Sheet in an Excel file', kind: 'text', default: '', placeholder: 'first sheet' },
  ],
  run: async (ctx) => {
    const t = await readSideTable(ctx, 'src', 'file', String(ctx.opt.sheet ?? ''));
    if (!t) throw new Idle();
    const out = await runMatchJob({ kind: 'dedupe', job: { t, column: String(ctx.opt.column ?? ''), method: ctx.opt.method ?? 'similarity', threshold: Number(ctx.opt.threshold ?? 85), legal: ctx.opt.legal !== false, reject: String(ctx.opt.reject ?? ''), replace: !!ctx.opt.replace } }, ctx.signal);
    const { clusters, rows } = out.sheets;
    const xlsx = await workbook([clusters, rows], out.summary);
    return { kind: 'multi', parts: [
      { title: 'Summary', output: kv(out.summary) },
      preview(clusters, 'Clusters', out.counts.clusters),
      preview(rows),
      { title: 'Download', output: { kind: 'files', files: [
        { blob: xlsx, filename: 'dedupe-clusters.xlsx' },
        { blob: new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }), filename: 'rows-with-clusters.csv' },
      ] } },
    ] };
  },
};

export default defineTool({
  id: 'reconcile', name: 'Reconcile & Match', category: 'data', icon: 'Scale',
  description: 'Reconcile a bank statement with the books, a vendor statement with the ledger, GSTR-2B with the purchase register or a stock count with the system, with amount tolerance, a date window, many-to-one matching and a review queue. Also fuzzy matching of two lists and fuzzy dedupe.',
  keywords: ['reconcile', 'reconciliation', 'bank reconciliation', 'bank rec', 'match transactions', 'month end', 'month-end close', 'matching', 'tolerance', 'unmatched', 'excel', 'csv', 'accounting', 'audit'],
  modes: [
    reconcileMode('bank', {
      id: 'bank-reconciliation', name: 'Bank reconciliation',
      description: 'Match a bank statement with the cash book or ledger by amount and date (± days), including deposits made of several cheques, and get the reconciliation summary.',
      keywords: ['bank reconciliation', 'bank rec', 'bank statement', 'cash book', 'ledger', 'brs', 'bank reconciliation statement', 'outstanding cheques', 'deposits in transit', 'match bank transactions', 'quickbooks', 'xero', 'tally'],
      help: {
        summary: 'Matches the lines of a bank statement with your cash book or general ledger export by amount and date, allowing a few days for clearing. It shows what matched, what is only on the statement (fees, interest, direct debits to record), what is only in the books (outstanding cheques, deposits in transit), and the adjusted balances.',
        steps: [
          'Paste or choose the bank statement and the books export (CSV or Excel). Columns are found from their names: Date, Amount, or Debit and Credit, Description.',
          'Set the date window (3 days by default) and, if amounts can differ, a tolerance.',
          'Enter the opening balances for the closing and adjusted balances.',
          'Review the Suggested tab (lines that add up to one deposit or payment), accept or reject by number, then download the workbook.',
        ],
        example: { input: 'Bank: 08/03 deposit 750.00 · Books: 07/03 cheque 500.00 and 07/03 cheque 250.00', output: 'Suggestion 1: 2 lines of B add up to 1 of A' },
      } }),
    reconcileMode('vendor', {
      id: 'vendor-statement-reconciliation', name: 'Vendor or customer statement',
      description: 'Match a supplier or customer statement with your AP or AR ledger by invoice number (INV-00042 = 42), with a tolerance on amounts and a list of differences.',
      keywords: ['vendor statement', 'vendor statement reconciliation', 'supplier statement', 'supplier reconciliation', 'customer statement', 'ap reconciliation', 'ar reconciliation', 'accounts payable', 'accounts receivable', 'invoice matching', 'statement of account', 'duplicate payment'],
      help: {
        summary: 'Matches the lines of a supplier (or customer) statement with your ledger by document number, after dropping prefixes, punctuation and leading zeros, so "INV-00101" matches "101". Amounts within the tolerance are matched; the same invoice with a different amount is listed under Differences, the disputes to raise.',
        steps: [
          'Paste or choose the statement and your ledger export.',
          'Check the key columns found (invoice or document number) and the tolerance (1.00 by default).',
          'Payments without an invoice number are matched on amount; payments covering several invoices are suggested.',
          'Read Differences and the two "Only in" tabs: invoices you have not booked, or the supplier has not.',
        ],
        example: { input: 'Statement: INV-00103 2310.00 · Ledger: 0103 2130.00', output: 'Differences: same key, amount differs, 180.00' },
      } }),
    reconcileMode('gstr2b', {
      id: 'gstr-2b-reconciliation', name: 'GSTR-2B vs purchase register (India)',
      description: 'India GST: match GSTR-2B with the purchase register by supplier GSTIN and invoice number, with tax totals, to find input tax credit at risk.',
      keywords: ['gstr-2b', 'gstr 2b', 'gstr2b', 'gstr-2a', 'gst reconciliation', 'itc reconciliation', 'input tax credit', 'purchase register', 'gstin', 'india gst', 'gst portal'],
      help: {
        summary: 'Matches the GSTR-2B download (or 2A) with your purchase register by supplier GSTIN and invoice number, comparing the tax (IGST + CGST + SGST). Invoices only in your register are input tax credit at risk until the supplier files them; invoices only in 2B are missing from your books.',
        steps: [
          'Download GSTR-2B as Excel from the GST portal, open the B2B sheet and choose it here (set the sheet and the lines above the header, as the portal file has title rows).',
          'Choose your purchase register. GSTIN, invoice number and tax columns are found from their names; name them if not.',
          'Invoice numbers are compared without prefixes, punctuation and leading zeros; similar numbers ("RR/23-24/0451" and "451") are suggested.',
          'Register lines of one invoice (one per tax rate) are added up first. Download the workbook with matched, differences and the two "only in" lists.',
        ],
        example: { input: '2B: 07AAGFF2194N1Z1 FK0099812 tax 450.00 · Register: same GSTIN and bill, IGST 405', output: 'Differences: 45.00' },
        notes: ['A regional preset of the same engine as the other reconciliations: it only sets the columns and tolerances.'],
      } }),
    reconcileMode('stock', {
      id: 'stock-count-reconciliation', name: 'Stock count vs system',
      description: 'Compare a physical stock count with system stock by SKU and list the quantity variances, items not counted and items not in the system.',
      keywords: ['stock count', 'stock reconciliation', 'inventory reconciliation', 'cycle count', 'stocktake', 'physical inventory', 'inventory variance', 'quantity variance', 'sku'],
      help: {
        summary: 'Adds up the counted quantity per SKU (from several bins or count sheets) and compares it with the quantity on hand in the system. Variances, items not counted and items counted but not in the system each get their own tab.',
        steps: ['Paste or choose the count sheet and the system export.', 'Check the SKU and quantity columns found.', 'Set a tolerance in units if small differences are acceptable.', 'Download the workbook; Variances shows count minus system.'],
        example: { input: 'Count: A-100 24 (B1) + 6 (B7) · System: A-100 30', output: 'Matched' },
      } }),
    reconcileMode('marketplace', {
      id: 'marketplace-settlement-reconciliation', name: 'Marketplace settlement vs orders',
      description: 'Add up marketplace settlement lines per order and compare them with your orders, to find missing payouts and fees.',
      keywords: ['marketplace settlement', 'amazon settlement', 'shopify payouts', 'payout reconciliation', 'settlement report', 'stripe payouts', 'missing payouts', 'marketplace fees', 'order reconciliation'],
      help: {
        summary: 'Adds up the settlement lines of each order (principal, commission, fees) and compares the net with your order total. Orders never paid out, payouts with no order, and the fee taken from each order are listed.',
        steps: ['Paste or choose the settlement report and your order export.', 'Check the order ID and amount columns found.', 'Set a percentage tolerance for expected fees, or keep 0 to see every fee under Differences.', 'Download the workbook.'],
        example: { input: 'Settlement 402-111: 59.99 - 9.00 - 3.50 · Order 402-111: 59.99', output: 'Differences: -12.50' },
      } }),
    reconcileMode('generic', {
      id: 'reconcile-tables', name: 'Reconcile two tables',
      description: 'Any two tables: match on a key, an amount within a tolerance and a date within a window, with matched, differences, suggestions and unmatched rows.',
      keywords: ['reconcile two files', 'reconcile two sheets', 'match two tables', 'tolerance match', 'amount tolerance', 'date window', 'many to one', 'compare two excel files amounts', 'intercompany reconciliation'],
      help: {
        summary: 'The general form of the reconcile engine: rows are paired on a key column (when there is one), then on amount within a tolerance and date within a window. Several rows that add up to one can be suggested. Every outcome gets its own tab and its own sheet in the download.',
        steps: ['Paste or choose the two files.', 'Name the key, amount and date columns, or let them be found from the names.', 'Set the tolerance and the date window.', 'Review suggestions, then download.'],
        example: { input: 'A: 1002 99.90 · B: 1002 99.00', output: 'Differences: same key, amount differs, 0.90' },
      } }),
    fuzzyMatch,
    fuzzyDedupe,
  ],
});
