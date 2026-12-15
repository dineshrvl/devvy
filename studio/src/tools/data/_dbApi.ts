/**
 * Calls to the engine's Database Studio routes (backend/studio/db_routes.py) and add-on routes
 * (backend/studio/addons_routes.py). The engine key is added by the app's fetch wrapper.
 */
import { backendUrl } from '~/platform/api';
import { engineConnection, type DbConnection, type QueryAnswer, type Secrets, type TreeNode } from './_dbModel';

export class DbApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const base = () => `${backendUrl()}/api/studio`;

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, {
      method, signal, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new DbApiError('The Devvy engine cannot be reached. Database Studio needs the engine, which the desktop app and the VS Code extension start.', 0);
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const d = (data as { detail?: unknown } | null)?.detail;
    const msg = typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => (x as { msg?: string }).msg ?? '').join('; ') : text.slice(0, 300) || res.statusText;
    throw new DbApiError(msg || `The engine answered ${res.status}.`, res.status);
  }
  return data as T;
}

export type Available = Record<string, boolean | 'addon'>;
export const providers = () => call<{ available: Available }>('GET', '/db/providers').then((r) => r.available);

/** `legacy` (macOS): passwords an older version kept in the keychain wait for Unlock or Start fresh. */
export interface SecretState { has: Record<string, boolean>; kind?: string; persistent?: boolean; stored?: string; keychain?: string; message?: string; legacy?: boolean }
export const getSecrets = (id: string) => call<SecretState>('GET', `/db/secrets/${encodeURIComponent(id)}`);
/** Store (non-empty values) and remove (names in `remove`) a connection's passwords and keys. */
export const putSecrets = (id: string, put: Secrets, remove: string[] = []) =>
  call<SecretState>('PUT', `/db/secrets/${encodeURIComponent(id)}`, { put, delete: remove });
export const deleteSecrets = (id: string) => call<{ ok: boolean }>('DELETE', `/db/secrets/${encodeURIComponent(id)}`);
export const copySecrets = (from: string, to: string) => call<SecretState>('POST', `/db/secrets/${encodeURIComponent(from)}/copy`, { to });

export interface TestAnswer { ok: boolean; version: string; ms: number; tunnel: boolean }
export const testConnection = (c: DbConnection, secrets: Secrets = {}) =>
  call<TestAnswer>('POST', '/db/test', { connection: engineConnection(c), secrets });

export const tree = (sessionId: string, c: DbConnection, path: string[]) =>
  call<{ nodes: TreeNode[] }>('POST', '/db/tree', { sessionId, connection: engineConnection(c), path }).then((r) => r.nodes);

export interface QueryRequest { sessionId: string; queryId: string; connection: DbConnection; sql: string; limit: number; timeout: number; confirmed?: boolean; explain?: boolean }
export const query = (q: QueryRequest) =>
  call<QueryAnswer>('POST', '/db/query', { ...q, connection: engineConnection(q.connection) });

export const cancel = (queryId: string) => call<{ ok: boolean }>('POST', '/db/cancel', { queryId }).catch(() => ({ ok: false }));
/** Close a tab's connection (sessionId) or every open connection of a saved connection (connectionId). Never fails. */
export const close = (b: { sessionId?: string; connectionId?: string }) =>
  call<{ closed: number }>('POST', '/db/close', b).catch(() => ({ closed: 0 }));

export interface Addon { name: string; title: string; version: string; licence: string; purpose: string; state: 'installed' | 'bundled' | 'not-installed' | 'downloading' | 'failed' | 'unavailable' | string; size: number | null; platform: string; done: number; total: number; error: string }
export const addon = (name: string) => call<Addon>('GET', `/addons/${encodeURIComponent(name)}`);
export const installAddon = (name: string) => call<Addon>('POST', `/addons/${encodeURIComponent(name)}/install`);
