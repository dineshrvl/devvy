// Smoke test of every tool: each of the 548 catalogue slugs and every other screen, in the built app.
//
//   cd studio && npx vite build
//   node scripts/e2e/all-tools.mjs [--runs web,backend,webview] [--out <folder>] [--only slug,slug] [--jobs 4]
//
// For each tool, in a fresh browser profile at 760x800 (a VS Code editor tab): open it with ?tool=<slug>,
// wait for it to settle, load its sample (the workbench's Sample button, or a Sample/Example button in a
// screen of its own) or, failing that, give its file input a small real file of the kind it accepts
// (made by make_all_tools_fixtures.py), press its main button (Run, Convert, Generate…) when it has one,
// wait again, and record:
//   page errors, console errors, failed requests to the app's own origin (and to the backend when it is
//   running), a blank tool panel, an empty output after the run, time to first render, and whether the
//   tool's own error box (or the crash screen) appeared. Each tool gets a screenshot.
//
// Runs (--runs, default web,backend):
//   web      the app with no backend (the configured backend address does not answer)
//   backend  the app with the backend: started here (uvicorn server:app on --backend-port, default a free
//            port, as a keyed local engine like the desktop app's), or the one at --backend <url>
//   webview  the app as the VS Code extension shows it: a single tool tab (extension/src/html.ts buildPage)
//            with acquireVsCodeApi stubbed, the app's files on another origin, no engine. Needs the app built
//            for webviews: --webview-dist <folder> (made with `npx vite build --base ./ --outDir <folder>`;
//            the extension's own build leaves it in extension/media/app).
//
// Other options: --dist <folder> (default dist), --list <tools.json> (default: written by
// src/core/tool-list.test.ts), --width/--height, --timeout <ms per tool>, --keep-going (exit 0 even when
// something is flagged). Writes <out>/results.json, <out>/results.md (one row per tool, every run side by
// side) and <out>/shots/<run>/<slug>.jpg. --slow <ms> (default 4000) is the first render time flagged as slow. Exits 1 when any tool is flagged.
//
// Not every flag is a bug: a tool that needs the backend says so when it is off, and a tool whose output is
// a picture or a download may show no text. Look at the screenshot before filing one.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const studio = path.resolve(here, '..', '..');
const repo = path.resolve(studio, '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const has = (name) => process.argv.includes(`--${name}`);
const RUNS = arg('runs', 'web,backend').split(',').map((s) => s.trim()).filter(Boolean);
const OUT = path.resolve(arg('out', path.join(os.tmpdir(), `devvy-all-tools-${Date.now()}`)));
const DIST = path.resolve(arg('dist', path.join(studio, 'dist')));
const WEBVIEW_DIST = arg('webview-dist') ? path.resolve(arg('webview-dist')) : path.join(repo, 'extension', 'media', 'app');
const JOBS = Number(arg('jobs', 4));
const WIDTH = Number(arg('width', 760)), HEIGHT = Number(arg('height', 800));
const TOOL_TIMEOUT = Number(arg('timeout', 60000));
const SLOW_MS = Number(arg('slow', 4000));
const ONLY = arg('only')?.split(',');
fs.mkdirSync(OUT, { recursive: true });

// ---------- the tool list and the files ----------

function toolList() {
  if (arg('list')) return JSON.parse(fs.readFileSync(arg('list'), 'utf8'));
  const file = path.join(OUT, 'tools.json');
  const r = spawnSync('npx', ['vitest', 'run', 'src/core/tool-list.test.ts'], { cwd: studio, env: { ...process.env, WRITE_TOOL_LIST: file }, encoding: 'utf8' });
  if (r.status !== 0 || !fs.existsSync(file)) throw new Error(`Could not list the tools (src/core/tool-list.test.ts):\n${r.stdout}\n${r.stderr}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const FIX = path.join(OUT, 'fixtures');
function makeFixtures() {
  if (fs.existsSync(path.join(FIX, 'sample.png'))) return;
  const r = spawnSync(process.env.PYTHON || 'python3', [path.join(here, 'make_all_tools_fixtures.py'), FIX], { encoding: 'utf8' });
  if (r.status !== 0) console.warn(`fixtures: ${r.stderr}`);
}

/** The fixture for a file input, by its accept list; null when none fits. */
export function fixtureFor(accept, multiple) {
  const a = (accept || '').toLowerCase();
  const tokens = a.split(',').map((t) => t.trim()).filter(Boolean);
  const takes = (...ts) => !tokens.length || ts.some((t) => tokens.includes(t));
  const pick = (...names) => { const found = names.map((n) => path.join(FIX, n)).filter((f) => fs.existsSync(f)); if (!found.length) return null; if (!multiple) return found.slice(0, 1); return found.length > 1 ? found.slice(0, 2) : [found[0], found[0]]; };
  if (!tokens.length) return pick('sample.txt', 'sample.json');
  if (takes('.pdf', 'application/pdf')) return pick('sample.pdf', 'sample-2.pdf');
  if (takes('.docx')) return pick('sample.docx');
  if (takes('.pptx')) return pick('sample.pptx');
  if (takes('.xlsx')) return pick('sample.xlsx');
  if (takes('.ttf', 'font/ttf')) return pick('sample.ttf');
  if (takes('.srt', '.vtt')) return pick('sample.srt');
  if (takes('.html', 'text/html')) return pick('sample.html');
  if (takes('.csv', 'text/csv')) return pick('sample.csv');
  if (takes('.json', 'application/json')) return pick('sample.json');
  if (takes('.zip', 'application/zip')) return pick('sample.zip');
  if (takes('image/*', 'image/png', '.png')) return pick('sample.png', 'sample-2.png');
  if (takes('image/jpeg', '.jpg')) return pick('sample.jpg');
  if (takes('image/gif', '.gif')) return pick('anim.gif');
  if (takes('image/webp', '.webp')) return pick('sample.webp');
  if (takes('image/bmp', '.bmp')) return pick('sample.bmp');
  if (takes('image/avif', '.avif')) return pick('sample.avif');
  if (takes('audio/*', '.wav', '.mp3')) return pick('sample.wav', 'sample.mp3');
  if (takes('video/*', '.mp4', '.webm', '.mkv', '.mov')) return pick('sample.mp4', 'sample.webm');
  if (takes('text/plain', '.txt')) return pick('sample.txt');
  return null;
}

// ---------- servers ----------

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.map': 'application/json', '.data': 'application/octet-stream' };

function serve(root, page) {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }); res.end(); return; }
    const custom = page?.(u);
    if (custom) { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' }); res.end(custom); return; }
    let p = path.join(root, decodeURIComponent(u.pathname));
    if (!p.startsWith(root)) { res.writeHead(403); res.end(); return; }
    // A file the app asks for that is not there is a 404 (as on the real host), not index.html.
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!fs.existsSync(p)) {
      if (path.extname(u.pathname)) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); res.end(); return; }
      p = path.join(root, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] ?? 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, port: srv.address().port })));
}

const freePort = () => new Promise((r) => { const t = http.createServer().listen(0, '127.0.0.1', () => { const n = t.address().port; t.close(() => r(n)); }); });

let backendProc = null;
async function startBackend() {
  if (arg('backend')) return { url: arg('backend').replace(/\/$/, ''), key: arg('engine-key') };
  const port = Number(arg('backend-port', 0)) || await freePort();
  const key = randomBytes(16).toString('hex');
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-all-tools-data-'));
  const env = { ...process.env, DEVVY_ENGINE_KEY: key, DEVVY_ENGINE_URL: `http://127.0.0.1:${port}`, DEVVY_DATA_DIR: data, DEVVY_SCHEDULES_DB: path.join(data, 'devvy.db'), APP_MODE: 'desktop', CORS_ORIGINS: '*' };
  delete env.DATABASE_URL;
  backendProc = spawn(process.env.PYTHON || 'python3', ['-m', 'uvicorn', 'server:app', '--host', '127.0.0.1', '--port', String(port)], { cwd: path.join(repo, 'backend'), env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  backendProc.stdout.on('data', (d) => { log += d; }); backendProc.stderr.on('data', (d) => { log = (log + d).slice(-20000); });
  const url = `http://127.0.0.1:${port}`;
  const end = Date.now() + 90000;
  for (;;) {
    try { if ((await fetch(`${url}/api/`)).ok) break; } catch { /* not yet */ }
    if (Date.now() > end) throw new Error(`The backend did not start:\n${log}`);
    await new Promise((r) => setTimeout(r, 300));
  }
  return { url, key };
}
const stopBackend = () => { if (backendProc) { try { process.kill(-backendProc.pid, 'SIGTERM'); } catch { /* gone */ } backendProc = null; } };
process.on('exit', stopBackend);
process.on('SIGINT', () => { stopBackend(); process.exit(130); });

/** extension/src/html.ts buildPage, compiled for Node: esbuild when the extension's packages are installed, else TypeScript. */
async function loadBuildPage() {
  const src = path.join(repo, 'extension', 'src');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-html-'));
  try {
    const esbuild = require(require.resolve('esbuild', { paths: [path.join(repo, 'extension'), studio] }));
    await esbuild.build({ entryPoints: [path.join(src, 'html.ts')], outfile: path.join(out, 'html.cjs'), bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' });
    return require(path.join(out, 'html.cjs')).buildPage;
  } catch {
    // Node's own type stripping (22.13 and later): these three files use only erasable TypeScript.
    const { stripTypeScriptTypes } = await import('node:module');
    for (const f of ['html', 'webviewWorkers', 'protocol']) {
      const code = stripTypeScriptTypes(fs.readFileSync(path.join(src, `${f}.ts`), 'utf8')).replace(/(from\s+'\.\/[\w-]+)'/g, "$1.mjs'");
      fs.writeFileSync(path.join(out, `${f}.mjs`), code);
    }
    return (await import(path.join(out, 'html.mjs'))).buildPage;
  }
}

/** acquireVsCodeApi as the extension host answers it with no engine: secrets are empty, other requests fail. */
const VSCODE_STUB = `
(function () {
  var state = undefined;
  window.acquireVsCodeApi = function () {
    return {
      getState: function () { return state; }, setState: function (s) { state = s; },
      postMessage: function (m) {
        if (m && m.type === 'request') setTimeout(function () {
          var r = m.method === 'secrets' ? { type: 'reply', id: m.id, ok: true, result: { values: {} } } : { type: 'reply', id: m.id, ok: false, error: 'Not available in this test' };
          window.dispatchEvent(new MessageEvent('message', { data: r }));
        }, 2);
      },
    };
  };
})();
`;

// ---------- one tool ----------

const PROBE = `
window.__smoke = { last: 0 };
new MutationObserver(() => { window.__smoke.last = performance.now(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
`;

/** Console messages that are not the tool's fault. */
const NOISE = [
  /^Failed to load resource/,            // counted from the network events instead
  /Download the React DevTools/,
  /zxing.*wasm/i,
];

const SAMPLE_RE = /^(load |try |use |insert |open )?(an? |the )?(sample|example|demo)s?\b/i;
const RUN_RE = /^(run|convert|generate|format|compress|encode|decode|calculate|create|build|merge|split|analy[sz]e|validate|compare|extract|transform|beautify|minify|render|process|check|parse|optimi[sz]e|hash|encrypt|decrypt|sign|verify|count)\b/i;

async function settle(page, quietMs = 400, maxMs = 8000) {
  const end = Date.now() + maxMs;
  while (Date.now() < end) {
    const r = await page.evaluate(() => ({ last: window.__smoke?.last ?? 0, now: performance.now(), busy: !!document.querySelector('main .animate-spin, .animate-spin') })).catch(() => null);
    if (r && r.now - r.last >= quietMs && !r.busy) return;
    await page.waitForTimeout(100);
  }
}

/** What the tool panel shows: blank, the error box, the crash screen, whether the output pane is empty. */
const INSPECT = (screen) => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const h1 = [...document.querySelectorAll('h1')].find((e) => e.textContent?.trim() === screen);
  const header = h1?.closest('header');
  const body = header?.nextElementSibling;
  const res = { found: !!h1, blank: false, errorBox: null, crash: null, outputEmpty: null, idle: null, text: 0, overflowX: 0 };
  if (!body) { res.blank = true; return res; }
  const text = (body.innerText || '').trim();
  res.text = text.length;
  const media = [...body.querySelectorAll('canvas, img, video, iframe, textarea, input:not([type=hidden]):not([type=file]), .monaco-editor, svg')].filter(vis);
  res.blank = text.length < 2 && media.length === 0;
  if (text.includes('This tool hit a problem')) res.crash = text.slice(text.indexOf('This tool hit a problem'), text.indexOf('This tool hit a problem') + 200);
  const box = [...body.querySelectorAll('div')].find((e) => e.childElementCount === 0 && e.textContent?.trim() === 'Could not produce a result');
  if (box) res.errorBox = (box.nextElementSibling?.textContent ?? '').trim().slice(0, 240) || 'Could not produce a result';
  if (!res.errorBox) {
    const errs = [...body.querySelectorAll('[role=alert], .text-danger, [class*="text-danger"], [class*="border-danger"]')]
      .filter((e) => {
        if (!vis(e) || e.closest('button, [role=button], label, option, .monaco-editor, .cm-editor, pre, code')) return false;
        const t = (e.innerText || '').trim();
        // A message, not a count or a marker ("-1 lines", "×", a diff's removed text).
        return e.matches('[role=alert], [class*="border-danger"]') ? t.length > 3 : t.length >= 12 && /[a-z]{3,} [a-z]{2,}/i.test(t) && !/^[-+]?\d/.test(t);
      });
    if (errs.length) res.errorBox = errs.map((e) => e.innerText.trim()).find((t) => t.length > 3).slice(0, 240);
  }
  const outHead = [...body.querySelectorAll('span.eyebrow')].find((e) => e.textContent?.trim() === 'Output');
  const outBody = outHead?.parentElement?.nextElementSibling;
  const empty = outBody?.querySelector('.min-h-\\[140px\\]');
  if (outBody) res.outputEmpty = !!empty && !(outBody.innerText || '').includes('Could not produce a result');
  // The tool's own "what it still needs" line (an Idle result), as opposed to the default placeholder.
  const title = empty?.children[1]?.textContent?.trim();
  if (title && !/^(Output appears here|Ready to run)$/.test(title)) res.idle = title;
  // Something wider than the window (the page scrolls sideways).
  res.overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
  return res;
};

async function clickFirst(page, root, re) {
  const buttons = root.locator('button:visible');
  const n = Math.min(await buttons.count(), 200);
  for (let i = 0; i < n; i++) {
    const b = buttons.nth(i);
    const name = ((await b.getAttribute('aria-label').catch(() => null)) || (await b.innerText().catch(() => '')) || '').trim().replace(/\s+/g, ' ');
    if (!name || !re.test(name)) continue;
    if (await b.isDisabled().catch(() => true)) continue;
    await b.click({ timeout: 3000 }).catch(() => undefined);
    return name.slice(0, 40);
  }
  return null;
}

async function checkTool(browser, run, row, shotsDir) {
  const t0 = Date.now();
  const r = { slug: row.slug, flags: [], pageErrors: [], consoleErrors: [], netFailed: [], backendFailed: [], ttr: null, actions: [] };
  const ctx = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, acceptDownloads: true });
  try {
    // Only this computer: anything else fails at once, as when offline.
    await ctx.route((u) => !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u.href) && !/^(data|blob):/.test(u.href), (rt) => rt.abort('internetdisconnected'));
    await ctx.addInitScript(run.init + PROBE);
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const own = (u) => run.origins.some((o) => u.startsWith(o));
    const backend = (u) => run.backend && u.startsWith(run.backend);
    page.on('pageerror', (e) => r.pageErrors.push(String(e?.message ?? e).slice(0, 300)));
    page.on('console', (m) => { if (m.type() === 'error') { const t = m.text(); if (!NOISE.some((re) => re.test(t))) r.consoleErrors.push(t.slice(0, 300)); } });
    page.on('response', (res) => {
      const u = res.url();
      if (res.status() < 400) return;
      if (own(u)) r.netFailed.push(`${res.status()} ${new URL(u).pathname}`);
      else if (backend(u)) r.backendFailed.push(`${res.status()} ${res.request().method()} ${new URL(u).pathname}`);
    });
    page.on('requestfailed', (q) => {
      const u = q.url(), err = q.failure()?.errorText ?? '';
      if (/ERR_ABORTED/.test(err)) return; // cancelled by the page (a superseded fetch, a media range)
      if (own(u)) r.netFailed.push(`${err} ${new URL(u).pathname}`);
      else if (backend(u)) r.backendFailed.push(`${err} ${q.method()} ${new URL(u).pathname}`);
    });
    page.on('dialog', (d) => d.dismiss().catch(() => undefined));

    await page.goto(run.url(row.slug), { waitUntil: 'commit' });
    try {
      r.ttr = Math.round(await page.waitForFunction((n) => {
        const h = [...document.querySelectorAll('h1')].find((e) => e.textContent?.trim() === n);
        const body = h?.closest('header')?.nextElementSibling;
        return h && body && !(body.innerText || '').includes('Loading…') ? performance.now() : false;
      }, row.screen, { timeout: 20000, polling: 50 }).then((h) => h.jsonValue()));
    } catch { r.flags.push('not-rendered'); }
    await settle(page);
    const before = await page.evaluate(INSPECT, row.screen);
    if (before.blank && !r.flags.includes('not-rendered')) r.flags.push('blank');

    if (!r.flags.includes('not-rendered')) {
      const frame = page.locator('header', { has: page.locator('h1', { hasText: row.screen }) }).first().locator('xpath=..');
      // 1. Sample, or a real file.
      let fed = false;
      if (row.view === false) {
        if (row.sample) { const b = frame.getByRole('button', { name: 'Sample', exact: true }); if (await b.count()) { await b.first().click(); r.actions.push('sample'); fed = true; } }
        // A mode with a sample and an optional file reads the file first; the sample is the realistic input then.
        for (const f of fed ? [] : row.files ?? []) {
          const files = fixtureFor(f.accept, f.multiple);
          if (!files) { r.actions.push(`no fixture for ${f.accept || 'any file'}`); continue; }
          const input = f.accept ? frame.locator(`input[type=file][accept="${f.accept}"]`) : frame.locator('input[type=file]:not([accept])');
          if (await input.count()) { await input.first().setInputFiles(files).catch((e) => r.actions.push(`file refused: ${e.message.slice(0, 80)}`)); r.actions.push(`file ${files.map((x) => path.basename(x)).join('+')}`); fed = true; }
        }
        if (!row.files?.length && !row.codeInputs) fed = true; // a form: its defaults are the input
      } else {
        const s = await clickFirst(page, frame, SAMPLE_RE);
        if (s) {
          r.actions.push(`sample "${s}"`); fed = true;
          await page.waitForTimeout(300);
          const item = page.locator('[role=menuitem]:visible, [role=option]:visible').first();
          if (await item.count()) { await item.click().catch(() => undefined); r.actions.push('first menu item'); }
        } else {
          const input = frame.locator('input[type=file]');
          if (await input.count()) {
            const accept = await input.first().getAttribute('accept');
            const multiple = (await input.first().getAttribute('multiple')) !== null;
            const files = fixtureFor(accept, multiple);
            if (files) { await input.first().setInputFiles(files).catch((e) => r.actions.push(`file refused: ${e.message.slice(0, 80)}`)); r.actions.push(`file ${files.map((x) => path.basename(x)).join('+')}`); fed = true; }
          }
        }
      }
      await settle(page, 400, 10000);
      // 2. The main button.
      let ran = false;
      if (row.view === false) {
        if (!row.live) { const b = frame.getByRole('button', { name: 'Run', exact: true }); if (await b.count() && !(await b.first().isDisabled())) { await b.first().click(); r.actions.push('run'); ran = true; } }
        else ran = fed;
      } else {
        const b = await clickFirst(page, frame, RUN_RE);
        if (b) { r.actions.push(`"${b}"`); ran = true; }
      }
      if (ran || fed) await settle(page, 600, row.needsBackend ? 30000 : 20000);
      const after = await page.evaluate(INSPECT, row.screen);
      r.text = after.text;
      r.overflowX = after.overflowX;
      if (after.blank && !r.flags.includes('blank')) r.flags.push('blank');
      if (after.crash) { r.flags.push('crash'); r.errorBox = after.crash; }
      // With no backend, a tool that says it needs one is doing its job.
      else if (after.errorBox) { r.flags.push(!run.backendUp && /backend/i.test(after.errorBox) ? 'backend-needed' : 'error-box'); r.errorBox = after.errorBox; }
      if (after.idle) r.idle = after.idle;
      if (row.view === false && (ran || fed) && after.outputEmpty && !after.errorBox && !after.idle) r.flags.push('empty-output');
    }
    if (r.pageErrors.length) r.flags.push('page-error');
    if (r.consoleErrors.length) r.flags.push('console-error');
    if (r.netFailed.length) r.flags.push('net-fail');
    if (r.backendFailed.length && run.backend && run.backendUp) r.flags.push('backend-fail');
    if (r.ttr != null && r.ttr > SLOW_MS) r.flags.push('slow');
    r.shot = path.join(shotsDir, `${row.slug}.jpg`);
    await page.screenshot({ path: r.shot, type: 'jpeg', quality: 70 }).catch(() => undefined);
  } catch (e) {
    r.flags.push('harness-error');
    r.harnessError = String(e?.message ?? e).split('\n')[0].slice(0, 200);
  } finally {
    await ctx.close().catch(() => undefined);
  }
  r.ms = Date.now() - t0;
  return r;
}

const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise((r) => setTimeout(() => r(fallback()), ms))]);

async function runAll(label, run, rows) {
  const shots = path.join(OUT, 'shots', label);
  fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch();
  const results = new Array(rows.length);
  let next = 0, done = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= rows.length) return;
      results[i] = await withTimeout(checkTool(browser, run, rows[i], shots), TOOL_TIMEOUT, () => ({ slug: rows[i].slug, flags: ['timeout'], pageErrors: [], consoleErrors: [], netFailed: [], backendFailed: [], actions: [] }));
      done++;
      const f = results[i].flags;
      if (f.length || done % 50 === 0) console.log(`${label}\t${done}/${rows.length}\t${rows[i].slug}\t${f.join(' ') || 'ok'}`);
    }
  };
  await Promise.all(Array.from({ length: JOBS }, worker));
  await browser.close();
  return results;
}

// ---------- main ----------

const rows = toolList().filter((r) => !ONLY || ONLY.includes(r.slug) || ONLY.includes(r.tool));
makeFixtures();
console.log(`${rows.length} tools, runs: ${RUNS.join(', ')}, ${WIDTH}x${HEIGHT}, out: ${OUT}`);
const all = {};
const closed = await freePort();
// Results so far, after each run: a later run that fails does not lose the earlier ones.
const save = () => fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ tools: rows, runs: all }, null, 1));
const buildPage = RUNS.includes('webview') && fs.existsSync(path.join(WEBVIEW_DIST, 'index.html')) ? await loadBuildPage() : null;

for (const label of RUNS) {
  if (label === 'web' || label === 'backend') {
    if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`Build the app first: cd studio && npx vite build (looked in ${DIST})`);
    const be = label === 'backend' ? await startBackend() : null;
    const { srv, port } = await serve(DIST);
    const backendUrl = be?.url ?? `http://127.0.0.1:${closed}`;
    const init = `window.__DEVVY_BACKEND_URL__ = ${JSON.stringify(backendUrl)};${be?.key ? `window.__DEVVY_ENGINE__ = ${JSON.stringify({ url: be.url, key: be.key })};` : ''}`;
    all[label] = await runAll(label, { url: (s) => `http://127.0.0.1:${port}/?tool=${encodeURIComponent(s)}`, origins: [`http://127.0.0.1:${port}`], backend: backendUrl, backendUp: !!be, init }, rows);
    srv.close();
    if (be) stopBackend();
  } else if (label === 'webview') {
    if (!buildPage) { console.warn(`webview: skipped, no app built for webviews in ${WEBVIEW_DIST} (--webview-dist)`); continue; }
    const indexHtml = fs.readFileSync(path.join(WEBVIEW_DIST, 'index.html'), 'utf8');
    let port = 0;
    const { srv, port: p } = await serve(WEBVIEW_DIST, (u) => u.pathname === '/webview' ? buildPage({
      indexHtml, appUri: `http://localhost:${port}`, cspSource: `http://localhost:${port}`, nonce: 'n0nce',
      config: { kind: 'vscode', view: 'tool', tool: u.searchParams.get('tool'), backendUrl: `http://127.0.0.1:${closed}` }, persist: true,
    }) : null);
    port = p;
    all[label] = await runAll(label, { url: (s) => `http://127.0.0.1:${port}/webview?tool=${encodeURIComponent(s)}`, origins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`], backend: `http://127.0.0.1:${closed}`, backendUp: false, init: VSCODE_STUB }, rows);
    srv.close();
  } else throw new Error(`Unknown run "${label}" (web, backend, webview)`);
  save();
}

const labels = Object.keys(all);
const cell = (x) => (x.flags.length ? x.flags.join(', ') : 'ok') + (x.ttr != null ? ` (${x.ttr} ms)` : '');
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const detail = (x) => esc([x.idle && `needs: ${x.idle}`, x.errorBox && `box: ${x.errorBox}`, x.pageErrors[0] && `page: ${x.pageErrors[0]}`, x.consoleErrors[0] && `console: ${x.consoleErrors[0]}`, x.netFailed[0] && `net: ${x.netFailed[0]}`, x.flags.includes('backend-fail') && `backend: ${x.backendFailed[0]}`, x.harnessError].filter(Boolean).join('; ').slice(0, 300));
const md = [`# All tools smoke test`, '', `${rows.length} tools at ${WIDTH}x${HEIGHT}. Runs: ${labels.join(', ')}. Time to first render in brackets.`, '',
  `| tool | screen | kind | actions | ${labels.join(' | ')} | details |`, `|---|---|---|---|${labels.map(() => '---').join('|')}|---|`,
  ...rows.map((t, i) => `| ${t.slug} | ${esc(t.screen)} | ${t.view ? 'screen' : (t.needsBackend ? 'backend' : 'workbench')} | ${esc(all[labels[0]][i].actions.join(', '))} | ${labels.map((l) => cell(all[l][i])).join(' | ')} | ${labels.map((l) => detail(all[l][i]) && `${l}: ${detail(all[l][i])}`).filter(Boolean).join(' / ')} |`)].join('\n');
fs.writeFileSync(path.join(OUT, 'results.md'), md + '\n');
/** Flags that are a note, not a problem. */
const NOTES = new Set(['backend-needed']);
let flagged = 0;
for (const l of labels) {
  const counts = {};
  for (const x of all[l]) for (const f of x.flags) counts[f] = (counts[f] ?? 0) + 1;
  const n = all[l].filter((x) => x.flags.some((f) => !NOTES.has(f))).length;
  flagged += n;
  const ttrs = all[l].map((x) => x.ttr).filter((x) => x != null).sort((a, b) => a - b);
  console.log(`${l}: ${all[l].length - n} clean, ${n} flagged ${JSON.stringify(counts)}; first render median ${ttrs[Math.floor(ttrs.length / 2)]} ms, slowest ${ttrs.at(-1)} ms`);
}
console.log(`Results: ${path.join(OUT, 'results.md')}`);
process.exit(flagged && !has('keep-going') ? 1 : 0);
