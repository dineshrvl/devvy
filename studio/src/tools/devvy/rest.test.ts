/** REST API Tester logic: request building, secrets, cURL and Postman import/export, tests, signing. */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildRequest, bulkFromRows, defaultState, emptySecrets, fromTabData, isSensitiveName, mergeSecrets, paramsFromUrl, parseCookies,
  rowsFromBulk, scrubUrl, splitSecrets, syncUrl, toTabData, urlWithParams, bodyKind, prettyBody, type RequestState, type ResponseData, type Row,
} from '@/api/rest-model';
import { parseCurl, shellWords, toCode, runTests, toPostman, fromPostman, historyEntry, saveCollection, loadCollection, saveHistory, loadHistory } from '@/api/rest-io';
import { proxyPayload, readTokenResponse, signAwsV4, tokenRequest } from '@/api/rest-send';

const row = (key: string, value: string, extra: Partial<Row> = {}): Row => ({ id: `r${Math.random()}`, key, value, enabled: true, ...extra });
const state = (patch: Partial<RequestState>): RequestState => ({ ...defaultState(), ...patch });
const vars = [{ key: 'host', value: 'api.test' }, { key: 'token', value: 'T0K', secret: true }, { key: 'id', value: '42' }];
const response = (body: string, patch: Partial<ResponseData> = {}): ResponseData => ({
  status: 200, statusText: 'OK', headers: [['content-type', 'application/json'], ['set-cookie', 'sid=abc; Path=/; HttpOnly; Secure; SameSite=Lax']],
  body: new TextEncoder().encode(body), elapsed: 120, size: body.length, via: 'proxy', url: 'https://x', ...patch,
});

beforeEach(() => localStorage.clear());

describe('URL and parameters', () => {
  it('reads parameters from the URL and writes them back', () => {
    const rows = paramsFromUrl('https://a.test/p?x=1&y=a%20b&flag#frag');
    expect(rows.slice(0, 3).map((r) => [r.key, r.value])).toEqual([['x', '1'], ['y', 'a b'], ['flag', '']]);
    expect(urlWithParams('https://a.test/p?old=1#frag', rows)).toBe('https://a.test/p?x=1&y=a%20b&flag#frag');
  });
  it('keeps {{variables}} readable in the URL and keeps disabled rows', () => {
    expect(urlWithParams('https://a.test', [row('id', '{{id}}'), row('off', '1', { enabled: false })])).toBe('https://a.test?id={{id}}');
    const kept = paramsFromUrl('https://a.test?a=1', [row('a', '1'), row('off', '1', { enabled: false })]);
    expect(kept.map((r) => `${r.key}:${r.enabled}`)).toEqual(['a:true', 'off:false', ':true']);
  });
  it('joins a v1 item (query in the URL and separate rows)', () => {
    const s = syncUrl(state({ url: 'https://a.test?x=1', params: [row('y', '2')] }));
    expect(s.url).toBe('https://a.test?x=1&y=2');
  });
  it('edits headers in bulk', () => {
    const rows = rowsFromBulk('Accept: application/json\n# X-Off: 1\nX-Url: http://a:1');
    expect(rows.slice(0, 3).map((r) => [r.key, r.value, r.enabled])).toEqual([['Accept', 'application/json', true], ['X-Off', '1', false], ['X-Url', 'http://a:1', true]]);
    expect(bulkFromRows(rows)).toBe('Accept: application/json\n# X-Off: 1\nX-Url: http://a:1');
  });
});

describe('buildRequest', () => {
  it('resolves variables in the URL, parameters, headers, body and auth', () => {
    const s = state({ method: 'post', url: '{{host}}/users/{{id}}?q={{id}}', params: [row('q', '{{id}}')], headers: [row('X-Trace', '{{id}}-{{nope}}')], authType: 'bearer', bodyType: 'json', bodyContent: '{"id": {{id}}}' });
    const b = buildRequest(s, { ...emptySecrets(), token: '{{token}}' }, vars);
    expect(b.method).toBe('POST');
    expect(b.url).toBe('https://api.test/users/42?q=42');
    expect(b.headers).toEqual([['X-Trace', '42-{{nope}}'], ['Authorization', 'Bearer T0K'], ['Content-Type', 'application/json']]);
    expect(b.body).toBe('{"id": 42}');
    expect(b.missing).toEqual(['nope']);
  });
  it('adds basic auth, API keys in the query, and custom methods', () => {
    const basic = buildRequest(state({ url: 'http://localhost:1', authType: 'basic', authMeta: { ...defaultState().authMeta, username: 'ada' } }), { ...emptySecrets(), password: 'pä' }, []);
    expect(basic.headers[0]).toEqual(['Authorization', `Basic ${Buffer.from('ada:pä').toString('base64')}`]);
    const key = buildRequest(state({ method: 'PROPFIND', url: 'a.test', authType: 'apikey', authMeta: { ...defaultState().authMeta, keyName: 'api_key', keyIn: 'query' } }), { ...emptySecrets(), apiKey: 'k 1' }, []);
    expect(key.url).toBe('https://a.test/?api_key=k+1');
    expect(key.method).toBe('PROPFIND');
  });
  it('builds form, GraphQL, multipart and file bodies', () => {
    const form = buildRequest(state({ method: 'POST', url: 'a.test', bodyType: 'form', form: [row('a', '1 2'), row('b', '&')] }), emptySecrets(), []);
    expect(form.body).toBe('a=1%202&b=%26');
    expect(form.headers).toContainEqual(['Content-Type', 'application/x-www-form-urlencoded']);
    const gql = buildRequest(state({ method: 'POST', url: 'a.test', bodyType: 'graphql', graphqlQuery: 'query($id: ID!){ user(id:$id){ name } }', graphqlVariables: '{"id": "{{id}}"}' }), emptySecrets(), vars);
    expect(JSON.parse(gql.body!)).toEqual({ query: 'query($id: ID!){ user(id:$id){ name } }', variables: { id: '42' } });
    const fileRow = row('doc', '', { kind: 'file', fileName: 'a.txt' });
    const file = new File(['hi'], 'a.txt', { type: 'text/plain' });
    const mp = buildRequest(state({ method: 'POST', url: 'a.test', headers: [row('Content-Type', 'multipart/form-data')], bodyType: 'multipart', multipart: [row('name', 'x'), fileRow] }), emptySecrets(), [], { [fileRow.id]: file });
    expect(mp.multipart).toEqual([{ name: 'name', value: 'x' }, { name: 'doc', filename: 'a.txt', contentType: 'text/plain', file }]);
    expect(mp.headers).toEqual([]);
    expect(() => buildRequest(state({ method: 'POST', url: 'a.test', bodyType: 'multipart', multipart: [fileRow] }), emptySecrets(), [])).toThrow(/Choose the file/);
    const bin = buildRequest(state({ method: 'PUT', url: 'a.test', bodyType: 'binary' }), emptySecrets(), [], { __binary: file });
    expect(bin.bytes).toBe(file);
    expect(bin.headers).toEqual([['Content-Type', 'text/plain']]);
  });
  it('sends no body with GET and reports bad input plainly', () => {
    expect(buildRequest(state({ url: 'a.test', bodyContent: '{}' }), emptySecrets(), []).body).toBeUndefined();
    expect(() => buildRequest(state({ url: '' }), emptySecrets(), [])).toThrow('Enter a URL.');
    expect(() => buildRequest(state({ url: 'ftp://a' }), emptySecrets(), [])).toThrow(/Only http and https/);
    expect(() => buildRequest(state({ url: 'a.test', headers: [row('Bad Name', '1')] }), emptySecrets(), [])).toThrow(/not a valid header name/);
    expect(() => buildRequest(state({ method: 'POST', url: 'a.test', bodyContent: '{oops' }), emptySecrets(), [])).toThrow(/not valid JSON/);
    expect(() => buildRequest(state({ url: 'a.test', authType: 'oauth2' }), emptySecrets(), [])).toThrow(/get a token first/);
  });
});

describe('secrets', () => {
  it('knows which names are sensitive', () => {
    for (const n of ['Authorization', 'cookie', 'X-API-Key', 'access_token', 'password']) expect(isSensitiveName(n)).toBe(true);
    for (const n of ['Accept', 'Content-Type', 'page', 'keyword']) expect(isSensitiveName(n)).toBe(false);
  });
  it('takes typed secrets out of what is stored and puts them back in memory', () => {
    const auth = row('Authorization', 'Bearer abc'); const ref = row('X-API-Key', '{{token}}'); const plain = row('Accept', '*/*'); const p = row('access_token', 's3cr3t');
    const s = state({ url: 'https://u:pw@a.test/x?access_token=s3cr3t&page=2', params: [p, row('page', '2')], headers: [auth, ref, plain] });
    const { stored, rowSecrets } = splitSecrets(s);
    const json = JSON.stringify(toTabData(stored));
    expect(json).not.toContain('Bearer abc');
    expect(json).not.toContain('s3cr3t');
    expect(json).not.toContain('pw@');
    expect(json).toContain('{{token}}');
    expect(stored.url).toBe('https://u:@a.test/x?access_token=&page=2');
    expect(rowSecrets).toEqual({ [auth.id]: 'Bearer abc', [p.id]: 's3cr3t' });
    const back = mergeSecrets(fromTabData(JSON.parse(json)).state, rowSecrets);
    expect(back.headers[0].value).toBe('Bearer abc');
    expect(back.url).toContain('access_token=s3cr3t');
  });
  it('moves v1 auth data out of the stored tab', () => {
    const { state: s, legacySecrets } = fromTabData({ method: 'post', url: 'https://a.test', authType: 'basic', authData: { token: '', username: 'ada', password: 'Secret-Pass-9x', apiKey: '' }, bodyContent: '{}', headers: [{ key: 'A', value: '1', enabled: true }] });
    expect(legacySecrets).toMatchObject({ password: 'Secret-Pass-9x' });
    expect(s.authMeta.username).toBe('ada');
    expect(s.method).toBe('POST');
    expect(JSON.stringify(toTabData(s))).not.toContain('Secret-Pass-9x');
    expect(toTabData(s)).not.toHaveProperty('authData');
    expect(fromTabData({}).legacySecrets).toBeNull();
  });
  it('keeps secrets out of history and the local collection', () => {
    const s = state({ url: 'https://a.test?token=zzz', params: [row('token', 'zzz')], headers: [row('Cookie', 'sid=1')] });
    saveHistory([historyEntry(s, { status: 200, elapsed: 5.4, size: 2 })]);
    saveCollection({ folders: [], requests: [{ id: '1', folderId: null, name: 'r', request: s }] });
    const disk = JSON.stringify({ ...localStorage });
    expect(disk).not.toContain('zzz');
    expect(disk).not.toContain('sid=1');
    expect(loadHistory()[0]).toMatchObject({ method: 'GET', status: 200, elapsed: 5, url: 'https://a.test?token=' });
    expect(loadCollection().requests[0].request.headers[0]).toMatchObject({ key: 'Cookie', value: '' });
    expect(scrubUrl('https://a.test?token={{token}}')).toBe('https://a.test?token={{token}}');
  });
});

describe('cURL', () => {
  it('splits shell words', () => {
    expect(shellWords(`curl 'a b' "c \\"d\\"" e\\ f $'g\\n' \\\n -X POST`)).toEqual(['curl', 'a b', 'c "d"', 'e f', 'g\n', '-X', 'POST']);
  });
  it('imports a JSON POST with a bearer token as a secret', () => {
    const { state: s, secrets } = parseCurl(`curl -X POST 'https://a.test/v1/items?x=1' -H 'Content-Type: application/json' -H "Authorization: Bearer abc.def" -H 'Accept: */*' --data-raw '{"a":1}' -k --compressed`);
    expect(s.method).toBe('POST');
    expect(s.url).toBe('https://a.test/v1/items?x=1');
    expect(s.params[0]).toMatchObject({ key: 'x', value: '1' });
    expect(s.headers.filter((h) => h.key).map((h) => h.key)).toEqual(['Accept']);
    expect(s.authType).toBe('bearer');
    expect(secrets.token).toBe('abc.def');
    expect(s.bodyType).toBe('json');
    expect(JSON.parse(s.bodyContent)).toEqual({ a: 1 });
    expect(s.options.verifyTls).toBe(false);
  });
  it('imports forms, files, basic auth and -G', () => {
    const form = parseCurl(`curl https://a.test -d a=1 -d 'b=x y' -u ada:pw`);
    expect(form.state.method).toBe('POST');
    expect(form.state.bodyType).toBe('form');
    expect(form.state.form.slice(0, 2).map((r) => [r.key, r.value])).toEqual([['a', '1'], ['b', 'x y']]);
    expect([form.state.authType, form.state.authMeta.username, form.secrets.password]).toEqual(['basic', 'ada', 'pw']);
    const mp = parseCurl(`curl -F 'name=Ada' -F 'doc=@/tmp/a.pdf;type=application/pdf' https://a.test/upload`);
    expect(mp.state.bodyType).toBe('multipart');
    expect(mp.state.multipart[1]).toMatchObject({ key: 'doc', kind: 'file', fileName: 'a.pdf', contentType: 'application/pdf' });
    expect(mp.notes[0]).toMatch(/Choose the file/);
    const g = parseCurl(`curl -G https://a.test/s --data-urlencode 'q=a b'`);
    expect([g.state.method, g.state.url, g.state.bodyType]).toEqual(['GET', 'https://a.test/s?q=a%20b', 'none']);
    expect(parseCurl('curl -I https://a.test').state.method).toBe('HEAD');
    expect(() => parseCurl('wget https://a.test')).toThrow(/must start with "curl"/);
  });
  it('exports code that round-trips through the importer', () => {
    const b = buildRequest(state({ method: 'POST', url: "https://a.test/it's?x=1", params: [row('x', '1')], headers: [row('X-A', "it's")], bodyType: 'json', bodyContent: '{"a":"b c"}' }), emptySecrets(), []);
    const curl = toCode(b, 'curl', { follow: true });
    const back = parseCurl(curl);
    expect(back.state.url).toBe(b.url);
    expect(back.state.headers.filter((h) => h.key).map((h) => [h.key, h.value])).toEqual([['X-A', "it's"]]);
    expect(JSON.parse(back.state.bodyContent)).toEqual({ a: 'b c' });
    expect(toCode(b, 'fetch')).toContain('body: JSON.stringify({');
    const py = toCode(b, 'python', { timeout: 30, verifyTls: false });
    expect(py).toContain('json=payload');
    expect(py).toContain('verify=False');
    expect(toCode(b, 'httpie')).toMatch(/^http POST /);
    expect(toCode(buildRequest(state({ url: 'a.test' }), emptySecrets(), []), 'curl')).toBe('curl https://a.test/');
  });
});

describe('response tests', () => {
  const res = response('{"data":{"id":7,"tags":["a","b"],"name":"Ada"}}');
  const t = (type: any, target: string, expected: string) => ({ id: type + target, type, target, expected, enabled: true });
  it('passes and fails with the actual value', () => {
    const out = runTests([t('status', '', '2xx'), t('status', '', '404, 500-599'), t('time', '', '200'), t('time', '', '100'), t('header', 'Content-Type', 'json'), t('header', 'X-None', ''),
      t('body', '', '"Ada"'), t('jsonpath', '$.data.id', '7'), t('jsonpath', 'data.tags', '["a","b"]'), t('jsonpath', '$.data.name', 'Bob'), t('jsonpath-exists', '$.data.tags[1]', ''), t('jsonpath-exists', '$.nope', '')], res);
    expect(out.map((r) => r.pass)).toEqual([true, false, true, false, true, false, true, true, true, false, true, false]);
    expect(out[1].actual).toBe('200');
    expect(out[9].actual).toBe('Ada');
    expect(out[5].actual).toBe('header not present');
  });
  it('skips disabled tests and reports non-JSON bodies', () => {
    expect(runTests([{ ...t('status', '', '200'), enabled: false }], res)).toEqual([]);
    expect(runTests([t('jsonpath', '$.a', '1')], response('<html>'))[0]).toMatchObject({ pass: false, actual: 'The body is not JSON' });
  });
  it('reads cookies and classifies bodies', () => {
    expect(parseCookies(res.headers)).toEqual([{ name: 'sid', value: 'abc', domain: '', path: '/', expires: '', secure: true, httpOnly: true, sameSite: 'Lax' }]);
    expect(bodyKind('application/problem+json', res.body)).toBe('json');
    expect(bodyKind('image/png', new Uint8Array([1]))).toBe('image');
    expect(bodyKind('', new Uint8Array([0, 1, 2]))).toBe('binary');
    expect(bodyKind('text/html', new Uint8Array())).toBe('empty');
    expect(prettyBody('{"a":1}', 'json')).toBe('{\n  "a": 1\n}');
  });
});

describe('Postman collections', () => {
  it('exports v2.1 without secret values and imports it back', () => {
    const req = state({ name: 'Create', method: 'POST', url: 'https://a.test/items?x=1', params: [row('x', '1')], headers: [row('Authorization', 'Bearer zzz'), row('Accept', '*/*', { enabled: false })], authType: 'basic', authMeta: { ...defaultState().authMeta, username: 'ada' }, bodyType: 'json', bodyContent: '{"a":1}' });
    const doc = toPostman({ folders: [{ id: 'f', name: 'Items' }], requests: [{ id: '1', folderId: 'f', name: 'Create', request: req }, { id: '2', folderId: null, name: 'Root', request: state({ url: 'a.test', bodyType: 'form', form: [row('k', 'v')] }) }] }, 'Mine');
    expect(doc.info.schema).toContain('v2.1.0');
    expect(JSON.stringify(doc)).not.toContain('zzz');
    const item: any = doc.item[0];
    expect(item.item[0].request).toMatchObject({ method: 'POST', url: { raw: 'https://a.test/items?x=1', query: [{ key: 'x', value: '1' }] }, body: { mode: 'raw', options: { raw: { language: 'json' } } }, auth: { type: 'basic' } });
    const { collection, name } = fromPostman(JSON.parse(JSON.stringify(doc)));
    expect(name).toBe('Mine');
    expect(collection.folders.map((f) => f.name)).toEqual(['Items']);
    const [a, b] = collection.requests;
    expect([a.name, a.folderId, a.request.method, a.request.url, a.request.authType, a.request.authMeta.username]).toEqual(['Create', collection.folders[0].id, 'POST', 'https://a.test/items?x=1', 'basic', 'ada']);
    expect(a.request.headers[1]).toMatchObject({ key: 'Accept', enabled: false });
    expect([b.folderId, b.request.bodyType, b.request.form[0].key]).toEqual([null, 'form', 'k']);
  });
  it('flattens nested folders and drops secrets from a Postman file', () => {
    const { collection, skippedSecrets } = fromPostman({ info: { name: 'P' }, item: [{ name: 'A', item: [{ name: 'B', item: [{ name: 'r', request: { method: 'GET', url: 'https://a.test', header: [{ key: 'X-API-Key', value: 'live_1' }], auth: { type: 'bearer', bearer: [{ key: 'token', value: 'tok' }] } } }] }] }] });
    expect(collection.folders.map((f) => f.name)).toEqual(['A', 'A / B']);
    expect(JSON.stringify(collection)).not.toContain('live_1');
    expect(skippedSecrets).toBe(2);
    expect(() => fromPostman({ foo: 1 })).toThrow(/not a Postman collection/);
  });
});

describe('sending', () => {
  it('builds the proxy payload for text, file and multipart bodies', async () => {
    const o = { timeout: 10, follow: false, verifyTls: false };
    expect(await proxyPayload({ method: 'POST', url: 'https://a', headers: [['A', '1']], body: 'x', missing: [] }, o)).toEqual({ method: 'POST', url: 'https://a', headers: { A: '1' }, body: 'x', timeout: 10, follow_redirects: false, verify_tls: false });
    const file = new File([new Uint8Array([0, 255, 16])], 'b.bin');
    expect(await proxyPayload({ method: 'PUT', url: 'https://a', headers: [], bytes: file, missing: [] }, o)).toMatchObject({ body: 'AP8Q', body_base64: true });
    expect(await proxyPayload({ method: 'POST', url: 'https://a', headers: [], multipart: [{ name: 'a', value: '1' }, { name: 'f', filename: 'b.bin', contentType: 'x/y', file }], missing: [] }, o))
      .toMatchObject({ body: null, multipart: [{ name: 'a', value: '1' }, { name: 'f', filename: 'b.bin', content_type: 'x/y', data_base64: 'AP8Q' }] });
  });
  it('signs with AWS Signature Version 4 (the example from the AWS documentation)', async () => {
    const signed = await signAwsV4({
      method: 'GET', url: 'https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08', missing: [],
      headers: [['Content-Type', 'application/x-www-form-urlencoded; charset=utf-8']],
      sign: { accessKey: 'AKIDEXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', sessionToken: '', region: 'us-east-1', service: 'iam' },
    }, new Date('2015-08-30T12:36:00Z'));
    const h = Object.fromEntries(signed.headers);
    expect(h['X-Amz-Date']).toBe('20150830T123600Z');
    expect(h.Authorization).toBe('AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7');
  });
  it('builds and reads an OAuth 2.0 client-credentials exchange', () => {
    const body = tokenRequest({ tokenUrl: 'https://id.test/token', clientId: 'cid', clientSecret: 's e', scope: 'read', clientAuth: 'body' });
    expect(body.body).toBe('grant_type=client_credentials&scope=read&client_id=cid&client_secret=s+e');
    const basic = tokenRequest({ tokenUrl: 'https://id.test/token', clientId: 'cid', clientSecret: 'sec', scope: '', clientAuth: 'basic' });
    expect(basic.headers).toContainEqual(['Authorization', `Basic ${btoa('cid:sec')}`]);
    expect(basic.body).toBe('grant_type=client_credentials');
    expect(readTokenResponse(response('{"access_token":"at","expires_in":3600,"token_type":"Bearer"}'))).toEqual({ accessToken: 'at', tokenType: 'Bearer', expiresIn: 3600, scope: undefined });
    expect(() => readTokenResponse(response('{"error":"invalid_client","error_description":"bad secret"}', { status: 401 }))).toThrow('Token request failed: bad secret');
    expect(() => tokenRequest({ tokenUrl: '', clientId: '', clientSecret: '', scope: '', clientAuth: 'body' })).toThrow('Enter the token URL.');
  });
});
