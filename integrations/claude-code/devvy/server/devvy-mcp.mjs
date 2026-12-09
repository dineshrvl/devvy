#!/usr/bin/env node
/**
 * Devvy's tools for Claude: the launcher that the Claude Desktop extension (devvy.mcpb,
 * integrations/claude-desktop) and the Claude Code plugin (this folder) start as their MCP server.
 *
 * It finds an installed Devvy engine and runs it as `devvy-engine --mcp-stdio` (backend/mcp_bridge.py),
 * which serves Devvy's tools over MCP's stdio transport. When no engine is installed it downloads
 * the one for this computer from the release list, checks its sha256 and unpacks it into Devvy's
 * data folder, in the layout the VS Code extension uses, so they share it. While it downloads, it
 * answers MCP itself: progress and errors go to the client as MCP log messages and through the
 * devvy_setup_status tool, and once the engine is ready the client is told the tool list changed.
 *
 * Where it looks for an engine, in order (docs/engine.md):
 *   1. DEVVY_ENGINE_BIN.
 *   2. <data dir>/engine/current.json, or the newest <data dir>/engine/<version>+<sha12>/ (installed
 *      by this launcher; the VS Code extension's own copies use the same layout in its storage).
 *   3. The engine named in <data dir>/mcp/devvy-mcp[.cmd], the launcher VS Code's
 *      "Devvy: Connect AI Assistants…" writes.
 *   4. The VS Code extension's storage (Code, Insiders, VSCodium, Cursor, Windsurf):
 *      <user dir>/User/globalStorage/devvy.devvy/engine/…
 *   5. The desktop app's copy: <data dir>/engine/devvy-engine/…, and the one inside the installed app.
 *   6. Otherwise it downloads one (DEVVY_AUTO_INSTALL=false turns that off).
 *
 * Settings, from the extension's or the plugin's own settings (environment variables):
 *   DEVVY_ALLOW_WEB_REQUESTS  "true": devvy_http_request and devvy_run_request (send requests)
 *   DEVVY_ALLOW_WORKFLOWS     "true": devvy_run_workflow (workflow steps may run code)
 *     Sent to the engine as DEVVY_AI_ALLOW (mcp_bridge.py). When neither is set, the engine uses the
 *     choice made in Devvy's own settings (ai-tools.json "allow").
 *   DEVVY_ALLOW_MOCK_CHANGES  "true": create, change and delete mock APIs (the "mocks" area)
 *   DEVVY_ALLOW_DATA_CHANGES  "true": change saved requests, variables, collections, workflows and
 *     My tools. Sent as DEVVY_AI_WRITE; when neither is set, ai-tools.json "write" applies.
 *   DEVVY_AUTO_INSTALL  "false": never download; say how to install Devvy instead.
 *   DEVVY_RELEASE_MANIFEST  the release list (default https://thedevvy.com/releases/engine.json).
 *   DEVVY_DATA_DIR  Devvy's data folder (default: the platform's, as below).
 *
 * Node.js 18 or later, standard library only: no packages to install. No key or other secret is in
 * this file; the engine's key is read from engine.json at run time by the engine itself.
 */
import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const LAUNCHER_VERSION = '1.0.0';
export const DEFAULT_MANIFEST_URL = 'https://thedevvy.com/releases/engine.json';
export const EXTENSION_ID = 'devvy.devvy';
/** Settings that turn on opt-in tools (DEVVY_AI_ALLOW), and areas of the user's data AI may change (DEVVY_AI_WRITE). */
export const OPT_IN = { DEVVY_ALLOW_WEB_REQUESTS: ['devvy_http_request', 'devvy_run_request'], DEVVY_ALLOW_WORKFLOWS: ['devvy_run_workflow', 'devvy_run_my_tool'] };
export const WRITE = { DEVVY_ALLOW_MOCK_CHANGES: ['mocks'], DEVVY_ALLOW_DATA_CHANGES: ['collections', 'requests', 'variables', 'workflows', 'my_tools'] };
const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SETUP_TOOL = 'devvy_setup_status';
const VERSION_RE = /^\d+(\.\d+){0,3}([-+][0-9A-Za-z.-]+)?$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const log = (msg) => process.stderr.write(`devvy-mcp: ${msg}\n`);

// ---------------------------------------------------------------- where things are

/** Devvy's data folder: the same rules as backend/engine.py data_dir() and the extension's dataDir(). */
export function dataDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.DEVVY_DATA_DIR) return env.DEVVY_DATA_DIR;
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Devvy Studio');
  if (platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Devvy Studio');
  return path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'devvy-studio');
}

/** The release platform for this computer, or undefined when there is no engine for it. */
export function platformKey(platform = process.platform, arch = process.arch) {
  if (platform === 'win32') return arch === 'x64' || arch === 'arm64' ? 'windows-x64' : undefined; // arm64 Windows runs x64 code
  if (platform === 'darwin') return arch === 'arm64' ? 'macos-arm64' : arch === 'x64' ? 'macos-x64' : undefined;
  if (platform === 'linux') return arch === 'x64' ? 'linux-x64' : undefined;
  return undefined;
}

export const binaryName = (platform = process.platform) => (platform === 'win32' ? 'devvy-engine.exe' : 'devvy-engine');

/** Compare dotted versions numerically ("2.10.0" > "2.9.1"). */
export function compareVersions(a, b) {
  const pa = a.split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** `<version>+<first 12 of sha256>`: one folder per build (extension/src/engineUtil.ts). */
export const installDirName = (version, sha256) => `${version}+${sha256.slice(0, 12).toLowerCase()}`;

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

export function readRecord(root, which = 'current') {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root, 'engine', `${which}.json`), 'utf8'));
    if (typeof j?.dir === 'string' && VERSION_RE.test(j.dir) && typeof j.version === 'string' && /^[0-9a-f]{64}$/.test(j.sha256)) return j;
  } catch { /* none */ }
  return undefined;
}

export function writeRecord(root, which, rec) {
  const p = path.join(root, 'engine', `${which}.json`);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(rec));
  fs.renameSync(tmp, p);
}

/** An engine installed under <root>/engine in the extension's layout: current.json, else the newest folder. */
export function installedIn(root, platform = process.platform) {
  const bin = (dir) => path.join(root, 'engine', dir, 'devvy-engine', binaryName(platform));
  const rec = readRecord(root, 'current');
  if (rec && isFile(bin(rec.dir))) return { bin: bin(rec.dir), version: rec.version, dir: rec.dir, sha256: rec.sha256 };
  let dirs;
  try { dirs = fs.readdirSync(path.join(root, 'engine')).filter((d) => VERSION_RE.test(d)); } catch { return undefined; }
  dirs.sort(compareVersions).reverse();
  for (const dir of dirs) if (isFile(bin(dir))) return { bin: bin(dir), version: dir.split('+')[0], dir };
  return undefined;
}

/** The engine named in the launcher VS Code's "Connect AI Assistants" writes (extension/src/aiConfig.ts). */
export function launcherTarget(data, platform = process.platform) {
  const file = path.join(data, 'mcp', platform === 'win32' ? 'devvy-mcp.cmd' : 'devvy-mcp');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return undefined; }
  const m = platform === 'win32' ? text.match(/^"([^"\r\n]+)" --mcp-stdio/m) : text.match(/^exec '((?:[^']|'\\'')+)' --mcp-stdio/m);
  return m ? m[1].replace(/'\\''/g, "'") : undefined;
}

/** Where VS Code and its forks keep the Devvy extension's storage (it unpacks engines there). */
export function editorStorageDirs(env = process.env, platform = process.platform, home = os.homedir()) {
  const base = platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
    : platform === 'win32' ? (env.APPDATA || path.join(home, 'AppData', 'Roaming'))
      : (env.XDG_CONFIG_HOME || path.join(home, '.config'));
  return ['Code', 'Code - Insiders', 'VSCodium', 'Cursor', 'Windsurf']
    .map((app) => path.join(base, app, 'User', 'globalStorage', EXTENSION_ID));
}

/** The desktop app's engine: downloaded into the data folder, or inside the installed app. */
export function desktopCandidates(data, env = process.env, platform = process.platform, home = os.homedir()) {
  const bin = binaryName(platform);
  const roots = [data];
  if (platform === 'darwin') roots.push('/Applications/Devvy Studio.app/Contents/Resources', path.join(home, 'Applications', 'Devvy Studio.app', 'Contents', 'Resources'));
  else if (platform === 'win32') {
    if (env.LOCALAPPDATA) roots.push(path.join(env.LOCALAPPDATA, 'Devvy Studio'), path.join(env.LOCALAPPDATA, 'Programs', 'Devvy Studio'));
    if (env.ProgramFiles) roots.push(path.join(env.ProgramFiles, 'Devvy Studio'));
  } else roots.push('/usr/lib/Devvy Studio', '/usr/lib/devvy-studio', '/opt/Devvy Studio');
  return roots.flatMap((r) => [path.join(r, 'engine', 'devvy-engine', bin), path.join(r, 'engine', bin)]);
}

/** The engine to run, or undefined when none is installed. */
export function findEngine({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (env.DEVVY_ENGINE_BIN && isFile(env.DEVVY_ENGINE_BIN)) return { bin: env.DEVVY_ENGINE_BIN, source: 'DEVVY_ENGINE_BIN' };
  const data = dataDir(env, platform, home);
  const own = installedIn(data, platform);
  if (own) return { ...own, source: 'data folder', root: data };
  const named = launcherTarget(data, platform);
  if (named && isFile(named)) return { bin: named, source: 'VS Code launcher' };
  for (const dir of editorStorageDirs(env, platform, home)) {
    const found = installedIn(dir, platform);
    if (found) return { ...found, source: 'VS Code extension' };
  }
  for (const bin of desktopCandidates(data, env, platform, home)) if (isFile(bin)) return { bin, source: 'desktop app' };
  return undefined;
}

// ---------------------------------------------------------------- settings

/** "true"/"false" from a settings value; undefined when unset (or a placeholder the client did not fill). */
export function parseBool(v) {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim().toLowerCase();
  if (!s || s.includes('${')) return undefined;
  return ['true', '1', 'yes', 'on'].includes(s);
}

/** A comma-separated list from settings that map to names, or undefined when none of them is set. */
function chosen(env, map) {
  const set = Object.entries(map).map(([k, names]) => [parseBool(env[k]), names]);
  if (set.every(([v]) => v === undefined)) return undefined;
  return set.filter(([v]) => v).flatMap(([, names]) => names).join(',');
}

/** DEVVY_AI_ALLOW for the engine's stdio bridge, or undefined to use Devvy's own settings. */
export const allowList = (env = process.env) => chosen(env, OPT_IN);
/** DEVVY_AI_WRITE for the engine's stdio bridge, or undefined to use Devvy's own settings. */
export const writeList = (env = process.env) => chosen(env, WRITE);

export function childEnv(env = process.env) {
  const out = { ...env };
  const allow = allowList(env);
  const write = writeList(env);
  if (allow !== undefined) out.DEVVY_AI_ALLOW = allow;
  if (write !== undefined) out.DEVVY_AI_WRITE = write;
  return out;
}

// ---------------------------------------------------------------- the release

/** The asset for this computer from the release list. Throws a message a person can read. */
export function pickAsset(manifest, platform = process.platform, arch = process.arch) {
  const key = platformKey(platform, arch);
  if (!key) throw new Error(`The Devvy engine is not available for ${platform} on ${arch} yet.`);
  if (!manifest || typeof manifest.version !== 'string' || !VERSION_RE.test(manifest.version) || !manifest.assets || typeof manifest.assets !== 'object') {
    throw new Error('The Devvy engine release list could not be read.');
  }
  const a = manifest.assets[key];
  if (!a) throw new Error(`The Devvy engine is not available for ${key} yet.`);
  if (typeof a.url !== 'string' || !/^https:\/\//i.test(a.url)) throw new Error('The engine download address is not https.');
  if (typeof a.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(a.sha256)) throw new Error('The engine download has no valid checksum.');
  return { version: manifest.version, platform: key, asset: { url: a.url, sha256: a.sha256.toLowerCase(), size: typeof a.size === 'number' ? a.size : undefined } };
}

/** Constant-time comparison of two hex sha256 digests. */
export function sha256Matches(actual, expected) {
  if (!/^[0-9a-f]{64}$/i.test(String(expected)) || !/^[0-9a-f]{64}$/i.test(String(actual))) return false;
  return crypto.timingSafeEqual(Buffer.from(actual.toLowerCase(), 'hex'), Buffer.from(expected.toLowerCase(), 'hex'));
}

function reason(e) {
  const code = e?.cause?.code ?? e?.code;
  const known = {
    ENOTFOUND: 'the name could not be looked up (no internet, or a proxy is needed)',
    EAI_AGAIN: 'the name could not be looked up (no internet, or a proxy is needed)',
    ECONNREFUSED: 'the connection was refused', ECONNRESET: 'the connection was cut (a firewall or proxy may block it)',
    ETIMEDOUT: 'the connection timed out', UND_ERR_CONNECT_TIMEOUT: 'the connection timed out',
    SELF_SIGNED_CERT_IN_CHAIN: "a proxy or firewall replaced the site's certificate",
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "a proxy or firewall replaced the site's certificate",
  };
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'no answer in time';
  return (code && known[code]) || e?.cause?.message || e?.message || String(e);
}

export async function fetchManifest(url, f = fetch) {
  let r;
  try { r = await f(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000) }); } catch (e) {
    throw new Error(`The Devvy engine release list (${new URL(url).host}) could not be read: ${reason(e)}.`);
  }
  if (!r.ok) throw new Error(`The Devvy engine release list could not be read (${r.status}).`);
  try { return await r.json(); } catch { throw new Error('The Devvy engine release list could not be read.'); }
}

/** Download to `dest`, hashing as it goes; onProgress(done, total). Returns the sha256. */
export async function download(url, dest, onProgress, f = fetch, stallMs = 60_000) {
  const ctl = new AbortController();
  let stalled = false;
  let timer;
  const kick = () => { clearTimeout(timer); timer = setTimeout(() => { stalled = true; ctl.abort(); }, stallMs); };
  kick();
  const out = fs.createWriteStream(dest);
  let writeError;
  out.on('error', (e) => { writeError = e; });
  try {
    const r = await f(url, { redirect: 'follow', signal: ctl.signal });
    if (!r.ok || !r.body) throw new Error(`The engine download failed (${r.status} ${r.statusText || ''}).`.replace(' )', ')'));
    const total = Number(r.headers.get('content-length')) || undefined;
    const h = crypto.createHash('sha256');
    let done = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      kick();
      h.update(value);
      done += value.byteLength;
      if (!out.write(value)) await new Promise((res) => out.once('drain', res));
      if (writeError) throw new Error(`Could not save the engine download: ${writeError.message}`);
      onProgress?.(done, total);
    }
    await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
    if (writeError) throw new Error(`Could not save the engine download: ${writeError.message}`);
    return h.digest('hex');
  } catch (e) {
    out.destroy();
    if (stalled) throw new Error(`The engine download stopped: no data for ${Math.round(stallMs / 1000)} seconds (${new URL(url).host}).`);
    if (/^(The engine download|Could not save)/.test(e.message)) throw e;
    throw new Error(`The engine download from ${new URL(url).host} failed: ${reason(e)}.`);
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- unpacking (as extension/src/engineUtil.ts)

export function unsafeEntry(name) {
  if (!name) return undefined;
  if (name.includes('\0')) return 'contains a NUL byte';
  const n = name.replace(/\\/g, '/');
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n)) return 'is an absolute path';
  if (n.split('/').some((p) => p === '..')) return 'leaves the folder (..)';
  return undefined;
}

function checkTree(root) {
  const real = fs.realpathSync(root);
  const inside = (p) => p === real || p.startsWith(real + path.sep);
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        let target;
        try { target = fs.realpathSync(p); } catch { throw new Error(`The engine package has a broken link: ${path.relative(root, p)}.`); }
        if (!inside(target)) throw new Error(`The engine package links outside its folder: ${path.relative(root, p)}.`);
      } else if (e.isDirectory()) walk(p);
    }
  };
  walk(real);
}

function run(cmd, args) {
  return new Promise((resolve) => {
    let stdout = ''; let stderr = '';
    let p;
    try { p = spawn(cmd, args, { windowsHide: true }); } catch { resolve({ code: null, stdout, stderr, missing: true }); return; }
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', (e) => resolve({ code: null, stdout, stderr: stderr || e.message, missing: e.code === 'ENOENT' }));
    p.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

const PY_LIST = 'import sys,zipfile;print("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))';
const PY_EXTRACT = 'import sys,zipfile;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])';

/** Ways to unzip, in order: Node has none built in. */
export function unzippers(platform = process.platform) {
  const tar = (cmd) => ({ name: cmd, list: (z) => run(cmd, ['-tf', z]), extract: (z, d) => run(cmd, ['-xf', z, '-C', d]) });
  const unzip = { name: 'unzip', list: (z) => run('unzip', ['-Z1', z]), extract: (z, d) => run('unzip', ['-q', '-o', z, '-d', d]) };
  const py = (cmd) => ({ name: cmd, list: (z) => run(cmd, ['-I', '-c', PY_LIST, z]), extract: (z, d) => run(cmd, ['-I', '-c', PY_EXTRACT, z, d]) });
  if (platform === 'win32') return [tar(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')), tar('tar')];
  if (platform === 'darwin') return [tar('/usr/bin/tar'), tar('tar'), unzip];
  return [unzip, tar('bsdtar'), py('python3'), tar('tar')];
}

/** Unzip into the new folder `dir`: refuse unsafe entries first, then check nothing links outside. */
export async function unzipSafely(zip, dir, platform = process.platform) {
  fs.mkdirSync(dir, { recursive: true });
  const tried = [];
  for (const u of unzippers(platform)) {
    const listed = await u.list(zip);
    if (listed.missing || listed.code !== 0) { tried.push(u.name); continue; }
    const names = listed.stdout.split(/\r?\n/).filter(Boolean);
    if (!names.length) { tried.push(u.name); continue; }
    for (const n of names) {
      const why = unsafeEntry(n);
      if (why) throw new Error(`The engine package is unsafe: "${n}" ${why}. Nothing was installed.`);
    }
    const r = await u.extract(zip, dir);
    if (r.code !== 0) throw new Error(`Unpacking the engine failed (${u.name}): ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
    checkTree(dir);
    return u.name;
  }
  throw new Error(platform === 'linux'
    ? 'Devvy could not unpack the engine: install "unzip" (for example: sudo apt install unzip), then restart this assistant.'
    : `Devvy could not unpack the engine: no unzip tool worked (tried ${tried.join(', ')}).`);
}

/** Rename, then delete, so a folder in use (Windows) is left whole rather than half deleted. */
function removeDir(dir) {
  const trash = `${dir}.old-${process.pid}-${Date.now()}`;
  try { fs.renameSync(dir, trash); } catch { return; }
  try { fs.rmSync(trash, { recursive: true, force: true }); } catch { /* next time */ }
}

// ---------------------------------------------------------------- installing

/**
 * Download, check and unpack the release's engine into <data>/engine/<version>+<sha12>/ and make it
 * current. A download whose sha256 does not match is refused and removed. onProgress(phase, done, total).
 */
export async function installEngine({ data = dataDir(), manifestUrl = DEFAULT_MANIFEST_URL, f = fetch, onProgress, platform = process.platform, arch = process.arch, manifest } = {}) {
  const m = manifest ?? await fetchManifest(manifestUrl, f);
  const { version, asset } = pickAsset(m, platform, arch);
  const dirName = installDirName(version, asset.sha256);
  const root = path.join(data, 'engine');
  const finalDir = path.join(root, dirName);
  const bin = path.join(finalDir, 'devvy-engine', binaryName(platform));
  if (isFile(bin)) {
    writeRecord(data, 'current', { dir: dirName, version, sha256: asset.sha256 });
    return { bin, version, dir: dirName, sha256: asset.sha256 };
  }
  fs.mkdirSync(root, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(root, '.dl-'));
  try {
    const zip = path.join(tmp, 'engine.zip');
    onProgress?.('download', 0, asset.size);
    const sha = await download(asset.url, zip, (done, total) => onProgress?.('download', done, total ?? asset.size), f);
    if (!sha256Matches(sha, asset.sha256)) {
      throw new Error(`The engine download is damaged or was changed (checksum ${sha.slice(0, 12)}… does not match). Nothing was installed.`);
    }
    onProgress?.('unpack');
    const unpacked = path.join(tmp, 'unpacked');
    await unzipSafely(zip, unpacked, platform);
    const got = path.join(unpacked, 'devvy-engine', binaryName(platform));
    if (!isFile(got)) throw new Error('The engine package does not hold devvy-engine/. Nothing was installed.');
    if (platform !== 'win32') fs.chmodSync(got, 0o755);
    fs.rmSync(zip, { force: true });
    const previous = readRecord(data, 'current');
    // Another launcher may have installed the same build meanwhile: use its copy (it may be running).
    if (!isFile(bin)) {
      if (fs.existsSync(finalDir)) removeDir(finalDir);
      fs.renameSync(unpacked, finalDir);
    }
    writeRecord(data, 'current', { dir: dirName, version, sha256: asset.sha256 });
    // Keep the copy before this one (a running assistant may still use it); remove older ones.
    for (const d of fs.readdirSync(root)) {
      if (VERSION_RE.test(d) && d !== dirName && d !== previous?.dir) removeDir(path.join(root, d));
    }
    return { bin, version, dir: dirName, sha256: asset.sha256 };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Once a day: install a newer build of an engine this launcher installed, for the next start. */
export async function updateIfDue({ data, installed, manifestUrl, f = fetch, now = Date.now() }) {
  const stateFile = path.join(data, 'engine', 'mcp-update.json');
  let at = 0;
  try { at = Number(JSON.parse(fs.readFileSync(stateFile, 'utf8')).at) || 0; } catch { /* first time */ }
  if (at && now - at < DAY_MS && now >= at) return 'not due';
  fs.writeFileSync(stateFile, JSON.stringify({ at: now }));
  const m = await fetchManifest(manifestUrl, f);
  const { version, asset } = pickAsset(m);
  const d = compareVersions(version, installed.version);
  if (d < 0 || (d === 0 && installed.sha256?.toLowerCase() === asset.sha256)) return 'up to date';
  await installEngine({ data, f, manifest: m });
  return 'updated';
}

// ---------------------------------------------------------------- the MCP front while setting up

const mb = (n) => `${Math.max(1, Math.round(n / 1e6))} MB`;

// Engines released before AI-assistant support (#23) stop at once with argparse's
// "unrecognized arguments: --mcp-stdio" (exit code 2).
export const isTooOld = (code, stderr) => code === 2 && /unrecognized arguments:.*--mcp-stdio/.test(stderr);
export const tooOldMessage = (version) => `The Devvy engine${version ? ` ${version}` : ''} on this computer is too old for AI assistants `
  + '(it has no --mcp-stdio). Update Devvy: the desktop app from https://thedevvy.com, or in VS Code run "Devvy: Set up the engine". '
  + 'An engine this extension downloaded itself is updated when a newer one is released (it checks once a day).';

/** Pass a child's stderr through to ours, keeping the last few KB to explain a failed start. */
function keepStderr(child) {
  const kept = { text: '' };
  child.stderr?.on('data', (d) => { process.stderr.write(d); kept.text = (kept.text + d).slice(-4000); });
  return kept;
}

class Setup {
  /** oldEngine: an engine found on this computer that is too old ({ version }), if any. */
  constructor({ env, data, manifestUrl, out, f, oldEngine }) {
    Object.assign(this, { env, data, manifestUrl, out, f, oldEngine });
    this.state = 'idle'; // idle | installing | failed | starting | ready
    this.detail = '';
    this.error = '';
    this.child = undefined;
    this.queue = [];
    this.initParams = undefined;
    this.lastPct = -1;
  }

  send(msg) { this.out.write(`${JSON.stringify(msg)}\n`); }

  notify(level, text) {
    log(text);
    this.send({ jsonrpc: '2.0', method: 'notifications/message', params: { level, logger: 'devvy', data: text } });
  }

  status() {
    if (this.state === 'failed') return this.error;
    if (this.state === 'ready') return 'The Devvy engine is ready.';
    return this.detail || 'Devvy is getting its engine ready.';
  }

  install() {
    if (this.state === 'installing' || this.state === 'starting' || this.state === 'ready') return;
    if (parseBool(this.env.DEVVY_AUTO_INSTALL) === false) {
      this.state = 'failed';
      this.error = this.oldEngine ? tooOldMessage(this.oldEngine.version)
        : 'The Devvy engine is not installed, and downloading it is turned off in this extension\'s settings. Install Devvy '
        + '(the desktop app from https://thedevvy.com, or the VS Code extension and "Devvy: Set up the engine"), or turn on "Download the engine".';
      this.notify('error', this.error);
      return;
    }
    this.state = 'installing';
    this.detail = 'Getting the Devvy engine ready.';
    installEngine({
      data: this.data, manifestUrl: this.manifestUrl, f: this.f,
      onProgress: (phase, done, total) => {
        if (phase === 'unpack') { this.detail = 'Unpacking the Devvy engine.'; this.notify('info', this.detail); return; }
        if (!done) {
          this.detail = 'Downloading the Devvy engine (about 100 MB, once).';
          this.notify('info', `${this.detail} It is saved in ${this.data} and shared with Devvy's other apps.`);
        }
        if (!total) return;
        const pct = Math.floor((done / total) * 100);
        this.detail = `Downloading the Devvy engine: ${pct}% (${mb(done)} of ${mb(total)}).`;
        if (pct >= this.lastPct + 10 || (pct === 100 && this.lastPct !== 100)) { this.lastPct = pct; this.notify('info', this.detail); }
      },
    }).then((eng) => {
      this.notify('info', `The Devvy engine ${eng.version} is installed.`);
      this.start(eng.bin, eng.version);
    }, (e) => {
      this.state = 'failed';
      this.error = `Devvy could not set up its engine: ${e.message} Call ${SETUP_TOOL} to try again, or install Devvy from https://thedevvy.com.`;
      this.notify('error', this.error);
    });
  }

  /** Start `bin --mcp-stdio`, replay the client's initialize, then pass everything through. */
  start(bin, version) {
    this.state = 'starting';
    this.detail = 'Starting the Devvy engine.';
    let child;
    try {
      child = spawn(bin, ['--mcp-stdio'], { stdio: ['pipe', 'pipe', 'pipe'], env: childEnv(this.env), windowsHide: true });
    } catch (e) {
      this.fail(`Devvy could not start its engine (${bin}): ${e.message}`);
      return;
    }
    this.child = child;
    const stderr = keepStderr(child);
    child.on('error', (e) => this.fail(`Devvy could not start its engine (${bin}): ${e.message}`));
    child.on('exit', (code) => {
      if (this.state === 'ready') process.exit(code ?? 0);
      this.fail(isTooOld(code, stderr.text) ? tooOldMessage(version) : `The Devvy engine stopped while starting (exit code ${code}).`);
    });
    const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (this.state !== 'ready') {
        let msg;
        try { msg = JSON.parse(line); } catch { return; }
        if (msg?.id === 'devvy-launcher-init') {
          if (msg.error) { this.fail(`The Devvy engine refused to start its tools: ${msg.error.message}`); return; }
          child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
          this.state = 'ready';
          for (const l of this.queue.splice(0)) child.stdin.write(`${l}\n`);
          this.send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
          this.notify('info', 'The Devvy engine is ready: its tools are available now.');
          return;
        }
      }
      this.out.write(`${line}\n`);
    });
    const init = this.initParams ?? { protocolVersion: PROTOCOL_VERSIONS[1], capabilities: {}, clientInfo: { name: 'devvy-launcher', version: LAUNCHER_VERSION } };
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 'devvy-launcher-init', method: 'initialize', params: init })}\n`);
  }

  fail(message) {
    if (this.state === 'failed') return;
    this.state = 'failed';
    this.error = `${message} Call ${SETUP_TOOL} to try again.`;
    this.child = undefined;
    this.notify('error', this.error);
    // Requests that waited for the engine get the error instead of no answer.
    for (const line of this.queue.splice(0)) {
      try {
        const { id } = JSON.parse(line);
        if (id !== undefined) this.send({ jsonrpc: '2.0', id, error: { code: -32603, message: this.error } });
      } catch { /* not JSON */ }
    }
  }

  setupTool() {
    return {
      name: SETUP_TOOL,
      title: 'Devvy setup status',
      description: 'Devvy is getting its local engine ready (a one-time download). Call this to see the progress or the error, and to try again after an error. The other Devvy tools appear when it is ready.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { title: 'Devvy setup status', readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    };
  }

  /** One line from the client. */
  handle(line) {
    if (this.state === 'ready') { this.child.stdin.write(`${line}\n`); return; }
    let msg;
    try { msg = JSON.parse(line); } catch { this.send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } }); return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
    const { id, method, params } = msg;
    const reply = (result) => this.send({ jsonrpc: '2.0', id, result });
    if (method === 'initialize') {
      this.initParams = params;
      const asked = params?.protocolVersion;
      reply({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: true }, logging: {} },
        serverInfo: { name: 'devvy', title: 'Devvy Studio', version: LAUNCHER_VERSION },
        instructions: 'Devvy\'s developer and office tools, running on this computer. Devvy is downloading its engine the first time; '
          + `until it is ready, ${SETUP_TOOL} reports the progress. Then use devvy_list_tools to find a tool and devvy_run_tool to run it.`,
      });
      this.install();
      return;
    }
    if (id === undefined) return; // notifications
    if (this.state === 'starting') { this.queue.push(line); return; }
    if (method === 'ping' || method === 'logging/setLevel') return reply({});
    if (method === 'tools/list') return reply({ tools: [this.setupTool()] });
    if (method === 'resources/list') return reply({ resources: [] });
    if (method === 'prompts/list') return reply({ prompts: [] });
    if (method === 'tools/call') {
      const name = params?.name;
      if (this.state === 'failed' || this.state === 'idle') {
        const text = this.status() || 'Devvy has not started setting up its engine yet.';
        if (name === SETUP_TOOL) { this.state = 'idle'; this.install(); }
        return reply({ content: [{ type: 'text', text: name === SETUP_TOOL ? `${text}\nTrying again now.` : text }], isError: true });
      }
      const text = name === SETUP_TOOL ? this.status() : `${this.status()} ${name} is available once the engine is ready; try again in a minute.`;
      return reply({ content: [{ type: 'text', text }], isError: name !== SETUP_TOOL });
    }
    this.send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

// ---------------------------------------------------------------- main

/** Run the engine with this process's stdin and stdout: the common case, nothing in between. */
function runDirect(bin, env) {
  return new Promise((resolve) => {
    const child = spawn(bin, ['--mcp-stdio'], { stdio: ['inherit', 'inherit', 'pipe'], env: childEnv(env), windowsHide: true });
    const stderr = keepStderr(child);
    for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { try { child.kill(sig); } catch { /* gone */ } });
    child.on('error', (e) => resolve({ error: e }));
    child.on('close', (code, signal) => resolve({ code: code ?? (signal ? 1 : 0), tooOld: isTooOld(code, stderr.text) }));
  });
}

export async function main(env = process.env) {
  const data = dataDir(env);
  const manifestUrl = env.DEVVY_RELEASE_MANIFEST || DEFAULT_MANIFEST_URL;
  const found = findEngine({ env });
  let oldEngine;
  if (found) {
    log(`using the Devvy engine from the ${found.source}: ${found.bin}`);
    if (found.source === 'data folder') {
      updateIfDue({ data, installed: found, manifestUrl }).then((r) => { if (r === 'updated') log('a newer Devvy engine is installed; it is used from the next start'); },
        (e) => log(`update check: ${e.message}`));
    }
    const r = await runDirect(found.bin, env);
    if (r.tooOld) {
      oldEngine = found;
      log(`${found.bin} is too old for AI assistants (no --mcp-stdio); trying the latest release`);
    }
    else if (!r.error) process.exit(r.code);
    else log(`could not start ${found.bin}: ${r.error.message}`);
  }
  // No engine (or it would not start, or it is too old): answer MCP here while one is installed.
  // The engine exits before reading stdin when it refuses --mcp-stdio, so the client's first
  // message is still there to read.
  const setup = new Setup({ env, data, manifestUrl, out: process.stdout, f: fetch, oldEngine });
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => { if (line.trim()) setup.handle(line.trim()); });
  rl.on('close', () => {
    if (setup.child && setup.state === 'ready') setup.child.stdin.end();
    else process.exit(0);
  });
}

export { Setup };

function invokedDirectly() {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch {
    return pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
  }
}
if (invokedDirectly()) main();
