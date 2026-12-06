import { describe, expect, it } from 'vitest';
import { JsonEngine } from './_jsonEngine';
import { BigNum, isUnsafeNumber, markBigNumbers, parseLossless, stringifyLossless } from './_jsonLossless';
import { QUERY_EXAMPLES, cleanJqError, errorPointer, errorPosition, runQuery, type QueryLang } from './_jsonQuery';

const DOC = { store: { name: 'Devvy Books', books: [
  { id: 1, title: 'Dune', author: 'Frank Herbert', price: 9.99, tags: ['sci-fi', 'classic'], inStock: true },
  { id: 2, title: 'Emma', author: 'Jane Austen', price: 6.5, tags: ['classic'], inStock: false },
  { id: 3, title: 'Neuromancer', author: 'William Gibson', price: 12, tags: ['sci-fi', 'cyberpunk'], inStock: true },
] } };
const q = (lang: QueryLang, expr: string) => runQuery(lang, expr, { value: DOC });

describe('query languages', () => {
  it('runs real jq from the bundled wasm', async () => {
    expect((await q('jq', '.store.books[].title')).value).toEqual(['Dune', 'Emma', 'Neuromancer']);
    expect(await q('jq', '[.store.books[].price] | add')).toEqual({ value: 28.490000000000002, count: 1 });
    expect((await q('jq', '.store.books | map(select(.price < 10)) | length')).value).toBe(2);
    expect((await q('jq', '.store.books[] | [.id, .title] | @csv')).value).toEqual(['1,"Dune"', '2,"Emma"', '3,"Neuromancer"']);
  });
  it('reports where a jq program is wrong', async () => {
    const err = await q('jq', '.a | foo(').catch((e) => e.message);
    expect(err).toMatch(/^jq: syntax error.*\(line 1, column 9\)$/);
    expect(errorPosition(err)).toEqual({ line: 1, column: 9 });
    expect(errorPointer('.a | foo(', err)).toBe('.a | foo(\n        ^');
    await expect(q('jq', '.store.name.x')).rejects.toThrow(/^jq: Cannot index string/);
    expect(cleanJqError('jq: error (at /dev/stdin:0): boom')).toBe('jq: boom');
  });
  it('runs JSONata and reports positions', async () => {
    expect((await q('jsonata', 'store.books[price < 10].title')).value).toEqual(['Dune', 'Emma']);
    expect((await q('jsonata', '$sum(store.books.price)')).count).toBe(1);
    expect(await q('jsonata', 'store.nothing')).toEqual({ value: null, count: 0 });
    const err = await q('jsonata', 'store.books[price <').catch((e) => e.message);
    expect(err).toMatch(/^JSONata: .*\(line 1, column \d+\)$/);
  });
  it('runs JSONPath and JMESPath', async () => {
    expect((await q('jsonpath', '$..price')).value).toEqual([9.99, 6.5, 12]);
    expect((await runQuery('jsonpath', '$.store.books[0].id', { value: DOC, paths: true })).value).toEqual(["$['store']['books'][0]['id']"]);
    expect((await q('jmespath', 'store.books[?price < `10`].title')).value).toEqual(['Dune', 'Emma']);
    expect(await q('jmespath', 'store.books[?').catch((e) => e.message)).toMatch(/^JMESPath: .*\(line 1, column \d+\)$/);
  });
  it('every built-in example runs against the sample', async () => {
    for (const lang of Object.keys(QUERY_EXAMPLES) as QueryLang[]) {
      for (const ex of QUERY_EXAMPLES[lang]) {
        const r = await q(lang, ex.expr).catch((e) => { throw new Error(`${lang}: ${ex.expr}: ${e.message}`); });
        expect(r.count, `${lang}: ${ex.expr}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('editing a large document in parts', () => {
  it('splits the text on line ends, applies an edited part and refuses a broken one', () => {
    const e = new JsonEngine();
    const items = Array.from({ length: 60000 }, (_, i) => ({ id: i, name: `item ${i}`, big: 9007199254740993 }));
    const src = JSON.stringify({ items }).replace(/9007199254740992/g, '9007199254740993');
    expect(e.load(src).ok).toBe(true);
    const info = e.textParts();
    expect(info.parts).toBeGreaterThan(3);
    expect(info.lines[0]).toBe(1);
    const all = Array.from({ length: info.parts }, (_, n) => e.textPart(n));
    expect(all.join('')).toBe(e.serialize(2));
    expect(all[1].split('\n').length - 1 + info.lines[1]).toBe(info.lines[2]);
    const edited = all[1].replace(/"name": "item \d+"/, '"name": "changed here"');
    const r = e.applyPart(1, edited);
    expect(r.ok).toBe(true);
    expect(e.serialize(0)).toContain('"name":"changed here"');
    expect(e.serialize(0)).toContain('9007199254740993');
    const before = e.serialize(0);
    expect(() => e.applyPart(2, e.textPart(2).replace('"id"', '"id'))).toThrow(/of the whole document \(line \d+ of this part\)/);
    expect(e.serialize(0)).toBe(before);
  });
});

describe('lossless numbers', () => {
  it('finds only the numbers a double cannot hold', () => {
    expect(isUnsafeNumber('9007199254740993')).toBe(true);
    expect(isUnsafeNumber('9007199254740991')).toBe(false);
    expect(isUnsafeNumber('1000000000000000000000')).toBe(true);
    expect(isUnsafeNumber('0.12345678901234567890123')).toBe(true);
    expect(isUnsafeNumber('1234567.1234567')).toBe(false);
    expect(isUnsafeNumber('1e400')).toBe(true);
    expect(markBigNumbers('{"a":1,"b":"12345678901234567890"}')).toBe(null);
  });
  it('round-trips big integers and long decimals unchanged', () => {
    const src = '{"id":12345678901234567890,"s":"12345678901234567890","pi":3.14159265358979323846264,"n":-9007199254740993,"ok":42,"e":1e400}';
    const r = parseLossless(src);
    expect(r.big).toBe(true);
    expect((r.value as any).id).toBeInstanceOf(BigNum);
    expect((r.value as any).s).toBe('12345678901234567890');
    expect((r.value as any).ok).toBe(42);
    expect(stringifyLossless(r.value)).toBe(src);
    expect(stringifyLossless(r.value, 2)).toContain('"id": 12345678901234567890,');
  });
  it('the engine keeps them through load, edit, sort, query and export', async () => {
    const e = new JsonEngine();
    const r = e.load('{"rows":[{"id":18446744073709551615,"n":2},{"id":18446744073709551614,"n":1}],"small":7}');
    expect(r.ok).toBe(true);
    expect(r.notes.join(' ')).toMatch(/kept exactly/);
    expect(e.serialize(2)).toContain('"id": 18446744073709551615');
    expect(r.stats!.numbers).toBe(5);
    e.expandAll(0);
    const rows = e.window(0, 20);
    expect(rows.find((x) => x.key === 'id')).toMatchObject({ type: 'number', text: '18446744073709551615' });
    expect(e.sortAllKeys().text).toContain('18446744073709551614');
    expect((await e.query('jq', '.rows[0].id')).text).toBe('18446744073709551615');
    expect((await e.query('jsonpath', '$.rows[*].id')).text).toContain('18446744073709551614');
    expect(e.edit({ op: 'set', i: 0, text: '{"x":123456789012345678901234567890}' }).text).toContain('"x": 123456789012345678901234567890');
    expect(e.serialize(0)).toBe('{"x":123456789012345678901234567890}');
  });
});
