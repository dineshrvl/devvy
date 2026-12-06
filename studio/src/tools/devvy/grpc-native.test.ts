/** gRPC Tester: reflection schema, native call events, request message lists, and streamed gRPC-Web / Connect bodies. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeMessage, encodeMessage, frame, parseProto, skeleton, unresolvedImports } from '@/api/proto';
import {
  BackendDown, FrameStream, LineSplitter, NeedsRestart, WebResponse, applyEvent, cancelLive, concat, detailText, emptyLive, engineState, kindOf, metadataProblem,
  nativeCall, nativeEnd, ndjson, reflect, requestMessages, schemaToProtoFile, tlsPayload, tlsProblem, webCall, type ReflectedSchema,
} from '@/api/grpc-native';

const enc = (s: string) => new TextEncoder().encode(s);
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

/** What POST /grpc/reflect returns for a small service (the shape is fixed by backend/studio/http_grpc.py). */
const SCHEMA: ReflectedSchema = {
  services: [{ name: 'Orders', full_name: 'shop.v1.Orders', file: 'orders.proto', methods: [
    { name: 'Get', input: 'shop.v1.GetRequest', output: 'shop.v1.Order', client_streaming: false, server_streaming: false },
    { name: 'Watch', input: 'shop.v1.GetRequest', output: 'shop.v1.Order', client_streaming: false, server_streaming: true },
    { name: 'Upload', input: 'shop.v1.Order', output: 'shop.v1.Summary', client_streaming: true, server_streaming: false },
    { name: 'Chat', input: 'shop.v1.Order', output: 'shop.v1.Order', client_streaming: true, server_streaming: true },
  ] }],
  messages: [
    { name: 'GetRequest', full_name: 'shop.v1.GetRequest', fields: [{ name: 'id', json_name: 'id', number: 1, type: 'string', repeated: false, optional: false }, { name: 'page_size', json_name: 'pageSize', number: 2, type: 'int32', repeated: false, optional: true }] },
    { name: 'Order', full_name: 'shop.v1.Order', fields: [
      { name: 'id', json_name: 'id', number: 1, type: 'string', repeated: false, optional: false },
      { name: 'total', json_name: 'total', number: 2, type: 'shop.common.Money', repeated: false, optional: true },
      { name: 'created', json_name: 'created', number: 3, type: 'google.protobuf.Timestamp', repeated: false, optional: true },
      { name: 'status', json_name: 'status', number: 4, type: 'shop.v1.Status', repeated: false, optional: false },
      { name: 'counts', json_name: 'counts', number: 5, type: 'map', repeated: true, map: { key: 'string', value: 'int64' } },
      { name: 'codes', json_name: 'codes', number: 6, type: 'int32', repeated: true, packed: true },
      { name: 'card', json_name: 'card', number: 7, type: 'string', repeated: false, optional: false, oneof: 'pay' },
    ] },
    { name: 'Summary', full_name: 'shop.v1.Summary', fields: [{ name: 'count', number: 1, type: 'int32' }] },
    { name: 'Money', full_name: 'shop.common.Money', fields: [{ name: 'currency', number: 1, type: 'string' }, { name: 'units', number: 2, type: 'int64' }] },
    { name: 'Timestamp', full_name: 'google.protobuf.Timestamp', fields: [{ name: 'seconds', number: 1, type: 'int64' }, { name: 'nanos', number: 2, type: 'int32' }] },
  ],
  enums: [{ name: 'Status', full_name: 'shop.v1.Status', values: [{ name: 'STATUS_UNSPECIFIED', number: 0 }, { name: 'PAID', number: 1 }] }],
  descriptor_set: 'AAAA',
};

describe('reflection schema', () => {
  const file = schemaToProtoFile(SCHEMA);
  it('lists services, methods and streaming kinds', () => {
    expect(file.services.map((s) => s.fullName)).toEqual(['shop.v1.Orders']);
    expect(file.services[0].methods.map((m) => [m.name, kindOf(m)])).toEqual([['Get', 'unary'], ['Watch', 'server_streaming'], ['Upload', 'client_streaming'], ['Chat', 'bidi_streaming']]);
    expect(file.services[0].methods[0]).toMatchObject({ input: 'shop.v1.GetRequest', output: 'shop.v1.Order' });
  });
  it('builds example messages, plain and in protobuf JSON', () => {
    expect(skeleton(file, 'shop.v1.Order')).toEqual({ id: '', total: { currency: '', units: 0 }, created: { seconds: 0, nanos: 0 }, status: 'STATUS_UNSPECIFIED', counts: { key: 0 }, codes: [0], card: '' });
    expect(skeleton(file, 'shop.v1.Order', 0, [], true)).toMatchObject({ created: '2025-01-01T00:00:00Z', total: { currency: '', units: 0 } });
  });
  it('gives the on-device encoder what it needs (gRPC-Web without a .proto file)', () => {
    const bytes = encodeMessage(file, 'shop.v1.Order', { id: 'a', codes: [1, 2], counts: { x: 3 }, status: 'PAID', card: '', total: { units: 5 } });
    // id, total{units}, status, one map entry, packed codes, and the oneof member even though it is empty
    expect(hex(bytes)).toBe('0a0161' + '12021005' + '2001' + '2a050a01781003' + '32020102' + '3a00');
    expect(decodeMessage(file, 'shop.v1.Order', bytes)).toEqual({ id: 'a', total: { currency: '', units: 5 }, status: 'PAID', counts: { x: 3 }, codes: [1, 2], card: '' });
    // a field with presence ("optional") is written even when it holds the default value
    expect(hex(encodeMessage(file, 'shop.v1.GetRequest', { id: '', pageSize: 0 }))).toBe('1000');
  });
});

describe('.proto files with imports', () => {
  const COMMON = 'syntax = "proto3"; package shop.common; message Money { string currency = 1; int64 units = 2; } service Rates { rpc Get(Money) returns (Money); }';
  const MAIN = 'syntax = "proto3"; package shop.v1; import "shop/common.proto"; import "google/protobuf/empty.proto"; import "other/x.proto";\nservice Orders { rpc Pay(shop.common.Money) returns (Receipt); }\nmessage Receipt { shop.common.Money paid = 1; }';
  it('resolves types from loaded imports and lists their services', () => {
    const file = parseProto(MAIN, [COMMON]);
    expect(file.package).toBe('shop.v1');
    expect(file.services.map((s) => s.fullName)).toEqual(['shop.v1.Orders', 'shop.common.Rates']);
    expect(file.services[0].methods[0]).toMatchObject({ input: 'shop.common.Money', output: 'shop.v1.Receipt' });
    expect(file.services[1].methods[0].input).toBe('shop.common.Money');
    expect(skeleton(file, 'shop.v1.Receipt')).toEqual({ paid: { currency: '', units: 0 } });
    expect(unresolvedImports(file)).toEqual(['shop/common.proto', 'other/x.proto']);
    expect(unresolvedImports(file, ['common.proto'])).toEqual(['other/x.proto']);
  });
  it('writes well-known types as protobuf JSON for native gRPC and Connect', () => {
    const f = parseProto('syntax = "proto3"; import "google/protobuf/timestamp.proto"; message A { google.protobuf.Timestamp at = 1; google.protobuf.Duration ttl = 2; google.protobuf.StringValue note = 3; repeated google.protobuf.Timestamp all = 4; }');
    expect(skeleton(f, 'A', 0, [], true)).toEqual({ at: '2025-01-01T00:00:00Z', ttl: '0s', note: '', all: ['2025-01-01T00:00:00Z'] });
    expect(skeleton(f, 'A')).toMatchObject({ at: { seconds: 0, nanos: 0 }, note: { value: '' } });
  });
});

describe('request messages, metadata and TLS settings', () => {
  it('reads one message, or a list for a request stream', () => {
    expect(requestMessages('{"id":"a"}', false)).toEqual([{ id: 'a' }]);
    expect(requestMessages('  ', false)).toEqual([{}]);
    expect(requestMessages('[{"id":"a"},{"id":"b"}]', true)).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(requestMessages('{"id":"a"}', true)).toEqual([{ id: 'a' }]);
    expect(requestMessages('', true)).toEqual([]);
    expect(() => requestMessages('[{"id":"a"}]', false)).toThrow(/one request message/);
    expect(() => requestMessages('{bad', false)).toThrow(/not valid JSON/);
    expect(() => requestMessages('5', false)).toThrow(/JSON object/);
    expect(() => requestMessages('[{"a":1}, 2]', true)).toThrow('Message 2 of the array is not a JSON object.');
    expect(() => requestMessages('"x"', true)).toThrow(/JSON array/);
  });
  it('checks metadata before it is sent', () => {
    expect(metadataProblem([['authorization', 'Bearer x'], ['trace-bin', 'AP8Q'], ['t2-bin', 'AP8']], true)).toBe('');
    expect(metadataProblem([['Bad Key', 'v']], true)).toMatch(/not a valid metadata key/);
    expect(metadataProblem([['trace-bin', 'not base64!']], false)).toMatch(/not base64/);
    expect(metadataProblem([['grpc-timeout', '1S']], true)).toMatch(/reserved/);
    expect(metadataProblem([['grpc-accept-encoding', 'identity']], false)).toBe('');
    expect(metadataProblem([['x-note', 'café']], true)).toMatch(/printable ASCII/);
  });
  it('builds and checks the TLS options', () => {
    expect(tlsPayload({ enabled: false, caCert: 'x', clientKey: 'k' })).toEqual({ enabled: false });
    expect(tlsPayload({ enabled: true, caCert: ' PEM ', serverName: ' a.test ' })).toEqual({ enabled: true, ca_cert: 'PEM', client_cert: null, client_key: null, server_name: 'a.test' });
    const cert = '-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----';
    expect(tlsProblem({ enabled: true })).toBe('');
    expect(tlsProblem({ enabled: false, caCert: 'junk' })).toBe('');
    expect(tlsProblem({ enabled: true, caCert: 'junk' })).toMatch(/CA certificate is not PEM/);
    expect(tlsProblem({ enabled: true, clientCert: cert })).toMatch(/given together/);
    expect(tlsProblem({ enabled: true, clientCert: cert, clientKey: '-----BEGIN PRIVATE KEY-----\nx' })).toBe('');
  });
});

describe('native call events', () => {
  it('builds the result of a bidirectional stream event by event', () => {
    const r = emptyLive({ outbox: [{ id: 'x' }, { id: 'y' }] });
    applyEvent(r, { type: 'start', kind: 'bidi_streaming', interactive: true });
    expect(r).toMatchObject({ live: true, kind: 'bidi_streaming', interactive: true, sent: 0 });
    applyEvent(r, { type: 'sent', index: 0, at_ms: 1 });
    applyEvent(r, { type: 'headers', metadata: [['x-head', 'h1']] });
    applyEvent(r, { type: 'message', index: 0, at_ms: 5, data: { id: 'echo:x' } });
    expect(r.live).toBe(true);
    expect(r.messages).toEqual([{ id: 'echo:x' }]);
    applyEvent(r, { type: 'sent', index: 1, at_ms: 200 });
    applyEvent(r, { type: 'message', index: 1, at_ms: 204, decode_error: 'The reply could not be read', raw_base64: 'AA==' });
    applyEvent(r, { type: 'half_closed', sent: 2 });
    applyEvent(r, { type: 'end', code: 0, code_name: 'OK', message: '', trailers: [['x-done', 'yes'], ['sig-bin', 'AP8=']], elapsed_ms: 210 });
    expect(r).toMatchObject({ live: false, code: 0, codeName: 'OK', sent: 2, halfClosed: true, elapsed: 210, headers: [['x-head', 'h1']], trailers: [['x-done', 'yes'], ['sig-bin', 'AP8=']] });
    expect(r.items.map((x) => [x.dir, x.index, x.atMs])).toEqual([['out', 0, 1], ['in', 0, 5], ['out', 1, 200], ['in', 1, 204]]);
    expect(r.items[0].data).toEqual({ id: 'x' });
    expect(r.items[3].error).toMatch(/could not be read/);
    expect(r.messages).toHaveLength(1);
  });
  it('marks a message queued in the app as sent when the backend confirms it', () => {
    const r = emptyLive({ outbox: [{ id: 'a' }] });
    applyEvent(r, { type: 'sent', index: 0, at_ms: 1 });
    r.outbox.push({ id: 'b' }); r.items.push({ dir: 'out', index: 1, pending: true, data: { id: 'b' } });
    applyEvent(r, { type: 'sent', index: 1, at_ms: 900 });
    expect(r.items).toHaveLength(2);
    expect(r.items[1]).toMatchObject({ pending: false, atMs: 900, data: { id: 'b' } });
  });
  it('reports an error status and a cancelled call', () => {
    const r = applyEvent(emptyLive(), { type: 'end', code: 4, code_name: 'DEADLINE_EXCEEDED', message: 'Deadline Exceeded', trailers: [], elapsed_ms: 500 });
    expect(r).toMatchObject({ live: false, code: 4, codeName: 'DEADLINE_EXCEEDED', message: 'Deadline Exceeded' });
    const c = emptyLive(); applyEvent(c, { type: 'message', index: 0, data: { id: '1' } }); cancelLive(c, 42);
    expect(c).toMatchObject({ live: false, code: 1, codeName: 'CANCELLED', elapsed: 42 });
    expect(c.messages).toEqual([{ id: '1' }]);
  });
  it('reads backend error bodies', () => {
    expect(detailText({ detail: 'plain' }, 'x')).toBe('plain');
    expect(detailText({ detail: { code_name: 'UNIMPLEMENTED', message: 'no reflection' } }, 'x')).toBe('UNIMPLEMENTED: no reflection');
    expect(detailText({ detail: [{ loc: ['body', 'timeout'], msg: 'too big' }] }, 'x')).toBe('timeout: too big');
    expect(detailText(null, 'fallback')).toBe('fallback');
  });
});

describe('streamed bodies', () => {
  it('splits NDJSON lines that arrive in pieces', () => {
    const s = new LineSplitter();
    expect(s.push('{"a":1}\n{"b"')).toEqual(['{"a":1}']);
    expect(s.push(':2}\n\n{"c":3}')).toEqual(['{"b":2}']);
    expect(s.end()).toEqual(['{"c":3}']);
  });
  it('cuts frames out of chunks that end anywhere', () => {
    const body = concat([frame(enc('one')), frame(enc('second')), frame(enc('grpc-status: 0'), 0x80)]);
    const s = new FrameStream();
    const got: string[] = [];
    for (let i = 0; i < body.length; i += 4) for (const f of s.push(body.subarray(i, i + 4))) got.push(`${f.flag}:${new TextDecoder().decode(f.payload)}`);
    expect(got).toEqual(['0:one', '0:second', '128:grpc-status: 0']);
  });
  it('cuts frames out of grpc-web-text, including separately padded pieces', () => {
    const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
    const text = b64(frame(enc('a'))) + b64(frame(enc('bc'))) + b64(frame(enc('grpc-status: 0'), 0x80));
    expect(text).toContain('=');
    const s = new FrameStream(true);
    const got: string[] = [];
    for (let i = 0; i < text.length; i += 5) for (const f of s.push(enc(text.slice(i, i + 5)))) got.push(new TextDecoder().decode(f.payload));
    expect(got).toEqual(['a', 'bc', 'grpc-status: 0']);
  });

  const file = schemaToProtoFile(SCHEMA);
  const watch = file.services[0].methods[1];
  const get = file.services[0].methods[0];
  it('reports gRPC-Web replies as their frames complete, then the full result', () => {
    const seen: unknown[] = [];
    const r = new WebResponse({ file, transport: 'grpc-web', method: watch, onMessage: (m) => seen.push((m as any).id) });
    r.head(200, [['content-type', 'application/grpc-web+proto']]);
    const m1 = frame(encodeMessage(file, 'shop.v1.Order', { id: 'a' })); const m2 = frame(encodeMessage(file, 'shop.v1.Order', { id: 'b' }));
    r.push(m1.subarray(0, 3)); expect(seen).toEqual([]);
    r.push(m1.subarray(3)); expect(seen).toEqual(['a']);
    r.push(concat([m2, frame(enc('grpc-status: 0\r\nx-trace: 7'), 0x80)])); expect(seen).toEqual(['a', 'b']);
    const out = r.finish();
    expect(out).toMatchObject({ code: 0, codeName: 'OK' });
    expect(out.messages.map((m: any) => m.id)).toEqual(['a', 'b']);
    expect(out.trailers).toContainEqual(['x-trace', '7']);
  });
  it('reports Connect stream replies as they complete, and leaves a unary reply whole', () => {
    const seen: unknown[] = [];
    const r = new WebResponse({ file, transport: 'connect', method: watch, onMessage: (m) => seen.push(m) });
    r.head(200, [['content-type', 'application/connect+json']]);
    r.push(frame(enc('{"id":"1"}'))); expect(seen).toEqual([{ id: '1' }]);
    r.push(frame(enc('{"error":{"code":"unavailable","message":"down"}}'), 2));
    expect(r.finish()).toMatchObject({ code: 14, message: 'down', messages: [{ id: '1' }] });
    const u = new WebResponse({ file, transport: 'connect', method: get, onMessage: (m) => seen.push(m) });
    u.head(200, [['content-type', 'application/json']]); u.push(enc('{"id":')); u.push(enc('"z"}'));
    expect(seen).toHaveLength(1);
    expect(u.finish()).toMatchObject({ code: 0, messages: [{ id: 'z' }] });
  });
});

describe('talking to the backend', () => {
  afterEach(() => vi.unstubAllGlobals());
  const streamOf = (parts: string[], delay = 0) => new Response(new ReadableStream({
    async start(c) { for (const p of parts) { if (delay) await new Promise((r) => setTimeout(r, delay)); c.enqueue(enc(p)); } c.close(); },
  }), { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
  const call = { target: 'h:1', tls: { enabled: false as const }, metadata: [], service: 'shop.v1.Orders', method: 'Watch', messages: [{}], timeout: 30 };

  it('reads NDJSON events one at a time as the response arrives', async () => {
    const order: string[] = [];
    const res = streamOf(['{"type":"start"}\n{"type":"mess', 'age","index":0}\n', '{"type":"end","code":0}\n'], 5);
    for await (const e of ndjson(res)) order.push(e.type);
    expect(order).toEqual(['start', 'message', 'end']);
  });
  it('makes a native call and passes each event on', async () => {
    const fetchMock = vi.fn(async () => streamOf(['{"type":"start","kind":"server_streaming"}\n', '{"type":"message","index":0,"data":{"id":"a"}}\n', '{"type":"end","code":0,"code_name":"OK","trailers":[]}\n']));
    vi.stubGlobal('fetch', fetchMock);
    const live = emptyLive();
    await nativeCall(call, { onEvent: (e) => applyEvent(live, e) });
    expect(live).toMatchObject({ live: false, code: 0, kind: 'server_streaming', messages: [{ id: 'a' }] });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/studio\/http\/grpc\/call$/);
    expect(JSON.parse(init.body as string)).toMatchObject({ service: 'shop.v1.Orders', method: 'Watch', timeout: 30 });
  });
  it('says the backend needs a restart on 404 or 405, and that it is down when unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"Not Found"}', { status: 404 })));
    await expect(nativeCall(call, { onEvent: () => {} })).rejects.toBeInstanceOf(NeedsRestart);
    await expect(reflect({ target: 'h:1', tls: { enabled: false }, metadata: [] })).rejects.toThrow('Restart the Devvy backend to load this feature.');
    expect(await engineState()).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 405 })));
    await expect(webCall({ file: schemaToProtoFile(SCHEMA), transport: 'connect', method: schemaToProtoFile(SCHEMA).services[0].methods[0], call: { url: 'http://h/x', headers: [], bytes: enc('{}') }, via: 'backend', timeoutSec: 5, onMessage: () => {} })).rejects.toBeInstanceOf(NeedsRestart);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(nativeCall(call, { onEvent: () => {} })).rejects.toBeInstanceOf(BackendDown);
    expect(await engineState()).toBe(null);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"available":true}', { status: 200 })));
    expect(await engineState()).toBe(true);
  });
  it('reports a refused call, a broken stream, and treats an ended stream as already closed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"Request message 2 does not match shop.v1.Order: no field x"}', { status: 400 })));
    await expect(nativeCall(call, { onEvent: () => {} })).rejects.toThrow('Request message 2 does not match shop.v1.Order: no field x');
    vi.stubGlobal('fetch', vi.fn(async () => streamOf(['{"type":"start"}\n'])));
    await expect(nativeCall(call, { onEvent: () => {} })).rejects.toThrow(/closed before the call finished/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"This call has ended."}', { status: 410 })));
    await expect(nativeEnd('abc')).resolves.toBeUndefined();
  });
  it('reads a gRPC-Web stream through the backend and from the browser, reply by reply', async () => {
    const file = schemaToProtoFile(SCHEMA); const method = file.services[0].methods[1];
    const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
    const m = (id: string) => frame(encodeMessage(file, 'shop.v1.Order', { id }));
    const trailer = frame(enc('grpc-status: 0'), 0x80);
    vi.stubGlobal('fetch', vi.fn(async () => streamOf([
      `${JSON.stringify({ type: 'head', status: 200, headers: [['content-type', 'application/grpc-web+proto']] })}\n`,
      `${JSON.stringify({ type: 'chunk', data: b64(m('a')) })}\n`, `${JSON.stringify({ type: 'chunk', data: b64(concat([m('b'), trailer])) })}\n`, '{"type":"end"}\n'])));
    const seen: string[] = [];
    const o = { file, transport: 'grpc-web' as const, method, call: { url: 'http://h/shop.v1.Orders/Watch', headers: [] as [string, string][], bytes: m('q') }, timeoutSec: 5, onMessage: (x: any) => seen.push(x.id) };
    const viaBackend = await webCall({ ...o, via: 'backend' });
    expect(viaBackend).toMatchObject({ code: 0, httpStatus: 200 });
    expect(seen).toEqual(['a', 'b']);

    const direct = vi.fn(async () => new Response(new ReadableStream({ start(c) { c.enqueue(m('c')); c.enqueue(concat([m('d'), trailer])); c.close(); } }), { status: 200, headers: { 'content-type': 'application/grpc-web+proto' } }));
    vi.stubGlobal('fetch', direct);
    const viaBrowser = await webCall({ ...o, via: 'browser' });
    expect(viaBrowser.messages.map((x: any) => x.id)).toEqual(['c', 'd']);
    expect(seen).toEqual(['a', 'b', 'c', 'd']);
    expect((direct.mock.calls[0] as unknown as [string])[0]).toBe('http://h/shop.v1.Orders/Watch');

    vi.stubGlobal('fetch', vi.fn(async () => streamOf(['{"type":"error","message":"The request failed: refused"}\n'])));
    await expect(webCall({ ...o, via: 'backend' })).rejects.toThrow('The request failed: refused');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(webCall({ ...o, via: 'browser' })).rejects.toThrow(/does not allow requests from web pages/);
  });
});
