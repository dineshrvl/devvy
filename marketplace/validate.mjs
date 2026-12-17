#!/usr/bin/env node
/**
 * Check a Devvy plugin folder before you publish it. No install, no dependencies (Node 18+).
 *
 *   node marketplace/validate.mjs <folder>                 check it and print what the marketplace would show
 *   node marketplace/validate.mjs <folder> --pack [--out file]   also write the package to attach to your GitHub release
 *   node marketplace/validate.mjs <folder> --register --repo owner/name --tag v1.0.0
 *                                                          in a checkout of the Devvy repository: add the version
 *                                                          to marketplace/registry/ and marketplace/packages/
 *   node marketplace/validate.mjs <folder> --json          the result as JSON (for other programs)
 *
 * Exit code 0 when the plugin is valid, 1 when it is not, 2 for a wrong command line.
 * Guide: docs/guide/publish-a-plugin.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PACKAGE_EXT, parseId, permissionLines } from './lib/plugin.mjs';
import { packFolder, registerFolder } from './lib/registry.mjs';

export function main(argv, out = console.log) {
  const args = [...argv];
  const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
  const value = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const json = flag('--json'), register = flag('--register');
  const repo = value('--repo'), tag = value('--tag'), released = value('--released');
  const pack = flag('--pack');
  let packTo = value('--out');
  if (pack && packTo === undefined) packTo = '';
  if (args.length !== 1 || args[0].startsWith('--')) { out('Usage: node marketplace/validate.mjs <plugin folder> [--pack [--out file]] [--register --repo owner/name --tag <tag>] [--json]'); return 2; }
  const folder = path.resolve(args[0]);

  const r = register ? registerFolder(folder, { repo, tag, ...(released ? { released } : {}) }) : packFolder(folder);
  const packed = register ? r.packed : r;
  if (r.issues.length) {
    if (json) out(JSON.stringify({ ok: false, issues: r.issues }, null, 2));
    else { out(`✗ ${path.relative(process.cwd(), folder) || '.'} is not a valid plugin:`); for (const i of r.issues) out(`  • ${i}`); }
    return 1;
  }
  const l = packed.listing;
  if (packTo !== undefined) {
    const file = path.resolve(packTo || `${parseId(l.id).name}-${l.version}${PACKAGE_EXT}`);
    fs.writeFileSync(file, packed.text);
    packTo = file;
  }
  if (json) { out(JSON.stringify({ ok: true, listing: l, sha256: packed.sha256, size: packed.size, ...(packTo ? { package: packTo } : {}), ...(register ? { entry: r.entryFile } : {}) }, null, 2)); return 0; }
  out(`✓ ${l.id} ${l.version}: ${l.name}`);
  out(`  ${l.summary}`);
  out(`  by ${l.publisher.name} (github.com/${l.publisher.github}) · ${l.license} · ${l.categories.join(', ')}`);
  out(`  tools: ${l.tools.map((t) => `${t.name} (${t.kind})`).join(', ')}`);
  if (l.skills.length) out(`  skills (listed; the app does not install skills yet): ${l.skills.map((s) => s.name).join(', ')}`);
  out('  what people are told it can do:');
  for (const line of permissionLines(l.permissions, l.tools.map((t) => t.kind))) out(`    ${line.level === 'warn' ? '!' : '-'} ${line.text}`);
  out(`  package: ${packed.size} bytes, sha256 ${packed.sha256}`);
  if (packTo) out(`  wrote ${path.relative(process.cwd(), packTo)}: attach this file to your GitHub release`);
  if (register) out(`  wrote ${path.relative(process.cwd(), r.entryFile)} and ${path.relative(process.cwd(), r.pkgFile)}: commit both and open the pull request`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exit(main(process.argv.slice(2)));
