// Run functions of inspect.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type KvRow, type Output, type RunContext } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { countWords, MM, nearestSize, pixelDiff } from './_pages';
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

export async function runPdfInspector(ctx: RunContext): Promise<Output> {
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
}

/** Properties: everything about one PDF, one part of it (Show), or the page count of several. */
export async function runPdfProperties(ctx: RunContext): Promise<Output> {
  const files = ctx.files.file ?? [];
  const show = String(ctx.opt.show ?? 'all');
  if (files.length > 1 || show === 'pages') return runPdfPageCounter({ ...ctx, files: { files: manyFiles(ctx, 'file') } });
  if (show === 'sizes') return runPdfPageDimensions(ctx);
  if (show === 'version') return runPdfVersion(ctx);
  if (show === 'words') return runPdfWordCounter(ctx);
  const info = await runPdfInspector(ctx);
  const parts = info.kind === 'multi' ? info.parts : [{ title: 'Properties', output: info }];
  const version = await runPdfVersion(ctx);
  if (version.kind === 'kv' && parts[0].output.kind === 'kv') {
    const have = new Set(parts[0].output.rows.map((r) => r.label));
    parts[0] = { ...parts[0], output: { ...parts[0].output, rows: [...parts[0].output.rows, ...version.rows.filter((r) => !have.has(r.label) && r.label !== 'PDF version')] } };
  }
  parts.splice(1, 0, { title: 'Pages', output: await runPdfPageDimensions(ctx) });
  if (ctx.opt.words) {
    const w = await runPdfWordCounter(ctx);
    if (w.kind === 'multi') parts.push(...w.parts.map((x) => ({ ...x, title: x.title === 'Totals' ? 'Words' : x.title === 'Per page' ? 'Words per page' : x.title })));
  }
  return { kind: 'multi', parts };
}

export async function runPdfPageCounter(ctx: RunContext): Promise<Output> {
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
}

export async function runPdfPageDimensions(ctx: RunContext): Promise<Output> {
  const { P, doc } = await load(oneFile(ctx), true);
  const rows = doc.getPages().map((p, i) => {
    const v = P.pageView(p);
    return [i + 1, r1(v.vw), r1(v.vh), r1(v.vw / MM), r1(v.vh / MM), Math.round((v.vw / 72) * 100) / 100, Math.round((v.vh / 72) * 100) / 100,
      nearestSize(v.vw, v.vh), Math.abs(v.vw - v.vh) < 1 ? 'Square' : v.vw > v.vh ? 'Landscape' : 'Portrait', `${v.rot}°`];
  });
  return { kind: 'table', columns: ['Page', 'Width (pt)', 'Height (pt)', 'Width (mm)', 'Height (mm)', 'Width (in)', 'Height (in)', 'Paper', 'Orientation', 'Rotation'], rows, filename: 'page-sizes.csv' };
}

export async function runPdfFonts(ctx: RunContext): Promise<Output> {
  const { I, doc } = await load(oneFile(ctx));
  const fonts = I.listFonts(doc);
  const missing = fonts.filter((f) => !f.embedded).length;
  return { kind: 'multi', parts: [
    { title: 'Fonts', output: { kind: 'table', columns: ['Font', 'Type', 'Encoding', 'Embedded', 'Subset', 'Uses'], rows: fonts.map((f) => [f.name, f.type, f.encoding, f.embedded ? 'Yes' : 'No', f.subset ? 'Yes' : 'No', f.uses]), filename: 'fonts.csv' } },
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: [{ label: 'Fonts', value: String(fonts.length) }, { label: 'Embedded', value: String(fonts.length - missing) },
      { label: 'Not embedded', value: String(missing), hint: missing ? 'These rely on fonts installed on the reader\'s device' : undefined }] } },
  ] };
}

export async function runPdfImages(ctx: RunContext): Promise<Output> {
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
}

export async function runPdfAttachments(ctx: RunContext): Promise<Output> {
  const { P, I, doc } = await load(oneFile(ctx));
  const list = I.listAttachments(doc);
  if (!list.length) return { kind: 'kv', hero: true, rows: [{ label: 'Attachments', value: '0', hint: 'This PDF has no attached files' }] };
  const files = list.filter((a) => a.bytes).map((a) => ({ blob: P.toBlob(a.bytes!, a.mime.includes('/') ? a.mime : 'application/octet-stream'), filename: a.name }));
  return { kind: 'multi', parts: [
    { title: `Files (${files.length})`, output: { kind: 'files', files } },
    { title: 'Details', output: { kind: 'table', columns: ['Name', 'Type', 'Size', 'Description'], rows: list.map((a) => [a.name, a.mime || '-', a.bytes ? formatBytes(a.bytes.length) : 'Could not be read', a.description]), filename: 'attachments.csv' } },
  ] };
}

export async function runPdfStructure(ctx: RunContext): Promise<Output> {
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
}

export async function runPdfVersion(ctx: RunContext): Promise<Output> {
  const { I, bytes, doc } = await load(oneFile(ctx), true);
  const v = I.pdfVersion(bytes, doc);
  return { kind: 'kv', hero: true, rows: [
    { label: 'PDF version', value: v.effective, hint: `First supported by ${v.reader}` },
    { label: 'Version in file header', value: v.header }, { label: 'Version in catalog', value: v.catalog || 'Not set' },
    { label: 'Fast web view (linearised)', value: v.linearized ? 'Yes' : 'No' },
    { label: 'Cross-reference', value: v.xrefStream ? 'Compressed stream (needs PDF 1.5 or later)' : 'Classic table' },
    { label: 'Password protected', value: v.encrypted ? 'Yes' : 'No' },
  ] };
}

export async function runPdfSizeAnalyzer(ctx: RunContext): Promise<Output> {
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
}

export async function runPdfWordCounter(ctx: RunContext): Promise<Output> {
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
}

export async function runPdfColorSpace(ctx: RunContext): Promise<Output> {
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
}

export async function runPdfCompare(ctx: RunContext): Promise<Output> {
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
}
