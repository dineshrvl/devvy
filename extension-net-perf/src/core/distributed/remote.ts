/**
 * Commands run on nodes. Every command is a fixed template; each value put in it is validated against a
 * strict pattern first and then single-quoted, so nothing from a plan, a node setting or a file name can
 * reach the remote shell as syntax. Secrets never appear in a command line: the launcher reads them from
 * its standard input and exports them for k6 only.
 */
import { K6_ASSETS, K6_RELEASE_BASE, K6_VERSION } from '../k6/k6bin';
import { REMOTE_PATH_RE } from './nodes';
import { SEGMENT_RE, SEQUENCE_RE } from './segments';

/** POSIX single quoting: 'it'\''s'. */
export function q(s: string): string {
  if (/[\0\r\n]/.test(s)) throw new Error('A value sent to a node contains a control character.');
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

const RUN_ID_RE = /^[a-z0-9][a-z0-9-]{3,63}$/;
const FILE_RE = /^[A-Za-z0-9._-][A-Za-z0-9._/-]{0,199}$/;
const ENV_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

export function checkRunId(id: string) { if (!RUN_ID_RE.test(id)) throw new Error(`Not a valid run id: ${id}`); return id; }
/** A file name inside the run folder: relative, no "..", no shell characters. */
export function checkRelFile(f: string) {
  if (!FILE_RE.test(f) || f.split('/').some((p) => p === '..' || p === '' || p === '.')) throw new Error(`Not a valid file name for a node: ${f}`);
  return f;
}
export function checkEnvName(n: string) { if (!ENV_RE.test(n)) throw new Error(`Not a valid variable name: ${n}`); return n; }
export function checkRemotePath(p: string) { if (!REMOTE_PATH_RE.test(p) || p.split('/').includes('..')) throw new Error(`Not a valid remote path: ${p}`); return p; }

/** The run folder on a node, relative to the login's home directory. */
export const runDir = (runId: string) => `.dmeter/runs/${checkRunId(runId)}`;

export interface LaunchOptions {
  runId: string;
  script: string;
  segment: string;
  sequence: string;
  nodeIndex: number;
  nodeCount: number;
  /** The k6 REST API port (127.0.0.1 on the node), for the synchronized start. */
  apiPort: number;
  k6Path?: string;
  /** -e NAME=value (non-secret). */
  vars?: Record<string, string>;
  /** Extra --out values (validated by OUTPUT_RE). */
  outputs?: string[];
}

/** Extra k6 outputs allowed on nodes: a known output name and an optional URL-ish argument, no shell characters. */
export const OUTPUT_RE = /^(influxdb|experimental-prometheus-rw|xk6-influxdb|csv|json|opentelemetry|statsd|cloud)(=[A-Za-z0-9:/._?&=%@+,~-]{1,300})?$/;
export function checkOutput(o: string) { if (!OUTPUT_RE.test(o) || o === 'json=/dev/stdout') throw new Error(`Not an allowed k6 output: ${o}`); return o; }

/**
 * The launcher, uploaded as launch.sh: reads "NAME base64" secret lines from stdin until an empty line,
 * starts k6 paused (metrics as NDJSON on stdout, JSON log on stderr), prints its pid, and stops k6
 * (SIGINT) when stdin closes, so a dropped connection or a stop from the controller ends the run.
 */
export function launcherScript(): string {
  return `#!/bin/sh
# Dmeter node launcher (generated). Arguments: k6 and its arguments.
set -u
cd "$(dirname "$0")" || exit 90
exec 3<&0
while IFS= read -r line <&3; do
  [ -z "$line" ] && break
  name=\${line%% *}
  value=\${line#* }
  case "$name" in
    *[!A-Za-z0-9_]*|[0-9]*|'') echo "dmeter: bad secret name" >&2; exit 91 ;;
  esac
  decoded=$(printf '%s' "$value" | base64 -d 2>/dev/null || printf '%s' "$value" | base64 -D 2>/dev/null) || exit 92
  export "$name=$decoded"
done
K6_NO_USAGE_REPORT=true
export K6_NO_USAGE_REPORT
"$@" </dev/null &
pid=$!
echo "$pid" > k6.pid
echo "DMETER_PID $pid" >&2
( cat <&3 >/dev/null; kill -INT "$pid" 2>/dev/null ) &
watcher=$!
wait "$pid"
code=$?
kill "$watcher" 2>/dev/null
exit $code
`;
}

/** k6's arguments on a node (after the k6 path). */
export function nodeK6Args(o: LaunchOptions): string[] {
  checkRunId(o.runId);
  checkRelFile(o.script);
  if (!SEGMENT_RE.test(o.segment)) throw new Error(`Not a valid execution segment: ${o.segment}`);
  if (!SEQUENCE_RE.test(o.sequence)) throw new Error(`Not a valid execution segment sequence: ${o.sequence}`);
  if (!Number.isInteger(o.apiPort) || o.apiPort < 1024 || o.apiPort > 65535) throw new Error('Not a valid API port.');
  const a = ['run', '--paused', '--address', `127.0.0.1:${o.apiPort}`, '--no-usage-report', '--no-color', '--quiet', '--log-format', 'json',
    '--out', 'json=/dev/stdout', '--summary-mode', 'disabled', '--no-thresholds', '--execution-segment', o.segment, '--execution-segment-sequence', o.sequence,
    '-e', `DMETER_RUN_ID=${o.runId}`, '-e', `DMETER_NODE_INDEX=${Number(o.nodeIndex) | 0}`, '-e', `DMETER_NODE_COUNT=${Number(o.nodeCount) | 0}`];
  for (const x of o.outputs ?? []) a.push('--out', checkOutput(x));
  for (const [k, v] of Object.entries(o.vars ?? {})) a.push('-e', `${checkEnvName(k)}=${v}`);
  a.push(o.script);
  return a;
}

/** The command that starts the launcher; k6 is the node's setting, ~/.dmeter/bin/k6, or k6 on the PATH. */
export function startCommand(o: LaunchOptions): string {
  const dir = runDir(o.runId);
  const k6 = o.k6Path ? checkRemotePath(o.k6Path).replace(/^~\//, '"$HOME"/') : null;
  const args = nodeK6Args(o).map(q).join(' ');
  const pick = k6 ? `K6=${k6.startsWith('"$HOME"') ? k6 : q(k6)}` : 'if [ -x "$HOME/.dmeter/bin/k6" ]; then K6="$HOME/.dmeter/bin/k6"; else K6=$(command -v k6) || { echo "dmeter: k6 not found on this node" >&2; exit 93; }; fi';
  return `cd "$HOME" && ${pick} && exec sh ${q(`${dir}/launch.sh`)} "$K6" ${args}`;
}

export const mkdirCommand = (runId: string) => `mkdir -p "$HOME"/${q(runDir(runId))} && chmod 700 "$HOME/.dmeter" "$HOME/.dmeter/runs" "$HOME"/${q(runDir(runId))}`;
export const cleanupCommand = (runId: string) => `rm -rf "$HOME"/${q(runDir(runId))}`;
/**
 * Stop a run on a node by its id: the k6 whose pid is in the run's k6.pid, only if its command line
 * still names that run (a pid can be reused), SIGINT, up to `graceSec` to finish, then SIGKILL; then the
 * run folder goes. Used for Stop, for closing the editor, and for runs a crashed controller left behind.
 */
export function stopRunCommand(runId: string, graceSec = 2): string {
  const d = runDir(runId);
  const n = Math.max(1, Math.min(600, Math.round(graceSec * 5)));
  return [
    `d="$HOME"/${q(d)}`,
    `if [ -f "$d/k6.pid" ]; then p=$(cat "$d/k6.pid"); case "$p" in ''|*[!0-9]*) p= ;; esac`,
    `if [ -n "$p" ] && ps -p "$p" -o args= 2>/dev/null | grep -q ${q(`DMETER_RUN_ID=${runId}`)}; then kill -INT "$p" 2>/dev/null; i=0; while kill -0 "$p" 2>/dev/null && [ "$i" -lt ${n} ]; do sleep 0.2; i=$((i+1)); done; kill -KILL "$p" 2>/dev/null; echo stopped; fi; fi`,
    'rm -rf "$d"',
  ].join('\n');
}

export const killCommand = (pid: number, signal: 'INT' | 'KILL') => { if (!Number.isInteger(pid) || pid < 2) throw new Error('Not a valid pid.'); return `kill -${signal} ${pid}`; };

/** System facts for "Test connection": OS/arch, CPUs, memory, k6. One line each, parsed by parseProbe. */
export const PROBE_COMMAND = [
  'echo "os=$(uname -s)"', 'echo "arch=$(uname -m)"',
  'echo "cpus=$(getconf _NPROCESSORS_ONLN 2>/dev/null || nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null)"',
  'echo "memkb=$( (grep MemTotal /proc/meminfo 2>/dev/null | tr -s \' \' | cut -d\' \' -f2) || echo $(( $(sysctl -n hw.memsize 2>/dev/null || echo 0) / 1024 )) )"',
  'if [ -x "$HOME/.dmeter/bin/k6" ]; then K6="$HOME/.dmeter/bin/k6"; else K6=$(command -v k6 || true); fi',
  'echo "k6path=$K6"', 'if [ -n "$K6" ]; then echo "k6=$("$K6" version 2>/dev/null | head -n 1)"; fi',
  'echo "now=$(date +%s)"',
].join('; ');

export interface ProbeResult { os: string; arch: string; cpus: number; memMB: number; k6Path: string; k6Version: string; k6: string }

export function parseProbe(out: string): ProbeResult {
  const kv: Record<string, string> = {};
  for (const l of out.split('\n')) { const i = l.indexOf('='); if (i > 0) kv[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  const ver = /v?(\d+\.\d+\.\d+)/.exec(kv.k6 ?? '')?.[1] ?? '';
  return { os: kv.os ?? '', arch: kv.arch ?? '', cpus: Number(kv.cpus) || 0, memMB: Math.round((Number(kv.memkb) || 0) / 1024), k6Path: kv.k6path ?? '', k6Version: ver, k6: kv.k6 ?? '' };
}

/** The k6 release asset for a node's uname -s / -m. */
export function assetForNode(os: string, arch: string): { file: string; sha256: string; url: string } | null {
  const p = /linux/i.test(os) ? 'linux' : /darwin/i.test(os) ? 'darwin' : '';
  const a = /^(x86_64|amd64)$/i.test(arch) ? 'x64' : /^(aarch64|arm64)$/i.test(arch) ? 'arm64' : '';
  const asset = K6_ASSETS[`${p}-${a}`];
  return asset ? { ...asset, url: K6_RELEASE_BASE + asset.file } : null;
}

/**
 * Install k6 on a node into ~/.dmeter/bin: the archive is either downloaded by the node itself (curl or
 * wget) or uploaded beforehand to ~/.dmeter/tmp; either way its sha256 is checked ON THE NODE against the
 * value pinned here before anything is unpacked, and k6 is only moved in place after it runs.
 */
export function installCommand(asset: { file: string; sha256: string; url: string }, source: 'download' | 'uploaded'): string {
  if (!/^[0-9a-f]{64}$/.test(asset.sha256)) throw new Error('No valid checksum.');
  if (!/^k6-v[\d.]+-[a-z0-9-]+\.(tar\.gz|zip)$/.test(asset.file)) throw new Error('Not a k6 archive name.');
  if (source === 'download' && !/^https:\/\/github\.com\/grafana\/k6\/releases\/download\/v[\d.]+\/k6-v[\d.]+-[a-z0-9-]+\.(tar\.gz|zip)$/.test(asset.url)) throw new Error('Not a k6 release URL.');
  const f = q(asset.file), dirName = q(asset.file.replace(/\.(tar\.gz|zip)$/, ''));
  return [
    'set -e', 'umask 077', 'mkdir -p "$HOME/.dmeter/bin" "$HOME/.dmeter/tmp"', 'cd "$HOME/.dmeter/tmp"',
    source === 'download'
      ? `if command -v curl >/dev/null 2>&1; then curl -fsSL -o ${f} ${q(asset.url)}; elif command -v wget >/dev/null 2>&1; then wget -q -O ${f} ${q(asset.url)}; else echo "dmeter: neither curl nor wget on this node; use upload" >&2; exit 94; fi`
      : `test -f ${f} || { echo "dmeter: the uploaded archive is missing" >&2; exit 95; }`,
    `got=$( (sha256sum ${f} 2>/dev/null || shasum -a 256 ${f}) | cut -d' ' -f1)`,
    `if [ "$got" != ${q(asset.sha256)} ]; then rm -f ${f}; echo "dmeter: checksum mismatch: got $got" >&2; exit 96; fi`,
    `rm -rf ${dirName}`,
    asset.file.endsWith('.zip') ? `unzip -q -o ${f}` : `tar -xzf ${f}`,
    `"./"${dirName}/k6 version >/dev/null`,
    `mv -f "./"${dirName}/k6 "$HOME/.dmeter/bin/k6.new" && chmod 755 "$HOME/.dmeter/bin/k6.new" && mv -f "$HOME/.dmeter/bin/k6.new" "$HOME/.dmeter/bin/k6"`,
    `rm -rf ${dirName} ${f}`,
    '"$HOME/.dmeter/bin/k6" version | head -n 1',
  ].join('\n');
}

export const PINNED_K6 = K6_VERSION;
