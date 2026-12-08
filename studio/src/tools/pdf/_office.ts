/**
 * Word and PowerPoint files to print-ready HTML, rendered on this device with docx-preview and pptx-preview.
 * The HTML is then printed by the backend's browser engine (real text, every script) or, without it,
 * drawn to page images here. Import inside `run`.
 */

export interface Rendered {
  /** Off-screen element holding the rendered document. Call `dispose` when done. */
  host: HTMLElement;
  /** One element per page (Word section) or slide. */
  pages: HTMLElement[];
  /** Page size in points for each element. */
  sizes: { width: number; height: number }[];
  /** A standalone HTML document with @page rules, ready for a browser's print engine. */
  html: string;
  dispose(): void;
}

const PX_PER_PT = 96 / 72;

function offscreen(): HTMLElement {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;background:#fff;pointer-events:none';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);
  return host;
}

/** A CSS length such as "612pt", "8.5in" or "816px" in points. */
export function cssToPt(v: string | null | undefined): number {
  const m = /^\s*(-?[\d.]+)\s*(pt|px|in|cm|mm|pc)?\s*$/.exec(v ?? '');
  if (!m) return 0;
  const n = parseFloat(m[1]);
  switch (m[2]) {
    case 'px': return n / PX_PER_PT;
    case 'in': return n * 72;
    case 'cm': return (n * 72) / 2.54;
    case 'mm': return (n * 72) / 25.4;
    case 'pc': return n * 12;
    default: return n;
  }
}

async function blobToDataUrl(url: string): Promise<string | null> {
  try {
    const blob = await (await fetch(url)).blob();
    return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(null); r.readAsDataURL(blob); });
  } catch { return null; }
}

/**
 * Make a rendered tree self-contained so it can be sent to another process: blob: URLs become data: URLs
 * and canvases (charts) become pictures. Works on the live tree because canvases cannot be cloned with their pixels.
 */
export async function inlineAssets(root: HTMLElement, css = ''): Promise<string> {
  const cache = new Map<string, string | null>();
  const resolve = async (url: string) => { if (!cache.has(url)) cache.set(url, await blobToDataUrl(url)); return cache.get(url) ?? null; };
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[src^="blob:"], [href^="blob:"]'))) {
    for (const attr of ['src', 'href']) {
      const v = el.getAttribute(attr);
      if (v?.startsWith('blob:')) { const d = await resolve(v); if (d) el.setAttribute(attr, d); }
    }
  }
  for (const el of Array.from(root.querySelectorAll<SVGElement>('image'))) {
    const v = el.getAttribute('href') ?? el.getAttribute('xlink:href');
    if (v?.startsWith('blob:')) { const d = await resolve(v); if (d) { el.setAttribute('href', d); el.removeAttribute('xlink:href'); } }
  }
  const BLOB = /blob:[^"')\s]+/g;
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[style*="blob:"]'))) {
    let style = el.getAttribute('style') ?? '';
    for (const u of style.match(BLOB) ?? []) { const d = await resolve(u); if (d) style = style.split(u).join(d); }
    el.setAttribute('style', style);
  }
  for (const c of Array.from(root.querySelectorAll('canvas'))) {
    try {
      const img = document.createElement('img');
      img.src = c.toDataURL('image/png');
      img.style.cssText = c.getAttribute('style') ?? '';
      if (!img.style.width) img.style.width = `${c.clientWidth || c.width}px`;
      if (!img.style.height) img.style.height = `${c.clientHeight || c.height}px`;
      c.replaceWith(img);
    } catch { /* a canvas that cannot be read is left out */ }
  }
  for (const u of new Set(css.match(BLOB) ?? [])) { const d = await resolve(u); if (d) css = css.split(u).join(d); }
  return css;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** The print stylesheet for Word pages: one sheet per size, no wrapper chrome, margins repeated on overflow pages. */
export function docxPrintCss(sizes: { width: number; height: number }[]): string {
  const names = new Map<string, string>();
  sizes.forEach((s) => { const k = `${round(s.width)}pt ${round(s.height)}pt`; if (!names.has(k)) names.set(k, `devvy${names.size}`); });
  const pages = [...names].map(([size, name]) => `@page ${name}{size:${size};margin:0}`).join('\n');
  const first = [...names.keys()][0] ?? '595.28pt 841.89pt';
  return `@page{size:${first};margin:0}
${pages}
html,body{margin:0;padding:0;background:#fff}
.docx-wrapper{background:none!important;padding:0!important;display:block!important}
.docx-wrapper>section.docx{box-shadow:none!important;margin:0!important;overflow:visible!important;break-after:page;page-break-after:always;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.docx-wrapper>section.docx:last-of-type{break-after:auto;page-break-after:auto}
${[...names].map(([size, name]) => `.docx-wrapper>section.docx[data-devvy-page="${name}"]{page:${name}}`).join('\n')}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}`;
}

/** Render a .docx with its fonts, tables, pictures, headers, footers and page breaks. */
export async function renderDocx(file: Blob): Promise<Rendered> {
  const D = await import('docx-preview');
  const host = offscreen();
  const body = document.createElement('div'), styles = document.createElement('div');
  host.append(styles, body);
  try {
    await D.renderAsync(file, body, styles, {
      className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false, useBase64URL: true,
      renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true, experimental: true, ignoreFonts: false,
    });
  } catch { host.remove(); throw new Error('This file could not be read as a Word document.'); }
  const pages = Array.from(body.querySelectorAll<HTMLElement>('.docx-wrapper > section.docx'));
  if (!pages.length || !pages.some((p) => (p.textContent ?? '').trim() || p.querySelector('img, svg, table'))) { host.remove(); throw new Error('This document has no content to convert.'); }
  const sizes = pages.map((p) => ({ width: cssToPt(p.style.width) || 595.28, height: cssToPt(p.style.minHeight) || cssToPt(p.style.height) || 841.89 }));
  const names = new Map<string, string>();
  pages.forEach((p, i) => {
    const k = `${round(sizes[i].width)}pt ${round(sizes[i].height)}pt`;
    if (!names.has(k)) names.set(k, `devvy${names.size}`);
    p.setAttribute('data-devvy-page', names.get(k)!);
  });
  let css = Array.from(styles.querySelectorAll('style')).map((s) => s.textContent ?? '').join('\n');
  css = await inlineAssets(body, css);
  // A section is exactly one sheet tall; shaving a hair off keeps rounding from spilling an empty sheet.
  const printable = body.cloneNode(true) as HTMLElement;
  Array.from(printable.querySelectorAll<HTMLElement>('.docx-wrapper > section.docx')).forEach((p, i) => { p.style.minHeight = `${round(sizes[i].height - 0.75)}pt`; });
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Document</title><style>${css}</style><style>${docxPrintCss(sizes)}</style></head><body>${printable.innerHTML}</body></html>`;
  return { host, pages, sizes, html, dispose: () => host.remove() };
}

/** The print stylesheet for slides: one sheet per slide at the deck's own size. */
export function slidePrintCss(width: number, height: number, scale: number): string {
  return `@page{size:${round(width)}pt ${round(height)}pt;margin:0}
html,body{margin:0;padding:0;background:#fff}
.devvy-slide{position:relative;width:${round(width)}pt;height:${round(height)}pt;overflow:hidden;break-after:page;page-break-after:always;break-inside:avoid}
.devvy-slide:last-child{break-after:auto;page-break-after:auto}
.devvy-slide>.pptx-preview-slide-wrapper{margin:0!important;position:absolute!important;left:0;top:0;transform:scale(${Math.round(scale * 10000) / 10000});transform-origin:0 0}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}`;
}

/** pptx-preview's title for a chart that has none: Chinese for "Chart title". */
export const CHART_TITLE_PLACEHOLDER = '\u56fe\u8868\u6807\u9898';
/** Office's default series colours (accent 1 to 6), for series that store no colour of their own. */
const OFFICE_COLOURS = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47'];

/**
 * Fix two things pptx-preview gets wrong in charts: a chart with no title is drawn with the title
 * "图表标题", and series that keep their colour in the theme (as many generators write them) get no
 * colour, so their bars or lines are invisible.
 */
export async function tidyCharts(host: HTMLElement, file: Blob): Promise<void> {
  const els = Array.from(host.querySelectorAll<HTMLElement>('[_echarts_instance_]'));
  if (!els.length) return;
  const [echarts, { unzipSync, strFromU8 }] = await Promise.all([import('echarts'), import('fflate')]);
  // Keep the placeholder only if a chart in the file really uses it as its title.
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => /^ppt\/charts\/chart[^/]*\.xml$/.test(f.name) });
  const titled = Object.values(files).some((b) => strFromU8(b).includes(CHART_TITLE_PLACEHOLDER));
  for (const el of els) {
    const chart = echarts.getInstanceByDom(el);
    if (!chart) continue;
    const o = chart.getOption() as { title?: { text?: string }[]; color?: unknown[] };
    const patch: Record<string, unknown> = {};
    if (!titled && o.title?.some((t) => t.text === CHART_TITLE_PLACEHOLDER)) patch.title = o.title.map((t) => ({ text: t.text === CHART_TITLE_PLACEHOLDER ? '' : t.text }));
    // An empty colour ("") does not survive in the chart's options: the palette is left empty or with gaps.
    if (Array.isArray(o.color) && (!o.color.length || o.color.some((c) => !c))) patch.color = o.color.length ? o.color.map((c, i) => c || OFFICE_COLOURS[i % OFFICE_COLOURS.length]) : OFFICE_COLOURS;
    if (!Object.keys(patch).length) continue;
    chart.setOption({ ...patch, animation: false });
    (chart.getZr() as { flush?: () => void }).flush?.();
  }
}

/** Render every slide of a .pptx at the deck's own aspect ratio. */
export async function renderPptx(file: Blob): Promise<Rendered> {
  const P = await import('pptx-preview');
  const host = offscreen();
  const RENDER_W = 960;
  host.style.width = `${RENDER_W}px`;
  let deck: { width: number; height: number } | null = null;
  try {
    const viewer = P.init(host, { width: RENDER_W, height: 540, mode: 'list' });
    await viewer.preview(await file.arrayBuffer());
    deck = { width: Number(viewer.pptx?.width) || 0, height: Number(viewer.pptx?.height) || 0 };
  } catch { host.remove(); throw new Error('This file could not be read as a PowerPoint presentation.'); }
  const pages = Array.from(host.querySelectorAll<HTMLElement>('.pptx-preview-slide-wrapper'));
  if (!pages.length || !deck.width || !deck.height) {
    host.remove();
    throw new Error('No slides could be read from this file. Only .pptx presentations are supported here; save older .ppt and .odp files as .pptx first.');
  }
  // The renderer may still be placing text after it reports success.
  await new Promise((r) => setTimeout(r, 30));
  await tidyCharts(host, file).catch(() => undefined);
  await inlineAssets(host);
  const sizes = pages.map(() => ({ width: deck!.width, height: deck!.height }));
  const scale = (deck.width * PX_PER_PT) / RENDER_W;
  const body = pages.map((p) => `<div class="devvy-slide">${p.outerHTML}</div>`).join('\n');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Slides</title><style>${slidePrintCss(deck.width, deck.height, scale)}</style></head><body>${body}</body></html>`;
  return { host, pages, sizes, html, dispose: () => host.remove() };
}

/**
 * Draw rendered pages to images and bind them into a PDF. Used when no browser print engine is reachable:
 * every script and font the device has is kept, but the text in the PDF cannot be selected.
 * Word sections taller than one sheet are cut at white rows.
 */
export async function rasterPdf(r: Rendered, signal: AbortSignal, findCut?: (data: Uint8ClampedArray, width: number, height: number, want: number, search: number) => number): Promise<{ blob: Blob; pages: number }> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const scale = 2;
  let pdf: InstanceType<typeof jsPDF> | null = null;
  let count = 0;
  const add = (canvas: HTMLCanvasElement, w: number, h: number) => {
    const orientation = w > h ? 'landscape' : 'portrait';
    if (!pdf) pdf = new jsPDF({ unit: 'pt', format: [w, h], orientation, compress: true });
    else pdf.addPage([w, h], orientation);
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, w, h, undefined, 'FAST');
    count++;
  };
  for (let i = 0; i < r.pages.length; i++) {
    signal.throwIfAborted();
    const el = r.pages[i], size = r.sizes[i];
    const shot = await html2canvas(el, { scale, backgroundColor: '#ffffff', logging: false, useCORS: false });
    const sheetPx = Math.round((shot.width * size.height) / size.width);
    if (shot.height <= sheetPx * 1.02 || !findCut) { add(shot, size.width, size.height); continue; }
    const ctx = shot.getContext('2d', { willReadFrequently: true })!;
    for (let top = 0; top < shot.height - 2 && count < 2000;) {
      const want = Math.min(sheetPx, shot.height - top);
      let used = want;
      if (top + want < shot.height) used = Math.max(Math.floor(want * 0.5), findCut(ctx.getImageData(0, top, shot.width, want).data, shot.width, want, want, Math.floor(want * 0.15)));
      const page = document.createElement('canvas');
      page.width = shot.width; page.height = sheetPx;
      const c = page.getContext('2d')!;
      c.fillStyle = '#fff'; c.fillRect(0, 0, page.width, page.height);
      c.drawImage(shot, 0, top, shot.width, used, 0, 0, shot.width, used);
      add(page, size.width, size.height);
      top += used;
    }
  }
  if (!pdf) throw new Error('This document has no content to convert.');
  return { blob: (pdf as InstanceType<typeof jsPDF>).output('blob'), pages: count };
}
