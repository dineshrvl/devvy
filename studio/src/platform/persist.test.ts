/** Saved data on this computer: first exchange, write-through, newer wins, deletions, workflows. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changed, flush, registerAdapter, resetPersistenceForTests, startPersistence, tracked, type StoreItem } from './persist';

let db: Map<string, StoreItem>;
let posts = 0;
const serve = () => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (!String(url).endsWith('/api/studio/store')) return new Response('{}', { status: 404 });
  if ((init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ items: [...db.values()] }));
  posts++;
  for (const it of JSON.parse(String(init!.body)).items as StoreItem[]) {
    const k = `${it.ns}/${it.key}`;
    if (!db.has(k) || it.updated > db.get(k)!.updated) db.set(k, it);
  }
  return new Response('{"saved":1}');
}));
const tick = (ms = 450) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => { localStorage.clear(); db = new Map(); posts = 0; resetPersistenceForTests(); });
afterEach(() => { resetPersistenceForTests(); vi.unstubAllGlobals(); });

describe('saved data on this computer', () => {
  it('tracks the app keys only, not this computer\'s device choices', () => {
    expect(tracked('devvy:rest:collection')).toBe(true);
    expect(tracked('devvy-studio-v2')).toBe(true);
    expect(tracked('devvy:qr-scanner:source')).toBe(false);
    expect(tracked('devvy-media-device-cam')).toBe(false);
    expect(tracked('devvy:persist:meta')).toBe(false);
    // The web app's pairing token is a credential for its origin: never copied to the engine's database.
    expect(tracked('devvy-local-engine')).toBe(false);
    // A VS Code tool tab's own state: kept (in the editor's file only, persist.editor.test.ts).
    expect(tracked('devvy:panel:tabs:json-formatter')).toBe(true);
    expect(tracked('devvy:panel:synced:favorites')).toBe(false);
    expect(tracked('something-else')).toBe(false);
  });

  it('a new window takes what the database has, and sends what only it has', async () => {
    db.set('ls/devvy:rest:collection', { ns: 'ls', key: 'devvy:rest:collection', value: '{"requests":[1]}', updated: 5000 });
    localStorage.setItem('devvy:rest:collection', '{"requests":[]}');   // fresh defaults
    localStorage.setItem('devvy:regex:state', '{"p":"a+"}');              // only here
    serve();
    await startPersistence({ waitMs: 500 });
    expect(localStorage.getItem('devvy:rest:collection')).toBe('{"requests":[1]}');
    expect(db.get('ls/devvy:regex:state')?.value).toBe('{"p":"a+"}');
  });

  it('writes every change through, newer wins, and deletions travel', async () => {
    serve();
    await startPersistence({ waitMs: 500 });
    localStorage.setItem('devvy:rest:history', '[1]');
    localStorage.setItem('devvy:qr-scanner:source', 'cam2');   // device-only: stays here
    await tick();
    expect(db.get('ls/devvy:rest:history')?.value).toBe('[1]');
    expect(db.has('ls/devvy:qr-scanner:source')).toBe(false);
    localStorage.removeItem('devvy:rest:history');
    await tick();
    expect(db.get('ls/devvy:rest:history')?.value).toBeNull();
    // Another copy (VS Code) saved something newer: the next start takes it.
    db.set('ls/devvy-studio-v2', { ns: 'ls', key: 'devvy-studio-v2', value: '{"v":2}', updated: Date.now() + 10_000 });
    resetPersistenceForTests();
    serve();
    await startPersistence({ waitMs: 500 });
    expect(localStorage.getItem('devvy-studio-v2')).toBe('{"v":2}');
    expect(localStorage.getItem('devvy:rest:history')).toBeNull();
  });

  it('changes made while the engine was away are sent when it is back', async () => {
    serve();
    await startPersistence({ waitMs: 500 });
    resetPersistenceForTests();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    await startPersistence({ waitMs: 100 });
    localStorage.setItem('devvy:markdown:doc', '# notes');
    resetPersistenceForTests();
    serve();
    await startPersistence({ waitMs: 500 });
    expect(db.get('ls/devvy:markdown:doc')?.value).toBe('# notes');
  });

  it('does nothing on the public web app or when turned off', async () => {
    serve();
    await startPersistence({ enabled: false });
    localStorage.setItem('devvy:rest:history', '[1]');
    await tick();
    expect(posts).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('other stores (workflows) take part through an adapter', async () => {
    const idb = new Map<string, unknown>([['wf_local', { id: 'wf_local' }]]);
    registerAdapter('wf.', {
      list: async () => [...idb].map(([key, value]) => ({ ns: 'wf.workflows', key, value })),
      apply: async (_ns, key, value) => { if (value === null) idb.delete(key); else idb.set(key, value); },
    });
    db.set('wf.workflows/wf_saved', { ns: 'wf.workflows', key: 'wf_saved', value: { id: 'wf_saved' }, updated: 100 });
    serve();
    await startPersistence({ waitMs: 500 });
    expect(idb.get('wf_saved')).toEqual({ id: 'wf_saved' });
    expect(db.get('wf.workflows/wf_local')?.value).toEqual({ id: 'wf_local' });
    changed('wf.workflows', 'wf_new', { id: 'wf_new' });
    await flush();
    expect(db.get('wf.workflows/wf_new')?.value).toEqual({ id: 'wf_new' });
  });
});
