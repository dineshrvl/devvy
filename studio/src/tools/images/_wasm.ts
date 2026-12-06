/**
 * The Squoosh codecs (jSquash builds, Apache-2.0) compiled to WebAssembly: MozJPEG, OxiPNG, libwebp, libavif and
 * libjxl. Every .wasm file is part of the app bundle (imported with `?url`), so encoding works offline and nothing
 * is fetched from another site. No DOM is used, so this runs in a Web Worker, on the main thread or under Node.
 *
 * The single-threaded builds are used on purpose: the threaded ones need a cross-origin isolated page
 * (SharedArrayBuffer), which the app does not require. Several workers encode side by side instead.
 */
import mozjpegEncUrl from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url';
import mozjpegDecUrl from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm?url';
import webpEncUrl from '@jsquash/webp/codec/enc/webp_enc.wasm?url';
import webpEncSimdUrl from '@jsquash/webp/codec/enc/webp_enc_simd.wasm?url';
import webpDecUrl from '@jsquash/webp/codec/dec/webp_dec.wasm?url';
import avifEncUrl from '@jsquash/avif/codec/enc/avif_enc.wasm?url';
import avifDecUrl from '@jsquash/avif/codec/dec/avif_dec.wasm?url';
import jxlEncUrl from '@jsquash/jxl/codec/enc/jxl_enc.wasm?url';
import jxlDecUrl from '@jsquash/jxl/codec/dec/jxl_dec.wasm?url';
import oxipngUrl from '@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm?url';
import pngUrl from '@jsquash/png/codec/pkg/squoosh_png_bg.wasm?url';

export type WasmName = 'mozjpeg_enc' | 'mozjpeg_dec' | 'webp_enc' | 'webp_enc_simd' | 'webp_dec' | 'avif_enc' | 'avif_dec' | 'jxl_enc' | 'jxl_dec' | 'oxipng' | 'png';
/** Where each binary is served from in the bundle, and where it sits under node_modules/@jsquash (for tests). */
export const WASM: Record<WasmName, { url: string; file: string }> = {
  mozjpeg_enc: { url: mozjpegEncUrl, file: 'jpeg/codec/enc/mozjpeg_enc.wasm' },
  mozjpeg_dec: { url: mozjpegDecUrl, file: 'jpeg/codec/dec/mozjpeg_dec.wasm' },
  webp_enc: { url: webpEncUrl, file: 'webp/codec/enc/webp_enc.wasm' },
  webp_enc_simd: { url: webpEncSimdUrl, file: 'webp/codec/enc/webp_enc_simd.wasm' },
  webp_dec: { url: webpDecUrl, file: 'webp/codec/dec/webp_dec.wasm' },
  avif_enc: { url: avifEncUrl, file: 'avif/codec/enc/avif_enc.wasm' },
  avif_dec: { url: avifDecUrl, file: 'avif/codec/dec/avif_dec.wasm' },
  jxl_enc: { url: jxlEncUrl, file: 'jxl/codec/enc/jxl_enc.wasm' },
  jxl_dec: { url: jxlDecUrl, file: 'jxl/codec/dec/jxl_dec.wasm' },
  oxipng: { url: oxipngUrl, file: 'oxipng/codec/pkg/squoosh_oxipng_bg.wasm' },
  png: { url: pngUrl, file: 'png/codec/pkg/squoosh_png_bg.wasm' },
};

export type WasmLoader = (name: WasmName) => Promise<ArrayBuffer | Uint8Array>;
let loader: WasmLoader = async (name) => {
  const res = await fetch(WASM[name].url);
  if (!res.ok) throw new Error(`The ${name} codec file could not be loaded from the app bundle.`);
  return res.arrayBuffer();
};
const modules = new Map<WasmName, Promise<any>>();
/** Replace how the binaries are read (tests read them from disk) and forget anything already loaded. */
export function setWasmLoader(fn: WasmLoader) { loader = fn; modules.clear(); }

// The glue code builds an ImageData for decoded pictures. Workers and browsers have it; Node does not.
function needImageData() {
  const g = globalThis as any;
  if (typeof g.ImageData === 'undefined') g.ImageData = class { data: Uint8ClampedArray; width: number; height: number; constructor(d: Uint8ClampedArray, w: number, h: number) { this.data = d; this.width = w; this.height = h; } };
}

async function glue(name: WasmName): Promise<any> {
  switch (name) {
    case 'mozjpeg_enc': return (await import('@jsquash/jpeg/codec/enc/mozjpeg_enc.js')).default;
    case 'mozjpeg_dec': return (await import('@jsquash/jpeg/codec/dec/mozjpeg_dec.js')).default;
    case 'webp_enc': return (await import('@jsquash/webp/codec/enc/webp_enc.js')).default;
    case 'webp_enc_simd': return (await import('@jsquash/webp/codec/enc/webp_enc_simd.js')).default;
    case 'webp_dec': return (await import('@jsquash/webp/codec/dec/webp_dec.js')).default;
    case 'avif_enc': return (await import('@jsquash/avif/codec/enc/avif_enc.js')).default;
    case 'avif_dec': return (await import('@jsquash/avif/codec/dec/avif_dec.js')).default;
    case 'jxl_enc': return (await import('@jsquash/jxl/codec/enc/jxl_enc.js')).default;
    case 'jxl_dec': return (await import('@jsquash/jxl/codec/dec/jxl_dec.js')).default;
    case 'oxipng': return import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js');
    default: return import('@jsquash/png/codec/pkg/squoosh_png.js');
  }
}

/** Load a codec once. A failed load is forgotten, so a later call tries again. */
export function codec(name: WasmName): Promise<any> {
  let p = modules.get(name);
  if (!p) {
    p = (async () => {
      needImageData();
      const [g, bin] = await Promise.all([glue(name), loader(name)]);
      const bytes = bin instanceof Uint8Array ? bin : new Uint8Array(bin);
      if (name === 'oxipng' || name === 'png') { await g.default(bytes); return g; } // wasm-bindgen modules
      return g({ noInitialRun: true, wasmBinary: bytes });                            // Emscripten modules
    })();
    modules.set(name, p);
    p.catch(() => modules.delete(name));
  }
  return p;
}

export interface Raw { data: Uint8ClampedArray; width: number; height: number }
const own = (view: Uint8Array | null | undefined, what: string): Uint8Array => {
  if (!view || !view.length) throw new Error(`${what} could not encode this image.`);
  return new Uint8Array(view); // copy out of the codec's memory, which is reused by the next call
};
const clampInt = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

export interface JpegOpts { quality?: number; progressive?: boolean; chroma?: string; trellis?: boolean }
/**
 * MozJPEG. `chroma` is "auto" (MozJPEG decides from the quality), "444" (full colour detail) or "420" (colour at
 * half resolution, the usual choice for photos). `trellis` turns on the extra multipass trellis search, which is
 * slower and a little smaller. The picture must already be opaque.
 */
export async function encodeJpeg(raw: Raw, o: JpegOpts = {}): Promise<Uint8Array> {
  const m = await codec('mozjpeg_enc'), chroma = o.chroma ?? 'auto';
  return own(m.encode(raw.data, raw.width, raw.height, {
    quality: clampInt(o.quality, 1, 100, 75), baseline: false, arithmetic: false, progressive: o.progressive !== false, optimize_coding: true, smoothing: 0,
    color_space: 3, quant_table: 3, trellis_multipass: !!o.trellis, trellis_opt_zero: !!o.trellis, trellis_opt_table: !!o.trellis, trellis_loops: 1,
    auto_subsample: chroma === 'auto', chroma_subsample: chroma === '444' ? 1 : 2, separate_chroma_quality: false, chroma_quality: 75,
  }), 'MozJPEG');
}

export interface WebpOpts { quality?: number; mode?: string; near?: number; effort?: number }
/**
 * libwebp. `mode` is "lossy", "near" (near-lossless: lossless coding after a slight pixel adjustment, `near` 0..100
 * where 100 changes nothing) or "lossless". `effort` is libwebp's method, 0 (fast) to 6 (smallest).
 */
export async function encodeWebp(raw: Raw, o: WebpOpts = {}): Promise<Uint8Array> {
  const lossless = o.mode === 'lossless' || o.mode === 'near';
  const opts = {
    quality: lossless ? 75 : clampInt(o.quality, 0, 100, 75), target_size: 0, target_PSNR: 0, method: clampInt(o.effort, 0, 6, 4), sns_strength: 50, filter_strength: 60,
    filter_sharpness: 0, filter_type: 1, partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0,
    alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100, lossless: lossless ? 1 : 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0, low_memory: 0,
    near_lossless: o.mode === 'near' ? clampInt(o.near, 0, 100, 60) : 100, use_delta_palette: 0, use_sharp_yuv: 0,
  };
  let m: any;
  // The SIMD build is about twice as fast. Older engines reject it at load, and the plain build takes over.
  try { m = await codec('webp_enc_simd'); } catch { m = await codec('webp_enc'); }
  return own(m.encode(raw.data, raw.width, raw.height, opts), 'The WebP encoder');
}

export interface AvifOpts { quality?: number; effort?: number; lossless?: boolean; chroma?: string }
/** libavif with the AV1 (aom) encoder. `effort` 0..10 is the reverse of libavif's speed: higher is slower and smaller. */
export async function encodeAvif(raw: Raw, o: AvifOpts = {}): Promise<Uint8Array> {
  const m = await codec('avif_enc'), lossless = !!o.lossless;
  return own(m.encode(new Uint8Array(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength), raw.width, raw.height, {
    quality: lossless ? 100 : clampInt(o.quality, 0, 100, 50), qualityAlpha: -1, denoiseLevel: 0, tileColsLog2: 0, tileRowsLog2: 0, speed: 10 - clampInt(o.effort, 0, 10, 4),
    subsample: lossless || o.chroma === '444' ? 3 : 1, chromaDeltaQ: false, sharpness: 0, tune: 0, enableSharpYUV: false, bitDepth: 8, lossless,
  }), 'The AVIF encoder');
}

export interface JxlOpts { quality?: number; effort?: number; lossless?: boolean; progressive?: boolean }
/** libjxl (JPEG XL). `effort` is 1 (fast) to 9 (smallest). */
export async function encodeJxl(raw: Raw, o: JxlOpts = {}): Promise<Uint8Array> {
  const m = await codec('jxl_enc'), lossless = !!o.lossless;
  return own(m.encode(raw.data, raw.width, raw.height, {
    effort: clampInt(o.effort, 1, 9, 7), quality: lossless ? 100 : clampInt(o.quality, 0, 100, 75), progressive: !!o.progressive, epf: -1, lossyPalette: false,
    decodingSpeedTier: 0, photonNoiseIso: 0, lossyModular: false, lossless,
  }), 'The JPEG XL encoder');
}

/** Plain PNG from pixels, quickly and without the optimiser (used where speed matters more than size). */
export async function encodePngFast(raw: Raw): Promise<Uint8Array> {
  const m = await codec('png');
  return own(m.encode(new Uint8Array(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength), raw.width, raw.height, 8), 'The PNG encoder');
}
/** Lossless PNG from pixels through OxiPNG. `level` is 1 (fast) to 6 (slowest, smallest). */
export async function encodePng(raw: Raw, level = 2, interlace = false): Promise<Uint8Array> {
  const m = await codec('oxipng');
  return own(m.optimise_raw(raw.data, raw.width, raw.height, clampInt(level, 0, 6, 2), interlace, false), 'OxiPNG');
}
/** Re-pack an existing PNG with OxiPNG. The pixels do not change. */
export async function optimisePng(png: Uint8Array, level = 2, interlace = false): Promise<Uint8Array> {
  const m = await codec('oxipng');
  return own(m.optimise(png, clampInt(level, 0, 6, 2), interlace, false), 'OxiPNG');
}

export type DecodeKind = 'jpg' | 'png' | 'webp' | 'avif' | 'jxl';
/** Decode with the bundled decoders, for files this browser cannot open by itself (JPEG XL nearly everywhere, AVIF on older systems). */
export async function decodeWith(kind: DecodeKind, bytes: Uint8Array): Promise<Raw> {
  const buf = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
  let r: any;
  if (kind === 'png') r = (await codec('png')).decode(new Uint8Array(buf));
  else if (kind === 'jpg') r = (await codec('mozjpeg_dec')).decode(buf, true);
  else if (kind === 'webp') r = (await codec('webp_dec')).decode(buf);
  else if (kind === 'avif') r = (await codec('avif_dec')).decode(buf, 8);
  else r = (await codec('jxl_dec')).decode(buf);
  if (!r || !r.width || !r.height) throw new Error(`This ${kind.toUpperCase()} file could not be decoded.`);
  return { data: r.data instanceof Uint8ClampedArray ? r.data : new Uint8ClampedArray(r.data.buffer, r.data.byteOffset, r.data.byteLength), width: r.width, height: r.height };
}
