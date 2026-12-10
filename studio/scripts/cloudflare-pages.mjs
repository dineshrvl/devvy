// Writes Cloudflare Pages settings into dist/ after the hosted build (npm run build:hosted).
// Kept out of public/ so the desktop app and the VS Code extension do not ship them.
//
// Routing needs no file: with no 404.html, Pages serves index.html for any path that is not a
// file, which is what the app wants (?tool= deep links, refreshes on any URL).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('Build the app first: dist/index.html is missing.');
if (fs.existsSync(path.join(dist, '404.html'))) throw new Error('dist/404.html would turn off Pages\' single-page routing.');

fs.writeFileSync(path.join(dist, '_headers'), `# Cloudflare Pages response headers for the hosted app
/assets/*
  Cache-Control: public, max-age=31536000, immutable

/pdfjs/*
  Cache-Control: public, max-age=604800

/runtimes/*
  Cache-Control: public, max-age=31536000, immutable

/fonts/*
  Cache-Control: public, max-age=604800

/
  Cache-Control: no-cache

/index.html
  Cache-Control: no-cache

/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
`);

const files = fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
const big = files.filter((f) => fs.statSync(path.join(f.parentPath ?? f.path, f.name)).size > 25 * 1024 * 1024);
console.log(`Cloudflare Pages: ${files.length} files (limit 20,000), ${big.length} over the 25 MB per-file limit`);
if (files.length > 20_000) throw new Error(`Cloudflare Pages takes at most 20,000 files per deploy; this build has ${files.length}.`);
if (big.length) throw new Error(`Files over 25 MB cannot be served by Pages: ${big.map((f) => f.name).join(', ')}`);
