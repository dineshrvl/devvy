/** Client for the backend's media job API: start, follow progress, cancel, download. No UI in here. */
import { isMobileEdition } from '~/platform/surface';
import { BackendDown, type ApiClient } from '~/platform/api';

export const MEDIA = '/studio/media';

export interface JobStatus {
  id: string; op: string;
  state: 'uploading' | 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  /** 0..100, or null while the length of the work is not known. */
  percent: number | null;
  /** Seconds left, when it can be worked out. */
  eta: number | null;
  /** Encoding speed relative to playback (2 = twice real time). */
  speed: number | null;
  stage: string; elapsed: number; error: string;
  filename: string | null; media_type: string | null; size: number | null;
  extra: Record<string, any>;
}
export interface JobInput { file?: File; files?: File[]; uploadId?: string }
export interface JobResult { blob: Blob; status: JobStatus }
export interface JobOptions { signal?: AbortSignal; onProgress?: (s: JobStatus) => void }

export interface Capabilities {
  ffmpeg: boolean; ffprobe: boolean; version?: string; max_upload_mb: number;
  video_encoders: Record<string, boolean>; audio_formats: string[]; animation_formats: string[];
  filters: Record<string, boolean>;
}

/** How results are fetched. Swapped out in tests. */
export const transport = {
  async download(api: ApiClient, jobId: string, signal?: AbortSignal): Promise<Blob> {
    const res = await fetch(`${api.base}/api${MEDIA}/jobs/${jobId}/result`, { signal });
    if (!res.ok) {
      let detail = `${res.status} ${res.statusText}`;
      try { const j = await res.json(); if (typeof j?.detail === 'string') detail = j.detail; } catch { /* not json */ }
      throw new Error(detail);
    }
    return res.blob();
  },
  async image(api: ApiClient, path: string, signal?: AbortSignal): Promise<Blob> {
    const res = await fetch(`${api.base}/api${MEDIA}${path}`, { signal });
    if (!res.ok) throw new Error(`The backend could not make this picture (${res.status}).`);
    return res.blob();
  },
};

export const abortError = () => Object.assign(new Error('Cancelled'), { name: 'AbortError' });
export const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';
/** True when the backend could not be reached at all (as opposed to answering with an error). */
export const isOffline = (e: unknown) => e instanceof BackendDown || /Backend not connected/.test((e as Error)?.message ?? '');

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(abortError()); return; }
  const t = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  const stop = () => { clearTimeout(t); reject(abortError()); };
  signal?.addEventListener('abort', stop, { once: true });
});

const waiting = (stage: string): JobStatus => ({ id: '', op: '', state: 'uploading', percent: null, eta: null, speed: null, stage, elapsed: 0, error: '', filename: null, media_type: null, size: null, extra: {} });

/** Poll interval: quick at first so short jobs feel instant, slower once a job is clearly a long one. */
export const pollDelay = (polls: number) => (polls < 8 ? 120 : polls < 40 ? 250 : 500);

/**
 * Start a backend job, report its progress, and return the finished file.
 * Aborting the signal cancels the job on the backend (ffmpeg is killed) and rejects with an AbortError.
 */
export async function runJob(api: ApiClient, op: string, input: JobInput, params: Record<string, unknown>, o: JobOptions = {}): Promise<JobResult> {
  const form = new FormData();
  form.append('op', op);
  form.append('params', JSON.stringify(params));
  if (input.uploadId) form.append('upload_id', input.uploadId);
  else if (input.files) input.files.forEach((f) => form.append('files', f));
  else if (input.file) form.append('file', input.file);
  else throw new Error('There is no file to work on.');
  o.onProgress?.(waiting(input.uploadId ? 'Starting' : 'Uploading'));
  let st: JobStatus;
  try { st = await api.form<JobStatus>(`${MEDIA}/jobs`, form, o.signal); }
  catch (e) {
    // A backend started before this version was installed has no job routes.
    if (/^(404\b|Not Found$|Unknown operation\b)/.test((e as Error)?.message ?? '')) throw new Error('The Devvy backend that is running is older than this app and cannot run this job. Restart the backend, then try again.');
    throw e;
  }
  const path = `${MEDIA}/jobs/${st.id}`;
  const forget = () => { void api.json('DELETE', path).catch(() => { /* already gone */ }); };
  try {
    for (let polls = 0; st.state === 'queued' || st.state === 'running'; polls++) {
      o.onProgress?.(st);
      await sleep(pollDelay(polls), o.signal);
      st = await api.json<JobStatus>('GET', path, undefined, o.signal);
    }
    if (st.state === 'error') throw new Error(st.error || 'The job failed.');
    if (st.state === 'cancelled') throw abortError();
    o.onProgress?.({ ...st, stage: 'Downloading the result' });
    const blob = await transport.download(api, st.id, o.signal);
    return { blob: st.media_type && blob.type !== st.media_type ? new Blob([blob], { type: st.media_type }) : blob, status: st };
  } finally {
    forget();   // stops the job if it is still running, and frees the result on the backend once we have it
  }
}

let caps: Promise<Capabilities> | null = null;
/** What the backend's ffmpeg can do. Cached after the first successful answer. */
export function capabilities(api: ApiClient, signal?: AbortSignal): Promise<Capabilities> {
  if (isMobileEdition()) return Promise.reject(new Error('No engine on a phone'));
  if (!caps) {
    caps = api.json<Capabilities>('GET', `${MEDIA}/capabilities`, undefined, signal);
    caps.catch(() => { caps = null; });
  }
  return caps;
}
export const forgetCapabilities = () => { caps = null; };

/** "1:05" or "2 h 03 min" for a time left. */
export function etaText(sec: number | null | undefined): string {
  if (sec == null || !isFinite(sec) || sec < 0) return '';
  if (sec < 1) return 'almost done';
  if (sec < 60) return `${Math.ceil(sec)} s left`;
  if (sec < 3600) return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')} left`;
  return `${Math.floor(sec / 3600)} h ${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')} min left`;
}

/** One line describing a job, for a status line. */
export function progressLine(s: JobStatus): string {
  const parts = [s.stage || (s.state === 'queued' ? 'Waiting' : 'Working')];
  if (s.percent != null && s.state === 'running') parts.push(`${Math.floor(s.percent)}%`);
  const eta = s.state === 'running' ? etaText(s.eta) : '';
  if (eta) parts.push(eta);
  if (s.speed && s.state === 'running') parts.push(`${s.speed}x`);
  return parts.join(' · ');
}
