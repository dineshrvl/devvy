/**
 * Favourites and the API Client's collection, kept in step between the sidebar and every Devvy tab.
 *
 * Each webview page keeps its own copy (studio/src/platform/hostSync.ts): the app's favourites, and the
 * collection of saved requests and gRPC steps in its local storage. The extension keeps the one that
 * counts in its global state, so the sidebar can list them with no tab open:
 * - A page sends its copy when it starts (`initial`). The first time a page's storage meets the
 *   extension (`fresh`), the two are merged, so nothing saved before is lost; afterwards the
 *   extension's copy wins and goes back in the reply.
 * - A page sends every change made in it; the extension keeps it, tells the sidebar and passes it to
 *   the other pages.
 *
 * Kept free of the `vscode` module so it can be tested on its own.
 */
import { FAVORITES_KEY } from './browse';
import type { ToApp } from './protocol';

export const COLLECTION_STATE_KEY = 'devvy.apiCollection';

/** VS Code's Memento, as far as the hub needs it. */
export interface Memento {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): PromiseLike<void>;
}

export interface CollectionFolder { id: string; name: string }
/** A saved request (legacy/api/rest-io.ts SavedRequest). `request` carries method, url and name for every kind. */
export interface SavedRequest {
  id: string; folderId: string | null; name: string;
  /** Absent: HTTP (REST or GraphQL). */
  kind?: 'http' | 'grpc' | 'ws' | 'sse';
  request?: { method?: string; url?: string; [k: string]: unknown };
  payload?: { service?: string; method?: string; serverUrl?: string; [k: string]: unknown };
  [k: string]: unknown;
}
export interface ApiCollection { folders: CollectionFolder[]; requests: SavedRequest[] }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The collection in a value from a page or the global state; anything malformed is dropped. */
export function cleanCollection(v: unknown): ApiCollection {
  const c = isObj(v) ? v : {};
  const folders = (Array.isArray(c.folders) ? c.folders : [])
    .filter((f): f is CollectionFolder => isObj(f) && typeof f.id === 'string' && typeof f.name === 'string');
  const requests = (Array.isArray(c.requests) ? c.requests : [])
    .filter((r): r is SavedRequest => isObj(r) && typeof r.id === 'string' && typeof r.name === 'string')
    .map((r) => ({ ...r, folderId: typeof r.folderId === 'string' ? r.folderId : null }));
  return { folders, requests };
}

/** `first` with whatever only `second` has added after it (by id): for merging two copies once. */
export function mergeCollections(first: ApiCollection, second: ApiCollection): ApiCollection {
  const fIds = new Set(first.folders.map((f) => f.id));
  const rIds = new Set(first.requests.map((r) => r.id));
  return {
    folders: [...first.folders, ...second.folders.filter((f) => !fIds.has(f.id))],
    requests: [...first.requests, ...second.requests.filter((r) => !rIds.has(r.id))],
  };
}

/** `first`, then what only `second` has, without repeats. */
export function mergeLists(first: readonly string[], second: readonly string[]): string[] {
  return [...new Set([...first, ...second])];
}

const strings = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What a page sends: its copy, whether it is starting, and whether its storage never met the extension. */
export interface SyncParams { initial?: boolean; fresh?: boolean }

/**
 * Which copy to keep when a page sends its own. `stored` is undefined when the extension never kept one.
 */
export function resolveIncoming<T>(stored: T | undefined, incoming: T, p: SyncParams, merge: (a: T, b: T) => T): T {
  if (!p.initial) return incoming;
  if (stored === undefined) return incoming;
  return p.fresh ? merge(stored, incoming) : stored;
}

export class SyncHub {
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly memento: Memento,
    /** Send a message to every Devvy page but `except` (the one a change came from). */
    private readonly broadcast: (msg: ToApp, except?: unknown) => void,
  ) {}

  onDidChange(fn: () => void): { dispose(): void } {
    this.listeners.add(fn);
    return { dispose: () => { this.listeners.delete(fn); } };
  }

  get favorites(): string[] { return strings(this.memento.get(FAVORITES_KEY)) ?? []; }
  get collection(): ApiCollection { return cleanCollection(this.memento.get(COLLECTION_STATE_KEY)); }

  /** A page sent its favourites: the list it should have is returned (and the others are told). */
  async favoritesFromApp(params: Record<string, unknown>, source?: unknown): Promise<string[]> {
    const incoming = strings(params.list) ?? [];
    const next = resolveIncoming(strings(this.memento.get(FAVORITES_KEY)), incoming, params as SyncParams, mergeLists);
    await this.setFavorites(next, source);
    return next;
  }

  /** The favourites changed (in the sidebar, or a page: `source`, which is not told). */
  async setFavorites(list: string[], source?: unknown) {
    if (same(list, this.memento.get(FAVORITES_KEY))) return;
    await this.memento.update(FAVORITES_KEY, list);
    this.broadcast({ type: 'favorites', list }, source);
    this.changed();
  }

  /** A page sent its collection: the collection it should have is returned (and the others are told). */
  async collectionFromApp(params: Record<string, unknown>, source?: unknown): Promise<ApiCollection> {
    const raw = this.memento.get(COLLECTION_STATE_KEY);
    const next = resolveIncoming(raw === undefined ? undefined : cleanCollection(raw), cleanCollection(params.collection), params as SyncParams, mergeCollections);
    if (!same(next, raw)) {
      await this.memento.update(COLLECTION_STATE_KEY, next);
      this.broadcast({ type: 'collection', collection: next }, source);
      this.changed();
    }
    return next;
  }

  private changed() { for (const l of this.listeners) l(); }
}

/* ---------------------------------------- the sidebar's Collections view ---------------------------------------- */

/** The screen a saved request opens in. */
export const screenForRequest = (r: SavedRequest): 'grpc-tester' | 'rest-api-tester' => (r.kind === 'grpc' ? 'grpc-tester' : 'rest-api-tester');

/** One line about a saved request: its method and address, or the gRPC service and method. */
export function describeRequest(r: SavedRequest): string {
  if (r.kind === 'grpc') {
    const svc = [r.payload?.service, r.payload?.method].filter(Boolean).join('/');
    return ['gRPC', svc || r.payload?.serverUrl || ''].filter(Boolean).join(' ');
  }
  const method = r.kind === 'ws' ? 'WS' : r.kind === 'sse' ? 'SSE' : String(r.request?.method ?? 'GET');
  return [method, String(r.request?.url ?? '')].filter(Boolean).join(' ');
}

export interface CollectionGroup { folder: CollectionFolder | null; requests: SavedRequest[] }

/**
 * The collection as the sidebar lists it: each folder with its requests (in the order saved), then the
 * requests in no folder (or in a folder that is gone) as a group of their own (`folder` null).
 */
export function groupCollection(c: ApiCollection): CollectionGroup[] {
  const known = new Set(c.folders.map((f) => f.id));
  const groups: CollectionGroup[] = c.folders.map((folder) => ({ folder, requests: c.requests.filter((r) => r.folderId === folder.id) }));
  const loose = c.requests.filter((r) => !r.folderId || !known.has(r.folderId));
  if (loose.length) groups.push({ folder: null, requests: loose });
  return groups;
}

/** The folder name of a request, for the quick pick. */
export function folderName(c: ApiCollection, r: SavedRequest): string | undefined {
  return r.folderId ? c.folders.find((f) => f.id === r.folderId)?.name : undefined;
}
