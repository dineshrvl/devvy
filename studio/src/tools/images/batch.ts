import { defineTool } from '~/core/types';
import { ENCODER_NOTES } from './_targets';

export { relativeCrop, runQueue, uniqueNames } from './_batch';

export default defineTool({
  id: 'image-batch', name: 'Batch Images', category: 'images', icon: 'Images',
  description: 'Compress, convert, resize, crop or rotate many images with one set of settings. The work runs in background workers with the Squoosh encoders (MozJPEG, OxiPNG, libwebp, libavif, libjxl), several files at a time. Each file shows its own progress and result, the screen stays usable, and Stop ends the run at once. Results download one by one or as a ZIP.',
  keywords: ['batch', 'bulk', 'multiple', 'many', 'zip', 'folder'],
  help: {
    summary: 'Apply one operation with one set of settings to many images at once: compress, convert, resize, crop or rotate. Each file shows its own progress and result, and the results download one at a time or together as a ZIP.',
    steps: [
      'Drop images on the screen or click to choose them. Any number can be added.',
      'Pick the operation at the top: Compress, Convert, Resize, Crop or Rotate.',
      'Set the options on the right. They apply to every file.',
      'Press Start. Several files are processed at once, each showing what it is doing and how far along it is. Press Stop to end early; the files in progress stop immediately.',
      'Download single files from their rows, or everything that finished as a ZIP.',
    ],
    notes: [
      'Batch compress: the same engine and settings as the Image Compressor, including the JPG, WebP, AVIF, JPEG XL and PNG encoder settings. Keep each format compresses every file in its own format, or choose one format for all. A target size applies to each file separately.',
      'Batch convert: every format of the Image Converter, JPEG XL included, with Lossless and Effort for WebP, AVIF and JPEG XL. ICO files always hold 16, 32, 48 and 256 px sizes here.',
      ...ENCODER_NOTES,
      'How it runs: decoding, scaling, cropping, turning and encoding all happen in background workers, up to four at once depending on the processor, so the screen stays responsive. The status column names the encoder that wrote each file. On a browser without workers or OffscreenCanvas the same work runs on the page, one file at a time, and Stop takes effect between steps.',
      'AVIF is slow to encode: allow several seconds per large photo, and much longer with Effort set to Smallest.',
      'Colour profiles: with Keep, a file with an embedded profile other than sRGB keeps its colour values and its profile in JPG, PNG and WebP results. Convert to sRGB changes the colours instead, which is the safe choice for the web. AVIF and JPEG XL results, and Resize, Crop and Rotate, always convert to sRGB. The conversion is the browser\'s, at 8 bits per channel; colours outside sRGB are clipped.',
      'Batch compress: when a result comes out larger than its file (common when changing format, for example AVIF to WebP), the original file is kept and its row says so. TIFF and HEIC, which most programs cannot open, are still converted, with a note that the result is larger.',
      'Batch resize: by longest side (the default, 1280 px), exact pixels, a preset or a percentage. Never enlarge is on by default, so images already smaller are left at their size.',
      'Batch crop: draw the frame on the preview of one file; click a row to preview a different one. The frame is stored as a share of the picture, not in pixels, so it adapts to images of different sizes. With a fixed shape such as 1:1, each image keeps the largest area of that shape around the same relative point.',
      'Batch rotate: a quarter or half turn, a mirror, or both, for every file.',
      'Formats for resize, crop and rotate: JPG, WebP, AVIF and JPEG XL stay in their format, TIFF and HEIC become JPG, and everything else is saved as PNG. Resize also keeps GIF as GIF, animation included.',
      'Changing any setting clears the results, because they belong to the settings that made them. Run again after a change.',
      'A file that fails is marked with the reason and the rest carry on. After Stop, unfinished files stay as Waiting.',
      'The ZIP stores the images without further compression and is named after the operation, for example images-resize.zip. If two results have the same name, -1, -2 and so on are added.',
      'All results are held in memory until you download them. A very large batch of big images can run the browser out of memory; split it into smaller runs.',
      'Device or backend: Crop and Rotate always run on this device, and so does all encoding to JPG, PNG, WebP, AVIF and JPEG XL. Compress, Convert and Resize use the Devvy backend when it is running only for what this device cannot do: compressed TIFF, re-compressing GIF, keeping animations, keeping metadata, lossless JPG re-packing, and opening TIFF or HEIC. Those files are uploaded to your backend, which makes each one slower than on-device work. There is no This device only switch on this screen.',
      'Backend offline: files that need the backend are handled one by one. TIFF or HEIC input is marked as failed with a message, a GIF sent to Compress is returned unchanged, and an animated WebP or PNG keeps only its first frame, with a note on its row. The other files finish as normal. A note in the settings panel shows whether the backend is available, with a button to check again.',
    ],
  },
  usesBackendWhenAvailable: true,
  view: () => import('./_BatchView'),
  savesState: true,
  aliases: [
    { id: 'batch-compress', name: 'Batch compress', keywords: ['bulk compress', 'many images smaller'] },
    { id: 'batch-convert', name: 'Batch convert', keywords: ['bulk convert', 'webp', 'avif', 'heic to jpg'] },
    { id: 'batch-resize', name: 'Batch resize', keywords: ['bulk resize', 'thumbnails'] },
    { id: 'batch-crop', name: 'Batch crop', keywords: ['bulk crop', 'square'] },
    { id: 'batch-rotate', name: 'Batch rotate', keywords: ['bulk rotate', 'flip many'] },
  ],
});
