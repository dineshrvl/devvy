import { defineTool } from '~/core/types';

export default defineTool({
  id: 'excel-viewer', name: 'Excel Viewer', category: 'office', icon: 'Sheet',
  description: 'Open .xlsx, .xls, .ods and .csv files quickly and read-only: sheet tabs, formatted values, frozen header, column filters and sort, search, and a cell inspector for value, formula and format.',
  keywords: ['excel', 'xlsx', 'xls', 'ods', 'csv', 'spreadsheet', 'open excel', 'view workbook', 'read only', 'formula', 'inspect cell', 'filter', 'sort'],
  view: () => import('./_ExcelViewerView'),
  savesState: true,
  aliases: [
    { id: 'xlsx-viewer', name: 'XLSX viewer', keywords: ['open xlsx', 'view excel file', 'excel reader'] },
    { id: 'xls-viewer', name: 'XLS and ODS viewer', keywords: ['open xls', 'open ods', 'old excel', 'libreoffice calc'] },
    { id: 'excel-cell-inspector', name: 'Inspect a cell (value, formula, format)', keywords: ['show formula', 'number format', 'stored value', 'date serial'] },
  ],
  help: {
    summary: 'Opens a spreadsheet for reading on a computer without Excel, and faster than a full editor for large files. It shows every sheet as a tab with values formatted as the file specifies, lets you filter, sort and search, and shows what is really stored in any cell. Nothing in the file is changed and it never leaves this device. To edit the file, use SheetVue.',
    steps: [
      'Choose Open, or drop a file on the screen. It reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv and .txt (XLSX viewer, XLS and ODS viewer).',
      'Switch sheets with the tabs at the bottom. Hidden sheets are listed too, marked "(hidden)".',
      'Header row keeps the first row fixed at the top as column names. Turn it off for sheets that have no header.',
      'To sort, click a column letter: once for ascending, again for descending, a third time to return to file order. To filter, press the filter button and type in the box under a column; rows are kept when that cell contains the text. Several filters combine.',
      'Search finds text in the cells of the current sheet, including inside formulas. Enter goes to the next match and Shift+Enter to the previous one.',
      'Inspect a cell: click it. The strip above the grid shows what the cell displays, the value actually stored, its type, its formula if it has one, and its number format. Arrow keys move the selection and Ctrl/Cmd+C copies the cell.',
      'Open in SheetVue to edit switches to the spreadsheet editor, where you open the same file to change and save it.',
    ],
    notes: [
      'Dates are stored in spreadsheets as numbers (days since 1900). The inspector shows that number beside the date so you can tell a real date from text that looks like one.',
      'Formulas show their last saved result, in italics; the viewer does not recalculate. A workbook saved by a program that does not store results shows those cells empty.',
      'Sorting and filtering change only what you see. Numbers sort before text, and empty cells always go last.',
      'Cell colours, fonts, borders, merged-cell layout, charts and pictures are not drawn: this is a fast data view. The status bar says how many merged ranges the sheet has. For the full look, open the file in SheetVue.',
      'Rows are drawn as you scroll, so sheets with hundreds of thousands of rows stay responsive. At most the first 200 columns of a sheet are shown; the status bar says when a sheet has more.',
      'A workbook protected with a file-open password cannot be read. Remove the password first with Excel Tools, Remove file-open password.',
      'CSV files are read as UTF-8 with the separator detected. Values with leading zeros and numbers longer than 15 digits are kept as text.',
    ],
  },
});
