import { defineTool } from '~/core/types';

export default defineTool({
  id: 'collage-maker', name: 'Collage Maker', category: 'images', icon: 'LayoutDashboard',
  description: 'Lay photos out in a grid, a mosaic or freely on an Instagram, Facebook, Pinterest or A4 page. Drag to pan and swap, set spacing, rounded corners, a background and captions, and save a sharp PNG, JPG or PDF.',
  keywords: ['collage', 'photo collage', 'photo grid', 'mosaic', 'layout', 'scrapbook', 'moodboard', 'canva'],
  help: {
    summary: 'Makes a photo collage on this device. Pick a page size and a layout (grids of 2 to 9 photos, mosaics, or freeform), drop photos into the cells, move and zoom each photo inside its cell, and add captions. Save as PNG, JPG or a print-ready PDF.',
    steps: [
      'Choose a page size: Instagram square, portrait or story, Facebook, Pinterest, A4 for printing, or wide 16:9.',
      'Add photos. They fill the cells in order, and a grid follows the number of photos until you choose a layout yourself.',
      'Drag inside a cell to choose which part of the photo shows, scroll (or use the Zoom slider) to zoom in, and drag a photo onto another cell to swap them. Drop a file on a cell, or double-click it, to replace its photo.',
      'Set the spacing, outer margin and rounded corners, and a colour, gradient or picture behind the photos.',
      'Add captions and drag them into place.',
      'Choose JPG, PNG or PDF and a scale, then Download.',
    ],
    example: { input: 'Four holiday photos, Instagram square, 2 × 2 grid, spacing 16 px, corners 12 px, scale 2×', output: 'collage-ig-square.jpg, 2160 × 2160 px' },
    notes: [
      'Each photo always fills its cell; nothing is stretched. Zoom crops in further and dragging chooses which part shows.',
      'Freeform places photos in a loose cascade at their own shape. Drag them anywhere and set each one\'s size; later photos lie on top.',
      'Scale 2× or 3× saves the collage at two or three times the page size, for sharp results on high-resolution screens. A4 sizes are already 300 dpi and are saved at that size; their PDF is an A4 page.',
      'Spacing, margins, corners and caption sizes are in pixels of the page at 1×, so they stay in proportion at every scale.',
      'Photos are not saved: the collage is lost when the tab closes. Captions can use Anton, a bundled free display font that is downloaded the first time it is used.',
      'For a quick strip or grid without editing, see Combine and Split. Everything here runs on this device.',
    ],
  },
  view: () => import('./_CollageView'),
  savesState: true,
  aliases: [
    { id: 'photo-collage', name: 'Photo collage maker', keywords: ['collage maker', 'picture collage', 'pic collage'] },
    { id: 'photo-grid', name: 'Photo grid maker', keywords: ['grid collage', 'instagram collage', '2x2', '3x3 photos'] },
    { id: 'photo-mosaic', name: 'Photo mosaic layout', keywords: ['mosaic collage', 'magazine layout'] },
    { id: 'freeform-collage', name: 'Freeform collage', keywords: ['scrapbook', 'moodboard', 'mood board'] },
  ],
});
