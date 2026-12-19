// Builds everything the extension ships:
//   media/app/            the Devvy app (studio), built for webviews (relative asset paths)
//   dist/core/            the headless registry and runner for Node (studio/src/headless)
//   media/icons/          each tool's icon as SVG, for its editor tab and tree row (scripts/icons.mjs)
//   dist/extension.js     the extension itself
// `--ext-only` rebuilds only dist/extension.js, for quick iteration.
//
// The line (studio/src/platform/publicServers.ts): the published extension is the open-source line
// (`oss`: GitHub addresses only), and that is the default here. A company edition (VITE_EDITION) is the
// commercial line. VITE_LINE=commercial|oss overrides. An oss build ends with scripts/oss-check.mjs,
// which fails the build if a commercial address is left anywhere in what the extension ships.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { createRequire } from 'node:module';
import { writeIcons } from './icons.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, '..');
const studio = path.resolve(ext, '..', 'studio');
const extOnly = process.argv.includes('--ext-only');
const line = process.env.VITE_LINE || (process.env.VITE_EDITION ? 'commercial' : 'oss');
if (line !== 'oss' && line !== 'commercial') { console.error(`VITE_LINE must be "commercial" or "oss", not "${line}"`); process.exit(2); }
console.log(`line: ${line}`);

const run = (cmd, cwd, env = {}) => { console.log(`> ${cmd}`); execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...env } }); };
const size = (p) => { let n = 0; for (const f of fs.readdirSync(p, { withFileTypes: true, recursive: true })) if (f.isFile()) n += fs.statSync(path.join(f.parentPath ?? f.path, f.name)).size; return n; };
const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;

/**
 * VS Code serves webview files with a MIME type from their extension and does not know `.mjs`, so a
 * module script with that extension is refused (the PDF.js worker). Rename each to `.js` and
 * rewrite the references to it in the built files.
 */
function renameModuleScripts(dir) {
  const mjs = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs'));
  if (!mjs.length) return;
  const renames = mjs.map((f) => [f, f.replace(/\.mjs$/, '.mjs.js')]);
  for (const [from, to] of renames) fs.renameSync(path.join(dir, from), path.join(dir, to));
  for (const f of fs.readdirSync(dir)) {
    if (!/\.(js|css|html)$/.test(f)) continue;
    const p = path.join(dir, f);
    let text = fs.readFileSync(p, 'utf8');
    let changed = false;
    for (const [from, to] of renames) if (text.includes(from)) { text = text.split(from).join(to); changed = true; }
    if (changed) fs.writeFileSync(p, text);
  }
  console.log(`renamed for webviews: ${renames.map(([a, b]) => `${a} -> ${b}`).join(', ')}`);
}

if (!extOnly) {
  if (!fs.existsSync(path.join(studio, 'node_modules'))) run('npm install --legacy-peer-deps --no-audit --no-fund', studio);

  const app = path.join(ext, 'media', 'app');
  run(`npx vite build --base ./ --outDir "${app}" --emptyOutDir`, studio, { NODE_ENV: 'production', VITE_LINE: line });
  // The desktop app's Google sign-in page is not used inside the editor.
  fs.rmSync(path.join(app, 'oauth-callback.html'), { force: true });
  renameModuleScripts(path.join(app, 'assets'));
  // Load-time budget (docs/perf/tool-load.md): the code every tool tab waits for, and the app preload.
  run(`node scripts/perf/budget.mjs "${app}"`, studio);
  console.log(`app: ${mb(size(app))}`);

  const core = path.join(ext, 'dist', 'core');
  run('npx vite build -c vite.headless.config.ts', studio, { HEADLESS_OUT: core, NODE_ENV: 'production', VITE_LINE: line });
  console.log(`core: ${mb(size(core))}`);

  // Each tool's icon, for its editor tab and its row in the Devvy view.
  const { entries, categories } = createRequire(import.meta.url)(path.join(core, 'devvy-core.cjs'));
  // The settings and variables pages' tabs (src/browse.ts, PAGES) too.
  const pages = [{ icon: 'Settings', hue: 215 }, { icon: 'Variable', hue: 200 }];
  const n = writeIcons([...entries(), ...categories(), ...pages], path.join(studio, 'node_modules', 'lucide-react', 'dist', 'esm', 'icons'), path.join(ext, 'media', 'icons'));
  console.log(`icons: ${n}`);
}

await esbuild.build({
  entryPoints: [path.join(ext, 'src', 'extension.ts')],
  outfile: path.join(ext, 'dist', 'extension.js'),
  bundle: true, platform: 'node', format: 'cjs', target: 'node18',
  external: ['vscode'], sourcemap: false, minify: false, logLevel: 'info',
  // A company edition (VITE_EDITION=<id>, editions/<id>/) names the app panel after itself.
  // An edition built without licensing ("licensing": false) starts its engine unlocked (DEVVY_EDITION_UNLOCKED).
  define: await (async () => {
    const ed = process.env.VITE_EDITION ? (await import('../../studio/scripts/edition.mjs')).selectedEdition().config : null;
    // An edition with its own update server (updateUrl) takes the engine and its own updates from there (src/editionUpdate.ts).
    const releases = ed?.updateUrl ? `${new URL(ed.updateUrl).origin}/releases` : '';
    return { __DEVVY_LINE__: JSON.stringify(line), __PRODUCT_NAME__: JSON.stringify(ed?.name ?? 'Devvy Studio'), __EDITION_UNLOCKED__: JSON.stringify(ed?.licensing === false), __EDITION_RELEASES__: JSON.stringify(releases) };
  })(),
});

for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) fs.copyFileSync(path.join(ext, '..', f), path.join(ext, f));
if (line === 'oss') run('node scripts/oss-check.mjs', ext);
console.log('done');
