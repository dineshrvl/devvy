// Run functions of quality.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { formatNumber } from '~/tools/utilities/_format';
import { AQLS, AQL_SOURCE, LEVELS, NELSON_RULES, WE_RULES, capability, cChart, codeLetter, controlChartSvg, histogramSvg, iMr, npChart, oee, pChart, pareto, paretoSvg, runRules, samplingPlan, svgOutput, uChart, xbarR, xbarS, type ChartKind, type ChartSeries, type Level, type RuleSet } from './_quality';
import { SPC_SAMPLES, EIGHT_D } from './quality';

const f = (n: number, d = 3) => (isFinite(n) ? formatNumber(n, d, 'plain') : '-');
const pct = (n: number, d = 1) => (isFinite(n) ? `${formatNumber(n * 100, d, 'plain')}%` : '-');

/** Numbers from text: any separators. Lines are kept apart when `lines` is set. */
export function numbersIn(src: string): number[] {
  const out: number[] = [];
  for (const p of String(src ?? '').split(/[\s,;\t]+/).filter(Boolean)) {
    const n = Number(p);
    if (!isFinite(n)) throw new Error(`"${p}" is not a number.`);
    out.push(n);
  }
  return out;
}
export const lineNumbers = (src: string) => String(src ?? '').split(/\r?\n/).filter((l) => l.trim()).map(numbersIn);
const optNum = (v: unknown) => (v === '' || v === undefined || v === null || !isFinite(Number(v)) ? undefined : Number(v));

function chartData(kind: ChartKind, src: string, n: number): ChartSeries[] {
  const rows = lineNumbers(src);
  if (!rows.length) throw new Idle('Paste the data, one subgroup or sample per line');
  switch (kind) {
    case 'xbar-r': return xbarR(rows);
    case 'xbar-s': return xbarS(rows);
    case 'i-mr': return iMr(rows.flat());
    case 'c': return cChart(rows.flat());
    case 'np': return npChart(rows.flat(), n);
    case 'p': case 'u': {
      const pairs = rows.map((r, i) => {
        if (r.length < 2 && !(n > 0)) throw new Error(`Line ${i + 1}: give the count and the ${kind === 'p' ? 'sample size' : 'number of units'}, or set a fixed size.`);
        return { count: r[0], n: r.length >= 2 ? r[1] : n };
      });
      return kind === 'p' ? pChart(pairs) : uChart(pairs);
    }
  }
}

export function eightDMarkdown(o: Record<string, any>): string {
  const head: [string, string][] = [['Report number', o.number], ['Customer', o.customer], ['Part number and name', o.part], ['Date opened', o.opened], ['Date closed', o.closed], ['Status', o.status]];
  const out = [`# 8D report: ${String(o.title || 'Problem').trim()}`, '', '| Field | Value |', '|---|---|',
    ...head.map(([k, v]) => `| ${k} | ${String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ') || '-'} |`), ''];
  for (const d of EIGHT_D) {
    out.push(`## ${d.label}`, '');
    const text = String(o[d.id] ?? '').trim();
    out.push(text ? text.split(/\r?\n/).join('  \n') : '_Not filled in yet._', '');
  }
  return out.join('\n');
}

export function runAqlSamplingPlan({ opt }: RunContext): Output | Promise<Output> {
  const lot = Math.round(Number(opt.lot));
  if (!(lot >= 2)) throw new Idle('Enter a lot size of 2 or more');
  const level = (LEVELS.includes(opt.level) ? opt.level : 'II') as Level, sev = opt.severity === 'tightened' ? 'tightened' : 'normal';
  const p = samplingPlan(lot, level, Number(opt.aql), sev);
  const rows: KvRow[] = [
    { label: 'Sample size', value: `${p.n}`, hint: p.hundredPercent ? 'As large as the lot: inspect every item' : `From a lot of ${lot}` },
    { label: 'Accept if defectives are at most', value: `${p.ac}`, hint: 'Ac' },
    { label: 'Reject if defectives are at least', value: `${p.re}`, hint: 'Re' },
    { label: 'Code letter', value: p.letter, hint: p.planLetter !== p.letter ? `The table points to letter ${p.planLetter} for this AQL, so its sample size is used` : `Level ${level}` },
    { label: 'Plan', value: `${sev === 'tightened' ? 'Tightened' : 'Normal'} inspection, single sampling, AQL ${opt.aql}` },
    { label: 'Source', value: AQL_SOURCE.url, hint: AQL_SOURCE.label },
  ];
  const extra = String(opt.compare ?? '').split(/[\s,;]+/).filter(Boolean).map(Number).filter((a) => AQLS.some((x) => Math.abs(x - a) < 1e-9));
  const table: (string | number)[][] = [Number(opt.aql), ...extra.filter((a) => Math.abs(a - Number(opt.aql)) > 1e-9)].map((a) => {
    const q = samplingPlan(lot, level, a, sev);
    return [a, q.planLetter, q.n, q.ac, q.re];
  });
  return { kind: 'multi', parts: [
    { title: 'Plan', output: { kind: 'kv', hero: true, rows } },
    { title: 'By AQL', output: { kind: 'table', columns: ['AQL', 'Code letter used', 'Sample size', 'Accept (Ac)', 'Reject (Re)'], rows: table, filename: 'aql-plans.csv' } },
    { title: 'Code letters', output: { kind: 'table', columns: ['Level', 'Code letter'], rows: LEVELS.map((l) => [l, codeLetter(lot, l)]) } },
  ] };
}

export function runProcessCapability({ input, opt }: RunContext): Output | Promise<Output> {
  const values = numbersIn(input.src ?? '');
  if (!values.length) throw new Idle('Paste the measurements');
  const lsl = optNum(opt.lsl), usl = optNum(opt.usl), target = optNum(opt.target);
  const c = capability(values, lsl, usl, Number(opt.subgroup) || 1, target);
  const verdict = (x: number) => (!isFinite(x) ? undefined : x >= 1.67 ? 'Excellent (1.67 or more)' : x >= 1.33 ? 'Capable (1.33 or more)' : x >= 1 ? 'Marginal (1.00 to 1.33)' : 'Not capable (below 1.00)');
  const rows: KvRow[] = [
    { label: 'Cpk', value: f(c.cpk, 2), hint: verdict(c.cpk) },
    { label: 'Cp', value: f(c.cp, 2), hint: isFinite(c.cp) ? undefined : 'Needs both limits' },
    { label: 'Ppk', value: f(c.ppk, 2), hint: verdict(c.ppk) },
    { label: 'Pp', value: f(c.pp, 2) },
    ...(c.cpm !== undefined ? [{ label: 'Cpm', value: f(c.cpm, 2), hint: 'Taguchi index, against the target' }] : []),
    { label: 'Mean', value: f(c.mean, 4), hint: `${c.n} measurements` },
    { label: 'σ within', value: f(c.sigmaWithin, 5), hint: c.method },
    { label: 'σ overall', value: f(c.sigmaOverall, 5), hint: 'Sample standard deviation (n − 1)' },
    { label: 'Expected out of spec', value: `${formatNumber(c.ppmBelow + c.ppmAbove, 0, 'intl')} ppm`, hint: `Below LSL ${formatNumber(c.ppmBelow, 0, 'intl')} · above USL ${formatNumber(c.ppmAbove, 0, 'intl')} (normal, overall σ)` },
    { label: 'Measured out of spec', value: `${c.observedOut} of ${c.n}` },
  ];
  return { kind: 'multi', parts: [
    { title: 'Capability', output: { kind: 'kv', hero: true, rows } },
    { title: 'Histogram', output: svgOutput(histogramSvg('Histogram with normal curve and specification limits', values, c.mean, c.sigmaOverall, lsl, usl, target), 'capability-histogram.svg') },
  ] };
}

export async function runParetoChart({ input, opt }: RunContext): Promise<Output> {
  const src = String(input.src ?? '');
  if (!src.trim()) throw new Idle('Paste a CSV');
  const { readTable, cell } = await import('~/tools/_shared/rows');
  const t = await readTable(src);
  const pick = (spec: string) => {
    const s = String(spec ?? '').trim();
    if (!s) return undefined;
    if (/^\d+$/.test(s) && !t.columns.includes(s)) { const c = t.columns[Number(s) - 1]; if (!c) throw new Error(`There is no column ${s}.`); return c; }
    if (t.rows.length && cell(t.rows[0], s) === undefined && !t.columns.includes(s)) throw new Error(`There is no column "${s}". Columns: ${t.columns.join(', ')}.`);
    return s;
  };
  const catCol = pick(opt.column) ?? t.columns[0], valCol = pick(opt.valueColumn);
  const items = t.rows.map((r) => ({ category: String(cell(r, catCol) ?? '').trim() || '(blank)', value: valCol ? Number(String(cell(r, valCol) ?? '').replace(/[, ]/g, '')) || 0 : 1 }));
  const rows = pareto(items);
  if (!rows.length) throw new Idle('The CSV has no rows');
  const label = valCol ? valCol : 'count';
  const vital = rows.findIndex((r) => r.cumPct >= 80) + 1;
  return { kind: 'multi', parts: [
    { title: 'Chart', output: svgOutput(paretoSvg(`Pareto of ${catCol}`, rows, label), 'pareto.svg') },
    { title: 'Table', output: { kind: 'table', columns: ['Category', valCol ? valCol : 'Count', 'Share', 'Cumulative'], rows: rows.map((r) => [r.category, Number(r.value.toFixed(4)), `${r.pct.toFixed(1)}%`, `${r.cumPct.toFixed(1)}%`]), filename: 'pareto.csv' } },
    { title: 'Summary', output: { kind: 'kv', rows: [
      { label: 'Categories', value: String(rows.length) }, { label: 'Total', value: formatNumber(rows.reduce((s, r) => s + r.value, 0), 2, 'intl') },
      { label: 'Categories making up 80%', value: String(vital), hint: rows.slice(0, vital).map((r) => r.category).join(', ') },
    ] } },
  ] };
}

export function runOeeCalculator({ opt }: RunContext): Output | Promise<Output> {
  const r = oee({ plannedMin: Number(opt.shift) - Number(opt.breaks), downtimeMin: Number(opt.downtime), idealCycleSec: Number(opt.cycle), total: Number(opt.total), good: Number(opt.good) });
  const m = (x: number) => `${formatNumber(x, 1, 'plain')} min`;
  return { kind: 'multi', parts: [
    { title: 'OEE', output: { kind: 'kv', hero: true, rows: [
      { label: 'OEE', value: pct(r.oee), hint: r.oee >= 0.85 ? 'World-class level (85% or more)' : undefined },
      { label: 'Availability', value: pct(r.availability), hint: `Run time ${m(r.runMin)} of ${m(Number(opt.shift) - Number(opt.breaks))} planned` },
      { label: 'Performance', value: pct(r.performance), hint: r.performance > 1 ? 'Above 100%: the ideal cycle time is too slow' : undefined },
      { label: 'Quality', value: pct(r.quality), hint: `${Number(opt.total) - Number(opt.good)} rejects` },
      { label: 'Fully productive time', value: m(r.fullyProductiveMin) },
    ] } },
    { title: 'Losses', output: { kind: 'table', columns: ['Loss', 'Time', 'Big losses it covers'], filename: 'oee-losses.csv', rows: [
      ['Availability loss', m(r.availabilityLossMin), 'Breakdowns, setups and adjustments'],
      ['Performance loss', m(r.performanceLossMin), 'Small stops, reduced speed'],
      ['Quality loss', m(r.qualityLossMin), 'Start-up rejects, production rejects'],
      ['Fully productive time', m(r.fullyProductiveMin), ''],
    ] } },
  ] };
}

export function runControlChart({ input, opt }: RunContext): Output | Promise<Output> {
  const kind = (Object.keys(SPC_SAMPLES).includes(opt.chart) ? opt.chart : 'xbar-r') as ChartKind;
  const src = String(input.src ?? '').trim() ? String(input.src) : opt.useSample ? SPC_SAMPLES[kind] : '';
  const series = chartData(kind, src, Number(opt.n));
  const set = opt.rules === 'nelson' ? 'nelson' : 'western-electric' as RuleSet;
  const hits = opt.rules === 'none' ? [] : runRules(series[0].points, series[0].limits, set);
  const secondHits = series[1] ? runRules(series[1].points, series[1].limits, set).filter((h) => h.rule === 1) : [];
  const parts: { title: string; output: Output }[] = [];
  const summary: KvRow[] = [];
  series.forEach((s, k) => {
    const h = k === 0 ? hits : secondHits;
    const flagged = new Set(h.map((x) => x.index));
    parts.push({ title: `${s.name} chart`, output: svgOutput(controlChartSvg(`${s.name} chart`, s, flagged), `${kind}-${k ? 'dispersion' : 'location'}.svg`) });
    const l = s.limits[s.limits.length - 1], varying = s.limits.some((x) => Math.abs(x.ucl - l.ucl) > 1e-12);
    summary.push({ label: `${s.name}: centre line`, value: f(l.cl, 5) }, { label: `${s.name}: limits`, value: `${f(l.lcl, 5)} to ${f(l.ucl, 5)}`, hint: varying ? 'Varies with the sample size; last sample shown' : undefined });
  });
  const flaggedAll = new Set(hits.map((h) => h.index));
  summary.unshift({ label: 'Points flagged', value: hits.length || secondHits.length ? `${flaggedAll.size + secondHits.length}` : 'None', hint: hits.length || secondHits.length ? 'Out of control: look for special causes' : 'In statistical control by these rules' });
  parts.unshift({ title: 'Summary', output: { kind: 'kv', hero: true, rows: summary } });
  const names = set === 'nelson' ? NELSON_RULES : WE_RULES;
  parts.push({ title: 'Points', output: { kind: 'table', columns: ['Point', series[0].name, 'LCL', 'CL', 'UCL', 'Rules broken'], filename: 'control-chart.csv',
    rows: series[0].points.map((v, i) => [i + 1, Number(v.toFixed(6)), Number(series[0].limits[i].lcl.toFixed(6)), Number(series[0].limits[i].cl.toFixed(6)), Number(series[0].limits[i].ucl.toFixed(6)),
      hits.filter((h) => h.index === i).map((h) => `${h.rule}: ${h.name}`).join('; ')]) } });
  if (opt.rules !== 'none') parts.push({ title: 'Rules', output: { kind: 'table', columns: ['Rule', 'Pattern', 'Times broken'], rows: names.map((n, i) => [i + 1, n, hits.filter((h) => h.rule === i + 1).length]) } });
  return { kind: 'multi', parts };
}

export async function run8dReport({ opt, signal }: RunContext): Promise<Output> {
  const md = eightDMarkdown(opt);
  const base = `8D ${String(opt.number || opt.title || 'report')}`.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80);
  const { markdownToDocx } = await import('~/tools/office/_wordBuild');
  const docx = await markdownToDocx(md, { title: `8D report: ${opt.title}`, page: 'A4' }, signal);
  const files = [{ blob: docx.blob, filename: `${base}.docx` }];
  try {
    const { markdownToPdf } = await import('~/tools/text/_pdf');
    const pdf = await markdownToPdf(md, { size: 'a4', title: `8D report: ${opt.title}`, pageNumbers: true }, signal);
    files.push({ blob: pdf.blob, filename: `${base}.pdf` });
  } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; /* PDF needs a canvas-capable page; Word still works */ }
  return { kind: 'multi', parts: [
    { title: 'Files', output: { kind: 'files', files } },
    { title: 'Markdown', output: { kind: 'code', value: md, language: 'markdown', filename: `${base}.md` } },
  ] };
}
