/**
 * Document scanning on the device: find the page in a photo, straighten it (a perspective warp from its
 * four corners), clean it up (colour, grey, black and white) and make a PDF of the pages. Plain functions
 * on RGBA pixel buffers, so they run in tests and on any phone without a model or a library.
 */
export interface Pt { x: number; y: number }
/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];
export interface Img { data: Uint8ClampedArray; width: number; height: number }
export type ScanFilter = 'original' | 'colour' | 'grey' | 'bw';

export const FILTERS: { id: ScanFilter; name: string }[] = [
  { id: 'colour', name: 'Colour' }, { id: 'grey', name: 'Grey' }, { id: 'bw', name: 'B&W' }, { id: 'original', name: 'Original' },
];

export function luminance(img: Img): Float32Array {
  const { data, width, height } = img;
  const g = new Float32Array(width * height);
  for (let i = 0, p = 0; p < g.length; i += 4, p++) g[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  return g;
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    let acc = 0, n = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) { acc += src[y * w + x + r]; n++; }
      if (x - r - 1 >= 0) { acc -= src[y * w + x - r - 1]; n--; }
      if (x >= 0) tmp[y * w + x] = acc / n;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0, n = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) { acc += tmp[(y + r) * w + x]; n++; }
      if (y - r - 1 >= 0) { acc -= tmp[(y - r - 1) * w + x]; n--; }
      if (y >= 0) out[y * w + x] = acc / n;
    }
  }
  return out;
}

/** Otsu's threshold of grey values 0-255. */
export function otsu(g: Float32Array): number {
  const hist = new Array(256).fill(0);
  for (const v of g) hist[Math.max(0, Math.min(255, Math.round(v)))]++;
  const total = g.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; t = i; }
  }
  return t;
}

export const quadArea = (q: Quad): number => Math.abs(q.reduce((a, p, i) => { const n = q[(i + 1) % 4]; return a + p.x * n.y - n.x * p.y; }, 0)) / 2;

/** The largest 4-connected region of `mask`, as its corner estimate and size. */
function largestRegion(mask: Uint8Array, w: number, h: number): { quad: Quad; area: number; edge: number } | null {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  let best: { quad: Quad; area: number; edge: number } | null = null;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let top = 0, area = 0, edge = 0;
    stack[top++] = start; seen[start] = 1;
    let tl = Infinity, br = -Infinity, tr = -Infinity, bl = Infinity;
    let pTL = 0, pBR = 0, pTR = 0, pBL = 0;
    while (top) {
      const p = stack[--top];
      const x = p % w, y = (p - x) / w;
      area++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge++;
      const s = x + y, d = x - y;
      if (s < tl) { tl = s; pTL = p; } if (s > br) { br = s; pBR = p; }
      if (d > tr) { tr = d; pTR = p; } if (d < bl) { bl = d; pBL = p; }
      if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[top++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[top++] = p - w; }
      if (y < h - 1 && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[top++] = p + w; }
    }
    if (!best || area > best.area) {
      const pt = (p: number): Pt => ({ x: p % w, y: Math.floor(p / w) });
      best = { quad: [pt(pTL), pt(pTR), pt(pBR), pt(pBL)], area, edge };
    }
  }
  return best;
}

/**
 * Find the page: the largest bright region (paper is lighter than the desk under it), or the largest dark
 * one on a light background; its corners are its extreme points. Works on a small copy of the photo
 * (`img` should be at most about 400 px across). Null when nothing page-like is found: the caller then
 * starts from the whole photo and the user drags the corners.
 */
export function detectQuad(img: Img): Quad | null {
  const { width: w, height: h } = img;
  if (w < 8 || h < 8) return null;
  const g = boxBlur(boxBlur(luminance(img), w, h, 1), w, h, 1);
  const t = otsu(g);
  const total = w * h;
  const tries: { quad: Quad; area: number; edge: number }[] = [];
  for (const bright of [true, false]) {
    const mask = new Uint8Array(total);
    for (let i = 0; i < total; i++) mask[i] = (bright ? g[i] > t : g[i] <= t) ? 1 : 0;
    const r = largestRegion(mask, w, h);
    if (r) tries.push(r);
  }
  const border = 2 * (w + h);
  const ok = tries
    .map((r) => ({ ...r, cover: quadArea(r.quad) / total, touch: r.edge / border }))
    .filter((r) => r.cover >= 0.12 && r.cover <= 0.985 && r.touch < 0.5)
    .sort((a, b) => a.touch - b.touch || b.area - a.area);
  return ok[0]?.quad ?? null;
}

/** A quad a little inside the whole picture: the starting point when no page is found. */
export const insetQuad = (w: number, h: number, k = 0.04): Quad => [
  { x: w * k, y: h * k }, { x: w * (1 - k), y: h * k }, { x: w * (1 - k), y: h * (1 - k) }, { x: w * k, y: h * (1 - k) },
];

export const scaleQuad = (q: Quad, sx: number, sy = sx): Quad => q.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad;

/** The 3x3 matrix (row-major, h22 = 1) taking each `from` point to the matching `to` point. */
export function homography(from: Quad, to: Quad): number[] {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i], { x: u, y: v } = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  // Gaussian elimination with partial pivoting on the 8x9 augmented matrix.
  for (let c = 0; c < 8; c++) {
    let piv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    const d = A[c][c] || 1e-12;
    for (let k = c; k < 9; k++) A[c][k] /= d;
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c];
      if (f) for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  return [...A.map((row) => row[8]), 1];
}

export const apply = (H: number[], p: Pt): Pt => {
  const d = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / d, y: (H[3] * p.x + H[4] * p.y + H[5]) / d };
};

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
/** The straightened page's size: its longer opposite edges, capped so the long side is at most `max`. */
export function outputSize(q: Quad, max = 2400): { w: number; h: number } {
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
  let h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const k = Math.min(1, max / Math.max(w, h));
  w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
  return { w, h };
}

/** The page inside `q`, straightened to `w` x `h`, with bilinear sampling. */
export function warp(src: Img, q: Quad, w: number, h: number): Img {
  const H = homography([{ x: 0, y: 0 }, { x: w - 1, y: 0 }, { x: w - 1, y: h - 1 }, { x: 0, y: h - 1 }], q);
  const out = new Uint8ClampedArray(w * h * 4);
  const { data, width: sw, height: sh } = src;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = H[6] * x + H[7] * y + H[8];
      let sx = (H[0] * x + H[1] * y + H[2]) / d, sy = (H[3] * x + H[4] * y + H[5]) / d;
      sx = Math.max(0, Math.min(sw - 1.001, sx)); sy = Math.max(0, Math.min(sh - 1.001, sy));
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        out[o + c] = (data[i00 + c] * (1 - fx) + data[i10 + c] * fx) * (1 - fy) + (data[i01 + c] * (1 - fx) + data[i11 + c] * fx) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

function percentiles(g: Float32Array, lo: number, hi: number): [number, number] {
  const hist = new Array(256).fill(0);
  for (const v of g) hist[Math.max(0, Math.min(255, v | 0))]++;
  const n = g.length;
  let a = 0, b = 255, acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= n * lo) { a = i; break; } }
  acc = 0;
  for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= n * (1 - hi)) { b = i; break; } }
  return b - a < 20 ? [0, 255] : [a, b];
}

/** Clean the page up: colour (levels stretched), grey, or black and white (adaptive threshold, so shadows do not go black). */
export function enhance(img: Img, mode: ScanFilter): Img {
  if (mode === 'original') return img;
  const { width: w, height: h } = img;
  const g = luminance(img);
  const out = new Uint8ClampedArray(img.data.length);
  if (mode === 'bw') {
    // Bradley-Roth: a pixel is ink when it is darker than its neighbourhood's mean by more than 12%.
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
    }
    const s = Math.max(8, Math.round(Math.max(w, h) / 16)) >> 1;
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - s), y1 = Math.min(h - 1, y + s);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - s), x1 = Math.min(w - 1, x + s);
        const count = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum = I[(y1 + 1) * (w + 1) + x1 + 1] - I[y0 * (w + 1) + x1 + 1] - I[(y1 + 1) * (w + 1) + x0] + I[y0 * (w + 1) + x0];
        const v = g[y * w + x] * count <= sum * 0.88 ? 0 : 255;
        const o = (y * w + x) * 4;
        out[o] = out[o + 1] = out[o + 2] = v; out[o + 3] = 255;
      }
    }
    return { data: out, width: w, height: h };
  }
  const [a, b] = percentiles(g, 0.01, 0.98);
  const k = 255 / (b - a);
  for (let i = 0, p = 0; p < g.length; i += 4, p++) {
    if (mode === 'grey') {
      const v = (g[p] - a) * k;
      out[i] = out[i + 1] = out[i + 2] = v;
    } else {
      out[i] = (img.data[i] - a) * k; out[i + 1] = (img.data[i + 1] - a) * k; out[i + 2] = (img.data[i + 2] - a) * k;
    }
    out[i + 3] = 255;
  }
  return { data: out, width: w, height: h };
}

/** Turn a page a quarter turn clockwise `turns` times. */
export function rotate(img: Img, turns: number): Img {
  const t = ((turns % 4) + 4) % 4;
  if (!t) return img;
  const { width: w, height: h, data } = img;
  const W = t % 2 ? h : w, Hh = t % 2 ? w : h;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [nx, ny] = t === 1 ? [h - 1 - y, x] : t === 2 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x];
      const s = (y * w + x) * 4, d = (ny * W + nx) * 4;
      out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
    }
  }
  return { data: out, width: W, height: Hh };
}

export type PageSize = 'a4' | 'letter' | 'fit';
const SIZES: Record<'a4' | 'letter', [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };

/** A PDF of JPEG pages: each centred on A4 or Letter (turned to match the page), or each page the size of its picture. */
export async function pagesToPdf(pages: { jpeg: Uint8Array; width: number; height: number }[], size: PageSize, title = 'Scan'): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(title); pdf.setProducer('Devvy'); pdf.setCreator('Devvy Document Scanner');
  for (const p of pages) {
    const img = await pdf.embedJpg(p.jpeg);
    if (size === 'fit') {
      // 150 dpi: a full-page photo comes out close to A4.
      const k = 72 / 150;
      const page = pdf.addPage([p.width * k, p.height * k]);
      page.drawImage(img, { x: 0, y: 0, width: p.width * k, height: p.height * k });
      continue;
    }
    let [W, H] = SIZES[size];
    if (p.width > p.height) [W, H] = [H, W];
    const page = pdf.addPage([W, H]);
    const k = Math.min(W / p.width, H / p.height);
    const w = p.width * k, h = p.height * k;
    page.drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  }
  return pdf.save();
}
