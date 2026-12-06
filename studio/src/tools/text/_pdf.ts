/**
 * On-device fallback for Text and Markdown to PDF: real, selectable text drawn with jsPDF. The first choice
 * is the backend's browser engine (see markdown.ts); this runs when that is not reachable. Noto Sans is
 * embedded so currency signs and Latin, Greek and Cyrillic text are right; other scripts need the browser engine.
 */
import type { jsPDF } from 'jspdf';
import { notoSansCovers, useNotoSans } from '~/tools/_shared/pdf-export';
import { extractFootnotes, highlightCode, HL_LIGHT } from './_md';

export interface PdfOptions {
  size?: 'a4' | 'letter' | 'legal' | 'a5' | 'a3';
  landscape?: boolean;
  /** Page margin in millimetres. */
  margin?: number;
  /** Body text size in points. */
  fontSize?: number;
  font?: 'helvetica' | 'times' | 'courier';
  lineHeight?: number;
  pageNumbers?: boolean;
  title?: string;
}
export interface PdfResult { blob: Blob; pages: number; replaced: number; unicodeFont: boolean; images: number; missingImages: number }

interface Run { text: string; bold?: boolean; italic?: boolean; code?: boolean; link?: string; strike?: boolean; color?: [number, number, number] }
interface BlockStyle { size: number; indent?: number; bold?: boolean; color?: [number, number, number]; mono?: boolean; background?: [number, number, number]; keepSpaces?: boolean }

// Characters the built-in PDF fonts can draw besides Latin-1 (the Windows-1252 extras).
const CP1252 = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const SUBSTITUTE: Record<string, string> = { '→': '->', '←': '<-', '✓': 'x', '✔': 'x', '−': '-', '‑': '-', '‐': '-', '\u00A0': ' ', '\u2009': ' ', '\u202F': ' ', '\u2003': ' ', '\u2002': ' ', '≤': '<=', '≥': '>=', '≠': '!=', '×': 'x' };

class Writer {
  doc: jsPDF; margin: number; width: number; pageH: number; y: number; replaced = 0; quote = 0; noto = false; images = 0; missingImages = 0;
  constructor(doc: jsPDF, private o: Required<Omit<PdfOptions, 'title'>>) {
    this.doc = doc;
    this.margin = (o.margin * 72) / 25.4;
    this.width = doc.internal.pageSize.getWidth() - this.margin * 2;
    this.pageH = doc.internal.pageSize.getHeight();
    this.y = this.margin;
    if (this.width < 72) throw new Error('The margins leave no room for text. Use a smaller margin or a larger page.');
  }
  get bottom() { return this.pageH - this.margin - (this.o.pageNumbers ? 14 : 0); }
  clean(s: string): string {
    let out = '';
    for (const ch of s.replace(/\t/g, '    ')) {
      const c = ch.codePointAt(0)!;
      if (c < 256 || CP1252.includes(ch)) out += ch;
      else if (this.noto && notoSansCovers(ch)) out += ch;
      else if (SUBSTITUTE[ch] !== undefined) out += SUBSTITUTE[ch];
      else if (/\p{M}|\uFE0F|\u200D|\u200B/u.test(ch)) continue;
      else { out += '?'; this.replaced++; }
    }
    return out;
  }
  ensure(h: number) { if (this.y + h > this.bottom && this.y > this.margin) { this.doc.addPage(); this.y = this.margin; } }
  gap(h: number) { if (this.y > this.margin) this.y = Math.min(this.y + h, this.bottom + 1); }
  private setFont(r: Run, s: BlockStyle) {
    const bold = r.bold || s.bold, mono = r.code || s.mono;
    // eslint-disable-next-line no-control-regex
    const latin = /^[\u0000-\u00ff]*$/.test(r.text);
    if (this.noto && !(mono && latin) && !(this.o.font === 'courier' && latin)) this.doc.setFont('NotoSans', bold ? 'bold' : r.italic ? 'italic' : 'normal');
    else this.doc.setFont(mono ? 'courier' : this.o.font, bold && r.italic ? 'bolditalic' : bold ? 'bold' : r.italic ? 'italic' : 'normal');
    this.doc.setFontSize(r.code && !s.mono ? s.size * 0.92 : s.size);
  }
  /** Lay out styled runs with word wrap. */
  runs(runs: Run[], s: BlockStyle) {
    const left = this.margin + (s.indent ?? 0) + this.quote * 14;
    const maxW = this.margin + this.width - left - (s.background ? 8 : 0);
    const lineH = s.size * this.o.lineHeight;
    type Piece = { text: string; run: Run; w: number; space: boolean };
    const lines: Piece[][] = [[]];
    let used = 0;
    let fresh = true; // at the start of a line the author began, as opposed to one made by wrapping
    const newLine = (wrapped: boolean) => { lines.push([]); used = 0; fresh = !wrapped; };
    const push = (text: string, run: Run, space: boolean) => { const w = this.doc.getTextWidth(text); lines[lines.length - 1].push({ text, run, w, space }); used += w; };
    for (const run of runs) {
      this.setFont(run, s);
      const parts = this.clean(run.text).split(/(\n|[ ]+)/).filter((p) => p !== '');
      for (const part of parts) {
        if (part === '\n') { newLine(false); continue; }
        const space = part.trim() === '';
        if (space && used === 0 && !(s.keepSpaces && fresh)) continue;
        const w = this.doc.getTextWidth(part);
        if (used + w <= maxW) { push(part, run, space); continue; }
        if (space) { newLine(true); continue; }
        if (w <= maxW) { newLine(true); push(part, run, space); continue; }
        // A single word wider than the line: break it by character.
        let chunk = '';
        for (const ch of part) {
          if (used + this.doc.getTextWidth(chunk + ch) > maxW && (chunk || used > 0)) {
            if (chunk) push(chunk, run, false);
            newLine(true); chunk = ch;
          } else chunk += ch;
        }
        if (chunk) push(chunk, run, false);
      }
    }
    for (const line of lines) {
      while (line.length && line[line.length - 1].space) line.pop();
      this.ensure(lineH);
      if (s.background) { this.doc.setFillColor(...s.background); this.doc.rect(left - 6, this.y, maxW + 14, lineH + 0.5, 'F'); }
      for (let q = 0; q < this.quote; q++) { this.doc.setFillColor(200, 205, 212); this.doc.rect(this.margin + q * 14 + 2, this.y, 2.5, lineH + 0.5, 'F'); }
      let x = left;
      const base = this.y + lineH / 2 + s.size * 0.33;
      for (const p of line) {
        this.setFont(p.run, s);
        const color = p.run.link ? [9, 105, 218] as const : p.run.color ?? s.color ?? (this.quote ? [90, 99, 110] as const : [20, 23, 28] as const);
        this.doc.setTextColor(color[0], color[1], color[2]);
        if (p.run.code && !s.mono && !p.space) { this.doc.setFillColor(238, 240, 243); this.doc.rect(x - 1, this.y + lineH * 0.14, p.w + 2, lineH * 0.76, 'F'); }
        this.doc.text(p.text, x, base);
        if (p.run.link && /^(https?:|mailto:)/i.test(p.run.link)) this.doc.link(x, this.y, p.w, lineH, { url: p.run.link });
        if (p.run.strike) { this.doc.setDrawColor(color[0], color[1], color[2]); this.doc.setLineWidth(0.6); this.doc.line(x, base - s.size * 0.28, x + p.w, base - s.size * 0.28); }
        x += p.w;
      }
      this.y += lineH;
    }
  }
  rule() {
    this.ensure(12);
    this.doc.setDrawColor(208, 215, 222); this.doc.setLineWidth(0.75);
    this.doc.line(this.margin, this.y + 6, this.margin + this.width, this.y + 6);
    this.y += 12;
  }
  finish(): number {
    const pages = this.doc.getNumberOfPages();
    if (this.o.pageNumbers) {
      for (let p = 1; p <= pages; p++) {
        this.doc.setPage(p);
        this.doc.setFont(this.noto ? 'NotoSans' : this.o.font, 'normal'); this.doc.setFontSize(8.5); this.doc.setTextColor(120, 126, 136);
        this.doc.text(`${p} / ${pages}`, this.doc.internal.pageSize.getWidth() / 2, this.pageH - this.margin + 2, { align: 'center' });
      }
    }
    return pages;
  }
}

async function start(o: PdfOptions): Promise<Writer> {
  const { jsPDF } = await import('jspdf');
  const full = { size: o.size ?? 'a4', landscape: !!o.landscape, margin: Math.max(0, o.margin ?? 20), fontSize: Math.min(72, Math.max(4, o.fontSize ?? 11)),
    font: o.font ?? 'helvetica', lineHeight: Math.min(3, Math.max(1, o.lineHeight ?? 1.45)), pageNumbers: !!o.pageNumbers };
  const doc = new jsPDF({ unit: 'pt', format: full.size, orientation: full.landscape ? 'landscape' : 'portrait', compress: true });
  if (o.title) doc.setProperties({ title: o.title });
  const w = new Writer(doc, full);
  // The bundled font is fetched from the app's own files. When that fails (tests, odd hosts) the built-in fonts are used.
  try { await useNotoSans(doc); w.noto = true; } catch { w.noto = false; }
  return w;
}
const result = (w: Writer): PdfResult => { const pages = w.finish(); return { blob: w.doc.output('blob'), pages, replaced: w.replaced, unicodeFont: w.noto, images: w.images, missingImages: w.missingImages }; };

interface Picture { data: string; format: 'PNG' | 'JPEG'; w: number; h: number }
/** Load a picture for the PDF. Returns null where pictures cannot be decoded or fetched. */
async function loadPicture(src: string, signal?: AbortSignal): Promise<Picture | null> {
  try {
    if (!/^(data:image\/|https?:|blob:)/i.test(src) || typeof createImageBitmap !== 'function') return null;
    const blob = await (await fetch(src, { signal })).blob();
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale)); canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const g = canvas.getContext('2d');
    if (!g) return null;
    const jpeg = /jpe?g/i.test(blob.type);
    if (jpeg) { g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); }
    g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.92), format: jpeg ? 'JPEG' : 'PNG', w: bmp.width, h: bmp.height };
  } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; return null; }
}

const HL_CLASS: [RegExp, string][] = [[/comment|quote/, 'comment'], [/keyword|selector-tag|doctag|type/, 'keyword'], [/string|regexp/, 'string'],
  [/number|literal|attr|variable|operator/, 'number'], [/title|section/, 'title'], [/built_in|symbol|bullet/, 'builtin'], [/name|tag/, 'tag'], [/meta/, 'meta']];
const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
/** highlight.js HTML to coloured runs. */
export function highlightRuns(html: string): Run[] {
  const out: Run[] = [];
  const stack: ([number, number, number] | undefined)[] = [];
  const re = /<span class="([^"]*)">|<\/span>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[1] !== undefined) { const hit = HL_CLASS.find(([r]) => r.test(m![1])); stack.push(hit ? rgb(HL_LIGHT[hit[1]]) : stack[stack.length - 1]); }
    else if (m[2] !== undefined) out.push({ text: decode(m[2]), color: stack[stack.length - 1] });
    else stack.pop();
  }
  return out;
}

export async function textToPdf(text: string, o: PdfOptions = {}): Promise<PdfResult> {
  const w = await start(o);
  const size = Math.min(72, Math.max(4, o.fontSize ?? 11));
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (line.trim() === '') { w.ensure(size * (o.lineHeight ?? 1.45)); w.y += size * (o.lineHeight ?? 1.45); continue; }
    w.runs([{ text: line }], { size, keepSpaces: true });
  }
  return result(w);
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');

function inline(tokens: any[] | undefined, base: Partial<Run> = {}): Run[] {
  const out: Run[] = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong': out.push(...inline(t.tokens, { ...base, bold: true })); break;
      case 'em': out.push(...inline(t.tokens, { ...base, italic: true })); break;
      case 'del': out.push(...inline(t.tokens, { ...base, strike: true })); break;
      case 'link': out.push(...inline(t.tokens, { ...base, link: t.href })); break;
      case 'codespan': out.push({ ...base, text: decode(t.text), code: true }); break;
      case 'br': out.push({ ...base, text: '\n' }); break;
      case 'image': out.push({ ...base, text: `[image: ${t.text || t.href}]`, italic: true }); break;
      case 'html': if (/^<br\s*\/?>/i.test(t.raw)) out.push({ ...base, text: '\n' }); break;
      case 'checkbox': break;
      case 'text': if (t.tokens?.length) out.push(...inline(t.tokens, base)); else out.push({ ...base, text: decode(t.text).replace(/\n/g, ' ') }); break;
      case 'escape': out.push({ ...base, text: decode(t.text) }); break;
      default: if (t.text) out.push({ ...base, text: decode(String(t.text)) });
    }
  }
  return out;
}
const plain = (tokens: any[] | undefined) => inline(tokens).map((r) => r.text).join('');

export async function markdownToPdf(source: string, o: PdfOptions = {}, signal?: AbortSignal): Promise<PdfResult> {
  const { marked } = await import('marked');
  const w = await start(o);
  // Footnotes: references become [n] and the notes are listed at the end.
  const fn = extractFootnotes(source);
  let md = fn.body;
  if (fn.notes.length) {
    const num = new Map(fn.notes.map((n, i) => [n.id, i + 1]));
    md = md.replace(/\[\^([^\]\s]+)\]/g, (all, id) => (num.has(id) ? `<sup>[${num.get(id)}]</sup>` : all));
    md += `\n\n---\n\n${fn.notes.map((n, i) => `${i + 1}. ${n.text.replace(/\n/g, '\n   ')}`).join('\n')}\n`;
  }
  const tokens = marked.lexer(md);
  // Pictures and code colours need async work, so they are prepared before the layout pass.
  const pictures = new Map<string, Picture | null>();
  const colours = new Map<any, Run[]>();
  const prepare = async (list: any[]) => {
    for (const t of list) {
      if (t.type === 'image' && !pictures.has(t.href)) pictures.set(t.href, await loadPicture(t.href, signal));
      if (t.type === 'code' && t.lang) { const h = await highlightCode(t.text, String(t.lang).trim().split(/\s+/)[0]); if (h !== null) colours.set(t, highlightRuns(h)); }
      if (t.tokens) await prepare(t.tokens);
      if (t.items) await prepare(t.items);
      if (t.type === 'table') { for (const c of t.header) await prepare(c.tokens ?? []); for (const r of t.rows) for (const c of r) await prepare(c.tokens ?? []); }
    }
  };
  await prepare(tokens as any[]);
  const drawPicture = (t: any, indent: number): boolean => {
    const pic = pictures.get(t.href);
    if (!pic) { w.missingImages++; return false; }
    const maxW = w.width - indent - w.quote * 14;
    const maxH = w.bottom - w.margin;
    let pw = Math.min(maxW, pic.w * 0.75), ph = (pw / pic.w) * pic.h;
    if (ph > maxH) { ph = maxH; pw = (ph / pic.h) * pic.w; }
    w.ensure(ph + 4);
    w.doc.addImage(pic.data, pic.format, w.margin + indent + w.quote * 14, w.y, pw, ph, undefined, 'FAST');
    w.y += ph + 6; w.images++;
    return true;
  };
  const size = Math.min(72, Math.max(4, o.fontSize ?? 11));
  const lh = Math.min(3, Math.max(1, o.lineHeight ?? 1.45));
  const HEAD = [1.9, 1.5, 1.25, 1.1, 1, 0.9];

  const blocks = (tokens: any[], indent: number) => {
    for (const t of tokens) {
      switch (t.type) {
        case 'space': break;
        case 'heading': {
          const hs = size * HEAD[Math.min(5, t.depth - 1)];
          w.gap(hs * 0.7);
          w.ensure(hs * lh + size * lh * 2);
          w.runs(inline(t.tokens), { size: hs, bold: true, indent });
          if (t.depth <= 2) { w.y += 2; w.rule(); } else w.y += size * 0.35;
          break;
        }
        case 'paragraph': {
          // Pictures standing on their own are drawn; a picture inside a sentence is named in the text.
          const parts = (t.tokens ?? []).filter((x: any) => !(x.type === 'text' && !String(x.text).trim()) && x.type !== 'br');
          const pics = parts.flatMap((x: any) => (x.type === 'image' ? [x] : x.type === 'link' && x.tokens?.length === 1 && x.tokens[0].type === 'image' ? [x.tokens[0]] : [null]));
          if (pics.length && pics.every(Boolean)) {
            for (const pic of pics) if (!drawPicture(pic, indent)) { w.runs(inline([pic]), { size, indent }); w.y += size * 0.6; }
            break;
          }
          w.runs(inline(t.tokens), { size, indent }); w.y += size * 0.6; break;
        }
        case 'text': w.runs(inline(t.tokens ?? [{ type: 'text', text: t.text }]), { size, indent }); break;
        case 'code': {
          w.y += 2;
          const style = { size: size * 0.86, mono: true, indent: indent + 6, background: [244, 246, 248] as [number, number, number], keepSpaces: true };
          const hl = colours.get(t);
          if (hl) {
            // Split the coloured runs into source lines so each line gets its own background strip.
            let line: Run[] = [];
            const flush = () => { w.runs(line.length ? line : [{ text: ' ' }], style); line = []; };
            for (const r of hl) r.text.split('\n').forEach((piece, k) => { if (k) flush(); if (piece) line.push({ ...r, text: piece }); });
            flush();
          } else for (const line of String(t.text).split('\n')) w.runs([{ text: line === '' ? ' ' : line }], style);
          w.y += size * 0.75;
          break;
        }
        case 'blockquote': w.quote++; blocks(t.tokens ?? [], indent); w.quote--; w.y += size * 0.2; break;
        case 'hr': w.rule(); w.y += size * 0.3; break;
        case 'list': {
          let n = Number(t.start) || 1;
          for (const item of t.items as any[]) {
            const label = t.ordered ? `${n++}.` : '•';
            const pad = t.ordered ? Math.max(18, size * 0.62 * (String(n).length + 1.5)) : 14;
            w.ensure(size * lh);
            w.doc.setFont(w.noto ? 'NotoSans' : o.font ?? 'helvetica', 'normal'); w.doc.setFontSize(size); w.doc.setTextColor(20, 23, 28);
            w.doc.text(label, w.margin + indent + w.quote * 14 + (t.ordered ? 0 : 3), w.y + (size * lh) / 2 + size * 0.33);
            const first = item.tokens?.[0];
            const leadText = first && (first.type === 'text' || first.type === 'paragraph');
            const rest = (item.tokens ?? []).slice(leadText ? 1 : 0);
            const lead: Run[] = item.task ? [{ text: item.checked ? '[x] ' : '[ ] ', code: true }] : [];
            if (leadText) w.runs([...lead, ...inline(first.tokens ?? [{ type: 'text', text: first.text }])], { size, indent: indent + pad });
            else if (lead.length) w.runs(lead, { size, indent: indent + pad });
            if (rest.length) { if (t.loose) w.y += size * 0.3; blocks(rest, indent + pad); }
            if (t.loose) w.y += size * 0.4;
          }
          if (indent === 0) w.y += size * 0.6;
          break;
        }
        case 'table': {
          const cols = t.header.length || 1;
          const colW = (w.width - indent) / cols, padX = 5, padY = 4;
          const fs = size * 0.92, lineH = fs * 1.3;
          const drawRow = (cells: any[], header: boolean) => {
            w.doc.setFont(w.noto ? 'NotoSans' : o.font ?? 'helvetica', header ? 'bold' : 'normal'); w.doc.setFontSize(fs);
            const texts: string[][] = cells.map((c) => w.doc.splitTextToSize(w.clean(plain(c.tokens)) || ' ', colW - padX * 2));
            const h = Math.max(...texts.map((x) => x.length)) * lineH + padY * 2;
            w.ensure(h);
            texts.forEach((lines, i) => {
              const x = w.margin + indent + i * colW;
              if (header) { w.doc.setFillColor(244, 246, 248); w.doc.rect(x, w.y, colW, h, 'F'); }
              w.doc.setDrawColor(208, 215, 222); w.doc.setLineWidth(0.5); w.doc.rect(x, w.y, colW, h, 'S');
              w.doc.setTextColor(20, 23, 28); w.doc.setFont(w.noto ? 'NotoSans' : o.font ?? 'helvetica', header ? 'bold' : 'normal'); w.doc.setFontSize(fs);
              const align = t.align?.[i];
              lines.forEach((ln, k) => {
                const tx = align === 'right' ? x + colW - padX : align === 'center' ? x + colW / 2 : x + padX;
                w.doc.text(ln, tx, w.y + padY + lineH * k + fs, { align: align === 'right' ? 'right' : align === 'center' ? 'center' : 'left' });
              });
            });
            w.y += h;
          };
          drawRow(t.header, true);
          for (const row of t.rows) drawRow(row, false);
          w.y += size * 0.8;
          break;
        }
        case 'html': {
          const text = String(t.text ?? '').replace(/<[^>]+>/g, '').trim();
          if (text) { w.runs([{ text: decode(text) }], { size, indent }); w.y += size * 0.6; }
          break;
        }
        default: if (t.tokens) blocks(t.tokens, indent); else if (t.text) w.runs([{ text: decode(String(t.text)) }], { size, indent });
      }
    }
  };
  blocks(tokens as any[], 0);
  return result(w);
}
