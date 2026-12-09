// Run functions of anonymise.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { fmt } from '~/tools/_shared/files';
import { toCsv, type Table } from './_csv';
import { parseCsvAsync } from './_parse';
import { anonymise, parseRules, randomSalt, rulesText, suggestRules } from './_anonymise';

/** A salt for this session, used while the Salt box is empty: shown in the summary, so a run can be repeated. */
const SESSION_SALT = randomSalt();
const PREVIEW_ROWS = 200;
const SHEET_EXT = /\.(xlsx|xlsm|xlsb|xls|ods)$/i;
const NUMERIC_OK = new Set(['keep', 'round', 'suppress', 'band']);

async function readTable(ctx: RunContext): Promise<{ t: Table; name: string; excel: boolean }> {
  const f = ctx.files.file?.[0];
  if (f && SHEET_EXT.test(f.name)) {
    const E = await import('~/tools/office/_excel');
    const X = await E.loadXlsx();
    const wb = await E.readBook(X, f);
    const sheet = E.findSheet(wb, String(ctx.opt.sheet ?? ''));
    const rows = E.sheetTable(X, wb, wb.Sheets[sheet]).map((r) => r.map((v) => (v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v))));
    if (!rows.length) throw new Idle('This sheet is empty');
    const { columns, data } = E.withHeader(rows, true);
    return { t: { columns, rows: data as string[][] }, name: f.name, excel: true };
  }
  if (!f && !(ctx.input.src ?? '').trim()) throw new Idle();
  const p = await parseCsvAsync(f ?? ctx.input.src, { header: true, signal: ctx.signal });
  if (!p.columns.length) throw new Idle();
  return { t: { columns: p.columns, rows: p.rows }, name: f?.name ?? 'data.csv', excel: false };
}

async function xlsxBlob(columns: string[], rows: string[][], methods: Map<string, string>): Promise<Blob> {
  const E = await import('~/tools/office/_excel');
  const X = await E.loadXlsx();
  // Numbers and dates go back as real values only in columns that were kept or stayed numeric, so a hash such as 12e45 never turns into a number.
  const typed = columns.map((c) => NUMERIC_OK.has((methods.get(c) ?? 'keep').split(' ')[0]));
  const cells = [columns.map((c) => E.cellOf(c)), ...rows.map((r) => r.map((v, i) => (v === '' ? undefined : typed[i] ? E.detectCell(v) : E.cellOf(v))))];
  const ws = E.cellsToSheet(X, cells);
  E.autoWidths(X, ws);
  E.setFilter(X, ws);
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, 'Anonymised');
  return E.writeBook(X, wb, { header: true, freeze: true });
}

export async function runAnonymiseColumns(ctx: RunContext): Promise<Output> {
  const { t, name, excel } = await readTable(ctx);
  const typed = String(ctx.opt.rules ?? '').trim();
  const rules = typed ? parseRules(typed) : suggestRules(t);
  const salt = String(ctx.opt.salt ?? '') || SESSION_SALT;
  const res = await anonymise(t, rules, {
    salt, hashLength: Number(ctx.opt.hashLength ?? 16), shiftDays: Number(ctx.opt.shiftDays ?? 365), person: ctx.opt.person,
    dateOrder: ctx.opt.dateOrder, maskChar: ctx.opt.maskChar, kColumns: ctx.opt.kColumns, k: Number(ctx.opt.k ?? 5), kAction: ctx.opt.kAction,
  }, ctx.signal);

  const base = name.replace(/\.[^.]+$/, '') || 'data';
  const fmtOut = ctx.opt.format === 'same' || !ctx.opt.format ? (excel ? 'xlsx' : 'csv') : ctx.opt.format;
  const files: { blob: Blob; filename: string }[] = [];
  if (fmtOut === 'csv' || fmtOut === 'both') files.push({ blob: new Blob([toCsv(res)], { type: 'text/csv;charset=utf-8' }), filename: `${base}-anonymised.csv` });
  if (fmtOut === 'xlsx' || fmtOut === 'both') files.push({ blob: await xlsxBlob(res.columns, res.rows, new Map(res.report.map((r) => [r.column, r.method]))), filename: `${base}-anonymised.xlsx` });
  if (ctx.opt.keyFile && res.keys.length) files.push({ blob: new Blob([toCsv({ columns: ['column', 'original', 'pseudonym'], rows: res.keys })], { type: 'text/csv;charset=utf-8' }), filename: `${base}-pseudonym-key.csv` });

  const changed = res.report.filter((r) => r.method !== 'keep');
  const summary: Output = { kind: 'kv', hero: true, rows: [
    { label: 'Rows', value: fmt(res.rows.length), hint: res.rows.length !== t.rows.length ? `${fmt(t.rows.length - res.rows.length)} removed by the k-anonymity check` : undefined },
    { label: 'Columns changed', value: `${fmt(changed.length)} of ${fmt(t.columns.length)}` },
    ...changed.map((r) => ({ label: r.column, value: r.method, hint: r.method === 'drop' ? 'removed' : `${fmt(r.changed)} cells changed` })),
    { label: 'Salt', value: salt, hint: ctx.opt.salt ? 'yours' : 'random for this session: copy it into Salt to repeat these results' },
    ...(res.kColumns.length ? [{ label: `Rows in groups smaller than ${ctx.opt.k ?? 5}`, value: fmt(res.rowsInSmallGroups), hint: res.kColumns.join(', ') }] : []),
    ...res.warnings.map((w) => ({ label: 'Check', value: w })),
  ].map((r) => (r.hint === undefined ? { label: r.label, value: r.value } : r)) };

  const parts: { title: string; output: Output }[] = [
    { title: res.rows.length > PREVIEW_ROWS ? `Preview (first ${PREVIEW_ROWS} rows)` : 'Preview', output: { kind: 'table', columns: res.columns, rows: res.rows.slice(0, PREVIEW_ROWS) } },
    { title: 'Download', output: { kind: 'files', files } },
    { title: 'Summary', output: summary },
    { title: typed ? 'Rules' : 'Rules (suggested)', output: { kind: 'code', value: `${typed ? '' : '# Suggested from the column names. Copy into Rules and edit.\n'}${rulesText(rules)}\n`, filename: 'anonymise-rules.txt' } },
  ];
  if (res.kColumns.length) parts.push({ title: `Small groups (${fmt(res.smallGroups.length)})`, output: { kind: 'table', columns: [...res.kColumns, 'Rows'], rows: res.smallGroups.slice(0, 1000).map((g) => [...g.values, g.rows]) } });
  return { kind: 'multi', parts };
}
