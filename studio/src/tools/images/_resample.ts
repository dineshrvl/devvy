/** Image resampling with a choice of filter, done in two separable passes on premultiplied colour. Pure functions. */
export type Filter = 'nearest' | 'box' | 'bilinear' | 'bicubic' | 'lanczos';
export const FILTERS: { value: Filter; label: string }[] = [
  { value: 'lanczos', label: 'Lanczos (sharpest, best for photos)' }, { value: 'bicubic', label: 'Bicubic (smooth)' },
  { value: 'bilinear', label: 'Bilinear (soft)' }, { value: 'box', label: 'Box (area average)' }, { value: 'nearest', label: 'Nearest (hard pixels)' },
];

const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
const KERNELS: Record<Exclude<Filter, 'nearest'>, { support: number; fn: (x: number) => number }> = {
  box: { support: 0.5, fn: (x) => (x > -0.5 && x <= 0.5 ? 1 : 0) },
  bilinear: { support: 1, fn: (x) => { x = Math.abs(x); return x < 1 ? 1 - x : 0; } },
  bicubic: { support: 2, fn: (x) => { x = Math.abs(x); const a = -0.5; return x < 1 ? ((a + 2) * x - (a + 3)) * x * x + 1 : x < 2 ? (((x - 5) * x + 8) * x - 4) * a : 0; } },
  lanczos: { support: 3, fn: (x) => (x > -3 && x < 3 ? sinc(x) * sinc(x / 3) : 0) },
};

/** For each output position: the first source index and the normalised weights of the source samples it reads. */
export function weights(src: number, dst: number, filter: Exclude<Filter, 'nearest'>): { start: Int32Array; size: number; w: Float32Array } {
  const k = KERNELS[filter], scale = src / dst, fs = Math.max(1, scale), support = k.support * fs;
  const size = Math.ceil(support) * 2 + 1, start = new Int32Array(dst), w = new Float32Array(dst * size);
  for (let i = 0; i < dst; i++) {
    const centre = (i + 0.5) * scale, lo = Math.max(0, Math.floor(centre - support)), hi = Math.min(src, Math.ceil(centre + support));
    let sum = 0;
    for (let x = lo; x < hi && x - lo < size; x++) { const v = k.fn((x + 0.5 - centre) / fs); w[i * size + x - lo] = v; sum += v; }
    if (sum === 0) { w[i * size + Math.min(size - 1, Math.max(0, Math.floor(centre) - lo))] = 1; sum = 1; }
    for (let j = 0; j < size; j++) w[i * size + j] /= sum;
    start[i] = lo;
  }
  return { start, size, w };
}

/** Resize RGBA data from sw x sh to dw x dh. */
export function resample(src: Uint8ClampedArray, sw: number, sh: number, dw: number, dh: number, filter: Filter = 'lanczos'): Uint8ClampedArray {
  dw = Math.max(1, Math.round(dw)); dh = Math.max(1, Math.round(dh));
  const out = new Uint8ClampedArray(dw * dh * 4);
  if (filter === 'nearest') {
    for (let y = 0; y < dh; y++) {
      const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / dh));
      for (let x = 0; x < dw; x++) { const s = (sy * sw + Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / dw))) * 4, o = (y * dw + x) * 4; out[o] = src[s]; out[o + 1] = src[s + 1]; out[o + 2] = src[s + 2]; out[o + 3] = src[s + 3]; }
    }
    return out;
  }
  const hx = weights(sw, dw, filter), vy = weights(sh, dh, filter);
  // Horizontal pass into floats, colour premultiplied by alpha so transparent pixels do not bleed their colour.
  const mid = new Float32Array(dw * sh * 4);
  for (let y = 0; y < sh; y++) for (let x = 0; x < dw; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    const base = x * hx.size, s0 = (y * sw + hx.start[x]) * 4;
    for (let j = 0; j < hx.size; j++) {
      const wt = hx.w[base + j];
      if (wt === 0) continue;
      const s = s0 + j * 4, al = src[s + 3] * wt;
      r += src[s] * al; g += src[s + 1] * al; b += src[s + 2] * al; a += al;
    }
    const o = (y * dw + x) * 4; mid[o] = r; mid[o + 1] = g; mid[o + 2] = b; mid[o + 3] = a;
  }
  for (let y = 0; y < dh; y++) {
    const base = y * vy.size, y0 = vy.start[y];
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < vy.size; j++) {
        const wt = vy.w[base + j];
        if (wt === 0) continue;
        const s = ((y0 + j) * dw + x) * 4;
        r += mid[s] * wt; g += mid[s + 1] * wt; b += mid[s + 2] * wt; a += mid[s + 3] * wt;
      }
      const o = (y * dw + x) * 4;
      if (a > 0.5) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; out[o + 3] = a; } // a clamped array rounds to nearest
    }
  }
  return out;
}
