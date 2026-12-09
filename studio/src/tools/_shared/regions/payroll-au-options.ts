/** Options and search words of the AU take-home pay engine (payroll-au.ts), without its rates and maths, for the Salary and Payroll screen. */
import type { OptionSpec } from '~/core/types';

/** Search words for the AU engine. */
export const AU_TERMS = ['pay calculator australia', 'australian tax calculator', 'take home pay australia', 'salary after tax australia', 'payg withholding', 'super calculator', 'medicare levy'];
export const AU_OPTIONS: OptionSpec[] = [
    { id: 'au_salary', label: 'Salary per year', kind: 'number', default: 80000, min: 0, unit: 'A$' },
    { id: 'au_package', label: 'The salary includes super (total package)', kind: 'toggle', default: false },
    { id: 'au_ss', label: 'Salary sacrifice into super per year', kind: 'number', default: 0, min: 0, unit: 'A$', help: 'Taxed at 15% in the fund instead of your marginal rate; concessional contributions are capped at $30,000 a year including the employer\'s.' },
  ];
