/**
 * The network panel's webview: speed test (gauge, graph, result card, history) and HTTP timing (statistics,
 * waterfall, runs). Plain DOM; every network request is made by the extension host, never here.
 */
import { fmtMs, MEASURES, phasesOf, runFailed, runUrl, summarize, waterfallSvg, type CurlRun } from '../../../studio/src/tools/network/_curlTiming';
import { bloatGrade, drawSummary, fmtMbps, gaugeSvg, historyCsv, speedChartSvg, summaryText, type Progress, type SpeedResult } from '../../../studio/src/tools/network/_speed';
import type { FromWebview, NetTool, ToWebview, View } from '../protocol';
import { bars, lineChart } from '../core/k6/charts';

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
const VIEWS: View[] = ['speed', 'timing', 'dns', 'tcp', 'tls', 'ws', 'grpc', 'throughput'];
const TOOLS: NetTool[] = ['dns', 'tcp', 'tls', 'ws', 'grpc', 'throughput'];
const busy = new Set<NetTool>();

function show(view: View) {
  for (const v of VIEWS) {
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
  $('timing-compare').innerHTML = ok.length > 1
    ? `<h3>Side by side (median)</h3>${bars(ok.map((g) => ({ label: `${g.url} total`, value: g.stats.total.median, color: 'var(--vscode-charts-blue)' })).concat(ok.map((g) => ({ label: `${g.url} TTFB`, value: g.stats.ttfb.median, color: 'var(--vscode-charts-orange)' }))), { unit: ' ms' })}`
    : '';
}

$('run').addEventListener('click', runTiming);
$('timing-load').addEventListener('click', () => { const u = lastRuns[0] ? runUrl(lastRuns[0]) : ''; post({ type: 'loadTest', url: u }); });

/* ---------- DNS, TCP, TLS, WebSocket, gRPC, throughput ---------- */

type FS = { n: number; min: number; avg: number; median: number; p95: number; p99: number; max: number; stddev: number; jitter: number; failed: number; lossPct: number };
const val = (id: string) => ($(id) as HTMLInputElement).value;
const list = (id: string) => val(id).split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
function statsRow(label: string, st: FS, extra = '') {
  return `<tr><td>${esc(label)}</td><td>${st.n}</td>${[st.min, st.avg, st.median, st.p95, st.p99, st.max, st.stddev, st.jitter].map((v) => `<td>${ms(v)}</td>`).join('')}<td class="${st.failed ? 'bad' : ''}">${st.failed ? `${st.lossPct.toFixed(1)} %` : '0'}</td>${extra}</tr>`;
}
const STATS_HEAD = '<th>n</th><th>Min</th><th>Avg</th><th>Median</th><th>p95</th><th>p99</th><th>Max</th><th>Std dev</th><th>Jitter</th><th>Lost</th>';
function samplesChart(series: { name: string; samples: number[] }[]) {
  const colors = ['var(--vscode-charts-blue)', 'var(--vscode-charts-orange)', 'var(--vscode-charts-green)', 'var(--vscode-charts-purple)', 'var(--vscode-charts-red)', 'var(--vscode-charts-yellow)'];
  const lines = series.filter((x) => x.samples.length > 1).map((x, i) => ({ name: x.name.length > 40 ? x.name.slice(0, 39) + '…' : x.name, color: colors[i % colors.length], points: x.samples.map((v, k) => [k + 1, v] as [number, number]) }));
  return lines.length ? lineChart(lines, { title: 'Each attempt', unit: 'ms (x: attempt number)' }).replace(/>(\d+)s</g, '>$1<') : '';
}

function params(tool: NetTool): Record<string, unknown> {
  switch (tool) {
    case 'dns': return { name: val('dns-name'), repeats: Number(val('dns-repeats')), family: Number(val('dns-family')), resolvers: list('dns-resolvers').filter((x) => !x.startsWith('#')) };
    case 'tcp': return { targets: val('tcp-targets'), repeats: Number(val('tcp-repeats')), timeoutMs: Number(val('tcp-timeoutMs')) };
    case 'tls': return { target: val('tls-target'), servername: val('tls-servername'), repeats: Number(val('tls-repeats')) };
    case 'ws': return { url: val('ws-url'), mode: val('ws-mode'), message: val('ws-message'), repeats: Number(val('ws-repeats')) };
    case 'grpc': return { address: val('grpc-address'), plaintext: ($('grpc-plaintext') as HTMLInputElement).checked, mode: val('grpc-mode'), repeats: Number(val('grpc-repeats')), method: val('grpc-method'), protoFiles: list('grpc-protoFiles'), importPaths: list('grpc-importPaths'), message: val('grpc-message') };
    case 'throughput': return { urls: val('throughput-urls'), direction: val('throughput-direction'), streams: Number(val('throughput-streams')), uploadMB: Number(val('throughput-uploadMB')), maxSeconds: Number(val('throughput-maxSeconds')) };
  }
}

function runTool(tool: NetTool) {
  if (busy.has(tool)) { post({ type: 'net:stop', tool }); return; }
  busy.add(tool);
  $(`${tool}-error`).hidden = true;
  $(`${tool}-run`).textContent = 'Stop';
  $(`${tool}-status`).textContent = 'Starting…';
  post({ type: 'net:run', tool, params: params(tool) });
}
for (const t of TOOLS) $(`${t}-run`).addEventListener('click', () => runTool(t));

function renderTool(tool: NetTool, r: any) {
  const out = $(`${tool}-out`);
  switch (tool) {
    case 'dns': {
      const rows = (r as any[]).map((x) => statsRow(x.label, x.stats, `<td>${x.first !== null ? ms(x.first) : ''}</td><td>${esc((x.answers ?? []).slice(0, 4).join(', '))}${x.error ? ` <span class="bad">${esc(x.error)}</span>` : ''}</td>`)).join('');
      out.innerHTML = `<table><thead><tr><th>Resolver</th>${STATS_HEAD}<th>First (with connection)</th><th>Answer</th></tr></thead><tbody>${rows}</tbody></table>${samplesChart((r as any[]).map((x) => ({ name: x.label, samples: x.stats.samples })))}<p class="muted">DoH: the first query also opens the HTTPS connection; it is shown apart and the statistics use the kept-alive connection. The system resolver may answer from the OS cache.</p>`;
      break;
    }
    case 'tcp':
      out.innerHTML = `<table><thead><tr><th>Target</th>${STATS_HEAD}<th>Address</th></tr></thead><tbody>${(r as any[]).map((x) => statsRow(`${x.host}:${x.port}`, x.stats, `<td>${esc(x.address)}${x.error ? ` <span class="bad">${esc(x.error)}</span>` : ''}</td>`)).join('')}</tbody></table>${samplesChart((r as any[]).map((x) => ({ name: `${x.host}:${x.port}`, samples: x.stats.samples })))}<p class="muted">Time from the end of the DNS lookup to the TCP connection (the 3-way handshake, about one round trip).</p>`;
      break;
    case 'tls': {
      const certs = (r.chain ?? []).map((c: any, i: number) => `<tr><td>${i === 0 ? 'Server' : `Issuer ${i}`}</td><td>${esc(c.subject)}</td><td>${esc(c.issuer)}</td><td>${esc(c.validTo)} <span class="${c.daysLeft < 14 ? 'bad' : 'muted'}">(${c.daysLeft} days)</span></td><td>${esc(c.keyType)}${c.bits ? ` ${c.bits}` : ''}</td><td style="white-space:normal">${esc(i === 0 ? c.san : '')}</td></tr>`).join('');
      out.innerHTML = (r.error ? `<div class="error">${esc(r.error)}</div>` : '')
        + `<div class="stats" style="max-width:none;grid-template-columns:repeat(auto-fill,minmax(180px,1fr))">${[stat('Protocol', r.protocol || '–'), stat('Cipher', r.cipherStandard || r.cipher || '–'), stat('Key exchange', r.ephemeral || '–'), stat('ALPN', r.alpn || '–'), stat('Address', r.address || '–'), stat('Trusted', r.authorized ? 'yes' : `no${r.authError ? `: ${r.authError}` : ''}`), stat('Session resumed', `${r.resumedCount} of ${r.handshake.n}`)].join('')}</div>`
        + `<h3>Timing</h3><table><thead><tr><th>Measure</th>${STATS_HEAD}</tr></thead><tbody>${statsRow('TCP connect', r.tcp)}${statsRow('TLS handshake (full)', r.handshake)}${r.resumed.n ? statsRow('TLS handshake (resumed)', r.resumed) : ''}</tbody></table>`
        + `<h3>Certificates</h3><table><thead><tr><th></th><th>Subject</th><th>Issuer</th><th>Valid until</th><th>Key</th><th>Names (SAN)</th></tr></thead><tbody>${certs}</tbody></table>${r.chain?.[0] ? `<p class="muted">SHA-256 fingerprint: <code>${esc(r.chain[0].fingerprint256)}</code> · serial <code>${esc(r.chain[0].serial)}</code></p>` : ''}`;
      break;
    }
    case 'ws':
      out.innerHTML = (r.error ? `<div class="error">${esc(r.error)}</div>` : '')
        + `<div class="stats" style="max-width:none;grid-template-columns:repeat(auto-fill,minmax(160px,1fr))">${[stat('TCP connect', ms(r.connect.tcp)), stat('TLS handshake', r.connect.tls ? ms(r.connect.tls) : '–'), stat('Upgrade (HTTP 101)', ms(r.connect.upgrade)), stat('Connected after', ms(r.connect.total)), stat('Subprotocol', r.protocol || '–')].join('')}</div>`
        + `<table><thead><tr><th>Round trip (${r.mode === 'ping' ? 'ping → pong' : 'message → echo'})</th>${STATS_HEAD}</tr></thead><tbody>${statsRow('Round trip', r.rtt)}</tbody></table>${samplesChart([{ name: 'round trip', samples: r.rtt.samples }])}`;
      break;
    case 'grpc': {
      const l = r.latency;
      out.innerHTML = `<table><thead><tr><th>${esc(r.method)}</th><th>Calls</th><th>Avg</th><th>Min</th><th>Median</th><th>p90</th><th>p95</th><th>p99</th><th>Max</th></tr></thead><tbody><tr><td>grpc_req_duration</td><td>${r.iterations}</td>${['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'].map((k) => `<td>${ms(l[k])}</td>`).join('')}</tr></tbody></table>`
        + `<p>Statuses: ${esc(Object.entries(r.statuses).map(([k, n]) => `${k} × ${n}`).join(', ') || '–')}${r.errors?.length ? ` · <span class="bad">${esc(r.errors.map((e: any) => `${e.message} (${e.count})`).join('; '))}</span>` : ''}</p><p class="muted">Timed by k6 ${esc(r.k6)}; the first call includes connecting.</p>`;
      break;
    }
    case 'throughput': {
      const xs = r as any[];
      out.innerHTML = `<table><thead><tr><th>URL</th><th>Direction</th><th>Rate</th><th>Bytes</th><th>Seconds</th><th>First byte</th><th>Status</th></tr></thead><tbody>${xs.map((x) => `<tr${x.error ? ' class="bad"' : ''}><td>${esc(x.url)}</td><td>${x.direction}</td><td><b>${x.mbps.toFixed(2)} Mbit/s</b></td><td>${(x.bytes / 1e6).toFixed(2)} MB</td><td>${x.seconds.toFixed(2)}</td><td>${ms(x.ttfbMs)}</td><td>${x.status || ''}${x.error ? ` ${esc(x.error)}` : ''}</td></tr>`).join('')}</tbody></table>`
        + (xs.length > 1 ? bars(xs.map((x) => ({ label: x.url, value: x.mbps, color: 'var(--vscode-charts-blue)' })), { unit: ' Mbit/s' }) : '')
        + lineChart(xs.map((x, i) => ({ name: x.url.length > 40 ? x.url.slice(0, 39) + '…' : x.url, color: ['var(--vscode-charts-blue)', 'var(--vscode-charts-orange)', 'var(--vscode-charts-green)', 'var(--vscode-charts-purple)', 'var(--vscode-charts-red)', 'var(--vscode-charts-yellow)'][i % 6], points: x.series.map((p: [number, number], k: number) => [p[0], k ? ((p[1] - x.series[k - 1][1]) * 8) / 1e6 / Math.max(0.05, p[0] - x.series[k - 1][0]) : 0] as [number, number]) })), { title: 'Rate over time', unit: 'Mbit/s' });
      break;
    }
  }
}
$('timing-csv').addEventListener('click', () => {
  const cols = ['run', 'url', ...new Set(lastRuns.flatMap((r) => Object.keys(r)))].filter((c, i, a) => a.indexOf(c) === i);
  const cell = (v: unknown) => { const s = v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  post({ type: 'saveText', name: 'http-timing.csv', text: [cols.join(','), ...lastRuns.map((r, i) => cols.map((c) => cell(c === 'run' ? i + 1 : c === 'url' ? runUrl(r) : r[c])).join(','))].join('\n') });
});
for (const v of VIEWS) $(`tab-${v}`).addEventListener('click', () => show(v));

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
    case 'net:defaults': if (!val('dns-resolvers')) ($('dns-resolvers') as HTMLTextAreaElement).value = ['system', 'system-direct', ...m.dohResolvers].join('\n'); break;
    case 'net:progress': $(`${m.tool}-status`).textContent = m.text ?? (m.total ? `${m.done} of ${m.total}…` : `${m.done}…`); break;
    case 'net:done': busy.delete(m.tool); $(`${m.tool}-run`).textContent = 'Run'; $(`${m.tool}-status`).textContent = ''; renderTool(m.tool, m.result); break;
    case 'net:error': busy.delete(m.tool); $(`${m.tool}-run`).textContent = 'Run'; $(`${m.tool}-status`).textContent = ''; if (m.message) { $(`${m.tool}-error`).textContent = m.message; $(`${m.tool}-error`).hidden = false; } break;
    case 'timing:error': timing = false; $('run').textContent = 'Run'; $('timing-status').textContent = ''; if (m.message) { $('timing-error').textContent = m.message; $('timing-error').hidden = false; } break;
  }
});
post({ type: 'ready' });
