/** Photo editor maths: the adjustment pipeline and crop-rectangle handling. Pure functions. */
import { adjust, applyLut, gaussianBlur, grain, unsharp, vignette } from './_pixels';

export interface Adj {
  brightness: number; contrast: number; saturation: number; exposure: number; temperature: number; blur: number; vignette: number;
  highlights: number; shadows: number; vibrance: number; tint: number; sharpen: number; clarity: number; grain: number;
}
export const NEUTRAL: Adj = { brightness: 0, contrast: 0, saturation: 0, exposure: 0, temperature: 0, blur: 0, vignette: 0, highlights: 0, shadows: 0, vibrance: 0, tint: 0, sharpen: 0, clarity: 0, grain: 0 };
export const isNeutral = (a: Adj) => (Object.keys(NEUTRAL) as (keyof Adj)[]).every((k) => !a[k]);

/** Levels and a tone curve. Points are [input, output] pairs in 0..255, sorted by input. */
export interface Tone { black: number; white: number; gamma: number; points: [number, number][] }
export const FLAT_TONE: Tone = { black: 0, white: 255, gamma: 1, points: [[0, 0], [255, 255]] };
export const isFlatTone = (t: Tone) => t.black === 0 && t.white === 255 && t.gamma === 1 && t.points.every(([x, y]) => x === y);

/**
 * Lookup table for a curve through the points, using monotone cubic interpolation (Fritsch-Carlson), so the curve
 * never overshoots between points the way a plain spline does.
 */
export function curveLut(points: [number, number][]): Uint8ClampedArray {
  const p = [...points].sort((a, b) => a[0] - b[0]).filter((q, i, all) => i === 0 || q[0] > all[i - 1][0]);
  const lut = new Uint8ClampedArray(256), n = p.length;
  if (n === 0) { for (let i = 0; i < 256; i++) lut[i] = i; return lut; }
  if (n === 1) return lut.fill(p[0][1]);
  const dx: number[] = [], slope: number[] = [], m: number[] = new Array(n);
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; slope[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  m[0] = slope[0]; m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / slope[i], b = m[i + 1] / slope[i], h = Math.hypot(a, b);
    if (h > 3) { m[i] = (3 * a * slope[i]) / h; m[i + 1] = (3 * b * slope[i]) / h; }
  }
  for (let x = 0, k = 0; x < 256; x++) {
    if (x <= p[0][0]) { lut[x] = p[0][1]; continue; }
    if (x >= p[n - 1][0]) { lut[x] = p[n - 1][1]; continue; }
    while (x > p[k + 1][0]) k++;
    const t = (x - p[k][0]) / dx[k], t2 = t * t, t3 = t2 * t;
    lut[x] = (2 * t3 - 3 * t2 + 1) * p[k][1] + (t3 - 2 * t2 + t) * dx[k] * m[k] + (-2 * t3 + 3 * t2) * p[k + 1][1] + (t3 - t2) * dx[k] * m[k + 1];
  }
  return lut;
}

/** One table for levels (black point, white point, midtone gamma) followed by the curve. */
export function toneLut(t: Tone): Uint8ClampedArray {
  const curve = curveLut(t.points), out = new Uint8ClampedArray(256), span = Math.max(1, t.white - t.black), g = 1 / Math.max(0.1, t.gamma);
  for (let i = 0; i < 256; i++) out[i] = curve[Math.round(255 * Math.pow(Math.min(1, Math.max(0, (i - t.black) / span)), g))];
  return out;
}

/** Black and white points that clip `clip` (a share, e.g. 0.005) of the pixels at each end, from a 256-bin histogram. */
export function autoLevels(hist: ArrayLike<number>, clip = 0.005): { black: number; white: number } {
  let total = 0;
  for (let i = 0; i < 256; i++) total += hist[i];
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 255; lo++) { acc += hist[lo]; if (acc > total * clip) break; }
  for (acc = 0; hi > 0; hi--) { acc += hist[hi]; if (acc > total * clip) break; }
  return hi - lo < 8 ? { black: 0, white: 255 } : { black: lo, white: hi };
}

/** Luminance histogram of RGBA data, reading every `step`-th pixel. */
export function histogram(d: Uint8ClampedArray, step = 1): Uint32Array {
  const h = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4 * step) h[(d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8]++;
  return h;
}

/**
 * Highlights and shadows (-100..100 each): brighten or darken only the light or the dark tones. Each pixel's
 * colour is scaled by how much its luminance should change, so hue and saturation hold.
 */
export function highlightsShadows(d: Uint8ClampedArray, highlights: number, shadows: number) {
  if (!highlights && !shadows) return;
  const ratio = new Float32Array(256), add = new Float32Array(256), hs = highlights / 100, ss = shadows / 100;
  for (let i = 0; i < 256; i++) {
    const y = i / 255, ws = Math.sqrt(y) * (1 - y) ** 3 * 4.2, wh = Math.sqrt(1 - y) * y ** 3 * 4.2;
    const ny = Math.min(1, Math.max(0, y + 0.5 * ss * ws + 0.5 * hs * wh));
    ratio[i] = i > 8 ? ny / y : 1; add[i] = i > 8 ? 0 : (ny - y) * 255;
  }
  for (let i = 0; i < d.length; i += 4) {
    const y = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8, k = ratio[y], a = add[y];
    d[i] = d[i] * k + a; d[i + 1] = d[i + 1] * k + a; d[i + 2] = d[i + 2] * k + a;
  }
}

/** Vibrance (-100..100) boosts muted colours more than vivid ones. Tint (-100 green .. 100 magenta). */
export function vibranceTint(d: Uint8ClampedArray, vibrance: number, tint: number) {
  if (!vibrance && !tint) return;
  const v = vibrance / 100, t = tint / 100, gr = 1 + 0.12 * t, gg = 1 - 0.18 * t;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * gr, g = d[i + 1] * gg, b = d[i + 2] * gr;
    if (v) {
      const max = Math.max(r, g, b), min = Math.min(r, g, b), sat = max > 0 ? (max - min) / max : 0;
      const k = 1 + v * (1 - sat) * (v > 0 ? 1 : 0.9), y = 0.299 * r + 0.587 * g + 0.114 * b;
      r = y + (r - y) * k; g = y + (g - y) * k; b = y + (b - y) * k;
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
}

/** Adjustment groups, in the order they are applied. Each can be switched off without losing its settings. */
export const GROUPS = ['light', 'color', 'tone', 'detail', 'effects'] as const;
export type GroupId = (typeof GROUPS)[number];
export const GROUP_KEYS: Record<Exclude<GroupId, 'tone'>, (keyof Adj)[]> = {
  light: ['exposure', 'brightness', 'contrast', 'highlights', 'shadows'], color: ['temperature', 'tint', 'saturation', 'vibrance'],
  detail: ['sharpen', 'clarity'], effects: ['blur', 'vignette', 'grain'],
};
/** The adjustments with switched-off groups set back to neutral. */
export function activeAdj(a: Adj, off: Partial<Record<GroupId, boolean>> = {}): Adj {
  const out = { ...NEUTRAL, ...a };
  for (const g of Object.keys(GROUP_KEYS) as (keyof typeof GROUP_KEYS)[]) if (off[g]) for (const k of GROUP_KEYS[g]) out[k] = 0;
  return out;
}

/**
 * Apply every adjustment to RGBA data in place. `scale` is preview size / full size, so that a radius given in
 * full-resolution pixels looks the same in a reduced preview. Order: light, colour, tone curve, detail, effects.
 * `onStep` is called after each adjustment that actually runs, for a progress bar.
 */
export function applyEdit(d: Uint8ClampedArray, w: number, h: number, adj: Adj, scale = 1, tone?: Tone | null, onStep?: (done: number, total: number) => void) {
  const a = { ...NEUTRAL, ...adj };
  const steps: (() => void)[] = [];
  if (a.brightness || a.contrast || a.exposure) steps.push(() => adjust(d, { brightness: a.brightness, contrast: a.contrast, exposure: (a.exposure / 100) * 2 }));
  if (a.highlights || a.shadows) steps.push(() => highlightsShadows(d, a.highlights, a.shadows));
  if (a.temperature || a.saturation) steps.push(() => adjust(d, { saturation: a.saturation, temperature: a.temperature }));
  if (a.vibrance || a.tint) steps.push(() => vibranceTint(d, a.vibrance, a.tint));
  if (tone && !isFlatTone(tone)) steps.push(() => applyLut(d, toneLut(tone)));
  if (a.clarity) steps.push(() => unsharp(d, w, h, (a.clarity / 100) * 0.6, Math.max(2, Math.max(w, h) / 60)));
  if (a.sharpen > 0) steps.push(() => unsharp(d, w, h, (a.sharpen / 100) * 2, Math.max(0.5, 1.2 * scale)));
  if (a.blur > 0) steps.push(() => gaussianBlur(d, w, h, (a.blur / 2) * scale));
  if (a.vignette > 0) steps.push(() => vignette(d, w, h, a.vignette / 100, 0.3, 0.75));
  if (a.grain > 0) steps.push(() => grain(d, a.grain * 0.6, true, 7));
  steps.forEach((run, i) => { run(); onStep?.(i + 1, steps.length); });
}

export interface Geo {
  /** Quarter turns clockwise, 0..3 */
  quarter: number; flipH: boolean; flipV: boolean;
  /** Degrees, -45..45. The picture is rotated and the empty corners are cropped away. */
  straighten: number;
  /** Crop as fractions (0..1) of the turned and straightened picture, or null. */
  crop: Box | null;
}
export const NO_GEO: Geo = { quarter: 0, flipH: false, flipV: false, straighten: 0, crop: null };

/** Size of the largest same-shaped rectangle left after rotating a w x h picture by `deg` and trimming the corners. */
export function straightenSize(w: number, h: number, deg: number): { w: number; h: number; zoom: number } {
  const a = Math.abs((deg * Math.PI) / 180), zoom = Math.cos(a) + Math.sin(a) * Math.max(w / h, h / w);
  return { w: Math.max(1, Math.floor(w / zoom)), h: Math.max(1, Math.floor(h / zoom)), zoom };
}

export interface Box { x: number; y: number; w: number; h: number }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Largest centred box (in 0..1 units) with pixel aspect `aspect` inside an image of w x h pixels, at `fill` of the limiting side. */
export function centredBox(w: number, h: number, aspect: number, fill = 0.9): Box {
  if (!(aspect > 0)) return { x: (1 - fill) / 2, y: (1 - fill) / 2, w: fill, h: fill };
  const norm = (aspect * h) / w;
  const bw = norm >= 1 ? fill : fill * norm, bh = norm >= 1 ? fill / norm : fill;
  return { x: (1 - bw) / 2, y: (1 - bh) / 2, w: bw, h: bh };
}

/**
 * Update a crop box while dragging. `mode` is "move", "new" or a corner ("nw", "ne", "sw", "se").
 * Points are in 0..1 units. `norm` is the required width/height ratio in those units (0 for free).
 */
export function dragBox(start: Box, mode: string, from: { x: number; y: number }, to: { x: number; y: number }, norm = 0): Box {
  const tx = clamp(to.x, 0, 1), ty = clamp(to.y, 0, 1);
  if (mode === 'move') return { ...start, x: clamp(start.x + to.x - from.x, 0, 1 - start.w), y: clamp(start.y + to.y - from.y, 0, 1 - start.h) };
  // The fixed corner is opposite the one being dragged; for a new box it is where the drag began.
  const ax = mode === 'new' ? clamp(from.x, 0, 1) : mode.includes('w') ? start.x + start.w : start.x;
  const ay = mode === 'new' ? clamp(from.y, 0, 1) : mode.includes('n') ? start.y + start.h : start.y;
  let w = Math.abs(tx - ax), h = Math.abs(ty - ay);
  const sx = tx < ax ? -1 : 1, sy = ty < ay ? -1 : 1;
  if (norm > 0) {
    if (w / norm > h) h = w / norm; else w = h * norm;
    const maxW = sx < 0 ? ax : 1 - ax, maxH = sy < 0 ? ay : 1 - ay, k = Math.min(1, maxW / (w || 1), maxH / (h || 1));
    w *= k; h *= k;
  }
  return { x: sx < 0 ? ax - w : ax, y: sy < 0 ? ay - h : ay, w, h };
}

/** Pixel rectangle for a normalised box, never empty and never outside the image. */
export function boxToPixels(b: Box, w: number, h: number): Box {
  const x = clamp(Math.round(b.x * w), 0, w - 1), y = clamp(Math.round(b.y * h), 0, h - 1);
  return { x, y, w: clamp(Math.round(b.w * w), 1, w - x), h: clamp(Math.round(b.h * h), 1, h - y) };
}
