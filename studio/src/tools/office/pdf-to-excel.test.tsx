import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { cutRows, detectGuides, groupLines, pageList, pageTable, splitWideSpaces, tablesToCsv, tablesToXlsx, type Piece } from './_pdfTables';
import { grid, readXlsx } from './_excelTestkit';

// The app's pdf.js helper needs a browser worker; the Node build of the same library reads the same text layer.
vi.mock('~/tools/pdf/_pdfjs', async () => {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return {
    openPdf: async (src: Blob) => pdfjs.getDocument({ data: new Uint8Array(await src.arrayBuffer()), disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise,
    closePdf: async (pdf: any) => { await pdf.loadingTask.destroy(); },
    renderPage: async () => { throw new Error('no canvas'); },
    pageItems: async (page: any) => {
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = content.items.filter((it: any) => typeof it.str === 'string').map((it: any) => {
        const t = pdfjs.Util.transform(viewport.transform, it.transform);
        const height = Math.hypot(t[2], t[3]) || it.height || 0;
        return { str: it.str, x: t[4], y: t[5] - height, width: it.width, height, fontName: '', eol: !!it.hasEOL, angle: 0 };
      });
      return { items, width: viewport.width, height: viewport.height };
    },
  };
});

const piece = (str: string, x: number, y: number, width = str.length * 5): Piece => ({ str, x, y, width, height: 10 });
const statement: Piece[] = [
  piece('Statement of account for March', 60, 40),
  piece('Date', 60, 100), piece('Description', 140, 100), piece('Amount', 400, 100),
  piece('2024-03-01', 60, 114), piece('Coffee beans', 140, 114), piece('12.50', 405, 114),
  piece('2024-03-02', 60, 128.6), piece('Rent for', 140, 128), piece('March', 185, 128), piece('1,200.00', 392, 128),
  piece('paid late', 140, 142),
  piece('2024-03-09', 60, 156), piece('Refund', 140, 156), piece('007', 410, 156),
];

describe('table detection', () => {
  it('groups lines and finds the column gaps', () => {
    const lines = groupLines(statement);
    expect(lines.map((l) => l.pieces.map((p) => p.str).join('|'))).toEqual(['Statement of account for March', 'Date|Description|Amount', '2024-03-01|Coffee beans|12.50', '2024-03-02|Rent for|March|1,200.00', 'paid late', '2024-03-09|Refund|007']);
    const guides = detectGuides(lines);
    expect(guides).toHaveLength(2);
    expect(guides[0]).toBeGreaterThan(110); expect(guides[0]).toBeLessThan(140);
    expect(guides[1]).toBeGreaterThan(215); expect(guides[1]).toBeLessThan(392);
    expect(cutRows(lines, guides)[3]).toEqual(['2024-03-02', 'Rent for March', '1,200.00']);
  });
  it('builds the page table with options', () => {
    expect(pageTable(statement, { tableRowsOnly: true }).rows).toEqual([['Date', 'Description', 'Amount'], ['2024-03-01', 'Coffee beans', '12.50'], ['2024-03-02', 'Rent for March', '1,200.00'], ['2024-03-09', 'Refund', '007']]);
    expect(pageTable(statement, { tableRowsOnly: true, joinWrapped: true }).rows[2]).toEqual(['2024-03-02', 'Rent for March paid late', '1,200.00']);
    expect(pageTable(statement, {}).rows[0]).toEqual(['Statement of account for March', '', '']);
    // manual guides override detection
    expect(pageTable(statement, { guides: [130], tableRowsOnly: true }).rows[1]).toEqual(['2024-03-01', 'Coffee beans 12.50']);
    expect(pageTable(statement, { guides: [] }).rows[2]).toEqual(['2024-03-01 Coffee beans 12.50']);
    expect(pageTable([], {}).rows).toEqual([]);
  });
  it('splits a piece that holds two columns separated by wide spaces', () => {
    const parts = splitWideSpaces({ str: 'Pen    12', x: 100, y: 0, width: 90, height: 10 });
    expect(parts.map((p) => [p.str, Math.round(p.x)])).toEqual([['Pen', 100], ['12', 170]]);
    expect(splitWideSpaces(piece('one two', 0, 0))).toHaveLength(1);
  });
  it('reads page lists', () => {
    expect(pageList('', 3)).toEqual([1, 2, 3]);
    expect(pageList('2-, 1', 4)).toEqual([1, 2, 3, 4]);
    expect(pageList('3-2 9', 5)).toEqual([2, 3]);
    expect(() => pageList('x', 3)).toThrow(/not a page/);
    expect(() => pageList('9', 3)).toThrow(/none of the pages/);
  });
  it('writes XLSX and CSV, per page or combined', async () => {
    const pages = [{ page: 1, rows: [['Date', 'Amt', 'Code'], ['2024-03-01', '1,200.00', '007']] }, { page: 2, rows: [] }, { page: 3, rows: [['x', '5']] }];
    const per = await readXlsx(await tablesToXlsx(pages));
    expect(per.SheetNames).toEqual(['Page 1', 'Page 3']);
    expect(grid(per, 'Page 1')[1]).toEqual([45352, 1200, '007']);
    const one = await readXlsx(await tablesToXlsx(pages, { combine: true, pageColumn: true, detectTypes: false }));
    expect(grid(one)).toEqual([['1', 'Date', 'Amt', 'Code'], ['1', '2024-03-01', '1,200.00', '007'], ['3', 'x', '5', null]]);
    const csv = await tablesToCsv(pages);
    expect(csv.map((f) => f.filename)).toEqual(['page-1.csv', 'page-3.csv']);
    expect(await csv[0].blob.text()).toBe('Date,Amt,Code\n2024-03-01,"1,200.00",007\n');
    expect(await (await tablesToCsv(pages, { combine: true }))[0].blob.text()).toContain('x,5\n');
    await expect(tablesToXlsx([{ page: 1, rows: [] }])).rejects.toThrow(/No table text/);
  });
});

describe('PDF to Excel screen', () => {
  let root: Root | null = null, host: HTMLDivElement;
  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  });
  afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); });
  const settle = async (n = 12) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 40)); }); };
  const button = (label: RegExp) => [...host.querySelectorAll('button')].find((b) => label.test(b.getAttribute('aria-label') ?? '') || label.test(b.textContent ?? ''))!;
  const tableRows = () => [...host.querySelectorAll('table[aria-label="Detected table"] tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));

  it('reads a real PDF, shows guides and the table, and lets guides be removed and reset', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    for (const n of [1, 2]) {
      const page = pdf.addPage([595, 842]);
      const t = (s: string, x: number, y: number) => page.drawText(s, { x, y: 842 - y, size: 11, font });
      t(`Price list, page ${n}`, 60, 60);
      t('Item', 60, 120); t('Qty', 250, 120); t('Price', 400, 120);
      t('Bolt', 60, 136); t('4', 250, 136); t('1.50', 400, 136);
      t(n === 1 ? 'Nut' : 'Washer', 60, 152); t('12', 250, 152); t('0.20', 400, 152);
    }
    const { default: View } = await import('./_PdfToExcelView');
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    act(() => root!.render(createElement(Tooltip.Provider, null, createElement(View, { tabId: 't', fullscreen: false }))));
    expect(host.textContent).toContain('Open a PDF to pull its tables into Excel');
    const ev = new Event('drop', { bubbles: true }) as Event & { dataTransfer?: unknown };
    ev.dataTransfer = { files: [new File([(await pdf.save()) as unknown as BlobPart], 'prices.pdf', { type: 'application/pdf' })] };
    act(() => { host.firstElementChild!.dispatchEvent(ev); });
    await settle();
    expect(host.textContent).toContain('Page 1 of 2');
    expect(tableRows()).toEqual([['Item', 'Qty', 'Price'], ['Bolt', '4', '1.50'], ['Nut', '12', '0.20']]);
    expect(host.querySelectorAll('[role="slider"]')).toHaveLength(2);
    expect(host.textContent).toContain('3 columns · detected');

    act(() => { host.querySelector('[role="slider"]')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(tableRows()[1]).toEqual(['Bolt 4', '1.50']);
    expect(host.textContent).toContain('2 columns · set by hand');
    act(() => { button(/Reset to detected/).click(); });
    expect(tableRows()[1]).toEqual(['Bolt', '4', '1.50']);

    act(() => { button(/Next page/).click(); });
    await settle(6);
    expect(tableRows()[2]).toEqual(['Washer', '12', '0.20']);
  }, 30_000);
});
