import { doNumberJob, type NumberJob } from './_numberJobs';

const aborted = () => { const e = new Error('Cancelled'); e.name = 'AbortError'; return e; };

/**
 * Run a whole-number job off the main thread. Cancelling (the workbench's signal) stops the worker at once.
 * Where workers are not available the job runs on the page instead.
 */
export function runNumberJob<T>(job: NumberJob, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(aborted());
  let worker: Worker | null = null;
  try { if (typeof Worker !== 'undefined') worker = new Worker(new URL('./_number.worker.ts', import.meta.url), { type: 'module' }); } catch { worker = null; }
  if (!worker) return new Promise<T>((resolve, reject) => { setTimeout(() => { if (signal?.aborted) return reject(aborted()); try { resolve(doNumberJob(job) as T); } catch (e) { reject(e); } }, 0); });
  const w = worker;
  return new Promise<T>((resolve, reject) => {
    const stop = () => { w.terminate(); reject(aborted()); };
    signal?.addEventListener('abort', stop, { once: true });
    const done = () => { signal?.removeEventListener('abort', stop); w.terminate(); };
    w.onmessage = (e: MessageEvent<{ ok: boolean; result?: T; error?: string }>) => { done(); if (e.data.ok) resolve(e.data.result as T); else reject(new Error(e.data.error || 'The calculation failed.')); };
    w.onerror = (e) => { done(); reject(new Error(e.message || 'The calculation could not be started.')); };
    w.postMessage(job);
  });
}
