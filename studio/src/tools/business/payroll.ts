import { defineTool, type KvRow, type OptionSpec } from '~/core/types';
import { COUNTRIES, ratesRows, regionOption, resolveRegion, useRegion } from '~/tools/_shared/regions';
import { GRATUITY, GRATUITY_SOURCES, HRA_METROS, HRA_SOURCES, INDIA_AS_OF, LEAVE_ENCASHMENT_CAP } from '~/tools/_shared/regions/india';
import { fullFinal, gratuityIndia, gratuityUae, hraExemption, proRata } from '~/tools/_shared/regions/payroll-in';
import { formatNumber } from '~/tools/utilities/_format';
import { num } from '~/tools/_shared/files';
import { ENGINE_BY_CODE, ENGINES, PAY_REGIONS } from './_payrollEngines';

/** Money in the region's own grouping and symbol: ₹12,34,567 in India, €1.234,57 in Germany. */
export const moneyIn = (code: string) => {
  const c = COUNTRIES[code];
  return (n: number, digits = 0) => (isFinite(n) ? `${n < 0 ? '-' : ''}${c?.symbol ?? ''}${formatNumber(Math.abs(n), digits, c?.numfmt ?? 'intl')}` : '-');
};
const payRegion = (o: Record<string, any>) => resolveRegion(o.region, PAY_REGIONS);
const forRegion = (code: string, opts: OptionSpec[]): OptionSpec[] => opts.map((o) => ({ ...o, showIf: (v: Record<string, any>) => payRegion(v) === code && (!o.showIf || o.showIf(v)) }));

const KIND_LABEL = { gross: 'Pay', tax: 'Tax', employee: 'Deduction', employer: 'Employer cost', info: '' } as const;
const GRATUITY_REGIONS = ['IN', 'AE'];
const gratuityRegion = (o: Record<string, any>) => resolveRegion(o.region, GRATUITY_REGIONS);
const UAE_SOURCES = [
  { label: 'UAE Government portal: end of service benefits in the private sector', url: 'https://u.ae/en/information-and-services/jobs/Sector-of-employment/employment-in-the-private-sector/end-of-service-benefits-for-employees-in-the-private-sector', checked: 'official' as const,
    note: '21 days\' basic wage a year for the first five years, 30 days after, pro rata for part years, at most two years\' wage. The daily wage is taken as basic ÷ 30, as payroll practice does; the law\'s text was not checked for the divisor' },
];

export default defineTool({
  id: 'payroll', name: 'Salary and Payroll', category: 'business', icon: 'Banknote',
  description: 'Take-home pay from a salary or CTC for India (CTC breakup, PF, ESI, professional tax, old or new regime), the US (federal, FICA, states without income tax, Illinois), the UK (PAYE, NI, student loans), Canada (federal, CPP, EI, BC), Australia (tax, Medicare, super), the UAE and Singapore (CPF), plus gratuity and UAE end-of-service pay, HRA exemption, full and final settlement and pro-rata pay.',
  keywords: ['salary', 'payroll', 'take home pay', 'paycheck calculator', 'net pay', 'in hand salary'],
  modes: [
    { id: 'take-home-pay', name: 'Take-home pay', description: 'Monthly take-home pay from a CTC or gross salary, with every tax and contribution, by country.',
      keywords: ['take-home pay', 'paycheck calculator', 'net salary', 'salary after tax', ...new Set(ENGINES.flatMap((e) => e.terms))],
      help: {
        summary: 'Works out monthly take-home pay with the taxes and contributions of the chosen country, and what the employer pays on top. For India it splits a CTC into basic, HRA and special allowance, takes off employee PF, ESI, professional tax and income tax under the new or old regime, and compares the two regimes.',
        steps: [
          'Pick the region. It starts on the one you used last, or the one in your browser\'s language settings.',
          'Enter the CTC (India) or the gross salary, and the options that apply to you.',
          'Read the breakdown tab for every component per month and per year, and the sources tab for where each rate comes from.',
        ],
        example: { input: 'India, CTC 12,00,000, new regime, basic 50%, HRA 40% of basic, PF on the 25,000 ceiling, gratuity in CTC, Maharashtra', output: 'Take-home pay per month ₹91,388\nGross pay per month ₹94,596\nTax for the year ₹0\nTax under the old regime instead ₹1,31,556', note: 'Gross = 1,00,000 a month − employer PF 3,000 (12% of 25,000) − gratuity 2,404 (4.81% of 50,000 basic). Taxable income 10,60,154 is under 12 lakh, so the 87A rebate takes the tax to nil. In hand = gross − employee PF 3,000 − professional tax 208.' },
        notes: [
          'India: rates for FY 2026-27. The PF wage ceiling is 25,000 a month from 17 September 2026 (choose 15,000 for earlier months). Employer PF up to 7.5 lakh a year is not taxed and is not counted in taxable salary.',
          'Countries are added only once their official rates have been checked: India, the United States, the United Kingdom, Canada, Australia, the UAE and Singapore so far. Every result lists its sources and the date the rates were checked.',
          'An estimate for a typical employee. It is not tax advice and does not replace a payslip.',
        ],
      },
      options: [regionOption(PAY_REGIONS, { help: 'The country whose tax and contribution rules apply. Starts on the region you picked last time, or the one in your browser\'s language settings.' }),
        ...ENGINES.flatMap((e) => forRegion(e.code, e.options))],
      run: ({ opt }) => {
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
      } },

    { id: 'gratuity-calculator', name: 'Gratuity and end-of-service pay', description: 'India gratuity (15/26 rule, 20 lakh cap, fixed-term after one year) or UAE end-of-service gratuity.',
      keywords: ['gratuity calculator', 'gratuity formula', 'end of service gratuity', 'eosb calculator', 'uae gratuity', 'payment of gratuity act'],
      help: {
        summary: 'India: gratuity = 15 × last monthly basic + DA × years of service ÷ 26, for employees with five years of service, or one year on a fixed-term contract (Code on Social Security, from 21 November 2025). UAE: 21 days\' basic pay for each of the first five years and 30 days for each year after, for at least one year of service.',
        example: { input: 'India, last basic + DA 60,000 a month, 20 years 7 months, covered by the Act', output: 'Gratuity ₹7,26,923', note: '15 × 60,000 × 21 ÷ 26. The 7 months count as a full year because they are more than six.' },
        notes: [
          'India, covered by the Act: a part year of more than six months counts as a year. Not covered: completed years only, at 15 days out of 30 (half a month\'s average salary of the last ten months).',
          'India: at most 20 lakh, which is also the income tax exemption limit for non-government employees.',
          'Gratuity is paid on death or disablement whatever the length of service.',
          'UAE: for foreign workers; Emirati nationals are covered by pension law instead. Unpaid absence does not count as service.',
        ],
      },
      options: [
        regionOption(GRATUITY_REGIONS),
        { id: 'wage', label: 'Last monthly wage', kind: 'number', default: 60000, min: 0, help: 'India: basic + dearness allowance. UAE: basic wage only, without allowances.' },
        { id: 'years', label: 'Years of service', kind: 'number', default: 20, min: 0, step: 1 },
        { id: 'months', label: 'And months', kind: 'number', default: 7, min: 0, max: 11, step: 1 },
        { id: 'covered', label: 'Employer is covered by the Gratuity Act / Code', kind: 'toggle', default: true, help: 'Establishments with 10 or more employees.', showIf: (o) => gratuityRegion(o) === 'IN' },
        { id: 'fixed', label: 'Fixed-term employee', kind: 'toggle', default: false, help: 'Eligible after one year; paid pro rata for the time served.', showIf: (o) => gratuityRegion(o) === 'IN' },
        { id: 'death', label: 'Leaving because of death or disablement', kind: 'toggle', default: false, showIf: (o) => gratuityRegion(o) === 'IN' },
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'hra-exemption', name: 'HRA exemption (India)', description: 'House rent allowance exemption under the old regime, with the eight 50% cities of the Income-tax Rules, 2026.',
      keywords: ['hra exemption calculator', 'hra calculator', 'house rent allowance', 'rent receipt'],
      help: {
        summary: 'Works out how much of the house rent allowance is free of income tax under the old regime: the least of the HRA received, the rent paid minus 10% of salary, and 50% of salary in Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Pune or Ahmedabad (40% elsewhere). Salary here means basic + DA.',
        example: { input: 'Basic 50,000, HRA 20,000, rent 25,000 a month, Bengaluru', output: 'Exempt HRA ₹2,40,000 a year\nTaxable HRA ₹0' },
        notes: ['The new regime gives no HRA exemption.', 'Bengaluru, Hyderabad, Pune and Ahmedabad moved to 50% from 1 April 2026 under the Income-tax Rules, 2026.', 'Rent above 1 lakh a year needs the landlord\'s PAN.'],
      },
      options: [
        { id: 'basic', label: 'Basic + DA', kind: 'number', default: 50000, min: 0, unit: '₹/month' },
        { id: 'hra', label: 'HRA received', kind: 'number', default: 20000, min: 0, unit: '₹/month' },
        { id: 'rent', label: 'Rent paid', kind: 'number', default: 25000, min: 0, unit: '₹/month' },
        { id: 'metro', label: 'City', kind: 'select', default: 'metro', choices: [{ value: 'metro', label: `${HRA_METROS.join(', ')} (50%)` }, { value: 'other', label: 'Anywhere else (40%)' }] },
        { id: 'months', label: 'Months', kind: 'number', default: 12, min: 1, max: 12, step: 1 },
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'full-final-settlement', name: 'Full and final settlement', description: 'Salary for the last month, leave encashment, notice pay, gratuity, bonus and recoveries in one statement.',
      keywords: ['full and final settlement calculator', 'fnf calculator', 'f&f settlement', 'leave encashment calculator', 'notice period recovery', 'final pay'],
      help: {
        summary: 'Builds a full and final settlement: salary for the days worked in the last month, leave encashment, notice pay (paid by the employer, or recovered when you leave without serving it), gratuity, bonus and reimbursements, minus recoveries and TDS.',
        steps: ['Enter the monthly gross and the days worked in the last month.', 'Enter the leave balance and the pay it is encashed on (often basic), with the days that make a month (26 or 30).', 'Enter any notice days not served, and who pays for them.', 'Add gratuity (from the gratuity calculator), bonus, reimbursements, recoveries and TDS.'],
        example: { input: 'Gross 80,000, 15 of 30 days, 12 leave days on basic 40,000 ÷ 26, gratuity 1,50,000', output: 'Net settlement ₹2,08,461.54' },
        notes: [`Leave encashment on leaving is tax-free up to ${moneyIn('IN')(LEAVE_ENCASHMENT_CAP)} for non-government employees (the limit since 1 April 2023).`, 'Labour Codes: the full and final settlement must be paid within two working days of the last working day.', 'Works for any country: the leave cap note applies to India only.'],
      },
      options: [
        { id: 'gross', label: 'Monthly gross pay', kind: 'number', default: 80000, min: 0 },
        { id: 'monthDays', label: 'Days in the last month', kind: 'number', default: 30, min: 1, max: 31, step: 1 },
        { id: 'worked', label: 'Days worked in the last month', kind: 'number', default: 15, min: 0, max: 31, step: 1 },
        { id: 'leave', label: 'Leave days to encash', kind: 'number', default: 12, min: 0 },
        { id: 'leaveBasis', label: 'Monthly pay leave is encashed on', kind: 'number', default: 40000, min: 0, help: 'Often basic, or basic + DA.' },
        { id: 'leaveDiv', label: 'Days in a month for leave', kind: 'number', default: 26, min: 1, max: 31, step: 1, help: '26 working days or 30 calendar days, as your policy says.' },
        { id: 'noticeShort', label: 'Notice days not served', kind: 'number', default: 0, min: 0 },
        { id: 'noticeBy', label: 'Notice pay', kind: 'select', default: 'recover', choices: [{ value: 'recover', label: 'Recovered from the employee' }, { value: 'pay', label: 'Paid by the employer (in lieu of notice)' }] },
        { id: 'gratuity', label: 'Gratuity', kind: 'number', default: 150000, min: 0 },
        { id: 'bonus', label: 'Bonus or incentive due', kind: 'number', default: 0, min: 0 },
        { id: 'reimb', label: 'Reimbursements due', kind: 'number', default: 0, min: 0 },
        { id: 'recover', label: 'Recoveries (loans, advances, assets)', kind: 'number', default: 0, min: 0 },
        { id: 'tds', label: 'TDS on the settlement', kind: 'number', default: 0, min: 0 },
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'pro-rata-salary', name: 'Pro-rata salary', description: 'Pay for a part month: joining or leaving mid-month, or unpaid leave (LOP).',
      keywords: ['pro rata salary calculator', 'prorated salary', 'lop calculator', 'loss of pay', 'mid month joining salary', 'partial month pay'],
      help: {
        summary: 'Works out the pay for part of a month: monthly pay ÷ days in the basis × days paid. Use it for a joiner or leaver in the middle of a month, or to take off unpaid leave (loss of pay).',
        example: { input: 'Monthly pay 60,000, 30 calendar days, joined on the 12th (19 days paid)', output: 'Pay for the month 38,000.00\nPer day 2,000.00' },
        notes: ['Employers use one of three bases: calendar days in that month (28 to 31), a fixed 30 days, or working days (often 26). Check your policy or contract; the result changes with it.', 'Deductions such as PF and tax are worked out on the pro-rata pay, not on the full month.'],
      },
      options: [
        { id: 'pay', label: 'Monthly pay', kind: 'number', default: 60000, min: 0 },
        { id: 'basis', label: 'Days in the basis', kind: 'number', default: 30, min: 1, max: 31, step: 1, help: 'Calendar days in the month, 30, or working days (26).' },
        { id: 'paid', label: 'Days paid', kind: 'number', default: 19, min: 0, max: 31, step: 0.5, help: 'Days from joining to the month end, or days in the month minus unpaid leave.' },
      ],
      run: ({ opt }) => {
        const r = proRata(num(opt.pay, 'the monthly pay'), num(opt.basis, 'the days in the basis'), num(opt.paid, 'the days paid'));
        const f = (n: number) => formatNumber(n, 2, 'intl');
        return { kind: 'kv', hero: true, rows: [{ label: 'Pay for the month', value: f(r.pay) }, { label: 'Per day', value: f(r.perDay) }, { label: 'Not paid', value: f(r.unpaid), hint: 'Monthly pay minus the pro-rata pay' }] };
      } },
  ],
});
