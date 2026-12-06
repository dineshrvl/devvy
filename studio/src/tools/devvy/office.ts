import { defineTool } from '~/core/types';

export default [
  defineTool({
    id: 'sheet-vue', name: 'SheetVue', category: 'office', icon: 'FileSpreadsheet', usesBackendWhenAvailable: true,
    description: 'Spreadsheet with formulas, pivot tables, filters, conditional formatting and data validation. Opens and saves real .xlsx files (values, formulas, number formats, styles, borders, column widths, merged cells, frozen panes, several sheets), reads .xls, .ods, CSV and TSV with delimiter detection and JSON, and exports XLSX, CSV, TSV, JSON and PDF. Works offline; several tabs can be open.',
    keywords: ['spreadsheet', 'excel', 'xlsx', 'xls', 'ods', 'csv', 'tsv', 'sheet', 'workbook', 'formula', 'cells', 'pivot', 'chart', 'filter', 'conditional formatting', 'data validation', 'freeze panes', 'csv editor', 'csv to excel', 'excel to csv', 'excel to json', 'excel to pdf', 'luckysheet'],
    view: () => import('./_views/SheetVue'),
    help: {
      summary: 'A spreadsheet that works on real files. Open an Excel workbook, a CSV or TSV file or a JSON file, edit it in a grid with formulas, formatting, filters and pivot tables, and save it back to the same file or export it in another format. Use it to view or fix a spreadsheet, to clean up a CSV, or to convert between Excel, CSV, JSON and PDF.',
      steps: [
        'Open a file: choose Open, or drop a file on the grid. It reads .xlsx, .xlsm, .xls, .xlsb, .ods, .csv, .tsv, .tab, .txt and .json. New starts an empty workbook. If the current workbook has unsaved changes you are asked first, with a "Save first" choice.',
        'Edit as in Excel. Type a value or a formula that starts with =, for example =SUM(A1:A10) or =VLOOKUP(D2, A1:B20, 2, FALSE). Formatting, borders, merged cells, freeze panes, sort and filter, conditional formatting, data validation, find and replace and pivot tables are in the toolbar above the grid; sheets are added and renamed in the bar below it.',
        'Save with the Save button or Ctrl/Cmd+S. A file opened as .xlsx, CSV, TSV or JSON is written back in that format, to the same file where the app can write to it. Save As (Ctrl/Cmd+Shift+S) writes a new file as Excel workbook, CSV, TSV or JSON.',
        'Export writes a copy without changing which file the tab is working on: Excel workbook, PDF, CSV as displayed (formatted numbers and dates) or CSV with raw values, TSV, and JSON as records (the first row becomes the keys), as rows (arrays) or with all sheets (one key per sheet).',
        'For a CSV or text file, check the note under the toolbar: it shows the rows, columns and the delimiter that was detected. If the columns are split wrongly, pick another delimiter (comma, semicolon, tab, pipe, space) at the top right. "Detect types" off keeps every field as text exactly as written.',
      ],
      notes: [
        'Functions: the grid has about 370 built-in functions with Excel names, covering maths (SUM, ROUND, SUMPRODUCT), statistics (AVERAGE, COUNT, COUNTA, MAX, MIN), conditions (IF, IFERROR, AND, OR, SUMIF, SUMIFS, COUNTIF, COUNTIFS, AVERAGEIF), lookup (VLOOKUP, HLOOKUP, INDEX, MATCH, OFFSET, INDIRECT), text (CONCATENATE, LEFT, RIGHT, MID, LEN, TRIM, TEXT), dates (TODAY, NOW, DATE, EDATE, DATEDIF, NETWORKDAYS) and finance (PMT). The function button in the toolbar lists them all with their arguments.',
        'Also available here: XLOOKUP, XMATCH, IFS, SWITCH, IFNA, TEXTJOIN, MAXIFS, MINIFS and XOR. LET, LAMBDA and Google-only functions such as QUERY, SPLIT and ARRAYFORMULA are not available; a formula that uses an unknown function shows #NAME?.',
        'Formulas in an opened workbook are recalculated when it loads. Defined names (named ranges) are not carried in: formulas that use them keep their last calculated value until edited.',
        'What an .xlsx save keeps: values, formulas, number formats, fonts, fills, borders, alignment, column widths, row heights, hidden rows and columns, merged cells, frozen panes, sheet order, tab colours, hidden sheets, filter ranges, hyperlinks, data validation and conditional formatting. Pictures, charts, comments, pivot table definitions, macros and sheet protection are not written to the file.',
        'On opening an .xlsx, conditional-format rules that the grid does not have (formula rules, icon sets) are left out and a note says how many. A password-protected workbook cannot be opened: remove the password in Excel first.',
        '.xls, .xlsb, .ods and .xlsm files can be opened but not written back in their own format. Save writes a new .xlsx and leaves the original untouched. From .xls and .ods, fonts, fills, borders and frozen panes are not read. Macros in .xlsm are dropped.',
        'CSV, TSV and JSON hold cell text or values only. Saving in those formats drops formulas, formatting and layout, and CSV and TSV hold the active sheet only. A message says so when you save.',
        'Opening a CSV: numbers, ISO dates (2024-03-31), percentages and TRUE/FALSE become typed cells. Values with leading zeros (007) and numbers longer than 15 digits stay text so they are not damaged. Text that starts with = is kept as text, not run as a formula. Saving writes the file back with the delimiter, line endings and byte order mark it came with; a UTF-16 file is written back as UTF-8.',
        'A JSON file is read as a table when it is an array of objects or an array of arrays, and as several sheets when it is an object with one such array per key. Any other object becomes one row under its keys. A single value cannot be opened.',
        'Saving in place needs the desktop app or a browser with file access (Chrome, Edge). In other browsers the button reads Download and each save downloads a copy.',
        'PDF: with the Devvy backend running, the PDF keeps styles and merged cells and its text can be selected, on A4, landscape when a sheet is wide. Without the backend it is a plain grid of the cell text. Hidden sheets are left out. The grid has no Print button; use the PDF export.',
        'Charts are off by default. The chart button at the top right downloads the chart add-on (Vue, Vuex, Element UI, ECharts) from public CDNs, so it needs an internet connection the first time in a session. Everything else works offline.',
        'Unsaved changes are kept as a draft on this device about a second after each edit and restored when the tab or the app is reopened; a banner offers to restore drafts left by closed tabs. A draft is a safety net, not a file: save to keep the work.',
        'Several SheetVue tabs can be open, each with its own workbook. Only workbooks up to 20,000 filled cells are stored with the tab when you save it to a collection; larger ones keep their file name only.',
        'In the dark theme the grid is shown through a dark filter. Turn "Dark grid" off to see cell colours as they print.',
      ],
    },
  }),
];
