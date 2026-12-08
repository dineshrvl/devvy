/**
 * Results for formulas that were saved without one.
 *
 * Excel saves the last result of every formula next to it, and the conversions here use that result.
 * Files written by programs (openpyxl, many exporters) often hold only the formula, so a converted
 * cell came out empty. This works such results out on this device with the grid's formula parser and
 * its Excel functions, plus the everyday ones the grid's engine normally supplies. A formula that uses
 * anything not covered here is left as it was: without a result, never with a guess.
 */
import type { CellObject, WorkBook, WorkSheet } from 'xlsx';
import { parseFormula, type Node } from '~/legacy/sheet/formula-parse';
import { EXCEL, NA, VALUE, DIV0, NUM, REF, NAME, flat, first, isError, isBlank, makeRuntime, numbers, textOf, toNumber, truthy } from '~/legacy/sheet/formula-fns';

type XLSXT = typeof import('xlsx');
type Arg = any;
class Unsupported extends Error {}

const ERROR_CODES: Record<string, number> = { '#NULL!': 0x00, '#DIV/0!': 0x07, '#VALUE!': 0x0f, '#REF!': 0x17, '#NAME?': 0x1d, '#NUM!': 0x24, '#N/A': 0x2a };
const stat = (args: Arg[], f: (n: number[]) => unknown) => { const n = numbers(args); return typeof n === 'string' ? n : f(n); };
const one = (a: Arg, f: (n: number) => unknown) => { const v = first(a); if (isError(v)) return v; const n = toNumber(v); return typeof n === 'number' ? f(n) : n; };
const two = (a: Arg, b: Arg, f: (x: number, y: number) => unknown) => one(a, (x) => one(b, (y) => f(x, y)));
const text = (a: Arg, f: (s: string) => unknown) => { const v = first(a); return isError(v) ? v : f(textOf(v)); };
const fin = (n: number) => (Number.isFinite(n) ? n : NUM);
const logic = (args: Arg[], all: boolean) => {
  const vals = args.flatMap((a) => flat(a)).filter((v) => !isBlank(v));
  const err = vals.find(isError); if (err) return err;
  const bools = vals.map((v) => (typeof v === 'string' && !/^(true|false)$/i.test(v) ? null : truthy(v))).filter((v) => v !== null);
  if (!bools.length) return VALUE;
  return all ? bools.every(Boolean) : bools.some(Boolean);
};

/** The everyday functions that the grid's engine supplies, so formula-fns.ts does not have them. */
const BASIC: Record<string, (...a: Arg[]) => unknown> = {
  SUM: (...a) => stat(a, (n) => n.reduce((s, x) => s + x, 0)),
  PRODUCT: (...a) => stat(a, (n) => n.reduce((s, x) => s * x, 1)),
  AVERAGE: (...a) => stat(a, (n) => (n.length ? n.reduce((s, x) => s + x, 0) / n.length : DIV0)),
  MIN: (...a) => stat(a, (n) => (n.length ? Math.min(...n) : 0)),
  MAX: (...a) => stat(a, (n) => (n.length ? Math.max(...n) : 0)),
  MEDIAN: (...a) => stat(a, (n) => { if (!n.length) return NUM; const s = [...n].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }),
  COUNT: (...a) => a.flatMap((x) => flat(x)).filter((v) => typeof v === 'number').length,
  COUNTA: (...a) => a.flatMap((x) => flat(x)).filter((v) => !isBlank(v)).length,
  COUNTBLANK: (...a) => a.flatMap((x) => flat(x)).filter(isBlank).length,
  SUMPRODUCT: (...a) => {
    const lists = a.map((x) => flat(x));
    if (lists.some((l) => l.length !== lists[0].length)) return VALUE;
    let s = 0;
    for (let i = 0; i < (lists[0]?.length ?? 0); i++) { let p = 1; for (const l of lists) { const v = l[i]; if (isError(v)) return v; p *= typeof v === 'number' ? v : 0; } s += p; }
    return s;
  },
  ABS: (a) => one(a, Math.abs), INT: (a) => one(a, Math.floor), SIGN: (a) => one(a, Math.sign), SQRT: (a) => one(a, (n) => (n < 0 ? NUM : Math.sqrt(n))),
  EXP: (a) => one(a, (n) => fin(Math.exp(n))), LN: (a) => one(a, (n) => (n <= 0 ? NUM : Math.log(n))), LOG10: (a) => one(a, (n) => (n <= 0 ? NUM : Math.log10(n))),
  LOG: (a, b) => two(a, b ?? 10, (n, base) => (n <= 0 || base <= 0 || base === 1 ? NUM : Math.log(n) / Math.log(base))),
  POWER: (a, b) => two(a, b, (x, y) => fin(x ** y)),
  MOD: (a, b) => two(a, b, (x, y) => (y === 0 ? DIV0 : x - y * Math.floor(x / y))),
  TRUNC: (a, b) => two(a, b ?? 0, (x, d) => { const f = 10 ** Math.trunc(d); return Math.trunc(x * f) / f; }),
  PI: () => Math.PI,
  LEN: (a) => text(a, (s) => [...s].length),
  LEFT: (a, b) => text(a, (s) => one(b ?? 1, (n) => (n < 0 ? VALUE : [...s].slice(0, n).join('')))),
  RIGHT: (a, b) => text(a, (s) => one(b ?? 1, (n) => (n < 0 ? VALUE : n === 0 ? '' : [...s].slice(-n).join('')))),
  MID: (a, b, c) => text(a, (s) => two(b, c, (st, n) => (st < 1 || n < 0 ? VALUE : [...s].slice(st - 1, st - 1 + n).join('')))),
  UPPER: (a) => text(a, (s) => s.toUpperCase()), LOWER: (a) => text(a, (s) => s.toLowerCase()),
  PROPER: (a) => text(a, (s) => s.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_m, p: string, l: string) => p + l.toUpperCase())),
  TRIM: (a) => text(a, (s) => s.trim().replace(/ {2,}/g, ' ')),
  REPT: (a, b) => text(a, (s) => one(b, (n) => (n < 0 ? VALUE : s.repeat(Math.floor(n))))),
  EXACT: (a, b) => text(a, (x) => text(b, (y) => x === y)),
  CONCATENATE: (...a) => { const vals = a.map(first); const e = vals.find(isError); return e ?? vals.map(textOf).join(''); },
  SUBSTITUTE: (a, b, c, d) => text(a, (s) => text(b, (from) => text(c, (to) => {
    if (!from) return s;
    if (d === undefined) return s.split(from).join(to);
    return one(d, (n) => { let i = -1; for (let k = 0; k < n; k++) { i = s.indexOf(from, i + 1); if (i < 0) return s; } return s.slice(0, i) + to + s.slice(i + from.length); });
  }))),
  FIND: (a, b, c) => text(a, (needle) => text(b, (hay) => one(c ?? 1, (st) => { const i = hay.indexOf(needle, st - 1); return st < 1 || i < 0 ? VALUE : i + 1; }))),
  AND: (...a) => logic(a, true), OR: (...a) => logic(a, false),
  NOT: (a) => { const t = truthy(first(a)); return typeof t === 'string' ? t : !t; },
  TRUE: () => true, FALSE: () => false, NA: () => NA,
  ISBLANK: (a) => isBlank(first(a)), ISNUMBER: (a) => typeof first(a) === 'number', ISTEXT: (a) => { const v = first(a); return typeof v === 'string' && !isError(v); },
  ISERROR: (a) => isError(first(a)), ISNA: (a) => first(a) === NA, ISLOGICAL: (a) => typeof first(a) === 'boolean',
};

const unquote = (s: string) => (s.startsWith("'") && s.endsWith("'") ? s.slice(1, -1).replace(/''/g, "'") : s);

/**
 * Work out the result of every formula in the workbook that has none, in place. Read the workbook with
 * `sheetStubs: true`: without it the reader drops such formulas. Stub cells without a formula are removed
 * again, so the workbook looks as it would have without stubs. Returns how many results were filled in.
 */
export function fillMissingResults(X: XLSXT, wb: WorkBook): number {
  const needs = (c: CellObject | undefined) => !!c?.f && (c.t === 'z' || c.v === undefined);
  const pending: [WorkSheet, string][] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    for (const key of Object.keys(ws)) {
      if (key[0] === '!') continue;
      const c = ws[key] as CellObject;
      if (needs(c)) pending.push([ws, key]);
      else if (c.t === 'z' && !c.f) delete ws[key];
    }
  }
  if (!pending.length) return 0;
  const names = new Map<string, string>();
  for (const n of wb.Workbook?.Names ?? []) if (n.Sheet === undefined && n.Ref) names.set(n.Name.toUpperCase(), n.Ref);
  const rt = makeRuntime();
  const done = new Map<CellObject, unknown>();
  const busy = new Set<CellObject>();

  const sheetOf = (ref: string, home: string): [WorkSheet | undefined, string, string] => {
    const i = ref.lastIndexOf('!');
    const sheet = i < 0 ? home : unquote(ref.slice(0, i));
    return [wb.Sheets[sheet], sheet, ref.slice(i + 1).replace(/\$/g, '')];
  };
  const valueAt = (ws: WorkSheet, sheet: string, addr: string): unknown => {
    const c = ws[addr] as CellObject | undefined;
    if (!c) return null;
    if (needs(c)) return result(c, sheet);
    if (c.t === 'z') return null;
    if (c.t === 'e') return c.w ?? REF;
    if (c.v instanceof Date) return (c.v.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000;
    return c.v ?? null;
  };
  const range = (ref: string, home: string): Arg => {
    const [ws, sheet, part] = sheetOf(ref, home);
    if (!ws) return REF;
    let r;
    try { r = X.utils.decode_range(part.includes(':') ? part : `${part}:${part}`); } catch { return REF; }
    const used = X.utils.decode_range(ws['!ref'] ?? 'A1');
    // Whole columns and rows (A:A, 3:3) stop at the used area.
    if (r.s.r < 0 || /^[A-Z]+:[A-Z]+$/i.test(part)) { r.s.r = 0; r.e.r = Math.min(r.e.r < 0 ? used.e.r : r.e.r, used.e.r); }
    if (r.s.c < 0 || /^\d+:\d+$/.test(part)) { r.s.c = 0; r.e.c = Math.min(r.e.c < 0 ? used.e.c : r.e.c, used.e.c); }
    if (r.s.r === r.e.r && r.s.c === r.e.c) return { data: { v: valueAt(ws, sheet, X.utils.encode_cell(r.s)) } };
    const rows: { v: unknown }[][] = [];
    for (let row = r.s.r; row <= r.e.r; row++) {
      const cells: { v: unknown }[] = [];
      for (let col = r.s.c; col <= r.e.c; col++) cells.push({ v: valueAt(ws, sheet, X.utils.encode_cell({ r: row, c: col })) });
      rows.push(cells);
    }
    return { data: rows };
  };
  const evaluate = (n: Node, home: string): Arg => {
    switch (n.t) {
      case 'num': case 'str': case 'bool': case 'err': return n.v;
      case 'empty': return undefined;
      case 'ref': return range(n.v, home);
      case 'name': { const ref = names.get(n.v.toUpperCase()); if (!ref) throw new Unsupported(n.v); return range(ref, home); }
      case 'array': return rt.arr(n.rows.map((row) => row.map((x) => first(evaluate(x, home)))));
      case 'un': { const a = evaluate(n.a, home); return n.op === '%' ? rt.pct(a) : n.op === '-' ? rt.neg(a) : rt.pos(a); }
      case 'bin': return rt.op(evaluate(n.a, home), n.op, evaluate(n.b, home));
      case 'call': {
        const name = n.name.toUpperCase().replace(/^_XLFN\.(_XLWS\.)?/, '');
        const fn = BASIC[name] ?? EXCEL[name];
        if (!fn) throw new Unsupported(name);
        return fn(...n.args.map((a) => evaluate(a, home)));
      }
      default: throw new Unsupported('formula');
    }
  };
  function result(c: CellObject, sheet: string): unknown {
    if (done.has(c)) return done.get(c);
    if (busy.has(c)) throw new Unsupported('circular reference');
    busy.add(c);
    try {
      const raw = evaluate(parseFormula(String(c.f)), sheet);
      let v: unknown = raw && typeof raw === 'object' ? first(raw) : raw;
      if (v === undefined || v === null) v = 0;
      if (typeof v === 'number' && !Number.isFinite(v)) v = NUM;
      done.set(c, v);
      return v;
    } finally { busy.delete(c); }
  }

  let filled = 0;
  for (const [ws, key] of pending) {
    const c = ws[key] as CellObject;
    const sheet = wb.SheetNames.find((n) => wb.Sheets[n] === ws)!;
    let v: unknown;
    // Anything not covered (or a formula that cannot be read) keeps the formula and stays without a result.
    try { v = result(c, sheet); } catch { delete c.v; continue; }
    delete c.w;
    if (typeof v === 'string' && isError(v)) { c.t = 'e'; c.v = ERROR_CODES[v] ?? ERROR_CODES[NAME]; c.w = v; }
    else if (typeof v === 'number') { c.t = 'n'; c.v = v; }
    else if (typeof v === 'boolean') { c.t = 'b'; c.v = v; }
    else { c.t = 's'; c.v = String(v); }
    filled++;
  }
  return filled;
}
