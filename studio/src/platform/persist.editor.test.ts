/**
 * VS Code: the extension's file in the data folder is a second copy that needs no engine, so
 * uninstalling or reinstalling the extension (or VS Code clearing its storage) loses nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreItem } from './persist';

const file = new Map<string, StoreItem>();
let editorUp = true;
vi.mock('./host', () => ({
  inHost: () => true,
  request: vi.fn(async (method: string, params: { op: string; items?: StoreItem[] }) => {
    if (method !== 'store' || !editorUp) throw new Error('no editor');
    if (params.op === 'get') return { items: [...file.values()] };
    for (const it of params.items ?? []) {
      const k = `${it.ns}/${it.key}`;
      if (!file.has(k) || it.updated > file.get(k)!.updated) file.set(k, it);
    }
    return { saved: params.items?.length ?? 0 };
  }),
}));
const { resetPersistenceForTests, startPersistence } = await import('./persist');

let db: Map<string, StoreItem>;
let engineUp = false;
const serve = () => vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
  if (!engineUp) throw new TypeError('fetch failed');
  if ((init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ items: [...db.values()] }));
  for (const it of JSON.parse(String(init!.body)).items as StoreItem[]) db.set(`${it.ns}/${it.key}`, it);
  return new Response('{"saved":1}');
}));
const tick = (ms = 450) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => { localStorage.clear(); file.clear(); db = new Map(); engineUp = false; editorUp = true; resetPersistenceForTests(); serve(); });
afterEach(() => { resetPersistenceForTests(); vi.unstubAllGlobals(); });

describe('VS Code keeps saved data in the data folder, with no engine', () => {
  it('writes every change to the editor\'s file', async () => {
    await startPersistence({ waitMs: 0 });
    localStorage.setItem('devvy:rest:collection', '{"requests":[1]}');
    await tick();
    expect(file.get('ls/devvy:rest:collection')?.value).toBe('{"requests":[1]}');
  });

  it('after an uninstall and reinstall (empty window storage) everything comes back from the file', async () => {
    await startPersistence({ waitMs: 0 });
    localStorage.setItem('devvy:rest:collection', '{"requests":[1,2]}');
    localStorage.setItem('devvy-studio-v2', '{"favorites":["json-formatter"]}');
    await tick();
    // VS Code cleared the extension's storage: a fresh window starts with its defaults.
    resetPersistenceForTests();
    localStorage.clear();
    localStorage.setItem('devvy:rest:collection', '{"requests":[]}');
    await startPersistence({ waitMs: 0 });
    expect(localStorage.getItem('devvy:rest:collection')).toBe('{"requests":[1,2]}');
    expect(localStorage.getItem('devvy-studio-v2')).toBe('{"favorites":["json-formatter"]}');
  });

  it('what arrives from the engine is passed on to the file, and the other way round', async () => {
    db.set('ls/devvy:regex:state', { ns: 'ls', key: 'devvy:regex:state', value: '{"p":"b"}', updated: Date.now() + 5000 });
    file.set('ls/devvy:rest:history', { ns: 'ls', key: 'devvy:rest:history', value: '[7]', updated: Date.now() + 5000 });
    engineUp = true;
    await startPersistence({ waitMs: 500 });
    await tick();
    expect(file.get('ls/devvy:regex:state')?.value).toBe('{"p":"b"}');
    expect(db.get('ls/devvy:rest:history')?.value).toBe('[7]');
  });

  it('a tool tab\'s own state goes to the editor\'s file and comes back from it, never to the engine', async () => {
    engineUp = true;
    db.set('ls/devvy:panel:tabs:json-tools', { ns: 'ls', key: 'devvy:panel:tabs:json-tools', value: '{"tabs":["from engine"]}', updated: Date.now() + 9000 });
    await startPersistence({ waitMs: 500 });
    expect(localStorage.getItem('devvy:panel:tabs:json-tools')).toBeNull();
    localStorage.setItem('devvy:panel:tabs:json-tools', '{"tabs":[{"values":"kept"}]}');
    await tick();
    expect(file.get('ls/devvy:panel:tabs:json-tools')?.value).toBe('{"tabs":[{"values":"kept"}]}');
    expect(db.get('ls/devvy:panel:tabs:json-tools')?.value).toBe('{"tabs":["from engine"]}');
    // A fresh window storage (reinstall, or Import into a new profile) gets it back from the file.
    resetPersistenceForTests();
    localStorage.clear();
    await startPersistence({ waitMs: 500 });
    expect(localStorage.getItem('devvy:panel:tabs:json-tools')).toBe('{"tabs":[{"values":"kept"}]}');
  });

  it('the app still starts when the editor does not answer', async () => {
    editorUp = false;
    localStorage.setItem('devvy:rest:history', '[1]');
    await startPersistence({ waitMs: 0 });
    expect(localStorage.getItem('devvy:rest:history')).toBe('[1]');
  });
});
