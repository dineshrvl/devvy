/**
 * API request engine: runs one request of the REST API Tester from start to finish, outside
 * the screen. The screen, the collection runner and other features (Workflows) all call this.
 *
 * For callers outside the API tools there is one function:
 *
 *   import { sendSavedRequest } from '@/apitools/engine';
 *   const r = await sendSavedRequest({ requestId: 'abc', variables: { userId: '42' } });
 *   // r.ok, r.status, r.response?.json, r.tests, r.variables (what scripts set), r.error
 *
 * - `requestId` is the id of a saved request (see `listSavedRequests()`); `collectionId` is
 *   the id of its folder and is optional: it only guards against running a request that was
 *   moved elsewhere.
 * - `variables` are laid over the active environment and the collection variables for this
 *   call only. Nothing is written back unless `commit: true`.
 * - Steps: pre-request script, {{variables}}, auth (an OAuth 2.0 client-credentials token is
 *   fetched when needed), send (Devvy backend, falling back to the browser), the request's
 *   checks, post-response script. gRPC items make a native call through the backend.
 * - Saved requests hold no secret values. Credentials must come from variables, for example
 *   a Bearer token field of `{{token}}`.
 * - It never throws for a failed request: `ok` is false and `error` says why.
 */
import { resolveTemplate, type Variable } from '~/core/variables';
import { secretPending, valueOf, whenSecretsLoaded } from '~/core/secretValues';
import { activeVars, useStore } from '~/state/store';
import {
  buildRequest, decodeBody, emptySecrets, getHeader, type Built, type RequestState, type ResponseData, type Secrets,
} from '@/api/rest-model';
import { loadCollection, loadCollectionVars, runTests, saveCollectionVars, isSecretVarName, type SavedRequest } from '@/api/rest-io';
import { send as sendHttp, type SendOptions } from '@/api/rest-send';
import { readTokens, tokenRequestFor, tokenStatus } from '@/api/rest-auth';
import { runExtraction, type Extraction } from '@/api/rest-extract';
import { applyChanges, runScript, type Exec, type ScriptContext, type ScriptRequest } from '@/api/rest-scripts';
import { jarIdFor } from '@/api/rest-cookies';
import { nativeCall, tlsPayload, requestMessages, emptyLive, applyEvent, detailLines } from '@/api/grpc-native';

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

/** Values scripts set on an environment, by environment id. Memory only: a script often stores a token. */
const runtimeEnv = new Map<string, Record<string, string>>();
const listeners = new Set<() => void>();
export const onVarsChange = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const runtimeEnvVars = (envId: string | null) => runtimeEnv.get(envId ?? 'default') ?? {};
export function clearRuntimeVars(envId: string | null) { runtimeEnv.delete(envId ?? 'default'); listeners.forEach((f) => f()); }

/** Environments (other than the active one) that define every one of these names. */
export function envsDefining(names: string[]): { id: string; name: string }[] {
  const s = useStore.getState();
  return s.envs.filter((e) => e.id !== s.activeEnvId && names.every((n) => e.vars.some((v) => v.key === n)))
    .map((e) => ({ id: e.id, name: e.name }));
}

/** Why a request with undefined {{variables}} was not sent, and what to do about it. */
export function missingVarsMessage(names: string[]): string {
  const list = names.map((n) => `{{${n}}}`).join(', ');
  const s = useStore.getState();
  const active = s.envs.find((e) => e.id === s.activeEnvId)?.name;
  const where = active ? ` in the environment "${active}"` : '';
  const other = envsDefining(names);
  const fix = other.length
    ? `The environment "${other[0].name}" defines ${names.length > 1 ? 'them' : 'it'}: choose it in the environment menu.`
    : `Add ${names.length > 1 ? 'them' : 'it'} to the environment (Variables), or replace ${names.length > 1 ? 'them' : 'it'} with a value.`;
  return `Not sent: ${list} ${names.length > 1 ? 'are' : 'is'} not defined${where}. ${fix}`;
}

/** The variables a request sees right now: collection, active environment, and what scripts set this session. */
export function currentVars(extra: Record<string, string> = {}): RunVars {
  const s = useStore.getState();
  const environment: Record<string, string> = {};
  // A secret not loaded yet from the keychain is left out, so it is reported as missing.
  for (const v of activeVars(s)) { const val = valueOf(v); if (val !== undefined) environment[v.key] = val; }
  Object.assign(environment, runtimeEnvVars(s.activeEnvId), extra);
  return { environment, collection: loadCollectionVars(), data: {}, locals: {} };
}

const PERSIST_KEY = 'devvy:rest:persist-script-vars';
export const persistScriptVars = () => { try { return localStorage.getItem(PERSIST_KEY) === '1'; } catch { return false; } };
export const setPersistScriptVars = (on: boolean) => { try { localStorage.setItem(PERSIST_KEY, on ? '1' : '0'); } catch { /* ignore */ } };

/**
 * Keep what scripts changed. Environment values go to memory for this session; with `persist`
 * they are written into the active environment instead (credential-looking names as secret
 * variables). Collection variables are stored, except credential-looking names, which stay in memory.
 */
export function commitVars(changes: { environment: Record<string, string | null>; collection: Record<string, string | null> }, persist: boolean = persistScriptVars()): void {
  const s = useStore.getState();
  const envKeys = Object.keys(changes.environment);
  if (envKeys.length) {
    if (persist) {
      const envs = s.envs.map((e) => {
        if (e.id !== s.activeEnvId) return e;
        let vars = e.vars.filter((v) => changes.environment[v.key] !== null);
        for (const [k, val] of Object.entries(changes.environment)) {
          if (val === null) continue;
          vars = vars.some((v) => v.key === k) ? vars.map((v) => (v.key === k ? { ...v, value: val } : v)) : [...vars, { key: k, value: val, ...(isSecretVarName(k) ? { secret: true } : {}) }];
        }
        return { ...e, vars };
      });
      s.saveEnvs(envs, s.activeEnvId);
    } else {
      const id = s.activeEnvId ?? 'default';
      const next = { ...(runtimeEnv.get(id) ?? {}) };
      // Removing a variable that lives in the stored environment cannot be done in memory; it is blanked for this session.
      for (const [k, val] of Object.entries(changes.environment)) { if (val === null) { if (activeVars(s).some((v) => v.key === k)) next[k] = ''; else delete next[k]; } else next[k] = val; }
      runtimeEnv.set(id, next);
    }
  }
  if (Object.keys(changes.collection).length) saveCollectionVars(applyChanges(loadCollectionVars(), changes.collection));
  if (envKeys.length || Object.keys(changes.collection).length) listeners.forEach((f) => f());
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
export interface StepOptions {
  name?: string; files?: Record<string, Blob>;
  engine?: 'auto' | 'proxy' | 'browser'; cookieJar?: string; signal?: AbortSignal;
  iteration?: number; iterationCount?: number;
  /** Replaceable for tests. */
  send?: (b: Built, engine: 'auto' | 'proxy' | 'browser', o: SendOptions) => Promise<ResponseData>;
  exec?: Exec;
  /** Shared between the steps of a run so one token serves many requests. */
  tokenCache?: Map<string, Pick<Secrets, 'accessToken' | 'refreshToken' | 'tokenExpiresAt'>>;
}

const SCRIPT_BODY_LIMIT = 5_000_000;
const scriptRequest = (b: Built | null, s: RequestState): ScriptRequest => (b
  ? { method: b.method, url: b.url, headers: b.headers.map(([k, v]) => [k, v] as [string, string]), body: b.body ?? null }
  : { method: s.method, url: s.url, headers: s.headers.filter((h) => h.enabled && h.key).map((h) => [h.key, h.value] as [string, string]), body: s.bodyContent || null });
const sameHeaders = (a: [string, string][], b: [string, string][]) => a.length === b.length && a.every((h, i) => h[0] === b[i][0] && h[1] === b[i][1]);

/** Run one HTTP request: scripts, variables, auth, sending and tests. Never throws. */
export async function executeRequest(state: RequestState, secretsIn: Secrets, varsIn: RunVars, o: StepOptions = {}): Promise<StepResult> {
  const t0 = Date.now();
  const send = o.send ?? sendHttp;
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
  if (built.missing.length) return done({ method: built.method, url: built.url, error: missingVarsMessage(built.missing), missing: built.missing });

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

/* ---------------------------------------- gRPC step ---------------------------------------- */

/** A gRPC collection item: the gRPC Tester's settings (no secret values). */
export interface GrpcPayload {
  serverUrl: string; tls?: boolean; timeout?: number; source?: 'proto' | 'reflection';
  protoContent?: string; protoName?: string; protoImports?: { name: string; content: string }[]; descriptorSet?: string;
  service: string; method: string; clientStreaming?: boolean; requestData: string; metadata?: { key: string; value: string; enabled?: boolean }[];
  caCert?: string; serverName?: string; preScript?: string; postScript?: string;
  /** HTTP proxy for the call (grpc-native.ts NativeCall.proxy). */
  proxy?: string;
}
const te = new TextEncoder();
/**
 * Run a gRPC item as a native call through the backend. The post-response script sees
 * `pm.response.code` as the gRPC status code (0 is OK), `pm.response.status` as its name,
 * the trailers as headers, and `pm.response.json()` as the reply (an array for a stream).
 */
export async function executeGrpc(p: GrpcPayload, varsIn: RunVars, o: StepOptions & { call?: typeof nativeCall } = {}): Promise<StepResult> {
  const t0 = Date.now();
  const name = o.name ?? `${p.service}/${p.method}`;
  let vars: RunVars = { ...varsIn, locals: { ...varsIn.locals } };
  const changes = { environment: {} as Record<string, string | null>, collection: {} as Record<string, string | null> };
  const logs: string[] = []; const tests: StepTest[] = [];
  const r = (t: string) => resolveTemplate(t ?? '', mergeVars(vars)).text;
  const done = (patch: Partial<StepResult>): StepResult => ({ name, kind: 'grpc', method: 'GRPC', url: `${p.serverUrl}/${p.service}/${p.method}`, response: null, error: '', tests, logs, changes, vars, skipped: false, elapsed: Date.now() - t0, ...patch });
  try {
    const messages = requestMessages(r(p.requestData), !!p.clientStreaming);
    const target = r(p.serverUrl).trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/+$/, '');
    if (!target) throw new Error('The gRPC item has no server address.');
    const hasSchema = p.source === 'reflection' ? !!p.descriptorSet : !!p.protoContent;
    if (!hasSchema) throw new Error('The gRPC item has no service definition. Open it in the gRPC Tester and save it again.');
    const live = emptyLive({ outbox: messages });
    await (o.call ?? nativeCall)({
      target, tls: tlsPayload({ enabled: !!p.tls, caCert: p.caCert, serverName: p.serverName }), proxy: p.proxy ? r(p.proxy).trim() || null : null,
      metadata: (p.metadata ?? []).filter((m) => m.enabled !== false && m.key).map((m) => [r(m.key).trim().toLowerCase(), r(m.value)] as [string, string]),
      service: p.service, method: p.method, messages, timeout: p.timeout ?? 30,
      ...(p.source === 'reflection' ? { descriptor_set: p.descriptorSet } : { proto_files: [{ name: p.protoName || 'service.proto', content: p.protoContent ?? '' }, ...(p.protoImports ?? [])] }),
    }, { signal: o.signal, onEvent: (e) => { applyEvent(live, e); } });
    const reply = live.messages.length === 1 && live.kind !== 'server_streaming' && live.kind !== 'bidi_streaming' ? live.messages[0] : live.messages;
    const body = JSON.stringify(reply ?? null);
    const res: ResponseData = {
      status: live.code ?? 2, statusText: live.codeName ?? 'UNKNOWN', headers: [...live.headers, ...live.trailers, ['content-type', 'application/json'], ...(live.message ? [['grpc-message', live.message] as [string, string]] : [])],
      body: te.encode(body), elapsed: live.elapsed ?? Date.now() - t0, size: body.length, via: 'proxy', url: `${target}/${p.service}/${p.method}`,
    };
    const why = detailLines(live.details);
    tests.push({ id: 'grpc-status', label: 'gRPC status is OK', pass: res.status === 0, actual: `${res.status} ${res.statusText}${live.message ? `: ${live.message}` : ''}${why.length ? ` (${why.join('; ')})` : ''}`, source: 'check' });
    if (p.postScript?.trim()) {
      const out = await runScript(p.postScript, {
        event: 'test', request: { method: 'GRPC', url: res.url, headers: [], body: r(p.requestData) }, environment: vars.environment, collection: vars.collection, data: vars.data, locals: vars.locals,
        info: { requestName: name, iteration: o.iteration ?? 0, iterationCount: o.iterationCount ?? 1 },
        response: { code: res.status, status: res.statusText, headers: res.headers, body, responseTime: Math.round(res.elapsed), size: res.size },
      }, { exec: o.exec, signal: o.signal });
      logs.push(...out.logs);
      Object.assign(changes.environment, out.environment); Object.assign(changes.collection, out.collection);
      vars = { ...vars, environment: applyChanges(vars.environment, out.environment), collection: applyChanges(vars.collection, out.collection), locals: out.locals };
      out.tests.forEach((t, i) => tests.push({ id: `post-${i}`, label: t.name, pass: t.pass, actual: t.pass ? 'passed' : t.error, source: 'script' }));
      if (!out.ok) tests.push({ id: 'post-error', label: 'Post-response script', pass: false, actual: out.error, source: 'script' });
      return done({ response: res, nextRequest: out.nextRequest });
    }
    return done({ response: res });
  } catch (e) { return done({ error: (e as Error)?.name === 'AbortError' ? 'Cancelled.' : (e as Error).message }); }
}

/** Run any collection item. WebSocket and SSE items are long-lived connections and are skipped. */
export function executeItem(item: SavedRequest, vars: RunVars, o: StepOptions = {}): Promise<StepResult> {
  const kind = item.kind ?? 'http';
  if (kind === 'grpc') return executeGrpc(item.payload as GrpcPayload, vars, { ...o, name: item.name });
  if (kind === 'ws' || kind === 'sse') {
    return Promise.resolve({ name: item.name, kind, method: kind.toUpperCase(), url: item.request?.url ?? '', response: null, error: '', tests: [], logs: ['WebSocket and SSE items are connections that stay open; a run skips them.'], changes: { environment: {}, collection: {} }, vars, skipped: true, elapsed: 0 });
  }
  return executeRequest(item.request, { ...emptySecrets(), ...(item.authRefs ?? {}) }, vars, { ...o, name: item.name });
}

/* ---------------------------------------- the function for other features ---------------------------------------- */

export interface SavedRequestInfo { id: string; name: string; collectionId: string | null; collectionName: string; kind: 'http' | 'grpc' | 'ws' | 'sse'; method: string; url: string }
/** Every saved request, for a picker. `collectionId` is the folder id (null for requests outside a folder). */
export function listSavedRequests(): SavedRequestInfo[] {
  const c = loadCollection();
  return c.requests.map((r) => ({ id: r.id, name: r.name, collectionId: r.folderId ?? null, collectionName: c.folders.find((f) => f.id === r.folderId)?.name ?? '', kind: r.kind ?? 'http', method: r.request?.method ?? '', url: r.request?.url ?? '' }));
}

export interface SendSavedInput {
  requestId: string; collectionId?: string | null;
  /** Laid over the environment for this call. */
  variables?: Record<string, string>;
  /** Keep what the request's scripts set (in memory, or in the environment when the user turned that on). Default false. */
  commit?: boolean;
  signal?: AbortSignal;
}
export interface SendSavedOutput {
  /** True when a response arrived and every test passed. */
  ok: boolean;
  /** HTTP status, or the gRPC status code for gRPC items. 0 when there was no response. */
  status: number;
  response: { status: number; statusText: string; headers: [string, string][]; text: string; json?: unknown; elapsedMs: number; size: number; url: string } | null;
  tests: { name: string; pass: boolean; detail: string }[];
  logs: string[];
  /** Variables the scripts set or removed (null). */
  variables: Record<string, string | null>;
  error: string;
}

/** Send one saved request by id. See the top of this file. */
export async function sendSavedRequest(input: SendSavedInput): Promise<SendSavedOutput> {
  const fail = (error: string): SendSavedOutput => ({ ok: false, status: 0, response: null, tests: [], logs: [], variables: {}, error });
  const item = loadCollection().requests.find((r) => r.id === input.requestId);
  if (!item) return fail(`There is no saved request with the id "${input.requestId}".`);
  if (input.collectionId !== undefined && (item.folderId ?? null) !== (input.collectionId ?? null)) return fail(`The saved request "${item.name}" is not in that collection folder any more.`);
  if (activeVars(useStore.getState()).some(secretPending)) await whenSecretsLoaded(5000);
  const vars = currentVars(input.variables ?? {});
  const step = await executeItem(item, vars, { signal: input.signal, cookieJar: jarIdFor(useStore.getState().activeEnvId) });
  if (input.commit) commitVars(step.changes);
  const res = step.response;
  let text = ''; let json: unknown;
  if (res) { text = decodeBody(res.body, getHeader(res.headers, 'content-type') ?? ''); try { json = JSON.parse(text); } catch { /* not JSON */ } }
  return {
    ok: !!res && !step.error && step.tests.every((t) => t.pass), status: res?.status ?? 0,
    response: res ? { status: res.status, statusText: res.statusText, headers: res.headers, text, ...(json !== undefined ? { json } : {}), elapsedMs: Math.round(res.elapsed), size: res.size, url: res.url } : null,
    tests: step.tests.map((t) => ({ name: t.label, pass: t.pass, detail: t.actual })), logs: step.logs,
    variables: { ...step.changes.collection, ...step.changes.environment },
    error: step.error || (step.skipped ? 'This item was skipped: it is a WebSocket or SSE connection, or its script skipped it.' : ''),
  };
}
