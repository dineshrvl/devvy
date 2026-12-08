/**
 * Sends image jobs to a small pool of Web Workers, with progress and cancel. Stopping a job ends its worker at
 * once, so even a long AVIF encode stops immediately. Where workers (or OffscreenCanvas, for jobs that draw) are
 * not available, the same code runs on the page instead.
 */
import type { Encoded, Job, JobResult, Processed } from './_pipeline';
import { hasOffscreen, type Pixels } from './_surface';

export interface JobOpts { signal?: AbortSignal; onProgress?: (stage: string, done: number) => void }
interface Task { id: number; job: Job; transfer: Transferable[]; opts: JobOpts; resolve: (r: JobResult) => void; reject: (e: Error) => void; onAbort?: () => void }
interface Slot { worker: Worker; task: Task | null; ready: boolean; timer?: ReturnType<typeof setTimeout> }

let seq = 0, broken = false;
const slots: Slot[] = [], queue: Task[] = [];
const poolSize = () => Math.max(1, Math.min(4, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2) - 1));
const aborted = () => new DOMException('Stopped', 'AbortError');
/** Jobs that draw need a canvas inside the worker. */
const needsCanvas = (j: Job) => j.kind === 'process' || j.kind === 'photo';
export const workersUsable = (j?: Job) => !broken && typeof Worker !== 'undefined' && (!j || !needsCanvas(j) || hasOffscreen());

/** Workers cannot be used here (blocked, or their code did not load): everything waiting runs on the page instead. */
export const WORKERS_LOST = 'The background workers for images stopped on this device, so this image was not finished. Try again: it will now run on the page.';
function giveUp() {
  broken = true;
  for (const s of slots.splice(0)) {
    // A job already handed to a worker moved its buffers there, so it cannot be run again here: it fails with a reason.
    const t = s.task;
    finish(s); clearTimeout(s.timer); s.worker.terminate();
    t?.reject(new Error(WORKERS_LOST));
  }
  for (const t of queue.splice(0)) inline(t.job, t.opts).then(t.resolve, t.reject);
}

function spawn(): Slot | null {
  try {
    const slot: Slot = { worker: new Worker(new URL('./_image.worker.ts', import.meta.url), { type: 'module' }), task: null, ready: false };
    // A job is only handed over once the worker has said it is running, so no picture is lost to a worker that never starts.
    slot.timer = setTimeout(() => { if (!slot.ready) giveUp(); }, 15000);
    slot.worker.onmessage = (e: MessageEvent<{ ready?: boolean; id: number; stage?: string; done?: number; result?: JobResult; error?: string; name?: string }>) => {
      const t = slot.task, m = e.data;
      if (m.ready) { slot.ready = true; clearTimeout(slot.timer); pump(); return; }
      if (!t || t.id !== m.id) return;
      if (m.stage !== undefined) { t.opts.onProgress?.(m.stage, m.done ?? 0); return; }
      finish(slot);
      if (m.result) t.resolve(m.result);
      else { const err = new Error(m.error || 'The image could not be processed.'); if (m.name) err.name = m.name; t.reject(err); }
      pump();
    };
    slot.worker.onerror = () => {
      if (!slot.ready) { giveUp(); return; }
      const t = slot.task;
      drop(slot);
      t?.reject(new Error('The image could not be processed. It may be too large for this device.'));
      pump();
    };
    slots.push(slot);
    return slot;
  } catch { return null; }
}
function finish(slot: Slot) { const t = slot.task; if (t?.onAbort) t.opts.signal?.removeEventListener('abort', t.onAbort); slot.task = null; }
function drop(slot: Slot) { finish(slot); clearTimeout(slot.timer); slot.worker.terminate(); const i = slots.indexOf(slot); if (i >= 0) slots.splice(i, 1); }

function pump() {
  while (queue.length) {
    const slot = slots.find((s) => s.ready && !s.task);
    if (!slot) {
      const starting = slots.filter((s) => !s.ready).length, busy = slots.length - starting;
      // Start another worker when every running one is busy and there is room; the job waits for it to report in.
      if (starting < queue.length && slots.length < poolSize() && !spawn() && !busy && !starting) giveUp();
      return;
    }
    const t = queue.shift()!;
    slot.task = t;
    try { slot.worker.postMessage({ id: t.id, job: t.job }, t.transfer); }
    catch (e) { finish(slot); t.reject(e as Error); }
  }
}

/** The same job on the page. Progress still arrives; cancel takes effect between steps. */
async function inline(job: Job, opts: JobOpts): Promise<JobResult> {
  if (opts.signal?.aborted) throw aborted();
  const { runJob } = await import('./_pipeline');
  // Let the screen paint the "working" state before the page is busy.
  await new Promise((r) => setTimeout(r, 0));
  return runJob(job, opts.onProgress, () => !!opts.signal?.aborted);
}

/** Run a job in a worker, or on the page when workers cannot be used. Buffers in `transfer` move to the worker. */
export function run(job: Job, opts: JobOpts = {}, transfer: Transferable[] = []): Promise<JobResult> {
  if (opts.signal?.aborted) return Promise.reject(aborted());
  if (!workersUsable(job)) return inline(job, opts);
  return new Promise<JobResult>((resolve, reject) => {
    const task: Task = { id: ++seq, job, transfer, opts, resolve, reject };
    task.onAbort = () => {
      const q = queue.indexOf(task);
      if (q >= 0) queue.splice(q, 1);
      const slot = slots.find((s) => s.task === task);
      if (slot) drop(slot); // ends the running work at once; a new worker starts with the next job
      reject(aborted());
      pump();
    };
    opts.signal?.addEventListener('abort', task.onAbort, { once: true });
    queue.push(task);
    pump();
  });
}

/** How many jobs can run side by side (the batch screen sizes its queue to this). */
export const parallelJobs = () => (workersUsable() && hasOffscreen() ? poolSize() : 1);

export const encodeJob = (pixels: Pixels, spec: Extract<Job, { kind: 'encode' }>['spec'], opts?: JobOpts) =>
  run({ kind: 'encode', pixels, spec }, opts, [pixels.data.buffer as ArrayBuffer]) as Promise<Encoded>;
export const processJob = (job: Extract<Job, { kind: 'process' }>['job'], opts?: JobOpts, transfer: Transferable[] = []) =>
  run({ kind: 'process', job }, opts, transfer) as Promise<Processed>;
export const photoJob = (job: Extract<Job, { kind: 'photo' }>['job'], opts?: JobOpts, transfer: Transferable[] = []) =>
  run({ kind: 'photo', job }, opts, transfer) as Promise<Processed>;
export const repackJob = (bytes: Uint8Array, level?: number, opts?: JobOpts) => run({ kind: 'repack', bytes, level }, opts) as Promise<Encoded>;
export const decodeJob = (bytes: Uint8Array, opts?: JobOpts) => run({ kind: 'decode', bytes }, opts) as Promise<Pixels>;

export const blobOf = (e: Encoded): Blob => new Blob([e.bytes as BlobPart], { type: e.mime });
