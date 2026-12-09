import { defineTool, Idle, type KvRow, type Mode, type Output } from '~/core/types';
import { fmt, text } from '~/tools/_shared/files';
import { columnIndex, type Table } from '~/tools/data/_csv';
import { parseCsvAsync } from '~/tools/data/_parse';

export type Metric = 'nps' | 'enps' | 'csat' | 'ces';

/** NPS-style score from 0 to 10 answers: promoters 9-10, passives 7-8, detractors 0-6. */
export function nps(scores: number[]) {
  const n = scores.length;
  const p = scores.filter((s) => s >= 9).length, d = scores.filter((s) => s <= 6).length;
  const pp = n ? p / n : 0, dd = n ? d / n : 0;
  const score = (pp - dd) * 100;
  // 95% margin of error of a difference of two shares from one multinomial sample.
  const moe = n ? 1.96 * Math.sqrt((pp + dd - (pp - dd) ** 2) / n) * 100 : NaN;
  return { n, promoters: p, passives: n - p - d, detractors: d, score, moe };
}
/** Share of answers at or above a threshold (top box), and the mean. */
export function topBox(scores: number[], threshold: number) {
  const n = scores.length;
  const hit = scores.filter((s) => s >= threshold).length;
  return { n, hit, pct: n ? (hit / n) * 100 : NaN, mean: n ? scores.reduce((a, b) => a + b, 0) / n : NaN };
}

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

const RANGES: Record<Metric, [number, number]> = { nps: [0, 10], enps: [0, 10], csat: [1, 10], ces: [1, 7] };
const NAMES: Record<Metric, RegExp> = { nps: /\bnps\b|recommend|likely/i, enps: /enps|recommend|nps|likely/i, csat: /csat|satisf/i, ces: /\bces\b|effort|easy/i };

/** Pick the score column: the one named, else one whose name fits the metric, else the first mostly numeric column. */
export function pickColumn(t: Table, ref: string, metric: Metric): number {
  if (ref.trim()) return columnIndex(t, ref);
  const named = t.columns.findIndex((c) => NAMES[metric].test(c));
  if (named >= 0) return named;
  const [lo, hi] = RANGES[metric];
  const numeric = t.columns.findIndex((_, i) => {
    const vals = t.rows.map((r) => r[i]?.trim()).filter(Boolean);
    return vals.length > 0 && vals.filter((v) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi; }).length / vals.length > 0.8 && !/^(id|#|respondent|row)/i.test(t.columns[i]);
  });
  if (numeric < 0) throw new Error(`No column of scores found. Choose the score column. This file has: ${t.columns.join(', ')}`);
  return numeric;
}
/** Numbers from a column; text labels such as "9 - Very likely" use their leading number. Blanks are skipped and counted. */
export function readScores(t: Table, col: number, lo: number, hi: number) {
  const scores: number[] = [], rows: number[] = [];
  let skipped = 0;
  t.rows.forEach((r, i) => {
    const raw = (r[col] ?? '').trim();
    if (!raw) { skipped++; return; }
    const m = raw.match(/^-?\d+(\.\d+)?/);
    const n = m ? Number(m[0]) : NaN;
    if (!Number.isFinite(n) || n < lo || n > hi) { skipped++; return; }
    scores.push(n); rows.push(i);
  });
  return { scores, rows, skipped };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** A small bar chart of answer counts, coloured by group. */
export function distributionSvg(values: number[], counts: number[], colour: (v: number) => string, caption: string): string {
  const w = 34, gap = 8, h = 140, max = Math.max(1, ...counts);
  const width = values.length * (w + gap) + gap;
  const bars = values.map((v, i) => {
    const bh = Math.round((counts[i] / max) * (h - 30));
    const x = gap + i * (w + gap), y = h - 18 - bh;
    return `<rect x="${x}" y="${y}" width="${w}" height="${bh}" rx="3" fill="${colour(v)}"><title>${v}: ${counts[i]}</title></rect>`
      + `<text x="${x + w / 2}" y="${h - 4}" text-anchor="middle" font-size="11" fill="#555">${v}</text>`
      + (counts[i] ? `<text x="${x + w / 2}" y="${y - 3}" text-anchor="middle" font-size="10" fill="#333">${counts[i]}</text>` : '');
  }).join('');
  return `<figure style="margin:0;font-family:system-ui,sans-serif"><svg viewBox="0 0 ${width} ${h}" width="${width}" height="${h}" role="img" aria-label="${esc(caption)}">${bars}</svg><figcaption style="font-size:12px;color:#555">${esc(caption)}</figcaption></figure>`;
}

const PROMOTER = '#2e7d32', PASSIVE = '#9e9e9e', DETRACTOR = '#c62828';

interface Spec { metric: Metric; lo: number; hi: number; threshold?: number }
function specFor(metric: Metric, opt: Record<string, any>): Spec {
  if (metric === 'csat') { const hi = Number(opt.scale) || 5; return { metric, lo: 1, hi, threshold: Number(opt.threshold) || (hi === 5 ? 4 : hi === 7 ? 6 : 8) }; }
  if (metric === 'ces') { const hi = Number(opt.scale) || 7; return { metric, lo: 1, hi, threshold: hi === 7 ? 5 : 4 }; }
  return { metric, lo: 0, hi: 10 };
}
function summarise(spec: Spec, scores: number[]) {
  if (spec.metric === 'nps' || spec.metric === 'enps') {
    const r = nps(scores);
    return { headline: fmt(r.score, 1), r, row: [r.n, fmt(r.score, 1), `±${fmt(r.moe, 1)}`, `${fmt((r.promoters / r.n) * 100, 1)}%`, `${fmt((r.passives / r.n) * 100, 1)}%`, `${fmt((r.detractors / r.n) * 100, 1)}%`] as (string | number)[] };
  }
  const r = topBox(scores, spec.threshold!);
  return { headline: spec.metric === 'csat' ? `${fmt(r.pct, 1)}%` : fmt(r.mean, 2), r, row: [r.n, `${fmt(r.pct, 1)}%`, fmt(r.mean, 2)] as (string | number)[] };
}

async function run(metric: Metric, ctx: { input: Record<string, string>; files?: Record<string, File[]>; opt: Record<string, any>; signal?: AbortSignal }): Promise<Output> {
  const src = ctx.files?.file?.[0] ?? text(ctx as any);
  const t = await parseCsvAsync(src, { signal: ctx.signal });
  if (!t.columns.length || !t.rows.length) throw new Idle();
  const spec = specFor(metric, ctx.opt);
  const col = pickColumn(t, String(ctx.opt.column ?? ''), metric);
  const { scores, rows, skipped } = readScores(t, col, spec.lo, spec.hi);
  if (!scores.length) throw new Error(`No answers between ${spec.lo} and ${spec.hi} in "${t.columns[col]}".`);
  const s = summarise(spec, scores);
  const isNps = metric === 'nps' || metric === 'enps';
  const label = { nps: 'Net Promoter Score', enps: 'Employee NPS', csat: 'CSAT', ces: 'Customer Effort Score (average)' }[metric];
  const kv: KvRow[] = [{ label, value: s.headline, hint: isNps ? 'From -100 to +100' : metric === 'csat' ? `Share answering ${spec.threshold} or higher on 1-${spec.hi}` : `On a 1-${spec.hi} scale; higher is easier` }];
  if (isNps) {
    const r = s.r as ReturnType<typeof nps>;
    kv.push({ label: 'Margin of error (95%)', value: `±${fmt(r.moe, 1)} points`, hint: r.n < 100 ? 'Small sample: treat small changes with care' : undefined },
      { label: metric === 'enps' ? 'Promoters (9-10)' : 'Promoters (9-10)', value: `${r.promoters} (${fmt((r.promoters / r.n) * 100, 1)}%)` },
      { label: 'Passives (7-8)', value: `${r.passives} (${fmt((r.passives / r.n) * 100, 1)}%)` },
      { label: 'Detractors (0-6)', value: `${r.detractors} (${fmt((r.detractors / r.n) * 100, 1)}%)` });
  } else {
    const r = s.r as ReturnType<typeof topBox>;
    if (metric === 'csat') kv.push({ label: 'Average score', value: `${fmt(r.mean, 2)} of ${spec.hi}` });
    else kv.push({ label: `Agree (${spec.threshold} or higher)`, value: `${fmt(r.pct, 1)}%` });
  }
  kv.push({ label: 'Answers counted', value: fmt(scores.length, 0), hint: skipped ? `${skipped} blank or out-of-range rows skipped` : undefined }, { label: 'Score column', value: t.columns[col] });
  const parts: { title: string; output: Output }[] = [{ title: 'Score', output: { kind: 'kv', hero: true, rows: kv } }];

  const seg = String(ctx.opt.segment ?? '').trim();
  if (seg) {
    const si = columnIndex(t, seg);
    const groups = new Map<string, number[]>();
    scores.forEach((v, k) => { const g = (t.rows[rows[k]][si] ?? '').trim() || '(blank)'; (groups.get(g) ?? groups.set(g, []).get(g)!).push(v); });
    const columns = isNps ? [t.columns[si], 'Answers', label, '± (95%)', 'Promoters', 'Passives', 'Detractors'] : [t.columns[si], 'Answers', metric === 'csat' ? 'CSAT' : 'Agree', 'Average'];
    const body = [...groups].sort((a, b) => b[1].length - a[1].length).map(([g, v]) => [g, ...summarise(spec, v).row]);
    parts.push({ title: `By ${t.columns[si]}`, output: { kind: 'table', columns, rows: body, filename: `${metric}-by-segment.csv` } });
  }

  const values = Array.from({ length: spec.hi - spec.lo + 1 }, (_, i) => spec.lo + i);
  const counts = values.map((v) => scores.filter((x) => Math.round(x) === v).length);
  const colour = isNps ? (v: number) => (v >= 9 ? PROMOTER : v >= 7 ? PASSIVE : DETRACTOR) : (v: number) => (v >= spec.threshold! ? PROMOTER : '#78909c');
  parts.push({ title: 'Distribution', output: { kind: 'html', html: distributionSvg(values, counts, colour, `Answers by score (${scores.length} in all)`) } });
  parts.push({ title: 'Counts', output: { kind: 'table', columns: ['Score', 'Answers', 'Share'], rows: values.map((v, i) => [v, counts[i], `${fmt((counts[i] / scores.length) * 100, 1)}%`]) } });
  return { kind: 'multi', parts };
}

const inputs = [
  { id: 'src', kind: 'code' as const, language: 'csv', label: 'Survey answers (CSV)', sample: SAMPLE },
  { id: 'file', kind: 'file' as const, label: 'Or a CSV file', accept: '.csv,.tsv,.txt,text/csv,text/plain', hint: 'An export from your survey tool. A file here is used instead of the text above.' },
];
const columnOpt = { id: 'column', label: 'Score column', kind: 'text' as const, default: '', placeholder: 'Found automatically', help: 'Column name or number. Left empty, a column named for the score (NPS, CSAT, effort...) or the first column of scores is used.' };
const segmentOpt = { id: 'segment', label: 'Break down by column (optional)', kind: 'text' as const, default: '', placeholder: 'e.g. segment, plan, team', help: 'Shows the score for each value in this column, such as plan, region or team.' };
const PRIVATE = 'Answers are read on this device and are not uploaded.';

const npsMode = (metric: 'nps' | 'enps'): Mode => ({
  id: metric === 'nps' ? 'nps-calculator' : 'enps-calculator',
  name: metric === 'nps' ? 'Net Promoter Score (NPS)' : 'Employee NPS (eNPS)',
  description: metric === 'nps' ? 'NPS from 0-10 "how likely to recommend" answers, with margin of error and segments.' : 'eNPS from 0-10 "how likely to recommend working here" answers, by team.',
  keywords: metric === 'nps' ? ['nps calculator', 'net promoter score calculator', 'calculate nps from csv', 'promoters detractors', 'nps margin of error'] : ['enps calculator', 'employee net promoter score', 'employee engagement score', 'enps survey', 'staff survey score'],
  inputs,
  options: [columnOpt, segmentOpt],
  help: {
    summary: metric === 'nps'
      ? 'Paste or open a CSV of survey answers. NPS = % promoters (9-10) − % detractors (0-6), from −100 to +100. The margin of error shows how much the score could move by chance with this many answers.'
      : 'Paste or open a CSV of staff survey answers to "How likely are you to recommend this company as a place to work?" eNPS uses the same 0-10 groups as NPS: % promoters (9-10) − % detractors (0-6).',
    steps: ['Paste the CSV or choose the export file.', 'Check the score column it found, or type the column name.', 'Optionally enter a column to break the score down by (plan, region, team).'],
    example: { input: 'The sample: 12 answers, 6 promoters, 3 passives, 3 detractors', output: 'NPS 25, margin of error ±46.9 points' },
    notes: ['Passives count in the total but in neither group, so they pull the score towards zero.', 'With fewer than about 100 answers the margin of error is wide; compare segments with care.', ...(metric === 'enps' ? ['Report eNPS only for groups large enough that people cannot be identified (often at least 5 to 10 answers).'] : []), PRIVATE],
  },
  run: (ctx) => run(metric, ctx),
});

export default defineTool({
  id: 'survey-scores', name: 'Survey Scores (NPS, CSAT, CES)', category: 'business', icon: 'Gauge',
  description: 'Net Promoter Score, employee NPS, CSAT and Customer Effort Score from a CSV export, with segment breakdowns, a distribution chart and NPS margin of error.',
  keywords: ['survey', 'customer feedback', 'customer satisfaction', 'nps', 'csat', 'ces', 'enps', 'support metrics'],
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
      run: (ctx) => run('csat', ctx) },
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
      run: (ctx) => run('ces', ctx) },
    npsMode('enps'),
  ],
});
