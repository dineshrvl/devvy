/**
 * Mock API: where mocks are kept and served.
 *
 * - On this computer: the Devvy engine (backend/studio/mock_routes.py) keeps the definitions and
 *   serves them at <engine>/api/studio/mock/<id>/<path>, with a request log. Needs the desktop app or
 *   VS Code.
 * - Shareable link: the hosted server (backend/licensing/mocks.py) serves them at
 *   <the mock server>/mock/<id>/<path> until they expire (platform/publicServers.ts: the commercial
 *   line only; the open-source line has no such server and offers mocks on this computer alone). The manage token it returns is kept
 *   on this device (KEY_HOSTED) so the mock can be changed or deleted later.
 * - Drafts: mocks not running anywhere yet (a new shareable mock before it is published, a mock
 *   opened from a saved item), kept on this device (KEY_DRAFTS).
 * - Folders of the list, on this device (KEY_FOLDERS); a mock on this computer keeps its folder in
 *   the engine too.
 *
 * Keys starting with devvy: are written through to the app's database and the VS Code extension's
 * file (platform/persist.ts), so they survive reloads and are shared by the desktop app and VS Code.
 *
 * The definitions themselves are in _mockModel.ts.
 */
import { api, backendUrl } from '~/platform/api';
import { SERVERS } from '~/platform/servers';
import { migrateDoc, newReply, newRoute, pathError, segments, isLiteral, headerNameOk, FORBIDDEN_HEADERS, toPayload, type MockDoc, type MockRoute, type Where } from './_mockModel';

// ---- version 1 endpoints: a response handed over from the API client ----

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'ANY'] as const;
export type MockMethod = (typeof METHODS)[number];
export type ContentKind = 'json' | 'text' | 'xml' | 'csv';
export interface MockEndpoint { method: MockMethod; path: string; status: number; content_type: ContentKind; headers: Record<string, string>; body: string; delay_ms: number; note: string }

export const newEndpoint = (patch: Partial<MockEndpoint> = {}): MockEndpoint => ({
  method: 'GET', path: '/hello', status: 200, content_type: 'json', headers: {}, body: '{\n  "message": "Hello"\n}', delay_ms: 0, note: '', ...patch,
});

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
    return /^\{\{\s*(\w+)\s*\}\}$/.test(d) ? `:${d.replace(/[{}\s]/g, '')}` : isLiteral(d) ? d : ':param';
  }).join('/');
  const method = (METHODS as readonly string[]).includes((x.method ?? '').toUpperCase()) ? (x.method!.toUpperCase() as MockMethod) : 'GET';
  const ct = x.headers?.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
  const body = (x.body ?? '').slice(0, 64 * 1024);
  const keep: Record<string, string> = {};
  for (const [k, v] of x.headers ?? []) {
    const low = k.toLowerCase();
    if (/^(x-|etag$|cache-control$|retry-after$)/.test(low) && !FORBIDDEN_HEADERS.has(low) && !low.startsWith('access-control-') && headerNameOk(k) && Object.keys(keep).length < 10) keep[k] = v.slice(0, 1000);
  }
  const status = x.status && x.status >= 200 && x.status <= 599 ? x.status : 200;
  return newEndpoint({ method, path: pathError(path) ? '/' : path, status, content_type: kindOf(ct, body), headers: keep, body: status === 204 ? '' : body });
}

/** A version 1 endpoint as a route with one response. */
export const routeFromEndpoint = (ep: MockEndpoint): MockRoute => newRoute({
  method: ep.method, path: ep.path, note: ep.note,
  responses: [newReply({ default: true, status: ep.status, content_type: ep.status === 204 && !ep.body ? 'empty' : ep.content_type, headers: ep.headers, body: ep.body, delay_ms: ep.delay_ms })],
});

let pending: MockEndpoint | null = null;
export const setPendingEndpoint = (ep: MockEndpoint | null) => { pending = ep; };
export const takePendingEndpoint = (): MockEndpoint | null => { const p = pending; pending = null; return p; };

// ---- mocks on this computer: the engine ----

export interface LocalRecord {
  id: string; name: string; enabled: boolean; expires_at: string | null; expired: boolean; path: string; folder: string | null;
  created_at: string; updated_at: string; routes?: unknown[]; endpoints?: unknown[]; env?: unknown; settings?: unknown;
}
export interface LogEntry {
  seq: number; at: string; method: string; path: string; status: number; ms: number; reason: string;
  route_index: number; route: string; route_id: string; response_index: number; response: string; response_id: string;
}
export interface LocalMeta { enabled: boolean; expires_at: string | null; folder: string | null }

export const local = {
  base: (m: Pick<LocalRecord, 'path'>) => `${backendUrl()}${m.path}`,
  async list(): Promise<LocalRecord[]> { return (await api.json<{ mocks: LocalRecord[] }>('GET', '/studio/mock/_manage/mocks')).mocks; },
  async create(d: MockDoc, meta: LocalMeta): Promise<LocalRecord> { return api.json('POST', '/studio/mock/_manage/mocks', { ...toPayload(d), ...meta }); },
  async update(id: string, d: MockDoc, meta: LocalMeta): Promise<LocalRecord> { return api.json('PUT', `/studio/mock/_manage/mocks/${id}`, { ...toPayload(d), ...meta }); },
  async remove(id: string): Promise<void> { await api.json('DELETE', `/studio/mock/_manage/mocks/${id}`); },
  async logs(id: string, after: number): Promise<{ entries: LogEntry[]; last: number }> { return api.json('GET', `/studio/mock/_manage/mocks/${id}/logs?after=${after}`); },
  async clearLogs(id: string): Promise<void> { await api.json('DELETE', `/studio/mock/_manage/mocks/${id}/logs`); },
};

/** An absolute expiry `minutes` from now, or null for '' (never). */
export const expiryFromChoice = (choice: string, now = Date.now()): string | null =>
  choice ? new Date(now + Number(choice) * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z') : null;

// ---- shareable mocks: the hosted server ----

export const MOCK_SERVER = SERVERS.mockApi;
/** False in the open-source line: no shareable mocks, and no request to a mock server. */
export const SHAREABLE_MOCKS = !!MOCK_SERVER;
export const KEY_HOSTED = 'devvy:mock-api:hosted';
export const KEY_DRAFTS = 'devvy:mock-api:drafts';
export const KEY_FOLDERS = 'devvy:mock-api:folders';

/** A shareable mock as this device keeps it: the server's answer, its token, and the folder it is in. */
export interface HostedRecord {
  id: string; url: string; token: string; expires_at: string; created_at: string; updated_at: string; name: string;
  routes?: unknown[]; endpoints?: unknown[]; env?: unknown; settings?: unknown; folder?: string | null;
}
/** A mock that does not run anywhere yet. */
export interface Draft { id: string; where: Where; folder: string | null; doc: MockDoc; created_at: string }
export interface Folder { id: string; name: string }

/** Minutes. Shareable mocks always expire; 7 days unless chosen otherwise. */
export const HOSTED_EXPIRY = [
  { value: '60', label: '1 hour' }, { value: '1440', label: '1 day' }, { value: '10080', label: '7 days' }, { value: '43200', label: '30 days' },
];
export const DEFAULT_HOSTED_EXPIRY = '10080';

function readList<T>(key: string, ok: (v: Record<string, unknown>) => boolean): T[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((m) => m && typeof m === 'object' && ok(m)) : [];
  } catch { return []; }
}
function writeList(key: string, list: unknown[]) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* storage full or blocked */ }
}
export const loadHosted = () => readList<HostedRecord>(KEY_HOSTED, (m) => !!m.id && !!m.token);
export const saveHosted = (list: HostedRecord[]) => writeList(KEY_HOSTED, list);
export const loadDrafts = () => readList<Draft>(KEY_DRAFTS, (m) => typeof m.id === 'string' && !!m.doc).map((d) => ({ ...d, where: d.where === 'local' ? 'local' as const : 'hosted' as const, doc: migrateDoc(d.doc) }));
export const saveDrafts = (list: Draft[]) => writeList(KEY_DRAFTS, list);
export const loadFolders = () => readList<Folder>(KEY_FOLDERS, (m) => typeof m.id === 'string' && typeof m.name === 'string');
export const saveFolders = (list: Folder[]) => writeList(KEY_FOLDERS, list);
export const isPast = (iso: string | null | undefined, now = Date.now()) => !!iso && Date.parse(iso) <= now;

async function hostedCall<T>(method: string, path: string, token?: string, body?: unknown): Promise<T> {
  if (!SHAREABLE_MOCKS) throw Object.assign(new Error('This build of Devvy has no shareable mocks.'), { status: 0 });
  let res: Response;
  try {
    res = await fetch(`${MOCK_SERVER}/api/licensing${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Could not reach the mock server. Check your internet connection.'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(typeof data?.detail === 'string' ? data.detail : `${res.status} ${res.statusText}`), { status: res.status });
  return data as T;
}

export const hosted = {
  create: (d: MockDoc, minutes: string) => hostedCall<HostedRecord>('POST', '/mocks', undefined, { ...toPayload(d), expires_in_minutes: Number(minutes) }),
  /** minutes '' keeps the current expiry. */
  update: (m: Pick<HostedRecord, 'id' | 'token'>, d: MockDoc, minutes: string) =>
    hostedCall<Omit<HostedRecord, 'token'>>('PUT', `/mocks/${m.id}`, m.token, { ...toPayload(d), ...(minutes ? { expires_in_minutes: Number(minutes) } : {}) }),
  get: (m: Pick<HostedRecord, 'id' | 'token'>) => hostedCall<Omit<HostedRecord, 'token'>>('GET', `/mocks/${m.id}`, m.token),
  remove: (m: Pick<HostedRecord, 'id' | 'token'>) => hostedCall<{ ok: boolean }>('DELETE', `/mocks/${m.id}`, m.token),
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

// ---- calling a mock from the screen (Try it) ----

export const EXPLAIN_HEADER = 'x-devvy-explain';
export const MATCH_HEADER = 'x-devvy-mock-match';

export interface TryResult { status: number; ms: number; body: string; headers: [string, string][]; match: { route: number; response: number; reason: string } | null }

/** Call a mock and say which route and response answered (the servers explain when asked). */
export async function tryMock(url: string, method: string, body: string, headers: Record<string, string> = {}): Promise<TryResult> {
  const t0 = performance.now();
  const withBody = !['GET', 'HEAD'].includes(method) && body !== '';
  let r: Response;
  try {
    r = await fetch(url, { method, headers: { ...(withBody ? { 'Content-Type': 'application/json' } : {}), ...headers, [EXPLAIN_HEADER]: '1' }, body: withBody ? body : undefined });
  } catch (e) {
    throw new Error(`The mock did not answer (${(e as Error).message}). If CORS is off in Settings, web pages, this screen included, cannot read its answers.`);
  }
  const text = await r.text();
  let match: TryResult['match'] = null;
  try { const m = JSON.parse(r.headers.get(MATCH_HEADER) ?? ''); if (m && typeof m === 'object') match = { route: Number(m.route), response: Number(m.response), reason: String(m.reason ?? '') }; } catch { /* not explained */ }
  const hs: [string, string][] = [];
  r.headers.forEach((v, k) => { if (k !== MATCH_HEADER) hs.push([k, v]); });
  return { status: r.status, ms: Math.round(performance.now() - t0), body: text.slice(0, 20_000), headers: hs, match };
}
