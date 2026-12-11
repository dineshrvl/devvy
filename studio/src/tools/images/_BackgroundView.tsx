import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Icon, IconButton, Segmented, Select } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { copyBlob, download, formatBytes } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { canvasBlob, makeCanvas } from '~/tools/_shared/image';
import { retryBackend, serverModels, serverRemoveBackground, type ModelInfo } from './_backend';
import { bitmapOf, canvasOf, resizeHQ } from './_canvas';
import { alphaBounds, floodRemove, gaussianBlur } from './_pixels';
import { BeforeAfter, ColorInput, Group, ImageDrop, pickImage, Row, Slider, Toggle, useObjectUrl } from './_ViewBits';

type Method = 'auto' | 'color';
type Backdrop = 'transparent' | 'color' | 'blur' | 'image';
interface Cut { canvas: HTMLCanvasElement; method: Method; model?: string; ms?: number; share?: number; fetched?: boolean }
const FALLBACK_MODELS: ModelInfo[] = [{ id: 'isnet-general-use', label: 'General (IS-Net)', about: '', download_mb: 170, downloaded: false, loaded: false, loading: false }];

/** Put the chosen backdrop behind a cutout. `original` is needed for the blurred backdrop. */
export function compose(cut: HTMLCanvasElement, original: HTMLCanvasElement, o: { backdrop: Backdrop; color: string; blur: number; image: ImageBitmap | null; trim: boolean }): HTMLCanvasElement {
  const W = cut.width, H = cut.height, { canvas, ctx } = makeCanvas(W, H);
  if (o.backdrop === 'color') { ctx.fillStyle = o.color; ctx.fillRect(0, 0, W, H); }
  else if (o.backdrop === 'blur') {
    // Blur a reduced copy and scale it back up: the same look as blurring at full size, in a fraction of the time.
    const k = Math.min(1, 720 / Math.max(W, H)), small = resizeHQ(original, W * k, H * k), sc = small.getContext('2d', { willReadFrequently: true })!;
    const img = sc.getImageData(0, 0, small.width, small.height);
    gaussianBlur(img.data, small.width, small.height, Math.max(0.5, (o.blur * Math.max(small.width, small.height)) / 1000));
    sc.putImageData(img, 0, 0);
    ctx.drawImage(small, 0, 0, W, H);
  } else if (o.backdrop === 'image' && o.image) {
    const k = Math.max(W / o.image.width, H / o.image.height), w = o.image.width * k, h = o.image.height * k;
    ctx.drawImage(o.image, (W - w) / 2, (H - h) / 2, w, h);
  }
  ctx.drawImage(cut, 0, 0);
  if (!o.trim || o.backdrop !== 'transparent') return canvas;
  const b = alphaBounds(ctx.getImageData(0, 0, W, H).data, W, H);
  if (!b) return canvas;
  const t = makeCanvas(b.w, b.h); t.ctx.drawImage(canvas, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  return t.canvas;
}

const OPTS0 = { method: 'auto' as Method, model: 'isnet-general-use', matting: false, fg: 240, bg: 10, erode: 10, clean: false, tolerance: 28, feather: 1, backdrop: 'transparent' as Backdrop, color: '#ffffff', blur: 14, trim: false, format: 'png', view: 'slider' as 'slider' | 'side' };

export default function BackgroundView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [o0] = useState(() => pickOpts(OPTS0, s0?.opts, { method: ['auto', 'color'], backdrop: ['transparent', 'color', 'blur', 'image'], view: ['slider', 'side'], format: ['png', 'webp', 'jpg'] }));
  const [reopen, setReopen] = useState(() => fileNames(s0?.file));
  const [file, setFile] = useState<File | null>(null);
  const [original, setOriginal] = useState<HTMLCanvasElement | null>(null);
  const [shown, setShown] = useState<Blob | null>(null);
  const [method, setMethod] = useState<Method>(o0.method);
  const [up, setUp] = useState<boolean | null>(null);
  const [models, setModels] = useState<ModelInfo[]>(FALLBACK_MODELS);
  const [model, setModel] = useState(o0.model);
  const [matting, setMatting] = useState(o0.matting);
  const [fg, setFg] = useState(o0.fg), [bg, setBg] = useState(o0.bg), [erode, setErode] = useState(o0.erode);
  const [clean, setClean] = useState(o0.clean);
  const [tolerance, setTolerance] = useState(o0.tolerance), [feather, setFeather] = useState(o0.feather);
  const [backdrop, setBackdrop] = useState<Backdrop>(o0.backdrop);
  const [color, setColor] = useState(o0.color), [blur, setBlur] = useState(o0.blur), [trim, setTrim] = useState(o0.trim);
  const [bgImage, setBgImage] = useState<{ bmp: ImageBitmap; name: string } | null>(null);
  const [cut, setCut] = useState<Cut | null>(null);
  const [result, setResult] = useState<Blob | null>(null);
  const [busy, setBusy] = useState<{ since: number; downloading: boolean } | null>(null);
  const [progress, setProgress] = useState(0), [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [format, setFormat] = useState(o0.format);
  const [view, setView] = useState<'slider' | 'side'>(o0.view);
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);
  useScreenState(tabId, { opts: { method, model, matting, fg, bg, erode, clean, tolerance, feather, backdrop, color, blur, trim, format, view }, file: file?.name ?? reopen[0] });

  const refreshModels = async () => { const m = await serverModels().catch(() => null); setUp(!!m); if (m) setModels(m.models); return m; };
  useEffect(() => { refreshModels(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const effective: Method = method === 'auto' && up === false ? 'color' : method;
  const info = models.find((m) => m.id === model) ?? models[0];

  const load = async (f: File) => {
    try {
      const { canvas } = await canvasOf(f);
      setFile(f); setOriginal(canvas); setCut(null); setResult(null); setError(''); setReopen([]);
      setShown(/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(f.type) ? f : await canvasBlob(canvas, 'png'));
    } catch (e) { toast.error((e as Error).message); }
  };

  // Step 1: the cutout. Automatic asks the backend; the colour method works on the pixels here.
  useEffect(() => {
    if (!file || !original || up === null) return;
    const my = ++seq.current, ac = new AbortController();
    const t = setTimeout(async () => {
      setError('');
      if (effective === 'color') {
        try {
          const c = makeCanvas(original.width, original.height); c.ctx.drawImage(original, 0, 0);
          const img = c.ctx.getImageData(0, 0, c.canvas.width, c.canvas.height), r = floodRemove(img.data, c.canvas.width, c.canvas.height, tolerance, feather);
          if (r.removed === 0) throw new Error('No background was found at the edges. Raise the tolerance, or check that the corners show the background.');
          c.ctx.putImageData(img, 0, 0);
          if (my === seq.current) setCut({ canvas: c.canvas, method: 'color', share: 1 - r.removed / (c.canvas.width * c.canvas.height) });
        } catch (e) { if (my === seq.current) { setError((e as Error).message); setCut(null); } }
        return;
      }
      const needsDownload = !(models.find((m) => m.id === model)?.downloaded ?? true);
      setBusy({ since: Date.now(), downloading: needsDownload }); setProgress(0); setElapsed(0);
      try {
        const r = await serverRemoveBackground(file, { model, alpha_matting: matting, foreground_threshold: fg, background_threshold: bg, erode_size: erode, clean_mask: clean, background: 'transparent' }, ac.signal);
        if (my !== seq.current) return;
        if (!r) { setUp(false); return; }
        const bmp = await createImageBitmap(r.blob), c = makeCanvas(bmp.width, bmp.height);
        c.ctx.drawImage(bmp, 0, 0);
        setCut({ canvas: c.canvas, method: 'auto', model: r.info.model, ms: r.info.ms, share: r.info.subject_share, fetched: r.info.model_downloaded_now });
        if (r.info.model_downloaded_now) refreshModels();
      } catch (e) { if (my === seq.current && (e as Error).name !== 'AbortError') { setError((e as Error).message); setCut(null); } }
      finally { if (my === seq.current) setBusy(null); }
    }, effective === 'color' ? 120 : 350);
    return () => { clearTimeout(t); ac.abort(); };
  }, [file, original, effective, up, model, matting, fg, bg, erode, clean, tolerance, feather, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // While a request is out: count the seconds and, on first use of a model, follow the download.
  useEffect(() => {
    if (!busy) return;
    const tick = setInterval(async () => {
      setElapsed(Math.round((Date.now() - busy.since) / 1000));
      if (!busy.downloading) return;
      const m = await serverModels().catch(() => null), cur = m?.models.find((x) => x.id === model);
      if (cur) setProgress(cur.downloaded ? 1 : Math.min(0.99, (cur.downloaded_bytes ?? 0) / (cur.download_mb * 1048576)));
    }, 1000);
    return () => clearInterval(tick);
  }, [busy, model]);

  // Step 2: the backdrop, composed here so changing it is instant and never re-runs the model.
  useEffect(() => {
    if (!cut || !original) { setResult(null); return; }
    let stale = false;
    const id = requestAnimationFrame(async () => {
      const out = compose(cut.canvas, original, { backdrop, color, blur, image: bgImage?.bmp ?? null, trim });
      const type = backdrop === 'transparent' && format === 'jpg' ? 'png' : format;
      const blob = await canvasBlob(out, type, 0.92).catch(() => null);
      if (!stale && blob) setResult(blob);
    });
    return () => { stale = true; cancelAnimationFrame(id); };
  }, [cut, original, backdrop, color, blur, bgImage, trim, format]);

  const beforeUrl = useObjectUrl(shown), afterUrl = useObjectUrl(result);
  const ext = result?.type === 'image/jpeg' ? 'jpg' : result?.type === 'image/webp' ? 'webp' : 'png';
  const pickBg = () => pickImage(async (f) => { try { setBgImage({ bmp: await bitmapOf(f), name: f.name }); setBackdrop('image'); } catch (e) { toast.error((e as Error).message); } });
  const retry = async () => { retryBackend(); setUp(null); await refreshModels(); setAttempt((n) => n + 1); };

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Result" right={<IconButton label="Open another image" icon="ImagePlus" onClick={() => pickImage(load)} />}>
          <Segmented value={view} onChange={setView} items={[{ value: 'slider', label: 'Slider' }, { value: 'side', label: 'Side by side' }]} />
          {file && <span className="truncate font-mono text-2xs text-fg-subtle">{file.name}{original ? ` · ${original.width} x ${original.height} px` : ''}</span>}
        </PaneHead>
        {!file && <ReopenNote names={reopen} className="m-2" />}
        <ImageDrop onFile={load} has={!!file} className="flex-1" title="Drop a photo to remove its background" hint="People, products, animals, objects. Click to choose, or paste from the clipboard.">
          <div className="relative h-full">
            {beforeUrl && afterUrl && original && !trim ? <BeforeAfter before={beforeUrl} after={afterUrl} w={original.width} h={original.height} mode={view} labels={['Original', 'Background removed']} />
              : <div className="checker flex h-full items-center justify-center p-4">{(afterUrl || beforeUrl) && <img src={afterUrl || beforeUrl} alt="" className="max-h-full max-w-full object-contain shadow-lg" />}</div>}
            {busy && (
              <div className="absolute inset-0 flex items-center justify-center bg-canvas/70 backdrop-blur-[1px]">
                <div className="w-80 rounded-lg border border-line bg-panel p-4 shadow-pop">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-fg"><Icon name="Loader2" size={14} className="animate-spin text-accent" />{busy.downloading ? 'Downloading the model (first use only)' : 'Finding the subject'}</div>
                  {busy.downloading ? <>
                    <p className="mt-1.5 text-xs text-fg-muted">{info.label} is about {info.download_mb} MB. The backend fetches it once and keeps it; after this, each photo takes a few seconds.</p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${Math.max(2, progress * 100)}%` }} /></div>
                    <div className="mt-1 flex justify-between font-mono text-2xs text-fg-subtle"><span>{progress >= 0.99 ? 'Starting the model' : `${Math.round(progress * info.download_mb)} of ${info.download_mb} MB`}</span><span>{elapsed} s</span></div>
                  </> : <p className="mt-1.5 text-xs text-fg-muted">{matting ? 'Running the model, then refining soft edges with alpha matting.' : 'Running the model on the backend.'} {elapsed > 0 ? `${elapsed} s` : ''}{elapsed > 15 ? ' (the first run after the backend starts is slower while the model loads)' : ''}</p>}
                </div>
              </div>
            )}
            {error && !busy && <div className="absolute inset-x-4 bottom-4 flex items-start gap-2 rounded-lg border border-danger/30 bg-panel p-3 text-xs text-fg-muted shadow-pop"><Icon name="TriangleAlert" size={14} className="mt-0.5 shrink-0 text-danger" /><span className="flex-1">{error}</span><button type="button" className="text-accent hover:underline" onClick={() => setAttempt((n) => n + 1)}>Try again</button></div>}
          </div>
        </ImageDrop>
        {cut && result && (
          <div className="flex h-8 shrink-0 items-center gap-3 border-t border-line bg-panel px-3 text-2xs text-fg-muted">
            <Badge tone={cut.method === 'auto' ? 'info' : 'muted'}>{cut.method === 'auto' ? `Model: ${cut.model}` : 'Colour method, on device'}</Badge>
            {cut.share !== undefined && <span>Subject covers {(cut.share * 100).toFixed(0)}% of the picture</span>}
            {cut.ms !== undefined && <span>{(cut.ms / 1000).toFixed(1)} s</span>}
            <span className="ml-auto font-mono">{formatBytes(result.size)}</span>
          </div>
        )}
      </div>
      <aside className="flex w-72 shrink-0 flex-col border-l border-line bg-panel">
        <PaneHead title="Settings" />
        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
          <Group title="Method">
            <Segmented className="w-full [&>button]:flex-1" value={method} onChange={setMethod} items={[{ value: 'auto', label: 'Automatic' }, { value: 'color', label: 'Plain background' }]} />
            {method === 'auto' && up === false ? (
              <div className="rounded-md border border-warn/30 bg-warn/10 px-2 py-1.5 text-2xs text-warn">The backend is not available (it is not running, or it was started before the image routes were added and needs a restart), so the on-device colour method is being used instead. It only suits plain, evenly lit backgrounds. <button type="button" className="underline" onClick={retry}>Retry the backend</button></div>
            ) : method === 'auto' ? (
              <p className="text-2xs text-fg-subtle">A segmentation model finds the subject whatever is behind it. It runs on the Devvy backend on this computer; the photo is not sent anywhere else.</p>
            ) : <p className="text-2xs text-fg-subtle">Runs on this device. It samples the corner colours and removes everything connected to the edges that looks like them. Not for busy or gradient backgrounds.</p>}
          </Group>
          {effective === 'auto' ? <>
            <Group title="Model">
              <Select value={model} onChange={setModel} choices={models.map((m) => ({ value: m.id, label: `${m.label}${m.downloaded ? '' : ` · ${m.download_mb} MB download`}` }))} />
              <p className="text-2xs text-fg-subtle">{info.about} {info.downloaded ? 'Ready on this computer.' : `Not downloaded yet: the first use fetches about ${info.download_mb} MB and can take a few minutes.`}</p>
            </Group>
            <Group title="Edges">
              <Toggle label="Alpha matting" checked={matting} onChange={setMatting} hint="Refines hair, fur and other soft edges. Slower. Worked out at up to 1024 px and scaled to the photo." />
              {matting && <>
                <Slider label="Surely subject above" value={fg} min={150} max={255} reset={240} onChange={setFg} />
                <Slider label="Surely background below" value={bg} min={0} max={100} reset={10} onChange={setBg} />
                <Slider label="Uncertain band width" value={erode} min={0} max={40} unit=" px" reset={10} onChange={setErode} />
              </>}
              <Toggle label="Clean up the mask" checked={clean} onChange={setClean} hint="Removes small specks and smooths the outline." />
            </Group>
          </> : (
            <Group title="Colour method">
              <Slider label="Tolerance" value={tolerance} min={1} max={150} reset={28} onChange={setTolerance} />
              <Slider label="Edge feather" value={feather} min={0} max={10} step={0.5} unit=" px" reset={1} onChange={setFeather} />
              <p className="text-2xs text-fg-subtle">Raise the tolerance until the background is gone; lower it if the subject is eaten into.</p>
            </Group>
          )}
          <Group title="New background">
            <Select value={backdrop} onChange={(v) => (v === 'image' && !bgImage ? pickBg() : setBackdrop(v as Backdrop))} choices={[{ value: 'transparent', label: 'Transparent' }, { value: 'color', label: 'Solid colour' }, { value: 'blur', label: 'Blurred original' }, { value: 'image', label: 'Another image' }]} />
            {backdrop === 'color' && <Row label="Colour"><div className="flex items-center justify-end gap-1">{['#ffffff', '#000000', '#f3f4f6', '#2563eb', '#dc2626'].map((c) => <button key={c} type="button" aria-label={`Use ${c}`} onClick={() => setColor(c)} className="h-5 w-5 rounded border border-line" style={{ background: c }} />)}<ColorInput label="Background colour" value={color} onChange={setColor} /></div></Row>}
            {backdrop === 'blur' && <Slider label="Blur" value={blur} min={2} max={60} reset={14} onChange={setBlur} />}
            {backdrop === 'image' && <Button className="w-full" onClick={pickBg}><Icon name="ImagePlus" size={13} /><span className="truncate">{bgImage ? `Replace ${bgImage.name}` : 'Choose an image'}</span></Button>}
            {backdrop === 'image' && <p className="text-2xs text-fg-subtle">Scaled to cover the photo and centred.</p>}
            {backdrop === 'transparent' && <Toggle label="Trim empty edges" checked={trim} onChange={setTrim} hint="Crop to the subject." />}
          </Group>
          <Group title="Export">
            <Row label="Format"><Select value={format} onChange={setFormat} choices={[{ value: 'png', label: 'PNG' }, { value: 'webp', label: 'WebP' }, ...(backdrop === 'transparent' ? [] : [{ value: 'jpg', label: 'JPG' }])]} /></Row>
            <p className="text-2xs text-fg-subtle">PNG and WebP keep transparency. Changing the background here is instant and does not run the model again.</p>
          </Group>
        </div>
        <div className="flex gap-1.5 border-t border-line p-3">
          <Button variant="primary" className="flex-1" disabled={!result || !!busy} onClick={() => result && file && download(result, rename(file.name, '-no-bg', ext))}><Icon name="Download" size={13} />Download</Button>
          <Button className="flex-1" disabled={!result || !!busy} onClick={() => result && copyBlob(result)}><Icon name="Copy" size={13} />Copy</Button>
        </div>
      </aside>
    </div>
  );
}
