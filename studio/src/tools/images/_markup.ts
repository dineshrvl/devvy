/** Drawing for the markup screen: redactions, text blocks, watermark and crop, in image pixel coordinates. */
import { makeCanvas } from '~/tools/_shared/image';
import type { Box, Pt } from './_boxes';
import { fontOf, roundRectPath, type C2D, type Src } from './_canvas';
import { wrapText } from './_geometry';
import { gaussianBlur, pixelate } from './_pixels';

export interface Region extends Box { id: string }
export interface TextItem {
  id: string; text: string;
  /** Top-left corner and wrap width, in image pixels. The height follows the text. */
  x: number; y: number; w: number;
  /** Font size in image pixels. */
  size: number; font: string; color: string; bold: boolean; italic: boolean; upper: boolean; align: 'left' | 'center' | 'right';
  /** Outline width as a percentage of the font size. */
  outline: number; outlineColor: string;
  box: boolean; boxColor: string; boxOpacity: number; opacity: number; rotate: number;
}
export interface Mark {
  on: boolean; kind: 'text' | 'logo'; text: string; font: string; color: string; shadow: boolean; opacity: number; rotate: number;
  tiled: boolean; gap: number;
  /** Position and width on the image. The height follows the text or logo shape. */
  x: number; y: number; w: number;
}
export interface Redact { style: 'box' | 'pixelate' | 'blur'; color: string; strength: number }
export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow' | 'pen';
export interface ShapeStyle { color: string; /** Stroke width in image pixels. */ width: number; /** Rectangle and ellipse: filled instead of outlined. */ fill: boolean; opacity: number }
export interface Shape extends Box, ShapeStyle {
  id: string; kind: ShapeKind;
  /** Line and arrow: the stroke starts at the right (flipX) or bottom (flipY) of the box instead of the top left. */
  flipX?: boolean; flipY?: boolean;
  /** Freehand: the points as shares (0..1) of the box, so the drawing scales with it. */
  points?: [number, number][];
}
export interface Markup { crop: Box | null; regions: Region[]; redact: Redact; shapes: Shape[]; texts: TextItem[]; mark: Mark }

export const LINE = 1.2;
let uid = 0;
export const newId = (p: string) => `${p}${Date.now().toString(36)}${(uid++).toString(36)}`;

export function emptyMarkup(): Markup {
  return { crop: null, regions: [], redact: { style: 'box', color: '#000000', strength: 24 }, shapes: [], texts: [],
    mark: { on: false, kind: 'text', text: '© Your Name', font: 'sans', color: '#ffffff', shadow: true, opacity: 40, rotate: 0, tiled: false, gap: 80, x: 0, y: 0, w: 0 } };
}

export function newText(W: number, H: number, patch: Partial<TextItem> = {}): TextItem {
  const size = Math.max(12, Math.round(W * 0.06)), w = Math.round(W * 0.8);
  return { id: newId('t'), text: 'Your text here', x: Math.round((W - w) / 2), y: Math.round(H * 0.42), w, size, font: 'sans', color: '#ffffff', bold: true, italic: false, upper: false,
    align: 'center', outline: 0, outlineColor: '#000000', box: true, boxColor: '#000000', boxOpacity: 55, opacity: 100, rotate: 0, ...patch };
}

/** Classic meme layout: outlined capitals across the top and the bottom. */
export function memeTexts(W: number, H: number, top = 'When the build passes', bottom = 'On the first try'): TextItem[] {
  const size = Math.max(14, Math.round(W * 0.09)), w = Math.round(W * 0.94), x = Math.round((W - w) / 2), m = Math.round(size * 0.3);
  const base = { size, w, x, font: 'impact', bold: false, upper: true, outline: 6, box: false, align: 'center' as const };
  return [newText(W, H, { ...base, text: top, y: m }), newText(W, H, { ...base, text: bottom, y: Math.max(m, Math.round(H - m - size * LINE * 1.5)) })];
}

let probe: C2D | null = null;
const measurer = (): C2D => (probe ??= makeCanvas(1, 1).ctx);
const pad = (t: TextItem) => (t.box ? t.size * 0.4 : t.size * 0.12);

/** Lines and height of a text block at its wrap width. */
export function layoutText(t: TextItem): { lines: string[]; h: number } {
  const ctx = measurer();
  ctx.font = fontOf(t.font, t.size, t.bold, t.italic);
  const text = t.upper ? t.text.toUpperCase() : t.text;
  const lines = wrapText(text, Math.max(t.size, t.w - pad(t) * 2), (s) => ctx.measureText(s).width);
  return { lines, h: Math.max(1, lines.length) * t.size * LINE + pad(t) * 2 };
}
export const textBox = (t: TextItem): Box => ({ x: t.x, y: t.y, w: t.w, h: layoutText(t).h });

export function drawText(ctx: C2D, t: TextItem) {
  if (!t.text.trim()) return;
  const { lines, h } = layoutText(t), p = pad(t);
  ctx.save();
  ctx.translate(t.x + t.w / 2, t.y + h / 2); ctx.rotate((t.rotate * Math.PI) / 180); ctx.translate(-t.w / 2, -h / 2);
  if (t.box) { ctx.globalAlpha = (t.boxOpacity / 100) * (t.opacity / 100); ctx.fillStyle = t.boxColor; roundRectPath(ctx, 0, 0, t.w, h, t.size * 0.22); ctx.fill(); }
  ctx.globalAlpha = t.opacity / 100;
  ctx.font = fontOf(t.font, t.size, t.bold, t.italic); ctx.textAlign = t.align; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const x = t.align === 'left' ? p : t.align === 'right' ? t.w - p : t.w / 2, stroke = (t.size * t.outline) / 100;
  lines.forEach((line, i) => {
    const y = p + t.size * LINE * (i + 0.5);
    if (stroke > 0) { ctx.strokeStyle = t.outlineColor; ctx.lineWidth = stroke * 2; ctx.strokeText(line, x, y); }
    ctx.fillStyle = t.color; ctx.fillText(line, x, y);
  });
  ctx.restore();
}

/* ---------- shapes ---------- */

export const defaultStroke = (W: number, H: number) => Math.max(2, Math.round(Math.max(W, H) / 250));

/** Rectangle or ellipse from a dragged box. */
export const shapeFromBox = (kind: 'rect' | 'ellipse', b: Box, st: ShapeStyle): Shape => ({ id: newId('s'), kind, x: b.x, y: b.y, w: b.w, h: b.h, ...st });

/** Line or arrow from where a drag began to where it ended. The arrow head is at the end. A level line has a box of no height. */
export function shapeFromLine(kind: 'line' | 'arrow', a: Pt, b: Pt, st: ShapeStyle): Shape {
  return { id: newId('s'), kind, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y), flipX: b.x < a.x, flipY: b.y < a.y, ...st };
}
/** Start and end of a line or arrow. */
export function lineEnds(s: Shape): [Pt, Pt] {
  const a = { x: s.flipX ? s.x + s.w : s.x, y: s.flipY ? s.y + s.h : s.y };
  return [a, { x: s.flipX ? s.x : s.x + s.w, y: s.flipY ? s.y : s.y + s.h }];
}

/** Drop points that lie within `tol` of the line through their neighbours (Ramer-Douglas-Peucker). */
export function simplifyPath(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3 || !(tol > 0)) return pts;
  const keep = new Uint8Array(pts.length), stack: [number, number][] = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (stack.length) {
    const [i, j] = stack.pop()!, a = pts[i], b = pts[j], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    let far = -1, most = tol;
    for (let k = i + 1; k < j; k++) { const d = Math.abs(dy * (pts[k].x - a.x) - dx * (pts[k].y - a.y)) / len; if (d > most) { most = d; far = k; } }
    if (far > 0) { keep[far] = 1; stack.push([i, far], [far, j]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Freehand shape from the points of a drag. The points are thinned, then stored as shares of their bounding box. */
export function shapeFromPath(pts: Pt[], st: ShapeStyle): Shape {
  const p = simplifyPath(pts, Math.max(0.5, st.width * 0.15));
  const x0 = Math.min(...p.map((q) => q.x)), y0 = Math.min(...p.map((q) => q.y)), w = Math.max(1, Math.max(...p.map((q) => q.x)) - x0), h = Math.max(1, Math.max(...p.map((q) => q.y)) - y0);
  return { id: newId('s'), kind: 'pen', x: x0, y: y0, w, h, points: p.map((q) => [(q.x - x0) / w, (q.y - y0) / h]), ...st };
}

/**
 * A line or arrow after its box was resized by one corner. The corner that stayed put keeps its end of the line
 * (or stays empty), and the other follows the pointer, across to the far side if it was dragged past.
 */
export function resizeLine(s: Shape, b: Box): Shape {
  const corners = (q: Box): Pt[] => [{ x: q.x, y: q.y }, { x: q.x + q.w, y: q.y }, { x: q.x, y: q.y + q.h }, { x: q.x + q.w, y: q.y + q.h }];
  const near = (p: Pt, q: Pt) => Math.abs(p.x - q.x) < 0.01 && Math.abs(p.y - q.y) < 0.01;
  const old = corners(s), now = corners(b), out = { ...s, x: b.x, y: b.y, w: b.w, h: b.h };
  const fixed = old.findIndex((c) => now.some((n) => near(c, n)));
  if (fixed < 0 || (Math.abs(b.w - s.w) < 0.01 && Math.abs(b.h - s.h) < 0.01)) return out; // a move, or nothing to go by
  const anchor = old[fixed], moved = now.reduce((far, n) => (Math.hypot(n.x - anchor.x, n.y - anchor.y) > Math.hypot(far.x - anchor.x, far.y - anchor.y) ? n : far), now[0]);
  let [a, z] = lineEnds(s);
  if (near(a, anchor)) z = moved;
  else if (near(z, anchor)) a = moved;
  else {
    // An empty corner of the box was dragged: each end keeps whichever of its coordinates lay on the fixed corner.
    const map = (p: Pt): Pt => ({ x: Math.abs(p.x - anchor.x) < 0.01 ? anchor.x : moved.x, y: Math.abs(p.y - anchor.y) < 0.01 ? anchor.y : moved.y });
    a = map(a); z = map(z);
  }
  return { ...out, flipX: z.x < a.x, flipY: z.y < a.y };
}

/** The three corners of an arrow head at `to`, for a stroke of the given width. */
export function arrowHead(from: Pt, to: Pt, width: number): { tip: Pt; left: Pt; right: Pt; base: Pt } {
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1, ux = (to.x - from.x) / len, uy = (to.y - from.y) / len;
  const size = Math.min(len * 0.6, Math.max(10, width * 4.5)), half = size * 0.42, base = { x: to.x - ux * size, y: to.y - uy * size };
  return { tip: to, base, left: { x: base.x - uy * half, y: base.y + ux * half }, right: { x: base.x + uy * half, y: base.y - ux * half } };
}

export function drawShape(ctx: C2D, s: Shape) {
  const lw = Math.max(0.5, s.width);
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, (s.opacity ?? 100) / 100));
  ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (s.kind === 'rect') {
    if (s.fill) ctx.fillRect(s.x, s.y, s.w, s.h);
    else { ctx.lineJoin = 'miter'; ctx.strokeRect(s.x + lw / 2, s.y + lw / 2, Math.max(0, s.w - lw), Math.max(0, s.h - lw)); } // the outline stays inside the box
  } else if (s.kind === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(s.x + s.w / 2, s.y + s.h / 2, Math.max(0.1, s.w / 2 - (s.fill ? 0 : lw / 2)), Math.max(0.1, s.h / 2 - (s.fill ? 0 : lw / 2)), 0, 0, Math.PI * 2);
    if (s.fill) ctx.fill(); else ctx.stroke();
  } else if (s.kind === 'line' || s.kind === 'arrow') {
    const [a, b] = lineEnds(s);
    if (s.kind === 'arrow') {
      const hd = arrowHead(a, b, lw);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(hd.base.x, hd.base.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(hd.tip.x, hd.tip.y); ctx.lineTo(hd.left.x, hd.left.y); ctx.lineTo(hd.right.x, hd.right.y); ctx.closePath(); ctx.fill();
    } else { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  } else if (s.points && s.points.length) {
    const p = s.points.map(([u, v]) => ({ x: s.x + u * s.w, y: s.y + v * s.h }));
    ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y);
    // Curves through the midpoints, so a hand-drawn stroke comes out smooth and not as a chain of straight pieces.
    for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(p[i].x, p[i].y, (p[i].x + p[i + 1].x) / 2, (p[i].y + p[i + 1].y) / 2);
    const last = p[p.length - 1];
    ctx.lineTo(last.x, last.y); ctx.stroke();
  }
  ctx.restore();
}

/** Width / height of the watermark stamp. */
export function markAspect(m: Mark, logo: Src | null): number {
  if (m.kind === 'logo' && logo) return logo.width / Math.max(1, logo.height);
  const ctx = measurer();
  ctx.font = fontOf(m.font, 100, true);
  return Math.max(0.2, ctx.measureText(m.text || ' ').width / 135);
}
export const markBox = (m: Mark, logo: Src | null): Box => ({ x: m.x, y: m.y, w: m.w, h: m.w / markAspect(m, logo) });

function stamp(m: Mark, logo: Src | null, w: number): HTMLCanvasElement {
  const h = Math.max(1, w / markAspect(m, logo)), { canvas, ctx } = makeCanvas(w, h);
  if (m.kind === 'logo' && logo) { ctx.drawImage(logo, 0, 0, canvas.width, canvas.height); return canvas; }
  const px = (100 * w) / Math.max(1, (measurer().font = fontOf(m.font, 100, true), measurer().measureText(m.text || ' ').width)) * 0.96;
  ctx.font = fontOf(m.font, px, true); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  if (m.shadow) { ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = px * 0.1; ctx.strokeText(m.text, canvas.width / 2, canvas.height / 2); }
  ctx.fillStyle = m.color; ctx.fillText(m.text, canvas.width / 2, canvas.height / 2);
  return canvas;
}

export function drawMark(ctx: C2D, m: Mark, logo: Src | null, W: number, H: number) {
  if (!m.on || m.w < 2 || (m.kind === 'text' && !m.text.trim()) || (m.kind === 'logo' && !logo)) return;
  // The stamp is rasterised at the size it will appear on this canvas, so preview and export are equally sharp.
  const k = ctx.getTransform().a || 1, st = stamp(m, logo, Math.max(2, Math.round(m.w * k))), sw = st.width / k, sh = st.height / k;
  ctx.save();
  ctx.globalAlpha = m.opacity / 100;
  const rot = (m.rotate * Math.PI) / 180;
  if (m.tiled) {
    const stepX = sw * (1 + m.gap / 100), stepY = sh + sw * (m.gap / 100) * 0.6, reach = Math.sqrt(W * W + H * H) / 2;
    ctx.translate(W / 2, H / 2); ctx.rotate(rot);
    for (let y = -reach, row = 0; y < reach; y += stepY, row++) for (let x = -reach - (row % 2 ? stepX / 2 : 0); x < reach; x += stepX) ctx.drawImage(st, x, y, sw, sh);
  } else {
    ctx.translate(m.x + sw / 2, m.y + sh / 2); ctx.rotate(rot);
    ctx.drawImage(st, -sw / 2, -sh / 2, sw, sh);
  }
  ctx.restore();
}

/** Hide regions on a canvas whose pixels are `k` times the image's (k < 1 for a reduced preview). */
export function drawRedactions(canvas: HTMLCanvasElement, regions: Region[], r: Redact, k = 1) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  for (const g of regions) {
    const x = Math.max(0, Math.floor(g.x * k)), y = Math.max(0, Math.floor(g.y * k));
    const w = Math.min(canvas.width - x, Math.ceil(g.w * k)), h = Math.min(canvas.height - y, Math.ceil(g.h * k));
    if (w < 1 || h < 1) continue;
    if (r.style === 'box') { ctx.fillStyle = r.color; ctx.fillRect(x, y, w, h); continue; }
    const img = ctx.getImageData(x, y, w, h);
    if (r.style === 'pixelate') pixelate(img.data, w, h, Math.max(2, Math.round(r.strength * k))); else gaussianBlur(img.data, w, h, Math.max(1, (r.strength / 2) * k));
    ctx.putImageData(img, x, y);
  }
}

/** The whole picture with every edit except the crop, at `k` times the image size. Order: redactions, shapes, text, watermark. */
export function renderMarkup(src: Src, W: number, H: number, s: Markup, logo: Src | null, k = 1): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(W * k, H * k);
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  drawRedactions(canvas, s.regions, s.redact, canvas.width / W);
  ctx.save();
  ctx.scale(canvas.width / W, canvas.height / H);
  for (const sh of s.shapes ?? []) drawShape(ctx, sh);
  for (const t of s.texts) drawText(ctx, t);
  drawMark(ctx, s.mark, logo, W, H);
  ctx.restore();
  return canvas;
}

export function cropTo(canvas: HTMLCanvasElement, b: Box | null): HTMLCanvasElement {
  if (!b) return canvas;
  const x = Math.max(0, Math.round(b.x)), y = Math.max(0, Math.round(b.y)), w = Math.max(1, Math.min(canvas.width - x, Math.round(b.w))), h = Math.max(1, Math.min(canvas.height - y, Math.round(b.h)));
  const out = makeCanvas(w, h);
  out.ctx.drawImage(canvas, x, y, w, h, 0, 0, w, h);
  return out.canvas;
}

/** "10, 20, 300, 40" lines for the regions, and back. */
export const regionsToText = (regions: Region[]) => regions.map((r) => [r.x, r.y, r.w, r.h].map(Math.round).join(', ')).join('\n');

/** Where a watermark of width `w` and height `h` sits for a two-letter position such as "br", with a margin. */
export function placeAt(pos: string, W: number, H: number, w: number, h: number, margin: number): { x: number; y: number } {
  const ax = ({ l: 0, c: 0.5, r: 1 } as Record<string, number>)[pos?.[1]] ?? 0.5, ay = ({ t: 0, m: 0.5, b: 1 } as Record<string, number>)[pos?.[0]] ?? 0.5;
  return { x: Math.round(margin + (W - margin * 2 - w) * ax), y: Math.round(margin + (H - margin * 2 - h) * ay) };
}
