/**
 * Data Profiler: per-column statistics and a correlation matrix for a table, in plain TypeScript so it
 * runs anywhere (browser, worker, tests) with no Python. Plain data in, plain data out.
 *
 * Conventions follow pandas' describe() and corr() so the numbers match what an analyst would get there:
 * the standard deviation is the sample one (n - 1), quartiles interpolate linearly between the two
 * nearest values, and correlation is Pearson's over the rows where both columns have a number.
 * Missing cells are the empty ones and the usual missing tokens (NA, N/A, null, NaN, None, -); they are
 * left out of every statistic and counted in "missing".
 */
import { cellType, isMissing, missingSet, toNumber, type ColumnType, type Table } from './_csv';
import { histogram } from './_chart';
import { toTime } from './_grid';

export interface TopValue { value: string; count: number }
export interface ColumnProfile {
  name: string;
  type: ColumnType;
  /** Cells with a value. */
  count: number;
  missing: number;
  /** Share of rows that are missing, 0 to 100. */
  missingPct: number;
  distinct: number;
  /** Numbers (integer and number columns): */
  min?: number; max?: number; mean?: number; median?: number; std?: number; p25?: number; p75?: number; sum?: number; zeros?: number; negatives?: number;
  /** Dates: the earliest and latest as ISO dates. Text: the shortest and longest length. */
  first?: string; last?: string;
  minLength?: number; maxLength?: number; meanLength?: number;
  top: TopValue[];
  /** Numbers and dates: counts per range. Dates use epoch milliseconds for the edges. */
  histogram?: { edges: number[]; counts: number[]; labels: string[] };
  /** Cells that do not match the column's type (a "number" column with a few words in it). */
  invalid: number;
}
export interface Correlation { columns: string[]; matrix: (number | null)[][] }
export interface Profile { rows: number; columns: ColumnProfile[]; correlation: Correlation; duplicateRows: number; missingCells: number }
export interface ProfileOptions { topN?: number; bins?: number; missing?: string; /** Numeric columns in the correlation matrix, at most. */ maxCorrelation?: number }

/** The q-th quantile (0..1) of sorted numbers, interpolating linearly (pandas' default). */
export function quantile(sorted: number[], q: number): number {
  const n = sorted.length;
  if (!n) return NaN;
  const pos = (n - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Pearson correlation of the pairs where both are numbers; null with fewer than two such pairs or no spread. */
export function pearson(a: (number | null)[], b: (number | null)[]): number | null {
  let n = 0, sa = 0, sb = 0;
  for (let i = 0; i < a.length; i++) { const x = a[i], y = b[i]; if (x == null || y == null) continue; n++; sa += x; sb += y; }
  if (n < 2) return null;
  const ma = sa / n, mb = sb / n;
  let cov = 0, va = 0, vb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i]; if (x == null || y == null) continue;
    cov += (x - ma) * (y - mb); va += (x - ma) ** 2; vb += (y - mb) ** 2;
  }
  if (va === 0 || vb === 0) return null;
  return Math.max(-1, Math.min(1, cov / Math.sqrt(va * vb)));
}

function columnType(types: Map<string, number>, count: number): ColumnType {
  if (!count) return 'empty';
  const kinds = [...types.keys()];
  if (kinds.length === 1) return kinds[0] as ColumnType;
  const numeric = (types.get('integer') ?? 0) + (types.get('number') ?? 0);
  if (numeric === count) return 'number';
  // A few stray words in a column of numbers or dates (a "n/a" written another way, a footnote) do not
  // make it text: 95% or more of one kind decides, and the rest is counted as invalid.
  if (numeric / count >= 0.95) return (types.get('number') ?? 0) ? 'number' : 'integer';
  for (const k of ['date', 'boolean'] as const) if ((types.get(k) ?? 0) / count >= 0.95) return k;
  return (types.get('text') ?? 0) / count >= 0.9 ? 'text' : 'mixed';
}

const isoDay = (ms: number) => { const d = new Date(ms); return isNaN(d.getTime()) ? '' : d.toISOString().replace(/T00:00:00\.000Z$/, '').replace(/\.000Z$/, 'Z'); };

/** Profile of one column; `numbers` receives the column's numbers by row (null where none) for correlation. */
export function profileColumn(t: Table, col: number, o: ProfileOptions = {}, numbers?: (number | null)[]): ColumnProfile {
  const miss = missingSet(o.missing);
  const types = new Map<string, number>();
  const freq = new Map<string, number>();
  const cells: string[] = [];
  let missing = 0;
  for (const r of t.rows) {
    const v = (r[col] ?? '').trim();
    if (isMissing(v, miss)) { missing++; continue; }
    cells.push(v);
    const ty = cellType(v);
    types.set(ty, (types.get(ty) ?? 0) + 1);
    freq.set(v, (freq.get(v) ?? 0) + 1);
  }
  const rows = t.rows.length, count = cells.length;
  const type = columnType(types, count);
  const top = [...freq.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, o.topN ?? 10)
    .map(([value, n]) => ({ value, count: n }));
  const p: ColumnProfile = { name: t.columns[col] ?? `Column ${col + 1}`, type, count, missing, missingPct: rows ? (missing / rows) * 100 : 0,
    distinct: freq.size, top, invalid: 0 };

  if (type === 'integer' || type === 'number') {
    const nums: number[] = [];
    let invalid = 0;
    if (numbers) numbers.length = 0;
    for (const r of t.rows) {
      const v = (r[col] ?? '').trim();
      let n: number | null = null;
      if (!isMissing(v, miss)) {
        const ty = cellType(v);
        if (ty === 'integer' || ty === 'number') { n = toNumber(v); if (!isFinite(n)) n = null; } else invalid++;
      }
      if (n != null) nums.push(n);
      numbers?.push(n);
    }
    p.invalid = invalid;
    if (nums.length) {
      const sorted = [...nums].sort((a, b) => a - b);
      // Kahan summation, as statistics.ts: long columns of decimals add up without drift.
      let s = 0, c = 0;
      for (const x of nums) { const y = x - c; const tt = s + y; c = tt - s - y; s = tt; }
      const mean = s / nums.length;
      let ss = 0;
      for (const x of nums) ss += (x - mean) ** 2;
      Object.assign(p, {
        min: sorted[0], max: sorted[sorted.length - 1], sum: s, mean, median: quantile(sorted, 0.5),
        p25: quantile(sorted, 0.25), p75: quantile(sorted, 0.75), std: nums.length > 1 ? Math.sqrt(ss / (nums.length - 1)) : undefined,
        zeros: nums.filter((x) => x === 0).length, negatives: nums.filter((x) => x < 0).length,
      });
      const h = histogram(nums, o.bins ?? 0);
      p.histogram = { edges: h.edges, counts: h.counts, labels: h.labels };
    }
  } else if (type === 'date') {
    const times: number[] = [];
    for (const v of cells) { const ms = toTime(v); if (isNaN(ms)) p.invalid++; else times.push(ms); }
    if (times.length) {
      let lo = Infinity, hi = -Infinity;
      for (const x of times) { if (x < lo) lo = x; if (x > hi) hi = x; }
      p.first = isoDay(lo); p.last = isoDay(hi);
      const h = histogram(times, o.bins ?? 0);
      p.histogram = { edges: h.edges, counts: h.counts, labels: h.edges.slice(0, -1).map((e, i) => `${isoDay(e)} to ${isoDay(h.edges[i + 1])}`) };
    }
  } else if (count) {
    let lo = Infinity, hi = 0, total = 0;
    for (const v of cells) { const n = Array.from(v).length; lo = Math.min(lo, n); hi = Math.max(hi, n); total += n; }
    p.minLength = lo; p.maxLength = hi; p.meanLength = total / count;
    if (type === 'boolean') p.invalid = 0;
  }
  return p;
}

/** The whole profile: every column, the correlation of the numeric ones, duplicate rows and missing cells. */
export function profileTable(t: Table, o: ProfileOptions = {}, onProgress?: (share: number) => void): Profile {
  const columns: ColumnProfile[] = [];
  const numeric: { name: string; values: (number | null)[] }[] = [];
  const n = t.columns.length;
  for (let c = 0; c < n; c++) {
    const values: (number | null)[] = [];
    const p = profileColumn(t, c, o, values);
    columns.push(p);
    if ((p.type === 'integer' || p.type === 'number') && values.length && numeric.length < (o.maxCorrelation ?? 40)) numeric.push({ name: p.name, values });
    onProgress?.((c + 1) / (n + 1));
  }
  const matrix: (number | null)[][] = numeric.map((_, i) => numeric.map((__, j) => (i === j ? 1 : null)));
  for (let i = 0; i < numeric.length; i++) {
    for (let j = i + 1; j < numeric.length; j++) {
      const r = pearson(numeric[i].values, numeric[j].values);
      matrix[i][j] = matrix[j][i] = r;
    }
    if (numeric.length > 0 && pearson(numeric[i].values, numeric[i].values) == null) matrix[i][i] = null; // no spread
  }
  const seen = new Set<string>();
  let duplicateRows = 0;
  for (const r of t.rows) { const k = JSON.stringify(r); if (seen.has(k)) duplicateRows++; else seen.add(k); }
  onProgress?.(1);
  return { rows: t.rows.length, columns, correlation: { columns: numeric.map((x) => x.name), matrix }, duplicateRows,
    missingCells: columns.reduce((s, c) => s + c.missing, 0) };
}

/** Rows of a JSON Lines text (one object or array per line) as a table. */
export function jsonLinesToRecords(text: string): unknown[] {
  const out: unknown[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const s = line.trim();
    if (!s) return;
    try { out.push(JSON.parse(s)); } catch { throw new Error(`Line ${i + 1} is not valid JSON.`); }
  });
  return out;
}

/** A number for people: up to 4 significant decimals, thousands separators, no "-0". */
export function fmtNum(v: number | undefined | null, digits = 4): string {
  if (v == null || !isFinite(v)) return '';
  if (Object.is(v, -0)) v = 0;
  const abs = Math.abs(v);
  if (abs !== 0 && (abs >= 1e15 || abs < 1e-4)) return v.toExponential(3);
  return v.toLocaleString('en-US', { maximumFractionDigits: Number.isInteger(v) ? 0 : abs >= 100 ? 2 : digits });
}
