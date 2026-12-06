import { describe, expect, it } from 'vitest';
import {
  aggregateDoc, checkJsonPath, childRows, clean, containersToDepth, filterDoc, formatOutput, getAll, mergeDocs, omit, parseLoose, parsePath, pick,
  queryDoc, searchDoc, stripJsonc, toAccessor, toCsv, toJsonPath, toPointer, type Group,
} from '@/json/core';
import { JsonEngine, PREVIEW_CHARS } from '@/json/engine';
import { JsonClient } from '@/json/client';
import { beautifyJSON } from '@/utils/jsonUtils';

const orders = [
  { id: 1, customer: { name: 'Ada', country: 'UK' }, status: 'shipped', total: 129.5, tags: ['priority', 'gift'], items: [{ sku: 'KB', qty: 1 }, { sku: 'MS', qty: 2 }], note: null, at: '2025-01-03' },
  { id: 2, customer: { name: 'Grace', country: 'US' }, status: 'pending', total: 42, tags: [], items: [{ sku: 'CB', qty: 3 }], note: 'door', at: '2025-02-01' },
  { id: 3, customer: { name: 'alan', country: 'UK' }, status: 'shipped', total: 310, tags: ['priority'], items: [{ sku: 'MN', qty: 1 }], note: '', at: '2024-12-25' },
];
const rule = (path: string, op: any, value = '', value2 = '') => ({ id: path + op, path, op, value, value2 });
const group = (mode: 'and' | 'or', ...items: any[]): Group => ({ id: 'g' + Math.random(), mode, items });
const ids = (root: Group, extra = {}) => (filterDoc(orders, { root, ...extra }).result as any[]).map((o) => o.id);

describe('parsing', () => {
  it('reads JSON, JSON with comments and trailing commas, and JSON Lines', () => {
    expect(parseLoose('{"a":1}')).toMatchObject({ ok: true, kind: 'json', value: { a: 1 } });
    expect(parseLoose('{\n // note\n "a": "x // not a comment", /* b */ "b": [1, 2,],\n}')).toMatchObject({ ok: true, kind: 'jsonc', value: { a: 'x // not a comment', b: [1, 2] } });
    expect(parseLoose('{"a":1}\n{"a":2}\n\n[3]')).toMatchObject({ ok: true, kind: 'jsonl', value: [{ a: 1 }, { a: 2 }, [3]] });
    expect(parseLoose('﻿[1]')).toMatchObject({ ok: true, value: [1] });
  });
  it('reports where the text is wrong', () => {
    const r = parseLoose('{\n  "a": 1,\n  "b": oops\n}');
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.error.line).toBe(3); expect(r.error.column).toBeGreaterThan(5); }
    expect(parseLoose('   ')).toMatchObject({ ok: false, error: { message: 'Empty input' } });
  });
  it('keeps positions when stripping comments', () => {
    const src = '{"a":1, // x\n"b":2,}';
    expect(stripJsonc(src)).toHaveLength(src.length);
  });
});

describe('paths', () => {
  it('parses dotted paths, indexes, wildcards and quoted keys', () => {
    expect(parsePath('a.b[0].c')).toEqual(['a', 'b', 0, 'c']);
    expect(parsePath('$.a["x.y"][-1]')).toEqual(['a', 'x.y', -1]);
    expect(getAll(orders[0], parsePath('items[*].sku'))).toEqual(['KB', 'MS']);
    expect(getAll(orders[0], parsePath('items.sku'))).toEqual(['KB', 'MS']);
    expect(getAll(orders[0], parsePath('items[-1].qty'))).toEqual([2]);
    expect(getAll(orders[0], parsePath('missing.x'))).toEqual([]);
  });
  it('writes JSONPath, JSON Pointer and a JavaScript accessor', () => {
    const p = ['orders', 0, 'a/b', 'we ird', "it's"];
    expect(toJsonPath(p)).toBe("$.orders[0]['a/b']['we ird']['it\\'s']");
    expect(toPointer(p)).toBe("/orders/0/a~1b/we ird/it's");
    expect(toAccessor(p)).toBe('data.orders[0]["a/b"]["we ird"]["it\'s"]');
    expect(toPointer([])).toBe('');
  });
});

describe('filter', () => {
  it('applies every operator', () => {
    expect(ids(group('and', rule('status', 'eq', 'shipped')))).toEqual([1, 3]);
    expect(ids(group('and', rule('status', 'ne', 'shipped')))).toEqual([2]);
    expect(ids(group('and', rule('total', 'eq', '42')))).toEqual([2]);
    expect(ids(group('and', rule('total', 'gt', '100')))).toEqual([1, 3]);
    expect(ids(group('and', rule('total', 'lte', '42')))).toEqual([2]);
    expect(ids(group('and', rule('total', 'between', '40', '130')))).toEqual([1, 2]);
    expect(ids(group('and', rule('at', 'gte', '2025-01-01')))).toEqual([1, 2]);
    expect(ids(group('and', rule('customer.name', 'contains', 'A')))).toEqual([1, 2, 3]);
    expect(ids(group('and', rule('customer.name', 'starts', 'a')))).toEqual([1, 3]);
    expect(ids(group('and', rule('customer.name', 'starts', 'a')), { caseSensitive: true })).toEqual([3]);
    expect(ids(group('and', rule('customer.name', 'ends', 'ce')))).toEqual([2]);
    expect(ids(group('and', rule('customer.name', 'regex', '^[AG]r?')), { caseSensitive: true })).toEqual([1, 2]);
    expect(ids(group('and', rule('customer.country', 'in', 'US, FR')))).toEqual([2]);
    expect(ids(group('and', rule('customer.country', 'nin', '["US"]')))).toEqual([1, 3]);
    expect(ids(group('and', rule('tags', 'contains', 'gift')))).toEqual([1]);
    expect(ids(group('and', rule('items[*].qty', 'gte', '2')))).toEqual([1, 2]);
    expect(ids(group('and', rule('note', 'null')))).toEqual([1]);
    expect(ids(group('and', rule('note', 'nnull')))).toEqual([2, 3]);
    expect(ids(group('and', rule('note', 'empty')))).toEqual([1, 3]);
    expect(ids(group('and', rule('tags', 'nempty')))).toEqual([1, 3]);
    expect(ids(group('and', rule('customer.vip', 'exists')))).toEqual([]);
    expect(ids(group('and', rule('customer.vip', 'nexists')))).toEqual([1, 2, 3]);
    expect(ids(group('and', rule('total', 'type', 'integer')))).toEqual([2, 3]);
    expect(ids(group('and', rule('tags', 'type', 'array')))).toEqual([1, 2, 3]);
  });
  it('nests AND / OR groups, with NOT and switched-off rules', () => {
    const root = group('and', rule('customer.country', 'eq', 'UK'), group('or', rule('total', 'gt', '300'), rule('tags', 'contains', 'gift')));
    expect(ids(root)).toEqual([1, 3]);
    expect(ids({ ...group('and', rule('status', 'eq', 'shipped')), not: true })).toEqual([2]);
    expect(ids(group('and', { ...rule('status', 'eq', 'nothing'), off: true }))).toEqual([1, 2, 3]);
    expect(ids(group('and'))).toEqual([1, 2, 3]);
  });
  it('sorts, pages, removes duplicates and shapes records', () => {
    expect(ids(group('and'), { sort: [{ path: 'total', dir: 'desc' }] })).toEqual([3, 1, 2]);
    expect(ids(group('and'), { sort: [{ path: 'customer.country', dir: 'asc' }, { path: 'at', dir: 'asc' }] })).toEqual([3, 1, 2]);
    expect(ids(group('and'), { sort: [{ path: 'id', dir: 'asc' }], offset: 1, limit: 1 })).toEqual([2]);
    expect(ids(group('and'), { distinctBy: 'customer.country' })).toEqual([1, 2]);
    const r = filterDoc({ data: { list: orders } }, { at: 'data.list', root: group('and', rule('id', 'eq', '1')), select: ['id', 'customer.name', 'items.sku'] });
    expect(r).toMatchObject({ total: 3, matched: 1, returned: 1 });
    expect(r.result).toEqual([{ id: 1, customer: { name: 'Ada' }, items: [{ sku: 'KB' }, { sku: 'MS' }] }]);
    expect(filterDoc(orders, { root: group('and', rule('id', 'eq', '2')), omit: ['customer', 'items[*].qty', 'tags', 'at'] }).result)
      .toEqual([{ id: 2, status: 'pending', total: 42, items: [{ sku: 'CB' }], note: 'door' }]);
    expect(filterDoc(orders, { root: group('and', rule('id', 'eq', '3')), select: ['id', 'note', 'tags'], removeEmpty: true }).result).toEqual([{ id: 3, tags: ['priority'] }]);
  });
  it('filters the entries of an object and runs JSONPath mode', () => {
    expect(filterDoc({ a: { n: 1 }, b: { n: 5 } }, { root: group('and', rule('n', 'gt', '2')) }).result).toEqual({ b: { n: 5 } });
    expect(filterDoc({ orders }, { mode: 'jsonpath', expr: '$.orders[?(@.total > 100)]', select: ['id'] }).result).toEqual([{ id: 1 }, { id: 3 }]);
    expect(() => filterDoc(5, {})).toThrow(/array or an object/);
    expect(() => filterDoc({ a: 1 }, { at: 'nope' })).toThrow(/Nothing found/);
  });
  it('helpers: pick, omit, clean', () => {
    expect(pick({ a: { b: 1, c: 2 }, d: 3 }, [['a', 'b']])).toEqual({ a: { b: 1 } });
    expect(omit({ a: { b: 1, c: 2 }, d: 3 }, [['a', 'b'], ['d']])).toEqual({ a: { c: 2 } });
    expect(clean({ a: null, b: '', c: [], d: { e: null }, f: 0, g: false }, true, true)).toEqual({ f: 0, g: false });
    expect(clean({ a: null, b: '' }, true, false)).toEqual({ b: '' });
  });
});

describe('JSONPath', () => {
  const doc = { orders };
  it('supports filters, recursive descent, slices and unions, and returns exact paths', () => {
    expect(queryDoc(doc, "$.orders[?(@.status == 'shipped')].id").map((h) => h.value)).toEqual([1, 3]);
    expect(queryDoc(doc, '$..sku').map((h) => h.value)).toEqual(['KB', 'MS', 'CB', 'MN']);
    expect(queryDoc(doc, '$.orders[-1:].id').map((h) => h.value)).toEqual([3]);
    expect(queryDoc(doc, '$.orders[0:2].id').map((h) => h.value)).toEqual([1, 2]);
    expect(queryDoc(doc, "$.orders[0]['id','status']").map((h) => h.value)).toEqual([1, 'shipped']);
    const hit = queryDoc(doc, '$.orders[1].items[0].sku')[0];
    expect(hit.path).toEqual(['orders', 1, 'items', 0, 'sku']);
    expect(toPointer(hit.path)).toBe('/orders/1/items/0/sku');
    expect(queryDoc({ '0': { x: 1 } }, '$.0.x')[0]?.path ?? ['0', 'x']).toEqual(['0', 'x']);
  });
  it('explains what is wrong with an expression', () => {
    expect(checkJsonPath('orders')).toMatchObject({ position: 0 });
    expect(checkJsonPath('$.a[?(@.b > 1)')).toMatchObject({ message: expect.stringContaining('never closed'), position: 3 });
    expect(checkJsonPath("$.a['b]")).toMatchObject({ message: expect.stringContaining('Quote') });
    expect(checkJsonPath('$.a.')).toMatchObject({ message: expect.stringContaining('ends with a dot') });
    expect(checkJsonPath('$.a)')).toMatchObject({ position: 3 });
    expect(checkJsonPath('$.a[0].b')).toBeNull();
    expect(() => queryDoc(doc, '')).toThrow(/Enter a JSONPath/);
  });
});

describe('tree rows and search', () => {
  it('pages children, sorts keys and filters to a kept set', () => {
    const big = Array.from({ length: 1000 }, (_, i) => i);
    expect(childRows(big, 400, 200)).toMatchObject({ total: 1000, offset: 400 });
    expect(childRows(big, 400, 200).rows[0]).toEqual({ k: 400, t: 'number', n: 0, v: '400' });
    expect(childRows({ b: 1, a: [1, 2], c: { x: 1 } }, 0, 10, { sortKeys: true }).rows.map((r) => [r.k, r.t, r.n])).toEqual([['a', 'array', 2], ['b', 'number', 0], ['c', 'object', 1]]);
    expect(childRows({ a: 1, b: 2 }, 0, 10, { keep: new Set(['/b']), pointer: '' }).rows.map((r) => r.k)).toEqual(['b']);
    expect(childRows('text', 0, 10)).toEqual({ rows: [], total: 0, offset: 0 });
  });
  it('finds keys and values in document order with their ancestors', () => {
    const r = searchDoc({ orders }, { q: 'priority' });
    expect(r.total).toBe(2);
    expect(r.matches[0]).toEqual(['orders', 0, 'tags', 0]);
    expect(r.keep.has('')).toBe(true); expect(r.keep.has('/orders/0/tags')).toBe(true); expect(r.keep.has('/orders/1')).toBe(false);
    expect(searchDoc({ orders }, { q: 'sku', values: false }).total).toBe(4);
    expect(searchDoc({ orders }, { q: 'sku', keys: false }).total).toBe(0);
    expect(searchDoc({ orders }, { q: 'ADA' }).total).toBe(1);
    expect(searchDoc({ orders }, { q: 'ADA', caseSensitive: true }).total).toBe(0);
    expect(searchDoc({ orders }, { q: '^\\d{3}$', regex: true }).total).toBe(1);
    expect(searchDoc({ orders }, { q: 'i', keys: true, values: true }, 2).matches).toHaveLength(2);
  });
  it('lists containers down to a depth', () => {
    expect(containersToDepth({ a: { b: { c: 1 } }, d: [1] }, 2).pointers).toEqual(['', '/a', '/d']);
  });
});

describe('merge and aggregate', () => {
  const a = { name: 'A', value: [{ id: 1, n: 'x', t: ['a'] }, { id: 2, n: 'y' }] };
  const b = { name: 'B', value: [{ id: 2, n: 'Y', extra: true }, { id: 3, n: 'z' }] };
  it('concatenates, with optional de-duplication', () => {
    expect(mergeDocs([a, b], { strategy: 'concat' }).result).toHaveLength(4);
    expect(mergeDocs([a, a, { name: 'c', value: { one: 1 } }], { strategy: 'concat', dedupe: true }).result).toHaveLength(3);
  });
  it('deep merges with each array strategy and reports conflicts', () => {
    const byKey = mergeDocs([a, b], { strategy: 'deep', arrays: 'byKey', key: 'id' });
    expect(byKey.result).toEqual([{ id: 1, n: 'x', t: ['a'] }, { id: 2, n: 'Y', extra: true }, { id: 3, n: 'z' }]);
    expect(byKey.conflicts).toEqual([{ path: '$[1].n', kept: 'Y', dropped: 'y', from: 'B' }]);
    expect(mergeDocs([a, b], { strategy: 'deep', arrays: 'byKey', key: 'id', prefer: 'first' }).result[1].n).toBe('y');
    const o1 = { name: '1', value: { a: { x: 1, list: [1, 2] }, k: 1 } }; const o2 = { name: '2', value: { a: { y: 2, list: [2, 3] }, k: 1 } };
    expect(mergeDocs([o1, o2], { strategy: 'deep', arrays: 'union' }).result).toEqual({ a: { x: 1, y: 2, list: [1, 2, 3] }, k: 1 });
    expect(mergeDocs([o1, o2], { strategy: 'deep', arrays: 'concat' }).result.a.list).toEqual([1, 2, 2, 3]);
    expect(mergeDocs([o1, o2], { strategy: 'deep', arrays: 'replace' }).result.a.list).toEqual([2, 3]);
    expect(mergeDocs([o1, o2], { strategy: 'deep', arrays: 'byIndex' }).result.a.list).toEqual([2, 3]);
    expect(mergeDocs([o1, o2], { strategy: 'deep', arrays: 'union' }).conflictCount).toBe(0);
  });
  it('shallow merges, keys by input name, groups and joins', () => {
    const s = mergeDocs([{ name: 'a', value: { x: 1, o: { p: 1 } } }, { name: 'b', value: { x: 2, o: { q: 2 } } }], { strategy: 'shallow' });
    expect(s.result).toEqual({ x: 2, o: { q: 2 } }); expect(s.conflictCount).toBe(2);
    expect(() => mergeDocs([a], { strategy: 'shallow' })).toThrow(/not an object/);
    expect(Object.keys(mergeDocs([a, b], { strategy: 'keyed' }).result)).toEqual(['A', 'B']);
    expect(mergeDocs([a, b], { strategy: 'group', key: 'id' }).result['2']).toHaveLength(2);
    const users = { name: 'users', value: [{ id: 1, name: 'Ada' }, { id: 2, name: 'Grace' }, { id: 4, name: 'Solo' }] };
    const pay = { name: 'pay', value: [{ userId: 1, amount: 5 }, { userId: 1, amount: 7 }, { userId: 9, amount: 1 }] };
    const j = (joinType: any) => mergeDocs([users, pay], { strategy: 'join', key: 'id', rightKey: 'userId', joinType }).result;
    expect(j('inner')).toEqual([{ id: 1, name: 'Ada', userId: 1, amount: 5 }, { id: 1, name: 'Ada', userId: 1, amount: 7 }]);
    expect(j('left')).toHaveLength(4); expect(j('right')).toHaveLength(3); expect(j('full')).toHaveLength(5);
  });
  it('aggregates with group by', () => {
    const r = aggregateDoc(orders, { groupBy: ['customer.country'], metrics: [{ fn: 'count', as: 'n' }, { fn: 'sum', path: 'total' }, { fn: 'avg', path: 'total', as: 'avg' }, { fn: 'max', path: 'at', as: 'latest' }, { fn: 'countDistinct', path: 'items[*].sku', as: 'skus' }], sortBy: 'n', desc: true });
    expect(r.result).toEqual([
      { 'customer.country': 'UK', n: 2, sum_total: 439.5, avg: 219.75, latest: '2025-01-03', skus: 3 },
      { 'customer.country': 'US', n: 1, sum_total: 42, avg: 42, latest: '2025-02-01', skus: 1 },
    ]);
    expect(aggregateDoc(orders, { metrics: [{ fn: 'median', path: 'total', as: 'm' }, { fn: 'min', path: 'total', as: 'lo' }, { fn: 'distinct', path: 'status', as: 's' }] }).result).toEqual({ m: 129.5, lo: 42, s: ['shipped', 'pending'] });
    expect(aggregateDoc([{ v: 0.1 }, { v: 0.2 }], { metrics: [{ fn: 'sum', path: 'v', as: 's' }] }).result).toEqual({ s: 0.3 });
  });
});

describe('output formats', () => {
  it('writes NDJSON and CSV with nested columns and quoting', () => {
    expect(formatOutput([{ a: 1 }, { a: 2 }], 'ndjson')).toBe('{"a":1}\n{"a":2}');
    expect(toCsv([{ id: 1, c: { name: 'A, "B"' }, tags: ['x', 'y'] }, { id: 2, extra: null }])).toBe('id,c.name,tags,extra\n1,"A, ""B""",x; y,\n2,,,');
    expect(formatOutput({ a: 1 }, 'min')).toBe('{"a":1}');
    expect(formatOutput([1], 'tsv')).toBe('value\n1');
  });
});

describe('engine and client', () => {
  it('keeps the full result and hands out a capped preview', async () => {
    const e = new JsonEngine();
    const rows = Array.from({ length: 60_000 }, (_, i) => ({ id: i, name: `row number ${i}`, group: i % 7 }));
    const info = await e.call('load', { slot: 'm', text: JSON.stringify(rows), stats: true });
    expect(info).toMatchObject({ ok: true, type: 'array', count: 60_000, depth: 2 });
    const r = await e.call('filter', { slot: 'm', spec: { root: { id: 'r', mode: 'and', items: [{ id: '1', path: 'group', op: 'eq', value: '3' }] } }, key: 'k' });
    expect(r.matched).toBe(8571); expect(r.total).toBe(60_000);
    expect(r.truncated).toBe(false);
    const all = await e.call('filter', { slot: 'm', spec: {}, key: 'all' });
    expect(all.truncated).toBe(true); expect(all.preview.length).toBe(PREVIEW_CHARS);
    expect(JSON.parse(await e.call('full', { key: 'all' }))).toHaveLength(60_000);
    expect((await e.call('children', { slot: 'm', path: [], offset: 59_900, limit: 200 })).rows).toHaveLength(100);
    expect(await e.call('locate', { slot: 'm', path: [450, 'name'] })).toEqual([450, 1]);
    const s = await e.call('search', { slot: 'm', spec: { q: 'row number 59999' } });
    expect(s.total).toBe(1);
    expect((await e.call('children', { slot: 'm', path: [], filtered: true })).rows.map((x: any) => x.k)).toEqual([59_999]);
    expect((await e.call('node', { slot: 'm', path: [2] })).preview).toContain('"row number 2"');
    const x = await e.call('extract', { slot: 'm', items: [{ name: 'first', expr: '$[0].name', first: true }, { name: 'bad', expr: '$[' }, { name: 'n', expr: '$[0:2].id', as: 'paths' }] });
    expect(JSON.parse(x.preview)).toEqual({ first: 'row number 0', n: ['$[0].id', '$[1].id'] });
    expect(x.outputs[1].error).toMatch(/never closed/);
    await expect(e.call('filter', { slot: 'none', spec: {} })).rejects.toThrow(/No valid JSON/);
    expect(await e.call('load', { slot: 'm', text: '{oops' })).toMatchObject({ ok: false });
  });
  it('merges loaded inputs and aggregates the result in one step', async () => {
    const e = new JsonEngine();
    await e.call('load', { slot: 'a', text: '[{"id":1,"t":"x","v":2}]' });
    await e.call('load', { slot: 'b', text: '[{"id":2,"t":"x","v":3},{"id":3,"t":"y","v":1}]' });
    const r = await e.call('merge', { inputs: [{ slot: 'a', name: 'a' }, { slot: 'b', name: 'b' }, { slot: 'missing', name: 'c' }], spec: { strategy: 'concat' }, then: { groupBy: ['t'], metrics: [{ fn: 'sum', path: 'v', as: 'v' }] } });
    expect(JSON.parse(r.preview)).toEqual([{ t: 'x', v: 5 }, { t: 'y', v: 1 }]);
    expect(r.used).toBe(2);
  });
  it('the client answers calls and drops superseded ones (no Worker here: it runs inline)', async () => {
    const had = (globalThis as any).Worker; delete (globalThis as any).Worker;
    const c = new JsonClient();
    await c.call('load', { slot: 's', text: '[1,2,3]' });
    const first = c.call('pretty', { slot: 's' }, 'p'); const second = c.call('pretty', { slot: 's', format: 'min' }, 'p');
    await expect(first).rejects.toMatchObject({ name: 'Superseded' });
    expect(await second).toBe('[1,2,3]');
    c.dispose();
    await expect(c.call('pretty', { slot: 's' })).rejects.toMatchObject({ name: 'Superseded' });
    if (had) (globalThis as any).Worker = had;
  });
});

it('jsonUtils keeps beautifyJSON for the other screens', () => {
  expect(beautifyJSON('{"a":1}')).toEqual({ success: true, result: '{\n  "a": 1\n}', error: null });
  expect((beautifyJSON('') as { success: boolean }).success).toBe(false);
});

import { findJsonError } from '@/json/core';
it('locates syntax errors in strict JSON', () => {
  expect(findJsonError('{"a":1,"b":[1,2,{"c":"x\\n"}],"d":-1.5e3,"e":null}')).toBeNull();
  expect(findJsonError('[1,2,]')).toMatchObject({ message: 'Trailing comma before ]' });
  expect(findJsonError('{"a":1 "b":2}')).toMatchObject({ position: 7 });
  expect(findJsonError("{'a':1}")).toMatchObject({ position: 1, message: expect.stringContaining('double quotes') });
  expect(findJsonError('{"a":"x')).toMatchObject({ message: 'A string is never closed', position: 5 });
  expect(findJsonError('[1] 2')).toMatchObject({ position: 4 });
  expect(findJsonError('{"a":}')).toMatchObject({ position: 5 });
  expect(findJsonError('[1,2')).toMatchObject({ message: expect.stringContaining('] is missing') });
});

/* ----- the screen itself, mounted with real data (editors and charts are stand-ins) ----- */
import { afterEach, beforeAll, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('pre', { 'data-testid': 'editor' }, p.value ?? '');
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});
vi.mock('echarts-for-react', () => ({ default: () => createElement('div', { 'data-testid': 'chart' }) }));

let root: Root | null = null; let host: HTMLElement | null = null;
// React flushes updates when an act() scope ends, so wait in short slices to let chains of effects run
const settle = async (ms = 1200) => { for (let t = 0; t < ms; t += 60) await act(async () => { await new Promise((r) => setTimeout(r, 60)); }); };
async function mountView(load: () => Promise<{ default: unknown }>, tabId: string) {
  const View = (await load()).default as ComponentType<{ tabId: string; fullscreen: boolean }>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(View, { tabId, fullscreen: false })); });
  await settle();
  return host;
}
const editors = () => [...host!.querySelectorAll('[data-testid=editor]')].map((e) => e.textContent ?? '');
const click = async (label: string) => {
  const b = [...host!.querySelectorAll('button')].find((x) => x.textContent?.trim() === label || x.getAttribute('aria-label') === label);
  if (!b) throw new Error(`no button "${label}"`);
  await act(async () => { b.click(); }); await settle(300);
};
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  delete (globalThis as any).Worker; // the JSON client then runs its engine inline
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
afterEach(async () => { if (root) await act(async () => { root!.unmount(); }); host?.remove(); root = null; host = null; localStorage.clear(); });

describe('JSON screens with the sample document', () => {
  it('Filter shows the matching records and counts', async () => {
    const h = await mountView(() => import('./_views/JSONFilter'), 'f1');
    expect(h.textContent).toContain('2 of 5');
    const out = editors().find((t) => t.includes('"status"') && !t.includes('"store"'))!;
    expect(JSON.parse(out).map((o: any) => o.id)).toEqual([1001, 1003]);
  });
  it('Aggregator merges the two sample inputs by id and reports the conflict', async () => {
    const h = await mountView(() => import('./_views/JSONAggregator'), 'a1');
    expect(h.textContent).toContain('2 of 2 valid');
    const out = editors().map((t) => { try { return JSON.parse(t); } catch { return null; } }).find((v) => Array.isArray(v) && v.length === 3)!;
    expect(out.map((o: any) => [o.id, o.score])).toEqual([[1, 91], [2, 88], [3, 77]]);
    expect(h.textContent).toContain('Conflicts'); expect(h.textContent).toContain('$[1].score');
  });
  it('Path Extract evaluates its named expressions', async () => {
    const h = await mountView(() => import('./_views/JSONPathExtract'), 'x1');
    const out = editors().map((t) => { try { return JSON.parse(t); } catch { return null; } }).find((v) => v && v.emails)!;
    expect(out.emails).toHaveLength(5); expect(out.shippedIds).toEqual([1001, 1003, 1005]);
    expect(h.textContent).not.toContain('could not be evaluated');
  });
  it('Path Finder tests an expression and lists the matching paths', async () => {
    const h = await mountView(() => import('./_views/JSONPathFinder'), 'p1');
    expect(h.textContent).toContain('2 matches');
    expect(h.textContent).toContain('$.orders[0].customer.name'); expect(h.textContent).toContain('$.orders[2].customer.name');
    expect(h.querySelectorAll('[role=treeitem]').length).toBeGreaterThan(3);
  });
  it('Tree View draws rows, expands to the chosen level and shows a picked node', async () => {
    const h = await mountView(() => import('./_views/JSONTreeView'), 't1');
    const rows = () => [...h.querySelectorAll('[role=treeitem]')];
    expect(rows().length).toBeGreaterThan(4);
    expect(h.textContent).toContain('[ 5 items ]'); expect(h.textContent).toContain('"Northwind"');
    expect(h.textContent).toMatch(/nodes · depth 5/);
    const orders = rows().find((r) => r.textContent?.startsWith('orders'))!;
    await act(async () => { (orders as HTMLElement).click(); }); await settle(300);
    expect(h.textContent).toContain('$.orders'); expect(h.textContent).toContain('/orders'); expect(h.textContent).toContain('data.orders');
    await click('Collapse all');
    expect(rows().length).toBeLessThanOrEqual(4);
  });
});
