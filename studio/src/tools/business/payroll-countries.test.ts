import { describe, expect, it } from 'vitest';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';
import payroll from './payroll';
import { ENGINE_BY_CODE } from './_payrollEngines';
import { gpssa } from '~/tools/_shared/regions/payroll-ae';

const takeHome = (region: string, opt: Record<string, unknown> = {}) => {
  const m = payroll.modes!.find((x) => x.id === 'take-home-pay')!;
  return m.run({ input: {}, files: {}, opt: { ...withDefaults(m), region, ...opt }, api: {} as any, signal: new AbortController().signal }) as Output;
};
const row = (o: Output, label: string) => (o.kind === 'multi' && o.parts[0].output.kind === 'kv' ? o.parts[0].output.rows.find((r) => r.label === label)?.value : undefined);
const engine = (code: string, opt: Record<string, unknown>) => {
  const e = ENGINE_BY_CODE[code];
  const defaults = Object.fromEntries(e.options.filter((x) => 'default' in x).map((x) => [x.id, (x as any).default]));
  return e.compute({ ...defaults, ...opt });
};
const line = (r: ReturnType<typeof engine>, start: string) => r.lines.find((l) => l.label.startsWith(start))?.yearly;

describe('UAE', () => {
  it('takes nothing off an expatriate salary', () => {
    expect(row(takeHome('AE'), 'Take-home pay per month')).toBe('AED 25,000');
  });
  it('works out GPSSA contributions for nationals', () => {
    expect(gpssa(25000, 'new')).toEqual({ salary: 25000, employee: 2750, employer: 3750, government: 0 });
    expect(gpssa(10000, 'new')).toEqual({ salary: 10000, employee: 1100, employer: 1250, government: 250 });
    expect(gpssa(10000, 'old')).toEqual({ salary: 10000, employee: 500, employer: 1250, government: 250 });
    expect(gpssa(90000, 'new').salary).toBe(70000);
    const r = engine('AE', { ae_national: true });
    expect(r.net).toBe((25000 - 2750) * 12);
    expect(line(r, 'End-of-service gratuity accrual')).toBe(15000 / 30 * 21);
  });
});
