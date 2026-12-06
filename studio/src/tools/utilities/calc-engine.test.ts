import { describe, expect, it } from 'vitest';
import { createEngine } from './_calcEngine';
import { DEFAULT_VIEW, fitY, niceStep, panView, roots, sampleCurve, tickLabel, ticks, validView, zoomView } from './_graph';

describe('calculator engine: complex, matrices, units', () => {
  const e = createEngine();
  it('does complex arithmetic and hides rounding dust', () => {
    expect(e.run('(2 + 3i) * (1 - i)').text).toBe('5 + i');
    expect(e.run('sqrt(-9)').text).toBe('3i');
    expect(e.run('e^(i * pi)').text).toBe('-1');
    expect(e.run('abs(3 + 4i)').text).toBe('5');
  });
  it('does matrix work', () => {
    e.run('A = [1, 2; 3, 4]');
    expect(e.run('det(A)').text).toBe('-2');
    expect(e.run('A * [5; 6]').text).toBe('[[17], [39]]');
    expect(e.run('inv(A)').text).toBe('[[-2, 1], [1.5, -0.5]]');
    expect(e.run("A'").text).toBe('[[1, 3], [2, 4]]');
  });
  it('carries units through', () => {
    expect(e.run('90 km/h to m/s').text).toBe('25 m / s');
    expect(e.run('5 km + 300 m').text).toBe('5.3 km');
    expect(e.run('2 kW * 3 h to kWh').text).toBe('6 kWh');
    expect(e.run('sin(30 deg)', false).text).toBe('0.5');
  });
  it('keeps the parser from being used to run or define anything else', () => {
    for (const bad of ['import({a: 1})', 'createUnit("foo")', 'evaluate("1+1")', 'parse("1+1")', 'compile("1")', 'simplify("x+x")']) expect(() => e.run(bad), bad).toThrow(/not available/);
  });
});

describe('plot()', () => {
  const e = createEngine();
  it('compiles expressions in x, with or without a left-hand side', () => {
    expect(e.plot('x^2')(3)).toBe(9);
    expect(e.plot('y = 2x + 1')(2)).toBe(5);
    expect(e.plot('f(x) = x - 1')(2)).toBe(1);
    expect(e.plot('sin(x)', true)(90)).toBeCloseTo(1, 12);
    expect(e.plot('sin(x)', false)(Math.PI / 2)).toBeCloseTo(1, 12);
  });
  it('uses stored variables and functions', () => {
    e.run('k = 3'); e.run('g(t) = t^2');
    expect(e.plot('k * g(x)')(2)).toBe(12);
  });
  it('gives NaN where there is no real value and rejects unusable expressions', () => {
    expect(e.plot('sqrt(x)')(-4)).toBeNaN();
    expect(e.plot('sqrt(x)')(4)).toBe(2);
    expect(e.plot('log(x)')(-1)).toBeNaN();
    expect(() => e.plot('nope(x)')).toThrow(/not a known name/);
    expect(() => e.plot('x +')).toThrow();
    expect(() => e.plot('')).toThrow(/expression in x/);
    expect(() => e.plot('[x, x]')).toThrow(/one number/);
  });
});

describe('graph helpers', () => {
  it('picks round steps and ticks', () => {
    expect(niceStep(20, 8)).toBe(5);
    expect(niceStep(1, 10)).toBeCloseTo(0.1, 12);
    expect(niceStep(7, 7)).toBe(1);
    expect(ticks(-10, 10, 5)).toEqual([-10, -5, 0, 5, 10]);
    expect(ticks(0.05, 0.35, 0.1).map((t) => tickLabel(t, 0.1))).toEqual(['0.1', '0.2', '0.3']);
    expect(tickLabel(2500000, 500000)).toBe('2.5e6');
    expect(tickLabel(0, 1)).toBe('0');
  });
  it('zooms about a point and pans', () => {
    const v = zoomView(DEFAULT_VIEW, 0.5, 0, 0);
    expect(v).toEqual({ x0: -5, x1: 5, y0: -3.5, y1: 3.5 });
    const about = zoomView({ x0: 0, x1: 10, y0: 0, y1: 10 }, 0.5, 10, 10);
    expect(about).toEqual({ x0: 5, x1: 10, y0: 5, y1: 10 });
    expect(zoomView(DEFAULT_VIEW, 0.5, 0, 0, 'x').y1).toBe(7);
    expect(zoomView({ x0: 0, x1: 1e-9, y0: 0, y1: 1 }, 0.5)).toEqual({ x0: 0, x1: 1e-9, y0: 0, y1: 1 }); // too small: unchanged
    expect(panView(DEFAULT_VIEW, 1, -1)).toEqual({ x0: -9, x1: 11, y0: -8, y1: 6 });
    expect(validView(DEFAULT_VIEW)).toBe(true);
    expect(validView({ x0: 1, x1: 1, y0: 0, y1: 1 })).toBe(false);
    expect(validView(null)).toBe(false);
  });
  it('samples a smooth curve as one run and breaks at poles and gaps', () => {
    expect(sampleCurve(Math.sin, DEFAULT_VIEW, 200)).toHaveLength(1);
    expect(sampleCurve((x) => 1 / x, DEFAULT_VIEW, 801).length).toBe(2);
    expect(sampleCurve(Math.tan, DEFAULT_VIEW, 800).length).toBeGreaterThanOrEqual(6);
    expect(sampleCurve(Math.sqrt, DEFAULT_VIEW, 200)).toHaveLength(1); // only the half with real values
    expect(sampleCurve(Math.sqrt, DEFAULT_VIEW, 200)[0][0][0]).toBeGreaterThanOrEqual(0);
    expect(sampleCurve((x) => 1000 * x, DEFAULT_VIEW, 200)).toHaveLength(1); // steep but continuous
    expect(sampleCurve(() => NaN, DEFAULT_VIEW, 50)).toEqual([]);
  });
  it('fits y to the curves and finds zeros', () => {
    const r = fitY([Math.sin], -10, 10)!;
    expect(r.y0).toBeLessThan(-1); expect(r.y0).toBeGreaterThan(-1.3);
    expect(r.y1).toBeGreaterThan(1); expect(r.y1).toBeLessThan(1.3);
    expect(fitY([() => NaN], 0, 1)).toBeNull();
    expect(fitY([() => 4], 0, 1)).toMatchObject({ y0: expect.any(Number) });
    const z = roots((x) => x * x - 4, -10, 10);
    expect(z).toHaveLength(2);
    expect(z[0]).toBeCloseTo(-2, 9); expect(z[1]).toBeCloseTo(2, 9);
    expect(roots((x) => 1 / x, -10, 10.01)).toEqual([]); // a pole is not a zero
    expect(roots(Math.sin, -7, 7).map((v) => Math.round((v / Math.PI) * 1e6) / 1e6)).toEqual([-2, -1, 0, 1, 2]);
  });
});
