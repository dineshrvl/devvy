import { describe, expect, it } from 'vitest';
import type { Output, Tool } from '~/core/types';
import { withDefaults } from '~/core/runner';
import depreciation from './depreciation';
import { assetYears, itBlock, schedule, toFinancialYears } from './_depreciationRun';
import grant from './grant-budget';
import { grantBudget } from './_grantBudgetRun';
import quality from './quality';
import { MACRS_HALF_YEAR, macrsRates, wdvRate } from '~/tools/_shared/regions/depreciation';
import { capability } from './_quality';
import { numbersIn } from './_qualityRun';

const run = async (tool: Tool, id: string, opt: Record<string, unknown> = {}) => {
  const mode = tool.modes!.find((m) => m.id === id)!;
  return mode.run({ input: {}, files: {}, opt: { ...withDefaults(mode), ...opt }, api: {} as any, signal: new AbortController().signal }) as Promise<Output> | Output;
};
const r0 = (xs: number[]) => xs.map((x) => Math.round(x * 100) / 100);

describe('depreciation methods (textbook example: cost 100,000, salvage 10,000, 5 years)', () => {
  it('straight line', () => expect(assetYears(100_000, 10_000, 5, 'sl')).toEqual([18_000, 18_000, 18_000, 18_000, 18_000]));
  it('double-declining balance stops at the salvage value', () => {
    expect(r0(assetYears(100_000, 10_000, 5, 'ddb'))).toEqual([40_000, 24_000, 14_400, 8_640, 2_960]);
    expect(r0(assetYears(100_000, 10_000, 5, 'ddb', { switchToSl: true }))).toEqual([40_000, 24_000, 14_400, 8_640, 2_960]);
  });
  it('150% declining balance switches to straight line', () => {
    const d = assetYears(10_000, 0, 5, 'db', { factor: 1.5, switchToSl: true });
    expect(r0(d)).toEqual([3_000, 2_100, 1_633.33, 1_633.33, 1_633.33]);
    expect(d.reduce((a, b) => a + b, 0)).toBeCloseTo(10_000, 6);
  });
  it('sum-of-years digits', () => expect(assetYears(100_000, 10_000, 5, 'syd')).toEqual([30_000, 24_000, 18_000, 12_000, 6_000]));
  it('units of production', () => expect(r0(assetYears(55_000, 5_000, 0, 'units', { units: [12_000, 15_000, 10_000, 8_000, 5_000], totalUnits: 50_000 }))).toEqual([12_000, 15_000, 10_000, 8_000, 5_000]));
  it('splits years for an asset bought mid-year', () => {
    const fy = toFinancialYears([18_000, 18_000, 18_000, 18_000, 18_000], 0.5);
    expect(fy).toEqual([9_000, 18_000, 18_000, 18_000, 18_000, 9_000]);
    const s = schedule(100_000, fy);
    expect(s[s.length - 1].closing).toBe(10_000);
  });
});

describe('MACRS (IRS Publication 946, Table A-1)', () => {
  it('matches the 7-year worked example in Publication 946', () => {
    expect(MACRS_HALF_YEAR[7].slice(0, 3)).toEqual([14.29, 24.49, 17.49]);
  });
  it('every column adds to 100% and is the rounded 200% / 150% declining balance with a straight-line switch', () => {
    for (const [life, table] of Object.entries(MACRS_HALF_YEAR)) {
      expect(table.reduce((a, b) => a + b, 0), `${life}-year sum`).toBeCloseTo(100, 1);
      const exact = macrsRates(Number(life));
      expect(exact.length).toBe(table.length);
      exact.forEach((x, i) => expect(Math.abs(x - table[i]), `${life}-year, year ${i + 1}`).toBeLessThanOrEqual(0.011));
    }
  });
  it('applies the percentages to the basis', async () => {
    const out = await run(depreciation, 'macrs-depreciation', { basis: 10000, class: '7' });
    const t = out.kind === 'multi' ? out.parts[1].output : out;
    expect(t.kind === 'table' && t.rows.map((r) => r[2])).toEqual(['1,429.00', '2,449.00', '1,749.00', '1,249.00', '893.00', '892.00', '893.00', '446.00']);
  });
});

describe('India', () => {
  it('Income-tax Act block with the 180-day half rate', () => {
    const r = itBlock(1_000_000, 200_000, 100_000, 0, 15);
    expect(r.depreciation).toBe(187_500);
    expect(r.closing).toBe(1_112_500);
    const sold = itBlock(100_000, 0, 0, 150_000, 15);
    expect(sold).toMatchObject({ ceased: true, gain: 50_000, depreciation: 0 });
    // Sales are taken from the block first; the half rate applies only to what is left.
    expect(itBlock(0, 0, 100_000, 60_000, 40).depreciation).toBe(8_000);
  });
  it('Companies Act WDV rate reaches 5% residual over the life', () => {
    expect(wdvRate(15)).toBeCloseTo(18.1, 1); // the rate usually quoted for 15-year plant
    expect(wdvRate(3)).toBeCloseTo(63.16, 2);
    expect((1 - wdvRate(10) / 100) ** 10).toBeCloseTo(0.05, 9);
  });
  it('shows sources and dates', async () => {
    for (const law of ['it', 'ca']) {
      const out = await run(depreciation, 'india-depreciation', { law });
      const src = out.kind === 'multi' ? out.parts.find((p) => p.title === 'Sources')!.output : out;
      expect(src.kind === 'kv' && src.rows[0]).toMatchObject({ label: 'Rates as of', value: '9 December 2026' });
    }
  });
});

describe('grant budget', () => {
  it('builds the MTDC base of 2 CFR 200 with the first $50,000 of each subaward', () => {
    const r = grantBudget({ salaries: 100_000, fringePct: 30, travel: 5_000, equipment: 20_000, supplies: 8_000, services: 0, other: 0, participant: 10_000, rental: 0, tuition: 0, patientCare: 0, excluded: 0,
      subawards: [80_000, 30_000], base: 'mtdc', ratePct: 15, subawardCap: 50_000 });
    expect(r.direct).toBe(283_000);
    expect(r.base).toBe(223_000);
    expect(r.indirect).toBe(33_450);
    expect(r.total).toBe(316_450);
  });
  it('uses the default example in the screen', async () => {
    const out = await run(grant, 'grant-budget');
    const k = out.kind === 'multi' ? out.parts[0].output : out;
    expect(k.kind === 'kv' && k.rows.slice(0, 3).map((x) => x.value)).toEqual(['316,450.00', '33,450.00', '223,000.00']);
  });
  it('Horizon Europe takes 25% of direct costs less subcontracts', () => {
    const r = grantBudget({ salaries: 100_000, fringePct: 0, travel: 0, equipment: 0, supplies: 0, services: 0, other: 0, participant: 0, rental: 0, tuition: 0, patientCare: 0, excluded: 5_000,
      subawards: [20_000], base: 'horizon', ratePct: 25, subawardCap: 0 });
    expect(r.indirect).toBe(25_000);
  });
});

describe('capability help example', () => {
  it('matches the sample', async () => {
    const c = capability(numbersIn((quality.modes!.find((m) => m.id === 'process-capability')!.inputs![0] as { sample: string }).sample), 9.9, 10.1, 5);
    expect([c.cp, c.cpk, c.pp, c.ppk].map((x) => x.toFixed(2))).toEqual(['1.11', '1.00', '1.29', '1.16']);
    expect(c.sigmaWithin).toBeCloseTo(0.07 / 2.326, 9);
  });
});
