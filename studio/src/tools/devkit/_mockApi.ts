/**
 * Mock API: definitions, checks and the two places a mock can live.
 *
 * - On this computer: the Devvy engine (backend/studio/mock_routes.py) keeps the definitions and
 *   serves them at <engine>/api/studio/mock/<id>/<path>. Needs the desktop app or VS Code.
 * - Shareable link: the licence server (backend/licensing/mocks.py) serves them at
 *   https://api.thedevvy.com/mock/<id>/<path> until they expire. The manage token it returns is
 *   kept on this device (localStorage) so the mock can be changed or deleted later.
 *
 * Path rules and matching mirror backend/mockapi/core.py, so the screen can say which endpoint
 * answers a path and catch mistakes before saving.
 */
import { api, backendUrl } from '~/platform/api';

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'ANY'] as const;
export type MockMethod = (typeof METHODS)[number];
export const CONTENT_KINDS = [
  { value: 'json', label: 'JSON' }, { value: 'text', label: 'Plain text' }, { value: 'xml', label: 'XML' }, { value: 'csv', label: 'CSV' },
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number]['value'];

export interface MockEndpoint {
  method: MockMethod;
  path: string;
  status: number;
  content_type: ContentKind;
  headers: Record<string, string>;
  body: string;
  delay_ms: number;
  note: string;
}
export interface MockDraft { name: string; endpoints: MockEndpoint[] }
export type Where = 'local' | 'hosted';

export interface LocalMock extends MockDraft {
  id: string; enabled: boolean; expires_at: string | null; expired: boolean; path: string; created_at: string; updated_at: string;
}
export interface HostedMock extends MockDraft {
  id: string; url: string; token: string; expires_at: string; created_at: string; updated_at: string;
}

export const LIMITS = {
  local: { endpoints: 200, body: 1_000_000, delay: 30_000 },
  hosted: { endpoints: 20, body: 64 * 1024, total: 256 * 1024, delay: 3_000 },
};
/** Minutes. Shareable mocks always expire; 7 days unless chosen otherwise. */
export const HOSTED_EXPIRY = [
  { value: '60', label: '1 hour' }, { value: '1440', label: '1 day' }, { value: '10080', label: '7 days' }, { value: '43200', label: '30 days' },
];
export const DEFAULT_HOSTED_EXPIRY = '10080';

const FORBIDDEN = new Set(['content-type', 'content-length', 'transfer-encoding', 'content-encoding', 'connection', 'keep-alive', 'upgrade',
  'trailer', 'te', 'proxy-authenticate', 'content-security-policy', 'x-content-type-options', 'strict-transport-security', 'date', 'server', 'x-frame-options']);
const HOSTED_FORBIDDEN = new Set(['set-cookie', 'location', 'refresh', 'content-disposition', 'link', 'clear-site-data']);
const LITERAL = /^[A-Za-z0-9._~!$&'()+,;=@-]{1,100}$/;
const PARAM = /^:[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/;

export const newEndpoint = (patch: Partial<MockEndpoint> = {}): MockEndpoint => ({
  method: 'GET', path: '/hello', status: 200, content_type: 'json', headers: {}, body: '{\n  "message": "Hello"\n}', delay_ms: 0, note: '', ...patch,
});

export const EXAMPLE: MockDraft = {
  name: 'Users API',
  endpoints: [
    newEndpoint({ path: '/users', body: '[\n  { "id": 1, "name": "Ann" },\n  { "id": 2, "name": "Ben" }\n]' }),
    newEndpoint({ path: '/users/:id', body: '{\n  "id": "{{params.id}}",\n  "name": "User {{params.id}}"\n}' }),
    newEndpoint({ method: 'POST', path: '/users', status: 201, body: '{\n  "id": "{{uuid}}",\n  "name": "{{body.name}}",\n  "created": "{{now}}"\n}' }),
    newEndpoint({ method: 'DELETE', path: '/users/:id', status: 204, body: '' }),
  ],
};

export const segments = (p: string) => p.split('/').filter(Boolean);
export const normalisePath = (p: string) => '/' + segments(p.trim()).join('/');

/** Why a path pattern is not allowed, or '' when it is fine. */
export function pathError(p: string): string {
  const t = p.trim();
  if (!t.startsWith('/')) return 'A path starts with /.';
  if (t.length > 300) return 'A path can be at most 300 characters.';
  const segs = segments(t);
  if (segs.length > 20) return 'A path can have at most 20 parts.';
  const names = new Set<string>();
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s === '*') { if (i !== segs.length - 1) return '* can only be the last part of a path.'; continue; }
    if (s.startsWith(':')) {
      if (!PARAM.test(s)) return `Parameter names use letters, digits and _: ${s}`;
      if (names.has(s)) return `The parameter ${s} is used twice.`;
      names.add(s);
      continue;
    }
    if (s === '.' || s === '..' || !LITERAL.test(s)) return `Path part not allowed: ${s}`;
  }
  return '';
}

const rank = (segs: string[]) => segs.map((s) => (s === '*' ? 2 : s.startsWith(':') ? 1 : 0));
const cmp = (a: number[], b: number[]) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };

export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const segs = segments(pattern), parts = segments(path);
  const params: Record<string, string> = {};
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s === '*') { params['*'] = parts.slice(i).join('/'); return params; }
    if (i >= parts.length) return null;
    if (s.startsWith(':')) params[s.slice(1)] = parts[i];
    else if (s !== parts[i]) return null;
  }
  return parts.length === segs.length ? params : null;
}

/** The endpoint that answers `method path` (most specific first, as the server does), or the methods the path has. */
export function findEndpoint(endpoints: MockEndpoint[], method: string, path: string): { index: number; params: Record<string, string>; allowed: string[] } {
  const m = method.toUpperCase();
  const hits = endpoints
    .map((ep, index) => ({ ep, index, params: matchPath(ep.path, path) }))
    .filter((h) => h.params)
    .sort((a, b) => cmp(rank(segments(a.ep.path)), rank(segments(b.ep.path))) || a.index - b.index);
  for (const want of [m, m === 'HEAD' ? 'GET' : '']) {
    if (!want) continue;
    const hit = hits.find((h) => h.ep.method === want || h.ep.method === 'ANY');
    if (hit) return { index: hit.index, params: hit.params!, allowed: [] };
  }
  return { index: -1, params: {}, allowed: [...new Set(hits.map((h) => h.ep.method))] };
}

export const byteLength = (s: string) => new TextEncoder().encode(s).length;

/** Problems that stop the mock from being saved. Empty when it can be saved. */
export function draftProblems(d: MockDraft, where: Where): string[] {
  const out: string[] = [];
  const lim = LIMITS[where];
  if (!d.name.trim()) out.push('Give the mock a name.');
  if (d.name.length > 120) out.push('The name can be at most 120 characters.');
  if (d.endpoints.length > lim.endpoints) out.push(`A ${where === 'hosted' ? 'shareable' : 'local'} mock can have at most ${lim.endpoints} endpoints.`);
  const seen = new Set<string>();
  d.endpoints.forEach((ep, i) => {
    const at = `Endpoint ${i + 1} (${ep.method} ${ep.path})`;
    const pe = pathError(ep.path);
    if (pe) out.push(`${at}: ${pe}`);
    const key = `${ep.method} ${normalisePath(ep.path)}`;
    if (seen.has(key)) out.push(`${at} is listed twice. Only the first one answers.`);
    seen.add(key);
    if (!Number.isInteger(ep.status) || ep.status < 200 || ep.status > 599) out.push(`${at}: the status must be between 200 and 599.`);
    if (byteLength(ep.body) > lim.body) out.push(`${at}: the body is over ${Math.round(lim.body / 1024)} KB.`);
    if (ep.delay_ms < 0 || ep.delay_ms > lim.delay) out.push(`${at}: the delay can be 0 to ${lim.delay} ms.`);
    const names = Object.keys(ep.headers);
    if (names.length > 20) out.push(`${at}: at most 20 headers.`);
    for (const n of names) {
      const low = n.toLowerCase();
      if (!HEADER_NAME.test(n)) out.push(`${at}: header name not allowed: ${n}`);
      else if (FORBIDDEN.has(low) || low.startsWith('access-control-')) out.push(`${at}: the ${n} header is set by the mock server.`);
      else if (where === 'hosted' && HOSTED_FORBIDDEN.has(low)) out.push(`${at}: the ${n} header is not allowed on a shareable mock.`);
      if (/[\r\n]/.test(ep.headers[n]) || ep.headers[n].length > 1000) out.push(`${at}: the value of ${n} is too long or has a line break.`);
    }
  });
  if (where === 'hosted' && byteLength(JSON.stringify(d)) > LIMITS.hosted.total) out.push(`The whole mock is over ${LIMITS.hosted.total / 1024} KB.`);
  return out;
}

/** Notes that do not stop saving: a JSON body that is not valid JSON once templates are filled in. */
export function bodyWarning(ep: MockEndpoint): string {
  if (ep.content_type !== 'json' || !ep.body.trim()) return '';
  const filled = ep.body.replace(/\{\{[^}]*\}\}/g, '0');
  try { JSON.parse(filled); return ''; } catch (e) { return `The body is not valid JSON: ${(e as Error).message}`; }
}

export function headersToText(h: Record<string, string>): string {
  return Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\n');
}
export function textToHeaders(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const k = line.slice(0, i).trim(), v = line.slice(i + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

/** An address that reaches the endpoint, with :params as 1 and * as "example". */
export function exampleUrl(base: string, ep: MockEndpoint): string {
  const path = segments(ep.path).map((s) => (s === '*' ? 'example' : s.startsWith(':') ? '1' : s)).join('/');
  return `${base.replace(/\/+$/, '')}/${path}`;
}

export function curlFor(url: string, ep: MockEndpoint): string {
  const m = ep.method === 'ANY' ? 'GET' : ep.method;
  const data = ['POST', 'PUT', 'PATCH'].includes(m) ? ` -H 'Content-Type: application/json' -d '{"name": "Ann"}'` : '';
  return `curl -i${m === 'GET' ? '' : ` -X ${m}`} '${url}'${data}`;
}

/** The content type of a response, as one of the kinds a mock may answer with. */
export function kindOf(contentType: string, body: string): ContentKind {
  const ct = contentType.toLowerCase();
  if (ct.includes('json')) return 'json';
  if (ct.includes('xml')) return 'xml';
  if (ct.includes('csv')) return 'csv';
  if (!ct) { try { JSON.parse(body); return 'json'; } catch { /* not JSON */ } }
  return 'text';
}

/** An endpoint that answers like a response seen in the API client. */
export function endpointFromExchange(x: { method?: string; url?: string; status?: number; headers?: [string, string][]; body?: string }): MockEndpoint {
  let path = '/';
  const url = (x.url ?? '').trim().replace(/[?#].*$/, '');
  try { path = new URL(url).pathname; } catch { path = url.replace(/^[a-z]+:\/\/[^/]*/i, '').replace(/^\{\{[^}]+\}\}/, '') || '/'; }
  path = '/' + segments(path).map((s) => {
    let d = s; try { d = decodeURIComponent(s); } catch { /* keep */ }
    return /^\{\{\s*(\w+)\s*\}\}$/.test(d) ? `:${d.replace(/[{}\s]/g, '')}` : LITERAL.test(d) ? d : ':param';
  }).join('/');
  const method = (METHODS as readonly string[]).includes((x.method ?? '').toUpperCase()) ? (x.method!.toUpperCase() as MockMethod) : 'GET';
  const ct = x.headers?.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
  const body = (x.body ?? '').slice(0, LIMITS.hosted.body);
  const keep: Record<string, string> = {};
  for (const [k, v] of x.headers ?? []) {
    const low = k.toLowerCase();
    if (/^(x-|etag$|cache-control$|retry-after$)/.test(low) && !FORBIDDEN.has(low) && !low.startsWith('access-control-') && HEADER_NAME.test(k) && Object.keys(keep).length < 10) keep[k] = v.slice(0, 1000);
  }
  const status = x.status && x.status >= 200 && x.status <= 599 ? x.status : 200;
  return newEndpoint({ method, path: pathError(path) ? '/' : path, status, content_type: kindOf(ct, body), headers: keep, body: status === 204 ? '' : body });
}

// ---- handing a response over from the API client ----

let pending: MockEndpoint | null = null;
export const setPendingEndpoint = (ep: MockEndpoint | null) => { pending = ep; };
export const takePendingEndpoint = (): MockEndpoint | null => { const p = pending; pending = null; return p; };

// ---- local mocks: the engine on this computer ----

const draftBody = (d: MockDraft) => ({ name: d.name.trim(), endpoints: d.endpoints.map((e) => ({ ...e, path: normalisePath(e.path) })) });

export const local = {
  base: (m: LocalMock) => `${backendUrl()}${m.path}`,
  async list(): Promise<LocalMock[]> { return (await api.json<{ mocks: LocalMock[] }>('GET', '/studio/mock/_manage/mocks')).mocks; },
  async create(d: MockDraft, enabled: boolean, expiresAt: string | null): Promise<LocalMock> {
    return api.json('POST', '/studio/mock/_manage/mocks', { ...draftBody(d), enabled, expires_at: expiresAt });
  },
  async update(id: string, d: MockDraft, enabled: boolean, expiresAt: string | null): Promise<LocalMock> {
    return api.json('PUT', `/studio/mock/_manage/mocks/${id}`, { ...draftBody(d), enabled, expires_at: expiresAt });
  },
  async remove(id: string): Promise<void> { await api.json('DELETE', `/studio/mock/_manage/mocks/${id}`); },
};

/** An absolute expiry `minutes` from now, or null for '' (never). */
export const expiryFromChoice = (choice: string, now = Date.now()): string | null =>
  choice ? new Date(now + Number(choice) * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z') : null;

// ---- shareable mocks: the licence server ----

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
export const MOCK_SERVER = (env.VITE_MOCK_API_URL ?? 'https://api.thedevvy.com').replace(/\/+$/, '');
const KEY_HOSTED = 'devvy:mock-api:hosted';

export function loadHosted(): HostedMock[] {
  try { const v = JSON.parse(localStorage.getItem(KEY_HOSTED) ?? '[]'); return Array.isArray(v) ? v.filter((m) => m && m.id && m.token) : []; } catch { return []; }
}
export function saveHosted(list: HostedMock[]) {
  try { localStorage.setItem(KEY_HOSTED, JSON.stringify(list)); } catch { /* storage full or blocked */ }
}
export const isPast = (iso: string | null | undefined, now = Date.now()) => !!iso && Date.parse(iso) <= now;

async function hostedCall<T>(method: string, path: string, token?: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${MOCK_SERVER}/api/licensing${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Could not reach the mock server. Check your internet connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(typeof data?.detail === 'string' ? data.detail : `${res.status} ${res.statusText}`), { status: res.status });
  return data as T;
}

export const hosted = {
  create: (d: MockDraft, minutes: string) => hostedCall<HostedMock>('POST', '/mocks', undefined, { ...draftBody(d), expires_in_minutes: Number(minutes) }),
  /** minutes '' keeps the current expiry. */
  update: (m: HostedMock, d: MockDraft, minutes: string) => hostedCall<Omit<HostedMock, 'token'>>('PUT', `/mocks/${m.id}`, m.token, { ...draftBody(d), ...(minutes ? { expires_in_minutes: Number(minutes) } : {}) }),
  get: (m: HostedMock) => hostedCall<Omit<HostedMock, 'token'>>('GET', `/mocks/${m.id}`, m.token),
  remove: (m: HostedMock) => hostedCall<{ ok: boolean }>('DELETE', `/mocks/${m.id}`, m.token),
};

export function timeLeft(iso: string | null, now = Date.now()): string {
  if (!iso) return 'No expiry';
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return 'Expired';
  const min = Math.round(ms / 60_000);
  if (min < 60) return `Expires in ${Math.max(1, min)} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `Expires in ${h} h`;
  return `Expires in ${Math.round(h / 24)} days`;
}
