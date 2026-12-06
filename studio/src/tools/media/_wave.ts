/** Pure helpers for the waveform view: a peak pyramid for fast drawing at any zoom, and the view / selection maths. */
import type { Pcm } from './_dsp';

export interface PeakLevel { block: number; min: Float32Array; max: Float32Array }
/** Peaks of one channel at several block sizes (64 samples, then 8x coarser each level). */
export type Pyramid = PeakLevel[];

const BASE = 64, FACTOR = 8;

export function buildPyramid(c: Float32Array): Pyramid {
  const n0 = Math.ceil(c.length / BASE);
  const min = new Float32Array(n0), max = new Float32Array(n0);
  for (let b = 0; b < n0; b++) {
    let lo = Infinity, hi = -Infinity;
    for (let i = b * BASE, e = Math.min(c.length, i + BASE); i < e; i++) { const v = c[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    min[b] = lo === Infinity ? 0 : lo; max[b] = hi === -Infinity ? 0 : hi;
  }
  const levels: Pyramid = [{ block: BASE, min, max }];
  while (levels[levels.length - 1].min.length > 2048) {
    const prev = levels[levels.length - 1], n = Math.ceil(prev.min.length / FACTOR);
    const mn = new Float32Array(n), mx = new Float32Array(n);
    for (let b = 0; b < n; b++) {
      let lo = Infinity, hi = -Infinity;
      for (let i = b * FACTOR, e = Math.min(prev.min.length, i + FACTOR); i < e; i++) { if (prev.min[i] < lo) lo = prev.min[i]; if (prev.max[i] > hi) hi = prev.max[i]; }
      mn[b] = lo; mx[b] = hi;
    }
    levels.push({ block: prev.block * FACTOR, min: mn, max: mx });
  }
  return levels;
}

/** Lowest and highest sample in [from, to), read from the coarsest level that is still fine enough. */
export function peakRange(c: Float32Array, pyr: Pyramid, from: number, to: number): [number, number] {
  const a = Math.max(0, Math.floor(from)), b = Math.min(c.length, Math.max(a + 1, Math.ceil(to)));
  if (a >= c.length) return [0, 0];
  const span = b - a;
  let level: PeakLevel | null = null;
  for (const l of pyr) if (l.block * 2 <= span) level = l;
  let lo = Infinity, hi = -Infinity;
  if (!level) {
    for (let i = a; i < b; i++) { const v = c[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  } else {
    const i0 = Math.floor(a / level.block), i1 = Math.min(level.min.length, Math.ceil(b / level.block));
    for (let i = i0; i < i1; i++) { if (level.min[i] < lo) lo = level.min[i]; if (level.max[i] > hi) hi = level.max[i]; }
  }
  return [lo === Infinity ? 0 : lo, hi === -Infinity ? 0 : hi];
}

/** The visible stretch of the audio, in seconds. */
export interface View { start: number; span: number }
const MIN_SPAN = 0.005;

export function clampView(v: View, duration: number): View {
  const span = Math.min(Math.max(duration, MIN_SPAN), Math.max(MIN_SPAN, v.span));
  return { span, start: Math.min(Math.max(0, v.start), Math.max(0, duration - span)) };
}
/** Zoom by `factor` (>1 zooms in) keeping the time under the pointer where it is. `anchor` is 0..1 across the view. */
export function zoomView(v: View, factor: number, anchor: number, duration: number): View {
  const t = v.start + v.span * anchor;
  const span = v.span / factor;
  return clampView({ span, start: t - span * anchor }, duration);
}
/** Show a stretch with a little room either side. */
export function frameView(start: number, end: number, duration: number): View {
  const len = Math.max(MIN_SPAN, end - start), pad = len * 0.08;
  return clampView({ start: start - pad, span: len + pad * 2 }, duration);
}
export const timeToX = (t: number, v: View, width: number) => (t - v.start) / v.span * width;
export const xToTime = (x: number, v: View, width: number) => v.start + x / Math.max(1, width) * v.span;

/** Order a pair of times and keep them inside the audio. */
export function normaliseSelection(a: number, b: number, duration: number): [number, number] {
  const lo = Math.min(Math.max(0, Math.min(a, b)), duration), hi = Math.min(Math.max(0, Math.max(a, b)), duration);
  return [lo, hi];
}

/** A step for ruler ticks that gives roughly one label every `px` pixels. */
export function tickStep(span: number, width: number, px = 90): number {
  const raw = span / Math.max(1, width / px);
  const steps = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
  return steps.find((s) => s >= raw) ?? 3600;
}

/** "1:05.250" style time for fields and rulers. `decimals` is 0..3. */
export function stamp(sec: number, decimals = 3): string {
  const s = Math.max(0, sec || 0), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s - h * 3600 - m * 60;
  const rs = decimals ? r.toFixed(decimals).padStart(3 + decimals, '0') : String(Math.floor(r)).padStart(2, '0');
  // toFixed can round up to 60.000; carry it.
  if (parseFloat(rs) >= 60) return stamp(Math.round(s), decimals);
  return h ? `${h}:${String(m).padStart(2, '0')}:${rs}` : `${m}:${rs}`;
}
/** Read "83.5", "1:23.5" or "1:02:03" as seconds. NaN when it is not a time. */
export function parseStamp(text: string): number {
  const t = text.trim();
  if (!t) return NaN;
  const parts = t.split(':');
  if (parts.length > 3 || parts.some((p) => p === '' || !/^\d*\.?\d*$/.test(p))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

export const pcmDuration = (p: Pcm) => (p.channels[0]?.length ?? 0) / p.sampleRate;
