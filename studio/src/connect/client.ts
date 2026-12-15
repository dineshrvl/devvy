/**
 * Client for the backend's cloud connection routes (/api/connect).
 *
 * Tokens never reach this code: the backend signs in, keeps refresh tokens in the OS keychain and
 * makes every provider call itself. This module only asks it to.
 */
import { backendUrl, BackendDown } from '~/platform/api';
import type {
  CloudAccount, CloudFile, FilePage, LinkSpec, ProviderConfigInput, ProviderId, ProviderInfo, Resolution, SyncLink, SyncResult,
} from './types';
import type { CloudWorkbook } from './workbook';

/** A failed call. `code` is stable ('conflict', 'not_configured', 'reconnect_required', 'not_found', ...). */
export class ConnectError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly current?: CloudFile) { super(message); this.name = 'ConnectError'; }
}
/** Where sign-ins are kept, and whether the system keychain answered ('waiting' or 'denied': offer Try again). */
/** `legacy` (macOS): sign-ins an older version kept in the keychain wait for Unlock or Start fresh. */
export interface KeyStorage { kind: string; persistent: boolean; keychain?: string; message?: string; legacy?: boolean }
export const isKeychainBlocked = (e: unknown): boolean => e instanceof ConnectError && e.code.startsWith('keychain_');
export const isConflict = (e: unknown): e is ConnectError => e instanceof ConnectError && e.code === 'conflict';

type Bytes = Uint8Array | Blob;
const part = (data: Bytes, name: string) => (data instanceof Blob ? data : new Blob([data as BlobPart]));
const qs = (params: Record<string, string | number | boolean | null | undefined>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '' && v !== false) u.set(k, String(v));
  return u.toString();
};

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${backendUrl()}/api/connect${path}`, init);
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new BackendDown();
  }
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`, code = 'error', current: CloudFile | undefined;
    try {
      const j = await res.json();
      if (typeof j?.detail === 'string') detail = j.detail;
      if (typeof j?.code === 'string') code = j.code;
      current = j?.current;
    } catch { /* not JSON */ }
    // The engine is waiting for an answer to the system's keychain prompt, or it was refused.
    const keychain = res.headers.get('x-devvy-keychain');
    if (res.status === 503 && keychain) code = `keychain_${keychain}`;
    if (res.status === 404 && code === 'error') detail = 'Cloud connections are not available in this backend. Update and restart the Devvy backend.';
    throw new ConnectError(detail, res.status, code, current);
  }
  return res;
}
const get = async <T>(path: string, signal?: AbortSignal): Promise<T> => (await call(path, { signal })).json();
const send = async <T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> =>
  (await call(path, { method, signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })).json();
const form = async <T>(path: string, fields: Record<string, string | undefined | null>, files: Record<string, { data: Bytes; name: string } | undefined> = {}, signal?: AbortSignal): Promise<T> => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) f.append(k, v);
  for (const [k, v] of Object.entries(files)) if (v) f.append(k, part(v.data, v.name), v.name);
  return (await call(path, { method: 'POST', body: f, signal })).json();
};

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface OpenedCloudFile { file: CloudFile; name: string; bytes: Uint8Array }
export interface SheetWriteResult { id: string; url: string | null; revision: string | null; cells: number; calls: number; file: CloudFile; created?: boolean }

export const connectApi = {
  // -- providers and accounts
  providers: (signal?: AbortSignal) => get<{ providers: ProviderInfo[]; storage: KeyStorage }>('/providers', signal),
  /** "Try again" after a refused or unanswered keychain prompt: the engine asks once more. */
  keychainRetry: () => send<KeyStorage>('POST', '/keychain/retry'),
  /** macOS: read what older versions kept in the keychain, once (macOS asks for the Mac password). */
  legacyUnlock: () => send<KeyStorage>('POST', '/legacy/unlock'),
  /** macOS: leave what older versions kept in the keychain; sign in again where needed. */
  legacyFresh: () => send<KeyStorage>('POST', '/legacy/fresh'),
  setConfig: (provider: ProviderId, config: ProviderConfigInput) => send<ProviderInfo>('PUT', `/providers/${provider}/config`, config),
  clearConfig: (provider: ProviderId) => send<ProviderInfo>('DELETE', `/providers/${provider}/config`),
  startSignIn: (provider: ProviderId, openBrowser: boolean) =>
    send<{ state: string; auth_url: string; opened: boolean; expires_in: number }>('POST', `/${provider}/start`, { open_browser: openBrowser }),
  flow: (state: string, signal?: AbortSignal) =>
    get<{ status: 'pending' | 'done' | 'error' | 'unknown'; error?: string | null; account_id?: string | null }>(`/flows/${encodeURIComponent(state)}`, signal),
  accounts: () => get<{ accounts: CloudAccount[] }>('/accounts'),
  disconnect: (accountId: string) => send<{ revoked: boolean; note: string; links: string[] }>('DELETE', `/accounts/${encodeURIComponent(accountId)}`),

  // -- files
  list: (account: string, opts: { folder?: string | null; page?: string | null; q?: string; recent?: boolean } = {}, signal?: AbortSignal) =>
    get<FilePage>(`/files?${qs({ account, folder: opts.folder, page: opts.page, q: opts.q, recent: opts.recent })}`, signal),
  meta: (account: string, id: string) => get<CloudFile>(`/files/meta?${qs({ account, id })}`),
  resolveLink: (url: string, account?: string) => send<{ account: string; file: CloudFile }>('POST', '/files/resolve-link', { url, account }),
  async open(account: string, id: string, exportAs?: string): Promise<OpenedCloudFile> {
    const r = await get<{ file: CloudFile; name: string; content_b64: string }>(`/files/open?${qs({ account, id, export: exportAs })}`);
    return { file: r.file, name: r.name, bytes: b64ToBytes(r.content_b64) };
  },
  download: async (account: string, id: string, exportAs?: string) => (await call(`/files/download?${qs({ account, id, export: exportAs })}`)).blob(),
  upload: (account: string, parent: string | null | undefined, name: string, data: Bytes) =>
    form<CloudFile>('/files/upload', { account, name, parent: parent || undefined }, { file: { data, name } }),
  /** Replace a file's content. With `ifRevision`, a remote change since then rejects with a 'conflict' ConnectError instead of overwriting. */
  update: (account: string, id: string, data: Bytes, ifRevision?: string | null) =>
    form<CloudFile>('/files/update', { account, id, if_revision: ifRevision || undefined }, { file: { data, name: 'content' } }),
  createFolder: (account: string, parent: string | null | undefined, name: string) => send<CloudFile>('POST', '/files/folder', { account, parent, name }),
  rename: (account: string, id: string, name: string) => send<CloudFile>('POST', '/files/rename', { account, id, name }),
  remove: (account: string, id: string) => send<{ ok: boolean; trash: boolean }>('POST', '/files/delete', { account, id }),
  share: (account: string, id: string, makePublic = false) => send<{ url: string; public: boolean }>('POST', '/files/share', { account, id, public: makePublic }),

  // -- Google file picker (grants this app access to the files the user picks)
  pickerStart: (account: string, kind: 'any' | 'sheets' | 'docs' | 'slides', openBrowser: boolean) =>
    send<{ session: string; url: string; opened: boolean; expires_in: number }>('POST', '/google/picker/start', { account, kind, open_browser: openBrowser }),
  pickerStatus: (session: string, signal?: AbortSignal) =>
    get<{ status: 'pending' | 'open' | 'done' | 'cancelled'; account: string; files: CloudFile[] }>(`/google/picker/${encodeURIComponent(session)}/status`, signal),

  // -- Google Sheets, natively
  sheetsRead: (account: string, id: string, signal?: AbortSignal) => get<{ file: CloudFile; workbook: CloudWorkbook }>(`/sheets/read?${qs({ account, id })}`, signal),
  /** Make a Google Sheet equal to `workbook` (only cells that differ are sent). Without `id`, creates a new spreadsheet. */
  sheetsWrite: (account: string, workbook: CloudWorkbook, opts: { id?: string; title?: string; parent?: string | null; ifRevision?: string | null } = {}) =>
    send<SheetWriteResult>('POST', '/sheets/write', { account, workbook, id: opts.id, title: opts.title, parent: opts.parent, if_revision: opts.ifRevision }),
  /** Send an .xlsx, .csv or .tsv file into a Google Sheet (or a new one when `id` is omitted). */
  sheetsPush: (account: string, file: { data: Bytes; name: string }, opts: { id?: string; title?: string; parent?: string | null; sheet?: string; ifRevision?: string | null } = {}) =>
    form<SheetWriteResult>('/sheets/push', { account, id: opts.id, title: opts.title, parent: opts.parent || undefined, sheet: opts.sheet, if_revision: opts.ifRevision || undefined }, { file }),

  // -- sync links
  links: (signal?: AbortSignal) => get<{ links: SyncLink[] }>('/links', signal),
  link: (id: string) => get<SyncLink>(`/links/${id}`),
  createLink: (spec: LinkSpec, content?: Bytes) =>
    form<SyncResult>('/links', { spec: JSON.stringify(spec) }, { content: content ? { data: content, name: spec.local.kind === 'app' ? spec.local.name : 'content' } : undefined }),
  linkStatus: (id: string, content?: Bytes, deep = false) =>
    form<SyncResult>(`/links/${id}/status`, { deep: deep ? 'true' : 'false' }, { content: content ? { data: content, name: 'content' } : undefined }),
  linkSync: (id: string, content?: Bytes, direction: 'both' | 'pull' | 'push' = 'both') =>
    form<SyncResult>(`/links/${id}/sync`, { direction }, { content: content ? { data: content, name: 'content' } : undefined }),
  linkResolve: (id: string, strategy: Resolution, opts: { choices?: Record<string, 'local' | 'remote'>; default?: 'local' | 'remote'; remoteRevision?: string | null; content?: Bytes } = {}) =>
    form<SyncResult>(`/links/${id}/resolve`, { strategy, choices: JSON.stringify(opts.choices ?? {}), default: opts.default, remote_revision: opts.remoteRevision || undefined },
      { content: opts.content ? { data: opts.content, name: 'content' } : undefined }),
  linkAck: (id: string, pending: string) => send<SyncLink>('POST', `/links/${id}/ack`, { pending }),
  linkSettings: (id: string, settings: { paused?: boolean; interval?: number; on_save?: boolean }) => send<SyncLink>('PATCH', `/links/${id}`, settings),
  linkDelete: (id: string) => send<{ ok: boolean }>('DELETE', `/links/${id}`),
};
export type ConnectApi = typeof connectApi;
