/**
 * gRPC Tester: native gRPC through the Devvy backend (all four call kinds, reflection, TLS,
 * metadata, deadline), and gRPC-Web / Connect responses read as they arrive.
 * The backend side is backend/studio/http_grpc.py. Tested in src/tools/devvy/grpc-native.test.ts.
 */
import { backendBase } from '@/lib/http';
import { GRPC_CODES, decodeMessage, readConnect, readGrpcWeb, type GrpcResult, type ProtoField, type ProtoFile, type ProtoMethod } from './proto';

/** Read per call: the engine can move after the screen loaded (lib/http.js backendBase). */
export const grpcBase = () => `${backendBase()}/api/studio/http/grpc`;
/** Shown wherever a new route answers 404 or 405: the backend process is older than the route. */
export const RESTART_HINT = 'Restart the Devvy backend to load this feature.';

/** The backend answered 404 or 405 for a new route: it was started before the route existed. */
export class NeedsRestart extends Error { constructor() { super(RESTART_HINT); this.name = 'NeedsRestart'; } }
/** The backend could not be reached at all. */
export class BackendDown extends Error { constructor() { super('The Devvy backend is not running.'); this.name = 'BackendDown'; } }

/* ---------------------------------------- schema from reflection ---------------------------------------- */

export interface SchemaField { name: string; json_name?: string; number: number; type: string; repeated?: boolean; optional?: boolean; oneof?: string; packed?: boolean; map?: { key: string; value: string } }
export interface ReflectedSchema {
  services: { name: string; full_name: string; file?: string; methods: { name: string; input: string; output: string; client_streaming: boolean; server_streaming: boolean }[] }[];
  messages: { name: string; full_name: string; fields: SchemaField[] }[];
  enums: { name: string; full_name: string; values: { name: string; number: number }[] }[];
  descriptor_set: string;
  listed?: string[]; warnings?: string[]; reflection_version?: string; files?: string[];
  /** Added by the screen: where and when it was loaded. */
  target?: string; loadedAt?: number;
}

/** The services and types the backend read through reflection, in the shape the .proto reader produces. */
export function schemaToProtoFile(schema: ReflectedSchema): ProtoFile {
  const file: ProtoFile = { syntax: 'proto3', package: '', imports: [], services: [], messages: new Map(), enums: new Map() };
  for (const m of schema.messages ?? []) {
    file.messages.set(m.full_name, {
      name: m.name, fullName: m.full_name,
      fields: (m.fields ?? []).map((f): ProtoField => ({
        name: f.name, jsonName: f.json_name ?? f.name, number: f.number, type: f.map ? 'map' : f.type, repeated: !!f.repeated || !!f.map,
        // "optional" here means the field tracks presence, which is what the encoder needs to know.
        optional: !!f.optional, map: f.map, oneof: f.oneof, packed: f.packed,
      })),
    });
  }
  for (const e of schema.enums ?? []) file.enums.set(e.full_name, { name: e.name, fullName: e.full_name, values: e.values ?? [] });
  for (const s of schema.services ?? []) {
    file.services.push({ name: s.name, fullName: s.full_name, methods: (s.methods ?? []).map((m) => ({ name: m.name, input: m.input, output: m.output, clientStreaming: !!m.client_streaming, serverStreaming: !!m.server_streaming })) });
  }
  return file;
}

export type CallKind = 'unary' | 'server_streaming' | 'client_streaming' | 'bidi_streaming';
export const kindOf = (m: Pick<ProtoMethod, 'clientStreaming' | 'serverStreaming'>): CallKind =>
  (m.clientStreaming ? (m.serverStreaming ? 'bidi_streaming' : 'client_streaming') : m.serverStreaming ? 'server_streaming' : 'unary');
export const KIND_LABEL: Record<CallKind, string> = { unary: 'Unary', server_streaming: 'Server stream', client_streaming: 'Client stream', bidi_streaming: 'Bidirectional stream' };

/* ---------------------------------------- what is sent ---------------------------------------- */

/**
 * The request messages in the Message editor. A method that takes one request needs a JSON object.
 * A method that takes a stream accepts a JSON array (each element is one message, sent in order)
 * or a single object (a stream of one).
 */
export function requestMessages(text: string, clientStreaming: boolean): Record<string, unknown>[] {
  const src = (text ?? '').trim();
  let value: unknown;
  try { value = src ? JSON.parse(src) : clientStreaming ? [] : {}; } catch (e) { throw new Error(`The request message is not valid JSON: ${(e as Error).message}`); }
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!clientStreaming) {
    if (Array.isArray(value)) throw new Error('This method takes one request message. Write a JSON object, not an array.');
    if (!isObject(value)) throw new Error('The request message must be a JSON object, for example {"name": "Ada"}.');
    return [value];
  }
  if (isObject(value)) return [value];
  if (!Array.isArray(value)) throw new Error('For a stream of requests, write a JSON array of message objects, for example [{"name": "a"}, {"name": "b"}].');
  value.forEach((v, i) => { if (!isObject(v)) throw new Error(`Message ${i + 1} of the array is not a JSON object.`); });
  return value as Record<string, unknown>[];
}

const B64 = /^[A-Za-z0-9+/_-]*={0,2}$/;
/** A plain reason the metadata cannot be sent, or '' when it can. */
export function metadataProblem(pairs: [string, string][], native: boolean): string {
  for (const [k, v] of pairs) {
    if (!/^[0-9a-z_.-]+$/.test(k)) return `"${k}" is not a valid metadata key. Keys use lowercase letters, digits, "-", "_" and ".".`;
    if (native && k.startsWith('grpc-')) return `"${k}" cannot be sent with native gRPC: keys starting with grpc- are reserved. Set the deadline in the Settings tab.`;
    if (k.endsWith('-bin') && !B64.test(v.replace(/\s+/g, ''))) return `The value of "${k}" is not base64. Keys ending in -bin carry bytes, written as base64.`;
    // eslint-disable-next-line no-control-regex
    if (native && !k.endsWith('-bin') && /[^\x20-\x7e]/.test(v)) return `The value of "${k}" has characters outside printable ASCII. Use a key ending in -bin with a base64 value for other bytes.`;
  }
  return '';
}

export interface TlsSettings { enabled: boolean; caCert?: string; clientCert?: string; clientKey?: string; serverName?: string }
export const tlsPayload = (t: TlsSettings) => (t.enabled
  ? { enabled: true, ca_cert: t.caCert?.trim() || null, client_cert: t.clientCert?.trim() || null, client_key: t.clientKey?.trim() || null, server_name: t.serverName?.trim() || null }
  : { enabled: false });
/** A reason the TLS settings cannot be used, or ''. */
export function tlsProblem(t: TlsSettings): string {
  if (!t.enabled) return '';
  const pem = (s: string | undefined) => !s?.trim() || s.includes('-----BEGIN');
  if (!pem(t.caCert)) return 'The CA certificate is not PEM text. It starts with -----BEGIN CERTIFICATE-----.';
  if (!pem(t.clientCert)) return 'The client certificate is not PEM text. It starts with -----BEGIN CERTIFICATE-----.';
  if (!pem(t.clientKey)) return 'The client key is not PEM text. It starts with a line such as -----BEGIN PRIVATE KEY-----.';
  if (!!t.clientCert?.trim() !== !!t.clientKey?.trim()) return 'A client certificate and its private key must be given together.';
  return '';
}

/* ---------------------------------------- the response, as it builds up ---------------------------------------- */

export interface TimelineItem { dir: 'in' | 'out'; index: number; atMs?: number; data?: unknown; error?: string; pending?: boolean }
export interface LiveResult {
  live: boolean;
  code?: number; codeName?: string; message: string;
  /** Replies, in order. */
  messages: unknown[];
  /** Replies and (for request streams) sent messages, in the order they happened. */
  items: TimelineItem[];
  headers: [string, string][]; trailers: [string, string][];
  /** Request messages handed to the backend, in order; `sent` of them have been written to the server. */
  outbox: unknown[]; sent: number;
  halfClosed: boolean; interactive: boolean;
  kind?: CallKind; elapsed?: number; via?: 'backend' | 'browser'; transport?: string; url?: string; httpStatus?: number;
  /** Set when the call used the older unary-only route because the backend has not been restarted. */
  legacy?: boolean;
  /** Set when messages could only be shown once the stream ended, with the reason. */
  buffered?: string;
  /** The error details the server sent (google.rpc.Status in grpc-status-details-bin), as protobuf JSON. */
  details?: Record<string, unknown>[];
}
export const emptyLive = (patch: Partial<LiveResult> = {}): LiveResult =>
  ({ live: true, message: '', messages: [], items: [], headers: [], trailers: [], outbox: [], sent: 0, halfClosed: false, interactive: false, ...patch });

const pairs = (v: unknown): [string, string][] => (Array.isArray(v) ? v.filter((p) => Array.isArray(p) && p.length === 2).map((p) => [String(p[0]), String(p[1])]) : []);

/** Apply one event of the backend's NDJSON stream (POST /grpc/call) to the result. */
export function applyEvent(r: LiveResult, e: any): LiveResult {
  switch (e?.type) {
    case 'start': r.kind = e.kind; r.interactive = !!e.interactive; break;
    case 'headers': r.headers = pairs(e.metadata); break;
    case 'sent': {
      r.sent = Math.max(r.sent, Number(e.index) + 1);
      const item = r.items.find((x) => x.dir === 'out' && x.index === e.index);
      if (item) { item.pending = false; item.atMs = e.at_ms; } else r.items.push({ dir: 'out', index: e.index, atMs: e.at_ms, data: r.outbox[e.index] });
      break;
    }
    case 'half_closed': r.halfClosed = true; break;
    case 'message':
      if (e.decode_error) r.items.push({ dir: 'in', index: e.index, atMs: e.at_ms, error: e.decode_error });
      else { r.messages.push(e.data); r.items.push({ dir: 'in', index: e.index, atMs: e.at_ms, data: e.data }); }
      break;
    case 'end':
      r.live = false; r.code = Number(e.code); r.codeName = e.code_name ?? GRPC_CODES[r.code] ?? `CODE_${r.code}`; r.message = e.message ?? '';
      r.trailers = pairs(e.trailers); r.elapsed = e.elapsed_ms; r.halfClosed = true;
      r.details = Array.isArray(e.details) ? e.details.filter((d: unknown) => !!d && typeof d === 'object') : undefined;
      break;
    default: break;
  }
  return r;
}

/**
 * Error details as lines to read: google.rpc.BadRequest field violations, ErrorInfo, Help links and so on
 * in words; other types as their JSON.
 */
export function detailLines(details: Record<string, unknown>[] | undefined): string[] {
  const out: string[] = [];
  for (const d of details ?? []) {
    const type = String(d['@type'] ?? '').split('/').pop() ?? '';
    const { '@type': _t, ...rest } = d as Record<string, any>;
    const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
    if (type === 'google.rpc.BadRequest') for (const v of list(rest.fieldViolations)) out.push(`${v.field ?? ''}: ${v.description ?? v.reason ?? ''}`.trim());
    else if (type === 'google.rpc.PreconditionFailure' || type === 'google.rpc.QuotaFailure') for (const v of list(rest.violations)) out.push([v.type, v.subject].filter(Boolean).join(' ') + (v.description ? `: ${v.description}` : ''));
    else if (type === 'google.rpc.ErrorInfo') out.push(`Reason ${rest.reason ?? ''}${rest.domain ? ` (${rest.domain})` : ''}${rest.metadata && Object.keys(rest.metadata).length ? ` ${JSON.stringify(rest.metadata)}` : ''}`);
    else if (type === 'google.rpc.RetryInfo') out.push(`Retry after ${rest.retryDelay ?? ''}`);
    else if (type === 'google.rpc.LocalizedMessage') out.push(String(rest.message ?? ''));
    else if (type === 'google.rpc.Help') for (const l of list(rest.links)) out.push(`${l.description ?? 'Help'}: ${l.url ?? ''}`);
    else if (type === 'google.rpc.DebugInfo') out.push([rest.detail, ...list(rest.stackEntries)].filter(Boolean).join('\n'));
    else if (type === 'google.rpc.RequestInfo') out.push(`Request ${rest.requestId ?? ''}${rest.servingData ? ` (${rest.servingData})` : ''}`);
    else if (type === 'google.rpc.ResourceInfo') out.push(`${rest.resourceType ?? 'Resource'} ${rest.resourceName ?? ''}${rest.description ? `: ${rest.description}` : ''}`);
    else out.push(`${type || 'Detail'} ${JSON.stringify(rest)}`);
  }
  return out.filter((l) => l.trim());
}

/** Mark a call the user stopped: what arrived stays, the status says it was cancelled here. */
export function cancelLive(r: LiveResult, elapsed?: number): LiveResult {
  r.live = false; r.code = 1; r.codeName = 'CANCELLED'; r.message = 'Cancelled in the app.'; r.halfClosed = true;
  if (elapsed !== undefined) r.elapsed = elapsed;
  return r;
}

/* ---------------------------------------- reading streamed bodies ---------------------------------------- */

/** Splits a text stream into lines; keeps an unfinished last line until more arrives. */
export class LineSplitter {
  private rest = '';
  push(text: string): string[] {
    const parts = (this.rest + text).split('\n');
    this.rest = parts.pop() ?? '';
    return parts.map((l) => l.trim()).filter(Boolean);
  }
  end(): string[] { const l = this.rest.trim(); this.rest = ''; return l ? [l] : []; }
}

/** The JSON objects of an NDJSON response, each as soon as its line is complete. */
export async function* ndjson(res: Response): AsyncGenerator<any> {
  const lines = new LineSplitter();
  if (!res.body) { for (const l of lines.push(`${await res.text()}\n`)) yield JSON.parse(l); return; }
  const reader = res.body.getReader();
  const td = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const l of lines.push(td.decode(value, { stream: true }))) yield JSON.parse(l);
    }
    for (const l of lines.end()) yield JSON.parse(l);
  } finally { reader.releaseLock?.(); }
}

function b64bytes(s: string): Uint8Array { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
function bytesB64(b: Uint8Array): string { let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(bin); }

/**
 * Cuts a gRPC-Web or Connect response body into frames while it is still arriving. Each frame is
 * a flag byte, a 4-byte length and the payload; a chunk from the network can end anywhere.
 * `text` is for grpc-web-text, where the body is base64 (possibly several padded pieces in a row).
 */
export class FrameStream {
  private buf: Uint8Array = new Uint8Array(0);
  private b64 = '';
  constructor(private text = false) {}
  push(chunk: Uint8Array): { flag: number; payload: Uint8Array }[] {
    let bytes = chunk;
    if (this.text) {
      this.b64 += new TextDecoder().decode(chunk).replace(/\s+/g, '');
      const usable = this.b64.length - (this.b64.length % 4);
      const ready = this.b64.slice(0, usable); this.b64 = this.b64.slice(usable);
      const parts: Uint8Array[] = [];
      for (const piece of ready.match(/[^=]+={0,2}/g) ?? []) parts.push(b64bytes(piece.replace(/-/g, '+').replace(/_/g, '/')));
      bytes = concat(parts);
    }
    this.buf = concat([this.buf, bytes]);
    const out: { flag: number; payload: Uint8Array }[] = [];
    let pos = 0;
    while (pos + 5 <= this.buf.length) {
      const len = new DataView(this.buf.buffer, this.buf.byteOffset + pos + 1, 4).getUint32(0, false);
      if (pos + 5 + len > this.buf.length) break;
      out.push({ flag: this.buf[pos], payload: this.buf.slice(pos + 5, pos + 5 + len) });
      pos += 5 + len;
    }
    this.buf = this.buf.slice(pos);
    return out;
  }
}
export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/* ---------------------------------------- calls to the backend ---------------------------------------- */

async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${grpcBase()}${path}`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new BackendDown();
  }
  if (res.status === 404 || res.status === 405) throw new NeedsRestart();
  return res;
}
/** The text of a FastAPI error body. */
export function detailText(j: any, fallback: string): string {
  const d = j?.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map((x) => (x?.loc ? `${x.loc.slice(1).join('.')}: ${x.msg}` : x?.msg ?? String(x))).join('; ');
  if (d && typeof d === 'object') return d.code_name ? `${d.code_name}: ${d.message ?? ''}` : JSON.stringify(d);
  return fallback;
}
async function failed(res: Response): Promise<never> {
  const j = await res.json().catch(() => null);
  throw new Error(detailText(j, `The backend answered ${res.status} ${res.statusText}.`));
}

/** Whether the backend has the new gRPC routes: true, false (it needs a restart) or null (not reachable). */
export async function engineState(): Promise<boolean | null> {
  try {
    const res = await fetch(`${grpcBase()}/engine`, { signal: AbortSignal.timeout(2500) });
    if (res.status === 404 || res.status === 405) return false;
    return res.ok ? true : null;
  } catch { return null; }
}

export interface NativeCall {
  target: string; tls: ReturnType<typeof tlsPayload>; metadata: [string, string][];
  /** HTTP proxy: empty for automatic (environment, then the system proxy), 'direct', or http://host:port. */
  proxy?: string | null;
  service: string; method: string; messages: unknown[]; timeout: number | null; message_delay_ms?: number;
  proto_files?: { name: string; content: string }[]; descriptor_set?: string;
  interactive?: boolean; call_id?: string;
}
/** Make a native call. `onEvent` gets each event as the backend emits it; resolves when the call has ended. */
export async function nativeCall(call: NativeCall, o: { signal?: AbortSignal; onEvent: (e: any) => void }): Promise<void> {
  const res = await post('/call', call, o.signal);
  if (!res.ok) await failed(res);
  let ended = false;
  for await (const e of ndjson(res)) { o.onEvent(e); if (e?.type === 'end') ended = true; }
  if (!ended) throw new Error('The connection to the Devvy backend closed before the call finished.');
}
/** Add one request message to an open interactive stream. */
export async function nativeSend(callId: string, message: unknown): Promise<void> {
  const res = await post(`/call/${encodeURIComponent(callId)}/send`, { message });
  if (!res.ok) await failed(res);
}
/** Close the request side of an open interactive stream; the server can still reply. */
export async function nativeEnd(callId: string): Promise<void> {
  const res = await post(`/call/${encodeURIComponent(callId)}/end`, {});
  if (!res.ok && res.status !== 410) await failed(res);
}
/** Ask the server for its services through reflection. */
export async function reflect(body: { target: string; tls: ReturnType<typeof tlsPayload>; metadata: [string, string][]; timeout?: number; proxy?: string | null }, signal?: AbortSignal): Promise<ReflectedSchema> {
  const res = await post('/reflect', body, signal);
  if (!res.ok) await failed(res);
  return res.json();
}

/* ---------------------------------------- gRPC-Web and Connect, read as they arrive ---------------------------------------- */

export interface WebCallOptions {
  file: ProtoFile; transport: 'grpc-web' | 'connect'; method: ProtoMethod;
  call: { url: string; headers: [string, string][]; bytes: Uint8Array };
  via: 'backend' | 'browser'; timeoutSec: number; signal?: AbortSignal;
  /** Called for each reply as soon as its frame is complete. */
  onMessage: (message: unknown, error?: string) => void;
}
/** Reads the response of a gRPC-Web or Connect call piece by piece and reports each reply when its frame is complete. */
export class WebResponse {
  private chunks: Uint8Array[] = [];
  private frames: FrameStream | null = null;
  status = 0; headers: [string, string][] = [];
  constructor(private o: Pick<WebCallOptions, 'file' | 'transport' | 'method' | 'onMessage'>) {}
  head(status: number, headers: [string, string][]) {
    this.status = status; this.headers = headers;
    const type = headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
    // Connect frames only its streaming responses; a unary Connect reply is one JSON document.
    if (this.o.transport === 'grpc-web' ? /grpc/i.test(type) : this.o.method.serverStreaming && status === 200) this.frames = new FrameStream(/grpc-web-text/i.test(type));
  }
  push(chunk: Uint8Array) {
    this.chunks.push(chunk);
    if (!this.frames) return;
    let frames: { flag: number; payload: Uint8Array }[];
    try { frames = this.frames.push(chunk); } catch { this.frames = null; return; }  // finish() reports what is wrong with the body
    for (const f of frames) {
      if (this.o.transport === 'grpc-web') {
        if (f.flag & 0x81) continue;  // trailers, or a compressed frame (reported by finish)
        try { this.o.onMessage(decodeMessage(this.o.file, this.o.method.output, f.payload)); } catch (e) { this.o.onMessage(undefined, (e as Error).message); }
      } else {
        if (f.flag & 0x02) continue;  // the end-of-stream frame
        try { this.o.onMessage(JSON.parse(new TextDecoder().decode(f.payload) || '{}')); } catch (e) { this.o.onMessage(undefined, (e as Error).message); }
      }
    }
  }
  /** The whole response, read the same way as a response that arrived in one piece. */
  finish(): GrpcResult {
    const body = concat(this.chunks);
    return this.o.transport === 'grpc-web' ? readGrpcWeb(this.o.file, this.o.method.output, body, this.headers, this.status) : readConnect(body, this.headers, this.status, this.o.method.serverStreaming);
  }
}

export const BROWSER_BLOCKED = 'The browser could not complete this call. Either the server cannot be reached, or it does not allow requests from web pages (CORS). Start the Devvy backend to send the call without that limit.';

/**
 * Send a gRPC-Web or Connect call and read the response as it arrives: through the backend
 * (POST /grpc/web, no cross-origin limits) or with the browser's own fetch.
 * Throws NeedsRestart when the backend does not have the route yet.
 */
export async function webCall(o: WebCallOptions): Promise<GrpcResult & { httpStatus: number }> {
  const response = new WebResponse(o);
  if (o.via === 'backend') {
    const res = await post('/web', { url: o.call.url, headers: o.call.headers, body_base64: bytesB64(o.call.bytes), timeout: o.timeoutSec, verify_tls: true }, o.signal);
    if (!res.ok) await failed(res);
    let ended = false;
    for await (const e of ndjson(res)) {
      if (e.type === 'head') response.head(e.status, pairs(e.headers));
      else if (e.type === 'chunk') response.push(b64bytes(e.data));
      else if (e.type === 'error') throw new Error(e.message);
      else if (e.type === 'end') ended = true;
    }
    if (!ended) throw new Error('The connection to the Devvy backend closed before the response finished.');
  } else {
    const timer = new AbortController();
    const stop = () => timer.abort(o.signal?.reason);
    o.signal?.addEventListener('abort', stop);
    let timedOut = false;
    const t = setTimeout(() => { timedOut = true; timer.abort(); }, (o.timeoutSec + 5) * 1000);
    try {
      let res: Response;
      try { res = await fetch(o.call.url, { method: 'POST', headers: o.call.headers, body: o.call.bytes as BodyInit, signal: timer.signal, redirect: 'manual' }); }
      catch (e) { if (o.signal?.aborted) throw e; if (timedOut) throw new Error(`No answer within ${o.timeoutSec} seconds.`); throw new Error(BROWSER_BLOCKED); }
      response.head(res.status, [...res.headers.entries()]);
      if (res.body) {
        const reader = res.body.getReader();
        try {
          for (;;) { const { done, value } = await reader.read(); if (done) break; if (value) response.push(value); }
        } catch (e) { if (o.signal?.aborted) throw e; throw new Error(timedOut ? `The response did not finish within ${o.timeoutSec} seconds.` : 'The connection closed before the response finished.'); }
      } else response.push(new Uint8Array(await res.arrayBuffer()));
    } finally { clearTimeout(t); o.signal?.removeEventListener('abort', stop); }
  }
  return { ...response.finish(), httpStatus: response.status };
}
