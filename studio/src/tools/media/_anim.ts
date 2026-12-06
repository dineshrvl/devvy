/** Building animations on this device: palette mapping with dithering for GIF, and an animated-WebP file writer. Pure. */

export type Dither = 'none' | 'bayer' | 'floyd_steinberg' | 'sierra2_4a' | 'sierra2';
export type Rgb = [number, number, number] | number[];

/** The 8x8 ordered-dither matrix, values 0..63. */
const BAYER8 = (() => {
  const m = new Uint8Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    let v = 0;
    for (let bit = 0; bit < 3; bit++) { const xb = (x >> bit) & 1, yb = (y >> bit) & 1; v = (v << 2) | ((xb ^ yb) << 1) | yb; }
    m[y * 8 + x] = v;
  }
  return m;
})();

/** Nearest palette entry for a colour, remembered per 15-bit colour so a frame costs one lookup per pixel. */
export function paletteMapper(palette: Rgb[]): (r: number, g: number, b: number) => number {
  const cache = new Int16Array(32768).fill(-1);
  return (r, g, b) => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let hit = cache[key];
    if (hit < 0) {
      let best = Infinity;
      for (let i = 0; i < palette.length; i++) {
        const p = palette[i], dr = r - p[0], dg = g - p[1], db = b - p[2];
        const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;      // weighted towards green, where the eye is most sensitive
        if (d < best) { best = d; hit = i; }
      }
      cache[key] = hit;
    }
    return hit;
  };
}

const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * Turn RGBA pixels into palette indexes. `bayerScale` (0 to 5) follows ffmpeg: lower shows a stronger pattern with less
 * banding. Error diffusion (Floyd-Steinberg, Sierra) spreads each pixel's rounding error over its neighbours.
 */
export function mapFrame(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, palette: Rgb[], dither: Dither = 'none', bayerScale = 2): Uint8Array {
  const out = new Uint8Array(width * height), near = paletteMapper(palette);
  if (dither === 'none') {
    for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = near(rgba[p], rgba[p + 1], rgba[p + 2]);
    return out;
  }
  if (dither === 'bayer') {
    const scale = Math.min(5, Math.max(0, Math.round(bayerScale))), delta = 1 << (5 - scale);
    for (let y = 0, i = 0, p = 0; y < height; y++) for (let x = 0; x < width; x++, i++, p += 4) {
      const d = (BAYER8[(y & 7) * 8 + (x & 7)] >> scale) - delta;
      out[i] = near(clamp8(rgba[p] + d), clamp8(rgba[p + 1] + d), clamp8(rgba[p + 2] + d));
    }
    return out;
  }
  // Error diffusion, one row of carried error at a time.
  const kernel: [number, number, number][] = dither === 'floyd_steinberg' ? [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]]
    : dither === 'sierra2' ? [[1, 0, 4 / 16], [2, 0, 3 / 16], [-2, 1, 1 / 16], [-1, 1, 2 / 16], [0, 1, 3 / 16], [1, 1, 2 / 16], [2, 1, 1 / 16]]
    : [[1, 0, 2 / 4], [-1, 1, 1 / 4], [0, 1, 1 / 4]];
  let cur = new Float32Array((width + 4) * 3), next = new Float32Array((width + 4) * 3);
  for (let y = 0, i = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++, p += 4) {
      const e = (x + 2) * 3;
      const r = clamp8(rgba[p] + cur[e]), g = clamp8(rgba[p + 1] + cur[e + 1]), b = clamp8(rgba[p + 2] + cur[e + 2]);
      const k = near(Math.round(r), Math.round(g), Math.round(b)), c = palette[k];
      out[i] = k;
      const er = r - c[0], eg = g - c[1], eb = b - c[2];
      for (const [dx, dy, wgt] of kernel) {
        const row = dy ? next : cur, at = (x + dx + 2) * 3;
        row[at] += er * wgt; row[at + 1] += eg * wgt; row[at + 2] += eb * wgt;
      }
    }
    const t = cur; cur = next; next = t; next.fill(0);
  }
  return out;
}

/** Collect an even sample of pixels from many frames into one buffer, for building a palette shared by the whole animation. */
export function samplePixels(frames: (Uint8ClampedArray | Uint8Array)[], maxPixels = 600_000): Uint8Array {
  const total = frames.reduce((n, f) => n + f.length / 4, 0);
  const step = Math.max(1, Math.ceil(total / maxPixels));
  const out = new Uint8Array(Math.ceil(total / step) * 4);
  let at = 0, seen = 0;
  for (const f of frames) for (let p = 0; p < f.length; p += 4, seen++) {
    if (seen % step) continue;
    out[at++] = f[p]; out[at++] = f[p + 1]; out[at++] = f[p + 2]; out[at++] = 255;
  }
  return out.subarray(0, at);
}

/** The loop setting gifenc expects from "times to play" (0 = forever). */
export const gifRepeat = (plays: number) => (plays <= 0 ? 0 : plays === 1 ? -1 : plays - 1);
/** GIF delays are whole hundredths of a second; spread the rounding so the animation keeps its overall length. */
export function gifDelays(count: number, fps: number): number[] {
  const out: number[] = [];
  let owed = 0;
  for (let i = 0; i < count; i++) { const exact = 100 / fps + owed, cs = Math.max(2, Math.round(exact)); owed = exact - cs; out.push(cs * 10); }
  return out;
}

// ---------------------------------------------------------------- animated WebP

const u24 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255];
const u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
const tag = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
const fourcc = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** The picture data of a still WebP (as a canvas encodes it): its VP8 or VP8L chunk, with the alpha chunk when there is one. */
export function webpFrameData(bytes: Uint8Array): { data: Uint8Array; alpha: boolean } {
  if (bytes.length < 20 || tag(bytes, 0) !== 'RIFF' || tag(bytes, 8) !== 'WEBP') throw new Error('The browser did not produce a WebP image.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const keep: Uint8Array[] = [];
  let alpha = false;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = tag(bytes, at), size = v.getUint32(at + 4, true), end = Math.min(bytes.length, at + 8 + size + (size & 1));
    if (id === 'ALPH') { alpha = true; keep.push(bytes.subarray(at, end)); }
    else if (id === 'VP8 ') keep.push(bytes.subarray(at, end));
    else if (id === 'VP8L') { keep.push(bytes.subarray(at, end)); if (size >= 5 && (bytes[at + 8 + 4] >> 4) & 1) alpha = true; }
    at = end;
  }
  if (!keep.some((k) => tag(k, 0) !== 'ALPH')) throw new Error('The WebP image holds no picture data.');
  const data = new Uint8Array(keep.reduce((n, k) => n + k.length + (k.length & 1), 0));
  let at = 0;
  for (const k of keep) { data.set(k, at); at += k.length + (k.length & 1); }
  return { data, alpha };
}

/** Join still WebP frames into one animated WebP. `plays` is how many times it runs (0 = forever). */
export function muxAnimatedWebp(frames: { webp: Uint8Array; delayMs: number }[], width: number, height: number, plays = 0): Uint8Array {
  if (!frames.length) throw new Error('There are no frames to put in the animation.');
  if (width > 16384 || height > 16384) throw new Error('WebP animations are limited to 16,384 pixels a side.');
  const parts = frames.map((f) => ({ ...webpFrameData(f.webp), delay: Math.min(0xffffff, Math.max(1, Math.round(f.delayMs))) }));
  const anyAlpha = parts.some((p) => p.alpha);
  const chunks: Uint8Array[] = [];
  const push = (id: string, body: number[] | Uint8Array) => {
    chunks.push(Uint8Array.from([...fourcc(id), ...u32(body.length)]), body instanceof Uint8Array ? body : Uint8Array.from(body));
    if (body.length & 1) chunks.push(Uint8Array.of(0));
  };
  push('VP8X', [0x02 | (anyAlpha ? 0x10 : 0), 0, 0, 0, ...u24(width - 1), ...u24(height - 1)]);
  push('ANIM', [0, 0, 0, 0, plays & 255, (plays >> 8) & 255]);
  for (const p of parts) {
    const body = new Uint8Array(16 + p.data.length);
    // Offset 0,0; full canvas size; duration; flags: do not blend with the frame before (each frame is a whole picture).
    body.set([...u24(0), ...u24(0), ...u24(width - 1), ...u24(height - 1), ...u24(p.delay), 0x02], 0);
    body.set(p.data, 16);
    push('ANMF', body);
  }
  const size = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(12 + size);
  out.set([...fourcc('RIFF'), ...u32(4 + size), ...fourcc('WEBP')], 0);
  let at = 12;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** Read back the frame count, size and loop setting of an animated WebP (used to check what was written). */
export function webpAnimInfo(bytes: Uint8Array): { frames: number; width: number; height: number; plays: number; durationMs: number } | null {
  if (bytes.length < 30 || tag(bytes, 0) !== 'RIFF' || tag(bytes, 8) !== 'WEBP' || tag(bytes, 12) !== 'VP8X') return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const r24 = (at: number) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
  const out = { frames: 0, width: r24(24) + 1, height: r24(27) + 1, plays: 0, durationMs: 0 };
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = tag(bytes, at), size = v.getUint32(at + 4, true);
    if (id === 'ANIM') out.plays = v.getUint16(at + 12, true);
    if (id === 'ANMF') { out.frames++; out.durationMs += r24(at + 20); }
    at += 8 + size + (size & 1);
  }
  return out;
}
