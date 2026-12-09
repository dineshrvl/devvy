import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  KEY_HEADER, binaryPath, checkEntries, checkTree, compareVersions, dataDir, download, engineFetch, engineHeaders, freePort,
  healthy, installedEngine, isLocalUrl, makeKey, parseEngineInfo, parseEngineLine, pickAsset, platformKey, readEngineInfo,
  sha256Matches, sizeLabel, unsafeEntry, unzipSafely, verifySha256, installDirName, pendingEngine, readRecord, updateAction, updateCheckDue,
  updateNeeded, writeRecord, UPDATE_CHECK_MS, probe, isCurrentEngine, proxyEnv, Tail, moveDir, networkReason,
} from '../../src/engineUtil';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-engine-test-'));
const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');
const SHA = 'a'.repeat(64);

describe('platform and release asset', () => {
  it('maps platform and arch to the release names', () => {
    expect(platformKey('win32', 'x64')).toBe('windows-x64');
    expect(platformKey('win32', 'arm64')).toBe('windows-x64');
    expect(platformKey('darwin', 'arm64')).toBe('macos-arm64');
    expect(platformKey('darwin', 'x64')).toBe('macos-x64');
    expect(platformKey('linux', 'x64')).toBe('linux-x64');
    expect(platformKey('linux', 'arm64')).toBeUndefined();
    expect(platformKey('freebsd', 'x64')).toBeUndefined();
  });

  const manifest = {
    version: '2.0.0',
    assets: {
      'linux-x64': { url: 'https://example.com/l.zip', sha256: SHA.toUpperCase(), size: 107_000_000 },
      'macos-arm64': { url: 'https://example.com/m.zip', sha256: SHA },
      'windows-x64': { url: 'http://example.com/w.zip', sha256: SHA },
      'macos-x64': { url: 'https://example.com/x.zip', sha256: 'nope' },
    },
  };
  it('picks the asset for this computer', () => {
    const p = pickAsset(manifest, 'linux', 'x64');
    expect(p).toEqual({ version: '2.0.0', platform: 'linux-x64', asset: { url: 'https://example.com/l.zip', sha256: SHA, size: 107_000_000 } });
    expect(pickAsset(manifest, 'darwin', 'arm64').asset.size).toBeUndefined();
  });
  it('refuses http downloads, bad checksums, missing platforms and bad manifests', () => {
    expect(() => pickAsset(manifest, 'win32', 'x64')).toThrow(/https/);
    expect(() => pickAsset(manifest, 'darwin', 'x64')).toThrow(/checksum/);
    expect(() => pickAsset({ version: '2.0.0', assets: {} }, 'darwin', 'x64')).toThrow('The Devvy engine is not available for Intel Macs yet.');
    expect(() => pickAsset({ version: '2.0.0', assets: {} }, 'darwin', 'arm64')).toThrow(/Apple silicon/);
    expect(() => pickAsset(manifest, 'freebsd' as NodeJS.Platform, 'x64')).toThrow('The Devvy engine is not available for freebsd on x64 yet.');
    try { pickAsset({ version: '2.0.0', assets: {} }, 'linux', 'x64'); } catch (e) { expect((e as Error).name).toBe('NoEngineBuild'); }
    expect(() => pickAsset({ version: '2.0.0', assets: {} }, 'linux', 'x64')).toThrow("The Devvy engine is not available for Linux on x64 yet.");
    expect(() => pickAsset(manifest, 'linux', 'arm64')).toThrow('The Devvy engine is not available for Linux on arm64 yet.');
    expect(() => pickAsset(undefined, 'linux', 'x64')).toThrow(/could not be read/);
    expect(() => pickAsset({ version: '../x', assets: manifest.assets }, 'linux', 'x64')).toThrow(/could not be read/);
  });
  it('describes the download size', () => {
    expect(sizeLabel(107_412_000)).toBe('about 107 MB');
    expect(sizeLabel(undefined)).toBe('about 100 MB');
  });
});

describe('sha256', () => {
  it('compares digests in constant time and fails closed', () => {
    expect(sha256Matches(SHA, SHA.toUpperCase())).toBe(true);
    expect(sha256Matches(SHA, 'b'.repeat(64))).toBe(false);
    expect(sha256Matches(SHA, '')).toBe(false);
    expect(sha256Matches(SHA, 'a'.repeat(63))).toBe(false);
  });
  it('verifies a file', async () => {
    const d = tmp();
    const f = path.join(d, 'x.zip');
    fs.writeFileSync(f, 'engine bytes');
    await expect(verifySha256(f, sha('engine bytes'))).resolves.toBeUndefined();
    await expect(verifySha256(f, sha('other bytes'))).rejects.toThrow(/does not match/);
    await expect(verifySha256(f, '')).rejects.toThrow(/does not match/);
  });
});

describe('engine.json', () => {
  const good = { url: 'http://127.0.0.1:5123/', port: 5123, key: 'k', pid: process.pid, version: '2.0.0', owner: 'desktop', started: 1 };
  it('parses a valid record and rejects others', () => {
    expect(parseEngineInfo(JSON.stringify(good))).toMatchObject({ url: 'http://127.0.0.1:5123', key: 'k', pid: process.pid, owner: 'desktop' });
    expect(parseEngineInfo('not json')).toBeUndefined();
    expect(parseEngineInfo(JSON.stringify({ ...good, key: '' }))).toBeUndefined();
    expect(parseEngineInfo(JSON.stringify({ ...good, pid: 0 }))).toBeUndefined();
    // The key must never be sent off this computer, whatever the file says.
    expect(parseEngineInfo(JSON.stringify({ ...good, url: 'http://evil.example:5123' }))).toBeUndefined();
    expect(parseEngineInfo(JSON.stringify({ ...good, url: 'https://127.0.0.1:5123' }))).toBeUndefined();
    expect(isLocalUrl('http://localhost:1')).toBe(true);
  });
  it('reads it only when its process is alive', () => {
    const d = tmp();
    expect(readEngineInfo(d)).toBeUndefined();
    fs.writeFileSync(path.join(d, 'engine.json'), JSON.stringify(good));
    expect(readEngineInfo(d)?.pid).toBe(process.pid);
    expect(readEngineInfo(d, () => false)).toBeUndefined();
    fs.writeFileSync(path.join(d, 'engine.json'), JSON.stringify({ ...good, pid: 2 ** 22 + 12345 }));
    expect(readEngineInfo(d)).toBeUndefined();
  });
  it('finds the data dir like backend/engine.py', () => {
    expect(dataDir({ DEVVY_DATA_DIR: '/x' }, 'linux', '/h')).toBe('/x');
    expect(dataDir({}, 'linux', '/h')).toBe(path.join('/h', '.local', 'share', 'devvy-studio'));
    expect(dataDir({ XDG_DATA_HOME: '/xdg' }, 'linux', '/h')).toBe(path.join('/xdg', 'devvy-studio'));
    expect(dataDir({}, 'darwin', '/h')).toBe(path.join('/h', 'Library', 'Application Support', 'Devvy Studio'));
    expect(dataDir({ APPDATA: '/appdata' }, 'win32', '/h')).toBe(path.join('/appdata', 'Devvy Studio'));
  });
  it('reads the lines the engine prints', () => {
    expect(parseEngineLine('{"ready": true, "url": "http://127.0.0.1:1", "pid": 3, "version": "2.0.0"}\n')?.ready).toBe(true);
    expect(parseEngineLine('{"already_running": true}')?.already_running).toBe(true);
    expect(parseEngineLine('INFO: started')).toBeUndefined();
  });
});

describe('installed engines', () => {
  it('finds the newest unpacked version', () => {
    const d = tmp();
    expect(installedEngine(d, 'linux')).toBeUndefined();
    for (const v of ['2.9.0', '2.10.0', '3.0.0']) fs.mkdirSync(path.dirname(binaryPath(d, v, 'linux')), { recursive: true });
    for (const v of ['2.9.0', '2.10.0']) fs.writeFileSync(binaryPath(d, v, 'linux'), '');
    fs.mkdirSync(path.join(d, 'engine', '.download-3.1.0-x'));
    // 3.0.0 has no binary (half unpacked): skipped.
    expect(installedEngine(d, 'linux')).toEqual({ version: '2.10.0', bin: binaryPath(d, '2.10.0', 'linux'), dir: '2.10.0' });
    expect(binaryPath('/s', '1.0.0', 'win32')).toMatch(/devvy-engine[\\/]devvy-engine\.exe$/);
    expect(compareVersions('2.10.0', '2.9.1')).toBeGreaterThan(0);
  });

  const A = 'a'.repeat(64), B = 'b'.repeat(64);
  it('keeps one folder per build and follows current.json and pending.json', () => {
    const d = tmp();
    const dirA = installDirName('2.0.0', A), dirB = installDirName('2.0.0', B);
    expect(dirA).toBe('2.0.0+aaaaaaaaaaaa');
    for (const dir of ['2.0.0', dirA, dirB]) { fs.mkdirSync(path.dirname(binaryPath(d, dir, 'linux')), { recursive: true }); fs.writeFileSync(binaryPath(d, dir, 'linux'), ''); }
    writeRecord(d, 'current', { dir: dirA, version: '2.0.0', sha256: A });
    expect(installedEngine(d, 'linux')).toEqual({ version: '2.0.0', bin: binaryPath(d, dirA, 'linux'), dir: dirA, sha256: A });
    expect(pendingEngine(d, 'linux')).toBeUndefined();
    writeRecord(d, 'pending', { dir: dirB, version: '2.0.0', sha256: B });
    expect(pendingEngine(d, 'linux')?.dir).toBe(dirB);
    // A pending record whose files are gone counts as nothing.
    fs.rmSync(path.join(d, 'engine', dirB), { recursive: true });
    expect(pendingEngine(d, 'linux')).toBeUndefined();
    writeRecord(d, 'pending', undefined);
    expect(readRecord(d, 'pending')).toBeUndefined();
    // Without current.json (an install from before builds were told apart): the folder found, no sha256.
    writeRecord(d, 'current', undefined);
    expect(installedEngine(d, 'linux')?.sha256).toBeUndefined();
  });
  it('decides when an installed engine is out of date', () => {
    expect(updateNeeded(undefined, { version: '2.0.0', sha256: A })).toBe(true);
    // Same version, another build: update. Same build: not.
    expect(updateNeeded({ version: '2.0.0', sha256: A }, { version: '2.0.0', sha256: B })).toBe(true);
    expect(updateNeeded({ version: '2.0.0', sha256: A }, { version: '2.0.0', sha256: A.toUpperCase() })).toBe(false);
    // Installed before builds were told apart (build 11): unknown build, update.
    expect(updateNeeded({ version: '2.0.0' }, { version: '2.0.0', sha256: A })).toBe(true);
    expect(updateNeeded({ version: '2.0.0', sha256: A }, { version: '2.1.0', sha256: A })).toBe(true);
    // Never downgrade, whatever the build.
    expect(updateNeeded({ version: '2.1.0', sha256: A }, { version: '2.0.0', sha256: B })).toBe(false);
    expect(updateNeeded({ version: '2.1.0' }, { version: '2.0.0', sha256: B })).toBe(false);
  });
  it('checks at most once a day and does not retry a build that failed to start', () => {
    const now = 1_000_000_000_000;
    expect(updateCheckDue(undefined, now)).toBe(true);
    expect(updateCheckDue(now - 60_000, now)).toBe(false);
    expect(updateCheckDue(now - UPDATE_CHECK_MS, now)).toBe(true);
    expect(updateCheckDue(now + 60_000, now)).toBe(true); // clock moved back
    const latest = { version: '2.0.0', sha256: B };
    expect(updateAction({ installed: { version: '2.0.0', sha256: B }, latest })).toBe('none');
    expect(updateAction({ installed: { version: '2.0.0', sha256: A }, latest })).toBe('download');
    expect(updateAction({ installed: { version: '2.0.0' }, latest })).toBe('download');
    expect(updateAction({ installed: { version: '2.0.0', sha256: A }, pending: { sha256: B }, latest })).toBe('offer');
    expect(updateAction({ installed: { version: '2.0.0', sha256: A }, pending: { sha256: 'c'.repeat(64) }, latest })).toBe('download');
    expect(updateAction({ installed: { version: '2.0.0', sha256: A }, latest, failedSha: B })).toBe('none');
  });
});

describe('zip-slip guard', () => {
  it('flags unsafe entry names', () => {
    expect(unsafeEntry('devvy-engine/devvy-engine')).toBeUndefined();
    expect(unsafeEntry('devvy-engine/_internal/a..b.so')).toBeUndefined();
    expect(unsafeEntry('../evil')).toMatch(/leaves/);
    expect(unsafeEntry('devvy-engine/../../evil')).toMatch(/leaves/);
    expect(unsafeEntry('devvy-engine\\..\\evil')).toMatch(/leaves/);
    expect(unsafeEntry('/etc/passwd')).toMatch(/absolute/);
    expect(unsafeEntry('C:/Windows/x')).toMatch(/absolute/);
    expect(unsafeEntry('a\0b')).toMatch(/NUL/);
    expect(() => checkEntries(['devvy-engine/', 'devvy-engine/x', '../x'])).toThrow(/unsafe/);
  });
  it('refuses links that leave the folder', () => {
    if (process.platform === 'win32') return;
    const d = tmp();
    fs.mkdirSync(path.join(d, 'a'));
    fs.symlinkSync('../a', path.join(d, 'a', 'ok'));
    expect(() => checkTree(d)).not.toThrow();
    fs.symlinkSync('/etc', path.join(d, 'a', 'out'));
    expect(() => checkTree(d)).toThrow(/outside/);
  });

  const python = (() => { try { execFileSync('python3', ['-c', 'print(1)']); return true; } catch { return false; } })();
  const makeZip = (zip: string, entries: Record<string, string>) => execFileSync('python3', ['-I', '-c',
    'import sys,json,zipfile\nz=zipfile.ZipFile(sys.argv[1],"w")\nfor k,v in json.loads(sys.argv[2]).items(): z.writestr(k,v)\nz.close()', zip, JSON.stringify(entries)]);

  it.skipIf(!python || process.platform === 'win32')('unpacks a good zip and refuses a zip-slip one', async () => {
    const d = tmp();
    const good = path.join(d, 'good.zip');
    makeZip(good, { 'devvy-engine/devvy-engine': '#!/bin/sh\n', 'devvy-engine/_internal/lib.so': 'x' });
    const out = path.join(d, 'out');
    await unzipSafely(good, out);
    expect(fs.readFileSync(path.join(out, 'devvy-engine', 'devvy-engine'), 'utf8')).toBe('#!/bin/sh\n');

    const bad = path.join(d, 'bad.zip');
    makeZip(bad, { 'devvy-engine/devvy-engine': 'x', '../escaped.txt': 'pwned' });
    await expect(unzipSafely(bad, path.join(d, 'out2'))).rejects.toThrow(/unsafe/);
    expect(fs.existsSync(path.join(d, 'escaped.txt'))).toBe(false);
  });
});

describe('talking to the engine', () => {
  let server: http.Server;
  let base = '';
  const seen: Record<string, string | undefined> = {};
  const payload = Buffer.from('x'.repeat(200_000));
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      seen[req.url!] = req.headers[KEY_HEADER.toLowerCase()] as string | undefined;
      if (req.url === '/api/') { res.end('{"message":"Developer Productivity Suite API"}'); return; }
      if (req.url === '/new/api/') { res.end('{"message":"Developer Productivity Suite API","engine":"devvy","version":"2.0.0","api":2}'); return; }
      if (req.url === '/stall') { res.setHeader('content-length', 100); res.write('x'); return; }
      if (req.url === '/zip') { res.setHeader('content-length', payload.length); res.end(payload); return; }
      if (req.url === '/api/license/status') {
        if (seen[req.url] !== 'secret') { res.statusCode = 401; res.end('{"code":"engine_key_required"}'); return; }
        res.end('{"pro":true}');
        return;
      }
      res.statusCode = 404; res.end();
    });
    const port = await freePort();
    await new Promise<void>((r) => server.listen(port, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${port}`;
  });
  afterAll(() => { server.close(); });

  it('adds the key header only when there is a key', async () => {
    expect(engineHeaders('k')).toEqual({ [KEY_HEADER]: 'k' });
    expect(engineHeaders(undefined, { Accept: 'x' })).toEqual({ Accept: 'x' });
    expect((await engineFetch(`${base}/api/license/status`, undefined)).status).toBe(401);
    const r = await engineFetch(`${base}/api/license/status`, 'secret', { headers: { Accept: 'application/json' } });
    expect(r.status).toBe(200);
    expect(seen['/api/license/status']).toBe('secret');
  });
  it('checks health without the key', async () => {
    expect(await healthy(base)).toBe(true);
    expect(seen['/api/']).toBeUndefined();
    expect(await healthy(`http://127.0.0.1:${await freePort()}`, 500)).toBe(false);
  });
  it('downloads with progress and returns the sha256', async () => {
    const dest = path.join(tmp(), 'e.zip');
    const seenProgress: number[] = [];
    const digest = await download(`${base}/zip`, dest, (done, total) => { seenProgress.push(done); expect(total).toBe(payload.length); });
    expect(digest).toBe(sha(payload));
    expect(fs.statSync(dest).size).toBe(payload.length);
    expect(seenProgress.at(-1)).toBe(payload.length);
    await expect(download(`${base}/missing`, dest)).rejects.toThrow(/404/);
  });
  it('tells a current engine from an old backend at the same address', async () => {
    // The removed desktop app's backend answers the health check without saying which engine it is.
    const old = await probe(base);
    expect(old.ok).toBe(true);
    expect(isCurrentEngine(old)).toBe(false);
    const cur = await probe(`${base}/new`);
    expect(cur).toMatchObject({ ok: true, engine: 'devvy', version: '2.0.0', api: 2 });
    expect(isCurrentEngine(cur)).toBe(true);
    expect(isCurrentEngine({ ok: true, engine: 'devvy', api: 1 })).toBe(false);
    expect((await probe(`http://127.0.0.1:${await freePort()}`, 500)).ok).toBe(false);
  });
  it('gives up on a download that stops sending data, with a reason', async () => {
    const dest = path.join(tmp(), 'e.zip');
    await expect(download(`${base}/stall`, dest, undefined, undefined, fetch, 300)).rejects.toThrow(/no data for 0 seconds|no data/);
    await expect(download(`http://127.0.0.1:${await freePort()}/x`, dest)).rejects.toThrow(/failed: .*refused/);
  });
  it('makes 32-byte base64url keys', () => {
    const k = makeKey();
    expect(k).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(k, 'base64url')).toHaveLength(32);
    expect(makeKey()).not.toBe(k);
  });
});

describe('engine process and files', () => {
  it('passes VS Code\'s proxy to the engine, never for loopback, and keeps the user\'s own', () => {
    const e = proxyEnv({}, 'http://proxy.corp:8080', ['*.corp']);
    expect(e.HTTPS_PROXY).toBe('http://proxy.corp:8080');
    expect(e.https_proxy).toBe('http://proxy.corp:8080');
    expect(e.NO_PROXY.split(',')).toEqual(expect.arrayContaining(['*.corp', 'localhost', '127.0.0.1', '::1']));
    const own = proxyEnv({ HTTPS_PROXY: 'http://mine:1', NO_PROXY: 'internal' }, 'http://vscode:2');
    expect(own.HTTPS_PROXY).toBeUndefined();
    expect(own.NO_PROXY.split(',')).toEqual(expect.arrayContaining(['internal', '127.0.0.1']));
    expect(proxyEnv({}, '')).toEqual({});
  });
  it('keeps the last lines the engine printed', () => {
    const t = new Tail(3);
    t.push('a\nb\n\nc\nd');
    expect(t.text()).toBe('b | c | d');
  });
  it('moves a folder, waiting while it is busy', async () => {
    const d = tmp();
    fs.mkdirSync(path.join(d, 'from'));
    fs.writeFileSync(path.join(d, 'from', 'f'), 'x');
    await moveDir(path.join(d, 'from'), path.join(d, 'to'));
    expect(fs.readFileSync(path.join(d, 'to', 'f'), 'utf8')).toBe('x');
  });
  it('explains network failures', () => {
    const err = Object.assign(new TypeError('fetch failed'), { cause: { code: 'SELF_SIGNED_CERT_IN_CHAIN' } });
    expect(networkReason(err)).toMatch(/inspects HTTPS/);
    expect(networkReason(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }))).toMatch(/http\.proxy/);
  });
});
