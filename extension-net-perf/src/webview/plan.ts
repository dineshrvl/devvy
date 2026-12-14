/**
 * The Dmeter Test Plan page: a JMeter-style tree editor (drag and drop, enable/disable, copy/paste,
 * add by category, a property form per element), the generated k6 script (view and edit), and the run:
 * Start / Shutdown / Stop, live Summary and Aggregate tables, charts, the View Results Tree, per-node
 * status, the log; plus the load nodes. It talks to its host only through src/ui/planProtocol.ts, with no
 * network access of its own (the webview's content security policy allows none).
 */
import { CATEGORY_LABEL, TYPE, TYPES, canContain, type Category, type Field, type PropValue, type Row } from '../core/plan/catalog';
import { cloneNode, findNode, moveNode, newNode, type PlanNode } from '../core/plan/model';
import type { ImportReport } from '../core/plan/jmx';
import type { LabelRow } from '../core/run/planStats';
import type { RecordedSample, SessionTick } from '../core/run/session';
import type { FromPlanPage, NodeView, ToPlanPage } from '../ui/planProtocol';

interface Bridge { postMessage(m: unknown): void; getState(): any; setState(s: unknown): void }
declare const acquireVsCodeApi: (() => Bridge) | undefined;
/** VS Code's webview API, or the bridge a desktop shell puts on window. */
const bridge: Bridge = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : (window as unknown as { dmeterBridge: Bridge }).dmeterBridge;
const send = (m: FromPlanPage) => bridge.postMessage(m);

type Tab = 'props' | 'script' | 'summary' | 'aggregate' | 'tree' | 'charts' | 'nodes' | 'log' | 'import';
const S = {
  plan: newNode('TestPlan') as PlanNode, path: '' as string | undefined, dirty: false, sel: '', clip: null as PlanNode | null,
  tab: 'props' as Tab, script: '', scriptEdited: false, warnings: [] as string[], seq: 0,
  nodes: [] as NodeView[], busy: {} as Record<string, string>, tick: null as SessionTick | null, sample: null as RecordedSample | null,
  report: null as ImportReport | null, where: 'local', labels: '', tunnels: '', picked: new Set<string>(), editNode: null as Partial<NodeView> | null, secrets: {} as Record<string, boolean>,
  collapsed: new Set<string>(),
};
const saved = bridge.getState?.();
if (saved?.tab) S.tab = saved.tab;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null;
const fmt = (v: number, d = 1) => (Number.isFinite(v) ? (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(d)) : '-');
const app = document.getElementById('app')!;

/* ---------- plan edits ---------- */

let changeTimer: ReturnType<typeof setTimeout> | undefined;
function changed(redraw = true) {
  S.dirty = true;
  S.scriptEdited = false;
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => send({ type: 'plan:changed', plan: S.plan }), 400);
  if (redraw) render();
}
const selNode = () => findNode(S.plan, S.sel)?.node ?? S.plan;

function addChild(type: string) {
  const parent = selNode();
  const target = canContain(parent.type, type) ? parent : findNode(S.plan, parent.id)?.parent;
  if (!target || !canContain(target.type, type)) return toast(`A ${TYPE.get(type)?.label} cannot go there.`, 'error');
  const n = newNode(type);
  target.children.push(n);
  S.collapsed.delete(target.id);
  S.sel = n.id; S.tab = 'props';
  changed();
}
function remove() {
  const f = findNode(S.plan, S.sel);
  if (!f?.parent) return;
  f.parent.children.splice(f.index, 1);
  S.sel = f.parent.children[Math.min(f.index, f.parent.children.length - 1)]?.id ?? f.parent.id;
  changed();
}
function paste() {
  if (!S.clip) return;
  const n = cloneNode(S.clip);
  const at = selNode();
  if (canContain(at.type, n.type)) at.children.push(n);
  else {
    const f = findNode(S.plan, at.id);
    if (!f?.parent || !canContain(f.parent.type, n.type)) return toast(`A ${TYPE.get(n.type)?.label ?? n.type} cannot go there.`, 'error');
    f.parent.children.splice(f.index + 1, 0, n);
  }
  S.sel = n.id;
  changed();
}
function duplicate() {
  const f = findNode(S.plan, S.sel);
  if (!f?.parent) return;
  const n = cloneNode(f.node);
  f.parent.children.splice(f.index + 1, 0, n);
  S.sel = n.id;
  changed();
}
function shift(d: -1 | 1) {
  const f = findNode(S.plan, S.sel);
  if (!f?.parent) return;
  const j = f.index + d;
  if (j < 0 || j >= f.parent.children.length) return;
  f.parent.children.splice(f.index, 1);
  f.parent.children.splice(j, 0, f.node);
  changed();
}
function toggle(id = S.sel) { const n = findNode(S.plan, id)?.node; if (n && n !== S.plan) { n.enabled = !n.enabled; changed(); } }

/* ---------- toolbar ---------- */

const running = () => !!S.tick && ['starting', 'running', 'stopping'].includes(S.tick.state);
function target() {
  return {
    where: S.where === 'local' ? 'local' as const : 'nodes' as const,
    nodeIds: S.where === 'picked' ? [...S.picked] : undefined,
    labels: S.where === 'labels' ? S.labels.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
    tunnels: S.tunnels.split(',').map((t) => /^\s*(\d+):([^:\s]+):(\d+)\s*$/.exec(t)).filter((m): m is RegExpExecArray => !!m).map((m) => ({ remotePort: Number(m[1]), host: m[2], port: Number(m[3]) })),
  };
}
function toolbar(): string {
  const t = S.tick, r = running();
  return `<header class="bar">
  <button data-a="new" title="New Test Plan">New</button><button data-a="open" title="Open a .jmx file">Open…</button><button data-a="save" title="Save the .jmx (and the generated .k6.js next to it)">Save</button><button data-a="saveAs">Save as…</button>
  <span class="sep"></span>
  <label>Run on <select id="where"><option value="local"${S.where === 'local' ? ' selected' : ''}>this computer</option><option value="all"${S.where === 'all' ? ' selected' : ''}>all nodes (${S.nodes.length})</option><option value="picked"${S.where === 'picked' ? ' selected' : ''}>picked nodes (${S.picked.size})</option><option value="labels"${S.where === 'labels' ? ' selected' : ''}>nodes with labels…</option></select></label>
  ${S.where === 'labels' ? `<input id="labels" placeholder="label1, label2" value="${esc(S.labels)}" size="14">` : ''}
  <button class="primary" data-a="start" ${r ? 'disabled' : ''} title="Start (Ctrl+R)">▶ Start</button>
  <button data-a="shutdown" ${r ? '' : 'disabled'} title="Shutdown: let iterations finish, run teardown">Shutdown</button>
  <button data-a="stop" class="danger" ${r ? '' : 'disabled'} title="Stop now">■ Stop</button>
  <span class="state ${esc(t?.state ?? '')}">${t ? `${esc(t.name)}: <b>${esc(t.state)}</b> · ${fmt(t.stats.elapsed, 0)} s · ${t.stats.vus} threads · ${t.stats.count} samples · ${fmt(t.stats.rps)}/s · ${t.stats.errPct.toFixed(2)} % errors` : ''}</span>
  <span class="grow"></span><span class="muted small">${esc(S.path || 'unsaved plan')}${S.dirty ? ' •' : ''}</span>
</header>`;
}

/* ---------- tree ---------- */

const CAT_ICON: Record<string, string> = { plan: '▣', threads: '👥', sampler: '⇄', controller: '⑂', config: '⚙', pre: '↦', post: '↤', assertion: '✓', timer: '⏱', listener: '👂', fragment: '❖', unsupported: '⚠' };
function treeRows(n: PlanNode, depth: number, out: string[]) {
  const t = TYPE.get(n.type);
  const cat = t?.category ?? 'unsupported';
  const open = !S.collapsed.has(n.id);
  out.push(`<div class="node${n.id === S.sel ? ' sel' : ''}${n.enabled ? '' : ' off'}" draggable="${n === S.plan ? 'false' : 'true'}" data-id="${n.id}" style="padding-left:${depth * 14 + 4}px" tabindex="-1">
    <span class="tw" data-tw="${n.id}">${n.children.length ? (open ? '▾' : '▸') : ''}</span>${n === S.plan ? '' : `<input type="checkbox" data-en="${n.id}" ${n.enabled ? 'checked' : ''} title="Enabled">`}
    <span class="ic" title="${esc(CATEGORY_LABEL[cat as Category])}">${CAT_ICON[cat] ?? '•'}</span><span class="nm">${esc(n.name)}</span>${cat === 'unsupported' ? '<span class="tag">kept</span>' : ''}</div>`);
  if (open) for (const c of n.children) treeRows(c, depth + 1, out);
}
function addMenu(): string {
  const at = selNode();
  const parent = findNode(S.plan, at.id)?.parent;
  const groups = new Map<Category, string[]>();
  for (const t of TYPES) {
    if (t.hidden) continue;
    if (!canContain(at.type, t.type) && !(parent && canContain(parent.type, t.type))) continue;
    if (!groups.has(t.category)) groups.set(t.category, []);
    groups.get(t.category)!.push(`<option value="${t.type}">${esc(t.label)}</option>`);
  }
  return `<select id="add"><option value="">Add…</option>${[...groups].map(([c, o]) => `<optgroup label="${esc(CATEGORY_LABEL[c])}">${o.join('')}</optgroup>`).join('')}</select>`;
}
function treePane(): string {
  const out: string[] = [];
  treeRows(S.plan, 0, out);
  return `<aside class="tree"><div class="row">${addMenu()}
    <button data-a="dup" title="Duplicate (Ctrl+D)">Dup</button><button data-a="copy" title="Copy (Ctrl+C)">Copy</button><button data-a="paste" title="Paste (Ctrl+V)" ${S.clip ? '' : 'disabled'}>Paste</button>
    <button data-a="up" title="Move up (Alt+↑)">↑</button><button data-a="down" title="Move down (Alt+↓)">↓</button><button data-a="toggle" title="Enable / disable (Space)">On/off</button><button data-a="del" class="danger" title="Delete (Del)">Del</button></div>
    <div id="nodes" role="tree">${out.join('')}</div></aside>`;
}

/* ---------- property form ---------- */

function fieldHtml(n: PlanNode, f: Field): string {
  if (f.show && !f.show(n.props)) return '';
  const v = n.props[f.key];
  const id = `f_${f.key}`;
  const hint = f.hint ? `<div class="hint">${esc(f.hint)}</div>` : '';
  switch (f.kind) {
    case 'bool': return `<label class="fl chk"><input type="checkbox" data-f="${f.key}" ${v === true || v === 'true' ? 'checked' : ''}> ${esc(f.label)}</label>${hint}`;
    case 'select': return `<label class="fl" for="${id}">${esc(f.label)}</label><select id="${id}" data-f="${f.key}">${(f.options ?? []).map(([k, l]) => `<option value="${esc(k)}"${String(v) === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>${hint}`;
    case 'textarea': case 'code': return `<label class="fl" for="${id}">${esc(f.label)}</label><textarea id="${id}" data-f="${f.key}" class="${f.kind}" spellcheck="false">${esc(v)}</textarea>${hint}`;
    case 'table': {
      const rows = Array.isArray(v) ? v : [];
      const cols = f.cols ?? [];
      return `<label class="fl">${esc(f.label)}</label><table class="kv"><thead><tr>${cols.map((c) => `<th>${esc(c.label)}</th>`).join('')}<th></th></tr></thead><tbody>${rows.map((r, i) => `<tr>${cols.map((c) => `<td>${c.bool ? `<input type="checkbox" data-t="${f.key}" data-r="${i}" data-c="${c.key}" ${r[c.key] === true ? 'checked' : ''}>` : c.options ? `<select data-t="${f.key}" data-r="${i}" data-c="${c.key}">${c.options.map(([k, l]) => `<option value="${esc(k)}"${String(r[c.key] ?? '') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>` : `<input data-t="${f.key}" data-r="${i}" data-c="${c.key}" value="${esc(r[c.key])}">`}</td>`).join('')}<td><button class="link" data-rowdel="${f.key}" data-r="${i}">✕</button></td></tr>`).join('')}</tbody></table><button class="link" data-rowadd="${f.key}">+ Add row</button>${hint}`;
    }
    default: return `<label class="fl" for="${id}">${esc(f.label)}</label><input id="${id}" data-f="${f.key}" value="${esc(v)}">${hint}`;
  }
}
function propsPane(): string {
  const n = selNode();
  const t = TYPE.get(n.type);
  if (!t || n.type === 'Unsupported') {
    return `<h2>${esc(n.name)} <span class="tag">not run</span></h2><p>An element Dmeter does not run (<code>${esc(n.jmx?.testclass ?? n.type)}</code>). It is kept as it was: saved back to the .jmx verbatim, so JMeter still has it.</p>
      <label class="fl">Name</label><input data-name value="${esc(n.name)}"><pre class="raw">${esc((n.jmx?.raw ?? '').slice(0, 4000))}</pre>`;
  }
  const secretsList = n === S.plan ? `<h3>Secrets</h3><p class="hint">Values the plan reads with <code>\${__env(NAME)}</code> are kept in the secret storage and handed to k6 in its environment; they are never written to the .jmx or the k6 script.</p>
    <div>${Object.keys(S.secrets).length ? Object.entries(S.secrets).map(([k, set]) => `<div class="row"><code>${esc(k)}</code> <span class="muted">${set ? 'stored' : 'not set'}</span> <button class="link" data-secret="${esc(k)}">${set ? 'Change' : 'Set'}</button></div>`).join('') : '<span class="muted">None used.</span>'}</div>` : '';
  return `<h2>${esc(t.label)} <span class="muted small">${esc(CATEGORY_LABEL[t.category])}</span></h2><p class="hint">${esc(t.help)}</p>
    <label class="fl">Name</label><input data-name value="${esc(n.name)}">
    <label class="fl">Comments</label><input data-comment value="${esc(n.comment ?? '')}">
    ${t.fields.map((f) => fieldHtml(n, f)).join('')}${secretsList}`;
}

/* ---------- run views ---------- */

const rowCells = (r: LabelRow, agg: boolean) => agg
  ? `<td>${esc(r.label)}</td><td>${r.count}</td><td>${fmt(r.avg)}</td><td>${fmt(r.med)}</td><td>${fmt(r.p90)}</td><td>${fmt(r.p95)}</td><td>${fmt(r.p99)}</td><td>${fmt(r.min)}</td><td>${fmt(r.max)}</td><td>${r.errPct.toFixed(2)} %</td><td>${fmt(r.rps)}</td><td>${fmt(r.recvKBs)}</td><td>${fmt(r.sentKBs)}</td>`
  : `<td>${esc(r.label)}</td><td>${r.count}</td><td>${fmt(r.avg)}</td><td>${fmt(r.min)}</td><td>${fmt(r.max)}</td><td>${fmt(r.std)}</td><td>${r.errPct.toFixed(2)} %</td><td>${fmt(r.rps)}</td><td>${fmt(r.recvKBs)}</td><td>${fmt(r.sentKBs)}</td><td>${fmt(r.avgBytes, 0)}</td>`;
function table(agg: boolean): string {
  const t = S.tick;
  if (!t) return '<p class="muted">Start the plan to see live results.</p>';
  const head = agg ? ['Label', '# Samples', 'Average', 'Median', '90% Line', '95% Line', '99% Line', 'Min', 'Max', 'Error %', 'Throughput/s', 'Received KB/s', 'Sent KB/s'] : ['Label', '# Samples', 'Average', 'Min', 'Max', 'Std. Dev.', 'Error %', 'Throughput/s', 'Received KB/s', 'Sent KB/s', 'Avg. Bytes'];
  const thr = t.thresholds.length ? `<h3>Pass/fail criteria</h3>${t.thresholds.map((x) => `<div class="${x.ok === false ? 'bad' : 'good'}">${x.ok === false ? '✗' : x.ok ? '✓' : '–'} <code>${esc(x.metric)}</code> ${esc(x.expr)}</div>`).join('')}` : '';
  const errs = t.stats.errorRows.length ? `<h3>Errors</h3><table class="grid"><tr><th>Label</th><th>Code</th><th>Count</th></tr>${t.stats.errorRows.map((e) => `<tr><td>${esc(e.label)}</td><td>${esc(e.code)}</td><td>${e.count}</td></tr>`).join('')}</table>` : '';
  return `${t.message ? `<p class="${t.state === 'error' || t.state === 'failed' ? 'bad' : 'muted'}" style="white-space:pre-wrap">${esc(t.message)}</p>` : ''}
    <table class="grid"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${t.stats.rows.map((r) => `<tr class="${r.kind === 'tx' ? 'tx' : ''}">${rowCells(r, agg)}</tr>`).join('')}<tr class="total">${rowCells(t.stats.total, agg)}</tr></tbody></table>${thr}${errs}
    ${t.state && ['passed', 'failed', 'stopped', 'error', 'interrupted'].includes(t.state) ? `<p><button data-a="report">Save the HTML report…</button></p>` : ''}`;
}
function line(xs: number[], ys: (number | null)[], w: number, h: number, maxY: number, cls: string) {
  const mx = Math.max(1, xs[xs.length - 1] ?? 1);
  const pts = ys.map((y, i) => (y === null || !Number.isFinite(y) ? null : `${((xs[i] / mx) * w).toFixed(1)},${(h - (y / (maxY || 1)) * h).toFixed(1)}`)).filter(Boolean);
  return `<polyline class="${cls}" fill="none" points="${pts.join(' ')}"/>`;
}
function chart(title: string, series: { name: string; ys: (number | null)[]; cls: string }[]) {
  const t = S.tick!;
  const xs = t.stats.series.t;
  const max = Math.max(1, ...series.flatMap((s) => s.ys.filter((y): y is number => y !== null && Number.isFinite(y))));
  return `<figure class="chart"><figcaption>${esc(title)} <span class="muted small">max ${fmt(max)}</span> ${series.map((s) => `<span class="lg ${s.cls}">${esc(s.name)}</span>`).join(' ')}</figcaption>
    <svg viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label="${esc(title)}">${series.map((s) => line(xs, s.ys, 600, 120, max, s.cls)).join('')}</svg></figure>`;
}
function charts(): string {
  const t = S.tick;
  if (!t || !t.stats.series.t.length) return '<p class="muted">Charts appear once results come in.</p>';
  const s = t.stats.series;
  return chart('Active threads', [{ name: 'threads', ys: s.vus, cls: 'c1' }]) + chart('Throughput (samples/s)', [{ name: 'all', ys: s.rps, cls: 'c2' }, ...Object.entries(s.labels).slice(0, 4).map(([l, v], i) => ({ name: l, ys: v.rps, cls: `c${3 + i}` }))])
    + chart('Response time (ms)', [{ name: 'average', ys: s.avg, cls: 'c1' }, { name: '95th pct', ys: s.p95, cls: 'c4' }]) + chart('Errors (%)', [{ name: 'errors', ys: s.errPct, cls: 'c5' }]);
}
function resultsTree(): string {
  const t = S.tick;
  if (!t) return '<p class="muted">Add a View Results Tree listener to record samples (kept in memory up to a fixed number and size).</p>';
  const d = S.sample;
  const detail = d ? `<h3>${esc(d.label)} <span class="${d.ok ? 'good' : 'bad'}">${d.ok ? 'OK' : 'FAILED'}</span> ${esc(d.code)} · ${d.time} ms${d.source !== 'local' ? ` · ${esc(d.source)}` : ''}</h3>
    ${d.message ? `<p class="bad">${esc(d.message)}</p>` : ''}${d.url ? `<p><code>${esc(d.method ?? '')} ${esc(d.url)}</code></p>` : ''}
    ${(d.assertions ?? []).map((a) => `<div class="${a.failure ? 'bad' : 'good'}">${a.failure ? '✗' : '✓'} ${esc(a.name)} ${esc(a.message)}</div>`).join('')}
    <h3>Request</h3><pre>${esc(JSON.stringify(d.reqHeaders ?? {}, null, 1))}\n\n${esc(d.reqBody ?? '')}</pre><h3>Response</h3><pre>${esc(JSON.stringify(d.resHeaders ?? {}, null, 1))}\n\n${esc(d.body ?? '')}</pre>
    ${d.vars ? `<h3>Variables</h3><pre>${esc(JSON.stringify(d.vars, null, 1))}</pre>` : ''}` : '<p class="muted">Pick a sample.</p>';
  return `<div class="split"><div class="samples">${t.samplesDropped ? `<p class="bad small">Recording stopped: ${esc(t.samplesDropped)}.</p>` : ''}${t.samples.map((x) => `<div class="smp${d?.id === x.id ? ' sel' : ''}" data-sample="${x.id}"><span class="${x.ok ? 'good' : 'bad'}">${x.ok ? '✓' : '✗'}</span> ${esc(x.label)} <span class="muted small">${esc(x.code)} ${x.time} ms</span></div>`).join('') || '<p class="muted">No samples recorded (add a View Results Tree listener).</p>'}</div><div class="detail">${detail}</div></div>`;
}

/* ---------- nodes ---------- */

function nodesPane(): string {
  const e = S.editNode;
  const t = S.tick;
  const live = t?.nodes?.length ? `<h3>This run</h3><table class="grid"><tr><th>Node</th><th>State</th><th>Segment</th><th>Samples</th><th>Errors</th><th>Threads</th><th>Avg</th><th>95%</th><th></th></tr>${t.nodes.map((n) => { const s = t.stats.nodes.find((x) => x.source === n.name); return `<tr><td>${esc(n.name)}</td><td class="${n.state === 'failed' ? 'bad' : ''}">${esc(n.state)}</td><td>${esc(n.segment)}</td><td>${s?.count ?? 0}</td><td>${s?.errors ?? 0}</td><td>${s?.vus ?? 0}</td><td>${fmt(s?.avg ?? NaN)}</td><td>${fmt(s?.p95 ?? NaN)}</td><td class="small">${esc(n.message ?? '')}</td></tr>`; }).join('')}</table>` : '';
  const list = S.nodes.map((n) => `<div class="card"><div class="row"><input type="checkbox" data-pick="${n.id}" ${S.picked.has(n.id) ? 'checked' : ''} title="Use in a run on picked nodes"> <b>${esc(n.name)}</b> <span class="muted">${esc(n.user)}@${esc(n.host)}:${n.port}${n.jump ? ` via ${esc(n.jump.user)}@${esc(n.jump.host)}` : ''}</span> ${n.labels.map((l) => `<span class="tag">${esc(l)}</span>`).join('')}<span class="grow"></span>
      ${S.busy[n.id] ? `<span class="muted">${esc(S.busy[n.id])}</span>` : `<button data-nt="${n.id}">Test connection</button><button data-ni="${n.id}" title="The node downloads the pinned k6 and checks its sha256">Install k6</button><button data-niu="${n.id}" title="Upload the k6 archive from here; the node checks its sha256">Install k6 (upload)</button><button data-ne="${n.id}">Edit</button><button class="danger" data-nr="${n.id}">Remove</button>`}</div>
      <div class="small muted">${n.auth === 'password' ? `password ${n.hasPassword ? 'stored' : 'not set'} <button class="link" data-ns="${n.id}" data-w="password">${n.hasPassword ? 'change' : 'set'}</button>` : n.auth === 'key' ? `key ${esc(n.keyPath ?? '')} · passphrase ${n.hasPassphrase ? 'stored' : 'none'} <button class="link" data-ns="${n.id}" data-w="passphrase">set</button>` : 'SSH agent'}
      ${n.jump?.auth === 'password' ? ` · jump password ${n.hasJumpPassword ? 'stored' : 'not set'} <button class="link" data-ns="${n.id}" data-w="jump-password">set</button>` : ''}
      · host key ${n.pinnedKey ? `<code>${esc(n.pinnedKey.fingerprint)}</code> <button class="link" data-nf="${n.id}" title="Forget the pinned key (the next connection asks again)">forget</button>` : 'not pinned yet (asked on first connect)'}${n.maxVUs ? ` · max ${n.maxVUs} VUs` : ''}</div>
      ${n.report ? `<div class="small">${n.report.latencyMs} ms · ${esc(n.report.os)} ${esc(n.report.arch)} · ${n.report.cpus} CPUs · ${n.report.memMB} MB · k6 ${n.report.k6Version ? esc(n.report.k6Version) : '<span class="bad">not found</span>'}${n.report.k6Version && n.report.k6Version !== n.report.k6Pinned ? ` <span class="bad">(Dmeter expects ${esc(n.report.k6Pinned)})</span>` : ''} · clock ${n.report.clockOffsetMs} ms</div>` : ''}</div>`).join('');
  const form = e ? `<div class="card form"><h3>${e.id ? 'Edit node' : 'New node'}</h3>
    <div class="grid2"><label>Name <input id="n_name" value="${esc(e.name ?? '')}"></label><label>Host <input id="n_host" value="${esc(e.host ?? '')}" placeholder="node1.example.com"></label>
    <label>Port <input id="n_port" value="${esc(e.port ?? 22)}" size="5"></label><label>User <input id="n_user" value="${esc(e.user ?? '')}"></label>
    <label>Authentication <select id="n_auth">${[['agent', 'SSH agent'], ['key', 'Key file'], ['password', 'Password']].map(([k, l]) => `<option value="${k}"${(e.auth ?? 'agent') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Key file <input id="n_key" value="${esc(e.keyPath ?? '')}" placeholder="~/.ssh/id_ed25519"></label>
    <label>Labels <input id="n_labels" value="${esc((e.labels ?? []).join(', '))}" placeholder="eu, big"></label><label>Max VUs (weight) <input id="n_max" value="${esc(e.maxVUs ?? '')}" size="6"></label>
    <label>k6 path on the node <input id="n_k6" value="${esc(e.k6Path ?? '')}" placeholder="~/.dmeter/bin/k6"></label>
    <label>Jump host (bastion) <input id="n_jh" value="${esc(e.jump?.host ?? '')}" placeholder="bastion.example.com"></label><label>Jump port <input id="n_jp" value="${esc(e.jump?.port ?? 22)}" size="5"></label>
    <label>Jump user <input id="n_ju" value="${esc(e.jump?.user ?? '')}"></label><label>Jump auth <select id="n_ja">${[['agent', 'SSH agent'], ['key', 'Key file'], ['password', 'Password']].map(([k, l]) => `<option value="${k}"${(e.jump?.auth ?? 'agent') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Jump key file <input id="n_jk" value="${esc(e.jump?.keyPath ?? '')}"></label></div>
    <p class="hint">Passwords and passphrases are not typed here: after saving, use "set" on the node; they go to the secret storage only.</p>
    <div class="row"><button class="primary" data-a="nodeSave">Save node</button><button data-a="nodeCancel">Cancel</button></div></div>` : '';
  return `${live}<h3>Load nodes</h3><p class="hint">Machines reached over SSH that run k6 for a distributed test: the load is split with k6 execution segments (weighted by Max VUs), started at the same moment, and the results stream back and are merged here. Host keys are pinned on first use.</p>
    ${list || '<p class="muted">No nodes yet.</p>'}<div class="row"><button data-a="nodeNew">Add a node</button></div>${form}
    <h3>Reverse tunnels</h3><p class="hint">Let nodes reach a target only this computer can see: <code>nodePort:host:port</code>, comma separated. The plan then targets <code>127.0.0.1:nodePort</code>.</p><input id="tunnels" value="${esc(S.tunnels)}" placeholder="18080:intranet.example.com:80" size="40">`;
}

/* ---------- page ---------- */

const TABS: [Tab, string][] = [['props', 'Properties'], ['script', 'k6 script'], ['summary', 'Summary Report'], ['aggregate', 'Aggregate Report'], ['tree', 'View Results Tree'], ['charts', 'Graphs'], ['nodes', 'Nodes'], ['log', 'Log'], ['import', 'Import report']];
function mainPane(): string {
  switch (S.tab) {
    case 'props': return propsPane();
    case 'script': return `<div class="row"><button data-a="gen">Regenerate</button><button data-a="editor">Open in an editor</button><span class="muted small">${S.scriptEdited ? 'Edited: Start runs this script as it is (until the plan changes).' : 'Generated from the tree. Edit it here to run a hand-tuned version.'}</span></div>
      ${S.warnings.map((w) => `<div class="warn small">${esc(w)}</div>`).join('')}<textarea id="script" class="code big" spellcheck="false">${esc(S.script)}</textarea>`;
    case 'summary': return table(false);
    case 'aggregate': return table(true);
    case 'tree': return resultsTree();
    case 'charts': return charts();
    case 'nodes': return nodesPane();
    case 'log': return `<pre class="log">${esc((S.tick?.log ?? []).join('\n'))}</pre>`;
    case 'import': {
      const r = S.report;
      if (!r) return '<p class="muted">Open a .jmx file to see what was imported.</p>';
      return `<h3>Import report</h3>${r.unsupported.length ? `<h3>Kept, not run (disabled; saved back verbatim)</h3><table class="grid"><tr><th>Where</th><th>Element</th></tr>${r.unsupported.map((u) => `<tr><td>${esc(u.path)}</td><td><code>${esc(u.element)}</code></td></tr>`).join('')}</table>` : '<p>Every element is supported.</p>'}
        ${r.notes.length ? `<h3>Notes</h3>${r.notes.map((n) => `<div class="small">${esc(n)}</div>`).join('')}` : ''}${r.secrets.length ? `<h3>Secrets moved out of the plan</h3>${r.secrets.map((s) => `<div class="small">${esc(s.where)} → <code>\${__env(${esc(s.name)})}</code></div>`).join('')}` : ''}`;
    }
  }
}
function render() {
  const focus = document.activeElement as HTMLElement | null;
  const fsel = focus?.id || focus?.getAttribute('data-f') || focus?.getAttribute('data-t');
  const scroll = $('.main')?.scrollTop ?? 0;
  app.innerHTML = `${toolbar()}<div class="body">${treePane()}<section class="mainwrap"><nav class="tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" aria-selected="${S.tab === k}">${l}${k === 'tree' && S.tick?.samplesTotal ? ` (${S.tick.samplesTotal})` : ''}</button>`).join('')}</nav><div class="main">${mainPane()}</div></section></div>`;
  const m = $('.main'); if (m) m.scrollTop = scroll;
  if (fsel) { const el = (document.getElementById(fsel) ?? $(`[data-f="${fsel}"]`)) as HTMLInputElement | null; if (el && el !== document.activeElement) el.focus(); }
  bridge.setState({ tab: S.tab });
}
/** Only the parts a tick changes, so typing in a form is never interrupted. */
function renderTick() {
  const bar = $('header.bar');
  if (bar) bar.outerHTML = toolbar();
  if (['summary', 'aggregate', 'tree', 'charts', 'log', 'nodes'].includes(S.tab) && !(S.tab === 'nodes' && S.editNode)) { const m = $('.main'); if (m) { const sc = m.scrollTop; m.innerHTML = mainPane(); m.scrollTop = sc; } }
}

function toast(message: string, kind: 'info' | 'error' = 'info') {
  const t = document.getElementById('toast')!;
  t.textContent = message; t.className = kind; t.hidden = false;
  setTimeout(() => { t.hidden = true; }, kind === 'error' ? 8000 : 4000);
}

/* ---------- events ---------- */

app.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-a],[data-tab],[data-id],[data-tw],[data-sample],[data-rowadd],[data-rowdel],[data-secret],[data-nt],[data-ni],[data-niu],[data-ne],[data-nr],[data-ns],[data-nf]');
  if (!el) return;
  const d = el.dataset;
  if (d.tw) { S.collapsed.has(d.tw) ? S.collapsed.delete(d.tw) : S.collapsed.add(d.tw); render(); return; }
  if (d.tab) { S.tab = d.tab as Tab; if (S.tab === 'script' && !S.scriptEdited) send({ type: 'plan:script', plan: S.plan, seq: ++S.seq }); if (S.tab === 'props' && S.sel === S.plan.id) send({ type: 'plan:secrets', plan: S.plan }); render(); return; }
  if (d.id && !(ev.target as HTMLElement).matches('input')) { S.sel = d.id; if (S.tab !== 'props') S.tab = 'props'; if (d.id === S.plan.id) send({ type: 'plan:secrets', plan: S.plan }); render(); return; }
  if (d.sample && S.tick) { send({ type: 'run:sample', runId: S.tick.id, sampleId: Number(d.sample) }); return; }
  if (d.rowadd) { const n = selNode(); const rows = [...(Array.isArray(n.props[d.rowadd]) ? n.props[d.rowadd] as Row[] : [])]; const f = TYPE.get(n.type)?.fields.find((x) => x.key === d.rowadd); rows.push(Object.fromEntries((f?.cols ?? []).map((c) => [c.key, c.bool ? false : c.options?.[0]?.[0] ?? '']))); n.props[d.rowadd] = rows; changed(); return; }
  if (d.rowdel) { const n = selNode(); const rows = [...(n.props[d.rowdel] as Row[])]; rows.splice(Number(d.r), 1); n.props[d.rowdel] = rows; changed(); return; }
  if (d.secret) { send({ type: 'plan:secret', name: d.secret }); return; }
  if (d.nt) { send({ type: 'nodes:test', id: d.nt }); return; }
  if (d.ni) { send({ type: 'nodes:installK6', id: d.ni, source: 'download' }); return; }
  if (d.niu) { send({ type: 'nodes:installK6', id: d.niu, source: 'upload' }); return; }
  if (d.ne) { S.editNode = JSON.parse(JSON.stringify(S.nodes.find((n) => n.id === d.ne) ?? {})); render(); return; }
  if (d.nr) { send({ type: 'nodes:remove', id: d.nr }); return; }
  if (d.ns) { send({ type: 'nodes:secret', id: d.ns, what: d.w as 'password' }); return; }
  if (d.nf) { send({ type: 'nodes:forgetKey', id: d.nf }); return; }
  switch (d.a) {
    case 'new': if (!S.dirty || confirm('Discard the changes to this plan?')) send({ type: 'plan:new' }); break;
    case 'open': send({ type: 'plan:open' }); break;
    case 'save': send({ type: 'plan:save', plan: S.plan }); break;
    case 'saveAs': send({ type: 'plan:save', plan: S.plan, saveAs: true }); break;
    case 'start': start(); break;
    case 'stop': if (S.tick) send({ type: 'run:stop', id: S.tick.id }); break;
    case 'shutdown': if (S.tick) send({ type: 'run:shutdown', id: S.tick.id }); break;
    case 'report': if (S.tick) send({ type: 'run:report', id: S.tick.id }); break;
    case 'gen': S.scriptEdited = false; send({ type: 'plan:script', plan: S.plan, seq: ++S.seq }); break;
    case 'editor': send({ type: 'plan:scriptEditor', script: ($('#script') as HTMLTextAreaElement | null)?.value ?? S.script, name: S.plan.name }); break;
    case 'dup': duplicate(); break;
    case 'copy': S.clip = cloneNode(selNode(), false); render(); break;
    case 'paste': paste(); break;
    case 'up': shift(-1); break;
    case 'down': shift(1); break;
    case 'toggle': toggle(); break;
    case 'del': remove(); break;
    case 'nodeNew': S.editNode = { port: 22, auth: 'agent', labels: [] }; render(); break;
    case 'nodeCancel': S.editNode = null; render(); break;
    case 'nodeSave': {
      const v = (id: string) => ($(`#${id}`) as HTMLInputElement | null)?.value.trim() ?? '';
      const jh = v('n_jh');
      send({ type: 'nodes:save', node: { id: S.editNode?.id ?? '', name: v('n_name'), host: v('n_host'), port: Number(v('n_port')) || 22, user: v('n_user'), auth: v('n_auth') as 'agent', keyPath: v('n_key') || undefined, labels: v('n_labels').split(',').map((s) => s.trim()).filter(Boolean), maxVUs: Number(v('n_max')) || undefined, k6Path: v('n_k6') || undefined, jump: jh ? { host: jh, port: Number(v('n_jp')) || 22, user: v('n_ju'), auth: v('n_ja') as 'agent', keyPath: v('n_jk') || undefined } : undefined } });
      S.editNode = null;
      break;
    }
  }
});

function start() {
  const tg = target();
  const where = S.where === 'all' ? { ...tg, where: 'nodes' as const, nodeIds: undefined, labels: undefined } : tg;
  send({ type: 'run:start', plan: S.plan, target: where, script: S.scriptEdited ? S.script : undefined });
  if (!['summary', 'aggregate', 'charts', 'tree', 'nodes'].includes(S.tab)) S.tab = 'summary';
  render();
}

app.addEventListener('input', (ev) => {
  const el = ev.target as HTMLInputElement;
  const n = selNode();
  if (el.id === 'script') { S.script = el.value; S.scriptEdited = true; return; }
  if (el.id === 'labels') { S.labels = el.value; return; }
  if (el.id === 'tunnels') { S.tunnels = el.value; return; }
  if (el.hasAttribute('data-name')) { n.name = el.value; changed(false); const row = $(`.node[data-id="${n.id}"] .nm`); if (row) row.textContent = el.value; return; }
  if (el.hasAttribute('data-comment')) { n.comment = el.value; changed(false); return; }
  if (el.dataset.f && el.type !== 'checkbox' && el.tagName !== 'SELECT') { n.props[el.dataset.f] = el.value; changed(false); return; }
  if (el.dataset.t && el.type !== 'checkbox' && el.tagName !== 'SELECT') { (n.props[el.dataset.t] as Row[])[Number(el.dataset.r)][el.dataset.c!] = el.value; changed(false); }
});
app.addEventListener('change', (ev) => {
  const el = ev.target as HTMLInputElement;
  const n = selNode();
  if (el.id === 'where') { S.where = el.value; render(); return; }
  if (el.id === 'add') { if (el.value) addChild(el.value); return; }
  if (el.dataset.en) { toggle(el.dataset.en); return; }
  if (el.dataset.pick) { el.checked ? S.picked.add(el.dataset.pick) : S.picked.delete(el.dataset.pick); return; }
  const val: PropValue = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.f) { n.props[el.dataset.f] = val; changed(); return; }
  if (el.dataset.t) { (n.props[el.dataset.t] as Row[])[Number(el.dataset.r)][el.dataset.c!] = val as string | boolean; changed(el.tagName === 'SELECT' || el.type === 'checkbox'); }
});

// Drag and drop: onto an element that can hold it → last child; else → before it (same parent rules).
let dragId = '';
app.addEventListener('dragstart', (ev) => { const el = (ev.target as HTMLElement).closest<HTMLElement>('.node'); if (!el?.dataset.id) return; dragId = el.dataset.id; ev.dataTransfer?.setData('text/plain', dragId); });
app.addEventListener('dragover', (ev) => { const el = (ev.target as HTMLElement).closest<HTMLElement>('.node'); if (el && dragId) { ev.preventDefault(); document.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop')); el.classList.add('drop'); } });
app.addEventListener('drop', (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('.node');
  if (!el?.dataset.id || !dragId || el.dataset.id === dragId) return;
  ev.preventDefault();
  const over = findNode(S.plan, el.dataset.id), moving = findNode(S.plan, dragId);
  if (!over || !moving) return;
  const into = canContain(over.node.type, moving.node.type) && !ev.altKey;
  const ok = into ? moveNode(S.plan, dragId, over.node.id, over.node.children.length) : !!over.parent && moveNode(S.plan, dragId, over.parent.id, over.index);
  dragId = '';
  if (!ok) { toast(`A ${TYPE.get(moving.node.type)?.label ?? 'element'} cannot go there.`, 'error'); render(); return; }
  changed();
});
app.addEventListener('dragend', () => { dragId = ''; document.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop')); });

document.addEventListener('keydown', (ev) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((ev.target as HTMLElement).tagName);
  const mod = ev.ctrlKey || ev.metaKey;
  if (mod && ev.key.toLowerCase() === 's') { ev.preventDefault(); send({ type: 'plan:save', plan: S.plan, saveAs: ev.shiftKey }); return; }
  if (mod && ev.key.toLowerCase() === 'r') { ev.preventDefault(); if (!running()) start(); return; }
  if (typing) return;
  if (mod && ev.key.toLowerCase() === 'c') { S.clip = cloneNode(selNode(), false); render(); }
  else if (mod && ev.key.toLowerCase() === 'v') paste();
  else if (mod && ev.key.toLowerCase() === 'd') { ev.preventDefault(); duplicate(); }
  else if (ev.key === 'Delete') remove();
  else if (ev.key === ' ') { ev.preventDefault(); toggle(); }
  else if (ev.altKey && ev.key === 'ArrowUp') shift(-1);
  else if (ev.altKey && ev.key === 'ArrowDown') shift(1);
  else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
    const ids = Array.from(document.querySelectorAll<HTMLElement>('.node')).map((x) => x.dataset.id!);
    const i = ids.indexOf(S.sel);
    const j = Math.max(0, Math.min(ids.length - 1, i + (ev.key === 'ArrowUp' ? -1 : 1)));
    S.sel = ids[j]; ev.preventDefault(); render();
  }
});

window.addEventListener('message', (ev: MessageEvent<ToPlanPage>) => {
  const m = ev.data;
  switch (m.type) {
    case 'init': S.plan = m.doc.plan; S.path = m.doc.path; S.dirty = !!m.doc.dirty; S.nodes = m.nodes; S.sel ||= S.plan.id; render(); break;
    case 'doc': S.plan = m.doc.plan; S.path = m.doc.path; S.dirty = false; S.sel = S.plan.id; S.scriptEdited = false; if (m.report) { S.report = m.report; if (m.report.unsupported.length || m.report.notes.length || m.report.secrets.length) S.tab = 'import'; } render(); break;
    case 'saved': S.path = m.path; S.dirty = false; toast(`Saved ${m.path} and ${m.scriptPath.split(/[\\/]/).pop()}`); render(); break;
    case 'script': if (m.seq === S.seq) { S.script = m.script; S.warnings = m.warnings; if (S.tab === 'script') render(); } break;
    case 'tick': {
      const was = S.tick?.id;
      S.tick = m.tick;
      if (was !== m.tick.id) S.sample = null;
      renderTick();
      break;
    }
    case 'sample': S.sample = m.sample; if (S.tab === 'tree') renderTick(); break;
    case 'nodes': S.nodes = m.nodes; render(); break;
    case 'nodeBusy': if (m.busy) S.busy[m.id] = m.text ?? '…'; else delete S.busy[m.id]; if (S.tab === 'nodes') render(); break;
    case 'secretState': S.secrets = { ...S.secrets, ...m.names }; if (S.tab === 'props') render(); break;
    case 'toast': toast(m.message, m.kind); break;
  }
});

const style = document.createElement('style');
style.textContent = `body{font:13px var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0}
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
document.head.appendChild(style);
render();
send({ type: 'ready' });
