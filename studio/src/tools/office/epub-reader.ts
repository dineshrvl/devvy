import { defineTool } from '~/core/types';

export default defineTool({
  id: 'epub-reader', name: 'EPUB Reader', category: 'office', icon: 'BookOpen',
  description: 'Read EPUB, MOBI and AZW3 books on this device: contents, chapter to chapter, text size, serif or sans, and light, sepia or dark pages.',
  keywords: ['epub', 'ebook', 'e-book', 'read epub', 'open epub', 'epub viewer', 'mobi', 'azw3', 'kindle', 'book reader', 'dark mode'],
  view: () => import('./_EbookReaderView'),
  savesState: true,
  aliases: [
    { id: 'ebook-reader', name: 'Ebook reader', keywords: ['read ebook online', 'ebook viewer'] },
    { id: 'mobi-reader', name: 'MOBI and AZW3 reader', keywords: ['open mobi', 'open azw3', 'kindle file viewer'] },
  ],
  help: {
    summary: 'Opens an e-book for reading in the browser, without installing a reader app. Nothing is uploaded: the book is read on this device.',
    steps: [
      'Choose Open or drop an .epub, .mobi or .azw3 file on the screen.',
      'Use the contents on the left to jump to a chapter, or the arrows to go to the previous or next one. The counter shows the chapter and how far through the book you are.',
      'Change the text size with the A buttons, and choose serif or sans, a narrow or wide line, and light, sepia or dark pages. These settings are remembered on this device.',
    ],
    example: { input: 'novel.epub', output: 'The book in one scrolling page, with its contents beside it' },
    notes: [
      'The book\'s own fonts, colours and layout are replaced by the reading style chosen here, so every book reads the same way. Pictures and tables are kept.',
      'Scripts in a book never run. Links to websites open in a new tab.',
      'Kindle books are converted to EPUB in memory first (see Ebook Converter). Books with DRM cannot be opened.',
    ],
  },
});
