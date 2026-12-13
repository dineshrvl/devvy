// Builds the files the extension ships: dist/extension.js (the extension host, Node), dist/hub.js (the Perf Hub page) and
// dist/webview.js (the panel's page). Both bundle the app's shared modules
// (studio/src/tools/network/_speed.ts and _curlTiming.ts) straight from the repository.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const common = { bundle: true, minify: true, sourcemap: false, legalComments: 'none', logLevel: 'info', target: 'es2022' };

await esbuild.build({ ...common, entryPoints: [path.join(root, 'src/extension.ts')], outfile: path.join(root, 'dist/extension.js'), platform: 'node', format: 'cjs', external: ['vscode'] });
await esbuild.build({ ...common, entryPoints: [path.join(root, 'src/webview/main.ts')], outfile: path.join(root, 'dist/webview.js'), platform: 'browser', format: 'iife' });
await esbuild.build({ ...common, entryPoints: [path.join(root, 'src/webview/hub.ts')], outfile: path.join(root, 'dist/hub.js'), platform: 'browser', format: 'iife' });
