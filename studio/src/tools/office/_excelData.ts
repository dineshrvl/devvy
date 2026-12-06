/** Table operations on grids of SheetJS cells: append, split, de-duplicate, clean, pivot, unpivot, transpose, compare. */
import { detectCell, formatCell, isDateCell, type Cell, type Cells, type Detect, type Mark, type XLSXT } from './_excel';

const text = (c: Cell | undefined): string => (c == null || c.v == null ? '' : c.t === 'b' ? (c.v ? 'TRUE' : 'FALSE') : String(c.v));
const S = (v: string): Cell => ({ t: 's', v });
const N = (v: number): Cell => ({ t: 'n', v });
const copy = (c: Cell | undefined): Cell | undefined => (c ? { t: c.t, v: c.v, ...(c.z ? { z: c.z } : {}) } : undefined);
const emptyRow = (r: (Cell | undefined)[]) => r.every((c) => !c || text(c).trim() === '');
export const widthOf = (cells: Cells) => cells.reduce((m, r) => Math.max(m, r.length), 0);
export const colLetter = (i: number) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

/** Column names: the header row's text, or the column letters when there is no header row. */
export function columnNames(cells: Cells, header: boolean): string[] {
  return Array.from({ length: widthOf(cells) }, (_, i) => (header ? text(cells[0]?.[i]).trim() : '') || (header ? `Column ${colLetter(i)}` : colLetter(i)));
}
/** A column given as its header text, its letter (A, B, AA) or its number counting from 1. */
export function findColumn(spec: string, names: string[]): number {
  const s = String(spec ?? '').trim();
  if (!s) throw new Error('Enter a column: its header text, its letter (A, B, C) or its number.');
  const byName = names.findIndex((n) => n.toLowerCase() === s.toLowerCase());
  if (byName >= 0) return byName;
  if (/^[A-Za-z]{1,3}$/.test(s)) { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; if (n <= names.length) return n - 1; }
  if (/^\d+$/.test(s) && +s >= 1 && +s <= names.length) return +s - 1;
  throw new Error(`There is no column "${s}". Columns: ${names.slice(0, 30).join(', ')}${names.length > 30 ? ' ...' : ''}.`);
}
export const findColumns = (spec: string, names: string[]): number[] => String(spec ?? '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean).map((s) => findColumn(s, names));

/** Stack tables under one header. Columns are matched by header text (case and outer spaces ignored); a column missing from a table is left empty there. */
export function appendTables(tables: { source: string; cells: Cells }[], o: { header: boolean; sourceColumn?: string }): { cells: Cells; columns: string[]; rows: number[] } {
  const columns: string[] = [], keys: string[] = [];
  const out: Cells = [];
  const sources: string[] = [];
  const counts: number[] = [];
  for (const t of tables) {
    const body = (o.header ? t.cells.slice(1) : t.cells).filter((r) => !emptyRow(r));
    const names = columnNames(t.cells, o.header);
    const map = names.map((n, i) => {
      const k = o.header ? n.trim().toLowerCase() : String(i);
      let at = keys.indexOf(k);
      if (at < 0) { keys.push(k); columns.push(n); at = keys.length - 1; }
      return at;
    });
    for (const r of body) {
      const row: (Cell | undefined)[] = [];
      r.forEach((c, i) => { if (c && map[i] != null) row[map[i]] = copy(c); });
      out.push(row);
      sources.push(t.source);
    }
    counts.push(body.length);
  }
  const width = columns.length;
  const rows: Cells = out.map((r, n) => { const full = Array.from({ length: width }, (_, i) => r[i]); return o.sourceColumn ? [S(sources[n]), ...full] : full; });
  const head = o.sourceColumn ? [o.sourceColumn, ...columns] : columns;
  return { cells: o.header ? [head.map(S), ...rows] : rows, columns: head, rows: counts };
}

export function splitByColumn(cells: Cells, col: number, header: boolean): { key: string; cells: Cells }[] {
  const groups = new Map<string, Cells>();
  for (const r of header ? cells.slice(1) : cells) {
    if (emptyRow(r)) continue;
    const key = text(r[col]).trim() || '(blank)';
    if (!groups.has(key)) groups.set(key, header ? [cells[0].map(copy)] : []);
    groups.get(key)!.push(r.map(copy));
  }
  return [...groups].map(([key, c]) => ({ key, cells: c }));
}
export function splitByRows(cells: Cells, size: number, header: boolean): Cells[] {
  const body = header ? cells.slice(1) : cells, out: Cells[] = [];
  const n = Math.max(1, Math.floor(size));
  for (let i = 0; i < body.length; i += n) out.push([...(header ? [cells[0].map(copy)] : []), ...body.slice(i, i + n).map((r) => r.map(copy))]);
  return out;
}

export function removeDuplicates(cells: Cells, cols: number[], o: { header: boolean; ignoreCase?: boolean; trim?: boolean; keep?: 'first' | 'last' }): { cells: Cells; removed: number[] } {
  const start = o.header ? 1 : 0;
  const keyOf = (r: (Cell | undefined)[]) => (cols.length ? cols : r.map((_, i) => i)).map((i) => { let s = text(r[i]); if (o.trim !== false) s = s.trim(); return o.ignoreCase ? s.toLowerCase() : s; }).join('\u0001').replace(/\u0001+$/, '');
  const order = cells.map((_, i) => i).slice(start);
  if (o.keep === 'last') order.reverse();
  const seen = new Set<string>(), drop = new Set<number>();
  for (const i of order) { const k = keyOf(cells[i]); if (seen.has(k)) drop.add(i); else seen.add(k); }
  return { cells: cells.filter((_, i) => !drop.has(i)), removed: [...drop].sort((a, b) => a - b).map((i) => i + 1) };
}

export interface CleanOpts { trim?: boolean; numbers?: boolean; dates?: 'off' | 'iso' | 'dmy' | 'mdy'; emptyRows?: boolean; emptyColumns?: boolean; header?: boolean; invisible?: boolean }
export interface CleanStats { trimmed: number; numbers: number; dates: number; rows: number; columns: number; invisible: number }
export function cleanCells(X: XLSXT, cells: Cells, o: CleanOpts): { cells: Cells; stats: CleanStats } {
  const stats: CleanStats = { trimmed: 0, numbers: 0, dates: 0, rows: 0, columns: 0, invisible: 0 };
  const detect: Detect = { numbers: !!o.numbers, booleans: false, dates: !!o.dates && o.dates !== 'off', dayFirst: o.dates === 'dmy' ? true : o.dates === 'mdy' ? false : undefined };
  let out: Cells = cells.map((r, ri) => r.map((c) => {
    if (!c || c.t !== 's') return c;
    let v = String(c.v);
    if (o.invisible !== false) { const w = v.replace(/[​-‍⁠﻿­]|[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/ /g, ' '); if (w !== v) { stats.invisible++; v = w; } }
    if (o.trim !== false) { const w = v.replace(/[ \t]+/g, ' ').replace(/^\s+|\s+$/g, ''); if (w !== v) { stats.trimmed++; v = w; } }
    if (!v) return undefined;
    if ((detect.numbers || detect.dates) && !(o.header !== false && ri === 0)) {
      const d = detectCell(v, detect);
      if (d && d.t === 'n') { if (d.z && X.SSF.is_date(String(d.z))) stats.dates++; else stats.numbers++; return d; }
    }
    return { ...c, v, w: undefined };
  }));
  if (o.emptyRows !== false) { const n = out.length; out = out.filter((r) => !emptyRow(r)); stats.rows = n - out.length; }
  if (o.emptyColumns !== false) {
    const w = widthOf(out);
    const keep = Array.from({ length: w }, (_, i) => out.some((r) => r[i] && text(r[i]).trim() !== ''));
    stats.columns = keep.filter((k) => !k).length;
    if (stats.columns) out = out.map((r) => keep.map((k, i) => (k ? r[i] : null)).filter((v) => v !== null) as (Cell | undefined)[]);
  }
  return { cells: out, stats };
}

export const transpose = (cells: Cells): Cells => Array.from({ length: widthOf(cells) }, (_, c) => cells.map((r) => copy(r[c])));

/** Wide to long: keep the id columns, and turn every other column into a (name, value) pair of rows. */
export function unpivot(cells: Cells, idCols: number[], o: { variable?: string; value?: string; skipEmpty?: boolean } = {}): Cells {
  const names = columnNames(cells, true);
  const others = names.map((_, i) => i).filter((i) => !idCols.includes(i));
  const out: Cells = [[...idCols.map((i) => S(names[i])), S(o.variable || 'Attribute'), S(o.value || 'Value')]];
  for (const r of cells.slice(1)) {
    if (emptyRow(r)) continue;
    for (const c of others) { if (o.skipEmpty !== false && (!r[c] || text(r[c]) === '')) continue; out.push([...idCols.map((i) => copy(r[i])), S(names[c]), copy(r[c])]); }
  }
  return out;
}

export type Agg = 'sum' | 'count' | 'average' | 'min' | 'max' | 'distinct' | 'first';
/** Long to wide: one row per distinct value of the row fields, one column per distinct value of the column field. */
export function pivot(X: XLSXT, cells: Cells, rowCols: number[], colCol: number | null, valCol: number, agg: Agg, totals = true): Cells {
  const names = columnNames(cells, true);
  const rowKeys = new Map<string, (Cell | undefined)[]>(), colKeys = new Map<string, Cell | undefined>();
  const buckets = new Map<string, Cell[]>();
  for (const r of cells.slice(1)) {
    if (emptyRow(r)) continue;
    const rk = rowCols.map((i) => text(r[i])).join('\u0001'), ck = colCol == null ? '' : formatCell(X, r[colCol]);
    if (!rowKeys.has(rk)) rowKeys.set(rk, rowCols.map((i) => copy(r[i])));
    if (!colKeys.has(ck)) colKeys.set(ck, colCol == null ? undefined : copy(r[colCol]));
    const k = `${rk}\u0002${ck}`;
    if (r[valCol] && text(r[valCol]) !== '') (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(r[valCol]!);
  }
  const z = cells.slice(1).map((r) => r[valCol]).find((c) => c && c.t === 'n' && c.z && !isDateCell(X, c))?.z;
  const calc = (list: Cell[]): Cell | undefined => {
    if (agg === 'count') return N(list.length);
    if (agg === 'distinct') return N(new Set(list.map(text)).size);
    if (!list.length) return undefined;
    if (agg === 'first') return copy(list[0]);
    const nums = list.filter((c) => c.t === 'n').map((c) => c.v as number);
    if (!nums.length) return undefined;
    const v = agg === 'sum' ? nums.reduce((a, b) => a + b, 0) : agg === 'average' ? nums.reduce((a, b) => a + b, 0) / nums.length : agg === 'min' ? Math.min(...nums) : Math.max(...nums);
    return { t: 'n', v: Math.round(v * 1e10) / 1e10, ...(z && agg !== 'average' ? { z } : {}) };
  };
  const cks = [...colKeys.keys()];
  const label = `${agg === 'distinct' ? 'Distinct count' : agg[0].toUpperCase() + agg.slice(1)} of ${names[valCol]}`;
  const head: (Cell | undefined)[] = [...rowCols.map((i) => S(names[i])), ...(colCol == null ? [S(label)] : cks.map((k) => (colKeys.get(k) && text(colKeys.get(k)) !== '' ? copy(colKeys.get(k)) : S('(blank)')))), ...(totals && colCol != null ? [S('Total')] : [])];
  const out: Cells = [head];
  const all = (pred: (k: string) => boolean) => calc([...buckets].filter(([k]) => pred(k)).flatMap(([, v]) => v));
  for (const [rk, idCells] of rowKeys) {
    out.push([...idCells, ...cks.map((ck) => calc(buckets.get(`${rk}\u0002${ck}`) ?? [])), ...(totals && colCol != null ? [all((k) => k.startsWith(`${rk}\u0002`))] : [])]);
  }
  if (totals && agg !== 'first') out.push([S('Total'), ...rowCols.slice(1).map(() => undefined), ...cks.map((ck) => all((k) => k.endsWith(`\u0002${ck}`))), ...(colCol != null ? [all(() => true)] : [])]);
  return out;
}

export interface Diff { sheet: string; cell: string; kind: 'changed' | 'added' | 'removed'; before: string; after: string; row?: string }
export interface SheetDiff { cells: Cells; marks: Record<string, Mark>; diffs: Diff[] }
const same = (a: Cell | undefined, b: Cell | undefined, byFormula: boolean) => {
  if (byFormula && (a?.f || b?.f)) return (a?.f ?? '') === (b?.f ?? '');
  const ta = text(a), tb = text(b);
  if (ta === tb) return true;
  return a?.t === 'n' && b?.t === 'n' && Math.abs((a.v as number) - (b.v as number)) <= 1e-9 * Math.max(1, Math.abs(a.v as number));
};
/**
 * Compare two versions of a sheet. Without a key column cells are compared by position. With one, rows are
 * matched by the key's value and columns by header text, so inserted or re-ordered rows do not show as changes.
 * The returned grid is the new version, with deleted values written back so they can be highlighted.
 */
export function compareSheets(X: XLSXT, sheet: string, a: Cells, b: Cells, o: { key?: number | null; formulas?: boolean } = {}): SheetDiff {
  const marks: Record<string, Mark> = {}, diffs: Diff[] = [];
  const ref = (r: number, c: number) => `${colLetter(c)}${r + 1}`;
  const show = (c: Cell | undefined) => (o.formulas && c?.f ? `=${c.f}` : formatCell(X, c));
  const out: Cells = b.map((r) => r.map((c) => (c ? { ...c } : undefined)));
  const note = (r: number, c: number, kind: Diff['kind'], before: Cell | undefined, after: Cell | undefined, row?: string) => {
    marks[ref(r, c)] = kind;
    diffs.push({ sheet, cell: ref(r, c), kind, before: show(before), after: show(after), row });
  };
  if (o.key == null) {
    const rows = Math.max(a.length, b.length), cols = Math.max(widthOf(a), widthOf(b));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = a[r]?.[c], y = b[r]?.[c];
      if (same(x, y, !!o.formulas)) continue;
      if (!x || text(x) === '') note(r, c, 'added', x, y);
      else if (!y || text(y) === '') { (out[r] ??= [])[c] = copy(x); note(r, c, 'removed', x, y); }
      else note(r, c, 'changed', x, y);
    }
    for (let r = 0; r < out.length; r++) out[r] ??= [];
    return { cells: out, marks, diffs };
  }
  const an = columnNames(a, true), bn = columnNames(b, true);
  const keyName = bn[o.key] ?? '';
  const aKey = an.findIndex((n) => n.toLowerCase() === keyName.toLowerCase());
  if (aKey < 0) throw new Error(`The key column "${keyName}" is not in sheet "${sheet}" of the first workbook.`);
  const colMap = bn.map((n) => an.findIndex((m) => m.toLowerCase() === n.toLowerCase()));
  bn.forEach((n, c) => { if (colMap[c] < 0) note(0, c, 'added', undefined, b[0]?.[c], '(header)'); });
  const index = new Map<string, number>();
  a.slice(1).forEach((r, i) => { const k = text(r[aKey]).trim(); if (k && !index.has(k)) index.set(k, i + 1); });
  const used = new Set<number>();
  for (let r = 1; r < b.length; r++) {
    if (emptyRow(b[r])) continue;
    const k = text(b[r][o.key]).trim();
    const ar = index.get(k);
    if (ar == null || used.has(ar)) { b[r].forEach((c, ci) => { if (c && text(c) !== '') note(r, ci, 'added', undefined, c, k); }); continue; }
    used.add(ar);
    for (let c = 0; c < bn.length; c++) {
      if (colMap[c] < 0) continue;
      const x = a[ar][colMap[c]], y = b[r][c];
      if (same(x, y, !!o.formulas)) continue;
      if (!y || text(y) === '') { out[r][c] = copy(x); note(r, c, 'removed', x, y, k); }
      else note(r, c, !x || text(x) === '' ? 'added' : 'changed', x, y, k);
    }
  }
  for (let ar = 1; ar < a.length; ar++) {
    if (used.has(ar) || emptyRow(a[ar])) continue;
    const r = out.length;
    out.push(bn.map((_, c) => (colMap[c] >= 0 ? copy(a[ar][colMap[c]]) : undefined)));
    out[r].forEach((c, ci) => { if (c) note(r, ci, 'removed', c, undefined, text(a[ar][aKey])); });
  }
  an.forEach((n, c) => { if (!bn.some((m) => m.toLowerCase() === n.toLowerCase())) diffs.push({ sheet, cell: `${colLetter(c)}1`, kind: 'removed', before: n, after: '', row: '(header: column only in the first workbook)' }); });
  return { cells: out, marks, diffs };
}
