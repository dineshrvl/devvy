import { describe, expect, it } from 'vitest';
import type { Output } from '~/core/types';
import { withDefaults } from '~/core/runner';
import grades, { CONVERSIONS } from './grades';
import { gpa, parseCourses } from './_gradesRun';

const run = async (id: string, opt: Record<string, unknown> = {}, input?: Record<string, string>) => {
  const mode = grades.modes!.find((m) => m.id === id)!;
  const sample = Object.fromEntries((mode.inputs ?? []).map((i) => [i.id, (i as { sample?: string }).sample ?? '']));
  return mode.run({ input: input ?? sample, files: {}, opt: { ...withDefaults(mode), ...opt }, api: {} as any, signal: new AbortController().signal }) as Promise<Output> | Output;
};
const first = (o: Output) => { const k = o.kind === 'multi' ? o.parts[0].output : o; return k.kind === 'kv' ? k.rows : []; };

describe('GPA', () => {
  it('weights grade points by credits on the 4.0 scale', async () => {
    const r = gpa(parseCourses('Calculus, A, 4\nPhysics, B+, 4\nEnglish, A-, 3\nChemistry lab, B, 1', '4'));
    expect(r.credits).toBe(12);
    expect(r.quality).toBeCloseTo(43.3, 9);
    expect(r.gpa).toBeCloseTo(3.6083, 4);
    expect(first(await run('gpa-calculator'))[0].value).toBe('3.61');
  });
  it('reads 10-point letter grades and grade points, and adds earlier credits', async () => {
    expect(gpa(parseCourses('Maths, O, 4\nPhysics, A+, 3\nLab, 8, 2', '10')).gpa).toBeCloseTo((40 + 27 + 16) / 9, 9);
    const rows = first(await run('gpa-calculator', { scale: '10', priorCredits: 20, priorGpa: 8 }, { src: 'Maths, 9, 4\nPhysics, 7, 4' }));
    expect(rows[0].value).toBe('8.00');
    expect(rows.find((r) => r.label.startsWith('Cumulative'))!.value).toBe('8.00');
  });
  it('explains a bad line', () => {
    expect(() => parseCourses('Maths A 4', '4')).toThrow(/Line 1/);
    expect(() => parseCourses('Maths, Q, 4', '4')).toThrow(/not a grade/);
    expect(() => parseCourses('Maths, 5, 4', '4')).toThrow(/between 0 and 4/);
  });
});

describe('CGPA to percentage', () => {
  it('uses each published formula', () => {
    const by = Object.fromEntries(CONVERSIONS.map((c) => [c.id, c]));
    expect(by.cbse.toPct(8.6)).toBeCloseTo(81.7, 9);
    expect(by.vtu.toPct(8)).toBeCloseTo(72.5, 9);
    expect(by.x10.toPct(7.5)).toBe(75);
    expect(by.vtu.fromPct(by.vtu.toPct(7.3))).toBeCloseTo(7.3, 9);
    expect(by.gpa4.toPct(9)).toBeCloseTo(3.6, 9);
  });
  it('shows the result with its rule and source', async () => {
    const out = await run('cgpa-to-percentage');
    expect(first(out)[0].value).toBe('81.70%');
    expect(out.kind === 'multi' && out.parts[1].title).toBe('Source');
    expect(first(await run('cgpa-to-percentage', { rule: 'custom', mult: 9.5, offset: 0.5, value: 8.5 }))[0].value).toBe('76.00%');
  });
});
