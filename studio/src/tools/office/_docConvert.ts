/**
 * Word Convert's modes for the other text formats: OpenDocument (.odt), RTF, older Word (.doc), WordPerfect
 * and Apple Pages to Word, PDF, ODT, RTF, HTML, Markdown and text; and Markdown, HTML or text to ODT or RTF.
 * ODT and RTF are read and written on this device; LibreOffice on the engine is used when it is there for
 * the closest layout, and is the only way to read .doc, .wpd and .pages. Loaded on first run.
 */
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { rename } from '~/tools/_shared/files';
import { engineGap, extOf, needsEngine, officeEngine, type EngineState } from './_engineOffice';
import { htmlPage, htmlToMarkdown, htmlToText } from './_docText';

export type DocTarget = 'docx' | 'pdf' | 'odt' | 'rtf' | 'html' | 'markdown' | 'text';
export const DOC_TARGETS: { value: DocTarget; label: string }[] = [
  { value: 'docx', label: 'Word (.docx)' }, { value: 'pdf', label: 'PDF' }, { value: 'odt', label: 'OpenDocument text (.odt)' }, { value: 'rtf', label: 'Rich Text (.rtf)' },
  { value: 'html', label: 'HTML' }, { value: 'markdown', label: 'Markdown' }, { value: 'text', label: 'Plain text' },
];
const EXT: Record<DocTarget, string> = { docx: 'docx', pdf: 'pdf', odt: 'odt', rtf: 'rtf', html: 'html', markdown: 'md', text: 'txt' };
const MIME: Record<DocTarget, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pdf: 'application/pdf', odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf', html: 'text/html', markdown: 'text/markdown', text: 'text/plain',
};
/** What LibreOffice writes for each target; Markdown is made from its HTML. */
const ENGINE_TO: Record<DocTarget, string> = { docx: 'docx', pdf: 'pdf', odt: 'odt', rtf: 'rtf', html: 'html', markdown: 'html', text: 'txt' };
/** Read on this device. */
const DEVICE_READS = new Set(['odt', 'fodt', 'ott', 'rtf', 'docx', 'docm']);
/** Only LibreOffice reads these. */
const ENGINE_ONLY: Record<string, string> = { doc: 'Older Word documents (.doc)', dot: 'Older Word templates (.dot)', wpd: 'WordPerfect documents', wps: 'Microsoft Works documents', pages: 'Apple Pages documents' };

const LABEL: Record<string, string> = { odt: 'OpenDocument text', fodt: 'OpenDocument text', ott: 'OpenDocument template', rtf: 'RTF', docx: 'Word', docm: 'Word', doc: 'older Word (.doc)', dot: 'older Word template', wpd: 'WordPerfect', wps: 'Works', pages: 'Apple Pages' };

export const ENGINES = {
  libreoffice: 'LibreOffice on the Devvy engine: the layout, fonts, page setup, headers and footers are kept closely.',
  device: 'This device: the text, headings, lists, tables, links and pictures are converted; page layout, fonts, headers and footers are not kept.',
};

async function docxHtml(f: File): Promise<string> {
  const mammoth = await import('mammoth');
  const convertImage = (mammoth as any).images.imgElement(async (image: any) => ({ src: `data:${image.contentType};base64,${await image.read('base64')}` }));
  try {
    const r = await mammoth.convertToHtml((await import('./_word')).mammothInput(await f.arrayBuffer()), { convertImage } as any);
    return r.value;
  } catch { throw new Error('This file could not be read as a Word document (.docx).'); }
}

/** Read a supported file on this device into HTML. */
export async function readOnDevice(f: File): Promise<{ html: string; title: string; stats: KvRow[] }> {
  const ext = extOf(f.name);
  if (ext === 'rtf') {
    const R = await import('./_rtf');
    const r = R.rtfToHtml(R.rtfFromBytes(new Uint8Array(await f.arrayBuffer())));
    return { html: r.html, title: r.title, stats: [{ label: 'Paragraphs', value: String(r.paragraphs) }, { label: 'Tables', value: String(r.tables) }, { label: 'Pictures', value: String(r.images) }] };
  }
  if (ext === 'docx' || ext === 'docm') return { html: await docxHtml(f), title: '', stats: [] };
  const O = await import('./_odf');
  const r = await O.readOdt(f);
  return { html: r.html, title: r.title, stats: [{ label: 'Paragraphs', value: String(r.paragraphs) }, { label: 'Tables', value: String(r.tables) }, { label: 'Pictures', value: String(r.images) }, ...(r.notes ? [{ label: 'Footnotes', value: `${r.notes} (placed at the end)` }] : [])] };
}

/** HTML to PDF the way HTML to PDF in PDF Convert does it: the engine's browser when it is running, otherwise drawn here. */
export async function htmlToPdfFile(ctx: RunContext, html: string, filename: string): Promise<{ blob: Blob; how: string }> {
  const { htmlToPdfMode } = await import('~/tools/pdf/_htmlToPdf');
  const out = await htmlToPdfMode.run({ ...ctx, files: {}, input: { src: html }, opt: { page: 'a4', margin: 15, numbers: 'none', quality: '2', filename } });
  const parts = out.kind === 'multi' ? out.parts : [{ title: 'PDF', output: out }];
  const pdf = parts.map((p) => p.output).find((o) => o.kind === 'files') as Extract<Output, { kind: 'files' }> | undefined;
  if (!pdf?.files[0]) throw new Error('The PDF could not be made.');
  const details = parts.find((p) => p.title === 'Details')?.output;
  const engine = details?.kind === 'kv' ? details.rows.find((r) => r.label === 'Engine')?.value ?? '' : '';
  return { blob: pdf.files[0].blob, how: engine === 'Browser engine' ? 'Printed by the browser engine on the Devvy engine: text is selectable.' : 'Drawn on this device: each page is a picture, so text cannot be selected. Start the Devvy desktop app for a PDF with real text.' };
}

/** Make the target from HTML on this device. */
export async function fromHtml(ctx: RunContext, html: string, to: DocTarget, name: string, title: string): Promise<{ file: { blob: Blob; filename: string } | null; text?: string; language?: string; how?: string }> {
  const filename = rename(name, '', EXT[to]);
  switch (to) {
    case 'docx': {
      const B = await import('./_wordBuild');
      const r = await B.htmlToDocx(html, { title: title || undefined }, ctx.signal);
      return { file: { blob: r.blob, filename } };
    }
    case 'odt': { const r = await (await import('./_odf')).htmlToOdt(html, { title }); return { file: { blob: r.blob, filename } }; }
    case 'rtf': { const r = (await import('./_rtf')).htmlToRtf(html, { title }); return { file: { blob: new Blob([r.rtf], { type: MIME.rtf }), filename } }; }
    case 'html': return { file: null, text: htmlPage(html, title || name.replace(/\.[^.]+$/, '')), language: 'html' };
    case 'markdown': return { file: null, text: await htmlToMarkdown(html), language: 'markdown' };
    case 'text': return { file: null, text: htmlToText(html), language: 'plaintext' };
    case 'pdf': { const r = await htmlToPdfFile(ctx, htmlPage(html, title || 'Document'), filename); return { file: { blob: r.blob, filename }, how: r.how }; }
  }
}

const preview = (html: string): Output => ({ kind: 'html', html: `<!doctype html><meta charset="utf-8"><style>body{font:14px/1.5 system-ui,sans-serif;margin:20px;color:#222;background:#fff}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:3px 8px}img{max-width:100%;height:auto}</style>${html}` });

function result(made: { file: { blob: Blob; filename: string } | null; text?: string; language?: string }, to: DocTarget, filename: string, notes: KvRow[], html?: string): Output {
  const main: Output = made.file ? { kind: 'files', files: [made.file] } : { kind: 'code', value: made.text ?? '', language: made.language, filename };
  const parts: { title: string; output: Output }[] = [{ title: DOC_TARGETS.find((t) => t.value === to)!.label, output: main }, { title: 'Notes', output: { kind: 'kv', rows: notes } }];
  if (html) parts.push({ title: 'Content preview', output: preview(html) });
  return { kind: 'multi', parts };
}

/** OpenDocument, RTF, older Word, WordPerfect and Pages to another text format. */
export async function runDocumentConvert(ctx: RunContext): Promise<Output> {
  const f = ctx.files.file?.[0];
  if (!f) throw new Idle('Choose an .odt, .rtf, .doc or other document');
  const ext = extOf(f.name);
  const to = (DOC_TARGETS.some((t) => t.value === ctx.opt.to) ? ctx.opt.to : 'docx') as DocTarget;
  const pref = String(ctx.opt.engine ?? 'auto');
  if (!DEVICE_READS.has(ext) && !ENGINE_ONLY[ext]) throw new Error(`"${f.name}" is not a document this mode reads. Choose an .odt, .rtf, .doc, .docx, .wpd or .pages file.`);
  if ((ext === 'docx' || ext === 'docm') && ['docx', 'html', 'markdown', 'text'].includes(to) && pref !== 'libreoffice') {
    throw new Error(`For a Word file to ${DOC_TARGETS.find((t) => t.value === to)!.label}, use the Word to ${to === 'docx' ? 'PDF' : to === 'text' ? 'plain text' : to === 'markdown' ? 'Markdown' : 'HTML'} mode of Word Convert, which keeps more of the document.`);
  }
  if (ext === pickExt(to) && pref !== 'libreoffice') throw new Error(`The file is already ${DOC_TARGETS.find((t) => t.value === to)!.label}. Choose another target under "To".`);
  const outName = rename(f.name, '', EXT[to]);
  const what = `${LABEL[ext] ?? ext.toUpperCase()} to ${DOC_TARGETS.find((t) => t.value === to)!.label}`;

  // LibreOffice: asked for, the only reader for this kind, or the better layout for a file target in Best available.
  let st: EngineState | null = null;
  const wantsEngine = pref === 'libreoffice' || !!ENGINE_ONLY[ext] || (pref === 'auto' && ['docx', 'pdf', 'odt', 'rtf'].includes(to));
  let why = '';
  if (wantsEngine && pref !== 'device') {
    st = await officeEngine.state(ctx);
    if (st.up && st.libreoffice) {
      try {
        const blob = await officeEngine.convert(ctx, f, ENGINE_TO[to]);
        const notes: KvRow[] = [{ label: 'Converted with', value: ENGINES.libreoffice }];
        if (to === 'markdown' || to === 'text' || to === 'html') {
          const raw = await blob.text();
          const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(raw)?.[1] ?? raw;
          const text = to === 'markdown' ? await htmlToMarkdown(body) : raw;
          return result({ file: null, text, language: to === 'markdown' ? 'markdown' : to === 'html' ? 'html' : 'plaintext' }, to, outName, notes, to === 'text' ? undefined : body);
        }
        return result({ file: { blob: new Blob([blob], { type: MIME[to] }), filename: outName } }, to, outName, notes);
      } catch (e) {
        if ((e as Error)?.name === 'AbortError' || pref === 'libreoffice' || ENGINE_ONLY[ext]) throw e;
        why = `LibreOffice could not convert this file (${(e as Error).message}), so it was converted on this device.`;
      }
    } else if (pref === 'libreoffice' || ENGINE_ONLY[ext]) {
      throw new Error(needsEngine(ENGINE_ONLY[ext] ? `${ENGINE_ONLY[ext]} can only be read by LibreOffice: ${what}` : what, st));
    } else why = `${engineGap(st)} It was converted on this device instead.`;
  }
  if (ENGINE_ONLY[ext]) throw new Error(`${ENGINE_ONLY[ext]} can only be read by LibreOffice on the Devvy engine. "This device only" was chosen. Nothing was converted. Choose "Best available" with the Devvy desktop app running.`);

  const read = await readOnDevice(f);
  const made = await fromHtml(ctx, read.html, to, f.name, read.title);
  const notes: KvRow[] = [{ label: 'Converted with', value: ENGINES.device }, ...(why ? [{ label: 'Why this method', value: why }] : []), ...(made.how ? [{ label: 'PDF', value: made.how }] : []), ...read.stats];
  return result(made, to, outName, notes, read.html);
}
const pickExt = (to: DocTarget) => EXT[to];

/** Markdown, HTML or plain text (typed or a file) to ODT or RTF, on this device. */
export async function runToOdtRtf(ctx: RunContext): Promise<Output> {
  const f = ctx.files.file?.[0];
  const text = f ? await f.text() : ctx.input.src ?? '';
  if (!text.trim()) throw new Idle();
  const to = ctx.opt.to === 'rtf' ? 'rtf' : 'odt';
  let from = String(ctx.opt.from ?? 'auto');
  if (from === 'auto') {
    const e = f ? extOf(f.name) : '';
    from = e === 'html' || e === 'htm' ? 'html' : e === 'txt' || e === 'text' ? 'text' : e === 'md' || e === 'markdown' ? 'markdown' : /^\s*<(!doctype|html|body|p|div|h\d|table|ul)\b/i.test(text) ? 'html' : 'markdown';
  }
  let html: string;
  let title = '';
  if (from === 'html') { html = /<body[^>]*>([\s\S]*)<\/body>/i.exec(text)?.[1] ?? text; title = /<title[^>]*>([^<]*)<\/title>/i.exec(text)?.[1]?.trim() ?? ''; }
  else if (from === 'text') html = (await import('./_wordBuild')).textToHtml(text, { paragraphs: 'blank', detect: true });
  else {
    const { marked } = await import('marked');
    const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
    title = /^title:\s*["']?(.+?)["']?\s*$/m.exec(fm?.[1] ?? '')?.[1] ?? '';
    html = await marked.parse(text.slice(fm?.[0].length ?? 0), { gfm: true, async: true });
  }
  const name = f?.name ?? 'document.txt';
  const made = await fromHtml(ctx, html, to, name, title);
  return result(made, to, rename(name, '', EXT[to]), [{ label: 'Read as', value: from === 'html' ? 'HTML' : from === 'text' ? 'Plain text' : 'Markdown' }, { label: 'Made on', value: 'This device: nothing was uploaded.' }], html);
}

