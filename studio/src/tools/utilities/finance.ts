import { defineTool, type KvRow, type Mode, type OptionSpec, type Output } from '~/core/types';
import { kv, need, nonNeg, positive } from './_util';
import { addMonths, dayText, parseDay } from './_dates';
import { CHART_COLORS, chartOutput, hasChart, interactiveCharts, formatNumber, formatOptions, scaleWords, styleOf, type NumberStyle } from './_format';

/** Fixed monthly payment for a loan. Rate is the yearly percentage. */
export function monthlyPayment(principal: number, annualPct: number, months: number): number {
  const r = annualPct / 1200;
  if (months <= 0) return NaN;
  if (r === 0) return principal / months;
  const f = (1 + r) ** months;
  return (principal * r * f) / (f - 1);
}

export interface ScheduleRow { month: number; payment: number; interest: number; principal: number; balance: number; /** Part of `principal` that was paid on top of the scheduled instalment. */ extra?: number }

/** Month-by-month schedule. `extra` is an additional amount paid toward principal each month. */
export function amortise(principal: number, annualPct: number, months: number, extra = 0): ScheduleRow[] {
  return amortisePlan(principal, annualPct, months, { monthly: extra });
}

export interface Prepayment {
  /** Added to every instalment. */
  monthly?: number;
  /** Added once a year, with every twelfth instalment. */
  yearly?: number;
  /** A single lump sum, paid with instalment number `lumpMonth`. */
  lump?: number;
  lumpMonth?: number;
  /** What a prepayment changes: the loan ends sooner ('term', the default) or the instalment falls and the end date stays ('payment'). */
  reduce?: 'term' | 'payment';
}

/**
 * Standard reducing-balance schedule: each month interest is balance x yearly rate / 12, and the rest of the
 * instalment repays principal. Prepayments go straight to principal.
 */
export function amortisePlan(principal: number, annualPct: number, months: number, pre: Prepayment = {}): ScheduleRow[] {
  const r = annualPct / 1200;
  let pay = monthlyPayment(principal, annualPct, months);
  const rows: ScheduleRow[] = [];
  let balance = principal;
  for (let m = 1; m <= months && balance > 0.005; m++) {
    const interest = balance * r;
    const sched = Math.min(pay - interest, balance);
    let extra = (pre.monthly ?? 0) + (m % 12 === 0 ? pre.yearly ?? 0 : 0) + (pre.lump && m === Math.round(pre.lumpMonth ?? 1) ? pre.lump : 0);
    if (extra > balance - sched) extra = balance - sched;
    balance -= sched + extra;
    if (balance < 0.005) balance = 0;
    rows.push({ month: m, payment: sched + extra + interest, interest, principal: sched + extra, balance, extra });
    if (pre.reduce === 'payment' && extra > 0 && balance > 0 && m < months) pay = monthlyPayment(balance, annualPct, months - m);
  }
  return rows;
}

/** Yearly rate (nominal, in percent) at which `months` payments of `payment` repay `received`. Used for the APR of a loan with fees. */
export function impliedRate(received: number, payment: number, months: number): number {
  if (!(received > 0) || !(payment > 0) || payment * months <= received) return 0;
  let lo = 0, hi = 1;
  const pv = (i: number) => (payment * (1 - (1 + i) ** -months)) / i;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > received) lo = mid; else hi = mid;
  }
  return ((lo + hi) / 2) * 1200;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

let F: { style: NumberStyle; cur: string } = { style: 'intl', cur: '' };
/** Money in the number format and currency symbol chosen for the mode that is running. */
const money = (n: number, digits = 2) => (isFinite(n) ? `${F.cur}${formatNumber(n, digits, F.style)}` : '-');
const pct = (n: number, digits = 2) => `${formatNumber(n, digits, F.style === 'eu' ? 'eu' : 'plain')} %`;
const big = (n: number) => { const w = scaleWords(n, F.style); return w ? `About ${F.cur}${w}` : undefined; };
/** Adds the number format options to a mode and applies them while it runs. */
function formatted(mode: Mode): Mode {
  return { ...mode, options: [...(mode.options ?? []), ...formatOptions],
    run: (ctx) => { F = { style: styleOf(ctx.opt), cur: String(ctx.opt.cur ?? '').trim().slice(0, 6) }; return mode.run(ctx); } };
}

/**
 * The schedule in cents, so every row adds up as printed: principal plus interest is the payment and the
 * balance falls by the principal. Interest is rounded on its running total, so the rounded rows also add up
 * to the rounded total; the last row takes whatever cent is left so the balance ends at exactly zero.
 */
export function roundedSchedule(rows: ScheduleRow[], principal: number): ScheduleRow[] {
  let cumI = 0, shownI = 0, bal = r2(principal);
  return rows.map((x, k) => {
    cumI += x.interest;
    const interest = r2(r2(cumI) - shownI);
    shownI = r2(shownI + interest);
    const last = k === rows.length - 1 && x.balance < 0.005;
    let payment = r2(x.payment);
    let prin = r2(payment - interest);
    if (last || prin > bal) { prin = bal; payment = r2(prin + interest); }
    bal = r2(bal - prin);
    return { month: x.month, payment, interest, principal: prin, balance: bal, extra: r2(x.extra ?? 0) };
  });
}

function byYear(rows: ScheduleRow[]): (string | number)[][] {
  const out: (string | number)[][] = [];
  for (let i = 0; i < rows.length; i += 12) {
    const y = rows.slice(i, i + 12);
    out.push([i / 12 + 1, r2(y.reduce((s, x) => s + x.payment, 0)), r2(y.reduce((s, x) => s + x.principal, 0)), r2(y.reduce((s, x) => s + x.interest, 0)), r2(y[y.length - 1].balance)]);
  }
  return out;
}

function monthsText(m: number): string {
  const y = Math.floor(m / 12), mo = m % 12;
  return [y ? `${y} year${y === 1 ? '' : 's'}` : '', mo ? `${mo} month${mo === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ') || '0 months';
}

/** First day of the month of the first instalment: one month after the start date. */
function firstDue(start: string | undefined): Date {
  const d = parseDay(start, 'The start date');
  return addMonths(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)), 1);
}
const ym = (d: Date) => dayText(d).slice(0, 7);
const monthName = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function prepayOf(opt: Record<string, any>): Prepayment {
  return {
    monthly: nonNeg(opt, 'extra', 'extra payment'),
    yearly: opt.extraYearly === undefined ? 0 : nonNeg(opt, 'extraYearly', 'yearly extra payment'),
    lump: opt.lump === undefined ? 0 : nonNeg(opt, 'lump', 'lump sum'),
    lumpMonth: Math.max(1, Math.round(Number(opt.lumpMonth) || 1)),
    reduce: opt.reduce === 'payment' ? 'payment' : 'term',
  };
}
const prepayOptions: OptionSpec[] = [
  { id: 'extra', label: 'Extra payment each month', kind: 'number', default: 0, min: 0, help: 'Goes straight to the balance.' },
  { id: 'extraYearly', label: 'Extra payment once a year', kind: 'number', default: 0, min: 0, help: 'Paid with every twelfth instalment, for example from a bonus.' },
  { id: 'lump', label: 'One-off lump sum', kind: 'number', default: 0, min: 0, help: 'A single extra payment that goes straight to the balance.' },
  { id: 'lumpMonth', label: 'Lump sum paid with instalment', kind: 'number', default: 12, min: 1, step: 1, unit: 'no.', help: 'The instalment number, counted from the first. 12 means together with the twelfth monthly payment.', showIf: (o) => Number(o.lump) > 0 },
  { id: 'reduce', label: 'Prepayments', kind: 'select', default: 'term', choices: [{ value: 'term', label: 'Shorten the loan' }, { value: 'payment', label: 'Lower the instalment' }],
    help: 'Shorten the loan keeps the instalment the same and ends the loan sooner. Lower the instalment keeps the end date and works out a smaller instalment after each prepayment.',
    showIf: (o) => Number(o.extra) > 0 || Number(o.extraYearly) > 0 || Number(o.lump) > 0 },
  { id: 'start', label: 'Loan start date', kind: 'date', help: 'The first instalment falls one month later. Blank means today.' },
];

function loanOutput(principal: number, rate: number, months: number, pre: Prepayment, label: string, opt: Record<string, any>, extraRows: { label: string; value: string; hint?: string }[] = [], monthlyCosts?: number, costHint?: string): Output {
  if (months > 1200) throw new Error('The term cannot be longer than 100 years.');
  const pay = monthlyPayment(principal, rate, months);
  const plain = amortisePlan(principal, rate, months);
  const sched = amortisePlan(principal, rate, months, pre);
  const shown = roundedSchedule(sched, principal);
  const interest = sched.reduce((s, x) => s + x.interest, 0);
  const baseInterest = plain.reduce((s, x) => s + x.interest, 0);
  const prepaid = sched.reduce((s, x) => s + (x.extra ?? 0), 0);
  const first = firstDue(opt.start), due = (m: number) => addMonths(first, m - 1);
  const monthly = pre.monthly ?? 0;
  const summary = [
    { label, value: money(monthlyCosts !== undefined ? pay + monthly + monthlyCosts : pay + monthly),
      hint: monthlyCosts !== undefined ? costHint ?? 'Loan payment plus the monthly costs below' : monthly ? `Includes ${money(monthly)} extra each month` : big(principal) ? `Loan of ${big(principal)!.replace('About ', 'about ')}` : undefined },
    ...extraRows,
    { label: 'Total interest', value: money(interest) },
    { label: 'Total repaid', value: money(principal + interest) },
    { label: 'Interest share of total', value: pct((interest / (principal + interest)) * 100) },
    { label: 'Paid off after', value: monthsText(sched.length), hint: `Last instalment in ${monthName(due(sched.length))}` },
  ];
  const parts: { title: string; output: Output }[] = [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: summary } },
    { title: 'By year', output: { kind: 'table', columns: ['Year', 'Paid', 'Principal', 'Interest', 'Balance'], rows: byYear(shown), filename: 'schedule-by-year.csv' } },
    { title: 'By month', output: { kind: 'table', columns: ['Month', 'Payment', 'Principal', 'Interest', 'Balance', 'Extra paid', 'Due'],
      rows: shown.map((x) => [x.month, x.payment, x.principal, x.interest, x.balance, x.extra ?? 0, ym(due(x.month))]), filename: 'schedule-by-month.csv' } },
  ];
  const series = [{ name: prepaid > 0 ? 'Balance with prepayments' : 'Balance', color: CHART_COLORS[0], fill: true, points: [[0, principal], ...sched.map((x) => [x.month / 12, x.balance])] as [number, number][] }];
  if (prepaid > 0) series.push({ name: 'Balance without prepayments', color: CHART_COLORS[1], fill: false, points: [[0, principal], ...plain.map((x) => [x.month / 12, x.balance])] as [number, number][] });
  let cum = 0;
  series.push({ name: 'Interest paid so far', color: CHART_COLORS[3], fill: false, points: [[0, 0], ...sched.map((x) => { cum += x.interest; return [x.month / 12, cum]; })] as [number, number][] });
  parts.push({ title: 'Chart', output: chartOutput({ title: 'Balance over time', xLabel: 'Year', series, format: (n) => money(n) }, 'loan-balance.svg') });
  if (prepaid > 0) {
    summary.push(
      { label: 'Interest saved by prepayments', value: money(baseInterest - interest), hint: `${pct(((baseInterest - interest) / baseInterest) * 100, 1)} of the interest` },
      { label: 'Time saved', value: monthsText(months - sched.length) },
      { label: 'Total prepaid', value: money(prepaid) },
    );
    if (pre.reduce === 'payment') summary.push({ label: 'Instalment at the end', value: money(sched[sched.length - 1].interest + sched[sched.length - 1].principal - (sched[sched.length - 1].extra ?? 0)), hint: `Started at ${money(pay)}` });
    const diff = (a: number, b: number) => r2(b - a);
    parts.push({ title: 'Prepayment comparison', output: { kind: 'table', columns: ['', 'Without prepayment', 'With prepayment', 'Difference'], filename: 'prepayment-comparison.csv', rows: [
      ['Total interest', r2(baseInterest), r2(interest), diff(baseInterest, interest)],
      ['Total repaid', r2(principal + baseInterest), r2(principal + interest), diff(baseInterest, interest)],
      ['Number of instalments', plain.length, sched.length, sched.length - plain.length],
      ['Last instalment', ym(due(plain.length)), ym(due(sched.length)), `${monthsText(plain.length - sched.length)} sooner`],
      ['Interest as % of loan', r2((baseInterest / principal) * 100), r2((interest / principal) * 100), diff((baseInterest / principal) * 100, (interest / principal) * 100)],
      ['Extra money paid in', 0, r2(prepaid), r2(prepaid)],
      ['Interest saved per unit prepaid', '', prepaid ? r2((baseInterest - interest) / prepaid) : '', ''],
    ] } });
  }
  return { kind: 'multi', parts };
}

/** A "By year" table with a chart beside it. */
function growthOutput(summary: KvRow[], columns: string[], rows: (string | number)[][], filename: string, chart: { title: string; series: { name: string; col: number }[] }): Output {
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: summary } },
    { title: 'By year', output: { kind: 'table', columns, rows, filename } },
    { title: 'Chart', output: chartOutput({ title: chart.title, xLabel: 'Year', format: (n) => money(n),
      series: chart.series.map((s, i) => ({ name: s.name, color: CHART_COLORS[i === 0 ? 0 : i + 1], fill: i === 0, points: rows.map((r) => [Number(r[0]), Number(r[s.col])] as [number, number]) })) }, filename.replace(/\.csv$/, '.svg')) },
  ] };
}

/** Future value of a lump sum plus a regular contribution. `n` is compounding periods per year. */
export function growth(principal: number, annualPct: number, years: number, n: number, monthly = 0) {
  const rows: { year: number; contributed: number; interest: number; balance: number }[] = [];
  // Use the equivalent monthly rate so monthly deposits work with any compounding frequency.
  const rm = (1 + annualPct / 100 / n) ** (n / 12) - 1;
  let bal = principal, put = principal;
  const total = Math.round(years * 12);
  for (let m = 1; m <= total; m++) {
    bal = bal * (1 + rm) + monthly;
    put += monthly;
    if (m % 12 === 0 || m === total) rows.push({ year: m / 12, contributed: put, interest: bal - put, balance: bal });
  }
  return { balance: bal, contributed: put, interest: bal - put, rows };
}

/** SIP paid at the start of each month, with an optional yearly step-up of the instalment. */
export function sip(monthly: number, annualPct: number, years: number, stepUpPct = 0) {
  const r = annualPct / 1200;
  const rows: { year: number; instalment: number; invested: number; value: number }[] = [];
  let value = 0, invested = 0, inst = monthly;
  for (let y = 1; y <= years; y++) {
    for (let m = 0; m < 12; m++) { value = (value + inst) * (1 + r); invested += inst; }
    rows.push({ year: y, instalment: inst, invested, value });
    inst *= 1 + stepUpPct / 100;
  }
  return { value, invested, gain: value - invested, rows };
}

export const cagr = (start: number, end: number, years: number) => ((end / start) ** (1 / years) - 1) * 100;

/** Monthly deposit needed to reach a target, deposits made at month end. */
export function requiredMonthly(target: number, current: number, annualPct: number, months: number): number {
  const r = annualPct / 1200;
  const fvCurrent = current * (1 + r) ** months;
  const gap = target - fvCurrent;
  if (gap <= 0) return 0;
  return r === 0 ? gap / months : (gap * r) / ((1 + r) ** months - 1);
}

/** Share of the original home value at which a borrower can ask for mortgage insurance to be removed, and at which it ends automatically. */
export const PMI_CANCEL_LTV = 0.8, PMI_AUTO_LTV = 0.78;

/**
 * How long mortgage insurance is paid. It is charged with every instalment that starts with the balance above
 * `ltv` x the original home value, so the last one is the instalment that brings the balance down to that level.
 * Returns the number of instalments that carry it (0 when the loan starts at or below the level).
 */
export function pmiMonths(schedule: ScheduleRow[], loan: number, homeValue: number, ltv = PMI_CANCEL_LTV): number {
  const limit = homeValue * ltv;
  if (loan <= limit + 0.005) return 0;
  const hit = schedule.find((x) => x.balance <= limit + 0.005);
  return hit ? hit.month : schedule.length;
}

/** Rows of a yearly growth table up to exactly `years`: one per whole year, then one for the part year left over. */
export function yearMarks(years: number): { year: number; part: number }[] {
  const whole = Math.floor(years + 1e-9), rest = years - whole;
  const out = Array.from({ length: whole }, (_, i) => ({ year: i + 1, part: 1 }));
  if (rest > 1e-9) out.push({ year: years, part: rest });
  return out;
}

const amount = (id: string, label: string, def: number): OptionSpec => ({ id, label, kind: 'number', default: def, min: 0 });
const rate = (id = 'rate', label = 'Interest rate', def = 7.5): OptionSpec => ({ id, label, kind: 'number', default: def, min: 0, step: 0.05, unit: '%/yr' });
const years = (def: number, label = 'Term'): OptionSpec => ({ id: 'years', label, kind: 'number', default: def, min: 0, unit: 'years' });

const MODES: Mode[] = [
  { id: 'loan-calculator', name: 'Loan',
    help: {
      summary: 'Works out the fixed monthly payment on a loan, the total interest, and a month-by-month repayment schedule. Uses the standard reducing-balance method: each month the interest is the outstanding balance times the yearly rate divided by 12, and the rest of the payment reduces the balance. The payment is P × r × (1 + r)^n ÷ ((1 + r)^n − 1), where P is the loan, r the monthly rate and n the number of months.',
      steps: [
        'Enter the loan amount, the yearly interest rate and the term in years.',
        'To see what paying extra saves, enter an extra monthly or yearly payment or a one-off lump sum, then choose whether prepayments shorten the loan or lower the instalment.',
        'Open By year or By month for the schedule, Chart for the balance over time, and Prepayment comparison for the saving.',
      ],
      example: { input: 'Loan amount 25000, interest rate 7.5 %/yr, term 5 years', output: 'Monthly payment 500.95\nTotal interest 5,056.92' },
      notes: [
        'Assumes a fixed rate for the whole term, one payment a month, and a monthly rate equal to the yearly rate divided by 12. Fees, taxes and insurance are not included.',
        'The term is rounded to whole months and cannot be longer than 100 years. With a rate of 0 the loan is divided evenly over the months.',
        'Extra payments go straight to the balance. The yearly extra is paid with every twelfth instalment. The headline payment includes the monthly extra.',
        'Due dates are shown by month (YYYY-MM). The first instalment falls in the month after the start date.',
        'This is an estimate. Lenders round and count days in their own ways, so their figures can differ slightly.',
      ],
    },
    description: 'Monthly repayment, total interest, a full repayment schedule with dates, a balance chart, and what monthly, yearly or lump-sum prepayments save.', keywords: ['repayment', 'amortization', 'amortisation', 'schedule', 'prepayment', 'extra payment', 'payoff'],
    options: [amount('amount', 'Loan amount', 25000), rate(), years(5), ...prepayOptions],
    run: ({ opt }) => loanOutput(positive(opt, 'amount', 'loan amount'), nonNeg(opt, 'rate', 'interest rate'), Math.round(positive(opt, 'years', 'term') * 12), prepayOf(opt), 'Monthly payment', opt) },

  { id: 'emi-calculator', name: 'EMI',
    help: {
      summary: 'Works out the EMI (equated monthly instalment), the fixed amount paid every month on a home, car or personal loan, with the term given in months. Uses the standard reducing-balance method: each month the interest is the outstanding balance times the yearly rate divided by 12, and the rest of the payment reduces the balance. EMI = P × r × (1 + r)^n ÷ ((1 + r)^n − 1), where P is the loan, r the monthly rate and n the number of months. It also shows the APR, the true yearly cost once the processing fee is counted.',
      steps: [
        'Enter the loan amount, the yearly interest rate and the tenure in months.',
        'Enter the processing fee as a percentage of the loan, or 0 if there is none.',
        'Add part-prepayments if you plan any, then read the saving in the Summary and in Prepayment comparison.',
      ],
      example: { input: 'Loan amount 500000, interest rate 9.5 %/yr, tenure 36 months, processing fee 1 %', output: 'EMI 16,016.47\nProcessing fee 5,000.00\nAPR including the fee 10.190 %\nTotal interest 76,593.10' },
      notes: [
        'The APR is the yearly rate at which your instalments would repay the amount you actually receive (the loan minus the fee). It is found by trial and is higher than the quoted rate whenever there is a fee.',
        'Assumes a fixed rate, monthly instalments and a fee deducted from the amount paid out. Taxes on the fee, insurance and late charges are not included.',
        'Floating-rate loans change when the lender changes the rate. Run the calculation again with the new rate and the remaining balance.',
        'The tenure cannot be longer than 1200 months.',
      ],
    },
    description: 'Equated monthly instalment on a reducing balance, with the tenure in months, the processing fee, the true yearly cost (APR) and part-prepayments.', keywords: ['instalment', 'installment', 'tenure', 'home loan', 'car loan', 'personal loan', 'part payment', 'apr'],
    options: [amount('amount', 'Loan amount', 500000), rate('rate', 'Interest rate', 9.5),
      { id: 'months', label: 'Tenure', kind: 'number', default: 36, min: 1, step: 1, unit: 'months' },
      { id: 'fee', label: 'Processing fee', kind: 'number', default: 1, min: 0, step: 0.1, unit: '%', help: 'A percentage of the loan amount, assumed to be taken out of the money you receive.' },
      ...prepayOptions],
    run: ({ opt }) => {
      const p = positive(opt, 'amount', 'loan amount'), fee = (nonNeg(opt, 'fee', 'processing fee') / 100) * p;
      if (fee >= p) throw new Error('The processing fee must be below 100 %.');
      const rt = nonNeg(opt, 'rate', 'interest rate'), months = Math.round(positive(opt, 'months', 'tenure'));
      const apr = fee > 0 ? impliedRate(p - fee, monthlyPayment(p, rt, months), months) : rt;
      return loanOutput(p, rt, months, prepayOf(opt), 'EMI', opt,
        [{ label: 'Processing fee', value: money(fee) }, { label: 'Amount received after fee', value: money(p - fee) },
          { label: 'APR including the fee', value: pct(apr, 3), hint: `Effective yearly rate ${pct(((1 + apr / 1200) ** 12 - 1) * 100, 3)}. The rate at which the instalments repay the amount you actually receive.` }]);
    } },

  { id: 'mortgage-calculator', name: 'Mortgage',
    help: {
      summary: 'Estimates the full monthly cost of a home loan: the loan payment plus property tax, home insurance, mortgage insurance and other fees. The loan is the home price minus the down payment, and its payment is worked out by the standard reducing-balance formula, P × r × (1 + r)^n ÷ ((1 + r)^n − 1), with r the yearly rate divided by 12 and n the number of months.',
      steps: [
        'Enter the home price, the down payment as a percentage, the interest rate and the term.',
        'Enter the yearly property tax and insurance, and any monthly fees.',
        'If your down payment is under 20 %, enter the mortgage insurance rate your lender quotes. The Summary then shows when it ends and what it costs in all.',
        'Add prepayments to see how much sooner the loan ends and how much interest they save.',
      ],
      example: { input: 'Home price 400000, down payment 20 %, rate 6.5 %/yr, term 30 years, property tax 4800 /yr, insurance 1500 /yr', output: 'Monthly cost 2,547.62\nPrincipal and interest 2,022.62\nLoan amount 320,000.00' },
      notes: [
        'Monthly cost = principal and interest + property tax ÷ 12 + insurance ÷ 12 + other fees + mortgage insurance.',
        'Mortgage insurance (PMI, private mortgage insurance) is charged as the original loan amount times its yearly rate, divided by 12, and only when the down payment is below 20 %.',
        'PMI is assumed to stop once the balance has fallen to 80 % of the home price, the level at which a borrower in the United States can ask the lender to remove it. It is charged with every instalment up to and including the one that reaches that level, and not after. The result shows the month it ends, the total paid, and the monthly cost before and after. Prepayments bring that month forward.',
        'If you do not ask, United States lenders must end PMI automatically when the balance is scheduled to reach 78 % of the original value. That later date is shown too; it follows the original schedule and ignores prepayments. Lenders can refuse the 80 % request after late payments or a fall in the home\'s value, and FHA loans and other countries follow different rules.',
        'Total interest and Total repaid cover the loan only, not tax, insurance or fees.',
        'Assumes a fixed rate and that tax and insurance stay the same every year. Closing costs are not included.',
      ],
    },
    description: 'Monthly cost of a home loan including property tax, insurance, mortgage insurance and fees, with a schedule, a balance chart and a prepayment comparison.', keywords: ['home loan', 'house', 'down payment', 'amortization', 'pmi', 'piti', 'escrow'],
    options: [amount('price', 'Home price', 400000),
      { id: 'down', label: 'Down payment', kind: 'number', default: 20, min: 0, max: 100, unit: '%', help: 'The share of the home price you pay yourself. The loan is the rest.' },
      rate('rate', 'Interest rate', 6.5), years(30),
      { id: 'tax', label: 'Property tax', kind: 'number', default: 4800, min: 0, unit: '/yr' },
      { id: 'insurance', label: 'Home insurance', kind: 'number', default: 1500, min: 0, unit: '/yr' },
      { id: 'pmi', label: 'Mortgage insurance (PMI)', kind: 'number', default: 0, min: 0, step: 0.05, unit: '% of loan/yr', help: 'Private mortgage insurance, charged when the down payment is under 20 %. It is assumed to stop once the balance has fallen to 80 % of the home price.' },
      { id: 'fees', label: 'Other fees', kind: 'number', default: 0, min: 0, unit: '/mo', help: 'For example a homeowner association or service charge.' },
      ...prepayOptions],
    run: ({ opt }) => {
      const price = positive(opt, 'price', 'home price'), downPct = nonNeg(opt, 'down', 'down payment');
      if (downPct >= 100) throw new Error('The down payment must be below 100 %.');
      const down = (price * downPct) / 100, loan = price - down;
      const months = Math.round(positive(opt, 'years', 'term') * 12), rt = nonNeg(opt, 'rate', 'interest rate'), pre = prepayOf(opt);
      const tax = nonNeg(opt, 'tax', 'property tax') / 12, ins = nonNeg(opt, 'insurance', 'insurance') / 12, fees = nonNeg(opt, 'fees', 'other fees');
      const pmiPct = opt.pmi === undefined ? 0 : nonNeg(opt, 'pmi', 'mortgage insurance');
      const pmi = downPct < 20 ? (loan * pmiPct) / 1200 : 0;
      const pi = monthlyPayment(loan, rt, months);
      const rows = [
        { label: 'Principal and interest', value: money(pi + (pre.monthly ?? 0)) },
        { label: 'Property tax', value: money(tax), hint: 'per month' },
        { label: 'Insurance', value: money(ins), hint: 'per month' },
        { label: 'Other fees', value: money(fees), hint: 'per month' },
        { label: 'Down payment', value: money(down) },
        { label: 'Loan amount', value: money(loan), hint: `Loan to value ${pct((loan / price) * 100, 1)}` },
      ];
      const base = pi + (pre.monthly ?? 0) + tax + ins + fees;
      if (pmi > 0) {
        const first = firstDue(opt.start), due = (m: number) => monthName(addMonths(first, m - 1));
        const n = pmiMonths(amortisePlan(loan, rt, months, pre), loan, price);
        const auto = pmiMonths(amortisePlan(loan, rt, months), loan, price, PMI_AUTO_LTV);
        rows.splice(3, 0,
          { label: 'Mortgage insurance', value: money(pmi), hint: `per month for the first ${monthsText(n)}, then nothing` },
          { label: 'Mortgage insurance ends', value: due(n), hint: `Paid with instalments 1 to ${n}. By then the balance is down to 80 % of the home price (${money(price * PMI_CANCEL_LTV)}), where you can ask the lender to remove it.` },
          { label: 'Total mortgage insurance paid', value: money(pmi * n), hint: `${n} payment${n === 1 ? '' : 's'} of ${money(pmi)}` },
          { label: 'Automatic end at 78 %', value: due(auto), hint: `If you do not ask, the lender must stop it when the original schedule reaches 78 % of the home price, at instalment ${auto}. Waiting until then would cost ${money(pmi * auto)} in all.` },
          { label: 'Monthly cost after mortgage insurance ends', value: money(base), hint: `From ${due(n + 1)}` });
        return loanOutput(loan, rt, months, pre, 'Monthly cost', opt, rows, tax + ins + fees + pmi,
          `Loan payment plus the monthly costs below, while mortgage insurance applies. It falls to ${money(base)} after ${due(n)}.`);
      }
      if (pmiPct > 0) rows.splice(3, 0, { label: 'Mortgage insurance', value: money(0), hint: 'Not charged with a down payment of 20 % or more' });
      return loanOutput(loan, rt, months, pre, 'Monthly cost', opt, rows, tax + ins + fees);
    } },

  { id: 'simple-interest', name: 'Simple interest',
    help: {
      summary: 'Works out interest that is charged on the original amount only, never on earlier interest. Interest = principal × yearly rate × years ÷ 100. Use it for short loans, bonds and deposits that pay simple interest.',
      example: { input: 'Principal 10000, rate 6 %/yr, time 3 years', output: 'Interest 1,800.00\nFinal amount 11,800.00' },
      notes: [
        'Time can be a part of a year, for example 0.5 for six months.',
        'Interest per day assumes a 365-day year.',
        'The last row shows the same money compounded once a year, so you can see the difference compounding makes.',
      ],
    },
    description: 'Interest that is charged on the original amount only: principal x rate x time.',
    options: [amount('amount', 'Principal', 10000), rate('rate', 'Interest rate', 6), years(3, 'Time')],
    run: ({ opt }) => {
      const p = need(opt, 'amount', 'the principal'), r = need(opt, 'rate', 'the rate'), t = nonNeg(opt, 'years', 'time');
      const i = (p * r * t) / 100;
      return kv([{ label: 'Interest', value: money(i) }, { label: 'Final amount', value: money(p + i) }, { label: 'Interest per year', value: money((p * r) / 100) }, { label: 'Interest per month', value: money((p * r) / 1200) },
        { label: 'Interest per day', value: money((p * r) / 36500, 4), hint: '365-day year' },
        { label: 'Same money compounded yearly', value: money(p * (1 + r / 100) ** t), hint: `${money(p * (1 + r / 100) ** t - p - i)} more than simple interest` }]);
    } },

  { id: 'compound-interest', name: 'Compound interest',
    help: {
      summary: 'Shows how a deposit grows when interest is added to the balance and then earns interest itself, with optional monthly deposits. For a single deposit the balance is P × (1 + r ÷ n)^(n × t), where P is the starting amount, r the yearly rate, n the number of times interest is added per year and t the years.',
      steps: [
        'Enter the starting amount, the yearly rate and the time in years.',
        'Choose how often interest is compounded, and enter a monthly deposit if you add money regularly.',
        'Enter an inflation rate to also see the final balance in today\'s money.',
      ],
      example: { input: 'Starting amount 10000, rate 7 %/yr, 10 years, compounded monthly, deposit 200 each month', output: 'Final balance 54,713.58\nTotal deposited 34,000.00\nInterest earned 20,713.58' },
      notes: [
        'Monthly deposits are paid in at the end of each month. When interest is not compounded monthly, the rate is converted to the monthly rate that gives the same yearly growth.',
        'Effective yearly rate (APY) = (1 + r ÷ n)^n − 1. Continuous compounding uses e^r − 1.',
        'Balance in today\'s money = final balance ÷ (1 + inflation)^years.',
        'Assumes the rate never changes and ignores tax on the interest. Time is rounded to whole months and cannot be longer than 100 years.',
      ],
    },
    description: 'Growth of a deposit with interest on interest and optional monthly deposits, by year, with a chart and the value in today’s money.', keywords: ['future value', 'savings growth', 'apy', 'effective rate'],
    options: [amount('amount', 'Starting amount', 10000), rate('rate', 'Interest rate', 7), years(10, 'Time'),
      { id: 'n', label: 'Compounded', kind: 'select', default: '12', choices: [{ value: '1', label: 'Yearly' }, { value: '2', label: 'Half-yearly' }, { value: '4', label: 'Quarterly' }, { value: '12', label: 'Monthly' }, { value: '365', label: 'Daily' }, { value: 'c', label: 'Continuously' }], help: 'How often interest is added to the balance. More often gives slightly more growth at the same rate.' },
      { id: 'monthly', label: 'Deposit each month', kind: 'number', default: 200, min: 0, help: 'Paid in at the end of each month.' },
      { id: 'inflation', label: 'Inflation (optional)', kind: 'number', default: 0, step: 0.1, unit: '%/yr', help: 'Shows the final balance in today’s money.' }],
    run: ({ opt }) => {
      const p = nonNeg(opt, 'amount', 'the starting amount'), r = need(opt, 'rate', 'the rate'), y = positive(opt, 'years', 'time');
      if (y > 100) throw new Error('Time cannot be longer than 100 years.');
      // Continuous compounding is the limit of ever more frequent compounding; a very large n reproduces e^(rt) to well under a cent.
      const cont = opt.n === 'c', n = cont ? 1e9 : Number(opt.n);
      const eff = cont ? Math.expm1(r / 100) * 100 : ((1 + r / 100 / n) ** n - 1) * 100;
      const g = cont ? growth(p, eff, y, 1, nonNeg(opt, 'monthly', 'the monthly deposit')) : growth(p, r, y, n, nonNeg(opt, 'monthly', 'the monthly deposit'));
      const infl = Number(opt.inflation) || 0;
      const summary: KvRow[] = [
        { label: 'Final balance', value: money(g.balance), hint: big(g.balance) },
        { label: 'Total deposited', value: money(g.contributed) },
        { label: 'Interest earned', value: money(g.interest) },
        { label: 'Effective yearly rate (APY)', value: pct(eff, 3) },
        { label: 'Money doubles every', value: eff > 0 ? `${formatNumber(Math.log(2) / Math.log(1 + eff / 100), 2, 'plain')} years` : '-' },
      ];
      if (infl > -100 && infl !== 0) summary.push({ label: 'Final balance in today’s money', value: money(g.balance / (1 + infl / 100) ** y), hint: `After ${pct(infl, 1)} inflation a year` });
      return growthOutput(summary, ['Year', 'Deposited', 'Interest', 'Balance'], g.rows.map((x) => [Number(x.year.toFixed(2)), r2(x.contributed), r2(x.interest), r2(x.balance)]), 'compound-interest.csv',
        { title: 'Balance and deposits over time', series: [{ name: 'Balance', col: 3 }, { name: 'Deposited', col: 1 }] });
    } },

  { id: 'sip-calculator', name: 'SIP',
    help: {
      summary: 'Estimates the future value of a SIP (systematic investment plan), a fixed amount invested every month, usually in a mutual fund. Each instalment is paid at the start of the month and grows at a monthly rate equal to the expected yearly return divided by 12.',
      steps: [
        'Enter the monthly investment, the yearly return you expect and the number of years.',
        'Enter a yearly step-up if you plan to raise the instalment each year.',
        'Open By year or Chart to see the value against the amount invested.',
      ],
      example: { input: 'Monthly investment 10000, expected return 12 %/yr, period 15 years', output: 'Value at the end 5,045,760.00\nAmount invested 1,800,000.00' },
      notes: [
        'The return is assumed to be the same every month. Real market returns go up and down, so treat the result as an illustration, not a promise.',
        'With a step-up, the instalment rises by that percentage after every 12 instalments.',
        'Value in today\'s money = value ÷ (1 + inflation)^years.',
        'Fund charges, exit loads and tax are not included. The period is in whole years, up to 60.',
      ],
    },
    description: 'Value of a monthly investment plan paid at the start of each month, with an optional yearly step-up, inflation adjustment and a growth chart.', keywords: ['systematic investment plan', 'mutual fund', 'monthly investment', 'step up sip', 'top up'],
    options: [amount('monthly', 'Monthly investment', 10000), rate('rate', 'Expected return', 12),
      { id: 'years', label: 'Period', kind: 'number', default: 15, min: 1, max: 60, step: 1, unit: 'years' },
      { id: 'step', label: 'Yearly step-up', kind: 'number', default: 0, min: 0, unit: '%', help: 'Raise the instalment by this much every year.' },
      { id: 'inflation', label: 'Inflation (optional)', kind: 'number', default: 0, step: 0.1, unit: '%/yr', help: 'Shows the final value in today’s money.' }],
    run: ({ opt }) => {
      const y = Math.round(positive(opt, 'years', 'the period'));
      if (y > 60) throw new Error('The period cannot be longer than 60 years.');
      const s = sip(positive(opt, 'monthly', 'the monthly investment'), need(opt, 'rate', 'the expected return'), y, nonNeg(opt, 'step', 'the step-up'));
      const infl = Number(opt.inflation) || 0;
      const summary: KvRow[] = [
        { label: 'Value at the end', value: money(s.value), hint: big(s.value) },
        { label: 'Amount invested', value: money(s.invested) },
        { label: 'Estimated gain', value: money(s.gain) },
        { label: 'Value as a multiple of invested', value: `${formatNumber(s.value / s.invested, 2, 'plain')} x` },
        { label: 'Method', value: 'Monthly rate = yearly return / 12, instalment paid at the start of each month', hint: 'The convention used by fund houses and AMFI illustrations. Returns are assumed, not promised.' },
      ];
      if (infl > -100 && infl !== 0) summary.splice(4, 0, { label: 'Value in today’s money', value: money(s.value / (1 + infl / 100) ** y), hint: `After ${pct(infl, 1)} inflation a year` });
      return growthOutput(summary, ['Year', 'Monthly instalment', 'Invested', 'Value'], s.rows.map((x) => [x.year, r2(x.instalment), r2(x.invested), r2(x.value)]), 'sip-growth.csv',
        { title: 'SIP value and amount invested', series: [{ name: 'Value', col: 3 }, { name: 'Invested', col: 2 }] });
    } },

  { id: 'cagr-calculator', name: 'CAGR',
    help: {
      summary: 'Finds the CAGR (compound annual growth rate): the steady yearly rate that would turn the starting value into the ending value over the period. CAGR = (ending value ÷ starting value)^(1 ÷ years) − 1. Use it to compare investments or growth figures over different lengths of time.',
      example: { input: 'Starting value 10000, ending value 18500, period 5 years', output: 'CAGR 13.09 %\nTotal growth 85.00 %' },
      notes: [
        'CAGR smooths out the ups and downs in between. It says nothing about how bumpy the path was.',
        'Both values must be greater than zero. The period can be a part of a year, such as 2.5.',
      ],
    },
    description: 'Compound annual growth rate between a starting and an ending value.', keywords: ['growth rate', 'annualised return'],
    options: [amount('start', 'Starting value', 10000), amount('end', 'Ending value', 18500), years(5, 'Period')],
    run: ({ opt }) => {
      const a = positive(opt, 'start', 'the starting value'), b = positive(opt, 'end', 'the ending value'), y = positive(opt, 'years', 'the period');
      const c = cagr(a, b, y);
      return kv([{ label: 'CAGR', value: pct(c) }, { label: 'Total growth', value: pct((b / a - 1) * 100) }, { label: 'Absolute change', value: money(b - a) }, { label: 'Growth multiple', value: `${formatNumber(b / a, 3, 'plain')} x` },
        { label: 'Years to double at this rate', value: c > 0 ? formatNumber(Math.log(2) / Math.log(1 + c / 100), 2, 'plain') : '-' },
        { label: 'Value after one more year at this rate', value: money(b * (1 + c / 100)) }]);
    } },

  { id: 'roi-calculator', name: 'ROI',
    help: {
      summary: 'Works out ROI (return on investment): the profit as a percentage of what you put in. ROI = (amount returned − amount invested) ÷ amount invested × 100. The annualised figure is the compound yearly rate, (returned ÷ invested)^(1 ÷ years) − 1.',
      example: { input: 'Amount invested 5000, amount returned 6800, held for 2 years', output: 'ROI 36.00 %\nNet profit 1,800.00\nAnnualised ROI 16.62 %' },
      notes: [
        'Amount returned is everything you got back, including the original money.',
        'Annualised ROI is shown only when the holding time and the amount returned are above zero.',
        'Costs, tax and inflation are not taken off unless you include them in the amounts.',
      ],
    },
    description: 'Return on an investment, in total and per year.', keywords: ['return on investment', 'profit'],
    options: [amount('cost', 'Amount invested', 5000), amount('value', 'Amount returned', 6800), years(2, 'Held for')],
    run: ({ opt }) => {
      const c = positive(opt, 'cost', 'the amount invested'), v = nonNeg(opt, 'value', 'the amount returned'), y = nonNeg(opt, 'years', 'the holding time');
      return kv([{ label: 'ROI', value: pct(((v - c) / c) * 100) }, { label: 'Net profit', value: money(v - c) },
        { label: 'Annualised ROI', value: y > 0 && v > 0 ? pct(cagr(c, v, y)) : '-', hint: 'Compound rate per year' }, { label: 'Return multiple', value: `${formatNumber(v / c, 3, 'plain')} x` }]);
    } },

  { id: 'rule-of-72', name: 'Rule of 72',
    help: {
      summary: 'Shows how long money takes to double at a given yearly rate. The rule of 72 is a mental shortcut: years to double ≈ 72 ÷ rate. The exact answer, ln 2 ÷ ln(1 + rate ÷ 100), is shown beside it.',
      example: { input: 'Yearly rate 8 %', output: 'Years to double (rule of 72) 9.00\nExact years to double 9.01' },
      notes: [
        'Assumes interest is compounded once a year at a rate that never changes.',
        'The shortcut is closest around 8 % and drifts for very low or very high rates. The error row shows the gap.',
        'It works the same way for anything that grows by a percentage, including prices under inflation.',
      ],
    },
    description: 'How long money takes to double at a given yearly rate.', keywords: ['doubling time'],
    options: [{ id: 'rate', label: 'Yearly rate', kind: 'number', default: 8, min: 0, step: 0.1, unit: '%' }],
    run: ({ opt }) => {
      const r = positive(opt, 'rate', 'the yearly rate');
      const exact = Math.log(2) / Math.log(1 + r / 100), n = (v: number) => formatNumber(v, 2, 'plain');
      return kv([{ label: 'Years to double (rule of 72)', value: n(72 / r) }, { label: 'Exact years to double', value: n(exact) },
        { label: 'Years to triple', value: n(Math.log(3) / Math.log(1 + r / 100)) }, { label: 'Years to grow tenfold', value: n(Math.log(10) / Math.log(1 + r / 100)) },
        { label: 'Rule of 72 error', value: `${n(72 / r - exact)} years` }, { label: 'Rule of 69.3 (continuous compounding)', value: n(69.3 / r) }]);
    } },

  { id: 'inflation-calculator', name: 'Inflation',
    help: {
      summary: 'Shows what rising prices do to an amount of money. Future cost = amount × (1 + rate)^years, and the buying power of the same amount later = amount ÷ (1 + rate)^years.',
      example: { input: 'Amount today 1000, inflation rate 4 %/yr, time 10 years', output: 'Cost after the period 1,480.24\nBuying power of the amount 675.56' },
      notes: [
        'Assumes the same inflation rate every year. It does not look up real historical inflation.',
        'A negative rate (falling prices) is accepted, down to just above −100 %.',
        'The By year table has a row for each whole year and stops at exactly the time you entered. When the time is not a whole number, the last row covers the part year left over and says so in its Period column, so the last row always matches the Summary.',
        'Time can be a part of a year, such as 2.5, and cannot be longer than 200 years.',
      ],
    },
    description: 'What an amount will cost later, and what it will be worth, at a steady inflation rate.', keywords: ['purchasing power', 'future cost'],
    options: [amount('amount', 'Amount today', 1000), { id: 'rate', label: 'Inflation rate', kind: 'number', default: 4, step: 0.1, unit: '%/yr' }, years(10, 'Time')],
    run: ({ opt }) => {
      const a = need(opt, 'amount', 'the amount'), r = need(opt, 'rate', 'the inflation rate'), y = nonNeg(opt, 'years', 'time');
      if (r <= -100) throw new Error('The inflation rate must be above -100 %.');
      if (y > 200) throw new Error('Time cannot be longer than 200 years.');
      const at = (t: number) => (1 + r / 100) ** t, f = at(y), numText = (v: number) => String(Number(v.toFixed(4)));
      const rows = yearMarks(y).map((k) => [Number(k.year.toFixed(4)), r2(a * at(k.year)), r2(a / at(k.year)), k.part === 1 ? 'Full year' : `Part year (${numText(k.part)} of a year)`]);
      return growthOutput([{ label: 'Cost after the period', value: money(a * f), hint: 'Price of the same goods' }, { label: 'Buying power of the amount', value: money(a / f), hint: 'In today’s money' },
        { label: 'Total price rise', value: pct((f - 1) * 100) }, { label: 'Value lost', value: money(a - a / f) }],
      ['Year', 'Cost', 'Buying power', 'Period'], rows, 'inflation.csv',
      { title: 'Cost and buying power', series: [{ name: 'Cost', col: 1 }, { name: 'Buying power', col: 2 }] });
    } },

  { id: 'savings-goal', name: 'Savings goal',
    help: {
      summary: 'Works out how much to save each month to reach a target by a deadline. Your current savings are grown at the interest rate first; the rest of the target is spread over the months as deposit = gap × r ÷ ((1 + r)^n − 1), where r is the yearly rate divided by 12 and n the number of months.',
      example: { input: 'Target 50000, saved so far 5000, interest rate 4 %/yr, time 5 years', output: 'Deposit each month 662.08' },
      notes: [
        'Deposits are paid in at the end of each month and interest is added monthly.',
        'With a rate of 0 the gap is divided evenly over the months.',
        'Deposit each week is the monthly figure × 12 ÷ 52.',
        'If your savings will already reach the target on interest alone, the deposit is 0.',
        'Assumes a fixed rate and no tax on interest. The time must be between one month and 100 years.',
      ],
    },
    description: 'The monthly deposit needed to reach a target by a deadline, with a year-by-year plan and chart.', keywords: ['target', 'saving plan'],
    options: [amount('target', 'Target amount', 50000), amount('current', 'Saved so far', 5000), rate('rate', 'Interest rate', 4), years(5, 'Time to reach it')],
    run: ({ opt }) => {
      const target = positive(opt, 'target', 'the target'), cur = nonNeg(opt, 'current', 'the amount saved'), r = nonNeg(opt, 'rate', 'the rate');
      const months = Math.round(positive(opt, 'years', 'the time') * 12);
      if (months < 1) throw new Error('The time must be at least one month.');
      if (months > 1200) throw new Error('The time cannot be longer than 100 years.');
      const m = requiredMonthly(target, cur, r, months);
      const rm = r / 1200, rows: (string | number)[][] = [];
      let bal = cur, put = cur;
      for (let i = 1; i <= months; i++) { bal = bal * (1 + rm) + m; put += m; if (i % 12 === 0 || i === months) rows.push([Number((i / 12).toFixed(2)), r2(put), r2(bal - put), r2(bal)]); }
      return growthOutput([
        { label: 'Deposit each month', value: money(m), hint: m === 0 ? 'Your current savings already reach the target' : 'Paid in at the end of each month' },
        { label: 'Deposit each week', value: money((m * 12) / 52) },
        { label: 'Total you deposit', value: money(m * months) },
        { label: 'Interest earned', value: money(bal - put) },
        { label: 'Balance at the end', value: money(bal) },
      ], ['Year', 'Deposited', 'Interest', 'Balance'], rows, 'savings-plan.csv', { title: 'Savings plan', series: [{ name: 'Balance', col: 3 }, { name: 'Deposited', col: 1 }] });
    } },
];

/**
 * Calculators that draw a chart (loan, EMI, mortgage, compound interest, SIP, savings goal) return it interactive:
 * the result is ready at once, then the chart is upgraded and a PNG is added. The others stay synchronous.
 */
const CHART_MODES = new Set(['loan-calculator', 'emi-calculator', 'mortgage-calculator', 'compound-interest', 'sip-calculator', 'inflation-calculator', 'savings-goal']);
const CHART_NOTE = 'The Chart tab is interactive: move the pointer over it to read every series at that point, click a name in the legend to hide or show that series, scroll or pinch to zoom in on a range of years and double-click to reset. "Chart (PNG)" beside it is the same chart as a 2400 x 1200 picture to download; it always shows every series. Copy and Download on the Chart tab give the chart as an SVG. The chart is drawn by ECharts, loaded from the app itself; if it cannot load, a plain SVG chart is shown instead.';
function withInteractiveCharts(m: Mode): Mode {
  return { ...m, help: CHART_MODES.has(m.id) && m.help ? { ...m.help, notes: [...(m.help.notes ?? []), CHART_NOTE] } : m.help, run: (ctx) => { const o = m.run(ctx); if (o instanceof Promise) return o.then((x) => (hasChart(x) ? interactiveCharts(x) : x)); return hasChart(o) ? interactiveCharts(o) : o; } };
}

/** Loan, EMI and mortgage share one amortisation screen; "Loan type" picks which inputs apply. */
const LOAN_KINDS: Record<string, { label: string; mode: Mode }> = {
  loan: { label: 'Loan (term in years)', mode: MODES[0] },
  emi: { label: 'EMI (tenure in months, with fee and APR)', mode: MODES[1] },
  mortgage: { label: 'Mortgage (home price, tax and insurance)', mode: MODES[2] },
};
function mergedLoan(): Mode {
  const seen = new Map<string, OptionSpec>();
  const owners = new Map<string, string[]>();
  for (const [k, { mode }] of Object.entries(LOAN_KINDS)) for (const o of mode.options ?? []) {
    if (!seen.has(o.id)) seen.set(o.id, o);
    owners.set(o.id, [...(owners.get(o.id) ?? []), k]);
  }
  const options: OptionSpec[] = [{ id: 'kind', label: 'Loan type', kind: 'select', default: 'loan',
    choices: Object.entries(LOAN_KINDS).map(([value, x]) => ({ value, label: x.label })),
    help: 'Loan asks for the term in years. EMI asks for the tenure in months and a processing fee, and shows the APR. Mortgage starts from the home price and adds property tax, insurance, mortgage insurance and fees.' }];
  for (const [id, o] of seen) {
    const ks = owners.get(id)!;
    const all = ks.length === Object.keys(LOAN_KINDS).length;
    const own = o.showIf;
    options.push(all ? o : { ...o, showIf: (v, ...rest) => ks.includes(String(v.kind ?? 'loan')) && (!own || (own as any)(v, ...rest)) });
  }
  const [loan, emi, mortgage] = [MODES[0], MODES[1], MODES[2]];
  return { ...loan, name: 'Loan, EMI and mortgage',
    description: 'Monthly repayment, total interest and a dated amortisation schedule for a loan, an EMI (with fee and APR) or a mortgage (with property tax, insurance and PMI), plus a balance chart and what prepayments save.',
    keywords: [...new Set([...(loan.keywords ?? []), ...(emi.keywords ?? []), ...(mortgage.keywords ?? []), 'emi', 'mortgage', 'loan'])],
    help: loan.help && { ...loan.help,
      steps: ['Choose the loan type: Loan, EMI or Mortgage.', ...(loan.help.steps ?? [])],
      notes: [...(loan.help.notes ?? []), 'EMI: ' + (emi.help?.notes?.[0] ?? ''), ...(mortgage.help?.notes ?? []).slice(0, 3).map((n) => 'Mortgage: ' + n)] },
    options,
    run: (ctx) => (LOAN_KINDS[String(ctx.opt.kind ?? 'loan')] ?? LOAN_KINDS.loan).mode.run(ctx),
  };
}
const LOAN_MODES: Mode[] = [mergedLoan(), ...MODES.slice(3)];

export default defineTool({
  id: 'loans-interest', name: 'Loans and Interest', category: 'utilities', icon: 'Landmark',
  aliases: [
    { id: 'emi-calculator', name: 'EMI calculator', mode: 'loan-calculator', keywords: ['emi', 'instalment', 'tenure', 'apr'], opt: { kind: 'emi', amount: 500000, rate: 9.5 } },
    { id: 'mortgage-calculator', name: 'Mortgage calculator', mode: 'loan-calculator', keywords: ['mortgage', 'home loan', 'pmi', 'piti'], opt: { kind: 'mortgage', rate: 6.5, years: 30 } },
  ],
  description: 'Loan repayments with dated schedules, prepayment comparisons and balance charts; interest, investment growth and savings plans. Amounts can be shown in international or Indian (lakh, crore) grouping.',
  keywords: ['finance', 'amortisation', 'amortization', 'repayment', 'investment', 'prepayment', 'lakh', 'crore'],
  modes: LOAN_MODES.map(formatted).map(withInteractiveCharts),
});
