/**
 * The parts of finding, installing and talking to the local engine that do not need VS Code, so
 * they can be tested on their own. The contract is docs/engine.md; the engine is backend/engine.py.
 */
import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';

export const KEY_HEADER = 'X-Devvy-Key';
export const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8001';

/** engine.json, as the engine writes it. */
export interface EngineInfo { url: string; port?: number; key: string; pid: number; version?: string; owner?: string; started?: number }

export type PlatformKey = 'windows-x64' | 'macos-arm64' | 'macos-x64' | 'linux-x64';
export interface EngineAsset { url: string; sha256: string; size?: number }
export interface EngineManifest { version: string; assets: Partial<Record<PlatformKey, EngineAsset>> }

// ---------------------------------------------------------------- where things are

/** The engine's data dir: the same rules as backend/engine.py data_dir(). */
export function dataDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = os.homedir()): string {
  if (env.DEVVY_DATA_DIR) return env.DEVVY_DATA_DIR;
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Devvy Studio');
  if (platform === 'win32') return path.join(env.APPDATA || home, 'Devvy Studio');
  return path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'devvy-studio');
}

/** The release platform for this computer, or undefined when there is no engine for it. */
export function platformKey(platform: NodeJS.Platform = process.platform, arch: string = process.arch): PlatformKey | undefined {
  if (platform === 'win32') return arch === 'x64' || arch === 'arm64' ? 'windows-x64' : undefined; // arm64 Windows runs x64 code
  if (platform === 'darwin') return arch === 'arm64' ? 'macos-arm64' : arch === 'x64' ? 'macos-x64' : undefined;
  if (platform === 'linux') return arch === 'x64' ? 'linux-x64' : undefined;
  return undefined;
}

export const binaryName = (platform: NodeJS.Platform = process.platform) => (platform === 'win32' ? 'devvy-engine.exe' : 'devvy-engine');

/** `<storage>/engine/<version>/devvy-engine/devvy-engine[.exe]` */
export function binaryPath(storageDir: string, version: string, platform: NodeJS.Platform = process.platform): string {
  return path.join(storageDir, 'engine', version, 'devvy-engine', binaryName(platform));
}

/** Compare dotted versions numerically ("2.10.0" > "2.9.1"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

const VERSION_RE = /^\d+(\.\d+){0,3}([-+][0-9A-Za-z.-]+)?$/;

/** The newest engine unpacked in global storage: {version, bin}, or undefined. */
export function installedEngine(storageDir: string, platform: NodeJS.Platform = process.platform): { version: string; bin: string } | undefined {
  let versions: string[];
  try { versions = fs.readdirSync(path.join(storageDir, 'engine')).filter((v) => VERSION_RE.test(v)); } catch { return undefined; }
  versions.sort(compareVersions).reverse();
  for (const version of versions) {
    const bin = binaryPath(storageDir, version, platform);
    if (fs.existsSync(bin)) return { version, bin };
  }
  return undefined;
}

// ---------------------------------------------------------------- engine.json

export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

/** Only a local http address: the key must never go anywhere else, whatever the file says. */
export function isLocalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  } catch { return false; }
}

/** Parse engine.json text; undefined when it is not a usable engine record. */
export function parseEngineInfo(text: string): EngineInfo | undefined {
  let j: Record<string, unknown>;
  try { j = JSON.parse(text); } catch { return undefined; }
  if (!j || typeof j !== 'object') return undefined;
  const url = typeof j.url === 'string' ? j.url.replace(/\/+$/, '') : '';
  const key = typeof j.key === 'string' ? j.key : '';
  const pid = Number(j.pid);
  if (!isLocalUrl(url) || !key || !Number.isInteger(pid) || pid <= 0) return undefined;
  return {
    url, key, pid,
    port: typeof j.port === 'number' ? j.port : undefined,
    version: typeof j.version === 'string' ? j.version : undefined,
    owner: typeof j.owner === 'string' ? j.owner : undefined,
    started: typeof j.started === 'number' ? j.started : undefined,
  };
}

/** engine.json of a live engine (its pid is running), or undefined. Does not check health. */
export function readEngineInfo(dir: string = dataDir(), alive: (pid: number) => boolean = pidAlive): EngineInfo | undefined {
  let text: string;
  try { text = fs.readFileSync(path.join(dir, 'engine.json'), 'utf8'); } catch { return undefined; }
  const info = parseEngineInfo(text);
  return info && alive(info.pid) ? info : undefined;
}

// ---------------------------------------------------------------- talking to it

/** Headers for a request to the engine: the key when there is one. */
export function engineHeaders(key?: string, extra?: Record<string, string>): Record<string, string> {
  return { ...extra, ...(key ? { [KEY_HEADER]: key } : {}) };
}

/** fetch with the engine's key added. */
export function engineFetch(url: string, key: string | undefined, init: RequestInit = {}, f: typeof fetch = fetch): Promise<Response> {
  const headers = new Headers(init.headers);
  if (key) headers.set(KEY_HEADER, key);
  return f(url, { ...init, headers });
}

/** GET <url>/api/ answers OK within the timeout (the health check needs no key). */
export async function healthy(url: string, timeoutMs = 1500, f: typeof fetch = fetch): Promise<boolean> {
  try { return (await f(`${url}/api/`, { signal: AbortSignal.timeout(timeoutMs) })).ok; } catch { return false; }
}

/** A port nobody is listening on, on 127.0.0.1. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

/** 32 random bytes, base64url: the engine's key. */
export const makeKey = (): string => crypto.randomBytes(32).toString('base64url');

/** A JSON line the engine printed on stdout ({"ready":true,…} or {"already_running":true,…}), or undefined. */
export function parseEngineLine(line: string): { ready?: boolean; already_running?: boolean; url?: string; version?: string; pid?: number } | undefined {
  const t = line.trim();
  if (!t.startsWith('{')) return undefined;
  try { const j = JSON.parse(t); return j && typeof j === 'object' ? j : undefined; } catch { return undefined; }
}

// ---------------------------------------------------------------- the release

/** The asset for this computer from the release manifest. Throws a message a person can read. */
export function pickAsset(manifest: unknown, platform: NodeJS.Platform = process.platform, arch: string = process.arch): { version: string; platform: PlatformKey; asset: EngineAsset } {
  const key = platformKey(platform, arch);
  if (!key) throw new Error(`There is no Devvy engine for ${platform} on ${arch} yet.`);
  const m = manifest as Partial<EngineManifest> | undefined;
  if (!m || typeof m.version !== 'string' || !VERSION_RE.test(m.version) || !m.assets || typeof m.assets !== 'object') throw new Error('The engine release list could not be read.');
  const a = (m.assets as Record<string, unknown>)[key] as Partial<EngineAsset> | undefined;
  if (!a) throw new Error(`Engine ${m.version} has no download for ${key} yet.`);
  if (typeof a.url !== 'string' || !/^https:\/\//i.test(a.url)) throw new Error('The engine download address is not https.');
  if (typeof a.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(a.sha256)) throw new Error('The engine download has no valid checksum.');
  return { version: m.version, platform: key, asset: { url: a.url, sha256: a.sha256.toLowerCase(), size: typeof a.size === 'number' ? a.size : undefined } };
}

/** The download size for the setup prompt: "about 107 MB", or "about 100 MB" when not known. */
export function sizeLabel(bytes?: number): string {
  return typeof bytes === 'number' && bytes > 0 ? `about ${Math.max(1, Math.round(bytes / 1e6))} MB` : 'about 100 MB';
}

/** Constant-time comparison of two hex digests; false when `expected` is not a sha256. */
export function sha256Matches(actualHex: string, expected: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(expected) || !/^[0-9a-f]{64}$/i.test(actualHex)) return false;
  return crypto.timingSafeEqual(Buffer.from(actualHex.toLowerCase(), 'hex'), Buffer.from(expected.toLowerCase(), 'hex'));
}

export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('error', reject).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex')));
  });
}

/** Throws unless the file's sha256 is `expected` (fails closed). */
export async function verifySha256(file: string, expected: string): Promise<void> {
  const actual = await sha256File(file);
  if (!sha256Matches(actual, expected)) throw new Error(`The engine download is damaged or was changed (checksum ${actual.slice(0, 12)}… does not match). Nothing was installed.`);
}

/** Download to `dest`, hashing as it goes. Calls onProgress(bytes, total). Returns the sha256. */
export async function download(url: string, dest: string, onProgress?: (done: number, total?: number) => void, signal?: AbortSignal, f: typeof fetch = fetch): Promise<string> {
  const r = await f(url, { signal, redirect: 'follow' });
  if (!r.ok || !r.body) throw new Error(`The engine download failed (${r.status} ${r.statusText}).`);
  const total = Number(r.headers.get('content-length')) || undefined;
  const h = crypto.createHash('sha256');
  const out = fs.createWriteStream(dest);
  let failed: Error | undefined;
  out.on('error', (e) => { failed = e; out.emit('drain'); });
  let done = 0;
  try {
    const reader = r.body.getReader();
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      h.update(value);
      done += value.byteLength;
      if (!out.write(value)) await new Promise<void>((res) => out.once('drain', () => res()));
      if (failed) throw new Error(`Could not save the engine download: ${failed.message}`);
      onProgress?.(done, total);
    }
  } finally {
    if (!failed) await new Promise<void>((res) => out.end(() => res()));
    else out.destroy();
  }
  if (failed) throw new Error(`Could not save the engine download: ${(failed as Error).message}`);
  return h.digest('hex');
}

// ---------------------------------------------------------------- unpacking

/** Why a zip entry name is unsafe to extract (zip-slip), or undefined when it is fine. */
export function unsafeEntry(name: string): string | undefined {
  if (!name) return undefined;
  if (name.includes('\0')) return 'contains a NUL byte';
  const n = name.replace(/\\/g, '/');
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n)) return 'is an absolute path';
  if (n.split('/').some((p) => p === '..')) return 'leaves the folder (..)';
  return undefined;
}

/** Throws when any entry is unsafe. */
export function checkEntries(names: string[]): void {
  for (const name of names) {
    const why = unsafeEntry(name);
    if (why) throw new Error(`The engine package is unsafe: "${name}" ${why}. Nothing was installed.`);
  }
}

/** Throws if anything under `root` is, or links to, a path outside it (after extraction). */
export function checkTree(root: string): void {
  const real = fs.realpathSync(root);
  const inside = (p: string) => p === real || p.startsWith(real + path.sep);
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        let target: string;
        try { target = fs.realpathSync(p); } catch { throw new Error(`The engine package has a broken link: ${path.relative(root, p)}.`); }
        if (!inside(target)) throw new Error(`The engine package links outside its folder: ${path.relative(root, p)}.`);
      } else if (e.isDirectory()) walk(p);
    }
  };
  walk(real);
}

export interface Run { code: number | null; stdout: string; stderr: string; missing?: boolean }

export function run(cmd: string, args: string[], cwd?: string): Promise<Run> {
  return new Promise((resolve) => {
    let stdout = ''; let stderr = '';
    let p;
    try { p = spawn(cmd, args, { cwd, windowsHide: true }); } catch { resolve({ code: null, stdout, stderr, missing: true }); return; }
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', (e: NodeJS.ErrnoException) => resolve({ code: null, stdout, stderr: stderr || e.message, missing: e.code === 'ENOENT' }));
    p.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

interface Unzipper { name: string; list: (zip: string) => Promise<Run>; extract: (zip: string, dir: string) => Promise<Run>; names: (out: string) => string[] }

const lines = (s: string) => s.split(/\r?\n/).filter((l) => l.length);
const PY_LIST = 'import sys,zipfile;print("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))';
const PY_EXTRACT = 'import sys,zipfile;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])';

/**
 * Ways to unzip, in order. Node has none built in. `tar` is bsdtar on Windows 10+ and macOS and
 * reads zip files; on Linux tar is usually GNU tar, which does not, so `unzip`, `bsdtar` and
 * Python come first there.
 */
export function unzippers(platform: NodeJS.Platform = process.platform): Unzipper[] {
  const tar = (cmd: string): Unzipper => ({ name: cmd, list: (z) => run(cmd, ['-tf', z]), extract: (z, d) => run(cmd, ['-xf', z, '-C', d]), names: lines });
  const unzip: Unzipper = { name: 'unzip', list: (z) => run('unzip', ['-Z1', z]), extract: (z, d) => run('unzip', ['-q', '-o', z, '-d', d]), names: lines };
  const py = (cmd: string): Unzipper => ({ name: cmd, list: (z) => run(cmd, ['-I', '-c', PY_LIST, z]), extract: (z, d) => run(cmd, ['-I', '-c', PY_EXTRACT, z, d]), names: lines });
  if (platform === 'win32') return [tar(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')), tar('tar')];
  if (platform === 'darwin') return [tar('/usr/bin/tar'), tar('tar'), unzip];
  return [unzip, tar('bsdtar'), py('python3'), tar('tar')];
}

/**
 * Unzip `zip` into the new folder `dir`: list the entries first and refuse unsafe ones, extract,
 * then check that nothing links outside. Throws with a message a person can act on.
 */
export async function unzipSafely(zip: string, dir: string, platform: NodeJS.Platform = process.platform): Promise<string> {
  fs.mkdirSync(dir, { recursive: true });
  const tried: string[] = [];
  for (const u of unzippers(platform)) {
    const listed = await u.list(zip);
    if (listed.missing || listed.code !== 0) { tried.push(u.name); continue; }
    const names = u.names(listed.stdout);
    if (!names.length) { tried.push(u.name); continue; }
    checkEntries(names);
    const r = await u.extract(zip, dir);
    if (r.code !== 0) throw new Error(`Unpacking the engine failed (${u.name}): ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
    checkTree(dir);
    return u.name;
  }
  throw new Error(platform === 'linux'
    ? 'Devvy could not unpack the engine: install "unzip" (for example: sudo apt install unzip), then run "Devvy: Set up the engine" again.'
    : `Devvy could not unpack the engine: no unzip tool worked (tried ${tried.join(', ')}).`);
}
