import { describe, expect, it } from 'vitest';
import { cell, fillRow, formatDate, parseDate, readTable, safeFileName, templateFields, uniqueNames } from './rows';

describe('rows and templates', () => {
  const row = { 'Employee ID': '0042', Name: 'asha rao', DOB: '12/03/1990', PAN: 'abcpr1234k' };
  it('reads columns loosely', () => {
    expect(cell(row, 'employee_id')).toBe('0042');
    expect(cell(row, 'EMPLOYEE ID')).toBe('0042');
    expect(cell(row, 'missing')).toBeUndefined();
  });
  it('fills placeholders with filters', () => {
    expect(fillRow('{pan|upper}', row)).toBe('ABCPR1234K');
    expect(fillRow('{name|title} #{n}', row, 7)).toBe('Asha Rao #7');
    expect(fillRow('{name|upper|nospace|first:4}{dob|date:DDMM}', row)).toBe('ASHA1203');
    expect(fillRow('{dob|date:YYYY-MM-DD}/{dob|date:DD MMM YYYY}/{employee id|last:2}/{employee id|digits}', row)).toBe('1990-03-12/12 Mar 1990/42/0042');
    expect(() => fillRow('{nope}', row)).toThrow(/no column named "nope"/);
    expect(() => fillRow('{name|shout}', row)).toThrow(/Unknown filter "shout"/);
    expect(() => fillRow('{name|date:DDMMYYYY}', row)).toThrow(/is not a date/);
    expect(templateFields('{a} {b|upper} {n} {a}')).toEqual(['a', 'b']);
  });
  it('reads the usual ways of writing a date', () => {
    const d = (s: string, mf = false) => { const r = parseDate(s, mf); return r ? formatDate(r, 'YYYY-MM-DD') : null; };
    expect(d('1990-03-12')).toBe('1990-03-12');
    expect(d('12/03/1990')).toBe('1990-03-12');
    expect(d('12-03-90')).toBe('1990-03-12');
    expect(d('03/25/1990')).toBe('1990-03-25');      // cannot be day first
    expect(d('03/04/1990', true)).toBe('1990-03-04'); // month first on request
    expect(d('12 Mar 1990')).toBe('1990-03-12');
    expect(d('March 12, 1990')).toBe('1990-03-12');
    expect(d('19900312')).toBe('1990-03-12');
    expect(d('32874')).toBe('1990-01-01');           // Excel day number
    expect(d('31/02/1990')).toBeNull();
    expect(d('soon')).toBeNull();
  });
  it('makes safe, unique file names', () => {
    expect(safeFileName(' a/b:c*?.pdf ', 'x')).toBe('a-b-c-.pdf');
    expect(safeFileName('...', 'x')).toBe('x');
    expect(uniqueNames(['a.pdf', 'A.pdf', 'b', 'b'])).toEqual(['a.pdf', 'A-2.pdf', 'b', 'b-2']);
  });
  it('reads pasted CSV and drops empty rows', async () => {
    const t = await readTable('id,name\n1,A\n,\n2,B\n');
    expect(t.columns).toEqual(['id', 'name']);
    expect(t.rows).toEqual([{ id: '1', name: 'A' }, { id: '2', name: 'B' }]);
  });
});
