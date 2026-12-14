/** .proto parsing, sample messages, the gRPC frame codec, and server reflection against a real grpc-js server. */
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { ReflectionService } from '@grpc/reflection';
import { grpcFrame, grpcUnframe, loadProtoFiles, parseProto, reflectMethods, sampleMessage } from '../src/core/k6/proto';

const FIX = join(__dirname, 'fixtures');

describe('.proto files', () => {
  it('loads a file and its imports: methods, streams, nested types, enums, maps and oneofs', () => {
    const set = loadProtoFiles([join(FIX, 'hello.proto')], [FIX]);
    expect(set.methods).toEqual([
      { service: 'demo.v1.Greeter', name: 'SayHello', full: 'demo.v1.Greeter/SayHello', input: 'demo.v1.HelloRequest', output: 'demo.v1.HelloReply', clientStream: false, serverStream: false },
      { service: 'demo.v1.Greeter', name: 'Chat', full: 'demo.v1.Greeter/Chat', input: 'demo.v1.HelloRequest', output: 'demo.v1.HelloReply', clientStream: true, serverStream: true },
    ]);
    expect(sampleMessage(set, 'demo.v1.HelloRequest')).toEqual({ name: '', times: 0, tags: [''], mood: 'MOOD_UNSPECIFIED', counts: { key: '0' }, note: '', meta: { urgent: false } });
    expect(sampleMessage(set, 'demo.v1.HelloReply')).toEqual({ message: '', at: { seconds: '0' } });
  });

  it('resolves relative type names and reports missing imports', () => {
    const { set, imports } = parseProto('syntax = "proto3"; package a.b; import "x.proto"; message M { N n = 1; message N { repeated int32 v = 1; } } service S { rpc Go(M) returns (M.N); }');
    expect(imports).toEqual(['x.proto']);
    expect(set.methods[0]).toMatchObject({ input: 'a.b.M', output: 'a.b.M.N' });
    expect(sampleMessage(set, 'a.b.M')).toEqual({ n: { v: [0] } });
    expect(() => loadProtoFiles([join(FIX, 'hello.proto')], [])).not.toThrow(); // imports found next to the file
    expect(() => loadProtoFiles(['nope.proto'], [FIX])).toThrow(/Cannot find nope.proto/);
  });

  it('frames and unframes gRPC messages', () => {
    const a = Buffer.from('hello'), b = Buffer.from([1, 2, 3]);
    expect(grpcUnframe(Buffer.concat([grpcFrame(a), grpcFrame(b)]))).toEqual([a, b]);
  });
});

describe('gRPC server reflection', () => {
  let server: grpc.Server;
  let port = 0;
  beforeAll(async () => {
    const def = protoLoader.loadSync(join(FIX, 'hello.proto'), { includeDirs: [FIX], keepCase: false });
    const pkg = grpc.loadPackageDefinition(def) as unknown as { demo: { v1: { Greeter: { service: grpc.ServiceDefinition } } } };
    server = new grpc.Server();
    server.addService(pkg.demo.v1.Greeter.service, { SayHello: (call: grpc.ServerUnaryCall<{ name: string }, unknown>, cb: grpc.sendUnaryData<unknown>) => cb(null, { message: `hi ${call.request.name}` }), Chat: (s: grpc.ServerDuplexStream<unknown, unknown>) => s.end() });
    new ReflectionService(def).addToServer(server);
    port = await new Promise<number>((res, rej) => server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (e, p) => (e ? rej(e) : res(p))));
  });
  afterAll(() => server?.forceShutdown());

  it('lists the services and methods with their message types', async () => {
    const set = await reflectMethods(`127.0.0.1:${port}`, false);
    expect(set.methods.map((m) => m.full).sort()).toEqual(['demo.v1.Greeter/Chat', 'demo.v1.Greeter/SayHello']);
    const say = set.methods.find((m) => m.name === 'SayHello')!;
    expect(say).toMatchObject({ input: 'demo.v1.HelloRequest', output: 'demo.v1.HelloReply', clientStream: false });
    expect(sampleMessage(set, say.input)).toMatchObject({ name: '', times: 0, tags: [''], mood: 'MOOD_UNSPECIFIED' });
  });

  it('fails clearly when nothing listens', async () => {
    await expect(reflectMethods('127.0.0.1:1', false, 2000)).rejects.toThrow();
  });
});
