/**
 * Test Plans on real k6 (opt-in: DEVVY_PERF_REAL_K6=1): a plan built in code and the JMX fixtures, converted
 * to k6 scripts and run against a local server; checks variables, extractors, assertions, controllers,
 * CSV data, the results tree, live statistics and stop/shutdown.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { downloadK6, installedPath } from '../src/core/k6/k6bin';
import { jmxToPlan } from '../src/core/plan/jmx';
import { planToK6 } from '../src/core/plan/k6gen';
import type { PlanNode } from '../src/core/plan/model';
import { runPlanLocally } from '../src/core/run/planRun';
import { RunSession, type SessionTick } from '../src/core/run/session';
import { loginPlan } from './helpers/plans';
import { startTestServer, type TestServer } from './helpers/server';

const REAL = process.env.DEVVY_PERF_REAL_K6 === '1';
const FIX = join(__dirname, 'fixtures', 'jmx');
const work = mkdtempSync(join(tmpdir(), 'dmeter-plan-'));
let bin = '';
let srv: TestServer;

async function runPlan(plan: PlanNode, name: string, files: Record<string, string> = {}, o: { secretEnv?: Record<string, string>; stopAfterMs?: number; hard?: boolean } = {}) {
  const dir = join(work, name);
  mkdirSync(dir, { recursive: true });
  const g = planToK6(plan);
  writeFileSync(join(dir, 'plan.k6.js'), g.script);
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  const s = new RunSession(name, plan.name, 'local', 500, dir);
  const ticks: SessionTick[] = [];
  const unsub = s.subscribe((t) => ticks.push(t), 200);
  const p = runPlanLocally(s, { bin, script: join(dir, 'plan.k6.js'), workDir: dir, secretEnv: o.secretEnv });
  if (o.stopAfterMs) setTimeout(() => (o.hard ? s.stop() : s.shutdown()), o.stopAfterMs);
  await p;
  unsub();
  const t = s.tick();
  const row = (l: string) => t.stats.rows.find((r) => r.label === l);
  if (process.env.DEVVY_DEBUG || t.state === 'error') console.log(name, t.state, t.message, t.log.slice(-20).join('\n'), JSON.stringify(t.stats.rows.map((r) => [r.label, r.count, r.errors])));
  return { s, t, row, ticks, g, dir };
}

describe.skipIf(!REAL)('Test Plans on real k6', () => {
  beforeAll(async () => {
    if (process.env.DEVVY_K6_BIN) bin = process.env.DEVVY_K6_BIN;
    else { const cache = process.env.DEVVY_K6_CACHE ?? join(tmpdir(), 'devvy-k6-cache'); bin = existsSync(installedPath(cache)) ? installedPath(cache) : await downloadK6(cache); }
    srv = await startTestServer();
  });
  afterAll(async () => { await srv?.close(); });

  it('runs a login flow: CSV, extractors, assertions, controllers, functions, results tree', async () => {
    const { t, row, ticks, dir } = await runPlan(loginPlan(srv.port, { threads: 2, loops: 3 }), 'login', { 'users.csv': 'user,pw\nalice,1\nbob,2\n' }, { secretEnv: { DM_TEST_PW: 'from-secret' } });
    expect(t.state).toBe('passed');
    expect(row('Login')?.count).toBe(6);
    expect(row('Login')?.errors).toBe(0);
    expect(row('Me')?.errors).toBe(0);
    expect(row('Log in and read')).toMatchObject({ kind: 'tx', count: 6, errors: 0 });
    expect(row('Item 1')?.count).toBe(6);
    expect(row('Html')?.count).toBe(12);
    expect(row('Alice only')?.count).toBe(3);
    expect(row('Check vars')).toMatchObject({ count: 6, errors: 0 });
    expect(row('Failing')).toMatchObject({ count: 6, errors: 6 });
    expect(t.stats.rows.find((r) => r.label.startsWith('Echo hi '))?.count).toBeGreaterThan(0);
    expect(t.stats.errorRows[0]).toMatchObject({ label: 'Failing', code: '500', count: 6 });
    expect(t.stats.total.count).toBe(t.stats.rows.filter((r) => r.kind !== 'tx').reduce((a, r) => a + r.count, 0));
    expect(t.stats.vusMax).toBeLessThanOrEqual(2);
    // The server saw the secret and the cookies; the CSV values went round.
    const logins = srv.bodies.filter((b) => b.path === '/login').map((b) => JSON.parse(b.body));
    expect(logins.map((l) => l.user).sort()).toEqual(['alice', 'alice', 'alice', 'bob', 'bob', 'bob']);
    expect(logins.every((l) => l.pw === 'from-secret')).toBe(true);
    const echo = srv.bodies.find((b) => b.path === '/echo')!;
    expect(echo.body).toMatch(/^u=[0-9a-f-]{36}&r=[1-9]$/);
    expect(echo.headers['x-test']).toBe('dmeter');
    // The results tree: full samples, bounded.
    expect(t.samplesTotal).toBeGreaterThan(10);
    expect(t.samples.length).toBe(t.samplesTotal);
    expect(ticks.length).toBeGreaterThan(1);
    expect(existsSync(join(dir, 'raw.ndjson.gz'))).toBe(true);
  });

  it('records full samples, and variables in debug mode', async () => {
    const { s, t } = await runPlan(loginPlan(srv.port, { threads: 2, loops: 1, debug: true }), 'debug', { 'users.csv': 'user,pw\nalice,1\n' });
    expect(t.state).toBe('passed');
    const me = s.samples.find((x) => x.label === 'Me')!;
    expect(me.vu).toBe(1);
    expect(me.reqHeaders).toMatchObject({ Authorization: 'Bearer tok-alice' });
    expect(me.body).toContain('"user":"alice"');
    expect(me.vars?.token).toBe('tok-alice');
    expect(s.samples.every((x) => x.vu === 1)).toBe(true);
    const fail = s.samples.find((x) => x.label === 'Failing')!;
    expect(fail).toMatchObject({ ok: false, code: '500' });
  });

  it.each(['shop', 'soap', 'graphql'])('runs the %s.jmx fixture', async (f) => {
    const src = readFileSync(join(FIX, `${f}.jmx`), 'utf8').replace(/8080/g, String(srv.port));
    const { plan } = jmxToPlan(src);
    const { t, row } = await runPlan(plan, `fx-${f}`, { 'users.csv': 'user,pw\nann,1\nbob,2\ncid,3\n' }, { secretEnv: { DM_HEADER_AUTHORIZATION: 'x', DM_AUTH_CALC_127_0_0_1: 'pw' } });
    expect(['passed', 'failed']).toContain(t.state);
    if (f === 'shop') {
      expect(row('POST /login')).toMatchObject({ count: 10, errors: 0 });
      expect(row('GET /me')).toMatchObject({ count: 10, errors: 0 });
      expect(row('Log in')).toMatchObject({ kind: 'tx', count: 10, errors: 0 });
      expect(row('GET /item')?.count).toBe(30);
      expect(row('POST /checkout')).toMatchObject({ count: 10, errors: 0 });
      expect(row('Audit row (JDBC)')).toBeUndefined();
    }
    if (f === 'soap') {
      expect(row('Warm up call')?.count).toBe(1);
      expect(row('Add')!.count).toBeGreaterThan(3);
      expect(row('Add')!.errors).toBe(0);
      expect(row('Debug Sampler')?.count).toBe(4);
      expect((row('Ping A')?.count ?? 0) + (row('Ping B')?.count ?? 0)).toBeGreaterThan(3);
      expect(t.stats.elapsed).toBeLessThan(15);
    }
    if (f === 'graphql') {
      expect(row('user query')!.count).toBeGreaterThan(5);
      expect(row('user query')!.errors).toBe(0);
      expect(row('Health')!.count).toBe(row('user query')!.count * 2);
      expect(row('second')!.count).toBe(row('user query')!.count);
      expect(row('first')).toBeUndefined();
      expect(row('Compute')!.errors).toBe(0);
    }
  });

  it('stops (hard) and shuts down (graceful) a running plan', async () => {
    const plan = loginPlan(srv.port, { threads: 2, loops: -1 });
    const tg = plan.children.find((c) => c.type === 'ThreadGroup')!;
    tg.props.scheduler = true; tg.props.duration = '60';
    const a = await runPlan(plan, 'stop', { 'users.csv': 'user\nzed\n' }, { stopAfterMs: 2500, hard: true });
    expect(a.t.state).toBe('stopped');
    expect(a.t.stats.count).toBeGreaterThan(0);
    expect(a.t.stats.elapsed).toBeLessThan(15);
    const b = await runPlan(plan, 'shutdown', { 'users.csv': 'user\nzed\n' }, { stopAfterMs: 2500 });
    expect(b.t.state).toBe('stopped');
    expect(b.t.stats.elapsed).toBeLessThan(40);
  });
});
