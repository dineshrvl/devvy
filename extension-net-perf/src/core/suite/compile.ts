/**
 * Turning suite steps into k6 scripts.
 *
 * Journey: adjacent api_call and browser steps of a workflow become one k6 scenario. Each virtual user runs
 * the workflow's iterations; a step with t threads is run by users 1..t (so t users run it at the same
 * time), each repeating it `iterations` times. Every step's wall time goes to the Trend `step` {step: name},
 * every journey's to `journey` {step: workflow}: point-to-point timings, live, per node and merged.
 * A parallel group of api_calls is sent as one batch.
 *
 * k6_test: its own script with its options (vus, duration, stages) and its calls in order.
 */
import type { HttpCall, Step, Workflow } from './model';

const js = (x: unknown) => JSON.stringify(x);

/** Threads of each step on one target (step name → threads). */
export type ThreadMap = Map<Step, number>;

function bodyArgs(c: HttpCall): { body: string; headers: Record<string, string> } {
  const headers = { ...c.headers };
  if (c.body === undefined) return { body: 'null', headers };
  if (typeof c.body === 'string') return { body: js(c.body), headers };
  if (!Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
  return { body: js(JSON.stringify(c.body)), headers };
}

function callExpr(c: HttpCall, step: string): string {
  const { body, headers } = bodyArgs(c);
  return `http.request(${js(c.method)}, ${js(c.url)}, ${body}, { headers: ${js(headers)}, tags: { name: ${js(c.name)}, step: ${js(step)} } })`;
}

function batchItem(c: HttpCall, step: string): string {
  const { body, headers } = bodyArgs(c);
  return `[${js(c.method)}, ${js(c.url)}, ${body}, { headers: ${js(headers)}, tags: { name: ${js(c.name)}, step: ${js(step)} } }]`;
}

const usesBrowser = (steps: Step[]) => steps.some((s) => s.action === 'browser');
const usesTemporal = (steps: Step[]) => steps.some((s) => s.action === 'temporal');

/**
 * Temporal through its gRPC API (server reflection): StartWorkflowExecution, then a long poll of
 * GetWorkflowExecutionHistory for the close event, then (details) the history for schedule-to-start times:
 * how long workflow and activity tasks waited for a worker. Long polls are tagged so they do not count as
 * requests. One connection per user and cluster.
 */
/** Where a run folder keeps Temporal's .proto files (clusters without reflection). */
export const TEMPORAL_PROTO_DIR = 'temporal-protos';

export const TEMPORAL_RUNTIME = `
const TCLIENTS = {};
const WS = 'temporal.api.workflowservice.v1.WorkflowService/';
const WF_RESULT = new Counter('temporal_workflows');
function tclient(addr, tls) {
  let c = TCLIENTS[addr];
  if (!c) { c = TPROTO_CLIENT || new grpc.Client(); c.connect(addr, { plaintext: !tls, reflect: !TPROTO_CLIENT, timeout: '10s' }); TCLIENTS[addr] = c; }
  return c;
}
const etype = (e) => String(e.eventType || e.event_type || '');
const etime = (e) => Date.parse(e.eventTime || e.event_time || '');
function temporalRun(o, step) {
  const c = tclient(o.address, o.tls);
  const id = o.idPrefix + '-' + __VU + '-' + __ITER + '-' + Date.now() + '-' + Math.floor(Math.random() * 1e6);
  const t0 = Date.now();
  const req = { namespace: o.namespace, workflow_id: id, workflow_type: { name: o.workflow }, task_queue: { name: o.taskQueue }, request_id: id, identity: 'dmeter-' + __VU, workflow_execution_timeout: o.timeoutSec + 's' };
  if (o.input !== undefined) req.input = { payloads: [{ metadata: { encoding: encoding.b64encode('json/plain') }, data: encoding.b64encode(JSON.stringify(o.input)) }] };
  const r = c.invoke(WS + 'StartWorkflowExecution', req, { tags: { name: step + ' · start', step: step }, timeout: '30s' });
  if (r.status !== grpc.StatusOK) { WF_RESULT.add(1, { step: step, outcome: 'not started' }); console.error(step + ': could not start: ' + (r.error && r.error.message)); return false; }
  STEP.add(Date.now() - t0, { step: step + ' · start', ok: 'true' });
  if (!o.waitForResult) { WF_RESULT.add(1, { step: step, outcome: 'started' }); return true; }
  const runId = r.message.runId || r.message.run_id;
  const execution = { workflow_id: id, run_id: runId };
  let closed = null;
  const deadline = Date.now() + o.timeoutSec * 1000;
  while (!closed && Date.now() < deadline) {
    const h = c.invoke(WS + 'GetWorkflowExecutionHistory', { namespace: o.namespace, execution: execution, wait_new_event: true, history_event_filter_type: 'HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT' }, { tags: { name: step + ' · wait', step: step, dmeter: 'poll' }, timeout: '75s' });
    if (h.status !== grpc.StatusOK) break;
    const evs = (h.message.history && h.message.history.events) || [];
    if (evs.length) closed = evs[evs.length - 1];
  }
  const outcome = closed ? etype(closed).replace('EVENT_TYPE_WORKFLOW_EXECUTION_', '').toLowerCase() : 'no result';
  const ok = outcome === 'completed';
  STEP.add(Date.now() - t0, { step: step + ' · end to end', ok: String(ok) });
  WF_RESULT.add(1, { step: step, outcome: outcome });
  if (!ok) console.error(step + ': workflow ' + id + ' ' + outcome);
  if (o.details && closed) {
    const all = [];
    let token = undefined;
    for (let page = 0; page < 20; page++) {
      const q = { namespace: o.namespace, execution: execution, maximum_page_size: 1000 };
      if (token) q.next_page_token = token;
      const h = c.invoke(WS + 'GetWorkflowExecutionHistory', q, { tags: { name: step + ' · history', step: step, dmeter: 'poll' }, timeout: '30s' });
      if (h.status !== grpc.StatusOK) break;
      for (const e of ((h.message.history && h.message.history.events) || [])) all.push(e);
      token = h.message.nextPageToken || h.message.next_page_token;
      if (!token) break;
    }
    const waiting = { WORKFLOW: [], ACTIVITY: [] };
    for (const e of all) {
      const m = /^EVENT_TYPE_(WORKFLOW|ACTIVITY)_TASK_(SCHEDULED|STARTED)$/.exec(etype(e));
      if (!m) continue;
      if (m[2] === 'SCHEDULED') waiting[m[1]].push(etime(e));
      else { const s = waiting[m[1]].shift(); const d = etime(e) - s; if (isFinite(d)) STEP.add(d, { step: step + ' · ' + m[1].toLowerCase() + ' task schedule-to-start', ok: 'true' }); }
    }
  }
  return ok;
}
`;

function stepBody(s: Step, indent: string): string {
  const i = indent;
  if (s.action === 'temporal') return `${i}try { if (!temporalRun(${js(s.temporal)}, ${js(s.name)})) bad = true; } catch (e) { bad = true; ERRORS.add(1, { step: ${js(s.name)} }); console.error(${js(`${s.name}: `)} + e); }`;
  if (s.action === 'browser') {
    const p = s.page!;
    return [
      `${i}{ const page = await browser.newPage();`,
      `${i}  try { await page.goto(${js(p.url)}, { waitUntil: 'load' });${p.waitFor ? ` await page.locator(${js(p.waitFor)}).waitFor();` : ''} }`,
      `${i}  catch (e) { bad = true; ERRORS.add(1, { step: ${js(s.name)} }); console.error(${js(`${s.name}: `)} + e); }`,
      `${i}  finally { await page.close(); } }`,
    ].join('\n');
  }
  return s.calls.map((c) => `${i}{ const r = ${callExpr(c, s.name)}; if (!(r.status >= 200 && r.status < 400)) bad = true; }`).join('\n');
}

/** A journey script for adjacent api_call / browser steps of a workflow, with the threads on this target. */
export function journeyScript(wf: Workflow, steps: Step[], threads: ThreadMap, iterations: number): string {
  const vus = Math.max(1, ...steps.map((s) => threads.get(s) ?? 0));
  const browserUsed = usesBrowser(steps);
  const lines: string[] = [
    `// Generated by Dmeter from the workflow "${wf.name.replace(/[\r\n]/g, ' ')}".`,
    `import http from 'k6/http';`,
    `import { sleep } from 'k6';`,
    `import { Counter, Trend } from 'k6/metrics';`,
    ...(browserUsed ? [`import { browser } from 'k6/browser';`] : []),
    ...(usesTemporal(steps) ? [`import grpc from 'k6/net/grpc';`, `import encoding from 'k6/encoding';`] : []),
    `const STEP = new Trend('step', true);`,
    `const JOURNEY = new Trend('journey', true);`,
    `const ERRORS = new Counter('step_errors');`,
    `http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }));`,
    ...(usesTemporal(steps) ? [(() => { const p = steps.find((x) => x.temporal?.protos)?.temporal?.protos; return p ? `const TPROTO_CLIENT = new grpc.Client();\nTPROTO_CLIENT.load([${js(TEMPORAL_PROTO_DIR)}], ${js(p.file)});` : 'const TPROTO_CLIENT = null;'; })(), TEMPORAL_RUNTIME] : []),
    `export const options = { scenarios: { journey: { executor: 'per-vu-iterations', vus: ${vus}, iterations: ${Math.max(1, iterations)}, maxDuration: '24h'${browserUsed ? `, options: { browser: { type: 'chromium' } }` : ''} } } };`,
    `export default ${browserUsed ? 'async ' : ''}function () {`,
    `  const j0 = Date.now();`,
    `  let ran = false;`,
  ];
  // Adjacent steps with the same group: in parallel.
  const blocks: Step[][] = [];
  for (const s of steps) { const last = blocks[blocks.length - 1]; if (last && s.group && last[0].group === s.group) last.push(s); else blocks.push([s]); }
  for (const block of blocks) {
    const active = block.filter((s) => (threads.get(s) ?? 0) > 0);
    if (!active.length) continue;
    if (active.length > 1 && active.every((s) => s.action === 'api_call')) {
      const n = Math.max(...active.map((s) => s.iterations));
      lines.push(`  // parallel: ${active.map((s) => s.name).join(', ').replace(/[\r\n]/g, ' ')}`);
      lines.push(`  for (let i = 0; i < ${n}; i++) {`);
      lines.push(`    const items = [], names = [];`);
      for (const s of active) lines.push(`    if (__VU <= ${threads.get(s)} && i < ${s.iterations}) { ${s.calls.map((c) => `items.push(${batchItem(c, s.name)});`).join(' ')} names.push(${js(s.name)}); }`);
      lines.push(`    if (!items.length) continue;`, `    ran = true;`, `    const t0 = Date.now();`, `    const rs = http.batch(items);`, `    const ms = Date.now() - t0;`, `    names.forEach((n) => STEP.add(ms, { step: n, ok: String(rs.every((r, k) => items[k][3].tags.step !== n || (r.status >= 200 && r.status < 400))) }));`);
      const think = Math.max(...active.map((s) => s.thinkTime));
      if (think > 0) lines.push(`    sleep(${think});`);
      lines.push(`  }`);
      continue;
    }
    for (const s of active) {
      lines.push(`  if (__VU <= ${threads.get(s)}) {`);
      lines.push(`    ran = true;`);
      lines.push(`    for (let i = 0; i < ${s.iterations}; i++) {`);
      lines.push(`      const t0 = Date.now();`, `      let bad = false;`);
      lines.push(stepBody(s, '      '));
      lines.push(`      STEP.add(Date.now() - t0, { step: ${js(s.name)}, ok: String(!bad) });`);
      if (s.thinkTime > 0) lines.push(`      sleep(${s.thinkTime});`);
      lines.push(`    }`, `  }`);
    }
  }
  lines.push(`  if (ran) JOURNEY.add(Date.now() - j0, { step: ${js(wf.name)} });`, `}`, ``);
  return lines.join('\n');
}

/** A k6_test step: its options as they are (vus, duration, stages…), its calls in order, then think time. */
export function k6TestScript(s: Step): string {
  const opts = { ...(s.k6Options ?? {}) };
  delete opts.thresholds;
  return [
    `// Generated by Dmeter from the k6 test "${s.name.replace(/[\r\n]/g, ' ')}".`,
    `import http from 'k6/http';`,
    `import { sleep } from 'k6';`,
    `import { Trend } from 'k6/metrics';`,
    `const STEP = new Trend('step', true);`,
    `http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }));`,
    `export const options = ${js(opts)};`,
    `export default function () {`,
    `  const t0 = Date.now();`,
    ...s.calls.map((c) => `  ${callExpr(c, s.name)};`),
    `  STEP.add(Date.now() - t0, { step: ${js(s.name)} });`,
    ...(s.thinkTime > 0 ? [`  sleep(${s.thinkTime});`] : []),
    `}`, ``,
  ].join('\n');
}
