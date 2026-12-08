/** REST API Tester: OAuth grants, Digest, scripts, the request engine and the collection runner. */
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultState, emptySecrets, buildRequest, syncUrl, type Built, type RequestState, type ResponseData } from '@/api/rest-model';
import {
  digestAuthorization, discover, discoveryUrls, expiryText, md5, parseDigestChallenge, pollDevice, readCallback, readTokens, refreshIfNeeded,
  startAuthorization, startDevice, tokenRequestFor, tokenStatus,
} from '@/api/rest-auth';
import { inlineExec, runScript, wrapScript, type ScriptContext } from '@/api/rest-scripts';
import { send } from '@/api/rest-send';
import { authRefsOf, isSecretVarName, loadCollectionVars, saveCollection, saveCollectionVars, type SavedRequest } from '@/api/rest-io';
import { parseDataFile, runCollection, toHtmlReport, toJUnit, toJsonReport } from '@/api/rest-runner';
import { commitVars, currentVars, executeGrpc, executeItem, executeRequest, listSavedRequests, mergeVars, sendSavedRequest, type RunVars } from '@/apitools/engine';
import { useStore } from '~/state/store';

const te = new TextEncoder();
const res = (status: number, body: unknown, headers: [string, string][] = [['content-type', 'application/json']]): ResponseData => {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, statusText: status === 200 ? 'OK' : 'ERR', headers, body: te.encode(text), elapsed: 12, size: text.length, via: 'proxy', url: 'https://x' };
};
const form = (b: Built) => Object.fromEntries(new URLSearchParams(b.body));
const vars = (environment: Record<string, string> = {}): RunVars => ({ environment, collection: {}, data: {}, locals: {} });
const state = (patch: Partial<RequestState>): RequestState => ({ ...defaultState(), bodyType: 'none', ...patch });

beforeEach(() => localStorage.clear());

describe('OAuth 2.0', () => {
  const base = { tokenUrl: 'https://id.test/token', clientId: 'app', clientSecret: 's3', scope: 'read', audience: '', clientAuth: 'body' as const };
  it('builds the token request of each grant', () => {
    expect(form(tokenRequestFor({ ...base, grant: 'client_credentials' }))).toEqual({ grant_type: 'client_credentials', scope: 'read', client_id: 'app', client_secret: 's3' });
    expect(form(tokenRequestFor({ ...base, grant: 'authorization_code', code: 'C', redirectUri: 'http://localhost/cb', codeVerifier: 'V' })))
      .toEqual({ grant_type: 'authorization_code', code: 'C', redirect_uri: 'http://localhost/cb', code_verifier: 'V', client_id: 'app', client_secret: 's3' });
    expect(form(tokenRequestFor({ ...base, grant: 'password', username: 'u', password: 'p' }))).toMatchObject({ grant_type: 'password', username: 'u', password: 'p', scope: 'read' });
    expect(form(tokenRequestFor({ ...base, grant: 'refresh_token', refreshToken: 'R' }))).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'R' });
    expect(form(tokenRequestFor({ ...base, grant: 'device_code', deviceCode: 'D' })).grant_type).toBe('urn:ietf:params:oauth:grant-type:device_code');
    const basic = tokenRequestFor({ ...base, grant: 'client_credentials', clientAuth: 'basic' });
    expect(basic.headers.find(([k]) => k === 'Authorization')?.[1]).toBe(`Basic ${btoa('app:s3')}`);
    expect(form(basic).client_secret).toBeUndefined();
    expect(() => tokenRequestFor({ ...base, grant: 'refresh_token' })).toThrow(/no refresh token/);
    // A public client names itself in the body even when Basic is chosen.
    expect(form(tokenRequestFor({ ...base, clientSecret: '', clientAuth: 'basic', grant: 'authorization_code', code: 'C', redirectUri: 'x' })).client_id).toBe('app');
  });
  it('reads tokens with their expiry, and errors', () => {
    const t = readTokens(res(200, { access_token: 'A', refresh_token: 'R', expires_in: 3600, id_token: 'I' }), 1000);
    expect(t).toMatchObject({ accessToken: 'A', refreshToken: 'R', expiresAt: 3_601_000, idToken: 'I' });
    expect(() => readTokens(res(400, { error: 'invalid_grant', error_description: 'bad code' }))).toThrow('Token request failed: bad code');
    expect(tokenStatus({ accessToken: '', tokenExpiresAt: 0 })).toBe('none');
    expect(tokenStatus({ accessToken: 'A', tokenExpiresAt: 0 })).toBe('unknown');
    expect(tokenStatus({ accessToken: 'A', tokenExpiresAt: 50_000 }, 30_000)).toBe('expiring');
    expect(tokenStatus({ accessToken: 'A', tokenExpiresAt: 50_000 }, 60_000)).toBe('expired');
    expect(expiryText({ accessToken: 'A', tokenExpiresAt: 700_000 }, 100_000)).toBe('Token valid for 10 min');
  });
  it('builds a PKCE authorization URL and reads the callback', async () => {
    const s = await startAuthorization({ authUrl: 'https://id.test/authorize?tenant=1', clientId: 'app', scope: 'openid profile', audience: '', redirectUri: 'http://localhost:5175/oauth-callback.html', usePkce: true });
    const u = new URL(s.url);
    expect(u.searchParams.get('tenant')).toBe('1');
    expect(u.searchParams.get('response_type')).toBe('code');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('state')).toBe(s.state);
    expect(s.codeVerifier.length).toBeGreaterThanOrEqual(43);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s.codeVerifier)));
    const expected = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(u.searchParams.get('code_challenge')).toBe(expected);
    expect(readCallback(`${s.redirectUri}?code=XYZ&state=${s.state}`, s.state)).toBe('XYZ');
    expect(() => readCallback(`${s.redirectUri}?code=XYZ&state=other`, s.state)).toThrow(/state mismatch/);
    expect(() => readCallback(`${s.redirectUri}?error=access_denied&error_description=No`, s.state)).toThrow('Sign-in was refused: No');
  });
  it('discovers endpoints from an issuer, trying both well-known documents', async () => {
    expect(discoveryUrls('https://id.test/realms/a/')).toEqual(['https://id.test/realms/a/.well-known/openid-configuration', 'https://id.test/.well-known/oauth-authorization-server/realms/a']);
    const asked: string[] = [];
    const d = await discover('id.test', async (b) => { asked.push(b.url); return asked.length === 1 ? res(404, 'no') : res(200, { issuer: 'https://id.test', token_endpoint: 'https://id.test/t', authorization_endpoint: 'https://id.test/a', device_authorization_endpoint: 'https://id.test/d' }); });
    expect(asked.length).toBe(2);
    expect(d).toMatchObject({ tokenUrl: 'https://id.test/t', authUrl: 'https://id.test/a', deviceUrl: 'https://id.test/d' });
    await expect(discover('id.test', async () => res(404, 'no'))).rejects.toThrow(/No discovery document/);
  });
  it('runs the device flow: pending, slow_down, then tokens', async () => {
    const start = await startDevice({ deviceUrl: 'https://id.test/d', clientId: 'app', clientSecret: '', scope: 'x', audience: '', clientAuth: 'body' },
      async () => res(200, { device_code: 'DC', user_code: 'ABCD-EFGH', verification_uri: 'https://id.test/device', interval: 2, expires_in: 60 }), 0);
    expect(start).toMatchObject({ userCode: 'ABCD-EFGH', interval: 2 });
    const answers = [res(400, { error: 'authorization_pending' }), res(400, { error: 'slow_down' }), res(200, { access_token: 'A' })];
    const waits: number[] = [];
    const t = await pollDevice(start, { tokenUrl: 'https://id.test/t', clientId: 'app', clientSecret: '', scope: '', audience: '', clientAuth: 'body' }, async () => answers.shift()!, { sleep: async (ms) => { waits.push(ms); }, now: () => 0 });
    expect(t.accessToken).toBe('A');
    expect(waits).toEqual([2000, 2000, 7000]);
    await expect(pollDevice(start, { tokenUrl: 'https://id.test/t', clientId: 'app', clientSecret: '', scope: '', audience: '', clientAuth: 'body' }, async () => res(400, { error: 'access_denied' }), { sleep: async () => {}, now: () => 0 })).rejects.toThrow(/access_denied/);
  });
  it('renews an expiring token with the refresh token, and leaves a valid one alone', async () => {
    const meta = { ...defaultState().authMeta, tokenUrl: 'https://id.test/t', clientId: 'app', grant: 'authorization_code' as const };
    const sent: Built[] = [];
    const sendFn = async (b: Built) => { sent.push(b); return res(200, { access_token: 'NEW', expires_in: 60 }); };
    expect(await refreshIfNeeded(meta, { ...emptySecrets(), accessToken: 'A', refreshToken: 'R', tokenExpiresAt: Date.now() + 600_000 }, (s) => s, sendFn)).toBeNull();
    const t = await refreshIfNeeded(meta, { ...emptySecrets(), accessToken: 'A', refreshToken: 'R', tokenExpiresAt: Date.now() + 5_000 }, (s) => s, sendFn);
    expect(t?.accessToken).toBe('NEW');
    expect(form(sent[0])).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'R' });
    // Without a refresh token and with a sign-in grant, nothing can be done without the user.
    expect(await refreshIfNeeded(meta, { ...emptySecrets(), accessToken: 'A', tokenExpiresAt: 1 }, (s) => s, sendFn)).toBeNull();
  });
});

describe('Digest auth', () => {
  it('computes MD5', () => {
    expect(md5('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5('The quick brown fox jumps over the lazy dog')).toBe('9e107d9d372bb6826bd81d3542a419d6');
    expect(md5('a'.repeat(120))).toBe(md5(te.encode('a'.repeat(120))));
  });
  it('answers the RFC 2617 and RFC 7616 example challenges', async () => {
    const c = parseDigestChallenge('Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"')!;
    expect(c).toMatchObject({ realm: 'testrealm@host.com', qop: 'auth,auth-int' });
    const h = await digestAuthorization(c, { username: 'Mufasa', password: 'Circle Of Life', method: 'GET', uri: '/dir/index.html', cnonce: '0a4f113b', nc: 1 });
    expect(h).toContain('response="6629fae49393a05397450978507c4ef1"');
    expect(h).toContain('qop=auth, nc=00000001, cnonce="0a4f113b"');
    const c2 = parseDigestChallenge('Digest realm="http-auth@example.org", qop="auth, auth-int", algorithm=SHA-256, nonce="7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v", opaque="FQhe/qaU925kfnzjCev0ciny7QMkPqMAFRtzCUYo5tdS"')!;
    const h2 = await digestAuthorization(c2, { username: 'Mufasa', password: 'Circle of Life', method: 'GET', uri: '/dir/index.html', cnonce: 'f2/wE4q74E6zIJEtWaHKaf5wv/H5QzzpXusqGemxURZJ', nc: 1 });
    expect(h2).toContain('response="753927fa0e85d155564e2e272a28d1802ca10daf4496794697cf8db5856cb6c1"');
    expect(parseDigestChallenge('Basic realm="x"')).toBeNull();
  });
  it('sends twice: the challenge, then the answer', async () => {
    const built = buildRequest(syncUrl(state({ url: 'https://a.test/p?x=1', authType: 'digest', authMeta: { ...defaultState().authMeta, username: 'u' } })), { ...emptySecrets(), password: 'p' }, []);
    expect(built.digest).toEqual({ username: 'u', password: 'p' });
    const calls: any[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: any) => {
      const payload = JSON.parse(init.body); calls.push(payload);
      const ok = !!payload.headers.Authorization;
      return new Response(JSON.stringify({ status: ok ? 200 : 401, status_text: '', headers: ok ? [] : [['www-authenticate', 'Digest realm="r", nonce="n", qop="auth"']], body: '', elapsed_ms: 1, size: 0 }), { status: 200 });
    }) as any;
    try {
      const r = await send(built, 'proxy', { timeout: 5, follow: true, verifyTls: true });
      expect(r.status).toBe(200);
      expect(calls.length).toBe(2);
      expect(calls[1].headers.Authorization).toMatch(/^Digest username="u", realm="r", nonce="n", uri="\/p\?x=1", response="[0-9a-f]{32}", qop=auth/);
      expect(r.notes?.join(' ')).toMatch(/Digest auth/);
    } finally { globalThis.fetch = real; }
  });
});

describe('scripts', () => {
  const ctx = (patch: Partial<ScriptContext> = {}): ScriptContext => ({
    event: 'test', request: { method: 'GET', url: 'https://a.test/x', headers: [['Accept', 'a/b']], body: null },
    response: { code: 200, status: 'OK', headers: [['Content-Type', 'application/json']], body: '{"id":7,"tags":["a","b"],"user":{"name":"Ada"}}', responseTime: 40, size: 48 },
    environment: { base: 'https://a.test' }, collection: { tenant: 't1' }, data: { row: 'r1' }, info: { requestName: 'Get x', iteration: 0, iterationCount: 1 }, ...patch,
  });
  const run = (code: string, c = ctx()) => runScript(code, c, { exec: inlineExec });

  it('runs tests with expect and reports each one', async () => {
    const out = await run(`
      pm.test('status', () => { pm.response.to.have.status(200); pm.expect(pm.response.code).to.be.oneOf([200, 201]); });
      pm.test('body', () => {
        const j = pm.response.json();
        pm.expect(j.id).to.equal(7); pm.expect(j.tags).to.have.lengthOf(2).and.include('a'); pm.expect(j.user).to.eql({ name: 'Ada' });
        pm.expect(j).to.have.property('user'); pm.expect(j.id).to.be.a('number').and.above(5).and.not.below(7);
        pm.expect(pm.response.headers.get('content-type')).to.match(/json/); pm.expect(j.missing).to.be.undefined; pm.expect(j.tags).to.not.be.empty;
      });
      pm.test('fails', () => { pm.expect(pm.response.json().id).to.equal(8); });
      pm.test('async', async () => { await Promise.resolve(); throw new Error('late'); });
      pm.test.skip('later');
      console.log('time', pm.response.responseTime);
    `);
    expect(out.ok).toBe(true);
    expect(out.tests.map((t) => [t.name, t.pass])).toEqual([['status', true], ['body', true], ['fails', false], ['async', false], ['later', true]]);
    expect(out.tests[2].error).toBe('expected 7 to equal 8');
    expect(out.tests[3].error).toBe('late');
    expect(out.logs).toEqual(['time 40']);
  });
  it('gets and sets variables and changes the request', async () => {
    const out = await run(`
      pm.environment.set('token', 7); pm.environment.unset('base');
      pm.collectionVariables.set('seen', { a: 1 });
      pm.variables.set('local', 'L');
      pm.request.headers.set('X-Trace', pm.variables.get('row') + '-' + pm.variables.get('tenant') + '-' + pm.info.requestName);
      pm.request.url = pm.variables.replaceIn('{{base}}/y');
      pm.execution.setNextRequest('Other');
    `, ctx({ event: 'prerequest', response: null }));
    expect(out.environment).toEqual({ token: '7', base: null });
    expect(out.collection).toEqual({ seen: '{"a":1}' });
    expect(out.locals).toEqual({ local: 'L' });
    expect(out.request.headers).toContainEqual(['X-Trace', 'r1-t1-Get x']);
    expect(out.request.url).toBe('{{base}}/y');
    expect(out.nextRequest).toBe('Other');
  });
  it('reports script errors and has no network or DOM API', async () => {
    const bad = await run('const x = ;');
    expect(bad.ok).toBe(false);
    const thrown = await run("pm.test('a', () => {}); null.x;");
    expect(thrown.ok).toBe(false);
    expect(thrown.tests.length).toBe(1);
    expect((await run('pm.sendRequest("https://x")')).error).toMatch(/not available/);
    expect((await run('')).tests).toEqual([]);
    expect(wrapScript('1')).not.toMatch(/fetch\(|XMLHttpRequest|document\./);
  });
});

describe('engine', () => {
  it('runs pre-script, variables, send, checks and post-script in order', async () => {
    const sent: Built[] = [];
    const s = state({
      name: 'Create', method: 'POST', url: '{{base}}/items/{{id}}', bodyType: 'json', bodyContent: '{"n":"{{name}}"}',
      headers: [{ id: 'h', key: 'X-A', value: '1', enabled: true }], authType: 'bearer',
      tests: [{ id: 't1', type: 'status', target: '', expected: '201', enabled: true }],
      preScript: "pm.variables.set('name', 'ada'); pm.environment.set('id', '9'); pm.request.headers.set('X-Pre', 'yes');",
      postScript: "pm.test('made', () => pm.expect(pm.response.json().ok).to.be.true); pm.environment.set('last', pm.response.json().id);",
    });
    const r = await executeRequest(s, { ...emptySecrets(), token: '{{tok}}' }, vars({ base: 'https://a.test', tok: 'T' }), { exec: inlineExec, send: async (b) => { sent.push(b); return res(201, { ok: true, id: 'new1' }); } });
    expect(r.error).toBe('');
    expect(sent[0].url).toBe('https://a.test/items/9');
    expect(sent[0].body).toBe('{"n":"ada"}');
    expect(sent[0].headers).toEqual(expect.arrayContaining([['X-A', '1'], ['X-Pre', 'yes'], ['Authorization', 'Bearer T']]));
    expect(r.tests.map((t) => [t.label, t.pass, t.source])).toEqual([['Status is 201', true, 'check'], ['made', true, 'script']]);
    expect(r.changes.environment).toEqual({ id: '9', last: 'new1' });
    // A header the script left alone is built with the variables the script set.
    const sent2: Built[] = [];
    await executeRequest(state({ url: 'https://a.test', headers: [{ id: 'h', key: 'X-Id', value: '{{id}}', enabled: true }, { id: 'g', key: 'X-Gone', value: '1', enabled: true }], preScript: "pm.environment.set('id', 'fresh'); pm.request.headers.set('X-New', 'n'); pm.request.headers.remove('X-Gone');" }),
      emptySecrets(), vars({ id: 'stale' }), { exec: inlineExec, send: async (b) => { sent2.push(b); return res(200, {}); } });
    expect(sent2[0].headers).toEqual([['X-Id', 'fresh'], ['X-New', 'n']]);
    expect(r.vars.environment.last).toBe('new1');
  });
  it('reports a send failure and a failing pre-script without throwing', async () => {
    const r = await executeRequest(state({ url: 'https://a.test' }), emptySecrets(), vars(), { send: async () => { throw new Error('Could not connect'); } });
    expect(r).toMatchObject({ error: 'Could not connect', response: null });
    const r2 = await executeRequest(state({ url: 'https://a.test', preScript: 'boom()' }), emptySecrets(), vars(), { exec: inlineExec, send: async () => res(200, {}) });
    expect(r2.error).toMatch(/Pre-request script/);
    const r3 = await executeRequest(state({ url: '' }), emptySecrets(), vars(), {});
    expect(r3.error).toBe('Enter a URL.');
  });
  it('does not send a request with undefined {{variables}}, and names an environment that defines them', async () => {
    useStore.setState({ envs: [{ id: 'default', name: 'Default', vars: [] }, { id: 'pet', name: 'Petstore', vars: [{ key: 'baseUrl', value: 'https://pets.test' }] }], activeEnvId: 'default' });
    const sent: Built[] = [];
    const r = await executeRequest(state({ url: 'https://{{baseUrl}}/pets/{{petId}}' }), emptySecrets(), vars({ petId: '7' }), { send: async (b) => { sent.push(b); return res(200, {}); } });
    expect(sent).toHaveLength(0);
    expect(r.response).toBeNull();
    expect(r.missing).toEqual(['baseUrl']);
    expect(r.error).toBe('Not sent: {{baseUrl}} is not defined in the environment "Default". The environment "Petstore" defines it: choose it in the environment menu.');
    // The preview keeps the name as written (the URL parser would lowercase the host and encode the braces).
    expect(r.url).toBe('https://{{baseUrl}}/pets/7');
    expect(buildRequest(state({ url: '{{baseUrl}}/a b' }), emptySecrets(), []).url).toBe('https://{{baseUrl}}/a b');
    const r2 = await executeRequest(state({ url: 'https://a.test', headers: [{ id: 'h', key: 'X-A', value: '{{nope}}', enabled: true }] }), emptySecrets(), vars(), { send: async (b) => { sent.push(b); return res(200, {}); } });
    expect(sent).toHaveLength(0);
    expect(r2.error).toMatch(/^Not sent: \{\{nope\}\} is not defined in the environment "Default"\. Add it to the environment/);
  });
  it('fetches a client-credentials token once per run and reuses it', async () => {
    const s = state({ url: 'https://a.test/x', authType: 'oauth2', authMeta: { ...defaultState().authMeta, tokenUrl: 'https://id.test/t', clientId: 'app', grant: 'client_credentials' } });
    const urls: string[] = []; const tokenCache = new Map();
    const sendFn = async (b: Built) => { urls.push(b.url); return b.url.includes('id.test') ? res(200, { access_token: 'AT', expires_in: 3600 }) : res(200, {}); };
    const a = await executeRequest(s, { ...emptySecrets(), clientSecret: '{{cs}}' }, vars({ cs: 'x' }), { send: sendFn, tokenCache });
    await executeRequest(s, { ...emptySecrets(), clientSecret: '{{cs}}' }, vars({ cs: 'x' }), { send: sendFn, tokenCache });
    expect(urls).toEqual(['https://id.test/t', 'https://a.test/x', 'https://a.test/x']);
    expect(a.tokens?.accessToken).toBe('AT');
  });
  it('runs a gRPC item and gives the script the status and reply', async () => {
    const r = await executeGrpc({ serverUrl: '{{host}}:50051', source: 'proto', protoContent: 'syntax = "proto3";', service: 'pkg.Greeter', method: 'SayHello', requestData: '{"name":"{{who}}"}', metadata: [{ key: 'x-k', value: '{{who}}' }],
      postScript: "pm.test('ok', () => { pm.expect(pm.response.code).to.equal(0); pm.expect(pm.response.json().message).to.equal('hi ada'); });" },
    vars({ host: 'localhost', who: 'ada' }), { exec: inlineExec, call: async (call, o) => {
      expect(call).toMatchObject({ target: 'localhost:50051', service: 'pkg.Greeter', method: 'SayHello', messages: [{ name: 'ada' }], metadata: [['x-k', 'ada']] });
      o.onEvent({ type: 'start', kind: 'unary' }); o.onEvent({ type: 'message', index: 0, data: { message: 'hi ada' } }); o.onEvent({ type: 'end', code: 0, code_name: 'OK', trailers: [], elapsed_ms: 3 });
    } });
    expect(r.error).toBe('');
    expect(r.tests.map((t) => t.pass)).toEqual([true, true]);
  });
  it('a failed gRPC item says why, with the error details the server sent', async () => {
    const r = await executeGrpc({ serverUrl: 'localhost:50051', source: 'proto', protoContent: 'syntax = "proto3";', service: 'pkg.Greeter', method: 'SayHello', requestData: '{}' },
      vars({}), { exec: inlineExec, call: async (_call, o) => {
        o.onEvent({ type: 'end', code: 3, code_name: 'INVALID_ARGUMENT', message: 'bad', trailers: [], details: [{ '@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{ field: 'name', description: 'required' }] }] });
      } });
    expect(r.tests[0]).toMatchObject({ pass: false, actual: '3 INVALID_ARGUMENT: bad (name: required)' });
  });
  it('sends a saved request by id for other features, with variables in and results out', async () => {
    const item: SavedRequest = { id: 'r1', folderId: 'f1', name: 'Ping', request: state({ name: 'Ping', url: 'https://a.test/ping/{{n}}', tests: [{ id: 't', type: 'status', target: '', expected: '2xx', enabled: true }] }) };
    saveCollection({ folders: [{ id: 'f1', name: 'F' }], requests: [item] });
    expect(listSavedRequests()).toEqual([{ id: 'r1', name: 'Ping', collectionId: 'f1', collectionName: 'F', kind: 'http', method: 'GET', url: 'https://a.test/ping/{{n}}' }]);
    const real = globalThis.fetch; let asked = '';
    globalThis.fetch = (async (_u: string, init: any) => { asked = JSON.parse(init.body).url; return new Response(JSON.stringify({ status: 200, status_text: 'OK', headers: [['content-type', 'application/json']], body: btoa('{"pong":true}'), elapsed_ms: 5, size: 13 }), { status: 200 }); }) as any;
    try {
      const out = await sendSavedRequest({ requestId: 'r1', collectionId: 'f1', variables: { n: '5' } });
      expect(asked).toBe('https://a.test/ping/5');
      expect(out).toMatchObject({ ok: true, status: 200, error: '', tests: [{ name: 'Status is 2xx', pass: true }] });
      expect(out.response?.json).toEqual({ pong: true });
      expect((await sendSavedRequest({ requestId: 'nope' })).error).toMatch(/no saved request/);
      expect((await sendSavedRequest({ requestId: 'r1', collectionId: 'other' })).ok).toBe(false);
    } finally { globalThis.fetch = real; }
  });
  it('keeps script variables in memory, and credential-looking collection variables off disk', () => {
    commitVars({ environment: { session_token: 'S' }, collection: { api_token: 'X', page: '2' } }, false);
    expect(currentVars().environment.session_token).toBe('S');
    expect(loadCollectionVars()).toEqual({ page: '2', api_token: 'X' });
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/"S"|X"/);
    expect(localStorage.getItem('devvy:rest:collection-vars')).toBe('{"page":"2"}');
    saveCollectionVars({});
    // A bare "key" and the other usual credential names stay off disk too; ordinary words that contain them do not.
    for (const n of ['key', 'KEY', 'apiKey', 'x-api-key', 'auth', 'AUTH_HEADER', 'bearer', 'credential', 'pwd', 'db_pwd', 'stripe.key']) expect(isSecretVarName(n), n).toBe(true);
    for (const n of ['monkey', 'keyword', 'author', 'page', 'baseUrl', 'userId']) expect(isSecretVarName(n), n).toBe(false);
    saveCollectionVars({ key: 'K', page: '3' });
    expect(localStorage.getItem('devvy:rest:collection-vars')).toBe('{"page":"3"}');
    saveCollectionVars({});
    expect(authRefsOf({ token: '{{t}}', password: 'literal', clientSecret: ' {{a}}{{b}} ' })).toEqual({ token: '{{t}}', clientSecret: '{{a}}{{b}}' });
    expect(mergeVars({ environment: { a: 'e' }, collection: { a: 'c', b: 'c' }, data: { b: 1 }, locals: {} })).toEqual([{ key: 'a', value: 'e' }, { key: 'b', value: '1' }]);
  });
});

describe('collection runner', () => {
  const item = (name: string, patch: Partial<RequestState> = {}): SavedRequest => ({ id: name, folderId: null, name, request: state({ name, url: `https://a.test/${name}/{{user}}`, ...patch }) });
  const step = (log: string[], status: (url: string) => number = () => 200) => (it: SavedRequest, v: RunVars, info: any) =>
    executeItem(it, v, { exec: inlineExec, iteration: info.iteration, iterationCount: info.iterationCount, send: async (b) => { log.push(b.url); return res(status(b.url), { url: b.url }); } });

  it('reads CSV and JSON data files', () => {
    expect(parseDataFile('user,age\nada,36\n"lin, x",40\n', 'd.csv')).toEqual([{ user: 'ada', age: '36' }, { user: 'lin, x', age: '40' }]);
    expect(parseDataFile('[{"user":"ada","n":1}]')).toEqual([{ user: 'ada', n: 1 }]);
    expect(() => parseDataFile('{"a":1}')).toThrow(/array of objects/);
    expect(() => parseDataFile('')).toThrow(/empty/);
  });
  it('runs every item for every data row, in order, carrying variables forward', async () => {
    const log: string[] = [];
    const items = [item('login', { postScript: "pm.environment.set('sid', pm.iterationData.get('user') + '-sid');" }), item('use', { url: 'https://a.test/use/{{sid}}', tests: [{ id: 't', type: 'status', target: '', expected: '200', enabled: true }] })];
    const waits: number[] = [];
    const { report, changes } = await runCollection(items, vars(), step(log), { data: [{ user: 'ada' }, { user: 'lin' }], delayMs: 50, sleep: async (ms) => { waits.push(ms); }, name: 'Smoke', environment: 'dev' });
    expect(log).toEqual(['https://a.test/login/ada', 'https://a.test/use/ada-sid', 'https://a.test/login/lin', 'https://a.test/use/lin-sid']);
    expect(waits).toEqual([50, 50, 50]);
    expect(report.totals).toEqual({ requests: 4, errors: 0, skipped: 0, tests: 2, passed: 2, failed: 0 });
    expect(changes.environment).toEqual({ sid: 'lin-sid' });
    expect(report.steps[3]).toMatchObject({ iteration: 1, status: 200, passed: 1, failed: 0 });
  });
  it('stops on the first failure when asked, follows setNextRequest, and guards against loops', async () => {
    const log: string[] = [];
    const failing = [item('a', { tests: [{ id: 't', type: 'status', target: '', expected: '200', enabled: true }] }), item('b')];
    const r1 = await runCollection(failing, vars({ user: 'u' }), step(log, () => 500), { stopOnFailure: true });
    expect(r1.report.stopped).toBe('failure');
    expect(r1.report.steps.length).toBe(1);
    const jump = [item('a', { postScript: "pm.execution.setNextRequest('c');" }), item('b'), item('c', { postScript: 'pm.execution.setNextRequest(null);' }), item('d')];
    const r2 = await runCollection(jump, vars({ user: 'u' }), step([]));
    expect(r2.report.steps.map((s) => s.name)).toEqual(['a', 'c']);
    expect(r2.report.stopped).toBe('script');
    const loop = [item('a', { postScript: "pm.execution.setNextRequest('a');" })];
    expect((await runCollection(loop, vars({ user: 'u' }), step([]))).report.stopped).toBe('loop');
    const ws: SavedRequest = { id: 'w', folderId: null, name: 'socket', kind: 'ws', request: state({ method: 'WS', url: 'wss://a.test' }) };
    expect((await runCollection([ws], vars(), step([]))).report.totals.skipped).toBe(1);
    const ctrl = new AbortController(); ctrl.abort();
    expect((await runCollection(failing, vars(), step([]), { signal: ctrl.signal })).report.stopped).toBe('cancelled');
  });
  it('writes JSON, JUnit XML and HTML reports', async () => {
    const items = [item('ok', { tests: [{ id: 't', type: 'status', target: '', expected: '200', enabled: true }] }), item('bad <&>', { tests: [{ id: 't', type: 'status', target: '', expected: '201', enabled: true }] })];
    const { report } = await runCollection(items, vars({ user: 'u' }), step([]), { name: 'R & D' });
    expect(JSON.parse(toJsonReport(report)).totals.failed).toBe(1);
    const xml = toJUnit(report);
    expect(xml).toContain('<testsuites name="R &amp; D" tests="2" failures="1" errors="0"');
    expect(xml).toContain('<testsuite name="bad &lt;&amp;&gt;" tests="1" failures="1"');
    expect(xml).toContain('<failure message="200">');
    expect(new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror')).toBeNull();
    const html = toHtmlReport(report);
    expect(html).toContain('There were failures.');
    expect(html).toContain('bad &lt;&amp;&gt;');
    expect(html).not.toMatch(/<script|https?:\/\/(?!a\.test)/);
  });
});
