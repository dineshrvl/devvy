// Run functions of word-tools.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { blobOf, bytesOf, fileOut, safeName, zipFiles } from './_ooxml';
import { officeBlob } from './_kit';
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

export async function runDocxMerge(ctx: RunContext): Promise<Output> {
  const files = manyFiles(ctx, 'files', 2);
  const name = rename(files[0].name, '-merged', 'docx');
  if (ctx.opt.engine !== 'device') {
    const blob = await officeBlob(ctx, '/word/merge', { files, separator: ctx.opt.separator, styles: ctx.opt.styles });
    if (blob) return fileOut({ blob, filename: name }, [{ label: 'Documents merged', value: String(files.length) }, { label: 'Merged on', value: 'The Devvy backend (python-docx)' }]);
  }
  const { mergeDocx } = await import('./_wordEdit');
  const { blob, report } = await mergeDocx(files, { separator: ctx.opt.separator, styles: ctx.opt.styles });
  return fileOut({ blob, filename: name }, [
    { label: 'Documents merged', value: String(report.documents) }, { label: 'Merged on', value: 'This device' },
    { label: 'Styles added', value: String(report.stylesAdded) }, { label: 'Styles kept under a new name', value: String(report.stylesRenamed) },
    { label: 'Lists carried over', value: String(report.lists) }, { label: 'Pictures and other parts copied', value: String(report.parts) },
    { label: 'Footnotes and endnotes carried over', value: String(report.notes) }, ...(report.commentsDropped ? [{ label: 'Comments not carried over', value: String(report.commentsDropped) }] : []),
  ]);
}

export async function runDocxSplit(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const { splitDocx } = await import('./_wordEdit');
  const how = ctx.opt.how as 'heading' | 'page' | 'section' | 'rendered';
  const pieces = await splitDocx(await bytesOf(f), how, Number(ctx.opt.level) || 1);
  if (pieces.length < 2) throw new Error(how === 'heading' ? 'No headings of that level were found, so there is nothing to split at. This tool looks for paragraphs in Word\'s Heading styles; text that is only made bold and large does not count.'
    : how === 'rendered' ? 'This file has no saved page positions (it was probably not last saved by Word), so it cannot be split by page here. Convert it to PDF and split the PDF instead.' : 'No break of that kind was found in this document, so there is nothing to split at.');
  const pad = String(pieces.length).length, base = rename(f.name, '', '').replace(/\.$/, '');
  const files = pieces.map((p, i) => ({ blob: p.blob, filename: `${base}-${String(i + 1).padStart(pad, '0')}${p.name ? `-${safeName(p.name).slice(0, 50)}` : ''}.docx` }));
  const table: Output = { kind: 'table', columns: ['File', 'Starts with', 'Blocks'], rows: pieces.map((p, i) => [files[i].filename, p.name || '(no heading)', p.paragraphs]) };
  return { kind: 'multi', parts: [{ title: 'Files', output: { kind: 'files', files: ctx.opt.zip ? [{ blob: await zipFiles(files), filename: `${base}-split.zip` }] : files } }, { title: 'Pieces', output: table }] };
}

export async function runDocxFindReplace(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const jobs: [string, string][] = [];
  if (String(ctx.opt.find ?? '') !== '') jobs.push([String(ctx.opt.find), String(ctx.opt.replace ?? '')]);
  for (const line of String(ctx.opt.pairs ?? '').split('\n')) { const i = line.indexOf('=>'); if (i > 0 && line.slice(0, i).trim()) jobs.push([line.slice(0, i).trim(), line.slice(i + 2).trim()]); }
  if (!jobs.length) throw new Idle('Enter the text to find');
  const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
  const pkg = await Pkg.open(f);
  const hits: import('./_wordEdit').Hit[] = [];
  for (const [find, to] of jobs) hits.push(...await E.findReplace(pkg, E.buildPattern(find, { regex: !!ctx.opt.regex, matchCase: !!ctx.opt.matchCase, wholeWord: !!ctx.opt.wholeWord }), ctx.opt.dry ? null : to, { regex: !!ctx.opt.regex, headers: ctx.opt.headers !== false, notes: ctx.opt.notes !== false }));
  const table: Output = { kind: 'table', columns: ['Where', 'Found', ctx.opt.dry ? 'Would become' : 'Replaced with', 'Context'], rows: hits.map((h) => [h.part, h.before, ctx.opt.dry ? (jobs.length === 1 ? jobs[0][1] : '') : h.after, h.context]), filename: rename(f.name, '-matches', 'csv') };
  const summary: Output = { kind: 'kv', hero: true, rows: [{ label: ctx.opt.dry ? 'Matches found' : 'Replacements made', value: String(hits.length) }, ...['Body', 'Header', 'Footer', 'Footnote', 'Endnote'].map((p) => ({ label: p, value: String(hits.filter((h) => h.part === p).length) })).filter((r) => r.value !== '0')] };
  if (ctx.opt.dry || !hits.length) return { kind: 'multi', parts: [{ title: 'Summary', output: summary }, { title: 'Matches', output: table }] };
  return { kind: 'multi', parts: [{ title: 'File', output: { kind: 'files', files: [{ blob: await pkg.save(), filename: rename(f.name, '-replaced') }] } }, { title: 'Summary', output: summary }, { title: 'Matches', output: table }] };
}

export async function runDocxExtractImages(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const { Pkg } = await import('./_word');
  const pkg = await Pkg.open(f);
  const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml', webp: 'image/webp', emf: 'image/emf', wmf: 'image/wmf' };
  const files: { blob: Blob; filename: string }[] = [];
  const rows: (string | number)[][] = [];
  for (const path of pkg.paths(/^word\/media\//)) {
    const data = (await pkg.bytes(path))!;
    const name = path.split('/').pop()!, ext = name.split('.').pop()!.toLowerCase();
    files.push({ blob: blobOf(data, TYPES[ext] ?? 'application/octet-stream'), filename: name });
    const { imageSize } = await import('./_wordBuild');
    const size = imageSize(data);
    rows.push([name, ext.toUpperCase(), size?.width ? `${size.width} x ${size.height}` : '', data.length]);
  }
  for (const part of pkg.stories()) for (const r of await pkg.relList(part)) if (r.external && /\/image$/.test(r.type)) rows.push([r.target, 'linked, not in the file', '', 0]);
  if (!files.length && !rows.length) throw new Error('This document has no embedded pictures.');
  const table: Output = { kind: 'table', columns: ['Picture', 'Type', 'Pixels', 'Bytes'], rows };
  if (!files.length) return table;
  return { kind: 'multi', parts: [{ title: 'Pictures', output: { kind: 'files', files: ctx.opt.zip ? [{ blob: await zipFiles(files), filename: rename(f.name, '-images', 'zip') }] : files } }, { title: 'List', output: table }] };
}

export async function runDocxCommentsChanges(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const { Pkg, listComments, listRevisions } = await import('./_word');
  const pkg = await Pkg.open(f);
  const comments = await listComments(pkg), revs = await listRevisions(pkg);
  const authors = [...new Set([...comments.map((c) => c.author), ...revs.map((r) => r.author)].filter(Boolean))];
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Comments', value: String(comments.length) }, { label: 'Tracked changes', value: String(revs.length) },
      { label: 'Insertions', value: String(revs.filter((r) => r.type === 'Insertion').length) }, { label: 'Deletions', value: String(revs.filter((r) => r.type === 'Deletion').length) },
      { label: 'Formatting changes', value: String(revs.filter((r) => /ormatting/.test(r.type)).length) }, { label: 'People', value: authors.join(', ') || 'none' }] } },
    { title: 'Comments', output: { kind: 'table', columns: ['#', 'Author', 'Date', 'Comment', 'Attached to', 'Reply to', 'Resolved'], rows: comments.map((c, i) => [i + 1, c.author, c.date, c.text, c.anchor, c.replyTo ? comments.findIndex((x) => x.id === c.replyTo) + 1 : '', c.resolved ? 'yes' : '']), filename: rename(f.name, '-comments', 'csv') } },
    { title: 'Tracked changes', output: { kind: 'table', columns: ['#', 'Change', 'Author', 'Date', 'Text', 'Where'], rows: revs.map((r, i) => [i + 1, r.type, r.author, r.date, r.text, r.part]), filename: rename(f.name, '-changes', 'csv') } },
  ] };
}

export async function runDocxAcceptChanges(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
  const pkg = await Pkg.open(f);
  const accept = ctx.opt.action !== 'reject';
  const n = await E.resolveAllRevisions(pkg, accept);
  if (!n) throw new Error('This document has no tracked changes.');
  return fileOut({ blob: await pkg.save(), filename: rename(f.name, accept ? '-accepted' : '-rejected') }, [{ label: accept ? 'Changes accepted' : 'Changes rejected', value: String(n) }]);
}

export async function runDocxRemoveComments(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
  const pkg = await Pkg.open(f);
  const n = await E.removeComments(pkg);
  if (!n) throw new Error('This document has no comments.');
  return fileOut({ blob: await pkg.save(), filename: rename(f.name, '-no-comments') }, [{ label: 'Comments removed', value: String(n) }]);
}

export async function runDocxRemoveMetadata(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
  const pkg = await Pkg.open(f);
  const r = await E.removeMetadata(pkg, { authors: ctx.opt.authors !== false, comments: !!ctx.opt.comments, accept: !!ctx.opt.accept });
  return fileOut({ blob: await pkg.save(), filename: rename(f.name, '-clean') }, [
    { label: 'Properties cleared', value: r.fields.length ? r.fields.join(', ') : 'none held a value' },
    { label: 'Reviewer names replaced', value: String(r.authors) }, { label: 'Editing-session ids removed', value: String(r.rsids) },
    ...(ctx.opt.comments ? [{ label: 'Comments deleted', value: String(r.removedComments) }] : []), ...(ctx.opt.accept ? [{ label: 'Tracked changes accepted', value: String(r.resolved) }] : []),
  ]);
}

export async function runDocxCompare(ctx: RunContext): Promise<Output> {
  const a = oneFile(ctx, 'a'), b = oneFile(ctx, 'b');
  const [{ Pkg, bodyOf, paragraphTexts, docxText }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
  const paras = async (f: File) => {
    const pkg = await Pkg.open(f);
    if (ctx.opt.notes) return (await docxText(pkg, { headers: true, notes: true })).split('\n').map((s) => s.trim()).filter(Boolean);
    return paragraphTexts(bodyOf(await pkg.need('word/document.xml')));
  };
  const rows = await E.diffParagraphs(await paras(a), await paras(b), { ignoreCase: !!ctx.opt.ignoreCase, ignoreSpace: ctx.opt.ignoreSpace !== false });
  const changed = rows.filter((r) => r.kind !== 'same');
  const words = (kind: 'ins' | 'del') => rows.reduce((n, r) => n + r.parts.filter((p) => p.kind === kind).reduce((m, p) => m + (p.text.match(/\S+/g)?.length ?? 0), 0), 0);
  const names: [string, string] = [a.name, b.name];
  const html = E.diffToHtml(rows, names, !!ctx.opt.onlyChanges);
  const table = changed.map((r, i) => [i + 1, r.kind === 'ins' ? 'Added paragraph' : r.kind === 'del' ? 'Removed paragraph' : 'Changed', r.a >= 0 ? r.a + 1 : '', r.b >= 0 ? r.b + 1 : '',
    r.parts.filter((p) => p.kind === 'del').map((p) => p.text.trim()).filter(Boolean).join(' ... '), r.parts.filter((p) => p.kind === 'ins').map((p) => p.text.trim()).filter(Boolean).join(' ... ')]);
  return { kind: 'multi', parts: [
    { title: 'Comparison', output: { kind: 'html', html, source: html, filename: rename(b.name, '-comparison', 'html') } },
    { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Result', value: changed.length ? `${plural(changed.length, 'paragraph')} differ` : 'The text of the two documents is the same' },
      { label: 'Paragraphs changed', value: String(rows.filter((r) => r.kind === 'change').length) }, { label: 'Paragraphs added', value: String(rows.filter((r) => r.kind === 'ins').length) }, { label: 'Paragraphs removed', value: String(rows.filter((r) => r.kind === 'del').length) },
      { label: 'Words added', value: String(words('ins')) }, { label: 'Words removed', value: String(words('del')) }] } },
    { title: 'Changes', output: { kind: 'table', columns: ['#', 'Change', 'Paragraph in original', 'Paragraph in revised', 'Removed', 'Added'], rows: table, filename: rename(b.name, '-changes', 'csv') } },
    { title: 'Word file', output: { kind: 'files', files: [{ blob: await E.diffToDocx(rows, names), filename: rename(b.name, '-tracked-changes', 'docx') }] } },
  ] };
}

export async function runDocxWatermark(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const img = ctx.files.image?.[0];
  const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
  const pkg = await Pkg.open(f);
  const opacity = (Number(ctx.opt.opacity) || 50) / 100;
  const r = await E.addWatermark(pkg, img
    ? { image: { bytes: await bytesOf(img), widthPct: Number(ctx.opt.width) || 60, opacity }, replace: ctx.opt.replace !== false }
    : { text: { text: String(ctx.opt.text ?? ''), font: String(ctx.opt.font || 'Calibri'), color: String(ctx.opt.color || '#c0c0c0'), opacity, diagonal: ctx.opt.diagonal !== false, sizePt: Number(ctx.opt.size) || 0 }, replace: ctx.opt.replace !== false });
  return fileOut({ blob: await pkg.save(), filename: rename(f.name, '-watermark') }, [{ label: 'Watermark', value: img ? `Picture ${img.name}` : `Text "${ctx.opt.text}"` }, { label: 'Headers carrying it', value: String(r.headers) }, { label: 'Earlier watermarks replaced', value: String(r.replaced) }]);
}

export async function runDocxHeaderFooter(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const header: [string, string, string] = [String(ctx.opt.headerL ?? ''), String(ctx.opt.headerC ?? ''), String(ctx.opt.headerR ?? '')];
  const footer: [string, string, string] = [String(ctx.opt.footerL ?? ''), String(ctx.opt.footerC ?? ''), String(ctx.opt.footerR ?? '')];
  if (![...header, ...footer].some((s) => s.trim())) throw new Idle('Enter header or footer text');
  const [{ Pkg }, E, { readProps }] = await Promise.all([import('./_word'), import('./_wordEdit'), import('./_ooxml')]);
  const pkg = await Pkg.open(f);
  const props = await readProps(pkg.zip);
  const r = await E.setHeaderFooter(pkg, { header, footer, mode: ctx.opt.mode === 'append' ? 'append' : 'replace', skipFirst: !!ctx.opt.skipFirst, sizePt: Number(ctx.opt.size) || 9, color: String(ctx.opt.color || ''),
    vars: { date: today(), title: props.title || rename(f.name, '', '').replace(/\.$/, ''), filename: f.name } });
  return fileOut({ blob: await pkg.save(), filename: rename(f.name, '-numbered') }, [{ label: 'Header', value: r.header ? header.filter(Boolean).join(' | ') : 'not changed' }, { label: 'Footer', value: r.footer ? footer.filter(Boolean).join(' | ') : 'not changed' }]);
}

export async function runDocxPageSetup(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const o = ctx.opt;
  if (o.size === 'keep' && o.orientation === 'keep' && o.margins === 'keep') throw new Idle('Choose a page size, orientation or margins');
  const M: Record<string, [number, number, number, number]> = { normal: [25.4, 25.4, 25.4, 25.4], narrow: [12.7, 12.7, 12.7, 12.7], moderate: [25.4, 19.05, 25.4, 19.05], wide: [25.4, 50.8, 25.4, 50.8], custom: [Number(o.top), Number(o.right), Number(o.bottom), Number(o.left)] };
  const m = M[o.margins];
  const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
  const pkg = await Pkg.open(f);
  const doc = await pkg.need('word/document.xml');
  const n = E.setPageSetup(doc, { size: o.size, widthMm: Number(o.width), heightMm: Number(o.height), orientation: o.orientation, top: m?.[0], right: m?.[1], bottom: m?.[2], left: m?.[3] });
  const box = E.pageBox(E.sections(doc)[0]);
  const mm = (t: number) => `${Math.round((t / 1440) * 254) / 10} mm`;
  return fileOut({ blob: await pkg.save(), filename: rename(f.name, '-page-setup') }, [{ label: 'Sections changed', value: String(n) }, { label: 'Page', value: `${mm(box.width)} x ${mm(box.height)} (${box.width > box.height ? 'landscape' : 'portrait'})` }, { label: 'Margins (top, right, bottom, left)', value: [box.top, box.right, box.bottom, box.left].map(mm).join(', ') }]);
}
