/**
 * Auto clips: find the best short clips in a long video (podcast, webinar, talk) from its transcript and loudness,
 * with simple rules on this computer (backend/studio/clips.py), then export the chosen ones as vertical, square or
 * wide MP4s with the captions burned in. "Rank with AI" is offered only when an AI key is set up, and only sends
 * the candidates' text when pressed.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { api } from '~/platform/api';
import { Badge, Button, Icon, Segmented, Switch, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, download, formatBytes } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { screenStart, useScreenState } from '~/state/screenState';
import { cuesFor, MODELS, parseStyle, PRESETS, stampOf, wordsBetween, wordsOf, type CaptionStyle, type ModelId, type Transcript } from './_captions';
import { CaptionOverlay, CaptionStyleEditor, useDrawnHeight } from './_CaptionStyle';
import { aiKey, rankWithAi } from './_aiRank';
import { isAbort, isOffline, type JobStatus } from './_jobs';
import { JobBar } from './_progress';
import { exportClip, findClips, forgetUpload, upload, type Aspect, type Candidate, type Upload } from './_speech';
import { SpeechSetup, speechReady, useSpeechState } from './_SpeechSetup';
import { MEDIA_ACCEPT } from './_AutoCaptionsView';

export const ASPECTS: { value: Aspect; label: string; ratio: [number, number] | null }[] = [
  { value: '9:16', label: '9:16', ratio: [9, 16] }, { value: '1:1', label: '1:1', ratio: [1, 1] }, { value: '4:5', label: '4:5', ratio: [4, 5] },
  { value: '16:9', label: '16:9', ratio: [16, 9] }, { value: 'source', label: 'As is', ratio: null },
];
/** The part of the picture a shape keeps, as fractions of the width and height (the engine's crop_box). */
export function cropFrac(w: number, h: number, aspect: Aspect, pos: number): { x: number; y: number; w: number; h: number } {
  const r = ASPECTS.find((a) => a.value === aspect)?.ratio;
  if (!r || !w || !h) return { x: 0, y: 0, w: 1, h: 1 };
  const [aw, ah] = r;
  if (w * ah > h * aw) { const cw = (h * aw / ah) / w; return { x: (1 - cw) * pos, y: 0, w: cw, h: 1 }; }
  const ch = (w * ah / aw) / h;
  return { x: 0, y: (1 - ch) * pos, w: 1, h: ch };
}

export interface ClipEdit extends Candidate { selected: boolean; position: number; ai?: string }
/** What a tab of Auto clips saves to a collection. The video itself is not saved. */
export interface ClipsState {
  v: 1; model: ModelId; language: string; target: number; count: number; topics: string; aspect: Aspect; captions: boolean;
  style: CaptionStyle; fileName?: string; transcript?: Transcript | null; clips?: ClipEdit[];
}
const SHORTS = PRESETS.find((p) => p.id === 'shorts')!.style;
export function readClipsState(s: unknown): Partial<ClipsState> {
  const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
  const out: Partial<ClipsState> = {};
  if (MODELS.some((m) => m.id === o.model)) out.model = o.model as ModelId;
  if (typeof o.language === 'string' && /^[a-z]{2,3}$|^auto$/.test(o.language)) out.language = o.language;
  if (Number.isFinite(o.target)) out.target = Math.min(60, Math.max(15, Number(o.target)));
  if (Number.isFinite(o.count)) out.count = Math.min(20, Math.max(1, Math.round(Number(o.count))));
  if (typeof o.topics === 'string') out.topics = o.topics.slice(0, 2000);
  if (ASPECTS.some((a) => a.value === o.aspect)) out.aspect = o.aspect as Aspect;
  if (typeof o.captions === 'boolean') out.captions = o.captions;
  if (o.style) out.style = parseStyle(o.style);
  if (typeof o.fileName === 'string') out.fileName = o.fileName.slice(0, 300);
  const t = o.transcript as Transcript | undefined;
  if (t && typeof t === 'object' && Array.isArray(t.segments)) out.transcript = t;
  if (Array.isArray(o.clips)) out.clips = (o.clips as ClipEdit[]).filter((c) => c && Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start)
    .map((c) => ({ ...c, selected: !!c.selected, position: Math.min(1, Math.max(0, Number(c.position ?? 0.5))), reasons: Array.isArray(c.reasons) ? c.reasons : [] }));
  return out;
}

const topicList = (s: string) => s.split(/[,\n;]+/).map((t) => t.trim()).filter(Boolean).slice(0, 50);
interface Exported { id: string; blob: Blob; url: string; name: string }

export default function AutoClipsView({ tabId }: ToolViewProps) {
  const start = useMemo(() => readClipsState(screenStart(tabId)), [tabId]);
  const [model, setModel] = useState<ModelId>(start.model ?? 'tiny');
  const [language, setLanguage] = useState(start.language ?? 'auto');
  const [target, setTarget] = useState(start.target ?? 30);
  const [count, setCount] = useState(start.count ?? 5);
  const [topics, setTopics] = useState(start.topics ?? '');
  const [aspect, setAspect] = useState<Aspect>(start.aspect ?? '9:16');
  const [captions, setCaptions] = useState(start.captions ?? true);
  const [style, setStyle] = useState<CaptionStyle>(start.style ?? { ...SHORTS });
  const [fileName, setFileName] = useState(start.fileName ?? '');
  const [transcript, setTranscript] = useState<Transcript | null>(start.transcript ?? null);
  const [clips, setClips] = useState<ClipEdit[]>(start.clips ?? []);
  const [active, setActive] = useState<string | null>(start.clips?.[0]?.id ?? null);
  const [media, setMedia] = useState<{ file: File; url: string } | null>(null);
  const [busy, setBusy] = useState<'' | 'find' | 'export' | 'ai'>('');
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [progressTitle, setProgressTitle] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [exported, setExported] = useState<Exported[]>([]);
  const [time, setTime] = useState(0);
  const [dims, setDims] = useState<[number, number]>([0, 0]);
  const speech = useSpeechState();
  const uploaded = useRef<{ file: File; up: Upload } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const stopAt = useRef<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [videoRef, drawnH] = useDrawnHeight<HTMLVideoElement>();
  const key = useMemo(() => aiKey(), []);

  useScreenState(tabId, { v: 1, model, language, target, count, topics, aspect, captions, style, fileName, transcript, clips } satisfies ClipsState);
  useEffect(() => () => { abort.current?.abort(); if (uploaded.current) void forgetUpload(api, uploaded.current.up.id); }, []);
  useEffect(() => () => { if (media) URL.revokeObjectURL(media.url); }, [media]);
  useEffect(() => () => { exported.forEach((e) => URL.revokeObjectURL(e.url)); }, [exported]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      setTime(v.currentTime);
      if (stopAt.current != null && v.currentTime >= stopAt.current) { v.pause(); stopAt.current = null; }
      if (!v.paused) raf = requestAnimationFrame(tick);
    };
    const play = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
    const upd = () => setTime(v.currentTime);
    const meta = () => setDims([v.videoWidth, v.videoHeight]);
    v.addEventListener('play', play); v.addEventListener('seeked', upd); v.addEventListener('timeupdate', upd); v.addEventListener('loadedmetadata', meta);
    return () => { cancelAnimationFrame(raf); v.removeEventListener('play', play); v.removeEventListener('seeked', upd); v.removeEventListener('timeupdate', upd); v.removeEventListener('loadedmetadata', meta); };
  }, [media, videoRef]);

  const choose = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('video/') && !/\.(mkv|mov|avi|webm|m4v|mp4)$/i.test(f.name)) { setError('Auto clips needs a video file.'); return; }
    abort.current?.abort();
    setError(''); setNote(''); setStatus(null);
    setMedia({ file: f, url: URL.createObjectURL(f) });
    if (f.name !== fileName) { setTranscript(null); setClips([]); setExported([]); }
    setFileName(f.name);
  };

  const withUpload = useCallback(async <T,>(signal: AbortSignal, run: (src: { uploadId: string }) => Promise<T>): Promise<T> => {
    if (!media) throw new Error('Choose a video first.');
    for (let attempt = 0; ; attempt++) {
      if (!uploaded.current || uploaded.current.file !== media.file) {
        setStatus({ id: '', op: '', state: 'uploading', percent: null, eta: null, speed: null, stage: `Sending ${formatBytes(media.file.size)} to the engine on this computer`, elapsed: 0, error: '', filename: null, media_type: null, size: null, extra: {} });
        if (uploaded.current) void forgetUpload(api, uploaded.current.up.id);
        uploaded.current = { file: media.file, up: await upload(api, media.file, signal) };
        if (!uploaded.current.up.has_video) throw new Error('This file has no picture. Auto clips needs a video; for sound only, use Auto captions.');
      }
      try { return await run({ uploadId: uploaded.current.up.id }); }
      catch (e) {
        if (attempt === 0 && /upload has expired/i.test((e as Error).message)) { uploaded.current = null; continue; }
        throw e;
      }
    }
  }, [media]);

  const fail = (e: unknown) => { if (!isAbort(e)) setError(isOffline(e) ? 'The Devvy engine is not running. Auto clips runs in the engine on this computer; the desktop app and the VS Code extension start it.' : (e as Error).message); };

  const find = async () => {
    if (busy) return;
    const ac = new AbortController();
    abort.current = ac;
    setBusy('find'); setError(''); setNote(''); setProgressTitle(transcript ? 'Scoring the clips' : 'Transcribing and scoring on this computer');
    try {
      const res = await withUpload(ac.signal, (src) => findClips(api, src, { model, language, target, count, keywords: topicList(topics), ...(transcript ? { transcript } : {}) }, { signal: ac.signal, onProgress: setStatus }));
      setTranscript(res.transcript);
      const next = res.clips.map((c) => ({ ...c, selected: c.rank <= Math.min(3, count), position: 0.5 }));
      setClips(next); setActive(next[0]?.id ?? null);
      if (!next.length) setNote('No speech was found to make clips from.');
    } catch (e) { fail(e); } finally { setBusy(''); setStatus(null); void speech.refresh(); }
  };

  const rank = async () => {
    if (!key || busy || !clips.length) return;
    const ac = new AbortController();
    abort.current = ac;
    setBusy('ai'); setError('');
    try {
      const { ordered, reasons } = await rankWithAi(api, key, clips, topicList(topics), ac.signal);
      setClips(ordered.map((c, i) => ({ ...(c as ClipEdit), rank: i + 1, ai: reasons[c.id] })));
      setNote(`Ranked by ${key.label.split(' ')[0]}. Only the clips' transcript text was sent.`);
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  const exportSelected = async () => {
    const chosen = clips.filter((c) => c.selected);
    if (busy || !chosen.length || !transcript) return;
    const ac = new AbortController();
    abort.current = ac;
    setBusy('export'); setError(''); setNote('');
    try {
      for (const [i, c] of chosen.entries()) {
        setProgressTitle(`Exporting clip ${i + 1} of ${chosen.length}`);
        const { blob } = await withUpload(ac.signal, (src) => exportClip(api, src, { start: c.start, end: c.end, aspect, position: c.position, captions, style, segments: transcript.segments }, { signal: ac.signal, onProgress: setStatus }));
        const name = rename(fileName || 'video', `-clip${c.rank}-${aspect.replace(':', 'x')}`, 'mp4');
        setExported((list) => [...list.filter((e) => e.id !== c.id), { id: c.id, blob, url: URL.createObjectURL(blob), name }]);
      }
    } catch (e) { fail(e); } finally { setBusy(''); setStatus(null); }
  };

  const patch = (id: string, p: Partial<ClipEdit>) => setClips((cs) => cs.map((c) => (c.id === id ? { ...c, ...p, ...(p.start != null || p.end != null ? { duration: Math.round(((p.end ?? c.end) - (p.start ?? c.start)) * 1000) / 1000 } : {}) } : c)));
  const preview = (c: ClipEdit) => { setActive(c.id); const v = videoRef.current; if (!v) return; v.currentTime = c.start; stopAt.current = c.end; void v.play().catch(() => undefined); };
  const cur = clips.find((c) => c.id === active) ?? null;
  const words = useMemo(() => (transcript ? wordsOf(transcript.segments) : []), [transcript]);
  const clipCues = useMemo(() => (cur && captions ? cuesFor(wordsBetween(words, cur.start, cur.end, false), style) : []), [words, cur, captions, style]);
  const crop = cropFrac(dims[0], dims[1], aspect, cur?.position ?? 0.5);
  const ready = speechReady(speech.state, model);
  const selected = clips.filter((c) => c.selected).length;
  const cropping = crop.w < 0.999 || crop.h < 0.999;

  const drop = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); },
    onDrop: (e: React.DragEvent) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); choose(f); } },
  };

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row" {...drop}>
      <input ref={picker} type="file" hidden accept={MEDIA_ACCEPT.split(',').filter((a) => !a.startsWith('audio') && !/mp3|m4a|wav|flac|ogg|opus|aac/.test(a)).join(',')} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} aria-label="Video file" />
      <div className="flex max-h-[45%] w-full shrink-0 flex-col border-b border-line bg-canvas/40 md:max-h-none md:w-80 md:border-b-0 md:border-r">
        <PaneHead title="Clips" />
        <div className="min-h-0 flex-1 space-y-4 overflow-auto p-3 scroll-thin">
          <div className="space-y-1.5">
            <Button className="w-full" onClick={() => picker.current?.click()}><Icon name="FolderOpen" size={13} />{media ? 'Choose another video' : 'Choose a long video'}</Button>
            {(media || fileName) && <div className="truncate text-2xs text-fg-subtle" title={fileName}>{fileName}{media ? ` · ${formatBytes(media.file.size)}` : ' (add the video again to export)'}</div>}
          </div>
          <SpeechSetup model={model} onModel={setModel} language={language} onLanguage={setLanguage} speech={speech} />
          <div className="space-y-2 border-t border-line pt-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="clip-target" className="text-xs text-fg-muted">Clip length</label>
              <div className="flex items-center gap-2">
                <input id="clip-target" type="range" min={15} max={60} step={5} value={target} onChange={(e) => setTarget(Number(e.target.value))} aria-label="Clip length" className="w-28 accent-[rgb(var(--accent))]" />
                <span className="w-10 text-right font-mono text-2xs text-fg-subtle">{target} s</span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="clip-count" className="text-xs text-fg-muted">How many</label>
              <TextInput id="clip-count" type="number" min={1} max={20} value={count} onChange={(e) => setCount(Math.min(20, Math.max(1, Math.round(Number(e.target.value) || 1))))} className="w-16 text-right" aria-label="How many" />
            </div>
            <label className="block">
              <span className="mb-1 block text-xs text-fg-muted">Topics to look for (optional)</span>
              <TextInput value={topics} onChange={(e) => setTopics(e.target.value)} placeholder="pricing, launch, hiring" aria-label="Topics to look for" />
            </label>
          </div>
          <Button variant="primary" size="md" className="w-full" disabled={!media || !!busy || (!ready && !transcript)} onClick={find}
            title={!ready && !transcript ? 'Download the speech engine and the model first' : undefined}>
            <Icon name={busy === 'find' ? 'LoaderCircle' : 'Sparkles'} size={14} className={busy === 'find' ? 'animate-spin' : ''} />{clips.length ? 'Find clips again' : 'Find the best clips'}
          </Button>
          {key && clips.length > 1 && (
            <div className="space-y-1">
              <Button className="w-full" disabled={!!busy} onClick={rank}><Icon name={busy === 'ai' ? 'LoaderCircle' : 'Wand2'} size={13} className={busy === 'ai' ? 'animate-spin' : ''} />Rank with AI</Button>
              <div className="text-2xs text-fg-subtle">Optional. Sends the candidates' transcript text (not the video) to {key.label}, from your environment variables.</div>
            </div>
          )}
          <div className="space-y-2 border-t border-line pt-3">
            <div className="text-xs text-fg-muted">Shape</div>
            <Segmented className="w-full [&>button]:flex-1" value={aspect} onChange={setAspect} aria-label="Shape" items={ASPECTS.map(({ value, label }) => ({ value, label }))} />
            <div className="flex items-center justify-between"><label htmlFor="clip-captions" className="text-xs text-fg-muted">Burn in captions</label><Switch id="clip-captions" checked={captions} onChange={setCaptions} /></div>
            {captions && <CaptionStyleEditor style={style} onChange={setStyle} compact />}
          </div>
        </div>
        <div className="shrink-0 space-y-2 border-t border-line bg-panel p-2">
          {busy && busy !== 'ai' && status && <JobBar status={status} title={progressTitle} onCancel={() => abort.current?.abort()} className="shadow-none" />}
          <Button variant="primary" size="md" className="w-full" disabled={!selected || !media || !!busy} onClick={exportSelected}>
            <Icon name={busy === 'export' ? 'LoaderCircle' : 'Clapperboard'} size={14} className={busy === 'export' ? 'animate-spin' : ''} />Export {selected || ''} {selected === 1 ? 'clip' : 'clips'} as MP4
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PaneHead title="Candidates">{clips.length > 0 && <Badge>{clips.length} found · {selected} ticked</Badge>}</PaneHead>
        {error && <div className="m-3 mb-0 flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3" role="alert"><Icon name="CircleAlert" size={15} className="mt-0.5 shrink-0 text-danger" /><div className="min-w-0 whitespace-pre-wrap text-xs text-fg-muted">{error}</div></div>}
        {note && !error && <div className="m-3 mb-0 flex gap-2.5 rounded-lg border border-line bg-raised/60 p-3"><Icon name="Info" size={15} className="mt-0.5 shrink-0 text-accent" /><div className="min-w-0 text-xs text-fg-muted">{note}</div></div>}
        {!media && !clips.length ? (
          <div role="button" tabIndex={0} onClick={() => picker.current?.click()} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && picker.current?.click()}
            className="m-3 flex flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line-strong bg-raised/40 p-6 text-center transition-colors hover:bg-raised/70">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-muted"><Icon name="Scissors" size={18} strokeWidth={1.6} /></div>
            <div><div className="text-[13px] font-medium text-fg">Drop a podcast, webinar or talk</div>
              <div className="mt-1 max-w-md text-xs text-fg-subtle">The video is transcribed on this computer, and the moments with a hook, lively speech and your topics are offered as short clips for Reels, TikTok and Shorts, cut on sentence boundaries. Nothing is uploaded to an online service.</div></div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 lg:flex-row">
            {media && (
              <div className="flex shrink-0 flex-col items-center gap-2 lg:w-[44%]">
                <div className="relative inline-block max-w-full overflow-hidden rounded-lg bg-black">
                  <video ref={videoRef} src={media.url} controls className="block max-h-[28vh] max-w-full lg:max-h-[44vh]" aria-label="Video preview" />
                  {cur && cropping && (
                    <div className="pointer-events-none absolute border-2 border-accent shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]" data-testid="crop-box"
                      style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%` }}>
                      <CaptionOverlay cues={clipCues} style={style} time={time} height={drawnH * crop.h} />
                    </div>
                  )}
                  {cur && !cropping && <CaptionOverlay cues={clipCues} style={style} time={time} height={drawnH} />}
                </div>
                {cur && <div className="text-2xs text-fg-subtle">Clip {cur.rank}: {stampOf(cur.start)} to {stampOf(cur.end)}{cropping ? ' · the bright area is what the clip keeps' : ''}</div>}
                {exported.length > 0 && (
                  <div className="w-full space-y-1 rounded-lg border border-accent/30 bg-accent/[0.06] p-2" aria-label="Exported clips">
                    {exported.map((e) => (
                      <div key={e.id} className="flex items-center gap-2 text-xs text-fg-muted">
                        <Icon name="CircleCheck" size={13} className="shrink-0 text-accent" />
                        <span className="min-w-0 flex-1 truncate" title={e.name}>{e.name} · {formatBytes(e.blob.size)}</span>
                        <Button onClick={() => download(e.blob, e.name)}><Icon name="Download" size={13} />Download</Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="min-h-0 min-w-0 flex-1 space-y-2 overflow-auto scroll-thin" aria-label="Candidates">
              {!clips.length && <div className="rounded-lg border border-line p-4 text-xs text-fg-subtle">{busy === 'find' ? 'Transcribing and scoring...' : ready ? 'Press "Find the best clips".' : 'Download the speech engine and a model on the left, then press "Find the best clips".'}</div>}
              {clips.map((c) => (
                <div key={c.id} className={cn('rounded-lg border p-2', c.id === active ? 'border-accent/60 bg-accent/[0.05]' : 'border-line bg-raised/40')} onClick={() => setActive(c.id)}>
                  <div className="flex items-center gap-2">
                    <input type="checkbox" checked={c.selected} onChange={(e) => patch(c.id, { selected: e.target.checked })} aria-label={`Export clip ${c.rank}`} className="accent-[rgb(var(--accent))]" />
                    <span className="text-xs font-medium text-fg">Clip {c.rank}</span>
                    <Badge tone={c.score >= 70 ? 'accent' : 'muted'}>score {c.score}</Badge>
                    <span className="font-mono text-2xs text-fg-subtle">{(c.end - c.start).toFixed(1)} s</span>
                    <span className="flex-1" />
                    <Button variant="ghost" className="h-6 px-2" disabled={!media} onClick={(e) => { e.stopPropagation(); preview(c); }}><Icon name="Play" size={12} />Preview</Button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-2xs text-fg-muted">
                    <TimeField label={`Clip ${c.rank} start`} value={c.start} onChange={(v) => v < c.end - 1 && patch(c.id, { start: Math.max(0, v) })} />
                    <span>to</span>
                    <TimeField label={`Clip ${c.rank} end`} value={c.end} onChange={(v) => v > c.start + 1 && patch(c.id, { end: v })} />
                    {cropping && c.id === active && (
                      <label className="ml-auto flex items-center gap-1.5">Crop
                        <input type="range" min={0} max={1} step={0.01} value={c.position} onChange={(e) => patch(c.id, { position: Number(e.target.value) })} aria-label={`Clip ${c.rank} crop position`} className="w-24 accent-[rgb(var(--accent))]" />
                      </label>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {c.ai && <span className="rounded bg-info/10 px-1.5 py-0.5 text-2xs text-info">AI: {c.ai}</span>}
                    {c.reasons.map((r) => <span key={r} className="rounded bg-raised px-1.5 py-0.5 text-2xs text-fg-muted">{r}</span>)}
                  </div>
                  <p className="mt-1.5 line-clamp-3 text-xs text-fg-subtle" title={c.text}>{c.text}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Seconds, shown and typed as m:ss.s. */
function TimeField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(stampOf(value));
  useEffect(() => setText(stampOf(value)), [value]);
  const commit = () => {
    const parts = text.trim().split(':').map(Number);
    const v = parts.some((p) => !Number.isFinite(p)) ? NaN : parts.reduce((a, p) => a * 60 + p, 0);
    if (Number.isFinite(v)) onChange(Math.round(v * 10) / 10); else setText(stampOf(value));
  };
  return (
    <span className="inline-flex items-center gap-0.5">
      <button type="button" aria-label={`${label} earlier`} className="rounded px-1 hover:bg-hover" onClick={(e) => { e.stopPropagation(); onChange(Math.round((value - 0.5) * 10) / 10); }}>-</button>
      <input aria-label={label} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} onClick={(e) => e.stopPropagation()}
        className="w-16 rounded border border-line bg-raised px-1 py-0.5 text-center font-mono text-2xs text-fg focus:border-accent/60 focus:outline-none" />
      <button type="button" aria-label={`${label} later`} className="rounded px-1 hover:bg-hover" onClick={(e) => { e.stopPropagation(); onChange(Math.round((value + 0.5) * 10) / 10); }}>+</button>
    </span>
  );
}
