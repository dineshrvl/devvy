/** Options and search words of the India take-home pay engine (payroll-in.ts), without its maths, for the Salary and Payroll screen. */
import type { OptionSpec } from '~/core/types';
import { HRA_METROS, INDIA_TAX, PF, PROFESSIONAL_TAX } from './india';

export const PT_CHOICES = [{ value: 'none', label: 'None (Delhi, Haryana, Uttar Pradesh, Rajasthan and others)' }, ...Object.entries(PROFESSIONAL_TAX).map(([k, v]) => ({ value: k, label: v.name }))];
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
/** Search words for the IN engine. */
export const IN_TERMS = ['ctc', 'ctc to in hand', 'ctc calculator', 'in hand salary calculator', 'salary breakup calculator', 'pf calculator', 'esi calculator', 'professional tax', 'new vs old tax regime', 'take home salary india'];
