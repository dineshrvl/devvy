/** pdf.js helpers: rendering and text extraction. Import with `await import('./_pdfjs')` inside `run` or an effect. */
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

import { configurePdfWorker, pdfAssetsUrl } from '~/lib/pdfWorker';
import { checkPassword } from './_password';

configurePdfWorker(pdfjs, workerUrl);

export type { PDFDocumentProxy, PDFPageProxy };

const ASSETS = pdfAssetsUrl();
/**
 * Everything pdf.js needs for full fidelity, served from `public/pdfjs/`: predefined CMaps (CJK text),
 * the 14 standard fonts for files that do not embed them, the wasm decoders for JPEG 2000 and JBIG2
 * images and colour management, and the fallback ICC profile.
 */
export const PDFJS_ASSETS = {
  cMapUrl: `${ASSETS}cmaps/`, cMapPacked: true, standardFontDataUrl: `${ASSETS}standard_fonts/`,
  wasmUrl: `${ASSETS}wasm/`, iccUrl: `${ASSETS}iccs/`,
} as const;

export async function openPdf(src: Blob | Uint8Array | ArrayBuffer, password?: string): Promise<PDFDocumentProxy> {
  const raw = src instanceof Blob ? new Uint8Array(await src.arrayBuffer()) : src instanceof Uint8Array ? src : new Uint8Array(src);
  // pdf.js takes ownership of the buffer, so hand it a copy.
  const data = raw.slice();
  try {
    return await pdfjs.getDocument({ data, password, fontExtraProperties: true, ...PDFJS_ASSETS }).promise;
  } catch (e) {
    const name = (e as Error)?.name ?? '';
    if (name === 'PasswordException') throw new Error(password ? 'That password is not correct.' : 'This PDF is password protected. Remove the password with the Unlock tool first.');
    throw new Error('This file could not be read as a PDF. It may be damaged or not a PDF at all.');
  }
}

/** Whether a PDF opens with this password: see `checkPassword`. */
export const passwordCheck = (src: Blob, password: string) =>
  checkPassword(src, password, (data, pw) => pdfjs.getDocument({ data, password: pw, ...PDFJS_ASSETS }));

/** Render a page to a new canvas. Scale 1 is 72 DPI. */
export async function renderPage(page: PDFPageProxy, scale: number, background = '#ffffff'): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  if (canvas.width * canvas.height > 80_000_000) throw new Error('That scale makes the page too large to render. Lower the DPI.');
  const ctx = canvas.getContext('2d')!;
  await page.render({ canvas, canvasContext: ctx, viewport, background }).promise;
  return canvas;
}

export interface TextItem { str: string; x: number; y: number; width: number; height: number; fontName: string; eol: boolean; family?: string; bold?: boolean; italic?: boolean; angle?: number }

/** Text runs of a page with positions in points, origin top left of the unrotated viewport. */
export async function pageItems(page: PDFPageProxy): Promise<{ items: TextItem[]; width: number; height: number }> {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items: TextItem[] = [];
  for (const it of content.items as any[]) {
    if (typeof it.str !== 'string') continue;
    const t = pdfjs.Util.transform(viewport.transform, it.transform);
    const height = Math.hypot(t[2], t[3]) || it.height || 0;
    const st = (content.styles as Record<string, { fontFamily?: string }>)[it.fontName] ?? {};
    let bold = false, italic = false;
    try {
      const f = it.fontName && page.commonObjs.has(it.fontName) ? page.commonObjs.get(it.fontName) : null;
      if (f) { bold = !!f.bold || !!f.black || /bold|black|heavy/i.test(f.name ?? ''); italic = !!f.italic || /italic|oblique/i.test(f.name ?? ''); }
    } catch { /* font not loaded yet */ }
    const angle = Math.atan2(t[1], t[0]);
    // A rotated run starts at its own baseline origin; upright text is placed by its top edge.
    const upright = Math.abs(angle) < 0.01;
    items.push({ str: it.str, x: t[4], y: upright ? t[5] - height : t[5], width: it.width, height, fontName: it.fontName ?? '', eol: !!it.hasEOL, family: st.fontFamily, bold, italic, angle: upright ? 0 : angle });
  }
  return { items, width: viewport.width, height: viewport.height };
}

/** Plain text of a page, one line per text line. */
export async function pageText(page: PDFPageProxy): Promise<string> {
  const content = await page.getTextContent();
  let out = '';
  for (const it of content.items as any[]) {
    if (typeof it.str !== 'string') continue;
    out += it.str;
    if (it.hasEOL) out += '\n';
  }
  return out.replace(/[ \t]+\n/g, '\n').trim();
}

export async function allText(pdf: PDFDocumentProxy, signal?: AbortSignal): Promise<string[]> {
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    signal?.throwIfAborted();
    pages.push(await pageText(await pdf.getPage(i)));
  }
  return pages;
}

/** Release a document and its worker memory. */
export async function closePdf(pdf: PDFDocumentProxy): Promise<void> {
  try { await pdf.loadingTask.destroy(); } catch { /* already closed */ }
}

export interface PlacedImage { id: string; width: number; height: number; matrix: number[]; inline?: unknown }

/** Where each image of a page is drawn. `matrix` maps the image's unit square to viewport units at `scale`. */
export async function pageImagePlacements(page: PDFPageProxy, scale = 1): Promise<PlacedImage[]> {
  const { walkImageOps } = await import('./_pages');
  const ops = await page.getOperatorList();
  const vt = page.getViewport({ scale }).transform;
  return walkImageOps(ops.fnArray as unknown as number[], ops.argsArray as unknown[][], pdfjs.OPS as unknown as Record<string, number>)
    .map((p) => ({ ...p, matrix: pdfjs.Util.transform(vt, p.matrix) as number[] }));
}

/** The decoded pixels of an image named in a page's operator list, drawn onto a canvas. */
export async function imageCanvas(page: PDFPageProxy, image: string | object): Promise<HTMLCanvasElement | null> {
  const obj: any = typeof image !== 'string' ? image : await new Promise((resolve) => {
    const store = image.startsWith('g_') ? page.commonObjs : page.objs;
    const timer = setTimeout(() => resolve(null), 8000);
    try { store.get(image, (o: unknown) => { clearTimeout(timer); resolve(o); }); } catch { clearTimeout(timer); resolve(null); }
  });
  if (!obj || !obj.width || !obj.height) return null;
  const canvas = document.createElement('canvas');
  canvas.width = obj.width; canvas.height = obj.height;
  const ctx = canvas.getContext('2d')!;
  if (obj.bitmap) { ctx.drawImage(obj.bitmap, 0, 0); return canvas; }
  if (!obj.data) return null;
  const px = obj.width * obj.height;
  const out = ctx.createImageData(obj.width, obj.height);
  const d: Uint8Array = obj.data;
  if (obj.kind === 3 || d.length === px * 4) out.data.set(d.subarray(0, px * 4));
  else if (obj.kind === 2 || d.length === px * 3) for (let i = 0, o = 0; i < px * 3; i += 3, o += 4) { out.data[o] = d[i]; out.data[o + 1] = d[i + 1]; out.data[o + 2] = d[i + 2]; out.data[o + 3] = 255; }
  else {
    const row = (obj.width + 7) >> 3;
    for (let y = 0; y < obj.height; y++) for (let x = 0; x < obj.width; x++) {
      const v = (d[y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0, o = (y * obj.width + x) * 4;
      out.data[o] = out.data[o + 1] = out.data[o + 2] = v; out.data[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}

/** True when a page has almost no real text, which is how a scan looks. */
export async function needsOcr(page: PDFPageProxy, minChars = 12): Promise<boolean> {
  const content = await page.getTextContent();
  let n = 0;
  for (const it of content.items as any[]) { if (typeof it.str === 'string') n += it.str.replace(/\s/g, '').length; if (n >= minChars) return false; }
  return true;
}

export async function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('The page could not be encoded as an image.'))), type, quality));
}
