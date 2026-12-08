/**
 * Inside VS Code: favourites and the API Client's collection kept in step with the extension, which
 * shows them in its sidebar and passes changes on to every other Devvy tab (extension/src/sync.ts).
 *
 * Each webview keeps its own copy (the store's favourites; the collection in localStorage under
 * `devvy:rest:collection`, legacy/api/rest-io.ts). At start a page sends its copy once (`initial`),
 * marked `fresh` the first time this webview's storage meets the extension, so what was there before
 * is merged instead of replaced; afterwards the extension's copy wins and every change here is sent.
 *
 * Kept free of the legacy API code (rest-io), so the app's first chunk does not load it: the
 * collection's storage key and change event are repeated here (hostSync.test.ts checks they match).
 */
import { sharedApplying, useStore } from '~/state/store';

/** legacy/api/rest-io.ts: COLLECTION_KEY and COLLECTION_EVENT. */
export const COLLECTION_KEY = 'devvy:rest:collection';
export const COLLECTION_EVENT = 'devvy:rest:collection';
/** legacy/components/RestApiTester.jsx: GRPC_HANDOFF, read by the gRPC Tester. */
export const GRPC_HANDOFF = 'devvy:grpc:open';
/** A saved HTTP, WebSocket or SSE request for the API Client to open (RestApiTester.jsx). */
export const REST_HANDOFF = 'devvy:rest:open';
/** Set once this webview's copy was merged with the extension's (window-only: `devvy:panel:` is never mirrored). */
const SYNCED = (what: 'favorites' | 'collection') => `devvy:panel:synced:${what}`;

export interface SavedRequestLite { id: string; folderId: string | null; name: string; kind?: string; request?: Record<string, unknown>; payload?: Record<string, unknown> }
export interface CollectionData { folders: { id: string; name: string }[]; requests: SavedRequestLite[] }

/** The collection in a stored value, or an empty one. */
export function parseCollection(raw: string | null | undefined): CollectionData {
  let c: any = null;
  try { c = raw ? JSON.parse(raw) : null; } catch { c = null; }
  return {
    folders: Array.isArray(c?.folders) ? c.folders.filter((f: any) => f && typeof f.id === 'string') : [],
    requests: Array.isArray(c?.requests) ? c.requests.filter((r: any) => r && typeof r.id === 'string') : [],
  };
}

const ls = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* full */ } },
};

export interface SyncTransport {
  request<T>(method: string, params: Record<string, unknown>): Promise<T>;
}

let collectionJson: string | null = null;
let favoritesJson: string | null = null;

function applyFavorites(list: unknown) {
  if (!Array.isArray(list)) return;
  const clean = list.filter((x): x is string => typeof x === 'string');
  favoritesJson = JSON.stringify(clean);
  if (JSON.stringify(useStore.getState().favorites) !== favoritesJson) useStore.setState({ favorites: clean });
}

/** Put the extension's collection here and tell an open API Client (without sending it back). */
function applyCollection(c: unknown) {
  if (!c || typeof c !== 'object') return;
  const next = parseCollection(JSON.stringify(c));
  const json = JSON.stringify(next);
  collectionJson = json;
  if (JSON.stringify(parseCollection(ls.get(COLLECTION_KEY))) === json) return;
  ls.set(COLLECTION_KEY, json);
  try { window.dispatchEvent(new Event(COLLECTION_EVENT)); } catch { /* no window */ }
}

/** Start keeping favourites and the collection in step with the extension. */
let syncing = false;
export function startHostSync(t: SyncTransport) {
  if (syncing) return;
  syncing = true;
  // Favourites: send ours once, take the answer, then send every change made here.
  const favs = useStore.getState().favorites;
  favoritesJson = JSON.stringify(favs);
  const favFresh = ls.get(SYNCED('favorites')) !== '1';
  void t.request<{ list?: string[] }>('favorites', { list: favs, initial: true, fresh: favFresh })
    .then((r) => { ls.set(SYNCED('favorites'), '1'); applyFavorites(r?.list); }, () => undefined);
  useStore.subscribe((s, prev) => {
    if (s.favorites === prev.favorites) return;
    // Taken from another tab's saved state: that tab's change already reached the extension (an older
    // copy arriving late must not be sent back as new).
    if (sharedApplying.depth > 0) return;
    const json = JSON.stringify(s.favorites);
    if (json === favoritesJson) return;
    favoritesJson = json;
    void t.request('favorites', { list: s.favorites }).catch(() => undefined);
  });

  // The collection: the same, with changes noticed through the event rest-io fires after saving.
  const mine = parseCollection(ls.get(COLLECTION_KEY));
  collectionJson = JSON.stringify(mine);
  const colFresh = ls.get(SYNCED('collection')) !== '1';
  void t.request<{ collection?: CollectionData }>('collection', { collection: mine, initial: true, fresh: colFresh })
    .then((r) => { ls.set(SYNCED('collection'), '1'); applyCollection(r?.collection); }, () => undefined);
  window.addEventListener(COLLECTION_EVENT, () => {
    const now = parseCollection(ls.get(COLLECTION_KEY));
    const json = JSON.stringify(now);
    if (json === collectionJson) return;
    collectionJson = json;
    void t.request('collection', { collection: now }).catch(() => undefined);
  });
}

/** The extension's favourites or collection changed in another tab or its sidebar. */
export const syncIncoming = { favorites: applyFavorites, collection: applyCollection };

/**
 * Open a saved request of the collection in this tab: a gRPC step in the gRPC Tester, anything else
 * in the API Client. The screen reads it from session storage when it mounts, or at once if it is open.
 */
export function openSavedItem(id: string): 'grpc' | 'rest' | undefined {
  const item = parseCollection(ls.get(COLLECTION_KEY)).requests.find((r) => r.id === id);
  if (!item) return undefined;
  const grpc = item.kind === 'grpc';
  const key = grpc ? GRPC_HANDOFF : REST_HANDOFF;
  try { sessionStorage.setItem(key, JSON.stringify(grpc ? { id: item.id, name: item.name, payload: item.payload } : { id: item.id })); } catch { /* ignore */ }
  try { window.dispatchEvent(new CustomEvent(key)); } catch { /* no window */ }
  return grpc ? 'grpc' : 'rest';
}

/** Take a saved request handed to the API Client (REST_HANDOFF), once. */
export function takeRestHandoff(): string | undefined {
  try {
    const raw = sessionStorage.getItem(REST_HANDOFF);
    sessionStorage.removeItem(REST_HANDOFF);
    const id = raw ? JSON.parse(raw)?.id : undefined;
    return typeof id === 'string' ? id : undefined;
  } catch { return undefined; }
}
