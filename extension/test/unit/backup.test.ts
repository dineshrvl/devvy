import { describe, expect, it } from 'vitest';
import { buildExport, describeExport, EXPORT_FORMAT, mergeIds, parseExport, stamped } from '../../src/backup';

const item = (ns: string, key: string, value: unknown, updated = 1) => ({ ns, key, value, updated });

describe('export and import of the user data', () => {
  it('writes every kind of data and reads it back', () => {
    const e = buildExport({
      exported: new Date('2026-01-02T00:00:00Z'),
      store: [item('ls', 'devvy-studio-v2', '{"state":{}}'), item('ls', 'gone', null)],
      collections: [item('collection', 'c1', { id: 'c1' }), item('item', 'i1', { id: 'i1' }), item('item', 'i2', { id: 'i2' })],
      state: { 'devvy.favoriteTools': ['base64', 'jwt'], 'devvy.recentlyOpenedTools': ['uuid'] },
      settings: { selectionResult: 'copy' },
      secrets: { token: 's3cret' },
    });
    expect(e.store).toHaveLength(1); // the deleted item is left out
    const back = parseExport(JSON.stringify(e));
    expect(back).toEqual({ ...e, from: undefined });
    expect(describeExport(back)).toBe('1 item of app data (variables, settings, My Tools, tool state), 1 collection with 2 saved tabs, 2 favourites, 1 setting, 1 secret value');
  });

  it('leaves secrets out unless there are some', () => {
    const e = buildExport({ store: [], collections: [], state: {}, settings: {}, secrets: {} });
    expect('secrets' in e).toBe(false);
    expect(describeExport(e)).not.toContain('secret');
  });

  it('refuses files that are not exports, or come from a newer version, in plain words', () => {
    expect(() => parseExport('nope')).toThrow('not JSON');
    expect(() => parseExport('{"format":"other"}')).toThrow('not a Devvy export');
    expect(() => parseExport(JSON.stringify({ format: EXPORT_FORMAT, version: 99 }))).toThrow('newer Devvy');
  });

  it('drops malformed items and settings it does not know', () => {
    const e = parseExport(JSON.stringify({ format: EXPORT_FORMAT, version: 1, store: [{ ns: 'ls' }, item('ls', 'a', 1)], settings: { theme: 'dark', evil: 1 }, secrets: { a: 'x', b: 2 } }));
    expect(e.store).toEqual([item('ls', 'a', 1)]);
    expect(e.collections).toEqual([]);
    expect(e.settings).toEqual({ theme: 'dark' });
    expect(e.secrets).toEqual({ a: 'x' });
  });

  it('stamps imported items as new so they win, and merges id lists file first', () => {
    expect(stamped([item('ls', 'a', 1, 5)], 99)).toEqual([item('ls', 'a', 1, 99)]);
    expect(mergeIds(['a', 'b'], ['b', 'c', 3])).toEqual(['a', 'b', 'c']);
    expect(mergeIds(undefined, ['x'])).toEqual(['x']);
  });
});
