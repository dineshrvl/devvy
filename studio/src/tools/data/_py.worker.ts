/// <reference lib="webworker" />
/**
 * Python in the browser for DataFrame Studio and SQL on Files: Pyodide (CPython compiled to
 * WebAssembly) running the same kernel as the engine (backend/studio/dataframe_kernel.py).
 *
 * The interpreter and the wheels come from this app's own address (runtimes/pyodide/<version>/, put
 * there by scripts/runtimes.mjs in the hosted build), never from a public CDN. They are fetched once,
 * with progress, and kept in Cache Storage, so the next visit starts without downloading.
 *
 * Messages in:  {type: 'init', id, base, files, packages, kernel}  start Python, load packages
 *               {type: 'packages', id, files, packages}            load more packages (pyarrow, duckdb)
 *               {type: 'file', id, name, data}                     put a file in /data
 *               {type: 'call', id, req}                            a kernel request (run, sql, export)
 *               {type: 'read', id, path}                           a file's bytes (exports)
 * Messages out: {id, ok, value | error} and {type: 'progress', done, total}.
 * Stop = the page terminates this worker (variables are lost); there is no other way to interrupt
 * Python running in WebAssembly without cross-origin isolation.
 */
const CACHE_PREFIX = 'devvy-pyodide-';
let py: any = null;
let base = '';
let cacheName = '';
let progress = { done: 0, total: 0 };

const send = (m: unknown) => (self as unknown as Worker).postMessage(m);

async function openCache(): Promise<Cache | null> {
  try { return typeof caches === 'undefined' ? null : await caches.open(cacheName); } catch { return null; }
}

/** Fetch one runtime file: from Cache Storage when it is there, else from the app's address (counted for the progress bar and then cached). */
async function cachedFetch(url: string, real: typeof fetch): Promise<Response> {
  const cache = await openCache();
  const hit = await cache?.match(url);
  if (hit) return hit;
  const res = await real(url);
  if (!res.ok || !res.body) return res;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    progress.done += value.length;
    send({ type: 'progress', done: progress.done, total: progress.total });
  }
  const copy = new Response(new Blob(chunks as BlobPart[]), { status: 200, headers: res.headers });
  try { await cache?.put(url, copy.clone()); } catch { /* storage full: it still works, without the cache */ }
  return copy;
}

function patchFetch() {
  const g = self as unknown as { fetch: typeof fetch; __devvyPatched?: boolean };
  if (g.__devvyPatched) return;
  g.__devvyPatched = true;
  const real = g.fetch.bind(self);
  g.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const abs = new URL(url, self.location.href).href;
    return abs.startsWith(base) ? cachedFetch(abs, real) : real(input, init);
  }) as typeof fetch;
}

async function prefetch(files: { name: string; size: number }[]) {
  const cache = await openCache();
  const missing: { name: string; size: number }[] = [];
  for (const f of files) if (!(await cache?.match(base + f.name))) missing.push(f);
  progress = { done: 0, total: missing.reduce((n, f) => n + f.size, 0) };
  send({ type: 'progress', done: 0, total: progress.total });
  for (const f of missing) {
    const r = await fetch(base + f.name);
    if (!r.ok) throw new Error(`${f.name} could not be downloaded (${r.status}). Check the connection and try again.`);
    await r.arrayBuffer();
  }
}

async function dropOldCaches() {
  try {
    for (const k of await caches.keys()) if (k.startsWith(CACHE_PREFIX) && k !== cacheName) await caches.delete(k);
  } catch { /* no Cache Storage */ }
}

async function handle(m: any): Promise<unknown> {
  switch (m.type) {
    case 'init': {
      base = new URL(m.base, self.location.href).href;
      cacheName = `${CACHE_PREFIX}${m.version}`;
      patchFetch();
      await prefetch(m.files);
      const mod = await import(/* @vite-ignore */ `${base}pyodide.mjs`);
      py = await mod.loadPyodide({ indexURL: base, lockFileURL: `${base}pyodide-lock.json`, stdout: () => {}, stderr: () => {} });
      if (m.packages?.length) await py.loadPackage(m.packages, { messageCallback: () => {}, errorCallback: () => {} });
      py.FS.mkdirTree('/data');
      py.FS.writeFile('/home/pyodide/devvy_kernel.py', m.kernel);
      py.runPython('import sys, os\nsys.path.insert(0, "/home/pyodide")\nos.chdir("/data")\nimport devvy_kernel');
      void dropOldCaches();
      return true;
    }
    case 'packages': {
      await prefetch(m.files);
      await py.loadPackage(m.packages, { messageCallback: () => {}, errorCallback: () => {} });
      return true;
    }
    case 'file': {
      py.FS.writeFile(`/data/${m.name}`, new Uint8Array(m.data));
      return `/data/${m.name}`;
    }
    case 'call': {
      const fn = py.globals.get('devvy_kernel') ?? py.pyimport('devvy_kernel');
      return JSON.parse(fn.handle_json(JSON.stringify(m.req)));
    }
    case 'read': {
      const bytes: Uint8Array = py.FS.readFile(m.path);
      try { py.FS.unlink(m.path); } catch { /* already gone */ }
      return bytes;
    }
    default: throw new Error(`Unknown message ${m.type}`);
  }
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  try { send({ id: m.id, ok: true, value: await handle(m) }); }
  catch (err) { send({ id: m.id, ok: false, error: (err as Error)?.message ?? String(err) }); }
};
