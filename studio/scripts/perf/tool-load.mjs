// Measures how long each tool takes to show, in the web app and in a VS Code webview (emulated).
// See docs/perf/tool-load.md for the method and results.
//
//   node scripts/perf/tool-load.mjs [--web <dist>] [--webview <extension/media/app>] [--runs 3] [--tools a,b] [--engine]
//
// Web: a static server with the hosted app's cache headers (assets immutable, index.html no-cache).
//   cold = a fresh browser profile (empty HTTP cache); warm = the same profile, a second navigation.
// Webview: the extension's page (extension/src/html.ts buildPage) on one origin, the app's files on
//   another (as vscode-resource URIs are), acquireVsCodeApi stubbed. Every panel is a new document:
//   cold = first panel in a fresh profile; warm = another panel after one was opened (what the user
//   sees opening a second tool). Without --engine the configured backend does not answer (the engine
//   is not running, the usual state when a tool tab opens); with --engine a stub answers the store.
//
// "Shown" = the tool header is on screen, no "Loading…" placeholder is left, and the page has not
// changed for 400 ms (no DOM mutation, no request in flight); the time reported is that of the last
// change before the quiet period (visually complete), from navigation start.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const studio = path.resolve(here, '..', '..');
const repo = path.resolve(studio, '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const has = (name) => process.argv.includes(`--${name}`);
const RUNS = Number(arg('runs', 3));
const webDir = has('web') ? path.resolve(arg('web')) : null;
const viewDir = has('webview') ? path.resolve(arg('webview')) : null;
const engine = has('engine');

export const TOOLS = [
  ['json-tools', 'JSON Formatter'], ['text-compare', 'Text Diff'], ['csv-grid', 'CSV Studio'],
  ['sheet-vue', 'SheetVue'], ['excel-viewer', 'Excel Viewer'], ['pdf-workspace', 'PDF Studio'],
  ['word-viewer', 'Word Viewer'], ['rest-api-tester', 'API Client'], ['grpc-tester', 'gRPC Tester'],
  ['regex-studio', 'Regex'], ['image-compressor', 'Image Compressor'],
];
const only = arg('tools');
const tools = only ? TOOLS.filter(([s]) => only.split(',').includes(s)) : TOOLS;

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.map': 'application/json' };

/** A static server. `page(url)` may answer a path itself. */
function serve(root, { immutable, page }) {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }); res.end(); return; }
    if (u.pathname.startsWith('/api/studio/store')) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end('{"items":[]}'); return;
    }
    const custom = page?.(u);
    if (custom) { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' }); res.end(custom); return; }
    let p = path.join(root, decodeURIComponent(u.pathname));
    if (!p.startsWith(root)) { res.writeHead(403); res.end(); return; }
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
    const headers = { 'Content-Type': MIME[path.extname(p)] ?? 'application/octet-stream', 'Access-Control-Allow-Origin': '*' };
    headers['Cache-Control'] = immutable && /\/assets\//.test(p) ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, headers);
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, port: srv.address().port })));
}

/** Installed in the page before anything runs: records DOM changes and requests in flight. */
const PROBE = `
window.__perf = { last: 0, inflight: 0 };
new MutationObserver(() => { window.__perf.last = performance.now(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
`;

async function waitShown(page, name, timeout = 20000) {
  const t0 = Date.now();
  let inflight = 0, lastNet = 0;
  const onReq = () => { inflight++; };
  const onDone = () => { inflight = Math.max(0, inflight - 1); lastNet = Date.now(); };
  page.on('request', onReq); page.on('requestfinished', onDone); page.on('requestfailed', onDone);
  try {
    await page.waitForFunction((n) => {
      const h = [...document.querySelectorAll('h1')].some((e) => e.textContent?.trim() === n);
      return h && !document.body.innerText.includes('Loading…');
    }, name, { timeout, polling: 25 });
    for (;;) {
      const { last, now } = await page.evaluate(() => ({ last: window.__perf.last, now: performance.now() }));
      if (now - last >= 400 && inflight === 0 && Date.now() - lastNet >= 400) return last;
      if (Date.now() - t0 > timeout) return last;
      await page.waitForTimeout(50);
    }
  } finally { page.off('request', onReq); page.off('requestfinished', onDone); page.off('requestfailed', onDone); }
}

async function webRun(port, slug, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-perf-'));
  const ctx = await chromium.launchPersistentContext(dir, { viewport: { width: 1400, height: 900 } });
  await localOnly(ctx);
  try {
    const page = ctx.pages()[0] ?? await ctx.newPage();
    await page.addInitScript(PROBE);
    await page.goto(`http://127.0.0.1:${port}/?tool=${slug}`);
    const cold = await waitShown(page, name);
    const p2 = await ctx.newPage();
    await p2.addInitScript(PROBE);
    await p2.goto(`http://127.0.0.1:${port}/?tool=${slug}`);
    const warm = await waitShown(p2, name);
    return { cold, warm };
  } finally { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

let buildPage;
async function loadBuildPage() {
  const esbuild = require(path.join(repo, 'extension', 'node_modules', 'esbuild'));
  const out = path.join(os.tmpdir(), `devvy-html-${process.pid}.cjs`);
  await esbuild.build({ entryPoints: [path.join(repo, 'extension', 'src', 'html.ts')], outfile: out, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' });
  buildPage = require(out).buildPage;
}

const STUB = `
(function () {
  var state = undefined;
  window.acquireVsCodeApi = function () {
    return {
      getState: function () { return state; }, setState: function (s) { state = s; },
      postMessage: function (m) {
        if (m && m.type === 'request') setTimeout(function () {
          var r = m.method === 'secrets' ? { type: 'reply', id: m.id, ok: true, result: { values: {} } } : { type: 'reply', id: m.id, ok: false, error: 'stub' };
          window.dispatchEvent(new MessageEvent('message', { data: r }));
        }, 2);
      },
    };
  };
})();
`;

async function viewRun(port, slug, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-perf-'));
  const ctx = await chromium.launchPersistentContext(dir, { viewport: { width: 1400, height: 900 } });
  await localOnly(ctx);
  try {
    const open = async () => {
      const page = await ctx.newPage();
      await page.addInitScript(STUB + PROBE);
      await page.goto(`http://127.0.0.1:${port}/webview?tool=${slug}`);
      return waitShown(page, name);
    };
    const cold = await open();
    const warm = await open();
    return { cold, warm };
  } finally { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Only this computer: other hosts (tool pack index, update check) fail at once, as offline, so they do not hold the measure. */
const localOnly = (ctx) => ctx.route((u) => !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u.href), (r) => r.abort());

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/** --diag: one cold load of the first tool, with its request waterfall and when the header and placeholder changed. */
async function diag(url, name, init) {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  await localOnly(page);
  await page.addInitScript(init + PROBE + `window.__marks=[];new MutationObserver(()=>{const h=[...document.querySelectorAll('h1')].map(e=>e.textContent).join('|');const l=!!document.body&&document.body.innerText.includes('Loading…');const k=h+(l?' [Loading…]':'');if(window.__lk!==k){window.__lk=k;window.__marks.push([Math.round(performance.now()),k.slice(0,60)])}}).observe(document,{subtree:true,childList:true});`);
  page.on('console', (m) => { if (m.type() === 'error') console.log('  console:', m.text().slice(0, 160)); });
  await page.goto(url);
  const shown = await waitShown(page, name);
  const r = await page.evaluate(() => ({ marks: window.__marks, res: performance.getEntriesByType('resource').map((e) => [Math.round(e.startTime), Math.round(e.responseEnd), e.encodedBodySize, e.name.split('/').pop().slice(0, 50)]) }));
  console.log(`  shown at ${Math.round(shown)} ms; marks ${JSON.stringify(r.marks)}`);
  for (const x of r.res.sort((a, c) => a[0] - c[0])) console.log(`  ${x[0]}\t${x[1]}\t${(x[2] / 1024).toFixed(0)} KB\t${x[3]}`);
  await b.close();
}

async function bench(label, run, url) {
  if (has('diag')) { console.log(label); await diag(url(tools[0][0]), tools[0][1], label.startsWith('web') && label !== 'web' ? STUB : ''); return []; }
  const rows = [];
  for (const [slug, name] of tools) {
    const cold = [], warm = [];
    for (let i = 0; i < RUNS; i++) { const r = await run(slug, name); cold.push(r.cold); warm.push(r.warm); }
    const row = { tool: name, cold: Math.round(median(cold)), warm: Math.round(median(warm)) };
    rows.push(row);
    console.log(`${label}\t${row.tool}\tcold ${row.cold} ms\twarm ${row.warm} ms`);
  }
  return rows;
}

const results = {};
if (webDir) {
  const { srv, port } = await serve(webDir, { immutable: true });
  results.web = await bench('web', (s, n) => webRun(port, s, n), (s) => `http://127.0.0.1:${port}/?tool=${s}`);
  srv.close();
}
if (viewDir) {
  await loadBuildPage();
  const indexHtml = fs.readFileSync(path.join(viewDir, 'index.html'), 'utf8');
  // The app's files are served from "localhost" and the page from "127.0.0.1": two origins, as in VS Code.
  // No engine: an address where nothing listens (the configured backend while the engine is not running).
  const closed = await new Promise((r) => { const t = http.createServer().listen(0, '127.0.0.1', () => { const n = t.address().port; t.close(() => r(n)); }); });
  let port = 0;
  const { srv, port: p } = await serve(viewDir, {
    immutable: false,
    page: (u) => u.pathname === '/webview' ? buildPage({
      indexHtml, appUri: `http://localhost:${port}`, cspSource: `http://localhost:${port}`, nonce: 'n0nce',
      config: { kind: 'vscode', view: 'tool', tool: u.searchParams.get('tool'), backendUrl: engine ? `http://127.0.0.1:${port}` : `http://127.0.0.1:${closed}`, ...(engine ? { engineKey: 'perf' } : {}) },
      persist: true,
    }) : null,
  });
  port = p;
  results.webview = await bench(engine ? 'webview+engine' : 'webview', (s, n) => viewRun(port, s, n), (s) => `http://127.0.0.1:${port}/webview?tool=${s}`);
  srv.close();
}
if (has('json')) fs.writeFileSync(arg('json'), JSON.stringify(results, null, 2));
