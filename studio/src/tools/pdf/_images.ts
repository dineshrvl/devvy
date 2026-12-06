/** Reading image objects out of a PDF with pdf-lib's object model. Import inside `run`. */
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString, decodePDFRawStream } from 'pdf-lib';
import type { PDFObject } from 'pdf-lib';

const N = (s: string) => PDFName.of(s);
export const nameOf = (o: PDFObject | undefined): string => (o instanceof PDFName ? o.decodeText() : '');
export const numOf = (o: PDFObject | undefined, d = 0): number => (o instanceof PDFNumber ? o.asNumber() : d);

export function filtersOf(dict: PDFDict): string[] {
  const f = dict.lookup(N('Filter'));
  if (f instanceof PDFName) return [f.decodeText()];
  if (f instanceof PDFArray) return f.asArray().map((x) => nameOf(dict.context.lookup(x)));
  return [];
}

export interface ColorSpace { name: string; kind: 'gray' | 'rgb' | 'cmyk' | 'indexed' | 'other'; comps: number; base?: ColorSpace; palette?: Uint8Array }

/** Describe a /ColorSpace value. `name` is a short label such as "ICCBased (RGB)" or "Indexed (DeviceRGB)". */
export function colorSpaceOf(obj: PDFObject | undefined, doc: PDFDocument): ColorSpace {
  const o = obj instanceof PDFRef ? doc.context.lookup(obj) : obj;
  const simple = (n: string): ColorSpace | null =>
    n === 'DeviceGray' || n === 'CalGray' || n === 'G' ? { name: n === 'G' ? 'DeviceGray' : n, kind: 'gray', comps: 1 }
      : n === 'DeviceRGB' || n === 'CalRGB' || n === 'RGB' ? { name: n === 'RGB' ? 'DeviceRGB' : n, kind: 'rgb', comps: 3 }
        : n === 'DeviceCMYK' || n === 'CMYK' ? { name: 'DeviceCMYK', kind: 'cmyk', comps: 4 } : null;
  if (o instanceof PDFName) return simple(o.decodeText()) ?? { name: o.decodeText(), kind: 'other', comps: 0 };
  if (o instanceof PDFArray && o.size()) {
    const head = nameOf(o.lookup(0));
    const s = simple(head);
    if (s) return s;
    if (head === 'ICCBased') {
      const st = o.lookup(1);
      const n = st instanceof PDFRawStream ? numOf(st.dict.lookup(N('N'))) : 0;
      const kind = n === 1 ? 'gray' : n === 3 ? 'rgb' : n === 4 ? 'cmyk' : 'other';
      return { name: `ICCBased (${n === 1 ? 'Gray' : n === 3 ? 'RGB' : n === 4 ? 'CMYK' : `${n} components`})`, kind, comps: n };
    }
    if (head === 'Indexed' || head === 'I') {
      const base = colorSpaceOf(o.get(1), doc);
      const look = o.lookup(3);
      let palette: Uint8Array | undefined;
      try {
        palette = look instanceof PDFString || look instanceof PDFHexString ? look.asBytes() : look instanceof PDFRawStream ? decodePDFRawStream(look).decode() : undefined;
      } catch { /* palette stays undefined */ }
      return { name: `Indexed (${base.name})`, kind: 'indexed', comps: 1, base, palette };
    }
    if (head === 'Separation') return { name: `Separation (${nameOf(o.lookup(1)) || 'spot'})`, kind: 'other', comps: 1 };
    if (head === 'DeviceN') return { name: 'DeviceN', kind: 'other', comps: 0 };
    if (head === 'Lab') return { name: 'Lab', kind: 'other', comps: 3 };
    if (head === 'Pattern') return { name: 'Pattern', kind: 'other', comps: 0 };
    return { name: head || 'Unknown', kind: 'other', comps: 0 };
  }
  return { name: 'Unknown', kind: 'other', comps: 0 };
}

export interface ImageInfo {
  ref: PDFRef; stream: PDFRawStream; width: number; height: number; bpc: number;
  colorSpace: ColorSpace; filters: string[]; bytes: number; stencil: boolean; hasAlpha: boolean;
}

/** Every image XObject in the file, largest first. Soft masks are reported with their parent, not on their own. */
export function listImages(doc: PDFDocument): ImageInfo[] {
  const out: ImageInfo[] = [];
  const masks = new Set<string>();
  const all = doc.context.enumerateIndirectObjects();
  for (const [, obj] of all) {
    if (!(obj instanceof PDFRawStream)) continue;
    for (const k of ['SMask', 'Mask']) { const m = obj.dict.get(N(k)); if (m instanceof PDFRef) masks.add(m.toString()); }
  }
  for (const [ref, obj] of all) {
    if (!(obj instanceof PDFRawStream) || nameOf(obj.dict.lookup(N('Subtype'))) !== 'Image' || masks.has(ref.toString())) continue;
    const d = obj.dict;
    const stencil = d.lookup(N('ImageMask'))?.toString() === 'true';
    out.push({
      ref, stream: obj, width: numOf(d.lookup(N('Width'))), height: numOf(d.lookup(N('Height'))), bpc: numOf(d.lookup(N('BitsPerComponent')), stencil ? 1 : 8),
      colorSpace: stencil ? { name: 'Stencil mask', kind: 'gray', comps: 1 } : colorSpaceOf(d.get(N('ColorSpace')), doc),
      filters: filtersOf(d), bytes: obj.contents.length, stencil, hasAlpha: d.has(N('SMask')),
    });
  }
  return out.sort((a, b) => b.bytes - a.bytes);
}

/** Undo a PNG (10-15) or TIFF (2) predictor. Returns null when the layout is not supported. */
export function unpredict(data: Uint8Array, predictor: number, colors: number, bpc: number, columns: number): Uint8Array | null {
  if (predictor <= 1) return data;
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const rowLen = Math.ceil((columns * colors * bpc) / 8);
  if (predictor === 2) {
    if (bpc !== 8) return null;
    const out = data.slice();
    for (let r = 0; r + rowLen <= out.length; r += rowLen) for (let i = bpp; i < rowLen; i++) out[r + i] = (out[r + i] + out[r + i - bpp]) & 255;
    return out;
  }
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowLen + 1)];
    const src = r * (rowLen + 1) + 1, dst = r * rowLen, up = dst - rowLen;
    for (let i = 0; i < rowLen; i++) {
      const a = i >= bpp ? out[dst + i - bpp] : 0;
      const b = r > 0 ? out[up + i] : 0;
      const c = r > 0 && i >= bpp ? out[up + i - bpp] : 0;
      let v = data[src + i];
      if (type === 1) v += a;
      else if (type === 2) v += b;
      else if (type === 3) v += (a + b) >> 1;
      else if (type === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[dst + i] = v & 255;
    }
  }
  return out;
}

/** Convert packed samples to RGBA. Returns null for layouts this reader does not cover. */
export function samplesToRgba(data: Uint8Array, width: number, height: number, bpc: number, cs: ColorSpace, invert = false): Uint8ClampedArray | null {
  const pixel = cs.kind === 'indexed' ? cs.base : cs;
  if (!pixel || pixel.kind === 'other' || pixel.kind === 'indexed') return null;
  if (cs.kind === 'indexed' && !cs.palette) return null;
  if (![1, 2, 4, 8, 16].includes(bpc)) return null;
  const comps = cs.comps;
  const rowLen = Math.ceil((width * comps * bpc) / 8);
  if (data.length < rowLen * height) return null;
  const max = (1 << Math.min(bpc, 8)) - 1;
  const out = new Uint8ClampedArray(width * height * 4);
  const s = [0, 0, 0, 0];
  const put = (o: number, kind: string, v: ArrayLike<number>, at: number) => {
    if (kind === 'gray') { out[o] = out[o + 1] = out[o + 2] = v[at]; }
    else if (kind === 'rgb') { out[o] = v[at]; out[o + 1] = v[at + 1]; out[o + 2] = v[at + 2]; }
    else { const k = 1 - v[at + 3] / 255; out[o] = (255 - v[at]) * k; out[o + 1] = (255 - v[at + 1]) * k; out[o + 2] = (255 - v[at + 2]) * k; }
    out[o + 3] = 255;
  };
  for (let y = 0; y < height; y++) {
    const row = y * rowLen;
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < comps; c++) {
        const i = x * comps + c;
        let v: number;
        if (bpc === 8) v = data[row + i];
        else if (bpc === 16) v = data[row + i * 2];
        else { const bit = i * bpc; v = (data[row + (bit >> 3)] >> (8 - bpc - (bit & 7))) & max; }
        s[c] = v;
      }
      const o = (y * width + x) * 4;
      if (cs.kind === 'indexed') {
        const n = pixel.comps, at = s[0] * n;
        if (at + n > cs.palette!.length) { out[o + 3] = 255; continue; }
        put(o, pixel.kind, cs.palette!, at);
      } else {
        if (bpc < 8) for (let c = 0; c < comps; c++) s[c] = Math.round((s[c] * 255) / max);
        if (invert) for (let c = 0; c < comps; c++) s[c] = 255 - s[c];
        put(o, pixel.kind, s, 0);
      }
    }
  }
  return out;
}

const UNDECODABLE = new Set(['DCTDecode', 'JPXDecode', 'CCITTFaxDecode', 'JBIG2Decode']);

/** Raw JPEG bytes when the image is stored as a plain JPEG. */
export function jpegBytes(img: ImageInfo): Uint8Array | null {
  return img.filters.length === 1 && img.filters[0] === 'DCTDecode' ? img.stream.contents : null;
}

/** Decode a losslessly stored image to RGBA, applying its soft mask as transparency. */
export function decodeImage(img: ImageInfo, doc: PDFDocument, withAlpha = true): { width: number; height: number; data: Uint8ClampedArray } | null {
  if (img.stencil || img.filters.some((f) => UNDECODABLE.has(f)) || !img.width || !img.height) return null;
  try {
    const d = img.stream.dict;
    let data: Uint8Array = decodePDFRawStream(img.stream).decode();
    let parms = d.lookup(N('DecodeParms'));
    if (parms instanceof PDFArray) parms = parms.lookup(parms.size() - 1);
    if (parms instanceof PDFDict) {
      const un = unpredict(data, numOf(parms.lookup(N('Predictor')), 1), numOf(parms.lookup(N('Colors')), 1), numOf(parms.lookup(N('BitsPerComponent')), 8), numOf(parms.lookup(N('Columns')), 1));
      if (!un) return null;
      data = un;
    }
    const dec = d.lookup(N('Decode'));
    const invert = dec instanceof PDFArray && img.colorSpace.kind !== 'indexed' && numOf(dec.lookup(0)) === 1 && numOf(dec.lookup(1), 1) === 0;
    const rgba = samplesToRgba(data, img.width, img.height, img.bpc, img.colorSpace, invert);
    if (!rgba) return null;
    const sm = withAlpha ? d.lookup(N('SMask')) : undefined;
    if (sm instanceof PDFRawStream) {
      const mask = decodeImage({ ...img, stream: sm, width: numOf(sm.dict.lookup(N('Width'))), height: numOf(sm.dict.lookup(N('Height'))), bpc: numOf(sm.dict.lookup(N('BitsPerComponent')), 8),
        colorSpace: { name: 'DeviceGray', kind: 'gray', comps: 1 }, filters: filtersOf(sm.dict), stencil: false, hasAlpha: false }, doc, false);
      if (mask && mask.width === img.width && mask.height === img.height) for (let i = 0; i < rgba.length; i += 4) rgba[i + 3] = mask.data[i];
    }
    return { width: img.width, height: img.height, data: rgba };
  } catch { return null; }
}

export function rgbaToCanvas(img: { width: number; height: number; data: Uint8ClampedArray }): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.width; canvas.height = img.height;
  const id = new ImageData(img.width, img.height);
  id.data.set(img.data);
  canvas.getContext('2d')!.putImageData(id, 0, 0);
  return canvas;
}
