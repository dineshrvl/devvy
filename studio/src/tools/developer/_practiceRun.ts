/**
 * Runs a solution on a problem's tests.
 *
 * JavaScript runs in a Web Worker inside the app (as the Code Executor does).
 *
 * Python runs where DataFrame Studio runs it (tools/data/_pyRuntime.ts): on the Devvy engine's own
 * Python in the desktop app and VS Code, and in the browser (Pyodide, downloaded once from this
 * site after the user agrees) in the web app. Neither needs a Python installed on the computer and
 * neither needs any package. A build with no engine and no vendored runtime falls back to the Code
 * Executor's in-browser Python.
 *
 * That runtime keeps one Python session alive between runs, so each run executes the whole program
 * in a namespace of its own: a function left over from an earlier attempt can never pass a test.
 */
import type { Problem, Test } from './_practiceTypes';
import { sameAnswer } from './_practiceTypes';
import { jsProgram, pythonProgram, readResults } from './_practiceHarness';
import type { Offer, PyRuntime } from '../data/_pyRuntime';

export type Lang = 'python' | 'javascript';
export interface CaseResult { test: Test; pass: boolean; got?: unknown; error?: string; ms?: number }
export interface RunReport {
  cases: CaseResult[]; printed: string; error?: string; note?: string; ms: number;
  /** Python has to be downloaded first (the web app, once): nothing ran. Run again with `download` to accept. */
  offer?: Offer;
}
export interface RunOptions {
  signal?: AbortSignal;
  /** The user agreed to the download in `offer`. */
  download?: boolean;
  onProgress?: (done: number, total: number) => void;
}

const JS_SECONDS = 10;
const PY_SECONDS = 20;

let python: Promise<PyRuntime | null> | null = null;
/** Let go of the Python session (the screen closed). */
export function closePython(): void {
  const p = python; python = null;
  void p?.then((rt) => rt?.close(), () => {});
}

/** The program, run in a fresh namespace so nothing survives from one run to the next. */
export const isolated = (program: string) => `exec(compile(${JSON.stringify(program)}, "solution.py", "exec"), {"__name__": "__main__"})\n`;

interface Raw { stdout: string; stderr: string; failed: boolean; timedOut: boolean; note?: string; offer?: Offer }

async function runPython(program: string, o: RunOptions): Promise<Raw> {
  const { chooseRuntime } = await import('../data/_pyRuntime');
  python ??= chooseRuntime();
  const rt = await python;
  if (!rt) {
    // No engine and no runtime served by this build: the Code Executor's Python in the browser.
    const { runInBrowser } = await import('~/legacy/apitools/runner');
    const r = await runInBrowser({ language: 'python', code: program, timeoutSec: PY_SECONDS, signal: o.signal });
    return { stdout: r.stdout, stderr: r.stderr, failed: !!r.exitCode, timedOut: !!r.timedOut, note: r.note };
  }
  const offer = await rt.missing([]);
  if (offer) {
    if (!o.download || offer.unavailable) return { stdout: '', stderr: '', failed: false, timedOut: false, offer };
    await rt.fetch([], o.onProgress ?? (() => {}), o.signal);
  }
  const a = await rt.run(isolated(program), { needs: [], timeout: PY_SECONDS, maxRows: 1 });
  return {
    stdout: a.stdout, stderr: [a.stderr.trim(), a.ok ? '' : a.error.trim()].filter(Boolean).join('\n'), failed: !a.ok, timedOut: !!a.timedOut,
    note: rt.kind === 'engine' ? 'Python ran on the Devvy engine on this computer' : 'Python ran in this browser (Pyodide); nothing was sent anywhere',
  };
}

async function runJavaScript(program: string, o: RunOptions): Promise<Raw> {
  const { runInBrowser } = await import('~/legacy/apitools/runner');
  const r = await runInBrowser({ language: 'javascript', code: program, timeoutSec: JS_SECONDS, signal: o.signal });
  return { stdout: r.stdout, stderr: r.stderr, failed: !!r.exitCode, timedOut: !!r.timedOut };
}

export async function runSolution(p: Problem, lang: Lang, code: string, tests: Test[], o: RunOptions = {}): Promise<RunReport> {
  const t0 = performance.now();
  let raw: Raw;
  try {
    raw = lang === 'python' ? await runPython(pythonProgram(p, code, tests), o) : await runJavaScript(jsProgram(p, code, tests), o);
  } catch (e) {
    if (lang === 'python') closePython();
    return { cases: [], printed: '', ms: 0, error: (e as Error).message || 'The run failed.' };
  }
  if (raw.offer) return { cases: [], printed: '', ms: 0, offer: raw.offer };
  const { results, printed } = readResults(raw.stdout);
  const stderr = raw.stderr.trim();
  const cases = tests.map((test, i): CaseResult => {
    const r = results.find((x) => x.i === i);
    if (!r) return { test, pass: false, error: raw.timedOut ? 'Time limit: the run was stopped (is there an endless loop?).' : 'Not run' };
    if (r.error) return { test, pass: false, error: r.error, ms: r.ms };
    return { test, pass: sameAnswer(p, r.got, test.out), got: r.got, ms: r.ms };
  });
  // A syntax error stops the whole program before any test: show it as the run's error.
  const error = !results.length && (stderr || raw.failed) ? (stderr || 'The program stopped before any test ran.')
    : raw.timedOut ? `Time limit reached (${lang === 'python' ? PY_SECONDS : JS_SECONDS} s).` : undefined;
  return { cases, printed: [printed, results.length ? stderr : ''].filter(Boolean).join('\n'), error, note: raw.note, ms: Math.round(performance.now() - t0) };
}
