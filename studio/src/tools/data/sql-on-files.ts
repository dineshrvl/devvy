import { defineTool } from '~/core/types';

export default defineTool({
  id: 'sql-on-files', name: 'SQL on Files', category: 'data', icon: 'DatabaseZap',
  description: 'Drop CSV, JSON, Parquet or Excel files and query them with SQL: each file becomes a table, joins across files work, and results go to a grid or a chart with export to CSV, JSON or Excel. DuckDB, on this computer or in the browser.',
  keywords: ['duckdb', 'sql', 'query csv', 'sql on csv', 'query parquet', 'parquet', 'query json', 'query excel', 'csv sql', 'join csv files', 'csvq', 'q text as data',
    'data science', 'analytics', 'olap', 'select from csv'],
  view: () => import('./_SqlFilesView'),
  savesState: true,
  help: {
    summary: 'Ask questions of data files with SQL, without importing them into a database. Each file you add becomes a table named after it, so SELECT * FROM sales reads sales.csv, and one query can join several files. It is the same DuckDB as Database Studio\'s file connections, in a screen made for files you drop.',
    steps: [
      'Add or drop files: CSV, TSV, JSON, JSON Lines, Parquet or Excel. Each one is listed on the left as a table with its columns and their types.',
      'The first time, Devvy asks to download DuckDB once (the size is shown).',
      'Write a query (DuckDB\'s SQL: GROUP BY ALL, QUALIFY, PIVOT, list functions and the rest) and press Run or Ctrl+Enter. Select part of the text to run only that.',
      'Results appear in a grid: click a heading to sort, click a cell to copy it, and Export for CSV, JSON or Excel. Chart plots the result.',
      'Click a table name to start a query for it; the X removes a table.',
    ],
    example: { input: 'SELECT region, sum(units * unit_price) AS revenue FROM sales GROUP BY ALL ORDER BY revenue DESC', output: 'Revenue per region, largest first' },
    notes: [
      'Desktop app and VS Code: DuckDB runs on the engine and is downloaded once (16 to 25 MB depending on the computer), the same add-on Database Studio uses. For a .duckdb database file or files you want to keep as a saved connection, use Database Studio.',
      'Web app: DuckDB runs in the browser with Python (about 22 MB the first time, kept by the browser). Your files never leave this device.',
      'Excel: the first sheet is read by the page and handed to DuckDB as CSV.',
      'A result shows up to the row limit chosen at the top (1,000 by default). Queries have a 5-minute time limit; Stop ends one at once.',
      'The query text is kept between visits on this device; the files are not.',
    ],
  },
});
