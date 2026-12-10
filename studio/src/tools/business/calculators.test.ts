import { describe, expect, it } from 'vitest';
import calc, { breakEven, commission, margin, markup, priceForMargin, revenueProjection } from './calculators';
import marketing from './marketing';
import { breakEvenRoas, conversionRate, cpc, cpm, ctr, roas } from './_marketingRun';
import type { Output, Tool } from '~/core/types';
import { withDefaults } from '~/core/runner';

const run = async (tool: Tool, id: string, opt: Record<string, unknown> = {}) => {
  // An id may be an alias of a mode that opens it with some options set (CPM opens Ad metrics showing CPM).
  const alias = (tool.aliases ?? []).find((a) => a.id === id && a.mode);
  const mode = tool.modes!.find((m) => m.id === (alias?.mode ?? id))!;
  return mode.run({ input: {}, files: {}, opt: { ...withDefaults(mode), ...alias?.opt, ...opt }, api: {} as any, signal: new AbortController().signal }) as Promise<Output> | Output;
};

describe('business calculators', () => {
  it('separates margin from markup', () => {
    expect(margin(60, 100)).toEqual({ profit: 40, margin: 40, markup: (40 / 60) * 100 });
    expect(markup(40, 50)).toMatchObject({ price: 60, profit: 20 });
    expect(markup(40, 50).margin).toBeCloseTo(33.333, 2);
    expect(priceForMargin(60, 40)).toBeCloseTo(100);
  });
  it('finds the break-even point', () => {
    const r = breakEven(12000, 50, 20, 5000);
    expect(r.units).toBe(400);
    expect(r.revenue).toBe(20000);
    expect(r.ratio).toBe(60);
    expect(r.targetUnits).toBe(567);
    expect(breakEven(1000, 30, 0).units).toBe(34);
    expect(() => breakEven(1000, 10, 10)).toThrow(/higher than the variable cost/);
  });
  it('pays commission flat and above quota', () => {
    expect(commission(50000, 5, 3000)).toMatchObject({ commission: 2500, earnings: 5500, effective: 5 });
    expect(commission(50000, 5, 3000, 40000, 8)).toMatchObject({ standard: 2000, accelerated: 800, commission: 2800, earnings: 5800 });
    expect(commission(30000, 5, 0, 40000, 8).commission).toBe(1500);
  });
  it('projects revenue with compound growth', () => {
    const r = revenueProjection(1000, 10, 2);
    expect(r.series.map((v) => Math.round(v))).toEqual([1000, 1100, 1210]);
    expect(r.final).toBeCloseTo(1210);
    expect(r.cumulative).toBeCloseTo(2310);
    expect(revenueProjection(500, 0, 12).cumulative).toBe(6000);
  });
  it('shows a headline result with the default numbers in every mode', async () => {
    for (const tool of [calc, marketing]) for (const m of tool.modes!) {
      const out = await run(tool, m.id);
      expect(out.kind).toBe('kv');
      if (out.kind === 'kv') { expect(out.hero).toBe(true); expect(out.rows[0].value).toMatch(/\d/); }
    }
  });
  it('explains a zero divisor in plain language', async () => {
    await expect(async () => run(marketing, 'ctr-calculator', { impressions: 0 })).rejects.toThrow('Impressions must be greater than zero.');
    await expect(async () => run(marketing, 'roas-calculator', { spend: 0 })).rejects.toThrow('Ad spend must be greater than zero.');
  });
});

describe('marketing calculators', () => {
  it('computes the standard ratios', () => {
    expect(roas(12000, 3000)).toBe(4);
    expect(cpc(500, 1250)).toBe(0.4);
    expect(cpm(750, 150000)).toBe(5);
    expect(ctr(420, 18000)).toBeCloseTo(2.3333, 3);
    expect(conversionRate(130, 5200)).toBe(2.5);
    expect(breakEvenRoas(40)).toBe(2.5);
  });
  it('solves CPM in each direction', async () => {
    const cost = await run(marketing, 'cpm-calculator', { solve: 'cost', impressions: 200000, cpm: 4 });
    expect(cost.kind === 'kv' && cost.rows[0].value).toBe('800.00');
    const imp = await run(marketing, 'cpm-calculator', { solve: 'impressions', spend: 800, cpm: 4 });
    expect(imp.kind === 'kv' && imp.rows[0].value).toBe('200,000');
  });
});

import { wilson } from './_marketingRun';
describe('confidence range for rates', () => {
  it('gives the Wilson 95% interval', () => {
    const w = wilson(130, 5200);
    expect(w.low).toBeCloseTo(2.11, 1);
    expect(w.high).toBeCloseTo(2.96, 1);
    expect(wilson(0, 50).low).toBe(0);
    expect(wilson(0, 50).high).toBeGreaterThan(0);
    expect(wilson(1, 0).low).toBeNaN();
  });
});
