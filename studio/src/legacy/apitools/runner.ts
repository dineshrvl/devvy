/**
 * Engines of the Code Executor.
 *  - browser: JavaScript in a Web Worker inside this app.
 *  - local:   the interpreters and compilers installed on this computer, started by the backend
 *             (POST /api/studio/exec/code: Windows, macOS and Linux alike). Older backends without
 *             it get a bash script through POST /api/execute-script (macOS and Linux only).
 *  - piston / judge0: a code execution host from Connections that speaks one of those two APIs.
 * The backend's /api/code/execute route is not used: it returns a fixed "Hello, World!".
 */
import { authHeaders, baseUrl, EndpointError, sendJson, type Transport } from '@/observe/transport';

export interface RunRequest { language: string; code: string; stdin?: string; args?: string[]; env?: Record<string, string>; timeoutSec?: number; signal?: AbortSignal }
export interface RunResult { stdout: string; stderr: string; exitCode: number | null; ms: number; note?: string; timedOut?: boolean }

export interface Language {
  id: string; name: string; monaco: string; file: string; template: string;
  /** Commands that can run it on this computer, best first. `{file}` is the source file, `{dir}` its folder. */
  local?: { needs: string; run: string }[];
  /** Language name in Piston, and a pattern for Judge0's language names. */
  piston?: string; judge0?: RegExp;
}

export const LANGUAGES: Language[] = [
  { id: 'python', name: 'Python', monaco: 'python', file: 'main.py', piston: 'python', judge0: /^Python \(3/,
    template: 'import sys\n\nname = sys.stdin.readline().strip() or "world"\nprint(f"Hello, {name}!")\n',
    local: [{ needs: 'python3', run: 'python3 -u {file}' }, { needs: 'python', run: 'python -u {file}' }] },
  { id: 'javascript', name: 'JavaScript', monaco: 'javascript', file: 'main.js', piston: 'javascript', judge0: /^JavaScript \(Node/,
    template: 'const name = "world";\nconsole.log(`Hello, ${name}!`);\n',
    local: [{ needs: 'node', run: 'node {file}' }, { needs: 'deno', run: 'deno run -A {file}' }, { needs: 'bun', run: 'bun run {file}' }] },
  { id: 'typescript', name: 'TypeScript', monaco: 'typescript', file: 'main.ts', piston: 'typescript', judge0: /^TypeScript/,
    template: 'const greet = (name: string): string => `Hello, ${name}!`;\nconsole.log(greet("world"));\n',
    local: [{ needs: 'deno', run: 'deno run -A {file}' }, { needs: 'bun', run: 'bun run {file}' }, { needs: 'tsx', run: 'tsx {file}' }, { needs: 'node', run: 'node --experimental-strip-types {file}' }] },
  { id: 'bash', name: 'Bash', monaco: 'shell', file: 'main.sh', piston: 'bash', judge0: /^Bash/,
    template: 'name="${1:-world}"\necho "Hello, $name!"\n', local: [{ needs: 'bash', run: 'bash {file}' }] },
  { id: 'go', name: 'Go', monaco: 'go', file: 'main.go', piston: 'go', judge0: /^Go \(/,
    template: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello, world!")\n}\n', local: [{ needs: 'go', run: 'go run {file}' }] },
  { id: 'rust', name: 'Rust', monaco: 'rust', file: 'main.rs', piston: 'rust', judge0: /^Rust/,
    template: 'fn main() {\n    println!("Hello, world!");\n}\n', local: [{ needs: 'rustc', run: 'rustc -o {dir}/main {file} && {dir}/main' }] },
  { id: 'c', name: 'C', monaco: 'c', file: 'main.c', piston: 'c', judge0: /^C \(GCC/,
    template: '#include <stdio.h>\n\nint main(void) {\n    printf("Hello, world!\\n");\n    return 0;\n}\n', local: [{ needs: 'cc', run: 'cc -o {dir}/main {file} && {dir}/main' }] },
  { id: 'cpp', name: 'C++', monaco: 'cpp', file: 'main.cpp', piston: 'c++', judge0: /^C\+\+ \(GCC/,
    template: '#include <iostream>\n\nint main() {\n    std::cout << "Hello, world!" << std::endl;\n    return 0;\n}\n', local: [{ needs: 'c++', run: 'c++ -std=c++17 -o {dir}/main {file} && {dir}/main' }] },
  { id: 'java', name: 'Java', monaco: 'java', file: 'Main.java', piston: 'java', judge0: /^Java \(/,
    template: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello, world!");\n    }\n}\n', local: [{ needs: 'java', run: 'java {file}' }] },
  { id: 'ruby', name: 'Ruby', monaco: 'ruby', file: 'main.rb', piston: 'ruby', judge0: /^Ruby/, template: 'puts "Hello, world!"\n', local: [{ needs: 'ruby', run: 'ruby {file}' }] },
  { id: 'php', name: 'PHP', monaco: 'php', file: 'main.php', piston: 'php', judge0: /^PHP/, template: '<?php\necho "Hello, world!\\n";\n', local: [{ needs: 'php', run: 'php {file}' }] },
  { id: 'perl', name: 'Perl', monaco: 'perl', file: 'main.pl', piston: 'perl', judge0: /^Perl/, template: 'print "Hello, world!\\n";\n', local: [{ needs: 'perl', run: 'perl {file}' }] },
  { id: 'swift', name: 'Swift', monaco: 'swift', file: 'main.swift', piston: 'swift', judge0: /^Swift/, template: 'print("Hello, world!")\n', local: [{ needs: 'swift', run: 'swift {file}' }] },
  { id: 'lua', name: 'Lua', monaco: 'lua', file: 'main.lua', piston: 'lua', judge0: /^Lua/, template: 'print("Hello, world!")\n', local: [{ needs: 'lua', run: 'lua {file}' }] },
  { id: 'r', name: 'R', monaco: 'r', file: 'main.R', piston: 'rscript', judge0: /^R \(/, template: 'cat("Hello, world!\\n")\n', local: [{ needs: 'Rscript', run: 'Rscript {file}' }] },
  { id: 'powershell', name: 'PowerShell', monaco: 'powershell', file: 'main.ps1', piston: 'powershell',
    template: '$name = if ($args.Count) { $args[0] } else { "world" }\nWrite-Output "Hello, $name!"\n',
    local: [{ needs: 'pwsh', run: 'pwsh -NoProfile -NonInteractive -File {file}' }, { needs: 'powershell', run: 'powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File {file}' }] },
  { id: 'kotlin', name: 'Kotlin', monaco: 'kotlin', file: 'main.kt', piston: 'kotlin', judge0: /^Kotlin/, template: 'fun main() {\n    println("Hello, world!")\n}\n' },
  { id: 'csharp', name: 'C#', monaco: 'csharp', file: 'main.cs', piston: 'csharp', judge0: /^C# /, template: 'using System;\n\nclass Program {\n    static void Main() {\n        Console.WriteLine("Hello, world!");\n    }\n}\n' },
];
export const languageById = (id: string) => LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0];
export const LOCAL_COMMANDS = [...new Set(LANGUAGES.flatMap((l) => (l.local ?? []).map((c) => c.needs)))];

/* ----------------------------------- ANSI ---------------------------------------------- */

export interface AnsiSpan { text: string; cls: string }
const FG: Record<number, string> = { 30: 'text-fg-subtle', 31: 'text-danger', 32: 'text-ok', 33: 'text-warn', 34: 'text-info', 35: 'text-accent', 36: 'text-info', 37: 'text-fg',
  90: 'text-fg-subtle', 91: 'text-danger', 92: 'text-ok', 93: 'text-warn', 94: 'text-info', 95: 'text-accent', 96: 'text-info', 97: 'text-fg' };

/** Split terminal output into spans with token colour classes. Colours and bold/dim/italic/underline are kept; other escape sequences are dropped. */
export function parseAnsi(input: string): AnsiSpan[] {
  const spans: AnsiSpan[] = [];
  let fg = ''; let bold = false; let dim = false; let italic = false; let underline = false;
  const cls = () => [fg, bold && 'font-semibold', dim && 'opacity-60', italic && 'italic', underline && 'underline'].filter(Boolean).join(' ');
  // eslint-disable-next-line no-control-regex
  const re = /\u001b\[([0-9;?]*)([A-Za-z])|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const push = (text: string) => { if (text) spans.push({ text, cls: cls() }); };
  while ((m = re.exec(input))) {
    push(input.slice(last, m.index));
    last = re.lastIndex;
    if (m[2] !== 'm') continue;
    const codes = (m[1] || '0').split(';').map(Number);
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === 0) { fg = ''; bold = dim = italic = underline = false; }
      else if (c === 1) bold = true; else if (c === 2) dim = true; else if (c === 3) italic = true; else if (c === 4) underline = true;
      else if (c === 22) { bold = false; dim = false; } else if (c === 23) italic = false; else if (c === 24) underline = false;
      else if (c === 39) fg = '';
      else if (FG[c]) fg = FG[c];
      else if (c === 38 || c === 48) i += codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 0; // 256-colour and true-colour are not mapped
    }
  }
  push(input.slice(last));
  return spans;
}
export const stripAnsi = (s: string) => parseAnsi(s).map((x) => x.text).join('');

/* ------------------------------- this computer (backend shell) ------------------------- */

export const shq = (s: string) => `'${String(s).replace(/'/g, `'\\''`)}'`;
export const STDERR_MARK = '\n--- STDERR ---\n';
/** The shell route returns stdout and stderr in one string with a marker between them. */
export function splitOutput(output: string): { stdout: string; stderr: string } {
  const i = (output ?? '').lastIndexOf(STDERR_MARK);
  return i < 0 ? { stdout: output ?? '', stderr: '' } : { stdout: output.slice(0, i), stderr: output.slice(i + STDERR_MARK.length) };
}

function heredoc(path: string, content: string, tag: string): string {
  let delim = `DEVVY_${tag}`;
  while (content.split('\n').includes(delim)) delim += '_X';
  return `cat > ${path} <<'${delim}'\n${content}\n${delim}`;
}

/** Which command runs the language, given the commands found on this computer. */
export function localCommand(lang: Language, available: string[]): { needs: string; run: string } | null {
  return (lang.local ?? []).find((c) => available.includes(c.needs)) ?? null;
}

/**
 * The script sent to the backend's shell route: writes the code and stdin to a private
 * temporary folder, runs it with a time limit, and removes the folder.
 */
export function buildLocalScript(lang: Language, cmd: { run: string }, r: RunRequest): string {
  const timeout = Math.min(Math.max(Math.round(r.timeoutSec ?? 10), 1), 120);
  const run = cmd.run.split('{file}').join(`"$D/${lang.file}"`).split('{dir}').join('"$D"');
  const steps = run.split(' && ');
  const last = steps.pop() as string;
  const args = (r.args ?? []).map(shq).join(' ');
  return [
    'D=$(mktemp -d "${TMPDIR:-/tmp}/devvy-run.XXXXXX") || exit 97',
    `trap 'rm -rf "$D"' EXIT`,
    heredoc(`"$D/${lang.file}"`, r.code, 'CODE'),
    heredoc('"$D/stdin.txt"', r.stdin ?? '', 'STDIN'),
    'cd "$D" || exit 97',
    // perl's alarm ends the program when the limit passes; macOS has no timeout(1).
    `limit() { perl -e 'alarm shift; exec @ARGV or exit 127' ${timeout} "$@"; }`,
    ...steps.map((s) => `limit ${s} || exit $?`),
    `limit ${last}${args ? ` ${args}` : ''} < "$D/stdin.txt"`,
    'code=$?',
    `if [ $code -eq 142 ]; then echo "Stopped: the ${timeout} s time limit was reached." >&2; fi`,
    'exit $code',
  ].join('\n');
}

export const probeScript = () => `for c in ${LOCAL_COMMANDS.join(' ')}; do command -v "$c" >/dev/null 2>&1 && echo "$c"; done; exit 0`;

type PostJson = (path: string, body: unknown, signal?: AbortSignal) => Promise<any>;

/** Commands from LOCAL_COMMANDS that exist on this computer. */
export async function probeLocal(post: PostJson, signal?: AbortSignal): Promise<string[]> {
  try {
    const r = await post('/api/studio/exec/code/probe', { names: LOCAL_COMMANDS }, signal);
    if (r && typeof r.found === 'object') return Object.keys(r.found).filter((s) => LOCAL_COMMANDS.includes(s));
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;   // an older backend: ask its shell route below
  }
  const r = await post('/api/execute-script', { script: probeScript() }, signal);
  return String(r?.output ?? '').split('\n').map((s) => s.trim()).filter((s) => LOCAL_COMMANDS.includes(s));
}

export async function runLocal(post: PostJson, available: string[], r: RunRequest): Promise<RunResult> {
  const lang = languageById(r.language);
  const cmd = localCommand(lang, available);
  if (!cmd) throw new Error(`${lang.name} cannot run on this computer: ${lang.local?.length ? `none of ${lang.local.map((c) => c.needs).join(', ')} is installed` : 'no local command is known for it'}.`);
  const started = Date.now();
  const timeout = Math.min(Math.max(Math.round(r.timeoutSec ?? 10), 1), 120);
  let direct: any = null;
  try {
    direct = await post('/api/studio/exec/code', { file: lang.file, code: r.code, steps: cmd.run.split(' && '), stdin: r.stdin ?? '', args: r.args ?? [], env: r.env ?? {}, timeout }, r.signal);
  } catch (e) {
    const msg = String((e as Error)?.message ?? '');
    if ((e as Error)?.name === 'AbortError' || !/404|not found/i.test(msg) || /was not found on this computer/.test(msg)) throw e;
  }
  if (direct && typeof direct.stdout === 'string') {
    return { stdout: direct.stdout, stderr: direct.stderr ?? '', exitCode: typeof direct.exitCode === 'number' ? direct.exitCode : null,
      ms: typeof direct.durationMs === 'number' ? direct.durationMs : Date.now() - started, timedOut: !!direct.timedOut, note: `Ran with ${cmd.needs} on this computer` };
  }
  const res = await post('/api/execute-script', { script: buildLocalScript(lang, cmd, r), env: r.env && Object.keys(r.env).length ? r.env : undefined }, r.signal);
  const { stdout, stderr } = splitOutput(String(res?.output ?? ''));
  const exitCode = typeof res?.exitCode === 'number' ? res.exitCode : null;
  return { stdout, stderr, exitCode, ms: typeof res?.executionTime === 'number' ? Math.round(res.executionTime * 1000) : Date.now() - started, timedOut: exitCode === 142, note: `Ran with ${cmd.needs} on this computer` };
}

/* ----------------------------------- browser worker ------------------------------------ */

/** Source of the worker that runs JavaScript: console output is captured, stdin is available as readline(). */
export const WORKER_SOURCE = `
const fmt = (v) => { if (typeof v === 'string') return v; if (v instanceof Error) return v.stack || String(v); try { const s = JSON.stringify(v, null, 2); return s === undefined ? String(v) : s; } catch { return String(v); } };
const out = (stream) => (...a) => postMessage({ t: stream, s: a.map(fmt).join(' ') + '\\n' });
self.console = { log: out('o'), info: out('o'), debug: out('o'), table: out('o'), dir: out('o'), warn: out('e'), error: out('e'), trace: out('e'), assert: (c, ...a) => { if (!c) out('e')('Assertion failed:', ...a); } };
self.onmessage = async (ev) => {
  const lines = String(ev.data.stdin || '').split('\\n'); let at = 0;
  self.readline = () => (at < lines.length ? lines[at++] : null);
  self.prompt = () => self.readline();
  self.stdin = ev.data.stdin || '';
  self.args = ev.data.args || [];
  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    await new AsyncFunction(ev.data.code)();
    postMessage({ t: 'x', code: 0 });
  } catch (e) { out('e')(e && e.stack ? e.stack : String(e)); postMessage({ t: 'x', code: 1 }); }
};`;

/* ------------------------------ Python in the browser ---------------------------------- */

/** Pyodide (CPython compiled to WebAssembly), loaded from jsDelivr the first time Python runs. */
export const PYODIDE_BASE = 'https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';
/** Languages that run inside the app, with no backend: JavaScript, and Python through Pyodide. */
export const BROWSER_LANGUAGES = ['javascript', 'typescript', 'python', 'ruby', 'lua', 'r'];

export const PY_WORKER_SOURCE = `
importScripts(${JSON.stringify(PYODIDE_BASE)} + 'pyodide.js');
const ready = loadPyodide({ indexURL: ${JSON.stringify(PYODIDE_BASE)} });
ready.then(() => postMessage({ t: 'ready' }), (e) => postMessage({ t: 'fail', s: String(e && e.message || e) }));
onmessage = async (ev) => {
  const py = await ready;
  postMessage({ t: 'start' });
  const { code, stdin, args } = ev.data;
  py.setStdout({ batched: (s) => postMessage({ t: 'o', s: s + '\\n' }) });
  py.setStderr({ batched: (s) => postMessage({ t: 'e', s: s + '\\n' }) });
  const lines = String(stdin || '').split('\\n'); let i = 0;
  py.setStdin({ stdin: () => (i < lines.length && !(i === lines.length - 1 && lines[i] === '') ? lines[i++] : undefined) });
  const g = py.toPy({ __name__: '__main__' });
  try {
    await py.loadPackagesFromImports(code, { messageCallback: () => {} });
    py.globals.set('__devvy_args', py.toPy(args || []));
    py.runPython('import sys\\nsys.argv = ["main.py", *__devvy_args]');
    await py.runPythonAsync(code, { globals: g });
    postMessage({ t: 'x', code: 0 });
  } catch (e) {
    const msg = String(e && e.message || e);
    const exit = /SystemExit: ?(\\d*)/.exec(msg);
    if (exit) { postMessage({ t: 'x', code: Number(exit[1] || 0) }); return; }
    // Hide Pyodide's own frames: the traceback starts at the user's code, as in CPython.
    const at = msg.indexOf('  File "<exec>"');
    const clean = at > 0 && msg.startsWith('Traceback') ? 'Traceback (most recent call last):\\n' + msg.slice(at).replace(/"<exec>"/g, '"main.py"') : msg;
    postMessage({ t: 'e', s: clean.endsWith('\\n') ? clean : clean + '\\n' }); postMessage({ t: 'x', code: 1 });
  } finally { g.destroy(); }
};`;

/* Ruby (ruby.wasm), Lua (wasmoon) and R (webR): each in a module worker, loaded from a CDN the first time. */
const RUBY_WORKER_SOURCE = `import { DefaultRubyVM } from 'https://cdn.jsdelivr.net/npm/@ruby/wasm-wasi@2.10.1/dist/browser/+esm';
const mod = WebAssembly.compileStreaming(fetch('https://cdn.jsdelivr.net/npm/@ruby/3.4-wasm-wasi@2.10.1/dist/ruby+stdlib.wasm'));
onmessage = async (ev) => {
  const { code, stdin, args } = ev.data;
  const log = console.log, warn = console.warn;
  const line = (a) => { const s = a.join(' '); return s.endsWith('\\n') ? s : s + '\\n'; };
  console.log = (...a) => postMessage({ t: 'o', s: line(a) });
  console.warn = (...a) => postMessage({ t: 'e', s: line(a) });
  try {
    const { vm } = await DefaultRubyVM(await mod, { consolePrint: true });
    postMessage({ t: 'start' });
    vm.eval('require "stringio"; $stdout.sync = true');
    vm.eval('$stdin = StringIO.new(' + JSON.stringify(stdin || '') + '); ARGV.replace(' + JSON.stringify(args || []) + '); module Kernel; def gets(*a) = $stdin.gets(*a); def readlines(*a) = $stdin.readlines(*a); end');
    try { vm.eval(code); postMessage({ t: 'x', code: 0 }); }
    catch (e) { const m = String(e && e.message || e); const ex = /SystemExit|exit/.test(m) && /status[: ]+(\\d+)/.exec(m); postMessage({ t: 'e', s: m + '\\n' }); postMessage({ t: 'x', code: ex ? Number(ex[1]) : 1 }); }
  } catch (e) { postMessage({ t: 'e', s: 'Ruby could not load: ' + (e && e.message || e) + '\\n' }); postMessage({ t: 'x', code: 1 }); }
  finally { console.log = log; console.warn = warn; }
};`;
const LUA_WORKER_SOURCE = `import { LuaFactory } from 'https://cdn.jsdelivr.net/npm/wasmoon@1.16.0/+esm';
const factory = new LuaFactory('https://cdn.jsdelivr.net/npm/wasmoon@1.16.0/dist/glue.wasm');
onmessage = async (ev) => {
  const { code, stdin, args } = ev.data;
  const lua = await factory.createEngine();
  postMessage({ t: 'start' });
  try {
    lua.global.set('print', (...a) => postMessage({ t: 'o', s: a.map((x) => x === null || x === undefined ? 'nil' : String(x)).join('\\t') + '\\n' }));
    const lines = String(stdin || '').split('\\n'); let i = 0;
    lua.global.set('__devvy_read', () => (i < lines.length && !(i === lines.length - 1 && lines[i] === '') ? lines[i++] : null));
    lua.global.set('arg', args || []);
    lua.global.set('__devvy_write', (s) => postMessage({ t: 'o', s: String(s) }));
    await lua.doString('io.read = function() return __devvy_read() end; io.write = function(...) local t = {...}; for i=1,#t do t[i]=tostring(t[i]) end; __devvy_write(table.concat(t)) end');
    await lua.doString(code);
    postMessage({ t: 'x', code: 0 });
  } catch (e) { postMessage({ t: 'e', s: String(e && e.message || e) + '\\n' }); postMessage({ t: 'x', code: 1 }); }
  finally { lua.global.close(); }
};`;
const R_WORKER_SOURCE = `import { WebR } from 'https://webr.r-wasm.org/v0.6.1/webr.mjs';
const webR = new WebR({ baseUrl: 'https://webr.r-wasm.org/v0.6.1/' });
const ready = webR.init();
onmessage = async (ev) => {
  const { code } = ev.data;
  await ready;
  postMessage({ t: 'start' });
  const shelter = await new webR.Shelter();
  try {
    const res = await shelter.captureR(code, { withAutoprint: true, captureStreams: true, captureConditions: false });
    for (const o of res.output) postMessage({ t: o.type === 'stderr' ? 'e' : 'o', s: String(o.data) + '\\n' });
    postMessage({ t: 'x', code: 0 });
  } catch (e) { postMessage({ t: 'e', s: String(e && e.message || e) + '\\n' }); postMessage({ t: 'x', code: 1 }); }
  finally { shelter.purge(); }
};`;

const WASM_WORKERS: Record<string, { source: string; module: boolean; name: string; size: string }> = {
  python: { source: PY_WORKER_SOURCE, module: false, name: 'Python (Pyodide)', size: 'about 10 MB' },
  ruby: { source: RUBY_WORKER_SOURCE, module: true, name: 'Ruby (ruby.wasm)', size: 'about 30 MB' },
  lua: { source: LUA_WORKER_SOURCE, module: true, name: 'Lua (wasmoon)', size: 'under 1 MB' },
  r: { source: R_WORKER_SOURCE, module: true, name: 'R (webR)', size: 'about 30 MB' },
};

const live = new Map<string, { worker: Worker; url: string; loaded: boolean }>();
function wasmWorker(lang: string) {
  let w = live.get(lang);
  if (!w) {
    const spec = WASM_WORKERS[lang];
    const url = URL.createObjectURL(new Blob([spec.source], { type: 'text/javascript' }));
    w = { worker: new Worker(url, spec.module ? { type: 'module' } : undefined), url, loaded: false };
    live.set(lang, w);
  }
  return w;
}
function dropWasmWorker(lang: string) {
  const w = live.get(lang);
  if (!w) return;
  w.worker.terminate(); URL.revokeObjectURL(w.url); live.delete(lang);
}

/** A language compiled to WebAssembly, in a Web Worker. It stays loaded between runs; a stop or time-out starts afresh. */
function runWasmInBrowser(r: RunRequest): Promise<RunResult> {
  const lang = r.language;
  const spec = WASM_WORKERS[lang];
  return new Promise((resolve) => {
    const started = Date.now();
    const w = wasmWorker(lang);
    const first = !w.loaded;
    let stdout = ''; let stderr = '';
    const limit = Math.min(Math.max(r.timeoutSec ?? 10, 1), 120);
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The first run downloads Python (about 10 MB, then cached by the browser): allow it a minute.
    const loadTimer = setTimeout(() => { stderr += `${spec.name} did not load within 90 s. Check the connection and try again.\n`; finish(null, true); }, 90_000);
    const finish = (exitCode: number | null, reset = false, extra: Partial<RunResult> = {}) => {
      clearTimeout(timer); clearTimeout(loadTimer);
      w.worker.onmessage = null; w.worker.onerror = null;
      if (reset) dropWasmWorker(lang);
      resolve({ stdout, stderr, exitCode, ms: Date.now() - started,
        note: `Ran with ${spec.name} in a Web Worker inside this app${first ? `; the first run downloads it (${spec.size}), then the browser keeps it` : ''}`, ...extra });
    };
    r.signal?.addEventListener('abort', () => { stderr += 'Stopped.\n'; finish(null, true); });
    w.worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.t === 'ready') { w.loaded = true; return; }
      if (m.t === 'fail') { stderr += `${spec.name} could not load: ${m.s}\n`; finish(1, true); return; }
      if (m.t === 'start') {
        w.loaded = true; clearTimeout(loadTimer);
        timer = setTimeout(() => { stderr += `Stopped: the ${limit} s time limit was reached.\n`; finish(null, true, { timedOut: true }); }, limit * 1000);
        return;
      }
      if (m.t === 'o') stdout += m.s; else if (m.t === 'e') stderr += m.s; else if (m.t === 'x') finish(m.code);
      if (stdout.length + stderr.length > 5_000_000) { stderr += 'Stopped: more than 5 MB of output.\n'; finish(null, true); }
    };
    w.worker.onerror = (e) => { stderr += `${e.message}\n`; finish(1, true); };
    w.worker.postMessage({ code: r.code, stdin: r.stdin ?? '', args: r.args ?? [] });
  });
}

/** TypeScript: types are stripped (sucrase, loaded from a CDN the first time), then it runs as JavaScript. */
async function runTypeScriptInBrowser(r: RunRequest): Promise<RunResult> {
  const sucraseUrl = 'https://esm.sh/sucrase@3.35.1?bundle';
  let js: string;
  try {
    const { transform } = await import(/* @vite-ignore */ sucraseUrl);
    js = transform(r.code, { transforms: ['typescript'], disableESTransforms: true }).code;
  } catch (e) {
    return { stdout: '', stderr: `TypeScript: ${(e as Error).message}\n`, exitCode: 1, ms: 0, note: 'TypeScript is converted to JavaScript inside this app' };
  }
  const res = await runInBrowser({ ...r, language: 'javascript', code: js });
  return { ...res, note: 'Types removed, then ran as JavaScript in a Web Worker inside this app (types are not checked)' };
}

export function runInBrowser(r: RunRequest): Promise<RunResult> {
  if (r.language === 'typescript') return runTypeScriptInBrowser(r);
  if (WASM_WORKERS[r.language]) return runWasmInBrowser(r);
  return new Promise((resolve, reject) => {
    if (r.language !== 'javascript') { reject(new Error('This language does not run inside this app. Choose another engine for it.')); return; }
    const started = Date.now();
    const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
    const worker = new Worker(url);
    let stdout = ''; let stderr = '';
    const limit = Math.min(Math.max(r.timeoutSec ?? 10, 1), 120);
    const done = (exitCode: number | null, extra: Partial<RunResult> = {}) => {
      clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url);
      resolve({ stdout, stderr, exitCode, ms: Date.now() - started, note: 'Ran in a Web Worker inside this app', ...extra });
    };
    const timer = setTimeout(() => { stderr += `Stopped: the ${limit} s time limit was reached.\n`; done(null, { timedOut: true }); }, limit * 1000);
    r.signal?.addEventListener('abort', () => { stderr += 'Stopped.\n'; done(null); });
    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.t === 'o') stdout += m.s; else if (m.t === 'e') stderr += m.s; else if (m.t === 'x') done(m.code);
      if (stdout.length + stderr.length > 5_000_000) { stderr += 'Stopped: more than 5 MB of output.\n'; done(null); }
    };
    worker.onerror = (e) => { stderr += `${e.message}\n`; done(1); };
    worker.postMessage({ code: r.code, stdin: r.stdin ?? '', args: r.args ?? [] });
  });
}

/* ----------------------------------- remote hosts -------------------------------------- */

export type HostKind = 'piston' | 'judge0';
export interface HostInfo { kind: HostKind; api: string; /** language id -> what the host calls it */ languages: Record<string, { name: string; version?: string; id?: number }> }

const b64 = (s: string) => { const b = new TextEncoder().encode(s); let x = ''; b.forEach((c) => { x += String.fromCharCode(c); }); return btoa(x); };
const unb64 = (s?: string | null) => { if (!s) return ''; const x = atob(s.replace(/\s/g, '')); const b = new Uint8Array(x.length); for (let i = 0; i < x.length; i++) b[i] = x.charCodeAt(i); return new TextDecoder().decode(b); };

export function pistonLanguages(runtimes: any[]): HostInfo['languages'] {
  const out: HostInfo['languages'] = {};
  for (const l of LANGUAGES) {
    if (!l.piston) continue;
    const rt = runtimes.filter((r) => r.language === l.piston || (r.aliases ?? []).includes(l.piston) || (l.id === 'javascript' && r.runtime === 'node' && r.language === 'javascript'));
    if (rt.length) { const best = rt[rt.length - 1]; out[l.id] = { name: best.language, version: best.version }; }
  }
  return out;
}
export function judge0Languages(list: any[]): HostInfo['languages'] {
  const out: HostInfo['languages'] = {};
  for (const l of LANGUAGES) {
    const hits = list.filter((x) => l.judge0?.test(String(x.name))).sort((a, b) => a.id - b.id);
    if (hits.length) out[l.id] = { name: hits[hits.length - 1].name, id: hits[hits.length - 1].id };
  }
  return out;
}

/** Find out which API the host speaks by asking for its language list. */
export async function detectHost(apiUrl: string, token?: string, t: Transport = {}, signal?: AbortSignal): Promise<HostInfo> {
  const api = baseUrl(apiUrl);
  const headers = authHeaders(token);
  let lastError: unknown = null;
  for (const path of ['/api/v2/runtimes', '/runtimes']) {
    try {
      const { data } = await sendJson<any[]>({ url: `${api}${path}`, headers, signal, timeoutMs: 10_000 }, t);
      if (Array.isArray(data) && data.some((r) => r?.language && r?.version)) return { kind: 'piston', api: `${api}${path.replace(/\/runtimes$/, '')}`, languages: pistonLanguages(data) };
    } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; lastError = e; if (e instanceof EndpointError && e.kind !== 'http') throw e; }
  }
  try {
    const { data } = await sendJson<any[]>({ url: `${api}/languages`, headers: { ...headers, ...judgeKey(token) }, signal, timeoutMs: 10_000 }, t);
    if (Array.isArray(data) && data.some((r) => typeof r?.id === 'number' && r?.name)) return { kind: 'judge0', api, languages: judge0Languages(data) };
  } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; lastError = e; if (e instanceof EndpointError && e.kind !== 'http') throw e; }
  throw new EndpointError('http', `This host answers, but not as a Piston (GET /api/v2/runtimes) or Judge0 (GET /languages) server.${lastError instanceof Error ? ` Last answer: ${lastError.message}` : ''}`, api);
}
/** Judge0 instances usually take their token in X-Auth-Token rather than Authorization. */
const judgeKey = (token?: string): Record<string, string> => { const t = (token ?? '').trim(); return t && !/\s|:/.test(t) ? { 'X-Auth-Token': t } : {}; };

export async function runRemote(host: HostInfo, token: string | undefined, r: RunRequest, t: Transport = {}): Promise<RunResult> {
  const lang = languageById(r.language);
  const target = host.languages[lang.id];
  if (!target) throw new Error(`This host has no ${lang.name} runtime installed.`);
  const started = Date.now();
  const limitMs = Math.min(Math.max(r.timeoutSec ?? 10, 1), 120) * 1000;
  if (host.kind === 'piston') {
    const { data } = await sendJson<any>({
      method: 'POST', url: `${host.api}/execute`, headers: { ...authHeaders(token), 'Content-Type': 'application/json' }, signal: r.signal, timeoutMs: limitMs + 30_000,
      body: JSON.stringify({ language: target.name, version: target.version, files: [{ name: lang.file, content: r.code }], stdin: r.stdin ?? '', args: r.args ?? [], run_timeout: limitMs }),
    }, t);
    const c = data.compile; const run = data.run ?? {};
    const compileFailed = c && c.code !== 0 && c.code !== null && c.code !== undefined;
    return {
      stdout: run.stdout ?? '', stderr: `${compileFailed || c?.stderr ? `${c.stderr ?? ''}${c.stdout ?? ''}` : ''}${run.stderr ?? ''}`,
      exitCode: compileFailed ? c.code : run.code ?? null, ms: Date.now() - started, timedOut: run.signal === 'SIGKILL',
      note: `Piston, ${target.name} ${target.version ?? ''}${run.signal ? `, ended by ${run.signal}` : ''}`.trim(),
    };
  }
  const { data } = await sendJson<any>({
    method: 'POST', url: `${host.api}/submissions?base64_encoded=true&wait=true`, signal: r.signal, timeoutMs: limitMs + 30_000,
    headers: { ...authHeaders(token), ...judgeKey(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ language_id: target.id, source_code: b64(r.code), stdin: b64(r.stdin ?? ''), command_line_arguments: (r.args ?? []).join(' ') || undefined, cpu_time_limit: Math.min(limitMs / 1000, 15) }),
  }, t);
  const status = data.status?.description ?? '';
  return {
    stdout: unb64(data.stdout), stderr: `${unb64(data.compile_output)}${unb64(data.stderr)}${data.message ? `${unb64(data.message)}\n` : ''}`,
    exitCode: typeof data.exit_code === 'number' ? data.exit_code : data.status?.id === 3 ? 0 : null,
    ms: data.time ? Math.round(Number(data.time) * 1000) : Date.now() - started, timedOut: data.status?.id === 5, note: `Judge0, ${target.name}: ${status}`,
  };
}
