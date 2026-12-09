/** Studios and tabs (core/nav.ts, state/store.ts): one tab per studio, its sections switch the screen in place. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stateKey, stateKeys, tabStudio, useStore, type Tab } from './store';
import { openToolFromUrl } from '~/platform/deeplink';
import { searchEntries } from '~/core/registry';
import { crumbOf } from '~/core/nav';

const tabs = () => useStore.getState().tabs;
const active = () => tabs().find((t) => t.id === useStore.getState().activeTabId)!;

beforeEach(() => { useStore.setState({ tabs: [], activeTabId: null, recents: [], favorites: [] }); });
afterEach(() => { localStorage.clear(); });

describe('studio tabs', () => {
  it('opens a screen inside its studio with its section selected', () => {
    useStore.getState().openEntry('json-to-csv');
    expect(active()).toMatchObject({ studio: 'converters', section: 'json', toolId: 'csv-tools', modeId: 'json-to-csv', entry: 'json-to-csv' });
    useStore.getState().openEntry('json-formatter');
    expect(tabs()).toHaveLength(2);
    expect(active()).toMatchObject({ studio: 'json', section: 'format', toolId: 'json-tools', modeId: 'json-formatter' });
  });

  it('reuses the studio tab for another screen of the studio, keeping the first screen to come back to', () => {
    const s = useStore.getState();
    s.openEntry('json-formatter');
    const first = active();
    s.patchValues(first.id, 'json-formatter', { input: { src: '{"a":1}' } });
    s.openEntry('json-path', { studio: 'json', section: 'query' });
    expect(tabs()).toHaveLength(1);
    const t = active();
    expect(t).toMatchObject({ id: first.id, toolId: 'json-convert', modeId: 'json-path', section: 'query' });
    expect(t.others?.['json-tools']).toMatchObject({ modeId: 'json-formatter', key: first.id, section: 'format' });
    // Its own state key, apart from the first screen's.
    expect(stateKey(t)).not.toBe(first.id);
    expect(stateKeys(t)).toEqual(expect.arrayContaining([first.id, stateKey(t)]));
    // Back to the first screen: same key, same mode, values kept.
    s.openEntry('json-tools', { studio: 'json', section: 'format' });
    const back = active();
    expect(back).toMatchObject({ toolId: 'json-tools', modeId: 'json-formatter', key: first.id });
    expect(back.values['json-formatter'].input.src).toBe('{"a":1}');
    expect(back.others?.['json-convert']).toMatchObject({ modeId: 'json-path' });
  });

  it('stays in the studio it is in when that lists the slug, and a new tab is asked for with newTab', () => {
    const s = useStore.getState();
    s.openEntry('json-tools');
    s.openEntry('json-to-csv', { studio: 'json' });
    expect(tabs()).toHaveLength(1);
    expect(active()).toMatchObject({ studio: 'json', section: 'convert', modeId: 'json-to-csv' });
    s.openEntry('json-tools', { newTab: true });
    expect(tabs()).toHaveLength(2);
  });

  it('a duplicate shows the same screen without the studio\'s other screens', () => {
    const s = useStore.getState();
    s.openEntry('json-formatter');
    s.openEntry('json-path', { studio: 'json', section: 'query' });
    s.duplicateTab(active().id);
    const copy = active();
    expect(copy.toolId).toBe('json-convert');
    expect(copy.others).toBeUndefined();
    expect(copy.key).toBeUndefined();
  });

  it('derives the studio of tabs made elsewhere (saved before studios, collections)', () => {
    const t: Tab = { id: 'x', toolId: 'pdf-organise', modeId: 'pdf-merge', entry: 'pdf-merge', values: {} };
    expect(tabStudio(t)).toBe('pdf');
    useStore.setState({ tabs: [t], activeTabId: 'x' });
    useStore.getState().openEntry('pdf-compress');
    expect(tabs()).toHaveLength(1);
    expect(active()).toMatchObject({ studio: 'pdf', toolId: 'pdf-security', modeId: 'pdf-compress' });
  });

  it('keeps a favourite mode as that mode, opening in its place', () => {
    useStore.getState().toggleFavorite('csv-to-json');
    useStore.getState().openEntry(useStore.getState().favorites[0]);
    expect(active()).toMatchObject({ studio: 'converters', section: 'json', modeId: 'csv-to-json' });
  });
});

describe('deep links', () => {
  const at = (search: string) => openToolFromUrl({ search, pathname: '/', hash: '' });
  it('opens ?tool= in its studio, with &mode= for one of its modes', () => {
    expect(at('?tool=csv-tools&mode=json-to-csv')).toBe('json-to-csv');
    expect(active()).toMatchObject({ studio: 'converters', section: 'json', modeId: 'json-to-csv' });
    expect(at('?tool=pdf-merge')).toBe('pdf-merge');
    expect(active()).toMatchObject({ studio: 'pdf', section: 'organise' });
    // A mode the tool does not have is left out.
    expect(at('?tool=json-tools&mode=pdf-merge')).toBe('json-tools');
  });
  it('opens ?studio=&section=', () => {
    expect(at('?studio=json&section=query')).toBe('json-path');
    expect(active()).toMatchObject({ studio: 'json', section: 'query' });
    expect(at('?studio=pdf')).toBe('pdf-workspace');
    expect(at('?studio=nope')).toBeNull();
  });
});

describe('search stays granular', () => {
  it('finds modes with their breadcrumb, an exact mode name first', () => {
    const hits = searchEntries('json to csv', 10);
    expect(hits[0].slug).toBe('json-to-csv');
    expect(crumbOf(hits[0].slug)).toMatchObject({ studio: { name: 'Converters' }, section: { name: 'JSON from/to' } });
    // Every mode of a screen is its own result.
    expect(searchEntries('merge pdf', 10).some((e) => e.slug === 'pdf-merge')).toBe(true);
  });
});
