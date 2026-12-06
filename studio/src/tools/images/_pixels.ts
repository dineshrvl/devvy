/** Pure pixel maths over RGBA byte arrays. No DOM, so everything here is unit-tested. */
export type Px = Uint8ClampedArray;
export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  let h = String(hex ?? '').trim().replace(/^#/, '');
  if (h.length === 3) h = h.replace(/./g, '$&$&');
  if (!/^[0-9a-f]{6}/i.test(h)) return [0, 0, 0];
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a || 1e-6), 0, 1); return t * t * (3 - 2 * t); };

function lut(fn: (v: number) => number): Uint8ClampedArray {
  const t = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) t[i] = fn(i);
  return t;
}
export function applyLut(d: Px, r: Uint8ClampedArray, g = r, b = r) {
  for (let i = 0; i < d.length; i += 4) { d[i] = r[d[i]]; d[i + 1] = g[d[i + 1]]; d[i + 2] = b[d[i + 2]]; }
}

/* ---------- colour ---------- */

export function grayscale(d: Px, amount = 1) {
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], y = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = r + (y - r) * amount; d[i + 1] = g + (y - g) * amount; d[i + 2] = b + (y - b) * amount;
  }
}

export function sepia(d: Px, amount = 1) {
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    d[i] = r + (0.393 * r + 0.769 * g + 0.189 * b - r) * amount;
    d[i + 1] = g + (0.349 * r + 0.686 * g + 0.168 * b - g) * amount;
    d[i + 2] = b + (0.272 * r + 0.534 * g + 0.131 * b - b) * amount;
  }
}

export function invert(d: Px) {
  for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; }
}

export function posterize(d: Px, levels: number) {
  const n = clamp(Math.round(levels), 2, 256);
  applyLut(d, lut((v) => Math.round(Math.round((v / 255) * (n - 1)) * (255 / (n - 1)))));
}

export function solarize(d: Px, threshold: number) {
  applyLut(d, lut((v) => (v >= threshold ? 255 - v : v)));
}

export function gamma(d: Px, g: number) {
  const inv = 1 / Math.max(0.01, g);
  applyLut(d, lut((v) => 255 * Math.pow(v / 255, inv)));
}

/** Otsu's method: the luma level that best separates dark from light pixels. */
export function otsu(d: Px): number {
  const hist = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] === 0) continue; hist[(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] + 0.5) | 0]++; total++; }
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, level = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; level = t; }
  }
  return level;
}

export function threshold(d: Px, level: number, dark: Rgb = [0, 0, 0], light: Rgb = [255, 255, 255]) {
  for (let i = 0; i < d.length; i += 4) {
    const c = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] > level ? light : dark;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
  }
}

/** Rotate hue by `deg` degrees (the same matrix CSS hue-rotate uses). */
export function hueShift(d: Px, deg: number) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const m0 = 0.213 + c * 0.787 - s * 0.213, m1 = 0.715 - c * 0.715 - s * 0.715, m2 = 0.072 - c * 0.072 + s * 0.928;
  const m3 = 0.213 - c * 0.213 + s * 0.143, m4 = 0.715 + c * 0.285 + s * 0.14, m5 = 0.072 - c * 0.072 - s * 0.283;
  const m6 = 0.213 - c * 0.213 - s * 0.787, m7 = 0.715 - c * 0.715 + s * 0.715, m8 = 0.072 + c * 0.928 + s * 0.072;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    d[i] = m0 * r + m1 * g + m2 * b; d[i + 1] = m3 * r + m4 * g + m5 * b; d[i + 2] = m6 * r + m7 * g + m8 * b;
  }
}

/** Tint by luminance: black stays black, white stays white, mid-greys take the colour. */
export function colorize(d: Px, color: Rgb, strength = 1) {
  const ramp = (c: number) => lut((y) => (y < 128 ? (c * y) / 128 : c + ((255 - c) * (y - 128)) / 127));
  const lr = ramp(color[0]), lg = ramp(color[1]), lb = ramp(color[2]);
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], y = (0.299 * r + 0.587 * g + 0.114 * b + 0.5) | 0;
    d[i] = r + (lr[y] - r) * strength; d[i + 1] = g + (lg[y] - g) * strength; d[i + 2] = b + (lb[y] - b) * strength;
  }
}

export function duotone(d: Px, dark: Rgb, light: Rgb, contrast = 0) {
  const k = 1 + contrast;
  const ramp = (a: number, b: number) => lut((y) => { const t = clamp(((y / 255 - 0.5) * k) + 0.5, 0, 1); return a + (b - a) * t; });
  const lr = ramp(dark[0], light[0]), lg = ramp(dark[1], light[1]), lb = ramp(dark[2], light[2]);
  for (let i = 0; i < d.length; i += 4) {
    const y = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] + 0.5) | 0;
    d[i] = lr[y]; d[i + 1] = lg[y]; d[i + 2] = lb[y];
  }
}

export interface Adjust {
  /** -100..100 */ brightness?: number; /** -100..100 */ contrast?: number; /** -100..100 */ saturation?: number;
  /** stops, -2..2 */ exposure?: number; /** -100 (cool) .. 100 (warm) */ temperature?: number;
}
/** Brightness, contrast, exposure and temperature through per-channel lookup tables, then saturation. */
export function adjust(d: Px, a: Adjust) {
  const gain = Math.pow(2, a.exposure ?? 0), add = ((a.brightness ?? 0) / 100) * 255 * 0.5;
  const c = clamp((a.contrast ?? 0) * 2.55, -254, 254), f = (259 * (c + 255)) / (255 * (259 - c));
  const t = (a.temperature ?? 0) / 100, sat = 1 + (a.saturation ?? 0) / 100;
  const chan = (mul: number) => lut((v) => f * (v * mul * gain + add - 128) + 128);
  const lr = chan(1 + 0.25 * t), lg = chan(1), lb = chan(1 - 0.25 * t);
  if (sat === 1) return applyLut(d, lr, lg, lb);
  for (let i = 0; i < d.length; i += 4) {
    const r = lr[d[i]], g = lg[d[i + 1]], b = lb[d[i + 2]], y = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = y + (r - y) * sat; d[i + 1] = y + (g - y) * sat; d[i + 2] = y + (b - y) * sat;
  }
}

/* ---------- colour vision ---------- */

const toLinear = new Float32Array(256);
for (let i = 0; i < 256; i++) { const v = i / 255; toLinear[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
const toSrgb = new Uint8ClampedArray(4097);
for (let i = 0; i <= 4096; i++) { const v = i / 4096; toSrgb[i] = 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) + 0.5; }

/** Dichromacy simulation matrices for linear RGB (Machado, Oliveira and Fernandes, 2009, full severity). */
export const CVD: Record<string, number[]> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  achromatopsia: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
};
/** Simulate a colour vision deficiency. `severity` 0..1 blends between normal vision and the full matrix. */
export function colorBlind(d: Px, type: string, severity = 1) {
  const full = CVD[type];
  if (!full) return;
  const id = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const m = full.map((v, i) => id[i] + (v - id[i]) * severity);
  for (let i = 0; i < d.length; i += 4) {
    const r = toLinear[d[i]], g = toLinear[d[i + 1]], b = toLinear[d[i + 2]];
    d[i] = toSrgb[(clamp(m[0] * r + m[1] * g + m[2] * b, 0, 1) * 4096) | 0];
    d[i + 1] = toSrgb[(clamp(m[3] * r + m[4] * g + m[5] * b, 0, 1) * 4096) | 0];
    d[i + 2] = toSrgb[(clamp(m[6] * r + m[7] * g + m[8] * b, 0, 1) * 4096) | 0];
  }
}

/* ---------- blur and convolution ---------- */

function boxRadii(sigma: number, n = 3): number[] {
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl--;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => ((i < m ? wl : wl + 2) - 1) / 2);
}
function boxLines(src: Float32Array, dst: Float32Array, lines: number, len: number, lineStep: number, step: number, r: number) {
  const inv = 1 / (2 * r + 1), last = len - 1;
  for (let l = 0; l < lines; l++) {
    const o = l * lineStep;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[o + (i < 0 ? 0 : i > last ? last : i) * step];
    for (let x = 0; x < len; x++) {
      dst[o + x * step] = sum * inv;
      const a = x + r + 1, b = x - r;
      sum += src[o + (a > last ? last : a) * step] - src[o + (b < 0 ? 0 : b) * step];
    }
  }
}
/** Gaussian blur of one float plane, approximated by three box passes. Edges are clamped. */
export function blurPlane(p: Float32Array, w: number, h: number, sigma: number) {
  if (!(sigma > 0.3)) return;
  const t = new Float32Array(p.length);
  for (const r of boxRadii(sigma)) {
    if (r < 1) continue;
    boxLines(p, t, h, w, w, 1, r);
    boxLines(t, p, w, h, 1, w, r);
  }
}
/** Gaussian blur of RGBA data in place. Colour is premultiplied by alpha so transparent edges do not darken. */
export function gaussianBlur(d: Px, w: number, h: number, sigma: number) {
  if (!(sigma > 0.3)) return;
  const n = w * h, plane = new Float32Array(n), alpha = new Float32Array(n);
  let opaque = true;
  for (let i = 0; i < n; i++) { alpha[i] = d[i * 4 + 3]; if (alpha[i] !== 255) opaque = false; }
  if (!opaque) blurPlane(alpha, w, h, sigma);
  for (let c = 0; c < 3; c++) {
    if (opaque) for (let i = 0; i < n; i++) plane[i] = d[i * 4 + c];
    else for (let i = 0; i < n; i++) plane[i] = (d[i * 4 + c] * d[i * 4 + 3]) / 255;
    blurPlane(plane, w, h, sigma);
    if (opaque) for (let i = 0; i < n; i++) d[i * 4 + c] = plane[i];
    else for (let i = 0; i < n; i++) d[i * 4 + c] = alpha[i] > 0.5 ? (plane[i] * 255) / alpha[i] : 0;
  }
  if (!opaque) for (let i = 0; i < n; i++) d[i * 4 + 3] = alpha[i];
}

/** 3x3 convolution on RGB with clamped edges. Alpha is kept. Returns a new array. */
export function convolve3(d: Px, w: number, h: number, k: ArrayLike<number>, bias = 0): Px {
  const out = new Uint8ClampedArray(d.length);
  const k0 = k[0], k1 = k[1], k2 = k[2], k3 = k[3], k4 = k[4], k5 = k[5], k6 = k[6], k7 = k[7], k8 = k[8];
  for (let y = 0; y < h; y++) {
    const r0 = (y > 0 ? y - 1 : 0) * w, r1 = y * w, r2 = (y < h - 1 ? y + 1 : y) * w;
    for (let x = 0; x < w; x++) {
      const xl = (x > 0 ? x - 1 : 0) * 4, xc = x * 4, xr = (x < w - 1 ? x + 1 : x) * 4;
      const a = r0 * 4, b = r1 * 4, c = r2 * 4, o = b + xc;
      for (let ch = 0; ch < 3; ch++) {
        out[o + ch] = bias
          + k0 * d[a + xl + ch] + k1 * d[a + xc + ch] + k2 * d[a + xr + ch]
          + k3 * d[b + xl + ch] + k4 * d[b + xc + ch] + k5 * d[b + xr + ch]
          + k6 * d[c + xl + ch] + k7 * d[c + xc + ch] + k8 * d[c + xr + ch];
      }
      out[o + 3] = d[o + 3];
    }
  }
  return out;
}

export const sharpenKernel = (amount: number) => [0, -amount, 0, -amount, 1 + 4 * amount, -amount, 0, -amount, 0];
/** Emboss kernel lit from one of eight directions (0 = light from the top left, clockwise in 45 degree steps). */
export function embossKernel(strength: number, direction = 0): number[] {
  const ring = [0, 1, 2, 5, 8, 7, 6, 3], base = [-2, -1, 0, 1, 2, 1, 0, -1];
  const k = new Array(9).fill(0);
  const shift = ((Math.round(direction) % 8) + 8) % 8;
  for (let i = 0; i < 8; i++) k[ring[(i + shift) % 8]] = base[i] * strength;
  return k;
}

const EDGE: Record<string, [number[], number[]]> = {
  sobel: [[-1, 0, 1, -2, 0, 2, -1, 0, 1], [-1, -2, -1, 0, 0, 0, 1, 2, 1]],
  prewitt: [[-1, 0, 1, -1, 0, 1, -1, 0, 1], [-1, -1, -1, 0, 0, 0, 1, 1, 1]],
  scharr: [[-3, 0, 3, -10, 0, 10, -3, 0, 3], [-3, -10, -3, 0, 0, 0, 3, 10, 3]],
};
/** Gradient-magnitude edge map (Sobel, Prewitt or Scharr) or the Laplacian. Writes a grey image in place. */
export function edges(d: Px, w: number, h: number, operator = 'sobel', gain = 1, invertOut = false) {
  const n = w * h, y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  const pair = EDGE[operator], norm = operator === 'scharr' ? 0.25 : 1;
  for (let py = 0; py < h; py++) {
    const r0 = (py > 0 ? py - 1 : 0) * w, r1 = py * w, r2 = (py < h - 1 ? py + 1 : py) * w;
    for (let px = 0; px < w; px++) {
      const xl = px > 0 ? px - 1 : 0, xr = px < w - 1 ? px + 1 : px;
      const a = y[r0 + xl], b = y[r0 + px], c = y[r0 + xr], e = y[r1 + xl], f = y[r1 + px], g = y[r1 + xr], i = y[r2 + xl], j = y[r2 + px], k = y[r2 + xr];
      let v: number;
      if (pair) {
        const [kx, ky] = pair;
        const gx = kx[0] * a + kx[2] * c + kx[3] * e + kx[5] * g + kx[6] * i + kx[8] * k;
        const gy = ky[0] * a + ky[1] * b + ky[2] * c + ky[6] * i + ky[7] * j + ky[8] * k;
        v = Math.sqrt(gx * gx + gy * gy) * norm;
      } else v = Math.abs(a + b + c + e + g + i + j + k - 8 * f);
      v *= gain;
      if (invertOut) v = 255 - v;
      const o = (r1 + px) * 4;
      d[o] = d[o + 1] = d[o + 2] = v;
    }
  }
}

/** Unsharp mask: adds back the difference between the image and a blurred copy. */
export function unsharp(d: Px, w: number, h: number, amount: number, sigma: number) {
  const soft = new Uint8ClampedArray(d);
  gaussianBlur(soft, w, h, sigma);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i] + (d[i] - soft[i]) * amount; d[i + 1] = d[i + 1] + (d[i + 1] - soft[i + 1]) * amount; d[i + 2] = d[i + 2] + (d[i + 2] - soft[i + 2]) * amount;
  }
}

/** Replace each block of `size` pixels by its average colour, inside an optional rectangle. */
export function pixelate(d: Px, w: number, h: number, size: number, x0 = 0, y0 = 0, rw = w, rh = h) {
  const s = Math.max(1, Math.round(size));
  if (s === 1) return;
  const x1 = Math.min(w, x0 + rw), y1 = Math.min(h, y0 + rh);
  x0 = Math.max(0, x0); y0 = Math.max(0, y0);
  for (let by = y0; by < y1; by += s) {
    const ey = Math.min(by + s, y1);
    for (let bx = x0; bx < x1; bx += s) {
      const ex = Math.min(bx + s, x1);
      let r = 0, g = 0, b = 0, a = 0;
      for (let y = by; y < ey; y++) for (let o = (y * w + bx) * 4, e = (y * w + ex) * 4; o < e; o += 4) { const al = d[o + 3]; r += d[o] * al; g += d[o + 1] * al; b += d[o + 2] * al; a += al; }
      const cnt = (ex - bx) * (ey - by);
      if (a) { r /= a; g /= a; b /= a; }
      a /= cnt;
      for (let y = by; y < ey; y++) for (let o = (y * w + bx) * 4, e = (y * w + ex) * 4; o < e; o += 4) { d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a; }
    }
  }
}

/** Small deterministic random generator so a preview does not flicker between runs. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function grain(d: Px, amount: number, mono = true, seed = 1) {
  const rnd = mulberry32(seed), k = amount * 2.55;
  // The sum of two uniform samples gives a triangular distribution, which looks closer to film than flat noise.
  for (let i = 0; i < d.length; i += 4) {
    if (mono) { const n = (rnd() + rnd() - 1) * k; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    else { d[i] += (rnd() + rnd() - 1) * k; d[i + 1] += (rnd() + rnd() - 1) * k; d[i + 2] += (rnd() + rnd() - 1) * k; }
  }
}

/** Blend towards `color` from `start` (fraction of the half-diagonal) out to the corners. */
export function vignette(d: Px, w: number, h: number, strength: number, start = 0.4, softness = 0.6, color: Rgb = [0, 0, 0]) {
  const cx = (w - 1) / 2, cy = (h - 1) / 2, maxD = Math.sqrt(cx * cx + cy * cy) || 1, end = start + Math.max(0.01, softness);
  const [cr, cg, cb] = color;
  for (let y = 0; y < h; y++) {
    const dy = y - cy;
    for (let x = 0; x < w; x++) {
      const dx = x - cx, t = Math.sqrt(dx * dx + dy * dy) / maxD;
      if (t <= start) continue;
      const f = strength * smooth(start, end, t), o = (y * w + x) * 4;
      d[o] += (cr - d[o]) * f; d[o + 1] += (cg - d[o + 1]) * f; d[o + 2] += (cb - d[o + 2]) * f;
    }
  }
}

/** Pencil sketch: grey image colour-dodged with a blurred negative of itself. */
export function sketch(d: Px, w: number, h: number, sigma: number, darkness = 1, keepColor = false) {
  const n = w * h, grey = new Float32Array(n), inv = new Float32Array(n);
  for (let i = 0; i < n; i++) { grey[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; inv[i] = 255 - grey[i]; }
  blurPlane(inv, w, h, sigma);
  for (let i = 0; i < n; i++) {
    let v = inv[i] >= 255 ? 255 : Math.min(255, (grey[i] * 255) / (255 - inv[i]));
    v = 255 * Math.pow(v / 255, darkness);
    const o = i * 4;
    // Coloured pencil: the sketch value carries the lightness, the original pixel adds back part of its chroma.
    if (keepColor) { const y = grey[i]; d[o] = v + (d[o] - y) * 0.6; d[o + 1] = v + (d[o + 1] - y) * 0.6; d[o + 2] = v + (d[o + 2] - y) * 0.6; }
    else d[o] = d[o + 1] = d[o + 2] = v;
  }
}

/* ---------- background removal ---------- */

/** Make pixels near `key` transparent. Distance is the largest channel difference; `softness` widens the ramp. */
export function removeColor(d: Px, key: Rgb, tolerance: number, softness: number): number {
  const [kr, kg, kb] = key, soft = Math.max(1, softness);
  let cleared = 0;
  for (let i = 0; i < d.length; i += 4) {
    const dist = Math.max(Math.abs(d[i] - kr), Math.abs(d[i + 1] - kg), Math.abs(d[i + 2] - kb));
    if (dist <= tolerance) { d[i + 3] = 0; cleared++; }
    else if (dist < tolerance + soft) {
      const a = (dist - tolerance) / soft;
      // Remove the key colour that was mixed into the edge pixel, so no pale fringe is left.
      d[i] = kr + (d[i] - kr) / a; d[i + 1] = kg + (d[i + 1] - kg) / a; d[i + 2] = kb + (d[i + 2] - kb) / a;
      d[i + 3] = d[i + 3] * a;
    }
  }
  return cleared;
}

/** Chroma key: compares only chroma (Cb, Cr), so shadows and highlights on the screen are keyed too. */
export function chromaKey(d: Px, key: Rgb, tolerance: number, softness: number, spill = true): number {
  const cb = (r: number, g: number, b: number) => -0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = (r: number, g: number, b: number) => 0.5 * r - 0.418688 * g - 0.081312 * b;
  const kcb = cb(...key), kcr = cr(...key), soft = Math.max(1, softness);
  const dom = key[1] >= key[0] && key[1] >= key[2] ? 1 : key[2] >= key[0] ? 2 : 0, o1 = (dom + 1) % 3, o2 = (dom + 2) % 3;
  let cleared = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const db = cb(r, g, b) - kcb, dr = cr(r, g, b) - kcr, dist = Math.sqrt(db * db + dr * dr);
    if (dist <= tolerance) { d[i + 3] = 0; cleared++; continue; }
    if (dist < tolerance + soft) d[i + 3] = d[i + 3] * ((dist - tolerance) / soft);
    if (spill) { const lim = Math.max(d[i + o1], d[i + o2]); if (d[i + dom] > lim) d[i + dom] = lim; }
  }
  return cleared;
}

/**
 * Background removal for plain backgrounds. The background colours are sampled from the four corners; a flood
 * fill then spreads inward from every border pixel that matches one of them, through neighbours that also match.
 * Matching areas that are enclosed by the subject are not reached, so they are kept.
 */
export function floodRemove(d: Px, w: number, h: number, tolerance: number, feather = 0): { removed: number; mask: Uint8Array } {
  const n = w * h, mask = new Uint8Array(n), stack = new Int32Array(n);
  const refs: number[] = [];
  for (const [cx, cy] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) {
    let r = 0, g = 0, b = 0, c = 0;
    for (let y = Math.max(0, cy - 2); y <= Math.min(h - 1, cy + 2); y++) for (let x = Math.max(0, cx - 2); x <= Math.min(w - 1, cx + 2); x++) { const o = (y * w + x) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; c++; }
    refs.push(r / c, g / c, b / c);
  }
  const tol2 = tolerance * tolerance * 3;
  const match = (p: number) => {
    const o = p * 4;
    if (d[o + 3] === 0) return true;
    for (let k = 0; k < 12; k += 3) {
      const dr = d[o] - refs[k], dg = d[o + 1] - refs[k + 1], db = d[o + 2] - refs[k + 2];
      if (dr * dr + dg * dg + db * db <= tol2) return true;
    }
    return false;
  };
  let top = 0;
  const seed = (p: number) => { if (!mask[p] && match(p)) { mask[p] = 1; stack[top++] = p; } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  let removed = 0;
  while (top) {
    const p = stack[--top], x = p % w;
    removed++;
    if (x > 0) seed(p - 1);
    if (x < w - 1) seed(p + 1);
    if (p >= w) seed(p - w);
    if (p < n - w) seed(p + w);
  }
  if (feather > 0.3) {
    const keep = new Float32Array(n);
    for (let i = 0; i < n; i++) keep[i] = mask[i] ? 0 : 1;
    blurPlane(keep, w, h, feather);
    // Only fade inward from the cut edge: a kept pixel is never made more opaque than the blurred mask allows,
    // and a removed pixel always stays fully transparent.
    for (let i = 0; i < n; i++) d[i * 4 + 3] = mask[i] ? 0 : d[i * 4 + 3] * clamp(keep[i] * 2 - 1, 0, 1);
  } else for (let i = 0; i < n; i++) if (mask[i]) d[i * 4 + 3] = 0;
  return { removed, mask };
}

/** Ink on paper to ink on transparent: alpha comes from how much darker a pixel is than the threshold. */
export function extractInk(d: Px, level: number, softness: number, ink?: Rgb) {
  const soft = Math.max(1, softness);
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const a = clamp((level - y) / soft, 0, 1);
    d[i + 3] = d[i + 3] * a;
    if (ink) { d[i] = ink[0]; d[i + 1] = ink[1]; d[i + 2] = ink[2]; }
  }
}

/** Bounding box of pixels with alpha above `min`, or null when the image is empty. */
export function alphaBounds(d: Px, w: number, h: number, min = 8): { x: number; y: number; w: number; h: number } | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > min) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Absolute per-channel difference of two same-sized images. Returns the share of pixels that differ. */
export function difference(a: Px, b: Px, out: Px, boost = 1, tolerance = 0): number {
  let changed = 0;
  for (let i = 0; i < out.length; i += 4) {
    const dr = Math.abs(a[i] - b[i]), dg = Math.abs(a[i + 1] - b[i + 1]), db = Math.abs(a[i + 2] - b[i + 2]);
    if (dr > tolerance || dg > tolerance || db > tolerance || Math.abs(a[i + 3] - b[i + 3]) > tolerance) changed++;
    out[i] = dr * boost; out[i + 1] = dg * boost; out[i + 2] = db * boost; out[i + 3] = 255;
  }
  return out.length ? changed / (out.length / 4) : 0;
}
