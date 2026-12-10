/**
 * Internet speed test: the measuring loop and its arithmetic, apart from how bytes travel.
 *
 * - Latency at idle: a warm-up request, then small requests one after another; jitter is the mean
 *   |difference| between consecutive ones.
 * - Download, then upload: several parallel streams, started one after another (ramp-up), each asking
 *   for ever larger chunks while the previous one came back quickly. Bytes are counted as they arrive,
 *   sampled every `sampleMs`; the speed is the 90th percentile of one-second sliding windows after the
 *   warm-up is discarded (slow start and the ramp-up would otherwise pull it down).
 * - Loaded latency ("bufferbloat"): small requests keep going during each transfer.
 * - Failed or timed-out small requests are counted, as a rough stand-in for packet loss.
 *
 * Plain TypeScript with no imports: the Speed Test screen runs it in the browser (_speedBrowser.ts),
 * and the separate VS Code extension (extension-net-perf/) runs it in Node with its own transport.
 */

export interface SpeedTransport {
  /** Fetch `bytes` bytes, calling onBytes with each chunk's size as it arrives. */
  download(bytes: number, onBytes: (n: number) => void, signal: AbortSignal): Promise<void>;
  /** Send `bytes` bytes, calling onBytes as they leave (or once at the end, if progress is not known). */
  upload(bytes: number, onBytes: (n: number) => void, signal: AbortSignal): Promise<void>;
  /** One tiny request; resolves with its round-trip time in ms. */
  ping(signal: AbortSignal): Promise<number>;
}

export interface SpeedConfig {
  /** Each direction's length. */
  durationMs: number;
  /** Parallel streams at full ramp. */
  streams: number;
  /** Idle latency requests. */
  pings: number;
  /** Largest chunk a stream asks for (the default server refuses more than about 25 MB). */
  maxChunk: number;
  /** How often bytes are sampled. */
  sampleMs: number;
  /** Discard this share of each transfer at its start (at least 1 s, where the transfer is long enough). */
  warmup: number;
  /** A small request slower than this counts as lost. */
  pingTimeoutMs: number;
  skipUpload?: boolean;
}

export const DEFAULT_CONFIG: SpeedConfig = { durationMs: 10_000, streams: 6, pings: 20, maxChunk: 25_000_000, sampleMs: 100, warmup: 0.25, pingTimeoutMs: 3000 };

export interface Clock { now(): number; sleep(ms: number, signal?: AbortSignal): Promise<void> }
export const realClock: Clock = {
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  sleep: (ms, signal) => new Promise((res) => { const t = setTimeout(res, ms); signal?.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true }); }),
};

export type Phase = 'latency' | 'download' | 'upload' | 'done';
export interface PingSample { t: number; ms: number | null; phase: Exclude<Phase, 'done'> }
export interface Progress {
  phase: Phase;
  /** Share of the whole test done, 0 to 1. */
  done: number;
  /** The current speed (Mbit/s), over the last second. */
  mbps?: number;
  /** The latest small request's time. */
  pingMs?: number;
  down: [number, number][];
  up: [number, number][];
  pings: PingSample[];
}

export interface LatencyStats { n: number; median: number; min: number; max: number; jitter: number; lost: number }
export interface SpeedResult {
  at: string;
  server: string;
  downloadMbps: number;
  uploadMbps: number;
  /** Mean speed after the warm-up, beside the 90th-percentile headline. */
  downloadAvgMbps: number;
  uploadAvgMbps: number;
  idle: LatencyStats;
  loadedDown: LatencyStats;
  loadedUp: LatencyStats;
  /** Failed or timed-out small requests, of all of them (a rough stand-in for packet loss). */
  lossPct: number;
  bytesDown: number;
  bytesUp: number;
  streams: number;
  durationMs: number;
  /** Mbit/s over time (s). */
  down: [number, number][];
  up: [number, number][];
  pings: PingSample[];
}

/* ---------- arithmetic ---------- */

export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const i = (p / 100) * (sorted.length - 1), lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

export function latencyStats(samples: (number | null)[]): LatencyStats {
  const ok = samples.filter((x): x is number => x !== null && isFinite(x));
  const s = [...ok].sort((a, b) => a - b);
  let j = 0;
  for (let i = 1; i < ok.length; i++) j += Math.abs(ok[i] - ok[i - 1]);
  return { n: samples.length, median: percentile(s, 50), min: s[0] ?? NaN, max: s[s.length - 1] ?? NaN, jitter: ok.length > 1 ? j / (ok.length - 1) : NaN, lost: samples.length - ok.length };
}

/**
 * Speed from samples of the bytes received so far, [ms since start, total bytes]: rates over sliding
 * windows of `windowMs` that start after the warm-up, as Mbit/s; the 90th percentile and the mean.
 */
export function throughput(samples: [number, number][], warmupMs: number, windowMs = 1000): { p90: number; mean: number; rates: number[] } {
  const pts = samples.filter((s) => s[0] >= warmupMs);
  const rates: number[] = [];
  let j = 0;
  for (let i = 0; i < pts.length; i++) {
    while (j < i && pts[i][0] - pts[j + 1][0] >= windowMs) j++;
    const dt = pts[i][0] - pts[j][0];
    if (dt >= windowMs * 0.95) rates.push(((pts[i][1] - pts[j][1]) * 8) / (dt * 1000));
  }
  // Too short for a whole window: the rate over everything after the warm-up.
  if (!rates.length && pts.length > 1) {
    const dt = pts[pts.length - 1][0] - pts[0][0];
    if (dt > 0) rates.push(((pts[pts.length - 1][1] - pts[0][1]) * 8) / (dt * 1000));
  }
  const s = [...rates].sort((a, b) => a - b);
  const last = pts[pts.length - 1], first = pts[0];
  const mean = last && first && last[0] > first[0] ? ((last[1] - first[1]) * 8) / ((last[0] - first[0]) * 1000) : NaN;
  return { p90: rates.length ? percentile(s, 90) : NaN, mean, rates };
}

/** How much latency rises under load, as the letter grades people know from bufferbloat tests. */
export function bloatGrade(idleMs: number, loadedMs: number): { grade: string; addedMs: number } {
  const added = Math.max(0, loadedMs - idleMs);
  if (!isFinite(added)) return { grade: '-', addedMs: NaN };
  const grade = added < 5 ? 'A+' : added < 30 ? 'A' : added < 60 ? 'B' : added < 200 ? 'C' : added < 400 ? 'D' : 'F';
  return { grade, addedMs: added };
}

/* ---------- the test ---------- */

async function timedPing(t: SpeedTransport, timeoutMs: number, signal: AbortSignal): Promise<number | null> {
  const ac = new AbortController();
  const stop = () => ac.abort();
  signal.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, timeoutMs);
  try { return await t.ping(ac.signal); } catch { return null; } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); }
}

/** Run the whole test. Throws only when cancelled or when no byte could be moved at all. */
export async function measureSpeed(t: SpeedTransport, cfgIn: Partial<SpeedConfig>, onProgress: (p: Progress) => void, signal: AbortSignal, server = '', clock: Clock = realClock): Promise<SpeedResult> {
  const cfg = { ...DEFAULT_CONFIG, ...cfgIn };
  const t0 = clock.now();
  const pings: PingSample[] = [];
  const down: [number, number][] = [], up: [number, number][] = [];
  const total = cfg.pings * 120 + cfg.durationMs * (cfg.skipUpload ? 1 : 2);
  let spent = 0;
  const emit = (phase: Phase, extra: Partial<Progress> = {}) => onProgress({ phase, done: Math.min(1, spent / total), down, up, pings, ...extra });
  const check = () => { if (signal.aborted) throw new DOMException('The speed test was stopped.', 'AbortError'); };

  // Idle latency: one warm-up request (opens the connection), then the samples.
  emit('latency');
  await timedPing(t, cfg.pingTimeoutMs * 2, signal);
  const idle: (number | null)[] = [];
  for (let i = 0; i < cfg.pings; i++) {
    check();
    const ms = await timedPing(t, cfg.pingTimeoutMs, signal);
    idle.push(ms);
    pings.push({ t: (clock.now() - t0) / 1000, ms, phase: 'latency' });
    spent += 120;
    emit('latency', { pingMs: ms ?? undefined });
  }

  const transfer = async (dir: 'download' | 'upload', series: [number, number][]) => {
    const ac = new AbortController();
    const stopAll = () => ac.abort();
    signal.addEventListener('abort', stopAll, { once: true });
    const start = clock.now();
    let bytes = 0, errors = 0;
    const samples: [number, number][] = [[0, 0]];
    const loaded: (number | null)[] = [];
    const elapsed = () => clock.now() - start;
    const onBytes = (n: number) => { bytes += n; };
    const stream = async (k: number) => {
      // Ramp-up: stream k starts k × 250 ms in.
      await clock.sleep(k * 250, ac.signal);
      let chunk = 1_000_000;
      while (!ac.signal.aborted && elapsed() < cfg.durationMs) {
        const s = clock.now();
        try { await (dir === 'download' ? t.download(chunk, onBytes, ac.signal) : t.upload(chunk, onBytes, ac.signal)); }
        catch { if (ac.signal.aborted) break; errors++; await clock.sleep(200, ac.signal); continue; }
        if (clock.now() - s < 1500) chunk = Math.min(cfg.maxChunk, chunk * 2);
      }
    };
    const pinger = async () => {
      while (!ac.signal.aborted && elapsed() < cfg.durationMs) {
        const ms = await timedPing(t, cfg.pingTimeoutMs, ac.signal);
        if (ac.signal.aborted) break;
        loaded.push(ms);
        pings.push({ t: (clock.now() - t0) / 1000, ms, phase: dir });
        await clock.sleep(250, ac.signal);
      }
    };
    const sampler = async () => {
      let lastSpent = 0;
      while (elapsed() < cfg.durationMs && !ac.signal.aborted) {
        await clock.sleep(cfg.sampleMs, ac.signal);
        const e = elapsed();
        samples.push([e, bytes]);
        // The current speed: the last second (or less, early on).
        let k = samples.length - 1;
        while (k > 0 && e - samples[k - 1][0] <= 1000) k--;
        const dt = e - samples[k][0];
        const mbps = dt > 0 ? ((bytes - samples[k][1]) * 8) / (dt * 1000) : 0;
        series.push([Math.round(e) / 1000, Math.round(mbps * 100) / 100]);
        spent += Math.min(e, cfg.durationMs) - lastSpent;
        lastSpent = Math.min(e, cfg.durationMs);
        emit(dir, { mbps, pingMs: loaded[loaded.length - 1] ?? undefined });
      }
      ac.abort();
    };
    await Promise.all([sampler(), pinger(), ...Array.from({ length: cfg.streams }, (_, k) => stream(k))]);
    signal.removeEventListener('abort', stopAll);
    check();
    if (bytes === 0) throw new Error(`No data could be ${dir === 'download' ? 'downloaded from' : 'uploaded to'} the test server${errors ? ` (${errors} request${errors > 1 ? 's' : ''} failed)` : ''}. Check the server address, or that it allows requests from this page (CORS).`);
    const warmupMs = Math.min(cfg.durationMs * 0.5, Math.max(1000, cfg.durationMs * cfg.warmup));
    const tp = throughput(samples, cfg.durationMs >= 2000 ? warmupMs : cfg.durationMs * cfg.warmup);
    return { mbps: tp.p90, avg: tp.mean, bytes, loaded };
  };

  const d = await transfer('download', down);
  const u = cfg.skipUpload ? { mbps: NaN, avg: NaN, bytes: 0, loaded: [] as (number | null)[] } : await transfer('upload', up);
  spent = total;
  const all = [...idle, ...d.loaded, ...u.loaded];
  const result: SpeedResult = {
    at: new Date().toISOString(), server,
    downloadMbps: d.mbps, uploadMbps: u.mbps, downloadAvgMbps: d.avg, uploadAvgMbps: u.avg,
    idle: latencyStats(idle), loadedDown: latencyStats(d.loaded), loadedUp: latencyStats(u.loaded),
    lossPct: all.length ? (100 * all.filter((x) => x === null).length) / all.length : 0,
    bytesDown: d.bytes, bytesUp: u.bytes, streams: cfg.streams, durationMs: cfg.durationMs, down, up, pings,
  };
  emit('done');
  return result;
}

/* ---------- servers ---------- */

export interface SpeedServer { down: string; up: string; ping?: string; label: string }

/** Cloudflare's public speed test endpoints: they allow requests from any page (CORS), with no account. */
export const CLOUDFLARE: SpeedServer = {
  label: 'Cloudflare (speed.cloudflare.com)',
  down: 'https://speed.cloudflare.com/__down?bytes={bytes}',
  up: 'https://speed.cloudflare.com/__up',
  ping: 'https://speed.cloudflare.com/__down?bytes=0',
};

/**
 * Server processing time from a Server-Timing header, to take off a small request's time: the
 * largest `dur` (entries may nest, so they are not added up). 0 when there is none.
 */
export function serverTimingMs(header: string | null | undefined): number {
  let max = 0;
  for (const m of String(header ?? '').matchAll(/\bdur=([\d.]+)/g)) max = Math.max(max, Number(m[1]) || 0);
  return max;
}

/** A server's download address for a size: {bytes} replaced, or ?bytes= added. Also checks it is http(s). */
export function downUrl(template: string, bytes: number): string {
  const s = template.trim();
  if (!/^https?:\/\/[^\s]+$/i.test(s)) throw new Error('The test server address must start with http:// or https://.');
  if (s.includes('{bytes}')) return s.replace('{bytes}', String(bytes));
  return `${s}${s.includes('?') ? '&' : '?'}bytes=${bytes}`;
}

/** A tiny server anyone can run for their own tests: Node, no packages. */
export const SELF_HOST_NODE = `// speed-server.js: node speed-server.js, then use
//   download: http://<this machine>:8080/down?bytes={bytes}   upload: http://<this machine>:8080/up
const http = require('http');
const block = Buffer.alloc(1 << 20, 0x5a);
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Timing-Allow-Origin': '*', 'Cache-Control': 'no-store' };
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (url.pathname === '/up') { req.on('data', () => {}); req.on('end', () => { res.writeHead(200, cors); res.end(); }); return; }
  if (url.pathname !== '/down') { res.writeHead(404, cors); return res.end(); }
  let left = Math.min(Number(url.searchParams.get('bytes')) || 0, 1e9);
  res.writeHead(200, { ...cors, 'Content-Type': 'application/octet-stream', 'Content-Length': left });
  const pump = () => { while (left > 0) { const n = Math.min(left, block.length); left -= n; if (!res.write(n === block.length ? block : block.subarray(0, n))) return res.once('drain', pump); } res.end(); };
  pump();
}).listen(8080);`;

/* ---------- results ---------- */

export const fmtMbps = (v: number): string => (!isFinite(v) ? '-' : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const fmtLat = (v: number): string => (!isFinite(v) ? '-' : `${v < 10 ? v.toFixed(1) : v.toFixed(0)} ms`);

/** A plain-text summary to share. */
export function summaryText(r: SpeedResult): string {
  const loaded = Math.max(r.loadedDown.median || 0, r.loadedUp.median || 0);
  const b = bloatGrade(r.idle.median, loaded);
  return [
    `Internet Speed Test, ${new Date(r.at).toLocaleString()}`,
    `Download: ${fmtMbps(r.downloadMbps)} Mbit/s`,
    `Upload: ${fmtMbps(r.uploadMbps)} Mbit/s`,
    `Latency (idle): ${fmtLat(r.idle.median)}, jitter ${fmtLat(r.idle.jitter)}`,
    `Latency under load: download ${fmtLat(r.loadedDown.median)}, upload ${fmtLat(r.loadedUp.median)} (bufferbloat grade ${b.grade})`,
    `Failed or timed-out requests: ${r.lossPct.toFixed(1)} %`,
    `Server: ${r.server || 'unknown'}, ${r.streams} parallel streams`,
  ].join('\n');
}

const CSV_COLUMNS = ['Time', 'Server', 'Download (Mbit/s)', 'Upload (Mbit/s)', 'Idle latency (ms)', 'Idle jitter (ms)', 'Loaded latency, download (ms)', 'Loaded latency, upload (ms)', 'Bufferbloat grade', 'Failed requests (%)', 'Data downloaded (MB)', 'Data uploaded (MB)', 'Streams'];
const csvCell = (v: string | number) => { const s = typeof v === 'number' ? (isFinite(v) ? String(Math.round(v * 100) / 100) : '') : v; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function historyCsv(list: SpeedResult[]): string {
  const rows = list.map((r) => [r.at, r.server, r.downloadMbps, r.uploadMbps, r.idle.median, r.idle.jitter, r.loadedDown.median, r.loadedUp.median,
    bloatGrade(r.idle.median, Math.max(r.loadedDown.median || 0, r.loadedUp.median || 0)).grade, r.lossPct, r.bytesDown / 1e6, r.bytesUp / 1e6, r.streams]);
  return [CSV_COLUMNS, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
}

/** A result without its time series, for keeping a history. */
export const compact = (r: SpeedResult): SpeedResult => ({ ...r, down: [], up: [], pings: [] });

/* ---------- drawing (SVG strings, used by the screen and the extension's webview) ---------- */

const GAUGE_STEPS = [0, 5, 10, 25, 50, 100, 250, 500, 1000];
/** Position 0..1 on the gauge's scale for a speed: linear between the marks, so slow and fast links both move it. */
export function gaugePos(mbps: number, steps = GAUGE_STEPS): number {
  if (!(mbps > 0)) return 0;
  const top = steps[steps.length - 1];
  if (mbps >= top) return 1;
  const i = steps.findIndex((s) => s > mbps);
  return (i - 1 + (mbps - steps[i - 1]) / (steps[i] - steps[i - 1])) / (steps.length - 1);
}

/** A speedometer: a 240° arc, marks at 0, 5, 10 … 1000 Mbit/s, the speed in the middle. `color` fills the arc. */
export function gaugeSvg(mbps: number | undefined, label: string, color = '#257de0'): string {
  const cx = 120, cy = 120, r = 96, a0 = 150, sweep = 240;
  const pt = (deg: number, rr = r) => [cx + rr * Math.cos((deg * Math.PI) / 180), cy + rr * Math.sin((deg * Math.PI) / 180)];
  const arc = (from: number, to: number) => { const [x1, y1] = pt(from), [x2, y2] = pt(to); return `M${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(1)},${y2.toFixed(1)}`; };
  const p = gaugePos(mbps ?? 0);
  const marks = GAUGE_STEPS.map((s, i) => { const [x, y] = pt(a0 + (sweep * i) / (GAUGE_STEPS.length - 1), r - 22); return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="middle" font-size="10" fill="currentColor" opacity=".6">${s}</text>`; }).join('');
  const value = mbps === undefined || !isFinite(mbps) ? '–' : fmtMbps(mbps);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 210" width="100%" style="max-width:300px;font-family:system-ui,sans-serif" role="img" aria-label="${label}: ${value} Mbit/s">`
    + `<path d="${arc(a0, a0 + sweep)}" fill="none" stroke="currentColor" stroke-opacity=".12" stroke-width="14" stroke-linecap="round"/>`
    + (p > 0.002 ? `<path d="${arc(a0, a0 + sweep * p)}" fill="none" stroke="${color}" stroke-width="14" stroke-linecap="round"/>` : '')
    + marks
    + `<text x="${cx}" y="${cy + 6}" text-anchor="middle" font-size="40" font-weight="600" fill="currentColor">${value}</text>`
    + `<text x="${cx}" y="${cy + 28}" text-anchor="middle" font-size="12" fill="currentColor" opacity=".65">Mbit/s</text>`
    + `<text x="${cx}" y="${cy + 70}" text-anchor="middle" font-size="13" fill="currentColor" opacity=".8">${label}</text></svg>`;
}

/** Speed over time for download and upload, with the latency of the small requests on a second scale. */
export function speedChartSvg(r: Pick<SpeedResult, 'down' | 'up' | 'pings'>, colors = { down: '#257de0', up: '#f47230', ping: '#8a8a8a' }): string {
  const W = 640, H = 200, L = 44, R = 44, T = 14, B = 26;
  // Upload is drawn after download on one time axis.
  const dEnd = r.down.length ? r.down[r.down.length - 1][0] : 0;
  const upPts = r.up.map(([t, v]) => [dEnd + t, v] as [number, number]);
  const xs = [...r.down.map((p) => p[0]), ...upPts.map((p) => p[0]), 1];
  const x1 = Math.max(...xs);
  const y1 = Math.max(1, ...r.down.map((p) => p[1]), ...upPts.map((p) => p[1])) * 1.1;
  const loadedPings = r.pings.filter((p) => p.phase !== 'latency' && p.ms !== null);
  const pingStart = r.pings.find((p) => p.phase === 'download')?.t ?? 0;
  const lmax = Math.max(10, ...loadedPings.map((p) => p.ms as number)) * 1.1;
  const sx = (t: number) => L + (t / x1) * (W - L - R), sy = (v: number) => H - B - (v / y1) * (H - T - B), sl = (v: number) => H - B - (v / lmax) * (H - T - B);
  const line = (pts: [number, number][], c: string) => (pts.length ? `<path d="${pts.map(([t, v], i) => `${i ? 'L' : 'M'}${sx(t).toFixed(1)},${sy(v).toFixed(1)}`).join('')}" fill="none" stroke="${c}" stroke-width="2"/>` : '');
  // Ping times are on the test's clock; place them on the transfer axis.
  const dots = loadedPings.map((p) => `<circle cx="${sx(Math.max(0, p.t - pingStart)).toFixed(1)}" cy="${sl(p.ms as number).toFixed(1)}" r="2" fill="${colors.ping}"/>`).join('');
  const grid = [0.25, 0.5, 0.75, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${sy(y1 * f).toFixed(1)}" y2="${sy(y1 * f).toFixed(1)}" stroke="currentColor" stroke-opacity=".1"/><text x="${L - 4}" y="${(sy(y1 * f) + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="currentColor" opacity=".6">${fmtMbps(y1 * f)}</text><text x="${W - R + 4}" y="${(sl(lmax * f) + 4).toFixed(1)}" font-size="10" fill="currentColor" opacity=".6">${Math.round(lmax * f)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="font-family:system-ui,sans-serif" role="img" aria-label="Speed over time">${grid}`
    + `<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="currentColor" stroke-opacity=".3"/>`
    + `<text x="${L}" y="${H - 8}" font-size="10" fill="currentColor" opacity=".6">Mbit/s (lines), ms (dots: latency under load) over ${x1.toFixed(0)} s</text>`
    + `${dots}${line(r.down, colors.down)}${line(upPts, colors.up)}</svg>`;
}

/** The result card as a picture to share (a 2D canvas the caller makes: 800 × 420). */
export function drawSummary(ctx: CanvasRenderingContext2D, r: SpeedResult) {
  const W = 800, H = 420;
  ctx.fillStyle = '#16181d'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#f2f2f2'; ctx.font = '600 26px system-ui, sans-serif'; ctx.fillText('Internet Speed Test', 40, 56);
  ctx.fillStyle = '#9aa0a6'; ctx.font = '15px system-ui, sans-serif'; ctx.fillText(new Date(r.at).toLocaleString(), 40, 84);
  const big = (x: number, label: string, v: number, c: string) => {
    ctx.fillStyle = '#9aa0a6'; ctx.font = '16px system-ui, sans-serif'; ctx.fillText(label, x, 140);
    ctx.fillStyle = c; ctx.font = '600 64px system-ui, sans-serif'; ctx.fillText(fmtMbps(v), x, 205);
    ctx.fillStyle = '#9aa0a6'; ctx.font = '16px system-ui, sans-serif'; ctx.fillText('Mbit/s', x, 232);
  };
  big(40, 'Download', r.downloadMbps, '#5aa9ff'); big(420, 'Upload', r.uploadMbps, '#ff9a5a');
  const loaded = Math.max(r.loadedDown.median || 0, r.loadedUp.median || 0);
  const rows: [string, string][] = [['Latency (idle)', fmtLat(r.idle.median)], ['Jitter', fmtLat(r.idle.jitter)], ['Under load', fmtLat(loaded)], ['Bufferbloat', bloatGrade(r.idle.median, loaded).grade], ['Failed requests', `${r.lossPct.toFixed(1)} %`]];
  rows.forEach(([k, v], i) => {
    const x = 40 + (i % 5) * 150;
    ctx.fillStyle = '#9aa0a6'; ctx.font = '14px system-ui, sans-serif'; ctx.fillText(k, x, 300);
    ctx.fillStyle = '#f2f2f2'; ctx.font = '600 22px system-ui, sans-serif'; ctx.fillText(v, x, 330);
  });
  ctx.fillStyle = '#6b7178'; ctx.font = '13px system-ui, sans-serif'; ctx.fillText(`Server: ${r.server || 'unknown'} · ${r.streams} streams · Devvy`, 40, 390);
}
