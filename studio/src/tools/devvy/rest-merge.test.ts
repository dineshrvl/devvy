/**
 * API Client: what came over from the HTTP Client when the two screens were merged. The Extract
 * tab, the extra code languages, reading the HTTP Client's stored data and export files, and the
 * old screen ids opening this screen.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultState, emptySecrets, fromTabData, type Built, type ExtractRule, type RequestState, type ResponseData } from '@/api/rest-model';
import { extractScript, extractValue, jsonPathAll, runExtraction } from '@/api/rest-extract';
import { CODE_TARGETS, loadCollection, loadHistory, saveCollection, saveHistory, historyEntry, toCode } from '@/api/rest-io';
import { exportPostman, importAny } from '@/api/rest-import';
import { inlineExec } from '@/api/rest-scripts';
import { convertHttpClient, fromHttpClient, HTTP_CLIENT_KEYS, MIGRATED_KEY, migrateHttpClient } from '@/api/rest-migrate';
import { executeRequest, type RunVars } from '@/apitools/engine';
import { findEntry, getTool } from '~/core/registry';
import { functionsOf } from '~/core/functions';

const te = new TextEncoder();
const res = (status: number, body: unknown, headers: [string, string][] = [['content-type', 'application/json']]): ResponseData => {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, statusText: 'OK', headers, body: te.encode(text), elapsed: 12, size: text.length, via: 'proxy', url: 'https://x' };
};
const vars = (environment: Record<string, string> = {}): RunVars => ({ environment, collection: {}, data: {}, locals: {} });
const rule = (name: string, from: ExtractRule['from'], expr = '', enabled = true): ExtractRule => ({ id: name, enabled, name, from, expr });

beforeEach(() => localStorage.clear());

describe('Extract', () => {
  const r = { status: 201, headers: [['Content-Type', 'application/json'], ['X-Request-Id', 'r-1'], ['Set-Cookie', 'sid=abc; Path=/; HttpOnly'], ['set-cookie', 'theme=dark']] as [string, string][] };
  const body = '{"data":{"token":"T0K","items":[{"id":1},{"id":2}]},"n":5}';
  it('reads values by JSON path, header, cookie, regex and status', () => {
    expect(jsonPathAll(JSON.parse(body), '$.data.items[*].id')).toEqual([1, 2]);
    const get = (from: ExtractRule['from'], expr: string) => extractValue({ from, expr }, r, body);
    expect(get('json', '$.data.token')).toBe('T0K');
    expect(get('json', 'data.items[1]')).toBe('{"id":2}');
    expect(get('json', 'n')).toBe('5');
    expect(get('json', '$.nope')).toBeUndefined();
    expect(get('header', 'x-request-id')).toBe('r-1');
    expect(get('cookie', 'sid')).toBe('abc');
    expect(get('cookie', 'theme')).toBe('dark');
    expect(get('regex', '"token":"([^"]+)"')).toBe('T0K');
    expect(get('status', '')).toBe('201');
    expect(() => extractValue({ from: 'json', expr: 'a' }, r, 'not json')).toThrow(/not JSON/);
    const found = runExtraction([rule('token', 'json', 'data.token'), rule('bad name', 'status'), rule('gone', 'header', 'X-No'), rule('off', 'status', '', false), rule('re', 'regex', '(')], r, body);
    expect(found.map((f) => [f.name, f.value, !!f.error])).toEqual([['token', 'T0K', false], ['bad name', undefined, true], ['gone', undefined, true], ['re', undefined, true]]);
  });

  it('sets environment values before the post-response script, and logs what it did', async () => {
    const state: RequestState = { ...defaultState(), bodyType: 'none', url: 'https://api.test/login',
      extract: [rule('token', 'json', '$.access_token'), rule('rid', 'header', 'X-Request-Id'), rule('missing', 'json', '$.nope')],
      postScript: "pm.test('sees the token', () => pm.expect(pm.environment.get('token')).to.equal('AT-1'));" };
    const step = await executeRequest(state, emptySecrets(), vars({ token: 'old' }), { exec: inlineExec, send: async () => res(200, { access_token: 'AT-1' }, [['content-type', 'application/json'], ['x-request-id', 'q9']]) });
    expect(step.error).toBe('');
    expect(step.changes.environment).toEqual({ token: 'AT-1', rid: 'q9' });
    expect(step.vars.environment.token).toBe('AT-1');
    expect(step.extracted?.map((x) => x.name)).toEqual(['token', 'rid', 'missing']);
    expect(step.tests).toEqual([expect.objectContaining({ label: 'sees the token', pass: true })]);
    expect(step.logs).toContain('Extract: set {{token}}, {{rid}}.');
    expect(step.logs).toContain('warn: Extract {{missing}}: nothing matched');
    // No rules: nothing extra in the result.
    const plain = await executeRequest({ ...state, extract: [], postScript: '' }, emptySecrets(), vars(), { send: async () => res(200, {}) });
    expect(plain.extracted).toBeUndefined();
    expect(plain.changes.environment).toEqual({});
  });

  it('is stored with the request and read back, also in the HTTP Client form', () => {
    const { state } = fromTabData({ url: 'https://a', extract: [{ on: false, name: 't', from: 'cookie', expr: 'sid' }, { name: 'x', from: 'nope' }, null] });
    expect(state.extract).toEqual([{ id: expect.any(String), enabled: false, name: 't', from: 'cookie', expr: 'sid' }]);
    expect(fromTabData({}).state.extract).toEqual([]);
  });

  it('becomes Postman test-script lines on export', () => {
    const script = extractScript([rule('token', 'json', '$.data["access-token"]'), rule('first', 'json', '$.items[0].id'), rule('ids', 'json', '$.items[*].id'),
      rule('rid', 'header', 'X-Request-Id'), rule('sid', 'cookie', 'sid'), rule('code', 'status'), rule('m', 'regex', 'id=(\\d+)'), rule('off', 'status', '', false)]);
    expect(script).toContain('pm.environment.set("token", v)');
    expect(script).toContain('pm.response.json()?.["data"]?.["access-token"]');
    expect(script).toContain('pm.response.json()?.["items"]?.[0]?.["id"]');
    expect(script).toContain('// Extract ids from the JSON path $.items[*].id: not converted');
    expect(script).toContain('pm.response.headers.get("X-Request-Id")');
    expect(script).toContain('pm.cookies.get("sid")');
    expect(script).toContain('String(pm.response.code)');
    expect(script).not.toContain('"off"');
    // The generated lines run in our own sandbox too (Postman's API names).
    const fn = new Function('pm', script);
    const env: Record<string, string> = {};
    fn({ environment: { set: (k: string, v: string) => { env[k] = v; } }, response: { code: 200, json: () => ({ data: { 'access-token': 'A' }, items: [{ id: 7 }] }), text: () => 'id=42', headers: { get: () => 'h' } }, cookies: { get: () => 'c' } });
    expect(env).toEqual({ token: 'A', first: '7', rid: 'h', sid: 'c', code: '200', m: '42' });
    const doc = exportPostman({ folders: [], requests: [{ id: '1', folderId: null, name: 'Login', request: { ...defaultState(), url: 'https://a', extract: [rule('code', 'status')], postScript: 'console.log(1);' } }] }).collection;
    const exec = doc.item[0].event.find((e: any) => e.listen === 'test').script.exec.join('\n');
    expect(exec.indexOf('pm.environment.set("code"')).toBeLessThan(exec.indexOf('console.log(1);'));
  });
});

describe('Postman export of the Tests tab and Extract rules', () => {
  const tests = [
    { id: 'a', type: 'status' as const, target: '', expected: '2xx, 304', enabled: true },
    { id: 'b', type: 'time' as const, target: '', expected: '500', enabled: true },
    { id: 'c', type: 'header' as const, target: 'Content-Type', expected: 'json', enabled: true },
    { id: 'd', type: 'body' as const, target: '', expected: '{{name}}', enabled: true },
    { id: 'e', type: 'jsonpath' as const, target: '$.user.id', expected: '7', enabled: true },
    { id: 'f', type: 'jsonpath-exists' as const, target: '$.items[0]', expected: '', enabled: true },
    { id: 'g', type: 'jsonpath' as const, target: '$..id', expected: '1', enabled: true },
    { id: 'h', type: 'status' as const, target: '', expected: '200', enabled: false },
  ];
  const request = { ...defaultState(), url: 'https://a', tests, extract: [rule('token', 'json', '$.token')], postScript: 'console.log(1);' };
  it('writes checks as pm.test lines that pass in a Postman-like runtime', () => {
    const doc = exportPostman({ folders: [], requests: [{ id: '1', folderId: null, name: 'R', request }] }).collection;
    const exec: string = doc.item[0].event.find((e: any) => e.listen === 'test').script.exec.join('\n');
    expect(exec).toContain('pm.variables.replaceIn("{{name}}")');
    expect(exec).toContain('// JSONPath equals $..id = 1: not converted');
    expect(exec.trim().endsWith('console.log(1);')).toBe(true);
    const results: [string, boolean][] = [];
    const expect_ = (v: any) => {
      const chainable: any = { to: {} as any, not: {} as any };
      chainable.to.be = { true: undefined, below: (n: number) => results.push(['below', v < n]) };
      Object.defineProperty(chainable.to.be, 'true', { get: () => results.push(['true', v === true]) });
      chainable.to.include = (x: string) => results.push(['include', String(v).includes(x)]);
      chainable.to.eql = (x: unknown) => results.push(['eql', JSON.stringify(v) === JSON.stringify(x)]);
      chainable.to.not = { be: { get undefined() { results.push(['defined', v !== undefined]); return undefined; } } };
      return chainable;
    };
    const env: Record<string, string> = {};
    const pm = {
      test: (_n: string, fn: () => void) => fn(), expect: expect_, variables: { replaceIn: (s: string) => s.replace('{{name}}', 'Ada') }, environment: { set: (k: string, v: string) => { env[k] = v; } },
      response: { code: 304, responseTime: 120, headers: { get: () => 'application/json' }, text: () => '{"name":"Ada"}', json: () => ({ user: { id: 7 }, items: [1], token: 'T' }), to: { have: { header: () => {} } } },
    };
    new Function('pm', 'console', exec)(pm, { log: () => {} });
    expect(results.map((r) => r[1])).toEqual([true, true, true, true, true, true]);
    expect(env).toEqual({ token: 'T' });
  });
  it('gives the rows back when the file is imported here again', () => {
    const doc = exportPostman({ folders: [], requests: [{ id: '1', folderId: null, name: 'R', request }] }).collection;
    const back = importAny(JSON.stringify(doc)).collection.requests[0].request;
    expect(back.tests.map(({ id: _i, ...t }) => t)).toEqual(tests.map(({ id: _i, ...t }) => t));
    expect(back.extract).toEqual([expect.objectContaining({ name: 'token', from: 'json', expr: '$.token', enabled: true })]);
    expect(back.postScript).toBe('console.log(1);');
  });
});

describe('code in more languages', () => {
  const built: Built = { method: 'POST', url: 'https://api.example.com/v1/users', headers: [['Content-Type', 'application/json']], body: '{"name":"Ada"}', missing: [] };
  it('offers the shared generators beside the built-in ones', () => {
    expect(CODE_TARGETS.map((t) => t.value)).toEqual(['curl', 'fetch', 'axios', 'python', 'go', 'java', 'csharp', 'php', 'httpie']);
    for (const t of CODE_TARGETS) expect(toCode(built, t.value), t.value).toContain('api.example.com/v1/users');
    expect(toCode(built, 'go')).toContain('http.NewRequest("POST"');
    expect(toCode(built, 'java', { verifyTls: false })).toContain('HttpClient');
    expect(toCode(built, 'php', { timeout: 7 })).toContain('CURLOPT_TIMEOUT => 7');
    const up: Built = { method: 'POST', url: 'https://e.com/up', headers: [], multipart: [{ name: 'file', filename: 'a.png', contentType: 'image/png', file: new Blob(['x']) }, { name: 'n', value: '1' }], missing: [] };
    expect(toCode(up, 'go')).toContain('w.CreateFormFile("file", "a.png")');
    expect(toCode(up, 'csharp')).toContain('form.Add(new StringContent("1"), "n");');
  });
});

/* ---------------------------------------- the HTTP Client's data ---------------------------------------- */

const clientState = (p: Record<string, unknown>) => ({
  method: 'POST', url: 'https://api.example.com/x', params: [{ on: true, key: 'v', value: '2' }, { on: true, key: '', value: '' }], headers: [{ on: true, key: 'Accept', value: 'application/json' }, { on: false, key: 'X-Off', value: '1' }],
  bodyType: 'json', body: '{"u":"{{user}}"}', form: [], auth: 'none', token: '', user: '', pass: '', keyName: 'X-API-Key', keyValue: '', timeout: 12, follow: false, verifyTls: false, ...p,
});
const storedCollections = [
  { id: 'c1', name: 'Shop', requests: [
    { id: 'r1', name: 'Login', state: clientState({ auth: 'basic', user: 'ada', pass: 'typed-pw', extract: [{ on: true, name: 'token', from: 'json', expr: '$.token' }, { on: true, name: '', from: 'json', expr: '' }] }) },
    { id: 'r2', name: 'Upload', state: clientState({ bodyType: 'multipart', multipart: [{ on: true, key: 'f', value: '', type: 'file', fileName: 'a.png', contentType: 'image/png' }, { on: true, key: 't', value: 'x', type: 'text' }], auth: 'apikey', keyName: 'k', keyValue: '{{api_key}}', keyIn: 'query' }) },
    { id: 'r3', name: 'Raw', state: clientState({ bodyType: 'text', body: 'a,b', rawType: 'text/csv', headers: [{ on: true, key: 'Authorization', value: 'Bearer typed' }] }) },
  ] },
  { id: 'c2', name: 'Auth', requests: [
    { id: 'r4', name: 'Token', state: clientState({ bodyType: 'graphql', gqlQuery: '{ me }', gqlVars: '', gqlOp: 'Me', auth: 'oauth2', tokenUrl: 'https://id/t', clientId: 'app', clientSecret: 'cs', scope: 'read', clientAuth: 'body' }) },
  ] },
];
const storedHistory = [
  { id: 'h1', at: 3000, state: clientState({ url: 'https://e.com/new', method: 'GET' }), status: 200, elapsed: 5.4, size: 10 },
  { id: 'h2', at: 1000, state: clientState({ url: 'https://e.com/old', method: 'DELETE' }), status: 404, elapsed: 1, size: 0 },
];

describe('the HTTP Client request', () => {
  it('maps every field to this screen, with parameters in the URL', () => {
    const { request: s, secrets } = fromHttpClient(clientState({ url: 'https://api.example.com/x?a=1', auth: 'bearer', token: '{{t}}' }), 'Login');
    expect(s).toMatchObject({ name: 'Login', method: 'POST', url: 'https://api.example.com/x?a=1&v=2', bodyType: 'json', bodyContent: '{"u":"{{user}}"}', authType: 'bearer',
      options: expect.objectContaining({ timeout: 12, follow: false, verifyTls: false }) });
    expect(s.params.filter((p) => p.key).map((p) => [p.key, p.value])).toEqual([['a', '1'], ['v', '2']]);
    expect(s.headers.filter((h) => h.key).map((h) => [h.key, h.enabled])).toEqual([['Accept', true], ['X-Off', false]]);
    expect(secrets).toEqual({ token: '{{t}}' });
    const raw = fromHttpClient(clientState({ bodyType: 'text', rawType: 'text/csv' })).request;
    expect(raw.headers.find((h) => h.key === 'Content-Type')?.value).toBe('text/csv');
    const bin = fromHttpClient(clientState({ bodyType: 'binary', binName: 'dump.zip', binType: 'application/zip' })).request;
    expect(bin).toMatchObject({ bodyType: 'binary', binaryName: 'dump.zip' });
    expect(fromHttpClient({}).request).toMatchObject({ method: 'GET', url: '', authType: 'none', bodyType: 'json' });
  });

  it('converts collections to folders, history to entries, and leaves typed credentials out', () => {
    const got = convertHttpClient({ collections: storedCollections, history: storedHistory }, ['Shop']);
    expect(got.collection.folders.map((f) => f.name)).toEqual(['Shop (HTTP Client)', 'Auth']);
    expect(got.collection.requests.map((r) => r.name)).toEqual(['Login', 'Upload', 'Raw', 'Token']);
    const [login, upload, raw, token] = got.collection.requests;
    expect(login.folderId).toBe(got.collection.folders[0].id);
    expect(login.request).toMatchObject({ authType: 'basic', authMeta: expect.objectContaining({ username: 'ada' }) });
    expect(login.request.extract).toEqual([expect.objectContaining({ name: 'token', from: 'json', expr: '$.token', enabled: true })]);
    expect(upload.request.multipart[0]).toMatchObject({ key: 'f', kind: 'file', fileName: 'a.png', contentType: 'image/png', value: '' });
    expect(upload.request.authMeta).toMatchObject({ keyName: 'k', keyIn: 'query' });
    expect(upload.authRefs).toEqual({ apiKey: '{{api_key}}' });
    expect(raw.request.headers.find((h) => h.key === 'Authorization')?.value).toBe('');
    expect(token.request).toMatchObject({ bodyType: 'graphql', graphqlQuery: '{ me }', graphqlVariables: '{}', graphqlOperation: 'Me', authType: 'oauth2' });
    expect(token.request.authMeta).toMatchObject({ tokenUrl: 'https://id/t', clientId: 'app', scope: 'read', clientAuth: 'body', grant: 'client_credentials' });
    // typed-pw, Bearer typed and cs were dropped; {{api_key}} was kept as a reference.
    expect(got.secrets).toBe(3);
    expect(JSON.stringify(got)).not.toMatch(/typed-pw|Bearer typed|"cs"/);
    expect(got.history.map((h) => [h.method, h.url, h.status, h.at])).toEqual([['GET', 'https://e.com/new?v=2', 200, 3000], ['DELETE', 'https://e.com/old?v=2', 404, 1000]]);
  });

  it('moves the stored data once, merges history by time, and removes the old keys', () => {
    saveCollection({ folders: [{ id: 'f0', name: 'Mine' }], requests: [{ id: 'q0', folderId: 'f0', name: 'Existing', request: { ...defaultState(), url: 'https://mine' } }] });
    saveHistory([historyEntry({ ...defaultState(), url: 'https://mine/2' }, { status: 200, elapsed: 1, size: 1 }, 2000)]);
    localStorage.setItem(HTTP_CLIENT_KEYS.collections, JSON.stringify(storedCollections));
    localStorage.setItem(HTTP_CLIENT_KEYS.history, JSON.stringify(storedHistory));
    localStorage.setItem(HTTP_CLIENT_KEYS.request, JSON.stringify(clientState({ url: 'https://draft.test/open', method: 'PATCH' })));
    localStorage.setItem(HTTP_CLIENT_KEYS.ui, JSON.stringify({ side: true }));
    const moved = migrateHttpClient();
    expect(moved).toMatchObject({ requests: 5, secrets: 3 });
    const c = loadCollection();
    expect(c.folders.map((f) => f.name)).toEqual(['Mine', 'Shop', 'Auth']);
    expect(c.requests.map((r) => r.name)).toEqual(['Existing', 'Login', 'Upload', 'Raw', 'Token', 'Last open request (HTTP Client)']);
    expect(c.requests[5].request).toMatchObject({ method: 'PATCH', url: 'https://draft.test/open?v=2' });
    expect(loadHistory().map((h) => h.at)).toEqual([3000, 2000, 1000]);
    expect(localStorage.getItem(MIGRATED_KEY)).toBeTruthy();
    for (const k of Object.values(HTTP_CLIENT_KEYS)) expect(localStorage.getItem(k)).toBeNull();
    expect(Object.values(localStorage).join('\n')).not.toMatch(/typed-pw|Bearer typed/);
    // Later loads do nothing, even if old data shows up again.
    localStorage.setItem(HTTP_CLIENT_KEYS.collections, JSON.stringify(storedCollections));
    expect(migrateHttpClient()).toBeNull();
    expect(loadCollection().requests).toHaveLength(6);
  });

  it('does nothing when the HTTP Client stored nothing, or only its start-up request', () => {
    localStorage.setItem(HTTP_CLIENT_KEYS.request, JSON.stringify(clientState({ url: 'https://httpbin.org/get' })));
    expect(migrateHttpClient()).toBeNull();
    expect(loadCollection()).toEqual({ folders: [], requests: [] });
    expect(localStorage.getItem(MIGRATED_KEY)).toBeTruthy();
  });

  it('imports a file exported by the HTTP Client', () => {
    const got = importAny(JSON.stringify({ devvy: 'http-collections', version: 1, collections: storedCollections }), 'my.json');
    expect(got.format).toBe('devvy-http');
    expect(got.name).toBe('my');
    expect(got.collection.folders.map((f) => f.name)).toEqual(['Shop', 'Auth']);
    expect(got.collection.requests).toHaveLength(4);
    expect(Object.values(got.authRefs)).toEqual([{ apiKey: '{{api_key}}' }]);
    expect(got.collection.requests.some((r) => 'authRefs' in r)).toBe(false);
    expect(got.secrets).toBe(3);
  });
});

describe('the old screen ids', () => {
  it('open the API Client, which keeps its own id', () => {
    const tool = getTool('rest-api-tester')!;
    expect(tool.name).toBe('API Client');
    expect(getTool('api-client')).toBeUndefined();
    for (const id of ['api-client', 'http-client']) expect(findEntry(id)?.tool.id).toBe('rest-api-tester');
    for (const k of ['postman', 'http client', 'rest client', 'api tester']) expect(tool.keywords).toContain(k);
    expect(functionsOf(tool)).toEqual(['backend', 'frontend', 'qa']);
  });
});
