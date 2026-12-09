import { describe, expect, it } from 'vitest';
import { findEntry } from '~/core/registry';
import { runMode } from '~/core/runner';
import { parseCsv } from './_csv';
import { anonymise, fakeValue, parseDate, parseMethod, parseRules, rulesText, sha256Hex, shiftDate, suggestRules } from './_anonymise';

const CSV = `id,name,email,phone,dob,age,zip,postcode,admitted,discharged,salary,cases,notes
P1,Ada Lovelace,ada@example.com,+44 20 7946 0958,1985-12-10,39,02139,SW1A 1AA,2024-03-01,2024-03-05,125400,3,first
P2,Grace Hopper,grace@example.com,+1 415 555 0132,1956-12-09,68,03601,M1 1AE,01/03/2024,09/03/2024,131500,12,
P1,Ada Lovelace,ADA@example.com,+44 20 7946 0958,1985-12-10,39,02139,SW1A 1AA,2024-04-11,2024-04-12,125400,1,again
P3,Alan Turing,alan@example.com,+44 161 496 0000,1972-06-23,93,10115-1234,EH1 1YZ,2024-03-04 09:30,2024-03-06 17:00,118000,0,`;
const table = () => { const p = parseCsv(CSV, { header: true }); return { columns: p.columns, rows: p.rows }; };
const col = (t: { columns: string[]; rows: string[][] }, name: string) => t.rows.map((r) => r[t.columns.indexOf(name)]);

describe('rules', () => {
  it('reads "column: method" lines and writes them back', () => {
    const rules = parseRules('# note\nname: pseudonym\nPhone number: mask 0 4\nage: band 10 90\n3: hash');
    expect(rules.map((r) => r.column)).toEqual(['name', 'Phone number', 'age', '3']);
    expect(rulesText(rules)).toBe('name: pseudonym\nPhone number: mask 0 4\nage: band 10 90\n3: hash');
    expect(parseMethod('fake')).toEqual({ kind: 'pseudonym' });
    expect(() => parseRules('name')).toThrow(/needs a column and a method/);
    expect(() => parseRules('name: scramble')).toThrow(/not a method/);
    expect(() => parseRules('age: band x')).toThrow(/must be a number/);
  });
  it('suggests a method from each column name', () => {
    const s = Object.fromEntries(suggestRules(table()).map((r) => [r.column, rulesText([r]).split(': ')[1]]));
    expect(s).toEqual({ id: 'pseudonym', name: 'pseudonym', email: 'pseudonym', phone: 'mask 0 2', dob: 'year', age: 'band 10 90', zip: 'zip3', postcode: 'prefix 3',
      admitted: 'shift', discharged: 'shift', salary: 'round 1000', cases: 'suppress 5', notes: 'keep' });
  });
});

describe('dates', () => {
  it('shifts dates and keeps their layout', () => {
    expect(shiftDate(parseDate('2024-03-01')!, 30)).toBe('2024-03-31');
    expect(shiftDate(parseDate('2024-03-01T10:00:00Z')!, -1)).toBe('2024-02-29T10:00:00Z');
    expect(shiftDate(parseDate('01/03/2024', 'dmy')!, 1)).toBe('02/03/2024');
    expect(shiftDate(parseDate('12/31/2024', 'mdy')!, 1)).toBe('01/01/2025');
    expect(shiftDate(parseDate('1.3.2024', 'dmy')!, 31)).toBe('1.4.2024');
    expect(parseDate('2024-02-30')).toBeNull();
    expect(parseDate('soon')).toBeNull();
  });
});

describe('anonymise', () => {
  const opts = { salt: 'pepper' };
  it('hashes with the salt: repeatable with the same salt, different with another', async () => {
    const a = await anonymise(table(), parseRules('email: hash'), opts);
    const b = await anonymise(table(), parseRules('email: hash'), opts);
    const c = await anonymise(table(), parseRules('email: hash'), { salt: 'other' });
    expect(col(a, 'email')).toEqual(col(b, 'email'));
    expect(col(a, 'email')[0]).toBe((await sha256Hex('pepperada@example.com')).slice(0, 16));
    expect(col(a, 'email')[0]).not.toBe(col(c, 'email')[0]);
    expect(col(a, 'email')[0]).not.toBe(col(a, 'email')[2]); // ADA@ is a different string
  });
  it('gives the same pseudonym to the same value, ignoring case', async () => {
    const r = await anonymise(table(), parseRules('name: pseudonym\nemail: pseudonym\nid: pseudonym'), opts);
    expect(col(r, 'name')).toEqual(['Alex Adeyemi', 'Amara Adeyemi', 'Alex Adeyemi', 'Arjun Adeyemi']);
    expect(col(r, 'email')).toEqual(['person1@example.com', 'person2@example.com', 'person1@example.com', 'person3@example.com']);
    expect(col(r, 'id')).toEqual(['id 1', 'id 2', 'id 1', 'id 3']);
    expect(r.keys).toContainEqual(['name', 'Ada Lovelace', 'Alex Adeyemi']);
    expect(fakeValue(1025, 'name', 'X Y')).toBe('Alex Adeyemi 2');
  });
  it('masks, keeping separators', async () => {
    const r = await anonymise(table(), parseRules('phone: mask 0 4'), opts);
    expect(col(r, 'phone')[0]).toBe('+** ** **** 0958');
  });
  it('shifts each person\'s dates by one offset, so intervals stay true', async () => {
    const t = table();
    const r = await anonymise(t, parseRules('admitted: shift\ndischarged: shift'), { ...opts, person: 'id', shiftDays: 100 });
    const day = (s: string) => Date.parse(s.slice(0, 10)) / 864e5;
    const days = (row: string[], i: number) => day(row[t.columns.indexOf('discharged')]) - day(row[t.columns.indexOf('admitted')]);
    expect(days(r.rows[0], 0)).toBe(4);
    expect(days(r.rows[2], 2)).toBe(1);
    const off0 = day(r.rows[0][8]) - day('2024-03-01'), off2 = day(r.rows[2][8]) - day('2024-04-11');
    expect(off0).toBe(off2); // same person
    expect(Math.abs(off0)).toBeGreaterThanOrEqual(1);
    expect(Math.abs(off0)).toBeLessThanOrEqual(100);
    expect(col(r, 'admitted')[1]).toMatch(/^\d\d\/\d\d\/2024$/);
    expect(col(r, 'admitted')[3]).toMatch(/^\d{4}-\d\d-\d\d 09:30$/);
    const again = await anonymise(t, parseRules('admitted: shift'), { ...opts, person: 'id', shiftDays: 100 });
    expect(col(again, 'admitted')).toEqual(col(r, 'admitted'));
  });
  it('generalises ages, ZIP codes, postcodes, dates and amounts', async () => {
    const r = await anonymise(table(), parseRules('age: band 10 90\nzip: zip3\npostcode: outward\ndob: year\nadmitted: month\nsalary: round 1000'), opts);
    expect(col(r, 'age')).toEqual(['30-39', '60-69', '30-39', '90+']);
    expect(col(r, 'zip')).toEqual(['021', '000', '021', '101']);
    expect(col(r, 'postcode')).toEqual(['SW1A', 'M1', 'SW1A', 'EH1']);
    expect(col(r, 'dob')).toEqual(['1985', '1956', '1985', '1972']);
    expect(col(r, 'admitted')).toEqual(['2024-03', '2024-03', '2024-04', '2024-03']);
    expect(col(r, 'salary')).toEqual(['125000', '132000', '125000', '118000']);
    const p = await anonymise(table(), parseRules('postcode: prefix 2'), opts);
    expect(col(p, 'postcode')).toEqual(['SW', 'M1', 'SW', 'EH']);
  });
  it('suppresses small counts, keeping zero', async () => {
    const r = await anonymise(table(), parseRules('cases: suppress 5'), opts);
    expect(col(r, 'cases')).toEqual(['<5', '12', '<5', '0']);
  });
  it('drops and clears columns, and warns about cells it could not change', async () => {
    const r = await anonymise(table(), parseRules('notes: drop\nname: clear\nemail: shift'), opts);
    expect(r.columns).not.toContain('notes');
    expect(col(r, 'name')).toEqual(['', '', '', '']);
    expect(r.warnings[0]).toMatch(/^email: 4 cells were not dates/);
    await expect(anonymise(table(), parseRules('nope: hash'), opts)).rejects.toThrow(/no column called "nope"/);
  });
  it('checks k-anonymity after the changes, and can blank or drop small groups', async () => {
    const rules = parseRules('age: band 10 90\nzip: zip3');
    const rep = await anonymise(table(), rules, { ...opts, kColumns: 'age, zip', k: 2 });
    expect(rep.rowsInSmallGroups).toBe(2);
    expect(rep.smallGroups).toEqual([{ values: ['60-69', '000'], rows: 1 }, { values: ['90+', '101'], rows: 1 }]);
    const blank = await anonymise(table(), rules, { ...opts, kColumns: 'age, zip', k: 2, kAction: 'suppress' });
    expect(col(blank, 'zip')).toEqual(['021', '*', '021', '*']);
    const drop = await anonymise(table(), rules, { ...opts, kColumns: 'age, zip', k: 2, kAction: 'drop' });
    expect(drop.rows.length).toBe(2);
  });
});

describe('the screen', () => {
  const mode = () => findEntry('anonymise-columns')!.tool.modes![0];
  const run = (input: Record<string, string>, opt: Record<string, unknown> = {}, files: Record<string, File[]> = {}) =>
    runMode(mode(), { input, opt, files }, [], {} as any, new AbortController().signal);
  it('runs its sample with the suggested rules and previews before export', async () => {
    const sample = (mode().inputs![0] as { sample: string }).sample;
    const r = await run({ src: sample });
    expect(r.error).toBeUndefined();
    const parts = (r.output as any).parts;
    expect(parts.map((p: any) => p.title)).toEqual(['Preview', 'Download', 'Summary', 'Rules (suggested)']);
    const preview = parts[0].output;
    expect(preview.columns).toContain('email');
    expect(JSON.stringify(preview.rows)).not.toMatch(/Ada Lovelace|ada@example\.com|1985-12-10|7946/);
    expect(parts[1].output.files.map((f: any) => f.filename)).toEqual(['data-anonymised.csv']);
    expect(parts[3].output.value).toContain('email: pseudonym');
  });
  it('reads an Excel file and writes Excel and CSV, plus the pseudonym key when asked', async () => {
    const E = await import('~/tools/office/_excel');
    const X = await E.loadXlsx();
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['name', 'age'], ['Ada', 39], ['Grace', 68]]), 'People');
    const bytes = X.write(wb, { type: 'array', bookType: 'xlsx' });
    const file = new File([bytes], 'people.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const r = await run({}, { rules: 'name: pseudonym\nage: band 10', format: 'both', keyFile: true, salt: 's' }, { file: [file] });
    expect(r.error).toBeUndefined();
    const parts = (r.output as any).parts;
    expect(parts[0].output.rows).toEqual([['Alex', '30-39'], ['Amara', '60-69']]);
    const files = parts[1].output.files;
    expect(files.map((f: any) => f.filename)).toEqual(['people-anonymised.csv', 'people-anonymised.xlsx', 'people-pseudonym-key.csv']);
    const back = await E.readBook(X, new File([await files[1].blob.arrayBuffer()], 'x.xlsx'));
    expect(E.sheetTable(X, back, back.Sheets[back.SheetNames[0]])).toEqual([['name', 'age'], ['Alex', '30-39'], ['Amara', '60-69']]);
    expect(await files[2].blob.text()).toBe('column,original,pseudonym\nname,Ada,Alex\nname,Grace,Amara');
  });
  it('reports a bad rule plainly and waits quietly with no input', async () => {
    expect((await run({ src: 'a,b\n1,2' }, { rules: 'c: hash' })).error).toMatch(/no column called "c"/);
    const idle = await run({});
    expect(idle.error).toBeUndefined();
    expect(idle.output).toBeUndefined();
  });
});
