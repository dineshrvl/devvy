/**
 * Distributed runs for real (opt-in: DMETER_DIST_TEST=1, as root on Linux with OpenSSH's sshd and k6):
 * two local sshd "nodes", each logging in as its own user; one reached directly with a key, the other
 * through the first as a jump host with a password. Covers host-key pinning, Test connection, installing
 * k6 on the nodes (upload, checksum checked on the node), a split run with execution segments and live
 * per-node aggregation, a reverse tunnel, and a node failing mid-run.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { downloadK6, installedPath, sha256 } from '../src/core/k6/k6bin';
import { runDistributed } from '../src/core/distributed/distRun';
import { MemoryKnownHosts, hostKeyId } from '../src/core/distributed/knownHosts';
import { installK6, testConnection } from '../src/core/distributed/nodeOps';
import { secretKey, type NodeConfig, type SecretStore } from '../src/core/distributed/nodes';
import { connectNode, HostKeyError, type ConnectHooks } from '../src/core/distributed/ssh';
import { planToK6 } from '../src/core/plan/k6gen';
import { RunSession, SessionRegistry } from '../src/core/run/session';
import { connectNode as connect2 } from '../src/core/distributed/ssh';
import { stopRunCommand } from '../src/core/distributed/remote';
import { addPendingStop, pendingStopsFor } from '../src/core/run/recover';
import { loginPlan } from './helpers/plans';
import { PlanStats } from '../src/core/run/planStats';
import { inspectScript, pickNodes, prepareScript } from '../src/core/script/scriptRun';
import { loadQpt } from '../src/core/suite/qpt';
import { runSuite } from '../src/core/suite/engine';
import { runPlanLocally } from '../src/core/run/planRun';
import { writeFileSync } from 'node:fs';
import { startTestServer, type TestServer } from './helpers/server';
import { canRunSshd, ensureUser, freePort, makeClientKey, startSshd, type Sshd } from './helpers/sshd';

const ON = process.env.DMETER_DIST_TEST === '1' && canRunSshd();
const dir = mkdtempSync(join(tmpdir(), 'dmeter-dist-'));
const secrets = new Map<string, string>();
const secretStore: SecretStore = { get: async (k) => secrets.get(k), set: async (k, v) => { secrets.set(k, v); }, delete: async (k) => { secrets.delete(k); } };
const known = new MemoryKnownHosts();
const asked: string[] = [];
const hooks: ConnectHooks = { knownHosts: known, secrets: secretStore, confirmHostKey: async (h, k) => { asked.push(`${h} ${k.fingerprint}`); return true; } };
let a: Sshd, b: Sshd, srv: TestServer, k6Bin = '';
let n1: NodeConfig, n2: NodeConfig;
const U1 = 'dmeter-n1', U2 = 'dmeter-n2';
let home1 = '', home2 = '';

describe.skipIf(!ON)('distributed runs over SSH (two local nodes)', () => {
  beforeAll(async () => {
    k6Bin = process.env.DEVVY_K6_BIN ?? (existsSync(installedPath(join(tmpdir(), 'devvy-k6-cache'))) ? installedPath(join(tmpdir(), 'devvy-k6-cache')) : await downloadK6(join(tmpdir(), 'devvy-k6-cache')));
    home1 = ensureUser(U1, 'pw-one');
    home2 = ensureUser(U2, 'pw-two');
    for (const h of [home1, home2]) execFileSync('rm', ['-rf', join(h, '.dmeter')]);
    const { key, pub } = makeClientKey(dir);
    a = await startSshd(dir, 'a', pub);
    b = await startSshd(dir, 'b', pub);
    n1 = { id: 'n1', name: 'node-1', host: '127.0.0.1', port: a.port, user: U1, auth: 'key', keyPath: key, labels: ['local'], maxVUs: 50 };
    n2 = { id: 'n2', name: 'node-2', host: '127.0.0.1', port: b.port, user: U2, auth: 'password', labels: ['local'], maxVUs: 50, jump: { host: '127.0.0.1', port: a.port, user: U1, auth: 'key', keyPath: key } };
    secrets.set(secretKey('n2', 'password'), 'pw-two');
    srv = await startTestServer();
  }, 120_000);
  afterAll(async () => { a?.stop(); b?.stop(); await srv?.close(); });

  it('asks about an unknown host key once, pins it, and refuses a changed one', async () => {
    const c = await connectNode(n1, hooks);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(new RegExp(`^\\[127\\.0\\.0\\.1\\]:${a.port} SHA256:[A-Za-z0-9+/]{43}$`));
    const fpFile = execFileSync('ssh-keygen', ['-lf', join(dir, 'a_host_ed25519.pub')], { encoding: 'utf8' }).split(' ')[1];
    expect(known.get(hostKeyId('127.0.0.1', a.port))?.fingerprint).toBe(fpFile);
    c.close();
    (await connectNode(n1, hooks)).close();
    expect(asked).toHaveLength(1);
    const real = known.get(hostKeyId('127.0.0.1', a.port))!;
    known.set(hostKeyId('127.0.0.1', a.port), { ...real, fingerprint: 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
    await expect(connectNode(n1, hooks)).rejects.toThrow(/has CHANGED/);
    await expect(connectNode(n1, hooks)).rejects.toBeInstanceOf(HostKeyError);
    known.set(hostKeyId('127.0.0.1', a.port), real);
    await expect(connectNode({ ...n1, id: 'x' }, { ...hooks, confirmHostKey: undefined, knownHosts: new MemoryKnownHosts() })).rejects.toThrow(/not known yet/);
  });

  it('tests the connection and installs k6 on both nodes (one through the jump host), checksum checked on the node', async () => {
    // An archive laid out like the release, with its own checksum (the real one is pinned for the real file).
    const staging = join(dir, 'k6-v2.4.0-linux-amd64');
    mkdirSync(staging, { recursive: true });
    cpSync(k6Bin, join(staging, 'k6'));
    execFileSync('tar', ['-czf', join(dir, 'k6.tar.gz'), '-C', dir, 'k6-v2.4.0-linux-amd64']);
    const archive = readFileSync(join(dir, 'k6.tar.gz'));
    const asset = { file: 'k6-v2.4.0-linux-amd64.tar.gz', sha256: sha256(archive), url: 'https://github.com/grafana/k6/releases/download/v2.4.0/k6-v2.4.0-linux-amd64.tar.gz' };
    for (const n of [n1, n2]) {
      const c = await connectNode(n, hooks);
      const before = await testConnection(c);
      expect(before).toMatchObject({ os: 'Linux', k6Ok: false });
      expect(before.cpus).toBeGreaterThan(0);
      expect(before.memMB).toBeGreaterThan(0);
      expect(Math.abs(before.clockOffsetMs)).toBeLessThan(1500);
      // A wrong checksum: refused on the node, nothing installed.
      await expect(installK6(c, { source: 'upload', asset: { ...asset, sha256: '0'.repeat(64) }, getArchive: async () => archive })).rejects.toThrow(/checksum mismatch/);
      expect((await testConnection(c)).k6Ok).toBe(false);
      const out = await installK6(c, { source: 'upload', asset, getArchive: async () => archive });
      expect(out).toMatch(/k6 v2\.4\.0/);
      const after = await testConnection(c);
      expect(after).toMatchObject({ k6Ok: true, k6Version: '2.4.0', k6Path: `${n === n1 ? home1 : home2}/.dmeter/bin/k6` });
      c.close();
    }
    expect(existsSync(join(home2, '.dmeter/bin/k6'))).toBe(true);
  }, 120_000);

  it('splits a plan over two nodes (execution segments), streams and merges the results live', async () => {
    srv.bodies.length = 0;
    const g = planToK6(loginPlan(srv.port, { threads: 4, loops: 3 }));
    const s = new RunSession('dist-1', 'Login flow', 'distributed', 500, join(dir, 'run1'));
    const ticks: number[] = [];
    s.subscribe((t) => ticks.push(t.stats.count), 300);
    await runDistributed(s, {
      runId: 'run-0001', nodes: [n1, n2], hooks, script: g.script, files: [{ name: 'users.csv', data: Buffer.from('user,pw\nann,1\nbob,2\ncid,3\ndan,4\n') }],
      secretEnv: { DM_TEST_PW: 'node-secret' }, workDir: join(dir, 'run1'), thresholds: [{ metric: 'dmeter_errors{name:Login}', expr: 'rate<0.01' }, { metric: 'dmeter_sample', expr: 'p(95)<5000' }],
    });
    const t = s.tick();
    if (t.state !== 'passed') console.log(t.message, t.log.join('\n'));
    expect(t.state).toBe('passed');
    expect(t.nodes!.map((n) => [n.name, n.state, n.segment])).toEqual([['node-1', 'finished', '0:1/2'], ['node-2', 'finished', '1/2:1']]);
    const row = (l: string) => t.stats.rows.find((r) => r.label === l);
    expect(row('Login')).toMatchObject({ count: 12, errors: 0 });
    expect(row('Failing')).toMatchObject({ count: 12, errors: 12 });
    expect(t.stats.nodes.map((n) => [n.source, n.count > 0])).toEqual([['node-1', true], ['node-2', true]]);
    expect(t.stats.nodes[0].count + t.stats.nodes[1].count).toBe(t.stats.total.count);
    expect(t.thresholds).toEqual([{ metric: 'dmeter_errors{name:Login}', expr: 'rate<0.01', ok: true }, { metric: 'dmeter_sample', expr: 'p(95)<5000', ok: true }]);
    // CSV lines interleave over the nodes: every user logged in 3 times.
    const users = srv.bodies.filter((x) => x.path === '/login').map((x) => JSON.parse(x.body));
    expect(users.map((u) => u.user).sort()).toEqual(['ann', 'ann', 'ann', 'bob', 'bob', 'bob', 'cid', 'cid', 'cid', 'dan', 'dan', 'dan']);
    expect(users.every((u) => u.pw === 'node-secret')).toBe(true);
    expect(new Set(s.samples.map((x) => x.source))).toEqual(new Set(['node-1', 'node-2']));
    expect(existsSync(join(dir, 'run1', 'raw-node-1.ndjson.gz')) && existsSync(join(dir, 'run1', 'raw-node-2.ndjson.gz'))).toBe(true);
    expect(existsSync(join(home1, '.dmeter/runs/run-0001'))).toBe(false);
    // The secret is in no file on the nodes and was never on a command line.
    expect(() => execFileSync('grep', ['-rl', 'node-secret', join(home1, '.dmeter'), join(home2, '.dmeter')], { encoding: 'utf8' })).toThrow();
  }, 120_000);

  it('runs any k6 script (local modules, data files, groups, a custom step timing) split 3:1 by weights', async () => {
    const proj = join(dir, 'proj');
    mkdirSync(join(proj, 'tests', 'lib'), { recursive: true }); mkdirSync(join(proj, 'data'), { recursive: true });
    writeFileSync(join(proj, 'data', 'ids.csv'), 'id\n7\n8\n');
    writeFileSync(join(proj, 'tests', 'lib', 'api.js'), `import http from 'k6/http';\nconst ids = open('../../data/ids.csv').split('\\n').slice(1).filter(Boolean);\nexport const get = (i) => http.get(__ENV.BASE + '/item?id=' + ids[i % ids.length], { tags: { name: 'GET /item/:id' } });\n`);
    writeFileSync(join(proj, 'tests', 'journey.js'), `import http from 'k6/http';\nimport { group } from 'k6';\nimport { Trend } from 'k6/metrics';\nimport { get } from './lib/api.js';\nconst journey = new Trend('journey_time', true);\nexport const options = { scenarios: { j: { executor: 'shared-iterations', vus: 4, iterations: 400 } }, thresholds: { journey_time: ['p(95)<5000'], http_req_failed: ['rate<0.01'] } };\nexport default function () { const t0 = Date.now(); group('step one', () => { get(__ITER); }); http.post(__ENV.BASE + '/login', JSON.stringify({ user: 'ann', pw: '1' }), { headers: { 'Content-Type': 'application/json' }, tags: { name: 'POST /login' } }); journey.add(Date.now() - t0); }\n`);
    const prep = prepareScript(join(proj, 'tests', 'journey.js'));
    expect(prep.errors).toEqual([]);
    expect(prep.bundle.files.map((x) => x.name).sort()).toEqual(['data/ids.csv', 'tests/journey.js', 'tests/lib/api.js']);
    const vars = { BASE: srv.url };
    const info = await inspectScript(k6Bin, join(proj, 'tests', 'journey.js'), {}, vars);
    expect(info.thresholds).toEqual(expect.arrayContaining([{ metric: 'journey_time', expr: 'p(95)<5000' }, { metric: 'http_req_failed', expr: 'rate<0.01' }]));
    const { nodes, weights } = pickNodes([n1, n2], { 'node-1': 75, 'node-2': 25 });
    const s = new RunSession('dist-script', 'journey.js', 'distributed', 0, join(dir, 'run-script'));
    s.stats = new PlanStats('k6');
    await runDistributed(s, { runId: 'run-0010', nodes, weights, hooks, script: prep.source, scriptName: prep.bundle.entry, files: prep.bundle.files, vars, workDir: join(dir, 'run-script'), thresholds: info.thresholds });
    const t = s.tick();
    if (t.state !== 'passed') console.log(t.message, t.log.join('\n'));
    expect(t.state).toBe('passed');
    expect(t.nodes!.map((n) => n.segment)).toEqual(['0:3/4', '3/4:1']);
    const row = (l: string) => t.stats.rows.find((r) => r.label === l);
    expect(row('GET /item/:id')).toMatchObject({ count: 400, kind: 'http' });
    expect(row('POST /login')).toMatchObject({ count: 400 });
    expect(row('group ::step one')).toMatchObject({ count: 400, kind: 'group' });
    expect(row('journey_time')).toMatchObject({ count: 400, kind: 'step' });
    expect(t.stats.total.count).toBe(800);
    const per = Object.fromEntries(t.stats.nodes.map((n) => [n.source, n.count]));
    expect(per).toEqual({ 'node-1': 600, 'node-2': 200 });
    expect(t.thresholds.map((x) => x.ok)).toEqual([true, true]);
  });

  it('runs a QPT suite: weighted agents, per-agent concurrency, a Python step on a node, one merged run', async () => {
    const d = join(dir, 'suite');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'performance_scripts.py'), 'import os, socket\ndef node_check(context):\n    return {"success": True, "users": context["n"], "home_set": 1 if os.environ.get("HOME") else 0}\n');
    const yml = `test_info:\n  test_suite_name: Regions\nworkflows:\n  regional_load:  # load\n    iterations: 3\n    steps:\n      - name: login\n        action: api_call\n        method: POST\n        url: "${srv.url}/login"\n        body: { user: "ann" }\n        threads: 10\n        agent:\n          node-1: { weight: 60 }\n          node-2: { weight: 40 }\n      - name: item\n        action: api_call\n        url: "${srv.url}/item?id=1"\n        agent:\n          node-1: { concurrency: 2 }\n          node-2: { concurrency: 5 }\n  checks:\n    steps:\n      - name: node_check\n        agent: node-2\n        threads: 2\n        iterations: 2\n        context: { n: 7 }\nthresholds:\n  "step{step:login}": ["p(95)<5000"]\n`;
    writeFileSync(join(d, 'suite.yml'), yml);
    const suite = loadQpt(yml, join(d, 'suite.yml'));
    const s = new RunSession('suite-1', suite.name, 'distributed', 0, join(dir, 'run-suite'));
    s.stats = new PlanStats('k6');
    await runSuite(s, suite, { k6Bin: async () => k6Bin, runLocal: runPlanLocally, runDistributed, prepareScript, inspectScript, hooks, nodes: [n1, n2] });
    const t = s.tick();
    if (t.state !== 'passed') console.log(t.message, t.log.join('\n'));
    expect(t.state).toBe('passed');
    const row = (l: string) => t.stats.rows.find((r) => r.label === l);
    expect(row('login')).toMatchObject({ count: 30, errors: 0 });
    expect(row('item')).toMatchObject({ count: 21 });
    expect(row('step: node_check')).toMatchObject({ count: 4, errors: 0 });
    expect(row('result: node_check · users')).toMatchObject({ count: 4, avg: 7 });
    expect(row('journey: regional_load')?.count).toBeGreaterThan(0);
    const per = Object.fromEntries(t.stats.nodes.map((n) => [n.source, n.count]));
    // login 6+4 threads × 3, item 2+5 threads × 3, node_check 2×2 on node-2.
    expect(per['node-1']).toBe(18 + 6);
    expect(per['node-2']).toBe(12 + 15 + 4);
    expect(t.thresholds.map((x) => x.ok)).toEqual([true]);
  });

  it.skipIf(!process.env.DMETER_TEMPORAL)('runs Temporal workflows from both nodes against a real cluster (DMETER_TEMPORAL=host:port with an Echo worker on echo-q)', async () => {
    const yml = `name: Temporal from nodes\nrepeat: 4\nsteps:\n  - temporal: ${process.env.DMETER_TEMPORAL}\n    workflow: Echo\n    task_queue: echo-q\n    input: {"name": "node"}\n    users: 6\n    on: node-1=2, node-2=1\n`;
    const suite = loadQpt(yml, join(dir, 'temporal.suite.yml'));
    const s = new RunSession('suite-t', suite.name, 'distributed', 0, join(dir, 'run-temporal'));
    s.stats = new PlanStats('k6');
    await runSuite(s, suite, { k6Bin: async () => k6Bin, runLocal: runPlanLocally, runDistributed, prepareScript, inspectScript, hooks, nodes: [n1, n2] });
    const t = s.tick();
    if (t.state !== 'passed') console.log(t.message, t.log.join('\n'));
    expect(t.state).toBe('passed');
    const row = (l: string) => t.stats.rows.find((r) => r.label === l);
    expect(row('step: Echo · end to end')).toMatchObject({ count: 24, errors: 0 });
    expect(row('step: Echo · activity task schedule-to-start')!.count).toBe(24);
    expect(Object.fromEntries(t.stats.nodes.map((x) => [x.source, x.count]))).toEqual({ 'node-1': 16, 'node-2': 8 });
  }, 180_000);

  it('reaches a target only this machine can see through a reverse tunnel', async () => {
    const remotePort = await freePort();
    const g = planToK6(loginPlan(remotePort, { threads: 1, loops: 2 }));
    const s = new RunSession('dist-2', 'Tunnel', 'distributed', 100, join(dir, 'run2'));
    const before = srv.hits.get('/login') ?? 0;
    await runDistributed(s, { runId: 'run-0002', nodes: [n2], hooks, script: g.script, files: [{ name: 'users.csv', data: Buffer.from('user\nzoe\n') }], workDir: join(dir, 'run2'), tunnels: [{ remotePort, host: '127.0.0.1', port: srv.port }] });
    expect(s.state).toBe('passed');
    expect((srv.hits.get('/login') ?? 0) - before).toBe(2);
    expect(s.logTail.join('\n')).toMatch(new RegExp(`tunnel: node 127\\.0\\.0\\.1:${remotePort} → 127\\.0\\.0\\.1:${srv.port}`));
  }, 120_000);

  it('goes on when a node fails mid-run, and stops the others on request', async () => {
    const plan = loginPlan(srv.port, { threads: 2, loops: -1 });
    const tg = plan.children.find((c) => c.type === 'ThreadGroup')!;
    tg.props.scheduler = true; tg.props.duration = '60';
    const g = planToK6(plan);
    const s = new RunSession('dist-3', 'Failure', 'distributed', 100, join(dir, 'run3'));
    const p = runDistributed(s, { runId: 'run-0003', nodes: [n1, n2], hooks, script: g.script, files: [{ name: 'users.csv', data: Buffer.from('user\nzed\n') }], workDir: join(dir, 'run3') });
    await new Promise((r) => setTimeout(r, 4000));
    expect(s.state).toBe('running');
    execFileSync('pkill', ['-KILL', '-u', U2]);
    await new Promise((r) => setTimeout(r, 3000));
    const mid = s.tick();
    expect(mid.nodes!.find((n) => n.name === 'node-2')!.state).toBe('failed');
    expect(mid.nodes!.find((n) => n.name === 'node-1')!.state).toBe('running');
    const c1 = mid.stats.nodes.find((n) => n.source === 'node-1')!.count;
    await new Promise((r) => setTimeout(r, 1500));
    expect(s.tick().stats.nodes.find((n) => n.source === 'node-1')!.count).toBeGreaterThan(c1);
    s.stop();
    await p;
    const t = s.tick();
    expect(t.state).toBe('error');
    expect(t.message).toMatch(/node-2: (lost the connection|k6 exited)/);
    expect(t.nodes!.find((n) => n.name === 'node-1')!.state).toBe('stopped');
    expect(t.stats.elapsed).toBeLessThan(30);
    // k6 is gone from node 1 too.
    await new Promise((r) => setTimeout(r, 500));
    expect(() => execFileSync('pgrep', ['-u', U1, '-x', 'k6'])).toThrow();
  }, 120_000);

  it('closing the editor mid-run (abortAll, as deactivate does) leaves no k6 and no run folder on the nodes, within the budget', async () => {
    const plan = loginPlan(srv.port, { threads: 2, loops: -1 });
    const tg = plan.children.find((c) => c.type === 'ThreadGroup')!;
    tg.props.scheduler = true; tg.props.duration = '120';
    const g = planToK6(plan);
    const reg = new SessionRegistry();
    const s = reg.add(new RunSession('dist-4', 'Abort', 'distributed', {}, join(dir, 'run4')));
    const p = runDistributed(s, { runId: 'run-0004', nodes: [n1, n2], hooks, script: g.script, files: [{ name: 'users.csv', data: Buffer.from('user\nzed\n') }], workDir: join(dir, 'run4'), locksDir: join(dir, 'locks') });
    for (let i = 0; i < 100 && s.state !== 'running'; i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 1500));
    expect(execFileSync('pgrep', ['-u', U1, '-x', 'k6']).toString().trim()).toMatch(/^\d+$/);
    const t0 = Date.now();
    await reg.abortAll(4500);
    const took = Date.now() - t0;
    await p;
    expect(took).toBeLessThan(4500);
    expect(s.state).toBe('stopped');
    for (const u of [U1, U2]) expect(() => execFileSync('pgrep', ['-u', u, '-x', 'k6'])).toThrow();
    expect(existsSync(join(home1, '.dmeter/runs/run-0004'))).toBe(false);
    expect(existsSync(join(home2, '.dmeter/runs/run-0004'))).toBe(false);
    expect(existsSync(join(dir, 'locks', 'run-0004.json'))).toBe(false);
  }, 60_000);

  it('stops a run left on a node by a crashed controller (by run id, from its pid file) on the next connect', async () => {
    // A run started by "another controller" that then vanished: launch it by hand and drop the connection's stdin owner.
    const plan = loginPlan(srv.port, { threads: 1, loops: -1 });
    const tg = plan.children.find((c) => c.type === 'ThreadGroup')!;
    tg.props.scheduler = true; tg.props.duration = '300';
    const c = await connect2(n1, hooks);
    const { launcherScript, mkdirCommand, startCommand, q } = await import('../src/core/distributed/remote');
    await c.exec(mkdirCommand('run-0005'));
    await c.put('.dmeter/runs/run-0005/launch.sh', launcherScript(), 0o700);
    await c.put('.dmeter/runs/run-0005/plan.k6.js', planToK6(plan).script, 0o600);
    await c.put('.dmeter/runs/run-0005/users.csv', 'user\nzed\n', 0o600);
    // nohup + its own stdin: survives the connection, as a k6 would whose watcher never got EOF.
    const cmd = startCommand({ runId: 'run-0005', script: 'plan.k6.js', segment: '0:1', sequence: '0,1', nodeIndex: 0, nodeCount: 1, apiPort: 41555 });
    await c.exec(`( (echo; sleep 600) | sh -c ${q(cmd)}) >/dev/null 2>&1 </dev/null & sleep 1; cat .dmeter/runs/run-0005/k6.pid`, { timeoutMs: 10_000 });
    c.close();
    for (let i = 0; i < 30 && !existsSync(join(home1, '.dmeter/runs/run-0005/k6.pid')); i++) await new Promise((r) => setTimeout(r, 100));
    const pid = Number(readFileSync(join(home1, '.dmeter/runs/run-0005/k6.pid'), 'utf8'));
    expect(readFileSync(`/proc/${pid}/cmdline`, 'utf8')).toContain('DMETER_RUN_ID=run-0005');
    // The controller's lock said run-0005 used node n1: recorded as a stop to send on the next connect.
    addPendingStop(join(dir, 'locks'), 'n1', 'run-0005');
    const s = new RunSession('dist-5', 'Next', 'distributed', {}, join(dir, 'run5'));
    const g = planToK6(loginPlan(srv.port, { threads: 1, loops: 1 }));
    await runDistributed(s, { runId: 'run-0006', nodes: [n1], hooks, script: g.script, files: [{ name: 'users.csv', data: Buffer.from('user\nzed\n') }], workDir: join(dir, 'run5'), locksDir: join(dir, 'locks') });
    expect(s.tick().log.join('\n')).toContain('stopped run run-0005');
    expect(existsSync(`/proc/${pid}`)).toBe(false);
    expect(existsSync(join(home1, '.dmeter/runs/run-0005'))).toBe(false);
    expect(pendingStopsFor(join(dir, 'locks'), 'n1')).toEqual([]);
    expect(stopRunCommand('run-0005')).toContain("grep -q 'DMETER_RUN_ID=run-0005'");
    try { execFileSync('pkill', ['-u', U1, '-x', 'sleep']); } catch { /* none */ }
  }, 90_000);
});
