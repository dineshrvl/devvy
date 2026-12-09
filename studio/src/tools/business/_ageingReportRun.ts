// Run functions of ageing-report.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { fmt } from '~/tools/_shared/files';
import { ageing } from '~/tools/data/_ageing';
import { isoDay, parseDay, today } from '~/tools/data/_values';
import { readSideTable, workbook } from '~/tools/data/_sheets';

/** The default "Amount - Paid" applies only when the file has those columns; otherwise the amount is found from the headers. */
function amountFits(columns: string[], expr: string): boolean {
  const names = expr.split(/\s+[+-]\s+/).map((s) => s.trim().toLowerCase());
  const have = new Set(columns.map((c) => c.toLowerCase()));
  return names.every((n) => have.has(n) || (/^\d+$/.test(n) && +n >= 1 && +n <= columns.length));
}

export async function runAgeingReport(ctx: RunContext): Promise<Output> {
  const t = await readSideTable(ctx, 'src', 'file', String(ctx.opt.sheet ?? ''));
  if (!t) throw new Idle();
  const asOfText = String(ctx.opt.asOf ?? '').trim();
  const asOf = asOfText ? parseDay(asOfText.slice(0, 10)) : today();
  if (Number.isNaN(asOf)) throw new Error(`"${asOfText}" is not a date.`);
  const out = ageing({
    t, asOf, party: ctx.opt.party, date: ctx.opt.date, due: ctx.opt.due, doc: ctx.opt.doc, terms: Number(ctx.opt.terms ?? 30),
    amount: String(ctx.opt.amount ?? '').trim() && amountFits(t.columns, String(ctx.opt.amount)) ? String(ctx.opt.amount) : '',
    basis: ctx.opt.basis === 'invoice' ? 'invoice' : 'due', buckets: String(ctx.opt.buckets ?? '30, 60, 90'), decimal: ctx.opt.decimal, dateOrder: ctx.opt.dateOrder,
  });
  const { byParty, detail, skipped } = out.sheets;
  const xlsx = await workbook([byParty, detail, ...(skipped.rows.length ? [skipped] : [])], out.summary);
  const parts: { title: string; output: Output }[] = [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: out.summary.map((r) => (r.hint ? r : { label: r.label, value: r.value })) } },
    { title: `By ${byParty.columns[0].toLowerCase()} (${fmt(byParty.rows.length - 2)})`, output: { kind: 'table', columns: byParty.columns, rows: byParty.rows.slice(0, 2000), filename: 'ageing-by-party.csv' } },
    { title: `Invoices (${fmt(detail.rows.length)})`, output: { kind: 'table', columns: detail.columns, rows: detail.rows.slice(0, 2000), filename: 'ageing-invoices.csv' } },
    ...(skipped.rows.length ? [{ title: `Skipped (${fmt(skipped.rows.length)})`, output: { kind: 'table' as const, columns: skipped.columns, rows: skipped.rows } }] : []),
    { title: 'Download', output: { kind: 'files', files: [{ blob: xlsx, filename: `ageing-${isoDay(asOf)}.xlsx` }] } },
  ];
  return { kind: 'multi', parts };
}
