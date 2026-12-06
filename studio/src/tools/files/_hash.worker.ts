/// <reference lib="webworker" />
/** Worker side of `createHasher`: hashes and compares files in chunks off the main thread. */
import { compareBlobs, hashBlob, type WorkerReply, type WorkerRequest } from './_hash';

const running = new Map<number, AbortController>();
const post = (m: WorkerReply) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const m = e.data;
  if (m.op === 'cancel') { running.get(m.id)?.abort(); return; }
  const ctl = new AbortController();
  running.set(m.id, ctl);
  let last = 0;
  // At most about 20 progress messages a second.
  const progress = (done: number, total: number) => { const now = Date.now(); if (now - last > 50 || done >= total) { last = now; post({ id: m.id, kind: 'progress', done, total }); } };
  try {
    const result = m.op === 'hash' ? await hashBlob(m.blob, m.algos, progress, ctl.signal) : await compareBlobs(m.a, m.b, progress, ctl.signal);
    post({ id: m.id, kind: 'done', result });
  } catch (err) {
    post({ id: m.id, kind: 'error', message: (err as Error)?.message || 'Hashing failed.', aborted: (err as Error)?.name === 'AbortError' });
  } finally { running.delete(m.id); }
};
