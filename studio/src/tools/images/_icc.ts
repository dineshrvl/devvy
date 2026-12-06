/**
 * Colour profiles (ICC) inside image files: finding one, naming it, and writing one back into a JPEG, PNG or WebP.
 * Pure byte work, no DOM, so it runs in a worker.
 */
import { crc32, isJpeg, isPng, isWebp } from './_codecs';

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, Math.min(b.length, o + n)));
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export interface IccInfo {
  /** The profile's own description, e.g. "Display P3" or "sRGB IEC61966-2.1". */
  name: string;
  /** "RGB", "CMYK", "GRAY" and so on, from the profile header. */
  space: string;
  /** True when the profile describes sRGB, so converting to sRGB would change nothing. */
  srgb: boolean;
  bytes: number;
}

/** Read the description and colour space out of an ICC profile. Returns null for bytes that are not a profile. */
export function iccInfo(p: Uint8Array | null | undefined): IccInfo | null {
  if (!p || p.length < 132 || ascii(p, 36, 4) !== 'acsp') return null;
  const v = new DataView(p.buffer, p.byteOffset, p.byteLength), space = ascii(p, 16, 4).trim();
  let name = '';
  const count = Math.min(v.getUint32(128), 200);
  for (let i = 0; i < count && 132 + i * 12 + 12 <= p.length; i++) {
    const e = 132 + i * 12;
    if (ascii(p, e, 4) !== 'desc') continue;
    const at = v.getUint32(e + 4), size = v.getUint32(e + 8);
    if (at + 12 > p.length) break;
    const type = ascii(p, at, 4);
    if (type === 'desc') {
      const n = Math.min(v.getUint32(at + 8), size - 12, p.length - at - 12);
      name = ascii(p, at + 12, Math.max(0, n)).replace(/\0+$/, '');
    } else if (type === 'mluc' && at + 28 <= p.length) {
      const len = v.getUint32(at + 20), off = v.getUint32(at + 24);
      for (let k = 0; k + 1 < len && at + off + k + 1 < p.length; k += 2) name += String.fromCharCode(v.getUint16(at + off + k));
    }
    break;
  }
  name = name.trim() || `${space} profile`;
  return { name, space, srgb: space === 'RGB' && /s\s?rgb/i.test(name), bytes: p.length };
}

/** The ICC profile embedded in a JPEG, PNG or WebP file, or null. `inflate` undoes zlib (fflate's unzlibSync), needed for PNG. */
export function readIcc(b: Uint8Array, inflate?: (d: Uint8Array) => Uint8Array): Uint8Array | null {
  try {
    if (isJpeg(b)) {
      const parts: { seq: number; data: Uint8Array }[] = [];
      let o = 2;
      while (o + 4 <= b.length) {
        if (b[o] !== 0xff) break;
        const m = b[o + 1];
        if (m === 0xff) { o++; continue; }
        if (m === 0xda || m === 0xd9) break;
        const len = (b[o + 2] << 8) | b[o + 3];
        if (len < 2) break;
        if (m === 0xe2 && len >= 16 && ascii(b, o + 4, 12) === 'ICC_PROFILE\0') parts.push({ seq: b[o + 16], data: b.subarray(o + 18, o + 2 + len) });
        o += 2 + len;
      }
      return parts.length ? concat(parts.sort((x, y) => x.seq - y.seq).map((p) => p.data)) : null;
    }
    if (isPng(b)) {
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      for (let o = 8; o + 12 <= b.length;) {
        const len = v.getUint32(o), type = ascii(b, o + 4, 4);
        if (type === 'IDAT' || type === 'IEND') return null;
        if (type === 'iCCP') {
          const data = b.subarray(o + 8, o + 8 + len), nul = data.indexOf(0);
          if (nul < 0 || !inflate) return null;
          return inflate(data.subarray(nul + 2));
        }
        o += 12 + len;
      }
      return null;
    }
    if (isWebp(b)) {
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      for (let o = 12; o + 8 <= b.length;) {
        const type = ascii(b, o, 4), len = v.getUint32(o + 4, true);
        if (type === 'ICCP') return b.slice(o + 8, o + 8 + len);
        if (type === 'VP8 ' || type === 'VP8L' || type === 'ANIM') return null;
        o += 8 + len + (len & 1);
      }
    }
  } catch { /* a damaged file has no usable profile */ }
  return null;
}

/** Put an ICC profile into a JPEG as APP2 segments, replacing any that are there. The picture data is not touched. */
export function embedIccJpeg(b: Uint8Array, icc: Uint8Array): Uint8Array {
  if (!isJpeg(b)) throw new Error('Not a JPEG file.');
  const MAX = 65519, count = Math.ceil(icc.length / MAX);
  if (count > 255) throw new Error('This colour profile is too large to store in a JPEG.');
  const segs: Uint8Array[] = [];
  for (let i = 0; i < count; i++) {
    const chunk = icc.subarray(i * MAX, (i + 1) * MAX), seg = new Uint8Array(18 + chunk.length), len = 16 + chunk.length;
    seg[0] = 0xff; seg[1] = 0xe2; seg[2] = len >> 8; seg[3] = len & 255;
    seg.set(bytesOf('ICC_PROFILE\0'), 4); seg[16] = i + 1; seg[17] = count; seg.set(chunk, 18);
    segs.push(seg);
  }
  // Walk the header segments: drop old profile segments, and insert after the JFIF (APP0) and EXIF (APP1) blocks.
  const head: Uint8Array[] = [b.subarray(0, 2)], tail: Uint8Array[] = [];
  let o = 2, placed = false;
  while (o + 4 <= b.length) {
    const m = b[o + 1];
    if (b[o] !== 0xff || m === 0xda || m === 0xd9) break;
    if (m === 0xff) { o++; continue; }
    const len = (b[o + 2] << 8) | b[o + 3], seg = b.subarray(o, o + 2 + len);
    const old = m === 0xe2 && ascii(b, o + 4, 12) === 'ICC_PROFILE\0';
    if (!old) {
      if (!placed && m !== 0xe0 && m !== 0xe1) placed = true;
      (placed ? tail : head).push(seg);
    }
    o += 2 + len;
  }
  return concat([...head, ...segs, ...tail, b.subarray(o)]);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  out.set(bytesOf(type), 4); out.set(data, 8);
  v.setUint32(8 + data.length, (crc32(out.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0);
  return out;
}
/** Put an ICC profile into a PNG as an iCCP chunk straight after the header. `deflate` is a zlib compressor (fflate's zlibSync). */
export function embedIccPng(b: Uint8Array, icc: Uint8Array, deflate: (d: Uint8Array) => Uint8Array, name = 'ICC profile'): Uint8Array {
  if (!isPng(b)) throw new Error('Not a PNG file.');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), parts: Uint8Array[] = [b.subarray(0, 8)];
  const chunk = pngChunk('iCCP', concat([bytesOf(name.slice(0, 79)), new Uint8Array(2), deflate(icc)]));
  for (let o = 8; o + 12 <= b.length;) {
    const len = v.getUint32(o), type = ascii(b, o + 4, 4), end = Math.min(b.length, o + 12 + len);
    // sRGB, gAMA and cHRM describe the colour space too and would contradict the profile.
    if (!['iCCP', 'sRGB', 'gAMA', 'cHRM'].includes(type)) parts.push(b.subarray(o, end));
    if (type === 'IHDR') parts.push(chunk);
    o = end;
  }
  return concat(parts);
}

/**
 * Put an ICC profile into a WebP. A plain WebP (one VP8 or VP8L chunk) is rewrapped in the extended container,
 * which needs the picture size. The compressed picture is not touched.
 */
export function embedIccWebp(b: Uint8Array, icc: Uint8Array, width: number, height: number): Uint8Array {
  if (!isWebp(b)) throw new Error('Not a WebP file.');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), rest: Uint8Array[] = [];
  let vp8x: Uint8Array | null = null, alpha = false;
  for (let o = 12; o + 8 <= b.length;) {
    const type = ascii(b, o, 4), len = v.getUint32(o + 4, true), end = Math.min(b.length, o + 8 + len + (len & 1));
    if (type === 'VP8X') vp8x = b.slice(o, end);
    else if (type !== 'ICCP') {
      if (type === 'ALPH') alpha = true;
      if (type === 'VP8L' && len >= 5) alpha = alpha || (b[o + 12] & 0x10) !== 0; // alpha_is_used bit of the lossless header
      rest.push(b.subarray(o, end));
    }
    o = end;
  }
  if (!vp8x) {
    vp8x = new Uint8Array(18);
    vp8x.set(bytesOf('VP8X')); vp8x[4] = 10;
    const w = Math.max(1, Math.round(width)) - 1, h = Math.max(1, Math.round(height)) - 1;
    vp8x[8] = alpha ? 0x10 : 0;
    vp8x[12] = w & 255; vp8x[13] = (w >> 8) & 255; vp8x[14] = (w >> 16) & 255;
    vp8x[15] = h & 255; vp8x[16] = (h >> 8) & 255; vp8x[17] = (h >> 16) & 255;
  }
  vp8x[8] |= 0x20;
  const head = new Uint8Array(8), pad = icc.length & 1 ? [new Uint8Array(1)] : [];
  head.set(bytesOf('ICCP')); new DataView(head.buffer).setUint32(4, icc.length, true);
  const body = concat([vp8x, head, icc, ...pad, ...rest]), out = new Uint8Array(12 + body.length);
  out.set(bytesOf('RIFF')); out.set(bytesOf('WEBP'), 8); out.set(body, 12);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

/** Formats this app can write a colour profile into on the device. */
export const ICC_TARGETS = ['jpg', 'png', 'png8', 'webp'];

/** Embed a profile in whatever the bytes are. Returns the input unchanged for formats that cannot carry one here. */
export async function embedIcc(bytes: Uint8Array, icc: Uint8Array, width: number, height: number): Promise<Uint8Array> {
  if (isJpeg(bytes)) return embedIccJpeg(bytes, icc);
  if (isPng(bytes)) { const { zlibSync } = await import('fflate'); return embedIccPng(bytes, icc, (d) => zlibSync(d, { level: 9 }), iccInfo(icc)?.name); }
  if (isWebp(bytes)) return embedIccWebp(bytes, icc, width, height);
  return bytes;
}

/** The profile in a file, read from its first megabyte or so (profiles sit before the picture data). */
export async function fileIcc(file: Blob): Promise<Uint8Array | null> {
  const head = new Uint8Array(await file.slice(0, 4 * 1024 * 1024).arrayBuffer());
  if (!isJpeg(head) && !isPng(head) && !isWebp(head)) return null;
  const { unzlibSync } = await import('fflate');
  return readIcc(head, unzlibSync);
}

/** Bytes that begin a JPEG XL file: a bare codestream or the ISO container. */
export const isJxl = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0x0a) || (b[0] === 0 && b[1] === 0 && b[2] === 0 && b[3] === 0x0c && ascii(b, 4, 4) === 'JXL ');
/** Bytes that begin an AVIF file. */
export const isAvif = (b: Uint8Array) => ascii(b, 4, 4) === 'ftyp' && /^(avif|avis)/.test(ascii(b, 8, 4));

let keepable: Promise<boolean> | undefined;
/**
 * Whether this browser can open a picture without converting its colours (createImageBitmap's colorSpaceConversion
 * option). Keeping a colour profile depends on it: storing the original profile over colours the browser has
 * already converted to sRGB would show them wrong. A browser that knows the option reads it, which is the test.
 */
export function canLeaveColours(): Promise<boolean> {
  keepable ??= (async () => {
    if (typeof createImageBitmap !== 'function' || typeof atob !== 'function') return false;
    let read = false;
    try {
      const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([png], { type: 'image/png' }), { get colorSpaceConversion() { read = true; return 'none' as const; } });
      bmp.close?.();
    } catch { return false; }
    return read;
  })();
  return keepable;
}
