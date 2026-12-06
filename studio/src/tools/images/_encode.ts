/** Encoders that need a canvas: one entry point for every output format the image screens offer. */
import { canvasBlob, makeCanvas } from '~/tools/_shared/image';
import { flatten, rasterSvg, resizeHQ } from './_canvas';
import { buildIco, encodeBmp, encodeTiff } from './_codecs';
import { blobOf, encodeJob } from './_jobs';
import type { EncodeSpec } from './_pipeline';
import { hexToRgb } from './_pixels';
import { CANVAS_ENCODER, WASM_TARGETS } from './_targets';

export const TARGETS: Record<string, { label: string; ext: string; mime: string; lossy?: boolean; alpha: boolean; backend?: boolean }> = {
  png: { label: 'PNG', ext: 'png', mime: 'image/png', alpha: true },
  jpg: { label: 'JPG', ext: 'jpg', mime: 'image/jpeg', lossy: true, alpha: false },
  webp: { label: 'WebP', ext: 'webp', mime: 'image/webp', lossy: true, alpha: true },
  avif: { label: 'AVIF', ext: 'avif', mime: 'image/avif', lossy: true, alpha: true },
  jxl: { label: 'JPEG XL', ext: 'jxl', mime: 'image/jxl', lossy: true, alpha: true },
  gif: { label: 'GIF', ext: 'gif', mime: 'image/gif', alpha: true },
  tiff: { label: 'TIFF', ext: 'tiff', mime: 'image/tiff', alpha: true },
  bmp: { label: 'BMP', ext: 'bmp', mime: 'image/bmp', alpha: false },
  ico: { label: 'ICO', ext: 'ico', mime: 'image/x-icon', alpha: true },
};
export const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

const pixelsOf = (canvas: HTMLCanvasElement) => {
  const img = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
  return { data: img.data, width: canvas.width, height: canvas.height };
};

/**
 * Palette PNG with up to `colors` colours and optional dithering (0..1), then packed by OxiPNG at `level` (1..6).
 * The work runs in a Web Worker so a large image does not freeze the screen; where workers are unavailable it
 * runs on the page.
 */
export async function png8(canvas: HTMLCanvasElement, colors = 256, dither = 0, level = 2, signal?: AbortSignal): Promise<Blob> {
  return blobOf(await encodeJob(pixelsOf(canvas), { target: 'png8', colors, dither, pngLevel: level }, { signal }));
}

/** Single-frame GIF: 256 colours, with one fully transparent index when the image has see-through pixels. */
export async function gifBlob(canvas: HTMLCanvasElement, colors = 256, dither = 1): Promise<Blob> {
  // @ts-ignore gifenc ships no type declarations
  const { GIFEncoder, quantize } = (await import('gifenc')) as any;
  const { mapToPalette } = await import('./_quant');
  const w = canvas.width, h = canvas.height;
  const d = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  let clear = false;
  for (let i = 3; i < d.length; i += 4) { if (d[i] < 128) { clear = true; d[i] = 0; } else d[i] = 255; }
  const palette: number[][] = quantize(d, Math.min(256, Math.max(2, colors)), { format: clear ? 'rgba4444' : 'rgb565', oneBitAlpha: true });
  const full = palette.map((c) => [c[0], c[1], c[2], clear ? c[3] ?? 255 : 255]);
  const index = mapToPalette(d, w, h, full, dither);
  const transparentIndex = full.findIndex((c) => c[3] === 0);
  const gif = GIFEncoder();
  gif.writeFrame(index, w, h, { palette: palette.map((c) => [c[0], c[1], c[2]]), transparent: transparentIndex >= 0, transparentIndex: Math.max(0, transparentIndex) });
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}

/**
 * ICO with one PNG per size. `draw` returns the picture at a given pixel size, so a vector source can be drawn
 * fresh for every size while a raster source is scaled. A picture that is not square is centred on a clear square.
 */
export async function icoFrom(sizes: number[], natural: { width: number; height: number }, draw: (w: number, h: number) => HTMLCanvasElement | Promise<HTMLCanvasElement>): Promise<Blob> {
  const images: { size: number; png: Uint8Array }[] = [];
  for (const size of [...sizes].sort((a, b) => a - b)) {
    const k = Math.min(size / natural.width, size / natural.height), w = Math.max(1, Math.round(natural.width * k)), h = Math.max(1, Math.round(natural.height * k));
    const pic = await draw(w, h);
    const { canvas, ctx } = makeCanvas(size, size);
    ctx.drawImage(pic, Math.round((size - pic.width) / 2), Math.round((size - pic.height) / 2));
    images.push({ size, png: new Uint8Array(await (await canvasBlob(canvas, 'png')).arrayBuffer()) });
  }
  return new Blob([buildIco(images) as BlobPart], { type: 'image/x-icon' });
}
/** ICO from a raster picture: every size is scaled down (or up) from the one canvas. */
export const icoBlob = (src: HTMLCanvasElement, sizes: number[]): Promise<Blob> => icoFrom(sizes, src, (w, h) => resizeHQ(src, w, h));
/** ICO from an SVG: the vector file is drawn separately at each icon size, so every size is as sharp as it can be. */
export async function svgIcoBlob(file: Blob, sizes: number[]): Promise<Blob> {
  const probe = await rasterSvg(file);
  return icoFrom(sizes, probe, (w) => rasterSvg(file, w));
}

export interface EncodeOpts {
  /** 0..1 for the lossy formats */
  quality?: number; bg?: string; icoSizes?: number[]; colors?: number; dither?: number;
  /** Encoder settings beyond quality: see EncodeSpec. */
  spec?: Partial<EncodeSpec>; signal?: AbortSignal;
}
const DEFAULT_Q: Record<string, number> = { jpg: 0.92, webp: 0.92, avif: 0.8, jxl: 0.9 };

/**
 * Encode on the device and say which encoder wrote the file. JPG, PNG, WebP, AVIF and JPEG XL use the bundled
 * Squoosh codecs in a worker; if one cannot be loaded the browser's own canvas encoder is used instead (it has
 * none for JPEG XL, and for AVIF only in some browsers, so those two can fail here).
 */
export async function encodeWith(canvas: HTMLCanvasElement, target: string, o: EncodeOpts = {}): Promise<{ blob: Blob; encoder: string }> {
  const bg = o.bg || '#ffffff', q = o.quality ?? DEFAULT_Q[target] ?? 0.92;
  const pixels = () => canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data;
  switch (target) {
    case 'bmp': return { blob: new Blob([encodeBmp(pixels(), canvas.width, canvas.height, hexToRgb(bg)) as BlobPart], { type: 'image/bmp' }), encoder: 'Built-in BMP writer' };
    case 'tiff': return { blob: new Blob([encodeTiff(pixels(), canvas.width, canvas.height) as BlobPart], { type: 'image/tiff' }), encoder: 'Built-in TIFF writer (uncompressed)' };
    case 'gif': return { blob: await gifBlob(canvas, o.colors ?? 256, o.dither ?? 1), encoder: 'gifenc' };
    case 'ico': return { blob: await icoBlob(canvas, o.icoSizes?.length ? o.icoSizes : [16, 32, 48]), encoder: 'Built-in ICO writer' };
  }
  const t = WASM_TARGETS.includes(target) ? target : 'png';
  try {
    const e = await encodeJob(pixelsOf(canvas), { target: t, quality: Math.round(q * 100), bg, colors: o.colors, dither: o.dither, ...o.spec }, { signal: o.signal });
    return { blob: blobOf(e), encoder: e.encoder };
  } catch (e) {
    if ((e as Error)?.name === 'AbortError' || t === 'png8') throw e;
    return { blob: await canvasBlob(t === 'jpg' ? flatten(canvas, bg) : canvas, t, q), encoder: CANVAS_ENCODER };
  }
}
export const encodeAs = async (canvas: HTMLCanvasElement, target: string, o: EncodeOpts = {}): Promise<Blob> => (await encodeWith(canvas, target, o)).blob;
