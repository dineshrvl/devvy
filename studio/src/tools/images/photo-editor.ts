import { defineTool } from '~/core/types';
import { ENCODER_NOTES } from './_targets';

export default defineTool({
  id: 'photo-editor-view', name: 'Photo Editor', category: 'images', icon: 'SlidersHorizontal',
  description: 'Non-destructive photo editing on the device: exposure, contrast, highlights and shadows, temperature, tint, vibrance, a tone curve with levels and histogram, sharpen and clarity, blur, vignette and grain. Each group can be switched off or reset on its own. Crop with aspect presets, straighten, rotate and flip; hold a button to see the photo before your changes; undo and redo. Export runs in a background worker with a progress bar and a Stop button, and writes PNG, JPG, WebP, AVIF or JPEG XL with the Squoosh encoders.',
  keywords: ['edit', 'photo', 'brightness', 'contrast', 'saturation', 'exposure', 'crop', 'adjust', 'curves', 'levels', 'highlights', 'shadows', 'sharpen', 'straighten', 'histogram'],
  help: {
    summary: 'Adjust a photo: light, colour, a tone curve with levels, sharpness, blur, vignette and grain, plus crop, straighten, rotate and flip. Nothing is applied to the photo until you export, so every setting can be changed, switched off or reset at any time.',
    steps: [
      'Drop, choose or paste a photo.',
      'Start with Light (exposure, contrast, highlights, shadows), then Colour (temperature, tint, saturation, vibrance).',
      'Use Crop and straighten to level the horizon and cut the photo to shape. Press Apply crop to confirm the frame.',
      'Hold the Hold for before button, or the backslash key, to compare with the unadjusted photo.',
      'Under Export choose PNG, JPG, WebP, AVIF or JPEG XL, then download or copy. A bar shows the progress; Stop export ends it at once.',
    ],
    notes: [
      'Light: Exposure brightens or darkens the whole photo as if more or less light had reached the camera. Highlights and Shadows change only the bright or only the dark areas, to recover a pale sky or lift a dark corner.',
      'Colour: Temperature moves colours between blue (cool) and orange (warm), and Tint between green and magenta; together they correct a colour cast. Vibrance strengthens weak colours more than strong ones, so it is gentler on skin than Saturation.',
      'Curve and levels: the grey shape is the histogram, a chart of how many pixels there are at each brightness from black (left) to white (right). The curve remaps brightness: pull it up to brighten those tones, down to darken them. Click the line to add a point, drag to move it, double-click to remove it. Black point and White point set which tones become pure black and pure white, and Auto levels sets them from the histogram.',
      'Detail and Effects: Sharpen crisps fine edges. Clarity adds or removes contrast in mid-sized detail. Vignette darkens the corners. Grain adds film-like speckle.',
      'Each group has an eye button that switches it off without losing its settings, and a Reset link.',
      'Straighten turns the photo by up to 45° either way and trims the empty corners automatically, so the result is slightly smaller. Rotating by a quarter turn or flipping removes the current crop.',
      'Hold for before hides the adjustments only. Crop, straighten, rotation and flips stay in place.',
      'Undo and redo cover the last 80 changes (Ctrl or Cmd+Z, with Shift to redo).',
      'Large photos are previewed at reduced size so the sliders stay responsive. Export works on the full resolution in a background worker: turning and cropping, each adjustment, then encoding, with the step shown above a progress bar. The app stays usable meanwhile, and Stop export ends the work immediately. On a browser without background workers or OffscreenCanvas the same steps run on the page; the screen is then busy during each step and Stop takes effect between steps.',
      ...ENCODER_NOTES,
      'A line under Export names the encoder that wrote the last file. Copy always puts a PNG on the clipboard, written quickly and not optimised. AVIF export of a large photo can take many seconds.',
      'Colour profiles: a photo with an embedded profile such as Display P3 or Adobe RGB is converted to sRGB by the browser when it is opened, so the preview shows the right colours, and the export is sRGB with no profile. A note under Export names the profile when this applies. Limits: the conversion is at 8 bits per channel and colours outside sRGB are clipped; the editor cannot keep the original profile. To compress or convert a file and keep its profile, use the Image Compressor or the Image Converter.',
      'Adjustments apply to the whole photo. There are no layers, selections, brushes or retouching tools.',
      'Edits are not saved. Opening another photo or closing the tool discards them, so export first. The exported file carries no metadata (EXIF, GPS) from the original, and JPG saves see-through areas as white.',
      'Everything happens on this device. TIFF and HEIC files are the exception: the browser cannot open them, so they are sent to the Devvy backend to be decoded, and cannot be opened while it is offline.',
    ],
  },
  usesBackendWhenAvailable: true,
  view: () => import('./_PhotoEditorView'),
  savesState: true,
  aliases: [{ id: 'photo-editor', name: 'Photo editor', keywords: ['image editor', 'edit photo', 'retouch'] }],
});
