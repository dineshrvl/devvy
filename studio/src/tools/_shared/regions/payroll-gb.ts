/** United Kingdom take-home pay, tax year 2026 to 2027: PAYE income tax (rUK or Scotland), Class 1 NI, student loans, pension. */
import { bandTax, type PayLine, type PayrollEngine } from './payroll';
import type { Source } from './index';

export const GB_AS_OF = '2026-12-09';
export const UK = {
  personalAllowance: 12570, taperFrom: 100000,
  /** Bands of taxable income (above the Personal Allowance). */
  rUK: [[37700, 0.2], [125140, 0.4], [Infinity, 0.45]] as [number, number][],
  scotland: [[3967, 0.19], [16956, 0.2], [31092, 0.21], [62430, 0.42], [125140, 0.45], [Infinity, 0.48]] as [number, number][],
  ni: { pt: 12570, uel: 50270, st: 5000, main: 0.08, upper: 0.02, employer: 0.15 },
  loans: { '1': 26900, '2': 29385, '4': 33795, '5': 25000 } as Record<string, number>,
  loanRate: 0.09, postgrad: 21000, postgradRate: 0.06,
};
export const GB_SOURCES: Source[] = [
  { label: 'HMRC: Rates and thresholds for employers 2026 to 2027', url: 'https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027', checked: 'official', note: 'PAYE bands for England, Wales, Northern Ireland and Scotland; Class 1 NI thresholds and rates; student and postgraduate loan thresholds' },
  { label: 'GOV.UK: Income Tax rates and Personal Allowances (allowance reduced by £1 for every £2 over £100,000)', url: 'https://www.gov.uk/income-tax-rates/income-over-100000', checked: 'official' },
];

/** Personal Allowance after the taper above £100,000 (gone at £125,140). */
export const personalAllowance = (adjustedNet: number) => Math.max(0, UK.personalAllowance - Math.max(0, Math.floor((adjustedNet - UK.taperFrom) / 2)));
export function ukIncomeTax(income: number, scotland = false) {
  const pa = personalAllowance(income);
  const taxable = Math.max(0, income - pa);
  // The higher-rate threshold stays at £50,270 of income when the allowance tapers, so the bands are not shifted.
  return { pa, taxable, tax: bandTax(taxable, scotland ? UK.scotland : UK.rUK) };
}
export function ukEmployeeNi(pay: number) {
  const { pt, uel, main, upper } = UK.ni;
  return Math.max(0, Math.min(pay, uel) - pt) * main + Math.max(0, pay - uel) * upper;
}
export const ukEmployerNi = (pay: number) => Math.max(0, pay - UK.ni.st) * UK.ni.employer;

export const UK_ENGINE: PayrollEngine = {
  code: 'GB', asOf: GB_AS_OF, sources: GB_SOURCES,
  covers: 'PAYE income tax (rest of the UK or Scotland), employee and employer National Insurance, student loans and pension',
  terms: ['uk salary calculator', 'take home pay calculator uk', 'uk tax calculator', 'national insurance calculator', 'student loan repayment calculator', 'paye calculator', 'net salary uk'],
  options: [
    { id: 'gb_salary', label: 'Salary per year', kind: 'number', default: 40000, min: 0, unit: '£' },
    { id: 'gb_where', label: 'Income tax', kind: 'select', default: 'ruk', choices: [{ value: 'ruk', label: 'England, Wales or Northern Ireland' }, { value: 'scotland', label: 'Scotland (Scottish rates)' }] },
    { id: 'gb_loan', label: 'Student loan', kind: 'select', default: 'none', choices: [{ value: 'none', label: 'None' }, { value: '1', label: 'Plan 1' }, { value: '2', label: 'Plan 2' }, { value: '4', label: 'Plan 4 (Scotland)' }, { value: '5', label: 'Plan 5' }] },
    { id: 'gb_pg', label: 'Postgraduate loan', kind: 'toggle', default: false },
    { id: 'gb_pension', label: 'Your pension contribution', kind: 'number', default: 5, min: 0, max: 100, unit: '% of salary' },
    { id: 'gb_pmethod', label: 'Pension is paid by', kind: 'select', default: 'ras', choices: [{ value: 'ras', label: 'Relief at source (from take-home pay, +20% from HMRC)' }, { value: 'net', label: 'Net pay arrangement (before tax)' }, { value: 'sacrifice', label: 'Salary sacrifice (before tax and NI)' }] },
    { id: 'gb_employer', label: 'Employer pension contribution', kind: 'number', default: 3, min: 0, max: 100, unit: '% of salary' },
  ],
  compute(o) {
    const salary = Number(o.gb_salary) || 0;
    if (!(salary > 0)) throw new Error('Enter a salary above zero.');
    const pct = (Number(o.gb_pension) || 0) / 100;
    const method = o.gb_pmethod === 'sacrifice' || o.gb_pmethod === 'net' ? o.gb_pmethod : 'ras';
    const contribution = salary * pct;
    const niPay = method === 'sacrifice' ? salary - contribution : salary;
    // Relief at source: the member pays 80%, the scheme claims 20% basic-rate relief; the gross contribution extends the basic-rate band (not modelled) and reduces adjusted net income for the taper.
    const taxPay = method === 'ras' ? salary : salary - contribution;
    const scot = o.gb_where === 'scotland';
    const t = ukIncomeTax(method === 'ras' ? taxPay - contribution : taxPay, scot);
    const tax = method === 'ras' ? bandTax(Math.max(0, taxPay - t.pa), scot ? UK.scotland : UK.rUK) : t.tax;
    const ni = ukEmployeeNi(niPay);
    const loanPlan = String(o.gb_loan ?? 'none');
    const loan = UK.loans[loanPlan] ? Math.max(0, niPay - UK.loans[loanPlan]) * UK.loanRate : 0;
    const pg = o.gb_pg ? Math.max(0, niPay - UK.postgrad) * UK.postgradRate : 0;
    const paid = method === 'ras' ? contribution * 0.8 : contribution;
    const lines: PayLine[] = [
      { label: 'Salary', yearly: salary, kind: 'gross' },
      ...(contribution ? [{ label: `Pension, you (${pct * 100}%${method === 'ras' ? ', 80% paid by you' : ''})`, yearly: paid, kind: 'employee' as const, hint: method === 'ras' ? `HMRC adds £${Math.round(contribution * 0.2).toLocaleString('en-GB')} basic-rate relief` : method === 'sacrifice' ? 'Before tax and NI' : 'Before tax' }] : []),
      { label: `Income tax (${scot ? 'Scottish rates' : 'rest of the UK'})`, yearly: tax, kind: 'tax', hint: `Personal Allowance £${t.pa.toLocaleString('en-GB')}` },
      { label: 'National Insurance (8% and 2%)', yearly: ni, kind: 'tax' },
      ...(loan ? [{ label: `Student loan Plan ${loanPlan} (9% over £${UK.loans[loanPlan].toLocaleString('en-GB')})`, yearly: loan, kind: 'employee' as const }] : []),
      ...(pg ? [{ label: 'Postgraduate loan (6% over £21,000)', yearly: pg, kind: 'employee' as const }] : []),
      { label: 'Employer National Insurance (15% over £5,000)', yearly: ukEmployerNi(niPay), kind: 'employer' },
      ...(Number(o.gb_employer) ? [{ label: `Employer pension (${Number(o.gb_employer)}%)`, yearly: salary * (Number(o.gb_employer) / 100), kind: 'employer' as const }] : []),
    ];
    return {
      gross: salary, net: salary - paid - tax - ni - loan - pg, lines,
      notes: [
        'Tax code 1257L on a regular salary with no benefits in kind or other income. Student loans are worked out yearly here; payroll works per pay period, so a month with a bonus can differ.',
        'Relief at source: higher and additional rate taxpayers can claim more relief through Self Assessment; that is not included.',
        'Employers may cut NI with the Employment Allowance, and pensions under auto-enrolment are often worked out on qualifying earnings (£6,240 to £50,270), not the whole salary.',
        'An estimate, not tax advice.',
      ],
    };
  },
};
