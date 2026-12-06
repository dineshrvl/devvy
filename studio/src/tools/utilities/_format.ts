import type { OptionSpec, Output } from '~/core/types';

/** How digits are grouped and which decimal mark is used. */
export type NumberStyle = 'intl' | 'indian' | 'eu' | 'space' | 'plain';

export const NUMBER_STYLES: { value: NumberStyle; label: string }[] = [
  { value: 'intl', label: 'International: 1,234,567.89' },
  { value: 'indian', label: 'Indian: 12,34,567.89' },
  { value: 'eu', label: 'European: 1.234.567,89' },
  { value: 'space', label: 'SI: 1 234 567.89' },
  { value: 'plain', label: 'No grouping: 1234567.89' },
];

function groupDigits(int: string, style: NumberStyle): string {
  if (style === 'plain' || int.length <= 3) return int;
  const sep = style === 'eu' ? '.' : style === 'space' ? ' ' : ',';
  if (style === 'indian') {
    // Last three digits, then pairs: 1,23,45,678.
    const tail = int.slice(-3), head = int.slice(0, -3);
    return `${head.replace(/\B(?=(\d{2})+(?!\d))/g, sep)}${sep}${tail}`;
  }
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/** A number with a fixed count of decimals in the chosen grouping style. Does not depend on the device's locale data. */
export function formatNumber(n: number, digits = 2, style: NumberStyle = 'intl'): string {
  if (!isFinite(n)) return '-';
  const fixed = Math.abs(n).toFixed(digits);
  const [int, frac] = fixed.split('.');
  const neg = n < 0 && Number(fixed) !== 0;
  return `${neg ? '-' : ''}${groupDigits(int, style)}${frac ? `${style === 'eu' ? ',' : '.'}${frac}` : ''}`;
}

/** A short spoken size for a large amount: lakh and crore in the Indian style, otherwise thousand, million, billion. */
export function scaleWords(n: number, style: NumberStyle = 'intl'): string {
  const a = Math.abs(n);
  const steps: [number, string][] = style === 'indian'
    ? [[1e7, 'crore'], [1e5, 'lakh'], [1e3, 'thousand']]
    : [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
  for (const [size, word] of steps) {
    if (a >= size) return `${n < 0 ? '-' : ''}${Number((a / size).toFixed(2)).toString()} ${word}`;
  }
  return '';
}

/** The two options every money calculator shares. */
export const formatOptions: OptionSpec[] = [
  { id: 'numfmt', label: 'Number format', kind: 'select', default: 'intl', choices: NUMBER_STYLES, help: 'How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore.' },
  { id: 'cur', label: 'Currency symbol (optional)', kind: 'text', default: '', placeholder: '$, €, ₹, £', help: 'Shown in front of every amount, up to 6 characters. It does not convert between currencies.' },
];

export const styleOf = (opt: Record<string, any>): NumberStyle =>
  (NUMBER_STYLES.some((s) => s.value === opt?.numfmt) ? opt.numfmt : 'intl') as NumberStyle;

// ---- Charts ------------------------------------------------------------------------------------

export interface Series { name: string; color: string; points: [number, number][]; fill?: boolean; dashed?: boolean }
export interface ChartSpec { title: string; xLabel: string; yLabel?: string; series: Series[]; /** Formats axis and tooltip values. */ format?: (n: number) => string; xFormat?: (n: number) => string }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** A round step (1, 2, 2.5 or 5 times a power of ten) that gives about `count` ticks. */
export function niceStep(span: number, count = 5): number {
  if (!(span > 0)) return 1;
  const raw = span / count, pow = 10 ** Math.floor(Math.log10(raw)), f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
}

const compact = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e9) return `${Number((n / 1e9).toFixed(2))}B`;
  if (a >= 1e6) return `${Number((n / 1e6).toFixed(2))}M`;
  if (a >= 1e3) return `${Number((n / 1e3).toFixed(1))}k`;
  return String(Number(n.toFixed(2)));
};

/** A line chart as a self-contained SVG. No scripts and no outside files. */
export function lineChartSvg(spec: ChartSpec): string {
  const W = 760, H = 380, L = 64, R = 16, T = 44, B = 46;
  const all = spec.series.flatMap((s) => s.points);
  if (!all.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"></svg>`;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) === x0 ? x0 + 1 : Math.max(...xs);
  const yLo = Math.min(0, ...ys), yStep = niceStep(Math.max(...ys) - yLo || 1), yHi = Math.max(yStep, Math.ceil(Math.max(...ys) / yStep) * yStep);
  const px = (x: number) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const py = (y: number) => T + (1 - (y - yLo) / (yHi - yLo)) * (H - T - B);
  const fmt = spec.format ?? compact, xf = spec.xFormat ?? ((n: number) => String(Number(n.toFixed(2))));
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title)}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11">`,
    `<rect width="${W}" height="${H}" fill="#fff"/>`, `<text x="${L}" y="18" font-size="13" font-weight="600" fill="#111827">${esc(spec.title)}</text>`];
  let lx = L;
  for (const s of spec.series) {
    out.push(`<line x1="${lx}" x2="${lx + 18}" y1="32" y2="32" stroke="${s.color}" stroke-width="2.5"${s.dashed ? ' stroke-dasharray="5 4"' : ''}/><text x="${lx + 23}" y="36" fill="#374151">${esc(s.name)}</text>`);
    lx += 34 + s.name.length * 6.2;
  }
  for (let y = Math.ceil(yLo / yStep) * yStep; y <= yHi + yStep * 1e-6; y += yStep) {
    out.push(`<line x1="${L}" x2="${W - R}" y1="${py(y).toFixed(1)}" y2="${py(y).toFixed(1)}" stroke="${Math.abs(y) < yStep * 1e-6 ? '#9ca3af' : '#e5e7eb'}"/><text x="${L - 6}" y="${(py(y) + 4).toFixed(1)}" text-anchor="end" fill="#6b7280">${esc(compact(y))}</text>`);
  }
  const xStep = niceStep(x1 - x0, 8);
  for (let x = Math.ceil(x0 / xStep) * xStep; x <= x1 + xStep * 1e-6; x += xStep) {
    out.push(`<line x1="${px(x).toFixed(1)}" x2="${px(x).toFixed(1)}" y1="${H - B}" y2="${H - B + 4}" stroke="#9ca3af"/><text x="${px(x).toFixed(1)}" y="${H - B + 17}" text-anchor="middle" fill="#6b7280">${esc(xf(x))}</text>`);
  }
  out.push(`<text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle" fill="#6b7280">${esc(spec.xLabel)}</text>`);
  if (spec.yLabel) out.push(`<text x="14" y="${(T + H - B) / 2}" text-anchor="middle" fill="#6b7280" transform="rotate(-90 14 ${(T + H - B) / 2})">${esc(spec.yLabel)}</text>`);
  for (const s of spec.series) {
    if (!s.points.length) continue;
    const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${px(p[0]).toFixed(1)} ${py(p[1]).toFixed(1)}`).join('');
    if (s.fill) out.push(`<path d="${d}L${px(s.points[s.points.length - 1][0]).toFixed(1)} ${py(0).toFixed(1)}L${px(s.points[0][0]).toFixed(1)} ${py(0).toFixed(1)}Z" fill="${s.color}" opacity="0.12"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"${s.dashed ? ' stroke-dasharray="5 4"' : ''}/>`);
    // Hover targets with the exact value; thinned so a 30-year monthly schedule stays light.
    const every = Math.max(1, Math.ceil(s.points.length / 120));
    s.points.forEach((p, i) => {
      if (i % every && i !== s.points.length - 1) return;
      out.push(`<circle cx="${px(p[0]).toFixed(1)}" cy="${py(p[1]).toFixed(1)}" r="5" fill="${s.color}" fill-opacity="0"><title>${esc(`${s.name}, ${spec.xLabel.toLowerCase()} ${xf(p[0])}: ${fmt(p[1])}`)}</title></circle>`);
    });
  }
  out.push('</svg>');
  return out.join('');
}

// ---------- interactive charts (ECharts) ----------

/** Everything ECharts needs, as plain JSON: axis labels and tooltip values are formatted here, where the number style is known. */
export interface ChartData { title: string; xLabel: string; series: { name: string; color: string; fill: boolean; dashed: boolean; data: { value: [number, number]; text: string; x: string }[] }[] }
export function chartData(spec: ChartSpec): ChartData {
  const fmt = spec.format ?? compact, xf = spec.xFormat ?? ((n: number) => String(Number(n.toFixed(2))));
  return { title: spec.title, xLabel: spec.xLabel, series: spec.series.map((s) => ({ name: s.name, color: s.color, fill: !!s.fill, dashed: !!s.dashed,
    data: s.points.map(([x, y]) => ({ value: [x, y] as [number, number], text: fmt(y), x: xf(x) })) })) };
}

/**
 * The ECharts option for a chart. Self-contained on purpose (no outside names): its source text is also placed
 * in the preview frame, where it runs against the copy of ECharts loaded there.
 */
export function echartsOption(d: ChartData, animate: boolean): Record<string, unknown> {
  var short = function (n: number) {
    var a = Math.abs(n);
    if (a >= 1e9) return Number((n / 1e9).toFixed(2)) + 'B';
    if (a >= 1e6) return Number((n / 1e6).toFixed(2)) + 'M';
    if (a >= 1e4) return Number((n / 1e3).toFixed(1)) + 'K';
    return String(Number(n.toFixed(2)));
  };
  var escape = function (s: string) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  return {
    animation: animate, animationDuration: 300, backgroundColor: '#ffffff',
    textStyle: { fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif' },
    title: { text: d.title, left: 12, top: 8, textStyle: { fontSize: 14, fontWeight: 600, color: '#111827' } },
    legend: { top: 34, left: 12, itemWidth: 18, itemHeight: 3, icon: 'roundRect', textStyle: { color: '#374151' }, selectedMode: true },
    grid: { left: 12, right: 24, top: 72, bottom: 36, containLabel: true },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'line' }, confine: true,
      formatter: function (items: any[]) {
        if (!items || !items.length) return '';
        var out = '<b>' + escape(d.xLabel + ' ' + items[0].data.x) + '</b>';
        for (var i = 0; i < items.length; i++) out += '<br>' + items[i].marker + escape(items[i].seriesName) + ': <b>' + escape(items[i].data.text) + '</b>';
        return out;
      },
    },
    xAxis: { type: 'value', name: d.xLabel, nameLocation: 'middle', nameGap: 24, min: 'dataMin', max: 'dataMax', axisLabel: { color: '#6b7280' }, splitLine: { show: false } },
    yAxis: { type: 'value', axisLabel: { color: '#6b7280', formatter: short }, splitLine: { lineStyle: { color: '#e5e7eb' } } },
    series: d.series.map(function (s) {
      return { type: 'line', name: s.name, data: s.data, showSymbol: false, smooth: false, sampling: 'lttb', emphasis: { focus: 'series' },
        lineStyle: { width: 2.2, color: s.color, type: s.dashed ? 'dashed' : 'solid' }, itemStyle: { color: s.color }, areaStyle: s.fill ? { color: s.color, opacity: 0.1 } : undefined };
    }),
  };
}

let echartsAsset = '';
/** Address of the ECharts script in the app bundle. Resolved on first use; empty where there is no bundler (tests). */
async function echartsScriptUrl(): Promise<string> {
  if (!echartsAsset) {
    try {
      const m = await import('../../../node_modules/echarts/dist/echarts.common.min.js?url');
      echartsAsset = new URL(m.default, typeof location !== 'undefined' ? location.href : 'http://localhost/').href;
    } catch { echartsAsset = ''; }
  }
  return echartsAsset;
}

const CHART_SPECS = new WeakMap<Output, ChartSpec>();
const page = (body: string) => `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#fff;font-family:system-ui,sans-serif}#chart{position:absolute;inset:0}#fallback{height:100%;display:flex;align-items:center;justify-content:center}#fallback svg{width:100%;height:100%;max-height:100vh}#hint{position:absolute;right:10px;bottom:4px;font-size:11px;color:#9ca3af}</style>${body}`;

/** A chart as an `html` output: the static SVG. Copy and Download give the SVG itself. `interactiveChart` upgrades it. */
export function chartOutput(spec: ChartSpec, filename = 'chart.svg'): Output {
  const svg = lineChartSvg(spec);
  const out: Output = { kind: 'html', html: page(`<div id="fallback">${svg}</div>`), source: svg, filename };
  CHART_SPECS.set(out, spec);
  return out;
}

/**
 * The same chart drawn by ECharts inside the preview frame: hover for the values at a point, click a legend entry
 * to hide or show a series, drag on the plot to zoom and double-click to reset. ECharts is loaded from the app's
 * own files. The static SVG stays underneath and is what shows if the script cannot load.
 */
export function interactiveHtml(spec: ChartSpec, scriptUrl: string): string {
  const svg = lineChartSvg(spec);
  if (!scriptUrl) return page(`<div id="fallback">${svg}</div>`);
  const data = JSON.stringify(chartData(spec)).replace(/</g, '\\u003c');
  return page(`<div id="fallback">${svg}</div><div id="chart" hidden></div><div id="hint" hidden>Hover for values. Click a legend entry to hide a series. Scroll to zoom, double-click to reset.</div>
<script src="${scriptUrl.replace(/"/g, '&quot;')}"></script>
<script>
(function(){
  if(!window.echarts)return;
  var data=${data};
  var build=${echartsOption.toString()};
  var el=document.getElementById('chart');el.hidden=false;document.getElementById('hint').hidden=false;
  var chart=echarts.init(el);
  var option=build(data,true);
  option.dataZoom=[{type:'inside',xAxisIndex:0,filterMode:'none'}];
  chart.setOption(option);
  document.getElementById('fallback').style.display='none';
  el.addEventListener('dblclick',function(){chart.dispatchAction({type:'dataZoom',start:0,end:100});});
  window.addEventListener('resize',function(){chart.resize();});
})();
</script>`);
}

/** The chart as a PNG drawn by ECharts on a canvas of this page. Null where there is no canvas. */
export async function chartPng(spec: ChartSpec, width = 1200, height = 600): Promise<Blob | null> {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    if (!canvas.getContext('2d')) return null;
    const [core, charts, components, renderers] = await Promise.all([import('echarts/core'), import('echarts/charts'), import('echarts/components'), import('echarts/renderers')]);
    core.use([charts.LineChart, components.GridComponent, components.TooltipComponent, components.LegendComponent, components.TitleComponent, renderers.CanvasRenderer]);
    const chart = core.init(canvas as unknown as HTMLElement, null, { width, height, devicePixelRatio: 1 });
    try {
      chart.setOption(echartsOption(chartData(spec), false) as any);
      const url = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
      const bin = atob(url.slice(url.indexOf(',') + 1)), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: 'image/png' });
    } finally { chart.dispose(); }
  } catch { return null; }
}

/** True when the output holds a chart made by `chartOutput`. */
export function hasChart(o: Output): boolean {
  return CHART_SPECS.has(o) || (o.kind === 'multi' && o.parts.some((p) => hasChart(p.output)));
}
/** Make every chart in an output interactive, and add a "Chart (PNG)" part after it where a canvas is available. */
export async function interactiveCharts(o: Output): Promise<Output> {
  const url = await echartsScriptUrl();
  const upgrade = async (out: Output): Promise<{ out: Output; png: Blob | null; name: string }> => {
    const spec = CHART_SPECS.get(out);
    if (!spec || out.kind !== 'html') return { out, png: null, name: '' };
    return { out: { ...out, html: interactiveHtml(spec, url) }, png: await chartPng(spec), name: (out.filename ?? 'chart.svg').replace(/\.svg$/, '.png') };
  };
  if (o.kind !== 'multi') return (await upgrade(o)).out;
  const parts: { title: string; output: Output }[] = [];
  for (const p of o.parts) {
    const r = await upgrade(p.output);
    parts.push({ title: p.title, output: r.out });
    if (r.png) parts.push({ title: `${p.title} (PNG)`, output: { kind: 'image', blob: r.png, filename: r.name } });
  }
  return { ...o, parts };
}

export const CHART_COLORS = ['#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed'];
