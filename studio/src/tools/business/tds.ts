import { defineTool, type KvRow } from '~/core/types';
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

const SECTION_CHOICES = [{ value: '192', label: '192 Salary (392 in the 2025 Act)' }, ...TDS.map((r) => ({ value: r.id, label: `${r.section} ${r.what}` }))];

export default defineTool({
  id: 'tds-india', name: 'TDS Calculator (India)', category: 'business', icon: 'Landmark',
  description: 'Tax deducted at source in India by section (194C, 194J, 194H, 194I, 194Q, 192 salary and more): threshold check, rate with or without PAN, and the rate chart for tax year 2026-27.',
  keywords: ['tds', 'india', 'tax deducted at source', 'section 393'],
  modes: [
    { id: 'tds-calculator', name: 'TDS on a payment', description: 'TDS on one payment by section, with the threshold check and the no-PAN rate.',
      keywords: ['tds calculator', '194c', '194j', '194h', '194i', '194q', '194a', '192', 'tds on salary', 'tds on rent', 'tds on contractor', 'tds without pan', '206aa'],
      help: {
        summary: 'Works out the tax to deduct at source on a payment in India: whether the threshold is crossed, the rate for the payee type, and the higher rate when the payee has no valid PAN. For salary (section 192) it spreads the year\'s income tax over the remaining months.',
        steps: ['Pick the section (the old 1961 Act number, which is still how people refer to them; the 2025 Act reference is shown).', 'Enter this payment and what you have already paid the same payee this financial year.', 'Say whether the payee is an individual or HUF, and whether they gave a valid PAN.'],
        example: { input: '194C, payment 40,000 to a company, nothing paid before, PAN given', output: 'TDS 800 (2% of 40,000; the payment is above 30,000)' },
        notes: [
          'From 1 April 2026 TDS is in section 393 of the Income-tax Act, 2025 (salary in section 392). The CBDT says the rates and thresholds were carried over unchanged.',
          'Without a valid PAN, TDS is the higher of the normal rate and 20% (5% for 194Q and 194O).',
          'For 194C, once payments in the year pass 1 lakh, TDS is due on the earlier payments too if none was deducted. The result covers this payment; add the earlier ones yourself.',
          'Lower or nil deduction certificates, DTAA rates for non-residents, and the higher rate for non-filers are not covered.',
        ],
      },
      options: [
        { id: 'section', label: 'Section', kind: 'select', default: '194C', choices: SECTION_CHOICES },
        { id: 'amount', label: 'This payment', kind: 'number', default: 40000, min: 0, unit: '₹', showIf: (o) => o.section !== '192', help: 'For rent, the rent for the month.' },
        { id: 'before', label: 'Already paid to this payee this year', kind: 'number', default: 0, min: 0, unit: '₹', showIf: (o) => o.section !== '192' && !['194I-pm', '194I-lb', '194IB', '194IA'].includes(o.section) },
        { id: 'payee', label: 'Payee', kind: 'select', default: 'other', choices: [{ value: 'individual', label: 'Individual or HUF' }, { value: 'other', label: 'Company, firm or other' }], showIf: (o) => o.section !== '192' },
        { id: 'pan', label: 'Payee gave a valid PAN', kind: 'toggle', default: true },
        { id: 'salary', label: 'Estimated salary for the year', kind: 'number', default: 1800000, min: 0, unit: '₹/yr', showIf: (o) => o.section === '192' },
        { id: 'regime', label: 'Regime', kind: 'select', default: 'new', choices: [{ value: 'new', label: 'New regime' }, { value: 'old', label: 'Old regime' }], showIf: (o) => o.section === '192' },
        { id: 'deductions', label: 'Declared deductions (old regime)', kind: 'number', default: 0, min: 0, unit: '₹/yr', showIf: (o) => o.section === '192' && o.regime === 'old' },
        { id: 'deducted', label: 'TDS already deducted this year', kind: 'number', default: 0, min: 0, unit: '₹', showIf: (o) => o.section === '192' },
        { id: 'months', label: 'Months left in the year, this one included', kind: 'number', default: 12, min: 1, max: 12, step: 1, showIf: (o) => o.section === '192' },
      ],
      run: ({ opt }) => {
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
      } },
    { id: 'tds-rate-chart', name: 'TDS rate chart', description: 'TDS sections, thresholds and rates for tax year 2026-27.',
      keywords: ['tds rate chart', 'tds rates 2026-27', 'tds chart', 'section 393 table'],
      help: { summary: 'The common TDS sections with their 2025 Act reference, threshold and rates for individuals and others, as built into the calculator, and how each figure was checked.', notes: ['Rates as of 9 December 2026. Re-check after each Union Budget.'] },
      run: () => ({ kind: 'table', filename: 'tds-rates-2026-27.csv', columns: ['Section', '2025 Act', 'Payment', 'Threshold', 'Individual or HUF', 'Others', 'No PAN', 'Checked'],
        rows: [['192', '392', 'Salary', 'Above the basic exemption', 'Slab rates', 'Slab rates', '20% or the average rate', 'official'],
          ...TDS.map((r) => [r.section, r.newRef, r.what,
            [r.single !== undefined ? `${lakh(r.single)} a payment` : '', r.yearly !== undefined ? `${lakh(r.yearly)} a year` : '', r.monthly !== undefined ? `${lakh(r.monthly)} a month` : '', r.thresholdNote ?? ''].filter(Boolean).join('; ') || 'None',
            `${r.rateIndividual}%`, `${r.rateOther}%`, `${tdsRate(r, true, false)}%`, r.checked])] }) },
  ],
});
