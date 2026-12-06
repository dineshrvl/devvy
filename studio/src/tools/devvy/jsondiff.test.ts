import { describe, expect, it } from 'vitest';
import {
  applyMergePatch, applyPatch, alignForView, compilePattern, deepEqual, detectKey, detectKeys, diffJson, diffsToCsv, htmlReport, jsonPatch,
  lineLocator, mergePatch, mergePatchIsLossy, parseJsonOrLines, textReport, toJsonPath, toPointer,
} from '@/utils/jsonDiff';
import { toEngineOptions } from '@/data/JsonDiffView';

const L = {
  users: [{ id: 1, name: 'Ada', tags: ['x', 'y'] }, { id: 2, name: 'Bob' }, { id: 3, name: 'Cy' }],
  meta: { ts: 1, note: null as null | string, ratio: 0.1 },
};
const R = {
  users: [{ id: 3, name: 'Cy' }, { id: 1, name: 'ada ', tags: ['y', 'x'] }, { id: 4, name: 'Di' }],
  meta: { ts: 2, ratio: 0.1000001 },
};
const ops = (r: { diffs: { op: string; label: string }[] }) => r.diffs.map((d) => `${d.op} ${d.label}`);

describe('diffJson', () => {
  it('compares arrays by position by default', () => {
    const r = diffJson(L, R, {});
    expect(ops(r)).toContain('changed $.users[0].id');
    expect(ops(r)).toContain('removed $.meta.note');
    expect(r.summary.total).toBe(r.diffs.length);
  });

  it('matches records by a detected key whatever their order', () => {
    const r = diffJson(L, R, { arrays: 'key' });
    expect(r.keys).toEqual({ '$.users': 'id' });
    expect(ops(r)).toEqual(['changed $.users[id=1].name', 'removed $.users[id=2]', 'added $.users[id=4]', 'changed $.meta.ts', 'removed $.meta.note', 'changed $.meta.ratio']);
    const changed = r.diffs[0];
    expect(changed.pl).toEqual(['users', 0, 'name']);
    expect(changed.pr).toEqual(['users', 1, 'name']);
    expect(changed.field).toBe('$.users[*].name');
  });

  it('honours a key given per path and a default key', () => {
    const a = { rows: [{ sku: 'a', id: 9, n: 1 }, { sku: 'b', id: 8, n: 2 }] }, b = { rows: [{ sku: 'b', id: 9, n: 2 }, { sku: 'a', id: 8, n: 5 }] };
    expect(diffJson(a, b, { arrays: 'key', keysByPath: { '$.rows': 'sku' } }).keys).toEqual({ '$.rows': 'sku' });
    expect(diffJson(a, b, { arrays: 'key', key: 'sku' }).diffs.map((d: any) => d.label)).toContain('$.rows[sku="a"].n');
    expect(diffJson(a, b, { arrays: 'key' }).keys).toEqual({ '$.rows': 'id' });
  });

  it('reports moved items only when asked', () => {
    const a = [{ id: 1 }, { id: 2 }, { id: 3 }], b = [{ id: 3 }, { id: 1 }, { id: 2 }];
    expect(diffJson(a, b, { arrays: 'key' }).summary.total).toBe(0);
    const r = diffJson(a, b, { arrays: 'key', moves: true });
    expect(ops(r)).toEqual(['moved $[id=3]']);
    expect(r.diffs[0]).toMatchObject({ from: 2, to: 0 });
  });

  it('ignores order without a key and pairs the most similar leftovers', () => {
    const r = diffJson({ a: [{ x: 1, y: 'p' }, { x: 2, y: 'q' }, 5, 5, 7] }, { a: [5, { x: 2, y: 'q' }, 7, { x: 1, y: 'changed' }, 5] }, { arrays: 'unordered' });
    expect(ops(r)).toEqual(['changed $.a[0].y']);
    expect(diffJson([1, 2, 2], [2, 1, 1], { arrays: 'unordered' }).summary).toMatchObject({ added: 1, removed: 1 });
  });

  it('applies the ignore and equality options', () => {
    const o = { arrays: 'key', ignore: ['ts'], nullIsMissing: true, ignoreCase: true, ignoreWhitespace: true, tolerance: 0.001 };
    expect(ops(diffJson(L, R, o))).toEqual(['removed $.users[id=2]', 'added $.users[id=4]']);
    expect(diffJson({ a: '1', b: 'true', c: 1 }, { a: 1, b: true, c: '2' }, { coerce: true }).diffs.map((d: any) => d.label)).toEqual(['$.c']);
    expect(diffJson({ a: '1' }, { a: 1 }, {}).diffs[0]).toMatchObject({ op: 'changed', typeChanged: true });
    expect(diffJson({ a: { deep: [1, { z: 1 }] } }, { a: { deep: [1, { z: 2 }] } }, { ignore: ['$.a.deep[*].z'] }).summary.total).toBe(0);
    expect(diffJson({ a: { b: 1, c: 1 } }, { a: { b: 2, c: 3 } }, { ignore: ['$.a.*'] }).summary.total).toBe(0);
    expect(diffJson({ x: { etag: 1 }, etag: 2 }, { x: { etag: 3 }, etag: 4 }, { ignore: ['**.etag'] }).summary.total).toBe(0);
  });

  it('stops at the limit and says so', () => {
    const a = Array.from({ length: 50 }, (_, i) => i), b = a.map((x) => x + 1000);
    const r = diffJson(a, b, { maxDiffs: 10 });
    expect(r.diffs).toHaveLength(10);
    expect(r.truncated).toBe(true);
  });

  it('groups differences by field', () => {
    const a = { items: [{ id: 1, v: 1, w: 1 }, { id: 2, v: 1, w: 1 }] }, b = { items: [{ id: 1, v: 2, w: 1 }, { id: 2, v: 3, w: 9 }] };
    expect(diffJson(a, b, { arrays: 'key' }).byField).toEqual([
      expect.objectContaining({ field: '$.items[*].v', changed: 2, total: 2 }), expect.objectContaining({ field: '$.items[*].w', changed: 1 }),
    ]);
  });

  it('handles 100,000 records in reasonable time', () => {
    const make = () => Array.from({ length: 100_000 }, (_, i) => ({ id: i, name: `n${i}`, v: i % 7, nested: { a: i } }));
    const a = make(), b = make().reverse();
    b[10].v = 99; b.pop();
    const t = Date.now();
    const r = diffJson(a, b, { arrays: 'key' });
    expect(r.summary).toMatchObject({ changed: 1, removed: 1, added: 0 });
    expect(Date.now() - t).toBeLessThan(8000);
  }, 20_000);
});

describe('paths and patterns', () => {
  it('writes JSONPath and JSON Pointer', () => {
    expect(toJsonPath(['a', 0, 'weird key', 'b'])).toBe('$.a[0]["weird key"].b');
    expect(toPointer(['a/b', 'c~d', 0])).toBe('/a~1b/c~0d/0');
  });
  it('compiles ignore rules', () => {
    expect(compilePattern('updatedAt')!('$.a[*].updatedAt')).toBe(true);
    expect(compilePattern('updatedAt')!('$.a[*].notUpdatedAt')).toBe(false);
    expect(compilePattern('$.items[0].ts')!('$.items[*].ts')).toBe(true);
    expect(compilePattern('items[*].ts')!('$.items[*].ts')).toBe(true);
    expect(compilePattern('$..id')!('$.a.b[*].id')).toBe(true);
    expect(compilePattern('$.meta.*')!('$.meta.x.y')).toBe(false);
  });
  it('detects key fields', () => {
    expect(detectKey([{ uuid: 'a', n: 1 }, { uuid: 'b', n: 1 }], [{ uuid: 'b', n: 1 }])).toBe('uuid');
    expect(detectKey([{ id: 1 }, { id: 1 }], [{ id: 1 }])).toBeNull();
    expect(detectKey([1, 2], [1])).toBeNull();
    expect(detectKeys({ a: { list: [{ code: 'x' }, { code: 'y' }] } }, { a: { list: [{ code: 'y' }] } }, { arrays: 'key' })).toEqual({ '$.a.list': 'code' });
  });
});

describe('aligned view and line numbers', () => {
  it('sorts keys and key-matched arrays so both sides line up', () => {
    const keys = detectKeys(L, R, { arrays: 'key' });
    const a = alignForView(L, keys), b = alignForView(R, keys);
    expect(Object.keys(a)).toEqual(['meta', 'users']);
    expect(b.users.map((u: any) => u.id)).toEqual([1, 3, 4]);
    expect(L.users[0].id).toBe(1); // the input is not changed
  });
  it('finds the line of a value in pretty-printed JSON', () => {
    const doc = { a: [], b: { c: [1, { d: 'x' }], e: {} }, f: null };
    const lines = JSON.stringify(doc, null, 2).split('\n');
    const at = lineLocator(doc);
    expect(lines[at(['b', 'c', 1, 'd']) - 1].trim()).toBe('"d": "x"');
    expect(lines[at(['f']) - 1].trim()).toBe('"f": null');
    expect(lines[at(['b', 'e']) - 1].trim()).toBe('"e": {}');
    expect(at(['missing'])).toBe(0);
    expect(at([])).toBe(1);
  });
});

describe('patches', () => {
  const cases: [unknown, unknown][] = [
    [L, R], [{ a: 1 }, { a: 1 }], [[1, 2, 3, 4], [1, 3, 4]], [[1, 2], [0, 1, 2, 3]], [{ a: [{ b: 1 }, { b: 2 }, { b: 3 }] }, { a: [{ b: 1 }, { b: 9 }, { c: 1 }, { b: 3 }] }],
    [{ 'a/b': 1, 'c~d': 2 }, { 'a/b': 2 }], [[], { a: 1 }], [1, 'x'], [{ a: null }, { a: { b: null } }], [[3, 2, 1], [1, 2, 3]],
  ];
  it.each(cases)('JSON Patch round-trips %#', (a, b) => {
    const patch = jsonPatch(a, b);
    expect(deepEqual(applyPatch(a, patch), b)).toBe(true);
    if (deepEqual(a, b)) expect(patch).toEqual([]);
  });
  it('writes minimal array operations', () => {
    expect(jsonPatch([1, 2, 3, 4], [1, 3, 4])).toEqual([{ op: 'remove', path: '/1' }]);
    expect(jsonPatch([1, 2], [1, 2, 3])).toEqual([{ op: 'add', path: '/-', value: 3 }]);
    expect(jsonPatch({ a: { b: 1 } }, { a: { b: 2 } })).toEqual([{ op: 'replace', path: '/a/b', value: 2 }]);
  });
  it('applies move, copy and test, and rejects bad paths', () => {
    expect(applyPatch({ a: [1, 2], b: {} }, [{ op: 'move', from: '/a/0', path: '/b/x' }, { op: 'copy', from: '/a/0', path: '/a/-' }, { op: 'test', path: '/b/x', value: 1 }])).toEqual({ a: [2, 2], b: { x: 1 } });
    expect(() => applyPatch({}, [{ op: 'remove', path: '/nope' }])).toThrow(/not found/);
    expect(() => applyPatch({ a: 1 }, [{ op: 'test', path: '/a', value: 2 }])).toThrow(/Test failed/);
  });
  it('builds and applies a merge patch', () => {
    const a = { title: 'x', author: { given: 'A', family: 'B' }, tags: ['a', 'b'], gone: 1 };
    const b = { title: 'y', author: { given: 'A' }, tags: ['a'], added: true };
    const p = mergePatch(a, b);
    expect(p).toEqual({ title: 'y', author: { family: null }, tags: ['a'], gone: null, added: true });
    expect(applyMergePatch(a, p)).toEqual(b);
    expect(mergePatch(a, a)).toBeUndefined();
    expect(mergePatchIsLossy({ a: { b: null } })).toBe(true);
    expect(mergePatchIsLossy({ a: [null] })).toBe(false);
  });
});

describe('reports and parsing', () => {
  const r = diffJson(L, R, { arrays: 'key' });
  it('writes CSV with quoting and formula protection', () => {
    const csv = diffsToCsv([{ op: 'changed', label: '$.a', left: '=SUM(A1)', right: 'say "hi", ok' }]);
    expect(csv.split('\r\n')[1]).toBe(`changed,$.a,"""=SUM(A1)""","""say \\""hi\\"", ok"""`);
    expect(diffsToCsv(r.diffs).split('\r\n')).toHaveLength(r.diffs.length + 1);
  });
  it('writes text and HTML reports', () => {
    const text = textReport(r, { leftName: 'a.json', rightName: 'b.json' });
    expect(text).toContain('Differences: 6');
    expect(text).toContain('~ $.users[id=1].name');
    expect(text).toContain('$.users by id');
    const html = htmlReport(diffJson({ a: '<b>' }, { a: '&' }, {}));
    expect(html).toContain('&lt;b&gt;');
    expect(html).not.toContain('"<b>"');
    expect(textReport(diffJson(1, 1, {}))).toContain('equal');
  });
  it('parses JSON, JSON Lines and reports where a syntax error is', () => {
    expect(parseJsonOrLines('﻿{"a":1}', 'Left')).toEqual({ a: 1 });
    expect(parseJsonOrLines('{"a":1}\n{"a":2}\n', 'Left')).toEqual([{ a: 1 }, { a: 2 }]);
    expect(() => parseJsonOrLines('{\n  "a": 1,\n  "b": }', 'Left')).toThrow(/Left is not valid JSON/);
  });
  it('turns the option form into engine options', () => {
    expect(toEngineOptions({ arrays: 'key', key: ' sku ', keyRules: '$.a=id; $.b[*].c=code', ignore: 'ts, **.etag\n$.x', tolerance: '0.5', coerce: true }))
      .toMatchObject({ arrays: 'key', key: 'sku', keysByPath: { '$.a': 'id', '$.b[*].c': 'code' }, ignore: ['ts', '**.etag', '$.x'], tolerance: 0.5, coerce: true, autoKey: true });
  });
});
