import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Icon, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyText } from '~/lib/util';
import { loadBitmap } from '~/tools/_shared/image';
import { describeColour, eyeDropperProblem, loadRecent, maxChroma, oklchCss, pushRecent, saveRecent, sliderTrack, type Oklch, type Picked } from './_picker';

const START = '#3b82f6';

function Row({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-center gap-2 border-b border-line px-3 py-1.5 last:border-b-0">
      <span className="w-24 shrink-0 text-xs text-fg-muted">{label}</span>
      <div className="min-w-0 flex-1"><div className="truncate font-mono text-xs text-fg">{value}</div>{hint && <div className="text-2xs text-warn">{hint}</div>}</div>
      <Button variant="ghost" onClick={() => copyText(value, `${label} copied`)} aria-label={`Copy ${label}`}><Icon name="Copy" size={13} /></Button>
    </div>
  );
}
function Axis({ label, value, max, step, track, onChange, shown, note }: { label: string; value: number; max: number; step: number; track: string; onChange: (v: number) => void; shown: string; note?: string }) {
  return (
    <label className="block">
      <div className="mb-1 flex items-baseline justify-between"><span className="text-xs text-fg-muted">{label}</span><span className="font-mono text-2xs text-fg">{shown}</span></div>
      <input type="range" min={0} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ background: track }}
        className="h-3 w-full cursor-pointer appearance-none rounded-full border border-line [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-transparent [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_rgba(0,0,0,.6)]" />
      {note && <div className="mt-0.5 text-2xs text-fg-subtle">{note}</div>}
    </label>
  );
}

export default function ColourPickerView({ entry }: ToolViewProps) {
  const [input, setInput] = useState(START);
  const [typed, setTyped] = useState(START);
  const [p, setP] = useState<Picked | null>(null);
  const [error, setError] = useState('');
  const [tracks, setTracks] = useState({ l: '', c: '', h: '' });
  const [limits, setLimits] = useState({ srgb: 0, p3: 0 });
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [hover, setHover] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const noDropper = eyeDropperProblem();

  useEffect(() => {
    let live = true;
    describeColour(input).then(async (d) => {
      if (!live) return;
      setP(d); setError('');
      const [l, c, h, srgb, p3] = await Promise.all([sliderTrack(d.ok, 'l', 1), sliderTrack(d.ok, 'c', 0.4), sliderTrack({ ...d.ok, c: Math.max(d.ok.c, 0.12) }, 'h', 360, 36), maxChroma(d.ok.l, d.ok.h, 'rgb'), maxChroma(d.ok.l, d.ok.h, 'p3')]);
      if (live) { setTracks({ l, c, h }); setLimits({ srgb, p3 }); }
    }).catch((e) => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, [input]);

  const choose = useCallback((value: string, remember = true) => {
    setInput(value); setTyped(value);
    if (remember && /^#[0-9a-f]{6}$/i.test(value)) setRecent((r) => { const next = pushRecent(r, value); saveRecent(next); return next; });
  }, []);
  const setLch = (patch: Partial<Oklch>) => { if (p) { const v = oklchCss({ ...p.ok, ...patch }); setInput(v); setTyped(v); } };
  const keep = () => { if (p) { setRecent((r) => { const next = pushRecent(r, p.hex.slice(0, 7)); saveRecent(next); return next; }); toast.success('Saved to recent colours'); } };

  const pickFromScreen = async () => {
    if (noDropper) { toast.error(noDropper); return; }
    try {
      const r = await new (window as any).EyeDropper().open();
      if (r?.sRGBHex) { choose(String(r.sRGBHex).toLowerCase()); copyText(r.sRGBHex, 'Picked colour copied'); }
    } catch (e) {
      // Pressing Escape rejects with AbortError; that is not a failure.
      if ((e as Error)?.name !== 'AbortError') toast.error('The eyedropper could not start. It needs a click from you and a secure page.');
    }
  };
  useEffect(() => { if (entry === 'eyedropper' && !noDropper) toast.message('Press "Pick from screen" to start the eyedropper.'); }, [entry, noDropper]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !img) return;
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d', { willReadFrequently: true })?.drawImage(img, 0, 0, c.width, c.height);
  }, [img]);
  const pixel = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget, r = c.getBoundingClientRect(), ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return '';
    const d = ctx.getImageData(Math.min(c.width - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * c.width))), Math.min(c.height - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * c.height))), 1, 1).data;
    return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
  };
  const openImage = async (f?: File | null) => { if (!f) return; try { setImg(await loadBitmap(f)); } catch (e) { toast.error((e as Error).message); } };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); openImage(f); } };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const hex6 = p?.hex.slice(0, 7) ?? START;
  const grade = (r: number) => (r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'AA large' : 'Fail');

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[320px] shrink-0 flex-col overflow-y-auto border-r border-line scroll-thin">
        <div className="checker h-28 shrink-0 border-b border-line"><div className="h-full w-full" style={{ background: p ? (p.inSrgb ? p.oklch : p.hex) : START }} aria-label="Current colour" /></div>
        <div className="space-y-3 p-3">
          <div className="flex gap-1.5">
            <Button variant="primary" onClick={pickFromScreen} className="flex-1 justify-center" disabled={!!noDropper} title={noDropper || 'Click, then click any pixel on the screen. Escape cancels.'}><Icon name="Pipette" size={13} />Pick from screen</Button>
            <label className="relative inline-flex h-7 w-10 cursor-pointer overflow-hidden rounded-md border border-line" title="System colour dialog">
              <input type="color" value={hex6} onChange={(e) => choose(e.target.value, false)} onBlur={keep} className="absolute -inset-2 h-12 w-16 cursor-pointer" aria-label="System colour dialog" />
            </label>
          </div>
          {noDropper && <p className="text-2xs leading-4 text-fg-subtle">{noDropper}</p>}
          <div>
            <TextInput value={typed} onChange={(e) => { setTyped(e.target.value); if (e.target.value.trim()) setInput(e.target.value); }} className="font-mono" aria-label="Any CSS colour" placeholder="#3b82f6, oklch(62% 0.19 260), color(display-p3 1 0 0), teal" />
            {error && <p className="mt-1 text-2xs text-danger">{error}</p>}
          </div>
          {p && <>
            <Axis label="Lightness" value={p.ok.l} max={1} step={0.001} track={tracks.l} onChange={(l) => setLch({ l })} shown={`${(p.ok.l * 100).toFixed(1)}%`} />
            <Axis label="Chroma" value={Math.min(p.ok.c, 0.4)} max={0.4} step={0.001} track={tracks.c} onChange={(c) => setLch({ c })} shown={p.ok.c.toFixed(3)}
              note={`sRGB reaches ${limits.srgb.toFixed(3)} here, Display P3 ${limits.p3.toFixed(3)}`} />
            <Axis label="Hue" value={p.ok.h} max={360} step={0.1} track={tracks.h} onChange={(h) => setLch({ h })} shown={`${p.ok.h.toFixed(1)}°`} />
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={p.inSrgb ? 'accent' : 'warn'}>{p.inSrgb ? 'Inside sRGB' : p.gamut}</Badge>
              {!p.inSrgb && <Button onClick={() => setLch({ c: limits.srgb })}>Fit to sRGB</Button>}
              {!p.inP3 && <Button onClick={() => setLch({ c: limits.p3 })}>Fit to P3</Button>}
              <Button variant="ghost" onClick={keep}><Icon name="Bookmark" size={13} />Keep</Button>
            </div>
            {p.gamutWarning && <p className="text-2xs leading-4 text-warn">{p.gamutWarning}</p>}
          </>}
        </div>
        <div className="border-t border-line p-3">
          <div className="mb-2 flex items-center justify-between"><span className="eyebrow">Recent</span>{recent.length > 0 && <button type="button" className="text-2xs text-fg-muted hover:text-fg" onClick={() => { setRecent([]); saveRecent([]); }}>Clear</button>}</div>
          {recent.length ? <div className="flex flex-wrap gap-1">{recent.map((h) => <button key={h} type="button" title={h} aria-label={`Use ${h}`} onClick={() => choose(h, false)} className={cn('h-6 w-6 rounded border', h === hex6 ? 'border-accent ring-1 ring-accent' : 'border-line')} style={{ background: h }} />)}</div>
            : <p className="text-2xs text-fg-subtle">Colours you pick are kept here on this device.</p>}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,auto)_minmax(10rem,1fr)] lg:grid-cols-2 lg:grid-rows-1">
          <div className="flex min-h-0 flex-col border-b border-line lg:border-b-0 lg:border-r">
            <PaneHead title="Values" right={p && <Button onClick={() => copyText([p.hex, p.rgb, p.hsl, p.oklch, p.oklab, p.lab, p.lch, p.p3].join('\n'), 'All formats copied')}><Icon name="Copy" size={13} />Copy all</Button>} />
            <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
              {p && <>
                <Row label="HEX" value={p.hex} hint={p.inSrgb ? undefined : 'Nearest sRGB colour'} />
                <Row label="RGB" value={p.rgb} /><Row label="HSL" value={p.hsl} /><Row label="HWB" value={p.hwb} /><Row label="HSV" value={p.hsv} />
                <Row label="OKLCH" value={p.oklch} /><Row label="OKLAB" value={p.oklab} /><Row label="LAB" value={p.lab} /><Row label="LCH" value={p.lch} />
                <Row label="Display P3" value={p.p3} hint={p.inP3 ? undefined : 'Nearest P3 colour'} /><Row label="Rec. 2020" value={p.rec2020} hint={p.inRec2020 ? undefined : 'Nearest Rec. 2020 colour'} />
                <Row label="Linear sRGB" value={p.srgbLinear} /><Row label="XYZ D65" value={p.xyz} /><Row label="CMYK" value={p.cmyk} />
                <div className="grid grid-cols-2 gap-2 p-3">
                  {([['#ffffff', 'On white', p.onWhite], ['#000000', 'On black', p.onBlack]] as const).map(([bg, label, c]) => (
                    <div key={bg} className="overflow-hidden rounded-lg border border-line">
                      <div className="px-3 py-2 text-sm font-semibold" style={{ background: bg, color: hex6 }}>Sample text</div>
                      <div className="space-y-0.5 border-t border-line px-3 py-2 text-2xs text-fg-muted">
                        <div className="text-fg">{label}</div>
                        <div>WCAG 2: <span className="font-mono text-fg">{c.ratio.toFixed(2)}:1</span> ({grade(c.ratio)})</div>
                        <div>APCA: <span className="font-mono text-fg">Lc {c.apca.toFixed(1)}</span></div>
                      </div>
                    </div>
                  ))}
                </div>
              </>}
            </div>
          </div>
          <div className="flex min-h-0 flex-col">
            <PaneHead title="Pick from an image" right={<>
              {hover && <span className="mr-2 inline-flex items-center gap-1.5 font-mono text-2xs text-fg"><span className="h-3.5 w-3.5 rounded border border-line" style={{ background: hover }} />{hover}</span>}
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { openImage(e.target.files?.[0]); e.target.value = ''; }} />
              <Button onClick={() => fileRef.current?.click()}><Icon name="ImagePlus" size={13} />{img ? 'Replace' : 'Open image'}</Button>
            </>} />
            <div className="checker relative min-h-0 flex-1 overflow-auto scroll-thin"
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); openImage([...e.dataTransfer.files].find((x) => x.type.startsWith('image/'))); }}>
              {img ? <canvas ref={canvasRef} className="mx-auto block max-w-full cursor-crosshair" aria-label="Image to pick colours from"
                onMouseMove={(e) => setHover(pixel(e))} onMouseLeave={() => setHover('')} onClick={(e) => { const h = pixel(e); if (h) { choose(h); copyText(h, `${h} copied`); } }} />
                : <div className="flex h-full items-center justify-center p-6 text-center text-xs text-fg-subtle">Drop, paste or open a screenshot or photo, then click any pixel.<br />Works in every browser and nothing leaves the device.</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
