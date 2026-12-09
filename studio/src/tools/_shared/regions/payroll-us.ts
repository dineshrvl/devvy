/** United States take-home pay, tax year 2026: federal income tax, Social Security and Medicare, and state income tax for the states checked. */
import { bandTax, type PayLine, type PayrollEngine } from './payroll';
import type { Source } from './index';

export const US_AS_OF = '2026-12-09';
/** IRS Rev. Proc. 2025-32 (tax year 2026, with One Big Beautiful Bill amendments): [upper limit of taxable income, rate]. */
export const US_FEDERAL = {
  single: { standard: 16100, bands: [[12400, 0.10], [50400, 0.12], [105700, 0.22], [201775, 0.24], [256225, 0.32], [640600, 0.35], [Infinity, 0.37]] as [number, number][] },
  joint: { standard: 32200, bands: [[24800, 0.10], [100800, 0.12], [211400, 0.22], [403550, 0.24], [512450, 0.32], [768700, 0.35], [Infinity, 0.37]] as [number, number][] },
};
export const FICA = { ssRate: 0.062, ssWageBase: 184500, medicare: 0.0145, additional: 0.009, additionalFrom: 200000 };
/** States with no tax on wages, and Illinois' flat tax. California and New York are pending: their 2026 schedules could not be checked. */
export const US_STATES: Record<string, { name: string; kind: 'none' | 'flat'; rate?: number; exemption?: number; note?: string }> = {
  AK: { name: 'Alaska', kind: 'none' }, FL: { name: 'Florida', kind: 'none' }, NV: { name: 'Nevada', kind: 'none' },
  NH: { name: 'New Hampshire', kind: 'none', note: 'No tax on wages (the interest and dividends tax ended in 2025)' },
  SD: { name: 'South Dakota', kind: 'none' }, TN: { name: 'Tennessee', kind: 'none' }, TX: { name: 'Texas', kind: 'none' },
  WA: { name: 'Washington', kind: 'none', note: 'No income tax on wages. WA Cares (0.58%) and Paid Family and Medical Leave premiums are deducted from pay but are not modelled' },
  WY: { name: 'Wyoming', kind: 'none' },
  IL: { name: 'Illinois', kind: 'flat', rate: 0.0495, exemption: 2925, note: 'Flat 4.95% after a $2,925 exemption allowance per person (IL-W-4 line 1)' },
};
export const US_SOURCES: Source[] = [
  { label: 'IRS: tax inflation adjustments for tax year 2026 (Rev. Proc. 2025-32)', url: 'https://www.irs.gov/newsroom/irs-releases-tax-inflation-adjustments-for-tax-year-2026-including-amendments-from-the-one-big-beautiful-bill', checked: 'official', note: 'Brackets and standard deduction for single and married filing jointly' },
  { label: 'SSA: 2026 Social Security changes fact sheet (taxable maximum $184,500; 6.2% each for employee and employer)', url: 'https://www.ssa.gov/cola/factsheets/2026.html', checked: 'secondary', note: 'Read through search results; ssa.gov refused automated access. Medicare 1.45% with no limit and 0.9% Additional Medicare Tax over $200,000 are set in law' },
  { label: 'Illinois Department of Revenue: IL-700-T withholding tables effective 1 January 2026', url: 'https://tax.illinois.gov/forms/withholding/currentyear/il-700-t-withholding-guide-tables.html', checked: 'official', note: '4.95%; exemption allowance $2,925' },
  { label: 'Tax Foundation: state individual income tax rates 2026 (states with no wage income tax)', url: 'https://taxfoundation.org/data/all/state/state-income-tax-rates-2026/', checked: 'secondary' },
];

export function usFederalTax(taxableWages: number, status: 'single' | 'joint') {
  const f = US_FEDERAL[status];
  const taxable = Math.max(0, taxableWages - f.standard);
  return { taxable, tax: bandTax(taxable, f.bands) };
}
export function fica(wages: number) {
  const ss = Math.min(wages, FICA.ssWageBase) * FICA.ssRate;
  const medicare = wages * FICA.medicare + Math.max(0, wages - FICA.additionalFrom) * FICA.additional;
  return { ss, medicare, employer: Math.min(wages, FICA.ssWageBase) * FICA.ssRate + wages * FICA.medicare };
}
export function stateTax(code: string, wages: number, status: 'single' | 'joint') {
  const s = US_STATES[code];
  if (!s || s.kind === 'none') return 0;
  return Math.max(0, wages - (s.exemption ?? 0) * (status === 'joint' ? 2 : 1)) * (s.rate ?? 0);
}

export const US_ENGINE: PayrollEngine = {
  code: 'US', asOf: US_AS_OF, sources: US_SOURCES,
  covers: 'Federal income tax for 2026 (standard deduction), Social Security, Medicare, 401(k) and state income tax for the states listed',
  terms: ['paycheck calculator', 'salary paycheck calculator', 'take home pay calculator', 'net pay calculator', 'federal income tax calculator 2026', 'fica calculator', 'texas paycheck calculator', 'florida paycheck calculator', 'illinois paycheck calculator'],
  options: [
    { id: 'us_salary', label: 'Salary per year', kind: 'number', default: 75000, min: 0, unit: '$' },
    { id: 'us_status', label: 'Filing status', kind: 'select', default: 'single', choices: [{ value: 'single', label: 'Single' }, { value: 'joint', label: 'Married filing jointly (one earner)' }] },
    { id: 'us_state', label: 'State', kind: 'select', default: 'TX', choices: Object.entries(US_STATES).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([value, s]) => ({ value, label: s.kind === 'none' ? `${s.name} (no income tax)` : s.name })), help: 'States with no tax on wages, and Illinois. California, New York and other states are not offered yet.' },
    { id: 'us_401k', label: '401(k) contribution', kind: 'number', default: 5, min: 0, max: 100, unit: '% of salary', help: 'Traditional (pre-tax). Lowers federal and most state income tax, but not Social Security or Medicare.' },
    { id: 'us_pretax', label: 'Other pre-tax deductions per year (health insurance, HSA)', kind: 'number', default: 0, min: 0, unit: '$', help: 'Section 125 deductions, which also lower Social Security and Medicare wages.' },
  ],
  compute(o) {
    const salary = Number(o.us_salary) || 0;
    if (!(salary > 0)) throw new Error('Enter a salary above zero.');
    const status = o.us_status === 'joint' ? 'joint' : 'single';
    const k401 = Math.min(salary, salary * ((Number(o.us_401k) || 0) / 100));
    const s125 = Math.min(salary - k401, Number(o.us_pretax) || 0);
    const ficaWages = salary - s125;
    const incomeWages = salary - s125 - k401;
    const fed = usFederalTax(incomeWages, status);
    const f = fica(ficaWages);
    const state = String(o.us_state ?? 'TX');
    const st = stateTax(state, incomeWages, status);
    const s = US_STATES[state];
    const lines: PayLine[] = [
      { label: 'Salary', yearly: salary, kind: 'gross' },
      ...(k401 ? [{ label: '401(k), pre-tax', yearly: k401, kind: 'employee' as const }] : []),
      ...(s125 ? [{ label: 'Other pre-tax deductions', yearly: s125, kind: 'employee' as const }] : []),
      { label: 'Federal income tax', yearly: fed.tax, kind: 'tax', hint: `Taxable income $${Math.round(fed.taxable).toLocaleString('en-US')} after the $${US_FEDERAL[status].standard.toLocaleString('en-US')} standard deduction` },
      { label: 'Social Security (6.2%)', yearly: f.ss, kind: 'tax', hint: `On wages up to $${FICA.ssWageBase.toLocaleString('en-US')}` },
      { label: 'Medicare (1.45%, +0.9% over $200,000)', yearly: f.medicare, kind: 'tax' },
      { label: `State income tax (${s?.name ?? state})`, yearly: st, kind: 'tax', hint: s?.note ?? (s?.kind === 'none' ? 'No state tax on wages' : undefined) },
      { label: 'Employer Social Security and Medicare', yearly: f.employer, kind: 'employer' },
    ];
    return {
      gross: salary, net: salary - k401 - s125 - fed.tax - f.ss - f.medicare - st, lines,
      notes: [
        'The year\'s tax on a regular salary with the standard deduction and no other income, credits or itemised deductions. Withholding from each paycheck follows your W-4 and IRS Publication 15-T and can differ; the difference is settled when you file.',
        'Not included: local and city income taxes, state disability and family leave premiums, the child tax credit and the new deductions for tips and overtime.',
        'Married filing jointly assumes one earner. An estimate, not tax advice.',
      ],
    };
  },
};
