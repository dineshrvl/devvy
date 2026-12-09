/**
 * The app's Collections (saved tabs of any tool, in collections and folders) as VS Code keeps them.
 *
 * In VS Code the extension holds them, not the page: every Devvy view (the Studio panel, each tool
 * tab) asks it through `request('appCollections', …)` (studio/src/collections/store.ts, the 'editor'
 * store), and the sidebar's Collections view lists them. They are kept in a file in the Devvy data
 * folder (a UserStore of their own, userStore.ts), so they need no engine, are the same in every
 * Devvy view and every VS Code window, and outlive uninstalling the extension.
 *
 * The data shapes are the app's (backend/collections_routes.py, studio/src/collections/store.ts).
 * Each collection, folder and saved item is one entry of the file; a deleted one stays as an entry
 * with no value, so an import from a page's older copy (its own device storage, or the engine) never
 * brings back what was deleted here.
 *
 * Kept free of the `vscode` module so it can be tested on its own.
 */
import * as fs from 'node:fs';

export interface AppCollection { id: string; name: string; description?: string; created_at?: string }
export interface AppFolder { id: string; collection_id: string; name: string; parent_folder_id: string | null; created_at?: string }
export interface AppSavedItem {
  id: string; collection_id: string; folder_id: string | null; name: string; description?: string; tool_id: string;
  tool_data?: Record<string, unknown> | null; created_at?: string;
}
export interface AppCollectionsData { collections: AppCollection[]; folders: AppFolder[]; items: AppSavedItem[] }

/** The part of UserStore (userStore.ts) used here. */
export interface EntryStore {
  list(): { ns: string; key: string; value: unknown; updated: number }[];
  put(items: { ns: string; key: string; value: unknown; updated: number }[]): Promise<number>;
}

type Kind = 'collection' | 'folder' | 'item';
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = 500): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

export function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Items whose folder is gone are listed at the top of their collection. */
export function looseItems(d: AppCollectionsData, collectionId: string): AppSavedItem[] {
  const known = new Set(d.folders.filter((f) => f.collection_id === collectionId).map((f) => f.id));
  return d.items.filter((i) => i.collection_id === collectionId && (!i.folder_id || !known.has(i.folder_id)));
}

/** A folder and everything under it (the guard stops on a damaged, circular tree). */
export function folderTree(folders: AppFolder[], rootId: string): Set<string> {
  const gone = new Set([rootId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const f of folders) if (f.parent_folder_id && gone.has(f.parent_folder_id) && !gone.has(f.id)) { gone.add(f.id); grew = true; }
  }
  return gone;
}

/** "Collection / Folder / Sub-folder", for the quick pick. */
export function folderPath(d: AppCollectionsData, folderId: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let f = d.folders.find((x) => x.id === folderId); f && !seen.has(f.id); f = d.folders.find((x) => x.id === f!.parent_folder_id)) {
    seen.add(f.id);
    out.unshift(f.name);
  }
  return out;
}

export class AppCollections {
  private readonly listeners = new Set<() => void>();
  /** One change at a time, so two quick changes never read the same old copy. */
  private chain: Promise<unknown> = Promise.resolve();
  private last = 0;
  private stamp = '';

  constructor(
    /** A fresh store reads the file again: given when another VS Code window may have changed it. */
    private readonly open: () => EntryStore,
    /** Tell every Devvy view but `except` (the one the change came from) that the collections changed. */
    private readonly broadcast: (except?: unknown) => void,
    /** The file, to notice changes made by another VS Code window. */
    private readonly file?: string,
  ) {}

  private current: EntryStore | undefined;
  private store(): EntryStore {
    const s = this.fileStamp();
    if (!this.current || s !== this.stamp) { this.current = this.open(); this.stamp = s; }
    return this.current;
  }
  private fileStamp(): string {
    if (!this.file) return '';
    try { const st = fs.statSync(this.file); return `${st.mtimeMs}:${st.size}`; } catch { return 'none'; }
  }

  onDidChange(fn: () => void): { dispose(): void } {
    this.listeners.add(fn);
    return { dispose: () => { this.listeners.delete(fn); } };
  }

  /** Check the file every few seconds for changes made by another VS Code window. */
  watch(ms = 3000): { dispose(): void } {
    const timer = setInterval(() => {
      if (this.current && this.fileStamp() !== this.stamp) { this.current = undefined; this.changed(); }
    }, ms);
    timer.unref?.();
    return { dispose: () => clearInterval(timer) };
  }

  /** Everything, as it is now. */
  data(): AppCollectionsData {
    const out: AppCollectionsData = { collections: [], folders: [], items: [] };
    for (const e of this.store().list()) {
      if (!isObj(e.value) || typeof e.value.id !== 'string') continue;
      if (e.ns === 'collection') out.collections.push(e.value as unknown as AppCollection);
      else if (e.ns === 'folder') out.folders.push(e.value as unknown as AppFolder);
      else if (e.ns === 'item') out.items.push(e.value as unknown as AppSavedItem);
    }
    return out;
  }

  /** Every entry as stored (deleted ones too), for Export (backup.ts). */
  entries(): { ns: string; key: string; value: unknown; updated: number }[] { return this.store().list(); }

  /** Entries from an export (backup.ts), already stamped: written, then every view is told. */
  async importEntries(entries: { ns: string; key: string; value: unknown; updated: number }[]): Promise<number> {
    const ok = entries.filter((e) => (e.ns === 'collection' || e.ns === 'folder' || e.ns === 'item') && isObj(e.value) && e.value.id === e.key);
    const n = await this.store().put(ok);
    this.stamp = this.fileStamp();
    this.broadcast();
    this.changed();
    return n;
  }

  /** Ids ever stored, deleted ones included. */
  private known(): Set<string> { return new Set(this.store().list().map((e) => `${e.ns}/${e.key}`)); }

  private time(): number { this.last = Math.max(Date.now(), this.last + 1); return this.last; }

  private async write(entries: { kind: Kind; id: string; value: unknown }[], source?: unknown): Promise<void> {
    if (!entries.length) return;
    const t = this.time();
    await this.store().put(entries.map((e) => ({ ns: e.kind, key: e.id, value: e.value ?? null, updated: t })));
    this.stamp = this.fileStamp();
    this.broadcast(source);
    this.changed();
  }

  private changed() { for (const l of this.listeners) l(); }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.catch(() => undefined).then(fn);
    this.chain = run;
    return run;
  }

  private must<T extends { id: string }>(list: T[], id: unknown, what: string): T {
    const v = list.find((x) => x.id === id);
    if (!v) throw new Error(`${what} not found`);
    return v;
  }

  private checkPlace(d: AppCollectionsData, collectionId: unknown, folderId: unknown) {
    this.must(d.collections, collectionId, 'Collection');
    if (folderId) {
      const f = this.must(d.folders, folderId, 'Folder');
      if (f.collection_id !== collectionId) throw new Error('Folder not found');
    }
  }

  async createCollection(name: string, description = '', source?: unknown): Promise<AppCollection> {
    return this.serial(async () => {
      const n = str(name, 200);
      if (!n) throw new Error('A collection needs a name');
      const c: AppCollection = { id: newId(), name: n, description, created_at: new Date().toISOString() };
      await this.write([{ kind: 'collection', id: c.id, value: c }], source);
      return c;
    });
  }

  async rename(kind: Kind, id: string, name: string, source?: unknown): Promise<unknown> {
    return this.serial(async () => {
      const n = str(name, 200);
      if (!n) throw new Error('A name is needed');
      const d = this.data();
      const list = kind === 'collection' ? d.collections : kind === 'folder' ? d.folders : d.items;
      const next = { ...this.must<{ id: string }>(list, id, kind === 'item' ? 'Saved item' : kind === 'folder' ? 'Folder' : 'Collection'), name: n };
      await this.write([{ kind, id, value: next }], source);
      return next;
    });
  }

  async deleteCollection(id: string, source?: unknown): Promise<void> {
    return this.serial(async () => {
      const d = this.data();
      this.must(d.collections, id, 'Collection');
      await this.write([
        ...d.items.filter((i) => i.collection_id === id).map((i) => ({ kind: 'item' as const, id: i.id, value: null })),
        ...d.folders.filter((f) => f.collection_id === id).map((f) => ({ kind: 'folder' as const, id: f.id, value: null })),
        { kind: 'collection', id, value: null },
      ], source);
    });
  }

  async createFolder(collectionId: string, name: string, parentId: string | null, source?: unknown): Promise<AppFolder> {
    return this.serial(async () => {
      const n = str(name, 200);
      if (!n) throw new Error('A folder needs a name');
      this.checkPlace(this.data(), collectionId, parentId);
      const f: AppFolder = { id: newId(), collection_id: collectionId, name: n, parent_folder_id: parentId ?? null, created_at: new Date().toISOString() };
      await this.write([{ kind: 'folder', id: f.id, value: f }], source);
      return f;
    });
  }

  /** Removes the folder, its sub-folders and every item in them. */
  async deleteFolder(id: string, source?: unknown): Promise<void> {
    return this.serial(async () => {
      const d = this.data();
      const root = this.must(d.folders, id, 'Folder');
      const gone = folderTree(d.folders.filter((f) => f.collection_id === root.collection_id), id);
      await this.write([
        ...d.items.filter((i) => i.folder_id && gone.has(i.folder_id)).map((i) => ({ kind: 'item' as const, id: i.id, value: null })),
        ...[...gone].map((f) => ({ kind: 'folder' as const, id: f, value: null })),
      ], source);
    });
  }

  /** Every collection, folder and item as {kind, id, value}, for the editor's AI (aiRecords.ts). */
  records(): { kind: Kind; id: string; value: unknown }[] {
    const d = this.data();
    return [
      ...d.collections.map((v) => ({ kind: 'collection' as const, id: v.id, value: v })),
      ...d.folders.map((v) => ({ kind: 'folder' as const, id: v.id, value: v })),
      ...d.items.map((v) => ({ kind: 'item' as const, id: v.id, value: v })),
    ];
  }

  /** Records written by the editor's AI (checked by the engine, ai_author.py): null removes one. Every view is told. */
  async putRecords(ops: { kind: Kind; id: string; value: unknown }[]): Promise<void> {
    return this.serial(async () => {
      for (const op of ops) {
        if (!['collection', 'folder', 'item'].includes(op.kind) || typeof op.id !== 'string' || !op.id) throw new Error('Not a collection record');
        if (op.value !== null && (!isObj(op.value) || op.value.id !== op.id || typeof op.value.name !== 'string')) throw new Error('Not a collection record');
      }
      await this.write(ops.map((o) => ({ kind: o.kind, id: o.id, value: o.value ?? null })), undefined);
    });
  }

  getItem(id: string): AppSavedItem { return this.must(this.data().items, id, 'Saved item'); }

  private item(id: string, p: Record<string, unknown>, created: string): AppSavedItem {
    const name = str(p.name, 200);
    const tool = str(p.tool_id, 200);
    if (!name) throw new Error('A saved item needs a name');
    if (!tool) throw new Error('A saved item needs its tool');
    return {
      id, name, description: typeof p.description === 'string' ? p.description : '', tool_id: tool,
      tool_data: isObj(p.tool_data) ? p.tool_data : {}, collection_id: String(p.collection_id ?? ''),
      folder_id: typeof p.folder_id === 'string' && p.folder_id ? p.folder_id : null, created_at: created,
    };
  }

  async createItem(p: Record<string, unknown>, source?: unknown): Promise<AppSavedItem> {
    return this.serial(async () => {
      const it = this.item(newId(), p, new Date().toISOString());
      this.checkPlace(this.data(), it.collection_id, it.folder_id);
      await this.write([{ kind: 'item', id: it.id, value: it }], source);
      return it;
    });
  }

  async updateItem(id: string, p: Record<string, unknown>, source?: unknown): Promise<AppSavedItem> {
    return this.serial(async () => {
      const d = this.data();
      const old = this.must(d.items, id, 'Saved item');
      const it = this.item(id, p, old.created_at ?? new Date().toISOString());
      this.checkPlace(d, it.collection_id, it.folder_id);
      await this.write([{ kind: 'item', id, value: it }], source);
      return it;
    });
  }

  async deleteItem(id: string, source?: unknown): Promise<void> {
    return this.serial(async () => {
      this.must(this.data().items, id, 'Saved item');
      await this.write([{ kind: 'item', id, value: null }], source);
    });
  }

  /**
   * Collections a page had before VS Code kept them (in its own device storage, or the engine's
   * database): added by id, once. Anything stored here already, or deleted here, is left as it is.
   */
  async import(p: Record<string, unknown>, source?: unknown): Promise<{ added: number }> {
    return this.serial(async () => {
      const known = this.known();
      const add: { kind: Kind; id: string; value: unknown }[] = [];
      const take = (kind: Kind, list: unknown, ok: (v: Record<string, unknown>) => boolean) => {
        for (const v of Array.isArray(list) ? list : []) {
          if (!isObj(v) || typeof v.id !== 'string' || !ok(v) || known.has(`${kind}/${v.id}`)) continue;
          known.add(`${kind}/${v.id}`);
          add.push({ kind, id: v.id, value: v });
        }
      };
      take('collection', p.collections, (v) => typeof v.name === 'string');
      take('folder', p.folders, (v) => typeof v.name === 'string' && typeof v.collection_id === 'string');
      take('item', p.items, (v) => typeof v.name === 'string' && typeof v.collection_id === 'string' && typeof v.tool_id === 'string');
      await this.write(add, undefined);
      return { added: add.length };
    });
  }

  /** The page's requests (studio/src/collections/store.ts, the 'editor' store). */
  async handle(params: Record<string, unknown>, source?: unknown): Promise<unknown> {
    const p = isObj(params.input) ? params.input : {};
    const id = String(params.id ?? '');
    switch (params.op) {
      case 'listCollections': return this.data().collections;
      case 'listFolders': return this.data().folders.filter((f) => f.collection_id === id);
      case 'listItems': return this.data().items.filter((i) => i.collection_id === id);
      case 'getItem': return this.getItem(id);
      case 'createCollection': return this.createCollection(String(p.name ?? ''), typeof p.description === 'string' ? p.description : '', source);
      case 'renameCollection': return this.rename('collection', id, String(params.name ?? ''), source);
      case 'deleteCollection': await this.deleteCollection(id, source); return { ok: true };
      case 'createFolder': return this.createFolder(String(p.collection_id ?? ''), String(p.name ?? ''), typeof p.parent_folder_id === 'string' ? p.parent_folder_id : null, source);
      case 'renameFolder': return this.rename('folder', id, String(params.name ?? ''), source);
      case 'deleteFolder': await this.deleteFolder(id, source); return { ok: true };
      case 'createItem': return this.createItem(p, source);
      case 'updateItem': return this.updateItem(id, p, source);
      case 'deleteItem': await this.deleteItem(id, source); return { ok: true };
      case 'import': return this.import(params, source);
      default: throw new Error('Unknown collections request');
    }
  }
}

/* ---------------------------------------- opening a saved item ---------------------------------------- */

/**
 * v1 tool ids saved items carry that are not the screen's own id (studio/src/tools/devvy/_ids.ts:
 * LEGACY_SCREENS where legacyId differs, and V1_ALIASES). A unit test keeps the two in step.
 */
export const LEGACY_TOOL_SCREENS: Record<string, string> = {
  'markdown-preview': 'markdown-visualizer',
  'api-tester': 'rest-api-tester',
};

/** The slug of the tool tab a saved item opens in. */
export const slugForSavedTool = (toolId: string): string => LEGACY_TOOL_SCREENS[toolId] ?? toolId;
