import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { CSV_SAMPLE, parseCsv, type Table } from './_csv';
import { parseCsvAsync } from './_parse';
import {
  applyOp, columnMap, computeView, countMatches, detectTypes, exportTable, filterOps, filterReady, filterTest, findNext, freshName, replaceChanges, sqlValue, toggleSort, toTime, type Op,
} from './_grid';

const fresh = (): Table => { const p = parseCsv(CSV_SAMPLE); return { columns: p.columns, rows: p.rows }; };
const names = (t: Table, order: ArrayLike<number>) => Array.from(order, (i) => t.rows[i][1]);
const snapshot = (t: Table) => JSON.stringify(t);

describe('column types', () => {
  it('detects the type of each column, tolerating a stray value', () => {
    expect(detectTypes(fresh()).map((i) => i.type)).toEqual(['integer', 'text', 'text', 'mixed', 'date', 'text']);
    const many = { columns: ['n', 'd', 'b'], rows: Array.from({ length: 100 }, (_, i) => [i === 7 ? 'N/A' : String(i * 1.5), `${(i % 28) + 1}/03/2024`, i % 2 ? 'yes' : 'no']) };
    const types = detectTypes(many);
    expect(types.map((i) => i.type)).toEqual(['number', 'date', 'boolean']);
    expect(types[1].dayFirst).toBe(true);
  });
  it('reads dates in common forms', () => {
    expect(toTime('2024-03-05')).toBe(Date.UTC(2024, 2, 5));
    expect(toTime('03/05/2024')).toBe(Date.UTC(2024, 2, 5));
    expect(toTime('03/05/2024', true)).toBe(Date.UTC(2024, 4, 3));
    expect(toTime('25/12/2024')).toBe(Date.UTC(2024, 11, 25));
    expect(toTime('5 Mar 2024')).toBe(Date.UTC(2024, 2, 5));
    expect(toTime('2024-03-05T10:30:00Z')).toBe(Date.UTC(2024, 2, 5, 10, 30));
    expect(toTime('hello')).toBeNaN();
    expect(toTime('12345')).toBeNaN();
  });
});

describe('filters and sorting', () => {
  it('offers filters that suit the type', () => {
    expect(filterOps('number').map((o) => o.value)).toContain('between');
    expect(filterOps('date').map((o) => o.value)).toEqual(['on', 'before', 'after', 'between', 'in', 'empty', 'not-empty']);
    expect(filterOps('text').map((o) => o.value)).toContain('regex');
    expect(filterOps('boolean')[0].value).toBe('is-true');
  });
  it('tests cells by type', () => {
    expect(filterTest({ col: 0, op: 'between', value: '10', value2: '20' })('$15.50')).toBe(true);
    expect(filterTest({ col: 0, op: 'between', value: '10', value2: '' })('5')).toBe(false);
    const date = { type: 'date' as const, dayFirst: false };
    expect(filterTest({ col: 0, op: 'after', value: '2019-01-01' }, date)('2019-03-14')).toBe(true);
    expect(filterTest({ col: 0, op: 'on', value: '2019-03-14' }, date)('03/14/2019')).toBe(true);
    expect(filterTest({ col: 0, op: 'between', value: '2018-01-01', value2: '2018-12-31' }, date)('2019-03-14')).toBe(false);
    expect(filterTest({ col: 0, op: 'is-true' })('Yes')).toBe(true);
    expect(filterTest({ col: 0, op: 'in', values: ['a', 'b'] })('b')).toBe(true);
    expect(filterTest({ col: 0, op: 'contains', value: 'ADA' })('Ada Lovelace')).toBe(true);
    expect(filterTest({ col: 0, op: 'contains', value: 'ADA', caseSensitive: true })('Ada Lovelace')).toBe(false);
    expect(() => filterTest({ col: 0, op: 'regex', value: '(' })).toThrow(/not valid/);
    expect(() => filterTest({ col: 0, op: 'before', value: 'soon' }, date)).toThrow(/not a date/);
    expect(filterReady({ col: 0, op: 'contains', value: ' ' })).toBe(false);
    expect(filterReady({ col: 0, op: 'empty' })).toBe(true);
  });
  it('filters by several columns and searches', () => {
    const t = fresh(), infos = detectTypes(t);
    const view = computeView(t, { infos, filters: [{ col: 2, op: 'equals', value: 'engineering' }, { col: 3, op: 'gt', value: '126000' }] });
    expect(names(t, view)).toEqual(['Grace Hopper', 'Grace Hopper']);
    expect(names(t, computeView(t, { query: 'research 2020' }))).toEqual(['Alan Turing']);
    expect(computeView(t, { filters: [{ col: 2, op: 'contains', value: '' }] })).toHaveLength(8);
    expect(names(t, computeView(t, { infos, filters: [{ col: 4, op: 'before', value: '2017-12-31' }] }))).toEqual(['Grace Hopper', 'Margaret Hamilton', 'Grace Hopper']);
  });
  it('sorts by several columns, numbers by value, empty cells last', () => {
    const t = fresh(), infos = detectTypes(t);
    const view = computeView(t, { infos, sort: [{ col: 2, desc: false }, { col: 3, desc: true }] });
    expect(names(t, view)).toEqual(['Grace Hopper', 'Grace Hopper', 'Ada Lovelace', 'Linus Torvalds', 'Tim Berners-Lee', 'Margaret Hamilton', 'Katherine Johnson', 'Alan Turing']);
    const byEmail = computeView(t, { sort: [{ col: 5, desc: true }] });
    expect(names(t, byEmail).at(-1)).toBe('Alan Turing');
    expect(names(t, computeView(t, { infos, sort: [{ col: 4, desc: false }] }))[0]).toBe('Margaret Hamilton');
    const nums = { columns: ['n'], rows: [['10'], ['9'], ['1,200'], [''], ['abc'], ['-3']] };
    expect(Array.from(computeView(nums, { sort: [{ col: 0, desc: false }] }), (i) => nums.rows[i][0])).toEqual(['-3', '9', '10', '1,200', 'abc', '']);
  });
  it('cycles sort keys from a heading click', () => {
    expect(toggleSort([], 2)).toEqual([{ col: 2, desc: false }]);
    expect(toggleSort([{ col: 2, desc: false }], 2)).toEqual([{ col: 2, desc: true }]);
    expect(toggleSort([{ col: 2, desc: true }], 2)).toEqual([]);
    expect(toggleSort([{ col: 2, desc: false }], 3, true)).toEqual([{ col: 2, desc: false }, { col: 3, desc: false }]);
    expect(toggleSort([{ col: 2, desc: false }, { col: 3, desc: true }], 3, true)).toEqual([{ col: 2, desc: false }]);
    expect(toggleSort([{ col: 2, desc: false }, { col: 3, desc: true }], 1)).toEqual([{ col: 1, desc: false }]);
  });
});

describe('edits and undo', () => {
  it('every edit is reversed exactly by the edit it returns', () => {
    const ops: Op[] = [
      { kind: 'cells', changes: [[0, 1, 'Augusta Ada'], [2, 5, 'alan@example.com'], [0, 1, 'Ada']] },
      { kind: 'insert-rows', at: 3, rows: [['9', 'New'], []] },
      { kind: 'delete-rows', indices: [0, 4, 7] },
      { kind: 'insert-col', at: 2, name: 'notes' },
      { kind: 'insert-col', at: 99, name: 'end', values: ['a', 'b'] },
      { kind: 'delete-col', at: 3 },
      { kind: 'move-col', from: 0, to: 4 },
      { kind: 'move-col', from: 5, to: 1 },
      { kind: 'rename-col', at: 1, name: 'full name' },
    ];
    for (const op of ops) {
      const t = fresh(), before = snapshot(t);
      const inverse = applyOp(t, op);
      expect(snapshot(t), op.kind).not.toBe(before);
      const redo = applyOp(t, inverse);
      expect(snapshot(t), op.kind).toBe(before);
      applyOp(t, redo);
      applyOp(t, inverse);
      expect(snapshot(t), `${op.kind} again`).toBe(before);
    }
  });
  it('a chain of edits undoes in reverse order', () => {
    const t = fresh(), before = snapshot(t), stack: Op[] = [];
    stack.push(applyOp(t, { kind: 'delete-col', at: 0 }));
    stack.push(applyOp(t, { kind: 'delete-rows', indices: [1, 6] }));
    stack.push(applyOp(t, { kind: 'cells', changes: replaceChanges(t, t.rows.map((_, i) => i), { query: 'Engineering' }, 'Eng') }));
    stack.push(applyOp(t, { kind: 'insert-rows', at: 0, rows: [['x']] }));
    expect(t.columns).toHaveLength(5);
    expect(t.rows).toHaveLength(7);
    expect(t.rows[0]).toEqual(['x', '', '', '', '']);
    while (stack.length) applyOp(t, stack.pop()!);
    expect(snapshot(t)).toBe(before);
  });
  it('keeps filters on their columns when columns move', () => {
    expect([0, 1, 2, 3].map(columnMap({ kind: 'insert-col', at: 1, name: 'x' }))).toEqual([0, 2, 3, 4]);
    expect([0, 1, 2, 3].map(columnMap({ kind: 'delete-col', at: 1 }))).toEqual([0, -1, 1, 2]);
    expect([0, 1, 2, 3].map(columnMap({ kind: 'move-col', from: 0, to: 2 }))).toEqual([2, 0, 1, 3]);
    expect([0, 1, 2, 3].map(columnMap({ kind: 'move-col', from: 3, to: 1 }))).toEqual([0, 2, 3, 1]);
    const t = fresh(), map = columnMap({ kind: 'move-col', from: 3, to: 1 });
    const want = t.columns.slice();
    applyOp(t, { kind: 'move-col', from: 3, to: 1 });
    want.forEach((name, i) => expect(t.columns[map(i)]).toBe(name));
  });
  it('names new columns without clashes', () => {
    expect(freshName(['a', 'b'])).toBe('Column 3');
    expect(freshName(['a', 'Column 3'])).toBe('Column 4');
    expect(freshName(['name', 'name 2'], 'name')).toBe('name 3');
  });
});

describe('find and replace', () => {
  const all = (t: Table) => t.rows.map((_, i) => i);
  it('counts and walks through matches, wrapping round', () => {
    const t = fresh();
    expect(countMatches(t, all(t), { query: 'engineering' })).toBe(4);
    expect(countMatches(t, all(t), { query: 'engineering', caseSensitive: true })).toBe(0);
    expect(countMatches(t, all(t), { query: '^\\d$', regex: true, cols: [0] })).toBe(8);
    expect(countMatches(t, all(t), { query: '1', wholeCell: true })).toBe(1);
    const first = findNext(t, all(t), { query: 'Research' }, null);
    expect(first).toEqual({ pos: 2, col: 2 });
    expect(findNext(t, all(t), { query: 'Research' }, first)).toEqual({ pos: 3, col: 2 });
    expect(findNext(t, all(t), { query: 'Research' }, { pos: 3, col: 2 })).toEqual({ pos: 2, col: 2 });
    expect(findNext(t, all(t), { query: 'Research' }, first, true)).toEqual({ pos: 3, col: 2 });
    expect(findNext(t, all(t), { query: 'zzz' }, null)).toBeNull();
    expect(() => countMatches(t, all(t), { query: '(', regex: true })).toThrow(/not valid/);
  });
  it('replaces in the shown rows only, with groups in patterns and plain text otherwise', () => {
    const t = fresh();
    const changes = replaceChanges(t, [0, 1], { query: 'Engineering' }, 'R&D $1');
    expect(changes).toEqual([[0, 2, 'R&D $1'], [1, 2, 'R&D $1']]);
    expect(replaceChanges(t, all(t), { query: '^(\\w+) (\\w+)$', regex: true, cols: [1] }, '$2, $1')[0]).toEqual([0, 1, 'Lovelace, Ada']);
    expect(replaceChanges(t, all(t), { query: 'example.com', cols: [5] }, 'example.org')).toHaveLength(7);
    expect(replaceChanges(t, all(t), { query: 'a.c' }, 'x')).toEqual([]);
  });
});

describe('export', () => {
  const t = (): Table => ({ columns: ['id', 'name', 'price', 'ok', 'note'], rows: [['1', "O'Brien", '1,200.50', 'true', ''], ['2', 'Zoë, "Z"', '7', 'false', 'line\nbreak'], ['3', 'x', '3.25', 'yes', '007']] });
  const order = [2, 0, 1];
  it('writes CSV, TSV and JSON for the rows shown, in the order shown', async () => {
    expect(await (await exportTable('csv', t(), order)).text()).toBe('id,name,price,ok,note\n3,x,3.25,yes,007\n1,O\'Brien,"1,200.50",true,\n2,"Zoë, ""Z""",7,false,"line\nbreak"\n');
    expect((await (await exportTable('tsv', t(), [0])).text())).toBe("id\tname\tprice\tok\tnote\n1\tO'Brien\t1,200.50\ttrue\t\n");
    const json = JSON.parse(await (await exportTable('json', t(), order)).text());
    expect(json).toHaveLength(3);
    expect(json[1]).toEqual({ id: 1, name: "O'Brien", price: '1,200.50', ok: true, note: null });
    expect(json[0].note).toBe('007');
    expect(JSON.parse(await (await exportTable('json', t(), [])).text())).toEqual([]);
    expect(parseCsv(await (await exportTable('csv', t(), [0, 1, 2])).text()).rows).toEqual(t().rows);
  });
  it('writes SQL with types, NULLs and escaped text', async () => {
    const tb = t(), infos = detectTypes(tb);
    const sql = await (await exportTable('sql', tb, [0, 1, 2], { infos, tableName: 'orders' })).text();
    expect(sql).toContain('CREATE TABLE "orders" (\n  "id" BIGINT,\n  "name" TEXT,\n  "price" DOUBLE PRECISION,\n  "ok" BOOLEAN,\n  "note" TEXT\n);');
    expect(sql).toContain(`INSERT INTO "orders" ("id", "name", "price", "ok", "note") VALUES\n  (1, 'O''Brien', 1200.5, TRUE, NULL),`);
    expect(sql).toContain("(3, 'x', 3.25, TRUE, '007');");
    expect(sqlValue('N/A', { type: 'number', dayFirst: false })).toBe('NULL');
    const my = await (await exportTable('sql', tb, [0], { infos, tableName: 'my table', dialect: 'mysql' })).text();
    expect(my).toContain('CREATE TABLE `my table`');
    expect(my).toContain('`price` DOUBLE');
    expect(sqlValue('yes', { type: 'boolean', dayFirst: false }, 'sqlserver')).toBe('1');
    expect(sqlValue("it's", undefined, 'sqlserver')).toBe("N'it''s'");
  });
  it('writes an Excel workbook with real numbers', async () => {
    const tb = t();
    const blob = await exportTable('xlsx', tb, [0, 1, 2], { infos: detectTypes(tb), tableName: 'orders' });
    const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array' });
    expect(wb.SheetNames).toEqual(['orders']);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.orders, { header: 1, defval: '' });
    expect(rows[0]).toEqual(['id', 'name', 'price', 'ok', 'note']);
    expect(rows[1]).toEqual([1, "O'Brien", 1200.5, true, '']);
    expect(rows[3]).toEqual([3, 'x', 3.25, 'yes', '007']);
  });
});

describe('background parsing', () => {
  it('gives the same result as the in-page parser when no worker is available', async () => {
    expect(await parseCsvAsync(CSV_SAMPLE)).toEqual(parseCsv(CSV_SAMPLE));
    const file = new File(['a;b\n1;2\n'], 'x.csv');
    expect(await parseCsvAsync(file, { header: false })).toMatchObject({ delimiter: ';', rows: [['a', 'b'], ['1', '2']] });
  });
});
