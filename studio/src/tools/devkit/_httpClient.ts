import { resolveTemplate, type Variable } from '~/core/variables';
import { backendUrl } from '~/platform/api';
import { fromBase64, toBase64 } from './_random';
import { getHeader, type HttpRequest } from './_http';

export interface Pair { on: boolean; key: string; value: string }
/** A multipart row. A file row keeps the name for display; the bytes live in memory only (see `putFile`). */
export interface FormPart extends Pair { type?: 'text' | 'file'; fileId?: string; fileName?: string; contentType?: string }
export type BodyType = 'none' | 'json' | 'text' | 'form' | 'xml' | 'multipart' | 'graphql' | 'binary';
export type AuthType = 'none' | 'bearer' | 'basic' | 'apikey' | 'oauth2';
export interface ExtractRule { on: boolean; name: string; from: 'json' | 'header' | 'cookie' | 'regex' | 'status'; expr: string }
export interface ClientState {
  method: string; url: string; params: Pair[]; headers: Pair[]; bodyType: BodyType; body: string; form: Pair[];
  auth: AuthType; token: string; user: string; pass: string; keyName: string; keyValue: string;
  timeout: number; follow: boolean;
  /** Content-Type for the raw text body. */
  rawType?: string;
  multipart?: FormPart[];
  gqlQuery?: string; gqlVars?: string; gqlOp?: string;
  binId?: string; binName?: string; binType?: string;
  keyIn?: 'header' | 'query';
  tokenUrl?: string; clientId?: string; clientSecret?: string; scope?: string; audience?: string; clientAuth?: 'basic' | 'body';
  oaToken?: string; oaExpires?: number;
  verifyTls?: boolean; maxRedirects?: number;
  extract?: ExtractRule[];
}
export const emptyPair = (): Pair => ({ on: true, key: '', value: '' });
export const emptyPart = (): FormPart => ({ on: true, key: '', value: '', type: 'text' });
export const emptyRule = (): ExtractRule => ({ on: true, name: '', from: 'json', expr: '' });
export const DEFAULT_STATE: ClientState = {
  method: 'GET', url: 'https://httpbin.org/get', params: [emptyPair()], headers: [{ on: true, key: 'Accept', value: 'application/json' }, emptyPair()],
  bodyType: 'json', body: '{\n  "name": "Ada Lovelace"\n}', form: [emptyPair()], auth: 'none', token: '', user: '', pass: '', keyName: 'X-API-Key', keyValue: '', timeout: 30, follow: true,
  rawType: 'text/plain', multipart: [emptyPart()], gqlQuery: 'query ($id: ID!) {\n  user(id: $id) {\n    id\n    name\n  }\n}', gqlVars: '{\n  "id": "1"\n}', gqlOp: '',
  binId: '', binName: '', binType: '', keyIn: 'header',
  tokenUrl: '', clientId: '', clientSecret: '', scope: '', audience: '', clientAuth: 'basic', oaToken: '', oaExpires: 0,
  verifyTls: true, maxRedirects: 20, extract: [emptyRule()],
};
const BODY_TYPES: Record<BodyType, string> = { none: '', json: 'application/json', text: 'text/plain', form: 'application/x-www-form-urlencoded', xml: 'application/xml', multipart: '', graphql: 'application/json', binary: 'application/octet-stream' };
export const BODY_LABELS: Record<BodyType, string> = { none: 'None', json: 'JSON', form: 'Form (URL encoded)', multipart: 'Form data (multipart, files)', text: 'Raw text', xml: 'XML', graphql: 'GraphQL', binary: 'Binary file' };
export const RAW_TYPES = ['text/plain', 'text/html', 'text/csv', 'application/javascript', 'application/yaml', 'application/x-ndjson', 'application/json', 'application/xml'];
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

/* Files cannot go into localStorage, so chosen files are held here for the life of the page. */
const FILES = new Map<string, File>();
let fileSeq = 0;
export function putFile(f: File): string { const id = `f${Date.now().toString(36)}${(fileSeq++).toString(36)}`; FILES.set(id, f); return id; }
export const getFile = (id?: string): File | undefined => (id ? FILES.get(id) : undefined);

export interface BuiltPart { name: string; value?: string; file?: File; contentType?: string }
export interface Built {
  method: string; url: string; headers: [string, string][]; body?: string; missing: string[];
  /** A file sent as the whole body. */
  file?: File;
  /** multipart/form-data parts; the sender writes the boundary and the Content-Type header. */
  parts?: BuiltPart[];
}
/** Turn the editor state into a request, with {{variables}} filled in. Throws a plain message for bad input. */
export function buildRequest(s: ClientState, vars: Variable[]): Built {
  const missing = new Set<string>();
  const r = (t: string | undefined) => { const x = resolveTemplate(t ?? '', vars); x.missing.forEach((m) => missing.add(m)); return x.text; };
  let url = r(s.url).trim();
  if (!url) throw new Error('Enter a URL.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `${/^(localhost|127\.|\[::1\]|0\.0\.0\.0|192\.168\.|10\.)/.test(url) ? 'http' : 'https'}://${url}`;
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error(`"${url}" is not a valid URL.`); }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('Only http and https URLs can be requested.');
  for (const p of s.params) if (p.on && p.key.trim()) parsed.searchParams.append(r(p.key).trim(), r(p.value));
  let headers: [string, string][] = [];
  for (const h of s.headers) {
    if (!h.on || !h.key.trim()) continue;
    const k = r(h.key).trim();
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(k)) throw new Error(`"${k}" is not a valid header name.`);
    headers.push([k, r(h.value).trim()]);
  }
  const has = (n: string) => getHeader(headers, n) !== undefined;
  if (s.auth === 'bearer' && s.token.trim() && !has('Authorization')) headers.push(['Authorization', `Bearer ${r(s.token).trim()}`]);
  if (s.auth === 'basic' && !has('Authorization')) headers.push(['Authorization', `Basic ${toBase64(new TextEncoder().encode(`${r(s.user)}:${r(s.pass)}`))}`]);
  if (s.auth === 'apikey' && s.keyName.trim()) {
    if (s.keyIn === 'query') parsed.searchParams.append(r(s.keyName).trim(), r(s.keyValue));
    else headers.push([r(s.keyName).trim(), r(s.keyValue)]);
  }
  if (s.auth === 'oauth2' && s.oaToken && !has('Authorization')) headers.push(['Authorization', `Bearer ${s.oaToken}`]);
  const method = s.method.toUpperCase();
  const out: Built = { method, url: '', headers, missing: [] };
  if (!['GET', 'HEAD'].includes(method) && s.bodyType !== 'none') {
    if (s.bodyType === 'multipart') {
      out.parts = [];
      for (const p of s.multipart ?? []) {
        if (!p.on || !p.key.trim()) continue;
        const name = r(p.key).trim();
        if (p.type === 'file') {
          const file = getFile(p.fileId);
          if (!file) throw new Error(`Choose the file for "${name}"${p.fileName ? ` again (${p.fileName}); files are not kept between sessions` : ''}.`);
          out.parts.push({ name, file, contentType: p.contentType?.trim() || file.type || undefined });
        } else out.parts.push({ name, value: r(p.value), contentType: p.contentType?.trim() || undefined });
      }
      // The boundary is written by whoever sends the request.
      headers = out.headers = headers.filter(([k]) => k.toLowerCase() !== 'content-type');
    } else if (s.bodyType === 'binary') {
      const file = getFile(s.binId);
      if (!file) throw new Error(s.binName ? `Choose the file again (${s.binName}); files are not kept between sessions.` : 'Choose a file to send as the body.');
      out.file = file;
      if (!has('Content-Type')) headers.push(['Content-Type', s.binType?.trim() || file.type || BODY_TYPES.binary]);
    } else if (s.bodyType === 'graphql') {
      const q = r(s.gqlQuery);
      if (!q.trim()) throw new Error('Write a GraphQL query.');
      let variables: unknown;
      const v = r(s.gqlVars).trim();
      if (v) { try { variables = JSON.parse(v); } catch (e) { throw new Error(`GraphQL variables are not valid JSON: ${(e as Error).message}`); } }
      if (variables !== undefined && (variables === null || typeof variables !== 'object' || Array.isArray(variables))) throw new Error('GraphQL variables must be a JSON object.');
      const op = r(s.gqlOp).trim();
      out.body = JSON.stringify({ query: q, ...(variables !== undefined ? { variables } : {}), ...(op ? { operationName: op } : {}) });
      if (!has('Content-Type')) headers.push(['Content-Type', BODY_TYPES.graphql]);
    } else {
      out.body = s.bodyType === 'form' ? s.form.filter((p) => p.on && p.key.trim()).map((p) => `${encodeURIComponent(r(p.key).trim())}=${encodeURIComponent(r(p.value))}`).join('&') : r(s.body);
      if (!has('Content-Type')) headers.push(['Content-Type', s.bodyType === 'text' ? s.rawType?.trim() || BODY_TYPES.text : BODY_TYPES[s.bodyType]]);
    }
  }
  out.url = parsed.toString();
  out.missing = [...missing];
  return out;
}
/** The request as the code generators want it. Files are referred to by name. */
export const asHttpRequest = (b: Built, o: { follow?: boolean; insecure?: boolean } = {}): HttpRequest => ({
  method: b.method, url: b.url, headers: b.headers, body: b.body,
  ...(b.parts ? { form: b.parts.map((p): [string, string] => [p.name, p.file ? `@${p.file.name}${p.contentType ? `;type=${p.contentType}` : ''}` : p.value ?? '']) } : {}),
  ...(b.file ? { bodyFile: b.file.name } : {}),
  ...(o.follow !== undefined ? { followRedirects: o.follow } : {}), ...(o.insecure ? { insecure: true } : {}),
});

export interface Timing { dns?: number | null; connect?: number | null; tls?: number | null; send?: number | null; wait?: number | null; download?: number | null; total: number; connections?: number }
export interface Hop { status: number; statusText: string; url: string; location: string; elapsed?: number | null }
export interface TlsInfo { version?: string; cipher?: string; alpn?: string | null; subject?: string; issuer?: string; valid_from?: string; valid_to?: string; alt_names?: string[] }
export interface ClientResponse {
  status: number; statusText: string; headers: [string, string][]; body: Uint8Array; elapsed: number; size: number; via: 'proxy' | 'browser'; url: string; truncated?: boolean; redirects?: number;
  httpVersion?: string; timing?: Timing; chain?: Hop[]; tls?: TlsInfo | null; tlsVerified?: boolean | null; remote?: string | null; wireSize?: number;
  sent?: { method: string; url: string; headers: [string, string][]; bodySize: number };
}
export class ProxyUnavailable extends Error {}
export interface SendOptions { timeout: number; follow: boolean; signal?: AbortSignal; verifyTls?: boolean; maxRedirects?: number }

async function fileBase64(f: Blob): Promise<string> { return toBase64(new Uint8Array(await f.arrayBuffer())); }
/** The JSON the backend proxy takes for this request. */
export async function proxyPayload(b: Built, o: SendOptions): Promise<Record<string, unknown>> {
  const p: Record<string, unknown> = { method: b.method, url: b.url, headers: Object.fromEntries(b.headers), body: b.body ?? null, timeout: o.timeout, follow_redirects: o.follow };
  if (o.verifyTls === false) p.verify_tls = false;
  if (o.maxRedirects !== undefined && o.maxRedirects !== 20) p.max_redirects = o.maxRedirects;
  if (b.file) { p.body = await fileBase64(b.file); p.body_base64 = true; }
  if (b.parts) {
    p.body = null;
    p.multipart = await Promise.all(b.parts.map(async (x) => (x.file
      ? { name: x.name, filename: x.file.name, content_type: x.contentType || x.file.type || 'application/octet-stream', data_base64: await fileBase64(x.file) }
      : { name: x.name, value: x.value ?? '', ...(x.contentType ? { content_type: x.contentType } : {}) })));
  }
  return p;
}

/** Send through the Devvy backend, which is not bound by browser CORS rules. */
export async function sendViaProxy(b: Built, o: SendOptions): Promise<ClientResponse> {
  let res: Response;
  const payload = JSON.stringify(await proxyPayload(b, o));
  try {
    res = await fetch(`${backendUrl()}/api/studio/http/send`, { method: 'POST', signal: o.signal, headers: { 'Content-Type': 'application/json' }, body: payload });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ProxyUnavailable();
  }
  if (res.status === 404 || res.status === 405) throw new ProxyUnavailable();
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); if (j?.detail) detail = typeof j.detail === 'string' ? j.detail : j.detail.map?.((d: any) => d.msg).join('; ') ?? JSON.stringify(j.detail); } catch { /* not json */ }
    throw new Error(detail);
  }
  const j = await res.json();
  const t = j.timing;
  return { status: j.status, statusText: j.status_text ?? '', headers: j.headers ?? [], body: fromBase64(j.body ?? ''), elapsed: j.elapsed_ms, size: j.size, via: 'proxy', url: j.url ?? b.url, truncated: j.truncated, redirects: j.redirects,
    httpVersion: j.http_version, remote: j.remote_address, tls: j.tls, tlsVerified: j.tls_verified, wireSize: j.wire_size,
    timing: t ? { dns: t.dns_ms, connect: t.connect_ms, tls: t.tls_ms, send: t.send_ms, wait: t.wait_ms, download: t.download_ms, total: t.total_ms, connections: t.connections } : undefined,
    chain: Array.isArray(j.chain) ? j.chain.map((h: any): Hop => ({ status: h.status, statusText: h.status_text ?? '', url: h.url, location: h.location ?? '', elapsed: h.elapsed_ms })) : undefined,
    sent: j.request ? { method: j.request.method, url: j.request.url, headers: j.request.headers ?? [], bodySize: j.request.body_size ?? 0 } : undefined };
}

/** Send straight from the browser. CORS rules apply and some headers cannot be set or read. */
export async function sendViaBrowser(b: Built, o: SendOptions): Promise<ClientResponse> {
  const timer = AbortSignal.timeout(o.timeout * 1000);
  const signal = o.signal ? AbortSignal.any([o.signal, timer]) : timer;
  let body: BodyInit | undefined = b.body;
  if (b.file) body = b.file;
  if (b.parts) { const fd = new FormData(); for (const p of b.parts) { if (p.file) fd.append(p.name, p.file, p.file.name); else fd.append(p.name, p.value ?? ''); } body = fd; }
  const t0 = performance.now();
  let res: Response;
  try { res = await fetch(b.url, { method: b.method, headers: b.headers, body, signal, redirect: o.follow ? 'follow' : 'manual', credentials: 'omit', cache: 'no-store' }); }
  catch (e) {
    const n = (e as Error)?.name;
    if (n === 'AbortError') throw e;
    if (n === 'TimeoutError') throw new Error(`No response within ${o.timeout} seconds.`);
    throw new Error('The browser could not complete this request. Either the server cannot be reached, or it does not allow requests from web pages (CORS). Start the Devvy backend to send requests without that limit.');
  }
  const t1 = performance.now();
  const bytes = new Uint8Array(await res.arrayBuffer());
  const t2 = performance.now();
  const timing: Timing = { wait: t1 - t0, download: t2 - t1, total: t2 - t0 };
  if (res.type === 'opaqueredirect') return { status: 0, statusText: 'Redirect (details are hidden from browsers; turn on Follow redirects)', headers: [], body: bytes, elapsed: t2 - t0, size: 0, via: 'browser', url: b.url, timing };
  return { status: res.status, statusText: res.statusText, headers: [...res.headers.entries()], body: bytes, elapsed: t2 - t0, size: bytes.length, via: 'browser', url: res.url || b.url, timing,
    sent: { method: b.method, url: b.url, headers: b.headers, bodySize: b.body !== undefined ? new TextEncoder().encode(b.body).length : b.file?.size ?? 0 } };
}

export type BodyKind = 'json' | 'xml' | 'html' | 'text' | 'image' | 'binary' | 'empty';
export function bodyKind(contentType: string, body: Uint8Array): BodyKind {
  if (!body.length) return 'empty';
  const t = contentType.toLowerCase().split(';')[0].trim();
  if (/json/.test(t)) return 'json';
  if (t.startsWith('image/') && !/svg/.test(t)) return 'image';
  if (/html/.test(t)) return 'html';
  if (/xml|svg/.test(t)) return 'xml';
  if (t.startsWith('text/') || /javascript|ecmascript|x-www-form-urlencoded|yaml|csv|graphql/.test(t)) return 'text';
  if (!t || t === 'application/octet-stream') {
    // Sniff: valid UTF-8 without control bytes reads as text.
    const head = body.subarray(0, 2048);
    if (head.some((x) => x === 0)) return 'binary';
    try { const s = new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, head.length - 3 > 0 ? head.length - 3 : head.length)); return /^\s*[[{]/.test(s) ? 'json' : /^\s*</.test(s) ? 'xml' : 'text'; } catch { return 'binary'; }
  }
  return 'binary';
}
export function charsetOf(contentType: string): string { return contentType.match(/charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8'; }
export function decodeBody(body: Uint8Array, contentType: string): string {
  try { return new TextDecoder(charsetOf(contentType)).decode(body); } catch { return new TextDecoder().decode(body); }
}
/** Pretty-print JSON; anything that does not parse is returned unchanged. */
export function prettyJson(s: string): string { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } }
export const statusTone = (s: number) => (s >= 200 && s < 300 ? 'ok' : s >= 300 && s < 400 ? 'info' : s >= 400 && s < 500 ? 'warn' : 'danger');
export const fmtMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);
export const EXT_FOR: Record<BodyKind, string> = { json: 'json', xml: 'xml', html: 'html', text: 'txt', image: 'bin', binary: 'bin', empty: 'txt' };

/** Offset, hex and text columns for the first `limit` bytes. */
export function hexDump(b: Uint8Array, limit = 4096): string {
  const lines: string[] = [];
  const n = Math.min(b.length, limit);
  for (let i = 0; i < n; i += 16) {
    const row = b.subarray(i, Math.min(i + 16, n));
    const hex = Array.from(row, (x) => x.toString(16).padStart(2, '0'));
    lines.push(`${i.toString(16).padStart(8, '0')}  ${hex.slice(0, 8).join(' ').padEnd(23)}  ${hex.slice(8).join(' ').padEnd(23)}  |${Array.from(row, (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('')}|`);
  }
  if (b.length > n) lines.push(`... ${(b.length - n).toLocaleString()} more bytes`);
  return lines.join('\n');
}

/* ---------- cookies ---------- */
export interface Cookie { name: string; value: string; domain: string; path: string; expires: string; maxAge: string; secure: boolean; httpOnly: boolean; sameSite: string }
/** Read the Set-Cookie headers of a response. */
export function parseSetCookies(headers: [string, string][]): Cookie[] {
  const out: Cookie[] = [];
  for (const [k, v] of headers) {
    if (k.toLowerCase() !== 'set-cookie') continue;
    const [first, ...attrs] = v.split(';');
    const eq = first.indexOf('=');
    if (eq < 1) continue;
    const c: Cookie = { name: first.slice(0, eq).trim(), value: first.slice(eq + 1).trim(), domain: '', path: '', expires: '', maxAge: '', secure: false, httpOnly: false, sameSite: '' };
    for (const a of attrs) {
      const i = a.indexOf('='), n = (i < 0 ? a : a.slice(0, i)).trim().toLowerCase(), val = i < 0 ? '' : a.slice(i + 1).trim();
      if (n === 'domain') c.domain = val; else if (n === 'path') c.path = val; else if (n === 'expires') c.expires = val; else if (n === 'max-age') c.maxAge = val;
      else if (n === 'secure') c.secure = true; else if (n === 'httponly') c.httpOnly = true; else if (n === 'samesite') c.sameSite = val;
    }
    out.push(c);
  }
  return out;
}

/* ---------- extraction into variables ---------- */
/** Evaluate a JSONPath (a plain dotted path such as data.token also works). Returns every match. */
export async function jsonPath(value: unknown, expr: string): Promise<unknown[]> {
  const e = expr.trim();
  if (!e) return [];
  const path = e.startsWith('$') ? e : e.startsWith('[') ? `$${e}` : `$.${e}`;
  const { JSONPath } = await import('jsonpath-plus');
  return JSONPath({ path, json: value as any, wrap: true, eval: false }) as unknown[];
}
const asText = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
/** The value a rule takes from a response, or undefined when it matches nothing. Throws for a bad expression. */
export async function extractValue(rule: ExtractRule, res: Pick<ClientResponse, 'status' | 'headers'>, bodyText: string): Promise<string | undefined> {
  const expr = rule.expr.trim();
  switch (rule.from) {
    case 'status': return String(res.status);
    case 'header': return expr ? getHeader(res.headers, expr) : undefined;
    case 'cookie': return parseSetCookies(res.headers).find((c) => c.name === expr)?.value;
    case 'regex': {
      if (!expr) return undefined;
      let re: RegExp;
      try { re = new RegExp(expr, 's'); } catch (e) { throw new Error(`"${expr}" is not a valid regular expression: ${(e as Error).message}`); }
      const m = re.exec(bodyText);
      return m ? m[1] ?? m[0] : undefined;
    }
    default: {
      if (!expr) return undefined;
      let json: unknown;
      try { json = JSON.parse(bodyText); } catch { throw new Error('The response body is not JSON, so a JSON path cannot be read from it.'); }
      const hits = await jsonPath(json, expr);
      return hits.length ? asText(hits[0]) : undefined;
    }
  }
}
export interface Extraction { name: string; value?: string; error?: string }
export async function runExtraction(rules: ExtractRule[] | undefined, res: Pick<ClientResponse, 'status' | 'headers'>, bodyText: string): Promise<Extraction[]> {
  const out: Extraction[] = [];
  for (const r of rules ?? []) {
    const name = r.name.trim();
    if (!r.on || !name) continue;
    if (!/^[A-Za-z_][\w.-]*$/.test(name)) { out.push({ name, error: 'Variable names start with a letter or _ and use letters, digits, _ . -' }); continue; }
    try { const value = await extractValue(r, res, bodyText); out.push(value === undefined ? { name, error: 'Nothing matched' } : { name, value }); }
    catch (e) { out.push({ name, error: (e as Error).message }); }
  }
  return out;
}
/** Set or add variables, keeping the order and the secret flag of existing ones. */
export function upsertVars(vars: Variable[], found: Extraction[]): Variable[] {
  const next = vars.map((v) => ({ ...v }));
  for (const f of found) {
    if (f.value === undefined) continue;
    const hit = next.find((v) => v.key === f.name);
    if (hit) hit.value = f.value; else next.push({ key: f.name, value: f.value });
  }
  return next;
}

/* ---------- OAuth 2 client credentials ---------- */
/** The token request for the client-credentials grant (RFC 6749 section 4.4). */
export function oauthTokenRequest(s: ClientState, vars: Variable[]): Built {
  const missing = new Set<string>();
  const r = (t: string | undefined) => { const x = resolveTemplate(t ?? '', vars); x.missing.forEach((m) => missing.add(m)); return x.text.trim(); };
  const url = r(s.tokenUrl), id = r(s.clientId), secret = r(s.clientSecret), scope = r(s.scope), audience = r(s.audience);
  if (!url) throw new Error('Enter the token URL for OAuth 2.');
  try { if (!/^https?:$/.test(new URL(url).protocol)) throw 0; } catch { throw new Error(`"${url}" is not a valid token URL.`); }
  if (!id) throw new Error('Enter the client ID for OAuth 2.');
  const form = new URLSearchParams({ grant_type: 'client_credentials' });
  if (scope) form.set('scope', scope);
  if (audience) form.set('audience', audience);
  const headers: [string, string][] = [['Accept', 'application/json'], ['Content-Type', 'application/x-www-form-urlencoded']];
  // RFC 6749 2.3.1: the id and secret are form-encoded before they go into Basic.
  const enc = (x: string) => encodeURIComponent(x).replace(/%20/g, '+').replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  if (s.clientAuth === 'body') { form.set('client_id', id); if (secret) form.set('client_secret', secret); }
  else headers.push(['Authorization', `Basic ${toBase64(new TextEncoder().encode(`${enc(id)}:${enc(secret)}`))}`]);
  return { method: 'POST', url, headers, body: form.toString(), missing: [...missing] };
}
/** Read a token response. Throws the server's own error text when there is no token. */
export function parseTokenResponse(res: Pick<ClientResponse, 'status' | 'body'>, now = Date.now()): { token: string; expires: number; type: string; scope?: string } {
  const txt = new TextDecoder().decode(res.body);
  let j: any;
  try { j = JSON.parse(txt); } catch { throw new Error(`The token endpoint answered ${res.status} without JSON: ${txt.slice(0, 200) || 'empty body'}`); }
  if (!j?.access_token) throw new Error(`The token endpoint answered ${res.status}: ${j?.error_description || j?.error || 'no access_token in the response'}`);
  const secs = Number(j.expires_in);
  return { token: String(j.access_token), expires: Number.isFinite(secs) && secs > 0 ? now + secs * 1000 : 0, type: String(j.token_type ?? 'Bearer'), scope: j.scope };
}
/** True when there is no token, or it runs out within the next 30 seconds. */
export const tokenStale = (s: ClientState, now = Date.now()) => !s.oaToken || (!!s.oaExpires && s.oaExpires - now < 30_000);

/* ---------- curl import ---------- */
/** Load a parsed curl command into the editor state. File arguments become file rows waiting for a file. */
export function stateFromCurl(r: HttpRequest, c: ClientState = DEFAULT_STATE): ClientState {
  const u = new URL(r.url);
  const params: Pair[] = [...u.searchParams.entries()].map(([key, value]) => ({ on: true, key, value }));
  u.search = '';
  const ct = (getHeader(r.headers, 'Content-Type') ?? '').toLowerCase();
  let bodyType: BodyType = r.form ? 'multipart' : r.bodyFile ? 'binary' : r.body === undefined ? 'none' : /json/.test(ct) ? 'json' : /x-www-form-urlencoded/.test(ct) ? 'form' : /xml/.test(ct) ? 'xml' : 'text';
  let gql: { query: string; variables?: unknown; operationName?: string } | undefined;
  if (bodyType === 'json') { try { const j = JSON.parse(r.body!); if (j && typeof j.query === 'string' && /^\s*(query|mutation|subscription|\{)/.test(j.query)) { gql = j; bodyType = 'graphql'; } } catch { /* plain JSON text */ } }
  const form: Pair[] = bodyType === 'form' ? [...new URLSearchParams(r.body).entries()].map(([key, value]) => ({ on: true, key, value })) : [];
  const multipart: FormPart[] = (r.form ?? []).map(([key, v]) => {
    if (!v.startsWith('@') && !v.startsWith('<')) return { on: true, key, value: v, type: 'text' };
    const [path, ...rest] = v.slice(1).split(';');
    return { on: true, key, value: '', type: 'file', fileName: path.split(/[\\/]/).pop(), contentType: rest.find((x) => x.startsWith('type='))?.slice(5) };
  });
  const authz = getHeader(r.headers, 'Authorization') ?? '';
  const bearer = /^Bearer\s+(.+)$/i.exec(authz)?.[1];
  const dropType = bodyType !== 'text' && bodyType !== 'binary';
  const headers = r.headers.filter(([k]) => !(dropType && k.toLowerCase() === 'content-type') && !(bearer && k.toLowerCase() === 'authorization'));
  return { ...c, method: r.method, url: u.toString(), params: [...params, emptyPair()],
    headers: [...headers.map(([key, value]) => ({ on: true, key, value })), emptyPair()],
    bodyType, body: bodyType === 'json' ? prettyJson(r.body ?? '') : bodyType === 'text' || bodyType === 'xml' ? r.body ?? '' : c.body,
    rawType: bodyType === 'text' && ct ? ct : c.rawType, form: [...form, emptyPair()], multipart: [...multipart, emptyPart()],
    gqlQuery: gql ? gql.query : c.gqlQuery, gqlVars: gql ? (gql.variables ? JSON.stringify(gql.variables, null, 2) : '') : c.gqlVars, gqlOp: gql ? gql.operationName ?? '' : c.gqlOp,
    binId: '', binName: r.bodyFile ? r.bodyFile.split(/[\\/]/).pop() : '', binType: r.bodyFile ? ct : '',
    auth: r.auth ? 'basic' : bearer ? 'bearer' : 'none', user: r.auth?.user ?? '', pass: r.auth?.pass ?? '', token: bearer ?? '',
    follow: r.followRedirects ?? c.follow, verifyTls: !r.insecure, timeout: r.timeout ? Math.max(1, Math.ceil(r.timeout)) : c.timeout };
}
/** What to tell the user after a curl import: everything the parser left out, plus what this client cannot do. */
export function curlImportWarnings(r: HttpRequest): string[] {
  return [...(r.warnings ?? []),
    ...(r.proxy ? [`The proxy (${r.proxy}) was left out: this client cannot send through a proxy.`] : [])];
}

/* ---------- collections and history ---------- */
export interface Saved { id: string; name: string; state: ClientState }
export interface Collection { id: string; name: string; requests: Saved[] }
export interface HistoryItem { id: string; at: number; state: ClientState; status: number; elapsed: number; size: number }
export const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const SENSITIVE_NAME = /^(authorization|proxy-authorization|cookie|x-api-key|x-auth-token|x-amz-security-token|api[-_]?key|apikey|access[-_]?token|token|password|passwd|secret|client[-_]?secret|signature|sig|key)$/i;
const IS_REF = /\{\{\s*[A-Za-z_][\w.-]*\s*\}\}/;
/** A typed-in credential: not empty and not a {{variable}} reference. */
const literal = (v: string | undefined) => !!v && !IS_REF.test(v);
/** True when the request holds credentials that `forStorage` leaves out. */
export function hasTypedSecrets(s: ClientState): boolean {
  const rows = (list: Pair[] | undefined) => (list ?? []).some((p) => SENSITIVE_NAME.test(p.key.trim()) && literal(p.value));
  return literal(s.token) || literal(s.pass) || literal(s.keyValue) || literal(s.clientSecret) || rows(s.headers) || rows(s.params) || rows(s.form);
}
/**
 * What is kept on disk: no fetched tokens, no handles to files that only live in memory, and no
 * credentials typed in directly (tokens, passwords, API keys, client secrets, and the values of
 * headers and parameters with names such as Authorization or Cookie). {{variable}} references
 * stay. `keepSecrets` is the user's explicit choice to store typed credentials in plain text.
 */
export function forStorage(s: ClientState, keepSecrets = false): ClientState {
  const base = { ...s, oaToken: '', oaExpires: 0, binId: '', multipart: (s.multipart ?? []).map((p) => (p.fileId ? { ...p, fileId: undefined } : p)) };
  if (keepSecrets) return base;
  const blank = (v: string | undefined) => (literal(v) ? '' : v ?? '');
  const rows = (list: Pair[]) => list.map((p) => (SENSITIVE_NAME.test(p.key.trim()) && literal(p.value) ? { ...p, value: '' } : p));
  return { ...base, token: blank(s.token), pass: blank(s.pass), keyValue: blank(s.keyValue), clientSecret: blank(s.clientSecret), headers: rows(s.headers), params: rows(s.params), form: rows(s.form) };
}
export const requestName = (s: ClientState) => { try { const u = new URL(/^[a-z]+:\/\//i.test(s.url) ? s.url : `https://${s.url}`); return `${u.host}${u.pathname === '/' ? '' : u.pathname}`; } catch { return s.url || 'Untitled request'; } };
export function pushHistory(list: HistoryItem[], s: ClientState, res: Pick<ClientResponse, 'status' | 'elapsed' | 'size'>, max = 100): HistoryItem[] {
  return [{ id: uid(), at: Date.now(), state: forStorage(s), status: res.status, elapsed: res.elapsed, size: res.size }, ...list].slice(0, max);
}

const live = (rows: Pair[] | undefined) => (rows ?? []).filter((p) => p.key.trim());
const withBlank = <T extends Pair>(rows: T[], blank: () => T): T[] => [...rows, blank()];
const SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

/** Write a collection in Postman Collection v2.1 form, which Postman, Hoppscotch, Insomnia and Bruno can import. */
export function toPostman(c: Collection): object {
  const kv = (p: Pair) => ({ key: p.key, value: p.value, ...(p.on ? {} : { disabled: true }) });
  return { info: { name: c.name, schema: SCHEMA }, item: c.requests.map((q) => {
    const s = q.state;
    const request: any = { method: s.method, header: live(s.headers).map(kv), url: { raw: s.url + (live(s.params).some((p) => p.on) ? (s.url.includes('?') ? '&' : '?') + live(s.params).filter((p) => p.on).map((p) => `${p.key}=${p.value}`).join('&') : ''), query: live(s.params).map(kv) } };
    if (s.bodyType === 'json' || s.bodyType === 'text' || s.bodyType === 'xml') request.body = { mode: 'raw', raw: s.body, options: { raw: { language: s.bodyType === 'text' ? 'text' : s.bodyType } } };
    else if (s.bodyType === 'form') request.body = { mode: 'urlencoded', urlencoded: live(s.form).map(kv) };
    else if (s.bodyType === 'multipart') request.body = { mode: 'formdata', formdata: live(s.multipart).map((p: FormPart) => (p.type === 'file' ? { key: p.key, type: 'file', src: p.fileName ?? '', ...(p.on ? {} : { disabled: true }) } : { ...kv(p), type: 'text' })) };
    else if (s.bodyType === 'graphql') request.body = { mode: 'graphql', graphql: { query: s.gqlQuery ?? '', variables: s.gqlVars ?? '' } };
    else if (s.bodyType === 'binary') request.body = { mode: 'file', file: { src: s.binName ?? '' } };
    if (s.auth === 'bearer') request.auth = { type: 'bearer', bearer: [{ key: 'token', value: s.token, type: 'string' }] };
    else if (s.auth === 'basic') request.auth = { type: 'basic', basic: [{ key: 'username', value: s.user, type: 'string' }, { key: 'password', value: s.pass, type: 'string' }] };
    else if (s.auth === 'apikey') request.auth = { type: 'apikey', apikey: [{ key: 'key', value: s.keyName, type: 'string' }, { key: 'value', value: s.keyValue, type: 'string' }, { key: 'in', value: s.keyIn === 'query' ? 'query' : 'header', type: 'string' }] };
    else if (s.auth === 'oauth2') request.auth = { type: 'oauth2', oauth2: [{ key: 'grant_type', value: 'client_credentials', type: 'string' }, { key: 'accessTokenUrl', value: s.tokenUrl ?? '', type: 'string' }, { key: 'clientId', value: s.clientId ?? '', type: 'string' },
      { key: 'clientSecret', value: s.clientSecret ?? '', type: 'string' }, { key: 'scope', value: s.scope ?? '', type: 'string' }, { key: 'client_authentication', value: s.clientAuth === 'body' ? 'body' : 'header', type: 'string' }] };
    return { name: q.name, request };
  }) };
}

function fromPostmanItem(it: any, prefix: string, out: Saved[]): void {
  if (Array.isArray(it?.item)) { for (const child of it.item) fromPostmanItem(child, prefix ? `${prefix} / ${it.name ?? ''}` : it.name ?? '', out); return; }
  const q = it?.request;
  if (!q) return;
  const rq = typeof q === 'string' ? { method: 'GET', url: q } : q;
  const rawUrl: string = typeof rq.url === 'string' ? rq.url : rq.url?.raw ?? '';
  const qi = rawUrl.indexOf('?');
  const queryRows: Pair[] = Array.isArray(rq.url?.query) ? rq.url.query.map((x: any) => ({ on: !x.disabled, key: String(x.key ?? ''), value: String(x.value ?? '') }))
    : qi >= 0 ? rawUrl.slice(qi + 1).split('&').filter(Boolean).map((x) => { const e = x.indexOf('='); return { on: true, key: e < 0 ? x : x.slice(0, e), value: e < 0 ? '' : x.slice(e + 1) }; }) : [];
  const rows = (a: any): Pair[] => (Array.isArray(a) ? a.map((x: any) => ({ on: !x.disabled, key: String(x.key ?? ''), value: String(x.value ?? '') })) : []);
  const s: ClientState = { ...DEFAULT_STATE, method: String(rq.method ?? 'GET').toUpperCase(), url: qi >= 0 ? rawUrl.slice(0, qi) : rawUrl, params: withBlank(queryRows, emptyPair), headers: withBlank(rows(rq.header), emptyPair), bodyType: 'none', body: '' };
  const b = rq.body;
  if (b?.mode === 'raw') {
    const lang = b.options?.raw?.language, ct = (rows(rq.header).find((h) => h.key.toLowerCase() === 'content-type')?.value ?? '').toLowerCase();
    s.bodyType = lang === 'json' || /json/.test(ct) ? 'json' : lang === 'xml' || /xml/.test(ct) ? 'xml' : 'text'; s.body = String(b.raw ?? '');
    if (s.bodyType === 'text' && ct) s.rawType = ct;
  } else if (b?.mode === 'urlencoded') { s.bodyType = 'form'; s.form = withBlank(rows(b.urlencoded), emptyPair); }
  else if (b?.mode === 'formdata') { s.bodyType = 'multipart'; s.multipart = withBlank((b.formdata ?? []).map((x: any): FormPart => (x.type === 'file'
    ? { on: !x.disabled, key: String(x.key ?? ''), value: '', type: 'file', fileName: String(Array.isArray(x.src) ? x.src[0] ?? '' : x.src ?? '').split(/[\\/]/).pop() }
    : { on: !x.disabled, key: String(x.key ?? ''), value: String(x.value ?? ''), type: 'text' })), emptyPart); }
  else if (b?.mode === 'graphql') { s.bodyType = 'graphql'; s.gqlQuery = String(b.graphql?.query ?? ''); s.gqlVars = typeof b.graphql?.variables === 'string' ? b.graphql.variables : b.graphql?.variables ? JSON.stringify(b.graphql.variables, null, 2) : ''; }
  else if (b?.mode === 'file') { s.bodyType = 'binary'; s.binName = String(b.file?.src ?? '').split(/[\\/]/).pop(); }
  const a = rq.auth, get = (list: any, key: string) => { const hit = Array.isArray(list) ? list.find((x: any) => x.key === key)?.value : list?.[key]; return hit == null ? '' : String(hit); };
  if (a?.type === 'bearer') { s.auth = 'bearer'; s.token = get(a.bearer, 'token'); }
  else if (a?.type === 'basic') { s.auth = 'basic'; s.user = get(a.basic, 'username'); s.pass = get(a.basic, 'password'); }
  else if (a?.type === 'apikey') { s.auth = 'apikey'; s.keyName = get(a.apikey, 'key'); s.keyValue = get(a.apikey, 'value'); s.keyIn = get(a.apikey, 'in') === 'query' ? 'query' : 'header'; }
  else if (a?.type === 'oauth2') { s.auth = 'oauth2'; s.tokenUrl = get(a.oauth2, 'accessTokenUrl'); s.clientId = get(a.oauth2, 'clientId'); s.clientSecret = get(a.oauth2, 'clientSecret'); s.scope = get(a.oauth2, 'scope'); s.clientAuth = get(a.oauth2, 'client_authentication') === 'body' ? 'body' : 'basic'; }
  out.push({ id: uid(), name: prefix ? `${prefix} / ${it.name ?? requestName(s)}` : String(it.name ?? requestName(s)), state: s });
}
/** Read collections from a Devvy export or a Postman Collection v2.0/v2.1 file. Folders are flattened into request names. */
export function importCollections(textValue: string): Collection[] {
  let j: any;
  try { j = JSON.parse(textValue); } catch { throw new Error('The file is not valid JSON.'); }
  if (j?.devvy === 'http-collections' && Array.isArray(j.collections)) {
    return j.collections.map((c: any): Collection => ({ id: uid(), name: String(c.name ?? 'Imported'),
      requests: (Array.isArray(c.requests) ? c.requests : []).map((q: any): Saved => ({ id: uid(), name: String(q.name ?? 'Request'), state: { ...DEFAULT_STATE, ...(q.state ?? {}) } })) }));
  }
  if (j?.info && Array.isArray(j.item)) {
    const out: Saved[] = [];
    for (const it of j.item) fromPostmanItem(it, '', out);
    return [{ id: uid(), name: String(j.info.name ?? 'Imported'), requests: out }];
  }
  throw new Error('This is neither a Devvy collection export nor a Postman Collection v2 file.');
}
export const exportCollections = (cs: Collection[]) => JSON.stringify({ devvy: 'http-collections', version: 1, collections: cs.map((c) => ({ name: c.name, requests: c.requests.map((q) => ({ name: q.name, state: forStorage(q.state) })) })) }, null, 2);
