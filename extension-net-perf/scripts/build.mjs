// Builds the files the extension ships:
//   dist/extension.js  the extension host (Node; VS Code adapters around src/core)
//   dist/dmeter-heavy.js  SSH, JMX, k6 generation, runners: loaded by the extension on first use
//   dist/cli.js        the headless runner (Node; src/core only): node dist/cli.js run plan.jmx --nodes …
//   dist/plan.js       the Test Plan page (browser; talks to its host through src/ui/planProtocol.ts only)
//   dist/run.js        the Run page (suites, k6 scripts, plans: live and finished runs)
//   dist/hub.js        the Hub page (k6 test builder, collections, runs)
//   dist/webview.js    the network tools panel's page
// The pages bundle the app's shared modules (studio/src/tools/network/_speed.ts and _curlTiming.ts) from
// the repository. ssh2 is bundled; its optional native parts (cpu-features, the sshcrypto addon) stay out,
// so ssh2 runs on its pure-JavaScript code everywhere. `?raw` imports (the k6 runtime) become strings.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = {
  name: 'raw',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: path.resolve(a.resolveDir, a.path.replace(/\?raw$/, '')), namespace: 'raw' }));
    b.onLoad({ filter: /.*/, namespace: 'raw' }, async (a) => ({ contents: await readFile(a.path, 'utf8'), loader: 'text' }));
  },
};
// ssh2 requires these inside try/catch and falls back to JavaScript when they are missing.
const sshNatives = {
  name: 'ssh2-natives',
  setup(b) {
    b.onResolve({ filter: /^cpu-features$|sshcrypto\.node$/ }, (a) => ({ path: a.path, external: true }));
  },
};
// The extension loads the heavy core (SSH, JMX, k6 generation, runners) from its own file on first use.
const heavySplit = {
  name: 'heavy-split',
  setup(b) {
    // A plain require (not import()) so the extension host's CommonJS loader takes it like any other file.
    b.onLoad({ filter: /core[\\/]app[\\/]planHost\.ts$/ }, async (a) => ({ contents: (await readFile(a.path, 'utf8')).replace("import('./heavy')", "Promise.resolve().then(() => require('./dmeter-heavy.js'))"), loader: 'ts' }));
    b.onResolve({ filter: /^\.\/dmeter-heavy\.js$/ }, (a) => ({ path: a.path, external: true }));
  },
};
const common = { bundle: true, minify: true, sourcemap: false, legalComments: 'none', logLevel: 'info', target: 'es2022', plugins: [raw] };
const node = { ...common, platform: 'node', format: 'cjs', plugins: [raw, sshNatives] };

await esbuild.build({ ...node, plugins: [raw, sshNatives, heavySplit], entryPoints: [path.join(root, 'src/extension.ts')], outfile: path.join(root, 'dist/extension.js'), external: ['vscode'] });
await esbuild.build({ ...node, entryPoints: [path.join(root, 'src/core/app/heavy.ts')], outfile: path.join(root, 'dist/dmeter-heavy.js') });
await esbuild.build({ ...node, entryPoints: [path.join(root, 'src/cli.ts')], outfile: path.join(root, 'dist/cli.js'), banner: { js: '#!/usr/bin/env node' } });
await esbuild.build({ ...common, entryPoints: [path.join(root, 'src/webview/main.ts')], outfile: path.join(root, 'dist/webview.js'), platform: 'browser', format: 'iife' });
await esbuild.build({ ...common, entryPoints: [path.join(root, 'src/webview/plan.ts')], outfile: path.join(root, 'dist/plan.js'), platform: 'browser', format: 'iife' });
await esbuild.build({ ...common, entryPoints: [path.join(root, 'src/webview/run.ts')], outfile: path.join(root, 'dist/run.js'), platform: 'browser', format: 'iife' });
await esbuild.build({ ...common, entryPoints: [path.join(root, 'src/webview/hub.ts')], outfile: path.join(root, 'dist/hub.js'), platform: 'browser', format: 'iife' });
