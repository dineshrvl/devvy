import { defineTool } from '~/core/types';

export default defineTool({
  id: 'office-to-pdf-batch', name: 'Office to PDF (batch)', category: 'office', icon: 'Files', usesBackendWhenAvailable: true,
  description: 'Convert many Word, Excel and PowerPoint files to PDF in one go, with progress per file and one zip to download.',
  keywords: ['batch convert', 'bulk', 'docx to pdf', 'xlsx to pdf', 'pptx to pdf', 'many files', 'folder to pdf', 'office to pdf'],
  view: () => import('./_OfficeBatchView'),
  aliases: [
    { id: 'batch-docx-to-pdf', name: 'Batch Word to PDF', keywords: ['many docx to pdf', 'bulk word to pdf'] },
    { id: 'batch-xlsx-to-pdf', name: 'Batch Excel to PDF', keywords: ['many xlsx to pdf', 'bulk excel to pdf'] },
    { id: 'batch-pptx-to-pdf', name: 'Batch PowerPoint to PDF', keywords: ['many pptx to pdf', 'bulk powerpoint to pdf'] },
  ],
  help: {
    summary: 'Converts a whole set of Office files to PDF without doing them one by one. Mix Word (.docx), Excel (.xlsx, .xls, .ods, .csv) and PowerPoint (.pptx) files freely: each becomes its own PDF with the same name (Batch Word to PDF, Batch Excel to PDF, Batch PowerPoint to PDF).',
    steps: [
      'Press Add files, or drop files on the screen. Add more at any time.',
      'Press Convert. Files are converted one after another; the bar and the counter show progress and each row shows its own state. Stop ends the run after the current file.',
      'Download a single PDF from its row, or all of them as one zip. Files that failed show the reason; press Convert again to retry only those.',
    ],
    notes: [
      'Each row says how its PDF was made, because the method decides the quality. With the Devvy backend running: LibreOffice is used when it is installed there (closest to the original layout); otherwise the file is rendered on this device and printed by the backend\'s browser engine (text can be selected). Without the backend: Word and PowerPoint files become PDFs of page images (the look is kept, the text cannot be selected) and spreadsheets become a plain grid.',
      'Word and PowerPoint layout is reproduced by a renderer, not by Office itself, so page breaks can fall in different places than in Word and unusual effects may be missing. Check important documents. Excel files are printed as tables of their values, one sheet after another, not with Excel\'s own print layout.',
      'When the backend is running, file content is sent to it on this computer for conversion. Without it everything stays in the app.',
      'Older .doc, .ppt and .rtf files are skipped: save them as .docx or .pptx first. Password-protected files fail with a message; remove the password first (Excel Tools, Remove file-open password).',
      'Two files with the same name but different types (report.docx and report.xlsx) are saved as report-docx.pdf and report-xlsx.pdf. For single files with more options, use Word Convert, Excel Convert or PowerPoint Convert.',
    ],
  },
});
