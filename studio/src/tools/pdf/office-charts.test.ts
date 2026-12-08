import { describe, expect, it } from 'vitest';
import * as echarts from 'echarts';
import { strToU8, zipSync } from 'fflate';
import { CHART_TITLE_PLACEHOLDER, tidyCharts } from './_office';

/** A chart as pptx-preview draws one from a file with no chart title and no series colours. */
function drawn(title: string) {
  const host = document.createElement('div');
  const el = document.createElement('div');
  host.appendChild(el);
  const chart = echarts.init(el, null, { renderer: 'svg', width: 400, height: 300 });
  chart.setOption({ title: { text: title }, color: [''], xAxis: { type: 'category', data: ['Q1', 'Q2'] }, yAxis: { type: 'value' }, series: [{ type: 'bar', name: 'Sales', data: [10, 20] }] });
  return { host, chart };
}
const deck = (chartXml: string) => new Blob([zipSync({ 'ppt/charts/chart1.xml': strToU8(chartXml), 'ppt/presentation.xml': strToU8('<p:presentation/>') }) as BlobPart]);

describe('charts in PowerPoint slides', () => {
  it('drops the placeholder title and gives series with no colour the Office colours', async () => {
    const { host, chart } = drawn(CHART_TITLE_PLACEHOLDER);
    await tidyCharts(host, deck('<c:chartSpace><c:chart><c:plotArea/></c:chart></c:chartSpace>'));
    const o = chart.getOption() as { title: { text: string }[]; color: string[] };
    expect(o.title[0].text).toBe('');
    expect(o.color[0]).toBe('#4472C4');
  });
  it('keeps a title the file really has, even when it is the placeholder text', async () => {
    const { host, chart } = drawn(CHART_TITLE_PLACEHOLDER);
    await tidyCharts(host, deck(`<c:chartSpace><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>${CHART_TITLE_PLACEHOLDER}</a:t></a:r></a:p></c:rich></c:tx></c:title></c:chart></c:chartSpace>`));
    expect((chart.getOption() as { title: { text: string }[] }).title[0].text).toBe(CHART_TITLE_PLACEHOLDER);
  });
});
