import { defineTool } from '~/core/types';

export default defineTool({
  id: 'powerpoint-viewer', name: 'PowerPoint Viewer', category: 'office', icon: 'Presentation', usesBackendWhenAvailable: true,
  description: 'Open a .pptx deck without PowerPoint: slide thumbnails, speaker notes, a full-screen slide show with presenter notes, and export to images or PDF.',
  keywords: ['pptx', 'powerpoint', 'slides', 'deck', 'presentation', 'slide show', 'present', 'speaker notes', 'open pptx', 'ppt viewer'],
  view: () => import('./_PptxViewerView'),
  savesState: true,
  aliases: [
    { id: 'pptx-viewer', name: 'PPTX viewer', keywords: ['open powerpoint', 'read pptx', 'view slides'] },
    { id: 'pptx-presenter', name: 'Present a PowerPoint (slide show)', keywords: ['full screen', 'presenter view', 'slideshow', 'present'] },
    { id: 'pptx-notes-viewer', name: 'Read speaker notes', keywords: ['presenter notes', 'notes pane'] },
  ],
  help: {
    summary: 'Opens a PowerPoint deck (.pptx) for reading and presenting on a computer without PowerPoint. It shows every slide as a thumbnail, the selected slide large, and that slide\'s speaker notes; it can run a full-screen slide show and save the slides as pictures or a PDF. The file is not changed.',
    steps: [
      'Choose Open, or drop a .pptx file on the screen.',
      'Click a thumbnail, or use the arrow keys, Page Up, Page Down, Home and End, to move between slides. The notes button shows or hides the speaker notes under the slide; the copy button copies them.',
      'To present (PPTX presenter): press Present, F5, or double-click the slide. In the slide show, the right arrow, space, Enter or a click go forward and the left arrow goes back. Press N for the presenter panel with the notes, the next slide, a timer and the time of day. B blanks the screen. Esc ends the show.',
      'To export: PNG or JPG saves every slide as a 1920-pixel-wide picture in one zip file; the picture button in the notes pane saves only the current slide. PDF makes a one-slide-per-page PDF.',
    ],
    notes: [
      'Slides are drawn on this device by a renderer that follows the PowerPoint file format but is not PowerPoint itself. Text, pictures, shapes, tables and most charts appear; animations, transitions, video and audio playback, 3D effects and some gradient and SmartArt effects do not. A font that is not installed on this device is replaced by a similar one, which can move line breaks.',
      'Speaker notes, slide titles and the hidden-slide mark are read from the file itself and are exact. If a deck cannot be drawn, its titles and notes are still shown.',
      'The slide show shows each slide in its final state: build steps are not played one by one. Hidden slides are included. The presenter panel appears on the same screen as the slide; there is no separate audience window for a second display.',
      'PDF export uses the best engine reachable: LibreOffice on the Devvy backend if it is installed there, otherwise the drawn slides printed by the backend\'s browser engine (selectable text), otherwise page images made on this device. A message says which was used. Only this export sends the deck to the backend, which is normally on this same computer.',
      'Only .pptx and .pptm files open here. Save older .ppt files as .pptx first. Macros in a .pptm file are never run.',
      'To change slides use the Slide Organiser (reorder, duplicate, delete) and PowerPoint Tools (merge, split, find and replace, watermark and more).',
    ],
  },
});
