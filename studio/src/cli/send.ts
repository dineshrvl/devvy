/**
 * Sending requests from the command-line runner, with Node's own HTTP client. What happens around
 * the send (AWS signing, the Digest challenge round) is the app's code (rest-send-core.ts); this file
 * only moves bytes: redirects, TLS verification, the time limit and compressed bodies.
 */
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import type { Built, ResponseData } from '@/api/rest-model';
import { sendPrepared } from '@/api/rest-send-core';
import type { SendFn } from '@/apitools/engine-core';
import type { SendOptions } from '@/api/rest-send';

export interface NodeSendDefaults {
  /** Skip TLS certificate checks for every request (--insecure). */
  insecure?: boolean;
  /** Seconds; overrides each request's own time limit (--timeout). */
  timeout?: number;
  userAgent?: string;
}

const MAX_REDIRECTS = 10;

async function bodyOf(b: Built): Promise<{ bytes: Uint8Array | null; contentType?: string }> {
  if (b.multipart) {
    const fd = new FormData();
    for (const p of b.multipart) { if (p.file) fd.append(p.name, p.file, p.filename); else fd.append(p.name, p.value ?? ''); }
    const r = new Response(fd);
    return { bytes: new Uint8Array(await r.arrayBuffer()), contentType: r.headers.get('content-type') ?? undefined };
  }
  if (b.bytes) return { bytes: new Uint8Array(await b.bytes.arrayBuffer()) };
  if (b.body !== undefined && b.body !== null) return { bytes: new TextEncoder().encode(b.body) };
  return { bytes: null };
}

function decode(buf: Buffer, encoding: string | undefined): Buffer {
  const e = (encoding ?? '').trim().toLowerCase();
  try {
    if (e === 'gzip' || e === 'x-gzip') return zlib.gunzipSync(buf);
    if (e === 'deflate') return zlib.inflateSync(buf);
    if (e === 'br') return zlib.brotliDecompressSync(buf);
  } catch { /* keep the bytes as they came */ }
  return buf;
}

function once(url: URL, method: string, headers: [string, string][], body: Uint8Array | null, o: { verifyTls: boolean; timeoutMs: number; signal?: AbortSignal }): Promise<{ status: number; statusText: string; headers: [string, string][]; body: Buffer; httpVersion: string; remote: string }> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const outHeaders: Record<string, string | string[]> = {};
    for (const [k, v] of headers) { const prev = outHeaders[k]; outHeaders[k] = prev === undefined ? v : Array.isArray(prev) ? [...prev, v] : [prev, v]; }
    if (body && !headers.some(([k]) => k.toLowerCase() === 'content-length')) outHeaders['Content-Length'] = String(body.length);
    const req = lib.request(url, { method, headers: outHeaders, rejectUnauthorized: o.verifyTls, signal: o.signal });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error(`No response within ${Math.round(o.timeoutMs / 1000)} seconds.`), { name: 'TimeoutError' })), o.timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    req.on('response', (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('error', (e) => { clearTimeout(timer); reject(e); });
      res.on('end', () => {
        clearTimeout(timer);
        const list: [string, string][] = [];
        for (let i = 0; i < res.rawHeaders.length; i += 2) list.push([res.rawHeaders[i].toLowerCase(), res.rawHeaders[i + 1]]);
        resolve({ status: res.statusCode ?? 0, statusText: res.statusMessage ?? '', headers: list, body: decode(Buffer.concat(chunks), res.headers['content-encoding'] as string | undefined), httpVersion: res.httpVersion, remote: `${res.socket?.remoteAddress ?? ''}` });
      });
    });
    if (body) req.write(body);
    req.end();
  });
}

/** Send a request as built (no signing or digest left), following redirects when asked. */
export async function nodeRawSend(b: Built, o: SendOptions & { userAgent?: string }): Promise<ResponseData> {
  const t0 = performance.now();
  const { bytes, contentType } = await bodyOf(b);
  let headers: [string, string][] = [...b.headers];
  if (contentType) headers = [...headers.filter(([k]) => k.toLowerCase() !== 'content-type'), ['Content-Type', contentType]];
  if (!headers.some(([k]) => k.toLowerCase() === 'user-agent')) headers.push(['User-Agent', o.userAgent ?? 'devvy-cli']);
  if (!headers.some(([k]) => k.toLowerCase() === 'accept-encoding')) headers.push(['Accept-Encoding', 'gzip, deflate, br']);
  let url = new URL(b.url); let method = b.method; let payload = bytes;
  const redirects: string[] = [];
  const timeoutMs = Math.max(1, o.timeout) * 1000;
  for (let hop = 0; ; hop++) {
    let r;
    try { r = await once(url, method, headers, payload, { verifyTls: o.verifyTls, timeoutMs, signal: o.signal }); }
    catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (err.name === 'AbortError') throw e;
      if (err.name === 'TimeoutError') throw new Error(err.message);
      const tls = /certificate|self[- ]signed|unable to verify/i.test(err.message) ? ' Use --insecure to skip certificate checks (test servers only).' : '';
      throw new Error(`Could not reach ${url.host}: ${err.code ? `${err.code} ` : ''}${err.message}.${tls}`.replace('..', '.'));
    }
    const location = r.headers.find(([k]) => k === 'location')?.[1];
    if (o.follow && location && [301, 302, 303, 307, 308].includes(r.status) && hop < MAX_REDIRECTS) {
      const next = new URL(location, url);
      redirects.push(next.toString());
      if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === 'POST')) {
        if (method !== 'HEAD') method = 'GET';
        payload = null;
        headers = headers.filter(([k]) => !['content-type', 'content-length'].includes(k.toLowerCase()));
      }
      if (next.host !== url.host) headers = headers.filter(([k]) => !['authorization', 'cookie'].includes(k.toLowerCase()));
      url = next;
      continue;
    }
    const body = new Uint8Array(r.body);
    return {
      status: r.status, statusText: r.statusText, headers: r.headers, body, elapsed: performance.now() - t0, size: body.length,
      via: 'proxy', url: url.toString(), httpVersion: r.httpVersion, remote: r.remote, ...(redirects.length ? { redirects: redirects.length } : {}),
    } as ResponseData;
  }
}

/** The engine's send function for Node: the app's digest and signing steps around `nodeRawSend`. */
export function nodeSend(defaults: NodeSendDefaults = {}): SendFn {
  return (b, _engine, o) => sendPrepared(b, (x) => nodeRawSend(x, {
    ...o, verifyTls: defaults.insecure ? false : o.verifyTls, timeout: defaults.timeout ?? o.timeout, userAgent: defaults.userAgent,
  }));
}
