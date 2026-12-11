import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { api } from '~/platform/api';
import { Badge, Button, Empty, Icon, Segmented, Select, Switch } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { oneOf, pickOpts, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, download, formatBytes } from '~/lib/util';
import { trim as trimPcm } from './_dsp';
import { decodeFile } from './_audio';
import { TimeField } from './_fields';
import { isAbort, isOffline, runJob, type JobStatus } from './_jobs';
import { deviceCaps } from './_device';
import { audioFormatBlocker, NO_CAPS, type DeviceCaps } from './_engine';
import { JobBar, saveAudio } from './_progress';
import { captureGuide, countdownSteps, coverSource, detectPlatform, deviceChoices, explainError, KIND_BY_SLUG, missingApi, noSystemSound, pickMime, pipRect, recordingName, saveChoices, saveNote, savePlan, systemSoundHint, timer, type Captured, type Corner, type RecKind } from './_recorder';
import { wavBlob } from './_wav';
import { stamp } from './_wave';

type Status = 'idle' | 'starting' | 'countdown' | 'recording' | 'paused' | 'done';
interface Take { blob: Blob; url: string; name: string; ms: number; kind: RecKind; mime: string }
interface Prefs { systemAudio: boolean; mic: boolean; camMic: boolean; quality: string; micId: string; camId: string; pip: boolean; pipCorner: Corner; pipSize: string; pipCircle: boolean;
  countdown: string; clean: boolean; mirror: boolean; fps: string; saveVideo: string; saveVoice: string }

const PREFS_KEY = 'devvy:recorders:prefs';
const DEFAULTS: Prefs = { systemAudio: true, mic: false, camMic: true, quality: '720', micId: '', camId: '', pip: false, pipCorner: 'br', pipSize: '0.28', pipCircle: true,
  countdown: '3', clean: true, mirror: true, fps: '30', saveVideo: 'mp4', saveVoice: 'mp3' };
const loadPrefs = (): Prefs => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') }; } catch { return DEFAULTS; } };
const KINDS: { value: RecKind; label: string; icon: string; idle: string }[] = [
  { value: 'screen', label: 'Screen', icon: 'Monitor', idle: 'Press Start, then pick a screen, window or tab to record.' },
  { value: 'webcam', label: 'Webcam', icon: 'Video', idle: 'Press Start to turn the camera on and begin recording.' },
  { value: 'voice', label: 'Voice', icon: 'Mic', idle: 'Press Start to record from the microphone.' },
];
const stopStream = (s: MediaStream | null | undefined) => s?.getTracks().forEach((t) => t.stop());
const exact = (id: string) => (id ? { deviceId: { exact: id } } : {});

/** A steady tick that keeps running when the tab is in the background (page timers are slowed there, worker timers are not). */
function steadyTimer(fps: number, fn: () => void): () => void {
  try {
    const src = `let t=setInterval(()=>postMessage(0),${Math.round(1000 / fps)});onmessage=()=>{clearInterval(t);close();}`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = fn;
    return () => { w.postMessage(0); w.terminate(); URL.revokeObjectURL(url); };
  } catch {
    const t = setInterval(fn, 1000 / fps);
    return () => clearInterval(t);
  }
}

async function liveVideo(stream: MediaStream): Promise<HTMLVideoElement> {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.srcObject = stream;
  await v.play().catch(() => { /* starts when frames arrive */ });
  return v;
}

export default function RecorderView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [kind, setKind] = useState<RecKind>(() => oneOf(s0?.kind, KINDS.map((k) => k.value), KIND_BY_SLUG[entry ?? ''] ?? 'screen'));
  // Saved settings apply over this device's own; the chosen microphone and camera belong to the device and are not saved.
  const [prefs, setPrefsState] = useState<Prefs>(() => { const p = loadPrefs(); return s0 ? { ...pickOpts(p, s0.prefs), micId: p.micId, camId: p.camId } : p; });
  const { micId: _mic, camId: _cam, ...shared } = prefs;
  useScreenState(tabId, { kind, prefs: shared });
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const platform = useMemo(() => detectPlatform(typeof navigator !== 'undefined' ? navigator.userAgent : '', typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window, typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0), []);
  const guide = useMemo(() => captureGuide(platform.os, platform.browser), [platform]);
  const [caps, setCaps] = useState<DeviceCaps>(NO_CAPS);
  useEffect(() => { let live = true; void deviceCaps().then((c) => { if (live) setCaps(c); }); return () => { live = false; }; }, []);
  const [elapsed, setElapsed] = useState(0);
  const [count, setCount] = useState(0);
  const [take, setTake] = useState<Take | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [job, setJob] = useState<JobStatus | null>(null);
  const [saving, setSaving] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const takeRef = useRef<HTMLMediaElement | null>(null);
  const meterRef = useRef<HTMLCanvasElement>(null);
  const saveAbort = useRef<AbortController | null>(null);
  // Everything a live recording owns, so it can be torn down from anywhere.
  const live = useRef<{ recorder?: MediaRecorder; streams: MediaStream[]; audioCtx?: AudioContext; analyser?: AnalyserNode; raf?: number; tick?: number; stopDraw?: () => void; cancelled?: boolean; startedAt: number; banked: number }>({ streams: [], startedAt: 0, banked: 0 });

  const setPrefs = (patch: Partial<Prefs>) => setPrefsState((p) => { const next = { ...p, ...patch }; try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* private mode */ } return next; });
  const busy = status === 'starting' || status === 'countdown' || status === 'recording' || status === 'paused';
  const unavailable = useMemo(() => missingApi(kind, {
    mediaDevices: typeof navigator !== 'undefined' ? navigator.mediaDevices : null,
    MediaRecorder: typeof MediaRecorder !== 'undefined' ? MediaRecorder : undefined,
    secure: typeof window !== 'undefined' ? window.isSecureContext : undefined,
  }), [kind]);

  const refreshDevices = useCallback(async () => {
    try { setDevices(await navigator.mediaDevices.enumerateDevices()); } catch { /* not available */ }
  }, []);
  useEffect(() => {
    void refreshDevices();
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    md?.addEventListener?.('devicechange', refreshDevices);
    return () => md?.removeEventListener?.('devicechange', refreshDevices);
  }, [refreshDevices]);
  const mics = useMemo(() => deviceChoices(devices, 'audioinput'), [devices]);
  const cams = useMemo(() => deviceChoices(devices, 'videoinput'), [devices]);
  const unnamed = devices.length > 0 && devices.every((d) => !d.label);

  const release = useCallback(() => {
    const l = live.current;
    if (l.raf) cancelAnimationFrame(l.raf);
    if (l.tick) clearInterval(l.tick);
    l.stopDraw?.();
    l.streams.forEach(stopStream);
    void l.audioCtx?.close().catch(() => {});
    live.current = { streams: [], startedAt: 0, banked: 0 };
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => () => { const r = live.current.recorder; live.current.cancelled = true; if (r && r.state !== 'inactive') { r.ondataavailable = null; r.onstop = null; try { r.stop(); } catch { /* already stopped */ } } release(); saveAbort.current?.abort(); }, [release]);
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  const currentMs = () => live.current.banked + (live.current.startedAt ? performance.now() - live.current.startedAt : 0);

  const drawMeter = useCallback(() => {
    const l = live.current, canvas = meterRef.current;
    if (!l.analyser || !canvas) { l.raf = requestAnimationFrame(drawMeter); return; }
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width = canvas.clientWidth * devicePixelRatio, h = canvas.height = canvas.clientHeight * devicePixelRatio;
    const data = new Uint8Array(l.analyser.fftSize);
    l.analyser.getByteTimeDomainData(data);
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 2 * devicePixelRatio;
    ctx.strokeStyle = getComputedStyle(canvas).color;
    ctx.beginPath();
    let peak = 0;
    for (let i = 0; i < data.length; i++) { const x = i / (data.length - 1) * w, y = data[i] / 255 * h; peak = Math.max(peak, Math.abs(data[i] - 128) / 128); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
    // Level bar along the bottom; it turns red close to clipping.
    ctx.fillStyle = peak > 0.95 ? '#ef4444' : ctx.strokeStyle;
    ctx.fillRect(0, h - 4 * devicePixelRatio, w * Math.min(1, peak), 4 * devicePixelRatio);
    l.raf = requestAnimationFrame(drawMeter);
  }, []);

  /** Draw the screen with the webcam on top into a canvas, and return the canvas as a video track. */
  async function composite(display: MediaStream, cam: MediaStream, fps: number): Promise<MediaStreamTrack> {
    const [screenEl, camEl] = await Promise.all([liveVideo(display), liveVideo(cam)]);
    const set = display.getVideoTracks()[0].getSettings();
    const canvas = document.createElement('canvas');
    canvas.width = set.width || screenEl.videoWidth || 1920; canvas.height = set.height || screenEl.videoHeight || 1080;
    const g = canvas.getContext('2d')!;
    const draw = () => {
      if (screenEl.videoWidth && (screenEl.videoWidth !== canvas.width || screenEl.videoHeight !== canvas.height)) { canvas.width = screenEl.videoWidth; canvas.height = screenEl.videoHeight; }
      g.drawImage(screenEl, 0, 0, canvas.width, canvas.height);
      if (!camEl.videoWidth) return;
      const p = prefsRef.current;
      const r = pipRect(canvas.width, canvas.height, p.pipCorner, Number(p.pipSize) || 0.28, p.pipCircle, camEl.videoWidth / camEl.videoHeight);
      const s = coverSource(camEl.videoWidth, camEl.videoHeight, r.w, r.h);
      g.save();
      g.beginPath();
      if (p.pipCircle) g.arc(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, 0, Math.PI * 2); else g.roundRect(r.x, r.y, r.w, r.h, Math.round(r.h * 0.08));
      g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = canvas.height * 0.02; g.fillStyle = '#000'; g.fill(); g.shadowBlur = 0;
      g.clip();
      // Mirrored, the way people expect to see themselves.
      g.translate(r.x + r.w, r.y); g.scale(-1, 1);
      g.drawImage(camEl, s.sx, s.sy, s.sw, s.sh, 0, 0, r.w, r.h);
      g.restore();
      g.lineWidth = Math.max(2, canvas.height * 0.004); g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.beginPath();
      if (p.pipCircle) g.arc(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, 0, Math.PI * 2); else g.roundRect(r.x, r.y, r.w, r.h, Math.round(r.h * 0.08));
      g.stroke();
    };
    draw();
    const stopTimer = steadyTimer(fps, draw);
    live.current.stopDraw = () => { stopTimer(); screenEl.srcObject = null; camEl.srcObject = null; };
    return canvas.captureStream(fps).getVideoTracks()[0];
  }
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  async function start() {
    setError(''); setNotice('');
    if (unavailable) { setError(unavailable); return; }
    setStatus('starting');
    const l = live.current;
    l.cancelled = false;
    try {
      const md = navigator.mediaDevices;
      const height = Number(prefs.quality) || 720, fps = Number(prefs.fps) || 30;
      const micAudio = { ...exact(prefs.micId), echoCancellation: prefs.clean, noiseSuppression: prefs.clean, autoGainControl: prefs.clean };
      let recordStream: MediaStream;
      const audioSources: MediaStream[] = [];
      const notes: string[] = [];
      if (kind === 'screen') {
        // The extra hints ask Chromium to offer tab and system sound and to keep playing it locally; other browsers ignore them.
        const display = await md.getDisplayMedia({ video: { frameRate: fps }, audio: prefs.systemAudio ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } as MediaTrackConstraints : false,
          systemAudio: prefs.systemAudio ? 'include' : 'exclude', surfaceSwitching: 'include', selfBrowserSurface: 'exclude' } as DisplayMediaStreamOptions);
        l.streams.push(display);
        if (display.getAudioTracks().length) audioSources.push(display);
        else if (prefs.systemAudio) notes.push(noSystemSound(platform.os, platform.browser));
        if (prefs.mic) {
          try { const mic = await md.getUserMedia({ audio: micAudio }); l.streams.push(mic); audioSources.push(mic); }
          catch (e) { notes.push(`Recording without the microphone. ${explainError(e, 'voice')}`); }
        }
        let videoTrack: MediaStreamTrack = display.getVideoTracks()[0];
        if (prefs.pip) {
          try {
            const cam = await md.getUserMedia({ video: { ...exact(prefs.camId), height: { ideal: 480 }, frameRate: { ideal: 30 } } });
            l.streams.push(cam);
            videoTrack = await composite(display, cam, fps);
          } catch (e) { notes.push(`Recording without the webcam picture. ${explainError(e, 'webcam')}`); }
        }
        recordStream = new MediaStream([videoTrack]);
        // The browser's own "Stop sharing" button ends the screen track.
        display.getVideoTracks()[0]?.addEventListener('ended', () => finish());
      } else if (kind === 'webcam') {
        const cam = await md.getUserMedia({ video: { ...exact(prefs.camId), height: { ideal: height }, frameRate: { ideal: fps } }, audio: prefs.camMic ? micAudio : false });
        l.streams.push(cam);
        if (cam.getAudioTracks().length) audioSources.push(cam);
        recordStream = new MediaStream(cam.getVideoTracks());
      } else {
        const mic = await md.getUserMedia({ audio: micAudio });
        l.streams.push(mic); audioSources.push(mic);
        recordStream = new MediaStream();
      }
      void refreshDevices();   // device names become available once permission is granted
      if (notes.length) setNotice(notes.join(' '));

      // Mix every sound source into one track (a recording can only hold one), and feed the level display.
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (audioSources.length && Ctx) {
        const ac = new Ctx();
        l.audioCtx = ac;
        void ac.resume().catch(() => {});
        const dest = ac.createMediaStreamDestination();
        const analyser = ac.createAnalyser();
        analyser.fftSize = 1024;
        for (const s of audioSources) { const src = ac.createMediaStreamSource(new MediaStream(s.getAudioTracks())); src.connect(dest); src.connect(analyser); }
        l.analyser = analyser;
        if (audioSources.length > 1) dest.stream.getAudioTracks().forEach((t) => recordStream.addTrack(t));
        else audioSources[0].getAudioTracks().forEach((t) => recordStream.addTrack(t));
      } else {
        audioSources.forEach((s) => s.getAudioTracks().forEach((t) => recordStream.addTrack(t)));
      }

      if (kind !== 'voice' && videoRef.current) { videoRef.current.srcObject = recordStream; void videoRef.current.play().catch(() => {}); }
      if (l.analyser) l.raf = requestAnimationFrame(drawMeter);

      // Countdown, with the preview already live so the shot can be framed.
      const steps = countdownSteps(Number(prefs.countdown) || 0);
      if (steps.length) {
        setStatus('countdown');
        for (const n of steps) {
          setCount(n);
          await new Promise((r) => setTimeout(r, 1000));
          if (l.cancelled) { release(); setStatus(take ? 'done' : 'idle'); return; }
        }
      }

      const mime = pickMime(kind, (t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(recordStream, { ...(mime ? { mimeType: mime } : {}), ...(kind === 'voice' ? { audioBitsPerSecond: 128_000 } : { videoBitsPerSecond: kind === 'screen' ? 8_000_000 : height >= 1080 ? 6_000_000 : 3_500_000, audioBitsPerSecond: 128_000 }) });
      const chunks: Blob[] = [];
      const recKind = kind;
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = (e) => { setError(explainError((e as unknown as { error?: unknown }).error ?? e, recKind)); };
      recorder.onstop = () => {
        const ms = currentMs();
        const type = recorder.mimeType || mime || (recKind === 'voice' ? 'audio/webm' : 'video/webm');
        const blob = new Blob(chunks, { type });
        release();
        if (!blob.size) { setStatus('idle'); setError('Nothing was recorded. Try again and record for at least a second.'); return; }
        setTake({ blob, url: URL.createObjectURL(blob), name: recordingName(recKind, type), ms, kind: recKind, mime: type });
        setRange([0, ms / 1000]);
        setStatus('done');
      };
      l.recorder = recorder;
      recorder.start(1000);
      l.startedAt = performance.now(); l.banked = 0;
      setElapsed(0);
      l.tick = window.setInterval(() => setElapsed(currentMs()), 250);
      if (take) setTake(null);
      setStatus('recording');
    } catch (e) {
      release();
      setStatus(take ? 'done' : 'idle');
      setError(explainError(e, kind));
    }
  }

  function finish() {
    const l = live.current, r = l.recorder;
    if (!r) { l.cancelled = true; return; }   // still counting down
    if (r.state !== 'inactive') { if (l.startedAt) { l.banked += performance.now() - l.startedAt; l.startedAt = 0; } r.stop(); }
  }
  function togglePause() {
    const l = live.current, r = l.recorder;
    if (!r) return;
    if (r.state === 'recording') { r.pause(); l.banked += performance.now() - l.startedAt; l.startedAt = 0; setElapsed(l.banked); setStatus('paused'); }
    else if (r.state === 'paused') { r.resume(); l.startedAt = performance.now(); setStatus('recording'); }
  }
  function discard() { saveAbort.current?.abort(); setTake(null); setStatus('idle'); setElapsed(0); setError(''); setNotice(''); }

  // ---------------------------------------------------------------- reviewing and saving a take

  const total = take ? take.ms / 1000 : 0;
  const trimmed = !!take && (range[0] > 0.01 || range[1] < total - 0.01);
  const choices = take ? saveChoices(take.kind, take.mime, trimmed) : [];
  const choiceKey = take?.kind === 'voice' ? 'saveVoice' : 'saveVideo';
  const choice = choices.find((c) => c.value === prefs[choiceKey]) ?? choices[0];

  // A voice recording can be encoded as M4A, Opus or FLAC here when this browser has that encoder: nothing is uploaded.
  const deviceVoice = !!take && take.kind === 'voice' && !!choice && ['m4a', 'opus', 'flac'].includes(choice.value) && !audioFormatBlocker(choice.value, caps);

  const previewRange = () => {
    const el = takeRef.current;
    if (!el) return;
    el.currentTime = range[0];
    void el.play().catch(() => {});
  };
  const onTakeTime = () => { const el = takeRef.current; if (el && trimmed && !el.paused && el.currentTime >= range[1]) el.pause(); };

  async function save() {
    if (!take || !choice) return;
    setError(''); setNotice('');
    const base = take.name.replace(/\.[^.]+$/, '');
    const plan = savePlan(take.kind, choice.value, range[0], range[1], total);
    const ac = new AbortController();
    saveAbort.current = ac;
    setSaving(true);
    try {
      if (take.kind === 'voice' && choice.value === 'wav') {
        // Decoded, trimmed and written on this device.
        let pcm = await decodeFile(new File([take.blob], take.name, { type: take.mime }));
        if (trimmed) pcm = trimPcm(pcm, range[0], range[1]);
        download(wavBlob(pcm, 16), `${base}.wav`);
      } else if (deviceVoice) {
        // Decoded, trimmed and encoded on this device; saveAudio hands over to the backend only if the encoder fails.
        let pcm = await decodeFile(new File([take.blob], take.name, { type: take.mime }));
        if (trimmed) pcm = trimPcm(pcm, range[0], range[1]);
        const saved = await saveAudio({ api, signal: ac.signal, opt: { format: choice.value, quality: choice.value === 'opus' ? '96' : '192', depth: '16' }, onProgress: setJob }, pcm, `${base}.wav`, trimmed ? '-trim' : '');
        download(saved.blob, saved.filename);
        if (saved.note) setNotice(saved.note);
      } else if (!plan) {
        download(take.blob, take.name);
      } else {
        const { blob, status: st } = await runJob(api, plan.op, { file: new File([take.blob], take.name, { type: take.mime }) }, plan.params, { signal: ac.signal, onProgress: setJob });
        download(blob, `${base}${trimmed ? '-trim' : ''}.${st.filename?.split('.').pop() ?? choice.ext}`);
      }
    } catch (e) {
      if (isAbort(e)) return;
      if (isOffline(e)) setError(`The Devvy backend is offline, so this recording cannot be ${trimmed ? 'trimmed or ' : ''}converted right now. Choose "As recorded"${trimmed ? ' and press Reset to keep the full length,' : ''} to download it as it is${take.kind === 'voice' ? ', or WAV, which is made on this device' : ''}.`);
      else setError((e as Error).message);
    } finally { setSaving(false); setJob(null); }
  }

  const info = KINDS.find((k) => k.value === kind)!;
  const row = (label: string, hint: string, control: React.ReactNode) => (
    <label className="flex items-start justify-between gap-3 py-2">
      <span className="min-w-0"><span className="block text-xs text-fg">{label}</span>{hint && <span className="block text-2xs text-fg-subtle">{hint}</span>}</span>
      <span className="shrink-0 pt-0.5">{control}</span>
    </label>
  );
  const pick = (label: string, value: string, onChange: (v: string) => void, list: { value: string; label: string }[], hint?: string) => (
    <div className="py-2"><div className="mb-1 text-xs text-fg">{label}</div><Select value={list.some((c) => c.value === value) ? value : list[0]?.value ?? ''} onChange={onChange} choices={list} />
      {hint && <div className="mt-1 text-2xs text-fg-subtle">{hint}</div>}</div>
  );
  const mark = (c: Captured) => (c === 'yes' ? <span className="text-accent" title="Recorded">Yes</span> : c === 'option' ? <span className="text-warn" title="Recorded when you turn it on">If ticked</span> : <span className="text-fg-subtle" title="Not recorded">No</span>);
  const micPick = pick('Microphone', prefs.micId, (v) => setPrefs({ micId: v }), mics, unnamed ? 'Names appear after the first recording, once permission is granted.' : undefined);
  const camPick = pick('Camera', prefs.camId, (v) => setPrefs({ camId: v }), cams);

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-60 shrink-0 flex-col border-r border-line bg-canvas/40 md:w-72">
        <PaneHead title="Source" />
        <div className="min-h-0 flex-1 overflow-auto p-3 scroll-thin">
          <Segmented className="w-full [&>button]:flex-1" value={kind} onChange={(v) => { if (!busy) { setKind(v); setError(''); setNotice(''); } }} items={KINDS.map(({ value, label }) => ({ value, label }))} />
          {busy && <div className="mt-1.5 text-2xs text-fg-subtle">Stop the recording to change the source.</div>}
          <div className={cn('mt-3 divide-y divide-line', busy && 'pointer-events-none opacity-50')}>
            {kind === 'screen' && <>
              {row('System sound', systemSoundHint(platform.os, platform.browser), <Switch checked={prefs.systemAudio} onChange={(v) => setPrefs({ systemAudio: v })} />)}
              {row('Microphone', 'Mix your voice into the recording.', <Switch checked={prefs.mic} onChange={(v) => setPrefs({ mic: v })} />)}
              {prefs.mic && micPick}
              {row('Webcam in the corner', 'Picture-in-picture: your camera is drawn over the screen.', <Switch checked={prefs.pip} onChange={(v) => setPrefs({ pip: v })} />)}
              {prefs.pip && <>
                {camPick}
                {pick('Position', prefs.pipCorner, (v) => setPrefs({ pipCorner: v as Corner }), [{ value: 'br', label: 'Bottom right' }, { value: 'bl', label: 'Bottom left' }, { value: 'tr', label: 'Top right' }, { value: 'tl', label: 'Top left' }], 'Position, size and shape can be changed while recording.')}
                {pick('Size', prefs.pipSize, (v) => setPrefs({ pipSize: v }), [{ value: '0.18', label: 'Small' }, { value: '0.28', label: 'Medium' }, { value: '0.4', label: 'Large' }])}
                {row('Round', '', <Switch checked={prefs.pipCircle} onChange={(v) => setPrefs({ pipCircle: v })} />)}
              </>}
              {pick('Frame rate', prefs.fps, (v) => setPrefs({ fps: v }), [{ value: '60', label: '60 fps (smooth motion)' }, { value: '30', label: '30 fps' }, { value: '15', label: '15 fps (smaller file)' }])}
            </>}
            {kind === 'webcam' && <>
              {camPick}
              {pick('Resolution', prefs.quality, (v) => setPrefs({ quality: v }), [{ value: '2160', label: '4K (2160p)' }, { value: '1080', label: '1080p' }, { value: '720', label: '720p' }, { value: '480', label: '480p' }], 'The camera uses the closest size it supports.')}
              {row('Microphone', 'Record sound with the picture.', <Switch checked={prefs.camMic} onChange={(v) => setPrefs({ camMic: v })} />)}
              {prefs.camMic && micPick}
              {row('Mirror the preview', 'The saved video is not mirrored.', <Switch checked={prefs.mirror} onChange={(v) => setPrefs({ mirror: v })} />)}
            </>}
            {kind === 'voice' && micPick}
            {(kind === 'voice' || (kind === 'screen' && prefs.mic) || (kind === 'webcam' && prefs.camMic)) &&
              row('Clean up speech', 'Echo cancellation, noise suppression and automatic gain. Turn off for music or instruments.', <Switch checked={prefs.clean} onChange={(v) => setPrefs({ clean: v })} />)}
            {pick('Countdown', prefs.countdown, (v) => setPrefs({ countdown: v }), [{ value: '0', label: 'None' }, { value: '3', label: '3 seconds' }, { value: '5', label: '5 seconds' }, { value: '10', label: '10 seconds' }])}
          </div>
          {kind === 'screen' && (
            <div className="mt-3 rounded-lg border border-line bg-raised/60 p-2.5" role="region" aria-label="What a screen recording captures here">
              <div className="text-xs font-medium text-fg">What gets recorded</div>
              <div className="text-2xs text-fg-subtle">{guide.title}. This is decided by the browser, not by Devvy.</div>
              {guide.rows.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  <div className="flex gap-2 text-[10px] uppercase tracking-wide text-fg-subtle"><span className="min-w-0 flex-1">You share</span><span className="w-12 text-center">Picture</span><span className="w-12 text-center">Sound</span></div>
                  {guide.rows.map((r) => (
                    <div key={r.what}>
                      <div className="flex items-center gap-2 text-2xs text-fg"><span className="min-w-0 flex-1">{r.what}</span><span className="w-12 text-center">{mark(r.picture)}</span><span className="w-12 text-center">{mark(r.sound)}</span></div>
                      <div className="text-2xs text-fg-subtle">{r.note}</div>
                    </div>
                  ))}
                </div>
              )}
              <ul className="mt-2 list-disc space-y-1 pl-3.5 text-2xs text-fg-subtle">{guide.tips.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          )}
          <div className="mt-3 rounded-lg border border-line bg-raised/60 p-2.5 text-2xs text-fg-subtle">Recordings are made and kept on this device. Converting or trimming a video sends it to the Devvy backend on this machine only.</div>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title={status === 'done' ? 'Recording' : 'Preview'} right={take && status === 'done' ? <Button variant="ghost" onClick={discard}><Icon name="Trash" size={13} />Discard</Button> : undefined}>
          {status === 'recording' && <Badge tone="accent">Recording</Badge>}
          {status === 'paused' && <Badge tone="warn">Paused</Badge>}
          {status === 'countdown' && <Badge tone="info">Get ready</Badge>}
          {take && status === 'done' && <span className="truncate font-mono text-2xs text-fg-subtle">{take.name} · {timer(take.ms)} · {formatBytes(take.blob.size)}</span>}
        </PaneHead>

        {(error || notice) && (
          <div className={cn('m-3 mb-0 flex gap-2.5 rounded-lg border p-3', error ? 'border-danger/30 bg-danger/[0.07]' : 'border-warn/30 bg-warn/[0.07]')}>
            <Icon name={error ? 'CircleAlert' : 'Info'} size={15} className={cn('mt-0.5 shrink-0', error ? 'text-danger' : 'text-warn')} />
            <div className="min-w-0 text-xs text-fg-muted">{error || notice}</div>
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
          {/* Live picture. Kept mounted so the stream can attach as soon as it exists. */}
          <video ref={videoRef} muted playsInline className={cn('max-h-full max-w-full rounded-lg bg-black', (!busy || kind === 'voice' || status === 'starting') && 'hidden', kind === 'webcam' && prefs.mirror && '-scale-x-100')} />
          {(status === 'recording' || status === 'paused' || status === 'countdown') && kind === 'voice' && (
            <div className="flex w-full max-w-xl flex-col items-center gap-3">
              <canvas ref={meterRef} className={cn('h-32 w-full rounded-lg border border-line bg-raised/60', status === 'paused' ? 'text-fg-subtle' : 'text-accent')} />
              <div className="text-2xs text-fg-subtle">{status === 'paused' ? 'Paused' : status === 'countdown' ? 'Microphone is live; recording starts after the countdown' : 'Listening. The bar turns red when the level is too high.'}</div>
            </div>
          )}
          {status === 'countdown' && <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-live="assertive">
            <div className="flex h-28 w-28 items-center justify-center rounded-full bg-black/70 font-mono text-6xl font-semibold text-white">{count}</div></div>}
          {status === 'starting' && <Empty icon="LoaderCircle" title="Waiting for permission" hint="Answer the prompt from your browser or system to continue." />}
          {status === 'idle' && (unavailable
            ? <Empty icon="TriangleExclamationPoint" title={`${info.label} recording is not available here`} hint={unavailable} />
            : <Empty icon={info.icon} title={`${info.label} recorder`} hint={info.idle} />)}
          {status === 'done' && take && (take.kind === 'voice'
            ? <audio ref={(el) => { takeRef.current = el; }} src={take.url} controls onTimeUpdate={onTakeTime} className="w-full max-w-lg" />
            : <video ref={(el) => { takeRef.current = el; }} src={take.url} controls playsInline onTimeUpdate={onTakeTime} className="max-h-full max-w-full rounded-lg bg-black" />)}
        </div>

        {status === 'done' && take && (
          <div className="shrink-0 border-t border-line bg-panel px-3 py-2.5">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex w-56 gap-2">
                <TimeField label="Keep from" value={range[0]} max={total} onChange={(v) => setRange([Math.min(v, range[1] - 0.05), range[1]])} />
                <TimeField label="to" value={range[1]} max={total} onChange={(v) => setRange([range[0], Math.max(v, range[0] + 0.05)])} />
              </div>
              <div className="flex gap-1.5 pb-px">
                <Button onClick={() => { const t = takeRef.current?.currentTime ?? 0; setRange([Math.min(t, range[1] - 0.05), range[1]]); }}>Start here</Button>
                <Button onClick={() => { const t = takeRef.current?.currentTime ?? total; setRange([range[0], Math.max(t, range[0] + 0.05)]); }}>End here</Button>
                <Button variant="ghost" onClick={previewRange}><Icon name="Play" size={12} />Play kept part</Button>
                {trimmed && <Button variant="ghost" onClick={() => setRange([0, total])}>Reset</Button>}
              </div>
              <div className="ml-auto flex items-end gap-2">
                <div className="w-80"><div className="mb-1 text-xs text-fg-muted">Save as</div>
                  <Select value={choice?.value ?? 'original'} onChange={(v) => setPrefs({ [choiceKey]: v } as Partial<Prefs>)} choices={choices.map(({ value, label }) => ({ value, label }))} /></div>
                <Button variant="primary" size="md" disabled={saving} onClick={save}><Icon name={saving ? 'LoaderCircle' : 'Download'} size={14} className={saving ? 'animate-spin' : ''} />Save</Button>
              </div>
            </div>
            <div className="mt-1.5 text-2xs text-fg-subtle">
              {trimmed ? `Keeping ${stamp(range[1] - range[0], 1)} of ${stamp(total, 1)}. ` : 'Pause the player where the recording should start or end, then press Start here or End here. '}
              {take && choice ? (deviceVoice ? `Decoded${trimmed ? ', trimmed' : ''} and encoded on this device with the browser's own encoder. Nothing is uploaded.${trimmed ? ' The trim is exact.' : ''}` : saveNote(take.kind, choice.value, trimmed)) : ''}
            </div>
            {saving && job && <JobBar status={job} title={`Saving as ${choice?.ext.toUpperCase()}`} onCancel={() => saveAbort.current?.abort()} className="mt-2 shadow-none" />}
          </div>
        )}

        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-line bg-panel px-3 py-2">
          <div className={cn('flex items-center gap-2 font-mono text-lg tabular-nums', status === 'recording' ? 'text-fg' : 'text-fg-muted')}>
            <span className={cn('h-2.5 w-2.5 rounded-full', status === 'recording' ? 'animate-pulse bg-danger' : status === 'paused' ? 'bg-warn' : 'bg-line-strong')} />
            {timer(status === 'done' && take ? take.ms : elapsed)}
          </div>
          <div className="ml-auto flex items-center gap-2">
            {status === 'countdown' && <Button size="md" onClick={finish}><Icon name="X" size={13} />Cancel</Button>}
            {(status === 'recording' || status === 'paused') && <>
              <Button size="md" onClick={togglePause}><Icon name={status === 'paused' ? 'Play' : 'Pause'} size={14} />{status === 'paused' ? 'Resume' : 'Pause'}</Button>
              <Button size="md" variant="primary" onClick={finish}><Icon name="Square" size={13} />Stop</Button>
            </>}
            {(status === 'idle' || status === 'done' || status === 'starting') && (
              <Button size="md" variant="primary" disabled={status === 'starting' || !!unavailable || saving} onClick={start}>
                <Icon name="Circle" size={13} />{status === 'done' ? 'Record again' : `Start ${info.label.toLowerCase()} recording`}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
