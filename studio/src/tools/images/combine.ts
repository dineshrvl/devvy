import { defineTool, type HelpDoc, type Mode, type OptionSpec } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { canvasBlob, extOf, makeCanvas } from '~/tools/_shared/image';
import { bitmapOf, fileInput, q, quality } from './_canvas';
import { encodeAs } from './_encode';
import { gridCells, joinLayout } from './_geometry';

const many = [{ id: 'files', kind: 'file' as const, accept: 'image/*', multiple: true, label: 'Images', hint: 'Images are joined in the order they are listed.' }];
const format: OptionSpec = { id: 'format', label: 'Format', kind: 'select', default: 'png', choices: [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }, { value: 'avif', label: 'AVIF' }, { value: 'jxl', label: 'JPEG XL' }],
  help: 'Written on this device by OxiPNG (PNG), MozJPEG (JPG), libwebp (WebP), libavif (AVIF) or libjxl (JPEG XL). JPEG XL opens in Safari and many image programs but not yet in Chrome or Firefox.' };
const background: OptionSpec[] = [
  { id: 'fill', label: 'Background', kind: 'select', default: 'color', choices: [{ value: 'color', label: 'Colour' }, { value: 'transparent', label: 'Transparent' }] },
  { id: 'bg', label: 'Background colour', kind: 'color', default: '#ffffff', showIf: (o) => o.fill !== 'transparent' },
];
const align: OptionSpec = { id: 'align', label: 'Align', kind: 'select', default: 'center', help: 'Where a smaller image sits when the images differ in size: Start is the top (in a row) or the left (in a column), End is the bottom or the right.', choices: [{ value: 'start', label: 'Start' }, { value: 'center', label: 'Centre' }, { value: 'end', label: 'End' }] };

function join(id: string, name: string, description: string, fixed?: 'horizontal' | 'vertical', keywords?: string[]): Mode {
  const options: OptionSpec[] = [];
  if (!fixed) options.push(
    { id: 'direction', label: 'Layout', kind: 'select', default: 'horizontal', choices: [{ value: 'horizontal', label: 'Side by side' }, { value: 'vertical', label: 'Stacked' }, { value: 'grid', label: 'Grid' }] },
    { id: 'columns', label: 'Columns', kind: 'number', default: 2, min: 1, step: 1, showIf: (o) => o.direction === 'grid' });
  options.push(
    { id: 'match', label: fixed === 'vertical' ? 'Scale to the same width' : fixed === 'horizontal' ? 'Scale to the same height' : 'Scale to the same size', kind: 'toggle', default: true, showIf: (o) => (fixed ?? o.direction) !== 'grid', help: 'Smaller images are enlarged to line up with the largest.' },
    { id: 'gap', label: 'Gap', kind: 'number', default: fixed ? 0 : 16, min: 0, step: 1, unit: 'px', help: 'Space between neighbouring images, filled with the background.' },
    { id: 'padding', label: 'Outer margin', kind: 'number', default: fixed ? 0 : 16, min: 0, step: 1, unit: 'px' },
    align, ...background, format, quality);
  return {
    id, name, description, keywords, inputs: many, options,
    run: async (ctx) => {
      const files = manyFiles(ctx), o = ctx.opt, bmps = await Promise.all(files.map(bitmapOf));
      const lay = joinLayout(bmps.map((b) => ({ w: b.width, h: b.height })), { ...o, direction: fixed ?? o.direction });
      if (lay.w * lay.h > 268_000_000 || lay.w > 32767 || lay.h > 32767) throw new Error('The joined image would be too large for this device. Use fewer or smaller images.');
      const { canvas, ctx: c } = makeCanvas(lay.w, lay.h);
      if (o.fill !== 'transparent' || o.format === 'jpg') { c.fillStyle = o.bg || '#ffffff'; c.fillRect(0, 0, lay.w, lay.h); }
      lay.boxes.forEach((b, i) => c.drawImage(bmps[i], b.x, b.y, b.w, b.h));
      return { kind: 'image', blob: await encodeAs(canvas, String(o.format), { quality: q(o), bg: o.bg || '#ffffff', signal: ctx.signal }), filename: `${id === 'image-combine' ? 'combined' : 'stitched'}-${files.length}.${o.format}` };
    },
  };
}

const TOOL_HELP: HelpDoc = {
  notes: [
    'TIFF and HEIC input always needs the Devvy backend, because the browser cannot open these formats. With the backend offline they stop with a message asking you to start it.',
  ],
};

const JOIN_NOTES = [
  'Images are joined in the order they are listed. Remove and re-add files to change the order.',
  'The joined image can be at most 32,767 px on either side and about 268 million pixels in total. Very long stitches of full-size screenshots can reach this; use fewer or smaller images.',
  'JPG cannot store transparency, so a transparent background is saved as the background colour (white if none is set) when the format is JPG.',
];
const HELP: Record<string, HelpDoc> = {
  'image-combine': {
    summary: 'Join several images into one picture: side by side, stacked, or in a grid. Use it for before-and-after pairs, contact sheets and simple collages.',
    steps: ['Add two or more images in the order you want them.', 'Choose the layout, and the number of columns for a grid.', 'Set the gap between images, the outer margin and the background.', 'Choose the format and download.'],
    example: { input: 'Two images of 800 x 600 px and 400 x 300 px, Side by side, gap 16 px, outer margin 16 px', output: 'combined-2.png, 1648 x 632 px. The smaller image is enlarged to 800 x 600 to match.' },
    notes: [
      'Scale to the same size makes every image as tall as the tallest (side by side) or as wide as the widest (stacked). Smaller images are enlarged, which softens them. Turn it off to keep each image at its own size.',
      'In a grid every column is as wide as the widest image, each row is as tall as its tallest image, and images are not rescaled. Narrower ones are centred across their column, and shorter ones are placed in their row by the Align setting.',
      ...JOIN_NOTES,
    ],
  },
  'screenshot-stitch-horizontal': {
    summary: 'Join screenshots left to right into one wide image, with no gap by default. Use it to show several screens of an app in one picture.',
    example: { input: 'Two screenshots of 800 x 600 px', output: 'stitched-2.png, 1600 x 600 px' },
    notes: ['The images are placed edge to edge. Overlapping content is not detected or removed, so capture screenshots that do not overlap.', 'Scale to the same height enlarges shorter images to the height of the tallest.', ...JOIN_NOTES],
  },
  'screenshot-stitch-vertical': {
    summary: 'Join screenshots top to bottom into one long image, with no gap by default. Use it to rebuild a long page or chat from several screen captures.',
    notes: ['The images are placed edge to edge. Overlapping content is not detected or removed: if two captures share some lines, those lines appear twice. Crop the overlap off first.', 'Scale to the same width enlarges narrower images to the width of the widest.', ...JOIN_NOTES],
  },
  'image-split': {
    summary: 'Cut one image into a grid of equal pieces and get each piece as its own file. Use it for multi-post grids on social media, map tiles and sprite sheets.',
    example: { input: 'photo.png, 1000 x 1000 px, 3 columns and 3 rows', output: 'Nine files from photo-r1-c1.png to photo-r3-c3.png, each 333 or 334 px wide and tall' },
    notes: [
      'File names give the row and column, counted from the top left.',
      'When the size does not divide evenly, some pieces are one pixel larger than others so that every pixel of the original is used.',
      'Pieces keep the format of the original for PNG, JPG and WebP. Other inputs give PNG pieces.',
      'Up to 50 rows and 50 columns.',
    ],
  },
};
// Every mode here opens its input through bitmapOf (or a backend encoder), which sends a file the browser cannot
// decode (TIFF, HEIC) to the backend when it is running. The flag makes the help panel and status bar say so.
const withHelp = (modes: Mode[]): Mode[] => modes.map((m) => ({ ...m, help: HELP[m.id], usesBackendWhenAvailable: true }));

export default defineTool({
  id: 'image-joiner', name: 'Combine and Split', category: 'images', icon: 'LayoutGrid',
  description: 'Join several images into one, stitch screenshots, or cut one image into a grid of files.',
  keywords: ['merge', 'join', 'collage', 'stitch', 'split', 'grid'],
  help: TOOL_HELP,
  modes: withHelp([
    join('image-combine', 'Combine', 'Join images side by side, stacked or in a grid.', undefined, ['merge', 'collage', 'join']),
    join('screenshot-stitch-horizontal', 'Stitch horizontally', 'Join screenshots left to right into one wide image.', 'horizontal', ['panorama', 'side by side']),
    join('screenshot-stitch-vertical', 'Stitch vertically', 'Join screenshots top to bottom into one long image.', 'vertical', ['long screenshot', 'scrolling']),
    { id: 'image-split', name: 'Split into grid', description: 'Cut an image into rows and columns and get each piece as its own file.', keywords: ['slice', 'tiles', 'instagram grid', 'cut'], inputs: fileInput,
      options: [
        { id: 'cols', label: 'Columns', kind: 'number', default: 3, min: 1, max: 50, step: 1 }, { id: 'rows', label: 'Rows', kind: 'number', default: 3, min: 1, max: 50, step: 1 },
        quality,
      ],
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt, bmp = await bitmapOf(f), ext = extOf(f);
        const rows = Math.min(50, Math.max(1, Math.round(o.rows) || 1)), cols = Math.min(50, Math.max(1, Math.round(o.cols) || 1));
        const cells = gridCells(bmp.width, bmp.height, rows, cols), files = [];
        const nCols = cells.length / (cells.filter((c) => c.x === 0).length || 1);
        for (let i = 0; i < cells.length; i++) {
          const r = cells[i], { canvas, ctx: c } = makeCanvas(r.w, r.h);
          c.drawImage(bmp, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
          files.push({ blob: await canvasBlob(canvas, ext, q(o)), filename: rename(f.name, `-r${Math.floor(i / nCols) + 1}-c${(i % nCols) + 1}`, ext) });
        }
        return { kind: 'files', files };
      } },
  ]),
});
