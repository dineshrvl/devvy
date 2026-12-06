/** Size and layout arithmetic shared by the image screens. Pure functions. */
export interface Rect { x: number; y: number; w: number; h: number }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const n = (v: unknown) => { const x = Number(v); return isFinite(x) ? x : 0; };

/** Target size for a resize. Any of width/height may be 0, meaning "work it out from the other side". */
export function resizeTo(w: number, h: number, o: { unit?: string; width?: number; height?: number; percent?: number; longest?: number; keep?: boolean }): { w: number; h: number } {
  let tw: number, th: number;
  if (o.unit === 'percent') { const s = Math.max(0.01, n(o.percent) / 100); tw = w * s; th = h * s; }
  else if (o.unit === 'longest') { const s = Math.max(1, n(o.longest)) / Math.max(w, h); tw = w * s; th = h * s; }
  else {
    const rw = n(o.width), rh = n(o.height);
    if (rw <= 0 && rh <= 0) { tw = w; th = h; }
    else if (rw <= 0) { th = rh; tw = (w * rh) / h; }
    else if (rh <= 0) { tw = rw; th = (h * rw) / w; }
    else if (o.keep !== false) { const s = Math.min(rw / w, rh / h); tw = w * s; th = h * s; }
    else { tw = rw; th = rh; }
  }
  return { w: Math.max(1, Math.round(tw)), h: Math.max(1, Math.round(th)) };
}

/** Scale down so the longest side is at most `max`. 0 means no limit. Never scales up. */
export function limitSize(w: number, h: number, max: number): { w: number; h: number } {
  if (!(max > 0) || Math.max(w, h) <= max) return { w, h };
  const s = max / Math.max(w, h);
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** "16:9" -> 1.777, "free" or bad input -> 0. */
export function parseAspect(s: string): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)\s*$/.exec(String(s ?? ''));
  return m && +m[2] > 0 ? +m[1] / +m[2] : 0;
}

/** The largest rectangle of the given aspect that fits, placed by `px`/`py` (0..1; 0.5 is centred) and shrunk by `zoom` >= 1. */
export function aspectCrop(w: number, h: number, aspect: number, px = 0.5, py = 0.5, zoom = 1): Rect {
  let cw = w, ch = h;
  if (aspect > 0) { if (w / h > aspect) cw = h * aspect; else ch = w / aspect; }
  cw /= Math.max(1, zoom); ch /= Math.max(1, zoom);
  cw = Math.max(1, Math.round(cw)); ch = Math.max(1, Math.round(ch));
  return { x: Math.round((w - cw) * clamp(px, 0, 1)), y: Math.round((h - ch) * clamp(py, 0, 1)), w: cw, h: ch };
}

/** Clamp a rectangle to the image. A width or height of 0 means "to the edge". */
export function clampRect(w: number, h: number, r: Rect): Rect {
  const x = clamp(Math.round(n(r.x)), 0, w - 1), y = clamp(Math.round(n(r.y)), 0, h - 1);
  const rw = n(r.w) > 0 ? Math.round(n(r.w)) : w, rh = n(r.h) > 0 ? Math.round(n(r.h)) : h;
  return { x, y, w: clamp(rw, 1, w - x), h: clamp(rh, 1, h - y) };
}

/** Bounding box of a w x h rectangle rotated by `deg`. */
export function rotatedSize(w: number, h: number, deg: number): { w: number; h: number } {
  const a = (deg * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  return { w: Math.max(1, Math.round(w * c + h * s - 1e-9)), h: Math.max(1, Math.round(w * s + h * c - 1e-9)) };
}

/**
 * Rectangles from text, one per line: "x, y, width, height". Plain numbers are pixels; a value ending in %
 * is a share of the image width (x, width) or height (y, height).
 */
export function parseRegions(text: string, w: number, h: number): Rect[] {
  const out: Rect[] = [];
  String(text ?? '').split(/\n|;/).forEach((line, i) => {
    if (!line.trim()) return;
    const parts = line.split(/[,\s]+/).filter(Boolean);
    if (parts.length !== 4) throw new Error(`Region ${i + 1}: write four values as x, y, width, height.`);
    const v = parts.map((p, k) => {
      const num = parseFloat(p);
      if (!isFinite(num)) throw new Error(`Region ${i + 1}: "${p}" is not a number.`);
      return p.trim().endsWith('%') ? (num / 100) * (k % 2 === 0 ? w : h) : num;
    });
    const x = clamp(Math.round(v[0]), 0, w), y = clamp(Math.round(v[1]), 0, h);
    const r = { x, y, w: clamp(Math.round(v[2]), 0, w - x), h: clamp(Math.round(v[3]), 0, h - y) };
    if (r.w > 0 && r.h > 0) out.push(r);
  });
  return out;
}

/** Split into rows x cols cells that cover every pixel (the last row and column take the remainder). */
export function gridCells(w: number, h: number, rows: number, cols: number): Rect[] {
  rows = clamp(Math.round(rows) || 1, 1, h); cols = clamp(Math.round(cols) || 1, 1, w);
  const out: Rect[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = Math.round((c * w) / cols), y = Math.round((r * h) / rows);
    out.push({ x, y, w: Math.round(((c + 1) * w) / cols) - x, h: Math.round(((r + 1) * h) / rows) - y });
  }
  return out;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** 1920 x 1080 -> "16:9". */
export function ratioLabel(w: number, h: number): string {
  const g = gcd(w, h) || 1;
  return `${w / g}:${h / g}`;
}

/** Layout for joining images in a row, a column or a grid. Returns each image's box and the sheet size. */
export function joinLayout(sizes: { w: number; h: number }[], o: { direction: string; gap?: number; match?: boolean; columns?: number; align?: string; padding?: number }):
  { boxes: Rect[]; w: number; h: number } {
  const gap = Math.max(0, n(o.gap)), pad = Math.max(0, n(o.padding)), al = o.align === 'start' ? 0 : o.align === 'end' ? 1 : 0.5;
  const boxes: Rect[] = [];
  if (!sizes.length) return { boxes, w: 1, h: 1 };
  if (o.direction === 'grid') {
    const cols = clamp(Math.round(n(o.columns)) || 2, 1, sizes.length), cw = Math.max(...sizes.map((s) => s.w));
    const rowsN = Math.ceil(sizes.length / cols);
    let y = pad;
    for (let r = 0; r < rowsN; r++) {
      const row = sizes.slice(r * cols, (r + 1) * cols).map((s) => { const k = Math.min(1, cw / s.w); return { w: Math.round(s.w * k), h: Math.round(s.h * k) }; });
      const rh = Math.max(...row.map((s) => s.h));
      row.forEach((s, c) => boxes.push({ x: pad + c * (cw + gap) + Math.round((cw - s.w) / 2), y: y + Math.round((rh - s.h) * al), w: s.w, h: s.h }));
      y += rh + gap;
    }
    return { boxes, w: pad * 2 + cols * cw + (cols - 1) * gap, h: y - gap + pad };
  }
  const horiz = o.direction === 'horizontal';
  const cross = Math.max(...sizes.map((s) => (horiz ? s.h : s.w)));
  const scaled = sizes.map((s) => {
    if (!o.match) return s;
    const k = cross / (horiz ? s.h : s.w);
    return { w: Math.round(s.w * k), h: Math.round(s.h * k) };
  });
  let pos = pad;
  for (const s of scaled) {
    boxes.push(horiz ? { x: pos, y: pad + Math.round((cross - s.h) * al), w: s.w, h: s.h } : { x: pad + Math.round((cross - s.w) * al), y: pos, w: s.w, h: s.h });
    pos += (horiz ? s.w : s.h) + gap;
  }
  const main = pos - gap + pad;
  return horiz ? { boxes, w: main, h: cross + pad * 2 } : { boxes, w: cross + pad * 2, h: main };
}

/** Break text into lines no wider than `max`, measuring with the supplied function. Existing newlines are kept. */
export function wrapText(text: string, max: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of String(text ?? '').split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > max) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}
