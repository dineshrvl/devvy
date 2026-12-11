/**
 * Visual trim, crop and subtitles for video. The file plays locally for scrubbing. Export runs on this device (WebCodecs,
 * through mediabunny) or as a backend job (ffmpeg), whichever the Engine setting and this device's abilities lead to;
 * both show progress and can be cancelled. The timeline zooms and scrolls, with a thumbnail strip drawn for the part in view.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { api } from '~/platform/api';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, isRec, numIn, oneOf, pickOpts, ReopenNote, str, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, download, downloadText, formatBytes } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { canDrawOnFrames, deviceCaps, deviceStrip, keyframesBefore, probeMedia, runDeviceJob, type DeviceExtras } from './_device';
import { chooseEngine, deviceVerdict, ENGINE_CHOICES, NO_CAPS, planBurn, planCrop, planSoftSubs, planTrim, planTrimJob, softContainer, type Choice, type DeviceCaps, type DeviceJob, type EnginePref, type MediaProbe, type Plan } from './_engine';
import { Num, TimeField } from './_fields';
import { isAbort, isOffline, MEDIA, runJob, transport, type JobStatus } from './_jobs';
import { JobBar } from './_progress';
import { ASPECTS, aspectRatio, centredRect, dragRect, fitRect, snapToFrame, stripCount, timecode, type Grip, type Rect } from './_studio';
import { cueLines, cuesAt, DEFAULT_STYLE, FPS_PRESETS, parseSubtitles, retime, serialise, styleParams, toSrt, type Cue, type SubStyle } from './_subtitles';
import { clampView, frameView, stamp, tickStep, zoomView, type View } from './_wave';
import { outExt } from './video';

interface Upload { id: string; duration: number; width: number; height: number; fps: number; has_audio: boolean; video_codec?: string; size: number }
interface Result { blob: Blob; url: string; filename: string; detail: string }
interface Strip { url: string; start: number; span: number }
type Tab = 'trim' | 'crop' | 'subs';
const TAB_BY_SLUG: Record<string, Tab> = { 'video-trim': 'trim', 'video-crop': 'crop', 'video-subtitle-preview': 'subs' };
const GRIPS: { grip: Grip; cls: string }[] = [
  { grip: 'nw', cls: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize' }, { grip: 'n', cls: 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize' },
  { grip: 'ne', cls: 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize' }, { grip: 'e', cls: 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize' },
  { grip: 'se', cls: 'bottom-0 right-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize' }, { grip: 's', cls: 'bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 cursor-ns-resize' },
  { grip: 'sw', cls: 'bottom-0 left-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize' }, { grip: 'w', cls: 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize' },
];
const PREF_KEY = 'devvy:video-studio:engine';
const loadPref = (): EnginePref => { try { const v = localStorage.getItem(PREF_KEY); return v === 'device' || v === 'backend' ? v : 'auto'; } catch { return 'auto'; } };
const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mp4|mov|mkv|webm|avi|m4v|flv|wmv|ts|mts|3gp)$/i.test(f.name);
const isSubs = (f: File) => /\.(srt|vtt)$/i.test(f.name);
const hasWebCodecs = () => typeof (globalThis as { VideoDecoder?: unknown }).VideoDecoder === 'function';

const pair = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && n >= 0) && v[0] < v[1] ? [v[0], v[1]] : null);

export default function VideoStudioView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [o0] = useState(() => (isRec(s0?.opts) ? s0.opts : {}));
  // The video and subtitle files are not saved: the trim range, crop frame and subtitle timing wait for the same files.
  const pending = useRef(s0 ? { video: fileNames(s0.video)[0] ?? '', subs: fileNames(s0.subs)[0] ?? '', range: pair(s0.range), rect: isRec(s0.rect) ? pickOpts({ x: 0, y: 0, w: 0, h: 0 }, s0.rect) : null } : null);
  const [reopen, setReopen] = useState(() => [pending.current?.video, pending.current?.subs].filter((x): x is string => !!x));
  const [tab, setTab] = useState<Tab>(() => oneOf(s0?.tab, ['trim', 'crop', 'subs'] as const, TAB_BY_SLUG[entry ?? ''] ?? 'trim'));
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [up, setUp] = useState<Upload | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [strip, setStrip] = useState<Strip | null>(null);
  const [playable, setPlayable] = useState(true);
  const [frameUrl, setFrameUrl] = useState('');
  const [local, setLocal] = useState<{ duration: number; width: number; height: number } | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [mode, setMode] = useState<'precise' | 'fast'>(() => oneOf(o0.mode, ['precise', 'fast'] as const, 'precise'));
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const [aspect, setAspect] = useState(() => oneOf(o0.aspect, ASPECTS.map((a) => a.value), 'free'));
  const [alsoTrim, setAlsoTrim] = useState(() => o0.alsoTrim === true);
  const [stage, setStage] = useState({ w: 640, h: 360 });
  const [over, setOver] = useState(false);
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  // Engine
  const [pref, setPrefState] = useState<EnginePref>(() => oneOf(o0.pref, ['auto', 'device', 'backend'] as EnginePref[], loadPref()));
  const [probe, setProbe] = useState<MediaProbe | null | undefined>(undefined);   // undefined: not read yet; null: the device cannot read it
  const [caps, setCaps] = useState<DeviceCaps>(NO_CAPS);
  // Timeline
  const [view, setView] = useState<View>({ start: 0, span: 0 });
  const [laneW, setLaneW] = useState(800);
  // Subtitles
  const [subs, setSubs] = useState<{ name: string; cues: Cue[]; warnings: string[] } | null>(null);
  const [subShift, setSubShift] = useState(() => numIn(o0.subShift, -36000, 36000, 0));
  const [subFps, setSubFps] = useState(() => oneOf(o0.subFps, FPS_PRESETS.map((p) => p.value), '1'));
  const [subStyle, setSubStyle] = useState<SubStyle>(() => pickOpts(DEFAULT_STYLE, o0.subStyle));
  const [subMode, setSubMode] = useState<'burn' | 'soft'>(() => oneOf(o0.subMode, ['burn', 'soft'] as const, 'burn'));
  const [subLang, setSubLang] = useState(() => str(o0.subLang, 'eng', 12));

  const p0 = pending.current;
  useScreenState(tabId, { tab, opts: { mode, aspect, alsoTrim, pref, subShift, subFps, subStyle, subMode, subLang },
    ...(file ? { video: file.name, range, rect } : p0?.video ? { video: p0.video, range: p0.range ?? undefined, rect: p0.rect ?? undefined } : {}),
    ...(subs ? { subs: subs.name } : p0?.subs ? { subs: p0.subs } : {}) });

  const video = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const subPicker = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const loadAbort = useRef<AbortController | null>(null);
  const playTo = useRef<number | null>(null);
  const uploadId = useRef('');
  const reading = useRef<Promise<{ probe: MediaProbe | null; caps: DeviceCaps }> | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  const duration = up?.duration || probe?.duration || local?.duration || 0;
  const vw = up?.width || probe?.video?.width || local?.width || 0, vh = up?.height || probe?.video?.height || local?.height || 0;
  const fps = up?.fps || probe?.video?.fps || 30;
  const knownFps = !!up || !!probe?.video?.fps;
  const ratio = aspectRatio(aspect, vw, vh);
  const one = 1 / fps;
  const setPref = (v: EnginePref) => { setPrefState(v); try { localStorage.setItem(PREF_KEY, v); } catch { /* private mode */ } };

  const forget = useCallback(() => {
    if (uploadId.current) void api.json('DELETE', `${MEDIA}/uploads/${uploadId.current}`).catch(() => { /* expired */ });
    uploadId.current = '';
  }, []);
  useEffect(() => () => { abort.current?.abort(); loadAbort.current?.abort(); forget(); }, [forget]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => () => { if (strip) URL.revokeObjectURL(strip.url); }, [strip]);
  useEffect(() => () => { if (frameUrl) URL.revokeObjectURL(frameUrl); }, [frameUrl]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setStage({ w: Math.max(50, el.clientWidth), h: Math.max(50, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [file]);
  useEffect(() => {
    const el = lane.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setLaneW(Math.max(100, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [file]);

  async function sendToBackend(f: File): Promise<Upload | null> {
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
      return info;
    } catch (e) {
      if (isAbort(e)) return null;
      if (isOffline(e)) setOffline(true); else setError((e as Error).message);
      return null;
    } finally { if (loadAbort.current === ac) setUploading(false); }
  }

  /**
   * Read the file on this device. Without WebCodecs the device can only copy, so with Automatic the file is sent to the
   * backend straight away, as it always was. With WebCodecs it is uploaded only if the engine turns out to be the backend.
   */
  function readHere(f: File) {
    if (pref === 'backend' || (pref === 'auto' && !hasWebCodecs())) void sendToBackend(f);
    const task = Promise.all([deviceCaps(), probeMedia(f).catch(() => null)]).then(([c, p]) => {
      if (reading.current !== task) return { probe: p, caps: c };          // another file was opened meanwhile
      setCaps(c); setProbe(p);
      if (p?.video) {
        setRange((r) => (r[1] > 0 && r[1] <= p.duration ? r : [0, p.duration]));
        setRect((r) => (r.w ? r : { x: 0, y: 0, w: p.video!.width, h: p.video!.height }));
      }
      return { probe: p, caps: c };
    });
    reading.current = task;
  }

  function open(list: File[]) {
    const s = list.find(isSubs);
    if (s && file && !list.some(isVideo)) { void loadSubs(s); return; }
    const f = list.find(isVideo);
    if (!f) { if (list.length) setError('That file is not a video.'); return; }
    forget();
    const back = pending.current?.video === f.name ? pending.current : null;
    if (pending.current) pending.current = { ...pending.current, video: '', range: null, rect: null };
    setReopen((r) => r.filter((n) => n !== f.name && !isVideo({ name: n, type: '' } as File)));
    setFile(f); setUrl(URL.createObjectURL(f)); setUp(null); setLocal(null); setStrip(null); setFrameUrl(''); setPlayable(true); setProbe(undefined);
    setTime(0); setRange(back?.range ?? [0, 0]); setRect(back?.rect?.w ? back.rect : { x: 0, y: 0, w: 0, h: 0 }); setResult(null); setPlaying(false); setView({ start: 0, span: 0 }); setOffline(false); setError('');
    readHere(f);
    if (s) void loadSubs(s);
  }

  async function loadSubs(f: File) {
    try {
      if (f.size > 20 * 1024 * 1024) throw new Error('That file is too large to be a subtitle file.');
      const p = parseSubtitles(await f.text());
      if (!p.cues.length) throw new Error('No subtitle cues were found in that file. It should be an .srt or .vtt file.');
      const again = pending.current?.subs === f.name;
      if (pending.current) pending.current = { ...pending.current, subs: '' };
      setReopen((r) => r.filter((n) => n !== f.name && !isSubs({ name: n } as File)));
      setSubs({ name: f.name, cues: p.cues, warnings: p.warnings }); if (!again) { setSubShift(0); setSubFps('1'); } setTab('subs'); setResult(null); setError('');
    } catch (e) { setError((e as Error).message); }
  }
  const cues = useMemo(() => {
    if (!subs) return [];
    try { return retime(subs.cues, { offset: subShift, scale: FPS_PRESETS.find((p) => p.value === subFps)?.scale ?? 1 }).cues; } catch { return subs.cues; }
  }, [subs, subShift, subFps]);

  // ---------------------------------------------------------------- which engine will run this export

  const span = useMemo(() => ({ start: +range[0].toFixed(3), end: range[1] >= duration - 0.0005 ? 0 : +range[1].toFixed(3) }), [range, duration]);
  const full = range[0] <= 0.0005 && range[1] >= duration - 0.0005;
  const softFormat = file ? softContainer('same', file.name) : 'mp4';
  const plan = useCallback((p: MediaProbe | null, c: DeviceCaps): Plan => {
    const name = file?.name ?? 'video.mp4', part = alsoTrim && !full ? span : {};
    if (tab === 'trim') return planTrimJob({ ...span, mode }, name, p, c);
    if (tab === 'crop') return planCrop({ x: rect.x, y: rect.y, width: rect.w, height: rect.h, ...part }, name, p, c);
    return subMode === 'burn' ? planBurn(part, name, p, c, canDrawOnFrames()) : planSoftSubs({ format: 'same', ...part }, name, p);
  }, [file, tab, span, mode, rect, alsoTrim, full, subMode]);
  /** The engine for the current settings. `wholeGops` is known only once the keyframes around a cut have been read. */
  const decide = useCallback((pr: MediaProbe | null | undefined, c: DeviceCaps, wholeGops?: boolean): { choice: Choice | null; job: DeviceJob | null; problem: string } => {
    if (!file) return { choice: null, job: null, problem: '' };
    if (pref === 'backend') return { choice: chooseEngine('backend', { ok: true }, file.size), job: null, problem: '' };
    if (pr === undefined) return { choice: null, job: null, problem: '' };
    try {
      const p = plan(pr, c);
      return { choice: chooseEngine(pref, p.ok ? deviceVerdict(p.job, pr, c, wholeGops) : p, file.size), job: p.ok ? p.job : null, problem: '' };
    } catch (e) { return { choice: null, job: null, problem: (e as Error).message }; }
  }, [file, pref, plan]);
  // For a trim, whether both cut points fall on keyframes decides if this is a copy (no encoder needed) or a re-encode.
  // Reading that takes a moment, so it is looked up shortly after the range stops moving.
  const cutKey = `${span.start}:${span.end}:${mode}`;
  const [gops, setGops] = useState<{ key: string; whole: boolean; note: string } | null>(null);
  useEffect(() => {
    if (tab !== 'trim' || !file || !probe?.video || pref === 'backend' || full) return;
    let stale = false;
    const t = setTimeout(() => {
      keyframesBefore(file, [span.start, span.end || duration]).then(([a, b]) => {
        if (stale) return;
        try { const p = planTrim({ start: span.start, end: span.end, duration, fps, mode, keyBeforeStart: a, keyBeforeEnd: span.end ? b : null }); setGops({ key: cutKey, whole: p.wholeGops, note: p.note }); }
        catch { /* an empty range has nothing to plan */ }
      }).catch(() => { /* the cut is then treated as needing an encoder */ });
    }, 120);
    return () => { stale = true; clearTimeout(t); };
  }, [tab, file, probe, pref, full, cutKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const whole = tab === 'trim' && gops?.key === cutKey ? gops.whole : undefined;
  const now = useMemo(() => decide(probe, caps, whole), [decide, probe, caps, whole]);
  const onBackend = now.choice?.engine === 'backend';

  // The backend needs the file before it can export or draw thumbnails: send it once the engine turns out to be the backend.
  useEffect(() => {
    if (file && onBackend && !up && !uploading && !offline && !error && !uploadId.current) void sendToBackend(file);
  }, [file, onBackend, up, uploading, offline, error]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // ---------------------------------------------------------------- timeline: zoom, scroll and the thumbnail strip

  useEffect(() => { if (duration > 0) setView((v) => (v.span > 0 ? clampView(v, duration) : { start: 0, span: duration })); }, [duration]);
  const zoomed = duration > 0 && view.span < duration - 1e-6;
  const zoomBy = (factor: number, anchor?: number) => setView((v) => {
    if (!duration) return v;
    // Never closer than about eight frames across the lane: beyond that there is nothing more to see.
    const a = anchor ?? (time >= v.start && time <= v.start + v.span ? (time - v.start) / v.span : 0.5);
    const next = zoomView(v, factor, a, duration);
    return next.span < 8 * one ? clampView({ span: Math.min(duration, 8 * one), start: v.start + v.span * a - Math.min(duration, 8 * one) * a }, duration) : next;
  });
  // Keep the playhead in view while playing or stepping.
  useEffect(() => {
    if (!zoomed || laneDrag.current) return;
    if (time < view.start || time > view.start + view.span) setView((v) => clampView({ span: v.span, start: time < v.start ? time - v.span * 0.1 : time - v.span * 0.9 }, duration));
  }, [time]); // eslint-disable-line react-hooks/exhaustive-deps
  // Wheel: zoom around the pointer; with Shift, or a sideways wheel, scroll. Needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const el = lane.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!duration) return;
      e.preventDefault();
      const r = el.getBoundingClientRect(), v = viewRef.current;
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) setView(clampView({ span: v.span, start: v.start + (e.deltaX || e.deltaY) / Math.max(1, r.width) * v.span }, duration));
      else zoomBy(Math.pow(1.0015, -e.deltaY), Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [file, duration, one]); // eslint-disable-line react-hooks/exhaustive-deps

  // Thumbnails for the stretch in view: decoded on this device when it can, otherwise drawn by the backend.
  const stripFrom = now.choice?.engine === 'device' && probe?.video?.decodable && hasWebCodecs() ? 'device' : up ? 'backend' : '';
  useEffect(() => {
    if (!file || !stripFrom || !(view.span > 0) || !vw || !vh) return;
    const ac = new AbortController();
    const want = { start: view.start, span: view.span };
    const count = stripCount(laneW, 56, vw / vh);
    const t = setTimeout(() => {
      const made = stripFrom === 'device'
        ? deviceStrip(file, { count, height: 56, start: want.start, end: want.start + want.span, signal: ac.signal })
        : transport.image(api, `/uploads/${up!.id}/strip?count=${count}&height=56${want.span < duration - 1e-6 ? `&start=${want.start.toFixed(3)}&end=${(want.start + want.span).toFixed(3)}` : ''}`, ac.signal);
      made.then((b) => { if (!ac.signal.aborted) setStrip({ url: URL.createObjectURL(b), ...want }); }).catch(() => { /* the timeline still works without pictures */ });
    }, strip ? 220 : 0);
    return () => { clearTimeout(t); ac.abort(); };
  }, [file, stripFrom, up?.id, view.start, view.span, laneW, vw, vh]); // eslint-disable-line react-hooks/exhaustive-deps

  const laneTime = (clientX: number) => { const r = lane.current!.getBoundingClientRect(); return Math.min(duration, Math.max(0, view.start + (clientX - r.left) / Math.max(1, r.width) * view.span)); };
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
    const t = snapToFrame(laneTime(e.clientX), fps, duration);
    if (what === 'in') { const a = Math.min(t, range[1] - one); setRange([Math.max(0, a), range[1]]); seek(Math.max(0, a)); }
    else if (what === 'out') { const b = Math.max(t, range[0] + one); setRange([range[0], Math.min(duration, b)]); seek(Math.max(0, Math.min(duration, b) - one)); }
    else seek(t);
    if (what !== 'head') setResult(null);
  };
  /** Where a time sits across the lane, as a number; may be outside 0..100 when it is scrolled out of view. */
  const at = (t: number) => (view.span > 0 ? (t - view.start) / view.span * 100 : 0);
  const pct = (t: number) => `${Math.min(100, Math.max(0, at(t)))}%`;
  const inView = (t: number) => view.span > 0 && t >= view.start - 1e-9 && t <= view.start + view.span + 1e-9;
  const ticks = useMemo(() => {
    if (!(view.span > 0)) return [];
    const step = tickStep(view.span, laneW, 110), out: number[] = [];
    for (let t = Math.ceil(view.start / step) * step; t <= view.start + view.span + 1e-9 && out.length < 60; t += step) out.push(+t.toFixed(6));
    return out;
  }, [view, laneW]);
  const scrollDrag = useRef<{ x: number; start: number; width: number } | null>(null);

  const onKey = (e: React.KeyboardEvent) => {
    if (!duration || ['INPUT', 'TEXTAREA', 'BUTTON', 'SELECT'].includes((e.target as HTMLElement).tagName)) return;
    if (e.key === ' ') { e.preventDefault(); play(tab === 'trim'); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); video.current?.pause(); seek(time - (e.shiftKey ? 1 : one)); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); video.current?.pause(); seek(time + (e.shiftKey ? 1 : one)); }
    else if (e.key === 'i' || e.key === 'I' || e.key === '[') { e.preventDefault(); const t = snapToFrame(time, fps, duration); setRange([Math.min(t, duration - one), Math.max(range[1], t + one)]); setResult(null); }
    else if (e.key === 'o' || e.key === 'O' || e.key === ']') { e.preventDefault(); const t = snapToFrame(time, fps, duration) + one; setRange([Math.min(range[0], t - one), Math.min(duration, t)]); setResult(null); }
    else if (e.key === 'Home') { e.preventDefault(); seek(range[0]); }
    else if (e.key === 'End') { e.preventDefault(); seek(range[1] - one); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(2); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(0.5); }
    else if (e.key === '0') { e.preventDefault(); setView({ start: 0, span: duration }); }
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

  async function exportNow() {
    if (!file) return;
    setError(''); setResult(null);
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true);
    try {
      // The file may still be being read on this device when Export is pressed straight after opening it.
      const read = pref === 'backend' ? { probe: probe ?? null, caps } : probe !== undefined ? { probe, caps } : await (reading.current ?? Promise.resolve({ probe: null, caps }));
      // For a trim, read the keyframes around the cut first: a cut that falls on them is a copy and needs no encoder.
      let whole: boolean | undefined;   // looked up afresh: the range may have changed a moment ago
      if (tab === 'trim' && pref !== 'backend' && read.probe?.video) {
        setStatus({ id: '', op: '', state: 'running', percent: null, eta: null, speed: null, stage: 'Reading the keyframes', elapsed: 0, error: '', filename: null, media_type: null, size: null, extra: {} });
        const [a, b] = await keyframesBefore(file, [span.start, span.end || duration]).catch(() => [null, null]);
        try { whole = planTrim({ start: span.start, end: span.end, duration, fps, mode, keyBeforeStart: a, keyBeforeEnd: span.end ? b : null }).wholeGops; } catch { whole = undefined; }
      }
      const d = decide(read.probe, read.caps, whole);
      if (!d.choice) throw new Error(d.problem || 'The file is still being read. Try again in a moment.');
      const part = alsoTrim && !full ? span : {};
      const suffix = tab === 'trim' ? '-trim' : tab === 'crop' ? `-crop-${rect.w}x${rect.h}` : subMode === 'burn' ? '-subtitled' : '-subs';
      if (d.choice.engine === 'device') {
        const extras: DeviceExtras = tab !== 'subs' ? {} : subMode === 'burn' ? { burn: { cues, style: subStyle } } : { soft: { cues, language: subLang.trim().toLowerCase() || 'und' } };
        const r = await runDeviceJob(file, d.job!, read.probe!, read.caps, { signal: ac.signal, onProgress: setStatus }, extras);
        const detail = tab === 'trim' ? `${stamp((r.trim?.endsAt ?? range[1]) - (r.trim?.startsAt ?? range[0]), 2)} long. ${r.notes.join(' ')}`
          : `${tab === 'crop' ? `${rect.w} x ${rect.h} pixels` : subMode === 'burn' ? 'subtitles drawn into the picture' : 'subtitle track added, nothing re-encoded'}${r.notes.length ? `. ${r.notes.join(' ')}` : ''}`;
        setResult({ blob: r.blob, url: URL.createObjectURL(r.blob), filename: rename(file.name, suffix, r.ext), detail: `${detail} Made on this device.` });
        return;
      }
      const sent = up ?? await sendToBackend(file);
      if (!sent) throw new Error(d.choice.fellBack ? `This export needs the Devvy backend, which is not running. ${d.choice.reason}` : 'The Devvy backend is offline. Start it to export, or set Engine to "This device".');
      const format = tab === 'subs' && subMode === 'soft' ? outExt(file.name) : outExt(file.name);
      const job = tab === 'trim' ? await runJob(api, 'video-trim', { uploadId: sent.id }, { ...span, mode }, { signal: ac.signal, onProgress: setStatus })
        : tab === 'crop' ? await runJob(api, 'video-crop', { uploadId: sent.id }, { x: rect.x, y: rect.y, width: rect.w, height: rect.h, ...part }, { signal: ac.signal, onProgress: setStatus })
        : await runJob(api, 'video-subtitles', { uploadId: sent.id }, subMode === 'burn' ? { mode: 'burn', srt: toSrt(cues), ...styleParams(subStyle), ...part } : { mode: 'soft', srt: toSrt(cues), format, language: subLang.trim().toLowerCase() || 'und', ...part }, { signal: ac.signal, onProgress: setStatus });
      const detail = tab === 'trim' ? `${stamp(range[1] - range[0], 2)} long${mode === 'fast' ? ', cut at the nearest keyframe' : ', cut on the exact frame'}`
        : tab === 'crop' ? `${rect.w} x ${rect.h} pixels` : subMode === 'burn' ? 'subtitles drawn into the picture by ffmpeg' : 'subtitle track added, nothing re-encoded';
      setResult({ blob: job.blob, url: URL.createObjectURL(job.blob), filename: rename(file.name, suffix, format), detail });
    } catch (e) {
      if (isAbort(e)) return;
      if (/expired/.test((e as Error).message)) { setUp(null); uploadId.current = ''; setError('The backend no longer has this file (uploads are kept for a limited time). It is being sent again; press Export once it is ready.'); void sendToBackend(file); }
      else setError(isOffline(e) ? 'The Devvy backend is offline. Start it to export, or set Engine to "This device".' : (e as Error).message);
    } finally { setBusy(false); setStatus(null); }
  }

  const drop = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); open([...e.dataTransfer.files]); } },
  };
  const cropChanged = rect.w !== vw || rect.h !== vh || rect.x !== 0 || rect.y !== 0;
  const changed = tab === 'trim' ? !full : tab === 'crop' ? cropChanged || (alsoTrim && !full) : cues.length > 0;
  // While the file is still being read here, an upload that has already arrived is enough to allow Export.
  const engineReady = probe === undefined && pref !== 'backend' ? !!up : now.choice?.engine === 'device' || (onBackend && !!up);
  const canExport = !!file && !busy && changed && engineReady;
  const shownCues = useMemo(() => (tab === 'subs' && cues.length ? cuesAt(cues, time) : []), [tab, cues, time]);
  const cueIndex = useMemo(() => { let i = cues.findIndex((c) => c.end > time); if (i < 0) i = cues.length - 1; return Math.max(0, i); }, [cues, time]);
  const exportLabel = tab === 'trim' ? 'Export the selection' : tab === 'crop' ? 'Export the cropped video' : subMode === 'burn' ? 'Export with burned-in subtitles' : 'Export with a subtitle track';
  const trimSwitch = (
    <label className="flex items-start justify-between gap-3"><span><span className="block text-xs text-fg">Also trim to the In and Out points</span><span className="block text-2xs text-fg-subtle">Uses the range set on the Trim tab ({stamp(range[0], 2)} to {stamp(range[1], 2)}).</span></span>
      <Switch checked={alsoTrim} onChange={(v) => { setAlsoTrim(v); setResult(null); }} /></label>
  );

  return (
    <div className="flex h-full min-h-0" {...drop}>
      <input ref={picker} type="file" hidden accept="video/*,.mkv,.mov,.avi,.webm,.flv,.wmv,.m4v,.ts" onChange={(e) => { open([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <input ref={subPicker} type="file" hidden accept=".srt,.vtt,text/vtt" aria-label="Subtitle file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void loadSubs(f); e.target.value = ''; }} />
      <div className="flex w-60 shrink-0 flex-col border-r border-line bg-canvas/40 md:w-72">
        <PaneHead title="Edit" />
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
          <Segmented className="w-full [&>button]:flex-1" value={tab} onChange={(v) => { if (!busy) { setTab(v); setResult(null); } }} items={[{ value: 'trim', label: 'Trim' }, { value: 'crop', label: 'Crop' }, { value: 'subs', label: 'Subtitles' }]} />
          <div className="text-2xs text-fg-subtle">{tab === 'trim'
            ? 'Drag the two handles on the timeline, or move the playhead and press I and O. Arrow keys step one frame; Space plays the selection.'
            : tab === 'crop' ? 'Drag the box on the picture, or its corners and edges. Pick a shape to lock the proportions.'
            : 'Load an .srt or .vtt file to see the subtitles over the video. Shift them until they match the speech, then burn them in or add them as a track.'}</div>

          {file && (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-raised/60 p-2">
              <Icon name="Film" size={14} className="shrink-0 text-fg-subtle" />
              <div className="min-w-0 flex-1"><div className="truncate text-xs text-fg">{file.name}</div>
                <div className="font-mono text-2xs text-fg-subtle">{vw ? `${vw} x ${vh}` : ''}{knownFps ? ` · ${+fps.toFixed(2)} fps` : ''} · {formatBytes(file.size)}</div></div>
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
              <Select value={mode} onChange={(v) => { setMode(v as 'precise' | 'fast'); setResult(null); }} choices={[{ value: 'precise', label: 'On the exact frame' }, { value: 'fast', label: 'Fast, no quality loss (nearest keyframe)' }]} />
              <div className="mt-1 text-2xs text-fg-subtle">{mode === 'fast' ? 'Streams are copied untouched, so the start moves back to the keyframe before the In point.'
                : onBackend ? 'Re-encoded at high quality (CRF 18) so the cut lands exactly on the In and Out frames.' : whole === true ? 'Both points are on keyframes: the video will be copied untouched and the cut is still exact.'
                  : whole === false ? 'The points are between keyframes, so the video is re-encoded at high quality to cut on the exact frames.' : 'The cut lands exactly on the In and Out frames. Where both fall on keyframes the video is copied untouched; otherwise it is re-encoded at high quality.'}</div></div>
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
            {trimSwitch}
          </>}

          {file && tab === 'subs' && <>
            <Button className="w-full" onClick={() => subPicker.current?.click()}><Icon name="Captions" size={13} />{subs ? 'Load a different subtitle file' : 'Load subtitles (.srt or .vtt)'}</Button>
            {subs && <>
              <div className="rounded-lg border border-line bg-raised/60 p-2"><div className="truncate text-xs text-fg">{subs.name}</div>
                <div className="font-mono text-2xs text-fg-subtle">{cues.length.toLocaleString('en-US')} cues{cues.length ? ` · ${stamp(cues[0].start, 1)} to ${stamp(cues.reduce((m, c) => Math.max(m, c.end), 0), 1)}` : ''}</div>
                {subs.warnings.map((w) => <div key={w} className="mt-1 text-2xs text-warn">{w}</div>)}</div>
              <div className="flex gap-2">
                <Num label="Shift" unit="s" value={subShift} min={-36000} max={36000} step={0.1} onChange={(v) => { setSubShift(+v.toFixed(3)); setResult(null); }} />
                <div className="flex items-end gap-1 pb-px">
                  <Button onClick={() => { setSubShift((s) => +(s - 0.1).toFixed(3)); setResult(null); }} aria-label="Subtitles 0.1 seconds earlier">-0.1</Button>
                  <Button onClick={() => { setSubShift((s) => +(s + 0.1).toFixed(3)); setResult(null); }} aria-label="Subtitles 0.1 seconds later">+0.1</Button>
                </div>
              </div>
              <div><div className="mb-1 text-xs text-fg-muted">Speed correction</div>
                <Select value={subFps} onChange={(v) => { setSubFps(v); setResult(null); }} choices={FPS_PRESETS.map(({ value, label }) => ({ value, label }))} /></div>
              <div><div className="mb-1 text-xs text-fg-muted">Add them</div>
                <Segmented className="w-full [&>button]:flex-1" value={subMode} onChange={(v) => { setSubMode(v); setResult(null); }} items={[{ value: 'burn', label: 'Burned in' }, { value: 'soft', label: 'As a track' }]} />
                <div className="mt-1 text-2xs text-fg-subtle">{subMode === 'burn' ? 'Drawn into the picture: always visible, in every player. The video is re-encoded.' : `A separate track the viewer can switch on and off. Nothing is re-encoded.${!onBackend && file && outExt(file.name) === 'mov' ? ' On this device a MOV becomes an MP4.' : ''}`}</div></div>
              {subMode === 'burn' ? <>
                <label className="block"><span className="mb-1 flex justify-between text-xs text-fg-muted"><span>Text size</span><span className="font-mono text-fg">{(subStyle.size * 100).toFixed(1)}% of height</span></span>
                  <input type="range" min={2} max={12} step={0.5} value={subStyle.size * 100} onChange={(e) => { setSubStyle((s) => ({ ...s, size: Number(e.target.value) / 100 })); setResult(null); }} className="h-7 w-full accent-[rgb(var(--accent))]" aria-label="Subtitle text size" /></label>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1"><Select value={subStyle.position} onChange={(v) => { setSubStyle((s) => ({ ...s, position: v as 'top' | 'bottom' })); setResult(null); }} choices={[{ value: 'bottom', label: 'At the bottom' }, { value: 'top', label: 'At the top' }]} /></div>
                  <label className="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted">Box<Switch checked={subStyle.box} onChange={(v) => { setSubStyle((s) => ({ ...s, box: v })); setResult(null); }} /></label>
                </div>
              </> : <label className="block"><span className="mb-1 block text-xs text-fg-muted">Language code</span>
                <TextInput value={subLang} maxLength={3} placeholder="eng" aria-label="Subtitle language code" onChange={(e) => { setSubLang(e.target.value.replace(/[^a-zA-Z]/g, '')); setResult(null); }} />
                <span className="mt-1 block text-2xs text-fg-subtle">Three letters (eng, spa, fra, deu). Players show it in their subtitle menu.</span></label>}
              {trimSwitch}
              <div className="flex gap-1.5">
                <Button className="flex-1" onClick={() => downloadText(serialise(cues, 'srt'), rename(subs.name, subShift || subFps !== '1' ? '-shifted' : '', 'srt'), 'application/x-subrip')}>Save as .srt</Button>
                <Button className="flex-1" onClick={() => downloadText(serialise(cues, 'vtt'), rename(subs.name, subShift || subFps !== '1' ? '-shifted' : '', 'vtt'), 'text/vtt')}>Save as .vtt</Button>
              </div>
              <div className="max-h-56 overflow-auto rounded-lg border border-line scroll-thin" role="list" aria-label="Subtitle cues">
                {cues.slice(Math.max(0, cueIndex - 40), cueIndex + 160).map((c, k) => { const i = Math.max(0, cueIndex - 40) + k, on = c.start <= time && c.end > time; return (
                  <button key={`${i}:${c.start}`} type="button" role="listitem" onClick={() => { video.current?.pause(); seek(c.start + 0.001); }}
                    className={cn('flex w-full gap-2 border-b border-line px-2 py-1 text-left text-2xs last:border-b-0 hover:bg-hover', on && 'bg-accent/10')}>
                    <span className="w-14 shrink-0 font-mono text-fg-subtle">{stamp(c.start, 1)}</span><span className={cn('min-w-0 truncate', on ? 'text-fg' : 'text-fg-muted')}>{c.text.replace(/<[^>]+>/g, '').replace(/\n/g, ' / ')}</span>
                  </button>); })}
              </div>
            </>}
          </>}

          {file && <div>
            <div className="mb-1 text-xs text-fg-muted">Engine</div>
            <Select value={pref} onChange={(v) => { setPref(v as EnginePref); setResult(null); setError(''); }} choices={ENGINE_CHOICES} />
            <div className={cn('mt-1 text-2xs', now.problem ? 'text-warn' : 'text-fg-subtle')}>{now.problem || (now.choice ? `${now.choice.engine === 'device' ? 'This device.' : 'Backend (ffmpeg).'} ${now.choice.reason}` : 'Reading the file on this device.')}</div>
          </div>}

          {file && offline && now.choice?.engine !== 'device' && <div className="rounded-lg border border-warn/30 bg-warn/[0.07] p-2.5 text-2xs text-fg-muted">The Devvy backend is offline. You can look through the video, but the thumbnail strip and Export need the backend (ffmpeg){now.choice?.fellBack ? ` for this file: ${now.choice.reason}` : '.'}
            <Button className="mt-2 w-full" onClick={() => file && sendToBackend(file)}>Try again</Button></div>}
        </div>
        <div className="shrink-0 space-y-2 border-t border-line bg-panel p-2">
          {busy && status && <JobBar status={status} title={tab === 'trim' ? 'Trimming' : tab === 'crop' ? 'Cropping' : 'Adding subtitles'} onCancel={() => abort.current?.abort()} className="shadow-none" />}
          {uploading && !busy && <div className="flex items-center gap-2 text-2xs text-fg-subtle"><Icon name="LoaderCircle" size={12} className="animate-spin" />Sending the file to the backend and checking it</div>}
          <Button variant="primary" size="md" className="w-full" disabled={!canExport} onClick={exportNow}>
            <Icon name={busy ? 'LoaderCircle' : 'Download'} size={14} className={busy ? 'animate-spin' : ''} />{exportLabel}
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
              <div className="mt-1 text-xs text-fg-subtle">or click to browse. It plays here for editing and is exported on this device when it can be, otherwise by the Devvy backend on this machine.</div></div>
            <ReopenNote names={reopen} />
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
              {tab === 'subs' && shownCues.length > 0 && box.h > 0 && (
                <div className="pointer-events-none absolute inset-x-0 flex flex-col items-center px-[5%] text-center" aria-live="off" data-testid="subtitle-preview"
                  style={{ [subStyle.position === 'top' ? 'top' : 'bottom']: `${subStyle.margin * 100}%`, fontSize: Math.max(8, box.h * subStyle.size), lineHeight: 1.25, color: subStyle.color, fontWeight: subStyle.bold ? 700 : 500,
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, "Noto Sans", sans-serif', textShadow: subStyle.box ? 'none' : `0 0 0.12em ${subStyle.outline}, 0.06em 0.06em 0.02em ${subStyle.outline}, -0.06em -0.06em 0.02em ${subStyle.outline}, 0.06em -0.06em 0.02em ${subStyle.outline}, -0.06em 0.06em 0.02em ${subStyle.outline}` }}>
                  {shownCues.flatMap((c, ci) => cueLines(c.text).map((line, li) => (
                    <div key={`${ci}:${li}`} style={subStyle.box ? { background: 'rgba(0,0,0,0.6)', padding: '0 0.3em' } : undefined}>
                      {line.map((r, ri) => <span key={ri} style={{ fontStyle: r.italic ? 'italic' : undefined, fontWeight: r.bold ? 700 : undefined, textDecoration: r.underline ? 'underline' : undefined, whiteSpace: 'pre-wrap' }}>{r.text}</span>)}
                    </div>)))}
                </div>
              )}
            </div>
            {!playable && up && <div className="absolute left-2 top-2"><Badge tone="warn">Frame preview</Badge></div>}
          </div>

          <div className="shrink-0 border-t border-line bg-panel px-3 pb-2 pt-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <IconButton label="Back one frame" keys="←" icon="ChevronLeft" onClick={() => { video.current?.pause(); seek(time - one); }} />
              <IconButton label={playing ? 'Pause' : tab === 'trim' ? 'Play the selection' : 'Play'} keys="Space" icon={playing ? 'Pause' : 'Play'} disabled={!playable} onClick={() => play(tab === 'trim')} />
              <IconButton label="Forward one frame" keys="→" icon="ChevronRight" onClick={() => { video.current?.pause(); seek(time + one); }} />
              <IconButton label="Go to the In point" icon="ArrowLeftToLine" onClick={() => seek(range[0])} />
              <IconButton label="Go to the Out point" icon="ArrowRightToLine" onClick={() => seek(range[1] - one)} />
              <span className="ml-1 font-mono text-2xs tabular-nums text-fg-muted">{stamp(time)} <span className="text-fg-subtle">/ {stamp(duration)}</span></span>
              <span className="ml-auto hidden font-mono text-2xs tabular-nums text-fg-subtle sm:inline" title="Hours : minutes : seconds : frames">{timecode(time, fps)} · frame {Math.round(time * fps).toLocaleString('en-US')}</span>
              <span className="ml-auto flex items-center">
                <IconButton label="Zoom out" keys="-" icon="ZoomOut" disabled={!zoomed} onClick={() => zoomBy(0.5)} />
                <IconButton label="Zoom in" keys="+" icon="ZoomIn" disabled={!duration || view.span <= 8 * one + 1e-9} onClick={() => zoomBy(2)} />
                <IconButton label="Zoom to the selection" icon="ScanSearch" disabled={!duration || full} onClick={() => setView(frameView(range[0], range[1], duration))} />
                <IconButton label="Show the whole video" keys="0" icon="Maximize2" disabled={!zoomed} onClick={() => setView({ start: 0, span: duration })} />
              </span>
            </div>
            <div className="relative mt-1 h-3.5 select-none overflow-hidden font-mono text-[9px] text-fg-subtle" aria-hidden>
              {ticks.map((t) => <span key={t} className="absolute top-0 border-l border-line-strong pl-1" style={{ left: `${at(t)}%` }}>{stamp(t, view.span < 5 ? 2 : view.span < 60 ? 1 : 0)}</span>)}
            </div>
            <div ref={lane} className="relative h-14 touch-none select-none overflow-hidden rounded-md border border-line bg-raised" onPointerDown={(e) => onLaneDown(e, 'head')} onPointerMove={onLaneMove}
              onPointerUp={() => { laneDrag.current = null; }} onPointerCancel={() => { laneDrag.current = null; }} role="group" aria-label={`Timeline, showing ${stamp(view.start, 2)} to ${stamp(view.start + view.span, 2)}`}>
              {strip && <img src={strip.url} alt="" draggable={false} className="pointer-events-none absolute inset-y-0 h-full max-w-none" style={{ left: `${at(strip.start)}%`, width: `${view.span > 0 ? strip.span / view.span * 100 : 100}%` }} />}
              {tab === 'subs' && cues.filter((c) => c.end >= view.start && c.start <= view.start + view.span).slice(0, 400).map((c, i) => (
                <div key={`${i}:${c.start}`} className="pointer-events-none absolute top-0 h-1.5 rounded-sm bg-warn/80" style={{ left: `${Math.max(0, at(c.start))}%`, width: `${Math.max(0.15, Math.min(100, at(c.end)) - Math.max(0, at(c.start)))}%` }} />))}
              <div className="pointer-events-none absolute inset-y-0 left-0 bg-black/65" style={{ width: pct(range[0]) }} />
              <div className="pointer-events-none absolute inset-y-0 right-0 bg-black/65" style={{ left: pct(range[1]) }} />
              <div className="pointer-events-none absolute inset-y-0 border-y-2 border-accent" style={{ left: pct(range[0]), right: `${100 - parseFloat(pct(range[1]))}%` }} />
              {(['in', 'out'] as const).map((h) => { const t = range[h === 'in' ? 0 : 1]; return (
                <div key={h} role="slider" aria-label={h === 'in' ? 'In point' : 'Out point'} aria-valuemin={0} aria-valuemax={+duration.toFixed(3)} aria-valuenow={+t.toFixed(3)} aria-valuetext={stamp(t)}
                  onPointerDown={(e) => onLaneDown(e, h)} style={{ left: `${at(t)}%`, display: inView(t) ? undefined : 'none' }}
                  className={cn('absolute inset-y-0 z-10 flex w-3 cursor-ew-resize items-center justify-center bg-accent', h === 'in' ? 'rounded-r-sm' : '-translate-x-full rounded-l-sm')}>
                  <div className="h-5 w-0.5 rounded bg-accent-fg/80" />
                </div>); })}
              {inView(time) && <div className="pointer-events-none absolute inset-y-0 z-20 w-px bg-warn" style={{ left: `${at(time)}%` }}><div className="absolute -left-[4px] -top-px h-0 w-0 border-x-[4.5px] border-t-[7px] border-x-transparent border-t-warn" /></div>}
            </div>
            {zoomed && (
              <div className="relative mt-1 h-2 touch-none rounded-full bg-raised" role="scrollbar" aria-label="Timeline scroll" aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={+(duration - view.span).toFixed(3)} aria-valuenow={+view.start.toFixed(3)}
                onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.setPointerCapture(e.pointerId);
                  const thumbLeft = view.start / duration * r.width, thumbW = view.span / duration * r.width, x = e.clientX - r.left;
                  const start = x >= thumbLeft && x <= thumbLeft + thumbW ? view.start : clampView({ span: view.span, start: x / r.width * duration - view.span / 2 }, duration).start;
                  setView((v) => ({ ...v, start })); scrollDrag.current = { x: e.clientX, start, width: r.width }; }}
                onPointerMove={(e) => { const d = scrollDrag.current; if (d) setView((v) => clampView({ span: v.span, start: d.start + (e.clientX - d.x) / Math.max(1, d.width) * duration }, duration)); }}
                onPointerUp={() => { scrollDrag.current = null; }} onPointerCancel={() => { scrollDrag.current = null; }}>
                <div className="absolute inset-y-0 cursor-grab rounded-full bg-fg-subtle/60 hover:bg-fg-subtle" style={{ left: `${view.start / duration * 100}%`, width: `${Math.max(2, view.span / duration * 100)}%` }} />
              </div>
            )}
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
