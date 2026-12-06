import { describe, expect, it } from 'vitest';
import { Idle, type RunContext } from '~/core/types';
import {
  binaural, changeSpeed, channelStats, colorAt, cutOut, dbToGain, dtmf, dtmfKeys, DTMF, fade, fft, frames, gain, gainToDb, heat, hzToMel, hzToScale, join, kWeight, limitTruePeak, loudness, melToHz, normalize,
  normalizeLoudness, peak, pitchShift, removeSilence, resampleChannel, reverse, rms, scaleToHz, seconds, silentRanges, spectrogram, spectrumDb, sweep, sweepFrequency, timeStretch, toMono, trim, truePeak,
  truePeakEnvelope, waveformPeaks, windowOf, type Pcm,
} from './_dsp';
import { withDefaults } from '~/core/runner';
import { depthFor, encodeParams, extOf, FLAC_DEPTHS, LOUDNESS_PRESETS, loudnessTarget, saveOptions } from './_formats';
import { saveAudio } from './_progress';
import { fakeBackend, fakeDecoder } from './_testkit';
import { decodeWav16, encodeWav, wavInfo } from './_wav';
import tool, { loudnessRows } from './audio-edit';

const pcm = (rate: number, ...ch: number[][]): Pcm => ({ sampleRate: rate, channels: ch.map((c) => Float32Array.from(c)) });
const sine = (hz: number, sec: number, rate = 8000, amp = 1) => Float32Array.from({ length: Math.round(sec * rate) }, (_, i) => amp * Math.sin(2 * Math.PI * hz * i / rate));
const arr = (c: Float32Array) => Array.from(c, (v) => +v.toFixed(4));
const loudestBin = (c: Float32Array) => c.reduce((best, v, i) => (v > c[best] ? i : best), 0);

describe('WAV encoder', () => {
  it('writes a correct 44-byte header', () => {
    const bytes = encodeWav(pcm(44100, [0, 0.5, -0.5], [1, -1, 0]));
    const v = new DataView(bytes.buffer);
    const tag = (at: number) => String.fromCharCode(...bytes.slice(at, at + 4));
    expect(bytes.length).toBe(44 + 3 * 2 * 2);
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(v.getUint32(4, true)).toBe(bytes.length - 8);
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint32(28, true)).toBe(44100 * 4);
    expect(v.getUint16(32, true)).toBe(4);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(12);
  });
  it('interleaves channels and scales to 16 bits', () => {
    const v = new DataView(encodeWav(pcm(8000, [0, 0.5, -0.5], [1, -1, 0])).buffer);
    const samples = Array.from({ length: 6 }, (_, i) => v.getInt16(44 + i * 2, true));
    expect(samples).toEqual([0, 32767, 16384, -32768, -16384, 0]);
  });
  it('clips out-of-range values and treats NaN as silence', () => {
    const v = new DataView(encodeWav(pcm(8000, [2, -3, NaN])).buffer);
    expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true)]).toEqual([32767, -32768, 0]);
  });
  it('round-trips through the reader', () => {
    const src = pcm(22050, [0, 0.25, -0.25, 0.9], [0.1, -0.1, 0.5, -1]);
    const back = decodeWav16(encodeWav(src));
    expect(back.sampleRate).toBe(22050);
    expect(back.channels).toHaveLength(2);
    back.channels.forEach((c, i) => c.forEach((s, j) => expect(s).toBeCloseTo(src.channels[i][j], 3)));
  });
  it('reads header details and rejects other files', () => {
    expect(wavInfo(encodeWav(pcm(48000, [0, 0])))).toMatchObject({ format: 1, channels: 1, sampleRate: 48000, bitsPerSample: 16, dataOffset: 44, dataBytes: 4 });
    expect(wavInfo(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(wavInfo(new TextEncoder().encode('ID3 this is not a wav file'))).toBeNull();
    expect(() => encodeWav({ sampleRate: 8000, channels: [] })).toThrow();
  });
});

describe('FFT', () => {
  it('turns an impulse into a flat spectrum', () => {
    const re = new Float64Array(8), im = new Float64Array(8);
    re[0] = 1; fft(re, im);
    expect(Array.from(re)).toEqual(Array(8).fill(1));
    expect(Array.from(im).every((v) => Math.abs(v) < 1e-12)).toBe(true);
  });
  it('matches a direct DFT', () => {
    const n = 16, x = Array.from({ length: n }, (_, i) => Math.sin(i * 0.7) + 0.3 * Math.cos(i * 2.1) + i / n);
    const re = Float64Array.from(x), im = new Float64Array(n);
    fft(re, im);
    for (let k = 0; k < n; k++) {
      let r = 0, j = 0;
      for (let t = 0; t < n; t++) { r += x[t] * Math.cos(2 * Math.PI * k * t / n); j -= x[t] * Math.sin(2 * Math.PI * k * t / n); }
      expect(re[k]).toBeCloseTo(r, 9); expect(im[k]).toBeCloseTo(j, 9);
    }
  });
  it('puts a sine in the right bin with magnitude N/2', () => {
    const n = 64, re = Float64Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 5 * i / n)), im = new Float64Array(n);
    fft(re, im);
    const mag = Array.from(re, (r, i) => Math.hypot(r, im[i]));
    expect(mag[5]).toBeCloseTo(32, 9); expect(mag[59]).toBeCloseTo(32, 9); expect(mag[4]).toBeLessThan(1e-9);
  });
  it('rejects sizes that are not a power of two', () => {
    expect(() => fft(new Float64Array(12), new Float64Array(12))).toThrow(/power of two/);
  });
  it('reads a full-scale sine as about 0 dB at its frequency', () => {
    const s = spectrumDb(sine(1000, 1), 0, 1024);
    expect(loudestBin(s)).toBe(128);            // 1000 Hz / (8000 / 1024)
    expect(s[128]).toBeGreaterThan(-0.5); expect(s[128]).toBeLessThan(0.5);
    expect(s[400]).toBeLessThan(-80);
  });
  it('builds a spectrogram that follows a change in pitch', () => {
    const a = sine(500, 0.5), b = sine(2000, 0.5), both = new Float32Array(a.length + b.length);
    both.set(a); both.set(b, a.length);
    const cols = spectrogram(both, 256, 10);
    expect(cols).toHaveLength(10);
    expect(cols[0]).toHaveLength(128);
    expect(loudestBin(cols[0])).toBe(16); expect(loudestBin(cols[9])).toBe(64);
    expect(spectrogram(new Float32Array(10), 64, 3)).toHaveLength(3);   // shorter than one window
  });
  it('maps levels to colours from dark to bright', () => {
    expect(heat(0)).toEqual([4, 4, 12]); expect(heat(1)).toEqual([252, 252, 210]); expect(heat(-5)).toEqual(heat(0)); expect(heat(9)).toEqual(heat(1));
    const lum = [0, 0.25, 0.5, 0.75, 1].map((t) => heat(t).reduce((a, b) => a + b, 0));
    expect([...lum].sort((x, y) => x - y)).toEqual(lum);
  });
});

describe('buffer operations', () => {
  const ramp = pcm(10, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((v) => v / 10));
  it('trims and cuts by time', () => {
    expect(arr(trim(ramp, 0.2, 0.5).channels[0])).toEqual([0.2, 0.3, 0.4]);
    expect(arr(trim(ramp, 0.8).channels[0])).toEqual([0.8, 0.9]);
    expect(arr(trim(ramp, 0.8, 99).channels[0])).toEqual([0.8, 0.9]);
    expect(arr(cutOut(ramp, 0.2, 0.8).channels[0])).toEqual([0, 0.1, 0.8, 0.9]);
    expect(() => trim(ramp, 0.5, 0.2)).toThrow(/later than the start/);
    expect(() => cutOut(ramp, 0, 0)).toThrow(/nothing would be left/);
    expect(seconds(ramp)).toBe(1);
  });
  it('fades in and out without touching the middle', () => {
    const ones = pcm(10, Array(10).fill(1));
    const out = arr(fade(ones, 0.4, 0.2).channels[0]);
    expect(out).toEqual([0, 0.25, 0.5, 0.75, 1, 1, 1, 1, 0.5, 0]);
    expect(arr(ones.channels[0])).toEqual(Array(10).fill(1));                      // source untouched
    const smooth = fade(ones, 0.4, 0, 'smooth').channels[0];
    expect(smooth[0]).toBe(0); expect(smooth[2]).toBeCloseTo(0.5, 6); expect(smooth[9]).toBe(1);
    expect(arr(fade(ones, 99, 0).channels[0])[5]).toBe(0.5);                         // longer than the clip is capped
  });
  it('changes gain and measures levels', () => {
    const p = pcm(10, [0.5, -0.25], [0.1, 0]);
    expect(arr(gain(p, 2).channels[0])).toEqual([1, -0.5]);
    expect(peak(p)).toBe(0.5);
    expect(rms(pcm(10, [1, -1, 1, -1]))).toBe(1);
    expect(rms(pcm(8000, Array.from(sine(100, 1))))).toBeCloseTo(Math.SQRT1_2, 3);
    expect(dbToGain(-6.0206)).toBeCloseTo(0.5, 4); expect(gainToDb(0.5)).toBeCloseTo(-6.0206, 3); expect(gainToDb(0)).toBe(-Infinity);
    expect(channelStats(Float32Array.from([1, -1, 0.5, 0.5]))).toMatchObject({ peak: 1, clipped: 2, dc: 0.25 });
  });
  it('normalises to a peak or RMS target', () => {
    const p = pcm(10, [0.25, -0.5, 0.1]);
    const a = normalize(p, 0);
    expect(peak(a.pcm)).toBeCloseTo(1, 6); expect(a.gainDb).toBeCloseTo(6.0206, 3);
    expect(peak(normalize(p, -6).pcm)).toBeCloseTo(dbToGain(-6), 6);
    const tone = pcm(8000, Array.from(sine(100, 1, 8000, 0.1)));
    expect(gainToDb(rms(normalize(tone, -20, 'rms').pcm))).toBeCloseTo(-20, 1);
    expect(peak(normalize(tone, 0, 'rms').pcm)).toBeLessThanOrEqual(1.000001);     // never clips
    expect(() => normalize(pcm(10, [0, 0]), -1)).toThrow(/silent/);
  });
  it('reverses each channel', () => {
    const r = reverse(pcm(10, [1, 2, 3], [4, 5, 6]));
    expect(arr(r.channels[0])).toEqual([3, 2, 1]); expect(arr(r.channels[1])).toEqual([6, 5, 4]);
  });
  it('mixes stereo down to mono', () => {
    const st = pcm(10, [1, 0, -1], [0, 0.5, -1]);
    expect(arr(toMono(st).channels[0])).toEqual([0.5, 0.25, -1]);
    expect(arr(toMono(st, 'left').channels[0])).toEqual([1, 0, -1]);
    expect(arr(toMono(st, 'right').channels[0])).toEqual([0, 0.5, -1]);
    expect(toMono(pcm(10, [0.3])).channels).toHaveLength(1);
  });
  it('joins clips, with gaps, crossfades and mixed formats', () => {
    const a = pcm(10, [1, 1, 1, 1]), b = pcm(10, [0.5, 0.5, 0.5, 0.5]);
    expect(arr(join([a, b]).channels[0])).toEqual([1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5]);
    expect(arr(join([a, b], 0.2).channels[0])).toEqual([1, 1, 1, 1, 0, 0, 0.5, 0.5, 0.5, 0.5]);
    const x = join([a, b], 0, 0.2).channels[0];
    expect(x).toHaveLength(6);
    expect(arr(x)).toEqual([1, 1, 1, 0.75, 0.5, 0.5]);                               // overlap blends 1 -> 0.5
    const mixed = join([pcm(10, [1, 1], [0, 0]), pcm(20, [0.5, 0.5, 0.5, 0.5])]);
    expect(mixed.sampleRate).toBe(10); expect(mixed.channels).toHaveLength(2);
    expect(arr(mixed.channels[0])).toEqual([1, 1, 0.5, 0.5]); expect(arr(mixed.channels[1])).toEqual([0, 0, 0.5, 0.5]);
    expect(() => join([])).toThrow();
  });
  it('changes speed by resampling', () => {
    expect(arr(resampleChannel(Float32Array.from([0, 1, 2, 3]), 8))).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3]);
    const tone = pcm(8000, Array.from(sine(250, 1)));
    const fast = changeSpeed(tone, 2);
    expect(frames(fast)).toBe(4000); expect(fast.sampleRate).toBe(8000);
    expect(loudestBin(spectrumDb(fast.channels[0], 0, 1024))).toBe(64);             // 250 Hz became 500 Hz
    expect(frames(changeSpeed(tone, 0.5))).toBe(16000);
    expect(() => changeSpeed(tone, 0)).toThrow();
  });
  it('finds and removes silence', () => {
    const quiet = Array(10).fill(0.001), loud = Array(10).fill(0.5);
    const p = pcm(100, [...quiet, ...loud, ...quiet, ...quiet, ...loud, ...quiet.slice(0, 3), ...loud]);
    expect(silentRanges(p, -40, 0.05)).toEqual([[0, 10], [20, 40], [50, 53]].filter(([a, b]) => b - a >= 5));
    const r = removeSilence(p, -40, 0.05);
    expect(r.cuts).toBe(2); expect(r.removedSec).toBeCloseTo(0.3, 6); expect(frames(r.pcm)).toBe(33);
    const padded = removeSilence(p, -40, 0.05, 0.02);
    expect(frames(padded.pcm)).toBe(33 + 2 + 4);                                     // 2 kept before the first sound, 2 + 2 around the pause
    expect(removeSilence(p, -80, 0.05).cuts).toBe(0);
    expect(() => removeSilence(pcm(100, quiet), -40, 0.01)).toThrow(/Lower the threshold/);
    const stereo = pcm(100, [...quiet, ...quiet], [...quiet, ...loud]);
    expect(silentRanges(stereo, -40, 0.05)).toEqual([[0, 10]]);                      // silent only where every channel is
  });
  it('summarises a waveform into min and max per bucket', () => {
    const { min, max } = waveformPeaks(Float32Array.from([0, 1, -1, 0.5, 0.2, -0.3]), 3);
    expect(arr(min)).toEqual([0, -1, -0.3]); expect(arr(max)).toEqual([1, 0.5, 0.2]);
    expect(waveformPeaks(new Float32Array(0), 2).max).toHaveLength(2);
  });
});

describe('generators', () => {
  it('makes binaural tones a beat apart', () => {
    const p = binaural(200, 10, 1, 0.5, 8000, 0);
    expect(p.channels).toHaveLength(2); expect(frames(p)).toBe(8000);
    expect(loudestBin(spectrumDb(p.channels[0], 0, 4096)) * 8000 / 4096).toBeCloseTo(200, -1);
    expect(loudestBin(spectrumDb(p.channels[1], 0, 4096)) * 8000 / 4096).toBeCloseTo(210, -1);
    expect(peak(p)).toBeCloseTo(0.5, 2);
    expect(Math.abs(binaural(200, 10, 4, 0.5, 8000, 1).channels[0][3])).toBeLessThan(0.001);   // fades in
  });
  it('makes DTMF tones with the standard frequency pairs', () => {
    expect(DTMF['5']).toEqual([770, 1336]); expect(DTMF['#']).toEqual([941, 1477]);
    expect(dtmfKeys('+1 (555) 01-2a#')).toEqual(['1', '5', '5', '5', '0', '1', '2', 'A', '#']);
    expect(() => dtmfKeys('12x')).toThrow(/not a telephone key/);
    const p = dtmf('5', 500, 0, 0.8, 8000);
    const s = spectrumDb(p.channels[0], 0, 2048), hz = (bin: number) => bin * 8000 / 2048;
    const top = Array.from(s, (v, i) => [v, i]).sort((a, b) => b[0] - a[0]).filter(([, i], _k, all) => s[i] >= (s[i - 1] ?? -999) && s[i] >= (s[i + 1] ?? -999) && all.length).slice(0, 2).map(([, i]) => hz(i)).sort((a, b) => a - b);
    expect(Math.abs(top[0] - 770)).toBeLessThan(5); expect(Math.abs(top[1] - 1336)).toBeLessThan(5);
    expect(frames(dtmf('123', 100, 50, 0.5, 8000))).toBe(3 * 800 + 2 * 400);
    expect(peak(dtmf('1', 100, 0, 0.5, 8000))).toBeLessThanOrEqual(0.5);
    const gap = dtmf('12', 100, 50, 0.5, 8000).channels[0].slice(800, 1200);
    expect(gap.every((v) => v === 0)).toBe(true);
  });
  it('sweeps from one frequency to another', () => {
    const p = sweep(200, 3200, 2, 'log', 0.5, 16000);
    expect(frames(p)).toBe(32000); expect(peak(p)).toBeLessThanOrEqual(0.5);
    const at = (sec: number) => loudestBin(spectrumDb(p.channels[0], Math.round(sec * 16000) - 256, 512)) * 16000 / 512;
    expect(Math.abs(at(1) - 800)).toBeLessThan(80);                                  // halfway in a log sweep is the geometric mean
    expect(sweepFrequency(200, 3200, 2, 1, 'log')).toBeCloseTo(800, 6);
    const lin = sweep(200, 3200, 2, 'linear', 0.5, 16000);
    const linAt = loudestBin(spectrumDb(lin.channels[0], 16000 - 256, 512)) * 16000 / 512;
    expect(Math.abs(linAt - 1700)).toBeLessThan(80);
    expect(sweepFrequency(200, 3200, 2, 1, 'linear')).toBe(1700);
    expect(() => sweep(0, 100, 1, 'log')).toThrow(/above 0 Hz/);
    expect(frames(sweep(440, 440, 1, 'log', 0.5, 8000))).toBe(8000);                 // a steady tone is allowed
  });
});

describe('WAV bit depths', () => {
  it('writes 24-bit PCM and 32-bit float', () => {
    const p = pcm(48000, [0, 0.5, -1, 1]);
    const b24 = encodeWav(p, 24), v24 = new DataView(b24.buffer);
    expect(wavInfo(b24)).toMatchObject({ format: 1, bitsPerSample: 24, dataBytes: 12 });
    expect(v24.getUint32(28, true)).toBe(48000 * 3);
    const s24 = (at: number) => (v24.getUint8(at) | (v24.getUint8(at + 1) << 8) | (v24.getInt8(at + 2) << 16));
    expect([s24(44), s24(47), s24(50), s24(53)]).toEqual([0, 4194304, -8388608, 8388607]);
    const b32 = encodeWav(pcm(8000, [0.25, 1.5]), 32), v32 = new DataView(b32.buffer);
    expect(wavInfo(b32)).toMatchObject({ format: 3, bitsPerSample: 32, dataBytes: 8 });
    expect([v32.getFloat32(44, true), v32.getFloat32(48, true)]).toEqual([0.25, 1.5]);            // float keeps values over full scale
  });
});

describe('loudness (BS.1770 / EBU R128)', () => {
  const tone = (hz: number, dbfs: number, sec: number, rate = 48000) => sine(hz, sec, rate, Math.pow(10, dbfs / 20));
  it('reads the reference tones the standard defines', () => {
    const t = tone(997, 0, 4);
    expect(loudness({ sampleRate: 48000, channels: [t] }).integrated).toBeCloseTo(-3.01, 1);            // mono full-scale 997 Hz sine
    const q = tone(1000, -23, 4);
    expect(loudness({ sampleRate: 48000, channels: [q, q] }).integrated).toBeCloseTo(-23.0, 1);         // the EBU reference: a 1 kHz stereo sine at -23 dBFS reads -23 LUFS
    const r44 = tone(1000, -23, 4, 44100);
    expect(loudness({ sampleRate: 44100, channels: [r44, r44] }).integrated).toBeCloseTo(-23.0, 1);          // other sample rates use recomputed filters
    expect(loudness({ sampleRate: 48000, channels: [q] }).integrated).toBeCloseTo(-26.0, 1);                 // one channel alone is 3 LU quieter
  });
  it('rolls off the bass and ignores silence', () => {
    const low = loudness({ sampleRate: 48000, channels: [tone(40, -20, 4)] }).integrated;
    expect(low).toBeLessThan(-25);                                                                       // K-weighting
    const k = kWeight(tone(1000, 0, 1), 48000);
    expect(Math.max(...k.slice(24000, 24100))).toBeGreaterThan(1);                                       // slight lift above 1 kHz
    const t = tone(1000, -20, 3), padded = new Float32Array(48000 * 13);
    padded.set(t, 48000 * 5);
    expect(loudness({ sampleRate: 48000, channels: [padded] }).integrated).toBeCloseTo(loudness({ sampleRate: 48000, channels: [t] }).integrated, 0);   // gating drops the silence
    expect(loudness({ sampleRate: 48000, channels: [new Float32Array(48000)] }).integrated).toBe(-Infinity);
  });
  it('measures loudness range and the peak between samples', () => {
    const quiet = tone(1000, -30, 10), loud = tone(1000, -10, 10), both = new Float32Array(quiet.length + loud.length);
    both.set(quiet); both.set(loud, quiet.length);
    const l = loudness({ sampleRate: 48000, channels: [both] });
    expect(l.range).toBeGreaterThan(15); expect(l.range).toBeLessThan(21);
    expect(loudness({ sampleRate: 48000, channels: [loud] }).range).toBeLessThan(0.5);
    // A sine at a quarter of the sample rate, sampled 45 degrees off its peaks: samples reach 0.707 but the wave reaches 1.
    const off = Float32Array.from({ length: 4000 }, (_, i) => Math.sin(Math.PI / 2 * i + Math.PI / 4));
    expect(Math.max(...off)).toBeCloseTo(0.7071, 3);
    expect(truePeak(off)).toBeGreaterThan(0.97); expect(truePeak(off)).toBeLessThan(1.03);
    expect(truePeak(new Float32Array(100))).toBe(0);
  });
  it('normalises with one steady gain and holds back for the peak limit', () => {
    const p = { sampleRate: 48000, channels: [tone(1000, -30, 3)] };
    const r = normalizeLoudness(p, -16, -1);
    expect(r.gainDb).toBeCloseTo(17, 0); expect(r.limited).toBe(false);
    expect(loudness(r.pcm).integrated).toBeCloseTo(-16, 1);
    const hot = normalizeLoudness(p, -1, -3);
    expect(hot.limited).toBe(true); expect(loudness(hot.pcm).truePeakDb).toBeLessThanOrEqual(-2.9);
    expect(() => normalizeLoudness({ sampleRate: 48000, channels: [new Float32Array(48000)] }, -16)).toThrow(/silent/);
  });
  it('reads the EBU Tech 3341 gating sequences within the tolerance the standard allows (0.1 LU)', () => {
    // Stereo 1 kHz tones at the levels and lengths of EBU Tech 3341 test cases 1 to 5, at 48 kHz.
    const rate = 48000;
    const seq = (...parts: [number, number][]) => { const c = new Float32Array(Math.round(parts.reduce((n, [, sec]) => n + sec, 0) * rate)); let at = 0; for (const [dbfs, sec] of parts) { c.set(tone(1000, dbfs, sec, rate), at); at += Math.round(sec * rate); } return { sampleRate: rate, channels: [c, c] }; };
    const off = (target: number, ...parts: [number, number][]) => Math.abs(loudness(seq(...parts)).integrated - target);
    expect(off(-23, [-23, 20])).toBeLessThan(0.1);                                                  // case 1
    expect(off(-33, [-33, 20])).toBeLessThan(0.1);                                                  // case 2
    expect(off(-23, [-36, 10], [-23, 60], [-36, 10])).toBeLessThan(0.1);                            // case 3: the relative gate drops the quiet ends
    expect(off(-23, [-72, 10], [-36, 10], [-23, 60], [-36, 10], [-72, 10])).toBeLessThan(0.1);      // case 4: the absolute gate drops what is under -70 LUFS
    expect(off(-23, [-26, 20], [-20, 20.1], [-26, 20])).toBeLessThan(0.1);                          // case 5: nothing is gated; the mean is of energy, not of dB
  }, 30_000);
  it('has the streaming targets', () => {
    expect(loudnessTarget({ preset: 'spotify' })).toEqual({ lufs: -14, peak: -1 });
    expect(loudnessTarget({ preset: 'ebu' })).toEqual({ lufs: -23, peak: -1 });
    expect(loudnessTarget({ preset: 'custom', lufs: -18, peak: -2 })).toEqual({ lufs: -18, peak: -2 });
    expect(Object.values(LOUDNESS_PRESETS).every((x) => x.lufs <= -9 && x.lufs >= -27 && x.peak <= -1)).toBe(true);
    expect(loudnessRows({ integrated_lufs: -20.04, true_peak_dbtp: null }, { integrated_lufs: -14 })[0].value).toBe('-20.0 LUFS  to  -14.0 LUFS');
  });
});

describe('look-ahead true-peak limiter', () => {
  const rate = 48000;
  const tone = (hz: number, dbfs: number, sec: number) => sine(hz, sec, rate, Math.pow(10, dbfs / 20));
  const tp = (p: Pcm) => Math.max(...p.channels.map((c) => gainToDb(truePeak(c))));
  /** Speech-like material: a quiet, uneven body with short loud clicks, so the crest factor is far higher than music's. */
  const peaky = (sec = 6) => {
    let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 - 0.5; };
    const n = rate * sec, c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = 0.05 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.7 * i / rate)) * (rnd() + 0.6 * Math.sin(2 * Math.PI * 220 * i / rate));
    for (let k = 0; k < sec * 3; k++) { const at = Math.floor((k + 0.5) * n / (sec * 3)); for (let j = 0; j < 200; j++) c[at + j] += 0.7 * Math.sin(2 * Math.PI * 1500 * j / rate) * Math.exp(-j / 40); }
    return { sampleRate: rate, channels: [c, c.map((v) => v * 0.8)] };
  };
  it('leaves audio that is already under the ceiling exactly as it was', () => {
    const p = { sampleRate: rate, channels: [tone(1000, -12, 1)] };
    const r = limitTruePeak(p, -1);
    expect(r.pcm).toBe(p); expect(r).toMatchObject({ reductionDb: 0, limitedSec: 0 });
  });
  it('holds peaks between samples under the ceiling, which a sample-peak limiter would miss', () => {
    // A sine at a quarter of the sample rate, 45 degrees off its peaks: the samples reach 0.707 but the wave reaches 1 (0 dBTP).
    const off = { sampleRate: rate, channels: [Float32Array.from({ length: rate }, (_, i) => Math.sin(Math.PI / 2 * i + Math.PI / 4))] };
    expect(Math.max(...off.channels[0])).toBeCloseTo(0.7071, 3);                       // the samples themselves sit at -3.01 dBFS
    expect(tp(off)).toBeGreaterThan(-0.3);
    const r = limitTruePeak(off, -3);
    expect(tp(r.pcm)).toBeLessThanOrEqual(-2.99); expect(tp(r.pcm)).toBeGreaterThan(-3.3); expect(r.reductionDb).toBeGreaterThan(2.7);
    const env = truePeakEnvelope(off, 0.5);
    expect(Math.max(...env.subarray(100, 200))).toBeGreaterThan(0.97);                 // the envelope sees the hidden peak
  });
  it('turns the gain down before a burst arrives, without a step, and lets it recover afterwards', () => {
    const c = tone(1000, -20, 3);
    const burst = rate, len = Math.round(rate * 0.02);
    for (let i = 0; i < len; i++) c[burst + i] = Math.sin(2 * Math.PI * 1000 * (burst + i) / rate);       // 20 ms at full scale
    const p = { sampleRate: rate, channels: [c] }, r = limitTruePeak(p, -6);
    const out = r.pcm.channels[0], gainAt = (i: number) => (Math.abs(c[i]) > 1e-4 ? out[i] / c[i] : NaN);
    const near = (i: number) => { for (let k = i; k < i + 48; k++) if (!isNaN(gainAt(k)) && Math.abs(c[k]) > 0.02) return gainAt(k); return NaN; };
    expect(tp(r.pcm)).toBeLessThanOrEqual(-5.99);
    expect(near(burst - Math.round(rate * 0.1))).toBeCloseTo(1, 3);                    // 100 ms earlier: untouched
    expect(near(burst - 60)).toBeLessThan(0.75);                                       // about 1 ms before the burst: already most of the way down (look-ahead)
    expect(near(burst + 100)).toBeLessThan(0.52);                                      // inside the burst: at the ceiling
    expect(near(burst + rate)).toBeGreaterThan(0.99);                                  // a second later: fully released
    let step = 0;
    for (let i = burst - 2000; i < burst + 20000; i++) { const a = gainAt(i), b = gainAt(i + 1); if (!isNaN(a) && !isNaN(b) && Math.abs(c[i]) > 0.02 && Math.abs(c[i + 1]) > 0.02) step = Math.max(step, Math.abs(a - b)); }
    expect(step).toBeLessThan(0.01);                                                   // no clicks: the gain never jumps
    expect(r.limitedSec).toBeGreaterThan(0.02); expect(r.limitedSec).toBeLessThan(1.5);
  });
  it('moves both channels together so the stereo picture does not shift', () => {
    const p = peaky(2), boosted = { sampleRate: rate, channels: p.channels.map((c) => c.map((v) => v * 4)) };
    const r = limitTruePeak(boosted, -1);
    const [l, rr] = r.pcm.channels;
    for (const i of [1000, 20000, 40000, 60000, 90000]) if (Math.abs(boosted.channels[0][i]) > 1e-3) expect(rr[i] / boosted.channels[1][i]).toBeCloseTo(l[i] / boosted.channels[0][i], 4);
    expect(tp(r.pcm)).toBeLessThanOrEqual(-0.99);
  });
});

describe('two-stage loudness normalisation on this device', () => {
  const rate = 48000;
  const tone = (hz: number, dbfs: number, sec: number) => sine(hz, sec, rate, Math.pow(10, dbfs / 20));
  it('brings the EBU reference tone (1 kHz, -23 LUFS) to a target with one gain when the peaks allow it', () => {
    const q = tone(1000, -23, 5), ref = { sampleRate: rate, channels: [q, q] };
    expect(loudness(ref).integrated).toBeCloseTo(-23.0, 1);
    const r = normalizeLoudness(ref, -16, -1);
    expect(r.limited).toBe(false); expect(r.reached).toBe(true); expect(r.gainDb).toBeCloseTo(7, 1); expect(r.reductionDb).toBe(0);
    expect(loudness(r.pcm).integrated).toBeCloseTo(-16.0, 1); expect(r.after.integrated).toBeCloseTo(-16.0, 1);        // the reported figure is the measured one
    expect(r.after.truePeakDb).toBeCloseTo(-16, 0);
    const down = normalizeLoudness(ref, -30, -1);
    expect(down.gainDb).toBeCloseTo(-7, 1); expect(loudness(down.pcm).integrated).toBeCloseTo(-30.0, 1);
  });
  it('reaches the target on peaky material by limiting only the peaks, where a steady gain alone would clip', () => {
    let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 - 0.5; };
    const n = rate * 8, c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = 0.05 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.7 * i / rate)) * (rnd() + 0.6 * Math.sin(2 * Math.PI * 220 * i / rate));
    for (let k = 0; k < 24; k++) { const at = Math.floor((k + 0.5) * n / 24); for (let j = 0; j < 200; j++) c[at + j] += 0.7 * Math.sin(2 * Math.PI * 1500 * j / rate) * Math.exp(-j / 40); }
    const p = { sampleRate: rate, channels: [c, c.slice()] }, before = loudness(p);
    expect(before.truePeakDb + (-16 - before.integrated)).toBeGreaterThan(-1);                    // a steady gain to -16 LUFS would pass -1 dBTP
    const r = normalizeLoudness(p, -16, -1);
    const after = loudness(r.pcm);
    expect(r.limited).toBe(true); expect(r.reached).toBe(true);
    expect(after.integrated).toBeGreaterThan(-16.3); expect(after.integrated).toBeLessThan(-15.7);   // on target
    expect(after.truePeakDb).toBeLessThanOrEqual(-1);                                                // and no clipping, measured between samples
    expect(r.reductionDb).toBeGreaterThan(3); expect(r.gainDb).toBeGreaterThan(-16 - before.integrated);   // the gain was raised to make up for what the limiter took
    // The older behaviour is still there for comparison: one gain, held back, short of the target.
    const steady = normalizeLoudness(p, -16, -1, false);
    expect(steady.limited).toBe(false); expect(steady.reached).toBe(false); expect(steady.after.integrated).toBeLessThan(-18); expect(steady.after.truePeakDb).toBeCloseTo(-1, 1);
  });
  it('says so when the target cannot be reached, and still never passes the ceiling', () => {
    const p = { sampleRate: rate, channels: [tone(1000, -30, 3)] };                    // a steady tone has no peaks to trade for loudness
    const r = normalizeLoudness(p, -1, -3);
    expect(r.limited).toBe(true); expect(r.reached).toBe(false);
    expect(r.after.truePeakDb).toBeLessThanOrEqual(-3); expect(r.after.integrated).toBeLessThan(-5); expect(r.after.integrated).toBeGreaterThan(-7);   // as loud as -3 dBTP allows: about -6 LUFS for a mono tone
  });
});

describe('time stretch and pitch shift (on-device fallback)', () => {
  const dominant = (c: Float32Array, rate: number) => loudestBin(spectrumDb(c, Math.floor(c.length / 2) - 2048, 4096)) * rate / 4096;
  it('changes length but not pitch', () => {
    const p = { sampleRate: 16000, channels: [sine(440, 2, 16000, 0.5)] };
    const fast = timeStretch(p, 2), slow = timeStretch(p, 0.5);
    expect(frames(fast)).toBe(16000); expect(frames(slow)).toBe(64000);
    expect(Math.abs(dominant(fast.channels[0], 16000) - 440)).toBeLessThan(8);
    expect(Math.abs(dominant(slow.channels[0], 16000) - 440)).toBeLessThan(8);
    expect(peak(fast)).toBeGreaterThan(0.3); expect(peak(fast)).toBeLessThan(0.75);
    expect(timeStretch(p, 1)).toBe(p);
    expect(() => timeStretch(p, 0)).toThrow(/greater than zero/);
  });
  it('changes pitch but not length', () => {
    const p = { sampleRate: 16000, channels: [sine(440, 2, 16000, 0.5), sine(440, 2, 16000, 0.5)] };
    const up = pitchShift(p, 12);
    expect(frames(up)).toBe(frames(p)); expect(up.channels).toHaveLength(2);
    expect(Math.abs(dominant(up.channels[0], 16000) - 880)).toBeLessThan(16);
    expect(Math.abs(dominant(pitchShift(p, -12).channels[1], 16000) - 220)).toBeLessThan(8);
    expect(pitchShift(p, 0)).toBe(p);
  });
});

describe('spectrogram scales, windows and colours', () => {
  it('converts between hertz and mel', () => {
    expect(hzToMel(1000)).toBeCloseTo(1000, 0); expect(melToHz(hzToMel(4321))).toBeCloseTo(4321, 6);
    for (const scale of ['linear', 'log', 'mel'] as const) {
      expect(scaleToHz(scale, 0, 20, 20000)).toBeCloseTo(20, 6); expect(scaleToHz(scale, 1, 20, 20000)).toBeCloseTo(20000, 6);
      expect(hzToScale(scale, scaleToHz(scale, 0.37, 20, 20000), 20, 20000)).toBeCloseTo(0.37, 9);
    }
    expect(scaleToHz('log', 0.5, 20, 20000)).toBeCloseTo(Math.sqrt(20 * 20000), 3);
    expect(scaleToHz('mel', 0.5, 0, 8000)).toBeLessThan(4000);                                          // mel gives the low half more room
    expect(scaleToHz('mel', 0.5, 0, 8000)).toBeGreaterThan(scaleToHz('log', 0.5, 20, 8000));
  });
  it('keeps a full-scale sine at 0 dB through every window', () => {
    const tone = sine(1000, 1, 8000);
    for (const w of ['hann', 'hamming', 'blackman-harris', 'rectangular'] as const) {
      const s = spectrumDb(tone, 0, 1024, w);
      expect(loudestBin(s)).toBe(128); expect(Math.abs(s[128])).toBeLessThan(0.2);
    }
    expect(windowOf('hann', 8).w[0]).toBe(0); expect(windowOf('rectangular', 8).ref).toBe(4);
    // Blackman-Harris leaks far less into distant bins than a rectangular window does.
    const offBin = sine(1010, 1, 8000);
    expect(spectrumDb(offBin, 0, 1024, 'blackman-harris')[300]).toBeLessThan(spectrumDb(offBin, 0, 1024, 'rectangular')[300] - 40);
    expect(spectrogram(tone, 256, 5, 'hamming')).toHaveLength(5);
  });
  it('interpolates colour maps', () => {
    expect(colorAt('viridis', 0)).toEqual([0x44, 0x01, 0x54]); expect(colorAt('viridis', 1)).toEqual([0xfd, 0xe7, 0x25]);
    expect(colorAt('magma', 0)).toEqual([0, 0, 4]); expect(colorAt('grey', 0.5)).toEqual([128, 128, 128]); expect(colorAt('grey-inverted', 0)).toEqual([255, 255, 255]);
    expect(colorAt('nope', 0)).toEqual(heat(0)); expect(colorAt('inferno', 2)).toEqual(colorAt('inferno', 1)); expect(colorAt('heat', NaN)).toEqual(heat(0));
  });
});

describe('silence cuts for the editor', () => {
  it('reports where the cuts are and softens the joins', () => {
    const loud = Array(20).fill(0.5), quiet = Array(20).fill(0);
    const p = pcm(100, [...loud, ...quiet, ...loud]);
    const r = removeSilence(p, -40, 0.05, 0.02);
    expect(r.ranges).toEqual([[0.22, 0.38]]);
    const hard = removeSilence(p, -40, 0.05, 0), soft = removeSilence(p, -40, 0.05, 0, 0.03);
    expect(frames(soft.pcm)).toBe(frames(hard.pcm)); expect(hard.pcm.channels[0][20]).toBe(0.5);
    expect(soft.pcm.channels[0][20]).toBeLessThan(0.2); expect(soft.pcm.channels[0][19]).toBeLessThan(0.2); expect(soft.pcm.channels[0][10]).toBe(0.5);
  });
});

describe('output formats', () => {
  it('offers bitrate for lossy formats and bit depth for lossless ones', () => {
    const opts = saveOptions('mp3');
    expect(opts.map((o) => o.id)).toEqual(['format', 'quality', 'depth', 'flacDepth']);
    expect(opts[0].kind === 'select' && opts[0].choices.map((c) => c.value)).toEqual(['wav', 'mp3', 'm4a', 'opus', 'ogg', 'flac']);
    expect(opts[1].showIf!({ format: 'mp3' })).toBe(true); expect(opts[1].showIf!({ format: 'flac' })).toBe(false); expect(opts[2].showIf!({ format: 'wav' })).toBe(true);
    expect(saveOptions()[0]).toMatchObject({ default: 'wav' });
  });
  it('offers FLAC only the bit depths FLAC has, and 32-bit float for WAV only', () => {
    const [, , wav, flac] = saveOptions('flac') as any[];
    expect(wav.choices.map((c: any) => c.value)).toEqual(['16', '24', '32']);
    expect(flac.choices.map((c: any) => c.value)).toEqual(['16', '24']);
    expect(JSON.stringify(flac.choices)).not.toMatch(/float/i);
    expect([wav.showIf({ format: 'wav' }), wav.showIf({ format: 'flac' }), wav.showIf({ format: 'mp3' })]).toEqual([true, false, false]);
    expect([flac.showIf({ format: 'flac' }), flac.showIf({ format: 'wav' }), flac.showIf({ format: 'mp3' })]).toEqual([true, false, false]);
    // What is sent to the encoder is what the FLAC menu shows, whatever the hidden WAV menu holds.
    expect(encodeParams({ format: 'flac', flacDepth: '16', depth: '32' })).toMatchObject({ bit_depth: 16 });
    expect(encodeParams({ format: 'flac', flacDepth: '24', depth: '32' })).toMatchObject({ bit_depth: 24 });
    expect(encodeParams({ format: 'wav', flacDepth: '16', depth: '32' })).toMatchObject({ bit_depth: 32 });
    // The audio cutter keeps one depth value: switching to FLAC moves a float choice to a depth FLAC has, visibly.
    expect([depthFor('flac', '32'), depthFor('flac', '16'), depthFor('wav', '32'), depthFor('mp3', '32')]).toEqual(['24', '16', '32', '32']);
    expect(FLAC_DEPTHS.map((d) => d.value)).toEqual(['16', '24']);
  });
  it('maps choices to encoder settings', () => {
    expect(encodeParams({ format: 'mp3', quality: '320' })).toEqual({ format: 'mp3', bitrate: 320, quality: '', bit_depth: 16 });
    expect(encodeParams({ format: 'mp3', quality: 'vbr-best' })).toMatchObject({ quality: 'best' });
    expect(encodeParams({ format: 'ogg', quality: 'vbr-medium' })).toMatchObject({ quality: 'medium' });
    expect(encodeParams({ format: 'm4a', quality: 'vbr-high' })).toMatchObject({ quality: '', bitrate: 192 });          // AAC has no VBR scale here; use the matching bitrate
    expect(encodeParams({ format: 'opus', quality: '32' })).toMatchObject({ bitrate: 32 });
    expect(encodeParams({ format: 'flac', flacDepth: '24' })).toMatchObject({ bit_depth: 24 }); expect(encodeParams({ format: 'wav', depth: '32' })).toMatchObject({ bit_depth: 32 });
    expect(encodeParams({ format: 'exe' })).toMatchObject({ format: 'wav' });
    expect([extOf('m4a'), extOf('opus'), extOf('nope')]).toEqual(['m4a', 'opus', 'wav']);
  });
  const tone = pcm(8000, [0, 0.5, -0.5, 0.25]);
  it('writes WAV here without touching the backend', async () => {
    const b = fakeBackend();
    const out = await saveAudio({ api: b.api, signal: new AbortController().signal, opt: { format: 'wav', depth: '24' } }, tone, 'a.mp3', '-x');
    expect(out.filename).toBe('a-x.wav'); expect(b.jobs).toHaveLength(0);
    expect(wavInfo(new Uint8Array(await out.blob.arrayBuffer()))?.bitsPerSample).toBe(24);
  });
  it('sends other formats to the backend as a float WAV', async () => {
    const b = fakeBackend({ result: () => ({ blob: new Blob(['mp3!'], { type: 'audio/mpeg' }), filename: 'output.mp3' }) });
    const seen: string[] = [];
    const out = await saveAudio({ api: b.api, signal: new AbortController().signal, opt: { format: 'mp3', quality: 'vbr-high' }, onProgress: (s) => seen.push(s.state) }, tone, 'a.wav', '-x');
    expect(b.jobs[0]).toMatchObject({ op: 'audio-convert', params: { format: 'mp3', quality: 'high' }, files: ['file:audio.wav'] });
    expect(out).toMatchObject({ filename: 'a-x.mp3', format: 'mp3' }); expect(await out.blob.text()).toBe('mp3!'); expect(out.note).toBeUndefined();
    expect(seen[0]).toBe('uploading'); expect(seen.at(-1)).toBe('done'); expect(b.deleted).toEqual(['job1']);
  });
  it('falls back to WAV with a note when the backend is offline', async () => {
    const b = fakeBackend({ offline: true });
    const out = await saveAudio({ api: b.api, signal: new AbortController().signal, opt: { format: 'flac' }, onProgress: () => {} }, tone, 'a.wav');
    expect(out.filename).toBe('a.wav'); expect(out.format).toBe('wav'); expect(out.note).toMatch(/offline.*WAV instead of FLAC/);
    expect(out.note).toMatch(/This browser has no (WebCodecs audio|FLAC) encoder/); expect(out.engine).toBe('device');
    const mp3 = await saveAudio({ api: b.api, signal: new AbortController().signal, opt: { format: 'mp3' }, onProgress: () => {} }, tone, 'a.wav');
    expect(mp3.note).toMatch(/WAV instead of MP3\. MP3 cannot be encoded on this device: there is no freely licensed MP3 encoder for browsers/);
    expect(decodeWav16(new Uint8Array(await out.blob.arrayBuffer())).channels[0]).toHaveLength(4);
  });
});

describe('Audio Editor screen', () => {
  const ctx = (over: Partial<RunContext> = {}): RunContext => ({ input: {}, files: {}, opt: {}, api: {} as RunContext['api'], signal: new AbortController().signal, ...over });
  const file = new File(['abc'], 'song.wav', { type: 'audio/wav' });
  const mode = (id: string) => tool.modes!.find((m) => m.id === id)!;
  const run = (id: string, api: RunContext['api'], opt: Record<string, unknown> = {}) => Promise.resolve().then(() => mode(id).run(ctx({ api, files: { file: [file] }, opt: { ...withDefaults(mode(id)), ...opt } })));
  it('is idle until a file is chosen, in every mode', async () => {
    for (const m of tool.modes!) await expect(Promise.resolve().then(() => m.run(ctx()))).rejects.toBeInstanceOf(Idle);
  });
  it('keeps the waveform tools out of this screen', () => {
    expect(tool.modes!.map((m) => m.id)).toEqual(['audio-volume', 'normalize-audio', 'reverse-audio', 'stereo-to-mono', 'audio-speed', 'audio-converter', 'audio-pitch', 'audio-tempo']);
    expect(tool.modes!.filter((m) => m.runsOn === 'backend').map((m) => m.id)).toEqual(['audio-pitch', 'audio-tempo']);            // the converter runs here when it can
    for (const m of tool.modes!) expect(m.options!.some((o) => o.id === 'format')).toBe(true);
  });
  it('converts through a backend job and names the result', async () => {
    const b = fakeBackend({ result: () => ({ blob: new Blob(['x'], { type: 'audio/flac' }), filename: 'output.flac' }) });
    const out = await run('audio-converter', b.api, { format: 'flac', flacDepth: '24', rate: '48000', channels: '1', tags: 'strip' });
    expect(b.jobs[0]).toEqual({ op: 'audio-convert', files: ['file:song.wav'], uploadId: '', params: { format: 'flac', bitrate: 192, quality: '', bit_depth: 24, sample_rate: '48000', channels: '1', metadata: 'strip' } });
    expect(out.kind === 'multi' && out.parts[0].output).toMatchObject({ kind: 'media', type: 'audio', filename: 'song.flac' });
    // The file here is not real audio, so this device cannot read it: Automatic used the backend and says why.
    expect(out.kind === 'multi' && out.parts[1].output.kind === 'kv' && out.parts[1].output.rows[0]).toMatchObject({ label: 'Engine', value: 'Backend (ffmpeg)', hint: expect.stringMatching(/cannot read this kind of file/) });
  });
  it('converts on this device when it can read the file and has the encoder, without calling the backend', async () => {
    const b = fakeBackend();
    const src = new File([encodeWav({ sampleRate: 8000, channels: [sine(440, 0.5), sine(440, 0.5)] }) as BlobPart], 'tone.wav', { type: 'audio/wav' });
    const out = await Promise.resolve().then(() => mode('audio-converter').run(ctx({ api: b.api, files: { file: [src] }, opt: { ...withDefaults(mode('audio-converter')), format: 'wav', depth: '24', channels: '1' } })));
    expect(b.jobs).toHaveLength(0);
    const media = out.kind === 'multi' ? out.parts[0].output : out;
    if (media.kind !== 'media') throw new Error('not media');
    expect(media.filename).toBe('tone.wav');
    expect(wavInfo(new Uint8Array(await media.blob.arrayBuffer()))).toMatchObject({ channels: 1, sampleRate: 8000, bitsPerSample: 24 });
    expect(out.kind === 'multi' && out.parts[1].output.kind === 'kv' && out.parts[1].output.rows.map((r) => r.value)).toEqual(['Encoded as uncompressed PCM', 'This device (WebCodecs)']);
    // MP3 has no device encoder: Automatic goes to the backend and gives the reason; "This device" refuses instead of uploading.
    const mp3 = await Promise.resolve().then(() => mode('audio-converter').run(ctx({ api: b.api, files: { file: [src] }, opt: { ...withDefaults(mode('audio-converter')), format: 'mp3' } })));
    expect(b.jobs).toHaveLength(1);
    expect(mp3.kind === 'multi' && mp3.parts[1].output.kind === 'kv' && mp3.parts[1].output.rows[0].hint).toMatch(/no freely licensed MP3 encoder/);
    await expect(Promise.resolve().then(() => mode('audio-converter').run(ctx({ api: b.api, files: { file: [src] }, opt: { ...withDefaults(mode('audio-converter')), format: 'mp3', engine: 'device' } })))).rejects.toThrow(/cannot run on this device\. MP3 cannot be encoded/);
    expect(b.jobs).toHaveLength(1);
  });
  it('normalises on this device when asked, even with the backend running, and never falls back when the backend was asked for', async () => {
    const restore = fakeDecoder(16000, [sine(440, 3, 16000, 0.1)]);
    try {
      const b = fakeBackend();
      const out = await run('normalize-audio', b.api, { engine: 'device', preset: 'custom', lufs: -20, peak: -1 });
      expect(b.jobs).toHaveLength(0);
      const rows = out.kind === 'multi' && out.parts[1].output.kind === 'kv' ? out.parts[1].output.rows : [];
      expect(rows[0].value).toMatch(/LUFS  to  -20\.0 LUFS/); expect(rows.at(-1)).toMatchObject({ value: expect.stringMatching(/^One steady gain of \+/), hint: 'No peak needed limiting. Measured on this device.' });
      await expect(run('normalize-audio', fakeBackend({ offline: true }).api, { engine: 'backend' })).rejects.toThrow(/Backend not connected/);
    } finally { restore(); }
  });
  it('previews pitch changes before the full export', async () => {
    const b = fakeBackend({ result: () => ({ blob: new Blob(['x'], { type: 'audio/mpeg' }), extra: { engine: 'rubberband', formant_preserved: true } }) });
    const preview = await run('audio-pitch', b.api, { semitones: -3, cents: 50, from: 12 });
    expect(b.jobs[0]).toMatchObject({ op: 'audio-stretch', params: { tempo: 1, semitones: -2.5, formant: true, transients: 'crisp', start: 12, preview_seconds: 15, format: 'mp3' } });
    expect(preview.kind === 'multi' && [preview.parts[0].title, (preview.parts[0].output as { filename: string }).filename]).toEqual(['Preview', 'song-pitch-preview.mp3']);
    expect(preview.kind === 'multi' && preview.parts[1].output.kind === 'kv' && preview.parts[1].output.rows.map((r) => r.value).slice(0, 2)).toEqual(['Rubber Band (high quality)', 'Preserved']);
    const whole = await run('audio-pitch', b.api, { part: 'whole' });
    expect(b.jobs[1].params.preview_seconds).toBeUndefined(); expect(whole.kind === 'multi' && whole.parts[0].title).toBe('Audio');
    await expect(run('audio-pitch', b.api, { semitones: 30 })).rejects.toThrow(/between -24 and 24/);
  });
  it('stretches tempo without formant handling and reports the new BPM', async () => {
    const b = fakeBackend({ result: () => ({ blob: new Blob(['x']), extra: { engine: 'basic' } }) });
    const out = await run('audio-tempo', b.api, { tempo: 1.5, bpm: 120, part: 'whole' });
    expect(b.jobs[0].params).toMatchObject({ tempo: 1.5, semitones: 0, formant: false });
    const rows = out.kind === 'multi' && out.parts[1].output.kind === 'kv' ? out.parts[1].output.rows : [];
    expect(rows[0].value).toMatch(/no Rubber Band/); expect(rows.at(-1)).toMatchObject({ label: 'New tempo', value: '180.0 BPM' });
  });
  it('normalises loudness with two-pass loudnorm on the backend', async () => {
    const extra = { before: { integrated_lufs: -22.3, true_peak_dbtp: -5, range_lu: 6 }, after: { integrated_lufs: -14, true_peak_dbtp: -1.1, range_lu: 6 }, method: 'linear', gain_db: 8.3 };
    const b = fakeBackend({ result: () => ({ blob: new Blob(['x'], { type: 'audio/wav' }), extra }) });
    const out = await run('normalize-audio', b.api, { preset: 'apple' });
    expect(b.jobs[0]).toMatchObject({ op: 'audio-normalize', params: { mode: 'loudness', target_lufs: -16, true_peak: -1, keep_dynamics: true, format: 'wav' } });
    const rows = out.kind === 'multi' && out.parts[1].output.kind === 'kv' ? out.parts[1].output.rows : [];
    expect(rows[0].value).toBe('-22.3 LUFS  to  -14.0 LUFS'); expect(rows.at(-1)!.value).toBe('One steady gain of +8.3 dB');
    expect(mode('normalize-audio').live).toBe(false);
  });
  it('passes backend errors on and reports a job that fails', async () => {
    const b = fakeBackend({ steps: [{ state: 'error', error: 'This file has no audio track.' }] });
    await expect(run('audio-converter', b.api)).rejects.toThrow('This file has no audio track.');
  });
  describe('when the backend is offline', () => {
    const rate = 16000, wave = [sine(440, 3, rate, 0.1)];
    const offline = () => fakeBackend({ offline: true }).api;
    const fresh = (id: string, opt: Record<string, unknown> = {}) => mode(id).run(ctx({ api: offline(), files: { file: [new File(['abc'], 'song.wav', { type: 'audio/wav' })] }, opt: { ...withDefaults(mode(id)), ...opt } }));
    const media = async (o: Awaited<ReturnType<typeof fresh>>) => { const m = o.kind === 'multi' ? o.parts[0].output : o; if (m.kind !== 'media') throw new Error('not media'); return { name: m.filename, pcm: decodeWav16(new Uint8Array(await m.blob.arrayBuffer())) }; };
    const notes = (o: Awaited<ReturnType<typeof fresh>>) => (o.kind === 'multi' ? o.parts.filter((p) => p.title === 'Notes').flatMap((p) => (p.output.kind === 'kv' ? p.output.rows.map((r) => r.value) : [])).join(' ') : '');
    it('normalises loudness on this device', async () => {
      const restore = fakeDecoder(rate, wave);
      try {
        const out = await fresh('normalize-audio', { preset: 'custom', lufs: -20, peak: -1 });
        const m = await media(out);
        expect(m.name).toBe('song-normalised.wav'); expect(loudness(m.pcm).integrated).toBeCloseTo(-20, 0);
        expect(notes(out)).toMatch(/offline.*BS\.1770.*one steady gain/);
        const hot = await fresh('normalize-audio', { preset: 'custom', lufs: -6, peak: -6 });
        expect(notes(hot)).toMatch(/BS\.1770.*true-peak limiter/); expect(notes(hot)).toMatch(/not -6 LUFS\. This audio cannot be made louder without its peaks passing -6 dBTP/);
        expect(peak((await media(hot)).pcm)).toBeLessThanOrEqual(0.52);
        const how = hot.kind === 'multi' && hot.parts[1].output.kind === 'kv' ? hot.parts[1].output.rows.at(-1)! : null;
        expect(how?.value).toMatch(/then a true-peak limiter/); expect(how?.hint).toMatch(/Deepest gain reduction \d+\.\d dB/);
      } finally { restore(); }
    });
    it('stretches and shifts with the simpler on-device method', async () => {
      const restore = fakeDecoder(rate, wave);
      try {
        const tempo = await fresh('audio-tempo', { tempo: 2, part: 'whole', format: 'wav' });
        expect(frames((await media(tempo)).pcm)).toBe(rate * 1.5); expect(notes(tempo)).toMatch(/WSOLA/);
        const preview = await fresh('audio-pitch', { semitones: 12, from: 1, format: 'wav' });
        const p = await media(preview);
        expect(p.name).toBe('song-pitch-preview.wav'); expect(frames(p.pcm)).toBe(rate * 2);              // the preview runs from 1 s to the end of this 3 s file
        expect(Math.abs(loudestBin(spectrumDb(p.pcm.channels[0], 8000, 4096)) * rate / 4096 - 880)).toBeLessThan(16);
        await expect(fresh('audio-pitch', { from: 50 })).rejects.toThrow(/past the end/);
      } finally { restore(); }
    });
    it('converts to WAV and says why it is not the format asked for', async () => {
      const restore = fakeDecoder(rate, [wave[0], wave[0]]);
      try {
        const out = await fresh('audio-converter', { format: 'mp3', rate: '8000', channels: '1' });
        const m = await media(out);
        expect(m.name).toBe('song.wav'); expect(m.pcm.sampleRate).toBe(8000); expect(m.pcm.channels).toHaveLength(1); expect(notes(out)).toMatch(/WAV instead of MP3/);
      } finally { restore(); }
    });
    it('keeps working for the modes that never needed the backend', async () => {
      const restore = fakeDecoder(rate, wave);
      try {
        const rev = await media(await fresh('reverse-audio'));
        expect(rev.pcm.channels[0][0]).toBeCloseTo(wave[0][wave[0].length - 1], 3);
        const vol = await fresh('audio-volume', { db: 6, format: 'flac' });
        expect((await media(vol)).name).toBe('song-volume.wav'); expect(notes(vol)).toMatch(/instead of FLAC/);
      } finally { restore(); }
    });
  });
});
