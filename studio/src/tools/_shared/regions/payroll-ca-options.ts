/** Options and search words of the CA take-home pay engine (payroll-ca.ts), without its rates and maths, for the Salary and Payroll screen. */
import type { OptionSpec } from '~/core/types';

export const CA_PROVINCES: Record<string, { name: string; bands: [number, number][]; bpa: number }> = {
  BC: { name: 'British Columbia', bpa: 13216, bands: [[50363, 0.056], [100728, 0.077], [115648, 0.105], [140430, 0.1229], [190405, 0.147], [265545, 0.168], [Infinity, 0.205]] },
};
/** Search words for the CA engine. */
export const CA_TERMS = ['canada salary calculator', 'canada take home pay', 'cpp calculator', 'ei premium calculator', 'bc income tax calculator', 'paycheque calculator'];
export const CA_OPTIONS: OptionSpec[] = [
    { id: 'ca_salary', label: 'Salary per year', kind: 'number', default: 70000, min: 0, unit: 'C$' },
    { id: 'ca_prov', label: 'Province', kind: 'select', default: 'BC', choices: Object.entries(CA_PROVINCES).map(([value, p]) => ({ value, label: p.name })), help: 'Only British Columbia so far: other provinces\' 2026 credits and surtaxes are still being checked.' },
    { id: 'ca_rrsp', label: 'RRSP contributions through payroll per year', kind: 'number', default: 0, min: 0, unit: 'C$', help: 'Lowers income tax; CPP and EI are still worked out on the full salary.' },
  ];
