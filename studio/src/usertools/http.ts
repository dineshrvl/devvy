/**
 * HTTP tools: a custom tool whose logic lives in the user's own service. The tool fills its request
 * template from the input, options and variables, sends it, and shows the reply (or a part of it,
 * or what a small sandboxed script makes of it).
 *
 * Transport: through the Devvy backend's HTTP proxy (POST /api/studio/http/send, the one the API
 * Client uses) when the backend is running, so the service does not need to allow requests from web
 * pages (CORS); otherwise straight from the app with fetch, which works only when the service allows
 * it. The hosted web app's server never proxies (it stores and forwards nothing): there it is always direct.
 */
import type { HttpToolSpec } from '~/state/store';
import { HTTP_METHODS } from './format';
import { sendThroughProxy } from '~/workflows/steps/http';

export interface TemplateContext { input: string; options: Record<string, unknown>; vars: Record<string, string> }
export interface BuiltRequest {
  method: string; url: string; headers: Record<string, string>; body?: string; timeoutS: number;
  /** Follow 3xx replies (default on). */
  followRedirects: boolean;
  /** Check the server's TLS certificate (default on). Only the backend can turn this off; a browser always checks. */
  verifyTls: boolean;
}

const TOKEN = /\{\{\s*([A-Za-z_][\w.-]*)\s*(?:\|\s*(url|json|trim)\s*)?\}\}/g;

/**
 * Fill {{input}}, {{options.id}} and {{name}} (a variable of the active environment). A filter may
 * follow: {{input | url}} URL-encodes, {{input | json}} writes a JSON string (with its quotes),
 * {{input | trim}} trims. Unknown names are reported in `missing` and left as written.
 */
export function fillTemplate(text: string, ctx: TemplateContext, secretNames: ReadonlySet<string> = new Set()): { text: string; missing: string[]; secrets: string[] } {
  const missing = new Set<string>();
  const secrets = new Set<string>();
  const out = (text ?? '').replace(TOKEN, (whole, name: string, filter?: string) => {
    let value: unknown;
    if (name === 'input') value = ctx.input;
    else if (name.startsWith('options.')) {
      const id = name.slice(8);
      if (!Object.prototype.hasOwnProperty.call(ctx.options, id)) { missing.add(name); return whole; }
      value = ctx.options[id];
    } else if (Object.prototype.hasOwnProperty.call(ctx.vars, name)) value = ctx.vars[name];
    else { (secretNames.has(name) ? secrets : missing).add(name); return whole; }
    const s = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
    if (filter === 'url') return encodeURIComponent(s);
    if (filter === 'json') return JSON.stringify(typeof value === 'string' ? value : value ?? null);
    if (filter === 'trim') return s.trim();
    return s;
  });
  return { text: out, missing: [...missing], secrets: [...secrets] };
}

/**
 * The request an HTTP tool sends for this input. Throws a readable error when the template uses a
 * secret variable the tool may not read, or the address is not http(s).
 */
export function buildHttpRequest(spec: HttpToolSpec, ctx: TemplateContext, secretNames: ReadonlySet<string> = new Set()): BuiltRequest {
  const secrets = new Set<string>();
  const fill = (t: string) => { const r = fillTemplate(t, ctx, secretNames); r.secrets.forEach((x) => secrets.add(x)); return r.text; };
  const method = String(spec.method || 'GET').toUpperCase();
  if (!HTTP_METHODS.includes(method)) throw new Error(`Unsupported method ${method}.`);
  const url = fill(spec.url).trim();
  const headers: Record<string, string> = {};
  for (const h of spec.headers ?? []) if (h.name.trim()) headers[h.name.trim()] = fill(h.value);
  const sendsBody = !['GET', 'HEAD'].includes(method) && !!spec.body?.trim();
  const body = sendsBody ? fill(spec.body) : undefined;
  if (secrets.size) throw new Error(`This tool uses the secret variable${secrets.size > 1 ? 's' : ''} ${[...secrets].map((s) => `{{${s}}}`).join(', ')}. Turn on "Use secret variables" for it in the Tool Builder to send ${secrets.size > 1 ? 'them' : 'it'}.`);
  let u: URL;
  try { u = new URL(url); } catch { throw new Error(`The address "${url.slice(0, 200)}" is not a full URL. Start it with https://.`); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http and https addresses can be called.');
  if (sendsBody && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = /^\s*[[{]/.test(body ?? '') ? 'application/json' : 'text/plain; charset=utf-8';
  }
  const timeoutS = Math.min(300, Math.max(1, Number(spec.timeoutSeconds) || 30));
  return { method, url: u.href, headers, body, timeoutS, followRedirects: spec.followRedirects !== false, verifyTls: spec.verifyTls !== false };
}

/** Read `a.b[0].c` (an optional leading `$.` or `$` is ignored) from a value. */
export function pickPath(value: unknown, path: string): unknown {
  const p = path.trim().replace(/^\$\.?/, '');
  if (!p) return value;
  const seg = String.raw`(?:[^.[\]\s]+|\[(?:\d+|"[^"]*"|'[^']*')\])`;
  if (!new RegExp(`^${seg}(?:\\.?${seg})*$`).test(p)) throw new Error(`"${path}" is not a path such as data.items[0].name.`);
  const parts: (string | number)[] = [];
  const re = /([^.[\]\s]+)|\[(\d+|"[^"]*"|'[^']*')\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(p))) {
    if (m[1] !== undefined) parts.push(m[1]);
    else { const k = m[2]; parts.push(/^\d+$/.test(k) ? Number(k) : k.slice(1, -1)); }
  }
  let cur: any = value;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object' || !(part in cur)) throw new Error(`The reply has nothing at ${path}.`);
    cur = cur[part as any];
  }
  return cur;
}

export interface HttpReply { status: number; statusText: string; headers: Record<string, string>; body: string; ms: number }

/** The reply as a value: parsed JSON when it is JSON, else the text. */
export function replyValue(res: HttpReply): unknown {
  if (/json/i.test(res.headers['content-type'] ?? '') || /^\s*[[{]/.test(res.body)) {
    try { return JSON.parse(res.body); } catch { /* not JSON after all */ }
  }
  return res.body;
}

/** What the tool shows: an error status fails; otherwise the value at the response path, if one is set. */
export function mapReply(res: HttpReply, spec: Pick<HttpToolSpec, 'responsePath'>): unknown {
  const value = replyValue(res);
  if (res.status >= 400) {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    throw new Error(`The service answered ${res.status} ${res.statusText}`.trim() + (text ? `: ${text.slice(0, 400)}` : '.'));
  }
  return spec.responsePath?.trim() ? pickPath(value, spec.responsePath) : value;
}

/** A value as the tool's output text. */
export function asOutput(value: unknown): { text: string; json: boolean } {
  if (typeof value === 'string') return { text: value, json: false };
  if (value === undefined) return { text: '', json: false };
  return { text: JSON.stringify(value, null, 2), json: true };
}

export interface Transport {
  /** Use the backend's proxy. */
  viaBackend: boolean;
  /** POST /studio/http/send on the backend. */
  backendSend?: (body: unknown, signal: AbortSignal) => Promise<any>;
  fetch?: typeof fetch;
}

/** Send a built request through the backend proxy, or directly. Says why when a direct call is blocked. */
export async function sendHttp(req: BuiltRequest, t: Transport, signal: AbortSignal): Promise<HttpReply & { via: 'backend' | 'direct' }> {
  if (t.viaBackend && t.backendSend) {
    const r = await sendThroughProxy(t.backendSend, req, signal);
    return { status: r.status, statusText: r.statusText, headers: r.headers, body: r.body, ms: r.ms, via: 'backend' };
  }
  const t0 = Date.now();
  const f = t.fetch ?? fetch;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), req.timeoutS * 1000);
  signal.addEventListener('abort', () => ctl.abort());
  let res: Response;
  try {
    // A browser cannot skip TLS checks; redirects it can leave unfollowed (the reply is then opaque).
    res = await f(req.url, { method: req.method, headers: req.headers, body: req.body, redirect: req.followRedirects === false ? 'manual' : 'follow', signal: ctl.signal });
  } catch (e) {
    if (signal.aborted) throw e;
    if (ctl.signal.aborted) throw new Error(`No reply within ${req.timeoutS} seconds.`);
    throw new Error('The request was blocked or the service could not be reached. Without the Devvy backend, requests go straight from the app, and the service must allow requests from web pages (CORS). Start the backend (desktop app or engine) to send it through its proxy instead.');
  } finally { clearTimeout(timer); }
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  if (res.type === 'opaqueredirect') return { status: 302, statusText: 'Redirect (not followed; the browser hides where it points)', headers, body: '', ms: Date.now() - t0, via: 'direct' };
  return { status: res.status, statusText: res.statusText, headers, body: await res.text(), ms: Date.now() - t0, via: 'direct' };
}
