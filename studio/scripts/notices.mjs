// Builds the third-party attribution for the whole product:
//   - ../THIRD_PARTY_NOTICES.md      full list with licence texts (app + backend + bundled assets)
//   - public/licenses.json           the same data for Settings > Open-source licences
// and fails if a bundled dependency has a licence that would stop the Commercial Edition
// from being licensed on its own terms (GPL, LGPL, AGPL, SSPL and similar).
//
// It also reads the desktop app's Rust crates (src-tauri/Cargo.lock). Cargo.lock carries no licences,
// so each crate's licence is read from Cargo's download cache ($CARGO_HOME/registry/src) when the
// crate is there; crates not in the cache are reported as not checked (a warning, not a failure, so
// the check also runs where Rust is not installed, such as the deploy's Node container).
//
// Run:  node scripts/notices.mjs           (run ../backend/scripts/notices.py first for the backend list)
//       node scripts/notices.mjs --check   only check the licences: write nothing (the deploy gate)
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const CHECK_ONLY = process.argv.includes('--check');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(root, '..');
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
const BLOCK = /\b(A?GPL|LGPL|SSPL|CC-BY-NC|BUSL)\b/i;
const blocked = [];

const licenceOf = (pkg) => {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license?.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type).join(' OR ');
  return '';
};

const app = [];
for (const [path, meta] of Object.entries(lock.packages)) {
  if (!path || meta.dev || meta.devOptional) continue;
  const dir = join(root, path);
  if (!existsSync(join(dir, 'package.json'))) continue;
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const name = path.replace(/^.*node_modules\//, '');
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  const text = file ? readFileSync(join(dir, file), 'utf8').trim() : '';
  let licence = licenceOf(pkg);
  if (!licence && /\bMIT License\b|Permission is hereby granted, free of charge/i.test(text)) licence = 'MIT';
  if (!licence) licence = 'UNKNOWN';
  // "A OR B" lets us choose the permissive option.
  if ((BLOCK.test(licence) && !/\bOR\b/.test(licence)) || licence === 'UNKNOWN') blocked.push(`${name}@${pkg.version}: ${licence}`);
  const url = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? pkg.homepage ?? '';
  app.push({ name, version: pkg.version, licence, url: url.replace(/^git\+/, '').replace(/\.git$/, ''), text });
}
app.sort((a, b) => a.name.localeCompare(b.name));

/** The registry crates in a Cargo.lock: name and version. */
function cargoCrates(lockText) {
  const out = [];
  for (const block of lockText.split(/\n\[\[package\]\]\n/).slice(1)) {
    const get = (k) => new RegExp(`^${k} = "([^"]*)"`, 'm').exec(block)?.[1];
    const source = get('source') ?? '';
    if (!source.startsWith('registry+')) continue;
    out.push({ name: get('name'), version: get('version') });
  }
  return out;
}

/** A crate's licence from its Cargo.toml in Cargo's cache, or '' when the crate is not there. */
function crateLicence(name, version, dirs) {
  for (const d of dirs) {
    const toml = join(d, `${name}-${version}`, 'Cargo.toml');
    if (!existsSync(toml)) continue;
    const t = readFileSync(toml, 'utf8');
    const m = /^license\s*=\s*"([^"]*)"/m.exec(t);
    if (m) return m[1];
    if (/^license-file\s*=/m.test(t)) return 'SEE LICENSE FILE';
    return 'UNKNOWN';
  }
  return '';
}

const crates = [];
const unchecked = [];
const cargoLock = join(root, 'src-tauri', 'Cargo.lock');
if (existsSync(cargoLock)) {
  const regSrc = join(process.env.CARGO_HOME || join(homedir(), '.cargo'), 'registry', 'src');
  const dirs = existsSync(regSrc) ? readdirSync(regSrc).map((d) => join(regSrc, d)) : [];
  for (const c of cargoCrates(readFileSync(cargoLock, 'utf8'))) {
    const licence = crateLicence(c.name, c.version, dirs);
    if (!licence) { unchecked.push(`${c.name}@${c.version}`); continue; }
    // Crates use SPDX expressions: "MIT OR Apache-2.0" lets us choose; "MIT/Apache-2.0" is the old spelling.
    const choice = /\bOR\b|\//.test(licence);
    if ((BLOCK.test(licence) && !choice) || licence === 'UNKNOWN') blocked.push(`crate ${c.name}@${c.version}: ${licence}`);
    crates.push({ name: c.name, version: c.version, licence, url: `https://crates.io/crates/${c.name}`, text: '' });
  }
}

const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : []);
const backend = readJson(join(repo, 'backend', 'THIRD_PARTY_PYTHON.json'));
const bundled = readJson(join(repo, 'licenses', 'bundled.json'));

// In-app data: licence texts are shared between packages, so store each text once.
const texts = [];
const textIndex = new Map();
const ref = (t) => { if (!t) return -1; if (!textIndex.has(t)) { textIndex.set(t, texts.length); texts.push(t); } return textIndex.get(t); };
const slim = (rows) => rows.map((r) => ({ name: r.name, version: r.version, licence: r.licence, url: r.url || undefined, note: r.note || undefined, where: r.where, text: ref(r.text) }));
if (!CHECK_ONLY) {
  mkdirSync(join(root, 'public'), { recursive: true });
  writeFileSync(join(root, 'public', 'licenses.json'), JSON.stringify({
    generated: new Date().toISOString().slice(0, 10),
    groups: [
      { title: 'Application libraries', items: slim(app) },
      { title: 'Backend libraries', items: slim(backend) },
      { title: 'Fonts, data and separate programs', items: slim(bundled) },
      ...(crates.length ? [{ title: 'Desktop app crates', items: slim(crates) }] : []),
    ],
    texts,
  }));

  const table = (rows) => ['| Component | Version | Licence |', '|---|---|---|', ...rows.map((r) => `| ${r.name} | ${r.version} | ${r.licence} |`)].join('\n');
  const md = [
    '# Third-party notices', '',
    'Devvy Studio includes or uses the open-source software listed here. Each component remains under its own licence.',
    'This file is generated by `studio/scripts/notices.mjs`; do not edit it by hand.', '',
    `## Application libraries (${app.length})`, '', table(app), '',
    `## Backend libraries (${backend.length})`, '', table(backend), '',
    ...backend.filter((r) => r.note).map((r) => `- **${r.name}**: ${r.note}`), '',
    `## Fonts, data and separate programs (${bundled.length})`, '',
    ...bundled.map((r) => `- **${r.name}** (${r.version}), ${r.licence}. ${r.where}. ${r.url}${r.note ? ` ${r.note}` : ''}`), '',
    ...(crates.length ? [`## Desktop app crates (${crates.length})`, '', table(crates), ''] : []),
    '## Licence texts', '',
    ...[...app, ...backend].filter((r) => r.text).flatMap((r) => [`### ${r.name} ${r.version}`, '', '```', r.text, '```', '']),
  ].join('\n');
  writeFileSync(join(repo, 'THIRD_PARTY_NOTICES.md'), md);
}

const counts = {};
for (const r of app) counts[r.licence] = (counts[r.licence] ?? 0) + 1;
console.log(`${app.length} app packages, ${backend.length} backend packages, ${bundled.length} bundled items, ${crates.length} desktop crates`);
if (unchecked.length) console.warn(`Desktop crates not checked (not in Cargo's download cache; run \`cargo fetch\` in src-tauri to check them): ${unchecked.length}`);
console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join(', '));
if (blocked.length) { console.error('Needs review before release:\n  ' + blocked.join('\n  ')); process.exit(1); }
