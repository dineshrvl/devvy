import { defineTool, type HelpDoc, type Mode, type Output } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { canvasBlob, makeCanvas } from '~/tools/_shared/image';
import { formatBytes } from '~/lib/util';
import { bitmapOf, resizeHQ } from './_canvas';

export interface GifPatch { dims: { top: number; left: number; width: number; height: number }; patch: Uint8ClampedArray; disposalType?: number; delay?: number }

/**
 * Build full frames from GIF patches. Each patch covers only the changed rectangle; the disposal type says what
 * happens to that rectangle before the next frame (2 = clear it, 3 = put back what was there before).
 */
export function* compositeFrames(frames: GifPatch[], w: number, h: number): Generator<Uint8ClampedArray> {
  const screen = new Uint8ClampedArray(w * h * 4);
  let saved: Uint8ClampedArray | null = null;
  for (const f of frames) {
    const { top, left, width, height } = f.dims;
    if (f.disposalType === 3) saved = new Uint8ClampedArray(screen);
    for (let y = 0; y < height; y++) {
      const sy = top + y;
      if (sy < 0 || sy >= h) continue;
      for (let x = 0; x < width; x++) {
        const sx = left + x, p = (y * width + x) * 4;
        if (sx < 0 || sx >= w || f.patch[p + 3] === 0) continue;
        const o = (sy * w + sx) * 4;
        screen[o] = f.patch[p]; screen[o + 1] = f.patch[p + 1]; screen[o + 2] = f.patch[p + 2]; screen[o + 3] = 255;
      }
    }
    yield new Uint8ClampedArray(screen);
    if (f.disposalType === 2) for (let y = Math.max(0, top); y < Math.min(h, top + height); y++) screen.fill(0, (y * w + Math.max(0, left)) * 4, (y * w + Math.min(w, left + width)) * 4);
    else if (f.disposalType === 3 && saved) screen.set(saved);
  }
}

export interface Extracted { files: { blob: Blob; filename: string }[]; durations: number[]; width: number; height: number; engine: string }
const abortIf = (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); };
const isGif = (f: File) => f.type === 'image/gif' || /\.gif$/i.test(f.name);

/** Decode a GIF into full frames (as it appears on screen) with their delays in milliseconds. */
export async function gifScreens(f: Blob): Promise<{ width: number; height: number; frames: Uint8ClampedArray[]; delays: number[] }> {
  const { parseGIF, decompressFrames } = await import('gifuct-js');
  let gif, patches;
  try { gif = parseGIF(await f.arrayBuffer()); patches = decompressFrames(gif, true); }
  catch { throw new Error('This file could not be read as a GIF.'); }
  if (!patches.length) throw new Error('No frames were found in this GIF.');
  const width = gif.lsd.width, height = gif.lsd.height;
  return { width, height, frames: [...compositeFrames(patches as any, width, height)], delays: patches.map((p) => p.delay ?? 0) };
}

/**
 * Every frame of an animation as a PNG. `limit` > 0 stops after that many frames.
 * GIF: on the device. WebP, APNG, AVIF: the browser's ImageDecoder where present, otherwise the backend.
 */
export async function extractFrames(f: File, bg = 'transparent', signal?: AbortSignal, limit = 0): Promise<Extracted> {
  const files: Extracted['files'] = [], durations: number[] = [];
  const name = (i: number, n: number) => rename(f.name, `-frame-${String(i + 1).padStart(String(n).length, '0')}`, 'png');
  const paint = async (W: number, H: number, draw: (c: CanvasRenderingContext2D) => void) => {
    const out = makeCanvas(W, H);
    if (bg !== 'transparent') { out.ctx.fillStyle = bg; out.ctx.fillRect(0, 0, W, H); }
    draw(out.ctx);
    return canvasBlob(out.canvas, 'png');
  };
  if (isGif(f)) {
    const g = await gifScreens(f), n = limit > 0 ? Math.min(limit, g.frames.length) : g.frames.length, tmp = makeCanvas(g.width, g.height);
    for (let i = 0; i < n; i++) {
      abortIf(signal);
      tmp.ctx.putImageData(new ImageData(g.frames[i] as any, g.width, g.height), 0, 0);
      files.push({ blob: await paint(g.width, g.height, (c) => c.drawImage(tmp.canvas, 0, 0)), filename: name(i, g.frames.length) });
      durations.push(g.delays[i]);
    }
    return { files, durations, width: g.width, height: g.height, engine: 'This device' };
  }
  const Decoder = (globalThis as any).ImageDecoder;
  if (Decoder && f.type && (await Decoder.isTypeSupported(f.type).catch(() => false))) {
    try {
      const dec = new Decoder({ data: await f.arrayBuffer(), type: f.type });
      await dec.tracks.ready;
      const count: number = dec.tracks.selectedTrack?.frameCount ?? 1, n = limit > 0 ? Math.min(limit, count) : count;
      let W = 0, H = 0;
      for (let i = 0; i < n; i++) {
        abortIf(signal);
        const { image } = await dec.decode({ frameIndex: i });
        W = image.displayWidth; H = image.displayHeight;
        files.push({ blob: await paint(W, H, (c) => c.drawImage(image, 0, 0)), filename: name(i, count) });
        durations.push(Math.round((image.duration ?? 0) / 1000));
        image.close();
      }
      dec.close?.();
      if (files.length) return { files, durations, width: W, height: H, engine: 'This device (browser decoder)' };
    } catch (e) { if ((e as Error).name === 'AbortError') throw e; files.length = 0; durations.length = 0; }
  }
  const { serverFrames } = await import('./_backend');
  const r = await serverFrames(f, bg, signal);
  if (!r) throw new Error('This browser cannot split this kind of animation by itself. Start the Devvy backend, which reads animated WebP, PNG and AVIF, and try again.');
  const { unzipSync } = await import('fflate');
  const zip = unzipSync(new Uint8Array(await r.blob.arrayBuffer()));
  const names = Object.keys(zip).filter((n) => n.endsWith('.png')).sort();
  const meta = JSON.parse(new TextDecoder().decode(zip['frames.json'] ?? new Uint8Array([123, 125])));
  names.slice(0, limit > 0 ? limit : undefined).forEach((n, i) => { files.push({ blob: new Blob([zip[n] as BlobPart], { type: 'image/png' }), filename: name(i, names.length) }); durations.push(meta.durations_ms?.[i] ?? 0); });
  if (!files.length) throw new Error('No frames were found in this file.');
  return { files, durations, width: meta.width ?? 0, height: meta.height ?? 0, engine: 'Backend (Pillow)' };
}

const TOOL_HELP: HelpDoc = {
  notes: [
    'GIF is an old format: each frame holds at most 256 colours and files grow quickly with size and frame count. For anything longer than a few seconds a video file is far smaller.',
    'TIFF and HEIC input always needs the Devvy backend, because the browser cannot open these formats. With the backend offline they stop with a message asking you to start it.',
  ],
};

const HELP: Record<string, HelpDoc> = {
  'gif-maker': {
    summary: 'Turn a set of still images into one animated GIF that plays them in order, like a flip book. Use it for short demos, slideshows and stop-motion.',
    steps: ['Add two or more images. They play in the order they are listed.', 'Set the time each frame stays on screen. 100 ms is 10 frames per second; 400 ms is a slow slideshow.', 'Set the width. The height follows the shape of the first image.', 'Download animation.gif.'],
    example: { input: 'Four images, Play forwards then backwards on', output: 'A six-frame GIF that plays images 1, 2, 3, 4, 3, 2 and repeats' },
    notes: [
      'The first image sets the shape of the animation. Other images are fitted to it using the Other image sizes setting.',
      'The result has no transparency. See-through areas are filled with the background colour.',
      'Every frame is shown for the same time, and the shortest allowed is 20 ms.',
      'Photos and gradients show banding at 256 colours. Dithering hides it with a fine dot pattern, at the cost of a larger file.',
      'To make the file smaller, reduce the width first, then the number of colours, then the number of frames.',
      'A frame can be at most 16 million pixels (for example 4000 x 4000).',
      'If you add an animated file as a frame, only its first frame is used.',
      'Play forwards then backwards needs at least three images.',
    ],
  },
  'gif-frames': {
    summary: 'Take an animated GIF, WebP, PNG or AVIF apart and get every frame as a separate PNG, together with how long each frame is shown. Use it to pick one frame out of an animation or to edit frames and rebuild it.',
    steps: ['Add the animation.', 'Open the Frames tab to download single frames or all of them.', 'Open the Timing tab for a table of frame durations, which can be saved as CSV.'],
    notes: [
      'Each frame is drawn complete, as it appears on screen. Many animations store only the part that changed since the previous frame; this mode fills in the rest.',
      'Device or backend: a GIF is always read on this device. Animated WebP, PNG and AVIF are read by the browser\'s own decoder where it has one, also on this device. Where it has none (which depends on the browser), the file is sent to the Devvy backend, which is slower because of the upload. The frames are the same either way. The Details tab names what read the file under Read by.',
      'Backend offline: GIF is unaffected. Other formats still work in a browser with its own decoder; in a browser without one they stop with a message asking you to start the backend.',
      'A duration of 0 ms means the file does not state one. Browsers usually play such frames at about 100 ms.',
      'A long or large animation produces many large PNG files and can use a lot of memory.',
    ],
  },
};
// Every mode here opens its input through bitmapOf (or a backend encoder), which sends a file the browser cannot
// decode (TIFF, HEIC) to the backend when it is running. The flag makes the help panel and status bar say so.
const withHelp = (modes: Mode[]): Mode[] => modes.map((m) => ({ ...m, help: HELP[m.id], usesBackendWhenAvailable: true }));

export default defineTool({
  id: 'gif-tools', name: 'GIF Maker', category: 'images', icon: 'Film',
  description: 'Build an animated GIF from images, or take an animated GIF, WebP or PNG apart into its frames.',
  keywords: ['gif', 'animation', 'animated', 'frames'],
  help: TOOL_HELP,
  modes: withHelp([
    { id: 'gif-maker', name: 'Images to GIF', description: 'Turn a set of images into an animated GIF. Frames play in the order listed.', keywords: ['animate', 'slideshow', 'create gif'],
      inputs: [{ id: 'files', kind: 'file', accept: 'image/*', multiple: true, label: 'Frames', hint: 'Add two or more images.' }],
      options: [
        { id: 'delay', label: 'Time per frame', kind: 'number', default: 400, min: 20, step: 10, unit: 'ms' },
        { id: 'width', label: 'Width', kind: 'number', default: 480, min: 0, step: 1, unit: 'px', help: '0 uses the width of the first image. The height follows the first image.' },
        { id: 'fit', label: 'Other image sizes', kind: 'select', default: 'contain', help: 'What to do with images whose shape differs from the first one. Fit inside shows the whole image with the background colour around it, Fill and crop cuts off the overflow, Stretch distorts.', choices: [{ value: 'contain', label: 'Fit inside' }, { value: 'cover', label: 'Fill and crop' }, { value: 'stretch', label: 'Stretch' }] },
        { id: 'bg', label: 'Background', kind: 'color', default: '#ffffff', help: 'Shown behind images that do not fill the frame, and behind transparency.' },
        { id: 'colors', label: 'Colours per frame', kind: 'range', min: 2, max: 256, default: 256, help: 'A GIF frame can hold at most 256 colours. Fewer colours make a smaller file with coarser shading.' },
        { id: 'dither', label: 'Dithering', kind: 'range', min: 0, max: 100, default: 60, unit: '%', help: 'Hides banding in photos and gradients. Use 0 for flat graphics and the smallest file.' },
        { id: 'loop', label: 'Loop forever', kind: 'toggle', default: true },
        { id: 'reverse', label: 'Play forwards then backwards', kind: 'toggle' },
      ],
      run: async (ctx) => {
        const files = manyFiles(ctx), o = ctx.opt, bmps = await Promise.all(files.map(bitmapOf));
        // @ts-ignore gifenc ships no type declarations
        const { GIFEncoder, quantize, applyPalette } = (await import('gifenc')) as any;
        const { mapToPalette } = await import('./_quant'), dither = Math.min(1, Math.max(0, (Number(o.dither) || 0) / 100));
        const W = Math.max(1, Math.round(o.width > 0 ? o.width : bmps[0].width)), H = Math.max(1, Math.round((W * bmps[0].height) / bmps[0].width));
        if (W * H > 16_000_000) throw new Error('That frame size is too large for a GIF. Choose a smaller width.');
        const order = o.reverse && bmps.length > 2 ? [...bmps, ...bmps.slice(1, -1).reverse()] : bmps;
        const gif = GIFEncoder(), delay = Math.max(20, Number(o.delay) || 400);
        const { canvas, ctx: c } = makeCanvas(W, H);
        for (let i = 0; i < order.length; i++) {
          const b = order[i];
          if (i % 3 === 2) await new Promise((res) => setTimeout(res, 0)); // let the screen repaint during long animations
          if (ctx.signal.aborted) throw new DOMException('Stopped', 'AbortError');
          c.fillStyle = o.bg; c.fillRect(0, 0, W, H);
          const k = o.fit === 'stretch' ? 0 : o.fit === 'cover' ? Math.max(W / b.width, H / b.height) : Math.min(W / b.width, H / b.height);
          const dw = k ? Math.round(b.width * k) : W, dh = k ? Math.round(b.height * k) : H;
          c.drawImage(dw < b.width / 2 ? resizeHQ(b, dw, dh) : b, Math.round((W - dw) / 2), Math.round((H - dh) / 2), dw, dh);
          const data = c.getImageData(0, 0, W, H).data, palette = quantize(data, Math.min(256, Math.max(2, o.colors)));
          const index = dither > 0 ? mapToPalette(data, W, H, palette.map((p: number[]) => [p[0], p[1], p[2], 255]), dither) : applyPalette(data, palette);
          gif.writeFrame(index, W, H, { palette, delay, repeat: i === 0 ? (o.loop ? 0 : -1) : undefined });
        }
        gif.finish();
        return { kind: 'image', blob: new Blob([gif.bytes()], { type: 'image/gif' }), filename: 'animation.gif' };
      } },
    { id: 'gif-frames', name: 'Animation to frames', description: 'Extract every frame of an animated GIF, WebP or PNG as a PNG, drawn as it appears on screen, with the time each frame is shown. GIF is read on the device; animated WebP and APNG use the browser\'s decoder where it has one and the backend otherwise.', keywords: ['split gif', 'extract frames', 'gif to png', 'animated webp', 'apng'],
      inputs: [{ id: 'file', kind: 'file', accept: 'image/gif,image/webp,image/png,image/apng,image/avif,.gif,.webp,.png,.apng,.avif', label: 'Animation' }],
      options: [{ id: 'bg', label: 'Background', kind: 'select', default: 'transparent', help: 'What goes behind see-through parts of each frame. Choose white or black if the frames will be used somewhere that does not support transparency.', choices: [{ value: 'transparent', label: 'Transparent' }, { value: '#ffffff', label: 'White' }, { value: '#000000', label: 'Black' }] }],
      run: async (ctx): Promise<Output> => {
        const f = oneFile(ctx), x = await extractFrames(f, String(ctx.opt.bg), ctx.signal);
        const total = x.durations.reduce((a, b) => a + b, 0), avg = total / x.files.length;
        return { kind: 'multi', parts: [
          { title: `Frames (${x.files.length})`, output: { kind: 'files', files: x.files } },
          { title: 'Timing', output: { kind: 'table', columns: ['Frame', 'File', 'Shown for (ms)', 'Starts at (ms)'], filename: rename(f.name, '-frames', 'csv'),
            rows: x.files.map((file, i) => [i + 1, file.filename, x.durations[i] ?? 0, x.durations.slice(0, i).reduce((a, b) => a + b, 0)]) } },
          { title: 'Details', output: { kind: 'kv', rows: [
            { label: 'Frames', value: String(x.files.length) }, { label: 'Size', value: `${x.width} x ${x.height} px` },
            { label: 'Duration', value: `${(total / 1000).toFixed(2)} s`, hint: avg ? `${Math.round(avg)} ms per frame on average (${(1000 / avg).toFixed(1)} fps)` : undefined },
            { label: 'File size', value: formatBytes(f.size) }, { label: 'Read by', value: x.engine },
          ] } },
        ] };
      } },
  ]),
});
