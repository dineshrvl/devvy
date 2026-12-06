/** File-format writers and metadata strippers. Pure byte work, no DOM. */

/** ICO container holding PNG-compressed images (supported by Windows Vista and later and by every browser). */
export function buildIco(images: { size: number; png: Uint8Array }[]): Uint8Array {
  if (!images.length) throw new Error('Choose at least one icon size.');
  const head = 6 + images.length * 16;
  const out = new Uint8Array(head + images.reduce((n, i) => n + i.png.length, 0));
  const v = new DataView(out.buffer);
  v.setUint16(2, 1, true);
  v.setUint16(4, images.length, true);
  let offset = head;
  images.forEach((img, i) => {
    const e = 6 + i * 16;
    out[e] = img.size >= 256 ? 0 : img.size;
    out[e + 1] = img.size >= 256 ? 0 : img.size;
    v.setUint16(e + 4, 1, true);
    v.setUint16(e + 6, 32, true);
    v.setUint32(e + 8, img.png.length, true);
    v.setUint32(e + 12, offset, true);
    out.set(img.png, offset);
    offset += img.png.length;
  });
  return out;
}

/** 24-bit uncompressed BMP. Transparent pixels are flattened onto `bg`. */
export function encodeBmp(d: Uint8ClampedArray, w: number, h: number, bg: [number, number, number] = [255, 255, 255]): Uint8Array {
  const row = (w * 3 + 3) & ~3, size = 54 + row * h;
  const out = new Uint8Array(size), v = new DataView(out.buffer);
  out[0] = 0x42; out[1] = 0x4d;
  v.setUint32(2, size, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true);
  v.setInt32(18, w, true); v.setInt32(22, h, true);
  v.setUint16(26, 1, true); v.setUint16(28, 24, true);
  v.setUint32(34, row * h, true); v.setInt32(38, 2835, true); v.setInt32(42, 2835, true);
  for (let y = 0; y < h; y++) {
    let o = 54 + (h - 1 - y) * row, i = y * w * 4;
    for (let x = 0; x < w; x++, i += 4, o += 3) {
      const a = d[i + 3] / 255;
      out[o] = d[i + 2] * a + bg[2] * (1 - a) + 0.5; out[o + 1] = d[i + 1] * a + bg[1] * (1 - a) + 0.5; out[o + 2] = d[i] * a + bg[0] * (1 - a) + 0.5;
    }
  }
  return out;
}

let crcTable: Uint32Array | undefined;
export function crc32(bytes: Uint8Array, crc = 0xffffffff): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  }
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return crc;
}

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  v.setUint32(8 + data.length, (crc32(out.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0);
  return out;
}
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/**
 * Palette (8-bit indexed) PNG. `palette` holds up to 256 [r, g, b, a] entries, `index` one byte per pixel.
 * `deflate` is a zlib compressor (fflate's zlibSync).
 */
export function encodeIndexedPng(index: Uint8Array, w: number, h: number, palette: number[][], deflate: (d: Uint8Array) => Uint8Array): Uint8Array {
  if (palette.length > 256) throw new Error('A palette PNG holds at most 256 colours.');
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
  v.setUint32(0, w); v.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 3;
  const plte = new Uint8Array(palette.length * 3), trns = new Uint8Array(palette.length);
  let lastAlpha = 0;
  palette.forEach((c, i) => { plte[i * 3] = c[0]; plte[i * 3 + 1] = c[1]; plte[i * 3 + 2] = c[2]; trns[i] = c[3] ?? 255; if (trns[i] < 255) lastAlpha = i + 1; });
  const raw = new Uint8Array((w + 1) * h);
  for (let y = 0; y < h; y++) raw.set(index.subarray(y * w, (y + 1) * w), y * (w + 1) + 1);
  const parts = [new Uint8Array(PNG_SIG), pngChunk('IHDR', ihdr), pngChunk('PLTE', plte)];
  if (lastAlpha) parts.push(pngChunk('tRNS', trns.subarray(0, lastAlpha)));
  parts.push(pngChunk('IDAT', deflate(raw)), pngChunk('IEND', new Uint8Array(0)));
  return concat(parts);
}

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
export const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;
export const isPng = (b: Uint8Array) => PNG_SIG.every((v, i) => b[i] === v);

/** Drop EXIF, XMP, IPTC, comments and other application segments from a JPEG without re-encoding the picture. */
export function stripJpeg(b: Uint8Array): { bytes: Uint8Array; removed: string[] } {
  if (!isJpeg(b)) throw new Error('Not a JPEG file.');
  const parts: Uint8Array[] = [b.subarray(0, 2)], removed: string[] = [];
  let o = 2;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) throw new Error('This JPEG is damaged and could not be read.');
    const m = b[o + 1];
    if (m === 0xff) { o++; continue; }
    if (m === 0xda) break;
    const len = (b[o + 2] << 8) | b[o + 3], end = o + 2 + len;
    const id = ascii(b, o + 4, Math.min(12, Math.max(0, len - 2)));
    let label = '';
    if (m === 0xfe) label = 'Comment';
    else if (m === 0xe1) label = id.startsWith('Exif') ? 'EXIF' : id.startsWith('http') ? 'XMP' : 'APP1';
    else if (m === 0xe2) label = id.startsWith('ICC_PROFILE') ? '' : id.startsWith('MPF') ? 'Multi-picture data' : 'APP2';
    else if (m === 0xed) label = 'IPTC / Photoshop';
    else if (m >= 0xe3 && m <= 0xef && m !== 0xee) label = `APP${m - 0xe0}`;
    if (label) removed.push(label); else parts.push(b.subarray(o, end));
    o = end;
  }
  parts.push(b.subarray(o));
  return { bytes: concat(parts), removed };
}

// EXIF orientation 1..8 as the 2x2 matrix that takes stored pixels to the displayed picture (x right, y down).
const ORIENT: Record<number, [number, number, number, number]> = {
  1: [1, 0, 0, 1], 2: [-1, 0, 0, 1], 3: [-1, 0, 0, -1], 4: [1, 0, 0, -1], 5: [0, 1, 1, 0], 6: [0, -1, 1, 0], 7: [0, -1, -1, 0], 8: [0, 1, -1, 0],
};
/** The EXIF orientation that shows a picture turned `deg` degrees clockwise (a multiple of 90) from how `current` shows it. */
export function turnOrientation(current: number, deg: number): number {
  let m = ORIENT[current] ?? ORIENT[1];
  const turns = ((Math.round(deg / 90) % 4) + 4) % 4;
  for (let i = 0; i < turns; i++) m = [-m[2], -m[3], m[0], m[1]]; // multiply by the quarter turn [0, -1, 1, 0] on the left
  for (let k = 1; k <= 8; k++) if (ORIENT[k].every((v, i) => v === m[i])) return k;
  return 1;
}

/**
 * Turn a JPEG by a multiple of 90 degrees without re-encoding it: only the EXIF Orientation tag is rewritten (or added),
 * so the compressed picture data is byte-for-byte the same. Viewers apply the tag when they show the file.
 */
export function rotateJpegLossless(b: Uint8Array, deg: number): { bytes: Uint8Array; from: number; to: number; how: 'updated' | 'added' } {
  if (!isJpeg(b)) throw new Error('Not a JPEG file.');
  const bad = () => new Error('The EXIF data in this JPEG is damaged, so the orientation flag could not be rewritten.');
  let o = 2, insertAt = 2, exif = -1, exifLen = 0;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) throw new Error('This JPEG is damaged and could not be read.');
    const m = b[o + 1];
    if (m === 0xff) { o++; continue; }
    if (m === 0xda || m === 0xd9) break;
    const len = (b[o + 2] << 8) | b[o + 3];
    if (len < 2 || o + 2 + len > b.length) throw new Error('This JPEG is damaged and could not be read.');
    if (m === 0xe0 && o === 2) insertAt = o + 2 + len; // keep the JFIF header first
    if (m === 0xe1 && len >= 16 && ascii(b, o + 4, 4) === 'Exif' && b[o + 8] === 0 && b[o + 9] === 0) { exif = o; exifLen = len; break; }
    o += 2 + len;
  }
  if (exif < 0) {
    const to = turnOrientation(1, deg);
    const seg = new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, to, 0, 0, 0, 0, 0, 0, 0]);
    return { bytes: concat([b.subarray(0, insertAt), seg, b.subarray(insertAt)]), from: 1, to, how: 'added' };
  }
  const tiff = exif + 10, tiffLen = exifLen - 8;
  const out = b.slice(), v = new DataView(out.buffer);
  const le = out[tiff] === 0x49 && out[tiff + 1] === 0x49;
  if (!le && !(out[tiff] === 0x4d && out[tiff + 1] === 0x4d)) throw bad();
  if (v.getUint16(tiff + 2, le) !== 42) throw bad();
  const ifd = v.getUint32(tiff + 4, le);
  if (ifd < 8 || ifd + 2 > tiffLen) throw bad();
  const n = v.getUint16(tiff + ifd, le);
  if (ifd + 2 + n * 12 + 4 > tiffLen) throw bad();
  for (let i = 0; i < n; i++) {
    const e = tiff + ifd + 2 + i * 12;
    if (v.getUint16(e, le) !== 0x0112) continue;
    const type = v.getUint16(e + 2, le);
    if (type !== 3 && type !== 4) throw bad();
    const cur = type === 3 ? v.getUint16(e + 8, le) : v.getUint32(e + 8, le), from = cur >= 1 && cur <= 8 ? cur : 1, to = turnOrientation(from, deg);
    if (type === 3) v.setUint16(e + 8, to, le); else v.setUint32(e + 8, to, le);
    return { bytes: out, from, to, how: 'updated' };
  }
  // EXIF without an Orientation tag: write a copy of the first directory, with the tag added, at the end of the EXIF
  // block and point the header at it. Nothing else moves, so every other offset in the block stays valid.
  const to = turnOrientation(1, deg), pad = tiffLen & 1, dirAt = tiffLen + pad, dirLen = 2 + (n + 1) * 12 + 4;
  if (exifLen + pad + dirLen > 0xffff) throw new Error('The EXIF block of this JPEG is full, so an orientation flag cannot be added.');
  const dir = new Uint8Array(pad + dirLen), d = new DataView(dir.buffer);
  d.setUint16(pad, n + 1, le);
  let w = pad + 2, placed = false;
  const place = () => { d.setUint16(w, 0x0112, le); d.setUint16(w + 2, 3, le); d.setUint32(w + 4, 1, le); d.setUint16(w + 8, to, le); w += 12; placed = true; };
  for (let i = 0; i < n; i++) {
    const e = tiff + ifd + 2 + i * 12;
    if (!placed && v.getUint16(e, le) > 0x0112) place();
    dir.set(out.subarray(e, e + 12), w); w += 12;
  }
  if (!placed) place();
  dir.set(out.subarray(tiff + ifd + 2 + n * 12, tiff + ifd + 2 + n * 12 + 4), w); // link to the thumbnail directory
  v.setUint32(tiff + 4, dirAt, le);
  v.setUint16(exif + 2, exifLen + pad + dirLen);
  const end = exif + 2 + exifLen;
  return { bytes: concat([out.subarray(0, end), dir, out.subarray(end)]), from: 1, to, how: 'added' };
}

const PNG_META = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
/** Drop text, EXIF and timestamp chunks from a PNG without touching the pixels. */
export function stripPng(b: Uint8Array): { bytes: Uint8Array; removed: string[] } {
  if (!isPng(b)) throw new Error('Not a PNG file.');
  const parts: Uint8Array[] = [b.subarray(0, 8)], removed: string[] = [];
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 8;
  while (o + 12 <= b.length) {
    const len = v.getUint32(o), type = ascii(b, o + 4, 4), end = o + 12 + len;
    if (PNG_META.has(type)) removed.push(type === 'eXIf' ? 'EXIF' : type === 'tIME' ? 'Modified time' : `Text (${type})`);
    else parts.push(b.subarray(o, Math.min(end, b.length)));
    o = end;
  }
  return { bytes: concat(parts), removed };
}

/**
 * Baseline TIFF, 8 bits per channel, uncompressed, one strip. RGBA when `alpha` is set (unassociated alpha),
 * otherwise RGB flattened onto `bg`. Opens in every TIFF reader.
 */
export function encodeTiff(d: Uint8ClampedArray, w: number, h: number, alpha = true, bg: [number, number, number] = [255, 255, 255]): Uint8Array {
  const spp = alpha ? 4 : 3, pixels = w * h * spp;
  const tags: [number, number, number, number][] = [ // tag, type (3 short, 4 long), count, value
    [256, 4, 1, w], [257, 4, 1, h], [258, 3, spp, 0], [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, 0], [277, 3, 1, spp],
    [278, 4, 1, h], [279, 4, 1, pixels], [284, 3, 1, 1],
  ];
  if (alpha) tags.push([338, 3, 1, 2]);
  const ifd = 8, ifdSize = 2 + tags.length * 12 + 4, bitsAt = ifd + ifdSize, dataAt = bitsAt + 8;
  const out = new Uint8Array(dataAt + pixels), v = new DataView(out.buffer);
  out[0] = 0x49; out[1] = 0x49; v.setUint16(2, 42, true); v.setUint32(4, ifd, true);
  v.setUint16(ifd, tags.length, true);
  tags.forEach(([tag, type, count, value], i) => {
    const e = ifd + 2 + i * 12;
    v.setUint16(e, tag, true); v.setUint16(e + 2, type, true); v.setUint32(e + 4, count, true);
    if (tag === 258) v.setUint32(e + 8, bitsAt, true);
    else if (tag === 273) v.setUint32(e + 8, dataAt, true);
    else if (type === 3) v.setUint16(e + 8, value, true); else v.setUint32(e + 8, value, true);
  });
  for (let i = 0; i < spp; i++) v.setUint16(bitsAt + i * 2, 8, true);
  if (alpha) out.set(d.subarray(0, w * h * 4), dataAt);
  else for (let i = 0, o = dataAt; i < w * h * 4; i += 4, o += 3) {
    const a = d[i + 3] / 255;
    out[o] = d[i] * a + bg[0] * (1 - a) + 0.5; out[o + 1] = d[i + 1] * a + bg[1] * (1 - a) + 0.5; out[o + 2] = d[i + 2] * a + bg[2] * (1 - a) + 0.5;
  }
  return out;
}

/** True when a GIF, WebP or PNG file holds more than one frame. Reads only the container structure. */
export function isAnimated(b: Uint8Array): boolean {
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) { // GIF: count image descriptors
    let o = 13 + (b[10] & 0x80 ? 3 * (1 << ((b[10] & 7) + 1)) : 0), frames = 0;
    while (o < b.length) {
      if (b[o] === 0x2c) {
        if (++frames > 1) return true;
        o += 10 + (b[o + 9] & 0x80 ? 3 * (1 << ((b[o + 9] & 7) + 1)) : 0) + 1;
        while (o < b.length && b[o]) o += b[o] + 1;
        o++;
      } else if (b[o] === 0x21) { o += 2; while (o < b.length && b[o]) o += b[o] + 1; o++; }
      else break;
    }
    return false;
  }
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return ascii(b, 12, 4) === 'VP8X' && (b[20] & 0x02) !== 0;
  if (isPng(b)) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let o = 8; o + 12 <= b.length;) { const type = ascii(b, o + 4, 4); if (type === 'acTL') return true; if (type === 'IDAT') return false; o += 12 + v.getUint32(o); }
  }
  return false;
}

export const isWebp = (b: Uint8Array) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP';
/** Drop the EXIF and XMP chunks from a WebP file without re-encoding the picture. The colour profile is kept. */
export function stripWebp(b: Uint8Array): { bytes: Uint8Array; removed: string[] } {
  if (!isWebp(b)) throw new Error('Not a WebP file.');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), parts: Uint8Array[] = [], removed: string[] = [];
  let o = 12;
  while (o + 8 <= b.length) {
    const type = ascii(b, o, 4), len = v.getUint32(o + 4, true), end = Math.min(b.length, o + 8 + len + (len & 1));
    if (type === 'EXIF') removed.push('EXIF'); else if (type === 'XMP ') removed.push('XMP');
    else if (type === 'VP8X') { const c = b.slice(o, end); c[8] &= ~0x0c; parts.push(c); } // clear the "has EXIF" and "has XMP" flags
    else parts.push(b.subarray(o, end));
    o = end;
  }
  const body = concat(parts), out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 12)); out.set(body, 12);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return { bytes: out, removed };
}
