import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseCsv } from './_csv';
import { joinTables, readTableFile } from './_join';
import csvTools from './csv';
import { withDefaults } from '~/core/runner';
import { Idle, type Output } from '~/core/types';

const A = parseCsv('id,name\n1,Ada\n2,Linus\n3,Grace\n4,Alan');
const B = parseCsv('id,team,name\n1,Engines,A. Lovelace\n3,Compilers,G. Hopper\n3,Navy,G. Hopper\n5,Kernel,L. T.');

describe('join two tables', () => {
  it('left join keeps every row of A, with empty cells where B has no match', () => {
    const r = joinTables(A, B, { keyA: 'id', columnsB: 'team' });
    expect(r.table.columns).toEqual(['id', 'name', 'team']);
    expect(r.table.rows).toEqual([['1', 'Ada', 'Engines'], ['2', 'Linus', ''], ['3', 'Grace', 'Compilers'], ['3', 'Grace', 'Navy'], ['4', 'Alan', '']]);
    expect(r.stats).toMatchObject({ rowsA: 4, rowsB: 4, matchedA: 2, unmatchedA: 2, unmatchedB: 1, duplicateKeysB: 1, rows: 5 });
  });
  it('first match only behaves like VLOOKUP', () => {
    const r = joinTables(A, B, { keyA: 'id', columnsB: 'team', duplicates: 'first' });
    expect(r.table.rows.map((x) => x[2])).toEqual(['Engines', '', 'Compilers', '']);
    expect(r.stats.unmatchedB).toBe(1);
  });
  it('inner, full, right and anti joins', () => {
    expect(joinTables(A, B, { keyA: 'id', kind: 'inner', columnsB: 'team' }).table.rows).toHaveLength(3);
    const full = joinTables(A, B, { keyA: 'id', kind: 'full', columnsB: 'team' });
    expect(full.table.rows.at(-1)).toEqual(['5', '', 'Kernel']);
    expect(joinTables(A, B, { keyA: 'id', kind: 'right', columnsB: 'team' }).table.rows.map((r) => r[0])).toEqual(['1', '3', '3', '5']);
    expect(joinTables(A, B, { keyA: 'id', kind: 'left-anti' }).table).toEqual({ columns: ['id', 'name'], rows: [['2', 'Linus'], ['4', 'Alan']] });
    expect(joinTables(A, B, { keyA: 'id', kind: 'right-anti' }).table.rows).toEqual([['5', 'Kernel', 'L. T.']]);
  });
  it('renames clashing columns, and matches keys ignoring case and spaces when asked', () => {
    expect(joinTables(A, B, { keyA: 'id' }).table.columns).toEqual(['id', 'name', 'team', 'name (B)']);
    const a = parseCsv('email\n Ada@Example.com\n'), b = parseCsv('mail,plan\nada@example.com,pro');
    expect(joinTables(a, b, { keyA: 'email', keyB: 'mail', kind: 'inner' }).table.rows).toEqual([]);
    expect(joinTables(a, b, { keyA: 'email', keyB: 'mail', kind: 'inner', ignoreCase: true }).table.rows).toEqual([[' Ada@Example.com', 'pro']]);
  });
  it('joins on several key columns and explains a bad key', () => {
    const a = parseCsv('y,m,v\n2024,1,a\n2024,2,b'), b = parseCsv('year,month,w\n2024,2,x');
    expect(joinTables(a, b, { keyA: 'y,m', keyB: 'year, month', kind: 'inner' }).table.rows).toEqual([['2024', '2', 'b', 'x']]);
    expect(() => joinTables(a, b, { keyA: 'y,m', keyB: 'year' })).toThrow(/2 key columns/);
    expect(() => joinTables(A, B, { keyA: 'nope' })).toThrow(/no column called "nope"/);
  });
  it('reads an Excel file', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['id', 'team'], [1, 'Engines'], [3, 'Compilers']]), 'Teams');
    const f = new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'teams.xlsx');
    expect(await readTableFile(f)).toEqual({ columns: ['id', 'team'], rows: [['1', 'Engines'], ['3', 'Compilers']] });
    expect(await readTableFile(f, 'teams')).toMatchObject({ columns: ['id', 'team'] });
    await expect(readTableFile(f, 'Nope')).rejects.toThrow(/no sheet called "Nope"/);
  });
  it('the screen mode runs from its sample', async () => {
    const mode = csvTools.modes!.find((m) => m.id === 'csv-join')!;
    const input = Object.fromEntries(mode.inputs!.filter((i) => i.kind === 'code').map((i) => [i.id, (i as { sample: string }).sample]));
    const out = await mode.run({ input, opt: withDefaults(mode), files: {}, api: {} as any, signal: new AbortController().signal }) as Output;
    expect(out.kind).toBe('multi');
    if (out.kind !== 'multi') return;
    const t = out.parts[0].output;
    expect(t).toMatchObject({ kind: 'table', columns: ['id', 'name', 'email', 'team', 'office'] });
    if (t.kind === 'table') expect(t.rows).toHaveLength(4);
  });
  it('the screen mode gives the same result for dropped files as for pasted text, and waits with no input', async () => {
    const mode = csvTools.modes!.find((m) => m.id === 'csv-join')!;
    const sample = (id: string) => (mode.inputs!.find((i) => i.id === id) as { sample: string }).sample;
    const go = (input: Record<string, string>, files: Record<string, File[]>) => mode.run({ input, opt: withDefaults(mode), files, api: {} as any, signal: new AbortController().signal });
    const fromText = await go({ a: sample('a'), b: sample('b') }, {});
    const fromFiles = await go({}, { fileA: [new File([sample('a')], 'a.csv')], fileB: [new File([sample('b')], 'b.csv')] });
    expect(fromFiles).toEqual(fromText);
    const mixed = await go({ b: sample('b') }, { fileA: [new File([sample('a')], 'a.csv')] });
    expect(mixed).toEqual(fromText);
    await expect(Promise.resolve().then(() => go({}, {}))).rejects.toBeInstanceOf(Idle);
    await expect(Promise.resolve().then(() => go({}, { fileA: [new File([sample('a')], 'a.csv')] }))).rejects.toThrow('Add both files');
  });
});
