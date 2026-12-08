/** REST API Tester import and export converters: OpenAPI, Swagger, HAR, Postman, Insomnia, cURL. */
import { describe, expect, it } from 'vitest';
import { load as yamlLoad } from 'js-yaml';
import { defaultState, type RequestState, type Row } from '@/api/rest-model';
import type { LocalCollection } from '@/api/rest-io';
import { detectFormat, exportOpenApi, exportPostman, groupImported, importAny, splitCurlCommands, toYaml, type ImportRequest, type ImportResult } from '@/api/rest-import';

/* ---------------------------------------- fixtures ---------------------------------------- */

const PETSTORE_YAML = `openapi: 3.0.3
info:
  title: Petstore
  version: 1.0.0
servers:
  - url: https://{region}.petstore.example/{version}
    variables:
      region: { default: eu }
      version: { default: v2 }
security:
  - bearerAuth: []
tags:
  - name: pets
paths:
  /pets:
    get:
      operationId: listPets
      summary: List pets
      tags: [pets, search]
      security: []
      parameters:
        - name: limit
          in: query
          required: true
          schema: { type: integer, default: 20 }
        - name: status
          in: query
          schema: { type: string, enum: [available, sold] }
        - name: X-Request-Id
          in: header
          example: req-1
          schema: { type: string }
      responses:
        '200':
          description: A list of pets
          content:
            application/json:
              schema:
                type: array
                items: { $ref: '#/components/schemas/Pet' }
    post:
      operationId: createPet
      tags: [pets]
      requestBody:
        required: true
        content:
          application/xml:
            schema: { $ref: '#/components/schemas/NewPet' }
          application/json:
            schema: { $ref: '#/components/schemas/NewPet' }
      responses:
        '400': { description: Bad input }
        '201': { description: Created }
  /pets/{petId}:
    parameters:
      - name: petId
        in: path
        required: true
        schema: { type: integer }
        example: 7
    get:
      summary: Get a pet
      tags: [pets]
      security:
        - apiKeyAuth: []
      responses:
        '200': { description: The pet }
    delete:
      tags: [pets]
      security:
        - oauth: [pets:write]
      responses:
        '204': { description: Removed }
  /pets/{petId}/photo:
    post:
      summary: Upload a photo
      requestBody:
        content:
          multipart/form-data:
            schema:
              type: object
              properties:
                caption: { type: string, example: Front view }
                file: { type: string, format: binary }
      security:
        - basicAuth: []
      responses:
        '200': { description: Stored }
  /login:
    post:
      summary: Log in
      security:
        - digest: []
      requestBody:
        content:
          application/x-www-form-urlencoded:
            schema:
              type: object
              properties:
                user: { type: string, example: ada }
                remember: { type: boolean }
      responses:
        default: { description: Anything }
components:
  securitySchemes:
    bearerAuth: { type: http, scheme: bearer }
    basicAuth: { type: http, scheme: basic }
    digest: { type: http, scheme: digest }
    apiKeyAuth: { type: apiKey, in: query, name: api_key }
    oauth:
      type: oauth2
      flows:
        authorizationCode:
          authorizationUrl: https://auth.petstore.example/authorize
          tokenUrl: https://auth.petstore.example/token
          scopes: { 'pets:read': Read, 'pets:write': Write }
  schemas:
    NewPet:
      type: object
      required: [name]
      properties:
        name: { type: string, example: Rex }
        age: { type: integer, minimum: 0 }
    Pet:
      allOf:
        - $ref: '#/components/schemas/NewPet'
        - type: object
          properties:
            id: { type: integer, readOnly: true }
`;

const SWAGGER_JSON = JSON.stringify({
  swagger: '2.0', info: { title: 'Orders', version: '1' }, host: 'orders.example', basePath: '/api', schemes: ['https', 'http'],
  securityDefinitions: { key: { type: 'apiKey', in: 'header', name: 'X-Auth' }, app: { type: 'oauth2', flow: 'application', tokenUrl: 'https://orders.example/token', scopes: { read: 'Read' } } },
  security: [{ key: [] }],
  paths: {
    '/orders/{orderId}': {
      put: {
        operationId: 'replaceOrder', consumes: ['application/json'], security: [{ app: ['read'] }],
        parameters: [
          { name: 'orderId', in: 'path', required: true, type: 'string', 'x-example': 'ord_1' },
          { name: 'body', in: 'body', schema: { $ref: '#/definitions/Order' } },
        ],
        responses: { 200: { description: 'ok', schema: { $ref: '#/definitions/Order' } } },
      },
    },
    '/orders': {
      post: {
        consumes: ['application/x-www-form-urlencoded'],
        parameters: [{ name: 'sku', in: 'formData', type: 'string', required: true }, { name: 'qty', in: 'formData', type: 'integer' }],
        responses: { 201: { description: 'made' } },
      },
    },
  },
  definitions: { Order: { type: 'object', properties: { sku: { type: 'string' }, qty: { type: 'integer', example: 2 } } } },
});

const HAR = JSON.stringify({
  log: {
    version: '1.2', creator: { name: 'test', version: '1' },
    pages: [{ id: 'page_1', title: 'Shop home', startedDateTime: '2024-01-01T00:00:00Z', pageTimings: {} }],
    entries: [
      {
        pageref: 'page_1',
        request: {
          method: 'GET', url: 'https://shop.example/api/items?page=2&access_token=HAR-QUERY-SECRET', httpVersion: 'HTTP/2',
          headers: [
            { name: ':authority', value: 'shop.example' }, { name: ':method', value: 'GET' }, { name: 'accept', value: 'application/json' },
            { name: 'accept-encoding', value: 'gzip, br' }, { name: 'cookie', value: 'sid=HAR-COOKIE-SECRET; theme=dark' },
            { name: 'authorization', value: 'Bearer HAR-BEARER-SECRET' }, { name: 'sec-fetch-mode', value: 'cors' }, { name: 'x-trace', value: 'abc' },
          ],
          queryString: [{ name: 'page', value: '2' }], cookies: [{ name: 'sid', value: 'HAR-COOKIE-SECRET' }],
        },
        response: { status: 200, content: { text: '{"token":"HAR-RESPONSE-SECRET"}' } },
      },
      {
        request: {
          method: 'POST', url: 'https://auth.example/login',
          headers: [{ name: 'Host', value: 'auth.example' }, { name: 'Content-Length', value: '52' }, { name: 'Content-Type', value: 'application/json' }, { name: 'Connection', value: 'keep-alive' }],
          postData: { mimeType: 'application/json', text: '{"user":"ada","password":"HAR-BODY-SECRET","keep":true}' },
        },
      },
      {
        request: {
          method: 'POST', url: 'https://auth.example/form', headers: [{ name: 'content-type', value: 'application/x-www-form-urlencoded' }, { name: 'authorization', value: `Basic ${btoa('ada:HAR-BASIC-SECRET')}` }],
          postData: { mimeType: 'application/x-www-form-urlencoded', text: 'a=1&client_secret=HAR-FORM-SECRET', params: [{ name: 'a', value: '1' }, { name: 'client_secret', value: 'HAR-FORM-SECRET' }] },
        },
      },
      {
        request: {
          method: 'POST', url: 'https://auth.example/upload', headers: [{ name: 'content-type', value: 'multipart/form-data; boundary=x' }],
          postData: { mimeType: 'multipart/form-data; boundary=x', params: [{ name: 'note', value: 'hello' }, { name: 'doc', fileName: 'a.pdf', contentType: 'application/pdf' }] },
        },
      },
      { request: { method: 'GET', url: 'data:text/plain,hi', headers: [] } },
    ],
  },
});

const POSTMAN = {
  info: { name: 'Shop API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{accessToken}}', type: 'string' }] },
  event: [{ listen: 'prerequest', script: { type: 'text/javascript', exec: ['pm.collectionVariables.set("started", Date.now());'] } }],
  variable: [{ key: 'host', value: 'https://shop.example' }, { key: 'apiToken', value: 'PM-VARIABLE-SECRET' }, { key: 'accessToken', value: '', type: 'secret' }],
  item: [
    {
      name: 'Users',
      event: [{ listen: 'test', script: { exec: 'pm.test("fast", () => pm.expect(pm.response.responseTime).to.be.below(900));' } }],
      item: [
        {
          name: 'Get user',
          event: [
            { listen: 'prerequest', script: { exec: ['const id = pm.environment.get("userId");', 'pm.request.headers.add({ key: "X-Id", value: id });'] } },
            { listen: 'test', script: { exec: ['pm.test("ok", function () {', '  pm.expect(pm.response.json().id).to.eql(1);', '});'] } },
          ],
          request: {
            method: 'GET',
            header: [{ key: 'Accept', value: 'application/json' }, { key: 'X-Api-Key', value: 'PM-HEADER-SECRET' }, { key: 'X-Off', value: '1', disabled: true }],
            url: { raw: '{{host}}/users/:userId?expand=team', host: ['{{host}}'], path: ['users', ':userId'], query: [{ key: 'expand', value: 'team' }], variable: [{ key: 'userId', value: '42' }] },
          },
          response: [{ name: 'Example', code: 200 }],
        },
        {
          name: 'Admin',
          item: [{
            name: 'Delete user',
            protocolProfileBehavior: { followRedirects: false },
            request: { method: 'DELETE', header: [], auth: { type: 'basic', basic: [{ key: 'username', value: 'root' }, { key: 'password', value: 'PM-BASIC-SECRET' }] }, url: '{{host}}/users/9' },
          }],
        },
      ],
    },
    {
      name: 'Token',
      request: {
        method: 'POST', header: [],
        auth: { type: 'oauth2', oauth2: [{ key: 'grant_type', value: 'authorization_code_with_pkce' }, { key: 'accessTokenUrl', value: 'https://id.example/token' }, { key: 'authUrl', value: 'https://id.example/authorize' }, { key: 'clientId', value: 'web' }, { key: 'clientSecret', value: 'PM-CLIENT-SECRET' }, { key: 'scope', value: 'openid' }, { key: 'redirect_uri', value: 'http://localhost/cb' }] },
        body: { mode: 'graphql', graphql: { query: 'query Me { me { id } }', variables: '{"a":1}', operationName: 'Me' } },
        url: { raw: 'https://shop.example/graphql' },
      },
    },
  ],
};

const POSTMAN_ENV = { id: 'x', name: 'Staging', values: [{ key: 'host', value: 'https://staging.example', enabled: true, type: 'default' }, { key: 'pw', value: 'PM-ENV-SECRET', enabled: true, type: 'secret' }, { key: 'old', value: '1', enabled: false }], _postman_variable_scope: 'environment' };

const INSOMNIA = {
  _type: 'export', __export_format: 4, __export_source: 'insomnia.desktop.app:v2023.5.8',
  resources: [
    { _id: 'wrk_1', _type: 'workspace', parentId: null, name: 'Billing' },
    { _id: 'fld_1', _type: 'request_group', parentId: 'wrk_1', name: 'Invoices', metaSortKey: 1 },
    { _id: 'fld_2', _type: 'request_group', parentId: 'fld_1', name: 'Drafts', metaSortKey: 5 },
    {
      _id: 'req_1', _type: 'request', parentId: 'fld_1', name: 'List invoices', method: 'GET', url: '{{ _.base_url }}/invoices?limit=5', metaSortKey: 1,
      headers: [{ name: 'X-Tenant', value: "{{ _['tenant-id'] }}" }, { name: 'X-Old', value: 'y', disabled: true }],
      parameters: [{ name: 'state', value: '{{ state }}' }, { name: 'api_key', value: 'INS-PARAM-SECRET' }],
      body: {}, authentication: { type: 'bearer', token: '{{ _.auth.token }}' },
    },
    {
      _id: 'req_2', _type: 'request', parentId: 'fld_2', name: 'Create draft', method: 'POST', url: '{{ _.base_url }}/invoices/:invoiceId/drafts',
      pathParameters: [{ name: 'invoiceId', value: 'inv_1' }],
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      body: { mimeType: 'application/json', text: '{"customer":"{{ _.customer }}","at":"{% now \'iso-8601\' %}"}' },
      authentication: { type: 'basic', username: 'svc', password: 'INS-BASIC-SECRET' },
      preRequestScript: 'insomnia.environment.set("t", Date.now());', afterResponseScript: 'insomnia.test("ok", () => insomnia.expect(insomnia.response.code).to.eql(201));',
    },
    {
      _id: 'req_3', _type: 'request', parentId: 'wrk_1', name: 'Pay', method: 'POST', url: 'https://pay.example/charge', metaSortKey: 9,
      body: { mimeType: 'application/x-www-form-urlencoded', params: [{ name: 'amount', value: '10' }, { name: 'memo', value: 'x', disabled: true }] },
      authentication: { type: 'oauth2', grantType: 'client_credentials', accessTokenUrl: 'https://pay.example/token', clientId: 'cid', clientSecret: 'INS-CLIENT-SECRET', scope: 'pay', credentialsInBody: true, audience: 'pay-api' },
    },
    {
      _id: 'req_4', _type: 'request', parentId: 'wrk_1', name: 'Query', method: 'POST', url: 'https://pay.example/graphql', metaSortKey: 10,
      body: { mimeType: 'application/graphql', text: '{"query":"query Q($id: ID!) { node(id: $id) { id } }","variables":{"id":"1"},"operationName":"Q"}' },
      authentication: { type: 'iam', accessKeyId: 'AKIA-INS-SECRET', secretAccessKey: 'INS-AWS-SECRET', region: 'eu-west-1', service: 's3' },
    },
    {
      _id: 'req_5', _type: 'request', parentId: 'wrk_1', name: 'Upload', method: 'POST', url: 'https://pay.example/files', metaSortKey: 11,
      body: { mimeType: 'multipart/form-data', params: [{ name: 'label', value: 'a' }, { name: 'file', type: 'file', fileName: '/tmp/a.png' }] },
      authentication: { type: 'apikey', key: 'X-Key', value: 'INS-APIKEY-SECRET', addTo: 'queryParams' },
    },
    { _id: 'env_base', _type: 'environment', parentId: 'wrk_1', name: 'Base Environment', data: { base_url: 'https://billing.example', auth: { token: 'INS-ENV-SECRET', realm: 'main' }, state: 'open' } },
    { _id: 'env_prod', _type: 'environment', parentId: 'env_base', name: 'Production', data: { base_url: 'https://billing.prod.example' } },
    { _id: 'jar_1', _type: 'cookie_jar', parentId: 'wrk_1', cookies: [{ key: 'sid', value: 'INS-COOKIE-SECRET' }] },
    { _id: 'spc_1', _type: 'api_spec', parentId: 'wrk_1', contents: '' },
  ],
};

const INSOMNIA_V5 = `type: collection.insomnia.rest/5.0
name: Notes
meta:
  id: wrk_n
collection:
  - name: Notes
    meta: { id: fld_a, sortKey: 1 }
    children:
      - url: "{{ _.base }}/notes"
        name: List notes
        meta: { id: req_a, sortKey: 1 }
        method: GET
        headers:
          - name: Accept
            value: application/json
        authentication:
          type: bearer
          token: V5-BEARER-SECRET
        scripts:
          preRequest: ""
          afterResponse: insomnia.test("ok", () => {});
environments:
  name: Base Environment
  data:
    base: https://notes.example
  subEnvironments:
    - name: Local
      data:
        base: http://localhost:4000
`;

const CURLS = `#!/bin/sh
# list
curl https://api.example/items?limit=3 \\
  -H 'Accept: application/json' \\
  -H 'Authorization: Bearer CURL-BEARER-SECRET'

curl -X POST https://api.example/items -u ada:CURL-BASIC-SECRET \\
  -H "Content-Type: application/json" -H 'Cookie: sid=CURL-COOKIE-SECRET' \\
  --data-raw '{"name":"a"}'
curl https://api.example/me -H "Authorization: Bearer $API_TOKEN"
`;

/* ---------------------------------------- helpers ---------------------------------------- */

const SECRET = /[A-Z0-9]+(-[A-Z]+)*-SECRET/g;
const leaked = (value: unknown) => JSON.stringify(value).match(SECRET) ?? [];
const filled = (list: Row[]) => list.filter((r) => r.key || r.value).map((r) => [r.key, r.value, r.enabled] as const);
const byName = (r: ImportResult, name: string) => { const hit = r.collection.requests.find((x) => x.name === name); if (!hit) throw new Error(`no request "${name}"`); return hit; };
const req = (r: ImportResult, name: string) => byName(r, name).request as ImportRequest;
const folderOf = (r: ImportResult, name: string) => r.collection.folders.find((f) => f.id === byName(r, name).folderId)?.name;
const vars = (r: ImportResult, i = 0) => Object.fromEntries(r.environments[i].vars.map((v) => [v.key, v.value]));
/** A request without ids and blank rows, for comparing before and after a round trip. */
const shape = (s: RequestState) => {
  const strip = (list: Row[]) => list.filter((r) => r.key || r.value).map(({ id: _id, ...rest }) => rest);
  return { ...s, params: strip(s.params), headers: strip(s.headers), form: strip(s.form), multipart: strip(s.multipart), tests: s.tests.map(({ id: _id, ...rest }) => rest) };
};
const row = (key: string, value: string, extra: Partial<Row> = {}): Row => ({ id: `r${Math.random()}`, key, value, enabled: true, ...extra });
const state = (patch: Partial<ImportRequest>): ImportRequest => ({ ...defaultState(), ...patch });

/* ---------------------------------------- tests ---------------------------------------- */

describe('detectFormat', () => {
  it('recognises each format from its content', () => {
    expect(detectFormat(PETSTORE_YAML)).toBe('openapi3');
    expect(detectFormat(PETSTORE_YAML, 'anything.txt')).toBe('openapi3');
    expect(detectFormat(SWAGGER_JSON)).toBe('swagger2');
    expect(detectFormat(toYaml(JSON.parse(SWAGGER_JSON)))).toBe('swagger2');
    expect(detectFormat(HAR, 'x.json')).toBe('har');
    expect(detectFormat(JSON.stringify(POSTMAN))).toBe('postman-collection');
    expect(detectFormat(JSON.stringify(POSTMAN_ENV))).toBe('postman-environment');
    expect(detectFormat(JSON.stringify({ name: 'Globals', values: [], _postman_variable_scope: 'globals' }))).toBe('postman-environment');
    expect(detectFormat(JSON.stringify(INSOMNIA))).toBe('insomnia');
    expect(detectFormat(INSOMNIA_V5)).toBe('insomnia');
    expect(detectFormat(CURLS)).toBe('curl');
    expect(detectFormat('curl -H "a: b" https://x.test')).toBe('curl');
    expect(detectFormat('echo start\ncurl https://x.test\n', 'run.sh')).toBe('curl');
  });
  it('returns unknown for anything else', () => {
    expect(detectFormat('')).toBe('unknown');
    expect(detectFormat('{"a":1}')).toBe('unknown');
    expect(detectFormat('just some words')).toBe('unknown');
    expect(detectFormat('{not json')).toBe('unknown');
  });
  it('importAny explains bad input in plain words', () => {
    expect(() => importAny('  ')).toThrow('The file is empty.');
    expect(() => importAny('{"a":1}')).toThrow(/format was not recognised/);
    expect(() => importAny('{"openapi":"3.0.0","info":{}}')).toThrow(/no "paths"/);
    expect(() => importAny(JSON.stringify({ _type: 'export', __export_format: 3, resources: [] }))).toThrow(/Insomnia v4/);
    expect(() => importAny('type: spec.insomnia.rest/5.0\nname: x\n')).toThrow(/Insomnia v4/);
    expect(() => importAny('curl -X POST')).toThrow(/no URL/);
    expect(() => importAny(JSON.stringify({ log: { entries: [] } }))).toThrow(/no http or https requests/);
  });
});

describe('OpenAPI 3 import', () => {
  const r = importAny(PETSTORE_YAML, 'petstore.yaml');
  it('makes a folder per first tag and names requests', () => {
    expect(r.format).toBe('openapi3');
    expect(r.name).toBe('Petstore');
    expect(r.collection.folders.map((f) => f.name)).toEqual(['pets', 'General']);
    expect(r.collection.requests.map((x) => x.name)).toEqual(['List pets', 'createPet', 'Get a pet', 'DELETE /pets/{petId}', 'Upload a photo', 'Log in']);
    expect(folderOf(r, 'List pets')).toBe('pets');
    expect(folderOf(r, 'Log in')).toBe('General');
  });
  it('builds the URL from {{baseUrl}} and path variables, with an environment', () => {
    expect(req(r, 'Get a pet').url).toBe('{{baseUrl}}/pets/{{petId}}');
    expect(r.environments).toHaveLength(1);
    expect(r.environments[0].name).toBe('Petstore');
    expect(vars(r)).toMatchObject({ baseUrl: 'https://eu.petstore.example/v2', petId: '7' });
  });
  it('turns parameters into rows: required enabled, optional disabled', () => {
    const list = req(r, 'List pets');
    expect(filled(list.params)).toEqual([['limit', '20', true], ['status', 'available', false]]);
    expect(list.url).toBe('{{baseUrl}}/pets?limit=20');
    expect(filled(list.headers)).toEqual([['X-Request-Id', 'req-1', false], ['Accept', 'application/json', true]]);
    expect(list.bodyType).toBe('none');
  });
  it('prefers the JSON body and fills it from the schema', () => {
    const create = req(r, 'createPet');
    expect(create.bodyType).toBe('json');
    expect(JSON.parse(create.bodyContent)).toEqual({ name: 'Rex', age: 0 });
    const upload = req(r, 'Upload a photo');
    expect(upload.bodyType).toBe('multipart');
    expect(upload.multipart.filter((m) => m.key).map((m) => [m.key, m.value, m.kind])).toEqual([['caption', 'Front view', 'text'], ['file', '', 'file']]);
    const login = req(r, 'Log in');
    expect(login.bodyType).toBe('form');
    expect(filled(login.form)).toEqual([['user', 'ada', true], ['remember', 'true', true]]);
  });
  it('maps security schemes to the Auth tab with variable references', () => {
    expect(req(r, 'List pets').authType).toBe('none');
    expect(req(r, 'createPet').authType).toBe('bearer');
    expect(r.authRefs[byName(r, 'createPet').id]).toEqual({ token: '{{token}}' });
    const get = req(r, 'Get a pet');
    expect([get.authType, get.authMeta.keyName, get.authMeta.keyIn]).toEqual(['apikey', 'api_key', 'query']);
    const del = req(r, 'DELETE /pets/{petId}');
    expect(del.authType).toBe('oauth2');
    expect(del.authMeta).toMatchObject({ grant: 'authorization_code', tokenUrl: 'https://auth.petstore.example/token', authUrl: 'https://auth.petstore.example/authorize', scope: 'pets:write', clientId: '{{clientId}}' });
    const upload = req(r, 'Upload a photo');
    expect([upload.authType, upload.authMeta.username]).toEqual(['basic', '{{username}}']);
    expect(r.authRefs[byName(r, 'Upload a photo').id]).toEqual({ password: '{{password}}' });
    expect(req(r, 'Log in').authType).toBe('none');
    expect(r.notes.join('\n')).toMatch(/"digest" \(http digest\) has no matching Auth type/);
    expect(r.environments[0].vars.filter((v) => v.secret).map((v) => v.key).sort()).toEqual(['apiKey', 'clientSecret', 'password', 'token']);
    expect(r.secrets).toBe(0);
  });
  it('adds a status test for the first documented 2xx code', () => {
    expect(req(r, 'createPet').tests.map((t) => [t.type, t.expected, t.enabled])).toEqual([['status', '201', true]]);
    expect(req(r, 'DELETE /pets/{petId}').tests[0].expected).toBe('204');
    expect(req(r, 'Log in').tests).toEqual([]);
  });
  it('uses an XML body when that is the only media type', () => {
    const spec = { openapi: '3.1.0', info: { title: 'X' }, paths: { '/a': { put: { requestBody: { content: { 'application/xml': { schema: { type: 'object', xml: { name: 'pet' }, properties: { name: { type: 'string', example: 'R&D' } } } } } }, responses: { '2XX': { description: 'ok' } } } } } };
    const x = importAny(JSON.stringify(spec));
    const put = req(x, 'PUT /a');
    expect(put.bodyType).toBe('xml');
    expect(put.bodyContent).toBe('<pet>\n  <name>R&amp;D</name>\n</pet>');
    expect(put.tests[0].expected).toBe('2xx');
    expect(x.notes.join('\n')).toMatch(/names no server/);
  });
});

describe('Swagger 2 import', () => {
  const r = importAny(SWAGGER_JSON);
  it('reads host, base path, bodies and security definitions', () => {
    expect(r.format).toBe('swagger2');
    expect(vars(r)).toMatchObject({ baseUrl: 'https://orders.example/api', orderId: 'ord_1' });
    const put = req(r, 'replaceOrder');
    expect(put.url).toBe('{{baseUrl}}/orders/{{orderId}}');
    expect(JSON.parse(put.bodyContent)).toEqual({ sku: 'string', qty: 2 });
    expect(put.authType).toBe('oauth2');
    expect(put.authMeta).toMatchObject({ grant: 'client_credentials', tokenUrl: 'https://orders.example/token', scope: 'read' });
    const post = req(r, 'POST /orders');
    expect(folderOf(r, 'POST /orders')).toBe('General');
    expect(post.bodyType).toBe('form');
    expect(filled(post.form).map(([k]) => k)).toEqual(['sku', 'qty']);
    expect([post.authType, post.authMeta.keyName, post.authMeta.keyIn]).toEqual(['apikey', 'X-Auth', 'header']);
    expect(post.tests[0].expected).toBe('201');
  });
});

describe('HAR import', () => {
  const r = importAny(HAR, 'session.har');
  it('makes one request per http entry, in a folder per page or host', () => {
    expect(r.format).toBe('har');
    expect(r.name).toBe('session');
    expect(r.collection.requests.map((x) => x.name)).toEqual(['GET /api/items', 'POST /login', 'POST /form', 'POST /upload']);
    expect(r.collection.folders.map((f) => f.name)).toEqual(['Shop home', 'auth.example']);
    expect(r.notes.join('\n')).toMatch(/1 entry without an http or https address was skipped/);
  });
  it('drops pseudo, hop-by-hop and browser-managed headers', () => {
    expect(filled(req(r, 'GET /api/items').headers)).toEqual([['accept', 'application/json', true], ['x-trace', 'abc', true]]);
    expect(filled(req(r, 'POST /login').headers)).toEqual([]);
  });
  it('keeps the query string and detects bodies', () => {
    const get = req(r, 'GET /api/items');
    expect(filled(get.params)).toEqual([['page', '2', true], ['access_token', '', true]]);
    expect(get.url).toBe('https://shop.example/api/items?page=2&access_token=');
    expect(get.authType).toBe('bearer');
    const login = req(r, 'POST /login');
    expect(login.bodyType).toBe('json');
    expect(JSON.parse(login.bodyContent)).toEqual({ user: 'ada', password: '', keep: true });
    const form = req(r, 'POST /form');
    expect(form.bodyType).toBe('form');
    expect(filled(form.form)).toEqual([['a', '1', true], ['client_secret', '', true]]);
    expect([form.authType, form.authMeta.username]).toEqual(['basic', 'ada']);
    const upload = req(r, 'POST /upload');
    expect(upload.multipart.filter((m) => m.key).map((m) => [m.key, m.value, m.kind, m.fileName])).toEqual([['note', 'hello', 'text', undefined], ['doc', '', 'file', 'a.pdf']]);
    expect(filled(upload.headers)).toEqual([]);
  });
  it('counts the secrets it dropped', () => {
    // cookie, bearer token, access_token in the query, password in the JSON body, basic password, client_secret form field
    expect(r.secrets).toBe(6);
    expect(r.notes.at(-1)).toMatch(/6 secret values in the file were not imported/);
  });
});

describe('Postman collection import', () => {
  const r = importAny(JSON.stringify(POSTMAN), 'Shop.postman_collection.json');
  it('keeps folders, requests and what fromPostman reads', () => {
    expect(r.format).toBe('postman-collection');
    expect(r.name).toBe('Shop API');
    expect(r.collection.folders.map((f) => f.name)).toEqual(['Users', 'Users / Admin']);
    expect(r.collection.requests.map((x) => x.name)).toEqual(['Get user', 'Delete user', 'Token']);
    expect(folderOf(r, 'Delete user')).toBe('Users / Admin');
    expect(filled(req(r, 'Get user').headers)).toEqual([['Accept', 'application/json', true], ['X-Api-Key', '', true], ['X-Off', '1', false]]);
  });
  it('carries collection variables into an environment and path variables into it', () => {
    expect(r.environments.map((e) => e.name)).toEqual(['Shop API variables']);
    expect(r.environments[0].vars).toEqual([{ key: 'host', value: 'https://shop.example' }, { key: 'apiToken', value: '', secret: true }, { key: 'accessToken', value: '', secret: true }, { key: 'userId', value: '42' }]);
    expect(req(r, 'Get user').url).toBe('{{host}}/users/{{userId}}?expand=team');
  });
  it('carries scripts over, with collection and folder scripts first', () => {
    const get = req(r, 'Get user');
    expect(get.preScript).toBe('// From the collection "Shop API"\npm.collectionVariables.set("started", Date.now());\n\nconst id = pm.environment.get("userId");\npm.request.headers.add({ key: "X-Id", value: id });');
    expect(get.postScript).toBe('// From the folder "Users"\npm.test("fast", () => pm.expect(pm.response.responseTime).to.be.below(900));\n\npm.test("ok", function () {\n  pm.expect(pm.response.json().id).to.eql(1);\n});');
    expect(req(r, 'Delete user').postScript).toMatch(/^\/\/ From the folder "Users"\n/);
    expect(req(r, 'Token').postScript).toBeFalsy();
    expect(req(r, 'Token').preScript).toMatch(/^\/\/ From the collection "Shop API"\n/);
  });
  it('inherits auth, keeps references and reads the OAuth 2.0 details', () => {
    expect(req(r, 'Get user').authType).toBe('bearer');
    expect(r.authRefs[byName(r, 'Get user').id]).toEqual({ token: '{{accessToken}}' });
    const del = req(r, 'Delete user');
    expect([del.authType, del.authMeta.username, del.options.follow]).toEqual(['basic', 'root', false]);
    expect(r.authRefs[byName(r, 'Delete user').id]).toBeUndefined();
    const token = req(r, 'Token');
    expect(token.authMeta).toMatchObject({ grant: 'authorization_code', usePkce: true, tokenUrl: 'https://id.example/token', authUrl: 'https://id.example/authorize', clientId: 'web', scope: 'openid', redirectUri: 'http://localhost/cb' });
    expect([token.bodyType, token.graphqlQuery, token.graphqlOperation]).toEqual(['graphql', 'query Me { me { id } }', 'Me']);
  });
  it('counts dropped secrets and notes what is not imported', () => {
    // X-Api-Key header, basic password, client secret, apiToken variable
    expect(r.secrets).toBe(4);
    expect(r.notes.join('\n')).toMatch(/1 saved example response was not imported/);
  });
  it('can keep secret variable values when asked', () => {
    const kept = importAny(JSON.stringify(POSTMAN), undefined, { keepSecretVariables: true });
    expect(kept.environments[0].vars[1]).toEqual({ key: 'apiToken', value: 'PM-VARIABLE-SECRET', secret: true });
    expect(leaked(kept.collection)).toEqual([]);
  });
  it('reads a v2.0 collection (string URLs, auth as an object)', () => {
    const v20 = { info: { name: 'Old', schema: 'https://schema.getpostman.com/json/collection/v2.0.0/collection.json' }, item: [{ name: 'Ping', request: { method: 'GET', url: 'https://old.example/ping?x=1', header: [], auth: { type: 'bearer', bearer: { token: '{{tok}}' } } } }] };
    const x = importAny(JSON.stringify(v20));
    expect([req(x, 'Ping').url, req(x, 'Ping').authType]).toEqual(['https://old.example/ping?x=1', 'bearer']);
    expect(x.authRefs[byName(x, 'Ping').id]).toEqual({ token: '{{tok}}' });
    expect(x.environments).toEqual([]);
  });
});

describe('Postman environment import', () => {
  it('reads values and marks secrets', () => {
    const r = importAny(JSON.stringify(POSTMAN_ENV));
    expect(r.format).toBe('postman-environment');
    expect(r.collection).toEqual({ folders: [], requests: [] });
    expect(r.environments).toEqual([{ name: 'Staging', vars: [{ key: 'host', value: 'https://staging.example' }, { key: 'pw', value: '', secret: true }] }]);
    expect(r.secrets).toBe(1);
    expect(r.notes.join('\n')).toMatch(/1 disabled variable was skipped/);
    expect(importAny(JSON.stringify(POSTMAN_ENV), undefined, { keepSecretVariables: true }).environments[0].vars[1]).toEqual({ key: 'pw', value: 'PM-ENV-SECRET', secret: true });
  });
  it('reads the globals variant', () => {
    const r = importAny(JSON.stringify({ values: [{ key: 'a', value: 1, enabled: true }], _postman_variable_scope: 'globals' }));
    expect(r.environments).toEqual([{ name: 'Globals', vars: [{ key: 'a', value: '1' }] }]);
  });
});

describe('Insomnia import', () => {
  const r = importAny(JSON.stringify(INSOMNIA), 'Insomnia_2024.json');
  it('reads groups as "Parent / Child" folders and requests in order', () => {
    expect(r.format).toBe('insomnia');
    expect(r.name).toBe('Billing');
    expect(r.collection.folders.map((f) => f.name)).toEqual(['Invoices', 'Invoices / Drafts']);
    expect(r.collection.requests.map((x) => x.name)).toEqual(['List invoices', 'Create draft', 'Pay', 'Query', 'Upload']);
    expect(folderOf(r, 'Create draft')).toBe('Invoices / Drafts');
    expect(byName(r, 'Pay').folderId).toBeNull();
  });
  it('rewrites template tags and merges parameters into the URL', () => {
    const list = req(r, 'List invoices');
    expect(list.url).toBe('{{base_url}}/invoices?limit=5&state={{state}}&api_key=');
    expect(filled(list.params)).toEqual([['limit', '5', true], ['state', '{{state}}', true], ['api_key', '', true]]);
    expect(filled(list.headers)).toEqual([['X-Tenant', '{{tenant-id}}', true], ['X-Old', 'y', false]]);
    expect(list.authType).toBe('bearer');
    expect(r.authRefs[byName(r, 'List invoices').id]).toEqual({ token: '{{auth.token}}' });
  });
  it('reads each body type', () => {
    const draft = req(r, 'Create draft');
    expect(draft.url).toBe('{{base_url}}/invoices/{{invoiceId}}/drafts');
    expect([draft.bodyType, draft.bodyContent]).toEqual(['json', '{"customer":"{{customer}}","at":"{% now \'iso-8601\' %}"}']);
    expect(filled(draft.headers)).toEqual([]);
    expect(draft.preScript).toBe('pm.environment.set("t", Date.now());');
    expect(draft.postScript).toBe('pm.test("ok", () => pm.expect(pm.response.code).to.eql(201));');
    const pay = req(r, 'Pay');
    expect(pay.bodyType).toBe('form');
    expect(filled(pay.form)).toEqual([['amount', '10', true], ['memo', 'x', false]]);
    const query = req(r, 'Query');
    expect([query.bodyType, query.graphqlQuery, JSON.parse(query.graphqlVariables), query.graphqlOperation]).toEqual(['graphql', 'query Q($id: ID!) { node(id: $id) { id } }', { id: '1' }, 'Q']);
    const upload = req(r, 'Upload');
    expect(upload.multipart.filter((m) => m.key).map((m) => [m.key, m.value, m.kind, m.fileName])).toEqual([['label', 'a', 'text', undefined], ['file', '', 'file', 'a.png']]);
  });
  it('maps authentication types', () => {
    expect([req(r, 'Create draft').authType, req(r, 'Create draft').authMeta.username]).toEqual(['basic', 'svc']);
    expect(req(r, 'Pay').authMeta).toMatchObject({ grant: 'client_credentials', tokenUrl: 'https://pay.example/token', clientId: 'cid', scope: 'pay', clientAuth: 'body', audience: 'pay-api' });
    expect(req(r, 'Pay').authType).toBe('oauth2');
    expect([req(r, 'Query').authType, req(r, 'Query').authMeta.awsRegion, req(r, 'Query').authMeta.awsService]).toEqual(['awsv4', 'eu-west-1', 's3']);
    expect([req(r, 'Upload').authType, req(r, 'Upload').authMeta.keyName, req(r, 'Upload').authMeta.keyIn]).toEqual(['apikey', 'X-Key', 'query']);
  });
  it('flattens environments, with sub-environments on top of the base', () => {
    expect(r.environments.map((e) => e.name)).toEqual(['Base Environment', 'Production']);
    expect(r.environments[0].vars).toEqual([{ key: 'base_url', value: 'https://billing.example' }, { key: 'auth.token', value: '', secret: true }, { key: 'auth.realm', value: 'main' }, { key: 'state', value: 'open' }, { key: 'invoiceId', value: 'inv_1' }]);
    expect(vars(r, 1)).toMatchObject({ base_url: 'https://billing.prod.example', 'auth.realm': 'main', state: 'open' });
  });
  it('counts dropped secrets and notes what is left', () => {
    // api_key parameter, basic password, client secret, two AWS keys, API key, cookie jar cookie, auth.token in two environments
    expect(r.secrets).toBe(9);
    const notes = r.notes.join('\n');
    expect(notes).toMatch(/1 Insomnia template tag/);
    expect(notes).toMatch(/1 "api_spec" item was not imported/);
    expect(notes).toMatch(/"insomnia\." rewritten as "pm\."/);
  });
  it('reads the v5 YAML layout', () => {
    const v5 = importAny(INSOMNIA_V5, 'notes.yaml');
    expect(v5.name).toBe('Notes');
    expect(v5.collection.folders.map((f) => f.name)).toEqual(['Notes']);
    const list = req(v5, 'List notes');
    expect([list.url, list.method, list.authType, list.postScript, list.preScript]).toEqual(['{{base}}/notes', 'GET', 'bearer', 'pm.test("ok", () => {});', '']);
    expect(v5.environments).toEqual([{ name: 'Base Environment', vars: [{ key: 'base', value: 'https://notes.example' }] }, { name: 'Local', vars: [{ key: 'base', value: 'http://localhost:4000' }] }]);
    expect(v5.secrets).toBe(1);
  });
});

describe('cURL import', () => {
  it('splits a script into commands', () => {
    expect(splitCurlCommands(CURLS)).toHaveLength(3);
    expect(splitCurlCommands('$ curl https://a.test;\ncurl https://b.test &&')).toEqual(['curl https://a.test', 'curl https://b.test']);
    expect(splitCurlCommands("curl https://a.test -d 'line one \\\ncurl is a word here'")).toHaveLength(1);
  });
  it('imports every command and counts the secrets', () => {
    const r = importAny(CURLS, 'calls.sh');
    expect(r.format).toBe('curl');
    expect(r.name).toBe('calls');
    expect(r.collection.requests.map((x) => x.name)).toEqual(['GET /items', 'POST /items', 'GET /me']);
    expect(r.collection.folders).toEqual([]);
    const post = req(r, 'POST /items');
    expect([post.authType, post.authMeta.username, post.bodyType]).toEqual(['basic', 'ada', 'json']);
    expect(filled(post.headers)).toEqual([['Cookie', '', true]]);
    expect(req(r, 'GET /items').authType).toBe('bearer');
    // bearer token, basic password, cookie; the $API_TOKEN shell variable is a reference, not a secret
    expect(r.secrets).toBe(3);
    expect(r.authRefs[byName(r, 'GET /me').id]).toEqual({ token: '{{API_TOKEN}}' });
  });
  it('skips a broken command but keeps the others', () => {
    const r = importAny('curl -X POST\ncurl https://ok.test/a');
    expect(r.collection.requests.map((x) => x.name)).toEqual(['GET /a']);
    expect(r.notes.join('\n')).toMatch(/Command 1 was skipped: The curl command has no URL\./);
  });
});

describe('no secret value survives', () => {
  const sources: [string, string][] = [['HAR', HAR], ['Postman', JSON.stringify(POSTMAN)], ['Postman environment', JSON.stringify(POSTMAN_ENV)], ['Insomnia', JSON.stringify(INSOMNIA)], ['Insomnia v5', INSOMNIA_V5], ['cURL', CURLS]];
  it.each(sources)('%s: the import result holds none of the secrets of the file', (_label, text) => {
    expect(text.match(SECRET)?.length).toBeGreaterThan(0);
    const r = importAny(text);
    expect(leaked(r)).toEqual([]);
    expect(r.secrets).toBeGreaterThan(0);
  });
  it.each(sources)('%s: the exports of what was imported hold none either', (_label, text) => {
    const r = importAny(text);
    const pm = exportPostman(r.collection, r.name, r.environments);
    expect(leaked(pm)).toEqual([]);
    const api = exportOpenApi(r.collection, r.name, r.environments);
    expect(leaked(api)).toEqual([]);
    expect(toYaml(api).match(SECRET)).toBeNull();
  });
  it('exports strip secrets typed into a collection after import', () => {
    const c: LocalCollection = {
      folders: [],
      requests: [{
        id: 'a', folderId: null, name: 'Typed',
        request: state({
          method: 'POST', url: 'https://user:URL-PASS-SECRET@api.test/x?token=URL-TOKEN-SECRET&page=1',
          params: [row('token', 'URL-TOKEN-SECRET'), row('page', '1')],
          headers: [row('Authorization', 'Bearer HDR-AUTH-SECRET'), row('Cookie', 'sid=HDR-COOKIE-SECRET'), row('X-API-Key', 'HDR-KEY-SECRET'), row('X-Ref', '{{apiKey}}')],
          bodyType: 'form', form: [row('client_secret', 'FORM-CLIENT-SECRET'), row('grant', 'x')],
        }),
      }],
    };
    const envs = [{ name: 'Dev', vars: [{ key: 'apiKey', value: 'ENV-FLAGGED-SECRET', secret: true }, { key: 'password', value: 'ENV-NAMED-SECRET' }, { key: 'host', value: 'api.test' }] }];
    const pm = exportPostman(c, 'Typed', envs);
    expect(leaked(pm)).toEqual([]);
    expect(pm.environments[0].values).toEqual([{ key: 'apiKey', value: '', type: 'secret', enabled: true }, { key: 'password', value: '', type: 'secret', enabled: true }, { key: 'host', value: 'api.test', type: 'default', enabled: true }]);
    expect(pm.environments[0]).toMatchObject({ name: 'Dev', _postman_variable_scope: 'environment' });
    const api = exportOpenApi(c, 'Typed', envs);
    expect(leaked(api)).toEqual([]);
    expect(JSON.stringify(api)).toContain('client_secret');
    // and reading those exports back cannot bring one in
    expect(leaked(importAny(JSON.stringify(pm.collection)))).toEqual([]);
    expect(leaked(importAny(toYaml(api)))).toEqual([]);
  });
});

/* ---------------------------------------- exports and round trips ---------------------------------------- */

const SAMPLE: LocalCollection = {
  folders: [{ id: 'f1', name: 'Users' }, { id: 'f2', name: 'Users / Admin' }, { id: 'f3', name: 'Billing / Invoices / Drafts' }],
  requests: [
    { id: 'q1', folderId: 'f1', name: 'List users', request: state({ name: 'List users', method: 'GET', url: 'https://api.test/users?limit=10&q={{term}}', params: [row('limit', '10'), row('q', '{{term}}'), row('debug', 'true', { enabled: false })], headers: [row('Accept', 'application/json'), row('X-Trace', 'on', { enabled: false })], bodyType: 'none', authType: 'bearer', preScript: 'pm.environment.set("t", "1");\nconsole.log("go");', postScript: 'pm.test("ok", () => pm.expect(pm.response.code).to.eql(200));' }) },
    { id: 'q2', folderId: 'f2', name: 'Create user', request: state({ name: 'Create user', method: 'POST', url: 'https://api.test/users', bodyType: 'json', bodyContent: '{\n  "name": "Ada",\n  "age": 36,\n  "tags": ["a"],\n  "ratio": 0.5,\n  "active": true,\n  "born": "1815-12-10",\n  "manager": null\n}', authType: 'basic', authMeta: { ...defaultState().authMeta, username: 'admin' }, options: { ...defaultState().options, follow: false, verifyTls: false } }) },
    { id: 'q3', folderId: 'f2', name: 'Update user', request: state({ name: 'Update user', method: 'PUT', url: 'https://api.test/users/{{userId}}', bodyType: 'form', form: [row('name', 'Ada'), row('age', '37', { enabled: false })], authType: 'apikey', authMeta: { ...defaultState().authMeta, keyName: 'X-Key', keyIn: 'query' } }) },
    { id: 'q4', folderId: 'f3', name: 'Upload draft', request: state({ name: 'Upload draft', method: 'POST', url: 'https://files.test/invoices/:invoiceId/drafts', bodyType: 'multipart', multipart: [row('note', 'hi', { kind: 'text' }), row('file', '', { kind: 'file', fileName: 'a.pdf' })], authType: 'oauth2', authMeta: { ...defaultState().authMeta, tokenUrl: 'https://id.test/token', clientId: 'cid', scope: 'a b', clientAuth: 'basic', grant: 'authorization_code', usePkce: true, authUrl: 'https://id.test/authorize', redirectUri: 'http://localhost/cb', audience: 'files' } as RequestState['authMeta'] }) },
    { id: 'q5', folderId: null, name: 'Graph', request: state({ name: 'Graph', method: 'POST', url: '{{baseUrl}}/graphql', bodyType: 'graphql', graphqlQuery: 'query Q { me { id } }', graphqlVariables: '{"a":1}', graphqlOperation: 'Q', authType: 'awsv4', authMeta: { ...defaultState().authMeta, awsRegion: 'eu-west-1', awsService: 's3' } }) },
    { id: 'q6', folderId: null, name: 'Raw', request: state({ name: 'Raw', method: 'PATCH', url: 'https://api.test/raw', bodyType: 'xml', bodyContent: '<a>1</a>', headers: [row('X-Mode', 'fast')] }) },
  ],
};

describe('exportPostman', () => {
  const out = exportPostman(SAMPLE, 'Sample');
  it('writes a v2.1 collection with nested folders', () => {
    const c = out.collection;
    expect(c.info).toEqual({ name: 'Sample', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' });
    expect(c.item.map((i: any) => i.name)).toEqual(['Users', 'Billing', 'Graph', 'Raw']);
    expect(c.item[0].item.map((i: any) => i.name)).toEqual(['List users', 'Admin']);
    expect(c.item[0].item[1].item.map((i: any) => i.name)).toEqual(['Create user', 'Update user']);
    expect(c.item[1].item[0].name).toBe('Invoices');
    expect(c.item[1].item[0].item[0].item[0].name).toBe('Upload draft');
    expect(out.environments).toEqual([]);
  });
  it('writes scripts as events and the extra request details', () => {
    const list = out.collection.item[0].item[0];
    expect(list.event).toEqual([
      { listen: 'prerequest', script: { type: 'text/javascript', exec: ['pm.environment.set("t", "1");', 'console.log("go");'] } },
      { listen: 'test', script: { type: 'text/javascript', exec: ['pm.test("ok", () => pm.expect(pm.response.code).to.eql(200));'] } },
    ]);
    const create = out.collection.item[0].item[1].item[0];
    expect(create.event).toBeUndefined();
    expect(create.protocolProfileBehavior).toEqual({ followRedirects: false, strictSSL: false });
    const oauth = Object.fromEntries(out.collection.item[1].item[0].item[0].item[0].request.auth.oauth2.map((x: any) => [x.key, x.value]));
    expect(oauth).toMatchObject({ grant_type: 'authorization_code_with_pkce', authUrl: 'https://id.test/authorize', redirect_uri: 'http://localhost/cb', audience: 'files', clientSecret: '' });
    expect(out.collection.item[2].request.body.graphql.operationName).toBe('Q');
  });
  it('round trip: export then import gives the same requests', () => {
    const back = importAny(JSON.stringify(out.collection));
    expect(back.format).toBe('postman-collection');
    expect(back.name).toBe('Sample');
    expect(back.collection.folders.map((f) => f.name)).toEqual(['Users', 'Users / Admin', 'Billing', 'Billing / Invoices', 'Billing / Invoices / Drafts']);
    expect(back.collection.requests.map((r) => r.name)).toEqual(SAMPLE.requests.map((r) => r.name));
    for (const original of SAMPLE.requests) {
      const got = byName(back, original.name);
      expect(shape(got.request)).toEqual(shape(original.request));
      expect(back.collection.folders.find((f) => f.id === got.folderId)?.name).toBe(SAMPLE.folders.find((f) => f.id === original.folderId)?.name);
    }
    expect(back.secrets).toBe(0);
  });
  it('round trip of an imported Postman collection keeps scripts and structure', () => {
    const first = importAny(JSON.stringify(POSTMAN));
    const second = importAny(JSON.stringify(exportPostman(first.collection, first.name).collection));
    expect(second.collection.folders.map((f) => f.name)).toEqual(first.collection.folders.map((f) => f.name));
    expect(second.collection.requests.map((r) => shape(r.request))).toEqual(first.collection.requests.map((r) => shape(r.request)));
  });
});

describe('exportOpenApi', () => {
  const doc = exportOpenApi(SAMPLE, 'Sample', [{ name: 'Dev', vars: [{ key: 'baseUrl', value: 'https://graph.test' }, { key: 'userId', value: '42' }] }]);
  it('writes servers, tags and paths with path parameters', () => {
    expect(doc.openapi).toBe('3.0.3');
    expect(doc.info.title).toBe('Sample');
    expect(doc.servers).toEqual([{ url: 'https://api.test' }, { url: 'https://files.test' }, { url: '{baseUrl}', variables: { baseUrl: { default: 'https://graph.test' } } }]);
    expect(doc.tags).toEqual([{ name: 'Users' }, { name: 'Users / Admin' }, { name: 'Billing / Invoices / Drafts' }]);
    expect(Object.keys(doc.paths)).toEqual(['/users', '/users/{userId}', '/invoices/{invoiceId}/drafts', '/graphql', '/raw']);
    expect(Object.keys(doc.paths['/users'])).toEqual(['get', 'post']);
    expect(doc.paths['/users/{userId}'].put.parameters).toEqual([{ name: 'userId', in: 'path', required: true, schema: { type: 'integer' }, example: 42 }]);
    expect(doc.paths['/invoices/{invoiceId}/drafts'].post.parameters).toEqual([{ name: 'invoiceId', in: 'path', required: true, schema: { type: 'string' } }]);
    expect(doc.paths['/invoices/{invoiceId}/drafts'].post.servers).toEqual([{ url: 'https://files.test' }]);
    expect(doc.paths['/users'].get.servers).toBeUndefined();
  });
  it('writes parameters, bodies with inferred schemas and placeholder responses', () => {
    const get = doc.paths['/users'].get;
    expect(get).toMatchObject({ summary: 'List users', operationId: 'listUsers', tags: ['Users'] });
    expect(get.parameters).toEqual([
      { name: 'limit', in: 'query', required: true, schema: { type: 'integer' }, example: 10 },
      { name: 'q', in: 'query', required: true, schema: { type: 'string' } },
      { name: 'debug', in: 'query', required: false, schema: { type: 'boolean' }, example: true },
      { name: 'X-Trace', in: 'header', required: false, schema: { type: 'string' }, example: 'on' },
    ]);
    expect(get.requestBody).toBeUndefined();
    expect(get.responses['200'].description).toMatch(/^Placeholder: /);
    const body = doc.paths['/users'].post.requestBody.content['application/json'];
    expect(body.example).toEqual({ name: 'Ada', age: 36, tags: ['a'], ratio: 0.5, active: true, born: '1815-12-10', manager: null });
    expect(body.schema).toEqual({ type: 'object', properties: { name: { type: 'string' }, age: { type: 'integer' }, tags: { type: 'array', items: { type: 'string' } }, ratio: { type: 'number' }, active: { type: 'boolean' }, born: { type: 'string', format: 'date' }, manager: { nullable: true } } });
    expect(doc.paths['/users/{userId}'].put.requestBody.content['application/x-www-form-urlencoded'].example).toEqual({ name: 'Ada', age: '37' });
    expect(doc.paths['/invoices/{invoiceId}/drafts'].post.requestBody.content['multipart/form-data'].schema.properties.file).toEqual({ type: 'string', format: 'binary' });
    expect(doc.paths['/raw'].patch.requestBody.content['application/xml'].example).toBe('<a>1</a>');
    expect(doc.paths['/graphql'].post.requestBody.content['application/json'].example).toEqual({ query: 'query Q { me { id } }', variables: { a: 1 }, operationName: 'Q' });
  });
  it('writes security schemes from the Auth types', () => {
    expect(doc.components.securitySchemes).toEqual({
      bearerAuth: { type: 'http', scheme: 'bearer' },
      basicAuth: { type: 'http', scheme: 'basic' },
      apiKeyAuth: { type: 'apiKey', name: 'X-Key', in: 'query' },
      oauth2Auth: { type: 'oauth2', flows: { authorizationCode: { authorizationUrl: 'https://id.test/authorize', tokenUrl: 'https://id.test/token', scopes: { a: '', b: '' } } } },
      sigv4: { type: 'apiKey', name: 'Authorization', in: 'header', 'x-amazon-apigateway-authtype': 'awsSigv4' },
    });
    expect(doc.paths['/users'].get.security).toEqual([{ bearerAuth: [] }]);
    expect(doc.paths['/invoices/{invoiceId}/drafts'].post.security).toEqual([{ oauth2Auth: ['a', 'b'] }]);
    expect(doc.paths['/raw'].patch.security).toBeUndefined();
  });
  it('notes what it had to leave out', () => {
    const c: LocalCollection = { folders: [], requests: [
      { id: '1', folderId: null, name: 'One', request: state({ url: 'api.test/a' }) },
      { id: '2', folderId: null, name: 'Two', request: state({ url: 'https://api.test/a?x=1' }) },
      { id: '3', folderId: null, name: 'Odd', request: state({ method: 'PURGE', url: 'https://api.test/b' }) },
      { id: '4', folderId: null, name: 'Var', request: state({ url: '{{host}}/c' }) },
    ] };
    const d = exportOpenApi(c, 'Notes');
    expect(Object.keys(d.paths)).toEqual(['/a', '/c']);
    expect(d['x-devvy-notes']).toEqual(['"Two" was left out: GET /a is already described by another request.', '"Odd" was left out: OpenAPI has no PURGE method.']);
    expect(d.servers[1]).toEqual({ url: '{host}', variables: { host: { default: 'https://example.com', description: 'Placeholder: set this to the value of the {{host}} variable.' } } });
  });
  it('round trip: export then import gives the same methods and paths, as JSON and as YAML', () => {
    const want = SAMPLE.requests.map((r) => `${r.request.method} ${r.request.url.split('?')[0].replace(/^(https?:\/\/[^/]+|\{\{baseUrl\}\})/, '').replace(/:(\w+)/g, '{{$1}}')}`).sort();
    for (const text of [JSON.stringify(doc), toYaml(doc)]) {
      const back = importAny(text);
      expect(back.format).toBe('openapi3');
      expect(back.name).toBe('Sample');
      expect(back.collection.requests.map((r) => `${r.request.method} ${r.request.url.split('?')[0].replace('{{baseUrl}}', '')}`).sort()).toEqual(want);
      expect(back.collection.requests.map((r) => r.name).sort()).toEqual(SAMPLE.requests.map((r) => r.name).sort());
      expect(back.collection.folders.map((f) => f.name)).toEqual(['Users', 'Users / Admin', 'Billing / Invoices / Drafts', 'General']);
      expect(vars(back)).toMatchObject({ baseUrl: 'https://api.test', userId: '42' });
      const get = req(back, 'List users');
      expect(filled(get.params)).toEqual([['limit', '10', true], ['q', 'string', true], ['debug', 'true', false]]);
      expect([get.authType, req(back, 'Graph').authType, req(back, 'Update user').authMeta.keyName]).toEqual(['bearer', 'awsv4', 'X-Key']);
      expect(JSON.parse(req(back, 'Create user').bodyContent)).toEqual(JSON.parse(SAMPLE.requests[1].request.bodyContent));
      expect(req(back, 'Upload draft').authMeta).toMatchObject({ grant: 'authorization_code', tokenUrl: 'https://id.test/token', authUrl: 'https://id.test/authorize', scope: 'a b' });
    }
  });
  it('round trip of an imported specification keeps its operations', () => {
    const first = importAny(PETSTORE_YAML);
    const second = importAny(toYaml(exportOpenApi(first.collection, first.name, first.environments)));
    const ops = (r: ImportResult) => r.collection.requests.map((x) => `${x.request.method} ${x.request.url.split('?')[0]}`).sort();
    expect(ops(second)).toEqual(ops(first));
    expect(vars(second).baseUrl).toBe('https://eu.petstore.example/v2');
    expect(second.collection.requests.map((x) => x.request.tests[0]?.expected)).toEqual(first.collection.requests.map((x) => x.request.tests[0]?.expected ?? '200'));
  });
});

describe('toYaml', () => {
  it('writes YAML that reads back to the same object', () => {
    const obj = { a: 1, b: ['x', { c: null }], long: 'word '.repeat(40).trim(), text: 'line1\nline2' };
    expect(yamlLoad(toYaml(obj))).toEqual(obj);
    expect(toYaml({ a: 1 })).toBe('a: 1\n');
  });
});

describe('adding an import to the collection', () => {
  it('makes no empty folder for an OpenAPI import whose requests all sit in tag folders', () => {
    const got = importAny(PETSTORE_YAML);
    expect(got.collection.requests.every((r) => r.folderId)).toBe(true);
    const { folders, requests } = groupImported(got);
    expect(folders.map((f) => f.name)).not.toContain(got.name);
    expect(folders.every((f) => requests.some((r) => r.folderId === f.id))).toBe(true);
  });
  it('keeps loose requests together in a folder named after the import', () => {
    const got = importAny('curl https://api.example.com/a\ncurl https://api.example.com/b', 'two.sh');
    const { folders, requests } = groupImported(got);
    expect(folders).toHaveLength(1);
    expect(folders[0].name).toBe(got.name);
    expect(requests.every((r) => r.folderId === folders[0].id)).toBe(true);
  });
});
