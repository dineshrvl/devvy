/**
 * Local storage for workflows, their saved versions and run history, in IndexedDB
 * (database "devvy-workflows"). Where IndexedDB is missing (tests, some private modes) an
 * in-memory store is used, so nothing persists but everything works.
 */
import type { Workflow } from './model';

export interface StepRecord {
  status: string; ms?: number; attempts?: number; error?: string; note?: string; logs: string[];
  inputs?: Record<string, unknown>; outputs?: Record<string, unknown>;
}
export interface RunRecord {
  id: string; workflowId: string; workflowName: string;
  startedAt: number; ms: number; status: 'done' | 'failed' | 'cancelled'; error?: string;
  /** all, from:<step>, only:<step> */
  scope: string;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  steps: Record<string, StepRecord>;
}
export interface VersionRecord { workflowId: string; savedAt: number; workflow: Workflow }

const DB = 'devvy-workflows';
const KEEP_VERSIONS = 30;
const KEEP_RUNS = 25;

interface Backend {
  getAll<T>(store: string): Promise<T[]>;
  put(store: string, value: unknown): Promise<void>;
  del(store: string, key: IDBValidKey): Promise<void>;
}

function memoryBackend(): Backend {
  const stores: Record<string, Map<string, unknown>> = { workflows: new Map(), versions: new Map(), runs: new Map() };
  const keyOf = (store: string, v: any) => (store === 'versions' ? `${v.workflowId}:${v.savedAt}` : v.id);
  return {
    async getAll<T>(store: string) { return [...stores[store].values()].map((v) => structuredClone(v)) as T[]; },
    async put(store, value) { stores[store].set(keyOf(store, value), value); },
    async del(store, key) { stores[store].delete(Array.isArray(key) ? key.join(':') : String(key)); },
  };
}

function idbBackend(): Backend {
  let dbp: Promise<IDBDatabase> | null = null;
  const open = () => dbp ??= new Promise<IDBDatabase>((res, rej) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('workflows')) db.createObjectStore('workflows', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('versions')) db.createObjectStore('versions', { keyPath: ['workflowId', 'savedAt'] });
      if (!db.objectStoreNames.contains('runs')) db.createObjectStore('runs', { keyPath: 'id' });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
  const tx = async <T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const db = await open();
    return new Promise<T>((res, rej) => {
      const r = fn(db.transaction(store, mode).objectStore(store));
      r.onsuccess = () => res(r.result as T);
      r.onerror = () => rej(r.error);
    });
  };
  return {
    getAll: <T>(store: string) => tx<T[]>(store, 'readonly', (s) => s.getAll()),
    put: async (store, value) => { await tx(store, 'readwrite', (s) => s.put(value)); },
    del: async (store, key) => { await tx(store, 'readwrite', (s) => s.delete(key)); },
  };
}

let backend: Backend = typeof indexedDB !== 'undefined' ? idbBackend() : memoryBackend();
/** Tests: start from an empty in-memory store. */
export function useMemoryStorage() { backend = memoryBackend(); }

export async function listWorkflows(): Promise<Workflow[]> {
  try { return (await backend.getAll<Workflow>('workflows')).sort((a, b) => b.updatedAt - a.updatedAt); }
  catch { backend = memoryBackend(); return []; }
}

const lastVersion = new Map<string, number>();
/** Save the workflow. A version is kept at most once a minute, or whenever `version` is set. */
export async function saveWorkflow(wf: Workflow, opts: { version?: boolean } = {}): Promise<void> {
  // Blobs (files pinned on a step) cannot be stored reliably everywhere; pinned data stays in memory.
  const { pinned: _p, ...clean } = wf as Workflow & { pinned?: unknown };
  const stored = { ...clean, steps: wf.steps.map(({ pinned: _x, ...s }) => s) } as Workflow;
  await backend.put('workflows', stored);
  const last = lastVersion.get(wf.id) ?? 0;
  if (opts.version || Date.now() - last > 60_000) {
    lastVersion.set(wf.id, Date.now());
    await backend.put('versions', { workflowId: wf.id, savedAt: Date.now(), workflow: stored } satisfies VersionRecord);
    const all = (await backend.getAll<VersionRecord>('versions')).filter((v) => v.workflowId === wf.id).sort((a, b) => b.savedAt - a.savedAt);
    for (const v of all.slice(KEEP_VERSIONS)) await backend.del('versions', [v.workflowId, v.savedAt]);
  }
}

export async function deleteWorkflow(id: string): Promise<void> {
  await backend.del('workflows', id);
  for (const v of (await backend.getAll<VersionRecord>('versions')).filter((x) => x.workflowId === id)) await backend.del('versions', [v.workflowId, v.savedAt]);
  for (const r of (await backend.getAll<RunRecord>('runs')).filter((x) => x.workflowId === id)) await backend.del('runs', r.id);
}

export async function listVersions(id: string): Promise<VersionRecord[]> {
  return (await backend.getAll<VersionRecord>('versions')).filter((v) => v.workflowId === id).sort((a, b) => b.savedAt - a.savedAt);
}

export async function saveRun(r: RunRecord): Promise<void> {
  await backend.put('runs', r);
  const all = (await backend.getAll<RunRecord>('runs')).filter((x) => x.workflowId === r.workflowId).sort((a, b) => b.startedAt - a.startedAt);
  for (const old of all.slice(KEEP_RUNS)) await backend.del('runs', old.id);
}

export async function listRuns(workflowId: string): Promise<RunRecord[]> {
  return (await backend.getAll<RunRecord>('runs')).filter((r) => r.workflowId === workflowId).sort((a, b) => b.startedAt - a.startedAt);
}

export async function clearRuns(workflowId: string): Promise<void> {
  for (const r of await listRuns(workflowId)) await backend.del('runs', r.id);
}
