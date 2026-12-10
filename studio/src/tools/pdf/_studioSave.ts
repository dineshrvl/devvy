/** Builds the saved PDF for PDF Studio: page order, rotation, annotations and burned-in redactions. */
import { BlendMode, LineCapStyle, PDFDocument, PDFImage, PDFPage, StandardFonts, degrees, rgb } from 'pdf-lib';
import { hexToRgb01 } from './_pages';
import { drawImageV, drawTextV, embedFontFor, loadDoc, pageView, setBox } from './_pdf';
import { rotatedPlacement } from './_signatures';

/** `crop` is the area that stays visible, in the same coordinates as annotations. */
export interface PageState { id: string; src: number; rot: number; crop?: Rect }
export interface Rect { x: number; y: number; w: number; h: number }
interface Base { id: string; page: string }
/** Positions are in points on the page as displayed without the extra rotation, origin top left. */
export type Annot =
  | (Base & { type: 'text'; x: number; y: number; text: string; size: number; color: string })
  | (Base & { type: 'draw'; points: { x: number; y: number }[]; color: string; width: number })
  | (Base & Rect & { type: 'highlight'; color: string })
  /** `rot`: turned this many degrees clockwise about its centre. `kind` says what it is in the side bar. */
  | (Base & Rect & { type: 'image'; src: string; rot?: number; kind?: 'signature' | 'initials' | 'picture' })
  | (Base & Rect & { type: 'redact' });

export interface Raster { data: Uint8Array; width: number; height: number }
export interface SaveHooks {
  /** Render a source page to an image with the given areas painted over. Width and height are in points. */
  rasterise(src: number, redactions: Rect[]): Promise<Raster>;
  /** Render text the built-in font cannot encode as a PNG. Width and height are in points. */
  textImage?(text: string, size: number, color: string): Promise<Raster | null>;
}

export const dataUrlBytes = (url: string) => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));
const embed = (doc: PDFDocument, data: Uint8Array): Promise<PDFImage> => (data[0] === 0x89 ? doc.embedPng(data) : doc.embedJpg(data));
export const normRect = (r: Rect): Rect => ({ x: Math.min(r.x, r.x + r.w), y: Math.min(r.y, r.y + r.h), w: Math.abs(r.w), h: Math.abs(r.h) });

/** Move an item from one position to another in a copy of the list. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const [it] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, it);
  return out;
}

/** Map a pointer position inside the displayed (rotated, scaled) page box to page points. */
export function toPagePoint(dx: number, dy: number, rot: number, scale: number, baseW: number, baseH: number, cx = baseW / 2, cy = baseH / 2) {
  const t = (rot * Math.PI) / 180;
  return { x: (dx * Math.cos(t) + dy * Math.sin(t)) / scale + cx, y: (-dx * Math.sin(t) + dy * Math.cos(t)) / scale + cy };
}

/** A rectangle kept inside a w x h page, at least `min` points on each side. */
export function clampRect(r: Rect, w: number, h: number, min = 4): Rect {
  const n = normRect(r);
  const x = Math.min(Math.max(0, n.x), Math.max(0, w - min)), y = Math.min(Math.max(0, n.y), Math.max(0, h - min));
  return { x, y, w: Math.max(min, Math.min(n.w - (x - n.x), w - x)), h: Math.max(min, Math.min(n.h - (y - n.y), h - y)) };
}

/** The part of a page that is shown: its crop, or the whole page. */
export const visibleRect = (p: PageState, size: { w: number; h: number }): Rect => (p.crop ? clampRect(p.crop, size.w, size.h, 1) : { x: 0, y: 0, w: size.w, h: size.h });

/**
 * A rectangle on a source page (as annotations store it) in the coordinates of the saved page: measured from
 * the top left of what stays visible after the crop, as it is displayed after the extra rotation.
 */
export function toOutputRect(r: Rect, view: Rect, rot: number): Rect {
  const n = normRect(r);
  const x = n.x - view.x, y = n.y - view.y;
  const turn = ((rot % 360) + 360) % 360;
  if (turn === 90) return { x: view.h - (y + n.h), y: x, w: n.h, h: n.w };
  if (turn === 180) return { x: view.w - (x + n.w), y: view.h - (y + n.h), w: n.w, h: n.h };
  if (turn === 270) return { x: y, y: view.w - (x + n.w), w: n.h, h: n.w };
  return { x, y, w: n.w, h: n.h };
}

/** Undo and redo over immutable snapshots. */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  constructor(private limit = 100) {}
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  /** Call with the state as it is before a change. */
  record(current: T) { this.past.push(current); if (this.past.length > this.limit) this.past.shift(); this.future = []; }
  undo(current: T): T | null { const prev = this.past.pop(); if (prev === undefined) return null; this.future.push(current); return prev; }
  redo(current: T): T | null { const next = this.future.pop(); if (next === undefined) return null; this.past.push(current); return next; }
  clear() { this.past = []; this.future = []; }
}

/**
 * Tops and heights for pages stacked in one scrolling column, and which of them are near the viewport.
 * Only those are drawn; the rest are empty space of the right height.
 */
export function layoutColumn(heights: number[], gap: number, pad: number) {
  const tops: number[] = [];
  let y = pad;
  for (const h of heights) { tops.push(y); y += h + gap; }
  const total = heights.length ? y - gap + pad : pad * 2;
  return {
    tops, total,
    /** Indexes of the first and last page within `buffer` pixels of the viewport. */
    visible(scrollTop: number, viewHeight: number, buffer = 600): [number, number] {
      let first = 0, last = heights.length - 1;
      while (first < last && tops[first] + heights[first] < scrollTop - buffer) first++;
      while (last > first && tops[last] > scrollTop + viewHeight + buffer) last--;
      return [first, last];
    },
    /** The page under a line `at` pixels below the top of the viewport. */
    pageAt(scrollTop: number, at: number): number {
      const line = scrollTop + at;
      let i = 0;
      while (i < heights.length - 1 && tops[i + 1] - gap / 2 <= line) i++;
      return i;
    },
  };
}

async function drawAnnot(doc: PDFDocument, page: PDFPage, a: Annot, font: Awaited<ReturnType<PDFDocument['embedFont']>>, hooks: SaveHooks) {
  const v = pageView(page);
  const up = (y: number) => v.vh - y;
  if (a.type === 'text') {
    const lines = a.text.split('\n');
    try {
      lines.forEach((line) => font.widthOfTextAtSize(line, a.size));
      lines.forEach((line, i) => drawTextV(page, line, a.x, up(a.y + a.size * 0.8 + i * a.size * 1.2), { font, size: a.size, color: a.color }));
    } catch {
      const img = await hooks.textImage?.(a.text, a.size, a.color);
      if (!img) throw new Error('Some text has characters the built-in PDF font cannot draw. Use Latin letters, digits and common punctuation.');
      drawImageV(page, await embed(doc, img.data), a.x, up(a.y + img.height), img.width, img.height);
    }
  } else if (a.type === 'draw') {
    const [r, g, b] = hexToRgb01(a.color);
    const pts = a.points.map((p) => v.toRaw(p.x, up(p.y)));
    if (pts.length === 1) page.drawCircle({ x: pts[0].x, y: pts[0].y, size: a.width / 2, color: rgb(r, g, b) });
    for (let i = 1; i < pts.length; i++) page.drawLine({ start: pts[i - 1], end: pts[i], thickness: a.width, color: rgb(r, g, b), lineCap: LineCapStyle.Round });
  } else if (a.type === 'highlight') {
    const n = normRect(a);
    const p = v.toRaw(n.x, up(n.y)), q = v.toRaw(n.x + n.w, up(n.y + n.h));
    const [r, g, b] = hexToRgb01(a.color);
    page.drawRectangle({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(p.x - q.x), height: Math.abs(p.y - q.y), color: rgb(r, g, b), opacity: 0.4, blendMode: BlendMode.Multiply });
  } else if (a.type === 'image') {
    const at = rotatedPlacement(a, a.rot ?? 0, v.vh);
    drawImageV(page, await embed(doc, dataUrlBytes(a.src)), at.x, at.y, at.w, at.h, { angle: at.angle });
  }
}

/**
 * Pages with redactions are replaced by an image of the page with the areas painted black, so the text and
 * pictures underneath are no longer in the file. Other pages are copied unchanged and drawn on.
 */
export interface BuildOptions {
  /** Source pages whose redactions were already carried out in `bytes` (text removed, boxes drawn). They are copied, not rasterised. */
  textRedacted?: Set<number>;
  /** Source pages that must become pictures even without a redaction on them. */
  forceRaster?: Set<number>;
  /** Do not carry the title and author over. */
  dropInfo?: boolean;
}

export async function buildPdf(bytes: Uint8Array, pages: PageState[], annots: Annot[], hooks: SaveHooks, opts: BuildOptions = {}): Promise<Uint8Array> {
  if (!pages.length) throw new Error('There are no pages left to save.');
  const src = await loadDoc(bytes);
  const out = await PDFDocument.create();
  if (!opts.dropInfo) try { const t = src.getTitle(); if (t) out.setTitle(t); const au = src.getAuthor(); if (au) out.setAuthor(au); } catch { /* optional */ }
  // Typed text in Latin, Greek or Cyrillic beyond the built-in font is drawn with an embedded Noto Sans.
  const typed = annots.filter((a): a is Extract<Annot, { type: 'text' }> => a.type === 'text' && pages.some((p) => p.id === a.page)).map((a) => a.text.replace(/\n/g, ''));
  const font = typed.length ? await embedFontFor(out, 'helvetica', typed) : await out.embedFont(StandardFonts.Helvetica);
  for (const p of pages) {
    const mine = annots.filter((a) => a.page === p.id);
    const redactions = mine.filter((a): a is Extract<Annot, { type: 'redact' }> => a.type === 'redact').map(normRect);
    let page: PDFPage;
    let baseRot = 0;
    if ((redactions.length && !opts.textRedacted?.has(p.src)) || opts.forceRaster?.has(p.src)) {
      const r = await hooks.rasterise(p.src, redactions);
      page = out.addPage([r.width, r.height]);
      page.drawImage(await embed(out, r.data), { x: 0, y: 0, width: r.width, height: r.height });
    } else {
      [page] = await out.copyPages(src, [p.src]);
      out.addPage(page);
      baseRot = page.getRotation().angle;
    }
    for (const a of mine) if (a.type !== 'redact') await drawAnnot(out, page, a, font, hooks);
    if (p.crop) {
      const v = pageView(page);
      const c = clampRect(p.crop, v.vw, v.vh, 1);
      const a = v.toRaw(c.x, v.vh - c.y), b = v.toRaw(c.x + c.w, v.vh - c.y - c.h);
      setBox(page, Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    }
    page.setRotation(degrees((((baseRot + p.rot) % 360) + 360) % 360));
  }
  return out.save();
}
