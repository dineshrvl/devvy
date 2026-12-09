import { defineTool } from '~/core/types';
import { ACCEPT } from './_ooxml';

export const PPTX_IN = { id: 'file', kind: 'file' as const, accept: ACCEPT.pptx, label: 'Presentation (.pptx)' };

export const CORNERS = [
  { value: 'bottom-right', label: 'Bottom right' }, { value: 'bottom-center', label: 'Bottom centre' }, { value: 'bottom-left', label: 'Bottom left' },
  { value: 'top-right', label: 'Top right' }, { value: 'top-center', label: 'Top centre' }, { value: 'top-left', label: 'Top left' }];
export const BOTTOM = [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }, { value: 'none', label: 'Do not add' }];

export default defineTool({
  id: 'powerpoint-tools', name: 'PowerPoint Tools', category: 'office', icon: 'Presentation',
  description: 'Merge and split decks, find and replace text, add slide numbers, footers, watermarks and logos, change slide size, extract media, remove notes and metadata, compress pictures.',
  keywords: ['pptx', 'powerpoint', 'slides', 'deck', 'presentation'],
  modes: [
    { id: 'pptx-merge', name: 'Merge presentations', description: 'Join several decks into one, each slide keeping its own design.', keywords: ['combine pptx', 'join decks', 'append slides'],
      inputs: [{ id: 'files', kind: 'file', accept: ACCEPT.pptx, multiple: true, label: 'Presentations (.pptx)', hint: 'Joined in the order listed' }],
      help: {
        summary: 'Joins two or more .pptx decks into one file, in the order they are listed. Slides from every deck keep their own design (layouts, masters, theme, fonts and pictures), the same as "Keep source formatting" when pasting slides in PowerPoint.',
        steps: ['Add the decks and put them in order.', 'Download the merged .pptx file.'],
        notes: [
          'The merged deck uses the slide size of the first file. Slides from a deck of another size are not rescaled and may sit off-centre: bring the decks to one size first with "Change slide size". The Summary tab warns when sizes differ.',
          'Speaker notes, pictures, charts, video and audio are carried over. Review comments from the added decks, sections and custom shows are not.',
          'Each added deck brings its own slide master, so a merge of decks made from one template lists that template several times under View > Slide Master. This does not change how slides look.',
          'Done on this device; nothing is uploaded.',
        ],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxMerge(ctx) },

    { id: 'pptx-split', name: 'Split a presentation', description: 'Cut a deck into several files: one per slide, every N slides, or by ranges.', keywords: ['extract slides', 'separate slides', 'divide deck'],
      inputs: [PPTX_IN],
      options: [
        { id: 'how', label: 'Split', kind: 'select', default: 'each', choices: [{ value: 'each', label: 'One file per slide' }, { value: 'every', label: 'Every N slides' }, { value: 'ranges', label: 'By ranges' }] },
        { id: 'every', label: 'Slides per file', kind: 'number', default: 5, min: 1, showIf: (o) => o.how === 'every' },
        { id: 'ranges', label: 'Ranges', kind: 'text', multiline: true, default: '', placeholder: '1-3\n4-8\n9-', showIf: (o) => o.how === 'ranges', help: 'One file per line (or separated by semicolons). A line can list several slides: 1-3, 7. "9-" means slide 9 to the end.' },
      ],
      help: {
        summary: 'Cuts a .pptx deck into several smaller decks. Each part is a complete presentation with the original design; pictures, notes and slide masters that no slide in that part uses are left out to keep it small.',
        notes: ['To pull out one group of slides, choose "By ranges" and enter a single line such as 4-9.', 'Sections and custom shows are not kept in the parts. Speaker notes are.', 'Done on this device.'],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxSplit(ctx) },

    { id: 'pptx-extract-media', name: 'Extract images and media', description: 'Save every picture, video and sound in a deck as separate files.', keywords: ['extract pictures', 'pptx images', 'export media', 'video from powerpoint'],
      inputs: [PPTX_IN],
      options: [{ id: 'embedded', label: 'Include embedded files', kind: 'toggle', default: false, help: 'Also saves embedded documents, such as the Excel workbook behind a chart.' }],
      help: {
        summary: 'Takes the pictures, videos and sound files out of a .pptx deck at their original quality. They are the files stored in the deck, not screenshots of slides.',
        notes: ['A picture used on several slides is stored once and listed once.', 'Cropping done in PowerPoint is not applied: the file holds the whole picture. Vector pictures come out as .emf, .wmf or .svg.', 'To save whole slides as pictures use "PowerPoint to images".'],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxExtractMedia(ctx) },

    { id: 'pptx-extract-text', name: 'Extract text', description: 'Every piece of text in a deck as a table: slide, kind, level and text.', keywords: ['pptx text', 'translation', 'export text', 'slide text csv'],
      inputs: [PPTX_IN],
      options: [{ id: 'notes', label: 'Include speaker notes', kind: 'toggle', default: true }],
      help: {
        summary: 'Lists all the text of a .pptx deck in a table with one row per title, paragraph, table row and speaker note, for proofreading, translation or word counts. The table can be copied or exported as CSV.',
        notes: ['Text is read from the file, so it is exact. Text inside pictures, charts and SmartArt is not included.', 'For a readable outline instead of a table, use "PowerPoint to text outline" in PowerPoint Convert.'],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxExtractText(ctx) },

    { id: 'pptx-find-replace', name: 'Find and replace', description: 'Replace text on every slide, keeping fonts and formatting.', keywords: ['replace text', 'rename', 'search and replace', 'regex'],
      inputs: [PPTX_IN],
      options: [
        { id: 'find', label: 'Find', kind: 'text', default: '' },
        { id: 'replace', label: 'Replace with', kind: 'text', default: '' },
        { id: 'regex', label: 'Regular expression', kind: 'toggle', default: false, help: 'Treat Find as a pattern, for example 20\\d\\d for any year from 2000 to 2099. In the replacement, $1 stands for the first bracketed group.' },
        { id: 'case', label: 'Match case', kind: 'toggle', default: false },
        { id: 'word', label: 'Whole words only', kind: 'toggle', default: false },
        { id: 'notes', label: 'Also in speaker notes', kind: 'toggle', default: true },
      ],
      help: {
        summary: 'Replaces a word or phrase everywhere in a .pptx deck: titles, text boxes, shapes, tables and, if wanted, speaker notes. Use it to update a product name, a date or a client name in one pass.',
        steps: ['Add the deck.', 'Type the text to find and what to put in its place. Leave the replacement empty to delete the text.', 'Check the Changes tab for the number of replacements per slide, then download the file.'],
        example: { input: 'Find "Acme Ltd", replace with "Acme Group"', output: 'Every "Acme Ltd" on slides and in notes becomes "Acme Group" in the same font, size and colour' },
        notes: [
          'Formatting is kept. PowerPoint stores a paragraph as runs of text with one format each; a match that spans runs (half bold, half plain) is found too, and the new text takes the format of the place where the match began.',
          'A match cannot span two paragraphs.',
          'Text inside pictures, charts and SmartArt, and text on the slide master and layouts (such as a fixed footer), is not changed.',
        ],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxFindReplace(ctx) },

    { id: 'pptx-slide-numbers', name: 'Slide numbers, footer and date', description: 'Add a slide number, a footer line and a date to every slide.', keywords: ['page numbers', 'footer', 'date', 'numbering'],
      inputs: [PPTX_IN],
      options: [
        { id: 'number', label: 'Slide number', kind: 'select', default: 'right', choices: BOTTOM },
        { id: 'numberFormat', label: 'Number format', kind: 'text', default: '{n}', showIf: (o) => o.number !== 'none', help: '{n} is the slide number and {total} the number of slides. Examples: "{n} / {total}", "Slide {n}".' },
        { id: 'footer', label: 'Footer text', kind: 'text', default: '', placeholder: 'Company name, confidential ...' },
        { id: 'footerAt', label: 'Footer position', kind: 'select', default: 'center', choices: BOTTOM.slice(0, 3), showIf: (o) => !!String(o.footer ?? '').trim() },
        { id: 'date', label: 'Date', kind: 'select', default: 'none', choices: [{ value: 'none', label: 'Do not add' }, { value: 'fixed', label: 'Fixed text' }, { value: 'auto', label: 'Today, updated whenever the deck is opened' }] },
        { id: 'dateText', label: 'Date text', kind: 'text', default: '', placeholder: 'today', showIf: (o) => o.date === 'fixed', help: 'Leave empty for today\'s date, written like 6 December 2026.' },
        { id: 'dateAt', label: 'Date position', kind: 'select', default: 'left', choices: BOTTOM.slice(0, 3), showIf: (o) => o.date !== 'none' },
        { id: 'skipFirst', label: 'Not on the first slide', kind: 'toggle', default: true },
        { id: 'size', label: 'Text size', kind: 'number', default: 12, min: 6, max: 48, unit: 'pt' },
        { id: 'color', label: 'Colour', kind: 'color', default: '#808080' },
      ],
      help: {
        summary: 'Puts a slide number, a footer line and a date along the bottom of every slide of a .pptx deck. To take them off again, run the mode with all three set to "Do not add" or left empty.',
        steps: ['Add the deck.', 'Choose where the number goes, type a footer if wanted, and choose a date.', 'Download the file.'],
        notes: [
          'The number is a live PowerPoint field: it stays correct when slides are later moved or deleted. {total} is written as a fixed number.',
          'These are text boxes added to each slide, named "Devvy Slide Number", "Devvy Footer" and "Devvy Date". They do not depend on the deck\'s template having footer placeholders, and they do not switch on PowerPoint\'s own Header & Footer setting. Running the mode again replaces the earlier boxes rather than adding a second set.',
          'A number, footer or date the deck already shows through its template is not removed and could overlap; turn that off in PowerPoint under Insert > Header & Footer.',
          'Two items set to the same position overlap. Give each its own position.',
        ],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxSlideNumbers(ctx) },

    { id: 'pptx-watermark', name: 'Watermark or logo', description: 'Put a text watermark or a logo picture on every slide.', keywords: ['stamp', 'draft', 'confidential', 'branding', 'logo on slides'],
      inputs: [PPTX_IN, { id: 'image', kind: 'file', accept: 'image/png,image/jpeg,image/gif,.png,.jpg,.jpeg,.gif', label: 'Logo picture (for a logo)' }],
      options: [
        { id: 'kind', label: 'Add', kind: 'select', default: 'text', choices: [{ value: 'text', label: 'Text watermark' }, { value: 'image', label: 'Logo picture' }, { value: 'remove', label: 'Nothing: remove the ones added here before' }] },
        { id: 'text', label: 'Text', kind: 'text', default: 'DRAFT', showIf: (o) => o.kind === 'text' },
        { id: 'fontSize', label: 'Text size', kind: 'number', default: 96, min: 8, max: 400, unit: 'pt', showIf: (o) => o.kind === 'text' },
        { id: 'color', label: 'Colour', kind: 'color', default: '#808080', showIf: (o) => o.kind === 'text' },
        { id: 'angle', label: 'Rotation', kind: 'range', default: -30, min: -90, max: 90, unit: '°', showIf: (o) => o.kind === 'text', help: 'Negative values tilt the text upwards to the right; 0 is level.' },
        { id: 'position', label: 'Position', kind: 'select', default: 'middle-center', choices: [{ value: 'middle-center', label: 'Centre' }, ...CORNERS], showIf: (o) => o.kind !== 'remove' },
        { id: 'width', label: 'Logo width', kind: 'range', default: 12, min: 2, max: 100, unit: '% of slide', showIf: (o) => o.kind === 'image' },
        { id: 'opacity', label: 'Opacity', kind: 'range', default: 25, min: 5, max: 100, unit: '%', showIf: (o) => o.kind !== 'remove', help: 'How solid the watermark is. 100% hides what is under it; for a logo in a corner use 100%.' },
        { id: 'behind', label: 'Behind the slide content', kind: 'toggle', default: false, showIf: (o) => o.kind !== 'remove', help: 'Places it under the text and pictures of the slide. A picture that fills the slide will then cover it.' },
        { id: 'skipFirst', label: 'Not on the first slide', kind: 'toggle', default: false, showIf: (o) => o.kind !== 'remove' },
      ],
      help: {
        summary: 'Adds the same mark to every slide of a .pptx deck: a text watermark such as DRAFT or CONFIDENTIAL across the slide, or a logo picture in a corner.',
        steps: ['Add the deck.', 'For text: type it and set size, colour, rotation and opacity. For a logo: choose "Logo picture" and add a PNG, JPEG or GIF file.', 'Choose the position and download the file.'],
        notes: [
          'The mark is an ordinary shape on each slide named "Devvy Watermark" or "Devvy Logo". Anyone with the file can select and delete it in PowerPoint, so it marks a deck but does not protect it. For a mark that cannot be removed, convert the deck to PDF and watermark the PDF.',
          'Running the mode again replaces the earlier mark. A deck can carry one text watermark and one logo at the same time.',
          'The logo picture is stored once and shared by all slides, so the file grows by the size of that one picture.',
        ],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxWatermark(ctx) },

    { id: 'pptx-resize', name: 'Change slide size', description: 'Switch a deck between 16:9, 4:3, A4 and custom sizes, scaling the content to match.', keywords: ['aspect ratio', '16:9 to 4:3', 'widescreen', 'slide dimensions', 'portrait'],
      inputs: [PPTX_IN],
      options: [
        { id: 'preset', label: 'Size', kind: 'select', default: '16:9', choices: [
          { value: '16:9', label: 'Widescreen 16:9 (13.33 x 7.5 in)' }, { value: '4:3', label: 'Standard 4:3 (10 x 7.5 in)' }, { value: '16:10', label: 'Widescreen 16:10 (10 x 6.25 in)' },
          { value: 'a4', label: 'A4 (297 x 210 mm)' }, { value: 'letter', label: 'US Letter (11 x 8.5 in)' }, { value: 'custom', label: 'Custom' }] },
        { id: 'w', label: 'Width', kind: 'number', default: 33.87, min: 2.54, max: 142, step: 0.01, unit: 'cm', showIf: (o) => o.preset === 'custom' },
        { id: 'h', label: 'Height', kind: 'number', default: 19.05, min: 2.54, max: 142, step: 0.01, unit: 'cm', showIf: (o) => o.preset === 'custom' },
        { id: 'portrait', label: 'Portrait (taller than wide)', kind: 'toggle', default: false, showIf: (o) => o.preset !== 'custom' },
        { id: 'content', label: 'Content', kind: 'select', default: 'fit', choices: [
          { value: 'fit', label: 'Scale to fit, keep proportions (centred)' }, { value: 'stretch', label: 'Stretch to fill the new shape' }, { value: 'keep', label: 'Leave shapes where they are' }],
          help: '"Scale to fit" is PowerPoint\'s "Ensure Fit": nothing is cut off or distorted, and bands of background appear on two sides when the shape changes. "Stretch" fills the slide but distorts pictures and circles.' },
      ],
      help: {
        summary: 'Changes the slide size of a .pptx deck, for example from the old 4:3 shape to widescreen 16:9, or to A4 for printing. Shapes, pictures, tables and text sizes on every slide, layout and master are scaled to suit.',
        notes: [
          'With "Scale to fit" and "Stretch", text sizes are scaled by the smaller of the two scale factors and rounded to half a point. Text that inherits its size from the theme defaults rather than the master may keep its size.',
          'Pictures used as a slide background stretch to the new shape in every mode, as they do in PowerPoint.',
          'Line widths, text box margins and effects such as shadows keep their sizes. Check dense slides after a large change.',
          'The summary shows the old and new size. Nothing is uploaded.',
        ],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxResize(ctx) },

    { id: 'pptx-remove-notes', name: 'Remove speaker notes', description: 'Delete the speaker notes from every slide.', keywords: ['delete notes', 'strip notes', 'presenter notes'],
      inputs: [PPTX_IN],
      help: {
        summary: 'Deletes the speaker notes of every slide in a .pptx deck, so a copy can be shared without the presenter\'s script or private remarks.',
        notes: ['The notes pages are removed from the file, not just emptied, so the text cannot be recovered from the result. Keep the original if the notes are still needed.', 'Slides are not changed in any other way. To export the notes first, use "Speaker notes to document" in PowerPoint Convert.'],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxRemoveNotes(ctx) },

    { id: 'pptx-remove-metadata', name: 'Remove metadata', description: 'Clear author, company, comments and other personal details from a deck.', keywords: ['privacy', 'author', 'document properties', 'inspect document', 'clean'],
      inputs: [PPTX_IN],
      options: [
        { id: 'comments', label: 'Remove review comments', kind: 'toggle', default: true, help: 'Deletes comments left by reviewers together with their names.' },
        { id: 'thumbnail', label: 'Remove the preview thumbnail', kind: 'toggle', default: true, help: 'A small picture of the first slide that file managers show. It can reveal a first slide that was later changed.' },
      ],
      help: {
        summary: 'Clears the personal details stored inside a .pptx file before it is shared: author, last editor, company, manager, title, subject, keywords, description, category, editing time, the template name and custom properties, and optionally review comments and the preview thumbnail.',
        notes: [
          'What the slides show is not changed. Names typed on a slide or in speaker notes stay; use "Remove speaker notes" for the notes.',
          'The created and modified dates are kept, as PowerPoint\'s own Document Inspector keeps them.',
          'The Summary tab lists the fields that held a value.',
        ],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxRemoveMetadata(ctx) },

    { id: 'pptx-compress-images', name: 'Compress pictures', live: false, usesBackendWhenAvailable: true, description: 'Shrink a deck by scaling down and recompressing the pictures inside it.', keywords: ['reduce file size', 'compress pptx', 'smaller powerpoint', 'optimise'],
      inputs: [PPTX_IN],
      options: [
        { id: 'dpi', label: 'Target resolution', kind: 'select', default: '150', choices: [{ value: '96', label: '96 DPI (email)' }, { value: '150', label: '150 DPI (screen and projector)' }, { value: '220', label: '220 DPI (print and large screens)' }, { value: '330', label: '330 DPI (high fidelity)' }], help: 'DPI is dots per inch at the size the picture is shown on the slide. A picture with more pixels than this needs is scaled down.' },
        { id: 'quality', label: 'JPEG quality', kind: 'range', default: 80, min: 40, max: 95, unit: '%' },
        { id: 'pngToJpeg', label: 'Store photos saved as PNG as JPEG', kind: 'toggle', default: true, help: 'Only for PNG pictures without transparency, and only when the JPEG is clearly smaller. Needs the backend.' },
      ],
      help: {
        summary: 'Makes a .pptx file smaller by reducing its pictures, which are usually most of the file: pictures with more pixels than the slide can show are scaled down and photos are saved again at the chosen JPEG quality. Layout and text are not touched.',
        steps: ['Add the deck and choose a target resolution: 150 DPI is right for screens and projectors.', 'Press Run. The Summary tab shows the size before and after.'],
        notes: [
          'With the Devvy backend running, the file is sent to it and processed with python-pptx and Pillow: each picture is sized for the largest place it is shown at (allowing for cropping), opaque PNG photos can become JPEG, and a picture is only replaced when the new one is smaller. The backend is normally on this same computer.',
          'Without the backend, pictures are recompressed in the app: each is limited to the pixel size of a full slide at the chosen resolution, PNG pictures stay PNG and JPEG pictures keep their format. This saves less.',
          'This is lossy: detail removed from a picture cannot be brought back, so keep the original file. GIF, vector (EMF, WMF, SVG) and TIFF pictures, video and audio are left as they are.',
          'A deck whose size comes from video or embedded fonts will not shrink much.',
        ],
      },
      run: async (ctx) => (await import('./_powerpointToolsRun')).runPptxCompressImages(ctx) },
  ],
});
