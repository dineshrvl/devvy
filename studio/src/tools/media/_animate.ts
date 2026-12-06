/** Video to GIF or animated WebP on this device. Browser only: frames are decoded with WebCodecs and read from a canvas. */
import { gifDelays, gifRepeat, mapFrame, muxAnimatedWebp, samplePixels, type Dither, type Rgb } from './_anim';
import { sampleFrames, type DeviceRun } from './_device';
import { deviceStatus } from './_engine';
import { abortError, type JobStatus } from './_jobs';

export interface AnimOpts { format: 'gif' | 'webp'; start: number; end: number; fps: number; width: number; plays: number; colors: number; dither: Dither; bayerScale: number; palette: 'diff' | 'full' | 'single'; quality: number; lossless: boolean; speed: number; reverse: boolean }
export interface AnimResult { blob: Blob; frames: number; length: number; width: number; height: number }

let webpOnce: Promise<boolean> | null = null;
/** Whether this browser's canvas can encode WebP (Safari before 17 and some web views cannot). */
export function canEncodeWebpStills(): Promise<boolean> {
  webpOnce ??= (async () => {
    try {
      if (typeof document === 'undefined') return false;
      const c = Object.assign(document.createElement('canvas'), { width: 2, height: 2 });
      if (!c.getContext('2d')) return false;
      const b = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/webp', 0.8));
      return b?.type === 'image/webp';
    } catch { return false; }
  })();
  return webpOnce;
}

const status = (fraction: number, began: number, stage: string): JobStatus => ({ id: 'device', op: 'device', ...deviceStatus(fraction, (Date.now() - began) / 1000, 0, stage), elapsed: (Date.now() - began) / 1000, error: '', filename: null, media_type: null, size: null, extra: {} });

export async function animateOnDevice(file: Blob, o: AnimOpts, run: DeviceRun = {}): Promise<AnimResult> {
  const began = Date.now();
  const tick = (f: number, stage: string) => run.onProgress?.(status(f, began, stage));
  const span = { start: o.start, end: o.end, fps: o.fps, width: o.width, speed: o.speed, signal: run.signal };
  if (o.format === 'webp') {
    const stills: Uint8Array[] = [];
    const info = await sampleFrames(file, { ...span, fresh: true, onProgress: (f) => tick(f * 0.95, 'Encoding frames on this device') }, async (frame) => {
      const c = frame.canvas, type = 'image/webp', q = o.lossless ? 1 : Math.min(0.99, Math.max(0.05, o.quality / 100));
      const blob = 'convertToBlob' in c ? await c.convertToBlob({ type, quality: q }) : await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('A frame could not be encoded.'))), type, q));
      stills.push(new Uint8Array(await blob.arrayBuffer()));
    });
    if (!stills.length) throw new Error('No frames could be read for this part of the video.');
    if (o.reverse) stills.reverse();
    const delay = 1000 / o.fps;
    const bytes = muxAnimatedWebp(stills.map((webp) => ({ webp, delayMs: delay })), info.width, info.height, o.plays <= 0 ? 0 : o.plays);
    tick(1, 'Done');
    return { blob: new Blob([bytes as BlobPart], { type: 'image/webp' }), frames: stills.length, length: stills.length / o.fps, width: info.width, height: info.height };
  }
  // @ts-ignore gifenc ships no type declarations
  const { GIFEncoder, quantize } = (await import('gifenc')) as any;
  const colors = Math.min(256, Math.max(2, o.colors));
  let shared: Rgb[] | null = null;
  if (o.palette !== 'single') {
    // First pass: a thin sample of every frame, so one palette suits the whole clip.
    const samples: Uint8Array[] = [];
    await sampleFrames(file, { ...span, onProgress: (f) => tick(f * 0.35, 'Choosing colours') }, (frame, _i, total) => {
      const stride = Math.max(1, Math.ceil(frame.rgba.length / 4 / Math.max(2000, Math.floor(600_000 / total)))) * 4;
      const pick = new Uint8Array(Math.ceil(frame.rgba.length / stride) * 4);
      for (let p = 0, at = 0; p < frame.rgba.length; p += stride, at += 4) { pick[at] = frame.rgba[p]; pick[at + 1] = frame.rgba[p + 1]; pick[at + 2] = frame.rgba[p + 2]; pick[at + 3] = 255; }
      samples.push(pick);
    });
    if (!samples.length) throw new Error('No frames could be read for this part of the video.');
    shared = quantize(samplePixels(samples), colors, { format: 'rgb565' }) as Rgb[];
  }
  const base = shared ? 0.35 : 0;
  const frames: { index: Uint8Array; palette: Rgb[] }[] = [];
  const info = await sampleFrames(file, { ...span, onProgress: (f) => tick(base + f * (0.95 - base), 'Building the GIF on this device') }, (frame) => {
    const palette = shared ?? (quantize(frame.rgba, colors, { format: 'rgb565' }) as Rgb[]);
    frames.push({ index: mapFrame(frame.rgba, frame.width, frame.height, palette, o.dither, o.bayerScale), palette });
  });
  if (!frames.length) throw new Error('No frames could be read for this part of the video.');
  if (run.signal?.aborted) throw abortError();
  if (o.reverse) frames.reverse();
  const gif = GIFEncoder();
  const delays = gifDelays(frames.length, o.fps);
  frames.forEach((f, i) => gif.writeFrame(f.index, info.width, info.height, { palette: shared ? (i === 0 ? shared : undefined) : f.palette, delay: delays[i], ...(i === 0 ? { repeat: gifRepeat(o.plays) } : {}) }));
  gif.finish();
  tick(1, 'Done');
  return { blob: new Blob([gif.bytes() as BlobPart], { type: 'image/gif' }), frames: frames.length, length: delays.reduce((a, b) => a + b, 0) / 1000, width: info.width, height: info.height };
}
