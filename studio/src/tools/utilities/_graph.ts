/** Pure helpers for the calculator's graph: viewport maths, axis ticks and curve sampling. */

export interface View { x0: number; x1: number; y0: number; y1: number }
export const DEFAULT_VIEW: View = { x0: -10, x1: 10, y0: -7, y1: 7 };

/** A round step (1, 2 or 5 times a power of ten) that gives about `target` divisions over `range`. */
export function niceStep(range: number, target = 8): number {
  if (!(range > 0) || !Number.isFinite(range)) return 1;
  const raw = range / Math.max(1, target), pow = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}
/** Tick positions inside [min, max] on multiples of `step`. */
export function ticks(min: number, max: number, step: number): number[] {
  const out: number[] = [];
  if (!(step > 0) || !(max > min)) return out;
  for (let i = Math.ceil(min / step - 1e-9); i * step <= max + step * 1e-9 && out.length < 400; i++) out.push(i * step === 0 ? 0 : i * step);
  return out;
}
/** A tick label with only as many decimals as the step needs. */
export function tickLabel(v: number, step: number): string {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e6 || a < 1e-4) return v.toExponential(Math.max(0, Math.min(6, Math.ceil(Math.log10(a / step) - 1e-9)))).replace(/\.?0+e/, 'e').replace('e+', 'e');
  const decimals = Math.max(0, Math.min(10, -Math.floor(Math.log10(step) + 1e-9)));
  return v.toFixed(decimals);
}
/** Zoom about a point (in graph coordinates). A factor below 1 zooms in. Refuses spans too small or large to draw. */
export function zoomView(v: View, factor: number, cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2, axis: 'both' | 'x' | 'y' = 'both'): View {
  const fx = axis === 'y' ? 1 : factor, fy = axis === 'x' ? 1 : factor;
  const next = { x0: cx - (cx - v.x0) * fx, x1: cx + (v.x1 - cx) * fx, y0: cy - (cy - v.y0) * fy, y1: cy + (v.y1 - cy) * fy };
  const w = next.x1 - next.x0, h = next.y1 - next.y0;
  return w < 1e-9 || h < 1e-9 || w > 1e12 || h > 1e12 ? v : next;
}
export const panView = (v: View, dx: number, dy: number): View => ({ x0: v.x0 + dx, x1: v.x1 + dx, y0: v.y0 + dy, y1: v.y1 + dy });
export function validView(v: unknown): v is View {
  const a = v as View;
  return !!a && [a.x0, a.x1, a.y0, a.y1].every((n) => typeof n === 'number' && Number.isFinite(n)) && a.x1 > a.x0 && a.y1 > a.y0;
}

/**
 * Sample f across the view. Returns runs of points; a run ends where f has no real value or jumps across an
 * asymptote (tan x, 1/x), so no false vertical line is drawn through the gap.
 */
export function sampleCurve(f: (x: number) => number, v: View, samples = 800): [number, number][][] {
  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  const h = v.y1 - v.y0, dx = (v.x1 - v.x0) / samples;
  let py = NaN;
  const end = () => { if (run.length > 1) runs.push(run); else if (run.length === 1) runs.push([run[0], run[0]]); run = []; };
  for (let i = 0; i <= samples; i++) {
    const x = v.x0 + i * dx, y = f(x);
    if (!Number.isFinite(y)) { end(); py = NaN; continue; }
    if (Number.isFinite(py) && Math.abs(y - py) > h * 2 && (y > v.y1) !== (py > v.y1) && (y < v.y0) !== (py < v.y0)) {
      // Opposite sides of the window in one step: check the midpoint. A continuous steep curve lands between; a pole does not.
      const mid = f(x - dx / 2);
      if (!Number.isFinite(mid) || mid > Math.max(y, py) || mid < Math.min(y, py) || Math.abs(mid - py) > Math.abs(y - py) * 0.95 || Math.abs(y - mid) > Math.abs(y - py) * 0.95) end();
    }
    // Keep far-off values drawable without overflowing the canvas coordinate range.
    run.push([x, Math.max(v.y0 - h * 50, Math.min(v.y1 + h * 50, y))]);
    py = y;
  }
  end();
  return runs;
}

/** A y range that shows the curves across the current x range, ignoring extreme spikes. Null when nothing is finite. */
export function fitY(fns: ((x: number) => number)[], x0: number, x1: number, samples = 400): { y0: number; y1: number } | null {
  const ys: number[] = [];
  for (const f of fns) for (let i = 0; i <= samples; i++) { const y = f(x0 + ((x1 - x0) * i) / samples); if (Number.isFinite(y)) ys.push(y); }
  if (!ys.length) return null;
  ys.sort((a, b) => a - b);
  // Trim 2% at each end so a pole does not flatten everything else.
  let lo = ys[Math.floor(ys.length * 0.02)], hi = ys[Math.ceil(ys.length * 0.98) - 1];
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08;
  return { y0: lo - pad, y1: hi + pad };
}

/** Where a curve crosses zero inside [x0, x1], by sign change and bisection. */
export function roots(f: (x: number) => number, x0: number, x1: number, samples = 600): number[] {
  const out: number[] = [];
  const dx = (x1 - x0) / samples;
  let px = x0, py = f(x0);
  for (let i = 1; i <= samples; i++) {
    const x = x0 + i * dx, y = f(x);
    if (Number.isFinite(py) && Number.isFinite(y)) {
      if (py === 0) out.push(px);
      else if (py * y < 0) {
        let a = px, b = x, fa = py;
        for (let k = 0; k < 60; k++) { const m = (a + b) / 2, fm = f(m); if (!Number.isFinite(fm)) break; if (fa * fm <= 0) b = m; else { a = m; fa = fm; } }
        const r = (a + b) / 2;
        // A sign change across a pole is not a root: the value there is huge, not small.
        if (Math.abs(f(r)) < Math.max(1e-6, Math.abs(py - y) * 1e-3)) out.push(r);
      }
    }
    px = x; py = y;
  }
  if (py === 0) out.push(px);
  return out.filter((r, i) => i === 0 || Math.abs(r - out[i - 1]) > dx * 1e-3).map((r) => (Math.abs(r) < 1e-12 ? 0 : r));
}
