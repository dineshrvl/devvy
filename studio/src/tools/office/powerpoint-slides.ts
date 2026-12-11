import { defineTool } from '~/core/types';

export default defineTool({
  id: 'powerpoint-slides', name: 'Slide Organiser', category: 'office', icon: 'GalleryHorizontalEnd',
  description: 'Reorder, duplicate and delete the slides of a .pptx deck by dragging thumbnails, then save the result.',
  keywords: ['pptx', 'powerpoint', 'slides', 'reorder', 'rearrange', 'sort slides', 'delete slides', 'duplicate slide', 'slide sorter'],
  view: () => import('./_PptxSlidesView'),
  savesState: true,
  aliases: [
    { id: 'pptx-reorder-slides', name: 'Reorder slides', keywords: ['rearrange', 'move slides', 'slide sorter'] },
    { id: 'pptx-delete-slides', name: 'Delete slides', keywords: ['remove slides'] },
    { id: 'pptx-duplicate-slides', name: 'Duplicate slides', keywords: ['copy slide', 'clone slide'] },
  ],
  help: {
    summary: 'A slide sorter for PowerPoint decks (.pptx). It shows every slide as a thumbnail; drag them into a new order, duplicate or delete slides, and save the deck. Everything on the slides, including notes, animations, charts and media, is carried over unchanged.',
    steps: [
      'Choose Open, or drop a .pptx file on the screen.',
      'Select slides by clicking. Ctrl or Cmd adds single slides to the selection, Shift selects a run, Ctrl/Cmd+A selects all.',
      'Reorder slides: drag the selection to its new place, or use the arrow buttons (Alt+Left and Alt+Right). The two-arrows button reverses the whole deck.',
      'Duplicate slides: select them and press the duplicate button (Ctrl/Cmd+D). The copy appears right after the original and is marked "copy".',
      'Delete slides: select them and press the bin button or the Delete key. The circular arrow undoes all changes since the file was opened or last saved.',
      'Save writes back to the opened file in the desktop app and in Chrome or Edge when the file was opened with the Open button; elsewhere it reads Download and saves a copy. Save As always writes a new file.',
    ],
    notes: [
      'The deck is edited directly in the file format, so the result is exact; only the thumbnails are approximate (they are drawn on this device, not by PowerPoint). If thumbnails cannot be drawn, slide titles are shown and everything still works.',
      'A duplicated slide gets its own copy of the speaker notes. Pictures and media are shared with the original, so duplicates add very little to the file size.',
      'Deleting slides also removes pictures, media and notes that no remaining slide uses, so the file gets smaller. Links from other slides to a deleted slide are removed.',
      'Sections and custom slide shows are removed from the saved deck when slides are moved, added or deleted, because they would no longer match.',
      'A presentation must keep at least one slide. Nothing is uploaded.',
      'To split a deck into several files or join decks together, use PowerPoint Tools.',
    ],
  },
});
