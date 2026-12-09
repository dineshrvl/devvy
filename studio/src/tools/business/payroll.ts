import { defineTool, type OptionSpec } from '~/core/types';
import { COUNTRIES, regionOption, resolveRegion } from '~/tools/_shared/regions';
import { HRA_METROS, LEAVE_ENCASHMENT_CAP } from '~/tools/_shared/regions/india';
import { formatNumber } from '~/tools/utilities/_format';
import { PAY_REGION_OPTIONS, PAY_REGIONS } from './_payrollRegions';

/** Money in the region's own grouping and symbol: ₹12,34,567 in India, €1.234,57 in Germany. */
export const moneyIn = (code: string) => {
  const c = COUNTRIES[code];
  return (n: number, digits = 0) => (isFinite(n) ? `${n < 0 ? '-' : ''}${c?.symbol ?? ''}${formatNumber(Math.abs(n), digits, c?.numfmt ?? 'intl')}` : '-');
};
export const payRegion = (o: Record<string, any>) => resolveRegion(o.region, PAY_REGIONS);
export const forRegion = (code: string, opts: OptionSpec[]): OptionSpec[] => opts.map((o) => ({ ...o, showIf: (v: Record<string, any>) => payRegion(v) === code && (!o.showIf || o.showIf(v)) }));
export const GRATUITY_REGIONS = ['IN', 'AE'];
export const gratuityRegion = (o: Record<string, any>) => resolveRegion(o.region, GRATUITY_REGIONS);

export default defineTool({
  id: 'payroll', name: 'Salary and Payroll', category: 'business', icon: 'Banknote',
  description: 'Take-home pay from a salary or CTC for India (CTC breakup, PF, ESI, professional tax, old or new regime), the US (federal, FICA, states without income tax, Illinois), the UK (PAYE, NI, student loans), Canada (federal, CPP, EI, BC), Australia (tax, Medicare, super), the UAE and Singapore (CPF), plus gratuity and UAE end-of-service pay, HRA exemption, full and final settlement and pro-rata pay.',
  keywords: ['salary', 'payroll', 'take home pay', 'paycheck calculator', 'net pay', 'in hand salary'],
  modes: [
    { id: 'take-home-pay', name: 'Take-home pay', description: 'Monthly take-home pay from a CTC or gross salary, with every tax and contribution, by country.',
      keywords: ['take-home pay', 'paycheck calculator', 'net salary', 'salary after tax', ...new Set(PAY_REGION_OPTIONS.flatMap((e) => e.terms))],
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
        ...PAY_REGION_OPTIONS.flatMap((e) => forRegion(e.code, e.options))],
      run: async (ctx) => (await import('./_payrollRun')).runTakeHomePay(ctx) },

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
      run: async (ctx) => (await import('./_payrollRun')).runGratuityCalculator(ctx) },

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
      run: async (ctx) => (await import('./_payrollRun')).runHraExemption(ctx) },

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
      run: async (ctx) => (await import('./_payrollRun')).runFullFinalSettlement(ctx) },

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
      run: async (ctx) => (await import('./_payrollRun')).runProRataSalary(ctx) },
  ],
});
