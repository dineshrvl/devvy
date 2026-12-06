import { defineTool, type HelpDoc, type Mode, type OptionSpec, type Output } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { extOf, makeCanvas } from '~/tools/_shared/image';
import { formatBytes } from '~/lib/util';
import { bitmapOf, canvasOf, fileInput, fontChoices, fontOf, imageOut, quality, resizeHQ, roundRectPath, type C2D } from './_canvas';
import { isJpeg, isPng, isWebp, stripJpeg, stripPng, stripWebp } from './_codecs';
import { parseRegions, wrapText } from './_geometry';
import { gaussianBlur, pixelate } from './_pixels';

const POSITIONS = [['tl', 'Top left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['ml', 'Middle left'], ['mc', 'Centre'], ['mr', 'Middle right'], ['bl', 'Bottom left'], ['bc', 'Bottom centre'], ['br', 'Bottom right']]
  .map(([value, label]) => ({ value, label }));
/** Anchor fractions (0, 0.5 or 1) for a two-letter position such as "br". */
export const anchor = (pos: string): [number, number] => [({ l: 0, c: 0.5, r: 1 } as any)[pos?.[1]] ?? 0.5, ({ t: 0, m: 0.5, b: 1 } as any)[pos?.[0]] ?? 0.5];

const font: OptionSpec = { id: 'font', label: 'Font', kind: 'select', default: 'sans', choices: fontChoices };
const position = (def: string): OptionSpec => ({ id: 'pos', label: 'Position', kind: 'select', default: def, choices: POSITIONS });
const sizePct = (def: number, max = 30): OptionSpec => ({ id: 'size', label: 'Text size', kind: 'range', min: 1, max, default: def, step: 0.5, unit: '%', help: 'Share of the image width.' });

interface TextStyle { family: string; px: number; bold?: boolean; italic?: boolean; color: string; outline?: number; outlineColor?: string; align: CanvasTextAlign; lineHeight?: number }
function drawLines(ctx: C2D, lines: string[], x: number, y: number, s: TextStyle) {
  ctx.font = fontOf(s.family, s.px, s.bold, s.italic); ctx.textAlign = s.align; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const lh = s.px * (s.lineHeight ?? 1.25);
  lines.forEach((line, i) => {
    const ly = y + lh * (i + 0.5);
    if (s.outline && s.outline > 0) { ctx.strokeStyle = s.outlineColor ?? '#000'; ctx.lineWidth = s.outline * 2; ctx.strokeText(line, x, ly); }
    ctx.fillStyle = s.color; ctx.fillText(line, x, ly);
  });
}
function measure(ctx: C2D, lines: string[], s: TextStyle) {
  ctx.font = fontOf(s.family, s.px, s.bold, s.italic);
  return { w: Math.max(1, ...lines.map((l) => ctx.measureText(l).width)), h: lines.length * s.px * (s.lineHeight ?? 1.25) };
}

async function stripMeta(f: File, q: number): Promise<{ blob: Blob; ext: string; removed: string[]; how: string }> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  const blobOf = (b: Uint8Array, type: string) => new Blob([b as BlobPart], { type });
  if (isPng(bytes)) { const r = stripPng(bytes); return { blob: blobOf(r.bytes, 'image/png'), ext: 'png', removed: r.removed, how: 'Metadata chunks were cut out. The pixels are untouched.' }; }
  if (isWebp(bytes)) { const r = stripWebp(bytes); return { blob: blobOf(r.bytes, 'image/webp'), ext: 'webp', removed: r.removed, how: 'Metadata chunks were cut out. The picture data is untouched, so there is no quality loss.' }; }
  if (isJpeg(bytes)) {
    const exifr = await import('exifr');
    const orientation = await exifr.orientation(f).catch(() => undefined);
    if (!orientation || orientation === 1) { const r = stripJpeg(bytes); return { blob: blobOf(r.bytes, 'image/jpeg'), ext: 'jpg', removed: r.removed, how: 'Metadata segments were cut out. The picture data is untouched, so there is no quality loss.' }; }
    const { canvas } = await canvasOf(f);
    const { canvasBlob } = await import('~/tools/_shared/image');
    return { blob: await canvasBlob(canvas, 'jpg', q), ext: 'jpg', removed: stripJpeg(bytes).removed, how: 'The photo stored its rotation in EXIF, so it was re-encoded upright. This costs a little quality; raise Quality to limit it.' };
  }
  const { canvas } = await canvasOf(f);
  const { canvasBlob } = await import('~/tools/_shared/image');
  const ext = extOf(f);
  return { blob: await canvasBlob(canvas, ext, q), ext, removed: ['All embedded metadata'], how: 'The image was re-encoded from its pixels, which drops every metadata block.' };
}

const TOOL_HELP: HelpDoc = {
  notes: [
    'TIFF and HEIC are the only inputs that need the Devvy backend: the browser cannot open them, so the file is sent to the backend to be decoded and the work then runs on this device, with the same result as for any other format. With the backend offline these two formats stop with a message asking you to start it.',
  ],
};

const HELP: Record<string, HelpDoc> = {
  'add-caption': {
    summary: 'Add a strip of colour above or below an image with a line or two of text in it. The picture itself is not covered, so nothing is hidden. Use it for credits, figure captions and labelled screenshots.',
    steps: ['Add an image.', 'Type the caption. Press Enter for a new line; long lines wrap to the image width.', 'Choose the place, font, size and colours.', 'Download the result.'],
    notes: [
      'The image gets taller by the height of the caption bar. Its width does not change.',
      'Text size is a share of the image width, so the same setting looks alike on small and large pictures.',
      'An empty caption adds no bar.',
      'PNG, JPG and WebP files keep their format; other inputs are saved as PNG.',
      'To write on top of the picture instead, use the Crop, Redact, Text and Watermark screen.',
    ],
  },
  'remove-metadata': {
    summary: 'Remove the hidden information stored inside an image before you share it: GPS location, date and time, camera and phone model, editing software, comments and embedded captions.',
    steps: ['Add an image.', 'Open the What was removed tab to see what the file contained.', 'Download the clean image. The original file on disk is not changed.'],
    notes: [
      'EXIF is the block a camera or phone writes (settings, date, location). XMP and IPTC hold captions, credits and editing history.',
      'JPEG, PNG and WebP files are cleaned by cutting the metadata out of the file. The picture data is not touched, so there is no quality loss and the Quality setting is ignored.',
      'A JPEG that stores its rotation in EXIF (common for phone photos taken upright) is re-encoded so it still appears the right way up. This costs a little quality; raise Quality to limit it.',
      'Other formats (GIF, AVIF, BMP, TIFF, HEIC) are redrawn and saved as PNG, which drops all metadata. An animated file keeps only its first frame.',
      'The colour profile (ICC) is kept when the file is cleaned without re-encoding, because removing it would change how the colours look.',
      'Only data stored inside the file is removed. Anything visible in the picture, and the file name, are not changed.',
    ],
  },
};
// Every mode here opens its input through bitmapOf (or a backend encoder), which sends a file the browser cannot
// decode (TIFF, HEIC) to the backend when it is running. The flag makes the help panel and status bar say so.
const withHelp = (modes: Mode[]): Mode[] => modes.map((m) => ({ ...m, help: HELP[m.id], usesBackendWhenAvailable: true }));

export default defineTool({
  id: 'image-annotator', name: 'Caption and Metadata', category: 'images', icon: 'Type',
  description: 'Add a caption bar above or below an image, and strip EXIF, GPS and other metadata. Text, watermarks, memes and redaction are on the Crop, Redact, Text and Watermark screen.',
  keywords: ['caption', 'exif', 'metadata', 'gps'],
  help: TOOL_HELP,
  modes: withHelp([
    { id: 'add-caption', name: 'Add caption', description: 'Add a caption bar above or below the image. The picture itself is not covered.', keywords: ['subtitle', 'label', 'title bar'], inputs: fileInput,
      options: [
        { id: 'text', label: 'Caption', kind: 'text', multiline: true, default: 'A short caption for this image' },
        { id: 'where', label: 'Place', kind: 'select', default: 'below', choices: [{ value: 'below', label: 'Below' }, { value: 'above', label: 'Above' }] },
        font, sizePct(3.5, 15), { id: 'align', label: 'Align', kind: 'select', default: 'center', choices: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }] },
        { id: 'bold', label: 'Bold', kind: 'toggle' },
        { id: 'color', label: 'Text colour', kind: 'color', default: '#111111' }, { id: 'bg', label: 'Bar colour', kind: 'color', default: '#ffffff' },
        { id: 'pad', label: 'Padding', kind: 'range', min: 20, max: 300, default: 90, unit: '%', help: 'Share of the text size.' }, quality,
      ],
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt, bmp = await bitmapOf(f), W = bmp.width;
        const px = Math.max(4, (W * o.size) / 100), pad = (px * o.pad) / 100;
        const s: TextStyle = { family: o.font, px, bold: o.bold, color: o.color, align: o.align, lineHeight: 1.3 };
        const probe = makeCanvas(1, 1).ctx; probe.font = fontOf(s.family, px, s.bold);
        const lines = wrapText(String(o.text ?? ''), Math.max(10, W - pad * 2), (t) => probe.measureText(t).width);
        const bar = String(o.text ?? '').trim() ? Math.round(lines.length * px * 1.3 + pad * 2) : 0;
        const { canvas, ctx: c } = makeCanvas(W, bmp.height + bar), top = o.where === 'above';
        c.fillStyle = o.bg; c.fillRect(0, 0, W, canvas.height);
        c.drawImage(bmp, 0, top ? bar : 0);
        if (bar) drawLines(c, lines, o.align === 'left' ? pad : o.align === 'right' ? W - pad : W / 2, (top ? 0 : bmp.height) + pad, s);
        return imageOut(canvas, f, o, '-caption');
      } },
    { id: 'remove-metadata', name: 'Remove metadata', description: 'Strip EXIF, GPS location, camera details, comments and XMP from an image. JPEG, PNG and WebP are cleaned without re-encoding the picture, so there is no quality loss.',
      keywords: ['exif', 'gps', 'privacy', 'strip', 'location'], inputs: fileInput,
      options: [{ ...quality, default: 95, help: 'Only used when the image has to be re-encoded (formats other than JPEG, PNG and WebP, or a JPEG with stored rotation).' }],
      run: async (ctx): Promise<Output> => {
        const f = oneFile(ctx), r = await stripMeta(f, (Number(ctx.opt.quality) || 95) / 100);
        const counts = new Map<string, number>();
        r.removed.forEach((x) => counts.set(x, (counts.get(x) ?? 0) + 1));
        return { kind: 'multi', parts: [
          { title: 'Clean image', output: { kind: 'image', blob: r.blob, filename: rename(f.name, '-clean', r.ext) } },
          { title: 'What was removed', output: { kind: 'kv', rows: [
            { label: 'Removed', value: counts.size ? [...counts].map(([k, n]) => (n > 1 ? `${k} x${n}` : k)).join(', ') : 'Nothing: this file had no metadata blocks' },
            { label: 'Method', value: r.how },
            { label: 'Size', value: `${formatBytes(f.size)} to ${formatBytes(r.blob.size)}` },
            ...(r.how.includes('cut out') ? [{ label: 'Kept', value: 'Colour profile (ICC), which affects how colours look' }] : []),
          ] } },
        ] };
      } },
  ]),
});
