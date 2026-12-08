/** Builds the ECharts option for the CSV chart view. Pure, so it can be tested without a canvas. */
import { compareCells, toNumber, type Table } from './_csv';

export type ChartType = 'bar' | 'line' | 'area' | 'scatter' | 'pie' | 'histogram';
export type Aggregate = 'none' | 'sum' | 'mean' | 'median' | 'count' | 'distinct' | 'min' | 'max';
export interface ChartConfig {
  type: ChartType; x: number; ys: number[]; aggregate?: Aggregate; sort?: 'none' | 'x' | 'value' | 'value-desc';
  stacked?: boolean; smooth?: boolean; horizontal?: boolean; title?: string; dark?: boolean; limit?: number;
  /** Split the first Y column into one series per value of this column (a pivot). */
  group?: number;
  /** Y columns drawn against a second axis on the right, as lines. */
  secondary?: number[];
  labels?: boolean; logScale?: boolean; percent?: boolean; bins?: number; xTitle?: string; yTitle?: string;
}

export const PALETTE = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#64748b'];
export const AGG_LABEL: Record<Aggregate, string> = { none: '', sum: 'Sum', mean: 'Average', median: 'Median', count: 'Count', distinct: 'Distinct values', min: 'Min', max: 'Max' };

const agg = (values: number[], how: Aggregate): number | null => {
  if (how === 'count') return values.length;
  const v = values.filter((n) => !isNaN(n));
  if (!v.length) return null;
  switch (how) {
    case 'mean': return v.reduce((a, b) => a + b, 0) / v.length;
    case 'median': { const s = [...v].sort((a, b) => a - b); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }
    case 'min': return v.reduce((a, b) => Math.min(a, b), Infinity);
    case 'max': return v.reduce((a, b) => Math.max(a, b), -Infinity);
    default: return v.reduce((a, b) => a + b, 0);
  }
};
/** One aggregated value for a group of rows and a Y column. Count and distinct look at filled cells; the rest at numbers. */
function aggregateRows(rows: string[][], y: number, how: Aggregate): number | null {
  if (how === 'count') return rows.reduce((n, r) => n + ((r[y] ?? '').trim() !== '' ? 1 : 0), 0);
  if (how === 'distinct') return new Set(rows.map((r) => (r[y] ?? '').trim()).filter(Boolean)).size;
  return agg(rows.map((r) => toNumber(r[y] ?? '')), how);
}
const seriesName = (how: Aggregate, column: string) => (how === 'count' ? `Count of ${column}` : how === 'distinct' ? `Distinct ${column}` : `${AGG_LABEL[how]} of ${column}`);

export interface Series { name: string; data: (number | null)[] }
/**
 * Categories on the X axis with one list of values per series. Rows that share an X value are combined when `aggregate` is set.
 * With `group`, the first Y column is split into one series per value of the group column (the eight largest, then "Other").
 * With no Y column and a count, the series is the number of rows per category.
 */
export function categorySeries(t: Table, cfg: Pick<ChartConfig, 'x' | 'ys' | 'aggregate' | 'sort' | 'limit' | 'group'>): { categories: string[]; series: Series[] } {
  let how = cfg.aggregate ?? 'none';
  const grouped = cfg.group !== undefined && cfg.group >= 0 && cfg.group !== cfg.x;
  if ((grouped || !cfg.ys.length) && how === 'none') how = cfg.ys.length ? 'sum' : 'count';
  let categories: string[];
  let series: Series[];
  if (how === 'none') {
    categories = t.rows.map((r) => r[cfg.x] ?? '');
    series = cfg.ys.map((y) => ({ name: t.columns[y], data: t.rows.map((r) => { const n = toNumber(r[y] ?? ''); return isNaN(n) ? null : n; }) }));
  } else {
    const groups = new Map<string, string[][]>();
    for (const r of t.rows) { const k = r[cfg.x] ?? ''; const g = groups.get(k); if (g) g.push(r); else groups.set(k, [r]); }
    categories = [...groups.keys()];
    if (grouped) {
      const y = cfg.ys[0], gcol = cfg.group!;
      const value = (rows: string[][]) => (y === undefined ? rows.length : aggregateRows(rows, y, how));
      const totals = new Map<string, number>();
      for (const r of t.rows) { const k = r[gcol] ?? ''; totals.set(k, (totals.get(k) ?? 0) + (y === undefined ? 1 : Math.abs(toNumber(r[y] ?? '')) || 0)); }
      const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
      const top = ranked.slice(0, ranked.length > 9 ? 8 : 9), rest = new Set(ranked.slice(top.length));
      series = top.map((g) => ({ name: g || '(empty)', data: categories.map((c) => { const rows = groups.get(c)!.filter((r) => (r[gcol] ?? '') === g); return rows.length ? value(rows) : null; }) }));
      if (rest.size) series.push({ name: 'Other', data: categories.map((c) => { const rows = groups.get(c)!.filter((r) => rest.has(r[gcol] ?? '')); return rows.length ? value(rows) : null; }) });
    } else if (!cfg.ys.length) {
      series = [{ name: 'Count of rows', data: categories.map((c) => groups.get(c)!.length) }];
    } else {
      series = cfg.ys.map((y) => ({ name: seriesName(how, t.columns[y]), data: categories.map((c) => aggregateRows(groups.get(c)!, y, how)) }));
    }
  }
  let order = categories.map((_, i) => i);
  if (cfg.sort === 'x') order.sort((a, b) => compareCells(categories[a], categories[b]));
  else if ((cfg.sort === 'value' || cfg.sort === 'value-desc') && series.length) {
    const total = (i: number) => (grouped ? series.reduce((n, s) => n + (s.data[i] ?? 0), 0) : series[0].data[i] ?? -Infinity);
    order.sort((a, b) => (total(a) - total(b)) * (cfg.sort === 'value' ? 1 : -1));
  }
  if (cfg.limit && cfg.limit > 0) order = order.slice(0, cfg.limit);
  return { categories: order.map((i) => categories[i]), series: series.map((s) => ({ name: s.name, data: order.map((i) => s.data[i]) })) };
}

/** Equal-width bins for a number column, with tidy edges. */
export function histogram(values: number[], bins = 0): { labels: string[]; counts: number[]; edges: number[] } {
  const v = values.filter((n) => isFinite(n));
  if (!v.length) return { labels: [], counts: [], edges: [] };
  let lo = Infinity, hi = -Infinity;
  for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x; }
  if (lo === hi) return { labels: [String(lo)], counts: [v.length], edges: [lo, hi] };
  const want = bins > 0 ? bins : Math.min(40, Math.max(5, Math.ceil(Math.log2(v.length) + 1))); // Sturges' rule
  const raw = (hi - lo) / want, mag = 10 ** Math.floor(Math.log10(raw)), norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.floor(lo / step) * step;
  const n = Math.max(1, Math.ceil((hi - start) / step + 1e-9));
  const counts = new Array<number>(n).fill(0);
  for (const x of v) counts[Math.min(n - 1, Math.floor((x - start) / step))]++;
  const tidy = (x: number) => String(Number(x.toPrecision(12)));
  const edges = Array.from({ length: n + 1 }, (_, i) => start + i * step);
  return { labels: counts.map((_, i) => `${tidy(edges[i])} to ${tidy(edges[i + 1])}`), counts, edges };
}

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const axisNumber = (v: number) => (Math.abs(v) >= 10_000 ? compact.format(v) : String(Number(v.toPrecision(10))));

export function buildChartOption(t: Table, cfg: ChartConfig): Record<string, any> {
  const fg = cfg.dark ? '#e8eaee' : '#16181d', muted = cfg.dark ? '#a0a6b2' : '#525866', line = cfg.dark ? '#30343c' : '#d0d4dc';
  const grouped = cfg.group !== undefined && cfg.group >= 0 && cfg.group !== cfg.x;
  const many = grouped || cfg.ys.length > 1;
  const base: Record<string, any> = {
    color: PALETTE,
    backgroundColor: 'transparent',
    textStyle: { fontFamily: 'Inter Variable, Inter, system-ui, sans-serif', color: fg },
    title: cfg.title ? { text: cfg.title, left: 'center', top: 6, textStyle: { color: fg, fontSize: 14, fontWeight: 600 } } : undefined,
    tooltip: { trigger: cfg.type === 'pie' || cfg.type === 'scatter' ? 'item' : 'axis', confine: true, axisPointer: { type: cfg.type === 'bar' || cfg.type === 'histogram' ? 'shadow' : 'line' } },
    legend: { show: cfg.type === 'pie' || (many && cfg.type !== 'histogram'), bottom: 4, type: 'scroll', textStyle: { color: muted } },
    animationDuration: 250,
  };
  const axis = { axisLine: { lineStyle: { color: line } }, axisLabel: { color: muted, hideOverlap: true }, splitLine: { lineStyle: { color: line, opacity: 0.5 } }, nameTextStyle: { color: muted } };
  const grid = { left: cfg.yTitle ? 26 : 12, right: 20, top: cfg.title ? 44 : 20, bottom: (many ? 40 : 14) + (cfg.xTitle ? 18 : 0), containLabel: true };
  const label = cfg.labels ? { show: true, color: fg, fontSize: 10, formatter: (p: any) => { const v = Array.isArray(p.value) ? p.value[1] : p.value; return v === null || v === undefined ? '' : axisNumber(Number(v)); } } : undefined;

  if (cfg.type === 'pie') {
    const { categories, series } = categorySeries(t, { x: cfg.x, ys: cfg.ys.slice(0, 1), aggregate: cfg.aggregate && cfg.aggregate !== 'none' ? cfg.aggregate : cfg.ys.length ? 'sum' : 'count', sort: 'value-desc' });
    let data = categories.map((name, i) => ({ name: name || '(empty)', value: series[0].data[i] ?? 0 })).filter((d) => d.value > 0);
    const limit = cfg.limit && cfg.limit > 0 ? cfg.limit : 12;
    if (data.length > limit) data = [...data.slice(0, limit - 1), { name: 'Other', value: data.slice(limit - 1).reduce((a, d) => a + d.value, 0) }];
    return { ...base, series: [{ type: 'pie', name: series[0].name, radius: ['38%', '68%'], center: ['50%', cfg.title ? '52%' : '48%'], data,
      label: { color: fg, formatter: cfg.labels ? '{b}: {c} ({d}%)' : '{b}: {d}%' }, itemStyle: { borderColor: cfg.dark ? '#0f1013' : '#ffffff', borderWidth: 2 } }] };
  }
  if (cfg.type === 'histogram') {
    const y = cfg.ys[0] ?? cfg.x;
    const h = histogram(t.rows.map((r) => toNumber(r[y] ?? '')), cfg.bins);
    return { ...base, grid,
      xAxis: { type: 'category', data: h.labels, name: cfg.xTitle || t.columns[y], nameLocation: 'middle', nameGap: 30, ...axis, axisLabel: { ...axis.axisLabel, rotate: h.labels.length > 10 ? 40 : 0 } },
      yAxis: { type: 'value', name: cfg.yTitle || 'Rows', ...axis, axisLabel: { ...axis.axisLabel, formatter: axisNumber } },
      series: [{ type: 'bar', name: `Rows by ${t.columns[y]}`, data: h.counts, barCategoryGap: '4%', label: label && { ...label, position: 'top' } }] };
  }
  if (cfg.type === 'scatter') {
    const points = (y: number, rows: string[][]) => rows.map((r) => [toNumber(r[cfg.x] ?? ''), toNumber(r[y] ?? '')]).filter(([a, b]) => !isNaN(a) && !isNaN(b));
    let series: { name: string; data: number[][] }[];
    if (grouped && cfg.ys.length) {
      const by = new Map<string, string[][]>();
      for (const r of t.rows) { const k = r[cfg.group!] ?? ''; const g = by.get(k); if (g) g.push(r); else by.set(k, [r]); }
      // The eight most common groups, then everything else as "Other", as for the other chart types.
      const ranked = [...by.entries()].sort((a, b) => b[1].length - a[1].length);
      series = ranked.slice(0, 8).map(([k, rows]) => ({ name: k || '(empty)', data: points(cfg.ys[0], rows) }));
      if (ranked.length > 8) series.push({ name: 'Other', data: points(cfg.ys[0], ranked.slice(8).flatMap(([, rows]) => rows)) });
    } else series = cfg.ys.map((y) => ({ name: t.columns[y], data: points(y, t.rows) }));
    return { ...base, grid,
      xAxis: { type: 'value', name: cfg.xTitle || t.columns[cfg.x], nameLocation: 'middle', nameGap: 26, scale: true, ...axis, axisLabel: { ...axis.axisLabel, formatter: axisNumber } },
      yAxis: { type: cfg.logScale ? 'log' : 'value', scale: true, name: cfg.yTitle || (cfg.ys.length === 1 ? t.columns[cfg.ys[0]] : undefined), ...axis, axisLabel: { ...axis.axisLabel, formatter: axisNumber } },
      series: series.map((s) => ({ type: 'scatter', name: s.name, symbolSize: s.data.length > 5000 ? 3 : 7, large: s.data.length > 5000, data: s.data, label: s.data.length <= 60 ? label && { ...label, position: 'top' } : undefined })) };
  }
  let { categories, series } = categorySeries(t, cfg);
  const stackedPercent = !!cfg.percent && !!cfg.stacked && series.length > 1;
  if (stackedPercent) {
    const totals = categories.map((_, i) => series.reduce((n, s) => n + Math.abs(s.data[i] ?? 0), 0));
    series = series.map((s) => ({ name: s.name, data: s.data.map((v, i) => (v === null || !totals[i] ? null : Math.round((v / totals[i]) * 10000) / 100)) }));
  }
  const secondary = new Set(grouped || (cfg.aggregate ?? 'none') === 'none' && !cfg.ys.length ? [] : (cfg.secondary ?? []).map((y) => cfg.ys.indexOf(y)).filter((i) => i >= 0));
  if (secondary.size === series.length) secondary.clear();
  const dual = secondary.size > 0 && !cfg.horizontal && !stackedPercent;
  const cat = { type: 'category', data: categories, name: cfg.xTitle || undefined, nameLocation: 'middle', nameGap: 30, ...axis, axisLabel: { ...axis.axisLabel, rotate: !cfg.horizontal && categories.length > 12 ? 40 : 0 } };
  const val = { type: cfg.logScale && !stackedPercent ? 'log' : 'value', name: cfg.yTitle || undefined, max: stackedPercent ? 100 : undefined, ...axis,
    axisLabel: { ...axis.axisLabel, formatter: stackedPercent ? '{value}%' : axisNumber } };
  const val2 = { ...val, name: [...secondary].map((i) => series[i].name).join(', '), splitLine: { show: false }, position: 'right' };
  const big = categories.length > 2000;
  return { ...base, grid: dual ? { ...grid, right: 26 } : grid,
    xAxis: cfg.horizontal ? val : cat, yAxis: cfg.horizontal ? { ...cat, inverse: true } : dual ? [val, val2] : val,
    dataZoom: categories.length > 60 ? [{ type: 'inside' }, { type: 'slider', height: 16, bottom: many ? 30 : 6 }] : undefined,
    series: series.map((s, i) => {
      const onSecond = dual && secondary.has(i);
      const kind = onSecond ? 'line' : cfg.type === 'bar' ? 'bar' : 'line';
      return { name: s.name, data: s.data, type: kind, yAxisIndex: onSecond ? 1 : undefined,
        stack: cfg.stacked && !onSecond ? 'total' : undefined, smooth: kind !== 'bar' && !!cfg.smooth, showSymbol: categories.length <= 60, connectNulls: false,
        sampling: kind === 'line' && big ? 'lttb' : undefined, large: kind === 'bar' && big,
        label: label && categories.length <= 40 ? { ...label, position: kind === 'bar' && cfg.stacked ? 'inside' : cfg.horizontal ? 'right' : 'top' } : undefined,
        areaStyle: cfg.type === 'area' && !onSecond ? { opacity: 0.22 } : undefined, barMaxWidth: 44, itemStyle: kind === 'bar' ? { borderRadius: cfg.stacked ? 0 : 3 } : undefined };
    }) };
}

/** The numbers behind the chart as a table, for export. */
export function chartData(t: Table, cfg: ChartConfig): { columns: string[]; rows: (string | number)[][] } {
  if (cfg.type === 'histogram') {
    const y = cfg.ys[0] ?? cfg.x;
    const h = histogram(t.rows.map((r) => toNumber(r[y] ?? '')), cfg.bins);
    return { columns: [`${t.columns[y]} range`, 'Rows'], rows: h.labels.map((l, i) => [l, h.counts[i]]) };
  }
  if (cfg.type === 'scatter') return { columns: [t.columns[cfg.x], ...cfg.ys.map((y) => t.columns[y])], rows: t.rows.map((r) => [r[cfg.x] ?? '', ...cfg.ys.map((y) => r[y] ?? '')]) };
  const c = cfg.type === 'pie' ? { ...cfg, ys: cfg.ys.slice(0, 1), group: undefined, aggregate: cfg.aggregate && cfg.aggregate !== 'none' ? cfg.aggregate : cfg.ys.length ? 'sum' as const : 'count' as const, sort: 'value-desc' as const } : cfg;
  const { categories, series } = categorySeries(t, c);
  return { columns: [t.columns[cfg.x], ...series.map((s) => s.name)], rows: categories.map((name, i) => [name, ...series.map((s) => s.data[i] ?? '')]) };
}

/** Sensible first choice of columns: the first text-like column for X and the first number column for Y. */
export function guessColumns(t: Table): { x: number; ys: number[] } {
  const sample = t.rows.slice(0, 200);
  const numeric = t.columns.map((_, i) => { const filled = sample.filter((r) => (r[i] ?? '').trim() !== ''); return filled.length > 0 && filled.filter((r) => !isNaN(toNumber(r[i]))).length / filled.length >= 0.8; });
  const distinct = t.columns.map((_, i) => new Set(sample.map((r) => r[i])).size);
  let x = t.columns.findIndex((_, i) => !numeric[i] && distinct[i] > 1);
  if (x < 0) x = 0;
  // Skip number columns that look like row ids (every value different and counting up) when there is a better choice.
  const candidates = numeric.map((n, i) => (n && i !== x ? i : -1)).filter((i) => i >= 0);
  const isId = (i: number) => /^(id|#|no\.?|index|row)$/i.test(t.columns[i].trim());
  const y = candidates.find((i) => !isId(i)) ?? candidates[0];
  return { x, ys: y === undefined ? [] : [y] };
}

export const CHART_SAMPLE = `month,revenue,costs,customers
Jan,42000,31000,310
Feb,45500,32500,342
Mar,51200,33100,398
Apr,49800,34000,405
May,56300,35200,441
Jun,61000,36800,489
Jul,59400,37100,502
Aug,63800,38400,537
`;
