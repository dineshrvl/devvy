/** Canvas helpers for the image screens: decoding with a cache, encoding, resizing, frames and backgrounds. */
import type { OptionSpec, OptValues, Output } from '~/core/types';
import { canvasBlob, extOf, loadBitmap, makeCanvas } from '~/tools/_shared/image';
import { rename } from '~/tools/_shared/files';

export type C2D = CanvasRenderingContext2D;
export type Src = HTMLCanvasElement | ImageBitmap;

// Live modes re-run on every option change. Decoding once per file keeps a slider drag responsive.
const bitmaps = new WeakMap<Blob, Promise<ImageBitmap>>();
export function bitmapOf(file: Blob): Promise<ImageBitmap> { return decodeCached(file, {}); }
/** Like bitmapOf, but never sends the file to the backend to decode it (TIFF, HEIC): refuses with a message instead. */
export function bitmapOnDevice(file: Blob): Promise<ImageBitmap> { return decodeCached(file, { deviceOnly: true }); }
function decodeCached(file: Blob, opts: DecodeOpts): Promise<ImageBitmap> {
  let p = bitmaps.get(file);
  if (!p) { p = decodeBitmap(file, opts); bitmaps.set(file, p); p.catch(() => bitmaps.delete(file)); }
  return p;
}
export interface DecodeOpts { deviceOnly?: boolean }

const nameOf = (f: Blob) => String((f as File).name ?? '').toLowerCase();
export const isSvg = (f: Blob) => f.type === 'image/svg+xml' || nameOf(f).endsWith('.svg');
export const isHeic = (f: Blob) => /heic|heif/.test(f.type) || /\.(heic|heif|hif)$/.test(nameOf(f));
export const isTiff = (f: Blob) => f.type === 'image/tiff' || /\.tiff?$/.test(nameOf(f));
/** True for anything the image screens accept, including files the system gives no type for (HEIC on some platforms). */
export const isImageFile = (f: File) => f.type.startsWith('image/') || /\.(heic|heif|hif|tiff?|svg|avif|jxl|bmp|ico)$/.test(nameOf(f));
export const IMAGE_ACCEPT = 'image/*,.heic,.heif,.tif,.tiff,.svg,.avif,.jxl';
export const isJxlFile = (f: Blob) => f.type === 'image/jxl' || nameOf(f).endsWith('.jxl');

/**
 * Draw an SVG at a pixel size. With no size given it uses the size the file declares, or 1024 px wide for a file
 * that only has a viewBox. SVG is vector, so any size is sharp.
 */
export async function rasterSvg(file: Blob, width = 0): Promise<HTMLCanvasElement> {
  let text = await file.text();
  if (!/<svg[\s>]/i.test(text)) throw new Error('This file is not an SVG image.');
  const tag = /<svg[^>]*>/i.exec(text)![0];
  const attr = (n: string) => new RegExp(`\\s${n}\\s*=\\s*["']([^"']+)["']`, 'i').exec(tag)?.[1];
  const vb = attr('viewBox')?.trim().split(/[\s,]+/).map(Number);
  const px = (v?: string) => (v && /^[\d.]+(px)?$/.test(v.trim()) ? parseFloat(v) : 0);
  let w = px(attr('width')), h = px(attr('height'));
  if (!(w > 0 && h > 0)) {
    const ratio = vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? vb[2] / vb[3] : 1;
    w = w > 0 ? w : vb?.[2] && vb[2] >= 64 ? vb[2] : 1024; h = w / ratio;
  }
  const k = width > 0 ? width / w : 1, W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
  if (W * H > 100_000_000) throw new Error('That is too large to draw. Choose a smaller width.');
  // An <img> needs explicit dimensions on the root element to scale a vector file instead of cropping it.
  let root = tag.replace(/\s(width|height)\s*=\s*["'][^"']*["']/gi, '').replace(/<svg/i, `<svg width="${W}" height="${H}"`);
  if (!vb) root = root.replace(/<svg/i, `<svg viewBox="0 0 ${w} ${h}"`);
  if (!/xmlns\s*=/.test(root)) root = root.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  text = text.replace(tag, root);
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('This SVG could not be drawn. It may be damaged or refer to outside files.')); img.src = url; });
    const { canvas, ctx } = makeCanvas(W, H);
    ctx.drawImage(img, 0, 0, W, H);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}

/** Which of the formats with a decoder bundled in the app this file is, by its first bytes. */
async function bundledKind(file: Blob): Promise<'JPEG XL' | 'AVIF' | 'WebP' | ''> {
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer()), tag = String.fromCharCode(...head.subarray(4, 12));
    if ((head[0] === 0xff && head[1] === 0x0a) || tag === 'JXL \r\n\x87\n') return 'JPEG XL';
    if (/^ftypavi[fs]/.test(tag)) return 'AVIF';
    return String.fromCharCode(...head.subarray(8, 12)) === 'WEBP' ? 'WebP' : '';
  } catch { return ''; }
}
/** JPEG XL, AVIF and WebP through the decoders bundled with the app (in a worker), for browsers that cannot open them. */
async function bundledDecode(file: Blob): Promise<ImageBitmap | null> {
  try {
    if (!(await bundledKind(file))) return null;
    const { decodeJob } = await import('./_jobs');
    const p = await decodeJob(new Uint8Array(await file.arrayBuffer()));
    return await createImageBitmap(new ImageData(p.data as any, p.width, p.height));
  } catch { return null; }
}

/**
 * Decode with the browser when it can. SVG is drawn through an image element. JPEG XL (and AVIF where the browser
 * lacks it) is decoded on the device by the bundled decoders; formats neither can open (TIFF, HEIC) are decoded
 * by the backend when it is running, unless `deviceOnly` is set: then they are refused and nothing is sent.
 */
export async function decodeBitmap(file: Blob, opts: DecodeOpts = {}): Promise<ImageBitmap> {
  if (isSvg(file)) return createImageBitmap(await rasterSvg(file));
  try { return await createImageBitmap(file); }
  catch {
    const decoded = await bundledDecode(file);
    if (decoded) return decoded;
    if (isJxlFile(file)) throw new Error('This JPEG XL file could not be decoded. It may be damaged.');
    // JPEG XL, AVIF and WebP have decoders on this device: one they cannot open is damaged, and is not sent anywhere.
    const own = await bundledKind(file);
    if (own) throw new Error(`This ${own} file could not be decoded. It may be damaged.`);
    const kind = isHeic(file) ? 'HEIC' : isTiff(file) ? 'TIFF' : '';
    if (opts.deviceOnly) {
      if (kind) throw new Error(`This device cannot open ${kind} files by itself, and the setting keeps the file on this device, so it was not sent to the Devvy backend. Choose "Device, backend if needed" to let the backend decode it, or convert the file to JPG or PNG first.`);
      return loadBitmap(file);
    }
    const { serverDecode } = await import('./_backend');
    let r = null;
    try { r = await serverDecode(file); } catch (e) { if (kind) throw e; }
    if (r) { try { return await createImageBitmap(r.blob); } catch { /* fall through to the message */ } }
    if (kind) throw new Error(`This device cannot open ${kind} files by itself. Start the Devvy backend, which decodes them, and try again.`);
    return loadBitmap(file);
  }
}
export async function canvasOf(file: Blob, opts: DecodeOpts = {}) {
  const bmp = await decodeCached(file, opts);
  const c = makeCanvas(bmp.width, bmp.height);
  c.ctx.drawImage(bmp, 0, 0);
  return c;
}
/** Run `fn` over a copy of the file's pixels. If `fn` returns a new array it replaces the data. */
export async function editPixels(file: Blob, fn: (d: Uint8ClampedArray, w: number, h: number) => Uint8ClampedArray | void) {
  const { canvas, ctx } = await canvasOf(file);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const r = fn(img.data, canvas.width, canvas.height);
  if (r) img.data.set(r);
  ctx.putImageData(img, 0, 0);
  return canvas;
}
export function editCanvas(canvas: HTMLCanvasElement, fn: (d: Uint8ClampedArray, w: number, h: number) => Uint8ClampedArray | void) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const r = fn(img.data, canvas.width, canvas.height);
  if (r) img.data.set(r);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Downscale in halving steps so every source pixel contributes; a single large step would skip pixels. */
export function resizeHQ(src: Src, tw: number, th: number, smooth = true): HTMLCanvasElement {
  tw = Math.max(1, Math.round(tw)); th = Math.max(1, Math.round(th));
  let cur: Src = src, cw = src.width, ch = src.height;
  if (smooth) {
    while (cw / 2 >= tw && ch / 2 >= th) {
      const nw = Math.max(tw, Math.ceil(cw / 2)), nh = Math.max(th, Math.ceil(ch / 2));
      const step = makeCanvas(nw, nh);
      step.ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
      cur = step.canvas; cw = nw; ch = nh;
    }
  }
  const out = makeCanvas(tw, th);
  out.ctx.imageSmoothingEnabled = smooth;
  out.ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, tw, th);
  return out.canvas;
}

export function flatten(canvas: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const { canvas: out, ctx } = makeCanvas(canvas.width, canvas.height);
  ctx.fillStyle = color; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, 0, 0);
  return out;
}

export const quality: Extract<OptionSpec, { kind: 'range' }> = { id: 'quality', label: 'Quality', kind: 'range', min: 1, max: 100, default: 92, unit: '%', help: 'For JPEG, WebP, AVIF and JPEG XL output. PNG is lossless and ignores this.' };
export const q = (opt: OptValues) => Math.min(1, Math.max(0.01, (Number(opt.quality) || 92) / 100));
/** Output extension that keeps the source format. JPEG cannot hold transparency, so `alpha` switches it to PNG. */
export const outExt = (file: File, alpha = false) => { const e = extOf(file); return alpha && e === 'jpg' ? 'png' : e; };

export async function imageOut(canvas: HTMLCanvasElement, file: File, opt: OptValues, suffix: string, alpha = false): Promise<Output> {
  const ext = outExt(file, alpha);
  return { kind: 'image', blob: await canvasBlob(canvas, ext, q(opt)), filename: rename(file.name, suffix, ext) };
}

export const fileInput = [{ id: 'file', kind: 'file' as const, accept: IMAGE_ACCEPT, label: 'Image', hint: 'PNG, JPG, WebP, AVIF, JPEG XL, GIF, BMP and SVG open on the device. TIFF and HEIC are decoded by the backend.' }];

/* ---------- paths, backgrounds, text ---------- */

export function roundRectPath(ctx: C2D, x: number, y: number, w: number, h: number, r: number | [number, number, number, number]) {
  const m = Math.min(w, h) / 2;
  const [tl, tr, br, bl] = (Array.isArray(r) ? r : [r, r, r, r]).map((v) => Math.max(0, Math.min(v, m)));
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y); ctx.arcTo(x + w, y, x + w, y + tr, tr);
  ctx.lineTo(x + w, y + h - br); ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  ctx.lineTo(x + bl, y + h); ctx.arcTo(x, y + h, x, y + h - bl, bl);
  ctx.lineTo(x, y + tl); ctx.arcTo(x, y, x + tl, y, tl);
  ctx.closePath();
}

export interface Background { kind: string; color: string; color2: string; angle: number }
export function fillBackground(ctx: C2D, w: number, h: number, bg: Background) {
  if (bg.kind === 'transparent') return;
  if (bg.kind === 'gradient') {
    const a = ((bg.angle - 90) * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a);
    const len = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
    const g = ctx.createLinearGradient(w / 2 - dx * len, h / 2 - dy * len, w / 2 + dx * len, h / 2 + dy * len);
    g.addColorStop(0, bg.color); g.addColorStop(1, bg.color2);
    ctx.fillStyle = g;
  } else ctx.fillStyle = bg.color;
  ctx.fillRect(0, 0, w, h);
}

export const FONTS: Record<string, string> = {
  sans: 'Inter, "Helvetica Neue", Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"JetBrains Mono", Menlo, Consolas, monospace',
  impact: 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif',
  hand: '"Comic Sans MS", "Bradley Hand", cursive',
};
export const fontChoices = [
  { value: 'sans', label: 'Sans serif' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Monospace' },
  { value: 'impact', label: 'Impact' }, { value: 'hand', label: 'Handwriting' },
];
let loadedFonts = 0;
/**
 * Make a font file (TTF, OTF, WOFF or WOFF2) available to text drawn on images, for this visit only. The file is
 * read on this device and is not uploaded. Returns the entry added to `fontChoices`.
 */
export async function loadFontFile(file: File): Promise<{ value: string; label: string }> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') throw new Error('This browser cannot load font files.');
  const data = await file.arrayBuffer(), family = `DevvyLoaded${++loadedFonts}`;
  let label = file.name.replace(/\.[^.]+$/, '');
  try {
    // The font's own name reads better than the file name. WOFF2 is compressed in a way opentype.js cannot read; the file name stays.
    const font: any = (await import('opentype.js')).parse(data.slice(0));
    const name = font?.names?.fullName ?? font?.names?.fontFamily;
    label = (name && (name.en ?? Object.values(name)[0])) || label;
  } catch { /* keep the file name */ }
  const face = new FontFace(family, data);
  try { await face.load(); } catch { throw new Error('This file could not be read as a font. Use a TTF, OTF, WOFF or WOFF2 file.'); }
  (document.fonts as any).add(face);
  const entry = { value: `loaded:${family}`, label: `${label} (loaded)` };
  FONTS[entry.value] = `"${family}", ${FONTS.sans}`;
  fontChoices.push(entry);
  return entry;
}
export const fontOf = (family: string, px: number, bold = false, italic = false) =>
  `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}${Math.max(1, px)}px ${FONTS[family] ?? FONTS.sans}`;

/* ---------- window and device frames ---------- */

export interface FrameOpts { kind: string; dark?: boolean; title?: string; url?: string; radius?: number }
const UI_FONT = '-apple-system, "SF Pro Text", "Segoe UI", Inter, Arial, sans-serif';

function lights(ctx: C2D, x: number, cy: number, s: number) {
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + i * 20 * s, cy, 6 * s, 0, Math.PI * 2); ctx.fill(); });
}
function fitText(ctx: C2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}...`).width > max) t = t.slice(0, -1);
  return `${t}...`;
}

/** Draw the image inside a window or device frame. The result has a transparent surround. */
export function drawFrame(img: Src, f: FrameOpts): HTMLCanvasElement {
  const iw = img.width, ih = img.height, dark = !!f.dark;
  const s = Math.min(3, Math.max(0.6, iw / 1100));
  if (f.kind === 'macos' || f.kind === 'browser' || f.kind === 'windows') {
    const bar = Math.round((f.kind === 'browser' ? 46 : f.kind === 'macos' ? 38 : 34) * s);
    const { canvas, ctx } = makeCanvas(iw, ih + bar);
    roundRectPath(ctx, 0, 0, iw, ih + bar, (f.kind === 'windows' ? 8 : 10) * s);
    ctx.save(); ctx.clip();
    ctx.fillStyle = dark ? '#18181a' : '#ffffff'; ctx.fillRect(0, 0, iw, ih + bar);
    ctx.fillStyle = f.kind === 'windows' ? (dark ? '#202020' : '#f3f3f3') : (dark ? '#2a2a2d' : '#e9e9eb');
    ctx.fillRect(0, 0, iw, bar);
    ctx.drawImage(img, 0, bar);
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)'; ctx.fillRect(0, bar - Math.max(1, Math.round(s)), iw, Math.max(1, Math.round(s)));
    ctx.textBaseline = 'middle';
    const ink = dark ? '#d4d4d8' : '#3f3f46';
    if (f.kind === 'windows') {
      ctx.font = `${12.5 * s}px ${UI_FONT}`; ctx.fillStyle = ink; ctx.textAlign = 'left';
      const cell = 46 * s;
      if (f.title) ctx.fillText(fitText(ctx, f.title, iw - cell * 3 - 28 * s), 14 * s, bar / 2);
      ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1, s); const g = 5 * s, cy = bar / 2;
      let cx = iw - cell * 2.5;
      ctx.beginPath(); ctx.moveTo(cx - g, cy); ctx.lineTo(cx + g, cy); ctx.stroke();
      cx += cell; ctx.strokeRect(cx - g, cy - g, g * 2, g * 2);
      cx += cell; ctx.beginPath(); ctx.moveTo(cx - g, cy - g); ctx.lineTo(cx + g, cy + g); ctx.moveTo(cx + g, cy - g); ctx.lineTo(cx - g, cy + g); ctx.stroke();
    } else {
      lights(ctx, 20 * s, bar / 2, s);
      ctx.textAlign = 'center';
      if (f.kind === 'browser') {
        const left = 88 * s, pw = Math.max(40 * s, Math.min(iw - left - 24 * s, iw * 0.62)), px = Math.max(left, (iw - pw) / 2), ph = 26 * s;
        ctx.fillStyle = dark ? '#161618' : '#ffffff';
        roundRectPath(ctx, px, (bar - ph) / 2, pw, ph, ph / 2); ctx.fill();
        ctx.font = `${12.5 * s}px ${UI_FONT}`; ctx.fillStyle = dark ? '#a1a1aa' : '#52525b';
        if (f.url) ctx.fillText(fitText(ctx, f.url, pw - 24 * s), px + pw / 2, bar / 2 + s * 0.5);
      } else if (f.title) {
        ctx.font = `600 ${13 * s}px ${UI_FONT}`; ctx.fillStyle = ink;
        ctx.fillText(fitText(ctx, f.title, iw - 180 * s), iw / 2, bar / 2 + s * 0.5);
      }
    }
    ctx.restore();
    return canvas;
  }
  if (f.kind === 'phone') {
    const bezel = Math.max(4, Math.round(iw * 0.035)), btn = Math.max(2, Math.round(iw * 0.008)), R = iw * 0.17;
    const W = iw + bezel * 2 + btn * 2, H = ih + bezel * 2;
    const { canvas, ctx } = makeCanvas(W, H);
    const body = dark ? '#0b0b0d' : '#e4e4e7', edge = dark ? '#3f3f46' : '#a1a1aa';
    ctx.fillStyle = edge;
    ctx.fillRect(0, H * 0.2, btn * 2, H * 0.06); ctx.fillRect(0, H * 0.29, btn * 2, H * 0.09); ctx.fillRect(W - btn * 2, H * 0.26, btn * 2, H * 0.12);
    roundRectPath(ctx, btn, 0, W - btn * 2, H, R); ctx.fillStyle = edge; ctx.fill();
    const rim = Math.max(1, bezel * 0.14);
    roundRectPath(ctx, btn + rim, rim, W - btn * 2 - rim * 2, H - rim * 2, R - rim); ctx.fillStyle = body; ctx.fill();
    ctx.save();
    roundRectPath(ctx, btn + bezel, bezel, iw, ih, Math.max(0, R - bezel)); ctx.clip();
    ctx.fillStyle = '#000'; ctx.fillRect(btn + bezel, bezel, iw, ih);
    ctx.drawImage(img, btn + bezel, bezel);
    ctx.restore();
    const pillW = iw * 0.29, pillH = iw * 0.08;
    roundRectPath(ctx, (W - pillW) / 2, bezel + iw * 0.028, pillW, pillH, pillH / 2); ctx.fillStyle = '#000'; ctx.fill();
    return canvas;
  }
  if (f.kind === 'laptop') {
    const bezel = Math.max(4, Math.round(iw * 0.022)), lidW = iw + bezel * 2, lidH = ih + bezel * 2;
    const W = Math.round(lidW * 1.2), baseH = Math.max(6, Math.round(iw * 0.03)), lx = Math.round((W - lidW) / 2);
    const { canvas, ctx } = makeCanvas(W, lidH + baseH);
    roundRectPath(ctx, lx, 0, lidW, lidH, [iw * 0.022, iw * 0.022, 0, 0]); ctx.fillStyle = dark ? '#3f3f46' : '#9ca3af'; ctx.fill();
    const rim = Math.max(1, bezel * 0.12);
    roundRectPath(ctx, lx + rim, rim, lidW - rim * 2, lidH - rim, [iw * 0.02, iw * 0.02, 0, 0]); ctx.fillStyle = '#0b0b0d'; ctx.fill();
    ctx.drawImage(img, lx + bezel, bezel);
    ctx.fillStyle = '#27272a'; ctx.beginPath(); ctx.arc(W / 2, bezel / 2, Math.max(1, bezel * 0.14), 0, Math.PI * 2); ctx.fill();
    const g = ctx.createLinearGradient(0, lidH, 0, lidH + baseH);
    if (dark) { g.addColorStop(0, '#52525b'); g.addColorStop(0.35, '#3f3f46'); g.addColorStop(1, '#18181b'); }
    else { g.addColorStop(0, '#e5e7eb'); g.addColorStop(0.35, '#d1d5db'); g.addColorStop(1, '#9ca3af'); }
    roundRectPath(ctx, 0, lidH, W, baseH, [0, 0, baseH * 0.9, baseH * 0.9]); ctx.fillStyle = g; ctx.fill();
    const nw = W * 0.14;
    roundRectPath(ctx, (W - nw) / 2, lidH, nw, baseH * 0.32, [0, 0, baseH * 0.3, baseH * 0.3]); ctx.fillStyle = dark ? '#27272a' : '#9ca3af'; ctx.fill();
    return canvas;
  }
  const { canvas, ctx } = makeCanvas(iw, ih);
  if (f.radius && f.radius > 0) { roundRectPath(ctx, 0, 0, iw, ih, f.radius); ctx.clip(); }
  ctx.drawImage(img, 0, 0);
  return canvas;
}

/** Place a framed shot on a background with padding and a drop shadow. */
export function composeShot(framed: HTMLCanvasElement, o: { padding: number; shadow: number; bg: Background; width?: number; height?: number }): HTMLCanvasElement {
  const pad = Math.max(0, Math.round(o.padding));
  const W = Math.max(o.width ?? 0, framed.width + pad * 2), H = Math.max(o.height ?? 0, framed.height + pad * 2);
  const { canvas, ctx } = makeCanvas(W, H);
  fillBackground(ctx, W, H, o.bg);
  const x = Math.round((W - framed.width) / 2), y = Math.round((H - framed.height) / 2);
  if (o.shadow > 0) {
    const k = o.shadow / 100, unit = Math.max(framed.width, framed.height) / 1000;
    ctx.shadowColor = `rgba(0,0,0,${0.2 + 0.35 * k})`; ctx.shadowBlur = 60 * k * unit + 4; ctx.shadowOffsetY = 24 * k * unit;
  }
  ctx.drawImage(framed, x, y);
  return canvas;
}

export const canvasToBytes = async (canvas: HTMLCanvasElement, type = 'png', quality = 0.92) => new Uint8Array(await (await canvasBlob(canvas, type, quality)).arrayBuffer());
