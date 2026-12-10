/**
 * XPS and OpenXPS (.xps, .oxps) on this device: the fixed pages are read into a list of drawing operations
 * (paths, glyph runs with their embedded fonts, pictures, clips, transforms and opacity) and written as a
 * vector PDF with pdf-lib, with real, selectable text, or as SVG. Plain code; pdf-lib and fontkit load on use.
 *
 * Supported: Canvas, Path (abbreviated and full geometry, resource references), Glyphs with obfuscated or
 * plain TrueType fonts, solid colour brushes, image brushes (PNG and JPEG), clips, render transforms and
 * opacity. Gradients are filled with their middle colour; visual brushes, TIFF and HD Photo pictures are left
 * out and counted in the result.
 */

export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** a·b: apply b first, then a (both are XAML row-vector matrices: x' = m11·x + m21·y + offsetX). */
export const mul = (inner: Matrix, outer: Matrix): Matrix => [
  inner[0] * outer[0] + inner[1] * outer[2], inner[0] * outer[1] + inner[1] * outer[3],
  inner[2] * outer[0] + inner[3] * outer[2], inner[2] * outer[1] + inner[3] * outer[3],
  inner[4] * outer[0] + inner[5] * outer[2] + outer[4], inner[4] * outer[1] + inner[5] * outer[3] + outer[5],
];
export function invert(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return IDENTITY;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}

export interface Rgba { r: number; g: number; b: number; a: number }
export type Seg = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];
export interface Shape { segs: Seg[]; evenOdd: boolean }
export interface Clip { shape: Shape; m: Matrix }

export type Op =
  | { kind: 'path'; shape: Shape; m: Matrix; clips: Clip[]; opacity: number; fill: Rgba | null; stroke: Rgba | null; width: number }
  | { kind: 'image'; part: string; m: Matrix; clips: Clip[]; opacity: number; rect: [number, number, number, number]; shape: Shape }
  | { kind: 'text'; text: string; x: number; y: number; size: number; font: string; xs: number[] | null; m: Matrix; clips: Clip[]; opacity: number; fill: Rgba; bold: boolean; italic: boolean };

export interface XpsPage { width: number; height: number; ops: Op[] }
export interface XpsDoc { pages: XpsPage[]; part(name: string): Promise<Uint8Array | null>; skipped: { gradients: number; images: number; visual: number }; oxps: boolean }

// ---------------------------------------------------------------- numbers, colours, paths

const nums = (s: string) => (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);

export function parseColor(s: string | null | undefined): Rgba | null {
  if (!s) return null;
  const v = s.trim();
  let m = /^#([0-9a-f]{8})$/i.exec(v);
  if (m) { const n = parseInt(m[1], 16); return { a: ((n >>> 24) & 255) / 255, r: (n >>> 16) & 255, g: (n >>> 8) & 255, b: n & 255 }; }
  m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) { const n = parseInt(m[1], 16); return { a: 1, r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; }
  m = /^sc#\s*(.*)$/i.exec(v);
  if (m) {
    const p = nums(m[1]);
    const lin = (c: number) => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
    if (p.length === 4) return { a: p[0], r: lin(p[1]), g: lin(p[2]), b: lin(p[3]) };
    if (p.length === 3) return { a: 1, r: lin(p[0]), g: lin(p[1]), b: lin(p[2]) };
  }
  return null;
}

/** An SVG-style elliptical arc as cubic Béziers (absolute points). */
function arcToCubics(x1: number, y1: number, rx: number, ry: number, angle: number, large: boolean, sweep: boolean, x2: number, y2: number): Seg[] {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [['L', x2, y2]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (angle * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const sign = large === sweep ? -1 : 1;
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const co = sign * Math.sqrt(Math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp)));
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)));
  const step = dt / n, k = (4 / 3) * Math.tan(step / 4);
  const out: Seg[] = [];
  const pt = (t: number): [number, number] => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const der = (t: number): [number, number] => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  for (let i = 0; i < n; i++) {
    const a = t1 + i * step, b = a + step;
    const [ax, ay] = pt(a), [bx, by] = pt(b), [dax, day] = der(a), [dbx, dby] = der(b);
    out.push(['C', ax + k * dax, ay + k * day, bx - k * dbx, by - k * dby, bx, by]);
  }
  return out;
}

/** The XAML abbreviated geometry syntax (the SVG path letters plus F0/F1 for the fill rule) as absolute segments. */
export function parsePathData(d: string): Shape {
  const toks = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const segs: Seg[] = [];
  let evenOdd = true;
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lcx = 0, lcy = 0, lqx = 0, lqy = 0, prev = '';
  const num = () => Number(toks[i++]);
  const more = () => i < toks.length && !/^[a-zA-Z]$/.test(toks[i]);
  while (i < toks.length) {
    if (/^[a-zA-Z]$/.test(toks[i])) cmd = toks[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase() && cmd !== 'F' && cmd !== 'f';
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (C) {
      case 'F': evenOdd = num() === 0; cmd = ''; break;
      case 'M': x = ox + num(); y = oy + num(); sx = x; sy = y; segs.push(['M', x, y]); cmd = rel ? 'l' : 'L'; break;
      case 'L': x = ox + num(); y = oy + num(); segs.push(['L', x, y]); break;
      case 'H': x = ox + num(); segs.push(['L', x, y]); break;
      case 'V': y = oy + num(); segs.push(['L', x, y]); break;
      case 'C': { const a = [ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()]; segs.push(['C', a[0], a[1], a[2], a[3], a[4], a[5]]); lcx = a[2]; lcy = a[3]; x = a[4]; y = a[5]; break; }
      case 'S': { const c1x = /[CS]/.test(prev) ? 2 * x - lcx : x, c1y = /[CS]/.test(prev) ? 2 * y - lcy : y; const a = [ox + num(), oy + num(), ox + num(), oy + num()]; segs.push(['C', c1x, c1y, a[0], a[1], a[2], a[3]]); lcx = a[0]; lcy = a[1]; x = a[2]; y = a[3]; break; }
      case 'Q': { const qx = ox + num(), qy = oy + num(), ex = ox + num(), ey = oy + num(); segs.push(['C', x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey]); lqx = qx; lqy = qy; x = ex; y = ey; break; }
      case 'T': { const qx = /[QT]/.test(prev) ? 2 * x - lqx : x, qy = /[QT]/.test(prev) ? 2 * y - lqy : y; const ex = ox + num(), ey = oy + num(); segs.push(['C', x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey]); lqx = qx; lqy = qy; x = ex; y = ey; break; }
      case 'A': { const rx = num(), ry = num(), rot = num(), large = num() !== 0, sweep = num() !== 0, ex = ox + num(), ey = oy + num(); segs.push(...arcToCubics(x, y, rx, ry, rot, large, sweep, ex, ey)); x = ex; y = ey; break; }
      case 'Z': segs.push(['Z']); x = sx; y = sy; cmd = ''; break;
      default: i++; cmd = '';
    }
    prev = C;
    if (C !== 'Z' && C !== 'F' && !more() && i < toks.length && !/^[a-zA-Z]$/.test(toks[i])) i++;
  }
  return { segs, evenOdd };
}

export function shapeToSvg(s: Shape): string {
  const f = (n: number) => String(Math.round(n * 1000) / 1000);
  return s.segs.map((g) => (g[0] === 'Z' ? 'Z' : `${g[0]}${g.slice(1).map((n) => f(n as number)).join(' ')}`)).join('');
}

const rectShape = (x: number, y: number, w: number, h: number): Shape => ({ evenOdd: false, segs: [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']] });

// ---------------------------------------------------------------- the package

/** Fonts in XPS may be obfuscated: the first 32 bytes are XORed with the GUID in the file name, read backwards. */
export function deobfuscateFont(bytes: Uint8Array, partName: string): Uint8Array {
  const guid = /([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})/i.exec(partName.split('/').pop() ?? '');
  if (!guid) return bytes;
  const hex = guid.slice(1).join('');
  const key = Array.from({ length: 16 }, (_, i) => parseInt(hex.substr(30 - 2 * i, 2), 16));
  const out = new Uint8Array(bytes);
  for (let i = 0; i < 32 && i < out.length; i++) out[i] ^= key[i % 16];
  return out;
}

const resolvePart = (base: string, ref: string) => {
  if (ref.startsWith('/')) return ref.slice(1);
  const dir = base.split('/').slice(0, -1);
  for (const p of ref.split('/')) { if (p === '..') dir.pop(); else if (p && p !== '.') dir.push(p); }
  return dir.join('/');
};

/** Open an .xps or .oxps file and read every page into drawing operations. */
export async function readXps(src: Blob | Uint8Array): Promise<XpsDoc> {
  const bytes = ArrayBuffer.isView(src) ? new Uint8Array(src.buffer, src.byteOffset, src.byteLength) : new Uint8Array(await (src as Blob).arrayBuffer());
  const JSZip = (await import('jszip')).default;
  let zip: import('jszip');
  try { zip = await JSZip.loadAsync(bytes); } catch { throw new Error('This file could not be opened as an XPS document: it is not a zip package.'); }
  const names = Object.keys(zip.files);
  const lower = new Map(names.map((n) => [decodeURIComponent(n).toLowerCase(), n]));
  const cache = new Map<string, Uint8Array | null>();
  const part = async (name: string): Promise<Uint8Array | null> => {
    const key = decodeURIComponent(name.replace(/^\//, '')).toLowerCase();
    if (cache.has(key)) return cache.get(key)!;
    let data: Uint8Array | null = null;
    const hit = lower.get(key);
    if (hit && !zip.files[hit].dir) data = await zip.file(hit)!.async('uint8array');
    else {
      // Large parts may be split into interleaved pieces: name/[0].piece, name/[1].piece, …, name/[n].last.piece.
      const pieces = [...lower.keys()].filter((k) => k.startsWith(`${key}/[`)).sort((a, b) => Number(/\[(\d+)\]/.exec(a)![1]) - Number(/\[(\d+)\]/.exec(b)![1]));
      if (pieces.length) {
        const chunks = await Promise.all(pieces.map((k) => zip.file(lower.get(k)!)!.async('uint8array')));
        data = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
        let o = 0; for (const c of chunks) { data.set(c, o); o += c.length; }
      }
    }
    cache.set(key, data);
    return data;
  };
  const text = async (name: string) => { const b = await part(name); return b ? new TextDecoder().decode(b) : null; };
  const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');

  // The page list: _rels/.rels → FixedDocumentSequence → FixedDocument(s) → PageContent.
  let pagesList: { path: string; w: number; h: number }[] = [];
  const rels = await text('_rels/.rels');
  const seqPath = rels ? Array.from(xml(rels).getElementsByTagName('Relationship')).find((r) => /fixedrepresentation$/i.test(r.getAttribute('Type') ?? ''))?.getAttribute('Target') : null;
  const seq = seqPath ? await text(seqPath) : null;
  const oxps = /openxps|oxps/i.test(rels ?? '') || /schemas\.openxps\.org/i.test(seq ?? '');
  if (seq && seqPath) {
    for (const ref of Array.from(xml(seq).getElementsByTagName('DocumentReference'))) {
      const docPath = resolvePart(seqPath.replace(/^\//, ''), ref.getAttribute('Source') ?? '');
      const doc = await text(docPath);
      if (!doc) continue;
      for (const pc of Array.from(xml(doc).getElementsByTagName('PageContent'))) {
        pagesList.push({ path: resolvePart(docPath, pc.getAttribute('Source') ?? ''), w: Number(pc.getAttribute('Width')) || 0, h: Number(pc.getAttribute('Height')) || 0 });
      }
    }
  }
  if (!pagesList.length) {
    pagesList = names.filter((n) => /\.fpage$/i.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((path) => ({ path, w: 0, h: 0 }));
  }
  if (!pagesList.length) throw new Error('This file has no XPS pages. It may be a different kind of zip file.');

  const skipped = { gradients: 0, images: 0, visual: 0 };
  const pages: XpsPage[] = [];
  for (const pl of pagesList) {
    const src2 = await text(pl.path);
    if (!src2) continue;
    const doc = xml(src2);
    const root = doc.documentElement;
    const page: XpsPage = { width: Number(root.getAttribute('Width')) || pl.w || 816, height: Number(root.getAttribute('Height')) || pl.h || 1056, ops: [] };
    const resources = new Map<string, Element>();
    for (const el of Array.from(doc.getElementsByTagName('*'))) {
      const k = el.getAttribute('x:Key') ?? el.getAttributeNS('http://schemas.microsoft.com/xps/2005/06/resourcedictionary-key', 'Key');
      if (k) resources.set(k, el);
    }
    for (const rd of Array.from(doc.getElementsByTagName('ResourceDictionary'))) {
      const s = rd.getAttribute('Source');
      if (!s) continue;
      const ext = await text(resolvePart(pl.path, s));
      if (ext) for (const el of Array.from(xml(ext).getElementsByTagName('*'))) { const k = el.getAttribute('x:Key'); if (k) resources.set(k, el); }
    }
    const lookup = (v: string | null): Element | null => { const m = /^\{StaticResource\s+([^}\s]+)\s*\}$/.exec(v ?? ''); return m ? resources.get(m[1]) ?? null : null; };
    const child = (el: Element, name: string) => Array.from(el.children).find((c) => c.localName === name) ?? null;
    const matrixOf = (el: Element, prop: string): Matrix | null => {
      const a = el.getAttribute(prop);
      if (a) { const res = lookup(a); const v = res ? res.getAttribute('Matrix') : a; const n = nums(v ?? ''); return n.length === 6 ? (n as Matrix) : null; }
      const c = child(el, `${el.localName}.${prop}`);
      const mt = c ? Array.from(c.getElementsByTagName('*')).find((x) => x.localName === 'MatrixTransform') : null;
      const n = nums(mt?.getAttribute('Matrix') ?? '');
      return n.length === 6 ? (n as Matrix) : null;
    };
    const geometryOf = (el: Element | null, attr: string | null): Shape | null => {
      if (attr) { const res = lookup(attr); if (res) return geometryOf(res, null); return parsePathData(attr); }
      if (!el) return null;
      if (el.localName === 'PathGeometry') {
        const figures = el.getAttribute('Figures');
        let shape: Shape = figures ? parsePathData(figures) : { segs: [], evenOdd: true };
        shape.evenOdd = (el.getAttribute('FillRule') ?? 'EvenOdd') !== 'NonZero';
        for (const fig of Array.from(el.children).filter((c) => c.localName === 'PathFigure')) {
          const [sx, sy] = nums(fig.getAttribute('StartPoint') ?? '0,0');
          let d = `M${sx},${sy}`;
          for (const sg of Array.from(fig.children)) {
            const pts = sg.getAttribute('Points') ?? '';
            if (sg.localName === 'PolyLineSegment') d += ` L${pts}`;
            else if (sg.localName === 'PolyBezierSegment') d += ` C${pts}`;
            else if (sg.localName === 'PolyQuadraticBezierSegment') d += ` Q${pts}`;
            else if (sg.localName === 'ArcSegment') { const [rx, ry] = nums(sg.getAttribute('Size') ?? '0,0'); d += ` A${rx},${ry} ${sg.getAttribute('RotationAngle') ?? 0} ${sg.getAttribute('IsLargeArc') === 'true' ? 1 : 0} ${sg.getAttribute('SweepDirection') === 'Clockwise' ? 1 : 0} ${sg.getAttribute('Point')}`; }
          }
          if (fig.getAttribute('IsClosed') === 'true') d += ' Z';
          shape = { segs: [...shape.segs, ...parsePathData(d).segs], evenOdd: shape.evenOdd };
        }
        const t = matrixOf(el, 'Transform');
        if (t) shape = { evenOdd: shape.evenOdd, segs: shape.segs.map((s) => transformSeg(s, t)) };
        return shape;
      }
      return null;
    };
    type Brush = { color: Rgba } | { image: string; viewbox: number[]; viewport: number[]; m: Matrix | null; opacity: number } | null;
    const brushOf = (el: Element, prop: string): Brush => {
      const a = el.getAttribute(prop);
      let b: Element | null = null;
      if (a) { const res = lookup(a); if (!res) { const c = parseColor(a); return c ? { color: c } : null; } b = res; }
      else { const c = child(el, `${el.localName}.${prop}`); b = c?.firstElementChild ?? null; }
      if (!b) return null;
      const op = Number(b.getAttribute('Opacity') ?? 1);
      if (b.localName === 'SolidColorBrush') { const c = parseColor(b.getAttribute('Color')); return c ? { color: { ...c, a: c.a * op } } : null; }
      if (b.localName === 'ImageBrush') {
        const img = b.getAttribute('ImageSource') ?? '';
        if (!/\.(png|jpe?g)$/i.test(img.replace(/\{.*$/, ''))) { skipped.images++; return null; }
        return { image: resolvePart(pl.path, img), viewbox: nums(b.getAttribute('Viewbox') ?? ''), viewport: nums(b.getAttribute('Viewport') ?? ''), m: matrixOf(b, 'Transform'), opacity: op };
      }
      if (/GradientBrush$/.test(b.localName)) {
        skipped.gradients++;
        const stops = Array.from(b.getElementsByTagName('*')).filter((s) => s.localName === 'GradientStop').map((s) => parseColor(s.getAttribute('Color'))).filter(Boolean) as Rgba[];
        const mid = stops[Math.floor(stops.length / 2)];
        return mid ? { color: { ...mid, a: mid.a * op } } : null;
      }
      if (b.localName === 'VisualBrush') skipped.visual++;
      return null;
    };

    const walk = (el: Element, m: Matrix, clips: Clip[], opacity: number) => {
      const local = matrixOf(el, 'RenderTransform');
      const cm = local ? mul(local, m) : m;
      const clipShape = geometryOf(child(el, `${el.localName}.Clip`)?.firstElementChild ?? null, el.getAttribute('Clip'));
      const cl = clipShape ? [...clips, { shape: clipShape, m: cm }] : clips;
      const op = opacity * Number(el.getAttribute('Opacity') ?? 1);
      if (el.localName === 'Canvas') { for (const c of Array.from(el.children)) if (!/\./.test(c.localName)) walk(c, cm, cl, op); return; }
      if (el.localName === 'Path') {
        const shape = geometryOf(child(el, 'Path.Data')?.firstElementChild ?? null, el.getAttribute('Data'));
        if (!shape || !shape.segs.length) return;
        const fill = brushOf(el, 'Fill');
        const stroke = brushOf(el, 'Stroke');
        if (fill && 'image' in fill) {
          const vp = fill.viewport.length === 4 ? fill.viewport : [0, 0, 1, 1];
          page.ops.push({ kind: 'image', part: fill.image, m: fill.m ? mul(fill.m, cm) : cm, clips: [...cl, { shape, m: cm }], opacity: op * fill.opacity, rect: [vp[0], vp[1], vp[2], vp[3]], shape });
        }
        const sw = Number(el.getAttribute('StrokeThickness') ?? 1);
        const f = fill && 'color' in fill ? fill.color : null;
        const s = stroke && 'color' in stroke ? stroke.color : null;
        if (f || s) page.ops.push({ kind: 'path', shape, m: cm, clips: cl, opacity: op, fill: f, stroke: s, width: sw });
        return;
      }
      if (el.localName === 'Glyphs') {
        const str = (el.getAttribute('UnicodeString') ?? '').replace(/^\{\}/, '');
        if (!str.trim()) return;
        const fill = brushOf(el, 'Fill');
        const color = fill && 'color' in fill ? fill.color : { r: 0, g: 0, b: 0, a: 1 };
        const size = Number(el.getAttribute('FontRenderingEmSize') ?? 12);
        const x = Number(el.getAttribute('OriginX') ?? 0), y = Number(el.getAttribute('OriginY') ?? 0);
        const idx = el.getAttribute('Indices');
        let xs: number[] | null = null;
        if (idx && !/[()]/.test(idx)) {
          // Each entry is glyphIndex,advance (in hundredths of the em size); a missing advance keeps the font's own.
          const entries = idx.split(';');
          if (entries.length >= [...str].length - 1) {
            xs = [];
            let cx = x;
            const chars = [...str];
            for (let i = 0; i < chars.length; i++) {
              xs.push(cx);
              const adv = entries[i]?.split(',')[1];
              if (adv === undefined || adv === '') { xs = null; break; }
              cx += (Number(adv) / 100) * size;
            }
          }
        }
        const sim = el.getAttribute('StyleSimulations') ?? '';
        page.ops.push({ kind: 'text', text: str, x, y, size, font: resolvePart(pl.path, el.getAttribute('FontUri') ?? ''), xs, m: cm, clips: cl, opacity: op, fill: color, bold: /Bold/.test(sim), italic: /Italic/.test(sim) });
      }
    };
    for (const c of Array.from(root.children)) if (!/\./.test(c.localName)) walk(c, IDENTITY, [], 1);
    pages.push(page);
  }
  return { pages, part, skipped, oxps };
}

function transformSeg(s: Seg, m: Matrix): Seg {
  const p = (x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  if (s[0] === 'Z') return s;
  if (s[0] === 'C') return ['C', ...p(s[1], s[2]), ...p(s[3], s[4]), ...p(s[5], s[6])];
  return [s[0], ...p(s[1], s[2])] as Seg;
}

// ---------------------------------------------------------------- SVG

const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const rgb = (c: Rgba) => `rgb(${c.r},${c.g},${c.b})`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const mat = (m: Matrix) => `matrix(${m.map((n) => Math.round(n * 10000) / 10000).join(' ')})`;

/** One page as a standalone SVG: fonts and pictures are embedded as data URLs. */
export async function pageSvg(doc: XpsDoc, page: XpsPage): Promise<string> {
  const defs: string[] = [];
  const fonts = new Map<string, string>();
  let clipN = 0;
  const body: string[] = [];
  for (const op of page.ops) {
    let open = '';
    let close = '';
    for (const c of op.clips) {
      const id = `c${++clipN}`;
      defs.push(`<clipPath id="${id}" clipPathUnits="userSpaceOnUse"><path transform="${mat(c.m)}" d="${shapeToSvg(c.shape)}" clip-rule="${c.shape.evenOdd ? 'evenodd' : 'nonzero'}"/></clipPath>`);
      open += `<g clip-path="url(#${id})">`;
      close = `</g>${close}`;
    }
    const alpha = op.opacity < 1 ? ` opacity="${op.opacity}"` : '';
    if (op.kind === 'path') {
      body.push(`${open}<path transform="${mat(op.m)}" d="${shapeToSvg(op.shape)}" fill="${op.fill ? rgb(op.fill) : 'none'}"${op.fill && op.fill.a < 1 ? ` fill-opacity="${op.fill.a}"` : ''} fill-rule="${op.shape.evenOdd ? 'evenodd' : 'nonzero'}"${op.stroke ? ` stroke="${rgb(op.stroke)}" stroke-width="${op.width}"${op.stroke.a < 1 ? ` stroke-opacity="${op.stroke.a}"` : ''}` : ''}${alpha}/>${close}`);
    } else if (op.kind === 'image') {
      const data = await doc.part(op.part);
      if (data) body.push(`${open}<image transform="${mat(op.m)}" x="${op.rect[0]}" y="${op.rect[1]}" width="${op.rect[2]}" height="${op.rect[3]}" preserveAspectRatio="none" href="data:${/\.png$/i.test(op.part) ? 'image/png' : 'image/jpeg'};base64,${b64(data)}"${alpha}/>${close}`);
    } else {
      if (op.font && !fonts.has(op.font)) {
        const raw = await doc.part(op.font);
        const family = `xps${fonts.size + 1}`;
        fonts.set(op.font, family);
        if (raw) defs.push(`<style>@font-face{font-family:${family};src:url(data:font/ttf;base64,${b64(/\.odttf$/i.test(op.font) ? deobfuscateFont(raw, op.font) : raw)})}</style>`);
      }
      const family = fonts.get(op.font) ?? 'sans-serif';
      const xs = op.xs ? op.xs.map((n) => Math.round(n * 100) / 100).join(' ') : String(op.x);
      body.push(`${open}<text transform="${mat(op.m)}" x="${xs}" y="${op.y}" font-family="${family}, sans-serif" font-size="${op.size}"${op.bold ? ' font-weight="bold"' : ''}${op.italic ? ' font-style="italic"' : ''} fill="${rgb(op.fill)}"${op.fill.a < 1 ? ` fill-opacity="${op.fill.a}"` : ''}${alpha} xml:space="preserve">${esc(op.text)}</text>${close}`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${page.width}" height="${page.height}" viewBox="0 0 ${page.width} ${page.height}"><defs>${defs.join('')}</defs><rect width="100%" height="100%" fill="#fff"/>${body.join('')}</svg>`;
}

// ---------------------------------------------------------------- PDF

/** Every page as a vector PDF page: paths, pictures and real text in the embedded fonts (1 XPS unit = 1/96 inch). */
export async function xpsToPdf(doc: XpsDoc): Promise<{ bytes: Uint8Array; fontsReplaced: number }> {
  const L = await import('pdf-lib');
  const { default: fontkit } = await import('@pdf-lib/fontkit');
  const pdf = await L.PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setProducer('Devvy Studio');
  const fonts = new Map<string, import('pdf-lib').PDFFont | null>();
  const images = new Map<string, import('pdf-lib').PDFImage | null>();
  let fallback: import('pdf-lib').PDFFont | null = null;
  let fontsReplaced = 0;
  const O = L;
  for (const page of doc.pages) {
    const p = pdf.addPage([page.width * 0.75, page.height * 0.75]);
    const ops: import('pdf-lib').PDFOperator[] = [];
    // XPS draws top-down in 1/96 inch; PDF draws bottom-up in points.
    ops.push(O.pushGraphicsState(), O.concatTransformationMatrix(0.75, 0, 0, -0.75, 0, page.height * 0.75));
    const pathOps = (s: Shape) => s.segs.map((g) => (g[0] === 'M' ? O.moveTo(g[1], g[2]) : g[0] === 'L' ? O.lineTo(g[1], g[2]) : g[0] === 'C' ? O.appendBezierCurve(g[1], g[2], g[3], g[4], g[5], g[6]) : O.closePath()));
    const gs = new Map<number, string>();
    const alpha = (a: number) => {
      const k = Math.round(a * 1000) / 1000;
      if (!gs.has(k)) gs.set(k, p.node.newExtGState('GS', pdf.context.obj({ Type: 'ExtGState', ca: k, CA: k })).toString());
      return gs.get(k)!;
    };
    const cmOf = (m: Matrix) => O.concatTransformationMatrix(m[0], m[1], m[2], m[3], m[4], m[5]);
    for (const op of page.ops) {
      ops.push(O.pushGraphicsState());
      for (const c of op.clips) {
        const inv = invert(c.m);
        ops.push(cmOf(c.m), ...pathOps(c.shape), c.shape.evenOdd ? O.clipEvenOdd() : O.clip(), O.endPath(), cmOf(inv));
      }
      if (op.opacity < 1) ops.push(O.setGraphicsState(alpha(op.opacity)));
      ops.push(cmOf(op.m));
      if (op.kind === 'path') {
        if (op.fill && op.fill.a < 1 && op.opacity === 1) ops.push(O.setGraphicsState(alpha(op.fill.a)));
        if (op.fill) ops.push(O.setFillingRgbColor(op.fill.r / 255, op.fill.g / 255, op.fill.b / 255));
        if (op.stroke) ops.push(O.setStrokingRgbColor(op.stroke.r / 255, op.stroke.g / 255, op.stroke.b / 255), O.setLineWidth(op.width));
        ops.push(...pathOps(op.shape));
        ops.push(op.fill && op.stroke ? (op.shape.evenOdd ? O.PDFOperator.of(O.PDFOperatorNames.FillEvenOddAndStroke) : O.fillAndStroke()) : op.fill ? (op.shape.evenOdd ? O.PDFOperator.of(O.PDFOperatorNames.FillEvenOdd) : O.fill()) : O.stroke());
      } else if (op.kind === 'image') {
        if (!images.has(op.part)) {
          const data = await doc.part(op.part);
          let img: import('pdf-lib').PDFImage | null = null;
          try { if (data) img = data[0] === 0x89 ? await pdf.embedPng(data) : await pdf.embedJpg(data); } catch { img = null; }
          images.set(op.part, img);
        }
        const img = images.get(op.part);
        if (img) {
          const name = p.node.newXObject('Im', img.ref).toString();
          const [x, y, w, h] = op.rect;
          ops.push(O.concatTransformationMatrix(w, 0, 0, -h, x, y + h), O.drawObject(name));
        }
      } else {
        if (!fonts.has(op.font)) {
          let f: import('pdf-lib').PDFFont | null = null;
          const raw = op.font ? await doc.part(op.font) : null;
          if (raw) { try { f = await pdf.embedFont(/\.odttf$/i.test(op.font) ? deobfuscateFont(raw, op.font) : raw, { subset: true }); } catch { f = null; } }
          fonts.set(op.font, f);
        }
        let font = fonts.get(op.font) ?? null;
        let text = op.text;
        if (!font) {
          fallback ??= await pdf.embedFont(op.bold ? L.StandardFonts.HelveticaBold : L.StandardFonts.Helvetica);
          font = fallback;
          fontsReplaced++;
          // The standard fonts only hold Latin-1 and a few more characters.
          text = [...text].map((ch) => { try { font!.encodeText(ch); return ch; } catch { return '?'; } }).join('');
        }
        const name = p.node.newFontDictionary(font.name, font.ref).toString();
        ops.push(O.setFillingRgbColor(op.fill.r / 255, op.fill.g / 255, op.fill.b / 255));
        if (op.fill.a < 1 && op.opacity === 1) ops.push(O.setGraphicsState(alpha(op.fill.a)));
        const chars = [...text];
        const runs: { s: string; x: number }[] = op.xs ? chars.map((c, i) => ({ s: c, x: op.xs![i] })) : [{ s: text, x: op.x }];
        ops.push(O.beginText(), O.setFontAndSize(name, op.size));
        for (const r of runs) {
          if (!r.s.trim()) continue;
          try { ops.push(O.setTextMatrix(1, 0, 0, -1, r.x, op.y), O.showText(font.encodeText(r.s))); } catch { /* a character the font cannot show is left out */ }
        }
        ops.push(O.endText());
      }
      ops.push(O.popGraphicsState());
    }
    ops.push(O.popGraphicsState());
    p.pushOperators(...ops);
  }
  return { bytes: await pdf.save(), fontsReplaced };
}
