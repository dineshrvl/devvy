import { describe, expect, it } from 'vitest';
import type { StateStorage } from 'zustand/middleware';
import { notifyingStorage, panelTabsKey, sharedPart, splitStorage, withShared } from './panelStorage';

function memStorage(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init));
  const writes: string[] = [];
  const s: StateStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); writes.push(k); },
    removeItem: (k) => { data.delete(k); },
  };
  return { s, data, writes };
}

const NAME = 'devvy-studio-v2';
const shared = (state: Record<string, unknown>) => JSON.stringify({ state, version: 1 });
const appTabs = [{ id: 'a', toolId: 'json-formatter', values: {} }, { id: 'b', toolId: 'base64', values: {} }];

describe('splitStorage (one tool in an editor tab)', () => {
  it('reads the shared state with this tab\'s own tabs instead of the app\'s', () => {
    const own = JSON.stringify({ tabs: [{ id: 'x', toolId: 'api-client', values: {} }], activeTabId: 'x' });
    const { s } = memStorage({ [NAME]: shared({ tabs: appTabs, activeTabId: 'a', favorites: ['jwt'] }), [panelTabsKey('api-client')]: own });
    const st = JSON.parse(splitStorage(s, panelTabsKey('api-client')).getItem(NAME) as string).state;
    expect(st.tabs.map((t: { id: string }) => t.id)).toEqual(['x']);
    expect(st.activeTabId).toBe('x');
    expect(st.favorites).toEqual(['jwt']);
  });

  it('starts with no tabs when the tab has none of its own yet', () => {
    const { s } = memStorage({ [NAME]: shared({ tabs: appTabs, activeTabId: 'a' }) });
    const st = JSON.parse(splitStorage(s, panelTabsKey('jwt')).getItem(NAME) as string).state;
    expect(st.tabs).toEqual([]);
    expect(st.activeTabId).toBeNull();
  });

  it('writes its tab to its own key and keeps the app\'s tabs in the shared state', () => {
    const { s, data } = memStorage({ [NAME]: shared({ tabs: appTabs, activeTabId: 'a', favorites: [] }) });
    const split = splitStorage(s, panelTabsKey('jwt'));
    split.setItem(NAME, shared({ tabs: [{ id: 'y', toolId: 'jwt', values: {} }], activeTabId: 'y', favorites: ['jwt'] }));
    const st = JSON.parse(data.get(NAME)!).state;
    expect(st.tabs).toEqual(appTabs);
    expect(st.activeTabId).toBe('a');
    expect(st.favorites).toEqual(['jwt']);
    expect(JSON.parse(data.get(panelTabsKey('jwt'))!).tabs[0].id).toBe('y');
  });

  it('does not rewrite the shared state when only its own tab changed', () => {
    const { s, writes } = memStorage({ [NAME]: shared({ tabs: appTabs, activeTabId: 'a', favorites: [] }) });
    const split = splitStorage(s, panelTabsKey('jwt'));
    split.setItem(NAME, shared({ tabs: [{ id: 'y', toolId: 'jwt', values: { m: { input: { a: '1' }, opt: {} } } }], activeTabId: 'y', favorites: [] }));
    expect(writes).toEqual([panelTabsKey('jwt')]);
  });

  it('keeps a document editor\'s tab in memory only', () => {
    const { s, data } = memStorage({ [NAME]: shared({ tabs: appTabs, activeTabId: 'a' }) });
    const split = splitStorage(s, null);
    split.setItem(NAME, shared({ tabs: [{ id: 'd', toolId: 'sheet-vue', values: {} }], activeTabId: 'd' }));
    expect([...data.keys()]).toEqual([NAME]);
    expect(JSON.parse(data.get(NAME)!).state.tabs).toEqual(appTabs);
    expect(JSON.parse(split.getItem(NAME) as string).state.tabs[0].id).toBe('d');
  });
});

describe('keeping editor tabs in step', () => {
  it('the shared part leaves the tabs out', () => {
    expect(sharedPart(shared({ tabs: appTabs, activeTabId: 'a', favorites: ['x'] }))).toBe('{"favorites":["x"]}');
  });

  it('tells about a write only when the shared part changed, and not about one that came from elsewhere', () => {
    const { s } = memStorage();
    const sent: string[] = [];
    const n = notifyingStorage(s, (_name, v) => sent.push(v));
    n.storage.setItem(NAME, shared({ tabs: [], favorites: [] }));
    n.storage.setItem(NAME, shared({ tabs: appTabs, favorites: [] }));
    expect(sent).toHaveLength(1);
    const incoming = shared({ tabs: [], favorites: ['jwt'] });
    n.seen(NAME, incoming);
    n.storage.setItem(NAME, incoming);
    expect(sent).toHaveLength(1);
    n.storage.setItem(NAME, shared({ tabs: [], favorites: ['jwt', 'uuid'] }));
    expect(sent).toHaveLength(2);
  });

  it('takes another tab\'s shared state and keeps its own tabs', () => {
    const local = shared({ tabs: appTabs, activeTabId: 'b', envs: [] });
    const merged = withShared(local, shared({ tabs: [], activeTabId: null, envs: [{ id: 'e' }] }))!;
    expect(JSON.parse(merged).state).toMatchObject({ tabs: appTabs, activeTabId: 'b', envs: [{ id: 'e' }] });
    expect(withShared(merged, 'not json')).toBeNull();
  });
});
