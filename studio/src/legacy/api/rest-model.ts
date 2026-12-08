/**
 * REST API Tester: the request model and everything that can be worked out without a network.
 * Pure functions, tested in src/tools/devvy/rest.test.ts.
 */
import { resolveTemplate, type Variable } from '~/core/variables';

export interface Row { id: string; key: string; value: string; enabled: boolean; /** multipart only */ kind?: 'text' | 'file'; fileName?: string; contentType?: string }
export type AuthType = 'none' | 'bearer' | 'basic' | 'digest' | 'apikey' | 'oauth2' | 'awsv4' | /** Selectable so the screen can say it is not supported; adds nothing to a request. */ 'ntlm';
export type OAuthGrant = 'client_credentials' | 'authorization_code' | 'device_code' | 'password' | 'refresh_token';
export type BodyType = 'none' | 'json' | 'text' | 'xml' | 'form' | 'multipart' | 'binary' | 'graphql';
export type TestType = 'status' | 'time' | 'header' | 'body' | 'jsonpath' | 'jsonpath-exists';
export interface TestRow { id: string; type: TestType; target: string; expected: string; enabled: boolean }
export type ExtractFrom = 'json' | 'header' | 'cookie' | 'regex' | 'status';
/** Copies one value from each response into a variable (the Extract tab). */
export interface ExtractRule { id: string; enabled: boolean; name: string; from: ExtractFrom; expr: string }

/** The non-secret part of the auth settings. */
export interface AuthMeta {
  username: string; keyName: string; keyIn: 'header' | 'query';
  tokenUrl: string; clientId: string; scope: string; clientAuth: 'body' | 'basic';
  awsRegion: string; awsService: string;
  /** OAuth 2.0: the grant, and the endpoints the other grants need. */
  grant: OAuthGrant; authUrl: string; deviceUrl: string; issuer: string; audience: string; redirectUri: string; usePkce: boolean;
}
/** Kept in memory only (tab.data.__secret), unless the user opts in. */
export interface Secrets {
  token: string; password: string; apiKey: string; clientSecret: string; accessToken: string;
  awsAccessKey: string; awsSecretKey: string; awsSessionToken: string;
  /** OAuth 2.0 token store: refresh token, resource-owner password, and when the access token expires (ms since epoch, 0 = unknown). */
  refreshToken: string; oauthPassword: string; tokenExpiresAt: number;
  /** Values of sensitive header / param rows, by row id. */
  rows: Record<string, string>;
}
export interface Options { timeout: number; follow: boolean; verifyTls: boolean; engine: 'auto' | 'proxy' | 'browser'; /** Use the environment's cookie jar (backend only). */ sendCookies: boolean; /** Ask for HTTP/2 (backend only, needs the h2 package there). */ http2: boolean }
export interface RequestState {
  name: string; method: string; url: string; params: Row[]; headers: Row[];
  authType: AuthType; authMeta: AuthMeta;
  bodyType: BodyType; bodyContent: string; form: Row[]; multipart: Row[]; binaryName: string;
  graphqlQuery: string; graphqlVariables: string; graphqlOperation: string;
  tests: TestRow[]; options: Options;
  /** JavaScript run in the sandbox before the request is built and after the response arrives. */
  preScript: string; postScript: string;
  /** Values copied from each response into variables. Absent in requests saved before the Extract tab. */
  extract?: ExtractRule[];
}

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
let seq = 0;
export const rid = () => `${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const emptyRow = (): Row => ({ id: rid(), key: '', value: '', enabled: true });
export const emptySecrets = (): Secrets => ({ token: '', password: '', apiKey: '', clientSecret: '', accessToken: '', awsAccessKey: '', awsSecretKey: '', awsSessionToken: '', refreshToken: '', oauthPassword: '', tokenExpiresAt: 0, rows: {} });
export const defaultAuthMeta = (): AuthMeta => ({ username: '', keyName: 'X-API-Key', keyIn: 'header', tokenUrl: '', clientId: '', scope: '', clientAuth: 'body', awsRegion: 'us-east-1', awsService: 'execute-api', grant: 'client_credentials', authUrl: '', deviceUrl: '', issuer: '', audience: '', redirectUri: '', usePkce: true });
export const defaultOptions = (): Options => ({ timeout: 30, follow: true, verifyTls: true, engine: 'auto', sendCookies: true, http2: false });
export const defaultState = (): RequestState => ({
  name: '', method: 'GET', url: '', params: [emptyRow()], headers: [emptyRow()],
  authType: 'none', authMeta: defaultAuthMeta(),
  bodyType: 'json', bodyContent: '', form: [emptyRow()], multipart: [emptyRow()], binaryName: '',
  graphqlQuery: 'query {\n  \n}', graphqlVariables: '{}', graphqlOperation: '',
  tests: [], options: defaultOptions(), preScript: '', postScript: '', extract: [],
});
const EXTRACT_FROM = ['json', 'header', 'cookie', 'regex', 'status'];
/** Extract rules from stored data. Also reads the HTTP Client's form ({ on, name, from, expr }). */
export const extractRules = (v: unknown): ExtractRule[] => (Array.isArray(v) ? v : [])
  .filter((r: any) => r && typeof r === 'object' && typeof r.name === 'string' && EXTRACT_FROM.includes(r.from))
  .map((r: any) => ({ id: typeof r.id === 'string' ? r.id : rid(), enabled: r.enabled !== false && r.on !== false, name: r.name, from: r.from, expr: String(r.expr ?? '') }));

const rows = (v: any): Row[] => {
  const list = Array.isArray(v) ? v.filter((r) => r && typeof r === 'object') : [];
  const out = list.map((r: any) => ({ ...r, id: typeof r.id === 'string' ? r.id : rid(), key: String(r.key ?? ''), value: String(r.value ?? ''), enabled: r.enabled !== false && r.on !== false }));
  return out.length ? out : [emptyRow()];
};

/**
 * Read a request from tab data. Accepts what v1 stored (method, url, headers, params, authType,
 * authData, bodyType, bodyContent) and returns the secrets it carried separately.
 */
export function fromTabData(data: Record<string, any> | undefined): { state: RequestState; legacySecrets: Partial<Secrets> | null } {
  const d = data ?? {};
  const base = defaultState();
  const legacy = d.authData ?? d.auth;
  let legacySecrets: Partial<Secrets> | null = null;
  const meta = { ...base.authMeta, ...(d.authMeta ?? {}) };
  if (legacy && typeof legacy === 'object') {
    legacySecrets = { token: legacy.token || '', password: legacy.password || '', apiKey: legacy.apiKey || '' };
    if (legacy.username && !meta.username) meta.username = legacy.username;
    if (!legacySecrets.token && !legacySecrets.password && !legacySecrets.apiKey) legacySecrets = legacy.username ? {} : null;
  }
  const bodyType: BodyType = ['none', 'json', 'text', 'xml', 'form', 'multipart', 'binary', 'graphql'].includes(d.bodyType) ? d.bodyType : 'json';
  const state: RequestState = {
    name: typeof d.requestName === 'string' ? d.requestName : '',
    method: typeof d.method === 'string' && d.method ? d.method.toUpperCase() : 'GET',
    url: typeof d.url === 'string' ? d.url : '',
    params: rows(d.params), headers: rows(d.headers),
    authType: ['none', 'bearer', 'basic', 'digest', 'apikey', 'oauth2', 'awsv4', 'ntlm'].includes(d.authType) ? d.authType : 'none',
    authMeta: meta, bodyType,
    bodyContent: typeof d.bodyContent === 'string' ? d.bodyContent : typeof d.body === 'string' ? d.body : '',
    form: rows(d.form), multipart: rows(d.multipart), binaryName: d.binaryName ?? '',
    graphqlQuery: typeof d.graphqlQuery === 'string' ? d.graphqlQuery : base.graphqlQuery,
    graphqlVariables: typeof d.graphqlVariables === 'string' ? d.graphqlVariables : '{}',
    graphqlOperation: typeof d.graphqlOperation === 'string' ? d.graphqlOperation : '',
    preScript: typeof d.preScript === 'string' ? d.preScript : '', postScript: typeof d.postScript === 'string' ? d.postScript : '',
    tests: Array.isArray(d.tests) ? d.tests.filter((t: any) => t && t.type).map((t: any) => ({ id: t.id ?? rid(), type: t.type, target: String(t.target ?? ''), expected: String(t.expected ?? ''), enabled: t.enabled !== false })) : [],
    extract: extractRules(d.extract),
    options: { ...base.options, ...(d.options ?? {}), ...(typeof d.sendCookies === 'boolean' ? { sendCookies: d.sendCookies } : {}) },
  };
  return { state, legacySecrets };
}

/* ---------------------------------------- secrets ---------------------------------------- */

const SENSITIVE_NAME = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-amz-security-token|api[-_]?key|apikey|access[-_]?token|token|password|passwd|secret|client[-_]?secret|signature|sig|key)$/i;
const REFERENCE = /\{\{\s*[A-Za-z_][\w.-]*\s*\}\}/;
/** A header or parameter whose value must not be written to disk when typed in directly. */
export const isSensitiveName = (name: string) => SENSITIVE_NAME.test((name ?? '').trim());
export const isReference = (v: string) => REFERENCE.test(v ?? '');
const hidesValue = (r: Row) => !!r.value && isSensitiveName(r.key) && !isReference(r.value);

/** Remove credentials written into a URL (user:pass@host and sensitive query values). */
export function scrubUrl(url: string): string {
  let out = (url ?? '').replace(/^([a-z][a-z0-9+.-]*:\/\/)([^/@\s]*):([^/@\s]*)@/i, (m, scheme, user, pass) => (isReference(pass) ? m : `${scheme}${user}:@`));
  const q = out.indexOf('?');
  if (q >= 0) {
    const hash = out.indexOf('#', q);
    const query = out.slice(q + 1, hash < 0 ? undefined : hash);
    const kept = query.split('&').map((pair) => {
      const eq = pair.indexOf('=');
      if (eq < 0) return pair;
      let name = pair.slice(0, eq);
      try { name = decodeURIComponent(name); } catch { /* keep */ }
      return isSensitiveName(name) && !isReference(pair.slice(eq + 1)) ? `${pair.slice(0, eq)}=` : pair;
    }).join('&');
    out = `${out.slice(0, q + 1)}${kept}${hash < 0 ? '' : out.slice(hash)}`;
  }
  return out;
}

/**
 * Split a request into the part that may be stored (tab data, history, the local collection)
 * and the secret values. A {{variable}} reference is not a secret and stays where it is.
 */
export function splitSecrets(state: RequestState): { stored: RequestState; rowSecrets: Record<string, string> } {
  const rowSecrets: Record<string, string> = {};
  const strip = (list: Row[]) => list.map((r) => { if (!hidesValue(r)) return r; rowSecrets[r.id] = r.value; return { ...r, value: '' }; });
  // The URL in tab data keeps its query so the row values can be merged back; sensitive values are blanked.
  return { stored: { ...state, url: scrubUrl(state.url), params: strip(state.params), headers: strip(state.headers), form: strip(state.form), multipart: strip(state.multipart) }, rowSecrets };
}
/** Put secret row values back (after a tab switch, or after a reload when the user opted in). */
export function mergeSecrets(state: RequestState, rowSecrets: Record<string, string> | undefined): RequestState {
  if (!rowSecrets || !Object.keys(rowSecrets).length) return state;
  const fill = (list: Row[]) => list.map((r) => (r.value === '' && rowSecrets[r.id] !== undefined ? { ...r, value: rowSecrets[r.id] } : r));
  const next = { ...state, params: fill(state.params), headers: fill(state.headers), form: fill(state.form), multipart: fill(state.multipart) };
  return { ...next, url: urlWithParams(next.url, next.params) };
}
/** What goes to tab.data: the stored request under the v1 field names. */
export function toTabData(stored: RequestState): Record<string, any> {
  const { name, ...rest } = stored;
  return { ...rest, requestName: name };
}

/* ---------------------------------------- URL and params ---------------------------------------- */

const splitUrl = (url: string) => {
  const hashAt = url.indexOf('#');
  const hash = hashAt >= 0 ? url.slice(hashAt) : '';
  const noHash = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const q = noHash.indexOf('?');
  return { base: q >= 0 ? noHash.slice(0, q) : noHash, query: q >= 0 ? noHash.slice(q + 1) : '', hash };
};
const dec = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };
/** Encode a query part but leave {{variables}} readable. */
const enc = (s: string) => s.split(/(\{\{\s*[A-Za-z_][\w.-]*\s*\}\})/).map((p, i) => (i % 2 ? p : encodeURIComponent(p))).join('');

/** Query parameters written in a URL, as rows. Disabled rows of `keep` are carried over. */
export function paramsFromUrl(url: string, keep: Row[] = []): Row[] {
  const { query } = splitUrl(url ?? '');
  const old = keep.filter((r) => r.enabled && (r.key || r.value));
  const parsed: Row[] = query ? query.split('&').filter((p) => p !== '').map((pair, i) => {
    const eq = pair.indexOf('=');
    const key = dec(eq < 0 ? pair : pair.slice(0, eq));
    const value = eq < 0 ? '' : dec(pair.slice(eq + 1));
    return { id: old[i]?.id ?? rid(), key, value, enabled: true };
  }) : [];
  const disabled = keep.filter((r) => !r.enabled && (r.key || r.value));
  return [...parsed, ...disabled, emptyRow()];
}
/** The URL with its query replaced by the enabled rows. */
export function urlWithParams(url: string, params: Row[]): string {
  const { base, hash } = splitUrl(url ?? '');
  const query = params.filter((p) => p.enabled && p.key).map((p) => (p.value === '' ? enc(p.key) : `${enc(p.key)}=${enc(p.value)}`)).join('&');
  return `${base}${query ? `?${query}` : ''}${hash}`;
}

/** Make the URL and the parameter rows agree (v1 kept them apart and joined them when sending). */
export function syncUrl(state: RequestState): RequestState {
  const have = new Set(state.params.filter((p) => p.enabled).map((p) => `${p.key}\0${p.value}`));
  const extra = paramsFromUrl(state.url).filter((r) => (r.key || r.value) && !have.has(`${r.key}\0${r.value}`));
  const params = [...extra, ...state.params];
  return { ...state, params, url: urlWithParams(state.url, params) };
}

/** Header rows from "Name: value" lines (bulk edit). Lines starting with # or // are disabled rows. */
export function rowsFromBulk(text: string): Row[] {
  const out: Row[] = [];
  for (const raw of (text ?? '').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    let enabled = true;
    const off = line.match(/^(#|\/\/)\s*/);
    if (off) { enabled = false; line = line.slice(off[0].length); }
    const at = line.indexOf(':');
    out.push({ id: rid(), key: (at < 0 ? line : line.slice(0, at)).trim(), value: at < 0 ? '' : line.slice(at + 1).trim(), enabled });
  }
  return [...out, emptyRow()];
}
export const bulkFromRows = (list: Row[]) => list.filter((r) => r.key || r.value).map((r) => `${r.enabled ? '' : '# '}${r.key}: ${r.value}`).join('\n');

/* ---------------------------------------- building the request ---------------------------------------- */

export interface Part { name: string; value?: string; filename?: string; contentType?: string; file?: Blob }
export interface Built {
  method: string; url: string; headers: [string, string][];
  /** Text body. */
  body?: string;
  /** Binary body (file). */
  bytes?: Blob;
  multipart?: Part[];
  missing: string[];
  /** Set when AWS Signature V4 still has to be added (it needs the final body, and is async). */
  sign?: { accessKey: string; secretKey: string; sessionToken: string; region: string; service: string };
  /** Set for Digest auth: the header is worked out from the server's 401 challenge when sending. */
  digest?: { username: string; password: string };
}
export const getHeader = (headers: [string, string][], name: string) => headers.find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
const b64utf8 = (s: string) => { const b = new TextEncoder().encode(s); let bin = ''; b.forEach((x) => { bin += String.fromCharCode(x); }); return btoa(bin); };
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const CONTENT_TYPES: Partial<Record<BodyType, string>> = { json: 'application/json', text: 'text/plain', xml: 'application/xml', form: 'application/x-www-form-urlencoded', graphql: 'application/json', binary: 'application/octet-stream' };

/** Turn the editor state into a request with {{variables}} filled in. Throws a plain message for bad input. */
export function buildRequest(s: RequestState, secrets: Secrets, vars: Variable[], files: Record<string, Blob> = {}): Built {
  const missing = new Set<string>();
  const r = (t: string) => { const x = resolveTemplate(t ?? '', vars); x.missing.forEach((m) => missing.add(m)); return x.text; };

  let url = r(urlWithParams(s.url, s.params)).trim();
  if (!url) throw new Error('Enter a URL.');
  // A URL still holding {{name}} cannot be sent; show it as written rather than as the URL parser rewrites it
  // (it lowercases the host and percent-encodes the braces in the path).
  const urlUnresolved = missing.size > 0;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `${/^(localhost|127\.|\[::1\]|0\.0\.0\.0|192\.168\.|10\.)/.test(url) ? 'http' : 'https'}://${url}`;
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error(`"${url}" is not a valid URL.`); }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('Only http and https URLs can be requested.');

  const method = (r(s.method) || 'GET').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_-]{0,23}$/.test(method)) throw new Error(`"${method}" is not a valid HTTP method.`);

  const headers: [string, string][] = [];
  for (const h of s.headers) {
    if (!h.enabled || !h.key.trim()) continue;
    const k = r(h.key).trim();
    if (!TOKEN.test(k)) throw new Error(`"${k}" is not a valid header name.`);
    headers.push([k, r(h.value).trim()]);
  }
  const has = (n: string) => getHeader(headers, n) !== undefined;

  let sign: Built['sign']; let digest: Built['digest'];
  const m = s.authMeta;
  if (s.authType === 'bearer' && secrets.token.trim() && !has('Authorization')) headers.push(['Authorization', `Bearer ${r(secrets.token).trim()}`]);
  else if (s.authType === 'basic' && (m.username || secrets.password) && !has('Authorization')) headers.push(['Authorization', `Basic ${b64utf8(`${r(m.username)}:${r(secrets.password)}`)}`]);
  else if (s.authType === 'digest' && m.username && !has('Authorization')) digest = { username: r(m.username), password: r(secrets.password) };
  else if (s.authType === 'apikey' && m.keyName.trim() && secrets.apiKey) {
    if (m.keyIn === 'query') parsed.searchParams.append(r(m.keyName).trim(), r(secrets.apiKey));
    else headers.push([r(m.keyName).trim(), r(secrets.apiKey)]);
  } else if (s.authType === 'oauth2' && !has('Authorization')) {
    if (!secrets.accessToken.trim()) throw new Error('OAuth 2.0: get a token first (Auth tab), or paste an access token.');
    headers.push(['Authorization', `Bearer ${r(secrets.accessToken).trim()}`]);
  } else if (s.authType === 'awsv4') {
    const accessKey = r(secrets.awsAccessKey).trim(); const secretKey = r(secrets.awsSecretKey).trim();
    if (!accessKey || !secretKey) throw new Error('AWS Signature: enter the access key and the secret key.');
    sign = { accessKey, secretKey, sessionToken: r(secrets.awsSessionToken).trim(), region: r(m.awsRegion).trim() || 'us-east-1', service: r(m.awsService).trim() || 'execute-api' };
  }

  const built: Built = { method, url: urlUnresolved ? url : parsed.toString(), headers, missing: [], sign, digest };
  if (!['GET', 'HEAD'].includes(method) && s.bodyType !== 'none') {
    const type = CONTENT_TYPES[s.bodyType];
    if (s.bodyType === 'form') {
      built.body = s.form.filter((p) => p.enabled && p.key.trim()).map((p) => `${encodeURIComponent(r(p.key).trim())}=${encodeURIComponent(r(p.value))}`).join('&');
    } else if (s.bodyType === 'multipart') {
      built.multipart = s.multipart.filter((p) => p.enabled && p.key.trim()).map((p) => {
        if (p.kind === 'file') {
          const file = files[p.id];
          if (!file) throw new Error(`Choose the file for the form field "${p.key}" again. Files are not kept after the app restarts.`);
          return { name: r(p.key).trim(), filename: p.fileName || 'file', contentType: p.contentType || (file as File).type || 'application/octet-stream', file };
        }
        return { name: r(p.key).trim(), value: r(p.value) };
      });
      // The engine writes Content-Type with the boundary.
      built.headers = headers.filter(([k]) => k.toLowerCase() !== 'content-type');
    } else if (s.bodyType === 'binary') {
      if (!files.__binary) throw new Error('Choose the file to send as the body. Files are not kept after the app restarts.');
      built.bytes = files.__binary;
      if (!has('Content-Type')) built.headers.push(['Content-Type', (files.__binary as File).type || 'application/octet-stream']);
    } else if (s.bodyType === 'graphql') {
      let variables: unknown = {};
      const raw = r(s.graphqlVariables).trim();
      if (raw) { try { variables = JSON.parse(raw); } catch (e) { throw new Error(`GraphQL variables are not valid JSON: ${(e as Error).message}`); } }
      const op = (s.graphqlOperation ?? '').trim();
      built.body = JSON.stringify({ query: r(s.graphqlQuery), variables, ...(op ? { operationName: op } : {}) });
    } else {
      built.body = r(s.bodyContent);
      if (s.bodyType === 'json' && built.body.trim()) { try { JSON.parse(built.body); } catch (e) { throw new Error(`The body is not valid JSON: ${(e as Error).message}`); } }
    }
    if (type && s.bodyType !== 'binary' && getHeader(built.headers, 'Content-Type') === undefined) built.headers.push(['Content-Type', type]);
  }
  built.missing = [...missing];
  return built;
}

/* ---------------------------------------- response helpers ---------------------------------------- */

export interface ResponseData {
  status: number; statusText: string; headers: [string, string][]; body: Uint8Array;
  elapsed: number; size: number; via: 'proxy' | 'browser'; url: string;
  truncated?: boolean; redirects?: number; httpVersion?: string; remote?: string;
  timing?: Record<string, number | null>; chain?: { status: number; url: string; location: string }[]; tls?: Record<string, any> | null;
  sent?: { method: string; url: string; headers: [string, string][] };
  /** What the cookie jar did (backend only) and other notes from the proxy. */
  cookies?: { jar: string | null; sent: any[]; stored: any[]; rejected: any[] }; notes?: string[];
  /** Engine Automatic sent it from the browser: the backend was not reached ('offline'), or has no request proxy there ('refused'). */
  fallback?: 'offline' | 'refused';
}
export type BodyKind = 'json' | 'xml' | 'html' | 'text' | 'image' | 'binary' | 'empty';
export function bodyKind(contentType: string, body: Uint8Array): BodyKind {
  if (!body.length) return 'empty';
  const t = (contentType ?? '').toLowerCase().split(';')[0].trim();
  if (/json/.test(t)) return 'json';
  if (t.startsWith('image/') && !/svg/.test(t)) return 'image';
  if (/html/.test(t)) return 'html';
  if (/xml|svg/.test(t)) return 'xml';
  if (t.startsWith('text/') || /javascript|ecmascript|x-www-form-urlencoded|yaml|csv|graphql/.test(t)) return 'text';
  if (!t || t === 'application/octet-stream') {
    const head = body.subarray(0, 2048);
    if (head.some((x) => x === 0)) return 'binary';
    try { const s = new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, Math.max(1, head.length - 3))); return /^\s*[[{]/.test(s) ? 'json' : /^\s*</.test(s) ? 'xml' : 'text'; } catch { return 'binary'; }
  }
  return 'binary';
}
export function decodeBody(body: Uint8Array, contentType: string): string {
  const charset = (contentType ?? '').match(/charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8';
  try { return new TextDecoder(charset).decode(body); } catch { return new TextDecoder().decode(body); }
}
/** Above this, a body is shown as received instead of being re-formatted (formatting would block the screen). */
export const PRETTY_LIMIT = 5_000_000;
/** Above this, the body is not put in an editor at all; it can still be downloaded. */
export const VIEW_LIMIT = 20_000_000;
export function prettyBody(text: string, kind: BodyKind): string {
  if (text.length > PRETTY_LIMIT) return text;
  if (kind === 'json') { try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; } }
  return text;
}
export const EXT_FOR: Record<BodyKind, string> = { json: 'json', xml: 'xml', html: 'html', text: 'txt', image: 'bin', binary: 'bin', empty: 'txt' };
export const statusTone = (s: number) => (s >= 200 && s < 300 ? 'ok' : s >= 300 && s < 400 ? 'info' : s >= 400 && s < 500 ? 'warn' : 'danger');
export const fmtMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);

export interface Cookie { name: string; value: string; domain: string; path: string; expires: string; secure: boolean; httpOnly: boolean; sameSite: string }
export function parseCookies(headers: [string, string][]): Cookie[] {
  return headers.filter(([k]) => k.toLowerCase() === 'set-cookie').map(([, v]) => {
    const [first, ...attrs] = v.split(';').map((p) => p.trim());
    const eq = first.indexOf('=');
    const c: Cookie = { name: eq < 0 ? first : first.slice(0, eq), value: eq < 0 ? '' : first.slice(eq + 1), domain: '', path: '', expires: '', secure: false, httpOnly: false, sameSite: '' };
    for (const a of attrs) {
      const [n, ...rest] = a.split('='); const val = rest.join('=');
      switch (n.toLowerCase()) {
        case 'domain': c.domain = val; break; case 'path': c.path = val; break;
        case 'expires': c.expires = val; break; case 'max-age': c.expires = c.expires || `${val} s`; break;
        case 'secure': c.secure = true; break; case 'httponly': c.httpOnly = true; break; case 'samesite': c.sameSite = val; break;
      }
    }
    return c;
  });
}
