import { describe, expect, it } from 'vitest';
import { buildExport, describeExport, engineSecrets, EXPORT_FORMAT, mergeIds, mergeSecrets, parseExport, stamped } from '../../src/backup';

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

  it('carries My team, My industry and the Tools view grouping, in the settings and in the app data', () => {
    const app = JSON.stringify({ state: { myTeam: 'marketing', myIndustry: 'healthcare', groupBy: 'team', teamAsked: true }, version: 1 });
    const e = buildExport({ store: [item('ls', 'devvy-studio-v2', app)], collections: [], state: {}, settings: { myTeam: 'marketing', myIndustry: 'healthcare', 'tools.groupBy': 'team' } });
    const back = parseExport(JSON.stringify(e));
    expect(back.settings).toEqual({ myTeam: 'marketing', myIndustry: 'healthcare', 'tools.groupBy': 'team' });
    expect(JSON.parse(back.store[0].value as string).state).toMatchObject({ myTeam: 'marketing', myIndustry: 'healthcare', groupBy: 'team' });
  });

  it('stamps imported items as new so they win, and merges id lists file first', () => {
    expect(stamped([item('ls', 'a', 1, 5)], 99)).toEqual([item('ls', 'a', 1, 99)]);
    expect(mergeIds(['a', 'b'], ['b', 'c', 3])).toEqual(['a', 'b', 'c']);
    expect(mergeIds(undefined, ['x'])).toEqual(['x']);
  });
});

describe('secret values from the engine\'s keychain (#37)', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  it('asks the engine\'s export route, with its key and the opt-in', async () => {
    const calls: { url: string; key?: string; init: RequestInit }[] = [];
    const got = await engineSecrets({ url: 'http://127.0.0.1:9', key: 'k1' }, async (url, key, init) => {
      calls.push({ url, key, init });
      return json({ kind: 'keychain', values: { s_a: 'tok', bad: 3 } });
    });
    expect(got).toEqual({ s_a: 'tok' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://127.0.0.1:9/api/studio/secrets/export');
    expect(calls[0].key).toBe('k1');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ include_values: true });
  });

  it('gives nothing without an engine, from an older one, or when it fails', async () => {
    const never = async () => { throw new Error('not called'); };
    expect(await engineSecrets(undefined, never)).toBeUndefined();
    expect(await engineSecrets({ url: 'http://x' }, async () => json({ detail: 'Not Found' }, 404))).toBeUndefined();
    expect(await engineSecrets({ url: 'http://x' }, async () => { throw new TypeError('fetch failed'); })).toBeUndefined();
  });

  it('puts both in the export, the engine\'s copy winning', () => {
    const secrets = mergeSecrets({ a: 'old', b: 'vscode-only' }, { a: 'new', c: 'engine-only' });
    expect(secrets).toEqual({ a: 'new', b: 'vscode-only', c: 'engine-only' });
    expect(mergeSecrets(undefined, undefined)).toEqual({});
    const e = buildExport({ store: [], collections: [], state: {}, settings: {}, secrets });
    expect(parseExport(JSON.stringify(e)).secrets).toEqual(secrets);
  });
});
