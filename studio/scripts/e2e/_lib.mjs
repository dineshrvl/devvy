// Shared plumbing for the end-to-end scripts: Playwright, a static server for the built app, fixtures, checks.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const studio = path.resolve(here, '..', '..');
export const repo = path.resolve(studio, '..');
const require = createRequire(import.meta.url);

/** Playwright from the project, or a global install (npm i -g playwright). */
export function playwright() {
  try { return require('playwright'); } catch { /* not a dependency of the app */ }
  const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
  return createRequire(path.join(root, 'noop.js'))('playwright');
}

/** A browser: Playwright's own Chromium when installed, else the system Chrome (CHROME=/path overrides). */
export async function launch(opts = {}) {
  const { chromium } = playwright();
  const candidates = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  try { return await chromium.launch({ headless: true, ...opts }); } catch (e) {
    const exe = candidates.find((p) => fs.existsSync(p));
    if (!exe) throw e;
    return chromium.launch({ headless: true, executablePath: exe, ...opts });
  }
}

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };

/** Serve a folder (the built app). `route(url, req, res)` may answer a request itself and return true. */
export function serve(root, route) {
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (route && await route(u, req, res)) return;
    let p = path.join(root, decodeURIComponent(u.pathname));
    if (!p.startsWith(root)) { res.writeHead(403); res.end(); return; }
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, port: srv.address().port, close: () => new Promise((d) => srv.close(d)) })));
}

/** Build the fixtures with openpyxl (python3 with openpyxl installed: pip install openpyxl). */
export function makeFixtures(dir, bigRows = 50000) {
  execFileSync('python3', [path.join(here, 'make_fixtures.py'), dir, '--big', String(bigRows)], { stdio: 'inherit' });
}
/** What an .xlsx holds, read by openpyxl. */
export function dumpXlsx(file) {
  return JSON.parse(execFileSync('python3', [path.join(here, 'xlsx_dump.py'), file], { encoding: 'utf8', maxBuffer: 256 << 20 }));
}

/** A tiny test reporter: check(name, fn) runs, records pass or fail, and never stops the run. */
export function reporter() {
  const results = [];
  const check = async (name, fn) => {
    const t0 = Date.now();
    try { const note = await fn(); results.push({ name, ok: true, ms: Date.now() - t0, note }); console.log(`  ok   ${name}${note ? ` (${note})` : ''}`); }
    catch (e) { results.push({ name, ok: false, ms: Date.now() - t0, error: e?.message ?? String(e) }); console.log(`  FAIL ${name}\n       ${String(e?.stack ?? e).split('\n').slice(0, 4).join('\n       ')}`); }
  };
  const done = () => { const bad = results.filter((r) => !r.ok); console.log(`\n${results.length - bad.length} passed, ${bad.length} failed`); return bad.length ? 1 : 0; };
  return { check, done, results };
}
export function assert(cond, msg) { if (!cond) throw new Error(msg); }
export function eq(a, b, msg) { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${msg}: expected ${y}, got ${x}`); }
export const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
