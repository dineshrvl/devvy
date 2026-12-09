import { describe, expect, it } from 'vitest';
import { childPath, containerPaths, describeJsonError, flatten, jsonEscape, jsonStats, jsonUnescape, parseJson, pathOf, searchTree, sortKeys, unflatten } from './_json';
import tool, { isLossyNumber, restoreNumbers, scanJson } from './json';

const run = (id: string, src: string, opt: Record<string, unknown> = {}) =>
  tool.modes!.find((m) => m.id === id)!.run({ input: { src }, opt, files: {}, api: {} as any, signal: new AbortController().signal }) as any;

describe('json helpers', () => {
  it('sorts keys deeply, in both directions', () => {
    expect(JSON.stringify(sortKeys({ b: 1, a: { d: 1, c: [{ z: 1, y: 2 }] } }))).toBe('{"a":{"c":[{"y":2,"z":1}],"d":1},"b":1}');
    expect(Object.keys(sortKeys({ a: 1, c: 2, b: 3 }, true))).toEqual(['c', 'b', 'a']);
  });
  it('reports the line and column of a syntax error', () => {
    const src = '{\n  "a": 1,\n  "b": }\n';
    expect(() => parseJson(src)).toThrow(/Line 3, column 8/);
    expect(describeJsonError('', new Error('Unexpected end of JSON input'))).toMatch(/not valid JSON/);
  });
  it('flattens and unflattens, round trip', () => {
    const v = { a: { b: [1, { c: null }], e: {} }, f: [], g: 'x' };
    const flat = flatten(v);
    expect(flat).toEqual({ 'a.b.0': 1, 'a.b.1.c': null, 'a.e': {}, f: [], g: 'x' });
    expect(unflatten(flat)).toEqual(v);
    expect(flatten(v, '.', true)).toHaveProperty('a.b[1].c', null);
    expect(unflatten(flatten(v, '.', true))).toEqual(v);
    expect(unflatten(flatten(v, '/'), '/')).toEqual(v);
    expect(unflatten({ '[0].a': 1, '[1].a': 2 })).toEqual([{ a: 1 }, { a: 2 }]);
    expect(unflatten({ 'a.1': 'x' })).toEqual({ a: { 1: 'x' } });
    expect(() => flatten(3)).toThrow();
  });
  it('escapes and unescapes strings', () => {
    const s = 'He said "hi"\n\ttab \\ é';
    expect(jsonEscape(s)).toBe('"He said \\"hi\\"\\n\\ttab \\\\ é"');
    expect(jsonEscape('é', false, true)).toBe('\\u00e9');
    expect(jsonUnescape(jsonEscape(s))).toBe(s);
    expect(jsonUnescape(jsonEscape(s, false))).toBe(s);
    expect(jsonUnescape('a\\u0041"b')).toBe('aA"b');
    expect(() => jsonUnescape('bad \\q escape')).toThrow(/escape/);
  });
  it('counts values and builds paths', () => {
    expect(jsonStats({ a: [1, 'x', null, true], b: { c: {} } })).toMatchObject({ nodes: 8, objects: 3, arrays: 1, keys: 3, depth: 3 });
    expect(pathOf(['users', 0, 'first name', 'id'])).toBe('$.users[0]["first name"].id');
    expect(childPath('$', 'a-b')).toBe('$["a-b"]');
  });
  it('searches the tree and lists containers', () => {
    const v = { user: { name: 'Ada', tags: ['math', 'admin'] }, count: 2 };
    const r = searchTree(v, 'ADA');
    expect([...r.hits]).toEqual(['$.user.name']);
    expect(r.show.has('$') && r.show.has('$.user')).toBe(true);
    expect(searchTree(v, 'tags').hits.has('$.user.tags')).toBe(true);
    expect(searchTree(v, '').count).toBe(0);
    expect([...containerPaths(v)]).toEqual(['$', '$.user', '$.user.tags']);
    expect([...containerPaths(v, 1)]).toEqual(['$']);
  });
});

describe('JSON Formatter modes', () => {
  it('formats, minifies and sorts', async () => {
    expect((await run('json-formatter', '{"b":1,"a":[1,2]}', { indent: '2', sort: true })).value).toBe('{\n  "a": [\n    1,\n    2\n  ],\n  "b": 1\n}');
    expect((await run('json-formatter', '{"a":1}', { indent: 'tab' })).value).toBe('{\n\t"a": 1\n}');
    const min = await run('json-minifier', '{ "a" : [ 1, 2 ] }');
    expect(min.parts[0].output.value).toBe('{"a":[1,2]}');
    expect(min.parts[1].output.rows[0].label).toBe('Saved');
    expect(run('json-sort-keys', '{"b":1,"a":2}', { order: 'desc', indent: '2' }).value).toBe('{\n  "b": 1,\n  "a": 2\n}');
  });
  it('validates, and offers a repaired copy of broken JSON', async () => {
    expect((await run('json-validator', '[1,2]')).rows[0].value).toBe('Valid JSON');
    const bad = await run('json-validator', '{"a": 1,}');
    const verdict = bad.parts[0].output;
    expect(verdict.rows[0].value).toBe('Not valid JSON');
    expect(verdict.rows.find((r: any) => r.label === 'Line').value).toBe('1');
    expect(bad.parts[1]).toMatchObject({ title: 'Repaired', output: { kind: 'code', value: '{\n  "a": 1\n}', filename: 'repaired.json' } });
    expect(bad.parts[2].output.rows.length).toBeGreaterThan(0);
    const py = await run('json-validator', "{'ok': True, 'n': None, 'list': [1, 2,]}");
    expect(JSON.parse(py.parts[1].output.value)).toEqual({ ok: true, n: null, list: [1, 2] });
    // Beyond repair: the verdict alone.
    const hopeless = await run('json-validator', '{"a": }}}');
    expect(hopeless.kind === 'kv' ? hopeless.rows[0].value : hopeless.parts[0].output.rows[0].value).toBe('Not valid JSON');
  });
  it('unescape pretty-prints embedded JSON', () => {
    expect(run('json-unescape', '"{\\"a\\":1}"', { pretty: true }).value).toBe('{\n  "a": 1\n}');
  });
  it('keeps numbers a double cannot hold', async () => {
    expect(isLossyNumber('9007199254740993')).toBe(true);
    expect(isLossyNumber('9007199254740991')).toBe(false);
    expect(isLossyNumber('1234567890123456')).toBe(false);
    expect(isLossyNumber('0.1234567890123456789')).toBe(true);
    expect(isLossyNumber('1e999')).toBe(true);
    expect(isLossyNumber('1.50')).toBe(false);
    const src = '{"id": 12345678901234567890, "s": "9007199254740993", "pi": 3.14159265358979323846, "n": -5}';
    expect((await run('json-minifier', src)).parts[0].output.value).toBe('{"id":12345678901234567890,"s":"9007199254740993","pi":3.14159265358979323846,"n":-5}');
    expect((await run('json-formatter', '[9007199254740993]', { indent: '2' })).value).toBe('[\n  9007199254740993\n]');
    expect(run('json-sort-keys', '{"b":18446744073709551615,"a":1}', { order: 'asc', indent: '2' }).value).toBe('{\n  "a": 1,\n  "b": 18446744073709551615\n}');
    expect(restoreNumbers('"\\u0001n12"')).toBe('12');
  });
  it('finds duplicate keys and lossy numbers', async () => {
    const scan = scanJson('{"a": 1,\n "b": {"a": 2, "c": [{"a": 1}, {"a": 2}]},\n "a": 99999999999999999999, "t": "a\\": 1, \\"a"}');
    expect(scan.duplicates).toEqual([{ key: 'a', line: 3 }]);
    expect(scan.bigNumbers).toEqual([{ text: '99999999999999999999', line: 3 }]);
    const ok = await run('json-validator', '{"a":1,"a":2,"n":9007199254740993}');
    expect(ok.rows.find((r: any) => r.label === 'Duplicate keys').value).toBe('"a" (line 1)');
    expect(ok.rows.find((r: any) => r.label === 'Numbers that lose precision').value).toContain('9007199254740993');
    expect((await run('json-validator', '[1]')).rows.find((r: any) => r.label === 'Duplicate keys').value).toBe('None');
  });
  it('formats with Prettier, including JSON with comments and JSON5', async () => {
    expect((await run('json-formatter', '{"a":[1,2,3],"b":{"c":true}}', { style: 'prettier', indent: '2', printWidth: 80, syntax: 'json' })).value).toBe('{ "a": [1, 2, 3], "b": { "c": true } }\n');
    expect((await run('json-formatter', '{// note\n"a":1,}', { style: 'prettier', indent: '2', printWidth: 80, syntax: 'json' })).value).toBe('{\n  // note\n  "a": 1\n}\n');
    expect((await run('json-formatter', "{'a b':1,\"c\":.5}", { style: 'prettier', indent: 'tab', printWidth: 20, syntax: 'json5' })).value).toContain('c: 0.5');
    await expect(run('json-formatter', '{"a": }', { style: 'prettier', indent: '2' })).rejects.toThrow(/could not be parsed/);
  });
});
