/** Favourites and the API collection kept in step with the VS Code extension; duplicated tool tabs. */
import { afterEach, describe, expect, it } from 'vitest';
import * as restIo from '~/legacy/api/rest-io';
import { defaultState } from '~/legacy/api/rest-model';
import { GRPC_HANDOFF as GRPC_KEY } from '~/legacy/components/RestApiTester';
import { sharedApplying, useStore, type Tab } from '~/state/store';
import { COLLECTION_EVENT, COLLECTION_KEY, GRPC_HANDOFF, REST_HANDOFF, openSavedItem, parseCollection, startHostSync, syncIncoming, takeRestHandoff } from './hostSync';
import { readSeed, tabSeed } from './hostApp';
import { panelTabsKey } from '~/state/panelStorage';

afterEach(() => { localStorage.clear(); sessionStorage.clear(); });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('the names it shares with the API Client', () => {
  it('match the API Client\'s storage key and events', () => {
    restIo.saveCollection({ folders: [], requests: [{ id: 'a', folderId: null, name: 'A', request: defaultState() } as never] });
    expect(parseCollection(localStorage.getItem(COLLECTION_KEY)).requests[0].id).toBe('a');
    expect(COLLECTION_EVENT).toBe(restIo.COLLECTION_EVENT);
    expect(GRPC_HANDOFF).toBe(GRPC_KEY);
  });
});

describe('sync with the extension', () => {
  it('sends its copies once at start, takes the answers, then sends changes only', async () => {
    useStore.setState({ favorites: ['jwt'] });
    localStorage.setItem(COLLECTION_KEY, JSON.stringify({ folders: [], requests: [{ id: 'r1', folderId: null, name: 'One' }] }));
    const calls: [string, Record<string, unknown>][] = [];
    startHostSync({
      async request<T>(method: string, params: Record<string, unknown>) {
        calls.push([method, params]);
        if (method === 'favorites' && params.initial) return { list: ['jwt', 'base64'] } as T;
        if (method === 'collection' && params.initial) return { collection: { folders: [], requests: [{ id: 'r1', folderId: null, name: 'One' }, { id: 'r2', folderId: null, name: 'Two' }] } } as T;
        return {} as T;
      },
    });
    expect(calls.map(([m, p]) => [m, p.initial, p.fresh])).toEqual([['favorites', true, true], ['collection', true, true]]);
    let heard = 0;
    window.addEventListener(COLLECTION_EVENT, () => heard++);
    await tick();
    expect(useStore.getState().favorites).toEqual(['jwt', 'base64']);
    expect(parseCollection(localStorage.getItem(COLLECTION_KEY)).requests.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(heard).toBe(1);
    // What came from the extension is not sent back.
    expect(calls).toHaveLength(2);
    // A star here is sent.
    useStore.setState({ favorites: ['base64'] });
    expect(calls[2]).toEqual(['favorites', { list: ['base64'] }]);
    // A request saved here is sent.
    restIo.saveCollection({ folders: [], requests: [{ id: 'r3', folderId: null, name: 'Three', request: defaultState() } as never] });
    expect(calls[3][0]).toBe('collection');
    expect((calls[3][1].collection as { requests: { id: string }[] }).requests.map((r) => r.id)).toEqual(['r3']);
    // Changes from the other tabs are taken without echo.
    syncIncoming.favorites(['uuid']);
    syncIncoming.collection({ folders: [], requests: [] });
    expect(useStore.getState().favorites).toEqual(['uuid']);
    expect(calls).toHaveLength(4);
    // Favourites that arrive with another tab's saved state are not sent on as a change made here.
    sharedApplying.depth++;
    useStore.setState({ favorites: ['stale'] });
    sharedApplying.depth--;
    expect(calls).toHaveLength(4);
  });

  it('hands a saved request to the screen that opens it', () => {
    localStorage.setItem(COLLECTION_KEY, JSON.stringify({ folders: [], requests: [
      { id: 'h', folderId: null, name: 'Users' },
      { id: 'g', folderId: null, name: 'Hello', kind: 'grpc', payload: { service: 'Greeter' } },
    ] }));
    expect(openSavedItem('h')).toBe('rest');
    expect(takeRestHandoff()).toBe('h');
    expect(sessionStorage.getItem(REST_HANDOFF)).toBeNull();
    expect(openSavedItem('g')).toBe('grpc');
    expect(JSON.parse(sessionStorage.getItem(GRPC_HANDOFF)!)).toMatchObject({ id: 'g', payload: { service: 'Greeter' } });
    expect(openSavedItem('nope')).toBeUndefined();
  });
});

describe('a duplicated tool tab', () => {
  const tab: Tab = { id: 't1', toolId: 'jwt-tools', modeId: 'jwt-inspect', entry: 'jwt-inspect', title: 'Mine', values: { 'jwt-inspect': { input: { token: 'abc' }, opt: { key: 'secret', alg: 'HS256' } } } };
  it('starts from a copy under a new id, without secret option values', () => {
    const seed = tabSeed(tab, { tabId: 't1', id: 'x', name: 'x', data: { a: 1 } }, 'n1');
    expect(seed.tab.id).toBe('n1');
    expect(seed.tab.values['jwt-inspect']).toEqual({ input: { token: 'abc' }, opt: { alg: 'HS256' } });
    expect(seed.legacy?.tabId).toBe('n1');
    expect(tab.values['jwt-inspect'].opt.key).toBe('secret');
  });
  it('takes a seed only for its own tool', () => {
    const seed = tabSeed(tab, null, 'n1');
    expect(readSeed(seed, 'jwt-tools')?.tab.id).toBe('n1');
    expect(readSeed(seed, 'other')).toBeUndefined();
    expect(readSeed({ tab: { id: 1 } }, 'jwt-tools')).toBeUndefined();
    expect(readSeed(null, 'jwt-tools')).toBeUndefined();
  });
  it('keeps its own tab apart from the first tab of its tool', () => {
    expect(panelTabsKey('jwt-tools')).toBe('devvy:panel:tabs:jwt-tools');
    expect(panelTabsKey('jwt-tools', '2')).toBe('devvy:panel:tabs:jwt-tools~2');
  });
});
