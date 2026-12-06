/** Rectangle editing on an image, in image pixels: hit-testing handles and applying a drag. Pure functions. */
export interface Box { x: number; y: number; w: number; h: number }
export type Grip = 'move' | 'new' | 'rotate' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';
export interface Pt { x: number; y: number }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The grips a box offers. "sides" is left and right only (used for text, whose height follows its content). */
export function gripsOf(kind: 'all' | 'corners' | 'sides' | 'none' = 'all'): Grip[] {
  return kind === 'none' ? [] : kind === 'sides' ? ['e', 'w'] : kind === 'corners' ? ['nw', 'ne', 'sw', 'se'] : ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'];
}
/** Position of a grip as fractions of the box (0, 0.5 or 1). */
export const gripAt = (g: Grip): [number, number] => [g.includes('w') ? 0 : g.includes('e') ? 1 : 0.5, g.includes('n') ? 0 : g.includes('s') ? 1 : 0.5];

/** Undo a box's rotation for a point, so hit-testing can treat the box as upright. */
export function unrotate(p: Pt, b: Box, deg = 0): Pt {
  if (!deg) return p;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = (-deg * Math.PI) / 180, dx = p.x - cx, dy = p.y - cy;
  return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) };
}

/** Which part of the box is under the point: a grip (within `tol` pixels), the inside ("move"), or nothing. */
export function hitBox(b: Box, p: Pt, tol: number, grips: Grip[] = gripsOf(), deg = 0): Grip | null {
  const q = unrotate(p, b, deg);
  for (const g of grips) { const [fx, fy] = gripAt(g); if (Math.abs(q.x - (b.x + b.w * fx)) <= tol && Math.abs(q.y - (b.y + b.h * fy)) <= tol) return g; }
  return q.x >= b.x && q.x <= b.x + b.w && q.y >= b.y && q.y <= b.y + b.h ? 'move' : null;
}

/**
 * The box after dragging `grip` from `from` to `to` inside a W x H image. `aspect` (width / height, 0 for free)
 * is kept for every grip. The result never leaves the image and is never smaller than `min` on a side.
 */
export function dragBoxPx(start: Box, grip: Grip, from: Pt, to: Pt, W: number, H: number, aspect = 0, min = 1): Box {
  if (grip === 'move') return { ...start, x: clamp(start.x + to.x - from.x, 0, Math.max(0, W - start.w)), y: clamp(start.y + to.y - from.y, 0, Math.max(0, H - start.h)) };
  const tx = clamp(to.x, 0, W), ty = clamp(to.y, 0, H), right = start.x + start.w, bottom = start.y + start.h;
  if (grip === 'e' || grip === 'w') {
    let x = start.x, w = start.w;
    if (grip === 'e') w = clamp(tx - x, min, W - x); else { x = clamp(tx, 0, right - min); w = right - x; }
    if (!(aspect > 0)) return { x, y: start.y, w, h: start.h };
    const mid = start.y + start.h / 2, h = Math.min(w / aspect, 2 * Math.min(mid, H - mid));
    w = h * aspect;
    return { x: grip === 'w' ? right - w : x, y: mid - h / 2, w, h };
  }
  if (grip === 'n' || grip === 's') {
    let y = start.y, h = start.h;
    if (grip === 's') h = clamp(ty - y, min, H - y); else { y = clamp(ty, 0, bottom - min); h = bottom - y; }
    if (!(aspect > 0)) return { x: start.x, y, w: start.w, h };
    const mid = start.x + start.w / 2, w = Math.min(h * aspect, 2 * Math.min(mid, W - mid));
    h = w / aspect;
    return { x: mid - w / 2, y: grip === 'n' ? bottom - h : y, w, h };
  }
  // Corners keep the opposite corner fixed; a new box is anchored where the drag began.
  const ax = grip === 'new' ? clamp(from.x, 0, W) : grip.includes('w') ? right : start.x;
  const ay = grip === 'new' ? clamp(from.y, 0, H) : grip.includes('n') ? bottom : start.y;
  let w = Math.abs(tx - ax), h = Math.abs(ty - ay);
  const sx = tx < ax ? -1 : 1, sy = ty < ay ? -1 : 1;
  if (grip !== 'new') { w = Math.max(w, min); h = Math.max(h, min); }
  if (aspect > 0) {
    if (w / aspect > h) h = w / aspect; else w = h * aspect;
    const k = Math.min(1, (sx < 0 ? ax : W - ax) / (w || 1), (sy < 0 ? ay : H - ay) / (h || 1));
    w *= k; h *= k;
  }
  return { x: sx < 0 ? ax - w : ax, y: sy < 0 ? ay - h : ay, w, h };
}

/** Whole-pixel box inside the image, at least 1 x 1. */
export function snapBox(b: Box, W: number, H: number): Box {
  const x = clamp(Math.round(b.x), 0, Math.max(0, W - 1)), y = clamp(Math.round(b.y), 0, Math.max(0, H - 1));
  return { x, y, w: clamp(Math.round(b.w), 1, W - x), h: clamp(Math.round(b.h), 1, H - y) };
}

/** Reshape a box to an aspect ratio around its centre, as large as it was on its longer side, shrunk to fit the image. */
export function reshape(b: Box, aspect: number, W: number, H: number): Box {
  if (!(aspect > 0)) return b;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  let w = Math.max(b.w, b.h * aspect), h = w / aspect;
  const k = Math.min(1, W / w, H / h); w *= k; h *= k;
  return { x: clamp(cx - w / 2, 0, W - w), y: clamp(cy - h / 2, 0, H - h), w, h };
}

/** The largest box of an aspect ratio that fits the image, centred, scaled by `fill` (0..1). */
export function centred(W: number, H: number, aspect = 0, fill = 1): Box {
  let w = W, h = H;
  if (aspect > 0) { if (W / H > aspect) w = H * aspect; else h = W / aspect; }
  w *= fill; h *= fill;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/** Change one field of a box typed in a number field, keeping it inside the image (and on its aspect ratio). */
export function editBox(b: Box, field: keyof Box, value: number, W: number, H: number, aspect = 0): Box {
  const v = isFinite(value) ? value : 0;
  let n = { ...b };
  if (field === 'x') n.x = clamp(v, 0, Math.max(0, W - b.w));
  else if (field === 'y') n.y = clamp(v, 0, Math.max(0, H - b.h));
  else if (field === 'w') { n.w = clamp(v, 1, W - b.x); if (aspect > 0) { n.h = n.w / aspect; if (n.y + n.h > H) { n.h = H - n.y; n.w = n.h * aspect; } } }
  else { n.h = clamp(v, 1, H - b.y); if (aspect > 0) { n.w = n.h * aspect; if (n.x + n.w > W) { n.w = W - n.x; n.h = n.w / aspect; } } }
  return n;
}

/** Where a rotate handle sits: `offset` pixels above the middle of the box's top edge, turned with the box. */
export function rotateHandle(b: Box, deg = 0, offset = 0): Pt {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = (deg * Math.PI) / 180, r = b.h / 2 + offset;
  return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
}

/**
 * The rotation (degrees clockwise, -180..180) that points a box's top towards `p`, which is what dragging a rotate
 * handle means. With `snap` the result is rounded to that many degrees; without it, it still settles on a multiple
 * of 90 when within 3 degrees, so a box is easy to set level again.
 */
export function angleAt(b: Box, p: Pt, snap = 0): number {
  const deg = (Math.atan2(p.x - (b.x + b.w / 2), -(p.y - (b.y + b.h / 2))) * 180) / Math.PI;
  let out = snap > 0 ? Math.round(deg / snap) * snap : Math.round(deg * 10) / 10;
  if (!(snap > 0)) { const near = Math.round(out / 90) * 90; if (Math.abs(out - near) <= 3) out = near; }
  if (out <= -180) out += 360;
  return out === 0 ? 0 : out;
}

/** A box grown by `by` pixels on every side (used to make thin shapes easier to click). */
export const grow = (b: Box, by: number): Box => ({ x: b.x - by, y: b.y - by, w: b.w + by * 2, h: b.h + by * 2 });
