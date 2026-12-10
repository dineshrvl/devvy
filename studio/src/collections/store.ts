/**
 * Where Collections are kept. Collections are free and saved on this device in every edition
 * (IndexedDB, database "devvy-collections"). When a Devvy backend is running and actually serves
 * the collection routes (the desktop app's own backend, a self-hosted one), it is used instead.
 * The hosted web app's public backend answers 404 for these routes, so there the device is used.
 *
 * Both stores keep the backend's data shapes (backend/collections_routes.py).
 *
 * In VS Code (and any editor host) the extension keeps them instead, for every Devvy view and its
 * sidebar alike: the 'editor' store asks it (extension/src/appCollections.ts), which keeps them in a
 * file in the Devvy data folder, so they need no engine and outlive uninstalling the extension. The
 * first time a view uses it, what it had on this device or in the engine is handed over once.
 *
 * TODO(workspace sync): collections saved on this device are not merged into a backend that
 * appears later, nor the other way round. Each store shows its own data. The future workspace
 * server (Enterprise) is where syncing and importing local collections belongs.
 */
import { api, backendUrl, BackendDown } from '~/platform/api';
import { inHost, request } from '~/platform/host';

export interface Collection { id: string; name: string; description?: string; created_at?: string }
export interface Folder { id: string; collection_id: string; name: string; parent_folder_id: string | null; created_at?: string }
export interface SavedItem {
  id: string; collection_id: string; folder_id: string | null; name: string; description?: string; tool_id: string;
  tool_data?: Record<string, unknown> | null; created_at?: string;
}
export interface CollectionInput { name: string; description?: string }
export interface FolderInput { collection_id: string; name: string; parent_folder_id: string | null }
export interface SavedItemInput {
  name: string; description?: string; tool_id: string; tool_data: Record<string, unknown>;
  collection_id: string; folder_id: string | null;
}

export type StoreKind = 'local' | 'backend' | 'editor';

export interface CollectionsStore {
  readonly kind: StoreKind;
  listCollections(): Promise<Collection[]>;
  createCollection(input: CollectionInput): Promise<Collection>;
  deleteCollection(id: string): Promise<void>;
  renameCollection(id: string, name: string): Promise<Collection>;
  listFolders(collectionId: string): Promise<Folder[]>;
  createFolder(input: FolderInput): Promise<Folder>;
  /** Removes the folder, its sub-folders and every item in them. */
  deleteFolder(id: string): Promise<void>;
  renameFolder(id: string, name: string): Promise<Folder>;
  listItems(collectionId: string): Promise<SavedItem[]>;
  getItem(id: string): Promise<SavedItem>;
  createItem(input: SavedItemInput): Promise<SavedItem>;
  updateItem(id: string, input: SavedItemInput): Promise<SavedItem>;
  deleteItem(id: string): Promise<void>;
}

/* ---------------------------------------------------------------- local ---------------------------------------------------------------- */

export type Table = 'collections' | 'folders' | 'items';
const TABLES: Table[] = ['collections', 'folders', 'items'];

/** The key-value tables the local store needs. IndexedDB in the app, in memory in tests. */
export interface LocalBackend {
  /** False when nothing outlives a reload (IndexedDB is unavailable). */
  readonly persistent: boolean;
  getAll<T>(table: Table): Promise<T[]>;
  get<T>(table: Table, id: string): Promise<T | undefined>;
  put(table: Table, value: { id: string }): Promise<void>;
  del(table: Table, ids: string[]): Promise<void>;
}

export function memoryBackend(): LocalBackend {
  const t: Record<Table, Map<string, unknown>> = { collections: new Map(), folders: new Map(), items: new Map() };
  return {
    persistent: false,
    async getAll<T>(table: Table) { return [...t[table].values()].map((v) => structuredClone(v)) as T[]; },
    async get<T>(table: Table, id: string) { const v = t[table].get(id); return v === undefined ? undefined : (structuredClone(v) as T); },
    async put(table, value) { t[table].set(value.id, structuredClone(value)); },
    async del(table, ids) { ids.forEach((id) => t[table].delete(id)); },
  };
}

const DB_NAME = 'devvy-collections';

export function indexedDbBackend(factory: IDBFactory = indexedDB): LocalBackend {
  let dbp: Promise<IDBDatabase> | null = null;
  const open = () => dbp ??= new Promise<IDBDatabase>((res, rej) => {
    const req = factory.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      for (const name of TABLES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'id' });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => { dbp = null; rej(req.error ?? new Error('Could not open storage on this device')); };
    req.onblocked = () => { dbp = null; rej(new Error('Storage on this device is busy in another window')); };
  });
  const run = async <T>(table: Table, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> => {
    const db = await open();
    return new Promise<T>((res, rej) => {
      const tx = db.transaction(table, mode);
      const r = fn(tx.objectStore(table));
      tx.oncomplete = () => res((r ? r.result : undefined) as T);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error ?? new Error('Storage on this device rejected the change'));
    });
  };
  return {
    persistent: true,
    getAll: <T>(table: Table) => run<T[]>(table, 'readonly', (s) => s.getAll()),
    get: <T>(table: Table, id: string) => run<T | undefined>(table, 'readonly', (s) => s.get(id)),
    put: async (table, value) => { await run(table, 'readwrite', (s) => s.put(value)); },
    del: async (table, ids) => { if (ids.length) await run(table, 'readwrite', (s) => { ids.forEach((id) => s.delete(id)); }); },
  };
}

export function newId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export interface LocalStore extends CollectionsStore { readonly kind: 'local'; readonly persistent: boolean }

export function createLocalStore(backend: LocalBackend): LocalStore {
  const now = () => new Date().toISOString();
  const must = async <T>(table: Table, id: string, what: string): Promise<T> => {
    const v = await backend.get<T>(table, id);
    if (!v) throw new Error(`${what} not found`);
    return v;
  };
  const foldersOf = async (collectionId: string) => (await backend.getAll<Folder>('folders')).filter((f) => f.collection_id === collectionId);
  const itemsOf = async (collectionId: string) => (await backend.getAll<SavedItem>('items')).filter((i) => i.collection_id === collectionId);
  const item = (id: string, input: SavedItemInput, created_at: string): SavedItem => ({
    id, name: input.name, description: input.description ?? '', tool_id: input.tool_id,
    tool_data: input.tool_data ?? {}, collection_id: input.collection_id, folder_id: input.folder_id ?? null, created_at,
  });
  const checkPlace = async (collectionId: string, folderId: string | null) => {
    await must('collections', collectionId, 'Collection');
    if (folderId) {
      const f = await must<Folder>('folders', folderId, 'Folder');
      if (f.collection_id !== collectionId) throw new Error('Folder not found');
    }
  };

  return {
    kind: 'local',
    get persistent() { return backend.persistent; },
    listCollections: () => backend.getAll<Collection>('collections'),
    async createCollection({ name, description }) {
      const c: Collection = { id: newId(), name, description: description ?? '', created_at: now() };
      await backend.put('collections', c);
      return c;
    },
    async deleteCollection(id) {
      await must('collections', id, 'Collection');
      await backend.del('items', (await itemsOf(id)).map((i) => i.id));
      await backend.del('folders', (await foldersOf(id)).map((f) => f.id));
      await backend.del('collections', [id]);
    },
    async renameCollection(id, name) {
      const c = { ...(await must<Collection>('collections', id, 'Collection')), name };
      await backend.put('collections', c);
      return c;
    },
    listFolders: foldersOf,
    async createFolder({ collection_id, name, parent_folder_id }) {
      await checkPlace(collection_id, parent_folder_id ?? null);
      const f: Folder = { id: newId(), collection_id, name, parent_folder_id: parent_folder_id ?? null, created_at: now() };
      await backend.put('folders', f);
      return f;
    },
    async deleteFolder(id) {
      const root = await must<Folder>('folders', id, 'Folder');
      const all = await foldersOf(root.collection_id);
      const gone = new Set([id]);
      // Walk down the tree; the guard on size stops on a (corrupt) cycle.
      for (let grew = true; grew;) {
        grew = false;
        for (const f of all) if (f.parent_folder_id && gone.has(f.parent_folder_id) && !gone.has(f.id)) { gone.add(f.id); grew = true; }
      }
      await backend.del('items', (await itemsOf(root.collection_id)).filter((i) => i.folder_id && gone.has(i.folder_id)).map((i) => i.id));
      await backend.del('folders', [...gone]);
    },
    async renameFolder(id, name) {
      const f = { ...(await must<Folder>('folders', id, 'Folder')), name };
      await backend.put('folders', f);
      return f;
    },
    listItems: itemsOf,
    getItem: (id) => must<SavedItem>('items', id, 'Saved item'),
    async createItem(input) {
      await checkPlace(input.collection_id, input.folder_id ?? null);
      const it = item(newId(), input, now());
      await backend.put('items', it);
      return it;
    },
    async updateItem(id, input) {
      const old = await must<SavedItem>('items', id, 'Saved item');
      const it = item(id, input, old.created_at ?? now());
      await backend.put('items', it);
      return it;
    },
    async deleteItem(id) {
      await must('items', id, 'Saved item');
      await backend.del('items', [id]);
    },
  };
}

/** IndexedDB where it opens; otherwise memory, so the pane still works for this session. */
function deviceBackend(): LocalBackend {
  if (typeof indexedDB === 'undefined') return memoryBackend();
  const idb = indexedDbBackend();
  let use: LocalBackend | null = null;
  let ready: Promise<LocalBackend> | null = null;
  const pick = () => ready ??= idb.getAll('collections').then(() => (use = idb), () => (use = memoryBackend()));
  const via = <K extends 'getAll' | 'get' | 'put' | 'del'>(k: K) =>
    (async (...a: unknown[]) => ((await pick())[k] as (...x: unknown[]) => unknown)(...a)) as LocalBackend[K];
  return {
    get persistent() { return use ? use.persistent : true; },
    getAll: via('getAll'), get: via('get'), put: via('put'), del: via('del'),
  };
}

/**
 * Told of every change to the collections on this device (collections/sync.ts sends them to the
 * company server through platform/persist.ts). Unset: nothing is told.
 */
export const deviceWrites: { onPut?: (table: Table, value: { id: string }) => void; onDel?: (table: Table, ids: string[]) => void } = {};

let device: LocalBackend | null = null;
/** This device's collection tables themselves (changes made here are not reported to deviceWrites). */
export const deviceStorage = (): LocalBackend => device ??= deviceBackend();

function observed(b: LocalBackend): LocalBackend {
  return {
    get persistent() { return b.persistent; },
    getAll: (t) => b.getAll(t), get: (t, id) => b.get(t, id),
    put: async (t, v) => { await b.put(t, v); deviceWrites.onPut?.(t, v); },
    del: async (t, ids) => { await b.del(t, ids); if (ids.length) deviceWrites.onDel?.(t, ids); },
  };
}

let local: LocalStore | null = null;
/** The collections saved on this device (one per app). */
export const localStore = (): LocalStore => local ??= createLocalStore(observed(deviceStorage()));

/**
 * The company server keeps this person's collections (collections/sync.ts): use the device's
 * collections, which are kept in step with it, even where a local engine serves its own.
 */
export const collectionsPrefs = { preferDevice: false };

/* --------------------------------------------------------------- backend --------------------------------------------------------------- */

export const backendStore: CollectionsStore = {
  kind: 'backend',
  async listCollections() { return (await api.json<{ collections?: Collection[] }>('GET', '/collections/list')).collections ?? []; },
  createCollection: ({ name, description }) => api.json<Collection>('POST', '/collections/create', { name, description: description ?? '' }),
  async deleteCollection(id) { await api.json('DELETE', `/collections/${id}`); },
  renameCollection: (id, name) => api.json<Collection>('PUT', `/collections/${id}/name`, { name }),
  async listFolders(collectionId) { return (await api.json<{ folders?: Folder[] }>('GET', `/folders/list/${collectionId}`)).folders ?? []; },
  createFolder: (input) => api.json<Folder>('POST', '/folders/create', input),
  async deleteFolder(id) { await api.json('DELETE', `/folders/${id}`); },
  renameFolder: (id, name) => api.json<Folder>('PUT', `/folders/${id}/name`, { name }),
  async listItems(collectionId) { return (await api.json<{ items?: SavedItem[] }>('GET', `/saved-items/list/${collectionId}`)).items ?? []; },
  getItem: (id) => api.json<SavedItem>('GET', `/saved-items/${id}`),
  createItem: (input) => api.json<SavedItem>('POST', '/saved-items/create', { description: '', ...input }),
  updateItem: (id, input) => api.json<SavedItem>('PUT', `/saved-items/${id}`, { description: '', ...input }),
  async deleteItem(id) { await api.json('DELETE', `/saved-items/${id}`); },
};

/* --------------------------------------------------------------- editor ---------------------------------------------------------------- */

const changeListeners = new Set<() => void>();
/** Told when the collections changed elsewhere (another editor tab, the editor's sidebar). */
export function onCollectionsChanged(f: () => void): () => void { changeListeners.add(f); return () => { changeListeners.delete(f); }; }
export function collectionsChanged(): void { changeListeners.forEach((f) => { try { f(); } catch { /* the listener's own problem */ } }); }

/** Set once this view's older collections were handed to the editor (window-only: `devvy:panel:` is never mirrored). */
export const EDITOR_IMPORTED = 'devvy:panel:collections:imported';

/** Everything in a store, for handing it to another. */
export async function dumpStore(s: CollectionsStore): Promise<{ collections: Collection[]; folders: Folder[]; items: SavedItem[] }> {
  const collections = await s.listCollections();
  const folders: Folder[] = [], items: SavedItem[] = [];
  for (const c of collections) {
    const [f, its] = await Promise.all([s.listFolders(c.id), s.listItems(c.id)]);
    folders.push(...f);
    // Lists may leave out saved contents: read each item itself.
    items.push(...await Promise.all(its.map((i) => (i.tool_data === undefined ? s.getItem(i.id) : Promise.resolve(i)))));
  }
  return { collections, folders, items };
}

type Ask = <T>(method: string, params: Record<string, unknown>) => Promise<T>;

/**
 * The store the editor keeps. `older`: the stores this view used before (this device; the engine when
 * it serves collections), handed over once.
 */
export function createEditorStore(ask: Ask = request, older: () => Promise<CollectionsStore[]> = olderStores): CollectionsStore {
  const op = <T>(name: string, params: Record<string, unknown> = {}) => ask<T>('appCollections', { op: name, ...params });
  let handing: Promise<void> | null = null;
  const handOver = () => handing ??= (async () => {
    try { if (localStorage.getItem(EDITOR_IMPORTED) === '1') return; } catch { return; }
    try {
      for (const s of await older()) {
        const d = await dumpStore(s);
        if (d.collections.length) await op('import', d);
      }
      try { localStorage.setItem(EDITOR_IMPORTED, '1'); } catch { /* full */ }
    } catch { handing = null; /* tried again next time */ }
  })();
  return {
    kind: 'editor',
    async listCollections() { void handOver(); return op<Collection[]>('listCollections'); },
    createCollection: (input) => op('createCollection', { input }),
    async deleteCollection(id) { await op('deleteCollection', { id }); },
    renameCollection: (id, name) => op('renameCollection', { id, name }),
    listFolders: (id) => op('listFolders', { id }),
    createFolder: (input) => op('createFolder', { input }),
    async deleteFolder(id) { await op('deleteFolder', { id }); },
    renameFolder: (id, name) => op('renameFolder', { id, name }),
    listItems: (id) => op('listItems', { id }),
    getItem: (id) => op('getItem', { id }),
    createItem: (input) => op('createItem', { input }),
    updateItem: (id, input) => op('updateItem', { id, input }),
    async deleteItem(id) { await op('deleteItem', { id }); },
  };
}

/** What this view kept before the editor did: this device's collections, and the engine's when it serves them. */
async function olderStores(): Promise<CollectionsStore[]> {
  const out: CollectionsStore[] = [localStore()];
  if (await probeBackend() === 'yes') out.push(backendStore);
  return out;
}

let editor: CollectionsStore | null = null;
/** The editor's store, when the app runs in one. */
export const editorStore = (): CollectionsStore | undefined => (inHost() ? editor ??= createEditorStore() : undefined);

/* -------------------------------------------------------------- selection -------------------------------------------------------------- */

/** 'yes': the backend serves collections. 'no': it answered but does not (404, 401...). 'down': not reachable. */
export type ProbeResult = 'yes' | 'no' | 'down';

export async function probeBackend(): Promise<ProbeResult> {
  try { await api.json('GET', '/collections/list'); return 'yes'; } catch (e) { return e instanceof BackendDown ? 'down' : 'no'; }
}

export interface StoreSelector {
  /** The store to use given the app's backend health (null while it is still being checked). */
  select(backendUp: boolean | null): Promise<CollectionsStore | null>;
  /** The kind chosen by the last select, if any. */
  active(): StoreKind | null;
}

/**
 * Rules, in order:
 * 0. In an editor (VS Code): the editor's store, always.
 * 1. A backend that served collections earlier in this session stays in use for that backend URL,
 *    even if a health check fails for a while, so a hiccup never swaps the user's collections for another set.
 * 2. Health still unknown: wait (null).
 * 3. Backend up: probe GET /collections/list once per backend URL. It answers: backend. 404, 401 or
 *    any other error: this device (remembered). Not reachable: this device, probed again next time.
 * 4. Otherwise: this device.
 */
export function createStoreSelector(opts: {
  probe?: () => Promise<ProbeResult>; local?: () => CollectionsStore; backend?: CollectionsStore; url?: () => string;
  editor?: () => CollectionsStore | undefined;
} = {}): StoreSelector {
  const probe = opts.probe ?? probeBackend;
  const getLocal = opts.local ?? localStore;
  const backend = opts.backend ?? backendStore;
  const url = opts.url ?? backendUrl;
  const getEditor = opts.editor ?? editorStore;
  const known = new Map<string, ProbeResult>();
  const pending = new Map<string, Promise<ProbeResult>>();
  let last: StoreKind | null = null;

  const answer = (s: CollectionsStore | null) => { last = s?.kind ?? null; return s; };
  return {
    active: () => last,
    async select(backendUp) {
      const ed = getEditor();
      if (ed) return answer(ed);
      if (collectionsPrefs.preferDevice) return answer(getLocal());
      const u = url();
      if (known.get(u) === 'yes') return answer(backend);
      if (backendUp === null) return answer(null);
      if (backendUp && !known.has(u)) {
        let p = pending.get(u);
        if (!p) { p = probe().catch((): ProbeResult => 'down'); pending.set(u, p); }
        const r = await p;
        pending.delete(u);
        if (r !== 'down') known.set(u, r);
        if (r === 'yes') return answer(backend);
      }
      return answer(getLocal());
    },
  };
}

/** The app's selector. */
export const collectionsStore = createStoreSelector();
