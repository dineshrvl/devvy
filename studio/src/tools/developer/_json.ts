import { isBigNum } from './_jsonLossless';
/** JSON helpers shared by the JSON screens, the JSON Studio view and the diff view. */

/** Parse JSON, turning the engine's message into one with a line and column. */
export function parseJson(src: string): unknown {
  try { return JSON.parse(src); }
  catch (e) { throw new Error(describeJsonError(src, e as Error)); }
}

/** Find the first syntax error ourselves: engines differ in whether they say where it is. */
export function findJsonError(src: string): { offset: number; message: string } | null {
  let i = 0;
  const fail = (message: string, at = i) => { throw { offset: at, message }; };
  const ws = () => { while (i < src.length && (src[i] === ' ' || src[i] === '\n' || src[i] === '\r' || src[i] === '\t')) i++; };
  const found = () => (i >= src.length ? 'the end of the input' : src[i] === '\n' ? 'a line break' : `"${src[i]}"`);
  const string = () => {
    const start = i++;
    for (;;) {
      if (i >= src.length) fail('This string is never closed with a double quote', start);
      const c = src[i];
      if (c === '"') { i++; return; }
      if (c === '\n' || c === '\r') fail('A string cannot contain a line break. Close it with a double quote, or write \\n');
      if (c < ' ') fail('A string cannot contain a raw control character such as a tab. Use an escape like \\t');
      if (c === '\\') {
        const e = src[i + 1];
        if (e === 'u') { if (!/^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) fail('\\u must be followed by four hex digits'); i += 6; continue; }
        if (e === undefined || !'"\\/bfnrt'.includes(e)) fail(`\\${e ?? ''} is not a valid escape. Valid ones are \\" \\\\ \\/ \\b \\f \\n \\r \\t and \\uXXXX`);
        i += 2; continue;
      }
      i++;
    }
  };
  const value = (): void => {
    ws();
    const c = src[i];
    if (c === undefined) fail('The JSON ends before a value was given');
    if (c === '{') {
      i++; ws();
      if (src[i] === '}') { i++; return; }
      for (;;) {
        ws();
        if (src[i] === '}') fail('There is a comma before this closing brace. Remove the trailing comma');
        if (src[i] === "'") fail('Keys must use double quotes, not single quotes');
        if (src[i] !== '"') fail(`Expected a key in double quotes but found ${found()}`);
        string(); ws();
        if (src[i] !== ':') fail(`Expected ":" after the key but found ${found()}`);
        i++; value(); ws();
        if (src[i] === ',') { i++; continue; }
        if (src[i] === '}') { i++; return; }
        fail(`Expected "," or "}" but found ${found()}`);
      }
    }
    if (c === '[') {
      i++; ws();
      if (src[i] === ']') { i++; return; }
      for (;;) {
        ws();
        if (src[i] === ']') fail('There is a comma before this closing bracket. Remove the trailing comma');
        value(); ws();
        if (src[i] === ',') { i++; continue; }
        if (src[i] === ']') { i++; return; }
        fail(`Expected "," or "]" but found ${found()}`);
      }
    }
    if (c === '"') return string();
    if (c === "'") fail('Strings must use double quotes, not single quotes');
    const word = /^(true|false|null)(?![A-Za-z0-9_$])/.exec(src.slice(i, i + 6));
    if (word) { i += word[1].length; return; }
    const num = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(src.slice(i, i + 400));
    if (num) {
      i += num[0].length;
      if (/[0-9.]/.test(src[i] ?? '')) fail('This number is not written the way JSON allows (no leading zeros, digits on both sides of the point)');
      return;
    }
    if (/^(undefined|NaN|Infinity|-Infinity)/.test(src.slice(i, i + 10))) fail('undefined, NaN and Infinity are not allowed in JSON. Use null');
    if (/[A-Za-z_$]/.test(c)) fail('Text values and keys must be wrapped in double quotes');
    if (c === '/' ) fail('Comments are not allowed in JSON');
    fail(`Expected a value but found ${found()}`);
  };
  try {
    value(); ws();
    if (i < src.length) fail(`The JSON value is complete, but there is more text after it starting with ${found()}`);
    return null;
  } catch (e) {
    if (e && typeof e === 'object' && 'offset' in e) return e as { offset: number; message: string };
    return { offset: i, message: 'The JSON is nested too deeply to check' };
  }
}

export function jsonErrorPosition(src: string, _err?: Error): { line: number; column: number; offset: number } | null {
  const found = findJsonError(src);
  if (!found) return null;
  const offset = Math.min(found.offset, src.length);
  const before = src.slice(0, offset);
  return { line: before.split('\n').length, column: offset - before.lastIndexOf('\n'), offset };
}

export function describeJsonError(src: string, err: Error): string {
  const found = findJsonError(src);
  const p = jsonErrorPosition(src);
  if (!found || !p) return `This is not valid JSON. ${err.message}`;
  const lineText = src.split('\n')[p.line - 1] ?? '';
  const from = Math.max(0, p.column - 31);
  const snippet = lineText.slice(from, p.column + 29);
  const pointer = ' '.repeat(Math.max(0, p.column - 1 - from)) + '^';
  return `This is not valid JSON. Line ${p.line}, column ${p.column}: ${found.message}.\n\n${snippet}\n${pointer}`;
}

export function sortKeys(v: any, desc = false): any {
  if (Array.isArray(v)) return v.map((x) => sortKeys(x, desc));
  if (v && typeof v === 'object' && !isBigNum(v)) {
    const keys = Object.keys(v).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (desc) keys.reverse();
    return Object.fromEntries(keys.map((k) => [k, sortKeys(v[k], desc)]));
  }
  return v;
}

export const indentOf = (v: unknown): string | number => (v === 'tab' ? '\t' : Number(v) || 2);

const isContainer = (v: unknown): v is Record<string, unknown> | unknown[] => v !== null && typeof v === 'object' && !isBigNum(v);

/** { a: { b: [1] } } -> { "a.b.0": 1 } (or "a.b[0]" with brackets). Empty objects and arrays are kept as leaves. */
export function flatten(value: unknown, delimiter = '.', brackets = false): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const walk = (v: unknown, path: string) => {
    if (isContainer(v)) {
      const arr = Array.isArray(v);
      const keys = arr ? (v as unknown[]).map((_, i) => String(i)) : Object.keys(v);
      if (!keys.length) { out[path] = arr ? [] : {}; return; }
      for (const k of keys) {
        const next = arr && brackets ? `${path}[${k}]` : path ? `${path}${delimiter}${k}` : k;
        walk((v as any)[k], next);
      }
    } else out[path] = v;
  };
  if (!isContainer(value)) throw new Error('Flatten needs a JSON object or array at the top level.');
  walk(value, '');
  return out;
}

/** The reverse of `flatten`. Containers whose keys are 0..n-1 become arrays. */
export function unflatten(flat: unknown, delimiter = '.'): unknown {
  if (!flat || typeof flat !== 'object' || Array.isArray(flat)) throw new Error('Unflatten needs a flat JSON object such as {"a.b": 1}.');
  const root: Record<string, any> = Object.create(null);
  for (const [key, val] of Object.entries(flat)) {
    const parts: string[] = [];
    for (const seg of key.split(delimiter)) {
      const m = /^([^[\]]*)((?:\[\d+\])+)$/.exec(seg);
      if (m) { if (m[1] !== '') parts.push(m[1]); for (const ix of m[2].matchAll(/\[(\d+)\]/g)) parts.push(ix[1]); }
      else parts.push(seg);
    }
    let node = root;
    parts.forEach((p, i) => {
      if (i === parts.length - 1) { node[p] = val; return; }
      if (node[p] === null || typeof node[p] !== 'object' || Object.getPrototypeOf(node[p]) !== null) node[p] = Object.create(null);
      node = node[p];
    });
  }
  const fix = (n: any): any => {
    if (n === null || typeof n !== 'object' || Object.getPrototypeOf(n) !== null) return n;
    const keys = Object.keys(n);
    const isArr = keys.length > 0 && keys.every((k) => /^\d+$/.test(k)) &&
      keys.map(Number).sort((a, b) => a - b).every((k, i) => k === i);
    if (isArr) return keys.map(Number).sort((a, b) => a - b).map((k) => fix(n[k]));
    return Object.fromEntries(keys.map((k) => [k, fix(n[k])]));
  };
  return fix(root);
}

export interface JsonStats { nodes: number; objects: number; arrays: number; keys: number; strings: number; numbers: number; booleans: number; nulls: number; depth: number }

export function jsonStats(value: unknown): JsonStats {
  const s: JsonStats = { nodes: 0, objects: 0, arrays: 0, keys: 0, strings: 0, numbers: 0, booleans: 0, nulls: 0, depth: 0 };
  const walk = (v: unknown, d: number) => {
    s.nodes++;
    if (d > s.depth) s.depth = d;
    if (v === null) s.nulls++;
    else if (isBigNum(v)) s.numbers++;
    else if (Array.isArray(v)) { s.arrays++; for (const x of v) walk(x, d + 1); }
    else if (typeof v === 'object') { s.objects++; for (const k of Object.keys(v)) { s.keys++; walk((v as any)[k], d + 1); } }
    else if (typeof v === 'string') s.strings++;
    else if (typeof v === 'number') s.numbers++;
    else if (typeof v === 'boolean') s.booleans++;
  };
  walk(value, isContainer(value) ? 1 : 0);
  return s;
}

export const typeOfJson = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : isBigNum(v) ? 'number' : typeof v);

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
/** JSONPath for a list of keys: $.users[0]["first name"] */
export function pathOf(segments: (string | number)[]): string {
  let p = '$';
  for (const s of segments) p += typeof s === 'number' ? `[${s}]` : IDENT.test(s) ? `.${s}` : `[${JSON.stringify(s)}]`;
  return p;
}

/** Escape text as the body of a JSON string. */
export function jsonEscape(s: string, quotes = true, ascii = false): string {
  let out = JSON.stringify(s);
  if (ascii) out = out.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return quotes ? out : out.slice(1, -1);
}

/** Turn an escaped JSON string (with or without the surrounding quotes) back into text. */
export function jsonUnescape(src: string): string {
  const s = src.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try { const v = JSON.parse(s); if (typeof v === 'string') return v; } catch { /* fall through to the lenient path */ }
  }
  const body = src.replace(/\\[\s\S]|"|\n|\r|\t/g, (m) => (m.length === 2 ? m : m === '"' ? '\\"' : m === '\n' ? '\\n' : m === '\r' ? '\\r' : '\\t'));
  try { return JSON.parse(`"${body}"`); }
  catch { throw new Error('This text has an escape sequence JSON does not allow. Valid ones are \\" \\\\ \\/ \\b \\f \\n \\r \\t and \\uXXXX.'); }
}

// ---------- tree helpers for the JSON Studio view ----------

export const childPath = (parent: string, key: string | number): string =>
  typeof key === 'number' ? `${parent}[${key}]` : IDENT.test(key) ? `${parent}.${key}` : `${parent}[${JSON.stringify(key)}]`;

export const entriesOf = (v: unknown): [string | number, unknown][] =>
  Array.isArray(v) ? v.map((x, i) => [i, x] as [number, unknown]) : v && typeof v === 'object' ? Object.entries(v as object) : [];

/** Paths of every object and array, down to `maxDepth` levels and at most `cap` paths. */
export function containerPaths(value: unknown, maxDepth = Infinity, cap = 20000): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown, path: string, depth: number) => {
    if (v === null || typeof v !== 'object' || depth >= maxDepth || out.size >= cap) return;
    out.add(path);
    for (const [k, x] of entriesOf(v)) walk(x, childPath(path, k), depth + 1);
  };
  walk(value, '$', 0);
  return out;
}

export interface TreeSearch { hits: Set<string>; show: Set<string>; count: number; capped: boolean }

/** Find keys and primitive values containing the query (case-insensitive). `show` holds the hits and all their ancestors. */
export function searchTree(value: unknown, query: string, cap = 2000): TreeSearch {
  const q = query.trim().toLowerCase();
  const res: TreeSearch = { hits: new Set(), show: new Set(), count: 0, capped: false };
  if (!q) return res;
  const walk = (v: unknown, key: string | number | null, path: string): boolean => {
    if (res.count >= cap) { res.capped = true; return false; }
    let hit = key !== null && typeof key === 'string' && key.toLowerCase().includes(q);
    let below = false;
    if (v !== null && typeof v === 'object') {
      for (const [k, x] of entriesOf(v)) if (walk(x, k, childPath(path, k))) below = true;
    } else if (String(v).toLowerCase().includes(q)) hit = true;
    if (hit) { res.hits.add(path); res.count++; }
    if (hit || below) res.show.add(path);
    return hit || below;
  };
  walk(value, null, '$');
  return res;
}
