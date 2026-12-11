import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Icon, IconButton, Segmented, Select, TextInput, inputCls } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, isRec, numIn, oneOf, pickOpts, ReopenNote, str, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, download } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { makeCanvas } from '~/tools/_shared/image';
import { centred, editBox, reshape, snapBox, type Box, type Pt } from './_boxes';
import { bitmapOf, fontChoices, loadFontFile, resizeHQ } from './_canvas';
import { encodeWith } from './_encode';
import { parseAspect } from './_geometry';
import { cropTo, defaultStroke, emptyMarkup, markAspect, markBox, memeTexts, newId, newText, placeAt, regionsToText, renderMarkup, resizeLine, shapeFromBox, shapeFromLine, shapeFromPath, textBox, type Mark, type Markup, type Shape, type ShapeKind, type ShapeStyle, type TextItem } from './_markup';
import { BoxFields, OnImage, type StageBox } from './_OnImage';
import { likeSource } from './_resize';
import { ColorInput, copyCanvas, ExportButtons, Group, ImageDrop, NumberField, pickImage, Row, Slider, Toggle } from './_ViewBits';
import { copyText } from '~/lib/util';

type Tab = 'crop' | 'redact' | 'draw' | 'text' | 'mark';
type DrawTool = 'select' | ShapeKind;
const TABS: { value: Tab; label: string }[] = [{ value: 'crop', label: 'Crop' }, { value: 'redact', label: 'Redact' }, { value: 'draw', label: 'Shapes' }, { value: 'text', label: 'Text' }, { value: 'mark', label: 'Watermark' }];
const TOOLS: { value: DrawTool; label: string; icon: string }[] = [{ value: 'select', label: 'Select and move', icon: 'MousePointer2' }, { value: 'rect', label: 'Rectangle', icon: 'Square' }, { value: 'ellipse', label: 'Ellipse', icon: 'Circle' },
  { value: 'arrow', label: 'Arrow', icon: 'MoveUpRight' }, { value: 'line', label: 'Line', icon: 'Minus' }, { value: 'pen', label: 'Freehand', icon: 'Pencil' }];
const SHAPE_NAME: Record<ShapeKind, string> = { rect: 'Rectangle', ellipse: 'Ellipse', arrow: 'Arrow', line: 'Line', pen: 'Freehand' };
const EXPORTS = [{ value: 'png', label: 'PNG (OxiPNG)' }, { value: 'jpg', label: 'JPG (MozJPEG)' }, { value: 'webp', label: 'WebP' }, { value: 'avif', label: 'AVIF' }, { value: 'jxl', label: 'JPEG XL' }];
const pickFont = (onFile: (f: File) => void) => { const el = document.createElement('input'); el.type = 'file'; el.accept = '.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2'; el.onchange = () => { const f = el.files?.[0]; if (f) onFile(f); }; el.click(); };
const START: Record<string, Tab> = { 'image-crop': 'crop', 'image-redact': 'redact', 'add-text-to-image': 'text', 'meme-generator': 'text', 'image-watermark': 'mark' };
const SHAPES = [{ value: 'free', label: 'Free' }, { value: 'original', label: 'Original' }, ...['1:1', '4:3', '3:2', '16:9', '21:9', '5:4', '3:4', '2:3', '4:5', '9:16'].map((v) => ({ value: v, label: v })), { value: 'custom', label: 'Custom' }];
const SPOTS = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
const PREVIEW_MAX = 1800;
const HINT: Record<Tab, string> = {
  crop: 'Drag on the picture to draw the crop frame. Drag inside it to move, a handle to resize. Arrow keys nudge by 1 px, with Shift by 10.',
  redact: 'Drag on the picture to cover an area. Click an area to select it, then move or resize it. Delete removes it.',
  draw: 'Pick a tool and drag on the picture to draw. Hold Shift for a level, upright or 45° line. Use the pointer tool to move or resize a shape; Delete removes it.',
  text: 'Drag a text block to place it, its side handles to change where lines wrap, and the round handle above it to turn it (Shift for 15° steps).',
  mark: 'Drag the watermark to place it, a corner to resize it and the round handle above it to turn it, or pick one of the nine positions.',
};

/** Marks saved with a picture, in its pixels: they come back when a picture of the same size is opened again. */
function savedMarkup(v: unknown): Markup | null {
  if (!isRec(v)) return null;
  const boxy = (x: unknown): x is Box => isRec(x) && ['x', 'y', 'w', 'h'].every((k) => typeof x[k] === 'number');
  const m = pickOpts(emptyMarkup(), v);
  return { ...m, crop: boxy(m.crop) ? m.crop : null, regions: m.regions.filter(boxy), shapes: m.shapes.filter((x) => boxy(x) && typeof x.kind === 'string'),
    texts: m.texts.filter(isRec).map((t) => pickOpts(newText(100, 100), t)), mark: pickOpts(emptyMarkup().mark, m.mark), redact: pickOpts(emptyMarkup().redact, m.redact) };
}

export default function MarkupView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [file, setFile] = useState<File | null>(null);
  const [base, setBase] = useState<HTMLCanvasElement | null>(null);
  const [s, setS] = useState<Markup>(emptyMarkup);
  const [tab, setTab] = useState<Tab>(() => oneOf(s0?.tab, TABS.map((t) => t.value), START[entry ?? ''] ?? 'crop'));
  const [sel, setSel] = useState<string | null>(null);
  const [shape, setShape] = useState(() => oneOf(s0?.shape, SHAPES.map((x) => x.value), 'free'));
  const [ratio, setRatio] = useState(() => str(s0?.ratio, '5:4', 20));
  const [outW, setOutW] = useState(() => numIn(s0?.outW, 0, 20000, 0));
  const [logo, setLogo] = useState<ImageBitmap | null>(null);
  const [margin, setMargin] = useState(() => numIn(s0?.margin, 0, 50, 3));
  const [format, setFormat] = useState(() => oneOf(s0?.format, EXPORTS.map((x) => x.value), 'png'));
  const [quality, setQuality] = useState(() => numIn(s0?.quality, 1, 100, 92));
  const [tool, setTool] = useState<DrawTool>(() => oneOf(s0?.tool, TOOLS.map((x) => x.value), 'arrow'));
  const [style, setStyle] = useState<ShapeStyle>(() => pickOpts({ color: '#ef4444', width: 6, fill: false, opacity: 100 }, s0?.style));
  // The picture is not saved; its marks wait for it to be opened again.
  const [pending, setPending] = useState(() => { const m = savedMarkup(s0?.markup), [name] = fileNames(s0?.file); return name ? { name, w: numIn(s0?.w, 0, 1e6, 0), h: numIn(s0?.h, 0, 1e6, 0), markup: m } : null; });
  const [fonts, setFonts] = useState(() => [...fontChoices]);
  const [busy, setBusy] = useState(false);
  const [wrote, setWrote] = useState('');
  const [shown, setShown] = useState<{ canvas: HTMLCanvasElement | null; v: number }>({ canvas: null, v: 0 });
  const hist = useRef<{ stack: Markup[]; i: number }>({ stack: [], i: -1 });
  const [, bump] = useState(0);

  const W = base?.width ?? 0, H = base?.height ?? 0;
  useScreenState(tabId, { tab, shape, ratio, outW, margin, format, quality, tool, style,
    ...(base && file ? { file: file.name, w: W, h: H, markup: s } : pending ? { file: pending.name, w: pending.w, h: pending.h, markup: pending.markup } : {}) });
  const preview = useMemo(() => {
    if (!base) return null;
    const k = Math.min(1, PREVIEW_MAX / Math.max(base.width, base.height));
    return { canvas: k < 1 ? resizeHQ(base, base.width * k, base.height * k) : base, k };
  }, [base]);
  const aspect = !base ? 0 : shape === 'original' ? W / H : shape === 'custom' ? parseAspect(ratio) : parseAspect(shape);

  // History: a change is recorded once it has been still for a moment, so a drag or a slider sweep is one step.
  useEffect(() => {
    const h = hist.current;
    if (!base || h.stack[h.i] === s) return;
    const t = setTimeout(() => { h.stack = [...h.stack.slice(0, h.i + 1), s].slice(-80); h.i = h.stack.length - 1; bump((n) => n + 1); }, 350);
    return () => clearTimeout(t);
  }, [s, base]);
  const go = useCallback((d: number) => { const h = hist.current, i = h.i + d; if (i < 0 || i >= h.stack.length) return; h.i = i; setS(h.stack[i]); setSel(null); bump((n) => n + 1); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || (e.target as HTMLElement)?.closest?.('input, textarea')) return;
      e.preventDefault(); go(e.shiftKey ? 1 : -1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  const load = async (f: File) => {
    try {
      const bmp = await bitmapOf(f), c = makeCanvas(bmp.width, bmp.height);
      c.ctx.drawImage(bmp, 0, 0);
      const w = bmp.width, h = bmp.height, init = emptyMarkup();
      if (entry === 'image-crop') init.crop = snapBox(centred(w, h, 0, 0.8), w, h);
      if (entry === 'add-text-to-image') init.texts = [newText(w, h)];
      if (entry === 'meme-generator') init.texts = memeTexts(w, h);
      if (entry === 'image-watermark') { const mw = Math.round(w * 0.28), mh = mw / markAspect(init.mark, null), m = Math.round(Math.min(w, h) * 0.03); init.mark = { ...init.mark, on: true, w: mw, ...placeAt('br', w, h, mw, mh, m) }; }
      const back = pending?.markup && pending.w === w && pending.h === h ? pending.markup : null;
      if (back) Object.assign(init, back);
      hist.current = { stack: [init], i: 0 };
      setFile(f); setBase(c.canvas); setS(init); setSel(back ? null : init.crop ? 'crop' : init.texts[0]?.id ?? (init.mark.on ? 'mark' : null)); if (!back) { setFormat(likeSource(f)); setOutW(0); } setWrote(''); setPending(null);
      setStyle((st) => ({ ...st, width: defaultStroke(w, h) }));
    } catch (e) { toast.error((e as Error).message); }
  };

  useEffect(() => {
    if (!preview) return;
    const id = requestAnimationFrame(() => setShown((p) => ({ canvas: renderMarkup(preview.canvas, W, H, s, logo, preview.k), v: p.v + 1 })));
    return () => cancelAnimationFrame(id);
  }, [preview, s, logo, W, H]);

  /* ---------- boxes on the picture for the current tab ---------- */
  const boxes: StageBox[] = useMemo(() => {
    if (!base) return [];
    if (tab === 'crop') return s.crop ? [{ id: 'crop', ...s.crop, aspect, label: `${Math.round(s.crop.w)} x ${Math.round(s.crop.h)}` }] : [];
    if (tab === 'redact') return s.regions.map((r, i) => ({ ...r, label: String(i + 1) }));
    // Thin shapes get a margin that still counts as a click, and a line's box may have no height or no width at all.
    if (tab === 'draw') return s.shapes.map((sh) => { const thin = sh.kind === 'line' || sh.kind === 'arrow'; return { id: sh.id, x: sh.x, y: sh.y, w: sh.w, h: sh.h, grips: thin ? 'corners' as const : 'all' as const, dashed: true, pad: Math.max(6, sh.width), min: thin ? 0 : 4 }; });
    if (tab === 'text') return s.texts.map((t) => ({ id: t.id, ...textBox(t), grips: 'sides' as const, rotate: t.rotate, dashed: true, rotatable: true }));
    return s.mark.on && !s.mark.tiled && s.mark.w > 0 ? [{ id: 'mark', ...markBox(s.mark, logo), grips: 'corners' as const, aspect: markAspect(s.mark, logo), rotate: s.mark.rotate, dashed: true, rotatable: true }] : [];
  }, [base, tab, s, aspect, logo, fonts]);

  const patchText = (id: string, p: Partial<TextItem>) => setS((v) => ({ ...v, texts: v.texts.map((t) => (t.id === id ? { ...t, ...p } : t)) }));
  const patchMark = (p: Partial<Mark>) => setS((v) => ({ ...v, mark: { ...v.mark, ...p } }));
  const patchShape = (id: string, p: Partial<Shape>) => setS((v) => ({ ...v, shapes: v.shapes.map((sh) => (sh.id === id ? { ...sh, ...p } : sh)) }));
  const addShape = (sh: Shape) => { setS((v) => ({ ...v, shapes: [...v.shapes, sh] })); setSel(sh.id); };
  // The style controls describe the next shape, and restyle the selected one.
  const setStyleOf = (p: Partial<ShapeStyle>) => { setStyle((st) => ({ ...st, ...p })); if (tab === 'draw' && sel && s.shapes.some((sh) => sh.id === sel)) patchShape(sel, p); };
  const onSketch = (pts: Pt[]) => { if (tool === 'pen') addShape(shapeFromPath(pts, style)); else if (tool === 'line' || tool === 'arrow') addShape(shapeFromLine(tool, pts[0], pts[pts.length - 1], style)); };
  const onRotate = (id: string, deg: number) => { if (tab === 'text') patchText(id, { rotate: deg }); else if (tab === 'mark') patchMark({ rotate: deg }); };
  const onChange = (id: string, b: Box) => {
    if (tab === 'crop') setS((v) => ({ ...v, crop: b }));
    else if (tab === 'draw') setS((v) => ({ ...v, shapes: v.shapes.map((sh) => (sh.id !== id ? sh : sh.kind === 'line' || sh.kind === 'arrow' ? resizeLine(sh, b) : { ...sh, ...b })) }));
    else if (tab === 'redact') setS((v) => ({ ...v, regions: v.regions.map((r) => (r.id === id ? { ...r, ...b } : r)) }));
    else if (tab === 'text') patchText(id, { x: b.x, y: b.y, w: Math.max(20, b.w) });
    else patchMark({ x: b.x, y: b.y, w: b.w });
  };
  const onCreate = tab === 'crop' ? (b: Box) => { setS((v) => ({ ...v, crop: snapBox(b, W, H) })); setSel('crop'); }
    : tab === 'redact' ? (b: Box) => { const id = newId('r'); setS((v) => ({ ...v, regions: [...v.regions, { id, ...snapBox(b, W, H) }] })); setSel(id); }
    : tab === 'draw' && (tool === 'rect' || tool === 'ellipse') ? (b: Box) => addShape(shapeFromBox(tool, b, style)) : undefined;
  const onDelete = (id: string) => {
    if (tab === 'crop') setS((v) => ({ ...v, crop: null }));
    else if (tab === 'redact') setS((v) => ({ ...v, regions: v.regions.filter((r) => r.id !== id) }));
    else if (tab === 'draw') setS((v) => ({ ...v, shapes: v.shapes.filter((sh) => sh.id !== id) }));
    else if (tab === 'text') setS((v) => ({ ...v, texts: v.texts.filter((t) => t.id !== id) }));
    else patchMark({ on: false });
    setSel(null);
  };
  const pickShape = (v: string, r = ratio) => {
    setShape(v);
    const a = v === 'original' ? W / H : v === 'custom' ? parseAspect(r) : parseAspect(v);
    if (base) setS((cur) => ({ ...cur, crop: snapBox(cur.crop ? reshape(cur.crop, a, W, H) : centred(W, H, a, 0.9), W, H) }));
    setSel('crop');
  };
  const switchTab = (t: Tab) => { setTab(t); setSel(t === 'crop' && s.crop ? 'crop' : t === 'mark' && s.mark.on ? 'mark' : t === 'text' ? s.texts[0]?.id ?? null : null); };

  const text = tab === 'text' ? s.texts.find((t) => t.id === sel) ?? null : null;
  const region = tab === 'redact' ? s.regions.find((r) => r.id === sel) ?? null : null;
  const mBox = s.mark.on && s.mark.w > 0 ? markBox(s.mark, logo) : null;
  const crop = s.crop ? snapBox(s.crop, W, H) : null;
  const outSize = base ? (() => { const w = crop?.w ?? W, h = crop?.h ?? H; return outW > 0 ? { w: outW, h: Math.max(1, Math.round((h * outW) / w)) } : { w, h }; })() : null;

  const drawn = tab === 'draw' ? s.shapes.find((sh) => sh.id === sel) ?? null : null;
  const shownStyle: ShapeStyle = drawn ?? style;
  const exportCanvas = (): HTMLCanvasElement | null => {
    if (!base) return null;
    let out = cropTo(renderMarkup(base, W, H, s, logo, 1), crop);
    if (outW > 0 && outW !== out.width) out = resizeHQ(out, outW, (out.height * outW) / out.width);
    return out;
  };
  const suffix = tab === 'crop' ? '-cropped' : tab === 'redact' ? '-redacted' : tab === 'draw' ? '-marked' : tab === 'mark' ? '-watermark' : entry === 'meme-generator' ? '-meme' : '-text';
  // The drawing is made here (it needs the page's fonts); the encoding runs in a worker.
  const onDownload = async () => {
    const c = exportCanvas();
    if (!c || busy) return;
    setBusy(true);
    try { const r = await encodeWith(c, format, { quality: quality / 100, bg: '#ffffff' }); setWrote(`${c.width} x ${c.height} px, written by ${r.encoder}`); download(r.blob, rename(file?.name ?? 'image.png', suffix, format)); }
    catch (e) { toast.error((e as Error)?.message || 'The image could not be saved.'); }
    finally { setBusy(false); }
  };
  const addFont = (apply: (value: string) => void) => pickFont(async (f) => { try { const added = await loadFontFile(f); setFonts([...fontChoices]); apply(added.value); toast.success(`${added.label.replace(' (loaded)', '')} loaded`); } catch (e) { toast.error((e as Error).message); } });
  const onCopy = () => { const c = exportCanvas(); if (c) copyCanvas(c); };
  const setLogoFile = async (f: File) => {
    try { const b = await bitmapOf(f); setLogo(b); const w = s.mark.w || Math.round(W * 0.2); patchMark({ kind: 'logo', on: true, w, ...(s.mark.w ? {} : placeAt('br', W, H, w, (w * b.height) / b.width, Math.round(Math.min(W, H) * 0.03))) }); setSel('mark'); }
    catch (e) { toast.error((e as Error).message); }
  };
  const enableMark = (on: boolean) => {
    if (!on || s.mark.w > 0) return patchMark({ on });
    const w = Math.round(W * 0.28), h = w / markAspect(s.mark, logo);
    patchMark({ on, w, ...placeAt('br', W, H, w, h, Math.round((Math.min(W, H) * margin) / 100)) }); setSel('mark');
  };
  const h = hist.current;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Image" right={<>
          <IconButton label="Undo" keys="⌘Z" icon="Undo2" disabled={h.i <= 0} onClick={() => go(-1)} />
          <IconButton label="Redo" keys="⌘⇧Z" icon="Redo2" disabled={h.i >= h.stack.length - 1} onClick={() => go(1)} />
          <IconButton label="Open another image" icon="ImagePlus" onClick={() => pickImage(load)} />
        </>}>
          <Segmented value={tab} onChange={switchTab} items={TABS} />
          {base && <span className="truncate font-mono text-2xs text-fg-subtle">{file?.name} · {W} x {H} px{outSize && (outSize.w !== W || outSize.h !== H) ? ` · saves as ${outSize.w} x ${outSize.h}` : ''}</span>}
        </PaneHead>
        {!base && pending && <ReopenNote names={[pending.name]} className="m-2" />}
        <ImageDrop onFile={load} has={!!base} className="flex-1" title="Drop an image here">
          <OnImage source={shown.canvas} version={shown.v} width={W} height={H} boxes={boxes} selected={sel} onSelect={setSel} onChange={onChange}
            onCreate={onCreate} onDelete={onDelete} onRotate={tab === 'text' || tab === 'mark' ? onRotate : undefined}
            sketch={tab === 'draw' && (tool === 'line' || tool === 'arrow' || tool === 'pen') ? { kind: tool === 'pen' ? 'path' : 'line', color: style.color, width: style.width } : null} onSketch={onSketch}
            alwaysCreate={tab === 'draw' && tool !== 'select'} createAspect={tab === 'crop' ? aspect : 0} dim={tab === 'crop'} thirds={tab === 'crop'} />
        </ImageDrop>
        {base && <div className="flex h-7 shrink-0 items-center border-t border-line px-3 text-2xs text-fg-subtle"><span className="truncate">{HINT[tab]}</span></div>}
      </div>
      <aside className="flex w-72 shrink-0 flex-col border-l border-line bg-panel">
        <PaneHead title={TABS.find((t) => t.value === tab)!.label} />
        <div className={cn('min-h-0 flex-1 overflow-y-auto scroll-thin', !base && 'pointer-events-none opacity-40')}>
          {tab === 'crop' && <>
            <Group title="Frame" right={crop && <button type="button" className="text-2xs text-accent hover:underline" onClick={() => onDelete('crop')}>Remove crop</button>}>
              <Row label="Shape"><Select value={shape} onChange={(v) => pickShape(v)} choices={SHAPES} /></Row>
              {shape === 'custom' && <Row label="Ratio"><TextInput value={ratio} placeholder="5:4" onChange={(e) => { setRatio(e.target.value); if (parseAspect(e.target.value)) pickShape('custom', e.target.value); }} /></Row>}
              <BoxFields box={crop} onChange={(f, v) => crop && setS((cur) => ({ ...cur, crop: snapBox(editBox(crop, f, v, W, H, aspect), W, H) }))} />
              <div className="flex gap-1.5">
                <Button className="flex-1" onClick={() => { setS((v) => ({ ...v, crop: snapBox(centred(W, H, aspect, 1), W, H) })); setSel('crop'); }}>Largest that fits</Button>
                <Button className="flex-1" disabled={!crop} onClick={() => crop && setS((v) => ({ ...v, crop: { ...crop, x: Math.round((W - crop.w) / 2), y: Math.round((H - crop.h) / 2) } }))}>Centre</Button>
              </div>
            </Group>
            <Group title="Result size">
              <NumberField label="Scale result to width" value={outW} onChange={(v) => setOutW(Math.max(0, Math.round(v || 0)))} unit="px" />
              <p className="text-2xs text-fg-subtle">0 keeps the cropped pixels as they are{crop ? ` (${crop.w} x ${crop.h} px)` : ''}.</p>
            </Group>
          </>}
          {tab === 'redact' && <>
            <Group title="Style">
              <Segmented className="w-full [&>button]:flex-1" value={s.redact.style} onChange={(v) => setS((cur) => ({ ...cur, redact: { ...cur.redact, style: v } }))} items={[{ value: 'box', label: 'Solid box' }, { value: 'pixelate', label: 'Pixelate' }, { value: 'blur', label: 'Blur' }]} />
              {s.redact.style === 'box' ? <Row label="Colour"><div className="flex justify-end"><ColorInput label="Box colour" value={s.redact.color} onChange={(v) => setS((cur) => ({ ...cur, redact: { ...cur.redact, color: v } }))} /></div></Row>
                : <Slider label="Strength" value={s.redact.strength} min={4} max={120} unit=" px" onChange={(v) => setS((cur) => ({ ...cur, redact: { ...cur.redact, strength: v } }))} />}
              <p className={cn('text-2xs', s.redact.style === 'box' ? 'text-fg-subtle' : 'text-warn')}>{s.redact.style === 'box' ? 'A solid box replaces the pixels, so nothing underneath can be recovered.' : 'Pixelated or blurred text can sometimes be reconstructed. Use a solid box for anything sensitive.'}</p>
            </Group>
            <Group title={`Areas (${s.regions.length})`} right={s.regions.length > 0 && <span className="flex gap-2"><button type="button" className="text-2xs text-accent hover:underline" onClick={() => copyText(regionsToText(s.regions))}>Copy</button><button type="button" className="text-2xs text-accent hover:underline" onClick={() => { setS((v) => ({ ...v, regions: [] })); setSel(null); }}>Clear all</button></span>}>
              {!s.regions.length && <p className="text-2xs text-fg-subtle">No areas yet. Drag on the picture to draw one.</p>}
              {s.regions.map((r, i) => (
                <div key={r.id} className={cn('flex items-center gap-2 rounded-md border px-2 py-1 text-xs', r.id === sel ? 'border-accent/50 bg-accent/10' : 'border-line')}>
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setSel(r.id)}><span className="w-4 text-fg-subtle">{i + 1}</span><span className="truncate font-mono text-2xs text-fg-muted">{Math.round(r.x)}, {Math.round(r.y)} · {Math.round(r.w)} x {Math.round(r.h)}</span></button>
                  <IconButton label="Remove this area" icon="X" size={12} className="h-5 w-5" onClick={() => onDelete(r.id)} />
                </div>))}
              {region && <BoxFields box={region} onChange={(f, v) => onChange(region.id, snapBox(editBox(region, f, v, W, H), W, H))} />}
            </Group>
          </>}
          {tab === 'draw' && <>
            <Group title="Tool">
              <div className="grid grid-cols-6 gap-1" role="group" aria-label="Drawing tool">
                {TOOLS.map((t) => <IconButton key={t.value} label={t.label} icon={t.icon} active={tool === t.value} className="h-8 w-full" onClick={() => { setTool(t.value); if (t.value !== 'select') setSel(null); }} />)}
              </div>
              <p className="text-2xs text-fg-subtle">{tool === 'select' ? 'Click a shape to select it, then drag it or one of its handles.' : `${TOOLS.find((t) => t.value === tool)!.label}: drag on the picture. The tool stays on, so you can draw several.`}</p>
            </Group>
            <Group title={drawn ? `${SHAPE_NAME[drawn.kind]} style` : 'Style for new shapes'}>
              <Row label="Colour"><div className="flex items-center justify-end gap-1">
                {['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#000000', '#ffffff'].map((c) => <button key={c} type="button" aria-label={`Colour ${c}`} title={c} onClick={() => setStyleOf({ color: c })} className={cn('h-5 w-5 rounded-full border', shownStyle.color === c ? 'border-accent ring-2 ring-accent/40' : 'border-line')} style={{ background: c }} />)}
                <ColorInput label="Shape colour" value={shownStyle.color} onChange={(v) => setStyleOf({ color: v })} />
              </div></Row>
              <Slider label="Stroke width" value={shownStyle.width} min={1} max={Math.max(40, Math.round(Math.max(W, H) / 40))} unit=" px" reset={defaultStroke(W, H)} onChange={(v) => setStyleOf({ width: v })} />
              <Slider label="Opacity" value={shownStyle.opacity} min={5} max={100} unit="%" reset={100} onChange={(v) => setStyleOf({ opacity: v })} />
              {(drawn ? drawn.kind === 'rect' || drawn.kind === 'ellipse' : tool === 'rect' || tool === 'ellipse') && <Toggle label="Filled" checked={shownStyle.fill} onChange={(v) => setStyleOf({ fill: v })} hint="A filled shape covers what is under it. Lower the opacity for a highlighter effect." />}
              <p className="text-2xs text-fg-subtle">Stroke width is in pixels of the full image, so it looks the same in the export as in the preview.</p>
            </Group>
            <Group title={`Shapes (${s.shapes.length})`} right={s.shapes.length > 0 && <button type="button" className="text-2xs text-accent hover:underline" onClick={() => { setS((v) => ({ ...v, shapes: [] })); setSel(null); }}>Clear all</button>}>
              {!s.shapes.length && <p className="text-2xs text-fg-subtle">Nothing drawn yet.</p>}
              {s.shapes.map((sh, i) => (
                <div key={sh.id} className={cn('flex items-center gap-2 rounded-md border px-2 py-1 text-xs', sh.id === sel ? 'border-accent/50 bg-accent/10' : 'border-line')}>
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => { setTool('select'); setSel(sh.id); }}><span className="h-3 w-3 shrink-0 rounded-full border border-line" style={{ background: sh.color }} /><span className="truncate text-fg-muted">{i + 1}. {SHAPE_NAME[sh.kind]}</span><span className="ml-auto font-mono text-2xs text-fg-subtle">{Math.round(sh.w)} x {Math.round(sh.h)}</span></button>
                  <IconButton label="Bring to the front" icon="ArrowUpToLine" size={12} className="h-5 w-5" onClick={() => setS((v) => ({ ...v, shapes: [...v.shapes.filter((x) => x.id !== sh.id), sh] }))} />
                  <IconButton label="Remove this shape" icon="X" size={12} className="h-5 w-5" onClick={() => onDelete(sh.id)} />
                </div>))}
              {drawn && drawn.kind !== 'line' && drawn.kind !== 'arrow' && <BoxFields box={drawn} onChange={(f, v) => patchShape(drawn.id, editBox(drawn, f, v, W, H))} />}
            </Group>
          </>}
          {tab === 'text' && <>
            <Group title={`Text blocks (${s.texts.length})`}>
              <div className="flex gap-1.5">
                <Button className="flex-1" onClick={() => { const t = newText(W, H); setS((v) => ({ ...v, texts: [...v.texts, t] })); setSel(t.id); }}><Icon name="Plus" size={13} />Add text</Button>
                <Button className="flex-1" title="Outlined capitals at the top and bottom" onClick={() => { const m = memeTexts(W, H); setS((v) => ({ ...v, texts: m })); setSel(m[0].id); }}>Meme layout</Button>
              </div>
              {s.texts.map((t) => (
                <div key={t.id} className={cn('flex items-center gap-2 rounded-md border px-2 py-1 text-xs', t.id === sel ? 'border-accent/50 bg-accent/10' : 'border-line')}>
                  <button type="button" className="min-w-0 flex-1 truncate text-left text-fg-muted" onClick={() => setSel(t.id)}>{t.text.trim() || 'Empty'}</button>
                  <IconButton label="Duplicate" icon="Copy" size={12} className="h-5 w-5" onClick={() => { const c = { ...t, id: newId('t'), y: Math.min(H - 10, t.y + t.size) }; setS((v) => ({ ...v, texts: [...v.texts, c] })); setSel(c.id); }} />
                  <IconButton label="Remove" icon="X" size={12} className="h-5 w-5" onClick={() => onDelete(t.id)} />
                </div>))}
            </Group>
            {text ? <>
              <Group title="Content">
                <textarea aria-label="Text" value={text.text} rows={3} onChange={(e) => patchText(text.id, { text: e.target.value })} className={cn(inputCls, 'h-auto resize-y py-1.5')} />
                <Row label="Font"><Select value={text.font} onChange={(v) => patchText(text.id, { font: v })} choices={fonts} /></Row>
                <Button className="w-full" title="Use your own TTF, OTF, WOFF or WOFF2 file. It is read on this device and is not uploaded." onClick={() => addFont((v) => patchText(text.id, { font: v }))}><Icon name="FileType" size={13} />Load a font file</Button>
                <Slider label="Size" value={+((text.size / W) * 100).toFixed(1)} min={1} max={30} step={0.5} unit="%" onChange={(v) => patchText(text.id, { size: Math.max(4, Math.round((W * v) / 100)) })} />
                <div className="flex items-center gap-1.5">
                  <ColorInput label="Text colour" value={text.color} onChange={(v) => patchText(text.id, { color: v })} />
                  <IconButton label="Bold" icon="Bold" active={text.bold} onClick={() => patchText(text.id, { bold: !text.bold })} />
                  <IconButton label="Italic" icon="Italic" active={text.italic} onClick={() => patchText(text.id, { italic: !text.italic })} />
                  <IconButton label="Capital letters" icon="CaseUpper" active={text.upper} onClick={() => patchText(text.id, { upper: !text.upper })} />
                  <span className="ml-auto flex">
                    {(['left', 'center', 'right'] as const).map((a) => <IconButton key={a} label={`Align ${a}`} icon={a === 'left' ? 'AlignLeft' : a === 'center' ? 'AlignCenter' : 'AlignRight'} active={text.align === a} onClick={() => patchText(text.id, { align: a })} />)}
                  </span>
                </div>
              </Group>
              <Group title="Outline and box">
                <Slider label="Outline" value={text.outline} min={0} max={20} unit="%" reset={0} onChange={(v) => patchText(text.id, { outline: v })} />
                {text.outline > 0 && <Row label="Outline colour"><div className="flex justify-end"><ColorInput label="Outline colour" value={text.outlineColor} onChange={(v) => patchText(text.id, { outlineColor: v })} /></div></Row>}
                <Toggle label="Box behind the text" checked={text.box} onChange={(v) => patchText(text.id, { box: v })} />
                {text.box && <div className="flex items-end gap-2"><ColorInput label="Box colour" value={text.boxColor} onChange={(v) => patchText(text.id, { boxColor: v })} /><div className="flex-1"><Slider label="Box opacity" value={text.boxOpacity} min={0} max={100} unit="%" onChange={(v) => patchText(text.id, { boxOpacity: v })} /></div></div>}
                <Slider label="Opacity" value={text.opacity} min={5} max={100} unit="%" reset={100} onChange={(v) => patchText(text.id, { opacity: v })} />
                <Slider label="Rotate" value={text.rotate} min={-180} max={180} unit="°" reset={0} onChange={(v) => patchText(text.id, { rotate: v })} />
              </Group>
              <Group title="Position">
                <BoxFields box={textBox(text)} fields={['x', 'y', 'w']} labels={['X', 'Y', 'Width']} onChange={(f, v) => patchText(text.id, { [f]: Math.round(f === 'w' ? Math.max(20, v) : v) })} />
                <div className="flex gap-1.5">
                  <Button className="flex-1" onClick={() => patchText(text.id, { x: Math.round((W - text.w) / 2) })}>Centre across</Button>
                  <Button className="flex-1" onClick={() => patchText(text.id, { y: Math.round((H - textBox(text).h) / 2) })}>Centre down</Button>
                </div>
              </Group>
            </> : <p className="px-3 py-3 text-2xs text-fg-subtle">{s.texts.length ? 'Click a text block on the picture or in the list to edit it.' : 'Add a text block to begin.'}</p>}
          </>}
          {tab === 'mark' && <>
            <Group title="Watermark">
              <Toggle label="Show a watermark" checked={s.mark.on} onChange={enableMark} />
              <Segmented className="w-full [&>button]:flex-1" value={s.mark.kind} onChange={(v) => (v === 'logo' && !logo ? pickImage(setLogoFile) : patchMark({ kind: v }))} items={[{ value: 'text', label: 'Text' }, { value: 'logo', label: 'Logo' }]} />
              {s.mark.kind === 'text' ? <>
                <TextInput aria-label="Watermark text" value={s.mark.text} onChange={(e) => patchMark({ text: e.target.value })} />
                <Row label="Font"><Select value={s.mark.font} onChange={(v) => patchMark({ font: v })} choices={fonts} /></Row>
                <Button className="w-full" title="Use your own TTF, OTF, WOFF or WOFF2 file. It is read on this device and is not uploaded." onClick={() => addFont((v) => patchMark({ font: v }))}><Icon name="FileType" size={13} />Load a font file</Button>
                <Row label="Colour"><div className="flex justify-end"><ColorInput label="Watermark colour" value={s.mark.color} onChange={(v) => patchMark({ color: v })} /></div></Row>
                <Toggle label="Dark edge" checked={s.mark.shadow} onChange={(v) => patchMark({ shadow: v })} hint="Keeps light text readable on light areas." />
              </> : <Button className="w-full" onClick={() => pickImage(setLogoFile)}><Icon name="ImagePlus" size={13} />{logo ? 'Replace logo' : 'Choose a logo'}</Button>}
              <Slider label="Opacity" value={s.mark.opacity} min={2} max={100} unit="%" onChange={(v) => patchMark({ opacity: v })} />
              <Slider label="Size" value={+((s.mark.w / (W || 1)) * 100).toFixed(1)} min={2} max={100} step={0.5} unit="%" onChange={(v) => patchMark({ w: Math.round((W * v) / 100) })} />
              <Slider label="Rotate" value={s.mark.rotate} min={-180} max={180} unit="°" reset={0} onChange={(v) => patchMark({ rotate: v })} />
            </Group>
            <Group title="Placement">
              <Toggle label="Repeat across the whole image" checked={s.mark.tiled} onChange={(v) => patchMark({ tiled: v })} />
              {s.mark.tiled ? <Slider label="Spacing" value={s.mark.gap} min={0} max={300} unit="%" onChange={(v) => patchMark({ gap: v })} /> : <>
                <div className="flex items-start gap-3">
                  <div className="grid w-[72px] shrink-0 grid-cols-3 gap-0.5" role="group" aria-label="Position">
                    {SPOTS.map((p) => <button key={p} type="button" aria-label={`Place ${p}`} disabled={!mBox} onClick={() => mBox && patchMark(placeAt(p, W, H, mBox.w, mBox.h, Math.round((Math.min(W, H) * margin) / 100)))}
                      className="h-[22px] rounded-sm border border-line bg-raised hover:border-accent hover:bg-accent/20 disabled:opacity-40" />)}
                  </div>
                  <div className="min-w-0 flex-1"><Slider label="Edge margin" value={margin} min={0} max={25} unit="%" onChange={setMargin} /></div>
                </div>
                <BoxFields box={mBox} fields={['x', 'y', 'w']} labels={['X', 'Y', 'Width']} onChange={(f, v) => patchMark({ [f]: Math.round(f === 'w' ? Math.max(4, v) : v) })} />
              </>}
            </Group>
          </>}
          <Group title="Export">
            <Row label="Format"><Select value={format} onChange={setFormat} choices={EXPORTS} /></Row>
            {format !== 'png' && <Slider label="Quality" value={quality} onChange={setQuality} min={1} max={100} unit="%" reset={92} />}
            {wrote && !busy && <p className="text-2xs text-fg-subtle">Last export: {wrote}.</p>}
            <p className="text-2xs text-fg-subtle">Crop, redactions, shapes, text and watermark are all applied together when you download{outSize ? `: ${outSize.w} x ${outSize.h} px` : ''}. Everything stays on this device, except that a TIFF or HEIC file is decoded by the backend.</p>
          </Group>
        </div>
        <div className="border-t border-line p-3"><ExportButtons disabled={!base || busy} onDownload={onDownload} onCopy={onCopy} /></div>
      </aside>
    </div>
  );
}
