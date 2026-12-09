// Run functions of tds.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type KvRow, type Output, type RunContext } from '~/core/types';
import { ratesRows } from '~/tools/_shared/regions';
import { INCOME_TAX_SOURCES, INDIA_AS_OF, INDIA_TAX, indiaTax, TDS, TDS_NO_PAN_MIN, TDS_SOURCES, type TdsRow } from '~/tools/_shared/regions/india';
import { num } from '~/tools/_shared/files';
import { moneyIn } from './payroll';

const money = moneyIn('IN');
const lakh = (n: number) => money(n);

/** The rate for a payee, with or without a PAN (section 206AA / section 397 of the 2025 Act: the higher of the rate and 20%, or 5% for 194Q and 194O). */
export function tdsRate(row: TdsRow, individual: boolean, pan: boolean): number {
  const rate = individual ? row.rateIndividual : row.rateOther;
  if (pan) return rate;
  return row.noPan ?? Math.max(rate, TDS_NO_PAN_MIN);
}

export interface TdsResult { applies: boolean; base: number; rate: number; tds: number; why: string }
/** TDS on one payment, given what was already paid to the same payee this year. */
export function tdsOn(row: TdsRow, payment: number, paidBefore: number, individual: boolean, pan: boolean): TdsResult {
  const rate = tdsRate(row, individual, pan);
  const total = paidBefore + payment;
  let applies = true, base = payment, why = row.thresholdNote ?? 'No threshold';
  if (row.id === '194Q') {
    base = Math.max(0, total - row.yearly!) - Math.max(0, paidBefore - row.yearly!);
    applies = base > 0;
    why = applies ? `On the part of the year's purchases above ${lakh(row.yearly!)}` : `Purchases this year are within ${lakh(row.yearly!)}`;
  } else if (row.monthly !== undefined) {
    applies = payment > row.monthly;
    why = applies ? `Rent is above ${lakh(row.monthly)} for the month` : `Rent is within ${lakh(row.monthly)} for the month`;
  } else if (row.single !== undefined && row.yearly !== undefined) {
    applies = payment > row.single || total > row.yearly;
    why = payment > row.single ? `The payment is above ${lakh(row.single)}` : total > row.yearly ? `Payments this year pass ${lakh(row.yearly)}` : `Within ${lakh(row.single)} a payment and ${lakh(row.yearly)} a year`;
  } else if (row.single !== undefined) {
    applies = payment > row.single;
    why = applies ? `Above ${row.thresholdNote ?? lakh(row.single)}` : `Within ${row.thresholdNote ?? lakh(row.single)}`;
  } else if (row.yearly !== undefined) {
    applies = total > row.yearly;
    why = applies ? `Payments this year pass ${lakh(row.yearly)}` : `Payments this year are within ${lakh(row.yearly)}`;
  }
  if (!applies) base = 0;
  return { applies, base, rate, tds: Math.round((base * rate) / 100), why };
}

export function runTdsCalculator({ opt }: RunContext): Output | Promise<Output> {
  if (opt.section === '192') {
    const salary = num(opt.salary, 'the salary');
    const t = indiaTax(salary, opt.regime === 'old' ? 'old' : 'new', num(opt.deductions ?? 0, 'the deductions'));
    const left = Math.max(0, t.total - num(opt.deducted ?? 0, 'the TDS deducted'));
    const months = Math.min(12, Math.max(1, Math.round(num(opt.months, 'the months'))));
    let monthly = left / months;
    const rows: KvRow[] = [];
    if (opt.pan === false && salary > 0) {
      const avg = (t.total / salary) * 100;
      monthly = Math.max(monthly, (salary / 12) * Math.max(avg, TDS_NO_PAN_MIN) / 100);
      rows.push({ label: 'No PAN', value: `At least ${TDS_NO_PAN_MIN}% of salary`, hint: 'The higher of 20% and the average rate of tax' });
    }
    return { kind: 'kv', hero: true, rows: [
      { label: 'TDS per month', value: money(Math.round(monthly)) },
      { label: 'Income tax for the year', value: money(Math.round(t.total)), hint: `${INDIA_TAX.year}, ${opt.regime === 'old' ? 'old' : 'new'} regime, with cess` },
      { label: 'Still to deduct', value: money(Math.round(left)) },
      { label: 'Taxable income', value: money(Math.round(t.taxable)) },
      ...rows,
      ...ratesRows(INDIA_AS_OF, INCOME_TAX_SOURCES),
    ] };
  }
  const row = TDS.find((r) => r.id === opt.section) ?? TDS[0];
  const individual = opt.payee === 'individual';
  const payment = num(opt.amount, 'the payment');
  const before = ['194I-pm', '194I-lb', '194IB', '194IA'].includes(row.id) ? 0 : num(opt.before ?? 0, 'the earlier payments');
  const r = tdsOn(row, payment, before, individual, opt.pan !== false);
  return { kind: 'kv', hero: true, rows: [
    { label: r.applies ? 'TDS to deduct' : 'No TDS on this payment', value: money(r.tds), hint: r.why },
    { label: 'Rate', value: `${r.rate}%`, hint: opt.pan === false ? 'No valid PAN: the higher rate applies' : individual ? 'Individual or HUF payee' : 'Company, firm or other payee' },
    { label: 'Amount TDS is worked out on', value: money(r.base) },
    { label: 'Pay to the payee', value: money(payment - r.tds) },
    { label: 'Section', value: `${row.section} (1961 Act), ${row.newRef} (2025 Act)`, hint: row.what },
    { label: 'Threshold', value: [row.single !== undefined ? `${lakh(row.single)} a payment` : '', row.yearly !== undefined ? `${lakh(row.yearly)} a year` : '', row.monthly !== undefined ? `${lakh(row.monthly)} a month` : '', row.thresholdNote ?? ''].filter(Boolean).join('; ') || 'None' },
    ...ratesRows(INDIA_AS_OF, [...TDS_SOURCES, ...(row.checked === 'secondary' ? [{ label: `Section ${row.section} figures`, url: 'https://finac.io/tds-rate-chart-2026-27/', checked: 'secondary' as const }] : [])]),
  ] };
}

export function runTdsRateChart(_ctx: RunContext): Output | Promise<Output> {
  return ({ kind: 'table', filename: 'tds-rates-2026-27.csv', columns: ['Section', '2025 Act', 'Payment', 'Threshold', 'Individual or HUF', 'Others', 'No PAN', 'Checked'],
        rows: [['192', '392', 'Salary', 'Above the basic exemption', 'Slab rates', 'Slab rates', '20% or the average rate', 'official'],
          ...TDS.map((r) => [r.section, r.newRef, r.what,
            [r.single !== undefined ? `${lakh(r.single)} a payment` : '', r.yearly !== undefined ? `${lakh(r.yearly)} a year` : '', r.monthly !== undefined ? `${lakh(r.monthly)} a month` : '', r.thresholdNote ?? ''].filter(Boolean).join('; ') || 'None',
            `${r.rateIndividual}%`, `${r.rateOther}%`, `${tdsRate(r, true, false)}%`, r.checked])] });
}
