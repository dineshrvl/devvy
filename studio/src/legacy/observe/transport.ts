/**
 * HTTP for the screens that talk to a user's own endpoints (Kafka REST Proxy, Elasticsearch,
 * Vector, code runners). A browser may only read another origin when that server sends CORS
 * headers, which these services rarely do, so requests go through the local backend's proxy
 * (POST /api/studio/http/send) when it is running and straight from the browser otherwise.
 */
import { BACKEND_URL } from '@/lib/http';

export interface HttpReq {
  method?: string; url: string; headers?: Record<string, string>; body?: string;
  timeoutMs?: number; signal?: AbortSignal;
}
export interface HttpRes {
  status: number; headers: Record<string, string>; text: string;
  /** Which path carried the request. */
  via: 'backend' | 'browser'; ms: number;
  /** True when the local proxy cut the body short at its size limit, so `text` is incomplete. */
  truncated?: boolean;
}
/** The local proxy's limit on a response body. */
export const PROXY_BODY_LIMIT_MB = 25;
export const TRUNCATED_NOTE = `The response was larger than ${PROXY_BODY_LIMIT_MB} MB, so the local proxy cut it short and only the first ${PROXY_BODY_LIMIT_MB} MB were received.`;
export type ErrorKind = 'unreachable' | 'blocked' | 'timeout' | 'http' | 'config';

export class EndpointError extends Error {
  kind: ErrorKind; url: string; status?: number; via?: 'backend' | 'browser'; body?: string;
  constructor(kind: ErrorKind, message: string, url: string, extra: { status?: number; via?: 'backend' | 'browser'; body?: string } = {}) {
    super(message);
    this.name = 'EndpointError';
    this.kind = kind; this.url = url; Object.assign(this, extra);
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export interface Transport { fetch?: FetchLike; backendUrl?: string; /** 'auto' tries the backend proxy first. */ mode?: 'auto' | 'browser' | 'backend' }

/**
 * Authorization header from a connection's token field. Accepted forms:
 * "Bearer x", "Basic x", "ApiKey x" (sent as written), "user:password" (Basic), anything else (Bearer).
 */
export function authHeaders(token?: string | null): Record<string, string> {
  const t = (token ?? '').trim();
  if (!t) return {};
  if (/^(Bearer|Basic|ApiKey|Token)\s+\S/i.test(t)) return { Authorization: t };
  if (/^[^\s:]+:.+$/.test(t)) return { Authorization: `Basic ${b64(t)}` };
  return { Authorization: `Bearer ${t}` };
}
const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
};
const unb64 = (s: string) => {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};

/** Base URL without a trailing slash; adds http:// when the scheme is missing. */
export function baseUrl(url?: string): string {
  let u = (url ?? '').trim().replace(/\/+$/, '');
  if (u && !/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = `http://${u}`;
  return u;
}

export function crossOrigin(url: string): boolean {
  try { return new URL(url).origin !== globalThis.location?.origin; } catch { return false; }
}

async function viaBackend(req: HttpReq, f: FetchLike, backend: string): Promise<HttpRes | null> {
  const started = Date.now();
  let res: Response;
  try {
    res = await f(`${backend}/api/studio/http/send`, {
      method: 'POST', signal: req.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: req.method ?? 'GET', url: req.url, headers: req.headers ?? {}, body: req.body ?? null, timeout: Math.min(300, (req.timeoutMs ?? 30_000) / 1000) }),
    });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    return null; // backend not running
  }
  if (res.status === 404 || res.status === 405) return null; // an older backend without the proxy route
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); if (typeof j?.detail === 'string') detail = j.detail; } catch { /* not json */ }
    throw new EndpointError(res.status === 504 ? 'timeout' : res.status === 400 ? 'config' : 'unreachable', detail, req.url, { via: 'backend' });
  }
  const j = await res.json();
  const headers: Record<string, string> = {};
  for (const [k, v] of (j.headers ?? []) as [string, string][]) headers[k.toLowerCase()] = v;
  return { status: j.status, headers, text: j.body ? unb64(j.body) : '', via: 'backend', ms: Date.now() - started, ...(j.truncated ? { truncated: true } : {}) };
}

async function viaBrowser(req: HttpReq, f: FetchLike): Promise<HttpRes> {
  const started = Date.now();
  const timeout = AbortSignal.timeout(req.timeoutMs ?? 30_000);
  const signal = req.signal && typeof (AbortSignal as any).any === 'function' ? (AbortSignal as any).any([req.signal, timeout]) : (req.signal ?? timeout);
  try {
    const res = await f(req.url, { method: req.method ?? 'GET', headers: req.headers, body: req.body, signal });
    const headers: Record<string, string> = {};
    res.headers?.forEach?.((v, k) => { headers[k.toLowerCase()] = v; });
    return { status: res.status, headers, text: await res.text(), via: 'browser', ms: Date.now() - started };
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    if (e?.name === 'TimeoutError') throw new EndpointError('timeout', `No response within ${Math.round((req.timeoutMs ?? 30_000) / 1000)} seconds.`, req.url, { via: 'browser' });
    // A browser reports a refused connection and a missing CORS header the same way.
    throw new EndpointError(crossOrigin(req.url) ? 'blocked' : 'unreachable', e?.message ?? 'Request failed', req.url, { via: 'browser' });
  }
}

/** Send a request. Resolves for any HTTP status; rejects with EndpointError when no answer arrived. */
export async function send(req: HttpReq, t: Transport = {}): Promise<HttpRes> {
  const f = t.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  if (!/^https?:\/\//i.test(req.url)) throw new EndpointError('config', 'The endpoint URL must start with http:// or https://.', req.url);
  if ((t.mode ?? 'auto') !== 'browser') {
    const r = await viaBackend(req, f, t.backendUrl ?? String(BACKEND_URL));
    if (r) return r;
    if (t.mode === 'backend') throw new EndpointError('unreachable', 'The Devvy backend is not running.', req.url, { via: 'backend' });
  }
  return viaBrowser(req, f);
}

/** Send and parse JSON; an HTTP error status becomes an EndpointError carrying the server's message. */
export async function sendJson<T = any>(req: HttpReq, t: Transport = {}): Promise<{ data: T; res: HttpRes }> {
  const res = await send(req, t);
  let data: any = null;
  if (res.text) { try { data = JSON.parse(res.text); } catch { data = null; } }
  if (res.status < 200 || res.status >= 300) {
    const msg = data?.message ?? data?.error?.reason ?? data?.error?.root_cause?.[0]?.reason ?? (typeof data?.error === 'string' ? data.error : null)
      ?? data?.errors?.[0]?.message ?? data?.detail ?? res.text.slice(0, 300);
    throw new EndpointError('http', `HTTP ${res.status}${msg ? `: ${msg}` : ''}`, req.url, { status: res.status, via: res.via, body: res.text.slice(0, 2000) });
  }
  if (res.truncated) throw new EndpointError('http', `${TRUNCATED_NOTE} It cannot be read as JSON; ask for less (a smaller page or a narrower query).`, req.url, { status: res.status, via: res.via });
  if (data === null && res.text.trim()) throw new EndpointError('http', 'The endpoint answered, but not with JSON. Check that the URL points at the API and not at a web page.', req.url, { status: res.status, via: res.via, body: res.text.slice(0, 2000) });
  return { data: data as T, res };
}

/** Plain-language explanation of a failed call, for the "not connected" state. */
export function explain(e: unknown, service: string): { title: string; detail: string; steps: string[] } {
  const err = e as EndpointError;
  const url = err?.url ?? '';
  if (!(e instanceof EndpointError)) return { title: `${service} request failed`, detail: (e as Error)?.message ?? String(e), steps: [] };
  switch (err.kind) {
    case 'config': return { title: `${service} endpoint is not valid`, detail: err.message, steps: ['Correct the API URL in Connections.'] };
    case 'timeout': return { title: `${service} did not answer in time`, detail: `${url}\n${err.message}`, steps: ['Check that the service is running and reachable from this machine.', 'Check the host and port in the API URL.'] };
    case 'blocked': return {
      title: `The browser could not read ${service}`,
      detail: `${url}\n${err.message}`,
      steps: [
        'Either the service is not running at this address, or it answered without CORS headers. A page may only read another origin when that server allows it, and the browser does not say which of the two happened.',
        'Start the Devvy backend: requests then go through its local proxy and CORS no longer applies.',
        `Or allow this app's origin on the service (for example Access-Control-Allow-Origin: ${globalThis.location?.origin ?? 'the app origin'}).`,
      ],
    };
    case 'unreachable': return { title: `Could not connect to ${service}`, detail: `${url}\n${err.message}`, steps: ['Check that the service is running.', 'Check the host, port and scheme (http or https) of the API URL in Connections.'] };
    default: {
      const steps = err.status === 401 || err.status === 403 ? ['The endpoint refused the credentials. Check the token field of the connection ("user:password" for basic auth, "ApiKey ..." for an Elasticsearch API key, otherwise a bearer token).']
        : err.status === 404 ? ['The endpoint does not have this path. Check that the API URL is the root of the right service and API version.'] : [];
      return { title: `${service} answered with an error`, detail: `${url}\n${err.message}`, steps };
    }
  }
}
