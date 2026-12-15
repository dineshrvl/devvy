/**
 * Live statistics of a Test Plan run, JMeter style: one row per sampler and transaction (Summary and
 * Aggregate Report), time series (active threads, response time, throughput, errors), and a per-node
 * breakdown when the load runs on several machines. It reads k6's NDJSON lines as they arrive, from any
 * number of sources (one per node), and keeps only aggregates: a histogram per label, counters per second.
 * Memory does not grow with the number of requests; the raw lines stay on disk.
 */
import { Hist } from '../k6/results';

export interface LabelRow {
  label: string; kind: string; count: number; errors: number; errPct: number;
  avg: number; min: number; max: number; med: number; p90: number; p95: number; p99: number; std: number;
  /** Samples per second over the run so far. */
  rps: number; recvKBs: number; sentKBs: number; avgBytes: number;
}
export interface NodeRow { source: string; vus: number; count: number; errors: number; rps: number; avg: number; p95: number; lastSeen: number; status?: string; message?: string }
export interface ErrorRow { label: string; code: string; count: number }
export interface SeriesSet { t: number[]; vus: number[]; rps: number[]; errPct: number[]; avg: number[]; p95: number[]; labels: Record<string, { avg: (number | null)[]; rps: number[] }>;
  /** Step, journey and group timings over time (average per bucket), for the busiest ones. */
  steps?: Record<string, { avg: (number | null)[] }> }

export interface PlanTick {
  elapsed: number; vus: number; vusMax: number; count: number; errors: number; errPct: number; rps: number; avg: number; p95: number;
  rows: LabelRow[]; total: LabelRow; nodes: NodeRow[]; errorRows: ErrorRow[]; series: SeriesSet;
  /** Plain k6 scripts: check results. */
  checks?: { passes: number; fails: number };
}

interface Acc { kind: string; h: Hist; err: number; sumSq: number; recv: number; sent: number; first: number; last: number }
/**
 * A small fixed histogram for one time bucket (96 log buckets, ~10 % wide, 0.1 ms … 10^6 s): 384 bytes,
 * enough for a chart's p95 line. The per-label rows keep the fine histogram.
 */
export class MiniHist {
  static readonly K = Math.log(1.2);
  c = new Uint32Array(96);
  n = 0; sum = 0;
  add(v: number) { if (!Number.isFinite(v)) return; this.c[Math.max(0, Math.min(95, Math.floor(Math.log(Math.max(v, 0.1) / 0.1) / MiniHist.K)))]++; this.n++; this.sum += v; }
  merge(o: MiniHist) { for (let i = 0; i < 96; i++) this.c[i] += o.c[i]; this.n += o.n; this.sum += o.sum; }
  get avg() { return this.n ? this.sum / this.n : NaN; }
  pct(p: number) {
    if (!this.n) return NaN;
    const want = (p / 100) * this.n;
    let acc = 0;
    for (let i = 0; i < 96; i++) { acc += this.c[i]; if (acc >= want) return 0.1 * Math.exp((i + 0.5) * MiniHist.K); }
    return NaN;
  }
}

interface Sec { n: number; err: number; sum: number; h: MiniHist; vus: Map<string, number>; byLabel: Map<string, { n: number; sum: number }> }
interface Src { vus: number; vusMax: number; h: Hist; err: number; first: number; last: number; status?: string; message?: string }

const SAMPLE = 'dmeter_sample';
/** Request metrics of plain k6 scripts: they count in the totals, like a plan's samplers. */
const K6_REQUESTS: Record<string, string> = { http_req_duration: 'http', grpc_req_duration: 'grpc', ws_session_duration: 'ws' };
/** k6's own metrics that are not timings of a step (left out of the step rows). */
const K6_BUILTIN = /^(http_req_\w+|grpc_req_duration|ws_\w+|iteration_duration|group_duration|data_(received|sent)|vus(_max)?|iterations|checks|dropped_iterations|browser_\w+)$/;
/** Rows that are not requests (transactions, steps, groups, web vitals): shown, not added to the totals. */
const NOT_IN_TOTAL = new Set(['tx', 'step', 'group', 'vital']);
/** Bounds: labels beyond this share one row; per-label time series for the first labels only; time buckets. */
export const MAX_LABELS = 1000, MAX_SERIES_LABELS = 50, MAX_BUCKETS = 3600, MAX_ERROR_ROWS = 500;
const OTHER = '(other labels)';
const newAcc = (kind: string): Acc => ({ kind, h: new Hist(), err: 0, sumSq: 0, recv: 0, sent: 0, first: Infinity, last: -Infinity });

export class PlanStats {
  private t0 = NaN;
  private tEnd = 0;
  private labels = new Map<string, Acc>();
  private total = newAcc('all');
  private secs = new Map<number, Sec>();
  /** Seconds per time bucket: 1, doubled whenever there would be more than MAX_BUCKETS buckets. */
  private width = 1;
  private sources = new Map<string, Src>();
  private offsets = new Map<string, number>();
  private errs = new Map<string, ErrorRow>();
  private partial = new Map<string, string>();
  private vusMax = 0;
  private trends = new Set<string>();
  /** Check results of plain k6 scripts. */
  checks = { passes: 0, fails: 0 };
  lines = 0; bad = 0;
  /**
   * 'plan': the metrics a generated Test Plan script emits (dmeter_sample). 'k6': any k6 script: requests
   * (http, grpc, ws), groups, custom Trend metrics (step timings) and browser web vitals.
   */
  constructor(public mode: 'plan' | 'k6' = 'plan') {}

  /** A node's clock is ahead of ours by `ms`: its timestamps are moved back by that much. */
  setClockOffset(source: string, ms: number) { this.offsets.set(source, ms); }
  setSourceStatus(source: string, status: string, message?: string) { const s = this.src(source); s.status = status; s.message = message; }

  /** Feed a chunk of NDJSON from a source (lines may be split between chunks). */
  push(chunk: string, source = 'local') {
    const text = (this.partial.get(source) ?? '') + chunk;
    const parts = text.split('\n');
    this.partial.set(source, parts.pop() ?? '');
    for (const l of parts) this.line(l, source);
  }
  end(source = 'local') { const rest = this.partial.get(source); if (rest?.trim()) this.line(rest, source); this.partial.delete(source); }

  private src(source: string): Src {
    let s = this.sources.get(source);
    if (!s) this.sources.set(source, (s = { vus: 0, vusMax: 0, h: new Hist(), err: 0, first: Infinity, last: -Infinity }));
    return s;
  }

  private sec(t: number): Sec {
    let k = Math.max(0, Math.floor((t - this.t0) / 1000 / this.width));
    let b = this.secs.get(k);
    if (!b) {
      if (this.secs.size >= MAX_BUCKETS) { this.coarsen(); k = Math.max(0, Math.floor((t - this.t0) / 1000 / this.width)); b = this.secs.get(k); }
      if (!b) this.secs.set(k, (b = { n: 0, err: 0, sum: 0, h: new MiniHist(), vus: new Map(), byLabel: new Map() }));
    }
    return b;
  }

  /** Twice as wide buckets: pairs merged, so the series keeps a fixed size however long the run. */
  private coarsen() {
    const next = new Map<number, Sec>();
    for (const [k, b] of [...this.secs].sort((x, y) => x[0] - y[0])) {
      const nk = Math.floor(k / 2);
      const a = next.get(nk);
      if (!a) { next.set(nk, b); continue; }
      a.n += b.n; a.err += b.err; a.sum += b.sum; a.h.merge(b.h);
      for (const [s, v] of b.vus) a.vus.set(s, Math.max(a.vus.get(s) ?? 0, v));
      for (const [l, x] of b.byLabel) { const p = a.byLabel.get(l) ?? { n: 0, sum: 0 }; p.n += x.n; p.sum += x.sum; a.byLabel.set(l, p); }
    }
    this.secs = next;
    this.width *= 2;
  }
  get bucketSeconds() { return this.width; }
  get bucketCount() { return this.secs.size; }
  get labelCount() { return this.labels.size; }

  line(l: string, source = 'local') {
    const s = l.trim();
    if (!s || s[0] !== '{') return;
    let o: { type?: string; metric?: string; data?: { time?: string; value?: number; tags?: Record<string, string> } };
    try { o = JSON.parse(s); } catch { this.bad++; return; }
    if (o.type === 'Metric') { const d = o.data as { type?: string } | undefined; if (d?.type === 'trend' && o.metric) this.trends.add(o.metric); return; }
    if (o.type !== 'Point' || !o.data) return;
    this.lines++;
    const m = o.metric ?? '';
    const t = Date.parse(o.data.time ?? '') - (this.offsets.get(source) ?? 0);
    if (!Number.isFinite(t)) return;
    const v = Number(o.data.value) || 0, tags: Record<string, string> = { ...(o.data.tags ?? {}) };
    let label: string;
    if (this.mode === 'k6') {
      if (m === 'checks') { if (v) this.checks.passes++; else this.checks.fails++; return; }
      if (m === 'data_received' || m === 'data_sent') { if (m === 'data_received') this.total.recv += v; else this.total.sent += v; return; }
      if (m === 'vus') { /* below */ }
      else if (m === SAMPLE) { /* a Test Plan's sample (assertions included): counted as it is */ }
      else if (m.startsWith('dmeter_bytes_')) return;
      else if (K6_REQUESTS[m] && (tags.dmeter === 'plan' || tags.dmeter === 'poll' || (m === 'grpc_req_duration' && !tags.url && !tags.method && !tags.name))) return; // a plan's dmeter_sample counts instead; long polls are not requests, nor k6's reflection call when a user connects (it has no method, url or name)
      else if (K6_REQUESTS[m]) {
        tags.proto = K6_REQUESTS[m];
        tags.ok = m === 'grpc_req_duration' ? String(tags.status === '0' || tags.status === 'OK') : String(tags.expected_response !== 'false' && !(Number(tags.status) >= 400) && tags.status !== '0');
        if (m === 'ws_session_duration') tags.ok = String(!(Number(tags.status) >= 400) && tags.status !== '0');
        if (tags.ok === 'false') tags.code = Number(tags.status) >= 100 ? `HTTP ${tags.status}` : tags.error ? String(tags.error).slice(0, 60) : tags.error_code || 'error';
        tags.name ??= tags.url ?? '(unnamed)';
      } else if (m === 'dmeter_call') { tags.proto ||= 'call'; tags.ok = tags.ok === 'false' ? 'false' : 'true'; if (tags.ok === 'false') tags.code ||= 'error'; tags.name ??= '(unnamed)'; }
      else if (m === 'group_duration') { tags.proto = 'group'; tags.name = `group ${tags.group ?? ''}`.trim(); tags.ok = 'true'; }
      else if (m.startsWith('browser_web_vital_')) { tags.proto = 'vital'; tags.name = `${m.slice(18).toUpperCase()} ${tags.url ?? ''}`.trim(); tags.ok = String(tags.rating !== 'poor'); if (tags.ok === 'false') tags.code = 'poor'; }
      else if (this.trends.has(m) && !K6_BUILTIN.test(m)) { tags.proto = 'step'; tags.name = tags.name || tags.step ? `${m}: ${tags.name ?? tags.step}` : m; tags.ok = tags.ok === 'false' ? 'false' : 'true'; if (tags.ok === 'false') tags.code ||= 'step failed'; }
      else return;
    } else if (m !== SAMPLE && m !== 'vus' && m !== 'dmeter_bytes_received' && m !== 'dmeter_bytes_sent') return;
    if (!Number.isFinite(this.t0)) this.t0 = t;
    if (t > this.tEnd) this.tEnd = t;
    const src = this.src(source);
    if (m === 'vus') {
      src.vus = v; if (v > src.vusMax) src.vusMax = v;
      const b = this.sec(t);
      b.vus.set(source, Math.max(b.vus.get(source) ?? 0, v));
      let sum = 0;
      for (const x of this.sources.values()) sum += x.vus;
      if (sum > this.vusMax) this.vusMax = sum;
      return;
    }
    label = tags.name ?? '(unnamed)';
    if (!this.labels.has(label) && this.labels.size >= MAX_LABELS) label = OTHER;
    let a = this.labels.get(label);
    if (this.mode === 'plan' && m !== SAMPLE) {
      if (!a) this.labels.set(label, (a = newAcc('')));
      if (m === 'dmeter_bytes_received') { a.recv += v; this.total.recv += v; } else { a.sent += v; this.total.sent += v; }
      return;
    }
    if (!a) this.labels.set(label, (a = newAcc(tags.proto ?? '')));
    if (!a.kind) a.kind = tags.proto ?? '';
    const failed = tags.ok === 'false';
    const inTotal = !NOT_IN_TOTAL.has(tags.proto ?? '');
    for (const x of inTotal ? [a, this.total] : [a]) {
      x.h.add(v); x.sumSq += v * v; if (failed) x.err++;
      if (t < x.first) x.first = t;
      if (t > x.last) x.last = t;
    }
    if (!inTotal && (tags.proto === 'step' || tags.proto === 'group' || tags.proto === 'tx')) {
      const b = this.sec(t);
      const bl = b.byLabel.get(label) ?? (b.byLabel.size < MAX_SERIES_LABELS ? { n: 0, sum: 0 } : undefined);
      if (bl) { bl.n++; bl.sum += v; b.byLabel.set(label, bl); }
    }
    if (inTotal) {
      src.h.add(v); if (failed) src.err++;
      if (t < src.first) src.first = t;
      if (t > src.last) src.last = t;
      const b = this.sec(t);
      b.n++; b.sum += v; b.h.add(v); if (failed) b.err++;
      const bl = b.byLabel.get(label) ?? (b.byLabel.size < MAX_SERIES_LABELS ? { n: 0, sum: 0 } : undefined);
      if (bl) { bl.n++; bl.sum += v; b.byLabel.set(label, bl); }
    }
    if (failed && (this.mode === 'plan' || inTotal || tags.proto === 'vital')) {
      const code = tags.code ?? 'error';
      const k = `${label}\u0000${code}`;
      const e = this.errs.get(k) ?? (this.errs.size < MAX_ERROR_ROWS ? { label, code, count: 0 } : this.errs.get(`${OTHER}\u0000other`) ?? { label: OTHER, code: 'other', count: 0 });
      e.count++; this.errs.set(e.label === OTHER && e.code === 'other' ? `${OTHER}\u0000other` : k, e);
    }
  }

  elapsed() { return Number.isFinite(this.t0) ? Math.max(0, (this.tEnd - this.t0) / 1000) : 0; }

  private row(label: string, a: Acc): LabelRow {
    const n = a.h.n, secs = Math.max(1, (a.last - a.first) / 1000 || this.elapsed() || 1);
    const avg = a.h.avg;
    const std = n ? Math.sqrt(Math.max(0, a.sumSq / n - avg * avg)) : NaN;
    return {
      label, kind: a.kind, count: n, errors: a.err, errPct: n ? (100 * a.err) / n : 0, avg, min: n ? a.h.min : NaN, max: n ? a.h.max : NaN,
      med: a.h.pct(50), p90: a.h.pct(90), p95: a.h.pct(95), p99: a.h.pct(99), std, rps: n / secs, recvKBs: a.recv / 1024 / secs, sentKBs: a.sent / 1024 / secs, avgBytes: n ? a.recv / n : 0,
    };
  }

  rows(): LabelRow[] { return [...this.labels].filter(([, a]) => a.h.n).map(([l, a]) => this.row(l, a)); }

  /** Time series with at most `max` points; per-label series for the busiest `topLabels` labels. */
  series(max = 300, topLabels = 8): SeriesSet {
    const out: SeriesSet = { t: [], vus: [], rps: [], errPct: [], avg: [], p95: [], labels: {} };
    if (!this.secs.size) return out;
    const last = Math.max(...this.secs.keys());
    const step = Math.max(1, Math.ceil((last + 1) / max)), w = this.width;
    const top = [...this.labels].filter(([, a]) => !NOT_IN_TOTAL.has(a.kind) && a.h.n).sort((x, y) => y[1].h.n - x[1].h.n).slice(0, topLabels).map(([l]) => l);
    for (const l of top) out.labels[l] = { avg: [], rps: [] };
    const stepTop = [...this.labels].filter(([l, a]) => (a.kind === 'step' || a.kind === 'group' || a.kind === 'tx') && a.h.n && !l.startsWith('result: ')).sort((x, y) => y[1].h.n - x[1].h.n).slice(0, topLabels).map(([l]) => l);
    if (stepTop.length) out.steps = Object.fromEntries(stepTop.map((l) => [l, { avg: [] as (number | null)[] }]));
    const lastVus = new Map<string, number>();
    for (let s = 0; s <= last; s += step) {
      const h = new MiniHist();
      let n = 0, err = 0, vus = 0;
      const per = new Map<string, { n: number; sum: number }>();
      for (let i = s; i < s + step && i <= last; i++) {
        const b = this.secs.get(i);
        if (!b) continue;
        n += b.n; err += b.err; h.merge(b.h);
        for (const [src, v] of b.vus) lastVus.set(src, v);
        for (const [l, x] of b.byLabel) { const p = per.get(l) ?? { n: 0, sum: 0 }; p.n += x.n; p.sum += x.sum; per.set(l, p); }
      }
      for (const v of lastVus.values()) vus += v;
      out.t.push(s * w); out.vus.push(vus); out.rps.push(n / step / w); out.errPct.push(n ? (100 * err) / n : 0);
      out.avg.push(h.n ? h.avg : NaN); out.p95.push(h.n ? h.pct(95) : NaN);
      for (const l of stepTop) { const p = per.get(l); out.steps![l].avg.push(p?.n ? p.sum / p.n : null); }
      for (const l of top) { const p = per.get(l); out.labels[l].avg.push(p?.n ? p.sum / p.n : null); out.labels[l].rps.push((p?.n ?? 0) / step / w); }
    }
    return out;
  }

  nodes(): NodeRow[] {
    return [...this.sources].map(([source, s]) => ({
      source, vus: s.vus, count: s.h.n, errors: s.err, rps: s.h.n / Math.max(1, (s.last - s.first) / 1000 || 1), avg: s.h.avg, p95: s.h.pct(95),
      lastSeen: Number.isFinite(s.last) ? s.last : 0, status: s.status, message: s.message,
    }));
  }

  tick(): PlanTick {
    const total = this.row('TOTAL', this.total);
    let vus = 0;
    for (const s of this.sources.values()) vus += s.vus;
    return {
      elapsed: this.elapsed(), vus, vusMax: this.vusMax, count: total.count, errors: total.errors, errPct: total.errPct, rps: total.rps, avg: total.avg, p95: total.p95,
      rows: this.rows(), total, nodes: this.nodes(), errorRows: [...this.errs.values()].sort((a, b) => b.count - a.count).slice(0, 100), series: this.series(),
      ...(this.mode === 'k6' ? { checks: { ...this.checks } } : {}),
    };
  }
}
