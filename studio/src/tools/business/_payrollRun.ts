// Run functions of payroll.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type KvRow, type Output, type RunContext } from '~/core/types';
import { ratesRows, useRegion } from '~/tools/_shared/regions';
import { GRATUITY, GRATUITY_SOURCES, HRA_SOURCES, INDIA_AS_OF } from '~/tools/_shared/regions/india';
import { fullFinal, gratuityIndia, gratuityUae, hraExemption, proRata } from '~/tools/_shared/regions/payroll-in';
import { formatNumber } from '~/tools/utilities/_format';
import { num } from '~/tools/_shared/files';
import { ENGINE_BY_CODE, PAY_REGIONS } from './_payrollEngines';
import { moneyIn, GRATUITY_REGIONS } from './payroll';

const KIND_LABEL = { gross: 'Pay', tax: 'Tax', employee: 'Deduction', employer: 'Employer cost', info: '' } as const;
const UAE_SOURCES = [
  { label: 'UAE Government portal: end of service benefits in the private sector', url: 'https://u.ae/en/information-and-services/jobs/Sector-of-employment/employment-in-the-private-sector/end-of-service-benefits-for-employees-in-the-private-sector', checked: 'official' as const,
    note: '21 days\' basic wage a year for the first five years, 30 days after, pro rata for part years, at most two years\' wage. The daily wage is taken as basic ÷ 30, as payroll practice does; the law\'s text was not checked for the divisor' },
];

export function runTakeHomePay({ opt }: RunContext): Output | Promise<Output> {
  const code = useRegion(opt, PAY_REGIONS);
  const e = ENGINE_BY_CODE[code];
  const money = moneyIn(code);
  const r = e.compute(opt);
  const monthly = r.monthlyNet ?? r.net / 12;
  const sum = (k: string) => r.lines.filter((l) => l.kind === k).reduce((a, l) => a + l.yearly, 0);
  const summary: KvRow[] = [
    { label: 'Take-home pay per month', value: money(monthly), hint: r.monthlyNet !== undefined && Math.abs(r.monthlyNet * 12 - r.net) > 1 ? `${money(r.net)} a year, including payments made once a year` : `${money(r.net)} a year` },
    { label: 'Gross pay per month', value: money(r.gross / 12), hint: `${money(r.gross)} a year` },
    { label: 'Tax for the year', value: money(sum('tax')), hint: r.gross ? `${formatNumber((sum('tax') / r.gross) * 100, 1, 'plain')}% of gross pay` : undefined },
    { label: 'Employee contributions for the year', value: money(sum('employee')) },
    { label: 'Employer cost on top for the year', value: money(sum('employer')) },
    ...(r.extra ?? []).map((x) => ({ label: x.label, value: money(x.amount), hint: x.hint })),
    ...(e.simplified ? [{ label: 'Simplified', value: e.simplified }] : []),
    { label: 'Covers', value: e.covers },
  ];
  return { kind: 'multi', parts: [
    { title: 'Take-home pay', output: { kind: 'kv', hero: true, rows: summary } },
    { title: 'Breakdown', output: { kind: 'table', columns: ['Component', 'Type', 'Per month', 'Per year', 'Note'], filename: 'salary-breakdown.csv',
      rows: [...r.lines.map((l) => [l.label, KIND_LABEL[l.kind], money(l.yearly / 12), money(l.yearly), l.hint ?? '']), ['Take-home pay', '', money(monthly), money(r.net), '']] } },
    { title: 'Sources and notes', output: { kind: 'kv', rows: [...ratesRows(e.asOf, e.sources, { code, chosen: opt.region }), ...r.notes.map((n) => ({ label: 'Note', value: n }))] } },
  ] };
}

export function runGratuityCalculator({ opt }: RunContext): Output | Promise<Output> {
  const code = useRegion(opt, GRATUITY_REGIONS);
  const money = moneyIn(code);
  const wage = num(opt.wage, 'the last wage'), years = Math.max(0, Math.floor(num(opt.years, 'the years'))), months = Math.min(11, Math.max(0, Math.floor(num(opt.months, 'the months'))));
  if (code === 'AE') {
    const r = gratuityUae(wage, years + months / 12);
    return { kind: 'kv', hero: true, rows: [
      { label: 'End-of-service gratuity', value: money(r.amount, 2), hint: r.eligible ? undefined : 'Not due: needs at least one year of continuous service' },
      { label: 'First five years (21 days a year)', value: money(r.first, 2) },
      { label: 'After five years (30 days a year)', value: money(r.after, 2) },
      { label: 'Daily basic wage', value: money(r.daily, 2), hint: 'Monthly basic ÷ 30' },
      ...(r.capped ? [{ label: 'Capped', value: 'At two years\' basic wage' }] : []),
      ...ratesRows('2026-12-09', UAE_SOURCES, { code, chosen: opt.region }),
    ] };
  }
  const r = gratuityIndia({ wage, years, months, covered: opt.covered !== false, fixedTerm: !!opt.fixed, reason: opt.death ? 'death' : 'leaving' });
  return { kind: 'kv', hero: true, rows: [
    { label: 'Gratuity', value: money(r.amount), hint: r.eligible ? (r.capped ? `Capped at ${money(GRATUITY.cap)}` : undefined) : `Not due: needs ${r.minYears} year${r.minYears === 1 ? '' : 's'} of service` },
    { label: 'Years counted', value: formatNumber(r.years, opt.fixed ? 2 : 0, 'plain'), hint: opt.covered !== false ? (opt.fixed ? 'Fixed-term: pro rata for the exact time served' : 'A part year of more than six months counts as a year') : 'Completed years only' },
    { label: 'Formula', value: opt.covered !== false ? `15 × ${money(wage)} × ${formatNumber(r.years, 2, 'plain')} ÷ 26` : `15 × ${money(wage)} × ${r.years} ÷ 30` },
    { label: 'Before the cap', value: money(r.raw) },
    { label: 'Tax-free part (non-government employee)', value: money(Math.min(r.amount, GRATUITY.cap)), hint: 'Government employees\' gratuity is fully exempt' },
    ...ratesRows(INDIA_AS_OF, GRATUITY_SOURCES, { code, chosen: opt.region }),
  ] };
}

export function runHraExemption({ opt }: RunContext): Output | Promise<Output> {
  const m = Math.min(12, Math.max(1, Math.round(num(opt.months, 'the months'))));
  const r = hraExemption({ basic: num(opt.basic, 'the basic') * m, hra: num(opt.hra, 'the HRA') * m, rent: num(opt.rent, 'the rent') * m, metro: opt.metro !== 'other' });
  const money = moneyIn('IN');
  const least = Math.min(r.limits.received, r.limits.rentLessTenth, r.limits.share);
  const mark = (v: number) => (v === least ? ' (the least)' : '');
  return { kind: 'kv', hero: true, rows: [
    { label: `Exempt HRA for ${m} month${m === 1 ? '' : 's'}`, value: money(r.exempt), hint: `${money(r.exempt / m)} a month` },
    { label: 'Taxable HRA', value: money(r.taxable) },
    { label: `1. HRA received${mark(r.limits.received)}`, value: money(r.limits.received) },
    { label: `2. Rent minus 10% of salary${mark(r.limits.rentLessTenth)}`, value: money(r.limits.rentLessTenth) },
    { label: `3. ${opt.metro !== 'other' ? '50%' : '40%'} of salary${mark(r.limits.share)}`, value: money(r.limits.share) },
    ...ratesRows(INDIA_AS_OF, HRA_SOURCES),
  ] };
}

export function runFullFinalSettlement({ opt }: RunContext): Output | Promise<Output> {
  const gross = num(opt.gross, 'the monthly gross');
  const r = fullFinal({ monthlyGross: gross, monthDays: num(opt.monthDays, 'the days in the month'), daysWorked: num(opt.worked, 'the days worked'),
    leaveDays: num(opt.leave, 'the leave days'), leaveBasis: num(opt.leaveBasis, 'the leave pay'), leaveDivisor: num(opt.leaveDiv, 'the days in a month for leave'),
    noticeShortDays: num(opt.noticeShort, 'the notice days'), noticeBasis: gross, noticeDivisor: num(opt.monthDays, 'the days in the month'), noticePaidByEmployer: opt.noticeBy === 'pay',
    gratuity: num(opt.gratuity, 'the gratuity'), bonus: num(opt.bonus, 'the bonus'), reimbursements: num(opt.reimb, 'the reimbursements'), recoveries: num(opt.recover, 'the recoveries'), tds: num(opt.tds, 'the TDS') });
  const money = (n: number) => moneyIn('IN')(n, 2);
  return { kind: 'multi', parts: [
    { title: 'Settlement', output: { kind: 'kv', hero: true, rows: [
      { label: r.net < 0 ? 'Owed by the employee' : 'Net settlement', value: money(Math.abs(r.net)) },
      { label: 'Total earnings', value: money(r.earnings) }, { label: 'Total deductions', value: money(r.deductions) },
    ] } },
    { title: 'Statement', output: { kind: 'table', columns: ['Item', 'Earnings', 'Deductions', 'How'], filename: 'full-and-final.csv', rows: [
      ['Salary for days worked', money(r.salary), '', `${money(gross)} ÷ ${opt.monthDays} × ${opt.worked}`],
      ['Leave encashment', money(r.leave), '', `${money(num(opt.leaveBasis, ''))} ÷ ${opt.leaveDiv} × ${opt.leave}`],
      ['Notice pay', opt.noticeBy === 'pay' ? money(r.notice) : '', opt.noticeBy === 'pay' ? '' : money(r.notice), `${money(gross)} ÷ ${opt.monthDays} × ${opt.noticeShort}`],
      ['Gratuity', money(num(opt.gratuity, '')), '', ''], ['Bonus or incentive', money(num(opt.bonus, '')), '', ''], ['Reimbursements', money(num(opt.reimb, '')), '', ''],
      ['Recoveries', '', money(num(opt.recover, '')), ''], ['TDS', '', money(num(opt.tds, '')), ''],
      ['Net settlement', money(r.net), '', ''],
    ] } },
  ] };
}

export function runProRataSalary({ opt }: RunContext): Output | Promise<Output> {
  const r = proRata(num(opt.pay, 'the monthly pay'), num(opt.basis, 'the days in the basis'), num(opt.paid, 'the days paid'));
  const f = (n: number) => formatNumber(n, 2, 'intl');
  return { kind: 'kv', hero: true, rows: [{ label: 'Pay for the month', value: f(r.pay) }, { label: 'Per day', value: f(r.perDay) }, { label: 'Not paid', value: f(r.unpaid), hint: 'Monthly pay minus the pro-rata pay' }] };
}
