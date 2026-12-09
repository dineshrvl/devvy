import { describe, expect, it } from 'vitest';
import { detectDraft, draft4ToDraft7, jsonToSchema, jsonToTypeScript, jsonToTypes, validateAgainstSchema, validateWithDraft, yamlJson } from './_jsonConvertRun';
import { createTable, insertStatements, quoteIdent, sqlValue, tableFromJson, typedCell } from './_sqlgen';
import tool from './json-convert';

const run = (id: string, input: Record<string, string>, opt: Record<string, unknown> = {}) =>
  tool.modes!.find((m) => m.id === id)!.run({ input, opt, files: {}, api: {} as any, signal: new AbortController().signal }) as any;

describe('jsonToTypeScript', () => {
  it('builds interfaces with optional keys, unions and nested types', () => {
    const ts = jsonToTypeScript([
      { id: 1, name: 'Ada', tags: ['a'], manager: { id: 2 }, note: null },
      { id: 2.5, name: 'Bob', tags: [], 'first-name': 'B', note: 'x' },
    ], { root: 'User' });
    expect(ts).toContain('export interface User {');
    expect(ts).toContain('  id: number;');
    expect(ts).toContain('  tags: string[];');
    expect(ts).toContain('  manager?: Manager;');
    expect(ts).toContain('  note: string | null;');
    expect(ts).toContain('  "first-name"?: string;');
    expect(ts).toContain('export interface Manager {\n  id: number;\n}');
    expect(ts).toContain('export type UserList = User[];');
  });
  it('handles objects, primitives, empty arrays and type aliases', () => {
    expect(jsonToTypeScript({ a: [], b: [1, 'x'] }, { root: 'thing', exported: false })).toBe('interface Thing {\n  a: unknown[];\n  b: (string | number)[];\n}\n');
    expect(jsonToTypeScript(5)).toBe('export type Root = number;\n');
    expect(jsonToTypeScript({ a: 1 }, { style: 'type' })).toBe('export type Root = {\n  a: number;\n};\n');
    expect(jsonToTypeScript([{ a: null }, { a: 1 }], { nullAsOptional: true })).toContain('a?: number;');
  });
  it('reuses identical shapes', () => {
    const ts = jsonToTypeScript({ home: { lat: 1, lng: 2 }, work: { lat: 3, lng: 4 } });
    expect(ts.match(/interface/g)!.length).toBe(2);
    expect(ts).toContain('work: Home;');
  });
});

describe('JSON Schema', () => {
  const sample = [{ id: 1, email: 'a@b.co', when: '2025-01-02T03:04:05Z', score: 1.5 }, { id: 2, email: 'c@d.io', when: '2025-02-02T03:04:05Z', score: 2, extra: null }];
  it('generates a schema the sample itself passes', async () => {
    const schema = jsonToSchema(sample) as any;
    expect(schema.type).toBe('array');
    expect(schema.items.required).toEqual(['id', 'email', 'when', 'score']);
    expect(schema.items.properties.id).toEqual({ type: 'integer' });
    expect(schema.items.properties.score).toEqual({ type: 'number' });
    expect(schema.items.properties.email).toEqual({ type: 'string', format: 'email' });
    expect(schema.items.properties.when.format).toBe('date-time');
    expect(await validateAgainstSchema(sample, schema)).toEqual([]);
  });
  it('reports problems with a path', async () => {
    const problems = await validateAgainstSchema([{ id: 'x' }], jsonToSchema(sample));
    expect(problems.some((p) => p.path === '/0/id' && p.rule === 'type')).toBe(true);
    expect(problems.some((p) => p.rule === 'required')).toBe(true);
  });
  it('supports draft-07 schemas and rejects broken ones', async () => {
    const s7 = { $schema: 'http://json-schema.org/draft-07/schema#', type: 'object', properties: { n: { type: 'number', minimum: 3 } } };
    expect(await validateAgainstSchema({ n: 5 }, s7)).toEqual([]);
    expect((await validateAgainstSchema({ n: 1 }, s7))[0].rule).toBe('minimum');
    await expect(validateAgainstSchema({}, { type: 'nonsense' })).rejects.toThrow(/schema itself/);
  });
  it('the mode validates when a schema is supplied', async () => {
    const out = await run('json-schema', { src: '{"a":1}', schema: '{"type":"object","required":["b"]}' });
    expect(out.kind).toBe('multi');
    expect(out.parts[0].output.kind).toBe('table');
    expect(out.parts[0].output.rows[0][2]).toBe('required');
    expect(out.parts[1].output.rows[0].value).toBe('Draft 2020-12');
    const ok = await run('json-schema', { src: '{"a":1}', schema: '{"type":"object"}' });
    expect(ok.rows[0].value).toBe('Valid');
    const gen = await run('json-schema', { src: '{"a":1}', schema: '' }, { formats: true, required: true, title: '' });
    expect(JSON.parse(gen.value).properties.a.type).toBe('integer');
  });
});

describe('yaml and jsonpath', () => {
  it('converts both ways and detects direction', async () => {
    expect(await yamlJson('a: 1\nb:\n  - x\n', 'auto')).toEqual({ language: 'json', value: '{\n  "a": 1,\n  "b": [\n    "x"\n  ]\n}' });
    expect(await yamlJson('{"a":1,"b":["x"]}', 'auto')).toEqual({ language: 'yaml', value: 'a: 1\nb:\n  - x\n' });
    expect(JSON.parse((await yamlJson('a: 1\n---\na: 2\n', 'yaml-json')).value)).toEqual([{ a: 1 }, { a: 2 }]);
    await expect(yamlJson('a: [1, 2', 'yaml-json')).rejects.toThrow(/not valid YAML/);
  });
  it('queries with JSONPath', async () => {
    const src = '{"books":[{"t":"A","p":5},{"t":"B","p":15}]}';
    expect(JSON.parse((await run('json-path', { src }, { path: '$.books[?(@.p < 10)].t', show: 'value' })).value)).toEqual(['A']);
    expect(JSON.parse((await run('json-path', { src }, { path: '$..t', show: 'path' })).value)).toEqual(["$['books'][0]['t']", "$['books'][1]['t']"]);
    expect(JSON.parse((await run('json-path', { src }, { path: '$.books[1].p', show: 'value', first: true })).value)).toBe(15);
  });
});

describe('sql generation', () => {
  it('quotes identifiers and values per dialect', () => {
    expect(quoteIdent('my table', 'postgresql')).toBe('"my table"');
    expect(quoteIdent('app.users', 'mysql')).toBe('`app`.`users`');
    expect(quoteIdent('a]b', 'sqlserver')).toBe('[a]]b]');
    expect(sqlValue("O'Neil", 'postgresql')).toBe("'O''Neil'");
    expect(sqlValue('a\\b', 'mysql')).toBe("'a\\\\b'");
    expect(sqlValue('café', 'sqlserver')).toBe("N'café'");
    expect(sqlValue(true, 'postgresql')).toBe('TRUE');
    expect(sqlValue(true, 'sqlite')).toBe('1');
    expect(sqlValue(null, 'mysql')).toBe('NULL');
    expect(sqlValue({ a: 1 }, 'postgresql')).toBe('\'{"a":1}\'');
  });
  it('builds CREATE TABLE and INSERT statements', () => {
    const { columns, rows } = tableFromJson([{ id: 1, name: "O'Neil", joined: '2025-01-02' }, { id: 2, name: 'Ada', active: true }]);
    expect(columns).toEqual(['id', 'name', 'joined', 'active']);
    expect(createTable('users', columns, rows, 'postgresql')).toBe('CREATE TABLE IF NOT EXISTS "users" (\n  "id" INTEGER NOT NULL,\n  "name" TEXT NOT NULL,\n  "joined" DATE,\n  "active" BOOLEAN\n);');
    expect(insertStatements('users', columns, rows, 'postgresql').split('\n')[0]).toBe(`INSERT INTO "users" ("id", "name", "joined", "active") VALUES (1, 'O''Neil', '2025-01-02', NULL);`);
    expect(insertStatements('t', ['a'], [[1], [2], [3]], 'mysql', 2)).toBe('INSERT INTO `t` (`a`) VALUES\n  (1),\n  (2);\n\nINSERT INTO `t` (`a`) VALUES\n  (3);');
    expect(() => tableFromJson([1, 2])).toThrow(/array of objects/);
  });
  it('types CSV cells without damaging identifiers', () => {
    expect(typedCell('42')).toBe(42);
    expect(typedCell('-3.50')).toBe(-3.5);
    expect(typedCell('007')).toBe('007');
    expect(typedCell('')).toBe(null);
    expect(typedCell('', false)).toBe('');
    expect(typedCell('TRUE')).toBe(true);
    expect(typedCell('12345678901234567890')).toBe('12345678901234567890');
  });
});

describe('types in other languages', () => {
  const sample = [
    { id: 1, 'first-name': 'Ada', type: 'admin', joined: '2025-01-02T03:04:05Z', big: 5000000000, tags: ['a'], manager: { id: 2 }, note: null },
    { id: 2, 'first-name': 'Bob', type: 'user', joined: '2025-02-02T03:04:05Z', big: 1, tags: [], note: 'x' },
  ];
  it('writes Zod schemas with dependencies first', () => {
    const z = jsonToTypes(sample, 'zod', { root: 'User' });
    expect(z).toContain("import { z } from 'zod';");
    expect(z.indexOf('const managerSchema')).toBeLessThan(z.indexOf('const userSchema'));
    expect(z).toContain('id: z.number().int(),');
    expect(z).toContain('"first-name": z.string(),');
    expect(z).toContain('joined: z.string().datetime({ offset: true }),');
    expect(z).toContain('manager: managerSchema.optional(),');
    expect(z).toContain('note: z.string().nullable(),');
    expect(z).toContain('export const userListSchema = z.array(userSchema);');
    expect(z).toContain('export type User = z.infer<typeof userSchema>;');
  });
  it('writes Go structs with json tags and pointers for optional fields', () => {
    const g = jsonToTypes(sample, 'go', { root: 'User' });
    expect(g).toContain('import "time"');
    expect(g).toMatch(/FirstName\s+string\s+`json:"first-name"`/);
    expect(g).toMatch(/Big\s+int64\s+`json:"big"`/);
    expect(g).toMatch(/Joined\s+time\.Time\s+`json:"joined"`/);
    expect(g).toMatch(/Manager\s+\*Manager\s+`json:"manager,omitempty"`/);
    expect(g).toMatch(/Note\s+\*string\s+`json:"note"`/);
    expect(g).toContain('type UserList []User');
  });
  it('writes Python dataclasses and pydantic models', () => {
    const d = jsonToTypes(sample, 'python-dataclass', { root: 'User' });
    expect(d).toContain('@dataclass\nclass User:');
    expect(d).toContain('    first_name: str  # JSON key "first-name"');
    expect(d).toContain('    type_: str  # JSON key "type"');
    expect(d).toContain('    manager: Manager | None = None');
    expect(d.indexOf('class Manager')).toBeLessThan(d.indexOf('class User'));
    expect(d.indexOf('note: str | None')).toBeLessThan(d.indexOf('manager: Manager | None = None'));
    const p = jsonToTypes(sample, 'pydantic', { root: 'User' });
    expect(p).toContain('from pydantic import BaseModel, ConfigDict, Field');
    expect(p).toContain('    first_name: str = Field(alias="first-name")');
    expect(p).toContain('    joined: datetime');
    expect(p).toContain('UserList = list[User]');
  });
  it('writes Rust, Kotlin, Java and C#', () => {
    const r = jsonToTypes(sample, 'rust', { root: 'User' });
    expect(r).toContain('#[serde(rename = "first-name")]\n    pub first_name: String,');
    expect(r).toContain('#[serde(rename = "type")]\n    pub type_: String,');
    expect(r).toContain('#[serde(default, skip_serializing_if = "Option::is_none")]\n    pub manager: Option<Manager>,');
    expect(r).toContain('pub tags: Vec<String>,');
    const k = jsonToTypes(sample, 'kotlin', { root: 'User' });
    expect(k).toContain('@SerialName("first-name") val firstName: String,');
    expect(k).toContain('val big: Long,');
    expect(k).toContain('val manager: Manager? = null,');
    const j = jsonToTypes(sample, 'java', { root: 'User' });
    expect(j).toContain('public record User(');
    expect(j).toContain('@JsonProperty("first-name") String firstName');
    expect(j).toContain('OffsetDateTime joined');
    expect(j).toContain('List<String> tags');
    expect(j).toContain('    int id,');
    const c = jsonToTypes(sample, 'csharp', { root: 'User' });
    expect(c).toContain('[JsonPropertyName("first-name")]\n    public required string FirstName { get; set; }');
    expect(c).toContain('public long Big { get; set; }');
    expect(c).toContain('public Manager? Manager { get; set; }');
    expect(c).toContain('public DateTimeOffset Joined { get; set; }');
  });
  it('honours the optional and naming options', () => {
    expect(jsonToTypes({ a_b: 1 }, 'kotlin', { optional: 'all' })).toContain('@SerialName("a_b") val aB: Int? = null,');
    expect(jsonToTypes({ a_b: 1 }, 'kotlin', { naming: 'keep' })).toContain('val a_b: Int,');
    expect(jsonToTypes([{ a: 1 }, {}], 'rust', { optional: 'none' })).toContain('pub a: i64,');
    expect(jsonToTypeScript([{ a: 1 }, {}], { optional: 'none' })).toContain('  a: number;');
    expect(jsonToTypeScript({ a: 1 }, { optional: 'all', readonly: true })).toContain('  readonly a?: number;');
    expect(jsonToTypes([{ a: null }, { a: 1 }], 'go', { nullAsOptional: true })).toMatch(/A \*int `json:"a,omitempty"`/);
  });
  it('the mode switches language and reads JSON5 samples', async () => {
    const out = await run('json-to-typescript', { src: "{ id: 1, name: 'x', } // sample" }, { lang: 'go', root: 'Thing', optional: 'auto' });
    expect(out.language).toBe('go');
    expect(out.filename).toBe('types.go');
    expect(out.value).toContain('type Thing struct');
    const schema = await run('json-to-typescript', { src: '{"id":1}' }, { lang: 'json-schema', root: 'Thing', optional: 'auto' });
    expect(JSON.parse(schema.value).title).toBe('Thing');
  });
});

describe('schema drafts', () => {
  it('detects the draft and refuses the ones it cannot check', () => {
    expect(detectDraft({ $schema: 'https://json-schema.org/draft/2019-09/schema' })).toBe('2019-09');
    expect(detectDraft({ $schema: 'http://json-schema.org/draft-06/schema#' })).toBe('draft-06');
    expect(detectDraft({})).toBe(null);
    expect(detectDraft({ $schema: 'http://json-schema.org/draft-04/schema#' })).toBe('draft-04');
    expect(() => detectDraft({ $schema: 'http://json-schema.org/draft-03/schema#' })).toThrow(/draft 3/);
  });
  it('validates draft 4 schemas with their own meaning of exclusiveMinimum and id', async () => {
    const s4 = { $schema: 'http://json-schema.org/draft-04/schema#', id: 'http://example.com/root', type: 'object',
      definitions: { pos: { type: 'number', minimum: 0, exclusiveMinimum: true } },
      properties: { id: { type: 'string' }, n: { $ref: '#/definitions/pos' }, m: { type: 'number', maximum: 10, exclusiveMaximum: false } }, required: ['id'] };
    const moved = draft4ToDraft7(s4) as any;
    expect(moved.$id).toBe('http://example.com/root');
    expect(moved.properties.id).toEqual({ type: 'string' });
    expect(moved.definitions.pos).toEqual({ type: 'number', exclusiveMinimum: 0 });
    expect(moved.properties.m).toEqual({ type: 'number', maximum: 10 });
    const bad = await validateWithDraft({ id: 'a', n: 0, m: 10 }, s4);
    expect(bad.draft).toBe('draft-04');
    expect(bad.problems.map((p) => p.rule)).toEqual(['exclusiveMinimum']);
    expect((await validateWithDraft({ id: 'a', n: 0.1, m: 10 }, s4)).problems).toEqual([]);
    expect((await validateWithDraft({ n: 1 }, s4)).problems[0].rule).toBe('required');
  });
  it('validates with draft 6, 2019-09 and 2020-12 keywords', async () => {
    const s6 = { $schema: 'http://json-schema.org/draft-06/schema#', type: 'object', properties: { n: { exclusiveMinimum: 3 } } };
    expect((await validateWithDraft({ n: 3 }, s6)).problems[0].rule).toBe('exclusiveMinimum');
    expect((await validateWithDraft({ n: 4 }, s6)).draft).toBe('draft-06');
    const s19 = { $schema: 'https://json-schema.org/draft/2019-09/schema', type: 'object', properties: { a: {} }, unevaluatedProperties: false };
    expect((await validateWithDraft({ a: 1, b: 2 }, s19)).problems[0].rule).toBe('unevaluatedProperties');
    const s20 = { type: 'array', prefixItems: [{ type: 'string' }], items: false };
    const r = await validateWithDraft(['a', 1], s20);
    expect(r.draft).toBe('2020-12');
    expect(r.declared).toBe(false);
    expect(r.problems.length).toBeGreaterThan(0);
    expect(await validateAgainstSchema(['a'], s20)).toEqual([]);
  });
  it('generates for a chosen draft and can close objects', () => {
    const s = jsonToSchema({ a: 1 }, { draft: 'draft-07', closed: true }) as any;
    expect(s.$schema).toBe('http://json-schema.org/draft-07/schema#');
    expect(s.additionalProperties).toBe(false);
  });
  it('queries with JMESPath in the query mode', async () => {
    const src = '{"books":[{"t":"A","p":5},{"t":"B","p":15}]}';
    expect(JSON.parse((await run('json-path', { src }, { lang: 'jmespath', jmes: 'books[?p > `10`].t' })).value)).toEqual(['B']);
  });
});
