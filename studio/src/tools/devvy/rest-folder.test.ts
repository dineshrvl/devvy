// Keeping the API Client's collection in step with a folder (legacy/api/rest-folder.ts), with a folder in memory.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from '~/state/store';
import { FolderSync, diffFiles, exportZip, importZip, linkFolder, unlinkFolder, type FolderIO, type FolderLink, type SyncEvents } from '@/api/rest-folder';
import { loadCollection, saveCollection, saveCollectionVars, loadCollectionVars } from '@/api/rest-io';
import { defaultState, rid } from '@/api/rest-model';
import type { FileMap } from '@/api/rest-files';

function memoryIO(files: FileMap = {}): FolderIO & { files: FileMap; writes: Record<string, string | null>[] } {
  const io = {
    kind: 'desktop' as const, root: '/repo/devvy', files, writes: [] as Record<string, string | null>[],
    read: async () => ({ ...io.files }),
    write: async (changes: Record<string, string | null>) => {
      io.writes.push(changes);
      for (const [k, v] of Object.entries(changes)) { if (v === null) delete io.files[k]; else io.files[k] = v; }
    },
  };
  return io;
}
const events = (choice: 'disk' | 'mine' = 'disk') => {
  const ev = { conflict: vi.fn(async () => choice), notice: vi.fn(), changed: vi.fn() } satisfies SyncEvents;
  return ev;
};
const request = (name: string, url: string, folderId: string | null = null) => ({ id: rid(), folderId, name, request: { ...defaultState(), name, url } });

beforeEach(() => {
  localStorage.clear();
  unlinkFolder();
  saveCollection({ folders: [], requests: [] });
  saveCollectionVars({});
  const s = useStore.getState();
  s.saveEnvs([{ id: 'default', name: 'Default', vars: [] }, { id: 'e1', name: 'Local', vars: [{ key: 'baseUrl', value: 'http://localhost' }, { key: 'token', value: 'very-secret', secret: true }] }], 'e1');
});

describe('a linked collection folder', () => {
  it('Save writes the collection and its environments without secret values', async () => {
    saveCollection({ folders: [], requests: [request('Ping', '{{baseUrl}}/ping')] });
    const io = memoryIO();
    const sync = await linkFolder(io, 'save', events(), 'My API');
    sync.stop();
    expect(Object.keys(io.files).sort()).toEqual(['devvy.yaml', 'environments/local.yaml', 'ping.yaml']);
    expect(io.files['environments/local.yaml']).toContain('- key: token\n    secret: true');
    expect(Object.values(io.files).join()).not.toContain('very-secret');
    // A variable not marked secret but named like a credential is not written either.
    const st = useStore.getState();
    st.saveEnvs(st.envs.map((e) => (e.name === 'Local' ? { ...e, vars: [...e.vars, { key: 'apiKey', value: 'plain-but-secret' }] } : e)), st.activeEnvId);
    await sync.push();
    expect(io.files['environments/local.yaml']).toContain('- key: apiKey\n    secret: true');
    expect(Object.values(io.files).join()).not.toContain('plain-but-secret');
  });

  it('writes only the files an app change touched', async () => {
    const ping = request('Ping', 'http://x/ping'); const health = request('Health', 'http://x/health');
    saveCollection({ folders: [], requests: [ping, health] });
    const io = memoryIO();
    const sync = await linkFolder(io, 'save', events());
    sync.stop();
    io.writes.length = 0;
    saveCollection({ folders: [], requests: [{ ...ping, request: { ...ping.request, url: 'http://x/ping2' } }, health] });
    await sync.push();
    expect(io.writes).toEqual([{ 'ping.yaml': expect.stringContaining('url: http://x/ping2') }]);
    // Renaming a request renames its file (and the manifest's order follows).
    io.writes.length = 0;
    saveCollection({ folders: [], requests: [{ ...ping, name: 'Ping again' }, health] });
    await sync.push();
    expect(io.writes[0]).toEqual({ 'ping-again.yaml': expect.stringContaining('name: Ping again'), 'devvy.yaml': expect.any(String), 'ping.yaml': null });
  });

  it('loads changes made on disk, keeping the app\'s ids and secret values', async () => {
    const ping = request('Ping', 'http://x/ping');
    saveCollection({ folders: [], requests: [ping] });
    const io = memoryIO();
    const sync = await linkFolder(io, 'save', events());
    sync.stop();
    io.files['ping.yaml'] = io.files['ping.yaml'].replace('http://x/ping', 'http://x/pong');
    io.files['added.yaml'] = 'name: Added\nurl: http://x/added\n';
    io.files['environments/local.yaml'] = 'name: Local\nvariables:\n  - key: baseUrl\n    value: http://staging\n  - key: token\n    secret: true\n';
    await sync.poll();
    const c = loadCollection();
    expect(c.requests.map((r) => [r.name, r.request.url])).toEqual([['Ping', 'http://x/pong'], ['Added', 'http://x/added']]);
    expect(c.requests[0].id).toBe(ping.id);
    const local = useStore.getState().envs.find((e) => e.name === 'Local')!;
    expect(local.vars).toEqual([{ key: 'baseUrl', value: 'http://staging' }, { key: 'token', value: 'very-secret', secret: true }]);
    // Nothing is written back after loading.
    io.writes.length = 0;
    await sync.push();
    expect(io.writes).toEqual([]);
  });

  it('asks when the folder changed on disk while the app has unwritten changes', async () => {
    saveCollection({ folders: [], requests: [request('Ping', 'http://x/ping')] });
    const io = memoryIO();
    const ev = events('mine');
    const sync = await linkFolder(io, 'save', ev);
    sync.stop();
    io.files['ping.yaml'] = io.files['ping.yaml'].replace('http://x/ping', 'http://x/theirs');
    const c = loadCollection();
    saveCollection({ folders: [], requests: [{ ...c.requests[0], request: { ...c.requests[0].request, url: 'http://x/mine' } }] });
    await sync.poll();
    expect(ev.conflict).toHaveBeenCalledTimes(1);
    expect(io.files['ping.yaml']).toContain('http://x/mine');

    const ev2 = events('disk');
    const link: FolderLink = { ...sync.link };
    const other = new FolderSync(io, link, ev2);
    other.lastDisk = { ...io.files }; other.lastApp = { ...io.files };
    io.files['ping.yaml'] = io.files['ping.yaml'].replace('http://x/mine', 'http://x/theirs-again');
    const now = loadCollection();
    saveCollection({ folders: [], requests: [{ ...now.requests[0], request: { ...now.requests[0].request, url: 'http://x/mine-again' } }] });
    await other.push();
    expect(ev2.conflict).toHaveBeenCalledTimes(1);
    expect(loadCollection().requests[0].request.url).toBe('http://x/theirs-again');
  });

  it('Open replaces the app\'s collection with the folder\'s', async () => {
    saveCollection({ folders: [], requests: [request('Old', 'http://x/old')] });
    const io = memoryIO({ 'devvy.yaml': 'devvy: collection\nversion: 1\nname: Theirs\nvariables:\n  - key: host\n    value: x.test\n', 'users/_folder.yaml': 'name: Users\n', 'users/list.yaml': 'name: List\nurl: https://{{host}}/users\n' });
    const sync = await linkFolder(io, 'open', events());
    sync.stop();
    const c = loadCollection();
    expect(c.folders.map((f) => f.name)).toEqual(['Users']);
    expect(c.requests.map((r) => r.name)).toEqual(['List']);
    expect(loadCollectionVars()).toEqual({ host: 'x.test' });
    expect(sync.link.name).toBe('Theirs');
    expect(io.writes).toEqual([]);
  });

  it('resumes after a restart, writing app changes made while it was closed', async () => {
    saveCollection({ folders: [], requests: [request('Ping', 'http://x/ping')] });
    const io = memoryIO();
    const sync = await linkFolder(io, 'save', events());
    sync.stop();
    const c = loadCollection();
    saveCollection({ folders: [], requests: [...c.requests, request('New', 'http://x/new')] });
    const again = new FolderSync(io, { ...sync.link }, events());
    await again.resume();
    expect(io.files['new.yaml']).toContain('url: http://x/new');
  });
});

describe('zip export and import (web app)', () => {
  it('exports the folder as a zip and reads it back', async () => {
    saveCollection({ folders: [], requests: [request('Ping', 'http://x/ping')] });
    const blob = await exportZip('My API');
    saveCollection({ folders: [], requests: [] });
    const got = await importZip(new Uint8Array(await blob.arrayBuffer()));
    expect(got).toMatchObject({ name: 'My API', requests: 1, environments: 1 });
    expect(loadCollection().requests[0].request.url).toBe('http://x/ping');
  });
  it('refuses a zip without a collection', async () => {
    const JSZip = (await import('jszip')).default;
    const z = new JSZip(); z.file('a.txt', 'x');
    await expect(importZip(await z.generateAsync({ type: 'uint8array' }))).rejects.toThrow(/devvy\.yaml is missing/);
  });
});

it('diffs file sets', () => {
  expect(diffFiles({ a: '1', b: '2' }, { a: '1', b: '3', c: '4' })).toEqual({ b: '3', c: '4' });
  expect(diffFiles({ a: '1' }, {})).toEqual({ a: null });
});
