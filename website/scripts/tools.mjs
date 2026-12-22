#!/usr/bin/env node
/**
 * Writes website/src/data/tools.json from the real Devvy Studio tool registry.
 *
 * Builds registry-entry.ts with studio's headless Vite config (no React screens, Node target)
 * into a temporary folder, loads it, and writes name, category, description and whether each
 * tool runs in the browser or needs the backend.
 *
 *   node scripts/tools.mjs        (needs `npm install` done in ../studio)
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const studio = path.resolve(here, '../../studio');
const out = path.resolve(here, '../src/data/tools.json');
const pagesOut = path.resolve(here, '../src/data/tool-pages.json');
const audiencesOut = path.resolve(here, '../src/data/audiences.json');
const redirectsOut = path.resolve(here, '../src/data/tool-redirects.json');
const sectorsOut = path.resolve(here, '../src/data/sectors.json');

const requireFromStudio = createRequire(path.join(studio, 'package.json'));
const { build } = await import(pathToFileURL(requireFromStudio.resolve('vite')).href);

const tmp = mkdtempSync(path.join(tmpdir(), 'devvy-site-'));
try {
  await build({
    root: studio,
    configFile: path.join(studio, 'vite.headless.config.ts'),
    logLevel: 'error',
    build: {
      ssr: path.join(here, 'registry-entry.ts'),
      outDir: tmp,
      emptyOutDir: true,
      minify: false,
      rollupOptions: { output: { format: 'cjs', entryFileNames: 'registry.cjs', chunkFileNames: 'chunks/[name]-[hash].cjs' } },
    },
  });
  const req = createRequire(import.meta.url);
  const mod = req(path.join(tmp, 'registry.cjs'));
  // An alternative name spelled like a real mode adds nothing: the mode's own page wins (one page per slug).
  const all = mod.websiteTools();
  const real = new Set(all.filter((t) => t.kind !== 'alias').map((t) => t.slug));
  const tools = all.filter((t) => t.kind !== 'alias' || !real.has(t.slug)).sort((a, b) => a.name.localeCompare(b.name));
  const used = new Set(tools.map((t) => t.category));
  const categories = mod.categories().filter((c) => used.has(c.id)).map((c) => ({ ...c, count: tools.filter((t) => t.category === c.id).length }));
  const data = {
    generated: new Date().toISOString().slice(0, 10),
    // Headline count: screens and their modes only. Alternative names (aliases) are search terms, not tools.
    total: tools.filter((t) => t.kind !== 'alias').length,
    entries: tools.length,
    screens: new Set(tools.map((t) => t.tool)).size,
    browser: tools.filter((t) => t.kind !== 'alias' && !t.needsBackend).length,
    backend: tools.filter((t) => t.needsBackend && !t.desktopOnly).length,
    desktop: tools.filter((t) => t.needsBackend && t.desktopOnly).length,
    bulk: tools.filter((t) => t.bulk).length,
    categories,
    functions: mod.functions(),
    audiences: mod.audienceList(),
    studios: mod.studios(),
    tools,
  };
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(data, null, 0) + '\n');
  console.log(`tools.json: ${data.total} tools in ${data.screens} screens (${data.browser} in the browser, ${data.backend} heavy tools on the user's machine, ${data.desktop} desktop only)`);
  // Help text for the static pages under /tools/ (scripts/prerender.mjs). Not bundled into the home page.
  const pages = mod.toolPages();
  writeFileSync(pagesOut, JSON.stringify(pages, null, 0) + '\n');
  const indexable = tools.filter((t) => t.kind !== 'alias');
  const noHelp = indexable.filter((t) => !pages[t.slug]?.help).length;
  console.log(`tool-pages.json: ${indexable.length} indexable tool pages (+${tools.length - indexable.length} alias pages), ${noHelp} without help text`);
  // Pages of merged, moved and removed tools: a redirect each (scripts/prerender.mjs writes them to _redirects).
  const redirects = mod.toolRedirects();
  writeFileSync(redirectsOut, JSON.stringify(redirects, null, 0) + '\n');
  console.log(`tool-redirects.json: ${redirects.length} old tool pages redirected`);
  // Teams and industries with their jobs (studio/src/core/audiences.ts) for /teams/ and /industries/. Server-only.
  const aud = mod.audiencePages();
  writeFileSync(audiencesOut, JSON.stringify(aud, null, 0) + '\n');
  const jobs = aud.audiences.flatMap((a) => a.jobs);
  console.log(`audiences.json: ${aud.audiences.length} teams and industries, ${jobs.length} jobs (${jobs.filter((j) => j.planned).length} planned)`);
  // The Marketplace's sectors (studio/src/core/sectors.ts) for /sectors/<id>/ and the /marketplace/ filter.
  const sectors = mod.sectorList();
  writeFileSync(sectorsOut, JSON.stringify({ sectors }, null, 0) + '\n');
  console.log(`sectors.json: ${sectors.length} sectors`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
