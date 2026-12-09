// Run functions of grades.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { ratesRows } from '~/tools/_shared/regions';
import { formatNumber } from './_format';
import { CONVERSIONS } from './grades';

const f = (n: number, d = 2) => formatNumber(n, d, 'plain');

/** US letter grades on the common 4.0 scale (A+ counted as 4.0, as most US colleges do). */
export const LETTER_POINTS: Record<string, number> = {
  'A+': 4.0, A: 4.0, 'A-': 3.7, 'B+': 3.3, B: 3.0, 'B-': 2.7, 'C+': 2.3, C: 2.0, 'C-': 1.7, 'D+': 1.3, D: 1.0, 'D-': 0.7, F: 0,
};
/** Indian 10-point letter grades (UGC CBCS guidelines): O 10, A+ 9, A 8, B+ 7, B 6, C 5, P 4, F 0. */
export const TEN_POINT: Record<string, number> = { O: 10, 'A+': 9, A: 8, 'B+': 7, B: 6, C: 5, P: 4, F: 0, AB: 0 };

export interface Course { name: string; points: number; credits: number }
export function parseCourses(src: string, scale: '4' | '10'): Course[] {
  const table = scale === '10' ? TEN_POINT : LETTER_POINTS;
  return String(src ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line, i) => {
    const parts = line.split(/\s*[,;\t]\s*/).filter((p) => p !== '');
    if (parts.length < 2) throw new Error(`Line ${i + 1}: give a grade and the credits, for example "Physics, A-, 4".`);
    const credits = Number(parts[parts.length - 1]);
    const grade = parts[parts.length - 2].toUpperCase().replace(/\s/g, '');
    const name = parts.slice(0, -2).join(', ') || `Course ${i + 1}`;
    if (!(credits >= 0)) throw new Error(`Line ${i + 1}: "${parts[parts.length - 1]}" is not a number of credits.`);
    let points = table[grade];
    if (points === undefined) {
      points = Number(grade);
      if (!isFinite(points)) throw new Error(`Line ${i + 1}: "${parts[parts.length - 2]}" is not a grade on the ${scale === '10' ? '10-point' : '4.0'} scale.`);
      if (points < 0 || points > Number(scale)) throw new Error(`Line ${i + 1}: grade points must be between 0 and ${scale}.`);
    }
    return { name, points, credits };
  });
}
export function gpa(courses: Course[]) {
  const credits = courses.reduce((s, c) => s + c.credits, 0);
  const quality = courses.reduce((s, c) => s + c.points * c.credits, 0);
  return { credits, quality, gpa: credits > 0 ? quality / credits : NaN };
}

export function runGpaCalculator({ input, opt }: RunContext): Output | Promise<Output> {
  const scale = opt.scale === '10' ? '10' : '4';
  const courses = parseCourses(input.src ?? '', scale);
  if (!courses.length) throw new Idle('Enter courses, one per line');
  const r = gpa(courses);
  const pc = Number(opt.priorCredits) || 0, pg = Number(opt.priorGpa) || 0;
  const rows: KvRow[] = [
    { label: scale === '10' ? 'SGPA' : 'GPA', value: f(r.gpa), hint: `Over ${f(r.credits, 1)} credits` },
    { label: 'Grade points earned', value: f(r.quality, 1) },
  ];
  if (pc > 0) rows.push({ label: 'Cumulative GPA (CGPA)', value: f((r.quality + pc * pg) / (r.credits + pc)), hint: `Over ${f(r.credits + pc, 1)} credits` });
  return { kind: 'multi', parts: [
    { title: 'Result', output: { kind: 'kv', hero: true, rows } },
    { title: 'Courses', output: { kind: 'table', columns: ['Course', 'Grade points', 'Credits', 'Points × credits'], rows: courses.map((c) => [c.name, c.points, c.credits, Number((c.points * c.credits).toFixed(2))]), filename: 'gpa.csv' } },
  ] };
}

export function runCgpaToPercentage({ opt }: RunContext): Output | Promise<Output> {
  const v = Number(opt.value);
  if (!isFinite(v)) throw new Idle('Enter a value');
  const c = CONVERSIONS.find((x) => x.id === opt.rule);
  const mult = Number(opt.mult) || 10, off = Number(opt.offset) || 0;
  const to = c ? c.toPct : (x: number) => (x - off) * mult, from = c ? c.fromPct : (p: number) => p / mult + off;
  const gpa4 = c?.id === 'gpa4';
  const out = opt.direction === 'from' ? from(v) : to(v);
  const label = gpa4 ? (opt.direction === 'from' ? '10-point CGPA' : '4.0 GPA (rough)') : opt.direction === 'from' ? 'CGPA' : 'Percentage';
  return { kind: 'multi', parts: [
    { title: 'Result', output: { kind: 'kv', hero: true, rows: [
      { label, value: gpa4 || opt.direction === 'from' ? f(out) : `${f(out)}%` },
      { label: 'Rule', value: c ? c.label : `(CGPA − ${off}) × ${mult}` },
    ] } },
    ...(c ? [{ title: 'Source', output: { kind: 'kv' as const, rows: ratesRows('2026-12-09', [c.source]) } }] : []),
  ] };
}
