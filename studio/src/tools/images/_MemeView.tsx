import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, Segmented, Select } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, isRec, oneOf, pickOpts, ReopenNote, str, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, copyBlob, download, formatBytes } from '~/lib/util';
import { canvasBlob, loadBitmap, makeCanvas } from '~/tools/_shared/image';
import { rename } from '~/tools/_shared/files';
import { loadWebFont } from '~/tools/_shared/webFonts';
import { BLANKS, MEME_FONTS, canvasMeasure, classicTexts, drawMeme, hitText, memeSize, memeText, newMeme, type Meme, type MemeStyle, type MemeText } from './_meme';
import { ColorInput, Group, Row, Slider, Toggle } from './_ViewBits';

interface Source { pic: CanvasImageSource; w: number; h: number; name: string; blank?: string; gif?: { frames: Uint8ClampedArray[]; delays: number[] } }
const MAX_SIDE = 2000;
const isGif = (f: File) => f.type === 'image/gif' || /\.gif$/i.test(f.name);

function savedMeme(v: unknown, d: Meme): Meme {
  if (!isRec(v)) return d;
  const m = pickOpts(d, v, { style: ['classic', 'caption'] });
  return { ...m, texts: Array.isArray(v.texts) ? v.texts.filter(isRec).slice(0, 40).map((t) => pickOpts(memeText(), t, { align: ['left', 'center', 'right'] })) : d.texts };
}

export default function MemeView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [src, setSrc] = useState<Source | null>(null);
  const [meme, setMeme] = useState<Meme>(() => savedMeme(s0?.meme, newMeme(entry === 'caption-meme' ? 'caption' : 'classic')));
  const [sel, setSel] = useState<string | null>(null);
  const [format, setFormat] = useState<'png' | 'jpg' | 'gif'>(() => oneOf(s0?.format, ['png', 'jpg', 'gif'] as const, 'jpg'));
  const [reopen, setReopen] = useState(() => (s0?.blank ? [] : fileNames(s0?.picture)));
  useScreenState(tabId, { meme, format, ...(src?.blank ? { blank: src.blank } : src ? { picture: src.name } : reopen.length ? { picture: reopen[0] } : {}) });
  const [busy, setBusy] = useState(false);
  const [fontTick, setFontTick] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null), canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: string; x: number; y: number; t: MemeText } | null>(null);
  const top = useRef(0);

  const usesAnton = meme.texts.some((t) => t.font === 'anton');
  useEffect(() => { if (usesAnton) loadWebFont('anton').then((ok) => ok && setFontTick((n) => n + 1)); }, [usesAnton]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !src) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const s = memeSize(canvasMeasure(ctx), meme, src.w, src.h);
    if (c.width !== s.w) c.width = s.w;
    if (c.height !== s.h) c.height = s.h;
    top.current = s.top;
    drawMeme(ctx, src.pic, src.w, src.h, meme, sel);
  }, [src, meme, sel, fontTick]);

  const load = async (f?: File) => {
    if (!f) return;
    try {
      if (isGif(f)) {
        const { gifScreens } = await import('./gif');
        const g = await gifScreens(f);
        if (g.frames.length > 1) {
          const first = makeCanvas(g.width, g.height);
          first.ctx.putImageData(new ImageData(g.frames[0] as unknown as Uint8ClampedArray<ArrayBuffer>, g.width, g.height), 0, 0);
          setSrc({ pic: first.canvas, w: g.width, h: g.height, name: f.name, gif: { frames: g.frames, delays: g.delays } }); setReopen([]);
          setFormat('gif');
          return;
        }
      }
      const bmp = await loadBitmap(f), k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      setSrc({ pic: bmp, w: Math.round(bmp.width * k), h: Math.round(bmp.height * k), name: f.name }); setReopen([]);
      if (format === 'gif') setFormat('jpg');
    } catch (e) { toast.error((e as Error).message); }
  };
  const useBlank = (id: string, keepTexts = false) => {
    const b = BLANKS.find((x) => x.id === id);
    if (!b) return;
    const { canvas, ctx } = makeCanvas(b.w, b.h);
    b.draw(ctx, b.w, b.h);
    setSrc({ pic: canvas, w: b.w, h: b.h, name: `${b.id}.png`, blank: b.id });
    if (!keepTexts) setMeme((m) => ({ ...m, style: b.style, texts: b.texts() }));
    setSel(null); setReopen([]);
    if (format === 'gif') setFormat('jpg');
  };
  // A meme saved on a blank layout comes back whole; one saved on a picture of the person's own waits for it.
  useEffect(() => { const b = str(s0?.blank, '', 40); try { if (b) useBlank(b, true); } catch { /* no canvas here */ } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), c = e.currentTarget;
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx || !src) return;
    const p = point(e), id = hitText(canvasMeasure(ctx), meme, src.w, src.h, top.current, p.x, p.y);
    setSel(id);
    if (!id) return;
    drag.current = { id, ...p, t: meme.texts.find((t) => t.id === id)! };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = drag.current;
    if (!g || !src) return;
    const p = point(e);
    patch(g.id, { x: Math.round((g.t.x + ((p.x - g.x) / src.w) * 100) * 10) / 10, y: Math.round((g.t.y + ((p.y - g.y) / src.h) * 100) * 10) / 10 });
  };
  const patch = (id: string, p: Partial<MemeText>) => setMeme((m) => ({ ...m, texts: m.texts.map((t) => (t.id === id ? { ...t, ...p } : t)) }));
  const setStyle = (style: MemeStyle) => setMeme((m) => ({ ...m, style, texts: style === 'classic' && !m.texts.length ? classicTexts() : style === 'caption' && m.style === 'classic' ? m.texts.filter((t) => t.text !== 'Top text' && t.text !== 'Bottom text') : m.texts }));
  const add = () => { const t = memeText({ y: 50 }); setMeme((m) => ({ ...m, texts: [...m.texts, t] })); setSel(t.id); };

  const exportBlob = async (): Promise<Blob> => {
    if (!src) throw new Error('Choose a picture first.');
    if (usesAnton) await loadWebFont('anton');
    const probe = makeCanvas(1, 1), s = memeSize(canvasMeasure(probe.ctx), meme, src.w, src.h);
    const { canvas, ctx } = makeCanvas(s.w, s.h);
    if (format !== 'gif' || !src.gif) {
      drawMeme(ctx, src.pic, src.w, src.h, meme);
      if (format === 'gif') { const { gifBlob } = await import('./_encode'); return gifBlob(canvas); }
      return canvasBlob(canvas, format, 0.92);
    }
    // Animated GIF in, animated GIF out: the text is drawn on every frame.
    // @ts-ignore gifenc ships no type declarations
    const { GIFEncoder, quantize, applyPalette } = (await import('gifenc')) as any;
    const gif = GIFEncoder(), frame = makeCanvas(src.w, src.h);
    for (let i = 0; i < src.gif.frames.length; i++) {
      frame.ctx.putImageData(new ImageData(src.gif.frames[i] as unknown as Uint8ClampedArray<ArrayBuffer>, src.w, src.h), 0, 0);
      ctx.clearRect(0, 0, s.w, s.h);
      drawMeme(ctx, frame.canvas, src.w, src.h, meme);
      const d = ctx.getImageData(0, 0, s.w, s.h).data;
      for (let k = 3; k < d.length; k += 4) d[k] = d[k] < 128 ? 0 : 255;
      let clear = false;
      for (let k = 3; k < d.length; k += 4) if (!d[k]) { clear = true; break; }
      const fmt = clear ? 'rgba4444' : 'rgb565', palette = quantize(d, 256, { format: fmt, oneBitAlpha: true }), index = applyPalette(d, palette, fmt);
      const ti = clear ? palette.findIndex((p: number[]) => p[3] === 0) : -1;
      gif.writeFrame(index, s.w, s.h, { palette, delay: Math.max(20, src.gif.delays[i] || 100), transparent: ti >= 0, transparentIndex: Math.max(0, ti), dispose: ti >= 0 ? 2 : 1, repeat: i === 0 ? 0 : undefined });
      if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
    }
    gif.finish();
    return new Blob([gif.bytes() as BlobPart], { type: 'image/gif' });
  };
  const save = async (copy = false) => {
    setBusy(true);
    try {
      if (copy) { const { canvas, ctx } = makeCanvas(canvasRef.current!.width, canvasRef.current!.height); drawMeme(ctx, src!.pic, src!.w, src!.h, meme); await copyBlob(await canvasBlob(canvas, 'png')); return; }
      const blob = await exportBlob();
      download(blob, rename(src!.name, '-meme', format));
      toast.success(`Saved ${format.toUpperCase()} (${formatBytes(blob.size)})`);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };

  const t = meme.texts.find((x) => x.id === sel) ?? null;
  return (
    <div className="flex h-full min-h-0">
      <aside className="w-[300px] shrink-0 overflow-y-auto border-r border-line scroll-thin">
        <Group title="Picture">
          <input ref={fileRef} type="file" accept="image/*" className="hidden" aria-label="Meme picture" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ''; }} />
          <Button variant="primary" className="w-full justify-center" onClick={() => fileRef.current?.click()}><Icon name="ImagePlus" size={13} />{src ? 'Change picture' : 'Upload a picture or GIF'}</Button>
          <div className="eyebrow pt-1">Or start from a blank layout</div>
          <div className="grid grid-cols-2 gap-1.5">
            {BLANKS.map((b) => <Button key={b.id} className="justify-center text-2xs" onClick={() => useBlank(b.id)}>{b.name}</Button>)}
          </div>
          {src?.gif && <p className="text-2xs text-fg-subtle">Animated GIF, {src.gif.frames.length} frames. Save as GIF to keep the animation.</p>}
        </Group>
        <Group title="Style">
          <Segmented value={meme.style} onChange={setStyle} className="w-full [&>button]:flex-1" items={[{ value: 'classic', label: 'Text on the picture' }, { value: 'caption', label: 'Caption above' }]} />
          {meme.style === 'caption' && <>
            <textarea value={meme.caption} rows={3} aria-label="Caption" onChange={(e) => setMeme((m) => ({ ...m, caption: e.target.value }))}
              className="w-full resize-y rounded-md border border-line bg-raised px-2 py-1.5 text-xs text-fg outline-none focus:border-accent/60" />
            <Slider label="Caption size" value={meme.captionSize} onChange={(v) => setMeme((m) => ({ ...m, captionSize: v }))} min={2} max={12} step={0.5} unit="%" />
          </>}
          {meme.style === 'classic' && <Button className="w-full" onClick={() => { const c = classicTexts(); setMeme((m) => ({ ...m, texts: c })); setSel(c[0].id); }}><Icon name="RotateCcw" size={13} />Top and bottom text</Button>}
        </Group>
        <Group title="Text boxes" right={<button type="button" className="text-2xs text-fg-muted hover:text-fg" onClick={add}>Add</button>}>
          {!meme.texts.length && <p className="text-2xs text-fg-subtle">No text on the picture. Press Add.</p>}
          {meme.texts.map((x) => (
            <div key={x.id} className={cn('flex items-center gap-1 rounded-md px-1.5 py-1', x.id === sel ? 'bg-accent/10' : 'hover:bg-raised')}>
              <button type="button" className="min-w-0 flex-1 truncate text-left text-xs" onClick={() => setSel(x.id)}>{x.text || 'Empty text'}</button>
              <button type="button" aria-label="Delete text box" className="rounded p-0.5 text-fg-subtle hover:text-fg" onClick={() => { setMeme((m) => ({ ...m, texts: m.texts.filter((y) => y.id !== x.id) })); if (sel === x.id) setSel(null); }}><Icon name="Trash2" size={12} /></button>
            </div>
          ))}
          {t && <>
            <textarea value={t.text} rows={2} aria-label="Text" onChange={(e) => patch(t.id, { text: e.target.value })} className="w-full resize-y rounded-md border border-line bg-raised px-2 py-1.5 text-xs text-fg outline-none focus:border-accent/60" />
            <Row label="Font"><Select value={t.font} onChange={(v) => patch(t.id, { font: v })} choices={Object.entries(MEME_FONTS).map(([value, f]) => ({ value, label: f.label }))} /></Row>
            <Slider label="Size" value={t.size} onChange={(v) => patch(t.id, { size: v })} min={2} max={25} step={0.5} unit="%" />
            <Slider label="Box width" value={t.width} onChange={(v) => patch(t.id, { width: v })} min={10} max={100} unit="%" />
            <Row label="Colour"><div className="flex justify-end"><ColorInput label="Text colour" value={t.color} onChange={(v) => patch(t.id, { color: v })} /></div></Row>
            <Slider label="Outline" value={t.outline} onChange={(v) => patch(t.id, { outline: v })} min={0} max={25} unit="%" />
            {t.outline > 0 && <Row label="Outline colour"><div className="flex justify-end"><ColorInput label="Outline colour" value={t.outlineColor} onChange={(v) => patch(t.id, { outlineColor: v })} /></div></Row>}
            <Toggle label="Shadow" checked={t.shadow} onChange={(v) => patch(t.id, { shadow: v })} />
            <Toggle label="Capitals" checked={t.upper} onChange={(v) => patch(t.id, { upper: v })} />
            <Row label="Align"><Segmented value={t.align} onChange={(v) => patch(t.id, { align: v })} items={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} /></Row>
          </>}
          <p className="text-2xs leading-4 text-fg-subtle">Drag text on the preview to move it. Long lines shrink to fit their box.</p>
        </Group>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Meme" right={<>
          <Segmented value={format} onChange={setFormat} items={[{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }, { value: 'gif', label: 'GIF' }]} />
          <Button onClick={() => save(true)} disabled={busy || !src} className="ml-1.5" aria-label="Copy"><Icon name="Copy" size={13} /></Button>
          <Button variant="primary" onClick={() => save()} disabled={busy || !src} className="ml-1"><Icon name="Download" size={13} />{busy ? 'Saving' : 'Download'}</Button>
        </>}>
          {src && <Badge>{src.w} × {src.h + (canvasRef.current ? canvasRef.current.height - src.h : 0)}</Badge>}
        </PaneHead>
        <div className="checker relative min-h-0 flex-1" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); load([...e.dataTransfer.files].find((f) => f.type.startsWith('image/'))); }}>
          {!src ? (
            <Empty icon="Smile" title="Upload a picture or a GIF" hint="Or start from a blank layout on the left. Your own picture never leaves this device.">
              <ReopenNote names={reopen} />
              <Button variant="primary" onClick={() => fileRef.current?.click()} className="mt-1"><Icon name="ImagePlus" size={13} />Upload</Button>
            </Empty>
          ) : (
            <div className="absolute inset-4 flex items-center justify-center">
              <canvas ref={canvasRef} aria-label="Meme preview. Drag text to move it." onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
                className="max-h-full max-w-full touch-none shadow-lg" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
