import { describe, expect, it } from 'vitest';
import { Faker, en, base } from '@faker-js/faker';
import { compile as mathCompile } from 'mathjs';
import { XMLParser } from 'fast-xml-parser';
import { load as yamlLoad } from 'js-yaml';
import Papa from 'papaparse';
import * as engine from '@/data/datagen';

// The engine is plain JavaScript: its inferred types are narrower than what it accepts.
const { FORMATS_OUT, PRESETS, SAMPLE_SCHEMA, TYPES, columnKinds, columnsOf, createRowGenerator, createSchemaGenerator, createTable, createWriter, delimited, flatten,
  guessType, newField, parseChoices, parseFieldName, renderTemplate, sqlIdent, sqlTemporal, sqlValue, writeAll } = engine as any;

const now = new Date('2025-01-01T00:00:00Z');
const fakerWith = (seed: number) => { const f = new Faker({ locale: [en, base] }); f.seed(seed); f.setDefaultRefDate(now); return f; };
const compile = (expr: string) => { const c = mathCompile(expr); return (scope: Record<string, unknown>) => c.evaluate({ ...scope }); };
const rows = (fields: any[], n: number, seed = 42) => { const make = createRowGenerator(fields, { faker: fakerWith(seed), compile, now }); return Array.from({ length: n }, (_, i) => make(i)); };

describe('field types', () => {
  it('every type produces a value with faker v10', () => {
    const fields = TYPES.map((t: any, i: number) => newField(`f${i}_${t.id}`, t.id, t.id === 'constant' ? { value: 'k' } : t.id === 'formula' ? { formula: '1 + 2' } : t.id === 'template' ? { template: 'row {row}' } : {}));
    const [row] = rows(fields, 1);
    const empty = Object.entries(row).filter(([, v]) => v === undefined || v === null || v === '').map(([k]) => k);
    expect(empty).toEqual([]);
    expect(Object.keys(row)).toHaveLength(TYPES.length);
  });

  it('is repeatable for a seed and differs between seeds', () => {
    const fields = PRESETS[0].fields();
    expect(rows(fields, 20, 7)).toEqual(rows(fields, 20, 7));
    expect(rows(fields, 20, 7)).not.toEqual(rows(fields, 20, 8));
  });

  it('respects ranges, weights, sequences, patterns and null percentage', () => {
    const out = rows([
      newField('n', 'int', { min: 5, max: 9 }), newField('f', 'float', { min: 0, max: 1, decimals: 3 }), newField('seq', 'sequence', { start: 100, step: 5 }),
      newField('code', 'sequence', { start: 1, prefix: 'INV-' }), newField('pick', 'enum', { values: 'a:9, b:1' }), newField('num', 'enum', { values: '1, 2, 3' }),
      newField('pat', 'pattern', { pattern: '[A-Z]{2}-[0-9]{3}' }), newField('flag', 'boolean', { percent: 100 }), newField('never', 'boolean', { percent: 0 }),
      newField('gap', 'word', {}, 50), newField('none', 'word', {}, 100), newField('when', 'datetime', { from: '2024-01-01', to: '2024-01-31', format: 'date' }),
    ], 400);
    for (const r of out) {
      expect(r.n).toBeGreaterThanOrEqual(5); expect(r.n).toBeLessThanOrEqual(9);
      expect(String(r.f).split('.')[1]?.length ?? 0).toBeLessThanOrEqual(3);
      expect(r.pat).toMatch(/^[A-Z]{2}-[0-9]{3}$/);
      expect(r.flag).toBe(true); expect(r.never).toBe(false); expect(r.none).toBeNull();
      expect(typeof r.num).toBe('number');
      expect(r.when >= '2024-01-01' && r.when <= '2024-01-31').toBe(true);
    }
    expect(out[3].seq).toBe(115);
    expect(out[0].code).toBe('INV-1');
    const a = out.filter((r: any) => r.pick === 'a').length;
    expect(a).toBeGreaterThan(300);
    const nulls = out.filter((r: any) => r.gap === null).length;
    expect(nulls).toBeGreaterThan(140); expect(nulls).toBeLessThan(260);
  });

  it('builds nested objects and arrays from field names', () => {
    expect(parseFieldName('items[1-3].sku')).toEqual([{ key: 'items', array: [1, 3] }, { key: 'sku' }]);
    const [r] = rows([newField('address.city', 'city'), newField('address.geo.lat', 'latitude'), newField('tags[2]', 'word'), newField('items[1-3].sku', 'uuid'), newField('items[1-3].qty', 'int')], 1);
    expect(Object.keys(r)).toEqual(['address', 'tags', 'items']);
    expect(typeof r.address.geo.lat).toBe('number');
    expect(r.tags).toHaveLength(2);
    expect(r.items.length).toBeGreaterThanOrEqual(1); expect(r.items.length).toBeLessThanOrEqual(3);
    expect(Object.keys(r.items[0])).toEqual(['sku', 'qty']);
  });

  it('fills template and formula fields from the other fields', () => {
    const out = rows([
      newField('email', 'template', { template: '{first|lower}.{last|slug}@{org.domain}' }), newField('first', 'constant', { value: 'Zoë' }), newField('last', 'constant', { value: 'Van Der Berg' }),
      newField('org.domain', 'constant', { value: 'example.org' }), newField('price', 'constant', { value: '2.5' }), newField('qty', 'constant', { value: '4' }),
      newField('total', 'formula', { formula: 'round(price * qty, 2)' }), newField('label', 'template', { template: '#{row} {missing} total={total}' }),
      newField('lines[2].n', 'constant', { value: '3' }), newField('lines[2].sum', 'formula', { formula: 'n * price' }),
    ], 2);
    expect(out[0].email).toBe('zoë.van-der-berg@example.org');
    expect(out[0].total).toBe(10);
    expect(out[1].label).toBe('#2 {missing} total=10');
    expect(out[0].lines).toEqual([{ n: 3, sum: 7.5 }, { n: 3, sum: 7.5 }]);
    expect(renderTemplate('{a|upper}-{b.c}', { a: 'x', b: { c: 1 } })).toBe('X-1');
    expect(() => renderTemplate('{a|nope}', { a: 1 })).toThrow(/Unknown template filter/);
  });

  it('explains bad definitions', () => {
    const f = fakerWith(1);
    expect(() => createRowGenerator([], { faker: f })).toThrow(/at least one field/);
    expect(() => createRowGenerator([newField('a', 'word'), newField('a', 'int')], { faker: f })).toThrow(/Two fields/);
    expect(() => createRowGenerator([newField('a', 'word'), newField('a.b', 'int')], { faker: f })).toThrow(/plain value/);
    expect(() => createRowGenerator([newField('a[x]', 'word')], { faker: f })).toThrow(/not a valid field name/);
    expect(() => createRowGenerator([newField('t', 'formula', { formula: '1 +' })], { faker: f, compile })(0)).toThrow(/Formula of "t"/);
    expect(() => createRowGenerator([newField('t', 'formula')], { faker: f })(0)).toThrow(/not available/);
  });

  it('guesses types from names and parses weighted choices', () => {
    expect(guessType('user.email')).toBe('email');
    expect(guessType('createdAt')).toBe('datetime');
    expect(guessType('zip_code')).toBe('zip');
    expect(guessType('whatever')).toBe('word');
    expect(parseChoices('a, b:3, c:0, d:1.5')).toEqual([{ value: 'a', weight: 1 }, { value: 'b', weight: 3 }, { value: 'd', weight: 1.5 }]);
  });
});

describe('JSON Schema', () => {
  it('generates values that fit the schema', () => {
    const make = createSchemaGenerator(JSON.parse(SAMPLE_SCHEMA), { faker: fakerWith(3), now });
    for (let i = 0; i < 100; i++) {
      const r = make(i);
      expect(r.id).toBe(i + 1);
      expect(r.email).toMatch(/^[^@\s]+@[^@\s]+$/);
      expect(typeof r.name).toBe('string');
      expect(Number.isNaN(Date.parse(r.createdAt))).toBe(false);
      if (r.age !== undefined) { expect(r.age).toBeGreaterThanOrEqual(18); expect(r.age).toBeLessThanOrEqual(90); expect(Number.isInteger(r.age)).toBe(true); }
      if (r.plan !== undefined) expect(['free', 'pro', 'team']).toContain(r.plan);
      if (r.tags) { expect(r.tags.length).toBeLessThanOrEqual(3); for (const t of r.tags) expect(t).toMatch(/^[a-z]{4,8}$/); }
      if (r.address) { expect(r.address.country).toHaveLength(2); expect(typeof r.address.city).toBe('string'); }
    }
  });
  it('handles array roots, const, oneOf, allOf, nullable types and multipleOf', () => {
    const schema = { type: 'array', items: { allOf: [{ type: 'object', required: ['k'], properties: { k: { const: 'fixed' } } }, { required: ['v', 'm', 'n'], properties: {
      v: { oneOf: [{ type: 'integer', minimum: 1, maximum: 3 }, { type: 'boolean' }] }, m: { type: 'number', multipleOf: 0.5, minimum: 0, maximum: 2 }, n: { type: ['string', 'null'], maxLength: 4 } } }] } };
    const make = createSchemaGenerator(schema, { faker: fakerWith(5), now });
    for (let i = 0; i < 60; i++) {
      const r = make(i);
      expect(r.k).toBe('fixed');
      expect(typeof r.v === 'boolean' || [1, 2, 3].includes(r.v)).toBe(true);
      expect((r.m * 2) % 1).toBe(0);
      expect(r.n === null || r.n.length <= 4).toBe(true);
    }
    expect(() => createSchemaGenerator({ $ref: 'http://x/y' }, { faker: fakerWith(1) })).toThrow(/local references/);
    expect(() => createSchemaGenerator({ properties: { a: { $ref: '#/nope' } }, required: ['a'] }, { faker: fakerWith(1) })(0)).toThrow(/not found/);
  });
});

describe('output formats', () => {
  const sample = [{ id: 1, name: 'O\'Brien, "Al"', note: 'line1\nline2', ok: true, at: '2024-05-06T07:08:09.000Z', addr: { city: 'Köln' }, tags: ['a', 'b'], none: null }, { id: 2, name: '<x & y>', note: '', ok: false, at: '2024-05-07T00:00:00.000Z', addr: { city: 'Rome' }, tags: [], none: null }];

  it('flattens nested rows into columns', () => {
    expect(flatten(sample[0])).toMatchObject({ 'addr.city': 'Köln', tags: ['a', 'b'] });
    expect(columnsOf(sample)).toEqual(['id', 'name', 'note', 'ok', 'at', 'addr.city', 'tags', 'none']);
  });
  it('writes JSON and JSON Lines that parse back', () => {
    expect(JSON.parse(writeAll('json', sample))).toEqual(sample);
    expect(JSON.parse(writeAll('json', sample, { pretty: false }))).toEqual(sample);
    expect(writeAll('ndjson', sample).trim().split('\n').map((l: string) => JSON.parse(l))).toEqual(sample);
    expect(JSON.parse(writeAll('json', []))).toEqual([]);
  });
  it('writes CSV and TSV with correct quoting', () => {
    const csv = writeAll('csv', sample);
    const parsed = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
    expect(parsed.errors).toEqual([]);
    expect(parsed.data[0].name).toBe('O\'Brien, "Al"');
    expect(parsed.data[0].note).toBe('line1\nline2');
    expect(parsed.data[0]['addr.city']).toBe('Köln');
    expect(parsed.data[0].tags).toBe('["a","b"]');
    expect(delimited(['a,b', ' pad', 'q"q', null], ',')).toBe('"a,b"," pad","q""q",');
    expect(writeAll('csv', sample, { header: false }).split('\n')[0].startsWith('1,')).toBe(true);
    const tsv = writeAll('tsv', sample).split('\n');
    expect(tsv[0].split('\t')).toHaveLength(8);
    expect(tsv[1].split('\t')[2]).toBe('line1 line2');
  });
  it('writes SQL with escaping per dialect', () => {
    expect(sqlValue("O'Brien")).toBe("'O''Brien'");
    expect(sqlValue('a\\b', 'mysql')).toBe("'a\\\\b'");
    expect(sqlValue('x', 'sqlserver')).toBe("N'x'");
    expect(sqlValue(true, 'postgres')).toBe('TRUE'); expect(sqlValue(true, 'sqlserver')).toBe('1');
    expect(sqlValue(null)).toBe('NULL'); expect(sqlValue(NaN)).toBe('NULL'); expect(sqlValue({ a: "x'y" })).toBe(`'{"a":"x''y"}'`);
    expect(sqlIdent('public.my"table')).toBe('"public"."my""table"');
    expect(sqlIdent('t', 'mysql')).toBe('`t`'); expect(sqlIdent('a]b', 'sqlserver')).toBe('[a]]b]');
    expect(sqlTemporal('2024-05-06T07:08:09.000Z', 'datetime', 'mysql')).toBe("'2024-05-06 07:08:09'");
    expect(sqlTemporal('2024-05-06T07:08:09.000Z', 'datetime', 'postgres')).toBeUndefined();

    const sql = writeAll('sql', sample, { table: 'people', dialect: 'postgres', create: true, batch: 1 });
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "people"');
    expect(sql).toContain('"id" INTEGER'); expect(sql).toContain('"ok" BOOLEAN'); expect(sql).toContain('"at" TIMESTAMPTZ'); expect(sql).toContain('"addr_city" TEXT'); expect(sql).toContain('"tags" JSONB');
    expect(sql.match(/INSERT INTO "people"/g)).toHaveLength(2);
    expect(sql).toContain(`'O''Brien, "Al"'`);
    expect(sql.trim().endsWith(';')).toBe(true);
    const batched = writeAll('sql', [...sample, ...sample, ...sample], { table: 't', batch: 4 });
    expect(batched.match(/INSERT INTO/g)).toHaveLength(2);
    expect(writeAll('sql', sample, { dialect: 'oracle' }).match(/INSERT INTO/g)).toHaveLength(2);
    expect(createTable('t', ['a'], ['uuid'], 'sqlserver')).toBe('CREATE TABLE [t] (\n  [a] UNIQUEIDENTIFIER\n);\n\n');
  });
  it('takes SQL column types from the field types', () => {
    const fields = [newField('id', 'sequence'), newField('code', 'sequence', { prefix: 'A' }), newField('u', 'uuid'), newField('p', 'price'), newField('d', 'datetime', { format: 'unix' }), newField('b', 'birthdate')];
    const r = rows(fields, 3);
    expect(columnKinds(columnsOf(r), r, fields)).toEqual(['int', 'text', 'uuid', 'decimal', 'bigint', 'date']);
  });
  it('writes XML and YAML that parse back', () => {
    const xml = writeAll('xml', sample);
    const doc = new XMLParser({ parseTagValue: false, trimValues: false }).parse(xml);
    expect(doc.rows.row).toHaveLength(2);
    expect(doc.rows.row[0].name).toBe('O\'Brien, "Al"');
    expect(doc.rows.row[1].name).toBe('<x & y>');
    expect(doc.rows.row[0].tags.item).toEqual(['a', 'b']);
    expect(yamlLoad(writeAll('yaml', sample))).toEqual(sample);
  });
  it('streams the same text as writing all at once', () => {
    const w = createWriter('json', [], {});
    expect(w.head() + sample.map((r, i) => w.row(r, i) as string).join('') + w.tail()).toBe(writeAll('json', sample));
    expect(FORMATS_OUT.map((f: any) => f.id)).toEqual(['json', 'ndjson', 'csv', 'tsv', 'sql', 'xml', 'yaml', 'xlsx']);
  });
  it('every preset writes in every text format', () => {
    for (const p of PRESETS) {
      const r = rows(p.fields(), 5);
      for (const f of FORMATS_OUT.filter((x: any) => !x.binary)) expect(writeAll(f.id, r, { create: true, table: 't' }, p.fields()).length).toBeGreaterThan(20);
    }
  });
});
