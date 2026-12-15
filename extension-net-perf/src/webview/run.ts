/**
 * The Dmeter Run page: any run (a suite, a k6 script, a Test Plan) live and after the fact. Overview puts
 * the point-to-point timings first: journeys, steps, groups and what Python steps return, then the
 * pass/fail criteria and the nodes; Requests is the Aggregate Report; Charts, Nodes, Samples and Log follow.
 * It talks to its host only through src/ui/planProtocol.ts (the same host as the Test Plan page).
 */
import type { LabelRow } from '../core/run/planStats';
import type { RecordedSample, SessionTick } from '../core/run/session';
import type { FromPlanPage, RunInfo, ToPlanPage } from '../ui/planProtocol';
import type { Comparison, CompareRow } from '../core/run/compare';
import type { Insight } from '../core/run/insights';
import { BASE_CSS, chart, charts, esc, fmt, resultsTree, table } from './results';

interface Bridge { postMessage(m: unknown): void; getState(): any; setState(s: unknown): void }
declare const acquireVsCodeApi: (() => Bridge) | undefined;
const bridge: Bridge = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : (window as unknown as { dmeterBridge: Bridge }).dmeterBridge;
const send = (m: FromPlanPage) => bridge.postMessage(m);

type Tab = 'overview' | 'compare' | 'requests' | 'charts' | 'nodes' | 'samples' | 'log';
type Analysis = Extract<ToPlanPage, { type: 'analysis' }>;
const S = { runs: [] as RunInfo[], tick: null as SessionTick | null, sample: null as RecordedSample | null, analysis: null as Analysis | null, asked: '', ai: false, explain: null as null | { id: string; text?: string; error?: string; by?: string; busy?: boolean }, tab: (bridge.getState?.()?.tab ?? 'overview') as Tab };
const app = document.getElementById('app')!;
const FINAL = ['passed', 'failed', 'stopped', 'error', 'interrupted'];
const running = () => !!S.tick && !FINAL.includes(S.tick.state);
const TIMING_KINDS = new Set(['step', 'group', 'tx', 'vital']);

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
function kindOf(r: LabelRow): { kind: string; name: string } {
  if (r.label.startsWith('journey: ')) return { kind: 'journey', name: r.label.slice(9) };
  if (r.label.startsWith('step: ')) return { kind: 'step', name: r.label.slice(6) };
  if (r.label.startsWith('result: ')) return { kind: 'result', name: r.label.slice(8) };
  if (r.kind === 'group') return { kind: 'group', name: r.label.replace(/^group ::?/, '').replace(/::/g, ' › ') };
  if (r.kind === 'vital') return { kind: 'web vital', name: r.label };
  if (r.kind === 'tx') return { kind: 'transaction', name: r.label };
  if (r.kind === 'step') return { kind: 'timing', name: r.label };
  return { kind: r.kind || 'request', name: r.label };
}

function header(): string {
  const t = S.tick;
  const st = t?.stats;
  const runPick = S.runs.length ? `<select id="run" aria-label="Run">${[...S.runs].reverse().map((r) => `<option value="${esc(r.id)}"${t?.id === r.id ? ' selected' : ''}>${esc(r.name)} · ${esc(r.state)}</option>`).join('')}</select>` : '';
  const info = S.runs.find((r) => r.id === t?.id);
  const kpi = (label: string, v: string, cls = '') => `<div class="kpi ${cls}"><div class="v">${v}</div><div class="l">${label}</div></div>`;
  return `<header class="runbar"><div class="r1">${runPick}
    ${t ? `<span class="badge ${esc(t.state)}">${esc(t.state)}</span><span class="muted small">${t.mode === 'distributed' ? `on ${t.nodes?.length ?? 0} node(s)` : 'on this machine'}</span>` : ''}</div>
    <div class="r2">${running() ? `<button data-a="shutdown" title="Let running iterations finish">Shutdown</button><button class="danger" data-a="stop">Stop</button>` : ''}
    ${t && !running() && info?.again ? `<button class="primary" data-a="again">▶ Run again</button>` : ''}
    ${t && !running() ? `<button data-a="report">Save the HTML report…</button>` : ''}</div>
  </header>
  ${st ? `<div class="kpis">${kpi('elapsed', mmss(st.elapsed))}${kpi('virtual users', String(st.vus))}${kpi('requests', String(st.count))}${kpi('per second', fmt(st.rps))}${kpi('avg ms', fmt(st.avg))}${kpi('p95 ms', fmt(st.p95))}${kpi('errors', `${st.errPct.toFixed(2)} %`, st.errPct > 0 ? 'bad' : '')}${st.checks && st.checks.passes + st.checks.fails ? kpi('checks', `${((100 * st.checks.passes) / (st.checks.passes + st.checks.fails)).toFixed(1)} %`, st.checks.fails ? 'bad' : '') : ''}</div>` : ''}`;
}

function timingTable(rows: LabelRow[]): string {
  const maxP95 = Math.max(1, ...rows.map((r) => (Number.isFinite(r.p95) ? r.p95 : 0)));
  return `<table class="grid"><thead><tr><th>Name</th><th class="w2">Kind</th><th>Count</th><th>Avg</th><th class="w1">Median</th><th class="w1">90%</th><th>95%</th><th class="w2">99%</th><th class="w1">Max</th><th>Errors</th><th class="w2">Per s</th><th class="barh w2">p95</th></tr></thead><tbody>
    ${rows.map((r) => { const k = kindOf(r); return `<tr class="${k.kind === 'journey' ? 'total' : ''}"><td class="nm" title="${esc(k.name)}">${esc(k.name)}</td><td class="muted w2">${esc(k.kind)}</td><td>${r.count}</td><td>${fmt(r.avg)}</td><td class="w1">${fmt(r.med)}</td><td class="w1">${fmt(r.p90)}</td><td>${fmt(r.p95)}</td><td class="w2">${fmt(r.p99)}</td><td class="w1">${fmt(r.max)}</td><td class="${r.errors ? 'bad' : ''}">${r.errPct.toFixed(2)} %</td><td class="w2">${fmt(r.rps)}</td><td class="barc w2"><span class="bar${r.errors ? ' badbar' : ''}" style="width:${Math.max(2, (100 * (Number.isFinite(r.p95) ? r.p95 : 0)) / maxP95).toFixed(0)}%"></span></td></tr>`; }).join('')}
  </tbody></table>`;
}

function overview(): string {
  const t = S.tick;
  if (!t) return '<p class="muted">Run a suite or a k6 script (the ▶ buttons above the file in the editor, or the Dmeter sidebar) to see it here.</p>';
  const rows = t.stats.rows;
  const timing = rows.filter((r) => { const k = kindOf(r).kind; return k === 'journey' || k === 'step' || k === 'group' || k === 'transaction' || k === 'timing'; });
  const order = (r: LabelRow) => ({ journey: 0, step: 1, group: 2, transaction: 2, timing: 3 } as Record<string, number>)[kindOf(r).kind] ?? 4;
  timing.sort((a, b) => order(a) - order(b));
  const results = rows.filter((r) => kindOf(r).kind === 'result');
  const requests = rows.filter((r) => !TIMING_KINDS.has(r.kind) && !r.label.startsWith('result: ') && !r.label.startsWith('journey: ') && !r.label.startsWith('step: '));
  const vitals = rows.filter((r) => r.kind === 'vital');
  const banner = FINAL.includes(t.state) ? `<div class="banner ${esc(t.state)}"><b>${t.state === 'passed' ? '✓ Passed' : t.state === 'failed' ? '✗ Failed' : t.state === 'stopped' ? 'Stopped' : t.state === 'interrupted' ? 'Interrupted' : '⚠ Error'}</b>${t.message ? ` · ${esc(t.message)}` : ''}</div>` : t.message ? `<p class="muted">${esc(t.message)}</p>` : '';
  const thr = t.thresholds.length ? `<h3>Pass/fail criteria</h3>${t.thresholds.map((x) => `<div class="${x.ok === false ? 'bad' : x.ok ? 'good' : 'muted'}">${x.ok === false ? '✗' : x.ok ? '✓' : '–'} <code>${esc(x.metric)}</code> ${esc(x.expr)}${x.ok === null ? ' <span class="small">(no data)</span>' : ''}</div>`).join('')}` : '';
  const nodes = t.stats.nodes.length > 1 || t.mode === 'distributed' ? `<h3>Where the load ran</h3>${nodeTable(t)}` : '';
  const ex = S.explain?.id === t.id ? S.explain : null;
  const aiBox = S.ai && FINAL.includes(t.state) ? (ex?.text ? `<div class="aibox"><div class="muted small">Explained by ${esc(ex.by ?? 'AI')} from the numbers above. Check before acting.</div>${md(ex.text)}</div>` : ex?.error ? `<p class="bad small">${esc(ex.error)}</p>` : `<p><button data-a="explain"${ex?.busy ? ' disabled' : ''}>${ex?.busy ? 'Explaining…' : '✨ Explain with AI'}</button></p>`) : '';
  const ins = S.analysis?.id === t.id && S.analysis.insights.length ? `<h3>Insights</h3><ul class="ins">${S.analysis.insights.map((i) => `<li class="${i.level}"><b>${esc(i.title)}</b><div class="muted small">${esc(i.detail)}</div></li>`).join('')}</ul>${aiBox}` : aiBox;
  return `${banner}${ins}
    ${timing.length ? `<h3>Journeys and steps</h3><p class="muted small">Wall-clock time of each step and of each whole journey, in milliseconds, merged over every node.</p>${timingTable(timing)}` : ''}
    ${!timing.length && requests.length ? `<h3>Requests</h3><p class="muted small">Response times in milliseconds.</p>${timingTable(requests)}<p class="muted small">Tip: time a whole flow with group('checkout', () => { … }) or a suite step.</p>` : ''}
    ${results.length ? `<h3>Values returned by steps</h3>${timingTable(results)}` : ''}
    ${vitals.length ? `<h3>Web vitals</h3>${timingTable(vitals)}` : ''}
    ${thr}${nodes}
    ${t.stats.errorRows.length ? `<h3>Errors</h3><table class="grid"><tr><th>Name</th><th>Code</th><th>Count</th></tr>${t.stats.errorRows.slice(0, 30).map((e) => `<tr><td>${esc(e.label)}</td><td>${esc(e.code)}</td><td>${e.count}</td></tr>`).join('')}</table>` : ''}`;
}

function nodeTable(t: SessionTick): string {
  const st = new Map((t.nodes ?? []).map((n) => [n.name, n]));
  return `<table class="grid"><thead><tr><th>Source</th><th>State</th><th>Share</th><th>VUs</th><th>Requests</th><th>Per s</th><th>Avg</th><th>p95</th><th>Errors</th></tr></thead><tbody>
    ${t.stats.nodes.map((n) => { const x = st.get(n.source); return `<tr><td>${esc(n.source)}</td><td class="${x?.state === 'failed' ? 'bad' : ''}">${esc(x?.state ?? n.status ?? '')}${x?.message ? ` <span class="small">${esc(x.message)}</span>` : ''}</td><td>${esc(x?.segment && x.segment !== '0:1' ? x.segment : '')}</td><td>${n.vus}</td><td>${n.count}</td><td>${fmt(n.rps)}</td><td>${fmt(n.avg)}</td><td>${fmt(n.p95)}</td><td>${n.errors}</td></tr>`; }).join('')}
  </tbody></table>`;
}

/** Minimal Markdown for AI text: headings, bullets, bold, code; everything escaped first. */
function md(text: string): string {
  const inline = (x: string) => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out: string[] = [];
  let list = false;
  for (const line of text.split('\n')) {
    const b = /^\s*[-*]\s+(.*)$/.exec(line), h = /^#{1,4}\s+(.*)$/.exec(line);
    if (b) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(b[1])}</li>`); continue; }
    if (list) { out.push('</ul>'); list = false; }
    if (h) out.push(`<h4>${inline(h[1])}</h4>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}

const pctTxt = (v: number) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${v.toFixed(0)} %` : '');
const VCLS: Record<string, string> = { slower: 'bad', 'more errors': 'bad', faster: 'good', 'fewer errors': 'good' };
function compareTab(): string {
  const t = S.tick;
  if (!t || !FINAL.includes(t.state)) return '<p class="muted">Compare a finished run with an earlier one.</p>';
  const a = S.analysis?.id === t.id ? S.analysis : null;
  if (!a) return '<p class="muted">Loading…</p>';
  const c = a.comparison;
  const pick = `<label class="small">Compare with <select id="base"><option value="">(none)</option>${a.history.map((h) => `<option value="${esc(h.id)}"${c?.baseId === h.id ? ' selected' : ''}>${esc(h.name)} · ${esc(new Date(h.startedAt).toLocaleString())} · ${esc(h.state)}</option>`).join('')}</select></label>`;
  if (!c) return `${pick}<p class="muted">${a.history.length ? 'Pick an earlier run.' : 'No earlier runs yet: run it again to compare.'}</p>`;
  const order = (r: CompareRow) => (r.label.startsWith('journey: ') ? 0 : r.label.startsWith('step: ') ? 1 : r.label.startsWith('result: ') ? 3 : 2);
  const rows = [...c.rows].sort((x, y) => order(x) - order(y));
  const kind = (r: CompareRow) => (r.label === 'TOTAL' ? '' : r.label.startsWith('journey: ') ? 'journey' : r.label.startsWith('step: ') ? 'step' : r.label.startsWith('result: ') ? 'result' : 'request');
  const tr = (r: CompareRow, bold = false) => `<tr class="${bold ? 'total' : ''}"><td class="nm" title="${esc(r.label)}">${esc(r.label.replace(/^(journey|step|result): /, ''))}${kind(r) ? ` <span class="kind">${kind(r)}</span>` : ''}</td><td>${fmt(r.base?.p95 ?? NaN)}</td><td>${fmt(r.cur?.p95 ?? NaN)}</td><td class="${VCLS[r.verdict] ?? ''}">${pctTxt(r.p95Pct)}</td><td class="w1">${fmt(r.base?.avg ?? NaN)} → ${fmt(r.cur?.avg ?? NaN)}</td><td class="w2">${r.base ? (r.base.errPct ?? 0).toFixed(2) : '–'} → ${r.cur ? (r.cur.errPct ?? 0).toFixed(2) : '–'} %</td><td class="w2">${fmt(r.base?.rps ?? NaN)} → ${fmt(r.cur?.rps ?? NaN)}</td><td class="${VCLS[r.verdict] ?? 'muted'}">${esc(r.verdict)}</td></tr>`;
  return `${pick}
    <p class="${c.slower ? 'bad' : 'good'}">${c.slower ? `${c.slower} worse` : 'No regressions'} · ${c.faster} better · against ${esc(new Date(c.baseStartedAt).toLocaleString())}</p>
    <table class="grid"><thead><tr><th>Name</th><th>p95 before</th><th>p95 now</th><th>Change</th><th class="w1">Average ms</th><th class="w2">Errors</th><th class="w2">Per s</th><th>Verdict</th></tr></thead><tbody>${tr(c.total, true)}${rows.map((r) => tr(r)).join('')}</tbody></table>
    <p class="muted small">Milliseconds. A change counts when it is over 10 % and over 5 ms (or 0.5 error points).</p>`;
}

/** Step and journey times over time: where a step gets slower as the load grows. */
function stepCharts(t: SessionTick | null): string {
  const st = t?.stats.series.steps;
  if (!t || !st || !Object.keys(st).length) return '';
  const names = Object.keys(st);
  const pretty = (l: string) => l.replace(/^(step|journey): /, '').replace(/^group ::?/, '');
  return chart(t, 'Step and journey times (ms, average)', names.slice(0, 6).map((l, i) => ({ name: pretty(l), ys: st[l].avg, cls: `c${(i % 6) + 1}` })));
}

const TABS: [Tab, string][] = [['overview', 'Overview'], ['compare', 'Compare'], ['requests', 'Requests'], ['charts', 'Charts'], ['nodes', 'Nodes'], ['samples', 'Samples'], ['log', 'Log']];
function main(): string {
  const t = S.tick;
  switch (S.tab) {
    case 'overview': return overview();
    case 'compare': return compareTab();
    case 'requests': return table(t, true, 'No run yet.', t?.stats.rows.filter((r) => !TIMING_KINDS.has(r.kind) && !r.label.startsWith('result: ')));
    case 'charts': return stepCharts(t) + charts(t);
    case 'nodes': return t ? nodeTable(t) : '';
    case 'samples': return resultsTree(t, S.sample);
    case 'log': return `<pre class="log">${esc((t?.log ?? []).join('\n'))}</pre>`;
  }
}

function render() {
  const visible = TABS.filter(([k]) => k !== 'samples' || (S.tick?.samplesTotal ?? 0) > 0);
  if (!visible.some(([k]) => k === S.tab)) S.tab = 'overview';
  app.innerHTML = `${header()}<nav class="tabs">${visible.map(([k, l]) => `<button data-tab="${k}" aria-selected="${S.tab === k}">${l}</button>`).join('')}</nav><div class="main">${main()}</div>`;
  bridge.setState({ tab: S.tab });
}
function renderTick() {
  const m = document.querySelector('.main') as HTMLElement | null;
  const sc = m?.scrollTop ?? 0;
  render();
  const n = document.querySelector('.main') as HTMLElement | null;
  if (n) n.scrollTop = sc;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(message: string, kind: 'info' | 'error' = 'info') {
  const el = document.getElementById('toast')!;
  el.textContent = message; el.className = kind; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, kind === 'error' ? 8000 : 4000);
}

document.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-a],[data-tab],[data-sample]');
  if (!el) return;
  const d = el.dataset;
  if (d.tab) { S.tab = d.tab as Tab; render(); return; }
  if (d.sample && S.tick) { send({ type: 'run:sample', runId: S.tick.id, sampleId: Number(d.sample) }); return; }
  const id = S.tick?.id;
  if (!id) return;
  switch (d.a) {
    case 'stop': send({ type: 'run:stop', id }); break;
    case 'shutdown': send({ type: 'run:shutdown', id }); break;
    case 'report': send({ type: 'run:report', id }); break;
    case 'again': send({ type: 'run:again', id }); break;
    case 'explain': S.explain = { id, busy: true }; render(); send({ type: 'run:explain', id, baseId: S.analysis?.comparison?.baseId ?? undefined }); break;
  }
});
document.addEventListener('change', (ev) => {
  const el = ev.target as HTMLSelectElement;
  if (el.id === 'run') { S.sample = null; send({ type: 'run:attach', id: el.value }); }
  if (el.id === 'base' && S.tick) send({ type: 'run:analyse', id: S.tick.id, baseId: el.value });
});

window.addEventListener('message', (ev: MessageEvent<ToPlanPage>) => {
  const m = ev.data;
  switch (m.type) {
    case 'init': S.runs = m.runs; S.ai = !!m.ai; render(); break;
    case 'explanation': S.explain = { id: m.id, text: m.text, error: m.error, by: m.by }; render(); break;
    case 'runs': S.runs = m.runs; if (m.current && S.tick?.id !== m.current) send({ type: 'run:attach', id: m.current }); else render(); break;
    case 'tick': { const changedRun = S.tick?.id !== m.tick.id; S.tick = m.tick;
      if (FINAL.includes(m.tick.state) && S.asked !== m.tick.id) { S.asked = m.tick.id; send({ type: 'run:analyse', id: m.tick.id }); } const r = S.runs.find((x) => x.id === m.tick.id); if (r) r.state = m.tick.state; if (changedRun) render(); else renderTick(); break; }
    case 'analysis': S.analysis = m; render(); break;
    case 'sample': S.sample = m.sample; if (S.tab === 'samples') renderTick(); break;
    case 'toast': toast(m.message, m.kind); break;
    default: break;
  }
});

const style = document.createElement('style');
style.textContent = `${BASE_CSS}
.kpis{display:flex;flex-wrap:wrap;gap:6px;padding:8px 10px;border-bottom:1px solid var(--vscode-panel-border)}.kpi{min-width:84px;padding:4px 8px;border:1px solid var(--vscode-panel-border);border-radius:4px}.kpi .v{font-size:16px;font-weight:600}.kpi .l{font-size:11px;opacity:.7}.kpi.bad .v{color:var(--vscode-errorForeground)}
.badge{font-size:11px;padding:1px 8px;border-radius:9px;border:1px solid var(--vscode-panel-border)}.badge.passed{color:var(--vscode-testing-iconPassed,#3a3)}.badge.failed,.badge.error{color:var(--vscode-errorForeground)}.badge.running,.badge.starting{color:var(--vscode-textLink-foreground)}
.banner{padding:6px 10px;border-radius:4px;margin:6px 0;border:1px solid var(--vscode-panel-border)}.banner.passed{border-color:var(--vscode-testing-iconPassed,#3a3)}.banner.failed,.banner.error{border-color:var(--vscode-errorForeground)}
th.barh{width:18%}td.barc{text-align:left}.bar{display:inline-block;height:8px;border-radius:2px;background:var(--vscode-charts-blue,#3b82f6);vertical-align:middle}.bar.badbar{background:var(--vscode-charts-red,#ef4444)}
.main{height:auto;max-height:none}h3{margin:14px 0 6px;font-size:13px}
header.runbar{padding:6px 10px;border-bottom:1px solid var(--vscode-panel-border);display:flex;flex-direction:column;gap:6px}header.runbar .r1,header.runbar .r2{display:flex;flex-wrap:wrap;gap:6px;align-items:center}header.runbar .r2:empty{display:none}header.runbar select{max-width:100%}
table.grid td{white-space:nowrap}.kind{font-size:10px;opacity:.6;border:1px solid var(--vscode-panel-border);border-radius:6px;padding:0 4px;margin-left:4px}.aibox{border:1px solid var(--vscode-panel-border);border-radius:4px;padding:4px 10px;margin:8px 0}.aibox h4{margin:8px 0 4px}.aibox ul{margin:2px 0;padding-left:18px}.ins{list-style:none;padding:0;margin:0}.ins li{border-left:3px solid var(--vscode-panel-border);padding:3px 8px;margin:4px 0}.ins li.bad{border-color:var(--vscode-errorForeground)}.ins li.warn{border-color:var(--vscode-editorWarning-foreground,#d29922)}.ins li.good{border-color:var(--vscode-testing-iconPassed,#3a3)}.ins li.info{border-color:var(--vscode-textLink-foreground)}td.nm{max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media (max-width:820px){.w2{display:none}}@media (max-width:560px){.w1{display:none}.kpi{min-width:70px}}`;
document.head.appendChild(style);
render();
send({ type: 'ready' });
