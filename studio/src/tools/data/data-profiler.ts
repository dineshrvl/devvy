import { defineTool } from '~/core/types';

export default defineTool({
  id: 'data-profiler', name: 'Data Profiler', category: 'data', icon: 'ChartColumnBig',
  description: 'Profile a CSV, Excel, JSON or JSON Lines file: type, missing share, distinct values, min, max, mean, median, standard deviation, top values and a histogram for each column, a correlation matrix, and a one-file HTML report.',
  keywords: ['profile', 'profiling', 'data profiling', 'eda', 'exploratory data analysis', 'data quality', 'describe', 'pandas describe', 'pandas profiling',
    'ydata profiling', 'missing values', 'null count', 'distinct values', 'histogram', 'correlation', 'correlation matrix', 'column statistics', 'data science', 'dataframe'],
  view: () => import('./_ProfilerView'),
  savesState: true,
  help: {
    summary: 'A quick first look at a dataset before you analyse it. For every column you see what kind of data it holds, how much is missing, how many different values there are and how the numbers are spread, with a histogram and the most common values. Numeric columns also get a correlation matrix. It all runs on this device, with no Python, so it works in the browser, the desktop app, VS Code and on a phone.',
    steps: [
      'Open or drop a file (CSV, TSV, Excel, JSON or JSON Lines), paste a table from a spreadsheet, or try the sample.',
      'Read the totals at the top: rows, columns, missing cells and rows that appear more than once.',
      'Each column card shows its type and statistics. Numbers get min, max, mean, median, standard deviation, quartiles and a histogram; dates the earliest and latest; text the shortest and longest length. Hover over a bar to see its range and count.',
      'The correlation matrix at the bottom compares every pair of numeric columns: red for columns that rise together, blue for one that falls as the other rises.',
      'Download the HTML report to share the profile: one file, readable in any browser, with nothing loaded from the internet. JSON copies the raw numbers.',
    ],
    example: { input: 'salary column: 52000, 61000, (empty), 75000', output: 'Type integer, 1 missing (25%), mean 62,666.67, median 61,000, std 11,590.23' },
    notes: [
      'The statistics follow pandas: the standard deviation is the sample one (divided by n - 1), quartiles are interpolated, and correlation is Pearson\'s over the rows where both columns have a number. Results match df.describe() and df.corr().',
      'Missing means an empty cell or one of NA, N/A, null, NaN, None and -. Missing cells are left out of every statistic.',
      'A column is a number column when at least 95% of its values are numbers; the others are counted under "Not of this type", so one stray word does not hide the statistics.',
      'Large files are read and profiled in a background worker, so the page stays responsive. The whole file is read into memory, so files of a few hundred MB need a computer with enough memory.',
      'Parquet is binary: open it in DataFrame Studio or SQL on Files, which read Parquet, and export it as CSV to profile it here.',
      'The correlation matrix covers up to 40 numeric columns.',
    ],
  },
});
