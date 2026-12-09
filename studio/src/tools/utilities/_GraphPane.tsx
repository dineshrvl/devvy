import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconButton, TextInput } from '~/components/ui';
import { cn, copyText, download, downloadText, toCsv } from '~/lib/util';
import type { Engine } from './_calcEngine';
import { DEFAULT_VIEW, fitY, niceStep, panView, roots, sampleCurve, tickLabel, ticks, validView, zoomView, type View } from './_graph';

export interface Curve { id: number; expr: string; on: boolean }
/** The curves and the part of the plane on show, as a calculator tab saves them. */
export interface GraphState { curves: Curve[]; view: View }
const validCurves = (c: unknown): c is Curve[] => Array.isArray(c) && c.length > 0 && c.every((x) => x && typeof x.expr === 'string' && typeof x.id === 'number');
const COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#84cc16'];
const KEY = 'devvy:calculator:';
const load = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(KEY + k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
const sig = (n: number, d = 6) => (Number.isFinite(n) ? String(Number(n.toPrecision(d))) : 'undefined');

/** Graphing tab: plots any number of functions of x with drag to pan, wheel to zoom, a trace readout and roots. */
export default function GraphPane({ engine, degrees, version, start, onState }: {
  engine: Engine; degrees: boolean; version: number;
  /** The graph to start from (a saved calculator tab), instead of this device's last one. */
  start?: Partial<GraphState>;
  onState?: (s: GraphState) => void;
}) {
  const [curves, setCurves] = useState<Curve[]>(() => {
    if (validCurves(start?.curves)) return start.curves.map((c) => ({ ...c, on: c.on !== false }));
    const c = load<Curve[]>('curves', []);
    return Array.isArray(c) && c.length ? c : [{ id: 1, expr: 'sin(x)', on: true }, { id: 2, expr: 'x^2 / 4 - 2', on: true }];
  });
  const [view, setView] = useState<View>(() => { if (validView(start?.view)) return start.view; const v = load<View | null>('view', null); return validView(v) ? v : DEFAULT_VIEW; });
  useEffect(() => { onState?.({ curves, view }); }, [curves, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<{ px: number; x: number } | null>(null);
  const [equal, setEqual] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; view: View } | null>(null);

  useEffect(() => save('curves', curves), [curves]);
  useEffect(() => save('view', view), [view]);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setSize({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compile each expression once per edit; the per-pixel work is then plain function calls.
  const compiled = useMemo(() => curves.map((c, i) => {
    const color = COLORS[i % COLORS.length];
    if (!c.expr.trim()) return { ...c, color, f: null as ((x: number) => number) | null, error: '' };
    try { return { ...c, color, f: engine.plot(c.expr, degrees), error: '' }; }
    catch (e) { return { ...c, color, f: null, error: (e as Error).message }; }
  }), [curves, degrees, engine, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = compiled.filter((c) => c.on && c.f);

  const draw = useCallback(() => {
    const cv = canvas.current;
    if (!cv || !size.w || !size.h) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (cv.width !== size.w * dpr || cv.height !== size.h * dpr) { cv.width = size.w * dpr; cv.height = size.h * dpr; }
    const g = cv.getContext('2d');
    if (!g) return;
    const ink = getComputedStyle(cv).color || '#888';
    const X = (x: number) => ((x - view.x0) / (view.x1 - view.x0)) * size.w, Y = (y: number) => size.h - ((y - view.y0) / (view.y1 - view.y0)) * size.h;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    const sx = niceStep(view.x1 - view.x0, size.w / 90), sy = niceStep(view.y1 - view.y0, size.h / 60);
    g.lineWidth = 1; g.strokeStyle = ink; g.fillStyle = ink; g.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    // Minor then major grid lines.
    for (const [step, alpha] of [[1 / 5, 0.06], [1, 0.16]] as const) {
      g.globalAlpha = alpha; g.beginPath();
      for (const x of ticks(view.x0, view.x1, sx * step)) { const p = Math.round(X(x)) + 0.5; g.moveTo(p, 0); g.lineTo(p, size.h); }
      for (const y of ticks(view.y0, view.y1, sy * step)) { const p = Math.round(Y(y)) + 0.5; g.moveTo(0, p); g.lineTo(size.w, p); }
      g.stroke();
    }
    // Axes, kept at the edge when zero is out of view so labels stay readable.
    const ax = Math.max(0, Math.min(size.w, X(0))), ay = Math.max(0, Math.min(size.h, Y(0)));
    g.globalAlpha = 0.7; g.beginPath();
    if (view.x0 <= 0 && view.x1 >= 0) { g.moveTo(Math.round(ax) + 0.5, 0); g.lineTo(Math.round(ax) + 0.5, size.h); }
    if (view.y0 <= 0 && view.y1 >= 0) { g.moveTo(0, Math.round(ay) + 0.5); g.lineTo(size.w, Math.round(ay) + 0.5); }
    g.stroke();
    g.globalAlpha = 0.75; g.textBaseline = 'top'; g.textAlign = 'center';
    const ly = ay > size.h - 18 ? ay - 16 : ay + 4;
    for (const x of ticks(view.x0, view.x1, sx)) if (x !== 0) g.fillText(tickLabel(x, sx), X(x), ly);
    g.textBaseline = 'middle';
    for (const y of ticks(view.y0, view.y1, sy)) {
      if (y === 0) continue;
      const t = tickLabel(y, sy), w = g.measureText(t).width, left = ax - w - 6 < 0;
      g.textAlign = left ? 'left' : 'right';
      g.fillText(t, left ? ax + 6 : ax - 6, Y(y));
    }
    g.globalAlpha = 1; g.lineWidth = 2; g.lineJoin = 'round';
    for (const c of shown) {
      g.strokeStyle = c.color; g.fillStyle = c.color; g.beginPath();
      for (const run of sampleCurve(c.f!, view, Math.max(200, size.w * 2))) {
        g.moveTo(X(run[0][0]), Y(run[0][1]));
        for (let i = 1; i < run.length; i++) g.lineTo(X(run[i][0]), Y(run[i][1]));
      }
      g.stroke();
    }
    if (hover) {
      g.globalAlpha = 0.35; g.strokeStyle = ink; g.lineWidth = 1; g.setLineDash([4, 4]);
      g.beginPath(); g.moveTo(hover.px + 0.5, 0); g.lineTo(hover.px + 0.5, size.h); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      for (const c of shown) {
        const y = c.f!(hover.x);
        if (!Number.isFinite(y) || y < view.y0 || y > view.y1) continue;
        g.fillStyle = c.color; g.beginPath(); g.arc(hover.px, Y(y), 4, 0, Math.PI * 2); g.fill();
      }
    }
  }, [size, view, shown, hover]);
  useEffect(() => { draw(); }, [draw]);

  // Wheel zoom needs a non-passive listener so the page behind does not scroll.
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      setView((v) => {
        const cx = v.x0 + ((e.clientX - r.left) / r.width) * (v.x1 - v.x0), cy = v.y1 - ((e.clientY - r.top) / r.height) * (v.y1 - v.y0);
        return zoomView(v, Math.exp(Math.max(-1, Math.min(1, e.deltaY / 300))), cx, cy, e.shiftKey ? 'x' : e.altKey ? 'y' : 'both');
      });
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  }, []);

  const onDown = (e: React.PointerEvent) => { drag.current = { x: e.clientX, y: e.clientY, view }; (e.target as Element).setPointerCapture?.(e.pointerId); };
  const onMove = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    if (drag.current) {
      const d = drag.current, v = d.view;
      setView(panView(v, (-(e.clientX - d.x) / r.width) * (v.x1 - v.x0), ((e.clientY - d.y) / r.height) * (v.y1 - v.y0)));
      setHover(null);
    } else {
      const px = e.clientX - r.left;
      setHover({ px, x: view.x0 + (px / r.width) * (view.x1 - view.x0) });
    }
  };
  const onUp = () => { drag.current = null; };

  const fit = () => { const r = fitY(shown.map((c) => c.f!), view.x0, view.x1); if (r) { setView({ ...view, ...r }); setEqual(false); } };
  /** Give x and y the same scale, so circles look round and slopes look true. */
  const square = () => {
    if (!size.w || !size.h) return;
    const unit = (view.x1 - view.x0) / size.w, cy = (view.y0 + view.y1) / 2, half = (unit * size.h) / 2;
    setView({ ...view, y0: cy - half, y1: cy + half }); setEqual(true);
  };
  useEffect(() => { if (equal) square(); }, [size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (id: number, patch: Partial<Curve>) => setCurves((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const add = (expr = '') => setCurves((cs) => [...cs, { id: Math.max(0, ...cs.map((c) => c.id)) + 1, expr, on: true }]);
  const savePng = () => {
    const cv = canvas.current;
    if (!cv) return;
    // Paint onto a solid background so the saved image is readable anywhere.
    const out = document.createElement('canvas');
    out.width = cv.width; out.height = cv.height;
    const g = out.getContext('2d');
    if (!g) return;
    g.fillStyle = getComputedStyle(wrap.current!).backgroundColor || '#fff'; g.fillRect(0, 0, out.width, out.height); g.drawImage(cv, 0, 0);
    out.toBlob((b) => b && download(b, 'graph.png'), 'image/png');
  };
  const tableCsv = () => {
    const n = 200, xs = Array.from({ length: n + 1 }, (_, i) => view.x0 + ((view.x1 - view.x0) * i) / n);
    return toCsv(['x', ...shown.map((c) => c.expr)], xs.map((x) => [sig(x, 8), ...shown.map((c) => { const y = c.f!(x); return Number.isFinite(y) ? sig(y, 10) : ''; })]));
  };
  const setBound = (k: keyof View, text: string) => { const n = Number(text); if (text.trim() === '' || !Number.isFinite(n)) return; const v = { ...view, [k]: n }; if (validView(v)) { setView(v); setEqual(false); } };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="max-h-[42%] shrink-0 overflow-auto border-b border-line scroll-thin">
        {compiled.map((c) => {
          const zeros = c.on && c.f ? roots(c.f, view.x0, view.x1) : [];
          return (
            <div key={c.id} className="border-b border-line px-3 py-1.5 last:border-b-0">
              <div className="flex items-center gap-2">
                <button type="button" aria-label={c.on ? 'Hide this curve' : 'Show this curve'} title={c.on ? 'Hide' : 'Show'} onClick={() => edit(c.id, { on: !c.on })}
                  className="h-3.5 w-3.5 shrink-0 rounded-full border-2" style={{ borderColor: c.color, background: c.on ? c.color : 'transparent' }} />
                <span className="shrink-0 font-mono text-xs text-fg-muted">y =</span>
                <TextInput value={c.expr} spellCheck={false} aria-label="Function of x" placeholder="for example 2x + 1, sin(x), sqrt(9 - x^2)" onChange={(e) => edit(c.id, { expr: e.target.value })} className="min-w-0 flex-1 font-mono" />
                <IconButton label="Remove curve" icon="X" size={13} onClick={() => setCurves((cs) => cs.filter((x) => x.id !== c.id))} />
              </div>
              {c.error ? <div className="mt-1 pl-6 text-2xs text-danger">{c.error}</div>
                : (hover || zeros.length > 0) && c.on && c.f ? (
                  <div className="mt-1 flex flex-wrap gap-x-3 pl-6 font-mono text-2xs text-fg-subtle">
                    {hover && <span>y({sig(hover.x, 4)}) = <span className="text-fg">{sig(c.f(hover.x))}</span></span>}
                    {zeros.length > 0 && <button type="button" title="Copy the zeros" className="hover:text-accent" onClick={() => copyText(zeros.map((z) => sig(z, 10)).join(', '))}>zero{zeros.length > 1 ? 's' : ''} at x = {zeros.slice(0, 6).map((z) => sig(z)).join(', ')}{zeros.length > 6 ? ` and ${zeros.length - 6} more` : ''}</button>}
                  </div>
                ) : null}
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5">
          <Button onClick={() => add()}>Add a curve</Button>
          {['x^3 - 3x', 'tan(x)', '1 / x', 'exp(-x^2)', 'abs(x)', 'floor(x)'].filter((s) => !curves.some((c) => c.expr === s)).slice(0, 4).map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="rounded-md border border-line px-1.5 py-0.5 font-mono text-2xs text-fg-muted hover:border-line-strong hover:text-fg">{s}</button>
          ))}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-3 py-1">
        {(['x0', 'x1', 'y0', 'y1'] as const).map((k) => (
          <label key={k} className="flex items-center gap-1 text-2xs text-fg-subtle">{{ x0: 'x from', x1: 'to', y0: 'y from', y1: 'to' }[k]}
            <TextInput key={`${k}:${sig(view[k], 5)}`} defaultValue={sig(view[k], 5)} aria-label={`${k[0]} ${k[1] === '0' ? 'minimum' : 'maximum'}`} onBlur={(e) => setBound(k, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') setBound(k, (e.target as HTMLInputElement).value); }} className="h-6 w-[68px] font-mono text-2xs" />
          </label>
        ))}
        <span className="ml-auto flex items-center">
          <IconButton label="Zoom in" icon="ZoomIn" onClick={() => setView(zoomView(view, 0.5))} />
          <IconButton label="Zoom out" icon="ZoomOut" onClick={() => setView(zoomView(view, 2))} />
          <IconButton label="Fit the y range to the curves" icon="MoveVertical" disabled={!shown.length} onClick={fit} />
          <IconButton label="Same scale on both axes" icon="Square" active={equal} onClick={() => (equal ? setEqual(false) : square())} />
          <IconButton label="Reset the view" icon="RotateCcw" onClick={() => { setView(DEFAULT_VIEW); setEqual(false); }} />
          <IconButton label="Download values as CSV" icon="Table" disabled={!shown.length} onClick={() => downloadText(tableCsv(), 'graph-values.csv', 'text/csv')} />
          <IconButton label="Download graph as PNG" icon="Download" onClick={savePng} />
        </span>
      </div>
      <div ref={wrap} className="relative min-h-0 flex-1 bg-canvas">
        <canvas ref={canvas} aria-label="Graph" style={{ width: size.w || '100%', height: size.h || '100%' }}
          className={cn('absolute inset-0 touch-none text-fg-muted', drag.current ? 'cursor-grabbing' : 'cursor-crosshair')}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => { if (!drag.current) setHover(null); }}
          onDoubleClick={() => { setView(DEFAULT_VIEW); setEqual(false); }} />
        <div className="pointer-events-none absolute bottom-1.5 left-2 text-2xs text-fg-subtle">Drag to move. Scroll to zoom; hold Shift for x only, Alt for y only. {degrees ? 'Angles in degrees.' : 'Angles in radians.'}</div>
      </div>
    </div>
  );
}
