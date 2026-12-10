/**
 * Draw a page as SVG markup. One renderer for the editor, the thumbnails and every export, so what you
 * see is what you get. Pure string building: no DOM needed (it runs in tests and in bulk exports).
 */
import { fontInfo, fontStack } from './fonts';
import type { ChartEl, CodeEl, Design, El, Fill, IconEl, ImageEl, LineEl, Page, ShapeEl, ShapeKind, TableEl, TextEl } from './model';

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number) => (Math.round(v * 100) / 100).toString();

/* ---------- text measuring ---------- */

export type Measure = (text: string, font: string, size: number, weight: number, italic?: boolean) => number;
let ctx: CanvasRenderingContext2D | null | undefined;
/** Width of a line of text in px, from a canvas where there is one, else an estimate (tests). */
export const measure: Measure = (text, font, size, weight, italic) => {
  if (ctx === undefined) {
    try { ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null; } catch { ctx = null; }
  }
  if (ctx) {
    ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${fontStack(font)}`;
    const w = ctx.measureText(text).width;
    if (w > 0 || !text) return w;
  }
  const cat = fontInfo(font).cat;
  const k = cat === 'display' ? 0.48 : cat === 'script' ? 0.5 : 0.55;
  return text.length * size * k * (weight >= 600 ? 1.06 : 1);
};

export interface TextLine { text: string; width: number }
/** Lines of a text box: its own line breaks, then wrapped to the box width. */
export function layoutText(e: TextEl, m: Measure = measure): { lines: TextLine[]; height: number } {
  const raw = e.upper ? e.text.toUpperCase() : e.text;
  const spacing = (s: string) => Math.max(0, s.length - 1) * e.letterSpacing * e.size;
  const width = (s: string) => m(s, e.font, e.size, e.weight, e.italic) + spacing(s);
  const lines: TextLine[] = [];
  const paras = raw.replace(/\r\n?/g, '\n').split('\n');
  if (e.curve) {
    const t = paras.join(' ');
    lines.push({ text: t, width: width(t) });
  } else {
    for (const para of paras) {
      const words = para.split(/ +/);
      let line = '';
      for (const w of words) {
        const next = line ? `${line} ${w}` : w;
        if (line && width(next) > e.w + 0.5) { lines.push({ text: line, width: width(line) }); line = w; } else line = next;
      }
      lines.push({ text: line, width: width(line) });
    }
  }
  const lh = e.size * e.lineHeight;
  return { lines, height: e.curve ? curvedHeight(e, lines[0]?.width ?? 0) : Math.max(lh, lines.length * lh) };
}
/** Baseline of line i, from the top of the box. Shared with the PDF writer. */
export const baseline = (e: Pick<TextEl, 'size' | 'lineHeight'>, i: number) => i * e.size * e.lineHeight + (e.size * e.lineHeight - e.size) / 2 + e.size * 0.8;
export const lineX = (e: Pick<TextEl, 'align' | 'w'>, width: number) => (e.align === 'center' ? (e.w - width) / 2 : e.align === 'right' ? e.w - width : 0);

function curveGeom(e: TextEl, len: number) {
  const span = Math.max(0.05, (Math.min(100, Math.abs(e.curve ?? 0)) / 100) * Math.PI * 1.8);
  const r = Math.max(e.size, len / span);
  return { span, r };
}
function curvedHeight(e: TextEl, len: number) {
  const { span, r } = curveGeom(e, len);
  return Math.round(r * (1 - Math.cos(Math.min(span, Math.PI * 2) / 2)) + e.size * 1.3);
}

/* ---------- shapes ---------- */

const poly = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;
function regular(w: number, h: number, sides: number, rot = -90): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < sides; i++) { const a = ((rot + (360 / sides) * i) * Math.PI) / 180; pts.push([w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)]); }
  return poly(pts);
}
function starPath(w: number, h: number, points: number, inner: number): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = ((-90 + (180 / points) * i) * Math.PI) / 180, k = i % 2 ? inner : 1;
    pts.push([w / 2 + (w / 2) * k * Math.cos(a), h / 2 + (h / 2) * k * Math.sin(a)]);
  }
  return poly(pts);
}
/** Path data of a shape filling a w × h box. Also the outline of an image mask. */
export function shapePath(kind: ShapeKind, w: number, h: number, radius = 0): string {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  switch (kind) {
    case 'rect': return r ? `M${n(r)} 0H${n(w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}V${n(h - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w - r)} ${n(h)}H${n(r)}A${n(r)} ${n(r)} 0 0 1 0 ${n(h - r)}V${n(r)}A${n(r)} ${n(r)} 0 0 1 ${n(r)} 0Z` : `M0 0H${n(w)}V${n(h)}H0Z`;
    case 'ellipse': return `M0 ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 0 ${n(w)} ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 0 0 ${n(h / 2)}Z`;
    case 'triangle': return poly([[w / 2, 0], [w, h], [0, h]]);
    case 'right-triangle': return poly([[0, 0], [w, h], [0, h]]);
    case 'diamond': return poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]);
    case 'pentagon': return regular(w, h, 5);
    case 'hexagon': return regular(w, h, 6, 0);
    case 'octagon': return regular(w, h, 8, 22.5);
    case 'star': return starPath(w, h, 5, 0.45);
    case 'burst': return starPath(w, h, 16, 0.82);
    case 'heart': return `M${n(w / 2)} ${n(h)}C${n(w * 0.15)} ${n(h * 0.72)} 0 ${n(h * 0.5)} 0 ${n(h * 0.28)}C0 ${n(h * 0.08)} ${n(w * 0.18)} 0 ${n(w * 0.28)} 0C${n(w * 0.38)} 0 ${n(w * 0.46)} ${n(h * 0.06)} ${n(w / 2)} ${n(h * 0.16)}C${n(w * 0.54)} ${n(h * 0.06)} ${n(w * 0.62)} 0 ${n(w * 0.72)} 0C${n(w * 0.82)} 0 ${n(w)} ${n(h * 0.08)} ${n(w)} ${n(h * 0.28)}C${n(w)} ${n(h * 0.5)} ${n(w * 0.85)} ${n(h * 0.72)} ${n(w / 2)} ${n(h)}Z`;
    case 'arrow': return poly([[0, h * 0.3], [w * 0.62, h * 0.3], [w * 0.62, 0], [w, h / 2], [w * 0.62, h], [w * 0.62, h * 0.7], [0, h * 0.7]]);
    case 'chevron': return poly([[0, 0], [w * 0.7, 0], [w, h / 2], [w * 0.7, h], [0, h], [w * 0.3, h / 2]]);
    case 'speech': return `M${n(w * 0.1)} 0H${n(w * 0.9)}Q${n(w)} 0 ${n(w)} ${n(h * 0.12)}V${n(h * 0.62)}Q${n(w)} ${n(h * 0.75)} ${n(w * 0.9)} ${n(h * 0.75)}H${n(w * 0.38)}L${n(w * 0.16)} ${n(h)}L${n(w * 0.2)} ${n(h * 0.75)}H${n(w * 0.1)}Q0 ${n(h * 0.75)} 0 ${n(h * 0.62)}V${n(h * 0.12)}Q0 0 ${n(w * 0.1)} 0Z`;
    case 'cross': return poly([[w * 0.35, 0], [w * 0.65, 0], [w * 0.65, h * 0.35], [w, h * 0.35], [w, h * 0.65], [w * 0.65, h * 0.65], [w * 0.65, h], [w * 0.35, h], [w * 0.35, h * 0.65], [0, h * 0.65], [0, h * 0.35], [w * 0.35, h * 0.35]]);
    case 'parallelogram': return poly([[w * 0.25, 0], [w, 0], [w * 0.75, h], [0, h]]);
    case 'ring': return `${shapePath('ellipse', w, h)}M${n(w * 0.22)} ${n(h / 2)}A${n(w * 0.28)} ${n(h * 0.28)} 0 1 1 ${n(w * 0.78)} ${n(h / 2)}A${n(w * 0.28)} ${n(h * 0.28)} 0 1 1 ${n(w * 0.22)} ${n(h / 2)}Z`;
    case 'blob': return `M${n(w * 0.52)} 0C${n(w * 0.8)} ${n(h * 0.02)} ${n(w)} ${n(h * 0.22)} ${n(w * 0.98)} ${n(h * 0.5)}C${n(w * 0.96)} ${n(h * 0.8)} ${n(w * 0.74)} ${n(h)} ${n(w * 0.46)} ${n(h * 0.98)}C${n(w * 0.18)} ${n(h * 0.96)} 0 ${n(h * 0.76)} ${n(w * 0.02)} ${n(h * 0.48)}C${n(w * 0.04)} ${n(h * 0.2)} ${n(w * 0.24)} ${n(-h * 0.02)} ${n(w * 0.52)} 0Z`;
    case 'arch': return `M0 ${n(h)}V${n(w / 2)}A${n(w / 2)} ${n(w / 2)} 0 0 1 ${n(w)} ${n(w / 2)}V${n(h)}Z`;
    case 'wave': return `M0 ${n(h * 0.35)}C${n(w * 0.25)} 0 ${n(w * 0.5)} ${n(h * 0.7)} ${n(w * 0.75)} ${n(h * 0.35)}C${n(w * 0.88)} ${n(h * 0.17)} ${n(w * 0.95)} ${n(h * 0.2)} ${n(w)} ${n(h * 0.25)}V${n(h)}H0Z`;
  }
  return `M0 0H${n(w)}V${n(h)}H0Z`;
}
export const SHAPES: { kind: ShapeKind; label: string }[] = [
  { kind: 'rect', label: 'Rectangle' }, { kind: 'ellipse', label: 'Circle' }, { kind: 'triangle', label: 'Triangle' }, { kind: 'right-triangle', label: 'Right triangle' },
  { kind: 'diamond', label: 'Diamond' }, { kind: 'pentagon', label: 'Pentagon' }, { kind: 'hexagon', label: 'Hexagon' }, { kind: 'octagon', label: 'Octagon' },
  { kind: 'star', label: 'Star' }, { kind: 'burst', label: 'Badge burst' }, { kind: 'heart', label: 'Heart' }, { kind: 'arrow', label: 'Arrow' },
  { kind: 'chevron', label: 'Chevron' }, { kind: 'speech', label: 'Speech bubble' }, { kind: 'cross', label: 'Plus' }, { kind: 'parallelogram', label: 'Parallelogram' },
  { kind: 'ring', label: 'Ring' }, { kind: 'blob', label: 'Blob' }, { kind: 'arch', label: 'Arch' }, { kind: 'wave', label: 'Wave' },
];

/* ---------- paint ---------- */

interface Ctx { defs: string[]; prefix: string; asset: (id: string) => string | undefined; measure: Measure; frames: boolean }

function paint(fill: Fill | undefined, c: Ctx, key: string): string {
  if (!fill) return 'none';
  if (typeof fill === 'string') return fill;
  const id = `${c.prefix}g${key}`;
  const stops = fill.stops.map((s) => `<stop offset="${n(s.offset)}" stop-color="${esc(s.color)}"/>`).join('');
  if (fill.type === 'radial') c.defs.push(`<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.7">${stops}</radialGradient>`);
  else {
    const a = ((fill.angle ?? 180) * Math.PI) / 180, dx = Math.sin(a) / 2, dy = -Math.cos(a) / 2;
    c.defs.push(`<linearGradient id="${id}" x1="${n(0.5 - dx)}" y1="${n(0.5 - dy)}" x2="${n(0.5 + dx)}" y2="${n(0.5 + dy)}">${stops}</linearGradient>`);
  }
  return `url(#${id})`;
}
/** A solid colour standing in for a fill (gradient: its first stop). */
export const solid = (f: Fill): string => (typeof f === 'string' ? f : f.stops[0]?.color ?? '#000000');
const strokeAttrs = (s?: { color: string; width: number; dash?: number }) =>
  s && s.width > 0 ? ` stroke="${esc(s.color)}" stroke-width="${n(s.width)}"${s.dash ? ` stroke-dasharray="${n(s.dash * s.width)} ${n(s.dash * s.width)}"` : ''}` : '';

/* ---------- elements ---------- */

function textMarkup(e: TextEl, c: Ctx): string {
  const { lines } = layoutText(e, c.measure);
  const fill = paint(e.color, c, e.id);
  const font = `font-family="${esc(fontStack(e.font))}" font-size="${n(e.size)}" font-weight="${e.weight}"${e.italic ? ' font-style="italic"' : ''}${e.letterSpacing ? ` letter-spacing="${n(e.letterSpacing * e.size)}"` : ''}`;
  const outline = e.outline && e.outline.width > 0 ? ` stroke="${esc(e.outline.color)}" stroke-width="${n(e.outline.width * 2)}" stroke-linejoin="round" paint-order="stroke"` : '';
  if (e.curve) {
    const len = lines[0]?.width ?? 0;
    const { span, r } = curveGeom(e, len), up = (e.curve ?? 0) > 0;
    const cx = e.w / 2, cy = up ? e.size + r : e.h - e.size * 0.3 - r;
    const half = Math.min(span, Math.PI * 1.98) / 2, base = up ? -Math.PI / 2 : Math.PI / 2;
    const a0 = up ? base - half : base + half, a1 = up ? base + half : base - half;
    const p0 = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)], p1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
    const pid = `${c.prefix}c${e.id}`;
    c.defs.push(`<path id="${pid}" d="M${n(p0[0])} ${n(p0[1])}A${n(r)} ${n(r)} 0 ${half * 2 > Math.PI ? 1 : 0} ${up ? 1 : 0} ${n(p1[0])} ${n(p1[1])}"/>`);
    return `<text ${font} fill="${fill}"${outline}><textPath href="#${pid}" startOffset="50%" text-anchor="middle">${esc(lines[0]?.text ?? '')}</textPath></text>`;
  }
  let out = '';
  const anchor = e.align === 'center' ? 'middle' : e.align === 'right' ? 'end' : 'start';
  const ax = e.align === 'center' ? e.w / 2 : e.align === 'right' ? e.w : 0;
  if (e.highlight) {
    const pad = e.size * 0.18;
    lines.forEach((l, i) => {
      if (!l.text) return;
      const top = i * e.size * e.lineHeight + (e.size * e.lineHeight - e.size * 1.2) / 2;
      out += `<rect x="${n(lineX(e, l.width) - pad)}" y="${n(top)}" width="${n(l.width + pad * 2)}" height="${n(e.size * 1.2)}" rx="${n(pad / 2)}" fill="${esc(e.highlight!)}"/>`;
    });
  }
  out += `<text ${font} fill="${fill}" text-anchor="${anchor}"${outline}${e.underline ? ' text-decoration="underline"' : ''} xml:space="preserve">`;
  lines.forEach((l, i) => { out += `<tspan x="${n(ax)}" y="${n(baseline(e, i))}">${esc(l.text)}</tspan>`; });
  return `${out}</text>`;
}

function lineMarkup(e: LineEl): string {
  const y = e.h / 2, w = e.stroke.width, head = Math.max(w * 3, 10);
  const x0 = e.start === 'arrow' ? head * 0.8 : 0, x1 = e.end === 'arrow' ? e.w - head * 0.8 : e.w;
  let out = `<line x1="${n(x0)}" y1="${n(y)}" x2="${n(x1)}" y2="${n(y)}"${strokeAttrs(e.stroke)} stroke-linecap="${e.stroke.dash ? 'butt' : 'round'}"/>`;
  const col = esc(e.stroke.color);
  const cap = (kind: string | undefined, x: number, dir: 1 | -1) => {
    if (kind === 'arrow') out += `<path d="${poly([[x, y], [x - dir * head, y - head * 0.6], [x - dir * head, y + head * 0.6]])}" fill="${col}"/>`;
    else if (kind === 'dot') out += `<circle cx="${n(x)}" cy="${n(y)}" r="${n(head * 0.45)}" fill="${col}"/>`;
  };
  cap(e.start, 0, -1); cap(e.end, e.w, 1);
  return out;
}

function iconMarkup(e: IconEl): string {
  const kids = e.nodes.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${esc(String(v))}"`).join(' ')}/>`).join('');
  const paint = e.fill ? `fill="${esc(e.color)}" stroke="none"` : `fill="none" stroke="${esc(e.color)}" stroke-width="${n(e.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"`;
  return `<svg width="${n(e.w)}" height="${n(e.h)}" viewBox="0 0 24 24" ${paint} overflow="visible">${kids}</svg>`;
}

/** Where a picture lands in its frame: fill the frame, keep the chosen part, zoom about it. */
export function coverRect(nw: number, nh: number, w: number, h: number, posX = 50, posY = 50, zoom = 1) {
  if (!(nw > 0 && nh > 0)) return { x: 0, y: 0, w, h };
  const k = Math.max(w / nw, h / nh) * Math.max(1, zoom), iw = nw * k, ih = nh * k;
  return { x: (w - iw) * (posX / 100), y: (h - ih) * (posY / 100), w: iw, h: ih };
}

function imageMarkup(e: ImageEl, c: Ctx): string {
  const d = shapePath(e.mask, e.w, e.h, e.radius ?? 0), clip = `${c.prefix}m${e.id}`;
  c.defs.push(`<clipPath id="${clip}"><path d="${d}"/></clipPath>`);
  const href = e.asset ? c.asset(e.asset) : undefined;
  let body: string;
  if (href) {
    const r = coverRect(e.nw ?? e.w, e.nh ?? e.h, e.w, e.h, e.posX, e.posY, e.zoom);
    body = `<image href="${esc(href)}" x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" preserveAspectRatio="none"/>`;
  } else if (c.frames) {
    const s = Math.min(e.w, e.h) * 0.22;
    body = `<rect width="${n(e.w)}" height="${n(e.h)}" fill="#e5e7eb"/><g transform="translate(${n(e.w / 2 - s / 2)} ${n(e.h / 2 - s / 2)}) scale(${n(s / 24)})" fill="none" stroke="#9ca3af" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 8h.01"/><path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12z"/><path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5"/><path d="M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3"/></g>`;
  } else body = '';
  const border = e.stroke && e.stroke.width > 0 ? `<path d="${d}" fill="none"${strokeAttrs({ ...e.stroke, width: e.stroke.width * 2 })} clip-path="url(#${clip})"/>` : '';
  return `<g clip-path="url(#${clip})">${body}</g>${border}`;
}

function codeMarkup(e: CodeEl): string {
  return `<rect width="${n(e.w)}" height="${n(e.h)}" fill="${esc(e.bg)}"/><svg width="${n(e.w)}" height="${n(e.h)}" viewBox="0 0 ${n(e.vw)} ${n(e.vh)}" preserveAspectRatio="xMidYMid meet">${e.markup}</svg>`;
}

function tableMarkup(e: TableEl, c: Ctx): string {
  const rows = e.rows.length ? e.rows : [['']];
  const cols = Math.max(...rows.map((r) => r.length));
  const cw = e.w / cols, rh = e.h / rows.length, fam = esc(fontStack(e.font));
  let out = '';
  rows.forEach((r, i) => {
    const head = e.header && i === 0;
    if (head) out += `<rect y="${n(i * rh)}" width="${n(e.w)}" height="${n(rh)}" fill="${esc(e.headFill)}"/>`;
    else if (e.zebra && i % 2 === 0) out += `<rect y="${n(i * rh)}" width="${n(e.w)}" height="${n(rh)}" fill="${esc(e.zebra)}"/>`;
    for (let j = 0; j < cols; j++) {
      let t = r[j] ?? '';
      const max = cw - e.size * 0.8;
      while (t.length > 1 && c.measure(t, e.font, e.size, head ? 700 : 400) > max) t = `${t.slice(0, -2)}…`;
      out += `<text x="${n(j * cw + e.size * 0.4)}" y="${n(i * rh + rh / 2 + e.size * 0.35)}" font-family="${fam}" font-size="${n(e.size)}" font-weight="${head ? 700 : 400}" fill="${esc(head ? e.headColor : e.color)}">${esc(t)}</text>`;
    }
  });
  let grid = `M0 0H${n(e.w)}V${n(e.h)}H0Z`;
  for (let i = 1; i < rows.length; i++) grid += `M0 ${n(i * rh)}H${n(e.w)}`;
  for (let j = 1; j < cols; j++) grid += `M${n(j * cw)} 0V${n(e.h)}`;
  return `${out}<path d="${grid}" fill="none" stroke="${esc(e.lineColor)}" stroke-width="1"/>`;
}

function chartMarkup(e: ChartEl): string {
  const data = e.data.filter((d) => Number.isFinite(d.value));
  if (!data.length) return `<rect width="${n(e.w)}" height="${n(e.h)}" fill="none" stroke="#d1d5db" stroke-dasharray="6 6"/>`;
  const fam = esc(fontStack(e.font)), fs = Math.max(10, Math.min(e.w, e.h) * 0.045), col = (i: number) => esc(e.colors[i % e.colors.length] ?? '#6366f1');
  const label = (x: number, y: number, t: string, anchor = 'middle') => `<text x="${n(x)}" y="${n(y)}" font-family="${fam}" font-size="${n(fs)}" fill="${esc(e.color)}" text-anchor="${anchor}">${esc(t)}</text>`;
  const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 1 }) : String(Math.round(v * 100) / 100));
  let out = '';
  if (e.chart === 'pie' || e.chart === 'donut') {
    const total = data.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;
    const legendW = e.w * 0.38, r = Math.min(e.w - legendW, e.h) / 2 * 0.92, cx = (e.w - legendW) / 2, cy = e.h / 2;
    let a = -Math.PI / 2;
    data.forEach((d, i) => {
      const da = (Math.max(0, d.value) / total) * Math.PI * 2;
      if (da >= Math.PI * 2 - 1e-6) out += `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${col(i)}"/>`;
      else if (da > 0) {
        const x0 = cx + r * Math.cos(a), y0 = cy + r * Math.sin(a), x1 = cx + r * Math.cos(a + da), y1 = cy + r * Math.sin(a + da);
        out += `<path d="M${n(cx)} ${n(cy)}L${n(x0)} ${n(y0)}A${n(r)} ${n(r)} 0 ${da > Math.PI ? 1 : 0} 1 ${n(x1)} ${n(y1)}Z" fill="${col(i)}"/>`;
      }
      a += da;
      const ly = e.h / 2 - (data.length * fs * 1.6) / 2 + i * fs * 1.6;
      out += `<rect x="${n(e.w - legendW + fs * 0.5)}" y="${n(ly)}" width="${n(fs)}" height="${n(fs)}" rx="${n(fs / 4)}" fill="${col(i)}"/>`;
      out += label(e.w - legendW + fs * 2, ly + fs * 0.85, `${d.label}${e.showValues ? ` ${Math.round((Math.max(0, d.value) / total) * 100)}%` : ''}`, 'start');
    });
    if (e.chart === 'donut') out += `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.55)}" fill="#ffffff"/>`;
    return out;
  }
  const max = Math.max(0, ...data.map((d) => d.value)), min = Math.min(0, ...data.map((d) => d.value)), range = max - min || 1;
  const left = fs * 0.5, bottom = fs * 2, top = fs * (e.showValues ? 1.6 : 0.6), ph = e.h - bottom - top, pw = e.w - left * 2;
  const yOf = (v: number) => top + ph - ((v - min) / range) * ph;
  out += `<line x1="${n(left)}" x2="${n(left + pw)}" y1="${n(yOf(0))}" y2="${n(yOf(0))}" stroke="${esc(e.color)}" stroke-opacity="0.35" stroke-width="1"/>`;
  const step = pw / data.length;
  if (e.chart === 'line') {
    const pts = data.map((d, i) => [left + step * (i + 0.5), yOf(d.value)] as [number, number]);
    out += `<polyline points="${pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}" fill="none" stroke="${col(0)}" stroke-width="${n(Math.max(2, fs * 0.25))}" stroke-linejoin="round" stroke-linecap="round"/>`;
    pts.forEach(([x, y], i) => { out += `<circle cx="${n(x)}" cy="${n(y)}" r="${n(fs * 0.3)}" fill="${col(0)}"/>`; if (e.showValues) out += label(x, y - fs * 0.6, fmt(data[i].value)); });
  } else {
    const bw = step * 0.62;
    data.forEach((d, i) => {
      const x = left + step * i + (step - bw) / 2, y0 = yOf(Math.max(0, d.value)), y1 = yOf(Math.min(0, d.value));
      out += `<rect x="${n(x)}" y="${n(y0)}" width="${n(bw)}" height="${n(Math.max(1, y1 - y0))}" rx="${n(Math.min(bw * 0.15, 6))}" fill="${col(e.colors.length > 1 ? i : 0)}"/>`;
      if (e.showValues) out += label(x + bw / 2, y0 - fs * 0.4, fmt(d.value));
    });
  }
  data.forEach((d, i) => { out += label(left + step * (i + 0.5), e.h - fs * 0.6, d.label.length > 14 ? `${d.label.slice(0, 13)}…` : d.label); });
  return out;
}

function shapeMarkup(e: ShapeEl, c: Ctx): string {
  const rule = e.shape === 'ring' ? ' fill-rule="evenodd"' : '';
  return `<path d="${shapePath(e.shape, e.w, e.h, e.radius ?? 0)}" fill="${paint(e.fill, c, e.id)}"${strokeAttrs(e.stroke)}${rule} stroke-linejoin="round"/>`;
}

function elMarkup(e: El, c: Ctx): string {
  if (e.hidden) return '';
  let body: string;
  switch (e.type) {
    case 'text': body = textMarkup(e, c); break;
    case 'shape': body = shapeMarkup(e, c); break;
    case 'line': body = lineMarkup(e); break;
    case 'icon': body = iconMarkup(e); break;
    case 'image': body = imageMarkup(e, c); break;
    case 'code': body = codeMarkup(e); break;
    case 'table': body = tableMarkup(e, c); break;
    case 'chart': body = chartMarkup(e); break;
    default: body = '';
  }
  const t = `translate(${n(e.x + e.w / 2)} ${n(e.y + e.h / 2)})${e.rot ? ` rotate(${n(e.rot)})` : ''}${e.flipX || e.flipY ? ` scale(${e.flipX ? -1 : 1} ${e.flipY ? -1 : 1})` : ''} translate(${n(-e.w / 2)} ${n(-e.h / 2)})`;
  let attrs = '';
  if (e.opacity != null && e.opacity < 1) attrs += ` opacity="${n(e.opacity)}"`;
  if (e.blend && e.blend !== 'normal') attrs += ` style="mix-blend-mode:${esc(e.blend)}"`;
  if (e.shadow && (e.shadow.blur > 0 || e.shadow.x || e.shadow.y)) {
    const f = `${c.prefix}s${e.id}`;
    c.defs.push(`<filter id="${f}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="${n(e.shadow.x)}" dy="${n(e.shadow.y)}" stdDeviation="${n(e.shadow.blur / 2)}" flood-color="${esc(e.shadow.color)}" flood-opacity="1"/></filter>`);
    attrs += ` filter="url(#${f})"`;
  }
  return `<g data-id="${esc(e.id)}"${attrs}><g transform="${t}">${body}</g></g>`;
}

export interface RenderOpts {
  /** URL of an asset by id (blob: URLs on screen, data: URLs in exports). Defaults to the design's own data URLs. */
  asset?: (id: string) => string | undefined;
  /** Prefix for ids in <defs>, unique per SVG on one screen. */
  prefix?: string;
  /** Leave the page background out (transparent PNG). */
  transparent?: boolean;
  /** Extra space round the page, in px, that the background and elements extend into (print bleed). */
  bleed?: number;
  /** Draw empty picture frames as grey placeholders (on screen; exports leave them out unless set). */
  frames?: boolean;
  /** Only these elements (PDF layers); others are left out. */
  only?: (e: El) => boolean;
  /** CSS put in a <style> (embedded fonts). */
  css?: string;
  measure?: Measure;
  /** Width and height attributes; defaults to the page size. */
  width?: number; height?: number;
  /** Leave the page background out but keep its size (PDF layers above the first). */
  noBg?: boolean;
}

/** One page as a complete <svg> document. */
export function renderPage(d: Pick<Design, 'w' | 'h' | 'assets'>, page: Page, o: RenderOpts = {}): string {
  const c: Ctx = {
    defs: [], prefix: o.prefix ?? 'ds', measure: o.measure ?? measure, frames: !!o.frames,
    asset: o.asset ?? ((id) => d.assets[id]?.data),
  };
  const b = o.bleed ?? 0;
  const els = page.els.filter((e) => !o.only || o.only(e)).map((e) => elMarkup(e, c)).join('');
  const bg = o.transparent || o.noBg ? '' : `<rect x="${n(-b)}" y="${n(-b)}" width="${n(d.w + b * 2)}" height="${n(d.h + b * 2)}" fill="${paint(page.bg, c, 'bg')}"/>`;
  const W = o.width ?? d.w + b * 2, H = o.height ?? d.h + b * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n(W)}" height="${n(H)}" viewBox="${n(-b)} ${n(-b)} ${n(d.w + b * 2)} ${n(d.h + b * 2)}">${o.css ? `<style>${o.css}</style>` : ''}${c.defs.length ? `<defs>${c.defs.join('')}</defs>` : ''}${bg}${els}</svg>`;
}

/** Fit a text box's height to its text (after editing the text, font, size or width). */
export function fitText(e: TextEl, m: Measure = measure): TextEl {
  const h = Math.ceil(layoutText(e, m).height);
  return h === Math.ceil(e.h) ? e : { ...e, h };
}
