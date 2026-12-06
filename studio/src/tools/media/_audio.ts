/** Browser-only parts of the audio tools: decoding with Web Audio and drawing on canvas. */
import type { Output } from '~/core/types';
import { rename } from '~/tools/_shared/files';
import { canvasBlob, makeCanvas } from '~/tools/_shared/image';
import { changeSpeed, colorAt, COLOR_MAPS, frames, hzToScale, scaleToHz, seconds, toMono, waveformPeaks, type FreqScale, type Pcm, type WindowKind } from './_dsp';
import { offload } from './_offload';
import { wavBlob } from './_wav';

type Ctor<T> = new (...args: any[]) => T;
const win = () => globalThis as unknown as { AudioContext?: Ctor<AudioContext>; webkitAudioContext?: Ctor<AudioContext>; OfflineAudioContext?: Ctor<OfflineAudioContext>; webkitOfflineAudioContext?: Ctor<OfflineAudioContext> };

const cache = new WeakMap<File, Promise<Pcm>>();

/** Decode any audio file the browser understands. Results are cached per file, so never change the arrays in place. */
export function decodeFile(file: File): Promise<Pcm> {
  let hit = cache.get(file);
  if (!hit) {
    hit = decode(file);
    cache.set(file, hit);
    hit.catch(() => cache.delete(file));
  }
  return hit;
}

async function decode(file: File): Promise<Pcm> {
  const Ctx = win().AudioContext ?? win().webkitAudioContext;
  if (!Ctx) throw new Error('This app cannot decode audio here because the Web Audio API is not available.');
  const ctx = new Ctx();
  try {
    const data = await file.arrayBuffer();
    let buf: AudioBuffer;
    try { buf = await ctx.decodeAudioData(data); }
    catch { throw new Error(`"${file.name}" could not be decoded as audio. Try the Convert format mode to turn it into WAV or MP3 first.`); }
    if (!buf.length) throw new Error(`"${file.name}" contains no audio.`);
    const channels: Float32Array[] = [];
    for (let i = 0; i < buf.numberOfChannels; i++) channels.push(buf.getChannelData(i).slice());
    return { sampleRate: buf.sampleRate, channels };
  } finally { void ctx.close?.().catch(() => {}); }
}

/** Speed change through the browser's resampler (cleaner than straight-line interpolation); falls back to our own. */
export async function renderSpeed(p: Pcm, speed: number): Promise<Pcm> {
  const Offline = win().OfflineAudioContext ?? win().webkitOfflineAudioContext;
  if (!Offline) return changeSpeed(p, speed);
  try {
    const length = Math.max(1, Math.round(frames(p) / speed));
    const ctx = new Offline(p.channels.length, length, p.sampleRate);
    const buf = ctx.createBuffer(p.channels.length, frames(p), p.sampleRate);
    p.channels.forEach((c, i) => buf.getChannelData(i).set(c));
    const src = ctx.createBufferSource();
    src.buffer = buf; src.playbackRate.value = speed;
    src.connect(ctx.destination); src.start();
    const out = await ctx.startRendering();
    const channels: Float32Array[] = [];
    for (let i = 0; i < out.numberOfChannels; i++) channels.push(out.getChannelData(i).slice());
    return { sampleRate: p.sampleRate, channels };
  } catch { return changeSpeed(p, speed); }
}

/** A playable WAV result. */
export const audioOut = (p: Pcm, name: string, suffix = ''): Output =>
  ({ kind: 'media', type: 'audio', blob: wavBlob(p), filename: rename(name, suffix, 'wav') });

/** 75.5 -> "1:15", or "1:15.5" with one decimal place. */
export const clock = (sec: number, decimals = 0): string => {
  const s = Math.max(0, sec), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s - h * 3600 - m * 60;
  const rs = decimals ? r.toFixed(decimals).padStart(3 + decimals, '0') : String(Math.floor(r)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rs}` : `${m}:${rs}`;
};

const niceStep = (range: number, target: number) => {
  const raw = range / target, pow = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
};

export interface WaveOpts { width: number; height: number; color: string; background: string; style: 'filled' | 'bars' | 'mirror'; split: boolean; axis: boolean }

export async function drawWaveform(p: Pcm, o: WaveOpts): Promise<Blob> {
  const { canvas, ctx } = makeCanvas(o.width, o.height);
  if (o.background !== 'transparent') { ctx.fillStyle = o.background; ctx.fillRect(0, 0, o.width, o.height); }
  const rows = o.split ? p.channels : toMono(p).channels;
  const axisH = o.axis ? 18 : 0;
  const rowH = (o.height - axisH) / rows.length;
  const barW = o.style === 'bars' ? 3 : 1, gap = o.style === 'bars' ? 2 : 0;
  const buckets = Math.max(1, Math.floor(o.width / (barW + gap)));
  ctx.fillStyle = o.color;
  rows.forEach((c, r) => {
    const { min, max } = waveformPeaks(c, buckets);
    const mid = r * rowH + rowH / 2, half = rowH / 2 - 2;
    for (let b = 0; b < buckets; b++) {
      let lo = min[b], hi = max[b];
      if (o.style !== 'filled') { const a = Math.max(Math.abs(lo), Math.abs(hi)); lo = -a; hi = a; }
      const top = mid - hi * half, h = Math.max(1, (hi - lo) * half);
      if (o.style === 'bars') { ctx.beginPath(); ctx.roundRect(b * (barW + gap), top, barW, h, 1.5); ctx.fill(); }
      else ctx.fillRect(b, top, 1, h);
    }
  });
  if (o.axis) {
    const total = seconds(p), step = niceStep(total, Math.max(2, o.width / 110));
    ctx.globalAlpha = 0.7; ctx.font = '10px ui-monospace, Menlo, monospace'; ctx.textBaseline = 'bottom';
    for (let t = 0; t <= total; t += step) {
      const x = t / total * o.width;
      ctx.fillRect(x, o.height - axisH, 1, 4);
      ctx.fillText(clock(t, step < 0.1 ? 2 : step < 1 ? 1 : 0), Math.min(x + 3, o.width - 34), o.height - 2);
    }
    ctx.globalAlpha = 1;
  }
  return canvasBlob(canvas, 'png');
}

export interface SpectroOpts { width: number; height: number; fftSize: number; rangeDb: number; maxHz: number; minHz?: number; scale: FreqScale; axis: boolean; colors?: string; window?: WindowKind }

const MARKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 40000];

export async function drawSpectrogram(p: Pcm, o: SpectroOpts): Promise<Blob> {
  const mono = toMono(p).channels[0];
  const map = o.colors && COLOR_MAPS[o.colors] ? o.colors : 'heat';
  const padL = o.axis ? 46 : 0, padB = o.axis ? 18 : 0, padR = o.axis ? 54 : 0;
  const w = Math.max(16, o.width - padL - padR), h = Math.max(16, o.height - padB);
  const cols = await offload('spectrogram', mono, o.fftSize, w, o.window ?? 'hann');
  const nyquist = p.sampleRate / 2, top = Math.min(o.maxHz > 0 ? o.maxHz : nyquist, nyquist);
  const bins = o.fftSize / 2;
  const lowest = Math.min(top / 2, Math.max(o.minHz ?? 0, o.scale === 'log' ? Math.max(20, p.sampleRate / o.fftSize) : 0));
  // Each pixel row covers a band of bins: one bin is read with interpolation, several are shown by their loudest.
  const rowLo = new Float32Array(h), rowHi = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    const f0 = scaleToHz(o.scale, 1 - (y + 1) / h, lowest, top), f1 = scaleToHz(o.scale, 1 - y / h, lowest, top);
    rowLo[y] = Math.min(bins - 1, f0 / nyquist * bins); rowHi[y] = Math.min(bins - 1, f1 / nyquist * bins);
  }
  const lut = Array.from({ length: 256 }, (_, i) => colorAt(map, i / 255));
  const dark = lut[0][0] + lut[0][1] + lut[0][2] < 380;

  const { canvas, ctx } = makeCanvas(o.width, o.height);
  ctx.fillStyle = `rgb(${lut[0].join(',')})`; ctx.fillRect(0, 0, o.width, o.height);
  const img = ctx.createImageData(w, h);
  for (let x = 0; x < w; x++) {
    const col = cols[x];
    for (let y = 0; y < h; y++) {
      const lo = rowLo[y], hi = rowHi[y];
      let db: number;
      if (hi - lo <= 1) {
        const b = (lo + hi) / 2, i = Math.floor(b), f = b - i;
        db = col[i] + ((col[Math.min(bins - 1, i + 1)] ?? col[i]) - col[i]) * f;
      } else {
        db = -Infinity;
        for (let i = Math.floor(lo), e = Math.ceil(hi); i <= e && i < bins; i++) if (col[i] > db) db = col[i];
      }
      const [r, g, bl] = lut[Math.max(0, Math.min(255, Math.round((db + o.rangeDb) / o.rangeDb * 255)))];
      const at = (y * w + x) * 4;
      img.data[at] = r; img.data[at + 1] = g; img.data[at + 2] = bl; img.data[at + 3] = 255;
    }
  }
  ctx.putImageData(img, padL, 0);
  if (o.axis) {
    ctx.fillStyle = dark ? '#c8c8d8' : '#30303a'; ctx.font = '10px ui-monospace, Menlo, monospace';
    const total = seconds(p), step = niceStep(total, Math.max(2, w / 110));
    ctx.textBaseline = 'bottom';
    for (let t = 0; t <= total; t += step) {
      const x = padL + t / total * w;
      ctx.fillRect(x, h, 1, 4);
      ctx.fillText(clock(t, step < 0.1 ? 2 : step < 1 ? 1 : 0), Math.min(x + 3, padL + w - 34), o.height - 2);
    }
    ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    const marks = o.scale === 'linear' ? Array.from({ length: 6 }, (_, i) => lowest + (top - lowest) * i / 5) : MARKS.filter((f) => f >= Math.max(lowest, 20) && f <= top);
    for (const hz of marks) {
      const y = (1 - hzToScale(o.scale, hz, lowest, top)) * (h - 1);
      ctx.fillRect(padL - 4, y, 4, 1);
      ctx.fillText(hz >= 1000 ? `${+(hz / 1000).toFixed(1)}k` : String(Math.round(hz)), padL - 6, Math.min(h - 6, Math.max(6, y)));
    }
    // Level legend: what the colours mean in dB below full scale.
    const lx = padL + w + 10, lh = Math.max(20, h - 24), ly = 12;
    for (let y = 0; y < lh; y++) { ctx.fillStyle = `rgb(${lut[Math.round((1 - y / (lh - 1)) * 255)].join(',')})`; ctx.fillRect(lx, ly + y, 10, 1); }
    ctx.fillStyle = dark ? '#c8c8d8' : '#30303a'; ctx.textAlign = 'left';
    ctx.fillText('0 dB', lx + 14, ly + 4); ctx.fillText(`-${Math.round(o.rangeDb / 2)}`, lx + 14, ly + lh / 2); ctx.fillText(`-${o.rangeDb}`, lx + 14, ly + lh - 4);
  }
  return canvasBlob(canvas, 'png');
}
