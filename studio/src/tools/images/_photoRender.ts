/**
 * Drawing for the photo editor: geometry (turn, mirror, straighten, crop) and the adjustment pipeline on a surface.
 * The live preview runs this on the page at reduced size; export runs the same code in a worker at full size.
 */
import { activeAdj, applyEdit, boxToPixels, histogram, isNeutral, NEUTRAL, straightenSize, type Adj, type Geo, type GroupId, type Tone } from './_photo';
import { cropped, ctxOf, surface, turned, type Drawable, type Surface } from './_surface';

export interface PhotoEdit { adj: Adj; tone: Tone; off: Partial<Record<GroupId, boolean>>; geo: Geo }

/** Turn, mirror, straighten and (optionally) crop. Nothing here touches the source. */
export function applyGeo(src: Drawable, g: Geo, withCrop: boolean): Drawable {
  let c: Drawable = g.quarter || g.flipH || g.flipV ? turned(src, g.quarter, g.flipH, g.flipV) : src;
  if (g.straighten) {
    const s = straightenSize(c.width, c.height, g.straighten), o = surface(s.w, s.h);
    o.ctx.translate(s.w / 2, s.h / 2); o.ctx.rotate((g.straighten * Math.PI) / 180); o.ctx.drawImage(c, -c.width / 2, -c.height / 2);
    c = o.canvas;
  }
  if (withCrop && g.crop) { const r = boxToPixels(g.crop, c.width, c.height); c = cropped(c, r.x, r.y, r.w, r.h); }
  return c;
}
export function geoSize(w: number, h: number, g: Geo): { w: number; h: number } {
  const a = g.quarter % 2 ? { w: h, h: w } : { w, h };
  return g.straighten ? straightenSize(a.w, a.h, g.straighten) : a;
}

/** How many adjustment steps an edit will run, for a progress bar. */
export function editSteps(e: PhotoEdit): number {
  const a = activeAdj(e.adj, e.off);
  let n = 0;
  applyEdit(new Uint8ClampedArray(4), 1, 1, a, 1, e.off.tone ? null : e.tone, () => { n++; });
  return n;
}

/** The picture with every adjustment applied, on a new surface, plus the histogram the tone curve is shaped against. */
export function renderPhoto(base: Drawable, e: PhotoEdit, scale: number, onStep?: (done: number, total: number) => void): { canvas: Surface; hist: Uint32Array } {
  const { canvas, ctx } = surface(base.width, base.height);
  ctx.drawImage(base, 0, 0);
  const adj = activeAdj(e.adj, e.off), tone = e.off.tone ? null : e.tone, img = ctxOf(canvas).getImageData(0, 0, canvas.width, canvas.height);
  const total = Math.max(1, editSteps(e));
  let done = 0;
  const step = () => onStep?.(++done, total);
  // The histogram shows the picture as it reaches the curve, so the curve can be shaped against it.
  if (!isNeutral(adj)) applyEdit(img.data, canvas.width, canvas.height, { ...adj, sharpen: 0, clarity: 0, blur: 0, vignette: 0, grain: 0 }, scale, null, step);
  const hist = histogram(img.data, Math.max(1, Math.round((canvas.width * canvas.height) / 60000)));
  applyEdit(img.data, canvas.width, canvas.height, { ...NEUTRAL, sharpen: adj.sharpen, clarity: adj.clarity, blur: adj.blur, vignette: adj.vignette, grain: adj.grain }, scale, tone, step);
  ctx.putImageData(img, 0, 0);
  return { canvas, hist };
}
