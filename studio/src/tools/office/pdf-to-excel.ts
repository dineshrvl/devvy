import { defineTool } from '~/core/types';

export default defineTool({
  id: 'pdf-to-excel', name: 'PDF to Excel', category: 'office', icon: 'Table',
  description: 'Pull tables out of a PDF into .xlsx or CSV. Columns are detected from the text positions and can be adjusted with draggable guides on the page.',
  keywords: ['pdf to xlsx', 'pdf to csv', 'pdf table', 'extract table', 'bank statement', 'invoice table', 'tabula', 'pdf to spreadsheet', 'pdf to word', 'pdf to powerpoint'],
  view: () => import('./_PdfToExcelView'),
  savesState: true,
  aliases: [
    { id: 'pdf-to-xlsx', name: 'PDF to XLSX', keywords: ['convert pdf to excel'] },
    { id: 'pdf-table-extractor', name: 'Extract tables from a PDF', keywords: ['pdf table to csv', 'copy table from pdf', 'statement to excel'] },
    { id: 'pdf-to-csv', name: 'PDF to CSV', keywords: ['pdf table csv'] },
  ],
  help: {
    summary: 'Turns the tables in a PDF into a spreadsheet. A PDF does not store tables, only pieces of text at positions on the page, so this tool rebuilds rows from text on the same line and columns from the bands of white space between them. You can see and correct the column boundaries on a picture of the page before exporting to XLSX or CSV (PDF to XLSX, PDF to CSV, Extract tables from a PDF).',
    steps: [
      'Choose Open, or drop a PDF on the screen. The left side shows the page with a line (a guide) at each detected column boundary; the right side shows the resulting table.',
      'If a column is split wrongly, fix the guides: click the page to add one, drag one to move it, double-click it (or select it and press Delete) to remove it. The arrow keys nudge a selected guide by one point, or ten with Shift. Reset to detected goes back to the automatic guides.',
      'When every page has the same layout, set the guides on one page and turn on "Use on every page".',
      'Choose the pages to export (for example 2-5, 8; empty means all), whether each page gets its own sheet or all pages go on one sheet, then press Export XLSX or Export CSV.',
    ],
    notes: [
      'This is an approximation by nature. It works well on statements, price lists and reports with clear columns. Tables with merged cells, cells that wrap over several lines, or columns separated only by ruled lines with tight text may need the guides adjusted. "Join wrapped lines" adds a line whose first column is empty to the row above it.',
      '"Table rows only" leaves out lines that fill a single column, such as titles, page headers and paragraphs. Turn it off to keep every line of the page.',
      'With "Detect numbers and dates" on, text such as 1,234.50, 12% and 2024-03-31 becomes real numbers and dates in the workbook. Codes with leading zeros stay text. Amounts written with a currency sign, in brackets for negatives, or with a comma as the decimal mark stay text; convert them with Excel Tools, Clean data, or in the sheet.',
      'A scanned PDF is a picture and has no text to read. Run it through OCR first (PDF tools, OCR), then open the result here. Rotated text is ignored.',
      'CSV export writes one file per page in a zip, or a single file when all pages are combined. With all pages on one sheet, the first column holds the page number.',
      'Everything happens on this device. For other conversions from PDF, see Word Convert (PDF to Word) and PowerPoint Convert (PDF to PowerPoint) in this category.',
    ],
  },
});
