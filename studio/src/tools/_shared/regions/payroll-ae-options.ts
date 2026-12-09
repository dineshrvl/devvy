/** Options and search words of the AE take-home pay engine (payroll-ae.ts), without its rates and maths, for the Salary and Payroll screen. */
import type { OptionSpec } from '~/core/types';

/** Search words for the AE engine. */
export const AE_TERMS = ['uae salary calculator', 'dubai salary after tax', 'gpssa contribution calculator', 'uae pension contribution', 'abu dhabi take home pay'];
export const AE_OPTIONS: OptionSpec[] = [
    { id: 'ae_basic', label: 'Basic salary per month', kind: 'number', default: 15000, min: 0, unit: 'AED' },
    { id: 'ae_allow', label: 'Allowances per month (housing, transport, other)', kind: 'number', default: 10000, min: 0, unit: 'AED' },
    { id: 'ae_national', label: 'UAE national (GPSSA pension applies)', kind: 'toggle', default: false },
    { id: 'ae_scheme', label: 'Pension law', kind: 'select', default: 'new', choices: [{ value: 'new', label: 'Joined from 31 October 2023 (11% employee)' }, { value: 'old', label: 'Insured before then (5% employee)' }], showIf: (o) => !!o.ae_national },
    { id: 'ae_contrib', label: 'Contribution salary per month (if different)', kind: 'number', min: 0, unit: 'AED', showIf: (o) => !!o.ae_national, help: 'The salary GPSSA contributions are worked out on, as registered with GPSSA (set each January in the private sector). Left empty, basic plus allowances is used.' },
    { id: 'ae_years', label: 'Years of service so far', kind: 'number', default: 2, min: 0, help: 'For the end-of-service gratuity accrual: 21 days of basic pay a year for the first five years, 30 days after.' },
  ];
