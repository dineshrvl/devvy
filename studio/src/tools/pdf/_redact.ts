/**
 * Redaction shared by PDF Studio and the Search and redact mode.
 *
 * Two methods. The Devvy backend edits the page content: the text under each box is taken out of the file and the
 * rest of the page stays real text. This device cannot do that, so it replaces each affected page with a picture
 * of itself with the boxes painted in. Pages the backend cannot edit safely are also replaced with pictures.
 */
import type { ApiClient } from '~/platform/api';
import { isBackendDown, pdfBackend, type FindResult, type PageRect, type Query, type RedactReport, type Rect, type TextMatch } from './_backend';
import type { TextItem } from './_pdfjs';
import type { Annot, PageState, Raster } from './_studioSave';

export type Engine = 'auto' | 'backend' | 'device';

/**
 * Built-in patterns. The same list exists on the backend; keep the two in step.
 * They always match regardless of capitals (a lowercase IBAN or email is still one); Whole word applies to them too.
 */
export const PATTERNS: Record<string, { label: string; source: string; flags: string; hint: string }> = {
  email: { label: 'Email addresses', source: '[A-Za-z0-9._%+\\-]+@[A-Za-z0-9.\\-]+\\.[A-Za-z]{2,}', flags: 'gi', hint: 'name@example.com' },
  phone: { label: 'Phone numbers', source: '(?<![\\w.])(?:\\+\\d{1,3}[ .\\-]?)?(?:\\(\\d{2,5}\\)[ .\\-]?)?\\d{2,5}(?:[ .\\-]?\\d{2,5}){1,4}(?![\\w])', flags: 'g', hint: '7 to 15 digits, with or without a country code' },
  card: { label: 'Card numbers', source: '(?<![\\d\\-])(?:\\d[ \\-]?){12,18}\\d(?![\\d\\-])', flags: 'g', hint: '13 to 19 digits that pass the card check sum' },
  ssn: { label: 'US social security numbers', source: '(?<![\\d\\-])\\d{3}-\\d{2}-\\d{4}(?![\\d\\-])', flags: 'g', hint: '123-45-6789' },
  iban: { label: 'IBAN account numbers', source: '\\b[A-Z]{2}\\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\\b', flags: 'gi', hint: 'DE89 3704 0044 0532 0130 00' },
  date: { label: 'Dates written in digits', source: '(?<![\\d/.\\-])(?:\\d{1,2}[/.\\-]\\d{1,2}[/.\\-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2})(?![\\d/.\\-])', flags: 'g', hint: '03/04/2021 or 2021-04-03' },
};

export function luhn(digits: string): boolean {
  let total = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (alt) d = d > 4 ? d * 2 - 9 : d * 2;
    total += d; alt = !alt;
  }
  return digits.length > 0 && total % 10 === 0;
}
/** The extra check a pattern match must pass: card numbers need a valid check sum, phone numbers 7 to 15 digits. */
export function accept(kind: string, text: string): boolean {
  const digits = text.replace(/\D/g, '');
  if (kind === 'card') return digits.length >= 13 && digits.length <= 19 && luhn(digits);
  if (kind === 'phone') return digits.length >= 7 && digits.length <= 15;
  return true;
}

export interface SearchSpec { terms?: string[]; kinds?: string[]; regex?: string; matchCase?: boolean; wholeWord?: boolean }
/** The list of searches to run, in the form both the backend and this device understand. */
export function buildQueries(s: SearchSpec): Query[] {
  const out: Query[] = [];
  for (const t of s.terms ?? []) if (t.trim()) out.push({ kind: 'text', value: t.trim(), case: !!s.matchCase, whole_word: !!s.wholeWord });
  for (const k of s.kinds ?? []) if (PATTERNS[k]) out.push(s.wholeWord ? { kind: k, whole_word: true } : { kind: k });
  if (s.regex?.trim()) out.push({ kind: 'regex', value: s.regex.trim(), case: !!s.matchCase });
  return out;
}
const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function toRegExp(q: Query): RegExp {
  if (PATTERNS[q.kind]) {
    const p = PATTERNS[q.kind], flags = p.flags.includes('i') ? p.flags : p.flags + 'i';
    return q.whole_word ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${p.source})(?![\\p{L}\\p{N}_])`, flags + 'u') : new RegExp(p.source, flags);
  }
  const flags = q.case ? 'gu' : 'giu';
  if (q.kind === 'regex') {
    try { return new RegExp(q.value ?? '', flags); } catch (e) { throw new Error(`That pattern is not valid: ${(e as Error).message}`); }
  }
  const body = (q.value ?? '').trim().split(/\s+/).map(escape).join('\\s+');
  return new RegExp(q.whole_word ? `(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])` : body, flags);
}

/**
 * Search the text runs pdf.js reports for each page. Positions inside a run are estimated from its width,
 * so boxes are padded slightly; the backend search measures every letter instead.
 */
export function deviceFind(pages: { items: TextItem[] }[], queries: Query[], limit = 5000): TextMatch[] {
  const out: TextMatch[] = [];
  const rx = queries.map((q) => [q.kind, toRegExp(q)] as const);
  for (let pi = 0; pi < pages.length; pi++) {
    const pg = pages[pi];
    let text = '';
    const owner: (number | null)[] = [], offset: number[] = [];
    pg.items.forEach((it, k) => {
      for (let c = 0; c < it.str.length; c++) { owner.push(k); offset.push(c); }
      text += it.str;
      const next = pg.items[k + 1];
      const sep = it.eol ? '\n' : next && !/\s$/.test(it.str) && !/^\s/.test(next.str) && next.x - (it.x + it.width) > 0.25 * (it.height || 10) ? ' ' : '';
      if (sep) { text += sep; owner.push(null); offset.push(0); }
    });
    for (const [kind, re] of rx) {
      re.lastIndex = 0;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        if (!m[0]) { re.lastIndex++; continue; }
        if (!accept(kind, m[0])) continue;
        const spans = new Map<number, [number, number]>();
        for (let c = m.index; c < m.index + m[0].length; c++) {
          const k = owner[c];
          if (k === null || k === undefined) continue;
          const s = spans.get(k);
          if (s) s[1] = offset[c]; else spans.set(k, [offset[c], offset[c]]);
        }
        const rects: Rect[] = [];
        for (const [k, [a, b]] of spans) rects.push(runBox(pg.items[k], a, b));
        if (rects.length) out.push({ page: pi + 1, kind, text: m[0].replace(/\s+/g, ' '), rects });
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

/**
 * The box covering characters `a` to `b` of a run. Upright runs are placed by their top edge; a rotated run
 * (pdf.js reports its angle) starts at its baseline and runs along its angle, so the box is the upright
 * rectangle around the turned glyphs.
 */
export function runBox(it: TextItem, a: number, b: number): Rect {
  const len = Math.max(1, it.str.length), pad = Math.max(1, it.height * 0.12);
  const angle = it.angle ?? 0;
  if (!angle) return { x: it.x + (it.width * a) / len - pad, y: it.y - it.height * 0.08, w: (it.width * (b - a + 1)) / len + 2 * pad, h: it.height * 1.24 };
  // Along the text and towards the top of the letters, in page coordinates with y pointing down.
  const ux = Math.cos(angle), uy = Math.sin(angle), vx = Math.sin(angle), vy = -Math.cos(angle);
  const s0 = (it.width * a) / len - pad, s1 = (it.width * (b + 1)) / len + pad;
  const t0 = -it.height * 0.16, t1 = it.height * 1.08;
  const xs: number[] = [], ys: number[] = [];
  for (const s of [s0, s1]) for (const t of [t0, t1]) { xs.push(it.x + s * ux + t * vx); ys.push(it.y + s * uy + t * vy); }
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** The device search caps the list at this many matches and says so. */
export const DEVICE_LIMIT = 5000;

export interface Found extends FindResult { engine: 'backend' | 'device' }
/** Find text on the backend when it is running (exact letter positions), otherwise on this device. */
export async function findText(bytes: Uint8Array, queries: Query[], engine: Engine, signal?: AbortSignal, api?: ApiClient): Promise<Found> {
  if (!queries.length) throw new Error('Enter a word, phrase or pattern to look for.');
  queries.forEach(toRegExp); // a bad pattern is reported before anything is uploaded
  if (engine !== 'device') {
    try { return { ...(await pdfBackend.find(bytes, queries, signal, api)), engine: 'backend' }; }
    catch (e) { if ((e as Error)?.name === 'AbortError' || engine === 'backend' || !isBackendDown(e)) throw e; }
  }
  const J = await import('./_pdfjs');
  const pdf = await J.openPdf(bytes);
  try {
    const pages: { items: TextItem[] }[] = [];
    for (let i = 1; i <= pdf.numPages; i++) { signal?.throwIfAborted(); pages.push(await J.pageItems(await pdf.getPage(i))); }
    const matches = deviceFind(pages, queries, DEVICE_LIMIT + 1);
    return { matches: matches.slice(0, DEVICE_LIMIT), unread_pages: [], truncated: matches.length > DEVICE_LIMIT, engine: 'device' };
  } finally { await J.closePdf(pdf); }
}

export type Rasterise = (pageIndex: number, rects: Rect[]) => Promise<Raster>;
/** Pictures of pages with the given areas painted black, drawn by pdf.js at `dpi`. The file is opened on first use. */
export function pdfjsRasteriser(bytes: Uint8Array, dpi = 200): { rasterise: Rasterise; close: () => Promise<void> } {
  let opened: Promise<{ J: typeof import('./_pdfjs'); pdf: import('./_pdfjs').PDFDocumentProxy }> | null = null;
  const open = () => (opened ??= import('./_pdfjs').then(async (J) => ({ J, pdf: await J.openPdf(bytes) })));
  return {
    close: async () => { if (opened) { const { J, pdf } = await opened; await J.closePdf(pdf); } },
    rasterise: async (index, rects) => {
      const { J, pdf } = await open();
      const page = await pdf.getPage(index + 1);
      const one = page.getViewport({ scale: 1 });
      const k = Math.min(dpi / 72, Math.sqrt(60_000_000 / (one.width * one.height)));
      const canvas = await J.renderPage(page, k);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#000';
      rects.forEach((r) => ctx.fillRect(Math.floor(r.x * k) - 1, Math.floor(r.y * k) - 1, Math.ceil(r.w * k) + 2, Math.ceil(r.h * k) + 2));
      const data = new Uint8Array(await (await J.canvasToBlob(canvas, 'image/jpeg', 0.92)).arrayBuffer());
      canvas.width = canvas.height = 0;
      return { data, width: one.width, height: one.height };
    },
  };
}

export interface RedactOutcome {
  bytes: Uint8Array;
  engine: 'backend' | 'device';
  /** Page numbers (from 1) where the text was removed and the rest stays selectable. */
  textPages: number[];
  /** Page numbers that were replaced with a picture, and why. */
  picturePages: { page: number; reason: string }[];
  report?: RedactReport;
  /** True when the file was rebuilt on this device, which drops bookmarks, form fields and attachments. */
  rebuilt: boolean;
  notes: string[];
}
export interface RedactOptions { engine?: Engine; stripMetadata?: boolean; removeHiddenLayers?: boolean; rasterise: Rasterise; pageCount: number; signal?: AbortSignal; api?: ApiClient }

export const DEVICE_REASON = 'this device cannot edit page content, so the page was replaced with a picture';

/** Carry out the redactions on a whole document. `rects` use page numbers from 1. */
export async function redactDocument(bytes: Uint8Array, rects: PageRect[], o: RedactOptions): Promise<RedactOutcome> {
  const { buildPdf } = await import('./_studioSave');
  const pages: PageState[] = Array.from({ length: o.pageCount }, (_, i) => ({ id: `p${i}`, src: i, rot: 0 }));
  const annots: Annot[] = rects.map((r, i) => ({ id: `r${i}`, page: `p${r.page - 1}`, type: 'redact' as const, x: r.x, y: r.y, w: r.w, h: r.h }));
  const hooks = { rasterise: o.rasterise };
  const notes: string[] = [];
  if ((o.engine ?? 'auto') !== 'device') {
    try {
      const { bytes: edited, report } = await pdfBackend.redact(bytes, rects, { stripMetadata: o.stripMetadata, removeHiddenLayers: o.removeHiddenLayers }, o.signal, o.api);
      const textPages = report.pages.filter((p) => p.method === 'content' && p.areas > 0).map((p) => p.page);
      const picturePages = report.pages.filter((p) => p.method === 'raster').map((p) => ({ page: p.page, reason: p.reason ?? 'its content could not be edited safely' }));
      if (report.signatures_invalidated) notes.push('This PDF carried a certificate signature. Changing the file breaks it; the signature will show as invalid.');
      if (!picturePages.length) return { bytes: edited, engine: 'backend', textPages, picturePages, report, rebuilt: false, notes };
      const out = await buildPdf(edited, pages, annots, hooks, { textRedacted: new Set(textPages.map((n) => n - 1)), forceRaster: new Set(picturePages.map((p) => p.page - 1)), dropInfo: !!o.stripMetadata });
      return { bytes: out, engine: 'backend', textPages, picturePages, report, rebuilt: true, notes };
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || o.engine === 'backend' || !isBackendDown(e)) throw e;
    }
  }
  if (o.removeHiddenLayers) notes.push('Hidden layers were not removed: that needs the Devvy backend. On pages turned into pictures, hidden content is gone because it is not drawn.');
  const touched = [...new Set(rects.map((r) => r.page))].sort((a, b) => a - b);
  const out = await buildPdf(bytes, pages, annots, hooks, { dropInfo: !!o.stripMetadata });
  return { bytes: out, engine: 'device', textPages: [], picturePages: touched.map((page) => ({ page, reason: DEVICE_REASON })), rebuilt: true, notes };
}

const list = (ns: number[]) => ns.join(', ');
/** One or two plain sentences saying what happened to which pages. */
export function describeOutcome(r: RedactOutcome): string {
  const parts: string[] = [];
  if (r.textPages.length) parts.push(`Text removed from the file on page${r.textPages.length === 1 ? '' : 's'} ${list(r.textPages)}; the rest of ${r.textPages.length === 1 ? 'that page' : 'those pages'} is still selectable text.`);
  for (const p of r.picturePages) if (p.reason !== DEVICE_REASON) parts.push(`Page ${p.page} was replaced with a picture because ${p.reason}.`);
  const plain = r.picturePages.filter((p) => p.reason === DEVICE_REASON).map((p) => p.page);
  if (plain.length) parts.push(`Page${plain.length === 1 ? '' : 's'} ${list(plain)} ${plain.length === 1 ? 'was' : 'were'} replaced with ${plain.length === 1 ? 'a picture' : 'pictures'} on this device, so the covered content is gone and the text there can no longer be selected.`);
  if (r.rebuilt) parts.push('Bookmarks, fillable form fields and attachments are not kept when a page is replaced with a picture.');
  return [...parts, ...r.notes].join(' ');
}
