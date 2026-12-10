/**
 * Signing in PDF Studio: the saved signatures and initials, smooth pen strokes, the maths that puts a
 * turned picture on a page, and the copies made by "Initial every page". Plain functions, no React,
 * so each piece is unit-tested (signatures.test.ts).
 */
import type { Annot, PageState, Rect } from './_studioSave';
import { normRect, visibleRect } from './_studioSave';

export type SigKind = 'signature' | 'initials';
export interface SavedSig { id: string; kind: SigKind; src: string; w: number; h: number }

const LIB_KEY = 'devvy:sign:library';
const REMEMBER_KEY = 'devvy:sign:remember';
/** Where PDF Studio kept its one signature before there was a library (always remembered then). */
const OLD_KEY = 'devvy:pdf-studio:signature';

function store(): Storage | null { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } }

/** Whether the person chose to keep signatures on this device. Off until they turn it on. */
export function remembers(): boolean {
  const s = store();
  if (!s) return false;
  if (s.getItem(REMEMBER_KEY) === null && s.getItem(OLD_KEY)) return true; // they were kept before the choice existed
  return s.getItem(REMEMBER_KEY) === '1';
}

/** The signatures kept on this device, newest first. Empty unless remembering is on. */
export function loadLibrary(): SavedSig[] {
  const s = store();
  if (!s || !remembers()) return [];
  try {
    const list = JSON.parse(s.getItem(LIB_KEY) ?? 'null');
    if (Array.isArray(list)) return list.filter((x) => x && typeof x.src === 'string' && x.src.startsWith('data:image/'));
    const old = JSON.parse(s.getItem(OLD_KEY) ?? 'null');
    if (old?.src) return [{ id: 'saved', kind: 'signature', src: old.src, w: old.w, h: old.h }];
  } catch { /* unreadable: start empty */ }
  return [];
}

/**
 * Keep the list on this device when `remember` is on; with it off, delete what was kept. Returns false
 * when the browser refused to store it (too large), so the screen can say so.
 */
export function saveLibrary(list: SavedSig[], remember: boolean): boolean {
  const s = store();
  if (!s) return false;
  s.removeItem(OLD_KEY);
  if (!remember) { s.setItem(REMEMBER_KEY, '0'); s.removeItem(LIB_KEY); return true; }
  s.setItem(REMEMBER_KEY, '1');
  try { s.setItem(LIB_KEY, JSON.stringify(list.slice(0, 12))); return true; } catch { return false; }
}

/** Add a new signature at the front, replacing one with the same picture; at most `max` of each kind. */
export function addToLibrary(list: SavedSig[], sig: SavedSig, max = 6): SavedSig[] {
  const rest = list.filter((s) => s.src !== sig.src);
  const same = rest.filter((s) => s.kind === sig.kind).slice(0, max - 1).map((s) => s.id);
  return [sig, ...rest.filter((s) => s.kind !== sig.kind || same.includes(s.id))];
}

export interface Pt { x: number; y: number; p?: number }
/**
 * A pen stroke as smooth curve segments: quadratic Béziers through the midpoints of the sampled points,
 * with each sample as the control point. The curve passes through the first and last point, and the
 * width follows the pen pressure where there is one.
 */
export function smoothStroke(points: Pt[], base: number): { from: Pt; ctrl: Pt; to: Pt; width: number }[] {
  if (points.length < 2) return [];
  const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: ((a.p ?? 0.5) + (b.p ?? 0.5)) / 2 });
  const width = (p?: number) => base * (0.55 + 0.9 * Math.min(1, Math.max(0, p ?? 0.5)));
  if (points.length === 2) return [{ from: points[0], ctrl: mid(points[0], points[1]), to: points[1], width: width(points[1].p) }];
  const out: { from: Pt; ctrl: Pt; to: Pt; width: number }[] = [];
  let from = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const to = i === points.length - 2 ? points[points.length - 1] : mid(points[i], points[i + 1]);
    out.push({ from, ctrl: points[i], to, width: width(points[i].p) });
    from = to;
  }
  return out;
}

/** Turns are kept between -180 and 180 degrees. */
export const normAngle = (deg: number) => { const a = ((deg % 360) + 360) % 360; return Math.round((a > 180 ? a - 360 : a) * 10) / 10; };

/**
 * Where pdf-lib must draw a picture so that it fills `r` (top-left origin, y down, as the studio stores
 * it) turned `rot` degrees clockwise about its centre, on a page `pageH` points tall as displayed.
 * pdf-lib turns a picture anticlockwise about its lower left corner, in y-up coordinates.
 */
export function rotatedPlacement(r: Rect, rot: number, pageH: number): { x: number; y: number; w: number; h: number; angle: number } {
  const n = normRect(r);
  const cx = n.x + n.w / 2, cy = pageH - (n.y + n.h / 2);
  const angle = -normAngle(rot || 0);
  const t = (angle * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const dx = -n.w / 2, dy = -n.h / 2;
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c, w: n.w, h: n.h, angle };
}

/** The four corners of a turned rectangle, top-left origin (for hit boxes and checks). */
export function rotatedCorners(r: Rect, rot: number): { x: number; y: number }[] {
  const n = normRect(r);
  const cx = n.x + n.w / 2, cy = n.y + n.h / 2, t = (normAngle(rot) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => { const dx = (sx * n.w) / 2, dy = (sy * n.h) / 2; return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c }; });
}

/** The angle, in degrees clockwise from straight up, of a point seen from the centre of a rectangle: what a rotate handle above it sets. */
export function handleAngle(r: Rect, p: { x: number; y: number }, snap = 0): number {
  const n = normRect(r);
  const a = (Math.atan2(p.x - (n.x + n.w / 2), -(p.y - (n.y + n.h / 2))) * 180) / Math.PI;
  return normAngle(snap ? Math.round(a / snap) * snap : a);
}

type ImageAnnot = Extract<Annot, { type: 'image' }>;
/**
 * Copies of a placed signature or initials for every other page, at the same place measured from the
 * visible top-left corner of each page and at the same size; moved inside pages that are smaller.
 */
export function copyToPages(a: ImageAnnot, pages: PageState[], sizes: { w: number; h: number }[], newId: () => string): ImageAnnot[] {
  const from = pages.find((p) => p.id === a.page);
  if (!from) return [];
  const fv = visibleRect(from, sizes[from.src]);
  const n = normRect(a);
  const rx = n.x - fv.x, ry = n.y - fv.y;
  return pages.filter((p) => p.id !== a.page).map((p) => {
    const v = visibleRect(p, sizes[p.src]);
    const x = v.x + Math.min(Math.max(0, rx), Math.max(0, v.w - n.w)), y = v.y + Math.min(Math.max(0, ry), Math.max(0, v.h - n.h));
    return { ...a, id: newId(), page: p.id, x, y, w: n.w, h: n.h };
  });
}

/** Today's date in a few common layouts, for the Date field. */
export const DATE_FORMATS = [
  { value: 'iso', label: '2026-03-14' }, { value: 'dmy', label: '14/03/2026' }, { value: 'mdy', label: '03/14/2026' }, { value: 'long', label: '14 March 2026' }, { value: 'us-long', label: 'March 14, 2026' },
];
export function formatDate(d: Date, format: string): string {
  const dd = String(d.getDate()).padStart(2, '0'), mm = String(d.getMonth() + 1).padStart(2, '0'), y = d.getFullYear();
  const month = d.toLocaleString('en-GB', { month: 'long' });
  switch (format) {
    case 'dmy': return `${dd}/${mm}/${y}`;
    case 'mdy': return `${mm}/${dd}/${y}`;
    case 'long': return `${d.getDate()} ${month} ${y}`;
    case 'us-long': return `${month} ${d.getDate()}, ${y}`;
    default: return `${y}-${mm}-${dd}`;
  }
}

/** Fonts for a typed signature: OFL fonts in public/fonts/signature, fetched only when the Type tab is opened. */
export const SIGNATURE_FONTS = [
  { id: 'dancing-script', family: 'Devvy Dancing Script', label: 'Dancing Script' },
  { id: 'great-vibes', family: 'Devvy Great Vibes', label: 'Great Vibes' },
  { id: 'sacramento', family: 'Devvy Sacramento', label: 'Sacramento' },
  { id: 'caveat', family: 'Devvy Caveat', label: 'Caveat' },
];
let fontsLoading: Promise<boolean> | null = null;
/** Load the signature fonts once. False when they could not be loaded (the system's cursive font is used). */
export function loadSignatureFonts(): Promise<boolean> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  const base = `${(import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/')}fonts/signature/`;
  fontsLoading ??= Promise.all(SIGNATURE_FONTS.map(async (f) => {
    const face = new FontFace(f.family, `url(${base}${f.id}.woff2) format("woff2")`);
    await face.load();
    document.fonts.add(face);
  })).then(() => true, () => { fontsLoading = null; return false; });
  return fontsLoading;
}
