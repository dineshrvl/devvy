/**
 * A distributed run. Each node gets its share of the load as a k6 execution segment. Steps:
 *   1. connect to every node (pinned host keys; jump hosts), measure each clock's offset;
 *   2. create ~/.dmeter/runs/<id> and upload the launcher, the script and the data files (SFTP);
 *   3. open the reverse tunnels asked for (node 127.0.0.1:port → this machine);
 *   4. start k6 paused on every node (secrets go through the launcher's stdin, never a command line),
 *      wait until each one's REST API answers, then resume them all at once (synchronized start);
 *   5. stream each node's NDJSON back: written to raw-<node>.ndjson here and aggregated live, per node;
 *   6. stop / shutdown fans out to every node; a node that fails mid-run is marked and the rest go on;
 *   7. remove the run folder from the nodes, close the connections, evaluate pass/fail on merged data.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ClientChannel } from 'ssh2';
import { DEFAULT_RAW_MAX, gzipFile, RawSink } from '../run/planRun';
import { removeLock, writeLock } from '../run/proc';
import { clearPendingStop, pendingStopsFor } from '../run/recover';
import type { RunSession } from '../run/session';
import { evaluateThresholds, type ThresholdSpec } from '../run/thresholds';
import { measureClock } from './nodeOps';
import type { NodeConfig } from './nodes';
import { checkEnvName, checkRelFile, cleanupCommand, launcherScript, mkdirCommand, runDir, startCommand, stopRunCommand } from './remote';
import { splitSegments, weightsFor } from './segments';
import { connectNode, type ConnectHooks, type SshConn } from './ssh';

export interface Tunnel { remotePort: number; host: string; port: number }

export interface DistRunRequest {
  runId: string;
  nodes: NodeConfig[];
  hooks: ConnectHooks;
  /** The script's source (a generated plan, or a k6 script uploaded as `scriptName`). */
  script: string;
  /** Its name in the run folder (default plan.k6.js); relative imports and open() resolve from it. */
  scriptName?: string;
  /** A script per node (same order as nodes), each with its own load: no execution segments then. */
  scripts?: string[];
  /** Share of the load per node (same order as nodes); default: the nodes' max VUs, else equal. */
  weights?: number[];
  /** More k6 outputs on every node, e.g. influxdb=http://metrics:8086/k6 (live dashboards). */
  extraOutputs?: string[];
  /** Data files (CSV, uploads, protos), by the relative name the script opens. */
  files: { name: string; data: Buffer }[];
  secretEnv?: Record<string, string>;
  vars?: Record<string, string>;
  /** Raw NDJSON of each node is written here. */
  workDir: string;
  tunnels?: Tunnel[];
  thresholds?: ThresholdSpec[];
  keepRemote?: boolean;
  /** How long nodes may take to be ready (ms). */
  readyTimeoutMs?: number;
  /** Raw NDJSON written per node at most (bytes). */
  rawMaxBytes?: number;
  /** Run locks folder: the lock lists the nodes, and runs a crashed controller left are stopped on connect. */
  locksDir?: string;
}

type NodeState = 'connecting' | 'uploading' | 'starting' | 'ready' | 'running' | 'finished' | 'failed' | 'stopped';

interface Live {
  node: NodeConfig; index: number; segment: string; sequence: string; state: NodeState; message?: string;
  conn?: SshConn; ch?: ClientChannel; pid?: number; apiPort: number; exit?: number | null; raw?: RawSink; rawPath: string; done: Promise<void>; resolveDone: () => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const safeName = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'node';

export async function runDistributed(session: RunSession, req: DistRunRequest): Promise<void> {
  if (!req.nodes.length) throw new Error('No nodes to run on.');
  for (const f of req.files) checkRelFile(f.name);
  for (const k of Object.keys(req.secretEnv ?? {})) checkEnvName(k);
  runDir(req.runId);
  fs.mkdirSync(req.workDir, { recursive: true });
  if (req.weights && req.weights.length !== req.nodes.length) throw new Error('One weight per node is needed.');
  if (req.weights?.some((w) => !(w > 0))) throw new Error('Weights must be above 0.');
  const scriptName = checkRelFile(req.scriptName ?? 'plan.k6.js');
  if (req.scripts && req.scripts.length !== req.nodes.length) throw new Error('One script per node is needed.');
  const segs = req.scripts ? req.nodes.map((_, i) => ({ index: i, from: '0', to: '1', segment: '0:1', sequence: '0,1', share: 1 / req.nodes.length })) : splitSegments(req.weights ?? weightsFor(req.nodes.map((n) => n.maxVUs)));
  const lives: Live[] = req.nodes.map((node, index) => {
    let resolveDone!: () => void;
    const done = new Promise<void>((r) => { resolveDone = r; });
    return { node, index, segment: segs[index].segment, sequence: segs[index].sequence, state: 'connecting', apiPort: 20000 + Math.floor(Math.random() * 40000), rawPath: path.join(req.workDir, `raw-${safeName(node.name)}.ndjson`), done, resolveDone };
  });
  const publish = () => { session.nodes = lives.map((l) => ({ name: l.node.name, state: l.state, vus: 0, segment: l.segment, message: l.message })); };
  const setState = (l: Live, s: NodeState, msg?: string) => { l.state = s; if (msg !== undefined) l.message = msg; session.stats.setSourceStatus(l.node.name, s, l.message); publish(); session.emit(); };
  publish();
  let stopping: 'hard' | 'graceful' | null = null;
  let started = false, aborting = false;
  if (req.locksDir) writeLock(req.locksDir, { runId: req.runId, name: session.name, hostPid: process.pid, workDir: req.workDir, startedAt: session.startedAt, mode: 'distributed', nodeIds: req.nodes.map((n) => n.id) });

  const stopNode = async (l: Live, hard: boolean) => {
    if (!l.ch || l.exit !== undefined) return;
    try { l.ch.end(); } catch { /* closed */ }
    if (hard && l.conn) {
      await sleep(3000);
      // Still running: by the run's pid file, checked against the run id, INT then KILL.
      if (l.exit === undefined && !l.conn.isClosed) await l.conn.exec(stopRunCommand(req.runId, 2), { timeoutMs: 10_000 }).catch(() => undefined);
    }
  };
  // The editor is closing: stop k6 on every node now, remove the run folders, close everything.
  session.abortFn = async () => {
    aborting = true; stopping = 'hard';
    await Promise.all(lives.map(async (l) => {
      if (l.conn && !l.conn.isClosed) await l.conn.exec(stopRunCommand(req.runId, 1), { timeoutMs: 2500 }).catch(() => undefined);
      l.conn?.close();
    }));
    await session.done;
  };
  session.stopFn = (hard) => {
    stopping = hard ? 'hard' : 'graceful';
    session.log(`${hard ? 'Stopping' : 'Shutting down'} on ${lives.length} node(s)…`);
    if (!started) return;
    for (const l of lives) void stopNode(l, hard);
  };

  // 1-4: prepare and start, all nodes in parallel.
  const prepare = async (l: Live) => {
    l.conn = await connectNode(l.node, req.hooks);
    // Runs that a crashed controller left on this node: stop them by run id.
    if (req.locksDir) for (const id of pendingStopsFor(req.locksDir, l.node.id)) {
      const r = await l.conn.exec(stopRunCommand(id, 2), { timeoutMs: 15_000 }).catch(() => null);
      if (r) { clearPendingStop(req.locksDir, l.node.id, id); if (r.stdout.includes('stopped')) session.log(`[${l.node.name}] stopped run ${id}, left running by an earlier session.`); }
    }
    const clock = await measureClock(l.conn);
    session.stats.setClockOffset(l.node.name, clock.offsetMs);
    session.log(`[${l.node.name}] connected (${clock.latencyMs} ms round trip, clock ${clock.offsetMs >= 0 ? '+' : ''}${clock.offsetMs} ms); segment ${l.segment} (${Math.round(segs[l.index].share * 1000) / 10} % of the load)`);
    setState(l, 'uploading');
    const mk = await l.conn.exec(mkdirCommand(req.runId), { timeoutMs: 30_000 });
    if (mk.code !== 0) throw new Error(mk.stderr.trim() || 'Could not create the run folder.');
    const dir = runDir(req.runId);
    await l.conn.put(`${dir}/launch.sh`, launcherScript(), 0o700);
    const scriptDir = path.posix.dirname(scriptName);
    if (scriptDir !== '.') { const r = await l.conn.exec(`mkdir -p "$HOME"/'${dir}/${scriptDir}'`); if (r.code !== 0) throw new Error(`Could not create ${scriptDir}.`); }
    await l.conn.put(`${dir}/${scriptName}`, req.scripts?.[l.index] ?? req.script, 0o600);
    for (const f of req.files) {
      if (f.name === scriptName) continue;
      if (f.name.includes('/')) { const sub = path.posix.dirname(f.name); const r = await l.conn.exec(`mkdir -p "$HOME"/'${dir}/${sub}'`); if (r.code !== 0) throw new Error(`Could not create ${sub}.`); }
      await l.conn.put(`${dir}/${f.name}`, f.data, 0o600);
    }
    for (const t of req.tunnels ?? []) {
      const p = await l.conn.forwardIn(t.remotePort, { host: t.host, port: t.port });
      session.log(`[${l.node.name}] tunnel: node 127.0.0.1:${p} → ${t.host}:${t.port} here`);
    }
    setState(l, 'starting');
    l.raw = new RawSink(l.rawPath, req.rawMaxBytes ?? DEFAULT_RAW_MAX, () => session.log(`[${l.node.name}] raw results reached their size cap; the statistics go on.`));
    const ch = await l.conn.spawn(startCommand({ runId: req.runId, script: scriptName, outputs: req.extraOutputs, segment: l.segment, sequence: l.sequence, nodeIndex: l.index, nodeCount: lives.length, apiPort: l.apiPort, k6Path: l.node.k6Path, vars: req.vars }));
    l.ch = ch;
    let errBuf = '';
    const decoder = new TextDecoder();
    ch.on('data', (d: Buffer) => {
      session.stats.push(decoder.decode(d, { stream: true }), l.node.name);
      if (l.raw && !l.raw.write(d)) { ch.pause(); l.raw.onDrain(() => ch.resume()); }
    });
    ch.stderr.on('data', (d: Buffer) => {
      errBuf += d.toString('utf8');
      const lines = errBuf.split('\n');
      errBuf = lines.pop() ?? '';
      for (const line of lines) {
        const m = /^DMETER_PID (\d+)$/.exec(line.trim());
        if (m) l.pid = Number(m[1]);
        else session.logLine(line, l.node.name);
      }
    });
    ch.on('close', (code: number | null) => {
      if (errBuf) session.logLine(errBuf, l.node.name);
      l.exit = code ?? null;
      session.stats.end(l.node.name);
      if (l.state !== 'failed') setState(l, stopping ? 'stopped' : code === 0 ? 'finished' : 'failed', code === 0 || stopping ? undefined : `k6 exited with code ${code}`);
      l.resolveDone();
    });
    void l.conn.closedPromise.then((why) => {
      if (l.exit === undefined) { setState(l, 'failed', `lost the connection: ${why}`); session.log(`[${l.node.name}] lost the connection (${why}); the other nodes go on.`); l.exit = null; l.resolveDone(); }
    });
    // Secrets through stdin, then an empty line; stdin stays open (closing it stops k6).
    const lines = Object.entries(req.secretEnv ?? {}).map(([k, v]) => `${checkEnvName(k)} ${Buffer.from(v, 'utf8').toString('base64')}\n`).join('');
    ch.write(`${lines}\n`);
    // Wait for k6's API.
    const deadline = Date.now() + (req.readyTimeoutMs ?? 60_000);
    for (;;) {
      if (l.exit !== undefined) throw new Error(`k6 stopped before the start (exit ${l.exit}). ${session.logTail.filter((x) => x.startsWith(`[${l.node.name}]`)).slice(-3).join(' ')}`);
      const r = await l.conn.http(l.apiPort, 'GET', '/v1/status').catch(() => null);
      if (r?.status === 200) break;
      if (Date.now() > deadline) throw new Error('k6 did not get ready in time.');
      await sleep(250);
    }
    setState(l, 'ready');
  };

  const prep = await Promise.allSettled(lives.map((l) => prepare(l).catch((e) => { setState(l, 'failed', (e as Error).message); throw e; })));
  const failed = prep.map((p, i) => [p, lives[i]] as const).filter(([p]) => p.status === 'rejected');
  if (failed.length || stopping) {
    // A node could not start: the split would be wrong, so nothing runs.
    for (const l of lives) void stopNode(l, true);
    await Promise.all(lives.filter((l) => l.ch).map((l) => Promise.race([l.done, sleep(8000)])));
    await finishAll(lives, req, session, aborting);
    session.finish(stopping ? 'stopped' : 'error', stopping ? 'Stopped before the start.' : `Could not start on ${failed.map(([p, l]) => `${l.node.name} (${(p as PromiseRejectedResult).reason?.message ?? p})`).join('; ')}`);
    return;
  }

  // Synchronized start: resume every node at once.
  const body = JSON.stringify({ data: { type: 'status', id: 'default', attributes: { paused: false } } });
  const t0 = Date.now();
  const resumed = await Promise.allSettled(lives.map((l) => l.conn!.http(l.apiPort, 'PATCH', '/v1/status', body)));
  started = true;
  session.state = 'running';
  session.log(`Started on ${lives.length} node(s) within ${Date.now() - t0} ms.`);
  resumed.forEach((r, i) => { if (r.status === 'rejected' || r.value.status !== 200) setState(lives[i], 'failed', 'could not be resumed'); else setState(lives[i], 'running'); });
  if (stopping) for (const l of lives) void stopNode(l, stopping === 'hard');

  await Promise.all(lives.map((l) => l.done));
  await finishAll(lives, req, session, aborting);
  session.thresholds = evaluateThresholds(session.stats, req.thresholds ?? []);
  const lost = lives.filter((l) => l.state === 'failed');
  if (aborting) session.finish('stopped', 'Stopped: the editor was closing.');
  else if (lost.length) session.finish('error', `${lost.map((l) => `${l.node.name}: ${l.message ?? 'failed'}`).join('; ')}. Results include what the other nodes measured.`);
  else if (stopping) session.finish('stopped');
  else if (session.thresholds.some((t) => t.ok === false)) session.finish('failed', 'Pass/fail criteria (thresholds) not met.');
  else session.finish('passed');
}

async function finishAll(lives: Live[], req: DistRunRequest, session: RunSession, aborting: boolean) {
  await Promise.all(lives.map(async (l) => {
    if (l.conn && !l.conn.isClosed && !req.keepRemote) await l.conn.exec(cleanupCommand(req.runId), { timeoutMs: aborting ? 2000 : 20_000 }).catch(() => undefined);
    l.conn?.close();
    if (l.raw) await l.raw.close();
    if (fs.existsSync(l.rawPath) && !aborting) await gzipFile(l.rawPath).catch(() => undefined);
  }));
  if (req.locksDir) removeLock(req.locksDir, req.runId);
  session.log('Collected the results; the run folders on the nodes were ' + (req.keepRemote ? 'kept.' : 'removed.'));
}
