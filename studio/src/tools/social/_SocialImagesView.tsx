import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, FitTabs, Icon, IconButton, Segmented, Select, Switch, TextInput, inputCls } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyBlob, download, formatBytes } from '~/lib/util';
import { canvasBlob, loadBitmap, makeCanvas } from '~/tools/_shared/image';
import { rename } from '~/tools/_shared/files';
import {
  ENTRY_STARTS, FONTS, OVERLAYS, PRESETS, SHAPES, STICKERS, TEMPLATES, canvasMeasure, commit, defaultDesign, encodeUnder, exportName, historyOf, hitTest, makeTemplate, newId, photoLayer, presetForEntry, presetLabel,
  redo, render, renderResize, reviveDesign, shapeLayer, snap, stickerLayer, textLayer, undo,
  type Design, type History, type Layer, type LogoPos, type OverlayKind, type Preset, type Source,
} from './_compose';
import { loadWebFont, webFontsIn } from '~/tools/_shared/webFonts';
import { useScreenState, type ScreenState } from '~/state/screenState';
import { fileNames, isRec, numIn, oneOf, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';

const STORE = 'devvy:social-images:design';
const HEX = /^#[0-9a-f]{6}$/i;

function loadDesign(profile: boolean): Design {
  let saved: unknown = null;
  try { saved = JSON.parse(localStorage.getItem(STORE) ?? 'null'); } catch { /* use defaults */ }
  return reviveDesign(saved, profile);
}

/* ---------- small form pieces ---------- */

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="border-b border-line px-3 py-3">
      <div className="mb-2.5 flex items-center justify-between"><span className="eyebrow">{title}</span>{right}</div>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}
function Field({ label, value, children }: { label: string; value?: string; children: ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1 flex items-baseline justify-between gap-2"><span className="text-xs text-fg-muted">{label}</span>{value && <span className="font-mono text-2xs text-fg">{value}</span>}</div>
      {children}
    </label>
  );
}
function Slider({ label, value, onChange, min, max, step = 1, unit = '' }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string }) {
  return (
    <Field label={label} value={`${value}${unit}`}>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-6 w-full accent-[rgb(var(--accent))]" />
    </Field>
  );
}
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <div className="flex gap-1.5">
        <input type="color" value={HEX.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} className="h-7 w-9 shrink-0 cursor-pointer rounded-md border border-line bg-raised p-0.5" />
        <TextInput value={value} onChange={(e) => onChange(e.target.value)} className="font-mono" aria-label={`${label} hex`} />
      </div>
    </Field>
  );
}
function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div><div className="text-xs text-fg">{label}</div>{hint && <div className="text-2xs text-fg-subtle">{hint}</div>}</div>
      <Switch checked={checked} onChange={onChange} />
    </div>
  );
}
function ImagePick({ label, file, onPick, onClear }: { label: string; file: string | null; onPick: (f: File) => void; onClear: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-1.5">
      <input ref={ref} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ''; }} />
      <Button onClick={() => ref.current?.click()} className="min-w-0 flex-1 justify-start"><Icon name="ImagePlus" size={13} /><span className="truncate">{file ?? label}</span></Button>
      {file && <Button variant="ghost" onClick={onClear} aria-label={`Remove ${label.toLowerCase()}`}><Icon name="X" size={13} /></Button>}
    </div>
  );
}

const presetChoices = [...PRESETS.map((p) => ({ value: p.id, label: presetLabel(p) })), { value: 'custom', label: 'Custom size' }];
const safeColor = (v: string, fallback: string) => (HEX.test(v) ? v : fallback);

/* ---------- compose ---------- */

type Pic = { bmp: ImageBitmap; name: string };
const layerName = (l: Layer) => (l.type === 'text' ? l.text.replace(/\s+/g, ' ').slice(0, 28) || 'Empty text' : l.type === 'sticker' ? `Sticker ${l.emoji}` : l.type === 'photo' ? l.name : SHAPES.find((s) => s.value === l.shape)?.label ?? 'Shape');
const layerIcon = (l: Layer) => (l.type === 'text' ? 'Type' : l.type === 'sticker' ? 'Smile' : l.type === 'photo' ? 'Image' : 'Shapes');
type PhotoAsset = { src: Source; file: File; cut?: 'model' | 'colour' };
const clampPct = (v: number) => Math.max(-20, Math.min(120, v));

type Keep = (state: ScreenState) => void;

function Compose({ entry, saved, keep }: { entry?: string; saved?: Record<string, unknown>; keep: Keep }) {
  const start = useMemo(() => presetForEntry(entry), [entry]);
  const [presetId, setPresetId] = useState(() => oneOf(saved?.preset, [...PRESETS.map((p) => p.id), 'custom'], start.id));
  const [custom, setCustom] = useState(() => pickOpts({ w: 1200, h: 1200 }, saved?.custom));
  // A saved item starts from its design; a template entry (Quote card, Poster…) from that template; otherwise the design kept from last time.
  const [hist, setHist] = useState<History<Design>>(() => historyOf(isRec(saved?.design) ? reviveDesign(saved.design) : entry && ENTRY_STARTS[entry] ? makeTemplate(ENTRY_STARTS[entry].template) : loadDesign(!!start.circle)));
  // Pictures are not saved: the names of those that were used are shown until a picture is chosen.
  const [reopen, setReopen] = useState(() => fileNames(saved?.pictures));
  const d = hist.present;
  const [selected, setSelected] = useState<string | null>(null);
  const [bg, setBg] = useState<Pic | null>(null);
  const [logo, setLogo] = useState<Pic | null>(null);
  const [guides, setGuides] = useState(() => saved?.guides !== false);
  const [circle, setCircle] = useState(() => (typeof saved?.circle === 'boolean' ? saved.circle : !!start.circle));
  const [format, setFormat] = useState<'png' | 'jpg' | 'webp'>(() => oneOf(saved?.format, ['png', 'jpg', 'webp'] as const, 'png'));
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [snapLines, setSnapLines] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const [stickers, setStickers] = useState(false);
  const [photos, setPhotos] = useState<Record<string, PhotoAsset>>({});
  const [cutting, setCutting] = useState<string | null>(null);
  const [fontTick, setFontTick] = useState(0);
  const photoRef = useRef<HTMLInputElement>(null);
  const replaceFor = useRef<string | null>(null);
  const pictureNames = [bg?.name, logo?.name, ...Object.values(photos).map((p) => p.file.name)].filter((x): x is string => !!x);
  useEffect(() => { if (pictureNames.length) setReopen([]); }, [pictureNames.length]);
  const designState = hist.present;
  useEffect(() => {
    keep({ preset: presetId, custom, design: { ...designState, layers: designState.layers.filter((l) => l.type !== 'photo') }, guides, circle, format, pictures: pictureNames.length ? pictureNames : reopen });
  }, [presetId, custom, designState, guides, circle, format, pictureNames.join('\n'), reopen]); // eslint-disable-line react-hooks/exhaustive-deps
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: string; px: number; py: number; x: number; y: number } | null>(null);

  /** Every edit goes through here so it can be undone. Edits sharing a key within a moment become one step. */
  const change = useCallback((fn: (p: Design) => Design, key?: string) => setHist((h) => commit(h, fn(h.present), key)), []);
  const set = useCallback(<K extends keyof Design>(k: K, v: Design[K]) => change((p) => ({ ...p, [k]: v }), `d:${String(k)}`), [change]);
  const patch = useCallback((id: string, p: Partial<Layer>, key?: string) =>
    change((x) => ({ ...x, layers: x.layers.map((l) => (l.id === id ? ({ ...l, ...p } as Layer) : l)) }), key ?? `l:${id}:${Object.keys(p).join()}`), [change]);
  const sel = d.layers.find((l) => l.id === selected) ?? null;

  const preset: Preset = useMemo(() => presetId === 'custom'
    ? { id: 'custom', platform: 'Any', name: 'Custom', w: Math.min(8000, Math.max(16, Math.round(custom.w) || 16)), h: Math.min(8000, Math.max(16, Math.round(custom.h) || 16)) }
    : PRESETS.find((p) => p.id === presetId) ?? PRESETS[0], [presetId, custom]);

  const photoSrc = useMemo(() => Object.fromEntries(Object.entries(photos).map(([k, v]) => [k, v.src])), [photos]);
  // Colours typed by hand may be half-finished; draw with a valid stand-in rather than failing.
  const drawable = useMemo<Design>(() => ({
    ...d, color: safeColor(d.color, '#000000'), from: safeColor(d.from, '#000000'), to: safeColor(d.to, '#000000'), overlayColor: safeColor(d.overlayColor ?? '', '#000000'),
    layers: d.layers.map((l) => (l.type === 'text'
      ? { ...l, color: safeColor(l.color, '#ffffff'), color2: l.color2 && HEX.test(l.color2) ? l.color2 : '', shadowColor: safeColor(l.shadowColor, '#000000'), strokeColor: safeColor(l.strokeColor, '#000000'), boxColor: safeColor(l.boxColor, '#000000') }
      : l.type === 'shape' ? { ...l, fill: safeColor(l.fill, '#000000'), strokeColor: safeColor(l.strokeColor, '#000000') }
      : l.type === 'photo' ? { ...l, outlineColor: safeColor(l.outlineColor, '#ffffff') } : l)),
  }), [d]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    if (c.width !== preset.w) c.width = preset.w;
    if (c.height !== preset.h) c.height = preset.h;
    const ctx = c.getContext('2d');
    if (ctx) render(ctx, preset.w, preset.h, drawable, { bg: bg?.bmp, logo: logo?.bmp, photos: photoSrc }, { guides, circle, preset, selected, snapX: snapLines.x, snapY: snapLines.y });
  }, [preset, drawable, bg, logo, guides, circle, selected, snapLines, photoSrc, fontTick]);

  // Bundled fonts (Anton) are fetched the first time a layer uses one; redraw when it arrives.
  const fontsUsed = webFontsIn(d.layers.map((l) => (l.type === 'text' ? l.font : undefined))).join();
  useEffect(() => {
    let live = true;
    for (const id of fontsUsed.split(',').filter(Boolean)) loadWebFont(id).then((ok) => { if (ok && live) setFontTick((n) => n + 1); });
    return () => { live = false; };
  }, [fontsUsed]);

  useEffect(() => {
    const t = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(d)); } catch { /* storage full or blocked */ } }, 400);
    return () => clearTimeout(t);
  }, [d]);

  const pickPreset = (id: string) => { setPresetId(id); setCircle(!!PRESETS.find((p) => p.id === id)?.circle); };
  const pickBg = async (f: File) => {
    try { const bmp = await loadBitmap(f); setBg({ bmp, name: f.name }); set('bgType', 'image'); }
    catch (e) { toast.error((e as Error).message); }
  };
  const pickLogo = async (f: File) => {
    try { setLogo({ bmp: await loadBitmap(f), name: f.name }); } catch (e) { toast.error((e as Error).message); }
  };
  /** The finished image. A size with a file limit (YouTube's 2 MB) is kept under it: JPG and WebP lower their quality, PNG becomes JPG. */
  const exportBlob = async (): Promise<{ blob: Blob; ext: string; note?: string }> => {
    await Promise.all(fontsUsed.split(',').filter(Boolean).map(loadWebFont));
    const { canvas, ctx } = makeCanvas(preset.w, preset.h);
    render(ctx, preset.w, preset.h, drawable, { bg: bg?.bmp, logo: logo?.bmp, photos: photoSrc });
    const blob = await canvasBlob(canvas, format, 0.92);
    if (!preset.maxBytes || blob.size <= preset.maxBytes) return { blob, ext: format };
    const lossy = format === 'png' ? 'jpg' : format;
    const r = await encodeUnder((q) => canvasBlob(canvas, lossy, q), preset.maxBytes);
    const limit = formatBytes(preset.maxBytes);
    return { blob: r.blob, ext: lossy, note: r.fits
      ? `${format === 'png' ? 'Saved as JPG' : `Quality lowered to ${Math.round(r.quality * 100)}%`} to stay under the ${limit} limit.`
      : `Still over the ${limit} limit at the lowest quality. Simplify the background.` };
  };
  const run = async (what: 'save' | 'copy') => {
    setBusy(true);
    try {
      const { blob, ext, note } = await exportBlob();
      if (what === 'save') { download(blob, exportName(preset, ext)); toast.success(`Saved ${preset.w} × ${preset.h} ${ext.toUpperCase()} (${formatBytes(blob.size)})`, note ? { description: note } : undefined); }
      else await copyBlob(blob);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };

  const add = (l: Layer) => { change((p) => ({ ...p, layers: [...p.layers, l] })); setSelected(l.id); };
  const pickPhoto = async (f: File) => {
    try {
      const bmp = await loadBitmap(f), target = replaceFor.current;
      replaceFor.current = null;
      if (target) { setPhotos((m) => ({ ...m, [target]: { src: bmp, file: f } })); patch(target, { aspect: bmp.height / bmp.width, name: f.name }); return; }
      const l = photoLayer({ aspect: bmp.height / bmp.width, name: f.name, w: Math.min(60, Math.max(20, (45 * preset.h) / preset.w / Math.max(0.5, bmp.height / bmp.width))) });
      setPhotos((m) => ({ ...m, [l.id]: { src: bmp, file: f } }));
      add(l);
    } catch (e) { toast.error((e as Error).message); }
  };
  const cutPhoto = async (id: string) => {
    const a = photos[id];
    if (!a) return;
    setCutting(id);
    try {
      const { cutOut } = await import('~/tools/_shared/cutout');
      const r = await cutOut(a.file);
      setPhotos((m) => ({ ...m, [id]: { ...a, src: r.canvas, cut: r.how } }));
      patch(id, { aspect: r.canvas.height / r.canvas.width, outline: 1.2, shadow: true });
      toast.success(r.how === 'model' ? 'Background removed with the segmentation model on the Devvy backend.' : 'Background removed on this device by its colour. For busy backgrounds, start the Devvy backend.');
    } catch (e) { toast.error((e as Error).message); }
    finally { setCutting(null); }
  };
  const remove = (id: string) => { change((p) => ({ ...p, layers: p.layers.filter((l) => l.id !== id) })); if (selected === id) setSelected(null); };
  const duplicate = (id: string) => {
    const src = d.layers.find((l) => l.id === id);
    if (src) add({ ...src, id: newId(), x: clampPct(src.x + 3), y: clampPct(src.y + 3) });
  };
  const reorder = (id: string, by: number) => change((p) => {
    const i = p.layers.findIndex((l) => l.id === id), j = i + by;
    if (i < 0 || j < 0 || j >= p.layers.length) return p;
    const layers = [...p.layers]; [layers[i], layers[j]] = [layers[j], layers[i]];
    return { ...p, layers };
  });
  const applyTemplate = (id: string) => {
    change((p) => { const t = makeTemplate(id); return p.bgType === 'image' && bg ? { ...p, layers: t.layers } : t; });
    setSelected(null);
  };
  const doUndo = () => setHist(undo), doRedo = () => setHist(redo);

  /* Pointer position in canvas pixels. */
  const at = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { px: ((e.clientX - r.left) / r.width) * preset.w, py: ((e.clientY - r.top) / r.height) * preset.h };
  };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { px, py } = at(e), id = hitTest(canvasMeasure(ctx), d.layers, preset.w, preset.h, px, py);
    setSelected(id);
    e.currentTarget.focus();
    if (!id) return;
    const l = d.layers.find((x) => x.id === id)!;
    drag.current = { id, px, py, x: l.x, y: l.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = drag.current;
    if (!g) return;
    const { px, py } = at(e);
    let x = clampPct(g.x + ((px - g.px) / preset.w) * 100), y = clampPct(g.y + ((py - g.py) / preset.h) * 100);
    let sx: number | null = null, sy: number | null = null;
    if (!e.altKey) { const a = snap(x, [50]), b = snap(y, [50]); x = a.v; y = b.v; sx = a.hit; sy = b.hit; }
    if (e.shiftKey) { if (Math.abs(px - g.px) > Math.abs(py - g.py)) y = g.y; else x = g.x; }
    setSnapLines({ x: sx, y: sy });
    patch(g.id, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }, `move:${g.id}`);
  };
  const onUp = () => { drag.current = null; setSnapLines({ x: null, y: null }); };
  const onKey = (e: React.KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
    if (mod && k === 'y') { e.preventDefault(); doRedo(); return; }
    if (!sel) return;
    if (mod && k === 'd') { e.preventDefault(); duplicate(sel.id); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(sel.id); return; }
    if (e.key === 'Escape') { setSelected(null); return; }
    const step = e.shiftKey ? 2 : 0.5, mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (mv[e.key]) { e.preventDefault(); patch(sel.id, { x: clampPct(sel.x + mv[e.key][0]), y: clampPct(sel.y + mv[e.key][1]) }, `move:${sel.id}`); }
  };

  const p = <K extends string>(k: K) => (v: any) => sel && patch(sel.id, { [k]: v } as any);

  return (
    <div className="flex h-full min-h-0">
      <aside className="w-[300px] shrink-0 overflow-y-auto border-r border-line scroll-thin">
        <Section title="Size">
          <Select value={presetId} onChange={pickPreset} choices={presetChoices} />
          {presetId === 'custom' && (
            <div className="flex items-center gap-1.5">
              <TextInput type="number" min={16} max={8000} value={custom.w} onChange={(e) => setCustom({ ...custom, w: Number(e.target.value) })} aria-label="Width in pixels" className="font-mono" />
              <span className="text-xs text-fg-subtle">×</span>
              <TextInput type="number" min={16} max={8000} value={custom.h} onChange={(e) => setCustom({ ...custom, h: Number(e.target.value) })} aria-label="Height in pixels" className="font-mono" />
              <span className="text-2xs text-fg-subtle">px</span>
            </div>
          )}
          {preset.note && <p className="text-2xs leading-4 text-fg-subtle">{preset.note}</p>}
        </Section>

        <Section title="Templates">
          <div className="grid grid-cols-3 gap-1.5">
            {TEMPLATES.map((t) => <Button key={t.id} onClick={() => applyTemplate(t.id)} className="justify-center px-1 text-2xs" aria-label={`Use the ${t.name} template`}>{t.name}</Button>)}
          </div>
          <p className="text-2xs text-fg-subtle">A template replaces the layers{d.bgType === 'image' && bg ? ' and keeps your photo' : ' and background'}. Undo brings the old design back.</p>
        </Section>

        <Section title="Background">
          <Segmented value={d.bgType} onChange={(v) => set('bgType', v)} className="w-full [&>button]:flex-1"
            items={[{ value: 'gradient', label: 'Gradient' }, { value: 'color', label: 'Colour' }, { value: 'image', label: 'Image' }]} />
          {d.bgType === 'color' && <ColorField label="Colour" value={d.color} onChange={(v) => set('color', v)} />}
          {d.bgType === 'gradient' && <>
            <div className="grid grid-cols-2 gap-2"><ColorField label="From" value={d.from} onChange={(v) => set('from', v)} /><ColorField label="To" value={d.to} onChange={(v) => set('to', v)} /></div>
            <Slider label="Angle" value={d.angle} onChange={(v) => set('angle', v)} min={0} max={360} unit="°" />
          </>}
          {d.bgType === 'image' && <>
            <ImagePick label="Choose an image" file={bg?.name ?? null} onPick={pickBg} onClear={() => setBg(null)} />
            {!bg && <p className="text-2xs text-fg-subtle">You can also drop an image on the preview.</p>}
            <Segmented value={d.fit} onChange={(v) => set('fit', v)} className="w-full [&>button]:flex-1" items={[{ value: 'cover', label: 'Fill the frame' }, { value: 'contain', label: 'Fit inside' }]} />
            <Slider label="Zoom" value={d.zoom} onChange={(v) => set('zoom', v)} min={100} max={300} step={5} unit="%" />
            <Slider label="Horizontal position" value={d.posX} onChange={(v) => set('posX', v)} min={0} max={100} unit="%" />
            <Slider label="Vertical position" value={d.posY} onChange={(v) => set('posY', v)} min={0} max={100} unit="%" />
            <Slider label="Darken for legibility" value={d.dim} onChange={(v) => set('dim', v)} min={0} max={90} unit="%" />
            <Slider label="Blur" value={d.blur} onChange={(v) => set('blur', v)} min={0} max={40} unit=" px" />
            {d.fit === 'contain' && <ColorField label="Colour around the image" value={d.color} onChange={(v) => set('color', v)} />}
          </>}
          <Field label="Shade for legibility"><Select value={d.overlay ?? 'none'} onChange={(v) => set('overlay', v as OverlayKind)} choices={OVERLAYS} /></Field>
          {d.overlay && d.overlay !== 'none' && <>
            <ColorField label="Shade colour" value={d.overlayColor} onChange={(v) => set('overlayColor', v)} />
            <Slider label="Shade strength" value={d.overlayStrength} onChange={(v) => set('overlayStrength', v)} min={0} max={100} unit="%" />
          </>}
        </Section>

        <Section title="Layers" right={<span className="text-2xs text-fg-subtle">{d.layers.length}</span>}>
          <div className="flex gap-1.5">
            <Button onClick={() => add(textLayer({ y: 50 }))} className="flex-1 justify-center"><Icon name="Type" size={13} />Text</Button>
            <Button onClick={() => add(shapeLayer())} className="flex-1 justify-center"><Icon name="Shapes" size={13} />Shape</Button>
            <Button onClick={() => setStickers((v) => !v)} className="flex-1 justify-center" aria-expanded={stickers}><Icon name="Smile" size={13} />Sticker</Button>
            <Button onClick={() => { replaceFor.current = null; photoRef.current?.click(); }} className="flex-1 justify-center" aria-label="Add a photo layer"><Icon name="Image" size={13} />Photo</Button>
          </div>
          <input ref={photoRef} type="file" accept="image/*" className="hidden" aria-label="Photo file" onChange={(e) => { const f = e.target.files?.[0]; if (f) pickPhoto(f); e.target.value = ''; }} />
          {stickers && (
            <div className="grid grid-cols-8 gap-0.5 rounded-md border border-line bg-raised p-1">
              {STICKERS.map((s) => <button key={s} type="button" aria-label={`Add sticker ${s}`} className="rounded py-0.5 text-base hover:bg-hover" onClick={() => add(stickerLayer({ emoji: s }))}>{s}</button>)}
            </div>
          )}
          {!d.layers.length && <p className="text-2xs text-fg-subtle">No layers yet. Add text, a shape, a sticker or a photo.</p>}
          <ul className="space-y-0.5">
            {[...d.layers].reverse().map((l) => (
              <li key={l.id} className={cn('flex items-center gap-1 rounded-md border px-1.5 py-1', l.id === selected ? 'border-accent/60 bg-accent/10' : 'border-transparent hover:bg-raised')}>
                <button type="button" onClick={() => setSelected(l.id)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                  <Icon name={layerIcon(l)} size={12} className="shrink-0 text-fg-subtle" />
                  <span className={cn('truncate text-xs', l.hidden ? 'text-fg-subtle line-through' : 'text-fg')}>{layerName(l)}</span>
                </button>
                <MiniBtn icon={l.hidden ? 'EyeOff' : 'Eye'} label={l.hidden ? 'Show layer' : 'Hide layer'} onClick={() => patch(l.id, { hidden: !l.hidden })} />
                <MiniBtn icon="ChevronUp" label="Bring forward" onClick={() => reorder(l.id, 1)} />
                <MiniBtn icon="ChevronDown" label="Send backward" onClick={() => reorder(l.id, -1)} />
                <MiniBtn icon="CopyPlus" label="Duplicate layer" onClick={() => duplicate(l.id)} />
                <MiniBtn icon="Trash2" label="Delete layer" onClick={() => remove(l.id)} />
              </li>
            ))}
          </ul>
          <p className="text-2xs leading-4 text-fg-subtle">Drag a layer on the preview to move it. It snaps to the centre; hold Alt to stop snapping or Shift to move along one axis. Arrow keys nudge, Delete removes.</p>
        </Section>

        {sel?.type === 'text' && (
          <Section title="Selected text">
            <textarea value={sel.text} onChange={(e) => patch(sel.id, { text: e.target.value })} rows={2} placeholder="Text" aria-label="Layer text" className={cn(inputCls, 'h-auto resize-y py-1.5 leading-5')} />
            <Field label="Font"><Select value={sel.font} onChange={p('font')} choices={Object.entries(FONTS).map(([value, f]) => ({ value, label: f.label }))} /></Field>
            <Slider label="Size" value={sel.size} onChange={p('size')} min={12} max={520} step={2} />
            <Slider label="Weight" value={sel.weight} onChange={p('weight')} min={100} max={900} step={100} />
            <Field label="Alignment"><Segmented value={sel.align} onChange={p('align')} className="w-full [&>button]:flex-1" items={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} /></Field>
            <div className="grid grid-cols-2 gap-2"><Toggle label="Italic" checked={sel.italic} onChange={p('italic')} /><Toggle label="Capitals" checked={sel.upper} onChange={p('upper')} /></div>
            <ColorField label="Colour" value={sel.color} onChange={p('color')} />
            <Toggle label="Gradient fill" checked={!!sel.color2} onChange={(v) => patch(sel.id, { color2: v ? '#f472b6' : '' })} hint="Blends from the colour above to a second colour, top to bottom." />
            {!!sel.color2 && <ColorField label="Second colour" value={sel.color2} onChange={p('color2')} />}
            <Slider label="Box width" value={sel.width} onChange={p('width')} min={10} max={100} unit="%" />
            <Slider label="Line height" value={sel.lineHeight} onChange={p('lineHeight')} min={0.8} max={2} step={0.01} />
            <Slider label="Letter spacing" value={sel.spacing} onChange={p('spacing')} min={-10} max={60} />
            <Field label="Shadow effect"><Select value={sel.shadow} onChange={p('shadow')} choices={[
              { value: 'none', label: 'None' }, { value: 'soft', label: 'Soft drop shadow' }, { value: 'hard', label: 'Hard offset shadow' }, { value: 'long', label: 'Long shadow' }, { value: 'glow', label: 'Glow (neon)' }]} /></Field>
            {sel.shadow !== 'none' && <ColorField label="Shadow colour" value={sel.shadowColor} onChange={p('shadowColor')} />}
            <Slider label="Outline" value={sel.stroke} onChange={p('stroke')} min={0} max={20} step={0.5} unit="%" />
            {sel.stroke > 0 && <ColorField label="Outline colour" value={sel.strokeColor} onChange={p('strokeColor')} />}
            <Toggle label="Highlight box" checked={sel.box} onChange={p('box')} hint="A filled box behind the text." />
            {sel.box && <>
              <ColorField label="Box colour" value={sel.boxColor} onChange={p('boxColor')} />
              <Slider label="Box padding" value={sel.boxPad} onChange={p('boxPad')} min={0} max={100} unit="%" />
              <Slider label="Box corner" value={sel.boxRadius} onChange={p('boxRadius')} min={0} max={100} unit="%" />
            </>}
            <Placement l={sel} set={p} />
          </Section>
        )}
        {sel?.type === 'shape' && (
          <Section title="Selected shape">
            <Field label="Shape"><Select value={sel.shape} onChange={p('shape')} choices={SHAPES} /></Field>
            <Slider label="Width" value={sel.w} onChange={p('w')} min={1} max={200} unit="%" />
            {sel.shape !== 'line' && <Slider label="Height" value={sel.h} onChange={p('h')} min={1} max={200} unit="%" />}
            <ColorField label={sel.shape === 'line' ? 'Colour' : 'Fill'} value={sel.fill} onChange={p('fill')} />
            {sel.shape === 'rect' && <Slider label="Corner radius" value={sel.radius} onChange={p('radius')} min={0} max={50} unit="%" />}
            <Slider label={sel.shape === 'line' ? 'Thickness' : 'Outline'} value={sel.stroke} onChange={p('stroke')} min={0} max={60} />
            {sel.stroke > 0 && sel.shape !== 'line' && <ColorField label="Outline colour" value={sel.strokeColor} onChange={p('strokeColor')} />}
            <Placement l={sel} set={p} />
          </Section>
        )}
        {sel?.type === 'photo' && (
          <Section title="Selected photo">
            {!photos[sel.id] && <p className="text-2xs text-warn">Photos are not saved with the design. Choose the picture again.</p>}
            <div className="flex gap-1.5">
              <Button onClick={() => { replaceFor.current = sel.id; photoRef.current?.click(); }} className="flex-1 justify-center"><Icon name="ImagePlus" size={13} />Replace</Button>
              <Button onClick={() => cutPhoto(sel.id)} disabled={!photos[sel.id] || cutting === sel.id} className="flex-1 justify-center"><Icon name="Eraser" size={13} />{cutting === sel.id ? 'Cutting out' : 'Remove background'}</Button>
            </div>
            <p className="text-2xs leading-4 text-fg-subtle">Remove background cuts out a face or object with the model on the Devvy backend when it is running, and otherwise by colour on this device (plain backgrounds only).</p>
            <Slider label="Width" value={Math.round(sel.w)} onChange={p('w')} min={5} max={150} unit="%" />
            <Slider label="Outline" value={sel.outline} onChange={p('outline')} min={0} max={5} step={0.1} unit="%" />
            {sel.outline > 0 && <ColorField label="Outline colour" value={sel.outlineColor} onChange={p('outlineColor')} />}
            <div className="grid grid-cols-2 gap-2"><Toggle label="Shadow" checked={sel.shadow} onChange={p('shadow')} /><Toggle label="Mirror" checked={sel.flip} onChange={p('flip')} /></div>
            <Placement l={sel} set={p} />
          </Section>
        )}
        {sel?.type === 'sticker' && (
          <Section title="Selected sticker">
            <Field label="Emoji or symbol"><TextInput value={sel.emoji} onChange={(e) => patch(sel.id, { emoji: e.target.value })} aria-label="Sticker character" /></Field>
            <Slider label="Size" value={sel.size} onChange={p('size')} min={2} max={100} unit="%" />
            <Placement l={sel} set={p} />
          </Section>
        )}

        <Section title="Logo">
          <ImagePick label="Add a logo" file={logo?.name ?? null} onPick={pickLogo} onClear={() => setLogo(null)} />
          {logo && <>
            <Slider label="Width" value={d.logoSize} onChange={(v) => set('logoSize', v)} min={4} max={60} unit="%" />
            <Slider label="Distance from the edge" value={d.padding} onChange={(v) => set('padding', v)} min={0} max={30} unit="%" />
            <Field label="Position"><Select value={d.logoPos} onChange={(v) => set('logoPos', v as LogoPos)} choices={[
              { value: 'tl', label: 'Top left' }, { value: 'tc', label: 'Top centre' }, { value: 'tr', label: 'Top right' },
              { value: 'bl', label: 'Bottom left' }, { value: 'bc', label: 'Bottom centre' }, { value: 'br', label: 'Bottom right' }]} /></Field>
          </>}
        </Section>

        <Section title="Preview aids">
          <Toggle label="Safe-area guides" checked={guides} onChange={setGuides} hint="Blue is the area that is always visible. Red is covered by the platform. Guides are never exported." />
          <Toggle label="Circle crop preview" checked={circle} onChange={setCircle} hint="Shows how a round profile crop will look." />
          <Button variant="ghost" onClick={() => { change(() => defaultDesign(!!preset.circle)); setSelected(null); setBg(null); setLogo(null); setPhotos({}); }}><Icon name="RotateCcw" size={13} />Reset design</Button>
        </Section>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Preview" right={<>
          <IconButton label="Undo" keys="Ctrl/Cmd+Z" icon="Undo2" size={13} onClick={doUndo} disabled={!hist.past.length} />
          <IconButton label="Redo" keys="Shift+Ctrl/Cmd+Z" icon="Redo2" size={13} onClick={doRedo} disabled={!hist.future.length} />
          {/* Copy shows its word from 1024 px up; below that the icon (with its tooltip) leaves room for Download. */}
          <Button onClick={() => run('copy')} disabled={busy} className="ml-1.5" aria-label="Copy" title="Copy the image"><Icon name="Copy" size={13} /><span className="hidden lg:inline">Copy</span></Button>
          <Button variant="primary" onClick={() => run('save')} disabled={busy} className="ml-1"><Icon name="Download" size={13} />Download</Button>
        </>}>
          <Badge>{preset.w} × {preset.h}</Badge>
          <span className="truncate text-2xs text-fg-subtle">{preset.platform === 'Any' ? preset.name : `${preset.platform} ${preset.name.toLowerCase()}`}</span>
          {/* The format tabs become a dropdown in a narrow pane, so Copy and Download stay in view. */}
          <FitTabs className="min-w-[72px] flex-1 justify-end" value={format} onChange={setFormat} aria-label="Image format"
            items={[{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }]} />
        </PaneHead>
        <ReopenNote names={reopen} className="m-2" />
        <div className={cn('checker relative min-h-0 flex-1', dragging && 'ring-2 ring-inset ring-accent')}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) pickBg(f); else toast.error('Drop an image file.'); }}>
          <div className="absolute inset-4 flex items-center justify-center">
            <canvas ref={canvasRef} tabIndex={0} aria-label="Image preview. Drag layers to move them." onKeyDown={onKey}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
              className={cn('max-h-full max-w-full touch-none shadow-lg outline-none', sel ? 'cursor-move' : 'cursor-default')} />
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniBtn({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="rounded p-0.5 text-fg-subtle hover:bg-hover hover:text-fg"><Icon name={icon} size={12} /></button>;
}
function Placement({ l, set }: { l: Layer; set: (k: 'x' | 'y' | 'rotate' | 'opacity') => (v: number) => void }) {
  return <>
    <div className="grid grid-cols-2 gap-2">
      <Slider label="Across" value={Math.round(l.x)} onChange={set('x')} min={0} max={100} unit="%" />
      <Slider label="Down" value={Math.round(l.y)} onChange={set('y')} min={0} max={100} unit="%" />
    </div>
    <div className="flex gap-1.5">
      <Button onClick={() => set('x')(50)} className="flex-1 justify-center text-2xs">Centre across</Button>
      <Button onClick={() => set('y')(50)} className="flex-1 justify-center text-2xs">Centre down</Button>
    </div>
    <Slider label="Rotation" value={l.rotate} onChange={set('rotate')} min={-180} max={180} unit="°" />
    <Slider label="Opacity" value={l.opacity} onChange={set('opacity')} min={0} max={100} unit="%" />
  </>;
}

/* ---------- resize ---------- */

const RESIZE_DEFAULT = ['instagram-post-image', 'instagram-story-image', 'linkedin-post-image', 'x-post-image', 'youtube-thumbnail-image', 'facebook-post'];
interface ResizeOpts { fit: 'cover' | 'contain'; posX: number; posY: number; bg: string; transparent: boolean }

function Thumb({ img, preset, opts }: { img: ImageBitmap; preset: Preset; opts: ResizeOpts }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const k = Math.min(1, 480 / Math.max(preset.w, preset.h));
    c.width = Math.round(preset.w * k); c.height = Math.round(preset.h * k);
    const ctx = c.getContext('2d');
    if (ctx) renderResize(ctx, c.width, c.height, img, opts);
  }, [img, preset, opts]);
  return <canvas ref={ref} className="max-h-full max-w-full rounded shadow" aria-label={`${presetLabel(preset)} preview`} />;
}

function Resize({ saved, keep }: { saved?: Record<string, unknown>; keep: Keep }) {
  const [src, setSrc] = useState<{ bmp: ImageBitmap; name: string } | null>(null);
  const [chosen, setChosen] = useState<string[]>(() => (Array.isArray(saved?.sizes) ? saved.sizes.filter((id): id is string => PRESETS.some((p) => p.id === id)) : RESIZE_DEFAULT));
  const [o, setO] = useState<ResizeOpts>(() => pickOpts<ResizeOpts>({ fit: 'cover', posX: 50, posY: 50, bg: '#ffffff', transparent: false }, saved?.opts, { fit: ['cover', 'contain'] }));
  const [format, setFormat] = useState<'png' | 'jpg' | 'webp'>(() => oneOf(saved?.format, ['png', 'jpg', 'webp'] as const, 'jpg'));
  const [quality, setQuality] = useState(() => numIn(saved?.quality, 1, 100, 90));
  const [was] = useState(() => fileNames(saved?.image));
  useEffect(() => { keep({ sizes: chosen, opts: o, format, quality, image: src?.name ?? was[0] }); }, [chosen, o, format, quality, src, was]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const opts = useMemo(() => ({ ...o, bg: safeColor(o.bg, '#ffffff'), transparent: o.transparent && format !== 'jpg' }), [o, format]);
  const targets = PRESETS.filter((p) => chosen.includes(p.id));

  const pick = async (f?: File) => {
    if (!f) return;
    try { setSrc({ bmp: await loadBitmap(f), name: f.name }); } catch (e) { toast.error((e as Error).message); }
  };
  const make = async (p: Preset) => {
    const { canvas, ctx } = makeCanvas(p.w, p.h);
    renderResize(ctx, p.w, p.h, src!.bmp, opts);
    return { blob: await canvasBlob(canvas, format, quality / 100), filename: exportName(p, format, rename(src!.name, '', '').replace(/[^\w-]+/g, '-').slice(0, 40)) };
  };
  const saveOne = async (p: Preset) => {
    try { const f = await make(p); download(f.blob, f.filename); } catch (e) { toast.error((e as Error).message); }
  };
  const saveAll = async () => {
    setBusy(true);
    try {
      const { zipSync } = await import('fflate');
      const entries: Record<string, Uint8Array> = {};
      for (const p of targets) { const f = await make(p); entries[f.filename] = new Uint8Array(await f.blob.arrayBuffer()); }
      download(new Blob([zipSync(entries, { level: 0 }) as BlobPart], { type: 'application/zip' }), `${rename(src!.name, '', '')}-social-sizes.zip`);
      toast.success(`Saved ${targets.length} images`);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  return (
    <div className="flex h-full min-h-0">
      <aside className="w-[300px] shrink-0 overflow-y-auto border-r border-line scroll-thin">
        <Section title="Image">
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          <Button onClick={() => fileRef.current?.click()} className="w-full justify-start"><Icon name="ImagePlus" size={13} /><span className="truncate">{src?.name ?? 'Choose an image'}</span></Button>
          {src && <p className="font-mono text-2xs text-fg-subtle">{src.bmp.width} × {src.bmp.height} px</p>}
        </Section>
        <Section title="Sizes" right={<div className="flex gap-1">
          <button type="button" className="text-2xs text-fg-muted hover:text-fg" onClick={() => setChosen(PRESETS.map((p) => p.id))}>All</button>
          <span className="text-2xs text-fg-subtle">·</span>
          <button type="button" className="text-2xs text-fg-muted hover:text-fg" onClick={() => setChosen([])}>None</button></div>}>
          <div className="space-y-1">
            {PRESETS.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-raised">
                <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => toggle(p.id)} className="accent-[rgb(var(--accent))]" />
                <span className="min-w-0 flex-1 truncate text-xs text-fg">{p.platform === 'Any' ? p.name : `${p.platform} · ${p.name}`}</span>
                <span className="font-mono text-2xs text-fg-subtle">{p.w}×{p.h}</span>
              </label>
            ))}
          </div>
        </Section>
        <Section title="Fit">
          <Segmented value={o.fit} onChange={(v) => setO({ ...o, fit: v })} className="w-full [&>button]:flex-1" items={[{ value: 'cover', label: 'Fill and crop' }, { value: 'contain', label: 'Fit inside' }]} />
          {o.fit === 'cover' ? <>
            <Slider label="Keep horizontally" value={o.posX} onChange={(v) => setO({ ...o, posX: v })} min={0} max={100} unit="%" />
            <Slider label="Keep vertically" value={o.posY} onChange={(v) => setO({ ...o, posY: v })} min={0} max={100} unit="%" />
            <p className="text-2xs text-fg-subtle">0% keeps the left or top edge, 100% the right or bottom.</p>
          </> : <>
            <ColorField label="Colour around the image" value={o.bg} onChange={(v) => setO({ ...o, bg: v })} />
            {format !== 'jpg' && <Toggle label="Transparent instead" checked={o.transparent} onChange={(v) => setO({ ...o, transparent: v })} />}
          </>}
        </Section>
        <Section title="Format">
          <Segmented value={format} onChange={setFormat} className="w-full [&>button]:flex-1" items={[{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }, { value: 'webp', label: 'WebP' }]} />
          {format !== 'png' && <Slider label="Quality" value={quality} onChange={setQuality} min={40} max={100} unit="%" />}
        </Section>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Sizes" right={<Button variant="primary" disabled={!src || !targets.length || busy} onClick={saveAll}><Icon name="FolderArchive" size={13} />{busy ? 'Preparing' : 'Download all as ZIP'}</Button>}>
          {src && <Badge>{targets.length} selected</Badge>}
        </PaneHead>
        <div className={cn('min-h-0 flex-1 overflow-auto scroll-thin', dragging && 'ring-2 ring-inset ring-accent')}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); pick([...e.dataTransfer.files].find((x) => x.type.startsWith('image/'))); }}>
          {!src ? (
            <Empty icon="Images" title="Choose one image" hint="It is cropped or fitted to every size you tick, at the exact pixel dimensions. Drop an image here or use the button.">
              <ReopenNote names={was} />
              <Button variant="primary" onClick={() => fileRef.current?.click()} className="mt-1"><Icon name="ImagePlus" size={13} />Choose an image</Button>
            </Empty>
          ) : !targets.length ? <Empty icon="SquareDashed" title="No sizes selected" hint="Tick at least one size on the left." /> : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3 p-3">
              {targets.map((p) => (
                <div key={p.id} className="flex flex-col overflow-hidden rounded-lg border border-line bg-raised/60">
                  <div className="checker flex h-44 items-center justify-center p-2"><Thumb img={src.bmp} preset={p} opts={opts} /></div>
                  <div className="flex items-center gap-2 border-t border-line px-2.5 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs text-fg">{p.platform === 'Any' ? p.name : `${p.platform} · ${p.name}`}</div>
                      <div className="font-mono text-2xs text-fg-subtle">{p.w} × {p.h}</div>
                    </div>
                    <Button onClick={() => saveOne(p)}><Icon name="Download" size={13} />Save</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SocialImagesView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [mode, setMode] = useState<'compose' | 'resize'>(() => oneOf(s0?.mode, ['compose', 'resize'] as const, entry === 'social-image-resizer' ? 'resize' : 'compose'));
  const first = useRef(true);
  useEffect(() => { if (first.current && s0) { first.current = false; return; } first.current = false; setMode(entry === 'social-image-resizer' ? 'resize' : 'compose'); }, [entry]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each side reports what it holds; the tab saves both.
  const [compose, setCompose] = useState<ScreenState | null>(null);
  const [resize, setResize] = useState<ScreenState | null>(null);
  useScreenState(tabId, { mode, ...(compose ? { compose } : {}), ...(resize ? { resize } : {}) });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
        <Segmented value={mode} onChange={setMode} items={[{ value: 'compose', label: 'Compose' }, { value: 'resize', label: 'Resize for every platform' }]} />
        <span className="truncate text-2xs text-fg-subtle">{mode === 'compose' ? 'Build an image at the exact size a platform expects.' : 'Turn one image into every size you need.'}</span>
      </div>
      {/* Both stay mounted so switching tabs does not lose the design or the chosen image. */}
      <div className={cn('min-h-0 flex-1', mode !== 'compose' && 'hidden')}><Compose key={entry ?? 'default'} entry={entry} saved={isRec(s0?.compose) ? s0.compose : undefined} keep={setCompose} /></div>
      <div className={cn('min-h-0 flex-1', mode !== 'resize' && 'hidden')}><Resize saved={isRec(s0?.resize) ? s0.resize : undefined} keep={setResize} /></div>
    </div>
  );
}
