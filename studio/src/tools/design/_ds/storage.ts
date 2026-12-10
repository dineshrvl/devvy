/**
 * Designs saved on this device (IndexedDB), and .devvy-design files. Nothing leaves the device.
 * Where IndexedDB is missing (tests, some private windows) designs are kept in memory for the session.
 */
import { parseDesign, pruneAssets, type Design } from './model';
import { renderPage } from './render';

export interface DesignMeta { id: string; name: string; w: number; h: number; pages: number; updated: number; thumb: string }
const DB = 'devvy-design-studio', DESIGNS = 'designs', META = 'meta';
const memory = { designs: new Map<string, Design>(), meta: new Map<string, DesignMeta>() };

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((res) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(DESIGNS); r.result.createObjectStore(META); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
}
function tx<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode), s = t.objectStore(store), req = fn(s);
    t.oncomplete = () => res(req ? req.result : undefined);
    t.onerror = () => rej(t.error ?? new Error('Storage error'));
  });
}

/** A small preview of the first page (pictures left out to keep the list light). */
export function thumbOf(d: Design): string {
  return renderPage({ ...d, assets: {} }, d.pages[0], { prefix: `t${d.id}`, frames: true, asset: () => undefined });
}
export const metaOf = (d: Design): DesignMeta => ({ id: d.id, name: d.name, w: d.w, h: d.h, pages: d.pages.length, updated: d.updated ?? Date.now(), thumb: thumbOf(d) });

export async function saveDesign(d: Design): Promise<void> {
  const clean = pruneAssets({ ...d, updated: Date.now() });
  const db = await open();
  if (!db) { memory.designs.set(d.id, clean); memory.meta.set(d.id, metaOf(clean)); return; }
  try {
    await tx(db, DESIGNS, 'readwrite', (s) => s.put(clean, d.id));
    await tx(db, META, 'readwrite', (s) => s.put(metaOf(clean), d.id));
  } catch (e) {
    throw new Error(/quota/i.test(String(e)) ? 'This device is out of storage space for designs. Delete old designs or download this one as a file.' : 'The design could not be saved on this device.');
  } finally { db.close(); }
}
export async function loadDesign(id: string): Promise<Design | null> {
  const db = await open();
  if (!db) return memory.designs.get(id) ?? null;
  try { const d = await tx<Design>(db, DESIGNS, 'readonly', (s) => s.get(id)); return d ? parseDesign(d) : null; } finally { db.close(); }
}
export async function listDesigns(): Promise<DesignMeta[]> {
  const db = await open();
  const all = db ? await tx<DesignMeta[]>(db, META, 'readonly', (s) => s.getAll()).finally(() => db.close()) : [...memory.meta.values()];
  return (all ?? []).sort((a, b) => b.updated - a.updated);
}
export async function deleteDesign(id: string): Promise<void> {
  const db = await open();
  if (!db) { memory.designs.delete(id); memory.meta.delete(id); return; }
  try { await tx(db, DESIGNS, 'readwrite', (s) => s.delete(id)); await tx(db, META, 'readwrite', (s) => s.delete(id)); } finally { db.close(); }
}

export const FILE_EXT = '.devvy-design';
export const designFile = (d: Design): Blob => new Blob([JSON.stringify(pruneAssets(d))], { type: 'application/json' });
export async function readDesignFile(f: Blob): Promise<Design> {
  let raw: unknown;
  try { raw = JSON.parse(await f.text()); } catch { throw new Error('This file is not a Devvy design (it is not JSON).'); }
  return parseDesign(raw);
}
