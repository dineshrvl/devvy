/**
 * The hosted web app's gRPC path (gRPC-Web from the browser, encoded on this device) with the test
 * server's .proto files (backend/tests/fixtures/grpc): an import, enums, maps, a oneof, repeated
 * fields and well-known types including Struct. The expected bytes are what Python protobuf writes
 * for the same message (see backend/tests/grpc_demo_server.py), so the browser's encoding matches
 * what a real server reads.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCall, decodeMessage, encodeMessage, frame, parseProto, readGrpcWeb, skeleton } from '@/api/proto';
import { applyEvent, detailLines, emptyLive } from '@/api/grpc-native';

const ROOT = join(__dirname, '../../../../backend/tests/fixtures/grpc');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const file = parseProto(read('demo/v1/demo.proto'), [read('demo/common/common.proto')]);
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const unhex = (s: string) => new Uint8Array(Buffer.from(s, 'hex'));

// Python: json_format.ParseDict({"text": "Ada", "color": "GREEN", "tags": ["a", "b"], "counts": {"x": 1}, "beta": "9007199254740993",
//   "when": "2024-01-02T03:04:05.000000005Z", "extra": {"k": "v", "n": [1, true, null]}, "meta": {"requestId": "m1"}}).SerializeToString()
const REQUEST = '0a0341646110021a01611a016222050a017810013081808080808080103a0808a5facdac06100542260a080a016b12031a01760a1a0a016e121532130a0911000000000000f03f0a0220010a0208006a040a026d31';
// EchoReply(text="Hello Ada", echoed=<the request>, index=2)
const REPLY = `0a0948656c6c6f2041646112550a${REQUEST.slice(2)}2002`;
const PLAIN = {
  text: 'Ada', color: 'GREEN', tags: ['a', 'b'], counts: { x: 1 }, beta: '9007199254740993', when: { seconds: 1704164645, nanos: 5 },
  extra: { fields: { k: { string_value: 'v' }, n: { list_value: { values: [{ number_value: 1 }, { bool_value: true }, { null_value: 'NULL_VALUE' }] } } } },
  meta: { request_id: 'm1' },
};

describe('gRPC-Web with the test server\'s .proto files', () => {
  it('reads the service, its imported types and the well-known types', () => {
    expect(file.services[0].methods.map((m) => m.name)).toEqual(['Echo', 'Count', 'Sum', 'Chat']);
    for (const t of ['demo.common.Meta', 'demo.common.Color', 'google.protobuf.Struct', 'google.protobuf.Value', 'google.protobuf.ListValue', 'google.protobuf.Any']) {
      expect(file.messages.has(t) || file.enums.has(t)).toBe(true);
    }
  });

  it('a generated example message (with a Struct field) can be sent', () => {
    const example = skeleton(file, 'demo.v1.EchoRequest', 0, [], false);
    expect(() => encodeMessage(file, 'demo.v1.EchoRequest', example)).not.toThrow();
    const call = buildCall(file, { transport: 'grpc-web', server: 'http://localhost:8080', tls: false, service: file.services[0], method: file.services[0].methods[0], message: example, metadata: [] });
    expect(call.url).toBe('http://localhost:8080/demo.v1.Demo/Echo');
  });

  it('encodes enums, maps, oneofs, 64-bit numbers, Timestamp and Struct the way protobuf does', () => {
    expect(hex(encodeMessage(file, 'demo.v1.EchoRequest', PLAIN))).toBe(REQUEST);
  });

  it('decodes a reply the server wrote, from a gRPC-Web body with trailers', () => {
    const body = new Uint8Array([...frame(unhex(REPLY)), ...frame(new TextEncoder().encode('grpc-status: 0\r\nx-trailer: done\r\n'), 0x80)]);
    const res = readGrpcWeb(file, 'demo.v1.EchoReply', body, [['content-type', 'application/grpc-web+proto']], 200);
    expect(res).toMatchObject({ code: 0, codeName: 'OK' });
    expect(res.trailers).toContainEqual(['x-trailer', 'done']);
    const reply = res.messages[0] as any;
    expect(reply.text).toBe('Hello Ada');
    expect(reply.index).toBe(2);
    expect(reply.echoed).toMatchObject({ color: 'GREEN', counts: { x: 1 }, beta: '9007199254740993', when: { seconds: 1704164645, nanos: 5 }, meta: { request_id: 'm1' } });
    expect(reply.echoed.extra.fields.n.list_value.values).toEqual([{ number_value: 1 }, { bool_value: true }, { null_value: 'NULL_VALUE' }]);
    expect(decodeMessage(file, 'demo.v1.EchoRequest', unhex(REQUEST)).tags).toEqual(['a', 'b']);
  });
});

describe('error details', () => {
  it('keeps the details of an error status and puts them in words', () => {
    const r = applyEvent(emptyLive(), { type: 'end', code: 3, code_name: 'INVALID_ARGUMENT', message: 'The request is not valid.', trailers: [],
      details: [
        { '@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{ field: 'text', description: 'must not be empty' }] },
        { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'QUOTA', domain: 'example.com' },
        { '@type': 'type.googleapis.com/google.rpc.Help', links: [{ description: 'Docs', url: 'https://example.com' }] },
        { '@type': 'type.googleapis.com/acme.Custom', value: 'AQI=' },
      ] });
    expect(detailLines(r.details)).toEqual(['text: must not be empty', 'Reason QUOTA (example.com)', 'Docs: https://example.com', 'acme.Custom {"value":"AQI="}']);
    expect(detailLines(applyEvent(emptyLive(), { type: 'end', code: 0, trailers: [] }).details)).toEqual([]);
  });
});
