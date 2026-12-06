/**
 * REST API Tester: WebSocket and Server-Sent Events clients.
 *
 * Two transports for each. Direct uses the browser's own WebSocket, or fetch with a stream reader
 * for an event stream. Backend relays the connection through the Devvy backend
 * (backend/studio/http_realtime.py) so request headers can be set and CORS does not apply.
 * Everything here is free of React; the screen is RestRealtime.jsx.
 */
import { BACKEND_URL as CONFIGURED_BACKEND } from '@/lib/http';
import { emptyRow, rid, type Row } from './rest-model';

const BACKEND_URL: string = CONFIGURED_BACKEND ?? '';

/* ------------------------------------------- state ------------------------------------------- */

export type RealtimeMode = 'ws' | 'sse';
export type Via = 'auto' | 'direct' | 'backend';
export type MessageKind = 'text' | 'json' | 'binary';
export interface Template { id: string; name: string; kind: MessageKind; body: string }
export interface RealtimeState {
  mode: RealtimeMode;
  url: string;
  headers: Row[];
  /** Comma-separated WebSocket subprotocols, in order of preference. */
  subprotocols: string;
  via: Via;
  autoReconnect: boolean;
  reconnectDelayMs: number;
  /** 0 means keep trying without a limit. */
  maxRetries: number;
  sseMethod: string;
  sseBody: string;
  /** Backend transport only. */
  verifyTls: boolean;
  templates: Template[];
  draft: { kind: MessageKind; body: string };
}

export const SSE_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const KINDS: MessageKind[] = ['text', 'json', 'binary'];
const clampInt = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
};

export const defaultRealtime = (): RealtimeState => ({
  mode: 'ws', url: '', headers: [emptyRow()], subprotocols: '', via: 'auto',
  autoReconnect: false, reconnectDelayMs: 1000, maxRetries: 5,
  sseMethod: 'GET', sseBody: '', verifyTls: true, templates: [], draft: { kind: 'text', body: '' },
});

/** Rebuild state from whatever was stored, dropping anything of the wrong shape. */
export function fromStored(raw: any): RealtimeState {
  const d = defaultRealtime();
  if (!raw || typeof raw !== 'object') return d;
  const str = (v: unknown, dflt: string) => (typeof v === 'string' ? v : dflt);
  const kind = (v: unknown): MessageKind => (KINDS.includes(v as MessageKind) ? (v as MessageKind) : 'text');
  const headers: Row[] = Array.isArray(raw.headers)
    ? raw.headers.filter((r: any) => r && typeof r === 'object').map((r: any) => ({ id: str(r.id, '') || rid(), key: str(r.key, ''), value: str(r.value, ''), enabled: r.enabled !== false }))
    : [];
  const last = headers[headers.length - 1];
  if (!last || last.key || last.value) headers.push(emptyRow());
  const method = str(raw.sseMethod, 'GET').toUpperCase();
  return {
    mode: raw.mode === 'sse' ? 'sse' : 'ws',
    url: str(raw.url, ''),
    headers,
    subprotocols: str(raw.subprotocols, ''),
    via: raw.via === 'direct' || raw.via === 'backend' ? raw.via : 'auto',
    autoReconnect: raw.autoReconnect === true,
    reconnectDelayMs: clampInt(raw.reconnectDelayMs, 100, MAX_DELAY_MS, d.reconnectDelayMs),
    maxRetries: clampInt(raw.maxRetries, 0, 1000, d.maxRetries),
    sseMethod: SSE_METHODS.includes(method) ? method : 'GET',
    sseBody: str(raw.sseBody, ''),
    verifyTls: raw.verifyTls !== false,
    templates: Array.isArray(raw.templates)
      ? raw.templates.filter((t: any) => t && typeof t === 'object' && typeof t.body === 'string')
        .map((t: any) => ({ id: str(t.id, '') || rid(), name: str(t.name, '').trim() || 'Untitled', kind: kind(t.kind), body: t.body }))
      : [],
    draft: { kind: kind(raw.draft?.kind), body: str(raw.draft?.body, '') },
  };
}

export const enabledHeaders = (state: Pick<RealtimeState, 'headers'>) => (state.headers ?? []).filter((r) => r.enabled && r.key.trim());
export const parseSubprotocols = (text: string) => [...new Set((text ?? '').split(',').map((s) => s.trim()).filter(Boolean))];

/* ------------------------------------- transport choice ------------------------------------- */

export const RESTART_TEXT = 'Restart the Devvy backend to load this feature.';
/** true: the relay answers. false: the backend is not running. 'no-route': it runs but predates the relay. */
export type BackendState = boolean | 'no-route';
export interface TransportChoice {
  transport: 'direct' | 'backend';
  /** Why this transport, shown next to the status. */
  reason: string;
  /** Something the user should know about the choice, such as headers that will not be sent. */
  warning?: string;
  /** Set when the chosen transport cannot be used at all; connecting is refused with this text. */
  blocked?: string;
}

export function chooseTransport(state: Pick<RealtimeState, 'mode' | 'via' | 'headers'>, backendUp: BackendState, backendUrl: string = BACKEND_URL): TransportChoice {
  const n = enabledHeaders(state).length;
  const ws = state.mode === 'ws';
  const headersWord = n === 1 ? 'the 1 header is' : `the ${n} headers are`;
  const directHeaders = !n ? undefined
    : ws ? `Browsers cannot set headers on a WebSocket, so ${headersWord} not sent.`
      : `${n === 1 ? 'The header is' : 'The headers are'} sent, but the server must allow ${n === 1 ? 'it' : 'them'} for web pages (CORS).`;
  const notRunning = `The Devvy backend is not running at ${backendUrl}.`;

  if (state.via === 'direct') {
    return { transport: 'direct', reason: 'Direct from the browser, as set in Settings.', warning: directHeaders && ws ? `${directHeaders} Set the transport to Backend to send them.` : directHeaders };
  }
  if (state.via === 'backend') {
    if (backendUp === true) return { transport: 'backend', reason: 'Through the Devvy backend, as set in Settings.' };
    return {
      transport: 'backend', reason: 'Through the Devvy backend, as set in Settings.',
      blocked: backendUp === 'no-route' ? `${RESTART_TEXT} Until then, set the transport to Direct in Settings.` : `${notRunning} Start it, or set the transport to Direct in Settings.`,
    };
  }
  if (!n) return { transport: 'direct', reason: 'Direct from the browser: no headers are set, so the backend is not needed.' };
  if (backendUp === true) {
    return {
      transport: 'backend',
      reason: ws ? 'Through the Devvy backend, because browsers cannot set headers on a WebSocket.'
        : 'Through the Devvy backend, because a web page may only send these headers if the server allows it (CORS).',
    };
  }
  return {
    transport: 'direct',
    reason: 'Direct from the browser, because the backend relay is not available.',
    warning: `${backendUp === 'no-route' ? RESTART_TEXT : notRunning} ${directHeaders}`,
  };
}

/* ------------------------------------------ backoff ------------------------------------------ */

export const MAX_DELAY_MS = 30_000;
/** Delay before reconnect attempt `attempt` (1 = the first retry): base, 2x base, 4x ... capped at 30 s. */
export function nextDelay(attempt: number, base: number): number {
  const b = Number.isFinite(base) && base > 0 ? base : 1000;
  const n = Math.max(1, Math.floor(attempt) || 1);
  return Math.min(MAX_DELAY_MS, b * 2 ** Math.min(n - 1, 20));
}

/* ------------------------------------------ SSE parser ------------------------------------------ */

export interface SseEvent { event: string; data: string; id: string; retry: number | null }
export interface SseParserHandlers { onEvent: (e: SseEvent) => void; onRetry?: (ms: number) => void; onComment?: (text: string) => void }
export interface SseParser { feed(chunk: string): void; readonly lastEventId: string; readonly retry: number | null }

/**
 * The event stream parser from the WHATWG HTML standard, fed decoded text in any chunking.
 * Lines end with CRLF, LF or CR; `data:` lines join with a newline; a line starting with ':' is a
 * comment; `id:` sets the last event id (ignored when it contains NUL) and persists across events;
 * `retry:` must be digits only; an event is dispatched at a blank line and only when it has data.
 * An event that is not finished when the stream ends is discarded, as the standard requires.
 */
export function createSseParser(handlers: SseParserHandlers): SseParser {
  let buf = '';
  let skipLf = false;
  let first = true;
  let data: string[] = [];
  let event = '';
  let lastEventId = '';
  let retry: number | null = null;

  const line = (text: string) => {
    if (text === '') {
      if (data.length) handlers.onEvent({ event: event || 'message', data: data.join('\n'), id: lastEventId, retry });
      data = []; event = '';
      return;
    }
    if (text[0] === ':') { handlers.onComment?.(text[1] === ' ' ? text.slice(2) : text.slice(1)); return; }
    const colon = text.indexOf(':');
    const name = colon === -1 ? text : text.slice(0, colon);
    let value = colon === -1 ? '' : text.slice(colon + 1);
    if (value[0] === ' ') value = value.slice(1);
    if (name === 'event') event = value;
    else if (name === 'data') data.push(value);
    else if (name === 'id') { if (!value.includes('\u0000')) lastEventId = value; }
    else if (name === 'retry') { if (/^[0-9]+$/.test(value)) { retry = Number(value); handlers.onRetry?.(retry); } }
  };

  return {
    feed(chunk: string) {
      if (!chunk) return;
      if (first) { first = false; if (chunk.charCodeAt(0) === 0xfeff) chunk = chunk.slice(1); }
      if (skipLf) { skipLf = false; if (chunk[0] === '\n') chunk = chunk.slice(1); }
      const s = buf + chunk;
      let start = 0;
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c !== 10 && c !== 13) continue;
        line(s.slice(start, i));
        if (c === 13) { if (i + 1 < s.length) { if (s.charCodeAt(i + 1) === 10) i++; } else skipLf = true; }
        start = i + 1;
      }
      buf = s.slice(start);
    },
    get lastEventId() { return lastEventId; },
    get retry() { return retry; },
  };
}

/* ------------------------------------------- bytes ------------------------------------------- */

const te = new TextEncoder();
export const byteLength = (s: string) => te.encode(s).length;
export const toHex = (bytes: Uint8Array) => { let out = ''; for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0'); return out; };
export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Bytes typed as hex ("48 65 6c 6c 6f", "0x48,0x65", "48:65") or base64 ("SGVsbG8="). Text that is
 * valid as both is read as hex; start it with "base64:" (or "hex:") to say which is meant.
 */
export function parseBinary(text: string): { bytes: Uint8Array; format: 'hex' | 'base64' } {
  let t = (text ?? '').trim();
  let forced: 'hex' | 'base64' | null = null;
  const m = /^(hex|base64)\s*:/i.exec(t);
  if (m) { forced = m[1].toLowerCase() as 'hex' | 'base64'; t = t.slice(m[0].length).trim(); }
  if (!t) throw new Error('Enter the bytes to send as hex (48 65 6c 6c 6f) or base64 (SGVsbG8=).');

  const hex = t.replace(/0x/gi, '').replace(/[\s,:_-]/g, '');
  const isHex = /^[0-9a-f]+$/i.test(hex);
  if (forced === 'hex' || (forced === null && isHex && hex.length % 2 === 0)) {
    if (!isHex) throw new Error('Hex may only contain the digits 0-9 and a-f.');
    if (hex.length % 2) throw new Error(`Hex needs two digits per byte; this has ${hex.length} digits.`);
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    return { bytes, format: 'hex' };
  }
  const b64 = t.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (/^[A-Za-z0-9+/]+$/.test(b64) && b64.length % 4 !== 1) {
    try { return { bytes: fromBase64(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), format: 'base64' }; } catch { /* reported below */ }
  }
  if (forced === 'base64') throw new Error('That is not valid base64.');
  if (isHex) throw new Error(`Hex needs two digits per byte; this has ${hex.length} digits.`);
  throw new Error('That is neither hex (for example 48 65 6c 6c 6f) nor base64 (for example SGVsbG8=).');
}

/** Offset, hex and printable characters, 16 bytes a line, from a hex string. */
export function hexDump(hex: string): string {
  const lines: string[] = [];
  for (let off = 0; off < hex.length; off += 32) {
    const row = hex.slice(off, off + 32);
    const pairs = row.match(/../g) ?? [];
    const ascii = pairs.map((p) => { const c = parseInt(p, 16); return c >= 32 && c < 127 ? String.fromCharCode(c) : '.'; }).join('');
    lines.push(`${(off / 2).toString(16).padStart(8, '0')}  ${pairs.slice(0, 8).join(' ').padEnd(23)}  ${pairs.slice(8).join(' ').padEnd(23)}  ${ascii}`);
  }
  return lines.join('\n');
}

/** Pretty-print JSON, or throw a plain message saying why it is not JSON. */
export function formatJson(text: string): string {
  try { return JSON.stringify(JSON.parse(text), null, 2); }
  catch (e) { throw new Error(`The message is not valid JSON: ${(e as Error).message}`); }
}
const looksJson = (s: string) => {
  if (s.length > 2_000_000) return false;
  const t = s.trimStart();
  if (t[0] !== '{' && t[0] !== '[') return false;
  try { JSON.parse(s); return true; } catch { return false; }
};

/* -------------------------------------------- log -------------------------------------------- */

export type LogDir = 'in' | 'out' | 'info' | 'error';
export type LogKind = 'text' | 'json' | 'binary' | 'event';
export interface LogEntry {
  id: string;
  /** Milliseconds since the epoch. */
  at: number;
  dir: LogDir;
  kind: LogKind;
  /** Text as received or sent; hex digits for a binary message. */
  data: string;
  /** Payload size in bytes. */
  size: number;
  /** SSE event type. */
  event?: string;
  /** SSE event id. */
  eventId?: string;
  /** Binary only: the message was longer than BINARY_KEEP and only its start is kept. */
  truncated?: boolean;
}

/** The log keeps this many entries; older ones are dropped. */
export const LOG_LIMIT = 5000;
/** Bytes of one binary message kept for display and export. */
export const BINARY_KEEP = 256 * 1024;

export function appendLog(entries: LogEntry[], entry: LogEntry, limit: number = LOG_LIMIT): LogEntry[] {
  const next = entries.length >= limit ? entries.slice(entries.length - limit + 1) : entries.slice();
  next.push(entry);
  return next;
}

export interface LogFilter { text?: string; dir?: LogDir | 'all'; kind?: LogKind | 'all' }
export function filterLog(entries: LogEntry[], f: LogFilter): LogEntry[] {
  const q = (f.text ?? '').trim().toLowerCase();
  const dir = f.dir && f.dir !== 'all' ? f.dir : null;
  const kind = f.kind && f.kind !== 'all' ? f.kind : null;
  if (!q && !dir && !kind) return entries;
  return entries.filter((e) => (!dir || e.dir === dir) && (!kind || e.kind === kind)
    && (!q || e.data.toLowerCase().includes(q) || (e.event ?? '').toLowerCase().includes(q)));
}

const DIR_WORD: Record<LogDir, string> = { in: 'IN', out: 'OUT', info: 'INFO', error: 'ERROR' };
export function exportLog(entries: LogEntry[], format: 'json' | 'text'): string {
  if (format === 'json') {
    return JSON.stringify(entries.map((e) => ({
      time: new Date(e.at).toISOString(), direction: e.dir, kind: e.kind,
      ...(e.event !== undefined ? { event: e.event } : {}), ...(e.eventId ? { id: e.eventId } : {}),
      size: e.size, ...(e.kind === 'binary' ? { encoding: 'hex' } : {}), ...(e.truncated ? { truncated: true } : {}), data: e.data,
    })), null, 2);
  }
  return entries.map((e) => {
    const kind = e.kind === 'event' ? `event:${e.event ?? 'message'}${e.eventId ? ` id=${e.eventId}` : ''}` : e.kind;
    const head = `${new Date(e.at).toISOString()}  ${DIR_WORD[e.dir].padEnd(5)}  `;
    return e.dir === 'info' || e.dir === 'error' ? `${head}${e.data}` : `${head}${kind}  ${e.size} B  ${e.data}${e.truncated ? ' ... (cut)' : ''}`;
  }).join('\n');
}

/* ------------------------------------------- status ------------------------------------------- */

export interface RealtimeStatus {
  phase: 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';
  transport?: 'direct' | 'backend';
  /** Why that transport. */
  reason?: string;
  warning?: string;
  /** Reconnect attempt in progress or scheduled; 0 for the first connection. */
  attempt?: number;
  maxRetries?: number;
  /** Epoch milliseconds at which the next attempt starts (phase 'reconnecting'). */
  retryAt?: number;
  /** WebSocket close code, or the HTTP status that ended an event stream. */
  code?: number;
  closeReason?: string;
  /** Subprotocol the server selected. */
  protocol?: string;
  /** Why the connection could not be made or was lost. */
  error?: string;
  /** The backend has no relay routes yet. */
  needsRestart?: boolean;
}

export function statusLabel(s: RealtimeStatus, now: number = Date.now()): string {
  const of = s.maxRetries ? `/${s.maxRetries}` : '';
  switch (s.phase) {
    case 'connecting': return s.attempt ? `Connecting (attempt ${s.attempt}${of})` : 'Connecting';
    case 'open': return 'Open';
    case 'reconnecting': return `Reconnecting in ${Math.max(0, Math.ceil(((s.retryAt ?? now) - now) / 1000))} s (attempt ${s.attempt ?? 1}${of})`;
    case 'closed': return s.code != null ? `Closed ${s.code}` : 'Closed';
    default: return 'Not connected';
  }
}

const CLOSE_CODES: Record<number, string> = {
  1000: 'normal closure', 1001: 'going away', 1002: 'protocol error', 1003: 'unsupported data', 1005: 'no status code sent',
  1006: 'connection lost without a close frame', 1007: 'invalid payload data', 1008: 'policy violation', 1009: 'message too big',
  1010: 'missing extension', 1011: 'server error', 1012: 'service restart', 1013: 'try again later', 1015: 'TLS handshake failed',
};
export const closeCodeText = (code: number) => CLOSE_CODES[code] ?? (code >= 4000 ? 'application code' : code >= 3000 ? 'registered code' : 'unknown code');

/* ----------------------------------------- connection ----------------------------------------- */

let logSeq = 0;

export interface WebSocketLike {
  binaryType: string;
  readonly protocol: string;
  onopen: ((e: any) => void) | null;
  onmessage: ((e: { data: any }) => void) | null;
  onclose: ((e: { code: number; reason: string }) => void) | null;
  onerror: ((e: any) => void) | null;
  send(data: string | ArrayBufferLike | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
}
export interface RealtimeDeps {
  WebSocket?: new (url: string, protocols?: string[]) => WebSocketLike;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: any) => void;
  now?: () => number;
  /** Base URL of the Devvy backend. */
  backendUrl?: string;
  /** What is known about the backend before connecting. Defaults to true (try it). */
  backendUp?: BackendState;
}
export interface RealtimeHandlers { onLog: (entry: LogEntry) => void; onStatus: (status: RealtimeStatus) => void }
export interface RealtimeHandle {
  /** Resolve variables, validate and send. Rejects with a plain message when it cannot be sent. */
  send(kind: MessageKind, body: string): Promise<void>;
  /** Close for good: no reconnect follows. */
  close(code?: number, reason?: string): void;
  /** Send a ping frame. Backend transport only; browsers do not expose pings. */
  ping(): Promise<void>;
  readonly status: RealtimeStatus;
}

interface CloseInfo {
  code?: number; reason?: string; error?: string;
  /** Do not reconnect: the request itself is wrong. */
  fatal?: boolean;
  /** The backend has no relay route (404). */
  missing?: boolean;
  /** The backend did not answer at all. */
  unreachable?: boolean;
}
interface LinkCallbacks {
  onOpen(info: { protocol?: string; status?: number }): void;
  onText(text: string, at?: number): void;
  onBinary(bytes: Uint8Array, at?: number): void;
  onEvent(e: SseEvent, at?: number): void;
  onRetry(ms: number): void;
  onInfo(text: string): void;
  onError(text: string): void;
  /** Exactly once per link, and never synchronously from the factory. */
  onClose(info: CloseInfo): void;
}
interface Link {
  send(payload: string | Uint8Array): Promise<void>;
  close(code: number, reason: string): void;
  ping?(): Promise<void>;
}
type Resolved = Required<Pick<RealtimeDeps, 'fetch' | 'setTimeout' | 'clearTimeout' | 'now' | 'backendUrl'>> & { WebSocket: RealtimeDeps['WebSocket'] };

export const DIRECT_WS_FAILED = 'The browser could not open the WebSocket. Browsers do not say why: the server may be unreachable, may have refused the handshake, or its certificate is not trusted. The backend transport reports the exact reason.';
export const DIRECT_SSE_FAILED = 'The browser could not open the stream. Either the server cannot be reached, or it does not allow requests from web pages (CORS). The backend transport is not limited by CORS.';
const ERROR_BODY_LIMIT = 64 * 1024;

async function detailOf(res: Response): Promise<{ message: string; status?: number }> {
  let message = `${res.status} ${res.statusText}`.trim();
  try {
    const j = await res.json();
    const d = j?.detail;
    if (typeof d === 'string') message = d;
    else if (Array.isArray(d)) message = d.map((x: any) => x?.msg ?? String(x)).join('; ');
    else if (d && typeof d.message === 'string') return { message: d.message, status: typeof d.status === 'number' ? d.status : undefined };
  } catch { /* not JSON */ }
  return { message };
}

/** Stop reading when the request is aborted, also where the body itself does not notice the abort. */
function cancelOnAbort(reader: ReadableStreamDefaultReader<Uint8Array>, signal?: AbortSignal) {
  if (!signal) return;
  const stop = () => { void reader.cancel().catch(() => {}); };
  if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
}

/** Read a streamed body as lines of JSON, calling `onLine` for each object as it arrives. */
async function readNdjson(body: ReadableStream<Uint8Array> | null, onLine: (obj: any) => void, signal?: AbortSignal): Promise<void> {
  if (!body) return;
  const reader = body.getReader();
  cancelOnAbort(reader, signal);
  const dec = new TextDecoder();
  let buf = '';
  const flush = (text: string) => { const t = text.trim(); if (t) { try { onLine(JSON.parse(t)); } catch { /* skip a broken line */ } } };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) !== -1) { flush(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
  }
  flush(buf + dec.decode());
}

function directWs(url: string, protocols: string[], cb: LinkCallbacks, d: Resolved): Link {
  let ws: WebSocketLike | null = null;
  let opened = false;
  let done = false;
  const finish = (info: CloseInfo) => { if (!done) { done = true; cb.onClose(info); } };
  try {
    if (!d.WebSocket) throw new Error('This browser has no WebSocket support.');
    ws = new d.WebSocket(url, protocols.length ? protocols : undefined);
  } catch (e) {
    void Promise.resolve().then(() => finish({ fatal: true, error: `The browser refused to open the WebSocket: ${(e as Error).message}` }));
  }
  if (ws) {
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => { opened = true; cb.onOpen({ protocol: ws!.protocol || '' }); };
    ws.onmessage = (e) => {
      const data = e.data;
      if (typeof data === 'string') cb.onText(data);
      else if (data instanceof ArrayBuffer) cb.onBinary(new Uint8Array(data));
      else if (ArrayBuffer.isView(data)) cb.onBinary(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      else if (data && typeof data.arrayBuffer === 'function') void data.arrayBuffer().then((b: ArrayBuffer) => cb.onBinary(new Uint8Array(b)));
    };
    ws.onerror = () => { /* the close event that follows carries what little is known */ };
    ws.onclose = (e) => finish({ code: e?.code, reason: e?.reason, error: opened ? undefined : DIRECT_WS_FAILED });
  }
  return {
    async send(payload) { if (!ws) throw new Error('Not connected.'); ws.send(payload as any); },
    close(code, reason) {
      if (!ws) return;
      try { ws.close(code, reason); } catch { try { ws.close(); } catch { /* already closed */ } }
    },
  };
}

function relayWs(url: string, headers: Record<string, string>, protocols: string[], verifyTls: boolean, cb: LinkCallbacks, d: Resolved): Link {
  const base = `${d.backendUrl}/api/studio/http/realtime`;
  const abort = new AbortController();
  let id: string | null = null;
  let userClose: { code: number; reason: string } | null = null;
  let killer: unknown = null;
  const post = async (path: string, body: unknown) => {
    let res: Response;
    try { res = await d.fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
    catch { throw new Error('The Devvy backend did not answer.'); }
    if (!res.ok) throw new Error((await detailOf(res)).message);
  };

  const run = async (): Promise<CloseInfo> => {
    let res: Response;
    try {
      res = await d.fetch(`${base}/ws/open`, {
        method: 'POST', signal: abort.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, headers, subprotocols: protocols, verify_tls: verifyTls, timeout: 30 }),
      });
    } catch { return userClose ? {} : { unreachable: true }; }
    if (res.status === 404 || res.status === 405) return { missing: true };
    if (!res.ok) {
      const det = await detailOf(res);
      return { error: det.message, code: det.status, fatal: res.status === 400 || res.status === 422 };
    }
    const j = await res.json();
    id = j.id;
    cb.onOpen({ protocol: j.protocol || '', status: j.status });

    let closed: CloseInfo | null = null;
    try {
      const stream = await d.fetch(`${base}/ws/${id}/events`, { signal: abort.signal, cache: 'no-store' });
      if (!stream.ok) return { code: 1006, error: (await detailOf(stream)).message };
      await readNdjson(stream.body, (ev) => {
        if (ev.type === 'message') {
          if (ev.kind === 'binary') { try { cb.onBinary(fromBase64(ev.data ?? ''), ev.at); } catch { cb.onError('The backend sent a binary message that could not be decoded.'); } }
          else cb.onText(String(ev.data ?? ''), ev.at);
        } else if (ev.type === 'ping') cb.onInfo(`Ping received${ev.size ? ` (${ev.size} B)` : ''} and answered.`);
        else if (ev.type === 'pong') cb.onInfo(`Pong received${ev.size ? ` (${ev.size} B)` : ''}.`);
        else if (ev.type === 'error') cb.onError(String(ev.message ?? 'Connection error.'));
        else if (ev.type === 'closed') closed = { code: typeof ev.code === 'number' ? ev.code : undefined, reason: ev.reason || '' };
      }, abort.signal);
    } catch { /* aborted or the backend went away; reported below */ }
    if (closed) return closed;
    if (userClose) return { code: userClose.code, reason: userClose.reason };
    return { code: 1006, error: 'The connection to the Devvy backend was lost.' };
  };
  void run().catch((e): CloseInfo => ({ code: 1006, error: (e as Error)?.message })).then((info) => {
    if (killer != null) d.clearTimeout(killer);
    cb.onClose(info);
  });

  return {
    async send(payload) {
      if (!id) throw new Error('Not connected.');
      await post(`/ws/${id}/send`, typeof payload === 'string' ? { kind: 'text', data: payload } : { kind: 'binary', data: toBase64(payload) });
    },
    async ping() { if (!id) throw new Error('Not connected.'); await post(`/ws/${id}/ping`, { data: '' }); },
    close(code, reason) {
      if (userClose) return;
      userClose = { code, reason };
      if (!id) { abort.abort(); return; }
      void post(`/ws/${id}/close`, userClose).catch(() => abort.abort());
      // The 'closed' event normally ends the stream. If it does not come, stop waiting.
      killer = d.setTimeout(() => abort.abort(), 3000);
    },
  };
}

interface SseRequestSpec { url: string; method: string; headers: Record<string, string>; body: string; verifyTls: boolean; lastEventId: string }

function directSse(spec: SseRequestSpec, cb: LinkCallbacks, d: Resolved): Link {
  const abort = new AbortController();
  let userClosed = false;
  const run = async (): Promise<CloseInfo> => {
    const headers: Record<string, string> = { ...spec.headers };
    const names = Object.keys(headers).map((k) => k.toLowerCase());
    if (!names.includes('accept')) headers.Accept = 'text/event-stream';
    if (spec.lastEventId) headers['Last-Event-ID'] = spec.lastEventId;
    const hasBody = spec.body !== '' && spec.method !== 'GET' && spec.method !== 'HEAD';
    let res: Response;
    try {
      res = await d.fetch(spec.url, { method: spec.method, headers, body: hasBody ? spec.body : undefined, signal: abort.signal, cache: 'no-store', credentials: 'omit' });
    } catch { return userClosed ? {} : { error: DIRECT_SSE_FAILED }; }
    const ctype = res.headers.get('content-type') ?? '';
    if (!res.ok || ctype.split(';')[0].trim().toLowerCase() !== 'text/event-stream') {
      let body = '';
      try { body = (await res.text()).slice(0, ERROR_BODY_LIMIT); } catch { /* no body */ }
      const why = !res.ok ? `The server answered ${res.status} ${res.statusText}`.trim() + ', not an event stream.' : `The server answered with content type ${ctype || '(none)'}, not text/event-stream.`;
      return { fatal: true, code: res.status, error: body ? `${why}\n${body}` : why };
    }
    cb.onOpen({ status: res.status });
    const parser = createSseParser({ onEvent: (e) => cb.onEvent(e), onRetry: cb.onRetry, onComment: (t) => cb.onInfo(`Comment: ${t}`) });
    try {
      const reader = res.body!.getReader();
      cancelOnAbort(reader, abort.signal);
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.feed(dec.decode(value, { stream: true }));
      }
    } catch { return userClosed ? {} : { error: 'The stream was interrupted.' }; }
    return userClosed ? {} : { reason: 'The server ended the stream.' };
  };
  void run().catch((e): CloseInfo => ({ error: (e as Error)?.message })).then((info) => cb.onClose(info));
  return {
    async send() { throw new Error(SSE_ONE_WAY); },
    close() { userClosed = true; abort.abort(); },
  };
}

function relaySse(spec: SseRequestSpec, cb: LinkCallbacks, d: Resolved): Link {
  const abort = new AbortController();
  let userClosed = false;
  const run = async (): Promise<CloseInfo> => {
    let res: Response;
    try {
      res = await d.fetch(`${d.backendUrl}/api/studio/http/realtime/sse`, {
        method: 'POST', signal: abort.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: spec.url, method: spec.method, headers: spec.headers, body: spec.body || null, verify_tls: spec.verifyTls, last_event_id: spec.lastEventId || null }),
      });
    } catch { return userClosed ? {} : { unreachable: true }; }
    if (res.status === 404 || res.status === 405) return { missing: true };
    if (!res.ok) return { fatal: true, error: (await detailOf(res)).message };
    let end: CloseInfo | null = null;
    try {
      await readNdjson(res.body, (ev) => {
        if (ev.type === 'open') {
          if (ev.ok) cb.onOpen({ status: ev.status });
          else end = { fatal: true, code: ev.status, error: ev.body ? `${ev.message}\n${ev.body}${ev.body_truncated ? '\n(cut)' : ''}` : String(ev.message ?? 'The server did not answer with an event stream.') };
        } else if (ev.type === 'event') cb.onEvent({ event: ev.event || 'message', data: String(ev.data ?? ''), id: ev.id ?? '', retry: ev.retry ?? null }, ev.at);
        else if (ev.type === 'retry') { if (typeof ev.retry === 'number') cb.onRetry(ev.retry); }
        else if (ev.type === 'comment') cb.onInfo(`Comment: ${ev.text ?? ''}`);
        else if (ev.type === 'error') end = { error: String(ev.message ?? 'Connection error.') };
        else if (ev.type === 'closed') end = end ?? { reason: 'The server ended the stream.' };
      }, abort.signal);
    } catch { /* aborted or the backend went away */ }
    if (userClosed) return {};
    return end ?? { error: 'The connection to the Devvy backend was lost.' };
  };
  void run().catch((e): CloseInfo => ({ error: (e as Error)?.message })).then((info) => cb.onClose(info));
  return {
    async send() { throw new Error(SSE_ONE_WAY); },
    close() { userClosed = true; abort.abort(); },
  };
}

export const SSE_ONE_WAY = 'Server-Sent Events only flow from the server. To send data, use a normal request or a WebSocket.';

function normaliseUrl(raw: string, mode: RealtimeMode): string {
  let url = raw.trim();
  if (!url) throw new Error(mode === 'ws' ? 'Enter a WebSocket address, for example wss://echo.example.com/socket.' : 'Enter the address of an event stream, for example https://example.com/events.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `${mode === 'ws' ? 'ws' : 'http'}://${url}`;
  if (mode === 'ws') url = url.replace(/^http(s?):\/\//i, (_m, s) => `ws${s}://`);
  else url = url.replace(/^ws(s?):\/\//i, (_m, s) => `http${s}://`);
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error(`"${url}" is not a valid address.`); }
  const want = mode === 'ws' ? ['ws:', 'wss:'] : ['http:', 'https:'];
  if (!want.includes(parsed.protocol)) throw new Error(mode === 'ws' ? 'A WebSocket address starts with ws:// or wss://.' : 'An event stream address starts with http:// or https://.');
  return url;
}

/**
 * Open a WebSocket or an event stream as `state` describes and keep it open (reconnecting when
 * `state.autoReconnect` is on) until `close()` is called. `resolve` fills {{variables}} in the
 * address, headers, subprotocols, request body and every message sent.
 */
export function connect(state: RealtimeState, resolve: (text: string) => string, handlers: RealtimeHandlers, deps: RealtimeDeps = {}): RealtimeHandle {
  const d: Resolved = {
    WebSocket: deps.WebSocket ?? ((globalThis as any).WebSocket as RealtimeDeps['WebSocket']),
    fetch: deps.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    setTimeout: deps.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms)),
    clearTimeout: deps.clearTimeout ?? ((h) => globalThis.clearTimeout(h)),
    now: deps.now ?? (() => Date.now()),
    backendUrl: deps.backendUrl ?? BACKEND_URL,
  };
  const ws = state.mode === 'ws';
  const maxRetries = Math.max(0, Math.floor(state.maxRetries) || 0);
  let status: RealtimeStatus = { phase: 'idle' };
  let link: Link | null = null;
  let timer: unknown = null;
  let attempt = 0;
  let userClosed = false;
  let fellBack: string | null = null;
  let lastEventId = '';
  let serverRetry: number | null = null;

  const log = (dir: LogDir, kind: LogKind, data: string, extra: Partial<LogEntry> = {}) =>
    handlers.onLog({ id: `rt${(logSeq++).toString(36)}`, at: d.now(), dir, kind, data, size: extra.size ?? byteLength(data), ...extra });
  const setStatus = (next: RealtimeStatus) => { status = next; handlers.onStatus(next); };
  const logBinary = (dir: 'in' | 'out', bytes: Uint8Array, at?: number) => log(dir, 'binary', toHex(bytes.length > BINARY_KEEP ? bytes.subarray(0, BINARY_KEEP) : bytes),
    { size: bytes.length, ...(bytes.length > BINARY_KEEP ? { truncated: true } : {}), ...(at ? { at } : {}) });

  let url = '';
  let headers: Record<string, string> = {};
  let protocols: string[] = [];
  let body = '';
  let choice: TransportChoice;

  const fail = (message: string, extra: Partial<RealtimeStatus> = {}) => {
    log('error', 'text', message);
    setStatus({ phase: 'closed', transport: choice?.transport, reason: choice?.reason, error: message, ...extra });
  };

  const start = () => {
    timer = null;
    const transport = fellBack ? 'direct' : choice.transport;
    const reason = fellBack ?? choice.reason;
    const common = { transport, reason, warning: fellBack ? undefined : choice.warning, maxRetries } as const;
    setStatus({ phase: 'connecting', attempt, ...common });
    let opened = false;
    const cb: LinkCallbacks = {
      onOpen(info) {
        opened = true;
        attempt = 0;
        setStatus({ phase: 'open', protocol: info.protocol || undefined, ...common });
        log('info', 'text', ws
          ? `Connected to ${url}${info.protocol ? ` (subprotocol ${info.protocol})` : ''}${transport === 'backend' ? ' through the Devvy backend' : ''}.`
          : `Stream open: ${state.sseMethod} ${url}${info.status ? ` answered ${info.status}` : ''}${transport === 'backend' ? ' through the Devvy backend' : ''}.`);
      },
      onText(text, at) { log('in', looksJson(text) ? 'json' : 'text', text, at ? { at } : {}); },
      onBinary(bytes, at) { logBinary('in', bytes, at); },
      onEvent(e, at) {
        lastEventId = e.id ?? lastEventId;
        log('in', 'event', e.data, { event: e.event, ...(e.id ? { eventId: e.id } : {}), ...(at ? { at } : {}) });
      },
      onRetry(ms) { if (serverRetry !== ms) { serverRetry = ms; log('info', 'text', `The server set the reconnect delay to ${ms} ms.`); } },
      onInfo(text) { log('info', 'text', text); },
      onError(text) { log('error', 'text', text); },
      onClose(info) {
        link = null;
        if ((info.missing || info.unreachable) && !userClosed) {
          const why = info.missing ? RESTART_TEXT : `The Devvy backend is not running at ${d.backendUrl}.`;
          if (state.via === 'auto' && !fellBack) {
            const n = enabledHeaders(state).length;
            fellBack = 'Direct from the browser, because the backend relay is not available.';
            log('info', 'text', `${why} Connecting directly from the browser instead.${n && ws ? ' Headers are not sent: browsers cannot set them on a WebSocket.' : n ? ' The server must allow the headers for web pages (CORS).' : ''}`);
            start();
            return;
          }
          fail(info.missing ? `${why} Until then, set the transport to Direct in Settings.` : `${why} Start it, or set the transport to Direct in Settings.`, { needsRestart: !!info.missing });
          return;
        }
        if (userClosed) info = { code: info.code, reason: info.reason };
        if (info.error) log('error', 'text', info.error);
        const retry = !userClosed && !info.fatal && state.autoReconnect && (maxRetries === 0 || attempt < maxRetries);
        if (ws) {
          if (info.code != null && (opened || userClosed)) log('info', 'text', `Closed ${info.code} (${closeCodeText(info.code)})${info.reason ? `: ${info.reason}` : ''}.`);
          else if (!info.error) log('info', 'text', opened ? 'Closed.' : 'Connection attempt cancelled.');
        } else if (!info.error) log('info', 'text', userClosed ? 'Stream closed.' : info.reason || 'Stream closed.');
        if (retry) {
          attempt += 1;
          const delay = nextDelay(attempt, !ws && serverRetry != null ? serverRetry : state.reconnectDelayMs);
          setStatus({ phase: 'reconnecting', attempt, retryAt: d.now() + delay, code: info.code, error: info.error, ...common });
          timer = d.setTimeout(start, delay);
          return;
        }
        if (!userClosed && !info.fatal && state.autoReconnect && maxRetries > 0) log('error', 'text', `Gave up after ${maxRetries} ${maxRetries === 1 ? 'retry' : 'retries'}.`);
        setStatus({ phase: 'closed', code: info.code, closeReason: info.reason, error: info.error, ...common });
      },
    };
    if (ws) link = transport === 'backend' ? relayWs(url, headers, protocols, state.verifyTls, cb, d) : directWs(url, protocols, cb, d);
    else {
      const spec: SseRequestSpec = { url, method: state.sseMethod, headers, body, verifyTls: state.verifyTls, lastEventId };
      link = transport === 'backend' ? relaySse(spec, cb, d) : directSse(spec, cb, d);
    }
  };

  choice = chooseTransport(state, deps.backendUp ?? true, d.backendUrl);
  try {
    url = normaliseUrl(resolve(state.url ?? ''), state.mode);
    headers = Object.fromEntries(enabledHeaders(state).map((r) => [resolve(r.key).trim(), resolve(r.value)]));
    protocols = parseSubprotocols(resolve(state.subprotocols ?? ''));
    const bad = protocols.find((p) => !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(p));
    if (ws && bad) throw new Error(`"${bad}" is not a valid subprotocol name. Use letters, digits and . - _ without spaces.`);
    body = resolve(state.sseBody ?? '');
    if (choice.blocked) fail(choice.blocked, { needsRestart: deps.backendUp === 'no-route' });
    else {
      if (choice.warning) log('info', 'text', choice.warning);
      start();
    }
  } catch (e) {
    fail((e as Error).message);
  }

  return {
    get status() { return status; },
    async send(kind, text) {
      if (!ws) throw new Error(SSE_ONE_WAY);
      if (!link || status.phase !== 'open') throw new Error('Not connected. Connect first, then send.');
      const resolved = resolve(text ?? '');
      if (kind === 'binary') {
        const { bytes } = parseBinary(resolved);
        await link.send(bytes);
        logBinary('out', bytes);
        return;
      }
      if (kind === 'json') {
        if (!resolved.trim()) throw new Error('The message is empty. Enter the JSON to send.');
        formatJson(resolved);
      }
      await link.send(resolved);
      log('out', kind === 'json' || looksJson(resolved) ? 'json' : 'text', resolved);
    },
    async ping() {
      if (!link || status.phase !== 'open') throw new Error('Not connected.');
      if (!link.ping) throw new Error('Browsers cannot send WebSocket pings. Use the backend transport to send one.');
      await link.ping();
      log('info', 'text', 'Ping sent.');
    },
    close(code = 1000, reason = '') {
      if (code !== 1000 && !(code >= 3000 && code <= 4999)) throw new Error('A close code must be 1000 or between 3000 and 4999.');
      if (byteLength(reason) > 123) throw new Error('A close reason can be at most 123 bytes.');
      if (userClosed) return;
      userClosed = true;
      if (timer != null) { d.clearTimeout(timer); timer = null; }
      if (link) { link.close(code, reason); return; }
      if (status.phase !== 'closed' && status.phase !== 'idle') {
        log('info', 'text', 'Reconnecting stopped.');
        setStatus({ phase: 'closed', transport: status.transport, reason: status.reason, code: status.code });
      }
    },
  };
}

/* ------------------------------------------ sessions ------------------------------------------ */

/**
 * One live connection and its log per tab, kept outside React so both survive the user switching
 * to another tab and back.
 */
export interface RealtimeSession {
  log: LogEntry[];
  /** Entries dropped because the log is bounded. */
  dropped: number;
  status: RealtimeStatus;
  handle: RealtimeHandle | null;
  /** Increases on every change; use with subscribe() to re-render. */
  version: number;
  subscribe(fn: () => void): () => void;
  connect(state: RealtimeState, resolve: (text: string) => string, deps?: RealtimeDeps): RealtimeHandle;
  disconnect(code?: number, reason?: string): void;
  clearLog(): void;
}

const sessions = new Map<string, RealtimeSession>();

export function sessionFor(tabId: string): RealtimeSession {
  const existing = sessions.get(tabId);
  if (existing) return existing;
  const listeners = new Set<() => void>();
  const bump = () => { s.version += 1; listeners.forEach((fn) => fn()); };
  const s: RealtimeSession = {
    log: [], dropped: 0, status: { phase: 'idle' }, handle: null, version: 0,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    connect(state, resolve, deps) {
      if (s.handle) { try { s.handle.close(); } catch { /* already closed */ } }
      let mine: RealtimeHandle | null = null;
      const current = () => mine === null || s.handle === mine;
      const pending: (() => void)[] = [];
      const run = (fn: () => void) => { if (mine === null) pending.push(fn); else if (current()) fn(); };
      const handle = connect(state, resolve, {
        onLog: (entry) => run(() => { if (s.log.length >= LOG_LIMIT) s.dropped += 1; s.log = appendLog(s.log, entry); bump(); }),
        onStatus: (status) => run(() => { s.status = status; bump(); }),
      }, deps);
      mine = handle;
      s.handle = handle;
      pending.forEach((fn) => fn());
      return handle;
    },
    disconnect(code, reason) {
      const h = s.handle;
      if (!h) return;
      h.close(code, reason);
    },
    clearLog() { s.log = []; s.dropped = 0; bump(); },
  };
  sessions.set(tabId, s);
  return s;
}

/** Close a tab's connection and forget its log (the tab itself was closed). */
export function dropSession(tabId: string): void {
  const s = sessions.get(tabId);
  if (!s) return;
  try { s.handle?.close(); } catch { /* already closed */ }
  sessions.delete(tabId);
}

/** Whether the backend relay is there: true, false (backend not running) or 'no-route' (restart needed). */
export async function probeRelay(fetchFn: RealtimeDeps['fetch'] = (i, n) => globalThis.fetch(i, n), backendUrl: string = BACKEND_URL): Promise<BackendState> {
  try {
    const res = await fetchFn(`${backendUrl}/api/studio/http/realtime/engine`, { signal: AbortSignal.timeout(2500) });
    return res.ok ? true : 'no-route';
  } catch { return false; }
}
