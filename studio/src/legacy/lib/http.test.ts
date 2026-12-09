import { afterEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { backendBase } from './http';
import { grpcBase } from '../api/grpc-native';
import { chooseTransport, probeRelay } from '../api/rest-realtime';
import { send } from '../observe/transport';

const g = globalThis as { __DEVVY_BACKEND_URL__?: string };
const before = g.__DEVVY_BACKEND_URL__;
afterEach(() => { g.__DEVVY_BACKEND_URL__ = before; vi.restoreAllMocks(); });

/**
 * Settings > Backend: the desktop app moves its engine to a new port after a restart, and the web
 * app pairs with one after start. The older screens read the backend at each request, never the
 * address they saw when they loaded.
 */
describe('older screens follow the backend in use now', () => {
  it('backendBase and the gRPC base read the current address', () => {
    g.__DEVVY_BACKEND_URL__ = 'http://127.0.0.1:9101';
    expect(backendBase()).toBe('http://127.0.0.1:9101');
    expect(grpcBase()).toBe('http://127.0.0.1:9101/api/studio/http/grpc');
    g.__DEVVY_BACKEND_URL__ = 'http://127.0.0.1:9202';
    expect(backendBase()).toBe('http://127.0.0.1:9202');
    expect(grpcBase()).toBe('http://127.0.0.1:9202/api/studio/http/grpc');
  });

  it('axios calls to /api/ go to the engine on its new port', async () => {
    g.__DEVVY_BACKEND_URL__ = 'http://127.0.0.1:9303';
    let seen = '';
    await axios.get('/api/ping', { adapter: async (config) => { seen = String(config.url); return { data: {}, status: 200, statusText: 'OK', headers: {}, config }; } });
    expect(seen).toBe('http://127.0.0.1:9303/api/ping');
  });

  it('the realtime relay and the observe proxy use the current address', async () => {
    g.__DEVVY_BACKEND_URL__ = 'http://127.0.0.1:9404';
    expect(chooseTransport({ mode: 'ws', via: 'backend', headers: [] } as never, false).blocked ?? '').toContain('http://127.0.0.1:9404');
    const urls: string[] = [];
    await probeRelay(async (u) => { urls.push(String(u)); return new Response('{}', { status: 200 }); });
    expect(urls[0]).toMatch(/^http:\/\/127\.0\.0\.1:9404\//);
    const calls: string[] = [];
    const f = vi.fn(async (u: RequestInfo | URL) => { calls.push(String(u)); return new Response(JSON.stringify({ status: 200, headers: {}, body: '', bodyEncoding: 'text' }), { status: 200 }); });
    await send({ method: 'GET', url: 'http://example.test/x', headers: {} }, { fetch: f as never, mode: 'backend' }).catch(() => undefined);
    expect(calls[0]).toMatch(/^http:\/\/127\.0\.0\.1:9404\//);
  });
});
