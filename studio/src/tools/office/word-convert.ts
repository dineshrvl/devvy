import { docxToPdfMode } from '~/tools/pdf/convert';
import { defineTool, Idle, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { ACCEPT, blobOf, fileOut, safeName, zipFiles } from './_ooxml';
import type { ToolAlias } from '~/core/types';

const DOC_TARGETS = [
  { value: 'docx', label: 'Word (.docx)' }, { value: 'pdf', label: 'PDF' }, { value: 'odt', label: 'OpenDocument text (.odt)' }, { value: 'rtf', label: 'Rich Text (.rtf)' },
  { value: 'html', label: 'HTML' }, { value: 'markdown', label: 'Markdown' }, { value: 'text', label: 'Plain text' },
];
/** The format pairs people search for: each opens a mode of this screen with "To" (and "Read as") set. */
const pair = (id: string, name: string, mode: string, opt: Record<string, string>, keywords: string[] = []): ToolAlias => ({ id, name, mode, opt, nameOnly: true, keywords: [name.toLowerCase(), ...keywords] });
const DOC_PAIRS: ToolAlias[] = [
  pair('odt-to-docx', 'ODT to Word', 'document-convert', { to: 'docx' }, ['odt to doc', 'opendocument to word']),
  pair('odt-to-pdf', 'ODT to PDF', 'document-convert', { to: 'pdf' }),
  pair('odt-to-html', 'ODT to HTML', 'document-convert', { to: 'html' }),
  pair('odt-to-markdown', 'ODT to Markdown', 'document-convert', { to: 'markdown' }),
  pair('odt-to-txt', 'ODT to text', 'document-convert', { to: 'text' }),
  pair('docx-to-odt', 'Word to ODT', 'document-convert', { to: 'odt' }, ['doc to odt']),
  pair('rtf-to-docx', 'RTF to Word', 'document-convert', { to: 'docx' }),
  pair('rtf-to-pdf', 'RTF to PDF', 'document-convert', { to: 'pdf' }),
  pair('rtf-to-txt', 'RTF to text', 'document-convert', { to: 'text' }),
  pair('rtf-to-html', 'RTF to HTML', 'document-convert', { to: 'html' }),
  pair('docx-to-rtf', 'Word to RTF', 'document-convert', { to: 'rtf' }),
  pair('doc-to-docx', 'DOC to DOCX', 'document-convert', { to: 'docx' }, ['old word', 'word 97', 'word 2003']),
  pair('doc-to-pdf', 'DOC to PDF', 'document-convert', { to: 'pdf' }),
  pair('wpd-to-docx', 'WordPerfect to Word', 'document-convert', { to: 'docx' }),
  pair('pages-to-docx', 'Pages to Word', 'document-convert', { to: 'docx' }, ['apple pages']),
  pair('markdown-to-odt', 'Markdown to ODT', 'to-odt-rtf', { to: 'odt', from: 'markdown' }),
  pair('html-to-odt', 'HTML to ODT', 'to-odt-rtf', { to: 'odt', from: 'html' }),
  pair('txt-to-odt', 'Text to ODT', 'to-odt-rtf', { to: 'odt', from: 'text' }),
  pair('markdown-to-rtf', 'Markdown to RTF', 'to-odt-rtf', { to: 'rtf', from: 'markdown' }),
  pair('html-to-rtf', 'HTML to RTF', 'to-odt-rtf', { to: 'rtf', from: 'html' }),
  pair('txt-to-rtf', 'Text to RTF', 'to-odt-rtf', { to: 'rtf', from: 'text' }),
];

const DOCX_IN = { id: 'file', kind: 'file' as const, accept: ACCEPT.docx, label: 'Word document (.docx)' };
const FONTS = ['Calibri', 'Arial', 'Times New Roman', 'Georgia', 'Cambria', 'Verdana', 'Courier New'].map((f) => ({ value: f, label: f }));
const BUILD_OPTIONS: OptionSpec[] = [
  { id: 'page', label: 'Page size', kind: 'select', default: 'A4', choices: ['A4', 'Letter', 'Legal', 'A3', 'A5'].map((v) => ({ value: v, label: v })) },
  { id: 'landscape', label: 'Landscape', kind: 'toggle', default: false },
  { id: 'margin', label: 'Margins', kind: 'number', default: 25, min: 5, max: 60, unit: 'mm' },
  { id: 'font', label: 'Font', kind: 'select', default: 'Calibri', choices: FONTS, help: 'The body and heading font. Word substitutes another font on a computer that does not have this one.' },
  { id: 'size', label: 'Text size', kind: 'number', default: 11, min: 7, max: 24, unit: 'pt', help: 'Body text size. Headings scale with it.' },
];
const buildOpts = (opt: RunContext['opt']) => ({ page: opt.page, landscape: !!opt.landscape, marginMm: Number(opt.margin) || 25, font: opt.font, size: Number(opt.size) || 11 });

/** Text from the file input when one is chosen, otherwise from the editor. */
async function source(ctx: RunContext): Promise<{ text: string; name: string }> {
  const f = ctx.files.file?.[0];
  if (f) return { text: await f.text(), name: f.name };
  const text = ctx.input.src ?? '';
  if (!text.trim()) throw new Idle();
  return { text, name: 'document.txt' };
}
function built(r: import('./_wordBuild').BuildResult, filename: string, previewHtml?: string): Output {
  const rows = [
    { label: 'Paragraphs', value: String(r.paragraphs) }, { label: 'Tables', value: String(r.tables) }, { label: 'Pictures', value: String(r.images) },
    ...(r.skippedImages.length ? [{ label: 'Pictures left out', value: `${r.skippedImages.length}: ${r.skippedImages.slice(0, 5).join(', ')}${r.skippedImages.length > 5 ? ' ...' : ''}`, hint: 'A picture is left out when it could not be loaded (a relative path, a blocked site) or is in a format Word cannot hold. Its alt text is kept in square brackets.' }] : []),
  ];
  const parts: { title: string; output: Output }[] = [{ title: 'File', output: { kind: 'files', files: [{ blob: r.blob, filename }] } }, { title: 'Summary', output: { kind: 'kv', rows } }];
  if (previewHtml) parts.push({ title: 'Content preview', output: { kind: 'html', html: `<!doctype html><meta charset="utf-8"><style>body{font:14px/1.5 system-ui,sans-serif;margin:20px;color:#222;background:#fff}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:3px 8px}pre{background:#f5f5f5;padding:8px}img{max-width:100%}</style>${previewHtml}` } });
  return { kind: 'multi', parts };
}

async function mammothHtml(file: File, images: 'embed' | 'drop' | 'collect', sink?: { name: string; bytes: Uint8Array; type: string }[]): Promise<{ html: string; warnings: string[] }> {
  const mammoth = await import('mammoth');
  const convertImage = (mammoth as any).images.imgElement(async (image: any) => {
    if (images === 'drop') return { src: '' };
    const b64: string = await image.readAsBase64String();
    if (images === 'embed' || !sink) return { src: `data:${image.contentType};base64,${b64}` };
    const ext = (image.contentType.split('/')[1] ?? 'png').replace('jpeg', 'jpg').replace(/\+.*/, '');
    const name = `image${sink.length + 1}.${ext}`;
    sink.push({ name, bytes: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), type: image.contentType });
    return { src: `images/${name}` };
  });
  let res: { value: string; messages: { type: string; message: string }[] };
  try { res = await mammoth.convertToHtml((await import('./_word')).mammothInput(await file.arrayBuffer()), { convertImage, styleMap: ["p[style-name='Title'] => h1.title:fresh", "p[style-name='Subtitle'] => p.subtitle:fresh", "p[style-name='Quote'] => blockquote > p:fresh", "p[style-name='Intense Quote'] => blockquote > p:fresh", "r[style-name='Code'] => code", "p[style-name='Code Block'] => pre:separator('\\n')", 'strike => s', 'u => u'] } as any); }
  catch { throw new Error('This file could not be read as a Word document. Only .docx files are supported; save an older .doc file as .docx first.'); }
  let html = res.value;
  if (images === 'drop') html = html.replace(/<img[^>]*src=""[^>]*>/g, '');
  return { html, warnings: [...new Set(res.messages.map((m) => m.message))] };
}

const PAGE_CSS = 'body{font:11pt/1.5 Calibri,Arial,sans-serif;max-width:48em;margin:2em auto;padding:0 1em;color:#1a1a1a}h1,h2,h3{line-height:1.25}table{border-collapse:collapse;margin:1em 0}td,th{border:1px solid #999;padding:4px 8px;vertical-align:top}img{max-width:100%;height:auto}blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:1em;color:#444}pre{background:#f5f5f5;padding:8px;overflow:auto}';

/** Turndown with GitHub tables and strikethrough, which the base library leaves as HTML. */
async function toMarkdown(html: string): Promise<string> {
  const { default: Turndown } = await import('turndown');
  const td = new Turndown({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', hr: '---' });
  td.addRule('strike', { filter: ['del', 's'] as any, replacement: (c) => `~~${c}~~` });
  td.addRule('table', {
    filter: 'table',
    replacement: (_c, node) => {
      const el = node as HTMLElement;
      const rows = Array.from(el.querySelectorAll('tr')).filter((tr) => tr.closest('table') === el).map((tr) => Array.from(tr.children).filter((c) => /^(TD|TH)$/.test(c.tagName))
        .map((c) => td.turndown((c as HTMLElement).innerHTML).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>').replace(/\|/g, '\\|').trim()));
      if (!rows.length) return '';
      const cols = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => r[i] ?? '').join(' | ')} |`;
      return `\n\n${line(rows[0])}\n| ${Array(cols).fill('---').join(' | ')} |\n${rows.slice(1).map(line).join('\n')}\n\n`;
    },
  });
  return td.turndown(html).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export default defineTool({
  id: 'word-convert', name: 'Word Convert', category: 'office', icon: 'FileType2', usesBackendWhenAvailable: true,
  description: 'Convert Word documents to PDF, HTML, Markdown, text and page images, and make Word documents from Markdown, HTML, text and PDF. Also converts OpenDocument (.odt), RTF, older Word (.doc), WordPerfect and Pages files.',
  keywords: ['word', 'docx', 'convert', 'markdown', 'html', 'pdf', 'doc', 'document', 'odt', 'rtf', 'opendocument', 'libreoffice', 'wordpad'],
  aliases: DOC_PAIRS,
  modes: [
    // The full Word to PDF (every engine, page images or re-flowed text on this device), under this screen's id.
    { ...docxToPdfMode, id: 'word-to-pdf-office', name: 'Word to PDF', live: false,
      keywords: ['docx to pdf', 'word to pdf', 'doc pdf', 'save as pdf', ...(docxToPdfMode.keywords ?? [])],
      help: { ...docxToPdfMode.help, notes: [...(docxToPdfMode.help?.notes ?? []),
        'Fonts that are not installed on this computer and not embedded in the document are replaced, which can move line and page breaks.',
        'Tracked changes are shown as accepted. Comments are not printed. Fields such as a table of contents show the values saved in the file; they are not recalculated.'] } },

    { id: 'docx-to-html', name: 'Word to HTML', description: 'Turn a DOCX into clean semantic HTML, or into HTML that looks like the printed page.', keywords: ['docx html', 'word to html', 'web page'],
      inputs: [DOCX_IN],
      options: [
        { id: 'style', label: 'Output', kind: 'select', default: 'clean', choices: [{ value: 'clean', label: 'Clean HTML (headings, lists, tables)' }, { value: 'faithful', label: 'Looks like the page (inline styles)' }],
          help: 'Clean HTML keeps the structure and drops fonts, colours and page layout: best for pasting into a website or CMS. Looks like the page keeps the appearance with generated CSS classes: best for viewing, not for editing.' },
        { id: 'images', label: 'Pictures', kind: 'select', default: 'embed', choices: [{ value: 'embed', label: 'Embed in the HTML' }, { value: 'drop', label: 'Leave out' }], showIf: (o) => o.style !== 'faithful', help: 'Embedded pictures are stored inside the HTML file as data URLs, so the file works on its own but is larger.' },
        { id: 'page', label: 'Complete page', kind: 'toggle', default: true, showIf: (o) => o.style !== 'faithful', help: 'On: a full HTML document with a small stylesheet. Off: only the content, ready to paste into an existing page.' },
      ],
      help: {
        summary: 'Converts a Word document to HTML. Clean output maps Word styles to real HTML elements (Heading 1 to h1, lists to ul and ol, tables to table) and leaves presentation out.',
        notes: [
          'Clean HTML keeps: headings, paragraphs, bold, italic, underline, strikethrough, superscript and subscript, links, bullet and numbered lists with nesting, tables with merged cells, pictures, footnotes and endnotes. It drops: fonts, sizes, colours, alignment, columns, headers, footers, page breaks and text boxes.',
          'Paragraphs that use custom style names come out as plain paragraphs. The Notes tab lists every style that was not recognised.',
          'Looks like the page needs a browser and produces much larger HTML with generated class names.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        if (ctx.opt.style === 'faithful') {
          const { renderDocx } = await import('~/tools/pdf/_office');
          const r = await renderDocx(f);
          try { return { kind: 'html', html: r.html, source: r.html, filename: rename(f.name, '', 'html') }; } finally { r.dispose(); }
        }
        const { html, warnings } = await mammothHtml(f, ctx.opt.images === 'drop' ? 'drop' : 'embed');
        const title = rename(f.name, '', '').replace(/\.$/, '');
        const page = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>${title.replace(/[<&]/g, '')}</title>\n<style>${PAGE_CSS}</style>\n</head>\n<body>\n${html}\n</body>\n</html>\n`;
        const out: Output = { kind: 'html', html: page, source: ctx.opt.page === false ? html : page, filename: rename(f.name, '', 'html') };
        if (!warnings.length) return out;
        return { kind: 'multi', parts: [{ title: 'HTML', output: out }, { title: 'Notes', output: { kind: 'table', columns: ['Note'], rows: warnings.map((w) => [w]) } }] };
      } },

    { id: 'docx-to-markdown', name: 'Word to Markdown', description: 'Turn a DOCX into Markdown with headings, lists, tables, links and pictures.', keywords: ['docx md', 'word to markdown', 'md'],
      inputs: [DOCX_IN],
      options: [{ id: 'images', label: 'Pictures', kind: 'select', default: 'files', choices: [{ value: 'files', label: 'Save as files in an images folder' }, { value: 'embed', label: 'Embed as data URLs' }, { value: 'drop', label: 'Leave out' }],
        help: 'Save as files gives a zip with the Markdown file and an images folder it links to. Embedded data URLs keep everything in one file, but many Markdown viewers do not show them.' }],
      help: {
        summary: 'Converts a Word document to GitHub-flavoured Markdown: # headings, - lists, numbered lists, pipe tables, links, bold, italic, strikethrough and pictures.',
        notes: [
          'Markdown has no fonts, colours, alignment, columns, headers or footers, so those are dropped. Merged table cells are written as separate cells. Line breaks inside a table cell become <br>.',
          'Footnotes are kept as numbered links to a list at the end.',
          'With Save as files, download the zip from the Files tab: it holds the .md file and the pictures at the paths the Markdown uses.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const sink: { name: string; bytes: Uint8Array; type: string }[] = [];
        const mode = ctx.opt.images === 'embed' ? 'embed' : ctx.opt.images === 'drop' ? 'drop' : 'collect';
        const { html } = await mammothHtml(f, mode, sink);
        const md = await toMarkdown(html);
        const name = rename(f.name, '', 'md');
        const code: Output = { kind: 'code', value: md, language: 'markdown', filename: name };
        if (!sink.length) return code;
        const zip = await zipFiles([{ blob: blobOf(md, 'text/markdown'), filename: name }, ...sink.map((s) => ({ blob: blobOf(s.bytes, s.type), filename: `images/${s.name}` }))]);
        return { kind: 'multi', parts: [{ title: 'Markdown', output: code }, { title: 'Files', output: { kind: 'files', files: [{ blob: zip, filename: rename(f.name, '-markdown', 'zip') }, ...sink.map((s) => ({ blob: blobOf(s.bytes, s.type), filename: s.name }))] } }] };
      } },

    { id: 'docx-to-text', name: 'Word to plain text', description: 'Extract the text of a DOCX, one line per paragraph, with tables as tab-separated rows.', keywords: ['docx txt', 'word to text', 'extract text'],
      inputs: [DOCX_IN],
      options: [
        { id: 'headers', label: 'Include headers and footers', kind: 'toggle', default: false },
        { id: 'notes', label: 'Include footnotes and endnotes', kind: 'toggle', default: true },
        { id: 'lists', label: 'Mark list items with a dash', kind: 'toggle', default: true, help: 'List numbers and bullets are generated by Word and are not stored as text, so list items are marked with "- " and indented by level instead.' },
        { id: 'tables', label: 'Tables', kind: 'select', default: 'tabs', choices: [{ value: 'tabs', label: 'One line per row, cells separated by tabs' }, { value: 'lines', label: 'One line per cell' }] },
      ],
      help: {
        summary: 'Extracts the text of a Word document as plain UTF-8 text. Each paragraph becomes one line; table rows become lines with a tab between cells, which paste straight into a spreadsheet.',
        notes: ['Text that was deleted with tracked changes is left out; inserted text is kept.', 'Text inside text boxes and shapes is included where the paragraph that anchors the shape sits. Pictures, charts and equations have no text and are skipped.', 'The Summary tab gives word and character counts.'],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const { Pkg, docxText, countWords } = await import('./_word');
        const text = await docxText(await Pkg.open(f), { headers: !!ctx.opt.headers, notes: ctx.opt.notes !== false, listMarks: ctx.opt.lists !== false, tables: ctx.opt.tables === 'lines' ? 'lines' : 'tabs' });
        return { kind: 'multi', parts: [{ title: 'Text', output: { kind: 'code', value: text, filename: rename(f.name, '', 'txt') } }, { title: 'Summary', output: { kind: 'kv', rows: [
          { label: 'Words', value: countWords(text).toLocaleString('en-GB') }, { label: 'Characters', value: text.length.toLocaleString('en-GB') },
          { label: 'Characters without spaces', value: text.replace(/\s/g, '').length.toLocaleString('en-GB') }, { label: 'Lines', value: (text ? text.split('\n').length : 0).toLocaleString('en-GB') }] } }] };
      } },

    { id: 'docx-to-images', name: 'Word to images', usesBackendWhenAvailable: true, live: false, description: 'Save each page of a DOCX as a PNG or JPG picture.', keywords: ['docx png', 'docx jpg', 'word to image', 'page images'],
      inputs: [DOCX_IN],
      options: [
        { id: 'format', label: 'Format', kind: 'select', default: 'png', choices: [{ value: 'png', label: 'PNG (sharp text)' }, { value: 'jpg', label: 'JPG (smaller)' }] },
        { id: 'dpi', label: 'Resolution', kind: 'number', default: 150, min: 50, max: 400, step: 10, unit: 'DPI', help: 'Dots per inch. 96 suits screens, 150 is a good default, 300 is print quality and makes large files.' },
        { id: 'zip', label: 'One zip file', kind: 'toggle', default: false },
      ],
      help: {
        summary: 'Turns each page of a Word document into a picture. The document is first converted to PDF (see Word to PDF for how) and each PDF page is then drawn at the resolution you choose.',
        notes: ['Page breaks are the ones the PDF step produced, which can differ slightly from Word when a font is missing on this computer.', 'A page at 300 DPI is about 2480 by 3508 pixels for A4.', 'Needs a browser to draw the pages; with the backend running the pages are sharper because text is drawn from the PDF rather than from a screenshot.'],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const { docxToPdfBlob } = await import('./_wordPdf');
        const pdf = await docxToPdfBlob(f, ctx.api, ctx.signal);
        const J = await import('~/tools/pdf/_pdfjs');
        const doc = await J.openPdf(pdf.blob);
        const jpg = ctx.opt.format === 'jpg', scale = Math.min(400, Math.max(50, Number(ctx.opt.dpi) || 150)) / 72;
        const files: { blob: Blob; filename: string }[] = [];
        try {
          const pad = String(doc.numPages).length;
          for (let i = 1; i <= doc.numPages; i++) {
            ctx.signal.throwIfAborted();
            const canvas = await J.renderPage(await doc.getPage(i), scale);
            files.push({ blob: await J.canvasToBlob(canvas, jpg ? 'image/jpeg' : 'image/png', jpg ? 0.9 : undefined), filename: rename(f.name, `-page-${String(i).padStart(pad, '0')}`, jpg ? 'jpg' : 'png') });
            canvas.width = canvas.height = 0;
          }
        } finally { await J.closePdf(doc); }
        const out = ctx.opt.zip ? [{ blob: await zipFiles(files), filename: rename(f.name, '-pages', 'zip') }] : files;
        return fileOut(out, [{ label: 'Pages', value: String(files.length) }, { label: 'Method used for layout', value: pdf.engine }]);
      } },

    { id: 'markdown-to-docx', name: 'Markdown to Word', description: 'Make a DOCX from Markdown with real headings, lists, tables, pictures, links and code blocks.', keywords: ['md to docx', 'markdown word', 'md docx'],
      inputs: [{ id: 'src', kind: 'code', language: 'markdown', label: 'Markdown', sample: '# Project plan\n\nA short **summary** with a [link](https://example.com) and `inline code`.\n\n## Steps\n\n1. Collect requirements\n   - interviews\n   - survey\n2. Build\n3. Review\n\n| Phase | Owner | Weeks |\n|---|---|---|\n| Design | Ada | 2 |\n| Build | Grace | 6 |\n\n```js\nconsole.log("hello");\n```\n\n> Quoted note.\n' },
        { id: 'file', kind: 'file', accept: '.md,.markdown,.txt,text/markdown,text/plain', label: 'Or a Markdown file' }],
      options: BUILD_OPTIONS,
      help: {
        summary: 'Builds a Word document from Markdown. Headings use Word\'s Heading 1 to 6 styles (so the navigation pane and an automatic table of contents work), lists are real Word lists, tables are Word tables and code blocks are set in a monospaced, shaded style.',
        steps: ['Type or paste Markdown, or choose a .md file (the file is used when both are given).', 'Set page size, margins and font.', 'Download the .docx from the File tab.'],
        notes: [
          'Supported: headings, bold, italic, strikethrough, inline code, fenced and indented code blocks, block quotes, nested bullet and numbered lists, task lists (as box characters), tables with alignment ignored, links, horizontal rules, pictures and inline HTML.',
          'Pictures are embedded when they are data URLs or web addresses that this app is allowed to fetch. Pictures given as relative file paths cannot be read from here and are left out; the Summary tab lists them. WebP and SVG pictures are converted to PNG.',
          'YAML front matter at the top is not printed; its title becomes the document title property.',
          'Code is not syntax-coloured. Footnote syntax and maths are written as plain text.',
        ],
      },
      run: async (ctx) => {
        const { text, name } = await source(ctx);
        const B = await import('./_wordBuild');
        const { marked } = await import('marked');
        const r = await B.markdownToDocx(text, buildOpts(ctx.opt), ctx.signal);
        return built(r, name === 'document.txt' ? 'document.docx' : rename(name, '', 'docx'), await marked.parse(text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, ''), { gfm: true, async: true }));
      } },

    { id: 'html-to-docx', name: 'HTML to Word', description: 'Make a DOCX from HTML, keeping headings, lists, tables, pictures, links and basic text formatting.', keywords: ['html docx', 'html to word', 'web page to word'],
      inputs: [{ id: 'src', kind: 'code', language: 'html', label: 'HTML', sample: '<h1>Meeting notes</h1>\n<p>Held on <b>Monday</b>. See the <a href="https://example.com/agenda">agenda</a>.</p>\n<ul>\n  <li>Budget approved\n    <ul><li>Hardware</li><li>Travel</li></ul>\n  </li>\n  <li>Next review in May</li>\n</ul>\n<table>\n  <tr><th>Action</th><th>Owner</th></tr>\n  <tr><td>Send summary</td><td>Lin</td></tr>\n</table>\n<pre><code>SELECT * FROM actions;</code></pre>' },
        { id: 'file', kind: 'file', accept: '.html,.htm,text/html', label: 'Or an HTML file' }],
      options: BUILD_OPTIONS,
      help: {
        summary: 'Builds a Word document from HTML. Structure is converted to real Word structures; page design is not copied.',
        notes: [
          'Converted: h1 to h6, p, br, strong/b, em/i, u, s/del, sup, sub, mark, code, pre, blockquote, ul and ol with nesting, li, table with th, colspan and rowspan and cell background colours, a (web, mailto and tel links), img, hr, dl, figure and figcaption. Inline styles for bold, italic, underline, text colour and text alignment are read.',
          'Not converted: stylesheets and classes, fonts and sizes from CSS, floats, flex and grid layouts, forms, scripts, video and iframes. A page that depends on CSS for its layout comes out as a simple top-to-bottom document.',
          'An element styled with page-break-before or page-break-after: always starts a new page.',
          'Pictures must be data URLs or addresses this app can fetch. Others are left out and listed in the Summary tab.',
        ],
      },
      run: async (ctx) => {
        const { text, name } = await source(ctx);
        const B = await import('./_wordBuild');
        const title = /<title[^>]*>([^<]*)<\/title>/i.exec(text)?.[1]?.trim();
        const r = await B.htmlToDocx(text, { ...buildOpts(ctx.opt), title }, ctx.signal);
        return built(r, name === 'document.txt' ? `${safeName(title ?? 'document')}.docx` : rename(name, '', 'docx'));
      } },

    { id: 'text-to-docx', name: 'Text to Word', description: 'Make a DOCX from plain text, with optional detection of lists and links.', keywords: ['txt docx', 'text to word', 'plain text'],
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'Quarterly update\n\nSales rose in every region.\nThe full figures are at https://example.com/q3\n\n- North: up 4%\n- South: up 7%\n\n1. Review targets\n2. Publish report' },
        { id: 'file', kind: 'file', accept: '.txt,.text,.log,text/plain', label: 'Or a text file' }],
      options: [
        { id: 'paragraphs', label: 'A new paragraph starts', kind: 'select', default: 'blank', choices: [{ value: 'blank', label: 'After a blank line' }, { value: 'line', label: 'On every line' }], help: 'After a blank line: lines that follow each other stay in one paragraph with line breaks. On every line: each line is its own paragraph.' },
        { id: 'detect', label: 'Detect lists and links', kind: 'toggle', default: true, help: 'Lines starting with -, * or a bullet become a bullet list; lines starting with 1. or a) become a numbered list; indentation gives nesting; web addresses become links.' },
        { id: 'mono', label: 'Keep exact spacing (monospaced)', kind: 'toggle', default: false, help: 'For logs, code and text aligned with spaces: every space and line break is kept and the text is set in a monospaced font.' },
        ...BUILD_OPTIONS,
      ],
      help: {
        summary: 'Puts plain text into a Word document. Use it to turn notes, logs or exported text into a file that can be formatted and printed.',
        notes: ['The text is read as UTF-8. A file in another encoding may show wrong characters; convert it first with the Text tools.', 'Headings are not guessed. Use Markdown to Word when the text has # headings.'],
      },
      run: async (ctx) => {
        const { text, name } = await source(ctx);
        const B = await import('./_wordBuild');
        const html = B.textToHtml(text, { paragraphs: ctx.opt.paragraphs === 'line' ? 'line' : 'blank', detect: ctx.opt.detect !== false, mono: !!ctx.opt.mono });
        const r = await B.htmlToDocx(html, buildOpts(ctx.opt), ctx.signal);
        return built(r, name === 'document.txt' ? 'document.docx' : rename(name, '', 'docx'));
      } },

    { id: 'document-convert', name: 'ODT, RTF and older Word files', live: false, usesBackendWhenAvailable: true,
      description: 'Convert OpenDocument text (.odt), RTF, older Word (.doc), WordPerfect and Pages files to Word, PDF, ODT, RTF, HTML, Markdown or text, and Word files to ODT or RTF.',
      keywords: ['odt to docx', 'odt to pdf', 'rtf to docx', 'rtf to pdf', 'doc to docx', 'docx to odt', 'docx to rtf', 'opendocument', 'libreoffice writer', 'wordpad', 'rich text', 'wordperfect', 'pages to word'],
      bulk: { input: 'files', output: 'files', target: 'file' },
      inputs: [{ id: 'file', kind: 'file', accept: '.odt,.fodt,.ott,.rtf,.doc,.dot,.docx,.docm,.wpd,.wps,.pages,application/vnd.oasis.opendocument.text,application/rtf,text/rtf,application/msword', label: 'Document (.odt, .rtf, .doc, .docx, .wpd, .pages)' }],
      options: [
        { id: 'to', label: 'To', kind: 'select', default: 'docx', choices: DOC_TARGETS },
        { id: 'engine', label: 'Convert with', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Best available' }, { value: 'device', label: 'This device only' }, { value: 'libreoffice', label: 'LibreOffice on the Devvy engine' }],
          help: 'Best available uses LibreOffice on the Devvy engine when it is installed, for Word, PDF, ODT and RTF results, and this device otherwise. This device only never sends the file anywhere. Older .doc, WordPerfect and Pages files can only be read by LibreOffice.' },
      ],
      help: {
        summary: 'Converts the other word-processor formats: OpenDocument text from LibreOffice and Google Docs (.odt), Rich Text (.rtf) from WordPad and TextEdit, older Word 97-2003 files (.doc), WordPerfect (.wpd), Works (.wps) and Apple Pages. Word files (.docx) can also be turned into ODT or RTF here.',
        steps: ['Add the file.', 'Choose what it should become under To.', 'Press Run. The Notes tab says how it was converted; Content preview shows what was read.'],
        notes: [
          'With "This device only" (nothing uploaded), ODT and RTF are read and written with headings, paragraphs, bold, italic, underline, strikethrough, colours, links, bulleted and numbered lists, tables (merged cells too), pictures and footnotes. Page size, margins, fonts, text boxes, headers and footers are not kept. PDF made this way is printed by the Devvy engine\'s browser when it runs, and drawn as page pictures otherwise.',
          'With the Devvy desktop app running and LibreOffice installed, Best available sends Word, PDF, ODT and RTF conversions to LibreOffice, which keeps the layout closely. HTML, Markdown and text are always made on this device from ODT, RTF and Word files.',
          'Older Word (.doc and .dot), WordPerfect (.wpd), Works (.wps) and Apple Pages (.pages) files can only be read by LibreOffice on the Devvy engine. Without it the result says what is missing; for a Pages file, PDF Convert can still give its preview PDF.',
          'RTF pictures in PNG and JPEG are kept; Windows metafile pictures are left out. Footnotes from ODT files are numbered and placed at the end.',
        ],
      },
      run: async (ctx) => (await import('./_docConvert')).runDocumentConvert(ctx) },

    { id: 'to-odt-rtf', name: 'Markdown, HTML or text to ODT or RTF',
      description: 'Make an OpenDocument text (.odt) or Rich Text (.rtf) file from Markdown, HTML or plain text, on this device.',
      keywords: ['markdown to odt', 'html to odt', 'text to odt', 'markdown to rtf', 'html to rtf', 'txt to rtf', 'make odt', 'make rtf'],
      bulk: { input: 'both', output: 'files' },
      inputs: [{ id: 'src', kind: 'code', language: 'markdown', label: 'Markdown, HTML or text', sample: '# Meeting notes\n\nHeld on **Monday**. See the [agenda](https://example.com/agenda).\n\n- Budget approved\n- Next review in May\n\n| Action | Owner |\n|---|---|\n| Send summary | Lin |\n' },
        { id: 'file', kind: 'file', accept: '.md,.markdown,.html,.htm,.txt,text/markdown,text/html,text/plain', label: 'Or a file' }],
      options: [
        { id: 'to', label: 'To', kind: 'select', default: 'odt', choices: [{ value: 'odt', label: 'OpenDocument text (.odt)' }, { value: 'rtf', label: 'Rich Text (.rtf)' }] },
        { id: 'from', label: 'Read as', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect' }, { value: 'markdown', label: 'Markdown' }, { value: 'html', label: 'HTML' }, { value: 'text', label: 'Plain text' }], help: 'Detect goes by the file extension, and by whether pasted text starts with an HTML tag.' },
      ],
      help: {
        summary: 'Builds an .odt for LibreOffice, Google Docs and Word, or an .rtf for WordPad, TextEdit and any word processor, from Markdown, HTML or text. Headings, lists, tables, links, bold and italic become real document structure.',
        notes: ['Everything runs on this device.', 'Pictures are kept when they are data URLs in the HTML or Markdown; pictures given as web addresses or file paths are left out.', 'For a Word file use Markdown to Word, HTML to Word or Text to Word.'],
      },
      run: async (ctx) => (await import('./_docConvert')).runToOdtRtf(ctx) },

    { id: 'pdf-to-docx', name: 'PDF to Word', live: false, description: 'Rebuild an editable DOCX from a PDF: paragraphs, headings, lists, tables and pictures.', keywords: ['pdf to word', 'pdf docx', 'edit pdf text', 'pdf to doc'],
      inputs: [{ id: 'file', kind: 'file', accept: ACCEPT.pdf, label: 'PDF' }],
      options: [
        { id: 'tables', label: 'Detect tables', kind: 'toggle', default: true, help: 'Rows of text separated by columns of white space become Word tables. Turn this off if ordinary text is being put into tables.' },
        { id: 'images', label: 'Include pictures', kind: 'toggle', default: true },
        { id: 'edges', label: 'Remove repeated headers, footers and page numbers', kind: 'toggle', default: true, help: 'Lines that repeat at the top or bottom of at least half the pages are left out so they do not interrupt the text. Needs three pages or more.' },
        { id: 'breaks', label: 'Start a new page for each PDF page', kind: 'toggle', default: false, help: 'Off lets the text flow, which is easier to edit. On keeps each PDF page\'s content on its own page.' },
        { id: 'password', label: 'PDF password', kind: 'text', default: '', help: 'Only needed for a PDF that asks for a password to open.' },
      ],
      help: {
        summary: 'Rebuilds a Word document from a PDF so the text can be edited. A PDF stores positioned characters, not paragraphs, so the structure is worked out from where the text sits: lines are joined into paragraphs, larger text becomes headings, bullet and number markers become lists, and text separated by aligned columns of white space becomes tables.',
        steps: ['Add the PDF and press Run.', 'Open the Content preview tab to check what was recognised.', 'If normal text ended up in tables, turn Detect tables off and run again.', 'Download the .docx and tidy it in Word.'],
        notes: [
          'This is an approximation. It works well on reports, letters, articles and simple tables. Complex layouts are simplified: text boxes, sidebars, forms, text wrapped around pictures, rotated text and multi-level table headers do not come back as they looked. Two-column pages are read left column first.',
          'Fonts and exact sizes are not copied: the result uses one font with Word heading styles, and keeps bold and italic. Colours, line spacing and exact positions are dropped.',
          'Heading levels come from font size relative to the body text: about 1.6 times or more is Heading 1, 1.3 times Heading 2, 1.12 times Heading 3. A short all-bold line is Heading 4.',
          'A scanned PDF has no text to rebuild. Run it through PDF OCR in the PDF category first; this tool tells you when it finds no text.',
          'Pictures are placed in reading order as separate paragraphs, not at their exact position. Vector drawings and charts drawn with lines are not pictures in the PDF and are left out.',
          'Everything runs on this device; the PDF is not uploaded.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const [J, L, B] = await Promise.all([import('~/tools/pdf/_pdfjs'), import('./_wordFromPdf'), import('./_wordBuild')]);
        const pdf = await J.openPdf(f, String(ctx.opt.password || '') || undefined);
        try {
          const pages: { items: import('./_wordFromPdf').Item[]; width: number; height: number }[] = [];
          for (let i = 1; i <= pdf.numPages; i++) { ctx.signal.throwIfAborted(); pages.push(await J.pageItems(await pdf.getPage(i))); }
          const chars = pages.reduce((n, p) => n + p.items.reduce((m, it) => m + it.str.replace(/\s/g, '').length, 0), 0);
          if (chars < 5 && !ctx.opt.images) throw new Error('This PDF has no text to rebuild; it looks like a scan. Run it through PDF OCR in the PDF category first.');
          const body = L.bodySizeOf(pages.map((p) => p.items));
          const lined = pages.map((p) => ({ lines: L.toLines(p.items), height: p.height, width: p.width }));
          const drop = ctx.opt.edges !== false ? L.repeatedEdges(lined) : new Set();
          const blocks: import('./_wordFromPdf').Block[] = [];
          let pictures = 0;
          for (let i = 0; i < lined.length; i++) {
            ctx.signal.throwIfAborted();
            const page = L.layoutLines(lined[i].lines.filter((l) => !drop.has(l)), lined[i].width, { bodySize: body, tables: ctx.opt.tables !== false });
            if (ctx.opt.images !== false) {
              try {
                const p = await pdf.getPage(i + 1);
                for (const pl of (await J.pageImagePlacements(p)).slice(0, 40)) {
                  const m = pl.matrix, w = Math.hypot(m[0], m[1]), h = Math.hypot(m[2], m[3]);
                  if (w < 12 || h < 12) continue;
                  const canvas = await J.imageCanvas(p, (pl.inline as object) ?? pl.id);
                  if (!canvas) continue;
                  const ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]];
                  page.push({ kind: 'image', src: canvas.toDataURL('image/png'), width: w * (96 / 72), height: h * (96 / 72), y: Math.min(...ys) });
                  pictures++;
                }
              } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; /* pictures are optional */ }
            }
            page.sort((a, b) => a.y - b.y);
            if (i > 0 && ctx.opt.breaks && page.length) blocks.push({ kind: 'pagebreak', y: 0 });
            blocks.push(...page);
          }
          if (!blocks.length) throw new Error('This PDF has no text to rebuild; it looks like a scan. Run it through PDF OCR in the PDF category first.');
          const html = L.blocksToHtml(blocks);
          const first = pages[0];
          const landscape = first.width > first.height;
          const short = Math.min(first.width, first.height);
          const r = await B.htmlToDocx(html, { page: Math.abs(short - 612) < Math.abs(short - 595) ? 'Letter' : 'A4', landscape, marginMm: 22, size: Math.min(14, Math.max(9, Math.round(body))) }, ctx.signal);
          const count = (k: string) => blocks.filter((b) => b.kind === k).length;
          const out = built(r, rename(f.name, '', 'docx'), html) as Extract<Output, { kind: 'multi' }>;
          out.parts[1] = { title: 'Summary', output: { kind: 'kv', rows: [
            { label: 'PDF pages', value: String(pdf.numPages) }, { label: 'Headings', value: String(count('heading')) }, { label: 'Paragraphs', value: String(count('para')) },
            { label: 'List items', value: String(count('list')) }, { label: 'Tables', value: String(count('table')) }, { label: 'Pictures', value: String(pictures) },
            { label: 'Repeated header and footer lines removed', value: String(drop.size) }, { label: 'Body text size found', value: `${body} pt` },
            { label: 'Fidelity', value: 'Approximate: structure is rebuilt from text positions. Check the result against the PDF.' }] } };
          return out;
        } finally { await J.closePdf(pdf); }
      } },
  ],
});
