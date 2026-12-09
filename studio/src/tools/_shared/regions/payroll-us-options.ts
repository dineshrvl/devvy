/** Options and search words of the US take-home pay engine (payroll-us.ts), without its maths, for the Salary and Payroll screen. */
import type { OptionSpec } from '~/core/types';

/** States with no tax on wages, and Illinois' flat tax. California and New York are pending: their 2026 schedules could not be checked. */
export const US_STATES: Record<string, { name: string; kind: 'none' | 'flat'; rate?: number; exemption?: number; note?: string }> = {
  AK: { name: 'Alaska', kind: 'none' }, FL: { name: 'Florida', kind: 'none' }, NV: { name: 'Nevada', kind: 'none' },
  NH: { name: 'New Hampshire', kind: 'none', note: 'No tax on wages (the interest and dividends tax ended in 2025)' },
  SD: { name: 'South Dakota', kind: 'none' }, TN: { name: 'Tennessee', kind: 'none' }, TX: { name: 'Texas', kind: 'none' },
  WA: { name: 'Washington', kind: 'none', note: 'No income tax on wages. WA Cares (0.58%) and Paid Family and Medical Leave premiums are deducted from pay but are not modelled' },
  WY: { name: 'Wyoming', kind: 'none' },
  IL: { name: 'Illinois', kind: 'flat', rate: 0.0495, exemption: 2925, note: 'Flat 4.95% after a $2,925 exemption allowance per person (IL-W-4 line 1)' },
};
/** Search words for the US engine. */
export const US_TERMS = ['paycheck calculator', 'salary paycheck calculator', 'take home pay calculator', 'net pay calculator', 'federal income tax calculator 2026', 'fica calculator', 'texas paycheck calculator', 'florida paycheck calculator', 'illinois paycheck calculator'];
export const US_OPTIONS: OptionSpec[] = [
    { id: 'us_salary', label: 'Salary per year', kind: 'number', default: 75000, min: 0, unit: '$' },
    { id: 'us_status', label: 'Filing status', kind: 'select', default: 'single', choices: [{ value: 'single', label: 'Single' }, { value: 'joint', label: 'Married filing jointly (one earner)' }] },
    { id: 'us_state', label: 'State', kind: 'select', default: 'TX', choices: Object.entries(US_STATES).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([value, s]) => ({ value, label: s.kind === 'none' ? `${s.name} (no income tax)` : s.name })), help: 'States with no tax on wages, and Illinois. California, New York and other states are not offered yet.' },
    { id: 'us_401k', label: '401(k) contribution', kind: 'number', default: 5, min: 0, max: 100, unit: '% of salary', help: 'Traditional (pre-tax). Lowers federal and most state income tax, but not Social Security or Medicare.' },
    { id: 'us_pretax', label: 'Other pre-tax deductions per year (health insurance, HSA)', kind: 'number', default: 0, min: 0, unit: '$', help: 'Section 125 deductions, which also lower Social Security and Medicare wages.' },
  ];
