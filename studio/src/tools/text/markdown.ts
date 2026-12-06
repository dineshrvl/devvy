import { defineTool, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { htmlToPdf } from '~/tools/_shared/pdf-export';
import { fmt, text } from '~/tools/_shared/files';
import { firstHeading, formatMarkdown, htmlDocument, htmlToMd, markdownToc, mdToHtml, prettierMarkdown, printDocument } from './_md';

export const MD_SAMPLE = `Project Notes
=============

A short *sample* with **bold text**, \`inline code\` and a [link](https://example.com).

##Getting started
* Install the app
* Open a file
    * Any text file works
1) First step
1) Second step

| Tool | Runs on | Speed |
|:--|:-:|--:|
| Formatter | Device | 12 ms |
| Converter | Device | 30 ms |

\`\`\`js
const greet = (name) => \`Hello, \${name}\`;
\`\`\`

> Tip: everything here stays on your device.

### Tasks
- [x] Write the notes
- [ ] Share them
`;
const md = [{ id: 'src', kind: 'code' as const, language: 'markdown', label: 'Markdown', sample: MD_SAMPLE }];

const pdfOptions: OptionSpec[] = [
  { id: 'size', label: 'Page size', kind: 'select', default: 'a4', choices: [{ value: 'a4', label: 'A4 (210 x 297 mm)' }, { value: 'letter', label: 'US Letter (8.5 x 11 in)' }, { value: 'legal', label: 'US Legal (8.5 x 14 in)' }, { value: 'a5', label: 'A5 (148 x 210 mm)' }, { value: 'a3', label: 'A3 (297 x 420 mm)' }] },
  { id: 'landscape', label: 'Landscape', kind: 'toggle' },
  { id: 'margin', label: 'Margins', kind: 'number', default: 20, min: 0, max: 80, unit: 'mm' },
  { id: 'font', label: 'Font', kind: 'select', default: 'helvetica', help: 'The typeface for the text. Code inside a Markdown document stays in a fixed-width font.', choices: [{ value: 'helvetica', label: 'Helvetica (sans serif)' }, { value: 'times', label: 'Times (serif)' }, { value: 'courier', label: 'Courier (fixed width)' }] },
  { id: 'fontSize', label: 'Text size', kind: 'number', default: 11, min: 6, max: 36, step: 0.5, unit: 'pt' },
  { id: 'lineHeight', label: 'Line spacing', kind: 'range', default: 1.45, min: 1, max: 2.5, step: 0.05 },
  { id: 'pageNumbers', label: 'Page numbers', kind: 'toggle', default: true },
  { id: 'name', label: 'File name', kind: 'text', placeholder: 'document', help: 'Also used as the document title. When empty, Markdown to PDF uses the first heading and Text to PDF uses "document".' },
];
const PDF_NOTE = 'Printed by the browser engine on the Devvy backend when it is running: selectable text in every script, pictures, tables, coloured code and clean page breaks. Without the backend the PDF is drawn on this device with an embedded Latin, Greek and Cyrillic font.';

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function pdfOutput(kind: 'markdown' | 'text', source: string, ctx: RunContext): Promise<Output> {
  const opt = ctx.opt;
  const title = String(opt.name || (kind === 'markdown' ? firstHeading(source) : '') || 'document').trim();
  const filename = `${title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'document'}.pdf`;
  const o = { size: opt.size, landscape: !!opt.landscape, margin: Number(opt.margin), fontSize: Number(opt.fontSize) || 11, font: opt.font, lineHeight: Number(opt.lineHeight) || 1.45, pageNumbers: !!opt.pageNumbers, title };
  const body = kind === 'markdown'
    ? await mdToHtml(source, { gfm: true, sanitize: true, headingIds: true, mermaid: true })
    : `<pre class="plain">${escapeHtml(source.replace(/\r\n?/g, '\n'))}</pre>`;
  const page = printDocument(body, { title, font: o.font, fontSize: o.fontSize, lineHeight: o.lineHeight, pageNumbers: o.pageNumbers, size: o.size, landscape: o.landscape, marginMm: isFinite(o.margin) ? o.margin : 20 });
  const preview: Output = { kind: 'html', html: page, source: page, filename: filename.replace(/\.pdf$/, '.html') };

  const printed = await htmlToPdf(ctx.api, page, { useCssPage: true }, ctx.signal);
  if (printed) {
    let pages = 0;
    try { const { PDFDocument } = await import('pdf-lib'); pages = (await PDFDocument.load(await printed.arrayBuffer(), { updateMetadata: false })).getPageCount(); } catch { /* count is only for display */ }
    return { kind: 'multi', parts: [
      { title: pages ? `PDF (${pages} ${pages === 1 ? 'page' : 'pages'})` : 'PDF', output: { kind: 'files', files: [{ blob: printed, filename }] } },
      { title: 'Page preview', output: preview },
      { title: 'Details', output: { kind: 'kv', rows: [
        { label: 'Made by', value: 'Browser engine on the Devvy backend', hint: 'Selectable text, all scripts, pictures and CSS page breaks' },
        ...(pages ? [{ label: 'Pages', value: fmt(pages) }] : []), { label: 'File size', value: `${fmt(printed.size / 1024, 1)} KB` }] } },
    ] };
  }

  const { markdownToPdf, textToPdf } = await import('./_pdf');
  const r = await (kind === 'markdown' ? markdownToPdf(source, o, ctx.signal) : textToPdf(source, o));
  const rows = [
    { label: 'Made by', value: 'This device (backend not reachable)', hint: r.unicodeFont ? 'Noto Sans is embedded: Latin, Greek, Cyrillic and currency signs' : 'Built-in PDF fonts: Western European letters only' },
    { label: 'Pages', value: fmt(r.pages) }, { label: 'File size', value: `${fmt(r.blob.size / 1024, 1)} KB` },
  ];
  // Warn only when something in the text really could not be drawn.
  if (r.replaced) rows.push({ label: 'Characters shown as "?"', value: fmt(r.replaced), hint: 'This script needs the browser engine. Start the Devvy backend and run again.' });
  if (r.missingImages) rows.push({ label: 'Pictures left out', value: fmt(r.missingImages), hint: 'They could not be loaded from this device. Pictures inside a sentence are named in the text.' });
  return { kind: 'multi', parts: [
    { title: `PDF (${r.pages} ${r.pages === 1 ? 'page' : 'pages'})`, output: { kind: 'files', files: [{ blob: r.blob, filename }] } },
    { title: 'Details', output: { kind: 'kv', rows } },
  ] };
}

export default defineTool({
  id: 'markdown-tools', name: 'Markdown Tools', category: 'text', icon: 'FileDown',
  description: 'Convert Markdown to HTML or PDF, turn HTML into Markdown, tidy a document and build a table of contents.',
  keywords: ['md', 'convert'],
  modes: [
    { id: 'markdown-to-html', name: 'Markdown to HTML', inputs: md,
      help: {
        summary: 'Turns Markdown into HTML, the language of web pages. Markdown is a plain-text way of writing formatted documents: # for headings, * for emphasis, - for lists. Use this to publish notes or a README on a website or paste them into an email tool or CMS.',
        example: { input: '# Hello\n\nSome **bold** text.', output: '<h1 id="hello">Hello</h1>\n<p>Some <strong>bold</strong> text.</p>' },
        notes: [
          'By default the result is a fragment to paste into an existing page. Turn on "Whole page with styles" for a file that opens on its own in a browser.',
          'The Preview tab always shows the styled page, whichever form the HTML tab holds.',
          'Code colours need the stylesheet from the whole-page option, or highlight.js styles on your own page. Only code blocks that name a known language are coloured.',
          'The page title is taken from the first heading.',
          'Mermaid diagrams: a fenced code block whose language is mermaid (flowchart, sequence, class, state, ER, Gantt, pie and the other Mermaid types) is drawn and placed in the HTML as an inline SVG, so the page needs no script to show it. If the diagram text has a mistake, a box with Mermaid\'s error message and the source appears in its place. The Mermaid library is loaded the first time a document contains such a block.',
        ] },
      options: [
        { id: 'full', label: 'Whole page with styles', kind: 'toggle', help: 'Adds <html>, <head> and a small stylesheet so the file opens on its own.' },
        { id: 'gfm', label: 'GitHub extras (tables, task lists, footnotes)', kind: 'toggle', default: true, help: 'Also covers ~~strikethrough~~ and plain web addresses becoming links. Turn it off for strict original Markdown.' },
        { id: 'highlight', label: 'Colour code blocks', kind: 'toggle', default: true, help: 'Adds highlight.js classes. The whole-page option includes the colours.' },
        { id: 'ids', label: 'Heading anchors', kind: 'toggle', default: true, help: 'GitHub-style id on each heading, so #links work.' },
        { id: 'breaks', label: 'Single line breaks become <br>', kind: 'toggle', help: 'Normally a single line break inside a paragraph is ignored. Turn this on to keep each one as a new line, as chat apps do.' },
        { id: 'sanitize', label: 'Remove scripts and unsafe HTML', kind: 'toggle', default: true, help: 'Markdown may contain raw HTML. Leave this on unless you wrote the document yourself and need that HTML kept.' },
        { id: 'mermaid', label: 'Draw Mermaid diagrams', kind: 'toggle', default: true, help: 'A code block marked ```mermaid is replaced by its diagram as inline SVG. Turn it off to keep the block as code, for a site that draws Mermaid itself.' },
      ],
      run: async (ctx) => {
        const s = text(ctx);
        const body = await mdToHtml(s, { gfm: ctx.opt.gfm, breaks: ctx.opt.breaks, sanitize: ctx.opt.sanitize, highlight: ctx.opt.highlight, headingIds: ctx.opt.ids, footnotes: ctx.opt.gfm, mermaid: ctx.opt.mermaid !== false });
        const doc = htmlDocument(body, firstHeading(s) || 'Document');
        const source = ctx.opt.full ? doc : body;
        return { kind: 'multi', parts: [
          { title: 'HTML', output: { kind: 'code', language: 'html', value: source, filename: 'document.html' } },
          { title: 'Preview', output: { kind: 'html', html: doc, source, filename: 'document.html' } },
        ] };
      } },
    { id: 'html-to-markdown', name: 'HTML to Markdown',
      inputs: [{ id: 'src', kind: 'code', language: 'html', label: 'HTML', sample: '<h1>Release 2.0</h1>\n<p>The <strong>fastest</strong> version yet, with a <a href="https://example.com/changes">full change list</a>.</p>\n<ul>\n  <li>New <em>editor</em></li>\n  <li><del>Old</del> settings page</li>\n</ul>\n<table>\n  <tr><th>Plan</th><th>Price</th></tr>\n  <tr><td>Solo</td><td>$5</td></tr>\n</table>\n<pre><code>npm run build</code></pre>' }],
      help: {
        summary: 'Turns HTML, the code behind a web page, into Markdown, a plain-text format that is easy to read and edit. Use it to move content from a website or a rich-text editor into a README, a wiki or a notes app.',
        example: { input: '<h1>Release 2.0</h1>\n<p>The <strong>fastest</strong> version yet.</p>', output: '# Release 2.0\n\nThe **fastest** version yet.' },
        notes: [
          'Headings, bold, italics, strikethrough, links, pictures, lists, task lists, quotes, code and tables are converted.',
          'Layout and styling (colours, fonts, columns, alignment) have no Markdown form and are dropped. Scripts and style blocks are removed.',
          'Tables become Markdown tables with the first row as the header. Merged cells are not supported and line breaks inside a cell become spaces.',
          'Paste the HTML source, not the page address. This tool does not fetch pages.',
        ] },
      options: [
        { id: 'heading', label: 'Headings', kind: 'select', default: 'atx', choices: [{ value: 'atx', label: '# Title' }, { value: 'setext', label: 'Underlined' }] },
        { id: 'bullet', label: 'Bullets', kind: 'select', default: '-', choices: [{ value: '-', label: '-' }, { value: '*', label: '*' }, { value: '+', label: '+' }] },
        { id: 'em', label: 'Italics', kind: 'select', default: '_', choices: [{ value: '_', label: '_text_' }, { value: '*', label: '*text*' }] },
        { id: 'code', label: 'Code blocks', kind: 'select', default: 'fenced', help: 'Fenced puts ``` on the lines before and after the code. Indented starts each code line with four spaces.', choices: [{ value: 'fenced', label: 'Fenced' }, { value: 'indented', label: 'Indented' }] },
        { id: 'links', label: 'Links', kind: 'select', default: 'inlined', help: 'Inline writes the address next to the text: [text](address). Reference writes [text][1] and lists the addresses at the end.', choices: [{ value: 'inlined', label: 'Inline' }, { value: 'referenced', label: 'Reference' }] },
      ],
      run: async (ctx) => ({ kind: 'code', language: 'markdown', filename: 'document.md', value: await htmlToMd(text(ctx), ctx.opt) }) },
    { id: 'markdown-formatter', name: 'Format Markdown', inputs: md, keywords: ['beautify', 'tidy', 'lint', 'prettify', 'prettier'],
      description: 'Formats with Prettier, the formatter most editors and repositories use: headings, lists, spacing, tables, front matter and the code inside fenced blocks (JS, TS, CSS, HTML, JSON, YAML).',
      help: {
        summary: 'Tidies a Markdown document without changing what it says: consistent headings, list markers, spacing and aligned tables. It uses Prettier, a widely used code formatter. Use it before committing a README or sharing notes.',
        example: { input: '##Getting started\n* Install the app\n* Open a file', output: '## Getting started\n\n- Install the app\n- Open a file' },
        notes: [
          'Code inside fenced blocks marked as JS, TS, CSS, HTML, JSON or YAML is reformatted too. Code in other languages is left as written.',
          'Underlined headings are rewritten in the # style, and emphasis written with * becomes _.',
          'With "Repair common slips first" off, text that is not valid Markdown, such as "##Title", is kept as ordinary text.',
        ] },
      options: [
        { id: 'bullet', label: 'Bullets', kind: 'select', default: '-', choices: [{ value: '-', label: '-' }, { value: '*', label: '*' }, { value: '+', label: '+' }] },
        { id: 'numbering', label: 'Numbered lists', kind: 'select', default: 'sequence', help: 'Both show as 1, 2, 3 when rendered. Writing 1. on every line keeps later changes to the list small.', choices: [{ value: 'sequence', label: '1. 2. 3.' }, { value: 'ones', label: '1. 1. 1.' }] },
        { id: 'wrap', label: 'Long lines', kind: 'select', default: 'preserve', choices: [{ value: 'preserve', label: 'Leave as written' }, { value: 'always', label: 'Wrap at the line width' }, { value: 'never', label: 'One line per paragraph' }] },
        { id: 'width', label: 'Line width', kind: 'number', default: 80, min: 20, max: 400, unit: 'chars', showIf: (o) => o.wrap === 'always' },
        { id: 'fix', label: 'Repair common slips first', kind: 'toggle', default: true, help: 'For example "##Title" without a space, or a list that starts right under a paragraph. Prettier keeps such text as it is.' },
      ],
      run: async (ctx) => {
        const src = text(ctx);
        // Prettier formats what the Markdown grammar says is there. The light pass first turns near-misses into real Markdown.
        const ready = ctx.opt.fix === false ? src : formatMarkdown(src, { bullet: '-', numbering: ctx.opt.numbering, tables: false });
        let value: string;
        try { value = await prettierMarkdown(ready, { bullet: ctx.opt.bullet, numbering: ctx.opt.numbering, wrap: ctx.opt.wrap, width: Number(ctx.opt.width) || 80 }); }
        catch (e) { throw new Error(`Prettier could not format this document: ${String((e as Error)?.message ?? e).split('\n')[0]}`); }
        return { kind: 'code', language: 'markdown', filename: 'formatted.md', value };
      } },
    { id: 'markdown-toc', name: 'Table of contents', inputs: md, keywords: ['toc', 'outline', 'headings'],
      help: {
        summary: 'Builds a table of contents from the headings of a Markdown document, as a nested list you paste near the top of the file. Each entry can link to its heading.',
        steps: [
          'Paste the whole document.',
          'Choose which heading levels to include. Level 1 is a line starting with one #, level 2 with ##, and so on.',
          'Copy the list and paste it into the document where the contents should appear.',
        ],
        example: { input: '# Guide\n\n## Getting started\n\n### Install\n\n## FAQ & tips', output: '- [Guide](#guide)\n  - [Getting started](#getting-started)\n    - [Install](#install)\n  - [FAQ & tips](#faq--tips)' },
        notes: [
          'The links work on GitHub and on other sites that name heading anchors the same way. Elsewhere, turn "Link to headings" off.',
          'The document itself is not changed. Run the tool again after you add or rename headings.',
        ] },
      options: [
        { id: 'min', label: 'From heading level', kind: 'range', default: 1, min: 1, max: 6 },
        { id: 'max', label: 'To heading level', kind: 'range', default: 3, min: 1, max: 6 },
        { id: 'style', label: 'List style', kind: 'select', default: 'bullets', choices: [{ value: 'bullets', label: 'Bullets' }, { value: 'numbers', label: 'Numbers' }] },
        { id: 'links', label: 'Link to headings', kind: 'toggle', default: true, help: 'Anchors follow the GitHub naming rules.' },
      ],
      run: (ctx) => {
        const toc = markdownToc(text(ctx), { min: Math.min(ctx.opt.min, ctx.opt.max), max: Math.max(ctx.opt.min, ctx.opt.max), style: ctx.opt.style, links: ctx.opt.links });
        if (!toc) throw new Error('No headings found at these levels. Headings start with one to six # signs.');
        return { kind: 'code', language: 'markdown', value: toc, filename: 'toc.md' };
      } },
    { id: 'markdown-to-pdf', name: 'Markdown to PDF', inputs: md, options: pdfOptions, description: PDF_NOTE, live: false, usesBackendWhenAvailable: true,
      help: {
        summary: 'Makes a PDF from a Markdown document, with headings, lists, tables, pictures and coloured code laid out on pages. Use it to share notes or a README with someone who wants a printable file.',
        steps: [
          'Paste or open the Markdown.',
          'Set the page size, margins and font.',
          'Press Run, then download the file from the PDF tab.',
        ],
        notes: [
          'This tool tries the Devvy backend first. When the backend is running, the whole document is sent to it and printed there by a browser engine, which gives the best result.',
          'When the backend is not running, the PDF is drawn on this device instead. That version supports Latin, Greek and Cyrillic letters only; other scripts show as "?" and the Details tab says how many characters were affected.',
          'The Details tab states which of the two made the file.',
          'Press Run after changing the text or an option. This tool does not update as you type.',
          'On this device, pictures that cannot be loaded are left out and counted in the Details tab.',
          'Raw HTML in the document is cleaned of scripts before printing.',
          'Mermaid diagrams (code blocks marked ```mermaid) are drawn on this device and sent to the backend as inline SVG, so they stay sharp vector drawings in the PDF. A diagram with a mistake prints as a box with the error message. In the on-device fallback the diagram source is printed as a code block instead.',
        ] },
      run: async (ctx) => pdfOutput('markdown', text(ctx), ctx) },
    { id: 'text-to-pdf', name: 'Text to PDF', options: pdfOptions, description: PDF_NOTE, live: false, usesBackendWhenAvailable: true,
      help: {
        summary: 'Makes a PDF from plain text exactly as typed: line breaks and indentation are kept, long lines wrap to the page, and new pages are added as needed. Use it for notes, logs or a letter with no formatting.',
        notes: [
          'This tool tries the Devvy backend first. When the backend is running, the whole document is sent to it and printed there by a browser engine, which gives the best result.',
          'When the backend is not running, the PDF is drawn on this device instead. That version supports Latin, Greek and Cyrillic letters only; other scripts show as "?" and the Details tab says how many characters were affected.',
          'The Details tab states which of the two made the file.',
          'Press Run after changing the text or an option. This tool does not update as you type.',
          'No formatting is applied. Markdown signs such as # and ** are printed as typed; use Markdown to PDF for those.',
        ] },
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'Meeting notes\n\nAttendees: Ada, Grace, Linus\n\n1. Budget approved for the next quarter.\n2. The new release ships on Friday.\n\n    Indented lines keep their spacing.\n\nLong paragraphs wrap to the page width automatically, and a new page is added whenever the text reaches the bottom margin.' }],
      run: async (ctx) => pdfOutput('text', text(ctx), ctx) },
  ],
});
