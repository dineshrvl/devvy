/**
 * DataFrame Studio's no-code actions: each one writes ordinary pandas code into a new cell, so what a
 * button did can be read, changed, run again and exported as a script. Pure functions, tested on their
 * own (dataframe-studio.test.ts) and against real pandas in backend/tests/test_dataframe_routes.py.
 */
import { formatOf } from './_tableFile';

/** A Python string literal (a JSON string is one). */
export const py = (s: string) => JSON.stringify(s);
/** A valid Python name from a file name: "Sales 2024.csv" -> "sales_2024". */
export function varName(file: string, taken: string[] = []): string {
  let base = file.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'data';
  if (/^\d/.test(base)) base = `t_${base}`;
  if (PY_KEYWORDS.has(base) || base === 'pd' || base === 'np') base = `${base}_df`;
  let name = base, i = 2;
  while (taken.includes(name)) name = `${base}_${i++}`;
  return name;
}
const PY_KEYWORDS = new Set(['and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'false', 'finally', 'for',
  'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'none', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'true', 'try', 'while', 'with', 'yield']);

/** The line that loads a file into a DataFrame. `asCsv`: the file was turned into CSV by the page (Excel in the browser). */
export function loadCode(file: string, name: string, o: { asCsv?: string; sheet?: string } = {}): string {
  if (o.asCsv) return `${name} = pd.read_csv(${py(o.asCsv)})  # ${file}, converted from Excel in the browser`;
  switch (formatOf(file)) {
    case 'tsv': return `${name} = pd.read_csv(${py(file)}, sep="\\t")`;
    case 'excel': return `${name} = pd.read_excel(${py(file)}${o.sheet ? `, sheet_name=${py(o.sheet)}` : ''})`;
    case 'json': return `${name} = pd.json_normalize(json.load(open(${py(file)}, encoding="utf-8")))`;
    case 'jsonl': return `${name} = pd.read_json(${py(file)}, lines=True)`;
    case 'parquet': return `${name} = pd.read_parquet(${py(file)})`;
    default: return `${name} = pd.read_csv(${py(file)}, sep=None, engine="python")`;
  }
}

export const IMPORTS = 'import json\nimport numpy as np\nimport pandas as pd';

export type ColumnKind = 'number' | 'bool' | 'date' | 'text';
export function kindOf(dtype = ''): ColumnKind {
  const d = dtype.toLowerCase();
  if (/^(u?int|float|complex|decimal)/.test(d)) return 'number'; // int64, Int64, float32, uint8 ...
  if (d.startsWith('bool')) return 'bool';
  if (d.startsWith('datetime') || d.startsWith('period') || d.startsWith('timedelta')) return 'date';
  return 'text';
}

/** A Python literal for a value typed in a form, by the column's kind. */
export function literal(value: string, kind: ColumnKind = 'text'): string {
  const v = value.trim();
  if (kind === 'number' && v !== '' && isFinite(Number(v))) return String(Number(v));
  if (kind === 'bool' && /^(true|false)$/i.test(v)) return /^true$/i.test(v) ? 'True' : 'False';
  if (kind === 'date' && v) return `pd.Timestamp(${py(v)})`;
  return py(value);
}

const col = (df: string, c: string) => `${df}[${py(c)}]`;
const list = (xs: string[]) => `[${xs.map(py).join(', ')}]`;

export type FilterOp = '==' | '!=' | '>' | '>=' | '<' | '<=' | 'contains' | 'startswith' | 'endswith' | 'isin' | 'isna' | 'notna';
export const FILTER_OPS: { value: FilterOp; label: string }[] = [
  { value: '==', label: 'equals' }, { value: '!=', label: 'does not equal' }, { value: '>', label: 'greater than' }, { value: '>=', label: 'at least' },
  { value: '<', label: 'less than' }, { value: '<=', label: 'at most' }, { value: 'contains', label: 'contains' }, { value: 'startswith', label: 'starts with' },
  { value: 'endswith', label: 'ends with' }, { value: 'isin', label: 'is one of (comma-separated)' }, { value: 'isna', label: 'is missing' }, { value: 'notna', label: 'is not missing' },
];

export function filterCode(df: string, column: string, op: FilterOp, value: string, kind: ColumnKind, out = df): string {
  const c = col(df, column);
  let cond: string;
  switch (op) {
    case 'contains': cond = `${c}.astype("string").str.contains(${py(value)}, case=False, na=False, regex=False)`; break;
    case 'startswith': cond = `${c}.astype("string").str.startswith(${py(value)}, na=False)`; break;
    case 'endswith': cond = `${c}.astype("string").str.endswith(${py(value)}, na=False)`; break;
    case 'isin': cond = `${c}.isin([${value.split(',').map((x) => literal(x.trim(), kind)).join(', ')}])`; break;
    case 'isna': cond = `${c}.isna()`; break;
    case 'notna': cond = `${c}.notna()`; break;
    default: cond = `${c} ${op} ${literal(value, kind)}`;
  }
  return `${out} = ${df}[${cond}]\n${out}`;
}

export function sortCode(df: string, keys: { column: string; desc: boolean }[], out = df): string {
  if (!keys.length) return `${out} = ${df}\n${out}`;
  return `${out} = ${df}.sort_values(${list(keys.map((k) => k.column))}, ascending=[${keys.map((k) => (k.desc ? 'False' : 'True')).join(', ')}])\n${out}`;
}

export const AGGS = ['sum', 'mean', 'median', 'count', 'nunique', 'min', 'max', 'std', 'first', 'last'] as const;
export type Agg = typeof AGGS[number];
export function groupCode(df: string, by: string[], aggs: { column: string; fn: Agg }[], out = `${df}_grouped`): string {
  if (!by.length) throw new Error('Choose at least one column to group by.');
  const used = new Set<string>();
  const parts = (aggs.length ? aggs : [{ column: by[0], fn: 'count' as Agg }]).map((a) => {
    let name = `${a.column}_${a.fn}`.replace(/[^A-Za-z0-9_]+/g, '_');
    while (used.has(name)) name += '_';
    used.add(name);
    return `${name}=(${py(a.column)}, ${py(a.fn)})`;
  });
  return `${out} = ${df}.groupby(${list(by)}, as_index=False, dropna=False).agg(${parts.join(', ')})\n${out}`;
}

export function pivotCode(df: string, index: string, columns: string, values: string, fn: Agg, out = `${df}_pivot`): string {
  return `${out} = ${df}.pivot_table(index=${py(index)}, columns=${py(columns)}, values=${py(values)}, aggfunc=${py(fn)}, fill_value=0).reset_index()\n${out}`;
}

export type How = 'inner' | 'left' | 'right' | 'outer';
export function mergeCode(left: string, right: string, leftOn: string, rightOn: string, how: How, out = 'merged'): string {
  const on = leftOn === rightOn ? `on=${py(leftOn)}` : `left_on=${py(leftOn)}, right_on=${py(rightOn)}`;
  return `${out} = pd.merge(${left}, ${right}, ${on}, how=${py(how)}, suffixes=("", "_right"))\n${out}`;
}

export type FillMethod = 'value' | 'mean' | 'median' | 'mode' | 'ffill' | 'bfill' | 'drop';
export function missingCode(df: string, columns: string[], method: FillMethod, value = '', kind: ColumnKind = 'text'): string {
  if (method === 'drop') return `${df} = ${df}.dropna(${columns.length ? `subset=${list(columns)}` : ''})\n${df}`;
  const targets = columns.length ? columns : null;
  const one = (c: string) => {
    const s = col(df, c);
    switch (method) {
      case 'mean': return `${s} = ${s}.fillna(${s}.mean())`;
      case 'median': return `${s} = ${s}.fillna(${s}.median())`;
      case 'mode': return `${s} = ${s}.fillna(${s}.mode().iloc[0])`;
      case 'ffill': return `${s} = ${s}.ffill()`;
      case 'bfill': return `${s} = ${s}.bfill()`;
      default: return `${s} = ${s}.fillna(${literal(value, kind)})`;
    }
  };
  if (!targets) {
    if (method === 'ffill' || method === 'bfill') return `${df} = ${df}.${method}()\n${df}`;
    if (method === 'value') return `${df} = ${df}.fillna(${literal(value, kind)})\n${df}`;
    if (method === 'mode') return `${df} = ${df}.fillna(${df}.mode().iloc[0])\n${df}`;
    return `${df} = ${df}.fillna(${df}.${method}(numeric_only=True))\n${df}`;
  }
  return `${targets.map(one).join('\n')}\n${df}`;
}

export type CastTo = 'number' | 'integer' | 'text' | 'date' | 'category' | 'bool';
export function castCode(df: string, column: string, to: CastTo): string {
  const s = col(df, column);
  const expr = {
    number: `pd.to_numeric(${s}, errors="coerce")`,
    integer: `pd.to_numeric(${s}, errors="coerce").astype("Int64")`,
    text: `${s}.astype("string")`,
    date: `pd.to_datetime(${s}, errors="coerce")`,
    category: `${s}.astype("category")`,
    bool: `${s}.map(lambda v: str(v).strip().lower() in ("1", "true", "yes", "y")).astype(bool)`,
  }[to];
  return `${s} = ${expr}\n${df}.dtypes`;
}

export function renameCode(df: string, renames: Record<string, string>): string {
  const pairs = Object.entries(renames).filter(([a, b]) => b.trim() && a !== b);
  return `${df} = ${df}.rename(columns={${pairs.map(([a, b]) => `${py(a)}: ${py(b.trim())}`).join(', ')}})\n${df}`;
}

export function dropColumnsCode(df: string, columns: string[]): string {
  return `${df} = ${df}.drop(columns=${list(columns)})\n${df}`;
}

export function profileCode(df: string): string {
  return `pd.DataFrame({
    "dtype": ${df}.dtypes.astype(str),
    "non-missing": ${df}.notna().sum(),
    "missing": ${df}.isna().sum(),
    "missing %": (${df}.isna().mean() * 100).round(1),
    "distinct": ${df}.nunique(),
}).join(${df}.describe().T, how="left")`;
}

/** The whole session as a script: imports, the loads and every cell in order. */
export function scriptOf(loads: string[], cells: string[]): string {
  return `# Made with Devvy Studio's DataFrame Studio\n${IMPORTS}\n\n${loads.join('\n')}\n\n${cells.filter((c) => c.trim()).map((c) => c.trim()).join('\n\n')}\n`;
}

/** A small sales table for the Sample buttons of DataFrame Studio and SQL on Files (one missing value on purpose). */
export const SAMPLE_CSV = `order_id,date,region,product,units,unit_price
1001,2024-01-05,North,Keyboard,3,49.5
1002,2024-01-06,South,Mouse,10,19.9
1003,2024-01-06,North,Monitor,2,189
1004,2024-01-08,East,Keyboard,1,49.5
1005,2024-01-09,South,Monitor,,189
1006,2024-01-11,West,Mouse,7,19.9
1007,2024-01-12,East,Monitor,4,179
1008,2024-01-15,North,Mouse,12,18.5
`;
