import { defineTool, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { countWords, pagesOrAll } from './_pages';

const pdf = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'Scanned PDF' };

/** Tesseract language codes offered in the list. Any other installed code can be typed. */
export const OCR_LANGUAGES: { value: string; label: string }[] = [
  { value: 'eng', label: 'English' }, { value: 'deu', label: 'German' }, { value: 'fra', label: 'French' }, { value: 'spa', label: 'Spanish' },
  { value: 'ita', label: 'Italian' }, { value: 'por', label: 'Portuguese' }, { value: 'nld', label: 'Dutch' }, { value: 'pol', label: 'Polish' },
  { value: 'rus', label: 'Russian' }, { value: 'ukr', label: 'Ukrainian' }, { value: 'tur', label: 'Turkish' }, { value: 'ara', label: 'Arabic' },
  { value: 'hin', label: 'Hindi' }, { value: 'tam', label: 'Tamil' }, { value: 'tel', label: 'Telugu' }, { value: 'ben', label: 'Bengali' },
  { value: 'chi_sim', label: 'Chinese (Simplified)' }, { value: 'chi_tra', label: 'Chinese (Traditional)' }, { value: 'jpn', label: 'Japanese' }, { value: 'kor', label: 'Korean' },
  { value: 'other', label: 'Other or several (type the codes)' },
];

const langOpts: OptionSpec[] = [
  { id: 'lang', label: 'Language of the text', kind: 'select', default: 'eng', choices: OCR_LANGUAGES, help: 'Only languages installed with Tesseract on the Devvy backend can be used. The result lists which ones are installed.' },
  { id: 'codes', label: 'Tesseract language codes', kind: 'text', default: 'eng', placeholder: 'eng+deu', help: 'Join several with +, for example eng+deu for a document in English and German.', showIf: (o) => o.lang === 'other' },
];
const dpiOpt: OptionSpec = { id: 'dpi', label: 'Scan resolution', kind: 'select', default: '300', choices: [{ value: '200', label: '200 DPI (faster)' }, { value: '300', label: '300 DPI (recommended)' }, { value: '400', label: '400 DPI (small print)' }], help: 'The resolution at which pages are rendered before the text is recognised. Higher reads small print better and takes longer.' };
const pagesOpt: OptionSpec = { id: 'pages', label: 'Pages', kind: 'text', placeholder: 'All pages', help: 'Leave empty for every page, or list pages such as 1-3, 7, 10-.' };

/** The language string to send, checked against what the backend has installed. */
export function pickLanguage(opt: Record<string, unknown>, installed: string[]): string {
  const raw = String(opt.lang === 'other' ? opt.codes ?? '' : opt.lang ?? 'eng').trim().replace(/[\s,]+/g, '+');
  if (!raw) throw new Error('Enter a language code, for example eng.');
  if (!/^[A-Za-z0-9_]+(\+[A-Za-z0-9_]+)*$/.test(raw)) throw new Error('Language codes use letters only, joined with +, for example eng+deu.');
  const usable = installed.filter((l) => l !== 'osd' && l !== 'snum' && l !== 'equ');
  const missing = raw.split('+').filter((l) => !installed.includes(l));
  if (missing.length) {
    throw new Error(`Tesseract on the Devvy backend has no data for "${missing.join(', ')}". Installed: ${usable.join(', ') || 'none'}. `
      + 'Install more languages on that machine (on macOS: brew install tesseract-lang) and run again.');
  }
  return raw;
}

async function engine(ctx: RunContext): Promise<string[]> {
  const e = await ctx.api.json<{ available: boolean; languages: string[] }>('GET', '/studio/ocr/engine', undefined, ctx.signal);
  if (!e.available) throw new Error('Tesseract is not installed where the Devvy backend runs. Install it (on macOS: brew install tesseract) and restart the backend.');
  return e.languages ?? [];
}

const notFound = (e: unknown) => /^404\b|Not Found/i.test(String((e as Error)?.message ?? ''));
const OLD_BACKEND = 'The running Devvy backend does not have this OCR route yet. Restart the backend and run again.';

interface Shot { page: number; blob: Blob }

/** Render the chosen pages as the reader sees them. Pages that already have text are skipped when asked. */
async function shoot(ctx: RunContext, f: File, skipText: boolean) {
  const J = await import('./_pdfjs');
  const view = await J.openPdf(f);
  try {
    const chosen = [...new Set(pagesOrAll(ctx.opt.pages, view.numPages))].sort((a, b) => a - b);
    const dpi = Math.min(600, Math.max(100, Number(ctx.opt.dpi) || 300));
    const shots: Shot[] = [];
    const texts = new Map<number, string>();
    for (const i of chosen) {
      ctx.signal.throwIfAborted();
      const page = await view.getPage(i + 1);
      if (skipText && !(await J.needsOcr(page))) { texts.set(i + 1, await J.pageText(page)); continue; }
      const vp = page.getViewport({ scale: 1 });
      // Very large sheets are rendered at a lower resolution so the picture stays within what a browser can hold.
      const scale = Math.min(dpi / 72, Math.sqrt(60_000_000 / (vp.width * vp.height)));
      const canvas = await J.renderPage(page, scale);
      shots.push({ page: i + 1, blob: await J.canvasToBlob(canvas, 'image/jpeg', 0.92) });
      canvas.width = canvas.height = 0;
    }
    return { shots, texts, chosen: chosen.map((i) => i + 1), total: view.numPages, dpi };
  } finally { await J.closePdf(view); }
}

export default defineTool({
  id: 'pdf-ocr-tools', name: 'PDF OCR', category: 'pdf', icon: 'ScanText',
  description: 'Read the text of scanned PDFs: make them searchable, or copy the text out. Pages are rendered on this device and recognised by Tesseract on the Devvy backend.',
  keywords: ['pdf', 'ocr', 'scan', 'scanned', 'text recognition', 'searchable', 'tesseract'],
  needsBackend: true,
  modes: [
    { id: 'pdf-ocr', name: 'Make searchable', description: 'Add an invisible text layer to scanned pages so the PDF can be searched, selected and copied. The pages look exactly as before.',
      keywords: ['searchable pdf', 'ocr', 'text layer', 'scan', 'select text'], runsOn: 'backend',
      inputs: [pdf],
      options: [...langOpts, dpiOpt, { id: 'skip', label: 'Leave pages that already have text as they are', kind: 'toggle', default: true, help: 'Turn off to recognise every chosen page again, for example when an earlier text layer is poor.' }, pagesOpt],
      help: {
        summary: 'Adds an invisible layer of recognised text to scanned pages, so the PDF can be searched and its text selected and copied while looking exactly as before. OCR (optical character recognition) means reading text from a picture.',
        steps: [
          'Add the scanned PDF and choose the language the text is written in.',
          'Press Run. Pages that already have text are left alone unless you turn that option off.',
          'Download the file ending in -searchable. The Notes tab says how many pages were recognised.',
        ],
        notes: [
          'Each page to be read is rendered to a picture on this device, then the PDF and those pictures are sent to your Devvy backend, where Tesseract (an open-source OCR engine) reads them. There is no on-device OCR: if the backend is not running, or Tesseract is not installed there, the tool stops with a message saying so.',
          'Only languages installed with Tesseract on the backend can be used; the Notes tab lists them. Choosing the wrong language gives poor text.',
          'Accuracy depends on the scan. Clean print at 300 DPI reads well; handwriting, low resolution, skewed pages and unusual fonts read poorly. Check important text by eye.',
          'A page counts as already having text when it holds 12 or more characters of real text.',
          'The page pictures in the PDF are not re-encoded, so their quality is unchanged and the file grows only by the added text.',
          'If every chosen page already has text, no file is made and the result says "Already searchable".',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const installed = await engine(ctx);
        const lang = pickLanguage(ctx.opt, installed);
        const { shots, chosen, total, dpi } = await shoot(ctx, f, ctx.opt.skip !== false);
        if (!shots.length) {
          return { kind: 'kv', hero: true, rows: [{ label: 'Result', value: 'Already searchable', hint: 'Every chosen page already has text. Turn off the option to leave such pages alone if you want them recognised again.' }, { label: 'Pages checked', value: String(chosen.length) }] };
        }
        const form = new FormData();
        form.append('file', f);
        for (const s of shots) form.append('images', s.blob, `page-${s.page}.jpg`);
        form.append('page_numbers', shots.map((s) => s.page).join(','));
        form.append('lang', lang);
        form.append('dpi', String(dpi));
        let blob: Blob;
        try { blob = await ctx.api.blob('/studio/ocr/searchable-pdf', form, ctx.signal); }
        catch (e) { if (notFound(e)) throw new Error(OLD_BACKEND); throw e; }
        return { kind: 'multi', parts: [
          { title: 'PDF', output: { kind: 'files', files: [{ blob, filename: rename(f.name, '-searchable', 'pdf') }] } },
          { title: 'Notes', output: { kind: 'kv', rows: [
            { label: 'Pages recognised', value: `${shots.length} of ${total}` }, { label: 'Pages left as they were', value: String(total - shots.length) },
            { label: 'Language', value: lang }, { label: 'Resolution', value: `${dpi} DPI` },
            { label: 'Size', value: `${formatBytes(f.size)} to ${formatBytes(blob.size)}`, hint: 'Only text is added. Page pictures are not re-encoded.' },
            { label: 'Languages installed', value: installed.filter((l) => l !== 'osd' && l !== 'snum').join(', ') },
          ] } },
        ] };
      } },

    { id: 'pdf-ocr-text', name: 'Extract text with OCR', description: 'Get the text of every page. Scanned pages are read with OCR; pages with real text are read directly.',
      keywords: ['pdf to text', 'ocr', 'copy text from scan', 'image to text', 'transcribe'], runsOn: 'backend',
      inputs: [pdf],
      options: [...langOpts, dpiOpt,
        { id: 'force', label: 'Use OCR on every page, even pages that have text', kind: 'toggle', default: false, help: 'Useful when the stored text is garbled or was made by a poor earlier OCR.' },
        { id: 'psm', label: 'Page layout', kind: 'select', default: '3', choices: [{ value: '3', label: 'Automatic' }, { value: '4', label: 'One column of text' }, { value: '6', label: 'One block of text' }, { value: '11', label: 'Scattered text (forms, receipts)' }], help: 'Tells the recogniser how the text is arranged on the page. Automatic suits most pages.' },
        pagesOpt],
      help: {
        summary: 'Gives you the text of each page as plain text. Pages with real text are read directly; scanned pages are read with OCR (optical character recognition, reading text from a picture).',
        steps: [
          'Add the PDF and choose the language the text is written in.',
          'Press Run, then copy or download the text from the Text tab.',
          'The Pages tab shows which pages were read with OCR and which from the text already in the PDF.',
        ],
        notes: [
          'Each page to be read is rendered to a picture on this device, then the PDF and those pictures are sent to your Devvy backend, where Tesseract (an open-source OCR engine) reads them. There is no on-device OCR: if the backend is not running, or Tesseract is not installed there, the tool stops with a message saying so.',
          'Only languages installed with Tesseract on the backend can be used; the Notes tab lists them. Choosing the wrong language gives poor text.',
          'Accuracy depends on the scan. Clean print at 300 DPI reads well; handwriting, low resolution, skewed pages and unusual fonts read poorly. Check important text by eye.',
          'On pages with several columns or tables, the order of the text may not match how you would read the page. Try another Page layout setting if the text comes out jumbled.',
          'If every chosen page already has text and OCR is not forced, the text is read on this device, but the backend with Tesseract must still be running for the tool to start.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const installed = await engine(ctx);
        const lang = pickLanguage(ctx.opt, installed);
        const { shots, texts, chosen, dpi } = await shoot(ctx, f, !ctx.opt.force);
        const psm = String(ctx.opt.psm ?? '3');
        const read = new Map<number, string>();
        if (shots.length) {
          let batched = false;
          try {
            const form = new FormData();
            form.append('file', f);
            for (const s of shots) form.append('images', s.blob, `page-${s.page}.jpg`);
            form.append('page_numbers', shots.map((s) => s.page).join(','));
            form.append('lang', lang); form.append('psm', psm); form.append('dpi', String(dpi));
            const res = await ctx.api.form<{ pages: { page: number; text: string; source: string }[] }>('/studio/ocr/pdf-text', form, ctx.signal);
            for (const p of res.pages) if (p.source === 'ocr') read.set(p.page, p.text);
            batched = true;
          } catch (e) { if (!notFound(e)) throw e; }
          if (!batched) {
            // Older backend: recognise page pictures one at a time, three in flight.
            let next = 0;
            const worker = async () => {
              while (next < shots.length) {
                const s = shots[next++];
                ctx.signal.throwIfAborted();
                const form = new FormData();
                form.append('file', s.blob, `page-${s.page}.jpg`); form.append('lang', lang); form.append('psm', psm);
                read.set(s.page, ((await ctx.api.form<{ text: string }>('/studio/ocr/image', form, ctx.signal)).text ?? '').replace(/\f/g, '').trim());
              }
            };
            await Promise.all([worker(), worker(), worker()]);
          }
        }
        const rows: (string | number)[][] = [];
        const parts: string[] = [];
        let words = 0;
        for (const n of chosen) {
          const viaOcr = read.has(n);
          const t = (viaOcr ? read.get(n)! : texts.get(n) ?? '').trim();
          const w = countWords(t);
          words += w;
          rows.push([n, viaOcr ? 'OCR' : 'Text in the PDF', w, t.length]);
          parts.push(chosen.length > 1 ? `--- Page ${n} ---\n${t}` : t);
        }
        const out: Output = { kind: 'multi', parts: [
          { title: 'Text', output: { kind: 'code', value: parts.join('\n\n'), filename: rename(f.name, '', 'txt') } },
          { title: 'Pages', output: { kind: 'table', columns: ['Page', 'Read with', 'Words', 'Characters'], rows, filename: 'ocr-pages.csv' } },
          { title: 'Notes', output: { kind: 'kv', rows: [
            { label: 'Words', value: words.toLocaleString('en-US') }, { label: 'Pages read with OCR', value: `${read.size} of ${chosen.length}` },
            { label: 'Language', value: lang }, { label: 'Resolution', value: `${dpi} DPI` },
            { label: 'Languages installed', value: installed.filter((l) => l !== 'osd' && l !== 'snum').join(', ') },
          ] } },
        ] };
        return out;
      } },
  ],
});
