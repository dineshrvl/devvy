import { describe, expect, it } from 'vitest';
import { contrast, fractalNoise, gradientLine, noiseField, side, tileSize, valueNoise } from './backgrounds';

describe('noise', () => {
  it('is repeatable and stays in range', () => {
    for (const kind of ['grain', 'smooth', 'clouds'] as const) {
      const a = noiseField(kind, 16, 12, 6, 9), b = noiseField(kind, 16, 12, 6, 9);
      expect(a.length).toBe(192);
      expect(Array.from(a)).toEqual(Array.from(b));
      expect(Array.from(a).every((v) => v >= 0 && v <= 1)).toBe(true);
      expect(Array.from(noiseField(kind, 16, 12, 6, 10))).not.toEqual(Array.from(a));
    }
  });
  it('is smooth between lattice points', () => {
    expect(Math.abs(valueNoise(3.5, 2.5, 1) - valueNoise(3.51, 2.5, 1))).toBeLessThan(0.05);
    expect(fractalNoise(1.2, 3.4, 5, 4)).toBeGreaterThanOrEqual(0);
    expect(fractalNoise(1.2, 3.4, 5, 4)).toBeLessThanOrEqual(1);
  });
  it('varies enough to be visible', () => {
    const a = Array.from(noiseField('grain', 64, 64, 1, 3));
    const mean = a.reduce((s, v) => s + v, 0) / a.length;
    expect(mean).toBeGreaterThan(0.4); expect(mean).toBeLessThan(0.6);
  });
  it('applies contrast around the midpoint', () => {
    expect(contrast(0.5, 3)).toBe(0.5);
    expect(contrast(0.9, 3)).toBe(1);
    expect(contrast(0.6, 0.5)).toBeCloseTo(0.55);
  });
});

describe('geometry', () => {
  it('matches CSS gradient line directions', () => {
    const up = gradientLine(200, 100, 0);
    expect(up.x0).toBeCloseTo(100); expect(up.y0).toBeCloseTo(100); expect(up.y1).toBeCloseTo(0);
    const right = gradientLine(200, 100, 90);
    expect(right.x0).toBeCloseTo(0); expect(right.x1).toBeCloseTo(200); expect(right.y0).toBeCloseTo(50);
    const diag = gradientLine(100, 100, 135);
    expect(diag.x0).toBeCloseTo(0); expect(diag.y0).toBeCloseTo(0); expect(diag.x1).toBeCloseTo(100); expect(diag.y1).toBeCloseTo(100);
  });
  it('sizes tiles', () => {
    expect(tileSize('dots', 40)).toEqual({ w: 40, h: 40 });
    expect(tileSize('hexagons', 40)).toEqual({ w: 35, h: 60 });
    expect(tileSize('zigzag', 40)).toEqual({ w: 40, h: 20 });
  });
  it('validates pixel sizes', () => {
    expect(side('1200', 'Width')).toBe(1200);
    expect(() => side(0, 'Width')).toThrow(/at least 1/);
    expect(() => side(99999, 'Height')).toThrow(/at most/);
  });
});
