import { defineTool } from '~/core/types';
import { type Source } from '~/tools/_shared/regions';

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

export const COURSES_SAMPLE = 'Calculus, A, 4\nPhysics, B+, 4\nEnglish, A-, 3\nChemistry lab, B, 1';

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
      run: async (ctx) => (await import('./_gradesRun')).runGpaCalculator(ctx) },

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
      run: async (ctx) => (await import('./_gradesRun')).runCgpaToPercentage(ctx) },
  ],
});
