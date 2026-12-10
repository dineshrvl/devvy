import { defineTool } from '~/core/types';
import { langOpts, wantedLanguages } from './ocr';

export default defineTool({
  id: 'image-to-text', name: 'Image to Text', category: 'pdf', icon: 'ScanText',
  description: 'Copy the text out of photos, screenshots and scans (OCR). Paste a screenshot, drop pictures or take a photo; get the text, the layout, a table as CSV or a searchable PDF.',
  keywords: ['ocr', 'image to text', 'picture to text', 'text recognition', 'tesseract', 'screenshot', 'photo', 'scan', 'copy text from image'],
  aliases: [
    { id: 'ocr-image', name: 'OCR an image', keywords: ['ocr png', 'ocr jpg', 'read text in picture'] },
    { id: 'screenshot-to-text', name: 'Screenshot to text', keywords: ['paste screenshot', 'clipboard image', 'copy text from screenshot'] },
    { id: 'photo-to-text', name: 'Photo to text', keywords: ['camera', 'phone photo', 'picture of a document', 'sign', 'whiteboard'] },
    { id: 'extract-text-from-image', name: 'Extract text from image', keywords: ['get text from image', 'image text extractor', 'jpg to text', 'png to text'] },
  ],
  modes: [{
    id: 'image-to-text', name: 'Image to text', live: false, usesBackendWhenAvailable: true,
    description: 'Reads the text in pictures with Tesseract: on the Devvy engine when it is running, otherwise on this device. Several pictures are read one after another.',
    keywords: ['ocr', 'screenshot', 'photo', 'paste image', 'receipt', 'table from image', 'searchable pdf from image'],
    bulk: { input: 'files', output: 'text', target: 'file', keep: ['Text'] },
    inputs: [{ id: 'file', kind: 'file', accept: 'image/*', multiple: true, label: 'Pictures', hint: 'Drop pictures, choose them, or paste a screenshot with Ctrl+V (Cmd+V). PNG, JPEG, WebP, BMP or GIF.' }],
    options: [
      ...langOpts,
      { id: 'psm', label: 'Page layout', kind: 'select', default: '3', choices: [{ value: '3', label: 'Automatic' }, { value: '4', label: 'One column of text' }, { value: '6', label: 'One block of text' }, { value: '11', label: 'Scattered text (receipts, labels)' }, { value: '7', label: 'A single line' }], help: 'How the text is arranged. Automatic suits most pictures; "One block" often reads screenshots of a paragraph better.' },
      { id: 'layout', label: 'Keep the layout', kind: 'toggle', default: false, help: 'Place each word where it is on the picture, with spaces, so columns of a form, receipt or code screenshot stay lined up. Off: plain paragraphs.' },
      { id: 'table', label: 'Find a table (CSV)', kind: 'toggle', default: false, help: 'Rebuild rows and columns from where the words are, for a table in a screenshot or a photo of a price list. Shown in a Table tab that downloads as CSV. Check it: merged cells and wrapped text can land in the wrong column.' },
      { id: 'pdf', label: 'Searchable PDF', kind: 'toggle', default: false, help: 'Also make a PDF of the pictures, one per page, with the recognised text invisible behind them so it can be searched and copied.' },
      { id: 'engine', label: 'Where to read', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Devvy engine if running, else this device' }, { value: 'device', label: 'This device only' }, { value: 'engine', label: 'Devvy engine only' }], help: 'This device: nothing leaves it, English only for now, and the first run downloads the recogniser (about 7 MB) from this app. The engine (desktop app) reads more than 120 languages.' },
    ],
    help: {
      summary: 'Copies the text out of a picture: a screenshot, a photo of a page, a sign or a whiteboard, a scan. OCR (optical character recognition) means reading letters from an image. You can keep the layout, rebuild a table as CSV, or make a searchable PDF.',
      steps: [
        'Paste a screenshot (Ctrl+V or Cmd+V), drop pictures, or choose them. On a phone, take a photo with Camera.',
        'Choose the language of the text.',
        'Press Run, then copy or download the text from the Text tab.',
        'For columns that must stay lined up, turn on Keep the layout. For a table, turn on Find a table and download the CSV. For a PDF you can search, turn on Searchable PDF.',
      ],
      example: { input: 'A screenshot of an error dialog', output: 'Could not save "report.xlsx".\nThe file is open in another program.', note: 'Paste the screenshot and press Run.' },
      notes: [
        'Where it runs: with the Devvy desktop app running, its engine reads the pictures with Tesseract on this computer, in any of more than 120 languages (download more in OCR Languages). Without it (the web app, the mobile app), Tesseract runs on this device in WebAssembly and nothing is uploaded; the first run downloads the recogniser and the English model (about 7 MB) from this app and the browser keeps them for next time. On the device only English is available for now.',
        'Accuracy depends on the picture. Sharp, straight, well-lit text reads well; handwriting, blur, low contrast, curved pages and decorative fonts read poorly. Small screenshots are enlarged before reading. Check names and numbers by eye.',
        'Keep the layout and Find a table work from the position of each word, so they need a picture that is not skewed. A table without lines between columns is split where the gaps between words are wide.',
        'Several pictures are read one after another: the text comes in one document with a heading per picture, the table has a File column, and the searchable PDF has one page per picture. Bulk runs the tool once per file for large batches.',
        'HEIC and TIFF pictures cannot be read here; convert them to PNG or JPEG first with Image Converter. For scanned PDFs, use PDF OCR.',
      ],
    },
    run: async (ctx) => {
      const { imageToText } = await import('./_imageOcr');
      return imageToText(ctx, wantedLanguages(ctx.opt));
    },
  }],
});
