import { describe, expect, it } from 'vitest';
import { fmtNum, jsonLinesToRecords, pearson, profileColumn, profileTable, quantile } from './_profile';
import { corrColour, profileReportHtml, statRows } from './_profileReport';
import { formatOf, tableFromText } from './_tableFile';

const t = (columns: string[], rows: string[][]) => ({ columns, rows });

describe('data profiler statistics', () => {
  it('interpolates quantiles as pandas does', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(quantile([1, 2, 3, 4], 0.75)).toBe(3.25);
    expect(quantile([7], 0.9)).toBe(7);
    expect(quantile([], 0.5)).toBeNaN();
  });

  it('profiles a number column with the help example', () => {
    const p = profileColumn(t(['salary'], [['52000'], ['61000'], [''], ['75000']]), 0);
    expect(p).toMatchObject({ type: 'integer', count: 3, missing: 1, missingPct: 25, distinct: 3, min: 52000, max: 75000, median: 61000, sum: 188000, zeros: 0, negatives: 0 });
    expect(p.mean).toBeCloseTo(62666.6667, 3);
    expect(p.std).toBeCloseTo(11590.2258, 3); // sample standard deviation, as pandas
    expect(p.p25).toBe(56500);
    expect(p.p75).toBe(68000);
    expect(p.histogram!.counts.reduce((a, b) => a + b, 0)).toBe(3);
  });

  it('counts stray words in a number column as invalid, not as text', () => {
    const rows = Array.from({ length: 40 }, (_, i) => [String(i)]).concat([['n.a.']]);
    const p = profileColumn(t(['x'], rows), 0);
    expect(p.type).toBe('integer');
    expect(p.invalid).toBe(1);
    expect(p.count).toBe(41);
  });

  it('profiles text, dates and booleans', () => {
    const tx = profileColumn(t(['name'], [['ann'], ['bob'], ['ann'], ['christina']]), 0);
    expect(tx).toMatchObject({ type: 'text', distinct: 3, minLength: 3, maxLength: 9, meanLength: 4.5 });
    expect(tx.top[0]).toEqual({ value: 'ann', count: 2 });
    const d = profileColumn(t(['d'], [['2024-01-05'], ['2023-12-31'], ['2024-03-01']]), 0);
    expect(d).toMatchObject({ type: 'date', first: '2023-12-31', last: '2024-03-01' });
    expect(profileColumn(t(['b'], [['true'], ['false'], ['true']]), 0).type).toBe('boolean');
    expect(profileColumn(t(['e'], [[''], ['']]), 0)).toMatchObject({ type: 'empty', missing: 2, count: 0 });
  });

  it('correlates numeric columns pairwise, skipping missing pairs', () => {
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
    expect(pearson([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1);
    expect(pearson([1, null, 3, 4], [1, 9, 3, 4])).toBeCloseTo(1);
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull();
    expect(pearson([1], [1])).toBeNull();
    const p = profileTable(t(['a', 'b', 'name', 'c'], [['1', '10', 'x', '5'], ['2', '20', 'y', '5'], ['3', '31', 'z', '5'], ['1', '10', 'x', '5']]));
    expect(p.correlation.columns).toEqual(['a', 'b', 'c']);
    expect(p.correlation.matrix[0][0]).toBe(1);
    expect(p.correlation.matrix[0][1]).toBeGreaterThan(0.99);
    expect(p.correlation.matrix[1][0]).toBe(p.correlation.matrix[0][1]);
    expect(p.correlation.matrix[2][2]).toBeNull(); // no spread
    expect(p.duplicateRows).toBe(1);
    expect(p.rows).toBe(4);
  });

  it('reports progress and counts missing cells', () => {
    const seen: number[] = [];
    const p = profileTable(t(['a', 'b'], [['1', ''], ['', ''], ['3', 'x']]), {}, (s) => seen.push(s));
    expect(p.missingCells).toBe(3);
    expect(seen[seen.length - 1]).toBe(1);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });

  it('reads JSON Lines and the file formats', () => {
    expect(jsonLinesToRecords('{"a":1}\n\n{"a":2}\n')).toEqual([{ a: 1 }, { a: 2 }]);
    expect(formatOf('x.PARQUET')).toBe('parquet');
    expect(formatOf('x.xlsx')).toBe('excel');
    expect(formatOf('x.jsonl')).toBe('jsonl');
    expect(formatOf('x.tsv')).toBe('tsv');
    expect(formatOf('x.bin')).toBe('unknown');
    const tb = tableFromText('a\tb\n1\t2\n');
    expect(tb.columns).toEqual(['a', 'b']);
    expect(tb.rows).toEqual([['1', '2']]);
    expect(fmtNum(62666.666666)).toMatch(/62,?666\.67/);
  });

  it('writes a self-contained HTML report', () => {
    const p = profileTable(t(['units', 'region'], [['1', 'north'], ['2', 'south'], ['3', 'north'], ['<script>', 'x']]));
    const html = profileReportHtml(p, 'Sales <2024>');
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toContain('Sales &lt;2024&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toMatch(/(src|href)="https?:/);
    expect(html).toContain('units');
    expect(statRows(p.columns[0]).length).toBeGreaterThan(3);
    expect(corrColour(1)).not.toBe(corrColour(-1));
    expect(corrColour(null)).toBeTruthy();
  });
});
