/**
 * PowerPoint to video (MP4) and to an animated GIF: each slide is drawn on this device and shown for its own
 * time, taken from the deck's "advance after" timings, one time for all, or a list. The MP4 is encoded by the
 * browser (WebCodecs, through mediabunny); where the browser cannot encode H.264, the drawn slides go to
 * ffmpeg on the Devvy engine. The GIF is always made here (gifenc). Import inside `run`.
 */
import type { Output, RunContext } from '~/core/types';

export interface SlideTiming { index: number; hidden: boolean; /** Seconds from the slide's "advance after" setting, or null. */ seconds: number | null }

/** The "advance after" time and hidden flag of every slide, in deck order. */
export async function slideTimings(file: Blob): Promise<SlideTiming[]> {
  const P = await import('./_pptx');
  const deck = await P.openDeck(file);
  const out: SlideTiming[] = [];
  for (let i = 0; i < deck.slides.length; i++) {
    const xml = await deck.zip.file(deck.slides[i].path)?.async('string') ?? '';
    const hidden = /<p:sld\b[^>]*\bshow="(0|false)"/.test(xml);
    const adv = /<p:transition\b[^>]*\badvTm="(\d+)"/.exec(xml)?.[1];
    out.push({ index: i, hidden, seconds: adv ? Number(adv) / 1000 : null });
  }
  return out;
}

/** Seconds per chosen slide: "deck" uses each slide's own timing and `seconds` where it has none; "list" reads a comma list (the last value repeats). */
export function planDurations(timings: SlideTiming[], o: { timing: string; seconds: number; list?: string }): number[] {
  const fallback = Math.min(3600, Math.max(0.1, Number(o.seconds) || 5));
  if (o.timing === 'list') {
    const vals = String(o.list ?? '').split(/[,;\s]+/).filter(Boolean).map((v) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0.1 || n > 3600) throw new Error(`Slide times must be seconds between 0.1 and 3600, separated by commas ("${v}" is not).`);
      return n;
    });
    return timings.map((_, i) => vals[i] ?? vals[vals.length - 1] ?? fallback);
  }
  return timings.map((t) => (o.timing === 'deck' && t.seconds !== null && t.seconds > 0 ? t.seconds : fallback));
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Swapped in tests: drawing a slide needs a real browser. */
export const slideDrawing = {
  async open(file: Blob) {
    const R = await import('./_pptxPdf');
    const r = await R.renderSlides(file);
    return { count: r.pages.length, draw: (i: number, width: number) => R.slideCanvas(r, i, width), dispose: () => r.dispose() };
  },
};

export async function canEncodeMp4(): Promise<boolean> {
  if (typeof (globalThis as { VideoEncoder?: unknown }).VideoEncoder !== 'function') return false;
  try { const m = await import('mediabunny'); return (await m.getEncodableVideoCodecs(['avc'])).includes('avc'); } catch { return false; }
}

interface Frame { canvas: HTMLCanvasElement; seconds: number }

async function mp4OnDevice(frames: Frame[], width: number, height: number, fps: number, signal: AbortSignal, onStage?: (s: string) => void): Promise<Blob> {
  const m = await import('mediabunny');
  const stage = document.createElement('canvas');
  stage.width = width; stage.height = height;
  const g = stage.getContext('2d')!;
  const output = new m.Output({ format: new m.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new m.BufferTarget() });
  const source = new m.CanvasSource(stage, { codec: 'avc', quality: m.QUALITY_HIGH, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  let t = 0;
  for (let i = 0; i < frames.length; i++) {
    signal.throwIfAborted();
    onStage?.(`Encoding slide ${i + 1} of ${frames.length}`);
    const f = frames[i];
    g.fillStyle = '#000'; g.fillRect(0, 0, width, height);
    const s = Math.min(width / f.canvas.width, height / f.canvas.height);
    const w = f.canvas.width * s, h = f.canvas.height * s;
    g.drawImage(f.canvas, (width - w) / 2, (height - h) / 2, w, h);
    // A still slide is repeated once a second so players can seek inside it.
    const step = 1;
    for (let k = 0; k < f.seconds; k += step) {
      const d = Math.min(step, f.seconds - k);
      await source.add(t + k, d, { keyFrame: k === 0 });
    }
    t += f.seconds;
  }
  await output.finalize();
  return new Blob([(output.target as InstanceType<typeof m.BufferTarget>).buffer!], { type: 'video/mp4' });
}

async function mp4OnEngine(ctx: RunContext, frames: Frame[], width: number, fps: number): Promise<Blob> {
  const form = new FormData();
  for (let i = 0; i < frames.length; i++) {
    const png = await new Promise<Blob>((res, rej) => frames[i].canvas.toBlob((b) => (b ? res(b) : rej(new Error('A slide could not be saved as a picture.'))), 'image/png'));
    form.append('files', png, `slide-${String(i + 1).padStart(4, '0')}.png`);
  }
  form.append('durations', frames.map((f) => f.seconds.toFixed(3)).join(','));
  form.append('fps', String(fps));
  form.append('width', String(width));
  return ctx.api.blob('/studio/media/images-to-video', form, ctx.signal);
}

async function gifOf(frames: Frame[], width: number, height: number, loop: boolean, signal: AbortSignal): Promise<Blob> {
  // @ts-ignore gifenc ships no type declarations
  const { GIFEncoder, quantize, applyPalette } = (await import('gifenc')) as any;
  const gif = GIFEncoder();
  const stage = document.createElement('canvas');
  stage.width = width; stage.height = height;
  const g = stage.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < frames.length; i++) {
    signal.throwIfAborted();
    const f = frames[i];
    g.fillStyle = '#fff'; g.fillRect(0, 0, width, height);
    g.drawImage(f.canvas, 0, 0, width, height);
    const data = g.getImageData(0, 0, width, height).data;
    const palette = quantize(data, 256, { format: 'rgb565' });
    // GIF delays are in hundredths of a second, at most 655.35 s per frame.
    gif.writeFrame(applyPalette(data, palette, 'rgb565'), width, height, { palette, delay: Math.min(655350, Math.round(f.seconds * 1000)), repeat: i === 0 ? (loop ? 0 : -1) : undefined });
    await new Promise((r) => setTimeout(r, 0));
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}

/** PowerPoint to MP4 or GIF. */
export async function runPptxToVideo(ctx: RunContext): Promise<Output> {
  const f = ctx.files.file?.[0];
  if (!f) throw new (await import('~/core/types')).Idle('Choose a .pptx presentation');
  if (!/\.(pptx|pptm|ppsx)$/i.test(f.name)) throw new Error('Only .pptx presentations can be drawn on this device. Convert .ppt, .odp or Keynote files to .pptx first with "Other presentations" in PowerPoint Convert.');
  const format = ctx.opt.format === 'gif' ? 'gif' : 'mp4';
  const all = await slideTimings(f);
  if (!all.length) throw new Error('This presentation has no slides.');
  const chosen = ctx.opt.hidden ? all : all.filter((t) => !t.hidden);
  if (!chosen.length) throw new Error('Every slide in this presentation is hidden. Turn on "Include hidden slides".');
  const seconds = planDurations(chosen, { timing: String(ctx.opt.timing ?? 'deck'), seconds: Number(ctx.opt.seconds), list: String(ctx.opt.list ?? '') });
  const widthOpt = Number(ctx.opt.width) || (format === 'gif' ? 800 : 1920);
  const fps = Math.min(60, Math.max(1, Number(ctx.opt.fps) || 30));
  const deck = await slideDrawing.open(f);
  const frames: Frame[] = [];
  try {
    for (let i = 0; i < chosen.length; i++) {
      ctx.signal.throwIfAborted();
      frames.push({ canvas: await deck.draw(chosen[i].index, widthOpt), seconds: seconds[i] });
    }
  } finally { deck.dispose(); }
  const first = frames[0].canvas;
  const width = even(widthOpt), height = even((widthOpt * first.height) / first.width);
  const total = seconds.reduce((a, b) => a + b, 0);
  const base = f.name.replace(/\.[^.]+$/, '') || 'slides';
  const timingNote = ctx.opt.timing === 'deck' ? `${chosen.filter((t) => t.seconds).length} of ${chosen.length} slides have their own "advance after" time in the deck; the others are shown for ${Number(ctx.opt.seconds) || 5} s.` : ctx.opt.timing === 'list' ? 'From the list of times.' : `Every slide for ${Number(ctx.opt.seconds) || 5} s.`;
  const rows = [
    { label: 'Slides', value: String(frames.length) }, { label: 'Length', value: `${total.toFixed(1)} s` }, { label: 'Size', value: `${width} x ${height}` }, { label: 'Slide times', value: timingNote },
  ];
  if (format === 'gif') {
    const blob = await gifOf(frames, width, height, ctx.opt.loop !== false, ctx.signal);
    return { kind: 'multi', parts: [{ title: 'GIF', output: { kind: 'image', blob, filename: `${base}.gif` } }, { title: 'Notes', output: { kind: 'kv', rows: [...rows, { label: 'Made on', value: 'This device: nothing was uploaded.' }] } }] };
  }
  let blob: Blob, how: string;
  if (ctx.opt.engine !== 'engine' && await canEncodeMp4()) {
    blob = await mp4OnDevice(frames, width, height, fps, ctx.signal);
    how = 'This device (the browser\'s H.264 encoder): nothing was uploaded.';
  } else {
    if (ctx.opt.engine === 'device') throw new Error('This browser cannot encode H.264 video, so the MP4 cannot be made on this device. Use a current Chrome, Edge, Safari or Firefox, choose "Devvy engine" to use ffmpeg in the desktop app, or choose GIF.');
    try { blob = await mp4OnEngine(ctx, frames, width, fps); }
    catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
      throw new Error(/backend not connected/i.test((e as Error).message) ? 'This browser cannot encode H.264 video and the Devvy desktop app (ffmpeg on its engine) is not running, so no MP4 was made. Open the desktop app, use a current Chrome, Edge, Safari or Firefox, or choose GIF.' : (e as Error).message);
    }
    how = 'ffmpeg on the Devvy engine: the drawn slides were sent to the engine on this computer.';
  }
  return { kind: 'multi', parts: [{ title: 'Video', output: { kind: 'media', blob, filename: `${base}.mp4`, type: 'video' } }, { title: 'Notes', output: { kind: 'kv', rows: [...rows, { label: 'Encoded by', value: how }] } }] };
}
