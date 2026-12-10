#!/usr/bin/env node
/**
 * `node scripts/export-catalog.mjs <devvy-core.cjs> <catalog.json>`: the tool catalogue the plugin's
 * native views use (the tool tree, Search Everywhere, "Run Tool on Selection…", "Open With Tool…"),
 * read from the studio's headless registry (studio/src/headless) the way the VS Code extension reads
 * it (extension/src/core.ts). Run by build.gradle.kts (exportCatalog); an edition build exports the
 * edition's catalogue (VITE_EDITION was set when the registry was built).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const [corePath, outPath] = process.argv.slice(2);
if (!corePath || !outPath) { console.error('Usage: export-catalog.mjs <devvy-core.cjs> <catalog.json>'); process.exit(2); }
const require = createRequire(import.meta.url);
const core = require(path.resolve(corePath));

/** Pages that live in Settings, not in the tool list (extension/src/browse.ts IN_SETTINGS). */
const entries = core.entries().map((e) => ({
  slug: e.slug, name: e.name, tool: e.tool, toolName: e.toolName, category: e.category,
  description: (e.description ?? '').slice(0, 400), icon: e.icon, hue: e.hue, bulk: !!e.bulk,
  // Kept out of the tree and search (a Settings page kept for old links, a mobile-only screen); its slug still opens it.
  ...(e.listed === false ? { unlisted: true } : {}),
  // Where the app opens it (core/nav.ts placeOf): the IDE opens it there and says so in its breadcrumb.
  ...(e.studio ? { studio: e.studio, section: e.section } : {}),
}));
const catalog = {
  format: 'devvy-jetbrains-catalog',
  version: 1,
  categories: core.categories(),
  functions: core.functions?.() ?? [],
  // The edition's functions as configured, to place the tools installed at run time (ToolTreeBuilder.kt).
  functionConfig: core.functionConfig?.() ?? { functions: [], ownCategories: [] },
  nav: core.nav?.() ?? [],
  entries,
  textModes: core.textModes().map((m) => ({ id: m.id, tool: m.tool, name: m.name, language: m.inputs[0]?.language ?? null, needsBackend: !!m.needsBackend })),
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(catalog));
console.log(`catalog: ${catalog.entries.length} entries, ${catalog.nav.length} studios, ${catalog.categories.length} categories, ${catalog.textModes.length} text modes -> ${outPath}`);
// The headless registry keeps timers (DOM shims); the catalogue is written.
process.exit(0);
