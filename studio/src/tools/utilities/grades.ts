import { defineTool, Idle, type KvRow } from '~/core/types';
import { ratesRows, type Source } from '~/tools/_shared/regions';
import { formatNumber } from './_format';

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

export interface Conversion { id: string; label: string; toPct: (cgpa: number) => number; fromPct: (pct: number) => number; source: Source }
export const CONVERSIONS: Conversion[] = [
  { id: 'cbse', label: 'CBSE (class 10, CCE grading): CGPA × 9.5', toPct: (c) => c * 9.5, fromPct: (p) => p / 9.5,
    source: { label: 'CBSE: conversion of CGPA to percentage under the CCE scheme', url: 'https://www.cbse.gov.in/', checked: 'secondary', note: 'CBSE printed "subject-wise and overall indicative percentage = 9.5 × GP / CGPA" on its CCE certificates (2010 to 2017)' } },
  { id: 'vtu', label: 'VTU: (CGPA − 0.75) × 10', toPct: (c) => (c - 0.75) * 10, fromPct: (p) => p / 10 + 0.75,
    source: { label: 'Visvesvaraya Technological University: CGPA to percentage', url: 'https://vtu.ac.in/', checked: 'secondary', note: 'The formula VTU publishes for its CBCS schemes; check the regulation for your scheme' } },
  { id: 'x10', label: 'CGPA × 10 (Anna University and others)', toPct: (c) => c * 10, fromPct: (p) => p / 10,
    source: { label: 'Anna University regulations: percentage equivalent of CGPA', url: 'https://www.annauniv.edu/', checked: 'secondary', note: 'Many universities state the percentage as CGPA × 10. Check your own university\'s regulation' } },
  { id: 'gpa4', label: '10-point CGPA to 4.0 GPA: CGPA ÷ 10 × 4 (rough)', toPct: (c) => (c / 10) * 4, fromPct: (g) => (g / 4) * 10,
    source: { label: 'Proportional scaling', url: 'https://www.wes.org/', checked: 'unverified', note: 'A straight proportion only. Credential evaluators such as WES convert course by course with their own tables, and usually give a different result' } },
];

const COURSES_SAMPLE = 'Calculus, A, 4\nPhysics, B+, 4\nEnglish, A-, 3\nChemistry lab, B, 1';

export default defineTool({
  id: 'grades', name: 'GPA and CGPA', category: 'utilities', icon: 'GraduationCap',
  description: 'Grade point average from grades and credits on the 4.0 or 10-point scale, and CGPA to percentage (CBSE, VTU, × 10) and back.',
  keywords: ['gpa', 'cgpa', 'sgpa', 'grade point average', 'grades', 'student'],
  modes: [
    { id: 'gpa-calculator', name: 'GPA calculator', description: 'Credit-weighted GPA or SGPA from letter grades or grade points, with an optional cumulative GPA.',
      keywords: ['gpa calculator', 'sgpa calculator', 'cgpa calculator', 'cumulative gpa', 'grade point average', '4.0 scale', '10 point scale', 'semester gpa'],
      inputs: [{ id: 'src', kind: 'code', label: 'Courses: name, grade, credits', sample: COURSES_SAMPLE }],
      help: {
        summary: 'GPA = Σ(grade points × credits) ÷ Σ credits. Enter one course per line with its grade and credits; letters (A-, B+) are turned into points on the chosen scale, or type the points.',
        example: { input: COURSES_SAMPLE.replace(/\n/g, ' · '), output: 'GPA 3.61 over 12 credits', note: '(4.0×4 + 3.3×4 + 3.7×3 + 3.0×1) ÷ 12 = 43.3 ÷ 12.' },
        notes: [
          '4.0 scale: A and A+ 4.0, A- 3.7, B+ 3.3, B 3.0, B- 2.7, C+ 2.3, C 2.0, C- 1.7, D+ 1.3, D 1.0, D- 0.7, F 0. Some colleges count A+ as 4.3: type 4.3 as the grade.',
          '10-point scale (UGC choice-based credit system): O 10, A+ 9, A 8, B+ 7, B 6, C 5, P 4, F 0.',
          'Add earlier credits and GPA to get the cumulative GPA (CGPA).',
        ] },
      options: [
        { id: 'scale', label: 'Scale', kind: 'select', default: '4', choices: [{ value: '4', label: '4.0 (US letter grades)' }, { value: '10', label: '10-point (India CBCS)' }] },
        { id: 'priorCredits', label: 'Credits already completed', kind: 'number', default: 0, min: 0 },
        { id: 'priorGpa', label: 'GPA on those credits', kind: 'number', default: 0, min: 0, step: 0.01 },
      ],
      run: ({ input, opt }) => {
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
      } },

    { id: 'cgpa-to-percentage', name: 'CGPA to percentage', description: 'Convert a 10-point CGPA to a percentage (CBSE × 9.5, VTU, × 10) or to a rough 4.0 GPA, and back.',
      keywords: ['cgpa to percentage', 'percentage to cgpa', 'cgpa converter', 'cbse cgpa', 'vtu cgpa to percentage', 'cgpa to gpa', 'sgpa to percentage'],
      help: {
        summary: 'Converts with the formula your board or university publishes. Each preset names whose rule it is; if yours is not listed, use your own multiplier and offset.',
        example: { input: 'CGPA 8.6, CBSE', output: '81.70%' },
        notes: ['There is no single national formula: universities publish their own. Use the one on your marksheet or in your regulations.', 'Converting to a US 4.0 GPA by proportion is only a rough guide.'],
      },
      options: [
        { id: 'direction', label: 'Convert', kind: 'select', default: 'to', choices: [{ value: 'to', label: 'CGPA to percentage' }, { value: 'from', label: 'Percentage to CGPA' }] },
        { id: 'value', label: 'Value', kind: 'number', default: 8.6, min: 0, step: 0.01, help: 'The CGPA, or the percentage when converting back.' },
        { id: 'rule', label: 'Rule', kind: 'select', default: 'cbse', choices: [...CONVERSIONS.map((c) => ({ value: c.id, label: c.label })), { value: 'custom', label: 'My own: (CGPA − offset) × multiplier' }] },
        { id: 'mult', label: 'Multiplier', kind: 'number', default: 10, step: 0.1, showIf: (o) => o.rule === 'custom' },
        { id: 'offset', label: 'Offset', kind: 'number', default: 0, step: 0.05, showIf: (o) => o.rule === 'custom' },
      ],
      run: ({ opt }) => {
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
      } },
  ],
});
