/**
 * A drawing surface that exists on the main thread (a canvas element) and in a Web Worker (an OffscreenCanvas),
 * so the same geometry code runs in both places.
 */
export type Surface = HTMLCanvasElement | OffscreenCanvas;
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Drawable = Surface | ImageBitmap;
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

export const hasOffscreen = () => typeof OffscreenCanvas !== 'undefined';

export function surface(w: number, h: number): { canvas: Surface; ctx: Ctx } {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  let canvas: Surface;
  if (typeof document !== 'undefined') { canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; }
  else if (hasOffscreen()) canvas = new OffscreenCanvas(w, h);
  else throw new Error('This device has no canvas outside the page, so the work is done on the page instead.');
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as Ctx | null;
  if (!ctx) throw new Error('A drawing surface of this size could not be made. The image may be too large for this device.');
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

export const ctxOf = (c: Surface): Ctx => c.getContext('2d', { willReadFrequently: true }) as Ctx;
export function pixelsOf(c: Surface): Pixels {
  const img = ctxOf(c).getImageData(0, 0, c.width, c.height);
  return { data: img.data, width: c.width, height: c.height };
}
export function fromPixels(p: Pixels): Surface {
  const s = surface(p.width, p.height);
  s.ctx.putImageData(new ImageData(p.data as any, p.width, p.height), 0, 0);
  return s.canvas;
}
export function fromDrawable(d: Drawable): Surface {
  const s = surface(d.width, d.height);
  s.ctx.drawImage(d, 0, 0);
  return s.canvas;
}

/** Downscale in halving steps so every source pixel contributes; a single large step would skip pixels. */
export function scaleSmooth(src: Drawable, tw: number, th: number, smooth = true): Surface {
  tw = Math.max(1, Math.round(tw)); th = Math.max(1, Math.round(th));
  let cur: Drawable = src, cw = src.width, ch = src.height;
  if (smooth) {
    while (cw / 2 >= tw && ch / 2 >= th) {
      const nw = Math.max(tw, Math.ceil(cw / 2)), nh = Math.max(th, Math.ceil(ch / 2)), step = surface(nw, nh);
      step.ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
      cur = step.canvas; cw = nw; ch = nh;
    }
  }
  const out = surface(tw, th);
  out.ctx.imageSmoothingEnabled = smooth;
  out.ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, tw, th);
  return out.canvas;
}

/** Quarter turns clockwise and mirrors. */
export function turned(src: Drawable, quarter: number, flipH = false, flipV = false): Surface {
  const q = ((Math.round(quarter) % 4) + 4) % 4, swap = q % 2 !== 0, { canvas, ctx } = surface(swap ? src.height : src.width, swap ? src.width : src.height);
  ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate((q * Math.PI) / 2); ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return canvas;
}

export function cropped(src: Drawable, x: number, y: number, w: number, h: number): Surface {
  const o = surface(w, h);
  o.ctx.drawImage(src, x, y, w, h, 0, 0, w, h);
  return o.canvas;
}

/** Encode with the browser's own encoder. The fallback when a bundled codec cannot be loaded. */
export async function surfaceBlob(c: Surface, mime: string, quality?: number): Promise<Blob> {
  const check = (b: Blob | null): Blob => {
    if (!b) throw new Error('The image could not be encoded.');
    if (mime !== 'image/png' && b.type !== mime) throw new Error(`This device cannot encode ${mime.replace('image/', '').toUpperCase()}.`);
    return b;
  };
  if ('convertToBlob' in c) return check(await c.convertToBlob({ type: mime, quality }));
  return new Promise((resolve, reject) => (c as HTMLCanvasElement).toBlob((b) => { try { resolve(check(b)); } catch (e) { reject(e); } }, mime, quality));
}
