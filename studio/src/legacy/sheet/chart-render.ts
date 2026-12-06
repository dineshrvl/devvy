/** Drawing a chart without a screen: SVG text for export, and pictures of a sheet's charts for printing. */
import { LIGHT_THEME, chartData, chartOption, chartsOf, type ChartTheme, type SheetChart } from './charts';
import type { LSheet } from './model';
import type { PrintChart } from './print';

/** A chart as a standalone SVG document. */
export async function chartSvg(sheet: LSheet, chart: SheetChart, theme: ChartTheme = LIGHT_THEME, size?: { width: number; height: number }): Promise<string> {
  const echarts = await import('echarts');
  const width = Math.round(size?.width ?? chart.width); const height = Math.round(size?.height ?? chart.height);
  const inst = echarts.init(null as unknown as HTMLElement, null, { renderer: 'svg', ssr: true, width, height });
  try {
    inst.setOption(chartOption(chartData(sheet, chart), chart, theme, true));
    return inst.renderToSVGString();
  } finally { inst.dispose(); }
}

export function svgDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/svg+xml;base64,${btoa(bin)}`;
}

/** Pictures of every chart of the sheets, by sheet index, in light colours for paper. */
export async function chartPictures(sheets: LSheet[]): Promise<Map<string, PrintChart[]>> {
  const out = new Map<string, PrintChart[]>();
  for (const sheet of sheets) {
    const list: PrintChart[] = [];
    for (const chart of chartsOf(sheet)) {
      try { list.push({ src: svgDataUrl(await chartSvg(sheet, chart, LIGHT_THEME)), width: chart.width, height: chart.height, title: chart.title }); } catch { /* a chart that cannot be drawn is left out of the print */ }
    }
    if (list.length) out.set(String(sheet.index), list);
  }
  return out;
}
