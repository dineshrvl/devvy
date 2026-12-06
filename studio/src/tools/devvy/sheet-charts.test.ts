/**
 * SheetVue's charts, the file parts beside the cells (charts, pictures, comments, names, print
 * set-up), printing and the data tools. Everything here runs without the grid; how a chart looks
 * and how it is dragged can only be checked in a browser.
 */
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import * as XLSX from 'xlsx';
import { readDelimited } from '@/sheet/delimited';
import { CHART_TYPES, DARK_THEME, LIGHT_THEME, chartData, chartDataKey, chartOption, cloneChart, newChart, type SheetChart } from '@/sheet/charts';
import { chartSvg, chartPictures } from '@/sheet/chart-render';
import { chartXml, commentsVml, pxToCell, cellToPx, readChartXml } from '@/sheet/xlsx-parts';
import { PIVOT_NOTE, writeXlsx } from '@/sheet/xlsx-write';
import { readOdsStyles, readSpreadsheet, resolveTarget, sheetJsFill } from '@/sheet/xlsx-read';
import { openWorkbook, serializeWorkbook, structureKey, lossNote } from '@/sheet/workbook';
import { jsonToWorkbook, workbookToFullJson } from '@/sheet/export';
import { DEFAULT_PRINT, describePlan, planPages, printHtml, printSettings } from '@/sheet/print';
import { blockOf, findInWorkbook, removeDuplicateRows, replacement, selectionStats } from '@/sheet/data-tools';
import { emptySheet, type LSheet } from '@/sheet/model';
import { XLSXWRITER_FIXTURE } from './_sheet-fixture';

const table = () => readDelimited('Month,North,South,East\nJan,10,20,5\nFeb,15,18,9\nMar,12,25,7\nApr,20,22,11\n', 'Sales').sheet;
const chart = (over: Partial<SheetChart> = {}): SheetChart => ({ ...newChart('A1:D5'), ...over });
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);

describe('chart data', () => {
  it('detects the header row, the label column and which way the series run', () => {
    const d = chartData(table(), chart());
    expect(d).toMatchObject({ seriesIn: 'columns', headerRow: true, labelColumn: true, categories: ['Jan', 'Feb', 'Mar', 'Apr'], categoriesRef: 'Sales!$A$2:$A$5' });
    expect(d.series.map((s) => [s.name, s.values, s.nameRef, s.valuesRef])).toEqual([
      ['North', [10, 15, 12, 20], 'Sales!$B$1', 'Sales!$B$2:$B$5'], ['South', [20, 18, 25, 22], 'Sales!$C$1', 'Sales!$C$2:$C$5'], ['East', [5, 9, 7, 11], 'Sales!$D$1', 'Sales!$D$2:$D$5'],
    ]);
    // a wide table: more columns than rows, so the series run along the rows
    const wide = readDelimited('Region,Q1,Q2,Q3,Q4,Q5\nNorth,1,2,3,4,5\nSouth,6,7,8,9,10\n', 'Wide').sheet;
    const w = chartData(wide, chart({ range: 'A1:F3' }));
    expect(w).toMatchObject({ seriesIn: 'rows', categories: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'], categoriesRef: 'Wide!$B$1:$F$1' });
    expect(w.series.map((s) => [s.name, s.values, s.valuesRef])).toEqual([['North', [1, 2, 3, 4, 5], 'Wide!$B$2:$F$2'], ['South', [6, 7, 8, 9, 10], 'Wide!$B$3:$F$3']]);
    // numbers only: no header, no labels
    const bare = readDelimited('1,2\n3,4\n5,6\n', 'N', { typed: true }).sheet;
    const b = chartData(bare, chart({ range: 'A1:B3' }));
    expect(b).toMatchObject({ headerRow: false, labelColumn: false, categories: ['1', '2', '3'] });
    expect(b.series.map((s) => [s.name, s.values])).toEqual([['Series 1', [1, 3, 5]], ['Series 2', [2, 4, 6]]]);
    // the detection can be overridden, and a sheet name with a space is quoted in the references
    const named = { ...table(), name: 'My Sales' };
    expect(chartData(named, chart({ seriesIn: 'rows', range: 'A1:D5' })).series[0]).toMatchObject({ name: 'Jan', valuesRef: "'My Sales'!$B$2:$D$2" });
    expect(chartData(table(), chart({ headerRow: false, labelColumn: false, range: 'B2:C5' })).series.map((s) => s.name)).toEqual(['Series 1', 'Series 2']);
    // a scatter chart takes its X values from the first column
    const xy = chartData(readDelimited('x,y\n1,2\n2,4\n3,8\n', 'XY').sheet, chart({ range: 'A1:B4', type: 'scatter' }));
    expect(xy).toMatchObject({ numericCategories: true, categoryValues: [1, 2, 3] });
    expect(xy.series).toHaveLength(1);
  });

  it('changes its fingerprint only when the cells it reads change', () => {
    const sheet = table();
    const c = chart({ range: 'A1:B5' });
    const before = chartDataKey(sheet, c);
    sheet.celldata!.find((x) => x.r === 1 && x.c === 3)!.v!.v = 99; // column D: outside the chart
    expect(chartDataKey(sheet, c)).toBe(before);
    sheet.celldata!.find((x) => x.r === 1 && x.c === 1)!.v!.v = 99;
    expect(chartDataKey(sheet, c)).not.toBe(before);
  });
});

describe('chart drawing', () => {
  const data = () => chartData(table(), chart());
  it('builds an option for every chart type', () => {
    const types = Object.fromEntries(CHART_TYPES.map((t) => { const o = chartOption(data(), chart({ type: t.value }), LIGHT_THEME); return [t.value, o.series.map((s: any) => s.type).join(',')]; }));
    expect(types).toEqual({ column: 'bar,bar,bar', bar: 'bar,bar,bar', line: 'line,line,line', area: 'line,line,line', pie: 'pie', doughnut: 'pie', scatter: 'scatter,scatter,scatter', combo: 'bar,bar,line' });
    const bar = chartOption(data(), chart({ type: 'bar' }), LIGHT_THEME);
    expect([bar.xAxis.type, bar.yAxis.type, bar.yAxis.inverse]).toEqual(['value', 'category', true]);
    expect(chartOption(data(), chart({ type: 'area' }), LIGHT_THEME).series[0].areaStyle).toBeTruthy();
    expect(chartOption(data(), chart({ type: 'doughnut' }), LIGHT_THEME).series[0].radius).toEqual(['45%', '70%']);
    expect(chartOption(data(), chart({ type: 'combo', comboLines: 2 }), LIGHT_THEME).series.map((s: any) => s.type)).toEqual(['bar', 'line', 'line']);
  });
  it('applies stacking, titles, legend position, data labels and the theme', () => {
    const stacked = chartOption(data(), chart({ stacking: 'stacked' }), LIGHT_THEME);
    expect(stacked.series.every((s: any) => s.stack === 'total')).toBe(true);
    const pct = chartOption(data(), chart({ stacking: 'percent' }), LIGHT_THEME);
    expect(pct.series.map((s: any) => s.data[0])).toEqual([28.57, 57.14, 14.29]);
    expect(pct.yAxis.max).toBe(100);
    const o = chartOption(data(), chart({ title: 'Sales', xTitle: 'Month', yTitle: 'Units', legend: 'right', dataLabels: true }), DARK_THEME);
    expect(o.title).toMatchObject({ text: 'Sales', textStyle: { color: DARK_THEME.text } });
    expect([o.xAxis.name, o.yAxis.name, o.legend.orient, o.legend.right, o.series[0].label.show, o.color, o.backgroundColor]).toEqual(['Month', 'Units', 'vertical', 6, true, DARK_THEME.palette, 'transparent']);
    expect(chartOption(data(), chart({ legend: 'none' }), LIGHT_THEME).legend).toBeUndefined();
    expect(chartOption(data(), chart(), LIGHT_THEME, true).backgroundColor).toBe('#ffffff');
    const pie = chartOption(data(), chart({ type: 'pie', dataLabels: true }), LIGHT_THEME);
    expect(pie.series[0].data).toEqual([{ name: 'Jan', value: 10 }, { name: 'Feb', value: 15 }, { name: 'Mar', value: 12 }, { name: 'Apr', value: 20 }]);
  });
  it('renders to SVG with the installed ECharts, without a screen', async () => {
    const svg = await chartSvg(table(), chart({ title: 'Quarterly sales' }), LIGHT_THEME, { width: 400, height: 260 });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('width="400"');
    for (const text of ['Quarterly sales', 'North', 'South', 'East', 'Jan', 'Apr']) expect(svg, text).toContain(text);
    expect(svg).toContain(LIGHT_THEME.palette[0]);
    const sheet = table(); (sheet as any).dvCharts = [chart(), chart({ type: 'pie' })];
    const pictures = await chartPictures([sheet]);
    expect(pictures.get(String(sheet.index))!.map((p) => [p.src.slice(0, 26), p.width, p.height])).toEqual([['data:image/svg+xml;base64,', 480, 300], ['data:image/svg+xml;base64,', 480, 300]]);
  });
  it('duplicates a chart under a new id, offset from the first', () => {
    const a = chart(); const b = cloneChart(a);
    expect(b.id).not.toBe(a.id);
    expect([b.left - a.left, b.top - a.top, b.range, b.type]).toEqual([24, 24, a.range, a.type]);
  });
});

describe('charts, pictures, comments, names and print set-up in .xlsx', () => {
  function workbook() {
    const sheet = table();
    (sheet as any).dvCharts = CHART_TYPES.map((t, i) => chart({ type: t.value, title: `Chart ${t.value}`, xTitle: 'Month', yTitle: 'Units', dataLabels: i % 2 === 0, legend: i % 2 ? 'top' : 'right', stacking: t.value === 'column' ? 'stacked' : t.value === 'line' ? 'percent' : 'none', left: 320, top: 10 + i * 320 }));
    (sheet as any).images = { one: { type: '3', src: PNG, originWidth: 1, originHeight: 1, default: { width: 60, height: 40, left: 73, top: 190 }, crop: { width: 60, height: 40, offsetLeft: 0, offsetTop: 0 }, isFixedPos: false, border: {} } };
    sheet.celldata!.find((x) => x.r === 1 && x.c === 1)!.v!.ps = { left: null, top: null, width: null, height: null, value: 'Checked & <approved>', isshow: false };
    (sheet as any).dvPrint = { pageSize: 'Letter', landscape: true, scale: 'fit-width', area: 'A1:D5', repeatRows: 1, gridlines: true, headings: true, breaks: [3], margins: { top: 10, right: 6, bottom: 10, left: 6 } };
    return sheet;
  }

  it('writes each as its own part, in the places Excel looks for them', () => {
    const bytes = writeXlsx([workbook()], { names: { NorthSales: 'Sales!$B$2:$B$5' } });
    const files = unzipSync(bytes);
    expect(Object.keys(files).filter((n) => /chart|drawing|media|comments/.test(n)).sort()).toEqual([
      ...Array.from({ length: 8 }, (_, i) => `xl/charts/chart${i + 1}.xml`), 'xl/comments1.xml', 'xl/drawings/_rels/drawing1.xml.rels', 'xl/drawings/drawing1.xml', 'xl/drawings/vmlDrawing1.vml', 'xl/media/image1.png',
    ].sort());
    const types = part(bytes, '[Content_Types].xml');
    for (const t of ['<Default Extension="png" ContentType="image/png"/>', '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>', 'drawingml.chart+xml', 'spreadsheetml.comments+xml', 'officedocument.drawing+xml']) expect(types).toContain(t);
    const s1 = part(bytes, 'xl/worksheets/sheet1.xml');
    // the schema fixes the order of these sections
    const order = ['<sheetPr', '<sheetData', '<printOptions', '<pageMargins', '<pageSetup', '<rowBreaks', '<drawing ', '<legacyDrawing '].map((t) => s1.indexOf(t));
    expect(order.every((n) => n > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(s1).toContain('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    expect(s1).toContain('<printOptions headings="1" gridLines="1"/>');
    expect(s1).toContain('<pageSetup paperSize="1" orientation="landscape" fitToWidth="1" fitToHeight="0"/>');
    expect(part(bytes, 'xl/worksheets/_rels/sheet1.xml.rels')).toMatch(/relationships\/drawing".*relationships\/vmlDrawing".*relationships\/comments"/);
    const wb = part(bytes, 'xl/workbook.xml');
    expect(wb).toContain('<definedName name="NorthSales">Sales!$B$2:$B$5</definedName>');
    expect(wb).toContain('<definedName name="_xlnm.Print_Area" localSheetId="0">\'Sales\'!$A$1:$D$5</definedName>');
    expect(wb).toContain('<definedName name="_xlnm.Print_Titles" localSheetId="0">\'Sales\'!$1:$1</definedName>');
    expect(part(bytes, 'xl/comments1.xml')).toContain('<comment ref="B2" authorId="0"><text><r><t xml:space="preserve">Checked &amp; &lt;approved&gt;</t></r></text></comment>');
    expect(part(bytes, 'xl/drawings/vmlDrawing1.vml')).toContain('<x:Row>1</x:Row><x:Column>1</x:Column>');
    const c1 = part(bytes, 'xl/charts/chart1.xml');
    expect(c1).toContain('<c:barChart><c:barDir val="col"/><c:grouping val="stacked"/>');
    expect(c1).toContain('<c:tx><c:strRef><c:f>Sales!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>North</c:v></c:pt></c:strCache></c:strRef></c:tx>');
    expect(c1).toContain('<c:val><c:numRef><c:f>Sales!$B$2:$B$5</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="4"/><c:pt idx="0"><c:v>10</c:v></c:pt>');
    expect(c1).toContain('<c:overlap val="100"/>');
    expect(part(bytes, 'xl/charts/chart8.xml')).toMatch(/<c:barChart>.*<\/c:barChart><c:lineChart>.*<\/c:lineChart><c:catAx>/);
    // SheetJS, an independent reader, still opens the workbook and sees the comment
    const sj = XLSX.read(bytes, { type: 'array' });
    expect(sj.Sheets.Sales.B2.c?.[0]?.t).toBe('Checked & <approved>');
    expect(sj.Workbook?.Names?.find((n) => n.Name === 'NorthSales')?.Ref).toBe('Sales!$B$2:$B$5');
  });

  it('reads them back', () => {
    const src = workbook();
    const back = readSpreadsheet(writeXlsx([src], { names: { NorthSales: 'Sales!$B$2:$B$5' } }), 'book.xlsx');
    expect(back.names).toEqual({ NorthSales: 'Sales!$B$2:$B$5' });
    expect(back.warnings).toEqual([]);
    const s = back.sheets[0] as any;
    const pick = (c: SheetChart) => [c.type, c.stacking, c.title, c.xTitle, c.yTitle, c.legend, c.dataLabels, c.left, c.top, c.width, c.height, c.seriesIn, c.headerRow, c.labelColumn];
    const want = (src as any).dvCharts.map((c: SheetChart) => { const p = pick(c); if (c.type === 'pie' || c.type === 'doughnut') { p[3] = ''; p[4] = ''; } p[11] = 'columns'; p[12] = true; p[13] = c.type !== 'scatter'; return p; });
    expect(s.dvCharts.map(pick)).toEqual(want);
    // pie and doughnut hold one series; a scatter chart with text labels numbers its points
    expect(s.dvCharts.map((c: SheetChart) => c.range)).toEqual(['A1:D5', 'A1:D5', 'A1:D5', 'A1:D5', 'A1:B5', 'A1:B5', 'B1:D5', 'A1:D5']);
    const image = Object.values(s.images)[0] as any;
    expect(image.src).toBe(PNG);
    expect(image.default).toEqual({ width: 60, height: 40, left: 73, top: 190 });
    expect(s.celldata.find((x: any) => x.r === 1 && x.c === 1).v.ps).toMatchObject({ value: 'Checked & <approved>', isshow: false });
    expect(printSettings(s)).toEqual({ ...DEFAULT_PRINT, pageSize: 'Letter', landscape: true, scale: 'fit-width', area: 'A1:D5', repeatRows: 1, gridlines: true, headings: true, breaks: [3], margins: { top: 10, right: 6, bottom: 10, left: 6 } });
  });

  it('reads charts, a picture, a comment, a name, the print set-up and conditional-format rules written by XlsxWriter', () => {
    const bytes = Uint8Array.from(atob(XLSXWRITER_FIXTURE), (c) => c.charCodeAt(0));
    const back = readSpreadsheet(bytes, 'fixture.xlsx');
    const s = back.sheets[0] as any;
    expect(back.names).toEqual({ NorthSales: "'Sales Data'!$B$2:$B$5" });
    expect(back.warnings).toEqual(['Sales Data: 1 chart is of a kind SheetVue does not draw (radar, stock, surface, bubble, or data on another sheet) and was left out.']);
    expect(s.dvCharts.map((c: SheetChart) => [c.type, c.stacking, c.range, c.title, c.xTitle, c.yTitle, c.legend, c.dataLabels, c.comboLines])).toEqual([
      ['column', 'stacked', 'A1:D5', 'Stacked columns', 'Month', 'Units', 'top', false, 1],
      ['line', 'none', 'A1:D5', 'Lines', 'Month', 'Units', 'top', true, 1],
      ['pie', 'none', 'A1:B5', 'Pie', '', '', 'top', false, 1],
      ['bar', 'percent', 'A1:D5', 'Bars', 'Month', 'Units', 'top', false, 1],
      ['area', 'none', 'A1:C5', 'Area', 'Month', 'Units', 'top', false, 1],
      ['doughnut', 'none', 'A1:B5', 'Ring', '', '', 'top', false, 1],
      ['scatter', 'none', 'B1:C5', '', '', '', 'right', false, 1],
      ['combo', 'none', 'A1:C5', '', '', '', 'right', false, 1],
    ]);
    // the rebuilt charts read the cells the file's charts named
    expect(chartData(s, s.dvCharts[0]).series.map((x) => [x.name, x.values])).toEqual([['North', [10, 15, 12, 20]], ['South', [20, 18, 25, 22]], ['East', [5, 9, 7, 11]]]);
    expect(chartData(s, s.dvCharts[6])).toMatchObject({ numericCategories: true, categoryValues: [10, 15, 12, 20] });
    expect(s.dvCharts.every((c: SheetChart) => c.width > 400 && c.height > 200 && c.left > 300)).toBe(true);
    const image = Object.values(s.images)[0] as any;
    expect([image.src.startsWith('data:image/png;base64,'), image.default.width, image.default.height, image.default.left]).toEqual([true, 40, 20, 0]);
    expect(s.celldata.find((x: any) => x.r === 1 && x.c === 1).v.ps.value).toBe('Checked by Ana');
    expect(printSettings(s)).toMatchObject({ pageSize: 'A4', landscape: true, scale: 'fit-width', area: 'A1:D5', repeatRows: 1, gridlines: true });
    expect(s.luckysheet_conditionformat_save).toMatchObject([{ type: 'icons', format: { len: '3', leftMin: '0', top: '0' } }, { type: 'default', conditionName: 'formula', conditionValue: ['=B2>15'], format: { cellColor: '#FFFF00' } }]);
    // and SheetVue writes them out again as real parts
    const again = unzipSync(writeXlsx(back.sheets, { names: back.names }));
    expect(Object.keys(again).filter((n) => n.startsWith('xl/charts/')).length).toBe(8);
    expect(strFromU8(again['xl/worksheets/sheet1.xml'])).toContain('<cfRule type="expression" dxfId="0" priority="2"><formula>B2&gt;15</formula></cfRule>');
    expect(strFromU8(again['xl/worksheets/sheet1.xml'])).toContain('<iconSet iconSet="3Arrows">');
  });

  it('writes and reads a chart part of every type on its own', () => {
    const sheet = table();
    for (const t of CHART_TYPES) {
      const c = chart({ type: t.value, title: 'T', legend: 'left', stacking: t.stacking ? 'percent' : 'none' });
      const read = readChartXml(chartXml(c, chartData(sheet, c)))!;
      expect(read, t.value).not.toBeNull();
      expect([read.chart.type, read.chart.stacking, read.chart.title, read.chart.legend, read.sheetName], t.value).toEqual([t.value, t.value === 'combo' ? 'none' : c.stacking, 'T', 'left', 'Sales']);
    }
    expect(readChartXml('<c:chartSpace xmlns:c="x"><c:chart><c:plotArea><c:radarChart/></c:plotArea></c:chart></c:chartSpace>')).toBeNull();
    expect(readChartXml('not xml')).toBeNull();
  });

  it('places anchors by the sheet\'s own column widths and row heights', () => {
    const sheet = { ...emptySheet(), config: { columnlen: { 0: 100, 1: 50 }, rowlen: { 0: 30 }, colhidden: { 2: 0 } } } as LSheet;
    expect([pxToCell(sheet, 0, 'col'), pxToCell(sheet, 120, 'col'), pxToCell(sheet, 160, 'col'), pxToCell(sheet, 40, 'row')]).toEqual([{ index: 0, off: 0 }, { index: 1, off: 20 }, { index: 3, off: 10 }, { index: 1, off: 10 }]);
    expect([cellToPx(sheet, 3, 10, 'col'), cellToPx(sheet, 1, 10, 'row')]).toEqual([160, 40]);
    expect(resolveTarget('xl/worksheets/sheet1.xml', '../drawings/drawing1.xml')).toBe('xl/drawings/drawing1.xml');
    expect(resolveTarget('xl/drawings/drawing1.xml', '/xl/media/image1.png')).toBe('xl/media/image1.png');
    expect(commentsVml([{ r: 4, c: 2, text: 'x' }])).toContain('<x:Anchor>3, 15, 4, 2, 5, 15, 8, 4</x:Anchor>');
  });

  it('writes a pivot table as its values with a note, and says so', () => {
    const pivot = { ...readDelimited('region,Sum of qty\nN,7\nS,4\n', 'Pivot Table1').sheet, isPivotTable: true, pivotTable: { pivot_select_save: {} } } as any;
    const bytes = writeXlsx([table(), pivot]);
    expect(part(bytes, 'xl/comments1.xml')).toContain(`<comment ref="A1" authorId="0"><text><r><t xml:space="preserve">${PIVOT_NOTE}</t></r></text></comment>`);
    expect(Object.keys(unzipSync(bytes)).some((n) => /pivot/i.test(n))).toBe(false);
    const back = readSpreadsheet(bytes, 'p.xlsx').sheets[1];
    expect(back.celldata!.filter((x) => x.v?.v !== undefined).map((x) => x.v!.v)).toEqual(['region', 'Sum of qty', 'N', 7, 'S', 4]);
    expect(lossNote([table(), pivot], 'xlsx')).toMatch(/Pivot tables are written as the values/);
    expect(lossNote([table()], 'xlsx')).toBeNull();
  });

  it('does not turn a formula whose result is kept as text into a Text-format cell', () => {
    const sheet = emptySheet();
    sheet.celldata = [{ r: 0, c: 0, v: { v: '007', m: '007', f: '=TEXT(7,"000")', ct: { fa: '@', t: 's' }, qp: 1 } as any }, { r: 1, c: 0, v: { v: '007', m: '007', ct: { fa: '@', t: 's' } } }];
    const bytes = writeXlsx([sheet]);
    const s1 = part(bytes, 'xl/worksheets/sheet1.xml');
    expect(s1).toContain('<c r="A1" t="str"><f>TEXT(7,"000")</f><v>007</v></c>');
    expect(s1).toMatch(/<c r="A2" s="1" t="s">/);
  });
});

describe('SheetVue\'s own JSON workbook', () => {
  it('keeps formulas, formats, layout, charts and names, and opens again as the same workbook', () => {
    const sheet = table();
    sheet.celldata!.push({ r: 5, c: 1, v: { f: '=SUM(B2:B5)', v: 57, m: '57', ct: { fa: '#,##0', t: 'n' }, bl: 1 } });
    sheet.config = { merge: { '6_0': { r: 6, c: 0, rs: 1, cs: 2 } }, columnlen: { 0: 120 } };
    sheet.frozen = { type: 'row' };
    (sheet as any).dvCharts = [chart({ title: 'Kept' })];
    const text = serializeWorkbook([sheet, emptySheet('Two', 1)], 'json', { names: { Total: 'Sales!$B$6' }, json: { full: true } }) as string;
    const opened = openWorkbook(strToU8(text), 'book.json');
    expect(opened).toMatchObject({ format: 'json', fullJson: true, names: { Total: 'Sales!$B$6' } });
    expect(opened.sheets.map((s) => s.name)).toEqual(['Sales', 'Two']);
    const s = opened.sheets[0] as any;
    expect(s.celldata.find((x: any) => x.r === 5 && x.c === 1).v).toEqual({ f: '=SUM(B2:B5)', v: 57, m: '57', ct: { fa: '#,##0', t: 'n' }, bl: 1 });
    expect([s.config.merge, s.config.columnlen, s.frozen, s.dvCharts[0].title]).toEqual([{ '6_0': { r: 6, c: 0, rs: 1, cs: 2 } }, { 0: 120 }, { type: 'row' }, 'Kept']);
    // a sheet as the grid holds it (2D data, view state) is stored sparsely, without the view state
    const live = { ...sheet, celldata: undefined, data: [[{ v: 1, m: '1' }, null], [null, { v: 2, m: '2' }]], visibledatarow: [20, 40], load: '1' } as any;
    const packed = JSON.parse(workbookToFullJson([live]));
    expect(packed.sheets[0].celldata).toEqual([{ r: 0, c: 0, v: { v: 1, m: '1' } }, { r: 1, c: 1, v: { v: 2, m: '2' } }]);
    expect(['data', 'visibledatarow', 'load'].some((k) => k in packed.sheets[0])).toBe(false);
    // ordinary JSON is still read as a table
    expect(jsonToWorkbook('[{"a":1}]').full).toBeUndefined();
    expect(openWorkbook(strToU8('[{"a":1}]'), 't.json').fullJson).toBe(false);
  });
  it('notices charts and the print set-up in the workbook fingerprint', () => {
    const a = table(); const before = structureKey([a]);
    (a as any).dvCharts = [chart()];
    const withChart = structureKey([a]);
    expect(withChart).not.toBe(before);
    (a as any).dvPrint = { landscape: true };
    expect(structureKey([a])).not.toBe(withChart);
  });
});

describe('.ods and .xls styles', () => {
  it('reads fonts, fills, alignment and borders from an .ods file\'s own styles', () => {
    const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2">
<office:automatic-styles>
<style:style style:name="ce1" style:family="table-cell"><style:table-cell-properties fo:background-color="#ffff00" fo:border="0.74pt solid #ff0000" style:vertical-align="middle" fo:wrap-option="wrap"/><style:paragraph-properties fo:text-align="center"/><style:text-properties fo:font-weight="bold" fo:font-style="italic" fo:color="#0000ff" fo:font-size="14pt" style:text-underline-style="solid" style:font-name="Arial"/></style:style>
<style:style style:name="ce2" style:family="table-cell"><style:table-cell-properties fo:border-bottom="2.5pt solid #000000" fo:border-top="none"/><style:text-properties style:text-line-through-style="solid"/></style:style>
<style:style style:name="co1" style:family="table-column"/>
</office:automatic-styles>
<office:body><office:spreadsheet>
<table:table table:name="Plan"><table:table-column table:number-columns-repeated="3"/>
<table:table-row><table:table-cell table:style-name="ce1" office:value-type="string"><text:p>Head</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2" table:style-name="ce2"/></table:table-row>
<table:table-row table:number-rows-repeated="2"><table:table-cell/><table:table-cell table:style-name="ce1" office:value-type="float" office:value="5"><text:p>5</text:p></table:table-cell><table:table-cell/></table:table-row>
</table:table></office:spreadsheet></office:body></office:document-content>`;
    const bytes = zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'), 'content.xml': strToU8(content), 'styles.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.2"/>'), 'META-INF/manifest.xml': strToU8('<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>') });
    const styles = readOdsStyles(bytes, () => ({ rows: 2, cols: 2 })).get('Plan')!;
    expect(styles.get('0_0')!.cell).toEqual({ bg: '#FFFF00', bl: 1, it: 1, un: 1, fc: '#0000FF', fs: 14, ff: 'Arial', ht: 0, vt: 0, tb: 2 });
    expect(styles.get('0_0')!.border).toEqual({ l: { style: 1, color: '#FF0000' }, r: { style: 1, color: '#FF0000' }, t: { style: 1, color: '#FF0000' }, b: { style: 1, color: '#FF0000' } });
    expect([...styles.keys()].sort()).toEqual(['0_0', '0_1', '0_2', '1_1', '2_1']);
    expect(styles.get('0_2')).toEqual({ cell: { cl: 1 }, border: { l: undefined, r: undefined, t: undefined, b: { style: 13, color: '#000000' } } });
    // through the whole reader: SheetJS gives the values, the styles are laid over them
    const wb = readSpreadsheet(bytes, 'plan.ods');
    const cells = Object.fromEntries(wb.sheets[0].celldata!.map((x) => [`${x.r}_${x.c}`, x.v]));
    expect(cells['0_0']).toMatchObject({ v: 'Head', bl: 1, it: 1, bg: '#FFFF00', fc: '#0000FF', fs: 14, ht: 0 });
    expect(cells['1_1']).toMatchObject({ v: 5, bg: '#FFFF00' });
    expect(cells['0_1']).toMatchObject({ cl: 1 });
    expect(wb.sheets[0].config.borderInfo).toContainEqual({ rangeType: 'cell', value: { row_index: 0, col_index: 1, b: { style: 13, color: '#000000' } } });
    expect(wb.warnings[0]).toMatch(/^OpenDocument file: .*fonts, fills, alignment and borders were read/);
  });

  it('reads the fills and comments SheetJS exposes from .xls, and says what .xls does not give', () => {
    // SheetJS cannot write styled .xls, so this checks an .xls workbook for values and comments,
    // and the mapping of the fill object SheetJS produces when it reads a styled .xls.
    const ws = XLSX.utils.aoa_to_sheet([['Item', 'Qty'], ['Pen', 3]]);
    ws.B3 = { t: 'n', v: 3, f: 'SUM(B2:B2)' };
    ws['!ref'] = 'A1:B3';
    ws.A2.c = [{ a: 'Ana', t: 'Check stock' }];
    ws['!merges'] = [{ s: { r: 3, c: 0 }, e: { r: 3, c: 1 } }];
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, ws, 'Old');
    const xls = new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'biff8' }));
    const back = readSpreadsheet(xls, 'old.xls');
    const cells = Object.fromEntries(back.sheets[0].celldata!.map((x) => [`${x.r}_${x.c}`, x.v]));
    expect(cells['1_0']).toMatchObject({ v: 'Pen', ps: { value: 'Check stock' } });
    expect(cells['2_1']).toMatchObject({ v: 3 });
    expect(back.warnings[0]).toMatch(/^Old \.xls format: .*comments and cell fill colours were read\. Fonts, borders, alignment and frozen panes are not available/);
    // the fill, from the cell-style object SheetJS produces when it reads a styled .xls
    expect([sheetJsFill({ patternType: 'solid', fgColor: { rgb: 'ffcc00' }, bgColor: { indexed: 64 } }), sheetJsFill({ patternType: 'none', fgColor: { rgb: 'FFCC00' } }), sheetJsFill({ patternType: 'solid', fgColor: { rgb: 'FFFFFF' } }), sheetJsFill({ patternType: 'solid', fgColor: { theme: 1 } }), sheetJsFill(undefined)])
      .toEqual(['#FFCC00', undefined, undefined, undefined, undefined]);
  });
});

describe('print', () => {
  const big = () => { const rows = ['Name,Amount,Note']; for (let i = 1; i <= 120; i++) rows.push(`Row ${i},${i * 10},n${i}`); return readDelimited(rows.join('\n'), 'Ledger').sheet; };
  it('cuts a sheet into pages by paper, orientation, margins and row heights', () => {
    const sheet = big();
    const plan = planPages(sheet, DEFAULT_PRINT);
    // A4 portrait with 19 mm margins leaves 259 mm, 978 px: 48 rows of 20 px
    expect([plan.pages.length, plan.pages[0].rows.length, plan.pages[0].rows[0], plan.pages[1].rows[0], plan.scale, plan.pageWidth]).toEqual([3, 48, 0, 48, 1, 657]);
    expect(plan.pages.flatMap((p) => p.rows)).toEqual(Array.from({ length: 121 }, (_, i) => i));
    expect(plan.rowBreaks).toEqual([48, 96]);
    expect(planPages(sheet, { ...DEFAULT_PRINT, landscape: true }).pages.length).toBe(4);
    expect(planPages(sheet, { ...DEFAULT_PRINT, pageSize: 'A3' }).pages.length).toBe(2);
    expect(planPages(sheet, { ...DEFAULT_PRINT, margins: { top: 0, right: 0, bottom: 0, left: 0 } }).pages[0].rows.length).toBe(56);
    expect(describePlan(plan)).toBe('3 pages at 100%. Rows per page: 1-48, 49-96, 97-121.');
    expect(describePlan(planPages(emptySheet(), DEFAULT_PRINT))).toBe('Nothing to print: the sheet is empty.');
  });
  it('repeats header rows, honours the print area and manual breaks, and scales to fit', () => {
    const sheet = big();
    const rep = planPages(sheet, { ...DEFAULT_PRINT, repeatRows: 1 });
    expect([rep.header, rep.pages[0].rows[0], rep.pages[0].rows.length, rep.pages[1].rows[0]]).toEqual([[0], 1, 47, 48]);
    const area = planPages(sheet, { ...DEFAULT_PRINT, area: 'A1:B10' });
    expect([area.pages.length, area.pages[0].rows, area.pages[0].cols]).toEqual([1, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [0, 1]]);
    expect(planPages(sheet, { ...DEFAULT_PRINT, breaks: [10, 20] }).pages.map((p) => p.rows[0])).toEqual([0, 10, 20, 68, 116]);
    const fit = planPages(sheet, { ...DEFAULT_PRINT, scale: 'fit-page' });
    expect(fit.pages.length).toBe(1);
    expect(fit.scale).toBeCloseTo(978 / (121 * 20), 2);
    // 12 columns of 73 px are wider than a portrait page: two pages across, or one when fitted to the width
    const wide = readDelimited(`${Array.from({ length: 12 }, (_, i) => `c${i}`).join(',')}\n${Array.from({ length: 12 }, (_, i) => i).join(',')}\n`, 'Wide').sheet;
    const across = planPages(wide, DEFAULT_PRINT);
    expect([across.pages.length, across.pages[0].cols.length, across.colBreaks]).toEqual([2, 9, [9]]);
    const fitted = planPages(wide, { ...DEFAULT_PRINT, scale: 'fit-width' });
    expect([fitted.pages.length, fitted.scale]).toEqual([1, 0.75]);
    expect(planPages(wide, { ...DEFAULT_PRINT, scale: 50 }).scale).toBe(0.5);
    // hidden rows and columns are left out
    const hidden = { ...big(), config: { rowhidden: { 1: 0, 2: 0 }, colhidden: { 2: 0 } } };
    const hp = planPages(hidden, DEFAULT_PRINT);
    expect([hp.pages[0].rows.slice(0, 3), hp.pages[0].cols]).toEqual([[0, 3, 4], [0, 1]]);
  });
  it('builds the printed document: one section per page, repeated rows, gridlines, headings, merged cells, charts', () => {
    const sheet = big();
    sheet.celldata!.find((x) => x.r === 0 && x.c === 0)!.v = { v: 'Name', m: 'Name', bl: 1, bg: '#FFFF00', ht: 0, mc: { r: 0, c: 0, rs: 1, cs: 2 } };
    sheet.celldata!.find((x) => x.r === 0 && x.c === 1)!.v = { mc: { r: 0, c: 0 } };
    (sheet as any).dvPrint = { repeatRows: 1, gridlines: true, headings: true, landscape: true, pageSize: 'Letter', margins: { top: 10, right: 6, bottom: 10, left: 6 } };
    const { html, pages, settings } = printHtml([sheet, { ...emptySheet('Hidden', 1), hide: 1 }], { title: 'Ledger <2024>', charts: () => [{ src: 'data:image/svg+xml;base64,AAAA', width: 2000, height: 1000, title: 'Sales' }] });
    expect(pages).toBe(5); // four pages of cells and the chart
    expect(settings).toMatchObject({ pageSize: 'Letter', landscape: true });
    expect(html).toContain('<title>Ledger &lt;2024&gt;</title>');
    expect(html).toContain('@page{size:279.4mm 215.9mm;margin:10mm 6mm 10mm 6mm}');
    expect(html.match(/<section class="pg grid"/g)).toHaveLength(4);
    // the header row is on every page, as one merged cell with its style; headings show letters and row numbers
    expect(html.match(/<td colspan="2" style="background:#FFFF00;font-weight:700;text-align:center;vertical-align:bottom;white-space:nowrap">Name<\/td>/g)).toHaveLength(4);
    expect(html.match(/<tr class="hd"><th><\/th><th>A<\/th><th>B<\/th><th>C<\/th><\/tr>/g)).toHaveLength(4);
    expect(html).toContain('<th>121</th>');
    expect(html).toContain('section.grid td{border:0.5px solid #c8ccd2}');
    expect(html).toMatch(/<section class="pg chart"><img alt="Sales" src="data:image\/svg\+xml;base64,AAAA" width="\d+" height="\d+"><\/section>/);
    expect(html).not.toContain('Hidden');
    // without gridlines or headings
    const plain = printHtml([big()], { title: 't' }).html;
    expect(plain).not.toContain('class="pg grid"');
    expect(plain).not.toContain('<th>');
    // the preview lays pages out as sheets of paper and can stop early
    const screen = printHtml([big()], { title: 't', mode: 'screen', maxPages: 2 });
    expect(screen.pages).toBe(2);
    expect(screen.html).toContain('width:210mm;height:297mm');
    expect(printHtml([emptySheet()], { title: 't' }).html).toContain('(nothing to print)');
  });
});

describe('data tools', () => {
  it('removes duplicate rows by the chosen columns, keeping the first of each', () => {
    const sheet = readDelimited('name,city,n\nAna,Rome,1\nana,ROME,2\nBo,Oslo,3\nAna,Oslo,4\nBo,Oslo,3\n', 'D').sheet;
    const grid: any[][] = []; sheet.celldata!.forEach((x) => { (grid[x.r] ??= [])[x.c] = x.v; });
    const live = { ...sheet, data: grid } as LSheet;
    const block = blockOf(live, 0, 0, 5, 2);
    const all = removeDuplicateRows(block, [], true);
    expect([all.removed, all.kept, all.rows.map((r) => r[2]?.v ?? null)]).toEqual([1, 4, ['n', 1, 2, 3, 4, null]]);
    const byName = removeDuplicateRows(block, [0], true);
    expect([byName.removed, byName.rows.map((r) => r[0]?.v ?? null)]).toEqual([3, ['name', 'Ana', 'Bo', null, null, null]]);
    const noHeader = removeDuplicateRows([[{ v: 1 }], [{ v: 1 }], [{ v: '1' }], [null], [null]] as any, [0], false);
    expect([noHeader.removed, noHeader.kept]).toEqual([2, 3]); // the number 1 and the text "1" differ; the two empty rows do not
    expect(block[1][0]).not.toBe(grid[1][0]); // copies: the grid's own cells are not edited
  });
  it('finds text in every visible sheet and works out replacements', () => {
    const a = readDelimited('item,qty\nBlue pen,2\nred PEN,3\n', 'One').sheet;
    a.celldata!.push({ r: 3, c: 0, v: { v: 'pencil', m: 'pencil', f: '="pen"&"cil"' } });
    const b = { ...readDelimited('note\nopen\n', 'Two').sheet, order: 1 };
    const hidden = { ...readDelimited('pen\n', 'Hidden').sheet, order: 2, hide: 1 };
    const sheets = [b, a, hidden];
    expect(findInWorkbook(sheets, 'pen').map((f) => `${f.sheet}!${f.ref}`)).toEqual(['One!A2', 'One!A3', 'One!A4', 'Two!A2']);
    expect(findInWorkbook(sheets, 'pen', { matchCase: true }).map((f) => f.ref)).toEqual(['A2', 'A4', 'A2']);
    expect(findInWorkbook(sheets, 'open', { wholeCell: true }).map((f) => f.sheet)).toEqual(['Two']);
    expect(findInWorkbook(sheets, '"cil"', { inFormulas: true }).map((f) => f.ref)).toEqual(['A4']);
    expect(findInWorkbook(sheets, 'p.n').length).toBe(0); // not a pattern unless asked
    expect(findInWorkbook(sheets, 'p.n', { regex: true }).length).toBe(4);
    expect(findInWorkbook(sheets, '')).toEqual([]);
    const found = findInWorkbook(sheets, 'pen');
    expect(replacement(found[0], { v: 'Blue pen' }, 'pen', 'marker')).toBe('Blue marker');
    expect(replacement(found[1], { v: 'red PEN' }, 'pen', '$&s')).toBe('red $&s'); // the replacement is literal text
    expect(replacement(found[2], { v: 'pencil', f: '="pen"&"cil"' }, 'pen', 'x')).toBeNull(); // a formula's result is not edited
    expect(replacement(found[2], { v: 'pencil', f: '="pen"&"cil"' }, 'pen', 'sten', { inFormulas: true })).toBe('="sten"&"cil"');
    expect(replacement({ sheet: 'One', order: 0, r: 1, c: 1, ref: 'B2', text: '2' }, { v: 2 }, '2', '20')).toBe(20);
  });
  it('totals the selection as a status bar does', () => {
    const data = [[{ v: 'n' }, { v: 'x' }], [{ v: 1 }, { v: 'a' }], [{ v: 2.5 }, null], [{ v: 4 }, { v: true }], [{ v: 100 }, { v: 8 }]] as any;
    const sheet = { ...emptySheet(), data, config: { rowhidden: { 4: 0 } } } as LSheet;
    expect(selectionStats(sheet, [{ row: [0, 4], column: [0, 0] }])).toEqual({ count: 4, numbers: 3, sum: 7.5, average: 2.5, min: 1, max: 4 });
    expect(selectionStats(sheet, [{ row: [0, 3], column: [0, 1] }, { row: [1, 1], column: [0, 0] }])).toMatchObject({ count: 7, numbers: 3, sum: 7.5 });
    expect(selectionStats(sheet, [{ row: [0, 0], column: [1, 1] }])).toEqual({ count: 1, numbers: 0, sum: 0, average: null, min: null, max: null });
    expect(selectionStats(null, [{ row: [0, 9], column: [0, 9] }]).count).toBe(0);
    expect(selectionStats({ ...emptySheet(), data: [[{ v: 0.1 }, { v: 0.2 }]] } as any, [{ row: [0, 0], column: [0, 1] }]).sum).toBe(0.3);
  });
});
