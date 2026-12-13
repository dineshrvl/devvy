/** The quick network tools against local servers: DNS (wire format, DoH, UDP, system), TCP, TLS, WebSocket, throughput. */
import { execFileSync } from 'node:child_process';
import * as dgram from 'node:dgram';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import { dnsQuery, measureDns, parseDnsResponse, resolverLabel } from '../src/measure/dns';
import { measureTcp, measureThroughput, measureTls, measureWs, wsFrame, wsParse } from '../src/measure/sockets';
import { fullStats } from '../src/measure/stats';

/** A DNS answer for `query`: one A record (127.0.0.7), or NXDOMAIN for names starting with "missing". */
function answer(query: Buffer): Buffer {
  const h = Buffer.from(query.subarray(0, 12));
  const qEnd = (() => { let i = 12; while (query[i]) i += query[i] + 1; return i + 5; })();
  const question = query.subarray(12, qEnd);
  const missing = question.subarray(1, 8).toString() === 'missing';
  h.writeUInt16BE(missing ? 0x8183 : 0x8180, 2);
  h.writeUInt16BE(1, 4); h.writeUInt16BE(missing ? 0 : 2, 6); h.writeUInt16BE(0, 8); h.writeUInt16BE(0, 10);
  if (missing) return Buffer.concat([h, question]);
  const cname = Buffer.from([0xc0, 12, 0, 5, 0, 1, 0, 0, 0, 60, 0, 2, 0xc0, 12]);
  const a = Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 127, 0, 0, 7]);
  return Buffer.concat([h, question, cname, a]);
}

const servers: { close: () => void }[] = [];
let dohUrl = '', udpPort = 0, tcpPort = 0, httpPort = 0, wsPort = 0, tlsPort = 0;
let caPem: Buffer | undefined;
const dir = mkdtempSync(join(tmpdir(), 'devvy-measure-'));

beforeAll(async () => {
  const listen = (s: net.Server) => new Promise<number>((r) => s.listen(0, '127.0.0.1', () => r((s.address() as net.AddressInfo).port)));
  const doh = http.createServer((req, res) => {
    const q = Buffer.from(new URL(req.url!, 'http://x').searchParams.get('dns')!.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    res.writeHead(200, { 'content-type': 'application/dns-message' }).end(answer(q));
  });
  dohUrl = `http://127.0.0.1:${await listen(doh)}/dns-query`;
  servers.push(doh);
  const udp = dgram.createSocket('udp4');
  udp.on('message', (m, r) => udp.send(answer(m), r.port, r.address));
  await new Promise<void>((r) => udp.bind(0, '127.0.0.1', () => r()));
  udpPort = udp.address().port;
  servers.push(udp);
  const tcp = net.createServer((s) => s.end());
  tcpPort = await listen(tcp); servers.push(tcp);
  const big = Buffer.alloc(4 * 1024 * 1024, 1);
  const hs = http.createServer((req, res) => {
    if (req.method === 'POST') { let n = 0; req.on('data', (c) => (n += c.length)); req.on('end', () => res.end(String(n))); return; }
    res.writeHead(200, { 'content-length': String(big.length) }).end(big);
  });
  httpPort = await listen(hs); servers.push(hs);
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((r) => wss.once('listening', () => r()));
  wss.on('connection', (c) => c.on('message', (m, bin) => c.send(m, { binary: bin })));
  wsPort = (wss.address() as net.AddressInfo).port;
  servers.push(wss);
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  } catch { /* no openssl: the TLS test is skipped */ }
  if (existsSync(join(dir, 'cert.pem'))) {
    caPem = readFileSync(join(dir, 'cert.pem'));
    const tlsServer = https.createServer({ key: readFileSync(join(dir, 'key.pem')), cert: caPem }, (_q, r) => r.end('ok'));
    tlsPort = await listen(tlsServer); servers.push(tlsServer);
  }
});
afterAll(() => { for (const s of servers) s.close(); rmSync(dir, { recursive: true, force: true }); });

describe('DNS', () => {
  it('writes queries and reads answers, with compression pointers', () => {
    const q = dnsQuery('www.example.com.', 28);
    expect(q.subarray(12).toString('latin1')).toBe('\x03www\x07example\x03com\x00\x00\x1c\x00\x01');
    expect(parseDnsResponse(answer(dnsQuery('www.example.com')))).toEqual({ rcode: 0, answers: ['CNAME www.example.com', '127.0.0.7'] });
    expect(parseDnsResponse(answer(dnsQuery('missing.example.com'))).rcode).toBe(3);
    expect(() => dnsQuery(`${'a'.repeat(64)}.com`)).toThrow();
    expect(() => parseDnsResponse(Buffer.alloc(3))).toThrow();
  });

  it('times DoH (first query apart) and a UDP DNS server', async () => {
    const [doh, udp] = await measureDns({ name: 'www.example.com', resolvers: [dohUrl, `udp:127.0.0.1:${udpPort}`], repeats: 5 });
    expect(doh.first).toBeGreaterThan(0);
    expect(doh.stats.samples).toHaveLength(5);
    expect(doh.answers).toContain('127.0.0.7');
    expect(doh.label).toBe(`DoH 127.0.0.1:${dohUrl.split(':')[2].split('/')[0]}`);
    expect(udp.answers).toEqual(['127.0.0.7']);
    expect(udp.stats.failed).toBe(0);
    expect(resolverLabel('system')).toMatch(/System resolver/);
  });

  it('reports NXDOMAIN as a failure; times the system resolver', async () => {
    const [r] = await measureDns({ name: 'missing.example.com', resolvers: [dohUrl], repeats: 2 });
    expect(r.stats.failed).toBe(2);
    expect(r.error).toBe('NXDOMAIN');
    // The system resolver, with a name that resolves without a network.
    const [l] = await measureDns({ name: 'localhost', resolvers: ['system'], repeats: 2 });
    expect(l.stats.failed).toBe(0);
    expect(l.answers.length).toBeGreaterThan(0);
  });
});

describe('TCP', () => {
  it('measures connect time, and counts refused connections as loss', async () => {
    const ok = await measureTcp('127.0.0.1', tcpPort, 5, { gapMs: 1 });
    expect(ok.stats.samples).toHaveLength(5);
    expect(ok.stats.lossPct).toBe(0);
    expect(ok.address).toBe('127.0.0.1');
    const closed = await measureTcp('127.0.0.1', 1, 2, { gapMs: 1, timeoutMs: 1000 });
    expect(closed.stats.lossPct).toBe(100);
    expect(closed.error).toBeTruthy();
  });
});

describe('TLS', () => {
  it('measures the handshake and reads the certificate, cipher and ALPN', async () => {
    if (!tlsPort) return;
    const r = await measureTls('127.0.0.1', tlsPort, 2, { servername: 'localhost' });
    expect(r.error).toBeUndefined();
    expect(r.protocol).toMatch(/TLSv1\.[23]/);
    expect(r.cipher).toBeTruthy();
    expect(r.alpn).toBe('http/1.1');
    expect(r.chain[0]).toMatchObject({ subject: 'CN=localhost', keyType: 'EC P-256' });
    expect(r.chain[0].daysLeft).toBeGreaterThanOrEqual(1);
    expect(r.chain[0].san).toContain('DNS:localhost');
    expect(r.authorized).toBe(false); // self-signed
    expect(r.handshake.samples).toHaveLength(2);
    const trusted = await measureTls('127.0.0.1', tlsPort, 1, { servername: 'localhost', ca: caPem });
    expect(trusted.authorized).toBe(true);
  });
});

describe('WebSocket', () => {
  it('frames and parses', () => {
    const f = Buffer.concat([wsFrame(1, Buffer.from('hi')), wsFrame(9, Buffer.alloc(200, 7))]);
    // Client frames are masked: unmask by parsing as a server would.
    const { frames, rest } = wsParse(f);
    expect(frames.map((x) => [x.opcode, x.payload.length])).toEqual([[1, 2], [9, 200]]);
    expect(frames[0].payload.toString()).toBe('hi');
    expect(rest.length).toBe(0);
    expect(wsParse(f.subarray(0, 3)).frames).toHaveLength(0);
  });

  it('times the upgrade and round trips by ping and by echo', async () => {
    const ping = await measureWs(`ws://127.0.0.1:${wsPort}/`, { repeats: 5, mode: 'ping' });
    expect(ping.error).toBeUndefined();
    expect(ping.rtt.samples).toHaveLength(5);
    expect(ping.connect.upgrade).toBeGreaterThan(0);
    const echo = await measureWs(`ws://127.0.0.1:${wsPort}/`, { repeats: 3, mode: 'echo', message: 'hello' });
    expect(echo.rtt.failed).toBe(0);
    await expect(measureWs('http://127.0.0.1/', { repeats: 1, mode: 'ping' })).rejects.toThrow(/ws:\/\//);
  });
});

describe('throughput', () => {
  it('downloads and uploads with parallel streams', async () => {
    const d = await measureThroughput(`http://127.0.0.1:${httpPort}/`, { direction: 'download', streams: 2 });
    expect(d.bytes).toBe(8 * 1024 * 1024);
    expect(d.status).toBe(200);
    expect(d.mbps).toBeGreaterThan(0);
    expect(d.ttfbMs).toBeGreaterThan(0);
    const u = await measureThroughput(`http://127.0.0.1:${httpPort}/`, { direction: 'upload', uploadBytes: 1_000_000 });
    expect(u.bytes).toBe(1_000_000);
    expect(u.error).toBeUndefined();
  });
});

it('summarises samples with loss', () => {
  const s = fullStats([1, 2, 3, null]);
  expect(s).toMatchObject({ failed: 1, lossPct: 25 });
  expect(s.samples).toEqual([1, 2, 3]);
});
