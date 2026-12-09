/**
 * Passport and ID photo logic: country size presets with head-size rules, the face guide drawn inside the crop,
 * the crop and rotation turned into a canvas transform, whitening a light background that is already there,
 * the print-sheet layout and fitting a JPEG under a size limit. Pure functions where possible, for tests.
 */
export interface PhotoSpec {
  id: string; label: string;
  /** Photo size in millimetres. */
  w: number; h: number;
  /** Head height (chin to top of the hair) allowed, in millimetres. */
  headMin: number; headMax: number;
  /** Largest file size some portals accept, in KB, when there is a common one. */
  maxKb?: number;
  note?: string;
}

const IN = 25.4;
/**
 * Sizes and head heights from each issuing authority's published photo rules (ICAO 9303 based). Rules change:
 * the help text tells people to check the current one before printing.
 */
export const PHOTO_SPECS: PhotoSpec[] = [
  { id: 'india-passport', label: 'India passport (35 x 45 mm)', w: 35, h: 45, headMin: 31, headMax: 36, note: 'Passport Seva: white background, face about 80 % of the photo, no glasses glare, ears visible.' },
  { id: 'india-visa', label: 'India visa and OCI (2 x 2 in, 51 x 51 mm)', w: 2 * IN, h: 2 * IN, headMin: 25, headMax: 35, maxKb: 1024, note: 'Online uploads take a square JPEG between 10 KB and 1 MB.' },
  { id: 'india-pan', label: 'India PAN card (25 x 35 mm)', w: 25, h: 35, headMin: 20, headMax: 26, maxKb: 50, note: 'The online PAN form takes a JPEG of up to 50 KB at 200 DPI.' },
  { id: 'us-passport', label: 'US passport and visa (2 x 2 in)', w: 2 * IN, h: 2 * IN, headMin: 25.4, headMax: 34.9, maxKb: 240, note: 'State Department: head 1 to 1 3/8 in, white or off-white background. The DS-160 visa upload takes a JPEG up to 240 KB.' },
  { id: 'schengen', label: 'Schengen visa and EU passports (35 x 45 mm)', w: 35, h: 45, headMin: 32, headMax: 36, note: 'ICAO standard used by most EU countries: light, even background.' },
  { id: 'uk-passport', label: 'UK passport (35 x 45 mm)', w: 35, h: 45, headMin: 29, headMax: 34, note: 'HM Passport Office: plain cream or light grey background, head 29 to 34 mm.' },
  { id: 'canada-passport', label: 'Canada passport (50 x 70 mm)', w: 50, h: 70, headMin: 31, headMax: 36, note: 'Head 31 to 36 mm from chin to crown, white or light background.' },
  { id: 'australia-passport', label: 'Australia passport (35 x 45 mm)', w: 35, h: 45, headMin: 32, headMax: 36 },
  { id: 'china-visa', label: 'China visa (33 x 48 mm)', w: 33, h: 48, headMin: 28, headMax: 33, note: 'White background; head 28 to 33 mm.' },
  { id: 'japan-passport', label: 'Japan passport and visa (35 x 45 mm)', w: 35, h: 45, headMin: 32, headMax: 36 },
  { id: 'stamp', label: 'Stamp size (20 x 25 mm)', w: 20, h: 25, headMin: 14, headMax: 18, note: 'For forms and admit cards that ask for a stamp-size photo.' },
];

/** A spec for a size the list does not have. The head is taken as about 75 % of the height. */
export function customSpec(w: number, h: number): PhotoSpec {
  const W = Math.max(10, Math.min(200, w || 35)), H = Math.max(10, Math.min(200, h || 45));
  return { id: 'custom', label: `Custom (${W} x ${H} mm)`, w: W, h: H, headMin: Math.round(H * 0.69 * 10) / 10, headMax: Math.round(H * 0.8 * 10) / 10 };
}

export interface Guide {
  /** All as fractions of the photo height (from the top) or width. */
  crownMin: number; crownMax: number; chinMin: number; chinMax: number; eye: number;
  /** The target head: an oval centred horizontally. */
  oval: { top: number; height: number; width: number };
}
/**
 * Where the head should sit: the crown band and the chin band for the smallest and largest head allowed, an eye
 * line and an oval for the middle size. The space above the head is about a third of the space left over.
 */
export function faceGuide(s: PhotoSpec): Guide {
  const mid = (s.headMin + s.headMax) / 2;
  const top = (s.h - mid) * 0.35;
  const centre = top + mid / 2;
  return {
    crownMin: (centre - s.headMax / 2) / s.h, crownMax: (centre - s.headMin / 2) / s.h,
    chinMin: (centre + s.headMin / 2) / s.h, chinMax: (centre + s.headMax / 2) / s.h,
    eye: (top + mid * 0.48) / s.h,
    oval: { top: top / s.h, height: mid / s.h, width: (mid * 0.74) / s.w },
  };
}

/** The crop on the source picture: its centre and its height, as fractions of the picture; plus a rotation in degrees. */
export interface Crop { cx: number; cy: number; h: number; rotate: number }

/** A first crop: as tall as fits, centred, slightly above the middle (where faces usually are). */
export function initialCrop(imgW: number, imgH: number, spec: PhotoSpec): Crop {
  const aspect = spec.w / spec.h;
  // Height that keeps the crop inside the picture across its width too.
  const h = Math.min(0.92, (imgW / imgH) / aspect * 0.92);
  return { cx: 0.5, cy: Math.max(h / 2, Math.min(1 - h / 2, 0.45)), h, rotate: 0 };
}

/** The crop's width as a fraction of the picture width. */
export const cropWidth = (c: Crop, imgW: number, imgH: number, spec: PhotoSpec) => c.h * (imgH / imgW) * (spec.w / spec.h);

/** Keep the crop's centre on the picture and its size sensible. */
export function clampCrop(c: Crop): Crop {
  return { cx: Math.max(0, Math.min(1, c.cx)), cy: Math.max(0, Math.min(1, c.cy)), h: Math.max(0.05, Math.min(3, c.h)), rotate: Math.max(-45, Math.min(45, c.rotate)) };
}

/** Output size in pixels for a spec at a resolution. */
export const pixels = (s: PhotoSpec, dpi: number) => ({ w: Math.round((s.w / IN) * dpi), h: Math.round((s.h / IN) * dpi) });

/**
 * The canvas transform that draws the source so the crop fills an output of outW x outH:
 * translate to the centre, scale, rotate, then move the crop centre to the origin.
 */
export function cropTransform(c: Crop, imgW: number, imgH: number, outW: number, outH: number) {
  const scale = outH / (c.h * imgH);
  return { tx: outW / 2, ty: outH / 2, scale, angle: (c.rotate * Math.PI) / 180, ox: -c.cx * imgW, oy: -c.cy * imgH };
}

/** Draw the cropped, rotated photo on a canvas context, on white. */
export function drawPhoto(ctx: CanvasRenderingContext2D, img: CanvasImageSource, imgW: number, imgH: number, c: Crop, outW: number, outH: number) {
  const t = cropTransform(c, imgW, imgH, outW, outH);
  ctx.save();
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, outW, outH);
  ctx.translate(t.tx, t.ty); ctx.scale(t.scale, t.scale); ctx.rotate(t.angle); ctx.translate(t.ox, t.oy);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, imgW, imgH);
  ctx.restore();
}

/**
 * Turn a light background that touches the edges into pure white. Starts from the top and side edges, takes the
 * typical edge colour, and spreads over neighbouring pixels within `tolerance` of it (colour distance 0-255).
 * Pixels at the border of the area are blended half way, to avoid a hard cut-out edge. Only light backgrounds are
 * changed: this is not a background remover. Returns the share of pixels made white, or a reason it did nothing.
 */
export function whitenBackground(data: Uint8ClampedArray, w: number, h: number, tolerance = 40): { changed: number; skipped?: string } {
  const at = (x: number, y: number) => (y * w + x) * 4;
  const edge: number[] = [];
  const sample = (x: number, y: number) => edge.push(at(x, y));
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 200))) sample(x, 0);
  for (let y = 0; y < Math.floor(h * 0.6); y += Math.max(1, Math.floor(h / 200))) { sample(0, y); sample(w - 1, y); }
  const med = [0, 1, 2].map((k) => { const v = edge.map((i) => data[i + k]).sort((a, b) => a - b); return v[v.length >> 1] ?? 255; });
  const lum = 0.299 * med[0] + 0.587 * med[1] + 0.114 * med[2];
  if (lum < 150) return { changed: 0, skipped: 'The background is not light, so it was left as it is. Take the photo against a plain white or light wall.' };
  const t2 = tolerance * tolerance;
  const near = (i: number) => { const dr = data[i] - med[0], dg = data[i + 1] - med[1], db = data[i + 2] - med[2]; return dr * dr + dg * dg + db * db <= t2; };
  const mask = new Uint8Array(w * h);
  const stack: number[] = [];
  const seed = (x: number, y: number) => { const p = y * w + x; if (!mask[p] && near(p * 4)) { mask[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) seed(x, 0);
  for (let y = 0; y < h; y++) { seed(0, y); seed(w - 1, y); }
  while (stack.length) {
    const p = stack.pop()!, x = p % w, y = (p - x) / w;
    if (x > 0) seed(x - 1, y);
    if (x < w - 1) seed(x + 1, y);
    if (y > 0) seed(x, y - 1);
    if (y < h - 1) seed(x, y + 1);
  }
  let changed = 0;
  for (let p = 0; p < mask.length; p++) {
    const i = p * 4;
    if (mask[p]) { data[i] = data[i + 1] = data[i + 2] = 255; changed++; continue; }
    const x = p % w, y = (p - x) / w;
    const touches = (x > 0 && mask[p - 1]) || (x < w - 1 && mask[p + 1]) || (y > 0 && mask[p - w]) || (y < h - 1 && mask[p + w]);
    if (touches) for (let k = 0; k < 3; k++) data[i + k] = Math.round((data[i + k] + 255) / 2);
  }
  return { changed: changed / (w * h) };
}

export interface SheetSpec { id: string; label: string; w: number; h: number; /** Photo paper that printers print to the edge of. */ borderless?: boolean }
export const SHEETS: SheetSpec[] = [
  { id: '4x6', label: '4 x 6 in (10 x 15 cm photo paper)', w: 4 * IN, h: 6 * IN, borderless: true },
  { id: '5x7', label: '5 x 7 in (13 x 18 cm photo paper)', w: 5 * IN, h: 7 * IN, borderless: true },
  { id: 'a4', label: 'A4', w: 210, h: 297 },
  { id: 'letter', label: 'US Letter', w: 8.5 * IN, h: 11 * IN },
];

/**
 * Photos on a sheet, in millimetres from the top left: as many as fit (or `copies`), in whichever orientation
 * of the sheet holds more, centred, with `gap` between photos and at least `margin` at the edges.
 */
export function sheetLayout(sheet: SheetSpec, photo: { w: number; h: number }, o: { copies?: number; gap?: number; margin?: number } = {}) {
  const fit = (W: number, H: number, gap: number, margin: number) => ({ W, H, gap, cols: Math.max(0, Math.floor((W - 2 * margin + gap + 1e-6) / (photo.w + gap))), rows: Math.max(0, Math.floor((H - 2 * margin + gap + 1e-6) / (photo.h + gap))) });
  // With spacing first; on photo paper edge to edge when that holds more (six 2 x 2 in photos fill 4 x 6 in paper exactly).
  const spaced = [o.gap ?? 2, o.margin ?? 3] as const;
  const options = [fit(sheet.w, sheet.h, ...spaced), fit(sheet.h, sheet.w, ...spaced), ...(sheet.borderless ? [fit(sheet.w, sheet.h, 0, 0), fit(sheet.h, sheet.w, 0, 0)] : [])];
  const best = options.reduce((a, b) => (b.cols * b.rows > a.cols * a.rows ? b : a));
  const gap = best.gap;
  const max = best.cols * best.rows;
  const count = Math.max(0, Math.min(max, o.copies && o.copies > 0 ? Math.round(o.copies) : max));
  const usedCols = Math.min(best.cols, count), usedRows = Math.ceil(count / Math.max(1, best.cols));
  const gridW = usedCols * photo.w + Math.max(0, usedCols - 1) * gap, gridH = usedRows * photo.h + Math.max(0, usedRows - 1) * gap;
  const x0 = (best.W - gridW) / 2, y0 = (best.H - gridH) / 2;
  const slots: { x: number; y: number }[] = [];
  for (let k = 0; k < count; k++) slots.push({ x: x0 + (k % best.cols) * (photo.w + gap), y: y0 + Math.floor(k / best.cols) * (photo.h + gap) });
  return { width: best.W, height: best.H, landscape: best.W > best.H, max, slots };
}

/**
 * The highest JPEG quality whose file is at most `maxBytes`, by binary search between 0.3 and 0.95.
 * `encode` makes the file at a quality. Returns the smallest attempt when even 0.3 is too big.
 */
export async function fitJpeg(encode: (q: number) => Promise<Blob>, maxBytes: number): Promise<{ blob: Blob; quality: number; fits: boolean }> {
  let lo = 0.3, hi = 0.95;
  const top = await encode(hi);
  if (top.size <= maxBytes) return { blob: top, quality: hi, fits: true };
  let best = await encode(lo);
  if (best.size > maxBytes) return { blob: best, quality: lo, fits: false };
  let q = lo;
  for (let k = 0; k < 6; k++) {
    const mid = (lo + hi) / 2, b = await encode(mid);
    if (b.size <= maxBytes) { best = b; q = mid; lo = mid; } else hi = mid;
  }
  return { blob: best, quality: Math.round(q * 100) / 100, fits: true };
}
