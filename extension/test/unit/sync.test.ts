import { describe, expect, it } from 'vitest';
import { SyncHub, cleanCollection, describeRequest, groupCollection, mergeCollections, mergeLists, resolveIncoming, screenForRequest, type Memento } from '../../src/sync';
import { favoriteEntry, instanceKey, nextInstance, splitInstanceKey, tabTitle } from '../../src/browse';
import { bootstrapScript, js } from '../../src/html';
import { isFromApp } from '../../src/protocol';
import type { EntryInfo } from '../../src/core';

const mem = (init: Record<string, unknown> = {}): Memento & { data: Record<string, unknown> } => {
  const data = { ...init };
  return { data, get: <T,>(k: string) => data[k] as T | undefined, update: async (k: string, v: unknown) => { data[k] = v; } };
};

describe('favourites between the sidebar and the tabs', () => {
  it('merges once, the first time a page meets the extension, then the extension wins', async () => {
    const sent: unknown[] = [];
    const hub = new SyncHub(mem({ 'devvy.favoriteTools': ['jwt'] }), (m, except) => sent.push({ m, except }));
    expect(await hub.favoritesFromApp({ list: ['base64', 'jwt'], initial: true, fresh: true }, 'pageA')).toEqual(['jwt', 'base64']);
    expect(sent).toEqual([{ m: { type: 'favorites', list: ['jwt', 'base64'] }, except: 'pageA' }]);
    // A page that synced before and kept an old copy gets the extension's.
    expect(await hub.favoritesFromApp({ list: ['uuid'], initial: true, fresh: false }, 'pageB')).toEqual(['jwt', 'base64']);
    expect(sent).toHaveLength(1);
    // A change made in a page is taken as it is, and passed to the others.
    expect(await hub.favoritesFromApp({ list: ['jwt'] }, 'pageB')).toEqual(['jwt']);
    expect(hub.favorites).toEqual(['jwt']);
    expect(sent).toHaveLength(2);
  });
  it('tells the sidebar when they change, and nobody when they do not', async () => {
    const hub = new SyncHub(mem(), () => undefined);
    let n = 0;
    hub.onDidChange(() => n++);
    await hub.setFavorites(['a']);
    await hub.setFavorites(['a']);
    expect(n).toBe(1);
  });
  it('adopts a page\'s list when the extension never had one', () => {
    expect(resolveIncoming(undefined, ['x'], { initial: true, fresh: false }, mergeLists)).toEqual(['x']);
  });
  it('lists a mode starred in the app as that mode', () => {
    const entries: EntryInfo[] = [
      { slug: 'json-tools', name: 'JSON Tools', tool: 'json-tools', toolName: 'JSON Tools', category: 'data', description: '' },
      { slug: 'json-format', name: 'Format JSON', tool: 'json-tools', toolName: 'JSON Tools', category: 'data', description: '' },
    ];
    expect(favoriteEntry(entries, 'json-format')?.name).toBe('Format JSON');
    expect(favoriteEntry(entries, 'json-tools')?.name).toBe('JSON Tools');
    expect(favoriteEntry(entries, 'gone')).toBeUndefined();
  });
});

describe('the API collection', () => {
  const c = cleanCollection({
    folders: [{ id: 'f1', name: 'Users' }, { bad: 1 }],
    requests: [
      { id: 'r1', folderId: 'f1', name: 'List users', request: { method: 'GET', url: 'https://x/users' } },
      { id: 'r2', folderId: null, name: 'Say hello', kind: 'grpc', payload: { service: 'Greeter', method: 'SayHello' }, request: {} },
      { id: 'r3', folderId: 'gone', name: 'Stream', kind: 'sse', request: { url: 'https://x/events' } },
      { name: 'no id' },
    ],
  });
  it('drops what is malformed', () => {
    expect(c.folders).toHaveLength(1);
    expect(c.requests.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
    expect(cleanCollection(null)).toEqual({ folders: [], requests: [] });
  });
  it('groups by folder, with requests in no folder (or a folder that is gone) last', () => {
    const g = groupCollection(c);
    expect(g.map((x) => [x.folder?.name ?? null, x.requests.map((r) => r.id)])).toEqual([['Users', ['r1']], [null, ['r2', 'r3']]]);
  });
  it('describes each kind and opens it in its screen', () => {
    expect(c.requests.map(describeRequest)).toEqual(['GET https://x/users', 'gRPC Greeter/SayHello', 'SSE https://x/events']);
    expect(c.requests.map(screenForRequest)).toEqual(['rest-api-tester', 'grpc-tester', 'rest-api-tester']);
  });
  it('merges two copies by id, the first winning', () => {
    const other = cleanCollection({ folders: [{ id: 'f2', name: 'Orders' }], requests: [{ id: 'r1', folderId: null, name: 'Old name' }, { id: 'r9', folderId: 'f2', name: 'New' }] });
    const m = mergeCollections(c, other);
    expect(m.requests.find((r) => r.id === 'r1')?.name).toBe('List users');
    expect(m.requests.map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r9']);
    expect(m.folders.map((f) => f.id)).toEqual(['f1', 'f2']);
  });
  it('keeps a saved request and passes it to the other tabs', async () => {
    const sent: unknown[] = [];
    const hub = new SyncHub(mem(), (m) => sent.push(m));
    const got = await hub.collectionFromApp({ collection: c, initial: true, fresh: true }, 'p');
    expect(got.requests).toHaveLength(3);
    expect(hub.collection.requests).toHaveLength(3);
    expect(sent).toHaveLength(1);
    await hub.collectionFromApp({ collection: c }, 'p');
    expect(sent).toHaveLength(1);
  });
});

describe('several tabs of a tool', () => {
  it('keys, numbers and names them', () => {
    expect(instanceKey('jwt')).toBe('jwt');
    expect(instanceKey('jwt', '2')).toBe('jwt~2');
    expect(instanceKey('jwt', 'bad key!')).toBe('jwt');
    expect(splitInstanceKey('jwt~3')).toEqual({ tool: 'jwt', instance: '3' });
    expect(splitInstanceKey('jwt')).toEqual({ tool: 'jwt', instance: '' });
    expect(nextInstance([''])).toBe('2');
    expect(nextInstance(['', '2', '4'])).toBe('3');
    expect(tabTitle('gRPC Tester', undefined, '')).toBe('gRPC Tester');
    expect(tabTitle('gRPC Tester', undefined, '2')).toBe('gRPC Tester (2)');
    expect(tabTitle('gRPC Tester', '  Prod  ', '2')).toBe('Prod');
  });
  it('keeps the instance and the name in the webview state, safely', () => {
    const s = bootstrapScript({ kind: 'vscode', view: 'tool', tool: 'grpc-tester', instance: '2', title: 'a</script><b>' }, false);
    expect(s).toContain('st0.instance = "2"');
    expect(s).toContain("m.type !== 'tabState'");
    expect(s).not.toContain('</script>');
    expect(js('</script>')).toBe('"\\u003c/script>"');
  });
  it('accepts the page\'s snapshot answer', () => {
    expect(isFromApp({ type: 'snapshotResult', id: 's1', seed: null })).toBe(true);
    expect(isFromApp({ type: 'snapshotResult' })).toBe(false);
  });
});

describe('saves in a row', () => {
  it('build on the newest copy even when VS Code briefly hands back an older one', async () => {
    // globalState can echo the write before last back from storage for a moment (seen in VS Code 1.149).
    const data: Record<string, unknown> = {};
    let lagging: unknown;
    const memento: Memento = { get: <T,>(k: string) => (lagging ?? data[k]) as T | undefined, update: async (k: string, v: unknown) => { lagging = data[k]; data[k] = v; } };
    const hub = new SyncHub(memento, () => undefined);
    await hub.putRecords([{ kind: 'folder', id: 'f1', value: { name: 'Orders' } }]);
    await hub.putRecords([{ kind: 'request', id: 'r1', value: { name: 'GET /orders', folderId: 'f1' } }]);
    await hub.putRecords([{ kind: 'request', id: 'r2', value: { name: 'POST /orders', folderId: 'f1' } }]);
    expect(hub.collection.requests.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect((data['devvy.apiCollection'] as { requests: unknown[] }).requests).toHaveLength(2);
  });
});
