/**
 * A small, safe expression language for workflow templates.
 *
 *   {{steps.fetch.output.body.items[0].id}}     path access (dots, [index], ["key"], negative index from the end)
 *   {{inputs.city | upper}}                      filters, with arguments: {{x | default:"none"}}, {{x | slice:0,5}}
 *   {{env.API_KEY}}                              variables of the active environment
 *   steps.check.output.exp < now && !inputs.dry  operators: ! - * / % + - < <= > >= == != && || ?? and a ? b : c
 *
 * There are no function calls, no assignment and no access to anything but plain own properties
 * of the data given: __proto__, prototype and constructor are refused. Evaluation is pure.
 */
import { isTable, toText } from './values';

export class ExprError extends Error {}

type Node =
  | { t: 'lit'; v: unknown }
  | { t: 'id'; name: string }
  | { t: 'mem'; obj: Node; key: Node }
  | { t: 'arr'; items: Node[] }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'cond'; c: Node; a: Node; b: Node }
  | { t: 'filter'; name: string; a: Node; args: Node[] };

type Tok = { k: 'num' | 'str' | 'id' | 'op' | 'end'; v: string; at: number };

const OPS = ['===', '!==', '==', '!=', '<=', '>=', '&&', '||', '??', '<', '>', '+', '-', '*', '/', '%', '!', '(', ')', '[', ']', '.', ',', ':', '|', '?'];

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ k: 'num', v: m[0], at: i }); i += m[0].length; continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) {
          const n = src[++j];
          s += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n;
        } else s += src[j];
        j++;
      }
      if (j >= src.length) throw new ExprError(`A text value that starts at character ${i + 1} is not closed.`);
      out.push({ k: 'str', v: s, at: i }); i = j + 1; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))!;
      out.push({ k: 'id', v: m[0], at: i }); i += m[0].length; continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new ExprError(`Unexpected "${c}" at character ${i + 1}.`);
    out.push({ k: 'op', v: op, at: i }); i += op.length;
  }
  out.push({ k: 'end', v: '', at: src.length });
  return out;
}

const BIN: Record<string, number> = { '??': 1, '||': 2, '&&': 3, '==': 4, '!=': 4, '===': 4, '!==': 4, '<': 5, '<=': 5, '>': 5, '>=': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7 };

export function parse(src: string): Node {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek().k === 'op' && peek().v === v;
  const expect = (v: string) => { if (!isOp(v)) throw new ExprError(`Expected "${v}" at character ${peek().at + 1}.`); p++; };

  function pipeline(): Node {
    let n = ternary();
    while (isOp('|')) {
      p++;
      const f = peek();
      if (f.k !== 'id') throw new ExprError(`Expected a filter name after "|" at character ${f.at + 1}.`);
      p++;
      if (!(f.v in FILTERS)) throw new ExprError(`Unknown filter "${f.v}". Filters: ${Object.keys(FILTERS).join(', ')}.`);
      const args: Node[] = [];
      if (isOp(':')) { p++; args.push(ternary()); while (isOp(',')) { p++; args.push(ternary()); } }
      n = { t: 'filter', name: f.v, a: n, args };
    }
    return n;
  }
  function ternary(): Node {
    const c = binary(0);
    if (!isOp('?')) return c;
    p++;
    const a = ternary();
    expect(':');
    return { t: 'cond', c, a, b: ternary() };
  }
  function binary(min: number): Node {
    let a = unary();
    for (;;) {
      const t = peek();
      const prec = t.k === 'op' ? BIN[t.v] : undefined;
      if (prec === undefined || prec <= min) return a;
      p++;
      a = { t: 'bin', op: t.v, a, b: binary(prec) };
    }
  }
  function unary(): Node {
    if (isOp('!') || isOp('-')) { const op = peek().v; p++; return { t: 'un', op, a: unary() }; }
    return postfix(primary());
  }
  function postfix(n: Node): Node {
    for (;;) {
      if (isOp('.')) {
        p++;
        const t = peek();
        if (t.k !== 'id' && t.k !== 'num') throw new ExprError(`Expected a name after "." at character ${t.at + 1}.`);
        p++;
        n = { t: 'mem', obj: n, key: { t: 'lit', v: t.v } };
      } else if (isOp('[')) {
        p++;
        const key = pipeline();
        expect(']');
        n = { t: 'mem', obj: n, key };
      } else if (isOp('(')) {
        throw new ExprError('Function calls are not allowed in expressions. Use a filter, for example {{value | upper}}.');
      } else return n;
    }
  }
  function primary(): Node {
    const t = peek();
    p++;
    if (t.k === 'num') return { t: 'lit', v: Number(t.v) };
    if (t.k === 'str') return { t: 'lit', v: t.v };
    if (t.k === 'id') {
      if (t.v === 'true') return { t: 'lit', v: true };
      if (t.v === 'false') return { t: 'lit', v: false };
      if (t.v === 'null') return { t: 'lit', v: null };
      return { t: 'id', name: t.v };
    }
    if (t.k === 'op' && t.v === '(') { const n = pipeline(); expect(')'); return n; }
    if (t.k === 'op' && t.v === '[') {
      const items: Node[] = [];
      if (!isOp(']')) { items.push(ternary()); while (isOp(',')) { p++; items.push(ternary()); } }
      expect(']');
      return { t: 'arr', items };
    }
    throw new ExprError(t.k === 'end' ? 'The expression ends too early.' : `Unexpected "${t.v}" at character ${t.at + 1}.`);
  }
  const n = pipeline();
  if (peek().k !== 'end') throw new ExprError(`Unexpected "${peek().v}" at character ${peek().at + 1}.`);
  return n;
}

const BLOCKED = new Set(['__proto__', 'prototype', 'constructor', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']);
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Read one property, allowing only plain data. */
export function getProp(obj: unknown, key: unknown): unknown {
  if (obj === null || obj === undefined) return undefined;
  const k = typeof key === 'number' ? key : String(key);
  if (typeof k === 'string' && BLOCKED.has(k)) throw new ExprError(`"${k}" cannot be read in an expression.`);
  if (typeof obj === 'string' || Array.isArray(obj)) {
    if (k === 'length') return obj.length;
    const i = typeof k === 'number' ? k : /^-?\d+$/.test(k) ? Number(k) : NaN;
    if (Number.isInteger(i)) return obj.at(i);
    return undefined;
  }
  if (typeof obj !== 'object') return undefined;
  if (Object.getPrototypeOf(obj) !== Object.prototype && Object.getPrototypeOf(obj) !== null) return undefined; // Blob, Date, Map...
  return own(obj, String(k)) ? (obj as Record<string, unknown>)[String(k)] : undefined;
}

export type Scope = Record<string, unknown>;
export interface EvalInfo { missing: Set<string> }

function evalNode(n: Node, scope: Scope, info: EvalInfo): unknown {
  switch (n.t) {
    case 'lit': return n.v;
    case 'arr': return n.items.map((x) => evalNode(x, scope, info));
    case 'id':
      if (!own(scope, n.name)) { info.missing.add(n.name); return undefined; }
      return scope[n.name];
    case 'mem': return getProp(evalNode(n.obj, scope, info), evalNode(n.key, scope, info));
    case 'un': { const a = evalNode(n.a, scope, info); return n.op === '!' ? !truthy(a) : -Number(a); }
    case 'cond': return truthy(evalNode(n.c, scope, info)) ? evalNode(n.a, scope, info) : evalNode(n.b, scope, info);
    case 'filter': {
      const a = evalNode(n.a, scope, info);
      return FILTERS[n.name](a, ...n.args.map((x) => evalNode(x, scope, info)));
    }
    case 'bin': {
      if (n.op === '&&') { const a = evalNode(n.a, scope, info); return truthy(a) ? evalNode(n.b, scope, info) : a; }
      if (n.op === '||') { const a = evalNode(n.a, scope, info); return truthy(a) ? a : evalNode(n.b, scope, info); }
      if (n.op === '??') { const a = evalNode(n.a, scope, info); return a === null || a === undefined ? evalNode(n.b, scope, info) : a; }
      const a = evalNode(n.a, scope, info), b = evalNode(n.b, scope, info);
      switch (n.op) {
        case '+': return typeof a === 'number' && typeof b === 'number' ? a + b : (typeof a === 'string' || typeof b === 'string') ? toText(a) + toText(b) : Number(a) + Number(b);
        case '-': return Number(a) - Number(b);
        case '*': return Number(a) * Number(b);
        case '/': return Number(a) / Number(b);
        case '%': return Number(a) % Number(b);
        case '<': return cmp(a, b) < 0;
        case '<=': return cmp(a, b) <= 0;
        case '>': return cmp(a, b) > 0;
        case '>=': return cmp(a, b) >= 0;
        case '==': return looseEq(a, b);
        case '!=': return !looseEq(a, b);
        case '===': return deepEq(a, b);
        case '!==': return !deepEq(a, b);
      }
    }
  }
  return undefined;
}

export const truthy = (v: unknown) => !(v === false || v === null || v === undefined || v === 0 || v === '' || Number.isNaN(v) || (Array.isArray(v) && v.length === 0));
function cmp(a: unknown, b: unknown): number {
  const na = typeof a === 'number' ? a : Number(a), nb = typeof b === 'number' ? b : Number(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && a !== '' && b !== '') return na - nb;
  return toText(a).localeCompare(toText(b));
}
function looseEq(a: unknown, b: unknown): boolean {
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
  if (typeof a === 'number' || typeof b === 'number') { const x = Number(a), y = Number(b); return !Number.isNaN(x) && x === y && a !== '' && b !== ''; }
  if (typeof a === 'boolean' || typeof b === 'boolean') return truthy(a) === truthy(b) && (typeof a === typeof b || String(a) === String(b));
  return deepEq(a, b);
}
function deepEq(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : isTable(v) ? v.rows : v === undefined || v === null ? [] : typeof v === 'object' ? Object.values(v) : [v]);
const str = (v: unknown) => toText(v);
const b64 = (s: string) => { const bytes = new TextEncoder().encode(s); let bin = ''; bytes.forEach((x) => { bin += String.fromCharCode(x); }); return btoa(bin); };
const unb64 = (s: string) => { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '')); return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); };

/** Filters: value | name:arg1,arg2 */
export const FILTERS: Record<string, (v: unknown, ...a: unknown[]) => unknown> = {
  json: (v, indent) => JSON.stringify(v, null, indent === undefined ? 2 : Number(indent)),
  parse: (v) => { try { return JSON.parse(str(v)); } catch { throw new ExprError('The parse filter got text that is not JSON.'); } },
  text: (v) => str(v),
  string: (v) => str(v),
  number: (v) => Number(typeof v === 'string' ? v.trim() : v),
  upper: (v) => str(v).toUpperCase(),
  lower: (v) => str(v).toLowerCase(),
  trim: (v) => str(v).trim(),
  length: (v) => (typeof v === 'string' ? v.length : isTable(v) ? v.rows.length : asList(v).length),
  count: (v) => (typeof v === 'string' ? v.length : isTable(v) ? v.rows.length : asList(v).length),
  default: (v, d) => (v === undefined || v === null || v === '' ? d : v),
  first: (v) => (typeof v === 'string' ? v[0] : asList(v)[0]),
  last: (v) => (typeof v === 'string' ? v.at(-1) : asList(v).at(-1)),
  keys: (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v) : asList(v).map((_, i) => i)),
  values: (v) => asList(v),
  join: (v, sep) => asList(v).map(str).join(sep === undefined ? ',' : str(sep)),
  split: (v, sep) => str(v).split(sep === undefined ? ',' : str(sep)),
  lines: (v) => str(v).split(/\r?\n/),
  slice: (v, a, b) => (typeof v === 'string' ? v.slice(Number(a ?? 0), b === undefined ? undefined : Number(b)) : asList(v).slice(Number(a ?? 0), b === undefined ? undefined : Number(b))),
  replace: (v, a, b) => str(v).split(str(a)).join(b === undefined ? '' : str(b)),
  contains: (v, x) => (typeof v === 'string' ? v.includes(str(x)) : asList(v).some((y) => deepEq(y, x))),
  startswith: (v, x) => str(v).startsWith(str(x)),
  endswith: (v, x) => str(v).endsWith(str(x)),
  sort: (v, field) => [...asList(v)].sort((a, b) => cmp(field === undefined ? a : getProp(a, field), field === undefined ? b : getProp(b, field))),
  unique: (v) => { const seen = new Set<string>(); return asList(v).filter((x) => { const k = JSON.stringify(x); if (seen.has(k)) return false; seen.add(k); return true; }); },
  reverse: (v) => (typeof v === 'string' ? [...v].reverse().join('') : [...asList(v)].reverse()),
  map: (v, field) => asList(v).map((x) => getProp(x, field)),
  get: (v, path) => str(path).split('.').reduce<unknown>((o, k) => getProp(o, k), v),
  round: (v, d) => { const f = 10 ** Number(d ?? 0); return Math.round(Number(v) * f) / f; },
  floor: (v) => Math.floor(Number(v)),
  ceil: (v) => Math.ceil(Number(v)),
  abs: (v) => Math.abs(Number(v)),
  base64: (v) => b64(str(v)),
  unbase64: (v) => { try { return unb64(str(v)); } catch { throw new ExprError('The unbase64 filter got text that is not Base64.'); } },
  urlencode: (v) => encodeURIComponent(str(v)),
  urldecode: (v) => decodeURIComponent(str(v)),
  iso: (v) => { const n = Number(v); const d = new Date(n < 1e11 ? n * 1000 : n); return Number.isNaN(d.getTime()) ? '' : d.toISOString(); },
};

const cache = new Map<string, Node>();
function compiled(src: string): Node {
  let n = cache.get(src);
  if (!n) { n = parse(src); if (cache.size > 2000) cache.clear(); cache.set(src, n); }
  return n;
}

/** Evaluate an expression (no braces needed; a single {{...}} wrapper is accepted). */
export function evaluate(src: string, scope: Scope, info: EvalInfo = { missing: new Set() }): unknown {
  const m = /^\s*\{\{([\s\S]*)\}\}\s*$/.exec(src);
  return evalNode(compiled(m && !m[1].includes('}}') ? m[1] : src), scope, info);
}

const TEMPLATE = /\{\{([\s\S]+?)\}\}/g;
export const hasTemplate = (s: unknown): s is string => typeof s === 'string' && s.includes('{{');

/**
 * Fill {{...}} in a string. A string that is exactly one {{expression}} gives the raw value
 * (an object stays an object); otherwise each part is turned into text.
 */
export function resolveTemplate(text: string, scope: Scope, info: EvalInfo = { missing: new Set() }): unknown {
  if (!hasTemplate(text)) return text;
  const whole = /^\{\{([\s\S]+?)\}\}$/.exec(text.trim());
  if (whole && text.trim().indexOf('{{', 2) === -1) return evalNode(compiled(whole[1]), scope, info);
  return text.replace(TEMPLATE, (_m, e: string) => { const v = evalNode(compiled(e), scope, info); return v === undefined || v === null ? '' : str(v); });
}

/** Resolve templates in every string inside a value (objects and arrays included). */
export function resolveDeep(v: unknown, scope: Scope, info: EvalInfo): unknown {
  if (typeof v === 'string') return resolveTemplate(v, scope, info);
  if (Array.isArray(v)) return v.map((x) => resolveDeep(x, scope, info));
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveDeep(x, scope, info)]));
  }
  return v;
}

/** Which steps, inputs and env names an expression or template reads. Used for ordering and validation. */
export function references(src: unknown, isTemplate = true): { steps: Set<string>; inputs: Set<string>; env: Set<string>; roots: Set<string>; error?: string } {
  const out = { steps: new Set<string>(), inputs: new Set<string>(), env: new Set<string>(), roots: new Set<string>(), error: undefined as string | undefined };
  const visit = (n: Node) => {
    switch (n.t) {
      case 'id': out.roots.add(n.name); break;
      case 'mem': {
        if (n.obj.t === 'id' && n.key.t === 'lit') {
          const set = n.obj.name === 'steps' ? out.steps : n.obj.name === 'inputs' ? out.inputs : n.obj.name === 'env' ? out.env : null;
          set?.add(String(n.key.v));
        }
        visit(n.obj); visit(n.key); break;
      }
      case 'arr': n.items.forEach(visit); break;
      case 'un': visit(n.a); break;
      case 'bin': visit(n.a); visit(n.b); break;
      case 'cond': visit(n.c); visit(n.a); visit(n.b); break;
      case 'filter': visit(n.a); n.args.forEach(visit); break;
      default: break;
    }
  };
  const walkValue = (v: unknown) => {
    if (typeof v === 'string') {
      try {
        if (isTemplate) { for (const m of v.matchAll(TEMPLATE)) visit(compiled(m[1])); }
        else if (v.trim()) visit(compiled((/^\s*\{\{([\s\S]*)\}\}\s*$/.exec(v)?.[1]) ?? v));
      } catch (e) { out.error = (e as Error).message; }
    } else if (Array.isArray(v)) v.forEach(walkValue);
    else if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) Object.values(v).forEach(walkValue);
  };
  walkValue(src);
  return out;
}

/** Check a template or expression for syntax errors without running it. */
export function checkSyntax(src: string, isTemplate = true): string | undefined {
  return references(src, isTemplate).error;
}
