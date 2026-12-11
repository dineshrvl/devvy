import { defineTool } from '~/core/types';

export default defineTool({
  id: 'csv-grid', name: 'CSV Studio', category: 'data', icon: 'Sheet',
  description: 'Open a CSV file of any size in a spreadsheet grid, read in a background thread on this device. Typed column filters, multi-column sort, find and replace, cell and column editing with undo, and export to CSV, TSV, JSON, SQL or Excel.',
  keywords: ['spreadsheet', 'viewer', 'editor', 'table', 'grid', 'explore', 'filter', 'excel', 'sql'],
  view: () => import('./_CsvStudioView'),
  savesState: true,
  help: {
    summary: 'A spreadsheet-style screen for looking at and editing a CSV file. CSV (comma-separated values) is a plain-text table with one row per line. Open a file of any size, search and filter the rows, sort them, correct values, add or remove rows and columns, then save the file or export it in another format.',
    steps: [
      'Drop a CSV or TSV file on the screen, choose one, or paste CSV text and press "Open as a table". Sample loads a small example.',
      'Find rows: type in the search box to keep rows that contain every word you type, in any column. Click a column heading to see its type, statistics and most common values, and to add a filter for that column.',
      'Sort: click the arrow at the right of a column heading. Hold Shift and click another to sort by several columns.',
      'Edit: double-click a cell or press Enter to change it, press Delete to clear it. Use the row and column buttons to add, delete, rename, move or duplicate, or drag a column heading to move the column. Ctrl+Z undoes and Ctrl+Shift+Z redoes.',
      'Replace many values at once with Find and replace (Ctrl+F).',
      'Save writes your edits back to the file. Export gives CSV, TSV, JSON, SQL or an Excel workbook.',
    ],
    notes: [
      'Save writes the whole table in its original order and original separator, whatever filter or sort is showing. Export writes only the rows currently shown, in the order shown, and adds "-view" to the file name when a filter or sort is active.',
      'In browsers that cannot write to files directly, Save downloads a copy.',
      'Filters depend on the column type: text columns offer contains, equals, starts with and patterns; number and date columns offer comparisons and ranges; true/false columns offer is true and is false. If a type is detected wrongly, change it in the column panel.',
      'Clicking a value in the list of most common values keeps only rows with that value. Click more values to add them.',
      'SQL export writes a CREATE TABLE statement and INSERT statements. Set the table name and the database dialect in the export menu.',
      'An Excel workbook holds at most 1,048,575 data rows. JSON export turns plain numbers and true/false into real values.',
      'Undo remembers the last 200 changes. Opening another file, or switching "First row holds column names", clears the undo history.',
      'Small tables (up to 20,000 cells) are remembered on this device and reopened next time. Larger ones are held in memory only, so save before you leave.',
      'Above about 150,000 rows, filtering and sorting take a moment and column statistics are worked out only when you ask.',
      'Rows with a different number of values from the header are padded with empty cells and counted in a warning.',
      'The whole file is loaded into memory. Very large files are limited by the memory of this device.',
    ] },
  aliases: [{ id: 'csv-studio', name: 'CSV studio', keywords: ['csv viewer', 'csv editor', 'open csv', 'large csv'] }],
});
