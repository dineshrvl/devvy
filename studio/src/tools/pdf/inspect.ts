import { defineTool, type KvRow, type Output } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { countWords, MM, nearestSize, pixelDiff } from './_pages';

const pdf = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'PDF' };
const pct = (n: number, of: number) => (of > 0 ? `${((n / of) * 100).toFixed(1)}%` : '-');
const r1 = (n: number) => Math.round(n * 10) / 10;

async function load(f: File, ignoreEncryption = false) {
  const [P, I] = await Promise.all([import('./_pdf'), import('./_inspect')]);
  const bytes = await P.readBytes(f);
  return { P, I, bytes, doc: await P.loadDoc(bytes, { ignoreEncryption }) };
}

/** Unified-style text for one page: unchanged lines are indented, changes carry + or -. */
export function diffText(parts: { value: string; added?: boolean; removed?: boolean }[], context = 2): { text: string; added: number; removed: number } {
  let added = 0, removed = 0;
  const out: string[] = [];
  parts.forEach((p, idx) => {
    const lines = p.value.replace(/\n$/, '').split('\n');
    if (p.added) { added += lines.length; lines.forEach((l) => out.push(`+ ${l}`)); return; }
    if (p.removed) { removed += lines.length; lines.forEach((l) => out.push(`- ${l}`)); return; }
    if (lines.length <= context * 2 + 1) { lines.forEach((l) => out.push(`  ${l}`)); return; }
    if (idx > 0) lines.slice(0, context).forEach((l) => out.push(`  ${l}`));
    out.push(`  ... ${lines.length - (idx > 0 ? context : 0) - (idx < parts.length - 1 ? context : 0)} unchanged lines ...`);
    if (idx < parts.length - 1) lines.slice(-context).forEach((l) => out.push(`  ${l}`));
  });
  return { text: out.join('\n'), added, removed };
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface VisualRow { page: number; status: string; percent: number; a?: string; b?: string; diff?: string }

/** A self-contained page-by-page report: original, changed and the differences highlighted. */
export function visualReport(nameA: string, nameB: string, rows: VisualRow[], note = ''): string {
  const cell = (src: string | undefined, label: string) => (src ? `<figure><img src="${src}" alt="${label}" loading="lazy"><figcaption>${label}</figcaption></figure>` : `<figure class="none"><div>No page</div><figcaption>${label}</figcaption></figure>`);
  const body = rows.map((r) => `<section class="${r.percent > 0 || r.status !== 'Same' ? 'changed' : 'same'}" id="page-${r.page}">
<h2>Page ${r.page} <span>${escHtml(r.status)}${r.percent > 0 ? ` · ${r.percent < 0.01 ? '&lt;0.01' : r.percent.toFixed(2)}% of the page differs` : ''}</span></h2>
<div class="row">${cell(r.a, 'Original')}${cell(r.b, 'Changed')}${cell(r.diff, 'Differences')}</div>
</section>`).join('\n');
  const changed = rows.filter((r) => r.status !== 'Same').length;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PDF comparison</title>
<style>
body{margin:0;padding:16px;font:13px/1.4 -apple-system,"Segoe UI",Helvetica,Arial,sans-serif;color:#111;background:#f1f1f4}
header{margin-bottom:12px}h1{font-size:16px;margin:0 0 4px}header p{margin:2px 0;color:#555}
label{display:inline-flex;gap:6px;align-items:center;margin-top:6px;color:#333}
section{background:#fff;border:1px solid #d9d9df;border-radius:8px;margin-bottom:14px;padding:10px}
section.changed{border-color:#e6007e}h2{font-size:13px;margin:0 0 8px}h2 span{font-weight:400;color:#666;margin-left:6px}section.changed h2 span{color:#b4005f}
.row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}figure{margin:0}
img{display:block;width:100%;height:auto;border:1px solid #ccc;background:#fff}figcaption{font-size:11px;color:#666;margin-top:3px;text-align:center}
.none div{aspect-ratio:3/4;display:flex;align-items:center;justify-content:center;border:1px dashed #bbb;color:#999}
#only:checked~main section.same{display:none}
</style></head><body>
<header><h1>${changed ? `${changed} of ${rows.length} page${rows.length === 1 ? '' : 's'} look different` : 'The pages look identical'}</h1>
<p>Original: ${escHtml(nameA)}</p><p>Changed: ${escHtml(nameB)}</p>${note ? `<p>${escHtml(note)}</p>` : ''}
<p>Differences are painted in magenta over a faded copy of the changed page.</p></header>
<input type="checkbox" id="only"${changed && changed < rows.length ? ' checked' : ''}> <label for="only">Show only pages that differ</label>
<main>
${body}
</main></body></html>`;
}

export const normaliseText = (s: string) => s.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

/**
 * Decode one stored image with pdf.js by drawing it alone on a page of its own pixel size. This covers the
 * formats the reader in `_images` does not: CCITT fax, JBIG2, JPEG 2000, stencil masks and unusual colour spaces.
 */
async function decodeWithPdfjs(P: typeof import('./_pdf'), doc: import('pdf-lib').PDFDocument, img: import('./_images').ImageInfo): Promise<HTMLCanvasElement | null> {
  if (!img.width || !img.height) return null;
  const { PDFDocument, PDFObjectCopier, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = P.lib;
  const out = await PDFDocument.create();
  const ref = out.context.register(PDFObjectCopier.for(doc.context, out.context).copy(img.stream));
  // Page sizes are limited to 14400 units, so very large images get a smaller page and a matching render scale.
  const k = Math.min(1, 14000 / Math.max(img.width, img.height));
  const page = out.addPage([img.width * k, img.height * k]);
  const name = page.node.newXObject('Im', ref);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(img.width * k, 0, 0, img.height * k, 0, 0), drawObject(name), popGraphicsState());
  const J = await import('./_pdfjs');
  const view = await J.openPdf(await out.save());
  try {
    const canvas = await J.renderPage(await view.getPage(1), 1 / k, img.stencil || img.hasAlpha ? 'rgba(0,0,0,0)' : '#ffffff');
    if (canvas.width === img.width && canvas.height === img.height) return canvas;
    const exact = document.createElement('canvas');
    exact.width = img.width; exact.height = img.height;
    exact.getContext('2d')!.drawImage(canvas, 0, 0, img.width, img.height);
    return exact;
  } finally { await J.closePdf(view); }
}

export default defineTool({
  id: 'pdf-inspect', name: 'PDF Inspect', category: 'pdf', icon: 'FileSearch',
  description: 'Look inside a PDF: properties, pages, fonts, images, attachments, structure, size and text.',
  keywords: ['pdf', 'info', 'metadata', 'analyse', 'properties'],
  modes: [
    { id: 'pdf-inspector', name: 'Properties', description: 'View the document information, and change the title, author, subject or keywords.', keywords: ['metadata', 'info', 'title', 'author', 'edit'],
      inputs: [pdf],
      options: [
        { id: 'title', label: 'New title', kind: 'text', placeholder: 'Leave empty to keep', help: 'Fill any of these boxes to get a copy of the PDF with the new values.' },
        { id: 'author', label: 'New author', kind: 'text', placeholder: 'Leave empty to keep' },
        { id: 'subject', label: 'New subject', kind: 'text', placeholder: 'Leave empty to keep' },
        { id: 'keywords', label: 'New keywords', kind: 'text', placeholder: 'Comma separated' },
      ],
      help: {
        summary: 'Shows the basic facts about a PDF: page count, version, title, author, the software that made it, dates, page size, and whether it has form fields, bookmarks or attachments. Fill in any of the New boxes to get a copy with those properties changed.',
        steps: [
          'Add a PDF to read its properties.',
          'To change the title, author, subject or keywords, type the new value. Boxes left empty keep the current value.',
          'Download the copy from the Updated PDF tab. Its name ends in -edited.',
        ],
        notes: [
          'For a password-protected PDF the title, author and other document information stay hidden, and nothing can be changed until it is unlocked.',
          'A property cannot be emptied here, only replaced. To clear them all, use Remove metadata in PDF Security and Size.',
          '"Tagged for accessibility" means the file carries the structure information screen readers use. "Fast web view" means the file is arranged so that a browser can show the first page before the whole file has arrived.',
          'Dates are shown in UTC.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const { P, I, bytes, doc } = await load(f, true);
        const enc = doc.isEncrypted;
        const edits = (['title', 'author', 'subject', 'keywords'] as const).filter((k) => String(ctx.opt[k] ?? '').trim());
        if (edits.length && enc) throw new Error('This PDF is password protected, so its properties cannot be changed. Unlock it first.');
        if (ctx.opt.title?.trim()) doc.setTitle(ctx.opt.title.trim());
        if (ctx.opt.author?.trim()) doc.setAuthor(ctx.opt.author.trim());
        if (ctx.opt.subject?.trim()) doc.setSubject(ctx.opt.subject.trim());
        if (ctx.opt.keywords?.trim()) doc.setKeywords(String(ctx.opt.keywords).split(',').map((s: string) => s.trim()).filter(Boolean));
        const v = I.pdfVersion(bytes, doc);
        const first = doc.getPageCount() ? P.pageView(doc.getPage(0)) : null;
        let fields = 0;
        try { fields = enc ? 0 : doc.getForm().getFields().length; } catch { fields = 0; }
        const rows: KvRow[] = [
          { label: 'File', value: f.name }, { label: 'Size', value: `${formatBytes(f.size)} (${f.size.toLocaleString('en-US')} bytes)` },
          { label: 'Pages', value: String(doc.getPageCount()) }, { label: 'PDF version', value: v.effective },
          { label: 'Password protected', value: enc ? 'Yes' : 'No' },
          ...(enc ? [{ label: 'Document information', value: 'Hidden until the PDF is unlocked' }] : I.metadata(doc).map((m) => ({ label: m.label, value: m.value || '-' }))),
          ...(first ? [{ label: 'First page size', value: `${r1(first.vw / MM)} × ${r1(first.vh / MM)} mm (${nearestSize(first.vw, first.vh)})` }] : []),
          { label: 'Form fields', value: String(fields) },
          ...(enc ? [] : [{ label: 'Bookmarks', value: String(I.listOutline(doc).length) }, { label: 'Attachments', value: String(I.listAttachments(doc).length) }]),
          { label: 'Tagged for accessibility', value: doc.catalog.has(P.lib.PDFName.of('StructTreeRoot')) ? 'Yes' : 'No' },
          { label: 'Fast web view', value: v.linearized ? 'Yes' : 'No' },
        ];
        const info: Output = { kind: 'kv', rows };
        if (!edits.length) return info;
        return { kind: 'multi', parts: [{ title: 'Properties', output: info }, { title: 'Updated PDF', output: await P.pdfOut(doc, rename(f.name, '-edited', 'pdf')) }] };
      } },

    { id: 'pdf-page-counter', name: 'Page count', description: 'Count the pages in one or many PDFs.',
      inputs: [{ id: 'files', kind: 'file', accept: '.pdf,application/pdf', multiple: true, label: 'PDFs' }],
      help: {
        summary: 'Counts the pages in one PDF or in many at once, with a total and a table per file.',
        notes: [
          'Password-protected files are counted too.',
          'A file that cannot be read is listed as "Could not be read" and left out of the total.',
          'The per-file table downloads as CSV, a plain table file that any spreadsheet app opens.',
        ],
      },
      run: async (ctx) => {
        const files = manyFiles(ctx);
        const P = await import('./_pdf');
        const rows: (string | number)[][] = [];
        let total = 0;
        for (const f of files) {
          ctx.signal.throwIfAborted();
          let n = -1;
          try { n = (await P.loadDoc(f, { ignoreEncryption: true })).getPageCount(); } catch { /* try pdf.js below */ }
          if (n < 0) { try { const J = await import('./_pdfjs'); const d = await J.openPdf(f); n = d.numPages; await J.closePdf(d); } catch { n = -1; } }
          if (n > 0) total += n;
          rows.push([f.name, n < 0 ? 'Could not be read' : n, formatBytes(f.size)]);
        }
        const summary: Output = { kind: 'kv', hero: true, rows: [{ label: files.length > 1 ? 'Total pages' : 'Pages', value: total.toLocaleString('en-US'), hint: files.length > 1 ? `${files.length} files` : files[0].name },
          { label: 'Files', value: String(files.length) }, { label: 'Total size', value: formatBytes(files.reduce((n, f) => n + f.size, 0)) }] };
        if (files.length === 1) return summary;
        return { kind: 'multi', parts: [{ title: 'Total', output: summary }, { title: 'Per file', output: { kind: 'table', columns: ['File', 'Pages', 'Size'], rows, filename: 'page-counts.csv' } }] };
      } },

    { id: 'pdf-page-dimensions', name: 'Page sizes', description: 'Width, height, orientation and rotation of every page.', keywords: ['dimensions', 'paper size'],
      inputs: [pdf],
      help: {
        summary: 'Lists the size of every page in points, millimetres and inches, with the nearest standard paper size, the orientation and the rotation. Use it to find odd-sized or sideways pages before printing.',
        notes: [
          'A point (pt) is 1/72 of an inch, the unit PDF files use.',
          'Sizes are of the page as a reader shows it: after any cropping and with rotation applied.',
          'A paper name is given when the page is within 2 points of a standard size (A3 to A6, B5, Letter, Legal, Tabloid, Executive). Anything else is Custom.',
        ],
      },
      run: async (ctx) => {
        const { P, doc } = await load(oneFile(ctx), true);
        const rows = doc.getPages().map((p, i) => {
          const v = P.pageView(p);
          return [i + 1, r1(v.vw), r1(v.vh), r1(v.vw / MM), r1(v.vh / MM), Math.round((v.vw / 72) * 100) / 100, Math.round((v.vh / 72) * 100) / 100,
            nearestSize(v.vw, v.vh), Math.abs(v.vw - v.vh) < 1 ? 'Square' : v.vw > v.vh ? 'Landscape' : 'Portrait', `${v.rot}°`];
        });
        return { kind: 'table', columns: ['Page', 'Width (pt)', 'Height (pt)', 'Width (mm)', 'Height (mm)', 'Width (in)', 'Height (in)', 'Paper', 'Orientation', 'Rotation'], rows, filename: 'page-sizes.csv' };
      } },

    { id: 'pdf-fonts', name: 'Fonts', description: 'List the fonts a PDF uses and whether each is embedded.', keywords: ['typeface', 'embedded'],
      inputs: [pdf],
      help: {
        summary: 'Lists every font the PDF uses and whether the font is stored in the file (embedded). A PDF whose fonts are not embedded can look different on another device or at a print shop.',
        notes: [
          '"Subset" means only the characters the document uses are stored. That is normal and keeps the file small.',
          '"Uses" counts how many font entries in the file share that name, not how much text is set in it.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { I, doc } = await load(oneFile(ctx));
        const fonts = I.listFonts(doc);
        const missing = fonts.filter((f) => !f.embedded).length;
        return { kind: 'multi', parts: [
          { title: 'Fonts', output: { kind: 'table', columns: ['Font', 'Type', 'Encoding', 'Embedded', 'Subset', 'Uses'], rows: fonts.map((f) => [f.name, f.type, f.encoding, f.embedded ? 'Yes' : 'No', f.subset ? 'Yes' : 'No', f.uses]), filename: 'fonts.csv' } },
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [{ label: 'Fonts', value: String(fonts.length) }, { label: 'Embedded', value: String(fonts.length - missing) },
            { label: 'Not embedded', value: String(missing), hint: missing ? 'These rely on fonts installed on the reader\'s device' : undefined }] } },
        ] };
      } },

    { id: 'pdf-images', name: 'Images', description: 'Save the images stored inside a PDF at their full stored resolution, including fax (CCITT), JBIG2 and JPEG 2000 scans.', keywords: ['extract', 'pictures', 'photos'],
      inputs: [pdf],
      options: [
        { id: 'how', label: 'Get', kind: 'select', default: 'extract', choices: [{ value: 'extract', label: 'The embedded images' }, { value: 'render', label: 'A picture of each page' }], help: 'Pages are rendered automatically when no embedded image can be extracted.' },
        { id: 'jp2', label: 'Convert JPEG 2000 images to PNG', kind: 'toggle', default: true, help: 'Most apps cannot open .jp2 files. Turn off to get the original data untouched.', showIf: (o) => o.how === 'extract' },
        { id: 'min', label: 'Skip images smaller than', kind: 'number', default: 32, min: 0, max: 2000, unit: 'px', help: 'Leaves out icons, rules and other fragments whose width or height is below this.', showIf: (o) => o.how === 'extract' },
        { id: 'dpi', label: 'Page picture resolution', kind: 'number', default: 150, min: 36, max: 600, unit: 'DPI', help: 'Used only when pages are rendered as pictures. It has no effect on embedded images, which keep their stored size.' },
      ],
      help: {
        summary: 'Saves the pictures stored inside a PDF as separate files at their full stored size, or renders each whole page as a PNG picture. Use the first to recover photos and scans, the second when you want the page as it looks.',
        steps: [
          'Choose The embedded images to pull the pictures out, or A picture of each page to render the pages.',
          'Download the files. The Embedded images tab lists each stored picture with its size, colour space and how it was saved.',
        ],
        notes: [
          'JPEG pictures are saved as their original data, with no quality loss. Everything else is saved as PNG.',
          'An embedded image is the raw picture, not what you see on the page: it may be rotated, uncropped or split into strips, and text or drawings laid over it are not part of it.',
          'If no embedded image can be saved, including when the PDF has none, the pages are rendered as PNG at the chosen resolution instead, up to the first 300 pages.',
          'Pictures narrower or shorter than the minimum size are skipped. Set it to 0 to keep everything.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const [{ P, doc }, M, { canvasBlob }] = await Promise.all([load(f), import('./_images'), import('~/tools/_shared/image')]);
        const base = f.name.replace(/\.pdf$/i, '');
        const images = M.listImages(doc);
        const files: { blob: Blob; filename: string }[] = [];
        const rows: (string | number)[][] = [];
        const min = Number(ctx.opt.min) || 0;
        let n = 0;
        for (const img of images) {
          ctx.signal.throwIfAborted();
          let saved = 'No';
          if (ctx.opt.how === 'extract' && img.width >= min && img.height >= min) {
            const name = `${base}-image-${String(++n).padStart(3, '0')}`;
            const jpg = M.jpegBytes(img);
            if (jpg) { files.push({ blob: P.toBlob(jpg, 'image/jpeg'), filename: `${name}.jpg` }); saved = 'JPEG (original data)'; }
            else if (img.filters.length === 1 && img.filters[0] === 'JPXDecode' && ctx.opt.jp2 === false) { files.push({ blob: P.toBlob(img.stream.contents, 'image/jp2'), filename: `${name}.jp2` }); saved = 'JPEG 2000 (original data)'; }
            else {
              const px = M.decodeImage(img, doc);
              if (px) { files.push({ blob: await canvasBlob(M.rgbaToCanvas(px), 'png'), filename: `${name}.png` }); saved = 'PNG'; }
              else {
                // Fax (CCITT), JBIG2, JPEG 2000 and other layouts are decoded by pdf.js, which carries decoders for them.
                const canvas = await decodeWithPdfjs(P, doc, img).catch(() => null);
                if (canvas) { files.push({ blob: await canvasBlob(canvas, 'png'), filename: `${name}.png` }); saved = `PNG (decoded from ${img.filters[img.filters.length - 1]?.replace('Decode', '') || 'raw data'})`; canvas.width = canvas.height = 0; }
                else { n--; saved = 'Not supported'; }
              }
            }
          } else if (ctx.opt.how === 'extract') saved = 'Skipped (small)';
          rows.push([`${img.ref.objectNumber} ${img.ref.generationNumber}`, img.width, img.height, img.colorSpace.name, img.bpc, img.filters.join(', ') || 'None', img.hasAlpha ? 'Yes' : 'No', formatBytes(img.bytes), saved]);
        }
        let rendered = false, capped = 0;
        if (!files.length) {
          const J = await import('./_pdfjs');
          const view = await J.openPdf(f);
          const scale = Math.min(600, Math.max(36, Number(ctx.opt.dpi) || 150)) / 72;
          const { MAX_PAGE_PICTURES } = await import('./_limits');
          capped = view.numPages > MAX_PAGE_PICTURES ? view.numPages : 0;
          for (let i = 1; i <= Math.min(view.numPages, MAX_PAGE_PICTURES); i++) {
            ctx.signal.throwIfAborted();
            files.push({ blob: await canvasBlob(await J.renderPage(await view.getPage(i), scale), 'png'), filename: `${base}-page-${String(i).padStart(3, '0')}.png` });
          }
          await J.closePdf(view);
          rendered = true;
        }
        return { kind: 'multi', parts: [
          { title: rendered ? 'Page pictures' : `Images (${files.length})`, output: { kind: 'files', files } },
          ...(capped ? [{ title: 'Note', output: { kind: 'kv' as const, rows: [{ label: 'Pages rendered', value: `The first ${files.length} of ${capped.toLocaleString('en-US')}`, hint: 'Pictures of more pages than this would not fit in the memory of a browser tab. Split the PDF and render each part.' }] } }] : []),
          { title: 'Embedded images', output: { kind: 'table', columns: ['Object', 'Width', 'Height', 'Colour space', 'Bits', 'Compression', 'Transparency', 'Stored size', 'Saved as'], rows, filename: 'images.csv' } },
        ] };
      } },

    { id: 'pdf-attachments', name: 'Attachments', description: 'List and save files attached inside a PDF.', keywords: ['embedded files', 'portfolio'],
      inputs: [pdf],
      help: {
        summary: 'Lists the files attached inside a PDF, such as spreadsheets or source documents, and lets you save them.',
        notes: [
          'Most PDFs have no attachments; the result then says 0.',
          'An attachment whose data cannot be read appears in the Details tab but is not offered for download.',
          'Attachments are saved exactly as stored. Take the usual care before opening files from someone you do not know.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { P, I, doc } = await load(oneFile(ctx));
        const list = I.listAttachments(doc);
        if (!list.length) return { kind: 'kv', hero: true, rows: [{ label: 'Attachments', value: '0', hint: 'This PDF has no attached files' }] };
        const files = list.filter((a) => a.bytes).map((a) => ({ blob: P.toBlob(a.bytes!, a.mime.includes('/') ? a.mime : 'application/octet-stream'), filename: a.name }));
        return { kind: 'multi', parts: [
          { title: `Files (${files.length})`, output: { kind: 'files', files } },
          { title: 'Details', output: { kind: 'table', columns: ['Name', 'Type', 'Size', 'Description'], rows: list.map((a) => [a.name, a.mime || '-', a.bytes ? formatBytes(a.bytes.length) : 'Could not be read', a.description]), filename: 'attachments.csv' } },
        ] };
      } },

    { id: 'pdf-structure', name: 'Structure', description: 'Bookmarks, the object tree and every object in the file.', keywords: ['outline', 'bookmarks', 'objects', 'tree', 'catalog', 'internals'],
      inputs: [pdf],
      options: [{ id: 'depth', label: 'Tree depth', kind: 'range', default: 4, min: 1, max: 8, step: 1, unit: 'levels', help: 'How many levels of nested objects the object tree opens up. Deeper is more complete and much longer.' }],
      help: {
        summary: 'Shows how the file is built inside: a summary of what it holds, its bookmarks, a tree of its internal objects starting from the document root, and a table of every object. Meant for developers and for diagnosing broken or bloated PDFs.',
        notes: [
          'The tree stops after 4,000 lines and shows at most 200 items of any one list. An object referred to more than once is expanded the first time and marked "shown above" after that.',
          'Bookmarks are listed with their page number where the target can be worked out.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const { I, bytes, doc } = await load(f);
        const M = await import('./_images');
        const v = I.pdfVersion(bytes, doc);
        const outline = I.listOutline(doc), objects = I.listObjects(doc), annots = I.annotationCounts(doc);
        const spaces = [...new Set([...I.imageColorSpaces(doc).map((s) => s.space), ...I.pageColorSpaces(doc).flat()])];
        const summary: KvRow[] = [
          { label: 'PDF version', value: v.effective }, { label: 'Pages', value: String(doc.getPageCount()) }, { label: 'Objects', value: String(objects.length) },
          { label: 'Streams', value: String(objects.filter((o) => o.kind === 'Stream').length) }, { label: 'Fonts', value: String(I.listFonts(doc).length) },
          { label: 'Images', value: String(M.listImages(doc).length) }, { label: 'Attachments', value: String(I.listAttachments(doc).length) },
          { label: 'Bookmarks', value: String(outline.length) }, { label: 'Colour spaces', value: spaces.join(', ') || 'None' },
          { label: 'Annotations', value: annots.size ? [...annots].map(([k, n]) => `${k}: ${n}`).join(', ') : 'None' },
          { label: 'Cross-reference', value: v.xrefStream ? 'Compressed stream' : 'Classic table' },
        ];
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', rows: summary } },
          { title: 'Object tree', output: { kind: 'code', language: 'yaml', value: I.dumpTree(doc, doc.catalog, Number(ctx.opt.depth) || 4), filename: rename(f.name, '-tree', 'txt') } },
          { title: 'Bookmarks', output: { kind: 'code', language: 'markdown', value: outline.length ? I.outlineText(outline) : 'This PDF has no bookmarks.', filename: rename(f.name, '-bookmarks', 'txt') } },
          { title: 'Objects', output: { kind: 'table', columns: ['Object', 'Kind', 'Type', 'Stream bytes'], rows: objects.map((o) => [o.ref, o.kind, o.type, o.bytes]), filename: 'objects.csv' } },
        ] };
      } },

    { id: 'pdf-version', name: 'Version', description: 'Which PDF version a file declares.',
      inputs: [pdf],
      help: {
        summary: 'Shows which version of the PDF format a file says it uses and which Acrobat release first supported it. Use it when a system accepts only certain versions, for example "PDF 1.4 or lower".',
        notes: [
          'The version can be written in two places, the file header and the document catalog. The higher of the two applies.',
          'This is the version the file declares. It is not a check that the file uses only features of that version.',
          '"Cross-reference" is the index of objects in the file. A compressed one can only be read by software that supports PDF 1.5 or later.',
        ],
      },
      run: async (ctx) => {
        const { I, bytes, doc } = await load(oneFile(ctx), true);
        const v = I.pdfVersion(bytes, doc);
        return { kind: 'kv', hero: true, rows: [
          { label: 'PDF version', value: v.effective, hint: `First supported by ${v.reader}` },
          { label: 'Version in file header', value: v.header }, { label: 'Version in catalog', value: v.catalog || 'Not set' },
          { label: 'Fast web view (linearised)', value: v.linearized ? 'Yes' : 'No' },
          { label: 'Cross-reference', value: v.xrefStream ? 'Compressed stream (needs PDF 1.5 or later)' : 'Classic table' },
          { label: 'Password protected', value: v.encrypted ? 'Yes' : 'No' },
        ] };
      } },

    { id: 'pdf-size-analyzer', name: 'Size breakdown', description: 'See what makes a PDF large: images, fonts or page content.', keywords: ['file size', 'bloat', 'weight'],
      inputs: [pdf],
      help: {
        summary: 'Breaks the file size down into images, fonts, page content, attachments and other data: by kind, by page and by largest object. Use it to see why a PDF is big before trying to shrink it.',
        notes: [
          'Sizes are of the data as stored in the file, which is usually compressed.',
          'A picture used on several pages is counted on each of them in the By page tab, so that tab can add up to more than the file size.',
          '"Structure and other objects" is whatever is left after all data streams are counted.',
          'If images take most of the space, Compress in PDF Security and Size is likely to help. It does little for fonts.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const { I, doc } = await load(f);
        const s = I.sizeBreakdown(doc, f.size);
        const top = s.rows[0];
        return { kind: 'multi', parts: [
          { title: 'By kind', output: { kind: 'table', columns: ['What', 'Objects', 'Size', 'Bytes', 'Share'], rows: s.rows.map((r) => [r.category, r.objects, formatBytes(r.bytes), r.bytes, pct(r.bytes, f.size)]), filename: 'size-breakdown.csv' } },
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [{ label: 'File size', value: formatBytes(f.size) }, { label: 'Largest part', value: top ? `${top.category} (${pct(top.bytes, f.size)})` : '-' },
            { label: 'Pages', value: String(doc.getPageCount()) }, { label: 'Average per page', value: formatBytes(f.size / Math.max(1, doc.getPageCount())) }] } },
          { title: 'By page', output: { kind: 'table', columns: ['Page', 'Content bytes', 'Images', 'Image bytes'], rows: s.pages.map((p) => [p.page, p.content, p.imageCount, p.images]), filename: 'size-by-page.csv' } },
          { title: 'Largest objects', output: { kind: 'table', columns: ['Object', 'Type', 'Size', 'Share'], rows: s.largest.map((o) => [o.ref, o.type || o.kind, formatBytes(o.bytes), pct(o.bytes, f.size)]), filename: 'largest-objects.csv' } },
        ] };
      } },

    { id: 'pdf-word-counter', name: 'Word count', description: 'Count words and characters in the text of a PDF.',
      inputs: [pdf],
      options: [{ id: 'wpm', label: 'Reading speed', kind: 'number', default: 230, min: 50, max: 1000, unit: 'words/min', help: 'Used for the reading time. Around 230 is typical for an adult reading silently.' }],
      help: {
        summary: 'Counts the words and characters in the text of a PDF, in total and per page, estimates the reading time and gives you the text itself.',
        notes: [
          'Only real text is counted. A scanned page is a picture of text and counts as zero; run PDF OCR on it first.',
          'A word is a run of letters or digits. Hyphenated words and words with an apostrophe count as one.',
          'Reading time is the word count divided by the reading speed you set.',
          'Headers, footers and page numbers are part of the text and are counted.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const J = await import('./_pdfjs');
        const view = await J.openPdf(f);
        const pages = await J.allText(view, ctx.signal);
        await J.closePdf(view);
        const counts = pages.map((t) => ({ words: countWords(t), chars: t.length, noSpace: t.replace(/\s/g, '').length }));
        const sum = (k: 'words' | 'chars' | 'noSpace') => counts.reduce((n, c) => n + c[k], 0);
        const words = sum('words');
        const mins = words / Math.max(50, Number(ctx.opt.wpm) || 230);
        const empty = counts.filter((c) => !c.words).length;
        return { kind: 'multi', parts: [
          { title: 'Totals', output: { kind: 'kv', hero: true, rows: [
            { label: 'Words', value: words.toLocaleString('en-US'), hint: words ? undefined : 'No text found. Scanned pages hold pictures of text. Use PDF OCR to read them.' },
            { label: 'Characters', value: sum('chars').toLocaleString('en-US') }, { label: 'Characters without spaces', value: sum('noSpace').toLocaleString('en-US') },
            { label: 'Pages', value: String(pages.length) }, { label: 'Pages without text', value: String(empty) },
            { label: 'Average words per page', value: String(Math.round(words / Math.max(1, pages.length))) },
            { label: 'Reading time', value: mins < 1 ? 'Under a minute' : `${Math.round(mins)} min` },
          ] } },
          { title: 'Per page', output: { kind: 'table', columns: ['Page', 'Words', 'Characters', 'Without spaces'], rows: counts.map((c, i) => [i + 1, c.words, c.chars, c.noSpace]), filename: 'word-counts.csv' } },
          { title: 'Text', output: { kind: 'code', value: pages.map((t, i) => `--- Page ${i + 1} ---\n${t}`).join('\n\n'), filename: rename(f.name, '', 'txt') } },
        ] };
      } },

    { id: 'pdf-color-space', name: 'Colour spaces', description: 'RGB, CMYK, gray and spot colours used by images and page content, plus annotation types.', keywords: ['color', 'cmyk', 'rgb', 'print', 'prepress', 'annotations'],
      inputs: [pdf],
      help: {
        summary: 'Reports which colour models the PDF uses: RGB (made for screens), CMYK (made for printing presses), gray, or spot colours (special premixed inks). Use it to check a file before sending it to a printer.',
        notes: [
          'Pictures and page drawing (text, lines and fills) are checked separately. The Summary combines them.',
          '"Mixed RGB and CMYK" is the usual warning sign for print work.',
          'Only the content written directly on each page is scanned. Colours used inside nested graphics or in annotations may not be listed.',
          'The Annotations tab counts comments, links, form fields and other annotations by type.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const { I, doc } = await load(oneFile(ctx));
        const images = I.imageColorSpaces(doc), pages = I.pageColorSpaces(doc), annots = I.annotationCounts(doc);
        const all = [...new Set([...images.map((s) => s.space), ...pages.flat()])];
        const pagesWith = (re: RegExp) => pages.map((p, i) => (p.some((s) => re.test(s)) ? i + 1 : 0)).filter(Boolean);
        const list = (a: number[]) => (a.length ? (a.length > 30 ? `${a.slice(0, 30).join(', ')} and ${a.length - 30} more` : a.join(', ')) : 'None');
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
            { label: 'Colour', value: I.colorVerdict(all) }, { label: 'Colour spaces in use', value: all.join(', ') || 'None' },
            { label: 'Pages drawing in RGB', value: list(pagesWith(/RGB/)) }, { label: 'Pages drawing in CMYK', value: list(pagesWith(/CMYK/)) },
            { label: 'Annotations', value: String([...annots.values()].reduce((a, b) => a + b, 0)) },
          ] } },
          { title: 'Images', output: { kind: 'table', columns: ['Colour space', 'Images', 'Stored size'], rows: images.map((s) => [s.space, s.count, formatBytes(s.bytes)]), filename: 'image-colour-spaces.csv' } },
          { title: 'Page content', output: { kind: 'table', columns: ['Page', 'Colour spaces used by text and drawing'], rows: pages.map((p, i) => [i + 1, p.join(', ') || 'None']), filename: 'page-colour-spaces.csv' } },
          { title: 'Annotations', output: { kind: 'table', columns: ['Annotation type', 'Count'], rows: [...annots].sort((a, b) => b[1] - a[1]), filename: 'annotations.csv' } },
        ] };
      } },

    { id: 'pdf-compare', name: 'Compare', description: 'Compare two PDFs page by page: rendered pages side by side with the differences highlighted, plus the text changes and properties.', keywords: ['diff', 'difference', 'changes', 'visual', 'side by side', 'redline'],
      inputs: [{ ...pdf, id: 'a', label: 'Original PDF' }, { ...pdf, id: 'b', label: 'Changed PDF' }],
      options: [
        { id: 'visual', label: 'Compare how the pages look', kind: 'toggle', default: true, help: 'Off compares only the text and the properties, which is much faster but misses changed pictures and layout.' },
        { id: 'dpi', label: 'Picture resolution', kind: 'select', default: '96', choices: [{ value: '72', label: '72 DPI (fast)' }, { value: '96', label: '96 DPI' }, { value: '150', label: '150 DPI (fine detail)' }], showIf: (o) => o.visual !== false },
        { id: 'tolerance', label: 'Ignore colour differences up to', kind: 'range', default: 10, min: 0, max: 50, unit: '%', help: 'Raise this when the two files were exported by different apps and edges are smoothed slightly differently.', showIf: (o) => o.visual !== false },
        { id: 'ws', label: 'Ignore spacing differences in text', kind: 'toggle', default: true, help: 'Treats any run of spaces as one space and skips empty lines, so text that was only re-spaced is not reported.' },
        { id: 'context', label: 'Unchanged lines to show around changes', kind: 'number', default: 2, min: 0, max: 20, step: 1 },
      ],
      help: {
        summary: 'Compares two versions of a PDF page by page. Each pair of pages is rendered and the pixels that differ are painted magenta; the text is also compared line by line, and the document properties side by side.',
        steps: [
          'Add the earlier version as Original PDF and the later one as Changed PDF.',
          'Open Side by side to see the original, the changed page and the highlighted differences for each page.',
          'Open Text changes for the wording: lines starting with + were added, lines starting with - were removed.',
          'If two exports of the same document show speckles along the edges of letters, raise the colour tolerance.',
        ],
        notes: [
          'Pages are matched by position: page 3 against page 3. If a page was inserted or removed, every page after it shows as different.',
          'Only the first 120 pages are compared visually. The text of all pages is compared.',
          'Scanned pages have no text, so only the visual comparison says anything about them.',
          'A higher picture resolution catches finer changes and takes longer.',
          'The Side by side report is one self-contained HTML file that you can download and send to someone.',
        ],
      },
      run: async (ctx) => {
        const a = oneFile(ctx, 'a'), b = oneFile(ctx, 'b');
        const [J, D] = await Promise.all([import('./_pdfjs'), import('diff')]);
        const da = await J.openPdf(a);
        let db: Awaited<ReturnType<typeof J.openPdf>>;
        try { db = await J.openPdf(b); } catch (e) { await J.closePdf(da); throw e; }
        const VISUAL_LIMIT = 120;
        const visual: VisualRow[] = [];
        const diffFiles: { blob: Blob; filename: string }[] = [];
        let ta: string[], tb: string[], ia: Record<string, unknown>, ib: Record<string, unknown>;
        try {
          [ta, tb] = [await J.allText(da, ctx.signal), await J.allText(db, ctx.signal)];
          const info = async (d: typeof da) => ((await d.getMetadata().catch(() => null))?.info ?? {}) as Record<string, unknown>;
          [ia, ib] = [await info(da), await info(db)];
          if (ctx.opt.visual !== false) {
            const scale = (Number(ctx.opt.dpi) || 96) / 72;
            const threshold = Math.round(Math.min(50, Math.max(0, Number(ctx.opt.tolerance) || 0)) * 2.55);
            const total = Math.max(da.numPages, db.numPages);
            const pad = String(total).length;
            for (let i = 1; i <= Math.min(total, VISUAL_LIMIT); i++) {
              ctx.signal.throwIfAborted();
              const ca = i <= da.numPages ? await J.renderPage(await da.getPage(i), scale) : null;
              const cb = i <= db.numPages ? await J.renderPage(await db.getPage(i), scale) : null;
              const w = Math.max(ca?.width ?? 0, cb?.width ?? 0), h = Math.max(ca?.height ?? 0, cb?.height ?? 0);
              const pixels = (c: HTMLCanvasElement | null) => {
                const box = document.createElement('canvas');
                box.width = w; box.height = h;
                const g = box.getContext('2d', { willReadFrequently: true })!;
                g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
                if (c) g.drawImage(c, 0, 0);
                return g.getImageData(0, 0, w, h).data;
              };
              const url = (c: HTMLCanvasElement | null) => (c ? c.toDataURL('image/jpeg', 0.8) : undefined);
              const row: VisualRow = { page: i, status: !ca ? 'Only in changed' : !cb ? 'Only in original' : 'Same', percent: 0, a: url(ca), b: url(cb) };
              if (ca && cb) {
                const d = pixelDiff(pixels(ca), pixels(cb), threshold);
                row.percent = (d.changed / Math.max(1, d.total)) * 100;
                if (d.changed) {
                  row.status = ca.width !== cb.width || ca.height !== cb.height ? 'Different size and content' : 'Different';
                  const oc = document.createElement('canvas');
                  oc.width = w; oc.height = h;
                  const id = new ImageData(w, h);
                  id.data.set(d.overlay);
                  oc.getContext('2d')!.putImageData(id, 0, 0);
                  row.diff = oc.toDataURL('image/png');
                  diffFiles.push({ blob: await J.canvasToBlob(oc, 'image/png'), filename: `difference-page-${String(i).padStart(pad, '0')}.png` });
                } else if (ca.width !== cb.width || ca.height !== cb.height) row.status = 'Different size';
              }
              visual.push(row);
              if (ca) ca.width = ca.height = 0;
              if (cb) cb.width = cb.height = 0;
            }
          }
        } finally { await J.closePdf(da); await J.closePdf(db); }
        const clean = (s: string) => (ctx.opt.ws ? normaliseText(s) : s);
        const rows: (string | number)[][] = [];
        const chunks: string[] = [];
        let changed = 0, added = 0, removed = 0;
        for (let i = 0; i < Math.max(ta.length, tb.length); i++) {
          const x = i < ta.length ? clean(ta[i]) : null, y = i < tb.length ? clean(tb[i]) : null;
          let status = 'Same', plus = 0, minus = 0;
          if (x === null || y === null || x !== y) {
            const d = diffText(D.diffLines(x ? `${x}\n` : '', y ? `${y}\n` : ''), Math.max(0, Number(ctx.opt.context) || 0));
            plus = d.added; minus = d.removed;
            status = x === null ? 'Only in changed' : y === null ? 'Only in original' : 'Changed';
            changed++; added += plus; removed += minus;
            chunks.push(`@@ Page ${i + 1}: ${status.toLowerCase()} @@\n${d.text}`);
          }
          const v = visual[i];
          rows.push([i + 1, status, v ? v.status : '-', v ? (v.percent ? `${v.percent.toFixed(2)}%` : '0%') : '-', x === null ? '-' : countWords(x), y === null ? '-' : countWords(y), plus, minus]);
        }
        const keys = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'PDFFormatVersion'];
        const meta = [['Pages', ta.length, tb.length], ['File size', formatBytes(a.size), formatBytes(b.size)], ...keys.map((k) => [k, String(ia[k] ?? ''), String(ib[k] ?? '')])]
          .map((r) => [...r, String(r[1]) === String(r[2]) ? 'Same' : 'Different']);
        const looks = visual.filter((v) => v.status !== 'Same').length;
        const skipped = Math.max(ta.length, tb.length) - visual.length;
        const note = visual.length && skipped > 0 ? `Only the first ${VISUAL_LIMIT} pages are compared visually; the text of all pages is compared.` : '';
        const parts: { title: string; output: Output }[] = [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
            { label: 'Result', value: !changed && !looks ? 'No differences found' : [looks ? `${looks} page${looks === 1 ? '' : 's'} look different` : '', changed ? `${changed} page${changed === 1 ? '' : 's'} differ in text` : ''].filter(Boolean).join(', '),
              hint: visual.length ? note || 'Pages were compared both as pictures and as text.' : 'Text only. Turn on the visual comparison to catch changed pictures and layout.' },
            { label: 'Pages', value: `${ta.length} and ${tb.length}` }, { label: 'Pages that look different', value: visual.length ? String(looks) : 'Not compared' },
            { label: 'Pages with text changes', value: String(changed) }, { label: 'Lines added', value: String(added) }, { label: 'Lines removed', value: String(removed) },
            { label: 'Properties that differ', value: meta.filter((m) => m[3] === 'Different').map((m) => m[0]).join(', ') || 'None' },
          ] } },
        ];
        if (visual.length) {
          const html = visualReport(a.name, b.name, visual, note);
          parts.push({ title: 'Side by side', output: { kind: 'html', html, source: html, filename: 'pdf-compare.html' } });
          if (diffFiles.length) parts.push({ title: `Difference pictures (${diffFiles.length})`, output: { kind: 'files', files: diffFiles } });
        }
        parts.push(
          { title: 'Text changes', output: { kind: 'code', language: 'diff', value: chunks.join('\n\n') || 'No text differences.', filename: 'pdf-compare.diff' } },
          { title: 'Pages', output: { kind: 'table', columns: ['Page', 'Text', 'Looks', 'Pixels changed', 'Words (original)', 'Words (changed)', 'Lines added', 'Lines removed'], rows, filename: 'pdf-compare-pages.csv' } },
          { title: 'Properties', output: { kind: 'table', columns: ['Property', 'Original', 'Changed', 'Match'], rows: meta as (string | number)[][], filename: 'pdf-compare-properties.csv' } },
        );
        return { kind: 'multi', parts };
      } },
  ],
});
