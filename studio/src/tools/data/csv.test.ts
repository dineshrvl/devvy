import { describe, expect, it } from 'vitest';
import {
  cellType, columnIndex, columnList, columnStats, compareCells, CSV_SAMPLE, jsonToTable, matchCell, missingSet, parseCsv, searchRows, sortRows, tableToJson, toCsv, toNumber, typedValue,
} from './_csv';
import { alignedText, cleanCsv, emptyLineNumbers, findDuplicates, mergeColumns, splitColumn, validateCsv } from './_csvRun';
import { buildChartOption, categorySeries, CHART_SAMPLE, chartData, guessColumns, histogram } from './_chart';

const sample = parseCsv(CSV_SAMPLE);

describe('csv parsing and writing', () => {
  it('reads headers, quoted values and other separators', () => {
    expect(sample.columns).toEqual(['id', 'name', 'department', 'salary', 'start_date', 'email']);
    expect(sample.rows).toHaveLength(8);
    expect(sample.delimiter).toBe(',');
    const q = parseCsv('a;b\n"x;1";"say ""hi"""\n"multi\nline";2\n');
    expect(q.delimiter).toBe(';');
    expect(q.rows).toEqual([['x;1', 'say "hi"'], ['multi\nline', '2']]);
    expect(parseCsv('1,2\n3,4', { header: false })).toMatchObject({ columns: ['Column 1', 'Column 2'], rows: [['1', '2'], ['3', '4']] });
    expect(parseCsv('\uFEFFa\tb\n1\t2').columns).toEqual(['a', 'b']);
    expect(parseCsv('')).toMatchObject({ columns: [], rows: [] });
  });
  it('pads uneven rows and reports them', () => {
    const p = parseCsv('a,b,c\n1,2\n1,2,3,4\n');
    expect(p.rows).toEqual([['1', '2', '', ''], ['1', '2', '3', '4']]);
    expect(p.columns).toEqual(['a', 'b', 'c', 'Column 4']);
    expect(p.ragged).toEqual([{ row: 2, fields: 2 }, { row: 3, fields: 4 }]);
  });
  it('writes CSV with quoting where needed', () => {
    expect(toCsv({ columns: ['a', 'b'], rows: [['x,1', 'say "hi"'], ['', 'ok']] })).toBe('a,b\n"x,1","say ""hi"""\n,ok');
    expect(toCsv({ columns: ['a', 'b'], rows: [['1', '2']] }, { delimiter: 'tab', quotes: true })).toBe('"a"\t"b"\n"1"\t"2"');
    expect(toCsv({ columns: ['a'], rows: [['1']] }, { header: false })).toBe('1');
  });
  it('finds columns by name or number', () => {
    expect(columnIndex(sample, 'Salary')).toBe(3);
    expect(columnIndex(sample, '2')).toBe(1);
    expect(columnList(sample, 'name, email')).toEqual([1, 5]);
    expect(() => columnIndex(sample, 'wage')).toThrow(/no column called "wage".*id, name/);
  });
});

describe('csv values', () => {
  it('reads numbers in common formats', () => {
    expect(toNumber('1,234.5')).toBe(1234.5);
    expect(toNumber('$99')).toBe(99);
    expect(toNumber('(12)')).toBe(-12);
    expect(toNumber('45%')).toBe(45);
    expect(toNumber('1e3')).toBe(1000);
    expect(toNumber('12 apples')).toBeNaN();
    expect(toNumber('')).toBeNaN();
  });
  it('detects cell types', () => {
    expect(['12', '1.5', 'yes', '2024-01-31', '31/01/2024', 'hello'].map(cellType)).toEqual(['integer', 'number', 'boolean', 'date', 'date', 'text']);
  });
  it('profiles a column', () => {
    const salary = columnStats(sample, 3);
    expect(salary).toMatchObject({ type: 'integer', count: 7, missing: 1, unique: 6, min: '99000', max: '131500', median: 122750 });
    expect(salary.mean).toBeCloseTo(118850, 5);
    expect(columnStats(sample, 2)).toMatchObject({ type: 'text', unique: 3, top: [['Engineering', 4], ['Operations', 2], ['Research', 2]], mean: null });
    expect(columnStats(sample, 4).type).toBe('date');
    expect(columnStats(sample, 5)).toMatchObject({ missing: 1, type: 'text' });
    expect(columnStats(sample, 3, missingSet('')).type).toBe('mixed');
    expect(columnStats({ columns: ['x'], rows: [[''], ['']] }, 0)).toMatchObject({ type: 'empty', count: 0 });
  });
  it('sorts numbers by value and keeps empty cells last', () => {
    const rows = [['10'], ['9'], [''], ['100'], ['abc']];
    expect(sortRows(rows, 0).map((r) => r[0])).toEqual(['9', '10', '100', 'abc', '']);
    expect(sortRows(rows, 0, true).map((r) => r[0])).toEqual(['100', '10', '9', 'abc', '']);
  });
  it('puts text after the numbers in both directions in a mostly numeric column', () => {
    const rows = [['125000'], ['N/A'], [''], ['131,500'], ['tbc'], ['$99000'], ['118000']];
    expect(sortRows(rows, 0, true).map((r) => r[0])).toEqual(['131,500', '125000', '118000', '$99000', 'tbc', 'N/A', '']);
    expect(sortRows(rows, 0).map((r) => r[0])).toEqual(['$99000', '118000', '125000', '131,500', 'N/A', 'tbc', '']);
    // A mostly text column keeps plain two-way ordering.
    const names = [['b'], ['7'], ['a'], ['c']];
    expect(sortRows(names, 0).map((r) => r[0])).toEqual(['7', 'a', 'b', 'c']);
    expect(sortRows(names, 0, true).map((r) => r[0])).toEqual(['c', 'b', 'a', '7']);
    expect(compareCells('file2', 'file10')).toBeLessThan(0);
  });
  it('filters cells', () => {
    expect(matchCell('Engineering', 'contains', 'engine')).toBe(true);
    expect(matchCell('Engineering', 'contains', 'engine', true)).toBe(false);
    expect(matchCell('1,000', 'equals', '1000')).toBe(true);
    expect(matchCell('125000', 'gt', '99,000')).toBe(true);
    expect(matchCell('', 'lt', '5')).toBe(false);
    expect(matchCell('N/A', 'gte', '5')).toBe(false);
    expect(matchCell(' ', 'empty', '')).toBe(true);
    expect(matchCell('ab12', 'regex', '^[a-z]+\\d+$')).toBe(true);
    expect(() => matchCell('x', 'regex', '(')).toThrow(/not valid/);
    expect(searchRows(sample.rows, 'research 2020')).toHaveLength(1);
    expect(searchRows(sample.rows, '')).toHaveLength(8);
  });
});

describe('csv and json', () => {
  it('converts to JSON in each shape', () => {
    const t = { columns: ['id', 'ok', 'zip', 'note'], rows: [['1', 'true', '007', ''], ['2.5', 'FALSE', 'N1', 'x']] };
    expect(JSON.parse(tableToJson(t))).toEqual([{ id: 1, ok: true, zip: '007', note: null }, { id: 2.5, ok: false, zip: 'N1', note: 'x' }]);
    expect(JSON.parse(tableToJson(t, { typed: false }))[0]).toEqual({ id: '1', ok: 'true', zip: '007', note: '' });
    expect(JSON.parse(tableToJson(t, { shape: 'arrays' }))[0]).toEqual(['id', 'ok', 'zip', 'note']);
    expect(JSON.parse(tableToJson(t, { shape: 'columns' })).id).toEqual([1, 2.5]);
    expect(tableToJson(t, { indent: 0 })).not.toContain('\n');
    expect(typedValue('12345678901234567890')).toBe('12345678901234567890');
  });
  it('converts JSON to a table and flattens nested objects', () => {
    const t = jsonToTable([{ id: 1, a: { b: 'x', c: { d: 2 } }, tags: ['p', 'q'] }, { id: 2, extra: null, list: [{ k: 1 }] }]);
    expect(t.columns).toEqual(['id', 'a.b', 'a.c.d', 'tags', 'extra', 'list']);
    expect(t.rows).toEqual([['1', 'x', '2', 'p; q', '', ''], ['2', '', '', '', '', '[{"k":1}]']]);
    expect(jsonToTable({ total: 2, items: [{ a: 1 }, { a: 2 }] })).toEqual({ columns: ['a'], rows: [['1'], ['2']] });
    expect(jsonToTable({ a: 1, b: 'x' })).toEqual({ columns: ['a', 'b'], rows: [['1', 'x']] });
    expect(jsonToTable([['h1', 'h2'], [1, null]])).toEqual({ columns: ['h1', 'h2'], rows: [['1', '']] });
    expect(jsonToTable([{ a: { b: 1 } }], { flatten: false })).toEqual({ columns: ['a'], rows: [['{"b":1}']] });
    expect(() => jsonToTable('text')).toThrow(/list of objects/);
  });
});

describe('csv modes', () => {
  it('validates files', () => {
    expect(validateCsv(CSV_SAMPLE).problems).toEqual([]);
    const bad = validateCsv('a,b,a,\n1,2,3,4\n\n1,2\n x ,2,3,4\n"open,2,3,4\n').problems.map((p) => `${p.row}: ${p.problem}`);
    expect(bad).toEqual(expect.arrayContaining([
      '1: Column 4 has no name', '1: Column name "a" is used twice (columns 1 and 3)', '3: Empty line', '4: Has 2 fields, expected 4', '5: "a" has spaces around the value']));
    expect(bad.some((p) => /quot/i.test(p))).toBe(true);
    // A row wider than the header: the expected count is the header's width and the row's real width is stated.
    const wide = validateCsv('a,b,c,d\n1,2,3,4,5\n1,2,3\n1,2,3,4\n').problems.map((p) => `${p.row}: ${p.problem}`);
    expect(wide).toEqual(expect.arrayContaining(['2: Has 5 fields, expected 4', '3: Has 3 fields, expected 4']));
    expect(wide.some((p) => /^4:/.test(p))).toBe(false);
  });
  it('cleans tables', () => {
    const r = cleanCsv({ columns: ['First Name', ' empty ', 'totalSales'], rows: [['  Ada   L. ', '', '1'], ['', '', ''], ['Ada L.', '', '1']] },
      { trim: true, collapse: true, emptyRows: true, emptyColumns: true, duplicates: true, headers: 'snake' });
    expect(r.table).toEqual({ columns: ['first_name', 'total_sales'], rows: [['Ada L.', '1']] });
    expect(r.removed).toEqual({ 'Empty rows': 1, 'Empty columns': 1, 'Duplicate rows': 1 });
  });
  it('finds duplicates by whole row or chosen columns', () => {
    expect(findDuplicates(sample, [])).toMatchObject({ groups: 1 });
    expect(findDuplicates(sample, []).duplicates).toHaveLength(1);
    expect(findDuplicates(sample, [2]).unique.map((r) => r[2])).toEqual(['Engineering', 'Research', 'Operations']);
    expect(findDuplicates({ columns: ['a'], rows: [['x'], ['X ']] }, [], true).duplicates).toHaveLength(1);
    expect(findDuplicates({ columns: ['a'], rows: [['x'], ['X']] }, []).duplicates).toHaveLength(0);
  });
  it('merges and splits columns', () => {
    const t = { columns: ['first', 'last', 'age'], rows: [['Ada', 'Lovelace', '36'], ['Cher', '', '70']] };
    expect(mergeColumns(t, [0, 1], ' ', 'name')).toEqual({ columns: ['name', 'age'], rows: [['Ada Lovelace', '36'], ['Cher', '70']] });
    expect(mergeColumns(t, [1, 0], ', ', '', true).columns).toEqual(['last_first', 'first', 'last', 'age']);
    expect(() => mergeColumns(t, [0], ' ', 'x')).toThrow(/at least two/);
    const n = { columns: ['name', 'x'], rows: [['Ada King Lovelace', '1'], ['Cher', '2'], ['', '3']] };
    expect(splitColumn(n, 0, ' ', { names: ['first', 'rest'], max: 2 })).toEqual({ columns: ['first', 'rest', 'x'], rows: [['Ada', 'King Lovelace', '1'], ['Cher', '', '2'], ['', '', '3']] });
    expect(splitColumn(n, 0, ' ', { keep: true }).columns).toEqual(['name', 'name_1', 'name_2', 'name_3', 'x']);
    expect(splitColumn({ columns: ['v'], rows: [['a1b22c']] }, 0, /\d+/u).rows).toEqual([['a', 'b', 'c']]);
  });
  it('lines up columns as text', () => {
    expect(alignedText({ columns: ['a', 'long'], rows: [['xyz', '1']] })).toBe('a   | long\n----+-----\nxyz | 1');
  });
});

describe('csv chart', () => {
  const t = parseCsv(CHART_SAMPLE);
  it('picks sensible columns', () => {
    expect(guessColumns(t)).toEqual({ x: 0, ys: [1] });
    expect(guessColumns(sample)).toEqual({ x: 1, ys: [3] });
  });
  it('builds series, with grouping and sorting', () => {
    const plain = categorySeries(t, { x: 0, ys: [1, 2] });
    expect(plain.categories.slice(0, 2)).toEqual(['Jan', 'Feb']);
    expect(plain.series.map((s) => [s.name, s.data[0]])).toEqual([['revenue', 42000], ['costs', 31000]]);
    const g = categorySeries(sample, { x: 2, ys: [3], aggregate: 'mean', sort: 'value-desc' });
    expect(g.categories).toEqual(['Engineering', 'Research', 'Operations']);
    expect(g.series[0].name).toBe('Average of salary');
    expect(g.series[0].data[0]).toBeCloseTo(129333.33, 1);
    expect(categorySeries(sample, { x: 2, ys: [3], aggregate: 'count' }).series[0].data).toEqual([4, 2, 2]);
    expect(categorySeries(sample, { x: 2, ys: [5], aggregate: 'count' }).series[0].data).toEqual([4, 1, 2]);
    expect(categorySeries(sample, { x: 1, ys: [3] }).series[0].data[4]).toBeNull();
    expect(categorySeries(t, { x: 0, ys: [1], sort: 'value', limit: 2 }).categories).toEqual(['Jan', 'Feb']);
  });
  it('builds options for every chart type', () => {
    const bar = buildChartOption(t, { type: 'bar', x: 0, ys: [1, 2], stacked: true });
    expect(bar.xAxis.type).toBe('category');
    expect(bar.series).toHaveLength(2);
    expect(bar.series[0]).toMatchObject({ type: 'bar', stack: 'total' });
    expect(buildChartOption(t, { type: 'bar', x: 0, ys: [1], horizontal: true }).yAxis.type).toBe('category');
    expect(buildChartOption(t, { type: 'area', x: 0, ys: [1] }).series[0]).toMatchObject({ type: 'line', areaStyle: { opacity: 0.22 } });
    const scatter = buildChartOption(t, { type: 'scatter', x: 1, ys: [3] });
    expect(scatter.xAxis.type).toBe('value');
    expect(scatter.series[0].data[0]).toEqual([42000, 310]);
    const pie = buildChartOption(sample, { type: 'pie', x: 2, ys: [3] });
    expect(pie.series[0].data).toEqual([{ name: 'Engineering', value: 388000 }, { name: 'Research', value: 240750 }, { name: 'Operations', value: 203200 }]);
    expect(buildChartOption(t, { type: 'line', x: 0, ys: [1], title: 'Revenue', dark: true }).title.text).toBe('Revenue');
  });
  it('groups a scatter chart into the eight most common values and Other', () => {
    // Twelve groups: g0 has 12 rows, g1 11, and so on down to g11 with 1.
    const rows: string[][] = [];
    for (let g = 0; g < 12; g++) for (let k = 0; k < 12 - g; k++) rows.push([`g${g}`, String(k), String(g * 10 + k)]);
    const sc = buildChartOption({ columns: ['group', 'x', 'y'], rows }, { type: 'scatter', x: 1, ys: [2], group: 0 });
    expect(sc.series.map((x: any) => x.name)).toEqual(['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'Other']);
    // Other holds every point of the four smallest groups: 4 + 3 + 2 + 1.
    expect(sc.series[8].data).toHaveLength(10);
    expect(sc.series.reduce((n: number, x: any) => n + x.data.length, 0)).toBe(rows.length);
  });
  it('splits one column into a series per value of another', () => {
    const g = categorySeries(sample, { x: 2, ys: [3], group: 1, aggregate: 'sum' });
    expect(g.categories).toEqual(['Engineering', 'Research', 'Operations']);
    expect(g.series.find((s) => s.name === 'Grace Hopper')!.data).toEqual([263000, null, null]);
    expect(g.series.length).toBe(7);
    const rows = categorySeries(sample, { x: 2, ys: [], group: 1 });
    expect(rows.series.find((s) => s.name === 'Grace Hopper')!.data).toEqual([2, null, null]);
  });
  it('counts rows when no value column is chosen, and offers median and distinct', () => {
    expect(categorySeries(sample, { x: 2, ys: [] })).toEqual({ categories: ['Engineering', 'Research', 'Operations'], series: [{ name: 'Count of rows', data: [4, 2, 2] }] });
    expect(categorySeries(sample, { x: 2, ys: [3], aggregate: 'median' }).series[0]).toEqual({ name: 'Median of salary', data: [131500, 120375, 101600] });
    expect(categorySeries(sample, { x: 2, ys: [1], aggregate: 'distinct' }).series[0].data).toEqual([3, 2, 2]);
  });
  it('bins values for a histogram with tidy edges', () => {
    const h = histogram([1, 2, 2, 3, 3, 3, 4, 9, 10], 5);
    expect(h.edges[0]).toBe(0);
    expect(h.counts.reduce((a, b) => a + b, 0)).toBe(9);
    expect(h.labels[0]).toBe('0 to 2');
    expect(histogram([5, 5, 5]).counts).toEqual([3]);
    expect(histogram([]).counts).toEqual([]);
    const opt = buildChartOption(sample, { type: 'histogram', x: 0, ys: [3] });
    expect(opt.series[0].type).toBe('bar');
    expect(opt.series[0].data.reduce((a: number, b: number) => a + b, 0)).toBe(7);
  });
  it('supports a second axis, shares of 100% and value labels', () => {
    const dual = buildChartOption(t, { type: 'bar', x: 0, ys: [1, 3], secondary: [3] });
    expect(dual.yAxis).toHaveLength(2);
    expect(dual.series[1]).toMatchObject({ type: 'line', yAxisIndex: 1 });
    expect(dual.series[0].yAxisIndex).toBeUndefined();
    expect(Array.isArray(buildChartOption(t, { type: 'bar', x: 0, ys: [1], secondary: [1] }).yAxis)).toBe(false);
    const pct = buildChartOption(t, { type: 'bar', x: 0, ys: [1, 2], stacked: true, percent: true });
    expect(pct.yAxis.max).toBe(100);
    expect(pct.series[0].data[0] + pct.series[1].data[0]).toBeCloseTo(100, 1);
    expect(buildChartOption(t, { type: 'line', x: 0, ys: [1], labels: true, logScale: true })).toMatchObject({ yAxis: { type: 'log' }, series: [{ label: { show: true } }] });
  });
  it('gives the numbers behind the chart', () => {
    expect(chartData(sample, { type: 'bar', x: 2, ys: [3], aggregate: 'count' })).toEqual({ columns: ['department', 'Count of salary'], rows: [['Engineering', 4], ['Research', 2], ['Operations', 2]] });
    expect(chartData(sample, { type: 'pie', x: 2, ys: [] }).rows[0]).toEqual(['Engineering', 4]);
  });
});

describe('validator helpers', () => {
  it('finds empty lines without splitting the text', () => {
    expect(emptyLineNumbers('a,b\n\n1,2\r\n  \r\n3,4\n\n\n')).toEqual([2, 4]);
    expect(emptyLineNumbers('\na\n')).toEqual([]);
    expect(emptyLineNumbers('')).toEqual([]);
  });
});
