import { describe, expect, it } from 'vitest';
import { frequency, mad, mean, meanMargin, modes, parseNumbers, percentile, percentileRank, stdev, sum, summarize, tCdf, tQuantile, trimmedMean, variance } from './statistics';

const data = [2, 4, 4, 4, 5, 5, 7, 9];

describe('statistics', () => {
  it('reads numbers from free text', () => {
    expect(parseNumbers('1, 2.5;-3\n4e2 abc $5 10%')).toEqual({ values: [1, 2.5, -3, 400, 5, 10], skipped: ['abc'] });
    expect(parseNumbers('  ')).toEqual({ values: [], skipped: [] });
  });
  it('sums without rounding drift', () => {
    expect(sum([0.1, 0.2, 0.3])).toBeCloseTo(0.6, 15);
    expect(sum(Array(10).fill(0.1))).toBe(1);
  });
  it('computes spread for samples and populations', () => {
    expect(mean(data)).toBe(5);
    expect(variance(data, false)).toBe(4);
    expect(stdev(data, false)).toBe(2);
    expect(variance(data, true)).toBeCloseTo(32 / 7, 12);
    expect(stdev(data, true)).toBeCloseTo(2.13809, 5);
    expect(variance([5], true)).toBeNaN();
    expect(variance([5], false)).toBe(0);
  });
  it('computes percentiles by each method', () => {
    const v = [15, 20, 35, 40, 50];
    expect(percentile(v, 40, 'inclusive')).toBeCloseTo(29, 12);
    expect(percentile(v, 40, 'exclusive')).toBeCloseTo(26, 12);
    expect(percentile(v, 40, 'nearest')).toBe(20);
    expect(percentile(v, 100, 'nearest')).toBe(50);
    expect(percentile(v, 0)).toBe(15);
    expect(percentile(v, 100)).toBe(50);
    expect(percentile(v, 50)).toBe(35);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
    expect(percentile(v, 5, 'exclusive')).toBeNaN();
    expect(percentile([], 50)).toBeNaN();
    expect(percentileRank(v, 35)).toBe(60);
    expect(percentileRank(v, 10)).toBe(0);
  });
  it('finds modes', () => {
    expect(modes(data)).toEqual([4]);
    expect(modes([1, 1, 2, 2, 3])).toEqual([1, 2]);
    expect(modes([1, 2, 3])).toEqual([]);
  });
  it('summarises a data set', () => {
    const s = summarize(data);
    expect(s).toMatchObject({ count: 8, sum: 40, mean: 5, median: 4.5, min: 2, max: 9, range: 7, q1: 4, q3: 5.5, iqr: 1.5, outliers: [9] });
    expect(s.skewness).toBeCloseTo(0.8185, 3);
    expect(s.kurtosis).toBeCloseTo(0.9406, 3);
    expect(s.geometricMean).toBeCloseTo(4.6032, 3);
    expect(s.harmonicMean).toBeCloseTo(4.2017, 3);
    expect(s.sem).toBeCloseTo(0.7559, 3);
    expect(s.cv).toBeCloseTo(42.76, 1);
    expect(summarize([-1, 1]).geometricMean).toBeNaN();
    expect(summarize([3, 3, 3]).skewness).toBeNaN();
  });
  it('reads thousands separators only when asked', () => {
    expect(parseNumbers('1,234 5,678,901.5').values).toEqual([1, 234, 5, 678, 901.5]);
    expect(parseNumbers('1,234 5,678,901.5 12,34', true).values).toEqual([1234, 5678901.5, 12, 34]);
    expect(parseNumbers('\u22125 -$3 ₹40').values).toEqual([-5, -3, 40]);
  });
  it('matches published Student t values', () => {
    expect(tQuantile(0.975, 7)).toBeCloseTo(2.364624, 5);
    expect(tQuantile(0.975, 1)).toBeCloseTo(12.7062, 3);
    expect(tQuantile(0.95, 30)).toBeCloseTo(1.697261, 5);
    expect(tQuantile(0.995, 1000)).toBeCloseTo(2.580755, 4);
    expect(tQuantile(0.025, 7)).toBeCloseTo(-2.364624, 5);
    expect(tCdf(0, 5)).toBeCloseTo(0.5, 12);
    expect(tCdf(2.015048, 5)).toBeCloseTo(0.95, 5);
  });
  it('gives a confidence interval, robust spread and a frequency table', () => {
    expect(meanMargin(data)).toBeCloseTo(2.364624 * 2.138090 / Math.sqrt(8), 4);
    expect(meanMargin([1])).toBeNaN();
    expect(mad(data)).toBe(0.5);
    expect(trimmedMean([1, 2, 3, 4, 100, 5, 6, 7, 8, 9], 0.1)).toBe(5.5);
    const f = frequency(data, 4);
    expect(f.map((c) => c.count)).toEqual([1, 5, 1, 1]);
    expect(f[0].from).toBe(2);
    expect(f[3].to).toBe(9);
    expect(frequency([3, 3])).toEqual([{ from: 3, to: 3, count: 2 }]);
  });
});
