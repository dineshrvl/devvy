/**
 * Pure logic for the DevOps screens (Docker, S3, Cron, Shell) and Connections.
 * No React and no network here, so all of it is unit tested.
 */
import { Cron } from 'croner';
import cronstrue from 'cronstrue';
import { isReference, isSecretField, scrubSecrets } from '@/lib/connections';
import { authHeaders } from '@/observe/transport';

/* ------------------------------------------------------------------------------------------ */
/* Text and time                                                                               */
/* ------------------------------------------------------------------------------------------ */

// CSI sequences, OSC sequences (terminated by BEL or ST) and two-character escapes.
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;
export const stripAnsi = (s: string) => (s ?? '').replace(ANSI, '');

export interface AnsiSpan { text: string; fg?: string; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean }
const FG: Record<number, string> = {
  30: 'black', 31: 'red', 32: 'green', 33: 'yellow', 34: 'blue', 35: 'magenta', 36: 'cyan', 37: 'white',
  90: 'gray', 91: 'red', 92: 'green', 93: 'yellow', 94: 'blue', 95: 'magenta', 96: 'cyan', 97: 'white',
};
/** Split one line into styled runs. Colour (SGR) codes are applied, every other escape is dropped. */
export function ansiSpans(line: string): AnsiSpan[] {
  const out: AnsiSpan[] = [];
  let style: Omit<AnsiSpan, 'text'> = {};
  let last = 0;
  const push = (text: string) => { if (text) out.push({ text, ...style }); };
  for (const m of line.matchAll(ANSI)) {
    push(line.slice(last, m.index));
    last = m.index! + m[0].length;
    const sgr = /^\x1b\[([0-9;]*)m$/.exec(m[0]);
    if (!sgr) continue;
    const codes = sgr[1] === '' ? [0] : sgr[1].split(';').map(Number);
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === 0) style = {};
      else if (c === 1) style = { ...style, bold: true };
      else if (c === 2) style = { ...style, dim: true };
      else if (c === 3) style = { ...style, italic: true };
      else if (c === 4) style = { ...style, underline: true };
      else if (c === 22) style = { ...style, bold: false, dim: false };
      else if (c === 23) style = { ...style, italic: false };
      else if (c === 24) style = { ...style, underline: false };
      else if (c === 39) style = { ...style, fg: undefined };
      else if (FG[c]) style = { ...style, fg: FG[c] };
      else if (c === 38 || c === 48) i += codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 0; // 256 and true colour: skipped
    }
  }
  push(line.slice(last));
  return out;
}
export const hasAnsi = (s: string) => { ANSI.lastIndex = 0; return ANSI.test(s ?? ''); };

export interface LineFilter { query?: string; regex?: boolean; caseSensitive?: boolean; invert?: boolean }
/** Lines of a log that match the filter, with their 1-based line numbers. A bad regex matches nothing and reports why. */
export function filterLines(text: string, f: LineFilter = {}): { lines: { n: number; text: string }[]; total: number; error?: string } {
  const all = (text ?? '').replace(/\r\n?/g, '\n').split('\n');
  if (all.length && all[all.length - 1] === '') all.pop();
  const numbered = all.map((t, i) => ({ n: i + 1, text: t }));
  const q = f.query ?? '';
  if (!q) return { lines: numbered, total: all.length };
  let test: (s: string) => boolean;
  if (f.regex) {
    try { const re = new RegExp(q, f.caseSensitive ? '' : 'i'); test = (s) => re.test(s); }
    catch (e: any) { return { lines: [], total: all.length, error: `Invalid pattern: ${e.message}` }; }
  } else {
    const needle = f.caseSensitive ? q : q.toLowerCase();
    test = (s) => (f.caseSensitive ? s : s.toLowerCase()).includes(needle);
  }
  return { lines: numbered.filter((l) => test(stripAnsi(l.text)) !== !!f.invert), total: all.length };
}

export function formatDuration(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '-';
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 2 : 1)} s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m} min ${Math.round(seconds - m * 60)} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** "in 4 min", "3 h ago". */
export function relativeTime(when: Date | string | number | null | undefined, now: Date = new Date()): string {
  if (when == null || when === '') return '-';
  const t = new Date(when).getTime();
  if (isNaN(t)) return '-';
  const diff = t - now.getTime();
  const abs = Math.abs(diff);
  const units: [number, string][] = [[86400_000 * 365, 'y'], [86400_000 * 30, 'mo'], [86400_000, 'd'], [3600_000, 'h'], [60_000, 'min'], [1000, 's']];
  for (const [ms, label] of units) {
    if (abs >= ms) { const n = Math.floor(abs / ms); return diff >= 0 ? `in ${n} ${label}` : `${n} ${label} ago`; }
  }
  return 'now';
}

/** d h m s countdown, largest two units. */
export function countdown(ms: number): string {
  if (!isFinite(ms)) return '-';
  if (ms <= 0) return 'now';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${sec}s`;
  return `${sec}s`;
}

export function formatDateTime(when: Date | string | number | null | undefined, timeZone?: string): string {
  if (when == null || when === '') return '-';
  const d = new Date(when);
  if (isNaN(d.getTime())) return '-';
  try {
    return new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone, weekday: 'short' }).format(d);
  } catch { return d.toISOString(); }
}

/* ------------------------------------------------------------------------------------------ */
/* Cron                                                                                        */
/* ------------------------------------------------------------------------------------------ */

export const CRON_PRESETS: { label: string; expression: string }[] = [
  { label: 'Every minute', expression: '* * * * *' },
  { label: 'Every 5 minutes', expression: '*/5 * * * *' },
  { label: 'Every 15 minutes', expression: '*/15 * * * *' },
  { label: 'Every hour', expression: '0 * * * *' },
  { label: 'Every 6 hours', expression: '0 */6 * * *' },
  { label: 'Daily at midnight', expression: '0 0 * * *' },
  { label: 'Daily at 09:00', expression: '0 9 * * *' },
  { label: 'Weekdays at 09:00', expression: '0 9 * * 1-5' },
  { label: 'Sundays at 03:00', expression: '0 3 * * 0' },
  { label: 'First day of the month', expression: '0 0 1 * *' },
  { label: 'Every quarter', expression: '0 0 1 */3 *' },
  { label: 'Yearly on 1 January', expression: '0 0 1 1 *' },
];

const NICKNAMES: Record<string, string> = {
  '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *',
};
export const CRON_FIELDS_5 = ['minute', 'hour', 'day of month', 'month', 'day of week'];
export const CRON_FIELDS_6 = ['second', ...CRON_FIELDS_5];
const FIELD_RANGES: Record<string, string> = {
  second: '0-59', minute: '0-59', hour: '0-23', 'day of month': '1-31', month: '1-12 or JAN-DEC', 'day of week': '0-7 or SUN-SAT (0 and 7 are Sunday)',
};
export const cronFieldRange = (name: string) => FIELD_RANGES[name] ?? '';

export interface CronInfo {
  valid: boolean;
  error?: string;
  /** The expression with @nicknames expanded. */
  normalized: string;
  /** 5 for crontab syntax, 6 when the first field is seconds. */
  fields: number;
  parts: { name: string; value: string }[];
  description: string;
  /** True when a plain crontab can run it (5 fields, no seconds, no Quartz-only characters). */
  crontabCompatible: boolean;
}

/** Validate and describe a cron expression: 5 fields (crontab) or 6 fields (seconds first), and @daily-style nicknames. */
export function cronInfo(expression: string): CronInfo {
  const raw = (expression ?? '').trim().replace(/\s+/g, ' ');
  const bad = (error: string): CronInfo => ({ valid: false, error, normalized: raw, fields: 0, parts: [], description: '', crontabCompatible: false });
  if (!raw) return bad('Enter a cron expression, for example */5 * * * *');
  if (raw === '@reboot') return bad('@reboot runs once at start-up and has no schedule to compute.');
  const normalized = raw.startsWith('@') ? NICKNAMES[raw.toLowerCase()] : raw;
  if (!normalized) return bad(`Unknown nickname ${raw}. Known: ${Object.keys(NICKNAMES).join(', ')}`);
  const tokens = normalized.split(' ');
  if (tokens.length !== 5 && tokens.length !== 6) return bad(`Expected 5 fields (minute hour day month weekday) or 6 with seconds first; found ${tokens.length}.`);
  try { new Cron(normalized, { paused: true }).stop(); }
  catch (e: any) { return bad(String(e?.message ?? e).replace(/^CronPattern:\s*/, '')); }
  const names = tokens.length === 6 ? CRON_FIELDS_6 : CRON_FIELDS_5;
  let description = '';
  try { description = cronstrue.toString(normalized, { use24HourTimeFormat: true, verbose: false }); }
  catch { description = ''; }
  return {
    valid: true, normalized, fields: tokens.length,
    parts: tokens.map((value, i) => ({ name: names[i], value })),
    description,
    crontabCompatible: tokens.length === 5 && !/[LW#?]/i.test(tokens[2] + tokens[4]),
  };
}

/** The next run times of an expression in a time zone (IANA name; empty for the device's zone). */
export function cronNextRuns(expression: string, count = 5, timeZone?: string, from: Date = new Date()): Date[] {
  const info = cronInfo(expression);
  if (!info.valid) return [];
  try {
    const job = new Cron(info.normalized, { paused: true, timezone: timeZone || undefined });
    const runs = job.nextRuns(count, from);
    job.stop();
    return runs;
  } catch { return []; }
}

export interface CronJobLike { name: string; expression: string; command: string; enabled?: boolean; description?: string | null }
/** crontab text for a list of jobs. Disabled jobs and expressions crontab cannot run are written as comments. */
export function toCrontab(jobs: CronJobLike[]): string {
  const lines: string[] = [];
  for (const j of jobs) {
    const info = cronInfo(j.expression);
    const oneLine = (j.command ?? '').replace(/\r?\n/g, ' ; ').trim();
    lines.push(`# ${j.name}${j.description ? ` - ${String(j.description).replace(/\r?\n/g, ' ')}` : ''}`);
    if (!info.valid) lines.push(`# invalid expression, skipped: ${j.expression} ${oneLine}`);
    else if (!info.crontabCompatible) lines.push(`# not supported by crontab (${info.fields === 6 ? 'seconds field' : 'L, W, # or ?'}): ${info.normalized} ${oneLine}`);
    else lines.push(`${j.enabled === false ? '# disabled: ' : ''}${info.normalized} ${oneLine.replace(/%/g, '\\%')}`);
    lines.push('');
  }
  return lines.join('\n').trimEnd() + (lines.length ? '\n' : '');
}

export function timeZones(): string[] {
  try {
    const list = (Intl as any).supportedValuesOf?.('timeZone') as string[] | undefined;
    if (list?.length) return ['UTC', ...list.filter((z) => z !== 'UTC')];
  } catch { /* older engines */ }
  return ['UTC', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];
}
export function localTimeZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}

/* ------------------------------------------------------------------------------------------ */
/* Shell                                                                                       */
/* ------------------------------------------------------------------------------------------ */

export interface EnvRow { key: string; value: string; enabled?: boolean }

/**
 * Split an env table into what may be stored and what must stay in memory. A value typed into
 * a secret-looking name (TOKEN, PASSWORD, API_KEY ...) is blanked in the stored copy; a
 * {{variable}} reference is kept as written.
 */
export function splitEnvSecrets(rows: EnvRow[]): { stored: EnvRow[]; secret: Record<string, string> } {
  const secret: Record<string, string> = {};
  const stored = (rows ?? []).map((r) => {
    if (r.key && r.value && isSecretField(r.key) && !isReference(r.value)) { secret[r.key] = r.value; return { ...r, value: '' }; }
    return r;
  });
  return { stored, secret };
}
export function mergeEnvSecrets(stored: EnvRow[], secret: Record<string, string> | undefined): EnvRow[] {
  return (stored ?? []).map((r) => (r.key && !r.value && secret && secret[r.key] != null ? { ...r, value: secret[r.key] } : r));
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** The env object to send: enabled rows with a valid name. Reports names a shell would reject. */
export function envObject(rows: EnvRow[]): { env: Record<string, string>; invalid: string[] } {
  const env: Record<string, string> = {};
  const invalid: string[] = [];
  for (const r of rows ?? []) {
    const key = (r.key ?? '').trim();
    if (!key || r.enabled === false) continue;
    if (!ENV_NAME.test(key)) { invalid.push(key); continue; }
    env[key] = r.value ?? '';
  }
  return { env, invalid };
}

/** Parse KEY=value lines (a .env file): comments, `export`, and single or double quotes. */
export function parseDotEnv(text: string): EnvRow[] {
  const rows: EnvRow[] = [];
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if (/^"(.*)"$/.test(v)) v = v.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"');
    else if (/^'(.*)'$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    rows.push({ key: m[1], value: v, enabled: true });
  }
  return rows;
}

export const INTERPRETERS = [
  { value: 'bash', label: 'bash', language: 'shell', ext: 'sh', sample: '#!/bin/bash\nset -euo pipefail\n\necho "Hello from $(hostname)"\n' },
  { value: 'sh', label: 'sh (POSIX)', language: 'shell', ext: 'sh', sample: 'echo "Hello from sh"\n' },
  { value: 'zsh', label: 'zsh', language: 'shell', ext: 'zsh', sample: 'echo "Hello from zsh $ZSH_VERSION"\n' },
  { value: 'python3', label: 'python3', language: 'python', ext: 'py', sample: 'import platform\nprint("Hello from Python", platform.python_version())\n' },
  { value: 'node', label: 'node', language: 'javascript', ext: 'js', sample: 'console.log("Hello from Node", process.version);\n' },
] as const;
export type Interpreter = (typeof INTERPRETERS)[number]['value'];

function delimiter(base: string, ...texts: string[]): string {
  let d = base, i = 0;
  while (texts.some((t) => t.split(/\r?\n/).includes(d))) d = `${base}_${++i}`;
  return d;
}

/**
 * The backend always runs what it receives with /bin/bash and has no stdin field. Other
 * interpreters and stdin are provided by wrapping: the script goes to a temporary file through
 * a quoted here-document (so nothing in it is expanded), runs with the chosen interpreter, and
 * the wrapper exits with its status. Plain bash without stdin is sent unchanged.
 */
export function buildScript(script: string, interpreter: Interpreter = 'bash', stdin = ''): string {
  const body = (script ?? '').replace(/\r\n/g, '\n');
  if (interpreter === 'bash' && !stdin) return body;
  const sd = delimiter('DEVVY_SCRIPT_EOF', body);
  const lines = [
    '#!/bin/bash',
    `command -v ${interpreter} >/dev/null 2>&1 || { echo "${interpreter} was not found on this machine's PATH" >&2; exit 127; }`,
    '__devvy_f="$(mktemp)" || exit 1',
    `cat > "$__devvy_f" <<'${sd}'`,
    body.endsWith('\n') ? body.slice(0, -1) : body,
    sd,
  ];
  if (stdin) {
    const id = delimiter('DEVVY_STDIN_EOF', stdin);
    lines.push(`${interpreter} "$__devvy_f" <<'${id}'`, stdin.endsWith('\n') ? stdin.slice(0, -1) : stdin, id);
  } else {
    lines.push(`${interpreter} "$__devvy_f" </dev/null`);
  }
  lines.push('__devvy_rc=$?', 'rm -f "$__devvy_f"', 'exit $__devvy_rc', '');
  return lines.join('\n');
}

export const STDERR_MARKER = '\n--- STDERR ---\n';
/** The backend returns stdout and stderr in one string, joined by a marker line. Split them again. */
export function splitOutput(output: string): { stdout: string; stderr: string } {
  const text = output ?? '';
  const at = text.indexOf(STDERR_MARKER);
  if (at === -1) return { stdout: text, stderr: '' };
  return { stdout: text.slice(0, at), stderr: text.slice(at + STDERR_MARKER.length) };
}

const RISKY: [RegExp, string][] = [
  [/\brm\s+(-[a-zA-Z]*\s+)*-[a-zA-Z]*[rR][a-zA-Z]*\s+(-[a-zA-Z]+\s+)*(\/|~|\$HOME|\/\*|\*)(\s|$)/m, 'removes a whole directory tree (rm -r on /, ~ or *)'],
  [/\bmkfs(\.\w+)?\b/, 'formats a file system (mkfs)'],
  [/\bdd\b[^\n]*\bof=\/dev\//, 'writes directly to a device (dd of=/dev/...)'],
  [/>\s*\/dev\/(sd|disk|nvme|hd)/, 'overwrites a disk device'],
  [/:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/, 'is a fork bomb'],
  [/\b(shutdown|reboot|halt|poweroff)\b/, 'shuts down or restarts the machine'],
  [/\bchmod\s+(-[a-zA-Z]+\s+)*-?R?\s*777\s+\/(\s|$)/m, 'opens permissions on the whole file system'],
  [/\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b/, 'downloads a script and runs it'],
  [/\bgit\s+push\b[^\n]*(--force|-f)\b/, 'force-pushes to a Git remote'],
  [/\bdrop\s+(database|table)\b/i, 'drops a database or table'],
  [/\bsudo\b/, 'uses sudo'],
];
/** Reasons a script deserves a second look before it runs. Comment lines are ignored. */
export function riskyReasons(script: string): string[] {
  const code = (script ?? '').split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join('\n');
  return RISKY.filter(([re]) => re.test(code)).map(([, why]) => why);
}

/* ------------------------------------------------------------------------------------------ */
/* Docker                                                                                      */
/* ------------------------------------------------------------------------------------------ */

export type DockerProblem = 'backend' | 'daemon' | 'sdk' | 'permission' | 'other';
/** Tell apart the reasons the Docker routes fail, from the backend's error text. */
export function classifyDockerError(message: string, unreachable = false): DockerProblem {
  if (unreachable) return 'backend';
  const m = (message ?? '').toLowerCase();
  if (m.includes("no module named 'docker'") || m.includes('no module named docker')) return 'sdk';
  if (m.includes('permission denied')) return 'permission';
  if (m.includes('error while fetching server api version') || m.includes('connection aborted') || m.includes('connection refused')
    || m.includes('filenotfounderror') || m.includes('no such file or directory') || m.includes('cannot connect to the docker daemon')
    || m.includes('docker.sock') || m.includes('npipe')) return 'daemon';
  return 'other';
}

export interface DockerContainer { id: string; name: string; image: string; state: string; created?: string }
export const CONTAINER_STATES = ['running', 'exited', 'paused', 'created', 'restarting', 'dead'] as const;
export function filterContainers<T extends DockerContainer>(list: T[], state: string, query: string): T[] {
  const q = (query ?? '').trim().toLowerCase();
  return (list ?? []).filter((c) => (state === 'all' || !state || (state === 'stopped' ? c.state !== 'running' : c.state === state))
    && (!q || [c.name, c.image, c.id, c.state].some((v) => String(v ?? '').toLowerCase().includes(q))));
}
export function containerCounts(list: DockerContainer[]): Record<string, number> {
  const out: Record<string, number> = { all: list?.length ?? 0, running: 0, stopped: 0 };
  for (const c of list ?? []) { if (c.state === 'running') out.running++; else out.stopped++; }
  return out;
}
export const stateTone = (state: string): 'ok' | 'warn' | 'danger' | 'muted' =>
  state === 'running' ? 'ok' : state === 'paused' || state === 'restarting' || state === 'created' ? 'warn' : state === 'dead' ? 'danger' : 'muted';

export const shortId = (id: string) => (id ?? '').replace(/^sha256:/, '').slice(0, 12);

export interface DockerImage { id: string; tags: string[]; size: number }
export function filterImages<T extends DockerImage>(list: T[], query: string, sort: 'name' | 'size' = 'name'): T[] {
  const q = (query ?? '').trim().toLowerCase();
  const out = (list ?? []).filter((i) => !q || shortId(i.id).includes(q) || (i.tags ?? []).some((t) => t.toLowerCase().includes(q)));
  const name = (i: DockerImage) => i.tags?.[0] ?? '￿';
  return [...out].sort((a, b) => (sort === 'size' ? (b.size ?? 0) - (a.size ?? 0) : name(a).localeCompare(name(b))));
}

/** Check an image reference before asking the daemon to pull it. Returns the reference with :latest added when no tag or digest is given. */
export function normalizeImageRef(ref: string): { ok: true; ref: string } | { ok: false; error: string } {
  const r = (ref ?? '').trim();
  if (!r) return { ok: false, error: 'Enter an image name, for example nginx:1.27 or ghcr.io/owner/app:tag.' };
  if (/\s/.test(r)) return { ok: false, error: 'An image reference cannot contain spaces.' };
  if (!/^[a-z0-9]+([._:/@-]+[a-zA-Z0-9]+)*$/.test(r) || /[A-Z]/.test(r.split(/[:@]/)[0].split('/').slice(-1)[0])) {
    return { ok: false, error: 'Use lowercase repository names: [registry/]name[:tag] or name@sha256:digest.' };
  }
  const lastSegment = r.slice(r.lastIndexOf('/') + 1);
  return { ok: true, ref: lastSegment.includes(':') || lastSegment.includes('@') ? r : `${r}:latest` };
}

/** Problems in a Dockerfile that would make the build fail at once. */
export function dockerfileProblems(text: string): string[] {
  const lines = (text ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const out: string[] = [];
  if (!lines.length) return ['The Dockerfile is empty.'];
  const firstInstr = lines.find((l) => !/^ARG\b/i.test(l));
  if (!firstInstr || !/^FROM\b/i.test(firstInstr)) out.push('The first instruction (after any ARG) must be FROM.');
  if (lines.some((l) => /^(COPY|ADD)\b/i.test(l) && !/--from=/.test(l) && !/^ADD\s+https?:/i.test(l))) {
    out.push('COPY and ADD of local files will fail: this backend sends only the Dockerfile, without a build context.');
  }
  return out;
}

/* ------------------------------------------------------------------------------------------ */
/* S3                                                                                          */
/* ------------------------------------------------------------------------------------------ */

export interface S3Profile {
  id: string; name: string; accessKeyId: string; secretAccessKey: string; region: string;
  /** Empty for AWS. Set for LocalStack, MinIO, Cloudflare R2 and other S3-compatible stores. */
  endpoint?: string;
}
export const S3_REGIONS = ['us-east-1', 'us-east-2', 'us-west-1', 'us-west-2', 'ca-central-1', 'sa-east-1', 'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-central-1', 'eu-central-2', 'eu-north-1', 'eu-south-1', 'me-south-1', 'me-central-1', 'af-south-1', 'ap-south-1', 'ap-south-2', 'ap-southeast-1', 'ap-southeast-2', 'ap-southeast-3', 'ap-northeast-1', 'ap-northeast-2', 'ap-northeast-3', 'ap-east-1', 'auto'];
export const S3_ENDPOINT_PRESETS = [
  { label: 'Amazon S3', endpoint: '', region: 'us-east-1', accessKeyId: '', secretAccessKey: '' },
  { label: 'LocalStack', endpoint: 'http://localhost:4566', region: 'us-east-1', accessKeyId: 'test', secretAccessKey: 'test' },
  { label: 'MinIO', endpoint: 'http://localhost:9000', region: 'us-east-1', accessKeyId: '', secretAccessKey: '' },
  { label: 'Cloudflare R2', endpoint: 'https://<account-id>.r2.cloudflarestorage.com', region: 'auto', accessKeyId: '', secretAccessKey: '' },
];
export const newS3Profile = (patch: Partial<S3Profile> = {}): S3Profile =>
  ({ id: `s3-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: '', accessKeyId: '', secretAccessKey: '', region: 'us-east-1', endpoint: '', ...patch });

/** What is wrong with a profile, in the order a user would fix it. Empty when it can be used. */
export function s3ProfileProblems(p: Partial<S3Profile> | null | undefined): string[] {
  if (!p) return ['Choose or create a profile.'];
  const out: string[] = [];
  if (!(p.accessKeyId ?? '').trim()) out.push('Access key ID is empty.');
  if (!(p.secretAccessKey ?? '').trim()) out.push('Secret access key is empty. Typed secrets are kept in memory only, so it has to be entered again after a restart unless it is a {{variable}}.');
  if (!(p.region ?? '').trim()) out.push('Region is empty.');
  const ep = (p.endpoint ?? '').trim();
  if (ep && !/^https?:\/\/[^\s<>]+$/i.test(ep) && !/\{\{/.test(ep)) out.push('Endpoint URL must start with http:// or https:// and contain no placeholders.');
  return out;
}

/** The credential part of every S3 request body, from a profile whose {{variables}} were already resolved. */
export function s3Credentials(p: S3Profile) {
  return {
    endpoint: (p.endpoint ?? '').trim() || null,
    accessKeyId: (p.accessKeyId ?? '').trim(),
    secretAccessKey: (p.secretAccessKey ?? '').trim(),
    region: (p.region ?? '').trim() || 'us-east-1',
  };
}

/**
 * The multipart body of an upload: the file plus the credentials, bucket and prefix as form
 * fields. Credentials go in the body only. Nothing of an S3 request belongs in the URL, because
 * query strings are written to access logs and history.
 */
export function s3UploadForm(file: File, creds: ReturnType<typeof s3Credentials>, bucket: string, prefix: string): FormData {
  const form = new FormData();
  form.append('config', JSON.stringify(creds));
  form.append('bucket', bucket);
  form.append('prefix', prefix ?? '');
  form.append('file', file);
  return form;
}

export const S3_OLD_UPLOAD_ROUTE = 'This backend is an older version whose upload route reads the credentials from the request URL, where they would be written to its access log. Nothing was uploaded. Restart the Devvy backend to load the current route, which takes them in the request body, then upload again.';

/**
 * Checks the backend's OpenAPI document. Returns a message when any /s3/ route declares a query
 * parameter that carries credentials (an outdated backend), otherwise null. The screen refuses to
 * upload to such a backend instead of putting the secret key in a URL.
 */
export function s3RouteProblem(openapi: any): string | null {
  const paths = openapi?.paths && typeof openapi.paths === 'object' ? openapi.paths : {};
  for (const [path, item] of Object.entries<any>(paths)) {
    if (!/\/s3\//.test(path) || !item || typeof item !== 'object') continue;
    for (const op of Object.values<any>(item)) {
      const params = Array.isArray(op?.parameters) ? op.parameters : [];
      if (params.some((x: any) => x?.in === 'query' && /^(config|accesskeyid|secretaccesskey|aws_access_key_id|aws_secret_access_key)$/i.test(String(x?.name)))) return S3_OLD_UPLOAD_ROUTE;
    }
  }
  return null;
}

export type S3Problem = 'backend' | 'credentials' | 'denied' | 'endpoint' | 'missing' | 'sdk' | 'other';
export function classifyS3Error(message: string, unreachable = false): S3Problem {
  if (unreachable) return 'backend';
  const m = (message ?? '').toLowerCase();
  if (m.includes("no module named 'boto3'")) return 'sdk';
  if (m.includes('invalidaccesskeyid') || m.includes('signaturedoesnotmatch') || m.includes('invalidclienttokenid') || m.includes('expiredtoken') || m.includes('authorizationheadermalformed') || m.includes('unable to locate credentials') || m.includes('invalidtoken')) return 'credentials';
  if (m.includes('accessdenied') || m.includes('access denied') || m.includes('forbidden') || m.includes('(403)')) return 'denied';
  if (m.includes('could not connect to the endpoint') || m.includes('endpointconnectionerror') || m.includes('name or service not known') || m.includes('connection refused') || m.includes('invalid endpoint') || m.includes('timed out') || m.includes('ssl')) return 'endpoint';
  if (m.includes('nosuchbucket') || m.includes('nosuchkey') || m.includes('(404)')) return 'missing';
  return 'other';
}
export const S3_PROBLEM_TEXT: Record<S3Problem, string> = {
  backend: 'The Devvy backend did not answer.',
  credentials: 'The store rejected the credentials. Check the access key ID, the secret access key and the region.',
  denied: 'These credentials are valid but are not allowed to do this. The IAM policy needs the matching s3: permission.',
  endpoint: 'The endpoint could not be reached. Check the endpoint URL and that the service is running.',
  missing: 'The bucket or object does not exist (it may have been removed, or the region is wrong).',
  sdk: 'The backend is missing the boto3 package. Install it in the backend environment: pip install boto3.',
  other: 'The request failed.',
};

export function s3Breadcrumbs(bucket: string, prefix: string): { label: string; prefix: string }[] {
  const out = [{ label: bucket, prefix: '' }];
  let acc = '';
  for (const part of (prefix ?? '').split('/').filter(Boolean)) { acc += `${part}/`; out.push({ label: part, prefix: acc }); }
  return out;
}
export function s3ParentPrefix(prefix: string): string {
  const p = (prefix ?? '').replace(/\/+$/, '');
  const at = p.lastIndexOf('/');
  return at === -1 ? '' : p.slice(0, at + 1);
}
export const s3Uri = (bucket: string, key = '') => `s3://${bucket}/${key}`;
export const s3BaseName = (key: string) => (key ?? '').replace(/\/+$/, '').split('/').pop() ?? '';

/** The https URL of an object (virtual-hosted style on AWS, path style on a custom endpoint). It only opens if the object is public. */
export function s3HttpUrl(p: Pick<S3Profile, 'endpoint' | 'region'>, bucket: string, key: string): string {
  const enc = key.split('/').map(encodeURIComponent).join('/');
  const ep = (p.endpoint ?? '').trim().replace(/\/+$/, '');
  if (ep) return `${ep}/${bucket}/${enc}`;
  const region = p.region && p.region !== 'us-east-1' ? `.${p.region}` : '';
  return `https://${bucket}.s3${region}.amazonaws.com/${enc}`;
}

export interface S3Object { key: string; name: string; isFolder: boolean; size?: number; lastModified?: string }
export type S3Sort = 'name' | 'size' | 'modified';
/** Folders first, then files in the chosen order; the filter matches any part of the name. */
export function arrangeS3Objects(list: S3Object[], filter = '', sort: S3Sort = 'name', desc = false): S3Object[] {
  const q = filter.trim().toLowerCase();
  const shown = (list ?? []).filter((o) => o && typeof o.key === 'string' && (!q || (o.name ?? o.key).toLowerCase().includes(q)));
  const dir = desc ? -1 : 1;
  const cmp = (a: S3Object, b: S3Object) => {
    if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
    if (!a.isFolder && sort === 'size') return dir * ((a.size ?? 0) - (b.size ?? 0)) || a.name.localeCompare(b.name);
    if (!a.isFolder && sort === 'modified') return dir * (Date.parse(a.lastModified ?? '') - Date.parse(b.lastModified ?? '')) || a.name.localeCompare(b.name);
    return dir * a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  };
  return [...shown].sort(cmp);
}
export function s3Totals(list: S3Object[]): { folders: number; files: number; bytes: number } {
  let folders = 0, files = 0, bytes = 0;
  for (const o of list ?? []) { if (o.isFolder) folders++; else { files++; bytes += o.size ?? 0; } }
  return { folders, files, bytes };
}

const TEXT_EXT: Record<string, string> = {
  json: 'json', jsonl: 'json', ndjson: 'json', geojson: 'json', map: 'json', yaml: 'yaml', yml: 'yaml', xml: 'xml', html: 'html', htm: 'html', css: 'css', scss: 'scss',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', go: 'go', rs: 'rust',
  java: 'java', kt: 'kotlin', c: 'c', h: 'c', cpp: 'cpp', cs: 'csharp', php: 'php', sh: 'shell', bash: 'shell', zsh: 'shell', sql: 'sql', md: 'markdown',
  toml: 'ini', ini: 'ini', conf: 'ini', cfg: 'ini', properties: 'ini', env: 'ini', dockerfile: 'dockerfile', tf: 'hcl', log: 'plaintext', txt: 'plaintext',
  csv: 'plaintext', tsv: 'plaintext', svg: 'xml', gitignore: 'plaintext', lock: 'plaintext', graphql: 'graphql', proto: 'protobuf',
};
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg']);
export type PreviewKind = 'image' | 'table' | 'json' | 'text' | 'pdf' | 'audio' | 'video' | 'binary';
/** How an object can be shown, from its name. `language` is the Monaco language for text kinds. */
export function s3PreviewKind(key: string): { kind: PreviewKind; language: string; ext: string } {
  const name = s3BaseName(key).toLowerCase();
  const ext = name.includes('.') ? name.split('.').pop()! : name;
  if (IMAGE_EXT.has(ext)) return { kind: 'image', language: ext === 'svg' ? 'xml' : 'plaintext', ext };
  if (ext === 'csv' || ext === 'tsv') return { kind: 'table', language: 'plaintext', ext };
  if (ext === 'pdf') return { kind: 'pdf', language: 'plaintext', ext };
  if (['mp3', 'wav', 'ogg', 'flac', 'm4a'].includes(ext)) return { kind: 'audio', language: 'plaintext', ext };
  if (['mp4', 'webm', 'mov', 'm4v'].includes(ext)) return { kind: 'video', language: 'plaintext', ext };
  if (TEXT_EXT[ext] === 'json') return { kind: 'json', language: 'json', ext };
  if (TEXT_EXT[ext]) return { kind: 'text', language: TEXT_EXT[ext], ext };
  if (!name.includes('.')) return { kind: 'text', language: 'plaintext', ext: '' };
  return { kind: 'binary', language: 'plaintext', ext };
}
/** True when the bytes look like text (no NUL in the first 8 KB and valid UTF-8). */
export function looksLikeText(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 8192);
  if (head.includes(0)) return false;
  // stream: true tolerates a multi-byte character cut off at the end of the sample.
  try { new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true }); return true; } catch { return false; }
}

export const PRESIGN_FIXED_SECONDS = 3600;
/** Largest object fetched in full for a preview; larger ones use the backend's truncated text preview. */
export const PREVIEW_FULL_LIMIT = 5 * 1024 * 1024;
export const LIST_LIMIT = 1000;

/* ------------------------------------------------------------------------------------------ */
/* Connections                                                                                 */
/* ------------------------------------------------------------------------------------------ */

export type FieldKind = 'text' | 'secret' | 'number' | 'select' | 'url';
export interface ConnField { id: string; label: string; kind: FieldKind; placeholder?: string; hint?: string; choices?: string[]; def?: string | number }
export interface ConnCategory { id: string; name: string; key: string; icon: string; single?: boolean; usedBy: string; about: string; fields: ConnField[] }

const TOKEN: ConnField = { id: 'token', label: 'Token', kind: 'secret', placeholder: 'Bearer token, or {{variable}}', hint: 'Sent as Authorization: Bearer <token>. Write "Basic ...", "ApiKey ..." or "Token ..." to send that scheme as written, or user:password for basic auth. Leave empty when the endpoint needs none.' };

/** Every connection type. Keys and field ids are the ones devvy v1 wrote, so stored connections keep working. */
export const CONNECTION_CATEGORIES: ConnCategory[] = [
  { id: 'llm', name: 'LLM provider', key: 'llm_config', icon: 'Sparkles', single: true, usedBy: 'OpenAPI to Test Cases, the AI prompt step in Workflows',
    about: 'The model that OpenAPI to Test Cases and the AI prompt step in Workflows call.', fields: [] },
  { id: 'git', name: 'Git repositories', key: 'git_repositories', icon: 'GitBranch', usedBy: 'Code Compare',
    about: 'Repositories from which Code Compare can fetch one file at two branches, tags or commits. The name is the repository name.',
    fields: [
      { id: 'owner', label: 'Owner', kind: 'text', placeholder: 'user or organisation' },
      { id: 'apiUrl', label: 'API URL', kind: 'url', placeholder: 'https://api.github.com', def: 'https://api.github.com', hint: 'GitHub: https://api.github.com (Enterprise: https://host/api/v3). GitLab: https://gitlab.com/api/v4 (self-hosted: https://host/api/v4). Bitbucket Cloud: https://api.bitbucket.org/2.0. The service is recognised from this URL. Bitbucket Server is not supported.' },
      { ...TOKEN, hint: 'A personal access token with read access to the repository. Leave empty for public repositories.' },
    ] },
  { id: 'kafka', name: 'Kafka', key: 'kafka_configs', icon: 'Radio', usedBy: 'Kafka Topic Viewer',
    about: 'A Kafka REST proxy (Confluent REST Proxy or compatible). Brokers are not reached directly.',
    fields: [{ id: 'apiUrl', label: 'REST proxy URL', kind: 'url', placeholder: 'http://localhost:8082' }, TOKEN] },
  { id: 'filebeat', name: 'Filebeat', key: 'filebeat_configs', icon: 'ScrollText', usedBy: 'Filebeat Viewer',
    about: 'The Elasticsearch endpoint Filebeat ships logs to.',
    fields: [{ id: 'apiUrl', label: 'Elasticsearch URL', kind: 'url', placeholder: 'http://localhost:9200' }, TOKEN] },
  { id: 'vector', name: 'Vector', key: 'vector_configs', icon: 'Activity', usedBy: 'Vector Viewer',
    about: 'The API endpoint of a Vector instance.',
    fields: [{ id: 'apiUrl', label: 'API URL', kind: 'url', placeholder: 'http://localhost:8686' }, TOKEN] },
  { id: 'datasource', name: 'Data sources', key: 'datasource_configs', icon: 'Database', usedBy: 'Data Compare',
    about: 'Not used by any screen in this build. Data Compare compares files and pasted tables only and does not connect to databases; entries saved here are kept for a later release.',
    fields: [
      { id: 'type', label: 'Type', kind: 'select', choices: ['mysql', 'postgresql', 'mongodb', 'sqlserver', 'oracle', 'sqlite', 'excel'], def: 'mysql' },
      { id: 'apiUrl', label: 'Data API URL', kind: 'url', placeholder: 'http://localhost:9000' },
      TOKEN,
      { id: 'host', label: 'Host', kind: 'text', placeholder: 'db.internal' },
      { id: 'port', label: 'Port', kind: 'number', def: 3306 },
      { id: 'username', label: 'User name', kind: 'text' },
      { id: 'password', label: 'Password', kind: 'secret', placeholder: 'Password, or {{variable}}' },
    ] },
  { id: 'execution', name: 'Code execution hosts', key: 'execution_configs', icon: 'SquareTerminal', usedBy: 'Code Executor',
    about: 'A service that runs code for the Code Executor screen.',
    fields: [
      { id: 'apiUrl', label: 'API URL', kind: 'url', placeholder: 'http://localhost:2000' },
      { id: 'wsUrl', label: 'WebSocket URL', kind: 'url', placeholder: 'ws://localhost:2000/ws', hint: 'Not used by this build: Code Executor sends each run to the API URL and waits for the result. Leave it empty.' },
      TOKEN,
    ] },
  { id: 's3', name: 'S3 profiles', key: 's3_profiles', icon: 'Cloud', usedBy: 'S3 Visualizer',
    about: 'Credentials for Amazon S3 and S3-compatible stores (LocalStack, MinIO, Cloudflare R2).',
    fields: [
      { id: 'accessKeyId', label: 'Access key ID', kind: 'text', placeholder: 'AKIA..., or {{variable}}' },
      { id: 'secretAccessKey', label: 'Secret access key', kind: 'secret', placeholder: 'Secret, or {{variable}}' },
      { id: 'region', label: 'Region', kind: 'text', placeholder: 'us-east-1', def: 'us-east-1' },
      { id: 'endpoint', label: 'Endpoint URL', kind: 'url', placeholder: 'Empty for AWS. http://localhost:4566 for LocalStack', hint: 'Only for S3-compatible stores.' },
    ] },
  { id: 'ssh', name: 'SSH servers', key: 'ssh_hosts', icon: 'Server', usedBy: 'SSH Multi-host Runner, SSH File Browser, SSH Connection Test',
    about: 'Servers to reach over SSH from the desktop app or VS Code. The name is how the server is shown. Host keys are checked: a new server shows its fingerprint before it is trusted.',
    fields: [
      { id: 'host', label: 'Host', kind: 'text', placeholder: 'server.example.com' },
      { id: 'port', label: 'Port', kind: 'number', def: 22 },
      { id: 'user', label: 'User', kind: 'text', placeholder: 'deploy' },
      { id: 'auth', label: 'Sign in with', kind: 'select', choices: ['agent', 'keyfile', 'password', 'key'], def: 'agent', hint: 'agent: ssh-agent and the keys in ~/.ssh. keyfile: a key file on this computer. key: a private key held in a {{variable}}.' },
      { id: 'keyFile', label: 'Key file', kind: 'text', placeholder: '~/.ssh/id_ed25519', hint: 'Only with keyfile.' },
      { id: 'password', label: 'Password', kind: 'secret', placeholder: 'Password, or {{variable}}', hint: 'Only with password.' },
      { id: 'privateKey', label: 'Private key', kind: 'secret', placeholder: '{{SSH_PRIVATE_KEY}}', hint: 'Only with key: a variable holding the whole key.' },
      { id: 'passphrase', label: 'Key passphrase', kind: 'secret', placeholder: 'Only if the key has one, or {{variable}}' },
    ] },
];

export const LLM_PROVIDERS: Record<string, { label: string; apiUrl: string; model: string; requestFormat: string; needsKey: boolean }> = {
  openai: { label: 'OpenAI', apiUrl: 'https://api.openai.com/v1', model: 'gpt-4o', requestFormat: 'openai', needsKey: true },
  anthropic: { label: 'Anthropic', apiUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5', requestFormat: 'anthropic', needsKey: true },
  azure: { label: 'Azure OpenAI', apiUrl: 'https://YOUR_RESOURCE.openai.azure.com', model: 'gpt-4o', requestFormat: 'azure', needsKey: true },
  ollama: { label: 'Ollama (local)', apiUrl: 'http://localhost:11434/api', model: 'llama3.1', requestFormat: 'ollama', needsKey: false },
  custom: { label: 'Custom endpoint', apiUrl: '', model: '', requestFormat: 'openai', needsKey: false },
};
export const LLM_DEFAULT = { provider: 'openai', apiKey: '', model: 'gpt-4o', apiUrl: 'https://api.openai.com/v1', temperature: 0.7, maxTokens: 2000, customHeaders: {}, requestFormat: 'openai' };

export function newConnection(cat: ConnCategory): Record<string, any> {
  const item: Record<string, any> = { id: Date.now().toString(), name: '' };
  for (const f of cat.fields) item[f.id] = f.def ?? '';
  return item;
}

/** What stops a connection from being saved. */
export function connectionProblems(cat: ConnCategory, item: Record<string, any>, others: Record<string, any>[] = []): string[] {
  const out: string[] = [];
  const name = String(item?.name ?? '').trim();
  if (!name) out.push('Give the connection a name.');
  else if (others.some((o) => o.id !== item.id && String(o.name ?? '').trim().toLowerCase() === name.toLowerCase())) out.push(`Another connection is already named "${name}".`);
  for (const f of cat.fields) {
    const v = String(item?.[f.id] ?? '').trim();
    if (f.kind === 'url' && v && !/\{\{/.test(v) && !/^(https?|wss?):\/\/\S+$/i.test(v)) out.push(`${f.label} must start with http://, https://, ws:// or wss://.`);
    if (f.kind === 'number' && v && !/^\d+$/.test(v)) out.push(`${f.label} must be a whole number.`);
  }
  return out;
}

/** All connections as one JSON document for export: typed secrets are blanked, {{variable}} references are kept. */
export function exportConnections(read: (key: string) => unknown): string {
  const connections: Record<string, unknown> = {};
  for (const c of CONNECTION_CATEGORIES) {
    const v = read(c.key);
    if (v !== undefined && v !== null) connections[c.key] = scrubSecrets(v);
  }
  return JSON.stringify({ format: 'devvy-connections', version: 1, connections }, null, 2);
}

/** Read an export back. Unknown keys are ignored; lists must be lists and the LLM entry an object. */
export function parseConnectionsImport(text: string): { connections: Record<string, any>; count: number } {
  let doc: any;
  try { doc = JSON.parse(text); } catch (e: any) { throw new Error(`This is not valid JSON: ${e.message}`); }
  const src = doc?.format === 'devvy-connections' ? doc.connections : doc;
  if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('This file does not contain connections.');
  const connections: Record<string, any> = {};
  let count = 0;
  for (const c of CONNECTION_CATEGORIES) {
    const v = src[c.key];
    if (v == null) continue;
    if (c.single) { if (typeof v === 'object' && !Array.isArray(v)) { connections[c.key] = v; count++; } }
    else if (Array.isArray(v)) {
      const items = v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).map((x, i) => ({ ...x, id: String(x.id ?? `${Date.now()}-${i}`) }));
      connections[c.key] = items; count += items.length;
    }
  }
  if (!count) throw new Error('No connections were found in this file.');
  return { connections, count };
}

/** Parse the LLM custom-headers box: empty means none; otherwise it must be a JSON object of strings. */
export function parseHeadersJson(text: string | Record<string, unknown>): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  if (text && typeof text === 'object') return { ok: true, value: text as Record<string, string> };
  const t = String(text ?? '').trim();
  if (!t) return { ok: true, value: {} };
  try {
    const v = JSON.parse(t);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'Headers must be a JSON object, for example {"X-Team": "qa"}.' };
    return { ok: true, value: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)])) };
  } catch (e: any) { return { ok: false, error: `Not valid JSON: ${e.message}` }; }
}

export interface ConnTestRequest { url: string; headers: Record<string, string>; what: string }
const trimUrl = (u: unknown) => String(u ?? '').trim().replace(/\/+$/, '');
/** The token field is read the way the screens that use the connection read it: "Bearer x", "Basic x", "ApiKey x", "user:password" or a bare token. */
const bearer = (token: unknown): Record<string, string> => authHeaders(String(token ?? ''));

/**
 * The read-only GET that checks a connection (values already resolved). Null when the type has
 * no safe check. The S3 check goes through the backend instead and is not built here.
 */
export function connectionTestRequest(categoryId: string, item: Record<string, any>): ConnTestRequest | null {
  const api = trimUrl(item?.apiUrl);
  switch (categoryId) {
    case 'git':
      if (!api || !item.owner || !item.name) return null;
      return { url: `${api}/repos/${encodeURIComponent(String(item.owner).trim())}/${encodeURIComponent(String(item.name).trim())}`, headers: { Accept: 'application/vnd.github+json', ...bearer(item.token) }, what: 'repository details' };
    case 'kafka': return api ? { url: `${api}/topics`, headers: { Accept: 'application/json', ...bearer(item.token) }, what: 'topic list' } : null;
    case 'filebeat': return api ? { url: `${api}/`, headers: { Accept: 'application/json', ...bearer(item.token) }, what: 'cluster info' } : null;
    case 'vector': return api ? { url: `${api}/health`, headers: bearer(item.token), what: 'health check' } : null;
    case 'datasource':
    case 'execution': return api ? { url: api, headers: bearer(item.token), what: 'a plain GET of the API URL' } : null;
    case 'llm': {
      if (!api) return null;
      const fmt = item.requestFormat ?? item.provider;
      if (fmt === 'ollama') return { url: `${api}/tags`, headers: {}, what: 'installed models' };
      if (fmt === 'anthropic') return String(item.apiKey ?? '').trim() ? { url: `${api}/models`, headers: { 'x-api-key': String(item.apiKey).trim(), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, what: 'model list' } : null;
      if (fmt === 'openai') return { url: `${api}/models`, headers: String(item.apiKey ?? '').trim() ? { Authorization: `Bearer ${String(item.apiKey).trim()}` } : {}, what: 'model list' };
      return null;
    }
    default: return null;
  }
}

/** One line for the result of a connection test. */
export function describeTestStatus(status: number, what: string): { ok: boolean; text: string } {
  if (status >= 200 && status < 300) return { ok: true, text: `Connected: the ${what} request answered with HTTP ${status}.` };
  if (status === 401) return { ok: false, text: 'The server answered, but rejected the token or key (HTTP 401).' };
  if (status === 403) return { ok: false, text: 'The server answered, but this token is not allowed to read this (HTTP 403).' };
  if (status === 404) return { ok: false, text: `The server answered, but the address was not found (HTTP 404). Check the URL${what === 'repository details' ? ', owner and name' : ' and that it points at the right service'}.` };
  return { ok: false, text: `The server answered with HTTP ${status}.` };
}

export type SecretState = 'none' | 'variable' | 'typed';
/** Whether a connection's secret fields are empty, come from variables, or were typed in. */
export function secretState(item: Record<string, any>, secretFieldIds: string[]): SecretState {
  let state: SecretState = 'none';
  for (const id of secretFieldIds) {
    const v = String(item?.[id] ?? '');
    if (!v) continue;
    if (isReference(v)) { if (state === 'none') state = 'variable'; } else state = 'typed';
  }
  return state;
}
