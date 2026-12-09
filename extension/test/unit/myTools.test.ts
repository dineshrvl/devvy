import { describe, expect, it, vi } from 'vitest';

const { EventEmitter } = vi.hoisted(() => {
  class EventEmitter { private l = new Set<(e: unknown) => void>(); event = (f: (e: unknown) => void) => { this.l.add(f); return { dispose: () => this.l.delete(f) }; }; fire(e?: unknown) { this.l.forEach((f) => f(e)); } }
  return { EventEmitter };
});
vi.mock('vscode', () => ({ EventEmitter }));

import { APP_STATE_KEY, MyTools, myToolsIn } from '../../src/myTools';
import type { StoreItem } from '../../src/userStore';

const tools = [
  { id: 'my-abc123', kind: 'script', name: 'Slugify', code: 'return input', options: [] },
  { id: 'my-web001', kind: 'webapp', name: '  Dashboard ', webapp: { url: 'https://x.test', bridge: false } },
  { id: 'my-old', name: '' },
  { id: 'bad id!', name: 'Nope' },
  'junk',
];
const saved = JSON.stringify({ state: { favorites: [], userTools: tools }, version: 1 });

describe('My Tools for the sidebar', () => {
  it('reads the user\'s tools from the app\'s saved state, saved or shared', () => {
    const want = [
      { id: 'my-abc123', name: 'Slugify', kind: 'script' },
      { id: 'my-web001', name: 'Dashboard', kind: 'webapp' },
      { id: 'my-old', name: 'Untitled tool', kind: 'script' },
    ];
    expect(myToolsIn(saved)).toEqual(want);
    expect(myToolsIn({ userTools: tools })).toEqual(want);
    expect(myToolsIn('{not json')).toBeUndefined();
    expect(myToolsIn(JSON.stringify({ state: { favorites: [] } }))).toBeUndefined();
  });

  it('knows them from the saved data file, then from what a Devvy view shares, and opens them in a tool tab', () => {
    const items: StoreItem[] = [{ ns: 'ls', key: APP_STATE_KEY, value: saved, updated: 1 }, { ns: 'ls', key: 'devvy-other', value: '{}', updated: 1 }];
    const mine = new MyTools(() => ({ list: () => items }));
    const changed = vi.fn();
    mine.onDidChange(changed);
    mine.check();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(mine.find('my-abc123')?.name).toBe('Slugify');
    expect(mine.target('my-web001')).toEqual({ key: 'my-web001', title: 'Dashboard', icon: 'AppWindow', hue: 160 });
    expect(mine.target('base64')).toBeUndefined();

    // A view renames a tool: the sidebar hears of it at once.
    mine.noteShared(APP_STATE_KEY, JSON.stringify({ state: { userTools: [{ id: 'my-abc123', kind: 'http', name: 'Slugify v2' }] } }));
    expect(changed).toHaveBeenCalledTimes(2);
    expect(mine.target('my-abc123')).toMatchObject({ title: 'Slugify v2', icon: 'Send' });
    expect(mine.find('my-web001')).toBeUndefined();
    // Other shared state, or the same list again, changes nothing.
    mine.noteShared('devvy-other', saved);
    mine.noteShared(APP_STATE_KEY, JSON.stringify({ userTools: [{ id: 'my-abc123', kind: 'http', name: 'Slugify v2' }] }));
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('has none when there is no saved state yet', () => {
    expect(new MyTools(() => ({ list: () => [] })).list()).toEqual([]);
    expect(new MyTools(() => { throw new Error('no folder'); }).list()).toEqual([]);
  });
});
