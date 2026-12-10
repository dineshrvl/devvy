import { defineTool, type HelpDoc, type OptionSpec, type OptValues } from '~/core/types';
import { partAliases, partOpt, partOptions, type FoldPart } from '~/tools/_shared/fold';
import { oneFile } from '~/tools/_shared/files';
import { makeCanvas } from '~/tools/_shared/image';
import { editPixels, fileInput, imageOut, quality } from './_canvas';
import * as px from './_pixels';

type Fn = (d: Uint8ClampedArray, w: number, h: number, opt: OptValues) => Uint8ClampedArray | void;

const range = (id: string, label: string, min: number, max: number, def: number, unit?: string, step?: number, help?: string): OptionSpec =>
  ({ id, label, kind: 'range', min, max, default: def, unit, step, help });

/** Named looks for the Filters mode. Each is a set of adjustments applied in one pass. */
export const LOOKS: Record<string, { label: string; adjust?: px.Adjust; sepia?: number; gray?: number; fade?: number; tint?: [string, number] }> = {
  none: { label: 'None' },
  vivid: { label: 'Vivid', adjust: { saturation: 35, contrast: 12 } },
  warm: { label: 'Warm', adjust: { temperature: 45, saturation: 8 } },
  cool: { label: 'Cool', adjust: { temperature: -45, saturation: 5 } },
  fade: { label: 'Fade', adjust: { contrast: -22, saturation: -18, brightness: 8 }, fade: 0.12 },
  noir: { label: 'Noir', gray: 1, adjust: { contrast: 35, brightness: -4 } },
  vintage: { label: 'Vintage', sepia: 0.55, adjust: { contrast: -8, saturation: -10 }, fade: 0.08 },
  dramatic: { label: 'Dramatic', adjust: { contrast: 45, saturation: -15, brightness: -6 } },
  matte: { label: 'Matte', adjust: { contrast: -12, saturation: -8 }, fade: 0.16, tint: ['#31506b', 0.12] },
  sunset: { label: 'Sunset', adjust: { temperature: 60, saturation: 20, contrast: 8 }, tint: ['#ff7a3d', 0.1] },
};

export function applyLook(d: Uint8ClampedArray, name: string, strength = 1) {
  const look = LOOKS[name];
  if (!look || name === 'none' || strength <= 0) return;
  const src = strength < 1 ? new Uint8ClampedArray(d) : null;
  if (look.gray) px.grayscale(d, look.gray);
  if (look.sepia) px.sepia(d, look.sepia);
  if (look.adjust) px.adjust(d, look.adjust);
  if (look.tint) px.colorize(d, px.hexToRgb(look.tint[0]), look.tint[1]);
  if (look.fade) { const lift = look.fade * 255, k = 1 - look.fade; for (let i = 0; i < d.length; i += 4) { d[i] = d[i] * k + lift; d[i + 1] = d[i + 1] * k + lift; d[i + 2] = d[i + 2] * k + lift; } }
  if (src) for (let i = 0; i < d.length; i += 4) { d[i] = src[i] + (d[i] - src[i]) * strength; d[i + 1] = src[i + 1] + (d[i + 1] - src[i + 1]) * strength; d[i + 2] = src[i + 2] + (d[i + 2] - src[i + 2]) * strength; }
}

/** Halftone: sample a softened copy on a rotated grid and draw one dot per cell, sized by darkness. */
export function halftone(d: Uint8ClampedArray, w: number, h: number, o: { cell: number; angle: number; mode: string; ink: string; paper: string; shape: string }): Uint8ClampedArray {
  const cell = Math.max(2, o.cell), soft = new Uint8ClampedArray(d);
  px.gaussianBlur(soft, w, h, cell / 2.5);
  const { ctx } = makeCanvas(w, h);
  ctx.fillStyle = o.paper; ctx.fillRect(0, 0, w, h);
  const a = (o.angle * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), cx = w / 2, cy = h / 2;
  const reach = Math.ceil(Math.sqrt(w * w + h * h) / 2 / cell) + 1, color = o.mode === 'color';
  if (!color) { ctx.fillStyle = o.ink; ctx.beginPath(); }
  for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
    const gx = i * cell, gy = j * cell, x = cx + gx * cos - gy * sin, y = cy + gx * sin + gy * cos;
    if (x < -cell || y < -cell || x > w + cell || y > h + cell) continue;
    const sx = Math.min(w - 1, Math.max(0, Math.round(x))), sy = Math.min(h - 1, Math.max(0, Math.round(y))), p = (sy * w + sx) * 4;
    const dark = 1 - (0.299 * soft[p] + 0.587 * soft[p + 1] + 0.114 * soft[p + 2]) / 255;
    // Dot area, not radius, is proportional to darkness. 0.71 lets the darkest dots just overlap their neighbours.
    const r = (color ? 0.5 + 0.21 * dark : 0.71) * cell * Math.sqrt(color ? Math.max(dark, 0.25) : dark);
    if (r < 0.35) continue;
    if (color) { ctx.fillStyle = `rgb(${soft[p]},${soft[p + 1]},${soft[p + 2]})`; ctx.beginPath(); }
    if (o.shape === 'square') { const sq = r * 1.6; ctx.rect(x - sq / 2, y - sq / 2, sq, sq); }
    else if (o.shape === 'line') ctx.rect(x - cell / 2 - 0.5, y - r * 0.7, cell + 1, r * 1.4);
    else { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
    if (color) ctx.fill();
  }
  if (!color) ctx.fill();
  const out = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < out.length; i += 4) out[i] = d[i];
  return out;
}

const EFFECTS: Record<string, { label: string; run: (d: Uint8ClampedArray, w: number, h: number, t: number) => Uint8ClampedArray | void }> = {
  sketch: { label: 'Pencil sketch', run: (d, w, h, t) => px.sketch(d, w, h, 2 + t * 14, 1 + t) },
  emboss: { label: 'Emboss', run: (d, w, h, t) => px.convolve3(d, w, h, px.embossKernel(0.4 + t * 1.6), 128) },
  edges: { label: 'Edges', run: (d, w, h, t) => px.edges(d, w, h, 'sobel', 0.5 + t * 2.5) },
  neon: { label: 'Neon edges', run: (d, w, h, t) => { const src = new Uint8ClampedArray(d); px.edges(d, w, h, 'sobel', 1 + t * 3); for (let i = 0; i < d.length; i += 4) { const e = d[i] / 255; d[i] = src[i] * e * 1.6; d[i + 1] = src[i + 1] * e * 1.6; d[i + 2] = src[i + 2] * e * 1.6; } } },
  pixelate: { label: 'Pixelate', run: (d, w, h, t) => px.pixelate(d, w, h, Math.max(2, Math.round((Math.max(w, h) / 400) * (2 + t * 22)))) },
  posterize: { label: 'Posterize', run: (d, _w, _h, t) => px.posterize(d, Math.round(8 - t * 6)) },
  solarize: { label: 'Solarize', run: (d, _w, _h, t) => px.solarize(d, 255 - t * 200) },
  halftone: { label: 'Halftone', run: (d, w, h, t) => halftone(d, w, h, { cell: Math.max(3, (Math.max(w, h) / 500) * (3 + t * 10)), angle: 45, mode: 'mono', ink: '#111111', paper: '#ffffff', shape: 'dot' }) },
  grain: { label: 'Film grain', run: (d, _w, _h, t) => px.grain(d, 8 + t * 50, true, 7) },
  vignette: { label: 'Vignette', run: (d, w, h, t) => px.vignette(d, w, h, 0.3 + t * 0.7, 0.35, 0.7) },
  glow: { label: 'Soft glow', run: (d, w, h, t) => { const soft = new Uint8ClampedArray(d); px.gaussianBlur(soft, w, h, Math.max(w, h) / 120); const k = 0.3 + t * 0.6; for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = 255 - ((255 - d[i + c]) * (255 - soft[i + c] * k)) / 255; } },
  thermal: { label: 'Thermal', run: (d, _w, _h, t) => { for (let i = 0; i < d.length; i += 4) { const y = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255, v = Math.pow(y, 1.4 - t * 0.8); d[i] = 255 * Math.min(1, v * 3); d[i + 1] = 255 * Math.min(1, Math.max(0, v * 3 - 1)); d[i + 2] = 255 * (v < 0.33 ? v * 2.2 : Math.max(0, v * 3 - 2)); } } },
};

const colorChoices = [
  { value: 'protanopia', label: 'Protanopia (no red cones)' }, { value: 'deuteranopia', label: 'Deuteranopia (no green cones)' },
  { value: 'tritanopia', label: 'Tritanopia (no blue cones)' }, { value: 'achromatopsia', label: 'Achromatopsia (no colour)' },
];

const FORMAT_NOTE = 'PNG, JPG and WebP files are saved in the format they came in. Any other input (GIF, AVIF, BMP, SVG, TIFF, HEIC) is saved as PNG.';
const TOOL_HELP: HelpDoc = {
  notes: [
    FORMAT_NOTE,
    'The filter runs on the full-size image each time a setting changes, so very large photos update with a short delay.',
    'For an animated GIF, WebP or PNG only the first frame is processed.',
    'Metadata such as EXIF and GPS location is not carried into the result.',
    'TIFF and HEIC are the only inputs that need the Devvy backend: the browser cannot open them, so the file is sent to the backend to be decoded and the filter then runs on this device. The result is the same as for any other format. With the backend offline these two formats stop with a message asking you to start it; every other format is unaffected.',
  ],
};

const HELP: Record<string, HelpDoc> = {
  'image-filters': {
    summary: 'Give a photo a ready-made look such as Vivid, Warm, Noir or Vintage, then fine-tune brightness, contrast, saturation and warmth. Use it for a quick colour treatment without opening the full Photo Editor.',
    steps: ['Add an image.', 'Pick a Look. Lower Look strength to blend it with the original.', 'Adjust the four sliders if needed. They are applied on top of the look.', 'Download the result.'],
    notes: ['Set Look to None to use only the sliders.', 'Warmth shifts colours towards orange (positive) or blue (negative).'],
  },
  'image-effects': {
    summary: 'Twelve stylised effects with one strength slider: pencil sketch, emboss, edges, neon edges, pixelate, posterize, solarize, halftone, film grain, vignette, soft glow and thermal. Use it to try effects quickly.',
    notes: ['Most of these effects also have their own mode on this screen with more settings, for example Halftone, Vignette and Photo to sketch.', 'Pixelate and Halftone scale their block and dot size to the image, so the same strength looks similar on small and large pictures.', 'Film grain here always uses the same pattern. Use the Film grain mode to change it.'],
  },
  'grayscale-image': {
    summary: 'Remove colour and leave shades of grey. Brightness is weighted the way the eye sees it (green counts most, blue least), so the result looks natural rather than flat.',
    notes: ['Amounts below 100% keep some of the original colour.', 'The file is still stored as a colour image, so the file size does not drop much.'],
  },
  'sepia-filter': {
    summary: 'Give the image the warm brown tone of an old photograph. Lower the amount for a subtler tint.',
  },
  'invert-image': {
    summary: 'Swap every colour for its opposite, like a photographic negative: black becomes white, blue becomes yellow. Useful for turning a dark screenshot light, or for viewing scanned film negatives.',
    notes: ['Transparency is left as it is unless you turn on Invert transparency too, which makes solid areas see-through and see-through areas solid.', 'A JPG cannot store transparency. If you invert transparency on a JPG the areas that become see-through are saved as black; convert the image to PNG first.'],
  },
  'blur-image': {
    summary: 'Soften the whole image with a Gaussian blur, the smooth blur that looks like an out-of-focus lens. Use it for backgrounds, or to hide fine detail.',
    notes: ['The whole picture is blurred. To blur one area only, use Redact on the Crop, Redact, Text and Watermark screen.', 'Blurred text can sometimes be recovered. Use a solid redaction box to hide anything sensitive.'],
  },
  'sharpen-image': {
    summary: 'Make edges and fine detail crisper. Unsharp mask compares the image with a blurred copy of itself and strengthens the differences, which suits photos. The 3x3 kernel looks only at each pixel\'s immediate neighbours and gives a harder result that suits screenshots and line art.',
    notes: ['Sharpening cannot recover detail that was never captured. It makes a slightly soft image look crisper; it does not fix a badly out-of-focus one.', 'High amounts create bright halos along edges and make noise more visible.'],
  },
  'emboss-image': {
    summary: 'Turn the image into a raised relief, as if pressed into grey metal or paper and lit from one side. Flat areas become mid-grey and edges become highlights and shadows.',
    notes: ['Light from sets which side of each edge is bright.', 'Turn Grey relief off to keep a trace of the original colours.'],
  },
  'edge-detection': {
    summary: 'Draw only the outlines in an image: bright lines where brightness changes sharply, black elsewhere. Use it to make line art from a photo or to check where an image has real detail.',
    notes: ['Turn on Dark lines on white for a result that looks like a drawing.', 'Noisy or textured photos produce many small speckles. Raise Smooth first to remove them.', 'The result is always grey: colour is ignored.'],
  },
  'posterize-image': {
    summary: 'Reduce the number of shades in the image so smooth gradients become flat bands of colour, like a screen-printed poster.',
    notes: ['This changes how the picture looks, not how it is stored. To make a PNG smaller by limiting its colours, use the Image Compressor with the palette option.'],
  },
  'solarize-image': {
    summary: 'Invert only the bright parts of the image and leave the dark parts alone. This imitates a darkroom effect where over-exposed areas flip to dark, giving a surreal, partly negative look.',
  },
  'threshold-image': {
    summary: 'Reduce the image to two colours: every pixel brighter than a chosen level becomes the light colour and the rest become the dark colour. Use it to clean up scans of text, signatures and line drawings.',
    notes: ['Pick the level automatically uses Otsu\'s method, which examines the spread of brightness in the image and chooses the level that best separates the dark group from the light group. It works well when the image has two clear groups, such as ink and paper.', 'Uneven lighting, such as a shadow across a page, cannot be fixed with one level. Part of the page will turn dark.', 'Transparency is kept as it is.'],
  },
  'image-pixelate': {
    summary: 'Replace the image with large square blocks, each filled with the average colour of the pixels it covers. Use it for a mosaic look or to make a face or detail unrecognisable.',
    notes: ['The whole picture is pixelated. To cover one area only, use Redact on the Crop, Redact, Text and Watermark screen.', 'Pixelated text and numbers can sometimes be reconstructed. Use a solid redaction box for anything sensitive.', 'The image keeps its pixel dimensions; only the detail is removed.'],
  },
  'hue-shift': {
    summary: 'Rotate every colour around the colour wheel by the same angle, so reds become greens, greens become blues and so on. Use it to recolour an icon or illustration without redrawing it.',
    notes: ['Greys, black and white have no hue and do not change.', '180° gives the opposite colours without inverting brightness.', 'Brightness can shift slightly for strongly saturated colours, as it does with the CSS hue-rotate filter, which uses the same calculation.'],
  },
  'gamma-correction': {
    summary: 'Brighten or darken the mid-tones while pure black and pure white stay where they are. Use it when a photo looks too dark or washed out overall but brightness would clip the highlights or shadows.',
    example: { input: 'Gamma 1.6', output: 'A mid-grey of 128 becomes about 166. Black (0) and white (255) are unchanged.' },
    notes: ['1 leaves the image unchanged.'],
  },
  'colorize-image': {
    summary: 'Tint the whole image with one colour while keeping its light and shade. Dark areas go towards black, mid-tones take the chosen colour and highlights go towards white.',
    notes: ['Lower Strength to mix the tint with the original colours.', 'For two colours instead of one, use Duotone.'],
  },
  'duotone-generator': {
    summary: 'Redraw the image using only two colours: one for the shadows and one for the highlights, with a smooth blend between them. This is the bold two-colour look used on posters and album covers.',
    notes: ['Pick a dark colour for Shadows and a light one for Highlights to keep the picture readable. Swapping them gives a negative.', 'The original colours are discarded; only brightness is used.'],
  },
  'halftone-generator': {
    summary: 'Redraw the image as a pattern of dots whose size follows how dark the picture is, the way newspapers and comics print photographs with one ink.',
    notes: ['One colour draws ink-coloured dots on the paper colour. Image colours gives each dot the colour of the picture underneath it.', 'Detail smaller than the dot spacing is lost. Use a small spacing for small images.', 'Transparent areas of the original stay transparent.'],
  },
  'film-grain': {
    summary: 'Add fine random speckle like the grain of photographic film. It gives digital photos texture and helps hide banding in smooth gradients.',
    notes: ['The same Pattern number always gives the same grain, so a result can be reproduced.', 'Grain makes JPG and WebP files larger, because noise does not compress well.'],
  },
  'vignette-effect': {
    summary: 'Darken (or tint) the corners and edges so the eye is drawn to the centre of the picture.',
    notes: ['The effect is centred on the middle of the image and cannot be moved.', 'Choose white as the colour for a faded, light-edged look.'],
  },
  'photo-to-sketch': {
    summary: 'Turn a photo into something that looks like a pencil drawing: dark lines along edges on white paper.',
    notes: ['Works best on photos with clear outlines and good contrast. Busy textures such as grass or hair turn into dense scribble.', 'Coloured pencil keeps a tint of the original colours.', 'Raise Darkness if the lines look too faint.'],
  },
  'image-color-blindness': {
    summary: 'Show roughly how the image looks to someone with a colour vision deficiency (colour blindness). Use it to check that charts, maps and interface designs do not rely on colours that some people cannot tell apart.',
    notes: ['Protanopia and deuteranopia are the two forms of red-green colour blindness and are by far the most common. Tritanopia (blue-yellow) and achromatopsia (no colour at all) are rare.', 'Severity below 100% imitates the milder, more common forms, in which the colours are weakened rather than missing.', 'This is a standard published model (Machado, Oliveira and Fernandes, 2009), not an exact reproduction of any one person\'s vision. Screens and individuals vary.'],
  },
};
type Part = FoldPart & { fn: Fn; oldId: string };
const part = (oldId: string, key: string, label: string, name: string, options: OptionSpec[], fn: Fn, keywords?: string[]): Part =>
  ({ key, label, options, fn, oldId, old: { id: oldId, name, keywords } });

/** Colour and tone filters: each was a mode of its own, and its id is now an alias of Filters with it picked. */
const FILTERS: Part[] = [
  part('grayscale-image', 'grayscale', 'Grayscale', 'Grayscale', [range('amount', 'Amount', 0, 100, 100, '%')],
    (d, _w, _h, o) => px.grayscale(d, o.amount / 100), ['black and white', 'greyscale', 'desaturate']),
  part('sepia-filter', 'sepia', 'Sepia', 'Sepia', [range('amount', 'Amount', 0, 100, 100, '%')], (d, _w, _h, o) => px.sepia(d, o.amount / 100), ['old photo']),
  part('invert-image', 'invert', 'Invert', 'Invert', [{ id: 'alpha', label: 'Invert transparency too', kind: 'toggle' }],
    (d, _w, _h, o) => { px.invert(d); if (o.alpha) for (let i = 3; i < d.length; i += 4) d[i] = 255 - d[i]; }, ['negative']),
  part('blur-image', 'blur', 'Blur', 'Blur', [range('radius', 'Radius', 0, 100, 8, 'px', 0.5, 'How far each pixel is spread. Larger is blurrier. 0 leaves the image unchanged.')], (d, w, h, o) => px.gaussianBlur(d, w, h, o.radius / 2), ['gaussian', 'soften']),
  part('sharpen-image', 'sharpen', 'Sharpen', 'Sharpen', [
    { id: 'method', label: 'Method', kind: 'select', default: 'unsharp', choices: [{ value: 'unsharp', label: 'Unsharp mask' }, { value: 'kernel', label: '3x3 kernel' }] },
    range('amount', 'Amount', 0, 300, 100, '%', undefined, 'How strongly edges are emphasised. Above about 150% halos and noise start to show.'),
    { ...range('radius', 'Radius', 0.5, 10, 1.5, 'px', 0.5, 'Width of the edges that are sharpened. 1 to 2 px suits most photos; larger values add local contrast instead of fine detail.'), showIf: (o) => o.method === 'unsharp' },
  ], (d, w, h, o) => (o.method === 'kernel' ? px.convolve3(d, w, h, px.sharpenKernel(o.amount / 100)) : px.unsharp(d, w, h, o.amount / 100, o.radius)), ['crisp', 'unsharp mask']),
  part('threshold-image', 'threshold', 'Threshold (two colours)', 'Threshold', [
    { id: 'auto', label: 'Pick the level automatically', kind: 'toggle', help: 'Uses Otsu\'s method.' },
    { ...range('level', 'Level', 0, 255, 128, undefined, undefined, 'Brightness from 0 (black) to 255 (white). Raise it to turn more of the image dark.'), showIf: (o) => !o.auto },
    { id: 'dark', label: 'Dark colour', kind: 'color', default: '#000000' }, { id: 'light', label: 'Light colour', kind: 'color', default: '#ffffff' },
  ], (d, _w, _h, o) => px.threshold(d, o.auto ? px.otsu(d) : o.level, px.hexToRgb(o.dark), px.hexToRgb(o.light)), ['binarize', 'black and white']),
  part('hue-shift', 'hue', 'Hue shift', 'Hue shift', [range('degrees', 'Hue', -180, 180, 90, '°'), range('saturation', 'Saturation', -100, 100, 0)],
    (d, _w, _h, o) => { px.hueShift(d, o.degrees); if (o.saturation) px.adjust(d, { saturation: o.saturation }); }, ['hue rotate', 'recolor']),
  part('gamma-correction', 'gamma', 'Gamma', 'Gamma', [range('gamma', 'Gamma', 0.1, 4, 1.6, '', 0.05, 'Above 1 brightens, below 1 darkens.')], (d, _w, _h, o) => px.gamma(d, o.gamma), ['mid-tones']),
  part('colorize-image', 'colorize', 'Colorize', 'Colorize', [{ id: 'color', label: 'Colour', kind: 'color', default: '#2f80ed' }, range('strength', 'Strength', 0, 100, 100, '%')],
    (d, _w, _h, o) => px.colorize(d, px.hexToRgb(o.color), o.strength / 100), ['tint']),
  part('duotone-generator', 'duotone', 'Duotone', 'Duotone', [
    { id: 'dark', label: 'Shadows', kind: 'color', default: '#1b0b6e' }, { id: 'light', label: 'Highlights', kind: 'color', default: '#ffd166' },
    range('contrast', 'Contrast', 0, 100, 20, '%', undefined, 'Pushes mid-tones towards one of the two colours. 0 gives the smoothest blend.'),
  ], (d, _w, _h, o) => px.duotone(d, px.hexToRgb(o.dark), px.hexToRgb(o.light), o.contrast / 100), ['two colour']),
  part('image-color-blindness', 'cvd', 'Colour blindness simulator', 'Colour blindness simulator', [
    { id: 'type', label: 'Type', kind: 'select', default: 'deuteranopia', choices: colorChoices },
    range('severity', 'Severity', 0, 100, 100, '%', 1, 'Below 100% approximates the milder anomalous forms by blending with normal vision.'),
  ], (d, _w, _h, o) => px.colorBlind(d, o.type, o.severity / 100), ['color blind', 'accessibility', 'cvd']),
];

/** Effects with full settings (Effects › More settings): each was a mode of its own. Keys match EFFECTS. */
const FINE: Part[] = [
  part('emboss-image', 'emboss', 'Emboss', 'Emboss', [
    range('strength', 'Strength', 10, 300, 100, '%'),
    { id: 'direction', label: 'Light from', kind: 'select', default: '0', choices: ['Top left', 'Top', 'Top right', 'Right', 'Bottom right', 'Bottom', 'Bottom left', 'Left'].map((label, i) => ({ value: String(i), label })) },
    { id: 'gray', label: 'Grey relief', kind: 'toggle', default: true, help: 'Off keeps a trace of the original colours.' },
  ], (d, w, h, o) => { const out = px.convolve3(d, w, h, px.embossKernel(o.strength / 100, Number(o.direction)), 128); if (o.gray) px.grayscale(out); return out; }, ['relief']),
  part('edge-detection', 'edges', 'Edges', 'Edge detection', [
    { id: 'operator', label: 'Operator', kind: 'select', default: 'sobel', help: 'The formula used to find edges. Sobel is a good default. Scharr is more even across directions, Prewitt is slightly softer, and Laplacian gives thin lines and picks up more noise.', choices: [{ value: 'sobel', label: 'Sobel' }, { value: 'prewitt', label: 'Prewitt' }, { value: 'scharr', label: 'Scharr' }, { value: 'laplacian', label: 'Laplacian' }] },
    range('gain', 'Strength', 10, 500, 100, '%', undefined, 'Brightness of the lines. Raise it to bring out faint edges.'), range('smooth', 'Smooth first', 0, 5, 0, 'px', 0.5, 'A little blur before detection hides noise and texture.'),
    { id: 'invert', label: 'Dark lines on white', kind: 'toggle' },
  ], (d, w, h, o) => { px.gaussianBlur(d, w, h, o.smooth); px.edges(d, w, h, o.operator, o.gain / 100, o.invert); }, ['sobel', 'outline']),
  part('posterize-image', 'posterize', 'Posterize', 'Posterize', [range('levels', 'Levels per channel', 2, 16, 4, undefined, undefined, 'How many shades of red, green and blue are kept. 2 gives at most 8 colours, 4 gives at most 64.')], (d, _w, _h, o) => px.posterize(d, o.levels), ['poster']),
  part('solarize-image', 'solarize', 'Solarize', 'Solarize', [range('threshold', 'Threshold', 0, 255, 128, undefined, undefined, 'Tones at or above this brightness (0 is black, 255 is white) are inverted. Lower values invert more of the image.')], (d, _w, _h, o) => px.solarize(d, o.threshold)),
  part('image-pixelate', 'pixelate', 'Pixelate', 'Pixelate', [range('size', 'Block size', 2, 200, 12, 'px')], (d, w, h, o) => px.pixelate(d, w, h, o.size), ['mosaic', 'censor']),
  part('halftone-generator', 'halftone', 'Halftone', 'Halftone', [
    range('cell', 'Dot spacing', 3, 60, 10, 'px', undefined, 'Distance between dot centres. Larger spacing gives bigger, coarser dots.'), range('angle', 'Screen angle', 0, 90, 45, '°', undefined, 'Rotation of the grid of dots. 45° is the usual choice in print because the pattern is least noticeable.'),
    { id: 'shape', label: 'Shape', kind: 'select', default: 'dot', choices: [{ value: 'dot', label: 'Dots' }, { value: 'square', label: 'Squares' }, { value: 'line', label: 'Lines' }] },
    { id: 'mode', label: 'Ink', kind: 'select', default: 'mono', choices: [{ value: 'mono', label: 'One colour' }, { value: 'color', label: 'Image colours' }] },
    { id: 'ink', label: 'Ink colour', kind: 'color', default: '#111111', showIf: (o) => o.mode === 'mono' }, { id: 'paper', label: 'Paper colour', kind: 'color', default: '#ffffff' },
  ], (d, w, h, o) => halftone(d, w, h, o as any), ['dots', 'print', 'newspaper']),
  part('film-grain', 'grain', 'Film grain', 'Film grain', [
    range('amount', 'Amount', 0, 100, 25, '%'), { id: 'color', label: 'Coloured grain', kind: 'toggle' },
    { id: 'seed', label: 'Pattern', kind: 'number', default: 1, min: 1, step: 1, help: 'Change the number for a different grain pattern.' },
  ], (d, _w, _h, o) => px.grain(d, o.amount, !o.color, Number(o.seed) || 1), ['noise']),
  part('vignette-effect', 'vignette', 'Vignette', 'Vignette', [
    range('strength', 'Strength', 0, 100, 60, '%'), range('start', 'Clear centre', 0, 100, 35, '%', undefined, 'How far from the centre the image stays untouched, as a share of the distance to the corners.'), range('softness', 'Softness', 1, 100, 65, '%', undefined, 'Width of the fade from clear to full strength. Low values give a hard-edged oval.'),
    { id: 'color', label: 'Colour', kind: 'color', default: '#000000' },
  ], (d, w, h, o) => px.vignette(d, w, h, o.strength / 100, o.start / 100, o.softness / 100, px.hexToRgb(o.color)), ['dark corners']),
  part('photo-to-sketch', 'sketch', 'Pencil sketch', 'Photo to sketch', [
    range('detail', 'Line weight', 1, 40, 8, 'px', undefined, 'Low values give thin outlines only. High values add broad shading.'), range('darkness', 'Darkness', 50, 400, 150, '%'), { id: 'color', label: 'Coloured pencil', kind: 'toggle' },
  ], (d, w, h, o) => px.sketch(d, w, h, o.detail, o.darkness / 100, o.color), ['pencil', 'drawing']),
];
const fine = new Map(FINE.map((p) => [p.key, p]));
const hasFine = (o: OptValues) => fine.has(o.effect);

/** The help of each folded mode, as a note under its name. */
const partNotes = (parts: Part[]) => parts.flatMap((p) => {
  const h = HELP[p.oldId];
  return h ? [`${p.label}: ${h.summary ?? ''}${h.notes?.length ? ` ${h.notes.join(' ')}` : ''}`] : [];
});

const filtersHelp: HelpDoc = {
  summary: 'Give a photo a ready-made look such as Vivid, Warm, Noir or Vintage and fine-tune brightness, contrast, saturation and warmth, or apply one colour or tone filter: grayscale, sepia, invert, blur, sharpen, threshold, hue shift, gamma, colorize, duotone or a colour blindness preview.',
  steps: ['Add an image.', 'Under Filter, keep "Look and adjust" or pick one filter.', 'For a look, lower Look strength to blend it with the original and adjust the four sliders on top. For a filter, set its own options.', 'Download the result.'],
  notes: [...HELP['image-filters'].notes!, ...partNotes(FILTERS)],
};
const effectsHelp: HelpDoc = {
  summary: 'Stylised effects with one strength slider: pencil sketch, emboss, edges, neon edges, pixelate, posterize, solarize, halftone, film grain, vignette, soft glow and thermal. Turn on More settings for the full controls of an effect, such as the halftone dot shape or the vignette colour.',
  steps: ['Add an image.', 'Pick an effect and set its strength.', 'For finer control, turn on More settings (sketch, emboss, edges, pixelate, posterize, solarize, halftone, film grain and vignette have it).', 'Download the result.'],
  notes: ['Pixelate and Halftone scale their block and dot size to the image, so the same strength looks similar on small and large pictures.', 'Film grain with one strength always uses the same pattern; More settings lets you change it.', ...partNotes(FINE)],
};

const lookOptions: OptionSpec[] = [
  { id: 'look', label: 'Look', kind: 'select', default: 'vivid', choices: Object.entries(LOOKS).map(([value, l]) => ({ value, label: l.label })) },
  range('strength', 'Look strength', 0, 100, 100, '%'),
  range('brightness', 'Brightness', -100, 100, 0), range('contrast', 'Contrast', -100, 100, 0),
  range('saturation', 'Saturation', -100, 100, 0), range('temperature', 'Warmth', -100, 100, 0),
];

export default defineTool({
  id: 'image-filter-lab', name: 'Image Filters', category: 'images', icon: 'WandSparkles',
  description: 'Looks and colour filters (grayscale, sepia, blur, sharpen, duotone…) and stylised effects (sketch, halftone, pixelate, vignette…). Runs on the device and previews as you adjust.',
  keywords: ['filter', 'effect', 'photo', 'adjust'],
  help: TOOL_HELP,
  aliases: [...partAliases('image-filters', 'filter', FILTERS), ...partAliases('image-effects', 'effect', FINE, { fine: true })],
  // Both modes open their input through bitmapOf, which sends a file the browser cannot decode (TIFF, HEIC)
  // to the backend when it is running. usesBackendWhenAvailable makes the help panel and status bar say so.
  modes: [
    {
      id: 'image-filters', name: 'Filters', description: 'Pick a look and fine-tune it, or one colour or tone filter: grayscale, sepia, invert, blur, sharpen, threshold, hue, gamma, colorize, duotone, colour blindness.',
      keywords: ['preset', 'instagram', 'look', ...FILTERS.flatMap((p) => [p.label.toLowerCase(), ...(p.old?.keywords ?? [])])],
      usesBackendWhenAvailable: true, help: filtersHelp, inputs: fileInput,
      options: [
        { id: 'filter', label: 'Filter', kind: 'select', default: 'look', choices: [{ value: 'look', label: 'Look and adjust' }, ...FILTERS.map((p) => ({ value: p.key, label: p.label }))] },
        ...lookOptions.map((o): OptionSpec => ({ ...o, showIf: (opt: OptValues) => (opt.filter ?? 'look') === 'look' })),
        ...partOptions('filter', FILTERS),
        quality,
      ],
      run: async (ctx) => {
        const f = oneFile(ctx);
        const key = String(ctx.opt.filter ?? 'look');
        const p = FILTERS.find((x) => x.key === key);
        const canvas = await editPixels(f, (d, w, h) => {
          if (p) return p.fn(d, w, h, partOpt(ctx.opt, key));
          const o = ctx.opt;
          applyLook(d, o.look, o.strength / 100);
          if (o.brightness || o.contrast || o.saturation || o.temperature) px.adjust(d, o);
        });
        return imageOut(canvas, f, ctx.opt, `-${p ? key : 'filters'}`);
      },
    },
    {
      id: 'image-effects', name: 'Effects', description: 'Stylised effects such as sketch, emboss, halftone and glow with one strength control, or More settings for the full controls.',
      keywords: ['stylise', 'neon', 'glow', 'thermal', ...FINE.flatMap((p) => [p.label.toLowerCase(), p.old!.name.toLowerCase(), ...(p.old?.keywords ?? [])])],
      usesBackendWhenAvailable: true, help: effectsHelp, inputs: fileInput,
      options: [
        { id: 'effect', label: 'Effect', kind: 'select', default: 'sketch', choices: Object.entries(EFFECTS).map(([value, e]) => ({ value, label: e.label })) },
        { id: 'fine', label: 'More settings', kind: 'toggle', showIf: hasFine, help: 'The full controls of this effect instead of one strength slider.' },
        { ...range('amount', 'Strength', 0, 100, 50, '%'), showIf: (o) => !(o.fine && hasFine(o)) },
        ...partOptions('effect', FINE, (o, key) => !!o.fine && o.effect === key),
        quality,
      ],
      run: async (ctx) => {
        const f = oneFile(ctx);
        const key = String(ctx.opt.effect ?? 'sketch');
        const p = ctx.opt.fine ? fine.get(key) : undefined;
        const canvas = await editPixels(f, (d, w, h) => (p ? p.fn(d, w, h, partOpt(ctx.opt, key)) : (EFFECTS[key] ?? EFFECTS.sketch).run(d, w, h, ctx.opt.amount / 100)));
        return imageOut(canvas, f, ctx.opt, `-${key}`);
      },
    },
  ],
});
