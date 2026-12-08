/**
 * JavaScript steps outside the app (the command-line runner and scheduled runs).
 *
 * Each run gets its own worker thread with an empty environment and memory limits, and inside it a
 * fresh `node:vm` context. Nothing from Node's side is put into the context: the step's data goes in
 * as JSON text and is parsed there, `console` is defined there, and the result and logs come out as
 * JSON text. So the step's objects, functions and errors all belong to the context, and their
 * constructors cannot reach Node's `Function`, `process` or `require`. Code generation from strings
 * (`eval`, `new Function`) and WebAssembly are off in the context.
 *
 * The context has no timers, network or I/O, so a run is finished once its microtasks are drained;
 * the time limit covers the code and those microtasks. A run that has not finished by then, or is
 * cancelled, has its worker terminated.
 */
import { Worker } from 'node:worker_threads';
import type { SandboxRun } from '~/workflows/steps';

export interface SandboxData { input: string; options: Record<string, unknown>; vars: Record<string, string> }

// Runs in the worker (CommonJS, eval). Only strings cross into and out of the vm context.
const WORKER_SRC = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const vm = require('node:vm');
const { code, data, timeoutMs, nullProto } = workerData;
const reply = (r) => parentPort.postMessage(r);
try {
  // A global object that belongs to the context (Node 22.8+), else one with no prototype: either way
  // the global's properties do not lead back to this side's Object or Function.
  const holder = !nullProto && vm.constants && vm.constants.DONT_CONTEXTIFY !== undefined ? vm.constants.DONT_CONTEXTIFY : Object.create(null);
  const ctx = vm.createContext(holder, { codeGeneration: { strings: false, wasm: false }, microtaskMode: 'afterEvaluate' });
  const setup = '(() => {"use strict";' +
    'const J = JSON, parse = J.parse, stringify = J.stringify, S = String, then = Promise.prototype.then, call = Function.prototype.call;' +
    'const d = parse(' + JSON.stringify(data) + ');' +
    'const logs = []; const st = { done: false, ok: false, text: "", json: false, error: "" };' +
    'const show = (x) => { if (typeof x === "string") return x; try { const s = stringify(x); return s === undefined ? S(x) : s; } catch (e) { try { return S(x); } catch (e2) { return "[value]"; } } };' +
    'const line = (pre) => (...a) => { if (logs.length < 500) logs.push(pre + a.map(show).join(" ")); };' +
    'const def = (k, v) => Object.defineProperty(globalThis, k, { value: v, writable: false, enumerable: false, configurable: false });' +
    'globalThis.input = d.input; globalThis.options = d.options; globalThis.vars = d.vars;' +
    'globalThis.console = Object.freeze({ log: line(""), info: line(""), warn: line("warn: "), error: line("error: "), debug: line("") });' +
    'def("__devvyStart", (fn) => { let p; try { p = fn(); } catch (e) { st.done = true; st.error = show(e && e.message !== undefined ? e.message : e); return; }' +
    '  call.call(then, p, (v) => { try { if (typeof v === "string") { st.text = v; } else { const s = v === undefined ? "null" : stringify(v); st.text = s === undefined ? "null" : s; st.json = true; } st.ok = true; } catch (e) { st.error = show(e && e.message !== undefined ? e.message : e); } st.done = true; },' +
    '    (e) => { st.done = true; st.error = show(e && e.message !== undefined ? e.message : e); }); });' +
    'def("__devvyResult", () => stringify({ done: st.done, ok: st.ok, text: S(st.text), json: !!st.json, error: S(st.error), logs: logs.slice(0, 500).map((l) => S(l)) }));' +
    '})();';
  vm.runInContext(setup, ctx, { timeout: timeoutMs, filename: 'setup.js' });
  let error = null;
  try {
    vm.runInContext('__devvyStart(async () => {\n' + code + '\n});', ctx, { timeout: timeoutMs, filename: 'transform.js' });
  } catch (e) {
    // Errors from vm itself (timeout, syntax) belong to this side; the step's own errors are caught in the context.
    error = /timed out/i.test(String(e && e.message)) ? 'Timed out after ' + timeoutMs + ' ms.' : String((e && e.message) || 'The code could not run.');
  }
  let out = null;
  try { out = vm.runInContext('__devvyResult()', ctx, { timeout: 1000, filename: 'result.js' }); } catch (e) { /* reported below */ }
  if (typeof out !== 'string') { reply({ ok: false, error: error || 'The code did not return a result.', logs: [] }); }
  else {
    const r = JSON.parse(out);
    const logs = Array.isArray(r.logs) ? r.logs.map(String) : [];
    if (error) reply({ ok: false, error, logs });
    else if (!r.done) reply({ ok: false, error: 'The code did not finish: it waits for something that never happens (there are no timers or network here).', logs });
    else if (!r.ok) reply({ ok: false, error: String(r.error), logs });
    else reply({ ok: true, text: String(r.text), json: !!r.json, logs });
  }
} catch (e) {
  reply({ ok: false, error: String((e && e.message) || e), logs: [] });
}
`;

/** Run a JavaScript step's code with only `input`, `options`, `vars` and `console`. */
export function runCodeInVm(code: string, data: SandboxData, opts: { timeoutMs?: number; signal?: AbortSignal; /** Tests: use the older Node.js global (no prototype) even where a newer one exists. */ nullProtoGlobal?: boolean } = {}): Promise<SandboxRun> {
  const timeoutMs = Math.max(100, opts.timeoutMs ?? 30_000);
  if (opts.signal?.aborted) return Promise.reject(new DOMException('Cancelled', 'AbortError'));
  let json: string;
  try {
    // Data crosses as JSON only (functions, prototypes and getters do not survive).
    json = JSON.stringify({ input: String(data.input ?? ''), options: data.options ?? {}, vars: data.vars ?? {} });
  } catch (e) {
    return Promise.resolve({ ok: false, error: `The step's data cannot be passed to the code: ${(e as Error).message}`, logs: [] });
  }
  return new Promise<SandboxRun>((resolve, reject) => {
    const worker = new Worker(WORKER_SRC, {
      eval: true,
      workerData: { code: String(code), data: json, timeoutMs, nullProto: !!opts.nullProtoGlobal },
      env: {},
      argv: [],
      execArgv: [],
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32, codeRangeSizeMb: 32, stackSizeMb: 4 },
    });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      opts.signal?.removeEventListener('abort', onAbort);
      void worker.terminate();
      fn();
    };
    const onAbort = () => finish(() => reject(new DOMException('Cancelled', 'AbortError')));
    // Backstop: the vm limit stops the code; this stops a worker that does not answer.
    const guard = setTimeout(() => finish(() => resolve({ ok: false, error: `Timed out after ${timeoutMs} ms.`, logs: [] })), timeoutMs + 5000);
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    worker.once('message', (m: SandboxRun) => finish(() => resolve({
      ok: !!m?.ok,
      ...(m?.ok ? { text: String(m.text ?? ''), json: !!m.json } : { error: String(m?.error ?? 'The code failed.') }),
      logs: Array.isArray(m?.logs) ? m.logs.map(String) : [],
    })));
    worker.once('error', (e: Error) => finish(() => resolve({ ok: false, error: /memory/i.test(e.message) ? 'The code used too much memory.' : e.message, logs: [] })));
    worker.once('exit', (c) => finish(() => resolve({ ok: false, error: `The code stopped (exit ${c}).`, logs: [] })));
  });
}
