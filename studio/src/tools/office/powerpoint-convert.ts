import { pptxToPdfMode } from '~/tools/pdf/convert';
import { defineTool, Idle, type Output, type RunContext } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { ACCEPT, MIME, blobOf, fileOut } from './_ooxml';
import type { SlideContent } from './_pptx';

const PPTX_IN = { id: 'file', kind: 'file' as const, accept: ACCEPT.pptx, label: 'Presentation (.pptx)' };
const THEME_OPTS = async () => (await import('./_pptxBuild'));
const THEMES = [
  { value: 'clean', label: 'Clean (white, blue accent)' }, { value: 'dark', label: 'Dark (charcoal, cyan accent)' }, { value: 'slate', label: 'Slate (light grey, teal accent)' },
  { value: 'warm', label: 'Warm (cream, orange accent, serif titles)' }, { value: 'ocean', label: 'Ocean (deep blue, amber accent)' }, { value: 'mono', label: 'Mono (black on white)' }];
const RATIOS = [{ value: '16:9', label: 'Widescreen 16:9' }, { value: '4:3', label: 'Standard 4:3' }];
const SLIDES_OPT = { id: 'slides', label: 'Slides', kind: 'text' as const, default: '', placeholder: 'all', help: 'Leave empty for every slide, or list them: 1-3, 7, 10- (10 to the end), odd, even, last.' };

async function pick(spec: unknown, total: number): Promise<number[]> {
  const { pagesOrAll } = await import('~/tools/pdf/_pages');
  try { return pagesOrAll(String(spec ?? ''), total); } catch (e) { throw new Error((e as Error).message.replace(/\bpages\b/g, 'slides').replace(/\bpage\b/g, 'slide').replace(/\bPages\b/g, 'Slides').replace(/\bPage\b/g, 'Slide')); }
}
async function contents(ctx: RunContext): Promise<{ file: File; slides: SlideContent[] }> {
  const file = oneFile(ctx);
  const P = await import('./_pptx');
  const deck = await P.openDeck(file);
  if (!deck.slides.length) throw new Error('This presentation has no slides.');
  return { file, slides: await P.readSlides(deck) };
}

/** Slides as an indented outline: a title line, then bullets indented two spaces per level. */
export function toOutline(slides: SlideContent[], o: { numbers: boolean; notes: boolean; hidden: boolean; tables: boolean }): string {
  const out: string[] = [];
  let n = 0;
  for (const s of slides) {
    if (s.hidden && !o.hidden) continue;
    n++;
    out.push(`${o.numbers ? `${s.index + 1}. ` : ''}${s.title || `Slide ${s.index + 1}`}`);
    for (const p of s.paras) for (const line of p.text.split('\n')) if (line.trim()) out.push(`${'  '.repeat(p.level + 1)}- ${line.trim()}`);
    if (o.tables) for (const t of s.tables) for (const row of t) out.push(`  - ${row.map((c) => c.replace(/\s+/g, ' ')).join(' | ')}`);
    if (o.notes && s.notes.trim()) for (const line of s.notes.split('\n')) if (line.trim()) out.push(`  Notes: ${line.trim()}`);
    out.push('');
  }
  if (!n) throw new Error('Every slide in this presentation is hidden. Turn on "Include hidden slides".');
  return out.join('\n').trimEnd() + '\n';
}

const mdEsc = (s: string) => s.replace(/([\\`*_{}[\]<>#|])/g, '\\$1');
const mdCell = (s: string) => mdEsc(s).replace(/\n+/g, '<br>');
/** Slides as Markdown: one heading per slide, bullets as nested lists, tables as pipe tables. */
export function toMarkdown(slides: SlideContent[], o: { level: number; notes: boolean; hidden: boolean; images: boolean; marker: string }): string {
  const out: string[] = [];
  const h = '#'.repeat(Math.min(6, Math.max(1, o.level)));
  for (const s of slides) {
    if (s.hidden && !o.hidden) continue;
    out.push(`${h} ${mdEsc(s.title || `Slide ${s.index + 1}`)}`, '');
    let inList = false, k = 0;
    for (const p of s.paras) {
      const text = mdEsc(p.text.trim()).replace(/\n/g, '  \n');
      if (p.bullet) { out.push(`${'  '.repeat(p.level)}${p.numbered ? `${++k}.` : '-'} ${text.replace(/\n/g, `\n${'  '.repeat(p.level + 1)}`)}`); inList = true; }
      else { if (inList) out.push(''); out.push(text, ''); inList = false; k = 0; }
    }
    if (inList) out.push('');
    for (const t of s.tables) {
      if (!t.length) continue;
      const cols = Math.max(...t.map((r) => r.length));
      const row = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => mdCell(r[i] ?? '')).join(' | ')} |`;
      out.push(row(t[0]), `|${' --- |'.repeat(cols)}`, ...t.slice(1).map(row), '');
    }
    if (o.images) for (const img of [...new Set(s.images)]) out.push(`![](media/${img.split('/').pop()})`, '');
    if (o.notes && s.notes.trim()) out.push(`${o.marker} ${s.notes.trim().replace(/\n{2,}/g, '\n').replace(/\n/g, '  \n')}`, '');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

export interface NoteEntry { n: number; title: string; notes: string }
export const notesOf = (slides: SlideContent[], withEmpty: boolean): NoteEntry[] =>
  slides.map((s) => ({ n: s.index + 1, title: s.title, notes: s.notes.trim() })).filter((e) => withEmpty || e.notes);

export async function notesDocx(entries: NoteEntry[], deckName: string): Promise<Blob> {
  const D = await import('docx');
  const children: InstanceType<typeof D.Paragraph>[] = [new D.Paragraph({ text: `Speaker notes: ${deckName}`, heading: D.HeadingLevel.TITLE })];
  for (const e of entries) {
    children.push(new D.Paragraph({ text: `Slide ${e.n}${e.title ? `: ${e.title}` : ''}`, heading: D.HeadingLevel.HEADING_2, spacing: { before: 280, after: 80 } }));
    if (!e.notes) children.push(new D.Paragraph({ children: [new D.TextRun({ text: '(no notes)', italics: true, color: '808080' })] }));
    for (const line of e.notes.split('\n')) if (line.trim()) children.push(new D.Paragraph({ text: line.trim(), spacing: { after: 100 } }));
  }
  const doc = new D.Document({ title: `Speaker notes: ${deckName}`, sections: [{ children }] });
  return blobOf(new Uint8Array(await (await D.Packer.toBlob(doc)).arrayBuffer()), MIME.docx);
}

/** A picture file as something pptxgenjs can embed: PNG, JPEG and GIF as they are, anything else redrawn as PNG. */
async function slideImage(f: File): Promise<{ data: string; width: number; height: number }> {
  const P = await import('./_pptx');
  const bytes = new Uint8Array(await f.arrayBuffer());
  const size = P.imageSize(bytes);
  if (size && ['png', 'jpg', 'gif'].includes(size.type) && size.width && size.height) return { data: `image/${size.type === 'jpg' ? 'jpeg' : size.type};base64,${P.toBase64(bytes)}`, width: size.width, height: size.height };
  try {
    const { fileToCanvas, canvasBlob } = await import('~/tools/_shared/image');
    const { canvas } = await fileToCanvas(f);
    const png = new Uint8Array(await (await canvasBlob(canvas, 'png')).arrayBuffer());
    return { data: `image/png;base64,${P.toBase64(png)}`, width: canvas.width, height: canvas.height };
  } catch { throw new Error(`"${f.name}" could not be read as a picture. Use PNG, JPEG, GIF, WebP or BMP files.`); }
}

async function deckFromText(ctx: RunContext, from: 'markdown' | 'outline'): Promise<Output> {
  const extra = ctx.files.images ?? [];
  const mdFile = extra.find((f) => /\.(md|markdown|txt)$/i.test(f.name));
  const src = (ctx.input.src ?? '').trim() ? ctx.input.src : mdFile ? await mdFile.text() : '';
  if (!src.trim()) throw new Idle();
  const B = await THEME_OPTS();
  const marker = String(ctx.opt.marker ?? 'Notes:');
  const slides = from === 'markdown' ? await B.markdownToSlides(src, { splitLevel: Number(ctx.opt.split) || 2, notesMarker: marker }) : B.outlineToSlides(src, marker);
  if (!slides.length) throw new Error(from === 'markdown' ? 'No slides were found. Start each slide with a heading, for example "## Title".' : 'No slides were found. Write each slide title on its own line, without indentation.');
  const r = await B.buildDeck(slides, {
    theme: String(ctx.opt.theme), ratio: ctx.opt.ratio === '4:3' ? '4:3' : '16:9', slideNumbers: !!ctx.opt.numbers, title: slides[0].title || undefined,
    image: B.imageResolver(extra.filter((f) => f !== mdFile), !!ctx.opt.fetch),
  });
  const name = (mdFile && !(ctx.input.src ?? '').trim() ? rename(mdFile.name, '', 'pptx') : `${(slides[0].title || 'slides').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'slides'}.pptx`);
  const rows = [{ label: 'Slides', value: String(r.slides) }, { label: 'With speaker notes', value: String(slides.filter((s) => s.notes).length) }];
  if (r.missingImages.length) rows.push({ label: 'Pictures not found', value: r.missingImages.join(', ') });
  if (r.crowded.length) rows.push({ label: 'Crowded slides (text shrunk)', value: r.crowded.join(', ') });
  return fileOut({ blob: blobOf(r.bytes, MIME.pptx), filename: name }, rows, 'Presentation');
}

const BUILD_OPTIONS = [
  { id: 'theme', label: 'Theme', kind: 'select' as const, default: 'clean', choices: THEMES },
  { id: 'ratio', label: 'Slide size', kind: 'select' as const, default: '16:9', choices: RATIOS },
  { id: 'numbers', label: 'Slide numbers', kind: 'toggle' as const, default: true },
  { id: 'marker', label: 'Speaker notes marker', kind: 'text' as const, default: 'Notes:', help: 'A line that starts with this text becomes speaker notes instead of slide content.' },
];

export default defineTool({
  id: 'powerpoint-convert', name: 'PowerPoint Convert', category: 'office', icon: 'Presentation',
  description: 'Convert PowerPoint decks to images, PDF, video, GIF, text, Markdown and speaker notes, and build decks from Markdown, outlines, pictures and PDFs. Also converts older .ppt, OpenDocument (.odp) and Keynote presentations.',
  keywords: ['pptx', 'powerpoint', 'slides', 'deck', 'presentation', 'convert', 'keynote', 'odp', 'ppt', 'mp4', 'video', 'gif'],
  aliases: ([
    ['pptx-to-mp4', 'PowerPoint to MP4', 'pptx-to-video', { format: 'mp4' }, ['pptx to video', 'slides to video', 'ppt to mp4']],
    ['pptx-to-gif', 'PowerPoint to GIF', 'pptx-to-video', { format: 'gif' }, ['slides to gif', 'animated gif']],
    ['ppt-to-pptx', 'PPT to PPTX', 'presentation-convert', { to: 'pptx' }, ['old powerpoint', 'powerpoint 97']],
    ['ppt-to-pdf', 'PPT to PDF', 'presentation-convert', { to: 'pdf' }, []],
    ['odp-to-pptx', 'ODP to PowerPoint', 'presentation-convert', { to: 'pptx' }, ['impress', 'opendocument presentation']],
    ['odp-to-pdf', 'ODP to PDF', 'presentation-convert', { to: 'pdf' }, []],
    ['odp-to-png', 'ODP to PNG', 'presentation-convert', { to: 'png' }, ['odp to images']],
    ['pptx-to-odp', 'PowerPoint to ODP', 'presentation-convert', { to: 'odp' }, ['pptx to impress']],
    ['keynote-to-pptx', 'Keynote to PowerPoint', 'presentation-convert', { to: 'pptx' }, ['key to pptx']],
  ] as [string, string, string, Record<string, string>, string[]][]).map(([id, name, mode, opt, keywords]) => ({ id, name, mode, opt, nameOnly: true, keywords: [name.toLowerCase(), ...keywords] })),
  modes: [
    { id: 'pptx-to-images', name: 'PowerPoint to images', live: false, description: 'Save each slide as a PNG or JPG picture.', keywords: ['pptx to png', 'pptx to jpg', 'slides to images', 'export slides'],
      inputs: [PPTX_IN],
      options: [
        { id: 'format', label: 'Format', kind: 'select', default: 'png', choices: [{ value: 'png', label: 'PNG (sharp text, larger files)' }, { value: 'jpg', label: 'JPG (smaller files)' }] },
        { id: 'width', label: 'Width', kind: 'number', default: 1920, min: 320, max: 7680, step: 10, unit: 'px', help: 'The height follows from the slide shape: 1920 gives 1920 x 1080 for a 16:9 deck.' },
        { id: 'quality', label: 'JPG quality', kind: 'range', default: 90, min: 40, max: 100, unit: '%', showIf: (o) => o.format === 'jpg' },
        SLIDES_OPT,
      ],
      help: {
        summary: 'Draws each slide of a .pptx file and saves it as a picture, for use in documents, web pages or messages. The result list has a button to download all pictures as one zip file.',
        steps: ['Add the .pptx file.', 'Choose PNG or JPG and the width in pixels.', 'Press Run. Download single pictures or all of them as a zip.'],
        notes: [
          'Slides are drawn on this device by a renderer that follows the PowerPoint file format closely but is not PowerPoint. Text, pictures, shapes, tables and most charts are drawn; animations, transitions, 3D effects, some gradients and SmartArt effects are not, and a font that is not installed on this device is replaced with a similar one.',
          'For a result that matches PowerPoint exactly, export from PowerPoint itself, or use PowerPoint to PDF here with LibreOffice installed on the backend and then PDF to images in the PDF category.',
          'Only .pptx files are read. Save older .ppt files as .pptx first.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const R = await import('./_pptxPdf');
        const r = await R.renderSlides(f);
        try {
          const which = await pick(ctx.opt.slides, r.pages.length);
          const jpg = ctx.opt.format === 'jpg';
          const digits = String(r.pages.length).length;
          const files: { blob: Blob; filename: string }[] = [];
          for (const i of which) {
            ctx.signal.throwIfAborted();
            const canvas = await R.slideCanvas(r, i, Number(ctx.opt.width) || 1920);
            files.push({ blob: await R.canvasBlob(canvas, jpg ? 'image/jpeg' : 'image/png', (Number(ctx.opt.quality) || 90) / 100), filename: rename(f.name, `-slide-${String(i + 1).padStart(digits, '0')}`, jpg ? 'jpg' : 'png') });
          }
          return { kind: 'files', files };
        } finally { r.dispose(); }
      } },

    // The full PowerPoint to PDF (every engine; .ppt and .odp through LibreOffice), under this screen's id.
    { ...pptxToPdfMode, id: 'pptx-to-pdf-office', name: 'PowerPoint to PDF', live: false,
      keywords: ['pptx to pdf', 'slides to pdf', 'handout', ...(pptxToPdfMode.keywords ?? [])],
      help: { ...pptxToPdfMode.help, notes: [...(pptxToPdfMode.help?.notes ?? []),
        'Animations and transitions do not exist in a PDF; each slide appears in its final state. Hidden slides are included.'] } },

    { id: 'pptx-to-video', name: 'PowerPoint to video or GIF', live: false, usesBackendWhenAvailable: true,
      description: 'Turn a deck into an MP4 video or an animated GIF, one slide after another, with the slide timings from the deck or your own.',
      keywords: ['pptx to mp4', 'pptx to video', 'pptx to gif', 'slides to video', 'slideshow video', 'presentation video', 'export video'],
      inputs: [{ ...PPTX_IN, accept: '.pptx,.pptm,.ppsx,application/vnd.openxmlformats-officedocument.presentationml.presentation' }],
      options: [
        { id: 'format', label: 'Format', kind: 'select', default: 'mp4', choices: [{ value: 'mp4', label: 'MP4 video (H.264)' }, { value: 'gif', label: 'Animated GIF' }] },
        { id: 'timing', label: 'Slide times', kind: 'select', default: 'deck', choices: [{ value: 'deck', label: 'From the deck ("advance after"), else the time below' }, { value: 'fixed', label: 'The same for every slide' }, { value: 'list', label: 'A list of times' }] },
        { id: 'seconds', label: 'Seconds per slide', kind: 'number', default: 5, min: 0.2, max: 600, step: 0.5, unit: 's', showIf: (o) => o.timing !== 'list' },
        { id: 'list', label: 'Times', kind: 'text', default: '', placeholder: '5, 3, 8', help: 'Seconds for each slide in order, separated by commas. Slides after the end of the list use the last time.', showIf: (o) => o.timing === 'list' },
        { id: 'width', label: 'Width', kind: 'number', default: 1280, min: 160, max: 3840, step: 10, unit: 'px', help: 'The height follows from the slide shape. GIFs are best at 800 px or less.' },
        { id: 'fps', label: 'Frames per second', kind: 'number', default: 30, min: 1, max: 60, showIf: (o) => o.format !== 'gif' },
        { id: 'loop', label: 'Loop forever', kind: 'toggle', default: true, showIf: (o) => o.format === 'gif' },
        { id: 'hidden', label: 'Include hidden slides', kind: 'toggle', default: false },
        { id: 'engine', label: 'Encode with', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'This device, else the Devvy engine' }, { value: 'device', label: 'This device only' }, { value: 'engine', label: 'ffmpeg on the Devvy engine' }], showIf: (o) => o.format !== 'gif' },
      ],
      help: {
        summary: 'Makes a video or GIF of the slides, for posting where a deck cannot go. Each slide is drawn on this device and shown for its time; the "advance after" times set in PowerPoint\'s Transitions tab are used when they are there.',
        steps: ['Add the .pptx.', 'Pick MP4 or GIF and how long each slide stays.', 'Press Run, then play or download the result.'],
        notes: [
          'MP4 is encoded on this device with the browser\'s H.264 encoder (current Chrome, Edge, Safari and Firefox). When the browser has none, the drawn slides go to ffmpeg on the Devvy engine (the desktop app). GIF is always made on this device.',
          'Animations, transitions, audio and embedded videos are not included: each slide appears in its final state.',
          'Slides are drawn the same way as PowerPoint to images, so unusual fonts and effects can differ a little from PowerPoint.',
          'For .ppt, .odp or Keynote files, convert to .pptx first with "Other presentations".',
        ],
      },
      run: async (ctx) => (await import('./_pptxVideo')).runPptxToVideo(ctx) },

    { id: 'presentation-convert', name: 'Other presentations (PPT, ODP, Keynote)', live: false, usesBackendWhenAvailable: true,
      description: 'Convert older PowerPoint (.ppt), OpenDocument (.odp) and Keynote (.key) presentations to PowerPoint, ODP, PDF or slide pictures, and PowerPoint to ODP or .ppt.',
      keywords: ['ppt to pptx', 'odp to pptx', 'odp to pdf', 'pptx to odp', 'keynote to pptx', 'key to pdf', 'impress', 'libreoffice impress', 'powerpoint 97'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: '.ppt,.pps,.pot,.pptx,.pptm,.ppsx,.odp,.fodp,.otp,.key,application/vnd.ms-powerpoint,application/vnd.oasis.opendocument.presentation', label: 'Presentation (.ppt, .odp, .key or .pptx)' }],
      options: [{ id: 'to', label: 'To', kind: 'select', default: 'pptx', choices: [{ value: 'pptx', label: 'PowerPoint (.pptx)' }, { value: 'odp', label: 'OpenDocument (.odp)' }, { value: 'ppt', label: 'PowerPoint 97-2003 (.ppt)' }, { value: 'pdf', label: 'PDF' }, { value: 'png', label: 'PNG pictures' }, { value: 'jpg', label: 'JPEG pictures' }] }],
      help: {
        summary: 'Converts between presentation formats: PowerPoint 97-2003 (.ppt), LibreOffice and Google Slides exports (.odp), Keynote (.key) and PowerPoint (.pptx).',
        notes: [
          'Changing the format of a presentation needs LibreOffice on the Devvy engine (the desktop app). Without it nothing is converted and the result says what is missing.',
          'Without LibreOffice, .pptx files can still become PDF or pictures on this device, and a Keynote file gives the preview saved inside it (often only the first slide).',
          'LibreOffice keeps text, pictures, tables, shapes and notes closely. Some animations, SmartArt and Keynote effects change.',
        ],
      },
      run: async (ctx) => (await import('./_slidesConvert')).runPresentationConvert(ctx) },

    { id: 'pptx-to-text', name: 'PowerPoint to text outline', description: 'The titles and bullet text of every slide as an indented outline.', keywords: ['pptx to txt', 'extract text', 'outline', 'slides text'],
      inputs: [PPTX_IN],
      options: [
        { id: 'numbers', label: 'Number the slides', kind: 'toggle', default: true },
        { id: 'notes', label: 'Include speaker notes', kind: 'toggle', default: false },
        { id: 'tables', label: 'Include table text', kind: 'toggle', default: true },
        { id: 'hidden', label: 'Include hidden slides', kind: 'toggle', default: true },
      ],
      help: {
        summary: 'Reads the text of a .pptx deck and writes it as a plain outline: one line per slide title, with the slide\'s text indented below it. Use it to review, translate or reuse the wording of a deck.',
        example: { input: 'A deck with the slide "Plan" holding the bullets "Build" and, one level in, "Test"', output: '1. Plan\n  - Build\n    - Test' },
        notes: [
          'Text is read from the file itself, so the result is exact; nothing is recognised from pictures. Text inside pictures, charts and SmartArt diagrams is not included.',
          'A slide without a title placeholder is listed by its first short line, or as "Slide N".',
          'The outline can be turned back into a deck with "Outline to PowerPoint"; lines that begin with "Notes:" become speaker notes there.',
        ],
      },
      run: async (ctx) => {
        const { file, slides } = await contents(ctx);
        return { kind: 'code', language: 'plaintext', filename: rename(file.name, '-outline', 'txt'), value: toOutline(slides, { numbers: !!ctx.opt.numbers, notes: !!ctx.opt.notes, hidden: !!ctx.opt.hidden, tables: !!ctx.opt.tables }) };
      } },

    { id: 'pptx-to-markdown', name: 'PowerPoint to Markdown', description: 'Slides as Markdown: a heading per slide, lists, tables and picture references.', keywords: ['pptx to md', 'slides to markdown'],
      inputs: [PPTX_IN],
      options: [
        { id: 'level', label: 'Heading level for slide titles', kind: 'select', default: '2', choices: [{ value: '1', label: '# (level 1)' }, { value: '2', label: '## (level 2)' }, { value: '3', label: '### (level 3)' }] },
        { id: 'notes', label: 'Include speaker notes', kind: 'toggle', default: true, help: 'Notes are written as a paragraph starting with "Notes:", which "Markdown to PowerPoint" reads back as speaker notes.' },
        { id: 'images', label: 'Include pictures', kind: 'toggle', default: true, help: 'Adds a picture reference under each slide and offers the picture files in a second tab. Keep them in a folder named "media" beside the Markdown file.' },
        { id: 'hidden', label: 'Include hidden slides', kind: 'toggle', default: true },
      ],
      help: {
        summary: 'Turns the content of a .pptx deck into Markdown, a plain-text format with simple marks for headings and lists. Each slide becomes a heading followed by its text, bullets as nested lists and tables as Markdown tables.',
        steps: ['Add the .pptx file.', 'Copy or download the Markdown.', 'If the deck has pictures, download them from the Pictures tab into a folder named "media" next to the .md file so the picture links work.'],
        notes: [
          'Layout, colours, fonts and the position of things on a slide are not part of Markdown and are left out. Charts and SmartArt are skipped.',
          'Bold and italic inside a paragraph are not carried over; the text itself is exact.',
          'The result can be turned back into a deck with "Markdown to PowerPoint" when slide titles use heading level 1 or 2.',
        ],
      },
      run: async (ctx) => {
        const file = oneFile(ctx);
        const P = await import('./_pptx');
        const deck = await P.openDeck(file);
        if (!deck.slides.length) throw new Error('This presentation has no slides.');
        const slides = await P.readSlides(deck);
        const md = toMarkdown(slides, { level: Number(ctx.opt.level) || 2, notes: !!ctx.opt.notes, hidden: !!ctx.opt.hidden, images: !!ctx.opt.images, marker: 'Notes:' });
        const code: Output = { kind: 'code', language: 'markdown', filename: rename(file.name, '', 'md'), value: md };
        const used = new Set(slides.flatMap((s) => s.images));
        if (!ctx.opt.images || !used.size) return code;
        const media = (await P.listMedia(deck.zip, false)).filter((m) => used.has(m.path));
        return { kind: 'multi', parts: [{ title: 'Markdown', output: code }, { title: 'Pictures', output: { kind: 'files', files: media.map((m) => ({ blob: blobOf(m.bytes, m.type), filename: m.name })) } }] };
      } },

    { id: 'pptx-to-notes', name: 'Speaker notes to document', description: 'The speaker notes of every slide as a Word, Markdown or text document.', keywords: ['speaker notes', 'presenter notes', 'export notes', 'script'],
      inputs: [PPTX_IN],
      options: [
        { id: 'format', label: 'Format', kind: 'select', default: 'docx', choices: [{ value: 'docx', label: 'Word document (.docx)' }, { value: 'md', label: 'Markdown' }, { value: 'txt', label: 'Plain text' }] },
        { id: 'empty', label: 'List slides without notes', kind: 'toggle', default: false },
      ],
      help: {
        summary: 'Collects the speaker notes (the text a presenter sees below each slide) into one document, slide by slide, to print as a script or hand to a reviewer.',
        notes: ['Each entry is headed "Slide N: title". The notes text is exact; bold, italic and other formatting inside the notes are not carried over.', 'A deck without any notes gives a message instead of an empty document, unless "List slides without notes" is on.'],
      },
      run: async (ctx) => {
        const { file, slides } = await contents(ctx);
        const entries = notesOf(slides, !!ctx.opt.empty);
        if (!entries.length) throw new Error('No slide in this presentation has speaker notes.');
        const rows = [{ label: 'Slides with notes', value: `${entries.filter((e) => e.notes).length} of ${slides.length}` }];
        if (ctx.opt.format === 'docx') return fileOut({ blob: await notesDocx(entries, file.name.replace(/\.[^.]+$/, '')), filename: rename(file.name, '-notes', 'docx') }, rows, 'Document');
        const md = ctx.opt.format === 'md';
        const value = entries.map((e) => `${md ? '## ' : ''}Slide ${e.n}${e.title ? `: ${e.title}` : ''}\n\n${e.notes || '(no notes)'}\n`).join('\n');
        return { kind: 'code', language: md ? 'markdown' : 'plaintext', filename: rename(file.name, '-notes', md ? 'md' : 'txt'), value };
      } },

    { id: 'images-to-pptx', name: 'Images to PowerPoint', description: 'Make a deck with one picture per slide.', keywords: ['photos to slides', 'jpg to pptx', 'png to pptx', 'photo album', 'slideshow'],
      inputs: [{ id: 'files', kind: 'file', accept: ACCEPT.image + ',image/bmp,.bmp', multiple: true, label: 'Pictures', hint: 'One slide per picture, in the order listed' }],
      options: [
        { id: 'size', label: 'Slide size', kind: 'select', default: '16:9', choices: [...RATIOS, { value: 'match', label: 'Same shape as the first picture' }] },
        { id: 'mode', label: 'Placement', kind: 'select', default: 'fit', choices: [{ value: 'fit', label: 'Fit: whole picture visible' }, { value: 'fill', label: 'Fill: cover the slide, crop the overflow' }], help: 'Fill crops evenly from both sides of the longer direction. The full picture stays in the file, so the crop can be adjusted in PowerPoint.' },
        { id: 'background', label: 'Background', kind: 'color', default: '#000000', showIf: (o) => o.mode === 'fit' },
        { id: 'sort', label: 'Sort by file name', kind: 'toggle', default: false, help: 'Orders the pictures by name with numbers compared as numbers (2 before 10).' },
      ],
      help: {
        summary: 'Builds a new .pptx deck from pictures, one per slide: a photo album, scanned pages or screenshots ready to present.',
        steps: ['Add the pictures. Reorder them in the list, or turn on "Sort by file name".', 'Choose the slide size and whether a picture is fitted inside the slide or fills it.', 'Download the .pptx file.'],
        notes: ['PNG, JPEG and GIF pictures are stored unchanged, at full quality. WebP and BMP pictures are converted to PNG first, because PowerPoint does not read them in every version.', 'An animated GIF stays animated in PowerPoint\'s slide show.'],
      },
      run: async (ctx) => {
        let files = manyFiles(ctx);
        if (ctx.opt.sort) files = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
        const B = await THEME_OPTS();
        const images = [];
        for (const f of files) { ctx.signal.throwIfAborted(); images.push(await slideImage(f)); }
        const r = await B.buildImageDeck(images, { size: ctx.opt.size, mode: ctx.opt.mode === 'fill' ? 'fill' : 'fit', background: String(ctx.opt.background || '#000000') });
        return fileOut({ blob: blobOf(r.bytes, MIME.pptx), filename: files.length === 1 ? rename(files[0].name, '', 'pptx') : 'pictures.pptx' },
          [{ label: 'Slides', value: String(images.length) }, { label: 'Slide size', value: `${r.width.toFixed(2)} x ${r.height.toFixed(2)} in` }], 'Presentation');
      } },

    { id: 'pdf-to-pptx', name: 'PDF to PowerPoint', live: false, description: 'Each PDF page becomes a slide picture, with the page text as speaker notes.', keywords: ['pdf to slides', 'pdf to powerpoint', 'pdf to ppt'],
      inputs: [{ id: 'file', kind: 'file', accept: ACCEPT.pdf, label: 'PDF' }],
      options: [
        { id: 'dpi', label: 'Picture resolution', kind: 'select', default: '150', choices: [{ value: '96', label: '96 DPI (small file)' }, { value: '150', label: '150 DPI (screen)' }, { value: '220', label: '220 DPI (sharp on large screens)' }, { value: '300', label: '300 DPI (print)' }], help: 'DPI is dots per inch: how many pixels are drawn for each inch of the page.' },
        { id: 'format', label: 'Picture format', kind: 'select', default: 'jpg', choices: [{ value: 'jpg', label: 'JPG (smaller file)' }, { value: 'png', label: 'PNG (sharpest text)' }] },
        { id: 'size', label: 'Slide size', kind: 'select', default: 'match', choices: [{ value: 'match', label: 'Same as the first PDF page' }, ...RATIOS] },
        { id: 'notes', label: 'Page text as speaker notes', kind: 'toggle', default: true },
        { id: 'pages', label: 'Pages', kind: 'text', default: '', placeholder: 'all', help: 'Leave empty for every page, or list them: 1-3, 7, 10-.' },
        { id: 'password', label: 'PDF password', kind: 'text', default: '', help: 'Only needed for a PDF that asks for a password when opened.' },
      ],
      help: {
        summary: 'Turns a PDF into a .pptx deck for presenting. Every page is drawn as a picture that fills one slide, so the slide looks exactly like the page. The text of the page is added as speaker notes so it stays searchable and can be copied.',
        steps: ['Add the PDF.', 'Choose the resolution: 150 DPI suits a projector, 220 or more a large screen.', 'Press Run and download the .pptx file.'],
        notes: [
          'The slides are pictures. Text and shapes on them cannot be edited in PowerPoint; only the speaker notes are editable text. No tool can rebuild editable PowerPoint shapes from a PDF reliably, and this one does not try.',
          'A scanned PDF has no text, so its notes are empty. Run OCR on it first in the PDF category.',
          'With "Same as the first PDF page", pages of another shape are fitted inside the slide on a white background.',
          'Everything happens on this device.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const [J, B, P] = await Promise.all([import('~/tools/pdf/_pdfjs'), THEME_OPTS(), import('./_pptx')]);
        const pdf = await J.openPdf(f, String(ctx.opt.password || '') || undefined);
        try {
          const which = await (async () => { const { pagesOrAll } = await import('~/tools/pdf/_pages'); return pagesOrAll(String(ctx.opt.pages ?? ''), pdf.numPages); })();
          const scale = (Number(ctx.opt.dpi) || 150) / 72;
          const png = ctx.opt.format === 'png';
          const images = [];
          let inches: { w: number; h: number } | undefined;
          for (const i of which) {
            ctx.signal.throwIfAborted();
            const page = await pdf.getPage(i + 1);
            const vp = page.getViewport({ scale: 1 });
            inches ??= { w: vp.width / 72, h: vp.height / 72 };
            const canvas = await J.renderPage(page, scale);
            const bytes = new Uint8Array(await (await J.canvasToBlob(canvas, png ? 'image/png' : 'image/jpeg', 0.9)).arrayBuffer());
            images.push({ data: `image/${png ? 'png' : 'jpeg'};base64,${P.toBase64(bytes)}`, width: canvas.width, height: canvas.height, notes: ctx.opt.notes ? await J.pageText(page) : '' });
            page.cleanup();
          }
          const r = await B.buildImageDeck(images, { size: ctx.opt.size, mode: 'fit', background: '#FFFFFF', inches, title: f.name.replace(/\.pdf$/i, '') });
          return fileOut({ blob: blobOf(r.bytes, MIME.pptx), filename: rename(f.name, '', 'pptx') },
            [{ label: 'Slides', value: String(images.length) }, { label: 'Slides with text in the notes', value: String(images.filter((i) => i.notes.trim()).length) }, { label: 'Slide size', value: `${r.width.toFixed(2)} x ${r.height.toFixed(2)} in` }], 'Presentation');
        } finally { await J.closePdf(pdf); }
      } },

    { id: 'markdown-to-pptx', name: 'Markdown to PowerPoint', description: 'Write slides as Markdown: headings start slides, with lists, tables, code, pictures and speaker notes.', keywords: ['md to pptx', 'markdown slides', 'text to slides', 'marp', 'slides from text'],
      inputs: [
        { id: 'src', kind: 'code', language: 'markdown', label: 'Markdown', sample: '# Project update\n\nSpring review\n\n## What we shipped\n\n- New **search** with filters\n- Faster sync\n  - 3x on large folders\n- Offline mode\n\nNotes: Start with the search demo. Mention the beta group.\n\n## Numbers\n\n| Metric | Before | After |\n| --- | --- | --- |\n| Sync time | 42 s | 14 s |\n| Crash rate | 1.2% | 0.3% |\n\n## How to try it\n\n```bash\nnpm install example@next\n```\n\n1. Update the app\n2. Open Settings\n3. Turn on Offline mode\n' },
        { id: 'images', kind: 'file', multiple: true, accept: `${ACCEPT.image},.md,.markdown,.txt`, label: 'Pictures used in the text (optional)', hint: 'Matched by file name. A .md file added here is used when the text box is empty.' },
      ],
      options: [
        ...BUILD_OPTIONS.slice(0, 2),
        { id: 'split', label: 'New slide at', kind: 'select', default: '2', choices: [{ value: '1', label: 'Level 1 headings (#)' }, { value: '2', label: 'Level 1 and 2 headings (# and ##)' }, { value: '3', label: 'Level 1 to 3 headings' }], help: 'Deeper headings stay on the slide as bold lines. A horizontal rule (---) always starts a new slide.' },
        ...BUILD_OPTIONS.slice(2),
        { id: 'fetch', label: 'Download pictures from web addresses', kind: 'toggle', default: false, help: 'When on, pictures written as http(s) links are downloaded from those sites. Off by default so nothing is requested from the internet.' },
      ],
      help: {
        summary: 'Builds a .pptx deck from Markdown text. Each heading starts a slide and becomes its title; the content below it is laid out on the slide: paragraphs, nested bullet and numbered lists, tables, code blocks and pictures.',
        steps: [
          'Write or paste the Markdown. Start every slide with a heading ("## Title"), or separate slides with a line of three dashes.',
          'For speaker notes, begin a paragraph with "Notes:". Everything from there to the next slide goes to the notes.',
          'For pictures, write ![description](photo.png) and add photo.png to the pictures box. A data: address in the text also works.',
          'Choose a theme and slide size and download the .pptx file.',
        ],
        example: { input: '## Plan\n\n- Build\n- Test\n\nNotes: keep it short', output: 'One slide titled "Plan" with two bullets and the speaker note "keep it short"' },
        notes: [
          'The first slide becomes a centred title slide when it only has a heading and a short line of text.',
          'Content is stacked from top to bottom. When a slide holds more than fits, the text is made smaller and the Summary tab lists that slide as crowded: split it into two slides for a better result. Content is never moved to an extra slide automatically.',
          'Bold, italic, strikethrough, inline code and links are kept. Code blocks use a fixed-width font without syntax colours. Table cells hold plain text.',
          'Slide titles are real title placeholders, so PowerPoint\'s outline view and screen readers find them. The themes are built in: background, colours and fonts, not a PowerPoint template file.',
          'PNG, JPEG and GIF pictures are supported. A picture that cannot be found is replaced by a note on the slide and listed in the Summary tab.',
        ],
      },
      run: (ctx) => deckFromText(ctx, 'markdown') },

    { id: 'outline-to-pptx', name: 'Outline to PowerPoint', description: 'Type slide titles and indented bullets; get a themed deck.', keywords: ['text to pptx', 'outline to slides', 'bullets to slides', 'txt to pptx'],
      inputs: [{ id: 'src', kind: 'code', language: 'plaintext', label: 'Outline', sample: 'Quarterly review\n  Results for the spring quarter\nHighlights\n  Revenue up 12%\n    Mostly from renewals\n  Two new markets\n  Notes: Thank the support team here.\nNext steps\n  Hire two engineers\n  Launch the mobile app\n' }],
      options: BUILD_OPTIONS,
      help: {
        summary: 'Builds a .pptx deck from a plain outline. A line that is not indented is a slide title. Indented lines below it are that slide\'s bullets, one level deeper for each tab or each two spaces.',
        example: { input: 'Plan\n  Build\n    Test', output: 'One slide titled "Plan" with the bullet "Build" and, one level in, "Test"' },
        notes: ['A leading "-", "*" or "1." on a line is dropped, so an outline pasted from a document works as it is.', 'An indented line that starts with "Notes:" is added to that slide\'s speaker notes.', 'For tables, code or pictures use "Markdown to PowerPoint".'],
      },
      run: (ctx) => deckFromText(ctx, 'outline') },
  ],
});
