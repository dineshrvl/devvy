/**
 * PDF Convert's modes for the page formats that are not PDF: Apple Pages, Numbers and Keynote (their embedded
 * preview and text on this device, the full document with LibreOffice on the engine), XPS and OpenXPS (drawn
 * on this device), and Visio and Publisher (LibreOffice on the engine only). Loaded on first run.
 */
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { engineConvert, engineGap, extOf, officeEngine } from '~/tools/office/_engineOffice';

type Part = { title: string; output: Output };
const kv = (rows: KvRow[]): Part => ({ title: 'Notes', output: { kind: 'kv', rows } });
const PNG = 'image/png', JPG = 'image/jpeg';

/** Every page of a PDF as a picture (png or jpg), at about 150 DPI. */
export async function pdfPages(pdf: Blob | Uint8Array, base: string, to: 'png' | 'jpg', signal: AbortSignal, dpi = 150): Promise<{ blob: Blob; filename: string }[]> {
  const J = await import('./_pdfjs');
  const doc = await J.openPdf(pdf);
  try {
    const out: { blob: Blob; filename: string }[] = [];
    const pad = String(doc.numPages).length;
    for (let i = 1; i <= doc.numPages; i++) {
      signal.throwIfAborted();
      const canvas = await J.renderPage(await doc.getPage(i), dpi / 72);
      out.push({ blob: await J.canvasToBlob(canvas, to === 'png' ? PNG : JPG, 0.9), filename: rename(base, doc.numPages > 1 ? `-page-${String(i).padStart(pad, '0')}` : '', to) });
    }
    return out;
  } finally { await J.closePdf(doc); }
}

const filesPart = (files: { blob: Blob; filename: string }[], title = 'Files'): Part =>
  files.length === 1 && /\.(png|jpe?g)$/i.test(files[0].filename) ? { title, output: { kind: 'image', ...files[0] } } : { title, output: { kind: 'files', files } };

// ---------------------------------------------------------------- iWork

export async function runIworkConvert(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const I = await import('~/tools/office/_iwork');
  const kind = I.iworkKind(f.name);
  if (!kind) throw new Error('Choose a Pages (.pages), Numbers (.numbers) or Keynote (.key) file.');
  const to = String(ctx.opt.to ?? 'pdf') as 'pdf' | 'png' | 'jpg' | 'text';
  const engine = String(ctx.opt.engine ?? 'auto');
  const what = I.IWORK_NAME[kind];

  if (to !== 'text' && engine !== 'device') {
    const st = await officeEngine.state(ctx);
    if (!engineGap(st) || engine === 'libreoffice') {
      const pdf = await engineConvert(ctx, f, 'pdf', `Converting the whole ${what}`);
      const notes = kv([{ label: 'Made with', value: 'LibreOffice on the Devvy engine: every page, sheet or slide, with its layout.' }]);
      if (to === 'pdf') return { kind: 'multi', parts: [filesPart([{ blob: pdf, filename: rename(f.name, '', 'pdf') }]), notes] };
      return { kind: 'multi', parts: [filesPart(await pdfPages(pdf, f.name, to, ctx.signal)), notes] };
    }
  }

  const r = await I.readIwork(f);
  const notes: KvRow[] = [{ label: 'Read as', value: r.format === 'iwa' ? `${what} (2013 or later)` : r.format === 'xml' ? `${what} (iWork '09)` : what }];
  if (to === 'text') {
    if (!r.text.trim()) throw new Error(`No text could be read from this ${what}. ${r.pdf ? 'Its preview PDF is there: choose PDF.' : ''}`.trim());
    notes.push({ label: 'Text', value: `${r.text.split('\n').filter(Boolean).length} paragraphs or cells`, hint: 'Text only, in the order it is stored: formatting, tables and pictures are not kept.' });
    return { kind: 'multi', parts: [{ title: 'Text', output: { kind: 'code', value: r.text, language: 'text', filename: rename(f.name, '', 'txt') } }, kv(notes)] };
  }
  const hint = `For every page with its layout, open the Devvy desktop app with LibreOffice installed and choose "LibreOffice on the Devvy engine", or export from ${kind === 'pages' ? 'Pages' : kind === 'numbers' ? 'Numbers' : 'Keynote'} with File > Export To > PDF.`;
  if (r.pdf) {
    notes.push({ label: 'Made from', value: 'The preview PDF saved inside the file', hint: `${kind === 'pages' ? 'Pages' : kind === 'numbers' ? 'Numbers' : 'Keynote'} saves it when "Include preview in document" is on. It usually holds every page; it was not re-drawn here. ${hint}` });
    if (to === 'pdf') return { kind: 'multi', parts: [filesPart([{ blob: new Blob([r.pdf as BlobPart], { type: 'application/pdf' }), filename: rename(f.name, '', 'pdf') }]), kv(notes)] };
    return { kind: 'multi', parts: [filesPart(await pdfPages(r.pdf, f.name, to, ctx.signal)), kv(notes)] };
  }
  if (r.image) {
    notes.push({ label: 'Made from', value: 'Only the preview picture saved inside the file: the first page, sheet or slide', hint: `This file has no preview PDF, so only its preview picture could be used. ${hint}` });
    if (to === 'pdf') {
      const P = await import('./_pdf');
      const doc = await P.lib.PDFDocument.create();
      const img = r.image.type === PNG ? await doc.embedPng(r.image.bytes) : await doc.embedJpg(r.image.bytes);
      doc.addPage([img.width * 0.75, img.height * 0.75]).drawImage(img, { x: 0, y: 0, width: img.width * 0.75, height: img.height * 0.75 });
      return { kind: 'multi', parts: [filesPart([{ blob: new Blob([await doc.save() as BlobPart], { type: 'application/pdf' }), filename: rename(f.name, '', 'pdf') }]), kv(notes)] };
    }
    const same = (to === 'png') === (r.image.type === PNG);
    const blob = same ? new Blob([r.image.bytes as BlobPart], { type: r.image.type }) : await reencode(r.image.bytes, r.image.type, to);
    return { kind: 'multi', parts: [filesPart([{ blob, filename: rename(f.name, '', to) }]), kv(notes)] };
  }
  throw new Error(`This ${what} has no preview saved inside it, so it cannot be shown on this device. ${hint}${r.text ? ' Its text can still be taken out: choose Text.' : ''}`);
}

async function reencode(bytes: Uint8Array, type: string, to: 'png' | 'jpg'): Promise<Blob> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0);
  const { canvasToBlob } = await import('./_pdfjs');
  return canvasToBlob(c, to === 'png' ? PNG : JPG, 0.92);
}

// ---------------------------------------------------------------- XPS

export async function runXpsConvert(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const X = await import('./_xps');
  const doc = await X.readXps(f);
  if (!doc.pages.length) throw new Idle('This XPS file has no pages.');
  const to = String(ctx.opt.to ?? 'pdf');
  const notes: KvRow[] = [{ label: 'Pages', value: String(doc.pages.length) }, { label: 'Format', value: doc.oxps ? 'OpenXPS (.oxps)' : 'XPS (.xps)' }, { label: 'Made on', value: 'This device: nothing was uploaded.' }];
  const left = [doc.skipped.gradients && `${doc.skipped.gradients} gradient fill${doc.skipped.gradients > 1 ? 's' : ''} drawn in one colour`, doc.skipped.images && `${doc.skipped.images} picture${doc.skipped.images > 1 ? 's' : ''} in TIFF or HD Photo left out`, doc.skipped.visual && `${doc.skipped.visual} visual brush${doc.skipped.visual > 1 ? 'es' : ''} left out`].filter(Boolean) as string[];
  if (left.length) notes.push({ label: 'Not drawn exactly', value: left.join('; ') });
  if (to === 'svg') {
    const files = [];
    const pad = String(doc.pages.length).length;
    for (let i = 0; i < doc.pages.length; i++) {
      ctx.signal.throwIfAborted();
      files.push({ blob: new Blob([await X.pageSvg(doc, doc.pages[i])], { type: 'image/svg+xml' }), filename: rename(f.name, doc.pages.length > 1 ? `-page-${String(i + 1).padStart(pad, '0')}` : '', 'svg') });
    }
    return { kind: 'multi', parts: [{ title: 'Files', output: { kind: 'files', files } }, kv(notes)] };
  }
  const { bytes, fontsReplaced } = await X.xpsToPdf(doc);
  if (fontsReplaced) notes.push({ label: 'Fonts', value: `${fontsReplaced} text run${fontsReplaced > 1 ? 's' : ''} used Helvetica, because the font inside the file could not be used` });
  const pdf = new Blob([bytes as BlobPart], { type: 'application/pdf' });
  if (to === 'pdf') return { kind: 'multi', parts: [filesPart([{ blob: pdf, filename: rename(f.name, '', 'pdf') }]), kv([...notes, { label: 'Text', value: 'Real, selectable text in the fonts from the file' }])] };
  return { kind: 'multi', parts: [filesPart(await pdfPages(bytes, f.name, to === 'jpg' ? 'jpg' : 'png', ctx.signal)), kv(notes)] };
}

// ---------------------------------------------------------------- Visio and Publisher (LibreOffice only)

export async function runDrawingConvert(ctx: RunContext, what: 'visio' | 'publisher'): Promise<Output> {
  const f = oneFile(ctx);
  const ext = extOf(f.name);
  const ok = what === 'visio' ? ['vsd', 'vsdx', 'vdx', 'vsdm'] : ['pub'];
  if (!ok.includes(ext)) throw new Error(what === 'visio' ? 'Choose a Visio drawing (.vsdx, .vsd or .vdx).' : 'Choose a Publisher file (.pub).');
  const label = what === 'visio' ? 'Converting a Visio drawing' : 'Converting a Publisher file';
  const to = String(ctx.opt.to ?? 'pdf');
  const notes = kv([{ label: 'Made with', value: 'LibreOffice on the Devvy engine' }, ...(what === 'publisher' ? [{ label: 'Note', value: 'LibreOffice reads Publisher 98 to 2016 files; complex layouts and some fonts can move a little.' }] : [])]);
  if (to === 'svg') {
    const svg = await engineConvert(ctx, f, 'svg', label);
    return { kind: 'multi', parts: [{ title: 'Files', output: { kind: 'files', files: [{ blob: svg, filename: rename(f.name, '', 'svg') }] } }, kv([{ label: 'Made with', value: 'LibreOffice on the Devvy engine' }, { label: 'Pages', value: 'The first page of the drawing. Choose PNG or PDF for every page.' }])] };
  }
  const pdf = await engineConvert(ctx, f, 'pdf', label);
  if (to === 'pdf') return { kind: 'multi', parts: [filesPart([{ blob: pdf, filename: rename(f.name, '', 'pdf') }]), notes] };
  return { kind: 'multi', parts: [filesPart(await pdfPages(pdf, f.name, to === 'jpg' ? 'jpg' : 'png', ctx.signal)), notes] };
}
