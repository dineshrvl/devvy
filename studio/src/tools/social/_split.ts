/**
 * Instagram profile grids and panorama carousels: where each tile or slide comes from in the picture,
 * its size, and the order to post it in. Plain maths; the canvas work is in _splitRun.ts.
 */

export interface Rect { x: number; y: number; w: number; h: number }

/** Tile and slide shapes Instagram accepts, as width × height at 1080 px wide. */
export const SHAPES: Record<string, { w: number; h: number; label: string }> = {
  '3:4': { w: 1080, h: 1440, label: 'Portrait 3:4 (1080 × 1440)' },
  '4:5': { w: 1080, h: 1350, label: 'Portrait 4:5 (1080 × 1350)' },
  '1:1': { w: 1080, h: 1080, label: 'Square 1:1 (1080 × 1080)' },
};
export const shapeOf = (id: unknown) => SHAPES[String(id)] ?? SHAPES['3:4'];

/**
 * The part of a w × h picture that has the target aspect ratio (width / height), cropped around a point:
 * posX and posY run from 0 (keep the left or top edge) to 100 (keep the right or bottom edge).
 */
export function cropToAspect(w: number, h: number, aspect: number, posX = 50, posY = 50): Rect {
  if (!(w > 0 && h > 0 && aspect > 0)) return { x: 0, y: 0, w: Math.max(0, w), h: Math.max(0, h) };
  let cw = w, ch = w / aspect;
  if (ch > h) { ch = h; cw = h * aspect; }
  const k = (v: number) => Math.min(100, Math.max(0, v)) / 100;
  return { x: (w - cw) * k(posX), y: (h - ch) * k(posY), w: cw, h: ch };
}

export interface Tile {
  /** 1-based row and column from the top left, as they appear on the profile. */
  row: number; col: number;
  /** Where the tile is cut from, in the cropped and scaled picture of size total.w × total.h. */
  rect: Rect;
  /** 1 is posted first. */
  order: number;
  filename: string;
}
export interface Plan { total: { w: number; h: number }; tiles: Tile[] }

const pad = (n: number, width: number) => String(n).padStart(width, '0');

/**
 * A profile grid of `rows` rows of three. Instagram shows the newest post first, at the top left, so the
 * tile at the bottom right is posted first and the top-left one last. File names start with the posting
 * order, so sorting by name gives the order to post them in.
 */
export function gridPlan(rows: number, shape: { w: number; h: number }, cols = 3, base = 'grid', ext = 'jpg'): Plan {
  const R = Math.max(1, Math.min(10, Math.round(rows) || 1)), C = Math.max(1, Math.min(10, Math.round(cols) || 3));
  const n = R * C, width = String(n).length < 2 ? 2 : String(n).length;
  const tiles: Tile[] = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const order = n - (r * C + c);
    tiles.push({ row: r + 1, col: c + 1, rect: { x: c * shape.w, y: r * shape.h, w: shape.w, h: shape.h }, order,
      filename: `${base}-${pad(order, width)}-of-${pad(n, width)}-row${r + 1}-col${c + 1}.${ext}` });
  }
  return { total: { w: C * shape.w, h: R * shape.h }, tiles };
}

/** How many slides a panorama of the given aspect ratio fills without stretching: 2 to 20. */
export const autoSlides = (srcAspect: number, slide: { w: number; h: number }) =>
  Math.max(2, Math.min(20, Math.round(srcAspect / (slide.w / slide.h)) || 2));

/** A seamless carousel: the picture cut left to right into `slides` slides, posted in that order. */
export function carouselPlan(slides: number, shape: { w: number; h: number }, base = 'carousel', ext = 'jpg'): Plan {
  const n = Math.max(2, Math.min(20, Math.round(slides) || 2)), width = Math.max(2, String(n).length);
  const tiles: Tile[] = Array.from({ length: n }, (_, i) => ({ row: 1, col: i + 1, order: i + 1, rect: { x: i * shape.w, y: 0, w: shape.w, h: shape.h },
    filename: `${base}-${pad(i + 1, width)}-of-${pad(n, width)}.${ext}` }));
  return { total: { w: n * shape.w, h: shape.h }, tiles };
}

/**
 * What the profile grid shows of a tile: since 2025 Instagram's grid shows every post as a 3:4 crop from
 * its centre. A 3:4 tile is shown whole; a square or 4:5 tile loses its left and right edges.
 */
export function gridCrop(shape: { w: number; h: number }): Rect {
  return cropToAspect(shape.w, shape.h, 3 / 4);
}
/** The share of each tile's width hidden on the profile grid (0 for 3:4 tiles). */
export const hiddenShare = (shape: { w: number; h: number }) => 1 - gridCrop(shape).w / shape.w;
