/**
 * Running k6: `k6 run` with an argument list (no shell), metrics streamed to an NDJSON file that is read
 * while it grows, and the end-of-test summary exported as JSON. Secrets go in the child's environment,
 * never on the command line. Stop: SIGINT first (k6 stops gracefully and still writes its summary), then
 * a kill after a grace period. Usage reports to Grafana are turned off.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { TREND_STATS } from './generate';
import { Aggregator, type LiveSnapshot } from './results';

export interface RunRequest {
  bin: string;
  script: string;
  cwd?: string;
  /** -e NAME=value (non-secret variables). */
  vars?: Record<string, string>;
  /** Put in the child's environment (secrets): k6 sees them in __ENV. */
  secretEnv?: Record<string, string>;
  /** Where the NDJSON and summary go (a temporary folder by default). */
  workDir?: string;
  onSnapshot?: (s: LiveSnapshot) => void;
  onLog?: (text: string) => void;
  snapshotMs?: number;
  /** Seconds between SIGINT and the kill. */
  graceSeconds?: number;
}

export interface RunOutcome {
  exitCode: number | null;
  stopped: boolean;
  agg: Aggregator;
  summaryExport: unknown | null;
  log: string;
  startedAt: string;
  finishedAt: string;
  error?: string;
}

export function k6Args(script: string, ndjson: string, summary: string, vars: Record<string, string> = {}): string[] {
  const a = ['run', '--no-usage-report', '--no-color', '--quiet', '--out', `json=${ndjson}`, '--summary-export', summary, '--summary-trend-stats', TREND_STATS.join(',')];
  for (const [k, v] of Object.entries(vars)) a.push('-e', `${k}=${v}`);
  a.push(script);
  return a;
}

/** Variables of this process that k6 may need (paths, temp folders, locale, proxies, TLS trust); everything else stays out. */
const PASS_ENV = /^(PATH|PATHEXT|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|TMP|TEMP|TMPDIR|SYSTEMROOT|WINDIR|COMSPEC|LANG|LC_[A-Z]+|TZ|HTTPS?_PROXY|NO_PROXY|ALL_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|XDG_[A-Z_]+|K6_[A-Z0-9_]+)$/i;

/**
 * The environment k6 runs with. k6 puts its whole environment in __ENV, so this process's own variables are
 * left out (they would override the test's defaults and could leak into a script): only PASS_ENV, then the
 * secrets. Usage reports stay off.
 */
export function k6Env(secretEnv: Record<string, string> = {}, base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && PASS_ENV.test(k)) env[k] = v;
  return { ...env, K6_NO_USAGE_REPORT: 'true', ...secretEnv };
}

export interface RunHandle { done: Promise<RunOutcome>; stop(): void; child: ChildProcess }

export function startRun(req: RunRequest): RunHandle {
  const dir = req.workDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-perf-'));
  fs.mkdirSync(dir, { recursive: true });
  const ndjson = path.join(dir, 'metrics.ndjson');
  const summary = path.join(dir, 'summary.json');
  for (const f of [ndjson, summary]) fs.rmSync(f, { force: true });
  const agg = new Aggregator();
  const startedAt = new Date().toISOString();
  let log = '';
  const addLog = (s: string) => { log = (log + s).slice(-20_000); req.onLog?.(s); };
  const child = spawn(req.bin, k6Args(req.script, ndjson, summary, req.vars), {
    cwd: req.cwd ?? path.dirname(req.script), windowsHide: true, shell: false,
    env: k6Env(req.secretEnv),
  });
  child.stdout?.on('data', (d: Buffer) => addLog(d.toString('utf8')));
  child.stderr?.on('data', (d: Buffer) => addLog(d.toString('utf8')));

  // Read the NDJSON as it grows.
  let offset = 0;
  const readMore = () => {
    let fd: number | undefined;
    try {
      fd = fs.openSync(ndjson, 'r');
      const size = fs.fstatSync(fd).size;
      while (offset < size) {
        const len = Math.min(4 << 20, size - offset);
        const buf = Buffer.alloc(len);
        const n = fs.readSync(fd, buf, 0, len, offset);
        if (n <= 0) break;
        offset += n;
        agg.push(buf.subarray(0, n).toString('utf8'));
      }
    } catch { /* not there yet */ } finally { if (fd !== undefined) fs.closeSync(fd); }
  };
  const timer = setInterval(() => { readMore(); req.onSnapshot?.(agg.snapshot()); }, req.snapshotMs ?? 1000);

  let stopped = false, killTimer: NodeJS.Timeout | undefined;
  const stop = () => {
    if (stopped || child.exitCode !== null) return;
    stopped = true;
    if (process.platform === 'win32') child.kill();
    else {
      child.kill('SIGINT');
      killTimer = setTimeout(() => child.kill('SIGKILL'), (req.graceSeconds ?? 15) * 1000);
    }
  };

  const done = new Promise<RunOutcome>((resolve) => {
    let spawnError: string | undefined;
    child.on('error', (e) => { spawnError = e.message; });
    child.on('close', (code) => {
      clearInterval(timer);
      if (killTimer) clearTimeout(killTimer);
      readMore();
      agg.end();
      let summaryExport: unknown = null;
      try { summaryExport = JSON.parse(fs.readFileSync(summary, 'utf8')); } catch { /* killed before it was written */ }
      if (!req.workDir) fs.rmSync(dir, { recursive: true, force: true });
      else fs.rmSync(ndjson, { force: true });
      resolve({ exitCode: code, stopped, agg, summaryExport, log, startedAt, finishedAt: new Date().toISOString(), error: spawnError });
    });
  });
  return { done, stop, child };
}

/** A script that runs another script with a different load profile and thresholds (for scripts the builder did not write). */
export function wrapperScript(targetRel: string, options: Record<string, unknown>, source: string): string {
  const has = (n: string) => new RegExp(`export\\s+(async\\s+)?(function\\s+${n}\\b|(const|let|var)\\s+${n}\\b)`).test(source) || new RegExp(`export\\s*\\{[^}]*\\b${n}\\b`).test(source);
  const lines = [`import * as target from ${JSON.stringify(targetRel.startsWith('.') ? targetRel : `./${targetRel}`)};`, `const base = Object.assign({}, target.options);`, ...('scenarios' in options ? ['for (const k of [\'vus\', \'duration\', \'iterations\', \'stages\', \'scenarios\']) delete base[k];'] : []), `export const options = Object.assign(base, ${JSON.stringify(options)});`, 'export default target.default;'];
  for (const n of ['setup', 'teardown', 'handleSummary']) if (has(n)) lines.push(`export const ${n} = target.${n};`);
  return lines.join('\n') + '\n';
}
