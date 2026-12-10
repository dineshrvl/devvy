/** Pictures in designs: reading uploads, screen URLs for assets, filters (the Photo Editor's) and cut-outs. */
import { uid, type Asset, type Design } from './model';

const MAX_SIDE = 2400;

/** Read a picture file into an asset: large photos are scaled to 2400 px on the long side; transparency is kept. */
export async function readPicture(file: Blob): Promise<Asset> {
  if (file.type === 'image/svg+xml') {
    const text = await file.text();
    const m = /viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/.exec(text);
    const data = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(text)))}`;
    return { mime: 'image/svg+xml', data, w: m ? Number(m[1]) : 512, h: m ? Number(m[2]) : 512 };
  }
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('That file is not a picture this browser can open (try PNG, JPG, WebP or SVG).'); }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return canvasAsset(c, file.type === 'image/jpeg');
}
export function canvasAsset(c: HTMLCanvasElement, opaque = false): Asset {
  let alpha = false;
  if (!opaque) {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 16) if (d[i] < 250) { alpha = true; break; }
  }
  const mime = alpha ? 'image/png' : 'image/jpeg';
  return { mime, data: c.toDataURL(mime, 0.9), w: c.width, h: c.height };
}

/** Add an asset to a design; returns the new design and the asset id. */
export function withAsset(d: Design, a: Asset): { design: Design; id: string } {
  const id = uid('a');
  return { design: { ...d, assets: { ...d.assets, [id]: a } }, id };
}

/** blob: URLs for assets shown on screen, so a big photo is not copied into the page on every redraw. */
const urls = new Map<string, { data: string; url: string }>();
export function screenUrl(id: string, a: Asset | undefined): string | undefined {
  if (!a) return undefined;
  const hit = urls.get(id);
  if (hit && hit.data === a.data) return hit.url;
  if (typeof URL.createObjectURL !== 'function' || !a.data.startsWith('data:')) return a.data;
  try {
    const [head, body] = a.data.split(',', 2);
    const bin = head.includes(';base64') ? atob(body) : decodeURIComponent(body);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([u8], { type: a.mime }));
    if (hit) URL.revokeObjectURL(hit.url);
    urls.set(id, { data: a.data, url });
    return url;
  } catch { return a.data; }
}

export const dataUrlBlob = async (data: string) => (await fetch(data)).blob();
async function assetCanvas(a: Asset): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(await dataUrlBlob(a.data));
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close?.();
  return c;
}

/** Filter presets, as Photo Editor adjustments (images/_photo.ts). */
export const FILTERS: { id: string; label: string; adj: Record<string, number> }[] = [
  { id: 'none', label: 'Original', adj: {} },
  { id: 'bw', label: 'Black & white', adj: { saturation: -100, contrast: 10 } },
  { id: 'warm', label: 'Warm', adj: { temperature: 35, saturation: 10 } },
  { id: 'cool', label: 'Cool', adj: { temperature: -35 } },
  { id: 'vivid', label: 'Vivid', adj: { saturation: 40, contrast: 15, vibrance: 20 } },
  { id: 'fade', label: 'Faded', adj: { contrast: -30, exposure: 8, saturation: -20 } },
  { id: 'bright', label: 'Bright', adj: { brightness: 20, exposure: 10 } },
  { id: 'dramatic', label: 'Dramatic', adj: { contrast: 40, highlights: -30, shadows: -20, clarity: 30 } },
  { id: 'vintage', label: 'Vintage', adj: { temperature: 25, saturation: -35, contrast: -10, grain: 25, vignette: 30 } },
];

/** A filtered copy of a picture. */
export async function filtered(a: Asset, filterId: string): Promise<Asset> {
  const f = FILTERS.find((x) => x.id === filterId);
  if (!f || f.id === 'none') return a;
  const [{ applyEdit, NEUTRAL }, c] = await Promise.all([import('~/tools/images/_photo'), assetCanvas(a)]);
  const ctx = c.getContext('2d')!, img = ctx.getImageData(0, 0, c.width, c.height);
  applyEdit(img.data, c.width, c.height, { ...NEUTRAL, ...f.adj });
  ctx.putImageData(img, 0, 0);
  return canvasAsset(c, a.mime === 'image/jpeg');
}

/** Cut the subject out of a picture (the Remove Background screen's methods). */
export async function cutOutAsset(a: Asset): Promise<{ asset: Asset; how: 'model' | 'colour' }> {
  const { cutOut } = await import('~/tools/_shared/cutout');
  const r = await cutOut(await dataUrlBlob(a.data));
  return { asset: { mime: 'image/png', data: r.canvas.toDataURL('image/png'), w: r.canvas.width, h: r.canvas.height }, how: r.how };
}
