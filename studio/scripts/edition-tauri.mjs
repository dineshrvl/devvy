#!/usr/bin/env node
/**
 * `npm run edition:tauri -- <id>`: the desktop app as a company edition (docs/guide/company-edition.md).
 *
 * Writes src-tauri/tauri.edition.conf.json (git-ignored) with the edition's product name, bundle
 * identifier, publisher and icons, which `tauri build --config` merges over tauri.conf.json, so the
 * public config is never changed. Icons: the files in edition.json's desktop.icons, or else a full
 * set made from the edition's logo with `tauri icon` into src-tauri/icons-edition/.
 *
 * Then build with the edition selected, so the app inside is the edition's too:
 *   VITE_EDITION=<id> npx tauri build --config src-tauri/tauri.edition.conf.json
 * and, for an edition with "licensing": false, DEVVY_EDITION_UNLOCKED=1 in front (the engine starts unlocked).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { editionsDir, loadEdition } from './edition.mjs';

const studio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tauriDir = path.join(studio, 'src-tauri');
const iconsDir = path.join(tauriDir, 'icons-edition');

/** Whether the edition sets up in-app updates: an updateUrl and a real (not TODO) updater public key. */
export const hasUpdater = (config) => !!config.updateUrl && !!config.updatePubkey && !/^TODO/.test(config.updatePubkey);

/** The config override for an edition: only what differs from tauri.conf.json. */
export function tauriOverride(config, icons) {
  const productName = config.desktop?.productName ?? config.name;
  const updater = hasUpdater(config);
  return {
    productName,
    mainBinaryName: productName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || config.id,
    identifier: config.desktop?.identifier ?? `com.${config.id}.app`,
    bundle: {
      publisher: config.desktop?.publisher ?? config.org ?? productName,
      shortDescription: config.tagline ? `${productName}: ${config.tagline}` : productName,
      // The public app's long description describes Devvy Studio, not the edition.
      longDescription: config.tagline ? `${productName}: ${config.tagline}` : productName,
      ...(icons.length ? { icon: icons } : {}),
      // Signed update bundles (.tar.gz/.zip + .sig) for the company's update server, with TAURI_SIGNING_PRIVATE_KEY.
      ...(updater ? { createUpdaterArtifacts: true } : {}),
    },
    // The in-app updater (src-tauri/src/updater.rs, built with --features updater) checks the company's server.
    ...(updater ? { plugins: { updater: { pubkey: config.updatePubkey, endpoints: [config.updateUrl], windows: { installMode: 'passive' } } } } : {}),
  };
}

const id = process.argv.slice(2).find((a) => !a.startsWith('-'));
if (id) {
  const { payload, errors } = loadEdition(id);
  if (errors.length) { console.error(`Edition "${id}" is not valid:\n  ${errors.join('\n  ')}`); process.exit(1); }
  const { config } = payload;
  fs.rmSync(iconsDir, { recursive: true, force: true });
  fs.mkdirSync(iconsDir, { recursive: true });
  let icons = [];
  if (config.desktop?.icons?.length) {
    for (const f of config.desktop.icons) fs.copyFileSync(path.join(editionsDir, id, f), path.join(iconsDir, path.basename(f)));
    icons = config.desktop.icons.map((f) => `icons-edition/${path.basename(f)}`);
  } else {
    const tauri = path.join(studio, 'node_modules', '.bin', process.platform === 'win32' ? 'tauri.cmd' : 'tauri');
    execFileSync(tauri, ['icon', path.join(editionsDir, id, config.logo), '-o', iconsDir], { cwd: studio, stdio: 'inherit' });
    icons = ['32x32.png', '128x128.png', '128x128@2x.png', 'icon.icns', 'icon.ico'].filter((f) => fs.existsSync(path.join(iconsDir, f))).map((f) => `icons-edition/${f}`);
  }
  const out = path.join(tauriDir, 'tauri.edition.conf.json');
  fs.writeFileSync(out, JSON.stringify(tauriOverride(config, icons), null, 2) + '\n');
  // An edition without licensing compiles the engine's unlock switch into the app (src-tauri/src/engine.rs).
  const unlock = config.licensing === false ? 'DEVVY_EDITION_UNLOCKED=1 ' : '';
  const updater = hasUpdater(config);
  if (config.updateUrl && !updater) console.warn(`\nNo in-app updater: set updatePubkey in editions/${id}/edition.json (npx tauri signer generate) to build it in.`);
  console.log(`\nWrote ${path.relative(studio, out)}. Build the desktop app with:\n  ${updater ? 'TAURI_SIGNING_PRIVATE_KEY=… TAURI_SIGNING_PRIVATE_KEY_PASSWORD=… ' : ''}${unlock}VITE_EDITION=${id} npx tauri build --config src-tauri/tauri.edition.conf.json${updater ? ' --features updater' : ''}`);
} else if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  console.error('Usage: npm run edition:tauri -- <edition-id>');
  process.exit(2);
}
