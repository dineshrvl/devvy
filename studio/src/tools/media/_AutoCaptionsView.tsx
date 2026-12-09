/**
 * Auto captions: speech to text on this computer (whisper.cpp in the Devvy engine), an editable transcript with
 * times, captions as SRT and WebVTT, and captions burned into the video in a chosen style. Nothing is uploaded to
 * any service: the file goes to the engine on this machine only.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { api } from '~/platform/api';
import { Badge, Button, Icon } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, download, downloadText, formatBytes } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { screenStart, useScreenState } from '~/state/screenState';
import { cuesFor, DEFAULT_STYLE, editSegment, languageName, MODELS, parseStyle, stampOf, toSrt, toText, toVtt, wordsOf, type CaptionStyle, type ModelId, type Segment, type Transcript } from './_captions';
import { CaptionOverlay, CaptionStyleEditor, useDrawnHeight } from './_CaptionStyle';
import { isAbort, isOffline, type JobStatus } from './_jobs';
import { JobBar } from './_progress';
import { burnCaptions, forgetUpload, transcribe, upload, type Upload } from './_speech';
import { SpeechSetup, speechReady, useSpeechState } from './_SpeechSetup';

export const MEDIA_ACCEPT = 'video/*,audio/*,.mkv,.mov,.avi,.webm,.m4v,.mp3,.m4a,.wav,.flac,.ogg,.opus,.aac';

/** What a tab of Auto captions saves to a collection (state/screenState.ts). The media file itself is not saved. */
export interface CaptionsState { v: 1; model: ModelId; language: string; style: CaptionStyle; fileName?: string; transcript?: Transcript | null }
export function readCaptionsState(s: unknown): Partial<CaptionsState> {
  const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
  const out: Partial<CaptionsState> = {};
  if (MODELS.some((m) => m.id === o.model)) out.model = o.model as ModelId;
  if (typeof o.language === 'string' && /^[a-z]{2,3}$|^auto$/.test(o.language)) out.language = o.language;
  if (o.style) out.style = parseStyle(o.style);
  if (typeof o.fileName === 'string') out.fileName = o.fileName.slice(0, 300);
  const t = o.transcript as Transcript | undefined;
  if (t && typeof t === 'object' && Array.isArray(t.segments)) out.transcript = { language: String(t.language ?? ''), duration: Number(t.duration) || 0, segments: t.segments.filter((x) => x && typeof x.text === 'string') };
  return out;
}

interface Media { file: File; url: string; video: boolean }

export default function AutoCaptionsView({ tabId }: ToolViewProps) {
  const start = useMemo(() => readCaptionsState(screenStart(tabId)), [tabId]);
  const [model, setModel] = useState<ModelId>(start.model ?? 'tiny');
  const [language, setLanguage] = useState(start.language ?? 'auto');
  const [style, setStyle] = useState<CaptionStyle>(start.style ?? { ...DEFAULT_STYLE });
  const [transcript, setTranscript] = useState<Transcript | null>(start.transcript ?? null);
  const [fileName, setFileName] = useState(start.fileName ?? '');
  const [media, setMedia] = useState<Media | null>(null);
  const [busy, setBusy] = useState<'' | 'transcribe' | 'burn'>('');
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [error, setError] = useState('');
  const [burned, setBurned] = useState<{ blob: Blob; url: string } | null>(null);
  const [time, setTime] = useState(0);
  const [over, setOver] = useState(false);
  const speech = useSpeechState();
  const uploaded = useRef<{ file: File; up: Upload } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [videoRef, drawnH] = useDrawnHeight<HTMLVideoElement>();

  useScreenState(tabId, { v: 1, model, language, style, fileName, transcript } satisfies CaptionsState);
  useEffect(() => () => { abort.current?.abort(); if (uploaded.current) void forgetUpload(api, uploaded.current.up.id); }, []);
  useEffect(() => () => { if (media) URL.revokeObjectURL(media.url); }, [media]);
  useEffect(() => () => { if (burned) URL.revokeObjectURL(burned.url); }, [burned]);

  // Follow the playhead closely while playing, so the word highlight keeps time.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const tick = () => { setTime(v.currentTime); if (!v.paused) raf = requestAnimationFrame(tick); };
    const play = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
    const seeked = () => setTime(v.currentTime);
    v.addEventListener('play', play); v.addEventListener('seeked', seeked); v.addEventListener('timeupdate', seeked);
    return () => { cancelAnimationFrame(raf); v.removeEventListener('play', play); v.removeEventListener('seeked', seeked); v.removeEventListener('timeupdate', seeked); };
  }, [media, videoRef]);

  const choose = (f: File | undefined) => {
    if (!f) return;
    if (!/^(video|audio)\//.test(f.type) && !/\.(mkv|mov|avi|webm|m4v|mp4|mp3|m4a|wav|flac|ogg|opus|aac)$/i.test(f.name)) { setError('Choose a video or audio file.'); return; }
    abort.current?.abort();
    setError(''); setBurned(null); setStatus(null);
    setMedia({ file: f, url: URL.createObjectURL(f), video: f.type.startsWith('video/') || /\.(mkv|mov|avi|webm|m4v|mp4)$/i.test(f.name) });
    if (f.name !== fileName) setTranscript(null);
    setFileName(f.name);
  };

  /** Run a job on the file in the engine, uploading it first (once) and again if the engine has let it expire. */
  const withUpload = useCallback(async <T,>(signal: AbortSignal, run: (src: { uploadId: string }) => Promise<T>): Promise<T> => {
    if (!media) throw new Error('Choose a video or audio file first.');
    for (let attempt = 0; ; attempt++) {
      if (!uploaded.current || uploaded.current.file !== media.file) {
        setStatus({ id: '', op: '', state: 'uploading', percent: null, eta: null, speed: null, stage: `Sending ${formatBytes(media.file.size)} to the engine on this computer`, elapsed: 0, error: '', filename: null, media_type: null, size: null, extra: {} });
        if (uploaded.current) void forgetUpload(api, uploaded.current.up.id);
        uploaded.current = { file: media.file, up: await upload(api, media.file, signal) };
        if (!uploaded.current.up.has_audio) throw new Error('This file has no sound to transcribe.');
      }
      try { return await run({ uploadId: uploaded.current.up.id }); }
      catch (e) {
        if (attempt === 0 && /upload has expired/i.test((e as Error).message)) { uploaded.current = null; continue; }
        throw e;
      }
    }
  }, [media]);

  const go = async (kind: 'transcribe' | 'burn') => {
    if (busy) return;
    const ac = new AbortController();
    abort.current = ac;
    setBusy(kind); setError('');
    try {
      if (kind === 'transcribe') {
        const tr = await withUpload(ac.signal, (src) => transcribe(api, src, { model, language, style }, { signal: ac.signal, onProgress: setStatus }));
        setTranscript({ language: tr.language, language_detected: tr.language_detected, model: tr.model, duration: tr.duration, segments: tr.segments });
      } else if (transcript) {
        const { blob } = await withUpload(ac.signal, (src) => burnCaptions(api, src, { segments: transcript.segments, style }, { signal: ac.signal, onProgress: setStatus }));
        setBurned({ blob, url: URL.createObjectURL(blob) });
      }
    } catch (e) {
      if (!isAbort(e)) setError(isOffline(e) ? 'The Devvy engine is not running. Auto captions runs in the engine on this computer; the desktop app and the VS Code extension start it.' : (e as Error).message);
    } finally { setBusy(''); setStatus(null); void speech.refresh(); }
  };

  const words = useMemo(() => (transcript ? wordsOf(transcript.segments) : []), [transcript]);
  const cues = useMemo(() => cuesFor(words, style), [words, style]);
  const base = fileName || 'captions';
  const setSeg = (i: number, s: Segment | null) => setTranscript((t) => t && { ...t, segments: s ? t.segments.map((x, k) => (k === i ? s : x)) : t.segments.filter((_, k) => k !== i) });
  const seek = (t: number) => { const v = videoRef.current; if (v) { v.currentTime = t; setTime(t); } };
  const ready = speechReady(speech.state, model);
  const current = transcript?.segments.findIndex((s) => time >= s.start && time < s.end) ?? -1;

  const drop = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); setOver(false); choose(f); } },
  };

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row" {...drop}>
      <input ref={picker} type="file" hidden accept={MEDIA_ACCEPT} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} aria-label="Video or audio file" />
      <div className="flex max-h-[45%] w-full shrink-0 flex-col border-b border-line bg-canvas/40 md:max-h-none md:w-80 md:border-b-0 md:border-r">
        <PaneHead title="Captions" />
        <div className="min-h-0 flex-1 space-y-4 overflow-auto p-3 scroll-thin">
          <div className="space-y-1.5">
            <Button className="w-full" onClick={() => picker.current?.click()}><Icon name="FolderOpen" size={13} />{media ? 'Choose another file' : 'Choose a video or audio file'}</Button>
            {(media || fileName) && <div className="truncate text-2xs text-fg-subtle" title={fileName}>{fileName}{media ? ` · ${formatBytes(media.file.size)}` : ' (add the file again to burn captions)'}</div>}
          </div>
          <SpeechSetup model={model} onModel={setModel} language={language} onLanguage={setLanguage} speech={speech} />
          <Button variant="primary" size="md" className="w-full" disabled={!media || !!busy || !ready} onClick={() => go('transcribe')}
            title={!ready ? 'Download the speech engine and the model first' : undefined}>
            <Icon name={busy === 'transcribe' ? 'LoaderCircle' : 'AudioLines'} size={14} className={busy === 'transcribe' ? 'animate-spin' : ''} />{transcript ? 'Transcribe again' : 'Transcribe'}
          </Button>
          <div className="border-t border-line pt-3"><CaptionStyleEditor style={style} onChange={setStyle} /></div>
        </div>
        <div className="shrink-0 space-y-2 border-t border-line bg-panel p-2">
          {busy && status && <JobBar status={status} title={busy === 'transcribe' ? 'Transcribing on this computer' : 'Burning in the captions'} onCancel={() => abort.current?.abort()} className="shadow-none" />}
          <div className="grid grid-cols-3 gap-1.5">
            <Button disabled={!cues.length} onClick={() => downloadText(toSrt(cues, style.uppercase), rename(base, '', 'srt'), 'application/x-subrip')}><Icon name="Download" size={13} />SRT</Button>
            <Button disabled={!cues.length} onClick={() => downloadText(toVtt(cues, style.uppercase), rename(base, '', 'vtt'), 'text/vtt')}><Icon name="Download" size={13} />VTT</Button>
            <Button disabled={!transcript} onClick={() => transcript && downloadText(toText(transcript.segments), rename(base, '-transcript', 'txt'))}><Icon name="Download" size={13} />Text</Button>
          </div>
          <Button size="md" className="w-full" disabled={!cues.length || !media?.video || !!busy} onClick={() => go('burn')}
            title={!media?.video ? 'Burning in needs a video file' : undefined}>
            <Icon name={busy === 'burn' ? 'LoaderCircle' : 'Flame'} size={14} className={busy === 'burn' ? 'animate-spin' : ''} />Burn captions into the video
          </Button>
        </div>
      </div>

      <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', over && 'ring-2 ring-inset ring-accent/60')}>
        <PaneHead title="Preview and transcript">
          {transcript && <Badge tone="accent">{languageName(transcript.language)}{transcript.language_detected ? ' (detected)' : ''}</Badge>}
          {transcript && <Badge>{transcript.segments.length} lines · {cues.length} captions</Badge>}
        </PaneHead>
        {error && <div className="m-3 mb-0 flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3" role="alert"><Icon name="CircleAlert" size={15} className="mt-0.5 shrink-0 text-danger" /><div className="min-w-0 whitespace-pre-wrap text-xs text-fg-muted">{error}</div></div>}
        {!media && !transcript ? (
          <div role="button" tabIndex={0} onClick={() => picker.current?.click()} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && picker.current?.click()}
            className={cn('m-3 flex flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center transition-colors', over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40 hover:bg-raised/70')}>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-muted"><Icon name="Captions" size={18} strokeWidth={1.6} /></div>
            <div><div className="text-[13px] font-medium text-fg">Drop a video or audio file</div>
              <div className="mt-1 max-w-md text-xs text-fg-subtle">Speech is turned into text on this computer by the Devvy engine: nothing is sent to an online service. You get an editable transcript, SRT and WebVTT captions, and the video with the captions drawn on.</div></div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 lg:flex-row">
            {media && (
              <div className="flex shrink-0 flex-col items-center gap-2 lg:w-[46%]">
                {media.video ? (
                  <div className="relative inline-block max-w-full overflow-hidden rounded-lg bg-black">
                    <video ref={videoRef} src={media.url} controls className="block max-h-[28vh] max-w-full lg:max-h-[42vh]" aria-label="Video preview" />
                    <CaptionOverlay cues={cues} style={style} time={time} height={drawnH} />
                  </div>
                ) : (
                  <div className="w-full space-y-2">
                    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-black"><AudioCaptions cues={cues} style={style} time={time} /></div>
                    <video ref={videoRef} src={media.url} controls className="h-10 w-full" aria-label="Audio preview" />
                  </div>
                )}
                {burned && (
                  <div className="flex w-full items-center gap-2 rounded-lg border border-accent/30 bg-accent/[0.06] p-2 text-xs text-fg-muted">
                    <Icon name="CircleCheck" size={14} className="shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">Captions burned in ({formatBytes(burned.blob.size)}).</span>
                    <Button variant="primary" onClick={() => download(burned.blob, rename(base, '-captioned', burned.blob.type.includes('webm') ? 'webm' : burned.blob.type.includes('matroska') ? 'mkv' : burned.blob.type.includes('quicktime') ? 'mov' : 'mp4'))}><Icon name="Download" size={13} />Download</Button>
                  </div>
                )}
              </div>
            )}
            <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-lg border border-line scroll-thin" aria-label="Transcript">
              {!transcript ? (
                <div className="p-4 text-xs text-fg-subtle">{busy === 'transcribe' ? 'Transcribing...' : ready ? 'Press Transcribe to turn the speech into text.' : 'Download the speech engine and a model on the left, then press Transcribe.'}</div>
              ) : transcript.segments.map((s, i) => (
                <div key={i} className={cn('group flex items-start gap-2 border-b border-line px-2 py-1.5 last:border-b-0', i === current && 'bg-accent/[0.07]')}>
                  <button type="button" onClick={() => seek(s.start)} className="mt-1 shrink-0 font-mono text-2xs text-fg-subtle hover:text-accent" title="Play from here">{stampOf(s.start)}</button>
                  <textarea aria-label={`Line ${i + 1}`} value={s.text} rows={Math.max(1, Math.ceil(s.text.length / 70))}
                    onChange={(e) => setSeg(i, editSegment(s, e.target.value))}
                    className="min-w-0 flex-1 resize-none rounded border border-transparent bg-transparent px-1 py-0.5 text-xs text-fg hover:border-line focus:border-accent/60 focus:outline-none" />
                  <button type="button" aria-label={`Delete line ${i + 1}`} onClick={() => setSeg(i, null)} className="mt-1 shrink-0 text-fg-subtle opacity-0 hover:text-danger group-hover:opacity-100 focus:opacity-100"><Icon name="X" size={12} /></button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function AudioCaptions({ cues, style, time }: { cues: ReturnType<typeof cuesFor>; style: CaptionStyle; time: number }) {
  const [ref, h] = useDrawnHeight<HTMLDivElement>();
  return <div ref={ref} className="absolute inset-0"><CaptionOverlay cues={cues} style={style} time={time} height={h} /></div>;
}
