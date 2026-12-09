/**
 * Take-home pay engines, one per country. Each engine owns its options (ids prefixed with its country code,
 * so they never clash), its rates file and its sources; the Salary and Payroll screen shows the options of
 * the chosen region and lays out what `compute` returns. Add a country by writing an engine and listing it
 * in business/_payrollEngines.ts.
 */
import type { OptionSpec } from '~/core/types';
import type { Source } from './index';

export type PayKind = 'gross' | 'tax' | 'employee' | 'employer' | 'info';
/** One line of the pay breakdown, as a yearly amount. */
export interface PayLine { label: string; yearly: number; kind: PayKind; hint?: string }
export interface PayResult {
  /** Gross pay for the year (before the employee's deductions). */
  gross: number;
  /** Take-home pay for the year. */
  net: number;
  /** Paid out in 12 equal months unless the engine says otherwise (for example a bonus paid once). */
  lines: PayLine[];
  /** Extra headline rows (old versus new regime, and so on). */
  extra?: { label: string; amount: number; hint?: string }[];
  /** Take-home pay per regular month when it is not net ÷ 12 (a once-a-year bonus). */
  monthlyNet?: number;
  notes: string[];
}
export interface PayrollEngine {
  code: string;
  asOf: string;
  sources: Source[];
  /** What the engine covers, in one line ("Federal and state income tax, Social Security and Medicare"). */
  covers: string;
  /** Country-specific options. Their ids start with the lower-case country code. */
  options: OptionSpec[];
  compute(opt: Record<string, any>): PayResult;
  /** Search words in the country's terms. */
  terms: string[];
  /** Shown above the results when the model is simplified (Germany). */
  simplified?: string;
}

/** Tax on `income` by bands [upper limit, rate]. */
export function bandTax(income: number, bands: [number, number][], start = 0): number {
  let tax = 0, floor = start;
  for (const [top, rate] of bands) {
    if (income <= floor) break;
    tax += (Math.min(income, top) - floor) * rate;
    floor = top;
  }
  return tax;
}

/** A yearly amount from an option pair: `amount` and `per` (year or month). */
export function yearly(amount: number, per: unknown): number { return per === 'month' ? amount * 12 : amount; }
export const PER_CHOICES = [{ value: 'year', label: 'Per year' }, { value: 'month', label: 'Per month' }];
