/**
 * The EngineHost for Node: what the workflow engine needs when it runs outside the app (the
 * command-line runner, scheduled runs). No DOM:
 * - tools come from the same registry as the app (backend tools call the engine with its key),
 * - API request steps go through the engine's HTTP proxy when there is one, else Node's fetch,
 * - JavaScript steps run in a fresh `node:vm` context with no require, process or network,
 * - Output steps save files into an output folder,
 * - variables are given (non-secret) or read from DEVVY_SECRET_<NAME> environment variables.
 */
import vm from 'node:vm';
import fs from 'node:fs/promises';
import path from 'node:path';
import { findEntry } from '~/core/registry';
import type { Mode, Tool } from '~/core/types';
import type { Variable } from '~/core/variables';
import { api, BackendDown, type ApiClient } from '~/platform/api';
import { sendViaBackend } from '~/workflows/steps/http';
import type { Catalog, EngineHost, HttpRequest, HttpResponse, SandboxRun } from '~/workflows/steps';
import type { Workflow } from '~/workflows/model';

export function findMode(id: string): { mode: Mode; tool: Tool } | undefined {
  if (!id) return undefined;
  const e = findEntry(id);
  if (!e) return undefined;
  const mode = e.mode ?? e.tool.modes?.find((m) => m.id === id) ?? (e.tool.modes?.length === 1 ? e.tool.modes[0] : undefined);
  return mode ? { mode, tool: e.tool } : undefined;
}

export const SECRET_PREFIX = 'DEVVY_SECRET_';
export const VAR_PREFIX = 'DEVVY_VAR_';

/** Variables from the environment: DEVVY_VAR_<NAME> (plain) and DEVVY_SECRET_<NAME> (secret). */
export function envVariables(env: Record<string, string | undefined>): Variable[] {
  const out: Variable[] = [];
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (k.startsWith(SECRET_PREFIX) && k.length > SECRET_PREFIX.length) out.push({ key: k.slice(SECRET_PREFIX.length), value: v, secret: true });
    else if (k.startsWith(VAR_PREFIX) && k.length > VAR_PREFIX.length) out.push({ key: k.slice(VAR_PREFIX.length), value: v });
  }
  return out;
}

/** Later lists win for the same name. */
export function mergeVariables(...lists: Variable[][]): Variable[] {
  const m = new Map<string, Variable>();
  for (const l of lists) for (const v of l) if (v?.key) m.set(v.key, v);
  return [...m.values()];
}

/** JavaScript steps: a fresh context per run, with only input, options, vars and console. */
export async function runCodeInVm(code: string, data: { input: string; options: Record<string, unknown>; vars: Record<string, string> }, opts: { timeoutMs?: number; signal?: AbortSignal }): Promise<SandboxRun> {
  const logs: string[] = [];
  const show = (x: unknown) => (typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })());
  const sandboxConsole = Object.freeze({ log: (...a: unknown[]) => { if (logs.length < 500) logs.push(a.map(show).join(' ')); } });
  const ctx = vm.createContext({ input: data.input, options: structuredClone(data.options), vars: { ...data.vars }, console: sandboxConsole }, { codeGeneration: { strings: false, wasm: false } });
  const timeoutMs = Math.max(100, opts.timeoutMs ?? 30_000);
  try {
    const p = vm.runInContext(`(async () => {\n${code}\n})()`, ctx, { timeout: timeoutMs, filename: 'transform.js' }) as Promise<unknown>;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const v = await Promise.race([
      p,
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(`Timed out after ${timeoutMs} ms.`)), timeoutMs); }),
      new Promise<never>((_, rej) => { opts.signal?.addEventListener('abort', () => rej(new DOMException('Cancelled', 'AbortError')), { once: true }); }),
    ]).finally(() => clearTimeout(timer));
    // Values from another context: copy them into this one.
    const plain = v === undefined ? undefined : JSON.parse(JSON.stringify(v));
    return typeof plain === 'string' ? { ok: true, text: plain, json: false, logs } : { ok: true, text: JSON.stringify(plain ?? null), json: true, logs };
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    return { ok: false, error: String((e as Error)?.message ?? e), logs };
  }
}

/** Node's fetch, for runs without an engine. TLS checks cannot be turned off here. */
async function directHttp(req: HttpRequest, signal: AbortSignal): Promise<HttpResponse> {
  const t0 = Date.now();
  const timeout = AbortSignal.timeout(Math.max(1, Math.min(300, req.timeoutS || 30)) * 1000);
  const res = await fetch(req.url, {
    method: req.method, headers: req.headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req.body,
    redirect: req.followRedirects ? 'follow' : 'manual',
    signal: AbortSignal.any([signal, timeout]),
  });
  const body = await res.text();
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => { headers[k] = v; });
  return { status: res.status, statusText: res.statusText, headers, body, ms: Date.now() - t0, size: Buffer.byteLength(body) };
}

const safeName = (name: string) => path.basename(String(name || 'output').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')) || 'output';

export interface NodeHostOptions {
  workflows?: Workflow[];
  vars?: Variable[];
  /** Folder for files saved by Output steps. */
  outDir?: string;
  /** Whether an engine is configured (API requests then go through its proxy). */
  engine?: boolean;
  api?: ApiClient;
  http?: EngineHost['http'];
  log?: (line: string) => void;
}

export function nodeHost(o: NodeHostOptions = {}): EngineHost & { savedFiles: string[] } {
  const savedFiles: string[] = [];
  const catalog: Catalog = { mode: findMode, workflow: (id) => o.workflows?.find((w) => w.id === id) };
  const client = o.api ?? api;
  const host: EngineHost & { savedFiles: string[] } = {
    catalog,
    api: client,
    env: o.vars ?? [],
    runCode: runCodeInVm,
    http: o.http ?? (async (req, signal) => {
      if (o.engine) {
        try { return await sendViaBackend(host, req, signal); } catch (e) { if (!(e instanceof BackendDown)) throw e; }
      }
      return directHttp(req, signal);
    }),
    saveFile: async (name, blob) => {
      const dir = path.resolve(o.outDir ?? 'devvy-output');
      await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, safeName(name));
      await fs.writeFile(file, Buffer.from(await blob.arrayBuffer()));
      savedFiles.push(file);
      o.log?.(`saved ${file}`);
      return file;
    },
    savedFiles,
  };
  return host;
}
