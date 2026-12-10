// Python for the web app, served from the app's own origin and fetched only when a data tool needs it
// (DataFrame Studio, SQL on Files: docs/guide/data-science.md).
//
// Pyodide (CPython compiled to WebAssembly, MPL-2.0) and the wheels the tools load (pandas, numpy,
// DuckDB, pyarrow and what they need) are pinned here by version and checksum. They are never part of
// the JavaScript bundle, and only the hosted web build (VITE_HOSTED=1) copies them into dist/runtimes/:
// the desktop app and the VS Code extension run the same tools on the engine (backend/addons.py), so
// their installers do not carry them. The page fetches them on first use, after the user agrees, and
// keeps them in Cache Storage (studio/src/tools/data/_py.worker.ts).
//
//   node scripts/runtimes.mjs            download and check into vendor/pyodide/<version>/ (git-ignored)
//   node scripts/runtimes.mjs --check    exit 1 unless every file is there and matches
//
// The Pyodide package comes from npm (checked against its published sha512 integrity); its
// pyodide-lock.json lists every wheel with its sha256, and each wheel downloaded from the Pyodide
// release is checked against that. Behind a proxy, run Node with NODE_USE_ENV_PROXY=1.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const STUDIO = path.resolve(here, '..');

export const PYODIDE = {
  version: '314.0.8',
  npm: 'https://registry.npmjs.org/pyodide/-/pyodide-314.0.8.tgz',
  integrity: 'sha512-74Wq1kXOC+CCEzAfxuRAO701nAcCMLjf8NrwvWpu8S41dVMXwXmLQ05dYB+F4e46AdnGo0oq7YHSVUpHsoarLQ==',
  wheels: 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/',
  /** From the npm package: the interpreter, its standard library and the package list. */
  core: ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'],
  /** Groups the app asks for, by Pyodide package name; their dependencies are added from the lock file. */
  groups: { pandas: ['pandas'], duckdb: ['duckdb'], pyarrow: ['pyarrow'] },
};

export const vendorDir = (root = STUDIO) => path.join(root, 'vendor', 'pyodide', PYODIDE.version);

/**
 * Text recognition on the device (Image to text, docs/tools): Tesseract compiled to WebAssembly
 * (tesseract.js and tesseract.js-core, Apache-2.0) with the English model (Apache-2.0, packaged as
 * @tesseract.js-data/eng, MIT). Copied into the hosted web app and the mobile app, where there is no
 * engine; the desktop app and VS Code use Tesseract on the engine. Each file comes from its npm package,
 * checked against the package's published sha512 integrity. Only one of the three cores is fetched by
 * a browser: the worker picks the fastest one it supports.
 */
export const TESSERACT = {
  version: '7.0.0',
  packages: [
    { npm: 'https://registry.npmjs.org/tesseract.js/-/tesseract.js-7.0.0.tgz',
      integrity: 'sha512-exPBkd+z+wM1BuMkx/Bjv43OeLBxhL5kKWsz/9JY+DXcXdiBjiAch0V49QR3oAJqCaL5qURE0vx9Eo+G5YE7mA==',
      files: { 'dist/tesseract.esm.min.js': 'tesseract.esm.min.js', 'dist/worker.min.js': 'worker.min.js', 'LICENSE.md': 'LICENSE-tesseract.js.md' } },
    { npm: 'https://registry.npmjs.org/tesseract.js-core/-/tesseract.js-core-7.0.0.tgz',
      integrity: 'sha512-WnNH518NzmbSq9zgTPeoF8c+xmilS8rFIl1YKbk/ptuuc7p6cLNELNuPAzcmsYw450ca6bLa8j3t0VAtq435Vw==',
      files: { 'tesseract-core-lstm.wasm.js': 'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js': 'tesseract-core-simd-lstm.wasm.js',
        'tesseract-core-relaxedsimd-lstm.wasm.js': 'tesseract-core-relaxedsimd-lstm.wasm.js', 'LICENSE': 'LICENSE-tesseract.js-core' } },
    { npm: 'https://registry.npmjs.org/@tesseract.js-data/eng/-/eng-1.0.0.tgz',
      integrity: 'sha512-mbTumm6KQPUHyzTPQaF3ObXYnx0SqqfV2nabqFVQBwD6Kl7PhGSLSzOlfFTWy0P3BjghaSKA2W9GB19Jk+ZcTg==',
      files: { '4.0.0_best_int/eng.traineddata.gz': 'lang/eng.traineddata.gz' } },
  ],
  /** Languages on the device; the rest need Tesseract on the engine. */
  languages: ['eng'],
};
export const ocrDir = (root = STUDIO) => path.join(root, 'vendor', 'tesseract', TESSERACT.version);

/** Download and check the OCR runtime into vendor/tesseract/<version>/. */
export async function vendorOcr(root = STUDIO, log = console.log) {
  const dir = ocrDir(root);
  for (const pkg of TESSERACT.packages) {
    const names = Object.values(pkg.files);
    const stamp = path.join(dir, `.ok-${crypto.createHash('sha1').update(pkg.npm).digest('hex').slice(0, 10)}`);
    if (fs.existsSync(stamp) && names.every((n) => fs.existsSync(path.join(dir, n)))) continue;
    log(`runtimes: downloading ${pkg.npm.split('/').pop()}`);
    const tgz = await get(pkg.npm);
    const got = `sha512-${crypto.createHash('sha512').update(tgz).digest('base64')}`;
    if (got !== pkg.integrity) throw new Error(`${pkg.npm} does not match its pinned checksum (${got}).`);
    const files = untar(tgz);
    for (const [from, to] of Object.entries(pkg.files)) {
      const b = files.get(`package/${from}`);
      if (!b) throw new Error(`${pkg.npm} has no ${from}.`);
      fs.mkdirSync(path.dirname(path.join(dir, to)), { recursive: true });
      fs.writeFileSync(path.join(dir, to), b);
    }
    fs.writeFileSync(stamp, pkg.integrity);
  }
  const manifest = ocrManifest(root);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1));
  return { dir, manifest };
}

/** manifest.json for the OCR runtime: its files and sizes, the languages it has, and how much one first use downloads. */
export function ocrManifest(root = STUDIO) {
  const dir = ocrDir(root);
  const files = TESSERACT.packages.flatMap((p) => Object.values(p.files)).map((name) => ({ name, size: fs.statSync(path.join(dir, name)).size }));
  const size = (n) => files.find((f) => f.name === n)?.size ?? 0;
  const firstUse = size('tesseract.esm.min.js') + size('worker.min.js') + size('tesseract-core-simd-lstm.wasm.js') + size('lang/eng.traineddata.gz');
  return { version: TESSERACT.version, languages: TESSERACT.languages, files, firstUse };
}

/** The OCR runtime's files to serve, or null when it has not been downloaded. */
export function ocrVendored(root = STUDIO) {
  const dir = ocrDir(root);
  const m = path.join(dir, 'manifest.json');
  if (!fs.existsSync(m)) return null;
  const manifest = JSON.parse(fs.readFileSync(m, 'utf8'));
  if (!manifest.files.every((f) => fs.existsSync(path.join(dir, f.name)))) return null;
  return { dir, manifest, files: [...manifest.files.map((f) => f.name), 'manifest.json'] };
}

/** Whether a build copies the OCR runtime: the hosted web app and the mobile app (no engine there), or VITE_OCR_RUNTIME=1; never with VITE_OCR_RUNTIME=0. */
export function wantsOcrRuntime(env = process.env) {
  if (env.VITE_OCR_RUNTIME === '0') return false;
  return env.VITE_SURFACE === 'mobile' || ['1', 'true'].includes(env.VITE_HOSTED ?? '') || ['1', 'true'].includes(env.VITE_OCR_RUNTIME ?? '');
}

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url}: ${res.status} ${res.statusText}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Files of a .tgz (ustar), by name. */
export function untar(tgz) {
  const tar = zlib.gunzipSync(tgz);
  const out = new Map();
  for (let off = 0; off + 512 <= tar.length;) {
    const name = tar.subarray(off, off + 100).toString('utf8').replace(/\0.*$/s, '');
    if (!name) break;
    const size = parseInt(tar.subarray(off + 124, off + 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8);
    const prefix = tar.subarray(off + 345, off + 500).toString('utf8').replace(/\0.*$/s, '');
    const type = String.fromCharCode(tar[off + 156] || 48);
    if (type === '0' || type === '\0') out.set(prefix ? `${prefix}/${name}` : name, tar.subarray(off + 512, off + 512 + size));
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

/** Every Pyodide package a group needs, its dependencies first. */
export function closure(lock, names) {
  const out = [];
  const visit = (n) => {
    const p = lock.packages[n];
    if (!p) throw new Error(`Pyodide ${PYODIDE.version} has no package ${n}.`);
    if (out.includes(n)) return;
    for (const d of p.depends ?? []) visit(d);
    out.push(n);
  };
  for (const n of names) visit(n);
  return out;
}

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** manifest.json: what the page downloads for each group, with sizes for the "about N MB" prompt and progress. */
export function buildManifest(lock, sizes) {
  const groups = {};
  for (const [g, names] of Object.entries(PYODIDE.groups)) {
    const pkgs = closure(lock, names);
    groups[g] = { packages: pkgs, files: pkgs.map((n) => ({ name: lock.packages[n].file_name, size: sizes[lock.packages[n].file_name] })) };
  }
  return { version: PYODIDE.version, core: PYODIDE.core.map((name) => ({ name, size: sizes[name] })), groups };
}

export async function vendor(root = STUDIO, log = console.log) {
  const dir = vendorDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const sizes = {};
  const have = (f, check) => { const p = path.join(dir, f); if (!fs.existsSync(p)) return false; const b = fs.readFileSync(p); if (!check(b)) return false; sizes[f] = b.length; return true; };
  let lockBuf = fs.existsSync(path.join(dir, '.npm-ok')) ? fs.readFileSync(path.join(dir, 'pyodide-lock.json')) : null;
  if (!lockBuf || !PYODIDE.core.every((f) => fs.existsSync(path.join(dir, f)))) {
    log(`runtimes: downloading Pyodide ${PYODIDE.version} from npm`);
    const tgz = await get(PYODIDE.npm);
    const got = `sha512-${crypto.createHash('sha512').update(tgz).digest('base64')}`;
    if (got !== PYODIDE.integrity) throw new Error(`The Pyodide package does not match its pinned checksum (${got}).`);
    const files = untar(tgz);
    for (const f of PYODIDE.core) {
      const b = files.get(`package/${f}`);
      if (!b) throw new Error(`The Pyodide package has no ${f}.`);
      fs.writeFileSync(path.join(dir, f), b);
    }
    fs.writeFileSync(path.join(dir, '.npm-ok'), PYODIDE.integrity);
    lockBuf = fs.readFileSync(path.join(dir, 'pyodide-lock.json'));
  }
  for (const f of PYODIDE.core) sizes[f] = fs.statSync(path.join(dir, f)).size;
  const lock = JSON.parse(lockBuf.toString('utf8'));
  const all = [...new Set(Object.values(PYODIDE.groups).flatMap((names) => closure(lock, names)))];
  for (const n of all) {
    const { file_name: f, sha256: want } = lock.packages[n];
    if (have(f, (b) => sha256(b) === want)) continue;
    log(`runtimes: downloading ${f}`);
    const b = await get(PYODIDE.wheels + f);
    if (sha256(b) !== want) throw new Error(`${f} does not match the checksum in pyodide-lock.json.`);
    fs.writeFileSync(path.join(dir, f), b);
    sizes[f] = b.length;
  }
  const manifest = buildManifest(lock, sizes);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1));
  return { dir, manifest };
}

/** The files to serve (the manifest's, and the manifest itself), or null when the folder is incomplete. */
export function vendored(root = STUDIO) {
  const dir = vendorDir(root);
  const m = path.join(dir, 'manifest.json');
  if (!fs.existsSync(m)) return null;
  const manifest = JSON.parse(fs.readFileSync(m, 'utf8'));
  const files = [...manifest.core, ...Object.values(manifest.groups).flatMap((g) => g.files)];
  if (!files.every((f) => fs.existsSync(path.join(dir, f.name)))) return null;
  return { dir, manifest, files: [...new Set(files.map((f) => f.name)), 'manifest.json'] };
}

export const runtimeBytes = (manifest, groups) => [...manifest.core, ...groups.flatMap((g) => manifest.groups[g]?.files ?? [])]
  .reduce((n, f) => n + f.size, 0);

const truthy = (v) => v === '1' || v === 'true';
/** Whether a build copies the runtime: the hosted web app, or VITE_PY_RUNTIME=1; never with VITE_PY_RUNTIME=0 or a mobile build. */
export function wantsRuntime(env = process.env) {
  if (env.VITE_PY_RUNTIME === '0' || env.VITE_SURFACE === 'mobile') return false;
  return truthy(env.VITE_HOSTED ?? '') || truthy(env.VITE_PY_RUNTIME ?? '');
}

/**
 * Vite plugin. Dev server: serves /runtimes/pyodide/<version>/ from vendor/ when it has been downloaded.
 * Build: copies it into <outDir>/runtimes/pyodide/<version>/ for the hosted web app only, downloading
 * it first when needed. Other builds (desktop, VS Code, mobile, company editions without
 * VITE_PY_RUNTIME=1) are unchanged: the data tools use the engine there.
 */
export function runtimesPlugin(env = process.env) {
  let outDir = 'dist', root = STUDIO;
  const prefix = `/runtimes/pyodide/${PYODIDE.version}/`;
  const ocrPrefix = `/runtimes/tesseract/${TESSERACT.version}/`;
  return {
    name: 'devvy-runtimes',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); root = c.root; },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        if (url.startsWith(ocrPrefix)) {
          const v = ocrVendored(root);
          const f = decodeURIComponent(url.slice(ocrPrefix.length));
          if (!v || !v.files.includes(f)) { res.statusCode = 404; res.end('Not vendored: run node scripts/runtimes.mjs --ocr'); return; }
          res.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.json') ? 'application/json' : 'application/octet-stream');
          fs.createReadStream(path.join(v.dir, f)).pipe(res);
          return;
        }
        if (!url.startsWith(prefix)) return next();
        const v = vendored(root);
        const f = decodeURIComponent(url.slice(prefix.length));
        if (!v || !v.files.includes(f)) { res.statusCode = 404; res.end('Not vendored: run node scripts/runtimes.mjs'); return; }
        res.setHeader('Content-Type', f.endsWith('.wasm') ? 'application/wasm' : f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.json') ? 'application/json' : 'application/octet-stream');
        fs.createReadStream(path.join(v.dir, f)).pipe(res);
      });
    },
    async writeBundle() {
      if (wantsOcrRuntime(env)) {
        let o = ocrVendored(root);
        if (!o) { await vendorOcr(root); o = ocrVendored(root); }
        const dest = path.join(outDir, 'runtimes', 'tesseract', TESSERACT.version);
        for (const f of o.files) { fs.mkdirSync(path.dirname(path.join(dest, f)), { recursive: true }); fs.copyFileSync(path.join(o.dir, f), path.join(dest, f)); }
        console.log(`runtimes: Tesseract ${TESSERACT.version} copied to ${path.relative(root, dest)} (${(o.manifest.firstUse / 1e6).toFixed(1)} MB fetched by the page on first use)`);
      }
      if (!wantsRuntime(env)) return;
      let v = vendored(root);
      if (!v) { await vendor(root); v = vendored(root); }
      const dest = path.join(outDir, 'runtimes', 'pyodide', PYODIDE.version);
      fs.mkdirSync(dest, { recursive: true });
      for (const f of v.files) fs.copyFileSync(path.join(v.dir, f), path.join(dest, f));
      const mb = (v.files.reduce((n, f) => n + fs.statSync(path.join(dest, f)).size, 0) / 1e6).toFixed(1);
      console.log(`runtimes: Pyodide ${PYODIDE.version} with pandas, DuckDB and pyarrow copied to ${path.relative(root, dest)} (${mb} MB, fetched by the page only when used)`);
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--ocr')) {
    const { dir, manifest } = await vendorOcr();
    console.log(`runtimes: Tesseract ${manifest.version} ready in ${dir} (${(manifest.firstUse / 1e6).toFixed(1)} MB on first use)`);
  } else if (process.argv.includes('--check')) {
    const v = vendored();
    if (!v) { console.error('runtimes: not vendored; run node scripts/runtimes.mjs'); process.exit(1); }
    console.log(`runtimes: ${v.files.length} files in ${v.dir}`);
  } else {
    const { dir, manifest } = await vendor();
    for (const g of Object.keys(manifest.groups)) console.log(`runtimes: ${g}: ${(runtimeBytes(manifest, [g]) / 1e6).toFixed(1)} MB with the interpreter`);
    console.log(`runtimes: ready in ${dir}`);
  }
}
