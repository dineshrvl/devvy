/**
 * Direct manipulation on an image: draw, move and resize rectangles with the pointer or the keyboard.
 * One component for crop frames, redaction areas, text blocks and watermark placement. Coordinates are image pixels.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '~/lib/util';
import { angleAt, dragBoxPx, gripAt, gripsOf, grow, hitBox, rotateHandle, type Box, type Grip, type Pt } from './_boxes';
import { useFit } from './_ViewBits';

export interface StageBox extends Box {
  id: string;
  /** Degrees, drawn around the centre. A rotated box can be moved but not resized. */
  rotate?: number;
  grips?: 'all' | 'corners' | 'sides' | 'none';
  /** Width / height to keep while resizing. */
  aspect?: number;
  /** Dashed outline for boxes whose content is drawn by the canvas (text, logos). */
  dashed?: boolean;
  label?: string;
  /** Shows a handle above the box that turns it (needs `onRotate`). */
  rotatable?: boolean;
  /** Extra pixels around the box that still count as a click on it, for thin shapes such as lines. */
  pad?: number;
  /** Smallest side while resizing, overriding the stage's `minSize`. */
  min?: number;
}
/** Freehand input: "line" reports the start and end of a drag, "path" every point along it. */
export interface Sketch { kind: 'line' | 'path'; color: string; width: number }
const HANDLE = 24; // screen pixels between a box and its rotate handle

const CURSOR: Record<Grip, string> = { move: 'move', new: 'crosshair', rotate: 'grab', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };

export function OnImage({ source, version, width, height, boxes, selected, onSelect, onChange, onCreate, onDelete, onRotate, sketch, onSketch, alwaysCreate, createAspect = 0, dim, thirds, minSize = 4, className, children }: {
  /** The picture to show. Repainted whenever `version` changes. */
  source: HTMLCanvasElement | null; version: number;
  /** Size of the full image in pixels; box coordinates use this space even when `source` is a reduced preview. */
  width: number; height: number;
  boxes: StageBox[]; selected: string | null; onSelect: (id: string | null) => void;
  /** `done` is false while the pointer is still down. */
  onChange: (id: string, box: Box, done: boolean) => void;
  /** Dragging on an empty part of the image draws a new box. Omit to disable. */
  onCreate?: (box: Box) => void;
  onDelete?: (id: string) => void;
  /** Dragging the handle above a `rotatable` box turns it. Hold Shift for steps of 15 degrees. */
  onRotate?: (id: string, deg: number, done: boolean) => void;
  /** When set, a drag draws a line or a freehand path instead of a box, reported through `onSketch`. */
  sketch?: Sketch | null; onSketch?: (points: Pt[]) => void;
  /** A drag always draws something new, even when it starts on an existing box (a drawing tool is active). */
  alwaysCreate?: boolean;
  createAspect?: number;
  /** Darken everything outside the selected box (crop). */
  dim?: boolean; thirds?: boolean; minSize?: number; className?: string; children?: ReactNode;
}) {
  const wrap = useRef<HTMLDivElement>(null), el = useRef<HTMLCanvasElement>(null), layer = useRef<HTMLDivElement>(null);
  const fit = useFit(wrap, width, height, 20);
  const drag = useRef<{ id: string | null; grip: Grip; from: Pt; start: Box; aspect: number; min: number; pts?: Pt[] } | null>(null);
  const [draft, setDraft] = useState<Box | null>(null);
  const [stroke, setStroke] = useState<Pt[] | null>(null);
  const [cursor, setCursor] = useState('default');

  useEffect(() => {
    const c = el.current;
    if (!c || !source) return;
    if (c.width !== source.width || c.height !== source.height) { c.width = source.width; c.height = source.height; }
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height); ctx.drawImage(source, 0, 0);
  }, [source, version]);

  const point = (e: { clientX: number; clientY: number }): Pt => {
    const r = layer.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / (r.width || 1)) * width, y: ((e.clientY - r.top) / (r.height || 1)) * height };
  };
  const tol = 9 / (fit.scale || 1);
  const gripsFor = (b: StageBox) => (b.rotate ? [] : gripsOf(b.grips ?? 'all'));
  const inside = (b: StageBox, p: Pt) => hitBox(b.pad ? grow(b, b.pad) : b, p, tol, [], b.rotate);
  const target = (p: Pt): { box: StageBox; grip: Grip } | null => {
    const sel = boxes.find((b) => b.id === selected);
    if (sel) {
      if (sel.rotatable && onRotate) { const h = rotateHandle(sel, sel.rotate, HANDLE / (fit.scale || 1)); if (Math.hypot(p.x - h.x, p.y - h.y) <= tol * 1.4) return { box: sel, grip: 'rotate' }; }
      const g = hitBox(sel, p, tol, gripsFor(sel), sel.rotate) ?? inside(sel, p);
      if (g) return { box: sel, grip: g };
    }
    for (let i = boxes.length - 1; i >= 0; i--) if (inside(boxes[i], p)) return { box: boxes[i], grip: 'move' };
    return null;
  };
  const within = (p: Pt): Pt => ({ x: Math.min(width, Math.max(0, p.x)), y: Math.min(height, Math.max(0, p.y)) });
  /** With Shift, a line keeps to steps of 45 degrees. */
  const lineTo = (from: Pt, p: Pt, shift: boolean): Pt => {
    if (!shift) return within(p);
    const a = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(p.x - from.x, p.y - from.y);
    return within({ x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len });
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const p = point(e), t = alwaysCreate ? null : target(p);
    wrap.current?.focus({ preventScroll: true });
    if (t) { onSelect(t.box.id); drag.current = { id: t.box.id, grip: t.grip, from: p, start: t.box, aspect: t.box.aspect ?? 0, min: t.box.min ?? minSize }; }
    else if (sketch && onSketch) { onSelect(null); const from = within(p); drag.current = { id: null, grip: 'new', from, start: { x: from.x, y: from.y, w: 0, h: 0 }, aspect: 0, min: minSize, pts: [from] }; setStroke([from]); }
    else if (onCreate) { onSelect(null); drag.current = { id: null, grip: 'new', from: p, start: { x: p.x, y: p.y, w: 0, h: 0 }, aspect: createAspect, min: minSize }; }
    else { onSelect(null); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current, p = point(e);
    if (!d) { const t = alwaysCreate ? null : target(p); setCursor(t ? CURSOR[t.grip] : onCreate || (sketch && onSketch) ? 'crosshair' : 'default'); return; }
    if (d.pts) {
      if (sketch?.kind === 'line') d.pts = [d.from, lineTo(d.from, p, e.shiftKey)];
      else { const q = within(p), last = d.pts[d.pts.length - 1]; if (Math.hypot(q.x - last.x, q.y - last.y) * (fit.scale || 1) >= 1.5) d.pts = [...d.pts, q]; }
      setStroke(d.pts);
      return;
    }
    if (d.grip === 'rotate') { if (d.id) onRotate?.(d.id, angleAt(d.start, p, e.shiftKey ? 15 : 0), false); return; }
    const b = dragBoxPx(d.start, d.grip, d.from, p, width, height, d.aspect, d.min);
    if (d.id) onChange(d.id, b, false); else setDraft(b);
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.pts) {
      setStroke(null);
      const a = d.pts[0], z = d.pts[d.pts.length - 1], reach = Math.max(...d.pts.map((q) => Math.hypot(q.x - a.x, q.y - a.y)));
      if (d.pts.length >= 2 && reach * (fit.scale || 1) >= 3 && (sketch?.kind === 'path' || Math.hypot(z.x - a.x, z.y - a.y) > 0)) onSketch?.(d.pts);
      return;
    }
    if (d.grip === 'rotate') { if (d.id) onRotate?.(d.id, angleAt(d.start, point(e), e.shiftKey ? 15 : 0), true); return; }
    const b = dragBoxPx(d.start, d.grip, d.from, point(e), width, height, d.aspect, d.min);
    if (d.id) onChange(d.id, b, true);
    else { setDraft(null); if (b.w >= minSize && b.h >= minSize) onCreate?.(b); }
  };
  const onKey = (e: React.KeyboardEvent) => {
    const b = boxes.find((x) => x.id === selected);
    if (!b) return;
    const step = e.shiftKey ? 10 : 1, move = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key];
    if (move) { e.preventDefault(); onChange(b.id, dragBoxPx(b, 'move', { x: 0, y: 0 }, { x: move[0], y: move[1] }, width, height), true); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && onDelete) { e.preventDefault(); onDelete(b.id); }
    else if (e.key === 'Escape') onSelect(null);
  };

  const pct = (b: Box) => ({ left: `${(b.x / width) * 100}%`, top: `${(b.y / height) * 100}%`, width: `${(b.w / width) * 100}%`, height: `${(b.h / height) * 100}%` });
  const sel = boxes.find((b) => b.id === selected);
  return (
    <div ref={wrap} tabIndex={0} onKeyDown={onKey} className={cn('checker flex h-full w-full items-center justify-center overflow-hidden outline-none', className)}>
      <div className="relative shadow-lg" style={{ width: fit.width, height: fit.height }}>
        <canvas ref={el} className="block h-full w-full" />
        <div ref={layer} className="absolute inset-0 touch-none select-none overflow-hidden" style={{ cursor }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          {dim && sel && <div className="pointer-events-none absolute shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]" style={pct(sel)} />}
          {boxes.map((b) => { const on = b.id === selected; return (
            <div key={b.id} className={cn('pointer-events-none absolute border', b.dashed ? 'border-dashed' : '', on ? 'border-white shadow-[0_0_0_1px_rgba(0,0,0,0.55)]' : 'border-white/60 shadow-[0_0_0_1px_rgba(0,0,0,0.3)]')}
              style={{ ...pct(b), transform: b.rotate ? `rotate(${b.rotate}deg)` : undefined }}>
              {on && thirds && <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-50">{Array.from({ length: 9 }, (_, i) => <div key={i} className="border border-white/40" />)}</div>}
              {b.label && <span className="absolute -top-4 left-0 whitespace-nowrap rounded-sm bg-black/70 px-1 font-mono text-[9px] leading-4 text-white">{b.label}</span>}
              {on && gripsFor(b).map((g) => { const [fx, fy] = gripAt(g); return (
                <span key={g} className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-black/50 bg-white" style={{ left: `${fx * 100}%`, top: `${fy * 100}%` }} />); })}
              {on && b.rotatable && onRotate && <>
                <span className="absolute left-1/2 w-px -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]" style={{ top: -HANDLE, height: HANDLE }} />
                <span data-rotate-handle className="absolute left-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/50 bg-white" style={{ top: -HANDLE }} />
              </>}
            </div>); })}
          {draft && <div className="pointer-events-none absolute border border-dashed border-white bg-white/10 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]" style={pct(draft)} />}
          {stroke && stroke.length > 1 && sketch && (
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
              <polyline points={stroke.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke={sketch.color} strokeWidth={sketch.width} strokeLinecap="round" strokeLinejoin="round" />
            </svg>)}
          {children}
        </div>
      </div>
    </div>
  );
}

/** Four number fields kept in step with a box on the image. */
export function BoxFields({ box, onChange, disabled, labels = ['X', 'Y', 'Width', 'Height'], fields = ['x', 'y', 'w', 'h'] }: {
  box: Box | null; onChange: (field: keyof Box, value: number) => void; disabled?: boolean; labels?: string[]; fields?: (keyof Box)[] }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {fields.map((f, i) => (
        <label key={f} className="flex items-center gap-1.5 rounded-md border border-line bg-raised pl-2 text-2xs text-fg-subtle focus-within:border-accent/60">
          <span className="w-9 shrink-0">{labels[i]}</span>
          <input type="number" aria-label={`${labels[i]} in pixels`} disabled={disabled || !box} value={box ? Math.round(box[f]) : ''} min={0} step={1}
            onChange={(e) => onChange(f, Number(e.target.value))} className="h-7 w-full min-w-0 bg-transparent pr-1 text-right font-mono text-xs text-fg outline-none disabled:opacity-50" />
        </label>
      ))}
    </div>
  );
}
