/**
 * devvy-runner: run a saved workflow without the app.
 *
 *   node runner.mjs run <workflow.json> [--input name=value ...] [--engine URL] [--json]
 *
 * The file is a workflow (as saved or exported by the app), an export file with several workflows
 * (the first runs, or the one named by --workflow; the others are available to sub-workflow steps),
 * or a run bundle {workflow, workflows, inputs, vars} as the scheduler writes it.
 *
 * Exit codes: 0 done, 1 the workflow failed, 2 bad arguments or file, 3 cancelled or timed out.
 * Built into one file by `npm run build:runner` (vite.runner.config.ts). See docs/workflows-scheduling.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { setEngine } from '~/platform/engine';
import type { Variable } from '~/core/variables';
import { runWorkflow, type RunResult } from '~/workflows/engine';
import type { Workflow } from '~/workflows/model';
import { makeFile, summarize } from '~/workflows/values';
import { envVariables, mergeVariables, nodeHost } from './host';
import { catalog, guardNetwork, runTool } from './tools';

/** `tools` and `tool`: see tools.ts. */
async function toolsMain(argv: string[], io: Io): Promise<number> {
  if (argv[0] === 'tools') { io.out(`${JSON.stringify(catalog())}\n`); return 0; }
  let file = '', out = '', engine = io.env.DEVVY_ENGINE_URL, timeoutS = 120, noFiles = false, maxText: number | undefined;
  for (let i = 1; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--out') out = argv[++i] ?? '';
    else if (t === '--engine') engine = argv[++i];
    else if (t === '--timeout') timeoutS = Number(argv[++i]);
    else if (t === '--no-files') noFiles = true;
    else if (t === '--max-text') maxText = Number(argv[++i]);
    else if (!t.startsWith('-') && !file) file = t;
    else { io.err(`Unknown option ${t}.\n`); return 2; }
  }
  const badMax = maxText !== undefined && !(Number.isInteger(maxText) && maxText > 0);
  if (!file || (!out && !noFiles) || badMax || !Number.isFinite(timeoutS) || timeoutS <= 0) { io.err('Usage: devvy-runner tool <request.json> (--out <dir> | --no-files) [--timeout <seconds>] [--max-text <chars>]\n'); return 2; }
  let req: any;
  try { req = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { io.err(`${file} is not a readable JSON request.\n`); return 2; }
  // The guard goes in first, so the engine key wrapper (setEngine) sits on top of it.
  guardNetwork(engine);
  if (engine) setEngine(engine, io.env.DEVVY_ENGINE_KEY || undefined);
  const reply = await runTool(req, noFiles ? '' : path.resolve(out), timeoutS * 1000, { noFiles, maxText });
  io.out(`${JSON.stringify(reply)}\n`);
  return reply.ok ? 0 : 1;
}

export const VERSION = '1';

export const USAGE = `Devvy workflow runner

Usage:
  devvy-runner run <workflow.json> [options]

Options:
  --input name=value     Value for a workflow input (by step id). Repeat for each input.
  --input name:=<json>   A JSON value (number, object, list).
  --input name=@file     The contents of a file (a file input gets the file itself).
  --inputs <file.json>   Input values from a JSON object.
  --workflow <id|name>   Which workflow to run when the file holds several.
  --var NAME=value       A variable for {{env.NAME}}. Repeat as needed.
  --allow-secrets        Let the workflow read secret variables (DEVVY_SECRET_<NAME>).
  --engine <url>         The Devvy engine for backend tools, code, SSH and AI steps
                         (default: DEVVY_ENGINE_URL). Its key: DEVVY_ENGINE_KEY or --key.
  --key <key>            The engine key (prefer DEVVY_ENGINE_KEY: arguments show in the process list).
  --out <dir>            Where Output steps save files (default: ./devvy-output).
  --log <file>           Also write the run log to this file.
  --timeout <seconds>    Stop the run after this long.
  --json                 Print the result as one line of JSON.
  --quiet                No progress lines.

Variables: DEVVY_VAR_<NAME>=value and DEVVY_SECRET_<NAME>=value in the environment become
{{env.NAME}}; secret ones are only visible with --allow-secrets or when the workflow allows secrets.

Single tools, for AI assistants (the engine's MCP server):
  devvy-runner tools                              the runnable tools, as JSON
  devvy-runner tool <request.json> --out <dir>    run one tool, print the result as JSON
      --no-files       write nothing: long text is cut, files are only named (hosted connector)
      --max-text <n>   the longest text returned in one part
                   [--timeout <seconds>] [--engine <url>]

Exit codes: 0 done, 1 failed, 2 bad arguments or file, 3 cancelled or timed out.`;

export class UsageError extends Error {}

export interface RunArgs {
  file: string;
  inputs: { name: string; raw: string; json?: boolean; file?: string }[];
  inputsFile?: string;
  workflow?: string;
  vars: Variable[];
  allowSecrets: boolean;
  engine?: string;
  key?: string;
  out?: string;
  log?: string;
  timeoutS?: number;
  json: boolean;
  quiet: boolean;
}

export function parseArgs(argv: string[]): { command: 'help' } | { command: 'version' } | { command: 'run'; args: RunArgs } {
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') return { command: 'help' };
  if (argv[0] === '--version' || argv[0] === '-v') return { command: 'version' };
  if (argv[0] !== 'run') throw new UsageError(`Unknown command "${argv[0]}". Use: devvy-runner run <workflow.json>`);
  const a: RunArgs = { file: '', inputs: [], vars: [], allowSecrets: false, json: false, quiet: false };
  const value = (i: number, flag: string) => {
    const v = argv[i + 1];
    if (v === undefined || (v.startsWith('--') && v.length > 2)) throw new UsageError(`${flag} needs a value.`);
    return v;
  };
  for (let i = 1; i < argv.length; i++) {
    const t = argv[i];
    const [flag, inline] = t.startsWith('--') && t.includes('=') && !t.startsWith('--input') && !t.startsWith('--var') ? [t.slice(0, t.indexOf('=')), t.slice(t.indexOf('=') + 1)] : [t, undefined];
    const take = () => (inline !== undefined ? inline : value(i++, flag));
    switch (flag) {
      case '--input': case '-i': {
        const v = take();
        const m = /^([A-Za-z_][\w]*)(:?=)([\s\S]*)$/.exec(v);
        if (!m) throw new UsageError(`--input needs name=value, got "${v}".`);
        if (m[2] === ':=') a.inputs.push({ name: m[1], raw: m[3], json: true });
        else if (m[3].startsWith('@') && m[3].length > 1) a.inputs.push({ name: m[1], raw: '', file: m[3].slice(1) });
        else a.inputs.push({ name: m[1], raw: m[3] });
        break;
      }
      case '--inputs': a.inputsFile = take(); break;
      case '--workflow': a.workflow = take(); break;
      case '--var': {
        const v = take();
        const eq = v.indexOf('=');
        if (eq < 1) throw new UsageError(`--var needs NAME=value, got "${v}".`);
        a.vars.push({ key: v.slice(0, eq), value: v.slice(eq + 1) });
        break;
      }
      case '--allow-secrets': a.allowSecrets = true; break;
      case '--engine': a.engine = take(); break;
      case '--key': a.key = take(); break;
      case '--out': a.out = take(); break;
      case '--log': a.log = take(); break;
      case '--timeout': {
        const n = Number(take());
        if (!Number.isFinite(n) || n <= 0) throw new UsageError('--timeout needs a number of seconds.');
        a.timeoutS = n;
        break;
      }
      case '--json': a.json = true; break;
      case '--quiet': case '-q': a.quiet = true; break;
      default:
        if (t.startsWith('-')) throw new UsageError(`Unknown option ${t}.`);
        if (a.file) throw new UsageError(`Only one workflow file, got "${a.file}" and "${t}".`);
        a.file = t;
    }
  }
  if (!a.file) throw new UsageError('Name the workflow file: devvy-runner run <workflow.json>');
  return { command: 'run', args: a };
}

export interface Bundle { workflow: Workflow; workflows: Workflow[]; inputs: Record<string, unknown>; vars: Variable[] }

const isWorkflow = (x: any): x is Workflow => !!x && typeof x === 'object' && Array.isArray(x.steps) && Array.isArray(x.edges ?? []);

/** Read any of the accepted file shapes. */
export function loadBundle(data: unknown, pick?: string): Bundle {
  const d = data as any;
  let list: Workflow[] = [];
  let inputs: Record<string, unknown> = {};
  let vars: Variable[] = [];
  let main: Workflow | undefined;
  if (isWorkflow(d)) { main = d; }
  else if (d && isWorkflow(d.workflow)) {
    main = d.workflow; list = Array.isArray(d.workflows) ? d.workflows.filter(isWorkflow) : [];
    inputs = d.inputs && typeof d.inputs === 'object' ? d.inputs : {};
    vars = Array.isArray(d.vars) ? d.vars.filter((v: any) => v && typeof v.key === 'string').map((v: any) => ({ key: v.key, value: String(v.value ?? '') })) : [];
  } else if (d && Array.isArray(d.workflows)) {
    list = d.workflows.filter(isWorkflow);
    main = pick ? list.find((w) => w.id === pick || w.name === pick) : list[0];
    if (!main) throw new UsageError(pick ? `No workflow "${pick}" in this file.` : 'This file holds no workflow.');
  }
  if (!main) throw new UsageError('This is not a Devvy workflow file (no steps).');
  main = { ...main, edges: main.edges ?? [] };
  return { workflow: main, workflows: [main, ...list.filter((w) => w.id !== main!.id)], inputs, vars };
}

/** Input values: the bundle's, then --inputs, then each --input. A file input gets the file itself. */
export function buildInputs(wf: Workflow, base: Record<string, unknown>, args: Pick<RunArgs, 'inputs' | 'inputsFile'>, read = (p: string) => fs.readFileSync(p)): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  if (args.inputsFile) {
    const j = JSON.parse(read(args.inputsFile).toString('utf8'));
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new UsageError('--inputs must be a JSON object of input values.');
    Object.assign(out, j);
  }
  const types = new Map(wf.steps.filter((s) => s.kind === 'input').map((s) => [s.id, String(s.settings?.type ?? 'text')]));
  for (const i of args.inputs) {
    if (!types.has(i.name)) throw new UsageError(`The workflow has no input "${i.name}". Inputs: ${[...types.keys()].join(', ') || 'none'}.`);
    if (i.file !== undefined) {
      const buf = read(i.file);
      out[i.name] = types.get(i.name) === 'files' || types.get(i.name) === 'file' ? [makeFile(new Blob([new Uint8Array(buf)]), path.basename(i.file))] : buf.toString('utf8');
    } else if (i.json) {
      try { out[i.name] = JSON.parse(i.raw); } catch { throw new UsageError(`--input ${i.name}:= needs valid JSON.`); }
    } else out[i.name] = i.raw;
  }
  return out;
}

/** A result that prints as JSON: files become their names, long values are shortened. */
export function plainResult(r: RunResult, saved: string[] = []) {
  return {
    status: r.status, error: r.error, ms: Math.round(r.ms),
    outputs: summarize(r.outputs) as Record<string, unknown>,
    steps: Object.fromEntries(Object.entries(r.steps).map(([id, s]) => [id, { status: s.status, ms: s.ms === undefined ? undefined : Math.round(s.ms), error: s.error, note: s.note }])),
    files: saved,
  };
}

export const exitCode = (r: RunResult) => (r.status === 'done' ? 0 : r.status === 'cancelled' ? 3 : 1);

export interface Io { out(s: string): void; err(s: string): void; env: Record<string, string | undefined> }

export async function main(argv: string[], io: Io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s), env: process.env }): Promise<number> {
  if (argv[0] === 'tools' || argv[0] === 'tool') return toolsMain(argv, io);
  let parsed;
  try { parsed = parseArgs(argv); } catch (e) { io.err(`${(e as Error).message}\n\n${USAGE}\n`); return 2; }
  if (parsed.command === 'help') { io.out(`${USAGE}\n`); return 0; }
  if (parsed.command === 'version') { io.out(`devvy-runner ${VERSION}\n`); return 0; }
  const a = parsed.args;
  const logLines: string[] = [];
  const log = (line: string) => {
    const l = `${new Date().toISOString()} ${line}`;
    logLines.push(l);
    if (!a.quiet) io.err(`${l}\n`);
  };

  let bundle: Bundle;
  let inputs: Record<string, unknown>;
  try {
    let text: string;
    try { text = fs.readFileSync(a.file, 'utf8'); } catch { throw new UsageError(`Cannot read ${a.file}.`); }
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new UsageError(`${a.file} is not valid JSON.`); }
    bundle = loadBundle(data, a.workflow);
    inputs = buildInputs(bundle.workflow, bundle.inputs, a);
  } catch (e) {
    io.err(`${(e as Error).message}\n`);
    return 2;
  }

  const engineUrl = a.engine ?? io.env.DEVVY_ENGINE_URL;
  const key = a.key ?? io.env.DEVVY_ENGINE_KEY;
  if (engineUrl) setEngine(engineUrl, key || undefined);
  const vars = mergeVariables(bundle.vars, envVariables(io.env), a.vars);
  const host = nodeHost({ workflows: bundle.workflows, vars, outDir: a.out, engine: !!engineUrl, log });

  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (a.timeoutS) timer = setTimeout(() => { log(`Timed out after ${a.timeoutS} s.`); ac.abort(); }, a.timeoutS * 1000);
  const onSignal = () => { log('Cancelled.'); ac.abort(); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  log(`run ${bundle.workflow.name || bundle.workflow.id}${engineUrl ? ` (engine ${engineUrl})` : ' (no engine: backend steps will fail)'}`);
  const result = await runWorkflow(bundle.workflow, {
    host, inputs, signal: ac.signal, allowSecrets: a.allowSecrets || bundle.workflow.allowSecrets,
    onEvent: (e) => {
      if (e.type !== 'step') return;
      const s = e.state;
      if (s.status === 'done' || s.status === 'failed' || s.status === 'skipped') {
        log(`${s.status.padEnd(7)} ${e.id}${s.ms !== undefined ? ` ${Math.round(s.ms)} ms` : ''}${s.error ? `: ${s.error}` : s.note ? ` (${s.note})` : ''}`);
        for (const l of s.logs) log(`        ${e.id}: ${l}`);
      }
    },
  });
  clearTimeout(timer);
  process.off('SIGINT', onSignal);
  process.off('SIGTERM', onSignal);
  for (const i of result.issues.filter((x) => x.level === 'warning')) log(`warning ${i.step ?? ''}: ${i.message}`);
  log(`${result.status} in ${Math.round(result.ms)} ms${result.error ? `: ${result.error}` : ''}`);
  if (a.timeoutS && ac.signal.aborted && result.status !== 'done') result.status = 'cancelled';

  const plain = plainResult(result, host.savedFiles);
  if (a.log) { try { fs.mkdirSync(path.dirname(path.resolve(a.log)), { recursive: true }); fs.writeFileSync(a.log, `${logLines.join('\n')}\n`); } catch (e) { io.err(`Cannot write the log: ${(e as Error).message}\n`); } }
  if (a.json) io.out(`${JSON.stringify(plain)}\n`);
  else {
    io.out(`${result.status === 'done' ? 'Done' : result.status === 'cancelled' ? 'Cancelled' : 'Failed'} in ${(result.ms / 1000).toFixed(1)} s${result.error ? `: ${result.error}` : ''}\n`);
    for (const [id, v] of Object.entries(plain.outputs)) io.out(`${id}: ${typeof v === 'string' ? v : JSON.stringify(v, null, 2)}\n`);
    for (const f of host.savedFiles) io.out(`saved ${f}\n`);
  }
  return exitCode(result);
}
