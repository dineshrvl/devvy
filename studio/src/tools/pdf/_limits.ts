/** Limits for work done page by page, so a very long PDF neither freezes the screen nor fills the memory. */

/** The screens that show every page (PDF Studio, Fill PDF Form) open PDFs up to this many pages. */
export const MAX_VIEW_PAGES = 3000;
/** Rendering every page as a picture stops after this many pages. */
export const MAX_PAGE_PICTURES = 300;

export const tooManyPages = (n: number, what: string) =>
  `This PDF has ${n.toLocaleString('en-US')} pages; ${what} opens PDFs of up to ${MAX_VIEW_PAGES.toLocaleString('en-US')} pages. Split it first with Split PDF in the PDF Organizer, then open a part.`;

interface PageSource { numPages: number; getPage(i: number): Promise<{ getViewport(o: { scale: number }): { width: number; height: number } }> }
/**
 * The size of every page in points. Refuses a PDF longer than MAX_VIEW_PAGES, reports progress every 25 pages
 * and stops when `signal` is aborted.
 */
export async function pageSizes(pdf: PageSource, what: string, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<{ w: number; h: number }[]> {
  if (pdf.numPages > MAX_VIEW_PAGES) throw new Error(tooManyPages(pdf.numPages, what));
  const out: { w: number; h: number }[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    signal?.throwIfAborted();
    const vp = (await pdf.getPage(i)).getViewport({ scale: 1 });
    out.push({ w: vp.width, h: vp.height });
    if (onProgress && i % 25 === 0) onProgress(i, pdf.numPages);
  }
  return out;
}
