/** The work behind the Ebook Converter modes (ebooks.ts), loaded on first use. */
import type { KvRow, Output, RunContext } from '~/core/types';
import { Idle } from '~/core/types';
import { BOOK_CSS, DrmError, bookHtml, buildEpub, editEpub, esc, htmlText, htmlToChapters, readEpub, textToChapters, type EpubBook, type NewChapter, type Resource } from './_epub';

const base = (name: string) => name.replace(/\.[^.]+$/, '');
const extOf = (name: string) => (name.split('.').pop() ?? '').toLowerCase();
const epubFile = (bytes: Uint8Array, name: string) => ({ blob: new Blob([bytes as BlobPart], { type: 'application/epub+zip' }), filename: name });
const list = (s: unknown) => String(s ?? '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);

function one(ctx: RunContext, id = 'file'): File {
  const f = ctx.files[id]?.[0];
  if (!f) throw new Idle();
  return f;
}

async function openBook(f: File): Promise<EpubBook> {
  try { return await readEpub(await f.arrayBuffer()); }
  catch (e) { if (e instanceof DrmError) throw e; throw new Error(`"${f.name}" could not be read as an EPUB: ${(e as Error).message}`); }
}

const metaRows = (book: EpubBook): KvRow[] => [
  { label: 'Title', value: book.meta.title || '(none)' }, { label: 'Author', value: book.meta.creators.join(', ') || '(none)' },
  { label: 'Chapters', value: String(book.spine.length) }, { label: 'Contents entries', value: String(book.toc.length) },
  ...(book.meta.language ? [{ label: 'Language', value: book.meta.language }] : []), { label: 'EPUB version', value: book.version },
];

/** EPUB to text, Markdown or HTML. */
export async function epubToText(ctx: RunContext): Promise<Output> {
  const f = one(ctx);
  const book = await openBook(f);
  const format = String(ctx.opt.format ?? 'text');
  const title = book.meta.title || base(f.name);
  if (format === 'html') {
    const { html } = await bookHtml(book, 'inline');
    const toc = ctx.opt.toc !== false ? `<nav><h2>Contents</h2><ol>${book.toc.filter((t) => t.depth < 2).map((t) => { const i = book.spine.findIndex((s) => s.href === t.href.split('#')[0]); return `<li><a href="${t.href.includes('#') ? `#${esc(t.href.split('#')[1])}` : `#ch-${i + 1}`}">${esc(t.label)}</a></li>`; }).join('')}</ol></nav>` : '';
    const page = `<!doctype html>\n<html lang="${esc(book.meta.language || 'en')}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${BOOK_CSS}body{max-width:42em;margin:2em auto}</style></head><body>\n<h1>${esc(title)}</h1>${toc}\n${html}\n</body></html>\n`;
    return { kind: 'multi', parts: [{ title: 'HTML', output: { kind: 'html', html: page, source: page, filename: `${base(f.name)}.html` } }, { title: 'Book', output: { kind: 'kv', rows: metaRows(book) } }] };
  }
  if (format === 'markdown') {
    const { html, pictures } = await bookHtml(book, ctx.opt.images === false ? 'drop' : 'path');
    const { htmlToMd } = await import('~/tools/text/_md');
    const md = `# ${title}\n\n${(await htmlToMd(html)).replace(/\n{3,}/g, '\n\n')}`;
    const parts: { title: string; output: Output }[] = [{ title: 'Markdown', output: { kind: 'code', language: 'markdown', value: md, filename: `${base(f.name)}.md` } }];
    if (pictures.length) parts.push({ title: `Pictures (${pictures.length})`, output: { kind: 'files', files: pictures.map((p) => ({ blob: new Blob([p.data as BlobPart], { type: p.type }), filename: p.path })) } });
    parts.push({ title: 'Book', output: { kind: 'kv', rows: metaRows(book) } });
    return { kind: 'multi', parts };
  }
  const { html } = await bookHtml(book, 'drop');
  const text = `${title}\n${book.meta.creators.length ? `${book.meta.creators.join(', ')}\n` : ''}\n${htmlText(html)}`;
  return { kind: 'multi', parts: [{ title: 'Text', output: { kind: 'code', value: text, filename: `${base(f.name)}.txt` } }, { title: 'Book', output: { kind: 'kv', rows: [...metaRows(book), { label: 'Words', value: (text.match(/\S+/g)?.length ?? 0).toLocaleString('en-US') }] } }] };
}

/** The whole book as one printable HTML page. */
async function printPage(book: EpubBook, title: string): Promise<string> {
  const { html } = await bookHtml(book, 'inline');
  const author = book.meta.creators.join(', ');
  return `<!doctype html><html lang="${esc(book.meta.language || 'en')}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page{size:A5;margin:16mm 14mm}body{font:11pt/1.5 Georgia,"Times New Roman",serif;color:#111}h1,h2,h3{font-family:system-ui,sans-serif;line-height:1.25;break-after:avoid}
section{break-before:page}img{max-width:100%;height:auto;break-inside:avoid}.title{text-align:center;margin-top:30vh}pre{white-space:pre-wrap}table{border-collapse:collapse}td,th{border:1px solid #999;padding:2px 4px}
</style></head><body><div class="title"><h1>${esc(title)}</h1>${author ? `<p>${esc(author)}</p>` : ''}</div>${html}</body></html>`;
}

/** EPUB to PDF: printed by the browser engine on the Devvy engine when it runs, else drawn on this device with real text. */
export async function epubToPdf(ctx: RunContext): Promise<Output> {
  const f = one(ctx);
  const book = await openBook(f);
  const title = book.meta.title || base(f.name);
  const page = await printPage(book, title);
  const { htmlToPdf } = await import('~/tools/_shared/pdf-export');
  let blob: Blob | null = null;
  try { blob = await htmlToPdf(ctx.api, page, { useCssPage: true }, ctx.signal); } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; }
  let how = 'Browser engine on the Devvy engine: the book\'s layout, pictures and page breaks.';
  if (!blob) {
    const { htmlToMd } = await import('~/tools/text/_md');
    const { markdownToPdf } = await import('~/tools/text/_pdf');
    const { html } = await bookHtml(book, 'inline');
    const md = `# ${title}\n\n${book.meta.creators.length ? `*${book.meta.creators.join(', ')}*\n\n` : ''}${await htmlToMd(html)}`;
    const r = await markdownToPdf(md, { size: ctx.opt.size === 'a4' ? 'a4' : ctx.opt.size === 'letter' ? 'letter' : 'a5', margin: 15, fontSize: Number(ctx.opt.fontSize) || 11, title, pageNumbers: true }, ctx.signal);
    blob = r.blob;
    how = 'This device: real, selectable text with headings, lists and pictures; the book\'s own fonts and styling are not kept.';
  }
  return { kind: 'multi', parts: [
    { title: 'PDF', output: { kind: 'files', files: [{ blob, filename: `${base(f.name)}.pdf` }] } },
    { title: 'Book', output: { kind: 'kv', rows: [{ label: 'Made by', value: how }, ...metaRows(book), { label: 'Size', value: `${(blob.size / 1024).toFixed(0)} KB` }] } },
  ] };
}

/** PDF text as HTML: lines joined into paragraphs, larger type as headings. */
async function pdfHtml(f: File, signal: AbortSignal): Promise<{ html: string; pages: number }> {
  const J = await import('~/tools/pdf/_pdfjs');
  const pdf = await J.openPdf(f);
  try {
    type Line = { text: string; size: number; y: number; page: number };
    const lines: Line[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      signal.throwIfAborted();
      const { items } = await J.pageItems(await pdf.getPage(p));
      let cur: Line | null = null;
      for (const it of items) {
        if (!it.str && !it.eol) continue;
        if (!cur || Math.abs(it.y - cur.y) > Math.max(2, it.height * 0.5)) { cur = { text: '', size: 0, y: it.y, page: p }; lines.push(cur); }
        cur.text += (cur.text && !cur.text.endsWith(' ') && !it.str.startsWith(' ') && it.str ? ' ' : '') + it.str;
        cur.size = Math.max(cur.size, it.height);
        if (it.eol) cur = null;
      }
    }
    const kept = lines.map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() })).filter((l) => l.text && !/^\d{1,4}$/.test(l.text));
    if (!kept.length) throw new Error('This PDF has no text to put in a book (it may be a scan). Make it searchable first with PDF OCR, then convert it.');
    const sizes = kept.map((l) => Math.round(l.size)).sort((a, b) => a - b);
    const body = sizes[Math.floor(sizes.length / 2)] || 10;
    const big = [...new Set(kept.filter((l) => l.size >= body * 1.35 && l.text.length < 100).map((l) => Math.round(l.size)))].sort((a, b) => b - a);
    let html = '', para = '', prev: (typeof kept)[number] | null = null;
    const flush = () => { if (para) html += `<p>${esc(para)}</p>\n`; para = ''; };
    for (const l of kept) {
      const lvl = l.size >= body * 1.35 && l.text.length < 100 ? Math.min(3, big.indexOf(Math.round(l.size)) + 1) : 0;
      if (lvl) { flush(); html += `<h${lvl}>${esc(l.text)}</h${lvl}>\n`; prev = l; continue; }
      const gap = prev && prev.page === l.page ? Math.abs(l.y - prev.y) : Infinity;
      if (!para || gap > body * 1.9 || /[.!?:"”]$/.test(para) && gap > body * 1.5) { flush(); para = l.text; }
      else para = para.endsWith('-') ? para.slice(0, -1) + l.text : `${para} ${l.text}`;
      prev = l;
    }
    flush();
    return { html, pages: pdf.numPages };
  } finally { await J.closePdf(pdf); }
}

/** Word to HTML with pictures as data URLs. */
async function wordHtml(f: File): Promise<string> {
  const mammoth = await import('mammoth');
  const convertImage = (mammoth as any).images.imgElement(async (image: any) => ({ src: `data:${image.contentType};base64,${await image.readAsBase64String()}` }));
  try { return (await mammoth.convertToHtml((await import('./_word')).mammothInput(await f.arrayBuffer()), { convertImage, styleMap: ["p[style-name='Title'] => h1.title:fresh", "p[style-name='Quote'] => blockquote > p:fresh"] } as any)).value; }
  catch { throw new Error(`"${f.name}" could not be read as a Word document. Only .docx files are supported.`); }
}

/** Chapters from one file of any supported kind. */
export async function fileChapters(f: File, signal: AbortSignal, split: 'auto' | 'h1' | 'h2' | 'none'): Promise<{ chapters: NewChapter[]; resources: Resource[]; note?: string; title?: string }> {
  const ext = extOf(f.name);
  const name = base(f.name);
  if (ext === 'pdf' || f.type === 'application/pdf') { const { html, pages } = await pdfHtml(f, signal); return { ...htmlToChapters(html, name, split), note: `${pages} PDF pages: text and headings only; pictures, columns and page layout are not kept.` }; }
  if (ext === 'docx' || ext === 'docm') { const html = await wordHtml(f); const r = htmlToChapters(html, name, split); return { ...r, title: new DOMParser().parseFromString(html, 'text/html').querySelector('h1.title')?.textContent?.trim() }; }
  if (ext === 'md' || ext === 'markdown') {
    const { mdToHtml } = await import('~/tools/text/_md');
    const src = await f.text();
    const r = htmlToChapters(await mdToHtml(src, { gfm: true, sanitize: true }), name, split);
    return { ...r, note: r.missingImages ? `${r.missingImages} picture(s) referred to by address were left out: only pictures embedded as data are put in the book.` : undefined };
  }
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') {
    const src = await f.text();
    const r = htmlToChapters(src, name, split);
    return { ...r, title: new DOMParser().parseFromString(src, 'text/html').title || undefined, note: r.missingImages ? `${r.missingImages} picture(s) referred to by address were left out: only pictures embedded as data are put in the book.` : undefined };
  }
  if (ext === 'txt' || ext === 'text' || f.type.startsWith('text/')) return { chapters: textToChapters(await f.text(), name), resources: [] };
  if (ext === 'epub') throw new Error(`"${f.name}" is already an EPUB. Use EPUB metadata and cover to change its details.`);
  throw new Error(`"${f.name}" cannot be made into a book. Use PDF, Word (.docx), Markdown, HTML or plain text.`);
}

/** PDF, Word, Markdown, HTML or text to EPUB. Several files become the chapters of one book, in order. */
export async function makeEpub(ctx: RunContext): Promise<Output> {
  // Files when any are chosen, otherwise the Markdown written in the editor.
  const src = ctx.input.src ?? '';
  const files = ctx.files.file?.length ? ctx.files.file : src.trim() ? [new File([src], 'book.md', { type: 'text/markdown' })] : [];
  if (!files.length) throw new Idle();
  const split = (String(ctx.opt.split ?? 'auto')) as 'auto' | 'h1' | 'h2' | 'none';
  const chapters: NewChapter[] = [], resources: Resource[] = [], notes: string[] = [];
  let found: string | undefined;
  for (const f of files) {
    ctx.signal.throwIfAborted();
    const r = await fileChapters(f, ctx.signal, files.length > 1 && split === 'auto' ? 'none' : split);
    // Pictures from different files are renamed so they cannot collide.
    const prefix = files.length > 1 ? `f${files.indexOf(f) + 1}-` : '';
    for (const res of r.resources) {
      const path = res.path.replace('images/', `images/${prefix}`);
      for (const c of r.chapters) c.body = c.body.split(`../${res.path}"`).join(`../${path}"`);
      resources.push({ ...res, path });
    }
    if (files.length > 1 && r.chapters.length === 1) r.chapters[0].title = r.title || base(f.name);
    chapters.push(...r.chapters);
    if (r.note) notes.push(files.length > 1 ? `${f.name}: ${r.note}` : r.note);
    found ??= r.title;
  }
  const coverFile = ctx.files.cover?.[0];
  const cover = coverFile ? await coverResource(coverFile) : undefined;
  const title = String(ctx.opt.title || '').trim() || found || base(files[0].name);
  const bytes = await buildEpub({ meta: { title, creators: list(ctx.opt.author), language: String(ctx.opt.language || 'en').trim() || 'en', publisher: String(ctx.opt.publisher || '').trim() || undefined, description: String(ctx.opt.description || '').trim() || undefined }, chapters, resources, cover });
  return { kind: 'multi', parts: [
    { title: 'EPUB', output: { kind: 'files', files: [epubFile(bytes, `${files.length === 1 ? base(files[0].name) : title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80) || 'book'}.epub`)] } },
    { title: 'Contents', output: { kind: 'table', columns: ['#', 'Chapter'], rows: chapters.map((c, i) => [i + 1, c.title]), filename: 'contents.csv' } },
    { title: 'Notes', output: { kind: 'kv', rows: [
      { label: 'Title', value: title }, { label: 'Chapters', value: String(chapters.length) }, { label: 'Pictures', value: String(resources.length) }, { label: 'Cover', value: cover ? 'Yes' : 'None' },
      { label: 'Size', value: `${(bytes.length / 1024).toFixed(0)} KB` }, ...notes.map((n) => ({ label: 'Note', value: n })),
    ] } },
  ] };
}

async function coverResource(f: File): Promise<Resource> {
  const data = new Uint8Array(await f.arrayBuffer());
  const type = data[0] === 0x89 ? 'image/png' : data[0] === 0xff ? 'image/jpeg' : data[0] === 0x47 ? 'image/gif' : '';
  if (!type) throw new Error('The cover must be a JPEG, PNG or GIF picture.');
  return { path: `images/cover.${type.split('/')[1].replace('jpeg', 'jpg')}`, data, type };
}

/** MOBI, AZW, AZW3 or PRC to EPUB. */
export async function mobiToEpub(ctx: RunContext): Promise<Output> {
  const f = one(ctx);
  const { readMobi } = await import('./_mobi');
  const book = readMobi(new Uint8Array(await f.arrayBuffer()));
  const bytes = await buildEpub({ meta: { title: book.title, creators: book.creators, publisher: book.publisher, description: book.description, date: book.date, language: book.language || 'en', subjects: book.subjects }, chapters: book.chapters, resources: book.resources, cover: book.cover });
  return { kind: 'multi', parts: [
    { title: 'EPUB', output: { kind: 'files', files: [epubFile(bytes, `${base(f.name)}.epub`)] } },
    { title: 'Contents', output: { kind: 'table', columns: ['#', 'Chapter'], rows: book.chapters.map((c, i) => [i + 1, c.title]), filename: 'contents.csv' } },
    { title: 'Book', output: { kind: 'kv', rows: [
      { label: 'Title', value: book.title }, { label: 'Author', value: book.creators.join(', ') || '(none)' }, { label: 'Chapters', value: String(book.chapters.length) },
      { label: 'Pictures', value: String(book.resources.length + (book.cover ? 1 : 0)) }, { label: 'Format', value: book.kf8 ? 'KF8 (AZW3)' : 'MOBI' },
      ...(book.kf8 ? [{ label: 'Note', value: 'KF8 books are read piece by piece in stored order; the original styling is not kept. Check the result.' }] : []),
    ] } },
  ] };
}

/** Change an EPUB's title, author and other details, and its cover. */
export async function epubMetadata(ctx: RunContext): Promise<Output> {
  const f = one(ctx);
  const o = ctx.opt;
  const coverFile = ctx.files.cover?.[0];
  const edit = {
    title: String(o.title ?? ''), creators: list(o.author), language: String(o.language ?? ''), publisher: String(o.publisher ?? ''),
    description: String(o.description ?? ''), date: String(o.date ?? ''), subjects: list(o.subjects),
    cover: coverFile ? await coverResource(coverFile) : undefined,
  };
  let r: Awaited<ReturnType<typeof editEpub>>;
  try { r = await editEpub(new Uint8Array(await f.arrayBuffer()), edit); }
  catch (e) { if (e instanceof DrmError) throw e; throw new Error(`"${f.name}" could not be read as an EPUB: ${(e as Error).message}`); }
  const row = (label: string, a?: string | string[], b?: string | string[]) => {
    const x = Array.isArray(a) ? a.join(', ') : a ?? '', y = Array.isArray(b) ? b.join(', ') : b ?? '';
    return { label, value: x === y ? y || '(none)' : `${x || '(none)'} → ${y || '(none)'}` };
  };
  const changed = JSON.stringify(r.before) !== JSON.stringify(r.after) || !!coverFile;
  return { kind: 'multi', parts: [
    { title: 'EPUB', output: { kind: 'files', files: [epubFile(r.bytes, f.name.toLowerCase().endsWith('.epub') ? f.name : `${base(f.name)}.epub`)] } },
    { title: 'Details', output: { kind: 'kv', rows: [
      row('Title', r.before.title, r.after.title), row('Author', r.before.creators, r.after.creators), row('Language', r.before.language, r.after.language),
      row('Publisher', r.before.publisher, r.after.publisher), row('Date', r.before.date, r.after.date), row('Subjects', r.before.subjects, r.after.subjects),
      row('Description', r.before.description, r.after.description), { label: 'Cover', value: coverFile ? `Replaced with ${coverFile.name}` : 'Unchanged' },
      ...(changed ? [] : [{ label: 'Note', value: 'Nothing was changed: fill in the fields to change, or add a cover.' }]),
    ] } },
  ] };
}
