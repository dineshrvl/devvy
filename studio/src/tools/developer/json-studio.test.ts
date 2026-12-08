import { describe, expect, it } from 'vitest';
import { parseJsonLines, parseLenient } from './_jsonLenient';
import { jmesSearch } from './_jmespath';
import { CHUNK, JsonEngine, callEngine, compareJson, parseTyped, SEARCH_OPEN_LIMIT, searchStatus } from './_jsonEngine';

describe('lenient JSON reader', () => {
  it('reads JSON5 and JSONC', () => {
    const r = parseLenient(`// config
      { name: 'dev', "port": 0x1F90, ratio: .5, plus: +2, /* block */ list: [1, 2, 3,], nested: { 'a-b': "c\\
d", },
      }`);
    expect(r.value).toEqual({ name: 'dev', port: 8080, ratio: 0.5, plus: 2, list: [1, 2, 3], nested: { 'a-b': 'cd' } });
    expect(r.notes.join(' ')).toMatch(/Comments.*Unquoted keys.*Single-quoted/);
    expect(parseLenient('[Infinity, -Infinity, NaN]').value).toEqual([Infinity, -Infinity, NaN]);
  });
  it('stays strict about real mistakes unless asked to repair', () => {
    expect(() => parseLenient('{"a": 1 "b": 2}')).toThrow(/Line 1, column 9: Expected "," or "}"/);
    expect(() => parseLenient('{"a": True}')).toThrow(/"True" is not a value/);
    expect(() => parseLenient('{"a": [1, 2}')).toThrow(/Expected "," or "\]"/);
    expect(() => parseLenient('[1] [2]')).toThrow(/more text after it/);
  });
  it('repairs common damage', () => {
    const fix = (s: string) => parseLenient(s, true).value;
    expect(fix('{"a": 1 "b": 2}')).toEqual({ a: 1, b: 2 });
    expect(fix("{'a': True, 'b': None, 'c': False}")).toEqual({ a: true, b: null, c: false });
    expect(fix('{"a": [1, 2, {"b": "unfinished')).toEqual({ a: [1, 2, { b: 'unfinished' }] });
    expect(fix('```json\n{"a": 1,}\n```')).toEqual({ a: 1 });
    expect(fix('{“name”: “Ada”}')).toEqual({ name: 'Ada' });
    expect(fix('{"_id": ObjectId("507f1f77"), "at": ISODate("2025-01-01T00:00:00Z"), "n": NumberLong(5)}')).toEqual({ _id: '507f1f77', at: '2025-01-01T00:00:00Z', n: 5 });
    expect(fix('callback({"ok": true});')).toEqual({ ok: true });
    expect(fix('{"a": 1}\n{"a": 2}')).toEqual([{ a: 1 }, { a: 2 }]);
    expect(fix('{a: hello world, b: undefined}')).toEqual({ a: 'hello world', b: null });
    expect(fix('[1, 2, ...]')).toEqual([1, 2]);
    expect(fix('{"a" = 1, "b" => 2}')).toEqual({ a: 1, b: 2 });
    expect(parseLenient('{"a": 1 "b": [1 2]}', true).notes.join(' ')).toMatch(/Missing commas added \(2\)/);
    expect(() => parseLenient('{"a": }', true)).toThrow(/Line 1, column 7/);
  });
  it('recognises JSON Lines', () => {
    expect(parseJsonLines('{"a":1}\n\n{"a":2}\n')).toEqual([{ a: 1 }, { a: 2 }]);
    expect(parseJsonLines('{"a":1}')).toBe(null);
    expect(parseJsonLines('{"a":1}\nnope')).toBe(null);
  });
});

describe('JMESPath', () => {
  const data = {
    store: { name: 'Books', open: true, books: [
      { title: 'Dune', price: 9.99, tags: ['sci-fi', 'classic'], stock: 3 },
      { title: 'Emma', price: 6.5, tags: ['classic'], stock: 0 },
      { title: 'Neuromancer', price: 12, tags: ['sci-fi', 'cyberpunk'], stock: 7 },
    ] },
    'odd key': [[1, 2], [3], 4],
  };
  const q = (e: string) => jmesSearch(data, e);
  it('walks fields, indexes and slices', () => {
    expect(q('store.name')).toBe('Books');
    expect(q('store.books[0].title')).toBe('Dune');
    expect(q('store.books[-1].title')).toBe('Neuromancer');
    expect(q('store.books[:2].title')).toEqual(['Dune', 'Emma']);
    expect(q('store.books[::-1].title')).toEqual(['Neuromancer', 'Emma', 'Dune']);
    expect(q('"odd key"[0]')).toEqual([1, 2]);
    expect(q('store.missing.deeper')).toBe(null);
  });
  it('projects, flattens and filters', () => {
    expect(q('store.books[*].title')).toEqual(['Dune', 'Emma', 'Neuromancer']);
    expect(q('store.books[].tags[]')).toEqual(['sci-fi', 'classic', 'classic', 'sci-fi', 'cyberpunk']);
    expect(q('"odd key"[]')).toEqual([1, 2, 3, 4]);
    expect(q('store.*.name')).toEqual([]);
    expect(q('*.name')).toEqual(['Books']);
    expect(q('store.books[?price < `10`].title')).toEqual(['Dune', 'Emma']);
    expect(q("store.books[?contains(tags, 'sci-fi') && stock > `0`].title")).toEqual(['Dune', 'Neuromancer']);
    expect(q("store.books[?title == 'Emma' || price >= `12`].title")).toEqual(['Emma', 'Neuromancer']);
    expect(q('store.books[?!stock].title')).toEqual([]);
    expect(q('store.books[?stock == `0`].title | [0]')).toBe('Emma');
  });
  it('builds lists and objects and calls functions', () => {
    expect(q('store.books[0].[title, price]')).toEqual(['Dune', 9.99]);
    expect(q('store.books[*].{t: title, n: length(tags)}')).toEqual([{ t: 'Dune', n: 2 }, { t: 'Emma', n: 1 }, { t: 'Neuromancer', n: 2 }]);
    expect(q('length(store.books)')).toBe(3);
    expect(q('sort_by(store.books, &price)[*].title')).toEqual(['Emma', 'Dune', 'Neuromancer']);
    expect(q('max_by(store.books, &stock).title')).toBe('Neuromancer');
    expect(q('sum(store.books[*].stock)')).toBe(10);
    expect(q('avg(store.books[*].price)')).toBeCloseTo(9.4967, 3);
    expect(q("join(', ', sort(store.books[*].title))")).toBe('Dune, Emma, Neuromancer');
    expect(q('keys(store)')).toEqual(['name', 'open', 'books']);
    expect(q('map(&to_string(stock), store.books)')).toEqual(['3', '0', '7']);
    expect(q('store.books[0].price > `5` && store.open')).toBe(true);
    expect(q("not_null(store.nope, store.name)")).toBe('Books');
    expect(q('type(@)')).toBe('object');
    expect(q("to_number('12.5')")).toBe(12.5);
    expect(q('reverse(store.books[*].stock)')).toEqual([7, 0, 3]);
  });
  it('explains mistakes', () => {
    expect(() => q('store.books[?price = `1`]')).toThrow(/Use == to compare at position 20/);
    expect(() => q('nope(store)')).toThrow(/no function called nope/);
    expect(() => q('store.')).toThrow(/ends too early/);
    expect(() => q('length(`1`)')).toThrow(/expected string or array or object but was given a number/);
  });
});

describe('JSON Studio engine', () => {
  const doc = { store: { name: 'Books', books: [{ id: 2, title: 'Emma', price: 6.5, geo: { lat: 1 } }, { id: 1, title: 'Dune', price: 9.99 }, { id: 3, title: 'Zen', price: null }] }, n: 1 };
  const load = (text = JSON.stringify(doc)) => { const e = new JsonEngine(); const r = e.load(text); return { e, r }; };
  const keys = (e: JsonEngine, n = 200) => e.window(0, n).map((r) => r.key);

  it('loads, opens two levels and serves windows of rows', () => {
    const { e, r } = load();
    expect(r.ok).toBe(true);
    expect(r.stats!.objects).toBe(6);
    expect(r.rows).toBe(5);
    expect(keys(e)).toEqual([null, 'store', 'name', 'books', 'n']);
    const books = e.window(3, 1)[0];
    expect(books).toMatchObject({ type: 'array', count: 3, open: false, depth: 2 });
    expect(e.toggle(3).rows).toBe(8);
    expect(e.window(4, 1)[0]).toMatchObject({ key: 0, type: 'object', count: 4 });
    expect(e.pathAt(4)).toEqual({ path: '$.store.books[0]', pointer: '/store/books/0' });
    expect(e.toggle(3).rows).toBe(5);
    expect(e.expandAll().rows).toBe(19);
    expect(e.collapseAll().rows).toBe(3);
  });
  it('reads JSON5 and JSON Lines, reports errors and repairs on request', () => {
    expect(load("{a: 1, /* c */ b: 'x',}").r.notes[0]).toMatch(/JSON5 \/ JSONC/);
    const lines = load('{"a":1}\n{"a":2}\n');
    expect(lines.r.notes[0]).toMatch(/JSON Lines: 2 documents/);
    expect(lines.e.serialize(0)).toBe('[{"a":1},{"a":2}]');
    const bad = load('{"a": 1 "b": True}');
    expect(bad.r.ok).toBe(false);
    expect(bad.r.error).toMatch(/Line 1, column 9/);
    expect(bad.r.canRepair).toBe(true);
    expect(bad.r.repairNotes!.join(' ')).toMatch(/Missing commas added/);
    const fixed = bad.e.repair();
    expect(fixed.ok).toBe(true);
    expect(fixed.text).toBe('{\n  "a": 1,\n  "b": true\n}');
    expect(load('   ').r.empty).toBe(true);
    expect(load('{"a": }').r.canRepair).toBe(false);
  });
  it('edits in place with undo and redo', () => {
    const { e } = load();
    expect(e.edit({ op: 'set', i: 2, text: '"Tomes"' }).text).toContain('"name": "Tomes"');
    expect(e.edit({ op: 'set', i: 2, text: 'plain words' }).text).toContain('"name": "plain words"');
    expect(e.edit({ op: 'rename', i: 2, key: 'title' }).text).toMatch(/"store": \{\s+"title": "plain words",\s+"books"/);
    expect(() => e.edit({ op: 'rename', i: 2, key: 'books' })).toThrow(/already has a key/);
    expect(JSON.parse(e.edit({ op: 'add', i: 1, key: 'open', text: 'true' }).text!).store.open).toBe(true);
    expect(JSON.parse(e.edit({ op: 'duplicate', i: 4 }).text!).n_copy).toBe(undefined);
    e.undo();
    const dup = JSON.parse(e.edit({ op: 'duplicate', i: 2 }).text!);
    expect(Object.keys(dup.store)).toEqual(['title', 'title_copy', 'books', 'open']);
    expect(JSON.parse(e.edit({ op: 'remove', i: 3 }).text!).store.title_copy).toBe(undefined);
    let s = e.undo();
    expect(JSON.parse(s.text!).store.title_copy).toBe('plain words');
    expect(s.canRedo).toBe(true);
    s = e.redo();
    expect(JSON.parse(s.text!).store.title_copy).toBe(undefined);
    for (let i = 0; i < 20; i++) s = e.undo();
    expect(JSON.parse(e.serialize())).toEqual(doc);
    expect(s.canUndo).toBe(false);
  });
  it('sorts arrays by a field, object keys, and every key', () => {
    const { e } = load();
    const at = keys(e).indexOf('books');
    expect(JSON.parse(e.edit({ op: 'sort', i: at, by: 'price' }).text!).store.books.map((b: any) => b.id)).toEqual([2, 1, 3]);
    expect(JSON.parse(e.edit({ op: 'sort', i: at, by: 'title', desc: true }).text!).store.books.map((b: any) => b.title)).toEqual(['Zen', 'Emma', 'Dune']);
    expect(Object.keys(JSON.parse(e.edit({ op: 'sort', i: 0 }).text!))).toEqual(['n', 'store']);
    expect(Object.keys(JSON.parse(e.sortAllKeys().text!).store.books[1])).toEqual(['geo', 'id', 'price', 'title']);
    expect(compareJson(2, 10)).toBeLessThan(0);
    expect(compareJson('a10', 'a9')).toBeGreaterThan(0);
    expect(compareJson(null, 'x')).toBeGreaterThan(0);
    expect(parseTyped('{a: 1}')).toEqual({ a: 1 });
    expect(parseTyped('12')).toBe(12);
    expect(parseTyped('hello')).toBe('hello');
  });
  it('searches, opens the path to hits and lists their rows', () => {
    const { e } = load();
    const r = e.search('dune');
    expect(r.count).toBe(1);
    const row = e.window(r.positions[0], 1)[0];
    expect(row).toMatchObject({ key: 'title', text: 'Dune', hit: true });
    expect(e.pathAt(r.positions[0]).path).toBe('$.store.books[1].title');
    expect(e.search('title').count).toBe(3);
    expect(e.search('').positions).toEqual([]);
  });
  it('pages very large arrays and reaches hits beyond the first page', () => {
    const big = Array.from({ length: CHUNK * 3 + 5 }, (_, i) => ({ i, tag: i === CHUNK * 2 + 7 ? 'needle' : 'hay' }));
    const { e, r } = load(JSON.stringify(big));
    expect(r.ok).toBe(true);
    expect(e.collapseAll().rows).toBe(1 + CHUNK + 1);
    expect(e.window(CHUNK + 1, 1)[0]).toMatchObject({ type: 'more', count: CHUNK * 2 + 5 });
    expect(e.toggle(CHUNK + 1).rows).toBe(1 + big.length);
    const { e: e2 } = load(JSON.stringify(big));
    const s = e2.search('needle');
    expect(s.count).toBe(1);
    expect(e2.pathAt(s.positions[0]).path).toBe(`$[${CHUNK * 2 + 7}].tag`);
  });
  it('says when a search finds more than it can step through, and refuses non-public engine calls', () => {
    const many = Array.from({ length: 1200 }, (_, i) => ({ i, tag: 'needle' }));
    const { e } = load(JSON.stringify(many));
    const s = e.search('needle');
    expect(s.count).toBe(1200);
    expect(s.positions).toHaveLength(SEARCH_OPEN_LIMIT);
    expect(searchStatus(s, 0)).toBe('1 of the first 500 · 1,200 found');
    expect(searchStatus({ count: 3, positions: [1, 4, 9] }, 1)).toBe('2 of 3 found');
    expect(searchStatus({ count: 0, positions: [] }, 0)).toBe('0 found');
    // Only the public methods are reachable by name.
    expect(callEngine(e, 'pathAt', [s.positions[0]])).toMatchObject({ path: '$[0].tag' });
    for (const m of ['constructor', 'reset', 'rebuild', 'mutate', '__proto__', 'toString', 'hasOwnProperty']) expect(() => callEngine(e, m, []), m).toThrow(/Unknown request/);
  });
  it('queries with JSONPath and JMESPath and can adopt the result', async () => {
    const { e } = load();
    const a = await e.query('jsonpath', '$.store.books[?(@.price && @.price < 9)].title');
    expect(a.count).toBe(1);
    expect(JSON.parse(a.text)).toEqual(['Emma']);
    expect(JSON.parse((await e.query('jsonpath', '$..id', 'path')).text)).toHaveLength(3);
    const b = await e.query('jmespath', 'store.books[?price > `7`].title');
    expect(JSON.parse(b.text)).toEqual(['Dune']);
    await expect(e.query('jmespath', 'store.books[?')).rejects.toThrow(/ends too early/);
    const s = e.useResult();
    expect(s.text).toBe('[\n  "Dune"\n]');
    expect(JSON.parse(e.undo().text!)).toEqual(doc);
  });
  it('shows arrays as a sortable table with nested columns', async () => {
    const { e } = load();
    const info = e.tableOpen(0);
    expect(info).toMatchObject({ ok: true, path: '$.store.books', total: 3, sortable: true });
    expect(info.columns).toEqual(['id', 'title', 'price', 'geo.lat']);
    expect(e.tableRows(0, 2)).toEqual({ keys: [0, 1], cells: [['2', 'Emma', '6.5', '1'], ['1', 'Dune', '9.99', '']] });
    e.tableSort(2, true);
    expect(e.tableRows(0, 3).cells.map((c) => c[1])).toEqual(['Dune', 'Emma', 'Zen']);
    expect(await e.tableCsv().text()).toBe('#,id,title,price,geo.lat\n1,1,Dune,9.99,\n0,2,Emma,6.5,1\n2,3,Zen,,\n');
    expect(JSON.parse(e.tableApplySort().text!).store.books.map((b: any) => b.id)).toEqual([1, 2, 3]);
    const { e: e2 } = load('{"a":{"x":1},"b":{"x":2,"y":"z"}}');
    expect(e2.tableOpen(0)).toMatchObject({ ok: true, columns: ['x', 'y'], total: 2, sortable: false });
    expect(e2.tableRows(0, 5)).toEqual({ keys: ['a', 'b'], cells: [['1', ''], ['2', 'z']] });
    expect(load('5').e.tableOpen(0).ok).toBe(false);
  });
  it('keeps open branches when the text is edited and formats on request', () => {
    const { e } = load();
    e.toggle(3);
    const r = e.load(JSON.stringify({ ...doc, n: 2 }), { keepOpen: true });
    expect(r.rows).toBe(8);
    expect(e.format('\t').text).toContain('\n\t"n": 2');
    expect(e.format(0).text).toBe(JSON.stringify({ ...doc, n: 2 }));
  });
  it('handles a document of a few megabytes quickly', () => {
    const rows = Array.from({ length: 60_000 }, (_, i) => ({ id: i, name: `user ${i}`, email: `u${i}@example.com`, tags: ['a', 'b'], nested: { ok: i % 2 === 0 } }));
    const text = JSON.stringify(rows);
    expect(text.length).toBeGreaterThan(5_000_000);
    const t0 = Date.now();
    const { e, r } = load(text);
    expect(r.ok).toBe(true);
    expect(r.text).toBeUndefined();
    expect(e.expandAll().rows).toBeLessThanOrEqual(400_001);
    expect(e.search('user 59999').count).toBe(1);
    expect(e.tableOpen(0).total).toBe(60_000);
    e.tableSort(1, true);
    expect(e.tableRows(0, 1).cells[0][1]).toBe('user 59999');
    expect(Date.now() - t0).toBeLessThan(8000);
  });
});
