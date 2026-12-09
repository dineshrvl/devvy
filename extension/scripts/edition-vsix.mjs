#!/usr/bin/env node
/**
 * `npm run package:edition -- <id> [--skip-build]`: the VS Code extension as a company edition,
 * devvy-<id>.vsix, from editions/<id>/ (docs/guide/company-edition.md).
 *
 * Builds the extension with VITE_EDITION=<id> (the app inside it is the edition's), then packages
 * a staged copy whose package.json carries the edition's name, display name, publisher, icon and
 * wording. The package.json in the repository is never changed.
 */
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEdition } from '../../studio/scripts/edition.mjs';
import { editionManifest } from './edition-manifest.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, '..');
const id = process.argv.slice(2).find((a) => !a.startsWith('-'));
if (!id) { console.error('Usage: npm run package:edition -- <edition-id> [--skip-build]'); process.exit(2); }
const { payload, errors } = loadEdition(id);
if (errors.length) { console.error(`Edition "${id}" is not valid:\n  ${errors.join('\n  ')}`); process.exit(1); }
const { config } = payload;

if (!process.argv.includes('--skip-build')) {
  console.log(`> VITE_EDITION=${id} node scripts/build.mjs`);
  execSync('node scripts/build.mjs', { cwd: ext, stdio: 'inherit', env: { ...process.env, VITE_EDITION: id, NODE_ENV: 'production' } });
}
for (const need of ['dist/extension.js', 'media/app/index.html']) {
  if (!fs.existsSync(path.join(ext, need))) { console.error(`${need} is missing: build first (drop --skip-build).`); process.exit(1); }
}

const stage = fs.mkdtempSync(path.join(os.tmpdir(), `edition-vsix-${id}-`));
try {
  for (const f of ['dist', 'media', 'LICENSE', 'THIRD_PARTY_NOTICES.md', '.vscodeignore']) {
    const from = path.join(ext, f);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(stage, f), { recursive: true });
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(ext, 'package.json'), 'utf8'));
  const manifest = editionManifest(pkg, config);
  if (config.extension?.icon) {
    fs.copyFileSync(path.join(ext, '..', 'editions', id, config.extension.icon), path.join(stage, 'media', 'edition-icon.png'));
    manifest.icon = 'media/edition-icon.png';
  }
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(stage, 'README.md'), `# ${manifest.displayName}\n\n${manifest.description}\n`);
  fs.writeFileSync(path.join(stage, 'CHANGELOG.md'), `# ${manifest.displayName}\n\nSee your team's release notes.\n`);
  const out = path.join(ext, `devvy-${id}.vsix`);
  const vsce = path.join(ext, 'node_modules', '.bin', process.platform === 'win32' ? 'vsce.cmd' : 'vsce');
  execFileSync(vsce, ['package', '--no-dependencies', '--allow-missing-repository', '--skip-license', '--out', out], { cwd: stage, stdio: 'inherit' });
  console.log(`\n${out}`);
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
