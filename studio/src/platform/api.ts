/** Client for the Devvy backend (FastAPI). Client-side tools never need it. */
export const BACKEND_URL: string =
  (import.meta.env?.VITE_BACKEND_URL as string | undefined) ?? 'http://127.0.0.1:8001';

export class BackendDown extends Error {
  constructor() { super('Backend not connected. Start the Devvy backend to use this tool.'); }
}

export interface ApiClient {
  base: string;
  json<T = any>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T>;
  /** POST multipart form data and get a file back. */
  blob(path: string, form: FormData, signal?: AbortSignal): Promise<Blob>;
  form<T = any>(path: string, form: FormData, signal?: AbortSignal): Promise<T>;
  health(): Promise<boolean>;
}

async function call(path: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${BACKEND_URL}/api${path}`, init);
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new BackendDown();
  }
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try { const j = await res.clone().json(); if (j?.detail) detail = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch { /* not json */ }
    throw new Error(detail);
  }
  return res;
}

export const api: ApiClient = {
  base: BACKEND_URL,
  async json(method, path, body, signal) {
    const res = await call(path, {
      method, signal,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return res.json();
  },
  async blob(path, form, signal) { return (await call(path, { method: 'POST', body: form, signal })).blob(); },
  async form(path, form, signal) { return (await call(path, { method: 'POST', body: form, signal })).json(); },
  async health() {
    try { const r = await fetch(`${BACKEND_URL}/api/`, { signal: AbortSignal.timeout(2500) }); return r.ok; } catch { return false; }
  },
};
