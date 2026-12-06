/**
 * Visual trim and crop for video. The file plays locally for scrubbing; the backend supplies the thumbnail strip,
 * single frames for formats this device cannot play, and does the export as a job with progress and cancel.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { api } from '~/platform/api';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, Switch } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, download, formatBytes } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { Num, TimeField } from './_fields';
import { isAbort, isOffline, MEDIA, runJob, transport, type JobStatus } from './_jobs';
import { JobBar } from './_progress';
import { ASPECTS, aspectRatio, centredRect, dragRect, fitRect, snapToFrame, timecode, type Grip, type Rect } from './_studio';
import { stamp } from './_wave';
import { outExt } from './video';

interface Upload { id: string; duration: number; width: number; height: number; fps: number; has_audio: boolean; video_codec?: string; size: number }
interface Result { blob: Blob; url: string; filename: string; detail: string }
type Tab = 'trim' | 'crop';
const TAB_BY_SLUG: Record<string, Tab> = { 'video-trim': 'trim', 'video-crop': 'crop' };
const GRIPS: { grip: Grip; cls: string }[] = [
  { grip: 'nw', cls: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize' }, { grip: 'n', cls: 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize' },
  { grip: 'ne', cls: 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize' }, { grip: 'e', cls: 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize' },
  { grip: 'se', cls: 'bottom-0 right-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize' }, { grip: 's', cls: 'bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 cursor-ns-resize' },
  { grip: 'sw', cls: 'bottom-0 left-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize' }, { grip: 'w', cls: 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize' },
];

export default function VideoStudioView({ entry }: ToolViewProps) {
  const [tab, setTab] = useState<Tab>(TAB_BY_SLUG[entry ?? ''] ?? 'trim');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [up, setUp] = useState<Upload | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [strip, setStrip] = useState('');
  const [playable, setPlayable] = useState(true);
  const [frameUrl, setFrameUrl] = useState('');
  const [local, setLocal] = useState<{ duration: number; width: number; height: number } | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [mode, setMode] = useState<'precise' | 'fast'>('precise');
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const [aspect, setAspect] = useState('free');
  const [cropTrim, setCropTrim] = useState(false);
  const [stage, setStage] = useState({ w: 640, h: 360 });
  const [over, setOver] = useState(false);
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const video = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const loadAbort = useRef<AbortController | null>(null);
  const playTo = useRef<number | null>(null);
  const uploadId = useRef('');

  const duration = up?.duration || local?.duration || 0;
  const vw = up?.width || local?.width || 0, vh = up?.height || local?.height || 0;
  const fps = up?.fps || 30;
  const ratio = aspectRatio(aspect, vw, vh);

  const forget = useCallback(() => {
    if (uploadId.current) void api.json('DELETE', `${MEDIA}/uploads/${uploadId.current}`).catch(() => { /* expired */ });
    uploadId.current = '';
  }, []);
  useEffect(() => () => { abort.current?.abort(); loadAbort.current?.abort(); forget(); }, [forget]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => () => { if (strip) URL.revokeObjectURL(strip); }, [strip]);
  useEffect(() => () => { if (frameUrl) URL.revokeObjectURL(frameUrl); }, [frameUrl]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setStage({ w: Math.max(50, el.clientWidth), h: Math.max(50, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [file]);

  async function sendToBackend(f: File) {
    loadAbort.current?.abort();
    const ac = new AbortController();
    loadAbort.current = ac;
    setUploading(true); setOffline(false); setError('');
    try {
      const form = new FormData();
      form.append('file', f);
      const info = await api.form<Upload>(`${MEDIA}/uploads`, form, ac.signal);
      if (!info.width || !info.height) throw new Error('This file has no video track.');
      forget();
      uploadId.current = info.id;
      setUp(info);
      setRange((r) => (r[1] > 0 && r[1] <= info.duration ? r : [0, info.duration]));
      setRect((r) => (r.w ? fitRect(r, info.width, info.height) : { x: 0, y: 0, w: info.width, h: info.height }));
      const count = Math.min(40, Math.max(8, Math.round((lane.current?.clientWidth ?? 800) / (56 * info.width / info.height))));
      transport.image(api, `/uploads/${info.id}/strip?count=${count}&height=56`, ac.signal).then((b) => setStrip(URL.createObjectURL(b))).catch(() => { /* the timeline still works without pictures */ });
    } catch (e) {
      if (isAbort(e)) return;
      if (isOffline(e)) setOffline(true); else setError((e as Error).message);
    } finally { if (loadAbort.current === ac) setUploading(false); }
  }

  function open(list: File[]) {
    const f = list.find((x) => x.type.startsWith('video/') || /\.(mp4|mov|mkv|webm|avi|m4v|flv|wmv|ts|mts|3gp)$/i.test(x.name));
    if (!f) { if (list.length) setError('That file is not a video.'); return; }
    forget();
    setFile(f); setUrl(URL.createObjectURL(f)); setUp(null); setLocal(null); setStrip(''); setFrameUrl(''); setPlayable(true);
    setTime(0); setRange([0, 0]); setRect({ x: 0, y: 0, w: 0, h: 0 }); setResult(null); setPlaying(false);
    void sendToBackend(f);
  }

  // ---------------------------------------------------------------- playback and seeking

  const seek = useCallback((t: number, snap = true) => {
    const at = snap ? snapToFrame(t, fps, duration) : Math.min(duration, Math.max(0, t));
    setTime(at);
    const v = video.current;
    // Seek to the middle of the frame so the browser shows the frame that starts at `at`.
    if (v && playable) { try { v.currentTime = Math.min(Math.max(0, duration - 0.001), at + 0.5 / fps * 0.5); } catch { /* not ready */ } }
  }, [fps, duration, playable]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = video.current;
      if (v) {
        setTime(v.currentTime);
        if (playTo.current != null && v.currentTime >= playTo.current) { v.pause(); playTo.current = null; setTime(range[1]); return; }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, range]);

  const play = (selection: boolean) => {
    const v = video.current;
    if (!v || !playable) return;
    if (!v.paused) { v.pause(); return; }
    if (selection) { playTo.current = range[1]; if (time < range[0] || time >= range[1] - 0.02) v.currentTime = range[0]; }
    else { playTo.current = null; if (time >= duration - 0.02) v.currentTime = 0; }
    void v.play().catch(() => { /* blocked */ });
  };

  // Formats this device cannot play: show single frames from the backend instead.
  useEffect(() => {
    if (playable || !up) return;
    const ac = new AbortController();
    const t = setTimeout(() => {
      transport.image(api, `/uploads/${up.id}/frame?t=${time.toFixed(3)}&width=1280`, ac.signal).then((b) => setFrameUrl(URL.createObjectURL(b))).catch(() => { /* keep the last frame */ });
    }, 140);
    return () => { clearTimeout(t); ac.abort(); };
  }, [playable, up, time]);

  // ---------------------------------------------------------------- timeline

  const laneTime = (clientX: number) => { const r = lane.current!.getBoundingClientRect(); return Math.min(duration, Math.max(0, (clientX - r.left) / Math.max(1, r.width) * duration)); };
  const laneDrag = useRef<'in' | 'out' | 'head' | null>(null);
  const onLaneDown = (e: React.PointerEvent, what: 'in' | 'out' | 'head') => {
    if (!duration) return;
    e.preventDefault(); e.stopPropagation();
    lane.current?.setPointerCapture(e.pointerId);
    laneDrag.current = what;
    video.current?.pause();
    onLaneMove(e);
  };
  const onLaneMove = (e: React.PointerEvent) => {
    const what = laneDrag.current;
    if (!what) return;
    const t = snapToFrame(laneTime(e.clientX), fps, duration), one = 1 / fps;
    if (what === 'in') { const a = Math.min(t, range[1] - one); setRange([Math.max(0, a), range[1]]); seek(Math.max(0, a)); }
    else if (what === 'out') { const b = Math.max(t, range[0] + one); setRange([range[0], Math.min(duration, b)]); seek(Math.max(0, Math.min(duration, b) - one)); }
    else seek(t);
    setResult(null);
  };
  const pct = (t: number) => `${duration ? Math.min(100, Math.max(0, t / duration * 100)) : 0}%`;

  const onKey = (e: React.KeyboardEvent) => {
    if (!duration || ['INPUT', 'TEXTAREA', 'BUTTON'].includes((e.target as HTMLElement).tagName)) return;
    const one = 1 / fps;
    if (e.key === ' ') { e.preventDefault(); play(tab === 'trim'); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); video.current?.pause(); seek(time - (e.shiftKey ? 1 : one)); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); video.current?.pause(); seek(time + (e.shiftKey ? 1 : one)); }
    else if (e.key === 'i' || e.key === 'I' || e.key === '[') { e.preventDefault(); const t = snapToFrame(time, fps, duration); setRange([Math.min(t, duration - one), Math.max(range[1], t + one)]); setResult(null); }
    else if (e.key === 'o' || e.key === 'O' || e.key === ']') { e.preventDefault(); const t = snapToFrame(time, fps, duration) + one; setRange([Math.min(range[0], t - one), Math.min(duration, t)]); setResult(null); }
    else if (e.key === 'Home') { e.preventDefault(); seek(range[0]); }
    else if (e.key === 'End') { e.preventDefault(); seek(range[1] - one); }
  };

  // ---------------------------------------------------------------- crop box

  const box = useMemo(() => {
    if (!vw || !vh) return { w: 0, h: 0, k: 1 };
    const k = Math.min(stage.w / vw, stage.h / vh);
    return { w: vw * k, h: vh * k, k };
  }, [stage, vw, vh]);
  const cropDrag = useRef<{ grip: Grip; x: number; y: number; start: Rect } | null>(null);
  const onCropDown = (e: React.PointerEvent, grip: Grip) => {
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    cropDrag.current = { grip, x: e.clientX, y: e.clientY, start: rect };
  };
  const onCropMove = (e: React.PointerEvent) => {
    const d = cropDrag.current;
    if (!d) return;
    setRect(dragRect(d.start, d.grip, (e.clientX - d.x) / box.k, (e.clientY - d.y) / box.k, vw, vh, ratio));
    setResult(null);
  };
  const setAspectTo = (value: string) => {
    setAspect(value);
    const r = aspectRatio(value, vw, vh);
    if (r && vw) setRect(centredRect(vw, vh, r));
    setResult(null);
  };
  const editRect = (patch: Partial<Rect>) => { setRect((r) => fitRect({ ...r, ...patch }, vw, vh, patch.w || patch.h ? ratio : null)); setResult(null); };

  // ---------------------------------------------------------------- export

  const full = range[0] <= 0.0005 && range[1] >= duration - 0.0005;
  async function exportNow() {
    if (!file || !up) return;
    setError(''); setResult(null);
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true);
    try {
      const span = { start: +range[0].toFixed(3), end: range[1] >= duration - 0.0005 ? 0 : +range[1].toFixed(3) };
      const job = tab === 'trim'
        ? await runJob(api, 'video-trim', { uploadId: up.id }, { ...span, mode }, { signal: ac.signal, onProgress: setStatus })
        : await runJob(api, 'video-crop', { uploadId: up.id }, { x: rect.x, y: rect.y, width: rect.w, height: rect.h, ...(cropTrim ? span : {}) }, { signal: ac.signal, onProgress: setStatus });
      const name = rename(file.name, tab === 'trim' ? '-trim' : `-crop-${rect.w}x${rect.h}`, outExt(file.name));
      const detail = tab === 'trim' ? `${stamp(range[1] - range[0], 2)} long${mode === 'fast' ? ', cut at the nearest keyframe' : ', cut on the exact frame'}` : `${rect.w} x ${rect.h} pixels`;
      setResult({ blob: job.blob, url: URL.createObjectURL(job.blob), filename: name, detail });
    } catch (e) {
      if (isAbort(e)) return;
      if (/expired/.test((e as Error).message)) { setError('The backend no longer has this file (uploads are kept for a limited time). It is being sent again; press Export once it is ready.'); void sendToBackend(file); }
      else setError(isOffline(e) ? 'The Devvy backend is offline. Start it to export.' : (e as Error).message);
    } finally { setBusy(false); setStatus(null); }
  }

  const drop = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); open([...e.dataTransfer.files]); } },
  };
  const one = 1 / fps;
  const cropChanged = rect.w !== vw || rect.h !== vh || rect.x !== 0 || rect.y !== 0;
  const canExport = !!up && !busy && (tab === 'trim' ? !full : cropChanged || (cropTrim && !full));

  return (
    <div className="flex h-full min-h-0" {...drop}>
      <input ref={picker} type="file" hidden accept="video/*,.mkv,.mov,.avi,.webm,.flv,.wmv,.m4v,.ts" onChange={(e) => { open([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <div className="flex w-72 shrink-0 flex-col border-r border-line bg-canvas/40">
        <PaneHead title="Edit" />
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
          <Segmented className="w-full [&>button]:flex-1" value={tab} onChange={(v) => { if (!busy) { setTab(v); setResult(null); } }} items={[{ value: 'trim', label: 'Trim' }, { value: 'crop', label: 'Crop' }]} />
          <div className="text-2xs text-fg-subtle">{tab === 'trim'
            ? 'Drag the two handles on the timeline, or move the playhead and press I and O. Arrow keys step one frame; Space plays the selection.'
            : 'Drag the box on the picture, or its corners and edges. Pick a shape to lock the proportions.'}</div>

          {file && (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-raised/60 p-2">
              <Icon name="Film" size={14} className="shrink-0 text-fg-subtle" />
              <div className="min-w-0 flex-1"><div className="truncate text-xs text-fg">{file.name}</div>
                <div className="font-mono text-2xs text-fg-subtle">{vw ? `${vw} x ${vh}` : ''}{up ? ` · ${+fps.toFixed(2)} fps` : ''} · {formatBytes(file.size)}</div></div>
              <Button variant="ghost" className="shrink-0" onClick={() => picker.current?.click()}>Change</Button>
            </div>
          )}

          {file && tab === 'trim' && duration > 0 && <>
            <div className="flex gap-2">
              <TimeField label="In" value={range[0]} max={duration} onChange={(v) => { const a = Math.min(snapToFrame(v, fps, duration), range[1] - one); setRange([Math.max(0, a), range[1]]); seek(Math.max(0, a)); setResult(null); }} />
              <TimeField label="Out" value={range[1]} max={duration} onChange={(v) => { const b = Math.max(snapToFrame(v, fps, duration), range[0] + one); setRange([range[0], Math.min(duration, b)]); setResult(null); }} />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-line bg-raised/60 px-2 py-1.5"><div className="text-2xs text-fg-subtle">Length</div><div className="font-mono text-fg">{stamp(range[1] - range[0])}</div></div>
              <div className="rounded-lg border border-line bg-raised/60 px-2 py-1.5"><div className="text-2xs text-fg-subtle">Frames</div><div className="font-mono text-fg">{Math.round((range[1] - range[0]) * fps).toLocaleString('en-US')}</div></div>
            </div>
            <div className="flex gap-1.5">
              <Button className="flex-1" onClick={() => { const t = snapToFrame(time, fps, duration); setRange([Math.min(t, duration - one), Math.max(range[1], t + one)]); setResult(null); }}>Set In here</Button>
              <Button className="flex-1" onClick={() => { const t = snapToFrame(time, fps, duration) + one; setRange([Math.min(range[0], t - one), Math.min(duration, t)]); setResult(null); }}>Set Out here</Button>
            </div>
            <div><div className="mb-1 text-xs text-fg-muted">Cut</div>
              <Select value={mode} onChange={(v) => setMode(v as 'precise' | 'fast')} choices={[{ value: 'precise', label: 'On the exact frame (re-encodes)' }, { value: 'fast', label: 'Fast, no quality loss (nearest keyframe)' }]} />
              <div className="mt-1 text-2xs text-fg-subtle">{mode === 'fast' ? 'Streams are copied untouched, so the start moves back to the keyframe before the In point.' : 'Re-encoded at high quality (CRF 18) so the cut lands exactly on the In and Out frames.'}</div></div>
          </>}

          {file && tab === 'crop' && vw > 0 && <>
            <div><div className="mb-1 text-xs text-fg-muted">Shape</div><Select value={aspect} onChange={setAspectTo} choices={ASPECTS.map(({ value, label }) => ({ value, label }))} /></div>
            <div className="flex gap-2">
              <Num label="Width" unit="px" value={rect.w} min={2} max={vw} step={2} onChange={(w) => editRect({ w, ...(ratio ? { h: w / ratio } : {}) })} />
              <Num label="Height" unit="px" value={rect.h} min={2} max={vh} step={2} onChange={(h) => editRect({ h, ...(ratio ? { w: h * ratio } : {}) })} />
            </div>
            <div className="flex gap-2">
              <Num label="Left" unit="px" value={rect.x} min={0} max={Math.max(0, vw - rect.w)} step={1} onChange={(x) => editRect({ x })} />
              <Num label="Top" unit="px" value={rect.y} min={0} max={Math.max(0, vh - rect.h)} step={1} onChange={(y) => editRect({ y })} />
            </div>
            <div className="flex gap-1.5">
              <Button className="flex-1" onClick={() => { setRect(centredRect(vw, vh, ratio)); setResult(null); }}>Centre</Button>
              <Button className="flex-1" onClick={() => { setAspect('free'); setRect({ x: 0, y: 0, w: vw, h: vh }); setResult(null); }}>Reset</Button>
            </div>
            <label className="flex items-start justify-between gap-3"><span><span className="block text-xs text-fg">Also trim to the In and Out points</span><span className="block text-2xs text-fg-subtle">Uses the range set on the Trim tab ({stamp(range[0], 2)} to {stamp(range[1], 2)}).</span></span>
              <Switch checked={cropTrim} onChange={setCropTrim} /></label>
          </>}

          {file && offline && <div className="rounded-lg border border-warn/30 bg-warn/[0.07] p-2.5 text-2xs text-fg-muted">The Devvy backend is offline. You can look through the video, but the thumbnail strip and Export need the backend (ffmpeg).
            <Button className="mt-2 w-full" onClick={() => file && sendToBackend(file)}>Try again</Button></div>}
        </div>
        <div className="shrink-0 space-y-2 border-t border-line bg-panel p-2">
          {busy && status && <JobBar status={status} title={tab === 'trim' ? 'Trimming' : 'Cropping'} onCancel={() => abort.current?.abort()} className="shadow-none" />}
          {uploading && !busy && <div className="flex items-center gap-2 text-2xs text-fg-subtle"><Icon name="LoaderCircle" size={12} className="animate-spin" />Sending the file to the backend and checking it</div>}
          <Button variant="primary" size="md" className="w-full" disabled={!canExport} onClick={exportNow}>
            <Icon name={busy ? 'LoaderCircle' : 'Download'} size={14} className={busy ? 'animate-spin' : ''} />{tab === 'trim' ? 'Export the selection' : 'Export the cropped video'}
          </Button>
        </div>
      </div>

      <div className={cn('flex min-w-0 flex-1 flex-col outline-none', over && 'ring-2 ring-inset ring-accent/60')} tabIndex={0} onKeyDown={onKey}>
        {error && (
          <div className="m-3 mb-0 flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3">
            <Icon name="CircleAlert" size={15} className="mt-0.5 shrink-0 text-danger" /><div className="min-w-0 whitespace-pre-wrap text-xs text-fg-muted">{error}</div>
          </div>
        )}
        {!file ? (
          <div role="button" tabIndex={0} onClick={() => picker.current?.click()} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && picker.current?.click()}
            className={cn('m-3 flex flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center transition-colors', over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40 hover:bg-raised/70')}>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-muted"><Icon name="Upload" size={18} strokeWidth={1.6} /></div>
            <div><div className="text-[13px] font-medium text-fg">Drop a video here</div>
              <div className="mt-1 text-xs text-fg-subtle">or click to browse. It plays here for editing and is exported by the Devvy backend on this machine.</div></div>
          </div>
        ) : (<>
          <div ref={stageRef} className="relative m-3 mb-2 flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-black/90">
            <div className="relative" style={box.w ? { width: box.w, height: box.h } : { width: '100%', height: '100%' }}>
              {playable
                ? <video ref={video} src={url} playsInline preload="auto" className="h-full w-full" onClick={() => play(tab === 'trim')}
                    onLoadedMetadata={(e) => { const v = e.currentTarget; if (!v.videoWidth) { setPlayable(false); return; } const d = isFinite(v.duration) ? v.duration : 0; setLocal({ duration: d, width: v.videoWidth, height: v.videoHeight });
                      setRange((r) => (r[1] > 0 ? r : [0, d])); setRect((r) => (r.w ? r : { x: 0, y: 0, w: v.videoWidth, h: v.videoHeight })); }}
                    onError={() => setPlayable(false)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
                : frameUrl ? <img src={frameUrl} alt={`Frame at ${stamp(time, 2)}`} className="h-full w-full" draggable={false} />
                  : <Empty icon={up ? 'LoaderCircle' : 'Film'} title={up ? 'Fetching the frame' : 'This device cannot play this format'} hint={up ? undefined : 'Frames will be shown by the backend once the file has been sent.'} />}
              {tab === 'crop' && box.w > 0 && rect.w > 0 && (
                <div className="absolute inset-0 touch-none" onPointerMove={onCropMove} onPointerUp={() => { cropDrag.current = null; }} onPointerCancel={() => { cropDrag.current = null; }}>
                  <div className="absolute cursor-move border border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.6)]" role="group" aria-label={`Crop area, ${rect.w} by ${rect.h} pixels at ${rect.x}, ${rect.y}`}
                    style={{ left: rect.x * box.k, top: rect.y * box.k, width: rect.w * box.k, height: rect.h * box.k }} onPointerDown={(e) => onCropDown(e, 'move')}>
                    <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-50">{Array.from({ length: 9 }, (_, i) => <div key={i} className="border-[0.5px] border-white/50" />)}</div>
                    {GRIPS.map(({ grip, cls }) => <div key={grip} onPointerDown={(e) => onCropDown(e, grip)} className={cn('absolute h-3 w-3 rounded-sm border border-black/40 bg-white', cls)} />)}
                    <div className="pointer-events-none absolute left-1 top-1 rounded bg-black/60 px-1 font-mono text-[10px] text-white">{rect.w} x {rect.h}</div>
                  </div>
                </div>
              )}
            </div>
            {!playable && up && <div className="absolute left-2 top-2"><Badge tone="warn">Frame preview</Badge></div>}
          </div>

          <div className="shrink-0 border-t border-line bg-panel px-3 pb-2 pt-1.5">
            <div className="flex items-center gap-1">
              <IconButton label="Back one frame" keys="←" icon="ChevronLeft" onClick={() => { video.current?.pause(); seek(time - one); }} />
              <IconButton label={playing ? 'Pause' : tab === 'trim' ? 'Play the selection' : 'Play'} keys="Space" icon={playing ? 'Pause' : 'Play'} disabled={!playable} onClick={() => play(tab === 'trim')} />
              <IconButton label="Forward one frame" keys="→" icon="ChevronRight" onClick={() => { video.current?.pause(); seek(time + one); }} />
              <IconButton label="Go to the In point" icon="ArrowLeftToLine" onClick={() => seek(range[0])} />
              <IconButton label="Go to the Out point" icon="ArrowRightToLine" onClick={() => seek(range[1] - one)} />
              <span className="ml-1 font-mono text-2xs tabular-nums text-fg-muted">{stamp(time)} <span className="text-fg-subtle">/ {stamp(duration)}</span></span>
              <span className="ml-auto font-mono text-2xs tabular-nums text-fg-subtle" title="Hours : minutes : seconds : frames">{timecode(time, fps)} · frame {Math.round(time * fps).toLocaleString('en-US')}</span>
            </div>
            <div ref={lane} className="relative mt-1.5 h-14 touch-none select-none overflow-hidden rounded-md border border-line bg-raised" onPointerDown={(e) => onLaneDown(e, 'head')} onPointerMove={onLaneMove}
              onPointerUp={() => { laneDrag.current = null; }} onPointerCancel={() => { laneDrag.current = null; }} role="group" aria-label="Timeline">
              {strip && <img src={strip} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" />}
              <div className="pointer-events-none absolute inset-y-0 left-0 bg-black/65" style={{ width: pct(range[0]) }} />
              <div className="pointer-events-none absolute inset-y-0 right-0 bg-black/65" style={{ left: pct(range[1]) }} />
              <div className="pointer-events-none absolute inset-y-0 border-y-2 border-accent" style={{ left: pct(range[0]), right: `${100 - parseFloat(pct(range[1]))}%` }} />
              {(['in', 'out'] as const).map((h) => (
                <div key={h} role="slider" aria-label={h === 'in' ? 'In point' : 'Out point'} aria-valuemin={0} aria-valuemax={+duration.toFixed(3)} aria-valuenow={+range[h === 'in' ? 0 : 1].toFixed(3)} aria-valuetext={stamp(range[h === 'in' ? 0 : 1])}
                  onPointerDown={(e) => onLaneDown(e, h)} style={{ left: pct(range[h === 'in' ? 0 : 1]) }}
                  className={cn('absolute inset-y-0 z-10 flex w-3 cursor-ew-resize items-center justify-center bg-accent', h === 'in' ? 'rounded-r-sm' : '-translate-x-full rounded-l-sm')}>
                  <div className="h-5 w-0.5 rounded bg-accent-fg/80" />
                </div>
              ))}
              <div className="pointer-events-none absolute inset-y-0 z-20 w-px bg-warn" style={{ left: pct(time) }}><div className="absolute -left-[4px] -top-px h-0 w-0 border-x-[4.5px] border-t-[7px] border-x-transparent border-t-warn" /></div>
            </div>
          </div>

          {result && (
            <div className="shrink-0 border-t border-line bg-panel p-3">
              <div className="flex items-center gap-3">
                <video src={result.url} controls playsInline className="h-20 rounded bg-black" />
                <div className="min-w-0 flex-1"><div className="truncate font-mono text-xs text-fg">{result.filename}</div>
                  <div className="text-2xs text-fg-subtle">{formatBytes(result.blob.size)} · {result.detail}</div></div>
                <Button variant="primary" onClick={() => download(result.blob, result.filename)}><Icon name="Download" size={13} />Download</Button>
              </div>
            </div>
          )}
        </>)}
      </div>
    </div>
  );
}
