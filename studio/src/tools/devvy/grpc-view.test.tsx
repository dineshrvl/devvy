/**
 * The gRPC Tester screen mounted in jsdom with the network stubbed: what it sends for each kind of
 * call, how a stream is shown, and what it says when the backend has not been restarted.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { withoutSecrets } from '@/tabState';
import GrpcTester from '@/components/GrpcTester';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('pre', { 'data-testid': 'editor' }, p.value ?? '');
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});

const PROTO = `syntax = "proto3";
package helloworld;
service Greeter {
  rpc SayHello (HelloRequest) returns (HelloReply);
  rpc SayHelloStream (HelloRequest) returns (stream HelloReply);
  rpc Chat (stream HelloRequest) returns (stream HelloReply);
}
message HelloRequest { string name = 1; }
message HelloReply { string message = 1; }
`;
const KEY = '-----BEGIN PRIVATE KEY-----\nsecret-key-material\n-----END PRIVATE KEY-----';
const CERT = '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----';

let root: Root | null = null;
let host: HTMLElement | null = null;
let tabNow: any = null;
const wait = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const text = () => host!.textContent ?? '';
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(); };

let n = 0;
async function mount(data: Record<string, unknown>) {
  const tabId = `grpc-${++n}`;
  function Wrap() {
    const [tabs, setTabs] = useState<any[]>([{ tabId, data }]);
    tabNow = tabs[0];
    return createElement(Tooltip.Provider, null, createElement(GrpcTester as any, { tab: tabs[0], setTabs }));
  }
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(Wrap)); });
  await wait();
}

const enc = (s: string) => new TextEncoder().encode(s);
const ndjson = (events: unknown[]) => new Response(new ReadableStream({ start(c) { for (const e of events) c.enqueue(enc(`${JSON.stringify(e)}\n`)); c.close(); } }), { status: 200 });
type Route = (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;
let calls: { url: string; body: any }[] = [];
function network(route: Route) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input);
    let body: any; try { body = init?.body ? JSON.parse(String(init.body)) : undefined; } catch { body = init?.body; }
    calls.push({ url, body });
    const res = await route(url, init);
    if (res) return res;
    if (url.endsWith('/grpc/engine')) return new Response('{"available":true}', { status: 200 });
    return new Response('{}', { status: 200 });
  }));
}
const sent = (suffix: string) => calls.filter((c) => c.url.endsWith(suffix));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  (Element.prototype as any).hasPointerCapture ??= () => false;
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
beforeEach(() => { localStorage.clear(); });
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); root = null; host = null; vi.unstubAllGlobals(); });

describe('gRPC Tester screen', () => {
  it('makes a native server-streaming call and lists the replies with headers and trailers', async () => {
    network((url) => (url.endsWith('/grpc/call') ? ndjson([
      { type: 'start', kind: 'server_streaming', interactive: false }, { type: 'sent', index: 0, at_ms: 1 }, { type: 'half_closed', sent: 1 },
      { type: 'headers', metadata: [['x-head', 'h1']] },
      { type: 'message', index: 0, at_ms: 12, data: { message: 'hello one' } }, { type: 'message', index: 1, at_ms: 250, data: { message: 'hello two' } },
      { type: 'end', code: 0, code_name: 'OK', message: '', trailers: [['x-trail', 't1'], ['sig-bin', 'AP8=']], elapsed_ms: 260 },
    ]) : undefined));
    await mount({ serverUrl: 'localhost:50051', protoContent: PROTO, method: 'SayHelloStream', requestData: '{"name":"Ada"}', timeout: 12,
      metadata: [{ id: 'm1', key: 'x-tenant', value: 'acme', enabled: true }] });
    await click(button('Invoke'));
    const [call] = sent('/api/studio/http/grpc/call');
    expect(call.body).toMatchObject({ target: 'localhost:50051', service: 'helloworld.Greeter', method: 'SayHelloStream', messages: [{ name: 'Ada' }], timeout: 12,
      metadata: [['x-tenant', 'acme']], tls: { enabled: false }, interactive: false });
    expect(call.body.proto_files).toEqual([{ name: 'service.proto', content: PROTO }]);
    expect(document.querySelector('[data-testid="grpc-status"]')!.textContent).toBe('0 OK');
    expect(text()).toContain('hello one');
    expect(text()).toContain('hello two');
    expect(text()).toContain('Received 2');
    expect(text()).toContain('+250 ms');
    expect(text()).toContain('2 received');
    expect(text()).toContain('Trailers 2');
    expect(text()).toContain('Headers 1');
  });

  it('sends TLS options with the client key from memory, and never puts the key in what is stored', async () => {
    network((url) => (url.endsWith('/grpc/call') ? ndjson([{ type: 'start', kind: 'unary' }, { type: 'message', index: 0, data: { message: 'hi' } }, { type: 'end', code: 0, code_name: 'OK', trailers: [] }]) : undefined));
    await mount({ serverUrl: 'grpcs://api.test:443', protoContent: PROTO, method: 'SayHello', requestData: '{"name":"Ada"}', tls: true, caCert: CERT, clientCert: CERT, serverName: 'orders.test', __secret: { clientKey: KEY } });
    await click(button('Invoke'));
    expect(sent('/grpc/call')[0].body).toMatchObject({ target: 'api.test:443', tls: { enabled: true, ca_cert: CERT, client_cert: CERT, client_key: KEY, server_name: 'orders.test' } });
    expect(document.querySelector('[data-testid="grpc-status"]')!.textContent).toBe('0 OK');
    expect(host!.querySelector('[data-testid="editor"]')).toBeTruthy();
    const stored = JSON.stringify(withoutSecrets(tabNow));
    expect(stored).not.toContain('secret-key-material');
    expect(stored).toContain('orders.test');
    expect(tabNow.data.__secret.clientKey).toBe(KEY);
  });

  it('queues the messages of a bidirectional stream, then sends more while the stream is open', async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const push = async (e: unknown) => { await act(async () => { controller.enqueue(enc(`${JSON.stringify(e)}\n`)); }); await wait(); };
    network((url) => {
      if (url.endsWith('/grpc/call')) return new Response(new ReadableStream({ start(c) { controller = c; } }), { status: 200 });
      if (/\/grpc\/call\/[^/]+\/(send|end)$/.test(url)) return new Response('{"queued":true}', { status: 200 });
      return undefined;
    });
    await mount({ serverUrl: 'localhost:50051', protoContent: PROTO, method: 'Chat', requestData: '[{"name":"a"},{"name":"b"}]', keepOpen: true, messageDelay: 50 });
    expect(text()).toContain('This method takes a stream of requests');
    await click(button('Invoke'));
    const first = sent('/grpc/call')[0].body;
    expect(first).toMatchObject({ method: 'Chat', messages: [{ name: 'a' }, { name: 'b' }], interactive: true, message_delay_ms: 50 });
    expect(typeof first.call_id).toBe('string');
    await push({ type: 'start', kind: 'bidi_streaming', interactive: true });
    await push({ type: 'sent', index: 0, at_ms: 1 });
    await push({ type: 'message', index: 0, at_ms: 3, data: { message: 'echo:a' } });
    expect(text()).toContain('Stream open');
    expect(text()).toContain('echo:a');
    expect(text()).toContain('1 of 2 sent');
    await click(button('Send message'));
    const more = calls.filter((c) => c.url.endsWith(`/grpc/call/${first.call_id}/send`));
    expect(more.map((c) => c.body)).toEqual([{ message: { name: 'a' } }, { message: { name: 'b' } }]);
    expect(text()).toContain('Queued 3');
    await click(button('End stream'));
    expect(calls.some((c) => c.url.endsWith(`/grpc/call/${first.call_id}/end`))).toBe(true);
    await push({ type: 'end', code: 0, code_name: 'OK', message: '', trailers: [], elapsed_ms: 900 });
    await act(async () => { controller.close(); }); await wait();
    expect(document.querySelector('[data-testid="grpc-status"]')!.textContent).toBe('0 OK');
    expect(button('Send message')).toBeUndefined();
  });

  it('on a backend that has not been restarted, uses the older route for a plain unary call and says so', async () => {
    network((url) => {
      if (url.includes('/api/studio/http/grpc/')) return new Response('{"detail":"Not Found"}', { status: 404 });
      if (url.endsWith('/api/grpc/call')) return new Response(JSON.stringify({ response: { message: 'Hello Ada' } }), { status: 200 });
      return undefined;
    });
    await mount({ serverUrl: 'localhost:50051', protoContent: PROTO, method: 'SayHello', requestData: '{"name":"Ada"}' });
    expect(text()).toContain('Restart the Devvy backend to load them');
    await click(button('Invoke'));
    expect(sent('/api/grpc/call')[0].body).toMatchObject({ server_url: 'localhost:50051', service: 'Greeter', method: 'SayHello', request: { name: 'Ada' } });
    expect(document.querySelector('[data-testid="grpc-status"]')!.textContent).toBe('0 OK');
    expect(text()).toContain('Hello Ada');
    expect(text()).toContain('This call used the older backend route');
  });

  it('on a backend that has not been restarted, explains that a streaming call needs the restart', async () => {
    network((url) => (url.includes('/api/studio/http/grpc/') ? new Response('{"detail":"Not Found"}', { status: 404 }) : undefined));
    await mount({ serverUrl: 'localhost:50051', protoContent: PROTO, method: 'SayHelloStream', requestData: '{"name":"Ada"}' });
    await click(button('Invoke'));
    expect(sent('/api/grpc/call')).toHaveLength(0);
    expect(text()).toContain('Restart the Devvy backend to load this feature');
    expect(text()).toContain('streaming calls');
  });

  it('says why gRPC-Web cannot call a method that takes a stream, and refuses to send it', async () => {
    network(() => undefined);
    await mount({ serverUrl: 'localhost:8080', transport: 'grpc-web', protoContent: PROTO, method: 'Chat', requestData: '[{"name":"a"}]' });
    expect(text()).toContain('Client-streaming and bidirectional calls cannot be made with gRPC-Web or Connect here');
    await click(button('Invoke'));
    expect(calls.filter((c) => c.url.includes('/grpc/web') || c.url.includes('/http/send'))).toHaveLength(0);
    expect(text()).toContain('The call was not completed');
  });

  it('loads services through reflection and calls with the descriptor set instead of a .proto file', async () => {
    const schema = {
      services: [{ name: 'Greeter', full_name: 'helloworld.Greeter', methods: [{ name: 'SayHello', input: 'helloworld.HelloRequest', output: 'helloworld.HelloReply', client_streaming: false, server_streaming: false }, { name: 'Chat', input: 'helloworld.HelloRequest', output: 'helloworld.HelloReply', client_streaming: true, server_streaming: true }] }],
      messages: [{ name: 'HelloRequest', full_name: 'helloworld.HelloRequest', fields: [{ name: 'name', number: 1, type: 'string' }] }, { name: 'HelloReply', full_name: 'helloworld.HelloReply', fields: [{ name: 'message', number: 1, type: 'string' }] }],
      enums: [], descriptor_set: 'ZGVzYw==', reflection_version: 'v1', warnings: [],
    };
    network((url) => {
      if (url.endsWith('/grpc/reflect')) return new Response(JSON.stringify(schema), { status: 200 });
      if (url.endsWith('/grpc/call')) return ndjson([{ type: 'start', kind: 'unary' }, { type: 'message', index: 0, data: { message: 'hi' } }, { type: 'end', code: 0, code_name: 'OK', trailers: [] }]);
      return undefined;
    });
    await mount({ serverUrl: 'localhost:50051', source: 'reflection' });
    await click(button('Definition'));
    await click(button('Load services from the server'));
    expect(sent('/grpc/reflect')[0].body).toMatchObject({ target: 'localhost:50051', tls: { enabled: false }, metadata: [] });
    expect(text()).toContain('1 service and 2 message types from localhost:50051 (reflection v1)');
    expect(text()).toContain('Bidirectional stream');
    expect(tabNow.data.schema.descriptor_set).toBe('ZGVzYw==');
    await click(button('Invoke'));
    const body = sent('/grpc/call')[0].body;
    expect(body).toMatchObject({ service: 'helloworld.Greeter', method: 'SayHello', descriptor_set: 'ZGVzYw==', messages: [{ name: '' }] });
    expect(body.proto_files).toBeUndefined();
    expect(document.querySelector('[data-testid="grpc-status"]')!.textContent).toBe('0 OK');
  });
});
