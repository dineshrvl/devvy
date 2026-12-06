import { defineTool } from '~/core/types';
import { ENCODER_NOTES } from './_targets';

export default defineTool({
  id: 'image-markup', name: 'Crop, Redact, Text and Watermark', category: 'images', icon: 'Crop',
  description: 'Work directly on the picture: drag a crop frame, draw redaction boxes, draw rectangles, ellipses, arrows, lines and freehand strokes, place, resize and turn text, meme captions and a watermark, with your own font file if you like. Number fields stay in step with what you drag. Everything is applied together on export, on the device, as PNG, JPG, WebP, AVIF or JPEG XL.',
  keywords: ['shape', 'arrow', 'rectangle', 'ellipse', 'circle', 'line', 'freehand', 'draw', 'annotate', 'highlight', 'font', 'rotate', 'crop', 'redact', 'censor', 'blur', 'pixelate', 'text', 'caption', 'meme', 'watermark', 'logo', 'drag', 'aspect ratio'],
  help: {
    summary: 'Edit a picture by working directly on it. Five tabs: Crop cuts the picture down to a frame, Redact hides parts of it, Shapes draws rectangles, ellipses, arrows, lines and freehand strokes to point things out, Text writes on it (including meme captions), and Watermark stamps a name or logo on it. All of them are applied together when you export.',
    steps: [
      'Drop, choose or paste an image.',
      'Pick a tab: Crop, Redact, Shapes, Text or Watermark. You can use several; switching tabs keeps what you did on the others.',
      'Work on the picture: drag to draw or move, drag a handle to resize. The number fields on the right show the same values in pixels and can be typed into.',
      'Under Export choose PNG, JPG, WebP, AVIF or JPEG XL, then download or copy the result. The original file is not changed.',
    ],
    notes: [
      'Crop image: drag on the picture to draw the frame, or choose a Shape such as 1:1 or 16:9 to lock its proportions (Custom takes any ratio, for example 5:4). Largest that fits and Centre place the frame for you. Arrow keys nudge the frame by 1 px, or 10 px with Shift. Scale result to width resizes the cropped picture as it is saved.',
      'Redact image: drag a box over each area to hide, then choose Solid box, Pixelate or Blur. The style applies to every area. Only a solid box is safe for sensitive content such as names, numbers and faces: pixelated or blurred text can sometimes be reconstructed. Copy puts the coordinates of the areas on the clipboard as text.',
      'Shapes: choose Rectangle, Ellipse, Arrow, Line or Freehand and drag on the picture. The tool stays on so you can draw several; an arrow points to where the drag ends. Hold Shift while drawing a line or arrow to keep it level, upright or at 45°. Colour, Stroke width and Opacity apply to the next shape and to the selected one; rectangles and ellipses can be Filled, and a filled shape at low opacity works as a highlighter. To change a shape afterwards choose the pointer tool, click the shape, then drag it, drag a handle, or press Delete. Bring to the front in the list moves a shape above the others.',
      'Shapes are drawn over redactions and under text and the watermark. Stroke width is in pixels of the full image. Shapes cannot be rotated, and a freehand stroke cannot be edited point by point: delete it and draw it again.',
      'Add text to image: press Add text, type in the box on the right and drag the block into place. Drag its side handles to change where the lines wrap, and the round handle above it to turn it (hold Shift for steps of 15°; it settles on level and upright when close). Each block has its own font, size, colour, outline, background box, opacity and rotation. A turned block can be moved but not resized until it is level again; use the Width field instead.',
      'Your own font: Load a font file takes a TTF, OTF, WOFF or WOFF2 file and adds it to the Font list for text and for the watermark. The file is read on this device and is not uploaded. It stays available until you close or reload the app, and is not remembered after that. Bold and italic are simulated by the browser unless the file you loaded is itself the bold or italic cut.',
      'Meme generator: on the Text tab press Meme layout for outlined capital letters at the top and bottom, then replace the two example lines. This replaces any text blocks already on the picture.',
      'Watermark image: turn on Show a watermark, then use text or choose a logo image (a PNG with a transparent background works best). Set opacity and size, drag it or pick one of the nine positions, and turn it with the round handle above it or the Rotate slider. Repeat across the whole image tiles it so it cannot be cropped out. A visible watermark discourages reuse but a determined person can still remove it.',
      'Redaction is permanent in the exported file: the hidden pixels are replaced, not covered by a removable layer. The exported file also carries none of the original\'s metadata. Share the exported file, not the original.',
      'Undo and redo cover the last 80 changes (Ctrl or Cmd+Z, with Shift to redo). Edits are not saved between visits.',
      'Large images are previewed at reduced size; the export uses the full resolution. JPG has no transparency, so see-through areas are saved as white.',
      'Export: the picture is drawn on the page, because it needs the fonts, and then encoded in a background worker. A line under Export names the encoder that wrote the last file.',
      ...ENCODER_NOTES,
      'Colour profiles: a picture with an embedded profile such as Display P3 is converted to sRGB by the browser when it is opened, and the export is sRGB with no profile. Colours outside sRGB are clipped. To keep a profile use the Image Compressor or the Image Converter.',
      'Everything happens on this device. TIFF and HEIC files are the exception: the browser cannot open them, so they are sent to the Devvy backend to be decoded, and cannot be opened while it is offline.',
    ],
  },
  usesBackendWhenAvailable: true,
  view: () => import('./_MarkupView'),
  aliases: [
    { id: 'image-crop', name: 'Crop image', keywords: ['trim', 'aspect ratio', 'cut', 'crop box', '16:9', 'square'] },
    { id: 'image-redact', name: 'Redact image', keywords: ['censor', 'hide', 'blur face', 'pixelate region', 'blackout', 'privacy'] },
    { id: 'add-text-to-image', name: 'Add text to image', keywords: ['label', 'title', 'write on image', 'caption'] },
    { id: 'image-watermark', name: 'Watermark image', keywords: ['logo', 'copyright', 'stamp', 'protect', 'tile'] },
    { id: 'meme-generator', name: 'Meme generator', keywords: ['impact', 'top text', 'bottom text', 'funny'] },
  ],
});
