/** Getting k6: pinned checksums, verification, unpacking, installing, and the download with an injected fetch. */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { assetFor, downloadK6, exeName, fromTarGz, fromZip, installedPath, installFromArchive, K6_ASSETS, K6_RELEASE_BASE, K6_VERSION, parseChecksums, parseVersion, sha256, verifySha256 } from '../src/core/k6/k6bin';
import { tarGz, zip } from './helpers/archives';

const dir = mkdtempSync(join(tmpdir(), 'devvy-k6bin-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('pinned release', () => {
  it('has a checksum for every supported platform, and URLs on the k6 release page', () => {
    expect(K6_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    for (const [k, a] of Object.entries(K6_ASSETS)) {
      expect(a.sha256, k).toMatch(/^[0-9a-f]{64}$/);
      expect(a.file).toContain(`k6-v${K6_VERSION}-`);
    }
    expect(assetFor('linux', 'x64')).toMatchObject({ file: `k6-v${K6_VERSION}-linux-amd64.tar.gz`, url: `${K6_RELEASE_BASE}k6-v${K6_VERSION}-linux-amd64.tar.gz` });
    expect(assetFor('darwin', 'arm64')!.file).toBe(`k6-v${K6_VERSION}-macos-arm64.zip`);
    expect(assetFor('win32', 'x64')!.file).toBe(`k6-v${K6_VERSION}-windows-amd64.zip`);
    expect(assetFor('freebsd', 'x64')).toBeNull();
    expect(exeName('win32')).toBe('k6.exe');
    expect(installedPath('/s', 'linux')).toBe(join('/s', 'k6', K6_VERSION, 'k6'));
  });

  it('matches the published checksums file, when it is available locally', () => {
    const f = process.env.DEVVY_K6_CHECKSUMS;
    if (!f || !existsSync(f)) return;
    const sums = parseChecksums(readFileSync(f, 'utf8'));
    for (const a of Object.values(K6_ASSETS)) expect(sums[a.file], a.file).toBe(a.sha256);
  });

  it('reads checksum files and version output', () => {
    expect(parseChecksums('5a5ecf23529ccf93135bc7e5b0c1cd5126ecf5f2672e22eed1556a0ab74abb87  k6-a.tar.gz\r\nbad line\nAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA *k6-b.zip')).toEqual({ 'k6-a.tar.gz': '5a5ecf23529ccf93135bc7e5b0c1cd5126ecf5f2672e22eed1556a0ab74abb87', 'k6-b.zip': 'a'.repeat(64) });
    expect(parseVersion('k6 v2.4.0 (commit/dd9395906d, go1.26.11, linux/amd64)')).toBe('2.4.0');
    expect(parseVersion('k6 v1.0.0-rc1 (x)')).toBe('1.0.0-rc1');
    expect(parseVersion('nope')).toBeNull();
  });
});

describe('verification', () => {
  it('accepts the right sha256 and refuses anything else', () => {
    const b = Buffer.from('k6');
    expect(() => verifySha256(b, sha256(b))).not.toThrow();
    expect(() => verifySha256(b, sha256(b).toUpperCase())).not.toThrow();
    expect(() => verifySha256(b, sha256(Buffer.from('other')))).toThrow(/does not match/);
    expect(() => verifySha256(b, '')).toThrow(/No valid checksum/);
  });
});

describe('archives', () => {
  const bin = Buffer.from('#!/bin/sh\necho "k6 v9.9.9 (test)"\n');
  it('takes the binary out of a tar.gz, including long names', () => {
    const long = `${'d'.repeat(120)}/k6`;
    expect(fromTarGz(tarGz([{ name: 'k6-v/LICENSE', data: 'x' }, { name: 'k6-v/k6', data: bin }]), 'k6')).toEqual(bin);
    expect(fromTarGz(tarGz([{ name: '././@LongLink', data: long + '\0', type: 'L' }, { name: long.slice(0, 99), data: bin }]), 'k6')).toEqual(bin);
    expect(() => fromTarGz(tarGz([{ name: 'a', data: 'b' }]), 'k6')).toThrow(/not found/);
  });

  it('takes the binary out of a zip, stored or deflated', () => {
    expect(fromZip(zip([{ name: 'k6-v/README.md', data: 'r' }, { name: 'k6-v/k6.exe', data: bin }]), 'k6.exe')).toEqual(bin);
    expect(fromZip(zip([{ name: 'k6-v/', data: '' }, { name: 'k6-v/k6', data: bin, deflate: true }]), 'k6')).toEqual(bin);
    expect(() => fromZip(Buffer.from('not a zip at all, really not a zip'), 'k6')).toThrow(/Not a zip/);
  });

  it('reads the real release archives when they are available', () => {
    const d = process.env.DEVVY_K6_ARCHIVES;
    if (!d || !existsSync(d)) return;
    for (const [file, exe] of [[`k6-v${K6_VERSION}-linux-amd64.tar.gz`, 'k6'], [`k6-v${K6_VERSION}-macos-arm64.zip`, 'k6'], [`k6-v${K6_VERSION}-windows-amd64.zip`, 'k6.exe']]) {
      const p = join(d, file);
      if (!existsSync(p)) continue;
      const buf = readFileSync(p);
      verifySha256(buf, Object.values(K6_ASSETS).find((a) => a.file === file)!.sha256);
      const out = file.endsWith('.zip') ? fromZip(buf, exe) : fromTarGz(buf, exe);
      expect(out.length, file).toBeGreaterThan(10_000_000);
    }
  });
});

describe('install and download', () => {
  const bin = Buffer.from('#!/bin/sh\necho "k6 v9.9.9 (test)"\n');
  const archive = tarGz([{ name: 'k6-test/k6', data: bin }]);

  it('installs a verified archive into the storage folder, executable', () => {
    const p = installFromArchive(archive, { file: 'x.tar.gz', sha256: sha256(archive) }, dir, 'linux');
    expect(p).toBe(installedPath(dir, 'linux'));
    expect(readFileSync(p)).toEqual(bin);
    expect(statSync(p).mode & 0o111).not.toBe(0);
  });

  it('installs nothing when the checksum is wrong', () => {
    const other = mkdtempSync(join(tmpdir(), 'devvy-k6bin-bad-'));
    try {
      expect(() => installFromArchive(archive, { file: 'x.tar.gz', sha256: 'a'.repeat(64) }, other, 'linux')).toThrow(/does not match/);
      expect(existsSync(installedPath(other, 'linux'))).toBe(false);
    } finally { rmSync(other, { recursive: true, force: true }); }
  });

  it('downloads the pinned asset URL, reports progress, and refuses a tampered download', async () => {
    const asset = assetFor();
    if (!asset) return;
    const urls: string[] = [];
    const fakeFetch = (async (url: string) => {
      urls.push(String(url));
      return new Response(new Blob([new Uint8Array(archive)]).stream(), { status: 200, headers: { 'content-length': String(archive.length) } });
    }) as unknown as typeof fetch;
    const progress: number[] = [];
    await expect(downloadK6(dir, (d) => progress.push(d), undefined, fakeFetch)).rejects.toThrow(/does not match/);
    expect(urls).toEqual([asset.url]);
    expect(progress.at(-1)).toBe(archive.length);
    const notFound = (async () => new Response('no', { status: 404 })) as unknown as typeof fetch;
    await expect(downloadK6(dir, undefined, undefined, notFound)).rejects.toThrow(/HTTP 404/);
  });
});
