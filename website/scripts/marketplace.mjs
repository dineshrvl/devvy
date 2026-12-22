#!/usr/bin/env node
/**
 * Writes website/src/data/marketplace.json: what the /marketplace/ pages list, read from the
 * registry and the committed packages in ../marketplace (checked first; a problem stops the build),
 * and the sector packs in ../private when that folder is there.
 * No network and no key: the signed index the apps read is made at deploy (marketplace/build-index.mjs).
 * The file is not committed: dev, typecheck and build all write it first, so it can never be stale.
 */
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkRegistry } from '../../marketplace/lib/registry.mjs';
import { permissionLines } from '../../marketplace/lib/plugin.mjs';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/data/marketplace.json');
const checked = await checkRegistry();
if (checked.issues.length) {
  console.error(`marketplace: the registry has ${checked.issues.length} problem(s):\n  ${checked.issues.join('\n  ')}`);
  process.exit(1);
}
const plugins = checked.plugins.map(({ repo, ...p }) => ({ ...p, sectors: p.sectors ?? [], firstParty: p.id.startsWith('devvy/'), can: permissionLines(p.permissions, p.tools.map((t) => t.kind)).map(({ level, text, detail }) => ({ level, text, detail })) }));
// Sector packs (commercial line: ../private, absent from the open-source repository). Listed on the
// sector pages; like plugins, they are installed in the app and never from the site.
const packsBuild = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../private/build-packs.mjs');
let packs = [];
if (existsSync(packsBuild)) {
  const { checkPacks } = await import(pathToFileURL(packsBuild).href);
  const built = checkPacks();
  if (built.issues.length) {
    console.error(`marketplace: the sector packs have ${built.issues.length} problem(s):\n  ${built.issues.join('\n  ')}`);
    process.exit(1);
  }
  packs = built.packs.map(({ packed, pin }) => ({ ...packed.listing, released: pin.released, package: { sha256: packed.sha256, size: packed.size }, versions: [packed.pkg.manifest.version], firstParty: true, can: permissionLines(packed.listing.permissions, packed.listing.tools.map((t) => t.kind)).map(({ level, text, detail }) => ({ level, text, detail })) }));
}
const text = JSON.stringify({ plugins, packs }, null, 2) + '\n';
writeFileSync(out, text);
console.log(`marketplace: ${plugins.length} plugin(s), ${packs.length} sector pack(s) -> src/data/marketplace.json`);
