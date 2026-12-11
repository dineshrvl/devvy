import { defineTool } from '~/core/types';
import { ENCODER_NOTES } from './_targets';

export { compress, fitColors, fitQuality } from './_compress';

const COLOUR_LIMITS = 'Colour profiles: a file with an embedded profile other than sRGB (for example Display P3 from a phone, or Adobe RGB from a camera) shows a Colour profile group. Keep the profile leaves the colour values alone and stores the profile in the result. Convert to sRGB changes the colours to the standard every screen assumes. Limits: the conversion is done by the browser as it opens the file, at 8 bits per channel, and colours outside sRGB are clipped; a profile can be kept in JPG, PNG and WebP results only, so AVIF and JPEG XL results are always converted; CMYK files are always converted; and keeping needs a browser that can open a picture without converting its colours. The app tests for that and, where it is missing, converts to sRGB and says so in a note.';

export default defineTool({
  id: 'image-compressor', name: 'Image Compressor', category: 'images', icon: 'Minimize2',
  description: 'Make image files smaller with the Squoosh encoders, on this device: MozJPEG for JPG, OxiPNG and a colour palette for PNG, libwebp (lossy, near-lossless, lossless), libavif for AVIF and libjxl for JPEG XL. Compare the result with the original under a slider. Quality or target file size, metadata removal, colour profile kept or converted to sRGB. The backend adds animations, GIF and lossless JPG re-packing.',
  keywords: ['compress', 'reduce size', 'shrink', 'optimize', 'tinypng', 'squoosh', 'target size', 'kb', 'avif', 'webp', 'mozjpeg', 'oxipng', 'jpeg xl', 'jxl', 'lossless', 'icc', 'srgb'],
  help: {
    summary: 'Make an image file smaller, and check the result against the original under a slider before you download it. Use Compress image to shrink a file for email or an upload limit, and Optimize image for web to prepare pictures for a website. The file is encoded on this device and is not uploaded, except for the few jobs listed below that need the backend. With Encoder set to This device only, nothing is ever uploaded.',
    steps: [
      'Drop, choose or paste an image. Compression starts at once and runs again each time you change a setting.',
      'Choose the format under Save as, or leave Keep original.',
      'For JPG, WebP, AVIF and JPEG XL, lower Quality until the file is small enough, or type a Target file size in KB and let the tool find the highest quality that fits.',
      'For PNG, leave Reduce to a colour palette on and lower Colours for a smaller file, or turn it off to re-pack the file without changing a pixel.',
      'Drag the slider across the picture to compare, and set the zoom to 100% or more to judge fine detail. The bar underneath shows both sizes, the saving, and the encoder that wrote the result.',
      'Download the result or copy it.',
    ],
    notes: [
      'Optimize image for web is the same screen with different starting settings: WebP, quality 80 and a longest side of at most 1920 px. Compress image starts at quality 75 in the original format. Each entry remembers its own settings in this browser.',
      ...ENCODER_NOTES,
      'JPG settings: Progressive stores the picture in passes from blurred to sharp. Colour detail chooses chroma subsampling: Half (4:2:0) stores colour at half resolution, which photos hide well; Full (4:4:4) keeps coloured text and thin lines clean; Automatic lets MozJPEG decide from the quality. Extra size search runs more trellis passes for a file typically 1 to 3% smaller.',
      'Re-pack only (lossless), shown for JPG files: the picture is not decoded and encoded again. MozJPEG rewrites only how the existing data is packed, so not one pixel changes and the file is usually 2 to 10% smaller. This is done by the backend. It is skipped when Longest side at most also shrinks the picture.',
      'WebP modes: Lossy discards detail like JPG. Near-lossless nudges pixels slightly so they pack better and then stores them exactly; Closeness 100 changes nothing and lower values are smaller. Lossless is an exact copy. AVIF and JPEG XL have a Lossless switch of their own.',
      'Effort (WebP, AVIF, JPEG XL) and Packing effort (PNG) change how long the encoder searches, not how the picture looks. AVIF is slow: a 12-megapixel photo takes several seconds on Balanced and can take a minute on Smallest. Changing a setting stops the run in progress.',
      'Reduce to a colour palette is lossy: the PNG is limited to at most 256 colours, which is where most PNG savings come from. Dithering hides the banding this causes in gradients with a fine dot pattern; turn it down for flat graphics, where it adds noise and bytes. With the palette off, a PNG is only re-packed by OxiPNG and looks identical.',
      'Longest side at most shrinks large images before compressing and is often the biggest saving. Images are never enlarged.',
      'If a target size cannot be reached, the smallest result found is shown with a message. Lower the longest side and try again.',
      'If the result would be no smaller than the original (same format, same dimensions), the original file is returned unchanged.',
      'Keep original keeps PNG, JPG, WebP, AVIF, JPEG XL and GIF as they are. TIFF and HEIC become JPG, and other formats such as BMP and SVG become PNG.',
      COLOUR_LIMITS,
      'Which encoder wrote the result is shown at the bottom right. If a bundled encoder cannot be loaded, the browser\'s own encoder is used instead and a note says so; that file is larger. JPEG XL has no such fallback, and AVIF only in some browsers.',
      'Device or backend: with Encoder set to Device, backend if needed, the file is sent to the Devvy backend only for what this device cannot do: keeping every frame of an animated GIF, WebP or PNG, re-compressing GIF, keeping metadata when Remove metadata is off, and Re-pack only for JPG. The backend writes with Pillow and then passes JPG through MozJPEG and PNG through OxiPNG without loss.',
      'Backend offline, or Encoder set to This device only: every format is still encoded here. A GIF is returned unchanged, an animated WebP or PNG keeps only its first frame, metadata is always removed, Re-pack only returns the original, and TIFF and HEIC files are refused with a message unless this browser can open them itself (they are never sent to the backend under This device only). A note under Encoder explains any of these when it happens.',
      'JPEG XL results cannot be shown by most browsers, so the preview of a JPEG XL result is decoded by this app\'s own decoder. What you see is the real result.',
    ],
  },
  usesBackendWhenAvailable: true,
  view: () => import('./_CompressView'),
  savesState: true,
  aliases: [
    { id: 'image-compress', name: 'Compress image', keywords: ['reduce file size', 'smaller', 'jpeg quality', 'png palette', 'quantize', 'mozjpeg', 'oxipng'] },
    { id: 'image-optimizer', name: 'Optimize image for web', keywords: ['web', 'target size', 'kb', 'webp', 'avif', 'jpeg xl', 'resize'] },
  ],
});
