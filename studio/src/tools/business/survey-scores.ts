import { defineTool, type Mode } from '~/core/types';

export const SAMPLE = `respondent,segment,nps,csat,ces
1,Enterprise,10,5,6
2,Enterprise,9,4,7
3,Enterprise,7,4,5
4,SMB,6,3,3
5,SMB,8,4,5
6,SMB,10,5,7
7,SMB,3,2,2
8,Self-serve,9,5,6
9,Self-serve,9,4,6
10,Self-serve,5,3,4
11,Self-serve,10,5,7
12,Enterprise,8,4,5`;

export const inputs = [
  { id: 'src', kind: 'code' as const, language: 'csv', label: 'Survey answers (CSV)', sample: SAMPLE },
  { id: 'file', kind: 'file' as const, label: 'Or a CSV file', accept: '.csv,.tsv,.txt,text/csv,text/plain', hint: 'An export from your survey tool. A file here is used instead of the text above.' },
];
export const columnOpt = { id: 'column', label: 'Score column', kind: 'text' as const, default: '', placeholder: 'Found automatically', help: 'Column name or number. Left empty, a column named for the score (NPS, CSAT, effort...) or the first column of scores is used.' };
export const segmentOpt = { id: 'segment', label: 'Break down by column (optional)', kind: 'text' as const, default: '', placeholder: 'e.g. segment, plan, team', help: 'Shows the score for each value in this column, such as plan, region or team.' };
export const PRIVATE = 'Answers are read on this device and are not uploaded.';

export const npsMode = (metric: 'nps' | 'enps'): Mode => ({
  id: metric === 'nps' ? 'nps-calculator' : 'employee-nps',
  name: metric === 'nps' ? 'Net Promoter Score (NPS)' : 'Employee NPS (eNPS)',
  description: metric === 'nps' ? 'NPS from 0-10 "how likely to recommend" answers, with margin of error and segments.' : 'eNPS from 0-10 "how likely to recommend working here" answers, by team.',
  keywords: metric === 'nps' ? ['enps', 'employee nps', 'employee net promoter score', 'nps calculator', 'net promoter score calculator', 'calculate nps from csv', 'promoters detractors', 'nps margin of error'] : ['enps calculator', 'employee net promoter score', 'employee engagement score', 'enps survey', 'staff survey score'],
  inputs,
  options: [{ id: 'audience', label: 'Asked', kind: 'select', default: metric, help: 'Customers give the Net Promoter Score; staff asked about the company as a place to work give the employee NPS (eNPS). The groups are the same; the column found and the labels differ.',
    choices: [{ value: 'nps', label: 'Customers (NPS)' }, { value: 'enps', label: 'Employees (eNPS)' }] }, columnOpt, segmentOpt],
  help: {
    summary: metric === 'nps'
      ? 'Paste or open a CSV of survey answers. NPS = % promoters (9-10) − % detractors (0-6), from −100 to +100. The margin of error shows how much the score could move by chance with this many answers.'
      : 'Paste or open a CSV of staff survey answers to "How likely are you to recommend this company as a place to work?" eNPS uses the same 0-10 groups as NPS: % promoters (9-10) − % detractors (0-6).',
    steps: ['Paste the CSV or choose the export file.', 'Check the score column it found, or type the column name.', 'Optionally enter a column to break the score down by (plan, region, team).'],
    example: { input: 'The sample: 12 answers, 6 promoters, 3 passives, 3 detractors', output: 'NPS 25, margin of error ±46.9 points' },
    notes: ['Passives count in the total but in neither group, so they pull the score towards zero.', 'With fewer than about 100 answers the margin of error is wide; compare segments with care.', ...(metric === 'nps' ? ['Set Asked to Employees for an employee NPS (eNPS) from a staff survey, broken down by team. Report eNPS only for groups large enough that people cannot be identified (often at least 5 to 10 answers).'] : []), ...(metric === 'enps' ? ['Report eNPS only for groups large enough that people cannot be identified (often at least 5 to 10 answers).'] : []), PRIVATE],
  },
  run: async (ctx) => (await import('./_surveyScoresRun')).run(ctx.opt.audience === 'enps' ? 'enps' : ctx.opt.audience === 'nps' ? 'nps' : metric, ctx),
});

export default defineTool({
  id: 'survey-scores', name: 'Survey Scores (NPS, CSAT, CES)', category: 'business', icon: 'Gauge',
  description: 'Net Promoter Score, employee NPS, CSAT and Customer Effort Score from a CSV export, with segment breakdowns, a distribution chart and NPS margin of error.',
  keywords: ['survey', 'customer feedback', 'customer satisfaction', 'nps', 'csat', 'ces', 'enps', 'support metrics'],
  aliases: [{ id: 'employee-nps', name: 'Employee NPS (eNPS)', mode: 'nps-calculator', keywords: ['enps calculator', 'employee net promoter score', 'staff survey score'], opt: { audience: 'enps' } }],
  modes: [
    npsMode('nps'),
    { id: 'csat-calculator', name: 'Customer satisfaction (CSAT)', description: 'Share of satisfied answers (top 2 box) and average, from a CSV.',
      keywords: ['csat calculator', 'customer satisfaction score', 'csat formula', 'top 2 box', 'csat from csv', 'satisfaction survey'],
      inputs,
      options: [columnOpt, segmentOpt,
        { id: 'scale', label: 'Scale', kind: 'select', default: '5', choices: [{ value: '5', label: '1 to 5' }, { value: '7', label: '1 to 7' }, { value: '10', label: '1 to 10' }] },
        { id: 'threshold', label: 'Satisfied from', kind: 'number', default: 4, min: 1, max: 10, step: 1, help: 'Answers at or above this count as satisfied. The usual choice is the top two points: 4 on a 5-point scale.' }],
      help: {
        summary: 'CSAT = satisfied answers ÷ all answers × 100. Satisfied usually means the top two points of the scale (4 and 5 on 1-5). The average score is shown too.',
        example: { input: 'The sample CSAT column (1-5), satisfied from 4', output: 'CSAT 75%, average 4 of 5' },
        notes: ['Some teams report the average instead of the top-box share; say which one you use when comparing.', PRIVATE],
      },
      run: async (ctx) => (await import('./_surveyScoresRun')).run('csat', ctx) },
    { id: 'ces-calculator', name: 'Customer Effort Score (CES)', description: 'Average effort score and share who found it easy, from a CSV.',
      keywords: ['ces calculator', 'customer effort score', 'ces survey', 'effort score', 'ces 2.0'],
      inputs,
      options: [columnOpt, segmentOpt,
        { id: 'scale', label: 'Scale', kind: 'select', default: '7', choices: [{ value: '7', label: '1 to 7 (CES 2.0: strongly disagree to strongly agree)' }, { value: '5', label: '1 to 5' }] }],
      help: {
        summary: 'CES asks how much the customer agrees that "the company made it easy to handle my issue". The score is the average answer; higher means less effort. The share who agree (5-7 on a 7-point scale, 4-5 on a 5-point scale) is shown too.',
        example: { input: 'The sample CES column (1-7)', output: 'Average 5.25, 75% agree' },
        notes: ['If your survey asks "how much effort" with 1 as the least effort, lower is better: reverse the scale before comparing with CES 2.0 benchmarks.', PRIVATE],
      },
      run: async (ctx) => (await import('./_surveyScoresRun')).run('ces', ctx) },
  ],
});
