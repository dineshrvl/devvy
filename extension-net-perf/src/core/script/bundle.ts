/**
 * A k6 script and everything it needs from disk, for running it on load nodes: local modules it imports
 * (`import … from './lib/x.js'`, `require('./x.js')`) and data files it reads with `open('./users.csv')`,
 * followed recursively. Files keep their layout relative to a common root folder, so relative imports and
 * `open()` calls work unchanged on the node. Remote modules (`k6/…`, `https://…`) are left to k6.
 *
 * Only literal paths can be followed: an `open(variable)` is reported so the user can pass the file
 * explicitly. Environment names the script reads (`__ENV.NAME`) are listed so the host can ask for them.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface ScriptBundle {
  /** Common folder of every file. */
  root: string;
  /** The entry script, relative to root (POSIX separators). */
  entry: string;
  /** Every file, the entry included, by its name relative to root. */
  files: { name: string; data: Buffer }[];
  /** Literal paths that were not found. */
  missing: string[];
  /** `open(…)` and imports whose path is not a literal: they cannot be uploaded automatically. */
  dynamic: string[];
  /** `__ENV.NAME` / `__ENV['NAME']` names the scripts read. */
  envNames: string[];
}

const MODULE_EXT = /\.(m?js|cjs|ts)$/i;
const MAX_FILES = 500, MAX_BYTES = 200 * 1024 * 1024;

/** Strip comments (keeps strings), so commented-out imports are not followed. */
export function stripComments(src: string): string {
  let out = '', i = 0;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      const q = c; out += c; i++;
      while (i < src.length && src[i] !== q) { if (src[i] === '\\') { out += src[i++]; } out += src[i++] ?? ''; }
      out += src[i++] ?? '';
      continue;
    }
    out += c; i++;
  }
  return out;
}

export interface References { modules: string[]; opens: string[]; dynamic: string[]; envNames: string[] }

/** Local references of one script's source. */
export function referencesOf(src: string): References {
  const s = stripComments(src);
  const modules = new Set<string>(), opens = new Set<string>(), dynamic = new Set<string>(), env = new Set<string>();
  const lit = `(?:'([^'\\n]*)'|"([^"\\n]*)"|\`([^\`$\\n]*)\`)`;
  const pick = (m: RegExpMatchArray, from = 1) => m[from] ?? m[from + 1] ?? m[from + 2];
  for (const m of s.matchAll(new RegExp(`\\bimport\\s+(?:[^'"\`;]*?\\s+from\\s+)?${lit}`, 'g'))) modules.add(pick(m));
  for (const m of s.matchAll(new RegExp(`\\bexport\\s+[^'"\`;]*?\\s+from\\s+${lit}`, 'g'))) modules.add(pick(m));
  for (const m of s.matchAll(new RegExp(`\\b(?:require|import)\\s*\\(\\s*${lit}\\s*\\)`, 'g'))) modules.add(pick(m));
  for (const m of s.matchAll(/\bopen\s*\(\s*([^),]*)/g)) {
    const arg = m[1].trim();
    const l = new RegExp(`^${lit}$`).exec(arg);
    if (l) opens.add(pick(l)); else if (arg) dynamic.add(`open(${arg})`);
  }
  for (const m of s.matchAll(/\b(?:require|import)\s*\(\s*([^)'"`][^)]*)\)/g)) dynamic.add(`import(${m[1].trim()})`);
  for (const m of s.matchAll(/__ENV\s*(?:\.\s*([A-Za-z_]\w*)|\[\s*['"]([A-Za-z_]\w*)['"]\s*\])/g)) env.add(m[1] ?? m[2]);
  const local = (p: string) => /^\.{1,2}\//.test(p) || p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p);
  return { modules: [...modules].filter(local), opens: [...opens].filter((p) => p && !/^[a-z][a-z0-9+.-]*:\/\//i.test(p)), dynamic: [...dynamic], envNames: [...env] };
}

const posix = (p: string) => p.split(path.sep).join('/');

function commonDir(paths: string[]): string {
  const parts = paths.map((p) => path.dirname(path.resolve(p)).split(path.sep));
  const out: string[] = [];
  for (let i = 0; ; i++) {
    const x = parts[0][i];
    if (x === undefined || parts.some((p) => p[i] !== x)) break;
    out.push(x);
  }
  return out.join(path.sep) || path.sep;
}

/** Collect a script and its local modules and data files. `extra` adds files the script opens dynamically. */
export function bundleScript(entryPath: string, extra: string[] = []): ScriptBundle {
  const entry = path.resolve(entryPath);
  const seen = new Map<string, Buffer>();
  const missing: string[] = [], dynamic = new Set<string>(), env = new Set<string>();
  let bytes = 0;
  const add = (abs: string, from: string, rel: string): boolean => {
    if (seen.has(abs)) return false;
    let data: Buffer;
    try { data = fs.readFileSync(abs); } catch { missing.push(from === abs ? rel : `${rel} (from ${path.basename(from)})`); return false; }
    bytes += data.length;
    if (seen.size >= MAX_FILES || bytes > MAX_BYTES) throw new Error(`The script needs more than ${MAX_FILES} files or ${MAX_BYTES / 1048576} MB.`);
    seen.set(abs, data);
    return true;
  };
  const visit = (abs: string) => {
    const src = seen.get(abs)!.toString('utf8');
    const r = referencesOf(src);
    r.dynamic.forEach((d) => dynamic.add(`${path.basename(abs)}: ${d}`));
    r.envNames.forEach((n) => env.add(n));
    const dir = path.dirname(abs);
    for (const o of r.opens) add(path.resolve(dir, o), abs, o);
    for (const m of r.modules) {
      let target = path.resolve(dir, m);
      if (!MODULE_EXT.test(target) && !fs.existsSync(target) && fs.existsSync(`${target}.js`)) target = `${target}.js`;
      if (add(target, abs, m) && MODULE_EXT.test(target)) visit(target);
    }
  };
  if (!add(entry, entry, entryPath)) throw new Error(`Cannot read ${entryPath}.`);
  visit(entry);
  for (const x of extra) add(path.resolve(x), entry, x);
  const root = commonDir([...seen.keys()]);
  const files = [...seen].map(([abs, data]) => ({ name: posix(path.relative(root, abs)), data }));
  return { root, entry: posix(path.relative(root, entry)), files, missing, dynamic: [...dynamic], envNames: [...env].sort() };
}
