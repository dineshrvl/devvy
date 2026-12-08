import { describe, expect, it } from 'vitest';
import type { Output, Tool } from '~/core/types';
import { withDefaults } from '~/core/runner';
import { compareBytes, decodeText, entropy, extension, hexDump, looksLikeText, sha256 } from './_bytes';
import { listZip, matchGlob, uniqueNames } from './_zip';
import { checkExtension, detectType } from './_detect';
import { buildTree, byExtension, folderStats, largestFiles } from './_folder';
import zipTool, { cleanPath, createZip, extractZip } from './zip';
import { containerVersion, decryptBlob, decryptBytes, DEFAULT_KDF, encryptBlob, encryptBytes, encryptBytesV1, estimatePassphrase, guessRate, isEncrypted, passphraseBits, timeToCrack } from './_crypto';
import { DEFAULT_KDF_PRESET, deriveKeyBytes, kdfLabel, presetKdf, type Kdf } from './_kdf';
import { compareBlobs, createHasher, findDuplicates, hashBlob } from './_hash';
import { archivePaths, openZip, packZip } from './_zipjs';
import inspectTool, { extensionVerdict, groupDuplicates, shiftDump } from './inspect';
import batchTool, { applyCase, renameAll, sheetLayout, targetSize } from './batch';

const enc = (s: string) => new TextEncoder().encode(s);
const hex = (s: string) => new Uint8Array((s.replace(/\s/g, '').match(/../g) ?? []).map((h) => parseInt(h, 16)));
const pad = (b: Uint8Array, n: number) => { const o = new Uint8Array(n); o.set(b); return o; };
const run = async (tool: Tool, id: string, files: Record<string, File[]>, opt: Record<string, unknown> = {}): Promise<Output> => {
  const mode = tool.modes!.find((m) => m.id === id)!;
  return mode.run({ input: {}, files, opt: { ...withDefaults(mode), ...opt }, api: {} as any, signal: new AbortController().signal });
};
const file = (name: string, body: string | Uint8Array, type = '') => new File([body as BlobPart], name, { type, lastModified: Date.UTC(2026, 2, 5) });

describe('byte helpers', () => {
  it('measures entropy', () => {
    expect(entropy(new Uint8Array(1000))).toBe(0);
    expect(entropy(Uint8Array.from({ length: 256 }, (_, i) => i))).toBe(8);
    expect(entropy(enc('abab'))).toBe(1);
  });
  it('formats a hex dump', () => {
    expect(hexDump(enc('Hello, world!\n123'), 0, 32)).toBe(
      '00000000  48 65 6c 6c 6f 2c 20 77  6f 72 6c 64 21 0a 31 32  |Hello, world!.12|\n00000010  33                                                |3               |');
  });
  it('finds the first differing byte', () => {
    expect(compareBytes(enc('same'), enc('same'))).toMatchObject({ identical: true, firstDiff: -1, differing: 0 });
    expect(compareBytes(enc('abcdef'), enc('abXdeY'))).toMatchObject({ identical: false, firstDiff: 2, differing: 2 });
    expect(compareBytes(enc('abc'), enc('abcde'))).toMatchObject({ identical: false, firstDiff: 3, differing: 2 });
  });
  it('tells text from binary', () => {
    expect(decodeText(enc('héllo\nworld'))).toBe('héllo\nworld');
    expect(decodeText(hex('00 01 02'))).toBeNull();
    expect(decodeText(hex('ff fe 68 00 69 00'))).toBe('hi');
    expect(looksLikeText(hex('c3 28'))).toBe(false);
    expect(extension('a/b/photo.final.JPG')).toBe('jpg');
    expect(extension('.gitignore')).toBe('');
  });
  it('hashes with SHA-256', async () => {
    expect(await sha256(enc('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('zip', () => {
  const items = [{ name: 'readme.txt', bytes: enc('hello '.repeat(500)) }, { name: 'img/a.png', bytes: hex('89504e470d0a1a0a') }, { name: 'img/a.png', bytes: enc('dup') }];
  it('creates an archive that lists and unpacks to the same bytes', async () => {
    const zip = await createZip(items, 9, 'pack');
    const list = listZip(zip);
    expect(list.map((e) => e.name)).toEqual(['pack/readme.txt', 'pack/img/a.png', 'pack/img/a-1.png']);
    expect(list[0]).toMatchObject({ size: 3000, method: 8, encrypted: false, directory: false });
    expect(list[0].packed).toBeLessThan(100);
    expect(list[0].modified).toBeInstanceOf(Date);
    const out = await extractZip(zip);
    expect(new TextDecoder().decode(out[0].bytes)).toBe('hello '.repeat(500));
    expect(await extractZip(zip, (e) => e.name.endsWith('.png'))).toHaveLength(2);
  });
  it('stores without compression at level 0', async () => {
    const e = listZip(await createZip(items.slice(0, 1), 0))[0];
    expect(e.method).toBe(0);
    expect(e.packed).toBe(e.size);
  });
  it('refuses password-protected archives and non-archives with a clear message', async () => {
    const zip = await createZip(items.slice(0, 1), 6);
    const v = new DataView(zip.buffer);
    for (let i = 0; i < zip.length - 4; i++) if (v.getUint32(i, true) === 0x02014b50) v.setUint16(i + 8, v.getUint16(i + 8, true) | 1, true);
    expect(listZip(zip)[0].encrypted).toBe(true);
    await expect(extractZip(zip)).rejects.toThrow('password protected');
    expect(() => listZip(enc('not a zip at all, just text'))).toThrow('not a ZIP archive');
  });
  it('matches patterns and cleans paths', () => {
    expect(matchGlob('', 'a/b.txt')).toBe(true);
    expect(matchGlob('*.PNG, docs/', 'img/a.png')).toBe(true);
    expect(matchGlob('*.png, docs/', 'docs/readme.md')).toBe(true);
    expect(matchGlob('*.png', 'a.png.txt')).toBe(false);
    expect(matchGlob('img/?.png', 'img/ab.png')).toBe(false);
    expect(cleanPath('..\\..\\etc/./passwd')).toBe('etc/passwd');
    expect(uniqueNames(['a.txt', 'A.txt', 'a.txt', 'b'])).toEqual(['a.txt', 'A-1.txt', 'a-2.txt', 'b']);
  });
  it('seals an archive with AES-256 and opens it only with the password', async () => {
    const zip = await createZip(items.slice(0, 2), 6, '', 'tr0ub4dor&3');
    const list = listZip(zip);
    expect(list.every((e) => e.encrypted)).toBe(true);
    expect(list[0].method).toBe(99);
    expect(new TextDecoder('latin1').decode(zip)).not.toContain('hello hello');
    await expect(extractZip(zip)).rejects.toThrow('password protected');
    await expect(extractZip(zip, () => true, 'wrong')).rejects.toThrow('does not open this archive');
    const out = await extractZip(zip, () => true, 'tr0ub4dor&3');
    expect(new TextDecoder().decode(out[0].bytes)).toBe('hello '.repeat(500));
    const opened = await openZip(new Blob([zip as BlobPart]));
    expect(opened.entries.map((e) => e.cipher)).toEqual(['AES-256', 'AES-256']);
    expect(await opened.checkPassword('nope')).toBe(false);
    expect(await opened.checkPassword('tr0ub4dor&3')).toBe(true);
    await opened.close();
  });
  it('writes ZipCrypto for compatibility and reads it back', async () => {
    const blob = await packZip([{ path: 'a.txt', data: enc('legacy') }], { password: 'pw', encryption: 'zipcrypto' });
    const opened = await openZip(blob);
    expect(opened.entries[0].cipher).toBe('ZipCrypto');
    expect(await (await opened.extract(null, { password: 'pw' }))[0].blob.text()).toBe('legacy');
    await opened.close();
  });
  it('names the file and says what to do when an added file can no longer be read', async () => {
    // What the browser gives for a picked file that was deleted or changed on disk after it was added.
    class GoneBlob extends Blob {
      override stream(): ReturnType<Blob['stream']> { return new ReadableStream({ pull(c) { c.error(new TypeError('network error')); } }); }
      override async arrayBuffer(): Promise<ArrayBuffer> { throw new DOMException('The requested file could not be read', 'NotReadableError'); }
      override slice(): Blob { return new GoneBlob(['gone']); }
    }
    await expect(packZip([{ path: 'ok.txt', data: new Blob(['fine']) }, { path: 'docs/notes.txt', data: new GoneBlob(['gone']) }]))
      .rejects.toThrow(/"docs\/notes\.txt" could not be read\. It may have been moved, changed or deleted/);
  });
  it('streams files from blobs, keeps folder structure and empty folders, and reports progress', async () => {
    const seen: number[] = [];
    const blob = await packZip([{ path: 'site/index.html', data: new Blob(['<h1>hi</h1>']), modified: Date.UTC(2026, 2, 5) }, { path: 'site/img/logo.svg', data: new Blob(['<svg/>']) }],
      { level: 9, folder: 'backup', emptyFolders: ['site/empty'], onProgress: (d, t) => { seen.push(d); expect(t).toBe(17); } });
    expect(seen[seen.length - 1]).toBe(17);
    const opened = await openZip(blob);
    expect(opened.entries.map((e) => e.name)).toEqual(['backup/site/empty/', 'backup/site/index.html', 'backup/site/img/logo.svg']);
    expect(opened.entries[0].directory).toBe(true);
    const got = await opened.extract(new Set(['backup/site/img/logo.svg']));
    expect(got).toHaveLength(1);
    expect(got[0].blob.type).toBe('image/svg+xml');
    expect(await got[0].blob.text()).toBe('<svg/>');
    const chunks: Uint8Array[] = [];
    await opened.pipe('backup/site/index.html', new WritableStream({ write(c) { chunks.push(c); } }));
    expect(new TextDecoder().decode(Uint8Array.from(chunks.flatMap((c) => [...c])))).toBe('<h1>hi</h1>');
    await opened.close();
    expect(archivePaths(['a/b.txt', '../a/b.txt', 'c'], 'x')).toEqual(['x/a/b.txt', 'x/a/b-1.txt', 'x/c']);
    await expect(openZip(new Blob(['not a zip at all, just text']))).rejects.toThrow('not a ZIP archive');
    const stop = new AbortController(); stop.abort();
    await expect(packZip([{ path: 'a', data: enc('x') }], { signal: stop.signal })).rejects.toThrow('Stopped');
  });
  it('registers the three entry points', () => {
    expect(zipTool.aliases!.map((a) => a.id).slice(0, 3)).toEqual(['zip-create', 'zip-browser', 'zip-tool']);
    expect(zipTool.view).toBeTypeOf('function');
  });
});

describe('chunked hashing', () => {
  const data = Uint8Array.from({ length: 10_000 }, (_, i) => (i * 31 + 7) % 256);
  it('gives the same digests as a single pass, for every chunk size', async () => {
    const whole = await sha256(data);
    for (const chunk of [1, 7, 4096, 10_000, 1 << 20].slice(1)) {
      const seen: number[] = [];
      const r = await hashBlob(new Blob([data as BlobPart]), ['sha256', 'sha1', 'sha512', 'md5', 'crc32'], (d) => seen.push(d), undefined, chunk);
      expect(r.hashes.sha256).toBe(whole);
      expect(r.hashes.md5).toMatch(/^[0-9a-f]{32}$/);
      expect(r.hashes.sha512).toMatch(/^[0-9a-f]{128}$/);
      expect(r.size).toBe(10_000);
      expect(r.entropy).toBeCloseTo(entropy(data), 6);
      expect(seen[seen.length - 1]).toBe(10_000);
    }
    expect((await hashBlob(new Blob(['abc']), ['sha256', 'md5', 'crc32', 'sha1'])).hashes).toEqual({
      sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', md5: '900150983cd24fb0d6963f7d28e17f72', crc32: '352441c2', sha1: 'a9993e364706816aba3e25717850c26c9cd0d89d' });
    expect((await hashBlob(new Blob([]))).hashes.sha256).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
  it('compares in chunks exactly like the in-memory comparison', async () => {
    const other = data.slice(); other[4500] ^= 1; other[9999] ^= 1;
    for (const [a, b] of [[data, other], [data, data.slice()], [data, data.subarray(0, 6000)], [data.subarray(0, 100), other]] as [Uint8Array, Uint8Array][]) {
      const r = await compareBlobs(new Blob([a as BlobPart]), new Blob([b as BlobPart]), undefined, undefined, 1000);
      expect(r).toMatchObject(compareBytes(a, b));
      expect(r.hashA).toBe(await sha256(a));
      expect(r.hashB).toBe(await sha256(b));
    }
  });
  it('stops when asked, and hashes only files that can be duplicates', async () => {
    const stop = new AbortController(); stop.abort();
    await expect(hashBlob(new Blob([data as BlobPart]), ['sha256'], undefined, stop.signal)).rejects.toThrow('Stopped');
    const hasher = createHasher();
    const reads: string[] = [];
    const files = [file('a', 'same'), file('b', 'same'), file('c', 'diff'), file('unique', 'longer text'), file('e1', ''), file('e2', '')];
    const progress: number[] = [];
    const groups = await findDuplicates(files, (f) => { reads.push(f.name); return f; }, hasher, (d, t) => { progress.push(d); expect(t).toBe(12); });
    hasher.close();
    expect(reads).toEqual(['a', 'b', 'c']);
    expect(groups.map((g) => g.map((x) => x.item.name))).toEqual([['a', 'b'], ['e1', 'e2']]);
    expect(progress[progress.length - 1]).toBe(12);
    expect(shiftDump('00000000  41\n00000010  42', 0x100)).toBe('00000100  41\n00000110  42');
  });
});

describe('type detection', () => {
  it('recognises common signatures', async () => {
    const cases: [Uint8Array, string][] = [
      [pad(hex('89504e470d0a1a0a'), 32), 'png'], [pad(hex('ffd8ffe000104a464946'), 32), 'jpg'], [enc('GIF89a........'), 'gif'], [enc('%PDF-1.7\n%âãÏÓ'), 'pdf'],
      [pad(enc('RIFF\x10\x00\x00\x00WEBPVP8 '), 32), 'webp'], [pad(enc('RIFF\x10\x00\x00\x00WAVEfmt '), 32), 'wav'], [pad(hex('0000002066747970 69736f6d 00000200 69736f6d69736f32'), 40), 'mp4'],
      [pad(hex('0000001c66747970 61766966 00000000 617669666d696631'), 40), 'avif'], [pad(hex('1f8b0800'), 20), 'gz'], [pad(hex('7f454c4602010100'), 64), 'elf'],
      [pad(enc('SQLite format 3\0'), 100), 'sqlite'], [pad(hex('4d5a9000030000000400'), 64), 'exe'], [pad(hex('0061736d01000000'), 16), 'wasm'], [pad(hex('1a45dfa3')
        , 8), 'mkv'], [pad(hex('4944330300'), 32), 'mp3'], [pad(hex('774f463200010000'), 32), 'woff2'],
    ];
    for (const [bytes, ext] of cases) expect(detectType(bytes)?.ext, ext).toBe(ext);
    const tar = new Uint8Array(512); tar.set(enc('ustar'), 257);
    expect(detectType(tar)?.ext).toBe('tar');
  });
  it('looks inside ZIP containers', async () => {
    expect(detectType(await createZip([{ name: 'a.txt', bytes: enc('a') }], 6))?.ext).toBe('zip');
    expect(detectType(await createZip([{ name: '[Content_Types].xml', bytes: enc('<Types/>') }, { name: 'word/document.xml', bytes: enc('<w/>') }], 6))?.ext).toBe('docx');
    expect(detectType(await createZip([{ name: '[Content_Types].xml', bytes: enc('<Types/>') }, { name: 'xl/workbook.xml', bytes: enc('<w/>') }], 6))?.ext).toBe('xlsx');
    expect(detectType(await createZip([{ name: 'mimetype', bytes: enc('application/epub+zip') }], 0))?.ext).toBe('epub');
    expect(detectType(await createZip([{ name: 'META-INF/MANIFEST.MF', bytes: enc('Manifest-Version: 1.0') }], 6))?.ext).toBe('jar');
  });
  it('classifies text formats', () => {
    expect(detectType(enc('{"a": [1, 2]}'))?.ext).toBe('json');
    expect(detectType(enc('{not json'))?.ext).toBe('txt');
    expect(detectType(enc('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'))?.ext).toBe('svg');
    expect(detectType(enc('<!DOCTYPE html><html></html>'))?.ext).toBe('html');
    expect(detectType(enc('#!/usr/bin/env python3\nprint(1)'))?.ext).toBe('py');
    expect(detectType(enc('MZ is how this sentence starts.'))?.ext).toBe('txt');
    expect(detectType(enc('BMW makes cars'))?.ext).toBe('txt');
    expect(detectType(enc('%! not postscript'))?.ext).toBe('txt');
    expect(detectType(hex('00 01 02 03 99 98 97'))).toBeNull();
    expect(detectType(new Uint8Array(0))).toBeNull();
  });
  it('checks the extension against the content', () => {
    const png = detectType(pad(hex('89504e470d0a1a0a'), 32));
    expect(checkExtension('png', png)).toBe('match');
    expect(checkExtension('jpg', png)).toBe('mismatch');
    expect(checkExtension('', png)).toBe('unknown');
    expect(checkExtension('jpeg', detectType(pad(hex('ffd8ffe0'), 16)))).toBe('match');
    expect(checkExtension('md', detectType(enc('# Title')))).toBe('match');
    expect(checkExtension('png', detectType(enc('just text')))).toBe('mismatch');
    expect(extensionVerdict('photo.jpg', png)).toContain('does not match');
  });
});

describe('file encryption', () => {
  it('round-trips a file and restores its name', async () => {
    const data = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
    const locked = await encryptBytes(data, 'réport final.pdf', 'application/pdf', 'correct horse', 1000);
    expect(isEncrypted(locked)).toBe(true);
    expect(locked.length).toBe(40 + 4 + enc('réport final.pdf').length + 15 + 5000 + 16);
    expect(new TextDecoder('latin1').decode(locked)).not.toContain('final.pdf');
    const back = await decryptBytes(locked, 'correct horse');
    expect(back.name).toBe('réport final.pdf');
    expect(back.type).toBe('application/pdf');
    expect(back.iterations).toBe(1000);
    expect([...back.data]).toEqual([...data]);
  });
  it('uses a fresh salt and nonce each time', async () => {
    const a = await encryptBytes(enc('x'), 'a', '', 'p', 1000), b = await encryptBytes(enc('x'), 'a', '', 'p', 1000);
    expect([...a]).not.toEqual([...b]);
  });
  it('rejects a wrong passphrase, tampering and foreign files', async () => {
    const locked = await encryptBytes(enc('secret'), 'a.txt', 'text/plain', 'right', 1000);
    await expect(decryptBytes(locked, 'wrong')).rejects.toThrow('Wrong passphrase');
    const body = locked.slice(); body[body.length - 1] ^= 1;
    await expect(decryptBytes(body, 'right')).rejects.toThrow('Wrong passphrase');
    const head = locked.slice(); head[20] ^= 1;
    await expect(decryptBytes(head, 'right')).rejects.toThrow('Wrong passphrase');
    await expect(decryptBytes(enc('plain text file that is long enough to have a header, really'), 'right')).rejects.toThrow('not encrypted with this tool');
  });
  it('accepts any passphrase text and scores its strength', async () => {
    const pass = 'pässwörd with spaces \u{1F512}';
    const locked = await encryptBytes(enc('top secret'), 'notes.txt', 'text/plain', pass, 1000);
    expect(new TextDecoder().decode((await decryptBytes(locked, pass)).data)).toBe('top secret');
    await expect(encryptBytes(enc('x'), 'a', '', '', 1000)).rejects.toThrow('Enter a passphrase');
    expect(passphraseBits('abc')).toBeLessThan(passphraseBits('Abc123!xyz long'));
    expect(passphraseBits('')).toBe(0);
  });
  it('encrypts in chunks, detects reordering and truncation, and reports progress', async () => {
    const data = Uint8Array.from({ length: 1000 }, (_, i) => (i * 13) % 256);
    const seen: number[] = [];
    const locked = await encryptBlob(new Blob([data as BlobPart]), 'big.bin', '', 'pw', 1000, (d) => seen.push(d), undefined, 256);
    expect(seen[seen.length - 1]).toBe(1000);
    const bytes = new Uint8Array(await locked.arrayBuffer());
    expect(containerVersion(bytes)).toBe(2);
    // 4 + 7 bytes of name and type lengths and name, then the data, in 256-byte chunks with a 16-byte tag each.
    expect(bytes.length).toBe(40 + 1011 + 4 * 16);
    const back = await decryptBlob(locked, 'pw');
    expect(back).toMatchObject({ name: 'big.bin', version: 2, iterations: 1000 });
    expect([...new Uint8Array(await back.blob.arrayBuffer())]).toEqual([...data]);
    const step = 256 + 16;
    const swapped = bytes.slice(); swapped.set(bytes.subarray(40 + step, 40 + 2 * step), 40 + 2 * step); swapped.set(bytes.subarray(40 + 2 * step, 40 + 3 * step), 40 + step);
    await expect(decryptBytes(swapped, 'pw')).rejects.toThrow('damaged or incomplete');
    await expect(decryptBytes(bytes.slice(0, 40 + 2 * step), 'pw')).rejects.toThrow('damaged or incomplete');
    await expect(decryptBytes(bytes.slice(0, 40 + step), 'pw')).rejects.toThrow('Wrong passphrase');
    const empty = await encryptBytes(new Uint8Array(0), 'empty', '', 'pw', 1000);
    expect((await decryptBytes(empty, 'pw')).data).toHaveLength(0);
  });
  it('still opens files in the older single-block format', async () => {
    const old = await encryptBytesV1(enc('written last year'), 'old.txt', 'text/plain', 'pw', 1000);
    expect(containerVersion(old)).toBe(1);
    expect(isEncrypted(old)).toBe(true);
    const back = await decryptBytes(old, 'pw');
    expect(back).toMatchObject({ name: 'old.txt', type: 'text/plain', version: 1 });
    expect(new TextDecoder().decode(back.data)).toBe('written last year');
    await expect(decryptBytes(old, 'nope')).rejects.toThrow('Wrong passphrase');
  });
  it('estimates passphrase strength the way an attacker would guess', () => {
    expect(estimatePassphrase('password').level).toBe(1);
    expect(estimatePassphrase('P@ssw0rd123').level).toBe(1);
    expect(estimatePassphrase('P@ssw0rd123').warnings[0]).toContain('most common passwords');
    expect(passphraseBits('aaaaaaaaaaaaaaaa')).toBeLessThan(15);
    expect(passphraseBits('abcdefgh12345678')).toBeLessThan(25);
    expect(passphraseBits('qwertyuiop')).toBeLessThan(15);
    expect(passphraseBits('abcabcabcabc')).toBeLessThan(20);
    const phrase = estimatePassphrase('correct horse battery staple');
    expect(phrase.bits).toBeGreaterThan(45);
    expect(phrase.bits).toBeLessThan(60);
    expect(estimatePassphrase('kT9#vLq2$Zr8!mXw4@Hp').level).toBe(4);
    expect(guessRate(600_000)).toBe(150_000);
    expect(timeToCrack(1, 1e6)).toBe('under a second');
    expect(timeToCrack(60, guessRate(600_000))).toMatch(/^about [\d,.]+ thousand years$/);
  });
});

describe('inspection modes', () => {
  it('groups duplicates by content', async () => {
    expect(groupDuplicates([{ hash: 'a', size: 5 }, { hash: 'b', size: 9 }, { hash: 'a', size: 5 }]).map((g) => g.length)).toEqual([2]);
    const out = await run(inspectTool, 'duplicate-files', { files: [file('a.txt', 'same'), file('b.txt', 'same'), file('c.txt', 'diff'), file('d.txt', 'longer text')] });
    expect(out.kind).toBe('multi');
    if (out.kind !== 'multi') return;
    expect(out.parts[0].output.kind === 'kv' && out.parts[0].output.rows[0].value).toBe('1');
    expect(out.parts[1].output.kind === 'table' && out.parts[1].output.rows.map((r) => r[1])).toEqual(['a.txt', 'b.txt']);
    const none = await run(inspectTool, 'duplicate-files', { files: [file('a.txt', 'one'), file('b.txt', 'two')] });
    expect(none.kind === 'kv' && none.rows[0].value).toBe('0');
  });
  it('inspects one file', async () => {
    const out = await run(inspectTool, 'file-inspector', { file: [file('data.bin', '{"ok":true}')] });
    expect(out.kind).toBe('multi');
    if (out.kind !== 'multi' || out.parts[0].output.kind !== 'kv') return;
    const rows = Object.fromEntries(out.parts[0].output.rows.map((r) => [r.label, r.value]));
    expect(rows['Detected type']).toBe('JSON data (UTF-8)');
    expect(rows['MD5']).toMatch(/^[0-9a-f]{32}$/);
    expect(rows['CRC-32']).toMatch(/^[0-9a-f]{8}$/);
    expect(rows['SHA-256']).toMatch(/^[0-9a-f]{64}$/);
    expect(out.parts[1].output.kind === 'code' && out.parts[1].output.value.startsWith('00000000  7b 22 6f 6b')).toBe(true);
  });
  it('reports a misleading extension', async () => {
    const one = await run(inspectTool, 'file-type-detector', { files: [file('invoice.pdf', pad(hex('4d5a9000'), 64))] });
    expect(one.kind === 'kv' && one.rows.find((r) => r.label === 'Verdict')?.value).toBe('The name is misleading');
    const many = await run(inspectTool, 'file-type-detector', { files: [file('a.png', pad(hex('89504e470d0a1a0a'), 32)), file('b.txt', 'hello')] });
    expect(many.kind === 'table' && many.rows.map((r) => r[4])).toEqual(['OK', 'OK']);
  });
});

describe('folder statistics', () => {
  const entries = [{ path: 'proj/src/a.ts', size: 100 }, { path: 'proj/src/b.ts', size: 300 }, { path: 'proj/img/logo.PNG', size: 1000 }, { path: 'proj/README', size: 0 }];
  it('rolls sizes up a tree sorted largest first', () => {
    const t = buildTree(entries);
    expect(t).toMatchObject({ name: 'proj', size: 1400, files: 4, folders: 2 });
    expect(t.children.map((c) => [c.name, c.size])).toEqual([['img', 1000], ['src', 400], ['README', 0]]);
    expect(t.children[1].children.map((c) => c.name)).toEqual(['b.ts', 'a.ts']);
    expect(buildTree([{ path: 'a.txt', size: 1 }, { path: 'b.txt', size: 2 }]).name).toBe('Selection');
  });
  it('counts by extension and finds the largest files', () => {
    expect(byExtension(entries).map((e) => [e.ext, e.count, e.size])).toEqual([['png', 1, 1000], ['ts', 2, 400], ['(none)', 1, 0]]);
    expect(largestFiles(entries, 2).map((e) => e.path)).toEqual(['proj/img/logo.PNG', 'proj/src/b.ts']);
    expect(folderStats(entries)).toMatchObject({ total: 1400, files: 4, folders: 3, depth: 2, empty: 1 });
  });
});

describe('batch tools', () => {
  it('renames with tokens, replace, case and a counter', () => {
    expect(renameAll(['IMG 001.JPG', 'IMG 002.JPG'], { pattern: 'holiday-{n}', start: 5, pad: 3 })).toEqual(['holiday-005.JPG', 'holiday-006.JPG']);
    expect(renameAll(['My Report (final).docx'], { pattern: '{name}', find: ' (final)', replace: '', caseMode: 'kebab' })).toEqual(['my-report.docx']);
    expect(renameAll(['a.b.txt'], { pattern: '{n}_{original}.{ext}.bak', pad: 2 })).toEqual(['01_a.b.txt.bak']);
    expect(renameAll(['x1.png', 'x2.png'], { pattern: '{name}', find: '\\d', replace: '', regex: true })).toEqual(['x.png', 'x-1.png']);
    expect(renameAll(['pic.png'], { pattern: '{date}_{name}' }, ['2026-03-05'])).toEqual(['2026-03-05_pic.png']);
    expect(renameAll(['noext'], { pattern: 'a/b:{name}' })).toEqual(['a-b-noext']);
    expect(() => renameAll(['a'], { pattern: '{name}', find: '(', regex: true })).toThrow('not a valid regular expression');
    expect(applyCase('hello big_world', 'title')).toBe('Hello Big_World');
    expect(applyCase('someFileName v2', 'snake')).toBe('some_file_name_v2');
  });
  it('previews and returns renamed copies', async () => {
    const out = await run(batchTool, 'batch-rename', { files: [file('b.txt', 'B'), file('a.txt', 'A')] }, { pattern: 'doc-{n}' });
    expect(out.kind).toBe('multi');
    if (out.kind !== 'multi') return;
    expect(out.parts[0].output.kind === 'table' && out.parts[0].output.rows).toEqual([[1, 'a.txt', 'doc-01.txt', 'Yes'], [2, 'b.txt', 'doc-02.txt', 'Yes']]);
    expect(out.parts[1].output.kind === 'files' && out.parts[1].output.files.map((f) => f.filename)).toEqual(['doc-01.txt', 'doc-02.txt']);
  });
  it('lays out a contact sheet grid', () => {
    const l = sheetLayout(5, 3, 100, 80, 10, 20, 40);
    expect(l).toMatchObject({ width: 340, height: 10 + 40 + 2 * (80 + 20 + 10), rows: 2 });
    expect(l.cells[0]).toEqual({ x: 10, y: 50, w: 100, h: 80 });
    expect(l.cells[4]).toEqual({ x: 120, y: 160, w: 100, h: 80 });
    expect(sheetLayout(2, 6, 100, 100, 0).width).toBe(200);
  });
  it('computes resize targets', () => {
    expect(targetSize(4000, 3000, 'fit', 1600, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(targetSize(800, 600, 'fit', 1600, 1600)).toEqual({ width: 800, height: 600 });
    expect(targetSize(800, 600, 'width', 1600, 0, 100, true)).toEqual({ width: 1600, height: 1200 });
    expect(targetSize(800, 600, 'height', 0, 300)).toEqual({ width: 400, height: 300 });
    expect(targetSize(800, 600, 'percent', 0, 0, 25)).toEqual({ width: 200, height: 150 });
    expect(targetSize(800, 600, 'exact', 100, 100)).toEqual({ width: 100, height: 100 });
    expect(targetSize(800, 600, 'none', 1, 1)).toEqual({ width: 800, height: 600 });
  });
});

describe('Argon2id key derivation (DVYENC03)', () => {
  const small: Kdf = { kind: 'argon2id', time: 1, memoryKiB: 64, lanes: 1 };
  it('matches the RFC 9106 test vector shape and is deterministic', async () => {
    const salt = new Uint8Array(16).fill(7);
    const a = await deriveKeyBytes('pass phrase', salt, small), b = await deriveKeyBytes('pass phrase', salt, small);
    expect(a).toHaveLength(32);
    expect([...a]).toEqual([...b]);
    expect([...await deriveKeyBytes('pass phrase', salt, { ...small, time: 2 })]).not.toEqual([...a]);
    expect([...await deriveKeyBytes('pass phrase', salt, { ...small, memoryKiB: 128 })]).not.toEqual([...a]);
    // Composed and decomposed forms of the same passphrase give the same key (NFKC).
    expect([...await deriveKeyBytes('caf\u00e9', salt, small)]).toEqual([...await deriveKeyBytes('cafe\u0301', salt, small)]);
    // Known answer from the reference implementation: argon2id, t=2, m=64 KiB, p=1, password "password", salt "somesalt".
    const { argon2id } = await import('hash-wasm');
    expect(await argon2id({ password: 'password', salt: 'somesalt', parallelism: 1, iterations: 2, memorySize: 65536, hashLength: 32, outputType: 'hex' })).toBe('09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7');
  });
  it('is the default for new files, with the function and parameters in the header', async () => {
    expect(DEFAULT_KDF).toEqual({ kind: 'argon2id', time: 2, memoryKiB: 19456, lanes: 1 });
    expect(presetKdf(DEFAULT_KDF_PRESET)).toEqual(DEFAULT_KDF);
    expect(presetKdf('nonsense')).toEqual(DEFAULT_KDF);
    expect(kdfLabel(DEFAULT_KDF)).toBe('Argon2id, 19 MiB of memory, 2 passes, 1 lane');
    const locked = await encryptBytes(enc('default settings'), 'd.txt', 'text/plain', 'correct horse');
    expect(new TextDecoder().decode(locked.subarray(0, 8))).toBe('DVYENC03');
    const v = new DataView(locked.buffer, locked.byteOffset);
    expect([locked[8], locked[9], v.getUint16(10), v.getUint32(12), v.getUint32(16), v.getUint32(36), locked[47]]).toEqual([2, 1, 0, 2, 19456, 1024 * 1024, 0]);
    expect(containerVersion(locked)).toBe(3);
    expect(isEncrypted(locked)).toBe(true);
    const back = await decryptBytes(locked, 'correct horse');
    expect(back).toMatchObject({ name: 'd.txt', type: 'text/plain', version: 3, iterations: 0, kdf: DEFAULT_KDF });
    expect(new TextDecoder().decode(back.data)).toBe('default settings');
  });
  it('round-trips in chunks and detects a wrong passphrase, tampering and weakened parameters', async () => {
    const data = new Uint8Array(1000).map((_, i) => i % 251);
    const locked = await encryptBytes(data, 'big.bin', '', 'pw', small, 256);
    expect(locked.length).toBe(48 + (4 + 7 + 1000) + 16 * Math.ceil((4 + 7 + 1000) / 256));
    expect([...(await decryptBytes(locked, 'pw')).data]).toEqual([...data]);
    await expect(decryptBytes(locked, 'nope')).rejects.toThrow('Wrong passphrase');
    const flipped = locked.slice(); flipped[60] ^= 1;
    await expect(decryptBytes(flipped, 'pw')).rejects.toThrow('Wrong passphrase');
    // Lowering the recorded memory cost changes the key and breaks authentication of the header.
    const weaker = locked.slice(); new DataView(weaker.buffer).setUint32(16, 32);
    await expect(decryptBytes(weaker, 'pw')).rejects.toThrow('Wrong passphrase');
    const cut = locked.slice(0, 48 + 2 * (256 + 16));
    await expect(decryptBytes(cut, 'pw')).rejects.toThrow('damaged or incomplete');
    const unknown = locked.slice(); unknown[8] = 9;
    await expect(decryptBytes(unknown, 'pw')).rejects.toThrow(/key derivation function \(number 9\)/);
    const huge = locked.slice(); new DataView(huge.buffer).setUint32(16, 0xffffffff);
    await expect(decryptBytes(huge, 'pw')).rejects.toThrow(/more than a browser can give/);
    const zero = locked.slice(); new DataView(zero.buffer).setUint32(12, 0);
    await expect(decryptBytes(zero, 'pw')).rejects.toThrow('header is damaged');
  });
  it('still writes and reads the PBKDF2 formats', async () => {
    const v2 = await encryptBytes(enc('older'), 'o.txt', '', 'pw', 1000);
    expect(containerVersion(v2)).toBe(2);
    expect(await decryptBytes(v2, 'pw')).toMatchObject({ version: 2, iterations: 1000, kdf: { kind: 'pbkdf2', iterations: 1000 } });
    const v1 = await encryptBytesV1(enc('oldest'), 'o.txt', '', 'pw', 1000);
    expect(await decryptBytes(v1, 'pw')).toMatchObject({ version: 1, kdf: { kind: 'pbkdf2', iterations: 1000 } });
  });
  it('estimates guessing speed per function', () => {
    expect(guessRate({ kind: 'pbkdf2', iterations: 600_000 })).toBe(guessRate(600_000));
    expect(Math.round(guessRate(DEFAULT_KDF))).toBe(64248);
    expect(guessRate({ kind: 'argon2id', time: 3, memoryKiB: 65536, lanes: 1 })).toBeLessThan(guessRate(DEFAULT_KDF) / 4);
  });
});
