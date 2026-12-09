/** India payroll: CTC breakup to in-hand pay, gratuity, HRA exemption and full and final settlement. Rates in india.ts. */
import type { OptionSpec } from '~/core/types';
import {
  ESI, ESI_SOURCES, GRATUITY, HRA, HRA_METROS, INCOME_TAX_SOURCES, INDIA_AS_OF, INDIA_TAX, indiaTax, LEAVE_ENCASHMENT_CAP, PF, PF_SOURCES,
  PROFESSIONAL_TAX, professionalTaxYear,
} from './india';
import type { PayLine, PayrollEngine } from './payroll';

/** HRA exemption for a year (old regime): the least of HRA received, rent minus 10% of salary, and 50% (eight cities) or 40% of salary. Salary = basic + DA. */
export function hraExemption(o: { basic: number; da?: number; hra: number; rent: number; metro: boolean }) {
  const salary = o.basic + (o.da ?? 0);
  const limits = { received: o.hra, rentLessTenth: Math.max(0, o.rent - HRA.rentOver * salary), share: (o.metro ? HRA.metroShare : HRA.otherShare) * salary };
  const exempt = Math.max(0, Math.min(limits.received, limits.rentLessTenth, limits.share));
  return { exempt, taxable: Math.max(0, o.hra - exempt), limits, salary };
}

export interface CtcInput {
  ctc: number; basicPct: number; hraPct: number;
  /** Employer PF is part of the CTC (most private employers). */
  pfInCtc: boolean;
  /** 'ceiling': PF on basic up to the wage ceiling; 'full': on the whole basic; 'none': not a PF member. */
  pfOn: 'ceiling' | 'full' | 'none';
  pfCeiling: number;
  gratuityInCtc: boolean;
  bonus: number;
  ptState: string; woman: boolean;
  regime: 'new' | 'old';
  rent: number; metro: boolean;
  /** Old regime: 80C investments other than employee PF (ELSS, PPF, life insurance and so on). */
  sec80c: number;
  /** Old regime: other deductions (80D, home-loan interest, 80CCD(1B)). */
  otherDeductions: number;
}

/** Splits a yearly CTC into monthly components, statutory deductions, income tax and in-hand pay. */
export function ctcBreakup(i: CtcInput) {
  const m = (y: number) => y / 12;
  const basic = (i.ctc * i.basicPct) / 100 / 12;
  const pfWage = i.pfOn === 'none' ? 0 : i.pfOn === 'ceiling' ? Math.min(basic, i.pfCeiling) : basic;
  const employerPf = pfWage * PF.employerRate;
  const eps = Math.min(pfWage, PF.epsCeiling) * PF.epsRate;
  const gratuity = i.gratuityInCtc ? (basic * GRATUITY.days) / GRATUITY.monthDays / 12 : 0;
  // What is left of the monthly CTC for gross pay and the employer's ESI (3.25% of gross, if gross is within the ESI ceiling).
  const pool = m(i.ctc) - (i.pfInCtc ? employerPf : 0) - gratuity - m(i.bonus);
  let gross = pool, employerEsi = 0;
  if (pool / (1 + ESI.employerRate) <= ESI.ceiling) { gross = pool / (1 + ESI.employerRate); employerEsi = gross * ESI.employerRate; }
  const esiCovered = employerEsi > 0;
  const hra = (basic * i.hraPct) / 100;
  const special = gross - basic - hra;
  if (special < -0.005) throw new Error(`Basic and HRA come to more than the gross pay left in this CTC (${Math.round(gross)} a month). Lower the basic or HRA percentage.`);
  const employeePf = pfWage * PF.employeeRate;
  const employeeEsi = esiCovered ? gross * ESI.employeeRate : 0;
  const ptYear = professionalTaxYear(i.ptState, gross, i.woman);
  const grossYear = gross * 12 + i.bonus;
  // Income tax. Employer PF up to 7.5 lakh and gratuity are not part of taxable salary.
  const hraEx = i.regime === 'old' ? hraExemption({ basic: basic * 12, hra: hra * 12, rent: i.rent * 12, metro: i.metro }) : undefined;
  const c80 = Math.min(150000, employeePf * 12 + i.sec80c);
  const oldDeductions = (hraEx?.exempt ?? 0) + c80 + i.otherDeductions + ptYear;
  const tax = indiaTax(grossYear, i.regime, oldDeductions);
  const otherRegime = indiaTax(grossYear, i.regime === 'old' ? 'new' : 'old', i.regime === 'old' ? oldDeductions
    : (hraExemption({ basic: basic * 12, hra: hra * 12, rent: i.rent * 12, metro: i.metro }).exempt + c80 + i.otherDeductions + ptYear));
  const monthlyTax = tax.total / 12;
  const inHand = gross - employeePf - employeeEsi - ptYear / 12 - monthlyTax;
  return { basic, hra, special, gross, employerPf, eps, epf: employerPf - eps, gratuity, employerEsi, employeePf, employeeEsi, ptYear, tax, otherRegime, hraEx, c80, oldDeductions, monthlyTax, inHand, grossYear, esiCovered,
    netYear: inHand * 12 + i.bonus, pfWage };
}

const PT_CHOICES = [{ value: 'none', label: 'None (Delhi, Haryana, Uttar Pradesh, Rajasthan and others)' }, ...Object.entries(PROFESSIONAL_TAX).map(([k, v]) => ({ value: k, label: v.name }))];

export const INDIA_PAY_OPTIONS: OptionSpec[] = [
  { id: 'in_ctc', label: 'CTC (cost to company)', kind: 'number', default: 1200000, min: 0, unit: '₹/yr', help: 'Everything the employer spends on you in a year: salary, employer PF, gratuity and any bonus.' },
  { id: 'in_regime', label: 'Income tax regime', kind: 'select', default: 'new', choices: [{ value: 'new', label: `New regime (${INDIA_TAX.year})` }, { value: 'old', label: `Old regime (${INDIA_TAX.year})` }] },
  { id: 'in_basic', label: 'Basic pay', kind: 'number', default: 50, min: 1, max: 100, unit: '% of CTC', help: 'Under the Code on Wages, basic + DA should be at least half of total pay, so 50% is now the common choice.' },
  { id: 'in_hra', label: 'HRA', kind: 'number', default: 40, min: 0, max: 100, unit: '% of basic', help: 'Often 50% in the eight largest cities and 40% elsewhere.' },
  { id: 'in_pf', label: 'Provident fund', kind: 'select', default: 'ceiling', choices: [{ value: 'ceiling', label: '12% of basic up to the wage ceiling' }, { value: 'full', label: '12% of the whole basic' }, { value: 'none', label: 'Not a PF member' }] },
  { id: 'in_pfceiling', label: 'PF wage ceiling', kind: 'select', default: String(PF.ceiling), choices: [{ value: String(PF.ceiling), label: `₹${PF.ceiling.toLocaleString('en-IN')} a month (from 17 September 2026)` }, { value: String(PF.previousCeiling), label: `₹${PF.previousCeiling.toLocaleString('en-IN')} a month (before 17 September 2026)` }],
    showIf: (o) => (o.in_pf ?? 'ceiling') === 'ceiling' },
  { id: 'in_pfctc', label: 'Employer PF is part of the CTC', kind: 'toggle', default: true },
  { id: 'in_gratuity', label: 'Gratuity is part of the CTC', kind: 'toggle', default: true, help: '4.81% of basic (15/26 of a month a year), set aside by the employer and paid when you leave.' },
  { id: 'in_bonus', label: 'Bonus or variable pay in the CTC', kind: 'number', default: 0, min: 0, unit: '₹/yr', help: 'Paid separately (often once a year), so it is left out of the monthly in-hand figure.' },
  { id: 'in_pt', label: 'Professional tax state', kind: 'select', default: 'MH', choices: PT_CHOICES },
  { id: 'in_woman', label: 'Woman employee (Maharashtra professional tax)', kind: 'toggle', default: false, showIf: (o) => (o.in_pt ?? 'MH') === 'MH' },
  { id: 'in_rent', label: 'Rent paid', kind: 'number', default: 0, min: 0, unit: '₹/month', help: 'Old regime: used for the HRA exemption.', showIf: (o) => o.in_regime === 'old' },
  { id: 'in_metro', label: 'Living in one of the eight 50% cities', kind: 'toggle', default: true, help: `${HRA_METROS.join(', ')} (Income-tax Rules, 2026).`, showIf: (o) => o.in_regime === 'old' },
  { id: 'in_80c', label: '80C investments besides PF', kind: 'number', default: 0, min: 0, unit: '₹/yr', help: 'ELSS, PPF, life insurance, tuition fees. Capped with PF at 1.5 lakh.', showIf: (o) => o.in_regime === 'old' },
  { id: 'in_other', label: 'Other deductions', kind: 'number', default: 0, min: 0, unit: '₹/yr', help: '80D health insurance, home-loan interest, 80CCD(1B) NPS and similar.', showIf: (o) => o.in_regime === 'old' },
];

export const indiaInput = (o: Record<string, any>): CtcInput => ({
  ctc: Math.max(0, Number(o.in_ctc) || 0), basicPct: Number(o.in_basic ?? 50), hraPct: Number(o.in_hra ?? 40),
  pfInCtc: o.in_pfctc !== false, pfOn: (['ceiling', 'full', 'none'].includes(o.in_pf) ? o.in_pf : 'ceiling'), pfCeiling: Number(o.in_pfceiling ?? PF.ceiling) || PF.ceiling,
  gratuityInCtc: o.in_gratuity !== false, bonus: Math.max(0, Number(o.in_bonus) || 0), ptState: String(o.in_pt ?? 'MH'), woman: !!o.in_woman,
  regime: o.in_regime === 'old' ? 'old' : 'new', rent: Math.max(0, Number(o.in_rent) || 0), metro: o.in_metro !== false,
  sec80c: Math.max(0, Number(o.in_80c) || 0), otherDeductions: Math.max(0, Number(o.in_other) || 0),
});

export const INDIA_ENGINE: PayrollEngine = {
  code: 'IN', asOf: INDIA_AS_OF,
  covers: 'CTC breakup: basic, HRA, special allowance, employer and employee PF, ESI, professional tax and income tax (new or old regime)',
  sources: [...INCOME_TAX_SOURCES, ...PF_SOURCES, ...ESI_SOURCES],
  terms: ['ctc', 'ctc to in hand', 'ctc calculator', 'in hand salary calculator', 'salary breakup calculator', 'pf calculator', 'esi calculator', 'professional tax', 'new vs old tax regime', 'take home salary india'],
  options: INDIA_PAY_OPTIONS,
  compute(o) {
    const i = indiaInput(o);
    if (!(i.ctc > 0)) throw new Error('Enter a CTC above zero.');
    const b = ctcBreakup(i);
    const y = (n: number) => n * 12;
    const lines: PayLine[] = [
      { label: 'Basic', yearly: y(b.basic), kind: 'gross' },
      { label: 'House rent allowance (HRA)', yearly: y(b.hra), kind: 'gross' },
      { label: 'Special allowance', yearly: y(b.special), kind: 'gross', hint: 'What is left of gross pay after basic and HRA' },
      ...(i.bonus ? [{ label: 'Bonus or variable pay', yearly: i.bonus, kind: 'gross' as const, hint: 'Paid separately, not in the monthly figure' }] : []),
      { label: 'Employee PF (12%)', yearly: y(b.employeePf), kind: 'employee', hint: b.pfWage ? `On PF wages of ${Math.round(b.pfWage).toLocaleString('en-IN')} a month` : 'Not a PF member' },
      ...(b.esiCovered ? [{ label: 'Employee ESI (0.75%)', yearly: y(b.employeeEsi), kind: 'employee' as const, hint: `Gross pay is within the ESI ceiling of ${ESI.ceiling.toLocaleString('en-IN')} a month` }] : []),
      { label: `Professional tax${i.ptState !== 'none' ? ` (${PROFESSIONAL_TAX[i.ptState]?.name})` : ''}`, yearly: b.ptYear, kind: 'employee' },
      { label: `Income tax (${i.regime} regime, with cess)`, yearly: b.tax.total, kind: 'tax', hint: `Taxable income ${Math.round(b.tax.taxable).toLocaleString('en-IN')}` },
      { label: 'Employer PF: pension (EPS, 8.33% up to 15,000)', yearly: i.pfInCtc ? y(b.eps) : 0, kind: 'employer' },
      { label: 'Employer PF: provident fund (EPF)', yearly: i.pfInCtc ? y(b.epf) : 0, kind: 'employer' },
      ...(b.esiCovered ? [{ label: 'Employer ESI (3.25%)', yearly: y(b.employerEsi), kind: 'employer' as const }] : []),
      ...(i.gratuityInCtc ? [{ label: 'Gratuity provision (4.81% of basic)', yearly: y(b.gratuity), kind: 'employer' as const }] : []),
    ];
    const other = i.regime === 'old' ? 'new' : 'old';
    const diff = b.otherRegime.total - b.tax.total;
    return {
      gross: b.grossYear, net: b.netYear, monthlyNet: b.inHand, lines,
      extra: [
        { label: `Tax under the ${other} regime instead`, amount: b.otherRegime.total, hint: Math.abs(diff) < 1 ? 'Both regimes give the same tax' : diff > 0 ? `The ${i.regime} regime saves ${Math.round(diff).toLocaleString('en-IN')} a year` : `The ${other} regime saves ${Math.round(-diff).toLocaleString('en-IN')} a year` },
        ...(b.hraEx ? [{ label: 'HRA exemption (old regime)', amount: b.hraEx.exempt, hint: 'Least of HRA received, rent minus 10% of basic, and 50% or 40% of basic' }] : []),
      ],
      notes: [
        'Monthly tax is the year\'s tax spread evenly; employers deduct it this way (TDS on salary). A bonus is taxed in the month it is paid, so the in-hand figure leaves it out.',
        'Gross pay = CTC − employer PF − gratuity provision − bonus (− employer ESI when gross pay is within the ESI ceiling).',
        'ESI applies when monthly gross pay is up to 21,000; once covered, an employee stays covered until the end of the contribution period (April to September or October to March).',
        'Not included: perquisites, meal cards and flexible benefit plans, employer NPS, EDLI and PF admin charges, LTA, other income, and senior-citizen slabs. An estimate, not tax advice.',
      ],
    };
  },
};

// ---- Gratuity ------------------------------------------------------------------------------------------------
export interface GratuityInIn { wage: number; years: number; months: number; covered: boolean; fixedTerm: boolean; reason: 'leaving' | 'death' }
/** India: gratuity on leaving, under the Payment of Gratuity Act / Code on Social Security, or for an employer outside the Act. */
export function gratuityIndia(i: GratuityInIn) {
  const serviceYears = i.years + i.months / 12;
  const minYears = i.fixedTerm ? GRATUITY.fixedTermMinYears : GRATUITY.minYears;
  const eligible = i.reason === 'death' || serviceYears >= minYears;
  // Covered: completed years, plus one more for a part year of more than six months. Not covered: completed years only.
  const counted = i.covered ? i.years + (i.months > 6 ? 1 : 0) : i.years;
  const fixedTermExact = i.fixedTerm && i.covered;
  const years = fixedTermExact ? serviceYears : counted;
  const raw = i.covered ? (GRATUITY.days * i.wage * years) / GRATUITY.monthDays : (GRATUITY.days * i.wage * years) / GRATUITY.notCoveredMonthDays;
  const amount = eligible ? Math.min(raw, GRATUITY.cap) : 0;
  return { eligible, years, raw, amount, capped: eligible && raw > GRATUITY.cap, minYears, taxFree: Math.min(amount, GRATUITY.cap) };
}

/** UAE: end-of-service gratuity for a full-time foreign worker (Federal Decree-Law 33 of 2021, article 51). */
export function gratuityUae(basicMonthly: number, serviceYears: number) {
  const daily = basicMonthly / 30;
  if (serviceYears < 1) return { eligible: false, amount: 0, first: 0, after: 0, capped: false, daily };
  const first = Math.min(serviceYears, 5) * 21 * daily;
  const after = Math.max(0, serviceYears - 5) * 30 * daily;
  const cap = basicMonthly * 24;
  const raw = first + after;
  return { eligible: true, amount: Math.min(raw, cap), first, after, capped: raw > cap, daily };
}

// ---- Full and final settlement --------------------------------------------------------------------------
export interface FnfInput {
  monthlyGross: number; monthDays: number; daysWorked: number;
  leaveDays: number; leaveBasis: number; leaveDivisor: number;
  noticeShortDays: number; noticeBasis: number; noticeDivisor: number; noticePaidByEmployer: boolean;
  gratuity: number; bonus: number; reimbursements: number;
  recoveries: number; tds: number;
}
export function fullFinal(i: FnfInput) {
  const salary = (i.monthlyGross / i.monthDays) * i.daysWorked;
  const leave = (i.leaveBasis / i.leaveDivisor) * i.leaveDays;
  const notice = (i.noticeBasis / i.noticeDivisor) * i.noticeShortDays;
  const earnings = salary + leave + i.gratuity + i.bonus + i.reimbursements + (i.noticePaidByEmployer ? notice : 0);
  const deductions = i.recoveries + i.tds + (i.noticePaidByEmployer ? 0 : notice);
  return { salary, leave, notice, earnings, deductions, net: earnings - deductions, leaveTaxFree: Math.min(leave, LEAVE_ENCASHMENT_CAP) };
}

/** Pay for part of a month: monthly pay ÷ days in the basis × days paid. */
export function proRata(monthly: number, basisDays: number, paidDays: number) {
  if (!(basisDays > 0)) throw new Error('The days in the month must be greater than zero.');
  return { perDay: monthly / basisDays, pay: (monthly / basisDays) * paidDays, unpaid: monthly - (monthly / basisDays) * paidDays };
}
