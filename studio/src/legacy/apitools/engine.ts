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
import { resolveTemplate } from '~/core/variables';
import { secretPending, valueOf, whenSecretsLoaded } from '~/core/secretValues';
import { activeVars, useStore } from '~/state/store';
import { decodeBody, getHeader, type RequestState, type ResponseData, type Secrets } from '@/api/rest-model';
import { loadCollection, loadCollectionVars, saveCollectionVars, isSecretVarName, type SavedRequest } from '@/api/rest-io';
import { send as sendHttp } from '@/api/rest-send';
import { applyChanges, runScript, sandboxExec } from '@/api/rest-scripts';
import {
  executeRequest as executeCore, executeSavedHttp, mergeVars, skippedStep, type RunVars, type StepOptions, type StepResult, type StepTest,
} from './engine-core';
import { jarIdFor } from '@/api/rest-cookies';
export * from './engine-core';

import { nativeCall, tlsPayload, requestMessages, emptyLive, applyEvent, detailLines } from '@/api/grpc-native';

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

/** Run one HTTP request in the app: the shared engine (engine-core.ts) with the app's sending and sandbox. Never throws. */
export function executeRequest(state: RequestState, secrets: Secrets, vars: RunVars, o: StepOptions = {}): Promise<StepResult> {
  return executeCore(state, secrets, vars, { ...o, send: o.send ?? sendHttp, exec: o.exec ?? sandboxExec, missingMessage: o.missingMessage ?? missingVarsMessage });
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
  if (kind === 'ws' || kind === 'sse') return Promise.resolve(skippedStep(item, vars, 'WebSocket and SSE items are connections that stay open; a run skips them.'));
  return executeSavedHttp(item, vars, { ...o, send: o.send ?? sendHttp, exec: o.exec ?? sandboxExec, missingMessage: o.missingMessage ?? missingVarsMessage });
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
