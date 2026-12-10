import { describe, expect, it } from 'vitest';
import { findEntry, getTool } from '~/core/registry';
import { canBulk } from '~/core/bulk';
import type { Output, RunContext } from '~/core/types';
import { convertData, reachable, runConvertAnything } from './_formats/convert';
import { detectSource } from './_formats/detect';
import { routeFor } from './_formats/routes';
import { makeSrc, textSrc } from './_formats/types';
import type { DataFormat } from './_formats/meta';
import { CONVERT_ALIASES } from './convert-anything';

const enc = (s: string) => new TextEncoder().encode(s);
async function conv(input: string | Uint8Array, from: DataFormat, to: DataFormat, opt: Record<string, any> = {}, name = '') {
  const src = typeof input === 'string' ? textSrc(input, name) : makeSrc(name, input);
  return convertData(src, from, to, opt);
}
const asText = (v: string | Uint8Array) => (typeof v === 'string' ? v : new TextDecoder().decode(v));
async function viaJson(value: unknown, fmt: DataFormat, opt: Record<string, any> = {}) {
  const mid = await conv(JSON.stringify(value), 'json', fmt, opt);
  return JSON.parse(asText(await conv(mid, fmt, 'json', opt)));
}
const ctx = (over: Partial<RunContext>): RunContext => ({ input: {}, files: {}, opt: {}, api: {} as any, signal: new AbortController().signal, ...over });

const DOC = { name: 'api', version: '1.2.0', replicas: 3, ratio: 0.5, debug: false, ports: [8080, 8443], db: { host: 'localhost', port: 5432, tags: ['a', 'b'] }, users: [{ id: 1, name: 'Ada' }, { id: 2, name: 'Linus' }] };
const CSV = 'id,name,score,active,joined\n1,Ada,91.5,true,2024-03-14\n2,Linus,77,false,2025-01-02\n3,Grace,,true,2023-12-09\n';

describe('tree formats round-trip through JSON', () => {
  for (const fmt of ['json', 'json5', 'jsonc', 'yaml', 'toml', 'hcl', 'plist', 'msgpack', 'cbor', 'bson'] as DataFormat[]) {
    it(fmt, async () => { expect(await viaJson(DOC, fmt)).toEqual(DOC); });
  }
  it('ndjson and avro (lists of records)', async () => {
    expect(await viaJson(DOC.users, 'ndjson')).toEqual(DOC.users);
    expect(await viaJson(DOC.users, 'avro')).toEqual(DOC.users);
  });
  it('xml keeps the shape with typed values', async () => {
    const v = { config: { '@version': 2, name: 'api', port: 8080, server: [{ '@id': 'a', host: 'x' }, { '@id': 'b', host: 'y' }] } };
    expect(await viaJson(v, 'xml')).toEqual(v);
  });
  it('ini, .env and .properties keep flat and sectioned data', async () => {
    const flat = { name: 'api', port: 8080, debug: true };
    expect(await viaJson({ server: flat }, 'ini')).toEqual({ server: flat });
    expect(await viaJson({ NAME: 'api', PORT: 8080, DEBUG: true }, 'env')).toEqual({ NAME: 'api', PORT: 8080, DEBUG: true });
    expect(await viaJson({ server: flat }, 'properties')).toEqual({ server: flat });
  });
  it('yaml reads several documents as a list and can write them back', async () => {
    const out = await conv('a: 1\n---\na: 2\n', 'yaml', 'json');
    expect(JSON.parse(asText(out))).toEqual([{ a: 1 }, { a: 2 }]);
    expect(await conv('[{"a":1},{"a":2}]', 'json', 'yaml', { yamlDocs: true })).toBe('---\na: 1\n---\na: 2\n');
  });
});

describe('table formats round-trip through CSV', () => {
  // Parquet: convert-binary.node.test.ts (hyparquet-writer needs one family of typed arrays, which jsdom splits).
  for (const fmt of ['csv', 'tsv', 'xlsx', 'markdown-table', 'html-table', 'avro', 'ndjson', 'json', 'yaml', 'msgpack', 'cbor', 'bson', 'xml'] as DataFormat[]) {
    it(fmt, async () => {
      const mid = await conv(CSV, 'csv', fmt);
      expect(asText(await conv(mid, fmt, 'csv', {}, `t.${fmt}`))).toBe(CSV);
    });
  }
  it('dotted columns nest and flatten back', async () => {
    const json = JSON.parse(asText(await conv('id,address.city\n1,London\n', 'csv', 'json')));
    expect(json).toEqual([{ id: 1, address: { city: 'London' } }]);
    expect(asText(await conv(JSON.stringify(json), 'json', 'csv'))).toBe('id,address.city\n1,London\n');
  });
  it('sql writes CREATE TABLE and INSERT statements', async () => {
    const sql = asText(await conv(CSV, 'csv', 'sql', { table: 'people', dialect: 'postgresql' }));
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "people"');
    expect(sql).toContain(`(1, 'Ada', 91.5, TRUE, '2024-03-14')`);
  });
});

describe('binary formats', () => {
  it('avro stores nested records, lists and nulls with its schema', async () => {
    const rows = [{ id: 1, tags: ['x'], geo: { lat: 1.5, lng: 2 }, note: null }, { id: 2, tags: [], geo: { lat: 3, lng: 4.25 }, note: 'hi' }];
    for (const avroCodec of ['deflate', 'null']) {
      const bin = await conv(JSON.stringify(rows), 'json', 'avro', { avroCodec }) as Uint8Array;
      expect(String.fromCharCode(...bin.subarray(0, 3))).toBe('Obj');
      expect(new TextDecoder().decode(bin)).toContain('avro.codec');
      expect(JSON.parse(asText(await conv(bin, 'avro', 'json')))).toEqual(rows);
    }
  });
  it('messagepack and cbor keep bytes and big integers', async () => {
    const big = { n: 9007199254740993n, bytes: new Uint8Array([1, 2, 3]) };
    for (const fmt of ['msgpack', 'cbor'] as const) {
      const { ADAPTERS } = await import('./_formats/index');
      const bin = await ADAPTERS[fmt].write!({ kind: 'tree', value: big }, {}, []) as Uint8Array;
      const back = await ADAPTERS[fmt].read!(makeSrc('', bin), {}, []);
      expect(back).toEqual({ kind: 'tree', value: { n: 9007199254740993n, bytes: new Uint8Array([1, 2, 3]) } });
      expect(JSON.parse(asText(await conv(bin, fmt, 'json')))).toEqual({ n: '9007199254740993', bytes: 'AQID' });
    }
  });
  it('bson writes a list as documents one after another, as mongodump does', async () => {
    const bin = await conv(JSON.stringify(DOC.users), 'json', 'bson') as Uint8Array;
    expect(bin[0] | (bin[1] << 8)).toBeLessThan(bin.length);
    expect(JSON.parse(asText(await conv(bin, 'bson', 'json')))).toEqual(DOC.users);
  });
  it('reads binary plists', async () => {
    // {"a": 1, "b": [true, "x"]} written by Python's plistlib in binary form.
    const hex = '62706c6973743030d201020304516151621001a20506095178080d0f111316170000000000000101000000000000000700000000000000000000000000000019';
    const bytes = new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)));
    expect(JSON.parse(asText(await conv(bytes, 'plist', 'json')))).toEqual({ a: 1, b: [true, 'x'] });
  });
});

describe('XML conventions', () => {
  const X = '<?xml version="1.0"?><shelf id="7"><book lang="en">Dune</book><book lang="fr">Emma</book><owner>Ada</owner></shelf>';
  it('attributes take the prefix and text goes under the text key; repeated elements are lists', async () => {
    expect(JSON.parse(asText(await conv(X, 'xml', 'json')))).toEqual({ shelf: { '@id': 7, book: [{ '@lang': 'en', '#text': 'Dune' }, { '@lang': 'fr', '#text': 'Emma' }], owner: 'Ada' } });
    expect(JSON.parse(asText(await conv(X, 'xml', 'json', { xmlAttr: '_', xmlText: 'value' })))).toEqual({ shelf: { _id: 7, book: [{ _lang: 'en', value: 'Dune' }, { _lang: 'fr', value: 'Emma' }], owner: 'Ada' } });
  });
  it('"always lists" gives every element as a list, except the root', async () => {
    const v = JSON.parse(asText(await conv(X, 'xml', 'json', { xmlArrays: 'always' })));
    expect(v.shelf.owner).toEqual(['Ada']);
    expect(v.shelf.book).toHaveLength(2);
  });
  it('writes a root and item elements for a list, and fixes invalid names', async () => {
    const xml = asText(await conv('[{"first name":"Ada","@id":1}]', 'json', 'xml', { xmlRoot: 'people', xmlItem: 'person' }));
    expect(xml).toContain('<people>');
    expect(xml).toContain('<person id="1">');
    expect(xml).toContain('<first_name>Ada</first_name>');
  });
});

describe('protobuf', () => {
  const proto = 'syntax = "proto3";\npackage demo;\nmessage Address { string city = 1; }\nmessage Person { string name = 1; int32 id = 2; repeated string tags = 3; Address home = 4; bool active = 5; }';
  it('json to binary and back, picking the top-level message', async () => {
    const v = { name: 'Ada', id: 7, tags: ['x', 'y'], home: { city: 'London' }, active: true };
    const bin = await conv(JSON.stringify(v), 'json', 'protobuf', { proto }) as Uint8Array;
    expect(bin[0]).toBe(0x0a);
    expect(JSON.parse(asText(await conv(bin, 'protobuf', 'json', { proto, message: 'Person' })))).toEqual(v);
  });
  it('asks for the definition when it is missing', async () => {
    await expect(conv('{}', 'json', 'protobuf')).rejects.toThrow(/\.proto definition/);
  });
});

describe('detection', () => {
  const cases: [string, string, string][] = [
    ['{"a":1}', '', 'json'],
    ['{"a":1}\n{"a":2}\n', '', 'ndjson'],
    ['{\n  // note\n  "a": 1,\n}', '', 'jsonc'],
    ["{a: 1, b: 'x'}", '', 'json5'],
    ['name: api\nports:\n  - 80\n', '', 'yaml'],
    ['[server]\nhost = "x"\nport = 80\n', '', 'toml'],
    ['[server]\nhost = x\n', '', 'ini'],
    ['API_KEY=1\nDEBUG=true\n', '', 'env'],
    ['server.port=8080\nserver.host=x\n', '', 'properties'],
    ['<?xml version="1.0"?><a><b>1</b></a>', '', 'xml'],
    ['<?xml version="1.0"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "x"><plist><dict/></plist>', '', 'plist'],
    ['resource "aws_s3_bucket" "b" {\n  bucket = "x"\n}\n', '', 'hcl'],
    ['a,b,c\n1,2,3\n4,5,6\n', '', 'csv'],
    ['a\tb\n1\t2\n', '', 'tsv'],
    ['| a | b |\n| --- | --- |\n| 1 | 2 |\n', '', 'markdown-table'],
    ['<table><tr><th>a</th></tr><tr><td>1</td></tr></table>', '', 'html-table'],
    ['<!doctype html><html><body><p>Hi</p></body></html>', '', 'html'],
    ['anything', 'data.toml', 'toml'],
    ['{"a":1}', 'x.txt', 'json'],
    ['<plist><dict/></plist>', 'Info.xml', 'plist'],
    ['x', 'report.docx', 'docx'],
    ['x', 'photo.png', 'image'],
    ['x', '.env.local', 'env'],
    ['x', 'site.tar.gz', 'archive'],
    ['let a: number = 1;\nexport const b = 2;\n', 'app.ts', 'text'],
  ];
  for (const [text, name, want] of cases) it(`${name || text.slice(0, 24)} is ${want}`, async () => { expect((await detectSource(textSrc(text, name))).id).toBe(want); });
  it('binary magic bytes', async () => {
    const av = await conv(CSV, 'csv', 'avro') as Uint8Array;
    expect((await detectSource(makeSrc('', av))).id).toBe('avro');
    const bs = await conv('{"a":1}', 'json', 'bson') as Uint8Array;
    expect((await detectSource(makeSrc('', bs))).id).toBe('bson');
    expect((await detectSource(makeSrc('', enc('%PDF-1.7\n')))).id).toBe('pdf');
  });
  it('a choice under From wins', async () => { expect((await detectSource(textSrc('{"a":1}'), 'yaml')).id).toBe('yaml'); });
});

describe('routing to the screens that already convert', () => {
  it('Word to PDF goes to Word Convert', async () => {
    expect(routeFor('docx', 'pdf')?.mode).toBe('word-to-pdf-office');
    expect(findEntry('word-to-pdf-office')?.tool.id).toBe('word-convert');
    const can = await reachable('docx');
    expect(can.find((c) => c.id === 'pdf')?.via).toMatch(/^Word Convert/);
  });
  it('every route names a mode that exists', async () => {
    const { ROUTES } = await import('./_formats/routes');
    for (const r of ROUTES) if (r.mode !== 'archive') expect(findEntry(r.mode)?.mode?.id, r.mode).toBe(r.mode);
  });
  it('Markdown runs Markdown to HTML; data in an HTML page is reachable too', async () => {
    const out = await runConvertAnything(ctx({ input: { src: '# Hi\n\nSome **bold** text.' }, opt: { from: 'markdown', to: 'html' } }));
    expect(out.kind).toBe('multi');
    const first = JSON.stringify((out as Extract<Output, { kind: 'multi' }>).parts[0].output);
    expect(first).toContain('<strong>bold</strong>');
    expect((await reachable('html')).map((c) => c.id)).toEqual(expect.arrayContaining(['csv', 'json', 'pdf', 'markdown']));
  });
});

describe('the screen', () => {
  it('converts pasted text and says what it found', async () => {
    const out = await runConvertAnything(ctx({ input: { src: CSV }, opt: { to: 'yaml' } })) as Extract<Output, { kind: 'multi' }>;
    expect(out.parts[0].output).toMatchObject({ kind: 'code', language: 'yaml' });
    const kv = out.parts[1].output as Extract<Output, { kind: 'kv' }>;
    expect(kv.rows[0]).toMatchObject({ label: 'Detected format', value: 'CSV' });
    expect(kv.rows.find((r) => r.label === 'Can become')?.value).toContain('Parquet');
  });
  it('lists what the input can become instead of failing', async () => {
    const out = await runConvertAnything(ctx({ input: { src: CSV }, opt: { to: 'mp4' } }));
    expect(out.kind).toBe('kv');
    expect((out as any).rows.find((r: any) => r.label === 'Can become').value).toContain('JSON');
  });
  it('converts many files into one set of results with a report', async () => {
    const files = [new File([CSV], 'a.csv'), new File(['x: 1\n'], 'b.yaml'), new File(['not json {'], 'c.json')];
    const out = await runConvertAnything(ctx({ files: { file: files }, opt: { to: 'json' } })) as Extract<Output, { kind: 'multi' }>;
    const got = out.parts[0].output as Extract<Output, { kind: 'files' }>;
    expect(got.files.map((f) => f.filename)).toEqual(['a.json', 'b.json']);
    const report = out.parts[1].output as Extract<Output, { kind: 'table' }>;
    expect(String(report.rows[2][3])).toMatch(/^Not converted/);
  });
  it('is a bulk mode and every alias opens it with From and To set', () => {
    expect(canBulk(getTool('convert-anything')!.modes![0])).toBe(true);
    for (const a of CONVERT_ALIASES) {
      const hit = findEntry(a.id);
      expect(hit?.tool.id, a.id).toBe('convert-anything');
      expect(hit?.opt).toEqual(a.opt);
    }
  });
});
