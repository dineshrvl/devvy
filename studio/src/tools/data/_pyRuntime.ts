/**
 * Where DataFrame Studio and SQL on Files run Python, and how its heavy parts arrive on first use.
 *
 * - The engine (desktop app, VS Code): a Python process per screen (backend/studio/dataframe_routes.py)
 *   with pandas, numpy, pyarrow and DuckDB as add-ons the engine downloads once, checked against
 *   their PyPI checksums (backend/addons.py). Real files, all the computer's memory, fast.
 * - The web app: Pyodide in a Web Worker (_py.worker.ts), fetched from this app's own address once
 *   and kept in Cache Storage (scripts/runtimes.mjs puts it there in the hosted build).
 *
 * Both run the same kernel (backend/studio/dataframe_kernel.py), so cells, results and errors look
 * the same. Nothing is downloaded until the user agrees to the size shown (`missing()` then `fetch()`).
 */
import { backendUrl } from '~/platform/api';
import { SERVERS } from '~/platform/servers';
import { engineInfo } from '~/platform/engine';
import KERNEL from '../../../../backend/studio/dataframe_kernel.py?raw';
import { addon as addonState, installAddon, type Addon } from './_dbApi';

export type Need = 'pandas' | 'pyarrow' | 'duckdb';
export interface Frame { name: string; rows: number; cols: number; columns: { name: string; dtype: string }[] }
export type PyValue =
  | { kind: 'table'; columns: string[]; dtypes: string[]; rows: unknown[][]; total: number; truncated: boolean }
  | { kind: 'text'; text: string }
  | { kind: 'none' };
export interface PyAnswer {
  ok: boolean; stdout: string; stderr: string; error: string; result: PyValue; frames: Frame[];
  durationMs?: number; timedOut?: boolean; restarted?: boolean;
}
export interface RunOptions { needs?: Need[]; timeout?: number; maxRows?: number }
/** What must be downloaded before the first run, for the prompt. */
export interface Offer { runtime: 'engine' | 'web'; title: string; bytes: number; detail: string; unavailable?: string }

export interface PyRuntime {
  kind: 'engine' | 'web';
  /** What to download first for these needs, or null when everything is here. */
  missing(needs: Need[]): Promise<Offer | null>;
  /** Download (after the user agreed), reporting bytes. */
  fetch(needs: Need[], onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<void>;
  /** Make a file readable by the code under its returned name (the session's working folder). */
  upload(file: File): Promise<string>;
  run(code: string, o?: RunOptions): Promise<PyAnswer>;
  sql(query: string, tables: Record<string, string>, o?: RunOptions): Promise<PyAnswer>;
  export(name: string, format: 'csv' | 'json' | 'jsonl' | 'parquet' | 'xlsx'): Promise<Blob>;
  /** Stop what runs. The session's variables are lost. */
  cancel(): Promise<void>;
  close(): void;
}

export class RuntimeError extends Error { constructor(message: string, readonly status = 0, readonly addon?: string) { super(message); } }

const ADDON_TITLES: Record<Need, string> = { pandas: 'pandas and numpy', pyarrow: 'pyarrow (Parquet)', duckdb: 'DuckDB' };
const mb = (n: number) => `${Math.max(1, Math.round(n / 1e6))} MB`;
const sessionId = () => `df-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------------------------------ engine

async function engineCall<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${backendUrl()}/api/studio/dataframe${path}`, {
      method, signal, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
      headers: body === undefined || body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new RuntimeError('The Devvy engine cannot be reached. Start the desktop app, or reopen this screen in VS Code.');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const d = data?.detail;
    if (res.status === 424 && d && typeof d === 'object') throw new RuntimeError(d.message, 424, d.addon);
    throw new RuntimeError(typeof d === 'string' ? d : text.slice(0, 300) || `The engine answered ${res.status}.`, res.status);
  }
  return data as T;
}

export class EngineRuntime implements PyRuntime {
  kind = 'engine' as const;
  private sid = sessionId();
  private running: AbortController | null = null;

  async missing(needs: Need[]): Promise<Offer | null> {
    const states: Addon[] = await Promise.all(needs.map((n) => addonState(n)));
    const todo = states.filter((s) => s.state !== 'installed' && s.state !== 'bundled');
    if (!todo.length) return null;
    const bad = todo.find((s) => s.state === 'unavailable');
    const bytes = todo.reduce((n, s) => n + (s.size ?? 0), 0);
    return { runtime: 'engine', title: todo.map((s) => ADDON_TITLES[s.name as Need] ?? s.title).join(', '), bytes,
      detail: `Downloaded once by the Devvy engine from the Python Package Index (about ${mb(bytes)}), checked against its published checksum and kept on this computer.`,
      unavailable: bad?.error || undefined };
  }

  async fetch(needs: Need[], onProgress: (done: number, total: number) => void, signal?: AbortSignal) {
    for (const n of needs) {
      let s = await addonState(n);
      if (s.state === 'installed' || s.state === 'bundled') continue;
      s = await installAddon(n);
      while (s.state === 'downloading' || s.state === 'not-installed') {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        onProgress(s.done, s.total);
        await sleep(400);
        s = await addonState(n);
      }
      if (s.state === 'failed' || s.state === 'unavailable') throw new RuntimeError(s.error || `${s.title} could not be downloaded.`);
    }
  }

  async upload(file: File) {
    const form = new FormData();
    form.append('session', this.sid);
    form.append('file', file, file.name);
    return (await engineCall<{ name: string }>('POST', '/upload', form)).name;
  }

  private async go(path: string, body: Record<string, unknown>): Promise<PyAnswer> {
    const ac = new AbortController();
    this.running = ac;
    try { return await engineCall<PyAnswer>('POST', path, { session: this.sid, ...body }, ac.signal); }
    finally { if (this.running === ac) this.running = null; }
  }

  run(code: string, o: RunOptions = {}) {
    return this.go('/run', { code, needs: o.needs ?? ['pandas'], timeout: o.timeout, maxRows: o.maxRows ?? 1000 });
  }

  sql(query: string, tables: Record<string, string>, o: RunOptions = {}) {
    return this.go('/sql', { query, tables, timeout: o.timeout, maxRows: o.maxRows ?? 1000 });
  }

  async export(name: string, format: 'csv' | 'json' | 'jsonl' | 'parquet' | 'xlsx') {
    const res = await fetch(`${backendUrl()}/api/studio/dataframe/export`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: this.sid, name, format }) });
    if (!res.ok) {
      let msg = `The export failed (${res.status}).`;
      try { const d = (await res.json())?.detail; if (typeof d === 'string') msg = d; else if (d?.message) throw new RuntimeError(d.message, 424, d.addon); } catch (e) { if (e instanceof RuntimeError) throw e; }
      throw new RuntimeError(msg, res.status);
    }
    return res.blob();
  }

  async cancel() { await engineCall('POST', '/cancel', { session: this.sid }).catch(() => null); }

  close() {
    void fetch(`${backendUrl()}/api/studio/dataframe/${encodeURIComponent(this.sid)}`, { method: 'DELETE' }).catch(() => null);
  }
}

// ------------------------------------------------------------------------------------------ web (Pyodide)

export interface Manifest { version: string; core: { name: string; size: number }[]; groups: Record<string, { packages: string[]; files: { name: string; size: number }[] }> }
/** Pinned in scripts/runtimes.mjs (PYODIDE.version). */
export const PYODIDE_VERSION = '314.0.8';
export const runtimeBase = () => `${(import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/')}runtimes/pyodide/${PYODIDE_VERSION}/`;
const doneKey = (group: string) => `devvy:pyodide:${PYODIDE_VERSION}:${group}`;

let manifestPromise: Promise<Manifest | null> | null = null;
/** The vendored runtime's manifest, or null when this build has none (desktop and VS Code builds). */
export function webManifest(): Promise<Manifest | null> {
  manifestPromise ??= fetch(`${runtimeBase()}manifest.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return manifestPromise;
}

export class WebRuntime implements PyRuntime {
  kind = 'web' as const;
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private loaded = new Set<string>();
  private files = new Map<string, File>();
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private onProgress: ((done: number, total: number) => void) | null = null;

  constructor(private manifest: Manifest) {}

  private groups(needs: Need[]): string[] {
    const g = new Set<string>(needs);
    if (g.has('pyarrow')) g.add('pandas');
    return [...g].filter((x) => this.manifest.groups[x]);
  }

  private filesFor(groups: string[], core: boolean) {
    const seen = new Set<string>();
    return [...(core ? this.manifest.core : []), ...groups.flatMap((g) => this.manifest.groups[g].files)].filter((f) => (seen.has(f.name) ? false : (seen.add(f.name), true)));
  }

  async missing(needs: Need[]): Promise<Offer | null> {
    const todo = this.groups(needs).filter((g) => !this.loaded.has(g) && localStorage.getItem(doneKey(g)) !== '1');
    const core = !this.worker && localStorage.getItem(doneKey('core')) !== '1';
    // No packages asked for (Coding practice): Python itself is still a download the first time.
    if (!todo.length && !(core && !needs.length)) return null;
    const bytes = this.filesFor(todo, core).reduce((n, f) => n + f.size, 0);
    const names = todo.map((g) => ADDON_TITLES[g as Need] ?? g);
    return { runtime: 'web', title: !names.length ? 'Python' : core ? `Python for data (${names.join(', ')})` : names.join(', '), bytes,
      detail: `Downloaded once from this site (about ${mb(bytes)}) and kept by the browser, so the next visit starts without downloading. Your files stay on this device.` };
  }

  private post<T>(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker!.postMessage({ ...msg, id }, transfer);
    });
  }

  private start(groups: string[]): Promise<void> {
    const w = new Worker(new URL('./_py.worker.ts', import.meta.url), { type: 'module' });
    this.worker = w;
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') { this.onProgress?.(m.done, m.total); return; }
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.ok) p.resolve(m.value); else p.reject(new RuntimeError(m.error));
    };
    w.onerror = (e) => { for (const p of this.pending.values()) p.reject(new RuntimeError(e.message || 'Python stopped.')); this.pending.clear(); };
    const packages = groups.flatMap((g) => this.manifest.groups[g].packages);
    return this.post<boolean>({ type: 'init', version: PYODIDE_VERSION, base: runtimeBase(), files: this.filesFor(groups, true), packages, kernel: KERNEL })
      .then(async () => {
        for (const g of groups) { this.loaded.add(g); localStorage.setItem(doneKey(g), '1'); }
        localStorage.setItem(doneKey('core'), '1');
        for (const [name, f] of this.files) await this.post({ type: 'file', name, data: await f.arrayBuffer() });
      });
  }

  async fetch(needs: Need[], onProgress: (done: number, total: number) => void) {
    this.onProgress = onProgress;
    try {
      const groups = this.groups(needs);
      if (!this.worker || !this.ready) { this.ready = this.start(groups); await this.ready; return; }
      await this.ready;
      const more = groups.filter((g) => !this.loaded.has(g));
      if (!more.length) return;
      await this.post({ type: 'packages', files: this.filesFor(more, false), packages: more.flatMap((g) => this.manifest.groups[g].packages) });
      for (const g of more) { this.loaded.add(g); localStorage.setItem(doneKey(g), '1'); }
    } catch (e) { this.reset(); throw e; } finally { this.onProgress = null; }
  }

  private async need(needs: Need[]) {
    if (!this.worker || this.groups(needs).some((g) => !this.loaded.has(g))) await this.fetch(needs, () => {});
    await this.ready;
  }

  async upload(file: File) {
    const name = file.name.replace(/[\\/]/g, '_');
    this.files.set(name, file);
    if (this.worker && this.ready) { await this.ready; await this.post({ type: 'file', name, data: await file.arrayBuffer() }); }
    return name;
  }

  private async call(req: Record<string, unknown>, needs: Need[], timeout?: number): Promise<PyAnswer> {
    await this.need(needs);
    const t0 = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = (timeout ?? 120) * 1000;
    try {
      const answer = await Promise.race([
        this.post<PyAnswer>({ type: 'call', req }),
        new Promise<PyAnswer>((resolve) => {
          timer = setTimeout(() => {
            this.reset();
            resolve({ ok: false, timedOut: true, restarted: true, stdout: '', stderr: '', frames: [], result: { kind: 'none' },
              error: `Stopped after ${limit / 1000} seconds (the time limit). Python was restarted, so variables are gone: run the cells again, or raise the time limit.` });
          }, limit);
        }),
      ]);
      return { ...answer, durationMs: answer.durationMs ?? Math.round(performance.now() - t0) };
    } catch (e) {
      if (!this.worker) return { ok: false, restarted: true, stdout: '', stderr: '', frames: [], result: { kind: 'none' }, error: 'Stopped. Python was restarted, so variables are gone: run the cells again.' };
      throw e;
    } finally { clearTimeout(timer); }
  }

  run(code: string, o: RunOptions = {}) { return this.call({ op: 'run', code, maxRows: o.maxRows ?? 1000 }, o.needs ?? ['pandas'], o.timeout); }

  sql(query: string, tables: Record<string, string>, o: RunOptions = {}) {
    const paths = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, `/data/${v}`]));
    return this.call({ op: 'sql', query, tables: paths, maxRows: o.maxRows ?? 1000 }, ['duckdb'], o.timeout);
  }

  async export(name: string, format: 'csv' | 'json' | 'jsonl' | 'parquet' | 'xlsx') {
    if (format === 'xlsx') throw new RuntimeError('Excel export is made in the page: export as JSON first.');
    await this.need(format === 'parquet' ? ['pyarrow'] : ['pandas']);
    const path = `/data/.export-${name}.${format}`;
    const r = await this.post<{ ok: boolean; error: string }>({ type: 'call', req: { op: 'export', name, format, path } });
    if (!r.ok) throw new RuntimeError(r.error);
    const bytes = await this.post<Uint8Array>({ type: 'read', path });
    const mime = format === 'csv' ? 'text/csv' : format === 'parquet' ? 'application/vnd.apache.parquet' : 'application/json';
    return new Blob([bytes as BlobPart], { type: mime });
  }

  private reset() {
    this.worker?.terminate();
    this.worker = null; this.ready = null; this.loaded.clear();
    for (const p of this.pending.values()) p.reject(new RuntimeError('Stopped.'));
    this.pending.clear();
  }

  async cancel() { this.reset(); }
  close() { this.reset(); this.files.clear(); }
}

// ------------------------------------------------------------------------------------------ choice

/** For tests: replace the runtime the screens get. */
let override: (() => Promise<PyRuntime | null>) | null = null;
export function setRuntimeForTests(f: (() => Promise<PyRuntime | null>) | null) { override = f; }

/** The engine when the app has one (desktop, VS Code), else Python in the browser when this build serves it, else null. */
export async function chooseRuntime(): Promise<PyRuntime | null> {
  if (override) return override();
  if (engineInfo()) return new EngineRuntime();
  const m = await webManifest();
  return m ? new WebRuntime(m) : null;
}

export const NO_RUNTIME = `This screen runs Python, which this build of Devvy does not have. Use the Devvy desktop app or the VS Code extension (Python runs on the engine)${SERVERS.site ? `, or the web app at ${SERVERS.homeName} (Python runs in the browser)` : ''}.`;
