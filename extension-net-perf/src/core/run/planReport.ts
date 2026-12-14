/**
 * Reports of Test Plan runs: an HTML dashboard (self-contained, opens offline: Summary and Aggregate
 * Reports, response times and throughput over time per sampler, active threads, errors, nodes, thresholds,
 * failed samples) built on the run report's page and charts, and a RunRecord so plan runs join the run
 * history, comparisons and baselines.
 */
import { esc, fmtNum, fmtSec, lineChart, PALETTE } from '../k6/charts';
import { page } from '../k6/reports';
import type { EndpointRow, RunRecord, RunStatus, SeriesPoint } from '../k6/results';
import type { LabelRow } from './planStats';
import type { RecordedSample, SessionTick } from './session';

const ms = (v: number) => (!Number.isFinite(v) ? '–' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ms`);
const COLORS = [PALETTE.blue, PALETTE.orange, PALETTE.green, PALETTE.purple, PALETTE.teal, PALETTE.yellow, PALETTE.red, PALETTE.grey];

export function summaryTable(rows: LabelRow[], total: LabelRow): string {
  const tr = (r: LabelRow, b = false) => `<tr${b ? ' style="font-weight:600"' : ''}><td>${esc(r.label)}${r.kind === 'tx' ? ' <span class="muted">(transaction)</span>' : ''}</td><td>${r.count}</td><td>${ms(r.avg)}</td><td>${ms(r.min)}</td><td>${ms(r.max)}</td><td>${ms(r.std)}</td><td class="${r.errors ? 'fail' : ''}">${r.errPct.toFixed(2)} %</td><td>${fmtNum(r.rps)}/s</td><td>${r.recvKBs.toFixed(2)}</td><td>${r.sentKBs.toFixed(2)}</td><td>${fmtNum(r.avgBytes)}</td></tr>`;
  return `<table><thead><tr><th>Label</th><th># Samples</th><th>Average</th><th>Min</th><th>Max</th><th>Std. dev.</th><th>Error %</th><th>Throughput</th><th>Received KB/s</th><th>Sent KB/s</th><th>Avg. bytes</th></tr></thead><tbody>${rows.map((r) => tr(r)).join('')}${tr(total, true)}</tbody></table>`;
}

export function aggregateTable(rows: LabelRow[], total: LabelRow): string {
  const tr = (r: LabelRow, b = false) => `<tr${b ? ' style="font-weight:600"' : ''}><td>${esc(r.label)}</td><td>${r.count}</td><td>${ms(r.avg)}</td><td>${ms(r.med)}</td><td>${ms(r.p90)}</td><td>${ms(r.p95)}</td><td>${ms(r.p99)}</td><td>${ms(r.min)}</td><td>${ms(r.max)}</td><td class="${r.errors ? 'fail' : ''}">${r.errPct.toFixed(2)} %</td><td>${fmtNum(r.rps)}/s</td><td>${r.recvKBs.toFixed(2)}</td><td>${r.sentKBs.toFixed(2)}</td></tr>`;
  return `<table><thead><tr><th>Label</th><th># Samples</th><th>Average</th><th>Median</th><th>90% Line</th><th>95% Line</th><th>99% Line</th><th>Min</th><th>Max</th><th>Error %</th><th>Throughput</th><th>Received KB/s</th><th>Sent KB/s</th></tr></thead><tbody>${rows.map((r) => tr(r)).join('')}${tr(total, true)}</tbody></table>`;
}

export function planCharts(t: SessionTick): string {
  const s = t.stats.series;
  if (!s.t.length) return '<p class="muted">No data yet.</p>';
  const pts = (a: (number | null)[]): [number, number][] => s.t.map((x, i) => [x, a[i] ?? NaN]);
  const labels = Object.keys(s.labels);
  return `<div class="charts">${[
    lineChart([{ name: 'active threads', color: PALETTE.grey, points: pts(s.vus) }], { title: 'Active threads' }),
    lineChart([{ name: 'average', color: PALETTE.blue, points: pts(s.avg) }, { name: 'p95', color: PALETTE.orange, points: pts(s.p95) }], { title: 'Response time (all samplers)', unit: 'ms' }),
    lineChart(labels.map((l, i) => ({ name: l, color: COLORS[i % COLORS.length], points: pts(s.labels[l].avg) })), { title: 'Response time over time, per sampler', unit: 'ms' }),
    lineChart([{ name: 'samples/s', color: PALETTE.green, points: pts(s.rps) }, ...labels.map((l, i) => ({ name: l, color: COLORS[i % COLORS.length], points: pts(s.labels[l].rps), dashed: true }))], { title: 'Throughput' }),
    lineChart([{ name: 'error %', color: PALETTE.red, points: pts(s.errPct) }], { title: 'Errors', unit: '%' }),
  ].join('')}</div>`;
}

export function planReportHtml(t: SessionTick, samples: RecordedSample[] = []): string {
  const st = t.stats;
  const cards = [
    ['Samples', fmtNum(st.count)], ['Throughput', `${fmtNum(st.rps)}/s`], ['Average', ms(st.avg)], ['95% line', ms(st.p95)], ['Error %', `${st.errPct.toFixed(2)} %`],
    ['Peak threads', fmtNum(st.vusMax)], ['Duration', fmtSec(st.elapsed)], ['Mode', t.mode === 'distributed' ? `${t.nodes?.length ?? 0} nodes` : 'this machine'],
  ].map(([l, v]) => `<div class="card"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div></div>`).join('');
  const th = t.thresholds.length ? `<table><thead><tr><th>Metric</th><th>Condition</th><th>Result</th></tr></thead><tbody>${t.thresholds.map((x) => `<tr><td><code>${esc(x.metric)}</code></td><td><code>${esc(x.expr)}</code></td><td class="${x.ok === false ? 'fail' : x.ok ? 'pass' : 'muted'}">${x.ok === null ? 'not evaluated' : x.ok ? 'passed' : 'FAILED'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">None set.</p>';
  const nodes = t.mode === 'distributed' ? `<h2>Nodes</h2><table><thead><tr><th>Node</th><th>Segment</th><th>State</th><th>Samples</th><th>Errors</th><th>Throughput</th><th>Average</th><th>95% line</th></tr></thead><tbody>${(t.nodes ?? []).map((n) => { const s = st.nodes.find((x) => x.source === n.name); return `<tr><td>${esc(n.name)}</td><td><code>${esc(n.segment)}</code></td><td class="${n.state === 'failed' ? 'fail' : ''}">${esc(n.state)}${n.message ? ` <span class="muted">${esc(n.message)}</span>` : ''}</td><td>${s?.count ?? 0}</td><td>${s?.errors ?? 0}</td><td>${fmtNum(s?.rps ?? NaN)}/s</td><td>${ms(s?.avg ?? NaN)}</td><td>${ms(s?.p95 ?? NaN)}</td></tr>`; }).join('')}</tbody></table>` : '';
  const errs = st.errorRows.length ? `<table><thead><tr><th>Label</th><th>Response code / reason</th><th>Count</th></tr></thead><tbody>${st.errorRows.map((e) => `<tr><td>${esc(e.label)}</td><td>${esc(e.code)}</td><td>${e.count}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No errors.</p>';
  const failed = samples.filter((s) => !s.ok).slice(0, 20);
  const fs = failed.length ? failed.map((s) => `<details><summary><span class="fail">${esc(s.code)}</span> ${esc(s.label)} <span class="muted">${ms(s.time)} · ${esc(s.source)}</span></summary><p>${esc(s.method ?? '')} <code>${esc(s.url ?? '')}</code></p>${s.message ? `<p>${esc(s.message)}</p>` : ''}${(s.assertions ?? []).filter((a) => a.failure).map((a) => `<p class="fail">${esc(a.name)}: ${esc(a.message)}</p>`).join('')}<pre style="white-space:pre-wrap;max-height:240px;overflow:auto">${esc((s.body ?? '').slice(0, 4000))}</pre></details>`).join('') : '<p class="muted">None recorded.</p>';
  const body = `<h1>${esc(t.name)} <span class="badge b-${t.state === 'passed' ? 'passed' : t.state === 'stopped' ? 'stopped' : 'failed'}">${esc(t.state)}</span></h1>
<div class="muted">${esc(new Date(t.startedAt).toLocaleString())}${t.message ? ` · ${esc(t.message)}` : ''}</div>
<div class="cards">${cards}</div><h2>Pass/fail criteria</h2>${th}<h2>Over time</h2>${planCharts(t)}
<h2>Aggregate Report</h2>${aggregateTable(st.rows, st.total)}<h2>Summary Report</h2>${summaryTable(st.rows, st.total)}${nodes}<h2>Errors</h2>${errs}<h2>Failed samples (View Results Tree)</h2>${fs}`;
  return page(`${t.name}: ${t.state}`, body);
}

/** A run record of a plan run, for the history (endpoints = samplers, latency metric = dmeter_sample). */
export function planRunRecord(t: SessionTick, o: { id: string; testId?: string; hosts?: string[]; script?: string; k6Version?: string }): RunRecord {
  const st = t.stats;
  const status: RunStatus = t.state === 'passed' || t.state === 'failed' || t.state === 'stopped' || t.state === 'error' ? t.state : t.state === 'interrupted' ? 'stopped' : 'error';
  const endpoints: EndpointRow[] = st.rows.filter((r) => r.kind !== 'tx').map((r) => ({ key: `plan ${r.label}`, name: r.label, method: r.kind || 'sample', proto: r.kind || 'http', count: r.count, failed: r.errors, avg: r.avg, min: r.min, med: r.med, p90: r.p90, p95: r.p95, p99: r.p99, max: r.max, rps: r.rps, statuses: {} }));
  const step = st.series.t.length > 1 ? st.series.t[1] - st.series.t[0] : 1;
  const series: SeriesPoint[] = st.series.t.map((x, i) => ({ t: x, vus: st.series.vus[i], rps: st.series.rps[i], errRate: st.series.errPct[i] / 100, avg: st.series.avg[i], p50: st.series.avg[i], p90: st.series.p95[i], p95: st.series.p95[i], p99: st.series.p95[i], max: NaN, sent: 0, received: 0, iterations: 0, checks: NaN }));
  void step;
  const tot = st.total;
  return {
    id: o.id, at: t.startedAt, finishedAt: t.finishedAt, name: t.name, testId: o.testId, source: 'local', status, durationSec: Math.round(st.elapsed * 10) / 10, tags: [...(t.mode === 'distributed' ? ['distributed'] : []), ...(t.state === 'interrupted' ? ['interrupted'] : [])], notes: t.message ?? '',
    hosts: o.hosts, script: o.script, k6Version: o.k6Version,
    metrics: {
      dmeter_sample: { type: 'trend', values: { avg: tot.avg, min: tot.min, med: tot.med, max: tot.max, 'p(90)': tot.p90, 'p(95)': tot.p95, 'p(99)': tot.p99, count: tot.count } },
      dmeter_errors: { type: 'rate', values: { rate: tot.count ? tot.errors / tot.count : 0, passes: tot.errors, fails: tot.count - tot.errors } },
      http_reqs: { type: 'counter', values: { count: tot.count, rate: tot.rps } },
      http_req_failed: { type: 'rate', values: { rate: tot.count ? tot.errors / tot.count : 0 } },
      vus_max: { type: 'gauge', values: { value: st.vusMax, max: st.vusMax } },
    },
    thresholds: t.thresholds, checks: [], endpoints, statusCodes: Object.fromEntries(st.errorRows.map((e) => [e.code, e.count])),
    errors: st.errorRows.map((e) => ({ message: e.code, count: e.count, endpoint: e.label })), series, latencyMetric: 'dmeter_sample',
  };
}
