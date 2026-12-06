import { File as NodeFile } from 'node:buffer';
import { beforeAll, describe, expect, it } from 'vitest';
import { gunzipSync } from 'fflate';
import { ENCRYPTED_UNSUPPORTED, openArchive, setLibarchiveLoader, sniffArchive } from './_archive';
import { GNU_TAR_GZIPPED, ISO_GZIPPED, SEVEN_ZIP, SINGLE_GZ, TAR_BZ2, TAR_GZ_PAX, TAR_XZ, fromB64 } from './_archiveFixtures';
import { gunzipBlob, gzipName, isTarHeader, listTar, packTar, splitUstarName, tarParts } from './_tar';
import { createZip } from './zip';
import tool from './zip';

// libarchive runs in a browser worker in the app; here its Node build stands in. Files cross to the worker
// thread, so they are Node's own File objects rather than jsdom's.
beforeAll(() => { setLibarchiveLoader(() => import(/* @vite-ignore */ 'libarchive.js/dist/libarchive-node.mjs' as string) as any); });
const file = (bytes: Uint8Array, name: string) => new NodeFile([bytes as any], name) as unknown as File;
const text = async (b: Blob) => new TextDecoder().decode(await b.arrayBuffer());
const LONG_DIR = 'long-directory-name-'.repeat(6), LONG = `src/${LONG_DIR}/${'f'.repeat(90)}.txt`;

describe('archive detection', () => {
  it('names the format from the first bytes, not the file name', () => {
    expect(sniffArchive(fromB64(SEVEN_ZIP), 'x.zip')).toEqual({ kind: 'libarchive', format: '7-Zip' });
    expect(sniffArchive(fromB64(TAR_BZ2), 'a.tar.bz2')).toEqual({ kind: 'libarchive', format: 'TAR.BZ2' });
    expect(sniffArchive(fromB64(TAR_XZ), 'a.txz')).toEqual({ kind: 'libarchive', format: 'TAR.XZ' });
    expect(sniffArchive(fromB64(TAR_GZ_PAX), 'a.tgz')).toEqual({ kind: 'gzip', format: 'TAR.GZ' });
    expect(sniffArchive(gunzipSync(fromB64(GNU_TAR_GZIPPED)), 'a.bin')).toEqual({ kind: 'tar', format: 'TAR' });
    expect(sniffArchive(gunzipSync(fromB64(ISO_GZIPPED)), 'disc.bin')).toEqual({ kind: 'libarchive', format: 'ISO 9660' });
    expect(sniffArchive(new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00]), 'a').format).toBe('RAR 5');
    expect(sniffArchive(new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00]), 'a').format).toBe('RAR 4');
    expect(sniffArchive(new Uint8Array([0x28, 0xb5, 0x2f, 0xfd]), 'a.tar.zst').format).toBe('TAR.ZST');
    expect(sniffArchive(new TextEncoder().encode('just some text'), 'a.txt').kind).toBe('unknown');
  });
  it('refuses a file that is not an archive', async () => {
    await expect(openArchive(file(new TextEncoder().encode('just some text, long enough to read'), 'a.txt'))).rejects.toThrow(/not an archive that can be opened here/);
  });
});

describe('TAR reader and writer', () => {
  it('writes ustar with PAX headers for long and non-English names, and reads it back', async () => {
    expect(splitUstarName('a/b.txt')).toEqual({ name: 'a/b.txt', prefix: '' });
    expect(splitUstarName(`${'d'.repeat(120)}/${'f'.repeat(60)}`)).toEqual({ name: 'f'.repeat(60), prefix: 'd'.repeat(120) });
    expect(splitUstarName('x'.repeat(101))).toBe(null);
    expect(splitUstarName('café.txt')).toBe(null);
    const items = [
      { path: 'docs/readme.txt', data: new TextEncoder().encode('hello tar'), modified: Date.UTC(2026, 0, 2, 3, 4, 5) },
      { path: LONG, data: new Blob(['deep file']) },
      { path: 'docs/café ñ.txt', data: new Uint8Array(1500).fill(65) },
      { path: 'empty.bin', data: new Uint8Array(0) },
    ];
    const tar = await packTar(items, { folders: ['docs/empty-folder'] });
    expect(tar.size % 512).toBe(0);
    expect(isTarHeader(new Uint8Array(await tar.slice(0, 512).arrayBuffer()))).toBe(true);
    const list = await listTar(tar);
    expect(list.map((e) => [e.name, e.size, e.directory])).toEqual([['docs/empty-folder/', 0, true], ['docs/readme.txt', 9, false], [LONG, 9, false], ['docs/café ñ.txt', 1500, false], ['empty.bin', 0, false]]);
    expect(list[1].modified!.toISOString()).toBe('2026-01-02T03:04:05.000Z');
    expect(await text(tar.slice(list[2].offset, list[2].offset + list[2].size))).toBe('deep file');
    expect(tarParts([]).length).toBe(1);
  });
  it('makes TAR.GZ that gunzips to the same tar, and opens both through the archive browser', async () => {
    const items = [{ path: 'a/one.txt', data: new TextEncoder().encode('one '.repeat(5000)) }, { path: 'a/two.txt', data: new TextEncoder().encode('two') }];
    const tgz = await packTar(items, { gzip: true, level: 9 });
    expect(tgz.size).toBeLessThan(600);
    const a = await openArchive(file(new Uint8Array(await tgz.arrayBuffer()), 'made.tar.gz'));
    expect([a.format, a.engine]).toEqual(['TAR.GZ', 'tar']);
    expect(a.entries.map((e) => [e.name, e.size, e.packed, e.methodLabel])).toEqual([['a/one.txt', 20000, -1, 'GZ'], ['a/two.txt', 3, -1, 'GZ']]);
    const out = await a.extract(new Set(['a/two.txt']));
    expect(await text(out[0].blob)).toBe('two');
    const chunks: Uint8Array[] = [];
    await a.pipe('a/one.txt', new WritableStream({ write(c) { chunks.push(c); } }));
    expect(chunks.reduce((n, c) => n + c.length, 0)).toBe(20000);
    const plain = await openArchive(file(new Uint8Array(await (await packTar(items)).arrayBuffer()), 'made.bin'));
    expect([plain.format, plain.entries.length, plain.entries[0].methodLabel]).toEqual(['TAR', 2, 'Stored']);
  });
  it('reads tar written by other tools: PAX with a symbolic link, and GNU long names', async () => {
    const pax = await openArchive(file(fromB64(TAR_GZ_PAX), 't.tar.gz'));
    const names = pax.entries.filter((e) => !e.directory).map((e) => e.name).sort();
    expect(names).toEqual(['src/docs/café ñ.txt', 'src/docs/sub/notes.md', LONG, 'src/readme.txt'].sort());
    expect(pax.notes.join(' ')).toMatch(/1 link or special entry is not listed/);
    expect(pax.entries.find((e) => e.name === 'src/readme.txt')!.modified).toBeInstanceOf(Date);
    expect(await text((await pax.extract(new Set(['src/readme.txt'])))[0].blob)).toBe('hello archive\n');
    const gnu = await listTar(new Blob([gunzipSync(fromB64(GNU_TAR_GZIPPED)) as BlobPart]));
    expect(gnu.some((e) => e.name === LONG && e.size === 5)).toBe(true);
    expect(gnu.find((e) => e.type === '2')!.link).toBe('readme.txt');
  });
  it('reports a damaged tar and unpacks a single .gz file', async () => {
    const tar = new Uint8Array(await (await packTar([{ path: 'a.txt', data: new Uint8Array(600) }, { path: 'b.txt', data: new Uint8Array(10) }])).arrayBuffer());
    tar[1024 + 512 + 5] ^= 0xff;
    await expect(listTar(new Blob([tar as BlobPart]))).rejects.toThrow(/damaged after "a.txt"/);
    const gz = await openArchive(file(fromB64(SINGLE_GZ), 'whatever.gz'));
    expect([gz.format, gz.entries.length, gz.entries[0].name, gz.entries[0].size]).toEqual(['GZIP', 1, 'single.txt', 14]);
    expect(gzipName(fromB64(SINGLE_GZ))).toBe('single.txt');
    expect(await text((await gz.extract(null))[0].blob)).toBe('plain gz body\n');
    await expect(gunzipBlob(new Blob([fromB64(SINGLE_GZ).slice(0, 30) as BlobPart]))).rejects.toThrow(/damaged or cut short/);
  });
});

describe('libarchive formats', () => {
  const cases: [string, string, string][] = [[SEVEN_ZIP, 't.7z', '7-Zip'], [TAR_BZ2, 't.tar.bz2', 'TAR.BZ2'], [TAR_XZ, 't.tar.xz', 'TAR.XZ']];
  it('lists and extracts 7z, TAR.BZ2 and TAR.XZ', async () => {
    for (const [data, name, format] of cases) {
      const a = await openArchive(file(fromB64(data), name));
      expect([a.format, a.engine], name).toEqual([format, 'libarchive']);
      const files = a.entries.filter((e) => !e.directory);
      expect(files.map((e) => e.name).sort(), name).toEqual(['src/docs/café ñ.txt', 'src/docs/sub/notes.md', LONG, 'src/readme.txt'].sort());
      expect(files.find((e) => e.name === 'src/docs/sub/notes.md'), name).toMatchObject({ size: 136, packed: -1, crc: -1, modified: null, methodLabel: format.replace('TAR.', '') });
      expect(a.notes.join(' '), name).toMatch(/Read by libarchive in memory/);
      expect(a.notes.join(' '), name).toMatch(/1 link or special entry is not listed/);
      const out = await a.extract(new Set(['src/readme.txt', LONG]));
      expect(out.map((f) => f.name).sort(), name).toEqual([LONG, 'src/readme.txt'].sort());
      expect(await text(out.find((f) => f.name === 'src/readme.txt')!.blob), name).toBe('hello archive\n');
      expect(await a.checkPassword('anything'), name).toBe(true);
      await a.close();
      await expect(a.extract(null), name).rejects.toThrow(/closed/);
    }
  }, 30000);
  it('reads an ISO 9660 disc image', async () => {
    const a = await openArchive(file(gunzipSync(fromB64(ISO_GZIPPED)), 'disc.iso'));
    expect(a.format).toBe('ISO 9660');
    const files = a.entries.filter((e) => !e.directory);
    expect(files.length).toBeGreaterThanOrEqual(2);
    const readme = files.find((e) => /readme\.txt$/i.test(e.name))!;
    expect(await text((await a.extract(new Set([readme.name])))[0].blob)).toBe('hello archive\n');
    await a.close();
  }, 30000);
  it('opens a password-protected ZIP through zip.js and explains what cannot be opened', async () => {
    const zip = await createZip([{ name: 'secret.txt', bytes: new TextEncoder().encode('zip body') }], 6, '', 'pw');
    const a = await openArchive(file(zip, 'x.bin'));
    expect([a.format, a.engine, a.entries[0].encrypted, a.entries[0].cipher]).toEqual(['ZIP', 'zip', true, 'AES-256']);
    expect(await a.checkPassword('bad')).toBe(false);
    expect(await text((await a.extract(null, { password: 'pw' }))[0].blob)).toBe('zip body');
    await a.close();
    await expect(openArchive(file(new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0x24, 0x00, 0x01, 0x00, 0x00, 0x99, 0xe9, 0xd8, 0x51]), 'a.tar.zst'))).rejects.toThrow(/Zstandard archives cannot be opened/);
    await expect(openArchive(file(fromB64(TAR_BZ2).slice(0, 60), 'cut.tar.bz2'))).rejects.toThrow(/could not be read|No files could be read|single BZIP2/);
    expect(ENCRYPTED_UNSUPPORTED).toMatch(/cannot decrypt 7z or RAR/);
  }, 30000);
});

describe('the archives screen', () => {
  it('keeps its ids and gains search entries for the other formats', () => {
    expect(tool.id).toBe('zip-tools');
    expect(tool.aliases!.map((a) => a.id)).toEqual(['zip-create', 'zip-browser', 'zip-tool', 'archive-extractor', 'tar-extract', 'tar-create']);
    expect(tool.help!.notes!.join(' ')).toMatch(/Encrypted 7z and RAR archives cannot be decrypted/);
  });
});
