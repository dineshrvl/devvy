/** Turn simple HTML (as produced from a Word document) into a paginated PDF with selectable text. Import inside `run`. */
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';

export interface Run { text: string; bold?: boolean; italic?: boolean; mono?: boolean; link?: boolean }
export type Block =
  | { kind: 'text'; runs: Run[]; size: number; indent: number; prefix?: string; before: number; after: number; align?: 'left' | 'center' | 'right'; pre?: boolean }
  | { kind: 'image'; src: string; indent: number }
  | { kind: 'table'; rows: { runs: Run[]; head: boolean }[][] }
  | { kind: 'rule' };

const HEAD: Record<string, [number, number, number]> = { H1: [22, 14, 8], H2: [17, 12, 6], H3: [14, 10, 5], H4: [12.5, 8, 4], H5: [11.5, 8, 4], H6: [11, 8, 4] };
const BLOCK_TAGS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'UL', 'OL', 'LI', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'FOOTER', 'MAIN', 'FIGURE']);

/** Parse HTML into a flat list of blocks to lay out. */
export function htmlToBlocks(html: string, body = 11): Block[] {
  const root = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html').body;
  const out: Block[] = [];

  const inline = (node: Node, style: Omit<Run, 'text'>, runs: Run[], images: string[], pre = false) => {
    if (node.nodeType === 3) {
      const t = pre ? (node.textContent ?? '') : (node.textContent ?? '').replace(/\s+/g, ' ');
      if (t) runs.push({ ...style, text: t });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName;
    if (tag === 'BR') { runs.push({ ...style, text: '\n' }); return; }
    if (tag === 'IMG') { const src = el.getAttribute('src'); if (src) images.push(src); return; }
    if (tag === 'UL' || tag === 'OL' || tag === 'TABLE' || tag === 'SCRIPT' || tag === 'STYLE') return;
    const next = { ...style };
    if (tag === 'STRONG' || tag === 'B') next.bold = true;
    if (tag === 'EM' || tag === 'I') next.italic = true;
    if (tag === 'CODE' || tag === 'TT' || tag === 'KBD') next.mono = true;
    if (tag === 'A' && el.getAttribute('href')) next.link = true;
    el.childNodes.forEach((c) => inline(c, next, runs, images, pre));
  };
  const trimRuns = (runs: Run[]) => {
    while (runs.length && !runs[0].text.trim() && runs[0].text !== '\n') runs.shift();
    while (runs.length && !runs[runs.length - 1].text.trim()) runs.pop();
    if (runs.length) { runs[0] = { ...runs[0], text: runs[0].text.replace(/^ +/, '') }; const l = runs.length - 1; runs[l] = { ...runs[l], text: runs[l].text.replace(/ +$/, '') }; }
    return runs;
  };
  const textBlock = (el: Element, o: Partial<Extract<Block, { kind: 'text' }>> & { style?: Omit<Run, 'text'> }, indent: number) => {
    const runs: Run[] = [], images: string[] = [];
    el.childNodes.forEach((c) => inline(c, o.style ?? {}, runs, images, o.pre));
    if (!o.pre) trimRuns(runs);
    const align = /text-align:\s*(center|right)/.exec(el.getAttribute('style') ?? '')?.[1] as 'center' | 'right' | undefined;
    if (runs.length) out.push({ kind: 'text', runs, size: o.size ?? body, indent, prefix: o.prefix, before: o.before ?? 0, after: o.after ?? body * 0.6, align, pre: o.pre });
    images.forEach((src) => out.push({ kind: 'image', src, indent }));
  };
  const hasBlockChild = (el: Element) => [...el.children].some((c) => BLOCK_TAGS.has(c.tagName));

  const walk = (el: Element, indent: number) => {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE') return;
    if (HEAD[tag]) { const [size, before, after] = HEAD[tag]; textBlock(el, { size, before, after, style: { bold: true } }, indent); return; }
    if (tag === 'UL' || tag === 'OL') {
      let n = Number(el.getAttribute('start')) || 1;
      for (const li of [...el.children]) {
        if (li.tagName !== 'LI') { walk(li, indent + 1); continue; }
        textBlock(li, { prefix: tag === 'OL' ? `${n++}.` : '•', after: body * 0.25 }, indent + 1);
        for (const c of [...li.children]) if (c.tagName === 'UL' || c.tagName === 'OL' || c.tagName === 'TABLE') walk(c, indent + 1);
      }
      return;
    }
    if (tag === 'TABLE') {
      const rows = [...el.querySelectorAll('tr')].filter((tr) => tr.closest('table') === el).map((tr) => [...tr.children].filter((c) => c.tagName === 'TD' || c.tagName === 'TH').map((cell) => {
        const runs: Run[] = [];
        const visit = (n: Node) => {
          if (n.nodeType === 1 && BLOCK_TAGS.has((n as Element).tagName)) { if (runs.length && runs[runs.length - 1].text !== '\n') runs.push({ text: '\n' }); n.childNodes.forEach(visit); }
          else inline(n, { bold: cell.tagName === 'TH' }, runs, []);
        };
        cell.childNodes.forEach(visit);
        return { runs: trimRuns(runs), head: cell.tagName === 'TH' };
      })).filter((r) => r.length);
      if (rows.length) out.push({ kind: 'table', rows });
      return;
    }
    if (tag === 'HR') { out.push({ kind: 'rule' }); return; }
    if (tag === 'IMG') { const src = el.getAttribute('src'); if (src) out.push({ kind: 'image', src, indent }); return; }
    if (tag === 'PRE') { textBlock(el, { pre: true, style: { mono: true }, size: body * 0.9 }, indent); return; }
    if (tag === 'BLOCKQUOTE') { [...el.children].length && hasBlockChild(el) ? [...el.children].forEach((c) => walk(c, indent + 1)) : textBlock(el, { style: { italic: true } }, indent + 1); return; }
    if (tag !== 'P' && hasBlockChild(el)) {
      // Mixed content: keep loose text between block children as its own paragraph.
      let loose: Node[] = [];
      const flush = () => {
        if (!loose.length) return;
        const p = el.ownerDocument.createElement('p');
        loose.forEach((n) => p.appendChild(n.cloneNode(true)));
        textBlock(p, {}, indent);
        loose = [];
      };
      el.childNodes.forEach((c) => { if (c.nodeType === 1 && BLOCK_TAGS.has((c as Element).tagName)) { flush(); walk(c as Element, indent); } else loose.push(c); });
      flush();
      return;
    }
    textBlock(el, {}, indent);
  };
  walk(root, 0);
  return out;
}

const SWAP: Record<string, string> = { ' ': ' ', '‑': '-', '‐': '-', '→': '->', '←': '<-', '✓': 'x', '✔': 'x', '\t': '    ', '​': '', '﻿': '', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ' };

export interface PdfOptions { pageSize: [number, number]; margin: number; font?: 'helvetica' | 'times' }

/** Lay blocks out on pages. `replaced` counts characters the built-in fonts could not draw. */
export async function blocksToPdf(blocks: Block[], opts: PdfOptions): Promise<{ doc: PDFDocument; replaced: number; chars: number }> {
  const doc = await PDFDocument.create();
  const times = opts.font === 'times';
  const F = {
    r: await doc.embedFont(times ? StandardFonts.TimesRoman : StandardFonts.Helvetica), b: await doc.embedFont(times ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold),
    i: await doc.embedFont(times ? StandardFonts.TimesRomanItalic : StandardFonts.HelveticaOblique), bi: await doc.embedFont(times ? StandardFonts.TimesRomanBoldItalic : StandardFonts.HelveticaBoldOblique),
    m: await doc.embedFont(StandardFonts.Courier), mb: await doc.embedFont(StandardFonts.CourierBold),
  };
  const charset = new Set(F.r.getCharacterSet());
  let replaced = 0, chars = 0;
  const clean = (s: string) => {
    let o = '';
    for (const ch of s) {
      chars++;
      const c = SWAP[ch] ?? ch;
      if (c === '' ) continue;
      if ([...c].every((x) => charset.has(x.codePointAt(0)!))) o += c;
      else { o += '?'; replaced++; }
    }
    return o;
  };
  const fontOf = (r: Run): PDFFont => (r.mono ? (r.bold ? F.mb : F.m) : r.bold && r.italic ? F.bi : r.bold ? F.b : r.italic ? F.i : F.r);

  const [pw, ph] = opts.pageSize;
  const m = opts.margin;
  const cw = pw - 2 * m;
  let page: PDFPage = doc.addPage([pw, ph]);
  let y = ph - m;
  const newPage = () => { page = doc.addPage([pw, ph]); y = ph - m; };
  const ensure = (h: number) => { if (y - h < m && y < ph - m) newPage(); };

  interface Seg { text: string; font: PDFFont; width: number; link?: boolean }
  /** Break runs into lines no wider than `max`. */
  const wrap = (runs: Run[], size: number, max: number, pre = false): Seg[][] => {
    const lines: Seg[][] = [[]];
    let width = 0;
    const push = (text: string, font: PDFFont, link?: boolean) => {
      const w = font.widthOfTextAtSize(text, size);
      const line = lines[lines.length - 1];
      const last = line[line.length - 1];
      if (last && last.font === font && last.link === link) { last.text += text; last.width += w; } else line.push({ text, font, width: w, link });
      width += w;
    };
    const nl = () => { lines.push([]); width = 0; };
    for (const run of runs) {
      const font = fontOf(run);
      for (const part of run.text.split(pre ? /(\n)/ : /(\n|[ ]+)/)) {
        if (!part) continue;
        if (part === '\n') { nl(); continue; }
        const text = clean(part);
        if (!text) continue;
        const isSpace = !pre && !text.trim();
        if (isSpace) { if (width > 0) push(' ', font, run.link); continue; }
        let word = text;
        let w = font.widthOfTextAtSize(word, size);
        if (width + w > max && width > 0) { const line = lines[lines.length - 1]; const last = line[line.length - 1]; if (last && last.text.endsWith(' ')) { last.text = last.text.slice(0, -1); } nl(); }
        while (w > max && word.length > 1) {
          let n = word.length - 1;
          while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > max - width) n--;
          push(word.slice(0, n), font, run.link); nl();
          word = word.slice(n); w = font.widthOfTextAtSize(word, size);
        }
        push(word, font, run.link);
      }
    }
    while (lines.length > 1 && !lines[lines.length - 1].length) lines.pop();
    return lines;
  };
  const drawLine = (segs: Seg[], x: number, baseline: number, size: number, target: PDFPage = page) => {
    for (const s of segs) {
      if (s.text.trim()) target.drawText(s.text, { x, y: baseline, size, font: s.font, color: s.link ? rgb(0.05, 0.3, 0.75) : rgb(0.08, 0.08, 0.08) });
      if (s.link) target.drawLine({ start: { x, y: baseline - 1.2 }, end: { x: x + s.width, y: baseline - 1.2 }, thickness: 0.5, color: rgb(0.05, 0.3, 0.75) });
      x += s.width;
    }
  };

  for (const b of blocks) {
    if (b.kind === 'rule') {
      ensure(12); y -= 6;
      page.drawLine({ start: { x: m, y }, end: { x: pw - m, y }, thickness: 0.5, color: rgb(0.6, 0.6, 0.6) });
      y -= 6; continue;
    }
    if (b.kind === 'image') {
      const match = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is.exec(b.src);
      if (!match) continue;
      try {
        const bytes = Uint8Array.from(atob(match[2].replace(/\s/g, '')), (c) => c.charCodeAt(0));
        const img = /jpe?g/i.test(match[1]) ? await doc.embedJpg(bytes) : /png/i.test(match[1]) ? await doc.embedPng(bytes) : null;
        if (!img) continue;
        const maxW = cw - b.indent * 18, maxH = ph - 2 * m;
        const s = Math.min(1, maxW / (img.width * 0.75), maxH / (img.height * 0.75));
        const w = img.width * 0.75 * s, h = img.height * 0.75 * s;
        ensure(h + 6);
        page.drawImage(img, { x: m + b.indent * 18, y: y - h, width: w, height: h });
        y -= h + 8;
      } catch { /* an unreadable picture is skipped */ }
      continue;
    }
    if (b.kind === 'table') {
      const cols = Math.max(...b.rows.map((r) => r.length));
      const colW = cw / cols, pad = 4, size = 9.5, lh = size * 1.35;
      y -= 4;
      for (const row of b.rows) {
        const cells = row.map((c) => wrap(c.runs, size, colW - 2 * pad));
        const h = Math.max(1, ...cells.map((c) => c.length)) * lh + 2 * pad;
        ensure(h);
        cells.forEach((lines, ci) => {
          const x = m + ci * colW;
          page.drawRectangle({ x, y: y - h, width: colW, height: h, borderColor: rgb(0.7, 0.7, 0.7), borderWidth: 0.5, color: row[ci].head ? rgb(0.94, 0.94, 0.94) : undefined });
          lines.forEach((segs, li) => drawLine(segs, x + pad, y - pad - size * 0.8 - li * lh, size));
        });
        y -= h;
      }
      y -= 8; continue;
    }
    const indent = b.indent * 18;
    const lh = b.size * (b.pre ? 1.25 : 1.4);
    const lines = wrap(b.runs, b.size, cw - indent, b.pre);
    y -= b.before;
    // Keep a heading with at least the line that follows it.
    ensure(b.size > 12 ? lh * 2.5 : lh);
    lines.forEach((segs, li) => {
      ensure(lh);
      y -= lh;
      const width = segs.reduce((n, s) => n + s.width, 0);
      const x = m + indent + (b.align === 'center' ? (cw - indent - width) / 2 : b.align === 'right' ? cw - indent - width : 0);
      if (li === 0 && b.prefix) { const p = clean(b.prefix); page.drawText(p, { x: m + indent - F.r.widthOfTextAtSize(p, b.size) - 5, y: y + lh * 0.25, size: b.size, font: F.r, color: rgb(0.08, 0.08, 0.08) }); }
      drawLine(segs, x, y + lh * 0.25, b.size);
    });
    y -= b.after;
  }
  return { doc, replaced, chars };
}

/** CSS used when a document is drawn as page images instead. */
export const DOC_CSS = `
.devvy-doc{font:14.5px/1.5 -apple-system,"Segoe UI",Helvetica,Arial,sans-serif;color:#111;background:#fff;word-wrap:break-word}
.devvy-doc h1{font-size:28px;margin:18px 0 10px}.devvy-doc h2{font-size:22px;margin:16px 0 8px}.devvy-doc h3{font-size:18px;margin:14px 0 6px}
.devvy-doc h4,.devvy-doc h5,.devvy-doc h6{font-size:15px;margin:12px 0 6px}.devvy-doc p{margin:0 0 9px}.devvy-doc ul,.devvy-doc ol{margin:0 0 9px;padding-left:26px}
.devvy-doc table{border-collapse:collapse;margin:8px 0;width:100%}.devvy-doc td,.devvy-doc th{border:1px solid #bbb;padding:4px 6px;vertical-align:top;text-align:left}
.devvy-doc th{background:#f0f0f0}.devvy-doc img{max-width:100%;height:auto}.devvy-doc a{color:#0b4fbf}.devvy-doc pre{white-space:pre-wrap;font-size:12.5px}`;

/** Row at or above `want` where a page can be cut without slicing through content (a fully white row). */
export function findCut(data: Uint8ClampedArray | Uint8Array, width: number, height: number, want: number, search: number): number {
  const limit = Math.max(1, want - search);
  for (let y = Math.min(want, height) - 1; y >= limit; y--) {
    let white = true;
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) { white = false; break; }
    if (white) return y;
  }
  return Math.min(want, height);
}
