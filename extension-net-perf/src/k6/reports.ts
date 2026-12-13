/**
 * Reports from run records: self-contained HTML (inline CSS and SVG, no scripts, opens offline), Markdown
 * (for a pull request), JUnit XML (for CI), JSON and CSV; for one run, a batch (collection run) or a
 * comparison of two runs. Built from the compact record, so they are quick to make.
 */
import { bars, esc, fmtNum, fmtSec, lineChart, PALETTE } from './charts';
import { headline, type RunHeadline, type RunRecord } from './results';
import type { Regression } from './store';

const PHASES: [string, string][] = [
  ['http_req_blocked', 'Blocked (waiting for a connection)'], ['http_req_connecting', 'TCP connect'], ['http_req_tls_handshaking', 'TLS handshake'],
  ['http_req_sending', 'Sending'], ['http_req_waiting', 'Waiting (TTFB)'], ['http_req_receiving', 'Receiving'], ['http_req_duration', 'Request duration'],
  ['grpc_req_duration', 'gRPC request'], ['ws_connecting', 'WebSocket connect'], ['ws_session_duration', 'WebSocket session'], ['ws_ping', 'WebSocket ping'], ['ws_rtt', 'WebSocket round trip'],
  ['iteration_duration', 'Iteration'],
];

const ms = (v: number | undefined) => (v === undefined || !isFinite(v) ? '–' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ms`);
const pct = (v: number | undefined) => (v === undefined || !isFinite(v) ? '–' : `${(v * 100).toFixed(2)} %`);
const bytes = (n: number | undefined) => { if (n === undefined || !isFinite(n)) return '–'; const u = ['B', 'kB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1000 && i < 4) { n /= 1000; i++; } return `${i ? n.toFixed(1) : n} ${u[i]}`; };
const delta = (a: number, b: number, lowerIsBetter = true) => {
  if (!isFinite(a) || !isFinite(b) || a === 0) return '';
  const d = (b / a - 1) * 100;
  const bad = lowerIsBetter ? d > 0 : d < 0;
  return ` <span class="${Math.abs(d) < 5 ? 'same' : bad ? 'bad' : 'good'}">${d > 0 ? '+' : ''}${d.toFixed(1)} %</span>`;
};

const CSS = `body{font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;padding:24px;color:#1f2328;background:#fff;max-width:1100px}
@media (prefers-color-scheme:dark){body{color:#e6edf3;background:#0d1117}th,td{border-color:#30363d!important}.card{border-color:#30363d!important}}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px}.muted{opacity:.7}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin:12px 0}.card{border:1px solid #d0d7de;border-radius:6px;padding:8px 10px}
.card .l{font-size:11px;opacity:.7}.card .v{font-size:17px;font-weight:600;font-variant-numeric:tabular-nums}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #d0d7de;vertical-align:top}th{font-weight:600;font-size:12px}
.pass{color:#1a7f37;font-weight:600}.fail{color:#cf222e;font-weight:600}.bad{color:#cf222e}.good{color:#1a7f37}.same{opacity:.6}
.badge{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;font-weight:600;color:#fff}.b-passed{background:#1a7f37}.b-failed,.b-error{background:#cf222e}.b-stopped,.b-cancelled{background:#8a8a8a}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px}code{font-size:12px}`;

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}<p class="muted" style="margin-top:32px">Made with Devvy Perf (k6). Self-contained: no scripts, no network.</p></body></html>`;
}

const card = (l: string, v: string) => `<div class="card"><div class="l">${esc(l)}</div><div class="v">${v}</div></div>`;

function headCards(h: RunHeadline, r: RunRecord, base?: RunHeadline): string {
  const lat = r.metrics[r.latencyMetric]?.values ?? {};
  return `<div class="cards">${[
    card('Requests', `${fmtNum(h.requests)}`),
    card('Throughput', `${fmtNum(h.rps)} /s${base ? delta(base.rps, h.rps, false) : ''}`),
    card('p50 latency', ms(h.p50) + (base ? delta(base.p50, h.p50) : '')),
    card('p95 latency', ms(h.p95) + (base ? delta(base.p95, h.p95) : '')),
    card('p99 latency', ms(h.p99) + (base ? delta(base.p99, h.p99) : '')),
    card('Max latency', ms(h.max)),
    card('Average', ms(lat.avg)),
    card('Error rate', pct(h.errRate) + (base ? delta(Math.max(1e-9, base.errRate), Math.max(1e-9, h.errRate)) : '')),
    card('Checks passed', pct(h.checksRate)),
    card('Peak VUs', fmtNum(h.vusMax)),
    card('Iterations', fmtNum(h.iterations)),
    card('Data sent / received', `${bytes(r.metrics.data_sent?.values.count)} / ${bytes(r.metrics.data_received?.values.count)}`),
  ].join('')}</div>`;
}

export function thresholdsTable(r: RunRecord): string {
  if (!r.thresholds.length) return '<p class="muted">No thresholds.</p>';
  return `<table><thead><tr><th>Metric</th><th>Threshold</th><th>Result</th></tr></thead><tbody>${r.thresholds.map((t) => `<tr><td><code>${esc(t.metric)}</code></td><td><code>${esc(t.expr)}</code></td><td class="${t.ok === false ? 'fail' : t.ok ? 'pass' : ''}">${t.ok === false ? 'FAILED' : t.ok ? 'passed' : 'not evaluated'}</td></tr>`).join('')}</tbody></table>`;
}

export function phasesTable(r: RunRecord): string {
  const rows = PHASES.filter(([m]) => r.metrics[m]?.type === 'trend' || (r.metrics[m] && 'avg' in r.metrics[m].values));
  const custom = Object.entries(r.metrics).filter(([m, v]) => v.type === 'trend' && !PHASES.some(([p]) => p === m) && !m.includes('{'));
  const all = [...rows, ...custom.map(([m]) => [m, m] as [string, string])];
  if (!all.length) return '';
  return `<table><thead><tr><th>Phase / metric</th><th>avg</th><th>min</th><th>med</th><th>p90</th><th>p95</th><th>p99</th><th>max</th></tr></thead><tbody>${all.map(([m, label]) => {
    const v = r.metrics[m].values;
    return `<tr><td>${esc(label)} <span class="muted"><code>${esc(m)}</code></span></td>${['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'].map((k) => `<td>${ms(v[k])}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table>`;
}

export function endpointsTable(r: RunRecord): string {
  if (!r.endpoints.length) return '<p class="muted">No per-request data (imported from a summary only).</p>';
  return `<table><thead><tr><th>Request</th><th>Count</th><th>Failed</th><th>req/s</th><th>avg</th><th>med</th><th>p90</th><th>p95</th><th>p99</th><th>max</th><th>Statuses</th></tr></thead><tbody>${r.endpoints.map((e) => `<tr><td>${esc(e.method)} ${esc(e.name)}</td><td>${e.count}</td><td class="${e.failed ? 'fail' : ''}">${e.failed}</td><td>${fmtNum(e.rps)}</td>${[e.avg, e.med, e.p90, e.p95, e.p99, e.max].map((v) => `<td>${ms(v)}</td>`).join('')}<td>${esc(Object.entries(e.statuses).map(([k, n]) => `${k}×${n}`).join(' '))}</td></tr>`).join('')}</tbody></table>`;
}

export function checksTable(r: RunRecord): string {
  if (!r.checks.length) return '<p class="muted">No checks.</p>';
  return `<table><thead><tr><th>Check</th><th>Passed</th><th>Failed</th><th>Rate</th></tr></thead><tbody>${r.checks.map((c) => `<tr><td>${esc(c.name)}</td><td>${c.passes}</td><td class="${c.fails ? 'fail' : ''}">${c.fails}</td><td>${pct(c.passes / Math.max(1, c.passes + c.fails))}</td></tr>`).join('')}</tbody></table>`;
}

export function errorsTable(r: RunRecord): string {
  if (!r.errors.length) return '<p class="muted">No errors.</p>';
  return `<table><thead><tr><th>Error</th><th>Count</th><th>First seen on</th></tr></thead><tbody>${r.errors.map((e) => `<tr><td>${esc(e.message)}</td><td>${e.count}</td><td>${esc(e.endpoint)}</td></tr>`).join('')}</tbody></table>`;
}

export function runCharts(r: RunRecord, colors: Record<keyof typeof PALETTE, string> = PALETTE): string {
  const s = r.series;
  if (!s.length) return '<p class="muted">No time series (imported from a summary only).</p>';
  const pts = (f: (p: (typeof s)[number]) => number): [number, number][] => s.map((p) => [p.t, f(p)]);
  return `<div class="charts">${[
    lineChart([{ name: 'p50', color: colors.green, points: pts((p) => p.p50) }, { name: 'p95', color: colors.orange, points: pts((p) => p.p95) }, { name: 'p99', color: colors.red, points: pts((p) => p.p99) }], { title: 'Latency', unit: 'ms' }),
    lineChart([{ name: 'requests/s', color: colors.blue, points: pts((p) => p.rps) }, { name: 'VUs', color: colors.grey, points: pts((p) => p.vus), dashed: true }], { title: 'Throughput and VUs' }),
    lineChart([{ name: 'error rate %', color: colors.red, points: pts((p) => p.errRate * 100) }, { name: 'checks failed %', color: colors.yellow, points: pts((p) => (isFinite(p.checks) ? (1 - p.checks) * 100 : NaN)) }], { title: 'Errors', unit: '%' }),
    lineChart([{ name: 'sent', color: colors.purple, points: pts((p) => p.sent / 1000) }, { name: 'received', color: colors.teal, points: pts((p) => p.received / 1000) }], { title: 'Data', unit: 'kB/s' }),
  ].join('')}</div>`;
}

function statusBars(r: RunRecord): string {
  const items = Object.entries(r.statusCodes).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ label: k, value: n, color: /^2|OK|gRPC 0|101/.test(k) ? PALETTE.green : /^3/.test(k) ? PALETTE.blue : /^4/.test(k) ? PALETTE.yellow : PALETTE.red }));
  return items.length ? bars(items) : '';
}

export interface ReportContext { baseline?: RunRecord; regressions?: Regression[] }

export function runHtml(r: RunRecord, ctx: ReportContext = {}): string {
  const h = headline(r);
  const b = ctx.baseline ? headline(ctx.baseline) : undefined;
  const meta = [
    `${esc(new Date(r.at).toLocaleString())}`, `duration ${fmtSec(r.durationSec)}`, r.scenario ? `scenario <b>${esc(r.scenario)}</b>` : '', r.environment ? `environment <b>${esc(r.environment)}</b>` : '',
    r.k6Version ? `k6 ${esc(r.k6Version)}` : '', r.source !== 'local' ? `source ${esc(r.source)}` : '', r.tags.length ? `tags ${r.tags.map((t) => `<code>${esc(t)}</code>`).join(' ')}` : '',
  ].filter(Boolean).join(' · ');
  const reg = ctx.regressions?.length ? `<h2 class="fail">Regressions${ctx.baseline ? ' vs baseline' : ''}</h2><ul>${ctx.regressions.map((x) => `<li>${esc(x.message)}</li>`).join('')}</ul>` : '';
  const body = `<h1>${esc(r.name)} <span class="badge b-${r.status}">${esc(r.status)}</span></h1><div class="muted">${meta}</div>${r.notes ? `<p>${esc(r.notes)}</p>` : ''}
${reg}${headCards(h, r, b)}${b ? `<p class="muted">Compared with the baseline run of ${esc(new Date(ctx.baseline!.at).toLocaleString())}.</p>` : ''}
<h2>Thresholds</h2>${thresholdsTable(r)}<h2>Over time</h2>${runCharts(r)}<h2>Requests</h2>${endpointsTable(r)}
<h2>Status codes</h2>${statusBars(r) || '<p class="muted">None.</p>'}<h2>Timing phases</h2>${phasesTable(r)}<h2>Checks</h2>${checksTable(r)}<h2>Errors</h2>${errorsTable(r)}
${r.hosts?.length ? `<h2>Environment</h2><p>Hosts: ${r.hosts.map((x) => `<code>${esc(x)}</code>`).join(', ')}${r.script ? ` · script <code>${esc(r.script)}</code>` : ''}</p>` : ''}`;
  return page(`${r.name}: ${r.status}`, body);
}

/** Two runs side by side (A is the reference). */
export function compareHtml(a: RunRecord, b: RunRecord): string {
  const ha = headline(a), hb = headline(b);
  const row = (label: string, x: number, y: number, f: (v: number) => string, lower = true) => `<tr><td>${esc(label)}</td><td>${f(x)}</td><td>${f(y)}${delta(x, y, lower)}</td></tr>`;
  const metrics = `<table><thead><tr><th></th><th>A: ${esc(a.name)} (${esc(new Date(a.at).toLocaleString())})</th><th>B: ${esc(b.name)} (${esc(new Date(b.at).toLocaleString())})</th></tr></thead><tbody>
${row('Requests', ha.requests, hb.requests, (v) => fmtNum(v), false)}${row('Throughput (req/s)', ha.rps, hb.rps, (v) => fmtNum(v), false)}${row('p50', ha.p50, hb.p50, ms)}${row('p95', ha.p95, hb.p95, ms)}${row('p99', ha.p99, hb.p99, ms)}${row('max', ha.max, hb.max, ms)}
${row('Error rate', ha.errRate, hb.errRate, pct)}${row('Checks passed', ha.checksRate, hb.checksRate, pct, false)}${row('Peak VUs', ha.vusMax, hb.vusMax, (v) => fmtNum(v), false)}
<tr><td>Status</td><td>${esc(a.status)}</td><td>${esc(b.status)}</td></tr></tbody></table>`;
  const names = [...new Set([...a.endpoints.map((e) => e.key), ...b.endpoints.map((e) => e.key)])];
  const eps = names.length ? `<table><thead><tr><th>Request</th><th>p95 A</th><th>p95 B</th><th>req/s A</th><th>req/s B</th><th>failed A</th><th>failed B</th></tr></thead><tbody>${names.map((k) => {
    const x = a.endpoints.find((e) => e.key === k), y = b.endpoints.find((e) => e.key === k);
    return `<tr><td>${esc((x ?? y)!.method)} ${esc((x ?? y)!.name)}</td><td>${ms(x?.p95)}</td><td>${ms(y?.p95)}${x && y ? delta(x.p95, y.p95) : ''}</td><td>${fmtNum(x?.rps ?? NaN)}</td><td>${fmtNum(y?.rps ?? NaN)}</td><td>${x?.failed ?? '–'}</td><td>${y?.failed ?? '–'}</td></tr>`;
  }).join('')}</tbody></table>` : '';
  const charts = a.series.length && b.series.length ? `<div class="charts">${lineChart([{ name: 'A p95', color: PALETTE.grey, points: a.series.map((p) => [p.t, p.p95]), dashed: true }, { name: 'B p95', color: PALETTE.orange, points: b.series.map((p) => [p.t, p.p95]) }], { title: 'p95 latency', unit: 'ms' })}${lineChart([{ name: 'A req/s', color: PALETTE.grey, points: a.series.map((p) => [p.t, p.rps]), dashed: true }, { name: 'B req/s', color: PALETTE.blue, points: b.series.map((p) => [p.t, p.rps]) }], { title: 'Throughput' })}</div>` : '';
  return page(`Compare: ${a.name} vs ${b.name}`, `<h1>Comparison</h1>${metrics}<h2>Over time</h2>${charts}<h2>Requests</h2>${eps}<h2>Thresholds</h2><h3>A</h3>${thresholdsTable(a)}<h3>B</h3>${thresholdsTable(b)}`);
}

/** A collection (batch) run: one row per test, then each run's summary. */
export function batchHtml(title: string, runs: RunRecord[]): string {
  const passed = runs.filter((r) => r.status === 'passed').length;
  const rows = runs.map((r) => { const h = headline(r); return `<tr><td>${esc(r.name)}</td><td>${esc(r.scenario ?? '')}</td><td><span class="badge b-${r.status}">${esc(r.status)}</span></td><td>${fmtNum(h.requests)}</td><td>${fmtNum(h.rps)}</td><td>${ms(h.p95)}</td><td>${ms(h.p99)}</td><td>${pct(h.errRate)}</td><td>${r.thresholds.filter((t) => t.ok === false).length}</td><td>${fmtSec(r.durationSec)}</td></tr>`; }).join('');
  const label = (r: RunRecord) => `${r.name}${r.scenario ? ` (${r.scenario})` : ''}`;
  const color = (r: RunRecord) => (r.status === 'passed' ? PALETTE.green : r.status === 'failed' || r.status === 'error' ? PALETTE.red : PALETTE.grey);
  const overview = runs.length ? `<div class="charts"><div><h3>p95 latency by test</h3>${bars(runs.map((r) => ({ label: label(r), value: headline(r).p95, color: color(r) })), { unit: ' ms' })}</div><div><h3>Throughput by test</h3>${bars(runs.map((r) => ({ label: label(r), value: headline(r).rps, color: PALETTE.blue })), { unit: '/s' })}</div></div>` : '';
  const detail = runs.map((r) => `<h2>${esc(r.name)} <span class="badge b-${r.status}">${esc(r.status)}</span></h2>${headCards(headline(r), r)}${thresholdsTable(r)}${r.series.length ? runCharts(r) : ''}${endpointsTable(r)}${r.errors.length ? errorsTable(r) : ''}`).join('');
  return page(title, `<h1>${esc(title)}</h1><p>${passed} of ${runs.length} passed.</p>${overview}<table><thead><tr><th>Test</th><th>Scenario</th><th>Status</th><th>Requests</th><th>req/s</th><th>p95</th><th>p99</th><th>Errors</th><th>Thresholds failed</th><th>Duration</th></tr></thead><tbody>${rows}</tbody></table>${detail}`);
}

/* ---------- Markdown ---------- */

export function runMarkdown(runs: RunRecord[], ctx: Map<string, ReportContext> = new Map()): string {
  const icon = (s: string) => (s === 'passed' ? '✅' : s === 'failed' || s === 'error' ? '❌' : '⏹️');
  const lines = ['### Performance results', '', '| | Test | Scenario | req/s | p95 | p99 | Errors | Checks | Thresholds |', '|---|---|---|---:|---:|---:|---:|---:|---|'];
  for (const r of runs) {
    const h = headline(r);
    const failed = r.thresholds.filter((t) => t.ok === false);
    lines.push(`| ${icon(r.status)} | ${r.name.replace(/\|/g, '\\|')} | ${r.scenario ?? ''} | ${fmtNum(h.rps)} | ${ms(h.p95)} | ${ms(h.p99)} | ${pct(h.errRate)} | ${pct(h.checksRate)} | ${failed.length ? failed.map((t) => `\`${t.metric} ${t.expr}\``).join(', ') : r.thresholds.length ? 'all passed' : '–'} |`);
  }
  const regs = runs.flatMap((r) => (ctx.get(r.id)?.regressions ?? []).map((g) => `- **${r.name}**: ${g.message}`));
  if (regs.length) lines.push('', '**Regressions**', '', ...regs);
  lines.push('', `<sub>k6 ${runs[0]?.k6Version ?? ''} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · Devvy Perf</sub>`);
  return lines.join('\n') + '\n';
}

/* ---------- JUnit ---------- */

const xml = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!)).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

/** JUnit XML: a test suite per run, a test case per threshold (and one for the run itself). */
export function junitXml(runs: RunRecord[], name = 'Devvy Perf'): string {
  let tests = 0, failures = 0, errors = 0;
  const suites = runs.map((r) => {
    const cases: string[] = [];
    const runCase = r.status === 'error' ? `<error message="${xml(`k6 exited with code ${r.exitCode}`)}">${xml(r.log?.slice(-2000) ?? '')}</error>` : r.status === 'stopped' || r.status === 'cancelled' ? '<skipped/>' : '';
    cases.push(`    <testcase classname="${xml(r.name)}" name="run" time="${r.durationSec}">${runCase}</testcase>`);
    if (r.status === 'error') errors++;
    for (const t of r.thresholds) {
      const fail = t.ok === false;
      if (fail) failures++;
      const v = r.metrics[t.metric]?.values ?? {};
      cases.push(`    <testcase classname="${xml(r.name)}" name="${xml(`${t.metric}: ${t.expr}`)}" time="0">${fail ? `<failure message="${xml(`${t.metric} ${t.expr} crossed`)}">${xml(JSON.stringify(v))}</failure>` : ''}</testcase>`);
    }
    for (const c of r.checks.filter((x) => x.fails)) cases.push(`    <testcase classname="${xml(r.name)}" name="${xml(`check: ${c.name}`)}" time="0"><system-out>${xml(`${c.fails} of ${c.passes + c.fails} failed`)}</system-out></testcase>`);
    tests += cases.length;
    const f = r.thresholds.filter((t) => t.ok === false).length;
    return `  <testsuite name="${xml(`${r.name}${r.scenario ? ` (${r.scenario})` : ''}`)}" tests="${cases.length}" failures="${f}" errors="${r.status === 'error' ? 1 : 0}" time="${r.durationSec}" timestamp="${xml(r.at.slice(0, 19))}">\n${cases.join('\n')}\n  </testsuite>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="${xml(name)}" tests="${tests}" failures="${failures}" errors="${errors}">\n${suites.join('\n')}\n</testsuites>\n`;
}
