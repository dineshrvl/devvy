/**
 * An Excel formula parser for the grid.
 *
 * The engine's own formula compiler mis-reads common formulas: a percent sign (=A1*10%), a
 * negative operand (=A1*-1), an empty argument (=IF(A1,,5)), names with a dot (=STDEV.S(...))
 * and defined names. This parser replaces it. It turns formula text into a tree, and the tree
 * into the JavaScript expression the engine runs: cell references stay calls to the engine's
 * `luckysheet_getcelldata`, functions stay calls into its function table, and operators go
 * through `luckysheet_dv` (see formula-fns.ts), which follows Excel's rules for types, errors,
 * dates and arrays.
 */

export type Node =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'err'; v: string }
  | { t: 'ref'; v: string }
  | { t: 'name'; v: string }
  | { t: 'empty' }
  | { t: 'array'; rows: Node[][] }
  | { t: 'call'; name: string; args: Node[] }
  | { t: 'un'; op: '-' | '+' | '%'; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node };

type Tok = { k: 'num' | 'str' | 'err' | 'ref' | 'id' | 'func' | 'op' | '(' | ')' | ',' | ';' | '{' | '}'; v: string };

const SHEET = "(?:(?:'(?:[^']|'')+'|[A-Za-z0-9_.\\u0080-\\uFFFF]+)!)?";
const CELL = '\\$?[A-Za-z]{1,3}\\$?[0-9]{1,7}';
const REF = new RegExp(`${SHEET}(?:${CELL}(?::${CELL})?|\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3}|\\$?[0-9]{1,7}:\\$?[0-9]{1,7})(?![A-Za-z0-9_.(\\u0080-\\uFFFF])`, 'y');
const NUM = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT = /[A-Za-z_\\\u0080-￿][A-Za-z0-9_.\\\u0080-￿]*/y;
const ERR = /#(?:N\/A|VALUE!|REF!|DIV\/0!|NUM!|NAME\?|NULL!)/y;
const OPS = ['<>', '<=', '>=', '=', '<', '>', '+', '-', '*', '/', '^', '&', '%'];

export class FormulaError extends Error {}

export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const at = (re: RegExp) => { re.lastIndex = i; const m = re.exec(src); return m ? m[0] : null; };
  while (i < src.length) {
    const ch = src[i];
    if (ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r' || ch === ' ') { i++; continue; }
    if (ch === '"') {
      let j = i + 1; let s = '';
      for (;;) {
        if (j >= src.length) throw new FormulaError('Unclosed text');
        if (src[j] === '"') { if (src[j + 1] === '"') { s += '"'; j += 2; continue; } break; }
        s += src[j++];
      }
      out.push({ k: 'str', v: s }); i = j + 1; continue;
    }
    if (ch === '(' || ch === ')' || ch === ',' || ch === ';' || ch === '{' || ch === '}') { out.push({ k: ch, v: ch }); i++; continue; }
    if (ch === '#') { const e = at(ERR); if (e) { out.push({ k: 'err', v: e }); i += e.length; continue; } }
    const ref = at(REF);
    if (ref) { out.push({ k: 'ref', v: ref }); i += ref.length; continue; }
    const num = at(NUM);
    if (num) { out.push({ k: 'num', v: num }); i += num.length; continue; }
    const id = at(IDENT);
    if (id) {
      i += id.length;
      let j = i; while (src[j] === ' ') j++;
      if (src[j] === '(') out.push({ k: 'func', v: id.toUpperCase() }); else out.push({ k: 'id', v: id });
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) { out.push({ k: 'op', v: op }); i += op.length; continue; }
    // "==" and "!=" are accepted by the engine: keep them working.
    if (src.startsWith('!=', i)) { out.push({ k: 'op', v: '<>' }); i += 2; continue; }
    throw new FormulaError(`Unexpected character ${ch}`);
  }
  return out;
}

const PREC: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

export function parseFormula(text: string): Node {
  let src = String(text ?? '').trim();
  if (src.startsWith('=')) src = src.slice(1);
  if (src.startsWith('=')) src = src.slice(1); // "==" typed by habit
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const take = (k?: Tok['k']) => { const t = toks[p]; if (!t || (k && t.k !== k)) throw new FormulaError(k ? `Expected ${k}` : 'Unexpected end'); p++; return t; };

  function primary(): Node {
    const t = take();
    switch (t.k) {
      case 'num': return { t: 'num', v: Number(t.v) };
      case 'str': return { t: 'str', v: t.v };
      case 'err': return { t: 'err', v: t.v };
      case 'ref': return { t: 'ref', v: t.v };
      case 'id': { const u = t.v.toUpperCase(); return u === 'TRUE' ? { t: 'bool', v: true } : u === 'FALSE' ? { t: 'bool', v: false } : { t: 'name', v: t.v }; }
      case '(': { const e = expr(0); take(')'); return e; }
      case '{': {
        const rows: Node[][] = [[]];
        for (;;) {
          const n = peek();
          if (!n) throw new FormulaError('Unclosed array');
          if (n.k === '}') { p++; break; }
          if (n.k === ',') { p++; continue; }
          if (n.k === ';') { p++; rows.push([]); continue; }
          rows[rows.length - 1].push(unary());
        }
        return { t: 'array', rows };
      }
      case 'func': {
        take('(');
        const args: Node[] = [];
        if (peek()?.k === ')') { p++; return { t: 'call', name: t.v, args }; }
        for (;;) {
          const n = peek();
          if (!n) { break; } // a missing closing bracket is forgiven, as in Excel
          if (n.k === ',' ) { args.push({ t: 'empty' }); p++; if (peek()?.k === ')') { args.push({ t: 'empty' }); p++; break; } continue; }
          args.push(expr(0));
          const sep = peek();
          if (!sep) break;
          if (sep.k === ')') { p++; break; }
          if (sep.k !== ',') throw new FormulaError('Expected , or )');
          p++;
          if (peek()?.k === ')') { args.push({ t: 'empty' }); p++; break; }
        }
        return { t: 'call', name: t.v, args };
      }
      default: throw new FormulaError(`Unexpected ${t.v}`);
    }
  }
  function unary(): Node {
    const t = peek();
    let node: Node;
    if (t && t.k === 'op' && (t.v === '-' || t.v === '+')) { p++; node = { t: 'un', op: t.v, a: unary() }; }
    else node = primary();
    while (peek()?.k === 'op' && peek().v === '%') { p++; node = { t: 'un', op: '%', a: node }; }
    return node;
  }
  function expr(min: number): Node {
    let left = unary();
    for (;;) {
      const t = peek();
      if (!t || t.k !== 'op' || PREC[t.v] === undefined || PREC[t.v] <= min) break;
      p++;
      const right = expr(PREC[t.v]);
      left = { t: 'bin', op: t.v, a: left, b: right };
    }
    return left;
  }
  if (!toks.length) return { t: 'empty' };
  const tree = expr(0);
  if (p < toks.length) throw new FormulaError(`Unexpected ${toks[p].v}`);
  return tree;
}

/** A reference as the engine's cell reader takes it: no dollar signs. */
export const cleanRef = (ref: string) => { const i = ref.lastIndexOf('!'); return i < 0 ? ref.replace(/\$/g, '') : ref.slice(0, i + 1) + ref.slice(i + 1).replace(/\$/g, ''); };
const js = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export interface CompileOptions {
  /** Defined names (upper-cased) to the range they stand for, e.g. TAXRATE -> Sheet1!B1. */
  names?: Record<string, string>;
  /** Functions that tell a missing argument from zero (they receive `undefined` for an empty argument). */
  own?: (name: string) => boolean;
  /** Called with every range the formula reads, for the engine's dependency tracking. */
  onRef?: (ref: string) => void;
}

/** Engine functions whose result is text even when it looks like a number (=LEFT("007",3)). */
const TEXT_FUNCTIONS = new Set(['LEFT', 'RIGHT', 'MID', 'REPLACE', 'SUBSTITUTE', 'CONCATENATE', 'REPT', 'TRIM', 'UPPER', 'LOWER', 'PROPER', 'CHAR', 'T', 'CLEAN', 'JOIN', 'TO_TEXT', 'REGEXEXTRACT', 'REGEXREPLACE', 'DEC2BIN', 'DEC2HEX', 'DEC2OCT', 'BIN2HEX', 'BIN2OCT', 'HEX2BIN', 'HEX2OCT', 'OCT2BIN', 'OCT2HEX', 'ROMAN']);

/** What the top of the tree produces, for how the result is put in the cell. */
export function rootKind(node: Node, own?: (name: string) => boolean): 'date' | 'datetime' | 'native' | 'plain' {
  if (node.t === 'call') {
    if (['DATE', 'TODAY', 'EDATE', 'EOMONTH', 'WORKDAY', 'WORKDAY.INTL'].includes(node.name)) return 'date';
    if (node.name === 'NOW') return 'datetime';
    return own && !own(node.name) && !TEXT_FUNCTIONS.has(node.name) ? 'native' : 'plain';
  }
  return 'plain';
}

export function compileNode(node: Node, o: CompileOptions = {}): string {
  const c = (n: Node): string => {
    switch (n.t) {
      case 'num': return String(n.v);
      case 'str': return JSON.stringify(n.v);
      case 'bool': return n.v ? 'true' : 'false';
      case 'err': return JSON.stringify(n.v);
      case 'empty': return '0';
      case 'ref': { const r = cleanRef(n.v); o.onRef?.(r); return `luckysheet_getcelldata(${js(r)})`; }
      case 'name': {
        const target = o.names?.[n.v.toUpperCase()];
        if (!target) return '"#NAME?"';
        const r = cleanRef(target); o.onRef?.(r);
        return `luckysheet_getcelldata(${js(r)})`;
      }
      case 'array': return `luckysheet_dv.arr([${n.rows.map((row) => `[${row.map(c).join(',')}]`).join(',')}])`;
      case 'call': {
        const mine = o.own?.(n.name) ?? false;
        const args = n.args.map((a) => (a.t === 'empty' ? (mine ? 'undefined' : '0') : c(a)));
        // A function the engine does not have is #NAME?, as in Excel, rather than a script error.
        const fn = `luckysheet_function[${JSON.stringify(n.name)}]`;
        return `(typeof (${fn}||{}).f==='function'?${fn}.f(${args.join(',')}):"#NAME?")`;
      }
      case 'un': return n.op === '%' ? `luckysheet_dv.pct(${c(n.a)})` : n.op === '-' ? `luckysheet_dv.neg(${c(n.a)})` : `luckysheet_dv.pos(${c(n.a)})`;
      case 'bin': return `luckysheet_dv.op(${c(n.a)},${JSON.stringify(n.op)},${c(n.b)})`;
      default: return '"#VALUE!"';
    }
  };
  return c(node);
}

/** Formula text to the expression the engine evaluates. A formula that cannot be read gives #NAME?-free "#ERROR" text the engine shows as an error. */
export function compileFormula(text: string, o: CompileOptions = {}): string {
  let tree: Node;
  try { tree = parseFormula(text); } catch { return '"#NAME?"'; }
  if (tree.t === 'empty') return '';
  return `luckysheet_dv.top(${compileNode(tree, o)},${JSON.stringify(rootKind(tree, o.own))})`;
}

/** Every reference and defined name a formula uses (for tests and for the chart and print code). */
export function referencesOf(text: string, names: Record<string, string> = {}): string[] {
  const out: string[] = [];
  try { compileNode(parseFormula(text), { names, onRef: (r) => out.push(r) }); } catch { /* unreadable */ }
  return out;
}
