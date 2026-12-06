/** Palette quantisation with error-diffusion dithering, and the palette PNG built from it. No DOM: runs in a worker. */
import { encodeIndexedPng } from './_codecs';

/**
 * Map RGBA pixels onto a palette of [r, g, b, a] entries. `dither` (0..1) spreads each pixel's rounding error
 * onto its neighbours (Floyd-Steinberg, alternating direction per row), which hides banding in gradients.
 */
export function mapToPalette(d: Uint8ClampedArray, w: number, h: number, palette: number[][], dither = 0): Uint8Array {
  const n = palette.length, out = new Uint8Array(w * h);
  const pr = new Float32Array(n), pg = new Float32Array(n), pb = new Float32Array(n), pa = new Float32Array(n);
  let clear = -1;
  palette.forEach((c, i) => { pr[i] = c[0]; pg[i] = c[1]; pb[i] = c[2]; pa[i] = c[3] ?? 255; if (pa[i] === 0 && clear < 0) clear = i; });
  // Nearest-colour answers are cached per 5-5-5-4 bit bucket; photos reuse a few thousand buckets.
  const cache = new Int16Array(1 << 19).fill(-1);
  const nearest = (r: number, g: number, b: number, a: number): number => {
    const key = ((r >> 3) << 14) | ((g >> 3) << 9) | ((b >> 3) << 4) | (a >> 4);
    let best = cache[key];
    if (best >= 0) return best;
    let bd = Infinity;
    for (let i = 0; i < n; i++) {
      const da = a - pa[i], k = Math.min(a, pa[i]) / 255;
      // Colour matters less the more transparent the pixel is.
      const dist = da * da * 3 + k * ((r - pr[i]) ** 2 * 2 + (g - pg[i]) ** 2 * 4 + (b - pb[i]) ** 2);
      if (dist < bd) { bd = dist; best = i; }
    }
    cache[key] = best;
    return best;
  };
  const cl = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
  if (!(dither > 0)) {
    for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = d[p + 3] === 0 && clear >= 0 ? clear : nearest(d[p], d[p + 1], d[p + 2], d[p + 3]);
    return out;
  }
  let cur = new Float32Array((w + 2) * 4), next = new Float32Array((w + 2) * 4);
  for (let y = 0; y < h; y++) {
    const ltr = y % 2 === 0, dir = ltr ? 1 : -1;
    for (let k = 0; k < w; k++) {
      const x = ltr ? k : w - 1 - k, p = (y * w + x) * 4, e = (x + 1) * 4;
      if (d[p + 3] === 0 && clear >= 0) { out[y * w + x] = clear; continue; }
      const r = cl(d[p] + cur[e]), g = cl(d[p + 1] + cur[e + 1]), b = cl(d[p + 2] + cur[e + 2]), a = cl(d[p + 3] + cur[e + 3]);
      const i = nearest(r, g, b, a);
      out[y * w + x] = i;
      const er = (r - pr[i]) * dither, eg = (g - pg[i]) * dither, eb = (b - pb[i]) * dither, ea = (a - pa[i]) * dither;
      const f = e + dir * 4, bk = e - dir * 4;
      cur[f] += er * 0.4375; cur[f + 1] += eg * 0.4375; cur[f + 2] += eb * 0.4375; cur[f + 3] += ea * 0.4375;
      next[bk] += er * 0.1875; next[bk + 1] += eg * 0.1875; next[bk + 2] += eb * 0.1875; next[bk + 3] += ea * 0.1875;
      next[e] += er * 0.3125; next[e + 1] += eg * 0.3125; next[e + 2] += eb * 0.3125; next[e + 3] += ea * 0.3125;
      next[f] += er * 0.0625; next[f + 1] += eg * 0.0625; next[f + 2] += eb * 0.0625; next[f + 3] += ea * 0.0625;
    }
    const t = cur; cur = next; next = t; next.fill(0);
  }
  return out;
}

export interface QuantJob { data: Uint8ClampedArray; width: number; height: number; colors: number; dither: number }

/** Palette PNG bytes: quantise with gifenc, map with optional dithering, deflate with fflate at the highest level. */
export async function quantizePng(job: QuantJob): Promise<Uint8Array> {
  // @ts-ignore gifenc ships no type declarations
  const { quantize } = (await import('gifenc')) as any;
  const { zlibSync } = await import('fflate');
  const { data: d, width: w, height: h } = job;
  let alpha = false;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) { alpha = true; break; }
  const colors = Math.min(256, Math.max(2, Math.round(job.colors) || 256));
  const palette: number[][] = (quantize(d, colors, { format: alpha ? 'rgba4444' : 'rgb565', oneBitAlpha: false }) as number[][])
    .map((c) => [c[0], c[1], c[2], alpha ? c[3] ?? 255 : 255]);
  const index = mapToPalette(d, w, h, palette, Math.min(1, Math.max(0, job.dither)));
  return encodeIndexedPng(index, w, h, palette, (raw) => zlibSync(raw, { level: 9 }));
}
