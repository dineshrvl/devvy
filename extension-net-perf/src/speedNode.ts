/**
 * The speed test's transport in the extension host (Node): keep-alive connections, bytes counted as
 * they arrive or leave. The measuring loop is the app's (studio/src/tools/network/_speed.ts).
 * VS Code routes these requests through its proxy settings, like any extension's.
 */
import * as http from 'node:http';
import * as https from 'node:https';
import { randomFillSync } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { downUrl, serverTimingMs, type SpeedServer, type SpeedTransport } from '../../studio/src/tools/network/_speed';

const CHUNK = 64 * 1024;

export function nodeTransport(server: SpeedServer): SpeedTransport & { close(): void } {
  const agents = { http: new http.Agent({ keepAlive: true, maxSockets: 64 }), https: new https.Agent({ keepAlive: true, maxSockets: 64 }) };
  // Small requests keep one connection of their own, opened by the warm-up request, so no handshake is timed.
  const pingAgents = { http: new http.Agent({ keepAlive: true, maxSockets: 1 }), https: new https.Agent({ keepAlive: true, maxSockets: 1 }) };
  const block = randomFillSync(Buffer.alloc(CHUNK));
  let seq = 0;
  const bust = (url: string) => `${url}${url.includes('?') ? '&' : '?'}r=${Date.now().toString(36)}${(seq++).toString(36)}`;
  const request = (url: string, opts: http.RequestOptions, signal: AbortSignal, pool = agents) => {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('The test server address must start with http:// or https://.');
    const lib = u.protocol === 'https:' ? https : http;
    return lib.request(u, { ...opts, signal, agent: u.protocol === 'https:' ? pool.https : pool.http, headers: { 'user-agent': 'devvy-net-perf', 'cache-control': 'no-store', ...(opts.headers ?? {}) } });
  };
  const ok = (res: http.IncomingMessage) => (res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 400;
  const pingUrl = server.ping || downUrl(server.down, 0);

  return {
    download(bytes, onBytes, signal) {
      return new Promise<void>((resolve, reject) => {
        const req = request(bust(downUrl(server.down, bytes)), { method: 'GET' }, signal);
        req.on('response', (res) => {
          if (!ok(res)) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
          res.on('data', (c: Buffer) => onBytes(c.length));
          res.on('end', resolve);
          res.on('error', reject);
        });
        req.on('error', reject);
        req.end();
      });
    },
    upload(bytes, onBytes, signal) {
      return new Promise<void>((resolve, reject) => {
        const req = request(bust(server.up), { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes) } }, signal);
        req.on('response', (res) => { res.resume(); res.on('end', () => (ok(res) ? resolve() : reject(new Error(`HTTP ${res.statusCode}`)))); });
        req.on('error', reject);
        let left = bytes;
        // Counted when each piece is handed to the connection, written as fast as it drains.
        const pump = () => {
          while (left > 0) {
            if (signal.aborted) return;
            const n = Math.min(left, CHUNK);
            left -= n;
            const more = req.write(n === CHUNK ? block : block.subarray(0, n), () => onBytes(n));
            if (!more) { req.once('drain', pump); return; }
          }
          req.end();
        };
        pump();
      });
    },
    ping(signal) {
      return new Promise<number>((resolve, reject) => {
        const t0 = performance.now();
        const req = request(bust(pingUrl), { method: 'GET' }, signal, pingAgents);
        req.on('response', (res) => {
          const first = performance.now();
          res.resume();
          res.on('end', () => (ok(res) ? resolve(Math.max(0.1, first - t0 - serverTimingMs(String(res.headers['server-timing'] ?? '')))) : reject(new Error(`HTTP ${res.statusCode}`))));
        });
        req.on('error', reject);
        req.end();
      });
    },
    close() { for (const a of [agents.http, agents.https, pingAgents.http, pingAgents.https]) a.destroy(); },
  };
}
