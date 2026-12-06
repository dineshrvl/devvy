/**
 * Excel's rules for values, operators and the most used functions, for the grid's formulas.
 *
 * The engine calls a function as `luckysheet_function.NAME.f(...args)`. A range argument is an
 * object `{ sheetName, startCell, rowl, coll, data }` where `data` is one cell or rows of cells;
 * an array constant is rows of values; anything else is a plain value. Errors are strings such
 * as "#N/A". Dates are serial numbers (days since 1899-12-30), as in Excel.
 *
 * Everything here is plain functions of their arguments, so it is tested without the grid.
 */
import * as XLSX from 'xlsx';

export const NA = '#N/A'; export const VALUE = '#VALUE!'; export const NUM = '#NUM!'; export const DIV0 = '#DIV/0!'; export const REF = '#REF!'; export const NAME = '#NAME?';
type Arg = any;
type Scalar = number | string | boolean | null;

export const isRange = (a: Arg) => !!a && typeof a === 'object' && !Array.isArray(a) && 'data' in a;
const cellValue = (c: any): Scalar => (c && typeof c === 'object' ? (c.v ?? null) : c ?? null);
/** A range, array or scalar as rows of values. */
export function grid(a: Arg): Scalar[][] {
  if (isRange(a)) { const d = a.data; if (!Array.isArray(d)) return [[cellValue(d)]]; return d.map((row: any) => (Array.isArray(row) ? row.map(cellValue) : [cellValue(row)])); }
  if (Array.isArray(a)) { if (!a.length) return [[]]; return Array.isArray(a[0]) ? a.map((row) => (Array.isArray(row) ? row.map(cellValue) : [cellValue(row)])) : [a.map(cellValue)]; }
  return [[cellValue(a)]];
}
export const flat = (a: Arg): Scalar[] => grid(a).flat();
export const first = (a: Arg): Scalar => { if (a === undefined) return null; if (!isRange(a) && !Array.isArray(a)) return cellValue(a); return flat(a)[0] ?? null; };
const isMulti = (a: Arg) => (isRange(a) && Array.isArray(a.data)) || Array.isArray(a);
export const isError = (v: unknown): boolean => typeof v === 'string' && v[0] === '#' && /^#(N\/A|VALUE!|REF!|DIV\/0!|NUM!|NAME\?|NULL!)$/.test(v);
export const isBlank = (v: unknown) => v === null || v === undefined || v === '';
const firstError = (vals: unknown[]) => vals.find(isError) as string | undefined;

/* ------------------------------------ dates ------------------------------------ */

const DAY = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);
export const serialOf = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(2000, 0, 1)); t.setUTCFullYear(y, m - 1, d); return Math.round((t.getTime() - EPOCH) / DAY); };
export const ymd = (serial: number) => { const d = new Date(EPOCH + Math.floor(serial) * DAY); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() }; };
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** A serial as the date text the grid turns into a date cell. */
export function serialText(serial: number, withTime = false): string {
  const day = Math.floor(serial + 1e-9);
  const { y, m, d } = ymd(day);
  const date = `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
  const secs = Math.round((serial - day) * 86400);
  if (!withTime && secs === 0) return date;
  return `${date} ${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}:${pad(secs % 60)}`;
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const year4 = (y: number, len: number) => (len <= 2 ? (y < 30 ? 2000 + y : 1900 + y) : y);
function timeFraction(text: string): number | null {
  const m = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.\d+)?)?\s*([ap])?\.?m?\.?$/i.exec(text.trim());
  if (!m) { const h = /^(\d{1,2})\s*([ap])\.?m\.?$/i.exec(text.trim()); if (!h) return null; const hh = (Number(h[1]) % 12) + (/p/i.test(h[2]) ? 12 : 0); return hh / 24; }
  let h = Number(m[1]); const mi = Number(m[2]); const s = Number(m[3] ?? 0);
  if (m[4]) { if (h > 12) return null; h = (h % 12) + (/p/i.test(m[4]) ? 12 : 0); }
  if (mi > 59 || s > 59) return null;
  return (h * 3600 + mi * 60 + s) / 86400;
}
/** Date or time text as a serial, the way Excel's DATEVALUE and TIMEVALUE read it (month first for 1/2/2024). Null when it is not a date. */
export function parseDateText(input: string): number | null {
  const text = input.trim();
  if (!text) return null;
  const onlyTime = timeFraction(text);
  if (onlyTime !== null) return onlyTime;
  let datePart = text; let time = 0;
  const tm = /^(.*?)[\sT]+(\d{1,2}:\d{1,2}(?::\d{1,2}(?:\.\d+)?)?\s*(?:[ap]\.?m\.?)?)Z?$/i.exec(text);
  if (tm) { const f = timeFraction(tm[2]); if (f === null) return null; time = f; datePart = tm[1].trim(); }
  let y: number; let mo: number; let d: number;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(datePart);
  if (m) { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); }
  else if ((m = /^(\d{1,2})[/](\d{1,2})[/](\d{2}|\d{4})$/.exec(datePart))) { mo = Number(m[1]); d = Number(m[2]); y = year4(Number(m[3]), m[3].length); }
  else if ((m = /^(\d{1,2})[-\s/.]([A-Za-z]{3,9})\.?[-\s/.,]+(\d{2}|\d{4})$/.exec(datePart))) { d = Number(m[1]); mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1; y = year4(Number(m[3]), m[3].length); }
  else if ((m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(datePart))) { mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1; d = Number(m[2]); y = Number(m[3]); }
  else if ((m = /^(\d{1,2})[-\s]([A-Za-z]{3,9})$/.exec(datePart))) { d = Number(m[1]); mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1; y = new Date().getFullYear(); }
  else return null;
  if (!mo || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 9999) return null;
  const serial = serialOf(y, mo, d);
  if (ymd(serial).d !== d) return null;
  return serial + time;
}
/** A date argument as a serial, or an error. */
export function toSerial(a: Arg): number | string {
  const v = first(a);
  if (isError(v)) return v as string;
  if (v === null || v === '') return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const s = String(v).trim();
  if (s !== '' && isFinite(Number(s))) return Number(s);
  const d = parseDateText(s);
  return d === null ? VALUE : d;
}

/* ------------------------------------ coercion ------------------------------------ */

/** A value as a number for arithmetic (text that reads as a number or a date counts), or an error. */
export function toNumber(v: unknown): number | string {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (isError(v)) return v as string;
  const s = String(v).trim();
  if (s !== '' && isFinite(Number(s))) return Number(s);
  const n = parseNumberText(s);
  if (n !== null) return n;
  const d = parseDateText(s);
  return d === null ? VALUE : d;
}
/** "$1,234.50", "12%", "(5)" and the like as a number; null when it is not one. */
export function parseNumberText(text: string): number | null {
  let s = text.trim();
  if (!s) return null;
  let sign = 1; let pct = false;
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1).trim(); }
  if (s.endsWith('%')) { pct = true; s = s.slice(0, -1).trim(); }
  s = s.replace(/^([-+]?)\s*[$€£¥₹]\s*/, '$1').replace(/^[$€£¥₹]\s*([-+]?)/, '$1');
  if (!/^[-+]?(\d{1,3}(,\d{3})+|\d+)?(\.\d*)?([eE][-+]?\d+)?$/.test(s) || !/\d/.test(s)) return null;
  const n = Number(s.replace(/,/g, ''));
  if (!isFinite(n)) return null;
  return sign * (pct ? n / 100 : n);
}
const num = (a: Arg): number | string => { const v = first(a); return toNumber(v); };
const optNum = (a: Arg, fallback: number): number | string => (a === undefined ? fallback : num(a));
export const truthy = (v: unknown): boolean | string => {
  if (isError(v)) return v as string;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (v === null || v === undefined || v === '') return false;
  if (/^true$/i.test(String(v))) return true;
  if (/^false$/i.test(String(v))) return false;
  const n = toNumber(v);
  return typeof n === 'number' ? n !== 0 : VALUE;
};
export const textOf = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? numberText(v) : String(v));
/** A number as General format shows it (15 significant digits). */
export function numberText(n: number): string {
  if (!isFinite(n)) return String(n);
  const r = Number(n.toPrecision(15));
  return Math.abs(r) >= 1e21 || (r !== 0 && Math.abs(r) < 1e-9) ? r.toExponential().replace('e', 'E').replace('E+', 'E+') : String(r);
}
const tidy = (n: number) => (Number.isFinite(n) ? Number(n.toPrecision(15)) : n);

/** Numbers of the arguments the way SUM counts them: text and logical values inside ranges are skipped, typed directly they count. */
export function numbers(args: Arg[]): number[] | string {
  const out: number[] = [];
  for (const a of args) {
    if (a === undefined) continue;
    if (isMulti(a) || isRange(a)) {
      for (const v of flat(a)) { if (isError(v)) return v as string; if (typeof v === 'number') out.push(v); }
    } else {
      const v = cellValue(a);
      if (isError(v)) return v as string;
      if (v === null || v === '') continue;
      const n = toNumber(v);
      if (typeof n !== 'number') return VALUE;
      out.push(n);
    }
  }
  return out;
}

/* ------------------------------------ operators ------------------------------------ */

const rank = (v: unknown) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 0);
/** Excel's ordering: numbers before text before logical values; text without regard to case. */
export function compareValues(a: Scalar, b: Scalar): number {
  const x = a === null || a === undefined ? (typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0) : a;
  const y = b === null || b === undefined ? (typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0) : b;
  if (rank(x) !== rank(y)) return rank(x) - rank(y);
  if (typeof x === 'number') return x - (y as number);
  if (typeof x === 'string') { const p = x.toLowerCase(); const q = (y as string).toLowerCase(); return p < q ? -1 : p > q ? 1 : 0; }
  return Number(x) - Number(y);
}
function scalarOp(a: Scalar, op: string, b: Scalar): Scalar {
  if (isError(a)) return a as string;
  if (isError(b)) return b as string;
  switch (op) {
    case '&': return textOf(a) + textOf(b);
    case '=': return compareValues(a, b) === 0;
    case '<>': return compareValues(a, b) !== 0;
    case '<': return compareValues(a, b) < 0;
    case '>': return compareValues(a, b) > 0;
    case '<=': return compareValues(a, b) <= 0;
    case '>=': return compareValues(a, b) >= 0;
    default: break;
  }
  const x = toNumber(a); if (typeof x !== 'number') return x;
  const y = toNumber(b); if (typeof y !== 'number') return y;
  switch (op) {
    case '+': return tidy(x + y);
    case '-': return tidy(x - y);
    case '*': return tidy(x * y);
    case '/': return y === 0 ? DIV0 : tidy(x / y);
    case '^': { if (x === 0 && y === 0) return NUM; const r = x ** y; return isFinite(r) ? tidy(r) : NUM; }
    default: return VALUE;
  }
}
/** Apply a function cell by cell when an operand is a range or array (as array formulas do). */
function broadcast(a: Arg, b: Arg, f: (x: Scalar, y: Scalar) => Scalar): Scalar | Scalar[][] {
  const am = isMulti(a); const bm = isMulti(b);
  if (!am && !bm) return f(first(a), first(b));
  const ga = grid(a); const gb = grid(b);
  const rows = Math.max(ga.length, gb.length); const cols = Math.max(ga[0]?.length ?? 0, gb[0]?.length ?? 0);
  const pick = (g: Scalar[][], r: number, c: number): Scalar | undefined => {
    const rr = g.length === 1 ? 0 : r; const row = g[rr];
    if (!row) return undefined;
    const cc = row.length === 1 ? 0 : c;
    return cc < row.length ? row[cc] : undefined;
  };
  const out: Scalar[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: Scalar[] = [];
    for (let c = 0; c < cols; c++) { const x = pick(ga, r, c); const y = pick(gb, r, c); row.push(x === undefined || y === undefined ? NA : f(x, y)); }
    out.push(row);
  }
  return out;
}

/* ------------------------------------ criteria and lookup ------------------------------------ */

const escapeRe = (s: string) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
export const wildcard = (p: string) => new RegExp(`^${escapeRe(p).replace(/~\*/g, '\u0001').replace(/~\?/g, '\u0002').replace(/\*/g, '[\\s\\S]*').replace(/\?/g, '[\\s\\S]').replace(/\u0001/g, '\\*').replace(/\u0002/g, '\\?')}$`, 'i');
const hasWild = (s: string) => /(^|[^~])[*?]/.test(s);
const asNumber = (v: unknown): number | null => (typeof v === 'number' ? v : typeof v === 'boolean' ? null : typeof v === 'string' && v.trim() !== '' ? (isFinite(Number(v)) ? Number(v) : parseNumberText(v) ?? parseDateText(v)) : null);

/** Does a value meet an Excel criterion such as ">5", "<>x", "a*", ">=2024-01-31" or 3? */
export function meets(value: unknown, criterion: unknown): boolean {
  if (typeof criterion === 'boolean') return value === criterion;
  if (typeof criterion !== 'string') {
    if (isBlank(criterion)) return isBlank(value);
    return typeof value === 'number' ? value === criterion : typeof value === 'string' && value.trim() !== '' && Number(value) === criterion;
  }
  const m = /^(>=|<=|<>|>|<|=)?([\s\S]*)$/.exec(criterion)!;
  const op = m[1] ?? '='; const rhs = m[2];
  const rn = asNumber(rhs);
  if (op === '=' || op === '<>') {
    let eq: boolean;
    if (rhs === '') eq = isBlank(value);
    else if (/^(true|false)$/i.test(rhs) && typeof value === 'boolean') eq = value === /^true$/i.test(rhs);
    else if (rn !== null) eq = typeof value !== 'boolean' && asNumber(value) === rn;
    else eq = typeof value === 'string' && wildcard(rhs).test(value);
    return op === '=' ? eq : !eq;
  }
  if (isBlank(value) || typeof value === 'boolean') return false;
  let d: number;
  if (rn !== null) { if (typeof value !== 'number') return false; d = value - rn; }
  else { if (typeof value !== 'string') return false; d = compareValues(value, rhs); }
  return op === '>' ? d > 0 : op === '>=' ? d >= 0 : op === '<' ? d < 0 : d <= 0;
}

const same = (a: unknown, b: unknown) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : !isBlank(a) && typeof a === typeof b && a === b);

/**
 * Position of a value in a list. matchMode 0 exact, 2 exact with wildcards, -1 exact or next
 * smaller, 1 exact or next larger (XLOOKUP's numbering). searchMode 1 first to last, -1 last to first.
 */
export function lookupIndex(needle: unknown, hay: unknown[], matchMode: number, searchMode = 1): number {
  const order = hay.map((_, i) => i);
  if (searchMode < 0) order.reverse();
  if (matchMode === 2 && typeof needle === 'string') { const re = wildcard(needle); const i = order.find((k) => typeof hay[k] === 'string' && re.test(hay[k] as string)); return i ?? -1; }
  const exact = order.find((k) => same(hay[k], needle));
  if (exact !== undefined || matchMode === 0 || matchMode === 2) return exact ?? -1;
  let best = -1;
  for (const k of order) {
    const v = hay[k] as Scalar;
    if (isBlank(v) || rank(v) !== rank(needle)) continue;
    const d = compareValues(v, needle as Scalar);
    if (matchMode < 0 ? d < 0 && (best < 0 || compareValues(v, hay[best] as Scalar) > 0) : d > 0 && (best < 0 || compareValues(v, hay[best] as Scalar) < 0)) best = k;
  }
  return best;
}
/** Approximate match in a list sorted ascending: the last item that is not above the value (VLOOKUP, MATCH type 1, LOOKUP). */
function lastNotAbove(needle: Scalar, hay: Scalar[]): number {
  let best = -1;
  for (let i = 0; i < hay.length; i++) {
    const v = hay[i];
    if (isBlank(v) || rank(v) !== rank(needle)) continue;
    if (compareValues(v, needle) <= 0) best = i; else break;
  }
  return best;
}
const exactIndex = (needle: Scalar, hay: Scalar[]) => lookupIndex(needle, hay, typeof needle === 'string' && hasWild(needle) ? 2 : 0);
const out = (v: Scalar | undefined) => (v === undefined ? REF : v === null ? 0 : v);

/* ------------------------------------ statistics helpers ------------------------------------ */

const sum = (a: number[]) => { let s = 0; let c = 0; for (const x of a) { const y = x - c; const t = s + y; c = (t - s) - y; s = t; } return s; };
const mean = (a: number[]) => sum(a) / a.length;
function variance(a: number[], sample: boolean): number | string {
  const n = a.length;
  if (n < (sample ? 2 : 1)) return DIV0;
  const m = mean(a);
  return sum(a.map((x) => (x - m) ** 2)) / (sample ? n - 1 : n);
}
function percentile(a: number[], k: number, inclusive: boolean): number | string {
  const s = [...a].sort((x, y) => x - y); const n = s.length;
  if (!n || !(k >= 0 && k <= 1)) return NUM;
  let pos: number;
  if (inclusive) pos = (n - 1) * k;
  else { if (k <= 0 || k >= 1) return NUM; pos = (n + 1) * k - 1; if (pos < 0 || pos > n - 1) return NUM; }
  const lo = Math.floor(pos); const frac = pos - lo;
  return frac === 0 || lo + 1 >= n ? s[lo] : tidy(s[lo] + frac * (s[lo + 1] - s[lo]));
}
/** Round half away from zero at a decimal place, on the decimal digits as written (so 1.005 rounds to 1.01). */
export function roundTo(x: number, digits: number, mode: 'half' | 'up' | 'down' = 'half'): number {
  if (!isFinite(x) || x === 0) return x;
  const d = Math.trunc(digits);
  const sign = x < 0 ? -1 : 1;
  const abs = Math.abs(x);
  const shifted = Number(`${Number(abs.toPrecision(15))}e${d}`);
  if (!isFinite(shifted)) return x;
  const eps = 1e-9 * Math.max(1, Math.abs(shifted)) * 1e-3;
  const r = mode === 'half' ? Math.floor(shifted + 0.5 + eps) : mode === 'up' ? Math.ceil(shifted - eps) : Math.floor(shifted + eps);
  return sign * Number(`${r}e${-d}`);
}

function ifs(args: Arg[], valuesFirst: boolean): { values: Scalar[]; keep: boolean[] } | string {
  const values = valuesFirst ? flat(args[0]) : [];
  const pairs = valuesFirst ? args.slice(1) : args;
  if (!pairs.length || pairs.length % 2) return NA;
  let keep: boolean[] | null = null;
  for (let i = 0; i < pairs.length; i += 2) {
    const cells = flat(pairs[i]); const crit = first(pairs[i + 1]);
    if (isError(crit)) return crit as string;
    if (valuesFirst && cells.length !== values.length) return VALUE;
    if (keep && cells.length !== keep.length) return VALUE;
    const hit = cells.map((v) => meets(v, crit));
    keep = keep ? keep.map((k, j) => k && hit[j]) : hit;
  }
  return { values, keep: keep! };
}
function pickIf(range: Arg, criterion: Arg, other: Arg): number[] | string {
  const cells = flat(range); const crit = first(criterion);
  if (isError(crit)) return crit as string;
  const src = other === undefined ? cells : flat(other);
  const res: number[] = [];
  for (let i = 0; i < cells.length; i++) if (meets(cells[i], crit)) { const v = src[i]; if (isError(v)) return v as string; if (typeof v === 'number') res.push(v); }
  return res;
}

/* ------------------------------------ finance helpers ------------------------------------ */

function pmt(rate: number, nper: number, pv: number, fv: number, type: number): number {
  if (rate === 0) return -(pv + fv) / nper;
  const q = (1 + rate) ** nper;
  return -(rate * (pv * q + fv)) / ((1 + rate * type) * (q - 1));
}
function fv(rate: number, nper: number, payment: number, pv: number, type: number): number {
  if (rate === 0) return -(pv + payment * nper);
  const q = (1 + rate) ** nper;
  return -(pv * q + (payment * (1 + rate * type) * (q - 1)) / rate);
}
function ipmt(rate: number, per: number, nper: number, pv: number, fvv: number, type: number): number {
  const payment = pmt(rate, nper, pv, fvv, type);
  if (per === 1) return type ? 0 : -pv * rate;
  const interest = (type ? fv(rate, per - 2, payment, pv, 1) - payment : fv(rate, per - 1, payment, pv, 0)) * rate;
  return interest;
}
function npvOf(rate: number, values: number[]): number { let t = 0; for (let i = 0; i < values.length; i++) t += values[i] / (1 + rate) ** (i + 1); return t; }
function solve(f: (x: number) => number, guess: number): number | null {
  let x = guess;
  for (let i = 0; i < 100; i++) {
    const y = f(x);
    if (!isFinite(y)) break;
    if (Math.abs(y) < 1e-10) return x;
    const h = Math.max(1e-7, Math.abs(x) * 1e-7);
    const d = (f(x + h) - y) / h;
    if (!isFinite(d) || d === 0) break;
    let next = x - y / d;
    if (next <= -1) next = (x - 1) / 2;
    if (Math.abs(next - x) < 1e-12) return next;
    x = next;
  }
  // Newton did not settle: look for a sign change and bisect.
  let lo = -0.999999; let prev = f(lo);
  for (let step = 0.01, hi = lo + step; hi < 100; hi += step, step *= 1.1) {
    const y = f(hi);
    if (isFinite(prev) && isFinite(y) && prev * y <= 0) {
      let a = lo; let b = hi; let fa = prev;
      for (let i = 0; i < 200; i++) { const mid = (a + b) / 2; const fm = f(mid); if (fa * fm <= 0) b = mid; else { a = mid; fa = fm; } }
      return (a + b) / 2;
    }
    lo = hi; prev = y;
  }
  return null;
}

/* ------------------------------------ working days ------------------------------------ */

const WEEKENDS: Record<number, number[]> = { 1: [6, 0], 2: [0, 1], 3: [1, 2], 4: [2, 3], 5: [3, 4], 6: [4, 5], 7: [5, 6], 11: [0], 12: [1], 13: [2], 14: [3], 15: [4], 16: [5], 17: [6] };
/** Which days of the week (0 = Sunday) are days off, from NETWORKDAYS.INTL's weekend argument. */
function weekendDays(arg: Arg): Set<number> | string {
  if (arg === undefined) return new Set([6, 0]);
  const v = first(arg);
  if (typeof v === 'string' && /^[01]{7}$/.test(v)) { if (v === '1111111') return VALUE; const s = new Set<number>(); [...v].forEach((ch, i) => { if (ch === '1') s.add((i + 1) % 7); }); return s; }
  const n = toNumber(v);
  if (typeof n !== 'number') return n;
  const days = WEEKENDS[n];
  return days ? new Set(days) : NUM;
}
function holidaySet(arg: Arg): Set<number> | string {
  const s = new Set<number>();
  if (arg === undefined) return s;
  for (const v of flat(arg)) { if (isBlank(v)) continue; const d = toSerial(v); if (typeof d !== 'number') return d; s.add(Math.floor(d)); }
  return s;
}
function networkDays(start: number, end: number, off: Set<number>, holidays: Set<number>): number {
  const a = Math.floor(Math.min(start, end)); const b = Math.floor(Math.max(start, end));
  const total = b - a + 1;
  const weeks = Math.floor(total / 7);
  let n = weeks * (7 - off.size);
  for (let d = a + weeks * 7; d <= b; d++) if (!off.has(ymd(d).wd)) n++;
  for (const h of holidays) if (h >= a && h <= b && !off.has(ymd(h).wd)) n--;
  return start <= end ? n : -n;
}
function workDay(start: number, days: number, off: Set<number>, holidays: Set<number>): number {
  let d = Math.floor(start); let left = Math.trunc(days);
  const step = left < 0 ? -1 : 1;
  while (left !== 0) { d += step; if (!off.has(ymd(d).wd) && !holidays.has(d)) left -= step; }
  return d;
}
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
function days360(a: number, b: number, european: boolean): number {
  const s = ymd(a); const e = ymd(b);
  let sd = s.d; let ed = e.d; let em = e.m; let ey = e.y;
  if (european) { if (sd === 31) sd = 30; if (ed === 31) ed = 30; }
  else {
    const lastFeb = (x: { y: number; m: number; d: number }) => x.m === 2 && x.d === (isLeap(x.y) ? 29 : 28);
    if (sd === 31 || lastFeb(s)) sd = 30;
    if (ed === 31) { if (sd < 30) { ed = 1; em += 1; if (em > 12) { em = 1; ey += 1; } } else ed = 30; }
  }
  return (ey - s.y) * 360 + (em - s.m) * 30 + (ed - sd);
}
function addMonths(serial: number, months: number, endOfMonth: boolean): number {
  const { y, m, d } = ymd(serial);
  const total = y * 12 + (m - 1) + Math.trunc(months);
  const ny = Math.floor(total / 12); const nm = (total % 12) + 1;
  const last = ymd(serialOf(ny, nm + 1, 0)).d;
  return serialOf(ny, nm, endOfMonth ? last : Math.min(d, last));
}

/* ------------------------------------ the functions ------------------------------------ */

type Fn = (...a: Arg[]) => unknown;
const withNums = (args: Arg[], n: number, f: (...x: number[]) => unknown, defaults: (number | undefined)[] = []) => {
  const vals: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = args[i];
    if (a === undefined) { const d = defaults[i]; if (d === undefined) return NA; vals.push(d); continue; }
    const v = num(a);
    if (typeof v !== 'number') return v;
    vals.push(v);
  }
  return f(...vals);
};
const dateArgs = (args: Arg[], f: (...x: number[]) => unknown) => { const vals: number[] = []; for (const a of args) { const v = toSerial(a); if (typeof v !== 'number') return v; if (v < 0) return NUM; vals.push(v); } return f(...vals); };
const stat = (args: Arg[], f: (n: number[]) => unknown) => { const n = numbers(args); return typeof n === 'string' ? n : f(n); };
const fmtNumber = (n: number, decimals: number, commas: boolean) => {
  const r = roundTo(n, decimals);
  const d = Math.max(0, decimals);
  const [int, frac] = Math.abs(r).toFixed(d).split('.');
  return `${r < 0 ? '-' : ''}${commas ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : int}${frac ? `.${frac}` : ''}`;
};

export const EXCEL: Record<string, Fn> = {
  /* ---- logic ---- */
  IF(cond, yes, no) {
    if (arguments.length < 2) return NA;
    const t = truthy(first(cond));
    if (typeof t === 'string') return t;
    if (t) return yes === undefined ? 0 : yes;
    return arguments.length < 3 ? false : no === undefined ? 0 : no;
  },
  IFERROR(value, alt) { const v = isMulti(value) ? value : first(value); return isError(v) ? (alt === undefined ? '' : alt) : (isRange(value) && !isMulti(value) && v === null ? 0 : value); },
  IFNA(value, alt) { const v = isMulti(value) ? value : first(value); return v === NA ? (alt === undefined ? '' : alt) : value; },
  IFS(...a) {
    if (a.length < 2 || a.length % 2) return NA;
    for (let i = 0; i < a.length; i += 2) { const t = truthy(first(a[i])); if (typeof t === 'string') return t; if (t) return a[i + 1] === undefined ? 0 : a[i + 1]; }
    return NA;
  },
  SWITCH(expr, ...a) {
    if (a.length < 2) return NA;
    const v = first(expr);
    if (isError(v)) return v as string;
    for (let i = 0; i + 1 < a.length; i += 2) if (compareValues(v, first(a[i])) === 0) return a[i + 1];
    return a.length % 2 ? a[a.length - 1] : NA;
  },
  XOR(...a) {
    let n = 0; let seen = false;
    for (const arg of a) for (const v of flat(arg)) { if (isError(v)) return v as string; if (isBlank(v) || (typeof v === 'string' && !/^(true|false)$/i.test(v))) continue; seen = true; if (truthy(v) === true) n++; }
    return seen ? n % 2 === 1 : VALUE;
  },

  /* ---- maths ---- */
  ROUND(x, d) { return withNums([x, d], 2, (n, k) => roundTo(n, k), [undefined, 0]); },
  ROUNDUP(x, d) { return withNums([x, d], 2, (n, k) => roundTo(n, k, 'up'), [undefined, 0]); },
  ROUNDDOWN(x, d) { return withNums([x, d], 2, (n, k) => roundTo(n, k, 'down'), [undefined, 0]); },
  SUMIF(range, criterion, sumRange) { if (arguments.length < 2) return NA; const n = pickIf(range, criterion, sumRange); return typeof n === 'string' ? n : tidy(sum(n)); },
  AVERAGEIF(range, criterion, avgRange) { if (arguments.length < 2) return NA; const n = pickIf(range, criterion, avgRange); return typeof n === 'string' ? n : n.length ? tidy(mean(n)) : DIV0; },
  COUNTIF(range, criterion) { if (arguments.length < 2) return NA; const crit = first(criterion); if (isError(crit)) return crit as string; return flat(range).filter((v) => meets(v, crit)).length; },
  COUNTIFS(...a) { const r = ifs(a, false); return typeof r === 'string' ? r : r.keep.filter(Boolean).length; },
  SUMIFS(...a) { const r = ifs(a, true); if (typeof r === 'string') return r; const n = r.values.filter((v, i) => r.keep[i] && typeof v === 'number') as number[]; return tidy(sum(n)); },
  AVERAGEIFS(...a) { const r = ifs(a, true); if (typeof r === 'string') return r; const n = r.values.filter((v, i) => r.keep[i] && typeof v === 'number') as number[]; return n.length ? tidy(mean(n)) : DIV0; },
  MAXIFS(...a) { const r = ifs(a, true); if (typeof r === 'string') return r; const n = r.values.filter((v, i) => r.keep[i] && typeof v === 'number') as number[]; return n.length ? Math.max(...n) : 0; },
  MINIFS(...a) { const r = ifs(a, true); if (typeof r === 'string') return r; const n = r.values.filter((v, i) => r.keep[i] && typeof v === 'number') as number[]; return n.length ? Math.min(...n) : 0; },

  /* ---- statistics ---- */
  STDEV(...a) { return stat(a, (n) => { const v = variance(n, true); return typeof v === 'number' ? Math.sqrt(v) : v; }); },
  STDEVP(...a) { return stat(a, (n) => { const v = variance(n, false); return typeof v === 'number' ? Math.sqrt(v) : v; }); },
  VAR(...a) { return stat(a, (n) => variance(n, true)); },
  VARP(...a) { return stat(a, (n) => variance(n, false)); },
  MODE(...a) {
    return stat(a, (n) => {
      const count = new Map<number, number>(); let best = NaN; let top = 1;
      for (const x of n) { const k = (count.get(x) ?? 0) + 1; count.set(x, k); }
      for (const x of n) { const k = count.get(x)!; if (k > top) { top = k; best = x; } }
      return isNaN(best) ? NA : best;
    });
  },
  RANK(value, ref, order) {
    const v = num(value); if (typeof v !== 'number') return v;
    const asc = order !== undefined && truthy(first(order)) === true;
    const list = flat(ref).filter((x) => typeof x === 'number') as number[];
    if (!list.includes(v)) return NA;
    return list.filter((x) => (asc ? x < v : x > v)).length + 1;
  },
  'RANK.AVG'(value, ref, order) {
    const r = EXCEL.RANK(value, ref, order); if (typeof r !== 'number') return r;
    const v = num(value) as number; const ties = (flat(ref).filter((x) => x === v).length - 1) / 2;
    return r + ties;
  },
  PERCENTILE(array, k) { const kk = num(k); if (typeof kk !== 'number') return kk; return stat([array], (n) => percentile(n, kk, true)); },
  'PERCENTILE.EXC'(array, k) { const kk = num(k); if (typeof kk !== 'number') return kk; return stat([array], (n) => percentile(n, kk, false)); },
  QUARTILE(array, q) { const k = num(q); if (typeof k !== 'number') return k; const t = Math.trunc(k); if (t < 0 || t > 4) return NUM; return stat([array], (n) => percentile(n, t / 4, true)); },
  'QUARTILE.EXC'(array, q) { const k = num(q); if (typeof k !== 'number') return k; const t = Math.trunc(k); if (t < 1 || t > 3) return NUM; return stat([array], (n) => percentile(n, t / 4, false)); },

  /* ---- lookup ---- */
  VLOOKUP(value, table, colIndex, approximate) {
    if (arguments.length < 3) return NA;
    const v = first(value); if (isError(v)) return v as string;
    const col = num(colIndex); if (typeof col !== 'number') return col;
    const g = grid(table);
    if (col < 1) return VALUE;
    if (col > (g[0]?.length ?? 0)) return REF;
    const approx = approximate === undefined ? (arguments.length < 4) : truthy(first(approximate)) === true;
    const keys = g.map((r) => r[0]);
    const i = approx ? lastNotAbove(v, keys) : exactIndex(v, keys);
    return i < 0 ? NA : out(g[i][Math.trunc(col) - 1]);
  },
  HLOOKUP(value, table, rowIndex, approximate) {
    if (arguments.length < 3) return NA;
    const v = first(value); if (isError(v)) return v as string;
    const row = num(rowIndex); if (typeof row !== 'number') return row;
    const g = grid(table);
    if (row < 1) return VALUE;
    if (row > g.length) return REF;
    const approx = approximate === undefined ? (arguments.length < 4) : truthy(first(approximate)) === true;
    const keys = g[0] ?? [];
    const i = approx ? lastNotAbove(v, keys) : exactIndex(v, keys);
    return i < 0 ? NA : out(g[Math.trunc(row) - 1][i]);
  },
  LOOKUP(value, lookup, result) {
    if (arguments.length < 2) return NA;
    const v = first(value); if (isError(v)) return v as string;
    const g = grid(lookup);
    let keys: Scalar[]; let res: Scalar[];
    if (result !== undefined) { keys = g.flat(); res = flat(result); }
    else if ((g[0]?.length ?? 0) > g.length) { keys = g[0]; res = g[g.length - 1]; }
    else { keys = g.map((r) => r[0]); res = g.map((r) => r[r.length - 1]); }
    const i = lastNotAbove(v, keys);
    return i < 0 ? NA : out(res[i]);
  },
  MATCH(value, array, type) {
    if (arguments.length < 2) return NA;
    const v = first(value); if (isError(v)) return v as string;
    const t = type === undefined ? (arguments.length < 3 ? 1 : 0) : num(type);
    if (typeof t !== 'number') return t;
    const hay = flat(array);
    let i: number;
    if (t === 0) i = exactIndex(v, hay);
    else if (t > 0) i = lastNotAbove(v, hay);
    else { i = -1; for (let k = 0; k < hay.length; k++) { const x = hay[k]; if (isBlank(x) || rank(x) !== rank(v)) continue; if (compareValues(x, v) >= 0) i = k; else break; } }
    return i < 0 ? NA : i + 1;
  },
  INDEX(array, rowArg, colArg) {
    if (arguments.length < 2) return NA;
    const g = grid(array);
    let r = rowArg === undefined ? 0 : num(rowArg); let c = colArg === undefined ? 0 : num(colArg);
    if (typeof r !== 'number') return r;
    if (typeof c !== 'number') return c;
    r = Math.trunc(r); c = Math.trunc(c);
    if (arguments.length < 3 && g.length === 1 && g[0].length > 1) { c = r; r = 1; }
    if (r < 0 || c < 0 || r > g.length || c > (g[0]?.length ?? 0)) return REF;
    if (r === 0 && c === 0) return g;
    if (r === 0) return g.map((row) => [row[c - 1]]);
    if (c === 0) return g[0].length === 1 ? out(g[r - 1][0]) : [g[r - 1]];
    return out(g[r - 1][c - 1]);
  },
  CHOOSE(index, ...values) {
    const i = num(index); if (typeof i !== 'number') return i;
    const k = Math.trunc(i);
    if (k < 1 || k > values.length) return VALUE;
    return values[k - 1] === undefined ? 0 : values[k - 1];
  },
  XLOOKUP(lookup, lookupArray, returnArray, notFound, matchMode, searchMode) {
    if (arguments.length < 3) return NA;
    const hayGrid = grid(lookupArray); const res = grid(returnArray);
    const byColumn = hayGrid.length === 1 && hayGrid[0].length > 1;
    const hay = byColumn ? hayGrid[0] : hayGrid.map((r) => r[0]);
    const v = first(lookup); if (isError(v)) return v as string;
    const i = lookupIndex(v, hay, matchMode === undefined ? 0 : Number(first(matchMode)) || 0, searchMode === undefined ? 1 : Number(first(searchMode)) || 1);
    if (i < 0) return notFound !== undefined ? notFound : NA;
    if (byColumn) return res.length > 1 ? res.map((r) => [r[i]]) : out(res[0]?.[i]);
    const row = res[i];
    if (!row) return NA;
    return row.length > 1 ? [row] : out(row[0]);
  },
  XMATCH(lookup, lookupArray, matchMode, searchMode) {
    if (arguments.length < 2) return NA;
    const v = first(lookup); if (isError(v)) return v as string;
    const i = lookupIndex(v, flat(lookupArray), matchMode === undefined ? 0 : Number(first(matchMode)) || 0, searchMode === undefined ? 1 : Number(first(searchMode)) || 1);
    return i < 0 ? NA : i + 1;
  },

  /* ---- text ---- */
  CONCAT(...a) { const parts: string[] = []; for (const arg of a) for (const v of flat(arg)) { if (isError(v)) return v as string; parts.push(textOf(v)); } return parts.join(''); },
  TEXTJOIN(delimiter, ignoreEmpty, ...a) {
    if (!a.length) return VALUE;
    const d = textOf(first(delimiter)); const skip = truthy(first(ignoreEmpty)) === true;
    const parts: string[] = [];
    for (const arg of a) for (const v of flat(arg)) { if (isError(v)) return v as string; if (isBlank(v)) { if (!skip) parts.push(''); } else parts.push(textOf(v)); }
    return parts.join(d);
  },
  SEARCH(find, within, start) {
    const f = first(find); const w = first(within); const e = firstError([f, w]); if (e) return e;
    const s = optNum(start, 1); if (typeof s !== 'number') return s;
    const text = textOf(w); const needle = textOf(f);
    if (s < 1 || s > text.length + 1) return VALUE;
    const re = new RegExp(escapeRe(needle).replace(/~\*/g, '\u0001').replace(/~\?/g, '\u0002').replace(/\*/g, '[\\s\\S]*?').replace(/\?/g, '[\\s\\S]').replace(/\u0001/g, '\\*').replace(/\u0002/g, '\\?'), 'i');
    const m = re.exec(text.slice(Math.trunc(s) - 1));
    return m ? m.index + Math.trunc(s) : VALUE;
  },
  TEXT(value, format) {
    if (arguments.length < 2) return NA;
    const v = first(value); const f = first(format); const e = firstError([v, f]); if (e) return e;
    const fmt = textOf(f);
    let n: unknown = v;
    if (typeof v === 'string') { const t = toNumber(v); if (typeof t === 'number' && v.trim() !== '') n = t; }
    else if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    else if (v === null) n = 0;
    if (fmt === '' ) return typeof n === 'number' ? '' : textOf(n);
    try { return XLSX.SSF.format(fmt, n as number | string); } catch { return VALUE; }
  },
  VALUE(text) {
    const v = first(text); if (isError(v)) return v as string;
    if (typeof v === 'number') return v;
    if (v === null || v === '') return 0;
    if (typeof v === 'boolean') return VALUE;
    return toNumber(v);
  },
  FIXED(number, decimals, noCommas) {
    return withNums([number, decimals], 2, (n, d) => fmtNumber(n, Math.trunc(d), !(noCommas !== undefined && truthy(first(noCommas)) === true)), [undefined, 2]);
  },
  DOLLAR(number, decimals) {
    return withNums([number, decimals], 2, (n, d) => { const t = fmtNumber(Math.abs(n), Math.trunc(d), true); return n < 0 ? `($${t})` : `$${t}`; }, [undefined, 2]);
  },

  /* ---- dates and times ---- */
  DATE(year, month, day) {
    return withNums([year, month, day], 3, (y0, m, d) => {
      let y = Math.trunc(y0);
      if (y < 0 || y >= 10000) return NUM;
      if (y <= 1899) y += 1900;
      const s = serialOf(y, Math.trunc(m), Math.trunc(d));
      return s < 0 || s > 2958465 ? NUM : s;
    });
  },
  TODAY() { const n = new Date(); return serialOf(n.getFullYear(), n.getMonth() + 1, n.getDate()); },
  NOW() { const n = new Date(); return serialOf(n.getFullYear(), n.getMonth() + 1, n.getDate()) + (n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds()) / 86400; },
  TIME(h, m, s) { return withNums([h, m, s], 3, (hh, mm, ss) => { const t = (Math.trunc(hh) * 3600 + Math.trunc(mm) * 60 + Math.trunc(ss)) / 86400; return t < 0 ? NUM : t - Math.floor(t); }); },
  TIMEVALUE(text) { const v = first(text); if (isError(v)) return v as string; const d = typeof v === 'string' ? parseDateText(v) : null; return d === null ? VALUE : tidy(d - Math.floor(d)); },
  DATEVALUE(text) { const v = first(text); if (isError(v)) return v as string; const d = typeof v === 'string' ? parseDateText(v) : null; return d === null ? VALUE : Math.floor(d); },
  YEAR(d) { return dateArgs([d], (s) => ymd(s).y); },
  MONTH(d) { return dateArgs([d], (s) => ymd(s).m); },
  DAY(d) { return dateArgs([d], (s) => ymd(s).d); },
  HOUR(d) { return dateArgs([d], (s) => Math.floor((Math.round((s - Math.floor(s)) * 86400) % 86400) / 3600)); },
  MINUTE(d) { return dateArgs([d], (s) => Math.floor((Math.round((s - Math.floor(s)) * 86400) % 3600) / 60)); },
  SECOND(d) { return dateArgs([d], (s) => Math.round((s - Math.floor(s)) * 86400) % 60); },
  WEEKDAY(d, type) {
    const t = optNum(type, 1); if (typeof t !== 'number') return t;
    return dateArgs([d], (s) => {
      const wd = ymd(s).wd; // 0 = Sunday
      if (t === 1 || t === 17) return wd + 1;
      if (t === 2 || t === 11) return ((wd + 6) % 7) + 1;
      if (t === 3) return (wd + 6) % 7;
      if (t >= 12 && t <= 16) return ((wd - (t - 10) + 7) % 7) + 1;
      return NUM;
    });
  },
  WEEKNUM(d, type) {
    const t = optNum(type, 1); if (typeof t !== 'number') return t;
    if (t === 21) return EXCEL.ISOWEEKNUM(d);
    const startDay = t === 1 || t === 17 ? 0 : t === 2 || t === 11 ? 1 : t >= 12 && t <= 16 ? t - 10 : -1;
    if (startDay < 0) return NUM;
    return dateArgs([d], (s) => { const day = Math.floor(s); const jan1 = serialOf(ymd(day).y, 1, 1); const offset = (ymd(jan1).wd - startDay + 7) % 7; return Math.floor((day - jan1 + offset) / 7) + 1; });
  },
  ISOWEEKNUM(d) {
    return dateArgs([d], (s) => { const day = Math.floor(s); const thursday = day - ((ymd(day).wd + 6) % 7) + 3; const jan1 = serialOf(ymd(thursday).y, 1, 1); return Math.floor((thursday - jan1) / 7) + 1; });
  },
  EDATE(start, months) { const m = num(months); if (typeof m !== 'number') return m; return dateArgs([start], (s) => addMonths(Math.floor(s), m, false)); },
  EOMONTH(start, months) { const m = num(months); if (typeof m !== 'number') return m; return dateArgs([start], (s) => addMonths(Math.floor(s), m, true)); },
  DAYS(end, start) { return dateArgs([end, start], (e, s) => Math.floor(e) - Math.floor(s)); },
  DAYS360(start, end, method) { const eu = method !== undefined && truthy(first(method)) === true; return dateArgs([start, end], (s, e) => days360(Math.floor(s), Math.floor(e), eu)); },
  DATEDIF(start, end, unit) {
    const u = textOf(first(unit)).toUpperCase();
    return dateArgs([start, end], (s0, e0) => {
      const s = Math.floor(s0); const e = Math.floor(e0);
      if (s > e) return NUM;
      const a = ymd(s); const b = ymd(e);
      const months = (b.y - a.y) * 12 + (b.m - a.m) - (b.d < a.d ? 1 : 0);
      switch (u) {
        case 'D': return e - s;
        case 'M': return months;
        case 'Y': return Math.floor(months / 12);
        case 'YM': return months % 12;
        case 'MD': { if (b.d >= a.d) return b.d - a.d; const prevMonthEnd = serialOf(b.y, b.m, 0); return e - serialOf(ymd(prevMonthEnd).y, ymd(prevMonthEnd).m, a.d); }
        case 'YD': { let anchor = serialOf(b.y, a.m, a.d); if (anchor > e) anchor = serialOf(b.y - 1, a.m, a.d); return e - anchor; }
        default: return NUM;
      }
    });
  },
  NETWORKDAYS(start, end, holidays) { const h = holidaySet(holidays); if (typeof h === 'string') return h; return dateArgs([start, end], (s, e) => networkDays(s, e, new Set([6, 0]), h)); },
  'NETWORKDAYS.INTL'(start, end, weekend, holidays) { const off = weekendDays(weekend); if (typeof off === 'string') return off; const h = holidaySet(holidays); if (typeof h === 'string') return h; return dateArgs([start, end], (s, e) => networkDays(s, e, off, h)); },
  WORKDAY(start, days, holidays) { const n = num(days); if (typeof n !== 'number') return n; const h = holidaySet(holidays); if (typeof h === 'string') return h; return dateArgs([start], (s) => workDay(s, n, new Set([6, 0]), h)); },
  'WORKDAY.INTL'(start, days, weekend, holidays) { const n = num(days); if (typeof n !== 'number') return n; const off = weekendDays(weekend); if (typeof off === 'string') return off; const h = holidaySet(holidays); if (typeof h === 'string') return h; return dateArgs([start], (s) => workDay(s, n, off, h)); },
  YEARFRAC(start, end, basis) {
    const b = optNum(basis, 0); if (typeof b !== 'number') return b;
    return dateArgs([start, end], (x, y) => {
      const s = Math.floor(Math.min(x, y)); const e = Math.floor(Math.max(x, y));
      switch (Math.trunc(b)) {
        case 0: return days360(s, e, false) / 360;
        case 1: {
          const a = ymd(s); const z = ymd(e);
          if (a.y === z.y) return (e - s) / (isLeap(a.y) ? 366 : 365);
          const within = z.y - a.y === 1 && (z.m < a.m || (z.m === a.m && z.d <= a.d));
          if (within) { const leap = (isLeap(a.y) && s <= serialOf(a.y, 2, 29)) || (isLeap(z.y) && e >= serialOf(z.y, 2, 29)); return (e - s) / (leap ? 366 : 365); }
          let days = 0; for (let yy = a.y; yy <= z.y; yy++) days += isLeap(yy) ? 366 : 365;
          return (e - s) / (days / (z.y - a.y + 1));
        }
        case 2: return (e - s) / 360;
        case 3: return (e - s) / 365;
        case 4: return days360(s, e, true) / 360;
        default: return NUM;
      }
    });
  },

  /* ---- finance ---- */
  PMT(rate, nper, pv, fvArg, type) { return withNums([rate, nper, pv, fvArg, type], 5, (r, n, p, f, t) => (n === 0 ? NUM : pmt(r, n, p, f, t ? 1 : 0)), [undefined, undefined, undefined, 0, 0]); },
  FV(rate, nper, payment, pv, type) { return withNums([rate, nper, payment, pv, type], 5, (r, n, p, v, t) => fv(r, n, p, v, t ? 1 : 0), [undefined, undefined, 0, 0, 0]); },
  PV(rate, nper, payment, fvArg, type) {
    return withNums([rate, nper, payment, fvArg, type], 5, (r, n, p, f, t) => {
      if (r === 0) return -(f + p * n);
      const q = (1 + r) ** n;
      return -(f + (p * (1 + r * (t ? 1 : 0)) * (q - 1)) / r) / q;
    }, [undefined, undefined, 0, 0, 0]);
  },
  NPER(rate, payment, pv, fvArg, type) {
    return withNums([rate, payment, pv, fvArg, type], 5, (r, p, v, f, t) => {
      if (r === 0) return p === 0 ? NUM : -(v + f) / p;
      const k = p * (1 + r * (t ? 1 : 0));
      const x = (k - f * r) / (k + v * r);
      return x <= 0 ? NUM : Math.log(x) / Math.log(1 + r);
    }, [undefined, undefined, undefined, 0, 0]);
  },
  RATE(nper, payment, pv, fvArg, type, guess) {
    return withNums([nper, payment, pv, fvArg, type, guess], 6, (n, p, v, f, t, g) => {
      const r = solve((x) => (Math.abs(x) < 1e-12 ? v + p * n + f : v * (1 + x) ** n + (p * (1 + x * (t ? 1 : 0)) * ((1 + x) ** n - 1)) / x + f), g);
      return r === null ? NUM : r;
    }, [undefined, undefined, undefined, 0, 0, 0.1]);
  },
  IPMT(rate, per, nper, pv, fvArg, type) { return withNums([rate, per, nper, pv, fvArg, type], 6, (r, k, n, v, f, t) => (k < 1 || k > n ? NUM : ipmt(r, k, n, v, f, t ? 1 : 0)), [undefined, undefined, undefined, undefined, 0, 0]); },
  PPMT(rate, per, nper, pv, fvArg, type) { return withNums([rate, per, nper, pv, fvArg, type], 6, (r, k, n, v, f, t) => (k < 1 || k > n ? NUM : pmt(r, n, v, f, t ? 1 : 0) - ipmt(r, k, n, v, f, t ? 1 : 0)), [undefined, undefined, undefined, undefined, 0, 0]); },
  NPV(rate, ...values) { const r = num(rate); if (typeof r !== 'number') return r; const n = numbers(values); if (typeof n === 'string') return n; return r === -1 ? DIV0 : npvOf(r, n); },
  IRR(values, guess) {
    const g = optNum(guess, 0.1); if (typeof g !== 'number') return g;
    const n = numbers([values]); if (typeof n === 'string') return n;
    if (!n.some((x) => x > 0) || !n.some((x) => x < 0)) return NUM;
    const r = solve((x) => { let t = 0; for (let i = 0; i < n.length; i++) t += n[i] / (1 + x) ** i; return t; }, g);
    return r === null ? NUM : r;
  },
};
// Excel's newer names for the same functions.
Object.assign(EXCEL, {
  'STDEV.S': EXCEL.STDEV, 'STDEV.P': EXCEL.STDEVP, 'VAR.S': EXCEL.VAR, 'VAR.P': EXCEL.VARP, 'MODE.SNGL': EXCEL.MODE, 'RANK.EQ': EXCEL.RANK,
  'PERCENTILE.INC': EXCEL.PERCENTILE, 'QUARTILE.INC': EXCEL.QUARTILE,
});

/** Engine functions that Excel also knows under a name with a dot. */
export const DOTTED_ALIASES: Record<string, string> = {
  'COVARIANCE.P': 'COVARIANCE_P', 'COVARIANCE.S': 'COVARIANCE_S', 'NORM.DIST': 'NORM_DIST', 'NORM.INV': 'NORM_INV', 'NORM.S.DIST': 'NORM_S_DIST', 'NORM.S.INV': 'NORM_S_INV',
  'T.DIST': 'T_DIST', 'T.DIST.2T': 'T_DIST_2T', 'T.DIST.RT': 'T_DIST_RT', 'T.INV': 'T_INV', 'T.INV.2T': 'T_INV_2T', 'T.TEST': 'T_TEST', 'F.DIST': 'F_DIST', 'F.DIST.RT': 'F_DIST_RT',
  'BINOM.DIST': 'BINOM_DIST', 'BINOM.INV': 'BINOM_INV', 'POISSON.DIST': 'POISSON_DIST', 'EXPON.DIST': 'EXPON_DIST', 'WEIBULL.DIST': 'WEIBULL_DIST', 'LOGNORM.DIST': 'LOGNORM_DIST', 'LOGNORM.INV': 'LOGNORM_INV',
  'CONFIDENCE.NORM': 'CONFIDENCE_NORM', 'NEGBINOM.DIST': 'NEGBINOM_DIST', 'PERCENTRANK.INC': 'PERCENTRANK_INC', 'PERCENTRANK.EXC': 'PERCENTRANK_EXC', 'SKEW.P': 'SKEW_P', 'Z.TEST': 'Z_TEST',
  PERCENTRANK: 'PERCENTRANK_INC', COVAR: 'COVARIANCE_P', POISSON: 'POISSON_DIST', NORMDIST: 'NORM_DIST', NORMINV: 'NORM_INV', NORMSDIST: 'NORM_S_DIST', NORMSINV: 'NORM_S_INV',
};

/* ------------------------------------ the formula runtime ------------------------------------ */

/** Would the grid read this text as something other than text (a number, a date, TRUE)? */
export function readsAsValue(s: string): boolean {
  const t = s.trim();
  if (t === '') return false;
  if (s[0] === "'") return true;
  if (isFinite(Number(t))) return true;
  if (/^(true|false)$/i.test(t)) return true;
  if (parseNumberText(t) !== null) return true;
  return /^\d{1,4}[-/.]\d{1,2}([-/.]\d{1,4})?(\s|$)/.test(t) || /^\d{1,2}:\d{2}/.test(t) || /^\d+\s*%$/.test(t) || parseDateText(t) !== null;
}

export interface Runtime {
  op: (a: Arg, op: string, b: Arg) => unknown; neg: (a: Arg) => unknown; pos: (a: Arg) => unknown; pct: (a: Arg) => unknown;
  arr: (rows: unknown[][]) => unknown; top: (v: Arg, kind: string) => unknown;
}
/**
 * `cellFormat` reports the number format of the cell being calculated (so a date result keeps a
 * format the user chose). `result` is told what goes into the cell and whether it is kept as text.
 */
export function makeRuntime(host: { cellFormat?: () => string | undefined; result?: (asText: boolean, value: unknown) => void } = {}): Runtime {
  const done = (asText: boolean, value: unknown) => { host.result?.(asText, value); return value; };
  return {
    op: (a, op, b) => broadcast(a, b, (x, y) => scalarOp(x, op, y)),
    neg: (a) => broadcast(a, 0, (x) => { if (isError(x)) return x; const n = toNumber(x); return typeof n === 'number' ? (n === 0 ? 0 : -n) : n; }),
    pos: (a) => (isMulti(a) ? a : first(a)),
    pct: (a) => broadcast(a, 0, (x) => { if (isError(x)) return x; const n = toNumber(x); return typeof n === 'number' ? tidy(n / 100) : n; }),
    arr: (rows) => rows,
    top(value, kind) {
      let v: unknown = value;
      if (isRange(v) && !isMulti(v)) { v = first(v); if (v === null) v = 0; }
      if (v === undefined || v === null) v = 0;
      if (Array.isArray(v) || isRange(v)) return done(false, isRange(v) ? grid(v) : v);
      if (typeof v === 'number') {
        if (!isFinite(v)) return done(false, NUM);
        if (kind === 'date' || kind === 'datetime') {
          const fa = host.cellFormat?.();
          if ((!fa || fa === 'General' || fa === '@') && v >= 0 && v < 2958466) return done(false, serialText(v, kind === 'datetime'));
        }
        return done(false, v);
      }
      // Text that the grid would read as a number or a date is marked as text, as Excel keeps it.
      if (typeof v === 'string' && kind !== 'native' && !isError(v) && readsAsValue(v)) return done(true, `'${v}`);
      return done(false, v);
    },
  };
}
