/**
 * Pre-request and post-response scripts in the command-line runner.
 *
 * The scripts are the same as in the app (legacy/api/rest-script-core.ts wraps them with the `pm`
 * API); only the place they run differs. In Node they run in QuickJS, a separate JavaScript engine
 * compiled to WebAssembly (quickjs-emscripten): the script gets its own heap and globals and sees
 * nothing of Node. There is no `require`, no `process`, no `fetch`, no file or network access of
 * any kind: the only things passed in are the script's input (JSON text) and a console that
 * collects log lines. `node:vm` was not used because it is not a security boundary (a script can
 * climb out through constructors of objects passed in); isolated-vm was not used because it is a
 * native module that must be compiled for each Node version and platform.
 *
 * Limits, as in the app: the time limit (5 s by default, checked while the script runs, so an
 * endless loop is stopped), plus a memory limit and a stack limit.
 */
import { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-singlefile-cjs-release-sync';
import type { Exec, SandboxResult } from '@/api/rest-script-core';

const MEMORY_LIMIT = 64 * 1024 * 1024;
const STACK_LIMIT = 1024 * 1024;

let modulePromise: Promise<QuickJSWASMModule> | null = null;
const quickjs = () => (modulePromise ??= newQuickJSWASMModuleFromVariant(variant as never));

/** Small helpers browsers and workers have, written in plain JavaScript inside the sandbox. */
const SHIMS = String.raw`
const __b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
globalThis.btoa = (s) => { s = String(s); let out = ''; for (let i = 0; i < s.length; i += 3) { const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), c = s.charCodeAt(i + 2); if (a > 255 || b > 255 || c > 255) throw new Error('btoa: the string has characters outside Latin1.'); const n = (a << 16) | ((b || 0) << 8) | (c || 0); out += __b64[(n >> 18) & 63] + __b64[(n >> 12) & 63] + (i + 1 < s.length ? __b64[(n >> 6) & 63] : '=') + (i + 2 < s.length ? __b64[n & 63] : '='); } return out; };
globalThis.atob = (s) => { s = String(s).replace(/[\s=]+/g, ''); let out = ''; let buf = 0, bits = 0; for (const ch of s) { const v = __b64.indexOf(ch); if (v < 0) throw new Error('atob: not base64.'); buf = (buf << 6) | v; bits += 6; if (bits >= 8) { bits -= 8; out += String.fromCharCode((buf >> bits) & 255); } } return out; };
`;

/** Run wrapped script code in a fresh QuickJS context. Never throws. */
export const quickjsExec: Exec = async (wrapped, input, timeoutMs, signal): Promise<SandboxResult> => {
  const logs: string[] = [];
  const mod = await quickjs();
  const runtime = mod.newRuntime();
  runtime.setMemoryLimit(MEMORY_LIMIT);
  runtime.setMaxStackSize(STACK_LIMIT);
  const deadline = Date.now() + timeoutMs;
  const pastDeadline = shouldInterruptAfterDeadline(deadline);
  runtime.setInterruptHandler((rt) => pastDeadline(rt) || !!signal?.aborted);
  const vm = runtime.newContext();
  const timedOut = () => (signal?.aborted ? 'Cancelled' : `Stopped: the script ran longer than ${Math.round(timeoutMs / 1000)} seconds.`);
  try {
    const consoleObj = vm.newObject();
    const fmt = (args: unknown[]) => args.map((x) => (typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(' ');
    for (const [name, prefix] of [['log', ''], ['info', ''], ['warn', 'warn: '], ['error', 'error: ']] as const) {
      const fn = vm.newFunction(name, (...args) => { if (logs.length < 1000) logs.push(prefix + fmt(args.map((a) => vm.dump(a)))); });
      vm.setProp(consoleObj, name, fn); fn.dispose();
    }
    vm.setProp(vm.global, '__console', consoleObj); consoleObj.dispose();
    const inputHandle = vm.newString(input);
    vm.setProp(vm.global, '__input', inputHandle); inputHandle.dispose();
    const shim = vm.evalCode(SHIMS);
    if (shim.error) { shim.error.dispose(); } else shim.value.dispose();

    const code = `(async () => { const __v = await (async function (input, options, vars, console, response) {\n${wrapped}\n})(__input, {}, {}, __console, undefined); return __v === undefined ? undefined : JSON.stringify(__v); })()`;
    const started = vm.evalCode(code, 'script.js');
    if (started.error) {
      const err = vm.dump(started.error); started.error.dispose();
      return { ok: false, error: Date.now() >= deadline || signal?.aborted ? timedOut() : errorText(err), logs };
    }
    const promise = started.value;
    try {
      // Run the script's promise jobs until it settles. Each job is bound by the interrupt handler.
      for (;;) {
        const state = vm.getPromiseState(promise);
        if (state.type !== 'pending') break;
        if (Date.now() >= deadline || signal?.aborted) return { ok: false, error: timedOut(), logs };
        const jobs = runtime.executePendingJobs();
        if (jobs.error) {
          const err = vm.dump(jobs.error); jobs.error.dispose();
          return { ok: false, error: Date.now() >= deadline || signal?.aborted ? timedOut() : errorText(err), logs };
        }
        if (jobs.value === 0 && vm.getPromiseState(promise).type === 'pending') {
          return { ok: false, error: 'The script did not finish: it waits for something that never happens here (scripts have no timers or network).', logs };
        }
      }
      const state = vm.getPromiseState(promise);
      if (state.type === 'rejected') { const err = vm.dump(state.error); state.error.dispose(); return { ok: false, error: errorText(err), logs }; }
      if (state.type === 'fulfilled') {
        const v = vm.dump(state.value); state.value.dispose();
        return typeof v === 'string' ? { ok: true, text: v, json: true, logs } : { ok: true, text: '', json: false, logs };
      }
      return { ok: false, error: 'The script did not finish.', logs };
    } finally { promise.dispose(); }
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e), logs };
  } finally {
    try { vm.dispose(); runtime.dispose(); } catch { /* a context left with live handles after an error: the runtime goes with the process */ }
  }
};

function errorText(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { name?: string; message?: string };
    if (e.name === 'InternalError' && e.message === 'interrupted') return 'Stopped: the script ran longer than the time limit.';
    if (e.message) return String(e.message);
  }
  return String(err);
}
