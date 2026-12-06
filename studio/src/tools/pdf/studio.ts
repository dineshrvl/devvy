import { defineTool } from '~/core/types';

export default defineTool({
  id: 'pdf-workspace', name: 'PDF Studio', category: 'pdf', icon: 'FileText',
  description: 'View, search, organise, annotate, sign, crop, capture and redact a PDF in one place, by working directly on the pages. Nothing leaves this device.',
  keywords: ['pdf', 'viewer', 'reader', 'editor', 'annotate', 'sign', 'signature', 'redact', 'organise', 'thumbnails', 'slides', 'crop', 'screenshot'],
  view: () => import('./_StudioView'),
  help: {
    summary: 'One screen for working directly on the pages of a PDF: read and search it, reorder, rotate and delete pages, type text, draw, highlight, sign, crop, black out content, save a picture of a page, and present it full screen. Everything happens on this device and is saved as a new PDF.',
    steps: [
      'Open a PDF by dropping it on the screen or with Choose PDF.',
      'Pick a tool from the bar, or press its letter key, then click or drag on the page. Select (V) moves, resizes and deletes the things you added.',
      'Use the thumbnails on the left to jump between pages, or the grid (G) to see all pages at once.',
      'Press Save PDF (Ctrl or Cmd+S). The result downloads as a new file ending in -edited; the original is not changed.',
    ],
    notes: [
      'PDF Viewer: scroll or use the arrow keys to read, zoom with + and -, or fit the width or the whole page. Find in document (Ctrl or Cmd+F) ignores capitals and Enter goes to the next match. A phrase that breaks across two lines may not be found, and scanned pages have no text to search.',
      'PDF Editor: the Text tool (T) adds new text where you click. Enter finishes, Shift+Enter starts a new line, and a double-click with Select reopens it. Text that is already in the PDF cannot be changed.',
      'PDF Organizer: open the grid (G), drag pages to reorder them, and hover a page to rotate or delete it. The thumbnails at the side work the same way, and R rotates the current page.',
      'Annotate PDF: Draw (D) is a freehand pen and Highlight (H) marks a rectangle you drag, each in a colour you choose. A highlight is an area on the page, not attached to the words under it.',
      'Sign PDF: Sign (S) asks you once to draw your signature or type your name, then each click places it; drag it or its corner to move and resize it. The signature is remembered in this browser for next time. It is a picture of a signature, not a certificate-based digital signature.',
      'Redact PDF: Redact (X) covers areas with black boxes. On saving, each page with a redaction is rebuilt as a picture (200 DPI), so the covered text and images are gone from the file. The rest of that page can then no longer be selected or searched.',
      'Crop PDF: with Crop (C), drag the area to keep, adjust it with the corners or the millimetre boxes, then press Crop this page or Crop all pages. Cropping hides the outside area but it is still stored in the file, so use Redact for anything sensitive.',
      'Page screenshot: Capture (A) saves or copies a picture of the whole current page, or of an area you drag, at 96 to 600 DPI as PNG or JPEG, including the things you added. Copy always puts a PNG on the clipboard.',
      'Present PDF: Present (P) shows one page at a time full screen. The arrow keys, Space or a click move forward, a click on the left third goes back, and Esc leaves. When the screen is opened through Present PDF, the show starts as soon as a file is chosen.',
      'After saving, the text, drawings, highlights and signatures you added are part of the page and cannot be edited again. Bookmarks are not kept in the saved file, and form fields may stop being fillable.',
      'Nothing is saved automatically. Undo (Ctrl or Cmd+Z) goes back up to 100 steps, and opening another file discards unsaved changes.',
      'Press ? for the full list of keyboard shortcuts.',
    ],
  },
  aliases: [
    { id: 'pdf-studio', name: 'PDF Studio', keywords: ['all in one', 'workspace'] },
    { id: 'pdf-viewer', name: 'PDF Viewer', keywords: ['read', 'open', 'search', 'zoom'] },
    { id: 'pdf-editor', name: 'PDF Editor', keywords: ['add text', 'edit', 'type on pdf', 'fill'] },
    { id: 'pdf-organizer', name: 'PDF Organizer', keywords: ['page grid', 'reorder', 'rotate', 'delete pages', 'thumbnails'] },
    { id: 'pdf-annotate', name: 'Annotate PDF', keywords: ['draw', 'highlight', 'markup', 'pen', 'comment'] },
    { id: 'pdf-sign', name: 'Sign PDF', keywords: ['signature', 'e-sign', 'autograph'] },
    { id: 'pdf-redact', name: 'Redact PDF', keywords: ['black out', 'censor', 'hide', 'remove sensitive'] },
    { id: 'pdf-crop', name: 'Crop PDF', keywords: ['trim', 'cut', 'drag', 'area', 'margins'] },
    { id: 'pdf-screenshot', name: 'Page screenshot', keywords: ['capture', 'snapshot', 'region', 'area', 'picture', 'png'] },
    { id: 'pdf-presentation', name: 'Present PDF', keywords: ['slides', 'slideshow', 'full screen', 'keyboard'] },
  ],
});
