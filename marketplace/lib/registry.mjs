/**
 * The marketplace on disk: plugin folders, the registry, the packages and the signed index.
 * Node 18+, no dependencies. Used by validate.mjs (authors), build-index.mjs (CI and the deploy)
 * and the website's build (its /marketplace/ pages).
 *
 *   marketplace/registry/<publisher>/<name>.json   one entry per plugin: where it comes from, and
 *                                                  every version with its pinned sha256 and size
 *   marketplace/registry/revoked.json              plugins taken out of the marketplace
 *   marketplace/packages/<publisher>/<name>-<version>.devvyplugin   the packages themselves
 *   marketplace/plugins/devvy/<name>/              the source of the first-party plugins
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PLUGIN_FILE, INDEX_FORMAT, INDEX_CONTEXT, FIRST_PARTY, LIMITS, checkManifest, checkTool, checkRegistryEntry, compareVersions, confusableWith,
  latestVersion, listingOf, packPlugin, packagePath, parseId, parseSkillMd, readPackage, readIndexBody,
} from './plugin.mjs';

export const MARKET_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = path.resolve(MARKET_ROOT, '..');

export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The app's own tool ids (for a skill's devvy:<id> references), or undefined outside this repository. */
export function builtInToolIds(repoRoot = REPO_ROOT) {
  try { return new Set(readJson(path.join(repoRoot, 'website/src/data/tools.json')).tools.map((t) => t.slug)); } catch { return undefined; }
}

// ---------------------------------------------------------------------------------------------
// A plugin folder -> a package
// ---------------------------------------------------------------------------------------------

/**
 * Read a plugin folder (devvy-plugin.json, its tool files, a script's .js file, its skills' SKILL.md)
 * and pack it. Returns { text, pkg, listing, issues }: `text` is the package, present only when
 * `issues` is empty.
 */
export function packFolder(folder, { builtInIds = builtInToolIds() } = {}) {
  const issues = [];
  const inside = (rel) => {
    const abs = path.resolve(folder, rel);
    if (abs !== path.resolve(folder) && !abs.startsWith(path.resolve(folder) + path.sep)) return null;
    try { if (fs.lstatSync(abs).isSymbolicLink()) return null; } catch { return null; }
    return abs;
  };
  let manifest;
  try { manifest = readJson(path.join(folder, PLUGIN_FILE)); } catch (e) { return { issues: [`${PLUGIN_FILE}: ${e.code === 'ENOENT' ? 'not found in this folder' : 'is not valid JSON'}`] }; }
  issues.push(...checkManifest(manifest, 'source'));
  if (issues.length) return { issues };
  const tools = {};
  for (const [i, t] of manifest.tools.entries()) {
    const file = inside(t.file);
    if (!file || !fs.existsSync(file)) { issues.push(`tools[${i}].file: ${t.file} was not found in the plugin folder`); continue; }
    let tool;
    try { tool = readJson(file); } catch { issues.push(`${t.file}: is not valid JSON`); continue; }
    if (t.code) {
      const code = inside(t.code);
      if (!code || !fs.existsSync(code)) { issues.push(`tools[${i}].code: ${t.code} was not found in the plugin folder`); continue; }
      if (tool?.kind !== 'script') { issues.push(`tools[${i}].code: only a script tool takes a code file`); continue; }
      if (tool.script?.code) { issues.push(`${t.file}: has script.code and the manifest names ${t.code}; keep one`); continue; }
      tool = { ...tool, script: { code: fs.readFileSync(code, 'utf8') } };
    }
    const before = issues.length;
    checkTool(tool, t.file, issues);
    if (issues.length === before) tools[t.id] = tool;
  }
  const skills = {};
  for (const [i, s] of (manifest.skills ?? []).entries()) {
    const file = inside(path.join(s.path, 'SKILL.md'));
    if (!file || !fs.existsSync(file)) { issues.push(`skills[${i}].path: ${s.path}/SKILL.md was not found in the plugin folder`); continue; }
    skills[s.id] = fs.readFileSync(file, 'utf8');
    for (const p of parseSkillMd(skills[s.id]).issues) issues.push(`${s.path}/SKILL.md: ${p}`);
  }
  if (issues.length) return { issues };
  const text = packPlugin(manifest, tools, skills);
  if (Buffer.byteLength(text) > LIMITS.packageBytes) return { issues: [`the package is ${Buffer.byteLength(text)} bytes; the limit is ${LIMITS.packageBytes}`] };
  const pkg = readPackage(text, { builtInIds });
  if (pkg.issues.length) return { issues: pkg.issues };
  return { text, pkg, listing: listingOf(pkg), sha256: sha256(text), size: Buffer.byteLength(text), issues: [] };
}

// ---------------------------------------------------------------------------------------------
// The registry
// ---------------------------------------------------------------------------------------------

/** Every registry entry and the revoked list, as they are on disk. */
export function loadRegistry(root = MARKET_ROOT) {
  const dir = path.join(root, 'registry');
  const entries = [];
  const issues = [];
  for (const publisher of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
    const sub = path.join(dir, publisher);
    if (!fs.statSync(sub).isDirectory()) { if (publisher !== 'revoked.json') issues.push(`registry/${publisher}: only <publisher>/<name>.json and revoked.json belong here`); continue; }
    for (const f of fs.readdirSync(sub).sort()) {
      const rel = `${publisher}/${f}`;
      if (!f.endsWith('.json')) { issues.push(`registry/${rel}: only .json entries belong here`); continue; }
      try { entries.push({ rel, entry: readJson(path.join(sub, f)) }); } catch { issues.push(`registry/${rel}: is not valid JSON`); }
    }
  }
  let revoked = [];
  const revokedFile = path.join(dir, 'revoked.json');
  if (fs.existsSync(revokedFile)) {
    try {
      const r = readJson(revokedFile);
      if (!Array.isArray(r.plugins)) throw new Error();
      for (const [i, x] of r.plugins.entries()) {
        if (!x || !parseId(x.id) || typeof x.reason !== 'string' || !x.reason.trim() || x.reason.length > 200 || !/^\d{4}-\d{2}-\d{2}$/.test(x.date ?? '')) issues.push(`registry/revoked.json: plugins[${i}] must be { "id": "publisher/name", "reason": …, "date": "YYYY-MM-DD" }`);
        else revoked.push({ id: x.id, reason: x.reason, date: x.date });
      }
    } catch { issues.push('registry/revoked.json: must be { "plugins": [ … ] }'); }
  }
  return { entries, revoked, issues };
}

/**
 * Check the whole registry and gather what the index lists. Every problem is in `issues`
 * ("where: what is wrong"); the index may be built only when there are none.
 *
 * Offline (the default) checks every entry, that each version's committed package has the pinned
 * sha256 and size and is a valid plugin with that id and version whose declared permissions cover
 * what its tools do, that a first-party plugin's folder still packs to its newest version, and that
 * no id is confusable with another. `online: true` (CI on pull requests) also downloads each
 * version's GitHub release asset and checks it is byte for byte the committed package.
 */
export async function checkRegistry({ root = MARKET_ROOT, repoRoot = REPO_ROOT, online = false, fetchImpl = globalThis.fetch, builtInIds = builtInToolIds(repoRoot), only } = {}) {
  const { entries, revoked, issues } = loadRegistry(root);
  const plugins = [];
  const yanked = [];
  const ids = entries.map((e) => e.entry?.id).filter((x) => typeof x === 'string');
  const revokedIds = revoked.map((r) => r.id);
  for (const { rel, entry } of entries) {
    const before = issues.length;
    issues.push(...checkRegistryEntry(entry, rel));
    if (issues.length > before) continue;
    const at = `registry/${rel}`;
    if (revokedIds.includes(entry.id)) { issues.push(`${at}: ${entry.id} is in revoked.json; delete this entry (the id stays reserved)`); continue; }
    const close = confusableWith(entry.id, [...ids, ...revokedIds]);
    if (close) { issues.push(`${at}: the id is too easily mistaken for ${close}`); continue; }
    const latest = latestVersion(entry);
    let latestPkg;
    for (const v of entry.versions) {
      if (v.yanked) yanked.push({ id: entry.id, version: v.version, reason: v.yanked });
      const file = path.join(root, 'packages', packagePath(entry.id, v.version));
      const where = `${at}: ${v.version}`;
      if (!fs.existsSync(file)) { issues.push(`${where}: the package packages/${packagePath(entry.id, v.version)} is missing`); continue; }
      const bytes = fs.readFileSync(file);
      if (bytes.length !== v.size) issues.push(`${where}: the package is ${bytes.length} bytes, the entry says ${v.size}`);
      if (sha256(bytes) !== v.sha256) { issues.push(`${where}: the package's sha256 is ${sha256(bytes)}, the entry pins ${v.sha256}`); continue; }
      const pkg = readPackage(bytes.toString('utf8'), { builtInIds });
      if (pkg.issues.length) { for (const i of pkg.issues) issues.push(`${where}: ${i}`); continue; }
      if (pkg.manifest.id !== entry.id) issues.push(`${where}: the package says it is ${pkg.manifest.id}`);
      if (pkg.manifest.version !== v.version) issues.push(`${where}: the package says it is version ${pkg.manifest.version}`);
      if (entry.repo && pkg.manifest.publisher.github.toLowerCase() !== entry.repo.split('/')[0].toLowerCase()) issues.push(`${where}: the package's publisher is ${pkg.manifest.publisher.github}, the repository belongs to ${entry.repo.split('/')[0]}`);
      if (online && v.url && (!only || only.includes(entry.id))) {
        try {
          const res = await fetchImpl(v.url, { redirect: 'follow' });
          if (!res.ok) issues.push(`${where}: ${v.url} answered HTTP ${res.status}`);
          else {
            const remote = Buffer.from(await res.arrayBuffer());
            if (sha256(remote) !== v.sha256) issues.push(`${where}: the release asset's sha256 is ${sha256(remote)}, the entry pins ${v.sha256}`);
          }
        } catch (e) { issues.push(`${where}: could not download ${v.url} (${e.message})`); }
      }
      if (v === latest) latestPkg = pkg;
    }
    if (entry.path && latest) {
      const src = packFolder(path.join(repoRoot, entry.path), { builtInIds });
      if (src.issues.length) for (const i of src.issues) issues.push(`${entry.path}: ${i}`);
      else if (src.pkg.manifest.version !== latest.version) issues.push(`${entry.path}: is version ${src.pkg.manifest.version}, but the registry's newest is ${latest.version} (add the version with: node marketplace/validate.mjs ${entry.path} --register)`);
      else if (src.sha256 !== latest.sha256) issues.push(`${entry.path}: changed since ${latest.version} was packed; a published version never changes, so raise the version and run: node marketplace/validate.mjs ${entry.path} --register`);
    }
    if (latest && latestPkg && issues.length === before) {
      plugins.push({
        ...listingOf(latestPkg), released: latest.released,
        package: { url: `packages/${packagePath(entry.id, latest.version)}`, sha256: latest.sha256, size: latest.size },
        versions: entry.versions.filter((v) => !v.yanked).map((v) => v.version),
        ...(entry.repo ? { repo: entry.repo } : {}),
      });
    }
  }
  plugins.sort((a, b) => a.id.localeCompare(b.id));
  return { issues, plugins, revoked: { plugins: revoked.map(({ id, reason }) => ({ id, reason })), versions: yanked }, entries };
}

// ---------------------------------------------------------------------------------------------
// Popularity, read from GitHub when the index is built (never from people's devices)
// ---------------------------------------------------------------------------------------------

/** Stars and release downloads of a repository, or {} when GitHub cannot be asked. */
export async function repoStats(repo, { fetchImpl = globalThis.fetch, token = process.env.GITHUB_TOKEN } = {}) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'devvy-marketplace-index', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const out = {};
  try {
    const r = await fetchImpl(`https://api.github.com/repos/${repo}`, { headers });
    if (r.ok) { const d = await r.json(); if (Number.isFinite(d.stargazers_count)) out.stars = d.stargazers_count; }
    const rel = await fetchImpl(`https://api.github.com/repos/${repo}/releases?per_page=100`, { headers });
    if (rel.ok) {
      const list = await rel.json();
      if (Array.isArray(list)) out.downloads = list.reduce((n, x) => n + (x.assets ?? []).reduce((m, a) => m + (Number(a.download_count) || 0), 0), 0);
    }
  } catch { /* offline: no numbers */ }
  return out;
}

/** The index body (unsigned) from a checked registry. `stats: true` asks GitHub for stars and downloads. */
export async function buildIndexBody(checked, { now = new Date(), stats = false, fetchImpl, name = 'Devvy Marketplace' } = {}) {
  const plugins = [];
  for (const p of checked.plugins) {
    const { repo, ...rest } = p;
    const s = stats && repo ? await repoStats(repo, { fetchImpl }) : {};
    plugins.push({ ...rest, ...(Object.keys(s).length ? { stats: s } : {}) });
  }
  return { typ: 'marketplace-index', name, serial: Math.floor(now.getTime() / 1000), issued: now.toISOString(), plugins, revoked: checked.revoked };
}

// ---------------------------------------------------------------------------------------------
// Signing: the same shape as tool packs and catalogs, base64url(body).base64url(signature),
// Ed25519 over INDEX_CONTEXT + body
// ---------------------------------------------------------------------------------------------

const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const privateKey = (b64) => {
  const raw = Buffer.from(b64, 'base64url');
  if (raw.length !== 32) throw new Error('The private key must be 32 bytes, base64url (as sign_toolpack.py --keygen prints).');
  return crypto.createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, raw]), format: 'der', type: 'pkcs8' });
};
const publicKey = (b64) => crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(b64, 'base64url')]), format: 'der', type: 'spki' });

/** A new key pair, as base64url raw keys (the same form as backend/scripts/sign_toolpack.py --keygen). */
export function generateKeypair() {
  const { privateKey: priv, publicKey: pub } = crypto.generateKeyPairSync('ed25519');
  return { privateKey: b64u(priv.export({ format: 'der', type: 'pkcs8' }).subarray(-32)), publicKey: b64u(pub.export({ format: 'der', type: 'spki' }).subarray(-32)) };
}

/** Sign an index body: the file the apps fetch, { format, version, token }. */
export function signIndex(body, privateKeyB64, kid) {
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(kid ?? '')) throw new Error('The key id may hold letters, digits, . _ - only.');
  const bytes = Buffer.from(JSON.stringify({ ...body, kid }), 'utf8');
  const sig = crypto.sign(null, Buffer.concat([Buffer.from(INDEX_CONTEXT), bytes]), privateKey(privateKeyB64));
  return { format: INDEX_FORMAT, version: 1, token: `${b64u(bytes)}.${b64u(sig)}` };
}

/** Verify a signed index file against `keys` ({ kid: public key }) and return its checked body. Throws on anything wrong. */
export function verifyIndex(file, keys) {
  if (!file || file.format !== INDEX_FORMAT || file.version !== 1 || typeof file.token !== 'string') throw new Error('This is not a Devvy marketplace index.');
  const [b, s, more] = file.token.split('.');
  if (!b || !s || more !== undefined) throw new Error('This is not a valid marketplace index.');
  const bytes = Buffer.from(b, 'base64url');
  const body = JSON.parse(bytes.toString('utf8'));
  const pub = Object.prototype.hasOwnProperty.call(keys, String(body.kid)) ? keys[String(body.kid)] : undefined;
  if (!pub) throw new Error(`The index is signed with the key "${body.kid}", which is not trusted.`);
  if (!crypto.verify(null, Buffer.concat([Buffer.from(INDEX_CONTEXT), bytes]), publicKey(pub), Buffer.from(s, 'base64url'))) throw new Error('The index has been altered or is not genuine.');
  return readIndexBody(body);
}

/** Write a signed index and the packages it names into `outDir` (served as <site>/marketplace/). */
export function writeSite(outDir, signed, body, root = MARKET_ROOT) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(signed) + '\n');
  for (const p of body.plugins) {
    const to = path.join(outDir, p.package.url);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(root, p.package.url), to);
  }
}

/**
 * Add (or refresh) a version in the registry from a plugin folder: writes the package under
 * packages/ and the entry under registry/. For a plugin in another repository give `repo` and `tag`
 * (the release the package file is attached to). Returns what it wrote, or { issues }.
 */
export function registerFolder(folder, { root = MARKET_ROOT, repoRoot = REPO_ROOT, repo, tag, asset, released = new Date().toISOString().slice(0, 10) } = {}) {
  const packed = packFolder(folder);
  if (packed.issues.length) return { issues: packed.issues };
  const m = packed.pkg.manifest;
  const { publisher, name } = parseId(m.id);
  const firstParty = publisher === FIRST_PARTY;
  const entryFile = path.join(root, 'registry', publisher, `${name}.json`);
  const entry = fs.existsSync(entryFile) ? readJson(entryFile) : { id: m.id, ...(firstParty ? { path: path.relative(repoRoot, path.resolve(folder)).split(path.sep).join('/') } : { repo }), versions: [] };
  if (!firstParty && (!entry.repo || !tag)) return { issues: ['give --repo owner/name and --tag <release tag>: the GitHub release this package is attached to'] };
  const file = packagePath(m.id, m.version);
  const version = {
    version: m.version, released,
    ...(firstParty ? {} : { url: `https://github.com/${entry.repo}/releases/download/${tag}/${asset ?? path.basename(file)}` }),
    sha256: packed.sha256, size: packed.size,
  };
  const at = entry.versions.findIndex((v) => v.version === m.version);
  const last = entry.versions[entry.versions.length - 1];
  if (at >= 0 && entry.versions[at].sha256 !== packed.sha256) return { issues: [`${m.id} ${m.version} is already registered with other contents; a published version never changes, so raise "version"`] };
  if (at < 0 && last && compareVersions(m.version, last.version) <= 0) return { issues: [`${m.version} is not newer than ${last.version}, the newest registered version`] };
  if (at < 0) entry.versions.push(version);
  fs.mkdirSync(path.dirname(entryFile), { recursive: true });
  fs.writeFileSync(entryFile, JSON.stringify(entry, null, 2) + '\n');
  const pkgFile = path.join(root, 'packages', file);
  fs.mkdirSync(path.dirname(pkgFile), { recursive: true });
  fs.writeFileSync(pkgFile, packed.text);
  return { issues: [], entryFile, pkgFile, packed, version };
}
