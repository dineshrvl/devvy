import { defineTool } from '~/core/types';

export default defineTool({
  id: 'pdf-ocr-languages', name: 'OCR Languages', category: 'pdf', icon: 'Languages',
  description: 'See which languages text recognition can read, and download more to the Devvy backend: over 120 languages, each a few megabytes.',
  keywords: ['ocr', 'tesseract', 'language pack', 'traineddata', 'download language', 'hindi', 'tamil', 'chinese', 'japanese', 'arabic', 'german', 'french', 'spanish'],
  needsBackend: true,
  // A Settings page (shell/Settings.tsx); the id still opens it as a tab.
  unlisted: true,
  view: () => import('./_OcrLanguagesView'),
  help: {
    summary: 'Manages the languages that OCR (reading text from scans and pictures) can recognise. English comes with Tesseract, the recognition engine on the Devvy backend; every other language is a data file that is downloaded once and then works in all OCR tools: Make searchable, Extract text with OCR, and the image text tools.',
    steps: [
      'Find the language by typing its name or code in the search box.',
      'Press Download. The size is fetched and shown first; press Download again to start, and watch the progress bar.',
      'When it says Installed, choose that language in any OCR tool.',
    ],
    notes: [
      'The files come from the Tesseract project\'s own repository on GitHub (tesseract-ocr/tessdata_fast, Apache-2.0 licence). The backend downloads them directly; nothing about your documents is sent anywhere. An internet connection is needed for the download only.',
      'Sizes range from under 1 MB to about 15 MB. These are the "fast" models, which are the usual choice: quick, and close to the larger "best" models in accuracy on clean print.',
      'Downloaded languages are kept in a tessdata folder inside the app\'s data folder on the machine where the backend runs, shown at the top of the screen. A file is put in place only after it has arrived completely and passed a size check.',
      'Languages marked "With Tesseract" were installed with the engine itself and cannot be removed here. Downloaded ones can be removed to free space.',
      'Several languages can be used together on one document. Variants marked "vertical" are for Chinese, Japanese and Korean text written top to bottom.',
      'If the backend is not running, or Tesseract is not installed there, the screen says so and nothing can be downloaded.',
    ],
  },
  aliases: [
    { id: 'ocr-language-packs', name: 'OCR language packs', keywords: ['install ocr language', 'add language', 'tessdata'] },
  ],
});
