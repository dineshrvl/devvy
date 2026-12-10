/**
 * Cut a person or object out of a photo for a thumbnail, meme or collage. The same two methods as the
 * Remove Background screen: its segmentation model on the Devvy backend when that is running, otherwise
 * the plain-background colour method on this device. Loaded only when someone asks for a cut-out.
 */
import { loadBitmap, makeCanvas } from './image';

export interface Cutout { canvas: HTMLCanvasElement; how: 'model' | 'colour' }

function trimmed(c: HTMLCanvasElement, alphaBounds: (d: Uint8ClampedArray, w: number, h: number) => { x: number; y: number; w: number; h: number } | null): HTMLCanvasElement {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return c;
  const b = alphaBounds(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  if (!b || (b.w === c.width && b.h === c.height)) return c;
  const t = makeCanvas(b.w, b.h);
  t.ctx.drawImage(c, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  return t.canvas;
}

export async function cutOut(file: Blob, signal?: AbortSignal): Promise<Cutout> {
  const [{ serverRemoveBackground }, { floodRemove, alphaBounds }] = await Promise.all([import('~/tools/images/_backend'), import('~/tools/images/_pixels')]);
  const r = await serverRemoveBackground(file, { model: 'isnet-general-use', background: 'transparent' }, signal).catch((e) => {
    if ((e as Error).name === 'AbortError') throw e;
    return null;
  });
  if (r) {
    const bmp = await createImageBitmap(r.blob), c = makeCanvas(bmp.width, bmp.height);
    c.ctx.drawImage(bmp, 0, 0); bmp.close?.();
    return { canvas: trimmed(c.canvas, alphaBounds), how: 'model' };
  }
  const bmp = await loadBitmap(file), c = makeCanvas(bmp.width, bmp.height);
  c.ctx.drawImage(bmp, 0, 0); bmp.close?.();
  const img = c.ctx.getImageData(0, 0, c.canvas.width, c.canvas.height);
  const { removed } = floodRemove(img.data, c.canvas.width, c.canvas.height, 28, 1);
  if (!removed) throw new Error('No plain background was found at the edges. Start the Devvy backend to cut out photos with busy backgrounds.');
  c.ctx.putImageData(img, 0, 0);
  return { canvas: trimmed(c.canvas, alphaBounds), how: 'colour' };
}
