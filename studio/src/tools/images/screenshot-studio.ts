import { defineTool } from '~/core/types';

export default defineTool({
  id: 'screenshot-beautifier', name: 'Screenshot Studio', category: 'images', icon: 'Presentation',
  description: 'Dress up a screenshot for sharing: gradient background, padding, rounded corners, shadow and an optional window or device frame.',
  keywords: ['screenshot', 'beautify', 'background', 'gradient', 'frame', 'share'],
  help: {
    summary: 'Make a plain screenshot presentable for a post, slide or README. It places the screenshot on a gradient or solid background with padding, rounded corners and a shadow, and can put it inside a window, phone or laptop frame.',
    steps: [
      'Drop, choose or paste a screenshot.',
      'Pick a frame: none, a macOS, browser or Windows window, a phone or a laptop. Window frames take a title or an address.',
      'Choose the background: one of the gradient presets, your own two colours and angle, a solid colour, or none for a transparent surround.',
      'Adjust padding and shadow, and set Canvas shape if the result must be a set ratio such as 16:9 or 1:1.',
      'Download the PNG or copy it to the clipboard.',
    ],
    notes: [
      'The screenshot is kept at its full pixel size and everything else is added around it, so the result is larger than the original. The size is shown above the preview.',
      'Canvas shape adds more background to reach the ratio. It never crops the screenshot.',
      'Corner radius is only available with No frame; the frames have their own corners.',
      'Capture only the content of a window. If the screenshot already includes a title bar or browser bar, the result shows two.',
      'The result is always a PNG. Your style settings are remembered in this browser for next time; the screenshot is not.',
      'Everything is drawn on this device. TIFF and HEIC files are the exception: they are sent to the Devvy backend to be decoded, and cannot be opened while it is offline.',
    ],
  },
  usesBackendWhenAvailable: true,
  view: () => import('./_ScreenshotStudioView'),
  savesState: true,
  aliases: [{ id: 'screenshot-studio', name: 'Screenshot studio', keywords: ['beautifier', 'pretty screenshot', 'social image'] }],
});
