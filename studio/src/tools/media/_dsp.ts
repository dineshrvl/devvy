/** Pure sample maths for the audio tools. No Web Audio here, so everything can be unit-tested. */

/** Decoded audio: one Float32Array per channel, samples in -1..1. */
export interface Pcm { sampleRate: number; channels: Float32Array[] }

export const frames = (p: Pcm) => p.channels[0]?.length ?? 0;
export const seconds = (p: Pcm) => frames(p) / p.sampleRate;
export const dbToGain = (db: number) => Math.pow(10, db / 20);
export const gainToDb = (g: number) => (g > 0 ? 20 * Math.log10(g) : -Infinity);

const map = (p: Pcm, fn: (c: Float32Array, i: number) => Float32Array): Pcm =>
  ({ sampleRate: p.sampleRate, channels: p.channels.map(fn) });
const clampInt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/** Keep start..end (seconds). `end <= 0` means the end of the audio. */
export function trim(p: Pcm, start: number, end = 0): Pcm {
  const n = frames(p);
  const a = clampInt(start * p.sampleRate, 0, n);
  const b = end > 0 ? clampInt(end * p.sampleRate, 0, n) : n;
  if (b <= a) throw new Error('The end must be later than the start, and both must be inside the audio.');
  return map(p, (c) => c.slice(a, b));
}

/** Remove start..end (seconds) and join what is left. */
export function cutOut(p: Pcm, start: number, end = 0): Pcm {
  const n = frames(p);
  const a = clampInt(start * p.sampleRate, 0, n);
  const b = end > 0 ? clampInt(end * p.sampleRate, 0, n) : n;
  if (b <= a) throw new Error('The end must be later than the start, and both must be inside the audio.');
  if (a === 0 && b === n) throw new Error('That selection is the whole file, so nothing would be left.');
  return map(p, (c) => { const out = new Float32Array(n - (b - a)); out.set(c.subarray(0, a)); out.set(c.subarray(b), a); return out; });
}

export type FadeCurve = 'linear' | 'smooth' | 'exponential';
const curveAt = (t: number, curve: FadeCurve) =>
  curve === 'smooth' ? 0.5 - 0.5 * Math.cos(Math.PI * t) : curve === 'exponential' ? t * t : t;

/** Fade in over the first `inSec` and out over the last `outSec`. */
export function fade(p: Pcm, inSec: number, outSec: number, curve: FadeCurve = 'linear'): Pcm {
  const n = frames(p);
  const nIn = clampInt(inSec * p.sampleRate, 0, n);
  const nOut = clampInt(outSec * p.sampleRate, 0, n);
  return map(p, (c) => {
    const out = c.slice();
    for (let i = 0; i < nIn; i++) out[i] *= curveAt(i / nIn, curve);
    for (let i = 0; i < nOut; i++) out[n - 1 - i] *= curveAt(i / nOut, curve);
    return out;
  });
}

/** The level (0..1) a fade leaves at time `t` seconds, for drawing the fade without processing the audio. */
export function fadeGain(t: number, duration: number, inSec: number, outSec: number, curve: FadeCurve = 'linear'): number {
  let g = 1;
  if (inSec > 0 && t < inSec) g *= curveAt(Math.max(0, t) / inSec, curve);
  if (outSec > 0 && t > duration - outSec) g *= curveAt(Math.max(0, duration - t) / outSec, curve);
  return g;
}

export function gain(p: Pcm, factor: number): Pcm {
  return map(p, (c) => { const out = new Float32Array(c.length); for (let i = 0; i < c.length; i++) out[i] = c[i] * factor; return out; });
}

export function peak(p: Pcm): number {
  let m = 0;
  for (const c of p.channels) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > m) m = v; }
  return m;
}

export function rms(p: Pcm): number {
  let sum = 0, n = 0;
  for (const c of p.channels) { for (let i = 0; i < c.length; i++) sum += c[i] * c[i]; n += c.length; }
  return n ? Math.sqrt(sum / n) : 0;
}

/** Scale so the peak (or the RMS level) reaches `targetDb` dBFS. RMS mode never pushes the peak past full scale. */
export function normalize(p: Pcm, targetDb: number, mode: 'peak' | 'rms' = 'peak'): { pcm: Pcm; gainDb: number } {
  const level = mode === 'peak' ? peak(p) : rms(p);
  if (level === 0) throw new Error('This audio is completely silent, so there is nothing to normalise.');
  let g = dbToGain(targetDb) / level;
  if (mode === 'rms') g = Math.min(g, 1 / peak(p));
  return { pcm: gain(p, g), gainDb: gainToDb(g) };
}

export const reverse = (p: Pcm): Pcm => map(p, (c) => c.slice().reverse());

export function toMono(p: Pcm, mix: 'average' | 'left' | 'right' = 'average'): Pcm {
  if (p.channels.length === 1) return { sampleRate: p.sampleRate, channels: [p.channels[0].slice()] };
  if (mix === 'left') return { sampleRate: p.sampleRate, channels: [p.channels[0].slice()] };
  if (mix === 'right') return { sampleRate: p.sampleRate, channels: [p.channels[1].slice()] };
  const n = frames(p), out = new Float32Array(n), k = 1 / p.channels.length;
  for (const c of p.channels) for (let i = 0; i < n; i++) out[i] += c[i] * k;
  return { sampleRate: p.sampleRate, channels: [out] };
}

/** Linear-interpolation resample of one channel to `outLength` samples. */
export function resampleChannel(c: Float32Array, outLength: number): Float32Array {
  const out = new Float32Array(Math.max(0, outLength));
  if (!c.length || !out.length) return out;
  const step = c.length / out.length;
  for (let i = 0; i < out.length; i++) {
    const pos = i * step, j = Math.floor(pos), t = pos - j;
    const a = c[Math.min(j, c.length - 1)], b = c[Math.min(j + 1, c.length - 1)];
    out[i] = a + (b - a) * t;
  }
  return out;
}

/** Tape-style speed change: 2 = twice as fast and an octave higher. The sample rate stays the same. */
export function changeSpeed(p: Pcm, speed: number): Pcm {
  if (!(speed > 0)) throw new Error('Speed must be greater than zero.');
  const n = Math.max(1, Math.round(frames(p) / speed));
  return map(p, (c) => resampleChannel(c, n));
}

export function resampleTo(p: Pcm, sampleRate: number): Pcm {
  if (p.sampleRate === sampleRate) return p;
  const n = Math.round(frames(p) * sampleRate / p.sampleRate);
  return { sampleRate, channels: p.channels.map((c) => resampleChannel(c, n)) };
}

/** Give a clip `count` channels: mono is copied to every channel, extra channels are dropped. */
export function withChannels(p: Pcm, count: number): Pcm {
  const channels: Float32Array[] = [];
  for (let i = 0; i < count; i++) channels.push(p.channels[i] ?? p.channels[0]);
  return { sampleRate: p.sampleRate, channels };
}

/** Join clips end to end, with silence between them (`gapSec`) or an overlap (`crossfadeSec`). */
export function join(clips: Pcm[], gapSec = 0, crossfadeSec = 0): Pcm {
  if (!clips.length) throw new Error('Add at least one audio file.');
  const sampleRate = clips[0].sampleRate;
  const count = Math.max(...clips.map((c) => c.channels.length));
  const parts = clips.map((c) => withChannels(resampleTo(c, sampleRate), count));
  const gap = Math.max(0, Math.round(gapSec * sampleRate));
  const wanted = gap > 0 ? 0 : Math.max(0, Math.round(crossfadeSec * sampleRate));
  // Each overlap can be no longer than half of either neighbour.
  const overlaps = parts.slice(1).map((c, i) => Math.min(wanted, Math.floor(frames(parts[i]) / 2), Math.floor(frames(c) / 2)));
  const total = parts.reduce((n, c) => n + frames(c), 0) + gap * (parts.length - 1) - overlaps.reduce((a, b) => a + b, 0);
  const channels = Array.from({ length: count }, () => new Float32Array(total));
  let at = 0;
  parts.forEach((clip, k) => {
    const n = frames(clip);
    const fadeIn = k > 0 ? overlaps[k - 1] : 0;
    const fadeOut = k < parts.length - 1 ? overlaps[k] : 0;
    for (let ch = 0; ch < count; ch++) {
      const src = clip.channels[ch], dst = channels[ch];
      for (let i = 0; i < n; i++) {
        let v = src[i];
        if (i < fadeIn) v *= i / fadeIn;
        if (i >= n - fadeOut) v *= (n - i) / fadeOut;
        dst[at + i] += v;
      }
    }
    at += n + gap - fadeOut;
  });
  return { sampleRate, channels };
}

/** Stretches quieter than the threshold for at least `minSec`, as [startFrame, endFrame) pairs. */
export function silentRanges(p: Pcm, thresholdDb: number, minSec: number): [number, number][] {
  const n = frames(p);
  const limit = dbToGain(thresholdDb);
  const min = Math.max(1, Math.round(minSec * p.sampleRate));
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= n; i++) {
    let loud = i === n;
    if (!loud) for (const c of p.channels) if (Math.abs(c[i]) >= limit) { loud = true; break; }
    if (!loud) { if (start < 0) start = i; continue; }
    if (start >= 0 && i - start >= min) out.push([start, i]);
    start = -1;
  }
  return out;
}

/** Cut the silent stretches, leaving `keepSec` of each one next to the sound around it. `smoothSec` dips the level briefly at each join so cuts do not click. */
export function removeSilence(p: Pcm, thresholdDb: number, minSec: number, keepSec = 0, smoothSec = 0): { pcm: Pcm; cuts: number; removedSec: number; ranges: [number, number][] } {
  const n = frames(p);
  const keep = Math.max(0, Math.round(keepSec * p.sampleRate));
  const cuts: [number, number][] = [];
  for (const [a, b] of silentRanges(p, thresholdDb, minSec)) {
    const from = a === 0 ? 0 : a + keep;
    const to = b === n ? n : b - keep;
    if (to > from) cuts.push([from, to]);
  }
  const removed = cuts.reduce((s, [a, b]) => s + (b - a), 0);
  if (removed >= n) throw new Error('Everything is quieter than the threshold. Lower the threshold to keep some audio.');
  const ramp = Math.max(0, Math.round(smoothSec * p.sampleRate));
  const channels = p.channels.map((c) => {
    const out = new Float32Array(n - removed);
    let at = 0, pos = 0;
    const joins: number[] = [];
    for (const [a, b] of cuts) { out.set(c.subarray(pos, a), at); at += a - pos; pos = b; if (at > 0 && b < n) joins.push(at); }
    out.set(c.subarray(pos), at);
    if (ramp) for (const j of joins) for (let i = 0; i < ramp; i++) {
      const g = 0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / ramp);
      if (j + i < out.length) out[j + i] *= g;
      if (j - 1 - i >= 0) out[j - 1 - i] *= g;
    }
    return out;
  });
  return { pcm: { sampleRate: p.sampleRate, channels }, cuts: cuts.length, removedSec: removed / p.sampleRate, ranges: cuts.map(([a, b]) => [a / p.sampleRate, b / p.sampleRate]) };
}

export interface ChannelStats { peak: number; rms: number; dc: number; clipped: number }
export function channelStats(c: Float32Array): ChannelStats {
  let pk = 0, sq = 0, sum = 0, clipped = 0;
  for (let i = 0; i < c.length; i++) {
    const v = c[i], a = Math.abs(v);
    if (a > pk) pk = a;
    if (a >= 0.999) clipped++;
    sq += v * v; sum += v;
  }
  return { peak: pk, rms: c.length ? Math.sqrt(sq / c.length) : 0, dc: c.length ? sum / c.length : 0, clipped };
}

/** In-place radix-2 FFT. `re` and `im` must have the same power-of-two length. */
export function fft(re: Float32Array | Float64Array, im: Float32Array | Float64Array): void {
  const n = re.length;
  if (n !== im.length || n < 2 || (n & (n - 1)) !== 0) throw new Error('FFT size must be a power of two.');
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, ang = -2 * Math.PI / size;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let start = 0; start < n; start += size) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = start + k, b = a + half;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const next = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = next;
      }
    }
  }
}

export type WindowKind = 'hann' | 'hamming' | 'blackman-harris' | 'rectangular';
const windows = new Map<string, { w: Float64Array; ref: number }>();
/** A window function and the level a full-scale sine reaches through it (used as the 0 dB reference). */
export function windowOf(kind: WindowKind, size: number): { w: Float64Array; ref: number } {
  const key = `${kind}:${size}`;
  let hit = windows.get(key);
  if (!hit) {
    const w = new Float64Array(size);
    let sum = 0;
    for (let i = 0; i < size; i++) {
      const x = 2 * Math.PI * i / size;
      w[i] = kind === 'hamming' ? 0.54 - 0.46 * Math.cos(x)
        : kind === 'blackman-harris' ? 0.35875 - 0.48829 * Math.cos(x) + 0.14128 * Math.cos(2 * x) - 0.01168 * Math.cos(3 * x)
        : kind === 'rectangular' ? 1 : 0.5 - 0.5 * Math.cos(x);
      sum += w[i];
    }
    hit = { w, ref: sum / 2 };
    windows.set(key, hit);
  }
  return hit;
}

/** Level in dB of each frequency bin for one windowed block (Hann unless told otherwise). A full-scale sine reads about 0 dB. */
export function spectrumDb(samples: Float32Array, offset: number, size: number, kind: WindowKind = 'hann'): Float32Array {
  const re = new Float64Array(size), im = new Float64Array(size);
  const { w, ref } = windowOf(kind, size);
  for (let i = 0; i < size; i++) {
    const v = offset + i < samples.length && offset + i >= 0 ? samples[offset + i] : 0;
    re[i] = v * w[i];
  }
  fft(re, im);
  const out = new Float32Array(size / 2);
  for (let i = 0; i < out.length; i++) out[i] = 20 * Math.log10(Math.hypot(re[i], im[i]) / ref + 1e-10);
  return out;
}

/** `columns` evenly spaced spectra across the whole signal. */
export function spectrogram(samples: Float32Array, size: number, columns: number, kind: WindowKind = 'hann'): Float32Array[] {
  const span = Math.max(0, samples.length - size);
  const out: Float32Array[] = [];
  for (let x = 0; x < columns; x++) out.push(spectrumDb(samples, columns > 1 ? Math.round(span * x / (columns - 1)) : 0, size, kind));
  return out;
}

export const hzToMel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
export const melToHz = (mel: number) => 700 * (Math.pow(10, mel / 2595) - 1);
export type FreqScale = 'linear' | 'log' | 'mel';

/** The frequency drawn at `f` (0 = bottom, 1 = top) of an axis running from `lowest` to `top` Hz. */
export function scaleToHz(scale: FreqScale, f: number, lowest: number, top: number): number {
  if (scale === 'log') return lowest * Math.pow(top / lowest, f);
  if (scale === 'mel') return melToHz(hzToMel(lowest) + (hzToMel(top) - hzToMel(lowest)) * f);
  return lowest + (top - lowest) * f;
}
/** The reverse of scaleToHz: where `hz` sits on the axis, 0..1. */
export function hzToScale(scale: FreqScale, hz: number, lowest: number, top: number): number {
  if (scale === 'log') return Math.log(hz / lowest) / Math.log(top / lowest);
  if (scale === 'mel') return (hzToMel(hz) - hzToMel(lowest)) / (hzToMel(top) - hzToMel(lowest));
  return (hz - lowest) / (top - lowest);
}

/** Lowest and highest sample in each of `buckets` equal slices, for drawing a waveform. */
export function waveformPeaks(samples: Float32Array, buckets: number): { min: Float32Array; max: Float32Array } {
  const min = new Float32Array(buckets), max = new Float32Array(buckets);
  const step = samples.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const a = Math.floor(b * step), e = Math.max(a + 1, Math.floor((b + 1) * step));
    let lo = Infinity, hi = -Infinity;
    for (let i = a; i < e && i < samples.length; i++) { const v = samples[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    min[b] = lo === Infinity ? 0 : lo; max[b] = hi === -Infinity ? 0 : hi;
  }
  return { min, max };
}

const hex = (list: string) => list.split(' ').map((h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] as [number, number, number]);
/** Colour maps as evenly spaced stops. Viridis, magma and inferno are the perceptually uniform maps used by scientific plotting tools. */
export const COLOR_MAPS: Record<string, [number, number, number][]> = {
  heat: [[4, 4, 12], [58, 20, 110], [158, 40, 110], [236, 105, 50], [252, 200, 80], [252, 252, 210]],
  magma: hex('000004 140e36 3b0f70 641a80 8c2981 b73779 de4968 f7705c fe9f6d fecf92 fcfdbf'),
  inferno: hex('000004 160b39 420a68 6a176e 932667 bc3754 dd513a f37819 fca50a f6d746 fcffa4'),
  viridis: hex('440154 482878 3e4989 31688e 26828e 1f9e89 35b779 6ece58 b5de2b fde725'),
  grey: [[0, 0, 0], [255, 255, 255]],
  'grey-inverted': [[255, 255, 255], [0, 0, 0]],
};
export type ColorMap = keyof typeof COLOR_MAPS;

/** Colour for a 0..1 level on a named map. */
export function colorAt(map: string, t: number): [number, number, number] {
  const stops = COLOR_MAPS[map] ?? COLOR_MAPS.heat;
  const x = Math.min(1, Math.max(0, t || 0)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  return [0, 1, 2].map((k) => Math.round(stops[i][k] + (stops[i + 1][k] - stops[i][k]) * f)) as [number, number, number];
}

/** Dark-to-bright colour for a 0..1 level (black, violet, orange, pale yellow). */
export const heat = (t: number): [number, number, number] => colorAt('heat', t);

// ---------------------------------------------------------------- loudness (ITU-R BS.1770-4 / EBU R128)

/** Run one biquad over a channel in double precision. */
function biquad(x: Float32Array | Float64Array, b0: number, b1: number, b2: number, a1: number, a2: number): Float64Array {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o;
  }
  return y;
}

/** K-weighting: a high shelf (the head) followed by a high-pass, with coefficients worked out for the sample rate. */
export function kWeight(c: Float32Array, sampleRate: number): Float64Array {
  let k = Math.tan(Math.PI * 1681.974450955533 / sampleRate);
  const q1 = 0.7071752369554196, vh = Math.pow(10, 3.999843853973347 / 20), vb = Math.pow(vh, 0.4996667741545416);
  let a0 = 1 + k / q1 + k * k;
  const shelved = biquad(c, (vh + vb * k / q1 + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q1 + k * k) / a0, 2 * (k * k - 1) / a0, (1 - k / q1 + k * k) / a0);
  k = Math.tan(Math.PI * 38.13547087602444 / sampleRate);
  const q2 = 0.5003270373238773;
  a0 = 1 + k / q2 + k * k;
  return biquad(shelved, 1, -2, 1, 2 * (k * k - 1) / a0, (1 - k / q2 + k * k) / a0);
}

const lufs = (energy: number) => (energy > 0 ? -0.691 + 10 * Math.log10(energy) : -Infinity);
/** Channel weights: 1 for front channels, 1.41 for surrounds, 0 for the LFE of a 5.1 layout. */
const channelWeight = (i: number, count: number) => (count >= 6 ? (i === 3 ? 0 : i >= 4 ? 1.41 : 1) : 1);

/** Gated mean of block energies: drop blocks under -70 LUFS, then those more than `relative` LU under the mean of the rest. */
function gated(blocks: number[], relative: number): { kept: number[]; threshold: number } {
  const loud = blocks.filter((e) => lufs(e) > -70);
  if (!loud.length) return { kept: [], threshold: -70 };
  const threshold = lufs(loud.reduce((a, b) => a + b, 0) / loud.length) + relative;
  return { kept: loud.filter((e) => lufs(e) > threshold), threshold };
}

/** The three in-between phases of a 4x oversampler: 12 taps each of a Hann-windowed sinc. */
const TP_TAPS = 12, TP_HALF = TP_TAPS / 2;
let tpPhases: Float64Array[] | null = null;
function oversamplePhases(): Float64Array[] {
  if (tpPhases) return tpPhases;
  tpPhases = [1, 2, 3].map((ph) => {
    const h = new Float64Array(TP_TAPS), frac = ph / 4;
    let sum = 0;
    for (let t = 0; t < TP_TAPS; t++) {
      const x = t - (TP_HALF - 1) - frac;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      h[t] = sinc * (0.5 + 0.5 * Math.cos(Math.PI * x / TP_HALF));
      sum += h[t];
    }
    for (let t = 0; t < TP_TAPS; t++) h[t] /= sum;
    return h;
  });
  return tpPhases;
}
/** The largest level the wave reaches between sample `i` and the next one (the three 4x-oversampled points). */
function between(c: Float32Array, i: number, phases: Float64Array[]): number {
  let best = 0;
  for (const h of phases) {
    let v = 0;
    for (let t = 0; t < TP_TAPS; t++) { const j = i + t - (TP_HALF - 1); if (j >= 0 && j < c.length) v += c[j] * h[t]; }
    if (v < 0) v = -v;
    if (v > best) best = v;
  }
  return best;
}

/** Peak after 4x oversampling (what a converter would reconstruct between samples), as a linear gain. */
export function truePeak(c: Float32Array): number {
  let pk = 0;
  for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > pk) pk = a; }
  if (pk === 0 || c.length < 4) return pk;
  // Only stretches near the loudest samples can hold the true peak.
  const near = pk * 0.4, phases = oversamplePhases();
  let best = pk;
  for (let i = 0; i < c.length - 1; i++) {
    if (Math.abs(c[i]) < near && Math.abs(c[i + 1]) < near) continue;
    const v = between(c, i, phases);
    if (v > best) best = v;
  }
  return best;
}

/**
 * For every frame, the highest level any channel reaches at that sample or between it and its neighbours (4x oversampled).
 * Frames that cannot come near `floor` are left at their plain sample level, which keeps this fast on quiet material.
 */
export function truePeakEnvelope(p: Pcm, floor = 0): Float32Array {
  const n = frames(p), env = new Float32Array(n), phases = oversamplePhases(), near = floor * 0.4;
  for (const c of p.channels) {
    let prev = 0;                                             // the level between frame i-1 and frame i
    for (let i = 0; i < n; i++) {
      const a = Math.abs(c[i]), b = i + 1 < n ? Math.abs(c[i + 1]) : 0;
      const next = i + 1 < n && (a >= near || b >= near) && (a > 0 || b > 0) ? between(c, i, phases) : 0;
      const v = Math.max(a, prev, next);
      if (v > env[i]) env[i] = v;
      prev = next;
    }
  }
  return env;
}

export interface LimitResult { pcm: Pcm; /** The deepest gain reduction applied, in dB (0 when nothing was limited). */ reductionDb: number; /** Seconds during which the gain was below 1. */ limitedSec: number }

/**
 * Look-ahead true-peak limiter. The gain needed to keep each reconstructed peak under the ceiling is found from the
 * 4x-oversampled envelope, held for the look-ahead window before each peak, released smoothly after it, and smoothed over
 * the same window, so the gain is already down when the peak arrives and never steps. Channels share one gain so the
 * stereo image does not move.
 */
export function limitTruePeak(p: Pcm, ceilingDb = -1, lookaheadMs = 5, releaseMs = 100): LimitResult {
  const n = frames(p), ceiling = dbToGain(ceilingDb);
  const env = truePeakEnvelope(p, ceiling);
  let any = false;
  for (let i = 0; i < n; i++) if (env[i] > ceiling) { any = true; break; }
  if (!any) return { pcm: p, reductionDb: 0, limitedSec: 0 };
  const L = Math.max(1, Math.round(lookaheadMs / 1000 * p.sampleRate));
  // 1. The gain each frame needs, then its minimum over the next L frames (a sliding minimum with a monotonic queue).
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) need[i] = env[i] > ceiling ? ceiling / env[i] : 1;
  const held = new Float32Array(n), queue = new Int32Array(n);
  let head = 0, tail = 0, fed = 0;
  for (let i = 0; i < n; i++) {
    for (const end = Math.min(n - 1, i + L); fed <= end; fed++) {
      while (tail > head && need[queue[tail - 1]] >= need[fed]) tail--;
      queue[tail++] = fed;
    }
    while (queue[head] < i) head++;
    held[i] = need[queue[head]];
  }
  // 2. Release: after a peak the gain climbs back towards 1 exponentially instead of jumping.
  const k = 1 - Math.exp(-1 / Math.max(1, releaseMs / 1000 * p.sampleRate));
  let g = 1;
  for (let i = 0; i < n; i++) { g = Math.min(held[i], g + (1 - g) * k); held[i] = g; }
  // 3. Smooth with a moving average over the look-ahead window. Every value averaged at a peak is already at or below
  //    what that peak needs, so the average is too.
  const gainAt = new Float32Array(n);
  let sum = 0, low = 1, limited = 0;
  for (let i = 0; i < n; i++) {
    sum += held[i];
    if (i >= L) sum -= held[i - L];
    const v = Math.min(1, sum / Math.min(i + 1, L));
    gainAt[i] = Math.min(v, need[i]);
    if (gainAt[i] < low) low = gainAt[i];
    if (gainAt[i] < 0.9999) limited++;
  }
  const channels = p.channels.map((c) => { const out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = c[i] * gainAt[i]; return out; });
  return { pcm: { sampleRate: p.sampleRate, channels }, reductionDb: -gainToDb(low), limitedSec: limited / p.sampleRate };
}

export interface Loudness { integrated: number; range: number; truePeakDb: number; samplePeakDb: number; momentaryMax: number; shortTermMax: number }

/** Integrated loudness (LUFS), loudness range (LU) and true peak (dBTP), measured the way broadcast and streaming meters do. */
export function loudness(p: Pcm): Loudness {
  const rate = p.sampleRate, n = frames(p), count = p.channels.length;
  const step = Math.round(rate / 10);                       // 100 ms slices; gating blocks are built from four (momentary) or thirty (short-term)
  const slices = Math.floor(n / step);
  const energy = new Float64Array(Math.max(0, slices));
  let tp = 0;
  p.channels.forEach((c, ch) => {
    tp = Math.max(tp, truePeak(c));
    const w = channelWeight(ch, count);
    if (!w) return;
    const k = kWeight(c, rate);
    for (let s = 0; s < slices; s++) {
      let sum = 0;
      for (let i = s * step, e = i + step; i < e; i++) sum += k[i] * k[i];
      energy[s] += w * sum / step;
    }
  });
  const windowed = (len: number, hop: number) => {
    const out: number[] = [];
    for (let s = 0; s + len <= slices; s += hop) { let sum = 0; for (let i = 0; i < len; i++) sum += energy[s + i]; out.push(sum / len); }
    return out;
  };
  const momentary = windowed(4, 1), shortTerm = windowed(30, 10);
  const g = gated(momentary, -10).kept;
  const integrated = g.length ? lufs(g.reduce((a, b) => a + b, 0) / g.length) : -Infinity;
  const r = gated(shortTerm, -20).kept.map(lufs).sort((a, b) => a - b);
  const pct = (q: number) => r[Math.min(r.length - 1, Math.max(0, Math.round(q * (r.length - 1))))];
  const max = (list: number[]) => list.reduce((m, e) => Math.max(m, lufs(e)), -Infinity);
  return { integrated, range: r.length > 1 ? pct(0.95) - pct(0.1) : 0, truePeakDb: gainToDb(tp), samplePeakDb: gainToDb(peak(p)),
    momentaryMax: max(momentary), shortTermMax: max(windowed(30, 1)) };
}

export interface LoudnessNormalised {
  pcm: Pcm;
  /** The steady gain applied before the limiter, in dB. */
  gainDb: number;
  /** True when the limiter had to act (a steady gain alone would have passed the peak ceiling). */
  limited: boolean;
  /** The deepest gain reduction the limiter applied, in dB. */
  reductionDb: number;
  /** True when the result is within 0.5 LU of the target. */
  reached: boolean;
  before: Loudness;
  after: Loudness;
}

/**
 * Two-stage loudness normalisation. Stage one measures integrated loudness (BS.1770) and applies one steady gain towards
 * the target. Stage two is a look-ahead true-peak limiter that catches only the peaks the gain pushed past the ceiling.
 * Limiting lowers the loudness a little, so the gain is corrected and the limiter run again until the result is on target.
 * With `limit` off this is the older behaviour: one steady gain, held back so the peak stays under the ceiling.
 */
export function normalizeLoudness(p: Pcm, targetLufs: number, peakDb = -1, limit = true): LoudnessNormalised {
  const before = loudness(p);
  if (!isFinite(before.integrated)) throw new Error('This audio is silent or shorter than 0.4 seconds, so its loudness cannot be measured.');
  const wanted = targetLufs - before.integrated;
  const room = peakDb - before.truePeakDb;
  if (wanted <= room || !limit) {
    const gainDb = Math.min(wanted, room);
    const pcm = gain(p, dbToGain(gainDb));
    const after: Loudness = { ...before, integrated: before.integrated + gainDb, truePeakDb: before.truePeakDb + gainDb, samplePeakDb: before.samplePeakDb + gainDb,
      momentaryMax: before.momentaryMax + gainDb, shortTermMax: before.shortTermMax + gainDb };
    return { pcm, gainDb, limited: false, reductionDb: 0, reached: gainDb >= wanted - 0.5, before, after };
  }
  // The limiter aims a little under the ceiling: smoothing the gain can let a reconstructed peak through by a few hundredths of a dB.
  const MARGIN = 0.15, MAX_REDUCTION = 24;
  let gainDb = wanted, last = -Infinity, best: { pcm: Pcm; gainDb: number; reductionDb: number; after: Loudness } | null = null;
  for (let pass = 0; pass < 8; pass++) {
    const lim = limitTruePeak(gain(p, dbToGain(gainDb)), peakDb - MARGIN);
    let out = lim.pcm, after = loudness(out);
    if (after.truePeakDb > peakDb) { const fix = peakDb - after.truePeakDb - 0.01; out = gain(out, dbToGain(fix)); after = loudness(out); }
    if (!best || Math.abs(after.integrated - targetLufs) < Math.abs(best.after.integrated - targetLufs)) best = { pcm: out, gainDb, reductionDb: lim.reductionDb, after };
    const miss = targetLufs - after.integrated;
    // Stop when on target, when more gain no longer makes it louder (a steady tone cannot be made louder than its peak
    // allows: the limiter takes back everything that is added), or when the limiter is already working absurdly hard.
    if (Math.abs(miss) <= 0.05 || after.integrated - last < 0.1 || lim.reductionDb > MAX_REDUCTION) break;
    last = after.integrated;
    gainDb += miss;
  }
  return { pcm: best!.pcm, gainDb: best!.gainDb, limited: true, reductionDb: best!.reductionDb, reached: Math.abs(best!.after.integrated - targetLufs) <= 0.5, before, after: best!.after };
}

// ---------------------------------------------------------------- time stretch (on-device fallback)

/** Change length without changing pitch using WSOLA: overlap-add of short windows, each nudged to line up with the last. */
export function timeStretch(p: Pcm, tempo: number): Pcm {
  if (!(tempo > 0)) throw new Error('Tempo must be greater than zero.');
  if (tempo === 1) return p;
  const n = frames(p), rate = p.sampleRate;
  const win = Math.max(256, Math.round(rate * 0.04) & ~1), hop = win >> 1, seek = Math.round(rate * 0.012);
  const outLen = Math.max(1, Math.round(n / tempo));
  const guide = p.channels.length > 1 ? toMono(p).channels[0] : p.channels[0];
  const out = p.channels.map(() => new Float32Array(outLen + win));
  const hann = new Float32Array(win);
  for (let i = 0; i < win; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / win);
  let prev = 0;                                            // where the last window was taken from
  for (let o = 0; o < outLen; o += hop) {
    const ideal = Math.round(o * tempo);
    let at = ideal;
    if (o > 0) {
      // Find the offset near `ideal` that best continues what naturally follows the previous window.
      const want = prev + hop;
      let best = -Infinity;
      const lo = Math.max(0, ideal - seek), hi = Math.min(n - win, ideal + seek);
      for (let c = lo; c <= hi; c += 2) {
        let score = 0;
        for (let i = 0; i < hop; i += 4) score += (guide[c + i] ?? 0) * (guide[want + i] ?? 0);
        if (score > best) { best = score; at = c; }
      }
    }
    at = Math.max(0, Math.min(Math.max(0, n - win), at));
    for (let ch = 0; ch < out.length; ch++) {
      const src = p.channels[ch], dst = out[ch];
      for (let i = 0; i < win && at + i < n; i++) dst[o + i] += src[at + i] * hann[i];
    }
    prev = at;
  }
  return { sampleRate: rate, channels: out.map((c) => c.subarray(0, outLen).slice()) };
}

/** Shift pitch by semitones and keep the length: stretch in time, then resample back. */
export function pitchShift(p: Pcm, semitones: number): Pcm {
  if (!semitones) return p;
  const ratio = Math.pow(2, semitones / 12), n = frames(p);
  const stretched = timeStretch(p, 1 / ratio);
  return { sampleRate: p.sampleRate, channels: stretched.channels.map((c) => resampleChannel(c, n)) };
}

// ---------------------------------------------------------------- generators

/** Short raised-cosine ramps at both ends so a tone does not click. */
function edges(c: Float32Array, ramp: number): Float32Array {
  const r = Math.min(ramp, Math.floor(c.length / 2));
  for (let i = 0; i < r; i++) { const g = 0.5 - 0.5 * Math.cos(Math.PI * i / r); c[i] *= g; c[c.length - 1 - i] *= g; }
  return c;
}

/** Two sines, one per ear, `beat` Hz apart. Needs headphones to be heard as a beat. */
export function binaural(carrier: number, beat: number, durationSec: number, volume = 0.5, sampleRate = 44100, fadeSec = 1): Pcm {
  const n = Math.max(1, Math.round(durationSec * sampleRate));
  const l = new Float32Array(n), r = new Float32Array(n);
  const wl = 2 * Math.PI * carrier / sampleRate, wr = 2 * Math.PI * (carrier + beat) / sampleRate;
  for (let i = 0; i < n; i++) { l[i] = volume * Math.sin(wl * i); r[i] = volume * Math.sin(wr * i); }
  const ramp = Math.round(fadeSec * sampleRate);
  return { sampleRate, channels: [edges(l, ramp), edges(r, ramp)] };
}

/** Row and column frequencies (Hz) for each telephone key. */
export const DTMF: Record<string, [number, number]> = {
  '1': [697, 1209], '2': [697, 1336], '3': [697, 1477], A: [697, 1633],
  '4': [770, 1209], '5': [770, 1336], '6': [770, 1477], B: [770, 1633],
  '7': [852, 1209], '8': [852, 1336], '9': [852, 1477], C: [852, 1633],
  '*': [941, 1209], '0': [941, 1336], '#': [941, 1477], D: [941, 1633],
};

/** The keys in a typed number. Spaces, dashes, dots, brackets and a leading + are ignored. */
export function dtmfKeys(text: string): string[] {
  const keys: string[] = [];
  for (const ch of text.toUpperCase()) {
    if (/[\s\-().+]/.test(ch)) continue;
    if (!DTMF[ch]) throw new Error(`"${ch}" is not a telephone key. Use 0-9, *, # and A-D.`);
    keys.push(ch);
  }
  return keys;
}

export function dtmf(text: string, toneMs = 120, gapMs = 80, volume = 0.5, sampleRate = 44100): Pcm {
  const keys = dtmfKeys(text);
  const tone = Math.max(1, Math.round(toneMs / 1000 * sampleRate)), gap = Math.max(0, Math.round(gapMs / 1000 * sampleRate));
  const out = new Float32Array(keys.length * tone + Math.max(0, keys.length - 1) * gap);
  keys.forEach((key, k) => {
    const [lo, hi] = DTMF[key];
    const burst = new Float32Array(tone);
    for (let i = 0; i < tone; i++) burst[i] = volume * 0.5 * (Math.sin(2 * Math.PI * lo * i / sampleRate) + Math.sin(2 * Math.PI * hi * i / sampleRate));
    out.set(edges(burst, Math.round(sampleRate * 0.002)), k * (tone + gap));
  });
  return { sampleRate, channels: [out] };
}

/** A sine that glides from `from` Hz to `to` Hz. Logarithmic spends equal time in each octave. */
export function sweep(from: number, to: number, durationSec: number, curve: 'linear' | 'log' = 'log', volume = 0.5, sampleRate = 44100): Pcm {
  if (curve === 'log' && (from <= 0 || to <= 0)) throw new Error('A logarithmic sweep needs both frequencies above 0 Hz.');
  const n = Math.max(1, Math.round(durationSec * sampleRate));
  const out = new Float32Array(n);
  const T = n / sampleRate;
  const k = curve === 'log' && from !== to ? Math.log(to / from) : 0;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    // Phase is the integral of the frequency curve, so the pitch at time t is exact.
    const phase = k ? 2 * Math.PI * from * T / k * (Math.exp(k * t / T) - 1) : 2 * Math.PI * (from * t + (to - from) * t * t / (2 * T));
    out[i] = volume * Math.sin(phase);
  }
  return { sampleRate, channels: [edges(out, Math.round(sampleRate * 0.005))] };
}

/** Frequency of a sweep at time t, matching `sweep`. */
export function sweepFrequency(from: number, to: number, durationSec: number, t: number, curve: 'linear' | 'log' = 'log'): number {
  const x = Math.min(1, Math.max(0, t / durationSec));
  return curve === 'log' ? from * Math.pow(to / from, x) : from + (to - from) * x;
}
