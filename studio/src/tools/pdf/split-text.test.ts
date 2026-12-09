import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import organise from './organise';
import { extract, matcher, planBySize, planTextSplit } from './_textSplit';
import { asFile, filesOf, reload, run } from './_testkit';

// The app's pdf.js helper needs a browser worker; the Node build of the same library reads the same text.
vi.mock('./_pdfjs', async () => {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pageText = async (page: any) => (await page.getTextContent()).items.map((it: any) => it.str + (it.hasEOL ? '\n' : '')).join('').trim();
  return {
    openPdf: async (src: Blob) => pdfjs.getDocument({ data: new Uint8Array(await src.arrayBuffer()), disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise,
    closePdf: async (pdf: any) => { await pdf.loadingTask.destroy(); },
    allText: async (pdf: any) => { const out: string[] = []; for (let i = 1; i <= pdf.numPages; i++) out.push(await pageText(await pdf.getPage(i))); return out; },
  };
});

/** One page per entry; each line of the entry is drawn as its own line of text. */
async function textPdf(pages: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const t of pages) {
    const page = doc.addPage([300, 300]);
    t.split('\n').forEach((line, i) => page.drawText(line, { x: 20, y: 260 - i * 20, size: 12, font }));
  }
  return doc.save();
}

const tool = organise;

describe('planning a split by text', () => {
  const pages = ['Cover letter', 'Payslip for March\nEmployee ID: 1001', 'continued', 'Payslip for March\nEmployee ID: 1002', 'Payslip for March\nEmployee ID: 1003'];
  it('starts a file at each page with the phrase, keeping a cover page with the first', () => {
    const p = planTextSplit(pages, { how: 'match', start: matcher('payslip  for', 'contains'), name: 'Employee ID:', fileName: 'payslip-{value}', original: 'all.pdf' });
    expect(p.files.map((f) => [f.filename, f.pages])).toEqual([['payslip-1001.pdf', [0, 1, 2]], ['payslip-1002.pdf', [3]], ['payslip-1003.pdf', [4]]]);
    expect(p.leading).toEqual([0]);
  });
  it('starts a file when the value changes, and keeps pages without it with the one before', () => {
    const p = planTextSplit(['ID: 7\nPart 1', 'Part 2', 'ID: 7\nPart 3', 'ID: 8'], { how: 'change', name: 'ID: (\\d+)', fileName: '', original: 'x.pdf' });
    expect(p.files.map((f) => [f.filename, f.pages])).toEqual([['7.pdf', [0, 1, 2]], ['8.pdf', [3]]]);
    expect(() => planTextSplit(['a', 'b'], { how: 'change', name: 'ID: (\\d+)', fileName: '', original: 'x.pdf' })).toThrow(/not found on any page/);
  });
  it('splits every N pages and names files from the template', () => {
    const p = planTextSplit(['a', 'b', 'c'], { how: 'every', every: 2, fileName: '', original: 'Book.pdf' });
    expect(p.files.map((f) => f.filename)).toEqual(['Book-1.pdf', 'Book-2.pdf']);
    const q = planTextSplit(['Invoice No INV/1', 'Invoice No INV/1', 'x'], { how: 'every', every: 1, name: 'Invoice No', fileName: '{value} p{page}', original: 'b.pdf' });
    expect(q.files.map((f) => f.filename)).toEqual(['INV-1 p1.pdf', 'INV-1 p2.pdf', 'no-match-3 p3.pdf']);
  });
  it('makes repeated names unique', () => {
    const p = planTextSplit(['ID: 1', 'ID: 1'], { how: 'every', every: 1, name: 'ID:', fileName: '', original: 'b.pdf' });
    expect(p.files.map((f) => f.filename)).toEqual(['1.pdf', '1-2.pdf']);
  });
  it('reads values with a label or a regular expression', () => {
    expect(extract('Employee ID:', 'Name: A\nEmployee ID:   E-42 \nDept: X')).toBe('E-42');
    expect(extract('PAN:\\s*([A-Z]{5}\\d{4}[A-Z])', 'pan: abcpr1234k')).toBe('abcpr1234k');
    expect(extract('PAN:\\s*([A-Z]{5}\\d{4}[A-Z])', 'pan: abcpr1234k', true)).toBeNull();
    expect(extract('INV-\\d+', 'see INV-0042 here')).toBe('INV-0042');
    expect(() => matcher('(', 'regex')).toThrow(/not a valid regular expression/);
    expect(() => planTextSplit(['x'], { how: 'match', start: matcher('nope', 'contains'), fileName: '', original: 'a.pdf' })).toThrow(/No page contains/);
  });
});

describe('planning a split by size', () => {
  it('keeps each part under the limit with few measurements', async () => {
    const pageSizes = [30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
    let calls = 0;
    const size = async (s: number, e: number) => { calls++; return 10 + pageSizes.slice(s, e).reduce((a, b) => a + b, 0); };
    const r = await planBySize(10, 100, size);
    expect(r.parts).toEqual([[0, 3], [3, 6], [6, 9], [9, 10]]);
    expect(r.oversize).toEqual([]);
    expect(calls).toBeLessThan(25);
  });
  it('puts a page over the limit in a part of its own', async () => {
    const sizes = [10, 500, 10, 10];
    const r = await planBySize(4, 100, async (s, e) => sizes.slice(s, e).reduce((a, b) => a + b, 0));
    expect(r.parts).toEqual([[0, 1], [1, 2], [2, 4]]);
    expect(r.oversize).toEqual([1]);
  });
});

describe('Split by text', () => {
  it('splits payslips into one file per employee, named from the page', async () => {
    const bytes = await textPdf(['Payslip March 2026\nEmployee ID: 1001\nAsha', 'Payslip March 2026\nEmployee ID: 1002\nVikram', 'Page 2 of the payslip', 'Payslip March 2026\nEmployee ID: 1003']);
    const out = await run(tool, 'pdf-split-text', { file: [asFile(bytes, 'march.pdf')] }, { how: 'match', start: 'Payslip March', kind: 'contains', name: 'Employee ID: (\\d+)', fileName: 'payslip-{value}' });
    const files = filesOf(out);
    expect(files.map((f) => f.filename)).toEqual(['payslip-1001.pdf', 'payslip-1002.pdf', 'payslip-1003.pdf']);
    expect((await reload(files[1])).getPageCount()).toBe(2);
    const summary = out.kind === 'multi' ? out.parts.find((p) => p.title === 'Summary')!.output : null;
    expect(summary?.kind === 'table' && summary.rows).toEqual([['payslip-1001.pdf', '1', '1001'], ['payslip-1002.pdf', '2-3', '1002'], ['payslip-1003.pdf', '4', '1003']]);
  });
  it('shows the text of each page with the defaults, and waits for a phrase', async () => {
    const bytes = await textPdf(['Alpha', 'Beta']);
    const out = await run(tool, 'pdf-split-text', { file: [asFile(bytes)] }, {});
    expect(filesOf(out)).toHaveLength(2);
    const text = out.kind === 'multi' ? out.parts.find((p) => p.title === 'Page text')!.output : null;
    expect(text?.kind === 'table' && text.rows).toEqual([[1, 'Alpha'], [2, 'Beta']]);
    await expect(run(tool, 'pdf-split-text', { file: [asFile(bytes)] }, { how: 'match' })).rejects.toThrow(/idle: Enter the phrase/);
  });
});

describe('Split by size', () => {
  it('cuts a PDF into parts under the limit', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    // Uncompressible content so that each page has a real size.
    const junk = Array.from({ length: 1500 }, (_, i) => ((i * 7919) % 9973).toString(36)).join(' ');
    for (let k = 0; k < 8; k++) { const p = doc.addPage([600, 800]); for (let l = 0; l < 40; l++) p.drawText(junk.slice(l * 60 + k, l * 60 + k + 60), { x: 10, y: 780 - l * 18, size: 8, font }); }
    const bytes = await doc.save();
    const limitKb = Math.ceil(bytes.length / 1024 / 3);
    const out = await run(tool, 'pdf-split-size', { file: [asFile(bytes, 'big.pdf')] }, { max: limitKb, unit: 'kb' });
    const files = filesOf(out);
    expect(files.length).toBeGreaterThanOrEqual(3);
    expect(files[0].filename).toBe('big-part-1.pdf');
    let pages = 0;
    for (const f of files) { expect(f.blob.size).toBeLessThanOrEqual(limitKb * 1024); pages += (await reload(f)).getPageCount(); }
    expect(pages).toBe(8);
    const small = await run(tool, 'pdf-split-size', { file: [asFile(bytes, 'big.pdf')] }, { max: 50, unit: 'mb' });
    expect(small.kind === 'kv' && small.rows[0].label).toBe('Already under the limit');
  });
});
