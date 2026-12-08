import { defineTool, type HelpDoc, type KvRow, type Mode, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { makeCanvas } from '~/tools/_shared/image';
import { formatBytes } from '~/lib/util';
import { serverEncode } from './_backend';
import { bitmapOf, IMAGE_ACCEPT, isHeic, isSvg, isTiff, rasterSvg } from './_canvas';
import { isAnimated } from './_codecs';
import { colourPlan, processFile } from './_compress';
import { encodeAs, encodeWith, ICO_SIZES, svgIcoBlob, TARGETS } from './_encode';
import { blobOf } from './_jobs';
import type { EncodeSpec } from './_pipeline';
import { CANVAS_ENCODER, ENCODER_NOTES, WASM_TARGETS } from './_targets';
import { extractFrames } from './gif';

const lossy = (t: string) => !!TARGETS[t]?.lossy;
/** Targets that can hold an animation. */
export const ANIMATED_TARGETS = ['gif', 'webp', 'png', 'avif'];
const ENGINES = 'PNG, JPG, WebP, AVIF, JPEG XL, GIF, BMP, ICO and uncompressed TIFF are written on the device, the first five by the Squoosh encoders (OxiPNG, MozJPEG, libwebp, libavif, libjxl). Compressed TIFF, animations and HEIC or TIFF input use the backend (Pillow).';
const LOSSLESS = ['webp', 'avif', 'jxl'];
/** Targets this app can store a colour profile in. */
const PROFILE_TARGETS = ['jpg', 'png', 'webp'];

function options(fixed?: string, svg = false): OptionSpec[] {
  const target = (o: Record<string, any>) => fixed ?? o.target;
  const out: OptionSpec[] = [];
  if (!fixed) out.push({ id: 'target', label: 'Convert to', kind: 'select', default: 'png', choices: Object.entries(TARGETS).map(([value, t]) => ({ value, label: t.label })) });
  if (!fixed || lossy(fixed)) out.push({ id: 'quality', label: 'Quality', kind: 'range', min: 1, max: 100, default: 90, unit: '%', showIf: (o) => lossy(target(o)) && !(o.lossless && LOSSLESS.includes(target(o))), help: 'For JPG, WebP, AVIF and JPEG XL. Lower values give a smaller file with more visible loss of detail. 80 to 90 suits most photos; AVIF and JPEG XL look good from about 60.' });
  if (!fixed || LOSSLESS.includes(fixed)) out.push({ id: 'lossless', label: 'Lossless', kind: 'toggle', default: false, showIf: (o) => LOSSLESS.includes(target(o)), help: 'Stores every pixel exactly, as PNG does, instead of discarding detail. The file is larger than a lossy one but usually smaller than a PNG. Quality is not used.' });
  if (!fixed || LOSSLESS.includes(fixed)) out.push({ id: 'effort', label: 'Encoder effort', kind: 'select', default: 'balanced', showIf: (o) => LOSSLESS.includes(target(o)),
    choices: [{ value: 'fast', label: 'Fast' }, { value: 'balanced', label: 'Balanced' }, { value: 'small', label: 'Smallest file (slow)' }], help: 'How long the encoder searches for a smaller file. The picture quality is the same; only the time and the size change. Smallest can take a minute or more for a large AVIF.' });
  if (!fixed || fixed === 'jpg') out.push(
    { id: 'progressive', label: 'Progressive JPG', kind: 'toggle', default: true, showIf: (o) => target(o) === 'jpg', help: 'The picture appears blurred at once and sharpens as it loads, and the file is usually a little smaller. Turn it off only for old devices that cannot read progressive files.' },
    { id: 'chroma', label: 'Colour detail', kind: 'select', default: 'auto', showIf: (o) => target(o) === 'jpg', choices: [{ value: 'auto', label: 'Automatic' }, { value: '420', label: 'Half resolution (4:2:0, smaller)' }, { value: '444', label: 'Full resolution (4:4:4)' }],
      help: 'JPG can store colour at half the resolution of brightness (called chroma subsampling), which the eye rarely notices in photos. Choose full resolution for red text, thin coloured lines and screenshots, where half resolution smears edges.' },
    { id: 'trellis', label: 'Extra size search', kind: 'toggle', default: false, showIf: (o) => target(o) === 'jpg', help: 'Turns on MozJPEG\'s multipass trellis search. Encoding takes longer and the file is typically 1 to 3% smaller at the same quality.' });
  if (!fixed || fixed === 'png') out.push({ id: 'pngLevel', label: 'PNG packing effort', kind: 'range', min: 1, max: 6, default: 2, showIf: (o) => target(o) === 'png', help: 'How hard OxiPNG tries to pack the pixels. The picture is identical at every level. 2 is quick; 4 and above are slow on large images and gain a few percent more.' });
  if (!fixed || PROFILE_TARGETS.includes(fixed)) out.push({ id: 'colour', label: 'Colour profile', kind: 'select', default: 'keep', showIf: (o) => PROFILE_TARGETS.includes(target(o)), choices: [{ value: 'keep', label: 'Keep the embedded profile' }, { value: 'srgb', label: 'Convert to sRGB' }],
    help: 'Only matters for a file with an embedded colour profile other than sRGB, for example a Display P3 photo from a phone or an Adobe RGB photo from a camera. Keep leaves the colour values alone and stores the profile in the result (JPG, PNG and WebP only). Convert to sRGB changes the colours to the standard every screen and program assumes, which is the safe choice for the web.' });
  if (!fixed || !TARGETS[fixed].alpha) out.push({ id: 'bg', label: 'Background for transparent areas', kind: 'color', default: '#ffffff', showIf: (o) => !TARGETS[target(o)]?.alpha, help: 'This format has no transparency, so see-through pixels are filled with this colour.' });
  if (!fixed || fixed === 'ico') for (const s of ICO_SIZES) out.push({ id: `s${s}`, label: `${s} x ${s} px`, kind: 'toggle', default: [16, 32, 48, 256].includes(s), showIf: (o) => target(o) === 'ico' });
  if (!fixed || ANIMATED_TARGETS.includes(fixed)) out.push({ id: 'animation', label: 'Animated input', kind: 'select', default: 'keep', showIf: (o) => ANIMATED_TARGETS.includes(target(o)),
    choices: [{ value: 'keep', label: 'Keep every frame' }, { value: 'first', label: 'First frame only' }], help: 'An animated GIF, WebP or PNG stays animated in GIF, WebP, PNG (APNG) and AVIF. This needs the backend.' });
  if (svg) out.push({ id: 'svgWidth', label: 'Width for SVG input', kind: 'number', default: 0, min: 0, step: 1, unit: 'px', showIf: (o) => target(o) !== 'ico', help: 'SVG is vector, so it can be drawn at any size. 0 uses the size the file declares. Not used for ICO, where the SVG is drawn at each icon size.' });
  return out;
}

const details = (f: File, blob: Blob, rows: KvRow[]): Output => ({ kind: 'kv', rows: [
  { label: 'Size', value: `${formatBytes(f.size)} to ${formatBytes(blob.size)}`, hint: f.size ? `${blob.size <= f.size ? '' : '+'}${Math.round((blob.size / f.size - 1) * 100)}%` : undefined }, ...rows] });

const NO_DEVICE = (label: string, why: string) => `This device could not write ${label} (${why}), and the backend, which also can, is not running. Start the Devvy backend, or choose WebP for a small file made on this device.`;

/** Encoder settings from a mode's options. */
export function specOf(target: string, o: Record<string, any>): EncodeSpec {
  return { target, quality: Math.min(100, Math.max(1, Number(o.quality) || 90)), bg: o.bg, progressive: o.progressive !== false, chroma: o.chroma || 'auto', trellis: !!o.trellis,
    webpMode: o.lossless ? 'lossless' : 'lossy', lossless: !!o.lossless, effort: o.effort || 'balanced', pngLevel: Number(o.pngLevel) || 2 };
}

export async function convertFile(ctx: Pick<RunContext, 'opt' | 'signal'>, f: File, target: string): Promise<{ blob: Blob; rows: KvRow[] }> {
  const o = ctx.opt, t = TARGETS[target] ?? TARGETS.png;
  const icoSizes = ICO_SIZES.filter((s) => o[`s${s}`]);
  if (target === 'ico' && !icoSizes.length) throw new Error('Turn on at least one icon size.');
  const quality = Math.min(100, Math.max(1, Number(o.quality) || 90));
  const animated = !isSvg(f) && isAnimated(new Uint8Array(await f.arrayBuffer()));
  const keep = animated && o.animation !== 'first' && ANIMATED_TARGETS.includes(target) && target !== 'jxl';
  const rows: KvRow[] = [];
  const viaBackend = (file: File) => serverEncode(file, { format: target, quality, lossless: !!o.lossless, bg: o.bg, ico_sizes: icoSizes.join(','), animation: keep ? 'keep' : 'first', strip: false, effort: 4 }, ctx.signal);
  // The backend keeps animations, writes compressed TIFF, and converts HEIC and TIFF with their metadata. It has no JPEG XL.
  if (!isSvg(f) && target !== 'jxl' && (keep || target === 'tiff' || isHeic(f) || isTiff(f))) {
    const r = await viaBackend(f);
    if (r) {
      rows.push({ label: 'Dimensions', value: `${r.info.width} x ${r.info.height} px` });
      if (animated) rows.push({ label: 'Frames', value: r.info.animated ? `${r.info.frames} (animation kept)` : `1 of ${r.info.source_frames}`, hint: r.info.animated ? undefined : `${t.label} holds a single picture, so the first frame was used.` });
      rows.push({ label: 'Engine', value: 'Backend (Pillow)', hint: target === 'tiff' ? 'LZW compressed.' : r.info.optimiser ? `Then ${r.info.optimiser}.` : undefined });
      return { blob: r.blob, rows };
    }
    if (keep) rows.push({ label: 'Note', value: 'Only the first frame was converted', hint: 'Keeping an animation needs the backend, which is not running.' });
    if (target === 'tiff') rows.push({ label: 'Note', value: 'Uncompressed TIFF', hint: 'With the backend running the file is LZW compressed and much smaller.' });
  }
  if (isSvg(f) && target === 'ico') {
    // A vector file is drawn fresh at each icon size; scaling one drawing would blur the large sizes or smear the small ones.
    const blob = await svgIcoBlob(f, icoSizes);
    rows.push({ label: 'Sizes', value: icoSizes.map((s) => `${s} x ${s}`).join(', '), hint: 'The SVG was drawn separately at each size.' }, { label: 'Engine', value: 'On this device' });
    return { blob, rows };
  }
  const spec = specOf(target, o);
  const encoderRow = (encoder: string): KvRow => ({ label: 'Encoder', value: encoder, hint: encoder === CANVAS_ENCODER ? 'The bundled encoder could not be loaded, so the browser\'s own was used. The file is larger than it would otherwise be.' : undefined });
  if (isSvg(f)) {
    const canvas = await rasterSvg(f, Number(o.svgWidth) || 0);
    rows.push({ label: 'Dimensions', value: `${canvas.width} x ${canvas.height} px`, hint: 'The SVG was drawn at this size on this device, then encoded.' });
    try {
      const r = await encodeWith(canvas, target, { quality: quality / 100, bg: o.bg, icoSizes, spec, signal: ctx.signal });
      rows.push(encoderRow(r.encoder), { label: 'Engine', value: 'On this device' });
      return { blob: r.blob, rows };
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || target !== 'avif') throw e;
      // No encoder reads SVG directly, so the drawing (a PNG, not the SVG) is what goes to the backend.
      const png = new File([await encodeAs(canvas, 'png', { spec: { fast: true } })], rename(f.name, '', 'png'), { type: 'image/png' });
      const r = await viaBackend(png);
      if (!r) throw new Error(NO_DEVICE(t.label, (e as Error).message));
      rows.push({ label: 'Engine', value: 'Drawn on this device, encoded by the backend (Pillow)', hint: 'The drawing was uploaded as a PNG.' });
      return { blob: r.blob, rows };
    }
  }
  if (WASM_TARGETS.includes(target)) {
    // Decoded, colour-managed and encoded in a worker by the bundled codecs.
    const colour = await colourPlan(f, target, o.colour === 'srgb' ? 'srgb' : 'keep');
    try {
      const r = await processFile(f, { convert: colour.convert, out: { ...spec, icc: colour.icc } }, { signal: ctx.signal });
      rows.unshift({ label: 'Dimensions', value: `${r.width} x ${r.height} px` });
      if (animated && !keep) rows.push({ label: 'Frames', value: 'First frame only' });
      rows.push(encoderRow(r.encoder));
      if (colour.profile) rows.push({ label: 'Colour profile', value: colour.profile, hint: 'Kept: the colour values were left alone and the profile is stored in the result.' });
      else if (colour.note) rows.push({ label: 'Colour profile', value: 'Converted to sRGB', hint: colour.note });
      rows.push({ label: 'Engine', value: 'On this device' });
      return { blob: blobOf(r), rows };
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || target !== 'avif') throw e;
      const r = await viaBackend(f);
      if (!r) throw new Error(NO_DEVICE(t.label, (e as Error).message));
      rows.push({ label: 'Dimensions', value: `${r.info.width} x ${r.info.height} px` }, { label: 'Engine', value: 'Backend (Pillow)', hint: 'The encoder on this device could not be used.' });
      return { blob: r.blob, rows };
    }
  }
  const bmp = await bitmapOf(f), c = makeCanvas(bmp.width, bmp.height);
  c.ctx.drawImage(bmp, 0, 0);
  const r = await encodeWith(c.canvas, target, { quality: quality / 100, bg: o.bg, icoSizes, signal: ctx.signal });
  rows.unshift({ label: 'Dimensions', value: `${c.canvas.width} x ${c.canvas.height} px` });
  if (animated && !keep) rows.push({ label: 'Frames', value: 'First frame only' });
  rows.push(encoderRow(r.encoder), { label: 'Engine', value: 'On this device' });
  return { blob: r.blob, rows };
}

// iPhone photos: Image Converter takes them, so the JPG modes do too (convertFile sends HEIC to the backend).
export const HEIC_ACCEPT = 'image/heic,image/heif,.heic,.heif,.hif';

function convert(id: string, name: string, description: string, accept: string, fixed?: string, keywords?: string[]): Mode {
  return {
    id, name, description, keywords,
    inputs: [{ id: 'file', kind: 'file', accept, label: 'Image' }],
    options: options(fixed, !fixed),
    run: async (ctx) => {
      const f = oneFile(ctx), target = fixed ?? String(ctx.opt.target), t = TARGETS[target] ?? TARGETS.png;
      const r = await convertFile(ctx, f, target);
      return { kind: 'multi', parts: [
        { title: 'Image', output: { kind: 'image', blob: r.blob, filename: rename(f.name, '', t.ext) } },
        { title: 'Details', output: details(f, r.blob, r.rows) },
      ] };
    },
  };
}

const gifToPng: Mode = {
  id: 'gif-to-png', name: 'GIF to PNG', keywords: ['apng', 'frames'],
  description: 'Every frame of a GIF as PNG files, drawn as it appears on screen, or just the first frame, or one animated PNG that keeps the motion.',
  inputs: [{ id: 'file', kind: 'file', accept: 'image/gif,.gif', label: 'GIF' }],
  options: [{ id: 'frames', label: 'Save', kind: 'select', default: 'all', help: 'An animated PNG (APNG) is one PNG file that holds every frame and plays like a GIF. It needs the backend.', choices: [{ value: 'all', label: 'Every frame as a PNG file' }, { value: 'first', label: 'First frame only' }, { value: 'apng', label: 'One animated PNG (backend)' }] }],
  run: async (ctx): Promise<Output> => {
    const f = oneFile(ctx), how = String(ctx.opt.frames);
    if (how === 'apng') {
      const r = await serverEncode(f, { format: 'png', animation: 'keep' }, ctx.signal);
      if (!r) throw new Error('An animated PNG is written by the backend, which is not running. Choose "Every frame as a PNG file" to work on this device.');
      return { kind: 'multi', parts: [{ title: 'Animated PNG', output: { kind: 'image', blob: r.blob, filename: rename(f.name, '', 'png') } },
        { title: 'Details', output: details(f, r.blob, [{ label: 'Frames', value: String(r.info.frames ?? 1) }, { label: 'Dimensions', value: `${r.info.width} x ${r.info.height} px` }, { label: 'Engine', value: 'Backend (Pillow)' }]) }] };
    }
    const x = await extractFrames(f, 'transparent', ctx.signal, how === 'first' ? 1 : 0);
    if (how === 'first' || x.files.length === 1) return { kind: 'image', blob: x.files[0].blob, filename: rename(f.name, '', 'png') };
    return { kind: 'files', files: x.files };
  },
};

const first = 'Animated files stay animated when the target can hold an animation; otherwise the first frame is used.';

const TOOL_HELP: HelpDoc = {
  notes: [
    'Converting never improves a picture. Saving a JPG as PNG keeps the JPG\'s existing compression marks and makes a larger file; it only stops further loss.',
    'The Details tab of every result shows the size change, the encoder that wrote the file, and whether that was this device or the backend.',
    ...ENCODER_NOTES,
    'If one of these encoders cannot be loaded, the browser\'s own encoder writes the file instead and the Details tab says so; that file is larger. JPEG XL has no such fallback. AVIF falls back to the backend when it is running.',
  ],
};

const COLOUR_NOTE = 'Colour profile: a file with an embedded profile other than sRGB (Display P3 from a phone, Adobe RGB from a camera) is kept as it is by default: the colour values are left alone and the profile is stored in the JPG, PNG or WebP result. Choose Convert to sRGB for the web or for programs that ignore profiles. Limits: the conversion is the browser\'s, at 8 bits per channel, and colours outside sRGB are clipped; AVIF, JPEG XL, GIF, BMP, ICO and TIFF results written on this device are always converted, because this app cannot store a profile in them; CMYK files are always converted; and a browser that cannot open a picture without converting its colours converts too. The Details tab says what happened.';
const ENGINE_NOTES = [
  'On this device: PNG, JPG, WebP, AVIF, JPEG XL, GIF, BMP, ICO and uncompressed TIFF are written here, in a background worker, and the file is not uploaded. JPG is written by MozJPEG, PNG by OxiPNG, WebP by libwebp, AVIF by libavif and JPEG XL by libjxl. GIF is limited to 256 colours with on-or-off transparency, and BMP is 24-bit with no transparency.',
  'On the backend: keeping an animation, compressed TIFF, and HEIC or TIFF input. The file is sent to your Devvy backend and the result comes back, which takes longer than the on-device path, mostly for large files. The backend also keeps the metadata of the original, while files written on this device carry none apart from a kept colour profile. The backend cannot write JPEG XL, so that is always done here.',
  'TIFF output differs by engine: the backend writes a lossless LZW-compressed file, this device writes an uncompressed one that is several times larger. The pixels are identical.',
  'Backend offline: HEIC or TIFF input stops with a message asking you to start the backend. An animation is reduced to its first frame and a TIFF is written uncompressed; in both cases the Details tab carries a note saying so.',
];
const DEVICE_ONLY = 'A file the browser can open is converted on this device and is not uploaded. Only a file it cannot open (for example a TIFF or HEIC given to this mode by mistake) is sent to the Devvy backend to be decoded, when the backend is running.';
const MOZ = 'Encoder: the JPG is written on this device by MozJPEG, the encoder Squoosh uses. It is smaller than a browser or camera JPG at the same quality. Progressive JPG, Colour detail and Extra size search are its settings; the defaults suit photos.';
const OXI = 'Encoder: the PNG is written on this device by OxiPNG, a lossless optimiser. It tries different ways to pack the same pixels and keeps the smallest, so the picture is exact. PNG packing effort trades time for a few percent.';
const WEBP = 'Encoder: the WebP is written on this device by libwebp, Google\'s own encoder. Encoder effort changes how long it searches for a smaller file, not how the picture looks.';
const HELP: Record<string, HelpDoc> = {
  'image-convert': {
    summary: 'Change an image from one file format to another. It opens PNG, JPG, WebP, AVIF, JPEG XL, GIF, BMP, SVG, TIFF and HEIC (the format iPhones use) and saves PNG, JPG, WebP, AVIF, JPEG XL, GIF, TIFF, BMP or ICO. Use it when a site or program will not accept the format you have.',
    steps: ['Add an image.', 'Choose the format under Convert to.', 'For JPG, WebP, AVIF or JPEG XL set the quality, or turn on Lossless for WebP, AVIF and JPEG XL. For JPG or BMP choose the colour that replaces transparent areas.', 'Download the result from the Image tab. The Details tab names the encoder that wrote it.'],
    notes: [
      'Which to choose: JPG for photos that must open everywhere; PNG for screenshots, logos and anything with transparency; WebP for small files on the web; AVIF for the smallest files where it is supported; JPEG XL for archives and for programs you know can read it.',
      ...ENGINE_NOTES,
      'JPEG XL (.jxl) input is opened by the decoder built into this app, because most browsers cannot open it. An animated JPEG XL gives its first frame.',
      'AVIF is slow to write: a large photo takes several seconds, and a minute or more with Encoder effort set to Smallest file.',
      COLOUR_NOTE,
      'An animated GIF, WebP or PNG stays animated when the target is GIF, WebP, PNG or AVIF and Animated input is set to Keep every frame. Other targets hold one picture and get the first frame.',
      'SVG is always drawn on this device, at the size the file declares unless you set Width for SVG input, and then encoded here. Only if the AVIF encoder cannot be loaded is the drawing (a PNG, not the SVG file) sent to the backend to be encoded. For ICO the SVG is drawn separately at each icon size.',
      'For ICO, see the Image to ICO mode for what the size switches mean.',
    ],
  },
  'png-to-jpg': {
    summary: 'Save a PNG as a JPG, which is much smaller for photos and accepted almost everywhere. Use it when an upload form rejects PNG or the file is too large.',
    notes: ['JPG has no transparency. See-through areas are filled with the background colour you choose, white by default.', 'JPG is lossy: fine detail is simplified to save space. Sharp text and flat colour in screenshots show faint smudges at lower quality; 90 or more keeps them clean, and so does setting Colour detail to Full resolution.', MOZ, 'An animated PNG gives its first frame.', COLOUR_NOTE, DEVICE_ONLY],
  },
  'jpg-to-png': {
    summary: 'Save a JPG as a PNG. PNG is lossless, so the picture will not degrade further when edited and saved again. Use it before repeated editing, or when a program requires PNG.',
    notes: ['The PNG is usually several times larger than the JPG and looks the same: compression marks already in the JPG are kept.', OXI, 'The result has no transparent areas. To make a background transparent use Remove Background or Colour Key and Signature.', COLOUR_NOTE, DEVICE_ONLY],
  },
  'png-to-webp': {
    summary: 'Save a PNG as WebP, a newer format that is usually much smaller and still supports transparency. Use it to speed up web pages.',
    notes: [
      'WebP is lossy by default. At 90% the difference is hard to see; lower the quality for smaller files, or turn on Lossless for an exact copy that is still usually smaller than the PNG.',
      WEBP,
      'Device or backend: a still PNG is converted on this device. An animated PNG is sent to the Devvy backend, which writes an animated WebP with every frame.',
      'Backend offline: an animated PNG gives only its first frame, with a note in the Details tab. Still PNGs are unaffected.',
      'Very old browsers and some desktop programs cannot open WebP.',
    ],
  },
  'jpg-to-webp': {
    summary: 'Save a JPG as WebP, which is usually smaller than JPG at the same visual quality. Use it to speed up web pages.',
    notes: ['Both formats are lossy, so each conversion loses a little. Convert from the best original you have and avoid very low quality settings. Lossless keeps the JPG exactly as it now looks but makes a much larger file.', WEBP, 'Very old browsers and some desktop programs cannot open WebP.', COLOUR_NOTE, DEVICE_ONLY],
  },
  'webp-to-png': {
    summary: 'Save a WebP image as PNG, which every image program can open. Use it when a WebP downloaded from the web will not open or upload elsewhere.',
    notes: [
      'Transparency is kept. The PNG is usually much larger than the WebP.',
      OXI,
      'Device or backend: a still WebP is converted on this device. An animated WebP is sent to the Devvy backend, which writes an animated PNG (APNG, one PNG file that holds every frame). Browsers play APNG; many other programs show only its first frame.',
      'Backend offline: an animated WebP gives only its first frame, with a note in the Details tab. Still images are unaffected.',
      'Set Animated input to First frame only to get a plain still PNG from an animation.',
    ],
  },
  'webp-to-jpg': {
    summary: 'Save a WebP image as JPG, which opens everywhere. Use it when a program or site does not accept WebP.',
    notes: ['JPG has no transparency. See-through areas are filled with the background colour you choose.', MOZ, 'JPG holds a single picture, so an animated WebP gives its first frame.', DEVICE_ONLY],
  },
  'avif-to-png': {
    summary: 'Save an AVIF image as PNG, which every image program can open. Use it when an AVIF downloaded from the web will not open or upload elsewhere.',
    notes: ['The AVIF is opened on this device: by the browser, or by the AVIF decoder built into this app when the browser is too old to have one.', DEVICE_ONLY, 'Transparency is kept. The PNG is usually many times larger than the AVIF.', OXI, 'An animated AVIF gives its first frame.'],
  },
  'avif-to-jpg': {
    summary: 'Save an AVIF image as JPG, which opens everywhere. Use it when a program or site does not accept AVIF.',
    notes: ['The AVIF is opened on this device: by the browser, or by the AVIF decoder built into this app when the browser is too old to have one.', DEVICE_ONLY, MOZ, 'JPG has no transparency. See-through areas are filled with the background colour you choose.'],
  },
  'bmp-to-png': {
    summary: 'Save a BMP (Windows bitmap) as PNG. Both are lossless, so the picture is identical, but the PNG is far smaller and opens in more places.',
    notes: [OXI, DEVICE_ONLY],
  },
  'gif-to-png': {
    summary: 'Turn a GIF into PNG: every frame as its own file, the first frame only, or one animated PNG that keeps the motion. Use it to pull a still out of a GIF or to move an animation to a format with full colour and smooth transparency.',
    notes: [
      'Each frame is drawn complete, as it appears on screen, and saved with a transparent background where the GIF has one. Files are numbered, for example name-frame-01.png.',
      'Device or backend: Every frame as a PNG file and First frame only run on this device. One animated PNG is written by the Devvy backend, so the GIF is uploaded to it.',
      'Backend offline: the animated PNG option stops with a message; the other two options work as normal.',
      'Converting does not add colours. Each GIF frame had at most 256 and the PNG shows the same picture.',
      'Encoder: the frames are written as plain PNG by the browser. They are not passed through OxiPNG; send them to the Image Compressor if size matters.',
      'For frame timings as well, use Animation to frames on the GIF Maker screen.',
    ],
  },
  'image-to-ico': {
    summary: 'Make an ICO file from an image. An ICO holds the same picture at several sizes in one file and is used for website favicons (the small icon in a browser tab) and Windows program icons.',
    steps: ['Add a square image, ideally 256 px or larger. A simple logo works best.', 'Turn on the sizes you need. 16, 32 and 48 px cover favicons; add 256 px for Windows.', 'Download the result and, for a website, save it as favicon.ico.'],
    notes: [
      'An image that is not square is centred on a transparent square, not stretched or cropped.',
      'For PNG, JPG and other pixel images each size is scaled from your image, so sizes larger than the image are blurred. Fine detail disappears at 16 px, so check the small sizes.',
      'The sizes are stored as PNG inside the ICO, which Windows Vista and later and every browser can read. Some very old software cannot.',
      'Encoder: each size is stored as a plain PNG written by the browser. Icon files are a few kilobytes, so the PNG optimiser is not used here.',
      'An SVG is drawn separately at each icon size straight from the vector file, so every size is sharp. Other inputs are scaled from the one picture, as described above.',
      'This runs on this device for every input except TIFF and HEIC, which the Devvy backend opens and converts. With the backend offline those two formats stop with a message asking you to start it.',
    ],
  },
};
// Every mode here opens its input through bitmapOf (or a backend encoder), which sends a file the browser cannot
// decode (TIFF, HEIC) to the backend when it is running. The flag makes the help panel and status bar say so.
const withHelp = (modes: Mode[]): Mode[] => modes.map((m) => ({ ...m, help: HELP[m.id], usesBackendWhenAvailable: true }));

export default defineTool({
  id: 'image-converter', name: 'Image Converter', category: 'images', icon: 'RefreshCw',
  description: `Convert between PNG, JPG, WebP, AVIF, JPEG XL, GIF, TIFF, BMP and ICO, and open HEIC, TIFF and SVG. ${ENGINES}`,
  keywords: ['convert', 'format', 'png', 'jpg', 'jpeg', 'webp', 'avif', 'jxl', 'jpeg xl', 'bmp', 'ico', 'favicon', 'tiff', 'heic', 'svg', 'gif', 'mozjpeg', 'oxipng'],
  help: TOOL_HELP,
  modes: withHelp([
    convert('image-convert', 'Any format', `Open PNG, JPG, WebP, AVIF, JPEG XL, GIF, BMP, SVG, TIFF or HEIC and save it as PNG, JPG, WebP, AVIF, JPEG XL, GIF, TIFF, BMP or ICO. ${first} ${ENGINES}`, IMAGE_ACCEPT, undefined, ['heic', 'svg', 'tiff', 'avif', 'jxl', 'jpeg xl', 'iphone photo']),
    convert('png-to-jpg', 'PNG to JPG', 'Transparent areas are filled with the background colour you choose.', 'image/png,.png', 'jpg', ['jpeg']),
    convert('jpg-to-png', 'JPG to PNG', 'Lossless PNG copy of a JPEG. iPhone HEIC photos are accepted too, decoded by the backend.', `image/jpeg,.jpg,.jpeg,${HEIC_ACCEPT}`, 'png', ['jpeg', 'heic']),
    convert('png-to-webp', 'PNG to WebP', 'Smaller WebP file that keeps transparency. An animated PNG becomes an animated WebP when the backend is running.', 'image/png,image/apng,.png,.apng', 'webp'),
    convert('jpg-to-webp', 'JPG to WebP', 'WebP is usually smaller than JPEG at the same visual quality. iPhone HEIC photos are accepted too, decoded by the backend.', `image/jpeg,.jpg,.jpeg,${HEIC_ACCEPT}`, 'webp', ['jpeg', 'heic']),
    convert('webp-to-png', 'WebP to PNG', 'Lossless PNG copy of a WebP image. An animated WebP becomes an animated PNG (APNG) when the backend is running; otherwise the first frame is saved.', 'image/webp,.webp', 'png'),
    convert('webp-to-jpg', 'WebP to JPG', 'JPEG copy of a WebP image. JPEG holds one picture, so an animated WebP gives its first frame.', 'image/webp,.webp', 'jpg', ['jpeg']),
    convert('avif-to-png', 'AVIF to PNG', 'Lossless PNG copy of an AVIF image.', 'image/avif,.avif', 'png'),
    convert('avif-to-jpg', 'AVIF to JPG', 'JPEG copy of an AVIF image.', 'image/avif,.avif', 'jpg', ['jpeg']),
    convert('bmp-to-png', 'BMP to PNG', 'PNG is lossless like BMP and far smaller.', 'image/bmp,image/x-ms-bmp,.bmp', 'png', ['bitmap']),
    gifToPng,
    convert('image-to-ico', 'Image to ICO', 'Windows icon or favicon holding several sizes in one file. Non-square images are centred on a transparent square. SVG input is drawn separately at each icon size.', IMAGE_ACCEPT, 'ico', ['favicon', 'icon']),
  ]),
});
