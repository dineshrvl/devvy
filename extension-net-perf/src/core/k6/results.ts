/**
 * k6 results: the NDJSON stream (`--out json=`) read line by line while the test runs, aggregated into a
 * live view and, at the end, into a compact run record (summary, endpoints, status codes, errors, checks,
 * thresholds and a downsampled time series). The raw NDJSON is not kept, so history stays small and fast.
 */

/* ---------- a log-bucketed histogram: percentiles within about 1 %, constant memory ---------- */

const G = Math.log(1.01);

export class Hist {
  private b = new Map<number, number>();
  n = 0; sum = 0; min = Infinity; max = -Infinity;
  add(v: number) {
    if (!isFinite(v)) return;
    const k = v <= 0.001 ? -1e9 : Math.round(Math.log(v) / G);
    this.b.set(k, (this.b.get(k) ?? 0) + 1);
    this.n++; this.sum += v;
    if (v < this.min) this.min = v;
    if (v > this.max) this.max = v;
  }
  merge(o: Hist) {
    for (const [k, c] of o.b) this.b.set(k, (this.b.get(k) ?? 0) + c);
    this.n += o.n; this.sum += o.sum; this.min = Math.min(this.min, o.min); this.max = Math.max(this.max, o.max);
  }
  pct(p: number): number {
    if (!this.n) return NaN;
    if (p >= 100) return this.max;
    if (p <= 0) return this.min;
    const want = (p / 100) * this.n;
    let acc = 0;
    for (const k of [...this.b.keys()].sort((a, b) => a - b)) {
      acc += this.b.get(k)!;
      if (acc >= want) return Math.min(this.max, Math.max(this.min, k === -1e9 ? 0 : Math.exp(k * G)));
    }
    return this.max;
  }
  get avg() { return this.n ? this.sum / this.n : NaN; }
  summary(): TrendValues {
    return { avg: this.avg, min: this.n ? this.min : NaN, med: this.pct(50), max: this.n ? this.max : NaN, 'p(90)': this.pct(90), 'p(95)': this.pct(95), 'p(99)': this.pct(99), count: this.n };
  }
}

export type TrendValues = { avg: number; min: number; med: number; max: number; 'p(90)': number; 'p(95)': number; 'p(99)': number; count?: number };

/* ---------- records ---------- */

export type MetricType = 'trend' | 'counter' | 'rate' | 'gauge';
export interface MetricSummary { type: MetricType; contains?: string; values: Record<string, number> }
export interface ThresholdResult { metric: string; expr: string; ok: boolean | null }
export interface CheckResult { name: string; passes: number; fails: number }
export interface EndpointRow { key: string; name: string; method: string; proto: string; count: number; failed: number; avg: number; min: number; med: number; p90: number; p95: number; p99: number; max: number; rps: number; statuses: Record<string, number> }
export interface ErrorGroup { message: string; count: number; endpoint: string }
export interface SeriesPoint { t: number; vus: number; rps: number; errRate: number; avg: number; p50: number; p90: number; p95: number; p99: number; max: number; sent: number; received: number; iterations: number; checks: number }
export type RunStatus = 'queued' | 'running' | 'passed' | 'failed' | 'stopped' | 'error' | 'cancelled';

export interface RunRecord {
  id: string;
  at: string;
  finishedAt?: string;
  name: string;
  testId?: string;
  collectionId?: string;
  scenario?: string;
  environment?: string;
  script?: string;
  k6Version?: string;
  source: 'local' | 'ci' | 'import';
  status: RunStatus;
  exitCode?: number | null;
  durationSec: number;
  tags: string[];
  notes: string;
  hosts?: string[];
  metrics: Record<string, MetricSummary>;
  thresholds: ThresholdResult[];
  checks: CheckResult[];
  endpoints: EndpointRow[];
  statusCodes: Record<string, number>;
  errors: ErrorGroup[];
  series: SeriesPoint[];
  /** The main latency metric (http_req_duration, grpc_req_duration, ws_connecting or iteration_duration). */
  latencyMetric: string;
  log?: string;
}

/** The headline numbers of a run, kept in the run index for lists, sparklines and regressions. */
export interface RunHeadline { p50: number; p95: number; p99: number; avg: number; max: number; errRate: number; rps: number; checksRate: number; requests: number; iterations: number; vusMax: number }

export interface RunIndexEntry extends RunHeadline {
  id: string; at: string; name: string; testId?: string; collectionId?: string; scenario?: string; environment?: string;
  status: RunStatus; durationSec: number; tags: string[]; source: RunRecord['source']; thresholdsFailed: number;
}

/* ---------- the stream ---------- */

interface Bucket { reqs: number; failed: number; lat: Hist; vus: number; iterations: number; sent: number; received: number; checksPass: number; checksAll: number }
interface Ep { name: string; method: string; proto: string; lat: Hist; failed: number; statuses: Record<string, number> }

const REQ_METRICS: Record<string, string> = { http_req_duration: 'http', grpc_req_duration: 'grpc', ws_connecting: 'ws' };

export interface LiveSnapshot {
  elapsed: number; vus: number; vusMax: number; requests: number; failed: number; rps: number; errRate: number; iterations: number;
  checksPass: number; checksAll: number; sent: number; received: number;
  latency: TrendValues; latencyMetric: string;
  phases: Record<string, TrendValues>;
  series: SeriesPoint[];
  endpoints: EndpointRow[];
  statusCodes: Record<string, number>;
}

export class Aggregator {
  private partial = '';
  private t0 = NaN;
  private tLast = 0;
  private buckets = new Map<number, Bucket>();
  private trends = new Map<string, Hist>();
  private counters = new Map<string, number>();
  private rates = new Map<string, { p: number; n: number }>();
  private gauges = new Map<string, { v: number; min: number; max: number }>();
  private types = new Map<string, { type: MetricType; contains?: string; thresholds: string[] }>();
  private eps = new Map<string, Ep>();
  private statuses: Record<string, number> = {};
  private errs = new Map<string, ErrorGroup>();
  private checks = new Map<string, CheckResult>();
  private vus = 0; private vusMax = 0;
  lines = 0; bad = 0;

  /** Feed a chunk of the NDJSON file (any size, lines may be split between chunks). */
  push(chunk: string) {
    const text = this.partial + chunk;
    const parts = text.split('\n');
    this.partial = parts.pop() ?? '';
    for (const l of parts) this.line(l);
  }
  end() { if (this.partial.trim()) this.line(this.partial); this.partial = ''; }

  line(l: string) {
    const s = l.trim();
    if (!s) return;
    let o: { type?: string; metric?: string; data?: { name?: string; type?: MetricType; contains?: string; thresholds?: string[]; time?: string; value?: number; tags?: Record<string, string> } };
    try { o = JSON.parse(s); } catch { this.bad++; return; }
    this.lines++;
    if (o.type === 'Metric' && o.data?.name) { this.types.set(o.data.name, { type: o.data.type ?? 'trend', contains: o.data.contains, thresholds: o.data.thresholds ?? [] }); return; }
    if (o.type !== 'Point' || !o.metric || !o.data) return;
    const m = o.metric, v = Number(o.data.value), tags = o.data.tags ?? {};
    const t = Date.parse(o.data.time ?? '');
    if (!isFinite(t)) return;
    if (!isFinite(this.t0)) this.t0 = t;
    if (t > this.tLast) this.tLast = t;
    const sec = Math.max(0, Math.floor((t - this.t0) / 1000));
    let b = this.buckets.get(sec);
    if (!b) { b = { reqs: 0, failed: 0, lat: new Hist(), vus: this.vus, iterations: 0, sent: 0, received: 0, checksPass: 0, checksAll: 0 }; this.buckets.set(sec, b); }
    const type = this.types.get(m)?.type ?? (m.endsWith('_duration') ? 'trend' : 'counter');
    if (type === 'trend') { let h = this.trends.get(m); if (!h) this.trends.set(m, (h = new Hist())); h.add(v); }
    else if (type === 'counter') this.counters.set(m, (this.counters.get(m) ?? 0) + v);
    else if (type === 'rate') { const r = this.rates.get(m) ?? { p: 0, n: 0 }; r.n++; if (v) r.p++; this.rates.set(m, r); }
    else { const g = this.gauges.get(m) ?? { v, min: v, max: v }; g.v = v; g.min = Math.min(g.min, v); g.max = Math.max(g.max, v); this.gauges.set(m, g); }

    switch (m) {
      case 'vus': this.vus = v; b.vus = Math.max(b.vus, v); if (v > this.vusMax) this.vusMax = v; break;
      case 'vus_max': break;
      case 'iterations': b.iterations += v; break;
      case 'data_sent': b.sent += v; break;
      case 'data_received': b.received += v; break;
      case 'checks': {
        b.checksAll++; if (v) b.checksPass++;
        const name = tags.check ?? '(check)';
        const c = this.checks.get(name) ?? { name, passes: 0, fails: 0 };
        if (v) c.passes++; else c.fails++;
        this.checks.set(name, c);
        break;
      }
      case 'http_req_failed': if (v) b.failed++; break;
    }
    const proto = REQ_METRICS[m];
    if (proto) {
      // One request: count it, its latency, its endpoint, its status.
      b.reqs++; b.lat.add(v);
      const status = tags.status ?? '';
      const failed = proto === 'grpc' ? status !== '0' && status !== '' : proto === 'ws' ? !!tags.error : tags.expected_response === 'false';
      if (proto !== 'http' && failed) b.failed++;
      const name = tags.name ?? tags.url ?? '(unnamed)';
      const method = tags.method ?? (proto === 'grpc' ? 'gRPC' : proto === 'ws' ? 'WS' : '');
      const key = `${proto} ${method} ${name}`;
      let e = this.eps.get(key);
      if (!e) this.eps.set(key, (e = { name, method, proto, lat: new Hist(), failed: 0, statuses: {} }));
      e.lat.add(v);
      if (failed) e.failed++;
      const sk = proto === 'grpc' ? `gRPC ${status || '?'}` : proto === 'ws' ? `WS ${status || '?'}` : status || '0';
      e.statuses[sk] = (e.statuses[sk] ?? 0) + 1;
      this.statuses[sk] = (this.statuses[sk] ?? 0) + 1;
      if (failed) {
        const msg = tags.error ? `${tags.error_code ? `[${tags.error_code}] ` : ''}${tags.error}` : proto === 'http' ? `HTTP ${status}` : `${proto} status ${status}`;
        const g = this.errs.get(msg) ?? { message: msg, count: 0, endpoint: name };
        g.count++;
        this.errs.set(msg, g);
      }
    }
  }

  get latencyMetric(): string {
    for (const m of ['http_req_duration', 'grpc_req_duration', 'ws_connecting', 'iteration_duration']) if (this.trends.has(m)) return m;
    return 'http_req_duration';
  }

  elapsed(): number { return isFinite(this.t0) ? (this.tLast - this.t0) / 1000 : 0; }

  /** The time series, merged so there are at most `max` points. */
  series(max = 300): SeriesPoint[] {
    if (!this.buckets.size) return [];
    const last = Math.max(...this.buckets.keys());
    const step = Math.max(1, Math.ceil((last + 1) / max));
    const out: SeriesPoint[] = [];
    for (let s = 0; s <= last; s += step) {
      const lat = new Hist();
      let reqs = 0, failed = 0, vus = 0, it = 0, sent = 0, rec = 0, cp = 0, ca = 0, n = 0;
      for (let i = s; i < s + step && i <= last; i++) {
        const b = this.buckets.get(i);
        n++;
        if (!b) continue;
        lat.merge(b.lat); reqs += b.reqs; failed += b.failed; vus = Math.max(vus, b.vus); it += b.iterations; sent += b.sent; rec += b.received; cp += b.checksPass; ca += b.checksAll;
      }
      out.push({ t: s, vus, rps: reqs / n, errRate: reqs ? failed / reqs : 0, avg: lat.avg, p50: lat.pct(50), p90: lat.pct(90), p95: lat.pct(95), p99: lat.pct(99), max: lat.n ? lat.max : NaN, sent: sent / n, received: rec / n, iterations: it / n, checks: ca ? cp / ca : NaN });
    }
    return out;
  }

  endpoints(): EndpointRow[] {
    const dur = Math.max(1, this.elapsed());
    return [...this.eps].map(([key, e]) => {
      const s = e.lat.summary();
      return { key, name: e.name, method: e.method, proto: e.proto, count: e.lat.n, failed: e.failed, avg: s.avg, min: s.min, med: s.med, p90: s['p(90)'], p95: s['p(95)'], p99: s['p(99)'], max: s.max, rps: e.lat.n / dur, statuses: e.statuses };
    }).sort((a, b) => b.count - a.count);
  }

  snapshot(): LiveSnapshot {
    const reqs = [...this.buckets.values()].reduce((a, b) => a + b.reqs, 0);
    const failed = [...this.buckets.values()].reduce((a, b) => a + b.failed, 0);
    const cp = [...this.checks.values()].reduce((a, c) => a + c.passes, 0), ca = [...this.checks.values()].reduce((a, c) => a + c.passes + c.fails, 0);
    const el = this.elapsed();
    const lm = this.latencyMetric;
    const phases: Record<string, TrendValues> = {};
    for (const [m, h] of this.trends) phases[m] = h.summary();
    return {
      elapsed: el, vus: this.vus, vusMax: this.vusMax, requests: reqs, failed, rps: reqs / Math.max(1, el), errRate: reqs ? failed / reqs : 0,
      iterations: this.counters.get('iterations') ?? 0, checksPass: cp, checksAll: ca, sent: this.counters.get('data_sent') ?? 0, received: this.counters.get('data_received') ?? 0,
      latency: (this.trends.get(lm) ?? new Hist()).summary(), latencyMetric: lm, phases, series: this.series(), endpoints: this.endpoints(), statusCodes: { ...this.statuses },
    };
  }

  /** Metric summaries from the stream (used when there is no --summary-export file, e.g. the run was killed). */
  metrics(): Record<string, MetricSummary> {
    const out: Record<string, MetricSummary> = {};
    const dur = Math.max(1, this.elapsed());
    for (const [m, h] of this.trends) out[m] = { type: 'trend', contains: this.types.get(m)?.contains, values: { ...h.summary() } as unknown as Record<string, number> };
    for (const [m, c] of this.counters) out[m] = { type: 'counter', contains: this.types.get(m)?.contains, values: { count: c, rate: c / dur } };
    for (const [m, r] of this.rates) out[m] = { type: 'rate', values: { rate: r.n ? r.p / r.n : 0, passes: r.p, fails: r.n - r.p } };
    for (const [m, g] of this.gauges) out[m] = { type: 'gauge', values: { value: g.v, min: g.min, max: g.max } };
    return out;
  }

  thresholdsDeclared(): { metric: string; expr: string }[] {
    return [...this.types].flatMap(([metric, t]) => t.thresholds.map((expr) => ({ metric, expr })));
  }

  /** The finished run's record parts. */
  finish(summaryExport?: unknown): Pick<RunRecord, 'metrics' | 'thresholds' | 'checks' | 'endpoints' | 'statusCodes' | 'errors' | 'series' | 'latencyMetric' | 'durationSec'> {
    this.end();
    const fromExport = summaryExport ? parseSummaryExport(summaryExport) : null;
    const metrics = { ...this.metrics(), ...(fromExport?.metrics ?? {}) };
    const thresholds = fromExport?.thresholds.length ? fromExport.thresholds : this.thresholdsDeclared().map((t) => ({ ...t, ok: null }));
    const checks = fromExport?.checks.length ? fromExport.checks : [...this.checks.values()];
    return {
      metrics, thresholds, checks, endpoints: this.endpoints(), statusCodes: { ...this.statuses },
      errors: [...this.errs.values()].sort((a, b) => b.count - a.count).slice(0, 50),
      series: this.series(), latencyMetric: this.trends.size ? this.latencyMetric : latencyMetricOf(metrics), durationSec: Math.round(this.elapsed() * 10) / 10,
    };
  }
}

/* ---------- the --summary-export file ---------- */

type ExportMetric = Record<string, number | Record<string, boolean>>;

/** Read k6's --summary-export JSON: metric values, thresholds (in the file, true means crossed), checks by group. */
export function parseSummaryExport(raw: unknown): { metrics: Record<string, MetricSummary>; thresholds: ThresholdResult[]; checks: CheckResult[] } {
  const j = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { metrics?: Record<string, ExportMetric>; root_group?: Group };
  const metrics: Record<string, MetricSummary> = {};
  const thresholds: ThresholdResult[] = [];
  for (const [name, m] of Object.entries(j.metrics ?? {})) {
    const values: Record<string, number> = {};
    for (const [k, v] of Object.entries(m)) if (typeof v === 'number') values[k] = v;
    const type: MetricType = 'passes' in values ? 'rate' : 'count' in values ? 'counter' : 'avg' in values || 'med' in values ? 'trend' : 'gauge';
    if (type === 'rate') values.rate = values.value;
    metrics[name] = { type, values };
    const th = m.thresholds;
    if (th && typeof th === 'object') for (const [expr, crossed] of Object.entries(th)) thresholds.push({ metric: name, expr, ok: !crossed });
  }
  const checks: CheckResult[] = [];
  const walk = (g: Group | undefined, prefix: string) => {
    if (!g) return;
    for (const c of Object.values(g.checks ?? {})) checks.push({ name: prefix ? `${prefix} › ${c.name}` : c.name, passes: c.passes, fails: c.fails });
    for (const sub of Object.values(g.groups ?? {})) walk(sub, prefix ? `${prefix} › ${sub.name}` : sub.name);
  };
  walk(j.root_group, '');
  return { metrics, thresholds, checks };
}
interface Group { name: string; groups?: Record<string, Group>; checks?: Record<string, { name: string; passes: number; fails: number }> }

export function latencyMetricOf(metrics: Record<string, MetricSummary>): string {
  for (const m of ['http_req_duration', 'grpc_req_duration', 'ws_connecting', 'iteration_duration']) if (metrics[m]) return m;
  return 'http_req_duration';
}

/** The headline numbers from a record. */
export function headline(r: Pick<RunRecord, 'metrics' | 'latencyMetric' | 'durationSec' | 'series' | 'endpoints'>): RunHeadline {
  const lat = r.metrics[r.latencyMetric]?.values ?? {};
  const reqMetric = r.latencyMetric === 'grpc_req_duration' ? 'grpc_reqs' : r.latencyMetric === 'ws_connecting' ? 'ws_sessions' : 'http_reqs';
  const requests = r.metrics[reqMetric]?.values.count ?? r.endpoints.reduce((a, e) => a + e.count, 0);
  const failedRate = r.metrics.http_req_failed?.values.rate;
  const epFailed = r.endpoints.reduce((a, e) => a + e.failed, 0);
  return {
    p50: lat.med ?? NaN, p95: lat['p(95)'] ?? NaN, p99: lat['p(99)'] ?? NaN, avg: lat.avg ?? NaN, max: lat.max ?? NaN,
    errRate: r.latencyMetric === 'http_req_duration' && failedRate !== undefined ? failedRate : requests ? epFailed / requests : 0,
    rps: r.metrics[reqMetric]?.values.rate ?? (r.durationSec ? requests / r.durationSec : 0),
    checksRate: r.metrics.checks?.values.rate ?? NaN, requests,
    iterations: r.metrics.iterations?.values.count ?? 0,
    vusMax: r.metrics.vus_max?.values.max ?? r.metrics.vus_max?.values.value ?? Math.max(0, ...r.series.map((p) => p.vus)),
  };
}

export function indexEntry(r: RunRecord): RunIndexEntry {
  return {
    ...headline(r), id: r.id, at: r.at, name: r.name, testId: r.testId, collectionId: r.collectionId, scenario: r.scenario, environment: r.environment,
    status: r.status, durationSec: r.durationSec, tags: r.tags, source: r.source, thresholdsFailed: r.thresholds.filter((t) => t.ok === false).length,
  };
}

/** k6's exit code → a run status: 0 passed, 99 thresholds crossed, anything else an error (unless stopped). */
export function statusOf(exitCode: number | null, stopped: boolean, thresholds: ThresholdResult[]): RunStatus {
  if (stopped) return 'stopped';
  if (exitCode === 0) return thresholds.some((t) => t.ok === false) ? 'failed' : 'passed';
  if (exitCode === 99) return 'failed';
  return 'error';
}

/** The run index and the records as CSV (one row per run). */
export function runsCsv(list: RunIndexEntry[]): string {
  const cols: (keyof RunIndexEntry)[] = ['at', 'name', 'scenario', 'environment', 'status', 'durationSec', 'requests', 'rps', 'avg', 'p50', 'p95', 'p99', 'max', 'errRate', 'checksRate', 'vusMax', 'iterations', 'thresholdsFailed', 'source', 'id'];
  const cell = (v: unknown) => { const s = v === undefined || (typeof v === 'number' && !isFinite(v)) ? '' : typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...list.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}

export function endpointsCsv(r: RunRecord): string {
  const cols = ['proto', 'method', 'name', 'count', 'failed', 'rps', 'avg', 'min', 'med', 'p90', 'p95', 'p99', 'max', 'statuses'] as const;
  const cell = (v: unknown) => { const s = typeof v === 'number' ? (isFinite(v) ? String(Math.round(v * 1000) / 1000) : '') : typeof v === 'object' ? Object.entries(v as object).map(([k, n]) => `${k}:${n}`).join(' ') : String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...r.endpoints.map((e) => cols.map((c) => cell(e[c])).join(','))].join('\n') + '\n';
}
