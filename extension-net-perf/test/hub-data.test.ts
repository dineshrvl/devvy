/** The Perf Hub's data: collections on disk, the run queue, run history and retention, regressions, reports and CI. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as zlib from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { transformSync } from 'esbuild';
import { AS_WRITTEN, CollectionStore, defaultScenarios, newCollection, normalizeCollection, runVars, scenarioOptions, scenarioScript } from '../src/core/k6/collections';
import { RunQueue, type Execution, type QueueItem } from '../src/core/k6/queue';
import { baselineKey, referenceFor, regressions, retain, RunStore, INDEX_KEY } from '../src/core/k6/store';
import { batchHtml, compareHtml, junitXml, runHtml, runMarkdown } from '../src/core/k6/reports';
import { ciExport, importResults, resultName } from '../src/core/k6/ci';
import { generateScript } from '../src/core/k6/generate';
import { newSpec } from '../src/core/k6/model';
import { presetProfile } from '../src/core/k6/profiles';
import { indexEntry, type RunIndexEntry, type RunRecord, type RunStatus } from '../src/core/k6/results';
import { parseXml } from '../src/core/k6/wsdl';
import { K6_ASSETS, K6_VERSION } from '../src/core/k6/k6bin';

const root = mkdtempSync(join(tmpdir(), 'devvy-hub-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const parse = (js: string) => transformSync(js, { loader: 'js', format: 'esm' });

function record(o: Partial<RunRecord> & { id: string }): RunRecord {
  return {
    at: '2026-03-01T10:00:00.000Z', name: 'API', source: 'local', status: 'passed', durationSec: 30, tags: [], notes: '', latencyMetric: 'http_req_duration',
    metrics: { http_req_duration: { type: 'trend', values: { avg: 50, min: 5, med: 45, max: 300, 'p(90)': 90, 'p(95)': 100, 'p(99)': 200 } }, http_reqs: { type: 'counter', values: { count: 3000, rate: 100 } }, http_req_failed: { type: 'rate', values: { rate: 0.001 } }, checks: { type: 'rate', values: { rate: 1 } }, data_sent: { type: 'counter', values: { count: 12345 } }, data_received: { type: 'counter', values: { count: 9_876_543 } } },
    thresholds: [{ metric: 'http_req_duration', expr: 'p(95)<500', ok: true }],
    checks: [{ name: 'status is 200', passes: 3000, fails: 0 }],
    endpoints: [{ key: 'http GET /a', name: '/a', method: 'GET', proto: 'http', count: 3000, failed: 3, avg: 50, min: 5, med: 45, p90: 90, p95: 100, p99: 200, max: 300, rps: 100, statuses: { 200: 2997, 500: 3 } }],
    statusCodes: { 200: 2997, 500: 3 }, errors: [{ message: 'HTTP 500', count: 3, endpoint: '/a' }],
    series: Array.from({ length: 30 }, (_v, t) => ({ t, vus: 10, rps: 100, errRate: 0, avg: 50, p50: 45, p90: 90, p95: 100, p99: 200, max: 300, sent: 400, received: 300000, iterations: 100, checks: 1 })),
    ...o,
  };
}

describe('collections', () => {
  const store = new CollectionStore(join(root, 'perf'));

  it('saves tests as .k6.js files and collections as JSON, and lists them back', () => {
    const c = store.ensure('Checkout');
    expect(store.ensure('Checkout').id).toBe(c.id);
    const spec = newSpec('http'); spec.name = 'Cart API'; spec.load = presetProfile('average');
    const script = generateScript(spec);
    const { test } = store.saveTest(c.id, script, { name: 'Cart API', folder: 'cart' });
    expect(test.file).toBe('tests/cart-api.k6.js');
    expect(test.scenarios.map((s) => s.name)).toEqual([AS_WRITTEN, 'Smoke']);
    expect(readFileSync(join(root, 'perf', test.file), 'utf8')).toBe(script);
    const second = store.saveTest(c.id, script, { name: 'Cart API' });
    expect(second.test.file).toBe('tests/cart-api-1.k6.js');
    store.saveTest(c.id, script + '\n// v2', { name: 'Cart API v2', testId: test.id });
    const back = store.get(c.id)!;
    expect(back.tests).toHaveLength(2);
    expect(back.tests[0]).toMatchObject({ id: test.id, name: 'Cart API v2', folder: 'cart' });
    expect(store.readScript(back.tests[0])).toContain('// v2');
    expect(JSON.parse(readFileSync(join(root, 'perf', 'collections', `${c.id}.json`), 'utf8')).version).toBe(1);
  });

  it('round-trips a collection through one bundle file, into another workspace', () => {
    const c = store.list().find((x) => x.name === 'Checkout')!;
    c.environments.push({ name: 'staging', vars: [{ name: 'BASE_URL', value: 'https://staging.example.com' }], secrets: ['TOKEN'] });
    store.save(c);
    const bundle = JSON.parse(JSON.stringify(store.exportBundle(c.id)));
    expect(Object.keys(bundle.scripts)).toEqual(c.tests.map((t) => t.file));
    expect(JSON.stringify(bundle)).not.toMatch(/secretValue|s3cret/);
    const other = new CollectionStore(join(root, 'other'));
    const imported = other.importBundle(bundle);
    expect(imported.id).toBe(c.id);
    expect(imported.environments[1]).toEqual(c.environments[1]);
    expect(other.readScript(imported.tests[0])).toBe(store.readScript(c.tests[0]));
    // Importing again where it exists: a new id and new file names.
    const again = other.importBundle(bundle);
    expect(again.id).not.toBe(c.id);
    expect(again.tests[0].file).not.toBe(imported.tests[0].file);
    expect(() => other.importBundle({ hello: 1 })).toThrow(/not a Dmeter \(Devvy Perf\) collection/);
  });

  it('normalises damaged files', () => {
    const n = normalizeCollection({ id: '../evil', name: 3, tests: [{ file: 'tests\\a.k6.js' }, { nope: 1 }], environments: 'x' });
    expect(n.id).not.toBe('../evil');
    expect(n.tests).toHaveLength(1);
    expect(n.tests[0]).toMatchObject({ name: 'a.k6.js', file: 'tests/a.k6.js', folder: '', scenarios: [] });
    expect(n.environments).toEqual([]);
    expect(defaultScenarios(null)).toEqual([{ name: AS_WRITTEN, env: [] }]);
  });

  it('merges environment and scenario variables', () => {
    const c = newCollection('x');
    c.environments = [{ name: 'dev', vars: [{ name: 'BASE_URL', value: 'http://localhost:3000' }, { name: 'A', value: '1' }, { name: 'OFF', value: 'x', enabled: false }], secrets: [] }];
    expect(runVars(c, 'dev', { name: 's', env: [{ name: 'A', value: '2' }] })).toEqual({ BASE_URL: 'http://localhost:3000', A: '2' });
    expect(runVars(c, 'nope', undefined)).toEqual({});
  });

  it('makes a scenario script: regenerated from builder state, or a wrapper for hand-written scripts', () => {
    const spec = newSpec('http');
    const sc = { name: 'Stress', load: presetProfile('stress'), thresholds: [{ metric: 'http_req_failed', expr: 'rate<0.05', abortOnFail: true }], env: [] };
    const regen = scenarioScript(generateScript(spec), '/w/tests/a.k6.js', sc);
    parse(regen);
    expect(regen).toContain('stress: {');
    expect(regen).toContain('"rate<0.05"');
    expect(scenarioScript('x', '/w/a.js', { name: AS_WRITTEN, env: [] })).toBe('x');
    const hand = `import http from 'k6/http';\nexport const options = { vus: 3, duration: '1m' };\nexport function setup() { return 1; }\nexport default function () { http.get('https://example.com'); }\n`;
    const wrap = scenarioScript(hand, '/w/tests/hand.js', sc);
    parse(wrap);
    expect(wrap).toContain('import * as target from "./hand.js";');
    expect(wrap).toContain("delete base[k]");
    expect(wrap).toContain('export const setup = target.setup;');
    expect(wrap).not.toContain('teardown');
    expect(scenarioOptions(sc)).toMatchObject({ scenarios: { stress: { executor: 'ramping-vus' } }, thresholds: { http_req_failed: [{ threshold: 'rate<0.05', abortOnFail: true }] } });
  });
});

describe('run queue', () => {
  /** An executor whose runs finish when the test says so. */
  function harness() {
    const live = new Map<string, { finish: (s: RunStatus) => void; stopped: boolean }>();
    const started: string[] = [];
    const q = new RunQueue((it: QueueItem): Execution => {
      started.push(it.label);
      let finish!: (s: RunStatus) => void;
      const done = new Promise<{ status: RunStatus; runId: string }>((r) => { finish = (s) => r({ status: s, runId: `run-${it.label}` }); });
      const h = { finish, stopped: false };
      live.set(it.label, h);
      return { done, stop: () => { h.stopped = true; finish('stopped'); } };
    }, 2);
    const tick = () => new Promise((r) => setTimeout(r, 5));
    return { q, live, started, tick };
  }

  it('runs with a concurrency limit, in order, and reports each status', async () => {
    const { q, live, started, tick } = harness();
    const changes: number[] = [];
    q.onChange((items) => changes.push(items.length));
    const items = q.enqueue(['a', 'b', 'c', 'd'].map((label) => ({ label, testId: label, scenario: 'Smoke' })));
    expect(new Set(items.map((i) => i.batchId)).size).toBe(1);
    await tick();
    expect(started).toEqual(['a', 'b']);
    expect(q.items.map((i) => i.status)).toEqual(['running', 'running', 'queued', 'queued']);
    live.get('a')!.finish('passed'); await tick();
    expect(started).toEqual(['a', 'b', 'c']);
    live.get('b')!.finish('failed'); live.get('c')!.finish('passed'); await tick();
    live.get('d')!.finish('error'); await q.idle();
    expect(q.items.map((i) => [i.label, i.status, i.runId])).toEqual([['a', 'passed', 'run-a'], ['b', 'failed', 'run-b'], ['c', 'passed', 'run-c'], ['d', 'error', 'run-d']]);
    expect(changes.length).toBeGreaterThan(4);

    // Rerun only what did not pass, as a new batch.
    const again = q.rerunFailed(items[0].batchId!);
    expect(again.map((i) => i.label)).toEqual(['b', 'd']);
    expect(again[0].batchId).toBeDefined();
    expect(again[0].batchId).not.toBe(items[0].batchId);
    await tick();
    live.get('b')!.finish('passed'); live.get('d')!.finish('passed');
    await q.idle();
    // Rerun one with another scenario.
    const r = q.rerun(items[0].id, 'Stress')!;
    expect(r).toMatchObject({ label: 'a', testId: 'a', scenario: 'Stress' });
    await tick(); live.get('a')!.finish('passed'); await q.idle();
  });

  it('cancels queued items and stops running ones', async () => {
    const { q, live, started, tick } = harness();
    q.setConcurrency(1);
    const [a, b] = q.enqueue([{ label: 'a' }, { label: 'b' }]);
    await tick();
    q.cancel(b.id);
    expect(q.items.find((i) => i.id === b.id)!.status).toBe('cancelled');
    q.cancel(a.id);
    await q.idle();
    expect(live.get('a')!.stopped).toBe(true);
    expect(q.items.find((i) => i.id === a.id)!.status).toBe('stopped');
    expect(started).toEqual(['a']);
    q.enqueue([{ label: 'c' }, { label: 'd' }]);
    await tick();
    q.stopAll();
    await q.idle();
    expect(q.items.slice(-2).map((i) => i.status)).toEqual(['stopped', 'cancelled']);
    q.clearFinished();
    expect(q.items).toEqual([]);
  });

  it('marks a run that could not start as an error, and carries on', async () => {
    const q = new RunQueue((it) => { if (it.label === 'bad') throw new Error('k6 is missing'); return { done: Promise.resolve({ status: 'passed' as RunStatus }), stop() {} }; });
    q.enqueue([{ label: 'bad' }, { label: 'good' }]);
    await q.idle();
    expect(q.items.map((i) => [i.status, i.message])).toEqual([['error', 'k6 is missing'], ['passed', undefined]]);
  });
});

describe('history, retention and regressions', () => {
  const entry = (id: string, at: string, o: Partial<RunIndexEntry> = {}): RunIndexEntry => ({ ...indexEntry(record({ id, at, testId: 't1', scenario: 'Smoke' })), ...o });

  it('keeps the newest N runs, none older than N days, and always baselines and live runs', () => {
    const now = Date.parse('2026-03-31T00:00:00Z');
    const idx = [entry('a', '2026-03-30T00:00:00Z'), entry('b', '2026-03-29T00:00:00Z'), entry('c', '2026-03-28T00:00:00Z'), entry('old', '2026-01-01T00:00:00Z'), entry('base', '2026-01-02T00:00:00Z'), entry('live', '2025-01-01T00:00:00Z', { status: 'running' })];
    const r = retain(idx, { keepRuns: 2, keepDays: 30 }, new Set(['base']), now);
    expect(r.keep.map((e) => e.id)).toEqual(['a', 'b', 'base', 'live']);
    expect(r.drop.map((e) => e.id)).toEqual(['c', 'old']);
    expect(retain(idx, { keepRuns: 0, keepDays: 0 }, new Set(), now).drop).toEqual([]);
  });

  it('flags p95, error rate, throughput and threshold regressions against the reference', () => {
    const base = entry('b', '2026-03-01T00:00:00Z');
    expect(regressions(entry('x', '2026-03-02T00:00:00Z'), base)).toEqual([]);
    const worse = entry('x', '2026-03-02T00:00:00Z', { p95: 130, errRate: 0.05, rps: 70, thresholdsFailed: 1 });
    expect(regressions(worse, base).map((r) => r.metric)).toEqual(['p95', 'errRate', 'rps', 'thresholds']);
    expect(regressions(worse, base)[0].message).toBe('p95 latency 100 → 130 ms (+30 %)');
    expect(regressions(entry('x', '2026-03-02T00:00:00Z', { p95: 115 }), base)).toEqual([]);
    expect(regressions(entry('x', '2026-03-02T00:00:00Z', { p95: 115 }), base, { p95Pct: 10, errRateAbs: 0.01, rpsDropPct: 20 })).toHaveLength(1);
    expect(regressions(worse, null)).toEqual([]);
  });

  it('compares with the baseline when set, else the median of recent runs of the same test and scenario', () => {
    const idx = [entry('r1', '2026-03-01T00:00:00Z', { p95: 90 }), entry('r2', '2026-03-02T00:00:00Z', { p95: 100 }), entry('r3', '2026-03-03T00:00:00Z', { p95: 300, status: 'error' }), entry('r4', '2026-03-04T00:00:00Z', { p95: 110 }), entry('other', '2026-03-04T00:00:00Z', { p95: 1, scenario: 'Stress' })];
    const run = entry('now', '2026-03-05T00:00:00Z', { p95: 150 });
    expect(referenceFor(run, idx, {})).toMatchObject({ kind: 'recent', ref: { p95: 100 } });
    expect(referenceFor(run, idx, { [baselineKey('t1', 'Smoke')]: 'r1' })).toMatchObject({ kind: 'baseline', id: 'r1', ref: { p95: 90 } });
    expect(referenceFor(entry('first', '2026-01-01T00:00:00Z'), idx, {})).toBeNull();
  });

  it('stores records as files and the index in state; retention removes files; baselines survive', async () => {
    const data = new Map<string, unknown>();
    const state = { get: <T,>(k: string, d: T) => (data.has(k) ? (data.get(k) as T) : d), update: async (k: string, v: unknown) => { data.set(k, v); } };
    const dir = join(root, 'runs');
    const s = new RunStore(state, dir);
    for (let i = 0; i < 5; i++) await s.put(record({ id: `r${i}`, at: `2026-03-0${i + 1}T00:00:00.000Z` }));
    expect(s.index().map((e) => e.id)).toEqual(['r4', 'r3', 'r2', 'r1', 'r0']);
    await s.setBaseline(s.index().find((e) => e.id === 'r0'), baselineKey(undefined, undefined));
    await s.put(record({ id: 'r5', at: '2026-03-06T00:00:00.000Z' }), { keepRuns: 2, keepDays: 0 });
    expect(s.index().map((e) => e.id)).toEqual(['r5', 'r4', 'r0']);
    expect(existsSync(s.file('r1'))).toBe(false);
    expect(s.get('r0')!.name).toBe('API');
    await s.update('r5', { tags: ['release'], notes: 'after the cache change' });
    expect(s.get('r5')).toMatchObject({ tags: ['release'], notes: 'after the cache change' });
    expect(s.index()[0].tags).toEqual(['release']);
    await s.remove(['r0']);
    expect(s.baselines()).toEqual({});
    expect((data.get(INDEX_KEY) as RunIndexEntry[]).map((e) => e.id)).toEqual(['r5', 'r4']);
    expect(s.get('../../etc/passwd')).toBeUndefined();
  });
});

describe('reports', () => {
  const a = record({ id: 'a', name: 'Cart <API>', tags: ['nightly'], k6Version: K6_VERSION, hosts: ['api.example.com'] });
  const b = record({ id: 'b', at: '2026-03-02T10:00:00.000Z', status: 'failed', thresholds: [{ metric: 'http_req_duration', expr: 'p(95)<500', ok: false }], checks: [{ name: 'status is 200', passes: 90, fails: 10 }], exitCode: 99 });

  it('HTML: self-contained, escaped, no scripts, with charts and comparison', () => {
    for (const html of [runHtml(a), runHtml(b, { baseline: a, regressions: [{ metric: 'p95', message: 'p95 latency 100 → 150 ms (+50 %)', before: 100, after: 150 }] }), compareHtml(a, b), batchHtml('Nightly <run>', [a, b])]) {
      expect(html.startsWith('<!doctype html>')).toBe(true);
      expect(html).not.toMatch(/<script|https?:\/\/(?!www\.w3\.org)/i);
      expect(html).toContain("default-src 'none'");
      expect(html).toContain('<svg');
      expect(html).not.toContain('<API>');
    }
    expect(runHtml(a)).toContain('Cart &lt;API&gt;');
    expect(runHtml(b, { baseline: a, regressions: [{ metric: 'p95', message: 'p95 up', before: 1, after: 2 }] })).toContain('Regressions vs baseline');
    expect(batchHtml('Nightly', [a, b])).toContain('1 of 2 passed.');
  });

  it('Markdown: a table row per run, failed thresholds and regressions', () => {
    const md = runMarkdown([a, b], new Map([['b', { regressions: [{ metric: 'p95', message: 'p95 up 50 %', before: 1, after: 2 }] }]]));
    const rows = md.split('\n').filter((l) => l.startsWith('| '));
    expect(rows).toHaveLength(3);
    expect(rows[1]).toContain('Cart <API>');
    expect(rows[1]).toContain('all passed');
    expect(rows[2]).toContain('`http_req_duration p(95)<500`');
    expect(md).toContain('- **API**: p95 up 50 %');
  });

  it('JUnit: valid XML with a failure per crossed threshold', () => {
    const err = record({ id: 'e', name: 'Broken & "quoted"', status: 'error', exitCode: 107, log: 'boom\x01' });
    const x = junitXml([a, b, err]);
    const doc = parseXml(x);
    const suites = doc.children[0];
    expect(suites.local).toBe('testsuites');
    expect(suites.attrs).toMatchObject({ tests: '7', failures: '1', errors: '1' });
    expect(suites.children.map((s) => s.attrs.name)).toEqual(['Cart <API>', 'API', 'Broken & "quoted"']);
    const failed = suites.children[1].children.find((c) => c.children.some((f) => f.local === 'failure'))!;
    expect(failed.attrs.name).toBe('http_req_duration: p(95)<500');
    expect(suites.children[2].children[0].children[0].local).toBe('error');
    expect(x).not.toContain('\x01');
  });
});

describe('CI parity', () => {
  it('exports wrapper scripts, a runner script and workflows with the pinned, checked k6', () => {
    const store = new CollectionStore(join(root, 'ci-perf'));
    const c = store.ensure('Nightly');
    c.environments = [{ name: 'staging', vars: [{ name: 'BASE_URL', value: "https://staging.example.com/it's" }], secrets: ['TOKEN'] }];
    store.save(c);
    const { test } = store.saveTest(c.id, generateScript(newSpec('http')), { name: 'Home', scenarios: [{ name: 'Smoke', load: presetProfile('smoke'), env: [] }, { name: 'Stress', load: presetProfile('stress'), env: [{ name: 'MODE', value: 'hard' }] }] });
    const outDir = join(root, 'ci-perf', 'ci', 'nightly-stress');
    const exp = ciExport(store.get(c.id)!, 'Stress', 'staging', (f) => readFileSync(store.abs(f), 'utf8'), outDir, store.root, '.devvy/perf/ci/nightly-stress');
    const wrapper = exp.files[`home-${test.id}.js`];
    parse(wrapper);
    expect(wrapper).toContain('import * as target from "../../tests/home.k6.js";');
    expect(wrapper).toContain('"ramping-vus"');
    const sh = exp.files['run-perf.sh'];
    expect(sh).toContain(`--summary-export results/${resultName(test.id, 'Stress')}.summary.json`);
    expect(sh).toContain(`-e 'BASE_URL=https://staging.example.com/it'\\''s' -e 'MODE=hard'`);
    expect(sh).toContain('--no-usage-report');
    expect(exp.github).toContain(K6_ASSETS['linux-x64'].sha256);
    expect(exp.github).toContain('sha256sum -c -');
    expect(exp.github).toContain('TOKEN: ${{ secrets.TOKEN }}');
    expect(exp.github).toContain('bash .devvy/perf/ci/nightly-stress/run-perf.sh');
    expect(exp.gitlab).toContain(`grafana/k6:${K6_VERSION}`);
    expect(JSON.stringify(exp)).not.toContain('s3cret');
  });

  it('imports CI results back as runs of the right test and scenario', () => {
    const store = new CollectionStore(join(root, 'ci-perf'));
    const c = store.list()[0];
    const t = c.tests[0];
    const dir = join(root, 'results'); mkdirSync(dir);
    const name = resultName(t.id, 'Stress');
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ collection: c.id, scenario: 'Stress', environment: 'staging', commit: '0123456789abcdef', at: '2026-03-03T03:17:00Z' }));
    writeFileSync(join(dir, `${name}.summary.json`), JSON.stringify({ metrics: { http_req_duration: { avg: 10, min: 1, med: 9, max: 50, 'p(90)': 20, 'p(95)': 25, 'p(99)': 40, thresholds: { 'p(95)<20': true } }, http_reqs: { count: 100, rate: 10 } }, root_group: { name: '', groups: {}, checks: {} } }));
    const pt = (ms: number) => JSON.stringify({ metric: 'http_req_duration', type: 'Point', data: { time: new Date(Date.parse('2026-03-03T03:17:00Z') + ms).toISOString(), value: 9, tags: { name: '/a', method: 'GET', status: '200', expected_response: 'true' } } });
    writeFileSync(join(dir, `${name}.ndjson.gz`), zlib.gzipSync([pt(0), pt(1500)].join('\n') + '\n'));
    writeFileSync(join(dir, `${name}.exit`), '99\n');
    writeFileSync(join(dir, 'plain.json'), JSON.stringify({ metrics: { http_req_duration: { avg: 1, min: 1, med: 1, max: 1, 'p(90)': 1, 'p(95)': 1, 'p(99)': 1 } } }));
    writeFileSync(join(dir, 'junk.json'), '{"not":"a summary"}');
    const runs = importResults(dir, [c], K6_VERSION);
    expect(runs).toHaveLength(2);
    const r = runs.find((x) => x.testId === t.id)!;
    expect(r).toMatchObject({ name: t.name, collectionId: c.id, scenario: 'Stress', environment: 'staging', source: 'ci', status: 'failed', exitCode: 99, tags: ['commit:0123456789ab'], at: '2026-03-03T03:17:00Z', k6Version: K6_VERSION });
    expect(r.thresholds).toEqual([{ metric: 'http_req_duration', expr: 'p(95)<20', ok: false }]);
    expect(r.endpoints[0]).toMatchObject({ name: '/a', count: 2 });
    expect(r.series.length).toBe(2);
    expect(runs.find((x) => x.name === 'plain')!.status).toBe('passed');
  });
});
