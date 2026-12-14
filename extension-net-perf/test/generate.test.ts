/** k6 scripts from the builder: each protocol and load profile, checked by parsing the output as an ES module. */
import { describe, expect, it } from 'vitest';
import { transformSync } from 'esbuild';
import { encodeSpec, envNamesIn, generateScript, readSpecFrom, XML_TEXT_SRC } from '../src/core/k6/generate';
import { blankStep, newSpec, normalizeSpec, type GrpcStep, type HttpStep, type Preset, type TestSpec, type WsStep } from '../src/core/k6/model';
import { durationSeconds, isSmokeSized, PRESETS, presetProfile, presetThresholds, profileSize, scenarioOf } from '../src/core/k6/profiles';

/** Parse as JavaScript (ES module): throws on a syntax error. */
const parse = (js: string) => transformSync(js, { loader: 'js', format: 'esm' });

function full(p: TestSpec['protocol']): TestSpec {
  const s = newSpec(p);
  s.env = [{ name: 'BASE_URL', value: 'https://example.com' }];
  return s;
}

describe('script generation', () => {
  it('REST: method, URL with variables, query, headers, JSON body, bearer auth, checks, extraction, think time', () => {
    const s = full('http');
    const st = s.steps[0] as HttpStep;
    Object.assign(st, {
      name: 'Create item', method: 'POST', url: '{{BASE_URL}}/items',
      query: [{ name: 'q', value: 'a b' }, { name: 'off', value: 'x', enabled: false }], headers: [{ name: 'X-Trace', value: '{{env.TRACE}}' }],
      body: { mode: 'json', text: '{"name":"x","n":1}' }, auth: { type: 'bearer', secret: 'TOKEN' },
      checks: [{ type: 'status', value: '201' }, { type: 'status', value: '2xx' }, { type: 'status', value: '200,201' }, { type: 'jsonPath', path: '$.id', op: 'exists' }, { type: 'bodyContains', value: 'name' }, { type: 'responseTime', maxMs: 300 }, { type: 'header', name: 'content-type', value: 'json' }],
      extract: [{ var: 'id', from: 'json', expr: 'id' }], think: { min: 1, max: 2 },
    });
    s.secrets = ['TOKEN'];
    const js = generateScript(s);
    parse(js);
    expect(js).toContain("import http from 'k6/http';");
    expect(js).toContain('http.request("POST", `${ENV.BASE_URL}/items` + "?" + ["q=" + encodeURIComponent("a b")].join(\'&\')');
    expect(js).not.toContain('off=');
    expect(js).toContain('"X-Trace": `${ENV.TRACE}`');
    expect(js).toContain('Authorization: `Bearer ${ENV.TOKEN}`');
    expect(js).toContain("'Content-Type': 'application/json'");
    expect(js).toContain('JSON.stringify({\n      "name": "x",\n      "n": 1\n    })');
    expect(js).toContain('r.status === 201');
    expect(js).toContain('r.status >= 200 && r.status < 300');
    expect(js).toContain('[200,201].includes(r.status)');
    expect(js).toContain('jsonAt(r, "id") !== undefined');
    expect(js).toContain('r.timings.duration < 300');
    expect(js).toContain('vars["id"] = jsonAt(res, "id");');
    expect(js).toContain('think(1, 2);');
    expect(js).toContain('tags: { name: "Create item" }');
    expect(js).toContain('BASE_URL: "https://example.com"');
    expect(envNamesIn(js).sort()).toEqual(['BASE_URL', 'TOKEN', 'TRACE']);
  });

  it('never writes a secret value: secrets come from __ENV only', () => {
    const s = full('http');
    (s.steps[0] as HttpStep).auth = { type: 'basic', username: 'me', secret: 'PASSWORD' };
    s.secrets = ['PASSWORD'];
    const js = generateScript(s);
    parse(js);
    expect(js).toContain("import encoding from 'k6/encoding';");
    expect(js).toContain('encoding.b64encode("me" + \':\' + ENV.PASSWORD)');
    expect(js).toContain('// Secrets, read from the environment (never stored here): PASSWORD');
    expect(js).not.toMatch(/PASSWORD:\s*"/);
    const k = full('http');
    (k.steps[0] as HttpStep).auth = { type: 'apikey', name: 'api_key', in: 'query', secret: 'KEY' };
    const kj = generateScript(k);
    parse(kj);
    expect(kj).toContain('"api_key=" + encodeURIComponent(ENV.KEY)');
  });

  it('GraphQL: query, variables, operation name, no-errors check', () => {
    const s = full('graphql');
    const st = s.steps[0] as HttpStep;
    st.body = { mode: 'graphql', graphql: { query: 'query Q($id: ID!) { item(id: $id) { id } }', variables: '{"id": "{{ITEM}}"}', operationName: 'Q' } };
    const js = generateScript(s);
    parse(js);
    expect(js).toContain('query: "query Q($id: ID!) { item(id: $id) { id } }"');
    expect(js).toContain('variables: JSON.parse(`{"id": "${ENV.ITEM}"}`)');
    expect(js).toContain('operationName: "Q"');
    expect(js).toContain('!(jsonAt(r) || {}).errors');
  });

  it('SOAP 1.1 and 1.2: content type, SOAPAction or action parameter, fault and XPath checks', () => {
    const s = full('soap');
    const st = s.steps[0] as HttpStep;
    st.body = { mode: 'soap', soap: { version: '1.1', action: 'http://example.com/calc/Add', envelope: '<soap:Envelope><soap:Body><Add><a>{{A}}</a></Add></soap:Body></soap:Envelope>' } };
    st.checks.push({ type: 'xpath', path: '//AddResponse/AddResult', op: 'equals', value: '3' });
    st.extract = [{ var: 'sum', from: 'xpath', expr: '//AddResult' }];
    let js = generateScript(s);
    parse(js);
    expect(js).toContain("'Content-Type': 'text/xml; charset=utf-8'");
    expect(js).toContain('SOAPAction: "\\"http://example.com/calc/Add\\""');
    expect(js).toContain('<a>${ENV.A}</a>');
    expect(js).toContain('function xmlText(xml, path)');
    expect(js).toContain('String(xmlText(r.body, "//AddResponse/AddResult")) === "3"');
    expect(js).toContain('Fault');
    st.body.soap!.version = '1.2';
    js = generateScript(s);
    parse(js);
    expect(js).toContain('application/soap+xml; charset=utf-8; action=\\"http://example.com/calc/Add\\"');
    expect(js).not.toContain('SOAPAction');
  });

  it('the XPath helper finds text by local name, ignoring prefixes', () => {
    const xmlText = new Function(`${XML_TEXT_SRC}; return xmlText;`)() as (x: string, p: string) => string | undefined;
    const xml = '<?xml version="1.0"?><s:Envelope xmlns:s="x"><s:Body><m:AddResponse xmlns:m="y"><m:AddResult>3</m:AddResult><note><![CDATA[a<b]]></note><e/></m:AddResponse></s:Body></s:Envelope>';
    expect(xmlText(xml, '//AddResult')).toBe('3');
    expect(xmlText(xml, '//AddResponse/AddResult/text()')).toBe('3');
    expect(xmlText(xml, '/Envelope/Body/AddResponse/AddResult')).toBe('3');
    expect(xmlText(xml, '/Body/AddResponse')).toBeUndefined();
    expect(xmlText(xml, '//note')).toBe('a<b');
    expect(xmlText(xml, '//e')).toBe('');
    expect(xmlText(xml, '//Body/*/AddResult')).toBe('3');
    expect(xmlText(xml, '//Missing')).toBeUndefined();
    expect(xmlText(xml, 'AddResult')).toBe('3');
    expect(xmlText('<a>x &amp; y &#65;</a>', '//a')).toBe('x & y A');
  });

  it('gRPC: a client loaded in the init context (protos or reflection), connected once per VU, invoke, status check', () => {
    const s = full('grpc');
    const st = s.steps[0] as GrpcStep;
    Object.assign(st, { address: '{{GRPC}}', plaintext: true, reflect: false, protoFiles: ['/abs/protos/hello.proto'], importPaths: ['/abs/protos'], method: 'demo.v1.Greeter/SayHello', message: '{"name":"k6"}', metadata: [{ name: 'x-id', value: '1' }], checks: [{ type: 'grpcStatus', value: 'OK' }, { type: 'jsonPath', path: 'message', op: 'contains', value: 'k6' }], extract: [{ var: 'msg', from: 'json', expr: 'message' }] });
    let js = generateScript(s, { scriptDir: '/abs/tests', relative: (from, to) => require('node:path').relative(from, to) });
    parse(js);
    expect(js).toContain("import grpc from 'k6/net/grpc';");
    expect(js).toContain('const grpcClient1 = new grpc.Client();');
    expect(js).toContain('grpcClient1.load(["../protos"], "hello.proto");');
    expect(js).toContain('grpcClient1.connect(`${ENV.GRPC}`, { plaintext: true, timeout: "10s" });');
    expect(js).toContain('grpcClient1.invoke("demo.v1.Greeter/SayHello", {');
    expect(js).toContain('"name": "k6"');
    expect(js).toContain('r && r.status === grpc.StatusOK');
    expect(js).toContain('vars["msg"] = getPath(res.message, "message");');
    st.importPaths = []; st.protoFiles = ['/abs/protos/v1/hello.proto', '/abs/protos/v1/types.proto'];
    js = generateScript(s, { scriptDir: '/abs/tests', relative: (from, to) => require('node:path').relative(from, to) });
    expect(js).toContain('grpcClient1.load(["../protos/v1"], "hello.proto", "types.proto");');
    st.reflect = true;
    js = generateScript(s);
    parse(js);
    expect(js).toContain('reflect: true');
    expect(js).not.toContain('.load(');
  });

  it('WebSocket: messages in order, expected answers timed into ws_rtt, status 101', () => {
    const s = full('ws');
    const st = s.steps[0] as WsStep;
    st.messages = [{ send: 'hello', expect: 'hello' }, { send: 'bye' }];
    const js = generateScript(s);
    parse(js);
    expect(js).toContain("import ws from 'k6/ws';");
    expect(js).toContain("const wsRtt = new Trend('ws_rtt', true);");
    expect(js).toContain('ws.connect("wss://example.com/socket"');
    expect(js).toContain('r && r.status === 101');
    expect(js).toContain('socket.setTimeout(() => socket.close(), 5000);');
  });

  it('multi-step scenario: groups, variables flowing from one step to the next', () => {
    const s = full('scenario');
    const login = blankStep('http') as HttpStep;
    Object.assign(login, { name: 'Login', method: 'POST', url: '{{BASE_URL}}/login', body: { mode: 'form', form: [{ name: 'user', value: 'demo' }] }, extract: [{ var: 'token', from: 'regex', expr: 'token=(\\w+)' }] });
    const me = blankStep('http') as HttpStep;
    Object.assign(me, { name: 'Me', url: '{{BASE_URL}}/me', headers: [{ name: 'Authorization', value: 'Bearer {{token}}' }] });
    s.steps = [login, me];
    s.options.groups = true;
    const js = generateScript(s);
    parse(js);
    expect(js).toContain('group("Login", () => {');
    expect(js).toContain('{ "user": "demo" }');
    expect(js).toContain('vars["token"] = (String(res.body).match(new RegExp("token=(\\\\w+)")) || [])[1];');
    expect(js).toContain('"Authorization": `Bearer ${vars["token"]}`');
  });

  it('every load profile becomes a valid scenario; thresholds and options are written', () => {
    for (const p of PRESETS) {
      const s = full('http');
      s.load = presetProfile(p.id);
      s.thresholds = presetThresholds(p.id);
      s.options = { insecureSkipTLSVerify: true, discardResponseBodies: true, noConnectionReuse: true, userAgent: 'perf' };
      (s.steps[0] as HttpStep).checks.push({ type: 'bodyContains', value: 'x' });
      const js = generateScript(s);
      parse(js);
      const opts = new Function(`return ${/export const options = ([\s\S]*?\n});/.exec(js)![1]}`)();
      const sc = Object.values(opts.scenarios)[0] as Record<string, unknown>;
      const executor = { smoke: 'constant-vus', 'constant-rps': 'constant-arrival-rate', breakpoint: 'ramping-arrival-rate', 'per-vu-iterations': 'per-vu-iterations', 'shared-iterations': 'shared-iterations' }[p.id as string] ?? 'ramping-vus';
      expect(sc.executor, p.id).toBe(executor);
      expect(opts.summaryTrendStats).toContain('p(99)');
      expect(opts.insecureSkipTLSVerify).toBe(true);
      expect(js).toContain("responseType: 'text'");
      expect(Object.keys(opts.thresholds).length).toBeGreaterThan(0);
      if (p.id === 'breakpoint') expect(opts.thresholds.http_req_duration[0]).toMatchObject({ abortOnFail: true });
    }
    expect(scenarioOf({ ...presetProfile('average'), stages: [{ duration: '1m', target: 5000 }] }, 100)).toMatchObject({ stages: [{ target: 100 }] });
  });

  it('sizes profiles for the safety prompt', () => {
    expect(durationSeconds('1h30m')).toBe(5400);
    expect(durationSeconds('90s')).toBe(90);
    expect(durationSeconds('500ms')).toBe(0.5);
    expect(isSmokeSized(presetProfile('smoke'))).toBe(true);
    expect(isSmokeSized({ ...presetProfile('smoke'), vus: 10 })).toBe(false);
    expect(isSmokeSized({ ...presetProfile('smoke'), duration: '5m' })).toBe(false);
    for (const p of ['average', 'stress', 'spike', 'soak', 'breakpoint', 'constant-rps'] as Preset[]) expect(isSmokeSized(presetProfile(p)), p).toBe(false);
    expect(profileSize(presetProfile('constant-rps'))).toMatchObject({ peakRps: 20, seconds: 60 });
  });

  it('keeps the builder state in the script, and reads it back', () => {
    const s = full('grpc');
    const js = generateScript(s);
    expect(js.split('\n').find((l) => l.startsWith('// devvy-perf-spec: '))).toBe(`// devvy-perf-spec: ${encodeSpec(s)}`);
    expect(readSpecFrom(js)).toEqual(s);
    expect(readSpecFrom('import http from "k6/http";')).toBeNull();
    expect(generateScript(s, { embedSpec: false })).not.toContain('devvy-perf-spec');
    expect(normalizeSpec({ steps: [{ type: 'http', url: 'https://example.com' }] }).steps[0]).toMatchObject({ method: 'GET', headers: [], checks: [] });
  });
});
