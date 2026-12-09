/**
 * Running cheat sheet examples. Everything reuses a runner the app already has:
 * JavaScript and Python (Pyodide) in Web Workers (legacy/apitools/runner.ts), TypeScript through the
 * compiler inside the code editor (devkit/_playground.ts), SQL in SQLite inside Python, jq compiled to
 * WebAssembly (developer/_jsonQuery.ts), cron through the Cron Helper's engine, Markdown through the
 * Markdown tools. Go, Rust and Java programs go to the Devvy engine, like the Code Executor.
 * Shell, git, docker and cloud commands are never run.
 */
import type { RunKind } from './_cheatsheetMeta';

export interface RunTable { columns: string[]; rows: string[][] }
export interface RunOutput {
  text?: string;
  error?: string;
  tables?: RunTable[];
  /** A page to show in a sandboxed frame. */
  html?: string;
  /** Where and how it ran. */
  note?: string;
}

export const RUN_LABEL: Record<RunKind, string> = {
  js: 'Run', ts: 'Run', python: 'Run', sql: 'Run', regex: 'Test', jq: 'Run', json: 'Validate', yaml: 'Parse', cron: 'Next runs',
  html: 'Preview', css: 'Preview', markdown: 'Preview', go: 'Run on engine', rust: 'Run on engine', java: 'Run on engine',
};
/** Kinds that run as the user types (cheap and local). */
export const LIVE_KINDS = new Set<RunKind>(['regex', 'json', 'yaml', 'cron', 'html', 'css', 'markdown', 'jq']);
export const ENGINE_KINDS = new Set<RunKind>(['go', 'rust', 'java']);

const SQL_MARK = '__DEVVY_SQL__';
/** The Python program that runs SQL in an in-memory SQLite database and prints each result as JSON. */
export function sqlProgram(setup: string, sql: string): string {
  return `import sqlite3, json
db = sqlite3.connect(":memory:", isolation_level=None)
db.executescript(${JSON.stringify(setup)})
out, buf = [], ""
for line in ${JSON.stringify(sql)}.splitlines(keepends=True):
    buf += line
    if sqlite3.complete_statement(buf):
        stmt, buf = buf.strip(), ""
        cur = db.execute(stmt)
        if cur.description:
            out.append({"columns": [d[0] for d in cur.description], "rows": [["NULL" if v is None else str(v) for v in r] for r in cur.fetchall()]})
        else:
            out.append({"done": stmt.split()[0].upper(), "changed": cur.rowcount})
if buf.strip():
    raise SyntaxError("The last statement is not complete: end it with a semicolon.")
print(${JSON.stringify(SQL_MARK)} + json.dumps(out))
`;
}
export function readSqlOutput(stdout: string): { tables: RunTable[]; text: string } {
  const at = stdout.lastIndexOf(SQL_MARK);
  if (at < 0) return { tables: [], text: stdout };
  const res = JSON.parse(stdout.slice(at + SQL_MARK.length)) as ({ columns: string[]; rows: string[][] } | { done: string; changed: number })[];
  const tables = res.filter((r): r is RunTable => 'columns' in r);
  const done = res.filter((r): r is { done: string; changed: number } => 'done' in r).filter((r) => r.changed >= 0).map((r) => `${r.done}: ${r.changed} row${r.changed === 1 ? '' : 's'}`);
  return { tables, text: done.join('\n') };
}

/** /pattern/flags, or a bare pattern (flag g). */
export function parseRegexLiteral(src: string): RegExp {
  const t = src.trim();
  const m = /^\/([\s\S]*)\/([a-z]*)$/.exec(t);
  return m ? new RegExp(m[1], m[2]) : new RegExp(t, 'g');
}
export interface RegexMatch { index: number; text: string; groups: string[] }
export function regexMatches(re: RegExp, text: string, max = 500): RegexMatch[] {
  const out: RegexMatch[] = [];
  if (!re.global && !re.sticky) {
    const m = re.exec(text);
    return m ? [{ index: m.index, text: m[0], groups: m.slice(1).map((g) => g ?? '') }] : [];
  }
  const r = new RegExp(re.source, re.flags);
  let m: RegExpExecArray | null;
  while ((m = r.exec(text)) && out.length < max) {
    out.push({ index: m.index, text: m[0], groups: m.slice(1).map((g) => g ?? '') });
    if (m[0] === '') r.lastIndex++;
  }
  return out;
}

const PREVIEW_STYLE = '<style>body{font:14px/1.5 system-ui,sans-serif;margin:12px;color:#0f172a;background:#fff}table{border-collapse:collapse}td,th{border:1px solid #cbd5e1;padding:2px 6px}pre{background:#f1f5f9;padding:8px;overflow:auto}code{font-family:ui-monospace,monospace}img{max-width:100%}blockquote{border-left:3px solid #cbd5e1;margin-left:0;padding-left:10px;color:#475569}</style>';

/** Engine commands found on this computer, asked once. */
let engineCommands: Promise<string[]> | null = null;

export interface RunInput { kind: RunKind; code: string; input?: string; setup?: string; signal?: AbortSignal }

export async function runExample({ kind, code, input, setup, signal }: RunInput): Promise<RunOutput> {
  switch (kind) {
    case 'js': case 'python': {
      const { runInBrowser } = await import('~/legacy/apitools/runner');
      const r = await runInBrowser({ language: kind === 'js' ? 'javascript' : 'python', code: setup && kind === 'python' ? `${setup}\n${code}` : code, timeoutSec: kind === 'js' ? 10 : 60, signal });
      return { text: r.stdout, error: r.stderr || (r.exitCode ? `Exited with code ${r.exitCode}` : undefined), note: r.note };
    }
    case 'ts': {
      const { compileTypeScript } = await import('../devkit/_playground');
      const { js, errors } = await compileTypeScript(code, 'ts');
      if (errors.length) return { error: errors.join('\n') };
      const { runInBrowser } = await import('~/legacy/apitools/runner');
      const r = await runInBrowser({ language: 'javascript', code: js, timeoutSec: 10, signal });
      return { text: r.stdout, error: r.stderr || undefined, note: 'Compiled with TypeScript inside the app (types are not checked when running), then ran in a Web Worker' };
    }
    case 'sql': {
      const { runInBrowser } = await import('~/legacy/apitools/runner');
      const r = await runInBrowser({ language: 'python', code: sqlProgram(setup ?? '', code), timeoutSec: 60, signal });
      if (r.exitCode) {
        const last = r.stderr.trim().split('\n').pop() ?? 'SQL failed';
        return { error: last.replace(/^sqlite3\.\w+Error: /, 'SQLite: '), note: r.note };
      }
      const { tables, text } = readSqlOutput(r.stdout);
      return { tables, text: text || (tables.length ? '' : 'Done.'), note: 'Ran in an in-memory SQLite database with the sample tables, inside the app' };
    }
    case 'jq': {
      const { runJq } = await import('./_jsonQuery');
      try {
        const out = await runJq(input ?? setup ?? 'null', code);
        return { text: out.map((v) => JSON.stringify(v, null, 2)).join('\n'), note: 'jq 1.8, compiled to WebAssembly, inside the app' };
      } catch (e) { return { error: (e as Error).message }; }
    }
    case 'json': {
      try { return { text: JSON.stringify(JSON.parse(code), null, 2), note: 'Valid JSON' }; }
      catch (e) { return { error: (e as Error).message }; }
    }
    case 'yaml': {
      const { loadAll } = await import('js-yaml');
      try {
        const docs = loadAll(code);
        return { text: docs.map((d) => JSON.stringify(d, null, 2)).join('\n---\n'), note: `Valid YAML: ${docs.length} document${docs.length === 1 ? '' : 's'}, shown as the JSON it means` };
      } catch (e) { return { error: (e as Error).message }; }
    }
    case 'cron': {
      const { explainCron, formatIn, deviceZone } = await import('../devkit/_cron');
      try {
        const info = await explainCron(code.trim(), { count: 5 });
        return { text: [info.description, '', ...info.next.map((d) => formatIn(d)), ...info.notes.map((n) => `\nNote: ${n}`)].join('\n'), note: `Next runs in ${deviceZone()}` };
      } catch (e) { return { error: (e as Error).message }; }
    }
    case 'html': return { html: code };
    case 'css': return { html: `<style>${code}</style>\n${input ?? ''}` };
    case 'markdown': {
      const { mdToHtml } = await import('../text/_md');
      return { html: PREVIEW_STYLE + (await mdToHtml(code)) };
    }
    case 'go': case 'rust': case 'java': {
      const { api } = await import('~/platform/api');
      const { probeLocal, runLocal } = await import('~/legacy/apitools/runner');
      const post = (path: string, body: unknown, s?: AbortSignal) => api.json('POST', path.replace(/^\/api/, ''), body, s);
      try {
        engineCommands ??= probeLocal(post);
        const r = await runLocal(post, await engineCommands, { language: kind, code, timeoutSec: 60, signal });
        return { text: r.stdout, error: r.stderr || (r.exitCode ? `Exited with code ${r.exitCode}` : undefined), note: r.note };
      } catch (e) {
        engineCommands = null;
        const msg = (e as Error).message;
        return { error: /Backend not connected/i.test(msg) ? 'The Devvy engine is not running. Start it (or open Devvy Desktop) to run Go, Rust and Java here, or copy the program.' : msg };
      }
    }
  }
  return { error: `Examples of kind ${kind as string} do not run here.` };
}

export { PREVIEW_STYLE };
