import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Icon, Segmented, Select, Switch } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { pickOpts, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, download } from '~/lib/util';
import { SAMPLE_SCRIPT, SPEED_STEP, advance, clampWpm, clock, jumpTarget, keyAction, paragraphs, pixelsPerSecond, readingSeconds, wordCount, type Action } from './_prompter';
import { countdownSteps, explainError, pickMime, recordingName } from './_recorder';

const SCRIPT_KEY = 'devvy:teleprompter:script', SETTINGS_KEY = 'devvy:teleprompter:settings';
interface Settings { wpm: number; size: number; lineHeight: number; width: number; mirrorX: boolean; mirrorY: boolean; countdown: number; guide: number; fg: string; bg: string; camera: boolean; dim: number }
const DEFAULTS: Settings = { wpm: 140, size: 48, lineHeight: 1.45, width: 80, mirrorX: false, mirrorY: false, countdown: 3, guide: 35, fg: '#ffffff', bg: '#000000', camera: false, dim: 55 };
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? { ...(d as object), ...JSON.parse(v) } as T : d; } catch { return d; } };
const readText = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };

function Num({ label, value, onChange, min, max, step = 1, unit }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string }) {
  return (
    <label className="block">
      <div className="mb-0.5 flex justify-between text-xs"><span className="text-fg-muted">{label}</span><span className="font-mono text-2xs text-fg">{value}{unit}</span></div>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-6 w-full accent-[rgb(var(--accent))]" />
    </label>
  );
}

export default function TeleprompterView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [script, setScript] = useState(() => (typeof s0?.script === 'string' ? s0.script : readText(SCRIPT_KEY, SAMPLE_SCRIPT)));
  const [s, setS] = useState<Settings>(() => (s0 ? pickOpts(DEFAULTS, s0.settings) : read(SETTINGS_KEY, DEFAULTS)));
  useScreenState(tabId, { script, settings: s });
  const [mode, setMode] = useState<'edit' | 'prompt'>('edit');
  const [playing, setPlaying] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [height, setHeight] = useState(0);
  const [recording, setRecording] = useState(false);
  const [stageH, setStageH] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null), textRef = useRef<HTMLDivElement>(null), contentRef = useRef<HTMLDivElement>(null), videoRef = useRef<HTMLVideoElement>(null);
  const pos = useRef(0), last = useRef(0), raf = useRef(0), streamRef = useRef<MediaStream | null>(null), recRef = useRef<MediaRecorder | null>(null);

  useEffect(() => { const t = setTimeout(() => { try { localStorage.setItem(SCRIPT_KEY, script); } catch { /* full */ } }, 400); return () => clearTimeout(t); }, [script]);
  useEffect(() => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* full */ } }, [s]);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => ({ ...x, [k]: v }));

  const words = useMemo(() => wordCount(script), [script]);
  const paras = useMemo(() => paragraphs(script), [script]);
  const speed = pixelsPerSecond(s.wpm, words, height);

  // Measure the text (its height sets the scroll speed for a pace in words per minute).
  useEffect(() => {
    const el = contentRef.current, stage = stageRef.current;
    if (!el || !stage || mode !== 'prompt') return;
    const measure = () => { setHeight(el.scrollHeight); setStageH(stage.clientHeight); };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el); ro?.observe(stage);
    return () => ro?.disconnect();
  }, [mode, script, s.size, s.lineHeight, s.width]);

  const paint = useCallback(() => {
    const el = textRef.current;
    if (el) el.style.transform = `translateY(${-pos.current}px)`;
  }, []);
  const seek = useCallback((p: number) => { pos.current = Math.max(0, Math.min(height, p)); paint(); setProgress(height ? pos.current / height : 0); }, [height, paint]);

  // The scroll loop: moves the text by speed × elapsed time each frame.
  useEffect(() => {
    if (!playing) return;
    last.current = performance.now();
    let shown = 0;
    const tick = (now: number) => {
      pos.current = advance(pos.current, speed, now - last.current, height);
      last.current = now;
      paint();
      if (now - shown > 200) { shown = now; setProgress(height ? pos.current / height : 0); }
      if (pos.current >= height) { setPlaying(false); setProgress(1); return; }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, speed, height, paint]);

  // Countdown before the text starts moving.
  useEffect(() => {
    if (count === null) return;
    if (count <= 0) { setCount(null); setPlaying(true); return; }
    const t = setTimeout(() => setCount((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [count]);

  const start = () => { setMode('prompt'); const steps = countdownSteps(s.countdown); if (steps.length) setCount(steps[0]); else setPlaying(true); };
  const toggle = () => { if (count !== null) { setCount(null); return; } if (playing) setPlaying(false); else if (pos.current >= height && height) { seek(0); start(); } else start(); };
  const tops = () => [...(contentRef.current?.querySelectorAll<HTMLElement>('[data-para]') ?? [])].map((p) => p.offsetTop);
  const fullscreen = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await stageRef.current?.requestFullscreen(); }
    catch { toast.error('Full screen is not available here.'); }
  };

  const act = useCallback((a: Action) => {
    switch (a) {
      case 'toggle': toggle(); break;
      case 'faster': set('wpm', clampWpm(s.wpm + SPEED_STEP)); break;
      case 'slower': set('wpm', clampWpm(s.wpm - SPEED_STEP)); break;
      case 'back': seek(jumpTarget(pos.current, tops(), -1)); break;
      case 'forward': seek(jumpTarget(pos.current, tops(), 1)); break;
      case 'start': seek(0); break;
      case 'end': seek(height); break;
      case 'mirror': set('mirrorX', !s.mirrorX); break;
      case 'fullscreen': fullscreen(); break;
      case 'stop': setPlaying(false); setCount(null); break;
      case 'bigger': set('size', Math.min(160, s.size + 4)); break;
      case 'smaller': set('size', Math.max(16, s.size - 4)); break;
    }
  }, [s, height, seek, playing, count]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (mode !== 'prompt') return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
      const a = keyAction(e);
      if (!a) return;
      e.preventDefault();
      act(a);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, act]);

  // Camera behind the text, for reading while you record yourself.
  useEffect(() => {
    if (!s.camera) return;
    let stop = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('No camera API'), { name: 'NotFoundError' });
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: true });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.muted = true; await videoRef.current.play().catch(() => undefined); }
      } catch (e) { toast.error(explainError(e, 'webcam')); set('camera', false); }
    })();
    return () => { stop = true; recRef.current?.state === 'recording' && recRef.current.stop(); streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; };
  }, [s.camera, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const record = () => {
    const stream = streamRef.current;
    if (!stream) return;
    if (recRef.current?.state === 'recording') { recRef.current.stop(); return; }
    try {
      const mime = pickMime('webcam', (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined), chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => { setRecording(false); const type = rec.mimeType || mime || 'video/webm'; download(new Blob(chunks, { type }), recordingName('webcam', type)); toast.success('Recording saved. Trim or convert it in the Video Studio or Recorders.'); };
      rec.start(1000); recRef.current = rec; setRecording(true);
      if (!playing) start();
    } catch (e) { toast.error(explainError(e, 'webcam')); }
  };

  const remaining = speed > 0 ? (height - progress * height) / speed : 0;
  const flip = `scale(${s.mirrorX ? -1 : 1}, ${s.mirrorY ? -1 : 1})`;

  return (
    <div className="flex h-full min-h-0">
      <aside className="w-[280px] shrink-0 space-y-3 overflow-y-auto border-r border-line p-3 scroll-thin">
        <Num label="Speed" value={s.wpm} onChange={(v) => set('wpm', clampWpm(v))} min={40} max={400} step={5} unit=" words/min" />
        <p className="text-2xs text-fg-subtle">About 130 to 160 words a minute is a natural speaking pace.</p>
        <Num label="Text size" value={s.size} onChange={(v) => set('size', v)} min={16} max={160} unit=" px" />
        <Num label="Line spacing" value={s.lineHeight} onChange={(v) => set('lineHeight', v)} min={1} max={2.4} step={0.05} />
        <Num label="Text width" value={s.width} onChange={(v) => set('width', v)} min={30} max={100} unit="%" />
        <Num label="Reading line" value={s.guide} onChange={(v) => set('guide', v)} min={10} max={70} unit="% from top" />
        <label className="block text-xs text-fg-muted">Countdown
          <Select value={String(s.countdown)} onChange={(v) => set('countdown', Number(v))} choices={[{ value: '0', label: 'None' }, { value: '3', label: '3 seconds' }, { value: '5', label: '5 seconds' }, { value: '10', label: '10 seconds' }]} />
        </label>
        <div className="flex items-center justify-between text-xs text-fg-muted">Mirror left to right<Switch checked={s.mirrorX} onChange={(v) => set('mirrorX', v)} /></div>
        <div className="flex items-center justify-between text-xs text-fg-muted">Flip upside down<Switch checked={s.mirrorY} onChange={(v) => set('mirrorY', v)} /></div>
        <p className="text-2xs text-fg-subtle">Mirror for teleprompter glass, which shows the screen reflected.</p>
        <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">Colours
          <span className="flex gap-1.5">
            <input type="color" aria-label="Text colour" value={s.fg} onChange={(e) => set('fg', e.target.value)} className="h-7 w-9 rounded-md border border-line bg-raised p-0.5" />
            <input type="color" aria-label="Background colour" value={s.bg} onChange={(e) => set('bg', e.target.value)} className="h-7 w-9 rounded-md border border-line bg-raised p-0.5" />
          </span>
        </div>
        <div className="flex items-center justify-between text-xs text-fg-muted">Camera behind the text<Switch checked={s.camera} onChange={(v) => set('camera', v)} /></div>
        {s.camera && <Num label="Darken the camera" value={s.dim} onChange={(v) => set('dim', v)} min={0} max={90} unit="%" />}
        <div className="rounded-md border border-line bg-raised/50 p-2 text-2xs leading-5 text-fg-subtle">
          <div className="mb-1 font-medium text-fg-muted">Keys and remotes</div>
          Space, Enter or B: start and pause<br />Up and Down: faster and slower<br />Page Up and Page Down, Left and Right: previous and next paragraph<br />Home: back to the top<br />M: mirror · F: full screen · Esc: stop<br />[ and ]: smaller and larger text
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Teleprompter" right={<>
          <Segmented value={mode} onChange={(v) => { setMode(v); setPlaying(false); setCount(null); }} items={[{ value: 'edit', label: 'Script' }, { value: 'prompt', label: 'Prompter' }]} />
          {mode === 'prompt' && <>
            <Button onClick={() => fullscreen()} className="ml-1.5" aria-label="Full screen"><Icon name="Maximize" size={13} /></Button>
            {s.camera && <Button onClick={record} className="ml-1" variant={recording ? 'danger' : 'soft'}><Icon name={recording ? 'Square' : 'Circle'} size={13} />{recording ? 'Stop recording' : 'Record'}</Button>}
          </>}
          <Button variant="primary" className="ml-1" onClick={() => (mode === 'edit' ? start() : toggle())}><Icon name={playing ? 'Pause' : 'Play'} size={13} />{playing ? 'Pause' : count !== null ? 'Cancel' : 'Start'}</Button>
        </>}>
          <Badge>{words} words</Badge>
          <span className="text-2xs text-fg-subtle">{clock(readingSeconds(words, s.wpm))} at {s.wpm} words/min{mode === 'prompt' && height ? ` · ${clock(remaining)} left` : ''}</span>
        </PaneHead>

        {mode === 'edit' ? (
          <textarea value={script} onChange={(e) => setScript(e.target.value)} aria-label="Script" spellCheck
            placeholder="Paste or type your script. Leave an empty line between paragraphs. [Notes in square brackets] show in the prompter but are not counted as words."
            className="min-h-0 flex-1 resize-none bg-canvas p-4 font-sans text-sm leading-6 text-fg outline-none" />
        ) : (
          <div ref={stageRef} className="relative min-h-0 flex-1 overflow-hidden" style={{ background: s.bg }} onDoubleClick={() => fullscreen()}>
            {s.camera && <video ref={videoRef} playsInline muted aria-label="Camera preview" className="absolute inset-0 h-full w-full object-cover" style={{ transform: 'scaleX(-1)' }} />}
            {s.camera && <div className="absolute inset-0" style={{ background: `rgba(0,0,0,${s.dim / 100})` }} />}
            <div className="absolute inset-0" style={{ transform: flip }}>
              <div ref={textRef} className="mx-auto will-change-transform" style={{ width: `${s.width}%`, paddingTop: (stageH * s.guide) / 100, paddingBottom: stageH, color: s.fg, fontSize: s.size, lineHeight: s.lineHeight, fontWeight: 600 }}>
                <div ref={contentRef} className="relative">
                {paras.map((p, i) => (
                  <p key={i} data-para className="mb-[1em] whitespace-pre-wrap">
                    {p.split(/(\[[^\]]*\])/).map((part, j) => (/^\[.*\]$/.test(part) ? <span key={j} className="opacity-50" style={{ fontSize: '0.6em' }}>{part}</span> : part))}
                  </p>
                ))}
                </div>
              </div>
            </div>
            <div className="pointer-events-none absolute inset-x-0 border-t-2 border-accent/70" style={{ top: `${s.guide}%` }} aria-hidden>
              <Icon name="ChevronRight" size={20} className="-mt-[11px] text-accent" />
            </div>
            {count !== null && <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-[22vh] font-bold text-white" aria-live="assertive">{count}</div>}
            <div className="absolute inset-x-0 bottom-0 h-1 bg-white/10"><div className={cn('h-full bg-accent')} style={{ width: `${Math.round(progress * 100)}%` }} /></div>
          </div>
        )}
      </div>
    </div>
  );
}
