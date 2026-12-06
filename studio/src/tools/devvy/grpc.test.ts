/** gRPC Tester logic: .proto reading, the wire codec, and the gRPC-Web and Connect framings. */
import { describe, expect, it } from 'vitest';
import { buildCall, decodeMessage, encodeMessage, frame, httpBase, missingTypes, nativeTarget, parseProto, readConnect, readFrames, readGrpcWeb, skeleton, unresolvedImports } from '@/api/proto';

const PROTO = `
syntax = "proto3";
package shop.v1; // the package
import "google/protobuf/timestamp.proto";
import "other/thing.proto";
option go_package = "x/y;z";

/* Orders */
service Orders {
  option deprecated = false;
  rpc Get (GetRequest) returns (Order);
  rpc Watch(GetRequest) returns (stream Order) { option idempotency_level = NO_SIDE_EFFECTS; }
  rpc Upload(stream Order) returns (.shop.v1.Order);
}
service Admin { rpc Ping(google.protobuf.Empty) returns (google.protobuf.Empty); }

enum Status { STATUS_UNSPECIFIED = 0; PAID = 1; SHIPPED = 2; }
message GetRequest { string id = 1; int32 page_size = 2 [deprecated = true]; }
message Order {
  message Line { string sku = 1; uint32 qty = 2; double price = 3; }
  reserved 9, 10;
  string id = 1;
  repeated Line lines = 2;
  Status status = 3;
  map<string, int64> counts = 4;
  repeated int32 codes = 5;
  oneof payment { string card = 6; bytes token = 7; }
  optional bool gift = 8;
  google.protobuf.Timestamp created = 11;
  sint64 delta = 12;
  fixed32 crc = 13;
  Order parent = 14;
  repeated string tags = 15;
  map<int32, Line> by_slot = 16;
}
`;
const file = parseProto(PROTO);
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

describe('parseProto', () => {
  it('reads the package, services, methods and streaming flags', () => {
    expect(file.package).toBe('shop.v1');
    expect(file.syntax).toBe('proto3');
    expect(file.services.map((s) => s.fullName)).toEqual(['shop.v1.Orders', 'shop.v1.Admin']);
    expect(file.services[0].methods).toEqual([
      { name: 'Get', input: 'shop.v1.GetRequest', output: 'shop.v1.Order', clientStreaming: false, serverStreaming: false },
      { name: 'Watch', input: 'shop.v1.GetRequest', output: 'shop.v1.Order', clientStreaming: false, serverStreaming: true },
      { name: 'Upload', input: 'shop.v1.Order', output: 'shop.v1.Order', clientStreaming: true, serverStreaming: false },
    ]);
    expect(file.services[1].methods[0].input).toBe('google.protobuf.Empty');
  });
  it('resolves nested, enum, map and well-known types', () => {
    const order = file.messages.get('shop.v1.Order')!;
    const f = (n: string) => order.fields.find((x) => x.name === n)!;
    expect(f('lines')).toMatchObject({ type: 'shop.v1.Order.Line', repeated: true, number: 2 });
    expect(f('status').type).toBe('shop.v1.Status');
    expect(f('counts').map).toEqual({ key: 'string', value: 'int64' });
    expect(f('by_slot').map).toEqual({ key: 'int32', value: 'shop.v1.Order.Line' });
    expect(f('card').oneof).toBe('payment');
    expect(f('created').type).toBe('google.protobuf.Timestamp');
    expect(f('page_size' as any)).toBeUndefined();
    expect(unresolvedImports(file)).toEqual(['other/thing.proto']);
    expect(missingTypes(file, 'shop.v1.Order')).toEqual([]);
    expect(missingTypes(parseProto('syntax="proto3"; message A { other.B b = 1; }'), 'A')).toEqual(['other.B']);
  });
  it('explains a broken file and accepts an empty one', () => {
    expect(() => parseProto('syntax = "proto3"; message A { string = 1; }')).toThrow(/could not be read/);
    expect(parseProto('').services).toEqual([]);
  });
  it('builds a request skeleton', () => {
    expect(skeleton(file, 'shop.v1.GetRequest')).toEqual({ id: '', page_size: 0 });
    const s = skeleton(file, 'shop.v1.Order') as any;
    expect(s.lines).toEqual([{ sku: '', qty: 0, price: 0 }]);
    expect(s.status).toBe('STATUS_UNSPECIFIED');
    expect(s.counts).toEqual({ key: 0 });
    expect(s).toHaveProperty('card');
    expect(s).not.toHaveProperty('token');
    expect(s.parent).toEqual({});
    expect(s.created).toEqual({ seconds: 0, nanos: 0 });
  });
});

describe('wire codec', () => {
  it('matches the reference encoding', () => {
    // From the protobuf encoding guide: field 1 varint 150 -> 08 96 01; field 2 string "testing" -> 12 07 ...
    const f = parseProto('syntax = "proto3"; message T { int32 a = 1; string b = 2; repeated int32 d = 4; sint32 s = 5; T c = 3; }');
    expect(hex(encodeMessage(f, 'T', { a: 150 }))).toBe('089601');
    expect(hex(encodeMessage(f, 'T', { b: 'testing' }))).toBe('120774657374696e67');
    expect(hex(encodeMessage(f, 'T', { c: { a: 150 } }))).toBe('1a03089601');
    expect(hex(encodeMessage(f, 'T', { d: [3, 270, 86942] }))).toBe('2206038e029ea705');
    expect(hex(encodeMessage(f, 'T', { s: -1 }))).toBe('2801');
    expect(hex(encodeMessage(f, 'T', { a: -1 }))).toBe('08ffffffffffffffffff01');
    expect(hex(encodeMessage(f, 'T', { a: 0, b: '' }))).toBe('');
  });
  it('round-trips every kind of field', () => {
    const order = {
      id: 'o-1', lines: [{ sku: 'a', qty: 2, price: 9.5 }, { sku: 'ü', qty: 1, price: 0.25 }], status: 'SHIPPED', counts: { x: 1, big: '9007199254740993' },
      codes: [1, -2, 300], token: 'AP8Q', gift: false, created: { seconds: 1700000000, nanos: 5 }, delta: -42, crc: 4294967295,
      parent: { id: 'p', status: 'PAID' }, tags: ['t1', ''], by_slot: { 3: { sku: 's', qty: 7, price: 1 } },
    };
    const back = decodeMessage(file, 'shop.v1.Order', encodeMessage(file, 'shop.v1.Order', order)) as any;
    expect(back).toMatchObject({ ...order, parent: { id: 'p', status: 'PAID' } });
    expect(back.gift).toBe(false);
    expect(back).not.toHaveProperty('card');
    expect(back.parent.lines).toEqual([]);
  });
  it('accepts lowerCamel names and enum numbers, and fills proto3 defaults when decoding', () => {
    const bytes = encodeMessage(file, 'shop.v1.GetRequest', { id: 'x', pageSize: 5 });
    expect(decodeMessage(file, 'shop.v1.GetRequest', bytes)).toEqual({ id: 'x', page_size: 5 });
    expect(decodeMessage(file, 'shop.v1.GetRequest', new Uint8Array())).toEqual({ id: '', page_size: 0 });
    expect((decodeMessage(file, 'shop.v1.Order', encodeMessage(file, 'shop.v1.Order', { status: 1 })) as any).status).toBe('PAID');
  });
  it('skips unknown fields and reports bad input plainly', () => {
    const small = parseProto('syntax = "proto3"; message GetRequest { string id = 1; }');
    expect(decodeMessage(small, 'GetRequest', encodeMessage(file, 'shop.v1.GetRequest', { id: 'k', page_size: 9 }))).toEqual({ id: 'k' });
    expect(() => encodeMessage(file, 'shop.v1.GetRequest', { idd: 1 })).toThrow('GetRequest has no field named "idd". Fields: id, page_size.');
    expect(() => encodeMessage(file, 'shop.v1.GetRequest', { id: 5 })).toThrow(/needs text/);
    expect(() => encodeMessage(file, 'shop.v1.Order', { status: 'NOPE' })).toThrow(/not a value of the enum Status/);
    expect(() => encodeMessage(file, 'shop.v1.Order', { lines: {} })).toThrow(/needs a JSON array/);
    expect(() => encodeMessage(file, 'nope.T', {})).toThrow(/not defined/);
    expect(() => decodeMessage(file, 'shop.v1.GetRequest', new Uint8Array([0x0a, 0x05, 0x61]))).toThrow(/ends in the middle/);
  });
});

describe('gRPC-Web and Connect', () => {
  const svc = file.services[0];
  const enc = (s: string) => new TextEncoder().encode(s);
  it('builds a gRPC-Web call', () => {
    const call = buildCall(file, { transport: 'grpc-web', server: 'localhost:8080/', tls: false, service: svc, method: svc.methods[0], message: { id: 'a' }, metadata: [['authorization', 'Bearer x']], timeoutSec: 5 });
    expect(call.url).toBe('http://localhost:8080/shop.v1.Orders/Get');
    expect(call.headers).toEqual([['authorization', 'Bearer x'], ['Content-Type', 'application/grpc-web+proto'], ['Accept', 'application/grpc-web+proto'], ['X-Grpc-Web', '1'], ['X-User-Agent', 'devvy-grpc-web/2'], ['Grpc-Timeout', '5000m']]);
    expect(hex(call.bytes)).toBe('00000000030a0161');
    expect(() => buildCall(file, { transport: 'grpc-web', server: 'h', tls: true, service: svc, method: svc.methods[2], message: {}, metadata: [] })).toThrow(/Client-streaming/);
    expect(httpBase('api.test', true)).toBe('https://api.test');
    expect(httpBase('http://api.test/', true)).toBe('http://api.test');
    expect(nativeTarget('https://api.test:443/x')).toBe('api.test:443');
  });
  it('reads gRPC-Web data frames and trailers, binary and base64', () => {
    const m1 = frame(encodeMessage(file, 'shop.v1.Order', { id: 'a' })); const m2 = frame(encodeMessage(file, 'shop.v1.Order', { id: 'b' }));
    const trailer = frame(enc('grpc-status: 0\r\ngrpc-message: \r\nx-trace: 7\r\n'), 0x80);
    const body = new Uint8Array([...m1, ...m2, ...trailer]);
    expect(readFrames(body).map((f) => f.flag)).toEqual([0, 0, 0x80]);
    const res = readGrpcWeb(file, 'shop.v1.Order', body, [['content-type', 'application/grpc-web+proto']], 200);
    expect(res).toMatchObject({ code: 0, codeName: 'OK' });
    expect(res.messages.map((m: any) => m.id)).toEqual(['a', 'b']);
    expect(res.trailers).toContainEqual(['x-trace', '7']);
    const text = enc(btoa(String.fromCharCode(...body)));
    expect(readGrpcWeb(file, 'shop.v1.Order', text, [['content-type', 'application/grpc-web-text']], 200).messages).toHaveLength(2);
  });
  it('reads errors from trailers, from headers, and from a plain HTTP failure', () => {
    const t = readGrpcWeb(file, 'shop.v1.Order', frame(enc('grpc-status:5\r\ngrpc-message:no%20such%20order'), 0x80), [['content-type', 'application/grpc-web']], 200);
    expect(t).toMatchObject({ code: 5, codeName: 'NOT_FOUND', message: 'no such order', messages: [] });
    expect(readGrpcWeb(file, 'shop.v1.Order', new Uint8Array(), [['grpc-status', '16'], ['grpc-message', 'who']], 200)).toMatchObject({ codeName: 'UNAUTHENTICATED', message: 'who' });
    expect(readGrpcWeb(file, 'shop.v1.Order', enc('<html>'), [['content-type', 'text/html']], 404)).toMatchObject({ codeName: 'UNIMPLEMENTED', message: 'HTTP 404' });
    expect(() => readGrpcWeb(file, 'shop.v1.Order', enc('<html>ok</html>'), [['content-type', 'text/html']], 200)).toThrow(/not gRPC-Web/);
  });
  it('builds and reads Connect calls, unary and server-streaming', () => {
    const unary = buildCall(file, { transport: 'connect', server: 'api.test', tls: true, service: svc, method: svc.methods[0], message: { id: 'a' }, metadata: [] });
    expect(unary.url).toBe('https://api.test/shop.v1.Orders/Get');
    expect(unary.headers).toEqual([['Connect-Protocol-Version', '1'], ['Content-Type', 'application/json']]);
    expect(new TextDecoder().decode(unary.bytes)).toBe('{"id":"a"}');
    expect(readConnect(enc('{"id":"a"}'), [['Trailer-X-Trace', '1']], 200, false)).toMatchObject({ code: 0, messages: [{ id: 'a' }], trailers: [['x-trace', '1']] });
    expect(readConnect(enc('{"code":"not_found","message":"gone"}'), [], 404, false)).toMatchObject({ code: 5, codeName: 'NOT_FOUND', message: 'gone' });
    expect(readConnect(enc('<html>'), [], 502, false).message).toMatch(/not JSON/);

    const stream = buildCall(file, { transport: 'connect', server: 'api.test', tls: true, service: svc, method: svc.methods[1], message: { id: 'a' }, metadata: [] });
    expect(stream.headers).toContainEqual(['Content-Type', 'application/connect+json']);
    expect(stream.bytes[0]).toBe(0);
    const body = new Uint8Array([...frame(enc('{"id":"1"}')), ...frame(enc('{"id":"2"}')), ...frame(enc('{"metadata":{"x-a":["1","2"]}}'), 2)]);
    expect(readConnect(body, [], 200, true)).toMatchObject({ code: 0, messages: [{ id: '1' }, { id: '2' }], trailers: [['x-a', '1'], ['x-a', '2']] });
    const failed = new Uint8Array([...frame(enc('{"id":"1"}')), ...frame(enc('{"error":{"code":"unavailable","message":"down"}}'), 2)]);
    expect(readConnect(failed, [], 200, true)).toMatchObject({ code: 14, message: 'down', messages: [{ id: '1' }] });
  });
});
