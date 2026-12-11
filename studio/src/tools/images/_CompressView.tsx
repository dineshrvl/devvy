import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Icon, IconButton, Segmented, Select } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { copyBlob, download, formatBytes } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { canvasBlob } from '~/tools/_shared/image';
import { canvasOf } from './_canvas';
import { compress, COMPRESS_DEFAULTS, keepFormat, savedLabel, savedPercent, sourceFormat, WEB_DEFAULTS, type Compressed, type CompressOpts } from './_compress';
import { fileIcc, iccInfo, type IccInfo } from './_icc';
import { BeforeAfter, ColorInput, EngineNote, Group, ImageDrop, NumberField, pickImage, Row, Slider, Toggle, useBackend, useObjectUrl } from './_ViewBits';

const FORMATS = [{ value: 'keep', label: 'Keep original' }, { value: 'jpg', label: 'JPG (MozJPEG)' }, { value: 'webp', label: 'WebP' }, { value: 'avif', label: 'AVIF' }, { value: 'jxl', label: 'JPEG XL' }, { value: 'png', label: 'PNG (OxiPNG)' }];
const EFFORTS = [{ value: 'fast', label: 'Fast' }, { value: 'balanced', label: 'Balanced' }, { value: 'small', label: 'Smallest (slow)' }];
const NAMES: Record<string, string> = { jpg: 'JPG', webp: 'WebP', avif: 'AVIF', jxl: 'JPEG XL', png: 'PNG', gif: 'GIF' };
const SHOWN_BY_BROWSER = /^image\/(png|jpeg|webp|gif|avif|bmp|svg\+xml)$/;
const KEY = 'devvy:image-compress:';

function loadOpts(entry: string): CompressOpts {
  const base = entry === 'image-optimizer' ? WEB_DEFAULTS : COMPRESS_DEFAULTS;
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY + entry) ?? '{}') }; } catch { return base; }
}

export default function CompressView({ entry, tabId }: ToolViewProps) {
  const which = entry === 'image-optimizer' ? 'image-optimizer' : 'image-compress';
  const saved0 = useScreenStart(tabId);
  const [file, setFile] = useState<File | null>(null);
  const [shown, setShown] = useState<Blob | null>(null);
  const [opt, setOpt] = useState<CompressOpts>(() => (saved0 ? pickOpts(which === 'image-optimizer' ? WEB_DEFAULTS : COMPRESS_DEFAULTS, saved0.opt) : loadOpts(which)));
  const [reopen] = useState(() => fileNames(saved0?.file));
  const [result, setResult] = useState<Compressed | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [profile, setProfile] = useState<IccInfo | null>(null);
  const [mode, setMode] = useState<'slider' | 'side'>('slider');
  const [zoom, setZoom] = useState('0');
  const backend = useBackend();
  const run = useRef(0);
  useScreenState(tabId, { opt, file: file?.name ?? (reopen[0] || undefined) });

  const set = <K extends keyof CompressOpts>(k: K, v: CompressOpts[K]) => setOpt((o) => { const n = { ...o, [k]: v }; try { localStorage.setItem(KEY + which, JSON.stringify(n)); } catch { /* storage full */ } return n; });
  const ext = file ? (opt.format === 'keep' ? keepFormat(file) : opt.format) : opt.format;
  const exact = (ext === 'webp' && opt.webpMode !== 'lossy') || ((ext === 'avif' || ext === 'jxl') && opt.lossless) || (ext === 'jpg' && opt.repack && !!file && sourceFormat(file) === 'jpg');
  const lossy = ['jpg', 'webp', 'avif', 'jxl'].includes(ext);

  const load = async (f: File) => {
    setFile(f); setResult(null); setError(''); setShown(null); setProfile(null);
    fileIcc(f).then((icc) => setProfile(iccInfo(icc))).catch(() => undefined);
    if (SHOWN_BY_BROWSER.test(f.type)) return setShown(f);
    try { const { canvas } = await canvasOf(f, { deviceOnly: opt.engine === 'device' }); setShown(await canvasBlob(canvas, 'png')); } catch (e) { setError((e as Error).message); }
  };

  useEffect(() => {
    if (!file) return;
    const my = ++run.current, ac = new AbortController();
    const t = setTimeout(async () => {
      setBusy(true); setStage('');
      try { const r = await compress(file, opt, ac.signal, (st) => { if (my === run.current) setStage(st); }); if (my === run.current) { setResult(r); setError(''); } }
      catch (e) { if (my === run.current && (e as Error).name !== 'AbortError') { setError((e as Error).message); setResult(null); } }
      finally { if (my === run.current) setBusy(false); }
    }, 220);
    return () => { clearTimeout(t); ac.abort(); };
  }, [file, opt, backend.up]);

  // A browser that cannot show the result's format (JPEG XL in most) gets a PNG of it, decoded by the app's own decoder.
  const [after, setAfter] = useState<Blob | null>(null);
  useEffect(() => {
    const blob = result?.blob ?? null;
    if (!blob || result?.ext !== 'jxl') { setAfter(blob); return; }
    let stale = false;
    setAfter(null);
    canvasOf(blob).then(({ canvas }) => canvasBlob(canvas, 'png')).then((png) => { if (!stale) setAfter(png); }).catch(() => { if (!stale) setAfter(blob); });
    return () => { stale = true; };
  }, [result]);
  const beforeUrl = useObjectUrl(shown), afterUrl = useObjectUrl(after);
  const name = file && result ? rename(file.name, result.unchanged ? '' : which === 'image-optimizer' ? '-optimized' : '-compressed', result.ext) : '';
  const saved = file && result ? savedPercent(file.size, result.blob.size) : 0;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Compare" right={<>
          <IconButton label="Open another image" icon="ImagePlus" onClick={() => pickImage(load)} />
        </>}>
          <Segmented value={mode} onChange={setMode} items={[{ value: 'slider', label: 'Slider' }, { value: 'side', label: 'Side by side' }]} />
          <Select className="w-24" value={zoom} onChange={setZoom} choices={[{ value: '0', label: 'Fit' }, { value: '1', label: '100%' }, { value: '2', label: '200%' }, { value: '4', label: '400%' }]} />
          {busy && <span className="flex items-center gap-1 text-2xs text-fg-subtle"><Icon name="Loader2" size={12} className="animate-spin" />{stage || 'Compressing'}</span>}
          {file && <span className="truncate font-mono text-2xs text-fg-subtle">{file.name}</span>}
        </PaneHead>
        {!file && <ReopenNote names={reopen} className="m-2" />}
        <ImageDrop onFile={load} has={!!file} className="flex-1" title="Drop an image to compress" hint="PNG, JPG, WebP, AVIF, JPEG XL, GIF, SVG, and TIFF or HEIC with the backend. Click to choose, or paste.">
          {error ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center"><Icon name="TriangleAlert" size={20} className="text-danger" /><p className="max-w-md text-[13px] text-fg-muted">{error}</p></div>
          ) : beforeUrl && afterUrl && result ? (
            <BeforeAfter before={beforeUrl} after={afterUrl} w={result.srcWidth || result.width} h={result.srcHeight || result.height} mode={mode} zoom={Number(zoom)}
              labels={[`Original ${formatBytes(file!.size)}`, `Result ${formatBytes(result.blob.size)}`]} />
          ) : (
            <div className="checker flex h-full items-center justify-center">{beforeUrl ? <img src={beforeUrl} alt="Original" className="max-h-full max-w-full object-contain opacity-70" /> : <Icon name="Loader2" size={18} className="animate-spin text-fg-subtle" />}</div>
          )}
        </ImageDrop>
        {file && result && (
          <div className="flex h-12 shrink-0 items-center gap-5 border-t border-line bg-panel px-4">
            <div><div className="eyebrow">Original</div><div className="font-mono text-xs text-fg">{formatBytes(file.size)} <span className="text-fg-subtle">{result.srcWidth} x {result.srcHeight}</span></div></div>
            <Icon name="ArrowRight" size={14} className="text-fg-subtle" />
            <div><div className="eyebrow">Result</div><div className="font-mono text-xs text-fg">{formatBytes(result.blob.size)} <span className="text-fg-subtle">{result.width} x {result.height} {NAMES[result.ext] ?? result.ext.toUpperCase()}</span></div></div>
            <div className={`rounded-lg px-2.5 py-1 font-mono text-sm font-semibold ${saved > 0 ? 'bg-accent/10 text-accent' : 'bg-raised text-fg-muted'}`} title="Change in file size">{savedLabel(file.size, result.blob.size)}</div>
            {result.quality !== undefined && <span className="text-2xs text-fg-subtle">Quality {result.quality}%</span>}
            {result.colors !== undefined && <span className="text-2xs text-fg-subtle">{result.colors} colours</span>}
            <span className="ml-auto flex min-w-0 items-center gap-1.5" title="The encoder that wrote this result, and where it ran"><span className="truncate text-2xs text-fg-muted">{result.encoder}</span><Badge tone={result.engine.startsWith('Backend') ? 'info' : 'muted'}>{result.engine}</Badge></span>
          </div>
        )}
      </div>
      <aside className="flex w-72 shrink-0 flex-col border-l border-line bg-panel">
        <PaneHead title="Settings" right={<Button variant="ghost" onClick={() => setOpt(which === 'image-optimizer' ? WEB_DEFAULTS : COMPRESS_DEFAULTS)}>Reset</Button>} />
        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
          <Group title="Format">
            <Row label="Save as"><Select value={opt.format} onChange={(v) => set('format', v)} choices={FORMATS} /></Row>
            {file && opt.format === 'keep' && <p className="text-2xs text-fg-subtle">This file stays {ext.toUpperCase()}.</p>}
            {(ext === 'jpg') && <Row label="Behind transparency"><div className="flex justify-end"><ColorInput value={opt.bg} onChange={(v) => set('bg', v)} label="Colour that replaces transparent areas" /></div></Row>}
          </Group>
          {lossy && (
            <Group title={`${NAMES[ext]} settings`}>
              {ext === 'jpg' && file && sourceFormat(file) === 'jpg' && <Toggle label="Re-pack only (lossless)" checked={opt.repack} onChange={(v) => set('repack', v)} hint="Keeps every pixel of the JPG and only packs it tighter, typically 2 to 10% smaller. Done by the backend. Ignored when the picture is also made smaller in pixels." />}
              {ext === 'webp' && <Row label="Mode"><Select value={opt.webpMode} onChange={(v) => set('webpMode', v)} choices={[{ value: 'lossy', label: 'Lossy' }, { value: 'near', label: 'Near-lossless' }, { value: 'lossless', label: 'Lossless' }]} /></Row>}
              {(ext === 'avif' || ext === 'jxl') && <Toggle label="Lossless" checked={opt.lossless} onChange={(v) => set('lossless', v)} hint="Stores every pixel exactly. Larger than lossy, usually smaller than PNG." />}
              {ext === 'webp' && opt.webpMode === 'near' && <><Slider label="Closeness to the original" value={opt.near} onChange={(v) => set('near', v)} min={0} max={100} unit="%" reset={60} /><p className="text-2xs text-fg-subtle">Pixels are adjusted slightly so they pack better, then stored exactly. 100 changes nothing; 60 is hard to tell apart; lower is smaller.</p></>}
              {!exact && <>
                <div className={opt.targetKb > 0 ? 'pointer-events-none opacity-40' : ''}><Slider label="Quality" value={opt.quality} onChange={(v) => set('quality', v)} min={1} max={100} unit="%" reset={which === 'image-optimizer' ? 80 : 75} /></div>
                <NumberField label="Target file size" value={opt.targetKb} onChange={(v) => set('targetKb', Math.max(0, v || 0))} unit="KB" />
                <p className="text-2xs text-fg-subtle">{opt.targetKb > 0 ? 'The highest quality that fits the target is found by bisection; the quality slider is ignored.' : '0 turns the target off.'}</p>
              </>}
              {ext === 'jpg' && !exact && <>
                <Toggle label="Progressive" checked={opt.progressive} onChange={(v) => set('progressive', v)} hint="Loads blurred first, then sharpens. Usually a little smaller." />
                <Row label="Colour detail"><Select value={opt.chroma} onChange={(v) => set('chroma', v)} choices={[{ value: 'auto', label: 'Automatic' }, { value: '420', label: 'Half (4:2:0)' }, { value: '444', label: 'Full (4:4:4)' }]} /></Row>
                <p className="text-2xs text-fg-subtle">Half stores colour at half resolution, which photos hide well. Choose Full for coloured text and screenshots.</p>
                <Toggle label="Extra size search (trellis multipass)" checked={opt.trellis} onChange={(v) => set('trellis', v)} hint="Slower; typically 1 to 3% smaller at the same quality." />
              </>}
              {ext !== 'jpg' && <Row label="Effort"><Select value={opt.effort} onChange={(v) => set('effort', v as CompressOpts['effort'])} choices={EFFORTS} /></Row>}
              {ext === 'avif' && <p className="text-2xs text-fg-subtle">AVIF is the slowest encoder here. A large photo takes several seconds on Balanced and can take a minute on Smallest; changing a setting stops the run in progress.</p>}
              {ext === 'jxl' && <p className="text-2xs text-fg-subtle">JPEG XL opens in Safari and in many image programs, but not in Chrome or Firefox without a setting. The preview on the left is decoded by this app.</p>}
            </Group>
          )}
          {ext === 'png' && (
            <Group title="PNG settings">
              <Toggle label="Reduce to a colour palette" checked={opt.palette} onChange={(v) => set('palette', v)} hint="The main saving for PNG (as TinyPNG does). Off keeps every colour and only re-packs the file with OxiPNG, which changes no pixel." />
              {opt.palette && <>
                <Slider label="Colours" value={opt.colors} onChange={(v) => set('colors', v)} min={2} max={256} reset={256} />
                <Slider label="Dithering" value={opt.dither} onChange={(v) => set('dither', v)} min={0} max={100} unit="%" reset={50} />
                <p className="text-2xs text-fg-subtle">Dithering hides banding in gradients and photos; turn it down for flat graphics, where it adds noise and bytes.</p>
                <NumberField label="Target file size" value={opt.targetKb} onChange={(v) => set('targetKb', Math.max(0, v || 0))} unit="KB" />
                {opt.targetKb > 0 && <p className="text-2xs text-fg-subtle">The most colours that fit the target are used, up to the number above.</p>}
              </>}
              <Slider label="Packing effort (OxiPNG)" value={opt.pngLevel} onChange={(v) => set('pngLevel', v)} min={1} max={6} reset={2} />
              <p className="text-2xs text-fg-subtle">Lossless at every level. 2 is quick; 4 and above are slow on large images for a few percent more.</p>
            </Group>
          )}
          {profile && !profile.srgb && (
            <Group title="Colour profile">
              <p className="text-2xs text-fg-muted">This file carries the profile <span className="font-medium text-fg">{profile.name}</span>.</p>
              <Row label="On export"><Select value={opt.colour} onChange={(v) => set('colour', v as CompressOpts['colour'])} choices={[{ value: 'keep', label: 'Keep the profile' }, { value: 'srgb', label: 'Convert to sRGB' }]} /></Row>
              <p className="text-2xs text-fg-subtle">Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP). Convert to sRGB is the safe choice for the web. The conversion is done by the browser at 8 bits per channel: colours outside sRGB are clipped, and AVIF and JPEG XL results are always converted.</p>
            </Group>
          )}
          <Group title="Size and metadata">
            <NumberField label="Longest side at most" value={opt.max} onChange={(v) => set('max', Math.max(0, Math.round(v || 0)))} unit="px" />
            <p className="text-2xs text-fg-subtle">0 keeps the pixel dimensions. Images are never enlarged.</p>
            <Toggle label="Remove metadata" checked={opt.strip} onChange={(v) => set('strip', v)} hint="EXIF, GPS location, camera details. The colour profile is kept so colours do not shift." />
          </Group>
          <Group title="Encoder">
            <Row label="Use"><Select value={opt.engine} onChange={(v) => set('engine', v as CompressOpts['engine'])} choices={[{ value: 'auto', label: 'Device, backend if needed' }, { value: 'device', label: 'This device only' }]} /></Row>
            <EngineNote up={backend.up} recheck={backend.recheck}
              on="Files are encoded on this device by MozJPEG, OxiPNG, libwebp, libavif and libjxl. The backend is used only for what they cannot do: keeping animations, GIF, keeping metadata, and re-packing a JPG without loss."
              off="Files are still encoded on this device by MozJPEG, OxiPNG, libwebp, libavif and libjxl. Animated files keep only their first frame, GIF is returned unchanged, and metadata and lossless JPG re-packing are unavailable." />
            {result?.note && <p className="rounded-md border border-line bg-raised px-2 py-1.5 text-2xs text-fg-muted">{result.note}</p>}
          </Group>
        </div>
        <div className="flex gap-1.5 border-t border-line p-3">
          <Button variant="primary" className="flex-1" disabled={!result || busy} onClick={() => result && download(result.blob, name)}><Icon name="Download" size={13} />Download</Button>
          <Button className="flex-1" disabled={!result || busy} onClick={() => result && copyBlob(result.blob).catch((e) => toast.error(String(e)))}><Icon name="Copy" size={13} />Copy</Button>
        </div>
      </aside>
    </div>
  );
}
