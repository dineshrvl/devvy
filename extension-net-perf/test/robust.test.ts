/**
 * Footprint and lifecycle: bounded memory of the aggregator, the tick rate a page gets, the results-tree
 * caps, process-tree stops, and (with real k6: DEVVY_PERF_REAL_K6=1) stop escalation, closing the editor
 * mid-run, crash recovery of an interrupted run, and k6 exit codes in plain words.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { downloadK6, installedPath } from '../src/core/k6/k6bin';
import { planToJmx } from '../src/core/plan/jmx';
import { planToK6 } from '../src/core/plan/k6gen';
import { PlanStats, MAX_BUCKETS } from '../src/core/run/planStats';
import { runPlanLocally } from '../src/core/run/planRun';
import { commandLine, exitMessage, findOrphans, isAlive, spawnTree, TreeStopper, writeLock } from '../src/core/run/proc';
import { recoverOrphans } from '../src/core/run/recover';
import { RunSession, SessionRegistry, TickPump } from '../src/core/run/session';
import { MemoryWatchdog } from '../src/core/run/watchdog';
import { PlanHost } from '../src/core/app/planHost';
import type { ToPlanPage } from '../src/ui/planProtocol';
import { loginPlan } from './helpers/plans';
import { startTestServer, type TestServer } from './helpers/server';

const gc = (globalThis as { gc?: () => void }).gc;
const heap = () => { gc?.(); gc?.(); return process.memoryUsage().heapUsed; };
const MB = 1024 * 1024;
export const measured: Record<string, number> = {};

describe('bounded memory', () => {
  it('aggregates 5 million samples with < 30 MB heap growth', () => {
    const s = new PlanStats();
    const t0 = Date.UTC(2026, 0, 1);
    const labels = Array.from({ length: 20 }, (_, i) => `Sampler ${i}`);
    // Warm up (JIT, first maps), then measure.
    for (let i = 0; i < 20_000; i++) s.line(`{"type":"Point","metric":"dmeter_sample","data":{"time":"${new Date(t0).toISOString()}","value":${(i % 997) + 1},"tags":{"name":"${labels[i % 20]}","ok":"true","proto":"http"}}}`);
    const before = heap();
    const N = 5_000_000;
    let peak = 0;
    for (let i = 0; i < N; i++) {
      // 5 M samples over ~14 h of run time (one every 10 ms): also exercises the time-bucket coarsening.
      const t = new Date(t0 + i * 10).toISOString();
      const ok = i % 50 ? 'true' : 'false';
      s.line(`{"type":"Point","metric":"dmeter_sample","data":{"time":"${t}","value":${((i * 7919) % 2000) + 1},"tags":{"name":"${labels[i % 20]}","ok":"${ok}","proto":"http"${ok === 'false' ? ',"code":"500"' : ''}}}}`);
      if (i % 1_000_000 === 0) { const h = heap() - before; if (h > peak) peak = h; }
    }
    const growth = heap() - before;
    peak = Math.max(peak, growth);
    measured.aggregatorHeapGrowthMB = growth / MB;
    measured.aggregatorPeakGrowthMB = peak / MB;
    const t = s.tick();
    expect(t.total.count).toBe(N + 20_000);
    expect(t.errors).toBe(N / 50);
    expect(s.bucketCount).toBeLessThanOrEqual(MAX_BUCKETS);
    expect(s.bucketSeconds).toBeGreaterThan(1);
    expect(t.series.t.length).toBeLessThanOrEqual(300);
    expect(t.total.p95).toBeGreaterThan(1800);
    expect(t.total.p95).toBeLessThan(2000);
    console.log(`aggregator: 5M samples, heap growth ${(growth / MB).toFixed(1)} MB (peak ${(peak / MB).toFixed(1)} MB), ${s.bucketCount} buckets of ${s.bucketSeconds} s`);
    if (gc) expect(peak).toBeLessThan(30 * MB);
  }, 300_000);

  it('caps labels, the results tree (count, body size, total) and drops it on a memory trip', () => {
    const s = new PlanStats();
    for (let i = 0; i < 3000; i++) s.line(JSON.stringify({ type: 'Point', metric: 'dmeter_sample', data: { time: new Date(1e12 + i).toISOString(), value: 1, tags: { name: `GET /item/${i}`, ok: 'true', proto: 'http' } } }));
    expect(s.labelCount).toBe(1001);
    expect(s.tick().rows.find((r) => r.label === '(other labels)')!.count).toBe(2000);

    const r = new RunSession('x', 'x', 'local');
    const big = 'b'.repeat(200 * 1024);
    for (let i = 0; i < 300; i++) r.addSample(JSON.stringify({ label: 'L', ok: true, body: i < 5 ? big : 'small', time: 1 }), 'local');
    expect(r.samples.length).toBe(200);
    expect(r.samples[0].body!.length).toBeLessThan(64 * 1024 + 100);
    const r2 = new RunSession('y', 'y', 'local', { max: 10_000, totalBytes: 1 * MB });
    for (let i = 0; i < 1000; i++) r2.addSample(JSON.stringify({ label: 'L', ok: true, body: big, time: 1 }), 'local');
    expect(r2.samples.length).toBeLessThan(20);
    expect(r2.samplesDropped).toBe('full');

    let h = 100;
    const r3 = new RunSession('z', 'z', 'local');
    r3.addSample(JSON.stringify({ label: 'L', ok: true, time: 1 }), 'local');
    const w = new MemoryWatchdog(50, (g) => r3.dropSamples(`grew ${g}`), () => h);
    w.start(); h = 120; w.check(); expect(r3.samples).toHaveLength(1); h = 200; w.check(); w.stop();
    expect(r3.samples).toHaveLength(0);
    expect(r3.tick().samplesDropped).toMatch(/grew/);
  });
});

describe('ticks to the page', () => {
  it('sends at most one tick per second, never a backlog, nothing while hidden, a snapshot when shown', () => {
    vi.useFakeTimers();
    try {
      const sent: number[] = [];
      let n = 0;
      const pump = new TickPump(() => ++n, () => sent.push(Date.now()), 1000);
      pump.start(true);
      // 10 000 changes over 10 s.
      for (let i = 0; i < 10_000; i++) { pump.poke(); vi.advanceTimersByTime(1); }
      expect(sent.length).toBeLessThanOrEqual(11);
      for (let i = 1; i < sent.length; i++) expect(sent[i] - sent[i - 1]).toBeGreaterThanOrEqual(1000);
      pump.setVisible(false);
      const k = sent.length;
      for (let i = 0; i < 5000; i++) { pump.poke(); vi.advanceTimersByTime(1); }
      expect(sent.length).toBe(k);
      pump.setVisible(true);
      vi.advanceTimersByTime(1);
      expect(sent.length).toBe(k + 1);
      pump.setVisible(false); pump.setVisible(true); pump.setVisible(false); pump.setVisible(true);
      vi.advanceTimersByTime(999);
      expect(sent.length).toBeLessThanOrEqual(k + 2);
      pump.dispose();
      vi.advanceTimersByTime(5000);
      expect(sent.length).toBeLessThanOrEqual(k + 2);
    } finally { vi.useRealTimers(); }
  });

  it('a session sends its last tick at once, and stops ticking when nobody listens', async () => {
    const s = new RunSession('t', 't', 'local');
    s.state = 'running';
    const got: string[] = [];
    const un = s.subscribe((t) => got.push(t.state), 1000);
    s.emit(); s.emit(); s.emit();
    s.finish('passed');
    expect(got).toEqual(['running', 'passed']);
    un();
    expect(s.listenerCount).toBe(0);
  });
});

describe.skipIf(process.platform === 'win32')('process trees', () => {
  it('escalates SIGINT → SIGTERM → SIGKILL and ends the whole group', async () => {
    // A parent that ignores INT and TERM, with a grandchild that does too.
    const child = spawnTree('sh', ['-c', 'trap "" INT TERM; sh -c \'trap "" INT TERM; sleep 300\' & sleep 300 & wait'], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 300));
    const pids = execFileSync('pgrep', ['-g', String(child.pid)]).toString().trim().split('\n').map(Number);
    expect(pids.length).toBeGreaterThanOrEqual(3);
    const st = new TreeStopper(child);
    const t0 = Date.now();
    await st.stop({ graceMs: 300, termMs: 300 });
    expect(st.stage).toBe('SIGKILL');
    expect(Date.now() - t0).toBeLessThan(3000);
    st.sweep();
    await new Promise((r) => setTimeout(r, 100));
    for (const p of pids) expect(isAlive(p)).toBe(false);
  });

  it('plain messages for k6 exit codes', () => {
    expect(exitMessage(99)).toMatch(/thresholds/);
    expect(exitMessage(107)).toMatch(/script threw/);
    expect(exitMessage(108)).toMatch(/aborted/);
    expect(exitMessage(null, 'SIGKILL')).toMatch(/SIGKILL/);
    expect(exitMessage(42)).toBe('k6 exited with code 42.');
  });
});

const REAL = process.env.DEVVY_PERF_REAL_K6 === '1' && process.platform !== 'win32';
const work = mkdtempSync(join(tmpdir(), 'dmeter-robust-'));
let bin = '';
let srv: TestServer;
/** k6 processes of a run (by the run id on their command line). */
const k6Of = (runId: string) => readdirSync('/proc').filter((p) => /^\d+$/.test(p)).filter((p) => { try { const c = readFileSync(`/proc/${p}/cmdline`, 'utf8'); return c.includes(`DMETER_RUN_ID=${runId}`) && /k6/.test(c); } catch { return false; } });
const longPlan = (port: number, seconds = 300) => {
  const plan = loginPlan(port, { threads: 3, loops: -1 });
  const tg = plan.children.find((c) => c.type === 'ThreadGroup')!;
  tg.props.scheduler = true; tg.props.duration = String(seconds);
  return plan;
};
function prepare(name: string, script: string) {
  const dir = join(work, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'plan.k6.js'), script);
  writeFileSync(join(dir, 'users.csv'), 'user\nalice\nbob\n');
  return dir;
}

describe.skipIf(!REAL)('lifecycle with real k6', () => {
  beforeAll(async () => {
    const cache = process.env.DEVVY_K6_CACHE ?? join(tmpdir(), 'devvy-k6-cache');
    bin = process.env.DEVVY_K6_BIN ?? (existsSync(installedPath(cache)) ? installedPath(cache) : await downloadK6(cache));
    srv = await startTestServer();
  }, 120_000);
  afterAll(async () => { await srv?.close(); });

  it('stop: graceful first, then forced; no k6 left', async () => {
    // A teardown of 30 s: a graceful stop (SIGINT) lets k6 run it, so the forced stop has to cut in.
    const dir = prepare('stop', `import { sleep } from 'k6';\nexport const options = { vus: 3, duration: '5m' };\nexport default function () { sleep(1); }\nexport function teardown() { sleep(30); }\n`);
    const s = new RunSession('robust-stop', 'stop', 'local', {}, dir);
    const p = runPlanLocally(s, { bin, script: join(dir, 'plan.k6.js'), workDir: dir });
    await new Promise((r) => setTimeout(r, 1500));
    expect(k6Of('robust-stop').length).toBe(1);
    s.shutdown();
    await new Promise((r) => setTimeout(r, 1500));
    expect(s.final).toBe(false); // still finishing its iterations
    const t0 = Date.now();
    s.stop();
    await p;
    expect(Date.now() - t0).toBeLessThan(8000);
    expect(s.state).toBe('stopped');
    expect(k6Of('robust-stop')).toEqual([]);
  }, 60_000);

  it('closing the editor mid-run (abortAll, as deactivate does) leaves no k6, no lock, no temp files, within the budget', async () => {
    const dir = prepare('abort', planToK6(longPlan(srv.port)).script);
    const tmp = join(dir, '.work'); mkdirSync(tmp); writeFileSync(join(tmp, 'x'), 'temp');
    const reg = new SessionRegistry();
    const s = reg.add(new RunSession('robust-abort', 'abort', 'local', {}, dir));
    const locks = join(work, 'locks-a');
    const p = runPlanLocally(s, { bin, script: join(dir, 'plan.k6.js'), workDir: dir, locksDir: locks, tempDir: tmp });
    await new Promise((r) => setTimeout(r, 2000));
    expect(k6Of('robust-abort').length).toBe(1);
    expect(existsSync(join(locks, 'robust-abort.json'))).toBe(true);
    const t0 = Date.now();
    await reg.abortAll(4000);
    measured.abortLocalMs = Date.now() - t0;
    await p;
    expect(measured.abortLocalMs).toBeLessThan(4000);
    expect(k6Of('robust-abort')).toEqual([]);
    expect(s.state).toBe('stopped');
    expect(s.tick().stats.count).toBeGreaterThan(0);
    expect(existsSync(join(locks, 'robust-abort.json'))).toBe(false);
    expect(existsSync(tmp)).toBe(false);
    expect(existsSync(join(dir, 'raw.ndjson'))).toBe(true); // kept (not compressed: no time while closing)
  }, 60_000);

  it('after a crash of the controlling process: finds the run, stops a k6 still running, keeps partial results as Interrupted', async () => {
    const home = join(work, 'home');
    const cli = join(__dirname, '..', 'dist', 'cli.js');
    if (!existsSync(cli)) execFileSync('node', [join(__dirname, '..', 'scripts', 'build.mjs')]);
    const planDir = join(work, 'crash');
    mkdirSync(planDir, { recursive: true });
    writeFileSync(join(planDir, 'plan.jmx'), planToJmx(longPlan(srv.port)));
    writeFileSync(join(planDir, 'users.csv'), 'user\nalice\nbob\n');
    // 1. The CLI (same core as the extension host) runs the plan; it is killed with SIGKILL mid-run.
    const out = join(planDir, 'results');
    const host = spawn('node', [cli, 'run', join(planDir, 'plan.jmx'), '--out', out, '--k6', bin, '--quiet'], { env: { ...process.env, DMETER_HOME: home }, stdio: 'ignore' });
    const locks = join(home, 'locks');
    for (let i = 0; i < 100 && !(existsSync(locks) && readdirSync(locks).length); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 2500));
    const lock = JSON.parse(readFileSync(join(locks, readdirSync(locks)[0]), 'utf8'));
    expect(lock.hostPid).toBe(host.pid);
    expect(await commandLine(lock.k6Pid)).toContain(`DMETER_RUN_ID=${lock.runId}`);
    host.kill('SIGKILL');
    await new Promise((r) => host.once('exit', r));
    // k6 lost its stdout: it ends by itself on its next write (SIGPIPE) - by construction no runaway load.
    for (let i = 0; i < 50 && isAlive(lock.k6Pid); i++) await new Promise((r) => setTimeout(r, 100));
    measured.k6EndsAfterHostKillMs = isAlive(lock.k6Pid) ? -1 : 0;
    // 2. The next start finds the orphaned run and keeps its partial results.
    const rec = await recoverOrphans(locks);
    expect(rec).toHaveLength(1);
    expect(rec[0].tick.state).toBe('interrupted');
    expect(rec[0].tick.stats.count).toBeGreaterThan(0);
    expect(readFileSync(rec[0].reportPath!, 'utf8')).toContain('Interrupted');
    expect(readdirSync(locks).filter((f) => f.endsWith('.json') && f !== 'remote-stops.json')).toEqual([]);
    expect(k6Of(lock.runId)).toEqual([]);

    // 3. A k6 that does outlive its controller (output to a file, not a pipe) is found and stopped, after
    //    checking its command line names the run.
    const dir = prepare('orphan', planToK6(longPlan(srv.port)).script);
    const k6 = spawnTree(bin, ['run', '--quiet', '--out', `json=${join(dir, 'raw.ndjson')}`, '-e', 'DMETER_RUN_ID=robust-orphan', join(dir, 'plan.k6.js')], { cwd: dir, stdio: 'ignore' });
    k6.unref();
    const dead = spawn('true'); await new Promise((r) => dead.once('exit', r));
    writeLock(locks, { runId: 'robust-orphan', name: 'orphan', hostPid: dead.pid!, k6Pid: k6.pid, workDir: dir, startedAt: new Date().toISOString(), mode: 'local' });
    // A lock of a live controller (another window) is left alone.
    writeLock(locks, { runId: 'other-window', name: 'w', hostPid: process.ppid, workDir: dir, startedAt: '', mode: 'local' });
    await new Promise((r) => setTimeout(r, 2000));
    const found = await findOrphans(locks);
    expect(found.map((o) => [o.lock.runId, o.k6Running])).toEqual([['robust-orphan', true]]);
    const rec2 = await recoverOrphans(locks);
    expect(rec2[0].stoppedK6).toBe(true);
    expect(rec2[0].tick.stats.count).toBeGreaterThan(0);
    expect(isAlive(k6.pid)).toBe(false);
    expect(k6Of('robust-orphan')).toEqual([]);
  }, 90_000);

  it('the host keeps a run going when its page closes; a new page reattaches; ticks stay ≤ 1/s; the run lands in the history', async () => {
    const kv = new Map<string, unknown>();
    const saved: unknown[] = [];
    const storageDir = join(work, 'host');
    mkdirSync(storageDir, { recursive: true });
    writeFileSync(join(storageDir, 'users.csv'), 'user\nalice\nbob\n');
    const host = new PlanHost({
      kv: { get: (k, d) => (kv.has(k) ? kv.get(k) : d) as never, update: async (k, v) => { kv.set(k, v); } },
      secrets: { get: async () => 'pw', set: async () => undefined, delete: async () => undefined },
      dialogs: { openFile: async () => undefined, saveFile: async () => undefined, confirm: async () => undefined, input: async () => undefined },
      log: { info: () => undefined, error: () => undefined }, storageDir, k6Bin: async () => bin,
      saveRun: async (r) => { saved.push(r); }, settings: () => ({ rawMaxMB: 1024, resultsTreeMax: 200, heapLimitMB: 512 }),
    });
    const got1: { t: number; m: ToPlanPage }[] = [];
    const page1 = host.connect((m) => got1.push({ t: Date.now(), m }));
    await page1.receive({ type: 'ready' });
    const plan = longPlan(srv.port, 6);
    await page1.receive({ type: 'run:start', plan, target: { where: 'local' } });
    const s = host.registry.active[0];
    expect(s).toBeTruthy();
    await new Promise((r) => setTimeout(r, 2500));
    page1.dispose(); // the page closes: the run goes on
    expect(s.final).toBe(false);
    await new Promise((r) => setTimeout(r, 1000));
    const got2: { t: number; m: ToPlanPage }[] = [];
    const page2 = host.connect((m) => got2.push({ t: Date.now(), m }));
    page2.setVisible(false);
    await page2.receive({ type: 'ready' });
    await new Promise((r) => setTimeout(r, 1500));
    expect(got2.filter((x) => x.m.type === 'tick')).toHaveLength(0); // hidden: nothing
    page2.setVisible(true);
    await s.done;
    await new Promise((r) => setTimeout(r, 300));
    const ticks = got2.filter((x) => x.m.type === 'tick');
    expect(ticks.length).toBeGreaterThan(0);
    const last = ticks[ticks.length - 1].m as Extract<ToPlanPage, { type: 'tick' }>;
    expect(last.tick.id).toBe(s.id);
    expect(last.tick.state).toBe('passed');
    expect(last.tick.stats.count).toBeGreaterThan(0);
    const t1 = got1.filter((x) => x.m.type === 'tick').map((x) => x.t);
    for (let i = 2; i < t1.length; i++) expect(t1[i] - t1[i - 1]).toBeGreaterThanOrEqual(990);
    for (let i = 1; i < ticks.length - 1; i++) expect(ticks[i].t - ticks[i - 1].t).toBeGreaterThanOrEqual(990);
    expect(saved).toHaveLength(1);
    expect(existsSync(join(s.workDir!, 'report.html'))).toBe(true);
    expect(existsSync(join(s.workDir!, '.work'))).toBe(false);
    page2.dispose();
    expect(s.listenerCount).toBe(0);
  }, 60_000);

  it('k6 errors: exit code in plain words, with the stderr tail', async () => {
    const dir = prepare('exc', `export const options = { vus: 1, iterations: 1 };\nexport default function () { throw new Error('boom in the script'); }\nexport function setup() { throw new Error('setup exploded'); }\n`);
    const s = new RunSession('robust-exc', 'exc', 'local', {}, dir);
    await runPlanLocally(s, { bin, script: join(dir, 'plan.k6.js'), workDir: dir });
    expect(s.state).toBe('error');
    expect(s.message).toMatch(/script threw an error/);
    expect(s.message).toMatch(/setup exploded/);
  }, 60_000);
});

afterAll(() => { if (Object.keys(measured).length) console.log('measured', JSON.stringify(measured)); });
