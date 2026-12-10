import { pdfToTextMode } from '~/tools/text/_pdfText';
import { htmlToPdfMode } from './_htmlToPdf';
import { defineTool, type HelpDoc, type Mode, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { MM, PAGE_SIZES, pagesOrAll, SIZE_CHOICES } from './_pages';
import { NeedsAppError, withoutPage } from '~/platform/page';

const pdf = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'PDF' };
const pagesOpt: OptionSpec = { id: 'pages', label: 'Pages', kind: 'text', placeholder: 'All pages', help: 'Leave empty for every page, or list pages such as 1-3, 7, 10-.' };
const EXT: Record<string, string> = { png: 'png', jpg: 'jpg', webp: 'webp' };

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Placement of an image of iw x ih inside a box of bw x bh. */
export function placeImage(iw: number, ih: number, bw: number, bh: number, fit: 'contain' | 'cover' | 'actual' | 'stretch') {
  if (fit === 'stretch') return { x: 0, y: 0, width: bw, height: bh };
  const s = fit === 'actual' ? Math.min(1, bw / iw, bh / ih) : fit === 'cover' ? Math.max(bw / iw, bh / ih) : Math.min(bw / iw, bh / ih);
  return { x: (bw - iw * s) / 2, y: (bh - ih * s) / 2, width: iw * s, height: ih * s };
}

export interface HtmlItem { str: string; x: number; y: number; height: number; width: number; family?: string; bold?: boolean; italic?: boolean; angle?: number }
/** A picture on a page. `matrix` maps its unit square to CSS pixels from the page's top left corner. */
export interface HtmlImage { src: string; width: number; height: number; matrix: number[] }
export interface HtmlPage { width: number; height: number; items: HtmlItem[]; background?: string; images?: HtmlImage[] }

const n3 = (n: number) => String(Math.round(n * 1000) / 1000);

/** CSS for an <img> of w x h pixels drawn with a PDF image matrix (the image's top row sits at y = 1). */
export function imageCss(img: { width: number; height: number; matrix: number[] }): string {
  const [a, b, c, d, e, f] = img.matrix, w = Math.max(1, img.width), h = Math.max(1, img.height);
  return `width:${w}px;height:${h}px;transform:matrix(${n3(a / w)},${n3(b / w)},${n3(-c / h)},${n3(-d / h)},${n3(e + c)},${n3(f + d)})`;
}

const FIT_SCRIPT = `<script>document.querySelectorAll('.page span[data-w]').forEach(function(s){var w=parseFloat(s.dataset.w),r=s.offsetWidth*0.75;if(w>0&&r>0){var k=w/r;if(k>0.5&&k<2)s.style.transform=(s.style.transform||'')+' scaleX('+k.toFixed(4)+')'}})</script>`;

/** A standalone HTML document with each page's text and pictures placed where they sit in the PDF. */
export function pagesToHtml(title: string, pages: HtmlPage[]): string {
  const body = pages.map((p, i) => {
    const imgs = (p.background ? [] : p.images ?? []).map((m) => `<img alt="" src="${m.src}" style="${imageCss(m)}">`).join('');
    const spans = p.items.filter((t) => t.str.trim()).map((t) => {
      let style = `left:${t.x.toFixed(1)}pt;top:${t.y.toFixed(1)}pt;font-size:${Math.max(1, t.height).toFixed(1)}pt`;
      if (t.family && t.family !== 'sans-serif') style += `;font-family:${t.family === 'monospace' ? 'Menlo,Consolas,monospace' : 'Georgia,"Times New Roman",serif'}`;
      if (t.bold) style += ';font-weight:700';
      if (t.italic) style += ';font-style:italic';
      if (t.angle) style += `;transform:rotate(${(t.angle * 180 / Math.PI).toFixed(2)}deg) translateY(-100%)`;
      if (p.background) style += ';color:transparent';
      return `<span${t.width > 0 ? ` data-w="${t.width.toFixed(1)}"` : ''} style="${style}">${esc(t.str)}</span>`;
    }).join('');
    return `<section class="page" id="page-${i + 1}" style="width:${p.width.toFixed(1)}pt;height:${p.height.toFixed(1)}pt${p.background ? `;background-image:url(${p.background});background-size:100% 100%` : ''}">${imgs}${spans}</section>`;
  }).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>
body{margin:0;padding:16px;background:#e9e9ec;font-family:Helvetica,Arial,sans-serif}
.page{position:relative;margin:0 auto 16px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.25);overflow:hidden}
.page span{position:absolute;white-space:pre;line-height:1;transform-origin:0 0}
.page img{position:absolute;left:0;top:0;transform-origin:0 0;max-width:none}
@media print{body{padding:0;background:#fff}.page{margin:0;box-shadow:none;break-after:page}}
</style></head><body>
${body}
${FIT_SCRIPT}
</body></html>`;
}

/** A standalone HTML document with the text as flowing paragraphs, one section per page. */
export function textToHtml(title: string, pages: string[]): string {
  const body = pages.map((t, i) => `<section id="page-${i + 1}"><h2>Page ${i + 1}</h2>\n${t.split(/\n{2,}/).filter((p) => p.trim()).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n')}\n</section>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{max-width:46rem;margin:2rem auto;padding:0 1rem;font:16px/1.55 Georgia,serif;color:#111}h2{font:600 12px/1 Helvetica,Arial,sans-serif;color:#888;text-transform:uppercase;letter-spacing:.08em;border-top:1px solid #ddd;padding-top:1rem;margin-top:2rem}</style>
</head><body>
<h1>${esc(title)}</h1>
${body}
</body></html>`;
}

export type FlowBlock = { kind: 'h1' | 'h2' | 'h3' | 'p'; html: string; y: number } | { kind: 'img'; src: string; y: number; width: number };

/** Group positioned text runs into headings and paragraphs, reading top to bottom. */
export function flowBlocks(items: HtmlItem[], bodySize?: number): FlowBlock[] {
  const runs = items.filter((t) => t.str.trim() && !t.angle).sort((a, b) => a.y - b.y || a.x - b.x);
  if (!runs.length) return [];
  const sizes = runs.map((r) => r.height).sort((a, b) => a - b);
  const body = bodySize ?? sizes[Math.floor(sizes.length / 2)];
  const lines: { y: number; h: number; runs: HtmlItem[] }[] = [];
  for (const r of runs) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(r.y - last.y) < Math.max(last.h, r.height) * 0.5) { last.runs.push(r); last.h = Math.max(last.h, r.height); }
    else lines.push({ y: r.y, h: r.height, runs: [r] });
  }
  const out: FlowBlock[] = [];
  let para: { y: number; kind: FlowBlock['kind']; parts: string[]; bottom: number; h: number } | null = null;
  const close = () => { if (para) out.push({ kind: para.kind as 'p', html: para.parts.join(' '), y: para.y }); para = null; };
  for (const line of lines) {
    line.runs.sort((a, b) => a.x - b.x);
    let html = '', prev: HtmlItem | null = null;
    for (const r of line.runs) {
      if (prev && r.x - (prev.x + prev.width) > prev.height * 0.2 && !html.endsWith(' ') && !r.str.startsWith(' ')) html += ' ';
      const t = esc(r.str);
      html += r.bold && r.italic ? `<strong><em>${t}</em></strong>` : r.bold ? `<strong>${t}</strong>` : r.italic ? `<em>${t}</em>` : t;
      prev = r;
    }
    html = html.replace(/<\/strong>(\s*)<strong>/g, '$1').replace(/<\/em>(\s*)<em>/g, '$1').trim();
    const kind: FlowBlock['kind'] = line.h >= body * 1.6 ? 'h1' : line.h >= body * 1.3 ? 'h2' : line.h >= body * 1.12 ? 'h3' : 'p';
    const gap = para ? line.y - para.bottom : 0;
    if (para && (kind !== para.kind || gap > Math.max(line.h, para.h) * 0.9)) close();
    if (!para) para = { y: line.y, kind, parts: [], bottom: 0, h: line.h };
    // A line that ends in a hyphen continues the same word.
    if (para.parts.length && /[A-Za-z]-$/.test(para.parts[para.parts.length - 1])) para.parts[para.parts.length - 1] = para.parts[para.parts.length - 1].slice(0, -1) + html;
    else para.parts.push(html);
    para.bottom = line.y + line.h; para.h = line.h;
  }
  close();
  return out;
}

/** A standalone HTML document that reads like an article: headings, paragraphs and pictures in order. */
export function flowToHtml(title: string, pages: HtmlPage[]): string {
  const all = pages.flatMap((p) => p.items.filter((t) => t.str.trim()).map((t) => t.height)).sort((a, b) => a - b);
  const bodySize = all.length ? all[Math.floor(all.length / 2)] : 11;
  const body = pages.map((p, i) => {
    const blocks: FlowBlock[] = flowBlocks(p.items, bodySize);
    for (const m of p.images ?? []) {
      const top = Math.min(m.matrix[5], m.matrix[5] + m.matrix[3]) * 0.75, w = Math.hypot(m.matrix[0], m.matrix[1]);
      blocks.push({ kind: 'img', src: m.src, y: top, width: Math.round(w) });
    }
    blocks.sort((a, b) => a.y - b.y);
    const html = blocks.map((b) => (b.kind === 'img' ? `<figure><img alt="" src="${b.src}" style="width:${b.width}px"></figure>` : `<${b.kind}>${b.html}</${b.kind}>`)).join('\n');
    return `<section id="page-${i + 1}" data-page="${i + 1}">\n${html}\n</section>`;
  }).join('\n<hr>\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{max-width:46rem;margin:2rem auto;padding:0 1rem;font:16px/1.55 Georgia,serif;color:#111}h1,h2,h3{font-family:Helvetica,Arial,sans-serif;line-height:1.25;margin:1.4em 0 .5em}
figure{margin:1rem 0}img{max-width:100%;height:auto}hr{border:0;border-top:1px solid #ddd;margin:2rem 0}</style>
</head><body>
${body}
</body></html>`;
}

/** The pictures drawn on a page, as data URLs, with where they sit. Each stored image is encoded once. */
async function htmlImages(J: typeof import('./_pdfjs'), page: import('./_pdfjs').PDFPageProxy, cache: Map<string, { src: string; width: number; height: number } | null>): Promise<HtmlImage[]> {
  const out: HtmlImage[] = [];
  const dims = new Map<string, { width: number; height: number }>();
  for (const p of await J.pageImagePlacements(page, 96 / 72)) {
    if (Math.hypot(p.matrix[0], p.matrix[1]) < 3 || Math.hypot(p.matrix[2], p.matrix[3]) < 3) continue;
    const key = p.inline ? `${page.pageNumber}:${p.id}` : p.id.startsWith('g_') ? p.id : `${page.pageNumber}:${p.id}`;
    if (!cache.has(key)) {
      let made: { src: string; width: number; height: number } | null = null;
      try {
        let canvas = await J.imageCanvas(page, (p.inline as object | undefined) ?? p.id);
        if (canvas) {
          const k = Math.min(1, 1800 / Math.max(canvas.width, canvas.height));
          if (k < 1) {
            const small = document.createElement('canvas');
            small.width = Math.max(1, Math.round(canvas.width * k)); small.height = Math.max(1, Math.round(canvas.height * k));
            const c = small.getContext('2d')!; c.imageSmoothingQuality = 'high'; c.drawImage(canvas, 0, 0, small.width, small.height);
            canvas = small;
          }
          const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
          let alpha = false;
          for (let i = 3; i < data.length; i += 4 * 7) if (data[i] < 250) { alpha = true; break; }
          made = { src: canvas.toDataURL(alpha ? 'image/png' : 'image/jpeg', 0.85), width: canvas.width, height: canvas.height };
        }
      } catch { made = null; }
      cache.set(key, made);
    }
    const hit = cache.get(key);
    if (hit) { out.push({ src: hit.src, width: hit.width, height: hit.height, matrix: p.matrix }); }
  }
  return out;
}

async function renderPages(ctx: RunContext, format: string): Promise<Output> {
  const f = oneFile(ctx);
  const [J, { canvasBlob }] = await Promise.all([import('./_pdfjs'), import('~/tools/_shared/image')]);
  const view = await J.openPdf(f);
  try {
    const pages = [...new Set(pagesOrAll(ctx.opt.pages, view.numPages))];
    const scale = Math.min(1200, Math.max(18, Number(ctx.opt.dpi) || 150)) / 72;
    const quality = Math.min(1, Math.max(0.05, (Number(ctx.opt.quality) || 90) / 100));
    const pad = String(view.numPages).length;
    const files = [];
    for (const i of pages) {
      ctx.signal.throwIfAborted();
      const canvas = await J.renderPage(await view.getPage(i + 1), scale, format === 'png' && ctx.opt.transparent ? 'rgba(0,0,0,0)' : '#ffffff');
      files.push({ blob: await canvasBlob(canvas, format, quality), filename: rename(f.name, `-page-${String(i + 1).padStart(pad, '0')}`, EXT[format]) });
      canvas.width = canvas.height = 0;
    }
    return { kind: 'files', files };
  } finally { await J.closePdf(view); }
}

const dpiOpt: OptionSpec = { id: 'dpi', label: 'Resolution', kind: 'number', default: 150, min: 18, max: 1200, step: 10, unit: 'DPI', help: '72 DPI is actual size on screen. 150 suits sharing, 300 suits print.' };
const qualityOpt = (showIf?: OptionSpec['showIf']): OptionSpec => ({ id: 'quality', label: 'Quality', kind: 'range', default: 90, min: 10, max: 100, unit: '%', help: 'Lower gives smaller files with more visible smudging around text and edges.', showIf });
const transparentOpt = (showIf?: OptionSpec['showIf']): OptionSpec => ({ id: 'transparent', label: 'Transparent background', kind: 'toggle', help: 'Leaves the parts of the page that nothing is drawn on clear instead of white.', showIf });

const imageMode = (id: string, name: string, format: string | null, description: string, help: HelpDoc): Mode => ({
  id, name, description, help, keywords: ['render', 'picture', 'export', 'rasterize'], inputs: [pdf],
  options: [
    ...(format ? [] : [{ id: 'format', label: 'Format', kind: 'select' as const, default: 'png', choices: [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPEG' }, { value: 'webp', label: 'WebP' }] }]),
    dpiOpt,
    ...(format === 'png' ? [transparentOpt()] : format ? [qualityOpt()] : [qualityOpt((o) => o.format !== 'png'), transparentOpt((o) => o.format === 'png')]),
    pagesOpt,
  ],
  run: (ctx) => renderPages(ctx, format ?? String(ctx.opt.format)),
});

/** What the backend can do for an Office conversion right now. */
export interface BackendState {
  /** The backend answered at all. */
  up: boolean;
  /** LibreOffice is installed where the backend runs. */
  libreoffice: boolean;
  /** A browser engine (Chrome or Chromium) is installed where the backend runs. */
  browser: boolean;
  /** Set when LibreOffice was tried in "Best available" and failed on this file. */
  libreofficeError?: string;
  /** Set when the browser engine was tried and failed on this file. */
  browserError?: string;
}
const offline = (e: unknown) => /backend not connected|no backend/i.test((e as Error)?.message ?? '');

/**
 * Ask the backend what it has. "Offline", "running without LibreOffice" and "running without a browser engine"
 * are three different situations with three different fixes, so they are told apart here and never guessed.
 */
export async function backendState(ctx: Pick<RunContext, 'api' | 'signal'>): Promise<BackendState> {
  const st: BackendState = { up: false, libreoffice: false, browser: false };
  const ask = async <T>(path: string): Promise<T | null> => {
    try { const r = await ctx.api.json<T>('GET', path, undefined, ctx.signal); st.up = true; return r; }
    catch (e) { if ((e as Error)?.name === 'AbortError') throw e; if (!offline(e)) st.up = true; return null; }
  };
  // The office route looks in the places LibreOffice installs itself, not only on the PATH.
  const office = await ask<{ libreoffice?: boolean }>('/studio/office/status');
  if (office) st.libreoffice = !!office.libreoffice;
  else if (st.up) { const caps = await ask<{ tools?: Record<string, boolean> }>('/studio/capabilities'); st.libreoffice = !!(caps?.tools?.soffice || caps?.tools?.libreoffice); }
  const browser = await ask<{ available?: boolean }>('/studio/html/engine');
  st.browser = !!browser?.available;
  return st;
}
async function libreOffice(ctx: RunContext, f: File): Promise<Blob> {
  const form = new FormData();
  form.append('file', f);
  return ctx.api.blob('/studio/office/to-pdf', form, ctx.signal);
}

export const ENGINES = {
  libreoffice: 'LibreOffice on the Devvy backend. The layout matches the original closely and text is selectable.',
  browser: 'Rendered on this device, then printed by the browser engine on the Devvy backend. Text is selectable and every script is kept.',
  raster: 'Rendered and drawn on this device as page images. Every script is kept, but text in the PDF cannot be selected.',
  text: 'Re-flowed on this device with built-in PDF fonts. Text is selectable; columns, headers, footers and exact fonts are not kept.',
} as const;

const NOTHING = 'Nothing was converted.';
/** Why LibreOffice cannot be used, in one sentence, or '' when it can. */
export function libreOfficeGap(st: BackendState): string {
  if (!st.up) return 'The Devvy backend is not running, so LibreOffice could not be reached.';
  if (!st.libreoffice) return 'The Devvy backend is running, but LibreOffice is not installed on that machine.';
  return '';
}
/** Why the backend's browser engine cannot be used, in one sentence, or '' when it can. */
export function browserGap(st: BackendState): string {
  if (!st.up) return 'The Devvy backend is not running, so its browser engine could not be reached.';
  if (!st.browser) return 'The Devvy backend is running, but it has no browser engine (Google Chrome or Chromium) installed.';
  return '';
}
/**
 * For "Best available": why the better methods were passed over, naming the one situation that applies
 * (backend offline, no LibreOffice, no browser engine, or a method that failed on this file). `used` is the method that ran.
 */
export function fallbackReason(st: BackendState, used: 'browser' | 'device'): string {
  if (!st.up) return 'The Devvy backend is offline, so LibreOffice and the browser engine could not be used. The file was converted on this device instead. Start the backend and run again for selectable text and a closer layout.';
  const lo = st.libreofficeError ? `LibreOffice on the backend could not convert this file (${st.libreofficeError})` : st.libreoffice ? '' : 'LibreOffice is not installed where the Devvy backend runs';
  if (used === 'browser') return lo ? `${lo}, so the backend's browser engine was used instead.` : '';
  const br = st.browserError ? `its browser engine failed on this document (${st.browserError})` : st.browser ? '' : 'it has no browser engine (Google Chrome or Chromium) installed';
  const parts = [lo, br && (lo ? `and ${br}` : `The Devvy backend is running, but ${br}`)].filter(Boolean).join(', ');
  return `${parts || 'The backend methods were not available'}. The file was converted on this device instead.`;
}

const ENGINE_CHOICES = [
  { value: 'auto', label: 'Best available' }, { value: 'browser', label: 'Browser engine (needs the Devvy backend)' },
  { value: 'device', label: 'This device only' }, { value: 'libreoffice', label: 'LibreOffice on the Devvy backend, if installed' },
];
const ENGINE_HELP = 'Best available tries LibreOffice when it is installed, then the browser engine (real text, all scripts), then page images made on this device.';

function officeResult(blob: Blob, f: File, pages: number | null, engine: string, extra: { label: string; value: string }[] = []): Output {
  return { kind: 'multi', parts: [
    { title: 'PDF', output: { kind: 'files', files: [{ blob, filename: rename(f.name, '', 'pdf') }] } },
    { title: 'Notes', output: { kind: 'kv', rows: [{ label: 'Converted with', value: engine }, ...(pages ? [{ label: 'Pages', value: String(pages) }] : []), ...extra] } },
  ] };
}
/** The Notes row that says why "Best available" ended up where it did. Empty when the first choice was used or a method was picked by hand. */
function whyRow(ctx: RunContext, st: BackendState | null, used: 'browser' | 'device'): { label: string; value: string }[] {
  if (ctx.opt.engine !== 'auto' || !st) return [];
  const value = fallbackReason(st, used);
  return value ? [{ label: 'Why this method', value }] : [];
}

/** LibreOffice first when it is there (or asked for). Returns null when it should not or cannot be used. */
async function viaLibreOffice(ctx: RunContext, f: File, st: BackendState | null): Promise<Output | null> {
  const want = ctx.opt.engine === 'libreoffice';
  if (!st || (!want && ctx.opt.engine !== 'auto')) return null;
  if (!st.libreoffice) {
    if (want) throw new Error(`${libreOfficeGap(st)} ${NOTHING} ${st.up ? 'Install LibreOffice (Windows: winget install TheDocumentFoundation.LibreOffice · macOS: brew install --cask libreoffice · Linux: sudo apt install libreoffice), or choose' : 'Start the backend, or choose'} "Best available" to convert without it.`);
    return null;
  }
  try { return officeResult(await libreOffice(ctx, f), f, null, ENGINES.libreoffice); }
  catch (e) { if (want || (e as Error)?.name === 'AbortError') throw e; st.libreofficeError = (e as Error).message; return null; }
}
/** The backend is only asked when the chosen method could use it; "This device only" makes no request at all. */
const stateFor = (ctx: RunContext): Promise<BackendState | null> => (ctx.opt.engine === 'device' ? Promise.resolve(null) : backendState(ctx));

/** Print rendered pages with the backend browser engine, or draw them here when it cannot be used. */
async function printRendered(ctx: RunContext, f: File, r: import('./_office').Rendered, cut: boolean, st: BackendState | null): Promise<Output> {
  const [O, D] = await Promise.all([import('./_office'), import('./_docx')]);
  try {
    if (ctx.opt.engine !== 'device') {
      const { htmlToPdf } = await import('~/tools/_shared/pdf-export');
      let blob: Blob | null = null, problem = '';
      try { blob = await htmlToPdf(ctx.api, r.html, { useCssPage: true, marginMm: 0 }, ctx.signal); }
      catch (e) { if ((e as Error)?.name === 'AbortError') throw e; problem = (e as Error).message; }
      if (blob) return officeResult(blob, f, null, ENGINES.browser, [{ label: 'Pages rendered', value: String(r.pages.length) }, ...whyRow(ctx, st, 'browser')]);
      if (st && problem) st.browserError = problem;
      else if (st?.browser) st.browserError = 'it did not answer; wait half a minute and run again';
      if (ctx.opt.engine === 'browser') {
        const gap = st ? browserGap(st) : '';
        throw new Error(problem ? `The browser engine on the Devvy backend failed: ${problem} ${NOTHING} Choose "This device only" to convert without it.`
          : `${gap || 'The browser engine on the Devvy backend did not answer.'} ${NOTHING} ${st && st.up ? 'Install Chrome or Chromium there (or set CHROME_PATH) and restart the backend, or choose' : 'Start the backend, or choose'} "This device only".`);
      }
    }
    const out = await O.rasterPdf(r, ctx.signal, cut ? D.findCut : undefined);
    return officeResult(out.blob, f, out.pages, ENGINES.raster, whyRow(ctx, st, 'device'));
  } finally { r.dispose(); }
}

/** The tabs for a PDF turned into HTML. Above this size the code editor is not used: it cannot show megabytes of embedded picture data usefully. */
export const HTML_VIEW_LIMIT = 1_500_000;
/**
 * Every tab that offers a download gives the complete file. A large page is not shortened for the HTML tab any more
 * (its Download button saved the shortened text); the tab says where the complete file is instead.
 */
export function htmlParts(html: string, filename: string): { title: string; output: Output }[] {
  const big = html.length > HTML_VIEW_LIMIT, mb = (html.length / 1_048_576).toFixed(1);
  return [
    { title: 'Preview', output: { kind: 'html', html, source: html, filename } },
    big
      ? { title: 'HTML', output: { kind: 'kv', rows: [{ label: 'HTML source', value: `Not shown: ${mb} MB`, hint: 'Most of it is embedded picture data, which the code view cannot show usefully. Nothing is cut from the file: download the complete page from the File tab or the Preview tab.' }] } }
      : { title: 'HTML', output: { kind: 'code', language: 'html', value: html, filename } },
    { title: 'File', output: { kind: 'files', files: [{ blob: new Blob([html], { type: 'text/html' }), filename }] } },
  ];
}

/** Word to PDF with every engine choice: a mode of Word Convert (office/word-convert.ts); this screen had it too. */
export const docxToPdfMode: Mode = { id: 'docx-to-pdf', name: 'Word to PDF', usesBackendWhenAvailable: true, description: 'Convert a DOCX document to PDF with its fonts, tables, pictures, headers, footers and page breaks.', keywords: ['docx', 'word', 'document'],
      inputs: [{ id: 'file', kind: 'file', accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'Word document (.docx)' }],
      options: [
        { id: 'engine', label: 'Convert with', kind: 'select', default: 'auto', choices: ENGINE_CHOICES, help: ENGINE_HELP },
        { id: 'render', label: 'On this device, make', kind: 'select', default: 'image', choices: [{ value: 'image', label: 'Page images that look like the document (any script)' }, { value: 'text', label: 'Selectable text, re-flowed (Latin scripts)' }],
          help: 'Used only when neither LibreOffice nor the browser engine is available.', showIf: (o) => o.engine === 'auto' || o.engine === 'device' },
        { id: 'size', label: 'Page size', kind: 'select', default: 'A4', choices: SIZE_CHOICES, showIf: (o) => (o.engine === 'auto' || o.engine === 'device') && o.render === 'text' },
        { id: 'margin', label: 'Margin', kind: 'number', default: 20, min: 5, max: 60, unit: 'mm', showIf: (o) => (o.engine === 'auto' || o.engine === 'device') && o.render === 'text' },
        { id: 'font', label: 'Font', kind: 'select', default: 'helvetica', choices: [{ value: 'helvetica', label: 'Helvetica (sans serif)' }, { value: 'times', label: 'Times (serif)' }], showIf: (o) => (o.engine === 'auto' || o.engine === 'device') && o.render === 'text' },
      ],
      help: {
        summary: 'Converts a Word document (.docx) to PDF. The best method available is chosen for you, and the Notes tab says which one was used.',
        steps: [
          'Add the .docx file and press Run with Convert with left on Best available.',
          'Read "Converted with" in the Notes tab.',
          'If you got page images and need selectable text, start the Devvy backend and run again, or set On this device, make to Selectable text.',
        ],
        notes: [
          'LibreOffice on the backend (tried first when it is installed there): the layout is closest to Word and text is selectable. The file is uploaded to the backend.',
          'Browser engine on the backend: the document is laid out on this device with its fonts, tables, pictures, headers and footers, then printed to PDF by the backend. Text is selectable and every script (for example Arabic, Hindi or Chinese) is kept. Page breaks can differ from Word, and fonts that are not installed are substituted.',
          'This device, page images: the same on-device layout, saved as one picture per page. Every script is kept, but text cannot be selected or searched, the file is larger, and long documents take a while.',
          'This device, selectable text: the text is laid out again with a built-in font on the page size and margin you set. Text is selectable and the file is small, but columns, headers, footers and the original fonts are not kept, and characters outside the built-in fonts are replaced with "?".',
          'When a method is missing, the message or the Notes tab says which of three situations applies. Backend offline: Best available still produces a PDF on this device, as page images or re-flowed text according to On this device, make; choosing Browser engine or LibreOffice stops with a message asking you to start the backend. Backend running without LibreOffice: Best available uses the browser engine; choosing LibreOffice stops and says it is not installed there. Backend running without a browser engine (Chrome or Chromium): Best available uses LibreOffice if it is there and this device otherwise; choosing Browser engine stops and says so. Whenever Best available did not use its first choice, "Why this method" in the Notes tab gives the reason.',
          'Only .docx files are accepted. Save an older .doc file as .docx first.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        if (!/\.docx$/i.test(f.name)) throw new Error('Choose a .docx file. Older .doc files need to be saved as .docx first.');
        const st = await stateFor(ctx);
        const office = await viaLibreOffice(ctx, f, st);
        if (office) return office;
        const wantText = ctx.opt.engine === 'device' && ctx.opt.render === 'text';
        let rendered: import('./_office').Rendered | null = null;
        if (!wantText) {
          try { rendered = await (await import('./_office')).renderDocx(f); }
          catch (e) { if (/no content/.test((e as Error).message)) throw e; rendered = null; }
        }
        if (rendered) {
          // With no browser engine and "selectable text" chosen, the re-flowed text version below is used instead of images.
          if (ctx.opt.render !== 'text' || ctx.opt.engine === 'browser' || st?.browser) return printRendered(ctx, f, rendered, true, st);
          rendered.dispose();
        }
        // Second fallback: read the document with mammoth and lay it out again.
        const [mammoth, D, P] = await Promise.all([import('mammoth'), import('./_docx'), import('./_pdf')]);
        let html: string;
        try {
          const data = await f.arrayBuffer();
          // mammoth's Node build (used by the tests) reads `buffer`; its browser build reads `arrayBuffer`.
          const NodeBuffer = (globalThis as { Buffer?: { from(a: ArrayBuffer): unknown } }).Buffer;
          html = (await (mammoth.default ?? mammoth).convertToHtml((NodeBuffer ? { arrayBuffer: data, buffer: NodeBuffer.from(data) } : { arrayBuffer: data }) as { arrayBuffer: ArrayBuffer })).value;
        }
        catch { throw new Error('This file could not be read as a Word document.'); }
        if (!html.trim()) throw new Error('This document has no content to convert.');
        if (ctx.opt.engine !== 'device') {
          const { htmlToPdf } = await import('~/tools/_shared/pdf-export');
          if (withoutPage()) throw new NeedsAppError('Making HTML safe needs a web page.');
          const { default: DOMPurify } = await import('dompurify');
          const page = `<!doctype html><html><head><meta charset="utf-8"><style>${D.DOC_CSS}</style></head><body><div class="devvy-doc">${DOMPurify.sanitize(html)}</div></body></html>`;
          const blob = await htmlToPdf(ctx.api, page, { pageSize: (['A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid'].includes(ctx.opt.size) ? ctx.opt.size : 'A4'), marginMm: Number(ctx.opt.margin) || 20 }, ctx.signal).catch((e) => { if ((e as Error)?.name === 'AbortError') throw e; return null; });
          if (blob) return officeResult(blob, f, null, `${ENGINES.browser} The document's own page layout could not be read, so its content was re-flowed.`, whyRow(ctx, st, 'browser'));
        }
        const size = PAGE_SIZES[ctx.opt.size] ?? PAGE_SIZES.A4, margin = Math.max(5, Number(ctx.opt.margin) || 20) * MM;
        const r = await D.blocksToPdf(D.htmlToBlocks(html), { pageSize: size, margin, font: ctx.opt.font });
        const note = r.replaced ? `${ENGINES.text} ${r.replaced} character${r.replaced === 1 ? '' : 's'} outside the built-in fonts were replaced with "?". Choose page images to keep them.` : ENGINES.text;
        return officeResult(P.toBlob(await r.doc.save()), f, r.doc.getPageCount(), note, whyRow(ctx, st, 'device'));
      } };

/** PowerPoint to PDF with every engine choice and .ppt/.odp through LibreOffice: a mode of PowerPoint Convert. */
export const pptxToPdfMode: Mode = { id: 'pptx-to-pdf', name: 'PowerPoint to PDF', usesBackendWhenAvailable: true, description: 'Convert a PPTX presentation to PDF, one slide per page at the deck\'s own slide size.', keywords: ['pptx', 'powerpoint', 'slides', 'presentation', 'deck'],
      inputs: [{ id: 'file', kind: 'file', accept: '.pptx,.ppt,.odp,application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'Presentation (.pptx)' }],
      options: [{ id: 'engine', label: 'Convert with', kind: 'select', default: 'auto', choices: ENGINE_CHOICES,
        help: `${ENGINE_HELP} Slides are drawn from the file's shapes, text, pictures, tables and charts; animations, SmartArt effects and fonts missing on this machine may look different.` }],
      help: {
        summary: 'Converts a PowerPoint presentation to PDF, one slide per page at the slide size of the deck.',
        steps: [
          'Add the presentation and press Run with Convert with left on Best available.',
          'Read "Converted with" in the Notes tab to see which method produced the PDF.',
        ],
        notes: [
          'LibreOffice on the backend (tried first when it is installed there): closest to PowerPoint, with selectable text. It is the only method that reads older .ppt and OpenDocument .odp files. The file is uploaded to the backend.',
          'Browser engine on the backend: the slides are drawn on this device from their shapes, text, pictures, tables and charts, then printed to PDF by the backend. Text is selectable.',
          'This device only: the same drawing, saved as one picture per slide. Text cannot be selected and the file is larger.',
          'In both on-device drawings, animations and transitions are dropped, SmartArt and effects may look different, and fonts missing on this machine are substituted.',
          'When a method is missing, the message or the Notes tab says which of three situations applies. Backend offline: Best available falls back to page images made on this device for .pptx files, and choosing Browser engine or LibreOffice stops with a message asking you to start the backend. Backend running without LibreOffice: Best available uses the browser engine. Backend running without a browser engine (Chrome or Chromium): Best available uses LibreOffice if it is there and page images made on this device otherwise. "Why this method" in the Notes tab gives the reason. .ppt and .odp files cannot be converted without LibreOffice on the backend; the message says whether the backend is offline or LibreOffice is missing.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const st = await stateFor(ctx);
        const office = await viaLibreOffice(ctx, f, st);
        if (office) return office;
        if (!/\.pptx$/i.test(f.name)) {
          const why = ctx.opt.engine === 'device' || ctx.opt.engine === 'browser' ? `"${ctx.opt.engine === 'device' ? 'This device only' : 'Browser engine'}" was chosen, which cannot read them.`
            : st?.libreofficeError ? `LibreOffice could not convert this file (${st.libreofficeError}).` : libreOfficeGap(st ?? { up: false, libreoffice: false, browser: false });
          const fix = ctx.opt.engine === 'device' || ctx.opt.engine === 'browser' ? 'Choose "Best available" with LibreOffice installed on the backend' : st?.up ? (st.libreoffice ? 'Check the file' : 'Install LibreOffice (Windows: winget install TheDocumentFoundation.LibreOffice · macOS: brew install --cask libreoffice · Linux: sudo apt install libreoffice)') : 'Start the backend';
          throw new Error(`Older .ppt and OpenDocument .odp files need LibreOffice on the Devvy backend. ${why} ${NOTHING} ${fix}, or save the presentation as .pptx and try again.`);
        }
        const rendered = await (await import('./_office')).renderPptx(f);
        return printRendered(ctx, f, rendered, false, st);
      } };

export default defineTool({
  id: 'pdf-convert', name: 'PDF Convert', category: 'pdf', icon: 'FileOutput',
  description: 'Turn PDF pages into images, HTML or plain text (with OCR for scanned pages), and turn images, HTML and web pages into PDF. Also turns XPS, Apple Pages, Numbers and Keynote, Visio and Publisher files into PDF or images. Word and PowerPoint to PDF are in Word Convert and PowerPoint Convert.',
  keywords: ['pdf', 'convert', 'export', 'image', 'html', 'pdf to png', 'pdf to jpg', 'pdf to webp', 'pdf to text', 'extract text', 'html to pdf', 'web page to pdf', 'xps', 'oxps', 'pages', 'numbers', 'keynote', 'visio', 'publisher'],
  // PDF to PNG, JPG and WebP were modes of their own: PDF to images with the format picked.
  aliases: [
    { id: 'pdf-to-png', name: 'PDF to PNG', keywords: ['lossless', 'crisp'], mode: 'pdf-to-images', opt: { format: 'png' } },
    { id: 'pdf-to-jpg', name: 'PDF to JPG', keywords: ['jpeg'], mode: 'pdf-to-images', opt: { format: 'jpg' } },
    { id: 'pdf-to-webp', name: 'PDF to WebP', keywords: ['web'], mode: 'pdf-to-images', opt: { format: 'webp' } },
    ...([
      ['pages-to-pdf', 'Pages to PDF', 'iwork-to-pdf', { to: 'pdf' }, ['apple pages']], ['numbers-to-pdf', 'Numbers to PDF', 'iwork-to-pdf', { to: 'pdf' }, ['apple numbers']],
      ['keynote-to-pdf', 'Keynote to PDF', 'iwork-to-pdf', { to: 'pdf' }, ['apple keynote', 'key to pdf']], ['pages-to-jpg', 'Pages to JPG', 'iwork-to-pdf', { to: 'jpg' }, []],
      ['pages-to-text', 'Pages to text', 'iwork-to-pdf', { to: 'text' }, ['extract text from pages']],
      ['xps-to-pdf', 'XPS to PDF', 'xps-to-pdf', { to: 'pdf' }, ['microsoft xps document writer']], ['oxps-to-pdf', 'OXPS to PDF', 'xps-to-pdf', { to: 'pdf' }, ['openxps']],
      ['xps-to-jpg', 'XPS to JPG', 'xps-to-pdf', { to: 'jpg' }, []], ['xps-to-png', 'XPS to PNG', 'xps-to-pdf', { to: 'png' }, []],
      ['vsdx-to-pdf', 'Visio to PDF', 'visio-to-pdf', { to: 'pdf' }, ['vsd to pdf', 'vsdx']], ['vsdx-to-png', 'Visio to PNG', 'visio-to-pdf', { to: 'png' }, ['vsdx to png']],
      ['vsdx-to-svg', 'Visio to SVG', 'visio-to-pdf', { to: 'svg' }, ['vsdx to svg']],
      ['pub-to-pdf', 'Publisher to PDF', 'publisher-to-pdf', { to: 'pdf' }, ['pub file', 'microsoft publisher']],
    ] as [string, string, string, Record<string, string>, string[]][]).map(([id, name, mode, opt, keywords]) => ({ id, name, mode, opt, nameOnly: true, keywords: [name.toLowerCase(), ...keywords] })),
  ],
  modes: [
    imageMode('pdf-to-images', 'PDF to images', null, 'Save each page as a PNG, JPEG or WebP image.', {
        summary: 'Renders each page as a picture in the format you choose. Use it to put pages into slides, documents or messages, or anywhere a PDF cannot go.',
        notes: [
          'DPI (dots per inch) sets the size in pixels: an A4 page is about 1240 x 1754 pixels at 150 DPI and 2480 x 3508 at 300.',
          'PNG is lossless and keeps text edges crisp, with larger files. JPEG and WebP are lossy and smaller; WebP is not accepted everywhere.',
          'Transparent background (PNG only) leaves the parts of the page that nothing is drawn on clear instead of white.',
          'A page may not exceed about 80 million pixels. Lower the DPI if you get an error saying the page is too large to render.',
          'Each picture is named after the PDF with the page number added, for example report-page-03.',
        ],
      }),

    { id: 'images-to-pdf', name: 'Images to PDF', description: 'Combine pictures into one PDF, one per page.', keywords: ['jpg to pdf', 'png to pdf', 'photos', 'scan'],
      inputs: [{ id: 'files', kind: 'file', accept: 'image/*', multiple: true, label: 'Images', hint: 'One page per image, in the order listed' }],
      options: [
        { id: 'size', label: 'Page size', kind: 'select', default: 'A4', choices: [{ value: 'image', label: 'Same as each image' }, ...SIZE_CHOICES], help: 'Same as each image makes every page the size of its picture, counted at 96 pixels per inch, plus the margin.' },
        { id: 'orient', label: 'Orientation', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Match each image' }, { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }], showIf: (o) => o.size !== 'image' },
        { id: 'fit', label: 'Image placement', kind: 'select', default: 'contain', choices: [{ value: 'contain', label: 'Fit inside the page' }, { value: 'cover', label: 'Fill the page (edges may be cut)' }, { value: 'actual', label: 'Actual size, centred' }, { value: 'stretch', label: 'Stretch to the page' }], showIf: (o) => o.size !== 'image' },
        { id: 'margin', label: 'Margin', kind: 'number', default: 10, min: 0, max: 100, unit: 'mm', help: 'White space between the picture and the edge of the page. Use 0 for a picture that reaches the edges.' },
        { id: 'order', label: 'Order', kind: 'select', default: 'added', choices: [{ value: 'added', label: 'As added' }, { value: 'name', label: 'By file name' }] },
      ],
      help: {
        summary: 'Combines pictures into one PDF with one picture per page. Use it to turn photos of a document, or a set of scans, into a single file.',
        steps: [
          'Add the pictures. They become pages in the order listed, or sorted by file name if you choose that.',
          'Pick a page size, or Same as each image to make every page fit its picture exactly.',
          'Choose how the picture sits on the page and how much margin to leave.',
        ],
        notes: [
          'JPEG and PNG files are placed in the PDF unchanged, so there is no quality loss. Other formats the browser can open, such as WebP or GIF, are converted to PNG first.',
          'Actual size treats a picture as 96 pixels per inch and never enlarges it. A picture too big for the page is scaled down to fit.',
          'With Same as each image, the margin is added around the picture, which makes the page larger.',
          'A file the browser cannot open as an image stops the run with an error that names it.',
          'The PDF is named after the first picture.',
        ],
      },
      run: async (ctx) => {
        const files = [...manyFiles(ctx)];
        if (ctx.opt.order === 'name') files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        const P = await import('./_pdf');
        const doc = await P.lib.PDFDocument.create();
        const margin = Math.max(0, Number(ctx.opt.margin) || 0) * MM;
        for (const f of files) {
          ctx.signal.throwIfAborted();
          let img;
          try { img = await P.embedImage(doc, f); } catch { throw new Error(`${f.name} could not be read as an image.`); }
          const iw = img.width * 0.75, ih = img.height * 0.75;
          if (ctx.opt.size === 'image') {
            doc.addPage([iw + 2 * margin, ih + 2 * margin]).drawImage(img, { x: margin, y: margin, width: iw, height: ih });
            continue;
          }
          const [a, b] = PAGE_SIZES[ctx.opt.size] ?? PAGE_SIZES.A4;
          const landscape = ctx.opt.orient === 'auto' ? iw > ih : ctx.opt.orient === 'landscape';
          const [pw, ph] = landscape ? [b, a] : [a, b];
          if (pw - 2 * margin < 10 || ph - 2 * margin < 10) throw new Error('The margin leaves no room for the image. Make it smaller.');
          const r = placeImage(iw, ih, pw - 2 * margin, ph - 2 * margin, ctx.opt.fit);
          doc.addPage([pw, ph]).drawImage(img, { x: margin + r.x, y: margin + r.y, width: r.width, height: r.height });
        }
        return P.pdfOut(doc, rename(files[0].name, files.length > 1 ? '-and-more' : '', 'pdf'));
      } },

    { id: 'pdf-to-html', name: 'PDF to HTML', description: 'Turn a PDF into a web page that keeps its text, pictures and layout. Everything is embedded in one file.', keywords: ['web page', 'export'],
      inputs: [pdf],
      options: [
        { id: 'layout', label: 'Layout', kind: 'select', default: 'positioned', choices: [{ value: 'positioned', label: 'Page layout: text and pictures where they sit' }, { value: 'exact', label: 'Exact look: page picture with selectable text on top' }, { value: 'flow', label: 'Article: headings, paragraphs and pictures in reading order' }],
          help: 'Page layout keeps real text and the pictures but not drawn lines and shading. Exact look keeps everything visible. Article is best for reading on a phone or editing.' },
        { id: 'images', label: 'Include pictures', kind: 'toggle', default: true, showIf: (o) => o.layout !== 'exact' },
        pagesOpt,
      ],
      help: {
        summary: 'Turns a PDF into a single web page (an HTML file) with its pictures embedded. Three layouts trade exact appearance against text that is easy to read and edit.',
        steps: [
          'Choose a layout. Page layout places real text and pictures where they sit. Exact look shows a picture of each page with invisible, selectable text over it. Article gives headings and paragraphs in reading order.',
          'Check the result in the Preview tab and download it from there or from the File tab.',
        ],
        notes: [
          'Page layout does not keep drawn lines, table borders, shading or backgrounds, and uses common web fonts, not the fonts of the PDF.',
          'Article guesses headings from the text size and joins lines into paragraphs. Pages with several columns and tables can come out in the wrong order, and rotated text is left out.',
          'Scanned PDFs have no text to convert. Make them searchable with PDF OCR first.',
          'Pictures larger than 1800 pixels on a side are scaled down. In Exact look each page picture is a JPEG at about 108 DPI.',
          'Everything is inside the one file, so it can be large. Every download (the Preview, HTML and File tabs) gives the complete file with all picture data. Above roughly 1.5 MB the HTML tab does not show the source, because it is mostly picture data; it says so and points to the File tab.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const J = await import('./_pdfjs');
        const view = await J.openPdf(f);
        try {
          const pages = [...new Set(pagesOrAll(ctx.opt.pages, view.numPages))];
          const title = f.name.replace(/\.pdf$/i, '');
          const layout = ctx.opt.layout === 'bg' ? 'exact' : String(ctx.opt.layout ?? 'positioned');
          const cache = new Map<string, { src: string; width: number; height: number } | null>();
          const out: HtmlPage[] = [];
          let pictures = 0;
          for (const i of pages) {
            ctx.signal.throwIfAborted();
            const page = await view.getPage(i + 1);
            const images = layout !== 'exact' && ctx.opt.images !== false ? await htmlImages(J, page, cache).catch(() => []) : [];
            // The operator list above also loads the fonts, so bold and italic are known here.
            const p: HtmlPage = { ...(await J.pageItems(page)), images };
            if (layout === 'exact') p.background = (await J.renderPage(page, 1.5)).toDataURL('image/jpeg', 0.8);
            pictures += images.length;
            out.push(p);
          }
          const html = layout === 'flow' ? flowToHtml(title, out) : pagesToHtml(title, out);
          const words = out.reduce((n, p) => n + p.items.filter((t) => t.str.trim()).length, 0);
          return { kind: 'multi', parts: [
            ...htmlParts(html, rename(f.name, '', 'html')),
            { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Pages', value: String(out.length) }, { label: 'Pictures placed', value: layout === 'exact' ? 'One page picture per page' : String(pictures) },
              { label: 'Text runs', value: String(words), hint: words ? undefined : 'No text was found. For a scan, make it searchable with OCR first.' }, { label: 'File size', value: `${(html.length / 1024).toFixed(0)} KB` }] } },
          ] };
        } finally { await J.closePdf(view); }
      } },

    htmlToPdfMode,
    pdfToTextMode,

    { id: 'iwork-to-pdf', name: 'Pages, Numbers and Keynote to PDF', live: false, usesBackendWhenAvailable: true,
      description: 'Turn an Apple Pages, Numbers or Keynote file into a PDF, page pictures or text: from the preview saved inside it on this device, or in full with LibreOffice on the engine.',
      keywords: ['pages to pdf', 'numbers to pdf', 'keynote to pdf', 'iwork', 'apple', 'mac', '.pages', '.numbers', '.key', 'open pages file on windows'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: '.pages,.numbers,.key', label: 'Pages, Numbers or Keynote file' }],
      options: [
        { id: 'to', label: 'To', kind: 'select', default: 'pdf', choices: [{ value: 'pdf', label: 'PDF' }, { value: 'png', label: 'PNG pictures' }, { value: 'jpg', label: 'JPEG pictures' }, { value: 'text', label: 'Text' }] },
        { id: 'engine', label: 'Convert with', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Best available' }, { value: 'device', label: 'This device only (the preview)' }, { value: 'libreoffice', label: 'LibreOffice on the Devvy engine' }],
          help: 'Best available uses LibreOffice on the Devvy engine when it is installed, which draws the whole document, and the preview saved inside the file otherwise.', showIf: (o) => o.to !== 'text' },
      ],
      help: {
        summary: 'Opens Apple iWork files on any computer. Pages, Numbers and Keynote usually save a preview inside the file; on this device that preview becomes the PDF or pictures, and the text is read from the document itself.',
        steps: ['Add the file. A file saved as a package (a folder) must first be saved as a single file in the app: File > Advanced > Change File Type > Single File.', 'Choose PDF, pictures or text.', 'Press Run. Notes says what the result was made from.'],
        notes: [
          'On this device nothing is re-drawn: the result is the preview the app saved. Most files have a preview PDF with every page. Some only have a preview picture of the first page or slide, and the Notes tab says so plainly. Files saved with "Include preview in document" off have no preview at all.',
          'Text is read from the document on this device (Pages, Numbers and Keynote 2013 and later, and iWork \'09), in the order it is stored, without formatting.',
          'With the Devvy desktop app and LibreOffice installed, the whole document is drawn by LibreOffice instead. The layout is close but not exact, because LibreOffice does not have Apple\'s fonts and effects.',
          'To edit the document, use Word Convert (Pages to Word) with LibreOffice, or export from the Apple app.',
        ],
      },
      run: async (ctx) => (await import('./_fixedFormats')).runIworkConvert(ctx) },

    { id: 'xps-to-pdf', name: 'XPS to PDF', live: false,
      description: 'Turn an XPS or OpenXPS (.oxps) document into a PDF with real text, or into page pictures or SVG, on this device.',
      keywords: ['xps to pdf', 'oxps to pdf', 'openxps', 'xps viewer', 'microsoft xps document writer', 'xps to jpg', 'xps to png', 'xps to svg'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: '.xps,.oxps,application/vnd.ms-xpsdocument,application/oxps', label: 'XPS or OXPS file' }],
      options: [{ id: 'to', label: 'To', kind: 'select', default: 'pdf', choices: [{ value: 'pdf', label: 'PDF' }, { value: 'png', label: 'PNG pictures' }, { value: 'jpg', label: 'JPEG pictures' }, { value: 'svg', label: 'SVG, one per page' }] }],
      help: {
        summary: 'XPS is Microsoft\'s fixed-page format, made by "Microsoft XPS Document Writer" and Windows printing. This reads every page and draws it again as a vector PDF, pictures or SVG, entirely on this device.',
        notes: [
          'Shapes, lines, pictures (PNG and JPEG), clipping, transparency and text are drawn. The text uses the fonts saved in the file and can be selected and searched in the PDF.',
          'Gradient fills are drawn in their middle colour. Pictures in TIFF or HD Photo and visual brushes are left out; the Notes tab counts anything not drawn exactly.',
          'LibreOffice cannot open XPS, so the Devvy engine is not used here.',
        ],
      },
      run: async (ctx) => (await import('./_fixedFormats')).runXpsConvert(ctx) },

    { id: 'visio-to-pdf', name: 'Visio to PDF', live: false, runsOn: 'backend',
      description: 'Turn a Visio drawing (.vsdx, .vsd) into PDF, PNG or SVG with LibreOffice on the Devvy engine.',
      keywords: ['vsdx to pdf', 'vsd to pdf', 'visio to png', 'visio to svg', 'visio viewer', 'diagram', 'flowchart'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: '.vsdx,.vsd,.vdx,.vsdm,application/vnd.visio,application/vnd.ms-visio.drawing', label: 'Visio drawing' }],
      options: [{ id: 'to', label: 'To', kind: 'select', default: 'pdf', choices: [{ value: 'pdf', label: 'PDF (every page)' }, { value: 'png', label: 'PNG pictures (every page)' }, { value: 'jpg', label: 'JPEG pictures (every page)' }, { value: 'svg', label: 'SVG (first page)' }] }],
      help: {
        summary: 'Opens Visio drawings without Visio. LibreOffice on the Devvy engine draws each page; the pictures are then made on this device from its PDF.',
        notes: [
          'This needs the Devvy desktop app with LibreOffice installed. Without it nothing is converted and the result says what is missing. No Visio reader with a suitable licence runs in a browser.',
          'SVG gives the first page only. Choose PDF or pictures for every page.',
          'Shapes, connectors, text and themes are drawn closely; a few stencil effects and fonts can differ.',
        ],
      },
      run: async (ctx) => (await import('./_fixedFormats')).runDrawingConvert(ctx, 'visio') },

    { id: 'publisher-to-pdf', name: 'Publisher to PDF', live: false, runsOn: 'backend',
      description: 'Turn a Microsoft Publisher file (.pub) into a PDF or page pictures with LibreOffice on the Devvy engine.',
      keywords: ['pub to pdf', 'publisher to pdf', 'open pub file', 'microsoft publisher', 'flyer', 'newsletter'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: '.pub,application/x-mspublisher,application/vnd.ms-publisher', label: 'Publisher file (.pub)' }],
      options: [{ id: 'to', label: 'To', kind: 'select', default: 'pdf', choices: [{ value: 'pdf', label: 'PDF' }, { value: 'png', label: 'PNG pictures' }, { value: 'jpg', label: 'JPEG pictures' }] }],
      help: {
        summary: 'Opens Publisher files without Publisher. LibreOffice on the Devvy engine draws the pages.',
        notes: ['This needs the Devvy desktop app with LibreOffice installed. Without it nothing is converted and the result says what is missing.', 'Publisher 98 to 2016 files are read. Complex layouts, WordArt and some fonts can move a little.'],
      },
      run: async (ctx) => (await import('./_fixedFormats')).runDrawingConvert(ctx, 'publisher') },
  ],
});
