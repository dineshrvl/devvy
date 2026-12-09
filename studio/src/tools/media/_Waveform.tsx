/**
 * Reusable waveform: draws peaks of decoded audio, with draggable start / end handles, click-to-seek,
 * playback of the selection, zoom (buttons, Ctrl/Cmd + wheel, pinch) and an overview strip for panning.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { IconButton } from '~/components/ui';
import { cn } from '~/lib/util';
import type { Pcm } from './_dsp';
import { buildPyramid, clampView, frameView, normaliseSelection, pcmDuration, peakRange, stamp, tickStep, timeToX, xToTime, zoomView, type Pyramid, type View } from './_wave';

export interface WaveRegion { start: number; end: number; label?: string }
export interface WaveformProps {
  pcm: Pcm;
  /** Selected stretch in seconds. Leave out for a view-only waveform. */
  selection?: [number, number];
  onSelection?: (sel: [number, number]) => void;
  /** Stretches to shade (for example the pauses that will be cut). */
  regions?: WaveRegion[];
  /** Vertical markers (for example the joins between files). */
  markers?: { time: number; label?: string }[];
  /** Names for the two handles, used in tooltips and for screen readers. */
  handleNames?: [string, string];
  /** Shade the selection as the part that goes away instead of the part that stays. */
  invert?: boolean;
  /** Level (0..1) applied at each time when drawing, to show a fade or gain change without reprocessing the audio. */
  gainAt?: (t: number) => number;
  /** The audio to play, when it differs from what is drawn (for example with the fade applied). Called when playback starts. */
  playPcm?: () => Pcm;
  /** Leave everything at full brightness (the handles mark something other than a kept part). */
  plain?: boolean;
  /** Extra controls at the right of the toolbar. */
  children?: ReactNode;
  className?: string;
}

const RULER = 18, MAP = 16, GRAB = 9;
type Drag = { kind: 'start' | 'end' | 'new' | 'seek' | 'map'; anchor: number; moved: boolean };

export function Waveform({ pcm, selection, onSelection, regions, markers, handleNames = ['Start', 'End'], invert, gainAt, playPcm, plain, children, className }: WaveformProps) {
  const duration = pcmDuration(pcm);
  const pyramids = useMemo<Pyramid[]>(() => pcm.channels.slice(0, 2).map(buildPyramid), [pcm]);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 600, h: 200 });
  const [view, setView] = useState<View>({ start: 0, span: Math.max(0.005, duration) });
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [head, setHead] = useState(0);
  const drag = useRef<Drag | null>(null);
  const audio = useRef<{ ctx?: AudioContext; buffer?: AudioBuffer; for?: Pcm; src?: AudioBufferSourceNode; startedAt: number; from: number; to: number; raf?: number }>({ startedAt: 0, from: 0, to: 0 });
  const live = useRef({ view, selection, head, loop, duration });
  live.current = { view, selection, head, loop, duration };

  useEffect(() => { setView({ start: 0, span: Math.max(0.005, duration) }); setHead(0); }, [pcm, duration]);
  const playSource = useRef(playPcm);
  playSource.current = playPcm;

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(50, el.clientWidth), h: Math.max(80, el.clientHeight) }));
    ro.observe(el);
    setSize({ w: Math.max(50, el.clientWidth), h: Math.max(80, el.clientHeight) });
    return () => ro.disconnect();
  }, []);

  // ---------------------------------------------------------------- playback

  const stop = useCallback((keepHead = true) => {
    const a = audio.current;
    if (a.raf) cancelAnimationFrame(a.raf);
    a.raf = undefined;
    if (a.src) { a.src.onended = null; try { a.src.stop(); } catch { /* not started */ } a.src.disconnect(); a.src = undefined; }
    if (!keepHead) setHead(live.current.selection?.[0] ?? 0);
    setPlaying(false);
  }, []);

  const play = useCallback((from: number, to: number) => {
    const a = audio.current;
    stop();
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx || to - from < 0.005) return;
    a.ctx ??= new Ctx();
    void a.ctx.resume().catch(() => { /* needs a gesture; the click that got us here is one */ });
    const heard = playSource.current?.() ?? pcm;
    if (a.for !== heard || !a.buffer) {
      const buf = a.ctx.createBuffer(heard.channels.length, heard.channels[0].length, heard.sampleRate);
      heard.channels.forEach((c, i) => buf.getChannelData(i).set(c));
      a.buffer = buf; a.for = heard;
    }
    const src = a.ctx.createBufferSource();
    src.buffer = a.buffer;
    src.connect(a.ctx.destination);
    src.start(0, from, to - from);
    a.src = src; a.startedAt = a.ctx.currentTime; a.from = from; a.to = to;
    src.onended = () => {
      if (audio.current.src !== src) return;
      if (live.current.loop) { const s = plain ? undefined : live.current.selection; play(s && s[1] - s[0] > 0.01 ? s[0] : 0, s && s[1] - s[0] > 0.01 ? s[1] : live.current.duration); }
      else { stop(); setHead(from); }
    };
    setPlaying(true);
    const tick = () => {
      const t = Math.min(a.to, a.from + (a.ctx!.currentTime - a.startedAt));
      setHead(t);
      // Keep the playhead on screen while playing.
      const v = live.current.view;
      if (t > v.start + v.span || t < v.start) setView(clampView({ start: t - v.span * 0.05, span: v.span }, live.current.duration));
      a.raf = requestAnimationFrame(tick);
    };
    a.raf = requestAnimationFrame(tick);
  }, [pcm, stop, plain]);

  useEffect(() => () => { stop(); void audio.current.ctx?.close().catch(() => { /* closed */ }); audio.current = { startedAt: 0, from: 0, to: 0 }; }, [stop]);
  useEffect(() => { stop(); }, [pcm, stop]);

  const hasSel = !plain && !!selection && selection[1] - selection[0] > 0.005;
  const toggle = () => {
    if (playing) { stop(); return; }
    if (hasSel) play(head > selection![0] + 0.01 && head < selection![1] - 0.01 ? head : selection![0], selection![1]);
    else play(head >= duration - 0.01 ? 0 : head, duration);
  };

  // ---------------------------------------------------------------- drawing

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = size.w, H = size.h;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(cv);
    const rgb = (name: string, alpha = 1) => `rgb(${css.getPropertyValue(name).trim() || '128 128 128'} / ${alpha})`;
    g.clearRect(0, 0, W, H);
    const top = RULER, bodyH = H - RULER - MAP - 4;
    g.fillStyle = rgb('--raised', 0.6); g.fillRect(0, top, W, bodyH);

    // Ruler
    const step = tickStep(view.span, W);
    g.font = '10px ui-monospace, Menlo, monospace'; g.textBaseline = 'top';
    g.fillStyle = rgb('--fg-subtle');
    for (let t = Math.ceil(view.start / step) * step; t <= view.start + view.span + 1e-9; t += step) {
      const x = Math.round(timeToX(t, view, W));
      g.fillRect(x, RULER - 5, 1, 5);
      g.fillText(stamp(t, step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0), Math.min(x + 3, W - 44), 2);
    }

    // Waveform lanes
    const lanes = pyramids.length, laneH = bodyH / lanes;
    const rate = pcm.sampleRate;
    const dim = (t: number) => {
      if (!selection || !onSelection || plain) return false;
      const inside = t >= selection[0] && t <= selection[1];
      return invert ? inside : !inside;
    };
    for (let l = 0; l < lanes; l++) {
      const mid = top + laneH * l + laneH / 2, half = laneH / 2 - 3;
      g.fillStyle = rgb('--line-strong', 0.7); g.fillRect(0, Math.round(mid), W, 1);
      const c = pcm.channels[l], pyr = pyramids[l];
      for (let x = 0; x < W; x++) {
        const t0 = xToTime(x, view, W), t1 = xToTime(x + 1, view, W);
        if (t1 < 0 || t0 > duration) continue;
        let [lo, hi] = peakRange(c, pyr, t0 * rate, t1 * rate);
        if (gainAt) { const k = gainAt((t0 + t1) / 2); lo *= k; hi *= k; }
        g.fillStyle = dim((t0 + t1) / 2) ? rgb('--fg-subtle', 0.45) : rgb('--accent');
        const y = mid - Math.min(1, hi) * half, hgt = Math.max(1, (Math.min(1, hi) - Math.max(-1, lo)) * half);
        g.fillRect(x, y, 1, hgt);
      }
    }

    // Shaded regions
    for (const r of regions ?? []) {
      const x0 = timeToX(r.start, view, W), x1 = timeToX(r.end, view, W);
      if (x1 < 0 || x0 > W) continue;
      g.fillStyle = rgb('--danger', 0.22); g.fillRect(x0, top, Math.max(1, x1 - x0), bodyH);
      g.fillStyle = rgb('--danger', 0.7); g.fillRect(x0, top, 1, bodyH); g.fillRect(x1, top, 1, bodyH);
    }
    for (const m of markers ?? []) {
      const x = Math.round(timeToX(m.time, view, W));
      if (x < 0 || x > W) continue;
      g.fillStyle = rgb('--warn', 0.9); g.fillRect(x, top, 1, bodyH);
      if (m.label) { g.fillStyle = rgb('--fg-muted'); g.fillText(m.label, Math.min(x + 4, W - 60), top + 3); }
    }

    // Selection handles
    if (selection && onSelection) {
      const x0 = timeToX(selection[0], view, W), x1 = timeToX(selection[1], view, W);
      if (!plain) { g.fillStyle = invert ? rgb('--danger', 0.12) : rgb('--accent', 0.1); g.fillRect(x0, top, Math.max(0, x1 - x0), bodyH); }
      if (gainAt) {
        // The level curve itself, so the shape of a fade can be seen.
        g.strokeStyle = rgb('--warn'); g.lineWidth = 1.5; g.beginPath();
        for (let x = 0; x <= W; x += 2) { const y = top + 2 + (1 - gainAt(xToTime(x, view, W))) * (bodyH - 4); if (x) g.lineTo(x, y); else g.moveTo(x, y); }
        g.stroke();
      }
      g.fillStyle = rgb('--fg');
      for (const [x, left] of [[x0, true], [x1, false]] as const) {
        g.fillRect(Math.round(x) - 1, top, 2, bodyH);
        g.beginPath();
        g.roundRect(left ? Math.round(x) - 1 : Math.round(x) - 9, top + bodyH / 2 - 14, 10, 28, 3);
        g.fill();
      }
    }

    // Playhead
    const hx = Math.round(timeToX(head, view, W));
    if (hx >= 0 && hx <= W) { g.fillStyle = rgb('--warn'); g.fillRect(hx, 0, 1, top + bodyH); g.beginPath(); g.moveTo(hx - 4, 0); g.lineTo(hx + 5, 0); g.lineTo(hx + 0.5, 7); g.fill(); }

    // Overview strip: the whole file, with the visible part outlined.
    const my = H - MAP;
    g.fillStyle = rgb('--raised'); g.fillRect(0, my, W, MAP);
    g.fillStyle = rgb('--fg-subtle', 0.7);
    const c0 = pcm.channels[0], per = c0.length / W;
    for (let x = 0; x < W; x++) {
      const [lo, hi] = peakRange(c0, pyramids[0], x * per, (x + 1) * per);
      const a = Math.min(1, Math.max(Math.abs(lo), Math.abs(hi)));
      g.fillRect(x, my + MAP / 2 - a * MAP / 2, 1, Math.max(1, a * MAP));
    }
    if (selection && onSelection) { g.fillStyle = rgb('--accent', 0.35); g.fillRect(selection[0] / duration * W, my, Math.max(1, (selection[1] - selection[0]) / duration * W), MAP); }
    g.strokeStyle = rgb('--fg'); g.lineWidth = 1;
    g.strokeRect(view.start / duration * W + 0.5, my + 0.5, Math.max(3, view.span / duration * W - 1), MAP - 1);
  }, [pcm, pyramids, size, view, selection, onSelection, regions, markers, head, invert, duration, gainAt, plain]);

  // ---------------------------------------------------------------- pointer and keys

  const local = (e: { clientX: number; clientY: number }) => { const r = canvas.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const { x, y } = local(e);
    const W = size.w, t = xToTime(x, view, W);
    e.currentTarget.setPointerCapture(e.pointerId);
    wrap.current?.focus();
    if (y >= size.h - MAP) {
      drag.current = { kind: 'map', anchor: 0, moved: false };
      setView(clampView({ start: x / W * duration - view.span / 2, span: view.span }, duration));
    } else if (selection && onSelection && y > RULER && Math.abs(x - timeToX(selection[0], view, W)) <= GRAB && Math.abs(x - timeToX(selection[0], view, W)) <= Math.abs(x - timeToX(selection[1], view, W))) {
      drag.current = { kind: 'start', anchor: selection[1], moved: false };
    } else if (selection && onSelection && y > RULER && Math.abs(x - timeToX(selection[1], view, W)) <= GRAB) {
      drag.current = { kind: 'end', anchor: selection[0], moved: false };
    } else if (y <= RULER || !onSelection) {
      drag.current = { kind: 'seek', anchor: t, moved: false };
      seek(t);
    } else {
      drag.current = { kind: 'new', anchor: t, moved: false };
    }
  };
  const seek = (t: number) => {
    const at = Math.min(duration, Math.max(0, t));
    if (playing) play(at, hasSel && at >= selection![0] && at < selection![1] ? selection![1] : duration); else setHead(at);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const { x, y } = local(e);
    const W = size.w;
    if (!d) {
      // Cursor hint over the handles.
      const near = selection && onSelection && y > RULER && y < size.h - MAP && (Math.abs(x - timeToX(selection[0], view, W)) <= GRAB || Math.abs(x - timeToX(selection[1], view, W)) <= GRAB);
      (e.currentTarget as HTMLElement).style.cursor = near ? 'ew-resize' : y >= size.h - MAP ? 'grab' : y <= RULER || !onSelection ? 'pointer' : 'text';
      return;
    }
    const t = Math.min(duration, Math.max(0, xToTime(x, view, W)));
    if (d.kind === 'map') { setView(clampView({ start: x / W * duration - view.span / 2, span: view.span }, duration)); return; }
    if (d.kind === 'seek') { seek(t); return; }
    if (d.kind === 'new' && !d.moved && Math.abs(timeToX(t, view, W) - timeToX(d.anchor, view, W)) < 3) return;
    d.moved = true;
    onSelection?.(normaliseSelection(d.anchor, t, duration));
    // Drag past an edge to scroll.
    if (x < 0 || x > W) setView((v) => clampView({ start: v.start + (x < 0 ? -1 : 1) * v.span * 0.03, span: v.span }, duration));
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'new' && !d.moved) seek(xToTime(local(e).x, view, size.w));
  };

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect(), anchor = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const { view: v, duration: dur } = live.current;
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > Math.abs(e.deltaX) * 2 && e.altKey) setView(zoomView(v, Math.exp(-e.deltaY * 0.01), anchor, dur));
      else setView(clampView({ start: v.start + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / r.width * v.span, span: v.span }, dur));
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    const nudge = view.span / 100;
    if (e.key === ' ') { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setHead((h) => Math.max(0, h - (e.shiftKey ? nudge * 10 : nudge))); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); setHead((h) => Math.min(duration, h + (e.shiftKey ? nudge * 10 : nudge))); }
    else if (e.key === 'Home') { e.preventDefault(); setHead(0); setView((v) => clampView({ start: 0, span: v.span }, duration)); }
    else if (e.key === 'End') { e.preventDefault(); setHead(duration); setView((v) => clampView({ start: duration, span: v.span }, duration)); }
    else if ((e.key === 'i' || e.key === '[') && selection && onSelection) { e.preventDefault(); onSelection(normaliseSelection(head, Math.max(head, selection[1]), duration)); }
    else if ((e.key === 'o' || e.key === ']') && selection && onSelection) { e.preventDefault(); onSelection(normaliseSelection(Math.min(head, selection[0]), head, duration)); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); setView((v) => zoomView(v, 1.6, (head - v.start) / v.span > 0 && (head - v.start) / v.span < 1 ? (head - v.start) / v.span : 0.5, duration)); }
    else if (e.key === '-') { e.preventDefault(); setView((v) => zoomView(v, 1 / 1.6, 0.5, duration)); }
  };

  const zoomed = view.span < duration - 1e-6;
  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-1 border-b border-line bg-panel px-2">
        <IconButton label={playing ? 'Pause' : hasSel ? 'Play the selection' : 'Play'} keys="Space" icon={playing ? 'Pause' : 'Play'} onClick={toggle} />
        <IconButton label="Stop and go back to the start of the selection" icon="Square" size={13} onClick={() => stop(false)} />
        <IconButton label="Repeat" icon="Repeat" active={loop} onClick={() => setLoop((l) => !l)} />
        <span className="ml-1 font-mono text-2xs tabular-nums text-fg-muted">{stamp(head)} <span className="text-fg-subtle">/ {stamp(duration)}</span></span>
        {hasSel && onSelection && <span className="ml-2 truncate font-mono text-2xs tabular-nums text-fg-subtle">selected {stamp(selection![1] - selection![0])}</span>}
        <div className="ml-auto flex items-center gap-0.5">
          {children}
          <IconButton label="Zoom out" keys="-" icon="ZoomOut" disabled={!zoomed} onClick={() => setView((v) => zoomView(v, 1 / 1.6, 0.5, duration))} />
          <IconButton label="Zoom in" keys="+" icon="ZoomIn" onClick={() => setView((v) => zoomView(v, 1.6, 0.5, duration))} />
          {onSelection && <IconButton label="Zoom to the selection" icon="ScanLine" disabled={!hasSel} onClick={() => selection && setView(frameView(selection[0], selection[1], duration))} />}
          <IconButton label="Show the whole file" icon="Maximize2" size={13} disabled={!zoomed} onClick={() => setView({ start: 0, span: duration })} />
        </div>
      </div>
      <div ref={wrap} tabIndex={0} onKeyDown={onKey} className="relative min-h-[110px] flex-1 outline-none focus-visible:ring-1 focus-visible:ring-accent/50"
        role="group" aria-label={onSelection ? `Waveform. Drag the ${handleNames[0].toLowerCase()} and ${handleNames[1].toLowerCase()} handles, or drag across the wave to select.` : 'Waveform'}>
        <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none select-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }}
          onDoubleClick={() => onSelection?.([0, duration])} />
      </div>
    </div>
  );
}

/** A small, static waveform for lists. */
export function MiniWave({ pcm, className }: { pcm: Pcm; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pyr = useMemo(() => buildPyramid(pcm.channels[0]), [pcm]);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const W = cv.clientWidth || 160, H = cv.clientHeight || 28, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = `rgb(${getComputedStyle(cv).getPropertyValue('--accent').trim() || '34 211 238'})`;
    const c = pcm.channels[0], per = c.length / W;
    for (let x = 0; x < W; x++) {
      const [lo, hi] = peakRange(c, pyr, x * per, (x + 1) * per);
      const a = Math.min(1, Math.max(Math.abs(lo), Math.abs(hi)));
      g.fillRect(x, H / 2 - a * H / 2, 1, Math.max(1, a * H));
    }
  }, [pcm, pyr]);
  return <canvas ref={ref} className={cn('h-7 w-full', className)} />;
}
