/**
 * Design Studio scene model: a design is plain JSON (pages of elements) so it can be saved to IndexedDB,
 * written to a .devvy-design file, diffed for undo and rendered the same way on screen and in every export.
 * Every operation here is pure: it takes a design or page and returns a new one.
 */

export type GradientFill = { type: 'linear' | 'radial'; angle?: number; stops: { offset: number; color: string }[] };
export type Fill = string | GradientFill;
export interface Shadow { x: number; y: number; blur: number; color: string }
export interface Stroke { color: string; width: number; dash?: number }

export type ShapeKind =
  | 'rect' | 'ellipse' | 'triangle' | 'right-triangle' | 'diamond' | 'pentagon' | 'hexagon' | 'octagon'
  | 'star' | 'burst' | 'heart' | 'arrow' | 'chevron' | 'speech' | 'cross' | 'parallelogram' | 'ring' | 'blob' | 'arch' | 'wave';

interface Base {
  id: string;
  name?: string;
  x: number; y: number; w: number; h: number;
  /** Degrees, clockwise, about the centre. */
  rot: number;
  opacity?: number;
  locked?: boolean;
  hidden?: boolean;
  flipX?: boolean; flipY?: boolean;
  blend?: string;
  shadow?: Shadow;
  /** Elements with the same group id select and move together. */
  group?: string;
  /** Bulk create: the sheet column this text or image is filled from. Text also takes {{column}} tokens. */
  bind?: string;
  /** Background art: stretched to the new size by Magic resize. */
  role?: 'background';
}

export interface TextEl extends Base {
  type: 'text';
  text: string;
  font: string;
  size: number;
  weight: number;
  italic?: boolean;
  color: Fill;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  /** Em fraction, e.g. 0.05. */
  letterSpacing: number;
  upper?: boolean;
  underline?: boolean;
  outline?: Stroke;
  highlight?: string;
  /** -100 to 100: bends a single line round a circle (0 = straight). */
  curve?: number;
}
export interface ShapeEl extends Base { type: 'shape'; shape: ShapeKind; fill: Fill; stroke?: Stroke; radius?: number }
export interface LineEl extends Base {
  type: 'line';
  stroke: Stroke;
  start?: 'none' | 'arrow' | 'dot';
  end?: 'none' | 'arrow' | 'dot';
}
export interface IconEl extends Base { type: 'icon'; icon: string; nodes: IconNode[]; color: string; strokeWidth: number; fill?: boolean }
export type IconNode = [string, Record<string, string | number>];
export interface ImageEl extends Base {
  type: 'image';
  /** Asset id; empty for a frame waiting for a picture. */
  asset?: string;
  nw?: number; nh?: number;
  mask: ShapeKind;
  radius?: number;
  /** Crop: which part shows (0-100) and zoom (1 = fill). */
  posX: number; posY: number; zoom: number;
  stroke?: Stroke;
  /** The picture before filters, kept so a filter can be changed or undone. */
  original?: string;
  filter?: string;
}
export interface CodeEl extends Base { type: 'code'; kind: 'qr' | 'barcode'; value: string; color: string; bg: string; markup: string; vw: number; vh: number }
export interface TableEl extends Base { type: 'table'; rows: string[][]; header: boolean; font: string; size: number; color: string; headFill: string; headColor: string; lineColor: string; zebra?: string }
export interface ChartEl extends Base { type: 'chart'; chart: 'bar' | 'column' | 'line' | 'pie' | 'donut'; data: { label: string; value: number }[]; colors: string[]; font: string; color: string; showValues: boolean }

export type El = TextEl | ShapeEl | LineEl | IconEl | ImageEl | CodeEl | TableEl | ChartEl;
export type ElType = El['type'];

export interface Page { id: string; name?: string; bg: Fill; els: El[]; /** Seconds the page shows in a GIF or video. */ dur?: number }
export interface Asset { mime: string; data: string; w?: number; h?: number }
export interface Design {
  v: 1;
  id: string;
  name: string;
  w: number; h: number;
  /** The format it was made for (formats.ts), if any. */
  format?: string;
  pages: Page[];
  /** Pictures by id, as data: URLs, so a design file is complete on its own. */
  assets: Record<string, Asset>;
  /** Theme colours a template was built from; Apply brand maps them to the brand kit. */
  theme?: string[];
  updated?: number;
}

let counter = 0;
export const uid = (p = 'e'): string => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const newPage = (bg: Fill = '#ffffff'): Page => ({ id: uid('p'), bg, els: [] });
export function newDesign(w: number, h: number, name = 'Untitled design', format?: string): Design {
  return { v: 1, id: uid('d'), name, w, h, ...(format ? { format } : {}), pages: [newPage()], assets: {}, updated: Date.now() };
}

/* ---------- element defaults ---------- */

const base = (x: number, y: number, w: number, h: number): Omit<Base, 'id'> & { id: string } => ({ id: uid(), x, y, w, h, rot: 0 });
export const mkText = (text: string, x: number, y: number, w: number, size = 48, extra: Partial<TextEl> = {}): TextEl => ({
  ...base(x, y, w, Math.round(size * 1.25)), type: 'text', text, font: 'inter', size, weight: 400, color: '#111827',
  align: 'left', lineHeight: 1.2, letterSpacing: 0, ...extra,
});
export const mkShape = (shape: ShapeKind, x: number, y: number, w: number, h: number, fill: Fill = '#6366f1', extra: Partial<ShapeEl> = {}): ShapeEl => ({
  ...base(x, y, w, h), type: 'shape', shape, fill, ...extra,
});
export const mkLine = (x: number, y: number, w: number, color = '#111827', width = 4, extra: Partial<LineEl> = {}): LineEl => ({
  ...base(x, y - Math.max(width, 12) / 2, w, Math.max(width, 12)), type: 'line', stroke: { color, width }, start: 'none', end: 'none', ...extra,
});
export const mkIcon = (icon: string, nodes: IconNode[], x: number, y: number, s: number, color = '#111827', extra: Partial<IconEl> = {}): IconEl => ({
  ...base(x, y, s, s), type: 'icon', icon, nodes, color, strokeWidth: 2, ...extra,
});
export const mkImage = (x: number, y: number, w: number, h: number, extra: Partial<ImageEl> = {}): ImageEl => ({
  ...base(x, y, w, h), type: 'image', mask: 'rect', posX: 50, posY: 50, zoom: 1, ...extra,
});

/* ---------- lookups ---------- */

export const pageOf = (d: Design, pageId: string): Page | undefined => d.pages.find((p) => p.id === pageId);
/** The ids an id selects: itself, or its whole group. */
export function expandGroups(page: Page, ids: string[]): string[] {
  const groups = new Set(page.els.filter((e) => ids.includes(e.id) && e.group).map((e) => e.group));
  return page.els.filter((e) => ids.includes(e.id) || (e.group && groups.has(e.group))).map((e) => e.id);
}

/* ---------- page operations (pure) ---------- */

export function updatePage(d: Design, pageId: string, fn: (p: Page) => Page): Design {
  return { ...d, pages: d.pages.map((p) => (p.id === pageId ? fn(p) : p)) };
}
export const addEls = (p: Page, els: El[]): Page => ({ ...p, els: [...p.els, ...els] });
export function patchEls(p: Page, ids: string[], patch: Partial<El> | ((e: El) => Partial<El>)): Page {
  const set = new Set(ids);
  return { ...p, els: p.els.map((e) => (set.has(e.id) ? ({ ...e, ...(typeof patch === 'function' ? patch(e) : patch) } as El) : e)) };
}
export const removeEls = (p: Page, ids: string[]): Page => ({ ...p, els: p.els.filter((e) => !ids.includes(e.id)) });
export const moveEls = (p: Page, ids: string[], dx: number, dy: number): Page =>
  patchEls(p, ids, (e) => (e.locked ? {} : { x: e.x + dx, y: e.y + dy }));

/** Copies of elements, offset, with fresh ids; groups stay together but get a new group id. */
export function cloneEls(els: El[], dx = 20, dy = 20): El[] {
  const groups = new Map<string, string>();
  return els.map((e) => {
    const c = structuredCloneSafe(e);
    c.id = uid();
    c.x += dx; c.y += dy;
    if (e.group) { if (!groups.has(e.group)) groups.set(e.group, uid('g')); c.group = groups.get(e.group); }
    delete c.locked;
    return c;
  });
}
export const structuredCloneSafe = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function groupEls(p: Page, ids: string[]): Page {
  if (ids.length < 2) return p;
  const g = uid('g');
  // Grouped elements move next to each other in the stacking order, at the top-most member's place.
  const members = p.els.filter((e) => ids.includes(e.id)).map((e) => ({ ...e, group: g }));
  const last = Math.max(...ids.map((id) => p.els.findIndex((e) => e.id === id)));
  const rest = p.els.filter((e) => !ids.includes(e.id));
  const below = p.els.slice(0, last + 1).filter((e) => !ids.includes(e.id)).length;
  return { ...p, els: [...rest.slice(0, below), ...members, ...rest.slice(below)] };
}
export const ungroupEls = (p: Page, ids: string[]): Page => patchEls(p, ids, (e) => (e.group ? { group: undefined } : {}));

export type ZMove = 'front' | 'back' | 'forward' | 'backward';
export function reorder(p: Page, ids: string[], how: ZMove): Page {
  const sel = p.els.filter((e) => ids.includes(e.id));
  if (!sel.length) return p;
  const rest = p.els.filter((e) => !ids.includes(e.id));
  if (how === 'front') return { ...p, els: [...rest, ...sel] };
  if (how === 'back') return { ...p, els: [...sel, ...rest] };
  const idx = p.els.map((e, i) => (ids.includes(e.id) ? i : -1)).filter((i) => i >= 0);
  if (how === 'forward') {
    const top = Math.max(...idx);
    const next = p.els.slice(top + 1).find((e) => !ids.includes(e.id));
    if (!next) return p;
    const at = rest.indexOf(next) + 1;
    return { ...p, els: [...rest.slice(0, at), ...sel, ...rest.slice(at)] };
  }
  const bottom = Math.min(...idx);
  const prev = [...p.els.slice(0, bottom)].reverse().find((e) => !ids.includes(e.id));
  if (!prev) return p;
  const at = rest.indexOf(prev);
  return { ...p, els: [...rest.slice(0, at), ...sel, ...rest.slice(at)] };
}

/* ---------- geometry ---------- */

export interface Rect { x: number; y: number; w: number; h: number }
/** Axis-aligned bounds of an element after rotation. */
export function bounds(e: Pick<El, 'x' | 'y' | 'w' | 'h' | 'rot'>): Rect {
  if (!e.rot) return { x: e.x, y: e.y, w: e.w, h: e.h };
  const a = (e.rot * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const w = e.w * c + e.h * s, h = e.w * s + e.h * c;
  return { x: e.x + e.w / 2 - w / 2, y: e.y + e.h / 2 - h / 2, w, h };
}
export function unionRect(rs: Rect[]): Rect {
  if (!rs.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
}

export type Align = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
/** Align to the selection's bounds, or to the page when one element (or one group) is selected. */
export function alignEls(p: Page, ids: string[], how: Align, page: { w: number; h: number }): Page {
  const sel = p.els.filter((e) => ids.includes(e.id));
  if (!sel.length) return p;
  const groups = unitsOf(sel);
  const ref = groups.length < 2 ? { x: 0, y: 0, w: page.w, h: page.h } : unionRect(sel.map(bounds));
  let out = p;
  for (const unit of groups) {
    const b = unionRect(unit.map(bounds));
    const dx = how === 'left' ? ref.x - b.x : how === 'right' ? ref.x + ref.w - b.x - b.w : how === 'hcenter' ? ref.x + ref.w / 2 - b.x - b.w / 2 : 0;
    const dy = how === 'top' ? ref.y - b.y : how === 'bottom' ? ref.y + ref.h - b.y - b.h : how === 'vcenter' ? ref.y + ref.h / 2 - b.y - b.h / 2 : 0;
    out = moveEls(out, unit.map((e) => e.id), dx, dy);
  }
  return out;
}
/** Even gaps between three or more elements (groups count as one), left to right or top to bottom. */
export function distributeEls(p: Page, ids: string[], axis: 'h' | 'v'): Page {
  const units = unitsOf(p.els.filter((e) => ids.includes(e.id))).map((u) => ({ u, b: unionRect(u.map(bounds)) }));
  if (units.length < 3) return p;
  const k = axis === 'h' ? 'x' : 'y', s = axis === 'h' ? 'w' : 'h';
  units.sort((a, b) => a.b[k] - b.b[k]);
  const first = units[0].b, last = units[units.length - 1].b;
  const total = units.reduce((n, x) => n + x.b[s], 0);
  const gap = (last[k] + last[s] - first[k] - total) / (units.length - 1);
  let at = first[k] + first[s] + gap, out = p;
  for (const x of units.slice(1, -1)) {
    const d = at - x.b[k];
    out = moveEls(out, x.u.map((e) => e.id), axis === 'h' ? d : 0, axis === 'v' ? d : 0);
    at += x.b[s] + gap;
  }
  return out;
}
/** Selected elements as units: each group together, each loose element alone. */
function unitsOf(els: El[]): El[][] {
  const out: El[][] = [], byGroup = new Map<string, El[]>();
  for (const e of els) {
    if (!e.group) { out.push([e]); continue; }
    let g = byGroup.get(e.group);
    if (!g) { g = []; byGroup.set(e.group, g); out.push(g); }
    g.push(e);
  }
  return out;
}

/** Resize a set of elements from the bounds `from` to `to` (a group or multi-selection scaled together). */
export function scaleEls(p: Page, ids: string[], from: Rect, to: Rect): Page {
  const kx = from.w ? to.w / from.w : 1, ky = from.h ? to.h / from.h : 1;
  return patchEls(p, ids, (e) => {
    const patch: Partial<El> = { x: to.x + (e.x - from.x) * kx, y: to.y + (e.y - from.y) * ky, w: Math.max(1, e.w * kx), h: Math.max(1, e.h * ky) };
    if (e.type === 'text') (patch as Partial<TextEl>).size = Math.max(4, e.size * Math.min(kx, ky));
    return patch;
  });
}

/* ---------- snapping and smart guides ---------- */

export interface Guide { axis: 'x' | 'y'; at: number }
/**
 * Snap a moving box to the page edges and centre and to other elements' edges and centres.
 * Returns the correction to add and the guide lines to draw.
 */
export function snapRect(r: Rect, others: Rect[], page: { w: number; h: number }, tol: number): { dx: number; dy: number; guides: Guide[] } {
  const xs = [0, page.w / 2, page.w], ys = [0, page.h / 2, page.h];
  for (const o of others) { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); }
  const best = (mine: number[], targets: number[]) => {
    let d = Infinity, at = 0;
    for (const m of mine) for (const t of targets) if (Math.abs(t - m) < Math.abs(d)) { d = t - m; at = t; }
    return Math.abs(d) <= tol ? { d, at } : null;
  };
  const bx = best([r.x, r.x + r.w / 2, r.x + r.w], xs), by = best([r.y, r.y + r.h / 2, r.y + r.h], ys);
  const guides: Guide[] = [];
  if (bx) guides.push({ axis: 'x', at: bx.at });
  if (by) guides.push({ axis: 'y', at: by.at });
  return { dx: bx?.d ?? 0, dy: by?.d ?? 0, guides };
}

/* ---------- pages ---------- */

export function duplicatePage(d: Design, pageId: string): Design {
  const i = d.pages.findIndex((p) => p.id === pageId);
  if (i < 0) return d;
  const src = d.pages[i];
  const copy: Page = { ...structuredCloneSafe(src), id: uid('p'), els: cloneEls(src.els, 0, 0) };
  return { ...d, pages: [...d.pages.slice(0, i + 1), copy, ...d.pages.slice(i + 1)] };
}
export function addPage(d: Design, after?: string): Design {
  const i = after ? d.pages.findIndex((p) => p.id === after) : d.pages.length - 1;
  const bg = d.pages[i]?.bg ?? '#ffffff';
  return { ...d, pages: [...d.pages.slice(0, i + 1), newPage(bg), ...d.pages.slice(i + 1)] };
}
export function deletePage(d: Design, pageId: string): Design {
  if (d.pages.length < 2) return d;
  return { ...d, pages: d.pages.filter((p) => p.id !== pageId) };
}
export function movePage(d: Design, pageId: string, by: number): Design {
  const i = d.pages.findIndex((p) => p.id === pageId), j = i + by;
  if (i < 0 || j < 0 || j >= d.pages.length) return d;
  const pages = [...d.pages];
  [pages[i], pages[j]] = [pages[j], pages[i]];
  return { ...d, pages };
}

/** Assets no page uses any more (after deleting an image), dropped so saved files stay small. */
export function pruneAssets(d: Design): Design {
  const used = new Set<string>();
  for (const p of d.pages) for (const e of p.els) if (e.type === 'image') { if (e.asset) used.add(e.asset); if (e.original) used.add(e.original); }
  const keep = Object.fromEntries(Object.entries(d.assets).filter(([k]) => used.has(k)));
  return Object.keys(keep).length === Object.keys(d.assets).length ? d : { ...d, assets: keep };
}

/* ---------- undo / redo ---------- */

export interface History { past: Design[]; present: Design; future: Design[] }
export const LIMIT = 100;
export const history = (d: Design): History => ({ past: [], present: d, future: [] });
/** Record a change. `merge` replaces the present without a new undo step (a drag in progress). */
export function commit(h: History, next: Design, merge = false): History {
  if (next === h.present) return h;
  if (merge) return { ...h, present: next };
  return { past: [...h.past, h.present].slice(-LIMIT), present: next, future: [] };
}
export const undo = (h: History): History =>
  h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h;
export const redo = (h: History): History =>
  h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h;

/* ---------- validation of files ---------- */

const TYPES: ElType[] = ['text', 'shape', 'line', 'icon', 'image', 'code', 'table', 'chart'];
/** Check a design read from a file or storage. Throws a plain message when it is not one. */
export function parseDesign(raw: unknown): Design {
  const d = raw as Design;
  if (!d || typeof d !== 'object' || d.v !== 1 || !Array.isArray(d.pages) || !(d.w > 0) || !(d.h > 0)) throw new Error('This is not a Devvy design file.');
  for (const p of d.pages) {
    if (!p || !Array.isArray(p.els)) throw new Error('This design file is damaged: a page has no elements list.');
    for (const e of p.els) if (!TYPES.includes(e?.type) || typeof e.x !== 'number' || typeof e.w !== 'number') throw new Error('This design file is damaged: an element is not valid.');
  }
  return { ...d, assets: d.assets ?? {}, id: d.id || uid('d'), name: d.name || 'Untitled design' };
}
