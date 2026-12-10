import { defineTool, type OptionSpec, type ToolAlias } from '~/core/types';

const EPUB_IN = { id: 'file', kind: 'file' as const, accept: '.epub,application/epub+zip', label: 'EPUB book', reject: 'Choose an .epub file. Kindle books (.mobi, .azw3) go through Kindle to EPUB first.' };
const COVER_IN = { id: 'cover', kind: 'file' as const, accept: 'image/jpeg,image/png,image/gif', label: 'Cover picture (optional)', hint: 'JPEG, PNG or GIF. About 1600 by 2400 pixels suits most readers.' };
const run = () => import('./_ebookRun');
const DRM_NOTE = 'Books with DRM (copy protection, as sold by most e-book shops) are refused with a message saying so. Nothing here removes DRM.';

const META_OPTIONS: OptionSpec[] = [
  { id: 'title', label: 'Title', kind: 'text', default: '', placeholder: 'From the file when empty' },
  { id: 'author', label: 'Author', kind: 'text', default: '', placeholder: 'Several: separate with commas' },
  { id: 'language', label: 'Language', kind: 'text', default: 'en', placeholder: 'en, fr, de-CH…', help: 'A language tag. Readers use it to choose hyphenation and the voice for reading aloud.' },
  { id: 'publisher', label: 'Publisher', kind: 'text', default: '' },
  { id: 'description', label: 'Description', kind: 'text', default: '', multiline: true },
];

const SAMPLE = `# The Lighthouse Keeper

A short story in three chapters.

# Chapter 1: The storm

The wind came in from the west just after **midnight**, and with it the rain.

# Chapter 2: The ship

> "Lights to starboard!" the keeper shouted.

- a lantern
- a rope
- a bell

# Chapter 3: Morning

By morning the sea was calm again.
`;

/** Other names people search for: each opens the mode that does it with its options set. */
const PAIRS: [string, string, string, Record<string, string>?][] = [
  ['pdf-to-epub', 'PDF to EPUB', 'make-epub'], ['word-to-epub', 'Word to EPUB', 'make-epub'], ['docx-to-epub', 'DOCX to EPUB', 'make-epub'],
  ['markdown-to-epub', 'Markdown to EPUB', 'make-epub'], ['html-to-epub', 'HTML to EPUB', 'make-epub'], ['txt-to-epub', 'Text to EPUB', 'make-epub'],
  ['epub-to-txt', 'EPUB to text', 'epub-to-text', { format: 'text' }], ['epub-to-markdown', 'EPUB to Markdown', 'epub-to-text', { format: 'markdown' }],
  ['epub-to-html', 'EPUB to HTML', 'epub-to-text', { format: 'html' }],
  ['azw3-to-epub', 'AZW3 to EPUB', 'mobi-to-epub'], ['kindle-to-epub', 'Kindle book to EPUB', 'mobi-to-epub'],
  ['epub-cover-editor', 'Change an EPUB cover', 'epub-metadata'], ['edit-epub-metadata', 'Edit EPUB title and author', 'epub-metadata'],
];
export const EBOOK_ALIASES: ToolAlias[] = PAIRS.map(([id, name, mode, opt]) => ({
  id, name, mode, nameOnly: true, ...(opt ? { opt } : {}),
  keywords: [name.toLowerCase(), 'ebook converter', 'convert ebook'],
}));

export default defineTool({
  id: 'ebook-converter', name: 'Ebook Converter', category: 'office', icon: 'BookUp', usesBackendWhenAvailable: true,
  description: 'Make EPUB books from PDF, Word, Markdown, HTML or text; turn EPUB into PDF, text, Markdown or HTML; convert Kindle MOBI and AZW3 books to EPUB; change a book\'s title, author and cover.',
  keywords: ['ebook', 'e-book', 'epub', 'mobi', 'azw3', 'kindle', 'book', 'convert ebook', 'make an ebook', 'epub3', 'calibre'],
  aliases: EBOOK_ALIASES,
  modes: [
    { id: 'epub-to-pdf', name: 'EPUB to PDF', live: false, usesBackendWhenAvailable: true,
      description: 'Print an EPUB book to a PDF with its chapters, pictures and a title page.', keywords: ['epub pdf', 'print ebook', 'ebook to pdf'],
      bulk: { input: 'files', output: 'files', target: 'file', keep: ['PDF'] },
      inputs: [EPUB_IN],
      options: [
        { id: 'size', label: 'Page size', kind: 'select', default: 'a5', choices: [{ value: 'a5', label: 'A5 (book)' }, { value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }], help: 'Used when the PDF is made on this device. The Devvy engine prints A5, the usual size of a paperback.' },
        { id: 'fontSize', label: 'Text size', kind: 'number', default: 11, min: 8, max: 18, unit: 'pt' },
      ],
      help: {
        summary: 'Turns an EPUB into a PDF for printing or for reading where EPUB does not open. Every chapter starts on a new page after a title page with the book\'s title and author.',
        steps: ['Drop an .epub file, or several to convert one after another.', 'Choose the page size and text size.', 'Run, then download the PDF.'],
        example: { input: 'novel.epub (24 chapters, 3 pictures)', output: 'novel.pdf: title page, then each chapter from a new page, pictures in place' },
        notes: [
          'With the Devvy engine running, its browser prints the book, keeping tables, pictures and page breaks closely. Without it, the PDF is drawn on this device with real, selectable text; the book\'s own fonts and colours are not kept.',
          DRM_NOTE,
        ],
      },
      run: async (ctx) => (await run()).epubToPdf(ctx) },

    { id: 'epub-to-text', name: 'EPUB to text, Markdown or HTML', live: false,
      description: 'Get the words of an EPUB as plain text, Markdown with pictures, or one HTML page.', keywords: ['epub txt', 'epub markdown', 'epub html', 'extract text from ebook'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [EPUB_IN],
      options: [
        { id: 'format', label: 'Format', kind: 'select', default: 'text', choices: [{ value: 'text', label: 'Plain text' }, { value: 'markdown', label: 'Markdown' }, { value: 'html', label: 'HTML (one page)' }] },
        { id: 'images', label: 'Pictures', kind: 'toggle', default: true, showIf: (o) => o.format === 'markdown', help: 'On: pictures are listed as files to save in an images folder beside the Markdown, which links to them.' },
        { id: 'toc', label: 'Contents at the top', kind: 'toggle', default: true, showIf: (o) => o.format === 'html' },
      ],
      help: {
        summary: 'Takes the text out of an EPUB in reading order. Plain text suits word counts and search; Markdown keeps headings, lists, emphasis and links; HTML is the whole book as one page with pictures inside it.',
        steps: ['Drop an .epub file.', 'Choose the format.', 'Run, then copy or download the result.'],
        example: { input: 'guide.epub', output: '# Guide\n\n## Chapter 1\n\nText of the first chapter...' },
        notes: ['The book\'s own styling is left out: what is kept is the structure (headings, paragraphs, lists, tables, links).', 'Links between chapters point inside the HTML page. Links to websites are kept.', DRM_NOTE],
      },
      run: async (ctx) => (await run()).epubToText(ctx) },

    { id: 'make-epub', name: 'Make an EPUB', live: false,
      description: 'Make an EPUB 3 book from PDF, Word, Markdown, HTML or text files, with a cover, contents and chapters.', keywords: ['create epub', 'pdf to epub', 'word to epub', 'markdown to epub', 'html to epub', 'self publish', 'epub3'],
      bulk: { input: 'files', output: 'files', target: 'file', keep: ['EPUB'] },
      inputs: [
        { id: 'file', kind: 'file', multiple: true, accept: '.pdf,.docx,.docm,.md,.markdown,.html,.htm,.xhtml,.txt,application/pdf,text/markdown,text/html,text/plain', label: 'Files', hint: 'PDF, Word (.docx), Markdown, HTML or text. Several files become the chapters of one book, in the order shown.' },
        COVER_IN,
        { id: 'src', kind: 'code', language: 'markdown', label: 'Or write Markdown', sample: SAMPLE },
      ],
      options: [
        ...META_OPTIONS,
        { id: 'split', label: 'Chapters', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'At the top headings' }, { value: 'h1', label: 'At each heading 1' }, { value: 'h2', label: 'At each heading 1 and 2' }, { value: 'none', label: 'One chapter per file' }],
          help: 'Where a new chapter starts. "At the top headings" uses heading 1, or heading 2 when the document has no heading 1. Text before the first heading becomes an opening chapter.' },
      ],
      help: {
        summary: 'Makes a reflowable EPUB 3 book that opens in Apple Books, Kobo, Google Play Books, Kindle (through Send to Kindle) and any other reader. Chapters come from the headings of a document, or one per file when several are given.',
        steps: [
          'Drop the files, or write Markdown in the editor (the sample is a short book).',
          'Fill in the title and author, and add a cover picture if you have one.',
          'Choose where chapters start, then Run and download the .epub.',
        ],
        example: { input: '# Chapter 1\nText...\n# Chapter 2\nMore text...', output: 'book.epub with a contents page listing Chapter 1 and Chapter 2' },
        notes: [
          'Word documents keep headings, emphasis, lists, tables, links and pictures. Markdown and HTML keep the same; pictures linked by web address are left out, pictures embedded as data are kept.',
          'PDF has no chapters or paragraphs, only text placed on pages, so they are rebuilt: lines are joined into paragraphs and larger type becomes headings. Pictures, columns and page layout are not kept, and a scanned PDF needs PDF OCR first.',
          'The book has an EPUB 2 contents file too, so older readers show the contents.',
        ],
      },
      run: async (ctx) => (await run()).makeEpub(ctx) },

    { id: 'mobi-to-epub', name: 'Kindle (MOBI, AZW3) to EPUB', live: false,
      description: 'Convert a MOBI, AZW, AZW3 or PRC book without DRM to EPUB.', keywords: ['mobi epub', 'azw3 epub', 'azw epub', 'prc', 'kindle to epub', 'mobi converter'],
      bulk: { input: 'files', output: 'files', target: 'file', keep: ['EPUB'] },
      inputs: [{ id: 'file', kind: 'file', accept: '.mobi,.azw,.azw3,.prc,application/x-mobipocket-ebook', label: 'Kindle book', reject: 'Choose a .mobi, .azw, .azw3 or .prc file.' }],
      help: {
        summary: 'Converts a Kindle book file to EPUB so it opens in other readers. The text, chapters, pictures, cover, title and author are carried over.',
        steps: ['Drop the .mobi or .azw3 file.', 'Run, then download the .epub.'],
        example: { input: 'story.mobi', output: 'story.epub' },
        notes: [
          'Books bought from the Kindle store are protected by DRM and are refused with a message saying so; nothing here removes DRM. Personal documents, free books and books from DRM-free shops convert.',
          'Chapters are found from the page breaks the book marks. KF8 (AZW3) books keep their text and pictures but not their styling; KFX and Topaz books are not supported.',
        ],
      },
      run: async (ctx) => (await run()).mobiToEpub(ctx) },

    { id: 'epub-metadata', name: 'EPUB title, author and cover', live: false,
      description: 'Change an EPUB\'s title, author, language, publisher, date, subjects, description and cover.', keywords: ['epub metadata', 'epub cover', 'change ebook title', 'ebook author', 'edit epub'],
      inputs: [EPUB_IN, { ...COVER_IN, label: 'New cover (optional)' }],
      options: [
        { id: 'title', label: 'Title', kind: 'text', default: '', placeholder: 'Unchanged when empty' },
        { id: 'author', label: 'Author', kind: 'text', default: '', placeholder: 'Unchanged when empty; separate several with commas' },
        { id: 'language', label: 'Language', kind: 'text', default: '', placeholder: 'Unchanged when empty' },
        { id: 'publisher', label: 'Publisher', kind: 'text', default: '', placeholder: 'Unchanged when empty' },
        { id: 'date', label: 'Date', kind: 'text', default: '', placeholder: 'YYYY or YYYY-MM-DD' },
        { id: 'subjects', label: 'Subjects', kind: 'text', default: '', placeholder: 'Fiction, Sea stories' },
        { id: 'description', label: 'Description', kind: 'text', default: '', multiline: true, placeholder: 'Unchanged when empty' },
      ],
      help: {
        summary: 'Fixes the details a reader or library shows for a book: title, author, language, publisher, date, subjects and description, and puts in a new cover picture. The chapters are not touched.',
        steps: ['Drop an .epub file.', 'Fill in only the fields to change; empty fields are left as they are.', 'Add a cover picture to replace or add the cover.', 'Run: the Details tab shows each value before and after. Download the new .epub.'],
        example: { input: 'Author: Jane Austen', output: 'Author: (none) → Jane Austen' },
        notes: ['Some readers keep their own copy of the details: remove the book from the library and add it again to see the change.', DRM_NOTE],
      },
      run: async (ctx) => (await run()).epubMetadata(ctx) },
  ],
});
