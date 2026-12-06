import { describe, expect, it, vi } from 'vitest';
import { CODE_TARGETS, parseCurl, toCsharp, toCurl, toGo, toJava, toPhp, toPython } from './_http';
import { asHttpRequest, buildRequest, DEFAULT_STATE, exportCollections, extractValue, forStorage, hexDump, importCollections, jsonPath, oauthTokenRequest, parseSetCookies, parseTokenResponse, proxyPayload,
  pushHistory, putFile, runExtraction, sendViaBrowser, sendViaProxy, stateFromCurl, tokenStale, toPostman, upsertVars, type ClientState, type Collection } from './_httpClient';

const st = (p: Partial<ClientState>): ClientState => ({ ...DEFAULT_STATE, method: 'POST', url: 'https://api.example.com/x', headers: [], ...p });
const enc = (s: string) => new TextEncoder().encode(s);

describe('request building', () => {
  it('builds GraphQL bodies with variables and an operation name', () => {
    const b = buildRequest(st({ bodyType: 'graphql', gqlQuery: 'query Q($id: ID!) { user(id: $id) { name } }', gqlVars: '{"id":"{{uid}}"}', gqlOp: 'Q' }), [{ key: 'uid', value: '7' }]);
    expect(JSON.parse(b.body!)).toEqual({ query: 'query Q($id: ID!) { user(id: $id) { name } }', variables: { id: '7' }, operationName: 'Q' });
    expect(b.headers).toEqual([['Content-Type', 'application/json']]);
    expect(() => buildRequest(st({ bodyType: 'graphql', gqlVars: '{bad' }), [])).toThrow(/variables are not valid JSON/);
    expect(() => buildRequest(st({ bodyType: 'graphql', gqlVars: '[1]' }), [])).toThrow(/JSON object/);
    expect(JSON.parse(buildRequest(st({ bodyType: 'graphql', gqlQuery: '{ me { id } }', gqlVars: '' }), []).body!)).toEqual({ query: '{ me { id } }' });
  });
  it('builds multipart parts with files and drops a hand-written Content-Type', () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'a.png', { type: 'image/png' });
    const b = buildRequest(st({ bodyType: 'multipart', headers: [{ on: true, key: 'Content-Type', value: 'multipart/form-data' }, { on: true, key: 'X-A', value: '1' }],
      multipart: [{ on: true, key: 'title', value: '{{t}}', type: 'text' }, { on: true, key: 'file', value: '', type: 'file', fileId: putFile(file), fileName: 'a.png' }, { on: false, key: 'off', value: 'x' }, { on: true, key: '', value: '' }] }), [{ key: 't', value: 'Hi' }]);
    expect(b.headers).toEqual([['X-A', '1']]);
    expect(b.body).toBeUndefined();
    expect(b.parts).toEqual([{ name: 'title', value: 'Hi', contentType: undefined }, { name: 'file', file, contentType: 'image/png' }]);
    expect(asHttpRequest(b).form).toEqual([['title', 'Hi'], ['file', '@a.png;type=image/png']]);
    expect(() => buildRequest(st({ bodyType: 'multipart', multipart: [{ on: true, key: 'f', value: '', type: 'file', fileName: 'gone.bin' }] }), [])).toThrow(/gone\.bin/);
  });
  it('builds binary bodies, raw content types and query API keys', () => {
    const file = new File([new Uint8Array(4)], 'd.bin');
    const b = buildRequest(st({ bodyType: 'binary', binId: putFile(file), binName: 'd.bin', binType: '' }), []);
    expect(b.file).toBe(file); expect(b.headers).toEqual([['Content-Type', 'application/octet-stream']]);
    expect(asHttpRequest(b, { follow: false, insecure: true })).toMatchObject({ bodyFile: 'd.bin', followRedirects: false, insecure: true });
    expect(() => buildRequest(st({ bodyType: 'binary' }), [])).toThrow(/Choose a file/);
    expect(buildRequest(st({ bodyType: 'text', rawType: 'text/csv', body: 'a,b' }), []).headers).toEqual([['Content-Type', 'text/csv']]);
    const k = buildRequest(st({ method: 'GET', auth: 'apikey', keyIn: 'query', keyName: 'api_key', keyValue: 's e' }), []);
    expect(k.url).toBe('https://api.example.com/x?api_key=s+e'); expect(k.headers).toEqual([]);
    expect(buildRequest(st({ method: 'GET', auth: 'oauth2', oaToken: 'TK' }), []).headers).toEqual([['Authorization', 'Bearer TK']]);
  });
});

describe('proxy payload and senders', () => {
  it('encodes files for the backend and only sends new fields when they differ from the defaults', async () => {
    const o = { timeout: 30, follow: true };
    expect(await proxyPayload(buildRequest(st({ bodyType: 'json', body: '{"a":1}' }), []), o)).toEqual({ method: 'POST', url: 'https://api.example.com/x', headers: { 'Content-Type': 'application/json' }, body: '{"a":1}', timeout: 30, follow_redirects: true });
    const file = new File([new Uint8Array([0, 255, 16])], 'a.bin', { type: 'application/x-thing' });
    const bin = await proxyPayload(buildRequest(st({ bodyType: 'binary', binId: putFile(file) }), []), { ...o, verifyTls: false, maxRedirects: 3 });
    expect(bin).toMatchObject({ body: 'AP8Q', body_base64: true, verify_tls: false, max_redirects: 3 });
    const mp = await proxyPayload(buildRequest(st({ bodyType: 'multipart', multipart: [{ on: true, key: 'n', value: 'v', type: 'text' }, { on: true, key: 'f', value: '', type: 'file', fileId: putFile(file) }] }), []), o);
    expect(mp.body).toBeNull();
    expect(mp.multipart).toEqual([{ name: 'n', value: 'v' }, { name: 'f', filename: 'a.bin', content_type: 'application/x-thing', data_base64: 'AP8Q' }]);
  });
  it('reads timing, redirect chain and TLS details from the proxy answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 200, status_text: 'OK', http_version: 'HTTP/1.1', headers: [['set-cookie', 'a=1']], body: btoa('hi'), elapsed_ms: 40, size: 2, url: 'https://e.com/b', redirects: 1,
      timing: { dns_ms: 1, connect_ms: 2, tls_ms: 3, send_ms: 0.1, wait_ms: 30, download_ms: 4, total_ms: 40, connections: 2 }, chain: [{ status: 301, status_text: 'Moved', url: 'https://e.com/a', location: '/b', elapsed_ms: 5 }],
      tls: { version: 'TLSv1.3', cipher: 'X' }, tls_verified: true, remote_address: '1.2.3.4:443', wire_size: 2, request: { method: 'GET', url: 'https://e.com/b', headers: [['host', 'e.com']], body_size: 0 } }), { status: 200 })));
    try {
      const r = await sendViaProxy(buildRequest(st({ method: 'GET' }), []), { timeout: 5, follow: true });
      expect(r).toMatchObject({ via: 'proxy', httpVersion: 'HTTP/1.1', remote: '1.2.3.4:443', timing: { dns: 1, connect: 2, tls: 3, wait: 30, download: 4, total: 40 }, chain: [{ status: 301, statusText: 'Moved', location: '/b' }], tls: { version: 'TLSv1.3' }, sent: { method: 'GET', headers: [['host', 'e.com']] } });
      expect(new TextDecoder().decode(r.body)).toBe('hi');
    } finally { vi.unstubAllGlobals(); }
  });
  it('sends multipart and binary bodies from the browser as FormData and File', async () => {
    const seen: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: any, init: any) => { seen.push(init); return new Response('ok', { status: 201 }); }));
    try {
      const file = new File([new Uint8Array(2)], 'a.bin');
      const r = await sendViaBrowser(buildRequest(st({ bodyType: 'multipart', multipart: [{ on: true, key: 'n', value: 'v', type: 'text' }, { on: true, key: 'f', value: '', type: 'file', fileId: putFile(file) }] }), []), { timeout: 5, follow: false });
      expect(r).toMatchObject({ status: 201, via: 'browser' }); expect(r.timing!.total).toBeGreaterThanOrEqual(0);
      expect(seen[0].body).toBeInstanceOf(FormData); expect(seen[0].body.get('n')).toBe('v'); expect((seen[0].body.get('f') as File).name).toBe('a.bin'); expect(seen[0].redirect).toBe('manual');
      await sendViaBrowser(buildRequest(st({ bodyType: 'binary', binId: putFile(file) }), []), { timeout: 5, follow: true });
      expect(seen[1].body).toBe(file);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('OAuth 2 client credentials', () => {
  const base = st({ auth: 'oauth2', tokenUrl: 'https://auth.example.com/token', clientId: '{{id}}', clientSecret: 's:e c', scope: 'read write', audience: '' });
  it('builds the token request both ways', () => {
    const a = oauthTokenRequest(base, [{ key: 'id', value: 'my id' }]);
    expect(a).toMatchObject({ method: 'POST', url: 'https://auth.example.com/token', body: 'grant_type=client_credentials&scope=read+write' });
    expect(a.headers).toContainEqual(['Authorization', `Basic ${btoa('my+id:s%3Ae+c')}`]);
    const b = oauthTokenRequest({ ...base, clientAuth: 'body', audience: 'api' }, [{ key: 'id', value: 'abc' }]);
    expect(b.body).toBe('grant_type=client_credentials&scope=read+write&audience=api&client_id=abc&client_secret=s%3Ae+c');
    expect(b.headers.some(([k]) => k === 'Authorization')).toBe(false);
    expect(() => oauthTokenRequest({ ...base, tokenUrl: '' }, [])).toThrow(/token URL/);
    expect(() => oauthTokenRequest({ ...base, clientId: '' }, [])).toThrow(/client ID/);
  });
  it('reads token responses and knows when a token is stale', () => {
    expect(parseTokenResponse({ status: 200, body: enc('{"access_token":"T","expires_in":3600,"token_type":"Bearer"}') }, 1000)).toEqual({ token: 'T', expires: 3601000, type: 'Bearer', scope: undefined });
    expect(() => parseTokenResponse({ status: 401, body: enc('{"error":"invalid_client","error_description":"Bad secret"}') })).toThrow(/401: Bad secret/);
    expect(() => parseTokenResponse({ status: 502, body: enc('<html>') })).toThrow(/without JSON/);
    expect(tokenStale(st({ oaToken: '' }))).toBe(true);
    expect(tokenStale(st({ oaToken: 'T', oaExpires: 0 }))).toBe(false);
    expect(tokenStale(st({ oaToken: 'T', oaExpires: 10_000 }), 9_000)).toBe(true);
    expect(tokenStale(st({ oaToken: 'T', oaExpires: 100_000 }), 9_000)).toBe(false);
  });
});

describe('response helpers', () => {
  const res = { status: 201, headers: [['Content-Type', 'application/json'], ['X-Request-Id', 'r-1'], ['Set-Cookie', 'sid=abc; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=60'], ['set-cookie', 'theme=dark; Domain=e.com; Expires=Wed, 01 Jan 2031 00:00:00 GMT']] as [string, string][] };
  const body = '{"data":{"token":"T0K","items":[{"id":1},{"id":2}]},"n":5}';
  it('parses Set-Cookie headers', () => {
    expect(parseSetCookies(res.headers)).toEqual([
      { name: 'sid', value: 'abc', domain: '', path: '/', expires: '', maxAge: '60', secure: true, httpOnly: true, sameSite: 'Lax' },
      { name: 'theme', value: 'dark', domain: 'e.com', path: '', expires: 'Wed, 01 Jan 2031 00:00:00 GMT', maxAge: '', secure: false, httpOnly: false, sameSite: '' }]);
  });
  it('extracts values by JSON path, header, cookie, regex and status', async () => {
    expect(await jsonPath(JSON.parse(body), '$.data.items[*].id')).toEqual([1, 2]);
    const get = (from: any, expr: string) => extractValue({ on: true, name: 'v', from, expr }, res, body);
    expect(await get('json', '$.data.token')).toBe('T0K');
    expect(await get('json', 'data.items[1]')).toBe('{"id":2}');
    expect(await get('json', 'n')).toBe('5');
    expect(await get('json', '$.nope')).toBeUndefined();
    expect(await get('header', 'x-request-id')).toBe('r-1');
    expect(await get('cookie', 'sid')).toBe('abc');
    expect(await get('regex', '"token":"([^"]+)"')).toBe('T0K');
    expect(await get('status', '')).toBe('201');
    await expect(extractValue({ on: true, name: 'v', from: 'json', expr: 'a' }, res, 'not json')).rejects.toThrow(/not JSON/);
    const found = await runExtraction([{ on: true, name: 'token', from: 'json', expr: 'data.token' }, { on: true, name: 'bad name', from: 'status', expr: '' }, { on: true, name: 'gone', from: 'header', expr: 'X-No' }, { on: false, name: 'off', from: 'status', expr: '' }, { on: true, name: 're', from: 'regex', expr: '(' }], res, body);
    expect(found.map((f) => [f.name, f.value, !!f.error])).toEqual([['token', 'T0K', false], ['bad name', undefined, true], ['gone', undefined, true], ['re', undefined, true]]);
    expect(upsertVars([{ key: 'token', value: 'old', secret: true }, { key: 'x', value: '1' }], [...found, { name: 'fresh', value: 'n' }])).toEqual([{ key: 'token', value: 'T0K', secret: true }, { key: 'x', value: '1' }, { key: 'fresh', value: 'n' }]);
  });
  it('dumps bytes as hex', () => {
    expect(hexDump(enc('Hello, world! 123'))).toBe('00000000  48 65 6c 6c 6f 2c 20 77  6f 72 6c 64 21 20 31 32  |Hello, world! 12|\n00000010  33                                                |3|');
    expect(hexDump(new Uint8Array(40), 16)).toContain('... 24 more bytes');
  });
});

describe('curl import, collections and code', () => {
  it('loads curl commands into the editor state', () => {
    const a = stateFromCurl(parseCurl(`curl -k 'https://e.com/up?x=1' -H 'Authorization: Bearer abc' -F 'file=@/tmp/a.png;type=image/png' -F name=x`));
    expect(a).toMatchObject({ method: 'POST', url: 'https://e.com/up', bodyType: 'multipart', auth: 'bearer', token: 'abc', verifyTls: false });
    expect(a.params[0]).toEqual({ on: true, key: 'x', value: '1' });
    expect(a.headers).toEqual([{ on: true, key: '', value: '' }]);
    expect(a.multipart!.slice(0, 2)).toEqual([{ on: true, key: 'file', value: '', type: 'file', fileName: 'a.png', contentType: 'image/png' }, { on: true, key: 'name', value: 'x', type: 'text' }]);
    const g = stateFromCurl(parseCurl(`curl https://e.com/graphql --json '{"query":"query { me { id } }","variables":{"a":1}}'`));
    expect(g).toMatchObject({ bodyType: 'graphql', gqlQuery: 'query { me { id } }', gqlVars: '{\n  "a": 1\n}' });
    const b = stateFromCurl(parseCurl(`curl -X PUT https://e.com/f -H 'Content-Type: application/zip' --data-binary @./dump.zip`));
    expect(b).toMatchObject({ method: 'PUT', bodyType: 'binary', binName: 'dump.zip', binType: 'application/zip' });
    expect(stateFromCurl(parseCurl(`curl https://e.com -d a=1 -u me:pw`))).toMatchObject({ bodyType: 'form', auth: 'basic', user: 'me', pass: 'pw', form: [{ on: true, key: 'a', value: '1' }, { on: true, key: '', value: '' }] });
  });
  it('round-trips collections through the Devvy and Postman formats', () => {
    const c: Collection = { id: 'c', name: 'API', requests: [
      { id: '1', name: 'Login', state: st({ bodyType: 'json', body: '{"u":"{{user}}"}', headers: [{ on: true, key: 'Accept', value: 'application/json' }, { on: false, key: 'X-Off', value: '1' }, { on: true, key: '', value: '' }], params: [{ on: true, key: 'v', value: '2' }], auth: 'basic', user: 'a', pass: 'b', oaToken: 'secret-token' }) },
      { id: '2', name: 'Upload', state: st({ bodyType: 'multipart', multipart: [{ on: true, key: 'f', value: '', type: 'file', fileId: 'f1', fileName: 'a.png' }, { on: true, key: 't', value: 'x', type: 'text' }], auth: 'apikey', keyName: 'k', keyValue: 'v', keyIn: 'query' }) },
      { id: '3', name: 'Gql', state: st({ bodyType: 'graphql', gqlQuery: '{ me }', gqlVars: '{}', auth: 'oauth2', tokenUrl: 'https://a/t', clientId: 'id', clientAuth: 'body' }) },
      { id: '4', name: 'Form', state: st({ bodyType: 'form', form: [{ on: true, key: 'a', value: '1' }], auth: 'bearer', token: '{{t}}' }) }] };
    const own = exportCollections([c]);
    expect(own).not.toContain('secret-token'); expect(own).not.toContain('"fileId"');
    const back = importCollections(own);
    expect(back[0].name).toBe('API'); expect(back[0].requests.map((r) => r.name)).toEqual(['Login', 'Upload', 'Gql', 'Form']);
    expect(back[0].requests[0].state).toMatchObject({ body: '{"u":"{{user}}"}', user: 'a', oaToken: '' });

    const pm: any = toPostman(c);
    expect(pm.info.schema).toContain('v2.1.0');
    expect(pm.item[0].request).toMatchObject({ method: 'POST', url: { raw: 'https://api.example.com/x?v=2' }, body: { mode: 'raw', options: { raw: { language: 'json' } } }, auth: { type: 'basic' } });
    expect(pm.item[0].request.header).toEqual([{ key: 'Accept', value: 'application/json' }, { key: 'X-Off', value: '1', disabled: true }]);
    const [p] = importCollections(JSON.stringify({ ...pm, item: [{ name: 'Folder', item: pm.item }] }));
    expect(p.requests.map((r) => r.name)).toEqual(['Folder / Login', 'Folder / Upload', 'Folder / Gql', 'Folder / Form']);
    expect(p.requests[0].state).toMatchObject({ method: 'POST', url: 'https://api.example.com/x', bodyType: 'json', auth: 'basic', user: 'a', pass: 'b' });
    expect(p.requests[0].state.params[0]).toEqual({ on: true, key: 'v', value: '2' });
    expect(p.requests[0].state.headers[1]).toEqual({ on: false, key: 'X-Off', value: '1' });
    expect(p.requests[1].state).toMatchObject({ bodyType: 'multipart', auth: 'apikey', keyName: 'k', keyIn: 'query' });
    expect(p.requests[1].state.multipart![0]).toMatchObject({ key: 'f', type: 'file', fileName: 'a.png' });
    expect(p.requests[2].state).toMatchObject({ bodyType: 'graphql', gqlQuery: '{ me }', auth: 'oauth2', tokenUrl: 'https://a/t', clientAuth: 'body' });
    expect(p.requests[3].state).toMatchObject({ bodyType: 'form', auth: 'bearer', token: '{{t}}' });
    expect(() => importCollections('{"a":1}')).toThrow(/neither/);
    expect(() => importCollections('nope')).toThrow(/valid JSON/);
  });
  it('keeps history newest first, capped, without tokens', () => {
    let h = pushHistory([], st({ oaToken: 'T' }), { status: 200, elapsed: 5, size: 1 });
    for (let i = 0; i < 5; i++) h = pushHistory(h, st({ url: `https://e.com/${i}` }), { status: 404, elapsed: 1, size: 0 }, 3);
    expect(h.length).toBe(3); expect(h[0].state.url).toBe('https://e.com/4'); expect(h[0].status).toBe(404);
    expect(forStorage(st({ oaToken: 'T', oaExpires: 9, binId: 'x' }))).toMatchObject({ oaToken: '', oaExpires: 0, binId: '' });
  });
  it('generates code in every language', () => {
    const r = parseCurl(`curl -X POST 'https://api.example.com/v1/users' -H 'Accept: application/json' -H 'Content-Type: application/json' -d '{"name":"Ada \\"L\\""}'`);
    expect(CODE_TARGETS.map((t) => t.id)).toEqual(['curl', 'fetch', 'axios', 'python', 'go', 'java', 'csharp', 'php', 'httpie']);
    for (const t of CODE_TARGETS) expect(t.make(r)).toContain('api.example.com/v1/users');
    const go = toGo(r);
    expect(go).toContain('http.NewRequest("POST", "https://api.example.com/v1/users", strings.NewReader(`{"name":"Ada \\"L\\""}`))');
    expect(go).toContain('req.Header.Set("Accept", "application/json")');
    expect(go.indexOf('"fmt"')).toBeLessThan(go.indexOf('"strings"'));
    expect(toGo({ ...r, insecure: true, followRedirects: false })).toMatch(/"crypto\/tls"[\s\S]*ErrUseLastResponse[\s\S]*InsecureSkipVerify: true/);
    expect(toJava(r)).toContain('.method("POST", HttpRequest.BodyPublishers.ofString("{\\"name\\":\\"Ada \\\\\\"L\\\\\\"\\"}"))');
    expect(toCsharp(r)).toContain('new StringContent("{\\"name\\":\\"Ada \\\\\\"L\\\\\\"\\"}", Encoding.UTF8, "application/json")');
    expect(toCsharp(r)).not.toContain('TryAddWithoutValidation("Content-Type"');
    expect(toPhp(r)).toContain(`CURLOPT_POSTFIELDS => '{"name":"Ada \\\\"L\\\\""}',`);
    const up = parseCurl(`curl https://e.com/up -F 'file=@a.png' -F name=x`);
    expect(toGo(up)).toContain('w.CreateFormFile("file", "a.png")');
    expect(toPhp(up)).toContain(`'file' => new CURLFile('a.png'),`);
    expect(toCsharp(up)).toContain('form.Add(new StringContent("x"), "name");');
    const bin = parseCurl(`curl -X PUT https://e.com/f --data-binary @dump.zip`);
    expect(bin).toMatchObject({ method: 'PUT', bodyFile: 'dump.zip' });
    expect(toCurl(bin, { multiline: false })).toBe(`curl -X PUT 'https://e.com/f' --data-binary '@dump.zip'`);
    expect(toPython(bin)).toContain(`data = open('dump.zip', 'rb')`);
    expect(toJava(bin)).toContain('BodyPublishers.ofFile(Path.of("dump.zip"))');
  });
});

describe('credentials and storage', () => {
  it('leaves typed credentials out of what is stored, and keeps {{references}}', async () => {
    const { forStorage, hasTypedSecrets, DEFAULT_STATE } = await import('./_httpClient');
    const typed = { ...DEFAULT_STATE, token: 'tok-123', pass: 'pw', keyValue: '{{api_key}}', clientSecret: 'cs', headers: [{ on: true, key: 'Authorization', value: 'Bearer abc' }, { on: true, key: 'Cookie', value: '{{cookie}}' }, { on: true, key: 'Accept', value: 'a/b' }], params: [{ on: true, key: 'api_key', value: 'k1' }] };
    expect(hasTypedSecrets(typed)).toBe(true);
    const stored = forStorage(typed);
    expect(JSON.stringify(stored)).not.toMatch(/tok-123|"pw"|"cs"|Bearer abc|k1/);
    expect(stored.keyValue).toBe('{{api_key}}');
    expect(stored.headers.map((h) => h.value)).toEqual(['', '{{cookie}}', 'a/b']);
    expect(forStorage(typed, true).token).toBe('tok-123');
    expect(hasTypedSecrets(stored)).toBe(false);
  });
});
