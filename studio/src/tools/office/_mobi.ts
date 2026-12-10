/**
 * Kindle books (MOBI, AZW, AZW3, PRC) read into chapters for an EPUB. Written from the published
 * descriptions of the Palm database, PalmDOC and MOBI headers (MobileRead wiki), no code copied.
 *
 * Handled: PalmDOC-compressed and uncompressed text, the old MOBI format and the KF8 part of AZW3
 * (whose pieces are joined in stored order), pictures, the table of contents links (filepos) and the
 * EXTH metadata. Refused with a plain message: DRM-protected books, Huffman-compressed (HUFF/CDIC)
 * books, and KFX/Topaz files, which are other formats.
 */
import { esc, type NewChapter, type Resource } from './_epub';

export class MobiError extends Error {}

export interface MobiBook {
  title: string; creators: string[]; publisher?: string; description?: string; date?: string; language?: string; subjects: string[];
  chapters: NewChapter[]; resources: Resource[]; cover?: Resource; kf8: boolean;
}

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));

/** PalmDOC (LZ77) decompression of one text record. */
export function palmdocDecompress(src: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.max(4096, src.length * 8));
  let o = 0, i = 0;
  let buf = out;
  const put = (c: number) => { if (o >= buf.length) { const n = new Uint8Array(buf.length * 2); n.set(buf); buf = n; } buf[o++] = c; };
  while (i < src.length) {
    const c = src[i++];
    if (c >= 1 && c <= 8) { for (let k = 0; k < c && i < src.length; k++) put(src[i++]); }
    else if (c < 0x80) put(c);
    else if (c >= 0xc0) { put(0x20); put(c ^ 0x80); }
    else {
      if (i >= src.length) break;
      const pair = (c << 8) | src[i++];
      const dist = (pair >> 3) & 0x7ff, len = (pair & 7) + 3;
      if (dist === 0 || dist > o) throw new MobiError('The book text is damaged (a back-reference points before its start).');
      for (let k = 0; k < len; k++) put(buf[o - dist]);
    }
  }
  return buf.slice(0, o);
}

/** PalmDOC compression (used by the tests to make fixtures; literals and back-references only). */
export function palmdocCompress(src: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < src.length) {
    let best = 0, bestDist = 0;
    for (let d = 1; d <= Math.min(2047, i); d++) {
      let n = 0;
      while (n < 10 && i + n < src.length && src[i + n - d] === src[i + n]) n++;
      if (n > best) { best = n; bestDist = d; }
    }
    if (best >= 3) { const pair = 0x8000 | (bestDist << 3) | (best - 3); out.push(pair >> 8, pair & 0xff); i += best; continue; }
    const c = src[i];
    if (c === 0x20 && i + 1 < src.length && src[i + 1] >= 0x40 && src[i + 1] <= 0x7f) { out.push(src[i + 1] ^ 0x80); i += 2; continue; }
    if (c === 0 || (c >= 9 && c <= 0x7f)) { out.push(c); i++; continue; }
    out.push(1, c); i++;
  }
  return Uint8Array.from(out);
}

/** Bytes at the end of a text record that are not text (the "extra data" entries named by the flags). */
export function trailingSize(rec: Uint8Array, flags: number): number {
  let size = 0;
  const entry = (end: number) => {
    let result = 0, shift = 0, k = end;
    while (k > 0) {
      const v = rec[--k];
      result |= (v & 0x7f) << shift;
      shift += 7;
      if (v & 0x80 || shift >= 28) break;
    }
    return result;
  };
  for (let f = flags >> 1; f; f >>= 1) if (f & 1) size += entry(rec.length - size);
  if (flags & 1) size += (rec[rec.length - size - 1] & 3) + 1;
  return size;
}

interface Header { compression: number; textLength: number; textRecords: number; encryption: number; encoding: number; version: number; firstImage: number; fullName: string; extraFlags: number; exth: Map<number, Uint8Array[]>; mobiType: number }

function readHeader(rec0: Uint8Array): Header {
  const compression = u16(rec0, 0);
  const textLength = u32(rec0, 4), textRecords = u16(rec0, 8), encryption = u16(rec0, 12);
  const exth = new Map<number, Uint8Array[]>();
  if (rec0.length < 24 || ascii(rec0, 16, 4) !== 'MOBI') {
    return { compression, textLength, textRecords, encryption, encoding: 1252, version: 0, firstImage: 0xffffffff, fullName: '', extraFlags: 0, exth, mobiType: 0 };
  }
  const len = u32(rec0, 20);
  const encoding = u32(rec0, 28), version = u32(rec0, 36), mobiType = u32(rec0, 24);
  const nameOff = u32(rec0, 84), nameLen = u32(rec0, 88);
  const firstImage = len >= 0x5c ? u32(rec0, 108) : 0xffffffff;
  const extraFlags = len >= 0xe4 && rec0.length >= 244 ? u16(rec0, 242) : 0;
  if (len >= 0x74 && (u32(rec0, 128) & 0x40)) {
    let o = 16 + len;
    if (ascii(rec0, o, 4) === 'EXTH') {
      const count = u32(rec0, o + 8);
      o += 12;
      for (let k = 0; k < count && o + 8 <= rec0.length; k++) {
        const type = u32(rec0, o), size = u32(rec0, o + 4);
        if (size < 8) break;
        const list = exth.get(type) ?? [];
        list.push(rec0.subarray(o + 8, o + size));
        exth.set(type, list);
        o += size;
      }
    }
  }
  const decode = new TextDecoder(encoding === 65001 ? 'utf-8' : 'windows-1252');
  return { compression, textLength, textRecords, encryption, encoding, version, firstImage, fullName: decode.decode(rec0.subarray(nameOff, nameOff + nameLen)), extraFlags, exth, mobiType };
}

/** Records of a Palm database, as views into the file. */
function records(b: Uint8Array): Uint8Array[] {
  if (b.length < 78) throw new MobiError('This file is too short to be a Kindle book.');
  const n = u16(b, 76);
  const offs: number[] = [];
  for (let k = 0; k < n; k++) offs.push(u32(b, 78 + k * 8));
  return offs.map((o, k) => b.subarray(o, k + 1 < n ? offs[k + 1] : b.length));
}

const IMAGE_MAGIC: [number[], string, string][] = [[[0xff, 0xd8, 0xff], 'image/jpeg', 'jpg'], [[0x89, 0x50, 0x4e, 0x47], 'image/png', 'png'], [[0x47, 0x49, 0x46, 0x38], 'image/gif', 'gif'], [[0x42, 0x4d], 'image/bmp', 'bmp']];
const imageType = (r: Uint8Array) => IMAGE_MAGIC.find(([m]) => m.every((v, i) => r[i] === v));

/** Read a Kindle book. Throws MobiError with a plain reason for books that cannot be read here. */
export function readMobi(file: Uint8Array): MobiBook {
  const type = ascii(file, 60, 8);
  if (ascii(file, 0, 4) === 'TPZ0' || ascii(file, 0, 4) === 'TPZ') throw new MobiError('This is a Topaz Kindle book, a different format that cannot be converted here.');
  if (ascii(file, 0, 4) === 'CONT' || (file[0] === 0xea && ascii(file, 1, 7) === 'DRMION')) throw new MobiError('This is a KFX Kindle book, a newer format that cannot be converted here. Download the book as AZW3 or MOBI if the shop offers it.');
  if (type !== 'BOOKMOBI' && type !== 'TEXtREAd') throw new MobiError('This file is not a MOBI, AZW or AZW3 Kindle book.');
  const recs = records(file);
  const h = readHeader(recs[0]);
  if (h.encryption !== 0) throw new MobiError('This Kindle book is protected with DRM, so it cannot be converted. Only books without DRM (from authors, publishers or free libraries) can be.');
  // A combined MOBI and KF8 file: the old part comes first, and its text is complete on its own.
  const base = 0;
  const kf8Only = h.version === 8;
  if (h.compression === 17480) throw new MobiError('This book uses Huffman (HUFF/CDIC) compression, which is not supported here. Convert it with calibre instead.');
  if (h.compression !== 1 && h.compression !== 2) throw new MobiError(`This book uses an unknown compression (${h.compression}).`);
  const raw: Uint8Array[] = [];
  let total = 0;
  for (let k = 1; k <= h.textRecords && base + k < recs.length; k++) {
    const r = recs[base + k];
    const t = r.subarray(0, r.length - trailingSize(r, h.extraFlags));
    const out = h.compression === 2 ? palmdocDecompress(t) : t;
    raw.push(out); total += out.length;
  }
  let text = new Uint8Array(total);
  let at = 0;
  for (const r of raw) { text.set(r, at); at += r.length; }
  if (h.textLength && text.length > h.textLength) text = text.subarray(0, h.textLength);
  const decoder = new TextDecoder(h.encoding === 65001 ? 'utf-8' : 'windows-1252');
  const str = (t: number) => (h.exth.get(t) ?? []).map((v) => new TextDecoder('utf-8').decode(v).trim()).filter(Boolean);

  // Pictures: the records from the first image index on that are image files, numbered from 1.
  const pictures = new Map<number, Resource>();
  if (h.firstImage !== 0xffffffff && h.firstImage < recs.length) {
    for (let k = base + h.firstImage, n = 1; k < recs.length; k++, n++) {
      const r = recs[k];
      const head = ascii(r, 0, 4);
      if (head === 'FLIS' || head === 'FCIS' || head === 'SRCS' || head === 'BOUN' || head === 'FDST' || head === 'DATP' || head === 'RESC' || head === 'CMET' || head === 'kind' || ascii(r, 0, 3) === 'EOF') continue;
      const t = imageType(r);
      if (t) pictures.set(n, { path: `images/image${String(n).padStart(4, '0')}.${t[2]}`, data: r.slice(), type: t[1] });
    }
  }
  const coverOff = h.exth.get(201)?.[0];
  const coverIndex = coverOff && coverOff.length >= 4 ? u32(coverOff, 0) + 1 : 0;
  const cover = pictures.get(coverIndex);

  const html = kf8Only ? kf8Html(decoder.decode(text)) : mobiHtml(text, decoder);
  const chapters = splitChapters(html, pictures, h.fullName || str(503)[0] || 'Book');
  const used = new Set<string>();
  for (const c of chapters) for (const m of c.body.matchAll(/src="\.\.\/(images\/[^"]+)"/g)) used.add(m[1]);
  return {
    title: str(503)[0] || h.fullName || 'Untitled', creators: str(100), publisher: str(101)[0], description: str(103)[0], date: str(106)[0],
    language: str(524)[0], subjects: str(105), chapters, kf8: kf8Only,
    resources: [...pictures.values()].filter((p) => used.has(p.path) && p !== cover), cover,
  };
}

/**
 * The old MOBI markup to HTML: anchors are put at every byte position a `filepos` link points to, links
 * point at them, pictures (`recindex`) become <img data-rec>, and page breaks become chapter marks.
 */
function mobiHtml(text: Uint8Array, decoder: TextDecoder): string {
  const latin = new TextDecoder('latin1').decode(text);
  const targets = new Set<number>();
  for (const m of latin.matchAll(/filepos\s*=\s*["']?0*(\d+)/gi)) targets.add(Number(m[1]));
  const sorted = [...targets].filter((p) => p < text.length).sort((a, b) => a - b);
  const parts: Uint8Array[] = [];
  let last = 0;
  const enc = new TextEncoder();
  for (const p of sorted) {
    // Do not cut inside a tag.
    let q = p;
    const lt = latin.lastIndexOf('<', q - 1), gt = latin.lastIndexOf('>', q - 1);
    if (lt > gt) q = lt;
    parts.push(text.subarray(last, q), enc.encode(`<a id="filepos${p}"></a>`));
    last = q;
  }
  parts.push(text.subarray(last));
  const joined = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of parts) { joined.set(x, o); o += x.length; }
  return decoder.decode(joined)
    .replace(/<mbp:pagebreak\s*\/?>/gi, '<hr data-chapter="1"/>')
    .replace(/<\/?mbp:[^>]*>/gi, '')
    .replace(/filepos\s*=\s*["']?0*(\d+)["']?/gi, 'href="#filepos$1"')
    .replace(/recindex\s*=\s*["']?0*(\d+)["']?/gi, 'data-rec="$1"');
}

/** KF8 text: the skeleton pages and their pieces, stored one after another. The page wrappers are dropped so the pieces read in order. */
function kf8Html(s: string): string {
  return s
    .replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/gi, '')
    .replace(/<head[\s>][\s\S]*?<\/head>/gi, '')
    .replace(/<\/?(html|body)\b[^>]*>/gi, (m) => (/^<body/i.test(m) ? '<hr data-chapter="1"/>' : ''))
    .replace(/src\s*=\s*["']kindle:embed:([0-9A-Va-v]{4})[^"']*["']/g, (_m, n) => `data-rec="${parseInt(n, 32)}"`)
    .replace(/href\s*=\s*["']kindle:pos:[^"']*["']/gi, '')
    .replace(/<link\b[^>]*>/gi, '');
}

/** Chapters at page breaks (each with at least some text), with pictures and links fixed up for the EPUB. */
function splitChapters(html: string, pictures: Map<number, Resource>, fallback: string): NewChapter[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const body = doc.body;
  for (const el of Array.from(body.querySelectorAll('script, style, iframe, object, embed, form, guide, reference, link, meta'))) el.remove();
  for (const img of Array.from(body.querySelectorAll('img'))) {
    const pic = pictures.get(Number(img.getAttribute('data-rec')));
    if (!pic) { img.remove(); continue; }
    img.removeAttribute('data-rec');
    img.setAttribute('src', `../${pic.path}`);
    if (!img.getAttribute('alt')) img.setAttribute('alt', '');
  }
  for (const el of Array.from(body.querySelectorAll('*'))) for (const at of Array.from(el.attributes)) {
    if (/^on/i.test(at.name) || !/^[a-z_][\w.-]*$/i.test(at.name) || /^(width|height|hspace|vspace|align|valign|bgcolor|color|face|size|border|lowrecindex|hirecindex|filepos|mediarecindex)$/i.test(at.name) && el.localName !== 'img' && el.localName !== 'td') el.removeAttribute(at.name);
  }
  for (const f of Array.from(body.querySelectorAll('font'))) f.replaceWith(...Array.from(f.childNodes));
  // Page breaks may sit inside other elements; lift them to the top so the split is clean.
  for (const hr of Array.from(body.querySelectorAll('hr[data-chapter]'))) {
    let el: Element = hr;
    while (el.parentElement && el.parentElement !== body) el = el.parentElement;
    if (el !== hr) { el.parentElement!.insertBefore(hr, el); }
  }
  const groups: Node[][] = [[]];
  for (const n of Array.from(body.childNodes)) {
    if (n.nodeType === 1 && (n as Element).matches('hr[data-chapter]')) { groups.push([]); continue; }
    groups[groups.length - 1].push(n);
  }
  const s = new XMLSerializer();
  const keep = groups.filter((g) => g.some((n) => (n.textContent ?? '').trim() || (n as Element).querySelector?.('img') || (n as Element).localName === 'img'));
  // Every anchor id lives in one chapter; links to it name that chapter's file.
  const where = new Map<string, number>();
  keep.forEach((g, i) => { for (const n of g) if (n.nodeType === 1) for (const a of [(n as Element), ...Array.from((n as Element).querySelectorAll('[id]'))]) if (a.id) where.set(a.id, i); });
  return keep.map((g, i) => {
    for (const n of g) if (n.nodeType === 1) for (const a of [(n as Element), ...Array.from((n as Element).querySelectorAll('a[href^="#"]'))]) {
      if (a.localName !== 'a' || !a.getAttribute('href')?.startsWith('#')) continue;
      const id = a.getAttribute('href')!.slice(1);
      const c = where.get(id);
      if (c === undefined) a.removeAttribute('href'); else if (c !== i) a.setAttribute('href', `ch${String(c + 1).padStart(3, '0')}.xhtml#${id}`);
    }
    const heading = g.map((n) => (n.nodeType === 1 ? ((n as Element).matches('h1,h2,h3') ? n : (n as Element).querySelector('h1,h2,h3')) : null)).find(Boolean);
    const firstText = g.map((n) => (n.textContent ?? '').replace(/\s+/g, ' ').trim()).find((t) => t.length > 0) ?? '';
    const title = (heading?.textContent ?? '').replace(/\s+/g, ' ').trim() || (firstText.length <= 60 ? firstText : '') || (keep.length === 1 ? fallback : `Part ${i + 1}`);
    return { title, body: g.map((n) => s.serializeToString(n)).join('').replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '') || `<p>${esc(title)}</p>` };
  });
}
