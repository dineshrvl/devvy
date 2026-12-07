import { useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Button, Icon, IconButton, Segmented, Switch, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyText, download, formatBytes } from '~/lib/util';
import { audio, encodeWav, makeLoop, nearestNote, renderNoise, renderTone, type NoiseColor, type Wave } from './_audio';

type View = 'tone' | 'noise';
const KEY = 'devvy:sound:';
const load = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(KEY + k); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; } };
function useSaved<T>(k: string, initial: T): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => load(k, initial));
  useEffect(() => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* storage blocked */ } }, [k, v]);
  return [v, set];
}

const WAVES: { value: Wave; label: string }[] = [{ value: 'sine', label: 'Sine' }, { value: 'square', label: 'Square' }, { value: 'sawtooth', label: 'Sawtooth' }, { value: 'triangle', label: 'Triangle' }];
const COLORS: { value: NoiseColor; label: string; hint: string }[] = [
  { value: 'white', label: 'White', hint: 'Equal energy at every frequency. A bright hiss, like an untuned radio.' },
  { value: 'pink', label: 'Pink', hint: 'Equal energy in every octave. Softer and more even to the ear, like steady rain.' },
  { value: 'brown', label: 'Brown', hint: 'Weighted toward low frequencies. A deep rumble, like a distant waterfall.' },
];
const PRESETS = [50, 100, 261.63, 432, 440, 528, 1000, 4000, 10000];
const SR = 44100;
const MIN = 20, MAX = 20000;
const toSlider = (f: number) => (Math.log(f / MIN) / Math.log(MAX / MIN)) * 1000;
const fromSlider = (x: number) => MIN * (MAX / MIN) ** (x / 1000);
const tidy = (f: number) => (f >= 1000 ? Math.round(f) : Math.round(f * 100) / 100);

export default function SoundView({ entry }: ToolViewProps) {
  const [view, setView] = useState<View>(entry === 'noise-generator' ? 'noise' : 'tone');
  useEffect(() => { if (entry === 'noise-generator') setView('noise'); else if (entry === 'tone-generator') setView('tone'); }, [entry]);
  const [wave, setWave] = useSaved<Wave>('wave', 'sine');
  const [freq, setFreq] = useSaved<number>('freq', 440);
  const [freqText, setFreqText] = useState(String(freq));
  const [toneVol, setToneVol] = useSaved<number>('toneVol', 25);
  const [color, setColor] = useSaved<NoiseColor>('color', 'pink');
  const [noiseVol, setNoiseVol] = useSaved<number>('noiseVol', 30);
  const [seconds, setSeconds] = useSaved<number>('seconds', 10);
  const [stereo, setStereo] = useSaved<boolean>('stereo', true);
  const [playing, setPlaying] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const nodes = useRef<{ osc?: OscillatorNode; gain: GainNode; analyser: AnalyserNode } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  const f = Math.max(MIN, Math.min(MAX, Number(freq) || 440));
  const note = nearestNote(f);
  const live = { f, wave, toneVol, noiseVol };
  const liveRef = useRef(live);
  liveRef.current = live;

  // Build the playback graph when playback starts or the noise colour changes; tear it down with a short fade.
  useEffect(() => {
    if (!playing) return;
    let ctx: AudioContext;
    try { ctx = audio(); } catch (e) { setError((e as Error).message); setPlaying(null); return; }
    const gain = ctx.createGain(), analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    const level = (playing === 'tone' ? liveRef.current.toneVol : liveRef.current.noiseVol) / 100;
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(level, ctx.currentTime + 0.03);
    gain.connect(analyser).connect(ctx.destination);
    let src: AudioScheduledSourceNode, osc: OscillatorNode | undefined;
    if (playing === 'tone') {
      osc = ctx.createOscillator();
      osc.type = liveRef.current.wave; osc.frequency.value = liveRef.current.f;
      src = osc;
    } else {
      const len = 8, overlap = Math.round(0.25 * ctx.sampleRate);
      const buffer = ctx.createBuffer(2, len * ctx.sampleRate - overlap, ctx.sampleRate);
      // Full scale here; the gain node sets the loudness so the volume slider acts at once.
      for (let c = 0; c < 2; c++) buffer.getChannelData(c).set(makeLoop(renderNoise(color, len, 1, ctx.sampleRate), overlap));
      const b = ctx.createBufferSource();
      b.buffer = buffer; b.loop = true;
      src = b;
    }
    src.connect(gain); src.start();
    nodes.current = { osc, gain, analyser };
    return () => {
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(gain.gain.value, t); gain.gain.linearRampToValueAtTime(0, t + 0.04);
      try { src.stop(t + 0.06); } catch { /* already stopped */ }
      setTimeout(() => { try { gain.disconnect(); analyser.disconnect(); } catch { /* gone */ } }, 200);
      nodes.current = null;
    };
  }, [playing, color]);

  // Apply control changes to the running sound without restarting it.
  useEffect(() => {
    const n = nodes.current;
    if (!n || !playing) return;
    const t = n.gain.context.currentTime;
    n.gain.gain.setTargetAtTime((playing === 'tone' ? toneVol : noiseVol) / 100, t, 0.02);
    if (n.osc) { n.osc.type = wave; n.osc.frequency.setTargetAtTime(f, t, 0.015); }
  }, [f, wave, toneVol, noiseVol, playing]);

  // Oscilloscope.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const g = el.getContext('2d');
    if (!g) return;
    let raf = 0;
    const data = new Uint8Array(2048);
    const draw = () => {
      const w = el.clientWidth, h = el.clientHeight, dpr = window.devicePixelRatio || 1;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const css = getComputedStyle(el);
      g.strokeStyle = `rgb(${css.getPropertyValue('--line').trim() || '128 128 128'})`;
      g.lineWidth = 1; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
      const n = nodes.current;
      if (n) {
        n.analyser.getByteTimeDomainData(data);
        // Start at a rising zero crossing so a steady tone stands still.
        let start = 0;
        for (let i = 1; i < data.length / 2; i++) if (data[i - 1] < 128 && data[i] >= 128) { start = i; break; }
        const span = data.length / 2;
        g.strokeStyle = `rgb(${css.getPropertyValue('--accent').trim() || '34 211 238'})`;
        g.lineWidth = 1.75; g.beginPath();
        for (let i = 0; i < span; i++) { const x = (i / (span - 1)) * w, y = h / 2 - ((data[start + i] - 128) / 128) * (h / 2 - 6); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
        g.stroke();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const setFrequency = (v: number) => { const t = tidy(Math.max(MIN, Math.min(MAX, v))); setFreq(t); setFreqText(String(t)); };
  const dur = Math.max(0.1, Math.min(600, Number(seconds) || 0));
  const channels = view === 'noise' && stereo ? 2 : 1;
  const fileSize = 44 + Math.round(dur * SR) * channels * 2;
  const filename = view === 'tone' ? `tone-${tidy(f)}hz-${wave}-${dur}s.wav` : `${color}-noise-${dur}s.wav`;

  const save = () => {
    setBusy(true); setError('');
    // Let the button show its busy state before the samples are generated.
    setTimeout(() => {
      try {
        const data = view === 'tone' ? [renderTone(wave, f, dur, toneVol / 100, SR)]
          : Array.from({ length: channels }, () => { const s = renderNoise(color, dur, noiseVol / 100, SR); const fade = Math.min(Math.round(0.02 * SR), s.length >> 1); for (let i = 0; i < fade; i++) { s[i] *= i / fade; s[s.length - 1 - i] *= i / fade; } return s; });
        download(encodeWav(data, SR), filename);
      } catch (e) { setError((e as Error).message || 'The file could not be made.'); }
      setBusy(false);
    }, 30);
  };

  const active = playing === view;
  const vol = view === 'tone' ? toneVol : noiseVol, setVol = view === 'tone' ? setToneVol : setNoiseVol;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="" right={playing && playing !== view ? <span className="text-2xs text-fg-muted">{playing === 'tone' ? 'Tone' : 'Noise'} is playing</span> : undefined}>
        <Segmented value={view} onChange={setView} items={[{ value: 'tone', label: 'Tone' }, { value: 'noise', label: 'Noise' }]} />
      </PaneHead>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col gap-4 p-5">
          <div className="relative min-h-[110px] flex-1 overflow-hidden rounded-xl border border-line bg-canvas" style={{ maxHeight: '38vh' }}>
            <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
            {!playing && <div className="absolute inset-0 flex items-center justify-center text-xs text-fg-subtle">Press Play to hear and see the sound</div>}
          </div>

          {view === 'tone' ? (
            <div className="rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <label className="block">
                  <span className="mb-1 block text-xs text-fg-muted">Frequency</span>
                  <span className="relative block w-40">
                    <TextInput type="number" inputMode="decimal" min={MIN} max={MAX} step="any" value={freqText} className="h-9 pr-9 font-mono text-base"
                      onChange={(e) => { setFreqText(e.target.value); const v = Number(e.target.value); if (v >= MIN && v <= MAX) setFreq(v); }} onBlur={() => setFrequency(f)} />
                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-2xs text-fg-subtle">Hz</span>
                  </span>
                </label>
                <div className="text-right">
                  <div className="font-mono text-lg font-semibold text-fg">{note.name}<span className="ml-2 text-xs font-normal text-fg-muted">{note.cents === 0 ? 'in tune' : `${note.cents > 0 ? '+' : ''}${note.cents} cents`}</span></div>
                  <div className="text-2xs text-fg-subtle">Nearest note · wavelength in air {(343 / f).toFixed(f > 1000 ? 3 : 2)} m</div>
                </div>
              </div>
              <input type="range" min={0} max={1000} step={1} value={toSlider(f)} aria-label="Frequency" onChange={(e) => setFrequency(fromSlider(Number(e.target.value)))} className="mt-3 h-7 w-full accent-[rgb(var(--accent))]" />
              <div className="flex justify-between font-mono text-2xs text-fg-subtle"><span>20 Hz</span><span>200</span><span>2 kHz</span><span>20 kHz</span></div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {PRESETS.map((p) => <Button key={p} variant={f === p ? 'outline' : 'soft'} onClick={() => setFrequency(p)}>{p >= 1000 ? `${p / 1000} kHz` : `${p} Hz`}</Button>)}
                <Button variant="ghost" onClick={() => setFrequency(f / 2)} title="One octave down">÷2</Button>
                <Button variant="ghost" onClick={() => setFrequency(f * 2)} title="One octave up">×2</Button>
                <Button variant="ghost" onClick={() => setFrequency(note.exact)} title="Snap to the nearest note">Snap</Button>
              </div>
              <div className="mt-4 text-xs text-fg-muted">Waveform</div>
              <Segmented className="mt-1 w-full [&>button]:flex-1" value={wave} onChange={setWave} items={WAVES} />
            </div>
          ) : (
            <div className="rounded-xl border border-line p-4">
              <div className="text-xs text-fg-muted">Colour</div>
              <Segmented className="mt-1 w-full [&>button]:flex-1" value={color} onChange={setColor} items={COLORS} />
              <p className="mt-2 text-xs text-fg-muted">{COLORS.find((c) => c.value === color)!.hint}</p>
            </div>
          )}

          <div className="rounded-xl border border-line p-4">
            <div className="flex items-center gap-3">
              <Button size="md" variant="primary" className="h-10 min-w-28 text-sm" onClick={() => { setError(''); setPlaying(active ? null : view); }}>
                <Icon name={active ? 'Square' : 'Play'} size={15} />{active ? 'Stop' : 'Play'}
              </Button>
              <Icon name={vol === 0 ? 'VolumeX' : vol < 50 ? 'Volume1' : 'Volume2'} size={16} className="shrink-0 text-fg-muted" />
              <input type="range" min={0} max={100} value={vol} aria-label="Volume" onChange={(e) => setVol(Number(e.target.value))} className="h-7 min-w-0 flex-1 accent-[rgb(var(--accent))]" />
              <span className="w-10 text-right font-mono text-xs text-fg">{vol}%</span>
            </div>
            <p className={cn('mt-2 text-2xs', vol > 60 ? 'text-warn' : 'text-fg-subtle')}>Start quietly, especially with headphones. Loud steady tones can harm hearing and small speakers.</p>
          </div>

          <div className="rounded-xl border border-line p-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-fg-muted">Length of the file</span>
                <span className="relative block w-28">
                  <TextInput type="number" inputMode="decimal" min={0.1} max={600} step="any" value={seconds} onChange={(e) => setSeconds(e.target.value === '' ? ('' as unknown as number) : Number(e.target.value))} className="pr-7 font-mono" />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-2xs text-fg-subtle">s</span>
                </span>
              </label>
              {view === 'noise' && <label className="flex h-7 items-center gap-2 text-xs text-fg">Stereo<Switch checked={stereo} onChange={setStereo} /></label>}
              <div className="ml-auto flex items-center gap-1">
                <Button size="md" disabled={busy} onClick={save}><Icon name={busy ? 'LoaderCircle' : 'Download'} size={14} className={busy ? 'animate-spin' : ''} />Download WAV</Button>
                <IconButton label="Copy file name" icon="Copy" onClick={() => copyText(filename)} />
              </div>
            </div>
            <div className="mt-2 font-mono text-2xs text-fg-subtle">{filename} · {formatBytes(fileSize)} · 16-bit, 44.1 kHz, {channels === 2 ? 'stereo' : 'mono'} · up to 600 s</div>
            {error && <div className="mt-2 text-xs text-danger">{error}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
