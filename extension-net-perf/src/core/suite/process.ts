/**
 * Python and shell steps, here or on load nodes over SSH (QPT's custom code, without an open HTTP agent).
 *
 * A small runner (Python) gets the step on stdin as one JSON line: the code or file, the function (by
 * convention the step's name), its context, iterations, threads, retries, timeout and environment. It calls
 * the step `iterations` times on each of `threads` threads and prints k6-style NDJSON points to stdout:
 *   dmeter_call {name, ok, code, proto}  the wall time of each call (counted like a request)
 *   step {step}                          the same time as a step timing
 *   result {step: "<step> · <key>"}      numbers the step returns (load_time, rows…), as their own rows
 * It stops when stdin closes, so a stop or a dropped connection ends the step.
 *
 * Function contract (QPT's): def step_name(context) -> dict. A dict with status "error" or success False
 * counts as a failure; so does an exception. Inline code assigns `result`. Shell files get the context as
 * JSON in DMETER_CONTEXT; exit code 0 is a success.
 */
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { NodeConfig } from '../distributed/nodes';
import { cleanupCommand, mkdirCommand, q, runDir } from '../distributed/remote';
import { connectNode, type ConnectHooks } from '../distributed/ssh';
import type { RunSession } from '../run/session';
import type { Step } from './model';

export const RUNNER_PY = String.raw`
import json, os, sys, time, threading, traceback, subprocess, datetime, importlib.util
cfg = json.loads(sys.stdin.readline())
def _watch():
    try:
        sys.stdin.read()
    finally:
        os._exit(130)
threading.Thread(target=_watch, daemon=True).start()
for k, v in (cfg.get("env") or {}).items():
    os.environ[k] = v
name = cfg["name"]
lock = threading.Lock()
def emit(metric, value, tags):
    line = json.dumps({"type": "Point", "metric": metric, "data": {"time": datetime.datetime.now(datetime.timezone.utc).isoformat(), "value": value, "tags": tags}})
    with lock:
        sys.stdout.write(line + "\n")
        sys.stdout.flush()
for m in ("dmeter_call", "step", "result"):
    print(json.dumps({"type": "Metric", "metric": m, "data": {"type": "trend", "contains": "time"}}), flush=True)
kind = cfg["kind"]
fn = None
if kind == "python" and cfg.get("file"):
    sys.path.insert(0, os.path.dirname(cfg["file"]))
    spec = importlib.util.spec_from_file_location("dmeter_step_module", cfg["file"])
    mod = importlib.util.module_from_spec(spec)
    if cfg.get("func"):
        spec.loader.exec_module(mod)
        fn = getattr(mod, cfg["func"])
def call(thread_id):
    ctx = dict(cfg.get("context") or {})
    ctx.update({"action": cfg.get("action"), "step_config": cfg.get("step_config"), "thread_id": thread_id})
    if kind == "shell":
        env = dict(os.environ, DMETER_CONTEXT=json.dumps(ctx))
        p = subprocess.run(["sh", cfg["file"]], env=env, capture_output=True, text=True, timeout=cfg.get("timeout"))
        if p.returncode != 0:
            raise RuntimeError("exit code %d: %s" % (p.returncode, (p.stderr or p.stdout).strip()[-300:]))
        return {"output": p.stdout[-2000:]}
    if fn is not None:
        r = fn(ctx)
        import asyncio
        if asyncio.iscoroutine(r):
            r = asyncio.run(r)
        return r
    code = cfg.get("code")
    if code is None:
        code = open(cfg["file"]).read()
    g = {"__name__": "__dmeter_step__", "context": ctx}
    g.update(ctx)
    exec(compile(code, cfg.get("file") or name, "exec"), g)
    r = g.get("result")
    import asyncio
    if asyncio.iscoroutine(r):
        r = asyncio.run(r)
    return r
def failed(r):
    return isinstance(r, dict) and (r.get("status") == "error" or r.get("success") is False)
def worker(tid):
    for i in range(cfg["iterations"]):
        for attempt in range(max(1, cfg.get("retries") or 1)):
            t0 = time.perf_counter()
            ok, code, r = True, "", None
            try:
                r = call(tid)
                if failed(r):
                    ok, code = False, str((r or {}).get("error") or "failed")[:80]
            except Exception as e:
                ok, code = False, type(e).__name__
                sys.stderr.write("%s: %s\n" % (name, "".join(traceback.format_exception_only(type(e), e)).strip()))
            ms = (time.perf_counter() - t0) * 1000.0
            if ok or attempt == max(1, cfg.get("retries") or 1) - 1:
                emit("dmeter_call", ms, {"name": name, "ok": "true" if ok else "false", "code": code, "proto": cfg["kind"]})
                emit("step", ms, {"step": name})
                if isinstance(r, dict):
                    for k, v in r.items():
                        if isinstance(v, (int, float)) and not isinstance(v, bool) and k not in ("duration", "status"):
                            emit("result", float(v), {"step": "%s · %s" % (name, k)})
                break
        if cfg.get("think"):
            time.sleep(cfg["think"])
ts = [threading.Thread(target=worker, args=(t,)) for t in range(cfg["threads"])]
for t in ts: t.start()
for t in ts: t.join()
sys.stdout.flush()
`;

export interface Placement { node?: NodeConfig; threads: number }

function payload(step: Step, threads: number, env: Record<string, string>, fileOverride?: string) {
  return JSON.stringify({
    name: step.name, kind: step.action, file: fileOverride ?? step.file, func: step.func, code: step.code, context: step.context ?? {}, action: step.action,
    step_config: { name: step.name, iterations: step.iterations, threads: step.threads }, iterations: step.iterations, threads, retries: step.retries ?? 1,
    timeout: step.timeoutSec, think: step.thinkTime, env,
  }) + '\n';
}

export async function runProcessStep(session: RunSession, step: Step, places: Placement[], o: { hooks?: ConnectHooks; env?: Record<string, string>; suiteDir: string; python?: string }): Promise<void> {
  const env = o.env ?? {};
  const stops: (() => void)[] = [];
  let stopped = false;
  session.state = 'running';
  session.stopFn = () => { stopped = true; stops.forEach((f) => f()); };
  session.abortFn = async () => { stopped = true; stops.forEach((f) => f()); await session.done; };
  const fails: string[] = [];
  await Promise.all(places.filter((p) => p.threads > 0).map(async (p) => {
    const source = p.node ? p.node.name : `this machine · ${step.name}`;
    const onOut = (d: Buffer) => session.stats.push(d.toString('utf8'), source);
    const onErr = (d: Buffer) => d.toString('utf8').split('\n').forEach((l) => l.trim() && session.log(`${p.node ? `[${p.node.name}] ` : ''}${l}`));
    if (!p.node) {
      const py = o.python ?? (process.platform === 'win32' ? 'python' : 'python3');
      const ch = spawn(py, ['-c', RUNNER_PY], { cwd: o.suiteDir, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      stops.push(() => { try { ch.stdin.end(); } catch { /* closed */ } setTimeout(() => ch.kill('SIGKILL'), 3000).unref(); });
      ch.stdout.on('data', onOut); ch.stderr.on('data', onErr);
      ch.stdin.write(payload(step, p.threads, env));
      const code = await new Promise<number | null>((r) => { ch.on('close', r); ch.on('error', (e) => { fails.push(`${step.name}: could not start Python (${e.message})`); r(-1); }); });
      session.stats.end(source);
      if (code !== 0 && !stopped && code !== -1) fails.push(`${step.name}: the step runner exited with code ${code}`);
      return;
    }
    const runId = `py${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const conn = await connectNode(p.node, o.hooks!);
    try {
      const dir = runDir(runId);
      const mk = await conn.exec(mkdirCommand(runId), { timeoutMs: 30_000 });
      if (mk.code !== 0) throw new Error(mk.stderr.trim() || 'Could not create the run folder.');
      await conn.put(`${dir}/runner.py`, RUNNER_PY, 0o600);
      let remoteFile: string | undefined;
      if (step.file) { remoteFile = `${dir}/${step.action === 'shell' ? 'step.sh' : 'step.py'}`; await conn.put(remoteFile, fs.readFileSync(step.file), 0o600); }
      const home = (await conn.exec('printf %s "$HOME"')).stdout.trim();
      const ch = await conn.spawn(`cd "$HOME"/${q(dir)} && exec python3 runner.py`);
      stops.push(() => { try { ch.end(); } catch { /* closed */ } });
      ch.on('data', onOut); ch.stderr.on('data', onErr);
      ch.write(payload(step, p.threads, env, remoteFile ? path.posix.join(home, remoteFile) : undefined));
      const code = await new Promise<number | null>((r) => ch.on('close', r));
      session.stats.end(source);
      if (code !== 0 && !stopped) fails.push(`${step.name} on ${p.node.name}: the step runner exited with code ${code}${code === 127 ? ' (python3 is not installed on the node)' : ''}`);
      await conn.exec(cleanupCommand(runId), { timeoutMs: 20_000 }).catch(() => undefined);
    } finally { conn.close(); }
  })).catch((e) => fails.push((e as Error).message));
  if (stopped) session.finish('stopped');
  else if (fails.length) session.finish('error', fails.join('; '));
  else session.finish('passed');
}
