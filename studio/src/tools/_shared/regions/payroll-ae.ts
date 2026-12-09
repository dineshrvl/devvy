/** United Arab Emirates take-home pay: no personal income tax; GPSSA pension contributions for UAE nationals; gratuity accrual. */
import type { PayLine, PayrollEngine } from './payroll';
import type { Source } from './index';

export const UAE_AS_OF = '2026-12-09';
export const GPSSA = {
  /** Federal Decree-Law 57 of 2023, for nationals who joined from 31 October 2023. */
  new: { employee: 0.11, employer: 0.15 },
  /** Federal Law 7 of 1999, for nationals already insured before then. */
  old: { employee: 0.05, employer: 0.125 },
  /** The government pays 2.5% for private-sector nationals; under the 2023 law only below this contribution salary, out of the employer's 15%. */
  government: 0.025, governmentBelow: 20000,
  /** Highest monthly contribution salary in the private sector. */
  cap: 70000,
};
export const UAE_PAY_SOURCES: Source[] = [
  { label: 'UAE Government portal (u.ae): taxation', url: 'https://u.ae/en/information-and-services/finance-and-investment/taxation', checked: 'official', note: 'No personal income tax on employment income' },
  { label: 'GPSSA: contribution rates under the 2023 law and Law 7 of 1999', url: 'https://gpssa.gov.ae/pages/en/media-center/news/gpssa-explains-monthly-pension-contributions-government-and-private-sector', checked: 'secondary', note: 'GPSSA pages could not be opened from here; rates from GPSSA news snippets, PwC and The National: 11% employee and 15% employer (12.5% where the government pays 2.5% below AED 20,000); old law 5% and 12.5% plus 2.5% government; cap AED 70,000' },
  { label: 'UAE Government portal: end of service benefits in the private sector', url: 'https://u.ae/en/information-and-services/jobs/Sector-of-employment/employment-in-the-private-sector/end-of-service-benefits-for-employees-in-the-private-sector', checked: 'official', note: '21 days\' basic wage a year for the first five years, 30 days after' },
];

/** GPSSA contributions per month for a national. */
export function gpssa(contribSalary: number, scheme: 'new' | 'old') {
  const s = Math.min(Math.max(0, contribSalary), GPSSA.cap);
  const r = GPSSA[scheme];
  const govShare = scheme === 'old' || s < GPSSA.governmentBelow ? GPSSA.government : 0;
  // Under the 2023 law the government's 2.5% comes out of the 15%; under the old law it is on top of 12.5%.
  const employer = scheme === 'new' ? s * (r.employer - govShare) : s * r.employer;
  return { salary: s, employee: s * r.employee, employer, government: s * govShare };
}

export const UAE_ENGINE: PayrollEngine = {
  code: 'AE', asOf: UAE_AS_OF, sources: UAE_PAY_SOURCES,
  covers: 'No income tax; GPSSA pension for UAE nationals; end-of-service gratuity accrual',
  terms: ['uae salary calculator', 'dubai salary after tax', 'gpssa contribution calculator', 'uae pension contribution', 'abu dhabi take home pay'],
  options: [
    { id: 'ae_basic', label: 'Basic salary per month', kind: 'number', default: 15000, min: 0, unit: 'AED' },
    { id: 'ae_allow', label: 'Allowances per month (housing, transport, other)', kind: 'number', default: 10000, min: 0, unit: 'AED' },
    { id: 'ae_national', label: 'UAE national (GPSSA pension applies)', kind: 'toggle', default: false },
    { id: 'ae_scheme', label: 'Pension law', kind: 'select', default: 'new', choices: [{ value: 'new', label: 'Joined from 31 October 2023 (11% employee)' }, { value: 'old', label: 'Insured before then (5% employee)' }], showIf: (o) => !!o.ae_national },
    { id: 'ae_contrib', label: 'Contribution salary per month (if different)', kind: 'number', min: 0, unit: 'AED', showIf: (o) => !!o.ae_national, help: 'The salary GPSSA contributions are worked out on, as registered with GPSSA (set each January in the private sector). Left empty, basic plus allowances is used.' },
    { id: 'ae_years', label: 'Years of service so far', kind: 'number', default: 2, min: 0, help: 'For the end-of-service gratuity accrual: 21 days of basic pay a year for the first five years, 30 days after.' },
  ],
  compute(o) {
    const basic = Number(o.ae_basic) || 0, allow = Number(o.ae_allow) || 0;
    const gross = basic + allow;
    if (!(gross > 0)) throw new Error('Enter a salary above zero.');
    const national = !!o.ae_national;
    const scheme = o.ae_scheme === 'old' ? 'old' : 'new';
    const g = national ? gpssa(typeof o.ae_contrib === 'number' && o.ae_contrib > 0 ? o.ae_contrib : gross, scheme) : undefined;
    const days = (Number(o.ae_years) || 0) >= 5 ? 30 : 21;
    const accrual = (basic / 30) * days * 1; // per year of service
    const lines: PayLine[] = [
      { label: 'Basic salary', yearly: basic * 12, kind: 'gross' },
      { label: 'Allowances', yearly: allow * 12, kind: 'gross' },
      { label: 'Income tax', yearly: 0, kind: 'tax', hint: 'The UAE does not tax employment income' },
      ...(g ? [
        { label: `GPSSA pension, employee (${scheme === 'new' ? '11%' : '5%'})`, yearly: g.employee * 12, kind: 'employee' as const, hint: `On a contribution salary of AED ${Math.round(g.salary).toLocaleString('en-US')} a month` },
        { label: 'GPSSA pension, employer', yearly: g.employer * 12, kind: 'employer' as const },
        ...(g.government ? [{ label: 'GPSSA pension, paid by the government (2.5%)', yearly: g.government * 12, kind: 'info' as const }] : []),
      ] : []),
      { label: `End-of-service gratuity accrual (${days} days of basic a year)`, yearly: accrual, kind: 'employer', hint: 'Paid when the employment ends; the Gratuity mode works out the amount due' },
    ];
    const net = gross * 12 - (g ? g.employee * 12 : 0);
    return {
      gross: gross * 12, net, lines,
      notes: [
        'Expatriate employees have nothing taken off: take-home pay is the contract salary. GPSSA pension applies to UAE nationals (GCC nationals pay into their own country\'s scheme instead, not modelled here).',
        'GPSSA contribution salary in the private sector is set each January and does not change with a mid-year raise.',
        'Gratuity is not paid monthly: it is shown as an employer cost that builds up each year. Unpaid leave days do not count towards it.',
      ],
    };
  },
};
