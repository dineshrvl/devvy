#!/usr/bin/env node
/**
 * Check the marketplace registry and build the signed index the apps read. Node 18+, no dependencies.
 *
 *   node marketplace/build-index.mjs --check              check every entry and package (CI; no key, no network)
 *   node marketplace/build-index.mjs --check --online     also download each GitHub release asset and compare it
 *                                                         with the committed package (CI on pull requests)
 *   node marketplace/build-index.mjs --out <dir> [--stats]  sign and write <dir>/index.json and <dir>/packages/
 *                                                         (the deploy; <dir> is served as <site>/marketplace/)
 *   node marketplace/build-index.mjs --keygen <key id>    make a signing key pair
 *
 * Signing reads DEVVY_MARKETPLACE_PRIVATE_KEY and DEVVY_MARKETPLACE_KEY_ID (or, like tool packs,
 * DEVVY_LICENSE_PRIVATE_KEY and DEVVY_LICENSE_KEY_ID). The matching public key must be one the app
 * trusts: studio/src/marketplace/keys.json, or Devvy's tool pack keys. A company signs its own
 * registry (--root <its folder>) with its company key (DEVVY_ORG_PACK_PRIVATE_KEY, DEVVY_ORG_PACK_KEY_ID).
 * --stats asks GitHub for stars and release downloads (GITHUB_TOKEN raises the rate limit).
 */
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { MARKET_ROOT, buildIndexBody, checkRegistry, generateKeypair, signIndex, verifyIndex, writeSite } from './lib/registry.mjs';

export async function main(argv, { out = console.log, env = process.env, fetchImpl } = {}) {
  const args = [...argv];
  const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
  const value = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const keygen = value('--keygen');
  if (keygen) {
    const k = generateKeypair();
    out(`Public key (add to studio/src/marketplace/keys.json as "${keygen}"):\n\n  ${k.publicKey}\n`);
    out(`Keep this secret, for signing only:\n\n  DEVVY_MARKETPLACE_KEY_ID=${keygen}\n  DEVVY_MARKETPLACE_PRIVATE_KEY=${k.privateKey}`);
    return 0;
  }
  const check = flag('--check'), online = flag('--online'), stats = flag('--stats');
  const outDir = value('--out'), root = path.resolve(value('--root') ?? MARKET_ROOT), name = value('--name');
  if (args.length || (!check && !outDir)) { out('Usage: node marketplace/build-index.mjs --check [--online] | --out <dir> [--stats] | --keygen <key id>   (optional: --root <marketplace folder>)'); return 2; }

  const checked = await checkRegistry({ root, online, ...(fetchImpl ? { fetchImpl } : {}) });
  if (checked.issues.length) {
    out(`✗ The registry has ${checked.issues.length} problem${checked.issues.length === 1 ? '' : 's'}:`);
    for (const i of checked.issues) out(`  • ${i}`);
    return 1;
  }
  out(`✓ ${checked.plugins.length} plugin${checked.plugins.length === 1 ? '' : 's'}, ${checked.revoked.plugins.length} removed, ${checked.revoked.versions.length} version${checked.revoked.versions.length === 1 ? '' : 's'} withdrawn${online ? ' (release assets compared)' : ''}`);
  for (const p of checked.plugins) out(`  ${p.id} ${p.version}: ${p.tools.length} tool${p.tools.length === 1 ? '' : 's'}${p.permissions.network.length ? `, network: ${p.permissions.network.join(' ')}` : ''}${p.permissions.device ? ', this computer' : ''}${p.permissions.secrets ? ', secret variables' : ''}${p.permissions.webApp ? ', web app' : ''}`);
  if (!outDir) return 0;

  const priv = env.DEVVY_MARKETPLACE_PRIVATE_KEY || env.DEVVY_ORG_PACK_PRIVATE_KEY || env.DEVVY_LICENSE_PRIVATE_KEY;
  const kid = env.DEVVY_MARKETPLACE_PRIVATE_KEY ? env.DEVVY_MARKETPLACE_KEY_ID : env.DEVVY_ORG_PACK_PRIVATE_KEY ? env.DEVVY_ORG_PACK_KEY_ID : env.DEVVY_LICENSE_KEY_ID;
  if (!priv || !kid) { out('✗ No signing key: set DEVVY_MARKETPLACE_PRIVATE_KEY and DEVVY_MARKETPLACE_KEY_ID. Nothing was written; the apps accept only a signed index.'); return 1; }
  const body = await buildIndexBody(checked, { stats, ...(fetchImpl ? { fetchImpl } : {}), ...(name ? { name } : {}) });
  const signed = signIndex(body, priv, kid);
  writeSite(path.resolve(outDir), signed, body, root);
  out(`✓ Signed with "${kid}" and wrote ${path.join(outDir, 'index.json')} and ${body.plugins.length} package${body.plugins.length === 1 ? '' : 's'}`);
  return 0;
}

export { verifyIndex };
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exit(await main(process.argv.slice(2)));
