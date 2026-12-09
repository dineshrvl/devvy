/**
 * The take-home pay regions as the Salary and Payroll screen lists them: each engine's options and search
 * words, without its rates and maths (those load with the run function, from _payrollEngines.ts).
 * Same order as ENGINES there (payroll-countries.test.ts checks it).
 */
import type { OptionSpec } from '~/core/types';
import { IN_TERMS, INDIA_PAY_OPTIONS } from '~/tools/_shared/regions/payroll-in-options';
import { US_OPTIONS, US_TERMS } from '~/tools/_shared/regions/payroll-us-options';
import { GB_OPTIONS, GB_TERMS } from '~/tools/_shared/regions/payroll-gb-options';
import { CA_OPTIONS, CA_TERMS } from '~/tools/_shared/regions/payroll-ca-options';
import { AU_OPTIONS, AU_TERMS } from '~/tools/_shared/regions/payroll-au-options';
import { AE_OPTIONS, AE_TERMS } from '~/tools/_shared/regions/payroll-ae-options';
import { SG_OPTIONS, SG_TERMS } from '~/tools/_shared/regions/payroll-sg-options';

export const PAY_REGION_OPTIONS: { code: string; options: OptionSpec[]; terms: string[] }[] = [
  { code: 'IN', options: INDIA_PAY_OPTIONS, terms: IN_TERMS },
  { code: 'US', options: US_OPTIONS, terms: US_TERMS },
  { code: 'GB', options: GB_OPTIONS, terms: GB_TERMS },
  { code: 'CA', options: CA_OPTIONS, terms: CA_TERMS },
  { code: 'AU', options: AU_OPTIONS, terms: AU_TERMS },
  { code: 'AE', options: AE_OPTIONS, terms: AE_TERMS },
  { code: 'SG', options: SG_OPTIONS, terms: SG_TERMS },
];
export const PAY_REGIONS = PAY_REGION_OPTIONS.map((e) => e.code);
