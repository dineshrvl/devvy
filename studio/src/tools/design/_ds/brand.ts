/**
 * Brand kit (colours, heading and body fonts, a logo) kept on this device, and the recolouring that
 * "Apply brand" and the palette swaps use: every colour in a design is mapped through one function.
 */
import type { Design, El, Fill, Page } from './model';

export interface Brand {
  /** Primary, secondary, accent, dark (text) and light (background), in that order. */
  colors: string[];
  headFont: string;
  bodyFont: string;
  logo?: { data: string; mime: string; w: number; h: number };
}
export const BRAND_SLOTS = ['Primary', 'Secondary', 'Accent', 'Text', 'Background'];
export const DEFAULT_BRAND: Brand = { colors: ['#4f46e5', '#0f172a', '#f59e0b', '#111827', '#ffffff'], headFont: 'montserrat', bodyFont: 'inter' };

const KEY = 'devvy:design-studio:brand';
export function loadBrand(): Brand | null {
  try { const b = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return b && Array.isArray(b.colors) ? b : null; } catch { return null; }
}
export function saveBrand(b: Brand) {
  try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { throw new Error('The brand kit could not be saved: this browser\'s storage is full or turned off. A smaller logo may help.'); }
}

export const norm = (c: string) => {
  const s = c.trim().toLowerCase();
  return /^#[0-9a-f]{3}$/.test(s) ? `#${[...s.slice(1)].map((x) => x + x).join('')}` : s;
};
const mapFill = (f: Fill, fn: (c: string) => string): Fill => (typeof f === 'string' ? fn(f) : { ...f, stops: f.stops.map((s) => ({ ...s, color: fn(s.color) })) });

/** Every colour of an element through `fn`. */
export function mapElColours(e: El, fn: (c: string) => string): El {
  const shadow = e.shadow ? { shadow: { ...e.shadow, color: fn(e.shadow.color) } } : {};
  switch (e.type) {
    case 'text': return { ...e, ...shadow, color: mapFill(e.color, fn), ...(e.outline ? { outline: { ...e.outline, color: fn(e.outline.color) } } : {}), ...(e.highlight ? { highlight: fn(e.highlight) } : {}) };
    case 'shape': return { ...e, ...shadow, fill: mapFill(e.fill, fn), ...(e.stroke ? { stroke: { ...e.stroke, color: fn(e.stroke.color) } } : {}) };
    case 'line': return { ...e, ...shadow, stroke: { ...e.stroke, color: fn(e.stroke.color) } };
    case 'icon': return { ...e, ...shadow, color: fn(e.color) };
    case 'image': return { ...e, ...shadow, ...(e.stroke ? { stroke: { ...e.stroke, color: fn(e.stroke.color) } } : {}) };
    case 'code': return { ...e, ...shadow, color: fn(e.color), bg: fn(e.bg), markup: e.markup.replace(/#[0-9a-f]{3,6}\b/gi, (m) => fn(m)) };
    case 'table': return { ...e, ...shadow, color: fn(e.color), headFill: fn(e.headFill), headColor: fn(e.headColor), lineColor: fn(e.lineColor), ...(e.zebra ? { zebra: fn(e.zebra) } : {}) };
    case 'chart': return { ...e, ...shadow, colors: e.colors.map(fn), color: fn(e.color) };
  }
}
export function mapPageColours(p: Page, fn: (c: string) => string): Page {
  return { ...p, bg: mapFill(p.bg, fn), els: p.els.map((e) => mapElColours(e, fn)) };
}

/** Colours a design uses, most used first (counting each element once per colour). */
export function usedColours(d: Design): string[] {
  const count = new Map<string, number>();
  const add = (c: string) => { if (/^#[0-9a-f]{3,6}$/i.test(c.trim())) count.set(norm(c), (count.get(norm(c)) ?? 0) + 1); return c; };
  for (const p of d.pages) mapPageColours(p, add);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

const lum = (hex: string) => {
  const v = parseInt(norm(hex).slice(1, 7), 16);
  return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255;
};
/**
 * How each colour of the design becomes a brand colour. A template's theme (bg, primary, secondary, accent,
 * text, muted) maps slot by slot; otherwise the most used mid-tone colours become primary, secondary and
 * accent, and white and black stay as they are.
 */
export function brandColourMap(d: Design, b: Brand): Map<string, string> {
  const [primary, secondary, accent, dark, light] = b.colors;
  const map = new Map<string, string>();
  if (d.theme?.length) {
    const [bg, p, s, a, text, muted] = d.theme.map(norm);
    const pairs: [string | undefined, string | undefined][] = [[bg, light], [p, primary], [s, secondary], [a, accent], [text, dark], [muted, dark]];
    for (const [from, to] of pairs) if (from && to && !map.has(from)) map.set(from, to);
    return map;
  }
  const mids = usedColours(d).filter((c) => { const l = lum(c); return l > 0.08 && l < 0.94; });
  [primary, secondary, accent].forEach((to, i) => { if (mids[i] && to) map.set(mids[i], to); });
  return map;
}

/** Recolour and refont a design with a brand: headings take the heading font and the rest the body font. */
export function applyBrand(d: Design, b: Brand): Design {
  const map = brandColourMap(d, b);
  const pages = d.pages.map((p) => {
    const texts = p.els.filter((e) => e.type === 'text');
    const sizes = texts.map((e) => (e.type === 'text' ? e.size : 0)).sort((x, y) => x - y);
    const median = sizes[Math.floor(sizes.length / 2)] ?? 0;
    const page = mapPageColours(p, (c) => map.get(norm(c)) ?? c);
    return {
      ...page, els: page.els.map((e): El => {
        if (e.type === 'text') return { ...e, font: e.size > median * 1.25 || (e.weight >= 700 && e.size >= median) ? b.headFont : b.bodyFont };
        if (e.type === 'table' || e.type === 'chart') return { ...e, font: b.bodyFont };
        return e;
      }),
    };
  });
  return { ...d, pages, theme: d.theme ? [b.colors[4], b.colors[0], b.colors[1], b.colors[2], b.colors[3], b.colors[3]] : d.theme, updated: Date.now() };
}

/** Swap a template theme for another palette (the gallery's colour choices). */
export function recolourTheme(d: Design, next: string[]): Design {
  if (!d.theme) return d;
  const map = new Map(d.theme.map((c, i) => [norm(c), next[i] ?? c]));
  return { ...d, pages: d.pages.map((p) => mapPageColours(p, (c) => map.get(norm(c)) ?? c)), theme: next };
}
