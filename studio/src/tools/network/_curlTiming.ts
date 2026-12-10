/**
 * HTTP timing with curl's own numbers: the `-w` (write-out) variables, a command that prints them,
 * a reader for what that command prints (JSON from `%{json}` or `name=value` lines), each run's phases
 * and the statistics over many runs, and a waterfall drawn as SVG.
 *
 * Plain TypeScript with no imports, shared by the HTTP Timing screen (http-timing.ts) and the
 * separate VS Code extension (extension-net-perf/), which bundles this file as it is.
 */

/** One run: curl's write-out variables by name (times in seconds, sizes in bytes, speeds in bytes per second). */
export type CurlRun = Record<string, number | string>;

/** The variables the line template prints, in this order. Every one exists in curl 7.52 (2016) and later. */
export const TEMPLATE_VARS = [
  'url_effective', 'http_code', 'http_version', 'scheme', 'remote_ip', 'remote_port', 'num_connects', 'num_redirects',
  'time_namelookup', 'time_connect', 'time_appconnect', 'time_pretransfer', 'time_redirect', 'time_starttransfer', 'time_total',
  'size_download', 'size_header', 'size_request', 'speed_download', 'content_type',
] as const;

/** Every write-out variable the reader keeps (the template's, and the extra ones `%{json}` gives). */
const KNOWN = new Set<string>([...TEMPLATE_VARS, 'url', 'response_code', 'http_connect', 'local_ip', 'local_port', 'size_upload', 'speed_upload',
  'ssl_verify_result', 'exitcode', 'errormsg', 'method', 'time_queue', 'time_posttransfer', 'filename_effective', 'redirect_url', 'urlnum', 'proxy_ssl_verify_result']);
const TEXT = new Set(['url_effective', 'url', 'http_version', 'scheme', 'remote_ip', 'local_ip', 'content_type', 'errormsg', 'method', 'redirect_url', 'filename_effective']);

/** The `-w` argument that prints the template: one `name=value` line per variable and a blank line after each run. */
export const LINE_TEMPLATE = `${TEMPLATE_VARS.map((v) => `${v}=%{${v}}`).join('\\n')}\\n\\n`;
/** The `-w` argument for curl 7.70 and later: every variable as one JSON object per line. */
export const JSON_TEMPLATE = '%{json}\\n';

export type Shell = 'bash' | 'powershell';
export interface CommandOptions {
  urls: string[];
  repeats: number;
  shell: Shell;
  /** `json` needs curl 7.70 or later; `lines` works with any curl from the last ten years. */
  format: 'json' | 'lines';
  method?: 'GET' | 'HEAD';
  follow?: boolean;
  http?: 'default' | '1.1' | '2' | '3';
  compressed?: boolean;
  maxTime?: number;
}

const sq = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
const psq = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** Checks one URL for the command and the engine: http or https, a host, no spaces or quotes. */
export function checkUrl(raw: string): string {
  const s = raw.trim();
  if (!/^https?:\/\//i.test(s)) throw new Error(`"${s.slice(0, 80)}" is not an http:// or https:// address.`);
  if (/[\s"'`\\<>]/.test(s) || s.length > 2000) throw new Error(`"${s.slice(0, 80)}" has spaces, quotes or other characters a URL cannot have.`);
  let u: URL;
  try { u = new URL(s); } catch { throw new Error(`"${s.slice(0, 80)}" is not a valid URL.`); }
  if (!u.hostname) throw new Error(`"${s.slice(0, 80)}" has no host.`);
  return s;
}

/** The URLs in a text, one per line (blank lines and # comments skipped). */
export function urlList(text: string, max = 10): string[] {
  const out = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (out.length > max) throw new Error(`At most ${max} URLs at a time.`);
  return out.map(checkUrl);
}

/** The curl arguments after `curl` (without the URL): `-q` first, so a ~/.curlrc cannot change what is measured. */
export function curlArgs(o: Omit<CommandOptions, 'urls' | 'repeats' | 'shell'>, nullDevice: string): string[] {
  const a = ['-q', '-s', '-S', '-o', nullDevice];
  if (o.method === 'HEAD') a.push('-I');
  if (o.follow) a.push('-L', '--max-redirs', '10');
  if (o.http && o.http !== 'default') a.push(o.http === '1.1' ? '--http1.1' : o.http === '2' ? '--http2' : '--http3');
  if (o.compressed) a.push('--compressed');
  a.push('--max-time', String(Math.max(1, Math.min(300, Math.round(o.maxTime ?? 30)))));
  a.push('-w', o.format === 'json' ? JSON_TEMPLATE : LINE_TEMPLATE);
  return a;
}

/** The command to run in a terminal: every URL, repeated, one result per run, written to timings.txt. */
export function buildCurlCommand(o: CommandOptions): string {
  const urls = o.urls.map(checkUrl);
  if (!urls.length) throw new Error('Enter a URL.');
  const n = Math.max(1, Math.min(1000, Math.round(o.repeats || 1)));
  if (o.shell === 'powershell') {
    const args = curlArgs(o, 'NUL').map((x) => (/^[\w.-]+$/.test(x) ? x : psq(x))).join(' ');
    const list = urls.map(psq).join(', ');
    return [
      `# Windows PowerShell: curl.exe, not curl (an alias for Invoke-WebRequest in Windows PowerShell 5.1).`,
      `1..${n} | ForEach-Object {`,
      `  foreach ($u in ${list}) { curl.exe ${args} $u }`,
      `} | Out-File -Encoding utf8 timings.txt`,
    ].join('\n');
  }
  const args = curlArgs(o, '/dev/null').map((x) => (/^[\w.\/-]+$/.test(x) ? x : sq(x))).join(' ');
  return [
    `# Linux and macOS (bash or zsh). Paste the contents of timings.txt into "Paste curl output".`,
    `for i in $(seq 1 ${n}); do`,
    `  for u in ${urls.map(sq).join(' ')}; do curl ${args} "$u"; done`,
    `done > timings.txt`,
  ].join('\n');
}

/* ---------- reading curl's output ---------- */

function value(key: string, raw: string): number | string {
  let v = raw.trim();
  if (TEXT.has(key)) return v;
  if (key.startsWith('time_')) v = v.replace(/\s*s$/, '');
  if (/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(v)) return Number(v);
  return v;
}

/** The JSON objects in a text, found by matching braces outside strings (pretty-printed or one per line). */
function jsonObjects(text: string): unknown[] {
  const out: unknown[] = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = depth > 0;
    else if (c === '{') { if (depth++ === 0) start = i; }
    else if (c === '}' && depth > 0 && --depth === 0) {
      try { out.push(JSON.parse(text.slice(start, i + 1))); } catch { /* not JSON: skipped */ }
    }
  }
  return out;
}

/**
 * Every run in a text: `%{json}` objects, or `name=value` / `name: value` lines (the template here, or
 * a curl-format.txt with labels such as "time_total:  0.123s"). A run ends where a name comes again.
 */
export function parseCurlOutput(text: string): CurlRun[] {
  const src = String(text ?? '');
  const runs: CurlRun[] = [];
  for (const o of jsonObjects(src)) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
    const r: CurlRun = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (!KNOWN.has(k)) continue;
      if (typeof v === 'number') r[k] = TEXT.has(k) ? String(v) : v;
      else if (typeof v === 'string') r[k] = value(k, v);
    }
    if (typeof r.time_total === 'number') runs.push(r);
  }
  if (runs.length) return runs;
  let cur: CurlRun = {};
  const flush = () => { if (typeof cur.time_total === 'number') runs.push(cur); cur = {}; };
  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/^\s*([a-z_]+)\s*[:=]\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (!KNOWN.has(key)) continue;
    if (key in cur) flush();
    cur[key] = value(key, m[2]);
  }
  flush();
  return runs;
}

/* ---------- phases and statistics ---------- */

export const PHASES = [
  { id: 'redirect', name: 'Redirects', color: '#9887ef' },
  { id: 'dns', name: 'DNS lookup', color: '#00a888' },
  { id: 'connect', name: 'TCP connect', color: '#f2a600' },
  { id: 'tls', name: 'TLS handshake', color: '#ee7fac' },
  { id: 'request', name: 'Request sent', color: '#8a8a8a' },
  { id: 'wait', name: 'Waiting (TTFB)', color: '#257de0' },
  { id: 'transfer', name: 'Content transfer', color: '#f47230' },
] as const;
export type PhaseId = typeof PHASES[number]['id'];
export type Phases = Record<PhaseId, number> & { total: number; ttfb: number };

const num = (r: CurlRun, k: string) => (typeof r[k] === 'number' && isFinite(r[k] as number) ? (r[k] as number) : 0);

/**
 * A run's phases in milliseconds, adding up to time_total. curl's times are moments since the start;
 * with redirects followed, everything before the last request counts as "Redirects" and the final
 * request's phases come after it (curl sums DNS and connect over every hop, so they cannot be split further).
 */
export function phasesOf(r: CurlRun): Phases {
  const R = num(r, 'time_redirect');
  const at = (v: number, prev: number) => Math.max(v, prev, R);
  const dns = at(num(r, 'time_namelookup'), 0);
  const con = at(num(r, 'time_connect'), dns);
  const app = num(r, 'time_appconnect') > 0 ? at(num(r, 'time_appconnect'), con) : con;
  const pre = at(num(r, 'time_pretransfer'), app);
  const start = at(num(r, 'time_starttransfer'), pre);
  const total = Math.max(num(r, 'time_total'), start);
  const ms = (s: number) => Math.round(s * 1e6) / 1e3;
  return { redirect: ms(R), dns: ms(dns - R), connect: ms(con - dns), tls: ms(app - con), request: ms(pre - app), wait: ms(start - pre), transfer: ms(total - start), total: ms(total), ttfb: ms(start) };
}

export interface Stats { n: number; min: number; avg: number; median: number; p95: number; max: number; stddev: number; jitter: number }

/** Percentile with linear interpolation between closest ranks (p from 0 to 100). */
export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const i = (p / 100) * (sorted.length - 1), lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

/** min, mean, median, 95th percentile, max, population standard deviation, and jitter: the mean |difference| between consecutive samples, in the order taken. */
export function statsOf(x: number[]): Stats {
  const v = x.filter((n) => isFinite(n));
  const n = v.length;
  if (!n) return { n: 0, min: NaN, avg: NaN, median: NaN, p95: NaN, max: NaN, stddev: NaN, jitter: NaN };
  const s = [...v].sort((a, b) => a - b);
  const avg = v.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - avg) ** 2, 0) / n);
  let j = 0;
  for (let i = 1; i < n; i++) j += Math.abs(v[i] - v[i - 1]);
  return { n, min: s[0], avg, median: percentile(s, 50), p95: percentile(s, 95), max: s[n - 1], stddev: sd, jitter: n > 1 ? j / (n - 1) : 0 };
}

/** The measures the statistics table shows, in ms, from a run's phases. */
export const MEASURES: { id: string; name: string; of: (p: Phases) => number }[] = [
  { id: 'total', name: 'Total', of: (p) => p.total },
  { id: 'ttfb', name: 'Time to first byte', of: (p) => p.ttfb },
  { id: 'dns', name: 'DNS lookup', of: (p) => p.dns },
  { id: 'connect', name: 'TCP connect', of: (p) => p.connect },
  { id: 'tls', name: 'TLS handshake', of: (p) => p.tls },
  { id: 'wait', name: 'Server wait', of: (p) => p.wait },
  { id: 'transfer', name: 'Content transfer', of: (p) => p.transfer },
];

export interface UrlSummary {
  url: string;
  runs: CurlRun[];
  phases: Phases[];
  /** Runs that failed (HTTP code 000, or the program's exit code was not 0). */
  failed: number;
  stats: Record<string, Stats>;
  /** The median of each phase: the bar the waterfall draws. */
  median: Phases;
}

export const runUrl = (r: CurlRun): string => String(r.url || r.url_effective || '(unknown URL)');
export const runFailed = (r: CurlRun): boolean => (typeof r.exitcode === 'number' && r.exitcode !== 0) || Number(r.http_code ?? r.response_code ?? 0) === 0;

/** Runs grouped by URL (in first-seen order), with statistics over the runs that succeeded. */
export function summarize(runs: CurlRun[]): UrlSummary[] {
  const groups = new Map<string, CurlRun[]>();
  for (const r of runs) { const u = runUrl(r); if (!groups.has(u)) groups.set(u, []); groups.get(u)!.push(r); }
  return [...groups].map(([url, list]) => {
    const ok = list.filter((r) => !runFailed(r));
    const phases = ok.map(phasesOf);
    const stats = Object.fromEntries(MEASURES.map((m) => [m.id, statsOf(phases.map(m.of))]));
    const med = (f: (p: Phases) => number) => statsOf(phases.map(f)).median || 0;
    const median = { ...Object.fromEntries(PHASES.map((ph) => [ph.id, med((p) => p[ph.id])])), total: med((p) => p.total), ttfb: med((p) => p.ttfb) } as Phases;
    return { url, runs: list, phases, failed: list.length - ok.length, stats, median };
  });
}

/* ---------- formatting and the waterfall ---------- */

export const fmtMs = (v: number): string => (!isFinite(v) ? '-' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : v >= 100 ? `${v.toFixed(0)} ms` : v >= 10 ? `${v.toFixed(1)} ms` : `${v.toFixed(2)} ms`);
export function fmtBytes(n: number): string {
  if (!isFinite(n)) return '-';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return `${i ? n.toPrecision(3) : n} ${u[i]}`;
}
export const fmtRate = (bytesPerSecond: number): string => (!isFinite(bytesPerSecond) ? '-' : `${fmtBytes(bytesPerSecond)}/s (${((bytesPerSecond * 8) / 1e6).toPrecision(3)} Mbit/s)`);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/**
 * A waterfall as SVG: for each URL, one row per phase, each bar starting where the previous one ended
 * (as in a browser's network panel), on one time axis so URLs can be compared. Colours work on light and dark.
 */
export function waterfallSvg(items: { label: string; phases: Phases }[]): string {
  const W = 760, L = 150, R = 70, row = 18, head = 22;
  const max = Math.max(1, ...items.map((i) => i.phases.total));
  const sx = (ms: number) => L + (ms / max) * (W - L - R);
  let y = 8, body = '';
  for (const it of items) {
    body += `<text x="0" y="${y + 14}" font-weight="600" fill="currentColor">${esc(it.label.length > 90 ? `${it.label.slice(0, 87)}…` : it.label)}</text>`;
    y += head;
    let t = 0;
    for (const ph of PHASES) {
      const d = it.phases[ph.id];
      if (ph.id === 'redirect' && !d) continue;
      const x = sx(t), w = Math.max(d > 0 ? 1.5 : 0, sx(t + d) - x);
      body += `<text x="8" y="${y + 13}" fill="currentColor" opacity=".75">${ph.name}</text>`
        + `<rect x="${x.toFixed(1)}" y="${y + 3}" width="${w.toFixed(1)}" height="${row - 6}" rx="2" fill="${ph.color}"><title>${ph.name}: ${fmtMs(d)}</title></rect>`
        + `<text x="${(x + w + 4).toFixed(1)}" y="${y + 13}" fill="currentColor" opacity=".75">${fmtMs(d)}</text>`;
      t += d;
      y += row;
    }
    body += `<text x="8" y="${y + 13}" font-weight="600" fill="currentColor">Total</text><text x="${sx(it.phases.total).toFixed(1)}" y="${y + 13}" text-anchor="end" font-weight="600" fill="currentColor">${fmtMs(it.phases.total)}</text>`;
    y += row + 10;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y}" width="100%" style="max-width:${W}px;font:12px system-ui,sans-serif" role="img" aria-label="Timing waterfall">${body}</svg>`;
}
