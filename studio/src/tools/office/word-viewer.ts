import { defineTool } from '~/core/types';

export default defineTool({
  id: 'word-viewer', name: 'Word Viewer', category: 'office', icon: 'FileText', usesBackendWhenAvailable: true,
  description: 'Open a DOCX and read it as pages: zoom, search, heading outline, properties, word and page counts, print and export to PDF.',
  keywords: ['word', 'docx', 'viewer', 'open docx', 'read word file', 'preview', 'word count', 'print docx', 'outline', 'document properties'],
  view: () => import('./_WordViewerView'),
  savesState: true,
  aliases: [
    { id: 'docx-viewer', name: 'DOCX viewer', keywords: ['open word document', 'preview docx'] },
    { id: 'docx-word-count', name: 'Word document word count', keywords: ['count words docx', 'page count', 'character count'] },
    { id: 'docx-properties', name: 'Word document properties', keywords: ['author', 'metadata', 'created', 'modified'] },
  ],
  help: {
    summary: 'A read-only viewer for Word documents (.docx). The document is drawn on this device with its fonts, colours, tables, pictures, headers, footers and footnotes, laid out as pages. Viewing, searching and printing happen on this device and the file is never changed. Export PDF also stays on this device unless you choose to make the PDF with the Devvy engine (see the notes).',
    steps: [
      'Press Open or drop a .docx file on the screen.',
      'Zoom with the buttons or pick Fit width. Find text with the search box (Ctrl/Cmd+F): Enter goes to the next match, Shift+Enter to the previous one.',
      'Use the Outline tab to jump to a heading. The Properties tab has the word, character and page counts and the document properties; hover a value to copy it.',
      'Print sends the pages to your printer. Export PDF saves a PDF, made on this device unless you choose the engine beside the button (see the note on quality).',
    ],
    notes: [
      'Page breaks are approximate. A Word file does not store where pages end: Word works that out from the fonts on each computer. The viewer breaks pages where the author put page or section breaks and where Word last recorded a page end, so a long section with neither is shown as one tall page. "Pages recorded by Word" in Properties is the count Word saved; "Pages shown" is what the viewer drew.',
      'Fonts that are not embedded in the document and not installed on this computer are replaced, which changes line breaks slightly.',
      'Not drawn: comments, tracked-change marks (text is shown with insertions in place), SmartArt, some text boxes and shapes, embedded charts from Excel, and fields are shown with the values saved in the file.',
      'Search matches text inside one paragraph, even when Word has split it into differently formatted pieces. It does not match across paragraphs.',
      'The outline lists paragraphs that use Word\'s Heading styles (or have an outline level). Text that is only made large and bold is not a heading.',
      'Word count follows Word\'s method (runs of letters and digits; each Chinese, Japanese or Korean character counts as one) for the body, tables and text boxes. Headers, footers and footnotes are not counted, as in Word\'s default.',
      'Export PDF: the choice beside the button says where the PDF is made. "PDF on this device" (the default) uploads nothing: the PDF is made of page images, so the look is kept but the text cannot be selected. "PDF with Devvy engine" sends the document to the Devvy engine on your computer, which gives selectable text and proper page breaks; if the engine is not running, the PDF is made on this device instead. On the web app without Devvy on your computer this choice reads "PDF with Devvy\'s server": the document is sent to Devvy\'s server, processed there and not kept.',
      'Only .docx and .docm are supported. Save an older .doc as .docx first. Password-protected files cannot be opened.',
      'To change a document use Word Tools (find and replace, watermark, page numbers, merge, split) or Word Convert.',
    ],
  },
});
