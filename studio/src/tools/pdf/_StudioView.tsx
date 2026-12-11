import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, IconButton, Kbd, Segmented, Select, TextInput } from '~/components/ui';
import { cn, copyBlob, download } from '~/lib/util';
import { FILE_TYPES, saveFileAs } from '~/platform/files';
import { hostFileToFile, useLaunchFile } from '~/platform/host';
import { SCREEN_SECRET_KEY, useScreenState } from '~/state/screenState';
import { fileNames, isRec, numIn, oneOf, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import * as J from './_pdfjs';
import { pageSizes as pageSizes_ } from './_limits';
import { MM } from './_pages';
import { isBackendDown, pdfBackend, type PageRect } from './_backend';
import { changedValues, type FieldInfo, type FieldValue, type FormValues } from './_forms';
import { FieldBoxes, FieldList } from './_formUi';
import { buildQueries, DEVICE_REASON, describeOutcome, findText, PATTERNS, type Engine, type RedactOutcome } from './_redact';
import { clampRect, History, layoutColumn, moveItem, normRect, toOutputRect, toPagePoint, visibleRect, type Annot, type PageState, type Rect } from './_studioSave';
import { addToLibrary, copyToPages, DATE_FORMATS, formatDate, handleAngle, loadLibrary, normAngle, remembers, rotatedCorners, saveLibrary, type SavedSig, type SigKind } from './_signatures';
import { SignPad } from './_SignPad';

type ToolId = 'select' | 'text' | 'draw' | 'highlight' | 'sign' | 'redact' | 'crop' | 'capture' | 'form' | 'certify';
type Zoom = number | 'width' | 'page';
interface Size { w: number; h: number }
interface Loaded { name: string; bytes: Uint8Array; pdf: J.PDFDocumentProxy; sizes: Size[]; fields: FieldInfo[] }
interface CertForm { file: File | null; password: string; name: string; reason: string; location: string; tsa: string; picture: boolean }
interface Hit { page: string; src: number; rect: Rect }
interface Snapshot { pages: PageState[]; annots: Annot[] }
interface Region { page: string; rect: Rect }
type Drag =
  | { kind: 'annot'; id: string; start: { x: number; y: number }; orig: Annot; resize: boolean; saved: boolean }
  | { kind: 'rotate'; id: string; orig: Annot; saved: boolean }
  | { kind: 'region'; start: { x: number; y: number }; orig: Rect; corner: number }
  | { kind: 'new-region'; start: { x: number; y: number } };

const TOOLS: { value: ToolId; label: string; key: string }[] = [
  { value: 'select', label: 'Select', key: 'V' }, { value: 'text', label: 'Text', key: 'T' }, { value: 'draw', label: 'Draw', key: 'D' },
  { value: 'highlight', label: 'Highlight', key: 'H' }, { value: 'sign', label: 'Sign', key: 'S' }, { value: 'redact', label: 'Redact', key: 'X' },
  { value: 'crop', label: 'Crop', key: 'C' }, { value: 'capture', label: 'Capture', key: 'A' }, { value: 'form', label: 'Form', key: 'F' }, { value: 'certify', label: 'Certificate', key: 'K' },
];
const START: Record<string, ToolId> = { 'pdf-editor': 'text', 'pdf-annotate': 'draw', 'pdf-sign': 'sign', 'sign-pdf': 'sign', 'esign-pdf': 'sign', 'add-signature-to-pdf': 'sign', 'fill-and-sign': 'sign', 'pdf-redact': 'redact', 'pdf-crop': 'crop', 'pdf-screenshot': 'capture',
  'pdf-studio-form': 'form', 'pdf-search-redact-studio': 'redact', 'pdf-sign-certificate-place': 'certify' };
const FIND_KINDS = [{ value: 'text', label: 'Word or phrase' }, ...Object.entries(PATTERNS).map(([value, p]) => ({ value, label: p.label })), { value: 'regex', label: 'Pattern (regex)' }];
const METHODS: { value: Engine; label: string }[] = [{ value: 'auto', label: 'Remove text (backend), else picture' }, { value: 'backend', label: 'Remove text: Devvy backend only' }, { value: 'device', label: 'Page becomes a picture: this device' }];
const HINTS: Record<ToolId, string> = {
  select: 'Click an item to select it. Drag to move, use the corner to resize, arrow keys to nudge, Delete to remove.',
  text: 'Click on the page where the text should start.',
  draw: 'Drag on the page to draw.',
  highlight: 'Drag across the area to highlight.',
  sign: 'Pick a signature, initials or the date, then click on the page to place it. Drag it, its corner or its round handle to move, resize or turn it.',
  redact: 'Drag over what must be hidden, or search below to mark every match. Nothing is removed until you save.',
  crop: 'Drag on the page to mark the area to keep, adjust it with the corners or the numbers, then apply.',
  capture: 'Drag on the page to mark an area, or leave it empty for the whole page, then save or copy the picture.',
  form: 'Fill in the fields in the panel on the right, or click a field on the page.',
  certify: 'Choose a certificate, then drag on a page where the visible signature should go, or leave it out for an invisible one.',
};
const SHORTCUTS: [string, string][] = [
  ['V T D H S X C A', 'Select, Text, Draw, Highlight, Sign, Redact, Crop, Capture'], ['F K', 'Fill form fields, Sign with a certificate'],
  ['← →  PgUp PgDn', 'Previous and next page'], ['Home  End', 'First and last page'], ['↑ ↓  Space', 'Scroll'],
  ['+  −', 'Zoom in and out (also Ctrl or ⌘ with the wheel)'], ['⌘0  ⌘1  ⌘2', 'Fit page, actual size, fit width'],
  ['⌘Z  ⇧⌘Z', 'Undo and redo'], ['⌘S', 'Save the PDF'], ['⌘F', 'Find in the document'], ['Enter  ⇧Enter', 'Next and previous match'],
  ['R  ⇧R', 'Rotate the current page right or left'], ['Delete', 'Remove the selected item'], ['Arrows', 'Nudge the selected item (Shift for 10 pt)'],
  ['G', 'Page grid'], ['P', 'Present full screen'], ['Esc', 'Deselect or go back to Select'], ['?', 'This list'],
];
const GAP = 16, PAD = 24;
let seq = 0;
const uid = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const isRect = (a: Annot): a is Extract<Annot, { w: number }> => a.type === 'highlight' || a.type === 'redact' || a.type === 'image';

function bounds(a: Annot): Rect {
  if (a.type === 'text') { const lines = a.text.split('\n'); return { x: a.x, y: a.y, w: Math.max(...lines.map((l) => l.length), 1) * a.size * 0.52, h: lines.length * a.size * 1.2 }; }
  if (a.type === 'draw') {
    const xs = a.points.map((p) => p.x), ys = a.points.map((p) => p.y);
    return { x: Math.min(...xs) - a.width, y: Math.min(...ys) - a.width, w: Math.max(...xs) - Math.min(...xs) + 2 * a.width, h: Math.max(...ys) - Math.min(...ys) + 2 * a.width };
  }
  if (a.type === 'image' && a.rot) {
    const c = rotatedCorners(a, a.rot), xs = c.map((p) => p.x), ys = c.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  return normRect(a);
}
function shift(a: Annot, dx: number, dy: number): Annot {
  if (a.type === 'draw') return { ...a, points: a.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  return { ...a, x: a.x + dx, y: a.y + dy };
}

/** One page drawn by pdf.js. `scale` is CSS pixels per point; the canvas itself is sharper on dense screens. */
const PageCanvas = memo(function PageCanvas({ pdf, src, scale }: { pdf: J.PDFDocumentProxy; src: number; scale: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let dead = false;
    let task: { cancel(): void; promise: Promise<unknown> } | null = null;
    const timer = setTimeout(async () => {
      try {
        const page = await pdf.getPage(src + 1);
        if (dead) return;
        const k = scale * Math.min(3, window.devicePixelRatio || 1);
        const one = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(k, Math.sqrt(40_000_000 / (one.width * one.height))) });
        const off = document.createElement('canvas');
        off.width = Math.max(1, Math.floor(viewport.width)); off.height = Math.max(1, Math.floor(viewport.height));
        task = page.render({ canvas: off, canvasContext: off.getContext('2d')!, viewport, background: '#ffffff' });
        await task.promise;
        const c = ref.current;
        if (dead || !c) return;
        c.width = off.width; c.height = off.height;
        c.getContext('2d')!.drawImage(off, 0, 0);
      } catch { /* cancelled or unreadable page */ }
    }, 60);
    return () => { dead = true; clearTimeout(timer); task?.cancel(); };
  }, [pdf, src, scale]);
  return <canvas ref={ref} className="block h-full w-full bg-white" />;
});

/** An annotation as SVG. `live` adds nothing by itself; handlers come through `props`. */
function shape(a: Annot, props: React.SVGAttributes<SVGElement> = {}) {
  const p = props as Record<string, unknown>;
  if (a.type === 'text') {
    return (
      <text key={a.id} {...p} x={a.x} y={a.y + a.size * 0.8} fontSize={a.size} fill={a.color} fontFamily="Helvetica, Arial, sans-serif" style={{ whiteSpace: 'pre', userSelect: 'none', ...(props.style ?? {}) }}>
        {a.text.split('\n').map((l, i) => <tspan key={i} x={a.x} dy={i ? a.size * 1.2 : 0}>{l || ' '}</tspan>)}
      </text>
    );
  }
  if (a.type === 'draw') {
    return a.points.length === 1
      ? <circle key={a.id} {...p} cx={a.points[0].x} cy={a.points[0].y} r={a.width / 2} fill={a.color} />
      : <polyline key={a.id} {...p} points={a.points.map((q) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join(' ')} fill="none" stroke={a.color} strokeWidth={a.width} strokeLinecap="round" strokeLinejoin="round" />;
  }
  const r = normRect(a);
  if (a.type === 'highlight') return <rect key={a.id} {...p} x={r.x} y={r.y} width={r.w} height={r.h} fill={a.color} opacity={0.4} style={{ mixBlendMode: 'multiply', ...(props.style ?? {}) }} />;
  if (a.type === 'image') return <image key={a.id} {...p} href={a.src} x={r.x} y={r.y} width={r.w} height={r.h} preserveAspectRatio="none" transform={a.rot ? `rotate(${a.rot} ${r.x + r.w / 2} ${r.y + r.h / 2})` : undefined} />;
  return <rect key={a.id} {...p} x={r.x} y={r.y} width={r.w} height={r.h} fill="#000" />;
}

/** Annotations as they will look once saved. Used wherever a page is shown without editing: thumbnails and slides. */
const AnnotLayer = memo(function AnnotLayer({ size, annots }: { size: Size; annots: Annot[] }) {
  if (!annots.length) return null;
  return <svg viewBox={`0 0 ${size.w} ${size.h}`} className="pointer-events-none absolute inset-0 h-full w-full">{annots.map((a) => shape(a))}</svg>;
});

/**
 * Places a page: the part in `view` is shown, turned by `rot`, at `scale` CSS pixels per point.
 * Children fill the whole (uncropped, unturned) page.
 */
function PageFrame({ size, view, rot, scale, className, style, children, boxRef }: {
  size: Size; view: Rect; rot: number; scale: number; className?: string; style?: React.CSSProperties; children: React.ReactNode; boxRef?: (el: HTMLDivElement | null) => void }) {
  const swap = rot % 180 !== 0;
  return (
    <div ref={boxRef} className={cn('relative shrink-0 overflow-hidden', className)} style={{ width: (swap ? view.h : view.w) * scale, height: (swap ? view.w : view.h) * scale, ...style }}>
      <div className="absolute left-1/2 top-1/2 overflow-hidden" style={{ width: view.w * scale, height: view.h * scale, transform: `translate(-50%,-50%) rotate(${rot}deg)` }}>
        <div className="absolute" style={{ left: -view.x * scale, top: -view.y * scale, width: size.w * scale, height: size.h * scale }}>{children}</div>
      </div>
    </div>
  );
}

const Thumb = memo(function Thumb({ url, size, page, width, label, active, annots, onOpen, onRotate, onDelete, drag, thumbRef }: {
  url?: string; size: Size; page: PageState; width: number; label: string; active: boolean; annots: Annot[];
  onOpen: () => void; onRotate: () => void; onDelete: () => void; thumbRef?: (el: HTMLDivElement | null) => void;
  drag: { onDragStart: (e: React.DragEvent) => void; onDragOver: (e: React.DragEvent) => void; onDrop: (e: React.DragEvent) => void; onDragEnd: () => void; over: boolean } }) {
  const view = visibleRect(page, size);
  const swap = page.rot % 180 !== 0;
  const dw = swap ? view.h : view.w, dh = swap ? view.w : view.h;
  const scale = Math.min(width / dw, (width * 1.6) / dh);
  return (
    <div ref={thumbRef} draggable onDragStart={drag.onDragStart} onDragOver={drag.onDragOver} onDrop={drag.onDrop} onDragEnd={drag.onDragEnd}
      className={cn('group relative flex cursor-grab flex-col items-center gap-1 rounded-lg p-1.5', drag.over && 'bg-accent/15 ring-1 ring-accent')}>
      <button type="button" onClick={onOpen} aria-label={`Open ${label}`} className={cn('rounded border bg-white shadow-sm', active ? 'border-accent ring-2 ring-accent/40' : 'border-line-strong')}>
        <PageFrame size={size} view={view} rot={page.rot} scale={scale} className="rounded-[3px]">
          {url && <img src={url} alt="" draggable={false} className="absolute inset-0 h-full w-full max-w-none" />}
          <AnnotLayer size={size} annots={annots} />
        </PageFrame>
      </button>
      <div className="flex items-center gap-1 text-2xs text-fg-muted">
        <span className={cn(active && 'font-medium text-accent')}>{label}</span>
        {annots.length > 0 && <span className="rounded bg-accent/15 px-1 text-accent" title="Items added to this page">{annots.length}</span>}
        {page.crop && <Icon name="Crop" size={10} className="text-accent" />}
      </div>
      <div className={cn('absolute right-1 top-1 gap-0.5 rounded-md border border-line bg-panel p-0.5 shadow group-hover:flex group-focus-within:flex', active ? 'flex' : 'hidden')}>
        <IconButton label="Rotate page" icon="RotateCw" size={13} className="h-6 w-6" onClick={onRotate} />
        <IconButton label="Delete page" icon="Trash2" size={13} className="h-6 w-6 hover:!text-danger" onClick={onDelete} />
      </div>
    </div>
  );
});

/** Full-window slide view with keyboard navigation. Shows pages as they are now, with unsaved edits. */
function Presenter({ doc, pages, annots, start, onClose }: { doc: Loaded; pages: PageState[]; annots: Annot[]; start: number; onClose: (at: number) => void }) {
  const [i, setI] = useState(start);
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const idx = useRef(i); idx.current = i;
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const el = ref.current!;
    el.focus();
    el.requestFullscreen?.().catch(() => { /* stays as an overlay */ });
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    const onFs = () => { if (!document.fullscreenElement) close.current(idx.current); };
    document.addEventListener('fullscreenchange', onFs);
    return () => { ro.disconnect(); document.removeEventListener('fullscreenchange', onFs); if (document.fullscreenElement === el) document.exitFullscreen?.().catch(() => {}); };
  }, []);
  const go = (n: number) => setI((v) => clamp(v + n, 0, pages.length - 1));
  const key = (e: React.KeyboardEvent) => {
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); go(1); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); go(-1); }
    else if (e.key === 'Home') setI(0);
    else if (e.key === 'End') setI(pages.length - 1);
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(i); }
  };
  const p = pages[i], s = doc.sizes[p.src], view = visibleRect(p, s), swap = p.rot % 180 !== 0;
  const scale = box.w ? Math.min(box.w / (swap ? view.h : view.w), box.h / (swap ? view.w : view.h)) : 0;
  const mine = useMemo(() => annots.filter((a) => a.page === p.id), [annots, p.id]);
  return (
    <div ref={ref} tabIndex={0} onKeyDown={key} className="fixed inset-0 z-[200] flex cursor-pointer items-center justify-center bg-black outline-none"
      onClick={(e) => go(e.clientX < window.innerWidth / 3 ? -1 : 1)}>
      {scale > 0 && (
        <PageFrame size={s} view={view} rot={p.rot} scale={scale}>
          <PageCanvas pdf={doc.pdf} src={p.src} scale={scale} />
          <AnnotLayer size={s} annots={mine} />
        </PageFrame>
      )}
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full bg-white/10 px-3 py-1 text-xs text-white/80 opacity-30 transition-opacity hover:opacity-100" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => go(-1)} aria-label="Previous slide"><Icon name="ChevronLeft" size={14} /></button>
        <span className="tabular-nums">{i + 1} / {pages.length}</span>
        <button type="button" onClick={() => go(1)} aria-label="Next slide"><Icon name="ChevronRight" size={14} /></button>
        <button type="button" onClick={() => onClose(i)} aria-label="Exit presentation"><Icon name="X" size={14} /></button>
      </div>
    </div>
  );
}

/** A length shown in millimetres and stored in points. Commits on Enter, blur or the arrow keys. */
function MmField({ label, value, onChange, onStart, min = -5000 }: { label: string; value: number; onChange: (pt: number) => void; onStart?: () => void; min?: number }) {
  const shown = (value / MM).toFixed(1);
  const [text, setText] = useState(shown);
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(shown); }, [shown]);
  const commit = (raw: string) => { const n = parseFloat(raw.replace(',', '.')); if (isFinite(n)) onChange(Math.max(min, n) * MM); };
  return (
    <label className="flex items-center gap-1 text-2xs text-fg-muted">{label}
      <TextInput type="number" step={0.5} className="w-[62px] tabular-nums" value={text} aria-label={`${label} in millimetres`}
        onFocus={() => { editing.current = true; onStart?.(); }}
        onChange={(e) => { setText(e.target.value); commit(e.target.value); }}
        onBlur={() => { editing.current = false; setText(shown); }}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </label>
  );
}
function RectFields({ rect, onChange, onStart, size = true }: { rect: Rect; onChange: (r: Rect) => void; onStart?: () => void; size?: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <MmField label="X" value={rect.x} onStart={onStart} onChange={(x) => onChange({ ...rect, x })} />
      <MmField label="Y" value={rect.y} onStart={onStart} onChange={(y) => onChange({ ...rect, y })} />
      {size && <MmField label="W" value={rect.w} min={0.5} onStart={onStart} onChange={(w) => onChange({ ...rect, w })} />}
      {size && <MmField label="H" value={rect.h} min={0.5} onStart={onStart} onChange={(h) => onChange({ ...rect, h })} />}
      <span className="text-2xs text-fg-subtle">mm</span>
    </div>
  );
}

const loadImage = (src: string) => new Promise<HTMLImageElement | null>((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });

/** Draw annotations onto a rendered page. `k` is canvas pixels per point. */
async function paintAnnots(ctx: CanvasRenderingContext2D, annots: Annot[], k: number) {
  for (const a of annots) {
    ctx.save();
    if (a.type === 'text') {
      ctx.font = `${a.size * k}px Helvetica, Arial, sans-serif`; ctx.fillStyle = a.color; ctx.textBaseline = 'alphabetic';
      a.text.split('\n').forEach((l, i) => ctx.fillText(l, a.x * k, (a.y + a.size * 0.8 + i * a.size * 1.2) * k));
    } else if (a.type === 'draw') {
      ctx.strokeStyle = ctx.fillStyle = a.color; ctx.lineWidth = a.width * k; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      if (a.points.length === 1) { ctx.arc(a.points[0].x * k, a.points[0].y * k, (a.width * k) / 2, 0, Math.PI * 2); ctx.fill(); }
      else { a.points.forEach((p, i) => (i ? ctx.lineTo(p.x * k, p.y * k) : ctx.moveTo(p.x * k, p.y * k))); ctx.stroke(); }
    } else {
      const r = normRect(a);
      if (a.type === 'highlight') { ctx.globalAlpha = 0.4; ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = a.color; ctx.fillRect(r.x * k, r.y * k, r.w * k, r.h * k); }
      else if (a.type === 'redact') { ctx.fillStyle = '#000'; ctx.fillRect(r.x * k, r.y * k, r.w * k, r.h * k); }
      else {
        const im = await loadImage(a.src);
        if (im) { ctx.translate((r.x + r.w / 2) * k, (r.y + r.h / 2) * k); ctx.rotate(((a.rot ?? 0) * Math.PI) / 180); ctx.drawImage(im, (-r.w / 2) * k, (-r.h / 2) * k, r.w * k, r.h * k); }
      }
    }
    ctx.restore();
  }
}

/** Pictures placed on pages are saved with the work only up to this many characters of image data in all. */
const PICTURE_BUDGET = 900_000;
interface Resume { name: string; count: number; pages: PageState[]; annots: Annot[]; form: FormValues; cur: number; dropped: number; signatures: number; missing: number }
function savedWork(s: Record<string, unknown>): Resume | null {
  const [name] = fileNames(s.file);
  if (!name) return null;
  const count = numIn(s.count, 0, 1e5, 0);
  const pages = (Array.isArray(s.pages) ? s.pages : []).filter((p): p is PageState => isRec(p) && typeof p.id === 'string' && Number.isInteger(p.src) && (p.src as number) >= 0 && (p.src as number) < count && typeof p.rot === 'number');
  const ids = new Set(pages.map((p) => p.id));
  const secret = isRec(s[SCREEN_SECRET_KEY]) && Array.isArray(s[SCREEN_SECRET_KEY].annots) ? s[SCREEN_SECRET_KEY].annots : [];
  const annots = [...(Array.isArray(s.annots) ? s.annots : []), ...secret].filter((a): a is Annot => isRec(a) && typeof a.id === 'string' && ids.has(a.page as string)
    && ['text', 'draw', 'highlight', 'image', 'redact'].includes(a.type as string) && (a.type === 'draw' ? Array.isArray(a.points) : typeof a.x === 'number' && typeof a.y === 'number'));
  const form = isRec(s.form) ? Object.fromEntries(Object.entries(s.form).filter(([, v]) => v === null || typeof v === 'string' || typeof v === 'boolean' || (Array.isArray(v) && v.every((x) => typeof x === 'string')))) as FormValues : {};
  const signatures = numIn(s.signatures, 0, 1e4, 0), dropped = numIn(s.droppedPictures, 0, 1e4, 0);
  return { name, count, pages, annots, form, cur: numIn(s.cur, 0, 1e5, 0), dropped, signatures, missing: secret.length ? 0 : signatures + dropped };
}
/** Signatures and initials stay with the tab (a copy of it has them); pictures are saved while they fit the budget. */
function splitWork(annots: Annot[]): { saved: Annot[]; secret: Annot[]; dropped: number } {
  const saved: Annot[] = [], secret: Annot[] = [];
  let used = 0, dropped = 0;
  for (const a of annots) {
    if (a.type !== 'image') { saved.push(a); continue; }
    if (a.kind === 'signature' || a.kind === 'initials') { secret.push(a); continue; }
    if (used + a.src.length <= PICTURE_BUDGET) { used += a.src.length; saved.push(a); } else { dropped++; secret.push(a); }
  }
  return { saved, secret, dropped };
}

export default function StudioView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [o0] = useState(() => (isRec(s0?.opts) ? s0.opts : {}));
  // The PDF is not saved: pages, edits and form values come back when the same file is opened again.
  const resume = useRef(s0 ? savedWork(s0) : null);
  const [doc, setDoc] = useState<Loaded | null>(null);
  const [pages, setPages] = useState<PageState[]>([]);
  const [annots, setAnnots] = useState<Annot[]>([]);
  const [cur, setCur] = useState(0);
  const [tool, setTool] = useState<ToolId>(() => oneOf(o0.tool, TOOLS.map((t) => t.value), START[entry ?? ''] ?? 'select'));
  const [grid, setGrid] = useState(() => (typeof o0.grid === 'boolean' ? o0.grid : entry === 'pdf-organizer'));
  const [zoom, setZoom] = useState<Zoom>('width');
  const [sel, setSel] = useState<string | null>(null);
  const [colors, setColors] = useState(() => pickOpts({ text: '#111111', draw: '#d92d20', highlight: '#ffe14d' }, o0.colors));
  const [sizes, setSizes] = useState(() => pickOpts({ text: 14, draw: 2 }, o0.sizes));
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<Annot | null>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const [editor, setEditor] = useState<{ page: string; id: string | null; x: number; y: number; value: string } | null>(null);
  const [library, setLibrary] = useState<SavedSig[]>(loadLibrary);
  const [keepSigs, setKeepSigs] = useState(remembers);
  const [activeSig, setActiveSig] = useState<string | null>(null);
  const [placeDate, setPlaceDate] = useState(false);
  const [dateFormat, setDateFormat] = useState(() => { try { return localStorage.getItem('devvy:sign:date-format') ?? 'iso'; } catch { return 'iso'; } });
  const [pad, setPad] = useState<SigKind | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [help, setHelp] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [hit, setHit] = useState(0);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [scrollTop, setScrollTop] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [capDpi, setCapDpi] = useState(() => (typeof o0.capDpi === 'string' ? o0.capDpi : '200'));
  const [capFormat, setCapFormat] = useState(() => (typeof o0.capFormat === 'string' ? o0.capFormat : 'png'));
  const [formValues, setFormValues] = useState<FormValues>({});
  const [activeField, setActiveField] = useState<string | null>(null);
  const [method, setMethod] = useState<Engine>(() => oneOf(o0.method, METHODS.map((m) => m.value), 'auto'));
  const [scrub, setScrub] = useState(() => pickOpts({ metadata: false, layers: false }, o0.scrub));
  const [findWhat, setFindWhat] = useState('');
  const [findKind, setFindKind] = useState(() => oneOf(o0.findKind, FIND_KINDS.map((k) => k.value), 'text'));
  const [cert, setCert] = useState<CertForm>({ file: null, password: '', name: '', reason: '', location: '', tsa: '', picture: false });
  const [, bump] = useState(0);
  const work = useMemo(() => splitWork(annots), [annots]);
  const r0 = resume.current;
  useScreenState(tabId, { opts: { tool, grid, colors, sizes, capDpi, capFormat, method, scrub, findKind },
    ...(doc ? { file: doc.name, count: doc.sizes.length, pages, annots: work.saved, droppedPictures: work.dropped || undefined, signatures: work.secret.length - work.dropped || undefined, form: changedValues(doc.fields, formValues), cur, [SCREEN_SECRET_KEY]: { annots: work.secret } }
      : r0 ? { file: r0.name, count: r0.count, pages: r0.pages, annots: splitWork(r0.annots).saved, form: r0.form, cur: r0.cur, droppedPictures: r0.dropped || undefined, signatures: r0.signatures || undefined, [SCREEN_SECRET_KEY]: { annots: splitWork(r0.annots).secret } } : {}) });
  const signature = library.find((s) => s.id === activeSig) ?? library.find((s) => s.kind === 'signature') ?? library[0] ?? null;

  const history = useRef(new History<Snapshot>());
  const state = useRef<Snapshot>({ pages, annots });
  state.current = { pages, annots };
  const fileRef = useRef<HTMLInputElement>(null);
  const certRef = useRef<HTMLInputElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const boxes = useRef(new Map<string, HTMLDivElement>());
  const thumbEls = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<Drag | null>(null);
  const textCache = useRef(new Map<number, Awaited<ReturnType<typeof J.pageItems>>>());
  const wantPresent = useRef(entry === 'pdf-presentation');
  const docRef = useRef<Loaded | null>(null);
  const editorRef = useRef(editor);
  const anchor = useRef({ page: 0, frac: 0 });
  const jump = useRef<{ page: number; offset: number } | null>(null);
  const jumpedAt = useRef(0);
  editorRef.current = editor;
  docRef.current = doc;

  useEffect(() => () => { if (docRef.current) void J.closePdf(docRef.current.pdf); }, []);
  useEffect(() => { if (doc) rootRef.current?.focus(); }, [doc]);
  useEffect(() => {
    const el = mainRef.current; if (!el) return;
    const measure = () => setViewport({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el); measure();
    return () => ro.disconnect();
  }, [doc, grid]);

  const remember = useCallback(() => { history.current.record(state.current); setDirty(true); bump((n) => n + 1); }, []);
  const restore = useCallback((snap: Snapshot | null) => {
    if (!snap) return;
    setPages(snap.pages); setAnnots(snap.annots); setSel(null); setRegion(null); setDirty(true);
    setCur((c) => clamp(c, 0, Math.max(0, snap.pages.length - 1)));
  }, []);
  const undo = useCallback(() => restore(history.current.undo(state.current)), [restore]);
  const redo = useCallback(() => restore(history.current.redo(state.current)), [restore]);

  const open = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setError(''); setNotice(''); setBusy('Opening');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pdf = await J.openPdf(bytes);
      let pageSizes: Size[];
      try { pageSizes = await pageSizes_(pdf, 'PDF Studio', (d, n) => setBusy(`Opening: page ${d.toLocaleString('en-US')} of ${n.toLocaleString('en-US')}`)); }
      catch (e) { void J.closePdf(pdf); throw e; }
      let fields: FieldInfo[] = [];
      try { const [P, F] = await Promise.all([import('./_pdf'), import('./_forms')]); fields = F.listFields(await P.loadDoc(bytes)); } catch { /* a PDF whose form cannot be read is still viewable */ }
      if (docRef.current) void J.closePdf(docRef.current.pdf);
      history.current.clear(); textCache.current.clear(); boxes.current.clear(); thumbEls.current.clear();
      anchor.current = { page: 0, frac: 0 };
      setDoc({ name: file.name, bytes, pdf, sizes: pageSizes, fields });
      const back = resume.current?.name === file.name && resume.current.count === pageSizes.length && resume.current.pages.length ? resume.current : null;
      resume.current = null;
      const names = new Set(fields.map((f) => f.name));
      setFormValues(back ? Object.fromEntries(Object.entries(back.form).filter(([k]) => names.has(k))) : {}); setActiveField(null);
      setPages(back ? back.pages : pageSizes.map((_, i) => ({ id: uid(), src: i, rot: 0 })));
      setAnnots(back ? back.annots : []); setCur(back ? Math.min(back.cur, back.pages.length - 1) : 0); setSel(null); setThumbs({}); setHits(null); setQuery(''); setDirty(!!back); setZoom('width'); setEditor(null); setRegion(null); setScrollTop(0);
      if (back) setNotice(`Your earlier changes to ${file.name} are back.${back.missing ? ` Signatures and large pictures are not kept in saved items: ${back.missing} to place again.` : ''}`);
      if (wantPresent.current) { wantPresent.current = false; setPresenting(true); }
    } catch (e) { setError((e as Error).message || 'This file could not be opened.'); }
    setBusy('');
  }, []);

  // A PDF the editor opened (VS Code extension). Edits are saved as a new file, as from the browser.
  useLaunchFile(tabId, (f) => { void open(hostFileToFile(f, 'application/pdf')); });

  // Thumbnails are drawn one at a time so a long document does not block the first page.
  useEffect(() => {
    if (!doc) return;
    let dead = false;
    (async () => {
      for (let i = 0; i < doc.sizes.length && !dead; i++) {
        try {
          const page = await doc.pdf.getPage(i + 1);
          const canvas = await J.renderPage(page, 220 / Math.max(doc.sizes[i].w, doc.sizes[i].h));
          if (dead) return;
          const url = canvas.toDataURL('image/jpeg', 0.75);
          canvas.width = canvas.height = 0;
          setThumbs((t) => ({ ...t, [i]: url }));
          if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0));
        } catch { /* a page that cannot be drawn keeps a blank thumbnail */ }
      }
    })();
    return () => { dead = true; };
  }, [doc]);

  // ---- Geometry: one scrolling column, only the pages near the viewport are mounted ----
  const dims = useMemo(() => pages.map((p) => {
    const size = doc ? doc.sizes[p.src] : { w: 1, h: 1 };
    const view = visibleRect(p, size), swap = p.rot % 180 !== 0;
    return { size, view, w: swap ? view.h : view.w, h: swap ? view.w : view.h };
  }), [pages, doc]);
  const maxW = useMemo(() => Math.max(1, ...dims.map((d) => d.w)), [dims]);
  const maxH = useMemo(() => Math.max(1, ...dims.map((d) => d.h)), [dims]);
  const fitWidth = viewport.w > 80 ? clamp((viewport.w - 2 * PAD) / maxW, 0.1, 8) : 1;
  const fitPage = viewport.w > 80 && viewport.h > 80 ? clamp(Math.min((viewport.w - 2 * PAD) / maxW, (viewport.h - 2 * PAD) / maxH), 0.1, 8) : fitWidth;
  const scale = zoom === 'width' ? fitWidth : zoom === 'page' ? fitPage : zoom;
  const column = useMemo(() => layoutColumn(dims.map((d) => d.h * scale), GAP, PAD), [dims, scale]);
  const columnW = Math.max(viewport.w, maxW * scale + 2 * PAD);
  const [first, last] = column.visible(scrollTop, viewport.h || 800, 800);

  const goTo = useCallback((i: number, offset = 0) => {
    const n = clamp(i, 0, Math.max(0, state.current.pages.length - 1));
    jump.current = { page: n, offset };
    setCur(n); setSel(null); bump((k) => k + 1);
  }, []);

  // Keep the same spot in view when the zoom or the page list changes, and carry out page jumps.
  useLayoutEffect(() => {
    const el = mainRef.current;
    if (!el || grid || !column.tops.length) return;
    const j = jump.current;
    if (j) {
      jump.current = null;
      jumpedAt.current = performance.now();
      const at = Math.min(j.page, column.tops.length - 1);
      el.scrollTop = Math.max(0, column.tops[at] - PAD / 2 + j.offset * scale);
      const top = column.pageAt(el.scrollTop, 0);
      anchor.current = { page: top, frac: (el.scrollTop - column.tops[top]) / Math.max(1, dims[top].h * scale) };
    } else {
      const a = anchor.current, i = Math.min(a.page, column.tops.length - 1);
      el.scrollTop = Math.max(0, column.tops[i] + a.frac * dims[i].h * scale);
    }
    setScrollTop(el.scrollTop);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [column, grid, jump.current]);

  const onScroll = useCallback(() => {
    const el = mainRef.current;
    if (!el || !column.tops.length) return;
    const top = el.scrollTop;
    const i = column.pageAt(top, 0);
    anchor.current = { page: i, frac: (top - column.tops[i]) / Math.max(1, dims[i].h * scale) };
    setScrollTop(top);
    // Right after a jump the requested page stays current, even when it is too short to reach the reading line.
    if (performance.now() - jumpedAt.current < 250) return;
    const now = column.pageAt(top, el.clientHeight * 0.4);
    setCur((c) => (c === now ? c : now));
  }, [column, dims, scale]);

  // Ctrl or ⌘ with the wheel zooms. React's wheel listener is passive, so this one is attached by hand.
  const scaleRef = useRef(scale); scaleRef.current = scale;
  useEffect(() => {
    const el = mainRef.current;
    if (!el || grid) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(clamp(scaleRef.current * Math.exp(-e.deltaY * 0.0025), 0.1, 8));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [doc, grid]);

  useEffect(() => { const id = pages[cur]?.id; if (id) thumbEls.current.get(id)?.scrollIntoView({ block: 'nearest' }); }, [cur, pages]);

  const page = pages[cur];
  const byPage = useMemo(() => { const m = new Map<string, Annot[]>(); annots.forEach((a) => { const l = m.get(a.page); if (l) l.push(a); else m.set(a.page, [a]); }); return m; }, [annots]);
  const NONE = useMemo<Annot[]>(() => [], []);

  const rotate = (i: number, by = 90) => { remember(); setPages((ps) => ps.map((p, k) => (k === i ? { ...p, rot: (((p.rot + by) % 360) + 360) % 360 } : p))); };
  const remove = (i: number) => {
    if (pages.length <= 1) { setError('A PDF needs at least one page.'); return; }
    remember();
    const id = pages[i].id;
    setPages((ps) => ps.filter((_, k) => k !== i));
    setAnnots((as) => as.filter((a) => a.page !== id));
    setRegion((r) => (r?.page === id ? null : r));
    setCur((c) => clamp(c > i ? c - 1 : c, 0, pages.length - 2));
  };
  const reorder = (from: number, to: number) => {
    if (from === to) return;
    remember();
    const id = pages[cur]?.id;
    const next = moveItem(pages, from, to);
    setPages(next);
    const at = Math.max(0, next.findIndex((p) => p.id === id));
    jump.current = { page: at, offset: 0 };
    setCur(at);
  };
  const dragProps = (i: number) => ({
    over: dragOver === i && dragFrom !== null && dragFrom !== i,
    onDragStart: (e: React.DragEvent) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); },
    onDragOver: (e: React.DragEvent) => { if (dragFrom === null) return; e.preventDefault(); setDragOver(i); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); if (dragFrom !== null) reorder(dragFrom, i); setDragFrom(null); setDragOver(null); },
    onDragEnd: () => { setDragFrom(null); setDragOver(null); },
  });

  /** Pointer position in page points for page `i`, whatever its rotation, crop and zoom. */
  const point = (e: { clientX: number; clientY: number }, i: number) => {
    const p = pages[i], d = dims[i];
    const r = boxes.current.get(p.id)!.getBoundingClientRect();
    return toPagePoint(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), p.rot, scale, d.size.w, d.size.h, d.view.x + d.view.w / 2, d.view.y + d.view.h / 2);
  };

  const commitEditor = () => {
    const ed = editorRef.current;
    if (!ed) return;
    editorRef.current = null; // a blur that follows must not commit a second time
    const value = ed.value.replace(/\s+$/, '');
    if (ed.id) {
      remember();
      setAnnots((as) => (value ? as.map((a) => (a.id === ed.id && a.type === 'text' ? { ...a, text: value } : a)) : as.filter((a) => a.id !== ed.id)));
    } else if (value) {
      remember();
      const id = uid();
      setAnnots((as) => [...as, { id, page: ed.page, type: 'text', x: ed.x, y: ed.y, text: value, size: sizes.text, color: colors.text }]);
      setSel(id);
    }
    setEditor(null);
  };

  const onDown = (e: React.PointerEvent, i: number) => {
    const pg = pages[i];
    if (!pg || e.button !== 0) return;
    if (editor) { commitEditor(); return; }
    if (i !== cur) setCur(i);
    const p = point(e, i);
    if (tool === 'select' || tool === 'form') { setSel(null); return; }
    if (tool === 'text') {
      // Without this the browser, after the pointer goes down, moves focus to the focusable studio root: the new text box blurs at once and closes empty.
      e.preventDefault();
      setEditor({ page: pg.id, id: null, x: p.x, y: p.y - sizes.text * 0.6, value: '' });
      return;
    }
    if (tool === 'sign') {
      e.preventDefault();
      if (placeDate) {
        remember();
        const id = uid(), size = sizes.text;
        setAnnots((as) => [...as, { id, page: pg.id, type: 'text', x: p.x, y: p.y - size * 0.6, text: formatDate(new Date(), dateFormat), size, color: colors.text }]);
        setSel(id); setPlaceDate(false);
        return;
      }
      if (!signature) { setPad('signature'); return; }
      remember();
      const w = Math.min(signature.kind === 'initials' ? 70 : 170, dims[i].view.w * 0.4), h = (w * signature.h) / signature.w, id = uid();
      setAnnots((as) => [...as, { id, page: pg.id, type: 'image', kind: signature.kind, src: signature.src, x: p.x - w / 2, y: p.y - h / 2, w, h }]);
      setSel(id); setTool('select');
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === 'crop' || tool === 'capture' || tool === 'certify') { drag.current = { kind: 'new-region', start: p }; setRegion({ page: pg.id, rect: { x: p.x, y: p.y, w: 0, h: 0 } }); return; }
    if (tool === 'draw') setDraft({ id: uid(), page: pg.id, type: 'draw', points: [p], color: colors.draw, width: sizes.draw });
    else if (tool === 'highlight') setDraft({ id: uid(), page: pg.id, type: 'highlight', x: p.x, y: p.y, w: 0, h: 0, color: colors.highlight });
    else setDraft({ id: uid(), page: pg.id, type: 'redact', x: p.x, y: p.y, w: 0, h: 0 });
  };
  const onMove = (e: React.PointerEvent, i: number) => {
    const d = drag.current;
    if (d) {
      const p = point(e, i);
      if (d.kind === 'rotate') {
        if (!d.saved) { d.saved = true; remember(); }
        const angle = handleAngle(d.orig as Rect, p, e.shiftKey ? 15 : 0);
        setAnnots((as) => as.map((a) => (a.id === d.id && a.type === 'image' ? { ...a, rot: angle } : a)));
        return;
      }
      const dx = p.x - d.start.x, dy = p.y - d.start.y;
      if (d.kind === 'new-region') { setRegion({ page: pages[i].id, rect: { x: d.start.x, y: d.start.y, w: dx, h: dy } }); return; }
      if (d.kind === 'region') {
        const o = d.orig, s = dims[i].size;
        let r: Rect;
        if (d.corner < 0) r = { ...o, x: clamp(o.x + dx, 0, s.w - o.w), y: clamp(o.y + dy, 0, s.h - o.h) };
        else {
          const left = d.corner === 0 || d.corner === 3, top = d.corner === 0 || d.corner === 1;
          const x0 = left ? o.x + dx : o.x, x1 = left ? o.x + o.w : o.x + o.w + dx, y0 = top ? o.y + dy : o.y, y1 = top ? o.y + o.h : o.y + o.h + dy;
          r = clampRect({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, s.w, s.h);
        }
        setRegion({ page: pages[i].id, rect: r });
        return;
      }
      if (!d.saved) { if (Math.hypot(dx, dy) * scale < 2) return; d.saved = true; remember(); }
      setAnnots((as) => as.map((a) => {
        if (a.id !== d.id) return a;
        if (!d.resize) return shift(d.orig, dx, dy);
        if (d.orig.type === 'image') { const o = d.orig; const w = Math.max(12, o.w + dx); return { ...o, w, h: (w * o.h) / o.w }; }
        if (d.orig.type === 'highlight' || d.orig.type === 'redact') { const o = normRect(d.orig); return { ...d.orig, ...o, w: Math.max(4, o.w + dx), h: Math.max(4, o.h + dy) }; }
        if (d.orig.type === 'text') return { ...d.orig, size: clamp(Math.round(d.orig.size + dy / 2), 6, 144) };
        return a;
      }));
      return;
    }
    if (!draft) return;
    const p = point(e, i);
    if (draft.type === 'draw') { const end = draft.points[draft.points.length - 1]; if (Math.hypot(p.x - end.x, p.y - end.y) * scale > 1.5) setDraft({ ...draft, points: [...draft.points, p] }); }
    else if (draft.type === 'highlight' || draft.type === 'redact') setDraft({ ...draft, w: p.x - draft.x, h: p.y - draft.y });
  };
  const onUp = (i: number) => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'new-region') {
      setRegion((r) => {
        if (!r) return null;
        const n = normRect(r.rect);
        return n.w < 4 || n.h < 4 ? null : { page: r.page, rect: clampRect(n, dims[i].size.w, dims[i].size.h) };
      });
      return;
    }
    if (!draft) return;
    const made = draft;
    setDraft(null);
    if (made.type === 'draw' ? made.points.length < 1 : (made.type === 'highlight' || made.type === 'redact') && (Math.abs(made.w) < 3 || Math.abs(made.h) < 3)) return;
    remember();
    setAnnots((as) => [...as, made.type === 'highlight' || made.type === 'redact' ? { ...made, ...normRect(made) } : made]);
    if (made.type !== 'draw') setSel(made.id);
  };
  const capture = (e: React.PointerEvent) => { (e.currentTarget as Element).closest('svg')?.setPointerCapture(e.pointerId); };
  const grab = (e: React.PointerEvent, a: Annot, i: number, resize = false) => {
    if (tool !== 'select' || e.button !== 0) return;
    e.stopPropagation();
    if (editor) commitEditor();
    capture(e);
    setSel(a.id);
    if (i !== cur) setCur(i);
    drag.current = { kind: 'annot', id: a.id, start: point(e, i), orig: a, resize, saved: false };
  };
  const grabRotate = (e: React.PointerEvent, a: Annot, i: number) => {
    if (e.button !== 0 || a.type !== 'image') return;
    e.stopPropagation();
    capture(e);
    if (i !== cur) setCur(i);
    drag.current = { kind: 'rotate', id: a.id, orig: a, saved: false };
  };
  const grabRegion = (e: React.PointerEvent, i: number, corner: number) => {
    if (e.button !== 0 || !region) return;
    e.stopPropagation();
    capture(e);
    drag.current = { kind: 'region', start: point(e, i), orig: region.rect, corner };
  };
  const deleteSelected = () => { if (!sel) return; remember(); setAnnots((as) => as.filter((a) => a.id !== sel)); setSel(null); };
  const pickTool = (t: ToolId) => { if (editor) commitEditor(); setTool(t); setSel(null); setRegion(null); setGrid(false); setPlaceDate(false); if (t === 'sign' && !signature) setPad('signature'); };
  const useSig = (sig: SavedSig, keep: boolean) => {
    const next = addToLibrary(library, sig);
    setLibrary(next); setKeepSigs(keep); setActiveSig(sig.id);
    if (!saveLibrary(next, keep)) setNotice('Your signatures are too large to keep in this browser. They work until you close this tab.');
    setPad(null); setPlaceDate(false); setTool('sign'); rootRef.current?.focus();
  };
  const forgetSig = (id: string) => {
    const next = library.filter((s) => s.id !== id);
    setLibrary(next); saveLibrary(next, keepSigs);
    if (activeSig === id) setActiveSig(null);
  };
  const toggleKeep = (keep: boolean) => { setKeepSigs(keep); saveLibrary(library, keep); setNotice(keep ? 'Your signatures and initials are kept in this browser for next time.' : 'Signatures are no longer kept in this browser; the ones kept were deleted.'); };

  const applyCrop = (all: boolean) => {
    if (!region || !doc) return;
    remember();
    setPages((ps) => ps.map((p) => (all || p.id === region.page ? { ...p, crop: clampRect(region.rect, doc.sizes[p.src].w, doc.sizes[p.src].h) } : p)));
    setRegion(null);
    setNotice(all ? `All ${pages.length} pages are cropped to the marked area. Undo brings the full pages back.` : '');
  };
  const clearCrop = (all: boolean) => {
    remember();
    setPages((ps) => ps.map((p, k) => ((all || k === cur) && p.crop ? { ...p, crop: undefined } : p)));
  };

  const takeCapture = async (how: 'save' | 'copy') => {
    if (!doc) return;
    const i = region ? Math.max(0, pages.findIndex((p) => p.id === region.page)) : cur;
    const pg = pages[i];
    if (!pg) return;
    setError(''); setBusy('Rendering');
    try {
      const size = doc.sizes[pg.src];
      const area = region ? clampRect(region.rect, size.w, size.h, 1) : visibleRect(pg, size);
      const k = Math.min(Number(capDpi) / 72, Math.sqrt(80_000_000 / (size.w * size.h)));
      const full = await J.renderPage(await doc.pdf.getPage(pg.src + 1), k);
      await paintAnnots(full.getContext('2d')!, byPage.get(pg.id) ?? [], k);
      const w = Math.max(1, Math.round(area.w * k)), h = Math.max(1, Math.round(area.h * k));
      const out = document.createElement('canvas');
      const turn = pg.rot % 180 !== 0;
      out.width = turn ? h : w; out.height = turn ? w : h;
      const c = out.getContext('2d')!;
      if (capFormat === 'jpg') { c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height); }
      c.translate(out.width / 2, out.height / 2); c.rotate((pg.rot * Math.PI) / 180);
      c.drawImage(full, Math.round(area.x * k), Math.round(area.y * k), w, h, -w / 2, -h / 2, w, h);
      const blob = await J.canvasToBlob(out, how === 'copy' || capFormat === 'png' ? 'image/png' : 'image/jpeg', 0.92);
      full.width = full.height = 0;
      if (how === 'copy') { await copyBlob(blob); setNotice(`Copied a ${out.width} × ${out.height} px picture of page ${i + 1}.`); }
      else download(blob, `${doc.name.replace(/\.pdf$/i, '')}-page-${i + 1}${region ? '-area' : ''}.${capFormat === 'png' ? 'png' : 'jpg'}`);
    } catch (e) { setError((e as Error).message || 'The picture could not be made.'); }
    setBusy('');
  };

  const runSearch = async (dir = 1) => {
    if (!doc) return;
    const q = query.trim().toLowerCase();
    if (!q) { setHits(null); return; }
    const show = (h: Hit) => { setGrid(false); goTo(Math.max(0, pages.findIndex((p) => p.id === h.page)), Math.max(0, h.rect.y - (pages.find((p) => p.id === h.page)?.crop?.y ?? 0) - 60)); };
    if (hits && hits.length && (hits as Hit[] & { q?: string }).q === q) {
      const n = (hit + dir + hits.length) % hits.length;
      setHit(n); show(hits[n]);
      return;
    }
    setBusy('Searching');
    const found: Hit[] & { q?: string } = [];
    try {
      for (const p of pages) {
        let t = textCache.current.get(p.src);
        if (!t) { t = await J.pageItems(await doc.pdf.getPage(p.src + 1)); textCache.current.set(p.src, t); }
        for (const it of t.items) {
          const low = it.str.toLowerCase();
          for (let at = low.indexOf(q); at !== -1; at = low.indexOf(q, at + q.length)) {
            const len = Math.max(1, it.str.length);
            found.push({ page: p.id, src: p.src, rect: { x: it.x + (it.width * at) / len, y: it.y, w: (it.width * q.length) / len, h: it.height * 1.15 } });
          }
        }
      }
    } catch { setError('The text of this PDF could not be read.'); }
    found.q = q;
    setHits(found); setHit(0); setBusy('');
    if (found.length) show(found[0]);
  };

  /**
   * The edited PDF. Order matters: form values are drawn in first, then redactions are carried out on that file
   * (on the backend when it is used), and last the pages are put in order with everything else drawn on.
   */
  const produce = async (): Promise<{ bytes: Uint8Array; notes: string[] }> => {
    const d = docRef.current!;
    if (editorRef.current) commitEditor();
    const st = state.current;
    const notes: string[] = [];
    let base = d.bytes;
    const changed = changedValues(d.fields, formValues);
    if (Object.keys(changed).length) {
      const [P, F] = await Promise.all([import('./_pdf'), import('./_forms')]);
      const filled = await F.fillAndSave(await P.loadDoc(base), changed, { flatten: true });
      base = filled.bytes;
      notes.push(`${filled.result.filled.length} form field${filled.result.filled.length === 1 ? '' : 's'} filled and made part of the page.`);
      if (filled.result.skipped.length) notes.push(`Not filled: ${filled.result.skipped.map((x) => `${x.name} (${x.reason})`).join('; ')}`);
    }
    const live = new Map(st.pages.map((p) => [p.id, p]));
    const rects: PageRect[] = [];
    for (const a of st.annots) { const pg = live.get(a.page); if (a.type === 'redact' && pg) rects.push({ page: pg.src + 1, ...normRect(a) }); }
    const textRedacted = new Set<number>(), forceRaster = new Set<number>();
    if (method !== 'device' && (rects.length || scrub.layers)) {
      try {
        const r = await pdfBackend.redact(base, rects, { stripMetadata: scrub.metadata, removeHiddenLayers: scrub.layers });
        base = r.bytes;
        const outcome: RedactOutcome = { bytes: base, engine: 'backend', rebuilt: false, notes: [], report: r.report,
          textPages: r.report.pages.filter((p) => p.method === 'content' && p.areas > 0).map((p) => p.page),
          picturePages: r.report.pages.filter((p) => p.method === 'raster').map((p) => ({ page: p.page, reason: p.reason ?? 'its content could not be edited safely' })) };
        outcome.textPages.forEach((n) => textRedacted.add(n - 1));
        outcome.picturePages.forEach((p) => { if (st.pages.some((q) => q.src === p.page - 1)) forceRaster.add(p.page - 1); });
        const said = describeOutcome(outcome);
        if (said) notes.push(`${said} (Page numbers are those of the file as opened.)`);
        if (r.report.layers_removed) notes.push(`${r.report.layers_removed} hidden layer${r.report.layers_removed === 1 ? '' : 's'} removed.`);
      } catch (e) {
        if (method === 'backend' || !isBackendDown(e)) throw e;
        if (rects.length) notes.push(describeOutcome({ bytes: base, engine: 'device', rebuilt: false, notes: [], textPages: [], picturePages: [...new Set(rects.map((r) => r.page))].sort((a, b) => a - b).map((page) => ({ page, reason: DEVICE_REASON })) }) + ' The Devvy backend is not running; with it, only the covered text is removed.');
        if (scrub.layers) notes.push('Hidden layers were not removed: that needs the Devvy backend.');
      }
    } else if (rects.length) {
      notes.push(describeOutcome({ bytes: base, engine: 'device', rebuilt: false, notes: [], textPages: [], picturePages: [...new Set(rects.map((r) => r.page))].sort((a, b) => a - b).map((page) => ({ page, reason: DEVICE_REASON })) }));
    }
    const { buildPdf } = await import('./_studioSave');
    const toBytes = async (c: HTMLCanvasElement, type: string, q?: number) => new Uint8Array(await (await J.canvasToBlob(c, type, q)).arrayBuffer());
    // Pictures of pages are drawn from the file as it is now, so that filled fields show in them.
    const shots = base === d.bytes ? d.pdf : await J.openPdf(base);
    try {
      const out = await buildPdf(base, st.pages, st.annots, {
        rasterise: async (src, areas) => {
          const pg = await shots.getPage(src + 1);
          const k = 200 / 72;
          const canvas = await J.renderPage(pg, k);
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle = '#000';
          areas.forEach((r) => ctx.fillRect(Math.floor(r.x * k) - 1, Math.floor(r.y * k) - 1, Math.ceil(r.w * k) + 2, Math.ceil(r.h * k) + 2));
          return { data: await toBytes(canvas, 'image/jpeg', 0.92), width: d.sizes[src].w, height: d.sizes[src].h };
        },
        textImage: async (text, size, color) => {
          const k = 4, lines = text.split('\n');
          const c = document.createElement('canvas');
          const m = c.getContext('2d')!;
          m.font = `${size * k}px Helvetica, Arial, sans-serif`;
          c.width = Math.ceil(Math.max(...lines.map((l) => m.measureText(l).width), 1)) + 4; c.height = Math.ceil(lines.length * size * 1.2 * k) + 4;
          const ctx = c.getContext('2d')!;
          ctx.font = `${size * k}px Helvetica, Arial, sans-serif`; ctx.fillStyle = color; ctx.textBaseline = 'alphabetic';
          lines.forEach((l, i) => ctx.fillText(l, 0, (size * 0.8 + i * size * 1.2) * k));
          return { data: await toBytes(c, 'image/png'), width: c.width / k, height: c.height / k };
        },
      }, { textRedacted, forceRaster, dropInfo: scrub.metadata });
      if (scrub.metadata) notes.push('Title, author and other document information were left out.');
      return { bytes: out, notes };
    } finally { if (shots !== d.pdf) void J.closePdf(shots); }
  };

  const save = async () => {
    if (!doc) return;
    setError(''); setNotice(''); setBusy('Saving');
    try {
      const { bytes, notes } = await produce();
      const ref = await saveFileAs(doc.name.replace(/\.pdf$/i, '') + '-edited.pdf', bytes, [FILE_TYPES.pdf]);
      if (ref) { setDirty(false); setNotice([`Saved ${ref.name}.`, ...notes].join(' ')); }
    } catch (e) { setError((e as Error).message || 'The PDF could not be saved.'); }
    setBusy('');
  };

  /** Mark every match of the search as a pending redaction, for review before saving. */
  const markMatches = async () => {
    if (!doc) return;
    const queries = buildQueries(findKind === 'text' ? { terms: [findWhat] } : findKind === 'regex' ? { regex: findWhat } : { kinds: [findKind] });
    if (!queries.length) { setError('Type the word or phrase to look for.'); return; }
    setError(''); setNotice(''); setBusy('Searching');
    try {
      // The search runs on this device: only redaction with "Devvy backend only" and certificate signing are backend jobs,
      // so the PDF is sent for searching only when that method is chosen.
      const found = await findText(doc.bytes, queries, method === 'backend' ? 'backend' : 'device');
      const added: Annot[] = [];
      const touched = new Set<number>();
      for (const m of found.matches) {
        const pg = pages.find((p) => p.src === m.page - 1);
        if (!pg) continue;
        touched.add(m.page);
        const size = doc.sizes[pg.src];
        for (const r of m.rects) added.push({ id: uid(), page: pg.id, type: 'redact', ...clampRect(r, size.w, size.h, 1) });
      }
      const unread = found.unread_pages.length ? ` The text of page${found.unread_pages.length === 1 ? '' : 's'} ${found.unread_pages.map((u) => u.page).join(', ')} could not be searched; check ${found.unread_pages.length === 1 ? 'it' : 'them'} by eye.` : '';
      if (!added.length) { setNotice(`No matches found.${unread} Scanned pages have no text to search: draw the boxes by hand.`); }
      else {
        remember();
        setAnnots((as) => [...as, ...added]);
        const first = pages.findIndex((p) => p.id === added[0].page);
        if (first >= 0) goTo(first, Math.max(0, normRect(added[0] as Rect).y - 80));
        setNotice(`${added.length} area${added.length === 1 ? '' : 's'} marked on ${touched.size} page${touched.size === 1 ? '' : 's'}${found.truncated ? ' (the list was cut short at the first 5000 matches: search again after reviewing these)' : ''}, found ${found.engine === 'backend' ? 'by the Devvy backend from the exact position of each letter' : 'on this device, with positions estimated from the width of each line'}. `
          + `Review them: with Select, click a box and press Delete to keep that text. Undo removes them all. Nothing is removed until you save.${unread}`);
      }
    } catch (e) { setError((e as Error).message || 'The search failed.'); }
    setBusy('');
  };
  const clearRedactions = () => { remember(); setAnnots((as) => as.filter((a) => a.type !== 'redact')); setSel(null); };

  /** Save the edited PDF with a certificate signature. The signature is the last change made to the file. */
  const signWithCertificate = async () => {
    if (!doc) return;
    if (!cert.file) { setError('Choose a certificate file (.p12 or .pfx) first.'); return; }
    setError(''); setNotice(''); setBusy('Signing');
    try {
      // A PDF that was not edited here is signed as it is, so that its bookmarks, form and earlier signatures stay intact.
      const st = state.current;
      const untouched = st.annots.length === 0 && st.pages.length === doc.sizes.length && st.pages.every((p, i) => p.src === i && p.rot === 0 && !p.crop)
        && Object.keys(changedValues(doc.fields, formValues)).length === 0 && !scrub.metadata && !scrub.layers;
      const { bytes, notes } = untouched ? { bytes: doc.bytes, notes: [] as string[] } : await produce();
      if (!untouched) notes.unshift('Your edits were saved into the file before signing, which rebuilds it: bookmarks and fillable fields are not kept, and any earlier signature no longer applies.');
      let box: PageRect | undefined;
      if (region) {
        const i = pages.findIndex((p) => p.id === region.page);
        if (i >= 0) box = { page: i + 1, ...toOutputRect(clampRect(region.rect, dims[i].size.w, dims[i].size.h), dims[i].view, pages[i].rot) };
      }
      const image = box && cert.picture && signature ? await (await fetch(signature.src)).blob() : null;
      const signed = await pdfBackend.sign(bytes, { certificate: cert.file, certPassword: cert.password, name: cert.name.trim(), reason: cert.reason.trim(), location: cert.location.trim(), timestampUrl: cert.tsa.trim(), box, image });
      const ref = await saveFileAs(doc.name.replace(/\.pdf$/i, '') + '-signed.pdf', signed.bytes, [FILE_TYPES.pdf]);
      setCert((c) => ({ ...c, password: '' }));
      if (ref) {
        const info = signed.info;
        setDirty(false); setRegion(null);
        setNotice([`Signed and saved ${ref.name}${info ? ` as ${info.subject} (${info.level}, ${box ? `visible on page ${box.page}` : 'invisible'})` : ''}.`,
          info?.self_signed ? 'This certificate is self-signed, so other people\'s PDF readers will say the signer is not verified.' : '',
          info?.expired ? 'The certificate has expired.' : '', 'Any later change to the file other than adding signatures or filling fields makes the signature show as invalid.', ...notes].filter(Boolean).join(' '));
      }
    } catch (e) { setError((e as Error).message || 'The PDF could not be signed.'); }
    setBusy('');
  };

  const selected = sel ? annots.find((a) => a.id === sel) : undefined;
  const zoomBy = (f: number) => setZoom(clamp(scale * f, 0.1, 8));

  const onKey = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (!doc || presenting || pad) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && k === 's') { e.preventDefault(); void save(); return; }
    if (mod && k === 'f') { e.preventDefault(); findRef.current?.focus(); findRef.current?.select(); return; }
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
    if (t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); redo(); return; }
    if (mod && k === '0') { e.preventDefault(); setZoom('page'); return; }
    if (mod && k === '1') { e.preventDefault(); setZoom(1); return; }
    if (mod && k === '2') { e.preventDefault(); setZoom('width'); return; }
    if (mod && (k === '=' || k === '+')) { e.preventDefault(); zoomBy(1.2); return; }
    if (mod && k === '-') { e.preventDefault(); zoomBy(1 / 1.2); return; }
    if (mod || e.altKey) return;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (selected && arrows[e.key]) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1, [ax, ay] = arrows[e.key];
      remember();
      setAnnots((as) => as.map((a) => (a.id === selected.id ? shift(a, ax * step, ay * step) : a)));
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); deleteSelected(); }
    else if (e.key === 'Escape') { if (help) setHelp(false); else if (region) setRegion(null); else if (sel) setSel(null); else if (tool !== 'select') setTool('select'); else return; e.preventDefault(); }
    else if (e.key === '?') setHelp((h) => !h);
    else if (grid) { if (k === 'g') setGrid(false); }
    else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); goTo(cur + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); goTo(cur - 1); }
    else if (e.key === 'Home') { e.preventDefault(); goTo(0); }
    else if (e.key === 'End') { e.preventDefault(); goTo(pages.length - 1); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mainRef.current?.scrollBy({ top: e.key === 'ArrowDown' ? 80 : -80 }); }
    else if (e.key === ' ') { e.preventDefault(); mainRef.current?.scrollBy({ top: (e.shiftKey ? -0.85 : 0.85) * (viewport.h || 600) }); }
    else if (e.key === '+' || e.key === '=') zoomBy(1.2);
    else if (e.key === '-') zoomBy(1 / 1.2);
    else if (k === 'r') rotate(cur, e.shiftKey ? -90 : 90);
    else if (k === 'g') setGrid(true);
    else if (k === 'p') setPresenting(true);
    else { const hitTool = TOOLS.find((x) => x.key.toLowerCase() === k); if (hitTool) pickTool(hitTool.value); }
  };

  const fileInput = <input ref={fileRef} type="file" hidden accept=".pdf,application/pdf" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />;
  const dropProps = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); },
    onDrop: (e: React.DragEvent) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); void open([...e.dataTransfer.files].find((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')); },
  };

  if (!doc) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-canvas" {...dropProps}>
        {fileInput}
        <Empty icon="FileText" title={busy ? 'Opening the PDF' : 'Open a PDF to view, edit, fill in, sign, crop or redact it'}
          hint={error ? <span className="text-danger">{error}</span> : wantPresent.current ? 'The presentation starts as soon as the file is open. Use the arrow keys to move between slides.' : 'Drop a file here or choose one. Work is done on this device; only redaction that removes text and certificate signing use the Devvy backend.'}>
          {r0 && <ReopenNote names={[r0.name]} />}
          <Button variant="primary" size="md" className="mt-2" disabled={!!busy} onClick={() => fileRef.current?.click()}><Icon name="FolderOpen" size={14} />Choose PDF</Button>
        </Empty>
      </div>
    );
  }

  const colorKey = tool === 'text' || tool === 'draw' || tool === 'highlight' ? tool : selected && (selected.type === 'text' || selected.type === 'draw' || selected.type === 'highlight') ? selected.type : null;
  const setColor = (c: string) => {
    if (!colorKey) return;
    setColors((v) => ({ ...v, [colorKey]: c }));
    if (selected && 'color' in selected) setAnnots((as) => as.map((a) => (a.id === selected.id && 'color' in a ? { ...a, color: c } : a)));
  };
  const sizeKey = tool === 'text' || tool === 'draw' ? tool : selected?.type === 'text' ? 'text' : selected?.type === 'draw' ? 'draw' : null;
  const setSize = (n: number) => {
    if (!sizeKey || !isFinite(n)) return;
    const v = sizeKey === 'text' ? clamp(n, 6, 144) : clamp(n, 0.5, 30);
    setSizes((s) => ({ ...s, [sizeKey]: v }));
    if (selected?.type === 'text' && sizeKey === 'text') setAnnots((as) => as.map((a) => (a.id === selected.id && a.type === 'text' ? { ...a, size: v } : a)));
    if (selected?.type === 'draw' && sizeKey === 'draw') setAnnots((as) => as.map((a) => (a.id === selected.id && a.type === 'draw' ? { ...a, width: v } : a)));
  };
  const redactions = annots.filter((a) => a.type === 'redact').length;
  const cropped = pages.filter((p) => p.crop).length;
  const regionIndex = region ? pages.findIndex((p) => p.id === region.page) : -1;
  const handle = 5 / scale;
  /** Initials (or a signature) on every other page, at the same place. */
  const onEveryPage = () => {
    if (!doc || !selected || selected.type !== 'image') return;
    remember();
    const copies = copyToPages(selected, pages, doc.sizes, uid);
    setAnnots((as) => [...as, ...copies]);
    setNotice(`Placed on ${copies.length} more page${copies.length === 1 ? '' : 's'}. Undo removes them all.`);
  };
  const setAngle = (deg: number) => {
    if (!selected || selected.type !== 'image' || !isFinite(deg)) return;
    remember();
    setAnnots((as) => as.map((a) => (a.id === selected.id && a.type === 'image' ? { ...a, rot: normAngle(deg) } : a)));
  };
  const setSelectedRect = (r: Rect) => {
    if (!selected) return;
    setAnnots((as) => as.map((a) => {
      if (a.id !== selected.id) return a;
      if (isRect(a)) return { ...a, x: r.x, y: r.y, w: Math.max(1, r.w), h: Math.max(1, r.h) };
      if (a.type === 'text') return { ...a, x: r.x, y: r.y };
      return a;
    }));
  };

  const renderPage = (i: number) => {
    const p = pages[i], d = dims[i];
    const mine = byPage.get(p.id) ?? NONE;
    const pageHits = hits ? hits.filter((h) => h.page === p.id) : [];
    const sBox = selected && selected.page === p.id ? bounds(selected) : null;
    const reg = region && region.page === p.id ? normRect(region.rect) : null;
    const live = (a: Annot, ghost = false) => {
      if (a.type === 'text' && editor?.id === a.id) return null;
      return shape(a, {
        onPointerDown: (e: React.PointerEvent) => grab(e, a, i),
        onDoubleClick: a.type === 'text' ? () => tool === 'select' && setEditor({ page: p.id, id: a.id, x: a.x, y: a.y, value: a.text }) : undefined,
        style: { cursor: tool === 'select' ? 'move' : undefined, opacity: ghost ? 0.85 : a.type === 'redact' ? 0.82 : undefined },
      } as React.SVGAttributes<SVGElement>);
    };
    return (
      <PageFrame key={p.id} size={d.size} view={d.view} rot={p.rot} scale={scale} boxRef={(el) => { if (el) boxes.current.set(p.id, el); else boxes.current.delete(p.id); }}
        className={cn('absolute bg-white shadow-lg', i === cur && 'ring-1 ring-accent/50')} style={{ top: column.tops[i], left: (columnW - d.w * scale) / 2 }}>
        <PageCanvas pdf={doc.pdf} src={p.src} scale={scale} />
        <svg viewBox={`0 0 ${d.size.w} ${d.size.h}`} className="absolute inset-0 h-full w-full touch-none" style={{ cursor: tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair' }}
          onPointerDown={(e) => onDown(e, i)} onPointerMove={(e) => onMove(e, i)} onPointerUp={() => onUp(i)} onPointerCancel={() => onUp(i)}>
          {doc.fields.length > 0 && <FieldBoxes fields={doc.fields} page={p.src} values={formValues} active={tool === 'form' ? activeField : null} outlines={tool === 'form'} scale={scale}
            onPick={tool === 'form' ? (name) => { setActiveField(name); if (i !== cur) setCur(i); } : undefined} />}
          {pageHits.map((h, n) => <rect key={n} x={h.rect.x} y={h.rect.y} width={h.rect.w} height={h.rect.h} fill={hits && hits[hit] === h ? '#f97316' : '#facc15'} opacity={0.45} style={{ mixBlendMode: 'multiply', pointerEvents: 'none' }} />)}
          {mine.map((a) => live(a))}
          {draft && draft.page === p.id && live(draft, true)}
          {sBox && selected && (
            <g>
              <rect x={sBox.x - 2 / scale} y={sBox.y - 2 / scale} width={sBox.w + 4 / scale} height={sBox.h + 4 / scale} fill="none" stroke="#2563eb" strokeWidth={1 / scale} strokeDasharray={`${4 / scale} ${3 / scale}`} pointerEvents="none" />
              {selected.type !== 'draw' && <rect x={sBox.x + sBox.w - handle} y={sBox.y + sBox.h - handle} width={handle * 2} height={handle * 2} fill="#fff" stroke="#2563eb" strokeWidth={1 / scale}
                style={{ cursor: 'nwse-resize' }} onPointerDown={(e) => grab(e, selected, i, true)} />}
              {selected.type === 'image' && tool === 'select' && (
                <g>
                  <line x1={sBox.x + sBox.w / 2} y1={sBox.y - 2 / scale} x2={sBox.x + sBox.w / 2} y2={sBox.y - 16 / scale} stroke="#2563eb" strokeWidth={1 / scale} pointerEvents="none" />
                  <circle cx={sBox.x + sBox.w / 2} cy={sBox.y - 20 / scale} r={handle} fill="#fff" stroke="#2563eb" strokeWidth={1 / scale} style={{ cursor: 'grab' }} onPointerDown={(e) => grabRotate(e, selected, i)}>
                    <title>Drag to turn (hold Shift for 15° steps)</title>
                  </circle>
                </g>
              )}
            </g>
          )}
          {reg && (
            <g>
              <path d={`M0 0H${d.size.w}V${d.size.h}H0Z M${reg.x} ${reg.y}V${reg.y + reg.h}H${reg.x + reg.w}V${reg.y}Z`} fill="#0f172a" opacity={0.45} fillRule="evenodd" pointerEvents="none" />
              <rect x={reg.x} y={reg.y} width={reg.w} height={reg.h} fill="transparent" stroke="#2563eb" strokeWidth={1.5 / scale} strokeDasharray={`${5 / scale} ${3 / scale}`} style={{ cursor: 'move' }} onPointerDown={(e) => grabRegion(e, i, -1)} />
              {[[reg.x, reg.y], [reg.x + reg.w, reg.y], [reg.x + reg.w, reg.y + reg.h], [reg.x, reg.y + reg.h]].map(([x, y], c) => (
                <rect key={c} x={x - handle} y={y - handle} width={handle * 2} height={handle * 2} fill="#fff" stroke="#2563eb" strokeWidth={1 / scale} style={{ cursor: c % 2 ? 'nesw-resize' : 'nwse-resize' }} onPointerDown={(e) => grabRegion(e, i, c)} />
              ))}
            </g>
          )}
        </svg>
        {editor && editor.page === p.id && (
          <textarea autoFocus value={editor.value} onChange={(e) => setEditor({ ...editor, value: e.target.value })} onBlur={commitEditor} placeholder="Type here"
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { editorRef.current = null; setEditor(null); } if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitEditor(); } }}
            rows={Math.max(1, editor.value.split('\n').length)} spellCheck={false}
            className="absolute resize-none overflow-hidden border border-dashed border-blue-600 bg-white/80 p-0 outline-none"
            style={{ left: editor.x * scale, top: editor.y * scale, fontSize: (editor.id ? (annots.find((a) => a.id === editor.id) as Extract<Annot, { type: 'text' }> | undefined)?.size ?? sizes.text : sizes.text) * scale,
              lineHeight: 1.2, fontFamily: 'Helvetica, Arial, sans-serif', color: colors.text, minWidth: 80 * scale, width: `${Math.max(8, ...editor.value.split('\n').map((l) => l.length + 2))}ch` }} />
        )}
      </PageFrame>
    );
  };

  const visiblePages: number[] = [];
  for (let i = first; i <= last && i < pages.length; i++) visiblePages.push(i);
  const zoomLabel = zoom === 'width' ? 'Fit width' : zoom === 'page' ? 'Fit page' : 'Zoom';

  return (
    <div ref={rootRef} tabIndex={0} onKeyDown={onKey} className="relative flex h-full min-h-0 flex-col bg-panel outline-none" {...dropProps}>
      {fileInput}
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-2 py-1">
        <Button onClick={() => fileRef.current?.click()}><Icon name="FolderOpen" size={13} />Open</Button>
        <span className="min-w-0 truncate text-xs text-fg" title={doc.name}>{doc.name}</span>
        <span className="shrink-0 text-2xs text-fg-subtle">{pages.length} page{pages.length === 1 ? '' : 's'}{dirty ? ' · edited' : ''}</span>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
          {busy && <span className="mr-1 flex items-center gap-1 text-2xs text-fg-muted"><Icon name="Loader" size={12} className="animate-spin" />{busy}</span>}
          <div className="relative">
            <TextInput ref={findRef} value={query} placeholder="Find in document" className="w-44 pr-14" onChange={(e) => { setQuery(e.target.value); if (!e.target.value) setHits(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') void runSearch(e.shiftKey ? -1 : 1); if (e.key === 'Escape') { setQuery(''); setHits(null); rootRef.current?.focus(); } }} />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-2xs tabular-nums text-fg-subtle">{hits ? (hits.length ? `${hit + 1} / ${hits.length}` : 'None') : ''}</span>
          </div>
          <IconButton label="Previous match" keys="⇧Enter" icon="ChevronUp" disabled={!hits?.length} onClick={() => void runSearch(-1)} />
          <IconButton label="Next match" keys="Enter" icon="ChevronDown" disabled={!query.trim()} onClick={() => void runSearch(1)} />
          <div className="mx-1 h-4 w-px bg-line" />
          <IconButton label="Undo" keys="⌘Z" icon="Undo2" disabled={!history.current.canUndo} onClick={undo} />
          <IconButton label="Redo" keys="⇧⌘Z" icon="Redo2" disabled={!history.current.canRedo} onClick={redo} />
          <IconButton label={grid ? 'Back to the page view' : 'Organise pages in a grid'} keys="G" icon={grid ? 'FileText' : 'LayoutGrid'} active={grid} onClick={() => setGrid(!grid)} />
          <IconButton label="Present full screen" keys="P" icon="Presentation" onClick={() => setPresenting(true)} />
          <IconButton label="Keyboard shortcuts" keys="?" icon="Keyboard" active={help} onClick={() => setHelp(!help)} />
          <Button variant="primary" disabled={!!busy} onClick={() => void save()} title="Save the PDF (⌘S)"><Icon name="Download" size={13} />Save PDF</Button>
        </div>
      </div>

      {!grid && (
        <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-2 py-1">
          <Segmented value={tool} onChange={pickTool} items={TOOLS} className="max-w-full flex-wrap" />
          {colorKey && (
            <label className="flex items-center gap-1 text-2xs text-fg-muted">Colour
              <input type="color" value={selected && 'color' in selected ? selected.color : colors[colorKey]} onChange={(e) => setColor(e.target.value)} className="h-6 w-7 cursor-pointer rounded border border-line bg-raised p-0.5" />
            </label>
          )}
          {sizeKey && (
            <label className="flex items-center gap-1 text-2xs text-fg-muted">{sizeKey === 'text' ? 'Size' : 'Width'}
              <TextInput type="number" className="w-14" min={sizeKey === 'text' ? 6 : 0.5} max={sizeKey === 'text' ? 144 : 30} step={sizeKey === 'text' ? 1 : 0.5}
                value={selected?.type === 'text' && sizeKey === 'text' ? selected.size : selected?.type === 'draw' && sizeKey === 'draw' ? selected.width : sizes[sizeKey]} onChange={(e) => setSize(parseFloat(e.target.value))} />
              <span>pt</span>
            </label>
          )}
          {tool === 'sign' && (
            <>
              {library.map((s) => (
                <span key={s.id} className={cn('group relative flex h-7 items-center rounded-md border bg-white px-1', !placeDate && signature?.id === s.id ? 'border-accent ring-2 ring-accent/40' : 'border-line-strong')}>
                  <button type="button" title={s.kind === 'initials' ? 'Place these initials' : 'Place this signature'} onClick={() => { setActiveSig(s.id); setPlaceDate(false); }} className="flex h-full items-center">
                    <img src={s.src} alt={s.kind} className="max-h-5 max-w-[72px] object-contain" />
                  </button>
                  <button type="button" aria-label="Remove" onClick={() => forgetSig(s.id)} className="absolute -right-1.5 -top-1.5 hidden h-4 w-4 items-center justify-center rounded-full border border-line bg-panel text-fg-muted group-hover:flex"><Icon name="X" size={10} /></button>
                </span>
              ))}
              <Button onClick={() => setPad('signature')}><Icon name="PenLine" size={13} />{library.some((s) => s.kind === 'signature') ? 'New signature' : 'Create signature'}</Button>
              <Button onClick={() => setPad('initials')}><Icon name="Signature" size={13} />Initials</Button>
              <Button variant={placeDate ? 'primary' : undefined} onClick={() => setPlaceDate(!placeDate)} title="Click on the page to place today's date"><Icon name="CalendarDays" size={13} />Date</Button>
              {placeDate && <Select value={dateFormat} onChange={(v) => { setDateFormat(v); try { localStorage.setItem('devvy:sign:date-format', v); } catch { /* optional */ } }} className="w-[132px]" choices={DATE_FORMATS} />}
              <Button onClick={() => pickTool('text')} title="Type a name, title or any text on the page"><Icon name="Type" size={13} />Text</Button>
              <label className="flex items-center gap-1 text-2xs text-fg-muted" title="Keep your signatures and initials in this browser for next time. Off: they are forgotten when you close the tab."><input type="checkbox" checked={keepSigs} onChange={(e) => toggleKeep(e.target.checked)} />Remember</label>
              <Button variant="ghost" onClick={() => pickTool('certify')} title="Also add a certificate signature that proves the file has not changed (needs the Devvy backend)"><Icon name="ShieldCheck" size={13} />Certificate</Button>
            </>
          )}
          <span className="min-w-[10rem] flex-1 truncate text-2xs text-fg-subtle">{HINTS[tool]}</span>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <IconButton label="Rotate this page left" keys="⇧R" icon="RotateCcw" onClick={() => rotate(cur, -90)} />
            <IconButton label="Rotate this page right" keys="R" icon="RotateCw" onClick={() => rotate(cur, 90)} />
            <IconButton label="Delete this page" icon="Trash2" className="hover:!text-danger" disabled={pages.length <= 1} onClick={() => remove(cur)} />
            <div className="mx-1 h-4 w-px bg-line" />
            <IconButton label="Zoom out" keys="-" icon="ZoomOut" onClick={() => zoomBy(1 / 1.2)} />
            <button type="button" className="w-12 rounded text-center text-2xs tabular-nums text-fg-muted hover:bg-hover" title={`${zoomLabel}. Click for actual size (⌘1)`} onClick={() => setZoom(1)}>{Math.round(scale * 100)}%</button>
            <IconButton label="Zoom in" keys="+" icon="ZoomIn" onClick={() => zoomBy(1.2)} />
            <IconButton label="Fit width" keys="⌘2" icon="MoveHorizontal" active={zoom === 'width'} onClick={() => setZoom('width')} />
            <IconButton label="Fit page" keys="⌘0" icon="Maximize" active={zoom === 'page'} onClick={() => setZoom('page')} />
            <div className="mx-1 h-4 w-px bg-line" />
            <IconButton label="Previous page" keys="←" icon="ChevronLeft" disabled={cur === 0} onClick={() => goTo(cur - 1)} />
            <TextInput key={cur} type="number" min={1} max={pages.length} defaultValue={cur + 1} className="w-12 text-center" aria-label="Page number"
              onKeyDown={(e) => { if (e.key === 'Enter') { const n = parseInt(e.currentTarget.value, 10); if (n >= 1 && n <= pages.length) { goTo(n - 1); rootRef.current?.focus(); } } }}
              onBlur={(e) => { const n = parseInt(e.currentTarget.value, 10); if (n >= 1 && n <= pages.length && n - 1 !== cur) goTo(n - 1); }} />
            <span className="text-2xs text-fg-subtle">of {pages.length}</span>
            <IconButton label="Next page" keys="→" icon="ChevronRight" disabled={cur >= pages.length - 1} onClick={() => goTo(cur + 1)} />
          </div>
        </div>
      )}

      {!grid && (tool === 'crop' || tool === 'capture' || tool === 'redact' || tool === 'certify' || (selected && selected.type !== 'draw')) && (
        <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-raised/40 px-2 py-1">
          {tool === 'crop' && (
            <>
              <span className="eyebrow">Area to keep{regionIndex >= 0 ? ` · page ${regionIndex + 1}` : ''}</span>
              {region ? <RectFields rect={normRect(region.rect)} onChange={(r) => setRegion({ page: region.page, rect: clampRect(r, dims[regionIndex].size.w, dims[regionIndex].size.h) })} />
                : <span className="text-2xs text-fg-subtle">Drag on a page to mark it.</span>}
              <Button variant="primary" disabled={!region} onClick={() => applyCrop(false)}><Icon name="Crop" size={13} />Crop this page</Button>
              <Button disabled={!region || pages.length < 2} onClick={() => applyCrop(true)}>Crop all pages</Button>
              {page?.crop && <Button variant="ghost" onClick={() => clearCrop(false)}>Remove this page's crop</Button>}
              {cropped > 1 && <Button variant="ghost" onClick={() => clearCrop(true)}>Remove all crops</Button>}
            </>
          )}
          {tool === 'capture' && (
            <>
              <span className="eyebrow">{region ? `Area · page ${regionIndex + 1}` : `Whole page ${cur + 1}`}</span>
              {region && <RectFields rect={normRect(region.rect)} onChange={(r) => setRegion({ page: region.page, rect: clampRect(r, dims[regionIndex].size.w, dims[regionIndex].size.h) })} />}
              <Select value={capDpi} onChange={setCapDpi} className="w-[104px]" choices={[{ value: '96', label: '96 DPI' }, { value: '150', label: '150 DPI' }, { value: '200', label: '200 DPI' }, { value: '300', label: '300 DPI' }, { value: '600', label: '600 DPI' }]} />
              <Select value={capFormat} onChange={setCapFormat} className="w-[76px]" choices={[{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPEG' }]} />
              <Button variant="primary" disabled={!!busy} onClick={() => void takeCapture('save')}><Icon name="Download" size={13} />Save picture</Button>
              <Button disabled={!!busy} onClick={() => void takeCapture('copy')}><Icon name="Copy" size={13} />Copy</Button>
              {region && <Button variant="ghost" onClick={() => setRegion(null)}>Whole page</Button>}
            </>
          )}
          {tool === 'redact' && (
            <>
              <span className="eyebrow">Search and redact</span>
              <Select value={findKind} onChange={setFindKind} className="w-[168px]" choices={FIND_KINDS} />
              {(findKind === 'text' || findKind === 'regex') && (
                <TextInput value={findWhat} placeholder={findKind === 'text' ? 'Word or phrase to hide everywhere' : 'Regular expression'} className="w-56" onChange={(e) => setFindWhat(e.target.value)}
                  onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') void markMatches(); }} />
              )}
              <Button variant="primary" disabled={!!busy || ((findKind === 'text' || findKind === 'regex') && !findWhat.trim())} onClick={() => void markMatches()}><Icon name="ScanSearch" size={13} />Mark matches</Button>
              <label className="flex items-center gap-1 text-2xs text-fg-muted">Method
                <Select value={method} onChange={(v) => setMethod(v as Engine)} className="w-[232px]" choices={METHODS} />
              </label>
              <label className="flex items-center gap-1 text-2xs text-fg-muted" title="Leave the title, author and other document information out of the saved file."><input type="checkbox" checked={scrub.metadata} onChange={(e) => setScrub({ ...scrub, metadata: e.target.checked })} />Remove metadata</label>
              <label className="flex items-center gap-1 text-2xs text-fg-muted" title="Delete the content of layers that are switched off, which a reader could switch back on. Needs the Devvy backend."><input type="checkbox" checked={scrub.layers} disabled={method === 'device'} onChange={(e) => setScrub({ ...scrub, layers: e.target.checked })} />Remove hidden layers</label>
              {redactions > 0 && <Button variant="ghost" onClick={clearRedactions}>Clear all {redactions}</Button>}
            </>
          )}
          {tool === 'certify' && (
            <>
              <span className="eyebrow">{region && regionIndex >= 0 ? `Visible signature · page ${regionIndex + 1}` : 'Invisible signature'}</span>
              <input ref={certRef} type="file" hidden accept=".p12,.pfx,application/x-pkcs12" onChange={(e) => { const f = e.target.files?.[0]; if (f) setCert((c) => ({ ...c, file: f })); e.target.value = ''; }} />
              <Button onClick={() => certRef.current?.click()} title="A PKCS#12 file (.p12 or .pfx) holding your certificate and its private key"><Icon name="FileKey2" size={13} />{cert.file ? cert.file.name : 'Choose certificate'}</Button>
              <TextInput type="password" autoComplete="off" value={cert.password} placeholder="Certificate password" className="w-40" onChange={(e) => setCert({ ...cert, password: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
              <TextInput value={cert.name} placeholder="Name shown (optional)" className="w-36" onChange={(e) => setCert({ ...cert, name: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
              <TextInput value={cert.reason} placeholder="Reason (optional)" className="w-36" onChange={(e) => setCert({ ...cert, reason: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
              <TextInput value={cert.location} placeholder="Location (optional)" className="w-32" onChange={(e) => setCert({ ...cert, location: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
              <TextInput value={cert.tsa} placeholder="Timestamp server URL (optional)" className="w-52" title="An RFC 3161 timestamp server. With one, the signature also proves when it was made. The server receives a fingerprint of the signature, not the document." onChange={(e) => setCert({ ...cert, tsa: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
              {region && <RectFields rect={normRect(region.rect)} onChange={(r) => setRegion({ page: region.page, rect: clampRect(r, dims[regionIndex].size.w, dims[regionIndex].size.h) })} />}
              {region && signature && <label className="flex items-center gap-1 text-2xs text-fg-muted"><input type="checkbox" checked={cert.picture} onChange={(e) => setCert({ ...cert, picture: e.target.checked })} />Show my drawn signature in the box</label>}
              {region && <Button variant="ghost" onClick={() => setRegion(null)}>Make it invisible</Button>}
              <Button variant="primary" disabled={!!busy || !cert.file} onClick={() => void signWithCertificate()}><Icon name="ShieldCheck" size={13} />Sign and save</Button>
              <span className="text-2xs text-fg-subtle">The PDF, certificate and password go to your Devvy backend for signing and are not kept. No certificate yet? Use Create a test certificate in PDF Security and Size.</span>
            </>
          )}
          {tool !== 'crop' && tool !== 'capture' && tool !== 'certify' && selected && selected.type !== 'draw' && (
            <>
              <span className="eyebrow">{selected.type === 'image' ? (selected.kind === 'initials' ? 'Initials' : 'Signature') : selected.type === 'redact' ? 'Redaction' : selected.type === 'highlight' ? 'Highlight' : 'Text'}</span>
              <RectFields rect={isRect(selected) ? normRect(selected) : { x: selected.x, y: selected.y, w: 0, h: 0 }} size={isRect(selected)} onStart={remember} onChange={setSelectedRect} />
              {selected.type === 'image' && (
                <>
                  <label className="flex items-center gap-1 text-2xs text-fg-muted">Turn
                    <TextInput key={`${selected.id}-${selected.rot ?? 0}`} type="number" className="w-16" step={1} defaultValue={selected.rot ?? 0}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') setAngle(parseFloat(e.currentTarget.value)); }} onBlur={(e) => { const v = parseFloat(e.currentTarget.value); if (v !== (selected.rot ?? 0)) setAngle(v); }} />°
                  </label>
                  <IconButton label="Turn left 90°" icon="RotateCcw" onClick={() => setAngle((selected.rot ?? 0) - 90)} />
                  <IconButton label="Turn right 90°" icon="RotateCw" onClick={() => setAngle((selected.rot ?? 0) + 90)} />
                  {pages.length > 1 && <Button onClick={onEveryPage} title="Put a copy at the same place on every other page"><Icon name="Copy" size={13} />{selected.kind === 'initials' ? 'Initial every page' : 'On every page'}</Button>}
                </>
              )}
              <Button variant="danger" onClick={deleteSelected}><Icon name="Trash2" size={13} />Delete</Button>
            </>
          )}
        </div>
      )}

      {(error || notice || redactions > 0) && (
        <div className={cn('flex shrink-0 items-center gap-2 border-b border-line px-3 py-1 text-2xs', error ? 'bg-danger/10 text-danger' : redactions > 0 && !notice ? 'bg-warn/10 text-warn' : 'bg-accent/10 text-fg')}>
          <Icon name={error ? 'CircleAlert' : notice ? 'Info' : 'ShieldAlert'} size={12} />
          <span className="min-w-0 flex-1">{error || notice || `${redactions} redaction${redactions === 1 ? '' : 's'} pending, applied when you save. ${method === 'device'
              ? 'Method: this device. Each affected page is rebuilt as a picture, so the covered content is gone and the text on that page can no longer be selected.'
              : `Method: Devvy backend. The PDF is sent to the backend, which removes the covered text and pictures from the file and keeps the rest of the page as real text. ${method === 'auto' ? 'If the backend is not running, or a page cannot be edited safely, that page is rebuilt as a picture on this device instead.' : 'A page that cannot be edited safely is rebuilt as a picture on this device.'}`}`}</span>
          {(error || notice) && <button type="button" onClick={() => { setError(''); setNotice(''); }} aria-label="Dismiss"><Icon name="X" size={12} /></button>}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {!grid && (
          <div className="scroll-thin flex w-[132px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-line bg-panel p-1.5">
            {pages.map((p, i) => (
              <Thumb key={p.id} url={thumbs[p.src]} size={doc.sizes[p.src]} page={p} width={96} label={String(i + 1)} active={i === cur} annots={byPage.get(p.id) ?? NONE}
                thumbRef={(el) => { if (el) thumbEls.current.set(p.id, el); else thumbEls.current.delete(p.id); }}
                onOpen={() => { if (editor) commitEditor(); goTo(i); }} onRotate={() => rotate(i)} onDelete={() => remove(i)} drag={dragProps(i)} />
            ))}
          </div>
        )}
        <div ref={mainRef} onScroll={grid ? undefined : onScroll} className="scroll-thin relative min-h-0 min-w-0 flex-1 overflow-auto bg-canvas">
          {grid ? (
            <div className="grid gap-2 p-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))' }}>
              {pages.map((p, i) => (
                <Thumb key={p.id} url={thumbs[p.src]} size={doc.sizes[p.src]} page={p} width={150} label={`Page ${i + 1}`} active={i === cur} annots={byPage.get(p.id) ?? NONE}
                  onOpen={() => { setGrid(false); goTo(i); }} onRotate={() => rotate(i)} onDelete={() => remove(i)} drag={dragProps(i)} />
              ))}
              <div className="col-span-full pt-1 text-center text-2xs text-fg-subtle">Drag pages to reorder them. Hover a page to rotate or delete it. Click a page to open it.</div>
            </div>
          ) : (
            <div className="relative" style={{ width: columnW, height: column.total }}>
              {visiblePages.map(renderPage)}
            </div>
          )}
        </div>
        {!grid && tool === 'form' && (
          <div className="flex w-[300px] shrink-0 flex-col border-l border-line">
            {doc.fields.length ? (
              <>
                <div className="border-b border-line px-3 py-1.5 text-2xs text-fg-subtle">{doc.fields.length} field{doc.fields.length === 1 ? '' : 's'}. When you save here, filled fields become a fixed part of the page. To keep them editable, use Fill PDF Form instead.</div>
                <FieldList fields={doc.fields} values={formValues} active={activeField} className="min-h-0 flex-1"
                  onActive={(name) => { setActiveField(name); const b = doc.fields.find((f) => f.name === name)?.boxes[0]; const at = b ? pages.findIndex((p) => p.src === b.page) : -1; if (b && at >= 0 && at !== cur) goTo(at, Math.max(0, b.y - 80)); }}
                  onChange={(name: string, v: FieldValue) => { setFormValues((old) => ({ ...old, [name]: v })); setDirty(true); }} />
              </>
            ) : <Empty icon="FormInput" title="No form fields in this PDF" hint="This file has no fillable fields. Use the Text tool to type onto the page instead." />}
          </div>
        )}
      </div>

      {help && (
        <div className="absolute right-2 top-10 z-40 w-[380px] rounded-xl border border-line bg-panel p-3 shadow-pop">
          <div className="mb-2 flex items-center"><span className="text-[13px] font-medium text-fg">Keyboard shortcuts</span><IconButton label="Close" icon="X" className="ml-auto" onClick={() => setHelp(false)} /></div>
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5">
            {SHORTCUTS.map(([keys, what]) => (<div key={keys} className="contents"><span className="flex flex-wrap gap-1">{keys.split(/\s+/).map((k, n) => <Kbd key={n}>{k}</Kbd>)}</span><span className="text-xs text-fg-muted">{what}</span></div>))}
          </div>
          <div className="mt-2 text-2xs text-fg-subtle">On Windows and Linux use Ctrl where ⌘ is shown.</div>
        </div>
      )}
      {pad && <SignPad kind={pad} remember={keepSigs} onClose={() => setPad(null)} onUse={useSig} />}
      {presenting && <Presenter doc={doc} pages={pages} annots={annots} start={cur} onClose={(at) => { setPresenting(false); goTo(at); rootRef.current?.focus(); }} />}
    </div>
  );
}
