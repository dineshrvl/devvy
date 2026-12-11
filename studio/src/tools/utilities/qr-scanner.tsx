import { defineTool } from '~/core/types';

export default defineTool({
  id: 'qr-reader', name: 'QR Scanner', category: 'utilities', icon: 'ScanLine',
  description: 'Read QR codes, Data Matrix, PDF417, Aztec and retail and industrial barcodes live with the camera, from a picture or screenshot, or from an image on the clipboard. Several codes in one picture are all read, each with its type. Nothing leaves this device.',
  keywords: ['qr', 'scan', 'camera', 'webcam', 'barcode reader', 'barcode scanner', 'decode', 'data matrix', 'pdf417', 'aztec', 'ean', 'upc', 'code 128', 'zxing'],
  help: {
    summary: 'Reads QR codes and other barcodes and shows what each contains and which type it is, using the camera, a picture file or screenshot, or an image on the clipboard. Use it to check where a code leads before opening it, or to read a code that is on your own screen.',
    steps: [
      'Camera: press Start camera, allow access when asked, and hold the code in view. It stops at the first code unless "Keep scanning after a code is found" is on.',
      'Picture: switch to Picture and choose a file, or drop one onto the screen.',
      'Screenshot or copied image: press Ctrl+V (⌘V on a Mac) anywhere on this screen, or use "Paste picture".',
      'Read the Result panel. It names the kind of content (web address, Wi-Fi network, contact, payment request and so on) and lets you copy it or open a link.',
    ],
    notes: [
      'The video and pictures are read on this device. Nothing is recorded or uploaded.',
      'Scanning does not open anything. Read the address before you open a link from a code you do not trust.',
      'Reads QR, Micro QR, rMQR, Data Matrix, PDF417 (and Compact and Micro PDF417), Aztec, MaxiCode, EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, Code 93, Codabar, ITF and GS1 DataBar. The reader is ZXing, built into the app, so it works the same in every browser and offline.',
      'Every code in a picture is read (up to 64), and the camera reads several codes in view at once. Each result shows its type; for QR, Aztec and PDF417 also the version and error correction level. A code holding GS1 data is marked as GS1 content and shown with its application identifiers in brackets, such as (01)09521234543213(10)ABC123.',
      'If nothing is found, try a sharper, straighter picture that shows the whole code with its blank border. Postal codes made of tall and short bars (Intelligent Mail, Royal Mail, PostNet) and DotCode, Han Xin and Code 16K are not read.',
      'If the full reader cannot start (WebAssembly blocked), "Reads:" says so and only QR codes are read.',
      'The camera needs permission and a secure (https) page or the desktop app. If several cameras are found you can choose between them, and a light button appears on phones that support it.',
      'The last 50 results are listed until you leave the screen.',
    ],
  },
  view: () => import('./_QrScannerView'),
  savesState: true,
  aliases: [{ id: 'qr-scanner', name: 'Read a QR code', keywords: ['qr reader', 'decode qr', 'scan qr from image', 'scan with camera', 'paste qr', 'webcam scanner'] },
    { id: 'barcode-scanner', name: 'Barcode scanner', keywords: ['read barcode', 'scan barcode', 'data matrix reader', 'pdf417 reader', 'aztec reader', 'ean scanner', 'decode barcode from image'] }],
});
