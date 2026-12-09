/**
 * Convention over configuration: a tool is a folder, and devvy-tool works out the rest.
 *
 *   tools/<id>/
 *     tool.json            { "name": "...", "description": "..." }: everything else is inferred
 *     backend/             the program, in any language; its stack is detected from its files
 *     frontend/            optional: index.html (a web app), form.json (form overrides), run.js (no server)
 *     tests/*.json         optional: { "inputs", "options", "expect" } cases
 *
 * `devvy-tool build` builds the backend with the stack's usual tools, writes the full manifest to
 * .devvy/devvy-tool.json (never touching the author's file), validates it, runs the contract tests
 * and packs the tool. A tool.json or devvy-tool.json that says "manifestVersion": 2 is a full manifest
 * and is used as it is (backward compatible). Docs: docs/guide/onboard-a-tool.md.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MANIFEST_FILE, validateManifest } from './manifest.mjs';
import { writeZip } from './zip.mjs';
import { versionFrom } from './runtimes.mjs';

export const CONFIG_FILES = ['tool.json', MANIFEST_FILE];
export const OUT = '.devvy';
export const STACKS = ['python', 'node', 'java', 'rust', 'go', 'container', 'command', 'script'];
/** tool.json keys that are not manifest fields: how to build, not what the tool is. */
export const CONVENTION_KEYS = ['stack', 'build'];
const MANIFEST_KEYS = ['$schema', '$comment', 'format', 'manifestVersion', 'id', 'name', 'version', 'description', 'category', 'icon', 'keywords',
  'owner', 'audiences', 'access', 'homepage', 'repository', 'license', 'inputs', 'options', 'outputs', 'bulk', 'frontend', 'backend', 'runtimes', 'tests'];
const SDK_FILES = new Set(['devvy.py', 'devvy.mjs', 'DevvyTool.java', 'devvy.rs', 'devvy.go']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'target', 'build', '.gradle', '_deps', OUT, '.devvy-tool', '.idea', '.vscode']);
const WIN = process.platform === 'win32';
const EXE = WIN ? '.exe' : '';

const exists = (p) => fs.existsSync(p);
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const posix = (p) => p.split(path.sep).join('/');

export class ConventionError extends Error {}

/** "word-count" or "wordCount" -> "Word count". */
export function humanize(id) {
  const s = String(id).replace(/[-_]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : String(id);
}

/** A folder name as a tool id: lower case, letters, digits and -. */
export function slug(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
}

/** "1.2" or "v1.2.3-beta" as semver ("1.2.0", "1.2.3-beta"), or null. */
export function normalizeVersion(v) {
  const m = String(v ?? '').trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?([-+][0-9A-Za-z.+-]+)?$/);
  return m ? `${m[1]}.${m[2] ?? 0}.${m[3] ?? 0}${m[4] ?? ''}` : null;
}

/**
 * The tool's own file: { file, data, full } where full means a complete manifest (manifestVersion 2,
 * or a Tool Builder export with "format"), never inferred. A full file wins over a minimal one (a
 * package holds the author's tool.json and the generated devvy-tool.json).
 */
export function readConfig(dir) {
  const found = [];
  for (const name of CONFIG_FILES) {
    const p = path.join(dir, name);
    if (!isFile(p)) continue;
    let data;
    try { data = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { throw new ConventionError(`${posix(path.relative(process.cwd(), p) || p)} is not valid JSON: ${e.message}`); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ConventionError(`${name} must be a JSON object such as { "name": "My tool" }.`);
    found.push({ file: name, data, full: data.manifestVersion !== undefined || data.format !== undefined });
  }
  return found.find((c) => c.full) ?? found[0] ?? null;
}

export const isToolFolder = (dir) => CONFIG_FILES.some((f) => isFile(path.join(dir, f)));

/**
 * The tool folders under root: root itself when it is one, else its sub-folders that are (and the
 * older layout's tool/ folder). Sorted by folder name.
 */
export function discover(root) {
  const r = path.resolve(root);
  if (!isDir(r)) throw new ConventionError(`${root} is not a folder.`);
  if (isToolFolder(r)) return [r];
  const out = [];
  for (const e of fs.readdirSync(r, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory() || e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
    if (isToolFolder(path.join(r, e.name))) out.push(path.join(r, e.name));
  }
  return out;
}

/** Where to look when no root is given: ./tools when it holds tools, else the current folder. */
export function defaultRoot(cwd = process.cwd()) {
  const t = path.join(cwd, 'tools');
  return isDir(t) && discover(t).length ? t : cwd;
}

/** Files under dir (relative, "/"), skipping build and dependency folders, at most `max`. */
function sources(dir, max = 400) {
  const out = [];
  const walk = (rel, depth) => {
    if (depth > 6 || out.length >= max) return;
    let entries = [];
    try { entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(r, depth + 1); } else if (e.isFile()) out.push(r);
    }
  };
  walk('', 0);
  return out;
}

const BACKEND_MARKERS = ['run', 'Dockerfile', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'package.json', 'pyproject.toml', 'requirements.txt', 'main.py'];

/** The folder that holds the backend: backend/, or the tool folder itself when its program is there. */
function backendDirOf(dir) {
  if (isDir(path.join(dir, 'backend'))) return 'backend';
  if (BACKEND_MARKERS.some((f) => isFile(path.join(dir, f))) || fs.readdirSync(dir).some((f) => /\.(py|java|go|rs|mjs|cjs|js|ts)$/.test(f) && f !== 'run.js')) return '.';
  return null;
}

const joinRel = (a, b) => (a === '.' || !a ? b : `${a}/${b}`);
const PORT_RE = /(?:process\.env(?:\.|\[\s*['"])|getenv\(\s*['"]|environ(?:\.get)?\s*[[(]\s*['"]|env::var\(\s*"|var\(\s*")(?:DEVVY_)?PORT\b/i;
const SDK_RE = { python: /^\s*(?:import\s+devvy\b|from\s+devvy\s+import)/m, node: /from\s+['"]\.\/devvy(?:\.mjs)?['"]|require\(\s*['"]\.\/devvy/, java: /\bDevvyTool\s*\.\s*run\s*\(/, rust: /\bmod\s+devvy\s*;/, go: /\bdevvy\.Run\s*\(/ };

/** The stack from the files: an executable run file, a Dockerfile, then each language's project file, then loose sources. */
export function detectStack(dir, bd, files) {
  const has = (f) => isFile(path.join(dir, bd, f));
  const any = (re) => files.some((f) => re.test(f) && !SDK_FILES.has(path.basename(f)));
  if (has('run') || has('run.cmd') || has('run.bat')) return { stack: 'command', why: `${joinRel(bd, 'run')} (a program of its own)` };
  if (has('Dockerfile')) return { stack: 'container', why: `${joinRel(bd, 'Dockerfile')}` };
  if (has('Cargo.toml')) return { stack: 'rust', why: `${joinRel(bd, 'Cargo.toml')}` };
  if (has('go.mod') || (bd !== '.' && isFile(path.join(dir, 'go.mod')) && any(/\.go$/))) return { stack: 'go', why: has('go.mod') ? joinRel(bd, 'go.mod') : 'go.mod' };
  for (const f of ['pom.xml', 'build.gradle', 'build.gradle.kts']) if (has(f)) return { stack: 'java', why: joinRel(bd, f) };
  if (has('package.json')) return { stack: 'node', why: joinRel(bd, 'package.json') };
  for (const f of ['pyproject.toml', 'requirements.txt', 'main.py']) if (has(f)) return { stack: 'python', why: joinRel(bd, f) };
  if (any(/\.java$/)) return { stack: 'java', why: 'Java sources' };
  if (any(/\.go$/)) return { stack: 'go', why: 'Go sources' };
  if (any(/\.rs$/)) return { stack: 'rust', why: 'Rust sources (add a Cargo.toml)' };
  if (any(/\.(mjs|cjs|js|ts)$/)) return { stack: 'node', why: 'JavaScript sources' };
  if (any(/\.py$/)) return { stack: 'python', why: 'Python sources' };
  return null;
}

function firstFile(dir, bd, names, files, re, exclude = SDK_FILES) {
  for (const n of names) if (isFile(path.join(dir, bd, n))) return n;
  const cands = files.filter((f) => !f.includes('/') && re.test(f) && !exclude.has(f));
  return cands.length === 1 ? cands[0] : null;
}

/** The [[bin]] or [package] name of a Cargo.toml. */
export function cargoBinName(text) {
  const bin = text.match(/\[\[bin\]\][^[]*?name\s*=\s*"([^"]+)"/);
  if (bin) return bin[1];
  const pkg = text.match(/\[package\][^[]*?name\s*=\s*"([^"]+)"/);
  return pkg ? pkg[1] : null;
}

function tomlValue(text, section, key) {
  const s = text.match(new RegExp(`\\[${section.replace(/[.[\]]/g, '\\$&')}\\]([\\s\\S]*?)(?:\\n\\[|$)`));
  return s?.[1].match(new RegExp(`^\\s*${key}\\s*=\\s*"([^"]+)"`, 'm'))?.[1] ?? null;
}

/** The project version from the backend's own package file, or null. */
export function packageVersion(dir, bd) {
  const at = (f) => path.join(dir, bd ?? '.', f);
  if (isFile(at('package.json'))) { try { const v = JSON.parse(readText(at('package.json'))).version; if (v) return { version: v, source: joinRel(bd, 'package.json') }; } catch { /* not JSON */ } }
  if (isFile(at('Cargo.toml'))) { const v = tomlValue(readText(at('Cargo.toml')), 'package', 'version'); if (v) return { version: v, source: joinRel(bd, 'Cargo.toml') }; }
  if (isFile(at('pyproject.toml'))) { const t = readText(at('pyproject.toml')); const v = tomlValue(t, 'project', 'version') ?? tomlValue(t, 'tool.poetry', 'version'); if (v) return { version: v, source: joinRel(bd, 'pyproject.toml') }; }
  if (isFile(at('pom.xml'))) {
    const t = readText(at('pom.xml')).replace(/<parent>[\s\S]*?<\/parent>/, '').replace(/<dependencies>[\s\S]*?<\/dependencies>/g, '').replace(/<build>[\s\S]*?<\/build>/, '');
    const v = t.match(/<version>\s*([^<\s]+)\s*<\/version>/)?.[1];
    if (v) return { version: v, source: joinRel(bd, 'pom.xml') };
  }
  for (const g of ['build.gradle', 'build.gradle.kts']) if (isFile(at(g))) { const v = readText(at(g)).match(/^\s*version\s*=\s*["']([^"']+)["']/m)?.[1]; if (v) return { version: v, source: joinRel(bd, g) }; }
  return null;
}

/** A release tag on the current commit: <id>-v1.2.3, <id>@1.2.3 or <id>/v1.2.3 first, then v1.2.3. */
export function gitTagVersion(dir, id) {
  const r = spawnSync('git', ['-C', dir, 'tag', '--points-at', 'HEAD'], { encoding: 'utf8', timeout: 10000 });
  if (r.status !== 0 || !r.stdout) return null;
  const tags = r.stdout.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  for (const t of tags) { const m = t.match(new RegExp(`^${id.replace(/[-]/g, '\\-')}(?:-|@|/)(v?\\d.*)$`)); if (m && normalizeVersion(m[1])) return { version: normalizeVersion(m[1]), source: `git tag ${t}` }; }
  for (const t of tags) if (/^v?\d+\.\d+/.test(t) && normalizeVersion(t)) return { version: normalizeVersion(t), source: `git tag ${t}` };
  return null;
}

/** The tests in tests/*.json as contract cases: a single case, a list of cases, or { cases }. */
export function readCases(dir) {
  const td = path.join(dir, 'tests');
  if (!isDir(td)) return { cases: [], files: [] };
  const files = fs.readdirSync(td).filter((f) => f.endsWith('.json')).sort();
  const cases = [];
  for (const f of files) {
    let data;
    try { data = JSON.parse(readText(path.join(td, f))); } catch (e) { throw new ConventionError(`tests/${f} is not valid JSON: ${e.message}`); }
    const list = Array.isArray(data) ? data : Array.isArray(data?.cases) ? data.cases : [data];
    list.forEach((c, i) => {
      if (!c || typeof c !== 'object') throw new ConventionError(`tests/${f}: a case must be an object { "inputs", "options", "expect" }.`);
      const name = c.name ?? (list.length > 1 ? `${f.replace(/\.json$/, '')} #${i + 1}` : f.replace(/\.json$/, ''));
      cases.push({ ...c, name, expect: normalizeExpect(c.expect) });
    });
  }
  return { cases, files: files.map((f) => `tests/${f}`) };
}

/** "text" is the output "result"; an object without outputs/files/error is the outputs. */
export function normalizeExpect(e) {
  if (e === undefined) return {};
  if (typeof e === 'string') return { outputs: { result: e } };
  if (e && typeof e === 'object' && !Array.isArray(e)) {
    if (['outputs', 'files', 'error'].some((k) => k in e)) return e;
    return { outputs: e };
  }
  return { outputs: { result: typeof e === 'number' || typeof e === 'boolean' ? JSON.stringify(e) : JSON.stringify(e, null, 2) } };
}

/** Inputs, options and outputs from the test cases, for what tool.json and form.json leave out. */
export function inferIO(cases) {
  const inputs = new Map(), options = new Map(), outputs = new Map();
  for (const c of cases) {
    for (const [k, v] of Object.entries(c.inputs ?? {})) {
      if (!inputs.has(k)) inputs.set(k, { id: k, label: humanize(k), kind: typeof v === 'string' && v.includes('\n') ? 'code' : 'text', ...(typeof v === 'string' ? { sample: v } : {}) });
    }
    for (const [k, v] of Object.entries(c.files ?? {})) {
      const first = [v].flat()[0];
      const ext = typeof first === 'string' ? path.extname(first) : '';
      if (!inputs.has(k) || inputs.get(k).kind !== 'file') inputs.set(k, { id: k, label: humanize(k), kind: 'file', ...(ext ? { accept: ext } : {}), ...([v].flat().length > 1 ? { multiple: true } : {}) });
    }
    for (const [k, v] of Object.entries(c.options ?? {})) {
      if (options.has(k) || v === null || v === undefined) continue;
      const kind = typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'toggle' : 'text';
      options.set(k, { id: k, label: humanize(k), kind, default: kind === 'text' ? String(v) : v });
    }
    for (const [k, v] of Object.entries(c.expect?.outputs ?? {})) {
      if (outputs.has(k)) continue;
      const kind = typeof v === 'string' ? 'text'
        : v && typeof v === 'object' && Array.isArray(v.columns) && Array.isArray(v.rows) ? 'table'
          : v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => x === null || typeof x !== 'object') ? 'kv' : 'json';
      outputs.set(k, { id: k, label: humanize(k), kind });
    }
  }
  return { inputs: [...inputs.values()], options: [...options.values()], outputs: [...outputs.values()] };
}

/** Each build tool or runtime a step needs: the command to look for and how to install it. */
export const TOOLS = {
  python3: { probe: [WIN ? 'python' : 'python3', '--version'], hint: 'Install Python 3 from python.org.', setup: 'python' },
  pip: { probe: [WIN ? 'python' : 'python3', '-m', 'pip', '--version'], hint: 'Install pip (python3 -m ensurepip, or your package manager\'s python3-pip).', setup: 'python' },
  node: { probe: ['node', '--version'], hint: 'Install Node.js 18 or later from nodejs.org.', setup: 'node' },
  npm: { probe: ['npm', '--version'], hint: 'npm comes with Node.js (nodejs.org).', setup: 'node' },
  java: { probe: ['java', '-version'], hint: 'Install a JDK 17 or later, for example from adoptium.net.', setup: 'java' },
  javac: { probe: ['javac', '-version'], hint: 'Install a JDK 17 or later (not only a JRE), for example from adoptium.net.', setup: 'java' },
  mvn: { probe: ['mvn', '-v'], hint: 'Install Maven from maven.apache.org (or add the Maven wrapper, mvnw).', setup: 'java' },
  gradle: { probe: ['gradle', '--version'], hint: 'Install Gradle from gradle.org (or add the Gradle wrapper, gradlew).', setup: 'java' },
  cargo: { probe: ['cargo', '--version'], hint: 'Install Rust with rustup (rustup.rs).', setup: 'rust' },
  go: { probe: ['go', 'version'], hint: 'Install Go from go.dev.', setup: 'go' },
  docker: { probe: ['docker', '--version'], hint: 'Install Docker and start it.', setup: 'docker' },
};
const probes = new Map();
/** Whether a build tool is on this computer: { ok, version } (cached). */
export function probeTool(name) {
  if (probes.has(name)) return probes.get(name);
  const [cmd, ...args] = TOOLS[name].probe;
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20000, shell: WIN });
  const text = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  const res = { ok: r.status === 0 && !r.error, version: versionFrom(text.replace(/^Picked up .*$/gm, '')) };
  probes.set(name, res);
  return res;
}

/**
 * What devvy-tool will do with a tool folder, without doing it: the stack and why, the build steps,
 * how the backend runs, the frontend, the tests and the manifest it generates.
 * Returns { dir, id, config, full, stack, why, mode, modeWhy, steps, needs, include, exclude, artifacts, manifest, notes, cases }.
 */
export function plan(dir) {
  const root = path.resolve(dir);
  const cfg = readConfig(root);
  if (!cfg) throw new ConventionError(`${root} has no tool.json or ${MANIFEST_FILE}.`);
  const notes = [];
  if (cfg.full) return { dir: root, id: cfg.data.id, config: cfg, full: true, stack: 'manifest', why: `${cfg.file} is a full manifest (manifestVersion 2)`, steps: [], needs: [], include: [], exclude: [], artifacts: [], notes, cases: [] };
  const c = cfg.data;
  const unknownKeys = Object.keys(c).filter((k) => !MANIFEST_KEYS.includes(k) && !CONVENTION_KEYS.includes(k));
  if (unknownKeys.length) throw new ConventionError(`${cfg.file}: ${unknownKeys.map((k) => `"${k}"`).join(', ')} ${unknownKeys.length > 1 ? 'are' : 'is'} not a field (check the spelling; see docs/guide/onboard-a-tool.md).`);
  const id = c.id ?? slug(path.basename(root));
  const files = sources(root);
  const bd = backendDirOf(root);
  const bfiles = bd ? sources(path.join(root, bd)) : [];
  const given = c.backend && typeof c.backend === 'object' ? c.backend : null;
  const complete = !!given && ['command', 'start', 'url', 'image', 'script'].some((k) => k in given);

  let det = c.stack ? { stack: c.stack, why: `"stack" in ${cfg.file}` } : bd ? detectStack(root, bd, bfiles) : null;
  if (c.stack && !STACKS.includes(c.stack)) throw new ConventionError(`${cfg.file}: "stack" must be one of ${STACKS.join(', ')}.`);
  if (!det && isFile(path.join(root, 'frontend', 'run.js'))) det = { stack: 'script', why: 'frontend/run.js' };
  if (!det && !complete) {
    if (isFile(path.join(root, 'frontend', 'index.html'))) det = { stack: 'script', why: 'a web app with no backend', noScript: true };
    else throw new ConventionError(`${posix(path.relative(process.cwd(), root)) || '.'}: no backend found. Add backend/ with your program (main.py, Main.java, Cargo.toml, main.mjs, go.mod, a Dockerfile or an executable run file), or frontend/run.js for a tool with no server.`);
  }
  const stack = det?.stack ?? 'manifest';
  const b = bd ?? '.';
  const at = (f) => joinRel(b, f);
  const steps = [], needs = new Set(), include = [], exclude = [], artifacts = [];
  let argv = null, argvWin = null, env = {}, usesSdk = false, runtimes = [], entry = null, startTimeout;
  const read = (f) => readText(path.join(root, b, f));
  const sh = (label, cmd, args, cwd = b, extra = {}) => steps.push({ label, argv: [cmd, ...args], cwd, ...extra });

  switch (stack) {
    case 'python': {
      entry = firstFile(root, b, ['main.py', 'app.py', 'tool.py', '__main__.py', 'server.py'], bfiles, /\.py$/);
      if (!entry) throw new ConventionError(`${at('')}: add main.py (the program Devvy starts).`);
      usesSdk = SDK_RE.python.test(read(entry));
      const py = WIN ? 'python' : 'python3';
      const pip = ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '--no-input', '--upgrade', '--target', '_deps'];
      const pyproject = read('pyproject.toml');
      if (isFile(path.join(root, b, 'requirements.txt'))) { sh('pip install -r requirements.txt into _deps/', py, [...pip, '-r', 'requirements.txt']); needs.add('pip'); }
      else if (/\[project\][\s\S]*?\bdependencies\s*=\s*\[\s*["']/.test(pyproject)) { sh('pip install the pyproject.toml dependencies into _deps/', py, [...pip, '.']); needs.add('pip'); }
      if (steps.length) env = { PYTHONPATH: at('_deps') };
      argv = ['python3', at(entry)]; argvWin = ['python', at(entry)];
      needs.add('python3');
      runtimes = ['python>=3.9'];
      break;
    }
    case 'node': {
      let pkg = null;
      if (isFile(path.join(root, b, 'package.json'))) { try { pkg = JSON.parse(read('package.json')); } catch (e) { throw new ConventionError(`${at('package.json')} is not valid JSON: ${e.message}`); } }
      const deps = Object.keys(pkg?.dependencies ?? {}).length, devDeps = Object.keys(pkg?.devDependencies ?? {}).length;
      if (deps || devDeps) sh(isFile(path.join(root, b, 'package-lock.json')) ? 'npm ci' : 'npm install', 'npm', isFile(path.join(root, b, 'package-lock.json')) ? ['ci', '--no-audit', '--no-fund', '--loglevel=error'] : ['install', '--no-audit', '--no-fund', '--loglevel=error'], b, { shell: WIN });
      if (pkg?.scripts?.build) sh('npm run build', 'npm', ['run', 'build', '--silent'], b, { shell: WIN });
      if (deps && devDeps) sh('npm prune --omit=dev (ship only what the tool needs)', 'npm', ['prune', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error'], b, { shell: WIN });
      if (steps.length) needs.add('npm');
      if (deps) include.push(at('node_modules'));
      const main = typeof pkg?.main === 'string' ? pkg.main.replace(/^\.\//, '') : null;
      entry = main ?? firstFile(root, b, ['main.mjs', 'main.js', 'index.mjs', 'index.js', 'main.cjs', 'index.cjs', 'main.ts', 'index.ts', 'server.mjs', 'server.js'], bfiles, /\.(mjs|cjs|js|ts)$/);
      if (!entry) throw new ConventionError(`${at('')}: add main.mjs (or set "main" in package.json).`);
      const top = entry.split('/')[0];
      if (entry.includes('/') && SKIP_DIRS.has(top)) include.push(at(top));
      usesSdk = SDK_RE.node.test(read(entry));
      const ts = /\.ts$/.test(entry);
      argv = ts ? ['node', '--experimental-strip-types', at(entry)] : ['node', at(entry)];
      runtimes = [ts ? 'node>=22.6' : 'node>=18'];
      needs.add('node');
      break;
    }
    case 'java': {
      const jar = `${OUT}/tool.jar`;
      const maven = ['pom.xml'].find((f) => isFile(path.join(root, b, f)));
      const gradle = ['build.gradle', 'build.gradle.kts'].find((f) => isFile(path.join(root, b, f)));
      if (maven) {
        const wrapper = isFile(path.join(root, b, WIN ? 'mvnw.cmd' : 'mvnw'));
        sh('mvn package', wrapper ? (WIN ? 'mvnw.cmd' : './mvnw') : 'mvn', ['-q', '-B', '-DskipTests', 'package'], b, { shell: WIN });
        if (!wrapper) needs.add('mvn');
        steps.push({ label: `copy the jar to ${jar}`, fn: () => copyJar(path.join(root, b, 'target'), path.join(root, jar)) });
      } else if (gradle) {
        const wrapper = isFile(path.join(root, b, WIN ? 'gradlew.bat' : 'gradlew'));
        sh('gradle build', wrapper ? (WIN ? 'gradlew.bat' : './gradlew') : 'gradle', ['-q', 'build', '-x', 'test'], b, { shell: WIN });
        if (!wrapper) needs.add('gradle');
        exclude.push(at('build'), at('.gradle'));
        steps.push({ label: `copy the jar to ${jar}`, fn: () => copyJar(path.join(root, b, 'build', 'libs'), path.join(root, jar)) });
      } else {
        const javaFiles = bfiles.filter((f) => f.endsWith('.java') && !f.startsWith('src/test/'));
        const mainFile = javaFiles.find((f) => path.basename(f) === 'Main.java' && /static\s+void\s+main\s*\(/.test(read(f))) ?? javaFiles.find((f) => /static\s+void\s+main\s*\(/.test(read(f)));
        if (!mainFile) throw new ConventionError(`${at('')}: add Main.java with a main method.`);
        const pkgName = read(mainFile).match(/^\s*package\s+([\w.]+)\s*;/m)?.[1];
        const mainClass = `${pkgName ? `${pkgName}.` : ''}${path.basename(mainFile, '.java')}`;
        entry = mainFile;
        steps.push({ label: `javac --release 17 and jar ${javaFiles.length} file(s) into ${jar} (main class ${mainClass})`, fn: () => javacJar(path.join(root, b), javaFiles, mainClass, path.join(root, jar)) });
        needs.add('javac');
      }
      usesSdk = bfiles.some((f) => f.endsWith('.java') && !SDK_FILES.has(path.basename(f)) && SDK_RE.java.test(read(f)));
      artifacts.push(jar);
      argv = ['java', '-jar', jar];
      runtimes = ['java>=17'];
      needs.add('java');
      startTimeout = 60;
      break;
    }
    case 'rust': {
      const cargo = read('Cargo.toml');
      if (!cargo) throw new ConventionError(`${at('')}: add Cargo.toml.`);
      const bin = cargoBinName(cargo) ?? id;
      const target = process.env.CARGO_TARGET_DIR ? path.resolve(process.env.CARGO_TARGET_DIR) : path.join(root, b, 'target');
      const out = `${OUT}/bin/${id}${EXE}`;
      sh('cargo build --release', 'cargo', ['build', '--release', '--quiet'], b, { env: { CARGO_PROFILE_RELEASE_STRIP: 'symbols' } });
      steps.push({ label: `copy target/release/${bin}${EXE} to ${out}`, fn: () => copyExe(path.join(target, 'release', `${bin}${EXE}`), path.join(root, out)) });
      usesSdk = bfiles.some((f) => f.endsWith('.rs') && SDK_RE.rust.test(read(f)));
      entry = 'src/main.rs';
      artifacts.push(out);
      argv = [out];
      needs.add('cargo');
      exclude.push(at('target'));
      break;
    }
    case 'go': {
      const out = `${OUT}/bin/${id}${EXE}`;
      const modDir = isFile(path.join(root, b, 'go.mod')) ? b : isFile(path.join(root, 'go.mod')) ? '.' : null;
      const pkgPath = modDir === null ? null : modDir === b ? '.' : `./${b}`;
      const goFiles = bfiles.filter((f) => f.endsWith('.go') && !f.includes('/') && !f.endsWith('_test.go'));
      sh('go build', 'go', ['build', '-trimpath', '-ldflags=-s -w', '-o', path.join(root, out), ...(pkgPath ? [pkgPath] : goFiles)], modDir ?? b, { env: { CGO_ENABLED: '0' } });
      steps.push({ label: `make ${out} executable`, fn: () => { if (!WIN) fs.chmodSync(path.join(root, out), 0o755); } });
      usesSdk = bfiles.some((f) => f.endsWith('.go') && SDK_RE.go.test(read(f)));
      entry = goFiles.find((f) => f === 'main.go') ?? goFiles[0] ?? null;
      artifacts.push(out);
      argv = [out];
      needs.add('go');
      break;
    }
    case 'container': {
      const df = read('Dockerfile');
      const port = given?.port ?? Number(df.match(/^\s*EXPOSE\s+(\d+)/mi)?.[1] ?? 8080);
      if (!given?.image) steps.push({ label: 'docker build', argv: ['docker', 'build', '-q', '-t', '<image>', '.'], cwd: b, image: true });
      needs.add('docker');
      const backend = { type: 'container', image: given?.image ?? null, port, ...(given ? Object.fromEntries(Object.entries(given).filter(([k]) => !['type', 'image', 'port'].includes(k))) : {}) };
      return finish({ root, cfg, c, id, stack, why: det.why, mode: 'container', modeWhy: 'a container serves the HTTP contract', backend, steps, needs, include, exclude, artifacts, runtimes, notes, usesSdk: false, bd });
    }
    case 'command': {
      const run = ['run'].find((f) => isFile(path.join(root, b, f)));
      const runWin = ['run.cmd', 'run.bat'].find((f) => isFile(path.join(root, b, f)));
      if (!run && !runWin) throw new ConventionError(`${at('')}: add an executable file named run.`);
      if (run && !WIN) { try { if (!(fs.statSync(path.join(root, b, run)).mode & 0o111)) notes.push(`${at(run)} is not executable: run "chmod +x ${at(run)}" and commit it (git update-index --chmod=+x).`); } catch { /* checked above */ } }
      argv = run ? [at(run)] : null; argvWin = runWin ? [at(runWin)] : null;
      if (!argv) argv = argvWin;
      entry = run ?? runWin;
      break;
    }
    case 'script': break;
    default: break;
  }
  if (Array.isArray(c.build) || typeof c.build === 'string') {
    const custom = typeof c.build === 'string' ? { label: c.build, argv: [c.build], cwd: b, shell: true } : { label: c.build.join(' '), argv: c.build, cwd: b };
    steps.splice(0, steps.length, ...steps.filter((s) => s.fn && stack !== 'java'), custom);
    if (stack === 'java' && !steps.some((s) => s.fn)) notes.push('With a custom "build", put the jar at .devvy/tool.jar yourself.');
  } else if (c.build !== undefined) throw new ConventionError(`${cfg.file}: "build" must be a command line ("make") or a list (["make", "tool"]).`);

  // Command (JSON on stdin) unless the program serves HTTP on $PORT, or tool.json says.
  let mode = 'command', modeWhy = usesSdk ? 'uses the devvy helper: JSON on stdin, JSON on stdout' : 'reads JSON on stdin and prints JSON (the default)';
  if (stack === 'script') { mode = 'none'; modeWhy = det?.noScript ? 'no backend: the web app does everything' : 'frontend/run.js runs in Devvy\'s sandbox'; }
  else if (given?.type) { mode = given.type; modeWhy = `backend.type in ${cfg.file}`; }
  else if (!usesSdk) {
    const hit = bfiles.filter((f) => /\.(py|js|mjs|cjs|ts|java|go|rs|kt|rb|php|sh)$|^run$/.test(f) && !SDK_FILES.has(path.basename(f))).slice(0, 60).find((f) => PORT_RE.test(read(f)));
    if (hit) { mode = 'http'; modeWhy = `listens on $PORT (${at(hit)})`; }
  }
  let backend;
  if (complete) { backend = { ...given }; if (!backend.type) backend.type = 'command' in given ? 'command' : 'start' in given || 'url' in given ? 'http' : 'image' in given ? 'container' : 'none'; mode = backend.type; modeWhy = `backend in ${cfg.file}`; }
  else if (mode === 'none') backend = det?.noScript ? { type: 'none' } : { type: 'none', script: 'frontend/run.js', ...(given ?? {}) };
  else {
    if (!argv) throw new ConventionError(`${posix(path.relative(process.cwd(), root)) || '.'}: could not tell how to start the ${stack} backend; set backend.command in ${cfg.file}.`);
    const extra = Object.fromEntries(Object.entries(given ?? {}).filter(([k]) => k !== 'type'));
    const envAll = { ...env, ...(extra.env ?? {}) };
    if (mode === 'http') backend = { type: 'http', start: argv, ...(argvWin && argvWin.join() !== argv.join() ? { startWindows: argvWin } : {}), ...(startTimeout ? { startTimeoutSeconds: startTimeout } : {}), ...extra, ...(Object.keys(envAll).length ? { env: envAll } : {}) };
    else if (mode === 'command') backend = { type: 'command', command: argv, ...(argvWin && argvWin.join() !== argv.join() ? { commandWindows: argvWin } : {}), ...extra, ...(Object.keys(envAll).length ? { env: envAll } : {}) };
    else throw new ConventionError(`${cfg.file}: backend.type "${mode}" cannot be used with a ${stack} backend; use "command" or "http".`);
  }
  return finish({ root, cfg, c, id, stack, why: det?.why ?? `backend in ${cfg.file}`, mode, modeWhy, backend, steps, needs, include, exclude, artifacts, runtimes, notes, usesSdk, entry, bd });
}

function finish(p) {
  const { root, cfg, c, id } = p;
  const { cases, files: testFiles } = readCases(root);
  const fe = path.join(root, 'frontend');
  let formOverride = {};
  if (isFile(path.join(fe, 'form.json'))) {
    try { formOverride = JSON.parse(readText(path.join(fe, 'form.json'))); } catch (e) { throw new ConventionError(`frontend/form.json is not valid JSON: ${e.message}`); }
    const bad = Object.keys(formOverride).filter((k) => !['inputs', 'options', 'outputs', 'bulk'].includes(k));
    if (bad.length) throw new ConventionError(`frontend/form.json may hold inputs, options, outputs and bulk; not ${bad.join(', ')}.`);
  }
  const inferred = inferIO(cases);
  const pick = (k, fallback) => (c[k] !== undefined ? { value: c[k], from: cfg.file } : formOverride[k] !== undefined ? { value: formOverride[k], from: 'frontend/form.json' } : fallback);
  const inputs = pick('inputs', inferred.inputs.length ? { value: inferred.inputs, from: 'tests' } : { value: [{ id: 'input', label: 'Input', kind: 'text' }], from: 'default (one text input)' });
  const options = pick('options', { value: inferred.options, from: inferred.options.length ? 'tests' : 'none' });
  const outputs = pick('outputs', { value: inferred.outputs, from: inferred.outputs.length ? 'tests' : 'none: whatever the tool returns is shown' });
  const bulk = c.bulk ?? formOverride.bulk;
  const frontend = c.frontend ?? (isFile(path.join(fe, 'index.html')) ? { type: 'webapp', entry: 'frontend/index.html' } : { type: 'form' });
  const version = (() => {
    if (c.version !== undefined) return { version: c.version, source: cfg.file };
    if (process.env.DEVVY_TOOL_VERSION && normalizeVersion(process.env.DEVVY_TOOL_VERSION)) return { version: normalizeVersion(process.env.DEVVY_TOOL_VERSION), source: 'DEVVY_TOOL_VERSION' };
    const tag = gitTagVersion(root, id);
    if (tag) return tag;
    const pv = packageVersion(root, p.bd ?? (isDir(path.join(root, 'backend')) ? 'backend' : '.'));
    if (pv && normalizeVersion(pv.version)) return { version: normalizeVersion(pv.version), source: pv.source };
    return { version: '0.1.0', source: 'default (set "version", tag a release or version your package file)' };
  })();
  if (p.stack === 'container' && !p.backend.image) {
    // Built here, tagged with the tool's version.
    p.backend.image = `devvy-tool/${id}:${version.version}`;
    for (const st of p.steps) if (st.image) { st.argv = ['docker', 'build', '-q', '-t', p.backend.image, '.']; st.label = `docker build -t ${p.backend.image}`; }
    p.notes.push(`The image ${p.backend.image} is built on this computer only. Push it to a registry and set backend.image in ${cfg.file} so other computers can pull it.`);
  }
  const runtimes = c.runtimes ?? p.runtimes;
  const copy = Object.fromEntries(Object.entries(c).filter(([k]) => MANIFEST_KEYS.includes(k) && !['$schema', '$comment', 'manifestVersion', 'format', 'inputs', 'options', 'outputs', 'bulk', 'frontend', 'backend', 'runtimes', 'tests', 'version', 'id', 'name'].includes(k)));
  const manifest = {
    $schema: 'https://thedevvy.com/schemas/devvy-tool-v2.json',
    $comment: `Generated by devvy-tool build from ${cfg.file} and the folder; edit ${cfg.file}, not this file.`,
    manifestVersion: 2, id, name: c.name ?? humanize(id), version: version.version,
    ...copy,
    inputs: inputs.value, options: options.value, outputs: outputs.value, ...(bulk ? { bulk } : {}),
    frontend, backend: p.backend, ...(runtimes?.length ? { runtimes } : {}),
    tests: `${OUT}/tests.json`,
  };
  return {
    dir: root, id, config: cfg, full: false, stack: p.stack, why: p.why, mode: p.mode, modeWhy: p.modeWhy, usesSdk: p.usesSdk, entry: p.entry ?? null,
    steps: p.steps, needs: [...p.needs], include: p.include, exclude: p.exclude, artifacts: p.artifacts, notes: p.notes,
    cases, testFiles, sources: { inputs: inputs.from, options: options.from, outputs: outputs.from, version: version.source, name: c.name ? cfg.file : 'the folder name' },
    manifest,
  };
}

function copyJar(fromDir, to) {
  if (!isDir(fromDir)) throw new Error(`no ${fromDir} after the build`);
  const jars = fs.readdirSync(fromDir).filter((f) => f.endsWith('.jar') && !/^original-|-(sources|javadoc|tests|plain)\.jar$/.test(f))
    .map((f) => ({ f, size: fs.statSync(path.join(fromDir, f)).size })).sort((a, b) => b.size - a.size);
  if (!jars.length) throw new Error(`the build made no jar in ${fromDir}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(fromDir, jars[0].f), to);
}

function copyExe(from, to) {
  if (!isFile(from)) throw new Error(`the build made no ${from}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  if (!WIN) fs.chmodSync(to, 0o755);
}

/** javac the sources into a temporary folder and write a runnable jar (no jar tool needed). */
export function javacJar(srcDir, javaFiles, mainClass, to) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-javac-'));
  try {
    const r = spawnSync('javac', ['--release', '17', '-encoding', 'UTF-8', '-nowarn', '-d', tmp, ...javaFiles], { cwd: srcDir, encoding: 'utf8', shell: false });
    if (r.error) throw new Error(`javac could not start: ${r.error.message}`);
    if (r.status !== 0) throw new Error(`javac failed:\n${(r.stderr || r.stdout).trim().slice(-3000)}`);
    const entries = [{ name: 'META-INF/MANIFEST.MF', data: Buffer.from(`Manifest-Version: 1.0\r\nMain-Class: ${mainClass}\r\nCreated-By: devvy-tool\r\n\r\n`) }];
    const walk = (rel) => {
      for (const e of fs.readdirSync(path.join(tmp, rel), { withFileTypes: true })) {
        const r2 = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(r2); else entries.push({ name: r2, data: fs.readFileSync(path.join(tmp, r2)) });
      }
    };
    walk('');
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, writeZip(entries));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/** Run the plan's build steps. log(line) for progress. Throws with the step's output when one fails. */
export function runSteps(p, { log = () => {} } = {}) {
  fs.mkdirSync(path.join(p.dir, OUT), { recursive: true });
  for (const s of p.steps) {
    log(`build: ${s.label}`);
    if (s.fn) { s.fn(); continue; }
    const [cmd, ...args] = s.argv;
    const r = spawnSync(cmd, args, { cwd: path.join(p.dir, s.cwd ?? '.'), env: { ...process.env, ...(s.env ?? {}) }, encoding: 'utf8', shell: s.shell ?? false, maxBuffer: 64 * 1024 * 1024, timeout: 20 * 60 * 1000 });
    if (r.error) throw new Error(`${s.label}: could not start ${cmd} (${r.error.code === 'ENOENT' ? `${cmd} is not installed` : r.error.message}).`);
    if (r.status !== 0) throw new Error(`${s.label} failed (exit ${r.status}):\n${`${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim().slice(-4000)}`);
  }
}

/** Write .devvy/devvy-tool.json, .devvy/tests.json and .devvy/build.json for a planned tool. */
export function writeOutputs(p) {
  const out = path.join(p.dir, OUT);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, MANIFEST_FILE), `${JSON.stringify(p.manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(out, 'tests.json'), `${JSON.stringify({ $comment: 'Generated by devvy-tool build from tests/*.json.', cases: p.cases }, null, 2)}\n`);
  fs.writeFileSync(path.join(out, 'build.json'), `${JSON.stringify({ stack: p.stack, mode: p.mode, from: p.config.file, include: p.include, exclude: p.exclude, built: new Date().toISOString() }, null, 2)}\n`);
  fs.writeFileSync(path.join(out, '.gitignore'), '*\n');
}

/** Validate the generated manifest; `files` is the folder's file list (the build's outputs included). */
export function validatePlanned(p, files) {
  const set = new Set(files);
  for (const a of p.artifacts) set.add(a);
  set.add(`${OUT}/tests.json`);
  return validateManifest(p.manifest, { files: set });
}
