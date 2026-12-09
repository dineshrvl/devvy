import { describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({
  TreeItem: class {}, EventEmitter: class { event = () => ({ dispose() {} }); fire() {} }, ThemeIcon: class { static Folder = {}; },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
}));

import {
  APP_STATE_KEY, AppState, HIDDEN, WORKFLOWS_NS, get, list, put, putTools, putVariables, putWorkflows, toolRecords, variableRecords,
  type EntryStore, type Owners,
} from '../../src/aiRecords';
import { AppCollections } from '../../src/appCollections';
import { SyncHub, type Memento } from '../../src/sync';
import type { StoreItem } from '../../src/userStore';

const memStore = (): EntryStore & { entries: Map<string, StoreItem> } => {
  const entries = new Map<string, StoreItem>();
  return {
    entries,
    list: () => [...entries.values()].map((e) => structuredClone(e)),
    async put(items) {
      let n = 0;
      for (const it of items) { const k = `${it.ns}/${it.key}`; const h = entries.get(k); if (h && h.updated >= it.updated) continue; entries.set(k, structuredClone(it)); n++; }
      return n;
    },
  };
};
const mem = (): Memento => { const d: Record<string, unknown> = {}; return { get: <T,>(k: string) => d[k] as T | undefined, update: async (k: string, v: unknown) => { d[k] = v; } }; };

const state = {
  activeEnvId: 'dev',
  envs: [{ id: 'dev', name: 'Dev', vars: [
    { key: 'baseUrl', value: 'http://localhost:4000' },
    { key: 'token', value: 's3cret', secret: true },
    { key: 'apiKey', value: '', secret: true, sid: 'sec-1' },
    { key: 'empty', value: '', secret: true },
  ] }],
  userTools: [{ id: 'mine', name: 'Mine', kind: 'script', allowNetwork: true }],
};

describe('variables', () => {
  it('never shows a secret value', () => {
    const recs = variableRecords(state);
    expect(JSON.stringify(recs)).not.toContain('s3cret');
    expect(recs.find((r) => r.id === 'dev/token')?.value).toEqual({ key: 'token', value: HIDDEN, secret: true });
    expect(recs.find((r) => r.id === 'dev/apiKey')?.value).toMatchObject({ value: HIDDEN, secret: true });
    expect(recs.find((r) => r.id === 'dev/empty')?.value).toEqual({ key: 'empty', value: '', secret: true });
    expect(recs.find((r) => r.id === 'dev/baseUrl')?.value).toEqual({ key: 'baseUrl', value: 'http://localhost:4000' });
  });
  it('adds plain variables, empty secrets and environments', () => {
    const s = putVariables(state, [
      { kind: 'env', id: 'local', value: { name: 'local' } },
      { kind: 'var', id: 'local/baseUrl', value: { key: 'baseUrl', value: 'http://localhost:4000' } },
      { kind: 'var', id: 'local/token', value: { key: 'token', value: '', secret: true } },
    ]);
    const local = s.envs.find((e: any) => e.id === 'local');
    expect(local.vars).toEqual([{ key: 'baseUrl', value: 'http://localhost:4000' }, { key: 'token', value: '', secret: true }]);
    // The user's own secrets are untouched.
    expect(s.envs[0].vars[1]).toEqual({ key: 'token', value: 's3cret', secret: true });
    expect(s.activeEnvId).toBe('dev');
  });
  it('never leaves no environment: the app would keep its own copy, undoing the removal', () => {
    expect(variableRecords({}).map((r) => r.id)).toEqual(['default']);
    const added = putVariables({}, [{ kind: 'env', id: 'local', value: { name: 'local' } }]);
    expect(added.envs.map((e: any) => e.id)).toEqual(['default', 'local']);
    const s = putVariables({ envs: [{ id: 'local', name: 'local', vars: [] }], activeEnvId: 'local' }, [{ kind: 'env', id: 'local', value: null }]);
    expect(s.envs).toEqual([{ id: 'default', name: 'Default', vars: [] }]);
    expect(s.activeEnvId).toBe('default');
  });
  it('refuses to change, remove or fill in secrets', () => {
    expect(() => putVariables(state, [{ kind: 'var', id: 'dev/token', value: { key: 'token', value: 'x' } }])).toThrow(/secret/);
    expect(() => putVariables(state, [{ kind: 'var', id: 'dev/apiKey', value: null }])).toThrow(/secret/);
    expect(() => putVariables(state, [{ kind: 'var', id: 'dev/new', value: { key: 'new', value: 'x', secret: true } }])).toThrow(/empty/);
    expect(() => putVariables(state, [{ kind: 'env', id: 'dev', value: null }])).toThrow(/secrets/);
    // An empty secret placeholder may be removed (undo of one the AI added).
    expect(putVariables(state, [{ kind: 'var', id: 'dev/empty', value: null }]).envs[0].vars).toHaveLength(3);
  });
});

describe('My tools', () => {
  it('neither shows nor sets device permissions, and keeps the user\'s', () => {
    expect(toolRecords(state)[0].value).toEqual({ id: 'mine', name: 'Mine', kind: 'script' });
    const s = putTools(state, [
      { kind: 'tool', id: 'mine', value: { id: 'mine', name: 'Renamed', kind: 'script', allowNetwork: false } },
      { kind: 'tool', id: 'new', value: { id: 'new', name: 'New', kind: 'script', allowSecrets: true, allowNetwork: true } },
    ]);
    expect(s.userTools).toEqual([
      { id: 'mine', name: 'Renamed', kind: 'script', allowNetwork: true },
      { id: 'new', name: 'New', kind: 'script' },
    ]);
  });
});

describe('workflows', () => {
  it('writes newer than the saved data and keeps a workflow\'s access to secrets', async () => {
    const store = memStore();
    await store.put([{ ns: WORKFLOWS_NS, key: 'w1', value: { id: 'w1', name: 'W', steps: [], allowSecrets: true }, updated: Date.now() + 60_000 }]);
    const t = await putWorkflows(store, [{ kind: 'workflow', id: 'w1', value: { id: 'w1', name: 'W2', steps: [], allowSecrets: false } }]);
    const it = store.entries.get(`${WORKFLOWS_NS}/w1`)!;
    expect(it.updated).toBe(t);
    expect(it.value).toEqual({ id: 'w1', name: 'W2', steps: [], allowSecrets: true });
    await putWorkflows(store, [{ kind: 'workflow', id: 'w1', value: null }]);
    expect(store.entries.get(`${WORKFLOWS_NS}/w1`)!.value).toBeNull();
  });
});

describe('the owners the AI writes through', () => {
  function owners() {
    const store = memStore();
    const shared: [string, string][] = [];
    const sent: unknown[] = [];
    const hub = new SyncHub(mem(), (m) => sent.push(m));
    const colStore = memStore();
    const app = new AppCollections(() => colStore, () => sent.push({ type: 'appCollections' }));
    let storeChanged = 0;
    const o: Owners = {
      collections: app, requests: hub, state: new AppState(() => store, (n, v) => shared.push([n, v])), store: () => store,
      storeChanged: () => { storeChanged++; },
    };
    return { o, store, shared, sent, hub, app, changed: () => storeChanged };
  }

  it('saves API requests to the API Client\'s collection and tells every view', async () => {
    const { o, sent, hub } = owners();
    await put(o, 'requests', [{ kind: 'request', id: 'r1', value: { id: 'r1', name: 'GET /orders', folderId: null, state: { method: 'GET', url: '{{baseUrl}}/orders' } } }]);
    expect(hub.collection.requests).toHaveLength(1);
    expect(sent).toContainEqual(expect.objectContaining({ type: 'collection' }));
    expect(get(o, 'requests', 'request', 'r1')).toMatchObject({ name: 'GET /orders' });
    await put(o, 'requests', [{ kind: 'request', id: 'r1', value: null }]);
    expect(list(o, 'requests')).toEqual([]);
    await expect(put(o, 'requests', [{ kind: 'env', id: 'x', value: {} }])).rejects.toThrow(/request/);
  });

  it('saves the app\'s collections and tells every view', async () => {
    const { o, sent } = owners();
    await put(o, 'collections', [{ kind: 'collection', id: 'c1', value: { id: 'c1', name: 'Orders' } }]);
    expect(list(o, 'collections')).toEqual([{ kind: 'collection', id: 'c1', value: expect.objectContaining({ name: 'Orders' }) }]);
    expect(sent).toContainEqual({ type: 'appCollections' });
  });

  it('writes variables to the saved state and shares them with every view', async () => {
    const { o, store, shared } = owners();
    await put(o, 'variables', [{ kind: 'env', id: 'local', value: { name: 'local' } }, { kind: 'var', id: 'local/baseUrl', value: { key: 'baseUrl', value: 'http://localhost:4000' } }]);
    const saved = JSON.parse(store.entries.get(`ls/${APP_STATE_KEY}`)!.value as string);
    // The app's default environment stays, as the app shows it while none are saved.
    expect(saved.state.envs).toEqual([{ id: 'default', name: 'Default', vars: [] }, { id: 'local', name: 'local', vars: [{ key: 'baseUrl', value: 'http://localhost:4000' }] }]);
    expect(shared).toHaveLength(1);
    expect(shared[0][0]).toBe(APP_STATE_KEY);
    // An env read for undo leaves out which one is active.
    expect(get(o, 'variables', 'env', 'local')).toEqual({ id: 'local', name: 'local' });
  });

  it('reads the newest state: what a view shared since the file was written', async () => {
    const { o } = owners();
    await put(o, 'variables', [{ kind: 'env', id: 'a', value: { name: 'A' } }]);
    await new Promise((r) => setTimeout(r, 5));
    o.state.noteShared(APP_STATE_KEY, JSON.stringify({ state: { envs: [{ id: 'b', name: 'B', vars: [] }] }, version: 1 }));
    expect(list(o, 'variables').map((r) => r.id)).toEqual(['b']);
  });

  it('asks the views to read workflows again', async () => {
    const { o, changed } = owners();
    await put(o, 'workflows', [{ kind: 'workflow', id: 'w1', value: { id: 'w1', name: 'W', steps: [] } }]);
    expect(changed()).toBe(1);
    expect(list(o, 'workflows')).toEqual([{ kind: 'workflow', id: 'w1', value: { id: 'w1', name: 'W', steps: [] } }]);
  });

  it('refuses bad changes and unknown areas', async () => {
    const { o } = owners();
    await expect(put(o, 'variables', 'nope')).rejects.toThrow();
    await expect(put(o, 'mocks', [])).rejects.toThrow(/Unknown/);
    expect(() => list(o, 'secrets')).toThrow(/Unknown/);
  });
});
