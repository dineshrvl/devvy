// Load-time budget for a built app (docs/perf/tool-load.md): fails when the code every tool waits
// for grows past its budget, or when index.html stops preloading the app.
//
//   node scripts/perf/budget.mjs [dist]        (default: dist)
//
// Run by the extension build (extension/scripts/build.mjs) and by `npm run perf:budget`.
import fs from 'node:fs';
import path from 'node:path';

/** Bytes, uncompressed. Measured at about 240 KB, 2.9 MB and 0.83 MB when set; the head room is for growth, not for new eager libraries. */
export const BUDGET = { entry: 320_000, app: 3_400_000, startupTotal: 4_600_000 };

export function checkBudget(dist) {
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
  if (entry) { report.entry = size(entry); if (report.entry > BUDGET.entry) problems.push(`Entry chunk ${entry} is ${report.entry} bytes; budget ${BUDGET.entry}.`); }
  if (app) { report.app = size(app); if (report.app > BUDGET.app) problems.push(`App chunk ${app} is ${report.app} bytes; budget ${BUDGET.app}.`); }
  report.startupTotal = [entry, ...preloads].filter(Boolean).reduce((n, h) => n + size(h), 0);
  if (report.startupTotal > BUDGET.startupTotal) problems.push(`Code loaded before any tool is ${report.startupTotal} bytes; budget ${BUDGET.startupTotal}.`);
  return { report, problems };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dist = path.resolve(process.argv[2] ?? 'dist');
  const { report, problems } = checkBudget(dist);
  const kb = (n) => `${Math.round(n / 1024)} KB`;
  console.log(`load budget: entry ${kb(report.entry ?? 0)}, app ${kb(report.app ?? 0)}, before any tool ${kb(report.startupTotal)}`);
  if (problems.length) {
    for (const p of problems) console.error(`load budget: ${p}`);
    console.error('Move the new code behind a lazy import (a tool view or a run function), or raise the budget in scripts/perf/budget.mjs with a reason.');
    process.exit(1);
  }
}
