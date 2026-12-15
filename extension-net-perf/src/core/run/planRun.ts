/**
 * Running a Test Plan's k6 script on this machine. k6 is always a child process (its own process group),
 * never part of this process. It writes its metric points as NDJSON to stdout; this process aggregates
 * them as they stream by (fixed memory: counters and a histogram per sampler) and copies them to
 * raw.ndjson up to a size cap, then compresses that file at the end. k6's JSON log on stderr carries the
 * View Results Tree samples (bounded by the session). If this process dies, k6 loses its stdout and ends
 * on its next write; a run lock lets the next start find anything left over anyway.
 *
 * Stop (hard): SIGINT, then SIGTERM and SIGKILL after a few seconds. Shutdown (graceful): SIGINT, so k6
 * finishes its iterations, runs teardown and writes its summary; escalated only after 90 s.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { k6Env } from '../k6/runner';
import { parseSummaryExport } from '../k6/results';
import { exitMessage, removeLock, spawnTree, STOP_EXITING, STOP_GRACEFUL, STOP_NOW, TreeStopper, writeLock } from './proc';
import type { RunSession } from './session';
import { MemoryWatchdog } from './watchdog';

export interface PlanRunRequest {
  bin: string;
  /** The generated script (absolute path); data files sit next to it. */
  script: string;
  /** The run folder: raw.ndjson(.gz), summary.json. */
  workDir: string;
  /** Secrets, given to k6 in its environment (read with ${__env(NAME)}). */
  secretEnv?: Record<string, string>;
  /** -e NAME=value. */
  vars?: Record<string, string>;
  /** Keep the raw NDJSON (gzipped) after the run. */
  keepRaw?: boolean;
  /** Raw NDJSON written to disk at most (bytes); default 1 GiB. After that only the aggregates go on. */
  rawMaxBytes?: number;
  /** Run locks folder (crash recovery). */
  locksDir?: string;
  /** Folder removed when the run ends (the generated script and data copies). */
  tempDir?: string;
  /** Name of this run's results in the statistics (default "local"); runs sharing one statistics differ by it. */
  source?: string;
  /** Host heap growth that makes the session drop its View Results Tree (bytes); default 512 MiB. */
  heapLimitBytes?: number;
}

export const DEFAULT_RAW_MAX = 1024 * 1024 * 1024;

export function planK6Args(script: string, raw: string, summary: string, vars: Record<string, string> = {}, runId?: string): string[] {
  const a = ['run', '--no-usage-report', '--no-color', '--quiet', '--log-format', 'json', '--out', `json=${raw}`, '--summary-export', summary, '--summary-trend-stats', 'avg,min,med,max,p(90),p(95),p(99),count'];
  if (runId) a.push('-e', `DMETER_RUN_ID=${runId}`);
  for (const [k, v] of Object.entries(vars)) a.push('-e', `${k}=${v}`);
  a.push(script);
  return a;
}

/** Read a growing file from an offset, calling `fn` with each new chunk. */
export function tailFile(file: string, fn: (chunk: string) => void) {
  let offset = 0;
  const decoder = new TextDecoder();
  return () => {
    let fd: number | undefined;
    try {
      fd = fs.openSync(file, 'r');
      const size = fs.fstatSync(fd).size;
      const buf = Buffer.alloc(1 << 20);
      while (offset < size) {
        const n = fs.readSync(fd, buf, 0, Math.min(buf.length, size - offset), offset);
        if (n <= 0) break;
        offset += n;
        fn(decoder.decode(buf.subarray(0, n), { stream: true }));
      }
    } catch { /* not there yet */ } finally { if (fd !== undefined) fs.closeSync(fd); }
  };
}

export async function gzipFile(file: string): Promise<string> {
  const out = `${file}.gz`;
  await pipeline(fs.createReadStream(file), createGzip(), fs.createWriteStream(out));
  fs.rmSync(file, { force: true });
  return out;
}

/**
 * A raw NDJSON copy on disk with a size cap and backpressure: when the disk is slower than k6, `write`
 * returns false and the caller pauses the source, so nothing piles up in memory.
 */
export class RawSink {
  private out: fs.WriteStream;
  bytes = 0;
  capped = false;
  constructor(readonly file: string, private max = DEFAULT_RAW_MAX, private onCap?: () => void) { this.out = fs.createWriteStream(file); }
  write(b: Buffer): boolean {
    if (this.capped) return true;
    if (this.bytes + b.length > this.max) { this.capped = true; this.onCap?.(); return true; }
    this.bytes += b.length;
    return this.out.write(b);
  }
  onDrain(fn: () => void) { this.out.once('drain', fn); }
  close(): Promise<void> { return new Promise((r) => this.out.end(() => r())); }
}

/** Run k6 for a session; resolves when k6 has exited and the statistics are final. */
export function runPlanLocally(session: RunSession, req: PlanRunRequest): Promise<void> {
  fs.mkdirSync(req.workDir, { recursive: true });
  const raw = path.join(req.workDir, 'raw.ndjson'), summary = path.join(req.workDir, 'summary.json');
  for (const f of [raw, summary, `${raw}.gz`]) fs.rmSync(f, { force: true });
  const child = spawnTree(req.bin, planK6Args(req.script, '-', summary, req.vars, session.id), { cwd: path.dirname(req.script), env: k6Env(req.secretEnv), stdio: ['ignore', 'pipe', 'pipe'] });
  const stopper = new TreeStopper(child);
  if (req.locksDir) writeLock(req.locksDir, { runId: session.id, name: session.name, hostPid: process.pid, k6Pid: child.pid, workDir: req.workDir, startedAt: session.startedAt, mode: 'local' });
  session.state = 'running';
  const sink = new RawSink(raw, req.rawMaxBytes ?? DEFAULT_RAW_MAX, () => session.log(`The raw results reached their size cap (${Math.round((req.rawMaxBytes ?? DEFAULT_RAW_MAX) / 1048576)} MB): raw.ndjson stops here; the statistics go on.`));
  const watchdog = new MemoryWatchdog(req.heapLimitBytes ?? 512 * 1024 * 1024, (g) => session.dropSamples(`the editor's memory grew by ${Math.round(g / 1048576)} MB`)).start();
  const errTail: string[] = [];
  let errBuf = '';
  child.stderr?.on('data', (d: Buffer) => {
    errBuf += d.toString('utf8');
    if (errBuf.length > 4 * 1024 * 1024 && !errBuf.includes('\n')) errBuf = ''; // a runaway line
    const lines = errBuf.split('\n');
    errBuf = lines.pop() ?? '';
    for (const l of lines) {
      session.logLine(l);
      if (!l.includes('DMETER_RT ')) { errTail.push(l.slice(0, 1000)); if (errTail.length > 20) errTail.shift(); }
    }
  });
  const decoder = new TextDecoder();
  child.stdout?.on('data', (d: Buffer) => {
    session.stats.push(decoder.decode(d, { stream: true }), req.source ?? 'local');
    if (!sink.write(d)) { child.stdout?.pause(); sink.onDrain(() => child.stdout?.resume()); }
  });
  let stopped = false, aborted = false;
  session.stopFn = (hard) => { if (child.exitCode !== null) return; stopped = true; void stopper.stop(hard ? STOP_NOW : STOP_GRACEFUL); };
  let closed!: Promise<void>;
  session.abortFn = async () => { aborted = true; stopped = true; await stopper.stop(STOP_EXITING); await closed; };
  closed = new Promise((resolve) => {
    let spawnError = '';
    child.on('error', (e) => { spawnError = e.message; });
    child.on('close', async (code, signal) => {
      watchdog.stop();
      stopper.sweep();
      if (errBuf) session.logLine(errBuf);
      session.stats.end(req.source ?? 'local');
      await sink.close();
      try { session.thresholds = parseSummaryExport(fs.readFileSync(summary, 'utf8')).thresholds; } catch { /* stopped before the summary */ }
      if (fs.existsSync(raw)) {
        if (req.keepRaw === false || !sink.bytes) fs.rmSync(raw, { force: true });
        else if (!aborted) await gzipFile(raw).catch(() => undefined); // closing the editor: no time to compress
      }
      if (req.tempDir) fs.rmSync(req.tempDir, { recursive: true, force: true });
      if (req.locksDir) removeLock(req.locksDir, session.id);
      const state = spawnError ? 'error' : stopped ? 'stopped' : code === 0 ? 'passed' : code === 99 ? 'failed' : 'error';
      const tail = state === 'error' && errTail.length ? `\n${errTail.slice(-8).map((l) => { try { return String(JSON.parse(l).msg ?? l); } catch { return l; } }).join('\n')}` : '';
      session.finish(state, spawnError ? `Could not start k6: ${spawnError}` : aborted ? 'Stopped: the editor was closing.' : state === 'error' || state === 'failed' ? exitMessage(code, signal) + tail : undefined);
      resolve();
    });
  });
  return closed;
}

