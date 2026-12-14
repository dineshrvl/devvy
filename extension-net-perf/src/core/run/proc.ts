/**
 * k6 as a child process: started in its own process group (POSIX) so the whole tree can be signalled,
 * stopped gracefully first (SIGINT: k6 ends its iterations, runs teardown, writes its summary), then
 * SIGTERM, then SIGKILL; on Windows the tree is ended with taskkill /T /F. Run locks: a small JSON file per
 * run (host pid, k6 pid, run id) so that the next start, after a crash, finds what was left running.
 * k6's exit codes become plain messages.
 */
import { execFile, spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const isWin = process.platform === 'win32';

/** Spawn a process tree we can end as a whole. */
export function spawnTree(bin: string, args: string[], opts: SpawnOptions): ChildProcess {
  return spawn(bin, args, { ...opts, detached: !isWin, windowsHide: true, shell: false });
}

/** Signal a process and everything it started. Returns false when it was already gone. */
export function signalTree(pid: number | undefined, signal: NodeJS.Signals): boolean {
  if (!pid || pid < 2) return false;
  try {
    if (isWin) {
      if (signal === 'SIGINT') process.kill(pid, 'SIGINT'); // best effort; Windows has no console signal for a child
      else execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => undefined);
      return true;
    }
    process.kill(-pid, signal);
    return true;
  } catch {
    try { process.kill(pid, signal); return true; } catch { return false; }
  }
}

export function isAlive(pid: number | undefined): boolean {
  if (!pid || pid < 2) return false;
  try { process.kill(pid, 0); } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
  // A zombie (ended, not yet reaped by its parent) is not running.
  if (process.platform === 'linux') { try { return !/^\d+ \(.*\) Z/.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return false; } }
  return true;
}

/** The command line of a process ('' when it is gone or cannot be read). */
export function commandLine(pid: number): Promise<string> {
  if (!isAlive(pid)) return Promise.resolve('');
  if (process.platform === 'linux') {
    try { return Promise.resolve(fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').join(' ').trim()); } catch { return Promise.resolve(''); }
  }
  return new Promise((resolve) => {
    if (isWin) execFile('wmic', ['process', 'where', `ProcessId=${pid}`, 'get', 'CommandLine', '/value'], { windowsHide: true }, (e, out) => resolve(e ? '' : String(out).replace(/^\s*CommandLine=/m, '').trim()));
    else execFile('ps', ['-o', 'command=', '-p', String(pid)], (e, out) => resolve(e ? '' : String(out).trim()));
  });
}

export interface StopPlan {
  /** SIGINT, then this long before SIGTERM. */
  graceMs: number;
  /** SIGTERM, then this long before SIGKILL. */
  termMs: number;
}
export const STOP_GRACEFUL: StopPlan = { graceMs: 90_000, termMs: 5_000 };
export const STOP_NOW: StopPlan = { graceMs: 3_000, termMs: 2_000 };
export const STOP_EXITING: StopPlan = { graceMs: 1_200, termMs: 800 };

/**
 * Stop a child tree: SIGINT, then SIGTERM, then SIGKILL, each after the plan's delay unless it exited.
 * Calling again with a shorter plan shortens the wait. Resolves when the child has exited.
 */
export class TreeStopper {
  private timers: ReturnType<typeof setTimeout>[] = [];
  private exited: Promise<void>;
  private gone = false;
  stage: 'none' | 'SIGINT' | 'SIGTERM' | 'SIGKILL' = 'none';
  constructor(private child: ChildProcess) {
    this.exited = new Promise((r) => { if (child.exitCode !== null || child.signalCode !== null) { this.gone = true; r(); } else child.once('exit', () => { this.gone = true; this.clear(); r(); }); });
  }
  private clear() { for (const t of this.timers) clearTimeout(t); this.timers = []; }
  stop(plan: StopPlan): Promise<void> {
    if (this.gone) return this.exited;
    this.clear();
    const pid = this.child.pid;
    const send = (s: 'SIGINT' | 'SIGTERM' | 'SIGKILL') => { if (this.gone) return; this.stage = s; signalTree(pid, s); };
    if (this.stage === 'none') send('SIGINT');
    if (isWin) { this.timers.push(setTimeout(() => send('SIGKILL'), plan.graceMs)); return this.exited; }
    if (this.stage === 'SIGINT') this.timers.push(setTimeout(() => { send('SIGTERM'); this.timers.push(setTimeout(() => send('SIGKILL'), plan.termMs)); }, plan.graceMs));
    else this.timers.push(setTimeout(() => send('SIGKILL'), plan.termMs));
    return this.exited;
  }
  /** After the child exited: make sure nothing of its group is left (k6 starts no children, but be sure). */
  sweep() { if (!isWin && this.child.pid) { try { process.kill(-this.child.pid, 'SIGKILL'); } catch { /* none left */ } } }
}

/** k6's exit codes (go.k6.io/k6/errext/exitcodes) in plain words. */
export const K6_EXIT: Record<number, string> = {
  97: 'The cloud test run failed.',
  98: 'Could not get the cloud test progress.',
  99: 'Pass/fail criteria (thresholds) not met.',
  100: 'setup() took longer than its timeout.',
  101: 'teardown() took longer than its timeout.',
  102: 'A k6 timeout was reached.',
  103: 'The k6 engine failed.',
  104: 'The k6 options are not valid.',
  105: 'The run was aborted from outside (signal or REST API).',
  106: 'k6 could not start its REST API (is the port in use?).',
  107: 'The script threw an error (see the log).',
  108: 'The script aborted the test (test.abort() or a threshold with abortOnFail).',
  109: 'k6 crashed (Go panic).',
  110: 'The test was marked as failed by the script.',
};
export function exitMessage(code: number | null, signal?: NodeJS.Signals | null): string {
  if (code === null) return signal ? `k6 was ended by ${signal}.` : 'k6 ended without an exit code.';
  if (code === 0) return 'Finished.';
  return K6_EXIT[code] ?? `k6 exited with code ${code}.`;
}

/* ---------- run locks ---------- */

export interface RunLock {
  runId: string;
  name: string;
  /** The process that controls the run (extension host or CLI). */
  hostPid: number;
  /** The local k6 process, when the run is local. */
  k6Pid?: number;
  workDir: string;
  startedAt: string;
  mode: 'local' | 'distributed';
  /** Nodes of a distributed run (ids), to stop it there on the next connect. */
  nodeIds?: string[];
}

export function writeLock(dir: string, lock: RunLock) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${lock.runId}.json`), JSON.stringify(lock), { mode: 0o600 });
}
export function updateLock(dir: string, runId: string, patch: Partial<RunLock>) {
  const f = path.join(dir, `${runId}.json`);
  try { fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), ...patch }), { mode: 0o600 }); } catch { /* removed */ }
}
export function removeLock(dir: string, runId: string) { fs.rmSync(path.join(dir, `${runId}.json`), { force: true }); }

export interface Orphan { lock: RunLock; /** The local k6 is still running (and is ours: its command line names the run id). */ k6Running: boolean }

/**
 * Runs whose controlling process is gone: a lock left behind by a crash or a kill. Locks of processes that
 * are alive (another window's runs) are left alone.
 */
export async function findOrphans(dir: string, self = process.pid): Promise<Orphan[]> {
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return []; }
  const out: Orphan[] = [];
  for (const f of files) {
    let lock: RunLock;
    try { lock = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { fs.rmSync(path.join(dir, f), { force: true }); continue; }
    if (lock.hostPid !== self && isAlive(lock.hostPid)) continue;
    if (lock.hostPid === self) continue;
    out.push({ lock, k6Running: lock.k6Pid ? isOurK6(await commandLine(lock.k6Pid), lock.runId) : false });
  }
  return out;
}

export const isOurK6 = (cmd: string, runId: string) => /\bk6(\.exe)?\b/.test(cmd) && cmd.includes(`DMETER_RUN_ID=${runId}`);

/** Stop an orphaned local k6 (after checking again that the pid is still that run's k6). */
export async function stopOrphan(o: Orphan, waitMs = 5000): Promise<boolean> {
  const pid = o.lock.k6Pid;
  if (!pid || !isOurK6(await commandLine(pid), o.lock.runId)) return false;
  signalTree(pid, 'SIGINT');
  const until = Date.now() + waitMs;
  while (isAlive(pid) && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  if (isAlive(pid)) signalTree(pid, 'SIGKILL');
  for (let i = 0; i < 20 && isAlive(pid); i++) await new Promise((r) => setTimeout(r, 50));
  return !isAlive(pid);
}
