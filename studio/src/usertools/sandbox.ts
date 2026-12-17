/**
 * Runs user-written tool code away from the app.
 *
 * The code runs in a Worker created inside a sandboxed, origin-less iframe whose
 * content security policy blocks all network access unless the tool was granted it.
 * It cannot reach the app's DOM, storage, variables it was not given, or files.
 * A run that takes too long is terminated.
 */
import { setFrameHtml } from '~/lib/frameHtml';

export interface SandboxInput {
  input: string; options: Record<string, unknown>; vars: Record<string, string>;
  /** An HTTP tool's reply, for its post-processing step (usertools/http.ts). */
  response?: unknown;
}

/** What the frame may connect to: nothing, anything (your own tools), or only the hosts a plugin declared. */
export function connectSrc(allowNetwork: boolean, only?: { hosts: string[]; local: boolean }): string {
  if (!allowNetwork) return "'none'";
  if (!only) return 'https: http:';
  const list = [...only.hosts.filter((h) => /^[a-z0-9.-]+$/.test(h)).map((h) => `https://${h}`), ...(only.local ? ['http://localhost:*', 'http://127.0.0.1:*'] : [])];
  return list.length ? list.join(' ') : "'none'";
}

const frameDoc = (connect: string) => `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src ${connect};">
</head><body><script>
const workerSrc = \`
self.onmessage = async (e) => {
  const { code, input, options, vars, response } = e.data;
  const logs = [];
  const fmt = (a) => a.map((x) => { try { return typeof x === 'string' ? x : JSON.stringify(x); } catch { return String(x); } }).join(' ');
  const console = { log: (...a) => logs.push(fmt(a)), info: (...a) => logs.push(fmt(a)), warn: (...a) => logs.push('warn: ' + fmt(a)), error: (...a) => logs.push('error: ' + fmt(a)) };
  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    const fn = new AsyncFunction('input', 'options', 'vars', 'console', 'response', code);
    const value = await fn(input, options, vars, console, response);
    let out;
    if (typeof value === 'string') out = { text: value, json: false };
    else if (value === undefined) out = { text: '', json: false };
    else out = { text: JSON.stringify(value, null, 2), json: true };
    self.postMessage({ ok: true, ...out, logs });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err && err.message || err), logs });
  }
};\`;
window.addEventListener('message', (e) => {
  const { id, payload, timeout } = e.data || {};
  if (!id) return;
  const url = URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' }));
  const w = new Worker(url);
  const done = (msg) => { clearTimeout(t); w.terminate(); URL.revokeObjectURL(url); parent.postMessage({ id, ...msg }, '*'); };
  const t = setTimeout(() => done({ ok: false, error: 'Stopped: the tool ran longer than ' + Math.round(timeout / 1000) + ' seconds.', logs: [] }), timeout);
  w.onmessage = (m) => done(m.data);
  w.onerror = (m) => done({ ok: false, error: String(m.message || 'The tool code could not start.'), logs: [] });
  w.postMessage(payload);
});
parent.postMessage({ ready: true }, '*');
</script></body></html>`;

export interface SandboxResult { ok: boolean; text?: string; json?: boolean; error?: string; logs: string[] }

export function runUserCode(code: string, data: SandboxInput, opts: { allowNetwork?: boolean; /** Only these hosts (a marketplace plugin's tool). */ network?: { hosts: string[]; local: boolean }; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<SandboxResult> {
  const timeout = opts.timeoutMs ?? 5000;
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style.display = 'none';
    setFrameHtml(frame, frameDoc(connectSrc(!!opts.allowNetwork, opts.network)));
    const id = Math.random().toString(36).slice(2);
    let finished = false;
    const finish = (r: SandboxResult) => {
      if (finished) return;
      finished = true;
      window.removeEventListener('message', onMessage);
      clearTimeout(guard);
      frame.remove();
      resolve(r);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      if (e.data?.ready) frame.contentWindow!.postMessage({ id, timeout, payload: { code, ...data } }, '*');
      else if (e.data?.id === id) finish({ ok: !!e.data.ok, text: e.data.text, json: e.data.json, error: e.data.error, logs: e.data.logs ?? [] });
    };
    // Backstop in case the frame itself never answers.
    const guard = setTimeout(() => finish({ ok: false, error: 'The sandbox did not respond.', logs: [] }), timeout + 3000);
    opts.signal?.addEventListener('abort', () => finish({ ok: false, error: 'Cancelled', logs: [] }));
    window.addEventListener('message', onMessage);
    document.body.appendChild(frame);
  });
}
