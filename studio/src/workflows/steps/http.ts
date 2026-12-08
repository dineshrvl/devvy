/**
 * API request step: REST or GraphQL through the backend's HTTP proxy (no CORS limits), with
 * templated method, URL, headers, body and auth, timing, and optional assertions.
 *
 * Transport: `host.http` when the host provides one, otherwise POST /studio/http/send on the
 * backend (backend/studio/http_routes.py). Requests saved in the REST API Tester run through
 * its own engine (sendSavedRequest in src/legacy/apitools/engine.ts) with the Saved API request step.
 */
import { evaluate, truthy } from '../expr';
import { toText } from '../values';
import { choice, type EngineHost, type HttpRequest, type HttpResponse, type StepKind } from './types';

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export function decodeB64(b64: string): string {
  const bin = atob(b64 || '');
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** What the backend's HTTP proxy (POST /studio/http/send) needs, with redirects and TLS checks as asked. */
export type ProxySend = (body: Record<string, unknown>, signal: AbortSignal) => Promise<any>;
export type ProxiedRequest = Pick<HttpRequest, 'method' | 'url' | 'headers' | 'body' | 'timeoutS' | 'followRedirects' | 'verifyTls'>;

/** Send through the backend's HTTP proxy. Shared by API request steps and HTTP tools. */
export async function sendThroughProxy(send: ProxySend, req: ProxiedRequest, signal: AbortSignal): Promise<HttpResponse> {
  const t0 = Date.now();
  const r = await send({
    method: req.method, url: req.url, headers: req.headers, body: req.body ?? null,
    timeout: req.timeoutS, follow_redirects: req.followRedirects !== false, verify_tls: req.verifyTls !== false,
  }, signal);
  const headers: Record<string, string> = {};
  for (const [k, v] of (r.headers ?? []) as [string, string][]) { const key = k.toLowerCase(); headers[key] = headers[key] ? `${headers[key]}, ${v}` : v; }
  return { status: r.status, statusText: r.status_text ?? '', headers, body: decodeB64(r.body ?? ''), ms: r.elapsed_ms ?? Date.now() - t0, size: r.size ?? 0 };
}

/** Send through the backend proxy. */
export function sendViaBackend(host: EngineHost, req: HttpRequest, signal: AbortSignal): Promise<HttpResponse> {
  return sendThroughProxy((body, sig) => host.api.json<any>('POST', '/studio/http/send', body, sig), req, signal);
}

const lines = (s: unknown) => String(s ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

export const httpStep: StepKind = {
  kind: 'http', label: 'API request', group: 'api', icon: 'Send',
  description: 'Sends an HTTP request (REST or GraphQL) and outputs the status, headers, body (parsed JSON when possible) and time taken. Every field accepts {{templates}}.',
  settings: [
    { id: 'method', label: 'Method', kind: 'select', choices: choice(...METHODS), default: 'GET' },
    { id: 'url', label: 'URL', kind: 'text', placeholder: 'https://api.example.com/items?city={{inputs.city | urlencode}}' },
    { id: 'query', label: 'Query parameters', kind: 'textarea', placeholder: 'page=1\nlimit={{inputs.limit}}', help: 'One name=value per line, added to the URL and encoded for you.' },
    { id: 'headers', label: 'Headers', kind: 'textarea', placeholder: 'Accept: application/json' , help: 'One Name: value per line. Lines starting with # are ignored.' },
    { id: 'bodyType', label: 'Body', kind: 'select', choices: choice(['none', 'None'], ['json', 'JSON'], ['text', 'Text'], ['form', 'Form (URL-encoded)'], ['graphql', 'GraphQL']), default: 'none' },
    { id: 'body', label: 'Body content', kind: 'textarea', showIf: (s) => s.bodyType && s.bodyType !== 'none' && s.bodyType !== 'graphql', help: 'For Form, one name=value per line. A value on the Body port replaces this.' },
    { id: 'gqlQuery', label: 'GraphQL query', kind: 'textarea', showIf: (s) => s.bodyType === 'graphql', placeholder: 'query ($id: ID!) { user(id: $id) { name } }' },
    { id: 'gqlVariables', label: 'GraphQL variables', kind: 'textarea', showIf: (s) => s.bodyType === 'graphql', placeholder: '{"id": "{{inputs.id}}"}' },
    { id: 'auth', label: 'Authentication', kind: 'select', choices: choice(['none', 'None'], ['bearer', 'Bearer token'], ['basic', 'Basic (user and password)'], ['apikey', 'API key']), default: 'none' },
    { id: 'token', label: 'Token', kind: 'text', secret: true, showIf: (s) => s.auth === 'bearer', placeholder: '{{env.API_TOKEN}}', help: 'Use {{env.NAME}} so the token stays in your environment and is never exported.' },
    { id: 'user', label: 'User', kind: 'text', showIf: (s) => s.auth === 'basic' },
    { id: 'pass', label: 'Password', kind: 'text', secret: true, showIf: (s) => s.auth === 'basic', placeholder: '{{env.API_PASSWORD}}' },
    { id: 'keyName', label: 'Key name', kind: 'text', showIf: (s) => s.auth === 'apikey', placeholder: 'X-API-Key' },
    { id: 'keyValue', label: 'Key value', kind: 'text', secret: true, showIf: (s) => s.auth === 'apikey', placeholder: '{{env.API_KEY}}' },
    { id: 'keyIn', label: 'Send key in', kind: 'select', choices: choice(['header', 'Header'], ['query', 'Query string']), default: 'header', showIf: (s) => s.auth === 'apikey' },
    { id: 'timeout', label: 'Timeout', kind: 'number', default: 30, help: 'Seconds, up to 300.' },
    { id: 'follow', label: 'Follow redirects', kind: 'toggle', default: true },
    { id: 'verifyTls', label: 'Check TLS certificates', kind: 'toggle', default: true, help: 'Turn off only for a server you trust with a self-signed certificate.' },
    { id: 'failOnStatus', label: 'Fail on 4xx and 5xx', kind: 'toggle', default: true, help: 'Treat an error status as a failed step (so retry and the error port apply).' },
    { id: 'assertions', label: 'Assertions', kind: 'expr', placeholder: 'status == 200\nbody.items | length > 0\nms < 2000', help: 'One condition per line, using status, headers, body and ms. The step fails if any is false.' },
  ],
  create: () => ({ settings: { method: 'GET', url: '', bodyType: 'none', auth: 'none', timeout: 30, follow: true, verifyTls: true, failOnStatus: true, keyIn: 'header' } }),
  ports: () => ({
    inputs: [{ id: 'body', label: 'Body', type: 'any', hint: 'Replaces the Body content setting' }],
    outputs: [
      { id: 'response', label: 'Response', type: 'json', primary: true, hint: '{status, headers, body, ms}' },
      { id: 'body', label: 'Body', type: 'any' }, { id: 'status', label: 'Status', type: 'number' },
      { id: 'headers', label: 'Headers', type: 'json' }, { id: 'ms', label: 'Time (ms)', type: 'number' }, { id: 'ok', label: 'OK (2xx)', type: 'boolean' },
    ],
  }),
  validate: (step) => (String(step.settings.url ?? '').trim() ? [] : ['Enter the URL to call.']),
  async run(ctx) {
    const s = ctx.settings;
    const req = buildRequest(s, ctx.inputs.body);
    ctx.log(`${req.method} ${req.url}`);
    const send = ctx.host.http ?? ((r: HttpRequest, sig: AbortSignal) => sendViaBackend(ctx.host, r, sig));
    const res = await send(req, ctx.signal);
    let body: unknown = res.body;
    if (/json/i.test(res.headers['content-type'] ?? '') || /^\s*[[{]/.test(res.body)) { try { body = JSON.parse(res.body); } catch { /* keep text */ } }
    const response = { status: res.status, statusText: res.statusText, headers: res.headers, body, ms: Math.round(res.ms), size: res.size };
    ctx.log(`${res.status} ${res.statusText} in ${Math.round(res.ms)} ms`);
    const failures: string[] = [];
    for (const a of lines(s.assertions)) {
      let ok = false;
      try { ok = truthy(evaluate(a, { ...ctx.scope, ...response, response })); } catch (e) { failures.push(`${a} (${(e as Error).message})`); continue; }
      if (!ok) failures.push(a);
    }
    if (failures.length) throw new Error(`Assertion failed: ${failures.join('; ')} (status ${res.status})`);
    if (s.failOnStatus !== false && res.status >= 400) throw new Error(`The server answered ${res.status} ${res.statusText}: ${toText(body).slice(0, 300)}`);
    return { response, body, status: res.status, headers: res.headers, ms: response.ms, ok: res.status >= 200 && res.status < 300 };
  },
};

export function buildRequest(s: Record<string, any>, portBody?: unknown): HttpRequest {
  const method = String(s.method || 'GET').toUpperCase();
  let url = String(s.url ?? '').trim();
  if (!url) throw new Error('Enter the URL to call.');
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  const u = new URL(url);
  for (const l of lines(s.query)) { const i = l.indexOf('='); u.searchParams.append(i < 0 ? l : l.slice(0, i).trim(), i < 0 ? '' : l.slice(i + 1).trim()); }
  const headers: Record<string, string> = {};
  for (const l of lines(s.headers)) { const i = l.indexOf(':'); if (i > 0) headers[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  const has = (h: string) => Object.keys(headers).some((k) => k.toLowerCase() === h.toLowerCase());
  if (s.auth === 'bearer' && s.token) headers.Authorization = `Bearer ${s.token}`;
  if (s.auth === 'basic') headers.Authorization = `Basic ${btoa(unescape(encodeURIComponent(`${s.user ?? ''}:${s.pass ?? ''}`)))}`;
  if (s.auth === 'apikey' && s.keyName) { if (s.keyIn === 'query') u.searchParams.set(s.keyName, String(s.keyValue ?? '')); else headers[s.keyName] = String(s.keyValue ?? ''); }
  let body: string | undefined;
  const type = s.bodyType ?? 'none';
  const raw = portBody !== undefined ? portBody : s.body;
  if (type === 'graphql') {
    let variables: unknown = s.gqlVariables;
    if (typeof variables === 'string') { const t = variables.trim(); if (!t) variables = undefined; else { try { variables = JSON.parse(t); } catch { throw new Error('The GraphQL variables are not valid JSON.'); } } }
    body = JSON.stringify({ query: String(s.gqlQuery ?? ''), ...(variables ? { variables } : {}) });
    if (!has('content-type')) headers['Content-Type'] = 'application/json';
  } else if (type === 'json') {
    body = typeof raw === 'string' ? raw : JSON.stringify(raw ?? null);
    if (!has('content-type')) headers['Content-Type'] = 'application/json';
  } else if (type === 'form') {
    const p = new URLSearchParams();
    if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) p.append(k, toText(v));
    else for (const l of lines(raw)) { const i = l.indexOf('='); p.append(i < 0 ? l : l.slice(0, i).trim(), i < 0 ? '' : l.slice(i + 1).trim()); }
    body = p.toString();
    if (!has('content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  } else if (type === 'text') body = toText(raw);
  return { method, url: u.toString(), headers, body, timeoutS: Math.min(300, Math.max(1, Number(s.timeout) || 30)), followRedirects: s.follow !== false, verifyTls: s.verifyTls !== false };
}

export const savedRequestStep: StepKind = {
  kind: 'saved-request', label: 'Saved API request', group: 'api', icon: 'BookmarkCheck',
  description: 'Sends a request saved in the API Client, with its own auth, pre-request and post-response scripts and checks. Variables you set here are laid over the environment for this call.',
  settings: (_step, cat) => [
    { id: 'request', label: 'Request', kind: 'select', choices: (cat.savedRequests?.() ?? []).map((r) => ({ value: r.id, label: `${r.method} ${r.name}${r.collectionName ? ` (${r.collectionName})` : ''}` })), help: cat.savedRequestsStatus?.() ?? 'Requests saved in the API Client. Save one there first if the list is empty.' },
    { id: 'variables', label: 'Variables for this call', kind: 'textarea', placeholder: 'userId={{inputs.user}}\ntoken={{env.API_TOKEN}}', help: 'One name=value per line. The saved request reads them as {{name}}.' },
    { id: 'commit', label: 'Keep variables its scripts set', kind: 'toggle', default: false },
    { id: 'failOnError', label: 'Fail when a check fails or there is no response', kind: 'toggle', default: true },
  ],
  create: () => ({ settings: { request: '', variables: '', commit: false, failOnError: true } }),
  ports: () => ({
    inputs: [],
    outputs: [
      { id: 'response', label: 'Response', type: 'json', primary: true, hint: '{status, headers, body, ms}' },
      { id: 'body', label: 'Body', type: 'any' }, { id: 'status', label: 'Status', type: 'number' }, { id: 'ok', label: 'OK', type: 'boolean' },
      { id: 'tests', label: 'Checks', type: 'json' }, { id: 'variables', label: 'Variables set', type: 'json' },
    ],
  }),
  validate: (step) => (step.settings.request ? [] : ['Choose the saved request to send.']),
  async run(ctx) {
    if (!ctx.host.sendSavedRequest) throw new Error('Saved requests are not available here.');
    const variables: Record<string, string> = {};
    for (const l of lines(ctx.settings.variables)) { const i = l.indexOf('='); if (i > 0) variables[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
    const r = await ctx.host.sendSavedRequest({ requestId: String(ctx.settings.request), variables, commit: !!ctx.settings.commit, signal: ctx.signal });
    r.logs.forEach((l) => ctx.log(l));
    for (const t of r.tests) ctx.log(`${t.pass ? 'PASS' : 'FAIL'} ${t.name}${t.pass ? '' : `: ${t.detail}`}`);
    if (ctx.settings.failOnError !== false && !r.ok) throw new Error(r.error || (r.tests.some((t) => !t.pass) ? `Check failed: ${r.tests.filter((t) => !t.pass).map((t) => t.name).join(', ')}` : `The server answered ${r.status}.`));
    const res = r.response;
    const headers: Record<string, string> = {};
    for (const [k, v] of res?.headers ?? []) { const key = k.toLowerCase(); headers[key] = headers[key] ? `${headers[key]}, ${v}` : v; }
    const body = res ? (res.json !== undefined ? res.json : res.text) : undefined;
    const response = res ? { status: res.status, statusText: res.statusText, headers, body, ms: res.elapsedMs, size: res.size, url: res.url } : null;
    return { response, body, status: r.status, ok: r.ok, tests: r.tests, variables: r.variables };
  },
};
