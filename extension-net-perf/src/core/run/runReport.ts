/**
 * The report of a suite or k6 script run: one self-contained HTML file (opens offline, prints well) that
 * leads with what matters: the verdict, headline numbers, insights, journeys and steps with their
 * percentiles, then the step times over time, the comparison with a baseline, requests, values returned
 * by steps, criteria, nodes and errors.
 */
import { esc, fmtNum, fmtSec, lineChart, PALETTE } from '../k6/charts';
import { page } from '../k6/reports';
import type { Comparison, CompareRow } from './compare';
import type { Insight } from './insights';
import type { LabelRow } from './planStats';
import type { SessionTick } from './session';

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const ms = (v: unknown) => { const x = n(v); return !Number.isFinite(x) ? '–' : x >= 1000 ? `${(x / 1000).toFixed(2)} s` : `${x >= 100 ? x.toFixed(0) : x.toFixed(1)} ms`; };
const COLORS = [PALETTE.blue, PALETTE.orange, PALETTE.green, PALETTE.purple, PALETTE.teal, PALETTE.yellow, PALETTE.red, PALETTE.grey];
const kindOf = (r: LabelRow) => (r.label.startsWith('journey: ') ? 'journey' : r.label.startsWith('step: ') ? 'step' : r.label.startsWith('result: ') ? 'result' : r.kind === 'group' ? 'group' : r.kind === 'vital' ? 'web vital' : r.kind === 'tx' ? 'transaction' : r.kind === 'step' ? 'timing' : 'request');
const nameOf = (r: LabelRow) => r.label.replace(/^(journey|step|result): /, '').replace(/^group ::?/, '');

function rowsTable(rows: LabelRow[], withKind = true): string {
  const max = Math.max(1, ...rows.map((r) => n(r.p95)).filter(Number.isFinite));
  return `<table><thead><tr><th>Name</th>${withKind ? '<th>Kind</th>' : ''}<th>Count</th><th>Average</th><th>Median</th><th>90%</th><th>95%</th><th>99%</th><th>Max</th><th>Errors</th><th>Per second</th><th style="width:16%">p95</th></tr></thead><tbody>
${rows.map((r) => `<tr${kindOf(r) === 'journey' ? ' style="font-weight:600"' : ''}><td>${esc(nameOf(r))}</td>${withKind ? `<td class="muted">${esc(kindOf(r))}</td>` : ''}<td>${r.count}</td><td>${ms(r.avg)}</td><td>${ms(r.med)}</td><td>${ms(r.p90)}</td><td>${ms(r.p95)}</td><td>${ms(r.p99)}</td><td>${ms(r.max)}</td><td class="${n(r.errors) ? 'fail' : ''}">${n(r.errPct).toFixed(2)} %</td><td>${fmtNum(n(r.rps))}</td><td><span style="display:inline-block;height:8px;border-radius:2px;background:${n(r.errors) ? PALETTE.red : PALETTE.blue};width:${Math.max(2, (100 * (Number.isFinite(n(r.p95)) ? n(r.p95) : 0)) / max).toFixed(0)}%"></span></td></tr>`).join('')}
</tbody></table>`;
}

const sign = (v: number, unit = '%') => (!Number.isFinite(v) ? '' : `${v > 0 ? '+' : ''}${v.toFixed(unit === '%' ? 0 : 1)}${unit === '%' ? ' %' : ` ${unit}`}`);
const VCOLOR: Record<string, string> = { slower: 'fail', 'more errors': 'fail', faster: 'pass', 'fewer errors': 'pass' };

export function comparisonTable(c: Comparison): string {
  const order = (r: CompareRow) => (r.label.startsWith('journey: ') ? 0 : r.label.startsWith('step: ') ? 1 : r.label.startsWith('result: ') ? 3 : 2);
  const rows = [...c.rows].sort((a, b) => order(a) - order(b));
  const kind = (r: CompareRow) => (r.label === 'TOTAL' ? '' : r.label.startsWith('journey: ') ? 'journey' : r.label.startsWith('step: ') ? 'step' : r.label.startsWith('result: ') ? 'result' : r.kind === 'group' ? 'group' : 'request');
  const tr = (r: CompareRow, bold = false) => `<tr${bold ? ' style="font-weight:600"' : ''}><td>${esc(r.label.replace(/^(journey|step|result): /, ''))}</td><td class="muted">${kind(r)}</td><td>${ms(r.base?.p95)}</td><td>${ms(r.cur?.p95)}</td><td class="${VCOLOR[r.verdict] ?? ''}">${sign(r.p95Pct)}</td><td>${ms(r.base?.avg)} → ${ms(r.cur?.avg)}</td><td>${r.base ? n(r.base.errPct).toFixed(2) : '–'} → ${r.cur ? n(r.cur.errPct).toFixed(2) : '–'} %</td><td>${fmtNum(n(r.base?.rps))} → ${fmtNum(n(r.cur?.rps))}/s</td><td class="${VCOLOR[r.verdict] ?? 'muted'}">${esc(r.verdict)}</td></tr>`;
  return `<p class="muted">Against ${esc(c.baseName)} of ${esc(new Date(c.baseStartedAt).toLocaleString())}: ${c.slower} worse, ${c.faster} better. A change counts when it is over 10 % and over 5 ms (or 0.5 error points).</p>
<table><thead><tr><th>Name</th><th>Kind</th><th>p95 before</th><th>p95 now</th><th>Change</th><th>Average</th><th>Errors</th><th>Throughput</th><th>Verdict</th></tr></thead><tbody>${tr(c.total, true)}${rows.map((r) => tr(r)).join('')}</tbody></table>`;
}

export function runReportHtml(t: SessionTick, o: { insights?: Insight[]; comparison?: Comparison | null } = {}): string {
  const st = t.stats;
  const rows = st.rows.filter((r) => n(r.count) > 0);
  const timing = rows.filter((r) => ['journey', 'step', 'group', 'transaction', 'timing'].includes(kindOf(r))).sort((a, b) => ['journey', 'step', 'group', 'transaction', 'timing'].indexOf(kindOf(a)) - ['journey', 'step', 'group', 'transaction', 'timing'].indexOf(kindOf(b)));
  const requests = rows.filter((r) => kindOf(r) === 'request');
  const results = rows.filter((r) => kindOf(r) === 'result');
  const vitals = rows.filter((r) => kindOf(r) === 'web vital');
  const c = st.checks;
  const cards = [
    ['Requests', fmtNum(n(st.count))], ['Per second', fmtNum(n(st.rps))], ['Average', ms(st.avg)], ['95th percentile', ms(st.p95)], ['Errors', `${n(st.errPct).toFixed(2)} %`],
    ...(c && c.passes + c.fails ? [['Checks', `${((100 * c.passes) / (c.passes + c.fails)).toFixed(1)} %`]] : []), ['Peak users', fmtNum(n(st.vusMax))], ['Duration', fmtSec(n(st.elapsed))],
    ['Where', t.mode === 'distributed' ? `${(t.nodes ?? []).length} node(s)` : 'this machine'],
  ].map(([l, v]) => `<div class="card"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div></div>`).join('');
  const ins = (o.insights ?? []).length ? `<h2>Insights</h2><ul class="ins">${o.insights!.map((i) => `<li class="${i.level}"><b>${esc(i.title)}</b><br><span class="muted">${esc(i.detail)}</span></li>`).join('')}</ul>` : '';
  const s = st.series;
  const pts = (a: (number | null)[]) => s.t.map((x, i) => [x, n(a[i])] as [number, number]);
  const stepSeries = Object.entries(s.steps ?? {});
  const charts = s.t.length ? `<div class="charts">${[
    stepSeries.length ? lineChart(stepSeries.map(([l, v], i) => ({ name: l.replace(/^(step|journey): /, '').replace(/^group ::?/, ''), color: COLORS[i % COLORS.length], points: pts(v.avg) })), { title: 'Step and journey times', unit: 'ms' }) : '',
    lineChart([{ name: 'users', color: PALETTE.grey, points: pts(s.vus) }], { title: 'Virtual users' }),
    lineChart([{ name: 'average', color: PALETTE.blue, points: pts(s.avg) }, { name: 'p95', color: PALETTE.orange, points: pts(s.p95) }], { title: 'Response time', unit: 'ms' }),
    lineChart([{ name: 'requests/s', color: PALETTE.green, points: pts(s.rps) }], { title: 'Throughput' }),
    lineChart([{ name: 'error %', color: PALETTE.red, points: pts(s.errPct) }], { title: 'Errors', unit: '%' }),
  ].join('')}</div>` : '<p class="muted">No data.</p>';
  const th = t.thresholds.length ? `<table><thead><tr><th>Metric</th><th>Condition</th><th>Result</th></tr></thead><tbody>${t.thresholds.map((x) => `<tr><td><code>${esc(x.metric)}</code></td><td><code>${esc(x.expr)}</code></td><td class="${x.ok === false ? 'fail' : x.ok ? 'pass' : 'muted'}">${x.ok === null ? 'no data' : x.ok ? 'passed' : 'FAILED'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">None set.</p>';
  const nodeState = new Map((t.nodes ?? []).map((x) => [x.name, x]));
  const nodes = st.nodes.length ? `<table><thead><tr><th>Source</th><th>State</th><th>Requests</th><th>Errors</th><th>Per second</th><th>Average</th><th>95%</th></tr></thead><tbody>${st.nodes.map((x) => `<tr><td>${esc(x.source)}</td><td>${esc(nodeState.get(x.source)?.state ?? x.status ?? '')}</td><td>${x.count}</td><td>${x.errors}</td><td>${fmtNum(n(x.rps))}</td><td>${ms(x.avg)}</td><td>${ms(x.p95)}</td></tr>`).join('')}</tbody></table>` : '';
  const errs = st.errorRows.length ? `<table><thead><tr><th>Name</th><th>Code / reason</th><th>Count</th></tr></thead><tbody>${st.errorRows.map((e) => `<tr><td>${esc(e.label)}</td><td>${esc(e.code)}</td><td>${e.count}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No errors.</p>';
  const verdict = t.state === 'passed' ? 'passed' : t.state === 'stopped' ? 'stopped' : 'failed';
  const body = `<style>.ins{list-style:none;padding:0}.ins li{border-left:3px solid #999;padding:4px 10px;margin:6px 0}.ins li.bad{border-color:${PALETTE.red}}.ins li.warn{border-color:${PALETTE.orange}}.ins li.good{border-color:${PALETTE.green}}.ins li.info{border-color:${PALETTE.blue}}</style>
<h1>${esc(t.name)} <span class="badge b-${verdict}">${esc(t.state)}</span></h1>
<div class="muted">${esc(new Date(t.startedAt).toLocaleString())}${t.message ? ` · ${esc(t.message)}` : ''}</div>
<div class="cards">${cards}</div>${ins}
${timing.length ? `<h2>Journeys and steps</h2><p class="muted">Wall-clock time of each step and each whole journey, merged over every node.</p>${rowsTable(timing)}` : ''}
${results.length ? `<h2>Values returned by steps</h2>${rowsTable(results, false)}` : ''}
${vitals.length ? `<h2>Web vitals</h2>${rowsTable(vitals, false)}` : ''}
<h2>Over time</h2>${charts}
${o.comparison ? `<h2>Compared with an earlier run</h2>${comparisonTable(o.comparison)}` : ''}
<h2>Requests</h2>${requests.length ? rowsTable(requests, false) : '<p class="muted">None.</p>'}
<h2>Pass/fail criteria</h2>${th}${nodes ? `<h2>Where the load ran</h2>${nodes}` : ''}<h2>Errors</h2>${errs}`;
  return page(`${t.name}: ${t.state}`, body);
}
