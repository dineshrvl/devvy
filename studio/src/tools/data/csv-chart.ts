import { defineTool } from '~/core/types';

export default defineTool({
  id: 'csv-charts', name: 'CSV Chart', category: 'data', icon: 'ChartLine',
  description: 'Draw a bar, line, area, scatter, pie or histogram chart from CSV data: several series, a second axis, sums, averages and counts per category, and export as PNG, SVG or data.',
  keywords: ['graph', 'plot', 'visualise', 'bar chart', 'line chart', 'pie chart', 'histogram', 'pivot', 'svg'],
  view: () => import('./_CsvChartView'),
  savesState: true,
  help: {
    summary: 'Draws a chart from CSV data without a spreadsheet. Paste a table or load a file, pick the chart type and the columns, and download the picture. Six types are available: bar, line, area, scatter, pie and histogram.',
    steps: [
      'Paste CSV on the left or drop a file. The first row must hold the column names.',
      'Choose a chart type at the top.',
      'In Settings, pick the column for the X axis (the labels along the bottom) and click one or more number columns for the Y axis. Each becomes its own series.',
      'If several rows share the same X value, choose how to combine them under "Rows that share an X value": sum, average, median, count and so on.',
      'Add a title and axis titles if wanted, then download PNG or SVG, or copy the chart as an image.',
    ],
    notes: [
      'The columns are guessed when data is loaded. Change them in Settings if the guess is wrong.',
      'With no Y column chosen, the chart counts the rows for each X value.',
      '"Split into series by" draws one series for each value of another column, using the first Y column only. The eight most common values get their own series and the rest are combined as "Other".',
      'The small R button on a Y column draws it as a line against a second axis on the right. Use it when two series have very different sizes.',
      'A pie chart uses one column for slice size and shows 12 slices at most by default; the smallest are combined as "Other". A histogram counts how many values of one column fall into each range. A scatter chart needs numbers on both axes.',
      'Cells that are not numbers are left out of the chart without a warning.',
      'A logarithmic axis cannot show zero or negative values.',
      'PNG is saved at twice the size on screen. SVG is a vector file that stays sharp at any size, for documents and print. "Data CSV" downloads the numbers the chart shows, after combining.',
      'Files larger than 1 MB are charted straight from the file and are not shown as text. For more than 2,000 rows, rows are summed per X value unless you choose otherwise.',
      'Pasted data is remembered on this device. The chart settings are not, apart from the chart type.',
    ] },
  aliases: [{ id: 'csv-chart', name: 'CSV chart', keywords: ['csv to chart', 'plot csv', 'graph csv'] }],
});
