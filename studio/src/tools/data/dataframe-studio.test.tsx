import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import { findEntry } from '~/core/registry';
import {
  castCode, filterCode, groupCode, kindOf, literal, loadCode, mergeCode, missingCode, pivotCode, profileCode, renameCode, scriptOf, sortCode, varName,
} from './_dfCode';
import { setRuntimeForTests, type Need, type Offer, type PyAnswer, type PyRuntime } from './_pyRuntime';
import { tableName } from './_SqlFilesView';

vi.setConfig({ testTimeout: 30000 });

vi.mock('@monaco-editor/react', () => ({ default: () => null }));
vi.mock('~/workbench/monaco', () => ({}));
vi.mock('./_DbEditor', () => ({
  default: ({ value, onChange, handle }: { value: string; onChange: (v: string) => void; handle?: (h: unknown) => void }) => {
    handle?.({ selection: () => '', focus() {} });
    return <textarea aria-label="Code" value={value} onChange={(e) => onChange(e.target.value)} />;
  },
}));
const util = vi.hoisted(() => ({ download: vi.fn() }));
vi.mock('~/lib/util', async (orig) => ({
  ...(await orig<typeof import('~/lib/util')>()),
  download: util.download,
  downloadText: (text: string, name: string) => util.download(new Blob([text]), name),
  copyText: async () => {},
}));

// ------------------------------------------------------------------------------------------ generated pandas code

describe('dataframe studio code', () => {
  it('names DataFrames after files', () => {
    expect(varName('Sales 2024.csv')).toBe('sales_2024');
    expect(varName('2024.csv')).toBe('t_2024');
    expect(varName('class.csv')).toBe('class_df');
    expect(varName('pd.csv')).toBe('pd_df');
    expect(varName('a.csv', ['a', 'a_2'])).toBe('a_3');
    expect(tableName('Orders (EU).parquet', ['orders_eu'])).toBe('orders_eu_2');
  });

  it('loads each format', () => {
    expect(loadCode('a.csv', 'df')).toBe('df = pd.read_csv("a.csv", sep=None, engine="python")');
    expect(loadCode('a.tsv', 'df')).toBe('df = pd.read_csv("a.tsv", sep="\\t")');
    expect(loadCode('a.xlsx', 'df', { sheet: 'S1' })).toBe('df = pd.read_excel("a.xlsx", sheet_name="S1")');
    expect(loadCode('a.xlsx', 'df', { asCsv: 'a.xlsx.csv' })).toMatch(/^df = pd\.read_csv\("a\.xlsx\.csv"\)/);
    expect(loadCode('a.json', 'df')).toBe('df = pd.json_normalize(json.load(open("a.json", encoding="utf-8")))');
    expect(loadCode('a.jsonl', 'df')).toBe('df = pd.read_json("a.jsonl", lines=True)');
    expect(loadCode('a.parquet', 'df')).toBe('df = pd.read_parquet("a.parquet")');
  });

  it('writes literals by column kind and quotes every name', () => {
    expect(kindOf('Int64')).toBe('number');
    expect(kindOf('float32')).toBe('number');
    expect(kindOf('bool')).toBe('bool');
    expect(kindOf('datetime64[ns]')).toBe('date');
    expect(kindOf('object')).toBe('text');
    expect(literal('3.50', 'number')).toBe('3.5');
    expect(literal('abc', 'number')).toBe('"abc"');
    expect(literal('TRUE', 'bool')).toBe('True');
    expect(literal('2024-01-01', 'date')).toBe('pd.Timestamp("2024-01-01")');
    expect(literal('say "hi"\n')).toBe('"say \\"hi\\"\\n"');
    expect(filterCode('df', 'unit price', '>=', '10', 'number')).toBe('df = df[df["unit price"] >= 10]\ndf');
    expect(filterCode('df', 'region', 'isin', 'north, south', 'text', 'f')).toBe('f = df[df["region"].isin(["north", "south"])]\nf');
    expect(filterCode('df', 'name', 'contains', 'x"y', 'text')).toContain('.str.contains("x\\"y", case=False, na=False, regex=False)');
    expect(filterCode('df', 'a', 'isna', '', 'text')).toBe('df = df[df["a"].isna()]\ndf');
  });

  it('sorts, groups, pivots and merges', () => {
    expect(sortCode('df', [{ column: 'a', desc: true }, { column: 'b', desc: false }])).toBe('df = df.sort_values(["a", "b"], ascending=[False, True])\ndf');
    expect(groupCode('df', ['region'], [{ column: 'units', fn: 'sum' }, { column: 'units', fn: 'sum' }]))
      .toBe('df_grouped = df.groupby(["region"], as_index=False, dropna=False).agg(units_sum=("units", "sum"), units_sum_=("units", "sum"))\ndf_grouped');
    expect(groupCode('df', ['r'], [])).toContain('r_count=("r", "count")');
    expect(() => groupCode('df', [], [])).toThrow(/group by/);
    expect(pivotCode('df', 'region', 'product', 'units', 'sum')).toBe('df_pivot = df.pivot_table(index="region", columns="product", values="units", aggfunc="sum", fill_value=0).reset_index()\ndf_pivot');
    expect(mergeCode('a', 'b', 'id', 'id', 'left')).toBe('merged = pd.merge(a, b, on="id", how="left", suffixes=("", "_right"))\nmerged');
    expect(mergeCode('a', 'b', 'id', 'a_id', 'inner')).toContain('left_on="id", right_on="a_id"');
  });

  it('fills, casts, renames and profiles', () => {
    expect(missingCode('df', [], 'drop')).toBe('df = df.dropna()\ndf');
    expect(missingCode('df', ['a'], 'drop')).toBe('df = df.dropna(subset=["a"])\ndf');
    expect(missingCode('df', ['a'], 'mean')).toBe('df["a"] = df["a"].fillna(df["a"].mean())\ndf');
    expect(missingCode('df', [], 'median')).toBe('df = df.fillna(df.median(numeric_only=True))\ndf');
    expect(missingCode('df', [], 'value', '0', 'number')).toBe('df = df.fillna(0)\ndf');
    expect(missingCode('df', [], 'ffill')).toBe('df = df.ffill()\ndf');
    expect(castCode('df', 'd', 'date')).toBe('df["d"] = pd.to_datetime(df["d"], errors="coerce")\ndf.dtypes');
    expect(castCode('df', 'n', 'integer')).toContain('.astype("Int64")');
    expect(renameCode('df', { a: 'b', c: '', d: 'd' })).toBe('df = df.rename(columns={"a": "b"})\ndf');
    expect(profileCode('df')).toContain('df.describe().T');
    expect(scriptOf(['df = pd.read_csv("a.csv")'], ['df.head()', '  '])).toBe('# Made with Devvy Studio\'s DataFrame Studio\nimport json\nimport numpy as np\nimport pandas as pd\n\ndf = pd.read_csv("a.csv")\n\ndf.head()\n');
  });
});

// ------------------------------------------------------------------------------------------ the screens, against a fake Python

const table = (columns: string[], rows: unknown[][]): PyAnswer => ({
  ok: true, stdout: '', stderr: '', error: '', frames: [{ name: 'df', rows: rows.length, cols: columns.length, columns: columns.map((name) => ({ name, dtype: 'int64' })) }],
  result: { kind: 'table', columns, dtypes: columns.map(() => 'int64'), rows, total: rows.length, truncated: false },
});

function fakeRuntime(kind: 'web' | 'engine' = 'web') {
  const calls: { op: string; arg?: unknown; needs?: Need[] }[] = [];
  let fetched = false;
  const offer: Offer = { runtime: kind, title: 'Python with pandas', bytes: 21_400_000, detail: 'Saved in this browser after the first time.' };
  const rt: PyRuntime = {
    kind,
    async missing(needs) { calls.push({ op: 'missing', needs }); return fetched ? null : offer; },
    async fetch(needs, onProgress) { calls.push({ op: 'fetch', needs }); onProgress(10, 20); onProgress(20, 20); fetched = true; },
    async upload(file) { calls.push({ op: 'upload', arg: file.name }); return file.name; },
    async run(code, o) { calls.push({ op: 'run', arg: code, needs: o?.needs }); return table(['units', 'price'], [[1, 2], [3, 4]]); },
    async sql(query, tables) { calls.push({ op: 'sql', arg: { query, tables } }); return /^DESCRIBE/.test(query) ? table(['column_name', 'column_type'], [['units', 'BIGINT']]) : table(['n'], [[42]]); },
    async export(name, format) { calls.push({ op: 'export', arg: `${name}.${format}` }); return new Blob(['x']); },
    async cancel() { calls.push({ op: 'cancel' }); },
    close() { calls.push({ op: 'close' }); },
  };
  return { rt, calls };
}

const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const button = (el: ParentNode, text: string) => {
  const b = [...el.querySelectorAll('button')].find((x) => x.textContent?.trim() === text || x.getAttribute('aria-label') === text);
  if (!b) throw new Error(`no button "${text}"`);
  return b;
};
const click = async (b: Element) => { await act(async () => { (b as HTMLElement).click(); }); await tick(); };
async function until(check: () => boolean, ms = 3000) {
  for (let waited = 0; !check(); waited += 25) { if (waited > ms) throw new Error('timed out'); await tick(25); }
}

describe('dataframe studio and sql on files screens', () => {
  let root: Root | null = null, host: HTMLDivElement;
  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  });
  beforeEach(() => { util.download.mockReset(); localStorage.clear(); });
  afterEach(async () => { await act(async () => root?.unmount()); root = null; host?.remove(); setRuntimeForTests(null); localStorage.clear(); });

  async function mount(id: string) {
    const View = (await findEntry(id)!.tool.view!()).default as ComponentType<ToolViewProps>;
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><View tabId="t1" fullscreen={false} /></Tooltip.Provider>); });
    await tick(30);
    return host;
  }

  it('says what to use when there is no Python', async () => {
    setRuntimeForTests(async () => null);
    const el = await mount('dataframe-studio');
    expect(el.textContent).toContain('DataFrame Studio needs Python');
    expect(el.textContent).toContain('desktop app');
  });

  it('asks before downloading, then loads a file, runs and exports', async () => {
    const { rt, calls } = fakeRuntime();
    setRuntimeForTests(async () => rt);
    const el = await mount('dataframe-studio');
    await click(button(el, 'Sample'));
    await until(() => !!el.querySelector('[data-testid="py-download"]'));
    expect(calls.some((c) => c.op === 'run')).toBe(false); // nothing runs before the user agrees
    expect(el.querySelector('[data-testid="py-download"]')!.textContent).toMatch(/Download Python with pandas once \(about 2\d(\.\d)? MB\)/);
    await click(button(el.querySelector('[data-testid="py-download"]')!, 'Download'));
    await until(() => !!el.querySelector('[data-testid="py-answer"]'));
    expect(calls.find((c) => c.op === 'fetch')!.needs).toEqual(['pandas']);
    const run = calls.find((c) => c.op === 'run')!;
    expect(run.arg).toMatch(/^import json\nimport numpy as np\nimport pandas as pd\n\ndf = pd\.read_csv\("sales\.csv", sep=None, engine="python"\)\ndf\.head\(\)$/);
    expect(el.querySelectorAll('[data-testid="df-cell"]')).toHaveLength(1);
    expect(el.querySelector('table[aria-label="Result rows"]')?.textContent).toContain('3');
    expect(el.querySelector('aside[aria-label="Data"]')!.textContent).toContain('2 × 2'); // the DataFrame list

    // A no-code action adds a cell with its pandas code and runs it.
    await click(button(el, 'Actions'));
    await click(button(el.querySelector('[data-testid="df-actions"]')!, 'Add as a cell and run'));
    await until(() => calls.filter((c) => c.op === 'run').length === 2);
    expect(calls.filter((c) => c.op === 'run')[1].arg).toContain('df.describe().T');
    expect(el.querySelectorAll('[data-testid="df-cell"]')).toHaveLength(2);

    await click(button(el, 'CSV'));
    expect(calls.some((c) => c.op === 'export' && c.arg === 'df.csv')).toBe(true);
    expect(util.download).toHaveBeenCalledWith(expect.any(Blob), 'df.csv');
    await click(button(el, 'Export the code as a .py script'));
    expect(util.download.mock.calls.at(-1)![1]).toBe('analysis.py');
    expect(JSON.parse(localStorage.getItem('devvy:dataframe-studio:cells')!)).toHaveLength(2);
  });

  it('turns files into DuckDB tables and runs SQL', async () => {
    const { rt, calls } = fakeRuntime('engine');
    setRuntimeForTests(async () => rt);
    const el = await mount('sql-on-files');
    await click(button(el, 'Sample'));
    await until(() => !!el.querySelector('[data-testid="py-download"]'));
    await click(button(el.querySelector('[data-testid="py-download"]')!, 'Download'));
    await until(() => calls.some((c) => c.op === 'sql'));
    expect(calls.find((c) => c.op === 'fetch')!.needs).toEqual(['duckdb']);
    expect(calls.find((c) => c.op === 'sql')!.arg).toEqual({ query: 'DESCRIBE sales', tables: { sales: 'sales.csv' } });
    expect((el.querySelector('textarea[aria-label="Code"]') as HTMLTextAreaElement).value).toBe('SELECT *\nFROM sales\nLIMIT 100;');
    await until(() => el.querySelector('aside[aria-label="Tables"]')!.textContent!.includes('bigint'));
    await click(button(el, 'Run'));
    await until(() => !!el.querySelector('[data-testid="py-answer"]'));
    expect(calls.filter((c) => c.op === 'sql').at(-1)!.arg).toMatchObject({ query: 'SELECT *\nFROM sales\nLIMIT 100;' });
    expect(el.querySelector('table[aria-label="Result rows"]')?.textContent).toContain('42');
  });
});
