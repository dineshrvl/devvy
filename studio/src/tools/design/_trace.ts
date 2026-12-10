/**
 * Image to SVG: turn a bitmap into filled vector shapes on the device.
 *
 * The outlines come from imagetracerjs (public domain, loaded only when a trace runs). Around it this file
 * does what the presets need: a black-and-white threshold, a deterministic colour palette, dropping the
 * background colour, one compound path per colour (smaller files, and one shape per colour for cutting
 * machines), and a vector PDF of the same paths.
 */

export interface Pixels { width: number; height: number; data: Uint8ClampedArray }

export type TraceMode = 'color' | 'bw';
export interface TraceSettings {
  mode: TraceMode;
  /** Colours in the result (colour mode). Includes the background colour. */
  colors: number;
  /** 0 to 255. Pixels darker than this become ink (black-and-white mode). */
  threshold: number;
  /** Trace the light parts instead of the dark ones (black-and-white mode). */
  invert: boolean;
  /** 1 to 100. Higher keeps smaller corners and curves. */
  detail: number;
  /** 0 to 5. Blur radius before tracing: smooths noise and JPEG blocks. */
  smooth: number;
  /** Shapes with an outline shorter than this many pixels are dropped. */
  despeckle: number;
  /** Leave out the colour that fills the edges of the picture. */
  removeBg: boolean;
  /** Paint each colour's edge in its own colour too, so no hairline gaps show between colours. */
  closeGaps: boolean;
  /** Ink colour for black-and-white mode. */
  ink: string;
}

export interface Preset { id: string; label: string; help: string; settings: TraceSettings }
const base: TraceSettings = { mode: 'color', colors: 8, threshold: 128, invert: false, detail: 50, smooth: 0, despeckle: 8, removeBg: false, closeGaps: true, ink: '#000000' };
export const TRACE_PRESETS: Preset[] = [
  { id: 'logo', label: 'Logo or icon', help: 'Few flat colours, crisp corners, background left out.',
    settings: { ...base, colors: 4, detail: 60, smooth: 1, despeckle: 6, removeBg: true } },
  { id: 'line-art', label: 'Line art or drawing', help: 'Black and white, keeps thin lines, paper left out.',
    settings: { ...base, mode: 'bw', detail: 75, smooth: 0, despeckle: 4, removeBg: true, closeGaps: false } },
  { id: 'poster', label: 'Photo poster', help: 'A photo as flat colour bands, like a screen print.',
    settings: { ...base, colors: 12, detail: 40, smooth: 2, despeckle: 12, removeBg: false } },
  { id: 'cut', label: 'Cricut and cutting machines', help: 'One solid colour, no specks, smooth curves: one shape per piece to cut.',
    settings: { ...base, mode: 'bw', detail: 45, smooth: 2, despeckle: 24, removeBg: true, closeGaps: false } },
  { id: 'custom', label: 'Custom', help: 'Set every option yourself.', settings: { ...base } },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && isFinite(Number(v)) ? Number(v) : d);

/** Settings from a preset, with any option the user set on top (options are only read for Custom and the always-shown ones). */
export function settingsFrom(opt: Record<string, any>): TraceSettings {
  const p = TRACE_PRESETS.find((x) => x.id === opt.preset) ?? TRACE_PRESETS[0];
  const s = { ...p.settings };
  if (p.id === 'custom') {
    s.mode = opt.mode === 'bw' ? 'bw' : 'color';
    s.detail = clamp(num(opt.detail, s.detail), 1, 100);
    s.smooth = clamp(num(opt.smooth, s.smooth), 0, 5);
    s.despeckle = clamp(num(opt.despeckle, s.despeckle), 0, 500);
    s.closeGaps = opt.closeGaps ?? s.closeGaps;
  }
  if (opt.colors && opt.colors !== 'auto') s.colors = clamp(Math.round(num(opt.colors, s.colors)), 2, 64);
  if (opt.threshold != null) s.threshold = clamp(num(opt.threshold, s.threshold), 1, 254);
  if (opt.invert != null) s.invert = !!opt.invert;
  if (opt.removeBg != null) s.removeBg = !!opt.removeBg;
  if (typeof opt.ink === 'string' && /^#[0-9a-f]{6}$/i.test(opt.ink)) s.ink = opt.ink;
  return s;
}

/** Longest side the picture is traced at. More detail traces a larger copy. */
export const workingSide = (detail: number) => Math.round(400 + clamp(detail, 1, 100) * 16);
/** imagetracer's line and curve error thresholds: 1 at detail 50, 0.2 at 100, 5 at 1. */
export const tolerance = (detail: number) => Math.round(Math.pow(10, ((50 - clamp(detail, 1, 100)) / 50) * 0.7) * 100) / 100;

const luma = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Black-and-white mode: every pixel becomes pure black (ink) or white. Transparent pixels count as white. */
export function toBlackWhite(img: Pixels, threshold: number, invert: boolean): Pixels {
  const out = new Uint8ClampedArray(img.data.length), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    // Composite on white first, so a transparent logo traces as its visible shape.
    const a = d[i + 3] / 255, y = luma(d, i) * a + 255 * (1 - a);
    const ink = invert ? y >= threshold : y < threshold;
    const v = ink ? 0 : 255;
    out[i] = out[i + 1] = out[i + 2] = v; out[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}

interface Rgba { r: number; g: number; b: number; a: number }
interface Segment { type: 'L' | 'Q'; x1: number; y1: number; x2: number; y2: number; x3?: number; y3?: number }
interface TracedPath { segments: Segment[]; isholepath: boolean; holechildren: number[] }
interface TraceData { layers: TracedPath[][]; palette: Rgba[]; width: number; height: number }

const hex2 = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
export const toHex = (c: Rgba) => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
const r1 = (v: number) => Math.round(v * 10) / 10;

/** The palette colour most of the outermost pixels are closest to: the background. */
export function borderColour(img: Pixels, palette: Rgba[]): number {
  const votes = new Array(palette.length).fill(0), { width: w, height: h, data: d } = img;
  const vote = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    let best = 0, bd = Infinity;
    palette.forEach((p, k) => { const dist = Math.abs(p.r - d[i]) + Math.abs(p.g - d[i + 1]) + Math.abs(p.b - d[i + 2]) + Math.abs(p.a - d[i + 3]); if (dist < bd) { bd = dist; best = k; } });
    votes[best]++;
  };
  for (let x = 0; x < w; x++) { vote(x, 0); if (h > 1) vote(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { vote(0, y); if (w > 1) vote(w - 1, y); }
  return votes.indexOf(Math.max(...votes));
}

/** SVG path data for one traced shape and its holes (holes run the other way round, so they stay empty). */
function pathData(layer: TracedPath[], p: TracedPath): string {
  const s = p.segments;
  if (!s.length) return '';
  let d = `M${r1(s[0].x1)} ${r1(s[0].y1)}`;
  for (const g of s) d += g.x3 !== undefined ? `Q${r1(g.x2)} ${r1(g.y2)} ${r1(g.x3)} ${r1(g.y3!)}` : `L${r1(g.x2)} ${r1(g.y2)}`;
  d += 'Z';
  for (const hi of p.holechildren) {
    const hs = layer[hi]?.segments;
    if (!hs?.length) continue;
    const last = hs[hs.length - 1];
    d += `M${r1(last.x3 ?? last.x2)} ${r1(last.y3 ?? last.y2)}`;
    for (let k = hs.length - 1; k >= 0; k--) {
      const g = hs[k];
      d += g.x3 !== undefined ? `Q${r1(g.x2)} ${r1(g.y2)} ${r1(g.x1)} ${r1(g.y1)}` : `L${r1(g.x1)} ${r1(g.y1)}`;
    }
    d += 'Z';
  }
  return d;
}

export interface TraceLayer { color: string; opacity: number; d: string; shapes: number }
export interface TraceResult {
  svg: string; width: number; height: number;
  /** Colour layers kept, back to front. */
  layers: TraceLayer[];
  /** Outer shapes across all layers (holes not counted). */
  shapes: number;
  /** Index of the background colour in the traced palette, when it was left out. */
  background?: string;
}

/** Trace pixels to vector layers. `outW` and `outH` set the SVG's display size (the original picture's size). */
export async function trace(img: Pixels, s: TraceSettings, outW = img.width, outH = img.height): Promise<TraceResult> {
  if (img.width < 1 || img.height < 1) throw new Error('The picture is empty.');
  const mod: any = await import('imagetracerjs');
  const tracer = mod.default ?? mod;
  const src = s.mode === 'bw' ? toBlackWhite(img, s.threshold, s.invert) : { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
  const t = tolerance(s.detail);
  const options: Record<string, unknown> = {
    ltres: t, qtres: t, pathomit: Math.round(s.despeckle), rightangleenhance: true,
    colorsampling: 2, numberofcolors: s.mode === 'bw' ? 2 : clamp(Math.round(s.colors), 2, 64), mincolorratio: 0, colorquantcycles: s.mode === 'bw' ? 1 : 3,
    layering: 0, blurradius: Math.round(s.smooth), blurdelta: 128,
    ...(s.mode === 'bw' ? { pal: [{ r: 0, g: 0, b: 0, a: 255 }, { r: 255, g: 255, b: 255, a: 255 }] } : {}),
  };
  const data: TraceData = tracer.imagedataToTracedata(src, options);
  const bgIndex = s.removeBg ? (s.mode === 'bw' ? 1 : borderColour(src, data.palette)) : -1;
  const layers: TraceLayer[] = [];
  data.layers.forEach((layer, i) => {
    const c = data.palette[i];
    if (i === bgIndex || !c || c.a < 128) return;
    let d = '', shapes = 0;
    for (const p of layer) {
      if (p.isholepath) continue;
      const pd = pathData(layer, p);
      if (pd) { d += pd; shapes++; }
    }
    if (!shapes) return;
    layers.push({ color: s.mode === 'bw' && i === 0 ? s.ink : toHex(c), opacity: Math.round((c.a / 255) * 100) / 100, d, shapes });
  });
  // Lighter colours first, so darker detail lands on top where shapes touch.
  if (s.mode === 'color') layers.sort((a, b) => lightness(b.color) - lightness(a.color));
  const W = img.width, H = img.height;
  const body = layers.map((l) => `<path fill="${l.color}"${l.opacity < 1 ? ` fill-opacity="${l.opacity}"` : ''}${s.closeGaps && s.mode === 'color' ? ` stroke="${l.color}" stroke-width="0.6" stroke-linejoin="round"` : ''} d="${l.d}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(outW)}" height="${Math.round(outH)}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
  return { svg, width: W, height: H, layers, shapes: layers.reduce((n, l) => n + l.shapes, 0), background: bgIndex >= 0 && data.palette[bgIndex] ? toHex(data.palette[bgIndex]) : undefined };
}
const lightness = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };

/** Shrink an SVG with SVGO (the same optimiser as SVG Tools > Optimise). Keeps the viewBox so it still scales. */
export async function optimiseSvg(svg: string): Promise<string> {
  const { optimize } = await import('svgo/browser');
  return optimize(svg, { multipass: true, floatPrecision: 1, plugins: [{ name: 'preset-default', params: { overrides: { convertPathData: { floatPrecision: 1 } } } }] }).data;
}

/** A vector PDF of the traced layers, one page the size of the picture (in points, 1 px = 0.75 pt). */
export async function tracePdf(r: TraceResult, outW: number, outH: number): Promise<Uint8Array> {
  const { PDFDocument, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const w = Math.max(1, outW * 0.75), h = Math.max(1, outH * 0.75), k = w / r.width;
  const page = doc.addPage([w, h]);
  for (const l of r.layers) {
    const n = parseInt(l.color.slice(1), 16);
    page.drawSvgPath(l.d, { x: 0, y: h, scale: k, color: rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255), opacity: l.opacity });
  }
  doc.setProducer('Devvy Studio'); doc.setCreator('Devvy Studio');
  return doc.save();
}

/** Count the shapes in an SVG: each M command inside path data starts a sub-path. */
export const subpathCount = (svg: string) => [...svg.matchAll(/\sd="([^"]*)"/g)].reduce((n, m) => n + (m[1].match(/M/gi)?.length ?? 0), 0);
