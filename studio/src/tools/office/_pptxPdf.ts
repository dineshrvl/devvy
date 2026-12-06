/** PowerPoint to PDF and to slide images, with the best engine that is reachable. Import inside `run`. */
import type { ApiClient } from '~/platform/api';
import type { Rendered } from '~/tools/pdf/_office';

export const ENGINE_NOTES = {
  libreoffice: 'LibreOffice on the Devvy backend: layout close to PowerPoint, text can be selected.',
  browser: 'Slides drawn on this device, printed by the backend\'s browser engine: text can be selected; some effects and fonts differ from PowerPoint.',
  raster: 'Slides drawn on this device and saved as page images: text cannot be selected; some effects and fonts differ from PowerPoint.',
} as const;

async function libreOffice(file: Blob, api: ApiClient, signal: AbortSignal): Promise<Blob | null> {
  let ok = false;
  try { ok = !!(await api.json<{ libreoffice?: boolean }>('GET', '/studio/office/status', undefined, signal)).libreoffice; }
  catch (e) { if ((e as Error)?.name === 'AbortError') throw e; return null; }
  if (!ok) return null;
  const form = new FormData();
  form.append('file', file, (file as File).name || 'slides.pptx');
  try { return await api.blob('/studio/office/to-pdf', form, signal); }
  catch (e) { if ((e as Error)?.name === 'AbortError') throw e; return null; }
}

/**
 * Convert a .pptx to PDF. Tries LibreOffice on the backend, then slides rendered here and printed by the
 * backend's browser engine, then slides rendered here as page images. `engine` says which one was used.
 */
export async function pptxToPdfBlob(file: Blob, api: ApiClient, signal: AbortSignal): Promise<{ blob: Blob; engine: string }> {
  const viaOffice = await libreOffice(file, api, signal);
  if (viaOffice) return { blob: viaOffice, engine: ENGINE_NOTES.libreoffice };
  const O = await import('~/tools/pdf/_office');
  const r = await O.renderPptx(file);
  try {
    const { htmlToPdf } = await import('~/tools/_shared/pdf-export');
    let printed: Blob | null = null;
    try { printed = await htmlToPdf(api, r.html, { useCssPage: true, marginMm: 0 }, signal); }
    catch (e) { if ((e as Error)?.name === 'AbortError') throw e; printed = null; }
    if (printed) return { blob: printed, engine: ENGINE_NOTES.browser };
    const out = await O.rasterPdf(r, signal);
    return { blob: out.blob, engine: ENGINE_NOTES.raster };
  } finally { r.dispose(); }
}

/** Render every slide off screen. Call `dispose()` on the result when done. */
export async function renderSlides(file: Blob): Promise<Rendered> {
  return (await import('~/tools/pdf/_office')).renderPptx(file);
}
/** One rendered slide as a canvas of the given pixel width. */
export async function slideCanvas(r: Rendered, index: number, widthPx: number, background = '#ffffff'): Promise<HTMLCanvasElement> {
  const { default: html2canvas } = await import('html2canvas');
  const el = r.pages[index];
  const w = el.offsetWidth || parseFloat(el.style.width) || 960;
  return html2canvas(el, { scale: Math.max(0.1, widthPx / w), backgroundColor: background, logging: false, useCORS: false });
}
export function canvasBlob(canvas: HTMLCanvasElement, type: 'image/png' | 'image/jpeg', quality = 0.92): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('The slide could not be encoded as an image.'))), type, quality));
}
