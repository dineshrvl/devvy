/** The NDJSON stream, the histogram, k6's summary export, run status and CSV. */
import { describe, expect, it } from 'vitest';
import { Aggregator, endpointsCsv, headline, Hist, indexEntry, parseSummaryExport, runsCsv, statusOf, type RunRecord } from '../src/core/k6/results';

const T0 = Date.parse('2026-01-01T00:00:00Z');
const at = (ms: number) => new Date(T0 + ms).toISOString();
const point = (metric: string, ms: number, value: number, tags: Record<string, string> = {}) => JSON.stringify({ metric, type: 'Point', data: { time: at(ms), value, tags } });
const decl = (name: string, type: string, contains = 'default', thresholds: string[] = []) => JSON.stringify({ type: 'Metric', data: { name, type, contains, thresholds, submetrics: null }, metric: name });

function stream(): string {
  const lines = [decl('http_req_duration', 'trend', 'time', ['p(95)<500']), decl('http_reqs', 'counter'), decl('http_req_failed', 'rate'), decl('checks', 'rate'), decl('vus', 'gauge'), decl('iterations', 'counter'), decl('grpc_req_duration', 'trend', 'time')];
  for (let i = 0; i < 100; i++) {
    const ms = i * 30; // 3 s
    const fail = i % 10 === 0;
    const tags = { name: i % 2 ? 'GET /a' : 'POST /b', method: i % 2 ? 'GET' : 'POST', status: fail ? '500' : '200', expected_response: fail ? 'false' : 'true', proto: 'HTTP/1.1', scenario: 'smoke' };
    lines.push(point('vus', ms, 1 + (i % 5)), point('http_reqs', ms, 1, tags), point('http_req_duration', ms, i + 1, tags), point('http_req_failed', ms, fail ? 1 : 0, tags), point('checks', ms, fail ? 0 : 1, { check: 'status is 200' }), point('iterations', ms, 1));
  }
  lines.push(point('grpc_req_duration', 10, 5, { name: 'demo.v1.Greeter/SayHello', status: '0' }), point('grpc_req_duration', 20, 7, { name: 'demo.v1.Greeter/SayHello', status: '14', error: 'unavailable' }));
  return lines.join('\n') + '\n';
}

describe('Hist', () => {
  it('gives percentiles within about 1 %', () => {
    const h = new Hist();
    const vals = Array.from({ length: 10_000 }, (_v, i) => (i + 1) / 10);
    for (const v of vals) h.add(v);
    for (const p of [50, 90, 95, 99]) expect(Math.abs(h.pct(p) - p * 10) / (p * 10), `p${p}`).toBeLessThan(0.011);
    expect(h.pct(100)).toBe(1000);
    expect(h.pct(0)).toBe(0.1);
    expect(h.avg).toBeCloseTo(500.05, 5);
    const o = new Hist(); o.add(5000); h.merge(o);
    expect(h.max).toBe(5000);
    expect(new Hist().pct(50)).toBeNaN();
  });
});

describe('Aggregator', () => {
  it('reads the stream in chunks of any size, lines split anywhere', () => {
    const s = stream();
    const whole = new Aggregator(); whole.push(s); whole.end();
    const bits = new Aggregator();
    for (let i = 0; i < s.length; i += 7) bits.push(s.slice(i, i + 7));
    bits.end();
    expect(bits.snapshot()).toEqual(whole.snapshot());
    expect(bits.bad).toBe(0);
    bits.push('not json\n');
    expect(bits.bad).toBe(1);
  });

  it('aggregates requests, errors, endpoints, status codes, checks and a per-second series', () => {
    const a = new Aggregator(); a.push(stream());
    const s = a.snapshot();
    expect(s.requests).toBe(102);
    expect(s.failed).toBe(11);
    expect(s.latencyMetric).toBe('http_req_duration');
    expect(s.latency.max).toBe(100);
    expect(s.latency.med).toBeGreaterThan(49);
    expect(s.latency.med).toBeLessThan(52);
    expect(s.vusMax).toBe(5);
    expect(s.iterations).toBe(100);
    expect(s.checksPass).toBe(90);
    expect(s.checksAll).toBe(100);
    expect(s.statusCodes).toEqual({ 200: 90, 500: 10, 'gRPC 0': 1, 'gRPC 14': 1 });
    expect(s.endpoints.map((e) => [e.proto, e.method, e.name, e.count, e.failed])).toEqual([['http', 'POST', 'POST /b', 50, 10], ['http', 'GET', 'GET /a', 50, 0], ['grpc', 'gRPC', 'demo.v1.Greeter/SayHello', 2, 1]]);
    expect(s.series.map((p) => p.t)).toEqual([0, 1, 2]);
    expect(s.series[0].rps).toBe(34 + 2);
    const f = a.finish();
    expect(f.errors).toEqual([{ message: 'HTTP 500', count: 10, endpoint: 'POST /b' }, { message: 'unavailable', count: 1, endpoint: 'demo.v1.Greeter/SayHello' }]);
    expect(f.thresholds).toEqual([{ metric: 'http_req_duration', expr: 'p(95)<500', ok: null }]);
    expect(f.checks).toEqual([{ name: 'status is 200', passes: 90, fails: 10 }]);
    expect(f.metrics.http_req_failed.values.rate).toBeCloseTo(0.1);
    expect(f.metrics.http_reqs.values.count).toBe(100);
  });

  it('downsamples long runs', () => {
    const a = new Aggregator();
    a.push(decl('http_req_duration', 'trend') + '\n');
    for (let i = 0; i < 1000; i++) a.line(point('http_req_duration', i * 1000, 10, { name: 'x', status: '200', expected_response: 'true' }));
    expect(a.series(300).length).toBeLessThanOrEqual(300);
    expect(a.series(300)[0].rps).toBe(1);
  });
});

const EXPORT = {
  root_group: { name: '', path: '', id: 'x', groups: { g: { name: 'Login', groups: {}, checks: { c: { name: 'ok', passes: 3, fails: 1 } } } }, checks: { d: { name: 'status 200', passes: 10, fails: 0 } } },
  metrics: {
    http_req_duration: { avg: 12, min: 1, med: 10, max: 90, 'p(90)': 30, 'p(95)': 40, 'p(99)': 80, thresholds: { 'p(95)<50': false, 'p(99)<60': true } },
    http_reqs: { count: 200, rate: 20 },
    http_req_failed: { passes: 2, fails: 198, value: 0.01 },
    checks: { passes: 13, fails: 1, value: 0.928 },
    iterations: { count: 100, rate: 10 },
    vus_max: { value: 5, min: 5, max: 5 },
  },
};

describe('summary export', () => {
  it('reads metrics, thresholds (true in the file means crossed) and checks with their groups', () => {
    const p = parseSummaryExport(JSON.stringify(EXPORT));
    expect(p.metrics.http_req_duration).toEqual({ type: 'trend', values: { avg: 12, min: 1, med: 10, max: 90, 'p(90)': 30, 'p(95)': 40, 'p(99)': 80 } });
    expect(p.metrics.http_req_failed.type).toBe('rate');
    expect(p.metrics.http_req_failed.values.rate).toBe(0.01);
    expect(p.metrics.http_reqs.type).toBe('counter');
    expect(p.metrics.vus_max.type).toBe('gauge');
    expect(p.thresholds).toEqual([{ metric: 'http_req_duration', expr: 'p(95)<50', ok: true }, { metric: 'http_req_duration', expr: 'p(99)<60', ok: false }]);
    expect(p.checks).toEqual([{ name: 'status 200', passes: 10, fails: 0 }, { name: 'Login › ok', passes: 3, fails: 1 }]);
  });

  it('makes the headline, index entry and status', () => {
    const a = new Aggregator(); a.push(stream());
    const parts = a.finish(EXPORT);
    const r: RunRecord = { id: 'r1', at: at(0), name: 'API, "main"', source: 'local', status: statusOf(99, false, parts.thresholds), tags: ['nightly'], notes: '', ...parts };
    const h = headline(r);
    expect(h).toMatchObject({ p50: 10, p95: 40, p99: 80, avg: 12, max: 90, errRate: 0.01, rps: 20, requests: 200, iterations: 100, vusMax: 5 });
    expect(h.checksRate).toBeCloseTo(0.928);
    expect(indexEntry(r)).toMatchObject({ id: 'r1', status: 'failed', thresholdsFailed: 1 });
    const csv = runsCsv([indexEntry(r)]);
    expect(csv.split('\n')[0]).toMatch(/^at,name,scenario/);
    expect(csv).toContain('"API, ""main"""');
    const rows = endpointsCsv(r).trim().split('\n');
    expect(rows[0]).toBe('proto,method,name,count,failed,rps,avg,min,med,p90,p95,p99,max,statuses');
    expect(rows[1]).toMatch(/^http,POST,POST \/b,50,10,[\d.]+,50,1,[\d.]+,[\d.]+,[\d.]+,[\d.]+,99,200:40 500:10$/);
  });

  it('maps exit codes to a status', () => {
    expect(statusOf(0, false, [])).toBe('passed');
    expect(statusOf(0, false, [{ metric: 'm', expr: 'x', ok: false }])).toBe('failed');
    expect(statusOf(99, false, [])).toBe('failed');
    expect(statusOf(107, false, [])).toBe('error');
    expect(statusOf(null, true, [])).toBe('stopped');
  });
});
