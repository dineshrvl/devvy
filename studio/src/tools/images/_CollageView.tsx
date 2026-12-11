import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, Segmented, Select } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, numIn, oneOf, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, copyBlob, download, formatBytes } from '~/lib/util';
import { canvasBlob, loadBitmap, makeCanvas } from '~/tools/_shared/image';
import { WEB_FONTS, loadWebFont } from '~/tools/_shared/webFonts';
import {
  DEFAULT_FIT, LAYOUTS, PAGE_SIZES, cascade, cellAt, cellRects, drawCollage, exportSize, gridFor, layoutOf, pageOf, panBy, swap,
  type Caption, type CollageStyle, type Fit, type Unit,
} from './_collage';
import { ColorInput, Group, Row, Slider, Toggle, useFit } from './_ViewBits';

interface Photo { id: string; bmp: ImageBitmap; name: string }
const FONTS: Record<string, { label: string; stack: string }> = {
  sans: { label: 'Sans-serif', stack: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif' },
  serif: { label: 'Serif', stack: 'Georgia, Cambria, "Times New Roman", serif' },
  anton: { label: WEB_FONTS.anton.label, stack: WEB_FONTS.anton.stack },
  script: { label: 'Script', stack: '"Snell Roundhand", "Brush Script MT", "Segoe Script", cursive' },
};
const stackOf = (id: string) => (FONTS[id] ?? FONTS.sans).stack;
let seq = 0;
const uid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
const caption = (o: Partial<Caption> = {}): Caption => ({ id: uid('c'), text: 'Summer 2026', x: 50, y: 90, size: 64, color: '#ffffff', font: 'sans', bold: true, outline: false, box: true, boxColor: '#00000099', ...o });
const START_LAYOUT: Record<string, string> = { 'photo-grid': 'g4', 'photo-mosaic': 'mosaic-5', 'freeform-collage': 'free' };

const STYLE0: CollageStyle = { gap: 16, margin: 16, radius: 12, bg: 'color', color: '#ffffff', from: '#f472b6', to: '#6366f1', angle: 135 };
const listOf = (v: unknown) => (Array.isArray(v) ? v.slice(0, 60) : []);

export default function CollageView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [pageId, setPageId] = useState(() => oneOf(s0?.page, PAGE_SIZES.map((p) => p.id), 'ig-square'));
  const [layoutId, setLayoutId] = useState(() => oneOf(s0?.layout, LAYOUTS.map((l) => l.id), START_LAYOUT[entry ?? ''] ?? 'g4'));
  const [photos, setPhotos] = useState<Photo[]>([]);
  // Saved pans and free positions wait for the same photos to be added again, in order.
  const [fits, setFits] = useState<Fit[]>(() => listOf(s0?.fits).map((f) => pickOpts(DEFAULT_FIT, f)));
  const [free, setFree] = useState<Unit[]>(() => listOf(s0?.free).filter((u): u is Unit => Array.isArray(u) && u.length === 4 && u.every((n) => typeof n === 'number' && Number.isFinite(n))));
  const [style, setStyle] = useState<CollageStyle>(() => pickOpts(STYLE0, s0?.style, { bg: ['color', 'gradient', 'image'] }));
  const [bgImage, setBgImage] = useState<ImageBitmap | null>(null);
  const [captions, setCaptions] = useState<Caption[]>(() => listOf(s0?.captions).map((c) => pickOpts(caption(), c)));
  const [reopen] = useState(() => fileNames(s0?.photos));
  const [sel, setSel] = useState<number>(-1);
  const [selCap, setSelCap] = useState<string | null>(null);
  const [target, setTarget] = useState(-1);
  const [format, setFormat] = useState<'png' | 'jpg' | 'pdf'>(() => oneOf(s0?.format, ['png', 'jpg', 'pdf'] as const, 'jpg'));
  const [scale, setScale] = useState(() => numIn(s0?.scale, 1, 3, 2));
  const [busy, setBusy] = useState(false);
  const [fontTick, setFontTick] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null), canvasRef = useRef<HTMLCanvasElement>(null);
  const addRef = useRef<HTMLInputElement>(null), bgRef = useRef<HTMLInputElement>(null);
  const into = useRef<number>(-1);
  const drag = useRef<{ kind: 'cell' | 'free' | 'caption'; i: number; id?: string; x: number; y: number; start: Fit | Unit | Caption } | null>(null);

  useScreenState(tabId, { page: pageId, layout: layoutId, style, captions, fits, free, format, scale, photos: photos.length ? photos.map((p) => p.name) : reopen });

  const page = pageOf(pageId), layout = layoutOf(layoutId), isFree = layout.id === 'free';
  const units: Unit[] = isFree ? free : layout.cells;
  const rects = useMemo(() => (isFree ? cellRects(free, page.w, page.h, 0, 0) : cellRects(layout.cells, page.w, page.h, style.gap, style.margin)), [isFree, free, layout, page, style.gap, style.margin]);
  const fit = useFit(stageRef, page.w, page.h, 16);

  // Draw the preview at screen resolution (up to 2x for sharp text), not at full export size.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !fit.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(fit.width * dpr), H = Math.round(fit.height * dpr);
    if (c.width !== W) c.width = W;
    if (c.height !== H) c.height = H;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    drawCollage(ctx, W, H, page.w, rects, photos.map((p) => p.bmp), fits, style, captions, bgImage, stackOf);
    const k = W / page.w;
    const outline = (i: number, color: string) => { const r = rects[i]; if (!r) return; ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 3 * dpr; ctx.setLineDash([8 * dpr, 6 * dpr]); ctx.strokeRect(r.x * k + 1.5, r.y * k + 1.5, r.w * k - 3, r.h * k - 3); ctx.restore(); };
    if (sel >= 0) outline(sel, 'rgba(37,99,235,0.95)');
    if (target >= 0) outline(target, 'rgba(236,72,153,0.95)');
  }, [fit.width, fit.height, page, rects, photos, fits, style, captions, bgImage, sel, target, fontTick]);

  const fontsUsed = [...new Set(captions.map((c) => c.font).filter((f) => f in WEB_FONTS))].join();
  useEffect(() => { for (const f of fontsUsed.split(',').filter(Boolean)) loadWebFont(f).then((ok) => ok && setFontTick((n) => n + 1)); }, [fontsUsed]);

  const addFiles = async (files: File[], at = -1) => {
    const list = files.filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name));
    if (!list.length) { if (files.length) toast.error('Choose image files.'); return; }
    const loaded: Photo[] = [];
    for (const f of list) { try { loaded.push({ id: uid('p'), bmp: await loadBitmap(f), name: f.name }); } catch (e) { toast.error(`${f.name}: ${(e as Error).message}`); } }
    if (!loaded.length) return;
    if (at >= 0 && at < photos.length) {
      // Dropped on a filled cell: the first photo replaces it, any others are added at the end.
      setPhotos((p) => { const n = [...p]; n[at] = loaded[0]; return [...n, ...loaded.slice(1)]; });
      setFits((f) => { const n = [...f]; n[at] = DEFAULT_FIT; return [...n, ...loaded.slice(1).map(() => DEFAULT_FIT)]; });
    } else {
      const next = [...photos, ...loaded];
      setPhotos(next);
      setFits((f) => [...f, ...loaded.map(() => DEFAULT_FIT)]);
      // A grid follows the number of photos until the person picks a layout of their own.
      if (!isFree && layoutId.startsWith('g') && photos.length < next.length && next.length <= 9 && next.length >= 2 && layout.cells.length < next.length) setLayoutId(gridFor(next.length).id);
    }
    setFree((u) => (u.length >= photos.length + loaded.length ? u : [...u, ...cascade(photos.length + loaded.length, [...photos, ...loaded].map((p) => p.bmp.height / p.bmp.width)).slice(u.length)]));
  };
  const remove = (i: number) => {
    setPhotos((p) => p.filter((_, j) => j !== i)); setFits((f) => f.filter((_, j) => j !== i)); setFree((u) => u.filter((_, j) => j !== i));
    setSel(-1);
  };

  const pagePoint = (e: React.PointerEvent | React.DragEvent | React.WheelEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * page.w, y: ((e.clientY - r.top) / r.height) * page.h, scale: page.w / r.width };
  };
  const captionAt = (x: number, y: number) => [...captions].reverse().find((c) => {
    const lines = c.text.split('\n'), w = Math.max(...lines.map((l) => l.length)) * c.size * 0.55, h = lines.length * c.size * 1.2;
    return Math.abs(x - (c.x / 100) * page.w) <= w / 2 + 10 && Math.abs(y - (c.y / 100) * page.h) <= h / 2 + 10;
  });
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pagePoint(e), cap = captionAt(p.x, p.y);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (cap) { setSelCap(cap.id); setSel(-1); drag.current = { kind: 'caption', i: -1, id: cap.id, x: p.x, y: p.y, start: cap }; return; }
    const i = cellAt(rects, p.x, p.y);
    setSel(i); setSelCap(null);
    if (i < 0) return;
    if (isFree) drag.current = { kind: 'free', i, x: p.x, y: p.y, start: free[i] };
    else if (photos[i]) drag.current = { kind: 'cell', i, x: p.x, y: p.y, start: fits[i] ?? DEFAULT_FIT };
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = drag.current;
    if (!g) return;
    const p = pagePoint(e), dx = p.x - g.x, dy = p.y - g.y;
    if (g.kind === 'caption') { const c = g.start as Caption; setCaptions((cs) => cs.map((x) => (x.id === g.id ? { ...x, x: Math.max(0, Math.min(100, c.x + (dx / page.w) * 100)), y: Math.max(0, Math.min(100, c.y + (dy / page.h) * 100)) } : x))); return; }
    if (g.kind === 'free') { const u = g.start as Unit; setFree((list) => list.map((v, j) => (j === g.i ? [u[0] + dx / page.w, u[1] + dy / page.h, u[2], u[3]] as Unit : v))); return; }
    const over = cellAt(rects, p.x, p.y);
    if (over >= 0 && over !== g.i && over < photos.length) { setTarget(over); return; }
    setTarget(-1);
    const ph = photos[g.i];
    if (ph) setFits((f) => f.map((v, j) => (j === g.i ? panBy(g.start as Fit, ph.bmp.width, ph.bmp.height, rects[g.i], dx, dy, 1) : v)));
  };
  const onUp = () => {
    const g = drag.current;
    drag.current = null;
    if (g?.kind === 'cell' && target >= 0 && target !== g.i) {
      // Dragging a photo onto another photo's cell swaps the two.
      setPhotos((p) => swap(p, g.i, target));
      setFits((f) => swap(f, g.i, target));
      setSel(target);
    }
    setTarget(-1);
  };
  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (isFree) return;
    const i = cellAt(rects, pagePoint(e).x, pagePoint(e).y);
    if (i < 0 || !photos[i]) return;
    setFits((f) => f.map((v, j) => (j === i ? { ...v, zoom: Math.max(1, Math.min(5, (v.zoom || 1) * (e.deltaY < 0 ? 1.08 : 1 / 1.08))) } : v)));
  };

  const render = async (): Promise<HTMLCanvasElement> => {
    await Promise.all(fontsUsed.split(',').filter(Boolean).map(loadWebFont));
    const s = exportSize(page, page.print ? 1 : scale), { canvas, ctx } = makeCanvas(s.w, s.h);
    drawCollage(ctx, s.w, s.h, page.w, rects, photos.map((p) => p.bmp), fits, style, captions, bgImage, stackOf, false);
    return canvas;
  };
  const exportBlob = async (): Promise<{ blob: Blob; ext: string }> => {
    const canvas = await render();
    if (format !== 'pdf') return { blob: await canvasBlob(canvas, format, 0.92), ext: format };
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.create(), jpg = await doc.embedJpg(new Uint8Array(await (await canvasBlob(canvas, 'jpg', 0.92)).arrayBuffer()));
    // Print sizes are A4 in points; screen sizes at 96 px per inch.
    const pw = page.print ? (page.w > page.h ? 841.89 : 595.28) : page.w * 0.75, ph = page.print ? (page.w > page.h ? 595.28 : 841.89) : page.h * 0.75;
    doc.addPage([pw, ph]).drawImage(jpg, { x: 0, y: 0, width: pw, height: ph });
    doc.setProducer('Devvy Studio');
    return { blob: new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' }), ext: 'pdf' };
  };
  const save = async (copy = false) => {
    setBusy(true);
    try {
      if (copy) { await copyBlob(await canvasBlob(await render(), 'png')); return; }
      const { blob, ext } = await exportBlob();
      download(blob, `collage-${page.id}.${ext}`);
      toast.success(`Saved ${ext.toUpperCase()} (${formatBytes(blob.size)})`);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };

  const setS = <K extends keyof CollageStyle>(k: K, v: CollageStyle[K]) => setStyle((s) => ({ ...s, [k]: v }));
  const cap = captions.find((c) => c.id === selCap) ?? null;
  const patchCap = (p: Partial<Caption>) => cap && setCaptions((cs) => cs.map((c) => (c.id === cap.id ? { ...c, ...p } : c)));
  const selFit = sel >= 0 ? fits[sel] ?? DEFAULT_FIT : null;
  const pickLayout = (id: string) => {
    setLayoutId(id);
    if (id === 'free' && free.length < photos.length) setFree(cascade(photos.length, photos.map((p) => p.bmp.height / p.bmp.width)));
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="w-[300px] shrink-0 overflow-y-auto border-r border-line scroll-thin">
        <Group title="Photos" right={<span className="text-2xs text-fg-subtle">{photos.length} · {units.length} cells</span>}>
          <input ref={addRef} type="file" accept="image/*" multiple className="hidden" aria-label="Add photos" onChange={(e) => { addFiles([...(e.target.files ?? [])], into.current); into.current = -1; e.target.value = ''; }} />
          <Button variant="primary" className="w-full justify-center" onClick={() => { into.current = -1; addRef.current?.click(); }}><Icon name="ImagePlus" size={13} />Add photos</Button>
          <ul className="space-y-0.5">
            {photos.map((p, i) => (
              <li key={p.id} className={cn('flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs', i === sel ? 'bg-accent/10' : 'hover:bg-raised', i >= units.length && 'opacity-60')}>
                <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => setSel(i)}>{i + 1}. {p.name}</button>
                {i >= units.length && <span className="text-2xs text-fg-subtle">not shown</span>}
                <button type="button" aria-label={`Remove ${p.name}`} className="rounded p-0.5 text-fg-subtle hover:text-fg" onClick={() => remove(i)}><Icon name="X" size={12} /></button>
              </li>
            ))}
          </ul>
          <p className="text-2xs leading-4 text-fg-subtle">Drop photos on a cell to fill it. Drag inside a cell to move the photo, scroll to zoom, and drag it onto another cell to swap the two.</p>
        </Group>

        <Group title="Layout">
          <Select value={pageId} onChange={setPageId} choices={PAGE_SIZES.map((p) => ({ value: p.id, label: p.label }))} />
          <div className="grid grid-cols-3 gap-1.5">
            {LAYOUTS.map((l) => (
              <button key={l.id} type="button" title={l.label} aria-label={`Layout ${l.label}`} onClick={() => pickLayout(l.id)}
                className={cn('flex h-12 items-center justify-center rounded-md border p-1', l.id === layoutId ? 'border-accent bg-accent/10' : 'border-line hover:bg-raised')}>
                {l.id === 'free' ? <span className="text-2xs text-fg-muted">Freeform</span> : (
                  <svg viewBox="0 0 40 40" className="h-9 w-9" aria-hidden>{l.cells.map(([x, y, w, h], i) => <rect key={i} x={x * 40 + 1} y={y * 40 + 1} width={w * 40 - 2} height={h * 40 - 2} rx={1.5} className="fill-fg-subtle/50" />)}</svg>
                )}
              </button>
            ))}
          </div>
          {!isFree && <>
            <Slider label="Spacing" value={style.gap} onChange={(v) => setS('gap', v)} min={0} max={80} unit=" px" />
            <Slider label="Outer margin" value={style.margin} onChange={(v) => setS('margin', v)} min={0} max={120} unit=" px" />
          </>}
          <Slider label="Rounded corners" value={style.radius} onChange={(v) => setS('radius', v)} min={0} max={120} unit=" px" />
          {sel >= 0 && selFit && !isFree && photos[sel] && <>
            <Slider label={`Zoom photo ${sel + 1}`} value={Math.round(selFit.zoom * 100)} onChange={(v) => setFits((f) => f.map((x, j) => (j === sel ? { ...x, zoom: v / 100 } : x)))} min={100} max={500} unit="%" />
            <Button variant="ghost" onClick={() => setFits((f) => f.map((x, j) => (j === sel ? DEFAULT_FIT : x)))}><Icon name="RotateCcw" size={13} />Reset position</Button>
          </>}
          {sel >= 0 && isFree && free[sel] && (
            <Slider label={`Size of photo ${sel + 1}`} value={Math.round(free[sel][2] * 100)} min={5} max={100} unit="%"
              onChange={(v) => setFree((u) => u.map((x, j) => (j === sel ? [x[0], x[1], v / 100, (v / 100) * (photos[j] ? photos[j].bmp.height / photos[j].bmp.width : 1) * (page.w / page.h)] as Unit : x)))} />
          )}
        </Group>

        <Group title="Background">
          <Segmented value={style.bg} onChange={(v) => setS('bg', v)} className="w-full [&>button]:flex-1" items={[{ value: 'color', label: 'Colour' }, { value: 'gradient', label: 'Gradient' }, { value: 'image', label: 'Image' }]} />
          {style.bg === 'color' && <Row label="Colour"><ColorInput label="Background colour" value={style.color} onChange={(v) => setS('color', v)} /></Row>}
          {style.bg === 'gradient' && <>
            <Row label="From and to"><div className="flex justify-end gap-1.5"><ColorInput label="Gradient start" value={style.from} onChange={(v) => setS('from', v)} /><ColorInput label="Gradient end" value={style.to} onChange={(v) => setS('to', v)} /></div></Row>
            <Slider label="Angle" value={style.angle} onChange={(v) => setS('angle', v)} min={0} max={360} unit="°" />
          </>}
          {style.bg === 'image' && <>
            <input ref={bgRef} type="file" accept="image/*" className="hidden" aria-label="Background image" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) try { setBgImage(await loadBitmap(f)); } catch (err) { toast.error((err as Error).message); } }} />
            <Button className="w-full" onClick={() => bgRef.current?.click()}><Icon name="ImagePlus" size={13} />{bgImage ? 'Change background image' : 'Choose a background image'}</Button>
          </>}
        </Group>

        <Group title="Captions" right={<button type="button" className="text-2xs text-fg-muted hover:text-fg" onClick={() => { const c = caption({ y: captions.length ? 50 : 90 }); setCaptions((cs) => [...cs, c]); setSelCap(c.id); }}>Add</button>}>
          {!captions.length && <p className="text-2xs text-fg-subtle">No captions. Press Add, then drag the text on the preview.</p>}
          {captions.map((c) => (
            <button key={c.id} type="button" onClick={() => setSelCap(c.id)} className={cn('block w-full truncate rounded-md px-1.5 py-1 text-left text-xs', c.id === selCap ? 'bg-accent/10' : 'hover:bg-raised')}>{c.text || 'Empty caption'}</button>
          ))}
          {cap && <>
            <textarea value={cap.text} rows={2} aria-label="Caption text" onChange={(e) => patchCap({ text: e.target.value })} className="w-full resize-y rounded-md border border-line bg-raised px-2 py-1.5 text-xs text-fg outline-none focus:border-accent/60" />
            <Row label="Font"><Select value={cap.font} onChange={(v) => patchCap({ font: v })} choices={Object.entries(FONTS).map(([value, f]) => ({ value, label: f.label }))} /></Row>
            <Slider label="Size" value={cap.size} onChange={(v) => patchCap({ size: v })} min={12} max={300} unit=" px" />
            <Row label="Colour"><div className="flex justify-end"><ColorInput label="Caption colour" value={cap.color} onChange={(v) => patchCap({ color: v })} /></div></Row>
            <Toggle label="Bold" checked={cap.bold} onChange={(v) => patchCap({ bold: v })} />
            <Toggle label="Black outline" checked={cap.outline} onChange={(v) => patchCap({ outline: v })} />
            <Toggle label="Box behind the text" checked={cap.box} onChange={(v) => patchCap({ box: v })} />
            {cap.box && <Row label="Box colour"><div className="flex justify-end"><ColorInput label="Box colour" value={cap.boxColor.slice(0, 7)} onChange={(v) => patchCap({ boxColor: `${v}99` })} /></div></Row>}
            <Button variant="ghost" onClick={() => { setCaptions((cs) => cs.filter((c) => c.id !== cap.id)); setSelCap(null); }}><Icon name="Trash2" size={13} />Delete caption</Button>
          </>}
        </Group>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Collage" right={<>
          <Select value={format} onChange={(v) => setFormat(v as 'png' | 'jpg' | 'pdf')} choices={[{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }, { value: 'pdf', label: 'PDF' }]} />
          {!page.print && <Select value={String(scale)} onChange={(v) => setScale(Number(v))} choices={[{ value: '1', label: '1×' }, { value: '2', label: '2× (sharper)' }, { value: '3', label: '3×' }]} />}
          <Button onClick={() => save(true)} disabled={busy || !photos.length} className="ml-1.5" aria-label="Copy"><Icon name="Copy" size={13} /></Button>
          <Button variant="primary" onClick={() => save()} disabled={busy || !photos.length} className="ml-1"><Icon name="Download" size={13} />Download</Button>
        </>}>
          <Badge>{exportSize(page, page.print ? 1 : scale).w} × {exportSize(page, page.print ? 1 : scale).h}</Badge>
        </PaneHead>
        <div ref={stageRef} className="checker relative flex min-h-0 flex-1 items-center justify-center"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const p = canvasRef.current ? pagePoint(e) : null; addFiles([...e.dataTransfer.files], p ? cellAt(rects, p.x, p.y) : -1); }}>
          {!photos.length && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-canvas/70">
              <Empty icon="LayoutGrid" title="Add photos to start a collage" hint="Choose or drop up to nine photos. They fill the cells in order; pick another layout or size at any time.">
                <ReopenNote names={reopen} />
                <Button variant="primary" onClick={() => addRef.current?.click()} className="mt-1"><Icon name="ImagePlus" size={13} />Add photos</Button>
              </Empty>
            </div>
          )}
          <canvas ref={canvasRef} aria-label="Collage preview. Drag photos to move or swap them." style={{ width: fit.width || undefined, height: fit.height || undefined }}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}
            onDoubleClick={(e) => { const i = cellAt(rects, pagePoint(e as unknown as React.PointerEvent).x, pagePoint(e as unknown as React.PointerEvent).y); if (i >= 0) { into.current = i; addRef.current?.click(); } }}
            className="touch-none shadow-lg" />
        </div>
      </div>
    </div>
  );
}
