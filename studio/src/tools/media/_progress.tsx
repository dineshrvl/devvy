/** Visible progress for backend jobs: a toast with a real progress bar and Cancel for workbench modes, and a bar for custom views. */
import { toast } from 'sonner';
import type { Output, RunContext } from '~/core/types';
import type { ApiClient } from '~/platform/api';
import { rename } from '~/tools/_shared/files';
import { Button, Icon } from '~/components/ui';
import { cn, formatBytes } from '~/lib/util';
import type { Pcm } from './_dsp';
import { canEncodePcm, deviceCaps, encodePcm } from './_device';
import { audioFormatBlocker, DEVICE_AUDIO } from './_engine';
import { depthOf, encodeParams, extOf, flacDepthOf, labelOf } from './_formats';
import { abortError, etaText, isAbort, isOffline, runJob, type JobInput, type JobResult, type JobStatus } from './_jobs';
import { wavBlob } from './_wav';

export function JobBar({ status, title, onCancel, className }: { status: JobStatus | null; title?: string; onCancel?: () => void; className?: string }) {
  if (!status) return null;
  const pct = status.percent;
  const known = pct != null && status.state !== 'uploading' && status.state !== 'queued';
  const detail = [known ? `${Math.floor(pct!)}%` : '', status.state === 'running' ? etaText(status.eta) : '', status.speed && status.state === 'running' ? `${status.speed}x speed` : '',
    status.extra?.estimated_bytes ? `about ${formatBytes(status.extra.estimated_bytes)}` : ''].filter(Boolean).join(' · ');
  return (
    <div className={cn('rounded-lg border border-line-strong bg-raised p-2.5 text-xs text-fg shadow-pop', className)} role="status" aria-live="polite">
      <div className="flex items-center gap-2">
        <Icon name="LoaderCircle" size={13} className="shrink-0 animate-spin text-accent" />
        <div className="min-w-0 flex-1 truncate font-medium">{title ?? 'Working'}</div>
        {onCancel && <Button variant="ghost" className="h-6 px-2" onClick={onCancel}>Cancel</Button>}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ? Math.floor(pct!) : undefined}>
        <div className={cn('h-full rounded-full bg-accent transition-[width] duration-300', !known && 'w-1/3 animate-pulse')} style={known ? { width: `${Math.max(2, Math.min(100, pct!))}%` } : undefined} />
      </div>
      <div className="mt-1.5 flex justify-between gap-3 text-2xs text-fg-subtle">
        <span className="truncate">{status.stage || 'Working'}</span>
        <span className="shrink-0 font-mono tabular-nums">{detail}</span>
      </div>
    </div>
  );
}

/** Run a job for a workbench mode. After a short delay a toast shows percent, time left and a Cancel button. */
export async function jobWithToast(ctx: Pick<RunContext, 'api' | 'signal'>, title: string, op: string, input: JobInput, params: Record<string, unknown>): Promise<JobResult> {
  const own = new AbortController();
  const stop = () => own.abort();
  if (ctx.signal.aborted) throw abortError();
  ctx.signal.addEventListener('abort', stop, { once: true });
  const id = `devvy-media-job-${Math.random().toString(36).slice(2)}`;
  let shown = false, latest: JobStatus | null = null;
  const draw = () => { shown = true; toast.custom(() => <JobBar status={latest} title={title} onCancel={stop} className="w-[340px]" />, { id, duration: Infinity }); };
  const timer = setTimeout(draw, 700);   // quick jobs finish before anything needs to be shown
  try {
    return await runJob(ctx.api, op, input, params, { signal: own.signal, onProgress: (s) => { latest = s; if (shown) draw(); } });
  } finally {
    clearTimeout(timer);
    ctx.signal.removeEventListener('abort', stop);
    if (shown) toast.dismiss(id);
  }
}

/** Run work on this device for a workbench mode, with the same progress toast and Cancel button a backend job gets. */
export async function deviceWithToast<T>(ctx: Pick<RunContext, 'signal'>, title: string, work: (run: { signal: AbortSignal; onProgress: (s: JobStatus) => void }) => Promise<T>): Promise<T> {
  const own = new AbortController();
  const stop = () => own.abort();
  if (ctx.signal.aborted) throw abortError();
  ctx.signal.addEventListener('abort', stop, { once: true });
  const id = `devvy-media-device-${Math.random().toString(36).slice(2)}`;
  let shown = false, latest: JobStatus | null = null;
  const draw = () => { shown = true; toast.custom(() => <JobBar status={latest} title={title} onCancel={stop} className="w-[340px]" />, { id, duration: Infinity }); };
  const timer = setTimeout(draw, 700);
  try {
    return await work({ signal: own.signal, onProgress: (s) => { latest = s; if (shown) draw(); } });
  } finally {
    clearTimeout(timer);
    ctx.signal.removeEventListener('abort', stop);
    if (shown) toast.dismiss(id);
  }
}

export interface SaveEnv { api: ApiClient; signal: AbortSignal; opt: Record<string, any>; onProgress?: (s: JobStatus) => void }
export interface Saved { blob: Blob; filename: string; note?: string; format: string; /** Where the file was encoded. */ engine: 'device' | 'backend' }

/** Encode on this device when the browser has the encoder (AAC for M4A, Opus, FLAC). Returns null when it does not, so the caller can use the backend. */
async function saveOnDevice(env: SaveEnv, pcm: Pcm, p: ReturnType<typeof encodeParams>): Promise<Blob | null> {
  const t = DEVICE_AUDIO[p.format];
  if (!t || t.container === 'wav' || audioFormatBlocker(p.format, await deviceCaps())) return null;
  const target = { container: t.container as 'm4a' | 'ogg' | 'flac', codec: t.codec, bitrate: p.bitrate * 1000, ...(t.codec === 'flac' ? { bitDepth: flacDepthOf(env.opt) } : {}) };
  if (!(await canEncodePcm(target, pcm.sampleRate, pcm.channels.length))) return null;
  const work = (run: { signal: AbortSignal; onProgress: (s: JobStatus) => void }) => encodePcm(pcm, target, { ...run, stage: `Encoding ${labelOf(p.format)} on this device` });
  try {
    return env.onProgress ? await work({ signal: env.signal, onProgress: env.onProgress }) : await deviceWithToast(env, `Encoding ${labelOf(p.format)}`, work);
  } catch (e) {
    if (isAbort(e)) throw e;
    return null;                                                  // an encoder that fails part-way is treated like one that is missing
  }
}

/**
 * Turn processed samples into a file in the chosen format. WAV is written here. M4A (AAC), Opus and FLAC are encoded
 * on this device when the browser has the encoder. MP3 and OGG Vorbis (no freely licensed browser encoder), and anything
 * this browser cannot encode, go to the backend as a 32-bit float WAV so nothing is lost on the way. When neither can
 * make the format the result is a WAV, with a note saying why.
 */
export async function saveAudio(env: SaveEnv, pcm: Pcm, name: string, suffix = ''): Promise<Saved> {
  const p = encodeParams(env.opt);
  if (p.format === 'wav') return { blob: wavBlob(pcm, depthOf(env.opt)), filename: rename(name, suffix, 'wav'), format: 'wav', engine: 'device' };
  const local = await saveOnDevice(env, pcm, p);
  if (local) return { blob: local, filename: rename(name, suffix, extOf(p.format)), format: p.format, engine: 'device' };
  const upload = new File([wavBlob(pcm, 32)], 'audio.wav', { type: 'audio/wav' });
  try {
    const run = env.onProgress
      ? runJob(env.api, 'audio-convert', { file: upload }, p, { signal: env.signal, onProgress: env.onProgress })
      : jobWithToast(env, `Encoding ${labelOf(p.format)}`, 'audio-convert', { file: upload }, p);
    const { blob } = await run;
    return { blob, filename: rename(name, suffix, extOf(p.format)), format: p.format, engine: 'backend' };
  } catch (e) {
    if (isAbort(e) || !isOffline(e)) throw e;
    const why = audioFormatBlocker(p.format, await deviceCaps());
    return { blob: wavBlob(pcm, 16), filename: rename(name, suffix, 'wav'), format: 'wav', engine: 'device',
      note: `The Devvy backend is offline, so this was saved as 16-bit WAV instead of ${labelOf(p.format)}. ${why} Start the backend and run again to get ${labelOf(p.format)}.`.replace(/\s+/g, ' ') };
  }
}

/** A workbench result for processed audio: the player, any extra tabs, and a note when the format had to fall back. */
export async function audioResult(ctx: RunContext, pcm: Pcm, name: string, suffix = '', extra: { title: string; output: Output }[] = [], notes: string[] = []): Promise<Output> {
  const saved = await saveAudio(ctx, pcm, name, suffix);
  const media: Output = { kind: 'media', type: 'audio', blob: saved.blob, filename: saved.filename };
  const all = [...notes, ...(saved.note ? [saved.note] : [])];
  if (!extra.length && !all.length) return media;
  return { kind: 'multi', parts: [{ title: 'Audio', output: media }, ...extra,
    ...(all.length ? [{ title: 'Notes', output: { kind: 'kv' as const, rows: all.map((value, i) => ({ label: all.length > 1 ? `Note ${i + 1}` : 'Note', value })) } }] : [])] };
}
