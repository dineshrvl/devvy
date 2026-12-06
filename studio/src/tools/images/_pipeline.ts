/**
 * The heavy image work, written once: decode, geometry, photo adjustments and encoding. It uses no DOM beyond a
 * drawing surface, so the worker runs it off the main thread and the page runs the very same code as a fallback.
 */
import { relativeCrop } from './_batch';
import type { Box } from './_boxes';
import { isJpeg, isPng, isWebp } from './_codecs';
import { fitColors, fitQuality } from './_fit';
import { embedIcc, ICC_TARGETS, isAvif, isJxl } from './_icc';
import { limitSize } from './_geometry';
import { applyGeo, renderPhoto, type PhotoEdit } from './_photoRender';
import { hexToRgb } from './_pixels';
import { planResize, type ResizeOpts } from './_plan';
import { resample, type Filter } from './_resample';
import { cropped, fromDrawable, fromPixels, pixelsOf, scaleSmooth, surface, surfaceBlob, turned, type Drawable, type Pixels, type Surface } from './_surface';
import { CANVAS_ENCODER, ENCODER, MIME, WASM_TARGETS } from './_targets';
import * as wasm from './_wasm';

export type Effort = 'fast' | 'balanced' | 'small';
export interface EncodeSpec {
  /** jpg, webp, avif, jxl, png (lossless) or png8 (palette) */
  target: string;
  /** 1..100 for the lossy formats */
  quality?: number;
  /** Fill behind transparent pixels for JPG */
  bg?: string;
  /** MozJPEG */
  progressive?: boolean; chroma?: string; trellis?: boolean;
  /** WebP: lossy, near or lossless; `near` 0..100 */
  webpMode?: string; near?: number;
  /** AVIF and JPEG XL */
  lossless?: boolean;
  /** WebP, AVIF and JPEG XL: how long the encoder may search */
  effort?: Effort;
  /** OxiPNG level 1..6 */
  pngLevel?: number; interlace?: boolean;
  /** Palette PNG: 2..256 colours, dithering 0..1 */
  colors?: number; dither?: number;
  /** Find the best quality (or most colours) that stays under this size. 0 is off. */
  targetBytes?: number;
  /** Skip the slow optimisers (clipboard copies, previews). */
  fast?: boolean;
  /** A colour profile to store in the result (JPG, PNG and WebP only). */
  icc?: Uint8Array | null;
}
export interface Encoded { bytes: Uint8Array; mime: string; target: string; encoder: string; quality?: number; colors?: number; fits?: boolean; fallback?: boolean }

export { CANVAS_ENCODER, ENCODER, MIME, WASM_TARGETS } from './_targets';
const EFFORT: Record<string, Record<Effort, number>> = { webp: { fast: 2, balanced: 4, small: 6 }, avif: { fast: 2, balanced: 4, small: 6 }, jxl: { fast: 3, balanced: 7, small: 9 } };

export type Progress = (stage: string, done: number) => void;
export type Cancelled = () => boolean;
const stop = (c?: Cancelled) => { if (c?.()) throw new DOMException('Stopped', 'AbortError'); };

/** Composite onto a solid colour. Returns the input when nothing is see-through. */
export function flattenPixels(p: Pixels, bg = '#ffffff'): Pixels {
  const d = p.data;
  let clear = false;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) { clear = true; break; }
  if (!clear) return p;
  const [r, g, b] = hexToRgb(bg), out = new Uint8ClampedArray(d.length);
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    out[i] = d[i] * a + r * (1 - a) + 0.5; out[i + 1] = d[i + 1] * a + g * (1 - a) + 0.5; out[i + 2] = d[i + 2] * a + b * (1 - a) + 0.5; out[i + 3] = 255;
  }
  return { data: out, width: p.width, height: p.height };
}

async function viaCanvas(p: Pixels, target: string, quality: number): Promise<Uint8Array> {
  const blob = await surfaceBlob(fromPixels(p), MIME[target], quality / 100);
  return new Uint8Array(await blob.arrayBuffer());
}

/** One encode at a fixed quality. Tries the bundled codec, then the browser's own encoder. */
async function once(p: Pixels, s: EncodeSpec, quality: number, colors: number): Promise<{ bytes: Uint8Array; encoder: string; fallback?: boolean }> {
  const t = s.target, effort = EFFORT[t]?.[s.effort ?? 'balanced'];
  try {
    if (t === 'jpg') return { bytes: await wasm.encodeJpeg(p, { quality, progressive: s.progressive, chroma: s.chroma, trellis: s.trellis }), encoder: ENCODER.jpg };
    if (t === 'webp') return { bytes: await wasm.encodeWebp(p, { quality, mode: s.webpMode, near: s.near, effort }), encoder: `${ENCODER.webp}${s.webpMode === 'lossless' ? ', lossless' : s.webpMode === 'near' ? ', near-lossless' : ''}` };
    if (t === 'avif') return { bytes: await wasm.encodeAvif(p, { quality, effort, lossless: s.lossless, chroma: s.chroma }), encoder: `${ENCODER.avif}${s.lossless ? ', lossless' : ''}` };
    if (t === 'jxl') return { bytes: await wasm.encodeJxl(p, { quality, effort, lossless: s.lossless, progressive: s.progressive }), encoder: `${ENCODER.jxl}${s.lossless ? ', lossless' : ''}` };
    if (t === 'png8') {
      const { quantizePng } = await import('./_quant');
      const pal = await quantizePng({ data: p.data, width: p.width, height: p.height, colors, dither: Math.min(1, Math.max(0, s.dither ?? 0)) });
      if (s.fast) return { bytes: pal, encoder: 'Palette reduction' };
      try { const packed = await wasm.optimisePng(pal, s.pngLevel ?? 2, s.interlace); return { bytes: packed.length < pal.length ? packed : pal, encoder: ENCODER.png8 }; }
      catch { return { bytes: pal, encoder: 'Palette reduction (OxiPNG could not be loaded)', fallback: true }; }
    }
    if (s.fast) return { bytes: await wasm.encodePngFast(p), encoder: 'PNG (fast, not optimised)' };
    return { bytes: await wasm.encodePng(p, s.pngLevel ?? 2, s.interlace), encoder: ENCODER.png };
  } catch (e) {
    if ((e as Error)?.name === 'AbortError' || t === 'png8') throw e;
    // The codec did not load or refused the picture. The browser's own encoder still gives a correct file.
    try { return { bytes: await viaCanvas(p, t, quality), encoder: CANVAS_ENCODER, fallback: true }; }
    catch (c) {
      if (t === 'avif' || t === 'jxl') throw new Error(`The ${t === 'avif' ? 'AVIF' : 'JPEG XL'} encoder could not be loaded on this device, and the browser has none of its own. (${(e as Error)?.message ?? e})`);
      throw c;
    }
  }
}

/** Pixels to a file. Handles target-size search and stores the colour profile when one is given. */
export async function encodePixels(pixels: Pixels, spec: EncodeSpec, cancelled?: Cancelled): Promise<Encoded> {
  const t = WASM_TARGETS.includes(spec.target) ? spec.target : 'png', s = { ...spec, target: t };
  const p = t === 'jpg' ? flattenPixels(pixels, s.bg) : pixels;
  const quality = Math.min(100, Math.max(1, Math.round(Number(s.quality) || (t === 'avif' ? 60 : 80))));
  const colors = Math.min(256, Math.max(2, Math.round(Number(s.colors) || 256)));
  const lossy = t === 'jpg' || (t === 'webp' && (s.webpMode ?? 'lossy') === 'lossy') || ((t === 'avif' || t === 'jxl') && !s.lossless);
  const target = Math.max(0, Number(s.targetBytes) || 0);
  let out: { bytes: Uint8Array; encoder: string; fallback?: boolean }, q: number | undefined = lossy ? quality : undefined, n: number | undefined = t === 'png8' ? colors : undefined, fits: boolean | undefined;
  const sized = async (qq: number, cc: number) => { stop(cancelled); const r = await once(p, s, qq, cc); return { ...r, size: r.bytes.length }; };
  if (target > 0 && lossy) {
    const r = await fitQuality((v) => sized(Math.max(1, Math.round(v * 100)), colors), target);
    out = r.blob; q = Math.max(1, Math.round(r.quality * 100)); fits = r.fits;
  } else if (target > 0 && t === 'png8') {
    const r = await fitColors((c) => sized(quality, c), target, colors);
    out = r.blob; n = r.colors; fits = r.fits;
  } else out = await sized(quality, colors);
  let bytes = out.bytes;
  if (s.icc && s.icc.length && ICC_TARGETS.includes(t)) bytes = await embedIcc(bytes, s.icc, p.width, p.height);
  return { bytes, mime: MIME[t], target: t, encoder: out.encoder, quality: q, colors: n, fits, fallback: out.fallback };
}

/** Thrown when neither the browser nor a bundled decoder can open a file, so the caller can try the backend. */
export class DecodeError extends Error { constructor(message = 'This file could not be read as an image.') { super(message); this.name = 'DecodeError'; } }

const sniff = (b: Uint8Array): wasm.DecodeKind | null => (isJxl(b) ? 'jxl' : isAvif(b) ? 'avif' : isJpeg(b) ? 'jpg' : isPng(b) ? 'png' : isWebp(b) ? 'webp' : null);

/** Decode a file with one of the bundled decoders. Used when the browser cannot open it (JPEG XL, AVIF on older systems). */
export async function decodeBytes(bytes: Uint8Array): Promise<Pixels> {
  const kind = sniff(bytes);
  if (!kind) throw new DecodeError();
  try { return await wasm.decodeWith(kind, bytes); }
  catch (e) { throw new DecodeError((e as Error).message); }
}

export type Source = Blob | ImageBitmap | Pixels;
const isPixels = (s: Source): s is Pixels => !!(s as Pixels).data && typeof (s as Pixels).width === 'number';

/**
 * Open a source. `convert` "none" asks the browser to leave the stored colour values alone instead of converting
 * them from the embedded profile to sRGB (used when the profile is written back into the result).
 */
export async function openSource(source: Source, convert: 'srgb' | 'none' = 'srgb'): Promise<ImageBitmap | Pixels> {
  if (isPixels(source)) return source;
  if (typeof Blob === 'undefined' || !(source instanceof Blob)) return source as ImageBitmap;
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(source, { colorSpaceConversion: convert === 'none' ? 'none' : 'default' }); } catch { /* try the bundled decoders */ }
  }
  return decodeBytes(new Uint8Array(await source.arrayBuffer()));
}

export interface Geometry {
  /** Longest side at most, never enlarging. */
  max?: number;
  /** A crop as shares of the picture, with an optional fixed shape. */
  crop?: { frac: Box; aspect?: number };
  /** Clockwise degrees (a multiple of 90) and a mirror: "h", "v" or "none". */
  turn?: number; flip?: string;
  /** Resize by plan: see planResize. `pad` is "transparent" or a colour. */
  resize?: ResizeOpts;
}
export interface ProcessJob { source: Source; convert?: 'srgb' | 'none'; geo?: Geometry; out: EncodeSpec }
export interface Processed extends Encoded { width: number; height: number; srcWidth: number; srcHeight: number }

const asDrawable = (s: ImageBitmap | Pixels | Surface): Drawable => (isPixels(s as Source) ? fromPixels(s as Pixels) : (s as Drawable));
const isBitmap = (d: unknown): d is ImageBitmap => typeof ImageBitmap !== 'undefined' && d instanceof ImageBitmap;
const readPixels = (d: Drawable): Pixels => pixelsOf(isBitmap(d) ? fromDrawable(d) : d);

function resized(src: Drawable, o: ResizeOpts): { pic: Drawable; transparentPad: boolean } {
  const plan = planResize(src.width, src.height, o), pad = o.pad || 'transparent', filter = o.filter || 'auto';
  if (plan.outW * plan.outH > 268_000_000) throw new Error('That size is too large for this device. Choose smaller dimensions.');
  let pic: Drawable = src;
  if (src.width !== plan.drawW || src.height !== plan.drawH) {
    if (filter === 'auto') pic = scaleSmooth(src, plan.drawW, plan.drawH, true);
    else { const p = readPixels(src); pic = fromPixels({ data: resample(p.data, p.width, p.height, plan.drawW, plan.drawH, filter as Filter), width: plan.drawW, height: plan.drawH }); }
  }
  if (plan.outW === plan.drawW && plan.outH === plan.drawH && !plan.dx && !plan.dy) return { pic, transparentPad: false };
  const { canvas, ctx } = surface(plan.outW, plan.outH), clear = pad === 'transparent';
  if (plan.fit === 'pad' && !clear) { ctx.fillStyle = pad; ctx.fillRect(0, 0, plan.outW, plan.outH); }
  ctx.drawImage(pic, plan.dx, plan.dy);
  return { pic: canvas, transparentPad: plan.fit === 'pad' && clear };
}

/** A whole file job: open, crop, turn, resize, encode. */
export async function processImage(job: ProcessJob, progress?: Progress, cancelled?: Cancelled): Promise<Processed> {
  progress?.('Opening', 0.05);
  const opened = await openSource(job.source, job.convert), g = job.geo ?? {};
  const srcWidth = opened.width, srcHeight = opened.height;
  stop(cancelled);
  let pic: ImageBitmap | Pixels | Surface = opened, spec = job.out;
  if (g.crop) { const r = relativeCrop(pic.width, pic.height, g.crop.frac, g.crop.aspect ?? 0); pic = cropped(asDrawable(pic), r.x, r.y, r.w, r.h); }
  if (g.turn || (g.flip && g.flip !== 'none')) pic = turned(asDrawable(pic), Math.round((Number(g.turn) || 0) / 90), g.flip === 'h', g.flip === 'v');
  if (g.resize) {
    const r = resized(asDrawable(pic), g.resize); pic = r.pic;
    if (r.transparentPad && spec.target === 'jpg') spec = { ...spec, target: 'png' }; // JPG cannot hold the clear padding
  }
  if (g.max && g.max > 0) { const s = limitSize(pic.width, pic.height, g.max); if (s.w !== pic.width || s.h !== pic.height) pic = scaleSmooth(asDrawable(pic), s.w, s.h, true); }
  stop(cancelled);
  progress?.('Reading pixels', 0.3);
  const pixels = isPixels(pic as Source) ? (pic as Pixels) : readPixels(pic as Drawable);
  if (isBitmap(opened) && !isBitmap(job.source)) opened.close();
  progress?.('Encoding', 0.4);
  const enc = await encodePixels(pixels, spec, cancelled);
  progress?.('Done', 1);
  return { ...enc, width: pixels.width, height: pixels.height, srcWidth, srcHeight };
}

export interface PhotoJob { source: ImageBitmap | Pixels; edit: PhotoEdit; out: EncodeSpec }

/** Photo editor export at full resolution: geometry, every adjustment, then the encoder. */
export async function exportPhoto(job: PhotoJob, progress?: Progress, cancelled?: Cancelled): Promise<Processed> {
  progress?.('Turning and cropping', 0.03);
  const src = asDrawable(job.source), placed = applyGeo(src, job.edit.geo, true);
  stop(cancelled);
  progress?.('Applying adjustments', 0.1);
  const r = renderPhoto(placed, job.edit, 1, (done, total) => { stop(cancelled); progress?.(`Applying adjustments (${done} of ${total})`, 0.1 + 0.5 * (done / total)); });
  const pixels = pixelsOf(r.canvas);
  stop(cancelled);
  progress?.(`Encoding ${job.out.target === 'png8' ? 'PNG' : job.out.target.toUpperCase()}`, 0.65);
  const enc = await encodePixels(pixels, job.out, cancelled);
  progress?.('Done', 1);
  return { ...enc, width: pixels.width, height: pixels.height, srcWidth: src.width, srcHeight: src.height };
}

/** Re-pack a PNG file without changing its pixels. */
export async function repackPng(bytes: Uint8Array, level = 2): Promise<Encoded> {
  if (!isPng(bytes)) throw new Error('Not a PNG file.');
  const out = await wasm.optimisePng(bytes, level, false);
  return { bytes: out.length < bytes.length ? out : bytes, mime: 'image/png', target: 'png', encoder: 'OxiPNG (re-packed, pixels unchanged)' };
}

export type Job =
  | { kind: 'encode'; pixels: Pixels; spec: EncodeSpec }
  | { kind: 'process'; job: ProcessJob }
  | { kind: 'photo'; job: PhotoJob }
  | { kind: 'repack'; bytes: Uint8Array; level?: number }
  | { kind: 'decode'; bytes: Uint8Array };
export type JobResult = Encoded | Processed | Pixels;

/** One entry point for the worker and for the on-page fallback. */
export function runJob(j: Job, progress?: Progress, cancelled?: Cancelled): Promise<JobResult> {
  switch (j.kind) {
    case 'encode': return encodePixels(j.pixels, j.spec, cancelled);
    case 'process': return processImage(j.job, progress, cancelled);
    case 'photo': return exportPhoto(j.job, progress, cancelled);
    case 'repack': return repackPng(j.bytes, j.level);
    default: return decodeBytes(j.bytes);
  }
}
