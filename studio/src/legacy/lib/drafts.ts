/**
 * Autosaved drafts of documents open in a tab (workbooks, Markdown, code). Kept in IndexedDB
 * because they can be large; localStorage would overflow. A draft is written shortly after
 * every change and removed when the document is saved or deliberately discarded, so a crash,
 * a reload or closing a tab by mistake loses nothing.
 */
import type { FileRef } from '~/platform/files';

export interface Draft<T = unknown> {
  /** `${kind}:${tabId}` */
  id: string;
  kind: string;
  tabId: string;
  name: string;
  savedAt: number;
  /** True when the draft holds changes that are not in the file on disk. */
  dirty: boolean;
  /** The file it was opened from or last saved to, so Save still writes in place after a reload. */
  ref?: FileRef | null;
  /** Format the document was opened in (for example 'xlsx' or 'csv'). */
  format?: string;
  payload: T;
}

const DB = 'devvy-drafts';
const STORE = 'drafts';
export const draftId = (kind: string, tabId: string) => `${kind}:${tabId}`;

/** Used when IndexedDB is missing (private windows of some browsers, tests): drafts then last for the session. */
const memory = new Map<string, Draft>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch { resolve(null); }
    });
  }
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return open().then((db) => {
    if (!db) return undefined;
    return new Promise<T | undefined>((resolve, reject) => {
      try {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      } catch (e) { reject(e); }
    });
  });
}

const usingMemory = async () => (await open()) === null;

export async function putDraft<T>(draft: Draft<T>): Promise<void> {
  if (await usingMemory()) { memory.set(draft.id, draft as Draft); return; }
  try { await run('readwrite', (s) => s.put(draft)); }
  catch {
    // A file handle that cannot be stored must not cost the user the draft itself.
    try { await run('readwrite', (s) => s.put({ ...draft, ref: draft.ref ? { name: draft.ref.name, writable: false } : draft.ref })); }
    catch { memory.set(draft.id, draft as Draft); }
  }
}

export async function getDraft<T = unknown>(id: string): Promise<Draft<T> | null> {
  if (memory.has(id)) return memory.get(id) as Draft<T>;
  try { return ((await run<Draft<T>>('readonly', (s) => s.get(id))) ?? null) as Draft<T> | null; } catch { return null; }
}

export async function deleteDraft(id: string): Promise<void> {
  memory.delete(id);
  try { await run('readwrite', (s) => s.delete(id)); } catch { /* nothing stored */ }
}

/** All drafts of a kind, newest first. */
export async function listDrafts<T = unknown>(kind: string): Promise<Draft<T>[]> {
  let all: Draft<T>[] = [...memory.values()] as Draft<T>[];
  try { all = all.concat(((await run<Draft<T>[]>('readonly', (s) => s.getAll())) ?? []).filter((d) => !memory.has(d.id))); } catch { /* memory only */ }
  return all.filter((d) => d.kind === kind).sort((a, b) => b.savedAt - a.savedAt);
}

/**
 * Drafts whose tab is no longer open. Clean ones are removed; dirty ones are kept (they are
 * the unsaved work of a closed tab) up to `keep` of them and `maxAgeDays` old.
 */
export async function orphanDrafts<T = unknown>(kind: string, openTabIds: Iterable<string>, keep = 8, maxAgeDays = 30): Promise<Draft<T>[]> {
  const open = new Set(openTabIds);
  const cutoff = Date.now() - maxAgeDays * 86_400_000;
  const kept: Draft<T>[] = [];
  for (const d of await listDrafts<T>(kind)) {
    if (open.has(d.tabId)) continue;
    if (!d.dirty || d.savedAt < cutoff || kept.length >= keep) await deleteDraft(d.id);
    else kept.push(d);
  }
  return kept;
}

/** Test helper. */
export function _resetDraftsForTests() { memory.clear(); dbPromise = null; }
