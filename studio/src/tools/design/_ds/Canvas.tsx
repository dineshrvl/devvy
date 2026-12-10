/**
 * The editing canvas: the page drawn by the shared renderer, with selection, drag, resize, rotate, marquee,
 * snapping and smart guides, inline text editing, pinch zoom on touch, rulers and a grid.
 */
import * as React from 'react';
import { bounds, expandGroups, moveEls, patchEls, scaleEls, snapRect, unionRect, type Design, type El, type Guide, type Page, type Rect, type TextEl } from './model';
import { fitText, renderPage, solid } from './render';
import { fontStack } from './fonts';

export interface CanvasApi { zoomToFit: () => void }
interface Props {
  design: Design; page: Page; zoom: number; setZoom: (z: number) => void;
  sel: string[]; setSel: (ids: string[]) => void;
  /** Change the page. `merge` continues the current undo step (a drag in progress). */
  change: (next: Page, merge: boolean) => void;
  assetUrl: (id: string) => string | undefined;
  grid: boolean; rulers: boolean; snap: boolean;
  editing: string | null; setEditing: (id: string | null) => void;
  onDropFiles: (files: File[], at: { x: number; y: number }, onto?: string) => void;
  narrow: boolean;
  apiRef?: React.MutableRefObject<CanvasApi | null>;
}

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type Drag =
  | { kind: 'move'; start: Pt; ids: string[]; base: Page; moved: boolean; clickedId?: string; shift: boolean }
  | { kind: 'resize'; start: Pt; ids: string[]; base: Page; handle: Handle; from: Rect; shift: boolean; moved: boolean }
  | { kind: 'rotate'; ids: string[]; base: Page; center: Pt; a0: number; moved: boolean }
  | { kind: 'marquee'; start: Pt; cur: Pt; additive: boolean }
  | { kind: 'pan'; cx: number; cy: number; sl: number; st: number };
interface Pt { x: number; y: number }

const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const CURSOR: Record<Handle, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };
const hpos = (h: Handle) => ({ x: h.includes('w') ? 0 : h.includes('e') ? 1 : 0.5, y: h.includes('n') ? 0 : h.includes('s') ? 1 : 0.5 });
const rot = (p: Pt, a: number): Pt => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });
const keepsAspect = (e: El) => e.type === 'image' || e.type === 'icon' || e.type === 'code' || e.type === 'text';

export function Canvas(p: Props) {
  const { design: d, page, zoom } = p;
  const wrap = React.useRef<HTMLDivElement>(null);
  const layer = React.useRef<HTMLDivElement>(null);
  const drag = React.useRef<Drag | null>(null);
  const pointers = React.useRef(new Map<number, Pt>());
  const pinch = React.useRef<{ dist: number; zoom: number } | null>(null);
  const [guides, setGuides] = React.useState<Guide[]>([]);
  const [marquee, setMarquee] = React.useState<Rect | null>(null);
  const [space, setSpace] = React.useState(false);
  const PAD = p.narrow ? 24 : 72;
  const W = d.w * zoom, H = d.h * zoom;

  const svg = React.useMemo(() => renderPage(d, page, { prefix: 'ed', frames: true, asset: p.assetUrl, width: W, height: H, only: p.editing ? (e) => e.id !== p.editing : undefined }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, d.w, d.h, d.assets, W, H, p.editing]);

  // Fit the page to the window when the design or page size changes.
  const fit = React.useCallback(() => {
    const el = wrap.current;
    if (!el) return;
    const k = Math.min((el.clientWidth - PAD * 2) / d.w, (el.clientHeight - PAD * 2) / d.h);
    if (k > 0 && Number.isFinite(k)) p.setZoom(Math.max(0.05, Math.min(4, k)));
  }, [d.w, d.h, PAD, p]);
  React.useEffect(() => { if (p.apiRef) p.apiRef.current = { zoomToFit: fit }; }, [fit, p.apiRef]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => { fit(); }, [d.w, d.h]);

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.code === 'Space' && !(e.target as HTMLElement)?.closest('input,textarea,[contenteditable]')) { setSpace(true); } };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') setSpace(false); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  const toDesign = (cx: number, cy: number): Pt => {
    const r = layer.current!.getBoundingClientRect();
    return { x: (cx - r.left) / zoom, y: (cy - r.top) / zoom };
  };
  const els = page.els;
  const selEls = els.filter((e) => p.sel.includes(e.id));
  const selBounds = selEls.length ? unionRect(selEls.map(bounds)) : null;
  const single = selEls.length === 1 ? selEls[0] : null;
  const anyLocked = selEls.some((e) => e.locked);

  const hitId = (target: EventTarget | null): string | undefined => {
    const g = (target as Element | null)?.closest?.('[data-id]');
    return g && layer.current?.contains(g) ? g.getAttribute('data-id') ?? undefined : undefined;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-handle],textarea')) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      drag.current = null;
      return;
    }
    if (e.button === 1 || space) {
      drag.current = { kind: 'pan', cx: e.clientX, cy: e.clientY, sl: wrap.current!.scrollLeft, st: wrap.current!.scrollTop };
      wrap.current!.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    if (p.editing) p.setEditing(null);
    const at = toDesign(e.clientX, e.clientY);
    const id = hitId(e.target);
    if (id) {
      const unit = expandGroups(page, [id]);
      let ids = p.sel;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        ids = p.sel.includes(id) ? p.sel.filter((x) => !unit.includes(x)) : [...p.sel, ...unit];
        p.setSel(ids);
      } else if (!p.sel.includes(id)) { ids = unit; p.setSel(ids); }
      const movable = ids.filter((x) => !els.find((el) => el.id === x)?.locked);
      if (movable.length) drag.current = { kind: 'move', start: at, ids: movable, base: page, moved: false, clickedId: id, shift: e.shiftKey };
    } else {
      if (e.pointerType === 'touch') { if (!e.shiftKey) p.setSel([]); return; }
      drag.current = { kind: 'marquee', start: at, cur: at, additive: e.shiftKey };
    }
    wrap.current!.setPointerCapture(e.pointerId);
  };

  const startHandle = (e: React.PointerEvent, h: Handle | 'rotate') => {
    e.stopPropagation(); e.preventDefault();
    if (!selBounds || anyLocked) return;
    const at = toDesign(e.clientX, e.clientY);
    const ids = selEls.map((x) => x.id);
    if (h === 'rotate') {
      const c = single ? { x: single.x + single.w / 2, y: single.y + single.h / 2 } : { x: selBounds.x + selBounds.w / 2, y: selBounds.y + selBounds.h / 2 };
      drag.current = { kind: 'rotate', ids, base: page, center: c, a0: Math.atan2(at.y - c.y, at.x - c.x), moved: false };
    } else drag.current = { kind: 'resize', start: at, ids, base: page, handle: h, from: single ? { x: single.x, y: single.y, w: single.w, h: single.h } : selBounds, shift: e.shiftKey, moved: false };
    wrap.current!.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const k = Math.hypot(a.x - b.x, a.y - b.y) / (pinch.current.dist || 1);
      p.setZoom(Math.max(0.05, Math.min(6, pinch.current.zoom * k)));
      return;
    }
    const g = drag.current;
    if (!g) return;
    if (g.kind === 'pan') { wrap.current!.scrollLeft = g.sl - (e.clientX - g.cx); wrap.current!.scrollTop = g.st - (e.clientY - g.cy); return; }
    const at = toDesign(e.clientX, e.clientY);
    if (g.kind === 'marquee') {
      g.cur = at;
      setMarquee({ x: Math.min(g.start.x, at.x), y: Math.min(g.start.y, at.y), w: Math.abs(at.x - g.start.x), h: Math.abs(at.y - g.start.y) });
      return;
    }
    if (g.kind === 'move') {
      let dx = at.x - g.start.x, dy = at.y - g.start.y;
      if (!g.moved && Math.hypot(dx, dy) * zoom < 3) return;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const moving = g.base.els.filter((x) => g.ids.includes(x.id));
      const b = unionRect(moving.map(bounds));
      let sx = 0, sy = 0, gs: Guide[] = [];
      if (p.snap && !e.altKey) {
        const others = g.base.els.filter((x) => !g.ids.includes(x.id) && !x.hidden).map(bounds);
        const s = snapRect({ ...b, x: b.x + dx, y: b.y + dy }, others, d, 6 / zoom);
        sx = s.dx; sy = s.dy; gs = s.guides;
      }
      setGuides(gs);
      p.change(moveEls(g.base, g.ids, dx + sx, dy + sy), g.moved);
      g.moved = true;
      return;
    }
    if (g.kind === 'rotate') {
      const a = Math.atan2(at.y - g.center.y, at.x - g.center.x);
      let deg = ((a - g.a0) * 180) / Math.PI;
      const base = g.base.els.filter((x) => g.ids.includes(x.id));
      const target = (r0: number) => {
        let r = r0 + deg;
        if (e.shiftKey) r = Math.round(r / 15) * 15;
        else { const near = Math.round(r / 45) * 45; if (Math.abs(near - r) < 3) r = near; }
        return ((r % 360) + 360) % 360;
      };
      if (base.length === 1) { p.change(patchEls(g.base, g.ids, { rot: Math.round(target(base[0].rot) * 10) / 10 }), g.moved); g.moved = true; return; }
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      const ar = (deg * Math.PI) / 180;
      p.change(patchEls(g.base, g.ids, (x) => {
        const c = { x: x.x + x.w / 2 - g.center.x, y: x.y + x.h / 2 - g.center.y }, r = rot(c, ar);
        return { x: g.center.x + r.x - x.w / 2, y: g.center.y + r.y - x.h / 2, rot: (((x.rot + deg) % 360) + 360) % 360 };
      }), g.moved);
      g.moved = true;
      return;
    }
    if (g.kind === 'resize') {
      const base = g.base.els.filter((x) => g.ids.includes(x.id));
      const hp = hpos(g.handle), sxn = hp.x === 1 ? 1 : hp.x === 0 ? -1 : 0, syn = hp.y === 1 ? 1 : hp.y === 0 ? -1 : 0;
      const corner = sxn !== 0 && syn !== 0;
      if (base.length === 1) {
        const el = base[0], a = (el.rot * Math.PI) / 180;
        const dl = rot({ x: at.x - g.start.x, y: at.y - g.start.y }, -a);
        let w = Math.max(4, el.w + sxn * dl.x), h = Math.max(4, el.h + syn * dl.y);
        const aspect = corner && (keepsAspect(el) !== e.shiftKey);
        if (aspect) { const k = Math.max(w / el.w, h / el.h); w = Math.max(4, el.w * k); h = Math.max(4, el.h * k); }
        if (el.type === 'line') h = el.h;
        const shift = rot({ x: sxn * (w - el.w) / 2, y: syn * (h - el.h) / 2 }, a);
        const cx = el.x + el.w / 2 + shift.x, cy = el.y + el.h / 2 + shift.y;
        let next: El = { ...el, w, h, x: cx - w / 2, y: cy - h / 2 } as El;
        if (el.type === 'text') {
          const t = corner ? { ...(next as TextEl), size: Math.max(4, Math.round(el.size * (w / el.w) * 10) / 10) } : (next as TextEl);
          const f = fitText(t);
          // Keep the anchored side in place after the height follows the text.
          const dh = f.h - h, anchorShift = rot({ x: 0, y: syn >= 0 ? dh / 2 : -dh / 2 }, a);
          next = { ...f, x: cx - f.w / 2 + anchorShift.x, y: cy - f.h / 2 + anchorShift.y };
        }
        p.change({ ...g.base, els: g.base.els.map((x) => (x.id === el.id ? next : x)) }, g.moved);
      } else {
        const f = g.from, dx = at.x - g.start.x, dy = at.y - g.start.y;
        let nw = Math.max(4, f.w + sxn * dx), nh = Math.max(4, f.h + syn * dy);
        if (corner && !e.shiftKey) { const k = Math.max(nw / f.w, nh / f.h); nw = f.w * k; nh = f.h * k; }
        const nx = sxn < 0 ? f.x + f.w - nw : sxn > 0 ? f.x : f.x - (nw - f.w) / 2;
        const ny = syn < 0 ? f.y + f.h - nh : syn > 0 ? f.y : f.y - (nh - f.h) / 2;
        p.change(scaleEls(g.base, g.ids, f, { x: nx, y: ny, w: nw, h: nh }), g.moved);
      }
      g.moved = true;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const g = drag.current;
    drag.current = null;
    setGuides([]);
    if (!g) return;
    if (g.kind === 'marquee') {
      setMarquee(null);
      const m = { x: Math.min(g.start.x, g.cur.x), y: Math.min(g.start.y, g.cur.y), w: Math.abs(g.cur.x - g.start.x), h: Math.abs(g.cur.y - g.start.y) };
      if (m.w * zoom < 3 && m.h * zoom < 3) { if (!g.additive) p.setSel([]); return; }
      const hit = els.filter((x) => !x.hidden && !x.locked).filter((x) => { const b = bounds(x); return b.x < m.x + m.w && b.x + b.w > m.x && b.y < m.y + m.h && b.y + b.h > m.y; }).map((x) => x.id);
      const ids = expandGroups(page, hit);
      p.setSel(g.additive ? [...new Set([...p.sel, ...ids])] : ids);
      return;
    }
    if (g.kind === 'move' && !g.moved && g.clickedId && !g.shift && p.sel.length > 1) {
      const unit = expandGroups(page, [g.clickedId]);
      if (unit.length !== p.sel.length) p.setSel(unit);
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const id = hitId(e.target);
    const el = els.find((x) => x.id === id);
    if (el?.type === 'text' && !el.locked) { p.setSel([el.id]); p.setEditing(el.id); }
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const z = Math.max(0.05, Math.min(6, zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    const at = toDesign(e.clientX, e.clientY), w = wrap.current!;
    p.setZoom(z);
    requestAnimationFrame(() => {
      const r = layer.current!.getBoundingClientRect();
      w.scrollLeft += r.left + at.x * z - e.clientX;
      w.scrollTop += r.top + at.y * z - e.clientY;
    });
  };
  // React's wheel listener is passive; block the browser zoom with a native one.
  React.useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const block = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); };
    el.addEventListener('wheel', block, { passive: false });
    return () => el.removeEventListener('wheel', block);
  }, []);

  const onDrop = (e: React.DragEvent) => {
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    const under = document.elementFromPoint?.(e.clientX, e.clientY) ?? null;
    p.onDropFiles(files, toDesign(e.clientX, e.clientY), hitId(under));
  };

  const editingEl = p.editing ? els.find((x) => x.id === p.editing) as TextEl | undefined : undefined;

  return (
    <div ref={wrap} data-testid="ds-canvas" className={`relative min-h-0 min-w-0 flex-1 overflow-auto bg-canvas scroll-thin ${space ? 'cursor-grab' : ''}`}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick} onWheel={onWheel} onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); }} onDrop={onDrop}>
      <div className="relative" style={{ width: W + PAD * 2, height: H + PAD * 2, minWidth: '100%', minHeight: '100%' }}>
        <div className="absolute" style={{ left: `max(${PAD}px, calc(50% - ${W / 2}px))`, top: `max(${PAD}px, calc(50% - ${H / 2}px))`, width: W, height: H }}>
          {p.rulers && <Rulers w={d.w} h={d.h} zoom={zoom} />}
          <div ref={layer} className="absolute inset-0 shadow-[0_2px_16px_rgba(0,0,0,0.18)] checker [&>svg]:block" style={{ touchAction: 'none' }} dangerouslySetInnerHTML={{ __html: svg }} />
          {p.grid && <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: 'linear-gradient(to right, rgba(99,102,241,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(99,102,241,0.18) 1px, transparent 1px)', backgroundSize: `${gridStep(zoom) * zoom}px ${gridStep(zoom) * zoom}px` }} />}
          <div className="pointer-events-none absolute inset-0">
            {selEls.map((x) => <Outline key={x.id} el={x} zoom={zoom} />)}
            {selBounds && !p.editing && (single
              ? <Frame x={single.x} y={single.y} w={single.w} h={single.h} rot={single.rot} zoom={zoom} handles={handlesFor(single)} locked={anyLocked} onHandle={startHandle} />
              : <Frame x={selBounds.x} y={selBounds.y} w={selBounds.w} h={selBounds.h} rot={0} zoom={zoom} handles={['nw', 'ne', 'se', 'sw']} dashed locked={anyLocked} onHandle={startHandle} />)}
            {guides.map((g, i) => g.axis === 'x'
              ? <div key={i} className="absolute top-0 h-full w-px bg-pink-500" style={{ left: g.at * zoom }} />
              : <div key={i} className="absolute left-0 h-px w-full bg-pink-500" style={{ top: g.at * zoom }} />)}
            {marquee && <div className="absolute border border-accent bg-accent/10" style={{ left: marquee.x * zoom, top: marquee.y * zoom, width: marquee.w * zoom, height: marquee.h * zoom }} />}
          </div>
          {editingEl && <TextEditor el={editingEl} zoom={zoom} onChange={(text) => p.change(patchEls(page, [editingEl.id], (x) => fitText({ ...(x as TextEl), text })), true)} onDone={() => p.setEditing(null)} />}
        </div>
      </div>
    </div>
  );
}

const gridStep = (zoom: number) => [10, 20, 25, 50, 100, 200].find((s) => s * zoom >= 24) ?? 200;
const handlesFor = (e: El): Handle[] => (e.type === 'line' ? ['e', 'w'] : e.type === 'text' ? ['nw', 'ne', 'e', 'se', 'sw', 'w'] : HANDLES);

function Outline({ el, zoom }: { el: El; zoom: number }) {
  return <div className="absolute border border-accent/60" style={{ left: el.x * zoom, top: el.y * zoom, width: el.w * zoom, height: el.h * zoom, transform: el.rot ? `rotate(${el.rot}deg)` : undefined }} />;
}

function Frame({ x, y, w, h, rot: r, zoom, handles, dashed, locked, onHandle }: { x: number; y: number; w: number; h: number; rot: number; zoom: number; handles: Handle[]; dashed?: boolean; locked: boolean; onHandle: (e: React.PointerEvent, h: Handle | 'rotate') => void }) {
  return (
    <div className={`absolute border-2 ${dashed ? 'border-dashed' : ''} ${locked ? 'border-fg-subtle' : 'border-accent'}`} data-testid="ds-selection"
      style={{ left: x * zoom - 1, top: y * zoom - 1, width: w * zoom + 2, height: h * zoom + 2, transform: r ? `rotate(${r}deg)` : undefined }}>
      {!locked && handles.map((h) => {
        const p = hpos(h);
        return <div key={h} data-handle={h} aria-hidden onPointerDown={(e) => onHandle(e, h)}
          className="pointer-events-auto absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-white shadow touch-none sm:h-2.5 sm:w-2.5"
          style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, cursor: CURSOR[h] }} />;
      })}
      {!locked && <div data-handle="rotate" aria-hidden onPointerDown={(e) => onHandle(e, 'rotate')} title="Rotate (Shift: 15° steps)"
        className="pointer-events-auto absolute left-1/2 top-full mt-4 flex h-5 w-5 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border border-line-strong bg-white text-[11px] text-fg shadow touch-none">↻</div>}
    </div>
  );
}

function Rulers({ w, h, zoom }: { w: number; h: number; zoom: number }) {
  const step = [10, 20, 50, 100, 200, 500, 1000].find((s) => s * zoom >= 48) ?? 1000;
  const xs: number[] = [], ys: number[] = [];
  for (let v = 0; v <= w; v += step) xs.push(v);
  for (let v = 0; v <= h; v += step) ys.push(v);
  return (
    <div className="pointer-events-none select-none text-[9px] text-fg-subtle" aria-hidden>
      <div className="absolute -top-5 left-0 h-4 border-b border-line" style={{ width: w * zoom }}>
        {xs.map((v) => <span key={v} className="absolute bottom-0 h-2 border-l border-line-strong pl-0.5 leading-none" style={{ left: v * zoom }}><span className="relative -top-2">{v}</span></span>)}
      </div>
      <div className="absolute -left-5 top-0 w-4 border-r border-line" style={{ height: h * zoom }}>
        {ys.map((v) => <span key={v} className="absolute right-0 w-2 border-t border-line-strong" style={{ top: v * zoom }}><span className="absolute -left-3 top-0 origin-top-left -rotate-90 leading-none">{v}</span></span>)}
      </div>
    </div>
  );
}

function TextEditor({ el, zoom, onChange, onDone }: { el: TextEl; zoom: number; onChange: (t: string) => void; onDone: () => void }) {
  const ref = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => { const t = ref.current; if (t) { t.focus(); t.select(); } }, []);
  return (
    <textarea ref={ref} aria-label="Edit text" data-testid="ds-text-editor" value={el.text} onChange={(e) => onChange(e.target.value)}
      onBlur={onDone} onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); onDone(); } e.stopPropagation(); }}
      className="absolute resize-none overflow-hidden border-0 bg-transparent p-0 outline outline-2 outline-accent"
      style={{
        left: el.x * zoom, top: el.y * zoom, width: el.w * zoom, height: Math.max(el.h, el.size * el.lineHeight) * zoom + 4,
        transform: el.rot ? `rotate(${el.rot}deg)` : undefined, fontFamily: fontStack(el.font), fontSize: el.size * zoom, fontWeight: el.weight,
        fontStyle: el.italic ? 'italic' : 'normal', lineHeight: el.lineHeight, letterSpacing: `${el.letterSpacing}em`, textAlign: el.align,
        color: solid(el.color), textTransform: el.upper ? 'uppercase' : 'none', caretColor: '#6366f1',
      }} />
  );
}
