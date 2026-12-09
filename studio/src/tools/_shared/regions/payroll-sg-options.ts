/** Options and search words of the SG take-home pay engine (payroll-sg.ts), without its maths, for the Salary and Payroll screen. */
import type { OptionSpec } from '~/core/types';

/** CPF rates for Singapore Citizens and third-year-on Permanent Residents, monthly wages above $750, from 1 January 2026. */
export const CPF_RATES: { id: string; label: string; employer: number; employee: number }[] = [
  { id: '55', label: '55 and below', employer: 0.17, employee: 0.20 },
  { id: '60', label: 'Above 55 to 60', employer: 0.16, employee: 0.18 },
  { id: '65', label: 'Above 60 to 65', employer: 0.125, employee: 0.125 },
  { id: '70', label: 'Above 65 to 70', employer: 0.09, employee: 0.075 },
  { id: '99', label: 'Above 70', employer: 0.075, employee: 0.05 },
];
/** Search words for the SG engine. */
export const SG_TERMS = ['cpf calculator', 'singapore take home pay', 'singapore salary after cpf', 'singapore income tax calculator', 'cpf contribution calculator'];
export const SG_OPTIONS: OptionSpec[] = [
    { id: 'sg_salary', label: 'Monthly salary (ordinary wages)', kind: 'number', default: 6000, min: 0, unit: 'S$' },
    { id: 'sg_bonus', label: 'Bonus for the year (additional wages)', kind: 'number', default: 6000, min: 0, unit: 'S$' },
    { id: 'sg_cpf', label: 'CPF', kind: 'select', default: 'yes', choices: [{ value: 'yes', label: 'Citizen, or PR from the third year' }, { value: 'no', label: 'Foreigner (no CPF)' }] },
    { id: 'sg_age', label: 'Age', kind: 'select', default: '55', choices: CPF_RATES.map((r) => ({ value: r.id, label: r.label })) },
    { id: 'sg_reliefs', label: 'Other tax reliefs for the year', kind: 'number', default: 0, min: 0, unit: 'S$', help: 'Spouse, child, parent, SRS and other reliefs. The total of all reliefs is capped at $80,000.' },
  ];
