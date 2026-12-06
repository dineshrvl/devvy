/**
 * Pure JSON logic shared by the JSON screens (Filter, Aggregator, Path Finder, Path Extract,
 * Tree View). No DOM: it runs in a Web Worker (json.worker.ts) and in tests.
 */
import { JSONPath } from 'jsonpath-plus';

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Seg = string | number;
export type JsonType = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';

export const typeOf = (v: unknown): JsonType =>
  v === null || v === undefined ? 'null' : Array.isArray(v) ? 'array' : (typeof v === 'object' ? 'object' : (typeof v as JsonType));
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/* ------------------------------------------------------------------------------------------ */
/* Parsing: JSON, JSON with comments and trailing commas, JSON Lines                           */
/* ------------------------------------------------------------------------------------------ */

export interface ParseError { message: string; line?: number; column?: number; position?: number }
export type ParseKind = 'json' | 'jsonc' | 'jsonl';
export type ParseResult = { ok: true; value: any; kind: ParseKind } | { ok: false; error: ParseError };

/** Blank out // and block comments and trailing commas, keeping every character position. */
export function stripJsonc(text: string): string {
  const out = text.split('');
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      i++;
      while (i < n && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
      i++;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') out[i++] = ' ';
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      for (; i < stop; i++) if (text[i] !== '\n') out[i] = ' ';
    } else i++;
  }
  // trailing commas: a comma whose next significant character closes a container
  let inStr = false;
  for (i = 0; i < n; i++) {
    const c = out[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; continue; }
    if (c === ',') {
      let j = i + 1;
      while (j < n && /\s/.test(out[j])) j++;
      if (out[j] === '}' || out[j] === ']') out[i] = ' ';
    }
  }
  return out.join('');
}

export function locate(text: string, position: number): { line: number; column: number } {
  let line = 1; let last = -1;
  for (let i = text.indexOf('\n'); i !== -1 && i < position; i = text.indexOf('\n', i + 1)) { line++; last = i; }
  return { line, column: position - last };
}

function describeError(e: unknown, text: string): ParseError {
  const message = String((e as Error)?.message ?? e);
  const lc = /line (\d+) column (\d+)/.exec(message);
  const pos = /position (\d+)/.exec(message);
  const clean = message.replace(/^JSON\.parse: /, '').replace(/ in JSON at position \d+.*$/, '').replace(/ at position \d+.*$/, '').replace(/ at line \d+ column \d+.*$/, '');
  if (pos) { const p = Number(pos[1]); return { message: clean, position: p, ...locate(text, p) }; }
  if (lc) return { message: clean, line: Number(lc[1]), column: Number(lc[2]) };
  const own = findJsonError(text);
  return own ? { message: own.message, position: own.position, ...locate(text, own.position) } : { message: clean };
}

/**
 * Where strict JSON stops being valid. Engines no longer report a position for every error,
 * so this scanner finds it: it only runs after JSON.parse has already failed.
 */
export function findJsonError(text: string): { message: string; position: number } | null {
  const n = text.length; let i = 0;
  const fail = (message: string, position = i) => ({ message, position });
  const ws = () => { while (i < n && (text[i] === ' ' || text[i] === '\n' || text[i] === '\r' || text[i] === '\t')) i++; };
  const show = () => (i >= n ? 'the end of the text' : `"${text[i]}"`);
  const str = () => {
    const start = i; i++;
    while (i < n) {
      const c = text[i];
      if (c === '"') { i++; return null; }
      if (c === '\\') { if (!/["\\/bfnrtu]/.test(text[i + 1] ?? '')) return fail('Invalid escape sequence in a string'); i += 2; continue; }
      if (c < ' ') return fail(c === '\n' ? 'A string is not closed before the end of the line' : 'Control character inside a string (use an escape such as \\n)');
      i++;
    }
    return fail('A string is never closed', start);
  };
  // containers that are open: true = object, false = array
  const stack: boolean[] = [];
  const value = (): ReturnType<typeof fail> | null => {
    ws();
    const c = text[i];
    if (c === '{') { i++; stack.push(true); return null; }
    if (c === '[') { i++; stack.push(false); return null; }
    if (c === '"') return str();
    const m = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i, i + 400));
    if (m) { i += m[0].length; return null; }
    if (c === "'") return fail('Strings need double quotes, not single quotes');
    return fail(i >= n ? 'Unexpected end of the text: a value is missing' : `Unexpected ${show()}: expected a value`);
  };
  let err = value();
  if (err) return err;
  // after a value was opened or read
  let justOpened = stack.length > 0 && (text[i - 1] === '{' || text[i - 1] === '[');
  while (stack.length) {
    ws();
    const inObj = stack[stack.length - 1];
    const close = inObj ? '}' : ']';
    if (text[i] === close) {
      if (!justOpened && text[i - 1] === ',' ) return fail('Trailing comma before ' + close, i - 1);
      i++; stack.pop(); justOpened = false; continue;
    }
    if (!justOpened) {
      if (text[i] !== ',') return fail(i >= n ? `Unexpected end of the text: ${close} is missing` : `Unexpected ${show()}: expected "," or "${close}"`);
      i++; ws();
      if (text[i] === close) return fail(`Trailing comma before ${close}`);
    }
    if (inObj) {
      if (text[i] !== '"') return fail(i >= n ? 'Unexpected end of the text: } is missing' : `Unexpected ${show()}: property names need double quotes`);
      err = str(); if (err) return err;
      ws();
      if (text[i] !== ':') return fail(`Unexpected ${show()}: expected ":" after a property name`);
      i++;
    }
    const depth = stack.length;
    err = value(); if (err) return err;
    justOpened = stack.length > depth;
  }
  ws();
  return i < n ? fail(`Unexpected ${show()} after the end of the JSON value`) : null;
}

/**
 * Accepts strict JSON, JSON with comments and trailing commas (JSONC), and JSON Lines
 * (one JSON value per line, returned as an array). Errors carry line and column.
 */
export function parseLoose(text: string): ParseResult {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (!src.trim()) return { ok: false, error: { message: 'Empty input' } };
  let strict: unknown;
  try { return { ok: true, value: JSON.parse(src), kind: 'json' }; } catch (e) { strict = e; }
  if (src.includes('//') || src.includes('/*') || /,\s*[}\]]/.test(src)) {
    try { return { ok: true, value: JSON.parse(stripJsonc(src)), kind: 'jsonc' }; } catch { /* try lines */ }
  }
  const lines = src.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length > 1 && /^[\[{"\-\dtfn]/.test(lines[0].trim())) {
    try { return { ok: true, value: lines.map((l) => JSON.parse(l)), kind: 'jsonl' }; } catch { /* report the strict error */ }
  }
  return { ok: false, error: describeError(strict, src) };
}

/* ------------------------------------------------------------------------------------------ */
/* Paths                                                                                       */
/* ------------------------------------------------------------------------------------------ */

const WILD = '\u0000*';
const IDENT = /^[A-Za-z_$][\w$]*$/;

/** `a.b[0].c`, `a[*].b`, `a.*.b`, `a[].b`, `a["key.with.dots"]` -> segments. */
export function parsePath(path: string): Seg[] {
  const out: Seg[] = [];
  const s = (path ?? '').trim().replace(/^\$\.?/, '');
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '.') { i++; continue; }
    if (c === '[') {
      const q = s[i + 1];
      if (q === '"' || q === "'") {
        let j = i + 2; let key = '';
        while (j < s.length && s[j] !== q) { if (s[j] === '\\') j++; key += s[j++]; }
        out.push(key);
        i = s.indexOf(']', j) + 1 || s.length;
      } else {
        const end = s.indexOf(']', i);
        const inner = s.slice(i + 1, end < 0 ? s.length : end).trim();
        out.push(inner === '' || inner === '*' ? WILD : /^-?\d+$/.test(inner) ? Number(inner) : inner);
        i = end < 0 ? s.length : end + 1;
      }
      continue;
    }
    let j = i;
    while (j < s.length && s[j] !== '.' && s[j] !== '[') j++;
    const key = s.slice(i, j);
    out.push(key === '*' ? WILD : key);
    i = j;
  }
  return out;
}

/** Every value a path reaches. A key applied to an array is applied to each of its items. */
export function getAll(value: any, segs: Seg[], from = 0): any[] {
  let cur: any[] = [value];
  for (let i = from; i < segs.length; i++) {
    const seg = segs[i];
    const next: any[] = [];
    for (const v of cur) {
      if (v === null || typeof v !== 'object') continue;
      if (seg === WILD) { for (const x of Array.isArray(v) ? v : Object.values(v)) next.push(x); }
      else if (Array.isArray(v)) {
        if (typeof seg === 'number') { const x = v[seg < 0 ? v.length + seg : seg]; if (x !== undefined) next.push(x); }
        else for (const item of v) { if (item && typeof item === 'object' && !Array.isArray(item) && seg in item) next.push(item[seg]); }
      } else if (Object.prototype.hasOwnProperty.call(v, seg)) next.push(v[seg as string]);
    }
    cur = next;
    if (!cur.length) break;
  }
  return cur;
}
export const getFirst = (value: any, path: string | Seg[]) => getAll(value, typeof path === 'string' ? parsePath(path) : path)[0];

/** Exact lookup by segments (no wildcards). */
export function getAt(value: any, path: Seg[]): any {
  let cur = value;
  for (const s of path) { if (cur === null || typeof cur !== 'object') return undefined; cur = cur[s as any]; }
  return cur;
}

export const toPointer = (path: Seg[]) => path.map((s) => `/${String(s).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');
export const fromPointer = (ptr: string): string[] => (ptr ? ptr.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~')) : []);
export const toJsonPath = (path: Seg[]) =>
  '$' + path.map((s) => (typeof s === 'number' ? `[${s}]` : IDENT.test(s) ? `.${s}` : `['${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}']`)).join('');
export const toAccessor = (path: Seg[], root = 'data') =>
  root + path.map((s) => (typeof s === 'number' ? `[${s}]` : IDENT.test(s) ? `.${s}` : `[${JSON.stringify(s)}]`)).join('');

/* ------------------------------------------------------------------------------------------ */
/* Tree rows and search (the tree asks for children a page at a time)                          */
/* ------------------------------------------------------------------------------------------ */

export interface Row { k: Seg; t: JsonType; n: number; v: string }
const PREVIEW = 160;

export function rowOf(k: Seg, v: any): Row {
  const t = typeOf(v);
  if (t === 'array') return { k, t, n: v.length, v: '' };
  if (t === 'object') return { k, t, n: Object.keys(v).length, v: '' };
  if (t === 'string') return { k, t, n: v.length, v: v.length > PREVIEW ? v.slice(0, PREVIEW) : v };
  return { k, t, n: 0, v: String(v) };
}

export interface ChildOpts { sortKeys?: boolean; keep?: Set<string> | null; pointer?: string }
/** One page of a container's children. With `keep`, only children whose pointer is in the set. */
export function childRows(node: any, offset: number, limit: number, opts: ChildOpts = {}): { rows: Row[]; total: number; offset: number } {
  const t = typeOf(node);
  if (t !== 'array' && t !== 'object') return { rows: [], total: 0, offset: 0 };
  let keys: Seg[] = t === 'array' ? (node as any[]).map((_, i) => i) : Object.keys(node);
  if (t === 'object' && opts.sortKeys) keys = [...(keys as string[])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (opts.keep) { const base = opts.pointer ?? ''; keys = keys.filter((k) => opts.keep!.has(base + toPointer([k]))); }
  const total = keys.length;
  const start = Math.max(0, Math.min(offset, Math.max(0, total - 1)));
  return { rows: keys.slice(start, start + limit).map((k) => rowOf(k, node[k as any])), total, offset: start };
}

export interface SearchSpec { q: string; keys?: boolean; values?: boolean; caseSensitive?: boolean; regex?: boolean; exact?: boolean }
export interface SearchResult { matches: Seg[][]; total: number; keep: Set<string>; truncated: boolean }

export function makeMatcher(spec: SearchSpec): (s: string) => boolean {
  if (spec.regex) { const re = new RegExp(spec.q, spec.caseSensitive ? '' : 'i'); return (s) => re.test(s); }
  const q = spec.caseSensitive ? spec.q : spec.q.toLowerCase();
  if (spec.exact) return (s) => (spec.caseSensitive ? s : s.toLowerCase()) === q;
  return (s) => (spec.caseSensitive ? s : s.toLowerCase()).includes(q);
}

/** Find keys and values that match, in document order. `keep` holds every match and its ancestors. */
export function searchDoc(doc: any, spec: SearchSpec, cap = 5000, keepCap = 400_000): SearchResult {
  const res: SearchResult = { matches: [], total: 0, keep: new Set(), truncated: false };
  if (!spec.q) return res;
  const test = makeMatcher(spec);
  const keys = spec.keys !== false; const values = spec.values !== false;
  const path: Seg[] = [];
  const hit = () => {
    res.total++;
    if (res.matches.length < cap) res.matches.push([...path]);
    if (res.keep.size < keepCap) { for (let i = path.length; i >= 0; i--) { const p = toPointer(path.slice(0, i)); if (res.keep.has(p)) break; res.keep.add(p); } }
    else res.truncated = true;
  };
  const walk = (v: any, key: Seg | null) => {
    let matched = keys && typeof key === 'string' && test(key);
    if (v !== null && typeof v === 'object') {
      if (matched) hit();
      if (Array.isArray(v)) for (let i = 0; i < v.length; i++) { path.push(i); walk(v[i], i); path.pop(); }
      else for (const k of Object.keys(v)) { path.push(k); walk(v[k], k); path.pop(); }
      return;
    }
    if (!matched && values) matched = test(v === null ? 'null' : String(v));
    if (matched) hit();
  };
  walk(doc, null);
  if (res.total > res.matches.length) res.truncated = true;
  return res;
}

/** Pointers of every container down to a depth, for "expand to level". */
export function containersToDepth(doc: any, depth: number, cap = 3000): { pointers: string[]; truncated: boolean } {
  const pointers: string[] = []; let truncated = false;
  const walk = (v: any, path: Seg[]) => {
    if (v === null || typeof v !== 'object' || path.length >= depth) return;
    if (pointers.length >= cap) { truncated = true; return; }
    pointers.push(toPointer(path));
    const keys = Array.isArray(v) ? v.keys() : Object.keys(v);
    let i = 0;
    for (const k of keys) { if (++i > 200) { break; } walk(v[k as any], [...path, k as Seg]); if (truncated) return; }
  };
  walk(doc, []);
  return { pointers, truncated };
}

export function docStats(doc: any): { nodes: number; depth: number } {
  let nodes = 0; let depth = 0;
  const walk = (v: any, d: number) => {
    nodes++; if (d > depth) depth = d;
    if (v !== null && typeof v === 'object') { if (Array.isArray(v)) for (const x of v) walk(x, d + 1); else for (const k in v) walk(v[k], d + 1); }
  };
  walk(doc, 0);
  return { nodes, depth };
}

/* ------------------------------------------------------------------------------------------ */
/* JSONPath                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Cheap checks that give a position, before the expression reaches the evaluator. */
export function checkJsonPath(expr: string): { message: string; position: number } | null {
  const s = expr ?? '';
  if (!s.trim()) return { message: 'Enter a JSONPath expression, for example $.items[*].name', position: 0 };
  const lead = s.length - s.trimStart().length;
  if (s[lead] !== '$' && s[lead] !== '@') return { message: 'A JSONPath expression starts with $ (the root of the document)', position: lead };
  const stack: { c: string; i: number }[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"') {
      const start = i; i++;
      while (i < s.length && s[i] !== c) i += s[i] === '\\' ? 2 : 1;
      if (i >= s.length) return { message: `Quote opened at character ${start + 1} is never closed`, position: start };
    } else if (c === '[' || c === '(') stack.push({ c, i });
    else if (c === ']' || c === ')') {
      const open = stack.pop();
      if (!open) return { message: `Unexpected ${c} at character ${i + 1}: nothing to close`, position: i };
      if ((open.c === '[') !== (c === ']')) return { message: `${open.c} at character ${open.i + 1} is closed by ${c} at character ${i + 1}`, position: i };
    }
  }
  if (stack.length) { const o = stack[stack.length - 1]; return { message: `${o.c} at character ${o.i + 1} is never closed`, position: o.i }; }
  const m = /\.\.\.|\.$|\[\s*\]/.exec(s);
  if (m) return { message: m[0] === '.' ? 'The expression ends with a dot: add a name or remove it' : `"${m[0]}" at character ${m.index + 1} is not valid`, position: m.index };
  return null;
}

export interface QueryHit { value: any; path: Seg[] }
/** Evaluate a JSONPath expression (jsonpath-plus: filters, recursive descent, slices, unions). */
export function queryDoc(doc: any, expr: string): QueryHit[] {
  const bad = checkJsonPath(expr);
  if (bad) throw new Error(bad.message);
  let found: any[];
  try {
    found = JSONPath({ path: expr.trim(), json: doc, resultType: 'all', wrap: true, eval: 'safe' }) as any[];
  } catch (e) {
    throw new Error(`The expression could not be evaluated: ${String((e as Error)?.message ?? e)}`);
  }
  return (found ?? []).map((r) => {
    // pointers lose the difference between "0" keys and array indexes: recover it from the document
    const path: Seg[] = []; let cur = doc;
    for (const s of fromPointer(r.pointer ?? '')) { const k = Array.isArray(cur) ? Number(s) : s; path.push(k); cur = cur?.[k as any]; }
    return { value: r.value, path };
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Filter                                                                                      */
/* ------------------------------------------------------------------------------------------ */

export type Op = 'eq' | 'ne' | 'contains' | 'ncontains' | 'starts' | 'ends' | 'regex' | 'gt' | 'gte' | 'lt' | 'lte' | 'between'
  | 'in' | 'nin' | 'exists' | 'nexists' | 'null' | 'nnull' | 'empty' | 'nempty' | 'type';
export const OPS: { value: Op; label: string; args: 0 | 1 | 2 }[] = [
  { value: 'eq', label: 'equals', args: 1 }, { value: 'ne', label: 'does not equal', args: 1 },
  { value: 'contains', label: 'contains', args: 1 }, { value: 'ncontains', label: 'does not contain', args: 1 },
  { value: 'starts', label: 'starts with', args: 1 }, { value: 'ends', label: 'ends with', args: 1 },
  { value: 'regex', label: 'matches regex', args: 1 },
  { value: 'gt', label: '>', args: 1 }, { value: 'gte', label: '>=', args: 1 }, { value: 'lt', label: '<', args: 1 }, { value: 'lte', label: '<=', args: 1 },
  { value: 'between', label: 'between', args: 2 },
  { value: 'in', label: 'in list', args: 1 }, { value: 'nin', label: 'not in list', args: 1 },
  { value: 'exists', label: 'exists', args: 0 }, { value: 'nexists', label: 'does not exist', args: 0 },
  { value: 'null', label: 'is null', args: 0 }, { value: 'nnull', label: 'is not null', args: 0 },
  { value: 'empty', label: 'is empty', args: 0 }, { value: 'nempty', label: 'is not empty', args: 0 },
  { value: 'type', label: 'type is', args: 1 },
];
export interface Rule { id: string; path: string; op: Op; value?: string; value2?: string; off?: boolean }
export interface Group { id: string; mode: 'and' | 'or'; not?: boolean; items: (Rule | Group)[] }
export const isGroup = (x: Rule | Group): x is Group => Array.isArray((x as Group).items);

const NEGATED: Partial<Record<Op, Op>> = { ne: 'eq', ncontains: 'contains', nin: 'in', nexists: 'exists', nnull: 'null', nempty: 'empty' };
const isEmpty = (v: any) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);
const asNumber = (v: any): number | null => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v)) ? Number(v) : null);
const asTime = (v: any): number | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && !isNaN(Date.parse(v)) ? Date.parse(v) : null);

/** Order two values: numbers numerically, ISO dates by time, everything else as text. null sorts first. */
export function compareValues(a: any, b: any, cs = true): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  const na = asNumber(a); const nb = asNumber(b);
  if (na !== null && nb !== null) return na - nb;
  const ta = asTime(a); const tb = asTime(b);
  if (ta !== null && tb !== null) return ta - tb;
  const sa = typeof a === 'object' ? JSON.stringify(a) : String(a); const sb = typeof b === 'object' ? JSON.stringify(b) : String(b);
  return cs ? (sa < sb ? -1 : sa > sb ? 1 : 0) : sa.localeCompare(sb, undefined, { sensitivity: 'accent' });
}

function looseEquals(actual: any, wanted: string, cs: boolean): boolean {
  if (actual === null || actual === undefined) return wanted === 'null';
  if (typeof actual === 'number') { const n = asNumber(wanted); return n !== null && n === actual; }
  if (typeof actual === 'boolean') return wanted.toLowerCase() === String(actual);
  if (typeof actual === 'object') { try { return JSON.stringify(actual) === JSON.stringify(JSON.parse(wanted)); } catch { return false; } }
  return cs ? actual === wanted : String(actual).toLowerCase() === wanted.toLowerCase();
}
const splitList = (s: string): string[] => {
  const t = (s ?? '').trim();
  if (t.startsWith('[')) { try { const a = JSON.parse(t); if (Array.isArray(a)) return a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))); } catch { /* comma list */ } }
  return t.split(/\s*[,\n]\s*/).filter((x) => x !== '');
};

export function compileRule(rule: Rule, cs: boolean): (item: any) => boolean {
  const segs = parsePath(rule.path);
  const negate = rule.op in NEGATED;
  const op = NEGATED[rule.op] ?? rule.op;
  const value = rule.value ?? ''; const fold = (s: string) => (cs ? s : s.toLowerCase());
  const text = (v: any) => fold(typeof v === 'string' ? v : v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  let test: (v: any) => boolean;
  switch (op) {
    case 'eq': test = (v) => looseEquals(v, value, cs); break;
    case 'contains': { const q = fold(value); test = (v) => (Array.isArray(v) ? v.some((x) => looseEquals(x, value, cs)) : text(v).includes(q)); break; }
    case 'starts': { const q = fold(value); test = (v) => text(v).startsWith(q); break; }
    case 'ends': { const q = fold(value); test = (v) => text(v).endsWith(q); break; }
    case 'regex': { const re = new RegExp(value, cs ? '' : 'i'); test = (v) => v !== null && typeof v !== 'object' && re.test(String(v)); break; }
    case 'gt': test = (v) => v !== null && compareValues(v, value, cs) > 0; break;
    case 'gte': test = (v) => v !== null && compareValues(v, value, cs) >= 0; break;
    case 'lt': test = (v) => v !== null && compareValues(v, value, cs) < 0; break;
    case 'lte': test = (v) => v !== null && compareValues(v, value, cs) <= 0; break;
    case 'between': { const hi = rule.value2 ?? ''; test = (v) => v !== null && compareValues(v, value, cs) >= 0 && compareValues(v, hi, cs) <= 0; break; }
    case 'in': { const list = splitList(value); test = (v) => list.some((x) => looseEquals(v, x, cs)); break; }
    case 'null': test = (v) => v === null; break;
    case 'empty': test = (v) => isEmpty(v); break;
    case 'type': { const t = value.trim().toLowerCase(); test = (v) => typeOf(v) === t || (t === 'integer' && Number.isInteger(v)); break; }
    default: test = () => true; // exists
  }
  return (item) => {
    const found = getAll(item, segs);
    // "is empty" also holds for a field that is missing
    const yes = op === 'exists' ? found.length > 0 : op === 'empty' && !found.length ? true : found.some(test);
    return negate ? !yes : yes;
  };
}

export function compileGroup(group: Group, cs: boolean): (item: any) => boolean {
  const tests = group.items.filter((x) => (isGroup(x) ? x.items.length > 0 : !x.off))
    .map((x) => (isGroup(x) ? compileGroup(x, cs) : compileRule(x, cs)));
  const base = !tests.length ? () => true : group.mode === 'or' ? (item: any) => tests.some((t) => t(item)) : (item: any) => tests.every((t) => t(item));
  return group.not ? (item) => !base(item) : base;
}

/** Keep only the listed paths of a record (nested structure is preserved; keys apply through arrays). */
export function pick(item: any, paths: Seg[][]): any {
  if (item === null || typeof item !== 'object') return item;
  if (Array.isArray(item)) return item.map((x) => pick(x, paths));
  const out: Record<string, any> = {};
  const byHead = new Map<string, Seg[][]>();
  for (const p of paths) { if (!p.length) continue; const h = String(p[0]); if (!byHead.has(h)) byHead.set(h, []); byHead.get(h)!.push(p.slice(1)); }
  for (const [head, rest] of byHead) {
    const keys = head === WILD ? Object.keys(item) : head in item ? [head] : [];
    for (const k of keys) out[k] = rest.some((r) => !r.length) ? item[k] : pick(item[k], rest.map((r) => (typeof r[0] === 'number' || r[0] === WILD ? (Array.isArray(item[k]) ? r.slice(1) : r) : r)));
  }
  return out;
}
/** Copy of a record without the listed paths. */
export function omit(item: any, paths: Seg[][]): any {
  if (item === null || typeof item !== 'object') return item;
  if (Array.isArray(item)) return item.map((x) => omit(x, paths));
  const out: Record<string, any> = {};
  for (const k of Object.keys(item)) {
    const mine = paths.filter((p) => p[0] === k || p[0] === WILD);
    if (mine.some((p) => p.length === 1)) continue;
    out[k] = mine.length ? omit(item[k], mine.map((p) => { const r = p.slice(1); return Array.isArray(item[k]) && (typeof r[0] === 'number' || r[0] === WILD) ? r.slice(1) : r; })) : item[k];
  }
  return out;
}

/** Remove nulls and/or empty strings, arrays and objects, at every depth. */
export function clean(v: any, nulls: boolean, empties: boolean): any {
  if (Array.isArray(v)) {
    const a = v.map((x) => clean(x, nulls, empties)).filter((x) => !(nulls && x === null) && !(empties && isEmpty(x) && x !== null));
    return a;
  }
  if (isObj(v)) {
    const o: Record<string, any> = {};
    for (const [k, x] of Object.entries(v)) {
      const c = clean(x, nulls, empties);
      if (nulls && c === null) continue;
      if (empties && c !== null && isEmpty(c)) continue;
      o[k] = c;
    }
    return o;
  }
  return v;
}

export interface FilterSpec {
  mode?: 'rules' | 'jsonpath';
  root?: Group;
  expr?: string;
  /** Path of the array (or object) to filter. Empty: the document itself. */
  at?: string;
  caseSensitive?: boolean;
  select?: string[]; omit?: string[];
  sort?: { path: string; dir: 'asc' | 'desc' }[];
  distinct?: boolean; distinctBy?: string;
  offset?: number; limit?: number;
  removeNulls?: boolean; removeEmpty?: boolean;
}
export interface FilterOutcome { result: any; total: number; matched: number; returned: number }

export function filterDoc(doc: any, spec: FilterSpec): FilterOutcome {
  const cs = !!spec.caseSensitive;
  let items: any[]; let keys: string[] | null = null; let total: number;
  if (spec.mode === 'jsonpath') {
    const hits = queryDoc(doc, spec.expr ?? '');
    items = hits.map((h) => h.value); total = items.length;
  } else {
    const target = spec.at?.trim() ? getFirst(doc, spec.at) : doc;
    if (target === undefined) throw new Error(`Nothing found at "${spec.at}". Check the path of the array to filter.`);
    if (Array.isArray(target)) items = target;
    else if (isObj(target)) { keys = Object.keys(target); items = keys.map((k) => target[k]); }
    else throw new Error('The value to filter must be an array or an object. Set "Filter the array at" to the path of an array.');
    total = items.length;
    const test = compileGroup(spec.root ?? { id: 'root', mode: 'and', items: [] }, cs);
    if (keys) { const kept: string[] = []; items = items.filter((it, i) => (test(it) ? (kept.push(keys![i]), true) : false)); keys = kept; }
    else items = items.filter(test);
  }
  let pairs = items.map((v, i) => ({ v, k: keys ? keys[i] : null as string | null }));
  if (spec.distinct || spec.distinctBy?.trim()) {
    const by = spec.distinctBy?.trim() ? parsePath(spec.distinctBy) : null;
    const seen = new Set<string>();
    pairs = pairs.filter((p) => { const key = JSON.stringify(by ? getAll(p.v, by) : p.v); if (seen.has(key)) return false; seen.add(key); return true; });
  }
  const matched = pairs.length;
  const sorts = (spec.sort ?? []).filter((s) => s.path.trim()).map((s) => ({ segs: parsePath(s.path), sign: s.dir === 'desc' ? -1 : 1 }));
  if (sorts.length) {
    pairs = pairs.map((p, i) => ({ ...p, i })).sort((a: any, b: any) => {
      for (const s of sorts) { const c = compareValues(getAll(a.v, s.segs)[0], getAll(b.v, s.segs)[0], cs) * s.sign; if (c) return c; }
      return a.i - b.i;
    });
  }
  const offset = Math.max(0, Math.floor(spec.offset || 0));
  const limit = spec.limit && spec.limit > 0 ? Math.floor(spec.limit) : Infinity;
  if (offset || limit !== Infinity) pairs = pairs.slice(offset, offset + limit);
  const sel = (spec.select ?? []).map((s) => s.trim()).filter(Boolean).map(parsePath);
  const om = (spec.omit ?? []).map((s) => s.trim()).filter(Boolean).map(parsePath);
  let out = pairs.map((p) => p.v);
  if (sel.length) out = out.map((v) => pick(v, sel));
  if (om.length) out = out.map((v) => omit(v, om));
  if (spec.removeNulls || spec.removeEmpty) out = out.map((v) => clean(v, !!spec.removeNulls, !!spec.removeEmpty));
  const result = keys ? Object.fromEntries(pairs.map((p, i) => [p.k, out[i]])) : out;
  return { result, total, matched, returned: out.length };
}

/* ------------------------------------------------------------------------------------------ */
/* Output formats                                                                              */
/* ------------------------------------------------------------------------------------------ */

export function flatten(v: any, prefix = '', out: Record<string, any> = {}): Record<string, any> {
  if (isObj(v) && Object.keys(v).length) for (const [k, x] of Object.entries(v)) flatten(x, prefix ? `${prefix}.${k}` : k, out);
  else if (Array.isArray(v) && v.length && v.some((x) => x !== null && typeof x === 'object')) v.forEach((x, i) => flatten(x, `${prefix}[${i}]`, out));
  else out[prefix || 'value'] = v;
  return out;
}
const csvCell = (v: any, delim: string) => {
  if (v === null || v === undefined) return '';
  const s = Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.includes(delim) || /["\n\r]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Records to CSV: nested fields become dotted columns, the header is the union of all columns. */
export function toCsv(value: any, delim = ','): string {
  const rows = (Array.isArray(value) ? value : isObj(value) ? Object.entries(value).map(([k, v]) => (isObj(v) ? { key: k, ...v } : { key: k, value: v })) : [value]).map((r) => flatten(r));
  const cols: string[] = []; const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); cols.push(k); }
  return [cols.map((c) => csvCell(c, delim)).join(delim), ...rows.map((r) => cols.map((c) => csvCell(r[c], delim)).join(delim))].join('\n');
}
export type OutFormat = 'json' | 'min' | 'ndjson' | 'csv' | 'tsv';
export function formatOutput(value: any, format: OutFormat = 'json', indent = 2): string {
  if (value === undefined) return '';
  switch (format) {
    case 'min': return JSON.stringify(value);
    case 'ndjson': return (Array.isArray(value) ? value : isObj(value) ? Object.entries(value).map(([key, v]) => ({ key, value: v })) : [value]).map((x) => JSON.stringify(x)).join('\n');
    case 'csv': return toCsv(value, ',');
    case 'tsv': return toCsv(value, '\t');
    default: return JSON.stringify(value, null, indent);
  }
}
export const FORMAT_EXT: Record<OutFormat, { ext: string; type: string; language: string }> = {
  json: { ext: 'json', type: 'application/json', language: 'json' }, min: { ext: 'json', type: 'application/json', language: 'json' },
  ndjson: { ext: 'ndjson', type: 'application/x-ndjson', language: 'json' }, csv: { ext: 'csv', type: 'text/csv', language: 'plaintext' },
  tsv: { ext: 'tsv', type: 'text/tab-separated-values', language: 'plaintext' },
};

/* ------------------------------------------------------------------------------------------ */
/* Merge, join, group, aggregate                                                               */
/* ------------------------------------------------------------------------------------------ */

export type ArrayStrategy = 'replace' | 'concat' | 'union' | 'byKey' | 'byIndex';
export interface Conflict { path: string; kept: any; dropped: any; from: string }
export interface MergeSpec {
  strategy: 'concat' | 'deep' | 'shallow' | 'keyed' | 'group' | 'join';
  arrays?: ArrayStrategy;
  /** Field that identifies a record: for arrays "merge by key", group and join. */
  key?: string;
  rightKey?: string;
  joinType?: 'inner' | 'left' | 'right' | 'full';
  prefer?: 'last' | 'first';
  dedupe?: boolean;
}
export interface NamedDoc { name: string; value: any }
export interface MergeOutcome { result: any; conflicts: Conflict[]; conflictCount: number; note: string }

const same = (a: any, b: any) => a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));
const keyOf = (item: any, segs: Seg[]) => { const v = getAll(item, segs)[0]; return v === undefined ? undefined : typeof v === 'object' ? JSON.stringify(v) : `${typeof v}:${v}`; };

export function mergeDocs(docs: NamedDoc[], spec: MergeSpec): MergeOutcome {
  const conflicts: Conflict[] = []; let conflictCount = 0;
  const preferFirst = spec.prefer === 'first';
  const clash = (path: Seg[], a: any, b: any, from: string) => {
    conflictCount++;
    if (conflicts.length < 500) conflicts.push({ path: toJsonPath(path), kept: preferFirst ? a : b, dropped: preferFirst ? b : a, from });
    return preferFirst ? a : b;
  };
  const keySegs = parsePath(spec.key ?? '');
  const arrays = spec.arrays ?? 'concat';
  const deep = (a: any, b: any, path: Seg[], from: string): any => {
    if (a === undefined) return b;
    if (b === undefined) return a;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (arrays === 'concat') return a.concat(b);
      if (arrays === 'union') { const seen = new Set(a.map((x) => JSON.stringify(x))); return a.concat(b.filter((x) => { const k = JSON.stringify(x); if (seen.has(k)) return false; seen.add(k); return true; })); }
      if (arrays === 'byIndex') { const out = []; for (let i = 0; i < Math.max(a.length, b.length); i++) out.push(deep(a[i], b[i], [...path, i], from)); return out; }
      if (arrays === 'byKey' && keySegs.length) {
        const out = [...a]; const index = new Map<string, number>();
        out.forEach((x, i) => { const k = keyOf(x, keySegs); if (k !== undefined && !index.has(k)) index.set(k, i); });
        for (const x of b) {
          const k = keyOf(x, keySegs); const at = k === undefined ? undefined : index.get(k);
          if (at === undefined) { if (k !== undefined) index.set(k, out.length); out.push(x); } else out[at] = deep(out[at], x, [...path, at], from);
        }
        return out;
      }
      return same(a, b) ? a : clash(path, a, b, from);
    }
    if (isObj(a) && isObj(b)) {
      const out: Record<string, any> = { ...a };
      for (const k of Object.keys(b)) out[k] = k in a ? deep(a[k], b[k], [...path, k], from) : b[k];
      return out;
    }
    return same(a, b) ? a : clash(path, a, b, from);
  };

  const rowsOf = (d: NamedDoc): any[] => (Array.isArray(d.value) ? d.value : [d.value]);
  let result: any; let note = '';
  switch (spec.strategy) {
    case 'concat': {
      let all = docs.flatMap(rowsOf);
      if (spec.dedupe) { const seen = new Set<string>(); const before = all.length; all = all.filter((x) => { const k = JSON.stringify(x); if (seen.has(k)) return false; seen.add(k); return true; }); note = `${before - all.length} duplicate items removed. `; }
      result = all; note += `${all.length} items from ${docs.length} inputs.`;
      break;
    }
    case 'shallow': {
      result = {};
      for (const d of docs) {
        if (!isObj(d.value)) throw new Error(`${d.name} is not an object. Shallow merge needs objects; use "One array" for arrays.`);
        for (const [k, v] of Object.entries(d.value)) result[k] = k in result && !same(result[k], v) ? clash([k], result[k], v, d.name) : (k in result ? result[k] : v);
      }
      note = `${Object.keys(result).length} keys from ${docs.length} inputs.`;
      break;
    }
    case 'keyed': {
      result = {};
      docs.forEach((d, i) => { let name = d.name || `input${i + 1}`; while (name in result) name += '_'; result[name] = d.value; });
      note = `One object with ${docs.length} keys, named after the inputs.`;
      break;
    }
    case 'group': {
      if (!keySegs.length) throw new Error('Enter the field to group by.');
      result = {};
      let n = 0;
      for (const item of docs.flatMap(rowsOf)) { const v = getAll(item, keySegs)[0]; const k = v === undefined ? '(missing)' : typeof v === 'object' ? JSON.stringify(v) : String(v); (result[k] ??= []).push(item); n++; }
      note = `${n} items in ${Object.keys(result).length} groups.`;
      break;
    }
    case 'join': {
      if (docs.length < 2) throw new Error('A join needs at least two inputs.');
      if (!keySegs.length) throw new Error('Enter the key field to join on.');
      const type = spec.joinType ?? 'inner';
      let left = rowsOf(docs[0]);
      for (let d = 1; d < docs.length; d++) {
        const right = rowsOf(docs[d]); const rSegs = spec.rightKey?.trim() ? parsePath(spec.rightKey) : keySegs;
        const index = new Map<string, number[]>();
        right.forEach((r, i) => { const k = keyOf(r, rSegs); if (k !== undefined) { if (!index.has(k)) index.set(k, []); index.get(k)!.push(i); } });
        const used = new Set<number>(); const out: any[] = [];
        left.forEach((l, li) => {
          const k = keyOf(l, keySegs); const hits = k === undefined ? undefined : index.get(k);
          if (hits) for (const ri of hits) { used.add(ri); out.push(deep(l, right[ri], [li], docs[d].name)); }
          else if (type === 'left' || type === 'full') out.push(l);
        });
        if (type === 'right' || type === 'full') right.forEach((r, i) => { if (!used.has(i)) out.push(r); });
        left = out;
      }
      result = left; note = `${left.length} rows (${type} join on ${spec.key}).`;
      break;
    }
    default: {
      result = undefined;
      for (const d of docs) result = deep(result, d.value, [], d.name);
      note = `Deep merge of ${docs.length} inputs; arrays: ${arrays === 'byKey' ? `merged by ${spec.key || '(no key set)'}` : arrays}.`;
    }
  }
  if (conflictCount) note += ` ${conflictCount} conflicting value${conflictCount === 1 ? '' : 's'}: the ${preferFirst ? 'first' : 'last'} input won.`;
  return { result, conflicts, conflictCount, note };
}

export type AggFn = 'count' | 'sum' | 'avg' | 'min' | 'max' | 'median' | 'distinct' | 'countDistinct' | 'first' | 'last';
export const AGG_FNS: { value: AggFn; label: string }[] = [
  { value: 'count', label: 'Count' }, { value: 'sum', label: 'Sum' }, { value: 'avg', label: 'Average' }, { value: 'min', label: 'Minimum' }, { value: 'max', label: 'Maximum' },
  { value: 'median', label: 'Median' }, { value: 'countDistinct', label: 'Count distinct' }, { value: 'distinct', label: 'Distinct values' }, { value: 'first', label: 'First' }, { value: 'last', label: 'Last' },
];
export interface Metric { fn: AggFn; path?: string; as?: string }
export interface AggSpec { at?: string; groupBy?: string[]; metrics: Metric[]; sortBy?: string; desc?: boolean }

export function computeMetric(items: any[], m: Metric): any {
  const segs = m.path?.trim() ? parsePath(m.path) : null;
  if (m.fn === 'count' && !segs) return items.length;
  const vals = segs ? items.flatMap((it) => getAll(it, segs)).filter((v) => v !== null && v !== undefined) : items;
  const nums = () => vals.map(asNumber).filter((n): n is number => n !== null);
  switch (m.fn) {
    case 'count': return vals.length;
    case 'sum': return round(nums().reduce((a, b) => a + b, 0));
    case 'avg': { const n = nums(); return n.length ? round(n.reduce((a, b) => a + b, 0) / n.length) : null; }
    case 'min': return vals.length ? vals.reduce((a, b) => (compareValues(b, a) < 0 ? b : a)) : null;
    case 'max': return vals.length ? vals.reduce((a, b) => (compareValues(b, a) > 0 ? b : a)) : null;
    case 'median': { const n = nums().sort((a, b) => a - b); if (!n.length) return null; const h = n.length >> 1; return n.length % 2 ? n[h] : round((n[h - 1] + n[h]) / 2); }
    case 'distinct': { const seen = new Map<string, any>(); for (const v of vals) { const k = JSON.stringify(v); if (!seen.has(k)) seen.set(k, v); } return [...seen.values()]; }
    case 'countDistinct': return new Set(vals.map((v) => JSON.stringify(v))).size;
    case 'first': return vals.length ? vals[0] : null;
    case 'last': return vals.length ? vals[vals.length - 1] : null;
  }
}
/** Floating-point sums such as 0.1 + 0.2 print as 0.3. */
const round = (n: number) => Number(n.toPrecision(15));
export const metricName = (m: Metric) => m.as?.trim() || (m.path?.trim() ? `${m.fn}_${m.path.trim().replace(/[^\w]+/g, '_')}` : m.fn);

/** Group records and compute metrics per group: the SQL GROUP BY of a JSON array. */
export function aggregateDoc(doc: any, spec: AggSpec): { result: any; groups: number; items: number } {
  const target = spec.at?.trim() ? getFirst(doc, spec.at) : doc;
  const items: any[] = Array.isArray(target) ? target : isObj(target) ? Object.values(target) : [];
  if (!Array.isArray(target) && !isObj(target)) throw new Error('Aggregation needs an array of records. Set "Array at" to its path.');
  const metrics = spec.metrics.length ? spec.metrics : [{ fn: 'count' as AggFn }];
  const by = (spec.groupBy ?? []).map((s) => s.trim()).filter(Boolean);
  if (!by.length) {
    const row: Record<string, any> = {};
    for (const m of metrics) row[metricName(m)] = computeMetric(items, m);
    return { result: row, groups: 1, items: items.length };
  }
  const segs = by.map(parsePath);
  const groups = new Map<string, { keys: any[]; items: any[] }>();
  for (const it of items) {
    const keys = segs.map((s) => { const v = getAll(it, s)[0]; return v === undefined ? null : v; });
    const id = JSON.stringify(keys);
    let g = groups.get(id); if (!g) groups.set(id, (g = { keys, items: [] }));
    g.items.push(it);
  }
  let rows = [...groups.values()].map((g) => {
    const row: Record<string, any> = {};
    by.forEach((b, i) => { row[b] = g.keys[i]; });
    for (const m of metrics) row[metricName(m)] = computeMetric(g.items, m);
    return row;
  });
  if (spec.sortBy?.trim()) { const k = spec.sortBy.trim(); const sign = spec.desc ? -1 : 1; rows = rows.sort((a, b) => compareValues(a[k], b[k]) * sign); }
  return { result: rows, groups: rows.length, items: items.length };
}

/** Field paths seen in the first records of an array, for suggestions. */
export function fieldPaths(doc: any, at = '', sample = 50, cap = 200): string[] {
  const target = at.trim() ? getFirst(doc, at) : doc;
  const items: any[] = Array.isArray(target) ? target.slice(0, sample) : isObj(target) ? Object.values(target).slice(0, sample) : [];
  const out = new Set<string>();
  const walk = (v: any, prefix: string, depth: number) => {
    if (out.size >= cap || depth > 6) return;
    if (isObj(v)) for (const [k, x] of Object.entries(v)) { const p = prefix ? `${prefix}.${k}` : k; if (isObj(x)) walk(x, p, depth + 1); else { out.add(p); if (Array.isArray(x) && isObj(x[0])) walk(x[0], p, depth + 1); } }
  };
  for (const it of items) walk(it, '', 0);
  return [...out];
}
