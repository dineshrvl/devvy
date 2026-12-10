import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import tool from './studio';
import { buildPdf, clampRect, History, layoutColumn, moveItem, normRect, toPagePoint, visibleRect, type Annot, type PageState } from './_studioSave';
import { allStreams, hex, makePdf, RED_PNG, widths } from './_testkit';

const pagesOf = (n: number): PageState[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, src: i, rot: 0 }));
const noRaster = { rasterise: async () => { throw new Error('should not rasterise'); } };
const round = (p: { x: number; y: number }) => ({ x: Math.round(p.x * 1000) / 1000 + 0, y: Math.round(p.y * 1000) / 1000 + 0 });

describe('pdf studio', () => {
  it('opens on the right tool for each alias', () => {
    expect(tool.aliases!.map((a) => a.id).sort()).toEqual(['pdf-annotate', 'pdf-crop', 'pdf-editor', 'pdf-organizer', 'pdf-presentation', 'pdf-redact', 'pdf-screenshot', 'pdf-search-redact-studio', 'pdf-sign', 'pdf-sign-certificate-place', 'pdf-studio', 'pdf-studio-form', 'pdf-viewer', 'sign-pdf', 'esign-pdf', 'add-signature-to-pdf', 'fill-and-sign'].sort());
    // Redaction that removes text and certificate signing upload the PDF, so the screen says it uses the backend.
    expect(tool.usesBackendWhenAvailable).toBe(true);
    expect(tool.view).toBeTypeOf('function');
  });
  it('moves items and maps pointer positions through rotation and zoom', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a'], 5, 0)).toEqual(['a']);
    expect(normRect({ x: 10, y: 10, w: -4, h: -6 })).toEqual({ x: 6, y: 4, w: 4, h: 6 });
    // A 200 x 300 pt page at 2x: the centre of the box is the centre of the page.
    expect(round(toPagePoint(0, 0, 0, 2, 200, 300))).toEqual({ x: 100, y: 150 });
    expect(round(toPagePoint(-200, -300, 0, 2, 200, 300))).toEqual({ x: 0, y: 0 });
    // Rotated 90 degrees clockwise, the page's top-left corner is shown at the top right.
    expect(round(toPagePoint(300, -200, 90, 2, 200, 300))).toEqual({ x: 0, y: 0 });
    expect(round(toPagePoint(-300, 200, 270, 2, 200, 300))).toEqual({ x: 0, y: 0 });
    expect(round(toPagePoint(200, 300, 180, 2, 200, 300))).toEqual({ x: 0, y: 0 });
    // A cropped page is shown around the centre of its crop, not of the whole page.
    expect(round(toPagePoint(0, 0, 0, 2, 200, 300, 60, 80))).toEqual({ x: 60, y: 80 });
    expect(round(toPagePoint(20, -10, 90, 2, 200, 300, 60, 80))).toEqual({ x: 55, y: 70 });
  });
  it('keeps drag areas on the page and knows what part of a page is shown', () => {
    expect(clampRect({ x: -10, y: 20, w: 50, h: 400 }, 200, 300)).toEqual({ x: 0, y: 20, w: 40, h: 280 });
    expect(clampRect({ x: 80, y: 80, w: -40, h: -10 }, 200, 300)).toEqual({ x: 40, y: 70, w: 40, h: 10 });
    expect(clampRect({ x: 500, y: 500, w: 10, h: 10 }, 200, 300)).toEqual({ x: 196, y: 296, w: 4, h: 4 });
    expect(visibleRect({ id: 'a', src: 0, rot: 0 }, { w: 200, h: 300 })).toEqual({ x: 0, y: 0, w: 200, h: 300 });
    expect(visibleRect({ id: 'a', src: 0, rot: 90, crop: { x: 10, y: 20, w: 100, h: 50 } }, { w: 200, h: 300 })).toEqual({ x: 10, y: 20, w: 100, h: 50 });
  });
  it('undoes and redoes, and forgets redo after a new edit', () => {
    const h = new History<number>(3);
    expect(h.canUndo).toBe(false);
    expect(h.undo(0)).toBeNull();
    h.record(0); h.record(1); h.record(2);
    expect(h.undo(3)).toBe(2);
    expect(h.undo(2)).toBe(1);
    expect(h.canRedo).toBe(true);
    expect(h.redo(1)).toBe(2);
    h.record(2);
    expect(h.canRedo).toBe(false);
    h.record(5); h.record(6); h.record(7);
    expect([h.undo(8), h.undo(7), h.undo(6), h.undo(5)]).toEqual([7, 6, 5, null]);
  });
  it('lays pages out in a column and mounts only those near the viewport', () => {
    const col = layoutColumn(Array(100).fill(1000), 16, 24);
    expect(col.tops.slice(0, 3)).toEqual([24, 1040, 2056]);
    expect(col.total).toBe(24 + 100 * 1000 + 99 * 16 + 24);
    expect(col.visible(0, 800, 600)).toEqual([0, 1]);
    expect(col.visible(50_000, 800, 600)).toEqual([48, 50]);
    expect(col.visible(col.total, 800, 600)).toEqual([99, 99]);
    expect(col.pageAt(0, 0)).toBe(0);
    expect(col.pageAt(1040, 0)).toBe(1);
    expect(col.pageAt(900, 400)).toBe(1);
    expect(col.pageAt(10_000_000, 0)).toBe(99);
    expect(layoutColumn([], 16, 24).visible(0, 800)).toEqual([0, -1]);
  });
  it('saves a crop made by dragging, following the page rotation', async () => {
    const src = await PDFDocument.load(await makePdf(2));
    src.getPage(1).setRotation((await import('pdf-lib')).degrees(90));
    const pages = pagesOf(2);
    pages[0].crop = { x: 10, y: 20, w: 100, h: 50 };
    // Page 2 is 220 x 300 turned clockwise, so it is shown 300 wide and 220 tall.
    pages[1].crop = { x: 0, y: 0, w: 150, h: 220 };
    const a: Annot[] = [{ id: 't', page: 'p0', type: 'text', x: 20, y: 30, text: 'Kept', size: 12, color: '#000000' }];
    const out = await PDFDocument.load(await buildPdf(await src.save(), pages, a, noRaster));
    const b0 = out.getPage(0).getCropBox(), b1 = out.getPage(1).getCropBox();
    expect([b0.x, b0.y, b0.width, b0.height]).toEqual([10, 230, 100, 50]);
    // The left half on screen is the bottom half of the unrotated page.
    expect([b1.x, b1.y, b1.width, b1.height]).toEqual([0, 0, 220, 150]);
    expect(out.getPage(0).getMediaBox()).toEqual(b0);
    // The text keeps its place on the page: it is positioned before the crop is applied.
    expect(allStreams(out)).toMatch(/1 0 0 1 20 260\.4 Tm/);
  });
  it('saves page order, rotation and deletions', async () => {
    const bytes = await makePdf(4);
    const pages = [{ id: 'c', src: 2, rot: 90 }, { id: 'a', src: 0, rot: 0 }, { id: 'd', src: 3, rot: 270 }];
    const out = await PDFDocument.load(await buildPdf(bytes, pages, [], noRaster));
    expect(widths(out)).toEqual([230, 210, 240]);
    expect(out.getPages().map((p) => p.getRotation().angle)).toEqual([90, 0, 270]);
    await expect(buildPdf(bytes, [], [], noRaster)).rejects.toThrow(/no pages left/);
  });
  it('draws text, ink, highlights and signatures onto the right page', async () => {
    const bytes = await makePdf(2);
    const sig = `data:image/png;base64,${btoa(String.fromCharCode(...RED_PNG))}`;
    const annots: Annot[] = [
      { id: '1', page: 'p1', type: 'text', x: 20, y: 30, text: 'Approved\nline two', size: 12, color: '#0000ff' },
      { id: '2', page: 'p1', type: 'draw', points: [{ x: 10, y: 10 }, { x: 50, y: 40 }, { x: 60, y: 45 }], color: '#ff0000', width: 2 },
      { id: '3', page: 'p1', type: 'highlight', x: 80, y: 80, w: -40, h: -10, color: '#ffff00' },
      { id: '4', page: 'p1', type: 'image', x: 100, y: 200, w: 60, h: 20, src: sig },
    ];
    const out = await PDFDocument.load(await buildPdf(bytes, pagesOf(2), annots, noRaster));
    const first = await PDFDocument.create(); first.addPage((await first.copyPages(out, [0]))[0]);
    const second = await PDFDocument.create(); second.addPage((await second.copyPages(out, [1]))[0]);
    const s1 = allStreams(await PDFDocument.load(await first.save())), s2 = allStreams(await PDFDocument.load(await second.save()));
    expect(s1).not.toContain(hex('Approved'));
    expect(s2).toContain(hex('Approved'));
    expect(s2).toContain(hex('line two'));
    // Text 30 pt from the top of a 300 pt page: baseline at 300 - (30 + 12 * 0.8).
    expect(s2).toMatch(/1 0 0 1 20 260\.4 Tm/);
    expect(s2).toMatch(/\/Image-\d+ Do/);
    expect(s2).toMatch(/10 290 m/);
  });
  it('falls back to an image for text the font cannot encode', async () => {
    const bytes = await makePdf(1);
    const a: Annot[] = [{ id: '1', page: 'p0', type: 'text', x: 5, y: 5, text: '日本語', size: 12, color: '#000000' }];
    await expect(buildPdf(bytes, pagesOf(1), a, noRaster)).rejects.toThrow(/cannot draw/);
    let asked = '';
    const out = await buildPdf(bytes, pagesOf(1), a, { ...noRaster, textImage: async (t) => { asked = t; return { data: RED_PNG, width: 36, height: 14 }; } });
    expect(asked).toBe('日本語');
    expect(allStreams(await PDFDocument.load(out))).toMatch(/\/Image-\d+ Do/);
  });
  it('removes the content under a redaction by replacing the page with an image', async () => {
    const bytes = await makePdf(3, { prefix: 'Secret' });
    expect(allStreams(await PDFDocument.load(bytes))).toContain(hex('Secret 2'));
    const calls: unknown[] = [];
    const annots: Annot[] = [
      { id: 'r', page: 'p1', type: 'redact', x: 60, y: 140, w: -50, h: 30 },
      { id: 't', page: 'p1', type: 'text', x: 10, y: 10, text: 'Reviewed', size: 10, color: '#000000' },
    ];
    const pages = pagesOf(3); pages[1].rot = 90;
    const out = await PDFDocument.load(await buildPdf(bytes, pages, annots, { rasterise: async (src, rects) => { calls.push([src, rects]); return { data: RED_PNG, width: 220, height: 300 }; } }));
    expect(calls).toEqual([[1, [{ x: 10, y: 140, w: 50, h: 30 }]]]);
    const s = allStreams(out);
    expect(s).toContain(hex('Secret 1'));
    expect(s).toContain(hex('Secret 3'));
    expect(s).not.toContain(hex('Secret 2'));
    expect(s).toContain(hex('Reviewed'));
    expect(out.getPageCount()).toBe(3);
    expect([out.getPage(1).getWidth(), out.getPage(1).getHeight(), out.getPage(1).getRotation().angle]).toEqual([220, 300, 90]);
  });
});
