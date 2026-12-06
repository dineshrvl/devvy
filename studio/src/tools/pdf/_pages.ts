/** Pure helpers for PDF tools: page selections, sizes, imposition order and stamp text. No heavy imports. */

export const MM = 72 / 25.4;

/** Page sizes in PDF points, portrait. */
export const PAGE_SIZES: Record<string, [number, number]> = {
  A3: [841.89, 1190.55], A4: [595.28, 841.89], A5: [419.53, 595.28], A6: [297.64, 419.53],
  B5: [498.9, 708.66], Letter: [612, 792], Legal: [612, 1008], Tabloid: [792, 1224], Executive: [522, 756],
};
export const SIZE_CHOICES = Object.keys(PAGE_SIZES).map((k) => ({ value: k, label: k }));

/** Name of the standard size within 2 pt of w x h, in either orientation. */
export function nearestSize(w: number, h: number): string {
  const [a, b] = w <= h ? [w, h] : [h, w];
  for (const [name, [sw, sh]] of Object.entries(PAGE_SIZES)) if (Math.abs(sw - a) <= 2 && Math.abs(sh - b) <= 2) return name;
  return 'Custom';
}

const HINT = 'Use a list such as 1-3, 7, 10-';

/**
 * Parse "1-3, 7, 10-" into zero-based page indexes, in the order written.
 * Also accepts "-4" (first four), "5-2" (descending), "all", "odd", "even" and "last".
 */
export function parsePageSpec(spec: string, total: number): number[] {
  const out: number[] = [];
  const tokens = spec.split(/[,;\s]+/).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const check = (n: number, token: string) => {
    if (!Number.isInteger(n) || n < 1) throw new Error(`"${token}" is not a valid page. Pages start at 1. ${HINT}.`);
    if (n > total) throw new Error(`Page ${n} does not exist: the document has ${total} page${total === 1 ? '' : 's'}.`);
    return n;
  };
  for (const t of tokens) {
    if (t === 'all') { for (let i = 0; i < total; i++) out.push(i); continue; }
    if (t === 'odd' || t === 'even') { for (let i = t === 'odd' ? 0 : 1; i < total; i += 2) out.push(i); continue; }
    if (t === 'last') { if (total) out.push(total - 1); continue; }
    const m = /^(\d*)\s*(-|–|\.\.)\s*(\d*)$/.exec(t);
    if (m && (m[1] || m[3])) {
      const a = check(m[1] ? Number(m[1]) : 1, t);
      const b = check(m[3] ? Number(m[3]) : total, t);
      if (a <= b) for (let i = a; i <= b; i++) out.push(i - 1);
      else for (let i = a; i >= b; i--) out.push(i - 1);
      continue;
    }
    if (/^\d+$/.test(t)) { out.push(check(Number(t), t) - 1); continue; }
    throw new Error(`"${t}" is not a page or a range. ${HINT}.`);
  }
  return out;
}

/** Selected pages, or every page when the text is empty. */
export function pagesOrAll(spec: string | undefined, total: number): number[] {
  const s = (spec ?? '').trim();
  return s ? parsePageSpec(s, total) : Array.from({ length: total }, (_, i) => i);
}

/** Groups of page indexes, one group per output file. */
export function splitGroups(total: number, how: 'ranges' | 'every' | 'each', spec: string, every: number): number[][] {
  if (how === 'each') return Array.from({ length: total }, (_, i) => [i]);
  if (how === 'every') {
    const n = Math.floor(every);
    if (!(n >= 1)) throw new Error('Pages per file must be 1 or more.');
    const out: number[][] = [];
    for (let i = 0; i < total; i += n) out.push(Array.from({ length: Math.min(n, total - i) }, (_, k) => i + k));
    return out;
  }
  const groups = spec.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => parsePageSpec(s, total));
  if (!groups.length) throw new Error(`Enter the ranges to split into, one file per range. ${HINT}.`);
  return groups;
}

/** Alternate pages of A and B. Extra pages of the longer file follow at the end. */
export function interleaveOrder(a: number, b: number, reverseB = false): { src: 0 | 1; i: number }[] {
  const out: { src: 0 | 1; i: number }[] = [];
  for (let k = 0; k < Math.max(a, b); k++) {
    if (k < a) out.push({ src: 0, i: k });
    if (k < b) out.push({ src: 1, i: reverseB ? b - 1 - k : k });
  }
  return out;
}

/**
 * Saddle-stitch booklet order. Returns one [left, right] pair per sheet side
 * (front, back, front, back...). `null` is a blank page added to reach a multiple of four.
 */
export function bookletOrder(pages: number): [number | null, number | null][] {
  const n = Math.ceil(pages / 4) * 4;
  const at = (i: number) => (i < pages ? i : null);
  const out: [number | null, number | null][] = [];
  for (let s = 0; s < n / 4; s++) {
    out.push([at(n - 1 - 2 * s), at(2 * s)]);
    out.push([at(2 * s + 1), at(n - 2 - 2 * s)]);
  }
  return out;
}

export interface Sides { top: number; right: number; bottom: number; left: number }
/** Map sides as seen on screen to the page's own unrotated sides, for a page rotated `rot` degrees clockwise. */
export function visualToRawSides(v: Sides, rot: number): Sides {
  const r = ((rot % 360) + 360) % 360;
  if (r === 90) return { left: v.top, top: v.right, right: v.bottom, bottom: v.left };
  if (r === 180) return { top: v.bottom, bottom: v.top, left: v.right, right: v.left };
  if (r === 270) return { right: v.top, bottom: v.right, left: v.bottom, top: v.left };
  return { ...v };
}

export function roman(n: number): string {
  if (n < 1 || n > 3999) return String(n);
  const map: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let s = '';
  for (const [v, r] of map) while (n >= v) { s += r; n -= v; }
  return s;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DATE_FORMATS = [
  { value: 'iso', label: '2026-03-09' }, { value: 'long', label: '9 March 2026' }, { value: 'us-long', label: 'March 9, 2026' },
  { value: 'dmy', label: '09/03/2026' }, { value: 'mdy', label: '03/09/2026' }, { value: 'dots', label: '09.03.2026' },
];
export function formatDate(d: Date, format: string): string {
  const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
  const p = (n: number) => String(n).padStart(2, '0');
  switch (format) {
    case 'long': return `${day} ${MONTHS[m - 1]} ${y}`;
    case 'us-long': return `${MONTHS[m - 1]} ${day}, ${y}`;
    case 'dmy': return `${p(day)}/${p(m)}/${y}`;
    case 'mdy': return `${p(m)}/${p(day)}/${y}`;
    case 'dots': return `${p(day)}.${p(m)}.${y}`;
    default: return `${y}-${p(m)}-${p(day)}`;
  }
}
/** A date option value ("2026-03-09" or with time) as a local date. Empty means today. */
export function parseDateOpt(v: unknown): Date {
  const s = String(v ?? '').trim();
  if (!s) return new Date();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s);
  if (isNaN(d.getTime())) throw new Error('That date could not be read.');
  return d;
}

/** Replace {page}, {pages}, {roman}, {date}, {file} in stamp text. */
export function fillTemplate(tpl: string, v: { page: number; pages: number; date?: string; file?: string }): string {
  return tpl.replace(/\{(page|n|pages|total|roman|ROMAN|date|file)\}/g, (_, k: string) => {
    switch (k) {
      case 'page': case 'n': return String(v.page);
      case 'pages': case 'total': return String(v.pages);
      case 'roman': return roman(v.page);
      case 'ROMAN': return roman(v.page).toUpperCase();
      case 'date': return v.date ?? '';
      default: return v.file ?? '';
    }
  });
}

export function batesLabel(prefix: string, n: number, digits: number, suffix: string): string {
  return `${prefix}${String(n).padStart(Math.max(1, Math.floor(digits)), '0')}${suffix}`;
}

/** True when nearly every pixel of RGBA data is close to white (or transparent). */
export function isBlankPixels(data: Uint8ClampedArray | Uint8Array, tolerance = 12, maxInk = 0.001): boolean {
  let ink = 0;
  const px = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 8) continue;
    if (255 - data[i] > tolerance || 255 - data[i + 1] > tolerance || 255 - data[i + 2] > tolerance) ink++;
  }
  return px === 0 || ink / px <= maxInk;
}

export function hexToRgb01(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return [0, 0, 0];
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
}

export const countWords = (s: string) => (s.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) ?? []).length;

export const POSITIONS = [
  { value: 'bottom-center', label: 'Bottom centre' }, { value: 'bottom-right', label: 'Bottom right' }, { value: 'bottom-left', label: 'Bottom left' },
  { value: 'top-center', label: 'Top centre' }, { value: 'top-right', label: 'Top right' }, { value: 'top-left', label: 'Top left' },
];

export type Matrix = [number, number, number, number, number, number];
/** The matrix that applies `m` first and then `outer`, in PDF's [a b c d e f] form. */
export function mul(outer: ArrayLike<number>, m: ArrayLike<number>): Matrix {
  return [
    outer[0] * m[0] + outer[2] * m[1], outer[1] * m[0] + outer[3] * m[1],
    outer[0] * m[2] + outer[2] * m[3], outer[1] * m[2] + outer[3] * m[3],
    outer[0] * m[4] + outer[2] * m[5] + outer[4], outer[1] * m[4] + outer[3] * m[5] + outer[5],
  ];
}

/**
 * Follow the drawing state through a pdf.js operator list and report every image with the matrix it is
 * drawn with (unit square to page space). `OPS` is pdf.js's operator table.
 */
export function walkImageOps(fn: ArrayLike<number>, args: ArrayLike<unknown[] | null>, OPS: Record<string, number>): { id: string; width: number; height: number; matrix: Matrix; inline?: unknown }[] {
  const out: { id: string; width: number; height: number; matrix: Matrix; inline?: unknown }[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  for (let i = 0; i < fn.length; i++) {
    const op = fn[i], a = (args[i] ?? []) as any[];
    if (op === OPS.save) stack.push(ctm);
    else if (op === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (op === OPS.transform) ctm = mul(ctm, a.length === 6 ? a : a[0]);
    else if (op === OPS.paintFormXObjectBegin) { stack.push(ctm); if (a[0] && a[0].length === 6) ctm = mul(ctm, a[0]); }
    else if (op === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (op === OPS.paintImageXObject) out.push({ id: String(a[0]), width: Number(a[1]) || 0, height: Number(a[2]) || 0, matrix: ctm });
    else if (op === OPS.paintInlineImageXObject && a[0]) out.push({ id: `inline-${i}`, width: a[0].width, height: a[0].height, matrix: ctm, inline: a[0] });
    else if (op === OPS.paintImageXObjectRepeat) {
      const pos = a[3] as number[];
      for (let k = 0; k + 1 < pos.length; k += 2) out.push({ id: String(a[0]), width: 0, height: 0, matrix: mul(ctm, [a[1], 0, 0, a[2], pos[k], pos[k + 1]]) });
    }
  }
  return out;
}

/** Width and height in points that an image drawn with `m` covers on the page. */
export const drawnSize = (m: ArrayLike<number>) => ({ w: Math.hypot(m[0], m[1]), h: Math.hypot(m[2], m[3]) });

/** Compression presets shared by the device and the backend. DPI is the most an image keeps at the size it is drawn. */
export const COMPRESS_PRESETS: Record<string, { dpi: number; quality: number; label: string }> = {
  screen: { dpi: 72, quality: 50, label: 'Screen (72 DPI, smallest)' },
  ebook: { dpi: 150, quality: 70, label: 'Ebook (150 DPI, balanced)' },
  print: { dpi: 300, quality: 85, label: 'Print (300 DPI, best quality)' },
};

/**
 * Compare two RGBA pictures of the same size. Pixels that differ by more than `threshold` (0-255, largest
 * channel difference) are painted in `color` over a faded copy of the second picture.
 */
export function pixelDiff(a: Uint8ClampedArray | Uint8Array, b: Uint8ClampedArray | Uint8Array, threshold = 24, color: [number, number, number] = [230, 0, 126]): { overlay: Uint8ClampedArray; changed: number; total: number } {
  const n = Math.min(a.length, b.length) & ~3;
  const overlay = new Uint8ClampedArray(n);
  let changed = 0;
  for (let i = 0; i < n; i += 4) {
    const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]));
    if (d > threshold) {
      changed++;
      overlay[i] = color[0]; overlay[i + 1] = color[1]; overlay[i + 2] = color[2];
    } else {
      const g = 0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2];
      overlay[i] = overlay[i + 1] = overlay[i + 2] = 255 - (255 - g) * 0.35;
    }
    overlay[i + 3] = 255;
  }
  return { overlay, changed, total: n / 4 };
}
