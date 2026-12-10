import type { Mode } from '~/core/types';
import { text } from '~/tools/_shared/files';
import { htmlToPdf, type HtmlPdfOptions } from '~/tools/_shared/pdf-export';
import { NeedsAppError, withoutPage } from '~/platform/page';

// HTML to PDF: a mode of PDF Convert. It was a mode of Browser Tools before the tool quality pass.

/** Heights (in canvas pixels) at which to cut a tall rendering into pages. */
export function pageSlices(totalHeight: number, pageHeight: number): { y: number; h: number }[] {
  const out: { y: number; h: number }[] = [];
  if (pageHeight <= 0) return out;
  for (let y = 0; y < totalHeight - 0.5; y += pageHeight) out.push({ y, h: Math.min(pageHeight, totalHeight - y) });
  return out.length ? out : [{ y: 0, h: 0 }];
}
const PAGES: Record<string, [number, number]> = { a4: [210, 297], letter: [215.9, 279.4], legal: [215.9, 355.6], tabloid: [279.4, 431.8], a3: [297, 420], a5: [148, 210] };
const ENGINE_SIZES: Record<string, NonNullable<HtmlPdfOptions['pageSize']>> = { a4: 'A4', letter: 'Letter', legal: 'Legal', tabloid: 'Tabloid', a3: 'A3', a5: 'A5' };

/** Make relative links resolve by adding a <base> element, unless the document already has one. */
export function withBase(html: string, base: string): string {
  const url = base.trim();
  if (!url || /<base\b/i.test(html)) return html;
  if (!/^https?:\/\//i.test(url)) throw new Error('The base URL must start with http:// or https://');
  const tag = `<base href="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`;
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (m) => `${m}${tag}`);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, (m) => `${m}<head>${tag}</head>`);
  return `${tag}${html}`;
}

const cssString = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ').replace(/</g, '\\3c ')}"`;
/** CSS page-margin boxes for page numbers and a running header. Printed by the browser engine in the page margins. */
export function marginBoxCss(numbers: string, header: string): string {
  const font = 'font: 9pt system-ui, sans-serif; color: #555;';
  const count = numbers === 'words' ? '"Page " counter(page) " of " counter(pages)' : 'counter(page) " / " counter(pages)';
  const rules: string[] = [];
  if (numbers === 'center' || numbers === 'words') rules.push(`@bottom-center { content: ${count}; ${font} }`);
  else if (numbers === 'right') rules.push(`@bottom-right { content: ${count}; ${font} }`);
  if (header.trim()) rules.push(`@top-center { content: ${cssString(header.trim())}; ${font} }`);
  return rules.length ? `<style>@page { ${rules.join(' ')} }</style>` : '';
}

async function pdfPageCount(blob: Blob): Promise<number> {
  try { const { PDFDocument } = await import('pdf-lib'); return (await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false })).getPageCount(); }
  catch { return 0; }
}
const HTML_SAMPLE = `<!doctype html>
<html>
<head>
<style>
  body { font-family: Georgia, serif; color: #1f2937; line-height: 1.6; }
  h1 { color: #1d4ed8; border-bottom: 2px solid #1d4ed8; padding-bottom: 6px; }
  table { border-collapse: collapse; width: 100%; margin-top: 12px; }
  th, td { border: 1px solid #d1d5db; padding: 8px 10px; text-align: left; }
  th { background: #eff6ff; }
  .total { font-weight: bold; text-align: right; }
</style>
</head>
<body>
  <h1>Invoice 2025-0042</h1>
  <p>Billed to <strong>Example Ltd</strong>, 12 Sample Street, Springfield.</p>
  <table>
    <tr><th>Item</th><th>Hours</th><th>Rate</th><th>Amount</th></tr>
    <tr><td>Design review</td><td>6</td><td>$120</td><td>$720</td></tr>
    <tr><td>Implementation</td><td>18</td><td>$140</td><td>$2,520</td></tr>
    <tr><td colspan="3" class="total">Total</td><td class="total">$3,240</td></tr>
  </table>
  <p>Payment is due within 30 days. Thank you.</p>
</body>
</html>`;

/** Scripts, event handlers and remote frames are removed before anything is rendered. */
export async function sanitizeHtml(html: string): Promise<string> {
  // The sanitiser needs a page; without one (scheduled runs) say so instead of failing oddly.
  if (withoutPage()) throw new NeedsAppError('Making HTML safe needs a web page.');
  const DOMPurify = (await import('dompurify')).default;
  return DOMPurify.sanitize(html, { WHOLE_DOCUMENT: true, ADD_TAGS: ['style', 'link'], ADD_ATTR: ['target'], FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'], FORCE_BODY: false });
}

/** HTML to PDF: a mode of PDF Convert (pdf/convert.ts). It was on this screen, which kept its code. */
export const htmlToPdfMode: Mode = { id: 'html-to-pdf', name: 'HTML to PDF', usesBackendWhenAvailable: true,
      help: {
        summary: 'Turns an HTML document into a PDF file. With the Devvy backend running, a real browser engine prints it, giving the same result as "Save as PDF" in Chrome. Without the backend, the page is drawn on this device and each PDF page is a picture.',
        steps: [
          'Paste the HTML or choose an HTML file.',
          'Set the page size, orientation and margins, or let the document\'s own @page CSS decide.',
          'If the HTML refers to images, fonts or stylesheets by relative paths, set Base URL to the address they should be loaded from.',
          'Press Run and download the PDF. The Details tab says which engine made it.',
        ],
        notes: [
          'When the backend is available, the HTML is sent to your Devvy backend to be printed. It goes nowhere else. Without the backend nothing leaves this device.',
          'On-device rendering produces images of the page: text cannot be selected or searched, links do not work, pages are cut at fixed heights (which can split a line of text), and the file is larger.',
          'Page numbers, header text, @page rules and scripts need the browser engine. The Details tab lists any that were not applied.',
          'On-device rendering removes scripts and refuses very long documents at high sharpness. Choose Draft or split the HTML.',
          'Images and fonts on other sites must be reachable from wherever the rendering happens, and on-device they must also allow cross-origin use, or they are left out.',
        ],
      },
      live: false,
      description: 'With the Devvy backend running, the page is printed by a real browser engine: selectable text, web fonts, CSS print rules and page breaks, like "Save as PDF" in Chrome. Without it, the HTML is drawn on this device and each page is an image, so text cannot be selected.',
      keywords: ['html pdf', 'web page to pdf', 'print html', 'save as pdf', 'page numbers'],
      inputs: [
        { id: 'src', kind: 'code', language: 'html', label: 'HTML', sample: HTML_SAMPLE },
        { id: 'file', kind: 'file', label: 'Or an HTML file', accept: '.html,.htm,.xhtml,text/html', hint: 'Used instead of the text above when chosen.' },
      ],
      options: [
        { id: 'page', label: 'Page size', kind: 'select', default: 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }, { value: 'legal', label: 'US Legal' }, { value: 'tabloid', label: 'Tabloid' }, { value: 'a3', label: 'A3' }, { value: 'a5', label: 'A5' }], showIf: (o) => !o.cssPage },
        { id: 'landscape', label: 'Landscape', kind: 'toggle', showIf: (o) => !o.cssPage },
        { id: 'margin', label: 'Margins', kind: 'number', default: 15, min: 0, max: 50, unit: 'mm', showIf: (o) => !o.cssPage },
        { id: 'cssPage', label: "Use the document's own @page rules", kind: 'toggle', help: 'Page size and margins come from the CSS in the document. Browser engine only.' },
        { id: 'scripts', label: 'Run scripts', kind: 'toggle', help: 'Lets JavaScript in the document run before printing, for charts and pages that build themselves. Browser engine only; on-device rendering always removes scripts.' },
        { id: 'numbers', label: 'Page numbers', kind: 'select', default: 'none', help: 'Printed in the bottom margin, so margins must be at least 8 mm. Browser engine only.',
          choices: [{ value: 'none', label: 'None' }, { value: 'center', label: 'Bottom centre: 1 / 3' }, { value: 'right', label: 'Bottom right: 1 / 3' }, { value: 'words', label: 'Bottom centre: Page 1 of 3' }] },
        { id: 'header', label: 'Header text', kind: 'text', placeholder: 'Printed at the top of every page', help: 'Browser engine only.' },
        { id: 'base', label: 'Base URL', kind: 'text', placeholder: 'https://example.com/', help: 'Where relative links to images, fonts and stylesheets should be loaded from.' },
        { id: 'quality', label: 'Sharpness (on-device only)', kind: 'select', default: '2', help: 'Higher is crisper but makes a larger file and takes longer. Has no effect with the browser engine.', choices: [{ value: '1', label: 'Draft' }, { value: '2', label: 'Normal' }, { value: '3', label: 'High' }] },
        { id: 'filename', label: 'File name', kind: 'text', default: 'document.pdf' },
      ],
      run: async (ctx) => {
        const { opt } = ctx;
        const file = ctx.files.file?.[0];
        const raw = withBase(file ? await file.text() : text(ctx), String(opt.base ?? ''));
        const margin = Math.max(0, Math.min(50, Number(opt.margin) || 0));
        const name = String(opt.filename || (file ? file.name.replace(/\.x?html?$/i, '') : 'document')).replace(/\.pdf$/i, '') + '.pdf';
        const size = PAGES[opt.page] ? String(opt.page) : 'a4';

        let blob: Blob | null = null, engineError = '';
        try {
          blob = await htmlToPdf(ctx.api, `${raw}${marginBoxCss(opt.numbers, String(opt.header ?? ''))}`,
            { pageSize: ENGINE_SIZES[size], landscape: !!opt.landscape, marginMm: margin, javascript: !!opt.scripts, useCssPage: !!opt.cssPage }, ctx.signal);
        } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; engineError = (e as Error).message; }
        if (blob) {
          return { kind: 'multi', parts: [
            { title: 'PDF', output: { kind: 'files', files: [{ blob, filename: name }] } },
            { title: 'Details', output: { kind: 'kv', rows: [
              { label: 'Engine', value: 'Browser engine', hint: 'Text can be selected and searched. Fonts, print CSS and page breaks are honoured.' },
              { label: 'Pages', value: String(await pdfPageCount(blob) || 'Unknown') },
              { label: 'Size', value: `${(blob.size / 1024).toFixed(1)} KB` },
              { label: 'Scripts', value: opt.scripts ? 'Allowed to run' : 'Not run' },
            ] } },
          ] };
        }

        // On-device fallback: draw the page to a canvas and place slices of it on PDF pages.
        const clean = await sanitizeHtml(raw);
        let [pw, ph] = PAGES[size];
        if (opt.landscape) [pw, ph] = [ph, pw];
        const cw = pw - 2 * margin, chh = ph - 2 * margin;
        if (cw <= 10 || chh <= 10) throw new Error('The margins leave no room on the page.');
        const pxPerMm = 96 / 25.4, widthPx = Math.round(cw * pxPerMm);
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-same-origin');
        frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${widthPx}px;height:10px;border:0;visibility:hidden`;
        document.body.appendChild(frame);
        try {
          await new Promise<void>((res) => { frame.onload = () => res(); frame.srcdoc = clean; setTimeout(res, 3000); });
          const doc = frame.contentDocument;
          if (!doc?.body) throw new Error('The HTML could not be rendered.');
          const fix = doc.createElement('style'); fix.textContent = 'html,body{margin:0!important;background:#fff}body{padding:0!important}'; doc.head.appendChild(fix);
          await Promise.all(Array.from(doc.images).map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r; setTimeout(r, 4000); }))));
          try { await (doc as any).fonts?.ready; } catch { /* ignore */ }
          const height = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight, 1);
          frame.style.height = `${height}px`;
          const scale = Number(opt.quality) || 2;
          if (widthPx * scale * height * scale > 200_000_000) throw new Error('The document is too long to render at this sharpness. Choose Draft, or split the HTML.');
          const html2canvas = (await import('html2canvas')).default;
          const canvas = await html2canvas(doc.documentElement, { scale, backgroundColor: '#ffffff', useCORS: true, logging: false, width: widthPx, height, windowWidth: widthPx, windowHeight: height });
          const { jsPDF } = await import('jspdf');
          const pdf = new jsPDF({ unit: 'mm', format: [pw, ph], orientation: pw > ph ? 'landscape' : 'portrait', compress: true });
          const pagePx = Math.floor(chh * pxPerMm * scale);
          const slices = pageSlices(canvas.height, pagePx);
          slices.forEach((s, i) => {
            if (i) pdf.addPage([pw, ph], pw > ph ? 'landscape' : 'portrait');
            const part = document.createElement('canvas'); part.width = canvas.width; part.height = Math.max(1, Math.round(s.h));
            const g = part.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, part.width, part.height); g.drawImage(canvas, 0, -s.y);
            pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, cw, (part.height / canvas.width) * cw, undefined, 'FAST');
          });
          const printDoc = `${clean}<style>@page{size:${pw}mm ${ph}mm;margin:${margin}mm}</style>`;
          const ignored = [opt.scripts && 'scripts', opt.cssPage && '@page rules', opt.numbers !== 'none' && opt.numbers && 'page numbers', opt.header && 'header text'].filter(Boolean);
          return { kind: 'multi', parts: [
            { title: `PDF (${slices.length} page${slices.length === 1 ? '' : 's'})`, output: { kind: 'files', files: [{ blob: pdf.output('blob'), filename: name }] } },
            { title: 'Details', output: { kind: 'kv', rows: [
              { label: 'Engine', value: 'On-device rendering', hint: 'Each page is an image, so text cannot be selected or searched, and pages are cut at fixed heights.' },
              { label: 'Why', value: engineError ? `The browser engine failed: ${engineError}` : 'The Devvy backend or its browser engine is not available.', hint: 'Start the backend and run again for a PDF with real text.' },
              ...(ignored.length ? [{ label: 'Not applied', value: ignored.join(', '), hint: 'These need the browser engine.' }] : []),
              { label: 'Pages', value: String(slices.length) },
            ] } },
            { title: 'Cleaned HTML', output: { kind: 'html', html: clean, source: printDoc, filename: name.replace(/\.pdf$/, '.html') } },
          ] };
        } finally { frame.remove(); }
      } };
