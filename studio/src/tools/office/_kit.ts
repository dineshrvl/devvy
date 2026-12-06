/** Helpers shared by the office screens: talking to the backend with a device fallback. */
import type { RunContext } from '~/core/types';
import type { ApiClient } from '~/platform/api';

let seen: { at: number; up: boolean } | null = null;
/** Whether the Devvy backend answers. Cached for 15 seconds. */
export async function backendUp(api: ApiClient): Promise<boolean> {
  if (seen && Date.now() - seen.at < 15_000) return seen.up;
  let up = false;
  try { up = await api.health(); } catch { up = false; }
  seen = { at: Date.now(), up };
  return up;
}
export const forgetBackend = () => { seen = null; };

export type Fields = Record<string, string | number | boolean | Blob | File | (Blob | File)[] | undefined | null>;
export function formOf(fields: Fields): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v == null) continue;
    if (Array.isArray(v)) v.forEach((f, i) => form.append(k, f, (f as File).name || `file${i}`));
    else if (v instanceof Blob) form.append(k, v, (v as File).name || k);
    else form.append(k, String(v));
  }
  return form;
}

/**
 * POST to a `/studio/office/...` route and get a file back.
 * Returns null when the backend is not running, so the caller can use its on-device path.
 * Real errors from the route (bad file, wrong password) are thrown.
 */
export async function officeBlob(ctx: Pick<RunContext, 'api' | 'signal'>, route: string, fields: Fields): Promise<Blob | null> {
  if (!(await backendUp(ctx.api))) return null;
  try { return await ctx.api.blob(`/studio/office${route}`, formOf(fields), ctx.signal); }
  catch (e) { if ((e as Error)?.name === 'AbortError') throw e; if (/Backend not connected/.test((e as Error).message)) { seen = null; return null; } throw e; }
}
/** As `officeBlob`, for routes that answer with JSON. */
export async function officeJson<T = any>(ctx: Pick<RunContext, 'api' | 'signal'>, route: string, fields: Fields): Promise<T | null> {
  if (!(await backendUp(ctx.api))) return null;
  try { return await ctx.api.form<T>(`/studio/office${route}`, formOf(fields), ctx.signal); }
  catch (e) { if ((e as Error)?.name === 'AbortError') throw e; if (/Backend not connected/.test((e as Error).message)) { seen = null; return null; } throw e; }
}
export const NEEDS_BACKEND = 'This needs the Devvy backend, which is not running. Start it and run again.';
