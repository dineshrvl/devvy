import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, IconButton, Select, Switch, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { openFile, saveFileAs, type FileType } from '~/platform/files';
import { screenStart, useScreenState } from '~/state/screenState';
import { cn, formatBytes } from '~/lib/util';
import {
  clampCrop, cropWidth, customSpec, drawPhoto, faceGuide, fitJpeg, initialCrop, PHOTO_SPECS, pixels, sheetLayout, SHEETS, whitenBackground, type Crop, type PhotoSpec,
} from './_passport';

const IMG_TYPE: FileType = { description: 'Photo', extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'avif'], mime: 'image/jpeg' };
const JPG_TYPE: FileType = { description: 'JPEG picture', extensions: ['jpg'], mime: 'image/jpeg' };
const PDF_TYPE: FileType = { description: 'PDF', extensions: ['pdf'], mime: 'application/pdf' };
const KEY = 'devvy:passport-photo:settings';

interface Settings { spec: string; cw: number; ch: number; dpi: number; whiten: boolean; tolerance: number; sheet: string; copies: number; cut: boolean; maxKb: number }
const DEFAULTS: Settings = { spec: 'india-passport', cw: 35, ch: 45, dpi: 300, whiten: true, tolerance: 40, sheet: '4x6', copies: 0, cut: true, maxKb: 0 };

function clean(v: Record<string, unknown> | undefined): Settings {
  const s = { ...DEFAULTS };
  if (!v) return s;
  if (typeof v.spec === 'string' && (v.spec === 'custom' || PHOTO_SPECS.some((p) => p.id === v.spec))) s.spec = v.spec;
  const n = (k: keyof Settings, lo: number, hi: number) => { const x = Number(v[k]); if (isFinite(x) && v[k] !== undefined && v[k] !== '') (s as any)[k] = Math.max(lo, Math.min(hi, x)); };
  n('cw', 10, 200); n('ch', 10, 200); n('dpi', 150, 600); n('tolerance', 5, 120); n('copies', 0, 60); n('maxKb', 0, 10000);
  if (typeof v.whiten === 'boolean') s.whiten = v.whiten;
  if (typeof v.cut === 'boolean') s.cut = v.cut;
  if (typeof v.sheet === 'string' && SHEETS.some((x) => x.id === v.sheet)) s.sheet = v.sheet;
  return s;
}
function startSettings(tabId: string): { settings: Settings; crop: Crop | null } {
  const st = screenStart(tabId);
  if (st) {
    const c = st.crop as Partial<Crop> | undefined;
    return { settings: clean(st.settings as Record<string, unknown>), crop: c && typeof c === 'object' ? clampCrop({ cx: Number(c.cx) || 0.5, cy: Number(c.cy) || 0.5, h: Number(c.h) || 0.8, rotate: Number(c.rotate) || 0 }) : null };
  }
  try { return { settings: clean(JSON.parse(localStorage.getItem(KEY) ?? '{}')), crop: null }; } catch { return { settings: DEFAULTS, crop: null }; }
}

function Row({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return <label className="block min-w-0"><div className="mb-1 text-2xs text-fg-muted">{label}</div>{children}{hint && <div className="mt-1 text-2xs text-fg-subtle">{hint}</div>}</label>;
}
const canvasBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('This browser could not encode the picture.'))), type, q));

export default function PassportView({ tabId }: ToolViewProps) {
  const [init] = useState(() => startSettings(tabId));
  const [s, setS] = useState<Settings>(init.settings);
  const [crop, setCrop] = useState<Crop | null>(init.crop);
  const [img, setImg] = useState<{ el: HTMLImageElement; w: number; h: number; name: string; url: string } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);

  const spec: PhotoSpec = useMemo(() => (s.spec === 'custom' ? customSpec(s.cw, s.ch) : PHOTO_SPECS.find((p) => p.id === s.spec) ?? PHOTO_SPECS[0]), [s.spec, s.cw, s.ch]);
  const guide = useMemo(() => faceGuide(spec), [spec]);
  const sheet = SHEETS.find((x) => x.id === s.sheet) ?? SHEETS[0];
  const layout = useMemo(() => sheetLayout(sheet, spec, { copies: s.copies }), [sheet, spec, s.copies]);
  const out = pixels(spec, s.dpi);
  const set = (p: Partial<Settings>) => setS((v) => ({ ...v, ...p }));

  useScreenState(tabId, { settings: s, crop });
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ } }, [s]);
  useEffect(() => () => { if (img) URL.revokeObjectURL(img.url); }, [img]);

  const load = useCallback(async (file: File) => {
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.src = url;
    try { await el.decode(); } catch { URL.revokeObjectURL(url); toast.error('This picture could not be opened. Use a JPEG or PNG photo.'); return; }
    setImg({ el, w: el.naturalWidth, h: el.naturalHeight, name: file.name, url });
    setCrop((c) => c ?? initialCrop(el.naturalWidth, el.naturalHeight, spec));
  }, [spec]);

  // The finished photo, drawn at full resolution: cropped, rotated and with the background whitened.
  const render = useCallback((): HTMLCanvasElement | null => {
    if (!img || !crop) return null;
    const c = document.createElement('canvas');
    c.width = out.w; c.height = out.h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    drawPhoto(ctx, img.el, img.w, img.h, crop, out.w, out.h);
    if (s.whiten) {
      const d = ctx.getImageData(0, 0, out.w, out.h);
      const r = whitenBackground(d.data, out.w, out.h, s.tolerance);
      ctx.putImageData(d, 0, 0);
      setNote(r.skipped ?? '');
    } else setNote('');
    return c;
  }, [img, crop, out.w, out.h, s.whiten, s.tolerance]);

  useEffect(() => {
    const t = setTimeout(() => {
      const c = render(), p = preview.current;
      if (!c || !p) return;
      p.width = c.width; p.height = c.height;
      p.getContext('2d')?.drawImage(c, 0, 0);
    }, 120);
    return () => clearTimeout(t);
  }, [render]);

  const photoBlob = async () => {
    const c = render();
    if (!c) throw new Error('Open a photo first.');
    if (s.maxKb > 0) {
      const r = await fitJpeg((q) => canvasBlob(c, 'image/jpeg', q), s.maxKb * 1024);
      if (!r.fits) toast.warning(`At the lowest quality the photo is ${formatBytes(r.blob.size)}, still over ${s.maxKb} KB. Lower the resolution and try again.`);
      return r.blob;
    }
    return canvasBlob(c, 'image/jpeg', 0.95);
  };
  const sheetCanvas = async () => {
    const c = render();
    if (!c) throw new Error('Open a photo first.');
    const k = s.dpi / 25.4;
    const sh = document.createElement('canvas');
    sh.width = Math.round(layout.width * k); sh.height = Math.round(layout.height * k);
    const ctx = sh.getContext('2d')!;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, sh.width, sh.height);
    for (const p of layout.slots) {
      ctx.drawImage(c, Math.round(p.x * k), Math.round(p.y * k), Math.round(spec.w * k), Math.round(spec.h * k));
      if (s.cut) { ctx.strokeStyle = '#bdbdbd'; ctx.lineWidth = 1; ctx.strokeRect(Math.round(p.x * k) - 0.5, Math.round(p.y * k) - 0.5, Math.round(spec.w * k) + 1, Math.round(spec.h * k) + 1); }
    }
    return sh;
  };
  const base = () => `${(img?.name ?? 'photo').replace(/\.[^.]+$/, '')}-${spec.id}`;
  const act = async (what: 'photo' | 'sheet-jpg' | 'sheet-pdf') => {
    setBusy(true);
    try {
      if (what === 'photo') { const b = await photoBlob(); const r = await saveFileAs(`${base()}.jpg`, b, [JPG_TYPE]); if (r) toast.success(`Saved ${r.name} (${formatBytes(b.size)})`); return; }
      const sh = await sheetCanvas();
      if (what === 'sheet-jpg') { const r = await saveFileAs(`${base()}-sheet-${sheet.id}.jpg`, await canvasBlob(sh, 'image/jpeg', 0.95), [JPG_TYPE]); if (r) toast.success(`Saved ${r.name}`); return; }
      const { PDFDocument } = await import('pdf-lib');
      const doc = await PDFDocument.create();
      const pt = 72 / 25.4;
      const page = doc.addPage([layout.width * pt, layout.height * pt]);
      const jpg = await doc.embedJpg(new Uint8Array(await (await canvasBlob(sh, 'image/jpeg', 0.95)).arrayBuffer()));
      page.drawImage(jpg, { x: 0, y: 0, width: layout.width * pt, height: layout.height * pt });
      const r = await saveFileAs(`${base()}-sheet-${sheet.id}.pdf`, new Blob([await doc.save() as BlobPart], { type: 'application/pdf' }), [PDF_TYPE]);
      if (r) toast.success(`Saved ${r.name}`);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  // Moving and sizing the crop frame on the photo.
  const dragFrame = (e: React.PointerEvent, mode: 'move' | 'size') => {
    if (!crop || !img) return;
    e.preventDefault(); e.stopPropagation();
    const box = stage.current?.getBoundingClientRect();
    if (!box?.width) return;
    const sx = e.clientX, sy = e.clientY, o = crop;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / box.width, dy = (ev.clientY - sy) / box.height;
      setCrop(clampCrop(mode === 'move' ? { ...o, cx: o.cx + dx, cy: o.cy + dy } : { ...o, h: o.h + dy * 2 }));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (!crop) return;
    const st = e.shiftKey ? 0.02 : 0.004;
    const m: Record<string, Partial<Crop>> = { ArrowLeft: { cx: crop.cx - st }, ArrowRight: { cx: crop.cx + st }, ArrowUp: { cy: crop.cy - st }, ArrowDown: { cy: crop.cy + st }, '+': { h: crop.h * 0.97 }, '=': { h: crop.h * 0.97 }, '-': { h: crop.h * 1.03 } };
    if (!m[e.key]) return;
    e.preventDefault();
    setCrop(clampCrop({ ...crop, ...m[e.key] }));
  };

  const frame = img && crop ? { w: cropWidth(crop, img.w, img.h, spec), h: crop.h } : null;
  const pct = (v: number) => `${v * 100}%`;

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <div className="scroll-thin flex max-h-[50%] shrink-0 flex-col gap-3 overflow-y-auto border-b border-line bg-panel p-3 md:max-h-none md:w-[320px] md:border-b-0 md:border-r">
        <div className="flex items-center gap-2">
          <Button variant="primary" onClick={async () => { const f = await openFile([IMG_TYPE]); if (f) await load(f.file); }}><Icon name="ImageUp" size={13} />Open photo</Button>
          {img && <span className="min-w-0 truncate text-xs text-fg-muted" title={img.name}>{img.name}</span>}
        </div>
        <Row label="Photo size" hint={spec.note}>
          <Select value={s.spec} onChange={(v) => { set({ spec: v }); }} choices={[...PHOTO_SPECS.map((p) => ({ value: p.id, label: p.label })), { value: 'custom', label: 'Custom size' }]} />
        </Row>
        {s.spec === 'custom' && <div className="grid grid-cols-2 gap-2">
          <Row label="Width (mm)"><TextInput aria-label="Width in mm" type="number" value={s.cw} onChange={(e) => set({ cw: Number(e.target.value) || 35 })} /></Row>
          <Row label="Height (mm)"><TextInput aria-label="Height in mm" type="number" value={s.ch} onChange={(e) => set({ ch: Number(e.target.value) || 45 })} /></Row>
        </div>}
        <div className="rounded-md border border-line bg-raised/50 p-2 text-2xs text-fg-muted" data-testid="spec-summary">
          {spec.w.toFixed(spec.w % 1 ? 1 : 0)} x {spec.h.toFixed(spec.h % 1 ? 1 : 0)} mm, head {spec.headMin} to {spec.headMax} mm from chin to the top of the hair. {out.w} x {out.h} px at {s.dpi} DPI.
        </div>
        {crop && <>
          <Row label={`Zoom (frame height ${Math.round(crop.h * 100)} % of the photo)`}>
            <input aria-label="Zoom" type="range" min={5} max={150} value={Math.round(crop.h * 100)} onChange={(e) => setCrop(clampCrop({ ...crop, h: Number(e.target.value) / 100 }))} className="w-full accent-[rgb(var(--accent))]" />
          </Row>
          <Row label={`Straighten (${crop.rotate.toFixed(1)}°)`}>
            <input aria-label="Straighten" type="range" min={-15} max={15} step={0.5} value={crop.rotate} onChange={(e) => setCrop({ ...crop, rotate: Number(e.target.value) })} className="w-full accent-[rgb(var(--accent))]" />
          </Row>
        </>}
        <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-fg">Make a light background pure white<Switch checked={s.whiten} onChange={(v) => set({ whiten: v })} /></label>
        {s.whiten && <Row label={`Background tolerance (${s.tolerance})`} hint="Higher whitens more of an uneven wall; too high can eat into pale hair or clothes.">
          <input aria-label="Background tolerance" type="range" min={5} max={120} value={s.tolerance} onChange={(e) => set({ tolerance: Number(e.target.value) })} className="w-full accent-[rgb(var(--accent))]" />
        </Row>}
        {note && <p className="text-2xs text-warn" role="status">{note}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Row label="Resolution"><Select value={String(s.dpi)} onChange={(v) => set({ dpi: Number(v) })} choices={[{ value: '200', label: '200 DPI' }, { value: '300', label: '300 DPI (print)' }, { value: '600', label: '600 DPI' }]} /></Row>
          <Row label="Largest file (KB, 0 = any)"><TextInput aria-label="Largest file in KB" type="number" min={0} value={s.maxKb} onChange={(e) => set({ maxKb: Math.max(0, Number(e.target.value) || 0) })} /></Row>
        </div>
        {spec.maxKb && s.maxKb !== spec.maxKb && <button type="button" className="text-left text-2xs text-accent hover:underline" onClick={() => set({ maxKb: spec.maxKb! })}>Use this document's upload limit: {spec.maxKb} KB</button>}
        <Button disabled={!img || busy} onClick={() => void act('photo')}><Icon name="Download" size={13} />Photo (JPEG)</Button>
        <div className="border-t border-line pt-3">
          <div className="mb-2 text-xs font-medium text-fg">Print sheet</div>
          <div className="grid grid-cols-2 gap-2">
            <Row label="Paper"><Select value={s.sheet} onChange={(v) => set({ sheet: v })} choices={SHEETS.map((x) => ({ value: x.id, label: x.label }))} /></Row>
            <Row label={`Copies (up to ${layout.max})`}><TextInput aria-label="Copies" type="number" min={0} max={layout.max} value={s.copies || layout.max} onChange={(e) => set({ copies: Math.max(0, Number(e.target.value) || 0) })} /></Row>
          </div>
          <label className="mt-2 flex cursor-pointer items-center justify-between gap-2 text-xs text-fg">Cut lines<Switch checked={s.cut} onChange={(v) => set({ cut: v })} /></label>
          <p className="mt-1 text-2xs text-fg-subtle" data-testid="sheet-summary">{layout.slots.length} photo{layout.slots.length === 1 ? '' : 's'} on a {layout.landscape ? 'landscape' : 'portrait'} {sheet.id === '4x6' || sheet.id === '5x7' ? `${sheet.id} in` : sheet.label} sheet. Print at 100 % (Actual size).</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <Button disabled={!img || busy} onClick={() => void act('sheet-jpg')}>Sheet (JPEG)</Button>
            <Button disabled={!img || busy} onClick={() => void act('sheet-pdf')}>Sheet (PDF)</Button>
          </div>
        </div>
        <p className="text-2xs text-fg-subtle">Everything is done on this device. The photo is not saved with the tab, only these settings.</p>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PaneHead title="Position the face" right={<>
          {img && <Badge>{img.w} x {img.h} px</Badge>}
          <IconButton label="Reset the frame" icon="RotateCcw" disabled={!img} onClick={() => img && setCrop(initialCrop(img.w, img.h, spec))} />
        </>} />
        <div className="scroll-thin relative flex min-h-0 flex-1 items-start justify-center gap-4 overflow-auto bg-canvas p-4">
          {!img ? (
            <div className="absolute inset-0"><Empty icon="ScanFace" title="Passport and ID photo" hint="Open a photo taken against a plain light wall. Move and size the frame so the head fits the oval, then download the photo or a print sheet."><Button onClick={async () => { const f = await openFile([IMG_TYPE]); if (f) await load(f.file); }}>Open photo</Button></Empty></div>
          ) : (
            <>
              <div ref={stage} data-testid="photo-stage" className="relative inline-block max-w-full select-none overflow-hidden ring-1 ring-line" tabIndex={0} onKeyDown={keys} aria-label="Photo with the crop frame: arrow keys move it, + and - zoom">
                <img src={img.url} alt="" draggable={false} className="block max-h-[70vh] max-w-full" />
                {crop && frame && (
                  <div data-testid="crop-frame" className="absolute cursor-move" onPointerDown={(e) => dragFrame(e, 'move')}
                    style={{ left: pct(crop.cx - frame.w / 2), top: pct(crop.cy - frame.h / 2), width: pct(frame.w), height: pct(frame.h), transform: `rotate(${-crop.rotate}deg)`, boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)', outline: '1px solid rgba(255,255,255,0.9)' }}>
                    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                      <ellipse cx="50" cy={(guide.oval.top + guide.oval.height / 2) * 100} rx={guide.oval.width * 50} ry={guide.oval.height * 50} fill="none" stroke="#38bdf8" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
                      {[guide.crownMin, guide.crownMax].map((y, i) => <line key={`c${i}`} x1="15" x2="85" y1={y * 100} y2={y * 100} stroke="#facc15" strokeWidth="1" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />)}
                      {[guide.chinMin, guide.chinMax].map((y, i) => <line key={`h${i}`} x1="25" x2="75" y1={y * 100} y2={y * 100} stroke="#facc15" strokeWidth="1" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />)}
                      <line x1="10" x2="90" y1={guide.eye * 100} y2={guide.eye * 100} stroke="#38bdf8" strokeWidth="1" strokeDasharray="1 2" vectorEffect="non-scaling-stroke" />
                      <line x1="50" x2="50" y1="0" y2="100" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
                    </svg>
                    <div role="presentation" title="Drag to resize" onPointerDown={(e) => dragFrame(e, 'size')} className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize rounded-sm border border-white bg-accent" />
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-col items-center gap-2">
                <div className="eyebrow">Result</div>
                <canvas ref={preview} className={cn('w-[140px] bg-white ring-1 ring-line')} style={{ aspectRatio: `${spec.w} / ${spec.h}` }} />
                <div className="max-w-[160px] text-center text-2xs text-fg-subtle">Yellow lines: where the top of the hair and the chin may be. Blue: target oval and eye line.</div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
