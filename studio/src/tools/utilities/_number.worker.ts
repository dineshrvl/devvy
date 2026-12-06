/// <reference lib="webworker" />
import { doNumberJob, type NumberJob } from './_numberJobs';

self.onmessage = (e: MessageEvent<NumberJob>) => {
  try { self.postMessage({ ok: true, result: doNumberJob(e.data) }); }
  catch (err) { self.postMessage({ ok: false, error: (err as Error)?.message || String(err) }); }
};
