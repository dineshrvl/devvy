import { defineTool, type HelpDoc, type Mode, type OptionSpec, type OptValues } from '~/core/types';
import { oneFile } from '~/tools/_shared/files';
import { makeCanvas } from '~/tools/_shared/image';
import { canvasOf, fileInput, imageOut, quality } from './_canvas';
import { alphaBounds, chromaKey, extractInk, floodRemove, hexToRgb, otsu, removeColor, type Rgb } from './_pixels';

const trim: OptionSpec = { id: 'trim', label: 'Trim empty edges', kind: 'toggle', help: 'Crop the result to what is left.' };
const backdrop: OptionSpec[] = [
  { id: 'fill', label: 'New background', kind: 'select', default: 'transparent', choices: [{ value: 'transparent', label: 'Transparent' }, { value: 'color', label: 'Colour' }] },
  { id: 'bg', label: 'Background colour', kind: 'color', default: '#ffffff', showIf: (o) => o.fill === 'color' },
];

/** The most common colour among the border pixels, in 4-bit-per-channel buckets. Used to guess a key colour. */
export function borderColor(d: Uint8ClampedArray, w: number, h: number): Rgb {
  const count = new Map<number, [number, number, number, number]>();
  const add = (x: number, y: number) => {
    const o = (y * w + x) * 4, key = ((d[o] >> 4) << 8) | ((d[o + 1] >> 4) << 4) | (d[o + 2] >> 4);
    const e = count.get(key);
    if (e) { e[0]++; e[1] += d[o]; e[2] += d[o + 1]; e[3] += d[o + 2]; } else count.set(key, [1, d[o], d[o + 1], d[o + 2]]);
  };
  const sx = Math.max(1, Math.floor(w / 400)), sy = Math.max(1, Math.floor(h / 400));
  for (let x = 0; x < w; x += sx) { add(x, 0); add(x, h - 1); }
  for (let y = 0; y < h; y += sy) { add(0, y); add(w - 1, y); }
  let best: [number, number, number, number] = [0, 0, 0, 0];
  for (const e of count.values()) if (e[0] > best[0]) best = e;
  return best[0] ? [Math.round(best[1] / best[0]), Math.round(best[2] / best[0]), Math.round(best[3] / best[0])] : [255, 255, 255];
}

async function cutout(file: File, opt: OptValues, suffix: string, fn: (d: Uint8ClampedArray, w: number, h: number) => void) {
  const { canvas, ctx } = await canvasOf(file);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  fn(img.data, canvas.width, canvas.height);
  ctx.putImageData(img, 0, 0);
  let out = canvas;
  if (opt.trim) {
    const b = alphaBounds(img.data, canvas.width, canvas.height);
    if (!b) throw new Error('Nothing is left after removal. Lower the tolerance.');
    const t = makeCanvas(b.w, b.h); t.ctx.drawImage(canvas, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h); out = t.canvas;
  }
  const filled = opt.fill === 'color';
  if (filled) { const t = makeCanvas(out.width, out.height); t.ctx.fillStyle = opt.bg; t.ctx.fillRect(0, 0, out.width, out.height); t.ctx.drawImage(out, 0, 0); out = t.canvas; }
  return imageOut(out, file, opt, suffix, !filled);
}

const TOOL_HELP: HelpDoc = {
  notes: [
    'These modes decide what to remove from the colour or brightness of each pixel. They do not recognise people or objects. For a photo with a busy background, use Remove Background.',
    'Results with transparent areas are saved as PNG or WebP. A JPG is saved as PNG, because JPG cannot store transparency.',
    'TIFF and HEIC are the only inputs that need the Devvy backend: the browser cannot open them, so the file is sent to the backend to be decoded and the work then runs on this device, with the same result as for any other format. With the backend offline these two formats stop with a message asking you to start it.',
  ],
};

const HELP: Record<string, HelpDoc> = {
  'remove-white-background': {
    summary: 'Make one colour transparent, white by default. Use it for logos, icons, product shots and scans that sit on a plain, evenly coloured background.',
    steps: ['Add an image.', 'Pick the colour to remove if it is not white.', 'Raise Tolerance until the background has gone, then adjust Edge softness until no pale fringe is left.', 'If white parts inside the subject have vanished too, turn on Only where it touches the edges.', 'Download the PNG.'],
    notes: [
      'Without Only where it touches the edges, every pixel of that colour is removed wherever it is, including highlights, eyes and white lettering inside the subject.',
      'With it on, removal starts from the four corners and spreads through connected background. The corners must show the background for this to work.',
      'Shadows and gradients in the background are a different colour and will remain unless the tolerance is high enough to include them.',
    ],
  },
  'green-screen-remover': {
    summary: 'Remove a green or blue studio screen from behind a subject (chroma key). It matches on colour tone and ignores brightness, so shadows and uneven lighting on the screen are removed too.',
    steps: ['Add a photo taken in front of a green or blue screen.', 'Leave the automatic screen colour on, or turn it off and pick the colour yourself.', 'Adjust Tolerance and Edge softness until the screen has gone and the subject is intact.', 'Keep the result transparent or choose a new background colour.'],
    notes: [
      'The automatic setting uses the most common colour along the border of the image. If the subject fills the frame edge, pick the colour by hand.',
      'Anything in the subject that is close to the screen colour, such as a green shirt, becomes transparent as well.',
      'Remove colour spill takes the green or blue cast off hair and edges, where light has bounced off the screen.',
      'With a new background colour the result has no transparency, so a JPG stays a JPG.',
    ],
  },
  'signature-extractor': {
    summary: 'Turn a photo or scan of a signature on paper into ink on a transparent background, ready to place on a PDF or document.',
    steps: ['Sign on plain white paper with a dark pen and photograph or scan it in even light.', 'Add the image. If you can, crop it to the signature first.', 'If paper texture or shadow remains, turn off the automatic ink level and lower Ink level by hand.', 'Choose the ink colour and download the PNG.'],
    notes: [
      'Ink is found by darkness alone: anything darker than the ink level is kept. Ruled lines, printed text, folds and deep shadows are kept too, so crop them out.',
      'The automatic level uses Otsu\'s method, which looks at the spread of brightness in the image and picks the level that best separates the dark group (ink) from the light group (paper).',
      'Black, Blue and Custom replace the pen colour with one flat colour. As scanned keeps the original pen colour.',
      'Trim empty edges is on by default, so the result is cropped tightly around the ink.',
      'Everything is done on this device and the signature is not uploaded, unless the file is a TIFF or HEIC: the browser cannot open those, so they are sent to the Devvy backend to be decoded when it is running.',
    ],
  },
};
// Every mode here opens its input through bitmapOf (or a backend encoder), which sends a file the browser cannot
// decode (TIFF, HEIC) to the backend when it is running. The flag makes the help panel and status bar say so.
const withHelp = (modes: Mode[]): Mode[] => modes.map((m) => ({ ...m, help: HELP[m.id], usesBackendWhenAvailable: true }));

export default defineTool({
  id: 'background-keyer', name: 'Colour Key and Signature', category: 'images', icon: 'Eraser',
  description: 'Make one colour transparent, key out a green screen and lift signatures off paper. Colour-based, on the device. For photos, use Remove Background, which finds the subject with a segmentation model.',
  keywords: ['transparent', 'cutout', 'background', 'chroma key'],
  help: TOOL_HELP,
  modes: withHelp([
    { id: 'remove-white-background', name: 'Remove white background', description: 'Make white (or any chosen colour) transparent, with a soft edge so no pale fringe is left.',
      keywords: ['transparent', 'logo', 'white to transparent'], inputs: fileInput,
      options: [
        { id: 'color', label: 'Colour to remove', kind: 'color', default: '#ffffff' },
        { id: 'tolerance', label: 'Tolerance', kind: 'range', min: 0, max: 200, default: 18, help: 'How different a pixel may be from the chosen colour and still be removed. Raise it for off-white or unevenly lit backgrounds; lower it if pale parts of the subject disappear.' },
        { id: 'softness', label: 'Edge softness', kind: 'range', min: 0, max: 120, default: 30, help: 'Colours a little beyond the tolerance become partly transparent instead of staying solid. This removes the pale fringe around the subject.' },
        { id: 'connected', label: 'Only where it touches the edges', kind: 'toggle', help: 'Keeps white areas that are enclosed by the subject, such as eyes or paper inside a logo.' },
        trim, quality,
      ],
      run: (ctx) => cutout(oneFile(ctx), ctx.opt, '-transparent', (d, w, h) => {
        const o = ctx.opt, key = hexToRgb(o.color);
        if (!o.connected) { removeColor(d, key, o.tolerance, o.softness); return; }
        // Flood from the edges on a copy keyed to the chosen colour, then soften only along that mask.
        const copy = new Uint8ClampedArray(d);
        for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) { const p = (yy * w + xx) * 4; copy[p] = key[0]; copy[p + 1] = key[1]; copy[p + 2] = key[2]; copy[p + 3] = 255; }
        const { mask } = floodRemove(copy, w, h, o.tolerance + o.softness / 2, 0);
        const keyed = new Uint8ClampedArray(d);
        removeColor(keyed, key, o.tolerance, o.softness);
        for (let i = 0; i < mask.length; i++) {
          const near = mask[i] || (i % w > 0 && mask[i - 1]) || (i % w < w - 1 && mask[i + 1]) || (i >= w && mask[i - w]) || (i < mask.length - w && mask[i + w]);
          if (near) { const p = i * 4; d[p] = keyed[p]; d[p + 1] = keyed[p + 1]; d[p + 2] = keyed[p + 2]; d[p + 3] = keyed[p + 3]; }
        }
      }) },
    { id: 'green-screen-remover', name: 'Green screen', description: 'Chroma key: remove a green or blue screen by hue, so shadows and uneven lighting on the screen are removed too.',
      keywords: ['chroma key', 'blue screen', 'greenscreen'], inputs: fileInput,
      options: [
        { id: 'auto', label: 'Pick the screen colour from the edges', kind: 'toggle', default: true },
        { id: 'key', label: 'Screen colour', kind: 'color', default: '#00b140', showIf: (o) => !o.auto },
        { id: 'tolerance', label: 'Tolerance', kind: 'range', min: 1, max: 120, default: 40, help: 'How far a colour may be from the screen colour and still be removed. Raise it if patches of screen remain; lower it if parts of the subject go see-through.' },
        { id: 'softness', label: 'Edge softness', kind: 'range', min: 0, max: 80, default: 20, help: 'Width of the band of partly transparent colours between removed and kept. Higher values give softer edges around hair.' },
        { id: 'spill', label: 'Remove colour spill', kind: 'toggle', default: true, help: 'Takes the green cast off hair and edges.' },
        trim, ...backdrop, quality,
      ],
      run: (ctx) => cutout(oneFile(ctx), ctx.opt, '-keyed', (d, w, h) => {
        const o = ctx.opt;
        chromaKey(d, o.auto ? borderColor(d, w, h) : hexToRgb(o.key), o.tolerance, o.softness, !!o.spill);
      }) },
    { id: 'signature-extractor', name: 'Signature extractor', description: 'Turn a photo or scan of a signature on paper into ink on a transparent background, ready to place on a document.',
      keywords: ['signature', 'sign', 'transparent', 'handwriting', 'scan'], inputs: fileInput,
      options: [
        { id: 'auto', label: 'Find the ink level automatically', kind: 'toggle', default: true, help: 'Uses Otsu\'s method to separate ink from paper.' },
        { id: 'level', label: 'Ink level', kind: 'range', min: 1, max: 255, default: 140, showIf: (o) => !o.auto, help: 'Pixels darker than this count as ink.' },
        { id: 'softness', label: 'Edge softness', kind: 'range', min: 1, max: 120, default: 40, help: 'How gradually ink fades into paper. Higher values keep faint strokes but also keep more paper shadow.' },
        { id: 'ink', label: 'Ink colour', kind: 'select', default: 'black', choices: [{ value: 'keep', label: 'As scanned' }, { value: 'black', label: 'Black' }, { value: 'blue', label: 'Blue' }, { value: 'custom', label: 'Custom' }] },
        { id: 'color', label: 'Custom ink colour', kind: 'color', default: '#0b3d91', showIf: (o) => o.ink === 'custom' },
        { ...trim, default: true }, quality,
      ],
      run: (ctx) => cutout(oneFile(ctx), ctx.opt, '-signature', (d) => {
        const o = ctx.opt, level = o.auto ? otsu(d) : o.level;
        const ink = o.ink === 'keep' ? undefined : hexToRgb(o.ink === 'black' ? '#111111' : o.ink === 'blue' ? '#0b3d91' : o.color);
        // Start the ramp slightly above the level so faint pen strokes keep some opacity.
        extractInk(d, level + o.softness * 0.25, o.softness, ink);
      }) },
  ]),
});
