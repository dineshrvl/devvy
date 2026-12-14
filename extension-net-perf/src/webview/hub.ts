/**
 * The Perf Hub page: dashboard, collections, test builder, runs (queue, live, history, details) and
 * comparisons. Plain DOM, event delegation (data-a = action, data-p = a path in the builder state).
 * It never makes a network request: everything goes through the extension host by postMessage.
 */
import { esc, fmtNum, fmtSec, lineChart, sparkline } from '../core/k6/charts';
import { checksTable, compareHtml, endpointsTable, errorsTable, phasesTable, runCharts, thresholdsTable } from '../core/k6/reports';
import { headline, type LiveSnapshot, type RunIndexEntry, type RunRecord } from '../core/k6/results';
import type { Collection, Scenario } from '../core/k6/collections';
import type { QueueItem } from '../core/k6/queue';
import type { Check, GrpcStep, HttpStep, KV, LoadProfile, Step, TestSpec, WsStep } from '../core/k6/model';

declare function acquireVsCodeApi(): { postMessage(m: unknown): void; getState(): any; setState(s: unknown): void };
const vs = acquireVsCodeApi();
const post = (m: Record<string, unknown>) => vs.postMessage(m);
const $ = (id: string) => document.getElementById(id)!;
const main = $('main');

const COLORS = { blue: 'var(--vscode-charts-blue)', orange: 'var(--vscode-charts-orange)', green: 'var(--vscode-charts-green)', red: 'var(--vscode-charts-red)', purple: 'var(--vscode-charts-purple)', yellow: 'var(--vscode-charts-yellow)', grey: 'var(--vscode-descriptionForeground)', teal: 'var(--vscode-charts-green)' };
const ms = (v: number | undefined) => (v === undefined || !isFinite(v) ? '–' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ms`);
const pct = (v: number | undefined) => (v === undefined || !isFinite(v) ? '–' : `${(v * 100).toFixed(2)} %`);
const bytes = (n: number) => { const u = ['B', 'kB', 'MB', 'GB']; let i = 0; while (n >= 1000 && i < 3) { n /= 1000; i++; } return `${i ? n.toFixed(1) : n} ${u[i]}`; };
const when = (iso: string) => new Date(iso).toLocaleString();
const st = (s: string) => `<span class="st st-${esc(s)}">${esc(s)}</span>`;

interface State {
  collections: Collection[]; runs: RunIndexEntry[]; baselines: Record<string, string>; queue: QueueItem[];
  k6: { version: string; source: string } | null; pinned: string; root: string; inWorkspace: boolean;
  settings: { concurrency: number; keep: number; keepDays: number; scheduleEnabled: boolean; p95Pct: number; errRateAbs: number; rpsDropPct: number };
  presets: { id: string; name: string; hint: string }[]; regressions: Record<string, string[]>;
}
let S: State = { collections: [], runs: [], baselines: {}, queue: [], k6: null, pinned: '', root: '', inWorkspace: false, settings: { concurrency: 1, keep: 200, keepDays: 0, scheduleEnabled: false, p95Pct: 20, errRateAbs: 0.01, rpsDropPct: 20 }, presets: [], regressions: {} };

type Tab = 'dashboard' | 'collections' | 'builder' | 'runs' | 'compare';
let tab: Tab = 'dashboard';
interface Builder { spec: TestSpec; script: string; custom: boolean; file?: string; collectionId?: string; testId?: string; secretsSet: Record<string, boolean>; folder: string }
let B: Builder | null = null;
let seq = 0;
const live = new Map<string, { snapshot: LiveSnapshot; log: string }>();
let selItem: string | null = null;
let detail: { record: RunRecord; regressions: { message: string }[]; refKind?: string; baselineId?: string } | null = null;
let selCol: string | null = null;
const picked = new Set<string>();
let cmp: { a: string; b: string; data?: { a: RunRecord; b: RunRecord } } = { a: '', b: '' };
let wsdlOps: { id: string; label: string; version: string }[] = [];
const grpcMethods = new Map<number, { full: string; input: string; stream: boolean; sample: string }[]>();
let filter = '';
let curlText = '';
let importReplace = true;

/* ---------- tabs ---------- */

function renderTabs() {
  const k = S.k6 ? `k6 ${esc(S.k6.version)} <span class="muted">(${esc(S.k6.source)})</span>` : `<span class="warn">k6 not found</span> <button data-a="k6dl" class="primary">Download k6 ${esc(S.pinned)}</button>`;
  const running = S.queue.filter((q) => q.status === 'running').length, queued = S.queue.filter((q) => q.status === 'queued').length;
  $('tabs').innerHTML = (['dashboard', 'collections', 'builder', 'runs', 'compare'] as Tab[]).map((t) => `<button data-tab="${t}" aria-selected="${t === tab}">${{ dashboard: 'Dashboard', collections: 'Collections', builder: 'Builder', runs: `Runs${running || queued ? ` (${running} running${queued ? `, ${queued} queued` : ''})` : ''}`, compare: 'Compare' }[t]}</button>`).join('') + `<span class="k6">${k}</span>`;
}

function render() {
  renderTabs();
  const active = document.activeElement as HTMLElement | null;
  const focusId = active?.id, focusPath = active?.dataset?.p;
  const scroll = window.scrollY;
  switch (tab) {
    case 'dashboard': main.innerHTML = dashboard(); break;
    case 'collections': main.innerHTML = collections(); break;
    case 'builder': main.innerHTML = builder(); break;
    case 'runs': main.innerHTML = runs(); break;
    case 'compare': main.innerHTML = compare(); break;
  }
  const again = focusId ? document.getElementById(focusId) : focusPath ? main.querySelector<HTMLElement>(`[data-p="${CSS.escape(focusPath)}"]`) : null;
  again?.focus();
  window.scrollTo(0, scroll);
}

function toast(message: string, kind = 'info') {
  const t = $('toast');
  t.textContent = message; t.className = kind; t.hidden = false;
  setTimeout(() => { t.hidden = true; }, kind === 'error' ? 9000 : 5000);
}

/* ---------- dashboard ---------- */

function dashboard(): string {
  const groups = new Map<string, RunIndexEntry[]>();
  for (const r of S.runs) { const k = `${r.testId ?? r.name}|${r.scenario ?? ''}`; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(r); }
  const day = S.runs.filter((r) => Date.now() - Date.parse(r.at) < 86_400_000);
  const passRate = day.length ? day.filter((r) => r.status === 'passed').length / day.length : NaN;
  const tests = S.collections.reduce((a, c) => a + c.tests.length, 0);
  const regs = S.runs.filter((r) => S.regressions[r.id]?.length).slice(0, 8);
  const rows = [...groups.entries()].map(([k, list]) => {
    const last = list[0];
    const hist = list.slice(0, 20).reverse();
    const base = S.baselines[`${last.testId ?? 'adhoc'}|${last.scenario ?? ''}`];
    const reg = S.regressions[last.id] ?? [];
    return `<tr class="click" data-a="openRun" data-id="${last.id}"><td><b>${esc(last.name)}</b><div class="small muted">${esc(last.scenario ?? '')}${last.environment ? ` · ${esc(last.environment)}` : ''}</div></td><td>${st(last.status)}${reg.length ? ` <span class="bad" title="${esc(reg.join('\n'))}">▲ regression</span>` : ''}</td>
<td>${ms(last.p95)}<br>${sparkline(hist.map((r) => r.p95), COLORS.orange)}</td><td>${pct(last.errRate)}<br>${sparkline(hist.map((r) => r.errRate * 100), COLORS.red)}</td><td>${fmtNum(last.rps)}/s<br>${sparkline(hist.map((r) => r.rps), COLORS.blue)}</td>
<td>${hist.map((r) => `<span title="${esc(when(r.at))}: ${esc(r.status)}${r.thresholdsFailed ? `, ${r.thresholdsFailed} thresholds failed` : ''}" style="display:inline-block;width:7px;height:14px;margin-right:1px;background:${r.status === 'passed' ? COLORS.green : r.status === 'failed' || r.status === 'error' ? COLORS.red : COLORS.grey}"></span>`).join('')}</td>
<td class="small">${esc(when(last.at))}<br>${list.length} runs${base ? ' · baseline set' : ''}</td><td><button data-a="rerunRun" data-id="${last.id}">Run again</button></td></tr>`;
  }).join('');
  return `<div class="cards">${[['Tests', String(tests)], ['Collections', String(S.collections.length)], ['Runs (24 h)', String(day.length)], ['Pass rate (24 h)', pct(passRate)], ['Running / queued', `${S.queue.filter((q) => q.status === 'running').length} / ${S.queue.filter((q) => q.status === 'queued').length}`], ['Runs kept', String(S.runs.length)]].map(([l, v]) => `<div class="card"><div class="l">${l}</div><div class="v">${v}</div></div>`).join('')}</div>
<div class="row"><b>New test:</b>${['http:REST / HTTP', 'graphql:GraphQL', 'soap:SOAP', 'grpc:gRPC', 'ws:WebSocket', 'scenario:Multi-step scenario'].map((x) => { const [p, l] = x.split(':'); return `<button data-a="newTest" data-protocol="${p}">${l}</button>`; }).join('')}<span class="grow"></span><button data-a="ciImport">Import run results…</button></div>
${regs.length ? `<h2 class="bad">Regressions</h2><table><tbody>${regs.map((r) => `<tr class="click" data-a="openRun" data-id="${r.id}"><td>${esc(r.name)} <span class="muted">${esc(r.scenario ?? '')}</span></td><td>${esc(S.regressions[r.id].join('; '))}</td><td class="small">${esc(when(r.at))}</td></tr>`).join('')}</tbody></table>` : ''}
<h2>Tests and their recent runs</h2>${rows ? `<table><thead><tr><th>Test / scenario</th><th>Latest</th><th>p95 trend</th><th>Error rate</th><th>Throughput</th><th>Last 20 (thresholds)</th><th>When</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">No runs yet. Build a test (Builder), save it in a collection, and run it: results, trends and regressions show up here.</p>'}
<p class="small muted">Regression: p95 up more than ${S.settings.p95Pct} %, error rate up more than ${(S.settings.errRateAbs * 100).toFixed(1)} points, or throughput down more than ${S.settings.rpsDropPct} %, against the baseline (or the median of the last 5 runs). <button class="link" data-a="settings" data-q="netPerf.regression">Change</button></p>`;
}

/* ---------- collections ---------- */

const scenarioNames = (c: Collection) => [...new Set(['As written', ...c.tests.flatMap((t) => t.scenarios.map((s) => s.name))])];
const kvText = (kv: KV[]) => kv.map((x) => `${x.name}=${x.value}`).join('\n');
const parseKv = (t: string): KV[] => t.split(/\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => { const i = l.indexOf('='); return i < 0 ? { name: l, value: '' } : { name: l.slice(0, i).trim(), value: l.slice(i + 1) }; });
const stagesText = (l?: LoadProfile) => (l?.stages ?? []).map((s) => `${s.duration}:${s.target}`).join(', ');
const thText = (sc: Scenario) => (sc.thresholds ?? []).map((t) => `${t.metric} ${t.expr}${t.abortOnFail ? ' abort' : ''}`).join('; ');

function collections(): string {
  const c = S.collections.find((x) => x.id === selCol) ?? S.collections[0];
  if (c) selCol = c.id;
  const list = S.collections.map((x) => `<tr class="click${x.id === c?.id ? ' sel' : ''}" data-a="selCol" data-id="${x.id}"><td>${esc(x.name)}</td><td class="muted">${x.tests.length}</td></tr>`).join('');
  const left = `<div><div class="row"><button data-a="colNew" class="primary">New collection</button><button data-a="colImport">Import…</button></div><table><tbody>${list || '<tr><td class="muted">No collections yet.</td></tr>'}</tbody></table>
<p class="small muted">Stored in <code>${esc(S.root)}</code>${S.inWorkspace ? ' (in the workspace: commit it to share with your team)' : ' (no workspace open: in VS Code\'s storage)'}.</p></div>`;
  if (!c) return `<div class="cols">${left}<div></div></div>`;
  const scs = scenarioNames(c);
  const envs = c.environments.map((e) => e.name);
  const folders = [...new Set(c.tests.map((t) => t.folder))].sort();
  const testRows = (folder: string) => c.tests.filter((t) => t.folder === folder).map((t) => {
    const last = S.runs.find((r) => r.testId === t.id);
    return `<div class="card"><div class="row"><b>${esc(t.name)}</b><span class="muted small">${esc(t.file)}</span>${last ? st(last.status) : ''}<span class="grow"></span>
<select data-c="sc-${t.id}">${t.scenarios.map((s) => `<option>${esc(s.name)}</option>`).join('')}</select><button class="primary" data-a="runTest" data-col="${c.id}" data-id="${t.id}">Run</button><button data-a="openTest" data-col="${c.id}" data-id="${t.id}">Builder</button><button data-a="openTestEditor" data-col="${c.id}" data-id="${t.id}">File</button></div>
<details><summary class="small">Scenarios (${t.scenarios.length}), folder, remove</summary>
<div class="row small">Folder <input data-a="testFolder" data-col="${c.id}" data-id="${t.id}" value="${esc(t.folder)}" placeholder="e.g. Checkout/API"><button class="danger" data-a="testRemove" data-col="${c.id}" data-id="${t.id}">Remove from collection</button></div>
<table class="small"><thead><tr><th>Scenario</th><th>Load (preset, VUs, duration, rate, stages)</th><th>Thresholds (metric expr; …)</th><th>Variables (NAME=value per line)</th><th></th></tr></thead><tbody>${t.scenarios.map((s, i) => `<tr>
<td><input data-sc="${t.id}:${i}:name" value="${esc(s.name)}" size="12"></td>
<td>${s.load ? `<select data-sc="${t.id}:${i}:preset">${S.presets.map((p) => `<option value="${p.id}"${p.id === s.load!.preset ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select> <input data-sc="${t.id}:${i}:vus" value="${s.load.vus}" size="3" title="VUs"> <input data-sc="${t.id}:${i}:duration" value="${esc(s.load.duration)}" size="4" title="duration"> <input data-sc="${t.id}:${i}:rate" value="${s.load.rate}" size="3" title="rate per time unit"><br><input data-sc="${t.id}:${i}:stages" value="${esc(stagesText(s.load))}" size="34" placeholder="1m:20, 3m:20, 1m:0" title="stages: duration:target">` : `<span class="muted">as the script says</span> <button class="link" data-a="scLoad" data-col="${c.id}" data-id="${t.id}" data-i="${i}">override</button>`}</td>
<td><input data-sc="${t.id}:${i}:thresholds" value="${esc(thText(s))}" size="30" placeholder="http_req_duration p(95)<800"></td>
<td><textarea data-sc="${t.id}:${i}:env" rows="2" style="min-height:0">${esc(kvText(s.env))}</textarea></td>
<td><button class="danger" data-a="scDel" data-col="${c.id}" data-id="${t.id}" data-i="${i}">✕</button></td></tr>`).join('')}</tbody></table>
<div class="row"><button data-a="scAdd" data-col="${c.id}" data-id="${t.id}">Add scenario</button><button data-a="scSave" data-col="${c.id}">Save scenarios</button></div></details></div>`;
  }).join('');
  const right = `<div><div class="row"><input id="col-name" value="${esc(c.name)}" class="grow"><button data-a="colRename" data-id="${c.id}">Rename</button><button data-a="colExport" data-id="${c.id}">Export…</button><button class="danger" data-a="colDelete" data-id="${c.id}">Delete</button></div>
<div class="card"><div class="row"><b>Run</b> scenario <select id="run-sc">${scs.map((s) => `<option>${esc(s)}</option>`).join('')}</select> environment <select id="run-env">${envs.map((e) => `<option>${esc(e)}</option>`).join('')}</select> in parallel <input id="run-par" type="number" min="1" max="16" value="${S.settings.concurrency}" style="width:48px"> tags <input id="run-tags" placeholder="release-1.2, nightly" size="14"></div>
<div class="row"><button class="primary" data-a="runCol" data-id="${c.id}">Run the whole collection</button>${folders.filter(Boolean).map((f) => `<button data-a="runFolder" data-id="${c.id}" data-folder="${esc(f)}">Run ${esc(f)}</button>`).join('')}<span class="grow"></span><button data-a="ciExport" data-id="${c.id}">Export for CI…</button></div>
<p class="small muted">A test without the chosen scenario runs "As written". Parallel runs share this computer: keep it low for accurate numbers.</p></div>
<h3>Environments</h3>${c.environments.map((e, i) => `<div class="card"><div class="row"><input data-env="${i}:name" value="${esc(e.name)}" size="12"><span class="muted small">variables (NAME=value per line)</span><span class="grow"></span><button class="danger" data-a="envDel" data-i="${i}">✕</button></div>
<textarea data-env="${i}:vars" rows="2">${esc(kvText(e.vars))}</textarea><div class="row small">Secrets: <input data-env="${i}:secrets" value="${esc(e.secrets.join(', '))}" size="30" placeholder="TOKEN, API_KEY">${e.secrets.map((s) => `<button data-a="envSecret" data-col="${c.id}" data-env="${esc(e.name)}" data-name="${esc(s)}">Set ${esc(s)}…</button>`).join('')}</div></div>`).join('')}
<div class="row"><button data-a="envAdd">Add environment</button><button data-a="envSave" data-id="${c.id}" class="primary">Save environments</button></div>
<h3>Scheduled re-run ${S.settings.scheduleEnabled ? '' : '<span class="muted small">(off: turn on netPerf.schedule.enabled)</span>'}</h3>
<div class="row small"><label><input type="checkbox" id="sch-on"${c.schedule?.enabled ? ' checked' : ''}> every</label><input id="sch-min" type="number" min="5" value="${c.schedule?.everyMinutes ?? 60}" style="width:60px"> minutes, scenario <select id="sch-sc">${scs.map((s) => `<option${s === c.schedule?.scenario ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select> environment <select id="sch-env">${envs.map((e) => `<option${e === c.schedule?.environment ? ' selected' : ''}>${esc(e)}</option>`).join('')}</select><button data-a="schSave" data-id="${c.id}">Save</button><button class="link" data-a="settings" data-q="netPerf.schedule">settings</button></div>
<p class="small muted">Runs while VS Code is open; you get a notification when a run regresses.</p>
<h3>Tests</h3><div class="row"><button data-a="newTest" data-protocol="http" data-col="${c.id}">New test</button><button data-a="testAdd" data-id="${c.id}">Add an existing k6 script…</button></div>
<div class="tree">${folders.map((f) => `${f ? `<div class="folder">📁 ${esc(f)}</div>` : ''}${testRows(f)}`).join('') || '<p class="muted">No tests yet.</p>'}</div></div>`;
  return `<div class="cols" style="grid-template-columns:260px 1fr">${left}${right}</div>`;
}

/* ---------- builder ---------- */

const P = (path: string, value: unknown, attrs = '') => `data-p="${path}" value="${esc(value)}" ${attrs}`;
const sel = (path: string, value: string, opts: [string, string][]) => `<select data-p="${path}" data-r="1">${opts.map(([v, l]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;

function kvEditor(path: string, kv: KV[], title: string): string {
  return `<div class="small muted">${title} <button class="link" data-a="kvAdd" data-path="${path}">+ add</button></div>${kv.map((x, i) => `<div class="kv"><input ${P(`${path}.${i}.name`, x.name)} placeholder="name"><input ${P(`${path}.${i}.value`, x.value)} placeholder="value ({{VAR}} allowed)"><button class="link" data-a="rm" data-path="${path}" data-i="${i}">✕</button></div>`).join('')}`;
}

const CHECKS: [string, string][] = [['status', 'Status is'], ['bodyContains', 'Body contains'], ['bodyNotContains', 'Body does not contain'], ['jsonPath', 'JSON path'], ['xpath', 'XPath (XML)'], ['header', 'Header'], ['responseTime', 'Response time <'], ['noSoapFault', 'No SOAP fault'], ['graphqlNoErrors', 'No GraphQL errors'], ['grpcStatus', 'gRPC status is']];

function checksEditor(path: string, list: Check[], kind: string): string {
  const allowed = kind === 'grpc' ? ['grpcStatus', 'jsonPath', 'bodyContains', 'bodyNotContains'] : kind === 'ws' ? ['status'] : CHECKS.map((c) => c[0]).filter((c) => c !== 'grpcStatus');
  const row = (c: Check, i: number) => {
    const p = `${path}.${i}`;
    let f = '';
    switch (c.type) {
      case 'status': f = `<input ${P(`${p}.value`, c.value)} placeholder="200, 2xx, 200,201" size="10">`; break;
      case 'bodyContains': case 'bodyNotContains': f = `<input ${P(`${p}.value`, c.value)} size="24">`; break;
      case 'jsonPath': case 'xpath': f = `<input ${P(`${p}.path`, c.path)} placeholder="${c.type === 'xpath' ? '//AddResult' : 'data.items.0.id'}" size="18">${sel(`${p}.op`, c.op, [['equals', 'equals'], ['contains', 'contains'], ['exists', 'exists']])}${c.op !== 'exists' ? `<input ${P(`${p}.value`, c.value ?? '')} size="12">` : ''}`; break;
      case 'header': f = `<input ${P(`${p}.name`, c.name)} placeholder="Content-Type" size="14"><input ${P(`${p}.value`, c.value ?? '')} placeholder="contains (optional)" size="14">`; break;
      case 'responseTime': f = `<input type="number" ${P(`${p}.maxMs`, c.maxMs)} style="width:70px"> ms`; break;
      case 'grpcStatus': f = `<input ${P(`${p}.value`, c.value)} placeholder="OK or a number" size="10">`; break;
    }
    return `<div class="row">${sel(`${p}.type`, c.type, CHECKS.filter((x) => allowed.includes(x[0])))}${f}<button class="link" data-a="rm" data-path="${path}" data-i="${i}">✕</button></div>`;
  };
  return `<div class="small muted">Checks <button class="link" data-a="checkAdd" data-path="${path}" data-kind="${kind}">+ add</button></div>${list.map(row).join('')}`;
}

function extractEditor(path: string, list: HttpStep['extract'], grpc: boolean): string {
  return `<div class="small muted">Extract into variables (use later as {{name}}) <button class="link" data-a="exAdd" data-path="${path}">+ add</button></div>${list.map((e, i) => `<div class="kv kv4"><input ${P(`${path}.${i}.var`, e.var)} placeholder="name">${grpc ? '<span class="small muted">JSON path</span>' : sel(`${path}.${i}.from`, e.from, [['json', 'JSON path'], ['regex', 'Regex (group 1)'], ['xpath', 'XPath'], ['header', 'Header']])}<input ${P(`${path}.${i}.expr`, e.expr)} placeholder="${e.from === 'regex' ? 'token=(\\w+)' : e.from === 'xpath' ? '//Token' : e.from === 'header' ? 'Location' : 'data.token'}"><button class="link" data-a="rm" data-path="${path}" data-i="${i}">✕</button></div>`).join('')}`;
}

function httpStep(s: HttpStep, i: number): string {
  const p = `steps.${i}`;
  const b = s.body;
  let body = '';
  switch (b.mode) {
    case 'json': body = `<textarea ${P(`${p}.body.text`, '')} rows="5">${esc(b.text ?? '')}</textarea>`; break;
    case 'raw': body = `<div class="row small">Content-Type <input ${P(`${p}.body.contentType`, b.contentType ?? '')} size="30"></div><textarea data-p="${p}.body.text" rows="5">${esc(b.text ?? '')}</textarea>`; break;
    case 'form': body = kvEditor(`${p}.body.form`, b.form ?? [], 'Form fields (x-www-form-urlencoded)'); break;
    case 'graphql': body = `<div class="small muted">Query</div><textarea data-p="${p}.body.graphql.query" rows="6">${esc(b.graphql?.query ?? '')}</textarea><div class="row small">Operation name <input ${P(`${p}.body.graphql.operationName`, b.graphql?.operationName ?? '')}></div><div class="small muted">Variables (JSON)</div><textarea data-p="${p}.body.graphql.variables" rows="3">${esc(b.graphql?.variables ?? '{}')}</textarea>`; break;
    case 'soap': body = `<div class="card small"><div class="row">WSDL <input id="wsdl-src" placeholder="https://example.com/service?wsdl or a file path (empty: pick a file)" class="grow"><button data-a="wsdlLoad">Load</button></div>
${wsdlOps.length ? `<div class="row"><select id="wsdl-op">${wsdlOps.map((o) => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join('')}</select><select id="wsdl-ver"><option value="">binding's SOAP version</option><option value="1.1">SOAP 1.1</option><option value="1.2">SOAP 1.2</option></select><button class="primary" data-a="wsdlUse" data-i="${i}">Use operation</button></div>` : ''}</div>
<div class="row small">SOAP ${sel(`${p}.body.soap.version`, b.soap?.version ?? '1.1', [['1.1', '1.1 (text/xml + SOAPAction)'], ['1.2', '1.2 (application/soap+xml; action)']])} SOAPAction <input ${P(`${p}.body.soap.action`, b.soap?.action ?? '')} size="40"></div><textarea data-p="${p}.body.soap.envelope" rows="10">${esc(b.soap?.envelope ?? '')}</textarea>`; break;
  }
  const a = s.auth;
  const auth = a.type === 'bearer' ? `secret <input ${P(`${p}.auth.secret`, a.secret)} size="12">` : a.type === 'basic' ? `user <input ${P(`${p}.auth.username`, a.username)} size="12"> password secret <input ${P(`${p}.auth.secret`, a.secret)} size="12">` : a.type === 'apikey' ? `name <input ${P(`${p}.auth.name`, a.name)} size="12"> in ${sel(`${p}.auth.in`, a.in, [['header', 'header'], ['query', 'query']])} secret <input ${P(`${p}.auth.secret`, a.secret)} size="12">` : '';
  return `<div class="row">${sel(`${p}.method`, s.method, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => [m, m] as [string, string]))}<input ${P(`${p}.url`, s.url)} class="grow" placeholder="https://example.com/api/items or {{BASE_URL}}/items"></div>
${kvEditor(`${p}.query`, s.query, 'Query parameters')}${kvEditor(`${p}.headers`, s.headers, 'Headers')}
<div class="row small">Body ${sel(`${p}.body.mode`, b.mode, [['none', 'none'], ['json', 'JSON'], ['form', 'form'], ['raw', 'raw'], ['graphql', 'GraphQL'], ['soap', 'SOAP envelope']])} Auth ${sel(`${p}.auth.type`, a.type, [['none', 'none'], ['bearer', 'Bearer token'], ['basic', 'Basic'], ['apikey', 'API key']])} ${auth}</div>${body}
${checksEditor(`${p}.checks`, s.checks, 'http')}${extractEditor(`${p}.extract`, s.extract, false)}`;
}

function grpcStep(s: GrpcStep, i: number): string {
  const p = `steps.${i}`;
  const methods = grpcMethods.get(i) ?? [];
  return `<div class="row"><input ${P(`${p}.address`, s.address)} placeholder="host:port" size="28"><label><input type="checkbox" data-p="${p}.plaintext"${s.plaintext ? ' checked' : ''}> plaintext (no TLS)</label><label><input type="checkbox" data-p="${p}.reflect" data-r="1"${s.reflect ? ' checked' : ''}> server reflection</label><span class="small">timeout <input ${P(`${p}.timeout`, s.timeout ?? '10s')} size="5"></span></div>
${s.reflect ? '' : `<div class="small muted">.proto files and import paths (one per line) <button class="link" data-a="protoAdd" data-i="${i}">Add .proto files…</button></div><div class="kv" style="grid-template-columns:1fr 1fr"><textarea data-p="${p}.protoFiles" data-t="lines" rows="2">${esc(s.protoFiles.join('\n'))}</textarea><textarea data-p="${p}.importPaths" data-t="lines" rows="2">${esc(s.importPaths.join('\n'))}</textarea></div>`}
<div class="row"><button data-a="grpcList" data-i="${i}">List methods</button>${methods.length ? `<select id="grpc-m-${i}">${methods.map((m) => `<option value="${esc(m.full)}"${m.full === s.method ? ' selected' : ''}>${esc(m.full)}${m.stream ? ' (streaming: not supported by k6 invoke)' : ''}</option>`).join('')}</select><button data-a="grpcUse" data-i="${i}">Use (with a sample request)</button>` : ''}<input ${P(`${p}.method`, s.method)} placeholder="package.Service/Method" class="grow"></div>
<div class="small muted">Request message (JSON)</div><textarea data-p="${p}.message" rows="5">${esc(s.message)}</textarea>${kvEditor(`${p}.metadata`, s.metadata, 'Metadata')}${checksEditor(`${p}.checks`, s.checks, 'grpc')}${extractEditor(`${p}.extract`, s.extract, true)}`;
}

function wsStep(s: WsStep, i: number): string {
  const p = `steps.${i}`;
  return `<div class="row"><input ${P(`${p}.url`, s.url)} class="grow" placeholder="wss://example.com/socket"><span class="small">session at most <input type="number" ${P(`${p}.sessionSeconds`, s.sessionSeconds)} style="width:55px"> s</span></div>${kvEditor(`${p}.headers`, s.headers, 'Headers')}
<div class="small muted">Messages, in order: send, then (optionally) wait for a message containing… (its round trip goes to the ws_rtt metric) <button class="link" data-a="msgAdd" data-i="${i}">+ add</button></div>${s.messages.map((m, k) => `<div class="kv"><input ${P(`${p}.messages.${k}.send`, m.send)} placeholder="send"><input ${P(`${p}.messages.${k}.expect`, m.expect ?? '')} placeholder="expect (optional)"><button class="link" data-a="rm" data-path="${p}.messages" data-i="${k}">✕</button></div>`).join('')}${checksEditor(`${p}.checks`, s.checks, 'ws')}`;
}

function loadEditor(l: LoadProfile): string {
  const f = (k: keyof LoadProfile, label: string, num = true) => `<label class="small">${label} <input ${num ? 'type="number"' : ''} ${P(`load.${k}`, l[k] as string | number)} style="width:${num ? 70 : 60}px"></label>`;
  const byPreset: Record<string, string> = {
    smoke: f('vus', 'VUs') + f('duration', 'duration', false),
    'constant-rps': f('rate', 'iterations per') + f('timeUnit', 'time unit', false) + f('duration', 'for', false) + f('preAllocatedVUs', 'pre-allocated VUs') + f('maxVUs', 'max VUs'),
    breakpoint: f('rate', 'start rate') + f('timeUnit', 'per', false) + f('preAllocatedVUs', 'pre-allocated VUs') + f('maxVUs', 'max VUs'),
    'per-vu-iterations': f('vus', 'VUs') + f('iterations', 'iterations each') + f('duration', 'max duration', false),
    'shared-iterations': f('vus', 'VUs') + f('iterations', 'iterations in all') + f('duration', 'max duration', false),
  };
  const staged = !['smoke', 'constant-rps', 'per-vu-iterations', 'shared-iterations'].includes(l.preset);
  const hint = S.presets.find((p) => p.id === l.preset)?.hint ?? '';
  const chart = staged && l.stages.length ? (() => { let t = 0; const pts: [number, number][] = [[0, l.preset === 'breakpoint' ? l.rate : 0]]; for (const s of l.stages) { t += durS(s.duration); pts.push([t, s.target]); } return lineChart([{ name: l.preset === 'breakpoint' ? 'iterations/s' : 'VUs', color: COLORS.blue, points: pts }], { h: 120, w: 420 }); })() : '';
  return `<div class="row">${sel('load.preset', l.preset, S.presets.map((p) => [p.id, p.name]))}<span class="small muted">${esc(hint)}</span></div><div class="row">${byPreset[l.preset] ?? ''}${staged ? f('gracefulStop', 'graceful ramp-down', false) : ''}</div>
${staged ? `<div class="small muted">Stages (${l.preset === 'breakpoint' ? 'target = iterations per time unit' : 'target = VUs'}) <button class="link" data-a="stageAdd">+ add</button></div>${l.stages.map((s, i) => `<div class="kv" style="grid-template-columns:90px 90px auto"><input ${P(`load.stages.${i}.duration`, s.duration)} placeholder="1m"><input type="number" ${P(`load.stages.${i}.target`, s.target)}><button class="link" data-a="rm" data-path="load.stages" data-i="${i}">✕</button></div>`).join('')}${chart}` : ''}`;
}
function durS(d: string): number { let t = 0; for (const m of String(d).matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) t += Number(m[1]) * ({ h: 3600, m: 60, s: 1, ms: 0.001 } as Record<string, number>)[m[2]]; return t; }

function builder(): string {
  if (!B) return `<p>Start a new test:</p><div class="row">${['http:REST / HTTP', 'graphql:GraphQL', 'soap:SOAP', 'grpc:gRPC', 'ws:WebSocket', 'scenario:Multi-step scenario'].map((x) => { const [p, l] = x.split(':'); return `<button data-a="newTest" data-protocol="${p}">${l}</button>`; }).join('')}</div><p class="muted">Or import: <button data-a="imp" data-kind="openapi">OpenAPI</button> <button data-a="imp" data-kind="postman">Postman</button> <button data-a="imp" data-kind="har">HAR</button> <button data-a="imp" data-kind="k6">k6 script</button></p>`;
  const s = B.spec;
  const steps = s.steps.map((st, i) => `<div class="step"><div class="row"><b>${i + 1}.</b><input ${P(`steps.${i}.name`, st.name)} placeholder="name (shown in results)" size="26"><span class="small muted">${st.type === 'http' ? (st.body.mode === 'graphql' ? 'GraphQL' : st.body.mode === 'soap' ? 'SOAP' : 'HTTP') : st.type === 'grpc' ? 'gRPC' : 'WebSocket'}</span><span class="grow"></span>
<span class="small">think <input type="number" step="0.1" ${P(`steps.${i}.think.min`, st.think?.min ?? 0)} style="width:50px">–<input type="number" step="0.1" ${P(`steps.${i}.think.max`, st.think?.max ?? 0)} style="width:50px"> s</span>${i ? `<button class="link" data-a="stepUp" data-i="${i}">↑</button>` : ''}<button class="link" data-a="rm" data-path="steps" data-i="${i}">✕</button></div>
${st.type === 'http' ? httpStep(st, i) : st.type === 'grpc' ? grpcStep(st, i) : wsStep(st, i)}</div>`).join('');
  const thresholds = `<div class="small muted">Thresholds (the run fails when one is crossed) <button class="link" data-a="thAdd" data-m="${s.protocol === 'grpc' ? 'grpc_req_duration' : 'http_req_duration'}" data-e="p(95)<500">+ p95</button><button class="link" data-a="thAdd" data-m="${s.protocol === 'grpc' ? 'grpc_req_duration' : 'http_req_duration'}" data-e="p(99)<1000">+ p99</button><button class="link" data-a="thAdd" data-m="http_req_failed" data-e="rate<0.01">+ error rate</button><button class="link" data-a="thAdd" data-m="checks" data-e="rate>0.99">+ checks</button><button class="link" data-a="thAdd" data-m="" data-e="">+ other</button></div>
${s.thresholds.map((t, i) => `<div class="kv kv4"><input list="metrics" ${P(`thresholds.${i}.metric`, t.metric)} placeholder="metric"><input ${P(`thresholds.${i}.expr`, t.expr)} placeholder="p(95)<500"><label class="small"><input type="checkbox" data-p="thresholds.${i}.abortOnFail"${t.abortOnFail ? ' checked' : ''}> abort on fail</label><button class="link" data-a="rm" data-path="thresholds" data-i="${i}">✕</button></div>`).join('')}
<datalist id="metrics">${['http_req_duration', 'http_req_waiting', 'http_req_connecting', 'http_req_tls_handshaking', 'http_req_failed', 'http_reqs', 'checks', 'iteration_duration', 'grpc_req_duration', 'ws_connecting', 'ws_session_duration', 'ws_rtt', 'data_received'].map((m) => `<option value="${m}">`).join('')}${s.steps.map((st) => `<option value="http_req_duration{name:${esc(st.name)}}">`).join('')}</datalist>`;
  const secrets = `<div class="small muted">Secrets (values in VS Code's secret storage, given to k6 as environment variables, never in the script) <button class="link" data-a="secretAdd">+ add</button></div>${s.secrets.map((n, i) => `<div class="row"><input ${P(`secrets.${i}`, n)} size="18"><span class="${B!.secretsSet[n] ? 'good' : 'warn'} small">${B!.secretsSet[n] ? 'set' : 'not set'}</span><button data-a="secretSet" data-name="${esc(n)}">Set value…</button><button class="link" data-a="rm" data-path="secrets" data-i="${i}">✕</button></div>`).join('')}`;
  const o = s.options;
  const left = `<div class="row"><input ${P('name', s.name)} class="grow" placeholder="Test name" style="font-size:14px"><input id="b-folder" value="${esc(B.folder)}" placeholder="folder (optional)" size="12"></div>
<div class="row"><button class="primary" data-a="bRun">Run</button><button data-a="bSave">${B.testId ? 'Save' : 'Save to collection…'}</button><input id="b-tags" placeholder="run tags" size="10"><span class="grow"></span><button data-a="newTest" data-protocol="${s.protocol}">New</button></div>
${B.file ? `<div class="small muted">${esc(B.file)}</div>` : ''}
<details${s.steps.length ? '' : ' open'}><summary><b>Import</b> <span class="small muted">curl, OpenAPI, Postman, HAR, k6</span></summary><div class="card"><textarea id="curl" placeholder="curl -X POST https://example.com/api -H 'Content-Type: application/json' -d '{&quot;a&quot;:1}'">${esc(curlText)}</textarea>
<div class="row"><button data-a="imp" data-kind="curl">Import curl</button><button data-a="imp" data-kind="openapi">OpenAPI 3…</button><button data-a="imp" data-kind="postman">Postman v2.1…</button><button data-a="imp" data-kind="har">HAR…</button><button data-a="imp" data-kind="k6">k6 script…</button><label class="small"><input type="checkbox" id="imp-replace"${importReplace ? ' checked' : ''}> replace the steps (else add)</label></div></div></details>
<h3>Steps ${s.steps.length > 1 ? '<span class="small muted">(run in order in each iteration)</span>' : ''}</h3>${steps}
<div class="row small">Add step: <button data-a="stepAdd" data-k="http">HTTP</button><button data-a="stepAdd" data-k="graphql">GraphQL</button><button data-a="stepAdd" data-k="soap">SOAP</button><button data-a="stepAdd" data-k="grpc">gRPC</button><button data-a="stepAdd" data-k="ws">WebSocket</button></div>
<h3>Load profile</h3>${loadEditor(s.load)}<h3>Thresholds</h3>${thresholds}
<h3>Variables and secrets</h3>${kvEditor('env', s.env, 'Variables (defaults in the script; -e NAME=value or an environment overrides them; use as {{NAME}})')}${secrets}
<h3>Options</h3><div class="row small"><label><input type="checkbox" data-p="options.groups"${o.groups ? ' checked' : ''}> a group per step</label><label><input type="checkbox" data-p="options.insecureSkipTLSVerify"${o.insecureSkipTLSVerify ? ' checked' : ''}> skip TLS verification</label><label><input type="checkbox" data-p="options.discardResponseBodies"${o.discardResponseBodies ? ' checked' : ''}> discard bodies</label><label><input type="checkbox" data-p="options.noConnectionReuse"${o.noConnectionReuse ? ' checked' : ''}> no connection reuse</label>User-Agent <input ${P('options.userAgent', o.userAgent ?? '')} size="16"></div>`;
  const right = `<div><div class="row"><b>k6 script</b>${B.custom ? '<span class="warn small">edited by hand: builder changes are not applied</span><button class="link" data-a="bRegen">use the builder\'s version</button>' : '<span class="small muted">generated; edit it here to take over</span>'}<span class="grow"></span><button data-a="bCopy">Copy</button><button data-a="bEditor">Open in editor</button><button data-a="bExport">Export .js…</button></div>
<textarea id="script" spellcheck="false">${esc(B.script)}</textarea></div>`;
  return `<div class="cols"><div>${left}</div>${right}</div>`;
}

function getAt(obj: any, path: string): any { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
function setAt(obj: any, path: string, v: unknown) {
  const ks = path.split('.');
  let o = obj;
  for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null) o[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; o = o[ks[i]]; }
  o[ks[ks.length - 1]] = v;
}

let genTimer: number | undefined;
function regen() {
  if (!B || B.custom) return;
  clearTimeout(genTimer);
  genTimer = window.setTimeout(() => post({ type: 'builder:generate', spec: B!.spec, file: B!.file, seq: ++seq }), 250);
  vs.setState({ B });
}

function normalizeAfterChange(path: string) {
  if (!B) return;
  const m = /^steps\.(\d+)\.(body\.mode|auth\.type)$/.exec(path);
  if (m) {
    const st = B.spec.steps[Number(m[1])] as HttpStep;
    if (m[2] === 'auth.type') {
      const t = st.auth.type;
      st.auth = t === 'bearer' ? { type: 'bearer', secret: 'TOKEN' } : t === 'basic' ? { type: 'basic', username: '', secret: 'BASIC_PASSWORD' } : t === 'apikey' ? { type: 'apikey', name: 'X-API-Key', in: 'header', secret: 'API_KEY' } : { type: 'none' };
      const sec = (st.auth as { secret?: string }).secret;
      if (sec && !B.spec.secrets.includes(sec)) B.spec.secrets.push(sec);
    } else {
      if (st.body.mode === 'graphql' && !st.body.graphql) { st.body.graphql = { query: 'query {\n  __typename\n}', variables: '{}' }; st.method = 'POST'; }
      if (st.body.mode === 'soap' && !st.body.soap) { st.body.soap = { version: '1.1', action: '', envelope: '' }; st.method = 'POST'; }
      if (st.body.mode === 'form' && !st.body.form) st.body.form = [];
    }
  }
  const c = /^(steps\.\d+\.checks\.\d+)\.type$/.exec(path);
  if (c) {
    const ch = getAt(B.spec, c[1]) as Check;
    const fresh: Record<string, Check> = { status: { type: 'status', value: '200' }, bodyContains: { type: 'bodyContains', value: '' }, bodyNotContains: { type: 'bodyNotContains', value: '' }, jsonPath: { type: 'jsonPath', path: '', op: 'exists' }, xpath: { type: 'xpath', path: '', op: 'exists' }, header: { type: 'header', name: '' }, responseTime: { type: 'responseTime', maxMs: 500 }, noSoapFault: { type: 'noSoapFault' }, graphqlNoErrors: { type: 'graphqlNoErrors' }, grpcStatus: { type: 'grpcStatus', value: 'OK' } };
    setAt(B.spec, c[1], fresh[ch.type]);
  }
}

/* ---------- runs ---------- */

function liveView(it: QueueItem): string {
  const l = live.get(it.id);
  if (!l) return `<p class="muted">Starting k6…</p>`;
  const s = l.snapshot;
  const pts = (f: (p: LiveSnapshot['series'][number]) => number): [number, number][] => s.series.map((p) => [p.t, f(p)]);
  const card = (k: string, v: string) => `<div class="card"><div class="l">${k}</div><div class="v">${v}</div></div>`;
  const lat = s.latency;
  const phases = ['http_req_blocked', 'http_req_connecting', 'http_req_tls_handshaking', 'http_req_sending', 'http_req_waiting', 'http_req_receiving', 'http_req_duration', 'grpc_req_duration', 'ws_connecting', 'ws_session_duration', 'ws_rtt', 'iteration_duration'].filter((m) => s.phases[m]);
  return `<div class="cards">${card('Elapsed', fmtSec(s.elapsed))}${card('VUs', `${s.vus} <span class="small muted">max ${s.vusMax}</span>`)}${card('Requests/s', fmtNum(s.series.length ? s.series[s.series.length - 1].rps : s.rps))}${card('Requests', fmtNum(s.requests))}${card('p50', ms(lat.med))}${card('p90', ms(lat['p(90)']))}${card('p95', ms(lat['p(95)']))}${card('p99', ms(lat['p(99)']))}${card('Max', ms(lat.max))}${card('Error rate', pct(s.errRate))}${card('Checks', s.checksAll ? pct(s.checksPass / s.checksAll) : '–')}${card('Iterations', fmtNum(s.iterations))}${card('Data sent / recv', `${bytes(s.sent)} / ${bytes(s.received)}`)}</div>
<div class="charts">${lineChart([{ name: 'p50', color: COLORS.green, points: pts((p) => p.p50) }, { name: 'p95', color: COLORS.orange, points: pts((p) => p.p95) }, { name: 'p99', color: COLORS.red, points: pts((p) => p.p99) }], { title: `Latency (${s.latencyMetric})`, unit: 'ms' })}${lineChart([{ name: 'req/s', color: COLORS.blue, points: pts((p) => p.rps) }, { name: 'VUs', color: COLORS.grey, points: pts((p) => p.vus), dashed: true }], { title: 'Throughput and VUs' })}${lineChart([{ name: 'errors %', color: COLORS.red, points: pts((p) => p.errRate * 100) }], { title: 'Error rate', unit: '%' })}</div>
${phases.length ? `<h3>Phases</h3><table><thead><tr><th>Metric</th><th>avg</th><th>med</th><th>p90</th><th>p95</th><th>p99</th><th>max</th></tr></thead><tbody>${phases.map((m) => { const v = s.phases[m]; return `<tr><td>${m}</td><td>${ms(v.avg)}</td><td>${ms(v.med)}</td><td>${ms(v['p(90)'])}</td><td>${ms(v['p(95)'])}</td><td>${ms(v['p(99)'])}</td><td>${ms(v.max)}</td></tr>`; }).join('')}</tbody></table>` : ''}
<h3>Requests</h3><table><thead><tr><th>Request</th><th>Count</th><th>Failed</th><th>req/s</th><th>med</th><th>p95</th><th>p99</th><th>max</th><th>Statuses</th></tr></thead><tbody>${s.endpoints.map((e) => `<tr><td>${esc(e.method)} ${esc(e.name)}</td><td>${e.count}</td><td class="${e.failed ? 'bad' : ''}">${e.failed}</td><td>${fmtNum(e.rps)}</td><td>${ms(e.med)}</td><td>${ms(e.p95)}</td><td>${ms(e.p99)}</td><td>${ms(e.max)}</td><td class="small">${esc(Object.entries(e.statuses).map(([k, n]) => `${k}×${n}`).join(' '))}</td></tr>`).join('')}</tbody></table>
${l.log.trim() ? `<details><summary class="small">k6 output</summary><pre>${esc(l.log)}</pre></details>` : ''}`;
}

function runs(): string {
  if (detail) return runDetail();
  const q = S.queue;
  const batches = new Set(q.map((i) => i.batchId).filter(Boolean) as string[]);
  const qrows = [...q].reverse().map((it) => {
    const dur = it.startedAt ? fmtSec(((it.finishedAt ? Date.parse(it.finishedAt) : Date.now()) - Date.parse(it.startedAt)) / 1000) : '';
    const l = live.get(it.id)?.snapshot;
    return `<tr class="click${it.id === selItem ? ' sel' : ''}" data-a="selItem" data-id="${it.id}"><td>${esc(it.label)}</td><td class="small">${esc(it.scenario ?? '')}${it.environment ? ` · ${esc(it.environment)}` : ''}</td><td>${st(it.status)}</td><td class="small">${dur}${l && it.status === 'running' ? ` · ${fmtNum(l.rps)} req/s · p95 ${ms(l.latency['p(95)'])}` : ''}${it.message ? ` <span class="bad">${esc(it.message)}</span>` : ''}</td>
<td>${it.status === 'queued' ? `<button data-a="qCancel" data-id="${it.id}">Cancel</button>` : it.status === 'running' ? `<button data-a="qCancel" data-id="${it.id}">Stop</button>` : `<button data-a="qRerun" data-id="${it.id}">Rerun</button>${it.runId ? `<button data-a="openRun" data-id="${it.runId}">Open</button>` : ''}`}</td></tr>`;
  }).join('');
  const running = q.find((i) => i.id === selItem && i.status === 'running') ?? q.find((i) => i.status === 'running');
  const f = filter.toLowerCase();
  const hist = S.runs.filter((r) => !f || `${r.name} ${r.scenario} ${r.environment} ${r.status} ${r.tags.join(' ')}`.toLowerCase().includes(f));
  const hrows = hist.slice(0, 300).map((r) => {
    const isBase = Object.values(S.baselines).includes(r.id);
    const reg = S.regressions[r.id];
    return `<tr class="click" data-a="openRun" data-id="${r.id}"><td><input type="checkbox" data-pick="${r.id}"${picked.has(r.id) ? ' checked' : ''}></td><td class="small">${esc(when(r.at))}</td><td>${esc(r.name)}${isBase ? ' <span class="tag">baseline</span>' : ''}${r.source !== 'local' ? ` <span class="tag">${esc(r.source)}</span>` : ''}</td><td class="small">${esc(r.scenario ?? '')}${r.environment ? ` · ${esc(r.environment)}` : ''}</td><td>${st(r.status)}${reg?.length ? ` <span class="bad" title="${esc(reg.join('\n'))}">▲</span>` : ''}</td><td>${ms(r.p95)}</td><td>${pct(r.errRate)}</td><td>${fmtNum(r.rps)}</td><td class="small">${fmtSec(r.durationSec)}</td><td>${r.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</td></tr>`;
  }).join('');
  return `<h2>Queue</h2><div class="row small">Run at most <input id="q-conc" type="number" min="1" max="16" value="${S.settings.concurrency}" style="width:48px"> at once <button data-a="qConc">Apply</button><button data-a="qStopAll">Stop all</button><button data-a="qClear">Clear finished</button>${[...batches].map((b) => `<button data-a="qRerunFailed" data-id="${b}">Rerun failed (batch ${b.slice(0, 4)})</button><button data-a="batchReport" data-id="${b}">Batch report</button>`).join('')}</div>
${qrows ? `<table><thead><tr><th>Test</th><th>Scenario</th><th>Status</th><th>Progress</th><th></th></tr></thead><tbody>${qrows}</tbody></table>` : '<p class="muted">Nothing queued.</p>'}
${running ? `<h2>Live: ${esc(running.label)}</h2>${liveView(running)}` : ''}
<h2>History</h2><div class="row small"><input id="h-filter" placeholder="filter: name, scenario, tag, status" value="${esc(filter)}" size="30"><button data-a="cmpPicked" ${picked.size === 2 ? '' : 'disabled'}>Compare the 2 picked</button><button data-a="reportPicked" ${picked.size ? '' : 'disabled'}>Report of picked…</button><button data-a="delPicked" ${picked.size ? '' : 'disabled'}>Delete picked</button><span class="grow"></span><button data-a="ciImport">Import run results…</button><button data-a="runsExport" data-f="csv">Export CSV</button><button data-a="runsExport" data-f="json">JSON</button></div>
${hrows ? `<table><thead><tr><th></th><th>When</th><th>Test</th><th>Scenario</th><th>Status</th><th>p95</th><th>Errors</th><th>req/s</th><th>Duration</th><th>Tags</th></tr></thead><tbody>${hrows}</tbody></table>` : '<p class="muted">No runs yet.</p>'}
<div class="row small muted">Keep the last <input id="ret-keep" type="number" min="0" value="${S.settings.keep}" style="width:60px"> runs, none older than <input id="ret-days" type="number" min="0" value="${S.settings.keepDays}" style="width:50px"> days (0 = no limit; baselines are kept) <button data-a="retention">Apply</button></div>`;
}

function runDetail(): string {
  const d = detail!, r = d.record, h = headline(r);
  const isBase = Object.values(S.baselines).includes(r.id);
  const card = (k: string, v: string) => `<div class="card"><div class="l">${k}</div><div class="v">${v}</div></div>`;
  const tests = S.collections.find((c) => c.id === r.collectionId)?.tests.find((t) => t.id === r.testId);
  return `<div class="row"><button data-a="back">← Runs</button><h2 style="margin:0">${esc(r.name)}</h2>${st(r.status)}<span class="small muted">${esc(when(r.at))} · ${fmtSec(r.durationSec)}${r.scenario ? ` · ${esc(r.scenario)}` : ''}${r.environment ? ` · ${esc(r.environment)}` : ''}${r.k6Version ? ` · k6 ${esc(r.k6Version)}` : ''} · ${esc(r.source)}</span></div>
<div class="row"><button data-a="rerunRun" data-id="${r.id}" class="primary">Run again</button>${tests && tests.scenarios.length > 1 ? `<select id="rr-sc">${tests.scenarios.map((s) => `<option>${esc(s.name)}</option>`).join('')}</select><button data-a="rerunWith" data-id="${r.id}">Run with this scenario</button>` : ''}
<button data-a="baseline" data-id="${r.id}" data-on="${!isBase}">${isBase ? 'Clear baseline' : 'Set as baseline'}</button>${d.baselineId ? `<button data-a="cmpBase" data-a2="${d.baselineId}" data-id="${r.id}">Compare with ${d.refKind === 'baseline' ? 'baseline' : 'reference'}</button>` : ''}
<span class="grow"></span>Export: <button data-a="exp" data-f="html" data-id="${r.id}">HTML report</button><button data-a="exp" data-f="md" data-id="${r.id}">Markdown</button><button data-a="exp" data-f="json" data-id="${r.id}">JSON</button><button data-a="exp" data-f="csv" data-id="${r.id}">CSV</button><button data-a="exp" data-f="junit" data-id="${r.id}">JUnit</button><button class="danger" data-a="delRun" data-id="${r.id}">Delete</button></div>
<div class="row small">Tags <input id="rd-tags" value="${esc(r.tags.join(', '))}" size="24"> Notes <input id="rd-notes" value="${esc(r.notes)}" class="grow"><button data-a="saveMeta" data-id="${r.id}">Save</button></div>
${d.regressions.length ? `<div class="card bad"><b>Regressions vs ${d.refKind === 'baseline' ? 'the baseline' : 'recent runs'}:</b> ${d.regressions.map((x) => esc(x.message)).join(' · ')}</div>` : d.refKind ? `<div class="small good">No regression vs ${d.refKind === 'baseline' ? 'the baseline' : 'recent runs'}.</div>` : ''}
<div class="cards">${card('Requests', fmtNum(h.requests))}${card('Throughput', `${fmtNum(h.rps)}/s`)}${card('p50', ms(h.p50))}${card('p95', ms(h.p95))}${card('p99', ms(h.p99))}${card('Max', ms(h.max))}${card('Error rate', pct(h.errRate))}${card('Checks', pct(h.checksRate))}${card('Peak VUs', fmtNum(h.vusMax))}${card('Iterations', fmtNum(h.iterations))}${card('Data sent / recv', `${bytes(r.metrics.data_sent?.values.count ?? 0)} / ${bytes(r.metrics.data_received?.values.count ?? 0)}`)}</div>
<h3>Thresholds</h3>${thresholdsTable(r).replace(/class="pass"/g, 'class="good"').replace(/class="fail"/g, 'class="bad"')}<h3>Over time</h3>${runCharts(r, COLORS)}<h3>Requests</h3>${endpointsTable(r).replace(/class="fail"/g, 'class="bad"')}
<h3>Status codes</h3><p>${Object.entries(r.statusCodes).map(([k, n]) => `<span class="tag">${esc(k)} × ${n}</span>`).join(' ') || '–'}</p><h3>Timing phases</h3>${phasesTable(r)}<h3>Checks</h3>${checksTable(r).replace(/class="fail"/g, 'class="bad"')}<h3>Errors</h3>${errorsTable(r)}
${r.log ? `<details><summary class="small">k6 output (end)</summary><pre>${esc(r.log)}</pre></details>` : ''}${r.hosts?.length ? `<p class="small muted">Hosts: ${r.hosts.map(esc).join(', ')} · script ${esc(r.script ?? '')}</p>` : ''}`;
}

/* ---------- compare ---------- */

function compare(): string {
  const opts = (v: string) => S.runs.map((r) => `<option value="${r.id}"${r.id === v ? ' selected' : ''}>${esc(when(r.at))} · ${esc(r.name)} ${esc(r.scenario ?? '')} (${esc(r.status)})</option>`).join('');
  const body = cmp.data ? compareHtml(cmp.data.a, cmp.data.b).replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, '') : '<p class="muted">Pick two runs (A is the reference).</p>';
  return `<div class="row">A <select id="cmp-a"><option value="">–</option>${opts(cmp.a)}</select> B <select id="cmp-b"><option value="">–</option>${opts(cmp.b)}</select><button class="primary" data-a="cmpGo">Compare</button><button data-a="cmpExport">Export HTML…</button></div><div class="cmp">${body}</div>`;
}

/* ---------- events ---------- */

function colById(id: string) { return S.collections.find((c) => c.id === id); }
function saveCol(c: Collection) { post({ type: 'collection:update', collection: c }); }

main.addEventListener('click', (ev) => {
  const t = ev.target as HTMLElement;
  if (t.matches('input[type=checkbox][data-pick]')) { const id = t.dataset.pick!; if ((t as HTMLInputElement).checked) picked.add(id); else picked.delete(id); ev.stopPropagation(); render(); return; }
  if (t.closest('input,select,textarea') && !t.closest('[data-a]')?.matches('button')) return;
  const el = t.closest<HTMLElement>('[data-a]');
  if (!el) return;
  const a = el.dataset.a!, id = el.dataset.id ?? '';
  const spec = B?.spec;
  const arr = (path: string) => getAt(spec, path) as unknown[];
  switch (a) {
    case 'newTest': post({ type: 'builder:new', protocol: el.dataset.protocol }); B = null; pendingCol = el.dataset.col ?? null; break;
    case 'openRun': post({ type: 'run:open', id }); break;
    case 'rerunRun': post({ type: 'run:rerun', id }); break;
    case 'rerunWith': post({ type: 'run:rerun', id, scenario: ($('rr-sc') as HTMLSelectElement).value }); break;
    case 'ciImport': post({ type: 'ci:import' }); break;
    case 'settings': post({ type: 'settings', query: el.dataset.q }); break;
    case 'selCol': selCol = id; render(); break;
    case 'colNew': post({ type: 'collection:new' }); break;
    case 'colImport': post({ type: 'collection:import' }); break;
    case 'colExport': post({ type: 'collection:export', id }); break;
    case 'colDelete': post({ type: 'collection:delete', id }); break;
    case 'colRename': { const c = colById(id); if (c) { c.name = ($('col-name') as HTMLInputElement).value || c.name; saveCol(c); } break; }
    case 'runCol': case 'runFolder': post({ type: 'run:collection', collectionId: id, folder: a === 'runFolder' ? el.dataset.folder : undefined, scenario: ($('run-sc') as HTMLSelectElement).value, environment: ($('run-env') as HTMLSelectElement).value, parallel: Number(($('run-par') as HTMLInputElement).value) || 1, tags: tagsOf('run-tags') }); toast('Queued: see Runs.'); break;
    case 'runTest': { const c = colById(el.dataset.col!); const tst = c?.tests.find((x) => x.id === id); post({ type: 'run:test', collectionId: el.dataset.col, testId: id, label: tst?.name, scenario: (main.querySelector(`[data-c="sc-${id}"]`) as HTMLSelectElement)?.value, environment: ($('run-env') as HTMLSelectElement)?.value, tags: tagsOf('run-tags') }); toast('Queued: see Runs.'); break; }
    case 'openTest': post({ type: 'test:open', collectionId: el.dataset.col, testId: id }); break;
    case 'openTestEditor': post({ type: 'test:open', collectionId: el.dataset.col, testId: id, editor: true }); break;
    case 'testRemove': post({ type: 'test:remove', collectionId: el.dataset.col, testId: id }); break;
    case 'testAdd': post({ type: 'test:add', collectionId: id }); break;
    case 'ciExport': post({ type: 'ci:export', collectionId: id, scenario: ($('run-sc') as HTMLSelectElement).value, environment: ($('run-env') as HTMLSelectElement).value }); break;
    case 'scAdd': { const c = colById(el.dataset.col!); const tst = c?.tests.find((x) => x.id === id); if (c && tst) { tst.scenarios.push({ name: `Scenario ${tst.scenarios.length + 1}`, load: { preset: 'average', vus: 20, duration: '5m', iterations: 10, rate: 10, timeUnit: '1s', preAllocatedVUs: 10, maxVUs: 50, stages: [{ duration: '1m', target: 20 }, { duration: '3m', target: 20 }, { duration: '1m', target: 0 }], gracefulStop: '30s' }, env: [] }); saveCol(c); } break; }
    case 'scDel': { const c = colById(el.dataset.col!); const tst = c?.tests.find((x) => x.id === id); if (c && tst) { tst.scenarios.splice(Number(el.dataset.i), 1); saveCol(c); } break; }
    case 'scLoad': { const c = colById(el.dataset.col!); const sc = c?.tests.find((x) => x.id === id)?.scenarios[Number(el.dataset.i)]; if (c && sc) { sc.load = { preset: 'smoke', vus: 1, duration: '30s', iterations: 10, rate: 10, timeUnit: '1s', preAllocatedVUs: 10, maxVUs: 50, stages: [], gracefulStop: '30s' }; saveCol(c); } break; }
    case 'scSave': { const c = colById(el.dataset.col!); if (c) { readScenarios(c); saveCol(c); } break; }
    case 'envAdd': { const c = colById(selCol!); if (c) { c.environments.push({ name: `env${c.environments.length + 1}`, vars: [], secrets: [] }); saveCol(c); } break; }
    case 'envDel': { const c = colById(selCol!); if (c) { c.environments.splice(Number(el.dataset.i), 1); saveCol(c); } break; }
    case 'envSave': { const c = colById(id); if (c) { readEnvs(c); saveCol(c); } break; }
    case 'envSecret': post({ type: 'collection:secret', collectionId: el.dataset.col, environment: el.dataset.env, name: el.dataset.name }); break;
    case 'schSave': { const c = colById(id); if (c) { c.schedule = { enabled: ($('sch-on') as HTMLInputElement).checked, everyMinutes: Math.max(5, Number(($('sch-min') as HTMLInputElement).value) || 60), scenario: ($('sch-sc') as HTMLSelectElement).value, environment: ($('sch-env') as HTMLSelectElement).value }; saveCol(c); } break; }
    // builder
    case 'kvAdd': arr(el.dataset.path!) ?? setAt(spec, el.dataset.path!, []); (getAt(spec, el.dataset.path!) as KV[]).push({ name: '', value: '' }); render(); regen(); break;
    case 'rm': arr(el.dataset.path!).splice(Number(el.dataset.i), 1); render(); regen(); break;
    case 'checkAdd': arr(el.dataset.path!).push(el.dataset.kind === 'grpc' ? { type: 'grpcStatus', value: 'OK' } : el.dataset.kind === 'ws' ? { type: 'status', value: '101' } : { type: 'status', value: '200' }); render(); regen(); break;
    case 'exAdd': arr(el.dataset.path!).push({ var: '', from: 'json', expr: '' }); render(); regen(); break;
    case 'msgAdd': (spec!.steps[Number(el.dataset.i)] as WsStep).messages.push({ send: '', expect: '' }); render(); regen(); break;
    case 'stageAdd': spec!.load.stages.push({ duration: '1m', target: 10 }); render(); regen(); break;
    case 'thAdd': spec!.thresholds.push({ metric: el.dataset.m ?? '', expr: el.dataset.e ?? '' }); render(); regen(); break;
    case 'secretAdd': spec!.secrets.push(`SECRET_${spec!.secrets.length + 1}`); render(); regen(); break;
    case 'secretSet': post({ type: 'builder:secret', name: el.dataset.name }); break;
    case 'stepAdd': addStep(el.dataset.k!); break;
    case 'stepUp': { const i = Number(el.dataset.i); const s = spec!.steps; [s[i - 1], s[i]] = [s[i], s[i - 1]]; render(); regen(); break; }
    case 'imp': {
      importReplace = ($('imp-replace') as HTMLInputElement | null)?.checked ?? true;
      curlText = ($('curl') as HTMLTextAreaElement | null)?.value ?? '';
      if (el.dataset.kind === 'curl' && !curlText.trim()) { toast('Paste a curl command first.'); break; }
      post({ type: 'builder:import', kind: el.dataset.kind, text: el.dataset.kind === 'curl' ? curlText : undefined, replace: importReplace });
      break;
    }
    case 'wsdlLoad': post({ type: 'soap:load', source: ($('wsdl-src') as HTMLInputElement).value }); break;
    case 'wsdlUse': post({ type: 'soap:pick', id: ($('wsdl-op') as HTMLSelectElement).value, version: ($('wsdl-ver') as HTMLSelectElement).value, stepIndex: Number(el.dataset.i) }); break;
    case 'protoAdd': post({ type: 'grpc:addProto', stepIndex: Number(el.dataset.i) }); break;
    case 'grpcList': post({ type: 'grpc:list', stepIndex: Number(el.dataset.i), step: spec!.steps[Number(el.dataset.i)], file: B!.file }); toast('Listing methods…'); break;
    case 'grpcUse': { const i = Number(el.dataset.i); const full = ($(`grpc-m-${i}`) as HTMLSelectElement).value; const m = grpcMethods.get(i)?.find((x) => x.full === full); const s = spec!.steps[i] as GrpcStep; s.method = full; if (m) s.message = m.sample; render(); regen(); break; }
    case 'bRun': post({ type: 'builder:run', spec: B!.spec, script: scriptNow(), custom: B!.custom, name: B!.spec.name, file: B!.file, tags: tagsOf('b-tags') }); break;
    case 'bSave': post({ type: 'builder:save', spec: B!.spec, script: scriptNow(), custom: B!.custom, name: B!.spec.name, folder: ($('b-folder') as HTMLInputElement).value, collectionId: B!.collectionId ?? pendingCol, testId: B!.testId }); break;
    case 'bCopy': post({ type: 'builder:copy', script: scriptNow() }); break;
    case 'bEditor': post({ type: 'builder:openEditor', script: scriptNow(), file: B!.file }); break;
    case 'bExport': post({ type: 'builder:export', script: scriptNow(), name: B!.spec.name }); break;
    case 'bRegen': B!.custom = false; regen(); render(); break;
    // runs
    case 'selItem': selItem = id; render(); break;
    case 'qCancel': post({ type: 'queue:cancel', id }); break;
    case 'qRerun': post({ type: 'queue:rerun', id }); break;
    case 'qRerunFailed': post({ type: 'queue:rerunFailed', batchId: id }); break;
    case 'batchReport': { const ids = S.queue.filter((i) => i.batchId === id && i.runId).map((i) => i.runId!); askReport(ids, `Collection run ${new Date().toLocaleString()}`); break; }
    case 'qStopAll': post({ type: 'queue:stopAll' }); break;
    case 'qClear': post({ type: 'queue:clear' }); break;
    case 'qConc': post({ type: 'queue:concurrency', n: Number(($('q-conc') as HTMLInputElement).value) }); break;
    case 'retention': post({ type: 'retention', keep: ($('ret-keep') as HTMLInputElement).value, keepDays: ($('ret-days') as HTMLInputElement).value }); break;
    case 'runsExport': post({ type: 'runs:export', format: el.dataset.f }); break;
    case 'cmpPicked': { const [x, y] = [...picked].map((i) => S.runs.find((r) => r.id === i)!).sort((p, q2) => p.at.localeCompare(q2.at)); cmp = { a: x.id, b: y.id }; tab = 'compare'; post({ type: 'compare', a: x.id, b: y.id }); render(); break; }
    case 'reportPicked': askReport([...picked], 'Perf runs'); break;
    case 'delPicked': post({ type: 'run:delete', ids: [...picked] }); picked.clear(); break;
    case 'back': detail = null; render(); break;
    case 'baseline': post({ type: 'run:baseline', id, on: el.dataset.on === 'true' }); break;
    case 'cmpBase': cmp = { a: el.dataset.a2!, b: id }; tab = 'compare'; post({ type: 'compare', a: cmp.a, b: cmp.b }); detail = null; render(); break;
    case 'exp': post({ type: 'run:export', id, format: el.dataset.f }); break;
    case 'delRun': post({ type: 'run:delete', ids: [id] }); detail = null; break;
    case 'saveMeta': post({ type: 'run:update', id, tags: tagsOf('rd-tags'), notes: ($('rd-notes') as HTMLInputElement).value }); if (detail) { detail.record.tags = tagsOf('rd-tags'); detail.record.notes = ($('rd-notes') as HTMLInputElement).value; } toast('Saved.'); break;
    case 'cmpGo': cmp.a = ($('cmp-a') as HTMLSelectElement).value; cmp.b = ($('cmp-b') as HTMLSelectElement).value; if (cmp.a && cmp.b) post({ type: 'compare', a: cmp.a, b: cmp.b }); break;
    case 'cmpExport': if (cmp.a && cmp.b) post({ type: 'compare', a: cmp.a, b: cmp.b, export: true }); break;
  }
});

let pendingCol: string | null = null;
const tagsOf = (id: string) => ((document.getElementById(id) as HTMLInputElement | null)?.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const scriptNow = () => (B!.custom ? ($('script') as HTMLTextAreaElement).value : B!.script);

function askReport(ids: string[], title: string) {
  if (!ids.length) { toast('No finished runs to report.'); return; }
  post({ type: 'batch:report', ids, title });
}

function addStep(kind: string) {
  if (!B) return;
  // The same blank steps as the extension host's model (kept small here).
  const base: Record<string, Step> = {
    http: { type: 'http', name: `Request ${B.spec.steps.length + 1}`, method: 'GET', url: 'https://example.com/', query: [], headers: [], body: { mode: 'none' }, auth: { type: 'none' }, checks: [{ type: 'status', value: '2xx' }], extract: [] },
    graphql: { type: 'http', name: 'GraphQL query', method: 'POST', url: 'https://example.com/graphql', query: [], headers: [], body: { mode: 'graphql', graphql: { query: 'query {\n  __typename\n}', variables: '{}' } }, auth: { type: 'none' }, checks: [{ type: 'status', value: '200' }, { type: 'graphqlNoErrors' }], extract: [] },
    soap: { type: 'http', name: 'SOAP call', method: 'POST', url: 'https://example.com/soap', query: [], headers: [], body: { mode: 'soap', soap: { version: '1.1', action: '', envelope: '' } }, auth: { type: 'none' }, checks: [{ type: 'status', value: '200' }, { type: 'noSoapFault' }], extract: [] },
    grpc: { type: 'grpc', name: 'gRPC call', address: 'grpcb.in:9001', plaintext: false, reflect: true, protoFiles: [], importPaths: [], method: '', message: '{}', metadata: [], timeout: '10s', checks: [{ type: 'grpcStatus', value: 'OK' }], extract: [] },
    ws: { type: 'ws', name: 'WebSocket', url: 'wss://example.com/socket', headers: [], messages: [{ send: 'ping', expect: '' }], sessionSeconds: 5, checks: [{ type: 'status', value: '101' }] },
  };
  B.spec.steps.push(base[kind] ?? base.http);
  if (B.spec.steps.length > 1) { B.spec.protocol = 'scenario'; B.spec.options.groups = true; }
  render(); regen();
}

function readScenarios(c: Collection) {
  main.querySelectorAll<HTMLInputElement>('[data-sc]').forEach((inp) => {
    const [tid, i, key] = inp.dataset.sc!.split(':');
    const sc = c.tests.find((t) => t.id === tid)?.scenarios[Number(i)];
    if (!sc) return;
    const v = inp.value;
    if (key === 'name') sc.name = v.trim() || sc.name;
    else if (key === 'env') sc.env = parseKv(v);
    else if (key === 'thresholds') sc.thresholds = v.split(';').map((x) => x.trim()).filter(Boolean).map((x) => { const abort = /\sabort$/.test(x); const y = x.replace(/\sabort$/, ''); const k = y.indexOf(' '); return { metric: y.slice(0, k), expr: y.slice(k + 1).trim(), ...(abort ? { abortOnFail: true } : {}) }; }).filter((t) => t.metric && t.expr);
    else if (sc.load) {
      if (key === 'preset') sc.load.preset = v as LoadProfile['preset'];
      else if (key === 'vus') sc.load.vus = Number(v) || 1;
      else if (key === 'rate') sc.load.rate = Number(v) || 1;
      else if (key === 'duration') sc.load.duration = v;
      else if (key === 'stages') sc.load.stages = v.split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [d, t] = x.split(':'); return { duration: d.trim(), target: Number(t) || 0 }; });
    }
  });
}

function readEnvs(c: Collection) {
  main.querySelectorAll<HTMLInputElement>('[data-env]').forEach((inp) => {
    if (inp.tagName === 'BUTTON') return;
    const [i, key] = inp.dataset.env!.split(':');
    const e = c.environments[Number(i)];
    if (!e || !key) return;
    if (key === 'name') e.name = inp.value.trim() || e.name;
    else if (key === 'vars') e.vars = parseKv(inp.value);
    else if (key === 'secrets') e.secrets = inp.value.split(',').map((x) => x.trim()).filter(Boolean);
  });
}

function onEdit(ev: Event, structural: boolean) {
  const t = ev.target as HTMLInputElement;
  if (t.id === 'h-filter') { filter = t.value; if (structural) render(); return; }
  if (t.id === 'script' && B) { if (t.value !== B.script) { if (!B.custom) { B.custom = true; renderTabs(); } B.script = t.value; } return; }
  if (t.id === 'curl') { curlText = t.value; return; }
  if (t.id === 'b-folder' && B) { B.folder = t.value; return; }
  const p = t.dataset.p;
  if (!p || !B) return;
  let v: unknown = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
  if (t.dataset.t === 'lines') v = t.value.split('\n').map((x) => x.trim()).filter(Boolean);
  if (/^steps\.\d+\.think\.(min|max)$/.test(p)) { const st = getAt(B.spec, p.replace(/\.think\..*$/, '')); st.think ??= { min: 0, max: 0 }; }
  setAt(B.spec, p, v);
  if (p === 'load.preset') { post({ type: 'builder:preset', preset: v, metric: B.spec.protocol === 'grpc' ? 'grpc_req_duration' : B.spec.protocol === 'ws' ? 'ws_connecting' : 'http_req_duration', failedMetric: B.spec.protocol === 'grpc' || B.spec.protocol === 'ws' ? '' : 'http_req_failed' }); return; }
  normalizeAfterChange(p);
  if (structural && (t.dataset.r || t.type === 'checkbox')) render();
  regen();
}
main.addEventListener('input', (e) => onEdit(e, false));
main.addEventListener('change', (e) => {
  const t = e.target as HTMLElement;
  if (t.dataset.a === 'testFolder') { const c = colById(t.dataset.col!); const tst = c?.tests.find((x) => x.id === t.dataset.id); if (c && tst) { tst.folder = (t as HTMLInputElement).value.trim().replace(/^\/+|\/+$/g, ''); saveCol(c); } return; } if (t.dataset.r || (t as HTMLInputElement).type === 'checkbox' || t.id === 'h-filter') onEdit(e, true);
});
$('tabs').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
  if (b) { tab = b.dataset.tab as Tab; if (tab !== 'runs') detail = null; render(); return; }
  if ((e.target as HTMLElement).closest('[data-a="k6dl"]')) post({ type: 'k6:download' });
});

window.addEventListener('message', (ev: MessageEvent<any>) => {
  const m = ev.data;
  switch (m.type) {
    case 'state': S = m; if (detail && !S.runs.some((r) => r.id === detail!.record.id)) detail = null; for (const id of [...picked]) if (!S.runs.some((r) => r.id === id)) picked.delete(id); render(); break;
    case 'queue': S.queue = m.items; if (tab === 'runs' || tab === 'dashboard') render(); else renderTabs(); break;
    case 'live': live.set(m.itemId, { snapshot: m.snapshot, log: m.log }); if (tab === 'runs' && !detail) render(); break;
    case 'tab': tab = m.tab; if (m.select) selItem = m.select; detail = null; render(); break;
    case 'run': detail = { record: m.record, regressions: m.regressions, refKind: m.refKind, baselineId: m.baselineId }; tab = 'runs'; render(); break;
    case 'toast': toast(m.message, m.kind); break;
    case 'builder': B = { spec: m.spec, script: m.script, custom: m.custom, file: m.file, collectionId: m.collectionId ?? pendingCol ?? undefined, testId: m.testId, secretsSet: m.secretsSet ?? {}, folder: B?.testId === m.testId && B ? B.folder : (S.collections.find((c) => c.id === m.collectionId)?.tests.find((t) => t.id === m.testId)?.folder ?? '') }; grpcMethods.clear(); tab = 'builder'; render(); break;
    case 'script': if (B && !B.custom && m.seq === seq) { B.script = m.script; const ta = document.getElementById('script') as HTMLTextAreaElement | null; if (ta && document.activeElement !== ta) ta.value = m.script; } break;
    case 'preset': if (B) { B.spec.load = m.load; if (!B.spec.thresholds.length || confirmReplaceThresholds()) B.spec.thresholds = m.thresholds; render(); regen(); } break;
    case 'imported': if (B) {
      if (m.replace) B.spec.steps = m.steps; else B.spec.steps.push(...m.steps);
      for (const e of m.env) if (!B.spec.env.some((x) => x.name === e.name)) B.spec.env.push(e);
      for (const s of m.secrets) if (!B.spec.secrets.includes(s)) { B.spec.secrets.push(s); B.secretsSet[s] = true; }
      if (B.spec.steps.length > 1) { B.spec.protocol = 'scenario'; B.spec.options.groups = true; }
      render(); regen();
      toast(`Imported ${m.steps.length} request(s).${m.notes.length ? ` ${m.notes.join(' ')}` : ''}`);
    } break;
    case 'secretSet': if (B) { B.secretsSet[m.name] = m.set; render(); } break;
    case 'wsdl': wsdlOps = m.operations; render(); break;
    case 'soapOp': if (B) { const s = B.spec.steps[m.stepIndex] as HttpStep; s.body = { mode: 'soap', soap: { version: m.version, action: m.action, envelope: m.envelope } }; s.method = 'POST'; if (m.url) s.url = m.url; s.name = m.name; render(); regen(); } break;
    case 'grpcProto': if (B) { const s = B.spec.steps[m.stepIndex] as GrpcStep; s.protoFiles = [...new Set([...s.protoFiles, ...m.files])]; s.importPaths = [...new Set([...s.importPaths, ...m.importPaths])]; render(); regen(); } break;
    case 'grpcMethods': grpcMethods.set(m.stepIndex, m.methods); toast(`${m.methods.length} method(s).`); render(); break;
    case 'compareData': cmp.data = { a: m.a, b: m.b }; tab = 'compare'; render(); break;
  }
});

function confirmReplaceThresholds() { return true; }

// Restore the builder after VS Code reloads the page.
const saved = vs.getState()?.B as Builder | undefined;
if (saved?.spec) B = saved;
render();
post({ type: 'ready' });
