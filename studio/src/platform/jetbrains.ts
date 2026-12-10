/**
 * The app inside a JetBrains IDE (IntelliJ IDEA, PyCharm, WebStorm, GoLand…): the Devvy Studio
 * plugin (jetbrains/) shows it in a tool window with JCEF (an embedded Chromium).
 *
 * The plugin speaks the same messages as the VS Code extension (platform/host.ts,
 * extension/src/protocol.ts); only the channel differs:
 * - page → plugin: `window.__devvyJbPost(json)`, a function the plugin's message router binds in the
 *   page (jetbrains/src/main/kotlin/.../bridge). It answers only the main frame of its own origin.
 * - plugin → page: the plugin runs `window.__devvyJbReceive(json)`, which hands the message to the
 *   page as a `message` event, the way a VS Code webview receives one.
 * Messages are JSON, so bytes (files) travel as `{"$bytes": "<base64>"}` both ways.
 *
 * Two ways the page is loaded:
 * - Bundled (the default): the plugin serves the built app from its jar on its own origin and puts
 *   `window.__DEVVY_HOST__ = { kind: 'jetbrains', … }` and the bridge in index.html before the app.
 * - Hosted (optional, a company's server): the plugin opens the server's page with
 *   `?devvy-host=jetbrains` and binds the bridge once the page has started loading. Messages wait in a
 *   queue until it is there; if it never comes (the page was opened in a plain browser), requests fail
 *   after a while instead of waiting for ever.
 */

export const BYTES_KEY = '$bytes';
/** How long a hosted page waits for the plugin's bridge before requests give up. */
export const BRIDGE_WAIT_MS = 15_000;

type PostFn = (json: string) => void;
declare global {
  interface Window {
    __devvyJbPost?: PostFn;
    __devvyJbReceive?: (json: string) => void;
  }
}

// ---- bytes ↔ JSON ----

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** A message ready for JSON: every Uint8Array / ArrayBuffer / typed array becomes `{"$bytes": base64}`. */
export function encodeMessage(v: unknown, depth = 0): unknown {
  if (depth > 64) return null;
  if (v instanceof Uint8Array) return { [BYTES_KEY]: toBase64(v) };
  if (v instanceof ArrayBuffer) return { [BYTES_KEY]: toBase64(new Uint8Array(v)) };
  if (ArrayBuffer.isView(v)) return { [BYTES_KEY]: toBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
  if (Array.isArray(v)) return v.map((x) => encodeMessage(x, depth + 1));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined && typeof x !== 'function') out[k] = encodeMessage(x, depth + 1);
    return out;
  }
  return v;
}

/** The other way: `{"$bytes": base64}` back to a Uint8Array. */
export function decodeMessage(v: unknown, depth = 0): unknown {
  if (depth > 64) return null;
  if (Array.isArray(v)) return v.map((x) => decodeMessage(x, depth + 1));
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o);
    if (keys.length === 1 && keys[0] === BYTES_KEY && typeof o[BYTES_KEY] === 'string') return fromBase64(o[BYTES_KEY] as string);
    const out: Record<string, unknown> = {};
    for (const k of keys) out[k] = decodeMessage(o[k], depth + 1);
    return out;
  }
  return v;
}

// ---- the channel ----

export interface JetBrainsChannel { postMessage(msg: unknown): void; getState(): unknown }

/**
 * The page's side of the bridge. `win` is the window (tests pass their own). Posting before the
 * plugin has bound `__devvyJbPost` queues the message; after BRIDGE_WAIT_MS without it, queued
 * requests are answered with an error so nothing waits for ever.
 */
export function jetbrainsChannel(win: Window = window, waitMs = BRIDGE_WAIT_MS): JetBrainsChannel {
  let queue: string[] = [];
  let gaveUp = false;
  const fail = (json: string) => {
    try {
      const m = JSON.parse(json) as { type?: string; id?: string };
      if (m.type === 'request' && typeof m.id === 'string') {
        win.dispatchEvent(new MessageEvent('message', { data: { type: 'reply', id: m.id, ok: false, error: 'Devvy Studio is not running inside the IDE plugin.' } }));
      }
    } catch { /* not ours */ }
  };
  const flush = () => {
    const post = win.__devvyJbPost;
    if (!post) return false;
    const q = queue; queue = [];
    q.forEach((m) => post(m));
    return true;
  };
  win.__devvyJbReceive = (json: string) => {
    let data: unknown;
    try { data = decodeMessage(JSON.parse(json)); } catch { return; }
    win.dispatchEvent(new MessageEvent('message', { data }));
  };
  if (!win.__devvyJbPost) {
    const started = Date.now();
    const timer = setInterval(() => {
      if (flush()) { clearInterval(timer); return; }
      if (Date.now() - started >= waitMs) { clearInterval(timer); gaveUp = true; const q = queue; queue = []; q.forEach(fail); }
    }, 50);
  }
  return {
    postMessage(msg: unknown) {
      const json = JSON.stringify(encodeMessage(msg));
      if (win.__devvyJbPost) { if (queue.length) flush(); win.__devvyJbPost(json); return; }
      if (gaveUp) { queueMicrotask(() => fail(json)); return; }
      queue.push(json);
    },
    getState: () => ({}),
  };
}

/** `?devvy-host=jetbrains` on a hosted page the plugin opened (hosted mode only). */
export function hostedJetbrainsConfig(search: string, hosted: boolean): { kind: 'jetbrains'; view: 'panel'; hosted: true } | undefined {
  if (!hosted) return undefined;
  try { return new URLSearchParams(search).get('devvy-host') === 'jetbrains' ? { kind: 'jetbrains', view: 'panel', hosted: true } : undefined; } catch { return undefined; }
}
