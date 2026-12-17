/** REST API Tester: sending. Through the Devvy backend (no CORS limits) or straight from the browser. */
import { backendBase } from '@/lib/http';
import { getHeader, type Built, type ResponseData } from './rest-model';
import { sendPrepared, signAwsV4 } from './rest-send-core';
import { HOSTED_REFUSAL } from '~/core/locality';
import { HOSTED } from '~/platform/hosted';
import { localEngineActive } from '~/platform/localEngine';

/**
 * The backend did not send the request. `refused`: it answered but has no request proxy here (404/405), which is
 * what Devvy's public web server always answers (backend/public_guard.py never serves it); otherwise it was not reached.
 */
export class ProxyUnavailable extends Error {
  constructor(readonly refused = false) { super(refused ? 'The backend does not send requests here.' : 'The Devvy backend is not running.'); }
}

/** True on the web app when it is not connected to Devvy on this computer: its server never relays requests. */
const webServerOnly = () => HOSTED && !localEngineActive();

/** Why a request needs the backend's proxy and could not have it, in words. */
export function proxyRefusal(refused: boolean): string {
  if (refused && webServerOnly()) return `${HOSTED_REFUSAL} Set the engine to Browser in the Settings tab to send it from this page instead.`;
  if (refused) return `The Devvy backend at ${backendBase()} has no request proxy (it answered 404). Restart or update it, or set the engine to Browser in the Settings tab.`;
  return `The Devvy backend is not running at ${backendBase()}. Start it, or set the engine to Browser in the Settings tab.`;
}
export interface SendOptions { timeout: number; follow: boolean; verifyTls: boolean; signal?: AbortSignal; /** Cookie jar id (one per environment); backend only. */ cookieJar?: string; sendCookies?: boolean; http2?: boolean }

export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const blobBytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

/** The JSON the backend proxy route (POST /api/studio/http/send) takes. */
export async function proxyPayload(b: Built, o: SendOptions): Promise<Record<string, unknown>> {
  const payload: Record<string, unknown> = {
    method: b.method, url: b.url, headers: Object.fromEntries(b.headers), body: b.body ?? null,
    timeout: o.timeout, follow_redirects: o.follow, verify_tls: o.verifyTls,
  };
  if (o.cookieJar) { payload.cookie_jar = o.cookieJar; payload.send_cookies = o.sendCookies !== false; payload.store_cookies = o.sendCookies !== false; }
  if (o.http2) payload.http2 = true;
  if (b.bytes) { payload.body = toBase64(await blobBytes(b.bytes)); payload.body_base64 = true; }
  if (b.multipart) {
    payload.body = null;
    payload.multipart = await Promise.all(b.multipart.map(async (p) => (p.file
      ? { name: p.name, filename: p.filename, content_type: p.contentType, data_base64: toBase64(await blobBytes(p.file)) }
      : { name: p.name, value: p.value ?? '' })));
  }
  return payload;
}

/** Why engine Automatic sent a request from the browser. */
export function browserFallbackNote(fallback?: 'offline' | 'refused'): string {
  if (fallback === 'refused' && webServerOnly()) return 'Sent from the browser: the request proxy runs only in the desktop app or with Devvy on your computer, and Devvy\'s web server does not relay requests.';
  if (fallback === 'refused') return 'Sent from the browser because this Devvy backend has no request proxy (restart or update it).';
  return 'Sent from the browser because the Devvy backend is not running.';
}

export async function sendViaProxy(b: Built, o: SendOptions): Promise<ResponseData> {
  let res: Response;
  try {
    res = await fetch(`${backendBase()}/api/studio/http/send`, { method: 'POST', signal: o.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(await proxyPayload(b, o)) });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ProxyUnavailable(false);
  }
  if (res.status === 404 || res.status === 405) throw new ProxyUnavailable(true);
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); if (j?.detail) detail = typeof j.detail === 'string' ? j.detail : j.detail.map?.((d: any) => d.msg).join('; ') ?? JSON.stringify(j.detail); } catch { /* not json */ }
    throw new Error(detail.replace('in Settings', 'in the Settings tab'));
  }
  const j = await res.json();
  return {
    status: j.status, statusText: j.status_text ?? '', headers: j.headers ?? [], body: fromBase64(j.body ?? ''), elapsed: j.elapsed_ms, size: j.size,
    via: 'proxy', url: j.url ?? b.url, truncated: j.truncated, redirects: j.redirects, httpVersion: j.http_version, remote: j.remote_address,
    timing: j.timing, chain: j.chain, tls: j.tls, sent: j.request ? { method: j.request.method, url: j.request.url, headers: j.request.headers } : undefined,
    cookies: j.cookie_jar !== undefined || j.cookies_sent ? { jar: j.cookie_jar ?? null, sent: j.cookies_sent ?? [], stored: j.cookies_stored ?? [], rejected: j.cookies_rejected ?? [] } : undefined,
    notes: Array.isArray(j.notes) ? j.notes : undefined,
  };
}

export const CORS_HELP = 'The browser could not complete this request. Either the server cannot be reached, or it does not allow requests from web pages (CORS). Start the Devvy backend to send requests without that limit.';

export async function sendViaBrowser(b: Built, o: SendOptions): Promise<ResponseData> {
  const timer = AbortSignal.timeout(o.timeout * 1000);
  const signal = o.signal ? AbortSignal.any([o.signal, timer]) : timer;
  let body: BodyInit | undefined = b.body;
  if (b.bytes) body = b.bytes;
  if (b.multipart) {
    const fd = new FormData();
    for (const p of b.multipart) { if (p.file) fd.append(p.name, p.file, p.filename); else fd.append(p.name, p.value ?? ''); }
    body = fd;
  }
  const t0 = performance.now();
  let res: Response;
  try { res = await fetch(b.url, { method: b.method, headers: b.headers, body, signal, redirect: o.follow ? 'follow' : 'manual', credentials: 'omit', cache: 'no-store' }); }
  catch (e) {
    const n = (e as Error)?.name;
    if (n === 'AbortError') throw e;
    if (n === 'TimeoutError') throw new Error(`No response within ${o.timeout} seconds.`);
    throw new Error(CORS_HELP);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const elapsed = performance.now() - t0;
  if (res.type === 'opaqueredirect') return { status: 0, statusText: 'Redirect (browsers hide the details; turn on Follow redirects)', headers: [], body: bytes, elapsed, size: 0, via: 'browser', url: b.url };
  return { status: res.status, statusText: res.statusText, headers: [...res.headers.entries()], body: bytes, elapsed, size: bytes.length, via: 'browser', url: res.url || b.url };
}

/** Send with the chosen engine. 'auto' uses the backend and falls back to the browser when it is not running. */
export function send(b: Built, engine: 'auto' | 'proxy' | 'browser', o: SendOptions): Promise<ResponseData> {
  return sendPrepared(b, async (signed) => {
    if (engine === 'browser') return sendViaBrowser(signed, o);
    try { return await sendViaProxy(signed, o); }
    catch (e) {
      if (!(e instanceof ProxyUnavailable)) throw e;
      if (engine === 'proxy') throw new Error(proxyRefusal(e.refused));
      return { ...(await sendViaBrowser(signed, o)), fallback: e.refused ? 'refused' : 'offline' };
    }
  });
}

const te = new TextEncoder();

/* ---------------------------------------- OAuth 2.0 client credentials ---------------------------------------- */

export interface TokenResult { accessToken: string; tokenType: string; expiresIn?: number; scope?: string }
/** The token request for the client-credentials grant (RFC 6749 section 4.4). */
export function tokenRequest(o: { tokenUrl: string; clientId: string; clientSecret: string; scope: string; clientAuth: 'body' | 'basic' }): Built {
  if (!o.tokenUrl.trim()) throw new Error('Enter the token URL.');
  if (!o.clientId.trim()) throw new Error('Enter the client ID.');
  const form = new URLSearchParams({ grant_type: 'client_credentials' });
  if (o.scope.trim()) form.set('scope', o.scope.trim());
  const headers: [string, string][] = [['Content-Type', 'application/x-www-form-urlencoded'], ['Accept', 'application/json']];
  if (o.clientAuth === 'basic') headers.push(['Authorization', `Basic ${toBase64(te.encode(`${encodeURIComponent(o.clientId)}:${encodeURIComponent(o.clientSecret)}`))}`]);
  else { form.set('client_id', o.clientId); form.set('client_secret', o.clientSecret); }
  return { method: 'POST', url: o.tokenUrl.trim(), headers, body: form.toString(), missing: [] };
}
export function readTokenResponse(res: ResponseData): TokenResult {
  const text = new TextDecoder().decode(res.body);
  let j: any;
  try { j = JSON.parse(text); } catch { throw new Error(`The token endpoint answered ${res.status} with a body that is not JSON.`); }
  if (res.status >= 400 || j.error) throw new Error(`Token request failed: ${j.error_description || j.error || `${res.status} ${res.statusText}`}`);
  if (!j.access_token) throw new Error('The token endpoint did not return an access_token.');
  return { accessToken: String(j.access_token), tokenType: j.token_type ?? 'Bearer', expiresIn: typeof j.expires_in === 'number' ? j.expires_in : undefined, scope: j.scope };
}
export { getHeader, signAwsV4 };
