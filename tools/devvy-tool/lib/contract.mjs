/**
 * Run a tool's backend the way Devvy does, and check it against the contract.
 *
 * Backends:
 * - none:      backend.script defines `async function run({ inputs, options })`; run in a bare VM context.
 * - command:   the program gets the request as JSON on stdin and prints the reply as JSON on stdout.
 *              File inputs are [{ name, path }] in a temporary folder; output files go to outputDir.
 * - http:      local (`start`, with PORT and DEVVY_TOOL_TOKEN set) or remote (`url`). GET /health,
 *              optional GET /devvy/manifest, POST /run. File inputs are [{ name, base64 }].
 * - container: `docker run` (or podman) with the container port published on 127.0.0.1, then as http.
 *
 * The request is { devvy: 1, tool, inputs, options } (plus outputDir for commands); the reply is
 * { outputs } | { files } | { error }, or { items } for a bulk request { items: [{ inputs, options }] }.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { checkReply } from './manifest.mjs';

const WIN = process.platform === 'win32';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/** The program and arguments for this platform, with a program path inside the tool folder made absolute. */
export function argvFor(root, argv, argvWindows) {
  const a = [...(WIN && argvWindows ? argvWindows : argv)];
  if (a[0].includes('/') || a[0].includes('\\')) a[0] = path.resolve(root, a[0]);
  return a;
}

function lastJson(text) {
  const t = String(text).trim();
  try { return JSON.parse(t); } catch { /* try the last line */ }
  const lines = t.split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) { try { return JSON.parse(lines[i]); } catch { /* keep looking */ } }
  return null;
}

/** File inputs from paths (relative to the tool folder) to what the backend type expects. */
function fileInputs(root, files, kind, inDir) {
  const out = {};
  for (const [id, list] of Object.entries(files ?? {})) {
    out[id] = (Array.isArray(list) ? list : [list]).map((p) => {
      const src = path.resolve(root, p);
      const name = path.basename(src);
      if (kind === 'command') { const dst = path.join(inDir, `${id}-${name}`); fs.copyFileSync(src, dst); return { name, path: dst }; }
      return { name, base64: fs.readFileSync(src).toString('base64') };
    });
  }
  return out;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  try { if (WIN) spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)]); else process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
  try { child.kill('SIGKILL'); } catch { /* gone */ }
}

/**
 * Start a backend. Returns { call(request, files?) -> reply, stop(), url?, logs: string[] }.
 * `env` adds environment variables (secrets) for the backend.
 */
export async function startBackend(root, manifest, { env = {}, log = () => {} } = {}) {
  const b = manifest.backend;
  const logs = [];
  const baseEnv = { ...process.env, ...env, DEVVY_TOOL_ID: manifest.id };
  if (b.type === 'none') {
    const code = fs.readFileSync(path.join(root, b.script), 'utf8');
    const ctx = vm.createContext({ console: { log: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')) } });
    const run = new vm.Script(`${code}\n;typeof run === 'function' ? run : undefined`, { filename: b.script }).runInContext(ctx, { timeout: 5000 });
    if (typeof run !== 'function') throw new Error(`${b.script} must define a function run({ inputs, options }).`);
    return {
      logs, stop: async () => {},
      call: async (req) => {
        try { return await Promise.race([run({ inputs: req.inputs ?? {}, options: req.options ?? {} }), sleep(5000).then(() => ({ error: 'Stopped: longer than 5 seconds.' }))]); }
        catch (e) { return { error: String(e?.message ?? e) }; }
      },
    };
  }
  if (b.type === 'command') {
    return {
      logs, stop: async () => {},
      call: (req, files) => new Promise((resolve) => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-tool-'));
        const inDir = path.join(tmp, 'in'), outDir = path.join(tmp, 'out');
        fs.mkdirSync(inDir); fs.mkdirSync(outDir);
        const inputs = { ...(req.inputs ?? {}), ...fileInputs(root, files, 'command', inDir) };
        const [cmd, ...args] = argvFor(root, b.command, b.commandWindows);
        const child = spawn(cmd, args, { cwd: path.join(root, b.cwd ?? '.'), env: { ...baseEnv, DEVVY_OUTPUT_DIR: outDir, ...(b.env ?? {}) }, detached: !WIN, stdio: ['pipe', 'pipe', 'pipe'] });
        let out = '', err = '';
        child.stdout.on('data', (d) => { out += d; });
        child.stderr.on('data', (d) => { err += d; });
        const timer = setTimeout(() => { killTree(child); }, (b.timeoutSeconds ?? 60) * 1000);
        child.on('error', (e) => { clearTimeout(timer); resolve({ error: `Could not start ${cmd}: ${e.message}` }); });
        child.on('close', (code, signal) => {
          clearTimeout(timer);
          if (err.trim()) logs.push(err.trim());
          const reply = lastJson(out);
          if (signal) resolve({ error: `Stopped after ${b.timeoutSeconds ?? 60} seconds.` });
          else if (reply && typeof reply === 'object') {
            if (Array.isArray(reply.files)) reply.files = reply.files.map((f) => (f.path ? { name: f.name, base64: fs.existsSync(f.path) && path.resolve(f.path).startsWith(outDir) ? fs.readFileSync(f.path).toString('base64') : '', path: f.path } : f));
            if (code !== 0 && !reply.error) reply.error = `Exited with code ${code}.`;
            resolve(reply);
          } else resolve({ error: code ? `Exited with code ${code}. ${err.trim().slice(-500)}` : 'The program printed no JSON reply on stdout.' });
          fs.rmSync(tmp, { recursive: true, force: true });
        });
        child.stdin.on('error', () => {});
        child.stdin.end(JSON.stringify({ devvy: 1, tool: manifest.id, ...req, inputs, outputDir: outDir }));
      }),
    };
  }
  // http and container: a service with the HTTP contract.
  let url = b.url;
  let child = null;
  let containerId = null;
  const token = crypto.randomBytes(24).toString('base64url');
  const headers = {};
  if (b.type === 'http' && b.start) {
    const port = await freePort();
    const [cmd, ...args] = argvFor(root, b.start, b.startWindows);
    child = spawn(cmd, args, { cwd: path.join(root, b.cwd ?? '.'), env: { ...baseEnv, ...(b.env ?? {}), PORT: String(port), DEVVY_PORT: String(port), DEVVY_TOOL_TOKEN: token }, detached: !WIN, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => { logs.push(String(d).trim()); });
    child.stderr.on('data', (d) => { logs.push(String(d).trim()); });
    child.on('error', (e) => { logs.push(`Could not start ${cmd}: ${e.message}`); });
    url = `http://127.0.0.1:${port}`;
    headers['X-Devvy-Tool-Token'] = token;
  }
  if (b.type === 'container') {
    const port = await freePort();
    const engine = b.engine ?? 'docker';
    const envArgs = Object.entries({ ...(b.env ?? {}), ...env, DEVVY_TOOL_TOKEN: token, PORT: String(b.port) }).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
    const r = spawnSync(engine, ['run', '-d', '--rm', '-p', `127.0.0.1:${port}:${b.port}`, `--memory=${b.memoryMB ?? 2048}m`, '--pids-limit=256', ...envArgs, b.image], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${engine} could not start ${b.image}: ${(r.stderr || r.error?.message || '').trim()}`);
    containerId = r.stdout.trim();
    url = `http://127.0.0.1:${port}`;
    headers['X-Devvy-Tool-Token'] = token;
  }
  for (const s of b.secrets ?? []) if (s.header && env[s.name] !== undefined) headers[s.header] = `${s.prefix ?? ''}${env[s.name]}`;
  const stop = async () => {
    if (child) killTree(child);
    if (containerId) spawnSync(b.engine ?? 'docker', ['rm', '-f', containerId]);
  };
  const deadline = Date.now() + (b.startTimeoutSeconds ?? 30) * 1000;
  let healthy = false;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) break;
    try { const r = await fetch(`${url}${b.healthPath ?? '/health'}`, { signal: AbortSignal.timeout(2000) }); if (r.ok) { healthy = true; break; } } catch { /* not yet */ }
    await sleep(250);
  }
  if (!healthy) { await stop(); throw new Error(`The service did not answer ${b.healthPath ?? '/health'} within ${b.startTimeoutSeconds ?? 30} seconds.${logs.length ? `\n${logs.join('\n').slice(-1500)}` : ''}`); }
  log(`backend ready at ${url}`);
  return {
    url, logs, stop, token, headers,
    call: async (req, files) => {
      const body = { devvy: 1, tool: manifest.id, ...req, inputs: { ...(req.inputs ?? {}), ...fileInputs(root, files, 'http') } };
      const r = await fetch(`${url}/run`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout((b.timeoutSeconds ?? 60) * 1000) });
      const text = await r.text();
      let reply;
      try { reply = parseMaybeSse(text, r.headers.get('content-type')); } catch { return { error: `HTTP ${r.status}: the reply is not JSON` }; }
      if (!r.ok && reply && !reply.error) reply.error = `HTTP ${r.status}`;
      return reply;
    },
  };
}

/** A JSON reply, or a text/event-stream whose "result" event holds it (progress events are skipped). */
export function parseMaybeSse(text, contentType = '') {
  if (!String(contentType).includes('text/event-stream')) return JSON.parse(text);
  let result = null;
  for (const block of text.split(/\r?\n\r?\n/)) {
    const ev = block.match(/^event:\s*(.+)$/m)?.[1]?.trim() ?? 'message';
    const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
    if (data && (ev === 'result' || ev === 'message')) result = JSON.parse(data);
  }
  if (!result) throw new Error('no result event');
  return result;
}

/** Whether `got` contains everything in `want` (objects by key, the rest by value). */
export function subsetEqual(want, got) {
  if (want && typeof want === 'object' && !Array.isArray(want)) return !!got && typeof got === 'object' && Object.entries(want).every(([k, v]) => subsetEqual(v, got[k]));
  if (Array.isArray(want)) return Array.isArray(got) && want.length === got.length && want.every((v, i) => subsetEqual(v, got[i]));
  return want === got;
}

/**
 * The contract checks for a tool folder. Returns [{ name, ok, detail, skipped? }].
 * cases: tests/contract.json { cases: [{ name, inputs, options, files, expect: { outputs, files, error } }] }.
 */
export async function runContract(root, manifest, { env = {}, log = () => {} } = {}) {
  const checks = [];
  const add = (name, ok, detail = '', skipped = false) => { checks.push({ name, ok, detail, skipped }); log(`${skipped ? '-' : ok ? '✓' : '✗'} ${name}${detail ? `: ${detail}` : ''}`); };
  let cases = [];
  const testFile = path.join(root, manifest.tests ?? 'tests/contract.json');
  if (fs.existsSync(testFile)) {
    try { cases = JSON.parse(fs.readFileSync(testFile, 'utf8')).cases ?? []; } catch (e) { add('contract tests file', false, `${manifest.tests} is not valid JSON: ${e.message}`); return checks; }
  } else add('contract tests file', true, `no ${manifest.tests}: only the health and schema checks run`, true);
  let backend;
  try { backend = await startBackend(root, manifest, { env, log }); add(manifest.backend.url ? 'reach the remote service' : 'start the backend', true, backend.url ?? manifest.backend.type); }
  catch (e) { add('start the backend', false, e.message); return checks; }
  try {
    if (backend.url) {
      const h = await fetch(`${backend.url}${manifest.backend.healthPath ?? '/health'}`).catch(() => null);
      add(`GET ${manifest.backend.healthPath ?? '/health'}`, !!h?.ok, h ? `HTTP ${h.status}` : 'no answer');
      const m = await fetch(`${backend.url}/devvy/manifest`, { headers: backend.headers }).catch(() => null);
      if (!m || m.status === 404) add('GET /devvy/manifest', true, 'not provided (optional)', true);
      else {
        let same = false;
        try { same = (await m.json()).id === manifest.id; } catch { /* not json */ }
        add('GET /devvy/manifest', m.ok && same, m.ok ? (same ? 'matches devvy-tool.json' : 'its id differs from devvy-tool.json') : `HTTP ${m.status}`);
      }
      if (backend.token && manifest.backend.start) {
        const r = await fetch(`${backend.url}/run`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null);
        add('refuses requests without the Devvy token', !!r && (r.status === 401 || r.status === 403), r ? `HTTP ${r.status}` : 'no answer');
      }
    }
    const okItems = [];
    for (const c of cases) {
      const req = { inputs: c.inputs ?? {}, options: c.options ?? {} };
      let reply;
      try { reply = await backend.call(req, c.files); } catch (e) { add(c.name ?? 'case', false, e.message); continue; }
      const problems = checkReply(reply, manifest);
      const want = c.expect ?? {};
      if (want.error) { add(c.name, typeof reply?.error === 'string', typeof reply?.error === 'string' ? `error: ${reply.error}` : 'expected an error'); continue; }
      if (typeof reply?.error === 'string') { add(c.name, false, `error: ${reply.error}`); continue; }
      if (want.outputs && !subsetEqual(want.outputs, reply.outputs)) problems.push(`outputs ${JSON.stringify(reply.outputs)} do not match ${JSON.stringify(want.outputs)}`);
      if (want.files) for (const n of want.files) if (!(reply.files ?? []).some((f) => f.name === n && (f.base64 || f.path))) problems.push(`no file "${n}" in the reply`);
      add(c.name, !problems.length, problems.join('; '));
      if (!c.files) okItems.push(req);
    }
    if (manifest.bulk?.supported && okItems.length && manifest.backend.type !== 'none') {
      const reply = await backend.call({ items: okItems });
      add('bulk: items in one call', Array.isArray(reply?.items) && reply.items.length === okItems.length, Array.isArray(reply?.items) ? `${reply.items.length} items` : 'no items in the reply');
    }
  } finally {
    await backend.stop();
  }
  return checks;
}
