import { describe, expect, it } from 'vitest';
import tool from './word-convert';
import { filesOf, run } from './_testkit';
import { docXml, W } from './_wordTestkit';
import { blocksToHtml, layoutLines, repeatedEdges, toLines, type Item } from './_wordFromPdf';

const it2 = (str: string, x: number, y: number, h = 10): Item => ({ str, x, y, width: str.length * h * 0.5, height: h });
const text = (b: any) => b.spans.map((s: any) => s.text).join('');

describe('PDF to Word: running headers', () => {
  it('keeps a heading near the top that differs only by its number from page to page', () => {
    // A4-ish page: the heading sits at the 1 inch margin (y 60 of 800), inside the old 9% band.
    const pages = [1, 2, 3].map((n) => ({ height: 800, lines: toLines([
      it2('ACME confidential', 50, 20), it2(`Page ${n} heading`, 50, 60, 18), it2(`body ${n}`, 50, 300), it2(`body more ${n}`, 50, 320), it2(`${n}`, 290, 775),
    ]) }));
    const drop = repeatedEdges(pages);
    const dropped = [...drop].map((l) => l.cells.map((c) => c.items.map((i) => i.str).join('')).join(' '));
    expect(dropped.filter((t) => t.includes('heading'))).toEqual([]);
    expect(dropped.filter((t) => t === 'ACME confidential')).toHaveLength(3);
    expect(dropped.filter((t) => /^\d$/.test(t))).toHaveLength(3);
  });
  it('keeps body-sized numbered lines just inside the band but outside the outer margin', () => {
    const pages = [1, 2, 3].map((n) => ({ height: 800, lines: toLines([it2(`Step ${n} of the plan`, 50, 64), it2('body', 50, 300)]) }));
    expect(repeatedEdges(pages).size).toBe(0);
  });
});

describe('PDF to Word: right-to-left text', () => {
  // Arabic as some PDFs store it: one shaped glyph per run, placed left to right (visual order).
  const glyphs = (visual: string, x0: number, y: number) => [...visual].map((ch, k) => it2(ch, x0 + k * 6, y));
  it('puts Arabic glyph runs back into reading order and unshapes them', () => {
    const visual = [...'سلام'].reverse().join('');
    const blocks = layoutLines(toLines(glyphs(visual, 400, 100)), 595, { bodySize: 10 });
    expect(blocks[0]).toMatchObject({ kind: 'para', rtl: true });
    expect(text(blocks[0])).toBe('سلام');
    const shaped = layoutLines(toLines(glyphs('ﻡﺎﻠﺳ', 400, 100)), 595, { bodySize: 10 });
    expect(text(shaped[0])).toBe('سلام');
  });
  it('orders whole Hebrew words right to left and leaves Latin lines alone', () => {
    const line = [it2('עולם', 300, 100), it2('שלום', 340, 100)];
    const blocks = layoutLines(toLines([...line, it2('Hello world', 50, 140)]), 595, { bodySize: 10 });
    expect(text(blocks[0])).toBe('שלום עולם');
    expect(text(blocks[1])).toBe('Hello world');
    expect(blocksToHtml(blocks)).toContain('<p dir="rtl">שלום עולם</p>');
  });
  it('marks right-to-left paragraphs as bidirectional in the Word file', async () => {
    const out = await run(tool, 'html-to-docx', {}, {}, { src: '<p dir="rtl">שלום עולם</p><p>Hello</p>' });
    const doc = await docXml(filesOf(out)[0].blob);
    const ps = Array.from(doc.getElementsByTagNameNS(W, 'p')).filter((p) => p.textContent);
    expect(ps[0].getElementsByTagNameNS(W, 'bidi').length).toBe(1);
    expect(ps[1].getElementsByTagNameNS(W, 'bidi').length).toBe(0);
  });
});
