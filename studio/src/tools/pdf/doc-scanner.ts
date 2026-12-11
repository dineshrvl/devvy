import { defineTool } from '~/core/types';

export default defineTool({
  id: 'doc-scanner', name: 'Document Scanner', category: 'pdf', icon: 'ScanLine',
  description: 'Scan paper with the camera: Devvy finds the page edges, straightens the page, cleans it up in colour, grey or black and white, and makes one PDF of all the pages. Photos never leave this device.',
  keywords: ['scan', 'scanner', 'document scanner', 'camscanner', 'scan to pdf', 'photo to pdf', 'receipt scan', 'notes scan', 'perspective', 'crop document', 'whiteboard'],
  view: () => import('./_ScannerView'),
  savesState: true,
  aliases: [
    { id: 'scan-to-pdf', name: 'Scan to PDF', keywords: ['camera to pdf', 'paper to pdf'] },
    { id: 'receipt-scanner', name: 'Receipt scanner', keywords: ['bill scan', 'expense receipt'] },
  ],
  help: {
    summary: 'Turns photos of paper (notes, forms, receipts, ID copies, whiteboards) into a clean, straight, multi-page PDF on this device. No upload, no account.',
    steps: [
      'Press Camera to take a photo of a page (or Photos to pick photos you already have). Put the paper on a darker surface so its edges stand out.',
      'Devvy finds the page and shows its four corners. Drag any corner onto the paper\'s corner if it is off, or press Auto to try again, or Whole to keep the whole photo.',
      'Pick a look: Colour (brighter and sharper), Grey, B&W (crisp text, shadows removed) or Original. Rotate turns the page.',
      'Press Done, then add more pages. Reorder them with the arrows.',
      'Choose A4, Letter or the photo\'s own size, name the file and press Make PDF. On a phone you can share it straight to WhatsApp, mail or Drive.',
    ],
    notes: [
      'Edge finding looks for the largest light area in the photo, so it works best with white paper on a darker desk and the whole page in view. On a white table, drag the corners yourself.',
      'Large photos are scaled to at most 3,000 pixels on the long side before straightening, which is still more than 300 dpi for an A4 page.',
      'Text recognition (OCR) is not done here. The desktop app\'s PDF OCR can make the scanned PDF searchable.',
      'Everything runs on this device; the photos and the PDF are never uploaded.',
    ],
  },
});
