/// <reference lib="webworker" />
/** Matching off the main thread for Reconcile & Match (see _match.ts). */
import { doMatchJob, type MatchJob } from './_match';

self.onmessage = (e: MessageEvent<MatchJob>) => {
  try { self.postMessage({ ok: true, result: doMatchJob(e.data) }); }
  catch (err) { self.postMessage({ ok: false, error: (err as Error)?.message || String(err) }); }
};
