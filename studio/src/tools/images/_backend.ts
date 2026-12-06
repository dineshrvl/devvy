/**
 * The backend's image routes (Pillow and rembg). Every call returns null when the backend is not reachable,
 * so callers can fall back to the on-device path instead of failing.
 */
import { backendUrl } from '~/platform/api';

export interface ImageInfo {
  format?: string; source_format?: string; width?: number; height?: number; source_width?: number; source_height?: number;
  frames?: number; source_frames?: number; animated?: boolean; quality?: number | null; fits_target?: boolean;
  lossless?: boolean; unchanged?: boolean; optimiser?: string | null;
  model?: string; model_downloaded_now?: boolean; subject_share?: number; load_ms?: number; ms?: number; durations_ms?: number[];
}
export interface ServerImage { blob: Blob; info: ImageInfo }
export interface ModelInfo { id: string; label: string; about: string; download_mb: number; downloaded: boolean; loaded: boolean; loading: boolean; downloaded_bytes?: number }

let downUntil = 0;
/** False for a few seconds after a failed call, so a batch does not wait on a dead connection for every file. */
export const backendMayBeUp = () => Date.now() >= downUntil;
/** Forget an earlier failure (used by Retry buttons). */
export const retryBackend = () => { downUntil = 0; };

export type FormValues = Record<string, string | number | boolean | Blob | undefined | null>;
export function toForm(file: Blob | null, values: FormValues, name = 'image'): FormData {
  const form = new FormData();
  if (file) form.append('file', file, (file as File).name || name);
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined || v === null) continue;
    if (v instanceof Blob) form.append(k, v, (v as File).name || k); else form.append(k, String(v));
  }
  return form;
}

async function call(path: string, init: RequestInit): Promise<Response | null> {
  if (!backendMayBeUp()) return null;
  let res: Response;
  try { res = await fetch(`${backendUrl()}/api/studio/image${path}`, init); }
  catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    downUntil = Date.now() + 8000;
    return null;
  }
  // An older backend without these routes counts as "not available", not as a failure of this image.
  if (res.status === 404 || res.status === 405) { downUntil = Date.now() + 60_000; return null; }
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); if (j?.detail) detail = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch { /* not json */ }
    throw new Error(detail);
  }
  return res;
}

async function image(path: string, form: FormData, signal?: AbortSignal): Promise<ServerImage | null> {
  const res = await call(path, { method: 'POST', body: form, signal });
  if (!res) return null;
  let info: ImageInfo = {};
  try { info = JSON.parse(res.headers.get('X-Image-Info') ?? '{}'); } catch { /* header missing */ }
  return { blob: await res.blob(), info };
}

/** Convert, resize or compress with Pillow. See the route for the accepted fields. */
export const serverEncode = (file: Blob, values: FormValues, signal?: AbortSignal) => image('/encode', toForm(file, values), signal);
/** Re-pack a JPEG (MozJPEG) or PNG (OxiPNG) without changing a pixel. */
export const serverOptimise = (file: Blob, values: FormValues = {}, signal?: AbortSignal) => image('/optimise', toForm(file, values), signal);
/** PNG copy of an image the browser cannot decode (TIFF, HEIC). */
export const serverDecode = (file: Blob, signal?: AbortSignal) => image('/decode', toForm(file, {}), signal);
/** ZIP of every frame as PNG plus frames.json. */
export const serverFrames = (file: Blob, background = 'transparent', signal?: AbortSignal) => image('/frames', toForm(file, { background }), signal);
export const serverRemoveBackground = (file: Blob, values: FormValues, signal?: AbortSignal) => image('/remove-background', toForm(file, values), signal);

export async function serverModels(signal?: AbortSignal): Promise<{ default: string; models: ModelInfo[] } | null> {
  const res = await call('/models', { signal });
  return res ? res.json() : null;
}
export async function serverEngine(signal?: AbortSignal): Promise<{ write: Record<string, boolean>; read: Record<string, boolean>; background_removal: boolean; heic_reader: string | null; lossless_optimise?: Record<string, boolean> } | null> {
  const res = await call('/engine', { signal });
  return res ? res.json() : null;
}

/** Shown wherever a result needed the backend and it was not there. */
export const NEEDS_BACKEND = 'Start the Devvy backend to use this';
