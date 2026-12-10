/**
 * Design sizes, and Magic resize: one design re-laid out for another size.
 * Social sizes come from the Social Images screen (social/_compose.ts) so both tools agree; print sizes are
 * at 96 px per inch, the CSS pixel, so a PDF page is exactly the paper size (1 px = 0.75 pt).
 */
import { PRESETS } from '~/tools/social/_compose';
import { bounds, structuredCloneSafe, type Design, type El, type Page } from './model';

export interface Format {
  id: string; group: 'Social' | 'Print' | 'Presentation & web' | 'Other'; name: string; w: number; h: number;
  /** Largest file the platform takes, in bytes; image downloads stay under it. */
  maxBytes?: number;
  /** Paper size, for the PDF and for bleed. */
  print?: boolean;
}
const mm = (v: number) => Math.round((v / 25.4) * 96);
const social = (id: string, name: string): Format => {
  const p = PRESETS.find((x) => x.id === id)!;
  return { id, group: 'Social', name, w: p.w, h: p.h, ...(p.maxBytes ? { maxBytes: p.maxBytes } : {}) };
};

export const FORMATS: Format[] = [
  social('instagram-post-image', 'Instagram post (square)'),
  social('instagram-portrait', 'Instagram post (portrait 4:5)'),
  social('instagram-story-image', 'Instagram / WhatsApp story'),
  social('facebook-post', 'Facebook post'),
  social('linkedin-post-image', 'LinkedIn post'),
  social('x-post-image', 'X post'),
  social('youtube-thumbnail-image', 'YouTube thumbnail'),
  social('youtube-banner-image', 'YouTube channel banner'),
  social('facebook-cover', 'Facebook cover'),
  social('linkedin-banner-image', 'LinkedIn banner'),
  social('pinterest-pin', 'Pinterest pin'),
  { id: 'a4', group: 'Print', name: 'A4 portrait (poster, flyer, menu)', w: mm(210), h: mm(297), print: true },
  { id: 'a4-landscape', group: 'Print', name: 'A4 landscape (certificate)', w: mm(297), h: mm(210), print: true },
  { id: 'letter', group: 'Print', name: 'US Letter portrait', w: 816, h: 1056, print: true },
  { id: 'letter-landscape', group: 'Print', name: 'US Letter landscape', w: 1056, h: 816, print: true },
  { id: 'a5', group: 'Print', name: 'A5 (flyer, invitation)', w: mm(148), h: mm(210), print: true },
  { id: 'a3', group: 'Print', name: 'A3 poster', w: mm(297), h: mm(420), print: true },
  { id: 'invitation', group: 'Print', name: 'Invitation card 5 × 7 in', w: 480, h: 672, print: true },
  { id: 'business-card', group: 'Print', name: 'Business card 85 × 55 mm', w: mm(85), h: mm(55), print: true },
  { id: 'business-card-us', group: 'Print', name: 'Business card 3.5 × 2 in', w: 336, h: 192, print: true },
  { id: 'ticket', group: 'Print', name: 'Event ticket 7 × 2.5 in', w: 672, h: 240, print: true },
  { id: 'dl-flyer', group: 'Print', name: 'DL flyer / menu 99 × 210 mm', w: mm(99), h: mm(210), print: true },
  { id: 'presentation', group: 'Presentation & web', name: 'Presentation slide 16:9', w: 1920, h: 1080 },
  { id: 'web-banner', group: 'Presentation & web', name: 'Web banner 1200 × 300', w: 1200, h: 300 },
  { id: 'infographic', group: 'Presentation & web', name: 'Infographic 800 × 2000', w: 800, h: 2000 },
  { id: 'logo', group: 'Other', name: 'Logo 1000 × 1000', w: 1000, h: 1000 },
];
export const formatById = (id?: string) => FORMATS.find((f) => f.id === id);

/* ---------- Magic resize ---------- */

const EDGE = 0.02;
/** Is an element full-bleed background art (fills, or nearly fills, the page)? */
export function isBackground(e: El, w: number, h: number): boolean {
  if (e.role === 'background') return true;
  const b = bounds(e);
  return b.w >= w * 0.96 && b.h >= h * 0.96;
}

/**
 * Re-lay one page for a new size. Background art stretches to fill; everything else keeps its proportions,
 * scaled by the smaller of the two ratios so nothing overflows. Each element (or group) keeps its place
 * relative to the page: one touching an edge stays on that edge, one in the middle stays at the same
 * relative position. Text sizes scale with it. Full-width bands (headers, footers) keep their full width.
 */
export function resizePage(page: Page, from: { w: number; h: number }, to: { w: number; h: number }): Page {
  const sx = to.w / from.w, sy = to.h / from.h, s = Math.min(sx, sy);
  // Groups move as one unit, so they keep their inner layout.
  const units = new Map<string, El[]>();
  for (const e of page.els) { const k = e.group ?? e.id; units.set(k, [...(units.get(k) ?? []), e]); }
  const out = new Map<string, El>();
  for (const unit of units.values()) {
    const b = unitBounds(unit);
    if (unit.length === 1 && isBackground(unit[0], from.w, from.h)) {
      const e = unit[0];
      out.set(e.id, { ...e, x: e.x * sx, y: e.y * sy, w: e.w * sx, h: e.h * sy });
      continue;
    }
    const band = b.w >= from.w * 0.96 && unit.length === 1 && unit[0].type !== 'text';
    const vband = b.h >= from.h * 0.96 && unit.length === 1 && unit[0].type !== 'text';
    const nw = b.w * s, nh = b.h * s;
    const place = (pos: number, size: number, full: number, nsize: number, nfull: number) => {
      if (pos <= full * EDGE) return pos * s;
      if (pos + size >= full * (1 - EDGE)) return nfull - nsize - (full - pos - size) * s;
      const c = (pos + size / 2) / full;
      return Math.min(Math.max(0, c * nfull - nsize / 2), Math.max(0, nfull - nsize));
    };
    const nx = band ? b.x * sx : place(b.x, b.w, from.w, nw, to.w);
    const ny = vband ? b.y * sy : place(b.y, b.h, from.h, nh, to.h);
    for (const e of unit) {
      const kx = band ? sx : s, ky = vband ? sy : s;
      const n: El = { ...e, x: nx + (e.x - b.x) * kx, y: ny + (e.y - b.y) * ky, w: e.w * kx, h: e.h * ky } as El;
      if (n.type === 'text') { n.size = Math.max(4, Math.round(n.size * s * 10) / 10); if (n.outline) n.outline = { ...n.outline, width: n.outline.width * s }; }
      if (n.type === 'table') n.size = Math.max(4, n.size * s);
      if (n.type === 'line') n.stroke = { ...n.stroke, width: n.stroke.width * s };
      if ((n.type === 'shape' || n.type === 'image') && n.radius) n.radius *= s;
      if (n.shadow) n.shadow = { ...n.shadow, x: n.shadow.x * s, y: n.shadow.y * s, blur: n.shadow.blur * s };
      out.set(e.id, n);
    }
  }
  return { ...page, els: page.els.map((e) => out.get(e.id)!) };
}
function unitBounds(els: El[]) {
  const rs = els.map(bounds);
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
}

/** A copy of a design at another size (every page re-laid). */
export function magicResize(d: Design, to: { w: number; h: number; format?: string; name?: string }): Design {
  const copy = structuredCloneSafe(d);
  return {
    ...copy, id: `${d.id}-${to.w}x${to.h}`, name: to.name ?? `${d.name} (${to.w} × ${to.h})`, w: to.w, h: to.h,
    ...(to.format ? { format: to.format } : { format: undefined }),
    pages: copy.pages.map((p) => resizePage(p, d, to)), updated: Date.now(),
  };
}
