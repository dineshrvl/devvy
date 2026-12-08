/** pdf-lib helpers shared by the PDF screens. Import this file with `await import('./_pdf')` inside `run`. */
import { PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, degrees, rgb } from 'pdf-lib';
import type { Output } from '~/core/types';
import { hexToRgb01 } from './_pages';

import * as lib from 'pdf-lib';
export { lib };

export type Bytes = Uint8Array | ArrayBuffer;
export const PDF_INPUT = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'PDF' };

export async function readBytes(src: Blob | Bytes): Promise<Uint8Array> {
  if (src instanceof Uint8Array) return src;
  if (src instanceof ArrayBuffer) return new Uint8Array(src);
  return new Uint8Array(await src.arrayBuffer());
}

/** Open a PDF for editing, with plain-language errors for the usual failures. */
export async function loadDoc(src: Blob | Bytes, opts: { ignoreEncryption?: boolean } = {}): Promise<PDFDocument> {
  const bytes = await readBytes(src);
  if (!bytes.length) throw new Error('This file is empty.');
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: opts.ignoreEncryption });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/encrypt/i.test(msg)) throw new Error('This PDF is password protected. Remove the password with the Unlock tool first.');
    throw new Error('This file could not be read as a PDF. It may be damaged or not a PDF at all.');
  }
}

export const isEncrypted = (doc: PDFDocument) => doc.isEncrypted;

export function toBlob(bytes: Uint8Array, type = 'application/pdf'): Blob {
  return new Blob([bytes as unknown as BlobPart], { type });
}
export async function pdfFile(doc: PDFDocument, filename: string) {
  return { blob: toBlob(await doc.save()), filename };
}
export async function pdfOut(doc: PDFDocument, filename: string): Promise<Output> {
  return { kind: 'files', files: [await pdfFile(doc, filename)] };
}

function copyInfo(from: PDFDocument, to: PDFDocument) {
  try {
    const t = from.getTitle(); if (t) to.setTitle(t);
    const a = from.getAuthor(); if (a) to.setAuthor(a);
    const s = from.getSubject(); if (s) to.setSubject(s);
    const k = from.getKeywords(); if (k) to.setKeywords([k]);
  } catch { /* unreadable info is not worth failing for */ }
}

/** A new document holding the given pages of `src` in order. A page listed twice is copied twice. */
export async function pick(src: PDFDocument, indexes: number[], into?: PDFDocument): Promise<PDFDocument> {
  const out = into ?? await PDFDocument.create();
  if (!into) copyInfo(src, out);
  const unique = [...new Set(indexes)];
  const first = new Map<number, PDFPage>();
  (await out.copyPages(src, unique)).forEach((p, k) => first.set(unique[k], p));
  for (const i of indexes) {
    const ready = first.get(i);
    if (ready) { out.addPage(ready); first.delete(i); }
    else out.addPage((await out.copyPages(src, [i]))[0]);
  }
  return out;
}

export async function merge(sources: PDFDocument[]): Promise<PDFDocument> {
  const out = await PDFDocument.create();
  for (const s of sources) await pick(s, s.getPageIndices(), out);
  return out;
}

const norm = (deg: number) => ((Math.round(deg / 90) * 90) % 360 + 360) % 360;

/** The visible page area as the reader sees it, with a mapping back to the page's own coordinates. */
export function pageView(page: PDFPage) {
  const b = page.getCropBox();
  const rot = norm(page.getRotation().angle);
  const swap = rot === 90 || rot === 270;
  return {
    x: b.x, y: b.y, w: b.width, h: b.height, rot,
    vw: swap ? b.height : b.width, vh: swap ? b.width : b.height,
    toRaw(vx: number, vy: number) {
      if (rot === 90) return { x: b.x + b.width - vy, y: b.y + vx };
      if (rot === 180) return { x: b.x + b.width - vx, y: b.y + b.height - vy };
      if (rot === 270) return { x: b.x + vy, y: b.y + b.height - vx };
      return { x: b.x + vx, y: b.y + vy };
    },
  };
}

export function textWidth(font: PDFFont, text: string, size: number): number {
  try { return font.widthOfTextAtSize(text, size); }
  catch { throw new Error('This text has characters the built-in PDF fonts cannot draw. Use Latin letters, digits and common punctuation.'); }
}

export interface TextStyle { font: PDFFont; size: number; color?: string; opacity?: number; angle?: number }

/** Draw text with its baseline start at a point given in on-screen coordinates (origin bottom left). */
export function drawTextV(page: PDFPage, text: string, vx: number, vy: number, s: TextStyle) {
  if (!text) return;
  textWidth(s.font, text, s.size);
  const v = pageView(page);
  const p = v.toRaw(vx, vy);
  const [r, g, b] = hexToRgb01(s.color ?? '#000000');
  page.drawText(text, { x: p.x, y: p.y, size: s.size, font: s.font, color: rgb(r, g, b), opacity: s.opacity ?? 1, rotate: degrees((s.angle ?? 0) + v.rot) });
}

/** Draw one line at a named position such as "bottom-center", `margin` points from the edges. */
export function stamp(page: PDFPage, text: string, position: string, margin: number, s: TextStyle) {
  if (!text) return;
  const v = pageView(page);
  const [vert, horiz] = position.split('-');
  const w = textWidth(s.font, text, s.size);
  const vx = horiz === 'left' ? margin : horiz === 'right' ? v.vw - margin - w : (v.vw - w) / 2;
  const vy = vert === 'top' ? v.vh - margin - s.size * 0.72 : margin;
  drawTextV(page, text, vx, vy, s);
}

export function drawImageV(page: PDFPage, img: PDFImage, vx: number, vy: number, width: number, height: number, opts: { opacity?: number; angle?: number } = {}) {
  const v = pageView(page);
  const p = v.toRaw(vx, vy);
  page.drawImage(img, { x: p.x, y: p.y, width, height, opacity: opts.opacity ?? 1, rotate: degrees((opts.angle ?? 0) + v.rot) });
}

const FONTS: Record<string, StandardFonts> = {
  helvetica: StandardFonts.Helvetica, 'helvetica-bold': StandardFonts.HelveticaBold,
  times: StandardFonts.TimesRoman, 'times-bold': StandardFonts.TimesRomanBold, courier: StandardFonts.Courier, 'courier-bold': StandardFonts.CourierBold,
};
export const FONT_CHOICES = [
  { value: 'helvetica', label: 'Helvetica' }, { value: 'helvetica-bold', label: 'Helvetica Bold' }, { value: 'times', label: 'Times' },
  { value: 'times-bold', label: 'Times Bold' }, { value: 'courier', label: 'Courier' }, { value: 'courier-bold', label: 'Courier Bold' },
];
export const embedFont = (doc: PDFDocument, name = 'helvetica') => doc.embedFont(FONTS[name] ?? StandardFonts.Helvetica);

/** Embed a JPEG or PNG directly; anything else the browser can decode is converted to PNG first. */
/** The EXIF orientation of a JPEG (1 to 8), or 1 when it has none. Phones store most photos turned, with this flag. */
export function jpegOrientation(bytes: Uint8Array): number {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 2;
  while (p + 4 <= bytes.length && bytes[p] === 0xff) {
    const marker = bytes[p + 1], len = v.getUint16(p + 2);
    if (marker === 0xda || marker === 0xd9) break; // image data starts: no more metadata
    if (marker === 0xe1 && len >= 16 && v.getUint32(p + 4) === 0x45786966 && v.getUint16(p + 8) === 0) { // "Exif\0\0"
      const t = p + 10, little = v.getUint16(t) === 0x4949;
      if (t + 8 > bytes.length) return 1;
      const ifd = t + v.getUint32(t + 4, little);
      if (ifd + 2 > bytes.length) return 1;
      for (let i = 0, n = v.getUint16(ifd, little); i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 10 > bytes.length) break;
        if (v.getUint16(e, little) === 0x0112) { const o = v.getUint16(e + 8, little); return o >= 1 && o <= 8 ? o : 1; }
      }
      return 1;
    }
    p += 2 + len;
  }
  return 1;
}

export async function embedImage(doc: PDFDocument, file: Blob): Promise<PDFImage> {
  const bytes = await readBytes(file);
  const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  // A PDF ignores the EXIF orientation, so a turned photo would lie on its side: draw it upright first.
  if (isJpg && jpegOrientation(bytes) !== 1) {
    const { fileToCanvas, canvasBlob } = await import('~/tools/_shared/image');
    const { canvas } = await fileToCanvas(file);
    return doc.embedJpg(await readBytes(await canvasBlob(canvas, 'jpg', 0.92)));
  }
  try {
    if (isJpg) return await doc.embedJpg(bytes);
    if (isPng) return await doc.embedPng(bytes);
  } catch { /* fall through to canvas conversion */ }
  const { fileToCanvas, canvasBlob } = await import('~/tools/_shared/image');
  const { canvas } = await fileToCanvas(file);
  return doc.embedPng(await readBytes(await canvasBlob(canvas, 'png')));
}

/** A PDF made of one full-page JPEG or PNG per canvas. Sizes are in points. */
export async function pdfFromCanvases(pages: { canvas: HTMLCanvasElement; width: number; height: number }[], format: 'jpg' | 'png' = 'jpg', quality = 0.9): Promise<PDFDocument> {
  const { canvasBlob } = await import('~/tools/_shared/image');
  const out = await PDFDocument.create();
  for (const p of pages) {
    const bytes = await readBytes(await canvasBlob(p.canvas, format, quality));
    const img = format === 'jpg' ? await out.embedJpg(bytes) : await out.embedPng(bytes);
    out.addPage([p.width, p.height]).drawImage(img, { x: 0, y: 0, width: p.width, height: p.height });
  }
  return out;
}

/** Embed source pages (cropped to what the reader sees) so they can be drawn onto sheets of another document. */
export async function embedForImposition(out: PDFDocument, pages: PDFPage[]) {
  const boxes = pages.map((p) => { const b = p.getCropBox(); return { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height }; });
  const embedded = await out.embedPages(pages, boxes);
  return embedded.map((e, i) => ({ page: e, rot: norm(pages[i].getRotation().angle) }));
}

/** Draw an embedded page upright and centred inside a cell, scaled to fit. */
export function drawFit(sheet: PDFPage, item: { page: import('pdf-lib').PDFEmbeddedPage; rot: number }, cx: number, cy: number, cw: number, ch: number, border = false) {
  const { page, rot } = item;
  const swap = rot === 90 || rot === 270;
  const vw = swap ? page.height : page.width, vh = swap ? page.width : page.height;
  const s = Math.min(cw / vw, ch / vh);
  const L = cx + (cw - vw * s) / 2, B = cy + (ch - vh * s) / 2;
  const origin = rot === 90 ? { x: L, y: B + vh * s } : rot === 180 ? { x: L + vw * s, y: B + vh * s } : rot === 270 ? { x: L + vw * s, y: B } : { x: L, y: B };
  sheet.drawPage(page, { ...origin, xScale: s, yScale: s, rotate: degrees(-rot) });
  if (border) sheet.drawRectangle({ x: L, y: B, width: vw * s, height: vh * s, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 });
}

/** Scale a page's content and annotations about the origin, then shift them. */
export function transformPage(page: PDFPage, s: number, dx: number, dy: number) {
  const { PDFName, PDFArray, PDFNumber, PDFDict } = lib;
  if (s !== 1) page.scaleContent(s, s);
  if (dx || dy) page.translateContent(dx, dy);
  const annots = page.node.Annots();
  if (!annots) return;
  for (let i = 0; i < annots.size(); i++) {
    const a: unknown = annots.lookup(i);
    if (!(a instanceof PDFDict)) continue;
    for (const key of ['Rect', 'QuadPoints', 'L', 'Vertices']) {
      const arr = a.lookup(PDFName.of(key));
      if (!(arr instanceof PDFArray)) continue;
      for (let k = 0; k < arr.size(); k++) {
        const n = arr.lookup(k);
        if (n instanceof PDFNumber) arr.set(k, PDFNumber.of(n.asNumber() * s + (k % 2 === 0 ? dx : dy)));
      }
    }
  }
}

/** Set the page area and drop boxes that would now be out of date. */
export function setBox(page: PDFPage, x: number, y: number, w: number, h: number) {
  page.setMediaBox(x, y, w, h);
  page.setCropBox(x, y, w, h);
  for (const k of ['BleedBox', 'TrimBox', 'ArtBox']) page.node.delete(lib.PDFName.of(k));
}

/**
 * Run drawing calls so that what they draw sits underneath the page's existing content.
 * Pages whose content paints an opaque background (most scans) will cover it.
 */
export function drawBehind(page: PDFPage, draw: () => void) {
  const p = page as unknown as { contentStream?: unknown; contentStreamRef?: import('pdf-lib').PDFRef };
  const saved = { stream: p.contentStream, ref: p.contentStreamRef };
  p.contentStream = undefined; p.contentStreamRef = undefined; // drawing below goes to a stream of its own
  try { draw(); }
  finally {
    const ref = p.contentStreamRef;
    p.contentStream = saved.stream; p.contentStreamRef = saved.ref;
    const contents = page.node.Contents();
    if (ref && contents instanceof lib.PDFArray) {
      const at = contents.indexOf(ref);
      if (at !== undefined && at > 0) { contents.remove(at); contents.insert(0, ref); }
    }
  }
}

const notoCache = new Map<string, Uint8Array>();
/**
 * The chosen built-in font, or Noto Sans (embedded as a subset) when the text has characters the built-in
 * fonts cannot encode, such as Polish, Greek, Cyrillic or the rupee sign.
 */
export async function embedFontFor(doc: PDFDocument, name: string | undefined, texts: string[]): Promise<PDFFont> {
  const standard = await embedFont(doc, name);
  const sample = texts.join('');
  try { standard.widthOfTextAtSize(sample, 10); return standard; } catch { /* needs a wider font */ }
  try {
    const { notoSansCovers } = await import('~/tools/_shared/pdf-export');
    if (!notoSansCovers(sample)) return standard;
    const file = /bold/.test(name ?? '') ? 'NotoSans-Bold.ttf' : 'NotoSans-Regular.ttf';
    let bytes = notoCache.get(file);
    if (!bytes) {
      const res = await fetch(`${import.meta.env.BASE_URL}fonts/${file}`);
      if (!res.ok) return standard;
      bytes = new Uint8Array(await res.arrayBuffer());
      notoCache.set(file, bytes);
    }
    const fontkit = await import('@pdf-lib/fontkit');
    doc.registerFontkit((fontkit as unknown as { default?: unknown }).default as never ?? (fontkit as never));
    return await doc.embedFont(bytes, { subset: true });
  } catch { return standard; }
}

/**
 * Turn annotations (highlights, notes, ink, stamps, free text) into ordinary page content by drawing each one's
 * appearance onto the page and removing the annotation. Text stays selectable. Links are kept; form fields are
 * left for `form.flatten()`. Annotations without a stored appearance cannot be drawn and are kept.
 */
export function flattenAnnotations(doc: PDFDocument): { flattened: number; removed: number; kept: number } {
  const { PDFName, PDFDict, PDFArray, PDFNumber, PDFStream, PDFRef, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = lib;
  const nums = (o: unknown, n: number): number[] | null => {
    if (!(o instanceof PDFArray) || o.size() < n) return null;
    const out: number[] = [];
    for (let i = 0; i < n; i++) { const v = o.lookup(i); if (!(v instanceof PDFNumber)) return null; out.push(v.asNumber()); }
    return out;
  };
  let flattened = 0, removed = 0, kept = 0;
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const drop: number[] = [];
    for (let i = 0; i < annots.size(); i++) {
      const a: unknown = annots.lookup(i);
      if (!(a instanceof PDFDict)) { drop.push(i); continue; }
      const subtype = a.lookup(PDFName.of('Subtype'));
      const kind = subtype instanceof PDFName ? subtype.decodeText() : '';
      if (kind === 'Widget' || kind === 'Link') continue;
      if (kind === 'Popup') { drop.push(i); removed++; continue; }
      const flags = a.lookup(PDFName.of('F'));
      const f = flags instanceof PDFNumber ? flags.asNumber() : 0;
      if (f & 2 || f & 32) { drop.push(i); removed++; continue; } // hidden or not shown on screen
      const ap = a.lookup(PDFName.of('AP'));
      let nRaw = ap instanceof PDFDict ? ap.get(PDFName.of('N')) : undefined;
      let n: unknown = nRaw instanceof PDFRef ? doc.context.lookup(nRaw) : nRaw;
      if (n instanceof PDFDict && !(n instanceof PDFStream)) {
        const state = a.lookup(PDFName.of('AS'));
        nRaw = state instanceof PDFName ? n.get(state) : undefined;
        n = nRaw instanceof PDFRef ? doc.context.lookup(nRaw) : nRaw;
      }
      const rect = nums(a.lookup(PDFName.of('Rect')), 4);
      if (!(n instanceof PDFStream) || !rect) { kept++; continue; }
      const ref = nRaw instanceof PDFRef ? nRaw : doc.context.register(n);
      const bbox = nums(n.dict.lookup(PDFName.of('BBox')), 4) ?? [0, 0, Math.abs(rect[2] - rect[0]), Math.abs(rect[3] - rect[1])];
      const m = nums(n.dict.lookup(PDFName.of('Matrix')), 6) ?? [1, 0, 0, 1, 0, 0];
      const xs: number[] = [], ys: number[] = [];
      for (const [x, y] of [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]]) { xs.push(m[0] * x + m[2] * y + m[4]); ys.push(m[1] * x + m[3] * y + m[5]); }
      const tx = Math.min(...xs), ty = Math.min(...ys), tw = Math.max(...xs) - tx, th = Math.max(...ys) - ty;
      const rx = Math.min(rect[0], rect[2]), ry = Math.min(rect[1], rect[3]), rw = Math.abs(rect[2] - rect[0]), rh = Math.abs(rect[3] - rect[1]);
      if (tw <= 0 || th <= 0 || rw <= 0 || rh <= 0) { drop.push(i); removed++; continue; }
      const sx = rw / tw, sy = rh / th;
      n.dict.set(PDFName.of('Type'), PDFName.of('XObject'));
      n.dict.set(PDFName.of('Subtype'), PDFName.of('Form'));
      const name = page.node.newXObject('FlatAnnot', ref);
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx, 0, 0, sy, rx - tx * sx, ry - ty * sy), drawObject(name), popGraphicsState());
      drop.push(i); flattened++;
    }
    for (const i of drop.reverse()) annots.remove(i);
  }
  return { flattened, removed, kept };
}
