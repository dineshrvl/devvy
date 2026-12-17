/**
 * `devvy run`: run a collection folder (or one of its folders) the way the app's Runner does, and
 * report the result. The steps are the app's own engine (legacy/apitools/engine-core.ts) and run
 * loop (legacy/api/rest-runner.ts); only sending (send.ts) and the script sandbox (sandbox.ts) are
 * Node's.
 */
import fs from 'node:fs';
import path from 'node:path';
import { load as yamlLoad, CORE_SCHEMA } from 'js-yaml';
import { describeProblems, readFiles, canonicalOrder, type FileCollection, type FileVar } from '@/api/rest-files';
import { parseDataFile, runCollection, reportOk, toHtmlReport, toJUnit, toJsonReport, type RunReport, type RunStep } from '@/api/rest-runner';
import { executeSavedHttp, skippedStep, type RunVars } from '@/apitools/engine-core';
import { parseCookies, type ResponseData, type Built } from '@/api/rest-model';
import type { SavedRequest } from '@/api/rest-io';
import { importAny } from '@/api/rest-import';
import { readFolder } from './disk';
import { nodeSend } from './send';
import { quickjsExec } from './sandbox';
import type { Secrets } from '@/api/rest-model';

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
  env: Record<string, string | undefined>;
  cwd: string;
  color?: boolean;
}
export type Reporter = 'cli' | 'junit' | 'json' | 'html';
export interface RunArgs {
  folder: string;
  env?: string; envFile?: string; vars: Record<string, string>;
  data?: string; iterations?: number; subfolder?: string;
  bail: boolean; timeout?: number; insecure: boolean; delay: number;
  reporters: Reporter[]; out?: string; outDir?: string; quiet: boolean;
}

/** Exit codes: 0 every check passed, 1 a check failed or a request could not be sent, 2 the run could not start. */
export const EXIT = { ok: 0, failed: 1, usage: 2 } as const;
export class UsageError extends Error {}

const VAR_PREFIX = 'DEVVY_VAR_';
/** The environment variable a secret is read from: DEVVY_VAR_<name>, or the name in capitals with _ for other characters. */
export const envNamesFor = (key: string) => [`${VAR_PREFIX}${key}`, `${VAR_PREFIX}${key.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`];

function fromProcessEnv(key: string, env: Io['env']): string | undefined {
  for (const n of envNamesFor(key)) if (env[n] !== undefined) return env[n];
  return undefined;
}
/** Variables as a map: secrets from the process environment (or left out, so a request using one says so). */
function varMap(vars: FileVar[], env: Io['env']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of vars) {
    const fromEnv = fromProcessEnv(v.key, env);
    if (fromEnv !== undefined) out[v.key] = fromEnv;
    else if (!v.secret) out[v.key] = v.value;
  }
  return out;
}

/** An --env-file: a Devvy environment file (YAML), or a Postman environment export (JSON). */
function readEnvFile(file: string): { name: string; vars: FileVar[] } {
  const text = fs.readFileSync(file, 'utf8');
  let doc: unknown;
  try { doc = yamlLoad(text, { schema: CORE_SCHEMA }); } catch (e) { throw new UsageError(`${file}: ${(e as Error).message}`); }
  if (doc && typeof doc === 'object' && Array.isArray((doc as { values?: unknown }).values)) {
    const got = importAny(text, file, { keepSecretVariables: true });
    const e = got.environments[0];
    return { name: e?.name ?? path.basename(file), vars: e?.vars ?? [] };
  }
  const d = doc as { name?: unknown; variables?: unknown } | null;
  if (!d || typeof d !== 'object' || (d.variables !== undefined && !Array.isArray(d.variables))) throw new UsageError(`${file}: not an environment file (expected "name:" and a "variables:" list).`);
  return {
    name: String(d.name ?? path.basename(file).replace(/\.\w+$/, '')),
    vars: ((d.variables as Record<string, unknown>[] | undefined) ?? []).filter((v) => v && v.key !== undefined).map((v) => ({ key: String(v.key), value: v.value === undefined || v.value === null ? '' : String(v.value), ...(v.secret === true ? { secret: true } : {}) })),
  };
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', pdf: 'application/pdf', json: 'application/json', txt: 'text/plain', csv: 'text/csv', xml: 'application/xml', zip: 'application/zip' };
/** Files for multipart file fields and file bodies: next to the request file, then at the collection's top. */
function filesFor(item: SavedRequest, root: string): Record<string, Blob> {
  const rel = item.id.startsWith('file:') ? item.id.slice(5) : '';
  const dirs = [path.join(root, path.dirname(rel)), root];
  const find = (name: string) => { for (const d of dirs) { const p = path.resolve(d, name); if (fs.existsSync(p) && fs.statSync(p).isFile()) return p; } return null; };
  const load = (name: string, type?: string) => { const p = find(name); if (!p) return null; return new File([fs.readFileSync(p)], path.basename(p), { type: type || MIME[path.extname(p).slice(1).toLowerCase()] || 'application/octet-stream' }); };
  const files: Record<string, Blob> = {};
  const s = item.request;
  if (s.bodyType === 'multipart') for (const r of s.multipart) if (r.kind === 'file' && r.fileName) { const f = load(r.fileName, r.contentType); if (f) files[r.id] = f; }
  if (s.bodyType === 'binary' && s.binaryName) { const f = load(s.binaryName); if (f) files.__binary = f; }
  return files;
}

/** Cookies for the run: kept per host, sent back to that host (like a browser, without paths or expiry). */
function cookieJar() {
  const jar = new Map<string, Map<string, string>>();
  return {
    wrap(send: ReturnType<typeof nodeSend>): ReturnType<typeof nodeSend> {
      return async (b: Built, engine, o) => {
        const host = (() => { try { return new URL(b.url).hostname; } catch { return ''; } })();
        const stored = jar.get(host);
        const withCookies = o.sendCookies !== false && stored?.size && !b.headers.some(([k]) => k.toLowerCase() === 'cookie')
          ? { ...b, headers: [...b.headers, ['Cookie', [...stored].map(([k, v]) => `${k}=${v}`).join('; ')] as [string, string]] } : b;
        const res: ResponseData = await send(withCookies, engine, o);
        if (o.sendCookies !== false && host) {
          for (const c of parseCookies(res.headers)) {
            const m = jar.get(host) ?? new Map<string, string>();
            if (c.expires && Date.parse(c.expires) < Date.now()) m.delete(c.name); else m.set(c.name, c.value);
            jar.set(host, m);
          }
        }
        return res;
      };
    },
  };
}

/* ---------------------------------------- console output ---------------------------------------- */

function painter(on: boolean) {
  const c = (code: number) => (s: string) => (on ? `\u001b[${code}m${s}\u001b[0m` : s);
  return { green: c(32), red: c(31), dim: c(2), bold: c(1), yellow: c(33) };
}
const fmtMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);
const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

function stepLines(s: RunStep, label: string, p: ReturnType<typeof painter>, iterations: number): string[] {
  const lines = [`${iterations > 1 ? p.dim(`[${s.iteration + 1}] `) : ''}${p.bold(label)}`];
  if (s.skipped) lines.push(`  ${p.dim(`skipped${s.logs[0] ? `: ${s.logs[0]}` : ''}`)}`);
  else if (s.error) lines.push(`  ${s.method} ${s.url}`, `  ${p.red(`error: ${s.error}`)}`);
  else lines.push(`  ${s.method} ${s.url} ${p.dim(`[${s.status} ${s.statusText}, ${fmtSize(s.size)}, ${fmtMs(s.responseMs)}]`)}`);
  for (const t of s.tests) lines.push(t.skipped ? `  ${p.dim(`- ${t.label} (skipped)`)}` : t.pass ? `  ${p.green('ok')}   ${t.label}` : `  ${p.red('FAIL')} ${t.label}${t.actual ? p.dim(`: ${t.actual}`) : ''}`);
  for (const l of s.logs) if (!s.skipped || l !== s.logs[0]) lines.push(`  ${p.dim(`> ${l}`)}`);
  return lines;
}

function summary(r: RunReport, p: ReturnType<typeof painter>): string[] {
  const t = r.totals;
  const verdict = reportOk(r) ? p.green('All checks passed.') : p.red('There were failures.');
  const stopped = { '': '', failure: ' Stopped at the first failure (--bail).', cancelled: ' Cancelled.', script: ' A script ended the run.', loop: ' Stopped: scripts kept jumping back (setNextRequest loop).' }[r.stopped];
  return [
    '',
    `${r.iterations} iteration${r.iterations === 1 ? '' : 's'}, ${t.requests} request${t.requests === 1 ? '' : 's'}, ${t.tests} check${t.tests === 1 ? '' : 's'} (${t.passed} passed, ${t.failed} failed), ${t.errors} error${t.errors === 1 ? '' : 's'}, ${t.skipped} skipped, ${fmtMs(r.durationMs)}.`,
    `${verdict}${stopped}`,
  ];
}

/* ---------------------------------------- the run ---------------------------------------- */

export function loadCollection(folder: string): FileCollection {
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new UsageError(`${folder}: no such folder.`);
  const { collection, problems } = readFiles(readFolder(folder));
  const errors = problems.filter((x) => x.level === 'error');
  if (errors.length) throw new UsageError(`The collection in ${folder} has problems:\n${describeProblems(problems).map((l) => `  ${l}`).join('\n')}`);
  return Object.assign(collection, { warnings: describeProblems(problems) });
}

export async function runCommand(a: RunArgs, io: Io): Promise<number> {
  const root = path.resolve(io.cwd, a.folder);
  const fc = loadCollection(root);
  const p = painter(!!io.color);
  for (const w of (fc as FileCollection & { warnings?: string[] }).warnings ?? []) io.err(p.yellow(w));

  let env: { name: string; vars: FileVar[] } | undefined;
  if (a.envFile) env = readEnvFile(path.resolve(io.cwd, a.envFile));
  else if (a.env) {
    const want = a.env.toLowerCase();
    env = fc.environments.find((e) => e.name.toLowerCase() === want) ?? fc.environments.find((e) => e.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') === want);
    if (!env) throw new UsageError(`There is no environment "${a.env}". The collection has: ${fc.environments.map((e) => e.name).join(', ') || 'none'}.`);
  }
  const environment = env ? varMap(env.vars, io.env) : {};
  // Any DEVVY_VAR_<name> is a variable too, so CI can pass values the files do not declare.
  for (const [k, v] of Object.entries(io.env)) if (k.startsWith(VAR_PREFIX) && v !== undefined && k.length > VAR_PREFIX.length) { const name = k.slice(VAR_PREFIX.length); if (!(name in environment) && ![...fc.variables, ...(env?.vars ?? [])].some((x) => envNamesFor(x.key).includes(k))) environment[name] = v; }
  Object.assign(environment, a.vars);
  const vars: RunVars = { environment, collection: varMap(fc.variables, io.env), data: {}, locals: {} };

  let items = canonicalOrder(fc.collection).requests;
  let runName = fc.name;
  if (a.subfolder) {
    const want = a.subfolder.toLowerCase();
    const folder = fc.collection.folders.find((f) => f.name.toLowerCase() === want || f.id.toLowerCase() === `folder:${want}`);
    if (!folder) throw new UsageError(`There is no folder "${a.subfolder}". The collection has: ${fc.collection.folders.map((f) => f.name).join(', ') || 'none'}.`);
    items = items.filter((r) => r.folderId === folder.id);
    runName = `${fc.name} / ${folder.name}`;
  }
  if (!items.length) throw new UsageError('There are no requests to run.');
  const data = a.data ? parseDataFile(fs.readFileSync(path.resolve(io.cwd, a.data), 'utf8'), a.data) : [];

  const folderName = new Map(fc.collection.folders.map((f) => [f.id, f.name]));
  const labelOf = (id: string) => { const r = items.find((x) => x.id === id); return r ? `${r.folderId ? `${folderName.get(r.folderId)} / ` : ''}${r.name}` : id; };
  const send = cookieJar().wrap(nodeSend({ insecure: a.insecure, timeout: a.timeout }));
  const tokenCache = new Map<string, Pick<Secrets, 'accessToken' | 'refreshToken' | 'tokenExpiresAt'>>();
  const missingMessage = (names: string[]) => `Not sent: ${names.map((n) => `{{${n}}}`).join(', ')} ${names.length > 1 ? 'are' : 'is'} not defined. Pass ${names.length > 1 ? 'them' : 'it'} with --var ${names[0]}=... or the environment variable ${envNamesFor(names[0])[0]}${env ? '' : ', or choose an environment with --env'}.`;

  if (!a.quiet) io.out(`${p.bold(runName)}${env ? p.dim(`  (environment: ${env.name})`) : ''}\n`);
  const { report } = await runCollection(items, vars, (item, v, info) => {
    const kind = item.kind ?? 'http';
    if (kind === 'ws' || kind === 'sse') return Promise.resolve(skippedStep(item, v, 'WebSocket and SSE items are connections that stay open; a run skips them.'));
    if (kind === 'grpc') return Promise.resolve(skippedStep(item, v, 'gRPC items need the Devvy engine; the command-line runner skips them.'));
    return executeSavedHttp(item, v, { ...info, files: filesFor(item, root), send, exec: quickjsExec, missingMessage, tokenCache, engine: 'proxy' });
  }, {
    name: runName, environment: env?.name ?? '', data, iterations: a.iterations ?? 1, delayMs: a.delay, stopOnFailure: a.bail,
    onStep: (s, r) => { if (!a.quiet) io.out(`${stepLines(s, labelOf(s.itemId), p, r.iterations).join('\n')}\n`); },
  });
  if (!a.quiet) io.out(`${summary(report, p).join('\n')}\n`);

  const fileReporters = a.reporters.filter((r) => r !== 'cli');
  if (a.out && fileReporters.length > 1) throw new UsageError('--out names one file; with several reporters use --out-dir.');
  const ext = { junit: 'xml', json: 'json', html: 'html' } as const;
  for (const r of fileReporters) {
    const file = a.out ? path.resolve(io.cwd, a.out) : path.resolve(io.cwd, a.outDir ?? '.', `devvy-report.${ext[r as keyof typeof ext]}`);
    const text = r === 'junit' ? toJUnit(report) : r === 'json' ? toJsonReport(report) : toHtmlReport(report);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    if (!a.quiet) io.out(p.dim(`Wrote the ${r === 'junit' ? 'JUnit' : r.toUpperCase()} report to ${path.relative(io.cwd, file) || file}.\n`));
  }
  return reportOk(report) && report.stopped !== 'loop' ? EXIT.ok : EXIT.failed;
}
