/**
 * Label sheets: Avery and A4 templates, thermal label sizes and a custom grid, the position of every label
 * on the page, and the PDF made from a list (a barcode or QR code plus text lines on each label).
 * Codes are drawn with bwip-js as vector paths, so they stay sharp at any printer resolution.
 */
import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib';
import { fillRow, type Row } from '~/tools/_shared/rows';
import { MM, IN, type LabelTemplate, LABEL_TEMPLATES, CODE_TYPES, SAMPLE_LABELS } from './_labelTemplates';
export { MM, type LabelTemplate, LABEL_TEMPLATES, CODE_TYPES, SAMPLE_LABELS } from './_labelTemplates';

export interface CustomGrid { page: string; pageW?: number; pageH?: number; cols: number; rows: number; w: number; h: number; top: number; left: number; gapX: number; gapY: number }
const PAGES: Record<string, [number, number]> = { a4: [210 * MM, 297 * MM], letter: [8.5 * IN, 11 * IN], a5: [148 * MM, 210 * MM], legal: [8.5 * IN, 14 * IN] };

/** A template from custom measurements in millimetres. Checks that the grid fits on the page. */
export function customTemplate(g: CustomGrid): LabelTemplate {
  const cols = Math.max(1, Math.round(g.cols)), rows = Math.max(1, Math.round(g.rows));
  const page: [number, number] = g.page === 'custom' ? [Math.max(10, Number(g.pageW) || 0) * MM, Math.max(10, Number(g.pageH) || 0) * MM] : PAGES[g.page] ?? PAGES.a4;
  const t: LabelTemplate = { id: 'custom', label: 'Custom grid', page, cols, rows, w: Math.max(5, g.w) * MM, h: Math.max(5, g.h) * MM, top: Math.max(0, g.top) * MM, left: Math.max(0, g.left) * MM, gapX: Math.max(0, g.gapX) * MM, gapY: Math.max(0, g.gapY) * MM };
  const usedW = t.left + cols * t.w + (cols - 1) * t.gapX, usedH = t.top + rows * t.h + (rows - 1) * t.gapY;
  if (usedW > page[0] + 0.5 || usedH > page[1] + 0.5) {
    throw new Error(`The grid does not fit on the page: it needs ${(usedW / MM).toFixed(1)} x ${(usedH / MM).toFixed(1)} mm and the page is ${(page[0] / MM).toFixed(1)} x ${(page[1] / MM).toFixed(1)} mm.`);
  }
  return t;
}

export interface Slot { x: number; y: number; w: number; h: number }
/** Every label on one page, row by row from the top left. x and y are from the bottom left (PDF space), in points. */
export function slots(t: LabelTemplate): Slot[] {
  const out: Slot[] = [];
  for (let r = 0; r < t.rows; r++) for (let c = 0; c < t.cols; c++) {
    const x = t.left + c * (t.w + t.gapX), top = t.top + r * (t.h + t.gapY);
    out.push({ x, y: t.page[1] - top - t.h, w: t.w, h: t.h });
  }
  return out;
}

export interface LabelItem { code: string; lines: string[] }

/** The labels to print: each row filled from the templates, repeated `copies` times (or by a copies column). */
export function buildItems(rows: Row[], o: { code: string; text: string; copies?: number; copiesColumn?: string }): LabelItem[] {
  const out: LabelItem[] = [];
  rows.forEach((row, i) => {
    const code = o.code.trim() ? fillRow(o.code, row, i + 1).trim() : '';
    const lines = o.text.trim() ? fillRow(o.text, row, i + 1).split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
    let copies = Math.max(1, Math.round(o.copies ?? 1));
    if (o.copiesColumn) { const v = Number(fillRow(`{${o.copiesColumn}}`, row, i + 1)); copies = isFinite(v) ? Math.max(0, Math.round(v)) : copies; }
    for (let k = 0; k < copies; k++) out.push({ code, lines });
  });
  return out;
}

/** Spread items over pages, leaving the first `skip` positions of the first page empty (a partly used sheet). */
export function paginate<T>(items: T[], perPage: number, skip = 0): (T | null)[][] {
  const s = Math.max(0, Math.min(perPage - 1, Math.round(skip)));
  const all: (T | null)[] = [...Array(s).fill(null), ...items];
  const pages: (T | null)[][] = [];
  for (let i = 0; i < all.length; i += perPage) pages.push(all.slice(i, i + perPage));
  return pages.length ? pages : [[]];
}
export const isTwoD = (type: string) => !!CODE_TYPES.find((c) => c.value === type)?.twoD;

export interface Area { x: number; y: number; w: number; h: number }
/**
 * Where the code and the text go inside one label. `side` puts the code on the left and the text on the right
 * (good for QR codes on wide labels); `stack` puts the code on top and the text below.
 */
export function layoutLabel(s: Slot, o: { pad: number; type: string; lines: number; layout: 'auto' | 'side' | 'stack'; fontSize: number }): { code: Area | null; text: Area | null; side: boolean } {
  const inner = { x: s.x + o.pad, y: s.y + o.pad, w: Math.max(1, s.w - 2 * o.pad), h: Math.max(1, s.h - 2 * o.pad) };
  if (o.type === 'none') return { code: null, text: o.lines ? inner : null, side: false };
  if (!o.lines) return { code: inner, text: null, side: false };
  const side = o.layout === 'side' || (o.layout === 'auto' && isTwoD(o.type) && inner.w / inner.h > 1.25);
  const gap = Math.min(inner.w, inner.h) * 0.06;
  if (side) {
    const cw = Math.min(inner.h, inner.w * 0.5);
    return { code: { x: inner.x, y: inner.y + (inner.h - cw) / 2, w: cw, h: cw }, text: { x: inner.x + cw + gap, y: inner.y, w: inner.w - cw - gap, h: inner.h }, side };
  }
  const textH = Math.min(inner.h * 0.5, o.lines * o.fontSize * 1.2);
  const codeH = inner.h - textH - gap;
  return { code: { x: inner.x, y: inner.y + textH + gap, w: inner.w, h: Math.max(1, codeH) }, text: { x: inner.x, y: inner.y, w: inner.w, h: textH }, side };
}

/** The size that fits every line in the box: at most `max`, at least 4 pt. */
export function fitFont(lines: string[], box: { w: number; h: number }, max: number, width: (s: string, size: number) => number): number {
  let size = max;
  while (size > 4) {
    const tallEnough = lines.length * size * 1.15 <= box.h + 0.01;
    if (tallEnough && lines.every((l) => width(l, size) <= box.w + 0.01)) return size;
    size -= 0.5;
  }
  return 4;
}

/** An SVG from bwip-js for a value, sized to `area`'s proportions for linear codes. Throws the library's message. */
export async function codeSvg(type: string, value: string, area: { w: number; h: number }, humanText: boolean): Promise<string> {
  const bwip: any = await import('bwip-js/browser');
  const lib = bwip.default ?? bwip;
  const base: Record<string, unknown> = { bcid: type, text: value, scale: 2, paddingwidth: 0, paddingheight: 0 };
  if (isTwoD(type)) return lib.toSVG(base);
  if (humanText) { base.includetext = true; base.textxalign = 'center'; }
  // Bar height is in millimetres (at scale 1). Draw once, then redraw with the height that matches the area's shape.
  const first = lib.toSVG({ ...base, height: 10 }) as string;
  const s1 = viewBox(first);
  const barPx = 10 * MM * 2, extra = Math.max(0, s1.height - barPx);
  const wantH = s1.width * (area.h / Math.max(1, area.w));
  const bar = Math.max(4, Math.min(60, ((wantH - extra) / 2) / MM));
  return lib.toSVG({ ...base, height: bar });
}

export function viewBox(svg: string): { width: number; height: number } {
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  return { width: m ? Number(m[1]) : 0, height: m ? Number(m[2]) : 0 };
}

/** Draw an SVG from bwip-js into `area`, centred and scaled to fit. */
export function drawSvg(page: PDFPage, svg: string, area: Area, rgb: (r: number, g: number, b: number) => any) {
  const { width, height } = viewBox(svg);
  if (!width || !height) return;
  const k = Math.min(area.w / width, area.h / height);
  const x = area.x + (area.w - width * k) / 2, top = area.y + (area.h + height * k) / 2;
  for (const m of svg.matchAll(/<path\b([^>]*)>/g)) {
    const d = /\sd="([^"]+)"/.exec(m[1])?.[1];
    if (!d) continue;
    const stroke = /\sstroke="#([0-9a-f]{6})"/i.exec(m[1])?.[1];
    const sw = Number(/\sstroke-width="([\d.]+)"/.exec(m[1])?.[1] ?? 1);
    if (stroke && !/\sfill="#/.test(m[1])) page.drawSvgPath(d, { x, y: top, scale: k, borderColor: rgb(0, 0, 0), borderWidth: sw * k });
    else page.drawSvgPath(d, { x, y: top, scale: k, color: rgb(0, 0, 0) });
  }
}

/** Text the font can draw: characters it has no glyph for become "?". */
export function drawable(font: PDFFont, s: string): string {
  try { font.widthOfTextAtSize(s, 10); return s; } catch { /* some characters are missing */ }
  return [...s].map((ch) => { try { font.widthOfTextAtSize(ch, 10); return ch; } catch { return '?'; } }).join('');
}

export interface SheetOptions {
  template: LabelTemplate; type: string; layout: 'auto' | 'side' | 'stack'; fontSize: number; padMm: number;
  align: 'left' | 'center'; bold: boolean; outline: boolean; humanText: boolean; skip: number;
}
export interface SheetResult { pdf: Uint8Array; pages: number; labels: number; failed: { index: number; value: string; error: string }[] }

/** The label PDF: one page per sheet (or per label on a roll). Codes that cannot be drawn are listed, not fatal. */
export async function labelSheet(items: LabelItem[], o: SheetOptions, signal?: AbortSignal): Promise<SheetResult> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const { embedFontFor } = await import('~/tools/pdf/_pdf');
  const doc: PDFDocument = await PDFDocument.create();
  doc.setTitle('Labels'); doc.setCreator('Devvy');
  const allText = items.flatMap((i) => i.lines);
  const font = o.bold ? await doc.embedFont(StandardFonts.HelveticaBold) : await embedFontFor(doc, 'helvetica', allText);
  const ts = o.template, place = slots(ts);
  const pages = paginate(items, place.length, o.skip);
  const failed: SheetResult['failed'] = [];
  const cache = new Map<string, string>();
  let n = 0;
  for (const list of pages) {
    signal?.throwIfAborted();
    const page = doc.addPage(ts.page);
    for (let k = 0; k < list.length; k++) {
      const item = list[k], s = place[k];
      if (o.outline) page.drawRectangle({ x: s.x, y: s.y, width: s.w, height: s.h, borderColor: rgb(0.75, 0.75, 0.75), borderWidth: 0.4 });
      if (!item) continue;
      const index = n++;
      const lines = item.lines.map((l) => drawable(font, l));
      const box = layoutLabel(s, { pad: o.padMm * MM, type: o.type, lines: lines.length, layout: o.layout, fontSize: o.fontSize });
      if (box.code && item.code) {
        const key = `${box.code.w.toFixed(1)}x${box.code.h.toFixed(1)}:${item.code}`;
        try {
          let svg = cache.get(key);
          if (!svg) { svg = await codeSvg(o.type, item.code, box.code, o.humanText); cache.set(key, svg); }
          drawSvg(page, svg, box.code, rgb);
        } catch (e) {
          failed.push({ index, value: item.code, error: String((e as Error)?.message ?? e).replace(/^bwipp?\.\w+(#\d+)?:\s*/, '') });
        }
      }
      if (box.text && lines.length) {
        const size = fitFont(lines, box.text, o.fontSize, (t, sz) => font.widthOfTextAtSize(t, sz));
        const lineH = size * 1.15, blockH = lines.length * lineH;
        let y = box.text.y + (box.text.h + blockH) / 2 - size * 0.9;
        const centre = o.align === 'center' && !box.side;
        for (const l of lines) {
          const w = font.widthOfTextAtSize(l, size);
          page.drawText(l, { x: centre ? box.text.x + (box.text.w - w) / 2 : box.text.x, y, size, font, color: rgb(0, 0, 0) });
          y -= lineH;
        }
      }
    }
  }
  return { pdf: await doc.save(), pages: pages.length, labels: n, failed };
}
