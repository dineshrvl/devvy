/**
 * Loan maths for the Repayment Calculator: payment, amortisation schedule with real dates,
 * interest-only periods, balloon, extra repayments, fees, rate changes, APR, and solving for
 * payment, amount, rate or term. Money is rounded to the currency's minor unit every period,
 * the way a lender's schedule is, and the final payment absorbs the rounding.
 */

export type Frequency = 'weekly' | 'fortnightly' | 'monthly' | 'quarterly' | 'semiannually' | 'annually';
export type Compounding = 'same' | 'daily' | 'monthly' | 'quarterly' | 'semiannually' | 'annually' | 'continuous';
export const PER_YEAR: Record<Frequency, number> = { weekly: 52, fortnightly: 26, monthly: 12, quarterly: 4, semiannually: 2, annually: 1 };
const COMPOUNDS: Record<Exclude<Compounding, 'same' | 'continuous'>, number> = { daily: 365, monthly: 12, quarterly: 4, semiannually: 2, annually: 1 };

export interface OneOff { period: number; amount: number }
export interface RateChange { period: number; annualRate: number }
export interface LoanInput {
  principal: number;
  /** Nominal annual rate in percent. */
  annualRate: number;
  /** Number of scheduled payments. */
  periods: number;
  frequency: Frequency;
  compounding?: Compounding;
  /** reducing: interest on the outstanding balance. flat: interest on the original amount for the whole term. */
  method?: 'reducing' | 'flat';
  /** Payments at the start that cover interest only. */
  interestOnly?: number;
  /** Amount still owed after the last regular payment, paid with it (residual). */
  balloon?: number;
  extra?: number; extraFrom?: number;
  oneOffs?: OneOff[];
  /** After a one-off repayment: keep the payment and finish sooner, or keep the term and lower the payment. */
  afterExtra?: 'shorter' | 'lower';
  upfrontFee?: number; financeFee?: boolean; periodFee?: number;
  /** ISO date the loan starts. The first payment is one period later. */
  startDate?: string;
  rateChanges?: RateChange[];
  /** Fixed regular payment. Without it the payment is worked out from the other values. */
  payment?: number;
  /** Decimal places of the currency (2 for most, 0 for JPY). */
  decimals?: number;
}
export interface Row {
  n: number; date: string; rate: number;
  /** Regular payment (interest + scheduled principal). */
  payment: number; interest: number; principal: number;
  extra: number; fee: number; balloon: number;
  /** Everything paid this period. */
  total: number; balance: number;
}
export interface Summary {
  payment: number; periods: number; scheduledPeriods: number;
  totalInterest: number; totalPrincipal: number; totalFees: number; totalExtra: number; totalPaid: number;
  firstDate: string; payoffDate: string; lastPayment: number; balloon: number;
  /** Annual percentage rate including fees, nominal, in percent. */
  apr: number;
  /** Effective annual rate including fees, in percent. */
  effectiveRate: number;
  /** Against the same loan without extra repayments. */
  interestSaved: number; periodsSaved: number;
}
export interface Result { rows: Row[]; summary: Summary }

const roundTo = (v: number, d: number) => { const f = 10 ** d; return Math.round((v + Number.EPSILON * Math.sign(v)) * f) / f; };

/** Interest rate per payment period, as a fraction. */
export function periodRate(annualRate: number, frequency: Frequency, compounding: Compounding = 'same'): number {
  const a = annualRate / 100; const ppy = PER_YEAR[frequency];
  if (compounding === 'same') return a / ppy;
  if (compounding === 'continuous') return Math.exp(a / ppy) - 1;
  const m = COMPOUNDS[compounding];
  return (1 + a / m) ** (m / ppy) - 1;
}

/** Level payment that takes `principal` down to `balloon` in `n` periods at rate `r` per period. */
export function levelPayment(principal: number, r: number, n: number, balloon = 0): number {
  if (n <= 0) return principal - balloon;
  if (Math.abs(r) < 1e-12) return (principal - balloon) / n;
  const g = (1 + r) ** -n;
  return ((principal - balloon * g) * r) / (1 - g);
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Date of payment `k` (1 = first). Month-based frequencies keep the day of the month, clamped to the month's length. */
export function paymentDate(start: string, k: number, frequency: Frequency): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(start ?? '');
  const y0 = m ? Number(m[1]) : new Date().getFullYear(); const m0 = m ? Number(m[2]) - 1 : new Date().getMonth(); const d0 = m ? Number(m[3]) : new Date().getDate();
  if (frequency === 'weekly' || frequency === 'fortnightly') {
    const d = new Date(Date.UTC(y0, m0, d0 + k * (frequency === 'weekly' ? 7 : 14)));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const months = k * (12 / PER_YEAR[frequency]);
  const total = m0 + months; const y = y0 + Math.floor(total / 12); const mo = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  return `${y}-${pad(mo + 1)}-${pad(Math.min(d0, last))}`;
}

/** Internal rate of return per period of: receive `amount` now, pay `flows` at the end of each period. */
export function irr(amount: number, flows: number[]): number {
  if (amount <= 0 || !flows.length) return 0;
  const npv = (i: number) => { let v = -amount; let f = 1; for (const c of flows) { f /= 1 + i; v += c * f; } return v; };
  if (npv(0) <= 0) return 0;
  let lo = 0; let hi = 1;
  while (npv(hi) > 0 && hi < 1e4) hi *= 2;
  for (let k = 0; k < 100; k++) { const mid = (lo + hi) / 2; if (npv(mid) > 0) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

function check(i: LoanInput) {
  if (!(i.principal > 0)) throw new Error('Enter a loan amount greater than zero.');
  if (!(i.annualRate >= 0)) throw new Error('The interest rate cannot be negative.');
  if (!(i.periods >= 1) || !Number.isFinite(i.periods)) throw new Error('The term must be at least one payment.');
  if (i.periods > 5200) throw new Error('The term is too long: at most 5,200 payments.');
  if ((i.balloon ?? 0) < 0 || (i.balloon ?? 0) >= i.principal) throw new Error('The balloon must be smaller than the loan amount.');
  if ((i.interestOnly ?? 0) >= i.periods) throw new Error('The interest-only period must be shorter than the term.');
}

function build(input: LoanInput): Row[] {
  check(input);
  const d = input.decimals ?? 2; const R = (v: number) => roundTo(v, d);
  const n = Math.round(input.periods); const freq = input.frequency; const comp = input.compounding ?? 'same';
  const balloon = R(input.balloon ?? 0); const io = Math.max(0, Math.round(input.interestOnly ?? 0));
  const financed = input.financeFee ? (input.upfrontFee ?? 0) : 0;
  const start = input.startDate || new Date().toISOString().slice(0, 10);
  const changes = new Map((input.rateChanges ?? []).filter((c) => c.period >= 1 && c.annualRate >= 0).map((c) => [Math.round(c.period), c.annualRate]));
  const oneOffs = new Map<number, number>();
  for (const o of input.oneOffs ?? []) if (o.amount > 0 && o.period >= 1) oneOffs.set(Math.round(o.period), (oneOffs.get(Math.round(o.period)) ?? 0) + o.amount);
  const rows: Row[] = [];
  let balance = R(input.principal + financed);
  let annual = input.annualRate; let r = periodRate(annual, freq, comp);
  const fee = R(input.periodFee ?? 0);

  if (input.method === 'flat') {
    const interestEach = R((balance * (annual / 100) * (n / PER_YEAR[freq])) / n);
    const principalEach = R((balance - balloon) / n);
    for (let k = 1; k <= n; k++) {
      const last = k === n;
      const principal = last ? R(balance - balloon) : principalEach;
      balance = R(balance - principal);
      const b = last ? balance : 0; if (last) balance = 0;
      rows.push({ n: k, date: paymentDate(start, k, freq), rate: annual, payment: R(principal + interestEach), interest: interestEach, principal, extra: 0, fee, balloon: b, total: R(principal + interestEach + fee + b), balance });
    }
    return rows;
  }

  const fixed = input.payment && input.payment > 0 ? R(input.payment) : null;
  let payment = fixed ?? R(levelPayment(balance, r, n - io, balloon));
  for (let k = 1; k <= n && balance > 0; k++) {
    if (changes.has(k)) {
      annual = changes.get(k)!; r = periodRate(annual, freq, comp);
      if (!fixed && k > io) payment = R(levelPayment(balance, r, n - k + 1, balloon));
    }
    if (!fixed && k === io + 1 && io > 0) payment = R(levelPayment(balance, r, n - io, balloon));
    const interest = R(balance * r);
    const last = k === n;
    let principal: number; let pay: number;
    if (k <= io) { principal = 0; pay = interest; }
    else {
      if (payment <= interest && !last) throw new Error(`A payment of ${payment.toFixed(d)} does not cover the interest of ${interest.toFixed(d)} in period ${k}: the loan would never be repaid.`);
      principal = R(payment - interest); pay = payment;
    }
    const room = R(balance - balloon);
    if (last || principal >= room) { principal = Math.max(0, room); pay = R(principal + interest); }
    let extra = (k >= (input.extraFrom ?? 1) ? input.extra ?? 0 : 0) + (oneOffs.get(k) ?? 0);
    extra = R(Math.min(Math.max(0, extra), room - principal));
    balance = R(balance - principal - extra);
    // the loan ends when only the balloon is left
    const done = last || balance <= balloon;
    const b = done ? balance : 0;
    if (done) balance = 0;
    rows.push({ n: k, date: paymentDate(start, k, freq), rate: annual, payment: pay, interest, principal, extra, fee, balloon: b, total: R(pay + extra + fee + b), balance });
    if (!done && !fixed && oneOffs.has(k) && input.afterExtra === 'lower' && k >= io) payment = R(levelPayment(balance, r, n - k, balloon));
  }
  return rows;
}

function summarise(input: LoanInput, rows: Row[], baseline: Row[] | null): Summary {
  const d = input.decimals ?? 2; const R = (v: number) => roundTo(v, d);
  const sum = (f: (r: Row) => number) => R(rows.reduce((a, r) => a + f(r), 0));
  const upfront = input.upfrontFee ?? 0;
  const totalInterest = sum((r) => r.interest);
  const totalFees = R(sum((r) => r.fee) + upfront);
  const ppy = PER_YEAR[input.frequency];
  const received = input.principal - (input.financeFee ? 0 : upfront);
  const i = irr(received, rows.map((r) => r.total));
  const io = Math.round(input.interestOnly ?? 0);
  const typical = rows[Math.min(rows.length - 1, io)] ?? rows[0];
  const baseInterest = baseline ? baseline.reduce((a, r) => a + r.interest, 0) : totalInterest;
  const last = rows[rows.length - 1];
  return {
    payment: typical.payment, periods: rows.length, scheduledPeriods: Math.round(input.periods),
    totalInterest, totalPrincipal: R(sum((r) => r.principal + r.extra + r.balloon)), totalFees, totalExtra: sum((r) => r.extra),
    totalPaid: R(sum((r) => r.total) + (input.financeFee ? 0 : upfront)),
    firstDate: rows[0].date, payoffDate: last.date, lastPayment: R(last.payment + last.extra), balloon: last.balloon,
    apr: roundTo(i * ppy * 100, 4), effectiveRate: roundTo(((1 + i) ** ppy - 1) * 100, 4),
    interestSaved: R(baseInterest - totalInterest), periodsSaved: baseline ? baseline.length - rows.length : 0,
  };
}

export const hasExtras = (i: LoanInput) => (i.extra ?? 0) > 0 || (i.oneOffs ?? []).some((o) => o.amount > 0);

export function amortise(input: LoanInput): Result {
  const rows = build(input);
  const baseline = hasExtras(input) && input.method !== 'flat' ? build({ ...input, extra: 0, oneOffs: [] }) : null;
  return { rows, summary: summarise(input, rows, baseline) };
}

/** The regular payment the inputs lead to (after any interest-only period). */
export function regularPayment(input: LoanInput): number {
  const d = input.decimals ?? 2;
  const principal = input.principal + (input.financeFee ? input.upfrontFee ?? 0 : 0);
  const n = Math.round(input.periods);
  if (input.method === 'flat') return roundTo((principal - (input.balloon ?? 0)) / n + (principal * (input.annualRate / 100) * (n / PER_YEAR[input.frequency])) / n, d);
  return roundTo(levelPayment(principal, periodRate(input.annualRate, input.frequency, input.compounding), n - Math.round(input.interestOnly ?? 0), input.balloon ?? 0), d);
}

export type SolveFor = 'payment' | 'principal' | 'rate' | 'term';
/**
 * Work out one value from the others. For anything but the payment, `target` is the regular
 * payment the borrower wants. Returns the input completed with the solved value.
 */
export function solve(input: LoanInput, what: SolveFor, target = 0): LoanInput {
  if (what === 'payment') return { ...input, payment: undefined };
  if (!(target > 0)) throw new Error('Enter the payment you want to make.');
  const raw = (i: LoanInput) => {
    const principal = i.principal + (i.financeFee ? i.upfrontFee ?? 0 : 0); const n = Math.round(i.periods);
    if (i.method === 'flat') return (principal - (i.balloon ?? 0)) / n + (principal * (i.annualRate / 100) * (n / PER_YEAR[i.frequency])) / n;
    return levelPayment(principal, periodRate(i.annualRate, i.frequency, i.compounding), n - Math.round(i.interestOnly ?? 0), i.balloon ?? 0);
  };
  const d = input.decimals ?? 2;
  if (what === 'principal') {
    let lo = (input.balloon ?? 0) + 0.01; let hi = Math.max(1e4, target * input.periods * 4);
    while (raw({ ...input, principal: hi }) < target && hi < 1e13) hi *= 2;
    for (let k = 0; k < 200; k++) { const mid = (lo + hi) / 2; if (raw({ ...input, principal: mid }) < target) lo = mid; else hi = mid; }
    // the largest amount whose rounded payment does not exceed the target
    let p = roundTo(hi, d);
    while (regularPayment({ ...input, principal: p }) > target && p > 0) p = roundTo(p - 10 ** -d, d);
    return { ...input, principal: p, payment: undefined };
  }
  if (what === 'rate') {
    if (raw({ ...input, annualRate: 0 }) > target) throw new Error('That payment is too low to repay the loan in this term, even at 0% interest.');
    let lo = 0; let hi = 1;
    while (raw({ ...input, annualRate: hi }) < target && hi < 1e4) hi *= 2;
    for (let k = 0; k < 200; k++) { const mid = (lo + hi) / 2; if (raw({ ...input, annualRate: mid }) < target) lo = mid; else hi = mid; }
    return { ...input, annualRate: roundTo((lo + hi) / 2, 4), payment: undefined };
  }
  // term: the fewest payments of `target` that repay the loan; the last one is smaller
  const first = { ...input, periods: 5200 };
  const principal = input.principal + (input.financeFee ? input.upfrontFee ?? 0 : 0);
  const r = periodRate(input.annualRate, input.frequency, input.compounding);
  if (input.method !== 'flat' && target <= principal * r) throw new Error(`A payment of ${target.toFixed(d)} only covers the interest (${(principal * r).toFixed(d)} per period): the loan would never be repaid.`);
  let lo = 1; let hi = 5200;
  if (raw(first) > target) throw new Error('That payment is too low to repay the loan within 5,200 payments.');
  while (lo < hi) { const mid = (lo + hi) >> 1; if (raw({ ...input, periods: Math.max(mid, Math.round(input.interestOnly ?? 0) + 1) }) <= target) hi = mid; else lo = mid + 1; }
  return { ...input, periods: lo, payment: input.method === 'flat' ? undefined : target };
}

export interface YearRow { year: string; payments: number; interest: number; principal: number; fees: number; total: number; balance: number }
/** Totals per calendar year, for the chart and the yearly table. */
export function byYear(rows: Row[], decimals = 2): YearRow[] {
  const out: YearRow[] = [];
  for (const r of rows) {
    const year = r.date.slice(0, 4);
    let y = out[out.length - 1];
    if (!y || y.year !== year) out.push((y = { year, payments: 0, interest: 0, principal: 0, fees: 0, total: 0, balance: 0 }));
    y.payments++; y.interest += r.interest; y.principal += r.principal + r.extra + r.balloon; y.fees += r.fee; y.total += r.total; y.balance = r.balance;
  }
  for (const y of out) { y.interest = roundTo(y.interest, decimals); y.principal = roundTo(y.principal, decimals); y.fees = roundTo(y.fees, decimals); y.total = roundTo(y.total, decimals); }
  return out;
}

export const SCHEDULE_COLUMNS = ['No.', 'Date', 'Rate %', 'Payment', 'Interest', 'Principal', 'Extra', 'Fee', 'Balloon', 'Total paid', 'Balance'];
export const scheduleCells = (r: Row): (string | number)[] => [r.n, r.date, r.rate, r.payment, r.interest, r.principal, r.extra, r.fee, r.balloon, r.total, r.balance];
