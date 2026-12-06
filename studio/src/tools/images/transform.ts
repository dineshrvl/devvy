import { defineTool, type HelpDoc, type KvRow, type Mode, type OptionSpec, type Output } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { makeCanvas } from '~/tools/_shared/image';
import { formatBytes } from '~/lib/util';
import { bitmapOf, editCanvas, fileInput, imageOut, outExt, quality, resizeHQ, roundRectPath } from './_canvas';
import { isJpeg, rotateJpegLossless } from './_codecs';
import { aspectCrop, ratioLabel, rotatedSize } from './_geometry';
import { FILTERS } from './_resample';
import { FITS, PRESETS, resizeFile } from './_resize';

const fill: OptionSpec[] = [
  { id: 'fill', label: 'Empty areas', kind: 'select', default: 'transparent', choices: [{ value: 'transparent', label: 'Transparent' }, { value: 'color', label: 'Colour' }] },
  { id: 'bg', label: 'Fill colour', kind: 'color', default: '#ffffff', showIf: (o) => o.fill === 'color' },
];
/** What saving a pixel rotation costs in each output format. `exact` is a quarter or half turn. */
export function rotateLoss(ext: string, exact: boolean, quality: number): KvRow {
  if (ext === 'jpg' || ext === 'webp') return { label: 'Quality loss', value: `Some: re-compressed as ${ext === 'jpg' ? 'JPG' : 'WebP'} at ${quality}%`, hint: ext === 'jpg' ? 'For a JPG quarter or half turn, "Lossless (orientation flag)" avoids this.' : 'WebP is saved lossy here. Convert to PNG first if the copy must be exact.' };
  return { label: 'Quality loss', value: exact ? 'None: saved as PNG, which is lossless' : 'Only from redrawing at an angle; PNG itself is lossless' };
}
const pct = (id: string, label: string, def = 50): OptionSpec => ({ id, label, kind: 'range', min: 0, max: 100, default: def, unit: '%' });

/** Draw `bmp` through an affine matrix on a canvas sized to the transformed bounds. */
export function affineBounds(w: number, h: number, m: [number, number, number, number]): { w: number; h: number; minX: number; minY: number } {
  const xs = [0, m[0] * w, m[2] * h, m[0] * w + m[2] * h], ys = [0, m[1] * w, m[3] * h, m[1] * w + m[3] * h];
  const minX = Math.min(...xs), minY = Math.min(...ys);
  return { w: Math.max(1, Math.round(Math.max(...xs) - minX - 1e-9)), h: Math.max(1, Math.round(Math.max(...ys) - minY - 1e-9)), minX, minY };
}
/** 2x2 matrix [a, b, c, d] for scale, then skew, then rotation. Angles in degrees. */
export function matrixOf(o: { rotate?: number; scaleX?: number; scaleY?: number; skewX?: number; skewY?: number }): [number, number, number, number] {
  const rad = (v = 0) => (v * Math.PI) / 180, r = rad(o.rotate), c = Math.cos(r), s = Math.sin(r);
  const tx = Math.tan(rad(o.skewX)), ty = Math.tan(rad(o.skewY)), sx = o.scaleX ?? 1, sy = o.scaleY ?? 1;
  // skew * scale
  const a = sx, b = ty * sx, cc = tx * sy, d = sy;
  return [c * a - s * b, s * a + c * b, c * cc - s * d, s * cc + c * d];
}
function drawAffine(bmp: ImageBitmap, m: [number, number, number, number], bg?: string) {
  const b = affineBounds(bmp.width, bmp.height, m);
  if (b.w * b.h > 268_000_000) throw new Error('The result would be too large. Use a smaller scale.');
  const { canvas, ctx } = makeCanvas(b.w, b.h);
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, b.w, b.h); }
  ctx.setTransform(m[0], m[1], m[2], m[3], -b.minX, -b.minY);
  ctx.drawImage(bmp, 0, 0);
  return canvas;
}

/** Human-readable rows from an exifr result. Binary blobs are summarised, dates are printed in local time. */
export function metaRows(meta: Record<string, unknown> | undefined | null): KvRow[] {
  const rows: KvRow[] = [];
  const show = (v: unknown): string => {
    if (v instanceof Date) return isNaN(v.getTime()) ? 'Invalid date' : v.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' });
    if (v instanceof Uint8Array || v instanceof ArrayBuffer) return `${(v as Uint8Array).byteLength} bytes of binary data`;
    if (Array.isArray(v)) return v.length > 24 ? `${v.slice(0, 24).map(show).join(', ')} ... (${v.length} values)` : v.map(show).join(', ');
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(+v.toFixed(6));
    if (v && typeof v === 'object') return JSON.stringify(v);
    return String(v);
  };
  for (const [k, v] of Object.entries(meta ?? {})) {
    if (v === undefined || v === null || v === '') continue;
    const value = show(v);
    rows.push({ label: k.replace(/([a-z0-9])([A-Z])/g, '$1 $2'), value: value.length > 400 ? `${value.slice(0, 400)}...` : value });
  }
  return rows;
}

async function readMeta(file: File): Promise<Record<string, unknown> | undefined> {
  const exifr = await import('exifr');
  try { return await exifr.parse(file, { tiff: true, exif: true, gps: true, interop: true, ifd1: false, iptc: true, xmp: true, icc: false, jfif: true, ihdr: true, mergeOutput: true } as any); }
  catch { return undefined; }
}


const TOOL_HELP: HelpDoc = {
  notes: [
    'Unless a mode says otherwise, PNG, JPG and WebP files are saved in the format they came in and any other input is saved as PNG. A JPG is saved as PNG when the result has transparent areas, because JPG cannot store transparency.',
    'Saving a JPG or WebP again always re-compresses it at the Quality setting, which costs a little quality each time. PNG is lossless.',
    'Metadata such as EXIF and GPS location is not carried into the result. The one exception is Rotate with the lossless JPG method, which keeps the file and all its metadata and changes only the orientation flag.',
    'TIFF and HEIC are the only inputs that always need the Devvy backend: the browser cannot open them, so the file is sent to the backend to be decoded and the work then runs on this device, with the same result as for any other format. With the backend offline these two formats stop with a message asking you to start it.',
  ],
};

const HELP: Record<string, HelpDoc> = {
  'image-resize': {
    summary: 'Change how many pixels an image has: to an exact width and height, a percentage, a longest side or a common preset such as Full HD or an Instagram square. Use it to make a file small enough to upload or the exact size a website asks for.',
    steps: [
      'Add an image.',
      'Choose Size by. For Pixels, enter a width and leave the height at 0 (or the other way round) to keep the proportions.',
      'If you give both a width and a height, or pick a preset, choose what happens when the shape differs: fit inside, fill and crop, pad or stretch.',
      'Download the result. The new size is added to the file name.',
    ],
    example: { input: 'photo.jpg, 4000 x 3000 px. Size by: Longest side, 1280 px.', output: 'photo-1280x960.jpg, 1280 x 960 px' },
    notes: [
      'Enlarging does not add detail; the picture only gets softer. Turn on Never enlarge to leave small images alone. Fill and crop ignores that option, because it must reach the exact size.',
      'Still PNG, JPG, WebP, AVIF and JPEG XL images are resized on this device and keep their format. BMP and SVG are saved as PNG, and TIFF and HEIC as JPG. SVG is redrawn from the vector, so it stays sharp when enlarged.',
      'Encoders: the result is written on this device by MozJPEG (JPG), OxiPNG (PNG, lossless), libwebp (WebP), libavif (AVIF) or libjxl (JPEG XL), the same encoders Squoosh uses, so it is smaller than a browser would make it at the same quality. Scaling and encoding run in a background worker. The Details tab names the encoder that wrote the file.',
      'Device or backend: GIF files, and animated WebP and PNG, are sent to the Devvy backend when it is running. It resizes every frame, keeps the format and the animation, and uses the Lanczos filter when Resampling is set to Automatic. It is slower than the on-device path because the file is uploaded and sent back. A Details tab shows which engine was used.',
      'Backend offline: a GIF is still resized on this device, animation included, but each frame is reduced to 256 colours again, so colours can shift slightly and the file may be larger than the backend would make it. An animated WebP or PNG keeps only its first frame. The Details tab says when this has happened.',
      'The largest result is about 268 million pixels (for example 16,000 x 16,000).',
    ],
  },
  'circle-crop': {
    summary: 'Cut a circle out of an image and make everything outside it transparent. Use it for avatars and profile pictures.',
    steps: ['Add an image.', 'Lower Circle size to zoom in, then use the two position sliders to move the circle over the part you want.', 'Set Output size if the site asks for an exact size, for example 400 px.', 'Download the result.'],
    notes: ['The result is always square. A JPG is saved as PNG because JPG cannot store the transparent corners.', 'At 100% the circle is as wide as the shorter side of the image. On a square image at 100% the position sliders have no effect, because there is no room to move.', 'Many sites cut the circle themselves and only need a square upload. Use this mode when you need the circle in the file itself.'],
  },
  'rounded-corners': {
    summary: 'Round the four corners of an image, leaving them transparent or filling them with a colour. Use it for app icons, thumbnails and screenshots.',
    notes: ['With transparent corners a JPG is saved as PNG. Choose Colour for the corners to keep it a JPG.', 'The radius is a share of the shorter side, so 50% turns a square into a circle and a rectangle into a pill.'],
  },
  'image-rotate': {
    summary: 'Turn an image by a quarter turn, a half turn or any angle. Use it to fix a sideways photo or to level a slightly tilted one.',
    example: { input: '1000 x 1000 px image, Custom angle 45°', output: '1414 x 1414 px image with the picture turned and empty corners' },
    notes: [
      'JPG, quarter or half turn, "Lossless (orientation flag)": the file is not re-compressed. Only the EXIF orientation flag is rewritten (or added), so the picture data is byte-for-byte the same and all other metadata is kept. Browsers and photo programs apply the flag when they show the file; the few programs that ignore it show the picture unturned, and a thumbnail stored inside the file is not turned.',
      'JPG with "Rotate the pixels", and every WebP: the pixels are moved exactly for a quarter or half turn, but the file is then compressed again at the Quality setting, which loses a little quality. This is not lossless.',
      'PNG, and every other input (GIF, BMP, AVIF, SVG, TIFF, HEIC), is saved as PNG. A quarter or half turn is then exact: PNG is lossless.',
      'The Details tab of the result says which method was used and whether any quality was lost.',
      'A custom angle makes the canvas larger so nothing is cut off, and leaves empty triangles in the corners. Choose a fill colour for them, or leave them transparent (a JPG is then saved as PNG).',
      'A custom angle also redraws every pixel, which softens the picture very slightly.',
      'To level a photo and trim the empty corners in one step, use Straighten in the Photo Editor.',
    ],
  },
  'image-flip': {
    summary: 'Mirror an image left to right, top to bottom, or both. Use it to undo a mirrored selfie or scan.',
    notes: ['Both is the same as a 180° rotation.', 'Text in the picture will read backwards after a horizontal flip.'],
  },
  'image-transform': {
    summary: 'Stretch, slant, rotate and mirror an image in one step. Use it for effects such as a slanted banner, or to squash or widen a picture without keeping its proportions.',
    notes: ['The changes are applied in a fixed order: scale and mirror first, then skew, then rotation.', 'The canvas grows to fit the result. Empty areas are transparent (a JPG is then saved as PNG) or filled with the colour you choose.', 'This is a flat transform. It cannot correct perspective, such as a photo of a document taken at an angle.', 'The largest result is about 268 million pixels.'],
  },
  'image-border': {
    summary: 'Add a border around an image: a plain coloured band, a band with a thin inner line, or an instant-print style frame with a deeper strip at the bottom.',
    example: { input: '1000 x 800 px image, Instant print, Width 24 px', output: '1048 x 920 px image: 24 px on the top and sides, 96 px at the bottom' },
    notes: ['The border is added outside the picture, so the image gets larger and nothing is covered.', 'Instant print makes the bottom strip four times the width.', 'The inner line of Double line is only drawn when the width is 3 px or more.'],
  },
  'image-dimensions': {
    summary: 'Show the size of an image: width and height in pixels, aspect ratio, megapixels, file size and how large it would print. Use it to check whether a picture is big enough before printing or uploading.',
    example: { input: '1920 x 1080 px image, Print resolution 300 dpi', output: 'Aspect ratio 16:9, 2.07 MP, print size 6.40 x 3.60 in (16.3 x 9.1 cm)' },
    notes: ['A megapixel (MP) is one million pixels.', 'The print size is calculated from the pixel count and the resolution you enter. The resolution stored inside the file is not read.', 'Uncompressed size is the memory the picture needs once opened (4 bytes per pixel), which is why a small file can still be slow to edit.', 'For an SVG the size comes from the width and height the file declares, or from its viewBox. A file with neither is measured at 1024 px wide.'],
  },
  'image-metadata': {
    summary: 'Read the hidden information stored inside a photo: camera and lens, exposure settings, date taken, GPS location, caption and copyright. Use it to check what a photo reveals before you share it.',
    notes: [
      'EXIF is the block a camera or phone writes (settings, date, location). IPTC holds caption, credit and copyright fields used by publishers. XMP is a newer format that editing software uses for the same kinds of information.',
      'If the photo records where it was taken, a Location row with the coordinates appears at the top.',
      'This mode only reads. To remove the data, use Remove metadata on the Caption and Metadata screen.',
      'Screenshots, images saved from messaging apps and most downloaded pictures have little or no metadata, because it was never written or has already been removed.',
      'Long values are cut at 400 characters and binary blocks are shown as a byte count. Dates are shown in this device\'s time zone.',
    ],
  },
  'image-viewer': {
    summary: 'Open an image to inspect it. Look at the red, green or blue channel on its own, see which parts are transparent, and check how the image sits on a white, black, grey or magenta backdrop.',
    notes: [
      'A channel is shown as a grey picture: white where that colour is strong, black where it is absent.',
      'Transparency mask shows solid areas as white and see-through areas as black. Use it to find stray semi-transparent pixels left after removing a background.',
      'Luminance is the perceived brightness of each pixel, ignoring colour.',
      'With Full colour and no backdrop the original file is shown untouched. Any other setting shows a redrawn copy, and that copy is what Download saves.',
    ],
  },
};
// Every mode except Metadata opens its input through bitmapOf or resizeFile, which send a file the browser cannot
// decode (TIFF, HEIC), and for Resize an animation or AVIF, to the backend when it is running.
/** Modes that only read bytes on the device and never call the backend. */
export const DEVICE_ONLY_MODES = ['image-metadata'];
const withHelp = (modes: Mode[]): Mode[] => modes.map((m) => ({ ...m, help: HELP[m.id], usesBackendWhenAvailable: !DEVICE_ONLY_MODES.includes(m.id) }));

export default defineTool({
  id: 'image-transformer', name: 'Resize and Rotate', category: 'images', icon: 'Crop',
  description: 'Resize with presets, fit modes and a choice of filter; rotate, flip, round and frame an image; read its size and metadata. Crop has its own screen with a frame you drag on the picture.',
  keywords: ['resize', 'crop', 'rotate', 'flip', 'scale', 'exif'],
  help: TOOL_HELP,
  modes: withHelp([
    { id: 'image-resize', name: 'Resize', description: 'Change the pixel dimensions by size, percentage, longest side or a common preset, with a choice of fit mode and resampling filter. Runs on the device in a background worker and writes the result with MozJPEG, OxiPNG, libwebp, libavif or libjxl; animated GIF, WebP and PNG keep their animation (GIF on the device, the others through the backend).',
      keywords: ['scale', 'dimensions', 'shrink', 'enlarge', 'preset', 'instagram', 'lanczos', 'thumbnail'], inputs: fileInput,
      options: [
        { id: 'unit', label: 'Size by', kind: 'select', default: 'pixels', choices: [{ value: 'pixels', label: 'Pixels' }, { value: 'preset', label: 'Preset' }, { value: 'percent', label: 'Percent' }, { value: 'longest', label: 'Longest side' }] },
        { id: 'preset', label: 'Preset', kind: 'select', default: 'fhd', choices: PRESETS.map((p) => ({ value: p.id, label: p.label })), showIf: (o) => o.unit === 'preset' },
        { id: 'width', label: 'Width', kind: 'number', default: 800, min: 0, step: 1, unit: 'px', showIf: (o) => o.unit === 'pixels', help: '0 works the width out from the height.' },
        { id: 'height', label: 'Height', kind: 'number', default: 0, min: 0, step: 1, unit: 'px', showIf: (o) => o.unit === 'pixels', help: '0 works the height out from the width.' },
        { id: 'fit', label: 'When the shape differs', kind: 'select', default: 'contain', choices: FITS, showIf: (o) => o.unit === 'preset' || (o.unit === 'pixels' && o.width > 0 && o.height > 0),
          help: 'Fit inside gives a smaller side. Fill crops the overflow from the centre. Pad adds bars. Stretch distorts.' },
        { id: 'padFill', label: 'Padding', kind: 'select', default: 'color', choices: [{ value: 'color', label: 'Colour' }, { value: 'transparent', label: 'Transparent' }], showIf: (o) => o.fit === 'pad' && (o.unit === 'preset' || o.unit === 'pixels') },
        { id: 'padColor', label: 'Padding colour', kind: 'color', default: '#ffffff', showIf: (o) => o.fit === 'pad' && o.padFill !== 'transparent' && (o.unit === 'preset' || o.unit === 'pixels') },
        { id: 'percent', label: 'Scale', kind: 'number', default: 50, min: 1, unit: '%', showIf: (o) => o.unit === 'percent' },
        { id: 'longest', label: 'Longest side', kind: 'number', default: 1280, min: 1, step: 1, unit: 'px', showIf: (o) => o.unit === 'longest' },
        { id: 'filter', label: 'Resampling', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic (fast, smooth)' }, ...FILTERS],
          help: 'Automatic uses the graphics card and is right for most pictures. Lanczos keeps the most detail when shrinking photos. Nearest keeps pixel art, QR codes and screenshots of text crisp when enlarging by whole multiples.' },
        { id: 'noUp', label: 'Never enlarge', kind: 'toggle', default: false, help: 'An image already smaller than the target keeps its size.' },
        quality,
      ],
      run: async (ctx): Promise<Output> => {
        const f = oneFile(ctx), o = ctx.opt;
        const r = await resizeFile(f, { ...o, pad: o.padFill === 'transparent' ? 'transparent' : o.padColor }, ctx.signal, (p) => `-${p.outW}x${p.outH}`);
        return { kind: 'multi', parts: [{ title: 'Image', output: { kind: 'image', blob: r.blob, filename: r.filename } },
          { title: 'Details', output: { kind: 'kv', rows: [{ label: 'Size', value: `${r.width} x ${r.height} px` }, ...(r.note ? [{ label: 'Note', value: r.note }] : []), ...(r.encoder ? [{ label: 'Encoder', value: r.encoder }] : []), { label: 'Engine', value: r.engine }] } }] };
      } },
    { id: 'circle-crop', name: 'Circle crop', description: 'Cut a circle out of the image for avatars and profile pictures. The outside is transparent, so the result is a PNG or WebP.',
      keywords: ['avatar', 'profile picture', 'round'], inputs: fileInput,
      options: [
        { id: 'size', label: 'Circle size', kind: 'range', min: 10, max: 100, default: 100, unit: '%', help: 'Share of the shorter side.' },
        pct('px', 'Horizontal position'), pct('py', 'Vertical position'),
        { id: 'border', label: 'Ring width', kind: 'number', default: 0, min: 0, unit: 'px', help: 'A coloured outline drawn just inside the edge of the circle. 0 means no ring.' }, { id: 'ring', label: 'Ring colour', kind: 'color', default: '#ffffff', showIf: (o) => o.border > 0 },
        { id: 'out', label: 'Output size', kind: 'number', default: 0, min: 0, step: 1, unit: 'px', help: '0 keeps the cropped size.' },
        quality,
      ],
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt, bmp = await bitmapOf(f);
        const r = aspectCrop(bmp.width, bmp.height, 1, o.px / 100, o.py / 100, 100 / Math.max(10, o.size));
        const side = o.out > 0 ? Math.round(o.out) : r.w, ring = Math.min(side / 2, Math.max(0, Number(o.border) || 0) * (side / r.w));
        const { canvas, ctx: c } = makeCanvas(side, side);
        c.save(); c.beginPath(); c.arc(side / 2, side / 2, side / 2, 0, Math.PI * 2); c.clip();
        const srcC = makeCanvas(r.w, r.h); srcC.ctx.drawImage(bmp, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
        c.drawImage(side === r.w ? srcC.canvas : resizeHQ(srcC.canvas, side, side), 0, 0);
        c.restore();
        if (ring > 0) { c.strokeStyle = o.ring; c.lineWidth = ring; c.beginPath(); c.arc(side / 2, side / 2, side / 2 - ring / 2, 0, Math.PI * 2); c.stroke(); }
        return imageOut(canvas, f, o, '-circle', true);
      } },
    { id: 'rounded-corners', name: 'Rounded corners', description: 'Round the corners, leaving them transparent or filled with a colour.', inputs: fileInput,
      options: [
        { id: 'radius', label: 'Radius', kind: 'range', min: 0, max: 50, default: 12, unit: '%', help: 'Share of the shorter side. 50% makes a pill or circle.' },
        { id: 'fill', label: 'Corners', kind: 'select', default: 'transparent', choices: [{ value: 'transparent', label: 'Transparent' }, { value: 'color', label: 'Colour' }] },
        { id: 'bg', label: 'Corner colour', kind: 'color', default: '#ffffff', showIf: (o) => o.fill === 'color' }, quality,
      ],
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt, bmp = await bitmapOf(f);
        const { canvas, ctx: c } = makeCanvas(bmp.width, bmp.height);
        if (o.fill === 'color') { c.fillStyle = o.bg; c.fillRect(0, 0, canvas.width, canvas.height); }
        roundRectPath(c, 0, 0, bmp.width, bmp.height, (Math.min(bmp.width, bmp.height) * o.radius) / 100); c.clip();
        c.drawImage(bmp, 0, 0);
        return imageOut(canvas, f, o, '-rounded', o.fill !== 'color');
      } },
    { id: 'image-rotate', name: 'Rotate', description: 'Turn by a quarter or half turn, or by any angle. A JPG can take a quarter or half turn with no quality loss at all, by rewriting its orientation flag; other turns redraw the pixels.', inputs: fileInput,
      options: [
        { id: 'turn', label: 'Rotation', kind: 'select', default: '90', choices: [{ value: '90', label: '90° clockwise' }, { value: '180', label: '180°' }, { value: '270', label: '90° anticlockwise' }, { value: 'custom', label: 'Custom angle' }] },
        { id: 'method', label: 'JPG method', kind: 'select', default: 'lossless', showIf: (o) => o.turn !== 'custom',
          choices: [{ value: 'lossless', label: 'Lossless (orientation flag)' }, { value: 'pixels', label: 'Rotate the pixels (re-compressed)' }],
          help: 'Only for JPG input. Lossless rewrites the orientation flag in the file and leaves the compressed picture untouched; every current browser and photo program applies the flag. Rotate the pixels redraws the picture and saves it again at the Quality setting, for software that ignores the flag. Other formats always have their pixels rotated.' },
        { id: 'angle', label: 'Angle', kind: 'range', min: -180, max: 180, default: 15, step: 0.5, unit: '°', showIf: (o) => o.turn === 'custom' },
        ...fill.map((s) => ({ ...s, showIf: (o: any) => o.turn === 'custom' && (!s.showIf || s.showIf(o)) })), quality,
      ],
      run: async (ctx): Promise<Output> => {
        const f = oneFile(ctx), o = ctx.opt, custom = o.turn === 'custom', deg = custom ? Number(o.angle) || 0 : Number(o.turn);
        const done = (image: Output, rows: KvRow[]): Output => ({ kind: 'multi', parts: [{ title: 'Image', output: image }, { title: 'Details', output: { kind: 'kv', rows } }] });
        let fallback = '';
        if (!custom && o.method !== 'pixels') {
          const bytes = new Uint8Array(await f.arrayBuffer());
          if (isJpeg(bytes)) {
            try {
              const r = rotateJpegLossless(bytes, deg);
              return done({ kind: 'image', blob: new Blob([r.bytes as BlobPart], { type: 'image/jpeg' }), filename: rename(f.name, `-rotated-${deg}`) }, [
                { label: 'Method', value: 'Lossless (orientation flag)', hint: `EXIF Orientation ${r.how === 'added' ? 'added' : `changed from ${r.from} to`} ${r.to}. The compressed picture is byte-for-byte unchanged.` },
                { label: 'Quality loss', value: 'None' },
                { label: 'Note', value: 'The stored pixels are not turned', hint: 'Software that ignores the orientation flag shows the picture as before. Choose "Rotate the pixels" for that case.' },
              ]);
            } catch (e) { fallback = `${(e as Error).message} The pixels were rotated instead.`; }
          }
        }
        const bmp = await bitmapOf(f);
        const size = rotatedSize(bmp.width, bmp.height, deg);
        const { canvas, ctx: c } = makeCanvas(size.w, size.h);
        const filled = custom && o.fill === 'color';
        if (filled) { c.fillStyle = o.bg; c.fillRect(0, 0, size.w, size.h); }
        c.translate(size.w / 2, size.h / 2); c.rotate((deg * Math.PI) / 180);
        c.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
        const alpha = custom && !filled && deg % 90 !== 0, ext = outExt(f, alpha), exact = deg % 90 === 0;
        const rows: KvRow[] = [{ label: 'Method', value: 'Pixels rotated', hint: exact ? 'A quarter or half turn moves the pixels without changing them.' : 'A custom angle redraws every pixel, which softens the picture very slightly.' },
          rotateLoss(ext, exact, Math.round(Number(o.quality) || 92))];
        if (fallback) rows.push({ label: 'Note', value: fallback });
        return done(await imageOut(canvas, f, o, `-rotated${custom ? '' : `-${deg}`}`, alpha), rows);
      } },
    { id: 'image-flip', name: 'Flip', description: 'Mirror the image left to right, top to bottom, or both.', keywords: ['mirror'], inputs: fileInput,
      options: [{ id: 'dir', label: 'Direction', kind: 'select', default: 'h', choices: [{ value: 'h', label: 'Horizontal' }, { value: 'v', label: 'Vertical' }, { value: 'both', label: 'Both' }] }, quality],
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt, bmp = await bitmapOf(f), h = o.dir !== 'v', v = o.dir !== 'h';
        const { canvas, ctx: c } = makeCanvas(bmp.width, bmp.height);
        c.translate(h ? bmp.width : 0, v ? bmp.height : 0); c.scale(h ? -1 : 1, v ? -1 : 1);
        c.drawImage(bmp, 0, 0);
        return imageOut(canvas, f, o, '-flipped');
      } },
    { id: 'image-transform', name: 'Free transform', description: 'Scale, skew, rotate and mirror in one step. The canvas grows to fit the result.', keywords: ['skew', 'shear', 'scale', 'affine'], inputs: fileInput,
      options: [
        { id: 'scaleX', label: 'Width scale', kind: 'range', min: 10, max: 300, default: 100, unit: '%' }, { id: 'scaleY', label: 'Height scale', kind: 'range', min: 10, max: 300, default: 100, unit: '%' },
        { id: 'skewX', label: 'Skew horizontally', kind: 'range', min: -60, max: 60, default: 12, unit: '°', help: 'Slants the image sideways, turning the rectangle into a parallelogram.' }, { id: 'skewY', label: 'Skew vertically', kind: 'range', min: -60, max: 60, default: 0, unit: '°' },
        { id: 'rotate', label: 'Rotate', kind: 'range', min: -180, max: 180, default: 0, unit: '°' },
        { id: 'flipH', label: 'Mirror left to right', kind: 'toggle' }, { id: 'flipV', label: 'Mirror top to bottom', kind: 'toggle' },
        ...fill, quality,
      ],
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt, bmp = await bitmapOf(f);
        const m = matrixOf({ rotate: o.rotate, skewX: o.skewX, skewY: o.skewY, scaleX: (o.scaleX / 100) * (o.flipH ? -1 : 1), scaleY: (o.scaleY / 100) * (o.flipV ? -1 : 1) });
        const plain = !o.skewX && !o.skewY && o.rotate % 90 === 0;
        return imageOut(drawAffine(bmp, m, o.fill === 'color' ? o.bg : undefined), f, o, '-transformed', o.fill !== 'color' && !plain);
      } },
    { id: 'image-border', name: 'Border', description: 'Add a coloured border, a double line or a print-style frame around the image.', keywords: ['frame', 'padding', 'polaroid'], inputs: fileInput,
      options: [
        { id: 'style', label: 'Style', kind: 'select', default: 'solid', choices: [{ value: 'solid', label: 'Solid' }, { value: 'double', label: 'Double line' }, { value: 'print', label: 'Instant print' }] },
        { id: 'width', label: 'Width', kind: 'number', default: 24, min: 0, step: 1, unit: 'px' },
        { id: 'color', label: 'Colour', kind: 'color', default: '#ffffff' },
        { id: 'line', label: 'Inner line colour', kind: 'color', default: '#111111', showIf: (o) => o.style === 'double' },
        { id: 'radius', label: 'Outer corner radius', kind: 'number', default: 0, min: 0, unit: 'px', help: 'Rounds the outside corners of the border. The corners become transparent, so a JPG is saved as PNG.' }, quality,
      ],
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt, bmp = await bitmapOf(f), b = Math.max(0, Math.round(Number(o.width) || 0));
        const bottom = o.style === 'print' ? b * 4 : b, W = bmp.width + b * 2, H = bmp.height + b + bottom, radius = Math.max(0, Number(o.radius) || 0);
        const { canvas, ctx: c } = makeCanvas(W, H);
        if (radius > 0) { roundRectPath(c, 0, 0, W, H, radius); c.clip(); }
        c.fillStyle = o.color; c.fillRect(0, 0, W, H);
        c.drawImage(bmp, b, b);
        if (o.style === 'double' && b >= 3) { const lw = Math.max(1, Math.round(b / 6)); c.strokeStyle = o.line; c.lineWidth = lw; c.strokeRect(b / 2, b / 2, W - b, H - b); }
        return imageOut(canvas, f, o, '-border', radius > 0);
      } },
    { id: 'image-dimensions', name: 'Dimensions', description: 'Width, height, aspect ratio, megapixels and print size of an image.', keywords: ['size', 'resolution', 'aspect ratio', 'megapixels'], inputs: fileInput,
      options: [{ id: 'dpi', label: 'Print resolution', kind: 'number', default: 300, min: 1, unit: 'dpi', help: 'Dots per inch: how many pixels are printed along each inch of paper. 300 is the usual standard for photos and documents; 150 is enough for posters viewed from a distance.' }],
      run: async (ctx) => {
        const f = oneFile(ctx), bmp = await bitmapOf(f), w = bmp.width, h = bmp.height, dpi = Math.max(1, Number(ctx.opt.dpi) || 300);
        const inch = (v: number) => (v / dpi).toFixed(2), cm = (v: number) => ((v / dpi) * 2.54).toFixed(1);
        return { kind: 'kv', hero: true, rows: [
          { label: 'Dimensions', value: `${w} x ${h} px`, hint: w === h ? 'Square' : w > h ? 'Landscape' : 'Portrait' },
          { label: 'Width', value: `${w} px` }, { label: 'Height', value: `${h} px` },
          { label: 'Aspect ratio', value: ratioLabel(w, h), hint: `${(w / h).toFixed(3)} : 1` },
          { label: 'Megapixels', value: `${((w * h) / 1e6).toFixed(2)} MP`, hint: `${(w * h).toLocaleString('en-US')} pixels` },
          { label: `Print size at ${dpi} dpi`, value: `${inch(w)} x ${inch(h)} in`, hint: `${cm(w)} x ${cm(h)} cm` },
          { label: 'File size', value: formatBytes(f.size), hint: `${f.size.toLocaleString('en-US')} bytes` },
          { label: 'File type', value: f.type || 'Unknown' },
          { label: 'Uncompressed size', value: formatBytes(w * h * 4), hint: '4 bytes per pixel in memory' },
        ] };
      } },
    { id: 'image-metadata', name: 'Metadata', description: 'Read EXIF, GPS, IPTC and XMP data stored in a photo. Nothing leaves the device.', keywords: ['exif', 'gps', 'camera', 'iptc', 'xmp'], inputs: fileInput,
      run: async (ctx) => {
        const f = oneFile(ctx), meta = await readMeta(f), rows = metaRows(meta);
        const head: KvRow[] = [{ label: 'File', value: f.name, hint: `${formatBytes(f.size)}, ${f.type || 'unknown type'}` }];
        if (meta && typeof meta.latitude === 'number' && typeof meta.longitude === 'number') head.push({ label: 'Location', value: `${meta.latitude.toFixed(6)}, ${meta.longitude.toFixed(6)}`, hint: 'This photo records where it was taken.' });
        if (!rows.length) head.push({ label: 'Metadata', value: 'None found', hint: 'This file carries no EXIF, IPTC or XMP data.' });
        return { kind: 'kv', rows: [...head, ...rows] };
      } },
    { id: 'image-viewer', name: 'Viewer', description: 'Open an image to inspect it: view single colour channels or the transparency mask, and check it against different backgrounds.',
      keywords: ['preview', 'open', 'inspect', 'channels', 'alpha'], inputs: fileInput,
      options: [
        { id: 'channel', label: 'Show', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'Full colour' }, { value: 'r', label: 'Red channel' }, { value: 'g', label: 'Green channel' }, { value: 'b', label: 'Blue channel' }, { value: 'a', label: 'Transparency mask' }, { value: 'y', label: 'Luminance' }] },
        { id: 'backdrop', label: 'Backdrop', kind: 'select', default: 'none', help: 'A colour placed behind the image so you can check how its transparent areas and edges look against it.', choices: [{ value: 'none', label: 'None (checkerboard)' }, { value: '#ffffff', label: 'White' }, { value: '#000000', label: 'Black' }, { value: '#808080', label: 'Mid grey' }, { value: '#ff00ff', label: 'Magenta' }] },
      ],
      run: async (ctx): Promise<Output> => {
        const f = oneFile(ctx), o = ctx.opt, bmp = await bitmapOf(f);
        let image: Output;
        if (o.channel === 'all' && o.backdrop === 'none') image = { kind: 'image', blob: f, filename: f.name };
        else {
          const { canvas, ctx: c } = makeCanvas(bmp.width, bmp.height);
          c.drawImage(bmp, 0, 0);
          const ch = o.channel as string;
          if (ch !== 'all') editCanvas(canvas, (d) => {
            for (let i = 0; i < d.length; i += 4) {
              const v = ch === 'r' ? d[i] : ch === 'g' ? d[i + 1] : ch === 'b' ? d[i + 2] : ch === 'a' ? d[i + 3] : 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
              d[i] = d[i + 1] = d[i + 2] = v; if (ch === 'a') d[i + 3] = 255;
            }
          });
          let out = canvas;
          if (o.backdrop !== 'none') { const b = makeCanvas(bmp.width, bmp.height); b.ctx.fillStyle = o.backdrop; b.ctx.fillRect(0, 0, bmp.width, bmp.height); b.ctx.drawImage(canvas, 0, 0); out = b.canvas; }
          image = await imageOut(out, f, { quality: 95 }, '-view', true);
        }
        return { kind: 'multi', parts: [
          { title: 'Image', output: image },
          { title: 'Details', output: { kind: 'kv', rows: [
            { label: 'Name', value: f.name }, { label: 'Dimensions', value: `${bmp.width} x ${bmp.height} px`, hint: ratioLabel(bmp.width, bmp.height) },
            { label: 'File size', value: formatBytes(f.size) }, { label: 'File type', value: f.type || 'Unknown' },
            { label: 'Last modified', value: new Date(f.lastModified).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) },
          ] } },
        ] };
      } },
  ]),
});
