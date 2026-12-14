/** Imports: curl, OpenAPI 3 (JSON and YAML), Postman v2.1, HAR and existing k6 scripts. */
import { describe, expect, it } from 'vitest';
import { transformSync } from 'esbuild';
import { fromCurl, fromHar, fromK6Script, fromOpenApi, fromPostman, listOperations, looksLikeK6, parseOpenApi, shellWords } from '../src/core/k6/importers';
import { generateScript } from '../src/core/k6/generate';
import { newSpec } from '../src/core/k6/model';

describe('curl', () => {
  it('splits shell words with quotes, escapes and line continuations', () => {
    expect(shellWords(`curl -H 'A: b c' "x\\"y" a\\ b \\\n -d '{"k":1}'`)).toEqual(['curl', '-H', 'A: b c', 'x"y', 'a b', '-d', '{"k":1}']);
  });

  it('reads method, headers, JSON body and turns credentials into secrets', () => {
    const r = fromCurl(`curl -X POST 'https://api.example.com/v1/items?x=1' -H 'Content-Type: application/json' -H 'Authorization: Bearer abc.def' -H 'X-Api-Key: k123' --data-raw '{"name":"widget"}'`);
    const s = r.steps[0];
    expect(s.method).toBe('POST');
    expect(s.url).toBe('https://api.example.com/v1/items?x=1');
    expect(s.body).toEqual({ mode: 'json', text: '{\n  "name": "widget"\n}' });
    expect(s.auth).toMatchObject({ type: 'apikey', name: 'X-Api-Key', secret: 'API_KEY' });
    expect(r.secrets).toEqual([{ name: 'TOKEN', value: 'abc.def' }, { name: 'API_KEY', value: 'k123' }]);
    expect(s.headers.map((h) => h.name)).toEqual(['Content-Type']);
    expect(s.name).toBe('POST /v1/items');
  });

  it('handles -u, -G with data, forms, --json, --url= and bare hosts', () => {
    const basic = fromCurl('curl -u me:pw example.com/a');
    expect(basic.steps[0]).toMatchObject({ url: 'http://example.com/a', method: 'GET', auth: { type: 'basic', username: 'me', secret: 'BASIC_PASSWORD' } });
    expect(basic.secrets).toEqual([{ name: 'BASIC_PASSWORD', value: 'pw' }]);
    expect(fromCurl('curl -G https://example.com/s -d q=a -d n=2').steps[0]).toMatchObject({ method: 'GET', url: 'https://example.com/s?q=a&n=2' });
    expect(fromCurl('curl https://example.com/f -F a=1 -F b=2').steps[0]).toMatchObject({ method: 'POST', body: { mode: 'form', form: [{ name: 'a', value: '1' }, { name: 'b', value: '2' }] } });
    expect(fromCurl(`curl --json '{"a":1}' --url=https://example.com/j`).steps[0]).toMatchObject({ method: 'POST', url: 'https://example.com/j', body: { mode: 'json' } });
    expect(fromCurl('curl -sSX PUT https://example.com/p').steps[0].method).toBe('PUT');
    expect(fromCurl('curl -I https://example.com').steps[0].method).toBe('HEAD');
    const other = fromCurl(`curl https://example.com -H 'Authorization: Digest abc'`);
    expect(other.steps[0].headers).toEqual([{ name: 'Authorization', value: '{{AUTHORIZATION}}' }]);
    expect(other.secrets[0].name).toBe('AUTHORIZATION');
  });
});

const OPENAPI_YAML = `
openapi: 3.0.3
info: { title: Pets, version: "1" }
servers:
  - url: https://{env}.example.com/v1
    variables: { env: { default: api } }
security: [ { bearer: [] } ]
components:
  securitySchemes:
    bearer: { type: http, scheme: bearer }
    key: { type: apiKey, in: header, name: X-Key }
  schemas:
    Pet:
      type: object
      properties:
        id: { type: integer }
        name: { type: string, example: Rex }
        born: { type: string, format: date }
        tags: { type: array, items: { type: string } }
        owner: { $ref: '#/components/schemas/Pet' }
paths:
  /pets:
    get:
      operationId: listPets
      tags: [pets]
      parameters: [ { name: limit, in: query, required: true, schema: { type: integer, example: 5 } } ]
      responses: { "200": { description: ok } }
    post:
      operationId: createPet
      security: [ { key: [] } ]
      requestBody: { content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
      responses: { "201": { description: created } }
  /pets/{petId}:
    parameters: [ { name: petId, in: path, required: true, schema: { type: string }, example: p1 } ]
    get: { operationId: getPet, responses: { "200": { description: ok } } }
`;

describe('OpenAPI 3', () => {
  it('lists operations and builds steps with BASE_URL, path variables, samples and auth', () => {
    const doc = parseOpenApi(OPENAPI_YAML);
    const ops = listOperations(doc);
    expect(ops.map((o) => o.id)).toEqual(['GET /pets', 'POST /pets', 'GET /pets/{petId}']);
    const r = fromOpenApi(doc, ops.map((o) => o.id));
    expect(r.env).toEqual([{ name: 'BASE_URL', value: 'https://api.example.com/v1' }, { name: 'PETID', value: 'p1' }]);
    expect(r.steps[0]).toMatchObject({ name: 'listPets', url: '{{BASE_URL}}/pets', query: [{ name: 'limit', value: '5' }], auth: { type: 'bearer', secret: 'TOKEN' }, checks: [{ type: 'status', value: '200' }] });
    const body = JSON.parse((r.steps[1].body as { text: string }).text);
    expect(body).toMatchObject({ id: 0, name: 'Rex', born: '2026-01-01', tags: ['string'] });
    expect(r.steps[1].auth).toMatchObject({ type: 'apikey', name: 'X-Key', in: 'header' });
    expect(r.steps[2].url).toBe('{{BASE_URL}}/pets/{{PETID}}');
    expect(r.secrets.map((s) => s.name).sort()).toEqual(['API_KEY', 'TOKEN']);
    const spec = newSpec('scenario');
    spec.steps = r.steps; spec.env = r.env;
    transformSync(generateScript(spec), { loader: 'js', format: 'esm' });
  });

  it('reads JSON too, and refuses Swagger 2', () => {
    expect(listOperations(parseOpenApi(JSON.stringify({ openapi: '3.1.0', paths: { '/a': { delete: {} } } })))).toHaveLength(1);
    expect(() => parseOpenApi(JSON.stringify({ swagger: '2.0', paths: {} }))).toThrow();
  });
});

describe('Postman v2.1', () => {
  it('walks folders, maps {{vars}}, bodies and auth', () => {
    const col = {
      info: { name: 'Demo', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      variable: [{ key: 'baseUrl', value: 'https://example.com' }],
      auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}' }] },
      item: [
        { name: 'Users', item: [
          { name: 'List', request: { method: 'GET', url: { raw: '{{baseUrl}}/users?page=1', query: [{ key: 'page', value: '1' }, { key: 'off', value: '1', disabled: true }] } } },
          { name: 'Create', request: { method: 'POST', header: [{ key: 'X-Req', value: '{{reqId}}' }], url: '{{baseUrl}}/users', body: { mode: 'raw', raw: '{"n":"{{name}}"}', options: { raw: { language: 'json' } } } } },
        ] },
        { name: 'Login', request: { method: 'POST', url: '{{baseUrl}}/login', auth: { type: 'basic', basic: [{ key: 'username', value: 'u' }, { key: 'password', value: 'p' }] }, body: { mode: 'urlencoded', urlencoded: [{ key: 'a', value: '1' }] } } },
        { name: 'GQL', request: { method: 'POST', url: '{{baseUrl}}/graphql', body: { mode: 'graphql', graphql: { query: '{ me { id } }' } } } },
      ],
    };
    const r = fromPostman(JSON.stringify(col));
    expect(r.env).toEqual([{ name: 'baseUrl', value: 'https://example.com' }]);
    expect(r.steps.map((s) => s.name)).toEqual(['Users / List', 'Users / Create', 'Login', 'GQL']);
    expect(r.steps[0]).toMatchObject({ url: '{{baseUrl}}/users', query: [{ name: 'page', value: '1' }], auth: { type: 'bearer' } });
    expect(r.steps[1]).toMatchObject({ headers: [{ name: 'X-Req', value: '{{reqId}}' }], body: { mode: 'json', text: '{"n":"{{name}}"}' } });
    expect(r.steps[2]).toMatchObject({ auth: { type: 'basic', username: 'u' }, body: { mode: 'form' } });
    expect(r.steps[3].body).toMatchObject({ mode: 'graphql' });
    expect(r.secrets).toEqual([{ name: 'TOKEN', value: '' }, { name: 'BASIC_PASSWORD', value: 'p' }]);
    expect(() => fromPostman('{"a":1}')).toThrow();
  });
});

describe('HAR', () => {
  it('keeps API calls, drops static files and cookies, turns gaps into think time', () => {
    const har = { log: { entries: [
      { startedDateTime: '2026-01-01T00:00:00.000Z', time: 100, request: { method: 'GET', url: 'https://example.com/api/a', headers: [{ name: ':authority', value: 'x' }, { name: 'Cookie', value: 'c' }, { name: 'Authorization', value: 'Bearer s3cret' }, { name: 'Accept', value: '*/*' }] }, response: { status: 200, content: { mimeType: 'application/json' } } },
      { startedDateTime: '2026-01-01T00:00:00.200Z', time: 5, request: { method: 'GET', url: 'https://example.com/logo.png', headers: [] }, response: { status: 200, content: { mimeType: 'image/png' } } },
      { startedDateTime: '2026-01-01T00:00:03.100Z', time: 50, request: { method: 'POST', url: 'https://example.com/api/b', headers: [], postData: { mimeType: 'application/json', text: '{"x":1}' } }, response: { status: 201 } },
    ] } };
    const r = fromHar(JSON.stringify(har));
    expect(r.steps.map((s) => s.name)).toEqual(['GET /api/a', 'POST /api/b']);
    expect(r.steps[0].headers).toEqual([{ name: 'Authorization', value: '{{AUTHORIZATION}}' }, { name: 'Accept', value: '*/*' }]);
    expect(r.steps[0].think).toEqual({ min: 3, max: 3 });
    expect(r.steps[1].checks).toEqual([{ type: 'status', value: '201' }]);
    expect(r.secrets).toEqual([{ name: 'AUTHORIZATION', value: 'Bearer s3cret' }]);
    expect(fromHar(JSON.stringify(har), { skipStatic: false, thinkTime: false }).steps).toHaveLength(3);
    expect(() => fromHar('{}')).toThrow();
  });
});

describe('k6 scripts', () => {
  it('recognises k6 scripts and reads back builder state', () => {
    expect(looksLikeK6(`import http from 'k6/http';`)).toBe(true);
    expect(looksLikeK6(`const k6 = require("k6");`)).toBe(true);
    expect(looksLikeK6(`import x from 'k6-utils';`)).toBe(false);
    const spec = newSpec('http');
    expect(fromK6Script(generateScript(spec))).toEqual(spec);
    expect(fromK6Script(`import http from 'k6/http'; export default () => http.get('https://example.com');`)).toBeNull();
  });
});
