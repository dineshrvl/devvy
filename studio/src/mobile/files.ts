/**
 * The mobile edition's Files tab: files made by a tool (every export goes through the share sheet,
 * mobile/exportSheet.tsx) and files shared into the app from other apps (the PWA share target), kept
 * in this browser's IndexedDB on the phone. Nothing is uploaded. Oldest files go first once the total
 * passes the cap, so the store cannot fill the phone.
 */
import { create } from 'zustand';

export type FileOrigin = 'made' | 'shared' | 'picked';
export interface StoredFile { id: string; name: string; type: string; size: number; added: number; origin: FileOrigin; tool?: string }

const DB = 'devvy-mobile-files';
const STORE = 'files';
/** Keep at most this much (bytes) and this many files. */
export const CAP_BYTES = 300 * 1024 * 1024;
export const CAP_FILES = 200;

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') { rej(new Error('No IndexedDB')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then((db) => new Promise<T | undefined>((res, rej) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { res(req ? req.result : undefined); db.close(); };
    t.onerror = () => { rej(t.error); db.close(); };
  }));
}

interface Row extends StoredFile { blob: Blob }

export interface FilesState { files: StoredFile[]; loaded: boolean; refresh(): Promise<void> }
export const useFiles = create<FilesState>((set) => ({
  files: [], loaded: false,
  async refresh() {
    try {
      const rows = (await tx<Row[]>('readonly', (s) => s.getAll() as IDBRequest<Row[]>)) ?? [];
      set({ files: rows.map(({ blob: _b, ...meta }) => meta).sort((a, b) => b.added - a.added), loaded: true });
    } catch { set({ loaded: true }); }
  },
}));

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Keep a file on the phone. Returns its id. */
export async function keepFile(blob: Blob, name: string, origin: FileOrigin, tool?: string): Promise<string> {
  const id = newId();
  const row: Row = { id, name, type: blob.type || guessType(name), size: blob.size, added: Date.now(), origin, tool, blob };
  try {
    await tx('readwrite', (s) => s.put(row));
    await prune();
  } catch { /* storage full or blocked: the file is still offered to share or save */ }
  void useFiles.getState().refresh();
  return id;
}

export async function getFile(id: string): Promise<File | null> {
  try {
    const row = await tx<Row>('readonly', (s) => s.get(id) as IDBRequest<Row>);
    return row ? new File([row.blob], row.name, { type: row.type }) : null;
  } catch { return null; }
}

export async function deleteFile(id: string) {
  try { await tx('readwrite', (s) => s.delete(id)); } catch { /* gone already */ }
  void useFiles.getState().refresh();
}

export async function clearFiles() {
  try { await tx('readwrite', (s) => s.clear()); } catch { /* blocked */ }
  void useFiles.getState().refresh();
}

/** Oldest first, drop files until both caps hold. */
async function prune() {
  const rows = ((await tx<Row[]>('readonly', (s) => s.getAll() as IDBRequest<Row[]>)) ?? []).sort((a, b) => a.added - b.added);
  let total = rows.reduce((n, r) => n + r.size, 0);
  let count = rows.length;
  const drop: string[] = [];
  for (const r of rows) {
    if (total <= CAP_BYTES && count <= CAP_FILES) break;
    drop.push(r.id); total -= r.size; count--;
  }
  if (drop.length) await tx('readwrite', (s) => { for (const id of drop) s.delete(id); });
}

const TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4',
  zip: 'application/zip', csv: 'text/csv', txt: 'text/plain', svg: 'image/svg+xml', html: 'text/html', json: 'application/json',
};
export function guessType(name: string): string {
  return TYPES[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
}
