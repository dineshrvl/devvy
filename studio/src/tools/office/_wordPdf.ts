/** Word to PDF with the best engine that is reachable. Import inside `run`. */
import type { ApiClient } from '~/platform/api';

export const PDF_ENGINES = {
  libreoffice: 'LibreOffice on the Devvy backend: layout matches the original closely and the text can be selected.',
  browser: 'Rendered on this device and printed by the backend\'s browser engine: fonts, tables, pictures, headers and footers are kept and the text can be selected.',
  raster: 'Rendered on this device as page images: the look is kept but the text cannot be selected or searched.',
  text: 'Re-flowed on this device from the document\'s text, headings, lists, tables and pictures: the text can be selected, but fonts, columns, headers and footers are not reproduced.',
} as const;
export type PdfEngine = keyof typeof PDF_ENGINES;

/**
 * Convert a .docx to PDF. With `prefer` 'auto' it tries, in order: LibreOffice on the backend (only when it is
 * installed there), the document rendered here and printed by the backend's browser engine, the rendered pages as
 * images, and finally a plain re-flow of the content. With 'device' the file never leaves this device: only the last
 * two are tried. `engine` in the result says in words which one was used.
 */
export async function docxToPdfBlob(file: Blob, api: ApiClient, signal: AbortSignal, prefer: 'auto' | 'device' = 'auto'): Promise<{ blob: Blob; engine: string; id: PdfEngine }> {
  const named = file instanceof File && /\.docx$/i.test(file.name) ? file : new File([file], 'document.docx', { type: file.type });
  if (prefer === 'auto') {
    let office = false;
    try { office = !!(await api.json<{ libreoffice?: boolean }>('GET', '/studio/office/status', undefined, signal)).libreoffice; } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; }
    if (office) {
      try {
        const form = new FormData();
        form.append('file', named, named.name);
        return { blob: await api.blob('/studio/office/to-pdf', form, signal), engine: PDF_ENGINES.libreoffice, id: 'libreoffice' };
      } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; /* fall through to the device paths */ }
    }
  }
  signal.throwIfAborted();
  let rendered: import('~/tools/pdf/_office').Rendered | null = null;
  try { rendered = await (await import('~/tools/pdf/_office')).renderDocx(named); } catch { rendered = null; }
  if (rendered) {
    try {
      if (prefer === 'auto') {
        const { htmlToPdf } = await import('~/tools/_shared/pdf-export');
        const blob = await htmlToPdf(api, rendered.html, { useCssPage: true, marginMm: 0 }, signal).catch((e) => { if ((e as Error)?.name === 'AbortError') throw e; return null; });
        if (blob) return { blob, engine: PDF_ENGINES.browser, id: 'browser' };
      }
      try {
        const [{ rasterPdf }, { findCut }] = await Promise.all([import('~/tools/pdf/_office'), import('~/tools/pdf/_docx')]);
        const out = await rasterPdf(rendered, signal, findCut);
        return { blob: out.blob, engine: PDF_ENGINES.raster, id: 'raster' };
      } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; /* no canvas here: re-flow instead */ }
    } finally { rendered.dispose(); }
  }
  signal.throwIfAborted();
  const [mammoth, D] = await Promise.all([import('mammoth'), import('~/tools/pdf/_docx')]);
  let html: string;
  try { html = (await mammoth.convertToHtml((await import('./_word')).mammothInput(await named.arrayBuffer()))).value; }
  catch { throw new Error('This file could not be read as a Word document.'); }
  if (!html.trim()) throw new Error('This document has no content to convert.');
  const r = await D.blocksToPdf(D.htmlToBlocks(html), { pageSize: [595.28, 841.89], margin: 56.7 });
  const bytes = await r.doc.save();
  return { blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }), engine: PDF_ENGINES.text + (r.replaced ? ` ${r.replaced} character${r.replaced === 1 ? '' : 's'} outside the built-in fonts were replaced with "?".` : ''), id: 'text' };
}
