/**
 * Runs Reconcile & Match jobs off the main thread when the tables are large, so the page stays
 * responsive while 100,000+ rows are matched. Small jobs, tests and places without workers run on the page.
 */
import { canUseWorker } from './_parse';
import { reconcile, type ReconcileJob, type ReconcileOutput } from './_reconcile';
import { dedupeTable, fuzzyMatchTables, type DedupeJob, type DedupeOutput, type FuzzyMatchJob, type MatchListOutput } from './_listMatch';

export type MatchJob = { kind: 'reconcile'; job: ReconcileJob } | { kind: 'fuzzy'; job: FuzzyMatchJob } | { kind: 'dedupe'; job: DedupeJob };
type ResultOf<J extends MatchJob> = J extends { kind: 'reconcile' } ? ReconcileOutput : J extends { kind: 'fuzzy' } ? MatchListOutput : DedupeOutput;

export function doMatchJob(j: MatchJob): ReconcileOutput | MatchListOutput | DedupeOutput {
  if (j.kind === 'reconcile') return reconcile(j.job);
  if (j.kind === 'fuzzy') return fuzzyMatchTables(j.job);
  return dedupeTable(j.job);
}

/** Rows below this are matched on the page: a worker round trip would cost more than it saves. */
export const MATCH_WORKER_ROWS = 3000;
const aborted = () => { const e = new Error('Cancelled'); e.name = 'AbortError'; return e; };
const rowsOf = (j: MatchJob) => (j.kind === 'dedupe' ? j.job.t.rows.length : j.job.a.rows.length + j.job.b.rows.length);

export function runMatchJob<J extends MatchJob>(j: J, signal?: AbortSignal): Promise<ResultOf<J>> {
  if (signal?.aborted) return Promise.reject(aborted());
  let worker: Worker | null = null;
  if (canUseWorker() && rowsOf(j) >= MATCH_WORKER_ROWS) {
    try { worker = new Worker(new URL('./_match.worker.ts', import.meta.url), { type: 'module' }); } catch { worker = null; }
  }
  if (!worker) return new Promise((resolve, reject) => { setTimeout(() => { if (signal?.aborted) return reject(aborted()); try { resolve(doMatchJob(j) as ResultOf<J>); } catch (e) { reject(e); } }, 0); });
  const w = worker;
  return new Promise((resolve, reject) => {
    const stop = () => { w.terminate(); reject(aborted()); };
    signal?.addEventListener('abort', stop, { once: true });
    const done = () => { signal?.removeEventListener('abort', stop); w.terminate(); };
    w.onmessage = (e: MessageEvent<{ ok: boolean; result?: ResultOf<J>; error?: string }>) => { done(); if (e.data.ok) resolve(e.data.result as ResultOf<J>); else reject(new Error(e.data.error || 'Matching failed.')); };
    w.onerror = (e) => { done(); reject(new Error(e.message || 'Matching could not be started.')); };
    w.postMessage(j);
  });
}
