/** The dialog where a signature or initials are made: drawn, typed in a script font, or taken from a picture. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, IconButton, Segmented, TextInput } from '~/components/ui';
import { cn } from '~/lib/util';
import { SIGNATURE_FONTS, loadSignatureFonts, smoothStroke, type Pt, type SavedSig, type SigKind } from './_signatures';

type Tab = 'draw' | 'type' | 'upload';
const INKS = ['#111827', '#1d4ed8', '#b91c1c'];
const W = 1000, H = 360;

/** Crop a canvas to its inked area and return a transparent PNG. */
export function trimCanvas(c: HTMLCanvasElement, kind: SigKind): SavedSig | null {
  const ctx = c.getContext('2d')!;
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, kind, src: out.toDataURL('image/png'), w: out.width, h: out.height };
}

/** A photo or scan of a signature: paper becomes transparent and the ink one flat colour (the Signature extractor's method). */
async function inkFromPicture(file: File, ink: string, target: HTMLCanvasElement): Promise<boolean> {
  const { extractInk, otsu, hexToRgb } = await import('~/tools/images/_pixels');
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, W / bmp.width, H / bmp.height);
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const t = tmp.getContext('2d')!;
  t.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const img = t.getImageData(0, 0, w, h);
  const level = otsu(img.data);
  extractInk(img.data, level + 10, 40, hexToRgb(ink));
  t.putImageData(img, 0, 0);
  const ctx = target.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(tmp, (W - w) / 2, (H - h) / 2);
  const d = ctx.getImageData(0, 0, W, H).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 8) return true;
  return false;
}

export function SignPad({ kind: initialKind, remember, onUse, onClose }: { kind: SigKind; remember: boolean; onUse: (s: SavedSig, remember: boolean) => void; onClose: () => void }) {
  const [kind, setKind] = useState<SigKind>(initialKind);
  const [tab, setTab] = useState<Tab>('draw');
  const [name, setName] = useState('');
  const [font, setFont] = useState(0);
  const [fontsReady, setFontsReady] = useState(false);
  const [ink, setInk] = useState(INKS[0]);
  const [keep, setKeep] = useState(remember);
  const [empty, setEmpty] = useState(true);
  const [note, setNote] = useState('');
  const ref = useRef<HTMLCanvasElement>(null);
  const upRef = useRef<HTMLInputElement>(null);
  const stroke = useRef<Pt[] | null>(null);
  const picture = useRef<File | null>(null);
  const clear = useCallback(() => { const c = ref.current; if (c) c.getContext('2d')!.clearRect(0, 0, c.width, c.height); setEmpty(true); stroke.current = null; }, []);

  useEffect(() => { if (tab === 'type' && !fontsReady) void loadSignatureFonts().then((ok) => { setFontsReady(true); if (!ok) setNote('The handwriting fonts could not be loaded, so a font from this device is used.'); }); }, [tab, fontsReady]);
  useEffect(() => {
    if (tab !== 'type') return;
    const c = ref.current; if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    const text = kind === 'initials' && name.trim() && !name.includes('.') && name.trim().split(/\s+/).length > 1 ? name.trim().split(/\s+/).map((w) => w[0].toUpperCase()).join('') : name;
    ctx.fillStyle = ink; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const family = `"${SIGNATURE_FONTS[font].family}", "Snell Roundhand", "Segoe Script", cursive`;
    let size = 130;
    do { ctx.font = `${size}px ${family}`; size -= 6; } while (ctx.measureText(text).width > c.width - 60 && size > 20);
    ctx.fillText(text, c.width / 2, c.height / 2);
    setEmpty(!text.trim());
  }, [tab, name, font, ink, kind, fontsReady]);
  useEffect(() => {
    if (tab !== 'upload' || !picture.current || !ref.current) return;
    void inkFromPicture(picture.current, ink, ref.current).then((ok) => { setEmpty(!ok); setNote(ok ? '' : 'No ink was found in this picture. Use a photo of dark ink on light paper.'); });
  }, [tab, ink]);

  const at = (e: { clientX: number; clientY: number; pressure?: number; pointerType?: string }): Pt => {
    const c = ref.current!; const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height, p: e.pointerType === 'pen' && e.pressure ? e.pressure : 0.5 };
  };
  const drawSeg = (seg: ReturnType<typeof smoothStroke>[number] | undefined) => {
    if (!seg) return;
    const ctx = ref.current!.getContext('2d')!;
    ctx.strokeStyle = ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = seg.width;
    ctx.beginPath(); ctx.moveTo(seg.from.x, seg.from.y); ctx.quadraticCurveTo(seg.ctrl.x, seg.ctrl.y, seg.to.x, seg.to.y); ctx.stroke();
  };
  const paint = (pts: Pt[]) => {
    if (pts.length === 1) { const ctx = ref.current!.getContext('2d')!; ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, 3, 0, Math.PI * 2); ctx.fill(); return; }
    // The last segment still moves with the next point, so the one before it is drawn: it is final.
    const segs = smoothStroke(pts, 6);
    drawSeg(segs[segs.length - 2]);
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tab !== 'draw') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stroke.current = [at(e)];
    paint(stroke.current);
    setEmpty(false);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = stroke.current;
    if (!s) return;
    const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const p = at(ev);
      const last = s[s.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) < 1.5) continue;
      s.push(p);
      paint(s);
    }
  };
  const up = () => {
    const s = stroke.current;
    stroke.current = null;
    if (s && s.length > 1) { const segs = smoothStroke(s, 6); drawSeg(segs[segs.length - 1]); }
  };
  const use = () => { const s = ref.current && trimCanvas(ref.current, kind); if (s) onUse(s, keep); };

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-[600px] rounded-xl border border-line bg-panel shadow-pop" onKeyDown={(e) => e.stopPropagation()}>
        <div className="flex h-10 items-center gap-2 border-b border-line px-3">
          <Segmented value={kind} onChange={(k) => setKind(k)} items={[{ value: 'signature', label: 'Signature' }, { value: 'initials', label: 'Initials' }]} />
          <Segmented value={tab} onChange={(t) => { setTab(t); clear(); setNote(''); if (t === 'upload') { picture.current = null; upRef.current?.click(); } }} className="ml-auto"
            items={[{ value: 'draw', label: 'Draw' }, { value: 'type', label: 'Type' }, { value: 'upload', label: 'Picture' }]} />
          <IconButton label="Close" icon="X" onClick={onClose} />
        </div>
        <input ref={upRef} type="file" hidden accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f || !ref.current) return; picture.current = f; void inkFromPicture(f, ink, ref.current).then((ok) => { setEmpty(!ok); setNote(ok ? '' : 'No ink was found in this picture. Use a photo of dark ink on light paper.'); }); }} />
        <div className="space-y-2 p-3">
          {tab === 'type' && (
            <div className="flex flex-wrap gap-2">
              <TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'initials' ? 'Your initials or full name' : 'Type your name'} className="min-w-[180px] flex-1" />
              <Segmented value={String(font)} onChange={(v) => setFont(Number(v))} items={SIGNATURE_FONTS.map((f, i) => ({ value: String(i), label: f.label }))} />
            </div>
          )}
          {tab === 'upload' && <div className="flex items-center gap-2 text-2xs text-fg-subtle"><Button onClick={() => upRef.current?.click()}>Choose picture</Button>A photo or scan of your signature on white paper. The paper becomes transparent.</div>}
          <div className="checker overflow-hidden rounded-lg border border-line">
            <canvas ref={ref} width={W} height={H} className={cn('block w-full touch-none bg-white/90', tab === 'draw' && 'cursor-crosshair')} style={{ aspectRatio: `${W} / ${H}` }}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label={tab === 'draw' ? 'Signature drawing area' : 'Signature preview'} />
          </div>
          {note && <div className="text-2xs text-warn">{note}</div>}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-fg-muted">Ink</span>
            {INKS.map((c) => (
              <button key={c} type="button" aria-label={`Ink ${c}`} onClick={() => { setInk(c); if (tab === 'draw') clear(); }} className={cn('h-5 w-5 rounded-full border', ink === c ? 'ring-2 ring-accent' : 'border-line-strong')} style={{ background: c }} />))}
            <label className="ml-2 flex items-center gap-1 text-2xs text-fg-muted" title="Keep your signatures and initials in this browser for next time. Turn off to delete the ones kept.">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />Remember on this device
            </label>
            <div className="ml-auto flex gap-2">
              {tab === 'draw' && <Button variant="ghost" onClick={clear}>Clear</Button>}
              <Button variant="primary" disabled={empty} onClick={use}>{kind === 'initials' ? 'Use initials' : 'Use signature'}</Button>
            </div>
          </div>
          <div className="text-2xs text-fg-subtle">{tab === 'draw' ? 'Sign with a mouse, trackpad, finger or pen. A pen draws thicker when pressed harder.' : tab === 'type' ? 'Your name is drawn in a handwriting font and placed as a picture.' : 'Works best with dark ink, even light and the signature filling the photo.'}</div>
        </div>
      </div>
    </div>
  );
}
