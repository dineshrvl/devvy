/**
 * Collage maker: page sizes, layouts and the geometry of cells, plus drawing on a canvas.
 * Layout maths is plain and tested (collage.test.ts); the screen is _CollageView.tsx.
 */

export interface Rect { x: number; y: number; w: number; h: number }
/** A cell in unit space: 0..1 across and down the page inside the outer margin. */
export type Unit = [x: number, y: number, w: number, h: number];

export interface PageSize { id: string; label: string; w: number; h: number; print?: boolean }
export const PAGE_SIZES: PageSize[] = [
  { id: 'ig-square', label: 'Instagram square · 1080 × 1080', w: 1080, h: 1080 },
  { id: 'ig-portrait', label: 'Instagram portrait 4:5 · 1080 × 1350', w: 1080, h: 1350 },
  { id: 'ig-story', label: 'Instagram story · 1080 × 1920', w: 1080, h: 1920 },
  { id: 'facebook', label: 'Facebook post · 1200 × 630', w: 1200, h: 630 },
  { id: 'pinterest', label: 'Pinterest pin · 1000 × 1500', w: 1000, h: 1500 },
  { id: 'a4-portrait', label: 'A4 print, portrait · 2480 × 3508 (300 dpi)', w: 2480, h: 3508, print: true },
  { id: 'a4-landscape', label: 'A4 print, landscape · 3508 × 2480 (300 dpi)', w: 3508, h: 2480, print: true },
  { id: 'wide', label: 'Wide 16:9 · 1920 × 1080', w: 1920, h: 1080 },
];
export const pageOf = (id: string) => PAGE_SIZES.find((p) => p.id === id) ?? PAGE_SIZES[0];

/** Rows of equal cells: each number is how many cells that row has. */
function rows(...counts: number[]): Unit[] {
  const out: Unit[] = [], h = 1 / counts.length;
  counts.forEach((n, r) => { for (let c = 0; c < n; c++) out.push([c / n, r * h, 1 / n, h]); });
  return out;
}
/** Columns of equal cells. */
function cols(...counts: number[]): Unit[] {
  return rows(...counts).map(([x, y, w, h]) => [y, x, h, w] as Unit);
}

export interface Layout { id: string; label: string; cells: Unit[] }
export const LAYOUTS: Layout[] = [
  { id: 'g2', label: '2 side by side', cells: rows(2) },
  { id: 'g2v', label: '2 stacked', cells: cols(2) },
  { id: 'g3', label: '3 in a row', cells: rows(3) },
  { id: 'big-left-3', label: '1 large and 2', cells: [[0, 0, 0.6, 1], [0.6, 0, 0.4, 0.5], [0.6, 0.5, 0.4, 0.5]] },
  { id: 'big-top-3', label: '1 wide and 2', cells: [[0, 0, 1, 0.6], [0, 0.6, 0.5, 0.4], [0.5, 0.6, 0.5, 0.4]] },
  { id: 'g4', label: '2 × 2 grid', cells: rows(2, 2) },
  { id: 'mosaic-4', label: 'Mosaic of 4', cells: [[0, 0, 0.6, 1], [0.6, 0, 0.4, 1 / 3], [0.6, 1 / 3, 0.4, 1 / 3], [0.6, 2 / 3, 0.4, 1 / 3]] },
  { id: 'g5', label: '2 and 3', cells: rows(2, 3) },
  { id: 'mosaic-5', label: 'Mosaic of 5', cells: [[0, 0, 0.5, 0.6], [0.5, 0, 0.5, 0.6], [0, 0.6, 1 / 3, 0.4], [1 / 3, 0.6, 1 / 3, 0.4], [2 / 3, 0.6, 1 / 3, 0.4]] },
  { id: 'g6', label: '3 × 2 grid', cells: rows(3, 3) },
  { id: 'mosaic-6', label: 'Mosaic of 6', cells: [[0, 0, 2 / 3, 2 / 3], [2 / 3, 0, 1 / 3, 1 / 3], [2 / 3, 1 / 3, 1 / 3, 1 / 3], [0, 2 / 3, 1 / 3, 1 / 3], [1 / 3, 2 / 3, 1 / 3, 1 / 3], [2 / 3, 2 / 3, 1 / 3, 1 / 3]] },
  { id: 'g7', label: '3 and 4', cells: rows(3, 4) },
  { id: 'g8', label: '4 × 2 grid', cells: rows(4, 4) },
  { id: 'g9', label: '3 × 3 grid', cells: rows(3, 3, 3) },
  { id: 'free', label: 'Freeform', cells: [] },
];
export const layoutOf = (id: string) => LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0];
/** The grid layout for a number of photos (2 to 9). */
export const gridFor = (n: number) => layoutOf(({ 2: 'g2', 3: 'g3', 4: 'g4', 5: 'g5', 6: 'g6', 7: 'g7', 8: 'g8', 9: 'g9' } as Record<number, string>)[Math.max(2, Math.min(9, n))]);

/**
 * Pixel rectangles of a layout's cells on a W × H page with an outer margin and a gap between cells.
 * Edges that meet another cell give up half the gap each, so every gap is the same width, and edges on
 * the page border sit exactly on the margin.
 */
export function cellRects(cells: Unit[], W: number, H: number, gap: number, margin: number): Rect[] {
  const iw = Math.max(1, W - 2 * margin), ih = Math.max(1, H - 2 * margin), eps = 1e-6;
  return cells.map(([x, y, w, h]) => {
    const l = margin + x * iw + (x > eps ? gap / 2 : 0);
    const r = margin + (x + w) * iw - (x + w < 1 - eps ? gap / 2 : 0);
    const t = margin + y * ih + (y > eps ? gap / 2 : 0);
    const b = margin + (y + h) * ih - (y + h < 1 - eps ? gap / 2 : 0);
    return { x: l, y: t, w: Math.max(1, r - l), h: Math.max(1, b - t) };
  });
}

/** How a photo sits in its cell: zoom 1 fills the cell exactly; pan 0..100 picks which part shows (50 is the centre). */
export interface Fit { zoom: number; panX: number; panY: number }
export const DEFAULT_FIT: Fit = { zoom: 1, panX: 50, panY: 50 };

/** The part of a sw × sh photo that fills a cell, as a source rectangle for drawImage. */
export function sourceRect(sw: number, sh: number, cell: { w: number; h: number }, f: Fit = DEFAULT_FIT): Rect {
  if (!(sw > 0 && sh > 0 && cell.w > 0 && cell.h > 0)) return { x: 0, y: 0, w: Math.max(0, sw), h: Math.max(0, sh) };
  const k = Math.max(cell.w / sw, cell.h / sh) * Math.max(1, f.zoom || 1);
  const w = Math.min(sw, cell.w / k), h = Math.min(sh, cell.h / k);
  const c = (v: number) => Math.min(100, Math.max(0, v)) / 100;
  return { x: (sw - w) * c(f.panX), y: (sh - h) * c(f.panY), w, h };
}

/**
 * Dragging inside a cell by (dx, dy) screen pixels moves the photo with the pointer: convert the move into new
 * pan values. `scale` is page pixels per screen pixel.
 */
export function panBy(f: Fit, sw: number, sh: number, cell: { w: number; h: number }, dx: number, dy: number, scale = 1): Fit {
  const src = sourceRect(sw, sh, cell, f), k = cell.w / src.w; // page pixels per photo pixel
  const spareX = sw - src.w, spareY = sh - src.h;
  const nx = spareX > 0 ? f.panX - ((dx * scale) / k / spareX) * 100 : f.panX;
  const ny = spareY > 0 ? f.panY - ((dy * scale) / k / spareY) * 100 : f.panY;
  return { ...f, panX: Math.min(100, Math.max(0, nx)), panY: Math.min(100, Math.max(0, ny)) };
}

/** Index of the cell under a page point, or -1. */
export function cellAt(rects: Rect[], x: number, y: number): number {
  for (let i = rects.length - 1; i >= 0; i--) { const r = rects[i]; if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i; }
  return -1;
}

/** Swap the photos (and their fits) in two slots. */
export function swap<T>(list: T[], a: number, b: number): T[] {
  if (a === b || a < 0 || b < 0 || a >= list.length || b >= list.length) return list;
  const out = [...list]; [out[a], out[b]] = [out[b], out[a]]; return out;
}

/** Freeform cells for n photos: a loose cascade across the page, each about 45% of the shorter side. */
export function cascade(n: number, aspects: number[] = []): Unit[] {
  return Array.from({ length: n }, (_, i) => {
    const a = aspects[i] || 1, w = Math.min(0.55, 0.45 / Math.max(1, a)), h = Math.min(0.55, w * a);
    const t = n > 1 ? i / (n - 1) : 0.5;
    return [0.05 + t * (0.9 - w), 0.05 + ((i % 3) / 2) * (0.9 - h), w, h] as Unit;
  });
}

/** Output pixel size for an export scale, capped so the canvas stays within what browsers can draw. */
export function exportSize(page: { w: number; h: number }, scale: number): { w: number; h: number } {
  const s = Math.max(0.25, scale), cap = Math.min(1, 16384 / Math.max(page.w * s, page.h * s), Math.sqrt(120_000_000 / (page.w * s * page.h * s)));
  return { w: Math.round(page.w * s * cap), h: Math.round(page.h * s * cap) };
}

/* ---------- drawing ---------- */

export interface Caption { id: string; text: string; x: number; y: number; size: number; color: string; font: string; bold: boolean; outline: boolean; box: boolean; boxColor: string }
export interface CollageStyle {
  gap: number; margin: number; radius: number;
  bg: 'color' | 'gradient' | 'image'; color: string; from: string; to: string; angle: number;
}
export type Pic = CanvasImageSource & { width: number; height: number };

function rounded(ctx: CanvasRenderingContext2D, r: Rect, k: number) {
  const q = Math.max(0, Math.min(k, r.w / 2, r.h / 2));
  ctx.beginPath(); ctx.moveTo(r.x + q, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, q); ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, q);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, q); ctx.arcTo(r.x, r.y, r.x + r.w, r.y, q); ctx.closePath();
}

/**
 * Draw a collage on a W × H canvas. Sizes in `style` and captions are in page pixels of a `base` × … page,
 * so a 2× export scales them with the picture.
 */
export function drawCollage(ctx: CanvasRenderingContext2D, W: number, H: number, base: number, rects: Rect[], pics: (Pic | null | undefined)[], fits: Fit[],
  style: CollageStyle, captions: Caption[], bgImage: Pic | null, fontStack: (id: string) => string, empty = true) {
  const k = W / base;
  ctx.save(); ctx.clearRect(0, 0, W, H);
  if (style.bg === 'gradient') {
    const a = (style.angle * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a), len = Math.abs(W * dx) + Math.abs(H * dy);
    const g = ctx.createLinearGradient(W / 2 - (dx * len) / 2, H / 2 - (dy * len) / 2, W / 2 + (dx * len) / 2, H / 2 + (dy * len) / 2);
    g.addColorStop(0, style.from); g.addColorStop(1, style.to); ctx.fillStyle = g;
  } else ctx.fillStyle = style.color;
  ctx.fillRect(0, 0, W, H);
  if (style.bg === 'image' && bgImage) { const s = sourceRect(bgImage.width, bgImage.height, { w: W, h: H }); ctx.drawImage(bgImage, s.x, s.y, s.w, s.h, 0, 0, W, H); }
  rects.forEach((r0, i) => {
    const r = { x: r0.x * k, y: r0.y * k, w: r0.w * k, h: r0.h * k }, pic = pics[i];
    ctx.save(); rounded(ctx, r, style.radius * k); ctx.clip();
    if (pic) { const s = sourceRect(pic.width, pic.height, r, fits[i] ?? DEFAULT_FIT); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(pic, s.x, s.y, s.w, s.h, r.x, r.y, r.w, r.h); }
    else if (empty) { ctx.fillStyle = 'rgba(148,163,184,0.35)'; ctx.fillRect(r.x, r.y, r.w, r.h); }
    ctx.restore();
  });
  for (const c of captions) {
    if (!c.text.trim()) continue;
    const px = c.size * k, lines = c.text.split('\n'), lh = px * 1.2, x = (c.x / 100) * W, y0 = (c.y / 100) * H - (lines.length * lh) / 2;
    ctx.font = `${c.bold ? 700 : 400} ${px}px ${fontStack(c.font)}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    if (c.box) {
      const tw = Math.max(...lines.map((l) => ctx.measureText(l).width)), pad = px * 0.4;
      ctx.fillStyle = c.boxColor; rounded(ctx, { x: x - tw / 2 - pad, y: y0 - pad / 2, w: tw + pad * 2, h: lines.length * lh + pad }, px * 0.3); ctx.fill();
    }
    lines.forEach((l, i) => {
      const y = y0 + lh * (i + 0.5);
      if (c.outline) { ctx.strokeStyle = '#000000'; ctx.lineWidth = px * 0.14; ctx.strokeText(l, x, y); }
      ctx.fillStyle = c.color; ctx.fillText(l, x, y);
    });
  }
  ctx.restore();
}
