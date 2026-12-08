/**
 * Build Word documents from HTML, Markdown and plain text with the `docx` library.
 * Headings, nested bullet and numbered lists, tables, pictures, links, code blocks, quotes and
 * inline formatting are kept as real Word structures. Import inside `run`.
 */
import type * as DocxT from 'docx';

export interface BuildOptions {
  /** Page size name. */
  page?: 'A4' | 'Letter' | 'Legal' | 'A3' | 'A5';
  landscape?: boolean;
  /** Page margin in millimetres. */
  marginMm?: number;
  font?: string;
  /** Body size in points. */
  size?: number;
  title?: string;
  author?: string;
}
export interface BuildResult { blob: Blob; bytes: Uint8Array; paragraphs: number; tables: number; images: number; skippedImages: string[] }

/** Page sizes in twentieths of a point (portrait). */
export const PAGE_TWIPS: Record<string, [number, number]> = { A4: [11906, 16838], Letter: [12240, 15840], Legal: [12240, 20160], A3: [16838, 23811], A5: [8391, 11906], B5: [9979, 14175] };
export const MM_TWIPS = 1440 / 25.4;
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

interface Pic { data: Uint8Array; type: 'png' | 'jpg' | 'gif' | 'bmp'; width: number; height: number }

/** Pixel size of a PNG, JPEG, GIF or BMP from its header. */
export function imageSize(b: Uint8Array): { type: Pic['type']; width: number; height: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) return { type: 'png', width: dv.getUint32(16), height: dv.getUint32(20) };
  if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { type: 'gif', width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
  if (b.length > 26 && b[0] === 0x42 && b[1] === 0x4d) return { type: 'bmp', width: Math.abs(dv.getInt32(18, true)), height: Math.abs(dv.getInt32(22, true)) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'jpg', height: dv.getUint16(i + 5), width: dv.getUint16(i + 7) };
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01 || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
      i += 2 + dv.getUint16(i + 2);
    }
    return { type: 'jpg', width: 0, height: 0 };
  }
  return null;
}

function dataUrlBytes(url: string): Uint8Array | null {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(url);
  if (!m) return null;
  try {
    if (m[2]) return Uint8Array.from(atob(m[3].replace(/\s+/g, '')), (c) => c.charCodeAt(0));
    return new TextEncoder().encode(decodeURIComponent(m[3]));
  } catch { return null; }
}

/** Other formats (WebP, AVIF, SVG) are redrawn as PNG where the browser can decode them. */
async function toPng(bytes: Uint8Array, mime: string): Promise<Uint8Array | null> {
  try {
    if (typeof createImageBitmap !== 'function') return null;
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime || 'image/webp' }));
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    const blob: Blob | null = await new Promise((res) => c.toBlob(res, 'image/png'));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch { return null; }
}

async function loadPic(src: string, signal?: AbortSignal): Promise<Pic | null> {
  let bytes = dataUrlBytes(src), mime = /^data:([^;,]*)/.exec(src)?.[1] ?? '';
  if (!bytes && /^(https?:|blob:)/i.test(src)) {
    try {
      const res = await fetch(src, { signal });
      if (!res.ok) return null;
      mime = res.headers.get('content-type') ?? '';
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; return null; }
  }
  if (!bytes) return null;
  let info = imageSize(bytes);
  if (!info) { const png = await toPng(bytes, mime); if (!png) return null; bytes = png; info = imageSize(png); }
  if (!info) return null;
  return { data: bytes, ...info };
}

interface Style { bold?: boolean; italics?: boolean; strike?: boolean; underline?: boolean; code?: boolean; sup?: boolean; sub?: boolean; link?: string; color?: string; highlight?: boolean }
interface Env { list?: { ref: 'ul' | 'ol'; level: number; instance: number }; indent: number; quote: boolean; align?: 'left' | 'center' | 'right' | 'both'; cell?: boolean; head?: boolean; rtl?: boolean }

const BLOCKS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'UL', 'OL', 'LI', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'FOOTER', 'MAIN', 'FIGURE', 'FIGCAPTION', 'DL', 'DT', 'DD', 'ASIDE', 'NAV', 'DETAILS', 'SUMMARY', 'ADDRESS', 'FORM', 'FIELDSET', 'CENTER']);
const hexColor = (v: string | null | undefined): string | undefined => {
  const m = /#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(v ?? '');
  if (m) return (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toUpperCase();
  const r = /rgb\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(v ?? '');
  return r ? [r[1], r[2], r[3]].map((n) => Math.min(255, +n).toString(16).padStart(2, '0')).join('').toUpperCase() : undefined;
};
const styleProp = (el: Element, prop: string) => new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(el.getAttribute('style') ?? '')?.[1]?.trim();

/** HTML to a .docx file. */
export async function htmlToDocx(html: string, opts: BuildOptions = {}, signal?: AbortSignal): Promise<BuildResult> {
  const D: typeof DocxT = await import('docx');
  const root = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html').body;
  const font = opts.font || 'Calibri', body = Math.max(6, opts.size ?? 11), mono = 'Consolas';
  const [pw, ph] = PAGE_TWIPS[opts.page ?? 'A4'] ?? PAGE_TWIPS.A4;
  const pageW = opts.landscape ? ph : pw, pageH = opts.landscape ? pw : ph;
  const margin = Math.round(Math.max(0, opts.marginMm ?? 25.4) * MM_TWIPS);
  const contentPx = ((pageW - 2 * margin) / 1440) * 96;

  // Pictures are fetched first because building the document is synchronous.
  const pics = new Map<Element, Pic | null>();
  const skippedImages: string[] = [];
  for (const img of Array.from(root.querySelectorAll('img'))) {
    signal?.throwIfAborted();
    const src = img.getAttribute('src') ?? '';
    const pic = src ? await loadPic(src, signal) : null;
    pics.set(img, pic);
    if (!pic) skippedImages.push(img.getAttribute('alt') || src.slice(0, 80) || '(no source)');
  }

  let paragraphs = 0, tables = 0, images = 0, olInstance = 0;
  type Child = DocxT.ParagraphChild;

  const run = (text: string, s: Style, pre = false): Child[] => {
    const out: Child[] = [];
    const parts = pre ? text.split('\n') : [text];
    parts.forEach((t, i) => {
      if (i > 0 || t) out.push(new D.TextRun({
        text: pre ? t.replace(/\t/g, '    ') : t, break: i > 0 ? 1 : undefined, bold: s.bold, italics: s.italics, strike: s.strike,
        underline: s.underline || s.link ? {} : undefined, superScript: s.sup, subScript: s.sub,
        font: s.code ? mono : undefined, size: s.code ? Math.round(body * 2 * 0.9) : undefined,
        color: s.link ? '0563C1' : s.color, shading: s.code && !pre ? { type: D.ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' } : undefined,
        highlight: s.highlight ? 'yellow' : undefined,
      }));
    });
    return out;
  };

  const picture = (el: Element): Child[] => {
    const pic = pics.get(el);
    if (!pic) { const alt = el.getAttribute('alt'); return alt ? [new D.TextRun({ text: `[${alt}]`, italics: true, color: '808080' })] : []; }
    let w = Number(el.getAttribute('width')) || pic.width || 300, h = Number(el.getAttribute('height')) || 0;
    const ratio = pic.width && pic.height ? pic.height / pic.width : 0.75;
    if (!h || (el.getAttribute('width') && !el.getAttribute('height'))) h = w * ratio;
    if (!el.getAttribute('width') && el.getAttribute('height')) w = h / ratio;
    if (w > contentPx) { h = (h * contentPx) / w; w = contentPx; }
    images++;
    return [new D.ImageRun({ data: pic.data, type: pic.type, transformation: { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }, altText: { name: el.getAttribute('alt') || 'Picture', description: el.getAttribute('alt') || '', title: el.getAttribute('title') || '' } })];
  };

  const inline = (node: Node, s: Style, out: Child[], pre = false): void => {
    if (node.nodeType === 3) {
      const t = pre ? (node.textContent ?? '') : (node.textContent ?? '').replace(/[ \t\r\n]+/g, ' ');
      if (t) out.push(...wrapLink(run(t, s, pre), s));
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element, tag = el.tagName;
    if (tag === 'BR') { out.push(new D.TextRun({ break: 1 })); return; }
    if (tag === 'IMG') { out.push(...picture(el)); return; }
    if (tag === 'INPUT' && el.getAttribute('type') === 'checkbox') { out.push(new D.TextRun({ text: el.hasAttribute('checked') ? '☑ ' : '☐ ' })); return; }
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'UL' || tag === 'OL' || tag === 'TABLE' || tag === 'TEMPLATE') return;
    const n: Style = { ...s };
    if (tag === 'STRONG' || tag === 'B') n.bold = true;
    if (tag === 'EM' || tag === 'I' || tag === 'CITE' || tag === 'VAR') n.italics = true;
    if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') n.strike = true;
    if (tag === 'U' || tag === 'INS') n.underline = true;
    if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' || tag === 'TT') n.code = true;
    if (tag === 'SUP') n.sup = true;
    if (tag === 'SUB') n.sub = true;
    if (tag === 'MARK') n.highlight = true;
    if (tag === 'A' && /^(https?:|mailto:|tel:)/i.test(el.getAttribute('href') ?? '')) n.link = el.getAttribute('href')!;
    const fw = styleProp(el, 'font-weight');
    if (fw && (/bold/i.test(fw) || Number(fw) >= 600)) n.bold = true;
    if (/italic/i.test(styleProp(el, 'font-style') ?? '')) n.italics = true;
    const deco = styleProp(el, 'text-decoration') ?? '';
    if (/underline/i.test(deco)) n.underline = true;
    if (/line-through/i.test(deco)) n.strike = true;
    const col = hexColor(styleProp(el, 'color') ?? (tag === 'FONT' ? el.getAttribute('color') : null));
    if (col) n.color = col;
    el.childNodes.forEach((c) => inline(c, n, out, pre));
  };
  // Runs that belong to a link are wrapped so the link is clickable in Word.
  const wrapLink = (runs: Child[], s: Style): Child[] => (s.link && runs.length ? [new D.ExternalHyperlink({ link: s.link, children: runs as DocxT.TextRun[] })] : runs);

  const trim = (kids: Child[]) => kids; // whitespace is collapsed while reading; Word ignores a trailing space
  const blocks: (DocxT.Paragraph | DocxT.Table)[] = [];
  type Sink = (DocxT.Paragraph | DocxT.Table)[];

  const para = (kids: Child[], env: Env, extra: Partial<DocxT.IParagraphOptions> = {}): DocxT.Paragraph => {
    paragraphs++;
    return new D.Paragraph({
      children: trim(kids),
      numbering: env.list ? { reference: env.list.ref, level: Math.min(8, env.list.level), instance: env.list.instance } : undefined,
      indent: !env.list && (env.indent || env.quote) ? { left: 720 * (env.indent + (env.quote ? 1 : 0)) } : undefined,
      border: env.quote ? { left: { style: D.BorderStyle.SINGLE, size: 12, color: 'BFBFBF', space: 8 } } : undefined,
      alignment: env.align ? ({ left: D.AlignmentType.LEFT, center: D.AlignmentType.CENTER, right: D.AlignmentType.RIGHT, both: D.AlignmentType.JUSTIFIED } as const)[env.align] : undefined,
      spacing: env.cell ? { before: 40, after: 40 } : undefined,
      bidirectional: env.rtl || undefined,
      ...extra,
    });
  };
  const alignOf = (el: Element, env: Env): Env['align'] => {
    const a = (styleProp(el, 'text-align') ?? el.getAttribute('align') ?? '').toLowerCase();
    return a === 'center' ? 'center' : a === 'right' ? 'right' : a === 'justify' ? 'both' : a === 'left' ? 'left' : env.align;
  };
  const hasBlockChild = (el: Element) => Array.from(el.children).some((c) => BLOCKS.has(c.tagName));
  const inlineOf = (el: Element, s: Style = {}, pre = false) => { const out: Child[] = []; el.childNodes.forEach((c) => inline(c, s, out, pre)); return out; };
  const isBlank = (kids: Child[], el: Element) => !kids.length || (!(el.textContent ?? '').trim() && !el.querySelector('img'));
  const breaksBefore = (el: Element) => /always|page/i.test(styleProp(el, 'page-break-before') ?? styleProp(el, 'break-before') ?? '');
  const breaksAfter = (el: Element) => /always|page/i.test(styleProp(el, 'page-break-after') ?? styleProp(el, 'break-after') ?? '') || el.classList.contains('page-break');

  const table = (el: Element, env: Env): DocxT.Table | null => {
    const trs = Array.from(el.querySelectorAll('tr')).filter((tr) => tr.closest('table') === el);
    const cols = Math.max(0, ...trs.map((tr) => Array.from(tr.children).reduce((n, c) => n + (Number(c.getAttribute('colspan')) || 1), 0)));
    if (!trs.length || !cols) return null;
    const total = pageW - 2 * margin - 720 * env.indent;
    const colW = Math.floor(total / cols);
    const line = { style: D.BorderStyle.SINGLE, size: 4, color: 'A6A6A6' };
    // Cells covered by a rowspan from an earlier row are skipped when counting columns.
    const covered: number[] = [];
    const rows = trs.map((tr) => {
      const cells: DocxT.TableCell[] = [];
      let col = 0;
      const head = tr.parentElement?.tagName === 'THEAD' || Array.from(tr.children).every((c) => c.tagName === 'TH');
      const takeCovered = () => { while ((covered[col] ?? 0) > 0) { covered[col]--; cells.push(new D.TableCell({ children: [new D.Paragraph({})], verticalMerge: D.VerticalMergeType.CONTINUE, width: { size: colW, type: D.WidthType.DXA } })); col++; } };
      for (const c of Array.from(tr.children)) {
        if (c.tagName !== 'TD' && c.tagName !== 'TH') continue;
        takeCovered();
        const span = Math.max(1, Number(c.getAttribute('colspan')) || 1), rspan = Math.max(1, Number(c.getAttribute('rowspan')) || 1);
        const isHead = c.tagName === 'TH' || head;
        const sink: Sink = [];
        const cellEnv: Env = { indent: 0, quote: false, cell: true, head: isHead, align: alignOf(c, { indent: 0, quote: false }) };
        flow(c, cellEnv, sink, isHead ? { bold: true } : {});
        if (!sink.length || sink[sink.length - 1] instanceof D.Table) sink.push(new D.Paragraph({}));
        const fill = hexColor(styleProp(c, 'background-color') ?? styleProp(c, 'background')) ?? (isHead ? 'F2F2F2' : undefined);
        cells.push(new D.TableCell({
          children: sink, columnSpan: span > 1 ? span : undefined, verticalMerge: rspan > 1 ? D.VerticalMergeType.RESTART : undefined,
          width: { size: colW * span, type: D.WidthType.DXA }, shading: fill ? { type: D.ShadingType.CLEAR, fill, color: 'auto' } : undefined,
          margins: { top: 40, bottom: 40, left: 100, right: 100 },
        }));
        if (rspan > 1) for (let k = 0; k < span; k++) covered[col + k] = rspan - 1;
        col += span;
      }
      takeCovered();
      while (col < cols) { cells.push(new D.TableCell({ children: [new D.Paragraph({})], width: { size: colW, type: D.WidthType.DXA } })); col++; }
      return new D.TableRow({ children: cells, tableHeader: head, cantSplit: true });
    });
    tables++;
    return new D.Table({
      rows, width: { size: colW * cols, type: D.WidthType.DXA }, columnWidths: Array(cols).fill(colW), indent: env.indent ? { size: 720 * env.indent, type: D.WidthType.DXA } : undefined,
      borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line },
    });
  };

  /** Lay out the children of a container that may mix loose text and block elements. */
  function flow(el: Element, env: Env, sink: Sink, s: Style = {}): void {
    let loose: Child[] = [];
    const flush = () => { if (loose.length) sink.push(para(loose, env)); loose = []; };
    let looseText = '';
    el.childNodes.forEach((c) => {
      if (c.nodeType === 1 && (BLOCKS.has((c as Element).tagName))) {
        if (looseText.trim() || loose.some((k) => k instanceof D.ImageRun)) flush(); else loose = [];
        looseText = '';
        block(c as Element, env, sink, s);
      } else {
        const before = loose.length;
        inline(c, s, loose);
        if (loose.length > before) looseText += c.textContent ?? '';
        if (c.nodeType === 1 && ((c as Element).tagName === 'IMG' || (c as Element).querySelector?.('img'))) looseText += 'x';
      }
    });
    if (looseText.trim()) flush();
  }

  function block(el: Element, env: Env, sink: Sink, s: Style = {}): void {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE') return;
    if (breaksBefore(el)) sink.push(new D.Paragraph({ children: [new D.PageBreak()] }));
    const dir = (el.getAttribute('dir') ?? '').toLowerCase();
    const local: Env = { ...env, align: alignOf(el, env), rtl: dir === 'rtl' ? true : dir === 'ltr' ? false : env.rtl };
    const h = /^H([1-6])$/.exec(tag);
    if (h) {
      const kids = inlineOf(el, s);
      if (!isBlank(kids, el)) sink.push(para(kids, { ...local, list: undefined }, { heading: [D.HeadingLevel.HEADING_1, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3, D.HeadingLevel.HEADING_4, D.HeadingLevel.HEADING_5, D.HeadingLevel.HEADING_6][+h[1] - 1] }));
    } else if (tag === 'UL' || tag === 'OL') {
      const level = env.list ? env.list.level + 1 : 0;
      const ref = tag === 'OL' ? 'ol' : 'ul';
      const instance = tag === 'OL' ? ++olInstance : 0;
      for (const li of Array.from(el.children)) {
        if (li.tagName !== 'LI') { block(li, env, sink, s); continue; }
        const itemEnv: Env = { ...local, list: { ref, level, instance } };
        // The first run of inline content is the numbered paragraph; later blocks are continuation paragraphs.
        let first = true;
        let loose: Child[] = [], looseText = '';
        const flush = () => {
          if (looseText.trim() || loose.some((k) => k instanceof D.ImageRun)) {
            sink.push(first ? para(loose, itemEnv) : para(loose, { ...local, list: undefined, indent: 0 }, { indent: { left: 720 * (level + 1) } }));
            first = false;
          }
          loose = []; looseText = '';
        };
        li.childNodes.forEach((c) => {
          const ce = c.nodeType === 1 ? (c as Element) : null;
          if (ce && (ce.tagName === 'UL' || ce.tagName === 'OL')) { flush(); if (first) { sink.push(para([], itemEnv)); first = false; } block(ce, itemEnv, sink, s); }
          else if (ce && ce.tagName === 'P') { flush(); const kids = inlineOf(ce, s); if (!isBlank(kids, ce)) { sink.push(first ? para(kids, itemEnv) : para(kids, { ...local, list: undefined, indent: 0 }, { indent: { left: 720 * (level + 1) } })); first = false; } }
          else if (ce && BLOCKS.has(ce.tagName)) { flush(); block(ce, { ...local, list: undefined, indent: level + 1 }, sink, s); first = false; }
          else { inline(c, s, loose); looseText += (c.textContent ?? '') + (ce && (ce.tagName === 'IMG' || ce.tagName === 'INPUT') ? 'x' : ''); }
        });
        flush();
      }
    } else if (tag === 'TABLE') {
      const t = table(el, env);
      if (t) { sink.push(t); if (!env.cell) sink.push(new D.Paragraph({ spacing: { after: 0 } })); }
    } else if (tag === 'HR') {
      if (!breaksAfter(el)) sink.push(new D.Paragraph({ border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: 'A6A6A6', space: 1 } } }));
    } else if (tag === 'PRE') {
      const text = (el.textContent ?? '').replace(/\n$/, '');
      paragraphs++;
      sink.push(new D.Paragraph({
        children: run(text, { ...s, code: true }, true), style: 'CodeBlock',
        indent: env.indent ? { left: 720 * env.indent } : undefined,
      }));
    } else if (tag === 'BLOCKQUOTE') {
      flow(el, { ...local, quote: true, list: undefined, indent: env.indent + (env.list ? env.list.level + 1 : 0) + (env.quote ? 1 : 0) }, sink, { ...s, italics: true });
    } else if (tag === 'DT') {
      const kids = inlineOf(el, { ...s, bold: true });
      if (!isBlank(kids, el)) sink.push(para(kids, local));
    } else if (tag === 'DD') {
      flow(el, { ...local, indent: env.indent + 1 }, sink, s);
    } else if (tag === 'FIGCAPTION') {
      const kids = inlineOf(el, { ...s, italics: true });
      if (!isBlank(kids, el)) sink.push(para(kids, { ...local, align: 'center' }));
    } else if (tag === 'CENTER') {
      flow(el, { ...local, align: 'center' }, sink, s);
    } else if (tag === 'P' || !hasBlockChild(el)) {
      const kids = inlineOf(el, s);
      if (!isBlank(kids, el)) sink.push(para(kids, { ...local, list: undefined }));
    } else flow(el, local, sink, s);
    if (breaksAfter(el)) sink.push(new D.Paragraph({ children: [new D.PageBreak()] }));
  }

  flow(root, { indent: 0, quote: false }, blocks);
  if (!blocks.length) blocks.push(new D.Paragraph({}));

  const bullets = ['•', 'o', '▪'];
  const levels = (ordered: boolean) => Array.from({ length: 9 }, (_, i) => ({
    level: i, format: ordered ? [D.LevelFormat.DECIMAL, D.LevelFormat.LOWER_LETTER, D.LevelFormat.LOWER_ROMAN][i % 3] : D.LevelFormat.BULLET,
    text: ordered ? `%${i + 1}.` : bullets[i % 3], alignment: D.AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 720 * (i + 1), hanging: 360 } }, run: ordered ? undefined : { font: i % 3 === 1 ? 'Courier New' : i % 3 === 2 ? 'Wingdings' : 'Symbol' } },
  }));
  // Symbol and Wingdings bullets use private code points in Word.
  const ul = levels(false).map((l, i) => ({ ...l, text: i % 3 === 0 ? '' : i % 3 === 2 ? '' : 'o' }));
  const headSizes = [20, 16, 14, 12, 11, 11];
  const doc = new D.Document({
    title: opts.title, creator: opts.author ?? '', lastModifiedBy: opts.author ?? '',
    numbering: { config: [{ reference: 'ul', levels: ul }, { reference: 'ol', levels: levels(true) }] },
    styles: {
      default: {
        document: { run: { font, size: body * 2 }, paragraph: { spacing: { after: 160, line: 276 } } },
        ...Object.fromEntries(headSizes.map((sz, i) => [`heading${i + 1}`, { run: { font, size: Math.round((sz * body) / 11) * 2, bold: true, color: i < 2 ? '1F3864' : '2F5496', italics: i >= 4 }, paragraph: { spacing: { before: i === 0 ? 360 : 240, after: 120 }, keepNext: true } }])),
        hyperlink: { run: { color: '0563C1', underline: {} } },
      },
      paragraphStyles: [{ id: 'CodeBlock', name: 'Code Block', basedOn: 'Normal', quickFormat: true,
        run: { font: mono, size: Math.round(body * 2 * 0.9) },
        paragraph: { spacing: { before: 80, after: 160, line: 240 }, shading: { type: D.ShadingType.CLEAR, fill: 'F5F5F5', color: 'auto' },
          border: { top: { style: D.BorderStyle.SINGLE, size: 4, color: 'D9D9D9', space: 4 }, bottom: { style: D.BorderStyle.SINGLE, size: 4, color: 'D9D9D9', space: 4 }, left: { style: D.BorderStyle.SINGLE, size: 4, color: 'D9D9D9', space: 4 }, right: { style: D.BorderStyle.SINGLE, size: 4, color: 'D9D9D9', space: 4 } } } }],
    },
    sections: [{
      properties: { page: { size: { width: pw, height: ph, orientation: opts.landscape ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT }, margin: { top: margin, bottom: margin, left: margin, right: margin } } },
      children: blocks,
    }],
  });
  const bytes = new Uint8Array(await D.Packer.toArrayBuffer(doc));
  return { blob: new Blob([bytes as BlobPart], { type: DOCX_MIME }), bytes, paragraphs, tables, images, skippedImages };
}

/** Markdown (GitHub flavour: tables, task lists, strikethrough, fenced code) to a .docx file. */
export async function markdownToDocx(md: string, opts: BuildOptions = {}, signal?: AbortSignal): Promise<BuildResult> {
  const { marked } = await import('marked');
  let title = opts.title;
  // YAML front matter is metadata, not content.
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(md);
  if (fm) { md = md.slice(fm[0].length); title ??= /^title:\s*["']?(.+?)["']?\s*$/m.exec(fm[1])?.[1]; }
  const html = await marked.parse(md, { gfm: true, breaks: false, async: true });
  title ??= /^#\s+(.+)$/m.exec(md)?.[1]?.replace(/[*_`]/g, '');
  return htmlToDocx(html, { ...opts, title }, signal);
}

const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!));

/**
 * Plain text to HTML ready for `htmlToDocx`. With `detect`, lines that start with a bullet or a
 * number become real lists (indentation gives nesting) and bare web addresses become links.
 */
export function textToHtml(text: string, o: { paragraphs?: 'blank' | 'line'; detect?: boolean; mono?: boolean } = {}): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (o.mono) return `<pre>${esc(lines.join('\n'))}</pre>`;
  const link = (s: string) => (o.detect ? esc(s).replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]]/g, (u) => `<a href="${u.replace(/"/g, '&quot;')}">${u}</a>`) : esc(s));
  const out: string[] = [];
  let buf: string[] = [];
  const stack: { tag: string; indent: number }[] = [];
  const closeLists = (to = 0) => { while (stack.length > to) out.push(`</li></${stack.pop()!.tag}>`); };
  const flush = () => { if (buf.length) out.push(`<p>${buf.map(link).join('<br>')}</p>`); buf = []; };
  for (const raw of lines) {
    const item = o.detect ? /^(\s*)(?:([-*•–])|(\d{1,3}|[a-zA-Z])[.)])\s+(.*)$/.exec(raw) : null;
    if (item && (item[2] || /^\d/.test(item[3]) || stack.length)) {
      flush();
      const indent = item[1].replace(/\t/g, '    ').length, tag = item[2] ? 'ul' : 'ol';
      while (stack.length && stack[stack.length - 1].indent > indent) out.push(`</li></${stack.pop()!.tag}>`);
      const top = stack[stack.length - 1];
      if (top && top.indent === indent && top.tag === tag) out.push('</li><li>');
      else { if (top && top.indent === indent) out.push(`</li></${stack.pop()!.tag}>`); out.push(`<${tag}><li>`); stack.push({ tag, indent }); }
      out.push(link(item[4]));
      continue;
    }
    if (!raw.trim()) { flush(); closeLists(); continue; }
    if (stack.length && /^\s+\S/.test(raw)) { out.push(` ${link(raw.trim())}`); continue; }
    closeLists();
    if (o.paragraphs === 'line') { buf.push(raw); flush(); } else buf.push(raw);
  }
  flush(); closeLists();
  return out.join('');
}
