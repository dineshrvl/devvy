/**
 * Finding k6: the netPerf.k6.path setting, else `k6` on the PATH, else a copy downloaded on request from
 * k6's GitHub releases. The download is pinned to one version and checked against sha256 values written
 * here (copied from that release's checksums file), then unpacked in-process (no shell, no unzip tool)
 * into the extension's own storage. k6 is AGPL-3.0, downloaded separately, never bundled.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

export const K6_VERSION = '2.4.0';

/** sha256 of each archive, from https://github.com/grafana/k6/releases/download/v2.4.0/k6-v2.4.0-checksums.txt */
export const K6_ASSETS: Record<string, { file: string; sha256: string }> = {
  'linux-x64': { file: `k6-v${K6_VERSION}-linux-amd64.tar.gz`, sha256: '5a5ecf23529ccf93135bc7e5b0c1cd5126ecf5f2672e22eed1556a0ab74abb87' },
  'linux-arm64': { file: `k6-v${K6_VERSION}-linux-arm64.tar.gz`, sha256: '7bb415f59d81ad649a86f6da6b3e1bd2e4e64e84909deef13e9bca70608abccb' },
  'darwin-x64': { file: `k6-v${K6_VERSION}-macos-amd64.zip`, sha256: 'e4ab42bf4546fb13d54008dee1d018a37ff74f74536da27496c12cc1dfedfd59' },
  'darwin-arm64': { file: `k6-v${K6_VERSION}-macos-arm64.zip`, sha256: '5715745adf4e5ebc92965b26b7785e54e685a370466448cb587b383330a24f20' },
  'win32-x64': { file: `k6-v${K6_VERSION}-windows-amd64.zip`, sha256: 'aaa90b3afc336faf90172c7addf45c4f41305f6f188e3d564f79466e80ac68e3' },
};

export const K6_RELEASE_BASE = `https://github.com/grafana/k6/releases/download/v${K6_VERSION}/`;

export function assetFor(platform: string = process.platform, arch: string = process.arch): { file: string; sha256: string; url: string } | null {
  const a = K6_ASSETS[`${platform}-${arch}`];
  return a ? { ...a, url: K6_RELEASE_BASE + a.file } : null;
}

export const exeName = (platform: string = process.platform) => (platform === 'win32' ? 'k6.exe' : 'k6');

export function sha256(buf: Buffer): string { return createHash('sha256').update(buf).digest('hex'); }

/** Throws unless the bytes have the expected sha256. */
export function verifySha256(buf: Buffer, expected: string): void {
  if (!/^[0-9a-f]{64}$/i.test(expected)) throw new Error('No valid checksum to verify the k6 download against.');
  const got = sha256(buf);
  if (got.toLowerCase() !== expected.toLowerCase()) throw new Error(`The k6 download does not match its published checksum (expected ${expected}, got ${got}). Nothing was installed.`);
}

/** Read a "sha256  name" checksums file. */
export function parseChecksums(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of text.split(/\r?\n/)) { const m = /^([0-9a-f]{64})\s+\*?(\S+)$/i.exec(l.trim()); if (m) out[m[2]] = m[1].toLowerCase(); }
  return out;
}

/* ---------- archives: just enough tar.gz and zip to take one file out ---------- */

/** The bytes of the file named `want` (basename) in a .tar.gz. */
export function fromTarGz(gz: Buffer, want: string): Buffer {
  const tar = zlib.gunzipSync(gz);
  let off = 0, longName = '';
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (a: number, n: number) => h.subarray(a, a + n).toString('utf8').replace(/\0.*$/s, '');
    let name = longName || (str(345, 155) ? `${str(345, 155)}/${str(0, 100)}` : str(0, 100));
    longName = '';
    const sizeField = h.subarray(124, 136);
    const size = sizeField[0] & 0x80 ? Number(sizeField.subarray(4).readBigUInt64BE(0)) : parseInt(str(124, 12).trim() || '0', 8);
    const type = String.fromCharCode(h[156] || 48);
    const data = tar.subarray(off + 512, off + 512 + size);
    if (type === 'L') longName = data.toString('utf8').replace(/\0.*$/s, '');
    else if ((type === '0' || type === '\0') && path.posix.basename(name) === want) return Buffer.from(data);
    name = '';
    off += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error(`${want} was not found in the archive.`);
}

/** The bytes of the file named `want` (basename) in a .zip (stored or deflated entries). */
export function fromZip(zip: Buffer, want: string): Buffer {
  // The end of central directory record: scan back from the end.
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a zip file.');
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('The zip file is damaged.');
    const method = zip.readUInt16LE(p + 10), csize = zip.readUInt32LE(p + 20), nameLen = zip.readUInt16LE(p + 28), extraLen = zip.readUInt16LE(p + 30), commentLen = zip.readUInt16LE(p + 32), local = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (path.posix.basename(name) !== want || name.endsWith('/')) continue;
    const lNameLen = zip.readUInt16LE(local + 26), lExtraLen = zip.readUInt16LE(local + 28);
    const data = zip.subarray(local + 30 + lNameLen + lExtraLen, local + 30 + lNameLen + lExtraLen + csize);
    if (method === 0) return Buffer.from(data);
    if (method === 8) return zlib.inflateRawSync(data);
    throw new Error(`Unsupported zip compression method ${method}.`);
  }
  throw new Error(`${want} was not found in the archive.`);
}

/* ---------- finding, probing, installing ---------- */

/** "k6 v2.4.0 (commit/…, go1.26, linux/amd64)" → "2.4.0" */
export function parseVersion(out: string): string | null {
  const m = /k6\s+v?(\d+\.\d+\.\d+[\w.-]*)/i.exec(out);
  return m ? m[1] : null;
}

export function probe(bin: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(bin, ['version'], { timeout: 10_000, windowsHide: true, env: { ...process.env, K6_NO_USAGE_REPORT: 'true' } }, (err, stdout) => resolve(err ? null : parseVersion(String(stdout))));
  });
}

export function installedPath(storageDir: string, platform: string = process.platform): string {
  return path.join(storageDir, 'k6', K6_VERSION, exeName(platform));
}

export interface K6Info { bin: string; version: string; source: 'setting' | 'path' | 'downloaded' }

/** The k6 to use, in order: the setting, the PATH, the downloaded copy. Null when there is none. */
export async function findK6(setting: string | undefined, storageDir: string): Promise<K6Info | null> {
  if (setting && setting.trim()) {
    const v = await probe(setting.trim());
    if (v) return { bin: setting.trim(), version: v, source: 'setting' };
  }
  const onPath = await probe(exeName());
  if (onPath) return { bin: exeName(), version: onPath, source: 'path' };
  const own = installedPath(storageDir);
  if (fs.existsSync(own)) { const v = await probe(own); if (v) return { bin: own, version: v, source: 'downloaded' }; }
  return null;
}

/** Install from an archive already in memory (checked first). Returns the binary's path. */
export function installFromArchive(buf: Buffer, asset: { file: string; sha256: string }, storageDir: string, platform: string = process.platform): string {
  verifySha256(buf, asset.sha256);
  const exe = exeName(platform);
  const bin = asset.file.endsWith('.zip') ? fromZip(buf, exe) : fromTarGz(buf, exe);
  const target = installedPath(storageDir, platform);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.part`;
  fs.writeFileSync(tmp, bin, { mode: 0o755 });
  fs.renameSync(tmp, target);
  if (platform !== 'win32') fs.chmodSync(target, 0o755);
  return target;
}

/** Download the pinned k6 for this computer, check it, unpack it. `fetchImpl` is injectable for tests. */
export async function downloadK6(storageDir: string, onProgress: (done: number, total: number) => void = () => undefined, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<string> {
  const asset = assetFor();
  if (!asset) throw new Error(`No k6 download for ${process.platform}/${process.arch}: install k6 yourself (https://grafana.com/docs/k6/latest/set-up/install-k6/) and set netPerf.k6.path, or put it on the PATH.`);
  const res = await fetchImpl(asset.url, { signal, redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Downloading k6 failed: HTTP ${res.status}.`);
  const total = Number(res.headers.get('content-length')) || 0;
  const chunks: Buffer[] = [];
  let done = 0;
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    chunks.push(Buffer.from(value));
    done += value.length;
    onProgress(done, total);
  }
  return installFromArchive(Buffer.concat(chunks), asset, storageDir);
}
