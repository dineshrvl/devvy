import { defineTool } from '~/core/types';

export const pdf = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'PDF' };

export default defineTool({
  id: 'pdf-inspect', name: 'PDF Inspect', category: 'pdf', icon: 'FileSearch',
  description: 'Look inside a PDF: properties, pages, fonts, images, attachments, structure, size and text.',
  keywords: ['pdf', 'info', 'metadata', 'analyse', 'properties'],
  // Page count, Page sizes, Version and Word count were modes of their own: they are parts of Properties now.
  aliases: [
    { id: 'pdf-page-counter', name: 'PDF page count', keywords: ['count pages', 'how many pages'], mode: 'pdf-inspector', opt: { show: 'pages' } },
    { id: 'pdf-page-dimensions', name: 'PDF page sizes', keywords: ['dimensions', 'paper size'], mode: 'pdf-inspector', opt: { show: 'sizes' } },
    { id: 'pdf-version', name: 'PDF version', keywords: ['pdf 1.4', 'pdf/a version'], mode: 'pdf-inspector', opt: { show: 'version' } },
    { id: 'pdf-word-counter', name: 'PDF word count', keywords: ['words', 'characters', 'reading time'], mode: 'pdf-inspector', opt: { show: 'words' } },
  ],
  modes: [
    { id: 'pdf-inspector', name: 'Properties', description: 'Document information, version, page count and page sizes, optionally the word count; change the title, author, subject or keywords. Add several PDFs to count their pages.',
      keywords: ['metadata', 'info', 'title', 'author', 'edit', 'page count', 'count pages', 'how many pages', 'page size', 'dimensions', 'paper size', 'pdf version', 'word count', 'reading time'],
      inputs: [{ ...pdf, multiple: true, label: 'PDF', hint: 'Add several PDFs to count the pages in all of them.' }],
      options: [
        { id: 'show', label: 'Show', kind: 'select', default: 'all', help: 'Everything, or one part on its own (to save it or chain it in a workflow).',
          choices: [{ value: 'all', label: 'Everything' }, { value: 'pages', label: 'Page count' }, { value: 'sizes', label: 'Page sizes' }, { value: 'version', label: 'Version' }, { value: 'words', label: 'Word count' }] },
        { id: 'words', label: 'Count words', kind: 'toggle', default: false, showIf: (o) => (o.show ?? 'all') === 'all', help: 'Adds a word and character count per page, the reading time and the text itself. Reading all the text takes a moment on a long PDF.' },
        { id: 'wpm', label: 'Reading speed', kind: 'number', default: 230, min: 50, max: 1000, unit: 'words/min', showIf: (o) => o.show === 'words' || ((o.show ?? 'all') === 'all' && !!o.words), help: 'Used for the reading time. Around 230 is typical for an adult reading silently.' },
        { id: 'title', label: 'New title', kind: 'text', placeholder: 'Leave empty to keep', showIf: (o) => (o.show ?? 'all') === 'all', help: 'Fill any of these boxes to get a copy of the PDF with the new values.' },
        { id: 'author', label: 'New author', kind: 'text', placeholder: 'Leave empty to keep', showIf: (o) => (o.show ?? 'all') === 'all' },
        { id: 'subject', label: 'New subject', kind: 'text', placeholder: 'Leave empty to keep', showIf: (o) => (o.show ?? 'all') === 'all' },
        { id: 'keywords', label: 'New keywords', kind: 'text', placeholder: 'Comma separated', showIf: (o) => (o.show ?? 'all') === 'all' },
      ],
      help: {
        summary: 'Shows the basic facts about a PDF: page count, version, title, author, the software that made it, dates, the size of every page, and whether it has form fields, bookmarks or attachments, and can count its words. Fill in any of the New boxes to get a copy with those properties changed. Add several PDFs to count the pages in all of them.',
        steps: [
          'Add a PDF to read its properties. The Pages tab lists the size of every page.',
          'Turn on Count words for the word and character count per page, the reading time and the text.',
          'To change the title, author, subject or keywords, type the new value. Boxes left empty keep the current value. Download the copy from the Updated PDF tab; its name ends in -edited.',
          'Add several PDFs to get a page count per file and in total.',
        ],
        notes: [
          'For a password-protected PDF the title, author and other document information stay hidden, and nothing can be changed until it is unlocked. Pages are still counted.',
          'A property cannot be emptied here, only replaced. To clear them all, use Remove metadata in PDF Security and Size.',
          '"Tagged for accessibility" means the file carries the structure information screen readers use. "Fast web view" means the file is arranged so that a browser can show the first page before the whole file has arrived.',
          'Dates are shown in UTC.',
          'Version: it can be written in two places, the file header and the document catalog; the higher of the two applies. This is the version the file declares, not a check that it uses only features of that version. A compressed cross-reference (the index of objects in the file) can only be read by software that supports PDF 1.5 or later.',
          'Page sizes are of the page as a reader shows it, after any cropping and with rotation applied, in points (1/72 of an inch), millimetres and inches. A paper name is given when the page is within 2 points of a standard size (A3 to A6, B5, Letter, Legal, Tabloid, Executive); anything else is Custom.',
          'Page count of several files: a file that cannot be read is listed as "Could not be read" and left out of the total. The per-file table downloads as CSV.',
          'Word count: only real text is counted. A scanned page is a picture of text and counts as zero; run PDF OCR on it first. A word is a run of letters or digits; hyphenated words and words with an apostrophe count as one. Headers, footers and page numbers are counted.',
        ],
      },
      run: async (ctx) => (await import('./_inspectRun')).runPdfProperties(ctx) },

    { id: 'pdf-fonts', name: 'Fonts', description: 'List the fonts a PDF uses and whether each is embedded.', keywords: ['typeface', 'embedded'],
      inputs: [pdf],
      help: {
        summary: 'Lists every font the PDF uses and whether the font is stored in the file (embedded). A PDF whose fonts are not embedded can look different on another device or at a print shop.',
        notes: [
          '"Subset" means only the characters the document uses are stored. That is normal and keeps the file small.',
          '"Uses" counts how many font entries in the file share that name, not how much text is set in it.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_inspectRun')).runPdfFonts(ctx) },

    { id: 'pdf-images', name: 'Images', description: 'Save the images stored inside a PDF at their full stored resolution, including fax (CCITT), JBIG2 and JPEG 2000 scans.', keywords: ['extract', 'pictures', 'photos'],
      inputs: [pdf],
      options: [
        { id: 'how', label: 'Get', kind: 'select', default: 'extract', choices: [{ value: 'extract', label: 'The embedded images' }, { value: 'render', label: 'A picture of each page' }], help: 'Pages are rendered automatically when no embedded image can be extracted.' },
        { id: 'jp2', label: 'Convert JPEG 2000 images to PNG', kind: 'toggle', default: true, help: 'Most apps cannot open .jp2 files. Turn off to get the original data untouched.', showIf: (o) => o.how === 'extract' },
        { id: 'min', label: 'Skip images smaller than', kind: 'number', default: 32, min: 0, max: 2000, unit: 'px', help: 'Leaves out icons, rules and other fragments whose width or height is below this.', showIf: (o) => o.how === 'extract' },
        { id: 'dpi', label: 'Page picture resolution', kind: 'number', default: 150, min: 36, max: 600, unit: 'DPI', help: 'Used only when pages are rendered as pictures. It has no effect on embedded images, which keep their stored size.' },
      ],
      help: {
        summary: 'Saves the pictures stored inside a PDF as separate files at their full stored size, or renders each whole page as a PNG picture. Use the first to recover photos and scans, the second when you want the page as it looks.',
        steps: [
          'Choose The embedded images to pull the pictures out, or A picture of each page to render the pages.',
          'Download the files. The Embedded images tab lists each stored picture with its size, colour space and how it was saved.',
        ],
        notes: [
          'JPEG pictures are saved as their original data, with no quality loss. Everything else is saved as PNG.',
          'An embedded image is the raw picture, not what you see on the page: it may be rotated, uncropped or split into strips, and text or drawings laid over it are not part of it.',
          'If no embedded image can be saved, including when the PDF has none, the pages are rendered as PNG at the chosen resolution instead, up to the first 300 pages.',
          'Pictures narrower or shorter than the minimum size are skipped. Set it to 0 to keep everything.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_inspectRun')).runPdfImages(ctx) },

    { id: 'pdf-attachments', name: 'Attachments', description: 'List and save files attached inside a PDF.', keywords: ['embedded files', 'portfolio'],
      inputs: [pdf],
      help: {
        summary: 'Lists the files attached inside a PDF, such as spreadsheets or source documents, and lets you save them.',
        notes: [
          'Most PDFs have no attachments; the result then says 0.',
          'An attachment whose data cannot be read appears in the Details tab but is not offered for download.',
          'Attachments are saved exactly as stored. Take the usual care before opening files from someone you do not know.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_inspectRun')).runPdfAttachments(ctx) },

    { id: 'pdf-structure', name: 'Structure', description: 'Bookmarks, the object tree and every object in the file.', keywords: ['outline', 'bookmarks', 'objects', 'tree', 'catalog', 'internals'],
      inputs: [pdf],
      options: [{ id: 'depth', label: 'Tree depth', kind: 'range', default: 4, min: 1, max: 8, step: 1, unit: 'levels', help: 'How many levels of nested objects the object tree opens up. Deeper is more complete and much longer.' }],
      help: {
        summary: 'Shows how the file is built inside: a summary of what it holds, its bookmarks, a tree of its internal objects starting from the document root, and a table of every object. Meant for developers and for diagnosing broken or bloated PDFs.',
        notes: [
          'The tree stops after 4,000 lines and shows at most 200 items of any one list. An object referred to more than once is expanded the first time and marked "shown above" after that.',
          'Bookmarks are listed with their page number where the target can be worked out.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_inspectRun')).runPdfStructure(ctx) },

    { id: 'pdf-size-analyzer', name: 'Size breakdown', description: 'See what makes a PDF large: images, fonts or page content.', keywords: ['file size', 'bloat', 'weight'],
      inputs: [pdf],
      help: {
        summary: 'Breaks the file size down into images, fonts, page content, attachments and other data: by kind, by page and by largest object. Use it to see why a PDF is big before trying to shrink it.',
        notes: [
          'Sizes are of the data as stored in the file, which is usually compressed.',
          'A picture used on several pages is counted on each of them in the By page tab, so that tab can add up to more than the file size.',
          '"Structure and other objects" is whatever is left after all data streams are counted.',
          'If images take most of the space, Compress in PDF Security and Size is likely to help. It does little for fonts.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_inspectRun')).runPdfSizeAnalyzer(ctx) },

    { id: 'pdf-color-space', name: 'Colour spaces', description: 'RGB, CMYK, gray and spot colours used by images and page content, plus annotation types.', keywords: ['color', 'cmyk', 'rgb', 'print', 'prepress', 'annotations'],
      inputs: [pdf],
      help: {
        summary: 'Reports which colour models the PDF uses: RGB (made for screens), CMYK (made for printing presses), gray, or spot colours (special premixed inks). Use it to check a file before sending it to a printer.',
        notes: [
          'Pictures and page drawing (text, lines and fills) are checked separately. The Summary combines them.',
          '"Mixed RGB and CMYK" is the usual warning sign for print work.',
          'Only the content written directly on each page is scanned. Colours used inside nested graphics or in annotations may not be listed.',
          'The Annotations tab counts comments, links, form fields and other annotations by type.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_inspectRun')).runPdfColorSpace(ctx) },

    { id: 'pdf-compare', name: 'Compare', description: 'Compare two PDFs page by page: rendered pages side by side with the differences highlighted, plus the text changes and properties.', keywords: ['diff', 'difference', 'changes', 'visual', 'side by side', 'redline'],
      inputs: [{ ...pdf, id: 'a', label: 'Original PDF' }, { ...pdf, id: 'b', label: 'Changed PDF' }],
      options: [
        { id: 'visual', label: 'Compare how the pages look', kind: 'toggle', default: true, help: 'Off compares only the text and the properties, which is much faster but misses changed pictures and layout.' },
        { id: 'dpi', label: 'Picture resolution', kind: 'select', default: '96', choices: [{ value: '72', label: '72 DPI (fast)' }, { value: '96', label: '96 DPI' }, { value: '150', label: '150 DPI (fine detail)' }], showIf: (o) => o.visual !== false },
        { id: 'tolerance', label: 'Ignore colour differences up to', kind: 'range', default: 10, min: 0, max: 50, unit: '%', help: 'Raise this when the two files were exported by different apps and edges are smoothed slightly differently.', showIf: (o) => o.visual !== false },
        { id: 'ws', label: 'Ignore spacing differences in text', kind: 'toggle', default: true, help: 'Treats any run of spaces as one space and skips empty lines, so text that was only re-spaced is not reported.' },
        { id: 'context', label: 'Unchanged lines to show around changes', kind: 'number', default: 2, min: 0, max: 20, step: 1 },
      ],
      help: {
        summary: 'Compares two versions of a PDF page by page. Each pair of pages is rendered and the pixels that differ are painted magenta; the text is also compared line by line, and the document properties side by side.',
        steps: [
          'Add the earlier version as Original PDF and the later one as Changed PDF.',
          'Open Side by side to see the original, the changed page and the highlighted differences for each page.',
          'Open Text changes for the wording: lines starting with + were added, lines starting with - were removed.',
          'If two exports of the same document show speckles along the edges of letters, raise the colour tolerance.',
        ],
        notes: [
          'Pages are matched by position: page 3 against page 3. If a page was inserted or removed, every page after it shows as different.',
          'Only the first 120 pages are compared visually. The text of all pages is compared.',
          'Scanned pages have no text, so only the visual comparison says anything about them.',
          'A higher picture resolution catches finer changes and takes longer.',
          'The Side by side report is one self-contained HTML file that you can download and send to someone.',
        ],
      },
      run: async (ctx) => (await import('./_inspectRun')).runPdfCompare(ctx) },
  ],
});
