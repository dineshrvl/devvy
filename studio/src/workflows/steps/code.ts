/**
 * Code steps: a node between other steps that takes the upstream value (plus named inputs) and
 * returns a result.
 *
 * - Run JavaScript (kind `js`): in the user-tool sandbox, on any device, the web app included.
 * - Run Python (kind `python`) and Run shell command (kind `shell`): on the local engine, so they
 *   work in the desktop app and VS Code only. Transport: POST /studio/exec/python and
 *   /studio/exec/shell (backend/studio/exec_routes.py), which the public server never serves.
 */
import { BackendDown } from '~/platform/api';
import { resolveTemplate, type EvalInfo } from '../expr';
import type { PortSpec } from '../model';
import { isFile, isTable, tableToRecords } from '../values';
import { choice, type SettingSpec, type StepContext, type StepKind } from './types';

// ---------- shared ----------

/** "name = {{template}}" lines, each filled in with the run's values (objects stay objects). */
export function namedInputs(ctx: StepContext, text: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const info: EvalInfo = { missing: new Set() };
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*[=:]\s*([\s\S]*)$/.exec(line);
    if (!m) throw new Error(`"${line}" is not a named input. Write name = value, for example city = {{inputs.city}}.`);
    out[m[1]] = resolveTemplate(m[2], ctx.scope, info);
  }
  if (info.missing.size) ctx.log(`Unknown name${info.missing.size > 1 ? 's' : ''} in a named input: ${[...info.missing].join(', ')}.`);
  return out;
}

/** A value as plain JSON for code: tables become {columns, rows} (JavaScript) or a list of records (Python, shell). */
export function plain(v: unknown, tables: 'grid' | 'records' = 'grid'): unknown {
  if (isTable(v)) return tables === 'records' ? tableToRecords(v) : { columns: v.columns, rows: v.rows };
  if (isFile(v)) return { name: v.name, type: v.type, size: v.size };
  if (Array.isArray(v)) return v.map((x) => plain(x, tables));
  return v;
}

/** Every input of a code step: its ports (input, second) and its named inputs. */
function codeInputs(ctx: StepContext, tables: 'grid' | 'records'): Record<string, unknown> {
  const ports = Object.fromEntries(Object.entries(ctx.inputs).filter(([, v]) => v !== undefined).map(([k, v]) => [k, plain(v, tables)]));
  const named = Object.fromEntries(Object.entries(namedInputs(ctx, ctx.settings.named)).map(([k, v]) => [k, plain(v, tables)]));
  return { ...ports, ...named };
}

const NAMED: SettingSpec = {
  id: 'named', label: 'Named inputs', kind: 'textarea', raw: true,
  placeholder: 'city = {{inputs.city}}\nrates = {{steps.rates.body.rates}}',
  help: 'Optional. One name = value per line. The code reads them in inputs (and, for shell, as environment variables).',
};
const CODE_PORTS = (): { inputs: PortSpec[]; outputs: PortSpec[] } => ({
  inputs: [{ id: 'input', label: 'Input', type: 'any' }, { id: 'second', label: 'Second input', type: 'any' }],
  outputs: [
    { id: 'output', label: 'Result', type: 'any', primary: true },
    { id: 'stdout', label: 'Printed output', type: 'text' }, { id: 'stderr', label: 'Errors', type: 'text' },
    { id: 'exitCode', label: 'Exit code', type: 'number' },
  ],
});
const timeoutSetting = (def: number): SettingSpec => ({ id: 'timeout', label: 'Time limit', kind: 'number', default: def, help: 'Seconds, up to 600. The code is stopped after this.' });
const seconds = (v: unknown, def: number) => Math.min(600, Math.max(0.1, Number(v) || def));

/** Read text as JSON when it looks like JSON; otherwise keep the text. */
export function maybeJson(text: string): unknown {
  const t = text.trim();
  if (!t) return '';
  if (/^[[{"]/.test(t) || /^(-?\d|true$|false$|null$)/.test(t)) { try { return JSON.parse(t); } catch { /* text */ } }
  return t;
}

export interface ExecResult {
  output: unknown; outputSet: boolean; stdout: string; stderr: string;
  exitCode: number | null; durationMs: number; timedOut: boolean; truncated: boolean; interpreter: string;
}

/** POST to the local engine, with plain words when there is no engine (web app, engine not running). */
export async function callEngine<T>(ctx: StepContext, path: string, body: unknown, what: string): Promise<T> {
  const where = 'Open this workflow in the Devvy desktop app or in VS Code to run it.';
  if (ctx.host.hosted) throw new Error(`${what} runs on your own computer, in the desktop app or VS Code, not on the web app. ${where}`);
  try {
    return await ctx.host.api.json<T>('POST', path, body, ctx.signal);
  } catch (e) {
    if (e instanceof BackendDown) throw new Error(`${what} needs the local engine, which is not running. ${where}`);
    if (/^(404\b|not found$)/i.test((e as Error)?.message ?? '')) throw new Error(`${what} is not available on this backend. ${where} If you use them already, restart the app to update its engine.`);
    throw e;
  }
}

const tail = (s: string, n = 6) => s.trim().split(/\r?\n/).slice(-n).join('\n');

function logRun(ctx: StepContext, r: ExecResult) {
  const out = r.stdout.split(/\r?\n/);
  if (out[out.length - 1] === '') out.pop();
  out.slice(0, 200).forEach((l) => ctx.log(l));
  if (out.length > 200) ctx.log(`... ${out.length - 200} more lines (see the Printed output port).`);
  const err = r.stderr.trim();
  if (err) err.split(/\r?\n/).slice(0, 50).forEach((l) => ctx.log(`stderr: ${l}`));
  if (r.truncated) ctx.log('The output was longer than 5 MB and was cut.');
  ctx.log(`Exit code ${r.exitCode ?? 'none'} in ${r.durationMs} ms${r.interpreter ? ` (${r.interpreter})` : ''}.`);
}

function finish(ctx: StepContext, r: ExecResult, what: string, timeoutS: number, output: unknown) {
  logRun(ctx, r);
  if (r.timedOut) throw new Error(`${what} was stopped after ${timeoutS} s (the time limit).`);
  if (r.exitCode !== 0 && ctx.settings.failOnExit !== false) {
    const why = tail(r.stderr) || tail(r.stdout);
    throw new Error(`${what} ended with exit code ${r.exitCode}${why ? `: ${why}` : '.'}`);
  }
  return { output, stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode };
}

const envVars = (ctx: StepContext) => Object.fromEntries(ctx.host.env.filter((v) => v.key).map((v) => [v.key, v.value]));
const FAIL_ON_EXIT: SettingSpec = { id: 'failOnExit', label: 'Fail on a non-zero exit code', kind: 'toggle', default: true, help: 'Off: the step succeeds and the Exit code port tells you what happened.' };

// ---------- JavaScript ----------

const JS_TEMPLATE = `// input is the value on the Input port; inputs holds every input by name.
// vars holds the active environment's variables (secret ones only if this workflow may use them).
// Return the result. console.log lines appear in the run log.
return input;
`;

export const jsStep: StepKind = {
  kind: 'js', label: 'Run JavaScript', group: 'code', icon: 'Braces',
  description: 'Your own JavaScript between steps. input is the upstream value; return the result. Runs in the same sandbox as user tools: no network, no access to the app, stopped after the time limit. Works everywhere, the web app included.',
  settings: [
    { id: 'code', label: 'Code', kind: 'code', language: 'javascript', default: JS_TEMPLATE },
    NAMED,
    { id: 'timeout', label: 'Time limit', kind: 'number', default: 5, help: 'Seconds. The code is stopped after this.' },
  ],
  create: () => ({ settings: { code: JS_TEMPLATE, timeout: 5 } }),
  ports: () => ({
    inputs: [{ id: 'input', label: 'Input', type: 'any' }, { id: 'second', label: 'Second input', type: 'any' }],
    outputs: [{ id: 'output', label: 'Result', type: 'any', primary: true }, { id: 'logs', label: 'Console', type: 'text' }],
  }),
  async run(ctx) {
    if (!ctx.host.runCode) throw new Error('JavaScript steps need the sandbox, which is not available here.');
    const inputs = codeInputs(ctx, 'grid');
    const code = `const inputs = options.__inputs; input = inputs.input; delete options.__inputs;\n${ctx.settings.code ?? ''}`;
    const r = await ctx.host.runCode(code, { input: '', options: { __inputs: inputs }, vars: envVars(ctx) }, { timeoutMs: Math.max(0.1, Number(ctx.settings.timeout) || 5) * 1000, signal: ctx.signal });
    r.logs.forEach((l) => ctx.log(l));
    if (!r.ok) throw new Error(r.error || 'The code failed.');
    let output: unknown = r.text ?? '';
    if (r.json) { try { output = JSON.parse(r.text ?? 'null'); } catch { /* keep text */ } }
    return { output, logs: r.logs.join('\n') };
  },
};

// ---------- Python ----------

export const PY_TEMPLATE = `# input is the value on the Input port; inputs holds every input by name.
# vars holds the workflow's variables. Set output to return a result
# (lists, dicts, numbers and text all work). print() lines appear in the run log.
data = input
output = data
`;

export const pythonStep: StepKind = {
  kind: 'python', label: 'Run Python', group: 'code', icon: 'FileCode', needsEngine: true,
  description: 'Your own Python between steps. input is the upstream value; set output = ... (or print the result). Uses the Python installed on your computer, so your pip packages work. Runs in the desktop app and VS Code.',
  settings: [
    { id: 'code', label: 'Code', kind: 'code', language: 'python', default: PY_TEMPLATE },
    NAMED,
    { id: 'python', label: 'Python to use', kind: 'text', placeholder: 'python3, a path, or a virtual environment folder', help: 'Empty uses python3 or python on this computer. If there is none, the engine\'s built-in Python runs the code (standard library only). Install packages with your own pip.' },
    { id: 'cwd', label: 'Working folder', kind: 'text', placeholder: '~/projects/data', help: 'Where relative file paths point. Empty uses a temporary folder that is removed after the step.' },
    { id: 'parseJson', label: 'Read printed JSON', kind: 'toggle', default: true, help: 'When output is not set, printed text that is valid JSON becomes data.' },
    FAIL_ON_EXIT,
    timeoutSetting(30),
  ],
  create: () => ({ settings: { code: PY_TEMPLATE, named: '', python: '', cwd: '', parseJson: true, failOnExit: true, timeout: 30 } }),
  ports: CODE_PORTS,
  validate: (step) => (String(step.settings.code ?? '').trim() ? [] : ['Write the Python code to run.']),
  async run(ctx) {
    const s = ctx.settings;
    const inputs = codeInputs(ctx, 'records');
    const timeout = seconds(s.timeout, 30);
    const r = await callEngine<ExecResult>(ctx, '/studio/exec/python', {
      code: String(s.code ?? ''), input: inputs.input ?? null, inputs, vars: envVars(ctx), timeout, python: String(s.python ?? '').trim(), cwd: String(s.cwd ?? '').trim(),
    }, 'Run Python');
    const output = r.outputSet ? r.output : s.parseJson === false ? r.stdout.replace(/\r?\n$/, '') : maybeJson(r.stdout);
    return finish(ctx, r, 'The Python code', timeout, output);
  },
};

// ---------- shell ----------

export const SHELL_CHOICES = choice(['auto', 'Automatic (bash, or PowerShell on Windows)'], ['bash', 'bash'], ['sh', 'sh'], ['zsh', 'zsh'], ['powershell', 'Windows PowerShell'], ['pwsh', 'PowerShell 7 (pwsh)'], ['cmd', 'cmd (Windows)']);
const SH_TEMPLATE = `# The input is on stdin and in $DEVVY_INPUT (as JSON).
# Named inputs are environment variables. What you print is the result.
echo "Hello from $(uname -s)"
`;
const isPowerShell = (sh: unknown) => sh === 'powershell' || sh === 'pwsh';

export const shellStep: StepKind = {
  kind: 'shell', label: 'Run shell command', group: 'code', icon: 'SquareTerminal', needsEngine: true,
  description: 'A shell script between steps: bash on macOS and Linux, PowerShell on Windows. The input arrives on stdin and in DEVVY_INPUT; what it prints is the result. Runs in the desktop app and VS Code.',
  settings: (step) => [
    { id: 'shell', label: 'Shell', kind: 'select', choices: SHELL_CHOICES, default: 'auto' },
    { id: 'script', label: 'Script', kind: 'code', language: isPowerShell(step.settings.shell) ? 'powershell' : 'shell', default: SH_TEMPLATE },
    NAMED,
    { id: 'cwd', label: 'Working folder', kind: 'text', placeholder: '~/projects/site', help: 'Empty uses a temporary folder that is removed after the step.' },
    { id: 'parseJson', label: 'Parse output as JSON', kind: 'toggle', default: false, help: 'Turn the printed text into data when it is valid JSON.' },
    FAIL_ON_EXIT,
    timeoutSetting(30),
  ],
  create: () => ({ settings: { shell: 'auto', script: SH_TEMPLATE, named: '', cwd: '', parseJson: false, failOnExit: true, timeout: 30 } }),
  ports: CODE_PORTS,
  validate: (step) => (String(step.settings.script ?? '').trim() ? [] : ['Write the script to run.']),
  async run(ctx) {
    const s = ctx.settings;
    const inputs = codeInputs(ctx, 'records');
    const timeout = seconds(s.timeout, 30);
    const r = await callEngine<ExecResult>(ctx, '/studio/exec/shell', {
      script: String(s.script ?? ''), input: inputs.input ?? null, inputs, timeout, shell: String(s.shell || 'auto'), cwd: String(s.cwd ?? '').trim(),
    }, 'Run shell command');
    const text = r.stdout.replace(/\r?\n$/, '');
    return finish(ctx, r, 'The script', timeout, s.parseJson ? maybeJson(text) : text);
  },
};
