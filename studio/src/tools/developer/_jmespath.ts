/**
 * A JMESPath evaluator written for Devvy from the public JMESPath specification.
 *
 * Supported: identifiers and "quoted identifiers", sub-expressions (a.b), index [0] and [-1], slices [a:b:step],
 * list and object projections ([*], .*), flatten ([]), filters ([?price < `10` && tag == 'x']), pipes (|),
 * || && !, comparisons, multi-select lists and hashes ([a, b], {x: a}), literals (`json`, 'raw'), the current
 * node (@), expression references (&expr) and the standard built-in functions listed in FUNCTIONS.
 * Beyond the specification, < <= > >= also compare two strings.
 */

type Tok = { t: string; v?: any; at: number };
type Node = { t: string; [k: string]: any };

const BP: Record<string, number> = {
  eof: 0, id: 0, qid: 0, ']': 0, ')': 0, ',': 0, '}': 0, num: 0, '@': 0, '&': 0, ':': 0, lit: 0,
  '|': 1, '||': 2, '&&': 3, '==': 5, '!=': 5, '<': 5, '<=': 5, '>': 5, '>=': 5,
  '[]': 9, '*': 20, '[?': 21, '.': 40, '!': 45, '{': 50, '[': 55, '(': 60,
};

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const bad = (m: string, at = i): never => { throw new Error(`${m} at position ${at + 1}`); };
  while (i < src.length) {
    const c = src[i], at = i;
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    if (/[A-Za-z_]/.test(c)) { let j = i + 1; while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++; out.push({ t: 'id', v: src.slice(i, j), at }); i = j; continue; }
    if (c === '-' || (c >= '0' && c <= '9')) {
      let j = i + 1; while (j < src.length && src[j] >= '0' && src[j] <= '9') j++;
      if (j === i + 1 && c === '-') bad('A "-" must be followed by digits');
      out.push({ t: 'num', v: parseInt(src.slice(i, j), 10), at }); i = j; continue;
    }
    if (c === '"') {
      let j = i + 1; while (j < src.length && src[j] !== '"') j += src[j] === '\\' ? 2 : 1;
      if (j >= src.length) bad('This quoted name is never closed');
      try { out.push({ t: 'qid', v: JSON.parse(src.slice(i, j + 1)), at }); } catch { bad('This quoted name is not a valid JSON string'); }
      i = j + 1; continue;
    }
    if (c === "'") {
      let j = i + 1; while (j < src.length && src[j] !== "'") j += src[j] === '\\' ? 2 : 1;
      if (j >= src.length) bad('This string is never closed');
      out.push({ t: 'lit', v: src.slice(i + 1, j).replace(/\\'/g, "'"), at }); i = j + 1; continue;
    }
    if (c === '`') {
      let j = i + 1; while (j < src.length && src[j] !== '`') j += src[j] === '\\' ? 2 : 1;
      if (j >= src.length) bad('This literal is never closed with a backtick');
      const body = src.slice(i + 1, j).replace(/\\`/g, '`').trim();
      let v: unknown;
      try { v = JSON.parse(body); } catch { v = body; }
      out.push({ t: 'lit', v, at }); i = j + 1; continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '[?' || two === '[]' || two === '&&' || two === '||' || two === '==' || two === '!=' || two === '<=' || two === '>=') { out.push({ t: two, at }); i += 2; continue; }
    if ('.*[]{}(),:@&|!<>'.includes(c)) { out.push({ t: c, at }); i++; continue; }
    if (c === '=') bad('Use == to compare');
    bad(`Unexpected "${c}"`);
  }
  out.push({ t: 'eof', at: src.length });
  return out;
}

const ID: Node = { t: 'identity' };

function parse(src: string): Node {
  const toks = lex(src);
  let p = 0;
  const peek = (k = 0) => toks[Math.min(p + k, toks.length - 1)];
  const bad = (tok: Tok, m?: string): never => { throw new Error(`${m ?? (tok.t === 'eof' ? 'The expression ends too early' : `Unexpected "${tok.t === 'id' || tok.t === 'num' ? tok.v : tok.t}"`)} at position ${tok.at + 1}`); };
  const expect = (t: string) => { if (peek().t !== t) bad(peek(), `Expected "${t}"`); return toks[p++]; };

  const expr = (rbp: number): Node => {
    let left = nud(toks[p++]);
    while (rbp < BP[peek().t]) left = led(toks[p++], left);
    return left;
  };
  const projRhs = (rbp: number): Node => {
    const t = peek().t;
    if (BP[t] < 10) return ID;
    if (t === '[' || t === '[?') return expr(rbp);
    if (t === '.') { p++; return dotRhs(rbp); }
    return bad(peek());
  };
  const dotRhs = (rbp: number): Node => {
    const t = peek().t;
    if (t === 'id' || t === 'qid' || t === '*') return expr(rbp);
    if (t === '[') { p++; return multiList(); }
    if (t === '{') { p++; return multiHash(); }
    return bad(peek());
  };
  const multiList = (): Node => {
    const items: Node[] = [];
    for (;;) { items.push(expr(0)); if (peek().t === ',') { p++; continue; } expect(']'); break; }
    return { t: 'list', items };
  };
  const multiHash = (): Node => {
    const pairs: { k: string; e: Node }[] = [];
    for (;;) {
      const k = toks[p++];
      if (k.t !== 'id' && k.t !== 'qid') bad(k, 'Expected a key name');
      expect(':');
      pairs.push({ k: k.v, e: expr(0) });
      if (peek().t === ',') { p++; continue; }
      expect('}'); break;
    }
    return { t: 'hash', pairs };
  };
  const indexExpr = (): Node => {
    if (peek().t === ':' || peek(1).t === ':') {
      const parts: (number | null)[] = [null, null, null];
      let k = 0;
      while (peek().t !== ']') {
        const t = toks[p++];
        if (t.t === ':') { if (++k > 2) bad(t, 'A slice has at most three parts'); }
        else if (t.t === 'num') parts[k] = t.v;
        else bad(t);
      }
      p++;
      return { t: 'slice', parts };
    }
    const n = expect('num');
    expect(']');
    return { t: 'index', n: n.v };
  };
  const indexed = (left: Node): Node => {
    const right = indexExpr();
    const node: Node = { t: 'sub', left, right };
    return right.t === 'slice' ? { t: 'proj', left: node, right: projRhs(BP['*']) } : node;
  };

  const nud = (tok: Tok): Node => {
    switch (tok.t) {
      case 'lit': return { t: 'lit', v: tok.v };
      case 'id': case 'qid':
        if (tok.t === 'qid' && peek().t === '(') bad(peek(), 'A quoted name cannot be used as a function');
        return { t: 'field', name: tok.v };
      case '!': return { t: 'not', e: expr(BP['!']) };
      case '*': return { t: 'vproj', left: ID, right: peek().t === ']' ? ID : projRhs(BP['*']) };
      case '[?': return led(tok, ID);
      case '{': return multiHash();
      case '[]': return { t: 'proj', left: { t: 'flatten', e: ID }, right: projRhs(BP['[]']) };
      case '[':
        if (peek().t === 'num' || peek().t === ':') return indexed(ID);
        if (peek().t === '*' && peek(1).t === ']') { p += 2; return { t: 'proj', left: ID, right: projRhs(BP['*']) }; }
        return multiList();
      case '@': return { t: 'current' };
      case '&': return { t: 'expref', e: expr(BP['&']) };
      case '(': { const e = expr(0); expect(')'); return e; }
      default: return bad(tok);
    }
  };
  const led = (tok: Tok, left: Node): Node => {
    switch (tok.t) {
      case '.':
        if (peek().t !== '*') return { t: 'sub', left, right: dotRhs(BP['.']) };
        p++;
        return { t: 'vproj', left, right: projRhs(BP['.']) };
      case '|': return { t: 'pipe', left, right: expr(BP['|']) };
      case '||': return { t: 'or', left, right: expr(BP['||']) };
      case '&&': return { t: 'and', left, right: expr(BP['&&']) };
      case '(': {
        if (left.t !== 'field') bad(tok, 'Only a function name can be called');
        const args: Node[] = [];
        while (peek().t !== ')') { args.push(expr(0)); if (peek().t === ',') p++; else if (peek().t !== ')') bad(peek()); }
        p++;
        return { t: 'call', name: left.name, args };
      }
      case '[?': {
        const cond = expr(0);
        expect(']');
        return { t: 'fproj', left, cond, right: peek().t === '[]' ? ID : projRhs(BP['[?']) };
      }
      case '[]': return { t: 'proj', left: { t: 'flatten', e: left }, right: projRhs(BP['[]']) };
      case '==': case '!=': case '<': case '<=': case '>': case '>=': return { t: 'cmp', op: tok.t, left, right: expr(BP[tok.t]) };
      case '[':
        if (peek().t === 'num' || peek().t === ':') return indexed(left);
        expect('*'); expect(']');
        return { t: 'proj', left, right: projRhs(BP['*']) };
      default: return bad(tok);
    }
  };

  const ast = expr(0);
  if (peek().t !== 'eof') bad(peek());
  return ast;
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const falsy = (v: unknown) => v === null || v === undefined || v === false || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);
const typeName = (v: unknown) => (v === null || v === undefined ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'object' ? 'object' : typeof v);

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (isObj(a) && isObj(b)) { const ka = Object.keys(a); return ka.length === Object.keys(b).length && ka.every((k) => k in b && deepEqual(a[k], b[k])); }
  return false;
}

type Ref = { ref: Node };
const isRef = (v: unknown): v is Ref => isObj(v) && 'ref' in v && isObj((v as any).ref) && typeof (v as any).ref.t === 'string';

const need = (name: string, v: unknown, ...types: string[]) => {
  const t = isRef(v) ? 'expression' : typeName(v);
  if (!types.includes(t)) throw new Error(`${name}() expected ${types.join(' or ')} but was given ${t === 'expression' ? 'an expression' : t === 'null' ? 'null' : `a ${t}`}`);
};
const sameKind = (name: string, list: unknown[]) => {
  const kinds = new Set(list.map(typeName));
  if (kinds.size > 1 || (kinds.size === 1 && !kinds.has('number') && !kinds.has('string'))) throw new Error(`${name}() needs a list of all numbers or all strings`);
};
const order = (a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0);
const keyed = (name: string, list: unknown[], ref: Ref) => {
  const keys = list.map((x) => evaluate(ref.ref, x));
  sameKind(name, keys);
  return keys;
};

export const FUNCTIONS: Record<string, (a: any[]) => unknown> = {
  abs: ([n]) => (need('abs', n, 'number'), Math.abs(n)),
  avg: ([l]) => (need('avg', l, 'array'), l.length ? l.reduce((s: number, x: number) => s + x, 0) / l.length : null),
  ceil: ([n]) => (need('ceil', n, 'number'), Math.ceil(n)),
  floor: ([n]) => (need('floor', n, 'number'), Math.floor(n)),
  contains: ([s, x]) => (need('contains', s, 'array', 'string'), typeof s === 'string' ? typeof x === 'string' && s.includes(x) : s.some((y: unknown) => deepEqual(y, x))),
  ends_with: ([s, x]) => (need('ends_with', s, 'string'), need('ends_with', x, 'string'), s.endsWith(x)),
  starts_with: ([s, x]) => (need('starts_with', s, 'string'), need('starts_with', x, 'string'), s.startsWith(x)),
  join: ([glue, l]) => (need('join', glue, 'string'), need('join', l, 'array'), l.join(glue)),
  keys: ([o]) => (need('keys', o, 'object'), Object.keys(o)),
  values: ([o]) => (need('values', o, 'object'), Object.values(o)),
  length: ([v]) => (need('length', v, 'string', 'array', 'object'), typeof v === 'string' ? [...v].length : Array.isArray(v) ? v.length : Object.keys(v).length),
  map: ([ref, l]) => (need('map', ref, 'expression'), need('map', l, 'array'), l.map((x: unknown) => evaluate(ref.ref, x) ?? null)),
  max: ([l]) => (need('max', l, 'array'), sameKind('max', l), l.length ? l.reduce((m: any, x: any) => (order(x, m) > 0 ? x : m)) : null),
  min: ([l]) => (need('min', l, 'array'), sameKind('min', l), l.length ? l.reduce((m: any, x: any) => (order(x, m) < 0 ? x : m)) : null),
  max_by: ([l, ref]) => { need('max_by', l, 'array'); need('max_by', ref, 'expression'); const k = keyed('max_by', l, ref); let b = -1; k.forEach((x, i) => { if (b < 0 || order(x, k[b]) > 0) b = i; }); return b < 0 ? null : l[b]; },
  min_by: ([l, ref]) => { need('min_by', l, 'array'); need('min_by', ref, 'expression'); const k = keyed('min_by', l, ref); let b = -1; k.forEach((x, i) => { if (b < 0 || order(x, k[b]) < 0) b = i; }); return b < 0 ? null : l[b]; },
  merge: (objs) => { objs.forEach((o) => need('merge', o, 'object')); return Object.assign({}, ...objs); },
  not_null: (vals) => vals.find((v) => v !== null && v !== undefined) ?? null,
  reverse: ([v]) => (need('reverse', v, 'string', 'array'), typeof v === 'string' ? [...v].reverse().join('') : [...v].reverse()),
  sort: ([l]) => (need('sort', l, 'array'), sameKind('sort', l), [...l].sort(order)),
  sort_by: ([l, ref]) => { need('sort_by', l, 'array'); need('sort_by', ref, 'expression'); const k = keyed('sort_by', l, ref); return l.map((x: unknown, i: number) => i).sort((a: number, b: number) => order(k[a], k[b]) || a - b).map((i: number) => l[i]); },
  sum: ([l]) => (need('sum', l, 'array'), l.reduce((s: number, x: unknown) => { need('sum', x, 'number'); return s + (x as number); }, 0)),
  to_array: ([v]) => (Array.isArray(v) ? v : [v]),
  to_number: ([v]) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null),
  to_string: ([v]) => (typeof v === 'string' ? v : JSON.stringify(v)),
  type: ([v]) => typeName(v),
};
const ARITY: Record<string, [number, number]> = { contains: [2, 2], ends_with: [2, 2], starts_with: [2, 2], join: [2, 2], map: [2, 2], max_by: [2, 2], min_by: [2, 2], sort_by: [2, 2], merge: [0, Infinity], not_null: [1, Infinity] };

function slice(list: unknown[] | string, [a, b, c]: (number | null)[]): unknown[] | string {
  const len = list.length, step = c ?? 1;
  if (step === 0) throw new Error('A slice step cannot be 0');
  const cap = (x: number | null, d: number) => {
    if (x === null) return d;
    if (x < 0) { x += len; return x < 0 ? (step < 0 ? -1 : 0) : x; }
    return x >= len ? (step < 0 ? len - 1 : len) : x;
  };
  const start = cap(a, step < 0 ? len - 1 : 0), stop = cap(b, step < 0 ? -1 : len);
  const out: unknown[] = [];
  if (step > 0) for (let i = start; i < stop; i += step) out.push(list[i]);
  else for (let i = start; i > stop; i += step) out.push(list[i]);
  return typeof list === 'string' ? out.join('') : out;
}

function evaluate(n: Node, v: any): any {
  switch (n.t) {
    case 'identity': case 'current': return v;
    case 'lit': return n.v;
    case 'field': return isObj(v) && Object.prototype.hasOwnProperty.call(v, n.name) ? v[n.name] ?? null : null;
    case 'index': return Array.isArray(v) ? v[n.n < 0 ? v.length + n.n : n.n] ?? null : null;
    case 'slice': return Array.isArray(v) || typeof v === 'string' ? slice(v, n.parts) : null;
    case 'sub': { const l = evaluate(n.left, v); return l === null || l === undefined ? null : evaluate(n.right, l); }
    case 'pipe': return evaluate(n.right, evaluate(n.left, v));
    case 'or': { const l = evaluate(n.left, v); return falsy(l) ? evaluate(n.right, v) : l; }
    case 'and': { const l = evaluate(n.left, v); return falsy(l) ? l : evaluate(n.right, v); }
    case 'not': return falsy(evaluate(n.e, v));
    case 'flatten': { const l = evaluate(n.e, v); if (!Array.isArray(l)) return null; const out: unknown[] = []; for (const x of l) { if (Array.isArray(x)) for (const y of x) out.push(y); else out.push(x); } return out; }
    case 'proj': case 'vproj': case 'fproj': {
      let l = evaluate(n.left, v);
      if (n.t === 'vproj') { if (!isObj(l)) return null; l = Object.values(l); }
      else if (!Array.isArray(l)) return null;
      const out: unknown[] = [];
      for (const x of l) {
        if (n.t === 'fproj' && falsy(evaluate(n.cond, x))) continue;
        const r = evaluate(n.right, x);
        if (r !== null && r !== undefined) out.push(r);
      }
      return out;
    }
    case 'cmp': {
      const a = evaluate(n.left, v), b = evaluate(n.right, v);
      if (n.op === '==') return deepEqual(a, b);
      if (n.op === '!=') return !deepEqual(a, b);
      if (!((typeof a === 'number' && typeof b === 'number') || (typeof a === 'string' && typeof b === 'string'))) return null;
      return n.op === '<' ? a < b : n.op === '<=' ? a <= b : n.op === '>' ? a > b : a >= b;
    }
    case 'list': return v === null || v === undefined ? null : n.items.map((e: Node) => evaluate(e, v) ?? null);
    case 'hash': return v === null || v === undefined ? null : Object.fromEntries(n.pairs.map((p: { k: string; e: Node }) => [p.k, evaluate(p.e, v) ?? null]));
    case 'expref': return { ref: n.e };
    case 'call': {
      const fn = FUNCTIONS[n.name];
      if (!fn) throw new Error(`There is no function called ${n.name}(). Available: ${Object.keys(FUNCTIONS).join(', ')}`);
      const [lo, hi] = ARITY[n.name] ?? [1, 1];
      if (n.args.length < lo || n.args.length > hi) throw new Error(`${n.name}() takes ${lo === hi ? lo : `at least ${lo}`} argument${lo === 1 && hi === 1 ? '' : 's'}, not ${n.args.length}`);
      return fn(n.args.map((a: Node) => evaluate(a, v))) ?? null;
    }
    default: throw new Error(`Unknown expression part: ${n.t}`);
  }
}

/** Run a JMESPath expression against a JSON value. Missing things give null, as the specification says. */
export function jmesSearch(data: unknown, expression: string): unknown {
  if (!expression.trim()) throw new Error('Enter an expression');
  const out = evaluate(parse(expression), data);
  return out === undefined ? null : out;
}

export const JMES_HELP = 'JMESPath: a.b, [0], [-1], [1:5:2], [*], .*, [], [?price < `10` && tag == \'x\'], a | b, || && !, [a, b], {x: a}, @, &expr and functions '
  + Object.keys(FUNCTIONS).join(', ') + '.';
