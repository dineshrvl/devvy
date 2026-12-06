/**
 * Lossless metadata removal and editing for JPEG, PNG and WebP.
 *
 * Nothing here decodes or re-encodes a picture. The file is walked as a list of segments
 * (JPEG) or chunks (PNG, WebP); metadata blocks are dropped or rewritten and everything else,
 * including the compressed image data, is copied byte for byte.
 */

export type ImageFormat = 'jpeg' | 'png' | 'webp';
export interface Block { /** Marker or chunk name as stored in the file. */ id: string; /** What it holds, in plain words. */ label: string; bytes: number; kind: BlockKind }
export type BlockKind = 'image' | 'structure' | 'exif' | 'xmp' | 'iptc' | 'comment' | 'icc' | 'text' | 'time' | 'vendor' | 'trailing';

export interface CleanPolicy {
  /** What to do with the EXIF block: remove it, keep it, or rewrite it. Default: keep only the orientation tag. */
  exif?: 'strip' | 'keep' | ExifEdit;
  /** Remove XMP. Default true. */
  xmp?: boolean;
  /** Remove IPTC / Photoshop resources. Default true. */
  iptc?: boolean;
  /** Remove comments and text chunks. Default true. */
  comments?: boolean;
  /** Remove the embedded colour profile. Default false: colours stay exactly as they were. */
  icc?: boolean;
  /** Remove vendor blocks (maker application segments, multi-picture index, PNG timestamps). Default true. */
  vendor?: boolean;
  /** Remove bytes after the end of the image (embedded previews, motion-photo video, appended data). Default true. */
  trailing?: boolean;
}
export interface CleanResult { format: ImageFormat; bytes: Uint8Array; removed: Block[]; kept: Block[]; /** Orientation value that was kept in a minimal EXIF block, if any. */ orientationKept: number | null }

const ascii = (b: Uint8Array, at: number, n: number) => { let s = ''; for (let i = at; i < at + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const startsWith = (b: Uint8Array, at: number, text: string) => ascii(b, at, text.length) === text;
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export function detectFormat(b: Uint8Array): ImageFormat | null {
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  return null;
}

// ---------------------------------------------------------------------------------------------
// EXIF (TIFF) reading and rewriting
// ---------------------------------------------------------------------------------------------

export type IfdName = 'ifd0' | 'exif' | 'gps' | 'interop' | 'ifd1';
export interface ExifEntry { tag: number; type: number; count: number; /** Value bytes in the file's own byte order. */ data: Uint8Array }
export interface ExifTree { little: boolean; ifds: Partial<Record<IfdName, ExifEntry[]>>; thumbnail: Uint8Array | null }
export interface ExifEdit {
  /** Return true to drop a tag. */
  drop?: (ifd: IfdName, tag: number) => boolean;
  /** Text tags to write, by tag number, in IFD0 (0x010e description, 0x013b artist, 0x8298 copyright, 0x0131 software, 0x0132 date) or the EXIF IFD (0x9003, 0x9004 dates). An empty string removes the tag. */
  set?: { ifd: IfdName; tag: number; value: string }[];
  dropThumbnail?: boolean;
}

const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
const POINTERS: Record<number, IfdName> = { 0x8769: 'exif', 0x8825: 'gps', 0xa005: 'interop' };
const THUMB_OFFSET = 0x0201, THUMB_LENGTH = 0x0202;

/** Parses the TIFF structure of an EXIF block. Returns null when it is not valid. */
export function parseExif(tiff: Uint8Array): ExifTree | null {
  if (tiff.length < 8) return null;
  const little = tiff[0] === 0x49 && tiff[1] === 0x49;
  if (!little && !(tiff[0] === 0x4d && tiff[1] === 0x4d)) return null;
  const v = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  if (v.getUint16(2, little) !== 42) return null;
  const seen = new Set<number>();
  const readIfd = (at: number): { entries: ExifEntry[]; next: number } | null => {
    if (!at || seen.has(at) || at + 2 > tiff.length) return null;
    seen.add(at);
    const n = v.getUint16(at, little);
    if (at + 2 + n * 12 > tiff.length) return null;
    const entries: ExifEntry[] = [];
    for (let i = 0; i < n; i++) {
      const p = at + 2 + i * 12;
      const tag = v.getUint16(p, little), type = v.getUint16(p + 2, little), count = v.getUint32(p + 4, little);
      const size = (TYPE_SIZE[type] ?? 0) * count;
      if (!size || size > tiff.length) continue;
      const from = size <= 4 ? p + 8 : v.getUint32(p + 8, little);
      if (from + size > tiff.length) continue;
      entries.push({ tag, type, count, data: tiff.slice(from, from + size) });
    }
    const nextAt = at + 2 + n * 12;
    return { entries, next: nextAt + 4 <= tiff.length ? v.getUint32(nextAt, little) : 0 };
  };
  const u32 = (e: ExifEntry) => new DataView(e.data.buffer, e.data.byteOffset, e.data.byteLength).getUint32(0, little);
  const tree: ExifTree = { little, ifds: {}, thumbnail: null };
  const first = readIfd(v.getUint32(4, little));
  if (!first) return null;
  tree.ifds.ifd0 = first.entries;
  const follow = (owner: ExifEntry[]) => {
    for (const e of owner) {
      const name = POINTERS[e.tag];
      if (!name || e.data.length < 4 || tree.ifds[name]) continue;
      const sub = readIfd(u32(e));
      if (sub) { tree.ifds[name] = sub.entries; if (name === 'exif') follow(sub.entries); }
    }
  };
  follow(first.entries);
  const second = readIfd(first.next);
  if (second) {
    tree.ifds.ifd1 = second.entries;
    const off = second.entries.find((e) => e.tag === THUMB_OFFSET), len = second.entries.find((e) => e.tag === THUMB_LENGTH);
    if (off && len && off.data.length >= 4 && len.data.length >= 4) {
      const o = u32(off), l = u32(len);
      if (l > 0 && o + l <= tiff.length) tree.thumbnail = tiff.slice(o, o + l);
    }
  }
  return tree;
}

/** Writes an EXIF tree back to TIFF bytes with fresh offsets. Returns null when no tag is left. */
export function serializeExif(tree: ExifTree): Uint8Array | null {
  const little = tree.little;
  const pointerTags = new Set(Object.keys(POINTERS).map(Number));
  const clean = (name: IfdName) => (tree.ifds[name] ?? []).filter((e) => !pointerTags.has(e.tag) && !(name === 'ifd1' && (e.tag === THUMB_OFFSET || e.tag === THUMB_LENGTH)));
  const lists: Record<IfdName, ExifEntry[]> = { ifd0: clean('ifd0'), exif: clean('exif'), gps: clean('gps'), interop: clean('interop'), ifd1: clean('ifd1') };
  const thumb = tree.thumbnail && lists.ifd1.length + 1 > 0 && tree.ifds.ifd1 ? tree.thumbnail : null;
  if (!thumb) lists.ifd1 = [];
  const has = (n: IfdName) => lists[n].length > 0 || (n === 'ifd1' && !!thumb);
  if (!has('ifd0') && !has('exif') && !has('gps') && !has('interop') && !has('ifd1')) return null;

  const long = (n: number): ExifEntry => { const d = new Uint8Array(4); new DataView(d.buffer).setUint32(0, n, little); return { tag: 0, type: 4, count: 1, data: d }; };
  // Pointer entries are added with placeholder values, then patched once every block has an address.
  const order: IfdName[] = ['ifd0', 'exif', 'interop', 'gps', 'ifd1'];
  const withPointers: Record<IfdName, ExifEntry[]> = { ...lists };
  if (has('interop')) withPointers.exif = [...lists.exif, { ...long(0), tag: 0xa005 }];
  if (has('exif') || has('interop')) withPointers.ifd0 = [...lists.ifd0, { ...long(0), tag: 0x8769 }];
  if (has('gps')) withPointers.ifd0 = [...withPointers.ifd0, { ...long(0), tag: 0x8825 }];
  if (thumb) withPointers.ifd1 = [...lists.ifd1, { ...long(0), tag: THUMB_OFFSET }, { ...long(thumb.length), tag: THUMB_LENGTH }];
  for (const n of order) withPointers[n] = [...withPointers[n]].sort((a, b) => a.tag - b.tag);
  const present = order.filter((n) => withPointers[n].length > 0 || n === 'ifd0');

  const address: Partial<Record<IfdName, number>> = {};
  let at = 8;
  for (const n of present) {
    address[n] = at;
    at += 2 + withPointers[n].length * 12 + 4;
    for (const e of withPointers[n]) if (e.data.length > 4) at += e.data.length + (e.data.length & 1);
  }
  const thumbAt = at;
  const out = new Uint8Array(at + (thumb ? thumb.length : 0));
  const v = new DataView(out.buffer);
  out[0] = out[1] = little ? 0x49 : 0x4d;
  v.setUint16(2, 42, little); v.setUint32(4, 8, little);
  const target: Record<number, number | undefined> = { 0x8769: address.exif, 0x8825: address.gps, 0xa005: address.interop };
  for (const n of present) {
    const list = withPointers[n];
    let p = address[n]!;
    v.setUint16(p, list.length, little); p += 2;
    let extra = address[n]! + 2 + list.length * 12 + 4;
    for (const e of list) {
      v.setUint16(p, e.tag, little); v.setUint16(p + 2, e.type, little); v.setUint32(p + 4, e.count, little);
      if (pointerTags.has(e.tag)) v.setUint32(p + 8, target[e.tag] ?? 0, little);
      else if (n === 'ifd1' && e.tag === THUMB_OFFSET) v.setUint32(p + 8, thumbAt, little);
      else if (e.data.length <= 4) out.set(e.data, p + 8);
      else { v.setUint32(p + 8, extra, little); out.set(e.data, extra); extra += e.data.length + (e.data.length & 1); }
      p += 12;
    }
    v.setUint32(p, n === 'ifd0' && address.ifd1 ? address.ifd1 : 0, little);
  }
  if (thumb) out.set(thumb, thumbAt);
  return out;
}

/** The orientation stored in an EXIF block (1 to 8), or null. */
export function exifOrientation(tiff: Uint8Array): number | null {
  const tree = parseExif(tiff);
  const e = tree?.ifds.ifd0?.find((x) => x.tag === 0x0112);
  if (!tree || !e || e.data.length < 2) return null;
  const n = new DataView(e.data.buffer, e.data.byteOffset, e.data.byteLength).getUint16(0, tree.little);
  return n >= 1 && n <= 8 ? n : null;
}

/** A minimal EXIF block that carries nothing but the orientation. */
export function orientationOnly(orientation: number): Uint8Array {
  const d = new Uint8Array(2); new DataView(d.buffer).setUint16(0, orientation, false);
  return serializeExif({ little: false, ifds: { ifd0: [{ tag: 0x0112, type: 3, count: 1, data: d }] }, thumbnail: null })!;
}

/** Applies an edit to an EXIF block (or to none, when tags are being added). Returns null when nothing is left. */
export function editExif(tiff: Uint8Array | null, edit: ExifEdit): Uint8Array | null {
  const tree: ExifTree = (tiff && parseExif(tiff)) || { little: false, ifds: { ifd0: [] }, thumbnail: null };
  for (const name of Object.keys(tree.ifds) as IfdName[]) {
    if (edit.drop) tree.ifds[name] = tree.ifds[name]!.filter((e) => POINTERS[e.tag] || !edit.drop!(name, e.tag));
  }
  if (edit.dropThumbnail || (edit.drop && tree.ifds.ifd1 && !tree.ifds.ifd1.length)) { tree.thumbnail = null; delete tree.ifds.ifd1; }
  for (const s of edit.set ?? []) {
    const list = (tree.ifds[s.ifd] ??= []);
    const at = list.findIndex((e) => e.tag === s.tag);
    if (at >= 0) list.splice(at, 1);
    if (s.value) {
      // EXIF text is ASCII; the copyright, artist and description tags are widely read as UTF-8, which is what is written here.
      const text = new TextEncoder().encode(`${s.value}\0`);
      list.push({ tag: s.tag, type: 2, count: text.length, data: text });
    }
  }
  return serializeExif(tree);
}

function handleExif(tiff: Uint8Array, policy: CleanPolicy): { out: Uint8Array | null; orientation: number | null } {
  const mode = policy.exif ?? 'strip';
  if (mode === 'keep') return { out: tiff, orientation: null };
  if (mode === 'strip') {
    const o = exifOrientation(tiff);
    // Orientation 1 is the default, so nothing needs to stay. Any other value is kept so the picture still displays the right way up.
    return o && o !== 1 ? { out: orientationOnly(o), orientation: o } : { out: null, orientation: null };
  }
  return { out: editExif(tiff, mode), orientation: null };
}

// ---------------------------------------------------------------------------------------------
// JPEG
// ---------------------------------------------------------------------------------------------

interface JpegSegment { marker: number; start: number; end: number; block: Block }
const EXIF_ID = 'Exif\0\0', XMP_ID = 'http://ns.adobe.com/xap/1.0/\0', XMP_EXT_ID = 'http://ns.adobe.com/xmp/extension/\0';

function classifyJpeg(b: Uint8Array, marker: number, start: number, end: number): Block {
  const body = start + 4, bytes = end - start, id = `FF${marker.toString(16).toUpperCase().padStart(2, '0')}`;
  const app = marker >= 0xe0 && marker <= 0xef ? marker - 0xe0 : -1;
  const mk = (label: string, kind: BlockKind): Block => ({ id: app >= 0 ? `APP${app}` : marker === 0xfe ? 'COM' : id, label, bytes, kind });
  if (marker === 0xfe) return mk('Comment', 'comment');
  if (app === 0) return startsWith(b, body, 'JFIF\0') ? mk('JFIF header', 'structure') : startsWith(b, body, 'JFXX\0') ? mk('JFIF extension thumbnail', 'vendor') : mk('Application data', 'vendor');
  if (app === 1) return startsWith(b, body, EXIF_ID) ? mk('EXIF', 'exif') : startsWith(b, body, XMP_ID) ? mk('XMP', 'xmp') : startsWith(b, body, XMP_EXT_ID) ? mk('Extended XMP', 'xmp') : mk('Application data', 'vendor');
  if (app === 2) return startsWith(b, body, 'ICC_PROFILE\0') ? mk('ICC colour profile', 'icc') : startsWith(b, body, 'MPF\0') ? mk('Multi-picture index (MPF)', 'vendor') : startsWith(b, body, 'FPXR\0') ? mk('FlashPix data', 'vendor') : mk('Application data', 'vendor');
  if (app === 13) return mk('Photoshop resources and IPTC', 'iptc');
  // The Adobe segment tells decoders how the colour channels are stored, so it is part of the picture.
  if (app === 14 && startsWith(b, body, 'Adobe')) return mk('Adobe colour transform', 'structure');
  if (app === 11 && startsWith(b, body, 'JP')) return mk('JUMBF / content credentials', 'vendor');
  if (app > 0) return mk(app === 12 ? 'Ducky / picture info' : 'Maker application data', 'vendor');
  return mk('Image structure', 'structure');
}

/** Lists the segments before the image data, the image data itself and any bytes after the end marker. */
export function scanJpeg(b: Uint8Array): { segments: JpegSegment[]; imageStart: number; imageEnd: number } {
  const segments: JpegSegment[] = [];
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) throw new Error('This JPEG is damaged: a segment marker is missing.');
    const marker = b[p + 1];
    if (marker === 0xff) { p++; continue; }
    if (marker === 0xda || marker === 0xd9) break;
    const len = (b[p + 2] << 8) | b[p + 3];
    if (len < 2 || p + 2 + len > b.length) throw new Error('This JPEG is damaged: a segment runs past the end of the file.');
    segments.push({ marker, start: p, end: p + 2 + len, block: classifyJpeg(b, marker, p, p + 2 + len) });
    p += 2 + len;
  }
  const imageStart = p;
  // Walk the scans to the end-of-image marker. Inside a scan, FF00 is a data byte and FFD0 to FFD7 are restart markers.
  let end = b.length;
  while (p + 1 < b.length) {
    if (b[p] !== 0xff) { p++; continue; }
    const m = b[p + 1];
    if (m === 0x00 || m === 0xff || (m >= 0xd0 && m <= 0xd7)) { p += m === 0xff ? 1 : 2; continue; }
    if (m === 0xd9) { end = p + 2; break; }
    if (p + 4 > b.length) break;
    p += 2 + ((b[p + 2] << 8) | b[p + 3]);
  }
  return { segments, imageStart, imageEnd: end };
}

function jpegSegment(marker: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + body.length);
  out[0] = 0xff; out[1] = marker; out[2] = (body.length + 2) >> 8; out[3] = (body.length + 2) & 0xff;
  out.set(body, 4);
  return out;
}
const drops = (kind: BlockKind, p: CleanPolicy) => (kind === 'xmp' ? p.xmp !== false : kind === 'iptc' ? p.iptc !== false : kind === 'comment' || kind === 'text' ? p.comments !== false
  : kind === 'icc' ? !!p.icc : kind === 'vendor' || kind === 'time' ? p.vendor !== false : kind === 'trailing' ? p.trailing !== false : false);

function cleanJpeg(b: Uint8Array, policy: CleanPolicy): CleanResult {
  const { segments, imageStart, imageEnd } = scanJpeg(b);
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  const removed: Block[] = [], kept: Block[] = [];
  let orientationKept: number | null = null, exifDone = false;
  const edit = typeof policy.exif === 'object' ? policy.exif : null;
  const hasExif = segments.some((s) => s.block.kind === 'exif');
  const addExif = () => {
    // Tags are being added to a file that has no EXIF block: write one where readers expect it, after the JFIF header.
    if (exifDone || hasExif || !edit?.set?.some((s) => s.value)) return;
    exifDone = true;
    const made = editExif(null, edit);
    if (made && made.length + 8 <= 65535) { parts.push(jpegSegment(0xe1, concat([new TextEncoder().encode(EXIF_ID), made]))); kept.push({ id: 'APP1', label: 'EXIF (new)', bytes: made.length + 10, kind: 'exif' }); }
  };
  segments.forEach((s, i) => {
    if (i === 0 && !(s.marker === 0xe0)) addExif();
    const raw = b.subarray(s.start, s.end);
    if (s.block.kind === 'exif') {
      const r = handleExif(b.subarray(s.start + 10, s.end), policy);
      if (r.out && r.out.length + 8 <= 65535) {
        const seg = jpegSegment(0xe1, concat([b.subarray(s.start + 4, s.start + 10), r.out]));
        parts.push(seg);
        orientationKept = r.orientation ?? orientationKept;
        if (seg.length < raw.length) removed.push({ ...s.block, bytes: raw.length - seg.length, label: r.orientation ? 'EXIF (all tags except orientation)' : 'EXIF (selected tags)' });
        kept.push({ ...s.block, bytes: seg.length, label: r.orientation ? 'EXIF (orientation only)' : 'EXIF' });
      } else removed.push(s.block);
    } else if (drops(s.block.kind, policy)) removed.push(s.block);
    else { parts.push(raw); kept.push(s.block); }
    if (i === 0 && s.marker === 0xe0) addExif();
  });
  if (!segments.length) addExif();
  parts.push(b.subarray(imageStart, imageEnd));
  kept.push({ id: 'SOS', label: 'Compressed image data (untouched)', bytes: imageEnd - imageStart, kind: 'image' });
  if (imageEnd < b.length) {
    const tail: Block = { id: 'after EOI', label: 'Data after the end of the image (embedded preview, motion photo or appended data)', bytes: b.length - imageEnd, kind: 'trailing' };
    if (drops('trailing', policy)) removed.push(tail); else { parts.push(b.subarray(imageEnd)); kept.push(tail); }
  }
  return { format: 'jpeg', bytes: concat(parts), removed, kept, orientationKept };
}

// ---------------------------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------------------------

let crcTable: Uint32Array | null = null;
export function crc32(b: Uint8Array): number {
  if (!crcTable) { crcTable = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
const PNG_KINDS: Record<string, [string, BlockKind]> = {
  tEXt: ['Text', 'text'], zTXt: ['Compressed text', 'text'], iTXt: ['International text (often XMP)', 'text'], eXIf: ['EXIF', 'exif'], tIME: ['Last-modified time', 'time'],
  iCCP: ['ICC colour profile', 'icc'], IHDR: ['Header', 'structure'], PLTE: ['Palette', 'structure'], IDAT: ['Compressed image data (untouched)', 'image'], IEND: ['End marker', 'structure'],
  fdAT: ['Animation frame data (untouched)', 'image'], acTL: ['Animation control', 'structure'], fcTL: ['Frame control', 'structure'],
  caBX: ['Content credentials (C2PA)', 'vendor'],
};

function cleanPng(b: Uint8Array, policy: CleanPolicy): CleanResult {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  const removed: Block[] = [], kept: Block[] = [];
  const tally = (list: Block[], blk: Block) => { const last = list[list.length - 1]; if (last && last.id === blk.id && blk.kind === 'image') last.bytes += blk.bytes; else list.push(blk); };
  let orientationKept: number | null = null, p = 8, ended = false, hadExif = false;
  const edit = typeof policy.exif === 'object' ? policy.exif : null;
  while (p + 12 <= b.length) {
    const len = v.getUint32(p), type = ascii(b, p + 4, 4), end = p + 12 + len;
    if (end > b.length) throw new Error('This PNG is damaged: a chunk runs past the end of the file.');
    const [label, kind] = PNG_KINDS[type] ?? [/^[a-z]/.test(type) ? 'Ancillary chunk' : 'Image structure', 'structure' as BlockKind];
    const block: Block = { id: type, label, bytes: end - p, kind };
    const raw = b.subarray(p, end);
    if (type === 'IEND' && !hadExif && edit?.set?.some((s) => s.value)) {
      const made = editExif(null, edit);
      if (made) { const c = pngChunk('eXIf', made); parts.push(c); kept.push({ id: 'eXIf', label: 'EXIF (new)', bytes: c.length, kind: 'exif' }); }
    }
    if (kind === 'exif') {
      hadExif = true;
      const r = handleExif(b.subarray(p + 8, p + 8 + len), policy);
      if (r.out) {
        const c = r.out === b.subarray(p + 8, p + 8 + len) || policy.exif === 'keep' ? raw : pngChunk('eXIf', r.out);
        parts.push(c); orientationKept = r.orientation ?? orientationKept;
        if (c.length < raw.length) removed.push({ ...block, bytes: raw.length - c.length, label: r.orientation ? 'EXIF (all tags except orientation)' : 'EXIF (selected tags)' });
        kept.push({ ...block, bytes: c.length, label: r.orientation ? 'EXIF (orientation only)' : 'EXIF' });
      } else removed.push(block);
    } else if (drops(kind, policy)) {
      // Name the text keyword so the report says what was there, for example "Software" or "XML:com.adobe.xmp".
      const key = kind === 'text' ? ascii(b, p + 8, Math.min(len, 79)).split('\0')[0] : '';
      removed.push(key ? { ...block, label: `${label}: ${key}` } : block);
    } else { parts.push(raw); tally(kept, block); }
    p = end;
    if (type === 'IEND') { ended = true; break; }
  }
  if (!ended) throw new Error('This PNG is damaged: the end marker is missing.');
  if (p < b.length) {
    const tail: Block = { id: 'after IEND', label: 'Data after the end of the image', bytes: b.length - p, kind: 'trailing' };
    if (drops('trailing', policy)) removed.push(tail); else { parts.push(b.subarray(p)); kept.push(tail); }
  }
  return { format: 'png', bytes: concat(parts), removed, kept, orientationKept };
}

// ---------------------------------------------------------------------------------------------
// WebP
// ---------------------------------------------------------------------------------------------

function riffChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length + (data.length & 1));
  for (let i = 0; i < 4; i++) out[i] = type.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}
const WEBP_KINDS: Record<string, [string, BlockKind]> = {
  'VP8 ': ['Compressed image data (untouched)', 'image'], VP8L: ['Compressed image data (untouched)', 'image'], VP8X: ['Extended header', 'structure'], ALPH: ['Transparency data (untouched)', 'image'],
  ANIM: ['Animation control', 'structure'], ANMF: ['Animation frame (untouched)', 'image'], ICCP: ['ICC colour profile', 'icc'], EXIF: ['EXIF', 'exif'], 'XMP ': ['XMP', 'xmp'],
};

function cleanWebp(b: Uint8Array, policy: CleanPolicy): CleanResult {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const riffEnd = Math.min(b.length, 8 + v.getUint32(4, true));
  const chunks: { type: string; data: Uint8Array; block: Block }[] = [];
  const removed: Block[] = [], kept: Block[] = [];
  let orientationKept: number | null = null;
  for (let p = 12; p + 8 <= riffEnd;) {
    const type = ascii(b, p, 4), len = v.getUint32(p + 4, true), end = p + 8 + len;
    if (end > b.length) throw new Error('This WebP file is damaged: a chunk runs past the end of the file.');
    const [label, kind] = WEBP_KINDS[type] ?? ['Unknown chunk', 'vendor' as BlockKind];
    const block: Block = { id: type.trim(), label, bytes: 8 + len + (len & 1), kind };
    let data = b.subarray(p + 8, end);
    if (kind === 'exif') {
      // Some writers put the JPEG "Exif\0\0" prefix in front of the TIFF data.
      const skip = startsWith(data, 0, EXIF_ID) ? 6 : 0;
      const r = handleExif(data.subarray(skip), policy);
      if (r.out) {
        const before = data.length;
        if (policy.exif !== 'keep') data = r.out;
        orientationKept = r.orientation ?? orientationKept;
        if (data.length < before) removed.push({ ...block, bytes: before - data.length, label: r.orientation ? 'EXIF (all tags except orientation)' : 'EXIF (selected tags)' });
        chunks.push({ type, data, block: { ...block, bytes: 8 + data.length + (data.length & 1), label: r.orientation ? 'EXIF (orientation only)' : 'EXIF' } });
      } else removed.push(block);
    } else if (drops(kind, policy)) removed.push(block);
    else chunks.push({ type, data, block });
    p = end + (len & 1);
  }
  const edit = typeof policy.exif === 'object' ? policy.exif : null;
  if (edit?.set?.some((s) => s.value) && !chunks.some((c) => c.type === 'EXIF')) {
    const made = editExif(null, edit);
    // An EXIF chunk needs the extended (VP8X) layout; a simple file without one is left as it is rather than rebuilt.
    if (made && chunks.some((c) => c.type === 'VP8X')) chunks.push({ type: 'EXIF', data: made, block: { id: 'EXIF', label: 'EXIF (new)', bytes: 8 + made.length + (made.length & 1), kind: 'exif' } });
  }
  // The extended header has one flag per optional chunk: they must match what is left.
  const x = chunks.find((c) => c.type === 'VP8X');
  if (x && x.data.length >= 1) {
    const d = x.data.slice();
    const flag = (bit: number, on: boolean) => { d[0] = on ? d[0] | bit : d[0] & ~bit; };
    flag(0x20, chunks.some((c) => c.type === 'ICCP'));
    flag(0x08, chunks.some((c) => c.type === 'EXIF'));
    flag(0x04, chunks.some((c) => c.type === 'XMP '));
    x.data = d;
  }
  const body = concat(chunks.map((c) => riffChunk(c.type, c.data)));
  const head = new Uint8Array(12);
  head.set(b.subarray(0, 4), 0); head.set(b.subarray(8, 12), 8);
  new DataView(head.buffer).setUint32(4, 4 + body.length, true);
  const parts = [head, body];
  for (const c of chunks) { const last = kept[kept.length - 1]; if (last && last.id === c.block.id && c.block.kind === 'image') last.bytes += c.block.bytes; else kept.push({ ...c.block }); }
  if (riffEnd < b.length) {
    const tail: Block = { id: 'after RIFF', label: 'Data after the end of the image', bytes: b.length - riffEnd, kind: 'trailing' };
    if (drops('trailing', policy)) removed.push(tail); else { parts.push(b.subarray(riffEnd)); kept.push(tail); }
  }
  return { format: 'webp', bytes: concat(parts), removed, kept, orientationKept };
}

/** Removes or rewrites metadata without touching the compressed picture. Throws for other file types. */
export function cleanImage(bytes: Uint8Array, policy: CleanPolicy = {}): CleanResult {
  const format = detectFormat(bytes);
  if (format === 'jpeg') return cleanJpeg(bytes, policy);
  if (format === 'png') return cleanPng(bytes, policy);
  if (format === 'webp') return cleanWebp(bytes, policy);
  throw new Error('Only JPEG, PNG and WebP files can be cleaned without re-encoding.');
}

/** The structure of a file as a list of blocks, in file order, without changing anything. */
export function listBlocks(bytes: Uint8Array): Block[] {
  return cleanImage(bytes, { exif: 'keep', xmp: false, iptc: false, comments: false, icc: false, vendor: false, trailing: false }).kept;
}

/** The raw EXIF (TIFF) bytes of a JPEG, PNG or WebP file, or null. */
export function exifBytes(b: Uint8Array): Uint8Array | null {
  const format = detectFormat(b);
  if (format === 'jpeg') { const s = scanJpeg(b).segments.find((x) => x.block.kind === 'exif'); return s ? b.subarray(s.start + 10, s.end) : null; }
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (format === 'png') for (let p = 8; p + 12 <= b.length;) { const len = v.getUint32(p); if (ascii(b, p + 4, 4) === 'eXIf') return b.subarray(p + 8, p + 8 + len); p += 12 + len; }
  if (format === 'webp') for (let p = 12; p + 8 <= b.length;) { const len = v.getUint32(p + 4, true); if (ascii(b, p, 4) === 'EXIF') { const d = b.subarray(p + 8, p + 8 + len); return startsWith(d, 0, EXIF_ID) ? d.subarray(6) : d; } p += 8 + len + (len & 1); }
  return null;
}

/** Tags by privacy group, for choosing what to remove. Each entry is [IFD, tag number]. */
export const TAG_GROUPS: Record<string, { label: string; tags: [IfdName, number][]; ifds?: IfdName[] }> = {
  gps: { label: 'GPS location', tags: [], ifds: ['gps'] },
  camera: { label: 'Camera, lens and serial numbers', tags: [['ifd0', 0x010f], ['ifd0', 0x0110], ['exif', 0xa430], ['exif', 0xa431], ['exif', 0xa432], ['exif', 0xa433], ['exif', 0xa434], ['exif', 0xa435], ['exif', 0x927c], ['exif', 0xa420], ['ifd0', 0xc614], ['ifd0', 0xc62f]] },
  dates: { label: 'Dates and times', tags: [['ifd0', 0x0132], ['exif', 0x9003], ['exif', 0x9004], ['exif', 0x9010], ['exif', 0x9011], ['exif', 0x9012], ['exif', 0x9290], ['exif', 0x9291], ['exif', 0x9292]] },
  author: { label: 'Author, owner and copyright', tags: [['ifd0', 0x013b], ['ifd0', 0x8298], ['exif', 0xa430], ['ifd0', 0x9c9d], ['ifd0', 0x010e], ['exif', 0x9286], ['ifd0', 0x9c9b], ['ifd0', 0x9c9c], ['ifd0', 0x9c9e], ['ifd0', 0x9c9f]] },
  software: { label: 'Software and device name', tags: [['ifd0', 0x0131], ['ifd0', 0x013c], ['ifd0', 0x000b]] },
  thumbnail: { label: 'Embedded thumbnail', tags: [], ifds: ['ifd1'] },
};
/** Builds the EXIF edit that removes the chosen groups. */
export function dropGroups(groups: string[]): ExifEdit {
  const ifds = new Set<IfdName>(), tags = new Set<string>();
  for (const g of groups) { const def = TAG_GROUPS[g]; if (!def) continue; def.ifds?.forEach((i) => ifds.add(i)); def.tags.forEach(([i, t]) => tags.add(`${i}:${t}`)); }
  return { drop: (ifd, tag) => ifds.has(ifd) || tags.has(`${ifd}:${tag}`), dropThumbnail: ifds.has('ifd1') };
}
