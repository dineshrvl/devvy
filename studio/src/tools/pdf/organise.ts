import { defineTool } from '~/core/types';
import { SIZE_CHOICES } from './_pages';

export const pdf = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'PDF' };
export const PAGES_HELP = 'For example 1-3, 7, 10- (10- means page 10 to the end). Also: odd, even, last.';
export const pagesOpt = (label: string, help = PAGES_HELP, def = '') => ({ id: 'pages', label, kind: 'text' as const, placeholder: '1-3, 7, 10-', default: def, help });

export default defineTool({
  id: 'pdf-organise', name: 'PDF Organise', category: 'pdf', icon: 'Files',
  description: 'Merge, split (by pages, by the text on them or by file size), extract, delete, reorder, rotate and impose PDF pages.',
  keywords: ['pdf', 'pages', 'combine', 'join'],
  modes: [
    { id: 'pdf-merge', name: 'Merge', description: 'Join several PDFs into one, in order.', keywords: ['combine', 'join', 'concatenate'],
      inputs: [{ id: 'files', kind: 'file', accept: '.pdf,application/pdf', multiple: true, label: 'PDFs', hint: 'Files are joined in the order listed' }],
      options: [{ id: 'order', label: 'Order', kind: 'select', default: 'added', choices: [{ value: 'added', label: 'As added' }, { value: 'name', label: 'By file name' }] }],
      help: {
        summary: 'Joins two or more PDFs into one file, each document following the one before it. Use it to combine chapters, scans or attachments into a single document.',
        steps: [
          'Add at least two PDFs.',
          'Keep the order in which you added them, or choose By file name to sort them. Numbers in names sort naturally, so 2 comes before 10.',
          'Download the result. It is named after the first file, with -merged added.',
        ],
        notes: [
          'Bookmarks are not carried into the merged file, and form fields may stop being fillable. Page content and comments are kept.',
          'The title and author of the originals are not kept.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfMerge(ctx) },

    { id: 'pdf-split', name: 'Split', description: 'Split one PDF into several files.', keywords: ['separate', 'burst'],
      inputs: [pdf],
      options: [
        { id: 'how', label: 'Split', kind: 'select', default: 'each', choices: [{ value: 'each', label: 'Every page into its own file' }, { value: 'every', label: 'Every N pages' }, { value: 'ranges', label: 'By ranges' }] },
        { id: 'every', label: 'Pages per file', kind: 'number', default: 2, min: 1, step: 1, showIf: (o) => o.how === 'every' },
        { id: 'ranges', label: 'Ranges, one file each', kind: 'text', default: '1-2, 3-', placeholder: '1-3, 4-6, 7-', help: 'Commas separate files. 7- means page 7 to the end.', showIf: (o) => o.how === 'ranges' },
      ],
      help: {
        summary: 'Cuts one PDF into several smaller PDFs: one per page, one per fixed number of pages, or one per range you list.',
        example: { input: 'A 10-page PDF, split By ranges with 1-3, 4-6, 7-', output: 'Three files holding pages 1 to 3, 4 to 6 and 7 to 10' },
        notes: [
          'With Every N pages, the last file holds whatever is left over.',
          'In By ranges, each comma starts a new file. To put pages that are not next to each other in the same file, separate them with a space: "1-3 7, 8-" gives one file with pages 1, 2, 3 and 7 and another with page 8 onwards.',
          'Ranges may overlap; a page listed in two ranges appears in both files.',
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfSplit(ctx) },

    { id: 'pdf-split-text', name: 'Split by text', live: false,
      description: 'Split a combined PDF (payslips, Form 16, invoices, statements) into one file per person or document, starting a new file where a phrase appears or a number changes, and name each file from text on its page.',
      keywords: ['split pdf by text', 'split payslips pdf', 'split form 16', 'split invoices', 'split pdf and rename', 'rename pdf from content', 'split by employee', 'burst pdf', 'split by keyword', 'regex', 'employee id', 'invoice number', 'zip'],
      inputs: [pdf],
      options: [
        { id: 'how', label: 'Start a new file', kind: 'select', default: 'every', choices: [
          { value: 'match', label: 'At each page containing a phrase' },
          { value: 'change', label: 'Whenever the name value changes' },
          { value: 'every', label: 'Every N pages' }] },
        { id: 'start', label: 'Phrase that starts a file', kind: 'text', default: '', placeholder: 'Payslip for the month of', showIf: (o) => o.how === 'match', help: 'A page that contains this starts a new file; the pages after it belong to it until the next such page.' },
        { id: 'kind', label: 'The phrase is', kind: 'select', default: 'contains', choices: [{ value: 'contains', label: 'Plain text' }, { value: 'regex', label: 'A regular expression' }], showIf: (o) => o.how === 'match' },
        { id: 'every', label: 'Pages per file', kind: 'number', default: 1, min: 1, step: 1, showIf: (o) => o.how === 'every' },
        { id: 'name', label: 'Name each file from', kind: 'text', default: '', placeholder: 'Employee ID: (\\d+)', help: 'The label printed before the value, such as Employee ID: or Invoice No, takes the rest of that line. A regular expression takes its first group in brackets: Employee ID: (\\d+).' },
        { id: 'fileName', label: 'File name', kind: 'text', default: '', placeholder: 'payslip-{value}', help: '{value} is the text found, {n} the file number, {page} its first page and {file} the original file name. Empty: {value} when a name pattern is set, otherwise {file}-{n}.' },
        { id: 'matchCase', label: 'Match capitals exactly', kind: 'toggle', default: false },
      ],
      help: {
        summary: 'Cuts a PDF that holds many documents one after another, such as a month of payslips, Form 16 certificates or a batch of invoices, into one PDF each, and names every file from text on its pages: the employee ID, PAN or invoice number. All files download together as a ZIP.',
        steps: [
          'Add the PDF. With the defaults (every page) the Page text tab shows what was read from each page; use it to pick the words to look for.',
          'Choose how files start: at each page with a phrase such as "Payslip for the month", whenever a value such as the employee ID changes (for documents of several pages), or every N pages.',
          'In Name each file from, type the label printed before the value, such as Employee ID:, or a regular expression such as PAN:\\s*([A-Z]{5}\\d{4}[A-Z]).',
          'Optionally set the file name, such as payslip-{value}-march, then press Run and download all files as a ZIP.',
        ],
        example: { input: '6 pages: pages 1-2 say "Employee ID: 1001", pages 3-4 "Employee ID: 1002", pages 5-6 "Employee ID: 1003". Start a new file whenever the name value changes; Name each file from: Employee ID:', output: '1001.pdf (pages 1-2), 1002.pdf (pages 3-4), 1003.pdf (pages 5-6)' },
        notes: [
          'Only text that is really in the PDF can be read. A scanned PDF (pictures of pages) has none: run OCR on it first (PDF OCR), then split the result.',
          'With "At each page containing a phrase", pages before the first match (a cover page) go into the first file.',
          'With "Whenever the name value changes", a page where the value is not found stays with the file before it, so continuation pages are kept together.',
          'A file whose value is not found is named no-match and its number. Two files with the same value get -2, -3 added. Characters that cannot be in a file name are replaced.',
          'To protect each file with its own password afterwards, use Protect each file from a list in PDF Security and Size.',
          'Bookmarks are not carried into the files, and form fields may stop being fillable. The PDF stays on this device.',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfSplitText(ctx) },

    { id: 'pdf-split-size', name: 'Split by size', live: false,
      description: 'Split a PDF into parts that are each under a size limit, such as 10 MB for an e-filing portal or 25 MB for email.',
      keywords: ['split pdf by size', 'split pdf under 10mb', 'split large pdf', 'e-filing', 'portal upload limit', 'email attachment limit', 'mb', 'chunks'],
      inputs: [pdf],
      options: [
        { id: 'max', label: 'Largest part', kind: 'number', default: 10, min: 0.05, step: 0.5 },
        { id: 'unit', label: 'Unit', kind: 'select', default: 'mb', choices: [{ value: 'mb', label: 'MB' }, { value: 'kb', label: 'KB' }] },
      ],
      help: {
        summary: 'Cuts a large PDF into consecutive parts, each as many pages as fit under the size you set. Use it when a court, tax or job portal, or an email system, refuses files above a limit.',
        steps: ['Add the PDF.', 'Set the largest size a part may have, such as 10 MB.', 'Press Run and download the parts. They are numbered in page order: -part-1, -part-2 and so on.'],
        notes: [
          'Each part is measured as it is saved, so the sizes shown are the real file sizes. MB here is 1,024 x 1,024 bytes, as portals and Windows count it.',
          'Fonts and pictures used on several pages are stored once in each part that needs them, so the parts together can be larger than the original.',
          'A single page larger than the limit cannot be split further: it becomes a part of its own and is flagged. Make it smaller first with Compress to a size in PDF Security and Size.',
          'Bookmarks are not carried into the parts. The PDF stays on this device.',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfSplitSize(ctx) },

    { id: 'pdf-extract', name: 'Extract pages', description: 'Save chosen pages as a new PDF.',
      inputs: [pdf], options: [pagesOpt('Pages to keep', PAGES_HELP, '1')],
      help: {
        summary: 'Saves the pages you list as a new PDF and leaves out the rest.',
        example: { input: 'Pages to keep: 2, 5-7, last (12-page PDF)', output: 'A 5-page PDF holding pages 2, 5, 6, 7 and 12' },
        notes: [
          'Pages come out in the order you write them, so "5, 1" puts page 5 first. A page listed twice appears twice.',
          'A range written backwards counts down: 5-2 gives pages 5, 4, 3, 2.',
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfExtract(ctx) },

    { id: 'pdf-delete-pages', name: 'Delete pages', description: 'Remove chosen pages.', keywords: ['remove'],
      inputs: [pdf], options: [pagesOpt('Pages to delete')],
      help: {
        summary: 'Removes the pages you list and keeps everything else in its original order.',
        example: { input: 'Pages to delete: 1, 4-5 (6-page PDF)', output: 'A 3-page PDF holding the old pages 2, 3 and 6' },
        notes: [
          'At least one page must remain.',
          'The rest of the document is left as it was, including bookmarks, form fields and document properties.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfDeletePages(ctx) },

    { id: 'pdf-reorder', name: 'Reorder', description: 'Put pages in a new order.', keywords: ['rearrange', 'move'],
      inputs: [pdf],
      options: [
        { id: 'pages', label: 'New order', kind: 'text', placeholder: '3, 1, 2, 4-', help: 'List the pages in the order you want. A page can appear more than once.' },
        { id: 'rest', label: 'Append pages not listed', kind: 'toggle', default: true, help: 'On adds the pages you did not mention after the listed ones, in their original order. Off leaves them out.' },
      ],
      help: {
        summary: 'Rearranges the pages into the order you type.',
        example: { input: 'New order: 3, 1 (4-page PDF, Append pages not listed on)', output: 'Pages in the order 3, 1, 2, 4' },
        notes: [
          'With Append pages not listed turned off, pages you leave out are dropped from the result.',
          'To drag pages into place by eye instead, use the page grid in PDF Studio.',
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfReorder(ctx) },

    { id: 'pdf-reverse', name: 'Reverse', description: 'Reverse the page order.',
      inputs: [pdf],
      help: {
        summary: 'Puts the last page first and the first page last. Useful for a stack that was scanned back to front.',
        notes: [
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfReverse(ctx) },

    { id: 'pdf-rotate', name: 'Rotate', description: 'Rotate all or some pages.',
      inputs: [pdf],
      options: [
        { id: 'angle', label: 'Rotate', kind: 'select', default: '90', choices: [{ value: '90', label: '90° clockwise' }, { value: '180', label: '180°' }, { value: '270', label: '90° anticlockwise' }] },
        pagesOpt('Pages', 'Leave empty for every page. ' + PAGES_HELP),
      ],
      help: {
        summary: 'Turns every page, or only the pages you list, by a quarter or half turn. Use it to fix pages that were scanned sideways or upside down.',
        notes: [
          'The turn is added to any rotation a page already has.',
          'Only the rotation setting of each page changes. Nothing is re-encoded, so there is no quality loss, and bookmarks and form fields are kept.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfRotate(ctx) },

    { id: 'pdf-duplicate', name: 'Duplicate pages', description: 'Copy pages within the document.', keywords: ['copy', 'repeat'],
      inputs: [pdf],
      options: [
        pagesOpt('Pages to duplicate', 'Leave empty for every page. ' + PAGES_HELP),
        { id: 'copies', label: 'Extra copies', kind: 'number', default: 1, min: 1, max: 50, step: 1 },
        { id: 'where', label: 'Place copies', kind: 'select', default: 'after', choices: [{ value: 'after', label: 'Right after each original' }, { value: 'end', label: 'At the end of the document' }] },
      ],
      help: {
        summary: 'Adds extra copies of chosen pages, either straight after each original or together at the end of the document.',
        example: { input: 'Pages: 2, extra copies: 2, placed right after each original (3-page PDF)', output: 'Pages in the order 1, 2, 2, 2, 3' },
        notes: [
          'At most 50 extra copies.',
          'Placed at the end, the chosen pages are repeated as a set: pages 2 and 3 with two extra copies give 1, 2, 3, 2, 3, 2, 3.',
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfDuplicate(ctx) },

    { id: 'pdf-extract-odd-even', name: 'Odd or even pages', description: 'Keep only the odd or the even pages.',
      inputs: [pdf],
      options: [{ id: 'which', label: 'Keep', kind: 'select', default: 'both', choices: [{ value: 'both', label: 'Both, as two files' }, { value: 'odd', label: 'Odd pages (1, 3, 5...)' }, { value: 'even', label: 'Even pages (2, 4, 6...)' }] }],
      help: {
        summary: 'Keeps only the odd-numbered or only the even-numbered pages, or gives you both as two separate files. Useful for printing double sided by hand, or for separating front sides from back sides.',
        notes: [
          'A one-page PDF has no even pages: choosing Even gives an error, and Both gives only the odd file.',
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfExtractOddEven(ctx) },

    { id: 'pdf-interleave', name: 'Interleave', description: 'Alternate the pages of two PDFs, for example fronts and backs scanned separately.', keywords: ['alternate', 'mix', 'zip', 'duplex'],
      inputs: [{ ...pdf, id: 'a', label: 'First PDF (pages 1, 3, 5...)' }, { ...pdf, id: 'b', label: 'Second PDF (pages 2, 4, 6...)' }],
      options: [{ id: 'reverse', label: 'Second file is in reverse order', kind: 'toggle', help: 'Turn on when the back sides were scanned last page first.' }],
      help: {
        summary: 'Alternates the pages of two PDFs: page 1 of the first, page 1 of the second, page 2 of the first and so on. Use it when a single-sided scanner gave you all the front sides in one file and all the back sides in another.',
        steps: [
          'Add the file with the front sides as the first PDF.',
          'Add the file with the back sides as the second PDF.',
          'If you scanned the backs by flipping the whole stack over, so the last back side came first, turn on Second file is in reverse order.',
        ],
        notes: [
          'If one file has more pages than the other, its extra pages follow at the end.',
          'The result is named after the first file. Bookmarks are not carried over.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfInterleave(ctx) },

    { id: 'pdf-delete-blank', name: 'Delete blank pages', description: 'Find pages with nothing visible on them and remove them.', keywords: ['empty', 'white'],
      inputs: [pdf],
      options: [
        { id: 'ink', label: 'Ignore specks up to', kind: 'range', default: 0.1, min: 0, max: 2, step: 0.05, unit: '% of the page', help: 'Raise this for scans with dust or faint marks.' },
        { id: 'tolerance', label: 'Off-white tolerance', kind: 'range', default: 12, min: 0, max: 60, step: 1, help: 'How far from pure white still counts as blank paper.' },
      ],
      help: {
        summary: 'Finds pages with nothing visible on them and removes them. Useful after double-sided scanning when many back sides were empty.',
        steps: [
          'Add the PDF and read the Summary to see which pages were judged blank.',
          'If an empty scan was missed, raise Ignore specks or Off-white tolerance. If a page with faint content was removed, lower them.',
        ],
        notes: [
          'Each page is drawn as a small picture (about 320 pixels on its longer side) and counts as blank when nearly every pixel is close to white. Very faint or very small marks can be missed.',
          'A page filled with a colour other than white is not blank.',
          'When no blank pages are found, only the summary is shown and no file is made. When every page looks blank, nothing is removed and you get an error.',
          'Every page has to be drawn, so long documents take longer than with the other tools on this screen.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfDeleteBlank(ctx) },

    { id: 'pdf-booklet', name: 'Booklet', description: 'Arrange pages two per sheet so the printed stack folds into a booklet.', keywords: ['imposition', 'saddle stitch', 'fold'],
      inputs: [pdf],
      options: [
        { id: 'sheet', label: 'Sheet size', kind: 'select', default: 'A4', choices: SIZE_CHOICES, help: 'Sheets are landscape. Print double sided, flipping on the short edge.' },
        { id: 'gutter', label: 'Gap at the fold', kind: 'number', default: 0, min: 0, max: 40, unit: 'mm', help: 'Empty space between the two pages on a sheet, so thick booklets do not lose content in the fold.' },
        { id: 'rtl', label: 'Right-to-left binding', kind: 'toggle', help: 'Swaps the two pages on each sheet, for books read from right to left such as Arabic, Hebrew or Japanese.' },
      ],
      help: {
        summary: 'Rearranges the pages two to a sheet so that the printed stack, folded in half, reads as a booklet in the right order.',
        steps: [
          'Choose the paper you will print on. Each page is scaled to fit half of a landscape sheet.',
          'Print the result double sided, flipping on the short edge.',
          'Fold the stack in half and staple along the fold.',
        ],
        example: { input: 'An 8-page PDF', output: 'Four sheet sides holding pages 8 and 1, 2 and 7, 6 and 3, 4 and 5', note: 'That is two sheets of paper printed on both sides.' },
        notes: [
          'Blank pages are added at the end when the page count is not a multiple of four.',
          'The pages become drawings on new sheets, so links, comments, form fields and bookmarks are not kept.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfBooklet(ctx) },

    { id: 'pdf-n-up', name: 'N-up', description: 'Place several pages on each sheet.', keywords: ['multiple pages per sheet', 'handout', '2-up', '4-up'],
      inputs: [pdf],
      options: [
        { id: 'grid', label: 'Pages per sheet', kind: 'select', default: '2x1', choices: [{ value: '2x1', label: '2 (2 × 1)' }, { value: '1x2', label: '2 (1 × 2, stacked)' }, { value: '2x2', label: '4 (2 × 2)' }, { value: '3x2', label: '6 (3 × 2)' }, { value: '2x3', label: '6 (2 × 3)' }, { value: '4x2', label: '8 (4 × 2)' }, { value: '3x3', label: '9 (3 × 3)' }, { value: '4x4', label: '16 (4 × 4)' }] },
        { id: 'sheet', label: 'Sheet size', kind: 'select', default: 'A4', choices: SIZE_CHOICES },
        { id: 'orient', label: 'Sheet orientation', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic' }, { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }], help: 'Automatic uses a landscape sheet when the grid has more columns than rows, and portrait otherwise.' },
        { id: 'margin', label: 'Sheet margin', kind: 'number', default: 8, min: 0, max: 50, unit: 'mm' },
        { id: 'gap', label: 'Gap between pages', kind: 'number', default: 4, min: 0, max: 50, unit: 'mm' },
        { id: 'border', label: 'Draw a border around each page', kind: 'toggle' },
      ],
      help: {
        summary: 'Shrinks the pages and places several on each sheet, for handouts or to save paper.',
        notes: [
          'Pages fill each sheet from left to right, then top to bottom.',
          'Each page keeps its proportions and is centred in its cell.',
          'If the margin and gap leave almost no room for the pages you get an error; make them smaller.',
          'The pages become drawings on new sheets, so links, comments, form fields and bookmarks are not kept.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => (await import('./_organiseRun')).runPdfNUp(ctx) },
  ],
});
