import { defineTool, Idle, type OptionSpec } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { batesLabel, DATE_FORMATS, fillTemplate, formatDate, MM, PAGE_SIZES, pagesOrAll, parseDateOpt, POSITIONS, SIZE_CHOICES, visualToRawSides, type Sides } from './_pages';

const pdf = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'PDF' };
const pagesOpt: OptionSpec = { id: 'pages', label: 'Pages', kind: 'text', placeholder: 'All pages', help: 'Leave empty for every page, or list pages such as 1-3, 7, 10-.' };
const FONTS = [
  { value: 'helvetica', label: 'Helvetica' }, { value: 'helvetica-bold', label: 'Helvetica Bold' }, { value: 'times', label: 'Times' },
  { value: 'times-bold', label: 'Times Bold' }, { value: 'courier', label: 'Courier' }, { value: 'courier-bold', label: 'Courier Bold' },
];
const styleOpts = (pos: string, size = 10): OptionSpec[] => [
  { id: 'position', label: 'Position', kind: 'select', default: pos, choices: POSITIONS },
  { id: 'font', label: 'Font', kind: 'select', default: 'helvetica', choices: FONTS },
  { id: 'size', label: 'Text size', kind: 'number', default: size, min: 4, max: 96, unit: 'pt' },
  { id: 'color', label: 'Colour', kind: 'color', default: '#333333' },
  { id: 'margin', label: 'Distance from edge', kind: 'number', default: 10, min: 0, max: 100, unit: 'mm' },
];
const sideOpts = (def: number, min: number): OptionSpec[] => (['top', 'right', 'bottom', 'left'] as const).map((s) => (
  { id: s, label: s[0].toUpperCase() + s.slice(1), kind: 'number' as const, default: def, min, max: 500, step: 1, unit: 'mm' }));
const sides = (opt: Record<string, any>): Sides => ({ top: (Number(opt.top) || 0) * MM, right: (Number(opt.right) || 0) * MM, bottom: (Number(opt.bottom) || 0) * MM, left: (Number(opt.left) || 0) * MM });

export interface Box { x: number; y: number; width: number; height: number }

/** The box left after cutting `cut` (in the page's own unrotated sides) off each edge. */
export function cropBox(box: Box, cut: Sides): Box {
  const out = { x: box.x + cut.left, y: box.y + cut.bottom, width: box.width - cut.left - cut.right, height: box.height - cut.top - cut.bottom };
  if (out.width < 1 || out.height < 1) throw new Error('The crop removes the whole page. Use smaller values.');
  return out;
}

/** Scale and offset that fit a w x h area inside tw x th, centred. */
export function fitInto(w: number, h: number, tw: number, th: number, scale = true) {
  const s = scale ? Math.min(tw / w, th / h) : 1;
  return { s, dx: (tw - w * s) / 2, dy: (th - h * s) / 2 };
}

/** Centre points for a tiled watermark covering a w x h page. Odd rows are shifted by half a step. */
export function tileCentres(w: number, h: number, stepX: number, stepY: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const sx = Math.max(20, stepX), sy = Math.max(20, stepY);
  for (let row = 0, y = sy / 2; y < h + sy / 2; y += sy, row++) {
    for (let x = row % 2 ? 0 : sx / 2; x < w + sx / 2; x += sx) out.push({ x, y });
  }
  return out;
}

async function open(ctx: Parameters<typeof oneFile>[0]) {
  const f = oneFile(ctx);
  const P = await import('./_pdf');
  const doc = await P.loadDoc(f);
  const pages = [...new Set(pagesOrAll(ctx.opt.pages, doc.getPageCount()))];
  return { f, P, doc, pages };
}

export default defineTool({
  id: 'pdf-layout', name: 'PDF Page Layout', category: 'pdf', icon: 'LayoutTemplate',
  description: 'Crop, add margins, resize, number, stamp and watermark PDF pages.',
  keywords: ['pdf', 'stamp', 'header', 'footer', 'watermark'],
  modes: [
    { id: 'pdf-trim-margins', name: 'Trim edges', description: 'Cut the same amount off the edges of many pages at once. To choose the area by dragging on the page, use Crop in PDF Studio.', keywords: ['trim', 'cut', 'crop', 'margins', 'batch'],
      inputs: [pdf],
      options: [...sideOpts(10, 0), pagesOpt],
      help: {
        summary: 'Cuts the same amount off the top, right, bottom and left of every page, or of the pages you list. Use it to remove scanner borders or wide margins from a whole document in one go.',
        example: { input: 'An A4 page (210 x 297 mm) with 10 mm on every side', output: 'A page of 190 x 277 mm' },
        notes: [
          'Amounts are measured on the page as you see it, so Top is the top even on a rotated page.',
          'Trimming hides the cut area but does not delete it: the content is still stored in the file and other software can bring it back. To remove something sensitive, use Redact in PDF Studio.',
          'Each run trims from what is currently visible, so running the tool twice trims twice.',
          'The values must leave part of the page, or you get an error.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { f, P, doc, pages } = await open(ctx);
        const cut = sides(ctx.opt);
        for (const i of pages) {
          const page = doc.getPage(i);
          const b = cropBox(page.getCropBox(), visualToRawSides(cut, page.getRotation().angle));
          P.setBox(page, b.x, b.y, b.width, b.height);
        }
        return P.pdfOut(doc, rename(f.name, '-cropped', 'pdf'));
      } },

    { id: 'pdf-margins', name: 'Margins', description: 'Add white space around pages.', keywords: ['padding', 'border', 'whitespace'],
      inputs: [pdf],
      options: [
        ...sideOpts(15, 0),
        { id: 'how', label: 'Make room by', kind: 'select', default: 'grow', choices: [{ value: 'grow', label: 'Making the page larger' }, { value: 'shrink', label: 'Shrinking the content (page size stays)' }] },
        pagesOpt,
      ],
      help: {
        summary: 'Adds blank space around the pages, either by making the page larger or by shrinking the content to make room on the same paper size. Use it to leave room for binding, hole punching or handwritten notes.',
        example: { input: 'An A4 page with 15 mm on every side, Making the page larger', output: 'A page of 240 x 327 mm with the content unchanged in the middle' },
        notes: [
          'Shrinking keeps the page size and the proportions of the content, so with unequal margins the content is centred in the space that is left.',
          'When content is shrunk, comments, links and form fields move and scale with it.',
          'The added space is empty, not painted. On a page with a coloured background it shows as white.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { f, P, doc, pages } = await open(ctx);
        const add = sides(ctx.opt);
        for (const i of pages) {
          const page = doc.getPage(i);
          const m = visualToRawSides(add, page.getRotation().angle);
          const b = page.getCropBox();
          if (ctx.opt.how === 'grow') { P.setBox(page, b.x - m.left, b.y - m.bottom, b.width + m.left + m.right, b.height + m.top + m.bottom); continue; }
          const iw = b.width - m.left - m.right, ih = b.height - m.top - m.bottom;
          if (iw < 10 || ih < 10) throw new Error('The margins are larger than the page. Use smaller values.');
          const { s, dx, dy } = fitInto(b.width, b.height, iw, ih);
          P.transformPage(page, s, b.x + m.left + dx - b.x * s, b.y + m.bottom + dy - b.y * s);
          P.setBox(page, b.x, b.y, b.width, b.height);
        }
        return P.pdfOut(doc, rename(f.name, '-margins', 'pdf'));
      } },

    { id: 'pdf-resize', name: 'Resize pages', description: 'Change the paper size, for example Letter to A4.', keywords: ['paper size', 'a4', 'letter', 'scale'],
      inputs: [pdf],
      options: [
        { id: 'size', label: 'Page size', kind: 'select', default: 'A4', choices: [...SIZE_CHOICES, { value: 'custom', label: 'Custom' }] },
        { id: 'width', label: 'Width', kind: 'number', default: 210, min: 10, max: 5000, unit: 'mm', showIf: (o) => o.size === 'custom' },
        { id: 'height', label: 'Height', kind: 'number', default: 297, min: 10, max: 5000, unit: 'mm', showIf: (o) => o.size === 'custom' },
        { id: 'orient', label: 'Orientation', kind: 'select', default: 'keep', choices: [{ value: 'keep', label: 'Same as each page' }, { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }] },
        { id: 'scale', label: 'Scale content to fit', kind: 'toggle', default: true, help: 'When off, content keeps its size and is centred on the new page.' },
        pagesOpt,
      ],
      help: {
        summary: 'Changes the paper size of the pages, for example from US Letter to A4, either scaling the content to fit or keeping it at its size and centring it.',
        example: { input: 'A US Letter page (216 x 279 mm) to A4, Scale content to fit on', output: 'An A4 page (210 x 297 mm) with the content at 97% of its size and a blank band above and below' },
        notes: [
          'Content keeps its proportions. When the new page has a different shape, blank bands appear on two sides.',
          'With Same as each page, portrait pages stay portrait and landscape pages stay landscape.',
          'With Scale content to fit off, content larger than the new page is cut off at the edges.',
          'Text and line drawings stay sharp at any size. Pictures are stretched, so a large increase can make them look soft.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { f, P, doc, pages } = await open(ctx);
        const [a, b] = ctx.opt.size === 'custom' ? [Number(ctx.opt.width) * MM, Number(ctx.opt.height) * MM] : PAGE_SIZES[ctx.opt.size];
        if (!(a > 0 && b > 0)) throw new Idle('Enter a width and height');
        const short = Math.min(a, b), long = Math.max(a, b);
        for (const i of pages) {
          const page = doc.getPage(i);
          const v = P.pageView(page);
          const landscape = ctx.opt.orient === 'keep' ? v.vw > v.vh : ctx.opt.orient === 'landscape';
          const [vtw, vth] = landscape ? [long, short] : [short, long];
          const [tw, th] = v.rot === 90 || v.rot === 270 ? [vth, vtw] : [vtw, vth];
          const { s, dx, dy } = fitInto(v.w, v.h, tw, th, !!ctx.opt.scale);
          P.transformPage(page, s, 0, 0);
          P.setBox(page, v.x * s - dx, v.y * s - dy, tw, th);
        }
        return P.pdfOut(doc, rename(f.name, `-${String(ctx.opt.size).toLowerCase()}`, 'pdf'));
      } },

    { id: 'pdf-page-numbers', name: 'Page numbers', description: 'Print a number on each page.', keywords: ['numbering', 'paginate'],
      inputs: [pdf],
      options: [
        { id: 'format', label: 'Format', kind: 'select', default: '{page}', choices: [{ value: '{page}', label: '1' }, { value: 'Page {page}', label: 'Page 1' }, { value: '{page} / {pages}', label: '1 / 12' }, { value: 'Page {page} of {pages}', label: 'Page 1 of 12' }, { value: '- {page} -', label: '- 1 -' }, { value: '{roman}', label: 'i, ii, iii' }, { value: 'custom', label: 'Custom' }] },
        { id: 'custom', label: 'Custom text', kind: 'text', default: '{page} of {pages}', help: 'Use {page}, {pages} and {roman}.', showIf: (o) => o.format === 'custom' },
        { id: 'start', label: 'First number', kind: 'number', default: 1, min: 0, step: 1, help: 'The number printed on the first numbered page.' },
        { id: 'from', label: 'Start numbering on page', kind: 'number', default: 1, min: 1, step: 1, help: 'Earlier pages, such as a cover, get no number.' },
        ...styleOpts('bottom-center'),
      ],
      help: {
        summary: 'Prints a page number on every page, in the format, position and style you choose.',
        steps: [
          'Choose a format, or Custom to write your own with {page} for the number, {pages} for the last number and {roman} for lower-case Roman numerals.',
          'To leave a cover or contents pages without a number, set Start numbering on page to the first page that should carry one.',
          'Set First number if the count should begin at something other than 1.',
        ],
        example: { input: 'A 12-page PDF, format "Page 1 of 12", Start numbering on page 3', output: 'Pages 1 and 2 carry no number, page 3 reads "Page 1 of 10" and the last page "Page 10 of 10"' },
        notes: [
          'The number is drawn on top of the page. It does not replace a number that is already printed there, and running the tool twice prints two numbers.',
          '{ROMAN} gives upper-case Roman numerals.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { f, P, doc } = await open(ctx);
        const total = doc.getPageCount();
        const from = Math.max(1, Math.floor(Number(ctx.opt.from) || 1)), start = Math.floor(Number(ctx.opt.start) || 0);
        if (from > total) throw new Error(`Numbering starts on page ${from}, but the document has ${total} pages.`);
        const tpl = ctx.opt.format === 'custom' ? String(ctx.opt.custom ?? '') : String(ctx.opt.format);
        const font = await P.embedFontFor(doc, ctx.opt.font, [tpl]);
        const last = total - from + start;
        for (let i = from - 1; i < total; i++) {
          P.stamp(doc.getPage(i), fillTemplate(tpl, { page: i - (from - 1) + start, pages: last }), ctx.opt.position, Number(ctx.opt.margin) * MM,
            { font, size: Number(ctx.opt.size), color: ctx.opt.color });
        }
        return P.pdfOut(doc, rename(f.name, '-numbered', 'pdf'));
      } },

    { id: 'pdf-header-footer', name: 'Header and footer', description: 'Print text at the top and bottom of each page.',
      inputs: [pdf],
      options: [
        { id: 'hl', label: 'Header left', kind: 'text', default: '{file}' },
        { id: 'hc', label: 'Header centre', kind: 'text', default: '' },
        { id: 'hr', label: 'Header right', kind: 'text', default: '{date}' },
        { id: 'fl', label: 'Footer left', kind: 'text', default: '' },
        { id: 'fc', label: 'Footer centre', kind: 'text', default: 'Page {page} of {pages}', help: 'Use {page}, {pages}, {roman}, {date} and {file} in any box.' },
        { id: 'fr', label: 'Footer right', kind: 'text', default: '' },
        { id: 'skipFirst', label: 'Skip the first page', kind: 'toggle' },
        { id: 'line', label: 'Draw a thin rule under the header and over the footer', kind: 'toggle' },
        ...styleOpts('bottom-center', 9).slice(1),
        pagesOpt,
      ],
      help: {
        summary: 'Prints up to six pieces of text on each page: left, centre and right at the top, and the same at the bottom. Use it for a document title, a date, the file name or "Page x of y".',
        steps: [
          'Type text into the boxes for the positions you want and empty the others.',
          'Use placeholders that are filled in for each page: {page}, {pages}, {roman}, {date} and {file}.',
        ],
        example: { input: 'Footer centre: Page {page} of {pages}', output: 'Page 3 of 12', note: 'On the third page of a 12-page PDF.' },
        notes: [
          '{date} is today\'s date written year-month-day, for example 2026-03-09. {file} is the file name without .pdf.',
          '{page} is the page\'s real position in the document, also when you stamp only some pages or skip the first.',
          'Long text is not wrapped or shortened, so the left, centre and right pieces can run into each other. The text is drawn over whatever is already on the page.',
          'Distance from edge applies to the header and the footer alike.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { f, P, doc, pages } = await open(ctx);
        const font = await P.embedFontFor(doc, ctx.opt.font, [...['hl', 'hc', 'hr', 'fl', 'fc', 'fr'].map((k) => String(ctx.opt[k] ?? '')), f.name]);
        const total = doc.getPageCount();
        const style = { font, size: Number(ctx.opt.size), color: ctx.opt.color };
        const margin = Number(ctx.opt.margin) * MM;
        const date = formatDate(new Date(), 'iso'), file = f.name.replace(/\.pdf$/i, '');
        const slots: [string, string][] = [['hl', 'top-left'], ['hc', 'top-center'], ['hr', 'top-right'], ['fl', 'bottom-left'], ['fc', 'bottom-center'], ['fr', 'bottom-right']];
        if (!slots.some(([k]) => String(ctx.opt[k] ?? '').trim())) throw new Idle('Enter some header or footer text');
        const [r, g, b] = (await import('./_pages')).hexToRgb01(ctx.opt.color);
        for (const i of pages) {
          if (ctx.opt.skipFirst && i === 0) continue;
          const page = doc.getPage(i);
          let top = false, bottom = false;
          for (const [k, pos] of slots) {
            const t = fillTemplate(String(ctx.opt[k] ?? ''), { page: i + 1, pages: total, date, file });
            if (!t.trim()) continue;
            if (pos.startsWith('top')) top = true; else bottom = true;
            P.stamp(page, t, pos, margin, style);
          }
          if (ctx.opt.line) {
            const v = P.pageView(page);
            const rule = (vy: number) => page.drawLine({ start: v.toRaw(margin, vy), end: v.toRaw(v.vw - margin, vy), thickness: 0.5, color: P.lib.rgb(r, g, b) });
            if (top) rule(v.vh - margin - style.size * 0.72 - style.size * 0.6);
            if (bottom) rule(margin + style.size * 1.3);
          }
        }
        return P.pdfOut(doc, rename(f.name, '-header-footer', 'pdf'));
      } },

    { id: 'pdf-add-date', name: 'Date stamp', description: 'Print a date on each page.', keywords: ['timestamp', 'today'],
      inputs: [pdf],
      options: [
        { id: 'date', label: 'Date', kind: 'date', help: 'Leave empty for today.' },
        { id: 'format', label: 'Format', kind: 'select', default: 'long', choices: DATE_FORMATS },
        { id: 'prefix', label: 'Text before the date', kind: 'text', default: '', placeholder: 'Received: ' },
        ...styleOpts('top-right'),
        pagesOpt,
      ],
      help: {
        summary: 'Prints a date on each page or on the pages you list, with optional text in front such as "Received: ".',
        example: { input: 'Date 9 March 2026, format "9 March 2026", text before the date "Received: "', output: 'Received: 9 March 2026' },
        notes: [
          'With no date chosen, today\'s date on this device is used.',
          'Month names are in English.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { f, P, doc, pages } = await open(ctx);
        const label = `${ctx.opt.prefix ?? ''}${formatDate(parseDateOpt(ctx.opt.date), ctx.opt.format)}`;
        const font = await P.embedFontFor(doc, ctx.opt.font, [label]);
        for (const i of pages) P.stamp(doc.getPage(i), label, ctx.opt.position, Number(ctx.opt.margin) * MM, { font, size: Number(ctx.opt.size), color: ctx.opt.color });
        return P.pdfOut(doc, rename(f.name, '-dated', 'pdf'));
      } },

    { id: 'pdf-bates', name: 'Bates numbering', description: 'Stamp a sequential identifier on every page, as used for legal documents.', keywords: ['legal', 'stamp', 'sequence'],
      inputs: [pdf],
      options: [
        { id: 'prefix', label: 'Prefix', kind: 'text', default: 'DOC-' },
        { id: 'start', label: 'First number', kind: 'number', default: 1, min: 0, step: 1 },
        { id: 'digits', label: 'Digits', kind: 'number', default: 6, min: 1, max: 12, step: 1, help: 'Numbers are padded with leading zeros to this length, so 6 turns 42 into 000042.' },
        { id: 'suffix', label: 'Suffix', kind: 'text', default: '' },
        ...styleOpts('bottom-right'),
      ],
      help: {
        summary: 'Stamps every page with a running identifier made of a prefix, a number padded with zeros and a suffix. Bates numbering is used in legal and audit work so that any single page can be cited exactly.',
        example: { input: 'Prefix DOC-, first number 1, 6 digits, on a 3-page PDF', output: 'DOC-000001, DOC-000002, DOC-000003', note: 'The Range tab then says the next document starts at 4.' },
        notes: [
          'Every page is stamped; there is no page selection.',
          'To continue a sequence across files, set First number to the "Next document starts at" value from the previous file.',
          'A number with more digits than the setting is printed in full, not cut.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { f, P, doc } = await open(ctx);
        const font = await P.embedFontFor(doc, ctx.opt.font, [String(ctx.opt.prefix ?? ''), String(ctx.opt.suffix ?? '')]);
        const start = Math.max(0, Math.floor(Number(ctx.opt.start) || 0)), total = doc.getPageCount();
        const label = (n: number) => batesLabel(String(ctx.opt.prefix ?? ''), n, Number(ctx.opt.digits) || 6, String(ctx.opt.suffix ?? ''));
        for (let i = 0; i < total; i++) P.stamp(doc.getPage(i), label(start + i), ctx.opt.position, Number(ctx.opt.margin) * MM, { font, size: Number(ctx.opt.size), color: ctx.opt.color });
        return { kind: 'multi', parts: [
          { title: 'PDF', output: await P.pdfOut(doc, rename(f.name, '-bates', 'pdf')) },
          { title: 'Range', output: { kind: 'kv', rows: [{ label: 'First', value: label(start) }, { label: 'Last', value: label(start + total - 1) }, { label: 'Next document starts at', value: String(start + total) }] } },
        ] };
      } },

    { id: 'pdf-watermark', name: 'Watermark', description: 'Put text or an image across pages.', keywords: ['stamp', 'confidential', 'draft', 'logo'],
      inputs: [pdf, { id: 'image', kind: 'file', accept: 'image/*', label: 'Watermark image (optional)', hint: 'Leave empty to use the text below' }],
      options: [
        { id: 'text', label: 'Text', kind: 'text', default: 'CONFIDENTIAL', help: 'Used when no image is chosen.' },
        { id: 'font', label: 'Font', kind: 'select', default: 'helvetica-bold', choices: FONTS },
        { id: 'size', label: 'Text size', kind: 'number', default: 64, min: 6, max: 400, unit: 'pt' },
        { id: 'color', label: 'Text colour', kind: 'color', default: '#cc0000' },
        { id: 'imageWidth', label: 'Image width', kind: 'range', default: 40, min: 5, max: 100, unit: '% of page width', help: 'Used only when a watermark image is added.' },
        { id: 'opacity', label: 'Opacity', kind: 'range', default: 20, min: 2, max: 100, unit: '%' },
        { id: 'angle', label: 'Rotation', kind: 'range', default: 45, min: -90, max: 90, step: 5, unit: '°' },
        { id: 'tiled', label: 'Repeat across the page', kind: 'toggle', help: 'Off places one watermark in the centre of the page.' },
        { id: 'layer', label: 'Place', kind: 'select', default: 'over', choices: [{ value: 'over', label: 'On top of the page content' }, { value: 'behind', label: 'Behind the page content' }],
          help: 'Behind keeps text fully readable. On scans and pages with a solid background the content covers it, so use on top for those.' },
        pagesOpt,
      ],
      help: {
        summary: 'Puts text such as CONFIDENTIAL or DRAFT, or an image such as a logo, across each page: once in the centre, or repeated over the whole page.',
        steps: [
          'Type the text, or add an image to use that instead.',
          'Set the opacity and rotation, and turn on Repeat across the page to tile it.',
          'Choose whether it sits on top of the page content or behind it.',
        ],
        notes: [
          'When an image is added, the text and its font, size and colour are ignored. Without an image, Image width is ignored.',
          'PNG and JPEG images are used as they are, so a PNG keeps its transparency. Other image types are converted to PNG first.',
          'Behind the page content suits pages with a clear background. A scan is one large picture that covers anything placed behind it, so use On top for scans.',
          'A watermark is ordinary page content. It discourages casual reuse but can be removed with a PDF editor.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { f, P, doc, pages } = await open(ctx);
        const imgFile = ctx.files.image?.[0];
        const text = String(ctx.opt.text ?? '');
        if (!imgFile && !text.trim()) throw new Idle('Enter watermark text or choose an image');
        const opacity = Math.min(1, Math.max(0.02, Number(ctx.opt.opacity) / 100));
        const angle = Number(ctx.opt.angle) || 0, rad = (angle * Math.PI) / 180;
        const size = Number(ctx.opt.size) || 64;
        const img = imgFile ? await P.embedImage(doc, imgFile) : null;
        const font = img ? null : await P.embedFontFor(doc, ctx.opt.font, [text]);
        const tw = font ? P.textWidth(font, text, size) : 0;
        for (const i of pages) {
          const page = doc.getPage(i);
          const v = P.pageView(page);
          const w = img ? v.vw * Number(ctx.opt.imageWidth) / 100 : tw;
          const h = img ? w * img.height / img.width : size * 0.72;
          // Rotating about the bottom-left corner moves the centre, so start from where the corner must be.
          const corner = (cx: number, cy: number) => ({ x: cx - (w / 2) * Math.cos(rad) + (h / 2) * Math.sin(rad), y: cy - (w / 2) * Math.sin(rad) - (h / 2) * Math.cos(rad) });
          const centres = ctx.opt.tiled ? tileCentres(v.vw, v.vh, w * 1.35 + 30, Math.max(h * 2.5, Math.abs(Math.sin(rad)) * w * 0.9 + h + 40)) : [{ x: v.vw / 2, y: v.vh / 2 }];
          const draw = () => {
            for (const c of centres) {
              const p = corner(c.x, c.y);
              if (img) P.drawImageV(page, img, p.x, p.y, w, h, { opacity, angle });
              else P.drawTextV(page, text, p.x, p.y, { font: font!, size, color: ctx.opt.color, opacity, angle });
            }
          };
          if (ctx.opt.layer === 'behind') P.drawBehind(page, draw); else draw();
        }
        return P.pdfOut(doc, rename(f.name, '-watermarked', 'pdf'));
      } },

    { id: 'pdf-flatten', name: 'Flatten', description: 'Turn form fields and annotations into fixed page content. Text stays selectable; whole pages can be turned into images when asked.', keywords: ['forms', 'fields', 'annotations', 'comments', 'highlights', 'rasterize'],
      inputs: [pdf],
      options: [
        { id: 'how', label: 'Flatten', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'Form fields and annotations (text stays selectable)' }, { value: 'forms', label: 'Form fields only' }, { value: 'annots', label: 'Annotations only (highlights, notes, ink, stamps)' }, { value: 'raster', label: 'Everything, as page images' }],
          help: 'Page images also fix layers and annotations that carry no drawing of their own, but text can no longer be selected.' },
        { id: 'dpi', label: 'Image resolution', kind: 'number', default: 150, min: 50, max: 400, step: 10, unit: 'DPI', help: 'Higher is sharper and gives a larger file. 150 suits reading on screen, 300 suits print.', showIf: (o) => o.how === 'raster' },
      ],
      help: {
        summary: 'Makes filled-in form fields and annotations (comments, highlights, drawings, stamps) a fixed part of the page, so they can no longer be edited and look the same in every reader. Use it before sending a completed form or a marked-up document as final.',
        notes: [
          'The first three choices keep the page text selectable and sharp. Links stay working links.',
          'Everything, as page images replaces each page with a JPEG picture at the chosen resolution. Text can no longer be selected or searched, links, bookmarks and form fields are lost, and the file is often larger.',
          'An annotation that stores no picture of itself cannot be drawn in place and stays an annotation; the Summary counts these. Use page images to fix them in place.',
          'Hidden annotations and pop-up note windows are removed, not drawn.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        if (ctx.opt.how === 'raster') {
          const J = await import('./_pdfjs');
          const view = await J.openPdf(f);
          const out = [];
          const scale = Math.min(400, Math.max(50, Number(ctx.opt.dpi) || 150)) / 72;
          for (let i = 1; i <= view.numPages; i++) {
            ctx.signal.throwIfAborted();
            const page = await view.getPage(i);
            const vp = page.getViewport({ scale: 1 });
            out.push({ canvas: await J.renderPage(page, scale), width: vp.width, height: vp.height });
          }
          await J.closePdf(view);
          return P.pdfOut(await P.pdfFromCanvases(out, 'jpg', 0.9), rename(f.name, '-flattened', 'pdf'));
        }
        const doc = await P.loadDoc(f);
        const how = String(ctx.opt.how ?? 'all');
        let fields = 0;
        if (how !== 'annots') {
          const form = doc.getForm();
          fields = form.getFields().length;
          if (!fields && how === 'forms') throw new Error('This PDF has no form fields. Choose "Form fields and annotations" or "Everything, as page images".');
          if (fields) { try { form.flatten(); } catch { throw new Error('These form fields could not be flattened. Choose "Everything, as page images" instead.'); } }
        }
        const notes = how !== 'forms' ? P.flattenAnnotations(doc) : { flattened: 0, removed: 0, kept: 0 };
        if (!fields && !notes.flattened && !notes.removed) {
          throw new Error(notes.kept ? `The ${notes.kept} annotation${notes.kept === 1 ? '' : 's'} in this PDF carry no drawing of their own, so they cannot be flattened as they are. Choose "Everything, as page images".` : 'This PDF has no form fields or annotations to flatten.');
        }
        return { kind: 'multi', parts: [
          { title: 'PDF', output: await P.pdfOut(doc, rename(f.name, '-flattened', 'pdf')) },
          { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Form fields flattened', value: String(fields) }, { label: 'Annotations flattened', value: String(notes.flattened) },
            { label: 'Hidden annotations and pop-ups removed', value: String(notes.removed) },
            { label: 'Annotations kept', value: String(notes.kept), hint: notes.kept ? 'These have no drawing stored in the file. Use page images to fix them in place.' : undefined }] } },
        ] };
      } },
  ],
});
