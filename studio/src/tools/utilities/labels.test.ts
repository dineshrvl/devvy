import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { runMode } from '~/core/runner';
import type { Output } from '~/core/types';
import { findEntry } from '~/core/registry';
import codes from './codes';
import { buildItems, customTemplate, fitFont, LABEL_TEMPLATES, layoutLabel, MM, paginate, SAMPLE_LABELS, slots, codeSvg, viewBox } from './_labels';

const mode = codes.modes!.find((m) => m.id === 'barcode-labels')!;
const api = { base: '', json: async () => { throw new Error('none'); }, blob: async () => { throw new Error('none'); }, form: async () => { throw new Error('none'); }, health: async () => false };
async function run(input: Record<string, string>, opt: Record<string, unknown> = {}, files: Record<string, File[]> = {}): Promise<Output> {
  const r = await runMode(mode, { input, opt, files }, [], api as never, new AbortController().signal);
  if (r.error) throw new Error(r.error);
  if (!r.output) throw new Error(`idle: ${r.idle}`);
  return r.output;
}
const part = (o: Output, title: string) => (o.kind === 'multi' ? o.parts.find((p) => p.title.startsWith(title))?.output : undefined);
const pdfOf = async (o: Output) => { const f = part(o, 'PDF'); if (f?.kind !== 'files') throw new Error('no pdf'); return PDFDocument.load(new Uint8Array(await f.files[0].blob.arrayBuffer())); };

describe('label templates', () => {
  it('fit on their page and match the published sizes', () => {
    for (const t of LABEL_TEMPLATES) {
      const s = slots(t);
      expect(s).toHaveLength(t.cols * t.rows);
      for (const r of s) {
        expect(r.x, t.id).toBeGreaterThanOrEqual(-0.01);
        expect(r.y, t.id).toBeGreaterThanOrEqual(-0.5);
        expect(r.x + r.w, t.id).toBeLessThanOrEqual(t.page[0] + 0.5);
        expect(r.y + r.h, t.id).toBeLessThanOrEqual(t.page[1] + 0.5);
      }
    }
    const l7160 = LABEL_TEMPLATES.find((t) => t.id === 'avery-l7160')!;
    expect([l7160.cols, l7160.rows, +(l7160.w / MM).toFixed(1), +(l7160.h / MM).toFixed(1)]).toEqual([3, 7, 63.5, 38.1]);
    const a5160 = LABEL_TEMPLATES.find((t) => t.id === 'avery-5160')!;
    expect(a5160.page).toEqual([612, 792]);
    // first label: 0.5 in from the top, 3/16 in from the left
    expect(slots(a5160)[0]).toEqual({ x: 13.5, y: 792 - 36 - 72, w: 189, h: 72 });
    const roll = LABEL_TEMPLATES.find((t) => t.id === 'thermal-50x25')!;
    expect(slots(roll)).toEqual([{ x: 0, y: 0, w: 50 * MM, h: 25 * MM }]);
  });
  it('checks that a custom grid fits on the page', () => {
    expect(customTemplate({ page: 'a4', cols: 3, rows: 8, w: 70, h: 37, top: 0.5, left: 0, gapX: 0, gapY: 0 }).cols).toBe(3);
    expect(() => customTemplate({ page: 'a4', cols: 4, rows: 8, w: 70, h: 37, top: 0, left: 0, gapX: 0, gapY: 0 })).toThrow(/does not fit/);
    const own = customTemplate({ page: 'custom', pageW: 100, pageH: 50, cols: 2, rows: 1, w: 48, h: 48, top: 1, left: 1, gapX: 2, gapY: 0 });
    expect(own.page.map((v) => Math.round(v / MM))).toEqual([100, 50]);
  });
});

describe('label items and layout', () => {
  const rows = [{ sku: 'A1', name: 'Mug', qty: '2' }, { sku: 'B2', name: 'Pot', qty: '0' }, { sku: 'C3', name: 'Cup', qty: 'x' }];
  it('fills the code and text from each row, with copies', () => {
    expect(buildItems(rows.slice(0, 1), { code: 'https://x.test/{sku}', text: '{name|upper}\n\n#{n}' })).toEqual([{ code: 'https://x.test/A1', lines: ['MUG', '#1'] }]);
    expect(buildItems(rows, { code: '{sku}', text: '', copies: 2 })).toHaveLength(6);
    // a copies column wins; a value that is not a number falls back to Copies
    expect(buildItems(rows, { code: '{sku}', text: '', copies: 1, copiesColumn: 'qty' }).map((i) => i.code)).toEqual(['A1', 'A1', 'C3']);
    expect(() => buildItems(rows, { code: '{nope}', text: '' })).toThrow(/no column named "nope"/);
  });
  it('leaves used positions empty and pages the rest', () => {
    expect(paginate([1, 2, 3, 4, 5], 3, 2)).toEqual([[null, null, 1], [2, 3, 4], [5]]);
    expect(paginate([], 3)).toEqual([[]]);
  });
  it('puts a QR code beside the text on a wide label and a barcode above it', () => {
    const s = { x: 0, y: 0, w: 180, h: 100 };
    const side = layoutLabel(s, { pad: 5, type: 'qrcode', lines: 2, layout: 'auto', fontSize: 10 });
    expect(side.side).toBe(true);
    expect(side.code!.w).toBe(side.code!.h);
    expect(side.text!.x).toBeGreaterThan(side.code!.x + side.code!.w);
    const stack = layoutLabel(s, { pad: 5, type: 'code128', lines: 2, layout: 'auto', fontSize: 10 });
    expect(stack.side).toBe(false);
    expect(stack.code!.y).toBeGreaterThan(stack.text!.y + stack.text!.h - 0.01);
    expect(layoutLabel(s, { pad: 5, type: 'none', lines: 2, layout: 'auto', fontSize: 10 }).code).toBeNull();
  });
  it('shrinks text to fit', () => {
    const width = (t: string, size: number) => t.length * size * 0.5;
    expect(fitFont(['short'], { w: 100, h: 50 }, 12, width)).toBe(12);
    expect(fitFont(['a much longer line of text here'], { w: 100, h: 50 }, 12, width)).toBeLessThan(12);
    expect(fitFont(['x', 'y', 'z'], { w: 100, h: 12 }, 12, width)).toBeLessThanOrEqual(4);
  });
  it('draws a linear barcode in the shape of its area', async () => {
    const wide = viewBox(await codeSvg('code128', 'SKU-10001', { w: 200, h: 40 }, false));
    const tall = viewBox(await codeSvg('code128', 'SKU-10001', { w: 200, h: 100 }, false));
    expect(wide.width).toBe(tall.width);
    expect(tall.height / tall.width).toBeGreaterThan(wide.height / wide.width);
    expect(Math.abs(wide.height / wide.width - 0.2)).toBeLessThan(0.05);
  });
});

describe('Label sheet from a list', () => {
  it('is found by the words people search with', () => {
    expect(findEntry('barcode-labels')?.tool.id).toBe('codes');
    expect(mode.keywords).toEqual(expect.arrayContaining(['bulk barcode generator', 'avery 5160 template', 'asset tag qr code generator']));
  });
  it('waits for a list', async () => {
    const r = await runMode(mode, { input: {}, opt: {}, files: {} }, [], api as never, new AbortController().signal);
    expect(r.idle).toMatch(/Add a list/);
  });
  it('makes one A4 sheet of QR labels from the sample', async () => {
    const out = await run({ src: SAMPLE_LABELS });
    const doc = await pdfOf(out);
    expect(doc.getPageCount()).toBe(1);
    expect(Math.round(doc.getPage(0).getWidth() / MM)).toBe(210);
    const summary = part(out, 'Summary');
    expect(summary?.kind === 'kv' && summary.rows[0]).toMatchObject({ label: 'Labels', value: '5' });
    expect(summary?.kind === 'kv' && summary.rows.find((r) => r.label === 'Code value')?.value).toBe('{sku}');
  });
  it('makes one page per label on a thermal roll, and lists values a code cannot hold', async () => {
    const csv = 'code,name\n5901234123457,Good\nABC,Bad\n4006381333931,Good too';
    const out = await run({ src: csv }, { template: 'thermal-50x25', type: 'ean13', text: '{name}' });
    const doc = await pdfOf(out);
    expect(doc.getPageCount()).toBe(3);
    expect(Math.round(doc.getPage(0).getWidth() / MM)).toBe(50);
    const problems = part(out, 'Problems');
    expect(problems?.kind === 'table' && problems.rows).toEqual([[2, 'ABC', expect.any(String)]]);
  });
  it('reads an uploaded file, skips used labels and spreads over sheets', async () => {
    const rows = Array.from({ length: 30 }, (_, i) => `ID-${i + 1},Asset ${i + 1}`).join('\n');
    const file = new File([`id,name\n${rows}`], 'assets.csv', { type: 'text/csv' });
    const out = await run({}, { template: 'avery-5160', type: 'code128', skip: 5, outline: true }, { data: [file] });
    expect((await pdfOf(out)).getPageCount()).toBe(2);
  });
  it('builds a custom grid and says when it does not fit', async () => {
    const out = await run({ src: 'a\n1\n2' }, { template: 'custom', page: 'letter', cols: 2, rows: 2, w: 100, h: 50, type: 'none' });
    expect((await pdfOf(out)).getPageCount()).toBe(1);
    await expect(run({ src: 'a\n1' }, { template: 'custom', page: 'a4', cols: 5, rows: 2, w: 100, h: 50 })).rejects.toThrow(/does not fit/);
  });
});
