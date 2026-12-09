import { describe, expect, it } from 'vitest';
import type { Output, Tool } from '~/core/types';
import { withDefaults } from '~/core/runner';
import quality from './quality';
import { eightDMarkdown, lineNumbers } from './_qualityRun';
import {
  SPC, capability, cChart, codeLetter, iMr, normCdf, npChart, oee, pChart, pareto, runRules, samplingPlan, tableCell, uChart, xbarR, xbarS, type Limits,
} from './_quality';

const run = async (tool: Tool, id: string, opt: Record<string, unknown> = {}, input?: Record<string, string>) => {
  const mode = tool.modes!.find((m) => m.id === id)!;
  const sample = Object.fromEntries((mode.inputs ?? []).filter((i) => i.kind === 'code').map((i) => [i.id, (i as { sample?: string }).sample ?? '']));
  return mode.run({ input: input ?? sample, files: {}, opt: { ...withDefaults(mode), ...opt }, api: {} as any, signal: new AbortController().signal }) as Promise<Output> | Output;
};

describe('AQL sampling plans (MIL-STD-105D / ANSI Z1.4 / ISO 2859-1)', () => {
  it('reads code letters from Table I', () => {
    expect(codeLetter(1000, 'II')).toBe('J');
    expect(codeLetter(1000, 'I')).toBe('G');
    expect(codeLetter(1000, 'III')).toBe('K');
    expect(codeLetter(8, 'II')).toBe('A');
    expect(codeLetter(9, 'III')).toBe('C');
    expect(codeLetter(500, 'II')).toBe('H');
    expect(codeLetter(501, 'II')).toBe('J');
    expect(codeLetter(3201, 'S-4')).toBe('G');
    expect(codeLetter(1_000_000, 'III')).toBe('R');
    expect(codeLetter(200_000, 'S-1')).toBe('D');
  });
  it('gives the plans most often quoted for a lot of 1,000 at level II', () => {
    expect(samplingPlan(1000, 'II', 2.5)).toMatchObject({ letter: 'J', n: 80, ac: 5, re: 6 });
    expect(samplingPlan(1000, 'II', 1.0)).toMatchObject({ n: 80, ac: 2, re: 3 });
    expect(samplingPlan(1000, 'II', 4.0)).toMatchObject({ n: 80, ac: 7, re: 8 });
    expect(samplingPlan(1000, 'II', 0.65)).toMatchObject({ n: 80, ac: 1, re: 2 });
    expect(samplingPlan(1000, 'II', 6.5)).toMatchObject({ n: 80, ac: 10, re: 11 });
  });
  it('follows the arrows of Table II-A', () => {
    // Row J: 0.15 is 0/1, 0.25 points up (to H's 0/1), 0.40 points down (to K's 1/2), 0.10 points down (to K's 0/1).
    expect(samplingPlan(1000, 'II', 0.15)).toMatchObject({ planLetter: 'J', n: 80, ac: 0, re: 1 });
    expect(samplingPlan(1000, 'II', 0.25)).toMatchObject({ planLetter: 'H', n: 50, ac: 0, re: 1 });
    expect(samplingPlan(1000, 'II', 0.4)).toMatchObject({ planLetter: 'K', n: 125, ac: 1, re: 2 });
    expect(samplingPlan(1000, 'II', 0.1)).toMatchObject({ planLetter: 'K', n: 125, ac: 0, re: 1 });
    // Row A at AQL 10 points down twice to C: n = 5, 1/2.
    expect(samplingPlan(5, 'II', 10)).toMatchObject({ letter: 'A', planLetter: 'C', n: 5, ac: 1, re: 2, hundredPercent: true });
    // The bottom row points up at AQL 0.015: R to Q's plan.
    expect(samplingPlan(600_000, 'III', 0.015)).toMatchObject({ planLetter: 'P', n: 800, ac: 0, re: 1 });
    // Nonconformities per 100 units: A at 1000 = 30/31, B at 1000 = 44/45.
    expect(tableCell(0, 25, 'normal')).toEqual({ ac: 30, re: 31 });
    expect(tableCell(1, 25, 'normal')).toEqual({ ac: 44, re: 45 });
    expect(tableCell(5, 20, 'normal')).toBe('up');
  });
  it('reads Table II-B for tightened inspection, including code letter S', () => {
    expect(samplingPlan(1000, 'II', 2.5, 'tightened')).toMatchObject({ n: 80, ac: 3, re: 4 });
    expect(samplingPlan(1000, 'II', 1.0, 'tightened')).toMatchObject({ n: 80, ac: 1, re: 2 });
    expect(samplingPlan(1000, 'II', 6.5, 'tightened')).toMatchObject({ n: 80, ac: 8, re: 9 });
    expect(samplingPlan(1000, 'II', 0.65, 'tightened')).toMatchObject({ planLetter: 'K', n: 125, ac: 1, re: 2 });
    expect(samplingPlan(600_000, 'III', 0.025, 'tightened')).toMatchObject({ planLetter: 'S', n: 3150, ac: 1, re: 2 });
    expect(tableCell(0, 25, 'tightened')).toEqual({ ac: 27, re: 28 });
    expect(tableCell(1, 25, 'tightened')).toEqual({ ac: 41, re: 42 });
    expect(tableCell(0, 15, 'tightened')).toBe('down');
  });
  it('every cell of both tables leads to a plan', () => {
    for (const sev of ['normal', 'tightened'] as const) for (let a = 0; a < 26; a++) for (const lot of [2, 10, 20, 40, 80, 120, 200, 400, 1000, 2000, 5000, 20000, 100000, 300000, 900000]) {
      const p = samplingPlan(lot, 'II', [0.010, 0.015, 0.025, 0.040, 0.065, 0.10, 0.15, 0.25, 0.40, 0.65, 1.0, 1.5, 2.5, 4.0, 6.5, 10, 15, 25, 40, 65, 100, 150, 250, 400, 650, 1000][a], sev);
      expect(p.re).toBe(p.ac + 1);
    }
  });
});

describe('process capability', () => {
  it('computes Cp, Cpk, Pp and Ppk from the definitions', () => {
    const xs = [9.8, 10.2, 9.9, 10.1, 10.0, 10.0];
    const c = capability(xs, 9, 11, 2);
    // Subgroups (9.8, 10.2), (9.9, 10.1), (10.0, 10.0): R-bar = 0.2, σ within = 0.2 / 1.128.
    expect(c.sigmaWithin).toBeCloseTo(0.2 / 1.128, 10);
    expect(c.cp).toBeCloseTo(2 / (6 * (0.2 / 1.128)), 10);
    expect(c.cpk).toBeCloseTo(c.cp, 10); // centred
    const s = Math.sqrt((0.04 + 0.04 + 0.01 + 0.01) / 5);
    expect(c.sigmaOverall).toBeCloseTo(s, 10);
    expect(c.ppk).toBeCloseTo(1 / (3 * s), 10);
    const one = capability([1, 2, 3, 4, 5], undefined, 8);
    expect(one.sigmaWithin).toBeCloseTo(1 / 1.128, 10);
    expect(one.cpk).toBeCloseTo((8 - 3) / (3 / 1.128), 10);
    expect(one.cp).toBeNaN();
  });
  it('expects 1,350 ppm beyond a limit 3 sigma from the mean', () => {
    expect(1 - normCdf(3)).toBeCloseTo(0.0013499, 6);
    expect(normCdf(0)).toBeCloseTo(0.5, 7);
  });
});

describe('OEE', () => {
  it('matches the OEE.com worked example', () => {
    const r = oee({ plannedMin: 420, downtimeMin: 47, idealCycleSec: 1.0, total: 19271, good: 18848 });
    expect(r.availability).toBeCloseTo(0.8881, 4);
    expect(r.performance).toBeCloseTo(0.8611, 4);
    expect(r.quality).toBeCloseTo(0.9780, 4);
    expect(r.oee).toBeCloseTo(0.7479, 4);
    expect(r.fullyProductiveMin).toBeCloseTo(314.13, 2);
  });
});

describe('Pareto', () => {
  it('sorts categories and accumulates percentages', () => {
    const rows = pareto(['a', 'b', 'a', 'c', 'a', 'b'].map((category) => ({ category, value: 1 })));
    expect(rows.map((r) => [r.category, r.value])).toEqual([['a', 3], ['b', 2], ['c', 1]]);
    expect(rows[1].cumPct).toBeCloseTo(83.333, 3);
    expect(rows[2].cumPct).toBe(100);
  });
  it('reads a column from the CSV sample', async () => {
    const out = await run(quality, 'pareto-chart');
    expect(out.kind).toBe('multi');
    const t = out.kind === 'multi' ? out.parts[1].output : out;
    expect(t.kind === 'table' && t.rows[0]).toEqual(['Scratch', 7, '50.0%', '50.0%']);
  });
});

describe('control charts', () => {
  it('has the standard constants', () => {
    for (const [n, k] of Object.entries(SPC)) {
      const m = Number(n);
      expect(k.A2, `A2 n=${n}`).toBeCloseTo(3 / (k.d2 * Math.sqrt(m)), 2);
      expect(k.A3, `A3 n=${n}`).toBeCloseTo(3 / (k.c4 * Math.sqrt(m)), 2);
      expect(k.B4, `B4 n=${n}`).toBeCloseTo(1 + (3 * Math.sqrt(1 - k.c4 ** 2)) / k.c4, 2);
    }
  });
  it('X-bar R and X-bar S limits from the constants', () => {
    const groups = lineNumbers('74.030 74.002 74.019 73.992 74.008\n73.995 73.992 74.001 74.011 74.004\n73.988 74.024 74.021 74.005 74.002\n74.002 73.996 73.993 74.015 74.009\n73.992 74.007 74.015 73.989 74.014\n74.009 73.994 73.997 73.985 73.993\n73.995 74.006 73.994 74.000 74.005\n73.985 74.003 73.993 74.015 73.988\n74.008 73.995 74.009 74.005 74.004\n73.998 74.000 73.990 74.007 73.995');
    const [x, r] = xbarR(groups);
    const xbb = groups.flat().reduce((a, b) => a + b, 0) / 50;
    const rb = groups.map((g) => Math.max(...g) - Math.min(...g)).reduce((a, b) => a + b, 0) / 10;
    expect(x.limits[0].cl).toBeCloseTo(xbb, 9);
    expect(x.limits[0].cl).toBeCloseTo(74.00198, 5);
    expect(r.limits[0].cl).toBeCloseTo(0.0238, 9);
    expect(x.limits[0].ucl).toBeCloseTo(xbb + 0.577 * rb, 9);
    expect(r.limits[0].ucl).toBeCloseTo(2.114 * rb, 9);
    expect(r.limits[0].lcl).toBe(0);
    const [xs, s] = xbarS(groups);
    expect(xs.limits[0].ucl - xs.limits[0].cl).toBeCloseTo(1.427 * s.limits[0].cl, 9);
  });
  it('I-MR, p, np, c and u limits', () => {
    const [i, mr] = iMr([10, 12, 11, 13, 12]);
    expect(mr.limits[0].cl).toBeCloseTo(1.5, 9);
    expect(i.limits[0].ucl).toBeCloseTo(11.6 + 2.66 * 1.5, 9);
    const [p] = pChart([{ count: 10, n: 100 }, { count: 20, n: 200 }]);
    expect(p.limits[0].cl).toBeCloseTo(0.1, 9);
    expect(p.limits[0].ucl).toBeCloseTo(0.1 + 3 * Math.sqrt(0.09 / 100), 9);
    expect(p.limits[1].ucl).toBeCloseTo(0.1 + 3 * Math.sqrt(0.09 / 200), 9);
    const [np] = npChart([5, 15], 100);
    expect(np.limits[0].ucl).toBeCloseTo(10 + 3 * Math.sqrt(10 * 0.9), 9);
    const [c] = cChart([4, 9, 5]);
    expect(c.limits[0].ucl).toBeCloseTo(6 + 3 * Math.sqrt(6), 9);
    expect(c.limits[0].lcl).toBe(0);
    const [u] = uChart([{ count: 10, n: 5 }, { count: 30, n: 15 }]);
    expect(u.limits[0].cl).toBe(2);
    expect(u.limits[0].ucl).toBeCloseTo(2 + 3 * Math.sqrt(2 / 5), 9);
  });
  it('flags Western Electric and Nelson patterns', () => {
    const lim: Limits[] = Array.from({ length: 20 }, () => ({ cl: 0, ucl: 3, lcl: -3 }));
    const at = (pts: number[], set: 'western-electric' | 'nelson') => runRules(pts, lim.slice(0, pts.length), set).map((h) => `${h.rule}@${h.index}`);
    expect(at([0, 0, 3.5, 0], 'western-electric')).toEqual(['1@2']);
    expect(at([0, 2.5, 0, 2.2], 'western-electric')).toEqual(['2@3']);
    expect(at([1.5, 1.2, 0, 1.1, 1.3], 'western-electric')).toEqual(['3@4']);
    expect(at([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 'western-electric')).toEqual(['4@7']);
    expect(at([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 'nelson')).toEqual([]);
    expect(at([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 'nelson')).toEqual(['2@8']);
    expect(at([-1, -0.8, -0.5, -0.2, 0.1, 0.4], 'nelson')).toEqual(['3@5']);
    const alt = Array.from({ length: 14 }, (_, k) => (k % 2 ? 0.3 : -0.3));
    expect(at(alt, 'nelson')).toEqual(['4@13']);
    expect(at(Array.from({ length: 15 }, (_, k) => (k % 3) * 0.1 - 0.1), 'nelson')).toContain('7@14');
    expect(at([1.5, -1.5, 1.5, -1.5, 1.5, -1.5, 1.5, -1.5], 'nelson')).toContain('8@7');
  });
  it('runs every chart with its example data', async () => {
    for (const chart of ['xbar-r', 'xbar-s', 'i-mr', 'p', 'np', 'c', 'u']) {
      const out = await run(quality, 'control-chart', { chart, useSample: true, rules: 'nelson' }, { src: '' });
      expect(out.kind, chart).toBe('multi');
      if (out.kind === 'multi') expect(out.parts.some((p) => p.output.kind === 'html' && /<svg/.test(p.output.source ?? '')), chart).toBe(true);
    }
  });
  it('flags the shifted point in the I-MR example', async () => {
    const out = await run(quality, 'control-chart', { chart: 'i-mr', useSample: true }, { src: '' });
    const t = out.kind === 'multi' ? out.parts.find((p) => p.title === 'Points')!.output : out;
    expect(t.kind === 'table' && t.rows[13][5]).toMatch(/^1:/);
  });
});

describe('8D report', () => {
  it('lays out D0 to D8 under a header table', () => {
    const md = eightDMarkdown({ title: 'Cracks', number: '8D-1', customer: 'ACME | Ltd', d4: 'Line one\nLine two' });
    expect(md).toMatch(/^# 8D report: Cracks/);
    expect(md).toContain('| Customer | ACME \\| Ltd |');
    expect(md).toContain('## D4 Root cause\n\nLine one  \nLine two');
    expect(md).toContain('## D8 Recognise the team\n\n_Not filled in yet._');
  });
  it('makes a Word file', async () => {
    const out = await run(quality, '8d-report');
    const files = out.kind === 'multi' ? out.parts[0].output : out;
    expect(files.kind).toBe('files');
    if (files.kind === 'files') {
      expect(files.files[0].filename).toBe('8D 8D-2026-014.docx');
      expect(files.files[0].blob.size).toBeGreaterThan(1000);
    }
  }, 30_000);
});

describe('screen defaults', () => {
  it('gives a result with the default options in every mode', async () => {
    for (const m of quality.modes!) {
      if (m.id === '8d-report') continue;
      const out = await run(quality, m.id);
      expect(out.kind, m.id).toBe('multi');
    }
  });
});
