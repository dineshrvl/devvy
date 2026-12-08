import { describe, expect, it } from 'vitest';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import * as engine from '@/data/tableCompare';
import dataScreens from './data';
import { cellType } from '~/tools/data/_csv';

// The engine is plain JavaScript: its inferred types are narrower than what it accepts.
const { pastedTableFile, changesCsv, compareRows, compareSchemas, dateToText, detectDelimiter, detectKeyColumns, inferSchema, makeTable, readTables, rowsCsv, schemaCsv, tablesFromJson, valueType } = engine as any;

const libs = { Papa, XLSX };
const LEFT = 'id,name,email,plan,seats,renewal,zip\n1,Acme,ops@acme.test,team,25,2025-06-01,01234\n2,Globex,it@globex.test,pro,5,2025-04-15,90210\n3,Initech,admin@initech.test,free,1,,10001\n4,Umbrella,sec@umbrella.test,team,40,2025-09-30,30301\n';
const RIGHT = 'id;name;email;plan;seats;renewal;region\n1;Acme;ops@acme.test;team;30;2025-06-01;EU\n2;Globex;IT@globex.test;pro;5.0;2025-04-15;US\n4;Umbrella;sec@umbrella.test;enterprise;40;2025-09-30;EU\n5;Hooli;hello@hooli.test;pro;12;2025-12-01;US\n';
const load = async (text: string, name: string) => (await readTables(new File([text], name), libs))[0];

describe('reading tables', () => {
  it('detects the delimiter and reads CSV with a header', async () => {
    expect(detectDelimiter(RIGHT)).toBe(';');
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t');
    expect(detectDelimiter('a,b\n"x;y;z",2')).toBe(',');
    const t = await load(RIGHT, 'right.csv');
    expect(t.columns).toEqual(['id', 'name', 'email', 'plan', 'seats', 'renewal', 'region']);
    expect(t.rows).toHaveLength(4);
    expect(t.rows[0].id).toBe('1');
  });
  it('reads every sheet of a workbook, with dates as text', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, (() => { const ws = XLSX.utils.aoa_to_sheet([['id', 'when', 'at'], [1, 45418, 45418.5], [2, null, null]]); ws.B2.z = 'yyyy-mm-dd'; ws.C2.z = 'yyyy-mm-dd hh:mm'; return ws; })(), 'One');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b']]), 'Empty');
    const tables = await readTables(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'book.xlsx'), libs);
    expect(tables.map((t: any) => t.name)).toEqual(['One', 'Empty']);
    expect(tables[0].rows[0]).toEqual({ id: 1, when: '2024-05-06', at: '2024-05-06T12:00:00' });
    expect(tables[0].rows[1].when).toBeNull();
    expect(tables[1].columns).toEqual(['a', 'b']);
  });
  it('reads JSON arrays, objects of arrays and JSON Lines', async () => {
    expect(tablesFromJson([{ a: 1 }, { b: 2 }])[0].columns).toEqual(['a', 'b']);
    expect(tablesFromJson({ users: [{ id: 1 }], orders: [{ id: 2 }], n: 1 }).map((t: any) => t.name)).toEqual(['users', 'orders']);
    expect((await load('{"a":1}\n{"a":2}\n', 'x.ndjson')).rows).toHaveLength(2);
    await expect(readTables(new File(['{'], 'bad.json'), libs)).rejects.toThrow(/not valid JSON/);
  });
});

describe('schema', () => {
  it('infers column types', () => {
    expect(['1', '-2', '1.5', 'true', '2024-01-02', '2024-01-02T03:04:05Z', '01234', 'x', '', 7, 7.5, false].map(valueType))
      .toEqual(['integer', 'integer', 'number', 'boolean', 'date', 'datetime', 'text', 'text', 'empty', 'integer', 'number', 'boolean']);
    expect(dateToText({ y: 2024, m: 1, d: 2, H: 3, M: 4, S: 5 })).toBe('2024-01-02T03:04:05');
  });
  it('types text the same way as the CSV tools', () => {
    const samples = ['007', '-012', '0', '0.5', '12', '1,234', '$1,234.50', 'yes', 'No', 'TRUE', '2024-01-02', '2024-1-2', '31/01/2024', 'Jan 31, 2024', '2024-01-02T03:04', 'x'];
    const csv = samples.map(cellType);
    expect(csv).toEqual(['text', 'text', 'integer', 'number', 'integer', 'integer', 'number', 'boolean', 'boolean', 'boolean', 'date', 'date', 'date', 'date', 'date', 'text']);
    // Data Compare keeps date and time apart; everything else is the same.
    expect(samples.map(valueType).map((t: any) => (t === 'datetime' ? 'date' : t))).toEqual(csv);
    expect(valueType('2024-01-02T03:04')).toBe('datetime');
  });
  it('compares two schemas', async () => {
    const l = inferSchema(await load(LEFT, 'l.csv')), r = inferSchema(await load(RIGHT, 'r.csv'));
    expect(l.find((c: any) => c.name === 'zip')).toMatchObject({ type: 'text', unique: true });
    expect(l.find((c: any) => c.name === 'renewal')).toMatchObject({ type: 'date', nullable: true, nulls: 1 });
    expect(r.find((c: any) => c.name === 'seats')!.type).toBe('number');
    const d = compareSchemas(l, r);
    expect(d.summary).toEqual({ same: 4, differs: 1, typeDiffers: 1, onlyLeft: 1, onlyRight: 1 });
    expect(d.rows.find((x: any) => x.column === 'seats')).toMatchObject({ status: 'type-differs', notes: ['Type: integer vs number'] });
    expect(d.rows.find((x: any) => x.column === 'zip')!.status).toBe('only-left');
    expect(d.rows.find((x: any) => x.column === 'region')!.status).toBe('only-right');
    expect(compareSchemas([{ ...l[0], name: 'ID' }], [r[0]], { ignoreColumnCase: true }).rows[0].status).toBe('differs');
    expect(schemaCsv(d).split('\r\n')).toHaveLength(9);
  });
});

describe('rows', () => {
  it('pairs rows by a detected key and lists changed cells', async () => {
    const l = await load(LEFT, 'l.csv'), r = await load(RIGHT, 'r.csv');
    const keys = detectKeyColumns(l, r, inferSchema(l), inferSchema(r));
    expect(keys).toEqual(['id']);
    const d = compareRows(l, r, { keys });
    expect(d.mode).toBe('key');
    expect(d.same).toBe(0);
    expect(d.changed.map((c: any) => [c.key[0], c.cells.map((x: any) => x.column)])).toEqual([['1', ['seats']], ['2', ['email']], ['4', ['plan']]]);
    expect(d.onlyLeft.map((x: any) => x.id)).toEqual(['3']);
    expect(d.onlyRight.map((x: any) => x.id)).toEqual(['5']);
    expect(d.byColumn).toEqual({ seats: 1, email: 1, plan: 1 });
    // 5 equals 5.0; with case ignored the email matches too
    expect(compareRows(l, r, { keys, ignoreCase: true }).same).toBe(1);
    expect(compareRows(l, r, { keys, ignoreCase: true, tolerance: 5, ignoreColumns: ['plan'] }).same).toBe(3);
    expect(changesCsv(d).split('\r\n')).toEqual(['id,column,left,right', '1,seats,25,30', '2,email,it@globex.test,IT@globex.test', '4,plan,team,enterprise']);
    expect(rowsCsv(l.columns, d.onlyLeft)).toBe('id,name,email,plan,seats,renewal,zip\r\n3,Initech,admin@initech.test,free,1,,10001');
  });
  it('falls back to whole-row matching without a key, and reports duplicate and missing keys', () => {
    const a = makeTable('a', [{ x: 1, y: 'p' }, { x: 1, y: 'p' }, { x: 2, y: 'q' }]), b = makeTable('b', [{ x: '1', y: 'p' }, { x: 3, y: 'r' }]);
    expect(detectKeyColumns(a, b, inferSchema(a), inferSchema(b))).toEqual([]);
    const d = compareRows(a, b, {});
    expect(d).toMatchObject({ mode: 'row', same: 1 });
    expect(d.onlyLeft).toHaveLength(2); expect(d.onlyRight).toHaveLength(1);
    expect(compareRows(a, b, { keys: ['x'] }).duplicateKeys).toEqual({ left: 1, right: 0 });
    expect(compareRows(a, b, { keys: ['nope'] }).missingKeys).toEqual(['nope']);
  });
  it('compares 100,000 rows quickly', () => {
    const make = (shift: number) => makeTable('t', Array.from({ length: 100_000 }, (_, i) => ({ id: i, a: `v${i}`, b: i % 10 + (i === 500 ? shift : 0) })));
    const t = Date.now();
    const d = compareRows(make(0), make(1), { keys: ['id'] });
    expect(d.cellChanges).toBe(1);
    expect(Date.now() - t).toBeLessThan(5000);
  }, 20_000);
});

describe('pasted tables', () => {
  it('reads cells copied from a spreadsheet, CSV text and JSON', async () => {
    const tsv = pastedTableFile('id\tname\n1\tAcme\n2\tGlobex\n', 'left');
    expect(tsv.name).toBe('pasted-left.tsv');
    const [t] = await readTables(tsv, libs);
    expect(t.columns).toEqual(['id', 'name']);
    expect(t.rows).toHaveLength(2);
    const csv = pastedTableFile('\uFEFFid;name\n1;Acme\n', 'right');
    expect(csv.name).toBe('pasted-right.csv');
    expect((await readTables(csv, libs))[0].columns).toEqual(['id', 'name']);
    const json = pastedTableFile('  [{"id":1,"name":"Acme"}]', 'left');
    expect(json.name).toBe('pasted-left.json');
    expect((await readTables(json, libs))[0].rows[0]).toMatchObject({ id: 1, name: 'Acme' });
  });
  it('has nothing to read from empty text', () => {
    expect(pastedTableFile('', 'left')).toBeNull();
    expect(pastedTableFile('  \n ', 'left')).toBeNull();
    expect(pastedTableFile(undefined, 'left')).toBeNull();
  });
});

describe('Data Compare says what it compares', () => {
  const screen = dataScreens.find((t) => t.id === 'data-compare')!;
  it('does not advertise database comparison', () => {
    expect(screen.keywords!.join(' ')).not.toMatch(/database/i);
    expect(screen.description).toMatch(/files and pasted tables only; it does not connect to databases/);
    expect(screen.help!.summary).toMatch(/does not connect to a database/);
    const notes = screen.help!.notes!.join('\n');
    expect(notes).toMatch(/What is compared: two files, two pasted tables, or one of each/);
    expect(notes).not.toMatch(/Databases tab/);
  });
});
