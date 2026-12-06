/**
 * SheetVue's charts: what a chart is, how its data is read from the cells, and the ECharts
 * option that draws it. Charts are kept on their sheet (`sheet.dvCharts`), so they travel with
 * the workbook into drafts, saved tabs and files.
 */
import { cellRaw, cellRef, cellText, colName, forEachCell, parseRange, type LCell, type LSheet } from './model';

export type ChartType = 'column' | 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter' | 'combo';
export type Stacking = 'none' | 'stacked' | 'percent';
export interface SheetChart {
  id: string;
  type: ChartType;
  stacking?: Stacking;
  /** Source cells on the chart's own sheet, e.g. "A1:D6". */
  range: string;
  /** Where the series run. 'auto' follows Excel: along the longer side of the range. */
  seriesIn?: 'auto' | 'columns' | 'rows';
  /** Whether the first row / first column of the range holds names. 'auto' looks at the cells. */
  headerRow?: 'auto' | boolean;
  labelColumn?: 'auto' | boolean;
  title?: string; xTitle?: string; yTitle?: string;
  legend?: 'top' | 'bottom' | 'left' | 'right' | 'none';
  dataLabels?: boolean;
  /** Combo: how many of the last series are drawn as lines (the rest are columns). */
  comboLines?: number;
  /** Position and size over the grid, in pixels from the sheet's top-left cell. */
  left: number; top: number; width: number; height: number;
  /** Set on a chart read from a file in a form SheetVue does not draw: it is kept as this picture. */
  picture?: string;
}

export const CHART_TYPES: { value: ChartType; label: string; stacking: boolean }[] = [
  { value: 'column', label: 'Column', stacking: true }, { value: 'bar', label: 'Bar', stacking: true }, { value: 'line', label: 'Line', stacking: true },
  { value: 'area', label: 'Area', stacking: true }, { value: 'pie', label: 'Pie', stacking: false }, { value: 'doughnut', label: 'Doughnut', stacking: false },
  { value: 'scatter', label: 'Scatter', stacking: false }, { value: 'combo', label: 'Combo (columns and line)', stacking: false },
];
export const chartsOf = (sheet: LSheet | null | undefined): SheetChart[] => (Array.isArray((sheet as any)?.dvCharts) ? (sheet as any).dvCharts : []);
let seq = 0;
export const newChartId = () => `chart_${Date.now().toString(36)}_${(seq++).toString(36)}`;

export function newChart(range: string, type: ChartType = 'column', at: { left: number; top: number } = { left: 120, top: 60 }): SheetChart {
  return { id: newChartId(), type, stacking: 'none', range, seriesIn: 'auto', headerRow: 'auto', labelColumn: 'auto', title: '', xTitle: '', yTitle: '', legend: 'bottom', dataLabels: false, comboLines: 1, left: at.left, top: at.top, width: 480, height: 300 };
}

export interface Series { name: string; values: (number | null)[]; nameRef?: string; valuesRef: string }
export interface ChartData {
  categories: string[]; categoriesRef?: string; series: Series[];
  seriesIn: 'columns' | 'rows'; headerRow: boolean; labelColumn: boolean;
  /** True when the category cells are numbers (a scatter chart then uses them as X values). */
  numericCategories: boolean; categoryValues: (number | null)[];
}

const quoteSheet = (name: string) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`);
const absRef = (sheet: string, r1: number, c1: number, r2: number, c2: number) => `${quoteSheet(sheet)}!$${colName(c1)}$${r1 + 1}${r1 === r2 && c1 === c2 ? '' : `:$${colName(c2)}$${r2 + 1}`}`;

/** Read a chart's numbers and names from its sheet. */
export function chartData(sheet: LSheet, chart: Pick<SheetChart, 'range' | 'seriesIn' | 'headerRow' | 'labelColumn'> & { type?: ChartType }): ChartData {
  const { s, e } = parseRange(chart.range.replace(/^.*!/, '').replace(/\$/g, ''));
  const rows = e.r - s.r + 1; const cols = e.c - s.c + 1;
  const cells: (LCell | null)[][] = Array.from({ length: rows }, () => new Array(cols).fill(null));
  if (Array.isArray(sheet.data) && sheet.data.length) { for (let r = 0; r < rows; r++) { const row = sheet.data[s.r + r]; if (row) for (let c = 0; c < cols; c++) cells[r][c] = row[s.c + c] ?? null; } }
  else forEachCell(sheet, (r, c, cell) => { if (r >= s.r && r <= e.r && c >= s.c && c <= e.c) cells[r - s.r][c - s.c] = cell; });
  const raw = (r: number, c: number) => cellRaw(cells[r]?.[c]);
  const isNum = (r: number, c: number) => typeof raw(r, c) === 'number' && cells[r][c]?.ct?.t !== 'd';
  const isLabel = (r: number, c: number) => { const v = raw(r, c); return v !== null && (typeof v !== 'number' || cells[r][c]?.ct?.t === 'd'); };

  // A header row: more than one row, and the first row holds names where the rows below hold numbers.
  let headerRow: boolean;
  if (typeof chart.headerRow === 'boolean') headerRow = chart.headerRow && rows > 1;
  else {
    let named = 0; let numericBelow = 0;
    for (let c = 0; c < cols; c++) { if (isLabel(0, c)) named++; for (let r = 1; r < rows; r++) if (isNum(r, c)) { numericBelow++; break; } }
    headerRow = rows > 1 && named > 0 && numericBelow > 0 && !Array.from({ length: cols }, (_, c) => c).some((c) => isNum(0, c) && cols > 1 && c > 0);
  }
  const r0 = headerRow ? 1 : 0;
  let labelColumn: boolean;
  if (typeof chart.labelColumn === 'boolean') labelColumn = chart.labelColumn && cols > 1;
  else if (chart.type === 'scatter') labelColumn = cols > 1; // the first column gives the X values
  else {
    let labels = 0; let filled = 0;
    for (let r = r0; r < rows; r++) { if (raw(r, 0) !== null) filled++; if (isLabel(r, 0)) labels++; }
    labelColumn = cols > 1 && filled > 0 && labels === filled;
  }
  const c0 = labelColumn ? 1 : 0;
  const dataRows = rows - r0; const dataCols = cols - c0;
  const seriesIn = chart.seriesIn === 'rows' || chart.seriesIn === 'columns' ? chart.seriesIn : dataRows >= dataCols ? 'columns' : 'rows';
  const name = sheet.name;
  const value = (r: number, c: number): number | null => { const v = raw(r, c); return typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && isFinite(Number(v)) ? Number(v) : null; };
  const text = (r: number, c: number) => cellText(cells[r]?.[c]);
  const series: Series[] = [];
  let categories: string[]; let categoriesRef: string | undefined; let categoryValues: (number | null)[];
  if (seriesIn === 'columns') {
    categories = Array.from({ length: dataRows }, (_, i) => (labelColumn ? text(r0 + i, 0) : String(i + 1)));
    categoryValues = Array.from({ length: dataRows }, (_, i) => (labelColumn ? value(r0 + i, 0) : i + 1));
    if (labelColumn && dataRows > 0) categoriesRef = absRef(name, s.r + r0, s.c, e.r, s.c);
    for (let c = c0; c < cols; c++) {
      series.push({
        name: headerRow && text(0, c) !== '' ? text(0, c) : `Series ${c - c0 + 1}`,
        nameRef: headerRow && text(0, c) !== '' ? absRef(name, s.r, s.c + c, s.r, s.c + c) : undefined,
        values: Array.from({ length: dataRows }, (_, i) => value(r0 + i, c)),
        valuesRef: absRef(name, s.r + r0, s.c + c, e.r, s.c + c),
      });
    }
  } else {
    categories = Array.from({ length: dataCols }, (_, i) => (headerRow ? text(0, c0 + i) : String(i + 1)));
    categoryValues = Array.from({ length: dataCols }, (_, i) => (headerRow ? value(0, c0 + i) : i + 1));
    if (headerRow && dataCols > 0) categoriesRef = absRef(name, s.r, s.c + c0, s.r, e.c);
    for (let r = r0; r < rows; r++) {
      series.push({
        name: labelColumn && text(r, 0) !== '' ? text(r, 0) : `Series ${r - r0 + 1}`,
        nameRef: labelColumn && text(r, 0) !== '' ? absRef(name, s.r + r, s.c, s.r + r, s.c) : undefined,
        values: Array.from({ length: dataCols }, (_, i) => value(r, c0 + i)),
        valuesRef: absRef(name, s.r + r, s.c + c0, s.r + r, e.c),
      });
    }
  }
  const numericCategories = categoryValues.length > 0 && categoryValues.every((v) => v !== null);
  return { categories, categoriesRef, series, seriesIn, headerRow, labelColumn, numericCategories, categoryValues };
}

/** A fingerprint of the cells a chart reads, so a chart is redrawn only when they change. */
export function chartDataKey(sheet: LSheet, chart: SheetChart): string {
  const d = chartData(sheet, chart);
  return JSON.stringify([d.categories, d.series.map((s) => [s.name, s.values])]);
}

export interface ChartTheme { text: string; muted: string; line: string; background: string; palette: string[] }
/** Series colours: the app's accent first, then colours that stay apart for colour-blind readers, in light and dark. */
export const PALETTE_LIGHT = ['#059669', '#2563eb', '#d97706', '#9333ea', '#dc2626', '#0891b2', '#ca8a04', '#db2777', '#4b5563', '#65a30d'];
export const PALETTE_DARK = ['#10b981', '#60a5fa', '#f59e0b', '#c084fc', '#f87171', '#22d3ee', '#facc15', '#f472b6', '#9ca3af', '#a3e635'];
export const LIGHT_THEME: ChartTheme = { text: '#16181d', muted: '#525866', line: '#e4e6eb', background: '#ffffff', palette: PALETTE_LIGHT };
export const DARK_THEME: ChartTheme = { text: '#e8eaee', muted: '#a0a6b2', line: '#2a2e35', background: '#0f1013', palette: PALETTE_DARK };

/** The app's current colours, read from its CSS variables. */
export function themeFromDocument(dark: boolean): ChartTheme {
  const base = dark ? DARK_THEME : LIGHT_THEME;
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return base;
  const css = getComputedStyle(document.documentElement);
  const rgb = (name: string, fallback: string) => { const v = css.getPropertyValue(name).trim(); const m = /^(\d+)\s+(\d+)\s+(\d+)$/.exec(v); return m ? `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : fallback; };
  const accent = rgb('--accent', base.palette[0]);
  return { text: rgb('--fg', base.text), muted: rgb('--fg-muted', base.muted), line: rgb('--line', base.line), background: rgb('--panel', base.background), palette: [accent, ...base.palette.slice(1)] };
}

/** The ECharts option for a chart. `forExport` gives it a solid background. */
export function chartOption(data: ChartData, chart: SheetChart, theme: ChartTheme, forExport = false): Record<string, any> {
  const legendPos = chart.legend ?? 'bottom';
  const showLegend = legendPos !== 'none' && (data.series.length > 1 || chart.type === 'pie' || chart.type === 'doughnut');
  const vertical = legendPos === 'left' || legendPos === 'right';
  const text = { color: theme.text, fontFamily: 'Inter, system-ui, sans-serif', fontSize: 11 };
  const option: Record<string, any> = {
    color: theme.palette, animation: false, textStyle: text,
    backgroundColor: forExport ? theme.background : 'transparent',
    title: chart.title ? { text: chart.title, left: 'center', top: 6, textStyle: { color: theme.text, fontSize: 13, fontWeight: 600 } } : undefined,
    tooltip: { trigger: chart.type === 'pie' || chart.type === 'doughnut' || chart.type === 'scatter' ? 'item' : 'axis', confine: true },
    legend: showLegend ? { type: 'scroll', orient: vertical ? 'vertical' : 'horizontal', [legendPos]: legendPos === 'top' ? (chart.title ? 28 : 6) : 6, ...(vertical ? { top: 'middle' } : { left: 'center' }), textStyle: { color: theme.muted, fontSize: 11 } } : undefined,
  };
  const top = (chart.title ? 34 : 14) + (showLegend && legendPos === 'top' ? 24 : 0);
  const grid = { left: 12 + (showLegend && legendPos === 'left' ? 110 : 0) + (chart.yTitle ? 18 : 0), right: 18 + (showLegend && legendPos === 'right' ? 110 : 0), top, bottom: 10 + (showLegend && legendPos === 'bottom' ? 28 : 0) + (chart.xTitle ? 18 : 0), containLabel: true };
  const label = chart.dataLabels ? { show: true, color: theme.text, fontSize: 10 } : { show: false };

  if (chart.type === 'pie' || chart.type === 'doughnut') {
    const s = data.series[0];
    option.series = [{
      type: 'pie', name: s?.name ?? '', radius: chart.type === 'doughnut' ? ['45%', '70%'] : '70%',
      center: [legendPos === 'left' && showLegend ? '58%' : legendPos === 'right' && showLegend ? '42%' : '50%', `${50 + (chart.title ? 4 : 0) + (showLegend && legendPos === 'top' ? 4 : showLegend && legendPos === 'bottom' ? -4 : 0)}%`],
      data: (s?.values ?? []).map((v, i) => ({ name: data.categories[i] ?? String(i + 1), value: v ?? 0 })),
      label: chart.dataLabels ? { show: true, color: theme.text, fontSize: 10, formatter: '{b}: {d}%' } : { show: false }, labelLine: { show: !!chart.dataLabels },
      itemStyle: { borderColor: theme.background, borderWidth: 1 },
    }];
    return option;
  }
  const axisLine = { lineStyle: { color: theme.line } };
  const axisLabel = { color: theme.muted, fontSize: 10 };
  const nameStyle = { color: theme.muted, fontSize: 11 };
  const valueAxis = (name?: string) => ({ type: 'value', name: name || undefined, nameLocation: 'middle', nameGap: 36, nameTextStyle: nameStyle, axisLine, axisLabel, splitLine: { lineStyle: { color: theme.line } }, ...(chart.stacking === 'percent' ? { max: 100, axisLabel: { ...axisLabel, formatter: '{value}%' } } : {}) });
  const categoryAxis = (name?: string) => ({ type: 'category', data: data.categories, name: name || undefined, nameLocation: 'middle', nameGap: 26, nameTextStyle: nameStyle, axisLine, axisLabel, axisTick: { alignWithLabel: true, lineStyle: { color: theme.line } } });
  option.grid = grid;

  if (chart.type === 'scatter') {
    // The first column gives X; with no numeric labels the points are numbered 1, 2, 3.
    const xs = data.numericCategories ? data.categoryValues : data.categories.map((_, i) => i + 1);
    option.xAxis = { ...valueAxis(chart.xTitle), nameGap: 26, scale: true };
    option.yAxis = { ...valueAxis(chart.yTitle), scale: true };
    option.series = data.series.map((s) => ({ type: 'scatter', name: s.name, symbolSize: 8, label: { ...label, position: 'top', formatter: (p: any) => String(p.value?.[1] ?? '') }, data: s.values.map((v, i) => [xs[i], v]).filter((p) => p[0] !== null && p[1] !== null) }));
    return option;
  }
  const horizontal = chart.type === 'bar';
  option.xAxis = horizontal ? valueAxis(chart.xTitle) : categoryAxis(chart.xTitle);
  option.yAxis = horizontal ? { ...categoryAxis(chart.yTitle), nameGap: 60, inverse: true } : valueAxis(chart.yTitle);
  const stack = chart.stacking && chart.stacking !== 'none' && chart.type !== 'combo' ? 'total' : undefined;
  const totals = chart.stacking === 'percent' ? data.categories.map((_, i) => data.series.reduce((t, s) => t + Math.abs(s.values[i] ?? 0), 0)) : null;
  const lines = chart.type === 'combo' ? Math.max(1, Math.min(data.series.length - 1, chart.comboLines ?? 1)) : 0;
  option.series = data.series.map((s, i) => {
    const asLine = chart.type === 'line' || chart.type === 'area' || (chart.type === 'combo' && data.series.length > 1 && i >= data.series.length - lines);
    const values = totals && stack ? s.values.map((v, k) => (v === null || !totals[k] ? null : Math.round((v / totals[k]) * 10000) / 100)) : s.values;
    return {
      type: asLine ? 'line' : 'bar', name: s.name, data: values, stack, label: { ...label, position: asLine ? 'top' : stack ? 'inside' : horizontal ? 'right' : 'top' },
      ...(asLine ? { symbolSize: 5, lineStyle: { width: 2 }, connectNulls: false, ...(chart.type === 'area' ? { areaStyle: { opacity: stack ? 0.7 : 0.25 } } : {}) } : { barMaxWidth: 40 }),
    };
  });
  return option;
}

/** Move the charts of a sheet copy onto fresh ids (a duplicated sheet must not share them). */
export function cloneChart(chart: SheetChart, offset = 24): SheetChart { return { ...chart, id: newChartId(), left: chart.left + offset, top: chart.top + offset }; }
export const rangeText = (r: { row: number[]; column: number[] }) => `${cellRef(r.row[0], r.column[0])}:${cellRef(r.row[1], r.column[1])}`;
