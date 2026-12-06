/** Resizing shared by the Resize mode and the batch screen: size planning, fit modes, filters and animations. */
import { makeCanvas } from '~/tools/_shared/image';
import { rename } from '~/tools/_shared/files';
import { serverEncode } from './_backend';
import { bitmapOf, isSvg, rasterSvg, resizeHQ, type Src } from './_canvas';
import { isAnimated } from './_codecs';
import { keepFormat, processFile } from './_compress';
import { encodeWith } from './_encode';
import { blobOf, type JobOpts } from './_jobs';
import { CANVAS_ENCODER } from './_targets';
import { resample, type Filter } from './_resample';

export { FITS, planResize, PRESETS, type Plan, type ResizeOpts } from './_plan';
import { planResize, type Plan, type ResizeOpts } from './_plan';

function scaled(src: Src, w: number, h: number, filter: string): HTMLCanvasElement {
  if (src.width === w && src.height === h && src instanceof HTMLCanvasElement) return src;
  if (!filter || filter === 'auto') return resizeHQ(src, w, h, true);
  const from = makeCanvas(src.width, src.height); from.ctx.drawImage(src, 0, 0);
  const d = from.ctx.getImageData(0, 0, src.width, src.height).data, out = makeCanvas(w, h);
  out.ctx.putImageData(new ImageData(resample(d, src.width, src.height, w, h, filter as Filter) as any, w, h), 0, 0);
  return out.canvas;
}

/** Draw `src` according to a plan. Pad areas are transparent or filled with `pad`. */
export function drawPlan(src: Src, p: Plan, filter = 'auto', pad = 'transparent'): HTMLCanvasElement {
  const pic = scaled(src, p.drawW, p.drawH, filter);
  if (p.outW === p.drawW && p.outH === p.drawH && !p.dx && !p.dy) return pic;
  const { canvas, ctx } = makeCanvas(p.outW, p.outH);
  if (p.fit === 'pad' && pad && pad !== 'transparent') { ctx.fillStyle = pad; ctx.fillRect(0, 0, p.outW, p.outH); }
  ctx.drawImage(pic, p.dx, p.dy);
  return canvas;
}

const FORMAT_OF: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/jxl': 'jxl' };
export interface Resized { blob: Blob; filename: string; width: number; height: number; note?: string; engine: string; encoder?: string }
/** The format a result is saved in when it should stay like its source: JPG, WebP, AVIF and JPEG XL stay, TIFF and HEIC become JPG, the rest PNG. */
export const likeSource = (file: File): string => { const k = keepFormat(file); return ['jpg', 'webp', 'avif', 'jxl'].includes(k) ? k : 'png'; };

/**
 * Resize a file and keep its format where the device can write it. An animated GIF, WebP or PNG keeps its
 * animation: through the backend when it runs, and for GIF on the device when it does not.
 */
export async function resizeFile(file: File, o: ResizeOpts, signal?: AbortSignal, suffix?: (p: Plan) => string, onProgress?: JobOpts['onProgress']): Promise<Resized> {
  const quality = Math.min(1, Math.max(0.01, (Number(o.quality) || 92) / 100));
  const svg = isSvg(file);
  const kind = FORMAT_OF[file.type] ?? (/\.gif$/i.test(file.name) ? 'gif' : /\.jxl$/i.test(file.name) ? 'jxl' : '');
  const animated = !svg && ['gif', 'webp', 'png'].includes(kind) && isAnimated(new Uint8Array(await file.arrayBuffer()));
  const BUNDLED_NOTE = 'The bundled encoder could not be loaded, so the browser\'s own encoder was used.';
  if (!svg && !animated && kind !== 'gif') {
    // The usual case. Decoding, scaling and encoding all run in a worker, so a large photo or a long batch does
    // not freeze the screen. The worker switches JPG to PNG by itself when the padding has to stay transparent.
    const ext = likeSource(file);
    const r = await processFile(file, { geo: { resize: o }, out: { target: ext, quality: Math.round(quality * 100), bg: '#ffffff' } }, { signal, onProgress });
    const plan = planResize(r.srcWidth, r.srcHeight, o), out = r.target === 'png8' ? 'png' : r.target;
    const note = r.encoder === CANVAS_ENCODER ? BUNDLED_NOTE : out !== kind && kind && kind !== 'png' ? `Saved as ${out.toUpperCase()}: this device cannot write ${kind.toUpperCase()}${out !== ext ? ' with transparent padding' : ''}.` : undefined;
    return { blob: blobOf(r), filename: rename(file.name, suffix ? suffix(plan) : '', out), width: r.width, height: r.height, engine: 'On this device', encoder: r.encoder, note };
  }
  const bmp = svg ? null : await bitmapOf(file);
  let plan: Plan, src: Src;
  if (svg) { const probe = await rasterSvg(file); plan = planResize(probe.width, probe.height, o); src = plan.drawW > probe.width ? await rasterSvg(file, plan.drawW) : probe; }
  else { plan = planResize(bmp!.width, bmp!.height, o); src = bmp!; }
  if (plan.outW * plan.outH > 268_000_000) throw new Error('That size is too large for this device. Choose smaller dimensions.');
  const name = (ext?: string) => rename(file.name, suffix ? suffix(plan) : '', ext);
  let note: string | undefined;
  if (animated || kind === 'gif') {
    const exact = plan.fit === 'cover' || plan.fit === 'pad';
    const r = await serverEncode(file, { format: 'keep', width: exact ? plan.reqW : plan.outW, height: exact ? plan.reqH : plan.outH, fit: exact ? plan.fit : 'stretch',
      pad_color: o.pad || 'transparent', resample: !o.filter || o.filter === 'auto' ? 'lanczos' : o.filter, quality: Math.round(quality * 100), animation: 'keep', strip: false }, signal);
    if (r) return { blob: r.blob, filename: name(), width: r.info.width ?? plan.outW, height: r.info.height ?? plan.outH, engine: 'Backend (Pillow)', note: r.info.animated ? `Animation kept (${r.info.frames} frames)` : undefined };
    if (animated && kind === 'gif') {
      const { gifScreens } = await import('./gif');
      // @ts-ignore gifenc ships no type declarations
      const { GIFEncoder, quantize, applyPalette } = (await import('gifenc')) as any;
      const g = await gifScreens(file), gif = GIFEncoder(), tmp = makeCanvas(g.width, g.height);
      for (let i = 0; i < g.frames.length; i++) {
        if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
        tmp.ctx.putImageData(new ImageData(g.frames[i] as any, g.width, g.height), 0, 0);
        const c = drawPlan(tmp.canvas, plan, o.filter, o.pad), d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, plan.outW, plan.outH).data;
        let clear = false;
        for (let k = 3; k < d.length; k += 4) if (d[k] < 128) { clear = true; break; }
        const format = clear ? 'rgba4444' : 'rgb565', palette = quantize(d, 256, { format, oneBitAlpha: true }), index = applyPalette(d, palette, format);
        const ti = clear ? palette.findIndex((p: number[]) => p[3] === 0) : -1;
        gif.writeFrame(index, plan.outW, plan.outH, { palette, delay: Math.max(20, g.delays[i] || 100), transparent: ti >= 0, transparentIndex: Math.max(0, ti), dispose: ti >= 0 ? 2 : 1, repeat: i === 0 ? 0 : undefined });
        if (i % 4 === 3) await new Promise((res) => setTimeout(res, 0));
      }
      gif.finish();
      return { blob: new Blob([gif.bytes()], { type: 'image/gif' }), filename: name(), width: plan.outW, height: plan.outH, engine: 'On this device', note: `Animation kept (${g.frames.length} frames)` };
    }
    if (animated) note = 'Only the first frame was resized. Keeping this animation needs the backend, which is not running.';
  }
  const transparentPad = plan.fit === 'pad' && (!o.pad || o.pad === 'transparent') && (plan.outW !== plan.drawW || plan.outH !== plan.drawH);
  if (kind === 'gif' && !animated) { const { gifBlob } = await import('./_encode'); return { blob: await gifBlob(drawPlan(src, plan, o.filter, o.pad)), filename: name(), width: plan.outW, height: plan.outH, engine: 'On this device', encoder: 'gifenc' }; }
  // What is left: an SVG, or the first frame of an animation the backend was not there to keep. Drawn on the page.
  let ext = likeSource(file);
  if (ext === 'jpg' && transparentPad) ext = 'png';
  const r = await encodeWith(drawPlan(src, plan, o.filter, o.pad), ext, { quality, signal });
  return { blob: r.blob, filename: name(ext), width: plan.outW, height: plan.outH, engine: 'On this device', encoder: r.encoder, note: note ?? (r.encoder === CANVAS_ENCODER ? BUNDLED_NOTE : undefined) };
}
