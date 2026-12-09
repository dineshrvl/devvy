import { describe, expect, it } from 'vitest';
import { normCdf, normInv, sampleSize, significance } from './_abtest';
import marketing from './marketing';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';

const run = async (id: string, opt: Record<string, unknown> = {}) => {
  const mode = marketing.modes!.find((m) => m.id === id)!;
  return await mode.run({ input: {}, files: {}, opt: { ...withDefaults(mode), ...opt }, api: {} as any, signal: new AbortController().signal }) as Output;
};
const row = (o: Output, label: string) => (o.kind === 'kv' ? o.rows.find((r) => r.label === label)?.value : undefined);

describe('normal distribution', () => {
  it('matches known values', () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 7);
    expect(normCdf(1.959964)).toBeCloseTo(0.975, 6);
    expect(normCdf(-1)).toBeCloseTo(0.158655, 5);
    expect(normInv(0.975)).toBeCloseTo(1.959964, 5);
    expect(normInv(0.8)).toBeCloseTo(0.841621, 5);
    expect(normInv(0.001)).toBeCloseTo(-3.090232, 5);
    expect(() => normInv(1)).toThrow();
  });
});

describe('A/B test sample size', () => {
  it('agrees with the standard formula (Evan Miller style inputs)', () => {
    // 5% baseline, 10% relative lift, alpha 0.05 two-sided, power 0.8: about 31,200 per variant.
    const r = sampleSize({ baseline: 0.05, mde: 0.1 });
    expect(r.p2).toBeCloseTo(0.055);
    expect(r.perVariant).toBeGreaterThan(31000);
    expect(r.perVariant).toBeLessThan(31500);
    // An absolute 1-point change from 10%.
    expect(sampleSize({ baseline: 0.1, mde: 0.01, relative: false }).perVariant).toBeGreaterThan(14700);
    expect(sampleSize({ baseline: 0.1, mde: 0.01, relative: false }).perVariant).toBeLessThan(14800);
    // Halving the effect roughly quadruples the sample.
    const ratio = sampleSize({ baseline: 0.05, mde: 0.05 }).perVariant / r.perVariant;
    expect(ratio).toBeGreaterThan(3.7);
    expect(ratio).toBeLessThan(4.2);
    expect(() => sampleSize({ baseline: 0, mde: 0.1 })).toThrow(/baseline/);
    expect(() => sampleSize({ baseline: 0.95, mde: 0.1 })).toThrow(/outside/);
  });
  it('the mode gives the sample and the duration', async () => {
    const o = await run('ab-test-sample-size', { daily: 2000 });
    expect(o.kind === 'kv' && o.hero).toBe(true);
    expect(row(o, 'Visitors per variant')).toMatch(/^31,\d{3}$/);
    expect(row(o, 'Duration')).toMatch(/^3\d days$/);
  });
});

describe('A/B test significance', () => {
  it('runs a two-proportion z-test', () => {
    const r = significance(10000, 500, 10000, 580);
    expect(r.rateA).toBe(0.05);
    expect(r.lift).toBeCloseTo(0.16);
    expect(r.z).toBeCloseTo(2.503, 2);
    expect(r.pValue).toBeCloseTo(0.0123, 3);
    expect(r.significant).toBe(true);
    expect(r.ciLow).toBeGreaterThan(0);
    expect(r.srmPValue).toBeCloseTo(1, 5);
    expect(significance(1000, 50, 1000, 55).significant).toBe(false);
  });
  it('flags a sample ratio mismatch and bad numbers', () => {
    expect(significance(10000, 500, 9000, 480).srmPValue).toBeLessThan(0.001);
    expect(() => significance(100, 101, 100, 1)).toThrow(/between 0 and the number of visitors/);
    expect(() => significance(0, 0, 100, 1)).toThrow(/at least one visitor/);
  });
  it('the mode says whether B won', async () => {
    const o = await run('ab-test-significance');
    expect(row(o, 'Result')).toMatch(/^B is better \(p = 0\.012\d\)$/);
    expect(row(o, 'Sample ratio check')).toBe('OK');
    expect(row(await run('ab-test-significance', { convB: 505 }), 'Result')).toMatch(/^No significant difference/);
  });
});
