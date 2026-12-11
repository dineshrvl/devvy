import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Icon, IconButton, Select } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, isRec, numIn, oneOf, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, copyBlob, download } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { makeCanvas } from '~/tools/_shared/image';
import { centred, reshape, type Box } from './_boxes';
import { bitmapOf, resizeHQ } from './_canvas';
import { parseAspect } from './_geometry';
import { fileIcc, iccInfo, type IccInfo } from './_icc';
import { blobOf, photoJob, workersUsable } from './_jobs';
import { OnImage } from './_OnImage';
import { autoLevels, boxToPixels, curveLut, FLAT_TONE, GROUP_KEYS, isFlatTone, isNeutral, NEUTRAL, NO_GEO, type Adj, type Geo, type GroupId, type Tone } from './_photo';
import { applyGeo as placeGeo, geoSize, renderPhoto, type PhotoEdit } from './_photoRender';
import { likeSource } from './_resize';
import { ExportButtons, Group, ImageDrop, pickImage, Row, Slider } from './_ViewBits';

type Edit = PhotoEdit;
const EXPORTS = [{ value: 'png', label: 'PNG (OxiPNG)' }, { value: 'jpg', label: 'JPG (MozJPEG)' }, { value: 'webp', label: 'WebP' }, { value: 'avif', label: 'AVIF' }, { value: 'jxl', label: 'JPEG XL' }];
// On the page the drawing surfaces are ordinary canvas elements.
const applyGeo = (src: HTMLCanvasElement, g: Geo, withCrop: boolean) => placeGeo(src, g, withCrop) as HTMLCanvasElement;
const rendered = (base: HTMLCanvasElement, e: Edit, scale: number) => renderPhoto(base, e, scale) as { canvas: HTMLCanvasElement; hist: Uint32Array };
const START: Edit = { adj: NEUTRAL, tone: FLAT_TONE, off: {}, geo: NO_GEO };
const PREVIEW_MAX = 1600;
type S = { key: keyof Adj; label: string; min: number; max: number };
const SLIDERS: Record<Exclude<GroupId, 'tone'>, S[]> = {
  light: [{ key: 'exposure', label: 'Exposure', min: -100, max: 100 }, { key: 'brightness', label: 'Brightness', min: -100, max: 100 }, { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
    { key: 'highlights', label: 'Highlights', min: -100, max: 100 }, { key: 'shadows', label: 'Shadows', min: -100, max: 100 }],
  color: [{ key: 'temperature', label: 'Temperature', min: -100, max: 100 }, { key: 'tint', label: 'Tint', min: -100, max: 100 }, { key: 'saturation', label: 'Saturation', min: -100, max: 100 }, { key: 'vibrance', label: 'Vibrance', min: -100, max: 100 }],
  detail: [{ key: 'sharpen', label: 'Sharpen', min: 0, max: 100 }, { key: 'clarity', label: 'Clarity', min: -100, max: 100 }],
  effects: [{ key: 'blur', label: 'Blur', min: 0, max: 40 }, { key: 'vignette', label: 'Vignette', min: 0, max: 100 }, { key: 'grain', label: 'Grain', min: 0, max: 100 }],
};
const TITLES: Record<GroupId, string> = { light: 'Light', color: 'Colour', tone: 'Curve and levels', detail: 'Detail', effects: 'Effects' };
const CROP_SHAPES = [{ value: 'free', label: 'Free' }, { value: 'original', label: 'Original' }, ...['1:1', '4:3', '3:2', '16:9', '21:9', '5:4', '3:4', '2:3', '4:5', '9:16'].map((v) => ({ value: v, label: v }))];

/** Tone curve: drag a point, click the line to add one, double-click a point to remove it. */
function CurveEditor({ tone, hist, onChange }: { tone: Tone; hist: Uint32Array | null; onChange: (points: [number, number][]) => void }) {
  const svg = useRef<SVGSVGElement>(null), drag = useRef(-1);
  const lut = useMemo(() => curveLut(tone.points), [tone.points]);
  const path = useMemo(() => Array.from(lut, (v, x) => `${x ? 'L' : 'M'}${x} ${255 - v}`).join(' '), [lut]);
  const area = useMemo(() => {
    if (!hist) return '';
    let max = 1;
    for (let i = 1; i < 255; i++) max = Math.max(max, hist[i]);
    return `M0 255 ${Array.from(hist, (v, x) => `L${x} ${255 - Math.min(1, v / max) * 250}`).join(' ')} L255 255 Z`;
  }, [hist]);
  const at = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    return [Math.round(Math.min(255, Math.max(0, ((e.clientX - r.left) / r.width) * 255))), Math.round(Math.min(255, Math.max(0, 255 - ((e.clientY - r.top) / r.height) * 255)))];
  };
  const nearest = (p: [number, number]) => tone.points.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 14);
  const move = (i: number, p: [number, number]) => {
    const pts = tone.points.map((q) => [...q] as [number, number]), last = pts.length - 1;
    const x = i === 0 ? 0 : i === last ? 255 : Math.min(pts[i + 1][0] - 4, Math.max(pts[i - 1][0] + 4, p[0]));
    pts[i] = [x, p[1]];
    onChange(pts);
  };
  const down = (e: React.PointerEvent) => {
    const p = at(e);
    let i = nearest(p);
    if (i < 0) {
      const pts = [...tone.points, p].sort((a, b) => a[0] - b[0]);
      i = pts.indexOf(p);
      if (i === 0 || i === pts.length - 1 || pts[i][0] - pts[i - 1][0] < 4 || pts[i + 1][0] - pts[i][0] < 4) return;
      onChange(pts);
    }
    drag.current = i;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  return (
    <svg ref={svg} viewBox="-4 -4 263 263" role="img" aria-label="Tone curve" className="aspect-square w-full touch-none select-none rounded-md border border-line bg-canvas"
      onPointerDown={down} onPointerMove={(e) => { if (drag.current >= 0) move(drag.current, at(e)); }} onPointerUp={() => { drag.current = -1; }} onPointerCancel={() => { drag.current = -1; }}
      onDoubleClick={(e) => { const i = nearest(at(e)); if (i > 0 && i < tone.points.length - 1) onChange(tone.points.filter((_, k) => k !== i)); }}>
      {[64, 128, 191].map((v) => <g key={v} className="stroke-line" strokeWidth={1}><line x1={v} y1={0} x2={v} y2={255} /><line x1={0} y1={v} x2={255} y2={v} /></g>)}
      {area && <path d={area} className="fill-fg-subtle/30" />}
      <line x1={0} y1={255} x2={255} y2={0} className="stroke-line-strong" strokeWidth={1} strokeDasharray="4 4" />
      <path d={path} fill="none" className="stroke-accent" strokeWidth={2.5} />
      {tone.points.map(([x, y], i) => <circle key={i} cx={x} cy={255 - y} r={6} className="cursor-grab fill-panel stroke-accent" strokeWidth={2.5} />)}
    </svg>
  );
}

function Layer({ id, edit, changed, onToggle, onReset, children }: { id: GroupId; edit: Edit; changed: boolean; onToggle: () => void; onReset: () => void; children: ReactNode }) {
  const off = !!edit.off[id];
  return (
    <Group title={TITLES[id]} right={<span className="flex items-center gap-1">
      {changed && <button type="button" className="text-2xs text-accent hover:underline" onClick={onReset}>Reset</button>}
      <IconButton label={off ? `Turn ${TITLES[id]} back on` : `Turn ${TITLES[id]} off without losing its settings`} icon={off ? 'EyeOff' : 'Eye'} size={13} className="h-5 w-5" active={off} disabled={!changed && !off} onClick={onToggle} />
    </span>}>
      <div className={cn('space-y-2.5', off && 'opacity-40')}>{children}</div>
    </Group>
  );
}

/** A saved edit: the recipe of adjustments, which applies to the photo when it is opened again. */
function savedEdit(v: unknown): Edit | null {
  if (!isRec(v)) return null;
  const tone = pickOpts(FLAT_TONE, v.tone), geo = pickOpts(NO_GEO, v.geo);
  const pts = tone.points.filter((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number'));
  const crop = isRec(geo.crop) && ['x', 'y', 'w', 'h'].every((k) => typeof (geo.crop as unknown as Record<string, unknown>)[k] === 'number') ? geo.crop : null;
  const off = isRec(v.off) ? Object.fromEntries(Object.entries(v.off).filter(([k, b]) => k in TITLES && typeof b === 'boolean')) : {};
  return { adj: pickOpts(NEUTRAL, v.adj), tone: { ...tone, points: pts.length >= 2 ? pts : FLAT_TONE.points }, off, geo: { ...geo, crop } };
}

export default function PhotoEditorView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [file, setFile] = useState<File | null>(null);
  const [original, setOriginal] = useState<HTMLCanvasElement | null>(null);
  const [edit, setEdit] = useState<Edit>(START);
  const [frame, setFrame] = useState<Box | null>(null); // crop frame while cropping, in pixels of the turned picture
  const [shape, setShape] = useState(() => oneOf(s0?.shape, CROP_SHAPES.map((x) => x.value), 'free'));
  const [hold, setHold] = useState(false);
  const [format, setFormat] = useState(() => oneOf(s0?.format, EXPORTS.map((x) => x.value), 'png'));
  const [quality, setQuality] = useState(() => numIn(s0?.quality, 1, 100, 92));
  // The photo is not saved: the edit waits for it to be opened again.
  const [pending, setPending] = useState(() => { const e = savedEdit(s0?.edit), [name] = fileNames(s0?.file); return e || name ? { edit: e, name: name ?? '' } : null; });
  useScreenState(tabId, { shape, format, quality, ...(original ? { edit, file: file?.name } : pending ? { edit: pending.edit ?? undefined, file: pending.name || undefined } : {}) });
  const [job, setJob] = useState<{ stage: string; done: number } | null>(null);
  const [wrote, setWrote] = useState('');
  const [profile, setProfile] = useState<IccInfo | null>(null);
  const stopper = useRef<AbortController | null>(null);
  const [shown, setShown] = useState<{ canvas: HTMLCanvasElement | null; v: number; hist: Uint32Array | null }>({ canvas: null, v: 0, hist: null });
  const hist = useRef<{ stack: Edit[]; i: number }>({ stack: [START], i: 0 });
  const [, bump] = useState(0);
  const cropping = !!frame;

  const small = useMemo(() => {
    if (!original) return null;
    const k = Math.min(1, PREVIEW_MAX / Math.max(original.width, original.height));
    return { canvas: k < 1 ? resizeHQ(original, original.width * k, original.height * k) : original, k };
  }, [original]);
  // Geometry for the preview. While cropping, the whole turned picture is shown with the frame on top of it.
  const pv = useMemo(() => (small ? applyGeo(small.canvas, edit.geo, !cropping) : null), [small, edit.geo, cropping]);
  const full = original ? geoSize(original.width, original.height, edit.geo) : { w: 0, h: 0 };
  const out = edit.geo.crop && !cropping ? boxToPixels(edit.geo.crop, full.w, full.h) : { x: 0, y: 0, w: full.w, h: full.h };
  const aspect = !original ? 0 : shape === 'original' ? full.w / full.h : parseAspect(shape);

  useEffect(() => {
    const h = hist.current;
    if (!original || h.stack[h.i] === edit) return;
    const t = setTimeout(() => { h.stack = [...h.stack.slice(0, h.i + 1), edit].slice(-80); h.i = h.stack.length - 1; bump((n) => n + 1); }, 350);
    return () => clearTimeout(t);
  }, [edit, original]);
  const go = useCallback((d: number) => { const h = hist.current, i = h.i + d; if (i < 0 || i >= h.stack.length) return; h.i = i; setEdit(h.stack[i]); setFrame(null); bump((n) => n + 1); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = !!(e.target as HTMLElement)?.closest?.('input[type=text], input[type=number], textarea');
      if (e.key === '\\' && !typing) { setHold(e.type === 'keydown'); return; }
      if (e.type !== 'keydown' || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || typing) return;
      e.preventDefault(); go(e.shiftKey ? 1 : -1);
    };
    window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKey);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); };
  }, [go]);

  const load = async (f: File) => {
    try {
      const bmp = await bitmapOf(f), c = makeCanvas(bmp.width, bmp.height);
      c.ctx.drawImage(bmp, 0, 0);
      const first = pending?.edit ?? START;
      hist.current = { stack: [first], i: 0 };
      setFile(f); setOriginal(c.canvas); setEdit(first); setFrame(null); if (!pending) setFormat(likeSource(f)); setWrote(''); setProfile(null); setPending(null);
      fileIcc(f).then((icc) => setProfile(iccInfo(icc))).catch(() => undefined);
    } catch (e) { toast.error((e as Error).message); }
  };

  // Live preview: one render per animation frame at preview size, however fast a slider moves.
  useEffect(() => {
    if (!pv || !small) return;
    const id = requestAnimationFrame(() => {
      const r = rendered(pv, hold ? { ...edit, adj: NEUTRAL, tone: FLAT_TONE } : edit, small.k);
      setShown((p) => ({ canvas: r.canvas, v: p.v + 1, hist: hold ? p.hist : r.hist }));
    });
    return () => cancelAnimationFrame(id);
  }, [pv, small, edit.adj, edit.tone, edit.off, hold]); // eslint-disable-line react-hooks/exhaustive-deps

  const setAdj = (k: keyof Adj, v: number) => setEdit((e) => ({ ...e, adj: { ...e.adj, [k]: v } }));
  const setTone = (p: Partial<Tone>) => setEdit((e) => ({ ...e, tone: { ...e.tone, ...p } }));
  const setGeo = (p: Partial<Geo>) => setEdit((e) => ({ ...e, geo: { ...e.geo, ...p } }));
  const toggle = (g: GroupId) => setEdit((e) => ({ ...e, off: { ...e.off, [g]: !e.off[g] } }));
  const resetGroup = (g: GroupId) => setEdit((e) => (g === 'tone' ? { ...e, tone: FLAT_TONE, off: { ...e.off, tone: false } }
    : { ...e, adj: { ...e.adj, ...Object.fromEntries(GROUP_KEYS[g].map((k) => [k, 0])) }, off: { ...e.off, [g]: false } }));
  const changed = (g: GroupId) => (g === 'tone' ? !isFlatTone(edit.tone) : GROUP_KEYS[g].some((k) => edit.adj[k] !== 0));
  const auto = () => { if (shown.hist) setTone(autoLevels(shown.hist)); };

  // A turn or mirror changes what the crop fractions refer to, so the crop is dropped with it.
  const turn = (q: number) => { setFrame(null); setGeo({ quarter: (edit.geo.quarter + q + 4) % 4, crop: null }); };
  const startCrop = (sh = shape) => {
    if (!original) return;
    setShape(sh);
    const a = sh === 'original' ? full.w / full.h : parseAspect(sh), c = edit.geo.crop;
    const cur = frame ?? (c ? { x: c.x * full.w, y: c.y * full.h, w: c.w * full.w, h: c.h * full.h } : centred(full.w, full.h, a, 0.9));
    setFrame(a ? reshape(cur, a, full.w, full.h) : cur);
  };
  const applyCrop = () => { if (frame) { setGeo({ crop: { x: frame.x / full.w, y: frame.y / full.h, w: frame.w / full.w, h: frame.h / full.h } }); setFrame(null); } };
  const straighten = (deg: number) => {
    // Keep the frame's relative place as the picture underneath changes size.
    if (frame) { const n = geoSize(original!.width, original!.height, { ...edit.geo, straighten: deg }); setFrame({ x: (frame.x / full.w) * n.w, y: (frame.y / full.h) * n.h, w: (frame.w / full.w) * n.w, h: (frame.h / full.h) * n.h }); }
    setGeo({ straighten: deg });
  };

  // Export runs in a worker at full resolution: geometry on an OffscreenCanvas, every adjustment, then the encoder.
  // Where workers or OffscreenCanvas are missing the same steps run on the page, still reporting progress.
  const exportBlob = async (target: string, fast = false): Promise<Blob | null> => {
    if (!original || job) return null;
    const ac = new AbortController();
    stopper.current = ac;
    setJob({ stage: 'Preparing', done: 0 });
    try {
      const source = await createImageBitmap(original);
      const r = await photoJob({ source, edit, out: { target, quality, bg: '#ffffff', fast } }, { signal: ac.signal, onProgress: (stage, done) => setJob({ stage, done }) }, [source]);
      setWrote(`${r.width} x ${r.height} px, written by ${r.encoder}${workersUsable() ? '' : ' (on the page: background workers are not available here)'}`);
      return blobOf(r);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') toast.message('Export stopped'); else toast.error((e as Error)?.message || 'The photo could not be exported.');
      return null;
    } finally { setJob(null); stopper.current = null; }
  };
  useEffect(() => () => stopper.current?.abort(), []);
  const onDownload = async () => { const b = await exportBlob(format); if (b) download(b, rename(file?.name ?? 'photo.png', '-edited', format)); };
  const onCopy = async () => { const b = await exportBlob('png', true); if (b) copyBlob(b); };
  const h = hist.current, untouched = edit === START || (isNeutral(edit.adj) && isFlatTone(edit.tone) && JSON.stringify(edit.geo) === JSON.stringify(NO_GEO));
  const holdProps = { onPointerDown: () => setHold(true), onPointerUp: () => setHold(false), onPointerLeave: () => setHold(false), onPointerCancel: () => setHold(false) };

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Photo" right={<>
          <Button variant={hold ? 'primary' : 'ghost'} disabled={!original} title="Hold to see the photo before your adjustments (or hold the \ key)" {...holdProps}><Icon name="Columns2" size={13} />Hold for before</Button>
          <IconButton label="Undo" keys="⌘Z" icon="Undo2" disabled={h.i <= 0} onClick={() => go(-1)} />
          <IconButton label="Redo" keys="⌘⇧Z" icon="Redo2" disabled={h.i >= h.stack.length - 1} onClick={() => go(1)} />
          <IconButton label="Open another photo" icon="ImagePlus" onClick={() => pickImage(load)} />
        </>}>
          {original && <span className="truncate font-mono text-2xs text-fg-subtle">{file?.name} · {original.width} x {original.height} px{out.w !== original.width || out.h !== original.height ? ` · saves as ${out.w} x ${out.h}` : ''}{hold ? ' · showing before' : ''}</span>}
        </PaneHead>
        {!original && pending?.name && <ReopenNote names={[pending.name]} className="m-2" />}
        <ImageDrop onFile={load} has={!!original} className="flex-1" title="Drop a photo here">
          <OnImage source={shown.canvas} version={shown.v} width={cropping ? full.w : out.w} height={cropping ? full.h : out.h} selected={cropping ? 'crop' : null} onSelect={() => undefined}
            boxes={frame ? [{ id: 'crop', ...frame, aspect, label: `${Math.round(frame.w)} x ${Math.round(frame.h)}` }] : []} onChange={(_, b) => setFrame(b)} onCreate={cropping ? (b) => setFrame(b) : undefined}
            createAspect={aspect} dim thirds />
        </ImageDrop>
      </div>
      <aside className="flex w-72 shrink-0 flex-col border-l border-line bg-panel">
        <PaneHead title="Adjust" right={<Button variant="ghost" disabled={!original || untouched} onClick={() => { setEdit(START); setFrame(null); }}>Reset all</Button>} />
        <div className={`min-h-0 flex-1 overflow-y-auto scroll-thin ${original ? '' : 'pointer-events-none opacity-40'}`}>
          {(['light', 'color'] as const).map((g) => (
            <Layer key={g} id={g} edit={edit} changed={changed(g)} onToggle={() => toggle(g)} onReset={() => resetGroup(g)}>
              {SLIDERS[g].map((s) => <Slider key={s.key} label={s.label} min={s.min} max={s.max} value={edit.adj[s.key]} reset={0} onChange={(v) => setAdj(s.key, v)} />)}
            </Layer>))}
          <Layer id="tone" edit={edit} changed={changed('tone')} onToggle={() => toggle('tone')} onReset={() => resetGroup('tone')}>
            <CurveEditor tone={edit.tone} hist={shown.hist} onChange={(points) => setTone({ points })} />
            <p className="text-2xs text-fg-subtle">Drag a point, click the line to add one, double-click a point to remove it. The shape behind is the brightness histogram.</p>
            <Slider label="Black point" value={edit.tone.black} min={0} max={Math.min(200, edit.tone.white - 8)} reset={0} onChange={(v) => setTone({ black: v })} />
            <Slider label="White point" value={edit.tone.white} min={Math.max(55, edit.tone.black + 8)} max={255} reset={255} onChange={(v) => setTone({ white: v })} />
            <Slider label="Midtones (gamma)" value={edit.tone.gamma} min={0.3} max={3} step={0.01} reset={1} onChange={(v) => setTone({ gamma: v })} />
            <Button className="w-full" onClick={auto}><Icon name="Wand2" size={13} />Auto levels</Button>
          </Layer>
          {(['detail', 'effects'] as const).map((g) => (
            <Layer key={g} id={g} edit={edit} changed={changed(g)} onToggle={() => toggle(g)} onReset={() => resetGroup(g)}>
              {SLIDERS[g].map((s) => <Slider key={s.key} label={s.label} min={s.min} max={s.max} value={edit.adj[s.key]} reset={0} onChange={(v) => setAdj(s.key, v)} />)}
            </Layer>))}
          <Group title="Crop and straighten" right={edit.geo.crop && !cropping && <button type="button" className="text-2xs text-accent hover:underline" onClick={() => setGeo({ crop: null })}>Remove crop</button>}>
            <Slider label="Straighten" value={edit.geo.straighten} min={-45} max={45} step={0.1} unit="°" reset={0} onChange={straighten} />
            {cropping ? <>
              <Row label="Shape"><Select value={shape} onChange={(v) => startCrop(v)} choices={CROP_SHAPES} /></Row>
              <p className="text-2xs text-fg-subtle">Drag the frame to move it, a handle to resize it, or outside it to draw a new one. The crop can be changed again later.</p>
              <div className="flex gap-1.5"><Button variant="primary" className="flex-1" onClick={applyCrop}><Icon name="Check" size={13} />Apply crop</Button><Button className="flex-1" onClick={() => setFrame(null)}>Cancel</Button></div>
            </> : <Button className="w-full" onClick={() => startCrop()}><Icon name="Crop" size={13} />{edit.geo.crop ? 'Change crop' : 'Crop'}</Button>}
            <div className="grid grid-cols-4 gap-1.5">
              <Button title="Rotate left" aria-label="Rotate left" onClick={() => turn(-1)}><Icon name="RotateCcw" size={14} /></Button>
              <Button title="Rotate right" aria-label="Rotate right" onClick={() => turn(1)}><Icon name="RotateCw" size={14} /></Button>
              <Button title="Flip horizontally" aria-label="Flip horizontally" onClick={() => { setFrame(null); setGeo({ flipH: !edit.geo.flipH, crop: null }); }}><Icon name="ArrowLeftRight" size={14} /></Button>
              <Button title="Flip vertically" aria-label="Flip vertically" onClick={() => { setFrame(null); setGeo({ flipV: !edit.geo.flipV, crop: null }); }}><Icon name="ArrowUpDown" size={14} /></Button>
            </div>
          </Group>
          <Group title="Export">
            <Row label="Format"><Select value={format} onChange={setFormat} choices={EXPORTS} /></Row>
            {format !== 'png' && <Slider label="Quality" value={quality} onChange={setQuality} min={1} max={100} unit="%" reset={92} />}
            <p className="text-2xs text-fg-subtle">Nothing is applied to the photo until export: every setting, the crop included, can be changed or switched off at any time. Large photos are previewed at reduced size; export works on the full resolution in the background, shows its progress and can be stopped.</p>
            {profile && !profile.srgb && <p className="rounded-md border border-line bg-raised px-2 py-1.5 text-2xs text-fg-muted">This photo carries the colour profile <span className="font-medium text-fg">{profile.name}</span>. Its colours were converted to sRGB when it was opened, so the preview is correct, and the export is sRGB with no profile. Colours outside sRGB are clipped. To keep the profile, use the Image Compressor or Converter.</p>}
            {wrote && !job && <p className="text-2xs text-fg-subtle">Last export: {wrote}.</p>}
          </Group>
        </div>
        <div className="border-t border-line p-3">
          {job ? (
            <div role="status" aria-live="polite">
              <div className="mb-1 flex items-center justify-between gap-2 text-2xs text-fg-muted"><span className="truncate">{job.stage}</span><span className="font-mono">{Math.round(job.done * 100)}%</span></div>
              <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${job.done * 100}%` }} /></div>
              <Button variant="danger" className="w-full" onClick={() => stopper.current?.abort()}><Icon name="Square" size={12} />Stop export</Button>
            </div>
          ) : <ExportButtons disabled={!original} onDownload={onDownload} onCopy={onCopy} />}
        </div>
      </aside>
    </div>
  );
}
