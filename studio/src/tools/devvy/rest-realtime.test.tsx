/**
 * REST API Tester, WebSocket and Server-Sent Events: the event stream parser, transport choice,
 * reconnect and backoff with a fake socket and fake timers, binary input, the log helpers, the
 * backend relay client against a stubbed fetch, and the screen mounted in jsdom.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  LOG_LIMIT, RESTART_TEXT, SSE_ONE_WAY, appendLog, chooseTransport, connect, createSseParser, defaultRealtime, dropSession, exportLog,
  filterLog, fromStored, hexDump, nextDelay, parseBinary, parseSubprotocols, probeRelay, sessionFor, statusLabel,
  type LogEntry, type RealtimeState, type RealtimeStatus, type SseEvent,
} from '@/api/rest-realtime';
import RestRealtime from '@/api/RestRealtime';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string; onChange?: (v: string) => void }) => createElement('textarea', { 'data-testid': 'editor', value: p.value ?? '', onChange: (e: any) => p.onChange?.(e.target.value) });
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});

/* ------------------------------------------ helpers ------------------------------------------ */

class FakeWS {
  static all: FakeWS[] = [];
  binaryType = '';
  protocol = '';
  sent: any[] = [];
  closedWith: { code?: number; reason?: string } | null = null;
  onopen: ((e: any) => void) | null = null;
  onmessage: ((e: { data: any }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  constructor(public url: string, public protocols?: string[]) { FakeWS.all.push(this); }
  send(data: any) { this.sent.push(data); }
  close(code?: number, reason?: string) { this.closedWith = { code, reason }; this.onclose?.({ code: code ?? 1005, reason: reason ?? '' }); }
  open(protocol = '') { this.protocol = protocol; this.onopen?.({}); }
  message(data: any) { this.onmessage?.({ data }); }
  drop(code = 1006, reason = '') { this.onclose?.({ code, reason }); }
  static get last() { return FakeWS.all[FakeWS.all.length - 1]; }
}

const enc = (s: string) => new TextEncoder().encode(s);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
const row = (key: string, value: string, enabled = true) => ({ id: `${key}-${value}`, key, value, enabled });
const st = (patch: Partial<RealtimeState> = {}): RealtimeState => ({ ...defaultRealtime(), url: 'ws://host/socket', ...patch });
const vars = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (_m, n) => ({ host: 'example.test', token: 'abc', name: 'Ada' } as Record<string, string>)[n] ?? `{{${n}}}`);

function recorder() {
  const log: LogEntry[] = [];
  const statuses: RealtimeStatus[] = [];
  return { log, statuses, handlers: { onLog: (e: LogEntry) => { log.push(e); }, onStatus: (s: RealtimeStatus) => { statuses.push(s); } }, get status() { return statuses[statuses.length - 1]; } };
}
/** A response body the test writes to line by line. */
function liveBody() {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(c) { ctl = c; } });
  return { stream, push: (text: string) => ctl.enqueue(enc(text)), json: (o: unknown) => ctl.enqueue(enc(`${JSON.stringify(o)}\n`)), end: () => ctl.close() };
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { FakeWS.all = []; vi.useRealTimers(); vi.unstubAllGlobals(); });

/* ------------------------------------------- parser ------------------------------------------- */

describe('createSseParser', () => {
  const parse = (chunks: string[]) => {
    const events: SseEvent[] = []; const retries: number[] = []; const comments: string[] = [];
    const p = createSseParser({ onEvent: (e) => events.push(e), onRetry: (ms) => retries.push(ms), onComment: (c) => comments.push(c) });
    chunks.forEach((c) => p.feed(c));
    return { events, retries, comments, p };
  };

  it('joins data lines, names events and keeps the id until it changes', () => {
    const { events } = parse(['data: one\n\n', 'event: tick\nid: 7\ndata: a\ndata: b\n\n', 'data: third\n\n']);
    expect(events).toEqual([
      { event: 'message', data: 'one', id: '', retry: null },
      { event: 'tick', data: 'a\nb', id: '7', retry: null },
      { event: 'message', data: 'third', id: '7', retry: null },
    ]);
  });

  it('accepts CRLF, CR and LF line ends, even when a chunk ends between CR and LF', () => {
    expect(parse(['data: a\r\ndata: b\r', '\n\r\n', 'data: c\r\rdata: d\n\n']).events.map((e) => e.data)).toEqual(['a\nb', 'c', 'd']);
  });

  it('gives the same result however the bytes are chunked', () => {
    const text = '﻿: hello\nretry: 1500\nevent: x\ndata: {"a":1}\nid: 9\n\ndata:no space\ndata:  two spaces\n\n';
    const whole = parse([text]);
    const single = parse([...text]);
    expect(single.events).toEqual(whole.events);
    expect(whole.events).toEqual([{ event: 'x', data: '{"a":1}', id: '9', retry: 1500 }, { event: 'message', data: 'no space\n two spaces', id: '9', retry: 1500 }]);
    expect(whole.comments).toEqual(['hello']);
    expect(whole.retries).toEqual([1500]);
  });

  it('follows the standard on the edge cases', () => {
    // No data: nothing is dispatched, and the event name does not leak into the next event.
    expect(parse(['event: lonely\n\ndata: x\n\n']).events).toEqual([{ event: 'message', data: 'x', id: '', retry: null }]);
    // retry must be digits only; an id containing NUL is ignored; unknown fields are ignored.
    const r = parse(['retry: 12a\nretry: 30\nid: a\u0000b\nfoo: bar\ndata: y\n\n']);
    expect(r.retries).toEqual([30]);
    expect(r.events[0].id).toBe('');
    // A field with no colon has an empty value; "data" alone is an empty data line.
    expect(parse(['data\ndata\n\n']).events[0].data).toBe('\n');
    // An empty id resets the last event id.
    expect(parse(['id: 5\ndata: a\n\nid\ndata: b\n\n']).events.map((e) => e.id)).toEqual(['5', '']);
    // An event the stream ends in the middle of is discarded.
    expect(parse(['data: done\n\ndata: half']).events).toHaveLength(1);
  });
});

/* -------------------------------------- transport choice -------------------------------------- */

describe('chooseTransport', () => {
  const none = st();
  const one = st({ headers: [row('Authorization', 'Bearer x'), row('X-Off', '1', false), row('', '')] });

  it('goes direct when no header is turned on, whatever the backend state', () => {
    for (const up of [true, false, 'no-route'] as const) {
      const c = chooseTransport(none, up);
      expect(c.transport).toBe('direct');
      expect(c.warning).toBeUndefined();
      expect(c.reason).toMatch(/no headers are set/);
    }
    expect(chooseTransport(st({ headers: [row('X-Off', '1', false)] }), true).transport).toBe('direct');
  });

  it('uses the backend when a header is on, and says why', () => {
    const c = chooseTransport(one, true);
    expect(c).toMatchObject({ transport: 'backend' });
    expect(c.reason).toMatch(/browsers cannot set headers on a WebSocket/);
    expect(chooseTransport({ ...one, mode: 'sse' }, true).reason).toMatch(/CORS/);
  });

  it('falls back to direct with a warning when the relay is missing or the backend is down', () => {
    const old = chooseTransport(one, 'no-route');
    expect(old.transport).toBe('direct');
    expect(old.warning).toContain(RESTART_TEXT);
    expect(old.warning).toMatch(/the 1 header is not sent/);
    const down = chooseTransport(one, false, 'http://127.0.0.1:8001');
    expect(down.warning).toMatch(/not running at http:\/\/127\.0\.0\.1:8001/);
    expect(chooseTransport({ ...one, mode: 'sse' }, false).warning).toMatch(/server must allow it/);
  });

  it('honours an explicit choice', () => {
    expect(chooseTransport({ ...one, via: 'direct' }, true)).toMatchObject({ transport: 'direct', warning: expect.stringMatching(/not sent\. Set the transport to Backend/) });
    expect(chooseTransport({ ...none, via: 'backend' }, true)).toEqual({ transport: 'backend', reason: 'Through the Devvy backend, as set in Settings.' });
    expect(chooseTransport({ ...none, via: 'backend' }, 'no-route').blocked).toContain(RESTART_TEXT);
    expect(chooseTransport({ ...none, via: 'backend' }, false).blocked).toMatch(/not running/);
  });
});

/* --------------------------------------- small helpers --------------------------------------- */

describe('nextDelay', () => {
  it('doubles from the base and stops at 30 seconds', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => nextDelay(n, 1000))).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    expect(nextDelay(1, 250)).toBe(250);
    expect(nextDelay(3, 250)).toBe(1000);
    expect(nextDelay(1, 60000)).toBe(30000);
    expect(nextDelay(0, 500)).toBe(500);
    expect(nextDelay(2, NaN)).toBe(2000);
    expect(nextDelay(500, 1)).toBe(30000);
  });
});

describe('parseBinary', () => {
  it('reads hex in the usual spellings', () => {
    for (const text of ['48656c6c6f', '48 65 6c 6c 6f', '0x48,0x65,0x6C,0x6C,0x6F', '48:65:6c:6c:6f', 'hex: 48 65 6c\n6c 6f']) {
      const r = parseBinary(text);
      expect(r.format).toBe('hex');
      expect([...r.bytes]).toEqual([0x48, 0x65, 0x6c, 0x6c, 0x6f]);
    }
  });
  it('reads base64, padded or not, standard or URL-safe', () => {
    expect([...parseBinary('SGVsbG8=').bytes]).toEqual([72, 101, 108, 108, 111]);
    expect([...parseBinary('SGVsbG8').bytes]).toEqual([72, 101, 108, 108, 111]);
    expect([...parseBinary('-_8=').bytes]).toEqual([0xfb, 0xff]);
    expect(parseBinary('SGVs\nbG8=').format).toBe('base64');
  });
  it('reads text that is valid as both as hex unless told otherwise', () => {
    expect([...parseBinary('deadbeef').bytes]).toEqual([0xde, 0xad, 0xbe, 0xef]);
    expect(parseBinary('base64: deadbeef')).toMatchObject({ format: 'base64' });
    expect(parseBinary('base64:deadbeef').bytes).toHaveLength(6);
  });
  it('explains what is wrong', () => {
    expect(() => parseBinary('  ')).toThrow(/Enter the bytes/);
    expect(() => parseBinary('abcde')).toThrow(/two digits per byte; this has 5 digits/);
    expect(() => parseBinary('hex: abc')).toThrow(/this has 3 digits/);
    expect(parseBinary('abc').format).toBe('base64');
    expect(() => parseBinary('hex: zz')).toThrow(/0-9 and a-f/);
    expect(() => parseBinary('base64: ***')).toThrow(/not valid base64/);
    expect(() => parseBinary('hello world!')).toThrow(/neither hex/);
  });
  it('hexDump shows offset, hex and printable characters', () => {
    expect(hexDump('48656c6c6f00ff')).toBe(`00000000  48 65 6c 6c 6f 00 ff${' '.repeat(3)}${' '.repeat(25)}  Hello..`);
    expect(hexDump('00'.repeat(17)).split('\n')[1].startsWith('00000010  00')).toBe(true);
  });
});

describe('log helpers', () => {
  const at = Date.UTC(2026, 0, 2, 3, 4, 5, 678);
  const e = (id: string, dir: LogEntry['dir'], kind: LogEntry['kind'], data: string, extra: Partial<LogEntry> = {}): LogEntry => ({ id, at, dir, kind, data, size: data.length, ...extra });
  const entries = [
    e('1', 'info', 'text', 'Connected to ws://host.'),
    e('2', 'out', 'json', '{"op":"subscribe"}'),
    e('3', 'in', 'text', 'Welcome'),
    e('4', 'in', 'binary', '0102ff', { size: 3 }),
    e('5', 'in', 'event', 'price 12', { event: 'Tick', eventId: '9' }),
    e('6', 'error', 'text', 'Closed badly'),
  ];

  it('keeps only the newest entries', () => {
    expect(LOG_LIMIT).toBe(5000);
    let log: LogEntry[] = [];
    for (let i = 0; i < 12; i++) log = appendLog(log, e(String(i), 'in', 'text', `m${i}`), 5);
    expect(log.map((x) => x.id)).toEqual(['7', '8', '9', '10', '11']);
    const before = log;
    expect(appendLog(log, e('x', 'in', 'text', 'x'), 5)).not.toBe(before);
    expect(before).toHaveLength(5);
  });

  it('filters by text, direction and kind', () => {
    expect(filterLog(entries, {})).toBe(entries);
    expect(filterLog(entries, { dir: 'in' }).map((x) => x.id)).toEqual(['3', '4', '5']);
    expect(filterLog(entries, { text: 'WELCOME' }).map((x) => x.id)).toEqual(['3']);
    expect(filterLog(entries, { text: 'tick' }).map((x) => x.id)).toEqual(['5']);
    expect(filterLog(entries, { dir: 'in', kind: 'binary', text: 'ff' }).map((x) => x.id)).toEqual(['4']);
    expect(filterLog(entries, { dir: 'all', kind: 'all', text: 'closed' }).map((x) => x.id)).toEqual(['6']);
    expect(filterLog(entries, { dir: 'out', text: 'welcome' })).toEqual([]);
  });

  it('exports JSON and text with ISO timestamps', () => {
    const j = JSON.parse(exportLog(entries, 'json'));
    expect(j).toHaveLength(6);
    expect(j[1]).toEqual({ time: '2026-01-02T03:04:05.678Z', direction: 'out', kind: 'json', size: 18, data: '{"op":"subscribe"}' });
    expect(j[3]).toMatchObject({ kind: 'binary', encoding: 'hex', size: 3, data: '0102ff' });
    expect(j[4]).toMatchObject({ kind: 'event', event: 'Tick', id: '9' });
    const lines = exportLog(entries, 'text').split('\n');
    expect(lines[0]).toBe('2026-01-02T03:04:05.678Z  INFO   Connected to ws://host.');
    expect(lines[1]).toBe('2026-01-02T03:04:05.678Z  OUT    json  18 B  {"op":"subscribe"}');
    expect(lines[4]).toBe('2026-01-02T03:04:05.678Z  IN     event:Tick id=9  8 B  price 12');
    expect(lines[5]).toBe('2026-01-02T03:04:05.678Z  ERROR  Closed badly');
  });
});

describe('state', () => {
  it('rebuilds stored state and repairs what is wrong', () => {
    expect(fromStored(undefined)).toMatchObject({ mode: 'ws', via: 'auto', autoReconnect: false, reconnectDelayMs: 1000, maxRetries: 5, sseMethod: 'GET', verifyTls: true, templates: [], draft: { kind: 'text', body: '' } });
    const s = fromStored({
      mode: 'sse', url: 'https://x/events', headers: [{ key: 'A', value: '1' }, null, 'junk'], via: 'sideways', autoReconnect: true,
      reconnectDelayMs: 5, maxRetries: '7', sseMethod: 'post', verifyTls: false, draft: { kind: 'yaml', body: 'hi' },
      templates: [{ name: ' Hello ', kind: 'json', body: '{}' }, { name: 'no body' }],
    });
    expect(s).toMatchObject({ mode: 'sse', url: 'https://x/events', via: 'auto', autoReconnect: true, reconnectDelayMs: 100, maxRetries: 7, sseMethod: 'POST', verifyTls: false, draft: { kind: 'text', body: 'hi' } });
    expect(s.headers.map((h) => [h.key, h.value, h.enabled])).toEqual([['A', '1', true], ['', '', true]]);
    expect(s.templates).toHaveLength(1);
    expect(s.templates[0]).toMatchObject({ name: 'Hello', kind: 'json', body: '{}' });
    const stored = JSON.parse(JSON.stringify(defaultRealtime()));
    expect(fromStored(stored)).toEqual(stored);
    expect(parseSubprotocols(' a, b ,,a')).toEqual(['a', 'b']);
  });

  it('words the status badge', () => {
    expect(statusLabel({ phase: 'idle' })).toBe('Not connected');
    expect(statusLabel({ phase: 'connecting' })).toBe('Connecting');
    expect(statusLabel({ phase: 'connecting', attempt: 2, maxRetries: 5 })).toBe('Connecting (attempt 2/5)');
    expect(statusLabel({ phase: 'open' })).toBe('Open');
    expect(statusLabel({ phase: 'reconnecting', attempt: 2, maxRetries: 5, retryAt: 13_500 }, 10_000)).toBe('Reconnecting in 4 s (attempt 2/5)');
    expect(statusLabel({ phase: 'reconnecting', attempt: 3, maxRetries: 0, retryAt: 10_000 }, 10_000)).toBe('Reconnecting in 0 s (attempt 3)');
    expect(statusLabel({ phase: 'closed', code: 1006 })).toBe('Closed 1006');
    expect(statusLabel({ phase: 'closed' })).toBe('Closed');
  });
});

/* -------------------------------------- direct WebSocket -------------------------------------- */

describe('connect: direct WebSocket', () => {
  it('opens, resolves variables, sends each kind and logs both directions', async () => {
    const r = recorder();
    const h = connect(st({ url: 'ws://{{host}}/chat', subprotocols: 'v2.chat, v1.chat' }), vars, r.handlers, { WebSocket: FakeWS });
    expect(r.status).toMatchObject({ phase: 'connecting', transport: 'direct' });
    const ws = FakeWS.last;
    expect(ws.url).toBe('ws://example.test/chat');
    expect(ws.protocols).toEqual(['v2.chat', 'v1.chat']);
    expect(ws.binaryType).toBe('arraybuffer');
    await expect(h.send('text', 'early')).rejects.toThrow(/Not connected/);

    ws.open('v1.chat');
    expect(h.status).toMatchObject({ phase: 'open', protocol: 'v1.chat' });
    expect(r.log[0]).toMatchObject({ dir: 'info', data: 'Connected to ws://example.test/chat (subprotocol v1.chat).' });

    await h.send('text', 'hello {{name}}');
    await h.send('json', '{ "user": "{{name}}" }');
    await h.send('binary', '01 02 ff');
    expect(ws.sent[0]).toBe('hello Ada');
    expect(ws.sent[1]).toBe('{ "user": "Ada" }');
    expect([...ws.sent[2]]).toEqual([1, 2, 255]);
    await expect(h.send('json', '{ nope')).rejects.toThrow(/not valid JSON/);
    await expect(h.send('binary', 'xyz!')).rejects.toThrow(/neither hex/);
    expect(ws.sent).toHaveLength(3);

    ws.message('plain');
    ws.message('{"ok":true}');
    ws.message(new Uint8Array([0xde, 0xad]).buffer);
    const msgs = r.log.filter((e) => e.dir !== 'info');
    expect(msgs.map((e) => [e.dir, e.kind, e.data, e.size])).toEqual([
      ['out', 'text', 'hello Ada', 9], ['out', 'json', '{ "user": "Ada" }', 17], ['out', 'binary', '0102ff', 3],
      ['in', 'text', 'plain', 5], ['in', 'json', '{"ok":true}', 11], ['in', 'binary', 'dead', 2],
    ]);
    expect(new Set(r.log.map((e) => e.id)).size).toBe(r.log.length);

    await expect(h.ping()).rejects.toThrow(/Browsers cannot send WebSocket pings/);
    expect(() => h.close(1005)).toThrow(/1000 or between 3000 and 4999/);
    h.close(4000, 'bye');
    expect(ws.closedWith).toEqual({ code: 4000, reason: 'bye' });
    expect(h.status).toMatchObject({ phase: 'closed', code: 4000 });
    expect(r.log[r.log.length - 1].data).toBe('Closed 4000 (application code): bye.');
  });

  it('turns an http address into ws, and refuses a bad address or subprotocol without connecting', () => {
    const r = recorder();
    connect(st({ url: 'https://example.test/x' }), vars, r.handlers, { WebSocket: FakeWS });
    expect(FakeWS.last.url).toBe('wss://example.test/x');
    connect(st({ url: 'example.test:9000/x' }), vars, r.handlers, { WebSocket: FakeWS });
    expect(FakeWS.last.url).toBe('ws://example.test:9000/x');
    const n = FakeWS.all.length;
    for (const bad of [st({ url: '  ' }), st({ url: 'ftp://x/y' }), st({ subprotocols: 'has space' })]) {
      const h = connect(bad, vars, r.handlers, { WebSocket: FakeWS });
      expect(h.status.phase).toBe('closed');
      expect(h.status.error).toBeTruthy();
    }
    expect(FakeWS.all).toHaveLength(n);
  });

  it('says what little a browser reveals when the socket never opens', () => {
    const r = recorder();
    const h = connect(st(), vars, r.handlers, { WebSocket: FakeWS });
    FakeWS.last.drop(1006);
    expect(h.status).toMatchObject({ phase: 'closed', code: 1006 });
    expect(h.status.error).toMatch(/Browsers do not say why/);
    expect(r.log.filter((e) => e.dir === 'error')).toHaveLength(1);
  });

  it('warns that headers are dropped when the user insists on direct', () => {
    const r = recorder();
    connect(st({ via: 'direct', headers: [row('Authorization', 'x')] }), vars, r.handlers, { WebSocket: FakeWS });
    expect(r.log[0].data).toMatch(/the 1 header is not sent/);
    expect(r.status.warning).toMatch(/not sent/);
  });
});

/* ------------------------------------------ reconnect ------------------------------------------ */

describe('connect: auto-reconnect', () => {
  it('backs off 1 s, 2 s, 4 s, resets after an open and gives up at the limit', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const r = recorder();
    const h = connect(st({ autoReconnect: true, reconnectDelayMs: 1000, maxRetries: 3 }), vars, r.handlers, { WebSocket: FakeWS });
    FakeWS.last.open();
    FakeWS.last.drop(1006);
    expect(h.status).toMatchObject({ phase: 'reconnecting', attempt: 1, maxRetries: 3, retryAt: 1_001_000, code: 1006 });
    expect(statusLabel(h.status, Date.now())).toBe('Reconnecting in 1 s (attempt 1/3)');
    vi.advanceTimersByTime(999);
    expect(FakeWS.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWS.all).toHaveLength(2);
    expect(h.status).toMatchObject({ phase: 'connecting', attempt: 1 });

    FakeWS.last.drop(1006); // never opened
    expect(h.status).toMatchObject({ phase: 'reconnecting', attempt: 2 });
    expect(h.status.retryAt! - Date.now()).toBe(2000);
    vi.advanceTimersByTime(2000);
    expect(FakeWS.all).toHaveLength(3);

    FakeWS.last.open(); // success resets the count
    expect(h.status).toMatchObject({ phase: 'open' });
    FakeWS.last.drop(1011, 'boom');
    expect(h.status).toMatchObject({ phase: 'reconnecting', attempt: 1 });
    expect(h.status.retryAt! - Date.now()).toBe(1000);
    expect(r.log.some((e) => e.data === 'Closed 1011 (server error): boom.')).toBe(true);

    for (const wait of [1000, 2000, 4000]) { vi.advanceTimersByTime(wait); FakeWS.last.drop(1006); }
    expect(FakeWS.all).toHaveLength(6);
    expect(h.status).toMatchObject({ phase: 'closed', code: 1006 });
    expect(r.log.some((e) => e.data === 'Gave up after 3 retries.')).toBe(true);
    vi.advanceTimersByTime(120_000);
    expect(FakeWS.all).toHaveLength(6);
  });

  it('never reconnects after the user closes, including while a retry is pending', () => {
    vi.useFakeTimers();
    const r = recorder();
    const a = connect(st({ autoReconnect: true }), vars, r.handlers, { WebSocket: FakeWS });
    FakeWS.last.open();
    a.close();
    expect(a.status).toMatchObject({ phase: 'closed', code: 1000 });
    vi.advanceTimersByTime(60_000);
    expect(FakeWS.all).toHaveLength(1);

    const b = connect(st({ autoReconnect: true }), vars, r.handlers, { WebSocket: FakeWS });
    FakeWS.last.open();
    FakeWS.last.drop(1006);
    expect(b.status.phase).toBe('reconnecting');
    b.close();
    expect(b.status.phase).toBe('closed');
    vi.advanceTimersByTime(60_000);
    expect(FakeWS.all).toHaveLength(2);
    expect(r.log[r.log.length - 1].data).toBe('Reconnecting stopped.');
  });

  it('does not reconnect when auto-reconnect is off, and has no limit when retries is 0', () => {
    vi.useFakeTimers();
    const r = recorder();
    const off = connect(st(), vars, r.handlers, { WebSocket: FakeWS });
    FakeWS.last.open(); FakeWS.last.drop(1006);
    expect(off.status.phase).toBe('closed');
    vi.advanceTimersByTime(60_000);
    expect(FakeWS.all).toHaveLength(1);

    const forever = connect(st({ autoReconnect: true, reconnectDelayMs: 100, maxRetries: 0 }), vars, r.handlers, { WebSocket: FakeWS });
    for (let i = 0; i < 15; i++) { FakeWS.last.drop(1006); vi.advanceTimersByTime(30_000); }
    expect(FakeWS.all).toHaveLength(17);
    expect(forever.status.phase).toBe('connecting');
    forever.close();
  });
});

/* ---------------------------------------- backend relay ---------------------------------------- */

describe('connect: WebSocket through the backend relay', () => {
  const BASE = 'http://backend.test/api/studio/http/realtime';
  function relay() {
    const calls: { url: string; method: string; body: any }[] = [];
    const events = liveBody();
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url === `${BASE}/ws/open`) return json({ id: 'abc', status: 101, protocol: 'v1', headers: [['upgrade', 'websocket']] });
      if (url === `${BASE}/ws/abc/events`) return new Response(events.stream, { status: 200 });
      if (url === `${BASE}/ws/abc/close`) { events.json({ type: 'closed', at: 5, code: 1000, reason: '' }); events.end(); return json({ ok: true }); }
      return json({ ok: true });
    });
    return { calls, events, fetch };
  }
  const state = () => st({ url: 'wss://{{host}}/feed', headers: [row('Authorization', 'Bearer {{token}}'), row('X-Off', 'no', false)], subprotocols: 'v1', verifyTls: false });

  it('opens with headers, streams events, sends, pings and closes', async () => {
    const { calls, events, fetch } = relay();
    const r = recorder();
    const h = connect(state(), vars, r.handlers, { fetch, backendUrl: 'http://backend.test', WebSocket: FakeWS });
    expect(r.status).toMatchObject({ phase: 'connecting', transport: 'backend' });
    expect(r.status.reason).toMatch(/browsers cannot set headers/);
    await settle();
    expect(calls[0]).toEqual({ url: `${BASE}/ws/open`, method: 'POST', body: { url: 'wss://example.test/feed', headers: { Authorization: 'Bearer abc' }, subprotocols: ['v1'], verify_tls: false, timeout: 30 } });
    expect(h.status).toMatchObject({ phase: 'open', protocol: 'v1', transport: 'backend' });
    expect(FakeWS.all).toHaveLength(0);

    events.json({ type: 'message', at: 1700000000000, kind: 'text', data: '{"hello":1}', size: 11 });
    events.push('{"type":"message","at":1700000000001,"kind":"binary","da');
    events.push('ta":"AQL/","size":3}\n{"type":"keepalive"}\n{"type":"ping","at":3,"size":2}\n');
    await settle();
    const incoming = r.log.filter((e) => e.dir === 'in');
    expect(incoming.map((e) => [e.kind, e.data, e.size, e.at])).toEqual([['json', '{"hello":1}', 11, 1700000000000], ['binary', '0102ff', 3, 1700000000001]]);
    expect(r.log.some((e) => e.data === 'Ping received (2 B) and answered.')).toBe(true);

    await h.send('text', 'hi {{name}}');
    await h.send('binary', 'base64:AQID');
    await h.ping();
    expect(calls.slice(2).map((c) => [c.url.replace(BASE, ''), c.body])).toEqual([
      ['/ws/abc/send', { kind: 'text', data: 'hi Ada' }], ['/ws/abc/send', { kind: 'binary', data: 'AQID' }], ['/ws/abc/ping', { data: '' }],
    ]);

    h.close(1000, 'done');
    await settle();
    expect(calls[calls.length - 1]).toMatchObject({ url: `${BASE}/ws/abc/close`, body: { code: 1000, reason: 'done' } });
    expect(h.status).toMatchObject({ phase: 'closed', code: 1000 });
    expect(r.log[r.log.length - 1].data).toBe('Closed 1000 (normal closure).');
  });

  it('reports a refused handshake with the upstream status and retries it when asked to', async () => {
    const timers: { fn: () => void; ms: number }[] = [];
    const fetch = vi.fn(async () => json({ detail: { message: 'The server refused the WebSocket handshake with HTTP 401.', status: 401, headers: [] } }, 502));
    const r = recorder();
    const h = connect({ ...state(), autoReconnect: true, reconnectDelayMs: 500, maxRetries: 1 }, vars, r.handlers,
      { fetch, backendUrl: 'http://backend.test', setTimeout: (fn, ms) => timers.push({ fn, ms }), clearTimeout: () => {} });
    await settle();
    expect(h.status).toMatchObject({ phase: 'reconnecting', attempt: 1, code: 401, error: 'The server refused the WebSocket handshake with HTTP 401.' });
    expect(timers.map((t) => t.ms)).toEqual([500]);
    timers[0].fn();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(h.status).toMatchObject({ phase: 'closed', code: 401 });
  });

  it('a send the backend rejects is reported and not logged as sent', async () => {
    const { events, fetch } = relay();
    fetch.mockImplementationOnce(fetch.getMockImplementation()!).mockImplementationOnce(fetch.getMockImplementation()!)
      .mockImplementationOnce(async () => json({ detail: 'The connection is closed.' }, 409));
    const r = recorder();
    const h = connect(state(), vars, r.handlers, { fetch, backendUrl: 'http://backend.test' });
    await settle();
    await expect(h.send('text', 'x')).rejects.toThrow('The connection is closed.');
    expect(r.log.filter((e) => e.dir === 'out')).toHaveLength(0);
    events.end();
    await settle();
    expect(h.status).toMatchObject({ phase: 'closed', code: 1006, error: 'The connection to the Devvy backend was lost.' });
  });

  it('when the backend has no relay route yet: automatic falls back to direct, backend-only says to restart', async () => {
    const fetch = vi.fn(async () => json({ detail: 'Not Found' }, 404));
    const a = recorder();
    const auto = connect(state(), vars, a.handlers, { fetch, backendUrl: 'http://backend.test', WebSocket: FakeWS });
    await settle();
    expect(FakeWS.all).toHaveLength(1);
    expect(FakeWS.last.url).toBe('wss://example.test/feed');
    expect(auto.status).toMatchObject({ phase: 'connecting', transport: 'direct' });
    expect(a.log[0].data).toBe(`${RESTART_TEXT} Connecting directly from the browser instead. Headers are not sent: browsers cannot set them on a WebSocket.`);
    FakeWS.last.open();
    expect(auto.status.phase).toBe('open');

    const b = recorder();
    const only = connect({ ...state(), via: 'backend', autoReconnect: true }, vars, b.handlers, { fetch, backendUrl: 'http://backend.test', WebSocket: FakeWS });
    await settle();
    expect(only.status).toMatchObject({ phase: 'closed', needsRestart: true });
    expect(only.status.error).toContain(RESTART_TEXT);
    expect(FakeWS.all).toHaveLength(1);

    const c = recorder();
    const known = connect({ ...state(), via: 'backend' }, vars, c.handlers, { fetch, backendUp: 'no-route', WebSocket: FakeWS });
    expect(known.status).toMatchObject({ phase: 'closed', needsRestart: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('when the backend is not running: automatic falls back, backend-only says to start it', async () => {
    const fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const a = recorder();
    connect(state(), vars, a.handlers, { fetch, backendUrl: 'http://backend.test', WebSocket: FakeWS });
    await settle();
    expect(FakeWS.all).toHaveLength(1);
    expect(a.log[0].data).toMatch(/not running at http:\/\/backend\.test\. Connecting directly/);
    const b = recorder();
    const only = connect({ ...state(), via: 'backend' }, vars, b.handlers, { fetch, backendUrl: 'http://backend.test', WebSocket: FakeWS });
    await settle();
    expect(only.status.error).toMatch(/not running at http:\/\/backend\.test\. Start it/);
  });

  it('probeRelay tells running, restart needed and not running apart', async () => {
    expect(await probeRelay(async () => json({ websocket: true }), 'http://b')).toBe(true);
    expect(await probeRelay(async () => json({ detail: 'Not Found' }, 404), 'http://b')).toBe('no-route');
    expect(await probeRelay(async () => { throw new TypeError('x'); }, 'http://b')).toBe(false);
  });
});

/* --------------------------------------------- SSE --------------------------------------------- */

describe('connect: Server-Sent Events', () => {
  const sse = (patch: Partial<RealtimeState> = {}) => st({ mode: 'sse', url: 'https://{{host}}/events', ...patch });
  const streamResponse = (body: ReadableStream<Uint8Array>, type = 'text/event-stream; charset=utf-8', status = 200) => new Response(body, { status, headers: { 'Content-Type': type } });

  it('direct: reads events with fetch, honours retry and resumes with Last-Event-ID', async () => {
    const timers: { fn: () => void; ms: number }[] = [];
    const bodies = [liveBody(), liveBody()];
    const seen: { url: string; init: RequestInit }[] = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => { seen.push({ url, init: init! }); return streamResponse(bodies[seen.length - 1].stream); });
    const r = recorder();
    const h = connect(sse({ autoReconnect: true, reconnectDelayMs: 1000, maxRetries: 5 }), vars, r.handlers,
      { fetch, setTimeout: (fn, ms) => timers.push({ fn, ms }), clearTimeout: () => {} });
    expect(r.status).toMatchObject({ phase: 'connecting', transport: 'direct' });
    await settle();
    expect(seen[0].url).toBe('https://example.test/events');
    expect(seen[0].init).toMatchObject({ method: 'GET', headers: { Accept: 'text/event-stream' }, cache: 'no-store' });
    expect(seen[0].init.body).toBeUndefined();
    expect(h.status.phase).toBe('open');

    bodies[0].push('retry: 250\n: keep-alive\n\nevent: price\nid: 41\ndata: {"p":');
    bodies[0].push('1}\n\ndata: plain\n\n');
    await settle();
    const events = r.log.filter((e) => e.dir === 'in');
    expect(events.map((e) => [e.kind, e.event, e.eventId, e.data, e.size])).toEqual([['event', 'price', '41', '{"p":1}', 7], ['event', 'message', '41', 'plain', 5]]);
    expect(r.log.some((e) => e.data === 'The server set the reconnect delay to 250 ms.')).toBe(true);
    expect(r.log.some((e) => e.data === 'Comment: keep-alive')).toBe(true);
    await expect(h.send('text', 'x')).rejects.toThrow(SSE_ONE_WAY);

    bodies[0].end();
    await settle();
    expect(h.status).toMatchObject({ phase: 'reconnecting', attempt: 1 });
    expect(timers.map((t) => t.ms)).toEqual([250]);
    timers[0].fn();
    await settle();
    expect((seen[1].init.headers as Record<string, string>)['Last-Event-ID']).toBe('41');
    expect(h.status.phase).toBe('open');
    h.close();
    await settle();
    expect(h.status.phase).toBe('closed');
    expect(timers).toHaveLength(1);
  });

  it('direct: sends method, body and headers, and explains an answer that is not a stream', async () => {
    const seen: RequestInit[] = [];
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => { seen.push(init!); return new Response('{"error":"no"}', { status: 403, statusText: 'Forbidden', headers: { 'Content-Type': 'application/json' } }); });
    const r = recorder();
    const h = connect(sse({ via: 'direct', sseMethod: 'POST', sseBody: '{"q":"{{name}}"}', headers: [row('X-Key', '{{token}}')], autoReconnect: true }), vars, r.handlers, { fetch });
    await settle();
    expect(seen[0]).toMatchObject({ method: 'POST', body: '{"q":"Ada"}', headers: { 'X-Key': 'abc', Accept: 'text/event-stream' } });
    expect(h.status).toMatchObject({ phase: 'closed', code: 403 });
    expect(h.status.error).toBe('The server answered 403 Forbidden, not an event stream.\n{"error":"no"}');

    const html = vi.fn(async () => new Response('<p>hi</p>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    const h2 = connect(sse(), vars, recorder().handlers, { fetch: html });
    await settle();
    expect(h2.status.error).toMatch(/content type text\/html, not text\/event-stream/);

    const cors = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const h3 = connect(sse(), vars, recorder().handlers, { fetch: cors });
    await settle();
    expect(h3.status.error).toMatch(/CORS/);
  });

  it('relay: posts the request to the backend and reads its event lines', async () => {
    const body = liveBody();
    const calls: any[] = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => { calls.push({ url, body: JSON.parse(String(init!.body)) }); return new Response(body.stream, { status: 200 }); });
    const r = recorder();
    const h = connect(sse({ headers: [row('Authorization', 'Bearer {{token}}')], verifyTls: false }), vars, r.handlers, { fetch, backendUrl: 'http://backend.test' });
    await settle();
    expect(calls[0]).toEqual({ url: 'http://backend.test/api/studio/http/realtime/sse', body: { url: 'https://example.test/events', method: 'GET', headers: { Authorization: 'Bearer abc' }, body: null, verify_tls: false, last_event_id: null } });
    expect(h.status).toMatchObject({ phase: 'connecting', transport: 'backend' });
    body.json({ type: 'open', ok: true, status: 200, headers: [] });
    body.json({ type: 'retry', retry: 900 });
    body.json({ type: 'comment', text: 'hi' });
    body.json({ type: 'event', event: 'tick', data: 'one\ntwo', id: '3', retry: 900, at: 1700000000000 });
    await settle();
    expect(h.status.phase).toBe('open');
    expect(r.log.filter((e) => e.dir === 'in')).toMatchObject([{ kind: 'event', event: 'tick', eventId: '3', data: 'one\ntwo', at: 1700000000000 }]);
    body.json({ type: 'closed' });
    body.end();
    await settle();
    expect(h.status.phase).toBe('closed');
    expect(r.log[r.log.length - 1].data).toBe('The server ended the stream.');
  });

  it('relay: shows the upstream body when the answer is not a stream, and falls back on a 404', async () => {
    const fetch = vi.fn(async () => new Response(`${JSON.stringify({ type: 'open', ok: false, status: 500, message: 'The server answered 500 Internal Server Error, not an event stream.', body: 'stack trace' })}\n{"type":"closed"}\n`, { status: 200 }));
    const h = connect(sse({ via: 'backend', autoReconnect: true }), vars, recorder().handlers, { fetch, backendUrl: 'http://backend.test' });
    await settle();
    expect(h.status).toMatchObject({ phase: 'closed', code: 500, error: 'The server answered 500 Internal Server Error, not an event stream.\nstack trace' });

    const body = liveBody();
    const mixed = vi.fn(async (url: string) => (url.includes('/realtime/') ? json({ detail: 'Not Found' }, 404) : streamResponse(body.stream)));
    const r = recorder();
    const h2 = connect(sse({ headers: [row('X-A', '1')] }), vars, r.handlers, { fetch: mixed, backendUrl: 'http://backend.test' });
    await settle();
    expect(mixed.mock.calls.map((c) => c[0])).toEqual(['http://backend.test/api/studio/http/realtime/sse', 'https://example.test/events']);
    expect(h2.status).toMatchObject({ phase: 'open', transport: 'direct' });
    expect(r.log[0].data).toContain(RESTART_TEXT);
    h2.close();
  });
});

/* ------------------------------------------- sessions ------------------------------------------- */

describe('sessionFor', () => {
  it('keeps one connection and a bounded log per tab', () => {
    const s = sessionFor('tab-a');
    expect(sessionFor('tab-a')).toBe(s);
    expect(sessionFor('tab-b')).not.toBe(s);
    let seen = 0;
    const off = s.subscribe(() => { seen += 1; });
    s.connect(st(), vars, { WebSocket: FakeWS });
    expect(s.status.phase).toBe('connecting');
    const first = FakeWS.last;
    first.open();
    for (let i = 0; i < LOG_LIMIT + 10; i++) first.message(`m${i}`);
    expect(s.log).toHaveLength(LOG_LIMIT);
    expect(s.dropped).toBe(11);
    expect(s.log[s.log.length - 1].data).toBe(`m${LOG_LIMIT + 9}`);
    expect(seen).toBeGreaterThan(LOG_LIMIT);

    // Connecting again closes the old socket; its late events no longer reach the log.
    s.connect(st(), vars, { WebSocket: FakeWS });
    expect(first.closedWith).toEqual({ code: 1000, reason: '' });
    const n = s.log.length;
    first.message('late');
    expect(s.log.length).toBe(n);
    FakeWS.last.open();
    s.disconnect();
    expect(s.status.phase).toBe('closed');
    s.clearLog();
    expect(s.log).toEqual([]);
    expect(s.dropped).toBe(0);
    off();
    dropSession('tab-a'); dropSession('tab-b');
    expect(sessionFor('tab-a')).not.toBe(s);
    dropSession('tab-a');
  });
});

/* -------------------------------------------- screen -------------------------------------------- */

describe('RestRealtime screen', () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  let now: RealtimeState;
  const wait = (ms = 90) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const text = () => host!.textContent ?? '';
  const button = (label: string) => [...host!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
  const tab = (label: string) => [...host!.querySelectorAll('[role="tab"]')].find((b) => b.textContent?.trim().startsWith(label)) as HTMLElement | undefined;
  const click = async (el: Element | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(); };
  const type = async (el: Element | null | undefined, value: string) => {
    expect(el).toBeTruthy();
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value); el!.dispatchEvent(new Event('input', { bubbles: true })); });
  };

  async function mount(initial: RealtimeState, tabId: string) {
    function Wrap() {
      const [state, setState] = useState(initial);
      now = state;
      return createElement(Tooltip.Provider, null, createElement(RestRealtime as any, { state, onChange: setState, resolve: vars, theme: 'devvy-dark', tabId }));
    }
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(createElement(Wrap)); });
    await wait();
  }
  afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); root = null; host = null; });

  it('connects, sends, lists and filters messages, saves a template, and keeps the log across a remount', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ websocket: true, sse: true })));
    vi.stubGlobal('WebSocket', FakeWS);
    await mount(st({ url: 'ws://{{host}}/echo' }), 'screen-1');
    expect(host!.querySelector('[data-testid="realtime-status"]')!.textContent).toBe('Not connected');
    expect(host!.querySelector('[data-testid="realtime-transport"]')!.textContent).toMatch(/Direct\. Direct from the browser: no headers are set/);
    expect(button('Send')!.disabled).toBe(true);

    await click(button('Connect'));
    expect(FakeWS.last.url).toBe('ws://example.test/echo');
    expect(host!.querySelector('[data-testid="realtime-status"]')!.textContent).toBe('Connecting');
    await act(async () => { FakeWS.last.open(); });
    await wait();
    expect(host!.querySelector('[data-testid="realtime-status"]')!.textContent).toBe('Open');
    expect(button('Disconnect')).toBeTruthy();

    await type(host!.querySelector('[data-testid="editor"]'), 'hello {{name}}');
    expect(now.draft.body).toBe('hello {{name}}');
    await click(button('Send'));
    expect(FakeWS.last.sent).toEqual(['hello Ada']);
    await act(async () => { FakeWS.last.message('{"reply":"hi"}'); FakeWS.last.message(new Uint8Array([1, 2]).buffer); });
    await wait();
    expect(host!.querySelectorAll('[data-dir="out"]')).toHaveLength(1);
    expect(host!.querySelectorAll('[data-dir="in"]')).toHaveLength(2);
    expect(host!.querySelector('[data-testid="realtime-count"]')!.textContent).toBe('4 entries');

    // Expanding a JSON message shows it pretty-printed.
    await click(host!.querySelector('[data-dir="in"] [role="button"]')!);
    expect(host!.querySelector('[data-dir="in"] pre')!.textContent).toBe('{\n  "reply": "hi"\n}');

    await type(host!.querySelector('input[aria-label="Filter the log"]'), 'reply');
    await wait();
    expect(host!.querySelectorAll('[data-dir]')).toHaveLength(1);
    expect(host!.querySelector('[data-testid="realtime-count"]')!.textContent).toBe('1 of 4');
    await type(host!.querySelector('input[aria-label="Filter the log"]'), '');

    // JSON kind: an invalid body is refused with a plain message and nothing is sent.
    await click(tab('JSON'));
    expect(now.draft.kind).toBe('json');
    await type(host!.querySelector('[data-testid="editor"]'), '{ bad');
    await click(button('Send'));
    expect(text()).toMatch(/The message is not valid JSON/);
    expect(FakeWS.last.sent).toHaveLength(1);

    // Ctrl+Enter sends too.
    await type(host!.querySelector('[data-testid="editor"]'), '{"a":1}');
    await act(async () => { host!.querySelector('[data-testid="editor"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); });
    await wait();
    expect(FakeWS.last.sent).toEqual(['hello Ada', '{"a":1}']);

    await click(tab('Templates'));
    await type(host!.querySelector('input[aria-label="Template name"]'), 'Subscribe');
    await click(button('Save current message'));
    expect(now.templates).toMatchObject([{ name: 'Subscribe', kind: 'json', body: '{"a":1}' }]);
    await click(tab('Message'));
    await click(tab('Text'));
    await type(host!.querySelector('[data-testid="editor"]'), 'other');
    await click(tab('Templates'));
    await click(button('Load'));
    expect(now.draft).toEqual({ kind: 'json', body: '{"a":1}' });
    await click(tab('Templates'));
    await click(button('Delete template'));
    expect(now.templates).toEqual([]);

    // Leaving the tab and coming back: the connection and log are still there.
    await act(async () => { root!.unmount(); });
    host!.remove();
    expect(FakeWS.last.closedWith).toBeNull();
    await mount(now, 'screen-1');
    expect(host!.querySelector('[data-testid="realtime-status"]')!.textContent).toBe('Open');
    expect(host!.querySelectorAll('[data-dir="in"]')).toHaveLength(2);

    await click(button('Disconnect'));
    expect(FakeWS.last.closedWith).toEqual({ code: 1000, reason: '' });
    expect(host!.querySelector('[data-testid="realtime-status"]')!.textContent).toBe('Closed 1000');
    await click(button('Clear log'));
    expect(text()).toMatch(/Nothing yet/);
    dropSession('screen-1');
  });

  it('says to restart the backend when the relay route is missing, and offers the direct transport', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ detail: 'Not Found' }, 404)));
    vi.stubGlobal('WebSocket', FakeWS);
    await mount(st({ via: 'backend', headers: [row('Authorization', 'Bearer x')] }), 'screen-2');
    expect(text()).toContain('Restart the Devvy backend to load this feature');
    expect(host!.querySelector('[data-testid="realtime-transport"]')!.textContent).toMatch(/Backend relay/);
    await click(button('Connect'));
    expect(FakeWS.all).toHaveLength(0);
    expect(host!.querySelector('[data-testid="realtime-status"]')!.textContent).toBe('Closed');

    await click(button('Use the direct browser transport'));
    expect(now.via).toBe('direct');
    expect(text()).toMatch(/the 1 header is not sent/);
    await click(button('Connect'));
    expect(FakeWS.all).toHaveLength(1);
    await click(button('Cancel'));
    dropSession('screen-2');
  });

  it('SSE mode: has no send box, offers a body for POST, and lists events from a direct stream', async () => {
    const body = liveBody();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('/realtime/engine') ? json({ sse: true }) : new Response(body.stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))));
    await mount(st({ mode: 'sse', url: 'https://example.test/events' }), 'screen-3');
    expect(button('Send')).toBeUndefined();
    expect(tab('Templates')).toBeUndefined();
    expect(text()).toMatch(/A GET request opens the stream/);
    await click(tab('Settings'));
    expect(text()).toMatch(/resumes with Last-Event-ID/);
    expect(text()).not.toMatch(/Subprotocols/);

    await click(button('Connect'));
    await wait();
    expect(host!.querySelector('[data-testid="realtime-status"]')!.textContent).toBe('Open');
    await act(async () => { body.push('event: tick\ndata: {"n":1}\n\n'); });
    await wait();
    const rowEl = host!.querySelector('[data-dir="in"]')!;
    expect(rowEl.textContent).toMatch(/tick/);
    expect(rowEl.textContent).toMatch(/\{"n":1\}/);
    await click(button('Disconnect'));
    expect(host!.querySelector('[data-testid="realtime-status"]')!.textContent).toBe('Closed');

    await click(tab('WebSocket'));
    expect(now.mode).toBe('ws');
    await click(tab('Message'));
    expect(button('Send')).toBeTruthy();
    dropSession('screen-3');
  });
});
