/**
 * Real k6 runs (opt-in: DEVVY_PERF_REAL_K6=1, or `npm run test:k6`). Downloads the pinned k6 (checked by
 * sha256) into a cache folder unless DEVVY_K6_BIN points at one, then runs generated scripts against local
 * HTTP/REST, SOAP, gRPC (grpc-js, plaintext, reflection and .proto files) and WebSocket servers, a
 * collection scenario wrapper, a stopped run, and the CI export round trip.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { ReflectionService } from '@grpc/reflection';
import { WebSocketServer } from 'ws';
import { downloadK6, installedPath, K6_VERSION, probe } from '../src/core/k6/k6bin';
import { generateScript } from '../src/core/k6/generate';
import { blankStep, newSpec, type GrpcStep, type HttpStep, type TestSpec, type WsStep } from '../src/core/k6/model';
import { k6Env, startRun, type RunOutcome } from '../src/core/k6/runner';
import { headline, statusOf, type RunRecord } from '../src/core/k6/results';
import { buildEnvelope, parseWsdl } from '../src/core/k6/wsdl';
import { CollectionStore, scenarioScript } from '../src/core/k6/collections';
import { ciExport, importResults } from '../src/core/k6/ci';
import { presetProfile } from '../src/core/k6/profiles';

const REAL = process.env.DEVVY_PERF_REAL_K6 === '1';
const FIX = join(__dirname, 'fixtures');
const work = mkdtempSync(join(tmpdir(), 'devvy-k6real-'));
let bin = '';
let httpBase = '', grpcAddr = '', reflectAddr = '', wsUrl = '';
const closers: (() => void)[] = [];

function record(name: string, o: RunOutcome): RunRecord {
  const parts = o.agg.finish(o.summaryExport ?? undefined);
  return { id: name, at: o.startedAt, name, source: 'local', status: statusOf(o.exitCode, o.stopped, parts.thresholds), exitCode: o.exitCode, tags: [], notes: '', log: o.log, ...parts };
}

async function run(spec: TestSpec, name: string, vars: Record<string, string> = {}, secretEnv: Record<string, string> = {}) {
  const dir = join(work, name); mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}.k6.js`);
  writeFileSync(file, generateScript(spec, { scriptDir: dir, relative: (from, to) => require('node:path').relative(from, to) }));
  const snaps: number[] = [];
  const o = await startRun({ bin, script: file, vars, secretEnv, snapshotMs: 250, onSnapshot: (s) => snaps.push(s.requests) }).done;
  const r = record(name, o);
  if (r.status === 'error') console.error(o.log);
  if (process.env.DEVVY_DEBUG) console.log(name, o.exitCode, JSON.stringify(r.thresholds), JSON.stringify(r.checks), JSON.stringify(r.statusCodes), o.log.slice(-1500));
  return { r, o, snaps, file };
}

const short = (vus = 2, duration = '3s') => ({ ...presetProfile('smoke'), vus, duration });

describe.skipIf(!REAL)('real k6', () => {
  beforeAll(async () => {
    // k6: the given binary, else the pinned download (cached between runs).
    if (process.env.DEVVY_K6_BIN) bin = process.env.DEVVY_K6_BIN;
    else {
      const cache = process.env.DEVVY_K6_CACHE ?? join(tmpdir(), 'devvy-k6-cache');
      bin = existsSync(installedPath(cache)) ? installedPath(cache) : await downloadK6(cache);
    }
    expect(await probe(bin)).toBe(process.env.DEVVY_K6_BIN ? expect.any(String) : K6_VERSION);

    // HTTP: a small REST API with login, and a SOAP calculator.
    const server = http.createServer((req, res) => {
      const u = new URL(req.url!, 'http://x');
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const json = (code: number, v: unknown) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));
        if (u.pathname === '/api/items' && req.method === 'GET') return json(200, { items: [{ id: 'i-1', name: 'widget' }], q: u.searchParams.get('q') });
        if (u.pathname === '/api/login' && req.method === 'POST') { const b = JSON.parse(body || '{}'); return b.password === 'pw-from-secret' ? json(200, { token: 'tok-123' }) : json(401, { error: 'bad password' }); }
        if (u.pathname === '/api/me') return req.headers.authorization === 'Bearer tok-123' ? json(200, { user: 'demo' }) : json(401, { error: 'no' });
        if (u.pathname === '/api/flaky') return json(Math.random() < 0.5 ? 500 : 200, {});
        if (u.pathname === '/calc' && req.method === 'POST') {
          const is12 = /soap-envelope/.test(body);
          const action = is12 ? /action="([^"]+)"/.exec(String(req.headers['content-type']))?.[1] : String(req.headers.soapaction ?? '').replace(/"/g, '');
          const a = Number(/<(?:\w+:)?intA>(\d+)</.exec(body)?.[1]), b = Number(/<(?:\w+:)?intB>(\d+)</.exec(body)?.[1]);
          const ns = is12 ? 'http://www.w3.org/2003/05/soap-envelope' : 'http://schemas.xmlsoap.org/soap/envelope/';
          if (action !== 'http://example.com/calc/Add') return res.writeHead(500, { 'content-type': 'text/xml' }).end(`<s:Envelope xmlns:s="${ns}"><s:Body><s:Fault><faultstring>bad action ${action}</faultstring></s:Fault></s:Body></s:Envelope>`);
          return res.writeHead(200, { 'content-type': is12 ? 'application/soap+xml' : 'text/xml' }).end(`<?xml version="1.0"?><s:Envelope xmlns:s="${ns}"><s:Body><AddResponse xmlns="http://example.com/calc"><AddResult>${a + b}</AddResult></AddResponse></s:Body></s:Envelope>`);
        }
        json(404, {});
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    httpBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    closers.push(() => server.close());

    // gRPC with reflection.
    const def = protoLoader.loadSync(join(FIX, 'hello.proto'), { includeDirs: [FIX] });
    const pkg = grpc.loadPackageDefinition(def) as unknown as { demo: { v1: { Greeter: { service: grpc.ServiceDefinition } } } };
    const gs = new grpc.Server();
    gs.addService(pkg.demo.v1.Greeter.service, {
      SayHello: (call: grpc.ServerUnaryCall<{ name: string }, unknown>, cb: grpc.sendUnaryData<unknown>) => (call.request.name === 'fail' ? cb({ code: grpc.status.INVALID_ARGUMENT, details: 'no' }) : cb(null, { message: `hello ${call.request.name}` })),
      Chat: (s: grpc.ServerDuplexStream<unknown, unknown>) => s.end(),
    });
    const gp = await new Promise<number>((r, j) => gs.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (e, p) => (e ? j(e) : r(p))));
    grpcAddr = `127.0.0.1:${gp}`;
    closers.push(() => gs.forceShutdown());
    // A second server with reflection. (grpc-js reflection describes map fields in a way k6 refuses, so its proto has none.)
    const sdef = protoLoader.loadSync(join(FIX, 'simple.proto'));
    const spkg = grpc.loadPackageDefinition(sdef) as unknown as { demo: { simple: { Echo: { service: grpc.ServiceDefinition } } } };
    const rs = new grpc.Server();
    rs.addService(spkg.demo.simple.Echo.service, { Say: (call: grpc.ServerUnaryCall<{ name: string }, unknown>, cb: grpc.sendUnaryData<unknown>) => (call.request.name === 'fail' ? cb({ code: grpc.status.INVALID_ARGUMENT, details: 'no' }) : cb(null, { message: `hello ${call.request.name}` })) });
    new ReflectionService(sdef).addToServer(rs);
    const rp = await new Promise<number>((r, j) => rs.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (e, p) => (e ? j(e) : r(p))));
    reflectAddr = `127.0.0.1:${rp}`;
    closers.push(() => rs.forceShutdown());

    // WebSocket echo.
    const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((r) => wss.once('listening', () => r()));
    wss.on('connection', (c) => c.on('message', (m) => c.send(`echo:${m}`)));
    wsUrl = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/socket`;
    closers.push(() => wss.close());
  }, 180_000);
  afterAll(() => { for (const c of closers) c(); rmSync(work, { recursive: true, force: true }); });

  it('REST: a multi-step scenario with a secret, extraction and thresholds passes', async () => {
    const s = newSpec('scenario');
    s.env = [{ name: 'BASE_URL', value: httpBase }];
    s.secrets = ['PASSWORD'];
    const list = blankStep('http') as HttpStep;
    Object.assign(list, { name: 'List items', url: '{{BASE_URL}}/api/items', query: [{ name: 'q', value: 'a b' }], checks: [{ type: 'status', value: '200' }, { type: 'jsonPath', path: 'items.0.name', op: 'equals', value: 'widget' }], extract: [{ var: 'first', from: 'json', expr: 'items.0.id' }] });
    const login = blankStep('http') as HttpStep;
    Object.assign(login, { name: 'Login', method: 'POST', url: '{{BASE_URL}}/api/login', body: { mode: 'json', text: '{"user":"demo","password":"{{PASSWORD}}","item":"{{first}}"}' }, checks: [{ type: 'status', value: '200' }], extract: [{ var: 'token', from: 'json', expr: 'token' }] });
    const me = blankStep('http') as HttpStep;
    Object.assign(me, { name: 'Me', url: '{{BASE_URL}}/api/me', headers: [{ name: 'Authorization', value: 'Bearer {{token}}' }], checks: [{ type: 'status', value: '200' }, { type: 'bodyContains', value: 'demo' }, { type: 'responseTime', maxMs: 2000 }] });
    s.steps = [list, login, me];
    s.load = short();
    s.thresholds = [{ metric: 'http_req_duration', expr: 'p(95)<1000' }, { metric: 'http_req_failed', expr: 'rate<0.01' }, { metric: 'checks', expr: 'rate>0.99' }];
    s.options.groups = true;
    const { r, o, snaps, file } = await run(s, 'rest', {}, { PASSWORD: 'pw-from-secret' });
    expect(readFileSync(file, 'utf8')).not.toContain('pw-from-secret');
    expect(o.exitCode).toBe(0);
    expect(r.status).toBe('passed');
    expect(r.thresholds).toHaveLength(3);
    expect(r.thresholds.every((t) => t.ok)).toBe(true);
    expect(r.endpoints.map((e) => e.name).sort()).toEqual(['List items', 'Login', 'Me']);
    expect(r.checks.every((c) => c.fails === 0)).toBe(true);
    expect(r.checks.length).toBeGreaterThanOrEqual(6);
    const h = headline(r);
    expect(h.requests).toBeGreaterThan(30);
    expect(h.errRate).toBe(0);
    expect(h.vusMax).toBe(2);
    expect(r.statusCodes['200']).toBe(h.requests);
    expect(snaps.some((n) => n > 0)).toBe(true); // live updates while running
    expect(r.metrics.http_req_waiting.values['p(99)']).toBeGreaterThan(0);
    console.log(`[real k6] REST: ${h.requests} requests, ${h.rps.toFixed(0)} req/s, p95 ${h.p95.toFixed(2)} ms, checks ${r.checks.length}`);
  }, 60_000);

  it('SOAP 1.1 and 1.2 envelopes built from the WSDL pass their XPath checks', async () => {
    const w = parseWsdl(readFileSync(join(FIX, 'calc.wsdl'), 'utf8'));
    for (const op of w.operations.filter((x) => x.operation === 'Add')) {
      const s = newSpec('soap');
      const st = s.steps[0] as HttpStep;
      st.url = op.address.replace('http://127.0.0.1:8080', httpBase);
      st.body = { mode: 'soap', soap: { version: op.version, action: op.soapAction, envelope: buildEnvelope(w, op).replace(/<(\w+:)?intA>0</, '<$1intA>{{A}}<').replace(/<(\w+:)?intB>0</, '<$1intB>3<') } };
      st.checks = [{ type: 'status', value: '200' }, { type: 'noSoapFault' }, { type: 'xpath', path: '//AddResponse/AddResult', op: 'equals', value: '5' }];
      st.extract = [{ var: 'sum', from: 'xpath', expr: '//AddResult' }];
      s.env = [{ name: 'A', value: '2' }];
      s.load = short(1, '2s');
      s.thresholds = [{ metric: 'checks', expr: 'rate==1' }];
      const { r } = await run(s, `soap${op.version.replace('.', '')}`);
      expect(r.status, op.version).toBe('passed');
      expect(r.checks.map((c) => c.fails)).toEqual([0, 0, 0]);
      console.log(`[real k6] SOAP ${op.version}: ${headline(r).requests} requests, p95 ${headline(r).p95.toFixed(2)} ms`);
    }
  }, 60_000);

  it('gRPC with .proto files and with server reflection: status OK, message checked, grpc_req_duration', async () => {
    for (const reflect of [false, true]) {
      const s = newSpec('grpc');
      const st = s.steps[0] as GrpcStep;
      Object.assign(st, { address: '{{GRPC}}', plaintext: true, reflect, protoFiles: reflect ? [] : [join(FIX, 'hello.proto')], importPaths: reflect ? [] : [FIX], method: reflect ? 'demo.simple.Echo/Say' : 'demo.v1.Greeter/SayHello', message: '{"name":"k6","times":2}', metadata: [{ name: 'x-req', value: 'r1' }], checks: [{ type: 'grpcStatus', value: 'OK' }, { type: 'jsonPath', path: 'message', op: 'equals', value: 'hello k6' }] });
      s.load = short(2, '2s');
      s.thresholds = [{ metric: 'grpc_req_duration', expr: 'p(95)<1000' }, { metric: 'checks', expr: 'rate==1' }];
      const { r } = await run(s, reflect ? 'grpc-reflect' : 'grpc-proto', { GRPC: reflect ? reflectAddr : grpcAddr });
      expect(r.status, `reflect=${reflect}`).toBe('passed');
      expect(r.latencyMetric).toBe('grpc_req_duration');
      expect(r.endpoints[0]).toMatchObject({ proto: 'grpc', failed: 0 });
      expect(r.statusCodes['gRPC 0']).toBeGreaterThan(5);
      console.log(`[real k6] gRPC (${reflect ? 'reflection' : '.proto'}): ${headline(r).requests} calls, p95 ${headline(r).p95.toFixed(2)} ms`);
    }
  }, 60_000);

  it('gRPC errors are counted and grouped', async () => {
    const s = newSpec('grpc');
    Object.assign(s.steps[0], { address: reflectAddr, plaintext: true, reflect: true, method: 'demo.simple.Echo/Say', message: '{"name":"fail"}', checks: [{ type: 'grpcStatus', value: 'OK' }] });
    s.load = { ...presetProfile('per-vu-iterations'), vus: 1, iterations: 5 };
    s.thresholds = [{ metric: 'checks', expr: 'rate>0.99' }];
    const { r, o } = await run(s, 'grpc-fail');
    expect(o.exitCode).toBe(99);
    expect(r.status).toBe('failed');
    expect(r.statusCodes['gRPC 3']).toBe(5);
    expect(r.errors[0].count).toBe(5);
  }, 60_000);

  it('WebSocket: echo round trips go to ws_rtt', async () => {
    const s = newSpec('ws');
    const st = s.steps[0] as WsStep;
    Object.assign(st, { url: wsUrl, messages: [{ send: 'one', expect: 'echo:one' }, { send: 'two', expect: 'echo:two' }], sessionSeconds: 2 });
    s.load = short(2, '3s');
    s.thresholds = [{ metric: 'ws_rtt', expr: 'p(95)<1000' }];
    const { r } = await run(s, 'ws');
    expect(r.status).toBe('passed');
    expect(r.metrics.ws_rtt.values.count ?? r.metrics.ws_rtt.values.avg).toBeDefined();
    expect(r.metrics.ws_sessions.values.count).toBeGreaterThan(2);
    expect(r.checks.every((c) => c.fails === 0)).toBe(true);
    console.log(`[real k6] WebSocket: ${r.metrics.ws_sessions.values.count} sessions, rtt p95 ${r.metrics.ws_rtt.values['p(95)'].toFixed(2)} ms`);
  }, 60_000);

  it('crossed thresholds fail the run (exit 99) and errors are grouped', async () => {
    const s = newSpec('http');
    Object.assign(s.steps[0], { url: `${httpBase}/api/flaky`, checks: [{ type: 'status', value: '200' }] });
    s.load = { ...presetProfile('constant-rps'), rate: 50, duration: '2s', preAllocatedVUs: 5, maxVUs: 10 };
    s.thresholds = [{ metric: 'http_req_failed', expr: 'rate<0.01' }];
    const { r, o } = await run(s, 'flaky');
    expect(o.exitCode).toBe(99);
    expect(r.status).toBe('failed');
    expect(r.thresholds[0].ok).toBe(false);
    expect(r.errors[0].message).toBe('HTTP 500');
    expect(headline(r).errRate).toBeGreaterThan(0.2);
  }, 60_000);

  it('stop: SIGINT ends the run early, the partial results are kept', async () => {
    const s = newSpec('http');
    Object.assign(s.steps[0], { url: `${httpBase}/api/items` });
    s.load = short(1, '60s');
    const dir = join(work, 'stop'); mkdirSync(dir);
    const file = join(dir, 'stop.k6.js');
    writeFileSync(file, generateScript(s));
    const t0 = Date.now();
    const h = startRun({ bin, script: file, graceSeconds: 10 });
    setTimeout(() => h.stop(), 2500);
    const o = await h.done;
    const r = record('stop', o);
    expect(Date.now() - t0).toBeLessThan(30_000);
    expect(r.status).toBe('stopped');
    expect(headline(r).requests).toBeGreaterThan(5);
  }, 60_000);

  it('a collection scenario wraps a hand-written script with another load profile', async () => {
    const store = new CollectionStore(join(work, 'perf'));
    const c = store.ensure('Hand');
    const hand = `import http from 'k6/http';\nimport { check } from 'k6';\nexport const options = { vus: 5, duration: '1m' };\nexport function setup() { return { base: __ENV.BASE_URL }; }\nexport default function (d) { check(http.get(d.base + '/api/items'), { ok: (r) => r.status === 200 }); }\n`;
    const { test } = store.saveTest(c.id, hand, { name: 'Hand written', scenarios: [{ name: 'Quick', load: { ...presetProfile('per-vu-iterations'), vus: 2, iterations: 3 }, thresholds: [{ metric: 'checks', expr: 'rate==1' }], env: [] }] });
    const abs = store.abs(test.file);
    const runFile = abs.replace(/\.k6\.js$/, '.devvy-run-x.js');
    writeFileSync(runFile, scenarioScript(hand, abs, test.scenarios[0]));
    const o = await startRun({ bin, script: runFile, vars: { BASE_URL: httpBase } }).done;
    const r = record('wrapped', o);
    expect(r.status).toBe('passed');
    expect(r.metrics.iterations.values.count).toBe(6); // 2 VUs × 3 iterations, not 5 VUs for 1 minute
    expect(r.thresholds).toEqual([{ metric: 'checks', expr: 'rate==1', ok: true }]);
  }, 60_000);

  it('CI export runs with plain k6 and its results import back', async () => {
    const store = new CollectionStore(join(work, 'perf'));
    const c = store.ensure('CI');
    c.environments = [{ name: 'local', vars: [{ name: 'BASE_URL', value: httpBase }], secrets: [] }];
    store.save(c);
    const s = newSpec('http'); s.name = 'Items';
    Object.assign(s.steps[0], { url: '{{BASE_URL}}/api/items', checks: [{ type: 'status', value: '200' }] });
    s.thresholds = [{ metric: 'http_req_failed', expr: 'rate<0.01' }];
    const { test } = store.saveTest(c.id, generateScript(s), { name: 'Items', scenarios: [{ name: 'Quick', load: short(1, '2s'), env: [] }] });
    const outDir = join(store.root, 'ci', 'ci-quick');
    const exp = ciExport(store.get(c.id)!, 'Quick', 'local', (f) => readFileSync(store.abs(f), 'utf8'), outDir, store.root, '.devvy/perf/ci/ci-quick');
    mkdirSync(outDir, { recursive: true });
    for (const [f, content] of Object.entries(exp.files)) writeFileSync(join(outDir, f), content);
    // Async: the servers live in this process.
    await new Promise<void>((res, rej) => execFile('bash', [join(outDir, 'run-perf.sh')], { env: { ...k6Env(), K6: bin } }, (e) => (e ? rej(e) : res())));
    const runs = importResults(join(outDir, 'results'), store.list(), K6_VERSION);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ testId: test.id, scenario: 'Quick', environment: 'local', source: 'ci', status: 'passed', exitCode: 0 });
    expect(runs[0].endpoints[0].count).toBeGreaterThan(5);
    expect(runs[0].series.length).toBeGreaterThan(0);
  }, 60_000);
});
