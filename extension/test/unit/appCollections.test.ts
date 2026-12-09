import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const { TreeItem, EventEmitter, ThemeIcon } = vi.hoisted(() => {
  class TreeItem { id?: string; description?: string; tooltip?: string; iconPath?: unknown; contextValue?: string; command?: unknown; constructor(public label: string, public collapsibleState: number) {} }
  class EventEmitter { private l = new Set<(e: unknown) => void>(); event = (f: (e: unknown) => void) => { this.l.add(f); return { dispose: () => this.l.delete(f) }; }; fire(e: unknown) { this.l.forEach((f) => f(e)); } }
  class ThemeIcon { static Folder = new ThemeIcon('folder'); constructor(public id: string) {} }
  return { TreeItem, EventEmitter, ThemeIcon };
});
vi.mock('vscode', () => ({ TreeItem, EventEmitter, ThemeIcon, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 } }));

import { AppCollections, LEGACY_TOOL_SCREENS, folderPath, slugForSavedTool, type EntryStore } from '../../src/appCollections';
import { ApiCollectionsTree, AppCollectionsTree, type AppCollectionNode } from '../../src/collectionsTree';
import { SyncHub, type Memento } from '../../src/sync';
import { UserStore } from '../../src/userStore';
import { LEGACY_SCREENS, screenForSavedTool } from '../../../studio/src/tools/devvy/_ids';

const memStore = (): EntryStore & { entries: Map<string, { ns: string; key: string; value: unknown; updated: number }> } => {
  const entries = new Map<string, { ns: string; key: string; value: unknown; updated: number }>();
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

describe('the app\'s collections kept by the extension', () => {
  it('creates, lists, renames and deletes collections, folders and items, telling the other views', async () => {
    const store = memStore();
    const told: unknown[] = [];
    const app = new AppCollections(() => store, (except) => told.push(except));
    let changes = 0;
    app.onDidChange(() => changes++);
    const c = await app.createCollection('APIs', '', 'pageA');
    const f = await app.createFolder(c.id, 'Auth', null);
    const sub = await app.createFolder(c.id, 'Tokens', f.id);
    const it = await app.createItem({ name: 'JWT', tool_id: 'jwt', tool_data: { a: 1 }, collection_id: c.id, folder_id: sub.id });
    expect(told).toEqual(['pageA', undefined, undefined, undefined]);
    expect(changes).toBe(4);
    expect(app.data()).toMatchObject({ collections: [{ name: 'APIs' }], folders: [{ name: 'Auth' }, { name: 'Tokens' }], items: [{ name: 'JWT', tool_data: { a: 1 }, folder_id: sub.id }] });
    expect(folderPath(app.data(), sub.id)).toEqual(['Auth', 'Tokens']);

    await app.rename('item', it.id, 'Token');
    expect(app.getItem(it.id)).toMatchObject({ name: 'Token', tool_data: { a: 1 } });
    await expect(app.createFolder(c.id, 'x', 'missing')).rejects.toThrow(/Folder not found/);
    await expect(app.createItem({ name: 'x', tool_id: 't', collection_id: 'nope', folder_id: null })).rejects.toThrow(/Collection not found/);

    // Deleting a folder takes its sub-folders and their items with it.
    await app.deleteFolder(f.id);
    expect(app.data().folders).toEqual([]);
    expect(app.data().items).toEqual([]);
    await app.deleteCollection(c.id);
    expect(app.data().collections).toEqual([]);
  });

  it('answers the page\'s requests in the shapes of the app\'s store', async () => {
    const app = new AppCollections(memStore, () => undefined);
    const fixed = memStore();
    const a = new AppCollections(() => fixed, () => undefined);
    const c = await a.handle({ op: 'createCollection', input: { name: 'C' } }) as { id: string };
    const item = await a.handle({ op: 'createItem', input: { name: 'I', tool_id: 'base64', tool_data: { v: 1 }, collection_id: c.id, folder_id: null } }) as { id: string };
    expect(await a.handle({ op: 'listCollections' })).toEqual([expect.objectContaining({ id: c.id, name: 'C' })]);
    expect(await a.handle({ op: 'listItems', id: c.id })).toEqual([expect.objectContaining({ id: item.id, tool_id: 'base64' })]);
    await a.handle({ op: 'updateItem', id: item.id, input: { name: 'I2', tool_id: 'base64', tool_data: { v: 2 }, collection_id: c.id, folder_id: null } });
    expect(await a.handle({ op: 'getItem', id: item.id })).toMatchObject({ name: 'I2', tool_data: { v: 2 } });
    await expect(app.handle({ op: 'nope' })).rejects.toThrow(/Unknown/);
  });

  it('imports a page\'s older collections once by id, and never brings back what was deleted', async () => {
    const store = memStore();
    const a = new AppCollections(() => store, () => undefined);
    const old = { collections: [{ id: 'c1', name: 'Old' }], folders: [{ id: 'f1', collection_id: 'c1', name: 'F', parent_folder_id: null }], items: [{ id: 'i1', collection_id: 'c1', folder_id: 'f1', name: 'I', tool_id: 'jwt', tool_data: {} }] };
    expect(await a.import(old)).toEqual({ added: 3 });
    expect(await a.import(old)).toEqual({ added: 0 });
    await a.deleteItem('i1');
    expect(await a.import(old)).toEqual({ added: 0 });
    expect(a.data().items).toEqual([]);
  });

  it('keeps them in a file of the data folder, and reads changes another window made', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-app-col-'));
    try {
      const file = new UserStore(dir).file;
      const one = new AppCollections(() => new UserStore(dir), () => undefined, file);
      const two = new AppCollections(() => new UserStore(dir), () => undefined, file);
      const c = await one.createCollection('Shared');
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).items[`collection/${c.id}`].value.name).toBe('Shared');
      expect(two.data().collections.map((x) => x.name)).toEqual(['Shared']);
      await two.createFolder(c.id, 'From two', null);
      expect(one.data().folders.map((x) => x.name)).toEqual(['From two']);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('opens v1 tool ids in the screen the app opens them in', () => {
    for (const s of LEGACY_SCREENS) expect(slugForSavedTool(s.legacyId)).toBe(s.id);
    for (const [v1, screen] of Object.entries(LEGACY_TOOL_SCREENS)) expect(screenForSavedTool(v1)).toBe(screen);
    expect(slugForSavedTool('json-tools')).toBe('json-tools');
  });
});

describe('the Collections and API Collections views', () => {
  const mem = (): Memento => { const d: Record<string, unknown> = {}; return { get: <T,>(k: string) => d[k] as T, update: async (k, v) => { d[k] = v; } }; };

  it('Collections lists each app collection with its folders and saved items, and no API requests', async () => {
    const hub = new SyncHub(mem(), () => undefined);
    const st = memStore();
    const app = new AppCollections(() => st, () => undefined);
    const tree = new AppCollectionsTree(app, (id) => (id === 'jwt' ? { title: 'JWT' } : undefined));
    expect(tree.getChildren()).toEqual([]);
    await hub.collectionFromApp({ collection: { folders: [], requests: [{ id: 'r1', name: 'Ping', request: { method: 'GET', url: 'http://x' } }] } });
    expect(tree.getChildren()).toEqual([]);
    const c = await app.createCollection('Zed');
    const f = await app.createFolder(c.id, 'Folder', null);
    await app.createItem({ name: 'Top', tool_id: 'jwt', collection_id: c.id, folder_id: null });
    await app.createItem({ name: 'Inside', tool_id: 'gone-tool', collection_id: c.id, folder_id: f.id });
    let fired = 0;
    tree.onDidChangeTreeData(() => fired++);
    await app.rename('collection', c.id, 'Zeta');
    expect(fired).toBe(1);

    const roots = tree.getChildren();
    expect(roots.map((r) => r.kind)).toEqual(['appCollection']);
    const col = tree.getTreeItem(roots[0]);
    expect(col).toMatchObject({ label: 'Zeta', contextValue: 'devvyAppCollection', description: '2' });
    const kids = tree.getChildren(roots[0]);
    expect(kids.map((k) => k.kind)).toEqual(['appFolder', 'appItem']);
    const top = tree.getTreeItem(kids[1]);
    expect(top).toMatchObject({ label: 'Top', description: 'JWT', contextValue: 'devvyAppItem' });
    expect((top.command as { command: string }).command).toBe('devvy.openAppCollectionItem');
    const inside = tree.getChildren(kids[0] as AppCollectionNode);
    expect(tree.getTreeItem(inside[0])).toMatchObject({ label: 'Inside', description: 'gone-tool' });
    expect(String(tree.getTreeItem(inside[0]).tooltip)).toMatch(/does not have/);
    expect(tree.getChildren(inside[0])).toEqual([]);
  });

  it('API Collections lists the saved requests by folder, as before, and no app collections', async () => {
    const hub = new SyncHub(mem(), () => undefined);
    const st = memStore();
    const app = new AppCollections(() => st, () => undefined);
    const tree = new ApiCollectionsTree(hub);
    await app.createCollection('Not here');
    expect(tree.getChildren()).toEqual([]);
    let fired = 0;
    tree.onDidChangeTreeData(() => fired++);
    // No folders: the requests themselves at the top, no group row around them.
    await hub.collectionFromApp({ collection: { folders: [], requests: [{ id: 'r1', name: 'Ping', request: { method: 'GET', url: 'http://x' } }] } });
    expect(fired).toBeGreaterThan(0);
    let roots = tree.getChildren();
    expect(roots.map((r) => r.kind)).toEqual(['request']);
    const row = tree.getTreeItem(roots[0]);
    expect(row).toMatchObject({ label: 'Ping', contextValue: 'devvyCollectionRequest' });
    expect((row.command as { command: string; arguments: unknown[] })).toMatchObject({ command: 'devvy.openCollectionItem', arguments: ['r1'] });
    // With folders: a row per folder, and "No folder" for the rest.
    await hub.collectionFromApp({ collection: { folders: [{ id: 'f1', name: 'Smoke' }], requests: [
      { id: 'r1', name: 'Ping', request: { method: 'GET', url: 'http://x' } },
      { id: 'r2', folderId: 'f1', name: 'Health', request: { method: 'GET', url: 'http://x/health' } },
    ] } });
    roots = tree.getChildren();
    expect(roots.map((r) => r.kind)).toEqual(['folder', 'folder']);
    const labels = roots.map((r) => tree.getTreeItem(r).label);
    expect(labels).toContain('Smoke');
    expect(labels).toContain('No folder');
    const smoke = roots.find((r) => tree.getTreeItem(r).label === 'Smoke')!;
    expect(tree.getTreeItem(smoke)).toMatchObject({ contextValue: 'devvyCollectionFolder', description: '1' });
    expect(tree.getChildren(smoke).map((r) => (r as { request: { id: string } }).request.id)).toEqual(['r2']);
    expect(roots.some((r) => tree.getTreeItem(r).label === 'API requests')).toBe(false);
  });

  it('package.json has the two views, in order, each with its own welcome text and menus', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
    const c = pkg.contributes;
    expect(c.views.devvy).toEqual([
      { id: 'devvy.tools', name: 'Tools' },
      { id: 'devvy.appCollections', name: 'Collections' },
      { id: 'devvy.collections', name: 'API Collections' },
    ]);
    const welcome = (v: string) => c.viewsWelcome.filter((w: { view: string }) => w.view === v).map((w: { contents: string }) => w.contents).join('\n');
    expect(welcome('devvy.appCollections')).toMatch(/^Nothing saved yet\. Create a collection.*\n\[New Collection\]\(command:devvy\.newAppCollection\)$/);
    expect(welcome('devvy.appCollections')).not.toMatch(/API Client/);
    expect(welcome('devvy.collections')).toBe('No saved requests. Requests you save in the API Client appear here.\n[Open API Client](command:devvy.openTool?%5B%22rest-api-tester%22%5D)');
    const where = (menu: string, cmd: string) => c.menus[menu].filter((m: { command: string }) => m.command === cmd).map((m: { when: string }) => m.when);
    for (const cmd of ['devvy.newAppCollection', 'devvy.refreshCollections', 'devvy.saveTabToCollection']) expect(where('view/title', cmd)).toEqual(['view == devvy.appCollections']);
    expect(where('view/title', 'devvy.openCollection')).toEqual(['view == devvy.collections']);
    for (const m of c.menus['view/item/context']) {
      if (/AppCollection|AppFolder|saveTabToCollection/.test(m.command)) expect(m.when).toMatch(/^view == devvy\.appCollections && /);
    }
  });
});
