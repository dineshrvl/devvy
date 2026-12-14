/**
 * After a crash: runs whose controller died are found through their locks (proc.ts). Their local k6, if
 * still running and still ours, is stopped; the raw results written so far are aggregated again (as a
 * stream, file by file) and the run is kept as "Interrupted" with its partial report.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { createGunzip } from 'node:zlib';
import { findOrphans, removeLock, stopOrphan, type Orphan } from './proc';
import { planReportHtml } from './planReport';
import { RunSession, type SessionTick } from './session';

/** Aggregate a finished or interrupted run folder's raw files (raw*.ndjson[.gz]) into a session. */
export async function aggregateRunDir(session: RunSession, dir: string): Promise<number> {
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter((f) => /^raw(-.+)?\.ndjson(\.gz)?$/.test(f)); } catch { return 0; }
  let n = 0;
  for (const f of files) {
    const source = /^raw-(.+?)\.ndjson/.exec(f)?.[1] ?? 'local';
    let input: NodeJS.ReadableStream = fs.createReadStream(path.join(dir, f));
    if (f.endsWith('.gz')) input = input.pipe(createGunzip());
    const rl = readline.createInterface({ input, crlfDelay: Infinity });
    try { for await (const line of rl) { session.stats.line(line, source); n++; } } catch { /* a cut gzip */ }
  }
  return n;
}

export interface Recovered { orphan: Orphan; stoppedK6: boolean; tick: SessionTick; reportPath?: string }

/** Find runs left by a dead controller, stop their k6, keep their partial results as Interrupted. */
export async function recoverOrphans(locksDir: string, o: { stopK6?: (orphan: Orphan) => Promise<boolean> } = {}): Promise<Recovered[]> {
  const out: Recovered[] = [];
  for (const orphan of await findOrphans(locksDir)) {
    const stoppedK6 = orphan.k6Running ? await (o.stopK6 ?? stopOrphan)(orphan) : false;
    const s = new RunSession(orphan.lock.runId, orphan.lock.name, orphan.lock.mode, 0, orphan.lock.workDir);
    await aggregateRunDir(s, orphan.lock.workDir);
    s.finish('interrupted', `Interrupted: the process that ran it (pid ${orphan.lock.hostPid}) ended during the run.${stoppedK6 ? ' Its k6 was still running and has been stopped.' : ''} Partial results.`);
    const tick = s.tick();
    let reportPath: string | undefined;
    try {
      reportPath = path.join(orphan.lock.workDir, 'report.html');
      fs.writeFileSync(reportPath, planReportHtml(tick, []));
      fs.writeFileSync(path.join(orphan.lock.workDir, 'summary.json'), JSON.stringify({ ...tick, log: undefined, samples: undefined }, null, 2));
    } catch { reportPath = undefined; }
    // Remote nodes of a distributed run are told to stop it on the next connect (their k6 also stops by
    // itself when the connection drops: the launcher watches its stdin).
    for (const id of orphan.lock.nodeIds ?? []) addPendingStop(locksDir, id, orphan.lock.runId);
    removeLock(locksDir, orphan.lock.runId);
    out.push({ orphan, stoppedK6, tick, reportPath });
  }
  return out;
}

/* ---------- runs to stop on nodes at the next connect ---------- */

const PENDING = 'remote-stops.json';
type Pending = Record<string, string[]>;
const readPending = (dir: string): Pending => { try { return JSON.parse(fs.readFileSync(path.join(dir, PENDING), 'utf8')); } catch { return {}; } };
const writePending = (dir: string, p: Pending) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, PENDING), JSON.stringify(p), { mode: 0o600 }); };
export function addPendingStop(dir: string, nodeId: string, runId: string) { const p = readPending(dir); p[nodeId] = [...new Set([...(p[nodeId] ?? []), runId])]; writePending(dir, p); }
export function pendingStopsFor(dir: string, nodeId: string): string[] { return readPending(dir)[nodeId] ?? []; }
export function clearPendingStop(dir: string, nodeId: string, runId: string) { const p = readPending(dir); p[nodeId] = (p[nodeId] ?? []).filter((x) => x !== runId); if (!p[nodeId].length) delete p[nodeId]; writePending(dir, p); }
