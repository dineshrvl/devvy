import { describe, expect, it } from 'vitest';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';
import payroll from './payroll';
import { ENGINE_BY_CODE, ENGINES } from './_payrollEngines';
import { PAY_REGION_OPTIONS } from './_payrollRegions';
import { gpssa } from '~/tools/_shared/regions/payroll-ae';
import { cpfYear, sgTax } from '~/tools/_shared/regions/payroll-sg';
import { fica, stateTax, usFederalTax } from '~/tools/_shared/regions/payroll-us';
import { caTax, cppEi, federalBpa } from '~/tools/_shared/regions/payroll-ca';
import { auIncomeTax, lito } from '~/tools/_shared/regions/payroll-au';
import { personalAllowance, ukEmployeeNi, ukIncomeTax } from '~/tools/_shared/regions/payroll-gb';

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

describe('regions listed on the screen', () => {
  it('match the engines, in order, with the same options and search words', async () => {
    expect(PAY_REGION_OPTIONS.map((r) => r.code)).toEqual(ENGINES.map((e) => e.code));
    for (const r of PAY_REGION_OPTIONS) {
      expect(r.options).toBe(ENGINE_BY_CODE[r.code].options);
      expect(r.terms).toBe(ENGINE_BY_CODE[r.code].terms);
    }
  });
});

describe('UAE', () => {
  it('takes nothing off an expatriate salary', async () => {
    expect(row(await takeHome('AE'), 'Take-home pay per month')).toBe('AED 25,000');
  });
  it('works out GPSSA contributions for nationals', async () => {
    expect(gpssa(25000, 'new')).toEqual({ salary: 25000, employee: 2750, employer: 3750, government: 0 });
    expect(gpssa(10000, 'new')).toEqual({ salary: 10000, employee: 1100, employer: 1250, government: 250 });
    expect(gpssa(10000, 'old')).toEqual({ salary: 10000, employee: 500, employer: 1250, government: 250 });
    expect(gpssa(90000, 'new').salary).toBe(70000);
    const r = engine('AE', { ae_national: true });
    expect(r.net).toBe((25000 - 2750) * 12);
    expect(line(r, 'End-of-service gratuity accrual')).toBe(15000 / 30 * 21);
  });
});

describe('Singapore', () => {
  it('applies CPF ceilings and IRAS resident rates', async () => {
    expect(sgTax(1000000)).toBeCloseTo(199150, 6);
    expect(sgTax(80000)).toBeCloseTo(3350, 6);
    const c = cpfYear(10000, 50000, '55');
    expect(c.ow).toBe(96000); // capped at $8,000 a month
    expect(c.aw).toBe(6000); // $102,000 − $96,000
    const r = engine('SG', {});
    expect(line(r, 'CPF, employee')).toBe(15600);
    expect(line(r, 'CPF, employer')).toBe(13260);
    expect(line(r, 'Income tax')).toBeCloseTo(2048, 6);
    expect(r.net).toBeCloseTo(60352, 6);
    expect(row(await takeHome('SG'), 'Take-home pay per month')).toBe('S$4,629');
  });
});

describe('United Kingdom 2026-27', () => {
  it('uses HMRC bands, NI thresholds and the allowance taper', async () => {
    expect(ukIncomeTax(50270).tax).toBeCloseTo(7540, 6);
    expect(ukEmployeeNi(50270)).toBeCloseTo(3016, 6);
    expect(ukEmployeeNi(60270)).toBeCloseTo(3216, 6);
    expect(personalAllowance(110000)).toBe(7570);
    expect(personalAllowance(125140)).toBe(0);
    // £125,140: no allowance, 37,700 at 20% + 87,440 at 40%
    expect(ukIncomeTax(125140).tax).toBeCloseTo(7540 + 34976, 6);
    // Scotland: 3,967 × 19% + 12,989 × 20% + 14,136 × 21% + (40,000 − 12,570 − 31,092 < 0) ...
    expect(ukIncomeTax(40000, true).tax).toBeCloseTo(3967 * 0.19 + 12989 * 0.2 + (27430 - 16956) * 0.21, 6);
  });
  it('works out take-home pay with pension and student loan', async () => {
    const r = engine('GB', {});
    expect(r.net).toBeCloseTo(40000 - 1600 - 5486 - 2194.4, 6);
    const loan = engine('GB', { gb_loan: '2', gb_pension: 0 });
    expect(line(loan, 'Student loan Plan 2')).toBeCloseTo((40000 - 29385) * 0.09, 6);
    const ss = engine('GB', { gb_pmethod: 'sacrifice' });
    expect(line(ss, 'National Insurance')).toBeCloseTo((38000 - 12570) * 0.08, 6);
    expect(row(await takeHome('GB'), 'Take-home pay per month')).toBe('£2,560');
  });
});

describe('Australia 2026-27', () => {
  it('uses the 2026-27 resident rates and offsets', async () => {
    expect(auIncomeTax(18200)).toBe(0);
    expect(auIncomeTax(45000)).toBeCloseTo(4020, 6);
    expect(auIncomeTax(135000)).toBeCloseTo(31020, 6);
    expect(auIncomeTax(190000)).toBeCloseTo(51370, 6);
    expect(lito(30000)).toBe(700);
    expect(lito(45000)).toBeCloseTo(325, 6);
    expect(lito(66667)).toBeCloseTo(0, 1);
    const r = engine('AU', {});
    expect(r.net).toBeCloseTo(80000 - 14520 - 1600, 6);
    expect(line(r, 'Super guarantee')).toBeCloseTo(9600, 6);
    expect(row(await takeHome('AU'), 'Take-home pay per month')).toBe('$5,323');
  });
});

describe('United States 2026', () => {
  it('uses the IRS 2026 brackets and FICA limits', async () => {
    // $16,100 standard deduction; 10% to $12,400, 12% to $50,400
    expect(usFederalTax(66500, 'single').tax).toBeCloseTo(1240 + 4560, 6);
    expect(usFederalTax(32200, 'joint').tax).toBe(0);
    expect(usFederalTax(132200, 'joint').tax).toBeCloseTo(2480 + 75200 * 0.12, 6);
    expect(fica(250000).ss).toBeCloseTo(184500 * 0.062, 6);
    expect(fica(250000).medicare).toBeCloseTo(250000 * 0.0145 + 50000 * 0.009, 6);
    expect(stateTax('TX', 100000, 'single')).toBe(0);
    expect(stateTax('IL', 71250, 'single')).toBeCloseTo((71250 - 2925) * 0.0495, 6);
    const r = engine('US', {});
    expect(r.net).toBeCloseTo(75000 - 3750 - 6845 - 4650 - 1087.5, 6);
    expect(row(await takeHome('US'), 'Take-home pay per month')).toBe('$4,889');
  });
});

describe('Canada 2026', () => {
  it('matches the CRA maximum contributions', async () => {
    expect(cppEi(200000).cpp).toBeCloseTo(4230.45, 2);
    expect(cppEi(200000).cpp2).toBeCloseTo(416, 2);
    expect(cppEi(200000).ei).toBeCloseTo(1123.07, 2);
    expect(federalBpa(100000)).toBe(16452);
    expect(federalBpa(300000)).toBe(14829);
  });
  it('works out BC take-home pay', async () => {
    const t = caTax(70000, 'BC');
    expect(t.federal).toBeCloseTo(7278.19, 1);
    expect(t.provincial).toBeCloseTo(3293.84, 1);
    expect(row(await takeHome('CA'), 'Take-home pay per month')).toBe('$4,529');
  });
});
