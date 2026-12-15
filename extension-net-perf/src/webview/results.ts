/**
 * Results views shared by the Dmeter pages (Test Plan, Run): the Summary and Aggregate tables, pass/fail
 * criteria, errors, charts, the View Results Tree, and the base styles. Plain functions of a session tick.
 */
import type { LabelRow } from '../core/run/planStats';
import type { RecordedSample, SessionTick } from '../core/run/session';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const fmt = (v: number, d = 1) => (Number.isFinite(v) ? (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(d)) : '-');

export const rowCells = (r: LabelRow, agg: boolean) => agg
  ? `<td>${esc(r.label)}</td><td>${r.count}</td><td>${fmt(r.avg)}</td><td>${fmt(r.med)}</td><td>${fmt(r.p90)}</td><td>${fmt(r.p95)}</td><td>${fmt(r.p99)}</td><td>${fmt(r.min)}</td><td>${fmt(r.max)}</td><td>${r.errPct.toFixed(2)} %</td><td>${fmt(r.rps)}</td><td>${fmt(r.recvKBs)}</td><td>${fmt(r.sentKBs)}</td>`
  : `<td>${esc(r.label)}</td><td>${r.count}</td><td>${fmt(r.avg)}</td><td>${fmt(r.min)}</td><td>${fmt(r.max)}</td><td>${fmt(r.std)}</td><td>${r.errPct.toFixed(2)} %</td><td>${fmt(r.rps)}</td><td>${fmt(r.recvKBs)}</td><td>${fmt(r.sentKBs)}</td><td>${fmt(r.avgBytes, 0)}</td>`;
export function table(t: SessionTick | null, agg: boolean, empty = 'Start the plan to see live results.', rows?: LabelRow[]): string {
  if (!t) return `<p class="muted">${esc(empty)}</p>`;
  const head = agg ? ['Label', '# Samples', 'Average', 'Median', '90% Line', '95% Line', '99% Line', 'Min', 'Max', 'Error %', 'Throughput/s', 'Received KB/s', 'Sent KB/s'] : ['Label', '# Samples', 'Average', 'Min', 'Max', 'Std. Dev.', 'Error %', 'Throughput/s', 'Received KB/s', 'Sent KB/s', 'Avg. Bytes'];
  const thr = t.thresholds.length ? `<h3>Pass/fail criteria</h3>${t.thresholds.map((x) => `<div class="${x.ok === false ? 'bad' : 'good'}">${x.ok === false ? '✗' : x.ok ? '✓' : '–'} <code>${esc(x.metric)}</code> ${esc(x.expr)}</div>`).join('')}` : '';
  const errs = t.stats.errorRows.length ? `<h3>Errors</h3><table class="grid"><tr><th>Label</th><th>Code</th><th>Count</th></tr>${t.stats.errorRows.map((e) => `<tr><td>${esc(e.label)}</td><td>${esc(e.code)}</td><td>${e.count}</td></tr>`).join('')}</table>` : '';
  return `${t.message ? `<p class="${t.state === 'error' || t.state === 'failed' ? 'bad' : 'muted'}" style="white-space:pre-wrap">${esc(t.message)}</p>` : ''}
    <table class="grid"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${(rows ?? t.stats.rows).map((r) => `<tr class="${r.kind === 'tx' ? 'tx' : ''}">${rowCells(r, agg)}</tr>`).join('')}<tr class="total">${rowCells(t.stats.total, agg)}</tr></tbody></table>${thr}${errs}
    ${t.state && ['passed', 'failed', 'stopped', 'error', 'interrupted'].includes(t.state) ? `<p><button data-a="report">Save the HTML report…</button></p>` : ''}`;
}
export function line(xs: number[], ys: (number | null)[], w: number, h: number, maxY: number, cls: string) {
  const mx = Math.max(1, xs[xs.length - 1] ?? 1);
  const pts = ys.map((y, i) => (y === null || !Number.isFinite(y) ? null : `${((xs[i] / mx) * w).toFixed(1)},${(h - (y / (maxY || 1)) * h).toFixed(1)}`)).filter(Boolean);
  // A single point (a step that ran within one time bucket) is drawn as a short dash, not left invisible.
  if (pts.length === 1) { const [x, y] = (pts[0] as string).split(',').map(Number); return `<polyline class="${cls}" fill="none" points="${Math.max(0, x - 6)},${y} ${Math.min(w, x + 6)},${y}"/>`; }
  return `<polyline class="${cls}" fill="none" points="${pts.join(' ')}"/>`;
}
export function chart(t: SessionTick, title: string, series: { name: string; ys: (number | null)[]; cls: string }[]) {
  const xs = t.stats.series.t;
  const max = Math.max(1, ...series.flatMap((s) => s.ys.filter((y): y is number => y !== null && Number.isFinite(y))));
  return `<figure class="chart"><figcaption>${esc(title)} <span class="muted small">max ${fmt(max)}</span> ${series.map((s) => `<span class="lg ${s.cls}">${esc(s.name)}</span>`).join(' ')}</figcaption>
    <svg viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label="${esc(title)}">${series.map((s) => line(xs, s.ys, 600, 120, max, s.cls)).join('')}</svg></figure>`;
}
export function charts(t: SessionTick | null): string {
  if (!t || !t.stats.series.t.length) return '<p class="muted">Charts appear once results come in.</p>';
  const s = t.stats.series;
  return chart(t, 'Active threads', [{ name: 'threads', ys: s.vus, cls: 'c1' }]) + chart(t, 'Throughput (samples/s)', [{ name: 'all', ys: s.rps, cls: 'c2' }, ...Object.entries(s.labels).slice(0, 4).map(([l, v], i) => ({ name: l, ys: v.rps, cls: `c${3 + i}` }))])
    + chart(t, 'Response time (ms)', [{ name: 'average', ys: s.avg, cls: 'c1' }, { name: '95th pct', ys: s.p95, cls: 'c4' }]) + chart(t, 'Errors (%)', [{ name: 'errors', ys: s.errPct, cls: 'c5' }]);
}
export function resultsTree(t: SessionTick | null, d: RecordedSample | null): string {
  if (!t) return '<p class="muted">Add a View Results Tree listener to record samples (kept in memory up to a fixed number and size).</p>';
  const detail = d ? `<h3>${esc(d.label)} <span class="${d.ok ? 'good' : 'bad'}">${d.ok ? 'OK' : 'FAILED'}</span> ${esc(d.code)} · ${d.time} ms${d.source !== 'local' ? ` · ${esc(d.source)}` : ''}</h3>
    ${d.message ? `<p class="bad">${esc(d.message)}</p>` : ''}${d.url ? `<p><code>${esc(d.method ?? '')} ${esc(d.url)}</code></p>` : ''}
    ${(d.assertions ?? []).map((a) => `<div class="${a.failure ? 'bad' : 'good'}">${a.failure ? '✗' : '✓'} ${esc(a.name)} ${esc(a.message)}</div>`).join('')}
    <h3>Request</h3><pre>${esc(JSON.stringify(d.reqHeaders ?? {}, null, 1))}\n\n${esc(d.reqBody ?? '')}</pre><h3>Response</h3><pre>${esc(JSON.stringify(d.resHeaders ?? {}, null, 1))}\n\n${esc(d.body ?? '')}</pre>
    ${d.vars ? `<h3>Variables</h3><pre>${esc(JSON.stringify(d.vars, null, 1))}</pre>` : ''}` : '<p class="muted">Pick a sample.</p>';
  return `<div class="split"><div class="samples">${t.samplesDropped ? `<p class="bad small">Recording stopped: ${esc(t.samplesDropped)}.</p>` : ''}${t.samples.map((x) => `<div class="smp${d?.id === x.id ? ' sel' : ''}" data-sample="${x.id}"><span class="${x.ok ? 'good' : 'bad'}">${x.ok ? '✓' : '✗'}</span> ${esc(x.label)} <span class="muted small">${esc(x.code)} ${x.time} ms</span></div>`).join('') || '<p class="muted">No samples recorded (add a View Results Tree listener).</p>'}</div><div class="detail">${detail}</div></div>`;
}


export const BASE_CSS = `body{font:13px var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0}
header.bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;border-bottom:1px solid var(--vscode-panel-border);position:sticky;top:0;background:var(--vscode-editor-background);z-index:3}
.sep{width:1px;height:18px;background:var(--vscode-panel-border)}.grow{flex:1}.state{font-size:12px}.state.failed,.state.error,.bad{color:var(--vscode-errorForeground)}.good{color:var(--vscode-testing-iconPassed,#3a3)}.warn{color:var(--vscode-editorWarning-foreground)}
button{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);border:0;border-radius:2px;padding:3px 9px;cursor:pointer;font:inherit}button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}button.danger{color:var(--vscode-errorForeground)}button.link{background:none;color:var(--vscode-textLink-foreground);padding:0 3px}button:disabled{opacity:.5;cursor:default}
input,select,textarea{background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,var(--vscode-panel-border));font:12px var(--vscode-editor-font-family);padding:3px 5px;box-sizing:border-box}
.body{display:grid;grid-template-columns:minmax(240px,32%) 1fr;height:calc(100vh - 42px)}
.tree{border-right:1px solid var(--vscode-panel-border);overflow:auto;padding:4px}.tree .row{display:flex;flex-wrap:wrap;gap:3px;margin-bottom:4px}
.node{display:flex;gap:4px;align-items:center;padding:2px 4px;cursor:pointer;white-space:nowrap;border:1px solid transparent}.node.sel{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}.node.off .nm{opacity:.5;text-decoration:line-through}.node.drop{border-color:var(--vscode-focusBorder)}
.tw{width:10px;display:inline-block}.ic{width:16px;text-align:center}.tag{font-size:10px;border:1px solid var(--vscode-panel-border);border-radius:6px;padding:0 4px;margin-left:4px;opacity:.8}
.mainwrap{display:flex;flex-direction:column;min-width:0}.tabs{display:flex;flex-wrap:wrap;border-bottom:1px solid var(--vscode-panel-border)}.tabs button{background:none;border-bottom:2px solid transparent;border-radius:0;opacity:.75;color:var(--vscode-foreground)}.tabs button[aria-selected=true]{border-bottom-color:var(--vscode-focusBorder);opacity:1}
.main{overflow:auto;padding:8px 14px;flex:1}.fl{display:block;margin:8px 0 2px;font-size:12px;opacity:.85}.fl.chk{opacity:1}.main input:not([type=checkbox]),.main select{min-width:240px;max-width:100%}.hint{font-size:11px;opacity:.7;margin:2px 0}
textarea{width:100%;min-height:60px}textarea.code{min-height:140px;font-family:var(--vscode-editor-font-family)}textarea.big{min-height:calc(100vh - 160px);white-space:pre}
table.kv td input{min-width:0;width:100%}table.kv,table.grid{border-collapse:collapse;width:100%;font-size:12px}table.grid th,table.grid td{border-bottom:1px solid var(--vscode-panel-border);padding:3px 6px;text-align:right}table.grid th:first-child,table.grid td:first-child{text-align:left}tr.total{font-weight:600}tr.tx td:first-child{font-style:italic}
.chart{margin:8px 0}.chart svg{width:100%;height:120px;border:1px solid var(--vscode-panel-border)}.chart polyline{stroke-width:1.5;vector-effect:non-scaling-stroke}.c1{stroke:#3b82f6;color:#3b82f6}.c2{stroke:#16a34a;color:#16a34a}.c3{stroke:#a855f7;color:#a855f7}.c4{stroke:#f59e0b;color:#f59e0b}.c5{stroke:#ef4444;color:#ef4444}.c6{stroke:#06b6d4;color:#06b6d4}.lg{font-size:11px;margin-left:6px}
.split{display:grid;grid-template-columns:minmax(200px,35%) 1fr;gap:8px}.samples{max-height:calc(100vh - 120px);overflow:auto}.smp{padding:2px 4px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.smp.sel{background:var(--vscode-list-activeSelectionBackground)}pre{white-space:pre-wrap;word-break:break-all;font-size:12px;background:var(--vscode-textCodeBlock-background);padding:6px;max-height:40vh;overflow:auto}pre.log{max-height:none}
.card{border:1px solid var(--vscode-panel-border);border-radius:4px;padding:6px 8px;margin:6px 0}.card .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:6px}.grid2 label{display:flex;flex-direction:column;font-size:12px}.muted{opacity:.7}.small{font-size:11px}
#toast{position:fixed;bottom:12px;right:12px;padding:8px 12px;border-radius:4px;background:var(--vscode-notifications-background);color:var(--vscode-notifications-foreground);border:1px solid var(--vscode-panel-border);max-width:60%;z-index:9}#toast.error{border-color:var(--vscode-errorForeground)}`;
