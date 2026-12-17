// Load-time budget for a built app (docs/perf/tool-load.md): fails when the code every tool waits
// for grows past its budget, or when index.html stops preloading the app.
//
//   node scripts/perf/budget.mjs [dist]        (default: dist)
//   VITE_EDITION=<id> node scripts/perf/budget.mjs [dist]   a company edition's build
//
// Run by the extension build (extension/scripts/build.mjs) and by `npm run perf:budget`.
//
// A company edition (docs/guide/company-edition.md) builds its own files into the app chunk: its
// logo, fonts and tools (the __EDITION__ payload) and, with "icons": "tabler", its icon set. Its
// budget is the public one plus exactly those bytes (editionAllowance), so the public budget still
// guards the app's own code in every edition and the public build's budget never changes.
import fs from 'node:fs';
import path from 'node:path';

/**
 * Bytes, uncompressed. Measured at about 240 KB, 2.9 MB and 0.83 MB when set; the head room is for growth, not for new eager libraries.
 * App raised from 3.40 MB to 3.45 MB for the office-format conversions (ODT, RTF, iWork, XPS, Visio, Publisher, email,
 * vCard and iCalendar): about 55 KB of mode definitions and help text in the catalogue, with every reader and writer lazy.
 * App raised from 3.45 MB to 3.50 MB for the SSH toolkit and the network speed and timing tools: their definitions and help
 * text in the catalogue (about 30 KB for SSH), with every view, parser and runner lazy. Next step to win room back: load
 * help text on demand instead of in the catalogue.
 * App raised from 3.50 MB to 3.55 MB, and the total from 4.60 MB to 4.65 MB, for Availability (six modes), Mail Catcher,
 * Coding practice and 17 more cheatsheets: about 27 KB of definitions, help text and the cheatsheet index in the catalogue.
 * Everything else is lazy: the 100 practice problems are one chunk (about 340 KB) loaded when that screen opens, and the
 * views, the calculators and each cheatsheet load on use.
 */
export const BUDGET = { entry: 320_000, app: 3_550_000, startupTotal: 4_650_000 };

/** Bytes an icon set other than lucide adds to the app chunk (Tabler 3.56: about 260 KB measured). */
export const ICON_SET_BYTES = { lucide: 0, tabler: 300_000 };

/** The extra bytes a company edition's build may use: its payload as built in, plus its icon set. 0 for the public app. */
export async function editionAllowance(env = process.env) {
  if (!(env.VITE_EDITION ?? '').trim()) return 0;
  const { selectedEdition } = await import('../edition.mjs');
  const payload = selectedEdition(env);
  return Buffer.byteLength(JSON.stringify(payload)) + (ICON_SET_BYTES[payload.config.icons ?? 'lucide'] ?? 0);
}

export function checkBudget(dist, extra = 0) {
  const budget = { entry: BUDGET.entry, app: BUDGET.app + extra, startupTotal: BUDGET.startupTotal + extra };
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const file = (href) => path.join(dist, href.replace(/^\.?\//, ''));
  const size = (href) => fs.statSync(file(href)).size;
  const entry = html.match(/<script type="module"[^>]*src="([^"]+)"/)?.[1];
  const preloads = [...html.matchAll(/<link rel="modulepreload"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  const app = preloads.find((h) => /\/app-main-[^/]+\.js$/.test(h));
  const problems = [];
  if (!entry) problems.push('index.html has no module entry script.');
  if (!app) problems.push('index.html does not preload app-main (the devvy-preload-app plugin in vite.config.ts).');
  const report = {};
  if (entry) { report.entry = size(entry); if (report.entry > budget.entry) problems.push(`Entry chunk ${entry} is ${report.entry} bytes; budget ${budget.entry}.`); }
  if (app) { report.app = size(app); if (report.app > budget.app) problems.push(`App chunk ${app} is ${report.app} bytes; budget ${budget.app}.`); }
  report.startupTotal = [entry, ...preloads].filter(Boolean).reduce((n, h) => n + size(h), 0);
  if (report.startupTotal > budget.startupTotal) problems.push(`Code loaded before any tool is ${report.startupTotal} bytes; budget ${budget.startupTotal}.`);
  return { report, problems };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dist = path.resolve(process.argv[2] ?? 'dist');
  const extra = await editionAllowance();
  const { report, problems } = checkBudget(dist, extra);
  const kb = (n) => `${Math.round(n / 1024)} KB`;
  console.log(`load budget: entry ${kb(report.entry ?? 0)}, app ${kb(report.app ?? 0)}, before any tool ${kb(report.startupTotal)}${extra ? ` (edition ${process.env.VITE_EDITION}: ${kb(extra)} more allowed for its own files and icons)` : ''}`);
  if (problems.length) {
    for (const p of problems) console.error(`load budget: ${p}`);
    console.error('Move the new code behind a lazy import (a tool view or a run function), or raise the budget in scripts/perf/budget.mjs with a reason.');
    process.exit(1);
  }
}
