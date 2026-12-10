/**
 * The Net Perf webview: speed test (gauge, graph, result card, history) and HTTP timing (statistics,
 * waterfall, runs). Plain DOM; every network request is made by the extension host, never here.
 */
import { fmtMs, MEASURES, phasesOf, runFailed, runUrl, summarize, waterfallSvg, type CurlRun } from '../../../studio/src/tools/network/_curlTiming';
import { bloatGrade, drawSummary, fmtMbps, gaugeSvg, historyCsv, speedChartSvg, summaryText, type Progress, type SpeedResult } from '../../../studio/src/tools/network/_speed';
import type { FromWebview, ToWebview, View } from '../protocol';

declare function acquireVsCodeApi(): { postMessage(m: FromWebview): void };
const vscode = acquireVsCodeApi();
const post = (m: FromWebview) => vscode.postMessage(m);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const ms = (v: number) => (isFinite(v) ? `${v < 10 ? v.toFixed(1) : v.toFixed(0)} ms` : '–');

let history: SpeedResult[] = [];
let result: SpeedResult | null = null;
let running = false, timing = false;
let lastRuns: CurlRun[] = [];

function show(view: View) {
  for (const v of ['speed', 'timing'] as View[]) {
    $(`tab-${v}`).setAttribute('aria-selected', String(v === view));
    $(`view-${v}`).hidden = v !== view;
  }
}

/* ---------- speed test ---------- */

function stat(label: string, value: string, hint = '') {
  return `<div class="stat" title="${esc(hint)}"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div></div>`;
}

function renderSpeed(p: Progress | null) {
  const live = p && p.phase !== 'done';
  const r = result;
  const value = live ? (p.phase === 'latency' ? undefined : p.mbps) : r?.downloadMbps;
  const label = live ? { latency: 'Measuring latency', download: 'Download', upload: 'Upload', done: 'Done' }[p.phase] : r ? 'Download' : 'Ready';
  $('gauge').innerHTML = gaugeSvg(value, label, p?.phase === 'upload' ? '#f47230' : '#3794ff');
  const loaded = r ? Math.max(r.loadedDown.median || 0, r.loadedUp.median || 0) : NaN;
  const b = r ? bloatGrade(r.idle.median, loaded) : null;
  $('stats').innerHTML = [
    stat('Download', r ? `${fmtMbps(r.downloadMbps)} Mbit/s` : '–', '90th percentile of 1-second windows after the warm-up'),
    stat('Upload', r ? (isFinite(r.uploadMbps) ? `${fmtMbps(r.uploadMbps)} Mbit/s` : 'skipped') : '–'),
    stat('Latency (idle)', r ? ms(r.idle.median) : live && p.pingMs !== undefined ? ms(p.pingMs) : '–'),
    stat('Jitter', r ? ms(r.idle.jitter) : '–', 'Mean |difference| between consecutive idle requests'),
    stat('Under load (down / up)', r ? `${ms(r.loadedDown.median)} / ${ms(r.loadedUp.median)}` : '–'),
    stat('Bufferbloat', b ? `${b.grade} (+${ms(b.addedMs)})` : '–', 'A+ under 5 ms added, A under 30, B under 60, C under 200, D under 400'),
    stat('Failed requests', r ? `${r.lossPct.toFixed(1)} %` : '–', 'Small requests that failed or timed out: a rough sign of loss'),
    stat('Data used', r ? `${((r.bytesDown + r.bytesUp) / 1e6).toFixed(0)} MB` : '–'),
  ].join('');
  $('bar').hidden = !live;
  if (live) $('bar-fill').style.width = `${Math.round(p.done * 100)}%`;
  const src = r ?? p;
  $('chart').innerHTML = src && (src.down.length || src.pings.length) ? speedChartSvg(src) : '';
  $('result-actions').hidden = !r;
  $('start').textContent = running ? 'Stop' : r ? 'Test again' : 'Start';
}

function renderHistory() {
  $('history-count').textContent = String(history.length);
  $('history').innerHTML = history.length
    ? `<table><thead><tr><th>When</th><th>Download</th><th>Upload</th><th>Idle</th><th>Loaded</th><th>Server</th></tr></thead><tbody>${history.slice(0, 50).map((r) =>
      `<tr><td>${esc(new Date(r.at).toLocaleString())}</td><td>${fmtMbps(r.downloadMbps)}</td><td>${fmtMbps(r.uploadMbps)}</td><td>${ms(r.idle.median)}</td><td>${ms(Math.max(r.loadedDown.median || 0, r.loadedUp.median || 0))}</td><td>${esc(r.server)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">No tests yet.</p>';
}

$('start').addEventListener('click', () => {
  if (running) { post({ type: 'speed:stop' }); return; }
  running = true; result = null; $('speed-error').hidden = true;
  renderSpeed({ phase: 'latency', done: 0, down: [], up: [], pings: [] });
  post({ type: 'speed:start' });
});
$('copy').addEventListener('click', () => { if (result) post({ type: 'copy', text: summaryText(result) }); });
$('png').addEventListener('click', () => {
  if (!result) return;
  const c = document.createElement('canvas');
  c.width = 800; c.height = 420;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  drawSummary(ctx, result);
  post({ type: 'savePng', dataUrl: c.toDataURL('image/png'), name: `speed-test-${result.at.slice(0, 16).replace(/[:T]/g, '-')}.png` });
});
$('csv').addEventListener('click', () => post({ type: 'saveText', text: historyCsv(history), name: 'speed-tests.csv' }));
$('clear').addEventListener('click', () => post({ type: 'clearHistory' }));
$('settings').addEventListener('click', () => post({ type: 'settings' }));

/* ---------- HTTP timing ---------- */

function runTiming() {
  if (timing) { post({ type: 'timing:stop' }); return; }
  const urls = $<HTMLTextAreaElement>('urls').value.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  if (!urls.length) return;
  timing = true;
  $('timing-error').hidden = true;
  $('run').textContent = 'Stop';
  $('timing-status').textContent = 'Starting…';
  post({ type: 'timing:run', urls, repeats: Number($<HTMLInputElement>('repeats').value) || 10 });
}

function renderTiming(runs: CurlRun[], engine: string) {
  lastRuns = runs;
  const groups = summarize(runs);
  const ok = groups.filter((g) => g.phases.length);
  const n = (v: number) => (isFinite(v) ? fmtMs(v) : '–');
  $('timing-summary').innerHTML = groups.map((g) => `<div class="stat wide"><div class="label">${esc(g.url)}</div><div class="value">${g.phases.length ? `${n(g.stats.total.median)} total · ${n(g.stats.ttfb.median)} to first byte` : 'every run failed'}</div><div class="label">${g.phases.length} runs · jitter ${n(g.stats.total.jitter)} · σ ${n(g.stats.total.stddev)}${g.failed ? ` · ${g.failed} failed: ${esc(String(g.runs.find(runFailed)?.errormsg ?? 'no response'))}` : ''}</div></div>`).join('')
    + `<p class="muted">Measured with ${esc(engine)}. Each run opens a new connection.</p>`;
  $('waterfall').innerHTML = ok.length ? waterfallSvg(ok.map((g) => ({ label: g.url, phases: g.median }))) : '';
  const many = ok.length > 1;
  $('timing-stats').innerHTML = ok.length ? `<table><thead><tr>${many ? '<th>URL</th>' : ''}<th>Measure</th><th>Min</th><th>Avg</th><th>Median</th><th>p95</th><th>Max</th><th>Std dev</th><th>Jitter</th></tr></thead><tbody>${ok.flatMap((g) => MEASURES.map((m) => {
    const s = g.stats[m.id];
    return `<tr>${many ? `<td>${esc(g.url)}</td>` : ''}<td>${m.name}</td>${[s.min, s.avg, s.median, s.p95, s.max, s.stddev, s.jitter].map((v) => `<td>${n(v)}</td>`).join('')}</tr>`;
  })).join('')}</tbody></table>` : '';
  $('timing-runs').innerHTML = `<table><thead><tr><th>#</th><th>URL</th><th>Code</th><th>HTTP</th><th>IP</th><th>DNS</th><th>Connect</th><th>TLS</th><th>TTFB</th><th>Total</th></tr></thead><tbody>${runs.map((r, i) => {
    const p = phasesOf(r);
    return `<tr${runFailed(r) ? ' class="bad"' : ''}><td>${i + 1}</td><td>${esc(runUrl(r))}</td><td>${esc(String(r.http_code ?? ''))}</td><td>${esc(String(r.http_version ?? ''))}</td><td>${esc(String(r.remote_ip ?? ''))}</td><td>${n(p.dns)}</td><td>${n(p.connect)}</td><td>${n(p.tls)}</td><td>${n(p.ttfb)}</td><td>${n(p.total)}</td></tr>`;
  }).join('')}</tbody></table>`;
  $('timing-actions').hidden = !runs.length;
}

$('run').addEventListener('click', runTiming);
$('timing-csv').addEventListener('click', () => {
  const cols = ['run', 'url', ...new Set(lastRuns.flatMap((r) => Object.keys(r)))].filter((c, i, a) => a.indexOf(c) === i);
  const cell = (v: unknown) => { const s = v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  post({ type: 'saveText', name: 'http-timing.csv', text: [cols.join(','), ...lastRuns.map((r, i) => cols.map((c) => cell(c === 'run' ? i + 1 : c === 'url' ? runUrl(r) : r[c])).join(','))].join('\n') });
});
for (const v of ['speed', 'timing'] as View[]) $(`tab-${v}`).addEventListener('click', () => show(v));

/* ---------- messages ---------- */

window.addEventListener('message', (ev: MessageEvent<ToWebview>) => {
  const m = ev.data;
  switch (m.type) {
    case 'init':
    case 'show':
      if (m.type === 'init') { history = m.history; $('server').textContent = m.server; $<HTMLInputElement>('repeats').value = String(m.repeats); renderHistory(); renderSpeed(null); }
      if (m.urls?.length) $<HTMLTextAreaElement>('urls').value = m.urls.join('\n');
      show(m.view);
      if (m.autoRun === 'speed' && !running) $('start').click();
      if (m.autoRun === 'timing' && !timing) runTiming();
      break;
    case 'speed:progress': renderSpeed(m.p); break;
    case 'speed:done': running = false; result = m.result; history = m.history; renderSpeed(null); renderHistory(); break;
    case 'speed:error':
      running = false; renderSpeed(null);
      if (m.message) { $('speed-error').textContent = m.message; $('speed-error').hidden = false; }
      break;
    case 'history': history = m.history; renderHistory(); break;
    case 'timing:progress': $('timing-status').textContent = `Run ${m.done} of ${m.total}…`; break;
    case 'timing:done': timing = false; $('run').textContent = 'Run'; $('timing-status').textContent = ''; renderTiming(m.runs, m.engine); break;
    case 'timing:error': timing = false; $('run').textContent = 'Run'; $('timing-status').textContent = ''; if (m.message) { $('timing-error').textContent = m.message; $('timing-error').hidden = false; } break;
  }
});
post({ type: 'ready' });
