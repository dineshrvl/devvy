import { expect, it, vi } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import tool from './word-convert';
import { asFile, filesOf, part, run } from './_testkit';
import { mammothHtml } from './_wordTestkit';

// The app's pdf.js helper loads the browser build with a worker URL, which Node cannot run. The test swaps in
// the Node build of the same library with the same text-position maths, so the real PDF text layer is read.
vi.mock('~/tools/pdf/_pdfjs', async () => {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return {
    openPdf: async (src: Blob) => pdfjs.getDocument({ data: new Uint8Array(await src.arrayBuffer()), disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise,
    closePdf: async (pdf: any) => { await pdf.loadingTask.destroy(); },
    pageImagePlacements: async () => [],
    imageCanvas: async () => null,
    pageItems: async (page: any) => {
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = content.items.filter((it: any) => typeof it.str === 'string').map((it: any) => {
        const t = pdfjs.Util.transform(viewport.transform, it.transform);
        const height = Math.hypot(t[2], t[3]) || it.height || 0;
        return { str: it.str, x: t[4], y: t[5] - height, width: it.width, height, fontName: it.fontName ?? '', eol: !!it.hasEOL, bold: /bold/i.test(it.fontName ?? ''), italic: false, angle: 0 };
      });
      return { items, width: viewport.width, height: viewport.height };
    },
  };
});

it('PDF to Word rebuilds headings, paragraphs, lists and a table from a real PDF', async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (let n = 1; n <= 3; n++) {
    const page = pdf.addPage([595, 842]);
    const t = (s: string, x: number, y: number, size = 11, f = font) => page.drawText(s, { x, y: 842 - y, size, font: f });
    t('Acme confidential', 60, 30, 9);
    if (n === 1) {
      t('Annual Report', 60, 90, 24, bold);
      t('This first line of the paragraph is long enough to reach the right margin of the text', 60, 130);
      t('and this is where it ends.', 60, 144);
      t('- first point', 70, 180);
      t('- second point', 70, 194);
      t('Item', 60, 240); t('Qty', 250, 240); t('Price', 400, 240);
      t('Bolt', 60, 254); t('4', 250, 254); t('1.50', 400, 254);
      t('Nut', 60, 268); t('12', 250, 268); t('0.20', 400, 268);
    } else t(`Body text of page ${n}.`, 60, 130);
    t(`Page ${n}`, 280, 810, 9);
  }
  const file = asFile(await pdf.save(), 'report.pdf', 'application/pdf');
  const out = await run(tool, 'pdf-to-docx', { file: [file] }, { images: false });
  const docx = filesOf(out)[0];
  expect(docx.filename).toBe('report.docx');
  const html = await mammothHtml(docx.blob);
  expect(html).toContain('<h1>Annual Report</h1>');
  expect(html).toContain('right margin of the text and this is where it ends.');
  expect(html).toMatch(/<ul><li>first point<\/li><li>second point<\/li><\/ul>/);
  expect(html).toMatch(/<table>.*Bolt.*1\.50.*Nut.*0\.20.*<\/table>/s);
  expect(html).not.toContain('Acme confidential');
  expect(html).not.toContain('Page 2');
  expect(html).toContain('Body text of page 3.');
  const rows = part(out, 'kv').rows;
  expect(rows.find((r) => r.label === 'Tables')!.value).toBe('1');
  expect(rows.find((r) => r.label === 'Repeated header and footer lines removed')!.value).toBe('6');
  const kept = await run(tool, 'pdf-to-docx', { file: [file] }, { images: false, edges: false, tables: false, breaks: true });
  const html2 = await mammothHtml(filesOf(kept)[0].blob);
  expect(html2).toContain('Acme confidential');
  expect(html2).not.toContain('<table>');
}, 30_000);
