import { defineTool } from '~/core/types';

export default defineTool({
  id: 'image-compare-view', name: 'Image Compare', category: 'images', icon: 'Columns2',
  description: 'Compare two images with a draggable before/after slider, side by side, or as a pixel difference map.',
  keywords: ['compare', 'diff', 'before after', 'difference', 'slider'],
  help: {
    summary: 'Look at two versions of the same picture together, for example before and after an edit, or an original and its compressed copy. There are three views: a divider you drag across the picture, the two images side by side, and a difference map that lights up every pixel that changed.',
    steps: [
      'Add the first image on the left (Before) and the second on the right (After). Drop a file on each half or click to choose.',
      'In Slider view, drag the divider left and right. Before is shown to its left and After to its right.',
      'Switch to Difference to see what changed. Identical pixels are black; the brighter a pixel, the more it differs. The share of pixels that differ is shown below.',
      'Download or copy the difference map as a PNG if you need to keep it.',
    ],
    notes: [
      'The two images should have the same pixel dimensions. If they do not, the second is stretched to the size of the first, and the difference map then shows changes almost everywhere. Resize or crop them to match first.',
      'Brightness of differences multiplies the difference so that faint changes become visible. It does not change the percentage.',
      'Ignore differences up to sets how far a pixel may differ, on a scale of 0 to 255 per colour, before it counts towards the percentage. Raise it to ignore the faint noise that JPG compression adds. The map still shows every difference, however small.',
      'The percentage counts pixels, not how much they changed: a slight overall brightness shift reads as close to 100%.',
      'Pasting from the clipboard is not available here, because there are two places an image could go.',
      'Both images stay on this device. TIFF and HEIC files are the exception: the browser cannot open them, so they are sent to the Devvy backend to be decoded, and with the backend offline they cannot be loaded.',
    ],
  },
  usesBackendWhenAvailable: true,
  view: () => import('./_CompareView'),
  savesState: true,
  aliases: [{ id: 'image-compare', name: 'Compare images', keywords: ['before after', 'diff', 'difference', 'visual diff'] }],
});
