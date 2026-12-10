/**
 * Design Studio exports: PNG / JPG (1-3×, transparent PNG, kept under a platform's size limit), SVG, a
 * print PDF (vector, selectable text in the bundled fonts, optional bleed and crop marks, every page), a GIF
 * or MP4 slideshow of the pages, and a ZIP of every page. Everything runs on the device.
 */
import { baseline, layoutText, lineX, renderPage, solid } from './render';
import { fontBytes, fontFaceCss, fileFor, fontInfo, loadFonts } from './fonts';
import type { Design, El, Page, TextEl } from './model';

export const PX_TO_PT = 0.75;
/** 3 mm, the usual print bleed, in CSS px. */
export const BLEED_PX = (3 / 25.4) * 96;
/** Room outside the bleed for crop marks (about 6 mm). */
export const MARKS_PX = (6 / 25.4) * 96;

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-').slice(0, 60) || 'design';
export const fileBase = (d: Design, i?: number) => `${safeName(d.name)}${i != null && d.pages.length > 1 ? `-page-${i + 1}` : ''}`;

/** SVG markup of a page as a standalone file: pictures and the bundled fonts it uses are embedded. */
export async function pageSvg(d: Design, page: Page, o: { transparent?: boolean; bleed?: number } = {}): Promise<string> {
  const css = await fontFaceCss({ pages: [page] });
  return renderPage(d, page, { css, transparent: o.transparent, bleed: o.bleed });
}

async function svgToCanvas(svg: string, w: number, h: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'sync';
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('This browser cannot draw the design (no canvas).');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}
const toBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode the image.'))), type, q));

/** A page drawn on a canvas at a scale (1 = design pixels). */
export async function pageCanvas(d: Design, page: Page, scale = 1, o: { transparent?: boolean; bleed?: number; svg?: string } = {}): Promise<HTMLCanvasElement> {
  await loadFonts({ pages: [page] });
  const b = o.bleed ?? 0;
  const css = await fontFaceCss({ pages: [page] });
  const svg = o.svg ?? renderPage(d, page, { css, transparent: o.transparent, bleed: b, width: (d.w + b * 2) * scale, height: (d.h + b * 2) * scale });
  return svgToCanvas(svg, (d.w + b * 2) * scale, (d.h + b * 2) * scale);
}

export interface ImageExport { blob: Blob; note?: string }
/** PNG or JPG of a page. With `maxBytes`, lowers JPG quality (or turns a PNG into a JPG, then shrinks it) to fit. */
export async function pageImage(d: Design, page: Page, type: 'png' | 'jpg', scale: number, o: { transparent?: boolean; maxBytes?: number } = {}): Promise<ImageExport> {
  const transparent = type === 'png' && !!o.transparent;
  const c = await pageCanvas(d, page, scale, { transparent });
  if (type === 'jpg') { const ctx = c.getContext('2d')!; ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
  let blob = await toBlob(c, type === 'png' ? 'image/png' : 'image/jpeg', 0.92);
  if (!o.maxBytes || blob.size <= o.maxBytes) return { blob };
  const limit = `${Math.round(o.maxBytes / 100_000) / 10} MB`;
  if (type === 'png' && transparent) return { blob, note: `This PNG is over the ${limit} limit. Export a JPG, which can be made smaller.` };
  let cur = c;
  if (type === 'png') { const ctx = cur.getContext('2d')!; ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cur.width, cur.height); }
  for (const k of [1, 0.85, 0.7, 0.5]) {
    if (k < 1) { const s = document.createElement('canvas'); s.width = Math.round(c.width * k); s.height = Math.round(c.height * k); s.getContext('2d')!.drawImage(c, 0, 0, s.width, s.height); cur = s; }
    for (const q of [0.9, 0.8, 0.7, 0.6, 0.5]) {
      blob = await toBlob(cur, 'image/jpeg', q);
      if (blob.size <= o.maxBytes) return { blob, note: `Saved as JPG at quality ${Math.round(q * 100)}${k < 1 ? ` and ${Math.round(k * 100)}% size` : ''} to stay under ${limit}.` };
    }
  }
  return { blob, note: `Could not get under ${limit}; this is the smallest version.` };
}

/* ---------- PDF ---------- */

/** Can this text box be written as real (vector, selectable) PDF text? Otherwise it is drawn as a picture. */
export function vectorText(e: El): e is TextEl {
  if (e.type !== 'text' || e.hidden) return false;
  return !!fileFor(e.font, e.weight) && !e.curve && !e.outline && !e.highlight && !e.shadow && !e.letterSpacing && !e.flipX && !e.flipY
    && typeof e.color === 'string' && (!e.blend || e.blend === 'normal') && !e.italic;
}

function parseColour(c: string): { r: number; g: number; b: number; a: number } {
  const s = c.trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((x) => x + x).join('');
    const v = parseInt(h.slice(0, 6), 16);
    return { r: (v >> 16) / 255, g: ((v >> 8) & 255) / 255, b: (v & 255) / 255, a: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
  }
  m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0] / 255, g: p[1] / 255, b: p[2] / 255, a: p[3] ?? 1 }; }
  return { r: 0, g: 0, b: 0, a: 1 };
}

export interface PdfOptions {
  bleed?: boolean; marks?: boolean; pages?: number[];
  /** Pixels per design pixel for the picture layers (default: about 300 dpi). */
  scale?: number;
  /** Draw an SVG as PNG bytes (tests pass their own; the browser uses a canvas). */
  raster?: (svg: string, w: number, h: number) => Promise<Uint8Array>;
  /** The bytes of a bundled font (tests read them from disk). */
  fontData?: (id: string, weight: number) => Promise<ArrayBuffer> | null;
}
const canvasRaster = async (svg: string, w: number, h: number) => new Uint8Array(await (await toBlob(await svgToCanvas(svg, w, h), 'image/png')).arrayBuffer());

/** A PDF of the design: one PDF page per design page, at the design's size (1 px = 0.75 pt). */
export async function designPdf(d: Design, o: PdfOptions = {}): Promise<Blob> {
  const [{ PDFDocument, rgb, degrees }, fontkit] = await Promise.all([import('pdf-lib'), import('@pdf-lib/fontkit').then((m) => m.default)]);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(d.name);
  pdf.setCreator('Devvy Design Studio');
  const b = o.bleed ? BLEED_PX : 0, mk = o.marks ? MARKS_PX : 0, off = b + mk;
  const fonts = new Map<string, Awaited<ReturnType<typeof pdf.embedFont>>>();
  const fontFor = async (e: TextEl) => {
    const f = fileFor(e.font, e.weight)!, key = `${e.font}@${f.weight}`;
    if (!fonts.has(key)) fonts.set(key, await pdf.embedFont(new Uint8Array(await (o.fontData ?? fontBytes)(e.font, e.weight)!), { subset: true }));
    return fonts.get(key)!;
  };
  const pages = (o.pages ?? d.pages.map((_, i) => i)).map((i) => d.pages[i]).filter(Boolean);
  const maxPx = 4096 * 4096;
  for (const page of pages) {
    if (!o.raster) await loadFonts({ pages: [page] });
    const W = d.w + off * 2, H = d.h + off * 2;
    const pp = pdf.addPage([W * PX_TO_PT, H * PX_TO_PT]);
    const box = (inset: number) => [inset * PX_TO_PT, inset * PX_TO_PT, (W - inset * 2) * PX_TO_PT, (H - inset * 2) * PX_TO_PT] as const;
    pp.setTrimBox(...box(off));
    if (b) pp.setBleedBox(...box(mk));
    // Which text goes in as text: the font must cover every character.
    const vec = new Set<string>();
    for (const e of page.els) {
      if (!vectorText(e)) continue;
      try {
        const font = await fontFor(e), set = new Set(font.getCharacterSet());
        const text = e.upper ? e.text.toUpperCase() : e.text;
        if ([...text.replace(/\s/g, '')].every((ch) => set.has(ch.codePointAt(0)!))) vec.add(e.id);
      } catch { /* drawn as a picture */ }
    }
    // Layers in stacking order: runs of picture elements, and text boxes between them.
    const runs: { vector: boolean; els: El[] }[] = [];
    for (const e of page.els) {
      const v = vec.has(e.id), last = runs[runs.length - 1];
      if (last && last.vector === v && !v) last.els.push(e); else runs.push({ vector: v, els: [e] });
    }
    if (!runs.length || runs[0].vector) runs.unshift({ vector: false, els: [] });
    const css = o.raster ? '' : await fontFaceCss({ pages: [page] });
    let scale = o.scale ?? 300 / 96;
    while ((W - mk * 2) * (H - mk * 2) * scale * scale > maxPx && scale > 1) scale -= 0.25;
    for (const [ri, run] of runs.entries()) {
      if (!run.vector) {
        if (ri > 0 && !run.els.some((e) => !e.hidden)) continue;
        const ids = new Set(run.els.map((e) => e.id));
        const svg = renderPage(d, page, { css, bleed: b, only: (e) => ids.has(e.id), noBg: ri > 0, width: (d.w + b * 2) * scale, height: (d.h + b * 2) * scale });
        const png = await pdf.embedPng(await (o.raster ?? canvasRaster)(svg, (d.w + b * 2) * scale, (d.h + b * 2) * scale));
        pp.drawImage(png, { x: mk * PX_TO_PT, y: mk * PX_TO_PT, width: (d.w + b * 2) * PX_TO_PT, height: (d.h + b * 2) * PX_TO_PT });
        continue;
      }
      const e = run.els[0] as TextEl;
      const font = await fontFor(e);
      const { lines } = layoutText(e);
      const col = parseColour(solid(e.color));
      const cx = e.x + e.w / 2, cy = e.y + e.h / 2, a = (e.rot * Math.PI) / 180;
      lines.forEach((l, i) => {
        if (!l.text.trim()) return;
        const wPdf = font.widthOfTextAtSize(l.text, e.size);
        const lx = e.x + lineX(e, wPdf), ly = e.y + baseline(e, i);
        const rx = cx + (lx - cx) * Math.cos(a) - (ly - cy) * Math.sin(a), ry = cy + (lx - cx) * Math.sin(a) + (ly - cy) * Math.cos(a);
        const opts = { x: (rx + off) * PX_TO_PT, y: (H - (ry + off)) * PX_TO_PT, size: e.size * PX_TO_PT, font, color: rgb(col.r, col.g, col.b), opacity: col.a * (e.opacity ?? 1), rotate: degrees(-e.rot) };
        pp.drawText(l.text, opts);
        if (e.underline) {
          const uy = ly + e.size * 0.12, ux2 = lx + wPdf;
          const rot = (x: number, y: number) => [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)];
          const [x1, y1] = rot(lx, uy), [x2, y2] = rot(ux2, uy);
          pp.drawLine({ start: { x: (x1 + off) * PX_TO_PT, y: (H - y1 - off) * PX_TO_PT }, end: { x: (x2 + off) * PX_TO_PT, y: (H - y2 - off) * PX_TO_PT }, thickness: Math.max(0.5, e.size * 0.06) * PX_TO_PT, color: rgb(col.r, col.g, col.b), opacity: col.a * (e.opacity ?? 1) });
        }
      });
    }
    if (mk) {
      const k = PX_TO_PT, black = rgb(0, 0, 0), t = 0.5, gap = b + 2;
      const xs = [off, off + d.w], ys = [off, off + d.h];
      for (const x of xs) for (const y of ys) {
        const sx = x === off ? -1 : 1, sy = y === off ? -1 : 1;
        pp.drawLine({ start: { x: (x + sx * gap) * k, y: (H - y) * k }, end: { x: (x + sx * (off - 1)) * k, y: (H - y) * k }, thickness: t, color: black });
        pp.drawLine({ start: { x: x * k, y: (H - (y + sy * gap)) * k }, end: { x: x * k, y: (H - (y + sy * (off - 1))) * k }, thickness: t, color: black });
      }
    }
  }
  return new Blob([(await pdf.save()) as BlobPart], { type: 'application/pdf' });
}

/* ---------- animation ---------- */

const fitScale = (d: Design, max: number) => Math.min(1, max / Math.max(d.w, d.h));

/** An animated GIF: each page in turn, for its duration (default 2 s), looping. */
export async function slideshowGif(d: Design, maxSide = 800, onProgress?: (done: number, total: number) => void): Promise<Blob> {
  // @ts-ignore gifenc ships no type declarations
  const { GIFEncoder, quantize, applyPalette } = (await import('gifenc')) as any;
  const gif = GIFEncoder(), s = fitScale(d, maxSide);
  for (const [i, page] of d.pages.entries()) {
    const c = await pageCanvas(d, page, s);
    const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    const palette = quantize(data, 256), index = applyPalette(data, palette);
    gif.writeFrame(index, c.width, c.height, { palette, delay: Math.round((page.dur ?? 2) * 1000), repeat: i === 0 ? 0 : undefined });
    onProgress?.(i + 1, d.pages.length);
  }
  gif.finish();
  return new Blob([gif.bytes() as BlobPart], { type: 'image/gif' });
}

/** Can this browser encode MP4 (H.264) video? */
export async function canMakeVideo(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  try { const m = await import('mediabunny'); return await m.canEncodeVideo('avc', { width: 1280, height: 720 }); } catch { return false; }
}

/** An MP4 slideshow: each page for its duration, with a short cross-fade between pages. */
export async function slideshowMp4(d: Design, maxSide = 1920, onProgress?: (done: number, total: number) => void): Promise<Blob> {
  const m = await import('mediabunny');
  const s = fitScale(d, maxSide);
  const w = Math.round((d.w * s) / 2) * 2, h = Math.round((d.h * s) / 2) * 2;
  const frames = await Promise.all(d.pages.map((p) => pageCanvas(d, p, s)));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const output = new m.Output({ format: new m.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new m.BufferTarget() });
  const source = new m.CanvasSource(canvas, { codec: 'avc', bitrate: m.QUALITY_HIGH });
  const fps = 30;
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  let t = 0;
  const fade = 0.4;
  for (const [i, page] of d.pages.entries()) {
    const dur = page.dur ?? 2, n = Math.max(1, Math.round(dur * fps));
    for (let f = 0; f < n; f++) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      const prev = i > 0 ? frames[i - 1] : null, k = prev ? Math.min(1, f / (fade * fps)) : 1;
      if (prev && k < 1) { ctx.globalAlpha = 1; ctx.drawImage(prev, 0, 0, w, h); }
      ctx.globalAlpha = k;
      ctx.drawImage(frames[i], 0, 0, w, h);
      ctx.globalAlpha = 1;
      await source.add(t, 1 / fps);
      t += 1 / fps;
    }
    onProgress?.(i + 1, d.pages.length);
  }
  await output.finalize();
  const buf = (output.target as InstanceType<typeof m.BufferTarget>).buffer;
  if (!buf) throw new Error('The video could not be made.');
  return new Blob([buf], { type: 'video/mp4' });
}

/** A ZIP of files. */
export async function zipFiles(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const { zipSync } = await import('fflate');
  const entries: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  for (const f of files) {
    let name = f.name, k = 2;
    while (used.has(name)) name = f.name.replace(/(\.[^.]+)?$/, `-${k++}$1`);
    used.add(name);
    entries[name] = new Uint8Array(await f.blob.arrayBuffer());
  }
  return new Blob([zipSync(entries, { level: 0 }) as BlobPart], { type: 'application/zip' });
}

export const fontNote = (d: Design) => {
  const system = new Set<string>();
  for (const p of d.pages) for (const e of p.els) if (e.type === 'text' && !fileFor(e.font, e.weight)) system.add(fontInfo(e.font).family);
  return system.size ? `Text in ${[...system].join(', ')} is drawn as a picture in the PDF, because those fonts are on this device only.` : '';
};
