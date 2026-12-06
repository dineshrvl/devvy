/** Canvas helpers shared by image, design and social tools. All work happens on the device. */
export const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' };

export async function loadBitmap(file: Blob): Promise<ImageBitmap> {
  try { return await createImageBitmap(file); }
  catch { throw new Error('This file could not be read as an image.'); }
}

export function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

export async function fileToCanvas(file: Blob) {
  const bmp = await loadBitmap(file);
  const c = makeCanvas(bmp.width, bmp.height);
  c.ctx.drawImage(bmp, 0, 0);
  bmp.close?.();
  return c;
}

/** Encode a canvas. `type` is an extension ("png", "jpg", "webp") or a mime type. Quality is 0..1. */
export function canvasBlob(canvas: HTMLCanvasElement, type = 'png', quality = 0.92): Promise<Blob> {
  const mime = MIME[type] ?? type;
  return new Promise((resolve, reject) => canvas.toBlob((b) => {
    if (!b) return reject(new Error('The image could not be encoded.'));
    if (mime !== 'image/png' && b.type !== mime) return reject(new Error(`This device cannot encode ${mime.replace('image/', '').toUpperCase()}.`));
    resolve(b);
  }, mime, quality));
}

/** Run a per-pixel function over RGBA data and return the canvas. */
export async function mapPixels(file: Blob, fn: (d: Uint8ClampedArray, w: number, h: number) => void) {
  const { canvas, ctx } = await fileToCanvas(file);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  fn(img.data, canvas.width, canvas.height);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export const extOf = (file: File) => {
  const e = file.name.split('.').pop()?.toLowerCase() ?? '';
  return e === 'jpeg' ? 'jpg' : ['png', 'jpg', 'webp'].includes(e) ? e : 'png';
};
