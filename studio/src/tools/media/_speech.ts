/**
 * The app's side of speech to text (Auto captions, Auto clips): the add-ons that hold the speech engine and the
 * models (backend/studio/addons_routes.py), and the media jobs that use them (backend/studio/media_routes.py).
 * Everything runs in the Devvy engine on this computer; nothing goes to a cloud service.
 */
import type { ApiClient } from '~/platform/api';
import { runJob, type JobOptions, type JobStatus } from './_jobs';
import { ENGINE_ADDON, MODELS, type CaptionStyle, type ModelId, type Segment, type Transcript } from './_captions';

export interface Addon {
  name: string; title: string; version: string; licence: string; purpose: string; kind?: string;
  state: 'installed' | 'bundled' | 'not-installed' | 'downloading' | 'failed' | 'unavailable' | string;
  size: number | null; platform: string; done: number; total: number; error: string;
}
export const ready = (a: Addon | null | undefined) => !!a && (a.state === 'installed' || a.state === 'bundled');

export const getAddon = (api: ApiClient, name: string, signal?: AbortSignal) => api.json<Addon>('GET', `/studio/addons/${encodeURIComponent(name)}`, undefined, signal);
export const installAddon = (api: ApiClient, name: string) => api.json<Addon>('POST', `/studio/addons/${encodeURIComponent(name)}/install`);
/** Remove an add-on, or stop its download. */
export const removeAddon = (api: ApiClient, name: string) => api.json<Addon>('DELETE', `/studio/addons/${encodeURIComponent(name)}`);

export interface SpeechState { engine: Addon | null; models: Record<ModelId, Addon | null> }
/** The speech engine and every model, as the engine has them now. */
export async function speechState(api: ApiClient, signal?: AbortSignal): Promise<SpeechState> {
  const [engine, ...models] = await Promise.all([getAddon(api, ENGINE_ADDON, signal), ...MODELS.map((m) => getAddon(api, m.addon, signal))]);
  return { engine, models: Object.fromEntries(MODELS.map((m, i) => [m.id, models[i]])) as Record<ModelId, Addon | null> };
}

async function json<T>(blob: Blob): Promise<T> { return JSON.parse(await blob.text()) as T; }

export interface TranscribeResult extends Transcript { srt: string; vtt: string; text: string; cues: number }
export interface Source { file?: File; uploadId?: string }

export async function transcribe(api: ApiClient, src: Source, p: { model: ModelId; language: string; style?: CaptionStyle }, o: JobOptions = {}): Promise<TranscribeResult> {
  const { blob } = await runJob(api, 'transcribe', src, p, o);
  return json<TranscribeResult>(blob);
}

export interface Candidate {
  id: string; rank: number; start: number; end: number; duration: number; score: number; reasons: string[]; text: string;
  hook: string | null; keywords: string[]; words_per_second: number; parts: Record<string, number>;
}
export interface FindResult { transcript: Transcript; clips: Candidate[]; target: number }
export async function findClips(api: ApiClient, src: Source, p: { model: ModelId; language: string; target: number; count: number; keywords: string[]; transcript?: Transcript }, o: JobOptions = {}): Promise<FindResult> {
  const { blob } = await runJob(api, 'clips-find', src, p, o);
  return json<FindResult>(blob);
}

export type Aspect = '9:16' | '1:1' | '4:5' | '16:9' | 'source';
export interface ExportClip { start: number; end: number; aspect: Aspect; position: number; captions: boolean; style: CaptionStyle; segments: Segment[] }
/** Only the segments a clip touches go with it: a long transcript need not be sent for every clip. */
export const segmentsFor = (segments: Segment[], start: number, end: number) => segments.filter((s) => s.end > start && s.start < end);
export function exportClip(api: ApiClient, src: Source, c: ExportClip, o: JobOptions = {}): Promise<{ blob: Blob; status: JobStatus }> {
  return runJob(api, 'clip-export', src, { ...c, segments: c.captions ? segmentsFor(c.segments, c.start, c.end) : [] }, o);
}
export function burnCaptions(api: ApiClient, src: Source, p: { segments: Segment[]; style: CaptionStyle }, o: JobOptions = {}) {
  return runJob(api, 'captions-burn', src, p, o);
}

/** Store the file in the engine once, so transcribing, previews and exports do not send it again. */
export interface Upload { id: string; duration: number; has_video: boolean; has_audio: boolean; width?: number; height?: number; size: number }
export async function upload(api: ApiClient, file: File, signal?: AbortSignal): Promise<Upload> {
  const form = new FormData();
  form.append('file', file);
  return api.form<Upload>('/studio/media/uploads', form, signal);
}
export const forgetUpload = (api: ApiClient, id: string) => api.json('DELETE', `/studio/media/uploads/${id}`).catch(() => undefined);
