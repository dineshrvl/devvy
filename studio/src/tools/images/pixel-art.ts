import { defineTool } from '~/core/types';

export default defineTool({
  id: 'pixel-art-editor', name: 'Pixel Art Maker', category: 'images', icon: 'Grid3x3',
  description: 'Draw pixel art on a grid with pencil, eraser, fill and colour picker, then export a crisp scaled PNG.',
  keywords: ['pixel art', 'sprite', 'draw', '8-bit', 'icon'],
  help: {
    summary: 'Draw pixel art one square at a time on a small grid, as used for game sprites and icons, and export it as a PNG enlarged with hard edges so it stays crisp.',
    steps: [
      'Choose a grid size from 8 x 8 to 64 x 64.',
      'Pick a colour from the palette, or any colour with Custom colour.',
      'Draw with the pencil. Use the fill tool to colour a whole connected area, the eraser to clear cells, and the picker to reuse a colour already on the canvas.',
      'Choose an export scale and download or copy the PNG. Original size saves one pixel per cell.',
    ],
    notes: [
      'Keyboard: B pencil, E eraser, G fill, I pick colour. Right-click erases a cell with any tool. Ctrl or Cmd+Z undoes, with Shift to redo, for up to 60 steps.',
      'The drawing is saved automatically in this browser and is there when you come back. There is one drawing at a time; clearing the canvas or the browser\'s site data removes it.',
      'Changing to a smaller grid keeps the top-left part of the drawing and discards the rest. Undo brings it back.',
      'Export scale multiplies each cell: a 16 x 16 drawing at 16x is a 256 x 256 px PNG. No smoothing is applied, so edges stay sharp.',
      'Empty cells are transparent in the exported file. The grey chequered pattern on the canvas is only a guide.',
      'The grid is always square, and an existing image cannot be imported.',
      'Everything is drawn on this device.',
    ],
  },
  view: () => import('./_PixelArtView'),
  savesState: true,
  aliases: [{ id: 'pixel-art-maker', name: 'Pixel art maker', keywords: ['sprite editor', 'pixel drawing', '8 bit'] }],
});
