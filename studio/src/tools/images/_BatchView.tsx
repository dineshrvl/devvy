import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Icon, IconButton, Segmented, Select } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, isRec, numIn, oneOf, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, download, formatBytes } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { batchSummary, relativeCrop, runQueue, uniqueNames, type BatchRow, type One } from './_batch';
import { centred, reshape, type Box } from './_boxes';
import { bitmapOf, IMAGE_ACCEPT, isImageFile, resizeHQ } from './_canvas';
import { compress, COMPRESS_DEFAULTS, largerThanOriginal, processFile, savedLabel, type CompressOpts } from './_compress';
import { blobOf, parallelJobs } from './_jobs';
import { TARGETS } from './_encode';
import { parseAspect } from './_geometry';
import { OnImage } from './_OnImage';
import { FILTERS } from './_resample';
import { FITS, likeSource, PRESETS, resizeFile, type ResizeOpts } from './_resize';
import { convertFile } from './convert';
import { ColorInput, EngineNote, Group, NumberField, Row, Slider, Toggle, useBackend } from './_ViewBits';

type Op = 'compress' | 'convert' | 'resize' | 'crop' | 'rotate';
const OPS: { value: Op; label: string }[] = [{ value: 'compress', label: 'Compress' }, { value: 'convert', label: 'Convert' }, { value: 'resize', label: 'Resize' }, { value: 'crop', label: 'Crop' }, { value: 'rotate', label: 'Rotate' }];
const START: Record<string, Op> = { 'batch-compress': 'compress', 'batch-convert': 'convert', 'batch-resize': 'resize', 'batch-crop': 'crop', 'batch-rotate': 'rotate' };
const SHAPES = [{ value: 'free', label: 'Free' }, ...['1:1', '4:3', '3:2', '16:9', '3:4', '2:3', '4:5', '9:16'].map((v) => ({ value: v, label: v }))];
const EFFORTS = [{ value: 'fast', label: 'Fast' }, { value: 'balanced', label: 'Balanced' }, { value: 'small', label: 'Smallest (slow)' }];
const LOSSLESS = ['webp', 'avif', 'jxl'];

const CV0 = { target: 'webp', quality: 90, bg: '#ffffff', animation: 'keep', lossless: false, effort: 'balanced', colour: 'keep' };
const RS0: ResizeOpts & { padFill: string; padColor: string } = { unit: 'longest', longest: 1280, width: 800, height: 0, percent: 50, preset: 'fhd', fit: 'contain', filter: 'auto', noUp: true, padFill: 'color', padColor: '#ffffff' };
const fracOf = (v: unknown): Box => {
  if (!isRec(v)) return { x: 0, y: 0, w: 1, h: 1 };
  const x = numIn(v.x, 0, 1, 0), y = numIn(v.y, 0, 1, 0);
  return { x, y, w: numIn(v.w, 0.01, 1 - x, 1 - x), h: numIn(v.h, 0.01, 1 - y, 1 - y) };
};

export default function BatchView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [op, setOp] = useState<Op>(() => oneOf(s0?.op, OPS.map((o) => o.value), START[entry ?? ''] ?? 'compress'));
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [running, setRunning] = useState(false);
  const [over, setOver] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [co, setCo] = useState<CompressOpts>(() => pickOpts(COMPRESS_DEFAULTS, s0?.co));
  const [cv, setCv] = useState(() => pickOpts(CV0, s0?.cv, { target: Object.keys(TARGETS) }));
  const [rs, setRs] = useState(() => pickOpts(RS0, s0?.rs));
  const [shape, setShape] = useState(() => oneOf(s0?.shape, SHAPES.map((x) => x.value), '1:1'));
  const [frac, setFrac] = useState<Box>(() => fracOf(s0?.frac));
  const [rot, setRot] = useState(() => pickOpts({ turn: '90', flip: 'none' }, s0?.rot));
  const [quality, setQuality] = useState(() => numIn(s0?.quality, 1, 100, 92));
  const [reopen, setReopen] = useState(() => fileNames(s0?.files));
  const [pick, setPick] = useState(0);
  const [thumb, setThumb] = useState<{ canvas: HTMLCanvasElement; w: number; h: number } | null>(null);
  const abort = useRef<AbortController | null>(null), input = useRef<HTMLInputElement>(null);
  const backend = useBackend();
  useScreenState(tabId, { op, co, cv, rs, shape, frac, rot, quality, files: rows.length ? rows.map((r) => r.file.name) : reopen });

  const add = (list: FileList | File[] | null) => {
    const ok = [...(list ?? [])].filter(isImageFile);
    if (list && ok.length < [...list].length) toast.message(`${[...list].length - ok.length} file(s) skipped: not images`);
    if (ok.length) { setReopen([]); setRows((r) => [...r, ...ok.map((file) => ({ file, status: 'waiting' as const }))]); }
  };
  const reset = () => setRows((r) => r.map((x) => ({ file: x.file, status: 'waiting' as const })));
  // Results belong to the settings that made them, so changing a setting clears them.
  useEffect(() => { if (!running) reset(); }, [op, co, cv, rs, shape, frac, rot, quality]); // eslint-disable-line react-hooks/exhaustive-deps

  // Preview for the crop frame: the picked file, reduced.
  const picked = rows[Math.min(pick, rows.length - 1)]?.file;
  useEffect(() => {
    if (op !== 'crop' || !picked) { setThumb(null); return; }
    let stale = false;
    bitmapOf(picked).then((b) => { if (stale) return; const k = Math.min(1, 1400 / Math.max(b.width, b.height)); setThumb({ canvas: resizeHQ(b, b.width * k, b.height * k), w: b.width, h: b.height }); }).catch(() => !stale && setThumb(null));
    return () => { stale = true; };
  }, [op, picked]);
  const aspect = parseAspect(shape);
  const pickShape = (v: string) => {
    setShape(v);
    if (!thumb) return;
    const a = parseAspect(v), b = a ? centred(thumb.w, thumb.h, a, 1) : { x: 0, y: 0, w: thumb.w, h: thumb.h };
    setFrac({ x: b.x / thumb.w, y: b.y / thumb.h, w: b.w / thumb.w, h: b.h / thumb.h });
  };
  useEffect(() => { if (thumb && aspect) { const cur = { x: frac.x * thumb.w, y: frac.y * thumb.h, w: frac.w * thumb.w, h: frac.h * thumb.h }, b = reshape(cur, aspect, thumb.w, thumb.h); setFrac({ x: b.x / thumb.w, y: b.y / thumb.h, w: b.w / thumb.w, h: b.h / thumb.h }); } }, [thumb]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every operation decodes, draws and encodes in a worker (see _jobs.ts); the page only keeps the list up to date.
  const one: One = useMemo(() => {
    const encoded = (encoder?: string) => (encoder ? `, ${encoder}` : '');
    if (op === 'compress') return async (f, signal, onProgress) => { const c = await compress(f, co, signal, onProgress); const big = largerThanOriginal(f, c); if (big?.keep) return { blob: f, filename: f.name, note: big.note }; if (big) c.note = c.note ? `${big.note} ${c.note}` : big.note; return { blob: c.blob, filename: rename(f.name, '', c.ext), note: c.note ?? `${c.width} x ${c.height}${c.quality ? `, quality ${c.quality}%` : c.colors ? `, ${c.colors} colours` : ''}${encoded(c.encoder)}` }; };
    if (op === 'convert') return async (f, signal) => { const r = await convertFile({ opt: { ...cv, s16: true, s32: true, s48: true, s256: true }, signal }, f, cv.target); const row = (l: string) => r.rows.find((x) => x.label === l)?.value; return { blob: r.blob, filename: rename(f.name, '', TARGETS[cv.target].ext), note: row('Note') ?? row('Frames') ?? row('Encoder') ?? row('Engine') }; };
    if (op === 'resize') return async (f, signal, onProgress) => { const r = await resizeFile(f, { ...rs, quality, pad: rs.padFill === 'transparent' ? 'transparent' : rs.padColor }, signal, undefined, onProgress); return { blob: r.blob, filename: r.filename, note: r.note ?? `${r.width} x ${r.height} px${encoded(r.encoder)}` }; };
    const geo = op === 'crop' ? { crop: { frac, aspect } } : { turn: Number(rot.turn) || 0, flip: rot.flip };
    return async (f, signal, onProgress) => {
      const r = await processFile(f, { geo, out: { target: likeSource(f), quality, bg: '#ffffff' } }, { signal, onProgress });
      return { blob: blobOf(r), filename: rename(f.name, '', r.target), note: `${r.width} x ${r.height} px${encoded(r.encoder)}` };
    };
  }, [op, co, cv, rs, frac, aspect, rot, quality]);

  const start = async () => {
    if (!rows.length || running) return;
    const ac = new AbortController(); abort.current = ac;
    const files = rows.map((r) => r.file);
    setRows(files.map((file) => ({ file, status: 'waiting' })));
    setRunning(true);
    const r = await runQueue(files, one, (i, patch) => setRows((cur) => (cur[i]?.file === files[i] ? cur.map((x, k) => (k === i ? { ...x, ...patch } : x)) : cur)), ac.signal, parallelJobs());
    setRunning(false);
    if (r.stopped) toast.message(`Stopped after ${r.done} of ${files.length} files`);
    else if (r.failed) toast.error(`${r.failed} of ${files.length} files failed`); else toast.success(`${r.done} files done`);
  };
  const stop = () => abort.current?.abort();
  useEffect(() => () => abort.current?.abort(), []);

  const sum = batchSummary(rows), finished = sum.done + sum.failed;
  const zipAll = async () => {
    const done = rows.filter((r) => r.status === 'done' && r.blob);
    if (!done.length) return;
    if (done.length === 1) return download(done[0].blob!, done[0].filename!);
    setZipping(true);
    try {
      const names = uniqueNames(done.map((r) => r.filename!)), { zip } = await import('fflate'), entries: Record<string, Uint8Array> = {};
      for (let i = 0; i < done.length; i++) entries[names[i]] = new Uint8Array(await done[i].blob!.arrayBuffer());
      // Images are already compressed, so the archive only stores them; fflate packs in a worker thread.
      const bytes = await new Promise<Uint8Array>((res, rej) => zip(entries, { level: 0 }, (err, data) => (err ? rej(err) : res(data))));
      download(new Blob([bytes as BlobPart], { type: 'application/zip' }), `images-${op}.zip`);
    } catch (e) { toast.error((e as Error).message); }
    finally { setZipping(false); }
  };

  const setC = <K extends keyof CompressOpts>(k: K, v: CompressOpts[K]) => setCo((o) => ({ ...o, [k]: v }));
  const setR = (p: Partial<typeof rs>) => setRs((o) => ({ ...o, ...p }));
  const cExt = co.format, cLossy = cExt !== 'png';
  const exact = rs.unit === 'preset' || (rs.unit === 'pixels' && (rs.width ?? 0) > 0 && (rs.height ?? 0) > 0);

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col" onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (!running) add(e.dataTransfer.files); }}>
        <input ref={input} type="file" hidden multiple accept={IMAGE_ACCEPT} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        <PaneHead title="Files" right={<>
          <IconButton label="Add images" icon="Plus" disabled={running} onClick={() => input.current?.click()} />
          <IconButton label="Remove all" icon="Trash" disabled={running || !rows.length} onClick={() => setRows([])} />
        </>}>
          <Segmented value={op} onChange={(v) => !running && setOp(v)} items={OPS} />
          {rows.length > 0 && <span className="truncate text-2xs text-fg-subtle">{rows.length} files, {formatBytes(rows.reduce((n, r) => n + r.file.size, 0))}</span>}
        </PaneHead>
        {!rows.length && <ReopenNote names={reopen} className="m-2" />}
        {!rows.length ? (
          <button type="button" onClick={() => input.current?.click()} className={cn('flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center transition-colors', over ? 'bg-accent/10' : 'hover:bg-hover/40')}>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-raised text-fg-subtle"><Icon name="Images" size={18} strokeWidth={1.5} /></div>
            <div className="text-[13px] font-medium text-fg-muted">Drop images here</div>
            <div className="max-w-xs text-xs text-fg-subtle">or click to choose. Any number of files; they are processed in background workers, several at a time, while the screen stays usable.</div>
          </button>
        ) : (
          <div className={cn('flex min-h-0 flex-1', over && 'bg-accent/5')}>
            <div className="min-h-0 min-w-0 flex-1 overflow-auto scroll-thin">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-panel text-left text-2xs uppercase tracking-wide text-fg-subtle">
                  <tr className="border-b border-line"><th className="px-3 py-1.5 font-medium">File</th><th className="px-2 py-1.5 font-medium">Before</th><th className="px-2 py-1.5 font-medium">After</th><th className="px-2 py-1.5 font-medium">Change</th><th className="px-2 py-1.5 font-medium">Status</th><th className="w-16" /></tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} onClick={() => setPick(i)} className={cn('border-b border-line/60', op === 'crop' && i === Math.min(pick, rows.length - 1) && 'bg-accent/[0.06]', r.status === 'working' && 'bg-raised')}>
                      <td className="max-w-0 px-3 py-1.5"><div className="truncate text-fg" title={r.file.name}>{r.filename && r.filename !== r.file.name ? <>{r.file.name} <span className="text-fg-subtle">to</span> {r.filename}</> : r.file.name}</div></td>
                      <td className="whitespace-nowrap px-2 py-1.5 font-mono text-2xs text-fg-muted">{formatBytes(r.file.size)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 font-mono text-2xs text-fg-muted">{r.blob ? formatBytes(r.blob.size) : ''}</td>
                      <td className={cn('whitespace-nowrap px-2 py-1.5 font-mono text-2xs', r.blob && r.blob.size < r.file.size ? 'text-accent' : 'text-fg-muted')}>{r.blob ? savedLabel(r.file.size, r.blob.size) : ''}</td>
                      <td className="max-w-[220px] px-2 py-1.5 text-2xs">
                        {r.status === 'working' ? <span className="flex items-center gap-1.5 text-fg-muted"><Icon name="Loader2" size={12} className="shrink-0 animate-spin" /><span className="truncate">{r.stage ?? 'Working'}</span>{!!r.progress && <span className="ml-auto shrink-0 font-mono">{Math.round(r.progress * 100)}%</span>}</span>
                          : r.status === 'done' ? <span className="flex items-center gap-1.5 text-fg-muted"><Icon name="Check" size={12} className="shrink-0 text-accent" /><span className="truncate" title={r.note}>{r.note ?? 'Done'}</span></span>
                          : r.status === 'failed' ? <span className="flex items-center gap-1.5 text-danger"><Icon name="CircleAlert" size={12} className="shrink-0" /><span className="truncate" title={r.error}>{r.error}</span></span>
                          : <span className="text-fg-subtle">Waiting</span>}
                      </td>
                      <td className="px-1 py-0.5 text-right">
                        {r.blob && <IconButton label="Download this file" icon="Download" size={13} onClick={(e) => { e.stopPropagation(); download(r.blob!, r.filename!); }} />}
                        {!running && <IconButton label="Remove from the list" icon="X" size={13} onClick={(e) => { e.stopPropagation(); setRows((cur) => cur.filter((_, k) => k !== i)); }} />}
                      </td>
                    </tr>))}
                </tbody>
              </table>
            </div>
            {op === 'crop' && thumb && (
              <div className="flex w-[42%] min-w-[240px] shrink-0 flex-col border-l border-line">
                <div className="flex h-7 shrink-0 items-center border-b border-line px-3 text-2xs text-fg-subtle"><span className="truncate">Crop frame, shown on {picked?.name}. Click a row to preview another file.</span></div>
                <div className="min-h-0 flex-1">
                  <OnImage source={thumb.canvas} version={0} width={thumb.w} height={thumb.h} selected="crop" onSelect={() => undefined} dim thirds createAspect={aspect}
                    boxes={[{ id: 'crop', x: frac.x * thumb.w, y: frac.y * thumb.h, w: frac.w * thumb.w, h: frac.h * thumb.h, aspect }]}
                    onChange={(_, b) => setFrac({ x: b.x / thumb.w, y: b.y / thumb.h, w: b.w / thumb.w, h: b.h / thumb.h })} onCreate={(b) => setFrac({ x: b.x / thumb.w, y: b.y / thumb.h, w: b.w / thumb.w, h: b.h / thumb.h })} />
                </div>
              </div>
            )}
          </div>
        )}
        {rows.length > 0 && (
          <div className="shrink-0 border-t border-line bg-panel px-3 py-2">
            <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-raised"><div className={cn('h-full rounded-full transition-[width]', sum.failed ? 'bg-warn' : 'bg-accent')} style={{ width: `${((finished + rows.reduce((n, r) => n + (r.status === 'working' ? r.progress ?? 0 : 0), 0)) / sum.total) * 100}%` }} /></div>
            <div className="flex items-center gap-3 text-2xs text-fg-muted">
              <span>{finished} of {sum.total} done{sum.failed ? `, ${sum.failed} failed` : ''}{running && sum.working ? `, ${sum.working} in progress` : ''}</span>
              {sum.done > 0 && <span className="font-mono">{formatBytes(sum.before)} to {formatBytes(sum.after)} ({savedLabel(sum.before, sum.after)})</span>}
              <span className="ml-auto flex gap-1.5">
                {running ? <Button variant="danger" onClick={stop}><Icon name="Square" size={12} />Stop</Button> : <Button variant="primary" onClick={start}><Icon name="Play" size={12} />{finished ? 'Run again' : `Start ${OPS.find((o) => o.value === op)!.label.toLowerCase()}`}</Button>}
                <Button disabled={!sum.done || zipping} onClick={zipAll}><Icon name={zipping ? 'Loader2' : 'FolderDown'} size={13} className={zipping ? 'animate-spin' : ''} />{sum.done === 1 ? 'Download' : `Download ${sum.done || ''} as ZIP`}</Button>
              </span>
            </div>
          </div>
        )}
      </div>
      <aside className="flex w-72 shrink-0 flex-col border-l border-line bg-panel">
        <PaneHead title={`${OPS.find((o) => o.value === op)!.label} settings`} />
        <div className={cn('min-h-0 flex-1 overflow-y-auto scroll-thin', running && 'pointer-events-none opacity-50')}>
          {op === 'compress' && <>
            <Group title="Format">
              <Row label="Save as"><Select value={co.format} onChange={(v) => setC('format', v)} choices={[{ value: 'keep', label: 'Keep each format' }, { value: 'jpg', label: 'JPG (MozJPEG)' }, { value: 'webp', label: 'WebP' }, { value: 'avif', label: 'AVIF' }, { value: 'jxl', label: 'JPEG XL' }, { value: 'png', label: 'PNG (OxiPNG)' }]} /></Row>
              {cLossy && <><div className={co.targetKb > 0 ? 'pointer-events-none opacity-40' : ''}><Slider label="Quality (JPG, WebP, AVIF, JPEG XL)" value={co.quality} onChange={(v) => setC('quality', v)} min={1} max={100} unit="%" reset={75} /></div>
                <NumberField label="Target size per file" value={co.targetKb} onChange={(v) => setC('targetKb', Math.max(0, v || 0))} unit="KB" /></>}
            </Group>
            {(cExt === 'jpg' || cExt === 'keep') && <Group title="JPG files (MozJPEG)">
              <Toggle label="Progressive" checked={co.progressive} onChange={(v) => setC('progressive', v)} />
              <Row label="Colour detail"><Select value={co.chroma} onChange={(v) => setC('chroma', v)} choices={[{ value: 'auto', label: 'Automatic' }, { value: '420', label: 'Half (4:2:0)' }, { value: '444', label: 'Full (4:4:4)' }]} /></Row>
              <Toggle label="Extra size search (trellis multipass)" checked={co.trellis} onChange={(v) => setC('trellis', v)} />
              <Toggle label="Re-pack JPGs only (lossless)" checked={co.repack} onChange={(v) => setC('repack', v)} hint="No pixel changes; a few percent smaller. Needs the backend." />
            </Group>}
            {(LOSSLESS.includes(cExt) || cExt === 'keep') && <Group title="WebP, AVIF and JPEG XL">
              {(cExt === 'webp' || cExt === 'keep') && <Row label="WebP mode"><Select value={co.webpMode} onChange={(v) => setC('webpMode', v)} choices={[{ value: 'lossy', label: 'Lossy' }, { value: 'near', label: 'Near-lossless' }, { value: 'lossless', label: 'Lossless' }]} /></Row>}
              {cExt !== 'webp' && <Toggle label="Lossless AVIF and JPEG XL" checked={co.lossless} onChange={(v) => setC('lossless', v)} />}
              <Row label="Effort"><Select value={co.effort} onChange={(v) => setC('effort', v as CompressOpts['effort'])} choices={EFFORTS} /></Row>
            </Group>}
            {(cExt === 'png' || cExt === 'keep') && <Group title="PNG files (OxiPNG)">
              <Toggle label="Reduce to a colour palette" checked={co.palette} onChange={(v) => setC('palette', v)} hint="Off changes no pixel: the file is only re-packed." />
              {co.palette && <><Slider label="Colours" value={co.colors} onChange={(v) => setC('colors', v)} min={2} max={256} reset={256} /><Slider label="Dithering" value={co.dither} onChange={(v) => setC('dither', v)} min={0} max={100} unit="%" reset={50} /></>}
              <Slider label="Packing effort" value={co.pngLevel} onChange={(v) => setC('pngLevel', v)} min={1} max={6} reset={2} />
            </Group>}
            <Group title="Size, metadata and colour">
              <NumberField label="Longest side at most" value={co.max} onChange={(v) => setC('max', Math.max(0, Math.round(v || 0)))} unit="px" />
              <Toggle label="Remove metadata" checked={co.strip} onChange={(v) => setC('strip', v)} />
              <Row label="Colour profiles"><Select value={co.colour} onChange={(v) => setC('colour', v as CompressOpts['colour'])} choices={[{ value: 'keep', label: 'Keep' }, { value: 'srgb', label: 'Convert to sRGB' }]} /></Row>
              <p className="text-2xs text-fg-subtle">Only affects files with an embedded profile other than sRGB. Kept profiles are stored in JPG, PNG and WebP results; AVIF and JPEG XL results are always converted to sRGB.</p>
              <EngineNote up={backend.up} recheck={backend.recheck} on="Files are encoded on this device. The backend is used for animations, GIF, keeping metadata and lossless JPG re-packing." off="Files are encoded on this device. Animations keep their first frame only, and GIF, kept metadata and lossless JPG re-packing are unavailable." />
            </Group>
          </>}
          {op === 'convert' && <Group title="Convert to">
            <Row label="Format"><Select value={cv.target} onChange={(v) => setCv((o) => ({ ...o, target: v }))} choices={Object.entries(TARGETS).map(([value, t]) => ({ value, label: t.label }))} /></Row>
            {LOSSLESS.includes(cv.target) && <Toggle label="Lossless" checked={cv.lossless} onChange={(v) => setCv((o) => ({ ...o, lossless: v }))} />}
            {TARGETS[cv.target]?.lossy && !(cv.lossless && LOSSLESS.includes(cv.target)) && <Slider label="Quality" value={cv.quality} onChange={(v) => setCv((o) => ({ ...o, quality: v }))} min={1} max={100} unit="%" reset={90} />}
            {LOSSLESS.includes(cv.target) && <Row label="Effort"><Select value={cv.effort} onChange={(v) => setCv((o) => ({ ...o, effort: v }))} choices={EFFORTS} /></Row>}
            {['jpg', 'png', 'webp'].includes(cv.target) && <Row label="Colour profiles"><Select value={cv.colour} onChange={(v) => setCv((o) => ({ ...o, colour: v }))} choices={[{ value: 'keep', label: 'Keep' }, { value: 'srgb', label: 'Convert to sRGB' }]} /></Row>}
            {!TARGETS[cv.target]?.alpha && <Row label="Behind transparency"><div className="flex justify-end"><ColorInput label="Background for transparent areas" value={cv.bg} onChange={(v) => setCv((o) => ({ ...o, bg: v }))} /></div></Row>}
            {['gif', 'webp', 'png', 'avif'].includes(cv.target) && <Toggle label="Keep animations" checked={cv.animation === 'keep'} onChange={(v) => setCv((o) => ({ ...o, animation: v ? 'keep' : 'first' }))} hint="Animated GIF, WebP and PNG keep every frame. Needs the backend." />}
            <EngineNote up={backend.up} recheck={backend.recheck} on="Compressed TIFF, animations, and HEIC or TIFF input are available. Everything else is encoded on this device." off="PNG, JPG, WebP, AVIF, JPEG XL, GIF, BMP, ICO and plain TIFF are written on this device. Animations, compressed TIFF and HEIC or TIFF input need the backend." />
          </Group>}
          {op === 'resize' && <Group title="New size">
            <Row label="Size by"><Select value={rs.unit ?? 'longest'} onChange={(v) => setR({ unit: v })} choices={[{ value: 'longest', label: 'Longest side' }, { value: 'pixels', label: 'Pixels' }, { value: 'preset', label: 'Preset' }, { value: 'percent', label: 'Percent' }]} /></Row>
            {rs.unit === 'longest' && <NumberField label="Longest side" value={rs.longest ?? 0} onChange={(v) => setR({ longest: Math.max(1, Math.round(v || 1)) })} unit="px" />}
            {rs.unit === 'pixels' && <div className="grid grid-cols-2 gap-1.5"><NumberField label="W" value={rs.width ?? 0} onChange={(v) => setR({ width: Math.max(0, Math.round(v || 0)) })} /><NumberField label="H" value={rs.height ?? 0} onChange={(v) => setR({ height: Math.max(0, Math.round(v || 0)) })} /></div>}
            {rs.unit === 'pixels' && <p className="text-2xs text-fg-subtle">0 works that side out from the other.</p>}
            {rs.unit === 'preset' && <Select value={rs.preset ?? 'fhd'} onChange={(v) => setR({ preset: v })} choices={PRESETS.map((p) => ({ value: p.id, label: p.label }))} />}
            {rs.unit === 'percent' && <NumberField label="Scale" value={rs.percent ?? 50} onChange={(v) => setR({ percent: Math.max(1, v || 1) })} unit="%" />}
            {exact && <Row label="Shape differs"><Select value={rs.fit ?? 'contain'} onChange={(v) => setR({ fit: v })} choices={FITS} /></Row>}
            {exact && rs.fit === 'pad' && <Row label="Padding"><div className="flex items-center justify-end gap-2"><Select className="w-28" value={rs.padFill} onChange={(v) => setR({ padFill: v })} choices={[{ value: 'color', label: 'Colour' }, { value: 'transparent', label: 'Transparent' }]} />{rs.padFill === 'color' && <ColorInput label="Padding colour" value={rs.padColor} onChange={(v) => setR({ padColor: v })} />}</div></Row>}
            <Row label="Resampling"><Select value={rs.filter ?? 'auto'} onChange={(v) => setR({ filter: v })} choices={[{ value: 'auto', label: 'Automatic (fast, smooth)' }, ...FILTERS]} /></Row>
            <Toggle label="Never enlarge" checked={!!rs.noUp} onChange={(v) => setR({ noUp: v })} hint="Images already smaller keep their size." />
          </Group>}
          {op === 'crop' && <Group title="Crop frame">
            <Row label="Shape"><Select value={shape} onChange={pickShape} choices={SHAPES} /></Row>
            <p className="text-2xs text-fg-subtle">{rows.length ? 'Drag the frame on the preview. Every image is cropped around the same relative point; with a fixed shape each keeps as much as fits.' : 'Add images, then drag the frame on the preview.'}</p>
            <p className="font-mono text-2xs text-fg-muted">x {(frac.x * 100).toFixed(1)}%  y {(frac.y * 100).toFixed(1)}%  w {(frac.w * 100).toFixed(1)}%  h {(frac.h * 100).toFixed(1)}%</p>
          </Group>}
          {op === 'rotate' && <Group title="Rotate and mirror">
            <Row label="Rotation"><Select value={rot.turn} onChange={(v) => setRot((o) => ({ ...o, turn: v }))} choices={[{ value: '90', label: '90° clockwise' }, { value: '180', label: '180°' }, { value: '270', label: '90° anticlockwise' }, { value: '0', label: 'None' }]} /></Row>
            <Row label="Mirror"><Select value={rot.flip} onChange={(v) => setRot((o) => ({ ...o, flip: v }))} choices={[{ value: 'none', label: 'None' }, { value: 'h', label: 'Horizontal' }, { value: 'v', label: 'Vertical' }]} /></Row>
          </Group>}
          {(op === 'resize' || op === 'crop' || op === 'rotate') && <Group title="Output">
            <Slider label="Quality (JPG, WebP, AVIF, JPEG XL)" value={quality} onChange={setQuality} min={1} max={100} unit="%" reset={92} />
            <p className="text-2xs text-fg-subtle">JPG, WebP, AVIF and JPEG XL stay in their format (written by MozJPEG, libwebp, libavif and libjxl); PNG and the rest are saved as PNG through OxiPNG. {op === 'resize' ? 'Animated GIFs keep their animation.' : ''}</p>
          </Group>}
        </div>
      </aside>
    </div>
  );
}
