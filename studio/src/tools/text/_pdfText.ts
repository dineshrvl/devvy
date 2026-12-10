import type { Mode } from '~/core/types';
import { fmt, oneFile, rename } from '~/tools/_shared/files';

/** Parse "1-3, 5, 8-" into page numbers within 1..total. */
export function parsePages(spec: string, total: number): number[] {
  const s = spec.trim();
  if (!s) return Array.from({ length: total }, (_, i) => i + 1);
  const out = new Set<number>();
  for (const part of s.split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)?\s*(-)?\s*(\d+)?$/);
    if (!m || (!m[1] && !m[3])) throw new Error(`"${part}" is not a page or a range. Write pages like 1-3, 5, 8-`);
    const from = m[1] ? Number(m[1]) : 1;
    const to = m[2] ? (m[3] ? Number(m[3]) : total) : from;
    for (let p = Math.max(1, Math.min(from, to)); p <= Math.min(total, Math.max(from, to)); p++) out.add(p);
  }
  if (!out.size) throw new Error(`No pages match. This PDF has ${total} ${total === 1 ? 'page' : 'pages'}.`);
  return [...out].sort((a, b) => a - b);
}

interface TextItem { str: string; transform: number[]; width: number; height: number; hasEOL?: boolean }
/** Rebuild lines of text from positioned PDF text items. */
export function itemsToText(items: TextItem[]): string {
  let out = '';
  let prev: TextItem | null = null;
  for (const it of items) {
    if (prev) {
      const dy = Math.abs(it.transform[5] - prev.transform[5]);
      const size = Math.max(prev.height, it.height, 1);
      if (prev.hasEOL || dy > size * 0.5) out += dy > size * 1.9 ? '\n\n' : '\n';
      else {
        const gap = it.transform[4] - (prev.transform[4] + prev.width);
        if (gap > size * 0.2 && !out.endsWith(' ') && !it.str.startsWith(' ')) out += ' ';
      }
    }
    out += it.str;
    if (it.str || it.hasEOL) prev = it;
  }
  return out.split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** True when a page's text layer holds real words, not just stray marks left by a scanner. */
export function hasRealText(t: string): boolean {
  return (t.match(/[\p{L}\p{N}]/gu) ?? []).length >= 3;
}
/** Tesseract output with form feeds and trailing spaces removed and blank runs collapsed. */
export function tidyOcr(t: string): string {
  return t.replace(/\f/g, '').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** [1,2,3,5,8,9] -> "1-3, 5, 8-9" */
export function compactPages(pages: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(j > i ? `${pages[i]}-${pages[j]}` : String(pages[i]));
    i = j;
  }
  return out.join(', ');
}

/** PDF to text, a mode of PDF Convert (it was the Text from Files screen, `text-from-files`). */
export const pdfToTextMode: Mode = { id: 'pdf-to-text', name: 'PDF to text', keywords: ['extract text', 'copy text from pdf', 'ocr', 'scanned pdf'], live: false, usesBackendWhenAvailable: true,
      inputs: [{ id: 'file', kind: 'file', accept: 'application/pdf,.pdf', hint: 'The PDF is read on this device. Only scanned pages are sent to the Devvy backend on this computer for text recognition.' }],
      description: 'Reads the text stored in the PDF on this device. Pages with no text layer (scans, photos) are drawn and read with Tesseract OCR on the Devvy backend, and marked as such.',
      help: {
        summary: 'Copies the text out of a PDF into plain text you can edit, search or paste elsewhere. Pages that are only pictures, such as scans, are read with OCR (optical character recognition: software that recognises letters in an image).',
        steps: [
          'Drop or choose a PDF.',
          'To read only part of it, list the pages, for example 1-3, 5, 8- (8- means page 8 to the end).',
          'For a scan in another language, enter its OCR language code.',
          'Press Run. The Pages tab shows, page by page, whether the text came from the PDF itself or from OCR.',
        ],
        notes: [
          'Text stored in the PDF is read on this device. Only pages that need OCR leave it: each is drawn as a picture and sent to the Devvy backend, which runs the Tesseract OCR engine. Set "Text recognition (OCR)" to off to keep every page on this device.',
          'Without the backend, or without Tesseract installed on it, scanned pages are skipped and listed under "Pages with no text". If no page has text, the tool reports an error.',
          'OCR makes mistakes, most often in names, numbers, small print and handwriting. Check anything important against the original.',
          'Text comes out in the order it is stored in the file. Columns, tables, headers and footers can be mixed together or out of order.',
          'A page counts as having text when it holds at least three letters or digits. A scan with an invisible text layer added by a scanner is read from that layer; choose "Every page" to ignore it and run OCR instead.',
          'DPI means dots per inch: how finely each page is drawn before OCR. Higher values help with small print and take longer.',
          'A password-protected PDF needs its password. Only the "open" password is asked for.',
        ] },
      options: [
        { id: 'pages', label: 'Pages', kind: 'text', placeholder: 'All pages, or for example 1-3, 5, 8-' },
        { id: 'ocr', label: 'Text recognition (OCR)', kind: 'select', default: 'auto', help: 'When to read a page as a picture instead of using the text stored in the PDF. Needs the Devvy backend.', choices: [
          { value: 'auto', label: 'Pages without text' }, { value: 'all', label: 'Every page (ignore the text layer)' }, { value: 'off', label: 'Off' }] },
        { id: 'lang', label: 'OCR language', kind: 'text', default: 'eng', placeholder: 'eng', showIf: (o) => o.ocr !== 'off',
          help: 'Tesseract language codes, joined with + for mixed text (eng+deu). The error message lists the languages installed on the backend.' },
        { id: 'dpi', label: 'OCR resolution', kind: 'select', default: '300', showIf: (o) => o.ocr !== 'off', choices: [
          { value: '200', label: '200 DPI (faster)' }, { value: '300', label: '300 DPI (recommended)' }, { value: '400', label: '400 DPI (small print)' }] },
        { id: 'marks', label: 'Mark where each page starts', kind: 'toggle', default: true, help: 'Adds a line such as "--- Page 3 ---" before each page, with "(OCR)" when the page was read by text recognition.' },
        { id: 'password', label: 'Password', kind: 'text', placeholder: 'Only for protected PDFs' },
      ],
      run: async (ctx) => {
        const file = oneFile(ctx);
        const pdfjs = await import('pdfjs-dist');
        const { configurePdfWorker, pdfAssetsUrl } = await import('~/lib/pdfWorker');
        configurePdfWorker(pdfjs, (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default);
        const assets = pdfAssetsUrl();
        let doc: any;
        const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password: ctx.opt.password || undefined,
          cMapUrl: `${assets}cmaps/`, cMapPacked: true, standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/`, iccUrl: `${assets}iccs/` });
        ctx.signal.addEventListener('abort', () => { task.destroy(); });
        try { doc = await task.promise; }
        catch (e: any) {
          if (e?.name === 'PasswordException') throw new Error(ctx.opt.password ? 'That password does not open this PDF.' : 'This PDF is protected. Enter its password in the options.');
          throw new Error('This file could not be read as a PDF. It may be damaged or not a PDF at all.');
        }
        try {
          const pages = parsePages(String(ctx.opt.pages ?? ''), doc.numPages);
          const mode = String(ctx.opt.ocr ?? 'auto');
          const lang = String(ctx.opt.lang || 'eng').trim().replace(/[\s,]+/g, '+');
          const scale = (Number(ctx.opt.dpi) || 300) / 72;
          // Ask the backend about OCR only when a page needs it.
          let engine: { ok: boolean; why: string } | undefined;
          const ocrReady = async (): Promise<{ ok: boolean; why: string }> => {
            if (engine) return engine;
            try {
              const info = await ctx.api.json<{ available: boolean; languages: string[] }>('GET', '/studio/ocr/engine', undefined, ctx.signal);
              if (!info.available) engine = { ok: false, why: 'Tesseract is not installed on this computer (it is the OCR engine)' };
              else {
                const missing = lang.split('+').filter((l) => !info.languages.includes(l));
                if (missing.length) throw new Error(`The OCR language ${missing.map((l) => `"${l}"`).join(', ')} is not installed on the backend. Installed: ${info.languages.filter((l) => l !== 'osd' && l !== 'snum').join(', ') || 'none'}.`);
                engine = { ok: true, why: '' };
              }
            } catch (e) {
              if ((e as Error)?.name === 'AbortError' || /OCR language/.test(String((e as Error)?.message))) throw e;
              engine = { ok: false, why: 'the Devvy backend is not running' };
            }
            return engine;
          };
          const recognise = async (page: any, n: number): Promise<string> => {
            const full = page.getViewport({ scale });
            // Keep very large pages within what a canvas and the OCR route accept.
            const fit = Math.min(1, Math.sqrt(40_000_000 / (full.width * full.height)));
            const viewport = fit < 1 ? page.getViewport({ scale: scale * fit }) : full;
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.floor(viewport.width)); canvas.height = Math.max(1, Math.floor(viewport.height));
            const g = canvas.getContext('2d')!;
            g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: g, canvas, viewport } as any).promise;
            const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
            canvas.width = canvas.height = 0;
            if (!blob) throw new Error(`Page ${n} could not be drawn for text recognition.`);
            const form = new FormData();
            form.append('file', blob, `page-${n}.png`); form.append('lang', lang); form.append('psm', '3');
            const r = await ctx.api.form<{ text: string }>('/studio/ocr/image', form, ctx.signal);
            return tidyOcr(r.text);
          };
          const parts: string[] = [];
          const rows: (string | number)[][] = [];
          const ocrPages: number[] = [], blank: number[] = [];
          let chars = 0, words = 0, noEngine = '';
          for (const n of pages) {
            if (ctx.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            const page = await doc.getPage(n);
            let t = '';
            if (mode !== 'all') t = itemsToText((await page.getTextContent()).items.filter((i: any) => 'str' in i));
            let source = hasRealText(t) ? 'Text layer' : 'No text layer';
            if (mode === 'all' || (mode === 'auto' && !hasRealText(t))) {
              const ready = await ocrReady();
              if (ready.ok) { t = await recognise(page, n); source = t ? 'OCR' : 'OCR (nothing found)'; if (t) ocrPages.push(n); }
              else {
                noEngine = ready.why;
                // "Every page" without an engine: fall back to the text layer rather than give nothing.
                if (mode === 'all') { t = itemsToText((await page.getTextContent()).items.filter((i: any) => 'str' in i)); source = hasRealText(t) ? 'Text layer' : 'No text layer'; }
              }
            }
            if (!t) blank.push(n);
            chars += t.length; words += (t.match(/\S+/g) ?? []).length;
            rows.push([n, source, t.length]);
            parts.push(ctx.opt.marks ? `--- Page ${n}${source === 'OCR' ? ' (OCR)' : ''} ---\n${t}` : t);
            page.cleanup();
          }
          if (!chars) {
            if (noEngine) throw new Error(`No text is stored in this PDF: it is a scan. Reading it needs text recognition, but ${noEngine}.`);
            throw new Error(mode === 'off' ? 'No text was found. This PDF is probably a scan; turn on text recognition (OCR) in the options.' : 'No text was found, even with text recognition. The pages may be blank or too faint to read.');
          }
          const value = parts.join('\n\n') + '\n';
          const details = [
            { label: 'Pages read', value: `${fmt(pages.length)} of ${fmt(doc.numPages)}` }, { label: 'Characters', value: fmt(chars) }, { label: 'Words', value: fmt(words) },
            { label: 'Pages read with OCR', value: ocrPages.length ? `${fmt(ocrPages.length)}: ${compactPages(ocrPages)}` : 'None', hint: ocrPages.length ? `Tesseract, language ${lang}. Check names and numbers: recognised text can contain mistakes.` : undefined },
          ];
          if (blank.length) details.push({ label: 'Pages with no text', value: compactPages(blank), hint: noEngine ? `These look like scans. They were not read because ${noEngine}.` : undefined });
          return { kind: 'multi', parts: [
            { title: 'Text', output: { kind: 'code', value, filename: rename(file.name, '', 'txt') } },
            { title: 'Details', output: { kind: 'kv', rows: details } },
            { title: 'Pages', output: { kind: 'table', columns: ['Page', 'Read from', 'Characters'], rows, filename: rename(file.name, '-pages', 'csv') } },
          ] };
        } finally { try { await task.destroy(); } catch { /* already closed */ } }
      } };
