/**
 * End-to-end harness: the built app (studio/dist), the real backend (uvicorn, with an engine key like
 * the desktop app's engine) and a headless Chrome driven by playwright-core.
 *
 *   cd studio && npx vite build && npm run build:runner     # once
 *   node scripts/e2e/grpc.mjs                               # or workflows.mjs
 *
 * Environment: CHROME (path to Chrome or Chromium; default google-chrome / chromium on the PATH),
 * PYTHON (default python3), E2E_SHOTS (folder for screenshots; default a temporary folder),
 * E2E_HEADED=1 to watch.
 */
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright-core';

export const STUDIO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const ROOT = resolve(STUDIO, '..');
export const BACKEND = join(ROOT, 'backend');
const PYTHON = process.env.PYTHON || 'python3';
export const SHOTS = process.env.E2E_SHOTS || mkdtempSync(join(tmpdir(), 'devvy-e2e-shots-'));
mkdirSync(SHOTS, { recursive: true });

const children = [];
export function cleanup() { for (const c of children) { try { process.kill(-c.pid, 'SIGTERM'); } catch { try { c.kill('SIGTERM'); } catch { /* gone */ } } } }
process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(130); });

function start(cmd, args, opts = {}) {
  const c = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true, ...opts });
  children.push(c);
  c.log = '';
  c.stdout.on('data', (d) => { c.log += d; });
  c.stderr.on('data', (d) => { c.log += d; });
  return c;
}

async function freePort() {
  return new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
}

async function waitFor(fn, what, ms = 30000) {
  const end = Date.now() + ms;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* not yet */ }
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** The demo gRPC servers (backend/tests/grpc_demo_server.py): {plain, noreflect, tls, cert}. */
export async function startGrpcDemo() {
  const c = start(PYTHON, ['tests/grpc_demo_server.py'], { cwd: BACKEND });
  return waitFor(() => { const line = c.log.split('\n').find((l) => l.startsWith('{')); return line ? JSON.parse(line) : null; }, `the demo gRPC server\n${c.log}`);
}

/** The backend as a keyed local engine (so schedules run), with its own data folder. */
export async function startBackend() {
  const port = await freePort();
  const key = randomBytes(16).toString('hex');
  const data = mkdtempSync(join(tmpdir(), 'devvy-e2e-data-'));
  const env = { ...process.env, DEVVY_ENGINE_KEY: key, DEVVY_ENGINE_URL: `http://127.0.0.1:${port}`, DEVVY_DATA_DIR: data, DEVVY_SCHEDULES_DB: join(data, 'devvy.db'), APP_MODE: 'desktop', CORS_ORIGINS: '*' };
  delete env.DATABASE_URL;
  const c = start(PYTHON, ['-m', 'uvicorn', 'server:app', '--host', '127.0.0.1', '--port', String(port)], { cwd: BACKEND, env });
  const url = `http://127.0.0.1:${port}`;
  await waitFor(async () => (await fetch(`${url}/api/`)).ok, `the backend\n${c.log}`, 60000);
  return { url, key, data, proc: c };
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
/** Serve studio/dist (the app as built by `npx vite build`). */
export async function serveApp() {
  const dist = join(STUDIO, 'dist');
  if (!existsSync(join(dist, 'index.html'))) throw new Error('Build the app first: cd studio && npx vite build');
  const server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = join(dist, p);
    if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' });
    res.end(readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  for (const name of ['google-chrome', 'chromium', 'chromium-browser', 'google-chrome-stable']) {
    try { return execFileSync('which', [name]).toString().trim(); } catch { /* next */ }
  }
  throw new Error('Set CHROME to a Chrome or Chromium executable.');
}

/** A browser page on the app, connected to the backend like the desktop app (window.__DEVVY_ENGINE__). */
export async function openApp(app, backend) {
  const browser = await chromium.launch({ executablePath: chromePath(), headless: !process.env.E2E_HEADED, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  await context.addInitScript(({ url, key }) => { window.__DEVVY_ENGINE__ = { url, key }; window.__DEVVY_BACKEND_URL__ = url; }, { url: backend.url, key: backend.key });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(app.url);
  await page.waitForSelector('text=/Devvy|Search/i', { timeout: 30000 });
  return { browser, context, page };
}

/** Open a tool through the command palette (Ctrl+K), as a user would. */
export async function openTool(page, name, exact = name) {
  await page.keyboard.press('Control+k');
  const input = page.getByPlaceholder(/Search tools/);
  await input.fill(name);
  await page.locator('[cmdk-item]').filter({ hasText: exact }).first().click();
}

export async function shot(page, name) {
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** A tiny test runner: each check prints PASS or FAIL (with a screenshot of the page); the process exits non-zero on a failure. */
export function checklist(page) {
  const results = [];
  return {
    results,
    async step(name, fn) {
      const t0 = Date.now();
      try { await fn(); results.push({ name, ok: true }); console.log(`PASS  ${name} (${Date.now() - t0} ms)`); }
      catch (e) {
        results.push({ name, ok: false, error: e });
        if (page) await shot(page, `FAIL-${results.length}`).catch(() => undefined);
        console.log(`FAIL  ${name}\n      ${String(e?.stack ?? e).split('\n').slice(0, 40).join('\n      ')}`);
      }
    },
    done() {
      const failed = results.filter((r) => !r.ok);
      console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Screenshots: ${SHOTS}`);
      cleanup();
      process.exit(failed.length ? 1 : 0);
    },
  };
}

export function expect(cond, message) { if (!cond) throw new Error(message); }
