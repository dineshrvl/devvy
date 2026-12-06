/** Small building blocks shared by the custom image views. */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { toast } from 'sonner';
import { Button, Icon } from '~/components/ui';
import { cn, copyBlob, download } from '~/lib/util';
import { canvasBlob } from '~/tools/_shared/image';
import { IMAGE_ACCEPT, isImageFile } from './_canvas';

/** Largest size with the given aspect that fits inside the element, tracked as the element resizes. */
export function useFit(ref: RefObject<HTMLElement>, w: number, h: number, pad = 0): { width: number; height: number; scale: number } {
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  if (!w || !h || !box.w || !box.h) return { width: 0, height: 0, scale: 0 };
  const scale = Math.min((box.w - pad * 2) / w, (box.h - pad * 2) / h);
  return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)), scale };
}

/** Accepts an image by click, drop or paste. Shows `children` once it has one. */
export function ImageDrop({ onFile, title = 'Drop an image here', hint = 'or click to choose. You can also paste from the clipboard.', className, children, has, pasteTarget = true }: {
  onFile: (f: File) => void; title?: string; hint?: string; className?: string; children?: ReactNode; has?: boolean; pasteTarget?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = (list: FileList | File[] | null | undefined) => {
    const f = [...(list ?? [])].find(isImageFile);
    if (f) onFile(f); else if (list && [...list].length) toast.error('That file is not an image.');
  };
  const takeRef = useRef(take); takeRef.current = take;
  useEffect(() => {
    if (!pasteTarget) return;
    const onPaste = (e: ClipboardEvent) => { const files = [...(e.clipboardData?.files ?? [])]; if (files.some((f) => f.type.startsWith('image/'))) { e.preventDefault(); takeRef.current(files); } };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [pasteTarget]);
  return (
    <div className={cn('relative min-h-0 min-w-0', className)}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}>
      <input ref={input} type="file" hidden accept={IMAGE_ACCEPT} onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
      {has ? children : (
        <button type="button" onClick={() => input.current?.click()}
          className={cn('flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center transition-colors', over ? 'bg-accent/10' : 'hover:bg-hover/40')}>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-raised text-fg-subtle"><Icon name="ImagePlus" size={18} strokeWidth={1.5} /></div>
          <div className="text-[13px] font-medium text-fg-muted">{title}</div>
          <div className="max-w-xs text-xs text-fg-subtle">{hint}</div>
        </button>
      )}
      {has && over && <div className="pointer-events-none absolute inset-0 rounded-lg border-2 border-dashed border-accent bg-accent/10" />}
    </div>
  );
}

export function pickImage(onFile: (f: File) => void) {
  const el = document.createElement('input');
  el.type = 'file'; el.accept = IMAGE_ACCEPT;
  el.onchange = () => { const f = el.files?.[0]; if (f) onFile(f); };
  el.click();
}

export function Slider({ label, value, onChange, onCommit, min, max, step = 1, unit = '', reset }: {
  label: string; value: number; onChange: (v: number) => void; onCommit?: () => void; min: number; max: number; step?: number; unit?: string; reset?: number }) {
  return (
    <div>
      <div className="mb-0.5 flex items-baseline justify-between gap-2">
        <span className="text-xs text-fg-muted">{label}</span>
        <button type="button" title={reset !== undefined ? 'Double-click to reset' : undefined} onDoubleClick={() => { if (reset !== undefined) { onChange(reset); onCommit?.(); } }}
          className="font-mono text-2xs text-fg">{value}{unit}</button>
      </div>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit} onKeyUp={onCommit} className="h-6 w-full accent-[rgb(var(--accent))]" />
    </div>
  );
}

export function Group({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="border-b border-line px-3 py-3">
      <div className="mb-2 flex items-center justify-between"><span className="eyebrow">{title}</span>{right}</div>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex items-center justify-between gap-3"><span className="shrink-0 text-xs text-fg-muted">{label}</span><div className="min-w-0 flex-1">{children}</div></div>;
}

export function ColorInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <input type="color" aria-label={label} title={label} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)}
    className="h-7 w-9 shrink-0 cursor-pointer rounded-md border border-line bg-raised p-0.5" />;
}

export async function saveCanvas(canvas: HTMLCanvasElement, filename: string, type = 'png', quality = 0.92) {
  try { download(await canvasBlob(canvas, type, quality), filename); }
  catch (e) { toast.error((e as Error).message); }
}
export async function copyCanvas(canvas: HTMLCanvasElement) {
  try { await copyBlob(await canvasBlob(canvas, 'png')); }
  catch (e) { toast.error((e as Error).message); }
}

export function ExportButtons({ onDownload, onCopy, disabled }: { onDownload: () => void; onCopy: () => void; disabled?: boolean }) {
  return (
    <div className="flex gap-1.5">
      <Button variant="primary" className="flex-1" disabled={disabled} onClick={onDownload}><Icon name="Download" size={13} />Download</Button>
      <Button className="flex-1" disabled={disabled} onClick={onCopy}><Icon name="Copy" size={13} />Copy</Button>
    </div>
  );
}

/** Paint a canvas into a visible canvas element at a fitted CSS size. */
export function CanvasStage({ source, version, className, checker = true }: { source: HTMLCanvasElement | null; version: number; className?: string; checker?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null), el = useRef<HTMLCanvasElement>(null);
  const fit = useFit(wrap, source?.width ?? 0, source?.height ?? 0, 16);
  useEffect(() => {
    const c = el.current;
    if (!c || !source) return;
    if (c.width !== source.width || c.height !== source.height) { c.width = source.width; c.height = source.height; }
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(source, 0, 0);
  }, [source, version]);
  return (
    <div ref={wrap} className={cn('flex h-full w-full items-center justify-center overflow-hidden', checker && 'checker', className)}>
      <canvas ref={el} style={{ width: fit.width, height: fit.height }} className="shadow-lg" />
    </div>
  );
}

/** Draggable before/after comparison of two pictures of the same subject. The frame keeps the aspect of `w` x `h`. */
export function BeforeAfter({ before, after, w, h, mode = 'slider', zoom = 0, labels = ['Original', 'Result'] }: {
  before: string; after: string; w: number; h: number; mode?: 'slider' | 'side'; zoom?: number; labels?: [string, string] }) {
  const stage = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null);
  const fit = useFit(stage, mode === 'side' ? w * 2 : w, h, 16);
  const [pos, setPos] = useState(50);
  const drag = (e: React.PointerEvent) => { const r = frame.current?.getBoundingClientRect(); if (r) setPos(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))); };
  const fw = zoom > 0 ? w * zoom : mode === 'side' ? fit.width / 2 : fit.width, fh = zoom > 0 ? h * zoom : fit.height;
  const pixelated = (zoom > 1 || fit.scale > 1.5) ? ({ imageRendering: 'pixelated' } as const) : undefined;
  const tag = (text: string, side: 'left' | 'right', hide = false) => <span className={cn('pointer-events-none absolute top-2 rounded bg-black/60 px-1.5 py-0.5 text-2xs text-white', side === 'left' ? 'left-2' : 'right-2', hide && 'opacity-0')}>{text}</span>;
  return (
    <div ref={stage} className={cn('checker h-full w-full', zoom > 0 ? 'overflow-auto scroll-thin' : 'flex items-center justify-center overflow-hidden')}>
      {mode === 'side' ? (
        <div className={cn('flex gap-px', zoom > 0 && 'w-max p-4')}>
          {[before, after].map((src, i) => (
            <div key={i} className="relative shrink-0 shadow-lg" style={{ width: fw, height: fh }}>
              <img src={src} alt={labels[i]} draggable={false} className="block h-full w-full" style={pixelated} />{tag(labels[i], 'left')}
            </div>))}
        </div>
      ) : (
        <div className={cn(zoom > 0 && 'w-max p-4')}>
          <div ref={frame} style={{ width: fw, height: fh }} className="relative cursor-ew-resize touch-none select-none overflow-hidden shadow-lg"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={(e) => e.buttons === 1 && drag(e)}>
            <img src={after} alt={labels[1]} draggable={false} className="absolute inset-0 h-full w-full" style={pixelated} />
            <img src={before} alt={labels[0]} draggable={false} className="absolute inset-0 h-full w-full" style={{ ...pixelated, clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
            <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]" style={{ left: `${pos}%` }}>
              <div className="absolute left-1/2 top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-black shadow-md"><Icon name="ChevronsLeftRight" size={14} /></div>
            </div>
            {tag(labels[0], 'left', pos < 14)}{tag(labels[1], 'right', pos > 86)}
          </div>
        </div>
      )}
    </div>
  );
}

/** Object URL for a blob that is released when the blob changes or the component goes away. */
export function useObjectUrl(blob: Blob | null | undefined): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) { setUrl(''); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** Whether the backend answers, checked when the component appears and again on demand. */
export function useBackend(): { up: boolean | null; recheck: () => void } {
  const [up, setUp] = useState<boolean | null>(null), [n, setN] = useState(0);
  useEffect(() => {
    let stale = false;
    import('./_backend').then(async (b) => { if (n) b.retryBackend(); const e = await b.serverEngine().catch(() => null); if (!stale) setUp(!!e); });
    return () => { stale = true; };
  }, [n]);
  return { up, recheck: () => setN((v) => v + 1) };
}

export function EngineNote({ up, recheck, on, off }: { up: boolean | null; recheck: () => void; on: string; off: string }) {
  return (
    <div className={cn('rounded-md border px-2 py-1.5 text-2xs', up === false ? 'border-warn/30 bg-warn/10 text-warn' : 'border-line bg-raised text-fg-muted')}>
      <span className="font-medium">{up === null ? 'Checking the backend...' : up ? 'Backend connected. ' : 'Backend not available. '}</span>{up === null ? '' : up ? on : off}
      {up === false && <button type="button" className="ml-1 underline" onClick={recheck}>Retry</button>}
    </div>
  );
}

export function NumberField({ label, value, onChange, min = 0, max, step = 1, unit, className }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; className?: string }) {
  return (
    <label className={cn('flex items-center gap-1.5 rounded-md border border-line bg-raised pl-2 text-2xs text-fg-subtle focus-within:border-accent/60', className)}>
      <span className="shrink-0">{label}</span>
      <input type="number" aria-label={label} value={Number.isFinite(value) ? value : ''} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))}
        className="h-7 w-full min-w-0 bg-transparent text-right font-mono text-xs text-fg outline-none" />
      {unit && <span className="shrink-0 pr-2">{unit}</span>}
    </label>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3">
      <span className="min-w-0"><span className="block text-xs text-fg-muted">{label}</span>{hint && <span className="block text-2xs text-fg-subtle">{hint}</span>}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[rgb(var(--accent))]" />
    </label>
  );
}
