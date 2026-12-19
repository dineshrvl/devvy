/**
 * The parts of finding, installing and talking to the local engine that do not need VS Code, so
 * they can be tested on their own. The contract is docs/engine.md; the engine is backend/engine.py.
 */
import { spawn } from 'node:child_process';
import { OSS } from './publicServers';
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

/** A platform as people know it: "Intel Macs", "Windows on x64". */
export function platformLabel(key: PlatformKey | undefined, platform: NodeJS.Platform = process.platform, arch: string = process.arch): string {
  switch (key) {
    case 'macos-arm64': return 'Macs with Apple silicon';
    case 'macos-x64': return 'Intel Macs';
    case 'windows-x64': return 'Windows';
    case 'linux-x64': return 'Linux on x64';
  }
  const os = platform === 'darwin' ? 'macOS' : platform === 'win32' ? 'Windows' : platform === 'linux' ? 'Linux' : platform;
  return `${os} on ${arch}`;
}

/** The release has no engine for this computer: not a network or download problem. */
export class NoEngineBuild extends Error {
  constructor(label: string) {
    super(`The Devvy engine is not available for ${label} yet.`);
    this.name = 'NoEngineBuild';
  }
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

// ---------------------------------------------------------------- installed builds and updates
//
// Every build of a release has the same version (2.0.0, build 9, 10, 11 …), so an installed engine
// is known by the version and the sha256 of its zip: it is unpacked into <storage>/engine/<version>+<sha12>.
// <storage>/engine/current.json names the copy in use; pending.json a newer one downloaded in the
// background, used from the next start and made current only once it has started healthy.
// Copies from before this (a folder named just <version>) have no sha256 and count as outdated.

/** An installed engine copy. `dir` is its folder name under <storage>/engine. */
export interface Installed { version: string; bin: string; dir: string; sha256?: string }
export interface InstallRecord { dir: string; version: string; sha256: string }
export type RecordName = 'current' | 'pending';

/** `<version>+<first 12 of sha256>`: one folder per build. */
export const installDirName = (version: string, sha256: string): string => `${version}+${sha256.slice(0, 12).toLowerCase()}`;

const recordPath = (storageDir: string, which: RecordName) => path.join(storageDir, 'engine', `${which}.json`);

export function readRecord(storageDir: string, which: RecordName): InstallRecord | undefined {
  try {
    const j = JSON.parse(fs.readFileSync(recordPath(storageDir, which), 'utf8'));
    if (typeof j?.dir === 'string' && VERSION_RE.test(j.dir) && typeof j.version === 'string' && /^[0-9a-f]{64}$/.test(j.sha256)) return { dir: j.dir, version: j.version, sha256: j.sha256 };
  } catch { /* none */ }
  return undefined;
}

export function writeRecord(storageDir: string, which: RecordName, rec: InstallRecord | undefined): void {
  const p = recordPath(storageDir, which);
  if (!rec) { fs.rmSync(p, { force: true }); return; }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(rec));
}

function fromRecord(storageDir: string, rec: InstallRecord | undefined, platform: NodeJS.Platform): Installed | undefined {
  if (!rec) return undefined;
  const bin = binaryPath(storageDir, rec.dir, platform);
  return fs.existsSync(bin) ? { version: rec.version, bin, dir: rec.dir, sha256: rec.sha256 } : undefined;
}

/** The engine copy in use: current.json, else the newest folder found (an install from before records). */
export function installedEngine(storageDir: string, platform: NodeJS.Platform = process.platform): Installed | undefined {
  const cur = fromRecord(storageDir, readRecord(storageDir, 'current'), platform);
  if (cur) return cur;
  let dirs: string[];
  try { dirs = fs.readdirSync(path.join(storageDir, 'engine')).filter((v) => VERSION_RE.test(v)); } catch { return undefined; }
  dirs.sort(compareVersions).reverse();
  for (const dir of dirs) {
    const bin = binaryPath(storageDir, dir, platform);
    if (fs.existsSync(bin)) return { version: dir.split('+')[0], bin, dir };
  }
  return undefined;
}

/** A newer copy waiting to be started (pending.json), if its files are there. */
export function pendingEngine(storageDir: string, platform: NodeJS.Platform = process.platform): Installed | undefined {
  return fromRecord(storageDir, readRecord(storageDir, 'pending'), platform);
}

/**
 * Whether the release's build should replace the installed one: a higher version, or the same
 * version from another build (another sha256). A copy without a known sha256 (installed before
 * builds were told apart) is replaced; a lower version never is.
 */
export function updateNeeded(installed: { version: string; sha256?: string } | undefined, latest: { version: string; sha256: string }): boolean {
  if (!installed) return true;
  const d = compareVersions(latest.version, installed.version);
  if (d !== 0) return d > 0;
  return installed.sha256?.toLowerCase() !== latest.sha256.toLowerCase();
}

export const UPDATE_CHECK_MS = 24 * 60 * 60 * 1000;

/** Whether to look for an engine update now: once a day (a clock moved back counts as due). */
export function updateCheckDue(lastCheck: number | undefined, now: number, intervalMs = UPDATE_CHECK_MS): boolean {
  return !lastCheck || now - lastCheck >= intervalMs || now < lastCheck;
}

/**
 * What to do with the release's build at a check: nothing, offer the copy already downloaded,
 * or download it. A build that failed to start here before is not tried again.
 */
export function updateAction(o: {
  installed?: { version: string; sha256?: string }; pending?: { sha256?: string }; latest: { version: string; sha256: string }; failedSha?: string;
}): 'none' | 'offer' | 'download' {
  const sha = o.latest.sha256.toLowerCase();
  if (o.failedSha?.toLowerCase() === sha) return 'none';
  if (!updateNeeded(o.installed, o.latest)) return 'none';
  if (o.pending?.sha256?.toLowerCase() === sha) return 'offer';
  return 'download';
}

export interface UpdateState { at?: number; failedSha?: string }
export function readUpdateState(storageDir: string): UpdateState {
  try { const j = JSON.parse(fs.readFileSync(path.join(storageDir, 'engine', 'update.json'), 'utf8')); return { at: Number(j.at) || undefined, failedSha: typeof j.failedSha === 'string' ? j.failedSha : undefined }; } catch { return {}; }
}
export function writeUpdateState(storageDir: string, s: UpdateState): void {
  fs.mkdirSync(path.join(storageDir, 'engine'), { recursive: true });
  fs.writeFileSync(path.join(storageDir, 'engine', 'update.json'), JSON.stringify(s));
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

/**
 * The lowest health-check `api` level a backend at a known address must report to be used
 * (backend/server.py ENGINE_API). Older backends, such as the one the removed Devvy desktop app
 * left running on 127.0.0.1:8001, answer the health check without it and run an old policy.
 */
export const MIN_ENGINE_API = 2;

export interface Probe { ok: boolean; engine?: string; version?: string; api?: number }

/** GET <url>/api/ (no key): whether it answers, and which engine it says it is. */
export async function probe(url: string, timeoutMs = 1500, f: typeof fetch = fetch): Promise<Probe> {
  try {
    const r = await f(`${url}/api/`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return { ok: false };
    let j: Record<string, unknown> = {};
    try { j = await r.json() as Record<string, unknown>; } catch { /* not JSON: an unknown server */ }
    return {
      ok: true,
      engine: typeof j.engine === 'string' ? j.engine : undefined,
      version: typeof j.version === 'string' ? j.version : undefined,
      api: typeof j.api === 'number' ? j.api : undefined,
    };
  } catch { return { ok: false }; }
}

/** A Devvy engine of this generation (not an old or foreign backend that happens to answer). */
export const isCurrentEngine = (p: Probe): boolean => p.ok && p.engine === 'devvy' && (p.api ?? 0) >= MIN_ENGINE_API;

/**
 * Proxy variables for the engine process: the ones already in the environment win; else VS Code's
 * http.proxy (and http.noProxy). Loopback is always left out, so the engine never sends its own
 * calls to 127.0.0.1 through a proxy. Native gRPC, the HTTP client and downloads in the engine
 * read these (backend/studio/grpc_proxy.py).
 */
export function proxyEnv(env: NodeJS.ProcessEnv, httpProxy?: string, noProxy: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  const has = (n: string) => !!(env[n] || env[n.toUpperCase()]);
  const proxy = (httpProxy || '').trim();
  if (proxy && !has('https_proxy') && !has('http_proxy') && !has('grpc_proxy')) {
    out.HTTPS_PROXY = out.https_proxy = out.HTTP_PROXY = out.http_proxy = proxy;
  }
  if (proxy || has('https_proxy') || has('http_proxy') || has('grpc_proxy')) {
    const current = env.NO_PROXY || env.no_proxy || '';
    const list = [...current.split(','), ...noProxy, 'localhost', '127.0.0.1', '::1'].map((s) => s.trim()).filter(Boolean);
    out.NO_PROXY = out.no_proxy = [...new Set(list)].join(',');
  }
  return out;
}

/** The last lines a process printed, for error messages. */
export class Tail {
  private lines: string[] = [];
  constructor(private readonly max = 15) {}
  push(text: string) { for (const l of text.split(/\r?\n/)) if (l.trim()) { this.lines.push(l.trim()); if (this.lines.length > this.max) this.lines.shift(); } }
  text(n = 4): string { return this.lines.slice(-n).join(' | ').slice(0, 600); }
}

/**
 * Rename a folder, retrying for a while: on Windows an antivirus scan of freshly unpacked files
 * makes a rename fail with EPERM, EBUSY or EACCES for a few seconds. Falls back to copying.
 */
export async function moveDir(from: string, to: string, tries = 20, waitMs = 500): Promise<void> {
  for (let i = 0; ; i++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (!['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY', 'EXDEV'].includes(code ?? '')) throw e;
      if (i >= tries) {
        fs.cpSync(from, to, { recursive: true });
        try { fs.rmSync(from, { recursive: true, force: true }); } catch { /* left for the next clean-up */ }
        return;
      }
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

/** A plain reason a network request failed ("fetch failed" says nothing). */
export function networkReason(e: unknown): string {
  const err = e as Error & { cause?: { code?: string; message?: string } };
  const code = err?.cause?.code ?? (err as NodeJS.ErrnoException)?.code;
  const known: Record<string, string> = {
    ENOTFOUND: 'the name could not be looked up (no internet, or a proxy is needed: set VS Code\'s http.proxy)',
    EAI_AGAIN: 'the name could not be looked up (no internet, or a proxy is needed: set VS Code\'s http.proxy)',
    ECONNREFUSED: 'the connection was refused',
    ECONNRESET: 'the connection was cut (a firewall or proxy may block it)',
    ETIMEDOUT: 'the connection timed out (a proxy may be needed: set VS Code\'s http.proxy)',
    UND_ERR_CONNECT_TIMEOUT: 'the connection timed out (a proxy may be needed: set VS Code\'s http.proxy)',
    SELF_SIGNED_CERT_IN_CHAIN: 'a proxy or firewall replaced the site\'s certificate (your network inspects HTTPS)',
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'a proxy or firewall replaced the site\'s certificate (your network inspects HTTPS)',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'a proxy or firewall replaced the site\'s certificate (your network inspects HTTPS)',
  };
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return 'no answer in time';
  return (code && known[code]) || err?.cause?.message || err?.message || String(e);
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
  if (!key) throw new NoEngineBuild(platformLabel(undefined, platform, arch));
  const m = manifest as Partial<EngineManifest> | undefined;
  if (!m || typeof m.version !== 'string' || !VERSION_RE.test(m.version) || !m.assets || typeof m.assets !== 'object') throw new Error('The engine release list could not be read.');
  const a = (m.assets as Record<string, unknown>)[key] as Partial<EngineAsset> | undefined;
  if (!a) throw new NoEngineBuild(platformLabel(key));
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
export async function download(url: string, dest: string, onProgress?: (done: number, total?: number) => void, signal?: AbortSignal, f: typeof fetch = fetch, stallMs = 60_000): Promise<string> {
  // Stopped when the caller cancels, or when no data arrives for stallMs (a proxy that holds the connection).
  const ctl = new AbortController();
  let stalled = false;
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  let timer: NodeJS.Timeout | undefined;
  const kick = () => { clearTimeout(timer); timer = setTimeout(() => { stalled = true; ctl.abort(); }, stallMs); };
  kick();
  try {
    return await downloadWith(url, dest, onProgress, ctl.signal, f, kick);
  } catch (e) {
    if (signal?.aborted) throw e;
    if (stalled) throw new Error(`The engine download stopped: no data for ${Math.round(stallMs / 1000)} seconds (${new URL(url).host}). Check the connection or proxy, then try again.`);
    if ((e as Error).message.startsWith('The engine download') || (e as Error).message.startsWith('Could not save')) throw e;
    throw new Error(`The engine download from ${new URL(url).host} failed: ${networkReason(e)}.`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function downloadWith(url: string, dest: string, onProgress: ((done: number, total?: number) => void) | undefined, signal: AbortSignal, f: typeof fetch, kick: () => void): Promise<string> {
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
      kick();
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

/** Set by scripts/build.mjs: true for a company edition built without licensing. */
declare const __EDITION_UNLOCKED__: boolean | undefined;
export const EDITION_UNLOCKED = typeof __EDITION_UNLOCKED__ === 'boolean' && __EDITION_UNLOCKED__;

/**
 * The engine's environment: its key, and for an edition built without licensing the switch that
 * makes it treat every caller as Enterprise (DEVVY_EDITION_UNLOCKED). Any other build never passes
 * the switch on, even when VS Code was started with it.
 */
export function engineEnv(env: NodeJS.ProcessEnv, key: string, unlocked: boolean = EDITION_UNLOCKED, oss: boolean = OSS): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env, DEVVY_ENGINE_KEY: key };
  if (unlocked) out.DEVVY_EDITION_UNLOCKED = '1'; else delete out.DEVVY_EDITION_UNLOCKED;
  // The open-source line (publicServers.ts): the engine contacts no licence server (backend/licensing/client.py
  // oss_line) and no website may ask to use it (backend/pairing.py; DEVVY_PAIR=0 turns that off in older engines too).
  if (oss) { out.DEVVY_LINE = 'oss'; out.DEVVY_PAIR = '0'; }
  return out;
}
