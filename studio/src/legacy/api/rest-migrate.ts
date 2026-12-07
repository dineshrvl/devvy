/**
 * API Client: bringing over what the old HTTP Client screen stored. The two screens were merged;
 * on first load the HTTP Client's collections, history and last open request are moved into this
 * screen's collection and history once. Also reads the HTTP Client's own export files
 * ({ devvy: 'http-collections' }) for the Import button.
 *
 * Nothing secret is carried over: header and parameter values with credential names go through
 * splitSecrets, and auth fields (token, password, API key, client secret) are kept only when they
 * are a {{variable}} reference. Literal ones are counted so the screen can say so.
 */
import {
  defaultState, emptyRow, isReference, paramsFromUrl, rid, splitSecrets, urlWithParams, extractRules,
  type AuthType, type BodyType, type RequestState, type Row, type Secrets,
} from './rest-model';
import { authRefsOf, historyEntry, loadCollection, loadHistory, saveCollection, saveHistory, type HistoryEntry, type LocalCollection, type SavedRequest } from './rest-io';

/** Where the HTTP Client kept its data. */
export const HTTP_CLIENT_KEYS = {
  request: 'devvy:http-client:request', history: 'devvy:http-client:history',
  collections: 'devvy:http-client:collections', ui: 'devvy:http-client:ui',
} as const;
/** Set once the move is done, so it never runs twice. */
export const MIGRATED_KEY = 'devvy:rest:migrated-http-client';
/** The HTTP Client's start-up request; not worth keeping when it was never changed. */
const HTTP_CLIENT_DEFAULT_URL = 'https://httpbin.org/get';

type Pair = { on?: boolean; key?: string; value?: string; type?: 'text' | 'file'; fileName?: string; contentType?: string };
/** The HTTP Client's request (every field optional: it may be from any version of that screen). */
export interface HttpClientState {
  method?: string; url?: string; params?: Pair[]; headers?: Pair[]; bodyType?: string; body?: string; form?: Pair[];
  auth?: string; token?: string; user?: string; pass?: string; keyName?: string; keyValue?: string; keyIn?: 'header' | 'query';
  timeout?: number; follow?: boolean; verifyTls?: boolean; rawType?: string; multipart?: Pair[];
  gqlQuery?: string; gqlVars?: string; gqlOp?: string; binName?: string; binType?: string;
  tokenUrl?: string; clientId?: string; clientSecret?: string; scope?: string; audience?: string; clientAuth?: 'basic' | 'body';
  extract?: unknown[];
}

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const toRows = (list: Pair[] | undefined, multipart = false): Row[] => (Array.isArray(list) ? list : [])
  .filter((p) => p && typeof p === 'object' && (str(p.key) || str(p.value) || p.fileName))
  .map((p) => ({ id: rid(), key: str(p.key), value: p.type === 'file' ? '' : str(p.value), enabled: p.on !== false,
    ...(multipart ? { kind: p.type === 'file' ? 'file' as const : 'text' as const, ...(p.fileName ? { fileName: p.fileName } : {}), ...(p.contentType ? { contentType: p.contentType } : {}) } : {}) }));
const withBlank = (list: Row[]) => [...list, emptyRow()];
const BODY: Record<string, BodyType> = { none: 'none', json: 'json', text: 'text', xml: 'xml', form: 'form', multipart: 'multipart', graphql: 'graphql', binary: 'binary' };
const AUTH: Record<string, AuthType> = { none: 'none', bearer: 'bearer', basic: 'basic', apikey: 'apikey', oauth2: 'oauth2' };

/**
 * One HTTP Client request as a request of this screen, and its auth secrets. `secrets` may hold
 * literal values; callers keep only references (authRefsOf) and count the rest.
 */
export function fromHttpClient(c: HttpClientState, name = ''): { request: RequestState; secrets: Partial<Secrets> } {
  const s = defaultState();
  s.name = name;
  s.method = (str(c.method) || 'GET').toUpperCase();
  // The HTTP Client kept parameters apart from the URL; here they are kept in step with its query.
  const base = str(c.url);
  const params = [...paramsFromUrl(base).filter((r) => r.key || r.value), ...toRows(c.params)];
  s.params = withBlank(params);
  s.url = urlWithParams(base, params);
  const headers = toRows(c.headers);
  const hasHeader = (n: string) => headers.some((h) => h.enabled && h.key.toLowerCase() === n.toLowerCase());
  s.bodyType = BODY[str(c.bodyType)] ?? 'json';
  s.bodyContent = str(c.body);
  s.form = withBlank(toRows(c.form));
  s.multipart = withBlank(toRows(c.multipart, true));
  s.graphqlQuery = str(c.gqlQuery) || s.graphqlQuery;
  s.graphqlVariables = str(c.gqlVars).trim() || '{}';
  s.graphqlOperation = str(c.gqlOp);
  s.binaryName = str(c.binName);
  // The HTTP Client chose the Content-Type of a raw text body or a file in the Body tab; here it is a header.
  const type = s.bodyType === 'text' && c.rawType && c.rawType !== 'text/plain' ? c.rawType : s.bodyType === 'binary' && c.binType ? c.binType : '';
  if (type && !hasHeader('Content-Type')) headers.push({ id: rid(), key: 'Content-Type', value: type, enabled: true });
  s.headers = withBlank(headers);
  s.authType = AUTH[str(c.auth)] ?? 'none';
  const m = s.authMeta;
  m.username = str(c.user);
  if (c.keyName) m.keyName = str(c.keyName);
  m.keyIn = c.keyIn === 'query' ? 'query' : 'header';
  m.tokenUrl = str(c.tokenUrl); m.clientId = str(c.clientId); m.scope = str(c.scope); m.audience = str(c.audience);
  m.clientAuth = c.clientAuth === 'body' ? 'body' : 'basic';
  m.grant = 'client_credentials';
  s.options = { ...s.options, timeout: Math.min(300, Math.max(1, Number(c.timeout) || 30)), follow: c.follow !== false, verifyTls: c.verifyTls !== false };
  s.extract = extractRules(c.extract).filter((r) => r.name.trim() || r.expr.trim());
  const secrets: Partial<Secrets> = {};
  if (c.token) secrets.token = str(c.token);
  if (c.pass) secrets.password = str(c.pass);
  if (c.keyValue) secrets.apiKey = str(c.keyValue);
  if (c.clientSecret) secrets.clientSecret = str(c.clientSecret);
  return { request: s, secrets };
}

/** How many literal secrets a request carries: auth fields that are not references, and sensitive rows. */
function droppedSecrets(request: RequestState, secrets: Partial<Secrets>): number {
  const auth = Object.values(secrets).filter((v) => typeof v === 'string' && v && !isReference(v)).length;
  return auth + Object.keys(splitSecrets(request).rowSecrets).length;
}
function savedFrom(c: HttpClientState, name: string, folderId: string | null): { saved: SavedRequest; dropped: number } {
  const { request, secrets } = fromHttpClient(c, name);
  const refs = authRefsOf(secrets);
  return {
    saved: { id: rid(), folderId, name, request: splitSecrets(request).stored, ...(Object.keys(refs).length ? { authRefs: refs } : {}) },
    dropped: droppedSecrets(request, secrets),
  };
}

export interface HttpClientImport { collection: LocalCollection; history: HistoryEntry[]; requests: number; secrets: number }

/** The HTTP Client's collections (and optionally its history and last request) as folders, requests and history entries of this screen. */
export function convertHttpClient(data: { collections?: unknown; history?: unknown; draft?: unknown }, takenFolderNames: string[] = []): HttpClientImport {
  const collection: LocalCollection = { folders: [], requests: [] };
  const taken = new Set(takenFolderNames.map((n) => n.toLowerCase()));
  const folderName = (want: string) => {
    let name = want.trim() || 'HTTP Client'; let n = 2;
    if (taken.has(name.toLowerCase())) name = `${want.trim() || 'HTTP Client'} (HTTP Client)`;
    while (taken.has(name.toLowerCase())) name = `${want.trim() || 'HTTP Client'} (HTTP Client ${n++})`;
    taken.add(name.toLowerCase());
    return name;
  };
  let secrets = 0;
  for (const col of Array.isArray(data.collections) ? data.collections : []) {
    if (!col || typeof col !== 'object') continue;
    const folder = { id: rid(), name: folderName(str((col as any).name) || 'HTTP Client') };
    collection.folders.push(folder);
    for (const q of Array.isArray((col as any).requests) ? (col as any).requests : []) {
      if (!q || typeof q !== 'object' || !q.state || typeof q.state !== 'object') continue;
      const { saved, dropped } = savedFrom(q.state, str(q.name) || 'Request', folder.id);
      collection.requests.push(saved); secrets += dropped;
    }
  }
  // The request that was open in the HTTP Client, unless it was never changed or is already saved.
  const draft = data.draft as HttpClientState | undefined;
  if (draft && typeof draft === 'object' && str(draft.url) && str(draft.url) !== HTTP_CLIENT_DEFAULT_URL) {
    const same = (a: RequestState, b: RequestState) => a.method === b.method && a.url === b.url && a.bodyContent === b.bodyContent;
    const { saved, dropped } = savedFrom(draft, 'Last open request (HTTP Client)', null);
    if (!collection.requests.some((r) => same(r.request, saved.request))) {
      const folder = collection.folders[0] ?? { id: rid(), name: folderName('HTTP Client') };
      if (!collection.folders.length) collection.folders.push(folder);
      collection.requests.push({ ...saved, folderId: folder.id }); secrets += dropped;
    }
  }
  const history: HistoryEntry[] = [];
  for (const h of Array.isArray(data.history) ? data.history : []) {
    if (!h || typeof h !== 'object' || !h.state || typeof h.state !== 'object') continue;
    const { request } = fromHttpClient(h.state);
    history.push(historyEntry(request, { status: Number(h.status) || 0, elapsed: Number(h.elapsed) || 0, size: Number(h.size) || 0 }, Number(h.at) || Date.now()));
  }
  return { collection, history, requests: collection.requests.length, secrets };
}

/** Read the HTTP Client's export file ({ devvy: 'http-collections' }). Returns null for any other file. */
export function importHttpClientExport(doc: any): HttpClientImport | null {
  if (!doc || typeof doc !== 'object' || doc.devvy !== 'http-collections' || !Array.isArray(doc.collections)) return null;
  return convertHttpClient({ collections: doc.collections });
}

const readJson = (key: string): unknown => { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : undefined; } catch { return undefined; } };

/**
 * Move the HTTP Client's stored data into this screen's collection and history, once. Returns what
 * was moved, or null when there was nothing to do (already done, or nothing stored). The old keys
 * are removed only after the new data was written; if writing fails, the next load tries again.
 */
export function migrateHttpClient(): HttpClientImport | null {
  try { if (localStorage.getItem(MIGRATED_KEY)) return null; } catch { return null; }
  const done = () => { try { localStorage.setItem(MIGRATED_KEY, new Date().toISOString()); } catch { /* ignore */ } };
  const data = { collections: readJson(HTTP_CLIENT_KEYS.collections), history: readJson(HTTP_CLIENT_KEYS.history), draft: readJson(HTTP_CLIENT_KEYS.request) };
  const current = loadCollection();
  const moved = convertHttpClient(data, current.folders.map((f) => f.name));
  const any = moved.collection.folders.length > 0 || moved.history.length > 0;
  if (any) {
    if (moved.collection.folders.length && !saveCollection({ folders: [...current.folders, ...moved.collection.folders], requests: [...current.requests, ...moved.collection.requests] })) return null;
    if (moved.history.length) saveHistory([...loadHistory(), ...moved.history].sort((a, b) => b.at - a.at));
  }
  for (const key of Object.values(HTTP_CLIENT_KEYS)) { try { localStorage.removeItem(key); } catch { /* ignore */ } }
  done();
  return any ? moved : null;
}
