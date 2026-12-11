import { defineTool } from '~/core/types';

export default defineTool({
  id: 'google-sheets', name: 'Google Sheets', category: 'office', icon: 'Sheet',
  description: 'Read a Google Sheet through the Sheets API, preview it, download it as XLSX or CSV, send a local XLSX or CSV into it or into a new sheet, and keep a local file in sync with it, with a cell-by-cell merge when both sides changed.',
  keywords: ['google sheets', 'gsheet', 'spreadsheet', 'sync', 'xlsx to google sheets', 'csv to google sheets', 'export google sheet'],
  view: () => import('./_GoogleSheetsView'),
  savesState: true,
  needsBackend: true,
  aliases: [
    { id: 'google-sheets-to-excel', name: 'Google Sheets to Excel or CSV', keywords: ['download google sheet', 'export'] },
    { id: 'excel-to-google-sheets', name: 'Excel or CSV to Google Sheets', keywords: ['upload', 'import', 'push'] },
    { id: 'google-sheets-sync', name: 'Sync a file with a Google Sheet', keywords: ['two-way sync', 'merge'] },
  ],
  help: {
    summary: 'Works with Google Sheets directly, not only as exported files. Open a sheet to see its cells, formulas and basic formatting; download it; send a spreadsheet file into it; or link a file on this computer to it and sync the two. Use it to pull data out of Google Sheets, to publish a local workbook as a Google Sheet, or to work on a sheet in a desktop spreadsheet app and send the changes back.',
    steps: [
      'Connect a Google account in Connections (once).',
      'Press "Choose a sheet" and use "Pick from Google Drive" to select the sheet, or paste its link if you already picked or created it with this app.',
      'Google Sheets to Excel or CSV: press XLSX to download the whole spreadsheet as Google converts it, or "CSV of this sheet" for the tab you are looking at.',
      'Excel or CSV to Google Sheets: press "Send a file into this sheet". An .xlsx file makes the whole spreadsheet match the file; a .csv or .tsv file replaces the contents of the tab you are looking at. "New Google Sheet from a file" creates a new spreadsheet instead.',
      'Sync: in the desktop app choose a format and press "Save a linked copy". Edit the file in any spreadsheet app, then press Sync to send your changes and fetch other people\'s. Set an interval to sync automatically.',
    ],
    notes: [
      'Sync is not live co-editing. Changes other people make in Google Sheets appear in your file at the next sync, and yours appear for them then.',
      'When only one side changed, Sync sends or fetches. When both changed, edits to different cells are merged automatically. Cells changed on both sides are listed so you can choose "mine" or "cloud" for each, or keep one version whole, or take the cloud version and keep yours as a separate copy. Nothing is overwritten before you choose.',
      'Only the cells that differ are written to Google, so charts, data validation, conditional formatting, comments and protected ranges in the Google Sheet are left alone.',
      'What is carried between a file and a Google Sheet: values, formulas, number formats, bold, italic, underline, strikethrough, text and fill colours, alignment, wrapping, merged cells, frozen rows and columns, and column widths. Charts, images, pivot tables, filters and macros in an .xlsx file are not sent, and a linked .xlsx file is rewritten from the Google Sheet when cloud changes are fetched.',
      'A .csv file holds text only. When it is sent, each changed cell is entered as if typed, so Google decides whether "12.5" is a number or "2026-03-01" a date; the sheet\'s existing formats are kept. A linked .csv follows one tab of the spreadsheet.',
      'Formulas are sent as written. A function that exists in Excel but not in Google Sheets shows an error there.',
      'By default the app can open only sheets you picked with the Google file picker or that it created (Google\'s per-file permission). The picker needs a Google API key in the app\'s setup; without it, create sheets from files here and they stay available.',
      'A send or sync checks that the sheet has not changed since it was read. Google offers no way to make that check and the write in one step, so an edit made by someone else in the same second can be overtaken; the next sync detects it and merges.',
      'Very large sheets are read in one request and may be slow. Google limits converted XLSX downloads to 10 MB.',
      'Keeping a file on disk in sync needs the desktop app. In a web browser use the download and send buttons.',
    ],
  },
});
