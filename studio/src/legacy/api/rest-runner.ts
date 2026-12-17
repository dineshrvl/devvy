/**
 * REST API Tester: the collection runner. Runs saved items in order, once per iteration
 * (a row of a CSV or JSON data file), and writes the results as JSON, JUnit XML or HTML.
 * Sending is done by a `step` function (the engine), so this file has no network code.
 */
import Papa from 'papaparse';
import type { SavedRequest } from './rest-io';
import type { RunVars, StepResult } from '@/apitools/engine-core';
import { applyChanges } from './rest-script-core';

export type DataRow = Record<string, unknown>;

/** Read a data file: CSV with a header row, or a JSON array of objects. Each row is one iteration. */
export function parseDataFile(text: string, filename = ''): DataRow[] {
  const src = (text ?? '').replace(/^﻿/, '').trim();
  if (!src) throw new Error('The data file is empty.');
  if (/\.json$/i.test(filename) || /^[[{]/.test(src)) {
    let v: unknown;
    try { v = JSON.parse(src); } catch (e) { throw new Error(`The data file is not valid JSON: ${(e as Error).message}`); }
    if (!Array.isArray(v)) throw new Error('A JSON data file must be an array of objects, one object per iteration.');
    v.forEach((row, i) => { if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`Row ${i + 1} of the data file is not an object.`); });
    if (!v.length) throw new Error('The data file has no rows.');
    return v as DataRow[];
  }
  const parsed = Papa.parse<Record<string, string>>(src, { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim() });
  const fatal = parsed.errors.find((e) => e.type === 'Quotes' || e.type === 'Delimiter');
  if (fatal && !parsed.data.length) throw new Error(`The CSV data file could not be read: ${fatal.message}.`);
  if (!parsed.data.length) throw new Error('The CSV data file has a header row but no data rows.');
  return parsed.data;
}

export interface RunOptions {
  /** How many times to run the list when there is no data file. */
  iterations: number;
  data: DataRow[];
  delayMs: number;
  stopOnFailure: boolean;
  /** Keep variables set by scripts from one iteration to the next. */
  keepVariables: boolean;
}
export const defaultRunOptions = (): RunOptions => ({ iterations: 1, data: [], delayMs: 0, stopOnFailure: false, keepVariables: true });

export interface RunStep extends Omit<StepResult, 'vars' | 'response'> {
  itemId: string; iteration: number; status: number; statusText: string; size: number; responseMs: number; passed: number; failed: number;
}
export interface RunReport {
  name: string; environment: string; startedAt: string; finishedAt: string; durationMs: number;
  iterations: number; stopped: '' | 'failure' | 'cancelled' | 'script' | 'loop';
  totals: { requests: number; errors: number; skipped: number; tests: number; passed: number; failed: number };
  steps: RunStep[];
}
export type StepFn = (item: SavedRequest, vars: RunVars, info: { iteration: number; iterationCount: number; signal?: AbortSignal }) => Promise<StepResult>;

const stepFailed = (s: RunStep) => !!s.error || s.failed > 0;

/** Run the items in order. `onStep` is called as each one finishes. Never throws. */
export async function runCollection(items: SavedRequest[], vars: RunVars, step: StepFn, opts: Partial<RunOptions> & { name?: string; environment?: string; signal?: AbortSignal; onStep?: (s: RunStep, report: RunReport) => void; sleep?: (ms: number) => Promise<void>; now?: () => number } = {}): Promise<{ report: RunReport; vars: RunVars; changes: { environment: Record<string, string | null>; collection: Record<string, string | null> } }> {
  const o = { ...defaultRunOptions(), ...opts };
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const count = o.data.length || Math.max(1, Math.floor(o.iterations) || 1);
  const t0 = now();
  const report: RunReport = { name: opts.name ?? 'Collection run', environment: opts.environment ?? '', startedAt: new Date(t0).toISOString(), finishedAt: '', durationMs: 0, iterations: count, stopped: '', totals: { requests: 0, errors: 0, skipped: 0, tests: 0, passed: 0, failed: 0 }, steps: [] };
  const changes = { environment: {} as Record<string, string | null>, collection: {} as Record<string, string | null> };
  let current: RunVars = { ...vars, locals: {} };
  // A script that keeps pointing back with setNextRequest must not run for ever.
  const maxSteps = Math.max(50, items.length * 20);
  let first = true;
  outer: for (let it = 0; it < count; it++) {
    if (!o.keepVariables && it > 0) current = { ...vars, locals: {} };
    current = { ...current, data: o.data[it] ?? {}, locals: {} };
    let index = 0; let ran = 0;
    while (index < items.length) {
      if (opts.signal?.aborted) { report.stopped = 'cancelled'; break outer; }
      if (++ran > maxSteps) { report.stopped = 'loop'; break outer; }
      if (!first && o.delayMs > 0) await sleep(o.delayMs);
      first = false;
      if (opts.signal?.aborted) { report.stopped = 'cancelled'; break outer; }
      const item = items[index];
      const r = await step(item, current, { iteration: it, iterationCount: count, signal: opts.signal });
      current = r.vars;
      Object.assign(changes.environment, r.changes.environment); Object.assign(changes.collection, r.changes.collection);
      const passed = r.tests.filter((t) => t.pass).length;
      const { vars: _v, response, ...rest } = r;
      const s: RunStep = { ...rest, itemId: item.id, iteration: it, status: response?.status ?? 0, statusText: response?.statusText ?? '', size: response?.size ?? 0, responseMs: Math.round(response?.elapsed ?? 0), passed, failed: r.tests.length - passed };
      report.steps.push(s);
      report.totals.requests += r.skipped ? 0 : 1; report.totals.skipped += r.skipped ? 1 : 0; report.totals.errors += r.error ? 1 : 0;
      report.totals.tests += r.tests.length; report.totals.passed += passed; report.totals.failed += s.failed;
      opts.onStep?.(s, report);
      if (r.error === 'Cancelled.') { report.stopped = 'cancelled'; break outer; }
      if (o.stopOnFailure && stepFailed(s)) { report.stopped = 'failure'; break outer; }
      if (r.nextRequest === null) { report.stopped = 'script'; break outer; }
      if (typeof r.nextRequest === 'string') {
        const at = items.findIndex((x) => x.name === r.nextRequest || x.id === r.nextRequest);
        if (at < 0) { s.logs = [...s.logs, `warn: setNextRequest named "${r.nextRequest}", which is not in this run; carrying on in order.`]; index++; } else index = at;
      } else index++;
    }
  }
  report.finishedAt = new Date(now()).toISOString(); report.durationMs = now() - t0;
  return { report, vars: current, changes };
}

/** Apply a run's variable changes to a base map (for showing what a run would keep). */
export const afterRun = applyChanges;

/* ---------------------------------------- reports ---------------------------------------- */

export const reportOk = (r: RunReport) => r.totals.failed === 0 && r.totals.errors === 0;
export const toJsonReport = (r: RunReport) => JSON.stringify(r, null, 2);

const xml = (s: unknown) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]!)).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const secs = (ms: number) => (ms / 1000).toFixed(3);

/** JUnit XML: one testsuite per request, one testcase per test; a request that could not be sent is an error. */
export function toJUnit(r: RunReport): string {
  const suites = r.steps.filter((s) => !s.skipped || s.tests.length).map((s) => {
    const label = `${r.iterations > 1 ? `[${s.iteration + 1}] ` : ''}${s.name || `${s.method} ${s.url}`}`;
    const cases = s.tests.map((t) => `    <testcase name="${xml(t.label)}" classname="${xml(label)}" time="${secs(s.tests.length ? s.elapsed / s.tests.length : 0)}">${t.skipped ? '<skipped/>' : t.pass ? '' : `<failure message="${xml(t.actual)}">${xml(t.actual)}</failure>`}</testcase>`);
    if (s.error) cases.push(`    <testcase name="request" classname="${xml(label)}" time="${secs(s.elapsed)}"><error message="${xml(s.error)}">${xml(s.error)}</error></testcase>`);
    else if (!s.tests.length) cases.push(`    <testcase name="${xml(`${s.method} answered ${s.status}`)}" classname="${xml(label)}" time="${secs(s.elapsed)}"/>`);
    return `  <testsuite name="${xml(label)}" tests="${cases.length}" failures="${s.failed}" errors="${s.error ? 1 : 0}" skipped="${s.tests.filter((t) => t.skipped).length}" time="${secs(s.elapsed)}" timestamp="${xml(r.startedAt)}">\n${cases.join('\n')}\n  </testsuite>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="${xml(r.name)}" tests="${r.totals.tests + r.totals.errors}" failures="${r.totals.failed}" errors="${r.totals.errors}" time="${secs(r.durationMs)}">\n${suites.join('\n')}\n</testsuites>\n`;
}

/** A self-contained HTML page (no scripts, no outside resources). */
export function toHtmlReport(r: RunReport): string {
  const ok = reportOk(r);
  const rows = r.steps.map((s) => {
    const state = s.skipped ? 'skip' : stepFailed(s) ? 'fail' : 'pass';
    const tests = s.tests.map((t) => `<li class="${t.pass ? 'pass' : 'fail'}">${xml(t.label)}${t.pass ? '' : ` <span class="why">${xml(t.actual)}</span>`}</li>`).join('');
    const logs = s.logs.length ? `<pre>${xml(s.logs.join('\n'))}</pre>` : '';
    return `<tr class="${state}"><td>${r.iterations > 1 ? s.iteration + 1 : ''}</td><td><b>${xml(s.name)}</b><div class="url">${xml(s.method)} ${xml(s.url)}</div>${s.error ? `<div class="why">${xml(s.error)}</div>` : ''}${tests ? `<ul>${tests}</ul>` : ''}${logs}</td><td>${s.skipped ? 'skipped' : s.status ? `${s.status} ${xml(s.statusText)}` : 'no response'}</td><td>${s.responseMs} ms</td><td>${s.passed}/${s.tests.length}</td></tr>`;
  }).join('\n');
  const stopped = { '': '', failure: 'Stopped at the first failure.', cancelled: 'Cancelled before the end.', script: 'A script ended the run.', loop: 'Stopped: scripts kept jumping back (setNextRequest loop).' }[r.stopped];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${xml(r.name)}: run report</title>
<style>body{font:14px/1.45 system-ui,sans-serif;margin:2rem;color:#1c1c1c}h1{font-size:20px;margin:0 0 .3rem}.sum{display:flex;gap:1.5rem;margin:1rem 0;flex-wrap:wrap}.sum div{border:1px solid #ddd;border-radius:8px;padding:.5rem .9rem}.sum b{display:block;font-size:20px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #e3e3e3;padding:.45rem .6rem;text-align:left;vertical-align:top}th{font-size:12px;text-transform:uppercase;color:#666}.url{font:12px ui-monospace,monospace;color:#666;word-break:break-all}ul{margin:.3rem 0 0;padding-left:1.1rem}li.pass{color:#16794a}li.fail,.why{color:#b3261e}tr.fail td:first-child{border-left:3px solid #b3261e}tr.pass td:first-child{border-left:3px solid #16794a}tr.skip{color:#888}pre{background:#f5f5f5;padding:.4rem;border-radius:6px;font-size:12px;white-space:pre-wrap;margin:.3rem 0 0}.verdict{font-weight:600;color:${ok ? '#16794a' : '#b3261e'}}</style></head>
<body><h1>${xml(r.name)}</h1>
<div>${xml(r.startedAt)}${r.environment ? `, environment "${xml(r.environment)}"` : ''}, ${r.iterations} iteration${r.iterations === 1 ? '' : 's'}, ${secs(r.durationMs)} s. <span class="verdict">${ok ? 'All tests passed.' : 'There were failures.'}</span> ${stopped}</div>
<div class="sum"><div><b>${r.totals.requests}</b>requests</div><div><b>${r.totals.passed}</b>tests passed</div><div><b>${r.totals.failed}</b>tests failed</div><div><b>${r.totals.errors}</b>errors</div><div><b>${r.totals.skipped}</b>skipped</div></div>
<table><thead><tr><th>Iter.</th><th>Request</th><th>Status</th><th>Time</th><th>Tests</th></tr></thead><tbody>
${rows}
</tbody></table></body></html>
`;
}
