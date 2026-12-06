/**
 * Puts Excel's formula rules into the grid.
 *
 * The engine (Luckysheet 2.1.13) has its own formula compiler and about 370 functions, but
 * running them against Excel's documented results showed faults that change answers: a percent
 * sign, a negative operand or an empty argument broke a formula; dates built with DATE() could
 * not be subtracted or passed to NETWORKDAYS or DATEDIF; TIME, WORKDAY, VLOOKUP's wildcards,
 * criteria such as "<>East", STDEV, RANK, the finance functions and more were wrong or missing.
 *
 * Two things are installed here:
 *  1. The formula compiler in formula-parse.ts replaces the engine's (operators, empty
 *     arguments, names with a dot, defined names).
 *  2. The functions in formula-fns.ts replace or add to the engine's table.
 * `sheet-functions.test.ts` runs the most used Excel functions through the engine and compares
 * each result with the value Excel gives.
 */
import { DOTTED_ALIASES, EXCEL, NA, REF, VALUE, first, flat, grid, isError, lookupIndex, makeRuntime, meets, serialOf, serialText } from './formula-fns';
import { cleanRef, compileFormula, compileNode, parseFormula } from './formula-parse';

export { flat, grid, meets };
type Arg = any;

/** DATE(year, month, day) as date text "YYYY-MM-DD". Out-of-range months and days roll over as in Excel. */
export function dateText(year: unknown, month: unknown, day: unknown): string {
  const r = EXCEL.DATE(year, month, day);
  return typeof r === 'number' ? serialText(r) : String(r);
}
export { lookupIndex, serialOf };

/* ------------------------------------ defined names ------------------------------------ */

let definedNames: Record<string, string> = {};
/** Names a formula may use for a range, e.g. { TaxRate: "Sheet1!$B$1" }. Replaces the previous set. */
export function setDefinedNames(names: Record<string, string> | null | undefined) {
  definedNames = {};
  for (const [k, v] of Object.entries(names ?? {})) if (k && typeof v === 'string' && v) definedNames[k.toUpperCase()] = v.replace(/^=/, '');
}
export const definedNamesNow = () => ({ ...definedNames });
/** Excel's rule for a name: starts with a letter or underscore, no spaces, and is not a cell address. */
export function validName(name: string): boolean {
  return /^[A-Za-z_\\][A-Za-z0-9_.\\]{0,254}$/.test(name) && !/^[A-Za-z]{1,3}\$?[0-9]{1,7}$/.test(name) && !/^(true|false|r|c)$/i.test(name);
}

/* ------------------------------------ functions that read the sheet ------------------------------------ */

const colName = (c: number): string => { let s = ''; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const colIndex = (name: string) => { let c = 0; for (const ch of name.toUpperCase()) c = c * 26 + (ch.charCodeAt(0) - 64); return c - 1; };
const sheetPrefix = (name: string | undefined) => (name ? `'${String(name).replace(/'/g, "''")}'!` : '');

function sheetFunctions(target: any): Record<string, (...a: Arg[]) => unknown> {
  const read = (ref: string) => {
    const f = target.luckysheet_getcelldata;
    if (typeof f !== 'function') return REF;
    const r = f(ref);
    return r && !Array.isArray(r) && r.startCell !== undefined ? r : REF;
  };
  return {
    INDIRECT(text) {
      const t = first(text);
      if (isError(t)) return t;
      let ref = String(t ?? '').trim();
      if (!ref) return REF;
      if (definedNames[ref.toUpperCase()]) ref = definedNames[ref.toUpperCase()];
      if (!/^(?:(?:'(?:[^']|'')+'|[^!']+)!)?\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?$/.test(ref) && !/^(?:.+!)?(\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)$/.test(ref)) return REF;
      return read(cleanRef(ref));
    },
    OFFSET(reference, rows, cols, height, width) {
      if (!reference || typeof reference !== 'object' || reference.startCell === undefined) return VALUE;
      const m = /^([A-Za-z]+)(\d+)$/.exec(String(reference.startCell).replace(/\$/g, ''));
      if (!m) return VALUE;
      const nums = [rows, cols, height, width].map((a) => (a === undefined ? undefined : Number(first(a) ?? 0)));
      if (nums.some((n) => n !== undefined && !isFinite(n))) return VALUE;
      const r = Number(m[2]) - 1 + Math.trunc(nums[0] ?? 0); const c = colIndex(m[1]) + Math.trunc(nums[1] ?? 0);
      const h = Math.trunc(nums[2] ?? reference.rowl ?? 1); const w = Math.trunc(nums[3] ?? reference.coll ?? 1);
      if (r < 0 || c < 0 || h < 1 || w < 1) return REF;
      const a = `${colName(c)}${r + 1}`;
      return read(`${sheetPrefix(reference.sheetName)}${h === 1 && w === 1 ? a : `${a}:${colName(c + w - 1)}${r + h}`}`);
    },
  };
}

const OWN = new Set([...Object.keys(EXCEL), 'INDIRECT', 'OFFSET']);
export const isOwnFunction = (name: string) => OWN.has(name);
/** The functions added to the engine's own list, for the help text. */
export const ADDED = EXCEL;

/** Install the replacements and additions on the engine's function table (once). Returns false while the table does not exist yet. */
export function patchFunctions(target: any): boolean {
  const table = target?.luckysheet_function;
  if (!table || typeof table !== 'object') return false;
  if (table.__devvy) return true;
  const put = (name: string, f: (...a: Arg[]) => unknown) => {
    const was = table[name];
    table[name] = was && typeof was === 'object' ? { ...was, m: [0, 255], f } : { n: name, t: 0, d: '', a: '', m: [0, 255], p: [], f };
  };
  for (const [name, f] of Object.entries(EXCEL)) put(name, f);
  for (const [name, f] of Object.entries(sheetFunctions(target))) put(name, f);
  for (const [alias, native] of Object.entries(DOTTED_ALIASES)) if (!table[alias] && table[native]) table[alias] = table[native];
  Object.defineProperty(table, '__devvy', { value: true, enumerable: false });
  return true;
}

/* ------------------------------------ copying the grid ------------------------------------ */

function cloneValue(v: any): any {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) { const n = v.length; const out = new Array(n); for (let i = 0; i < n; i++) out[i] = cloneValue(v[i]); return out; }
  const out: Record<string, unknown> = {};
  for (const k in v) { const x = v[k]; if (x !== undefined) out[k] = x !== null && typeof x === 'object' ? cloneValue(x) : x; }
  return out;
}
/** A deep copy of a sheet's rows of cells (what the engine takes before it changes anything, for undo). */
export function cloneGrid<T>(data: T): T {
  if (!Array.isArray(data)) return cloneValue(data);
  const rows = data.length;
  const out = new Array(rows);
  for (let r = 0; r < rows; r++) {
    const row = data[r];
    if (!Array.isArray(row)) { out[r] = cloneValue(row); continue; }
    const n = row.length; const copy = new Array(n);
    for (let c = 0; c < n; c++) {
      const cell = row[c];
      if (cell === null || typeof cell !== 'object') { copy[c] = cell; continue; }
      const o: Record<string, unknown> = {};
      for (const k in cell) { const x = cell[k]; if (x !== undefined) o[k] = x !== null && typeof x === 'object' ? cloneValue(x) : x; }
      copy[c] = o;
    }
    out[r] = copy;
  }
  return out as unknown as T;
}

/* ------------------------------------ the compiler ------------------------------------ */

function currentCell(target: any): any {
  try {
    const r = target.luckysheetCurrentRow; const c = target.luckysheetCurrentColumn;
    if (r === null || r === undefined || c === null || c === undefined) return null;
    const idx = target.luckysheetCurrentIndex;
    const files = target.luckysheet?.getluckysheetfile?.();
    const file = Array.isArray(files) ? (files.find((f: any) => String(f.index) === String(idx)) ?? files.find((f: any) => Number(f.status) === 1)) : null;
    return file?.data?.[r]?.[c] ?? null;
  } catch { return null; }
}

/**
 * A cell whose formula gave text that reads as a number ("007") is marked as text by the engine,
 * and the engine keeps that mark when the formula later gives a number. Clear the mark and put
 * the value in again once the engine has finished the calculation in progress.
 */
const fixes: { index: unknown; r: number; c: number; value: unknown }[] = [];
let fixTimer: ReturnType<typeof setTimeout> | null = null;
function flushFixes(target: any) {
  fixTimer = null;
  const list = fixes.splice(0);
  let changed = false;
  try {
    const files = target.luckysheet?.getluckysheetfile?.();
    if (!Array.isArray(files)) return;
    for (const fix of list) {
      const file = files.find((f: any) => String(f.index) === String(fix.index));
      const cell = file?.data?.[fix.r]?.[fix.c];
      if (!cell || typeof cell !== 'object' || !cell.qp || typeof cell.f !== 'string') continue;
      delete cell.qp;
      if (cell.ct?.fa === '@') delete cell.ct;
      target.luckysheet.setcellvalue(fix.r, fix.c, file.data, fix.value);
      changed = true;
    }
    if (changed) target.luckysheet.refresh?.();
  } catch { /* the grid was destroyed meanwhile */ }
}

function installRuntime(target: any) {
  if (target.luckysheet_dv) return;
  target.luckysheet_dv = makeRuntime({
    cellFormat: () => currentCell(target)?.ct?.fa,
    result: (asText, value) => {
      if (asText) return;
      const cell = currentCell(target);
      if (!cell || typeof cell !== 'object' || !cell.qp) return;
      fixes.push({ index: target.luckysheetCurrentIndex, r: target.luckysheetCurrentRow, c: target.luckysheetCurrentColumn, value });
      if (!fixTimer) fixTimer = setTimeout(() => flushFixes(target), 0);
    },
  });
  target.luckysheet_dv_clone = cloneGrid;
  target.luckysheet_dv_name = (token: unknown) => { const hit = typeof token === 'string' ? definedNames[token.trim().toUpperCase()] : undefined; return hit ? cleanRef(hit) : null; };
  target.luckysheet_dv_compile = (text: unknown, onRef?: unknown) => {
    if (text === null || text === undefined) return '';
    return compileFormula(String(text), { names: definedNames, own: isOwnFunction, onRef: typeof onRef === 'function' ? (onRef as (r: string) => void) : undefined });
  };
}

/**
 * The engine's compiler is private to its script, so the script is given two small edits when
 * it is loaded (see `patchEngineSource`): its compiler asks `luckysheet_dv_compile` first.
 */
const PATCHES: [string, string][] = [
  ['functionParserExe:function(e){return this.functionParser(e)}', 'functionParserExe:function(e){return window.luckysheet_dv_compile?window.luckysheet_dv_compile(e):this.functionParser(e)}'],
  ['functionParser:function(e,t){if(null==this.operatorjson)', 'functionParser:function(e,t){if(window.luckysheet_dv_compile)return window.luckysheet_dv_compile(e,t);if(null==this.operatorjson)'],
  // Which cells a formula depends on is worked out from its text: let a defined name stand for its range there too.
  ['getcellrange:function(e,t){if(null!=e&&0!=e.length){', 'getcellrange:function(e,t){if(window.luckysheet_dv_name&&null!=e){var __n=window.luckysheet_dv_name(e);if(__n)e=__n}if(null!=e&&0!=e.length){'],
  // Before every edit the engine deep-copies the whole sheet with a generic copier (and, in a browser, sends a second copy
  // through a worker after every edit). On a large sheet that is most of the time an edit takes: use a copier made for cells.
  ['deepCopyFlowData:function(e){return this.deepCopyFlowDataState?', 'deepCopyFlowData:function(e){if(window.luckysheet_dv_clone)return window.luckysheet_dv_clone(null==e?ga.flowdata:e);return this.deepCopyFlowDataState?'],
  ['webWorkerFlowDataCache:function(e){var t=this;try{', 'webWorkerFlowDataCache:function(e){if(window.luckysheet_dv_clone)return;var t=this;try{'],
  ['var m=h.data;u&&(m=$.extend(!0,[],h.data)),0==m.length', 'var m=h.data;u&&(m=window.luckysheet_dv_clone?window.luckysheet_dv_clone(h.data):$.extend(!0,[],h.data)),0==m.length'],
];
/** The engine's script with its formula compiler routed through ours. Null when this is not the script the edits were written for. */
export function patchEngineSource(source: string): string | null {
  let out = source;
  for (const [from, to] of PATCHES) { if (out.split(from).length !== 2) return null; out = out.replace(from, () => to); }
  return out;
}
export const compilerInstalled = (target: any) => typeof target?.luckysheet_dv_compile === 'function';

/**
 * The engine publishes its function table as a global the first time it calculates, which is
 * while it builds the first workbook, before anything else gets a turn. Catch that moment so
 * the replacements are in place for the very first calculation.
 */
export function watchFunctionTable(target: any) {
  if (!target) return;
  installRuntime(target);
  if (patchFunctions(target)) return;
  const d = Object.getOwnPropertyDescriptor(target, 'luckysheet_function');
  if (d && (d.get || d.set)) return;
  let table: unknown;
  try {
    Object.defineProperty(target, 'luckysheet_function', {
      configurable: true, enumerable: true,
      get() { return table; },
      set(v) { table = v; patchFunctions(target); },
    });
  } catch { /* patched after the first create instead */ }
}

/** A formula's value, worked out without a grid from a function that reads ranges. Used by tests and by features that calculate off-screen. */
export function evaluateFormula(text: string, read: (ref: string) => unknown, names: Record<string, string> = {}): unknown {
  const upper: Record<string, string> = {};
  for (const [k, v] of Object.entries(names)) upper[k.toUpperCase()] = v;
  const body = compileNode(parseFormula(text), { names: upper, own: () => true });
  const table: Record<string, { f: (...a: Arg[]) => unknown }> = {};
  for (const [name, f] of Object.entries(EXCEL)) table[name] = { f };
  const run = new Function('luckysheet_function', 'luckysheet_getcelldata', 'luckysheet_dv', `return ${body}`);
  const rt = makeRuntime();
  const v = run(new Proxy(table, { get: (t, k: string) => t[k] ?? { f: () => '#NAME?' } }), read, rt);
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? first(v) : v;
}
export { NA };
