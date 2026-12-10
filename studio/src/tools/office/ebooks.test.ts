import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import tool, { EBOOK_ALIASES } from './ebook-converter';
import { DrmError, bookHtml, buildEpub, editEpub, htmlText, htmlToChapters, readEpub, textToChapters } from './_epub';
import { MobiError, palmdocCompress, palmdocDecompress, readMobi, trailingSize } from './_mobi';
import { tocTarget, readerCss } from './_EbookReaderView';
import { asFile, bytes, filesOf, part, run, RED_PNG } from './_testkit';

const enc = new TextEncoder();
const book = () => buildEpub({
  meta: { title: 'Sea & Sky', creators: ['Ada Lovelace', 'Grace Hopper'], language: 'en-GB', publisher: 'Devvy Press', subjects: ['Fiction'] },
  chapters: [
    { title: 'The storm', body: '<h1>The storm</h1><p>Wind from the <em>west</em>. See <a href="ch002.xhtml#bell">the bell</a>.</p><img src="../images/red.png" alt="red"/>' },
    { title: 'Morning', body: '<h1>Morning</h1><p id="bell">The bell rang.</p><ul><li>rope</li><li>lantern</li></ul>' },
  ],
  resources: [{ path: 'images/red.png', data: RED_PNG, type: 'image/png' }],
  cover: { path: 'images/cover.png', data: RED_PNG, type: 'image/png' },
});

describe('EPUB writing and reading', () => {
  it('round-trips metadata, spine, contents, pictures and the cover', async () => {
    const data = await book();
    const zip = await JSZip.loadAsync(data);
    // The mimetype comes first and is stored, as readers require.
    expect(Object.keys(zip.files)[0]).toBe('mimetype');
    expect(new TextDecoder().decode(data.subarray(30, 38))).toBe('mimetype');
    expect(await zip.file('mimetype')!.async('string')).toBe('application/epub+zip');
    expect(zip.file('OEBPS/toc.ncx')).toBeTruthy();

    const b = await readEpub(data);
    expect(b.version).toBe('3.0');
    expect(b.meta).toMatchObject({ title: 'Sea & Sky', creators: ['Ada Lovelace', 'Grace Hopper'], language: 'en-GB', publisher: 'Devvy Press', subjects: ['Fiction'] });
    expect(b.spine.map((s) => s.href)).toEqual(['OEBPS/text/cover.xhtml', 'OEBPS/text/ch001.xhtml', 'OEBPS/text/ch002.xhtml'].filter((h) => b.spine.some((s) => s.href === h)));
    expect(b.toc.map((t) => t.label)).toEqual(['The storm', 'Morning']);
    expect(b.cover?.href).toBe('OEBPS/images/cover.png');

    const { html } = await bookHtml(b, 'inline');
    expect(html).toContain('data:image/png;base64,');
    // A link to another chapter points inside the one page.
    expect(html).toContain('href="#bell"');
    expect(htmlText(html)).toContain('- rope');
    const { pictures } = await bookHtml(b, 'path');
    expect(pictures.map((p) => p.path)).toContain('images/red.png');
    expect(tocTarget(b, b.toc[1])).toMatch(/^ch-\d+$/);
  });

  it('splits HTML at headings and moves embedded pictures into the book', () => {
    const png = `data:image/png;base64,${btoa(String.fromCharCode(...RED_PNG))}`;
    const r = htmlToChapters(`<p>Intro</p><h1>One</h1><p onclick="x()">a<img src="${png}"></p><h1>Two</h1><p>b<img src="https://example.com/x.png" alt="web"></p><script>bad()</script>`, 'Book');
    expect(r.chapters.map((c) => c.title)).toEqual(['Opening', 'One', 'Two']);
    expect(r.resources).toHaveLength(1);
    expect(r.missingImages).toBe(1);
    expect(r.chapters.map((c) => c.body).join('')).not.toMatch(/onclick|script/);
    expect(r.chapters[1].body).toContain('src="../images/img1.png"');
    expect(textToChapters('CHAPTER ONE\n\nHello there.\n\nChapter Two\n\nMore.', 'T').map((c) => c.title)).toEqual(['CHAPTER ONE', 'Chapter Two']);
  });

  it('edits the details and the cover, leaving empty fields as they were', async () => {
    const r = await editEpub(await book(), { title: 'New title', creators: [], publisher: '', subjects: ['Sea', 'Storms'], cover: { data: RED_PNG, type: 'image/png' } });
    expect(r.before.title).toBe('Sea & Sky');
    const b = await readEpub(r.bytes);
    expect(b.meta).toMatchObject({ title: 'New title', creators: ['Ada Lovelace', 'Grace Hopper'], publisher: 'Devvy Press', subjects: ['Sea', 'Storms'] });
    expect(b.cover).toBeTruthy();
  });

  it('refuses books with DRM but not ones with obfuscated fonts', async () => {
    const zip = await JSZip.loadAsync(await book());
    const encXml = (alg: string, uri: string) => `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${alg}"/><enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData></enc:EncryptedData></encryption>`;
    zip.file('META-INF/encryption.xml', encXml('http://www.idpf.org/2008/embedding', 'OEBPS/fonts/a.otf'));
    await expect(readEpub(await zip.generateAsync({ type: 'uint8array' }))).resolves.toBeTruthy();
    zip.file('META-INF/encryption.xml', encXml('http://www.w3.org/2001/04/xmlenc#aes128-cbc', 'OEBPS/text/ch001.xhtml'));
    await expect(readEpub(await zip.generateAsync({ type: 'uint8array' }))).rejects.toBeInstanceOf(DrmError);
    zip.remove('META-INF/encryption.xml');
    zip.file('META-INF/rights.xml', '<rights/>');
    await expect(readEpub(await zip.generateAsync({ type: 'uint8array' }))).rejects.toThrow(/DRM/);
  });
});

// ---------------------------------------------------------------------------------------- MOBI fixture
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const be32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const concat = (parts: (Uint8Array | number[])[]) => Uint8Array.from(parts.flatMap((p) => Array.from(p)));

/** A tiny MOBI 6 book: PalmDOC-compressed text in two records, a cover and a picture, EXTH title and author. */
function mobi(o: { encryption?: number; compression?: number; type?: string } = {}): Uint8Array {
  const text = enc.encode('<html><body><h1>One</h1><p>First chapter, with a <a filepos=0000000000>link to the start</a>.</p><mbp:pagebreak/><h1>Two</h1><p>Second chapter <img recindex="00002"> ends here.</p></body></html>');
  const half = 90;
  const textRecs = [text.subarray(0, half), text.subarray(half)].map((t) => (o.compression ?? 2) === 2 ? palmdocCompress(t) : t);
  const name = enc.encode('Tiny Book');
  const exthRec = (type: number, data: number[] | Uint8Array) => [...be32(type), ...be32(8 + data.length), ...Array.from(data)];
  const exthBody = [...exthRec(100, enc.encode('Ada Lovelace')), ...exthRec(503, enc.encode('A Tiny Book')), ...exthRec(201, be32(0))];
  const exth = [...enc.encode('EXTH'), ...be32(12 + exthBody.length), ...be32(3), ...exthBody];
  const mobiLen = 232;
  const rec0 = new Uint8Array(16 + mobiLen + exth.length + name.length + 4);
  rec0.set([...be16(o.compression ?? 2), 0, 0, ...be32(text.length), ...be16(2), ...be16(4096), ...be16(o.encryption ?? 0), 0, 0], 0);
  rec0.set(enc.encode('MOBI'), 16);
  rec0.set(be32(mobiLen), 20); rec0.set(be32(2), 24); rec0.set(be32(65001), 28); rec0.set(be32(6), 36);
  rec0.set(be32(16 + mobiLen + exth.length), 84); rec0.set(be32(name.length), 88);
  rec0.set(be32(3), 108); // first picture record
  rec0.set(be32(0x40), 128); // has EXTH
  rec0.set(be16(0), 242); // no trailing entries
  rec0.set(exth, 16 + mobiLen);
  rec0.set(name, 16 + mobiLen + exth.length);
  const pic = concat([RED_PNG]);
  const recs = [rec0, ...textRecs, RED_PNG, pic, enc.encode('FLIS\0\0\0\0')];
  const head = new Uint8Array(78 + recs.length * 8 + 2);
  head.set(enc.encode('Tiny_Book'), 0);
  head.set(enc.encode(o.type ?? 'BOOKMOBI'), 60);
  head.set(be16(recs.length), 76);
  let off = head.length;
  recs.forEach((r, i) => { head.set(be32(off), 78 + i * 8); off += r.length; });
  return concat([head, ...recs]);
}

describe('MOBI reading', () => {
  it('decompresses PalmDOC: literals, back references and space pairs', () => {
    const s = enc.encode('the cat sat on the mat. the cat sat on the mat again, and again and again! éé');
    const c = palmdocCompress(s);
    expect(c.length).toBeLessThan(s.length);
    expect(Array.from(palmdocDecompress(c))).toEqual(Array.from(s));
    // Hand-made: "ab" literal, a space pair (" c"), then a back reference copying "ab c" (distance 4, length 4).
    const dist = 4, len = 4, ref = 0x8000 | (dist << 3) | (len - 3);
    expect(new TextDecoder().decode(palmdocDecompress(Uint8Array.from([0x61, 0x62, 0x80 | 0x63, ref >> 8, ref & 255])))).toBe('ab cab c');
  });

  it('measures trailing entries at the end of a text record', () => {
    // Flag 2: one entry whose size is written backwards at the end (here 3 bytes, the last byte 0x83).
    expect(trailingSize(Uint8Array.from([0x41, 0x42, 0x00, 0x00, 0x83]), 2)).toBe(3);
    // Flag 1: multibyte overlap, the low two bits of the last byte plus one.
    expect(trailingSize(Uint8Array.from([0x41, 0x42, 0x01]), 1)).toBe(2);
  });

  it('reads a tiny MOBI into chapters with its pictures, cover and details', () => {
    const b = readMobi(mobi());
    expect(b.title).toBe('A Tiny Book');
    expect(b.creators).toEqual(['Ada Lovelace']);
    expect(b.chapters.map((c) => c.title)).toEqual(['One', 'Two']);
    expect(b.chapters[0].body).toContain('First chapter');
    expect(b.chapters[1].body).toContain('src="../images/image0002.png"');
    expect(b.cover?.path).toBe('images/image0001.png');
    expect(b.resources.map((r) => r.path)).toEqual(['images/image0002.png']);
    expect(b.kf8).toBe(false);
  });

  it('refuses DRM, Topaz, KFX, Huffman compression and files that are not Kindle books', () => {
    expect(() => readMobi(mobi({ encryption: 2 }))).toThrow(MobiError);
    expect(() => readMobi(mobi({ encryption: 2 }))).toThrow(/DRM/);
    expect(() => readMobi(mobi({ compression: 17480 }))).toThrow(/Huffman/);
    expect(() => readMobi(concat([enc.encode('TPZ0'), new Uint8Array(100)]))).toThrow(/Topaz/);
    expect(() => readMobi(concat([enc.encode('CONT'), new Uint8Array(100)]))).toThrow(/KFX/);
    expect(() => readMobi(mobi({ type: 'TEXTabcd' }))).toThrow(/not a MOBI/);
  });
});

describe('Ebook Converter modes', () => {
  it('makes an EPUB from the Markdown sample with chapters, details and a cover', async () => {
    const mode = tool.modes!.find((m) => m.id === 'make-epub')!;
    const sample = (mode.inputs!.find((i) => i.id === 'src') as { sample: string }).sample;
    const out = await run(tool, 'make-epub', { cover: [asFile(RED_PNG, 'cover.png', 'image/png')] }, { title: 'The Lighthouse Keeper', author: 'Ada, Grace', language: 'en', split: 'auto' }, { src: sample });
    const [file] = filesOf(out);
    expect(file.filename).toBe('book.epub');
    const b = await readEpub(await bytes(file.blob));
    expect(b.meta).toMatchObject({ title: 'The Lighthouse Keeper', creators: ['Ada', 'Grace'] });
    expect(b.toc.map((t) => t.label)).toEqual(['The Lighthouse Keeper', 'Chapter 1: The storm', 'Chapter 2: The ship', 'Chapter 3: Morning']);
    expect(b.cover).toBeTruthy();
  });

  it('joins several files into one book, one chapter each', async () => {
    const out = await run(tool, 'make-epub', { file: [asFile('Plain words.\n\nMore words.', 'a.txt', 'text/plain'), asFile('<html><head><title>Second</title></head><body><p>Hello <b>there</b></p></body></html>', 'b.html', 'text/html')] }, { title: 'Both', split: 'auto' });
    const b = await readEpub(await bytes(filesOf(out)[0].blob));
    expect(b.toc.map((t) => t.label)).toEqual(['a', 'Second']);
    expect(htmlText((await bookHtml(b, 'drop')).html)).toContain('Hello there');
  });

  it('turns an EPUB into text, Markdown and HTML', async () => {
    const f = asFile(await book(), 'sea.epub', 'application/epub+zip');
    const text = part(await run(tool, 'epub-to-text', { file: [f] }, { format: 'text' }), 'code').value;
    expect(text).toMatch(/^Sea & Sky\nAda Lovelace, Grace Hopper\n/);
    expect(text).toContain('The bell rang.');
    const md = await run(tool, 'epub-to-text', { file: [f] }, { format: 'markdown', images: true });
    expect(part(md, 'code').value).toMatch(/^# Sea & Sky/);
    expect(part(md, 'code').value).toContain('images/red.png');
    expect(filesOf(md).map((x) => x.filename)).toContain('images/red.png');
    const html = part(await run(tool, 'epub-to-text', { file: [f] }, { format: 'html', toc: true }), 'html');
    expect(html.filename).toBe('sea.html');
    expect(html.html).toContain('<nav><h2>Contents</h2>');
  });

  it('converts a MOBI to EPUB and changes EPUB details', async () => {
    const out = await run(tool, 'mobi-to-epub', { file: [asFile(mobi(), 'tiny.mobi')] });
    const b = await readEpub(await bytes(filesOf(out)[0].blob));
    expect(b.meta.title).toBe('A Tiny Book');
    expect(b.toc.map((t) => t.label)).toEqual(['One', 'Two']);
    await expect(run(tool, 'mobi-to-epub', { file: [asFile(mobi({ encryption: 1 }), 'locked.azw')] })).rejects.toThrow(/DRM/);

    const edited = await run(tool, 'epub-metadata', { file: [asFile(await book(), 'sea.epub')] }, { author: 'Someone Else' });
    expect(part(edited, 'kv').rows.find((r) => r.label === 'Author')?.value).toBe('Ada Lovelace, Grace Hopper → Someone Else');
    expect(filesOf(edited)[0].filename).toBe('sea.epub');
  });

  it('names its format pairs for search, each opening a real mode', () => {
    const ids = new Set(tool.modes!.map((m) => m.id));
    for (const a of EBOOK_ALIASES) { expect(a.nameOnly).toBe(true); expect(ids.has(a.mode!)).toBe(true); }
    expect(EBOOK_ALIASES.map((a) => a.id)).toEqual(expect.arrayContaining(['pdf-to-epub', 'word-to-epub', 'epub-to-markdown', 'azw3-to-epub']));
  });

  it('styles the reader for each colour scheme and size', () => {
    expect(readerCss({ theme: 'dark', size: 150, font: 'sans', width: 'wide' })).toMatch(/background:#16171a.*font:27px/s);
    expect(readerCss({ theme: 'sepia', size: 100, font: 'serif', width: 'narrow' })).toContain('max-width:36em');
  });
});
