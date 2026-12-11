import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { api } from '~/platform/api';
import { Button, Empty, Icon, IconButton, Segmented, Select } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, isRec, numIn, oneOf, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, download, formatBytes } from '~/lib/util';
import { cutOut, fade, fadeGain, seconds, trim, type FadeCurve, type Pcm } from './_dsp';
import { decodeFile } from './_audio';
import { AUDIO_ACCEPT, depthFor, FLAC_DEPTHS, FORMATS, QUALITIES, WAV_DEPTHS } from './_formats';
import { isAbort, type JobStatus } from './_jobs';
import { offload } from './_offload';
import { deviceCaps } from './_device';
import { audioFormatBlocker, NO_CAPS, type DeviceCaps } from './_engine';
import { JobBar, saveAudio } from './_progress';
import { Num, TimeField } from './_fields';
import { stamp } from './_wave';
import { MiniWave, Waveform } from './_Waveform';
import { joinMarkers, moveItem, STUDIO_BY_SLUG, type StudioTool } from './_studio';

interface Clip { id: number; file: File; pcm: Pcm }
interface Result { blob: Blob; url: string; filename: string; note?: string }
const PREFS = 'devvy:audio-studio:format';
// A remembered FLAC choice from before FLAC stopped offering 32-bit float is moved to a depth FLAC has, so the menu shows what will be written.
const loadFormat = () => { try { const f = { format: 'wav', quality: '192', depth: '16', ...JSON.parse(localStorage.getItem(PREFS) ?? '{}') }; return { ...f, depth: depthFor(f.format, f.depth) }; } catch { return { format: 'wav', quality: '192', depth: '16' }; } };
const TOOLS: { value: StudioTool; label: string; hint: string }[] = [
  { value: 'trim', label: 'Trim', hint: 'Drag the two handles, or drag across the wave, to choose a part. Keep it, or cut it out and keep the rest.' },
  { value: 'fade', label: 'Fade', hint: 'Drag the left handle to set where the fade-in ends and the right handle to set where the fade-out begins. The wave and the line over it show the result; Play lets you hear it.' },
  { value: 'silence', label: 'Silence', hint: 'Pauses that will be cut are shaded on the top wave. The bottom wave is the result; play it to check the pacing.' },
  { value: 'join', label: 'Join', hint: 'Add files, drag them into order, then check the joins on the combined wave.' },
];
let nextId = 1;

export default function AudioStudioView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [o0] = useState(() => isRec(s0?.opts) ? s0.opts : {});
  const [tool, setTool] = useState<StudioTool>(() => oneOf(s0?.tool, TOOLS.map((t) => t.value), STUDIO_BY_SLUG[entry ?? ''] ?? 'trim'));
  const [reopen, setReopen] = useState(() => fileNames(s0?.files));
  // The audio is not saved: a saved selection and fades wait for the file to be added again.
  const restored = useRef<[number, number] | null>(Array.isArray(s0?.sel) && s0.sel.length === 2 && s0.sel.every((n) => typeof n === 'number') ? s0.sel as [number, number] : null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [loading, setLoading] = useState('');
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  // Trim
  const [sel, setSel] = useState<[number, number]>([0, 0]);
  const [action, setAction] = useState<'keep' | 'remove'>(() => oneOf(o0.action, ['keep', 'remove'] as const, 'keep'));
  const [edge, setEdge] = useState(() => numIn(o0.edge, 0, 1000, 5));
  // Fade
  const [fadeIn, setFadeIn] = useState(() => numIn(o0.fadeIn, 0, 36000, 2));
  const [fadeOut, setFadeOut] = useState(() => numIn(o0.fadeOut, 0, 36000, 3));
  const [curve, setCurve] = useState<FadeCurve>(() => oneOf(o0.curve, ['linear', 'smooth', 'exponential'] as FadeCurve[], 'smooth'));
  // Silence
  const [threshold, setThreshold] = useState(() => numIn(o0.threshold, -100, 0, -40));
  const [minLen, setMinLen] = useState(() => numIn(o0.minLen, 0, 60, 0.5));
  const [keep, setKeep] = useState(() => numIn(o0.keep, 0, 60, 0.1));
  const [quiet, setQuiet] = useState<{ pcm: Pcm; cuts: number; removedSec: number; ranges: [number, number][] } | null>(null);
  const [quietError, setQuietError] = useState('');
  // Join
  const [gap, setGap] = useState(() => numIn(o0.gap, 0, 600, 0));
  const [crossfade, setCrossfade] = useState(() => numIn(o0.crossfade, 0, 60, 0));
  const [joined, setJoined] = useState<Pcm | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  // Output
  const [fmt, setFmtState] = useState<{ format: string; quality: string; depth: string }>(() => (isRec(s0?.fmt) ? pickOpts({ format: 'wav', quality: '192', depth: '16' }, s0.fmt) : loadFormat()));
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [caps, setCaps] = useState<DeviceCaps>(NO_CAPS);
  useEffect(() => { let live = true; void deviceCaps().then((c) => { if (live) setCaps(c); }); return () => { live = false; }; }, []);

  useScreenState(tabId, { tool, opts: { action, edge, fadeIn, fadeOut, curve, threshold, minLen, keep, gap, crossfade }, fmt, sel: clips.length ? sel : restored.current ?? undefined,
    files: clips.length ? clips.map((c) => c.file.name) : reopen });

  const multi = tool === 'join';
  const main = clips[0] ?? null;
  const pcm = main?.pcm ?? null;
  const duration = pcm ? seconds(pcm) : 0;
  const setFmt = (patch: Partial<typeof fmt>) => setFmtState((f) => { const next = { ...f, ...patch }; try { localStorage.setItem(PREFS, JSON.stringify(next)); } catch { /* private mode */ } return next; });
  const clearResult = useCallback(() => setResult((r) => { if (r) URL.revokeObjectURL(r.url); return null; }), []);
  useEffect(() => () => { abort.current?.abort(); }, []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  async function addFiles(list: File[]) {
    const files = list.filter((f) => f.type.startsWith('audio/') || f.type.startsWith('video/') || /\.(mp3|wav|flac|ogg|oga|m4a|aac|opus|aiff?|wma|mka|mp4|webm|mov|mkv)$/i.test(f.name));
    if (!files.length) { if (list.length) setError('Those files are not audio.'); return; }
    setError(''); clearResult();
    const added: Clip[] = [];
    for (const [i, file] of (multi ? files : files.slice(0, 1)).entries()) {
      setLoading(`Reading ${file.name}${files.length > 1 && multi ? ` (${i + 1} of ${files.length})` : ''}`);
      try { added.push({ id: nextId++, file, pcm: await decodeFile(file) }); }
      catch (e) { setError((e as Error).message); }
    }
    setLoading('');
    if (!added.length) return;
    const back = restored.current;
    restored.current = null; setReopen([]);
    if (multi) setClips((c) => [...c, ...added]);
    else {
      const d = seconds(added[0].pcm);
      setClips(added);
      if (back && back[1] <= d + 1e-6 && back[0] < back[1]) setSel(back);
      else { setSel([0, d]); setFadeIn(Math.min(2, +(d / 4).toFixed(2))); setFadeOut(Math.min(3, +(d / 4).toFixed(2))); }
    }
  }

  // Switching between the single-file tools keeps the file; the selection is reset when it no longer fits.
  useEffect(() => { clearResult(); setError(''); }, [tool, clearResult]);
  useEffect(() => { if (pcm && (sel[1] > duration + 1e-6 || sel[1] <= sel[0])) setSel([0, duration]); }, [pcm, duration]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fade: the wave is drawn with the fade's level curve; the faded audio itself is only made when it is played or exported.
  const fadeIn2 = Math.min(fadeIn, duration), fadeOut2 = Math.min(fadeOut, Math.max(0, duration - fadeIn2));
  const fadeCurve = useCallback((t: number) => fadeGain(t, duration, fadeIn2, fadeOut2, curve), [duration, fadeIn2, fadeOut2, curve]);
  const fadedCache = useRef<{ key: string; src: Pcm; out: Pcm } | null>(null);
  const getFaded = useCallback(() => {
    if (!pcm) return null;
    const key = `${fadeIn2}:${fadeOut2}:${curve}`;
    if (fadedCache.current?.key !== key || fadedCache.current.src !== pcm) fadedCache.current = { key, src: pcm, out: fade(pcm, fadeIn2, fadeOut2, curve) };
    return fadedCache.current.out;
  }, [pcm, fadeIn2, fadeOut2, curve]);

  // Silence: recompute shortly after the settings stop changing.
  useEffect(() => {
    if (tool !== 'silence' || !pcm) { setQuiet(null); return; }
    let stale = false;
    const t = setTimeout(async () => {
      try { const r = await offload('removeSilence', pcm, threshold, Math.max(0.005, minLen), Math.max(0, keep), 0.004); if (!stale) { setQuiet(r); setQuietError(''); } }
      catch (e) { if (!stale) { setQuiet(null); setQuietError((e as Error).message); } }
    }, 160);
    return () => { stale = true; clearTimeout(t); };
  }, [tool, pcm, threshold, minLen, keep]);

  // Join: build the combined audio whenever the list or the spacing changes.
  useEffect(() => {
    if (tool !== 'join' || clips.length < 2) { setJoined(null); return; }
    let stale = false;
    const t = setTimeout(async () => {
      try { const out = await offload('join', clips.map((c) => c.pcm), gap, crossfade); if (!stale) setJoined(out); }
      catch (e) { if (!stale) { setJoined(null); setError((e as Error).message); } }
    }, 120);
    return () => { stale = true; clearTimeout(t); };
  }, [tool, clips, gap, crossfade]);

  const output = (): { pcm: Pcm; name: string; suffix: string } | null => {
    if (tool === 'join') return joined ? { pcm: joined, name: 'joined.wav', suffix: '' } : null;
    if (!pcm || !main) return null;
    if (tool === 'trim') {
      if (sel[1] - sel[0] < 0.001) throw new Error('Select a part of the audio first.');
      if (action === 'remove') return { pcm: cutOut(pcm, sel[0], sel[1] >= duration - 1e-6 ? 0 : sel[1]), name: main.file.name, suffix: '-cut' };
      const kept = trim(pcm, sel[0], sel[1]);
      const e = Math.min(edge / 1000, seconds(kept) / 2);
      return { pcm: e > 0 ? fade(kept, e, e, 'smooth') : kept, name: main.file.name, suffix: '-trim' };
    }
    if (tool === 'fade') return { pcm: getFaded()!, name: main.file.name, suffix: '-fade' };
    return quiet ? { pcm: quiet.pcm, name: main.file.name, suffix: '-no-silence' } : null;
  };

  async function exportNow() {
    setError(''); clearResult();
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true);
    try {
      const out = output();
      if (!out) throw new Error(tool === 'join' ? 'Add at least two files to join.' : 'Choose a file first.');
      const saved = await saveAudio({ api, signal: ac.signal, opt: fmt, onProgress: setStatus }, out.pcm, out.name, out.suffix);
      setResult({ blob: saved.blob, url: URL.createObjectURL(saved.blob), filename: saved.filename, note: saved.note });
    } catch (e) {
      if (!isAbort(e)) setError((e as Error).message);
    } finally { setBusy(false); setStatus(null); }
  }

  const ready = tool === 'join' ? !!joined : tool === 'silence' ? !!quiet : !!pcm;
  const info = TOOLS.find((t) => t.value === tool)!;
  const lossy = !['wav', 'flac'].includes(fmt.format);
  const drop = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); void addFiles([...e.dataTransfer.files]); } },
  };
  const markers = useMemo(() => (tool === 'join' && joined ? joinMarkers(clips.map((c) => ({ seconds: seconds(c.pcm), name: c.file.name })), gap, crossfade) : []), [tool, joined, clips, gap, crossfade]);

  return (
    <div className="flex h-full min-h-0" {...drop}>
      <input ref={picker} type="file" hidden accept={`${AUDIO_ACCEPT},video/*`} multiple={multi} onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <div className="flex w-60 shrink-0 flex-col border-r border-line bg-canvas/40 md:w-72">
        <PaneHead title="Edit" />
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
          <Segmented className="w-full [&>button]:flex-1" value={tool} onChange={(v) => { if (!busy) setTool(v); }} items={TOOLS.map(({ value, label }) => ({ value, label }))} />
          <div className="text-2xs text-fg-subtle">{info.hint}</div>

          {!multi && main && (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-raised/60 p-2">
              <Icon name="AudioLines" size={14} className="shrink-0 text-fg-subtle" />
              <div className="min-w-0 flex-1"><div className="truncate text-xs text-fg">{main.file.name}</div>
                <div className="font-mono text-2xs text-fg-subtle">{stamp(duration, 2)} · {main.pcm.sampleRate.toLocaleString('en-US')} Hz · {main.pcm.channels.length === 1 ? 'mono' : main.pcm.channels.length === 2 ? 'stereo' : `${main.pcm.channels.length} ch`}</div></div>
              <Button variant="ghost" className="shrink-0" onClick={() => picker.current?.click()}>Change</Button>
            </div>
          )}

          {tool === 'trim' && pcm && <>
            <div className="flex gap-2">
              <TimeField label="Start" value={sel[0]} max={duration} onChange={(v) => setSel([Math.min(v, sel[1]), sel[1]])} />
              <TimeField label="End" value={sel[1]} max={duration} onChange={(v) => setSel([sel[0], Math.max(v, sel[0])])} />
            </div>
            <div className="flex items-end gap-2">
              <TimeField label="Length" value={sel[1] - sel[0]} max={duration - sel[0]} onChange={(v) => setSel([sel[0], Math.min(duration, sel[0] + v)])} />
              <Button className="mb-0" onClick={() => setSel([0, duration])}>Select all</Button>
            </div>
            <div><div className="mb-1 text-xs text-fg-muted">The selection</div>
              <Segmented className="w-full [&>button]:flex-1" value={action} onChange={setAction} items={[{ value: 'keep', label: 'Keep it' }, { value: 'remove', label: 'Cut it out' }]} /></div>
            {action === 'keep' && <Num label="Soften the cut edges" unit="ms" value={edge} min={0} max={5000} step={1} onChange={setEdge} />}
          </>}

          {tool === 'fade' && pcm && <>
            <div className="flex gap-2">
              <Num label="Fade in" unit="s" value={+fadeIn.toFixed(3)} min={0} max={+duration.toFixed(3)} step={0.1} onChange={(v) => setFadeIn(Math.min(v, duration - fadeOut))} />
              <Num label="Fade out" unit="s" value={+fadeOut.toFixed(3)} min={0} max={+duration.toFixed(3)} step={0.1} onChange={(v) => setFadeOut(Math.min(v, duration - fadeIn))} />
            </div>
            <div><div className="mb-1 text-xs text-fg-muted">Shape</div>
              <Select value={curve} onChange={(v) => setCurve(v as FadeCurve)} choices={[{ value: 'smooth', label: 'Smooth (S-curve)' }, { value: 'linear', label: 'Straight line' }, { value: 'exponential', label: 'Slow start' }]} /></div>
          </>}

          {tool === 'silence' && pcm && <>
            <label className="block"><span className="mb-1 flex justify-between text-xs text-fg-muted"><span>Quieter than</span><span className="font-mono text-fg">{threshold} dB</span></span>
              <input type="range" min={-80} max={-10} step={1} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="h-7 w-full accent-[rgb(var(--accent))]" aria-label="Silence threshold in decibels" /></label>
            <div className="flex gap-2">
              <Num label="For at least" unit="s" value={minLen} min={0.02} max={30} step={0.05} onChange={setMinLen} />
              <Num label="Leave around cuts" unit="s" value={keep} min={0} max={5} step={0.05} onChange={setKeep} />
            </div>
            {quiet && <div className="grid grid-cols-2 gap-2 text-xs">
              {[['Pauses cut', String(quiet.cuts)], ['Time removed', stamp(quiet.removedSec, 2)], ['Before', stamp(duration, 2)], ['After', stamp(seconds(quiet.pcm), 2)]].map(([l, v]) => (
                <div key={l} className="rounded-lg border border-line bg-raised/60 px-2 py-1.5"><div className="text-2xs text-fg-subtle">{l}</div><div className="font-mono text-fg">{v}</div></div>))}
            </div>}
            {quietError && <div className="text-2xs text-warn">{quietError}</div>}
          </>}

          {tool === 'join' && <>
            <div className="space-y-1.5">
              {clips.map((c, i) => (
                <div key={c.id} draggable onDragStart={(e) => { setDragId(c.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(c.id)); }}
                  onDragOver={(e) => { if (dragId != null) { e.preventDefault(); e.stopPropagation(); } }}
                  onDrop={(e) => { if (dragId == null) return; e.preventDefault(); e.stopPropagation(); setClips((list) => moveItem(list, list.findIndex((x) => x.id === dragId), i)); setDragId(null); clearResult(); }}
                  onDragEnd={() => setDragId(null)}
                  className={cn('rounded-lg border border-line bg-raised/60 p-1.5', dragId === c.id && 'opacity-40')}>
                  <div className="flex items-center gap-1">
                    <Icon name="GripVertical" size={13} className="shrink-0 cursor-grab text-fg-subtle" />
                    <span className="w-4 shrink-0 text-center font-mono text-2xs text-fg-subtle">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-fg" title={c.file.name}>{c.file.name}</span>
                    <span className="shrink-0 font-mono text-2xs text-fg-subtle">{stamp(seconds(c.pcm), 1)}</span>
                    <IconButton label="Move up" icon="ArrowUp" size={12} className="h-6 w-6" disabled={i === 0} onClick={() => { setClips((l) => moveItem(l, i, i - 1)); clearResult(); }} />
                    <IconButton label="Move down" icon="ArrowDown" size={12} className="h-6 w-6" disabled={i === clips.length - 1} onClick={() => { setClips((l) => moveItem(l, i, i + 1)); clearResult(); }} />
                    <IconButton label={`Remove ${c.file.name}`} icon="X" size={12} className="h-6 w-6" onClick={() => { setClips((l) => l.filter((x) => x.id !== c.id)); clearResult(); }} />
                  </div>
                  <MiniWave pcm={c.pcm} className="mt-1" />
                </div>
              ))}
            </div>
            <Button className="w-full" onClick={() => picker.current?.click()}><Icon name="Plus" size={13} />Add audio files</Button>
            <div className="flex gap-2">
              <Num label="Silence between" unit="s" value={gap} min={0} max={60} step={0.1} onChange={(v) => { setGap(v); if (v > 0) setCrossfade(0); }} />
              <Num label="Crossfade" unit="s" value={crossfade} min={0} max={30} step={0.1} onChange={(v) => { setCrossfade(v); if (v > 0) setGap(0); }} />
            </div>
          </>}

          {ready && <div className="space-y-2 border-t border-line pt-3">
            <div><div className="mb-1 text-xs text-fg-muted">Save as</div>
              <Select value={fmt.format} onChange={(v) => setFmt({ format: v, depth: depthFor(v, fmt.depth) })} choices={FORMATS.map(({ value, label }) => ({ value, label }))} /></div>
            {lossy ? <div><div className="mb-1 text-xs text-fg-muted">Bitrate / quality</div><Select value={fmt.quality} onChange={(v) => setFmt({ quality: v })} choices={QUALITIES} /></div>
              : <div><div className="mb-1 text-xs text-fg-muted">Bit depth</div><Select value={fmt.depth} onChange={(v) => setFmt({ depth: v })} choices={fmt.format === 'flac' ? FLAC_DEPTHS : WAV_DEPTHS} /></div>}
            <div className="text-2xs text-fg-subtle">{fmt.format === 'wav' ? 'WAV is written on this device.' : !audioFormatBlocker(fmt.format, caps) ? 'Encoded on this device with the browser\'s own encoder. Nothing is uploaded.' : `${audioFormatBlocker(fmt.format, caps)} The Devvy backend (ffmpeg) encodes it; if the backend is offline you get a WAV instead.`}</div>
          </div>}
        </div>
        <div className="shrink-0 space-y-2 border-t border-line bg-panel p-2">
          {busy && status && <JobBar status={status} title="Encoding" onCancel={() => abort.current?.abort()} className="shadow-none" />}
          <Button variant="primary" size="md" className="w-full" disabled={!ready || busy} onClick={exportNow}>
            <Icon name={busy ? 'LoaderCircle' : 'Download'} size={14} className={busy ? 'animate-spin' : ''} />{tool === 'join' ? 'Join and export' : 'Export'}
          </Button>
        </div>
      </div>

      <div className={cn('flex min-w-0 flex-1 flex-col', over && 'ring-2 ring-inset ring-accent/60')}>
        {error && (
          <div className="m-3 mb-0 flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3">
            <Icon name="CircleAlert" size={15} className="mt-0.5 shrink-0 text-danger" /><div className="min-w-0 whitespace-pre-wrap text-xs text-fg-muted">{error}</div>
          </div>
        )}
        {loading ? <Empty icon="LoaderCircle" title={loading} hint="Decoding on this device." />
          : (multi ? clips.length === 0 : !pcm) ? (
            <div role="button" tabIndex={0} onClick={() => picker.current?.click()} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && picker.current?.click()}
              className={cn('m-3 flex flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center transition-colors', over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40 hover:bg-raised/70')}>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-muted"><Icon name="Upload" size={18} strokeWidth={1.6} /></div>
              <div><div className="text-[13px] font-medium text-fg">{multi ? 'Drop audio files here' : 'Drop an audio file here'}</div>
                <div className="mt-1 text-xs text-fg-subtle">or click to browse. The file is decoded and edited on this device.</div></div>
              <ReopenNote names={reopen} />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              {tool === 'trim' && pcm && <Waveform className="flex-1" pcm={pcm} selection={sel} onSelection={(s) => { setSel(s); clearResult(); }} invert={action === 'remove'} />}
              {tool === 'fade' && pcm && <Waveform className="flex-1" pcm={pcm} plain gainAt={fadeCurve} playPcm={() => getFaded() ?? pcm} selection={[fadeIn2, Math.max(fadeIn2, duration - fadeOut2)]} handleNames={['End of fade in', 'Start of fade out']}
                onSelection={([a, b]) => { setFadeIn(+a.toFixed(3)); setFadeOut(+(duration - b).toFixed(3)); clearResult(); }} />}
              {tool === 'silence' && pcm && <>
                <div className="eyebrow border-b border-line bg-panel px-3 py-1">Original, with the cuts shaded</div>
                <Waveform className="flex-1" pcm={pcm} regions={(quiet?.ranges ?? []).map(([start, end]) => ({ start, end }))} />
                <div className="eyebrow border-y border-line bg-panel px-3 py-1">Result</div>
                {quiet ? <Waveform className="flex-1" pcm={quiet.pcm} /> : <div className="flex-1"><Empty icon="VolumeX" title={quietError ? 'Nothing left to keep' : 'Working'} hint={quietError || undefined} /></div>}
              </>}
              {tool === 'join' && (joined ? <Waveform className="flex-1" pcm={joined} markers={markers} />
                : <Empty icon="ListOrdered" title={clips.length < 2 ? 'Add one more file' : 'Joining'} hint="The combined audio appears here once there are two or more files." />)}
              {result && (
                <div className="shrink-0 border-t border-line bg-panel p-3">
                  <div className="flex items-center gap-3">
                    <audio src={result.url} controls className="h-9 min-w-0 flex-1" />
                    <div className="min-w-0 shrink text-right"><div className="truncate font-mono text-2xs text-fg-muted">{result.filename}</div><div className="font-mono text-2xs text-fg-subtle">{formatBytes(result.blob.size)}</div></div>
                    <Button variant="primary" onClick={() => download(result.blob, result.filename)}><Icon name="Download" size={13} />Download</Button>
                  </div>
                  {result.note && <div className="mt-2 text-2xs text-warn">{result.note}</div>}
                </div>
              )}
            </div>
          )}
      </div>
    </div>
  );
}
