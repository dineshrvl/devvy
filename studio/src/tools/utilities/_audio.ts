/** Sound helpers: sample generation and WAV encoding are pure; playback helpers create the audio context on first use. */

export type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle';
export type NoiseColor = 'white' | 'pink' | 'brown';

/** Band-limited step correction, which removes most of the aliasing of naive square and sawtooth waves. */
function polyBlep(t: number, dt: number): number {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}

/** Mono samples in -1..1 for a steady tone, with a short fade at both ends to avoid clicks. */
export function renderTone(wave: Wave, freq: number, seconds: number, volume = 0.5, sampleRate = 44100, fade = 0.01): Float32Array {
  const n = Math.max(1, Math.round(seconds * sampleRate)), out = new Float32Array(n), dt = freq / sampleRate;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    let v: number;
    switch (wave) {
      case 'square': v = (phase < 0.5 ? 1 : -1) + polyBlep(phase, dt) - polyBlep((phase + 0.5) % 1, dt); break;
      case 'sawtooth': v = 2 * phase - 1 - polyBlep(phase, dt); break;
      case 'triangle': v = 1 - 4 * Math.abs(((phase + 0.25) % 1) - 0.5); break;
      default: v = Math.sin(2 * Math.PI * phase);
    }
    out[i] = v * volume;
    phase += dt; if (phase >= 1) phase -= 1;
  }
  applyFade(out, Math.min(Math.round(fade * sampleRate), n >> 1));
  return out;
}

/** Mono noise samples in -1..1. `random` returns values in [0, 1). */
export function renderNoise(color: NoiseColor, seconds: number, volume = 0.5, sampleRate = 44100, random: () => number = Math.random): Float32Array {
  const n = Math.max(1, Math.round(seconds * sampleRate)), out = new Float32Array(n);
  if (color === 'white') { for (let i = 0; i < n; i++) out[i] = random() * 2 - 1; }
  else if (color === 'pink') {
    // Paul Kellet's filter bank: about -3 dB per octave.
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < n; i++) {
      const w = random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else {
    // Leaky integrator: about -6 dB per octave.
    let last = 0;
    for (let i = 0; i < n; i++) { last = (last + 0.02 * (random() * 2 - 1)) / 1.02; out[i] = last * 3.5; }
  }
  // Bring the loudest sample to the requested volume so the three colours are comparable.
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const gain = peak ? volume / peak : 0;
  for (let i = 0; i < n; i++) out[i] *= gain;
  return out;
}

export function applyFade(samples: Float32Array, fadeSamples: number): Float32Array {
  for (let i = 0; i < fadeSamples; i++) { const g = i / fadeSamples; samples[i] *= g; samples[samples.length - 1 - i] *= g; }
  return samples;
}

/** Shorten by `overlap` samples and blend the tail into the head, so the result repeats without a click. */
export function makeLoop(samples: Float32Array, overlap: number): Float32Array {
  const n = samples.length - overlap;
  if (n <= overlap) return samples;
  const out = samples.slice(0, n);
  for (let i = 0; i < overlap; i++) { const g = i / overlap; out[i] = samples[i] * Math.sqrt(g) + samples[n + i] * Math.sqrt(1 - g); }
  return out;
}

/** 16-bit PCM WAV file. Pass one channel for mono or two for stereo. */
export function encodeWav(channels: Float32Array[], sampleRate = 44100): Blob {
  const ch = channels.length, n = channels[0].length, bytes = n * ch * 2;
  const buf = new ArrayBuffer(44 + bytes), v = new DataView(buf);
  const text = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); text(8, 'WAVE'); text(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, bytes, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const s = Math.max(-1, Math.min(1, channels[c][i]));
    v.setInt16(o, Math.round(s < 0 ? s * 32768 : s * 32767), true); o += 2;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Nearest musical note for a frequency (A4 = 440 Hz), with the offset in cents. */
export function nearestNote(freq: number): { name: string; cents: number; exact: number } {
  const midi = 69 + 12 * Math.log2(freq / 440), near = Math.round(midi);
  return { name: `${NOTES[((near % 12) + 12) % 12]}${Math.floor(near / 12) - 1}`, cents: Math.round((midi - near) * 100), exact: 440 * 2 ** ((near - 69) / 12) };
}

// ---- Playback ----------------------------------------------------------------------------------

let shared: AudioContext | null = null;
/** The page's audio context, created on first use (browsers require a click before sound can start). */
export function audio(): AudioContext {
  if (!shared) {
    const C = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!C) throw new Error('This device cannot play sound from the browser.');
    shared = new C();
  }
  if (shared.state === 'suspended') void shared.resume();
  return shared;
}

/** A short beep. `at` is a time on the audio clock; omitted means now. */
export function beep(freq = 880, seconds = 0.15, volume = 0.3, at?: number, type: OscillatorType = 'sine'): void {
  let ctx: AudioContext;
  try { ctx = audio(); } catch { return; }
  const t = at ?? ctx.currentTime, osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = type; osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t); osc.stop(t + seconds + 0.02);
}

/** Three rising double-beeps, used when a timer ends. */
export function alarm(volume = 0.35): void {
  let ctx: AudioContext;
  try { ctx = audio(); } catch { return; }
  const t = ctx.currentTime + 0.02;
  for (let i = 0; i < 3; i++) { beep(880, 0.16, volume, t + i * 0.55); beep(1175, 0.22, volume, t + i * 0.55 + 0.18); }
}
