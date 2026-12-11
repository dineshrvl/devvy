import { defineTool } from '~/core/types';

export default defineTool({
  id: 'dataframe-studio', name: 'DataFrame Studio', category: 'data', icon: 'Sheet',
  description: 'Load CSV, Excel, JSON or Parquet into a pandas DataFrame and work on it in Python cells, or with buttons that write the pandas code: profile, filter, sort, group, pivot, merge, clean and change types. Results as a table or a chart; export CSV, Excel, JSON, Parquet or a .py script.',
  keywords: ['pandas', 'dataframe', 'python', 'jupyter', 'notebook', 'data science', 'eda', 'data analysis', 'groupby', 'pivot table', 'merge', 'join',
    'clean data', 'fillna', 'dropna', 'parquet', 'read parquet', 'csv to parquet', 'parquet to csv', 'pyodide', 'numpy', 'data wrangling'],
  view: () => import('./_DataFrameView'),
  savesState: true,
  help: {
    summary: 'A small pandas notebook for files. Load one or more data files, and the first becomes df. Write Python in cells, as in Jupyter, or use Actions to filter, sort, group, pivot, merge and clean without writing code: each action adds the pandas code it used as a new cell, so you can read it, change it and keep it.',
    steps: [
      'Add or drop files: CSV, TSV, Excel, JSON, JSON Lines or Parquet. The first becomes df and the others get names from their file names (orders.csv becomes orders). A cell that loads them is added and run.',
      'The first time, Devvy asks to download Python for data once (the size is shown). In the desktop app and VS Code the engine downloads pandas from the Python Package Index; on the web, the browser downloads Python from this site and keeps it.',
      'Write pandas code in a cell and press Run or Ctrl+Enter. The value of the last line is shown: a DataFrame or Series as a table (switch to Chart to plot it), anything else as text. print() output and errors appear above it.',
      'Actions writes the code for you: Profile, Filter rows, Sort, Group by and aggregate, Pivot, Merge two DataFrames, Fill or drop missing values, Change a column type, Rename and Drop columns.',
      'The left side lists the files, the DataFrames with their size and columns (click a column to copy its name), and Export: save a DataFrame as CSV, Excel, JSON or Parquet.',
      'The file button at the top saves every cell as a .py script that runs on its own; History brings back code you ran before.',
    ],
    example: { input: 'df.groupby("region", as_index=False)["units"].sum()', output: 'A table with one row per region and its total units' },
    notes: [
      'Each cell has a time limit (2 minutes by default; up to 10 in the side panel). Stop ends a long run at once. Either way Python is restarted and variables are gone: Run all runs the cells again from the top.',
      'Tables show the first 1,000 rows of a result; Export always writes every row.',
      'Desktop app and VS Code: Python runs on this computer in its own process, with as much memory as the computer has, and reads the files directly. pandas and numpy are about 21 to 28 MB to download, depending on the computer; Parquet adds pyarrow (29 to 55 MB). They are checked against their published checksums and kept in the app data folder.',
      'Web app: Python runs in the browser (Pyodide), about 21 MB the first time and nothing after that; Parquet adds pyarrow (about 10 MB). Browsers limit memory, so files of a few hundred MB are better opened in the desktop app. Excel files are read by the page and handed to pandas as CSV.',
      'Your data never leaves this device in either case.',
      'The cells (not their results) are kept between visits on this device.',
    ],
  },
});
