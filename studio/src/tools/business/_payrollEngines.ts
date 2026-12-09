/** The take-home pay engines on offer, in the order of the Region list. Add a country here once its rates are verified. */
import type { PayrollEngine } from '~/tools/_shared/regions/payroll';
import { INDIA_ENGINE } from '~/tools/_shared/regions/payroll-in';
import { UAE_ENGINE } from '~/tools/_shared/regions/payroll-ae';
import { SINGAPORE_ENGINE } from '~/tools/_shared/regions/payroll-sg';
import { UK_ENGINE } from '~/tools/_shared/regions/payroll-gb';
import { AUSTRALIA_ENGINE } from '~/tools/_shared/regions/payroll-au';
import { US_ENGINE } from '~/tools/_shared/regions/payroll-us';
import { CANADA_ENGINE } from '~/tools/_shared/regions/payroll-ca';

export const ENGINES: PayrollEngine[] = [INDIA_ENGINE, US_ENGINE, UK_ENGINE, CANADA_ENGINE, AUSTRALIA_ENGINE, UAE_ENGINE, SINGAPORE_ENGINE];
export const ENGINE_BY_CODE: Record<string, PayrollEngine> = Object.fromEntries(ENGINES.map((e) => [e.code, e]));
export const PAY_REGIONS = ENGINES.map((e) => e.code);
