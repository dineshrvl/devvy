/** Compression logic shared by the compressor screen and the batch screen. */
import { backendMayBeUp, serverEncode, serverOptimise } from './_backend';
import { bitmapOf, bitmapOnDevice, isHeic, isSvg, isTiff, rasterSvg } from './_canvas';
import { isAnimated, isPng, stripPng } from './_codecs';
import { canLeaveColours, fileIcc, ICC_TARGETS, iccInfo } from './_icc';
import { blobOf, processJob, repackJob, type JobOpts } from './_jobs';
import type { Effort, EncodeSpec, Processed, ProcessJob } from './_pipeline';
import { CANVAS_ENCODER } from './_targets';

export { fitColors, fitQuality } from './_fit';

export interface CompressOpts {
  /** keep, jpg, webp, avif, jxl or png */
  format: string;
  /** 1..100, for JPG, WebP, AVIF and JPEG XL */
  quality: number;
  /** 0 turns the target off. Otherwise the best quality (or most PNG colours) that fits is found. */
  targetKb: number;
  /** Longest side in pixels, 0 for no limit. Never enlarges. */
  max: number;
  /** PNG: reduce to a palette (lossy, the main PNG saving) */
  palette: boolean; colors: number;
  /** 0..100 */
  dither: number;
  /** Remove EXIF, GPS and other metadata. */
  strip: boolean;
  /** Fill for transparent areas when the target has no transparency. */
  bg: string;
  /** auto uses the backend for what this device cannot do (animations, GIF, keeping metadata); device never leaves this device. */
  engine: 'auto' | 'device';
  /** MozJPEG: progressive scans, chroma subsampling (auto, 444 or 420) and the multipass trellis search. */
  progressive: boolean; chroma: string; trellis: boolean;
  /** JPG to JPG without re-encoding: only the packing changes, no pixel does. Done by the backend. */
  repack: boolean;
  /** WebP: lossy, near (near-lossless) or lossless; `near` is 0..100. */
  webpMode: string; near: number;
  /** AVIF and JPEG XL: store every pixel exactly. */
  lossless: boolean;
  /** WebP, AVIF and JPEG XL: how long the encoder may search for a smaller file. */
  effort: Effort;
  /** OxiPNG effort, 1 (fast) to 6 (slowest, smallest). */
  pngLevel: number;
  /** keep stores the embedded colour profile in the result; srgb converts the colours to sRGB. */
  colour: 'keep' | 'srgb';
}
export const COMPRESS_DEFAULTS: CompressOpts = { format: 'keep', quality: 75, targetKb: 0, max: 0, palette: true, colors: 256, dither: 50, strip: true, bg: '#ffffff', engine: 'auto',
  progressive: true, chroma: 'auto', trellis: false, repack: false, webpMode: 'lossy', near: 60, lossless: false, effort: 'balanced', pngLevel: 2, colour: 'keep' };
export const WEB_DEFAULTS: CompressOpts = { ...COMPRESS_DEFAULTS, format: 'webp', quality: 80, max: 1920 };

export interface Compressed {
  blob: Blob; ext: string; width: number; height: number; srcWidth: number; srcHeight: number; quality?: number; colors?: number; note?: string;
  /** Where the work was done: "On this device" or "Backend". */
  engine: string;
  /** Which encoder wrote the file, e.g. "MozJPEG". */
  encoder: string;
  /** Name of the colour profile stored in the result, when there is one. */
  profile?: string;
  unchanged?: boolean;
}

/** The format a file is in, as one of the compressor's targets, or "other". */
export function sourceFormat(file: File): string {
  const e = (file.name.split('.').pop() ?? '').toLowerCase(), t = file.type;
  if (t === 'image/jpeg' || e === 'jpg' || e === 'jpeg') return 'jpg';
  if (t === 'image/png' || e === 'png' || e === 'apng') return 'png';
  if (t === 'image/webp' || e === 'webp') return 'webp';
  if (t === 'image/avif' || e === 'avif') return 'avif';
  if (t === 'image/jxl' || e === 'jxl') return 'jxl';
  if (t === 'image/gif' || e === 'gif') return 'gif';
  return 'other';
}
/** What "keep original format" means for a file: photos that are not in a web format become JPG, the rest PNG. */
export function keepFormat(file: File): string {
  const s = sourceFormat(file);
  return s !== 'other' ? s : isHeic(file) || isTiff(file) ? 'jpg' : 'png';
}

/** A batch result that came out larger than its source (often after a format change, e.g. AVIF to WebP): keep the
 *  original when it is a web format and the size was not changed, and say so either way. Null when the result is fine. */
export function largerThanOriginal(file: File, c: Compressed): { keep: boolean; note: string } | null {
  if (c.unchanged || c.blob.size <= file.size) return null;
  const resized = c.width !== c.srcWidth || c.height !== c.srcHeight, grew = savedLabel(file.size, c.blob.size);
  const to = ({ jpg: 'JPG', jxl: 'JPEG XL', webp: 'WebP' } as Record<string, string>)[c.ext] ?? c.ext.toUpperCase();
  if (!resized && sourceFormat(file) !== 'other') return { keep: true, note: `The ${to} result was larger (${grew}), so the original file is kept.` };
  return { keep: false, note: `Larger than the original (${grew}).` };
}

export const savedPercent = (before: number, after: number) => (before > 0 ? (1 - after / before) * 100 : 0);
export const savedLabel = (before: number, after: number) => { const s = savedPercent(before, after); return `${s >= 0 ? '-' : '+'}${Math.abs(s).toFixed(Math.abs(s) < 10 ? 1 : 0)}%`; };

const MISS = 'The target size cannot be reached at these dimensions. Lower the maximum dimension.';
const DEVICE = 'On this device';
const FALLBACK = 'The bundled encoder could not be loaded, so the browser\'s own encoder wrote this file. It is larger than it would otherwise be.';

/** The encoder settings for one target, from the screen's options. */
export function specFor(ext: string, o: CompressOpts, palette = o.palette): EncodeSpec {
  const quality = Math.min(100, Math.max(1, Math.round(Number(o.quality) || 75)));
  return {
    target: ext === 'png' && palette ? 'png8' : ext, quality, bg: o.bg, targetBytes: Math.max(0, Number(o.targetKb) || 0) * 1024,
    progressive: o.progressive, chroma: o.chroma, trellis: o.trellis, webpMode: o.webpMode, near: o.near, lossless: o.lossless, effort: o.effort,
    pngLevel: o.pngLevel, colors: Math.min(256, Math.max(2, Math.round(Number(o.colors) || 256))), dither: Math.min(1, Math.max(0, (Number(o.dither) || 0) / 100)),
  };
}

/**
 * Decide what happens to an embedded colour profile. Keeping it means the stored colour values are left alone and
 * the profile is written into the result; that is only possible for JPG, PNG and WebP. Otherwise the browser
 * converts the colours to sRGB as it opens the file.
 */
export async function colourPlan(file: Blob, target: string, want: 'keep' | 'srgb', canKeep: () => Promise<boolean> = canLeaveColours): Promise<{ convert: 'srgb' | 'none'; icc: Uint8Array | null; profile?: string; note?: string }> {
  const icc = await fileIcc(file).catch(() => null), info = iccInfo(icc);
  if (!icc || !info || info.srgb) return { convert: 'srgb', icc: null };
  if (info.space !== 'RGB') return { convert: 'srgb', icc: null, note: `The ${info.space} colour profile "${info.name}" was converted to sRGB; only RGB profiles can be kept.` };
  if (want === 'srgb') return { convert: 'srgb', icc: null, note: `Colours converted from "${info.name}" to sRGB.` };
  if (!ICC_TARGETS.includes(target)) return { convert: 'srgb', icc: null, note: `Colours converted from "${info.name}" to sRGB: this app cannot store a colour profile in ${target === 'jxl' ? 'JPEG XL' : target.toUpperCase()} files.` };
  if (!(await canKeep())) return { convert: 'srgb', icc: null, note: `Colours converted from "${info.name}" to sRGB: this browser cannot open a picture without converting its colours, so the profile could not be kept.` };
  return { convert: 'none', icc, profile: info.name };
}

const pngSize = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return { w: v.getUint32(16), h: v.getUint32(20) }; };

/** Run a file job, decoding through the page (and so the backend, for TIFF and HEIC) when the worker cannot open the file. */
export async function processFile(file: File, job: Omit<ProcessJob, 'source'>, opts: JobOpts & { deviceOnly?: boolean } = {}): Promise<Processed> {
  if (isSvg(file)) return processJob({ ...job, source: await createImageBitmap(await rasterSvg(file)) }, opts);
  try { return await processJob({ ...job, source: file }, opts); }
  catch (e) {
    if ((e as Error)?.name !== 'DecodeError') throw e;
    // Opened by the page (or the backend) instead, which converts colours to sRGB: the original profile no longer applies.
    return processJob({ ...job, source: await (opts.deviceOnly ? bitmapOnDevice(file) : bitmapOf(file)), convert: 'srgb', out: { ...job.out, icc: null } }, opts);
  }
}

export async function compress(file: File, opt: Partial<CompressOpts>, signal?: AbortSignal, onProgress?: (stage: string, done: number) => void): Promise<Compressed> {
  const o = { ...COMPRESS_DEFAULTS, ...opt };
  const src = sourceFormat(file), ext = o.format && o.format !== 'keep' ? o.format : keepFormat(file);
  const quality = Math.min(100, Math.max(1, Math.round(Number(o.quality) || 75)));
  const svg = isSvg(file), max = Math.max(0, Number(o.max) || 0);
  const animated = !svg && (src === 'gif' || src === 'webp' || src === 'png') && isAnimated(new Uint8Array(await file.arrayBuffer()));
  const lossy = ext === 'jpg' || ext === 'webp' || ext === 'avif';
  const usePalette = ext === 'png' && o.palette && !animated;
  const deviceOnly = o.engine === 'device';
  const dims = async () => { const b = await (deviceOnly ? bitmapOnDevice(file) : bitmapOf(file)); return { w: b.width, h: b.height }; };
  const done = (c: Compressed): Compressed => {
    // Re-encoding an already small file can make it bigger. Hand back the original rather than a worse result.
    const resized = c.width !== c.srcWidth || c.height !== c.srcHeight;
    if (!resized && ext === src && c.blob.size >= file.size) return { ...c, blob: file, quality: undefined, colors: undefined, profile: undefined, unchanged: true, note: 'Already well compressed. The original file is returned unchanged.' };
    return c;
  };
  const backendOk = o.engine !== 'device' && !svg && backendMayBeUp();
  const viaBackend = async (): Promise<Compressed | null> => {
    const r = await serverEncode(file, { format: ext, quality, target_kb: lossy ? o.targetKb : 0, max_side: o.max, strip: o.strip, bg: o.bg, effort: 6, progressive: o.progressive,
      subsampling: o.chroma === '444' ? '4:4:4' : '4:2:0', lossless: ext === 'webp' ? o.webpMode === 'lossless' : o.lossless, png_level: o.pngLevel, animation: 'keep' }, signal);
    if (!r) return null;
    const i = r.info;
    return done({ blob: r.blob, ext, width: i.width ?? 0, height: i.height ?? 0, srcWidth: i.source_width ?? 0, srcHeight: i.source_height ?? 0, quality: i.quality ?? undefined,
      engine: 'Backend', encoder: i.optimiser ? `Pillow, then ${i.optimiser}` : 'Pillow', note: i.fits_target === false ? MISS : i.animated ? `Animation kept (${i.frames} frames)` : undefined });
  };

  // The backend does what this device cannot: keep every frame of an animation, re-compress GIF, and carry
  // metadata (EXIF, XMP) over into the result. Everything else is encoded here by the bundled codecs.
  if (backendOk && ext !== 'jxl' && (animated || ext === 'gif' || !o.strip)) { const r = await viaBackend(); if (r) return r; }
  if (ext === 'gif') {
    const d = await dims();
    return { blob: file, ext, width: d.w, height: d.h, srcWidth: d.w, srcHeight: d.h, engine: DEVICE, encoder: 'None', unchanged: true, note: 'GIF files are re-compressed by the backend, which is not running. The original is returned unchanged.' };
  }

  // JPG to JPG with no change of size can be re-packed instead of re-encoded: not one pixel changes.
  if (o.repack && ext === 'jpg' && src === 'jpg') {
    const d = await dims(), fitsAsIs = !max || Math.max(d.w, d.h) <= max;
    if (fitsAsIs) {
      const r = o.engine !== 'device' && backendMayBeUp() ? await serverOptimise(file, { strip: o.strip }, signal) : null;
      if (r) return { blob: r.info.unchanged ? file : r.blob, ext, width: d.w, height: d.h, srcWidth: d.w, srcHeight: d.h, engine: 'Backend', encoder: 'MozJPEG (re-packed, pixels unchanged)', unchanged: !!r.info.unchanged,
        note: r.info.unchanged ? 'This JPG is already packed as tightly as it can be without changing the picture.' : undefined };
      return { blob: file, ext, width: d.w, height: d.h, srcWidth: d.w, srcHeight: d.h, engine: DEVICE, encoder: 'None', unchanged: true,
        note: 'Re-packing a JPG without changing its pixels is done by the backend, which is not running. The original is returned unchanged. Turn "Re-pack only" off to re-encode on this device.' };
    }
  }

  // PNG to PNG with every colour kept and no change of size: OxiPNG re-packs the file itself, so nothing is decoded.
  if (ext === 'png' && src === 'png' && !usePalette && !animated) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isPng(bytes)) {
      const d = pngSize(bytes);
      if (!max || Math.max(d.w, d.h) <= max) {
        try {
          const packed = await repackJob(bytes, o.pngLevel, { signal });
          const out = o.strip ? stripPng(packed.bytes).bytes : packed.bytes;
          return done({ blob: new Blob([out as BlobPart], { type: 'image/png' }), ext, width: d.w, height: d.h, srcWidth: d.w, srcHeight: d.h, engine: DEVICE, encoder: packed.encoder });
        } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; /* fall through to decoding and encoding again */ }
      }
    }
  }

  const notes: string[] = [];
  const spec = specFor(ext, o, usePalette), colour = await colourPlan(file, spec.target, o.colour);
  if (colour.note) notes.push(colour.note);
  let r: Processed;
  try { r = await processFile(file, { convert: colour.convert, geo: { max }, out: { ...spec, icc: colour.icc } }, { signal, onProgress, deviceOnly }); }
  catch (e) {
    // Last resort for a format this device could not write at all.
    if ((e as Error)?.name === 'AbortError' || !backendOk || ext === 'jxl') throw e;
    const viaServer = await viaBackend();
    if (!viaServer) throw e;
    return viaServer;
  }
  if (animated) notes.push('Only the first frame was kept; animations need the backend.');
  if (!o.strip) notes.push('Metadata can only be kept by the backend encoder; this result has none.');
  if (r.fits === false) notes.push(MISS);
  if (r.fallback || r.encoder === CANVAS_ENCODER) notes.push(FALLBACK);
  if (colour.profile) notes.push(`Colour profile "${colour.profile}" kept.`);
  const out = done({ blob: blobOf(r), ext, width: r.width, height: r.height, srcWidth: r.srcWidth, srcHeight: r.srcHeight, quality: r.quality, colors: r.colors, engine: DEVICE, encoder: r.encoder, profile: colour.profile });
  return out.unchanged ? out : { ...out, note: notes.join(' ') || undefined };
}
