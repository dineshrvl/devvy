/** Singapore take-home pay: CPF contributions (from 1 January 2026) and resident income tax (YA 2024 onwards). */
import { bandTax, type PayLine, type PayrollEngine } from './payroll';
import type { Source } from './index';

export const SG_AS_OF = '2026-12-09';
/** CPF rates for Singapore Citizens and third-year-on Permanent Residents, monthly wages above $750, from 1 January 2026. */
export const CPF_RATES: { id: string; label: string; employer: number; employee: number }[] = [
  { id: '55', label: '55 and below', employer: 0.17, employee: 0.20 },
  { id: '60', label: 'Above 55 to 60', employer: 0.16, employee: 0.18 },
  { id: '65', label: 'Above 60 to 65', employer: 0.125, employee: 0.125 },
  { id: '70', label: 'Above 65 to 70', employer: 0.09, employee: 0.075 },
  { id: '99', label: 'Above 70', employer: 0.075, employee: 0.05 },
];
export const CPF = { owCeiling: 8000, annualCeiling: 102000 };
/** Resident tax bands, YA 2024 onwards: [upper limit of chargeable income, rate]. */
export const SG_BANDS: [number, number][] = [
  [20000, 0], [30000, 0.02], [40000, 0.035], [80000, 0.07], [120000, 0.115], [160000, 0.15], [200000, 0.18],
  [240000, 0.19], [280000, 0.195], [320000, 0.20], [500000, 0.22], [1000000, 0.23], [Infinity, 0.24],
];
/** Earned income relief by age band (age bands of the CPF table mapped to IRAS's 55 / 60). */
export const EARNED_INCOME_RELIEF: Record<string, number> = { '55': 1000, '60': 6000, '65': 8000, '70': 8000, '99': 8000 };
export const SG_SOURCES: Source[] = [
  { label: 'CPF Board: how much CPF contributions to pay (rates from 1 January 2026)', url: 'https://www.cpf.gov.sg/employer/employer-obligations/how-much-cpf-contributions-to-pay', checked: 'official' },
  { label: 'CPF Board: what is the Ordinary Wage ceiling', url: 'https://www.cpf.gov.sg/service/article/what-is-the-ordinary-wage-ow-ceiling', checked: 'official', note: '$8,000 a month from 1 January 2026' },
  { label: 'CPF annual salary ceiling $102,000 (Additional Wage ceiling = $102,000 − ordinary wages subject to CPF)', url: 'https://www.cpf.gov.sg/member/infohub/news/news-releases/cpf-related-changes-taking-place-in-2026-what-you-need-to-know', checked: 'secondary', note: 'Unchanged in 2026 per DBS and Vialto; the CPF page was not read in full' },
  { label: 'IRAS: individual income tax rates (resident, YA 2024 onwards)', url: 'https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/tax-residency-and-tax-rates/individual-income-tax-rates', checked: 'official' },
  { label: 'IRAS: earned income relief ($1,000 below 55, $6,000 at 55 to 59, $8,000 from 60)', url: 'https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/tax-reliefs-rebates-and-deductions/tax-reliefs/earned-income-relief', checked: 'official', note: 'Limited to the earned income if lower' },
];

export function cpfYear(monthly: number, bonus: number, age: string) {
  const r = CPF_RATES.find((x) => x.id === age) ?? CPF_RATES[0];
  const ow = Math.min(monthly, CPF.owCeiling) * 12;
  const awCeiling = Math.max(0, CPF.annualCeiling - ow);
  const aw = Math.min(bonus, awCeiling);
  // Each month: the total is rounded to the nearest dollar and the employee's share rounded down; the employer pays the rest.
  const owM = ow / 12, t = r.employer + r.employee;
  const employee = Math.floor(owM * r.employee) * 12 + Math.floor(aw * r.employee);
  const total = Math.round(owM * t) * 12 + Math.round(aw * t);
  return { rate: r, ow, aw, employee, employer: total - employee };
}
export const sgTax = (chargeable: number) => bandTax(Math.max(0, chargeable), SG_BANDS);

export const SINGAPORE_ENGINE: PayrollEngine = {
  code: 'SG', asOf: SG_AS_OF, sources: SG_SOURCES,
  covers: 'CPF (employee and employer) and resident income tax with CPF and earned income relief',
  terms: ['cpf calculator', 'singapore take home pay', 'singapore salary after cpf', 'singapore income tax calculator', 'cpf contribution calculator'],
  options: [
    { id: 'sg_salary', label: 'Monthly salary (ordinary wages)', kind: 'number', default: 6000, min: 0, unit: 'S$' },
    { id: 'sg_bonus', label: 'Bonus for the year (additional wages)', kind: 'number', default: 6000, min: 0, unit: 'S$' },
    { id: 'sg_cpf', label: 'CPF', kind: 'select', default: 'yes', choices: [{ value: 'yes', label: 'Citizen, or PR from the third year' }, { value: 'no', label: 'Foreigner (no CPF)' }] },
    { id: 'sg_age', label: 'Age', kind: 'select', default: '55', choices: CPF_RATES.map((r) => ({ value: r.id, label: r.label })) },
    { id: 'sg_reliefs', label: 'Other tax reliefs for the year', kind: 'number', default: 0, min: 0, unit: 'S$', help: 'Spouse, child, parent, SRS and other reliefs. The total of all reliefs is capped at $80,000.' },
  ],
  compute(o) {
    const monthly = Number(o.sg_salary) || 0, bonus = Number(o.sg_bonus) || 0;
    if (!(monthly > 0)) throw new Error('Enter a monthly salary above zero.');
    const gross = monthly * 12 + bonus;
    const hasCpf = o.sg_cpf !== 'no';
    const c = hasCpf ? cpfYear(monthly, bonus, String(o.sg_age ?? '55')) : undefined;
    const eir = EARNED_INCOME_RELIEF[String(o.sg_age ?? '55')] ?? 1000;
    const reliefs = Math.min(80000, (c?.employee ?? 0) + eir + (Number(o.sg_reliefs) || 0));
    const chargeable = Math.max(0, gross - reliefs);
    const tax = sgTax(chargeable);
    const monthlyCpf = c ? Math.floor(Math.min(monthly, CPF.owCeiling) * c.rate.employee) : 0;
    const lines: PayLine[] = [
      { label: 'Salary', yearly: monthly * 12, kind: 'gross' },
      ...(bonus ? [{ label: 'Bonus', yearly: bonus, kind: 'gross' as const, hint: 'Paid once; not in the monthly figure' }] : []),
      ...(c ? [
        { label: `CPF, employee (${c.rate.employee * 100}%)`, yearly: c.employee, kind: 'employee' as const, hint: `On ordinary wages up to $${CPF.owCeiling.toLocaleString('en-US')} a month and bonus up to the additional wage ceiling` },
        { label: `CPF, employer (${c.rate.employer * 100}%)`, yearly: c.employer, kind: 'employer' as const },
      ] : []),
      { label: 'Income tax (resident rates)', yearly: tax, kind: 'tax', hint: `Chargeable income $${Math.round(chargeable).toLocaleString('en-US')} after $${Math.round(reliefs).toLocaleString('en-US')} of reliefs` },
    ];
    return {
      gross, net: gross - (c?.employee ?? 0) - tax, lines,
      monthlyNet: monthly - monthlyCpf - tax / 12,
      notes: [
        'Singapore employers do not withhold income tax: IRAS bills it the next year (Year of Assessment). The monthly figure sets aside a twelfth of the year\'s tax.',
        'Assumes a tax resident. Rebates announced in a Budget (60% up to $200 for YA 2025) are not included.',
        'CPF rates are for monthly wages above $750; lower wages and first- and second-year PRs use graduated rates not modelled here.',
        'An estimate, not tax advice.',
      ],
    };
  },
};
