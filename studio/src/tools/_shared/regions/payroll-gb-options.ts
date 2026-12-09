/** Options and search words of the GB take-home pay engine (payroll-gb.ts), without its rates and maths, for the Salary and Payroll screen. */
import type { OptionSpec } from '~/core/types';

/** Search words for the GB engine. */
export const GB_TERMS = ['uk salary calculator', 'take home pay calculator uk', 'uk tax calculator', 'national insurance calculator', 'student loan repayment calculator', 'paye calculator', 'net salary uk'];
export const GB_OPTIONS: OptionSpec[] = [
    { id: 'gb_salary', label: 'Salary per year', kind: 'number', default: 40000, min: 0, unit: '£' },
    { id: 'gb_where', label: 'Income tax', kind: 'select', default: 'ruk', choices: [{ value: 'ruk', label: 'England, Wales or Northern Ireland' }, { value: 'scotland', label: 'Scotland (Scottish rates)' }] },
    { id: 'gb_loan', label: 'Student loan', kind: 'select', default: 'none', choices: [{ value: 'none', label: 'None' }, { value: '1', label: 'Plan 1' }, { value: '2', label: 'Plan 2' }, { value: '4', label: 'Plan 4 (Scotland)' }, { value: '5', label: 'Plan 5' }] },
    { id: 'gb_pg', label: 'Postgraduate loan', kind: 'toggle', default: false },
    { id: 'gb_pension', label: 'Your pension contribution', kind: 'number', default: 5, min: 0, max: 100, unit: '% of salary' },
    { id: 'gb_pmethod', label: 'Pension is paid by', kind: 'select', default: 'ras', choices: [{ value: 'ras', label: 'Relief at source (from take-home pay, +20% from HMRC)' }, { value: 'net', label: 'Net pay arrangement (before tax)' }, { value: 'sacrifice', label: 'Salary sacrifice (before tax and NI)' }] },
    { id: 'gb_employer', label: 'Employer pension contribution', kind: 'number', default: 3, min: 0, max: 100, unit: '% of salary' },
  ];
