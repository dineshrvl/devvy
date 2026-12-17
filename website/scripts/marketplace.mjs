#!/usr/bin/env node
/**
 * Writes website/src/data/marketplace.json: what the /marketplace/ pages list, read from the
 * registry and the committed packages in ../marketplace (checked first; a problem stops the build).
 * No network and no key: the signed index the apps read is made at deploy (marketplace/build-index.mjs).
 * The file is not committed: dev, typecheck and build all write it first, so it can never be stale.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRegistry } from '../../marketplace/lib/registry.mjs';
import { permissionLines } from '../../marketplace/lib/plugin.mjs';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/data/marketplace.json');
const checked = await checkRegistry();
if (checked.issues.length) {
  console.error(`marketplace: the registry has ${checked.issues.length} problem(s):\n  ${checked.issues.join('\n  ')}`);
  process.exit(1);
}
const plugins = checked.plugins.map(({ repo, ...p }) => ({ ...p, firstParty: p.id.startsWith('devvy/'), can: permissionLines(p.permissions, p.tools.map((t) => t.kind)).map(({ level, text, detail }) => ({ level, text, detail })) }));
const text = JSON.stringify({ plugins }, null, 2) + '\n';
writeFileSync(out, text);
console.log(`marketplace: ${plugins.length} plugin(s) -> src/data/marketplace.json`);
