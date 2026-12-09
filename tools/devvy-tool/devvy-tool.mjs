#!/usr/bin/env node
/**
 * devvy-tool: make, check, test, package and publish Devvy tools from a repository.
 * Node 18+, no dependencies. Docs: docs/guide/onboard-a-tool.md.
 *
 * Place files, build, push: a tool is a folder tools/<id>/ with tool.json ({ "name", "description" }),
 * backend/ in any language and optional frontend/ and tests/*.json. Everything else is inferred.
 *
 *   devvy-tool new <id> --lang <lang>     python | node | java | rust | go: a minimal tool in tools/<id>/
 *   devvy-tool build [root] [--out dist]  find every tool, build it, write .devvy/devvy-tool.json, test, pack
 *                                         (--no-test, --no-pack; root defaults to ./tools)
 *   devvy-tool doctor [root] [--json]     what is detected for each tool, and which build tools are missing
 *   devvy-tool publish --to <url>         publish everything build packed (dist/devvy-build.json)
 *
 * One tool at a time (also for a full devvy-tool.json, manifest version 2):
 *
 *   devvy-tool init <template> [dir]      a repository from an example: python | java | node | go | rust | command | form | webapp
 *   devvy-tool validate [dir]             check devvy-tool.json against the schema and the files
 *   devvy-tool test [dir]                 contract tests: start the backend, health, sample runs, schema
 *   devvy-tool dev [dir] [--port n]       run the backend and a preview page; add the tool to a running Devvy
 *   devvy-tool pack [dir] [--out dist]    a zip with checksums.sha256 inside and a .sha256 beside it
 *   devvy-tool publish [dir] --to <url>   upload to an organisation's hosted Devvy (its tool catalog)
 *   devvy-tool publish [dir] --catalog <folder> [--base-url <url>]   add to a static catalog folder (signed)
 *   devvy-tool publish [dir] --github-release <tag>   attach the zip to a GitHub Release (gh CLI)
 *   devvy-tool keygen <kid>               a company signing key pair for catalogs (same kind as tool packs)
 *   devvy-tool catalog verify <catalog.json> --key kid:publicKey
 *
 * Environment: DEVVY_CATALOG_TOKEN (publish --to), DEVVY_CATALOG_PRIVATE_KEY and DEVVY_CATALOG_KEY_ID
 * (publish --catalog), DEVVY_TOOL_VERSION (build: the version when nothing else sets one). The tool's
 * folder is [dir] or, when that has no tool.json or devvy-tool.json, [dir]/tool.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MANIFEST_FILE, parseManifestText, LIMITS } from './lib/manifest.mjs';
import { checkRuntimes } from './lib/runtimes.mjs';
import { runContract, startBackend } from './lib/contract.mjs';
import { readZip, writeZip } from './lib/zip.mjs';
import { CATALOG_FORMAT, entryFor, generateKeypair, signCatalog, upsertTool, verifyCatalog, unb64u } from './lib/catalog.mjs';
import { ConventionError, OUT, TOOLS, defaultRoot, discover, isToolFolder, plan, probeTool, readConfig, runSteps, validatePlanned, writeOutputs } from './lib/convention.mjs';
import { LANGS, scaffold } from './lib/scaffold.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATES = ['python', 'java', 'node', 'go', 'rust', 'command', 'form', 'webapp'];
const IGNORE = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', '.DS_Store', '.idea', '.vscode', 'target', 'obj', '.devvy-tool']);
const BUILD_RECORD = 'devvy-build.json';

class UsageError extends Error {}

const BOOLEAN_FLAGS = new Set(['no-test', 'no-pack', 'json']);
function parseArgs(argv) {
  const pos = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=', 2);
      flags[k] = v ?? (!BOOLEAN_FLAGS.has(k) && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true);
    } else pos.push(a);
  }
  return { pos, flags };
}

/** The tool's folder (with tool.json or devvy-tool.json): dir itself or dir/tool. */
export function toolRoot(dir = '.') {
  const d = path.resolve(dir);
  if (isToolFolder(d)) return d;
  if (isToolFolder(path.join(d, 'tool'))) return path.join(d, 'tool');
  throw new UsageError(`No tool.json or ${MANIFEST_FILE} in ${d} (or ${path.join(d, 'tool')}). Run "devvy-tool new <id> --lang python" to make one.`);
}

/** Whether a tool folder uses the convention (a minimal tool.json) rather than a full manifest. */
export const isConvention = (root) => { const c = readConfig(root); return !!c && !c.full; };

/** Every file under root, relative with "/", leaving out build folders, VCS data and .devvyignore entries. */
export function listFiles(root) {
  const extra = fs.existsSync(path.join(root, '.devvyignore')) ? fs.readFileSync(path.join(root, '.devvyignore'), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (IGNORE.has(e.name) || extra.some((x) => r === x.replace(/\/$/, '') || r.startsWith(x.endsWith('/') ? x : `${x}/`))) continue;
      if (e.isDirectory()) walk(r);
      else if (e.isFile() && !e.name.endsWith('.pyc') && !e.name.endsWith('.class')) out.push(r);
    }
  };
  walk('');
  return out.sort();
}

/**
 * The tool's manifest, checked against its files: a full devvy-tool.json as it is, or for a minimal
 * tool.json the one `devvy-tool build` generated in .devvy/.
 */
export function loadManifest(root) {
  const cfg = readConfig(root);
  if (cfg && !cfg.full) {
    const built = path.join(root, OUT, MANIFEST_FILE);
    if (!fs.existsSync(built)) return { ok: false, issues: [`not built yet: run "devvy-tool build ${path.relative(process.cwd(), root) || '.'}" (it writes ${OUT}/${MANIFEST_FILE} from ${cfg.file})`], manifest: null };
    return parseManifestText(fs.readFileSync(built, 'utf8'), { files: new Set(listFiles(root)) });
  }
  const text = fs.readFileSync(path.join(root, cfg?.file ?? MANIFEST_FILE), 'utf8');
  return parseManifestText(text, { files: new Set(listFiles(root)) });
}

/** The template's tool id: "id" in its tool.json, else the template's name. */
const templateId = (template) => readConfig(path.join(HERE, 'templates', template))?.data.id ?? template;

/** A copy of this CLI (without the templates) in <target>/.devvy-tool, so a repository works on its own and in CI. */
function copyCli(target) {
  const cli = path.join(target, '.devvy-tool');
  fs.mkdirSync(cli, { recursive: true });
  fs.copyFileSync(fileURLToPath(import.meta.url), path.join(cli, 'devvy-tool.mjs'));
  for (const d of ['lib', 'schema', 'sdk']) fs.cpSync(path.join(HERE, d), path.join(cli, d), { recursive: true });
}

function cmdInit(template, dir) {
  if (!TEMPLATES.includes(template)) throw new UsageError(`Choose a template: ${TEMPLATES.join(', ')}.`);
  const target = path.resolve(dir ?? `my-${template}-tool`);
  if (fs.existsSync(target) && fs.readdirSync(target).length) throw new UsageError(`${target} is not empty.`);
  const id = templateId(template);
  fs.cpSync(path.join(HERE, 'templates', template), path.join(target, 'tools', id), { recursive: true });
  const wf = path.join(target, '.github', 'workflows');
  fs.mkdirSync(wf, { recursive: true });
  fs.copyFileSync(path.join(HERE, 'ci', 'tool-repo-workflow.yml'), path.join(wf, 'devvy-tool.yml'));
  copyCli(target);
  fs.writeFileSync(path.join(target, '.gitignore'), 'dist/\n.devvy/\n_deps/\ntarget/\nnode_modules/\n__pycache__/\n');
  fs.writeFileSync(path.join(target, 'README.md'), `# Devvy tools\n\nEach folder in \`tools/\` is a tool: \`tool.json\` (name and description), \`backend/\` (the program), optional \`frontend/\` and \`tests/*.json\`. Add one with \`node .devvy-tool/devvy-tool.mjs new <id> --lang python\` (or node, java, rust, go).\n\n\`\`\`sh\nnode .devvy-tool/devvy-tool.mjs doctor     # what is detected, what is missing\nnode .devvy-tool/devvy-tool.mjs build      # build, test and pack every tool into dist/\nnode .devvy-tool/devvy-tool.mjs publish --to https://devvy.example.com\n\`\`\`\n\nCI (.github/workflows/devvy-tool.yml) builds and tests every tool on each push and, when DEVVY_CATALOG_URL is set, publishes new versions to your organisation's catalog. See docs/guide/onboard-a-tool.md in the Devvy repository.\n`);
  const rel = path.relative(process.cwd(), target) || '.';
  console.log(`Made ${rel} from the ${template} template (tools/${id}).\nNext: cd ${rel} && node .devvy-tool/devvy-tool.mjs build`);
}

function cmdNew(id, flags) {
  if (!id) throw new UsageError(`Usage: devvy-tool new <id> --lang ${LANGS.join('|')} [--root tools]`);
  const lang = flags.lang ?? flags.language;
  if (!LANGS.includes(lang)) throw new UsageError(`Say the language: --lang ${LANGS.join(' | ')}.`);
  let r;
  try { r = scaffold(path.resolve(flags.root ?? 'tools'), id, lang, { name: typeof flags.name === 'string' ? flags.name : undefined, description: typeof flags.description === 'string' ? flags.description : undefined }); } catch (e) { throw new UsageError(e.message); }
  const rel = path.relative(process.cwd(), r.dir) || '.';
  console.log(`Made ${rel}:\n${r.files.map((f) => `  ${f}`).join('\n')}\nEdit ${lang === 'rust' ? 'backend/src/main.rs' : r.files[1]}, then run "devvy-tool build ${rel}".`);
  return 0;
}

function cmdValidate(dir) {
  const root = toolRoot(dir);
  if (isConvention(root)) {
    const p = plan(root);
    const v = validatePlanned(p, listFiles(root));
    if (!v.ok) { console.error(`✗ ${path.join(root, p.config.file)} (with what was inferred):`); for (const i of v.issues) console.error(`  • ${i}`); return 1; }
    console.log(`✓ ${p.id} ${p.manifest.version}: ${p.manifest.name} (${p.stack}, ${p.mode} backend, frontend ${p.manifest.frontend.type}). "devvy-tool doctor" shows the details.`);
    return 0;
  }
  const v = loadManifest(root);
  if (!v.ok) { console.error(`✗ ${path.join(root, MANIFEST_FILE)}:`); for (const i of v.issues) console.error(`  • ${i}`); return 1; }
  const m = v.manifest;
  console.log(`✓ ${m.id} ${m.version}: ${m.name} (frontend ${m.frontend.type}, backend ${m.backend.type})`);
  for (const r of checkRuntimes(m.runtimes)) console.log(`${r.ok ? '  ✓' : '  !'} ${r.message}`);
  const size = listFiles(root).reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0);
  if (m.frontend.type === 'webapp' && size > LIMITS.bundleBytes * 5) console.log(`  ! The folder is ${Math.round(size / 1024)} KB; keep the frontend bundle small.`);
  return 0;
}

async function cmdTest(dir) {
  const root = toolRoot(dir);
  const v = loadManifest(root);
  if (!v.ok) { cmdValidate(dir); return 1; }
  const missing = checkRuntimes(v.manifest.runtimes).filter((r) => !r.ok);
  for (const r of missing) console.error(`✗ ${r.message}`);
  if (missing.length) return 1;
  console.log(`Contract tests for ${v.manifest.id} (${v.manifest.backend.type} backend)`);
  const checks = await runContract(root, v.manifest, { log: (l) => console.log(`  ${l}`) });
  const failed = checks.filter((c) => !c.ok && !c.skipped);
  console.log(failed.length ? `${failed.length} of ${checks.length} checks failed.` : `All ${checks.filter((c) => !c.skipped).length} checks passed.`);
  return failed.length ? 1 : 0;
}

/** Every file under root/rel, ignored folders included (a build's node_modules or dist/). */
function listAll(root, rel) {
  const out = [];
  const walk = (r) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(root, r), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = `${r}/${e.name}`;
      if (e.isDirectory()) { if (e.name !== '.bin' && e.name !== '__pycache__') walk(p); } else if (e.isFile() && !e.name.endsWith('.pyc')) out.push(p);
    }
  };
  walk(rel);
  return out;
}

/**
 * The files of a tool's package. For a convention tool: the folder (less what its build record
 * excludes, plus what it includes) with the generated manifest as devvy-tool.json at the top.
 */
export function packageEntries(root) {
  const cfg = readConfig(root);
  if (!cfg || cfg.full) {
    // A full manifest named tool.json goes into the package as devvy-tool.json.
    const file = cfg?.file ?? MANIFEST_FILE;
    const entries = listFiles(root).filter((f) => f !== 'checksums.sha256' && f !== file && f !== MANIFEST_FILE).map((name) => ({ name, data: fs.readFileSync(path.join(root, name)) }));
    return [...entries, { name: MANIFEST_FILE, data: fs.readFileSync(path.join(root, file)) }];
  }
  let record = {};
  try { record = JSON.parse(fs.readFileSync(path.join(root, OUT, 'build.json'), 'utf8')); } catch { /* built by hand */ }
  const skip = new Set([`${OUT}/${MANIFEST_FILE}`, `${OUT}/build.json`, `${OUT}/.gitignore`, MANIFEST_FILE, 'checksums.sha256']);
  const excluded = (f) => (record.exclude ?? []).some((x) => f === x || f.startsWith(`${x}/`));
  const names = new Set(listFiles(root).filter((f) => !skip.has(f) && !excluded(f)));
  for (const inc of record.include ?? []) for (const f of listAll(root, inc)) names.add(f);
  return [...[...names].sort().map((name) => ({ name, data: fs.readFileSync(path.join(root, name)) })),
    { name: MANIFEST_FILE, data: fs.readFileSync(path.join(root, OUT, MANIFEST_FILE)) }];
}

export function packTool(root, outDir) {
  const v = loadManifest(root);
  if (!v.ok) throw new UsageError(`${MANIFEST_FILE} is not valid:\n${v.issues.map((i) => `  • ${i}`).join('\n')}`);
  const entries = packageEntries(root);
  const sums = entries.map((e) => `${crypto.createHash('sha256').update(e.data).digest('hex')}  ${e.name}`).join('\n') + '\n';
  const zip = writeZip([...entries, { name: 'checksums.sha256', data: Buffer.from(sums) }]);
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${v.manifest.id}-${v.manifest.version}.zip`);
  fs.writeFileSync(file, zip);
  const sha256 = crypto.createHash('sha256').update(zip).digest('hex');
  fs.writeFileSync(`${file}.sha256`, `${sha256}  ${path.basename(file)}\n`);
  return { file, sha256, size: zip.length, manifest: v.manifest };
}

/** Check a package zip: checksums.sha256 lists every file with the right hash, and the manifest is valid. */
export function verifyPackage(buf) {
  const entries = readZip(buf);
  const byName = new Map(entries.map((e) => [e.name, e.data]));
  const sums = byName.get('checksums.sha256');
  if (!sums) throw new Error('The package has no checksums.sha256.');
  const listed = new Map(sums.toString('utf8').trim().split('\n').map((l) => { const m = l.match(/^([a-f0-9]{64})\s+\*?(.+)$/); return m ? [m[2], m[1]] : [l, '']; }));
  for (const [name, data] of byName) {
    if (name === 'checksums.sha256') continue;
    if (listed.get(name) !== crypto.createHash('sha256').update(data).digest('hex')) throw new Error(`${name} does not match checksums.sha256.`);
  }
  for (const name of listed.keys()) if (!byName.has(name)) throw new Error(`${name} is listed in checksums.sha256 but missing.`);
  const v = parseManifestText(byName.get(MANIFEST_FILE)?.toString('utf8') ?? '', { files: new Set(byName.keys()) });
  if (!v.ok) throw new Error(`devvy-tool.json is not valid: ${v.issues.join('; ')}`);
  return v.manifest;
}

/** The single full-manifest tool at dir, or null (then publish takes what `build` packed). */
function singleFullTool(dir) {
  try { const r = toolRoot(dir ?? '.'); return readConfig(r)?.full ? r : null; } catch { return null; }
}

async function cmdPublish(dir, flags) {
  const single = singleFullTool(dir);
  if (!single) return publishBuilt(dir, flags);
  const root = single;
  const { file, sha256, size, manifest } = packTool(root, path.resolve(flags.out ?? path.join(root, 'dist')));
  console.log(`Packed ${path.basename(file)} (${size} bytes, sha256 ${sha256.slice(0, 12)}…)`);
  return publishFile({ file, sha256, size, manifest }, flags);
}

/** Publish everything `devvy-tool build` packed (dist/devvy-build.json), or the tools under dir. */
async function publishBuilt(dir, flags) {
  const recordFile = path.resolve(flags.out ?? 'dist', BUILD_RECORD);
  if (!fs.existsSync(recordFile)) throw new UsageError(`Nothing to publish: no ${path.relative(process.cwd(), recordFile)}. Run "devvy-tool build" first (or give a tool folder with a full devvy-tool.json).`);
  const record = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
  let tools = record.tools ?? [];
  if (dir) {
    const want = new Set(discover(path.resolve(dir)).map((d) => path.resolve(d)));
    tools = tools.filter((t) => want.has(path.resolve(path.dirname(recordFile), t.dir)));
  }
  if (!tools.length) throw new UsageError(`No built tools to publish in ${path.relative(process.cwd(), recordFile)}.`);
  let failed = 0;
  for (const t of tools) {
    const file = path.resolve(path.dirname(recordFile), t.file);
    const data = fs.readFileSync(file);
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    if (sha256 !== t.sha256) throw new Error(`${t.file} changed after the build (sha256 differs). Build again.`);
    const manifest = verifyPackage(data);
    try { await publishFile({ file, sha256, size: data.length, manifest }, flags, { batch: true }); } catch (e) {
      if (e instanceof UsageError) throw e;
      failed++;
      console.error(`✗ ${t.id}: ${e.message}`);
    }
  }
  return failed ? 1 : 0;
}

async function publishFile({ file, sha256, size, manifest }, flags, { batch = false } = {}) {
  if (flags.to) {
    // An organisation's hosted Devvy: its catalog takes the zip and signs the new catalog itself.
    const token = process.env.DEVVY_CATALOG_TOKEN;
    if (!token) throw new UsageError('Set DEVVY_CATALOG_TOKEN to the hosted catalog\'s publish token.');
    const base = String(flags.to).replace(/\/+$/, '');
    const res = await fetch(`${base}/api/catalog/publish`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/zip', 'X-Devvy-Sha256': sha256 },
      body: fs.readFileSync(file),
    });
    const text = await res.text();
    if (batch && res.status === 409) { console.log(`- ${manifest.id} ${manifest.version} is already in the catalog: skipped (raise the version to publish it).`); return 0; }
    if (!res.ok) throw new Error(`The catalog refused the tool: HTTP ${res.status} ${text.slice(0, 500)}`);
    const r = JSON.parse(text);
    console.log(`Published ${manifest.id} ${manifest.version} to ${base}. Catalog: ${r.catalog ?? `${base}/api/catalog/catalog.json`}`);
    return 0;
  }
  if (flags.catalog) {
    // A static catalog folder (GitHub Pages, S3, any web server): signed here.
    const key = process.env.DEVVY_CATALOG_PRIVATE_KEY, kid = process.env.DEVVY_CATALOG_KEY_ID;
    if (!key || !kid) throw new UsageError('Set DEVVY_CATALOG_PRIVATE_KEY and DEVVY_CATALOG_KEY_ID (devvy-tool keygen makes them).');
    const folder = path.resolve(flags.catalog);
    fs.mkdirSync(path.join(folder, 'tools'), { recursive: true });
    const catFile = path.join(folder, 'catalog.json');
    let body = { id: flags.id ?? 'company', name: flags.name ?? 'Company tools', org: flags.org ?? '', tools: [] };
    if (fs.existsSync(catFile)) {
      const raw = JSON.parse(fs.readFileSync(catFile, 'utf8'));
      if (raw.format !== CATALOG_FORMAT) throw new Error(`${catFile} is not a tool catalog.`);
      const old = JSON.parse(unb64u(raw.token.split('.')[0]).toString('utf8'));
      if (old.kid !== kid) throw new Error(`The catalog is signed with key ${old.kid}; sign it with the same key.`);
      body = old;
    }
    fs.copyFileSync(file, path.join(folder, 'tools', path.basename(file)));
    const url = flags['base-url'] ? `${String(flags['base-url']).replace(/\/+$/, '')}/tools/${path.basename(file)}` : `tools/${path.basename(file)}`;
    const { typ, kid: _k, ...rest } = body;
    fs.writeFileSync(catFile, JSON.stringify(signCatalog(upsertTool(rest, entryFor(manifest, { url, sha256, size })), key, kid), null, 2) + '\n');
    console.log(`Added ${manifest.id} ${manifest.version} to ${catFile}. Serve the folder over https and subscribe to catalog.json in Devvy.`);
    return 0;
  }
  if (flags['github-release']) {
    const r = spawnSync('gh', ['release', 'upload', String(flags['github-release']), file, `${file}.sha256`, '--clobber'], { stdio: 'inherit' });
    return r.status ?? 1;
  }
  throw new UsageError('Say where to publish: --to <hosted Devvy URL>, --catalog <folder> or --github-release <tag>.');
}

/** The running Devvy engine on this computer (engine.json), or null. */
export function findEngine() {
  const base = process.env.DEVVY_DATA_DIR ?? (process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Devvy Studio')
    : process.platform === 'win32' ? path.join(process.env.APPDATA ?? os.homedir(), 'Devvy Studio')
      : path.join(process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share'), 'devvy-studio'));
  try { const e = JSON.parse(fs.readFileSync(path.join(base, 'engine.json'), 'utf8')); return e.url && e.key ? e : null; } catch { return null; }
}

/**
 * Build one tool folder: for a minimal tool.json run the stack's build, write .devvy/, validate,
 * run the contract tests and pack; a full manifest is validated, tested and packed as it is.
 * Returns { id, version, name, stack, mode, dir, file?, sha256?, size? }. Throws on the first problem.
 */
export async function buildTool(dir, { test = true, pack = true, out = path.resolve('dist'), log = () => {} } = {}) {
  const p = plan(dir);
  if (!p.full) {
    log(`stack ${p.stack}, from ${p.why}; ${p.mode} backend: ${p.modeWhy}`);
    runSteps(p, { log });
    writeOutputs(p);
  } else log(`full manifest (${p.config.file}): used as it is`);
  const v = loadManifest(p.dir);
  if (!v.ok) throw new Error(`the manifest is not valid:\n${v.issues.map((i) => `    • ${i}`).join('\n')}`);
  const m = v.manifest;
  log(`manifest: ${m.id} ${m.version}, ${m.frontend.type} frontend, ${m.backend.type} backend${p.full ? '' : ` (${OUT}/${MANIFEST_FILE})`}`);
  if (test) {
    const missing = checkRuntimes(m.runtimes).filter((r) => !r.ok);
    if (missing.length) throw new Error(missing.map((r) => r.message).join('\n'));
    const checks = await runContract(p.dir, m, { log: (l) => log(`test: ${l}`) });
    const failed = checks.filter((c) => !c.ok && !c.skipped);
    if (failed.length) throw new Error(`${failed.length} contract check(s) failed: ${failed.map((c) => `${c.name}${c.detail ? ` (${c.detail.split('\n')[0].slice(0, 300)})` : ''}`).join('; ')}`);
  }
  const res = { id: m.id, version: m.version, name: m.name, stack: p.stack, mode: m.backend.type, dir: p.dir };
  if (pack) {
    const r = packTool(p.dir, path.join(out, 'tools'));
    log(`packed ${path.relative(process.cwd(), r.file)} (${r.size} bytes)`);
    Object.assign(res, { file: r.file, sha256: r.sha256, size: r.size });
  }
  return res;
}

async function cmdBuild(rootArg, flags) {
  const root = path.resolve(rootArg ?? defaultRoot());
  const dirs = discover(root);
  if (!dirs.length) throw new UsageError(`No tools in ${root}. A tool is a folder with a tool.json; "devvy-tool new <id> --lang python" makes one.`);
  const out = path.resolve(flags.out ?? 'dist');
  const built = [];
  const problems = [];
  for (const dir of dirs) {
    const rel = path.relative(process.cwd(), dir) || '.';
    console.log(`\n▸ ${rel}`);
    try {
      built.push(await buildTool(dir, { test: !flags['no-test'], pack: !flags['no-pack'], out, log: (l) => console.log(`  ${l.split('\n').join('\n  ')}`) }));
    } catch (e) {
      problems.push(rel);
      console.error(`  ✗ ${(e instanceof ConventionError ? e.message : e.message).split('\n').join('\n    ')}`);
    }
  }
  if (!flags['no-pack'] && built.length) {
    fs.mkdirSync(out, { recursive: true });
    const rel = (f) => path.relative(out, f).split(path.sep).join('/');
    fs.writeFileSync(path.join(out, BUILD_RECORD), `${JSON.stringify({ built: new Date().toISOString(), tools: built.map((t) => ({ ...t, dir: rel(t.dir), file: rel(t.file) })) }, null, 2)}\n`);
  }
  console.log(`\n${built.length} of ${dirs.length} tool(s) built${flags['no-pack'] ? '' : ` into ${path.relative(process.cwd(), out) || '.'}`}.${problems.length ? ` Failed: ${problems.join(', ')}.` : ''}`);
  return problems.length ? 1 : 0;
}

/** For CI: which toolchains to set up (python, node, java, go, rust, docker) for every tool under root. */
export function setupNeeds(plans) {
  const need = new Set();
  for (const p of plans) {
    for (const n of p.needs ?? []) need.add(TOOLS[n]?.setup ?? n);
    for (const r of (p.full ? p.config.data.runtimes : p.manifest?.runtimes) ?? []) need.add(String(r).match(/^[a-z]+/)?.[0]);
  }
  need.delete(undefined);
  return [...need].sort();
}

function cmdDoctor(rootArg, flags) {
  const root = path.resolve(rootArg ?? defaultRoot());
  const dirs = discover(root);
  const plans = [];
  let problems = 0;
  for (const dir of dirs) {
    try { plans.push(plan(dir)); } catch (e) { problems++; plans.push({ dir, error: e.message }); }
  }
  if (flags.json) {
    console.log(JSON.stringify({ root, setup: setupNeeds(plans.filter((p) => !p.error)), tools: plans.map((p) => (p.error ? { dir: p.dir, error: p.error } : { dir: p.dir, id: p.id, stack: p.stack, mode: p.mode, needs: p.needs, missing: p.needs.filter((n) => !probeTool(n).ok) })) }, null, 2));
    return problems ? 1 : 0;
  }
  if (!dirs.length) { console.log(`No tools in ${root}. A tool is a folder with a tool.json; "devvy-tool new <id> --lang python" makes one.`); return 1; }
  console.log(`${dirs.length} tool(s) in ${path.relative(process.cwd(), root) || '.'}`);
  for (const p of plans) {
    const rel = path.relative(process.cwd(), p.dir) || '.';
    console.log(`\n▸ ${rel}`);
    if (p.error) { console.log(`  ✗ ${p.error}`); continue; }
    if (p.full) {
      const v = loadManifest(p.dir);
      console.log(`  ${p.why}`);
      console.log(v.ok ? `  ✓ ${v.manifest.id} ${v.manifest.version}, ${v.manifest.backend.type} backend` : `  ✗ ${v.issues.join('\n    ')}`);
      for (const r of v.ok ? checkRuntimes(v.manifest.runtimes) : []) console.log(`  ${r.ok ? '✓' : '✗'} ${r.message}`);
      if (!v.ok) problems++;
      continue;
    }
    const m = p.manifest, b = m.backend;
    const run = b.command ?? b.start;
    const row = (k, v) => console.log(`  ${k.padEnd(9)} ${v}`);
    row('tool', `${m.id} "${m.name}" ${m.version}  (id: ${p.config.data.id ? p.config.file : 'the folder name'}; version: ${p.sources.version})`);
    row('stack', `${p.stack}: ${p.why}`);
    row('backend', `${p.mode}${run ? `: ${run.join(' ')}` : b.image ? `: ${b.image} (port ${b.port})` : b.script ? `: ${b.script}` : ''}  (${p.modeWhy})`);
    row('build', p.steps.length ? p.steps.map((s) => s.label).join(' → ') : 'nothing to build');
    row('frontend', m.frontend.type === 'webapp' ? `web app ${m.frontend.entry}` : 'form made from the inputs and options');
    row('inputs', `${m.inputs.map((i) => `${i.id} (${i.kind})`).join(', ') || 'none'}  (from ${p.sources.inputs})`);
    if (m.options.length) row('options', `${m.options.map((o) => `${o.id} (${o.kind})`).join(', ')}  (from ${p.sources.options})`);
    row('outputs', `${m.outputs.map((o) => `${o.id} (${o.kind})`).join(', ') || 'any'}  (from ${p.sources.outputs})`);
    row('tests', p.cases.length ? `${p.cases.length} case(s) in ${p.testFiles.join(', ')}` : 'none: add tests/<name>.json with { "inputs": {...}, "expect": ... }');
    const v = validatePlanned(p, listFiles(p.dir));
    if (!v.ok) { problems++; console.log(`  ✗ manifest: ${v.issues.join('; ')}`); }
    for (const n of p.needs) {
      const got = probeTool(n);
      console.log(`  ${got.ok ? '✓' : '✗'} ${n}${got.ok ? ` ${got.version}` : ` is not installed. ${TOOLS[n].hint}`}`);
      if (!got.ok) problems++;
    }
    for (const note of p.notes) console.log(`  ! ${note}`);
  }
  console.log(problems ? `\n${problems} problem(s).` : '\nEverything needed is here. Run "devvy-tool build".');
  return problems ? 1 : 0;
}

async function cmdDev(dir, flags) {
  const root = toolRoot(dir);
  if (isConvention(root)) {
    const p = plan(root);
    runSteps(p, { log: (l) => console.log(l) });
    writeOutputs(p);
  }
  const v = loadManifest(root);
  if (!v.ok) { cmdValidate(dir); return 1; }
  const m = v.manifest;
  for (const r of checkRuntimes(m.runtimes)) if (!r.ok) { console.error(`✗ ${r.message}`); return 1; }
  const backend = m.backend.type === 'none' && !m.backend.script ? null : await startBackend(root, m, { log: (l) => console.log(l) });
  const engine = findEngine();
  if (engine) {
    try {
      const r = await fetch(`${engine.url}/api/studio/toolhost/install`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Devvy-Key': engine.key, 'X-Devvy-App': 'cli' }, body: JSON.stringify({ source: { kind: 'folder', path: root, dev: true } }) });
      console.log(r.ok ? `Added to Devvy (engine ${engine.url}): open Tool Builder > Add a tool > "From devvy-tool dev" to use it.` : `Devvy's engine did not take the tool: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`);
    } catch (e) { console.log(`Devvy's engine is not reachable (${e.message}); preview only.`); }
  } else console.log('Devvy is not running on this computer; preview only. Start the desktop app to add the tool to it.');
  const port = Number(flags.port ?? 5199);
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'POST' && u.pathname === '/__devvy/run') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const reply = backend ? await backend.call(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) : { error: 'This tool has no backend.' };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(reply));
    }
    if (u.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(previewPage(m)); }
    if (u.pathname.startsWith('/tool/')) {
      const rel = decodeURIComponent(u.pathname.slice(6));
      const p = path.resolve(root, rel);
      if (!p.startsWith(root + path.sep) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
      const type = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }[path.extname(p)] ?? 'application/octet-stream';
      let body = fs.readFileSync(p);
      if (type === 'text/html') body = Buffer.from(body.toString('utf8').replace(/<head>/i, `<head><script>${DEV_BRIDGE}</script>`));
      res.writeHead(200, { 'Content-Type': type, 'Content-Security-Policy': "default-src 'self' 'unsafe-inline'; connect-src 'none'; frame-ancestors 'self'" });
      return res.end(body);
    }
    res.writeHead(404); res.end();
  });
  server.listen(port, '127.0.0.1', () => console.log(`Preview: http://127.0.0.1:${port}  (Ctrl+C to stop)`));
  const stop = async () => { server.close(); await backend?.stop(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return new Promise(() => {});
}

/** The page side of the bridge for the preview (the app injects its own; see studio/src/usertools/pkg/bridge.ts). */
const DEV_BRIDGE = `(function(){var n=0,w={},h={};addEventListener('message',function(e){var d=e.data;if(!d||d.devvy!==2)return;if(d.id&&w[d.id]){w[d.id](d.error?{error:d.error}:d.result);delete w[d.id];}else if(d.event&&h[d.event])h[d.event].forEach(function(f){f(d.data);});});function call(m,p){return new Promise(function(r){var id=++n;w[id]=r;parent.postMessage({devvy:2,id:id,method:m,params:p||{}},'*');});}
window.devvy={getInputs:function(){return call('getInputs');},run:function(r){return call('run',r);},output:function(o){parent.postMessage({devvy:2,id:++n,method:'output',params:{outputs:o}},'*');},theme:function(){return call('theme');},on:function(ev,f){(h[ev]=h[ev]||[]).push(f);}};})();`;

function previewPage(m) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const fields = [...m.inputs.filter((i) => i.kind !== 'file').map((i) => `<label>${esc(i.label ?? i.id)}<textarea data-input="${esc(i.id)}">${esc(i.sample ?? '')}</textarea></label>`),
    ...m.options.map((o) => o.kind === 'select' ? `<label>${esc(o.label)}<select data-option="${esc(o.id)}">${o.choices.map((c) => `<option ${c.value === o.default ? 'selected' : ''} value="${esc(c.value)}">${esc(c.label ?? c.value)}</option>`).join('')}</select></label>`
      : o.kind === 'toggle' ? `<label><input type="checkbox" data-option="${esc(o.id)}" ${o.default ? 'checked' : ''}> ${esc(o.label)}</label>`
        : `<label>${esc(o.label)}<input data-option="${esc(o.id)}" data-kind="${o.kind}" value="${esc(o.default ?? '')}"></label>`)].join('\n');
  return `<!doctype html><meta charset="utf-8"><title>${esc(m.name)} · devvy-tool dev</title>
<style>body{font:14px system-ui;margin:0;display:flex;height:100vh}aside{width:340px;padding:12px;border-right:1px solid #ddd;overflow:auto}main{flex:1;display:flex;flex-direction:column}label{display:block;margin:8px 0;color:#555}textarea,input,select{display:block;width:100%;box-sizing:border-box;margin-top:4px}textarea{height:90px;font-family:monospace}pre{background:#f6f6f6;padding:8px;white-space:pre-wrap}iframe{flex:1;border:0}</style>
<aside><h3>${esc(m.name)} <small>${esc(m.version)}</small></h3><p>Preview of the ${m.frontend.type} frontend with the ${m.backend.type} backend. In Devvy the tool gets the app's own input panel and output.</p>${fields}<button id="run">Run</button><h4>Output</h4><pre id="out"></pre></aside>
<main>${m.frontend.type === 'webapp' ? `<iframe id="app" sandbox="allow-scripts allow-forms" src="/tool/${esc(m.frontend.entry)}"></iframe>` : ''}</main>
<script>
const vals=()=>{const inputs={},options={};document.querySelectorAll('[data-input]').forEach(e=>inputs[e.dataset.input]=e.value);document.querySelectorAll('[data-option]').forEach(e=>options[e.dataset.option]=e.type==='checkbox'?e.checked:e.dataset.kind==='number'||e.dataset.kind==='range'?Number(e.value):e.value);return{inputs,options};};
const run=async(r)=>(await fetch('/__devvy/run',{method:'POST',body:JSON.stringify(r)})).json();
const show=(o)=>{document.getElementById('out').textContent=JSON.stringify(o,null,2);};
document.getElementById('run').onclick=async()=>show(await run(vals()));
addEventListener('message',async(e)=>{const f=document.getElementById('app');if(!f||e.source!==f.contentWindow)return;const d=e.data;if(!d||d.devvy!==2)return;
const reply=(result)=>f.contentWindow.postMessage({devvy:2,id:d.id,result},'*');
if(d.method==='getInputs')reply(vals());else if(d.method==='theme')reply({mode:'light',tokens:{}});else if(d.method==='run')reply(await run({inputs:d.params.inputs||{},options:d.params.options||{}}));else if(d.method==='output')show({outputs:d.params.outputs});});
</script>`;
}

function cmdKeygen(kid) {
  if (!kid || !/^[A-Za-z0-9_.-]{1,64}$/.test(kid)) throw new UsageError('Give a key id, such as acme-1.');
  const { publicKey, privateKey } = generateKeypair();
  console.log(`Public key (add it in Devvy: Settings > Tool packs > Add company pack key):\n  ${kid}:${publicKey}\n\nPrivate key (keep it secret: a CI secret, or the hosted catalog's environment):\n  DEVVY_CATALOG_KEY_ID=${kid}\n  DEVVY_CATALOG_PRIVATE_KEY=${privateKey}`);
}

function cmdCatalog(sub, file, flags) {
  if (sub !== 'verify' || !file) throw new UsageError('Usage: devvy-tool catalog verify <catalog.json> --key kid:publicKey');
  const [kid, pub] = String(flags.key ?? '').split(':');
  const body = verifyCatalog(JSON.parse(fs.readFileSync(file, 'utf8')), { [kid]: pub });
  console.log(`✓ ${body.name} (${body.tools.length} tools, updated ${body.updated}), signed by ${body.kid}`);
  for (const t of body.tools) console.log(`  ${t.id} ${t.version}  ${t.sha256.slice(0, 12)}…  ${t.url}`);
}

export async function main(argv = process.argv.slice(2)) {
  const { pos, flags } = parseArgs(argv);
  const [cmd, ...rest] = pos;
  try {
    switch (cmd) {
      case 'init': cmdInit(rest[0], rest[1]); return 0;
      case 'new': return cmdNew(rest[0], flags);
      case 'build': return await cmdBuild(rest[0], flags);
      case 'doctor': return cmdDoctor(rest[0], flags);
      case 'validate': return cmdValidate(rest[0]);
      case 'test': return await cmdTest(rest[0]);
      case 'dev': return await cmdDev(rest[0], flags);
      case 'pack': { const r = packTool(toolRoot(rest[0]), path.resolve(flags.out ?? path.join(toolRoot(rest[0]), 'dist'))); console.log(`${r.file}\nsha256 ${r.sha256}`); return 0; }
      case 'publish': return await cmdPublish(rest[0], flags);
      case 'keygen': cmdKeygen(rest[0]); return 0;
      case 'catalog': cmdCatalog(rest[0], rest[1], flags); return 0;
      default:
        console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].split('\n').slice(2).map((l) => l.replace(/^ \* ?/, '')).join('\n'));
        return cmd ? 2 : 0;
    }
  } catch (e) {
    const plain = e instanceof UsageError || e instanceof ConventionError;
    console.error(plain ? e.message : `devvy-tool: ${e.message}`);
    return e instanceof UsageError ? 2 : 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { if (typeof code === 'number') process.exitCode = code; });
}
