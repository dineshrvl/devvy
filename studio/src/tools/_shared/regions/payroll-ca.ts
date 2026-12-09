/** Canada take-home pay, 2026: federal tax, CPP and CPP2, EI, and provincial tax for the provinces checked (British Columbia). */
import { bandTax, type PayLine, type PayrollEngine } from './payroll';
import type { Source } from './index';

export const CA_AS_OF = '2026-12-09';
export const CA_FEDERAL = {
  bands: [[58523, 0.14], [117045, 0.205], [181440, 0.26], [258482, 0.29], [Infinity, 0.33]] as [number, number][],
  /** Credits are worked out at the lowest rate. */
  creditRate: 0.14,
  bpaMax: 16452, bpaMin: 14829, bpaFrom: 181440, bpaTo: 258482,
  employmentAmount: 1501,
};
export const CPP = { ympe: 74600, yampe: 85000, exemption: 3500, rate: 0.0595, baseRate: 0.0495, cpp2: 0.04 };
export const EI = { rate: 0.0163, max: 68900, employerFactor: 1.4 };
export const CA_PROVINCES: Record<string, { name: string; bands: [number, number][]; bpa: number }> = {
  BC: { name: 'British Columbia', bpa: 13216, bands: [[50363, 0.056], [100728, 0.077], [115648, 0.105], [140430, 0.1229], [190405, 0.147], [265545, 0.168], [Infinity, 0.205]] },
};
export const CA_SOURCES: Source[] = [
  { label: 'Canada Revenue Agency: tax rates and income brackets for the current year (2026 federal and provincial)', url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/tax-rates-brackets/current-year.html', checked: 'official' },
  { label: 'CRA T4127 Payroll Deductions Formulas (2026 values: YMPE $74,600, YAMPE $85,000, EI 1.63% to $68,900)', url: 'https://www.canada.ca/en/revenue-agency/services/forms-publications/payroll/t4127-payroll-deductions-formulas/t4127-jan/t4127-jan-payroll-deductions-formulas-computer-programs.html', checked: 'official', note: 'Read from the comparison table of the 2027 edition' },
  { label: 'Federal basic personal amount $16,452 (reduced to $14,829 between $181,440 and $258,482) and Canada employment amount $1,501', url: 'https://www.canada.ca/en/revenue-agency/services/forms-publications/td1-personal-tax-credits-returns.html', checked: 'secondary', note: 'From Government of Canada publication F2-299, payroll memos and news; the TD1 form itself was not read' },
  { label: 'Government of British Columbia: basic personal income tax credits ($13,216 for 2026)', url: 'https://www2.gov.bc.ca/gov/content/taxes/income-taxes/personal/credits/basic', checked: 'official' },
];

export function federalBpa(net: number) {
  const { bpaMax, bpaMin, bpaFrom, bpaTo } = CA_FEDERAL;
  if (net <= bpaFrom) return bpaMax;
  if (net >= bpaTo) return bpaMin;
  return bpaMax - (bpaMax - bpaMin) * ((net - bpaFrom) / (bpaTo - bpaFrom));
}
export function cppEi(pay: number) {
  const pensionable = Math.max(0, Math.min(pay, CPP.ympe) - CPP.exemption);
  const cpp = pensionable * CPP.rate;
  const cpp2 = Math.max(0, Math.min(pay, CPP.yampe) - CPP.ympe) * CPP.cpp2;
  const ei = Math.min(pay, EI.max) * EI.rate;
  return { cpp, cpp2, ei, base: pensionable * CPP.baseRate, enhanced: cpp - pensionable * CPP.baseRate + cpp2 };
}
/** Income tax on `pay` (after RRSP), with the CPP and EI credits of the full salary. */
export function caTax(pay: number, province: string, c = cppEi(pay)) {
  // The enhanced CPP contributions are deducted from income; the base part and EI are credits.
  const taxable = Math.max(0, pay - c.enhanced);
  const fedCredits = (federalBpa(taxable) + c.base + c.ei + Math.min(CA_FEDERAL.employmentAmount, pay)) * CA_FEDERAL.creditRate;
  const federal = Math.max(0, bandTax(taxable, CA_FEDERAL.bands) - fedCredits);
  const p = CA_PROVINCES[province];
  const low = p?.bands[0][1] ?? 0;
  const provincial = p ? Math.max(0, bandTax(taxable, p.bands) - (p.bpa + c.base + c.ei) * low) : 0;
  return { ...c, taxable, federal, provincial };
}

export const CANADA_ENGINE: PayrollEngine = {
  code: 'CA', asOf: CA_AS_OF, sources: CA_SOURCES,
  covers: 'Federal income tax, CPP and CPP2, EI, and British Columbia provincial tax, for 2026',
  terms: ['canada salary calculator', 'canada take home pay', 'cpp calculator', 'ei premium calculator', 'bc income tax calculator', 'paycheque calculator'],
  options: [
    { id: 'ca_salary', label: 'Salary per year', kind: 'number', default: 70000, min: 0, unit: 'C$' },
    { id: 'ca_prov', label: 'Province', kind: 'select', default: 'BC', choices: Object.entries(CA_PROVINCES).map(([value, p]) => ({ value, label: p.name })), help: 'Only British Columbia so far: other provinces\' 2026 credits and surtaxes are still being checked.' },
    { id: 'ca_rrsp', label: 'RRSP contributions through payroll per year', kind: 'number', default: 0, min: 0, unit: 'C$', help: 'Lowers income tax; CPP and EI are still worked out on the full salary.' },
  ],
  compute(o) {
    const salary = Number(o.ca_salary) || 0;
    if (!(salary > 0)) throw new Error('Enter a salary above zero.');
    const prov = CA_PROVINCES[o.ca_prov] ? String(o.ca_prov) : 'BC';
    const rrsp = Math.min(salary, Number(o.ca_rrsp) || 0);
    const c = cppEi(salary);
    // CPP and EI are on the full salary, not the RRSP-reduced amount.
    const t = caTax(salary - rrsp, prov, c);
    const lines: PayLine[] = [
      { label: 'Salary', yearly: salary, kind: 'gross' },
      ...(rrsp ? [{ label: 'RRSP', yearly: rrsp, kind: 'employee' as const }] : []),
      { label: 'Federal income tax', yearly: t.federal, kind: 'tax', hint: 'After the basic personal amount, Canada employment amount and CPP and EI credits' },
      { label: `Provincial income tax (${CA_PROVINCES[prov].name})`, yearly: t.provincial, kind: 'tax' },
      { label: 'CPP (5.95%)', yearly: c.cpp, kind: 'employee', hint: `On earnings from $3,500 to $${CPP.ympe.toLocaleString('en-CA')}` },
      ...(c.cpp2 ? [{ label: 'CPP2 (4%)', yearly: c.cpp2, kind: 'employee' as const, hint: `On earnings from $${CPP.ympe.toLocaleString('en-CA')} to $${CPP.yampe.toLocaleString('en-CA')}` }] : []),
      { label: 'EI (1.63%)', yearly: c.ei, kind: 'employee', hint: `On earnings up to $${EI.max.toLocaleString('en-CA')}` },
      { label: 'Employer CPP, CPP2 and EI (1.4 × EI)', yearly: c.cpp + c.cpp2 + c.ei * EI.employerFactor, kind: 'employer' },
    ];
    return {
      gross: salary, net: salary - rrsp - t.federal - t.provincial - c.cpp - c.cpp2 - c.ei, lines,
      notes: [
        'The year\'s tax on a regular salary with the basic credits only. Payroll deductions follow the CRA formulas per pay period and your TD1 forms, so a paycheque can differ slightly.',
        'Not included: Quebec (QPP, QPIP and Quebec tax), other provinces and territories, the BC tax reduction for low incomes, and other credits.',
        'An estimate, not tax advice.',
      ],
    };
  },
};
