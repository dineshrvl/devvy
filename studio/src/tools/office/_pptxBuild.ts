/**
 * Building new presentations with pptxgenjs: from Markdown, from an indented outline, and from pictures
 * (one per slide). Import inside `run`.
 */
import { imageSize, toBase64 } from './_pptx';

export interface Run { text: string; bold?: boolean; italic?: boolean; code?: boolean; strike?: boolean; link?: string }
export interface ParaItem { runs: Run[]; level: number; bullet: 'none' | 'bullet' | 'number'; heading?: boolean; quote?: boolean }
export type Block =
  | { kind: 'paras'; items: ParaItem[] }
  | { kind: 'code'; text: string; lang?: string }
  | { kind: 'table'; rows: Run[][][]; header: boolean }
  | { kind: 'image'; src: string; alt: string };
export interface SlideSpec { title: string; blocks: Block[]; notes: string }

export interface Theme { label: string; bg: string; title: string; text: string; accent: string; muted: string; codeBg: string; codeText: string; font: string; titleFont: string }
export const THEMES: Record<string, Theme> = {
  clean: { label: 'Clean (white, blue accent)', bg: 'FFFFFF', title: '111827', text: '374151', accent: '2563EB', muted: '6B7280', codeBg: 'F3F4F6', codeText: '111827', font: 'Arial', titleFont: 'Arial' },
  dark: { label: 'Dark (charcoal, cyan accent)', bg: '111827', title: 'F9FAFB', text: 'D1D5DB', accent: '38BDF8', muted: '9CA3AF', codeBg: '1F2937', codeText: 'E5E7EB', font: 'Arial', titleFont: 'Arial' },
  slate: { label: 'Slate (light grey, teal accent)', bg: 'F1F5F9', title: '0F172A', text: '334155', accent: '0F766E', muted: '64748B', codeBg: 'E2E8F0', codeText: '0F172A', font: 'Arial', titleFont: 'Arial' },
  warm: { label: 'Warm (cream, orange accent, serif titles)', bg: 'FFFBF5', title: '7C2D12', text: '44403C', accent: 'EA580C', muted: '78716C', codeBg: 'F5EFE6', codeText: '44403C', font: 'Arial', titleFont: 'Georgia' },
  ocean: { label: 'Ocean (deep blue, amber accent)', bg: '0C4A6E', title: 'FFFFFF', text: 'E0F2FE', accent: 'FBBF24', muted: 'BAE6FD', codeBg: '075985', codeText: 'F0F9FF', font: 'Arial', titleFont: 'Arial' },
  mono: { label: 'Mono (black on white)', bg: 'FFFFFF', title: '000000', text: '262626', accent: '000000', muted: '737373', codeBg: 'F5F5F5', codeText: '000000', font: 'Arial', titleFont: 'Arial' },
};
export const THEME_CHOICES = Object.entries(THEMES).map(([value, t]) => ({ value, label: t.label }));
export const RATIO_CHOICES = [{ value: '16:9', label: 'Widescreen 16:9' }, { value: '4:3', label: 'Standard 4:3' }];

// ---------------------------------------------------------------------------------------------
// Markdown and outline text to slides

function inline(tokens: any[] | undefined, base: Partial<Run> = {}): Run[] {
  const out: Run[] = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong': out.push(...inline(t.tokens, { ...base, bold: true })); break;
      case 'em': out.push(...inline(t.tokens, { ...base, italic: true })); break;
      case 'del': out.push(...inline(t.tokens, { ...base, strike: true })); break;
      case 'codespan': out.push({ ...base, text: unescape(t.text), code: true }); break;
      case 'link': out.push(...inline(t.tokens?.length ? t.tokens : [{ type: 'text', text: t.href }], { ...base, link: t.href })); break;
      case 'br': out.push({ ...base, text: '\n' }); break;
      case 'image': out.push({ ...base, text: `\u0000IMG${JSON.stringify([t.href, t.text ?? ''])}\u0000` }); break;
      case 'text': if (t.tokens?.length) out.push(...inline(t.tokens, base)); else out.push({ ...base, text: unescape(t.text ?? t.raw ?? '') }); break;
      case 'escape': out.push({ ...base, text: t.text }); break;
      case 'html': { const s = String(t.text ?? t.raw ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''); if (s) out.push({ ...base, text: s }); break; }
      default: if (t.raw) out.push({ ...base, text: String(t.text ?? t.raw) });
    }
  }
  return out;
}
const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const plain = (runs: Run[]) => runs.map((r) => r.text).join('');
const IMG = /\u0000IMG(.*?)\u0000/;

export interface ParseOptions { splitLevel: number; notesMarker: string }

/**
 * Markdown to slides. A heading at `splitLevel` or above starts a slide and is its title; a horizontal rule
 * (---) starts a slide without a title. A paragraph that begins with the notes marker turns the rest of
 * that slide into speaker notes.
 */
export async function markdownToSlides(md: string, opts: ParseOptions): Promise<SlideSpec[]> {
  const { marked } = await import('marked');
  const tokens = marked.lexer(md.replace(/\r\n?/g, '\n'), { gfm: true }) as any[];
  const slides: SlideSpec[] = [];
  let cur: SlideSpec | null = null, inNotes = false;
  const marker = opts.notesMarker.trim().toLowerCase();
  const start = (title = '') => { cur = { title, blocks: [], notes: '' }; slides.push(cur); inNotes = false; return cur; };
  const slide = () => cur ?? start();
  const pushItems = (items: ParaItem[]) => {
    const s = slide(), last = s.blocks[s.blocks.length - 1];
    if (last?.kind === 'paras') last.items.push(...items); else s.blocks.push({ kind: 'paras', items });
  };
  const pushRuns = (runs: Run[], item: Omit<ParaItem, 'runs'>) => {
    // Pictures written inside a paragraph become their own blocks.
    let buf: Run[] = [];
    const flush = () => { if (plain(buf).trim()) pushItems([{ ...item, runs: buf }]); buf = []; };
    for (const r of runs) {
      const m = IMG.exec(r.text);
      if (!m) { buf.push(r); continue; }
      flush();
      const [src, alt] = JSON.parse(m[1]) as [string, string];
      slide().blocks.push({ kind: 'image', src, alt });
    }
    flush();
  };
  const noteText = (t: any): string => (t.type === 'list' ? t.items.map((i: any) => `- ${String(i.text).trim()}`).join('\n') : String(t.text ?? t.raw ?? '').trim());
  const list = (t: any, level: number) => {
    for (const item of t.items as any[]) {
      for (const c of item.tokens as any[]) {
        if (c.type === 'list') list(c, level + 1);
        else if (c.type === 'text' || c.type === 'paragraph') pushRuns([...(item.task ? [{ text: item.checked ? '☑ ' : '☐ ' }] : []), ...inline(c.tokens ?? [{ type: 'text', text: c.text }])], { level: Math.min(level, 8), bullet: t.ordered ? 'number' : 'bullet' });
        else block(c);
      }
    }
  };
  const block = (t: any) => {
    switch (t.type) {
      case 'paragraph': case 'text': pushRuns(inline(t.tokens ?? [{ type: 'text', text: t.text }]), { level: 0, bullet: 'none' }); break;
      case 'heading': pushRuns(inline(t.tokens), { level: 0, bullet: 'none', heading: true }); break;
      case 'list': list(t, 0); break;
      case 'code': slide().blocks.push({ kind: 'code', text: String(t.text).replace(/\t/g, '  '), lang: t.lang || undefined }); break;
      case 'blockquote': for (const c of t.tokens as any[]) { if (c.type === 'paragraph') pushRuns(inline(c.tokens, { italic: true }), { level: 0, bullet: 'none', quote: true }); else block(c); } break;
      case 'table': slide().blocks.push({ kind: 'table', header: true, rows: [t.header.map((c: any) => inline(c.tokens)), ...t.rows.map((r: any[]) => r.map((c) => inline(c.tokens)))] }); break;
      case 'html': { const s = String(t.text ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '').trim(); if (s) pushRuns([{ text: s }], { level: 0, bullet: 'none' }); break; }
      default: break;
    }
  };
  for (const t of tokens) {
    if (t.type === 'space') continue;
    if (t.type === 'heading' && t.depth <= opts.splitLevel) { start(plain(inline(t.tokens)).trim()); continue; }
    if (t.type === 'hr') { start(); continue; }
    if (marker && !inNotes && t.type === 'paragraph' && String(t.text).trim().toLowerCase().startsWith(marker)) {
      inNotes = true;
      slide().notes = String(t.text).trim().slice(marker.length).trim();
      continue;
    }
    if (inNotes) { const s = slide(); s.notes = [s.notes, noteText(t)].filter(Boolean).join('\n'); continue; }
    block(t);
  }
  return slides.filter((s) => s.title || s.blocks.length || s.notes);
}

/**
 * An indented outline to slides: a line that is not indented is a slide title, indented lines are its
 * bullets (one level per tab or per two spaces). A leading "-", "*" or "1." is dropped.
 */
export function outlineToSlides(text: string, notesMarker = 'Notes:'): SlideSpec[] {
  const slides: SlideSpec[] = [];
  const marker = notesMarker.trim().toLowerCase();
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!raw.trim()) continue;
    const indent = /^[ \t]*/.exec(raw)![0];
    const width = [...indent].reduce((n, c) => n + (c === '\t' ? 2 : 1), 0);
    const line = raw.trim().replace(/^(?:[-*+•]|\d+[.)])\s+/, '');
    const cur = slides[slides.length - 1];
    if (marker && cur && line.toLowerCase().startsWith(marker)) { cur.notes = [cur.notes, line.slice(marker.length).trim()].filter(Boolean).join('\n'); continue; }
    if (width < 2 || !cur) { slides.push({ title: line.replace(/^#+\s*/, ''), blocks: [], notes: '' }); continue; }
    const item: ParaItem = { runs: [{ text: line }], level: Math.min(8, Math.floor(width / 2) - 1), bullet: 'bullet' };
    const last = cur.blocks[cur.blocks.length - 1];
    if (last?.kind === 'paras') last.items.push(item); else cur.blocks.push({ kind: 'paras', items: [item] });
  }
  // An opening slide with only a line or two reads as a title slide with a subtitle.
  const first = slides[0]?.blocks[0];
  if (slides.length > 1 && first?.kind === 'paras' && slides[0].blocks.length === 1 && first.items.length <= 2 && first.items.every((i) => i.level === 0)) first.items.forEach((i) => { i.bullet = 'none'; });
  return slides;
}

// ---------------------------------------------------------------------------------------------
// Slides to a .pptx

export interface ResolvedImage { data: string; width: number; height: number }
export interface BuildOptions { theme: string; ratio: '16:9' | '4:3'; slideNumbers: boolean; title?: string; author?: string;
  /** Turn a picture reference from the text into pixels, or null when it cannot be found. */ image?: (src: string) => Promise<ResolvedImage | null> }
export interface BuildResult { bytes: Uint8Array; slides: number; missingImages: string[]; crowded: number[] }

async function newDeck() {
  const mod: any = await import('pptxgenjs');
  const Ctor = mod.default?.default ?? mod.default ?? mod;
  const deck = new Ctor();
  // pptxgenjs fills the file properties with its own name, which would show as the author and title in PowerPoint and file managers.
  deck.author = ''; deck.company = ''; deck.subject = ''; deck.title = '';
  return deck;
}
/**
 * Two repairs to what pptxgenjs writes. It repeats the paragraph properties before every run of a paragraph. Only the first is allowed
 * by the file format, and PowerPoint offers to repair a file that has the others, so they are taken out.
 */
async function tidy(bytes: Uint8Array): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  for (const name of Object.keys(zip.files)) {
    if (!/^ppt\/(slides|notesSlides)\/[^/]+\.xml$/.test(name)) continue;
    const xml = await zip.file(name)!.async('string');
    const fixed = xml.replace(/(<\/a:r>|<a:br\/>|<\/a:fld>)<a:pPr\b[^>]*?(?:\/>|>.*?<\/a:pPr>)/g, '$1');
    if (fixed !== xml) zip.file(name, fixed);
  }
  // It also lists a content type for one slide master per slide, though only the first exists.
  const types = await zip.file('[Content_Types].xml')!.async('string');
  zip.file('[Content_Types].xml', types.replace(/<Override\b[^>]*PartName="\/([^"]+)"[^>]*\/>/g, (m, part) => (zip.file(part) ? m : '')));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
const lineCount = (text: string, perLine: number) => text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / Math.max(8, perLine))), 0);

function textRuns(items: ParaItem[], t: Theme, size: number) {
  const out: any[] = [];
  for (const it of items) {
    const runs = it.runs.filter((r) => r.text.length);
    if (!runs.length) continue;
    runs.forEach((r, i) => {
      const o: any = {};
      if (r.bold || it.heading) o.bold = true;
      if (r.italic) o.italic = true;
      if (r.strike) o.strike = 'sngStrike';
      if (r.code) o.fontFace = 'Courier New';
      if (r.link) o.hyperlink = { url: r.link };
      if (it.heading) { o.color = t.title; o.fontSize = Math.round(size * 1.15); }
      if (it.quote) o.color = t.muted;
      if (i === 0) {
        if (it.bullet === 'bullet') o.bullet = { indent: Math.round(size * 0.9) };
        else if (it.bullet === 'number') o.bullet = { type: 'number', indent: Math.round(size * 1.1) };
        if (it.level) o.indentLevel = it.level;
        o.paraSpaceAfter = Math.round(size * 0.35);
      }
      if (i === runs.length - 1) o.breakLine = true;
      out.push({ text: r.text, options: o });
    });
  }
  return out;
}

export async function buildDeck(slides: SlideSpec[], opts: BuildOptions): Promise<BuildResult> {
  if (!slides.length) throw new Error('There is nothing to put on a slide yet.');
  const t = THEMES[opts.theme] ?? THEMES.clean;
  const pptx = await newDeck();
  const W = opts.ratio === '4:3' ? 10 : 13.333, H = 7.5;
  pptx.layout = opts.ratio === '4:3' ? 'LAYOUT_4x3' : 'LAYOUT_WIDE';
  if (opts.title) pptx.title = opts.title;
  if (opts.author) pptx.author = opts.author;
  const M = W * 0.06;
  const number = opts.slideNumbers ? { x: W - M - 0.8, y: H - 0.5, w: 0.8, h: 0.3, fontSize: 10, color: t.muted, fontFace: t.font, align: 'right' } : undefined;
  pptx.defineSlideMaster({ title: 'DEVVY_CONTENT', background: { color: t.bg }, slideNumber: number, objects: [
    { rect: { x: M, y: 1.38, w: 0.9, h: 0.06, fill: { color: t.accent } } },
    { placeholder: { options: { name: 'title', type: 'title', x: M, y: 0.35, w: W - 2 * M, h: 1.0, fontFace: t.titleFont, fontSize: 30, bold: true, color: t.title, valign: 'middle', align: 'left', margin: 0 }, text: '' } }] });
  pptx.defineSlideMaster({ title: 'DEVVY_TITLE', background: { color: t.bg }, objects: [
    { rect: { x: 0, y: H - 0.22, w: W, h: 0.22, fill: { color: t.accent } } },
    { placeholder: { options: { name: 'title', type: 'title', x: M, y: H * 0.28, w: W - 2 * M, h: 1.6, fontFace: t.titleFont, fontSize: 40, bold: true, color: t.title, valign: 'bottom', align: 'center', margin: 0 }, text: '' } }] });
  const missing: string[] = [], crowded: number[] = [];
  const base = 20;

  for (let n = 0; n < slides.length; n++) {
    const s = slides[n];
    const onlyText = s.blocks.every((b) => b.kind === 'paras' && b.items.every((i) => i.bullet === 'none'));
    const bodyChars = s.blocks.reduce((k, b) => k + (b.kind === 'paras' ? b.items.reduce((m, i) => m + plain(i.runs).length, 0) : 0), 0);
    const isTitle = !!s.title && onlyText && bodyChars <= 160 && (n === 0 || !s.blocks.length);
    const slide = pptx.addSlide({ masterName: isTitle ? 'DEVVY_TITLE' : 'DEVVY_CONTENT' });
    if (s.notes) slide.addNotes(s.notes);
    if (isTitle) {
      slide.addText(s.title, { placeholder: 'title' });
      const sub = s.blocks.flatMap((b) => (b.kind === 'paras' ? b.items : []));
      if (sub.length) slide.addText(textRuns(sub, t, 20), { x: M, y: H * 0.28 + 1.75, w: W - 2 * M, h: 1.4, fontFace: t.font, fontSize: 20, color: t.muted, align: 'center', valign: 'top', fit: 'shrink' });
      continue;
    }
    let top = 0.5;
    if (s.title) { slide.addText(s.title, { placeholder: 'title' }); top = 1.65; }
    const bodyW = W - 2 * M, avail = H - top - 0.65, gap = 0.18;
    const images: (ResolvedImage | null)[] = [];
    for (const b of s.blocks) {
      if (b.kind !== 'image') { images.push(null); continue; }
      let img: ResolvedImage | null = null;
      try { img = (await opts.image?.(b.src)) ?? null; } catch { img = null; }
      if (!img) missing.push(b.src);
      images.push(img);
    }
    const perLine = (size: number, w: number) => (w * 72) / (size * 0.5);
    const want = s.blocks.map((b, i) => {
      if (b.kind === 'paras') return b.items.reduce((h, it) => h + (lineCount(plain(it.runs), perLine(base, bodyW - it.level * 0.4)) * base * 1.25 + base * 0.35) / 72, 0.15);
      if (b.kind === 'code') return (lineCount(b.text, perLine(14, bodyW) * 0.83) * 14 * 1.25) / 72 + 0.3;
      if (b.kind === 'table') return b.rows.length * 0.42;
      const img = images[i];
      return img ? Math.min(avail, bodyW * (img.height / img.width), Math.max(1.5, img.height / 96)) : 0.4;
    });
    const total = want.reduce((a, b) => a + b, 0) + gap * Math.max(0, want.length - 1);
    const k = total > avail ? (avail - gap * Math.max(0, want.length - 1)) / (total - gap * Math.max(0, want.length - 1)) : 1;
    if (k < 0.6) crowded.push(n + 1);
    const size = Math.max(11, Math.round(base * Math.max(0.55, Math.min(1, Math.sqrt(k)))));
    let y = top;
    s.blocks.forEach((b, i) => {
      const h = Math.max(0.3, want[i] * k);
      if (b.kind === 'paras') {
        slide.addText(textRuns(b.items, t, size), { x: M, y, w: bodyW, h, fontFace: t.font, fontSize: size, color: t.text, valign: 'top', margin: 0, fit: 'shrink' });
      } else if (b.kind === 'code') {
        slide.addText(b.text, { x: M, y, w: bodyW, h, fontFace: 'Courier New', fontSize: Math.max(8, Math.round(14 * Math.max(0.6, Math.min(1, k)))), color: t.codeText, fill: { color: t.codeBg }, valign: 'top', margin: 8, fit: 'shrink' });
      } else if (b.kind === 'table') {
        const cols = Math.max(...b.rows.map((r) => r.length));
        const rows = b.rows.map((r, ri) => Array.from({ length: cols }, (_, ci) => ({ text: plain(r[ci] ?? []), options: ri === 0 && b.header ? { bold: true, color: t.bg, fill: { color: t.accent } } : { color: t.text } })));
        slide.addTable(rows, { x: M, y, w: bodyW, colW: Array.from({ length: cols }, () => bodyW / cols), fontFace: t.font, fontSize: Math.max(9, Math.round(14 * Math.max(0.65, Math.min(1, k)))), border: { type: 'solid', pt: 0.75, color: t.muted }, valign: 'middle' });
      } else {
        const img = images[i];
        if (!img) slide.addText(`[picture not found: ${b.alt || b.src}]`, { x: M, y, w: bodyW, h, fontFace: t.font, fontSize: 12, italic: true, color: t.muted, valign: 'top', margin: 0 });
        else {
          const f = Math.min(bodyW / img.width, h / img.height);
          const w = img.width * f, ih = img.height * f;
          slide.addImage({ data: img.data, x: M + (bodyW - w) / 2, y, w, h: ih, altText: b.alt || undefined });
        }
      }
      y += h + gap;
    });
  }
  const bytes = await tidy(new Uint8Array(await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer));
  return { bytes, slides: slides.length, missingImages: [...new Set(missing)], crowded };
}

/** A resolver for picture references: data URLs, then attached files by name, then (optionally) the network. */
export function imageResolver(files: File[], allowFetch: boolean): (src: string) => Promise<ResolvedImage | null> {
  const byName = new Map(files.map((f) => [f.name.toLowerCase(), f]));
  const fromBytes = (bytes: Uint8Array): ResolvedImage | null => {
    const size = imageSize(bytes);
    if (!size || !['png', 'jpg', 'gif'].includes(size.type)) return null;
    return { data: `image/${size.type === 'jpg' ? 'jpeg' : size.type};base64,${toBase64(bytes)}`, width: size.width || 1, height: size.height || 1 };
  };
  return async (src) => {
    const m = /^data:(image\/[a-z+.-]+);base64,(.*)$/is.exec(src);
    if (m) return fromBytes(Uint8Array.from(atob(m[2].replace(/\s/g, '')), (c) => c.charCodeAt(0)));
    let name = src.split(/[?#]/)[0].split(/[\\/]/).pop() ?? '';
    try { name = decodeURIComponent(name); } catch { /* keep as written */ }
    const f = byName.get(name.toLowerCase());
    if (f) return fromBytes(new Uint8Array(await f.arrayBuffer()));
    if (allowFetch && /^https?:\/\//i.test(src)) {
      const res = await fetch(src);
      if (res.ok) return fromBytes(new Uint8Array(await res.arrayBuffer()));
    }
    return null;
  };
}

// ---------------------------------------------------------------------------------------------
// Pictures to slides

export interface SlideImage { data: string; width: number; height: number; notes?: string }
export interface ImageDeckOptions { size: '16:9' | '4:3' | 'match'; mode: 'fit' | 'fill'; background: string; title?: string;
  /** With `size: 'match'`: the slide size in inches when the pictures carry a real size (PDF pages). */ inches?: { w: number; h: number } }

export async function buildImageDeck(images: SlideImage[], opts: ImageDeckOptions): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  if (!images.length) throw new Error('There are no pictures to put on slides.');
  const pptx = await newDeck();
  let W = 13.333, H = 7.5;
  if (opts.size === '4:3') { W = 10; pptx.layout = 'LAYOUT_4x3'; }
  else if (opts.size === 'match') {
    const first = images[0];
    if (opts.inches) { W = opts.inches.w; H = opts.inches.h; } else H = W * (first.height / first.width);
    const f = Math.min(1, 56 / Math.max(W, H));
    W = Math.max(1, W * f); H = Math.max(1, H * f);
    pptx.defineLayout({ name: 'DEVVY_MATCH', width: W, height: H });
    pptx.layout = 'DEVVY_MATCH';
  } else pptx.layout = 'LAYOUT_WIDE';
  if (opts.title) pptx.title = opts.title;
  const bg = (/^#?([0-9a-f]{6})$/i.exec(opts.background)?.[1] ?? 'FFFFFF').toUpperCase();
  for (const img of images) {
    const slide = pptx.addSlide();
    slide.background = { color: bg };
    const ar = img.width / img.height;
    if (opts.mode === 'fill') {
      // Cover: the picture fills the slide and the overflow on the long side is cropped evenly.
      const w = Math.max(W, H * ar), h = w / ar;
      slide.addImage({ data: img.data, x: 0, y: 0, w, h, sizing: { type: 'crop', x: (w - W) / 2, y: (h - H) / 2, w: W, h: H } });
    } else {
      const w = Math.min(W, H * ar), h = w / ar;
      slide.addImage({ data: img.data, x: (W - w) / 2, y: (H - h) / 2, w, h });
    }
    if (img.notes?.trim()) slide.addNotes(img.notes.trim());
  }
  return { bytes: await tidy(new Uint8Array(await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer)), width: W, height: H };
}
