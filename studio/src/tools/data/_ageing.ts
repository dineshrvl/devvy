/**
 * Receivables and payables ageing from an invoice list: days past due (or since the invoice) as of a
 * date, in buckets such as 0-30, 31-60, 61-90 and over 90, per customer or vendor. Reads amounts and
 * dates the way _values.ts does (decimal comma or point, day or month first).
 */
import type { Table } from './_csv';
import { amountTerms, findColumn, type Sheet } from './_reconcile';
import { columnIndex } from './_csv';
import { detectDateOrder, detectDecimal, isoDay, money, parseAmount, parseDay, toCents, type DateOrder, type Decimal } from './_values';

export interface AgeingJob {
  t: Table;
  /** Columns by name or number; empty ones are found from the headers. */
  party?: string; date?: string; due?: string; amount?: string; doc?: string;
  /** Days of credit added to the invoice date when there is no due date column. */
  terms?: number;
  /** Day number of the as-of date. */
  asOf: number;
  /** Age from the due date (days overdue) or from the invoice date. */
  basis?: 'due' | 'invoice';
  /** Upper edges of the buckets, such as "30, 60, 90". */
  buckets?: string;
  decimal?: Decimal | 'auto'; dateOrder?: DateOrder | 'auto';
}
export interface AgeingOutput {
  labels: string[];
  summary: { label: string; value: string; hint?: string }[];
  sheets: { byParty: Sheet; detail: Sheet; skipped: Sheet };
}

const PARTY = ['customer', 'customer name', 'client', 'client name', 'vendor', 'vendor name', 'supplier', 'supplier name', 'party', 'party name', 'account name', 'debtor', 'creditor', 'name', 'account'];
const DATE = ['invoice date', 'inv date', 'document date', 'doc date', 'bill date', 'date', 'posting date'];
const DUE = ['due date', 'due', 'payment due', 'due on', 'net due date', 'fälligkeit', 'vencimiento', 'échéance'];
const AMOUNT = ['balance', 'balance due', 'outstanding', 'open amount', 'amount due', 'amount outstanding', 'remaining', 'amount', 'invoice amount', 'total', 'value'];
const DOC = ['invoice number', 'invoice no', 'invoice', 'document number', 'doc no', 'bill no', 'number', 'reference', 'ref'];

/** Bucket edges from "30, 60, 90": sorted, unique, positive. */
export function bucketEdges(spec = '30, 60, 90'): number[] {
  const edges = [...new Set(spec.split(/[\s,;]+/).filter(Boolean).map((x) => {
    const n = Number(x);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`Buckets are whole numbers of days, such as 30, 60, 90. "${x}" is not.`);
    return n;
  }))].sort((a, b) => a - b);
  if (!edges.length) throw new Error('Enter at least one bucket edge, such as 30, 60, 90.');
  return edges;
}
export function bucketLabels(edges: number[]): string[] {
  return ['Not yet due', ...edges.map((e, i) => `${i ? edges[i - 1] + 1 : 0}-${e}`), `Over ${edges[edges.length - 1]}`];
}
/** Index into bucketLabels for an age in days. */
export function bucketOf(days: number, edges: number[]): number {
  if (days < 0) return 0;
  for (let i = 0; i < edges.length; i++) if (days <= edges[i]) return i + 1;
  return edges.length + 1;
}

export function ageing(job: AgeingJob): AgeingOutput {
  const { t } = job;
  const pick = (v: string | undefined, guess: string[], taken: number[] = []) => (v?.trim() ? columnIndex(t, v.trim()) : findColumn(t, guess, taken));
  const party = pick(job.party, PARTY);
  const date = pick(job.date, DATE, [party]);
  const due = job.due?.trim() === '-' ? -1 : pick(job.due, DUE, [party, date]);
  const doc = pick(job.doc, DOC, [party, date, due]);
  const amount = job.amount?.trim() ? amountTerms(t, job.amount) : (() => { const i = findColumn(t, AMOUNT, [party, date, due, doc]); return i >= 0 ? [{ col: i, sign: 1 as const }] : []; })();
  if (!amount.length) throw new Error(`Name the amount column (the open balance of each invoice). The columns are: ${t.columns.join(', ')}`);
  if (date < 0 && due < 0) throw new Error(`Name the invoice date or due date column. The columns are: ${t.columns.join(', ')}`);
  const basis = job.basis ?? 'due';
  const terms = Math.max(0, job.terms ?? 0);
  const edges = bucketEdges(job.buckets), labels = bucketLabels(edges);
  const amountCols = amount.map((a) => a.col);
  const decimal = job.decimal && job.decimal !== 'auto' ? job.decimal : detectDecimal(t.rows.flatMap((r) => amountCols.map((c) => r[c])).slice(0, 5000));
  const orderOf = (c: number) => (job.dateOrder && job.dateOrder !== 'auto' ? job.dateOrder : detectDateOrder(t.rows.slice(0, 5000).map((r) => r[c])));
  const dOrder = date >= 0 ? orderOf(date) : 'dmy', dueOrder = due >= 0 ? orderOf(due) : dOrder;

  const parties = new Map<string, { n: number; total: number; buckets: number[]; oldest: number }>();
  const detail: string[][] = [], skipped: string[][] = [];
  const totals = labels.map(() => 0);
  let grand = 0;
  t.rows.forEach((r, i) => {
    let cents = 0, ok = true, any = false;
    for (const a of amount) { const v = r[a.col] ?? ''; if (!v.trim()) continue; const x = parseAmount(v, decimal); if (Number.isNaN(x)) ok = false; else { any = true; cents += a.sign * toCents(x); } }
    const invDay = date >= 0 ? parseDay(r[date], dOrder) : NaN;
    const dueDay = due >= 0 ? parseDay(r[due], dueOrder) : NaN;
    const from = basis === 'invoice' ? invDay : !Number.isNaN(dueDay) ? dueDay : invDay + terms;
    if (!ok || !any) { skipped.push([String(i + 2), 'No amount, or an amount that could not be read', r.join(' | ')]); return; }
    if (cents === 0) return;
    if (Number.isNaN(from)) { skipped.push([String(i + 2), `No ${basis === 'invoice' || due < 0 ? 'invoice' : 'due'} date that could be read`, r.join(' | ')]); return; }
    const days = job.asOf - from;
    const b = bucketOf(days, edges);
    const name = party >= 0 ? (r[party] ?? '').trim() || '(no name)' : 'All';
    const p = parties.get(name) ?? { n: 0, total: 0, buckets: labels.map(() => 0), oldest: -Infinity };
    p.n++; p.total += cents; p.buckets[b] += cents; if (days > p.oldest) p.oldest = days;
    parties.set(name, p);
    totals[b] += cents; grand += cents;
    detail.push([name, doc >= 0 ? r[doc] ?? '' : '', isoDay(invDay), basis === 'invoice' ? '' : isoDay(Number.isNaN(dueDay) ? invDay + terms : dueDay), String(days), labels[b], money(cents), String(i + 2)]);
  });
  detail.sort((x, y) => x[0].localeCompare(y[0]) || Number(y[4]) - Number(x[4]));
  const list = [...parties.entries()].sort((x, y) => y[1].total - x[1].total || x[0].localeCompare(y[0]));
  const share = (c: number) => (grand ? `${((100 * c) / grand).toFixed(1)}%` : '');
  const byParty: Sheet = {
    name: 'By party',
    columns: [party >= 0 ? t.columns[party] : 'Party', 'Invoices', 'Total', ...labels, 'Oldest (days)'],
    rows: [
      ...list.map(([name, p]) => [name, String(p.n), money(p.total), ...p.buckets.map(money), String(p.oldest)]),
      ['Total', String(detail.length), money(grand), ...totals.map(money), ''],
      ['Share of total', '', grand ? '100.0%' : '', ...totals.map(share), ''],
    ],
  };
  const overdue = totals.slice(1).reduce((s, x) => s + x, 0);
  const late = totals[labels.length - 1];
  return {
    labels,
    summary: [
      { label: 'Open balance', value: money(grand), hint: `${detail.length} invoices from ${parties.size} ${parties.size === 1 ? 'party' : 'parties'}` },
      { label: basis === 'invoice' ? 'Older than 0 days' : 'Overdue', value: money(overdue), hint: share(overdue) },
      ...labels.map((l, k) => ({ label: l, value: money(totals[k]), hint: share(totals[k]) })),
      { label: `Over ${edges[edges.length - 1]} days, largest`, value: list.filter(([, p]) => p.buckets[labels.length - 1]).sort((x, y) => y[1].buckets[labels.length - 1] - x[1].buckets[labels.length - 1]).slice(0, 3).map(([n]) => n).join(', ') || 'none', hint: late ? money(late) : undefined },
      { label: 'As of', value: isoDay(job.asOf), hint: basis === 'invoice' ? 'age from the invoice date' : due >= 0 ? `days past the due date in ${t.columns[due]}` : `days past the invoice date + ${terms} days of credit` },
      ...(skipped.length ? [{ label: 'Skipped rows', value: String(skipped.length), hint: 'see the Skipped tab' }] : []),
    ],
    sheets: {
      byParty,
      detail: { name: 'Invoices', columns: [byParty.columns[0], doc >= 0 ? t.columns[doc] : 'Document', 'Invoice date', 'Due date', basis === 'invoice' ? 'Age (days)' : 'Days overdue', 'Bucket', 'Amount', 'Row'], rows: detail },
      skipped: { name: 'Skipped', columns: ['Row', 'Why', 'Values'], rows: skipped },
    },
  };
}
