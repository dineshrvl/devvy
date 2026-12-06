/** Names shared by the page and the worker for the formats the bundled codecs write. */
export const MIME: Record<string, string> = { jpg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', jxl: 'image/jxl', png: 'image/png', png8: 'image/png' };
/** Formats the bundled codecs write. */
export const WASM_TARGETS = Object.keys(MIME);
/** What each encoder is, in the words shown beside a result. */
export const ENCODER: Record<string, string> = { jpg: 'MozJPEG', webp: 'libwebp', avif: 'libavif (AV1)', jxl: 'libjxl', png: 'OxiPNG', png8: 'Palette reduction, then OxiPNG' };
export const CANVAS_ENCODER = 'Browser canvas (fallback)';

/**
 * The installed encoders in plain words, for the help panels: what each one is and what it is good for.
 * All of them run on this device from files inside the app, so they work offline.
 */
export const ENCODER_NOTES: string[] = [
  'JPG is written by MozJPEG, the encoder behind Squoosh. It makes files around 5 to 15% smaller than a browser or a camera at the same visible quality, using progressive scans (the picture sharpens as it loads) and a search called trellis quantisation. Best for photos that must open everywhere.',
  'PNG is written by OxiPNG, a lossless optimiser: it tries different ways of packing the same pixels and keeps the smallest, so nothing about the picture changes. With Reduce to a colour palette on, the picture is first cut to at most 256 colours (the step TinyPNG is known for, and the only lossy one), then packed by OxiPNG. Best for screenshots, logos, diagrams and anything with transparency.',
  'WebP is written by libwebp, Google\'s own encoder, in three modes: lossy (small, like JPG but with transparency), near-lossless (pixels are nudged slightly so they pack better, then stored exactly) and lossless (an exact copy, usually smaller than PNG). Best for web pages.',
  'AVIF is written by libavif with the AV1 encoder. It gives the smallest files for photos, often half the size of JPG, and supports transparency. It is by far the slowest encoder here: a large photo can take many seconds. Every current browser opens AVIF; older programs may not.',
  'JPEG XL (.jxl) is written by libjxl. It is as small as AVIF for photos, faster to encode, and has a strong lossless mode. Safari opens it; Chrome and Firefox do not yet without a setting, so use it for archives and for programs you know can read it. This app opens .jxl files itself with its own decoder.',
];
