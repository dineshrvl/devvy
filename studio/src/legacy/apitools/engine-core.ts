/**
 * API request engine, the part that needs no app: one request from start to finish (pre-request
 * script, {{variables}}, OAuth 2.0 token, send, checks, Extract rules, post-response script).
 *
 * The app's engine (engine.ts) and the command-line runner (src/cli) both call `executeRequest`
 * here, each with its own way to send (`send`) and to run scripts (`exec`): the app sends through
 * the Devvy backend or the browser and runs scripts in its frame sandbox; the CLI sends with Node
 * and runs scripts in QuickJS. Nothing here touches the DOM, the store or the network.
 */
import { resolveTemplate, type Variable } from '~/core/variables';
import {
  buildRequest, decodeBody, emptySecrets, getHeader, type Built, type RequestState, type ResponseData, type Secrets,
} from '@/api/rest-model';
import { runTests, type SavedRequest } from '@/api/rest-io';
import type { SendOptions } from '@/api/rest-send';
import { readTokens, tokenRequestFor, tokenStatus } from '@/api/rest-auth';
import { runExtraction, type Extraction } from '@/api/rest-extract';
import { applyChanges, runScript, type Exec, type ScriptContext, type ScriptRequest } from '@/api/rest-script-core';

/* ---------------------------------------- variables ---------------------------------------- */

export interface RunVars {
  environment: Record<string, string>; collection: Record<string, string>;
  /** The current row of a data file (collection runs), and values a script set for this run only. */
  data: Record<string, unknown>; locals: Record<string, string>;
}
/** One list for {{name}} lookup. Later sources win: collection, environment, data row, script locals. */
export function mergeVars(v: RunVars): Variable[] {
  const map = new Map<string, string>();
  for (const [k, x] of Object.entries(v.collection)) map.set(k, x);
  for (const [k, x] of Object.entries(v.environment)) map.set(k, x);
  for (const [k, x] of Object.entries(v.data)) map.set(k, typeof x === 'string' ? x : JSON.stringify(x));
  for (const [k, x] of Object.entries(v.locals)) map.set(k, x);
  return [...map].map(([key, value]) => ({ key, value }));
}

/* ---------------------------------------- one request ---------------------------------------- */

export interface StepTest { id: string; label: string; pass: boolean; actual: string; source: 'check' | 'script'; skipped?: boolean }
export interface StepResult {
  name: string; kind: 'http' | 'grpc' | 'ws' | 'sse';
  method: string; url: string;
  response: ResponseData | null;
  /** Why there is no response, or a script error. */
  error: string;
  tests: StepTest[]; logs: string[];
  /** Variable changes made by the scripts of this step. */
  changes: { environment: Record<string, string | null>; collection: Record<string, string | null> };
  /** The variables after this step (for the next one in a run). */
  vars: RunVars;
  nextRequest?: string | null; skipped: boolean; elapsed: number;
  /** {{variables}} that are not defined: the request was not sent. */
  missing?: string[];
  /** What the Extract tab's rules found (also in `changes.environment`). */
  extracted?: Extraction[];
  /** A token the engine fetched for this step (the caller may keep it in memory). */
  tokens?: Pick<Secrets, 'accessToken' | 'refreshToken' | 'tokenExpiresAt'>;
}
export type SendFn = (b: Built, engine: 'auto' | 'proxy' | 'browser', o: SendOptions) => Promise<ResponseData>;
export interface StepOptions {
  name?: string; files?: Record<string, Blob>;
  engine?: 'auto' | 'proxy' | 'browser'; cookieJar?: string; signal?: AbortSignal;
  iteration?: number; iterationCount?: number;
  /** How to send (the app: backend or browser; the CLI: Node). Replaceable for tests. */
  send?: SendFn;
  /** How to run scripts (the app: its frame sandbox; the CLI: QuickJS). */
  exec?: Exec;
  /** The message for a request not sent because {{variables}} are undefined. */
  missingMessage?: (names: string[]) => string;
  /** Shared between the steps of a run so one token serves many requests. */
  tokenCache?: Map<string, Pick<Secrets, 'accessToken' | 'refreshToken' | 'tokenExpiresAt'>>;
}

const SCRIPT_BODY_LIMIT = 5_000_000;
const scriptRequest = (b: Built | null, s: RequestState): ScriptRequest => (b
  ? { method: b.method, url: b.url, headers: b.headers.map(([k, v]) => [k, v] as [string, string]), body: b.body ?? null }
  : { method: s.method, url: s.url, headers: s.headers.filter((h) => h.enabled && h.key).map((h) => [h.key, h.value] as [string, string]), body: s.bodyContent || null });
const sameHeaders = (a: [string, string][], b: [string, string][]) => a.length === b.length && a.every((h, i) => h[0] === b[i][0] && h[1] === b[i][1]);

/** Why a request with undefined {{variables}} was not sent (the app words it with the environment's name). */
export const defaultMissingMessage = (names: string[]) => `Not sent: ${names.map((n) => `{{${n}}}`).join(', ')} ${names.length > 1 ? 'are' : 'is'} not defined. Define ${names.length > 1 ? 'them' : 'it'} in the environment or pass ${names.length > 1 ? 'them' : 'it'} as variables.`;

/** Run one HTTP request: scripts, variables, auth, sending and tests. Never throws. */
export async function executeRequest(state: RequestState, secretsIn: Secrets, varsIn: RunVars, o: StepOptions & { send: SendFn; exec: Exec }): Promise<StepResult> {
  const t0 = Date.now();
  const send = o.send;
  const name = o.name ?? state.name ?? '';
  const info = { requestName: name, iteration: o.iteration ?? 0, iterationCount: o.iterationCount ?? 1 };
  let vars: RunVars = { ...varsIn, locals: { ...varsIn.locals } };
  const changes = { environment: {} as Record<string, string | null>, collection: {} as Record<string, string | null> };
  const logs: string[] = []; const tests: StepTest[] = [];
  let secrets = secretsIn; let tokens: StepResult['tokens'];
  const done = (patch: Partial<StepResult>): StepResult => ({
    name, kind: 'http', method: state.method, url: state.url, response: null, error: '', tests, logs, changes, vars, skipped: false, elapsed: Date.now() - t0, ...(tokens ? { tokens } : {}), ...patch,
  });
  const absorb = (out: Awaited<ReturnType<typeof runScript>>, label: string) => {
    logs.push(...out.logs);
    Object.assign(changes.environment, out.environment); Object.assign(changes.collection, out.collection);
    vars = { ...vars, environment: applyChanges(vars.environment, out.environment), collection: applyChanges(vars.collection, out.collection), locals: out.locals };
    out.tests.forEach((t, i) => tests.push({ id: `${label}-${i}`, label: t.name, pass: t.pass, actual: t.skipped ? 'skipped' : t.pass ? 'passed' : t.error, source: 'script', ...(t.skipped ? { skipped: true } : {}) }));
    if (!out.ok) tests.push({ id: `${label}-error`, label: `${label === 'pre' ? 'Pre-request' : 'Post-response'} script`, pass: false, actual: out.error, source: 'script' });
  };
  const build = () => buildRequest(state, secrets, mergeVars(vars), o.files ?? {});

  // 1. Pre-request script. It sees the request as it would be sent now.
  let override: ScriptRequest | null = null; let nextRequest: string | null | undefined;
  let preShown: [string, string][] | null = null;
  if (state.preScript?.trim()) {
    let before: Built | null = null;
    try { before = build(); } catch { /* the script may be what makes the request valid */ }
    const shown = scriptRequest(before, state);
    preShown = shown.headers;
    const ctx: ScriptContext = { event: 'prerequest', request: JSON.parse(JSON.stringify(shown)), response: null, environment: vars.environment, collection: vars.collection, data: vars.data, locals: vars.locals, info };
    const out = await runScript(state.preScript, ctx, { exec: o.exec, signal: o.signal });
    absorb(out, 'pre');
    if (!out.ok) return done({ error: `Pre-request script: ${out.error}` });
    if (out.skipRequest) return done({ skipped: true, nextRequest: out.nextRequest });
    nextRequest = out.nextRequest;
    const r = out.request;
    const headersChanged = !sameHeaders(r.headers, shown.headers);
    if (r.method !== shown.method || r.url !== shown.url || r.body !== shown.body || headersChanged) {
      override = { method: r.method !== shown.method ? r.method : '', url: r.url !== shown.url ? r.url : '', headers: headersChanged ? r.headers : [], body: r.body !== shown.body ? r.body : null };
    }
  }

  // 2. OAuth 2.0: fetch or renew a token when that needs no person.
  if (state.authType === 'oauth2') {
    try {
      const r = (t: string) => resolveTemplate(t ?? '', mergeVars(vars)).text;
      const m = state.authMeta;
      const key = `${r(m.tokenUrl)}|${r(m.clientId)}|${r(m.scope)}|${m.grant}`;
      const cached = o.tokenCache?.get(key);
      if (cached && tokenStatus(cached) !== 'expired' && tokenStatus(cached) !== 'expiring' && !secrets.accessToken) secrets = { ...secrets, ...cached };
      const st = tokenStatus(secrets);
      const stale = st === 'expired' || st === 'expiring';
      const base = { tokenUrl: r(m.tokenUrl), clientId: r(m.clientId), clientSecret: r(secrets.clientSecret), scope: r(m.scope), audience: r(m.audience), clientAuth: m.clientAuth };
      const opts: SendOptions = { timeout: 30, follow: true, verifyTls: state.options.verifyTls, signal: o.signal };
      let got = null;
      if (stale && secrets.refreshToken) got = readTokens(await send(tokenRequestFor({ ...base, grant: 'refresh_token', refreshToken: r(secrets.refreshToken) }), o.engine ?? 'auto', opts));
      else if ((stale || st === 'none') && m.grant === 'client_credentials' && base.tokenUrl && base.clientId) got = readTokens(await send(tokenRequestFor({ ...base, grant: 'client_credentials' }), o.engine ?? 'auto', opts));
      else if ((stale || st === 'none') && m.grant === 'password' && base.tokenUrl && m.username) got = readTokens(await send(tokenRequestFor({ ...base, grant: 'password', username: r(m.username), password: r(secrets.oauthPassword) }), o.engine ?? 'auto', opts));
      if (got) {
        tokens = { accessToken: got.accessToken, refreshToken: got.refreshToken || secrets.refreshToken, tokenExpiresAt: got.expiresAt };
        secrets = { ...secrets, ...tokens };
        o.tokenCache?.set(key, tokens);
        logs.push(`OAuth 2.0: ${stale && secretsIn.refreshToken ? 'renewed the access token with the refresh token' : 'fetched an access token'}.`);
      }
    } catch (e) { return done({ error: `OAuth 2.0: ${(e as Error).message}` }); }
  }

  // 3. Build with the variables as they are now, then lay the script's direct changes over it.
  let built: Built;
  try { built = build(); } catch (e) { return done({ error: (e as Error).message }); }
  if (override) {
    // Header changes are applied one by one, so headers the script left alone keep the values built with the variables it set.
    let headers = built.headers;
    if (override.headers.length && preShown) {
      const before = new Map(preShown.map(([k, v]) => [k.toLowerCase(), v]));
      const after = new Map(override.headers.map(([k, v]) => [k.toLowerCase(), v]));
      headers = headers.filter(([k]) => !before.has(k.toLowerCase()) || after.has(k.toLowerCase()));
      for (const [k, v] of override.headers) {
        if (before.get(k.toLowerCase()) === v) continue;
        const at = headers.findIndex(([n]) => n.toLowerCase() === k.toLowerCase());
        if (at < 0) headers = [...headers, [k, v]]; else headers = headers.map((h, n) => (n === at ? [h[0], v] as [string, string] : h));
      }
    }
    built = { ...built, method: override.method || built.method, url: override.url || built.url, headers, ...(override.body !== null && !built.multipart && !built.bytes ? { body: override.body } : {}) };
  }
  // A request still holding {{name}} would go to the wrong place (or nowhere): do not send it.
  if (built.missing.length) return done({ method: built.method, url: built.url, error: (o.missingMessage ?? defaultMissingMessage)(built.missing), missing: built.missing });

  // 4. Send.
  let res: ResponseData;
  const opt = state.options;
  try {
    res = await send(built, o.engine ?? opt.engine, { timeout: opt.timeout, follow: opt.follow, verifyTls: opt.verifyTls, signal: o.signal, cookieJar: o.cookieJar, sendCookies: opt.sendCookies !== false, http2: !!opt.http2 });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return done({ method: built.method, url: built.url, error: 'Cancelled.' });
    return done({ method: built.method, url: built.url, error: (e as Error).message });
  }

  // 5. Checks from the Tests tab, then extraction (6) and the post-response script (7).
  const resolve = (s: string) => resolveTemplate(s ?? '', mergeVars(vars)).text;
  for (const t of runTests(state.tests ?? [], res, resolve)) tests.push({ ...t, source: 'check' });
  const contentType = getHeader(res.headers, 'content-type') ?? '';
  const bodyText = () => (res.body.length > SCRIPT_BODY_LIMIT ? '' : decodeBody(res.body, contentType));
  // 6. The Extract tab: each value becomes an environment change, as if a script had called pm.environment.set.
  let extracted: Extraction[] | undefined;
  if (state.extract?.some((r) => r.enabled && r.name.trim())) {
    if (res.body.length > SCRIPT_BODY_LIMIT) logs.push('warn: the response body is over 5 MB, so values were not extracted from it.');
    extracted = runExtraction(state.extract, res, bodyText());
    const set: Record<string, string> = {};
    for (const x of extracted) {
      if (x.value !== undefined) set[x.name] = x.value;
      else logs.push(`warn: Extract {{${x.name}}}: ${x.error}`);
    }
    if (Object.keys(set).length) {
      Object.assign(changes.environment, set);
      vars = { ...vars, environment: { ...vars.environment, ...set } };
      logs.push(`Extract: set ${Object.keys(set).map((k) => `{{${k}}}`).join(', ')}.`);
    }
  }
  // 7. The post-response script, which sees the extracted values.
  if (state.postScript?.trim()) {
    const body = bodyText();
    if (res.body.length > SCRIPT_BODY_LIMIT) logs.push('warn: the response body is over 5 MB and was not given to the script.');
    const ctx: ScriptContext = {
      event: 'test', request: scriptRequest(built, state), environment: vars.environment, collection: vars.collection, data: vars.data, locals: vars.locals, info,
      response: { code: res.status, status: res.statusText, headers: res.headers, body, responseTime: Math.round(res.elapsed), size: res.size },
    };
    const out = await runScript(state.postScript, ctx, { exec: o.exec, signal: o.signal });
    absorb(out, 'post');
    if (out.nextRequest !== undefined) nextRequest = out.nextRequest;
  }
  return done({ method: built.method, url: built.url, response: res, nextRequest, ...(extracted ? { extracted } : {}) });
}

/** A saved HTTP item: its request, with the auth fields that are {{variable}} references as the secrets. */
export function executeSavedHttp(item: SavedRequest, vars: RunVars, o: StepOptions & { send: SendFn; exec: Exec }): Promise<StepResult> {
  return executeRequest(item.request, { ...emptySecrets(), ...(item.authRefs ?? {}) }, vars, { ...o, name: item.name });
}

/** A step that was not run, with the reason in its log (WebSocket and SSE items, gRPC where it cannot run). */
export function skippedStep(item: SavedRequest, vars: RunVars, why: string): StepResult {
  const kind = item.kind ?? 'http';
  return { name: item.name, kind, method: kind === 'grpc' ? 'GRPC' : kind.toUpperCase(), url: item.request?.url ?? '', response: null, error: '', tests: [], logs: [why], changes: { environment: {}, collection: {} }, vars, skipped: true, elapsed: 0 };
}
