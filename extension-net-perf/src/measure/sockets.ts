/**
 * TCP connect latency, TLS handshake timing and certificate details, WebSocket round trips, and the
 * download/upload throughput of a given URL: measured from the extension host with Node's own sockets.
 */
import { createHash, randomBytes } from 'node:crypto';
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';
import { performance } from 'node:perf_hooks';
import * as tls from 'node:tls';
import { fullStats, sleep, type FullStats } from './stats';

/* ---------- TCP ---------- */

export interface TcpResult { host: string; port: number; address: string; stats: FullStats; error?: string }

export function tcpConnectOnce(host: string, port: number, timeoutMs: number): Promise<{ ms: number; address: string }> {
  return new Promise((resolve, reject) => {
    let t0 = performance.now();
    const s = net.connect({ host, port });
    s.setTimeout(timeoutMs);
    // Time from the end of the DNS lookup to the connection: the TCP handshake only.
    s.once('lookup', () => { t0 = performance.now(); });
    s.once('connect', () => { const ms = performance.now() - t0; const address = s.remoteAddress ?? ''; s.destroy(); resolve({ ms, address }); });
    s.once('timeout', () => { s.destroy(); reject(new Error(`No answer within ${timeoutMs} ms`)); });
    s.once('error', (e) => { s.destroy(); reject(e); });
  });
}

export async function measureTcp(host: string, port: number, repeats: number, o: { timeoutMs?: number; gapMs?: number } = {}, signal?: AbortSignal, onProgress?: (d: number, t: number) => void): Promise<TcpResult> {
  const samples: (number | null)[] = [];
  let address = '', error: string | undefined;
  for (let i = 0; i < repeats && !signal?.aborted; i++) {
    try { const r = await tcpConnectOnce(host, port, o.timeoutMs ?? 3000); samples.push(r.ms); address = r.address; } catch (e) { samples.push(null); error = (e as Error).message; }
    onProgress?.(i + 1, repeats);
    await sleep(o.gapMs ?? 100, signal);
  }
  return { host, port, address, stats: fullStats(samples), error: samples.some((s) => s === null) ? error : undefined };
}

/* ---------- TLS ---------- */

export interface CertInfo { subject: string; issuer: string; validFrom: string; validTo: string; daysLeft: number; san: string; serial: string; fingerprint256: string; keyType: string; bits?: number }
export interface TlsResult {
  host: string; port: number; address: string; protocol: string; cipher: string; cipherStandard: string; alpn: string; ephemeral: string;
  authorized: boolean; authError?: string; chain: CertInfo[]; tcp: FullStats; handshake: FullStats; resumed: FullStats; resumedCount: number; error?: string;
}

function certInfo(c: tls.DetailedPeerCertificate): CertInfo {
  const name = (o: Record<string, unknown> | undefined) => Object.entries(o ?? {}).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('+') : v}`).join(', ');
  const to = new Date(c.valid_to);
  const pk = c as unknown as { asn1Curve?: string; nistCurve?: string; bits?: number; pubkey?: Buffer; modulus?: string };
  return {
    subject: name(c.subject as unknown as Record<string, unknown>), issuer: name(c.issuer as unknown as Record<string, unknown>), validFrom: c.valid_from, validTo: c.valid_to,
    daysLeft: Math.floor((to.getTime() - Date.now()) / 86_400_000), san: c.subjectaltname ?? '', serial: c.serialNumber, fingerprint256: c.fingerprint256,
    keyType: pk.modulus ? 'RSA' : pk.asn1Curve || pk.nistCurve ? `EC ${pk.nistCurve ?? pk.asn1Curve}` : 'unknown', bits: pk.bits,
  };
}

function tlsOnce(host: string, port: number, o: { servername?: string; timeoutMs: number; session?: Buffer; alpn?: string[]; rejectUnauthorized?: boolean; ca?: string | Buffer }): Promise<{ tcp: number; handshake: number; sock: tls.TLSSocket; session?: Buffer }> {
  return new Promise((resolve, reject) => {
    let t0 = performance.now(), tcp = 0;
    const servername = o.servername ?? (net.isIP(host) ? undefined : host);
    const sock = tls.connect({ host, port, servername, session: o.session, ALPNProtocols: o.alpn ?? ['h2', 'http/1.1'], rejectUnauthorized: o.rejectUnauthorized ?? false, ca: o.ca });
    let session: Buffer | undefined;
    sock.on('session', (s: Buffer) => { session = s; });
    sock.setTimeout(o.timeoutMs);
    sock.once('lookup', () => { t0 = performance.now(); });
    sock.once('connect', () => { tcp = performance.now() - t0; });
    sock.once('secureConnect', () => {
      const handshake = performance.now() - t0 - tcp;
      // TLS 1.3 sends the session ticket just after the handshake: wait a moment for it.
      setTimeout(() => resolve({ tcp, handshake, sock, session: session ?? sock.getSession() }), 30);
    });
    sock.once('timeout', () => { sock.destroy(); reject(new Error(`No answer within ${o.timeoutMs} ms`)); });
    sock.once('error', (e) => { sock.destroy(); reject(e); });
  });
}

export async function measureTls(host: string, port: number, repeats: number, o: { servername?: string; timeoutMs?: number; ca?: string | Buffer } = {}, signal?: AbortSignal, onProgress?: (d: number, t: number) => void): Promise<TlsResult> {
  const timeoutMs = o.timeoutMs ?? 5000;
  const tcp: (number | null)[] = [], hs: (number | null)[] = [], resumed: (number | null)[] = [];
  let info: Omit<TlsResult, 'tcp' | 'handshake' | 'resumed' | 'resumedCount'> | undefined;
  let error: string | undefined, session: Buffer | undefined, resumedCount = 0;
  const total = repeats * 2;
  for (let i = 0; i < repeats && !signal?.aborted; i++) {
    // A full handshake, then one resuming that session.
    try {
      const r = await tlsOnce(host, port, { servername: o.servername, timeoutMs, ca: o.ca });
      tcp.push(r.tcp); hs.push(r.handshake); session = r.session;
      if (!info) {
        const s = r.sock, c = s.getCipher(), eph = s.getEphemeralKeyInfo() as { type?: string; name?: string; size?: number } | null;
        const chain: CertInfo[] = [];
        let cert = s.getPeerCertificate(true) as tls.DetailedPeerCertificate | undefined;
        const seen = new Set<string>();
        while (cert && cert.fingerprint256 && !seen.has(cert.fingerprint256)) { seen.add(cert.fingerprint256); chain.push(certInfo(cert)); cert = cert.issuerCertificate; }
        info = {
          host, port, address: s.remoteAddress ?? '', protocol: s.getProtocol() ?? '', cipher: c?.name ?? '', cipherStandard: (c as { standardName?: string })?.standardName ?? '', alpn: String(s.alpnProtocol || 'none'),
          ephemeral: eph?.type ? `${eph.type}${eph.name ? ` ${eph.name}` : ''}${eph.size ? ` (${eph.size} bits)` : ''}` : '', authorized: false, chain,
        };
        // Is the chain trusted by Node's CA store (with the host name checked)?
        try { const v = await tlsOnce(host, port, { servername: o.servername, timeoutMs, rejectUnauthorized: true, ca: o.ca }); info.authorized = true; v.sock.destroy(); } catch (e) { info.authError = (e as Error).message; }
      }
      r.sock.destroy();
    } catch (e) { tcp.push(null); hs.push(null); error = (e as Error).message; }
    onProgress?.(i * 2 + 1, total);
    if (session) {
      try { const r = await tlsOnce(host, port, { servername: o.servername, timeoutMs, session, ca: o.ca }); if (r.sock.isSessionReused()) { resumedCount++; resumed.push(r.handshake); } r.sock.destroy(); } catch { /* resumption is optional */ }
    }
    onProgress?.(i * 2 + 2, total);
    await sleep(100, signal);
  }
  const base = info ?? { host, port, address: '', protocol: '', cipher: '', cipherStandard: '', alpn: '', ephemeral: '', authorized: false, chain: [] };
  return { ...base, tcp: fullStats(tcp), handshake: fullStats(hs), resumed: fullStats(resumed), resumedCount, error: hs.every((x) => x === null) ? error : undefined };
}

/* ---------- WebSocket ---------- */

export interface WsResult { url: string; mode: 'ping' | 'echo'; connect: { tcp: number; tls: number; upgrade: number; total: number }; rtt: FullStats; protocol: string; error?: string }

/** One client frame (masked, FIN set). */
export function wsFrame(opcode: number, payload: Buffer): Buffer {
  const mask = randomBytes(4);
  const len = payload.length;
  const head = len < 126 ? Buffer.from([0x80 | opcode, 0x80 | len]) : len < 65536 ? Buffer.from([0x80 | opcode, 0x80 | 126, len >> 8, len & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | opcode; b[1] = 0x80 | 127; b.writeBigUInt64BE(BigInt(len), 2); return b; })();
  const body = Buffer.from(payload);
  for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
  return Buffer.concat([head, mask, body]);
}

/** Server frames out of a buffer: complete frames and the rest. */
export function wsParse(buf: Buffer): { frames: { opcode: number; payload: Buffer }[]; rest: Buffer } {
  const frames: { opcode: number; payload: Buffer }[] = [];
  let i = 0;
  while (i + 2 <= buf.length) {
    const opcode = buf[i] & 15, masked = buf[i + 1] & 0x80;
    let len = buf[i + 1] & 127, p = i + 2;
    if (len === 126) { if (p + 2 > buf.length) break; len = buf.readUInt16BE(p); p += 2; }
    else if (len === 127) { if (p + 8 > buf.length) break; len = Number(buf.readBigUInt64BE(p)); p += 8; }
    const maskKey = masked ? buf.subarray(p, p + 4) : null;
    if (masked) p += 4;
    if (p + len > buf.length) break;
    const payload = Buffer.from(buf.subarray(p, p + len));
    if (maskKey) for (let k = 0; k < payload.length; k++) payload[k] ^= maskKey[k & 3];
    frames.push({ opcode, payload });
    i = p + len;
  }
  return { frames, rest: buf.subarray(i) };
}

export async function measureWs(url: string, o: { repeats: number; mode: 'ping' | 'echo'; message?: string; timeoutMs?: number; gapMs?: number; headers?: Record<string, string>; ca?: string | Buffer }, signal?: AbortSignal, onProgress?: (d: number, t: number) => void): Promise<WsResult> {
  const u = new URL(url);
  if (u.protocol !== 'ws:' && u.protocol !== 'wss:') throw new Error('A WebSocket address starts with ws:// or wss://.');
  const secure = u.protocol === 'wss:';
  const port = Number(u.port) || (secure ? 443 : 80);
  const timeoutMs = o.timeoutMs ?? 5000;
  let t0 = performance.now(), tTcp = 0, tTls = 0;
  const sock: net.Socket = secure ? tls.connect({ host: u.hostname, port, servername: net.isIP(u.hostname) ? undefined : u.hostname, ALPNProtocols: ['http/1.1'], ca: o.ca }) : net.connect({ host: u.hostname, port });
  sock.setTimeout(timeoutMs);
  let buf: Buffer = Buffer.alloc(0);
  const waiters: ((f: { opcode: number; payload: Buffer } | Error) => void)[] = [];
  let upgraded = false, headerResolve: ((h: string) => void) | null = null, failure: Error | null = null;
  const fail = (e: Error) => { failure = e; for (const w of waiters.splice(0)) w(e); headerResolve?.(''); };
  sock.once('lookup', () => { t0 = performance.now(); });
  sock.once('connect', () => { tTcp = performance.now() - t0; });
  sock.once('secureConnect', () => { tTls = performance.now() - t0 - tTcp; });
  sock.on('timeout', () => { fail(new Error(`No answer within ${timeoutMs} ms`)); sock.destroy(); });
  sock.on('error', fail);
  sock.on('close', () => fail(new Error('The connection closed.')));
  const key = randomBytes(16).toString('base64');
  const headerDone = new Promise<string>((r) => { headerResolve = r; });
  sock.on('data', (d: Buffer) => {
    buf = Buffer.concat([buf, d]);
    if (!upgraded) {
      const end = buf.indexOf('\r\n\r\n');
      if (end < 0) return;
      const head = buf.subarray(0, end).toString('latin1');
      buf = buf.subarray(end + 4);
      upgraded = true;
      headerResolve?.(head);
    }
    const { frames, rest } = wsParse(buf);
    buf = rest;
    for (const f of frames) {
      if (f.opcode === 9) { sock.write(wsFrame(10, f.payload)); continue; }
      waiters.shift()?.(f);
    }
  });
  const ready = secure ? 'secureConnect' : 'connect';
  const tReq = await new Promise<number>((resolve, reject) => { sock.once(ready, () => resolve(performance.now())); sock.once('error', reject); });
  const path = `${u.pathname || '/'}${u.search}`;
  const extra = Object.entries(o.headers ?? {}).map(([k, v]) => `${k}: ${v}\r\n`).join('');
  sock.write(`GET ${path} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\nUser-Agent: devvy-perf\r\n${extra}\r\n`);
  const head = await headerDone;
  const upgradeMs = performance.now() - tReq;
  const total = performance.now() - t0;
  const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  const connect = { tcp: tTcp, tls: tTls, upgrade: upgradeMs, total };
  if (!/^HTTP\/1\.1 101/.test(head) || !head.toLowerCase().includes(accept.toLowerCase())) {
    sock.destroy();
    return { url, mode: o.mode, connect, rtt: fullStats([]), protocol: '', error: failure ? (failure as Error).message : `The server did not accept the WebSocket upgrade: ${head.split('\r\n')[0] || 'no answer'}` };
  }
  const protocol = /sec-websocket-protocol:\s*(.+)/i.exec(head)?.[1]?.trim() ?? '';
  const samples: (number | null)[] = [];
  const next = () => new Promise<{ opcode: number; payload: Buffer } | Error>((r) => { if (failure) r(failure); else waiters.push(r); });
  for (let i = 0; i < o.repeats && !signal?.aborted && !failure; i++) {
    const payload = Buffer.from(o.mode === 'ping' ? `devvy-${i}` : (o.message ?? 'devvy-perf {i}').replace('{i}', String(i)), 'utf8');
    const t = performance.now();
    sock.write(wsFrame(o.mode === 'ping' ? 9 : 1, payload));
    const timer = new Promise<Error>((r) => setTimeout(() => r(new Error('timeout')), timeoutMs));
    let got: { opcode: number; payload: Buffer } | Error;
    // Skip frames that are not the answer (other messages pushed by the server).
    for (;;) {
      got = await Promise.race([next(), timer]);
      if (got instanceof Error) break;
      if (o.mode === 'ping' ? got.opcode === 10 : got.opcode === 1 || got.opcode === 2) break;
    }
    samples.push(got instanceof Error ? null : performance.now() - t);
    onProgress?.(i + 1, o.repeats);
    await sleep(o.gapMs ?? 50, signal);
  }
  try { sock.write(wsFrame(8, Buffer.from([3, 232]))); } catch { /* closing */ }
  sock.destroy();
  return { url, mode: o.mode, connect, rtt: fullStats(samples), protocol, error: samples.every((s) => s === null) && samples.length ? 'No answers (does the server answer pings / echo messages?)' : undefined };
}

/* ---------- throughput of a URL ---------- */

export interface ThroughputResult { url: string; direction: 'download' | 'upload'; bytes: number; seconds: number; mbps: number; ttfbMs: number; streams: number; status: number; series: [number, number][]; error?: string }

/** Download a URL (or POST `uploadBytes` of random data to it) with N parallel requests, and measure the rate. */
export async function measureThroughput(url: string, o: { direction: 'download' | 'upload'; streams?: number; uploadBytes?: number; timeoutMs?: number; maxSeconds?: number }, signal?: AbortSignal, onProgress?: (bytes: number, seconds: number) => void): Promise<ThroughputResult> {
  const u = new URL(url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http:// and https:// URLs.');
  const lib = u.protocol === 'https:' ? https : http;
  const streams = Math.max(1, Math.min(16, o.streams ?? 1));
  const t0 = performance.now();
  let bytes = 0, ttfb = NaN, status = 0, lastTick = 0;
  const series: [number, number][] = [];
  const tick = () => { const now = performance.now(); if (now - lastTick > 250) { lastTick = now; series.push([(now - t0) / 1000, bytes]); onProgress?.(bytes, (now - t0) / 1000); } };
  const ac = new AbortController();
  signal?.addEventListener('abort', () => ac.abort(), { once: true });
  const cap = setTimeout(() => ac.abort(), (o.maxSeconds ?? 30) * 1000);
  const block = randomBytes(64 * 1024);
  const one = () => new Promise<void>((resolve, reject) => {
    const size = o.direction === 'upload' ? Math.max(1, o.uploadBytes ?? 10_000_000) : 0;
    const req = lib.request(u, { method: o.direction === 'upload' ? 'POST' : 'GET', signal: ac.signal, agent: false, timeout: o.timeoutMs ?? 30_000, headers: { 'user-agent': 'devvy-perf', 'cache-control': 'no-store', ...(o.direction === 'upload' ? { 'content-type': 'application/octet-stream', 'content-length': String(size) } : {}) } }, (res) => {
      status = res.statusCode ?? 0;
      if (isNaN(ttfb)) ttfb = performance.now() - t0;
      res.on('data', (c: Buffer) => { if (o.direction === 'download') { bytes += c.length; tick(); } });
      res.on('end', resolve);
      res.on('error', reject);
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    if (o.direction === 'upload') {
      let left = size;
      const pump = () => {
        while (left > 0) {
          const n = Math.min(left, block.length);
          left -= n;
          const more = req.write(n === block.length ? block : block.subarray(0, n), () => { bytes += n; tick(); });
          if (!more) { req.once('drain', pump); return; }
        }
        req.end();
      };
      pump();
    } else req.end();
  });
  let error: string | undefined;
  try { await Promise.all(Array.from({ length: streams }, one)); } catch (e) { if (!ac.signal.aborted) error = (e as Error).message; } finally { clearTimeout(cap); }
  const seconds = (performance.now() - t0) / 1000;
  series.push([seconds, bytes]);
  return { url, direction: o.direction, bytes, seconds, mbps: (bytes * 8) / 1e6 / Math.max(1e-6, seconds), ttfbMs: ttfb, streams, status, series, error };
}
