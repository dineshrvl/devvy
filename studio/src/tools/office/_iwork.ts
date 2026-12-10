/**
 * Apple iWork files (Pages, Numbers, Keynote) on this device. A saved iWork document is a zip package that
 * usually carries a preview: QuickLook/Preview.pdf (the whole document, in files saved with "include
 * preview" by older versions) or preview.jpg (a picture of the first page or slide). Its text is stored in
 * Snappy-compressed protocol buffer archives (Index/*.iwa, iWork 2013 and later) or in XML (iWork '09).
 * This reads the preview and the text; the full layout needs LibreOffice on the engine. Import inside `run`.
 */

export type IworkKind = 'pages' | 'numbers' | 'key';
export const IWORK_NAME: Record<IworkKind, string> = { pages: 'Pages document', numbers: 'Numbers spreadsheet', key: 'Keynote presentation' };
export const iworkKind = (name: string): IworkKind | null => (/\.pages$/i.test(name) ? 'pages' : /\.numbers$/i.test(name) ? 'numbers' : /\.key$/i.test(name) ? 'key' : null);

export interface IworkPreview { pdf: Uint8Array | null; image: { name: string; bytes: Uint8Array; type: string } | null }
export interface IworkRead extends IworkPreview { text: string; format: 'iwa' | 'xml' | 'unknown'; files: string[] }

// ---------------------------------------------------------------- Snappy and protocol buffers

/** Decompress one raw Snappy block (no framing). */
export function snappyDecompress(src: Uint8Array): Uint8Array {
  let p = 0, len = 0, shift = 0;
  for (;;) { const b = src[p++]; len |= (b & 0x7f) << shift; if (!(b & 0x80)) break; shift += 7; if (shift > 35) throw new Error('Bad Snappy length.'); }
  const out = new Uint8Array(len);
  let o = 0;
  while (p < src.length) {
    const tag = src[p++];
    const kind = tag & 3;
    if (kind === 0) {
      let n = tag >> 2;
      if (n >= 60) { const bytes = n - 59; n = 0; for (let i = 0; i < bytes; i++) n |= src[p++] << (8 * i); }
      n += 1;
      out.set(src.subarray(p, p + n), o); p += n; o += n;
      continue;
    }
    let n: number, off: number;
    if (kind === 1) { n = ((tag >> 2) & 7) + 4; off = ((tag >> 5) << 8) | src[p++]; }
    else if (kind === 2) { n = (tag >> 2) + 1; off = src[p] | (src[p + 1] << 8); p += 2; }
    else { n = (tag >> 2) + 1; off = (src[p] | (src[p + 1] << 8) | (src[p + 2] << 16) | (src[p + 3] << 24)) >>> 0; p += 4; }
    if (!off || off > o) throw new Error('Bad Snappy copy.');
    for (let i = 0; i < n; i++) { out[o] = out[o - off]; o++; }
  }
  return out.subarray(0, o);
}

/** An .iwa file: chunks of [type 0][3-byte little-endian length][Snappy block], one after another. */
export function iwaDecompress(src: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let p = 0;
  while (p + 4 <= src.length) {
    const type = src[p], n = src[p + 1] | (src[p + 2] << 8) | (src[p + 3] << 16);
    p += 4;
    if (type !== 0) throw new Error('Unknown .iwa chunk.');
    parts.push(snappyDecompress(src.subarray(p, p + n)));
    p += n;
  }
  const total = parts.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const x of parts) { out.set(x, o); o += x.length; }
  return out;
}

interface Field { no: number; wire: number; value: number | Uint8Array }

function varint(b: Uint8Array, p: number): [number, number] {
  let v = 0, mul = 1, i = p;
  for (;;) {
    if (i >= b.length) throw new Error('Truncated varint.');
    const x = b[i++];
    v += (x & 0x7f) * mul;
    if (!(x & 0x80)) break;
    mul *= 128;
    if (mul > 2 ** 63) throw new Error('Varint too long.');
  }
  return [v, i];
}

/** The fields of one protocol buffer message (wire types 0, 1, 2 and 5). */
export function pbFields(b: Uint8Array): Field[] {
  const out: Field[] = [];
  let p = 0;
  while (p < b.length) {
    const [key, q] = varint(b, p); p = q;
    const no = Math.floor(key / 8), wire = key & 7;
    if (wire === 0) { const [v, r] = varint(b, p); p = r; out.push({ no, wire, value: v }); }
    else if (wire === 2) { const [n, r] = varint(b, p); p = r; out.push({ no, wire, value: b.subarray(p, p + n) }); p += n; }
    else if (wire === 1) { out.push({ no, wire, value: b.subarray(p, p + 8) }); p += 8; }
    else if (wire === 5) { out.push({ no, wire, value: b.subarray(p, p + 4) }); p += 4; }
    else throw new Error(`Unsupported wire type ${wire}.`);
  }
  return out;
}

/** The objects of a decompressed .iwa archive: each ArchiveInfo (an id and message infos) followed by its payloads. */
export function iwaObjects(b: Uint8Array): { id: number; type: number; payload: Uint8Array }[] {
  const out: { id: number; type: number; payload: Uint8Array }[] = [];
  let p = 0;
  while (p < b.length) {
    const [n, q] = varint(b, p); p = q;
    const info = pbFields(b.subarray(p, p + n)); p += n;
    const id = Number(info.find((f) => f.no === 1)?.value ?? 0);
    for (const mi of info.filter((f) => f.no === 2 && f.value instanceof Uint8Array)) {
      const m = pbFields(mi.value as Uint8Array);
      const type = Number(m.find((f) => f.no === 1)?.value ?? 0);
      const len = Number(m.find((f) => f.no === 3)?.value ?? 0);
      out.push({ id, type, payload: b.subarray(p, p + len) });
      p += len;
    }
  }
  return out;
}

/** TSWP.StorageArchive: the text of a body, text box, shape, note or table cell (field 3, repeated string). */
const STORAGE_TYPES = new Set([2001, 2005]);
const utf8 = new TextDecoder('utf-8', { fatal: false });

export function iwaText(decompressed: Uint8Array): string[] {
  const texts: string[] = [];
  for (const o of iwaObjects(decompressed)) {
    if (!STORAGE_TYPES.has(o.type)) continue;
    let fields: Field[];
    try { fields = pbFields(o.payload); } catch { continue; }
    const t = fields.filter((f) => f.no === 3 && f.value instanceof Uint8Array).map((f) => utf8.decode(f.value as Uint8Array)).join('');
    const clean = t.replace(/\uFFFC/g, '').replace(/[\u2028\u2029]/g, '\n').replace(/\r\n?/g, '\n').trim();
    if (clean) texts.push(clean);
  }
  return texts;
}

// ---------------------------------------------------------------- the package

const PREVIEW_PDF = ['QuickLook/Preview.pdf', 'Preview.pdf', 'preview.pdf'];
const PREVIEW_IMG = ['preview.jpg', 'QuickLook/Preview.jpg', 'preview-web.jpg', 'QuickLook/Thumbnail.jpg', 'Thumbnail.jpg', 'preview-micro.jpg', 'QuickLook/Thumbnail.png'];

/** Read an iWork package: its preview PDF or picture, and its text. */
export async function readIwork(src: Blob | Uint8Array): Promise<IworkRead> {
  const bytes = ArrayBuffer.isView(src) ? new Uint8Array(src.buffer, src.byteOffset, src.byteLength) : new Uint8Array(await (src as Blob).arrayBuffer());
  const JSZip = (await import('jszip')).default;
  let zip: import('jszip');
  try { zip = await JSZip.loadAsync(bytes); }
  catch { throw new Error('This file could not be opened as an iWork document. Pages, Numbers and Keynote files saved as a folder (package) cannot be read in a browser: in the app, choose File > Advanced > Change File Type > Single File, then try again.'); }
  const files = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  const find = (want: string[]) => { for (const w of want) { const hit = files.find((n) => n.toLowerCase() === w.toLowerCase() || n.toLowerCase().endsWith(`/${w.toLowerCase()}`)); if (hit) return hit; } return null; };
  const pdfName = find(PREVIEW_PDF);
  const imgName = find(PREVIEW_IMG);
  const pdf = pdfName ? await zip.file(pdfName)!.async('uint8array') : null;
  const image = imgName ? { name: imgName.split('/').pop()!, bytes: await zip.file(imgName)!.async('uint8array'), type: /\.png$/i.test(imgName) ? 'image/png' : 'image/jpeg' } : null;

  let text = '';
  let format: IworkRead['format'] = 'unknown';
  const iwas = files.filter((n) => /^Index\/.*\.iwa$/i.test(n)).sort((a, b) => (/Document\.iwa$/i.test(a) ? -1 : /Document\.iwa$/i.test(b) ? 1 : a.localeCompare(b, undefined, { numeric: true })));
  if (iwas.length) {
    format = 'iwa';
    const parts: string[] = [];
    for (const n of iwas) {
      try { parts.push(...iwaText(iwaDecompress(await zip.file(n)!.async('uint8array')))); } catch { /* an archive this reader does not understand is skipped */ }
    }
    text = [...new Set(parts)].join('\n\n');
  } else {
    const xmlName = find(['index.xml', 'index.apxl', 'Index.xml']) ?? find(['index.xml.gz', 'index.apxl.gz']);
    if (xmlName) {
      format = 'xml';
      let xml: string;
      if (/\.gz$/i.test(xmlName)) { const { gunzipSync } = await import('fflate'); xml = utf8.decode(gunzipSync(await zip.file(xmlName)!.async('uint8array'))); }
      else xml = await zip.file(xmlName)!.async('string');
      text = xmlText(xml);
    }
  }
  return { pdf, image, text, format, files };
}

/** Text of an iWork '09 XML document: its paragraphs (sf:p) or, for Numbers, its cell texts. */
export function xmlText(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const ps = Array.from(doc.getElementsByTagName('*')).filter((e) => e.localName === 'p' && /iwork|sf/.test(e.namespaceURI ?? e.prefix ?? ''));
  const lines = (ps.length ? ps : Array.from(doc.getElementsByTagName('*')).filter((e) => e.localName === 'ct' || e.localName === 's' && e.prefix === 'sf'))
    .map((p) => (p.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return lines.join('\n');
}
