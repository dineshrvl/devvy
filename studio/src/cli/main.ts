/**
 * The `devvy` command: run API Client collections kept as files (docs/guide/git-collections.md)
 * from a terminal or CI, and convert Postman or OpenAPI files into that format.
 *
 *   devvy run <folder> [--env name] [--reporter junit] ...
 *   devvy import <postman.json|openapi.yaml|...> --out <folder>
 *   devvy init <folder> [--name "My API"]
 *
 * Built into one file for Node by `npm run build:cli` (vite.cli.config.ts) into cli/dist/devvy.cjs.
 * See docs/guide/cli.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { importAny } from '@/api/rest-import';
import { writeFiles, MANIFEST, type FileCollection } from '@/api/rest-files';
import { readFolder, writeFolder } from './disk';
import { EXIT, runCommand, UsageError, type Io, type Reporter, type RunArgs } from './run';

export const VERSION = '0.1.0';

export const HELP = `devvy ${VERSION}: run Devvy API Client collections from the command line.

Usage
  devvy run <folder> [options]       Run the collection kept in <folder> (a devvy.yaml is there)
  devvy import <file> --out <folder> Convert a Postman collection or environment, OpenAPI/Swagger,
                                     Insomnia, HAR or curl file into collection files
  devvy init <folder> [--name <n>]   Start an empty collection folder
  devvy --version | --help

Options for run
  --env <name>            Environment from <folder>/environments/ (by name or file name)
  --env-file <file>       Environment from a file (Devvy YAML, or a Postman environment JSON)
  --var <name=value>      Set a variable (repeatable; overrides the environment)
  --data <file>           CSV or JSON data file: one iteration per row
  --iterations <n>        Run the list n times (without --data)
  --folder <name>         Run one folder of the collection
  --bail                  Stop at the first failing request or check
  --timeout <time>        Time limit per request: seconds, or 500ms / 10s (default: each request's own)
  --delay <ms>            Wait between requests
  --insecure              Do not check TLS certificates (test servers only)
  --reporter <list>       cli, junit, json, html; comma separated (default: cli)
  --out <file>            Where the one file reporter writes (default: devvy-report.<ext>)
  --out-dir <dir>         Where file reporters write (default: the current folder)
  --quiet                 Print nothing but problems

Secrets
  Files never hold secret values. Pass them as environment variables DEVVY_VAR_<name>
  (for example DEVVY_VAR_token, or DEVVY_VAR_API_KEY for apiKey) or with --var.

Exit codes: 0 every check passed, 1 a check failed or a request failed, 2 the run could not start.
`;

const REPORTERS: Reporter[] = ['cli', 'junit', 'json', 'html'];

/** Arguments in order; flags with values as --name value or --name=value. */
export function parseArgs(argv: string[]): { positional: string[]; flags: Map<string, string[]> } {
  const BOOL = new Set(['bail', 'insecure', 'quiet', 'help', 'version', 'force', 'no-color']);
  const positional: string[] = [];
  const flags = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { positional.push(...argv.slice(i + 1)); break; }
    if (a === '-h') { flags.set('help', ['']); continue; }
    if (a === '-v') { flags.set('version', ['']); continue; }
    if (!a.startsWith('--')) { positional.push(a); continue; }
    const eq = a.indexOf('=');
    const name = a.slice(2, eq < 0 ? undefined : eq);
    let value: string;
    if (eq >= 0) value = a.slice(eq + 1);
    else if (BOOL.has(name)) value = '';
    else { if (i + 1 >= argv.length) throw new UsageError(`--${name} needs a value.`); value = argv[++i]; }
    flags.set(name, [...(flags.get(name) ?? []), value]);
  }
  return { positional, flags };
}

/** "10", "10s", "500ms", "1.5s" to seconds. */
export function seconds(v: string): number {
  const m = /^(\d+(?:\.\d+)?)(ms|s)?$/.exec(v.trim());
  if (!m) throw new UsageError(`"${v}" is not a time: use seconds (10), or 500ms / 10s.`);
  const n = Number(m[1]) / (m[2] === 'ms' ? 1000 : 1);
  if (!(n > 0)) throw new UsageError('The time limit must be more than 0.');
  return n;
}

function runArgs(positional: string[], flags: Map<string, string[]>): RunArgs {
  const one = (k: string) => flags.get(k)?.at(-1);
  const known = new Set(['env', 'env-file', 'var', 'data', 'iterations', 'folder', 'bail', 'timeout', 'delay', 'insecure', 'reporter', 'out', 'out-dir', 'quiet', 'no-color']);
  for (const k of flags.keys()) if (!known.has(k)) throw new UsageError(`Unknown option --${k}. See devvy --help.`);
  if (!positional[0]) throw new UsageError('Name the collection folder: devvy run <folder>.');
  if (positional.length > 1) throw new UsageError(`Unexpected argument "${positional[1]}".`);
  const vars: Record<string, string> = {};
  for (const v of flags.get('var') ?? []) {
    const eq = v.indexOf('=');
    if (eq < 1) throw new UsageError(`--var takes name=value, not "${v}".`);
    vars[v.slice(0, eq)] = v.slice(eq + 1);
  }
  const reporters = (flags.get('reporter') ?? ['cli']).flatMap((r) => r.split(',')).map((r) => r.trim().toLowerCase()).filter(Boolean);
  for (const r of reporters) if (!REPORTERS.includes(r as Reporter)) throw new UsageError(`Unknown reporter "${r}": use ${REPORTERS.join(', ')}.`);
  const n = (k: string) => { const v = one(k); if (v === undefined) return undefined; const x = Number(v); if (!Number.isInteger(x) || x < 0) throw new UsageError(`--${k} takes a whole number.`); return x; };
  if (one('env') && one('env-file')) throw new UsageError('Use --env or --env-file, not both.');
  return {
    folder: positional[0], env: one('env'), envFile: one('env-file'), vars, data: one('data'), iterations: n('iterations'), subfolder: one('folder'),
    bail: flags.has('bail'), timeout: one('timeout') ? seconds(one('timeout')!) : undefined, insecure: flags.has('insecure'), delay: n('delay') ?? 0,
    reporters: [...new Set(reporters as Reporter[])], out: one('out'), outDir: one('out-dir'), quiet: flags.has('quiet'),
  };
}

function importCommand(positional: string[], flags: Map<string, string[]>, io: Io): number {
  const file = positional[0];
  const out = flags.get('out')?.at(-1);
  if (!file || !out) throw new UsageError('Usage: devvy import <file> --out <folder>.');
  const src = path.resolve(io.cwd, file);
  const dest = path.resolve(io.cwd, out);
  if (fs.existsSync(path.join(dest, MANIFEST)) && !flags.has('force')) throw new UsageError(`${out} already holds a collection. Use --force to replace its files.`);
  let got;
  try { got = importAny(fs.readFileSync(src, 'utf8'), path.basename(src)); } catch (e) { throw new UsageError(`${file}: ${(e as Error).message}`); }
  const fc: FileCollection = {
    name: flags.get('name')?.at(-1) ?? got.name ?? path.basename(dest),
    collection: { folders: got.collection.folders, requests: got.collection.requests.map((r) => (got.authRefs[r.id] ? { ...r, authRefs: got.authRefs[r.id] } : r)) },
    variables: [], environments: got.environments.map((e) => ({ name: e.name, vars: e.vars })),
  };
  const files = writeFiles(fc);
  const { written } = writeFolder(dest, files, { prune: flags.has('force') });
  io.out(`Imported ${fc.collection.requests.length} request${fc.collection.requests.length === 1 ? '' : 's'}${fc.collection.folders.length ? ` in ${fc.collection.folders.length} folder${fc.collection.folders.length === 1 ? '' : 's'}` : ''}${fc.environments.length ? ` and ${fc.environments.length} environment${fc.environments.length === 1 ? '' : 's'}` : ''} into ${out} (${written} file${written === 1 ? '' : 's'}).\n`);
  for (const n of got.notes) io.out(`${n}\n`);
  return EXIT.ok;
}

function initCommand(positional: string[], flags: Map<string, string[]>, io: Io): number {
  const dest = path.resolve(io.cwd, positional[0] ?? 'devvy');
  if (fs.existsSync(path.join(dest, MANIFEST))) throw new UsageError(`${dest} already holds a collection.`);
  if (fs.existsSync(dest) && Object.keys(readFolder(dest)).length) throw new UsageError(`${dest} already holds YAML files; start the collection in an empty folder.`);
  writeFolder(dest, writeFiles({ name: flags.get('name')?.at(-1) ?? path.basename(dest), collection: { folders: [], requests: [] }, variables: [], environments: [] }));
  io.out(`Started a collection in ${positional[0] ?? 'devvy'}. Open it in the API Client (Open folder...) or add request files by hand.\n`);
  return EXIT.ok;
}

/** Run the command line. Returns the exit code; never calls process.exit. */
export async function main(argv: string[], io: Io): Promise<number> {
  try {
    const { positional, flags } = parseArgs(argv);
    if (flags.has('version')) { io.out(`${VERSION}\n`); return EXIT.ok; }
    const [cmd, ...rest] = positional;
    if (flags.has('help') || !cmd || cmd === 'help') { io.out(HELP); return cmd || flags.has('help') ? EXIT.ok : EXIT.usage; }
    if (flags.has('no-color')) io = { ...io, color: false };
    if (cmd === 'run') return await runCommand(runArgs(rest, flags), io);
    if (cmd === 'import') return importCommand(rest, flags, io);
    if (cmd === 'init') return initCommand(rest, flags, io);
    throw new UsageError(`Unknown command "${cmd}". See devvy --help.`);
  } catch (e) {
    if (e instanceof UsageError) { io.err(`devvy: ${e.message}\n`); return EXIT.usage; }
    io.err(`devvy: ${(e as Error)?.stack ?? e}\n`);
    return EXIT.usage;
  }
}

/** The program, when this file is run by Node (not when tests import it). */
export function start() {
  const io: Io = {
    out: (s) => { process.stdout.write(s); }, err: (s) => { process.stderr.write(s); },
    env: process.env, cwd: process.cwd(), color: !!process.stdout.isTTY && !process.env.NO_COLOR,
  };
  main(process.argv.slice(2), io).then((code) => { process.exitCode = code; });
}
