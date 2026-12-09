#!/usr/bin/env node
/**
 * `npm run edition:check [-- <id> ...]`: check editions/<id>/edition.json and every tool in
 * editions/<id>/tools/ against their schemas (devvy-edition-v1 v1.1, devvy-tool-v1), and the
 * business functions' mapping (functions: ids, categories, tools the edition hides). With no id, every
 * edition. Exits 1 on any problem. The app-side checks (tool ids against the built-in catalogue,
 * hidden and pinned ids that exist) run next, in src/platform/editions.test.ts.
 */
import { listEditions, loadEdition } from './edition.mjs';

const ids = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const list = ids.length ? ids : listEditions();
if (!list.length) { console.log('No editions found in editions/.'); process.exit(0); }
let bad = 0;
for (const id of list) {
  const { payload, errors, warnings = [] } = loadEdition(id);
  if (errors.length) {
    bad++;
    console.error(`✗ ${id}`);
    for (const e of errors) console.error(`    ${e}`);
  } else {
    console.log(`✓ ${id}: "${payload.config.name}", ${payload.config.groups?.length ?? 0} groups, ${payload.config.functions ? `${payload.config.functions.length} functions, ` : ''}${payload.tools.length} tool${payload.tools.length === 1 ? '' : 's'}${payload.tools.length ? ` (${payload.tools.map((t) => t.id).join(', ')})` : ''}, ${payload.config.hiddenTools?.length ?? 0} hidden`);
  }
  // Not errors: placeholders the edition's owner still has to fill in.
  for (const w of warnings) console.warn(`  ! to fill in: ${w}`);
}
process.exit(bad ? 1 : 0);
