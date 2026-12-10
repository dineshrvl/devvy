/**
 * Running an onboarded tool (devvy-tool.json version 2). Loaded on first run, never at start-up.
 *
 * Where it runs:
 *   backend none       in the app's sandboxed worker (usertools/sandbox.ts): no network, no app access
 *   command, container in the local engine only (never the hosted web app), after the person trusts it
 *   http with start    the engine starts the service on this computer, then calls it
 *   http remote        through the engine when it is running; else straight from the browser (hosted
 *                      web app), after trust on this device, only to the declared hosts
 *   company server     command, container and local http tools run on the company server instead when
 *                      "Where tools run" says so (platform/companyServer.ts; always in the web app on
 *                      the company server). The server's administrator added and trusted the tool
 *                      there; its secrets come from the person's variables, else the server's copy.
 * Request: { devvy: 1, tool, inputs, options } (+ items for bulk). Reply: { outputs } | { files } | { error }.
 */
import type { KvRow, Output, RunContext } from '~/core/types';
import { activeVars, useStore, type UserToolDef } from '~/state/store';
import { valueOf, secretPending, whenSecretsLoaded } from '~/core/secretValues';
import { api, BackendDown } from '~/platform/api';
import { HOSTED } from '~/platform/hosted';
import { companyCall, companyUrl, setToolRunsOn, toolsRunOn, useCompany } from '~/platform/companyServer';
import { askConfirm } from '~/components/ask';
import { runUserCode } from '../sandbox';
import { checkReply, hostAllowed, LIMITS, type Manifest, type ManifestOutput } from './manifest.mjs';
import { trustedHere, trustHere, trustPrompt } from './trust';

export type Reply = { outputs?: Record<string, unknown>; files?: { name: string; base64?: string; mime?: string }[]; items?: Reply[]; error?: string };
export interface PackageRequest { inputs: Record<string, unknown>; options: Record<string, unknown>; items?: { inputs: Record<string, unknown>; options?: Record<string, unknown> }[] }

/** Where this tool's backend runs. */
export function runsWhere(m: Manifest): 'sandbox' | 'engine' | 'remote' {
  const b = m.backend;
  if (b.type === 'none') return 'sandbox';
  if (b.type === 'http' && !b.start && b.url && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(b.url)) return 'remote';
  return 'engine';
}

/** Whether this tool runs on the company server on this device now. */
export const onCompany = (m: Manifest): boolean => runsWhere(m) === 'engine' && toolsRunOn(m.id) === 'company';

/** Why this tool cannot run here, or null. */
export function cannotRunHere(m: Manifest, hosted = HOSTED): string | null {
  const where = runsWhere(m);
  if (where === 'engine' && onCompany(m)) return null;
  if (where === 'engine' && hosted) {
    return m.backend.type === 'http'
      ? 'This tool starts a service on your computer. Use it in the Devvy desktop app or the editor extension, where the local engine can run it.'
      : `This tool runs a ${m.backend.type === 'container' ? 'container' : 'program'} on your computer. The web app never runs programs: use the Devvy desktop app or the editor extension.`;
  }
  return null;
}

const b64 = async (f: Blob): Promise<string> => {
  const bytes = new Uint8Array(await f.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The request from the workbench's inputs (files as [{ name, base64 }]). */
export async function buildRequest(m: Manifest, ctx: Pick<RunContext, 'input' | 'files' | 'opt'>): Promise<{ req: PackageRequest; files: Record<string, { name: string; base64: string }[]> }> {
  const inputs: Record<string, unknown> = {};
  const files: Record<string, { name: string; base64: string }[]> = {};
  for (const i of m.inputs) {
    if (i.kind === 'file') files[i.id] = await Promise.all((ctx.files[i.id] ?? []).map(async (f) => ({ name: f.name, base64: await b64(f) })));
    else inputs[i.id] = ctx.input[i.id] ?? '';
  }
  const options = Object.fromEntries(m.options.map((o) => [o.id, ctx.opt[o.id] ?? o.default]));
  return { req: { inputs, options }, files };
}

/** Values of the secret variables the manifest declares (by its secret's name), nothing else. */
export async function declaredSecrets(m: Manifest): Promise<Record<string, string>> {
  const declared = m.backend.secrets ?? [];
  if (!declared.length) return {};
  if (activeVars(useStore.getState()).some(secretPending)) await whenSecretsLoaded(5000);
  const vars = activeVars(useStore.getState());
  const out: Record<string, string> = {};
  for (const s of declared) {
    const v = vars.find((x) => x.key === (s.variable ?? s.name));
    const value = v ? valueOf(v) : undefined;
    if (value !== undefined) out[s.name] = value;
    else if (s.required) throw new Error(`This tool needs the variable ${s.variable ?? s.name}${s.description ? ` (${s.description})` : ''}. Add it in Variables, in the active environment.`);
  }
  return out;
}

/** An engine error's message and code ({ detail: { message, code } } comes through api.ts as JSON text). */
export function engineError(e: unknown): { message: string; code?: string } {
  const msg = e instanceof Error ? e.message : String(e);
  try { const d = JSON.parse(msg); if (d && typeof d.message === 'string') return { message: d.message, code: d.code }; } catch { /* plain text */ }
  return { message: msg };
}

/** Ask the person to trust an engine tool as the engine has it, and record it there. */
async function trustInEngine(id: string, changed: boolean): Promise<boolean> {
  const t = await api.json<{ manifest: Manifest; fingerprint: string }>('GET', `/studio/toolhost/tools/${encodeURIComponent(id)}`);
  if (!t.fingerprint) return false;
  if (!await askConfirm(trustPrompt(t.manifest, changed))) return false;
  await api.json('POST', `/studio/toolhost/tools/${encodeURIComponent(id)}/trust`, { fingerprint: t.fingerprint });
  return true;
}

/** Values of declared secrets the person has here; the company server fills in the rest from its own copy. */
async function secretsWeHave(m: Manifest): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!(m.backend.secrets ?? []).length) return out;
  if (activeVars(useStore.getState()).some(secretPending)) await whenSecretsLoaded(5000);
  const vars = activeVars(useStore.getState());
  for (const s of m.backend.secrets ?? []) {
    const v = vars.find((x) => x.key === (s.variable ?? s.name));
    const value = v ? valueOf(v) : undefined;
    if (value !== undefined && value !== '') out[s.name] = value;
  }
  return out;
}

/** On the company server, as the signed-in person (backend/company/runs.py). */
export async function viaCompany(m: Manifest, req: PackageRequest, files: Record<string, unknown>, signal?: AbortSignal): Promise<Reply> {
  const st = useCompany.getState();
  if (st.status !== 'signed-in') {
    st.set({ dialog: true });
    throw new Error(`This tool runs on the company server (${companyUrl()}). Sign in to it first: Settings › Where tools run.`);
  }
  const secrets = await secretsWeHave(m);
  try {
    return await companyCall<Reply>('POST', `/studio/toolhost/tools/${encodeURIComponent(m.id)}/run`, { ...req, files, secrets }, signal);
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    if (err.status === 404) throw new Error(`${m.name} is not on the company server. Ask its administrator to add it, or run it on this computer (Settings › Where tools run).`);
    if (err.code === 'secrets') throw new Error(`${err.message}\nOr keep the value on the company server: Settings › Where tools run › Secret variables.`);
    throw new Error(err.message);
  }
}

async function viaEngine(m: Manifest, req: PackageRequest, files: Record<string, unknown>, signal?: AbortSignal): Promise<Reply> {
  const secrets = await declaredSecrets(m);
  const call = () => api.json<Reply>('POST', `/studio/toolhost/tools/${encodeURIComponent(m.id)}/run`, { ...req, files, secrets }, signal);
  try { return await call(); }
  catch (e) {
    if (e instanceof BackendDown) throw new Error('This tool runs in the Devvy engine on your computer, and the engine is not running. Start the desktop app (or the engine) and try again.');
    const err = engineError(e);
    if (err.code === 'untrusted' || err.code === 'changed') {
      if (!await trustInEngine(m.id, err.code === 'changed')) throw new Error('Not run: the tool is not trusted on this computer.');
      try { return await call(); } catch (e2) { throw new Error(engineError(e2).message); }
    }
    if (err.code === 'not_found' || /not added|no tool/i.test(err.message)) throw new Error(`${err.message}\nAdd it again in the Tool Builder (Add a tool), or install it from your catalog in Settings.`);
    if (err.code === 'runtime' && companyUrl()) {
      // This computer lacks what the tool needs (Java, Docker...): the company server may have it.
      const ok = await askConfirm({ title: 'Run it on the company server?', body: `${err.message}\n\n${m.name} can run on the company server instead. Use the company server for this tool on this device? (Change it any time in Settings › Where tools run.)`, confirmLabel: 'Use the company server' });
      if (ok) { setToolRunsOn(m.id, 'company'); return viaCompany(m, req, files, signal); }
    }
    throw new Error(err.message);
  }
}

/** A remote HTTP tool straight from the browser: trust on this device, declared hosts only, no redirects. */
export async function viaFetch(m: Manifest, req: PackageRequest, files: Record<string, unknown>, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<Reply> {
  const b = m.backend;
  const target = new URL(`${(b.url ?? '').replace(/\/+$/, '')}/run`);
  if (target.protocol !== 'https:') throw new Error('A remote tool must use https:// to be called from the web app.');
  if (!hostAllowed(target.host, b.hosts?.length ? b.hosts : [new URL(b.url!).host])) throw new Error(`${target.host} is not one of the hosts this tool may connect to.`);
  if (!await trustedHere(m)) {
    if (!await askConfirm(trustPrompt(m))) throw new Error('Not run: the tool is not trusted on this device.');
    await trustHere(m);
  }
  const secrets = await declaredSecrets(m);
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  for (const s of b.secrets ?? []) if (s.header && secrets[s.name] !== undefined) headers[s.header] = `${s.prefix ? `${s.prefix} ` : ''}${secrets[s.name]}`;
  const timeout = AbortSignal.timeout(1000 * (b.timeoutSeconds ?? LIMITS.timeoutSeconds.default));
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const fileInputs = Object.fromEntries(Object.entries(files).filter(([, v]) => Array.isArray(v) && v.length));
  const res = await fetcher(target.toString(), { method: 'POST', headers, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal: sig,
    body: JSON.stringify({ devvy: 1, tool: m.id, ...req, inputs: { ...req.inputs, ...fileInputs } }) });
  const ctype = res.headers.get('content-type') ?? '';
  if (ctype.includes('text/event-stream')) return parseSse(await res.text());
  const text = await res.text();
  let reply: Reply;
  try { reply = JSON.parse(text || '{}'); } catch { throw new Error(`The service answered HTTP ${res.status} with something that is not JSON.`); }
  if (!res.ok && !reply.error) reply = { error: `The service answered HTTP ${res.status}.` };
  return reply;
}

/** The result event of a server-sent event stream (event: progress lines are skipped). */
export function parseSse(text: string): Reply {
  let result: Reply | null = null;
  for (const block of text.split(/\r?\n\r?\n/)) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (!data.length || (event !== 'result' && event !== 'message')) continue;
    try { const v = JSON.parse(data.join('\n')); if (v && typeof v === 'object') result = v; } catch { /* skip */ }
  }
  if (!result) throw new Error('The service\'s event stream ended without a result.');
  return result;
}

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const decodeText = (s: string) => new TextDecoder().decode(fromB64(s));

/** A client-side tool: its script in the sandboxed worker, defining run({ inputs, options }). */
export async function viaSandbox(def: Pick<UserToolDef, 'pkg'>, req: PackageRequest, files: Record<string, unknown>, signal?: AbortSignal): Promise<Reply> {
  const m = def.pkg!.manifest;
  const src = def.pkg!.bundle?.[m.backend.script ?? ''];
  if (src === undefined) throw new Error(`The tool's script ${m.backend.script} is missing. Add the tool again.`);
  const code = `${decodeText(src)}\n;if (typeof run !== 'function') throw new Error('${m.backend.script} must define a function run({ inputs, options }).');\nconst __r = response;\nif (__r.items) { const items = []; for (const it of __r.items) { try { items.push(await run({ inputs: it.inputs || {}, options: { ...__r.options, ...(it.options || {}) } })); } catch (e) { items.push({ error: String(e && e.message || e) }); } } return { items }; }\nreturn await run({ inputs: __r.inputs, options: __r.options });`;
  const fileInputs = Object.fromEntries(Object.entries(files).filter(([, v]) => Array.isArray(v) && v.length));
  const r = await runUserCode(code, { input: '', options: req.options, vars: {}, response: { ...req, inputs: { ...req.inputs, ...fileInputs } } }, { allowNetwork: false, signal, timeoutMs: 10_000 });
  if (!r.ok) throw new Error([r.error, ...r.logs].filter(Boolean).join('\n'));
  if (!r.json) return { outputs: { result: r.text ?? '' } };
  return JSON.parse(r.text ?? '{}') as Reply;
}

/** Run the tool once, wherever it runs, and give back its reply. */
export async function callPackage(def: UserToolDef, req: PackageRequest, files: Record<string, unknown> = {}, signal?: AbortSignal): Promise<Reply> {
  const m = def.pkg!.manifest;
  const blocked = cannotRunHere(m);
  if (blocked) throw new Error(blocked);
  const where = runsWhere(m);
  if (where === 'sandbox') return viaSandbox(def, req, files, signal);
  if (where === 'remote' && (HOSTED || !def.pkg!.engine || useStore.getState().backendUp === false)) return viaFetch(m, req, files, signal);
  if (onCompany(m)) return viaCompany(m, req, files, signal);
  return viaEngine(m, req, files, signal);
}

const str = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2));

/** One output value as the app's output. */
export function outputFor(spec: ManifestOutput | undefined, v: unknown): Output {
  const kind = spec?.kind ?? (typeof v === 'string' ? 'text' : 'json');
  if (kind === 'table' && v && typeof v === 'object' && Array.isArray((v as any).columns) && Array.isArray((v as any).rows)) {
    return { kind: 'table', columns: (v as any).columns.map(String), rows: (v as any).rows.map((r: unknown[]) => (Array.isArray(r) ? r : [r]).map((c) => (typeof c === 'number' ? c : str(c)))) };
  }
  if (kind === 'kv' && v && typeof v === 'object') {
    const rows: KvRow[] = Array.isArray(v) ? v.filter((r) => r && typeof r === 'object').map((r: any) => ({ label: String(r.label ?? ''), value: str(r.value ?? ''), hint: r.hint ? String(r.hint) : undefined }))
      : Object.entries(v).map(([label, value]) => ({ label, value: str(value) }));
    return { kind: 'kv', rows };
  }
  if (kind === 'html' && typeof v === 'string') return { kind: 'html', html: v, source: v };
  if (kind === 'json' || typeof v !== 'string') return { kind: 'code', value: str(v), language: 'json' };
  return { kind: 'code', value: v, language: kind === 'code' ? spec?.language : 'plaintext' };
}

/** A reply as the app's output: one part per output, files as downloads, the error as an error. */
export function replyToOutput(reply: Reply, m: Pick<Manifest, 'outputs'>): Output {
  if (!reply || typeof reply !== 'object') throw new Error('The tool gave back no reply.');
  if (typeof reply.error === 'string') throw new Error(reply.error);
  const problems = checkReply(reply, m as Manifest);
  if (reply.items) {
    const parts = reply.items.map((it, i) => ({ title: `Item ${i + 1}`, output: it.error ? { kind: 'code' as const, value: `Error: ${it.error}` } : replyToOutput(it, m) }));
    return parts.length === 1 ? parts[0].output : { kind: 'multi', parts };
  }
  const parts: { title: string; output: Output }[] = [];
  const specs = new Map(m.outputs.map((o) => [o.id, o]));
  for (const [id, v] of Object.entries(reply.outputs ?? {})) parts.push({ title: specs.get(id)?.label ?? id, output: outputFor(specs.get(id), v) });
  const files = (reply.files ?? []).filter((f) => typeof f.base64 === 'string').map((f) => ({ filename: f.name, blob: new Blob([fromB64(f.base64!)], { type: f.mime || 'application/octet-stream' }) }));
  if (files.length) parts.push({ title: files.length === 1 ? files[0].filename : `Files (${files.length})`, output: { kind: 'files', files } });
  if (problems.length) parts.push({ title: 'Contract warnings', output: { kind: 'code', value: problems.map((p) => `• ${p}`).join('\n') } });
  if (!parts.length) return { kind: 'code', value: '' };
  return parts.length === 1 ? parts[0].output : { kind: 'multi', parts };
}

/** The workbench's run for a form tool. */
export async function runPackage(def: UserToolDef, ctx: RunContext): Promise<Output> {
  const m = def.pkg!.manifest;
  const { req, files } = await buildRequest(m, ctx);
  return replyToOutput(await callPackage(def, req, files, ctx.signal), m);
}
