import { describe, expect, it, vi } from 'vitest';
import {
  createLocalStore, createStoreSelector, memoryBackend, newId,
  type CollectionsStore, type ProbeResult, type SavedItemInput,
} from './store';

const fresh = () => createLocalStore(memoryBackend());
const itemIn = (collection_id: string, folder_id: string | null, name = 'Item'): SavedItemInput => ({
  name, description: '', tool_id: 'json-formatter', tool_data: { input: name }, collection_id, folder_id,
});

describe('local collections store', () => {
  it('creates and lists collections, folders and items in the backend shapes', async () => {
    const s = fresh();
    expect(s.kind).toBe('local');
    expect(await s.listCollections()).toEqual([]);
    const c = await s.createCollection({ name: 'APIs', description: '' });
    expect(c).toMatchObject({ name: 'APIs', description: '' });
    expect(c.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await s.listCollections()).toEqual([c]);

    const f = await s.createFolder({ collection_id: c.id, name: 'Auth', parent_folder_id: null });
    expect(f).toMatchObject({ collection_id: c.id, name: 'Auth', parent_folder_id: null });
    const it1 = await s.createItem(itemIn(c.id, f.id, 'Token'));
    expect(it1).toMatchObject({ name: 'Token', tool_id: 'json-formatter', tool_data: { input: 'Token' }, collection_id: c.id, folder_id: f.id });
    expect(await s.listFolders(c.id)).toEqual([f]);
    expect(await s.listItems(c.id)).toEqual([it1]);
    expect(await s.getItem(it1.id)).toEqual(it1);
  });

  it('keeps collections apart', async () => {
    const s = fresh();
    const a = await s.createCollection({ name: 'A' });
    const b = await s.createCollection({ name: 'B' });
    await s.createItem(itemIn(a.id, null, 'in a'));
    expect(await s.listItems(b.id)).toEqual([]);
    expect((await s.listItems(a.id)).map((i) => i.name)).toEqual(['in a']);
  });

  it('updates an item in place and keeps its id and creation time', async () => {
    const s = fresh();
    const c = await s.createCollection({ name: 'C' });
    const it1 = await s.createItem(itemIn(c.id, null, 'Old'));
    const up = await s.updateItem(it1.id, { ...itemIn(c.id, null, 'Old'), tool_data: { input: 'new contents' } });
    expect(up).toMatchObject({ id: it1.id, created_at: it1.created_at, tool_data: { input: 'new contents' } });
    expect((await s.getItem(it1.id)).tool_data).toEqual({ input: 'new contents' });
    expect(await s.listItems(c.id)).toHaveLength(1);
    await expect(s.updateItem('missing', itemIn(c.id, null))).rejects.toThrow('Saved item not found');
  });

  it('deleting a folder removes its sub-folders and every item in them, nothing else', async () => {
    const s = fresh();
    const c = await s.createCollection({ name: 'C' });
    const top = await s.createFolder({ collection_id: c.id, name: 'top', parent_folder_id: null });
    const mid = await s.createFolder({ collection_id: c.id, name: 'mid', parent_folder_id: top.id });
    const deep = await s.createFolder({ collection_id: c.id, name: 'deep', parent_folder_id: mid.id });
    const other = await s.createFolder({ collection_id: c.id, name: 'other', parent_folder_id: null });
    await s.createItem(itemIn(c.id, top.id, 'a'));
    await s.createItem(itemIn(c.id, deep.id, 'b'));
    const keep1 = await s.createItem(itemIn(c.id, other.id, 'c'));
    const keep2 = await s.createItem(itemIn(c.id, null, 'd'));

    await s.deleteFolder(mid.id);
    expect((await s.listFolders(c.id)).map((f) => f.name).sort()).toEqual(['other', 'top']);
    expect((await s.listItems(c.id)).map((i) => i.name).sort()).toEqual(['a', 'c', 'd']);

    await s.deleteFolder(top.id);
    expect((await s.listFolders(c.id)).map((f) => f.id)).toEqual([other.id]);
    expect((await s.listItems(c.id)).map((i) => i.id).sort()).toEqual([keep1.id, keep2.id].sort());
  });

  it('deleting a collection removes its folders and items and leaves other collections alone', async () => {
    const s = fresh();
    const a = await s.createCollection({ name: 'A' });
    const b = await s.createCollection({ name: 'B' });
    const fa = await s.createFolder({ collection_id: a.id, name: 'f', parent_folder_id: null });
    await s.createFolder({ collection_id: a.id, name: 'g', parent_folder_id: fa.id });
    const ia = await s.createItem(itemIn(a.id, fa.id));
    const ib = await s.createItem(itemIn(b.id, null));

    await s.deleteCollection(a.id);
    expect((await s.listCollections()).map((c) => c.id)).toEqual([b.id]);
    expect(await s.listFolders(a.id)).toEqual([]);
    expect(await s.listItems(a.id)).toEqual([]);
    await expect(s.getItem(ia.id)).rejects.toThrow('Saved item not found');
    expect(await s.getItem(ib.id)).toEqual(ib);
  });

  it('refuses to put things in a collection or folder that does not exist', async () => {
    const s = fresh();
    await expect(s.createFolder({ collection_id: 'nope', name: 'x', parent_folder_id: null })).rejects.toThrow('Collection not found');
    const c = await s.createCollection({ name: 'C' });
    await expect(s.createItem(itemIn(c.id, 'no-folder'))).rejects.toThrow('Folder not found');
    await expect(s.deleteItem('nope')).rejects.toThrow('Saved item not found');
  });

  it('makes ids without crypto.randomUUID', () => {
    const real = globalThis.crypto.randomUUID;
    try {
      (globalThis.crypto as { randomUUID?: unknown }).randomUUID = undefined;
      const a = newId(), b = newId();
      expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(a).not.toBe(b);
    } finally {
      globalThis.crypto.randomUUID = real;
    }
  });
});

describe('choosing where collections are kept', () => {
  const backend = { kind: 'backend' } as CollectionsStore;
  const local = createLocalStore(memoryBackend());
  const selector = (probe: () => Promise<ProbeResult>, url = () => 'http://b') =>
    createStoreSelector({ probe: vi.fn(probe), local: () => local, backend, url });

  it('uses this device when the backend is down, without probing', async () => {
    const probe = vi.fn(async (): Promise<ProbeResult> => 'yes');
    const sel = createStoreSelector({ probe, local: () => local, backend, url: () => 'http://b' });
    expect(await sel.select(false)).toBe(local);
    expect(sel.active()).toBe('local');
    expect(probe).not.toHaveBeenCalled();
  });

  it('waits while the backend health is unknown', async () => {
    const sel = selector(async () => 'yes');
    expect(await sel.select(null)).toBeNull();
    expect(sel.active()).toBeNull();
  });

  it('falls back to this device when the backend does not serve collections (404 / 401), and remembers it', async () => {
    const probe = vi.fn(async (): Promise<ProbeResult> => 'no');
    const sel = createStoreSelector({ probe, local: () => local, backend, url: () => 'http://b' });
    expect(await sel.select(true)).toBe(local);
    expect(await sel.select(true)).toBe(local);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(sel.active()).toBe('local');
  });

  it('falls back to this device when the probe fails or throws, and probes again later', async () => {
    let n = 0;
    const probe = vi.fn(async (): Promise<ProbeResult> => { if (n++ === 0) throw new Error('boom'); return 'down'; });
    const sel = createStoreSelector({ probe, local: () => local, backend, url: () => 'http://b' });
    expect(await sel.select(true)).toBe(local);
    expect(await sel.select(true)).toBe(local);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('uses the backend when it serves collections, and stays on it through a health blip', async () => {
    const probe = vi.fn(async (): Promise<ProbeResult> => 'yes');
    const sel = createStoreSelector({ probe, local: () => local, backend, url: () => 'http://b' });
    expect(await sel.select(true)).toBe(backend);
    expect(sel.active()).toBe('backend');
    expect(await sel.select(false)).toBe(backend);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('decides per backend URL', async () => {
    let url = 'http://public';
    const probe = vi.fn(async (): Promise<ProbeResult> => (url === 'http://public' ? 'no' : 'yes'));
    const sel = createStoreSelector({ probe, local: () => local, backend, url: () => url });
    expect(await sel.select(true)).toBe(local);
    url = 'http://desktop';
    expect(await sel.select(true)).toBe(backend);
  });
});

describe('probeBackend', () => {
  it('reports 404 as "no" and an unreachable backend as "down"', async () => {
    const { probeBackend } = await import('./store');
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    try {
      fetchMock.mockResolvedValueOnce(new Response('{"detail":"Not Found"}', { status: 404, statusText: 'Not Found' }));
      expect(await probeBackend()).toBe('no');
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      expect(await probeBackend()).toBe('down');
      fetchMock.mockResolvedValueOnce(new Response('{"collections":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
      expect(await probeBackend()).toBe('yes');
    } finally {
      fetchMock.mockRestore();
    }
  });
});
