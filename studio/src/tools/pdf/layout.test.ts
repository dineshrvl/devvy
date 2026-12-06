import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFName, PDFRawStream, PDFString, decodePDFRawStream, degrees } from 'pdf-lib';
import tool, { cropBox, fitInto, tileCentres } from './layout';
import { MM } from './_pages';
import { drawBehind, flattenAnnotations, pageView } from './_pdf';
import { allStreams, asFile, filesOf, hex, makePdf, reload, run, RED_PNG } from './_testkit';

const box = (doc: PDFDocument, i = 0) => { const b = doc.getPage(i).getMediaBox(); return [b.x, b.y, b.width, b.height].map((n) => Math.round(n * 100) / 100); };

describe('layout maths', () => {
  it('crops a box and refuses to remove everything', () => {
    expect(cropBox({ x: 0, y: 0, width: 200, height: 300 }, { top: 10, right: 20, bottom: 30, left: 40 })).toEqual({ x: 40, y: 30, width: 140, height: 260 });
    expect(() => cropBox({ x: 0, y: 0, width: 200, height: 300 }, { top: 0, right: 150, bottom: 0, left: 60 })).toThrow(/whole page/);
  });
  it('fits and centres', () => {
    expect(fitInto(100, 200, 200, 200)).toEqual({ s: 1, dx: 50, dy: 0 });
    expect(fitInto(100, 200, 50, 50)).toEqual({ s: 0.25, dx: 12.5, dy: 0 });
    expect(fitInto(100, 200, 300, 300, false)).toEqual({ s: 1, dx: 100, dy: 50 });
  });
  it('tiles a page with staggered rows', () => {
    const c = tileCentres(200, 100, 100, 50);
    expect(c.length).toBe(5);
    expect(c[0]).toEqual({ x: 50, y: 25 });
    expect(c.find((p) => p.y === 75)!.x).toBe(0);
  });
  it('maps on-screen points onto rotated pages', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 300]);
    expect(pageView(page).toRaw(10, 20)).toEqual({ x: 10, y: 20 });
    page.setRotation(degrees(90));
    const v = pageView(page);
    expect([v.vw, v.vh]).toEqual([300, 200]);
    expect(v.toRaw(0, 0)).toEqual({ x: 200, y: 0 });
    expect(v.toRaw(300, 200)).toEqual({ x: 0, y: 300 });
    page.setRotation(degrees(270));
    expect(pageView(page).toRaw(0, 0)).toEqual({ x: 0, y: 300 });
    page.setRotation(degrees(180));
    expect(pageView(page).toRaw(10, 20)).toEqual({ x: 190, y: 280 });
  });
});

describe('layout modes', () => {
  it('crops in millimetres, following page rotation', async () => {
    const f = { file: [asFile(await makePdf(2))] };
    const out = await reload(filesOf(await run(tool, 'pdf-trim-margins', f, { top: 10, right: 0, bottom: 0, left: 0, pages: '1' }))[0]);
    expect(box(out, 0)).toEqual([0, 0, 210, Math.round((300 - 10 * MM) * 100) / 100]);
    expect(box(out, 1)).toEqual([0, 0, 220, 300]);
    const src = await PDFDocument.load(await makePdf(1));
    src.getPage(0).setRotation(degrees(90));
    const rot = await reload(filesOf(await run(tool, 'pdf-trim-margins', { file: [asFile(await src.save())] }, { top: 10, right: 0, bottom: 0, left: 0 }))[0]);
    // The top edge on screen is the left edge of a page rotated 90 degrees clockwise.
    expect(box(rot)).toEqual([Math.round(10 * MM * 100) / 100, 0, Math.round((210 - 10 * MM) * 100) / 100, 300]);
  });
  it('adds margins by growing the page or shrinking the content', async () => {
    const f = { file: [asFile(await makePdf(1))] };
    const m = 10 * MM;
    const grow = await reload(filesOf(await run(tool, 'pdf-margins', f, { top: 10, right: 10, bottom: 10, left: 10, how: 'grow' }))[0]);
    expect(box(grow)).toEqual([-m, -m, 210 + 2 * m, 300 + 2 * m].map((n) => Math.round(n * 100) / 100));
    const shrink = await reload(filesOf(await run(tool, 'pdf-margins', f, { top: 10, right: 10, bottom: 10, left: 10, how: 'shrink' }))[0]);
    expect(box(shrink)).toEqual([0, 0, 210, 300]);
    expect(allStreams(shrink)).toMatch(/ cm/);
  });
  it('resizes to a named paper size keeping orientation', async () => {
    const src = await PDFDocument.create();
    src.addPage([400, 200]); src.addPage([200, 400]);
    const out = await reload(filesOf(await run(tool, 'pdf-resize', { file: [asFile(await src.save())] }, { size: 'A4', orient: 'keep', scale: true }))[0]);
    expect(out.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())])).toEqual([[842, 595], [595, 842]]);
  });
  it('stamps page numbers, dates, Bates labels and headers', async () => {
    const f = { file: [asFile(await makePdf(3), 'report.pdf')] };
    const nums = allStreams(await reload(filesOf(await run(tool, 'pdf-page-numbers', f, { format: 'Page {page} of {pages}', from: 2, start: 1 }))[0]));
    expect(nums).toContain(hex('Page 1 of 2'));
    expect(nums).toContain(hex('Page 2 of 2'));
    expect(nums).not.toContain(hex('Page 3 of'));
    const dated = allStreams(await reload(filesOf(await run(tool, 'pdf-add-date', f, { date: '2026-03-09', format: 'long', prefix: 'Received: ' }))[0]));
    expect(dated).toContain(hex('Received: 9 March 2026'));
    const bates = await run(tool, 'pdf-bates', f, { prefix: 'ABC', start: 98, digits: 4 });
    const text = allStreams(await reload(filesOf(bates)[0]));
    expect(text).toContain(hex('ABC0098'));
    expect(text).toContain(hex('ABC0100'));
    const hf = allStreams(await reload(filesOf(await run(tool, 'pdf-header-footer', f, { hl: '{file}', fc: '{page}/{pages}', hr: '' }))[0]));
    expect(hf).toContain(hex('report'));
    expect(hf).toContain(hex('3/3'));
    await expect(run(tool, 'pdf-page-numbers', f, { format: 'custom', custom: '第{page}页' })).rejects.toThrow(/built-in PDF fonts cannot draw/);
  });
  it('watermarks with text or an image', async () => {
    const f = asFile(await makePdf(2));
    const text = await reload(filesOf(await run(tool, 'pdf-watermark', { file: [f] }, { text: 'DRAFT', tiled: true, pages: '2' }))[0]);
    const s = allStreams(text);
    expect(s.split(hex('DRAFT')).length - 1).toBeGreaterThan(1);
    const img = await reload(filesOf(await run(tool, 'pdf-watermark', { file: [f], image: [asFile(RED_PNG, 'logo.png', 'image/png')] }, { opacity: 50 }))[0]);
    expect(allStreams(img)).toMatch(/\/Image-\d+ Do/);
  });
  it('puts a watermark behind the page content when asked', async () => {
    const order = async (layer: string) => {
      const doc = await reload(filesOf(await run(tool, 'pdf-watermark', { file: [asFile(await makePdf(1))] }, { text: 'DRAFT', layer }))[0]);
      const contents = doc.getPage(0).node.Contents() as PDFArray;
      const texts = contents.asArray().map((ref) => { const s = doc.context.lookup(ref) as PDFRawStream; return Array.from(decodePDFRawStream(s).decode(), (c) => String.fromCharCode(c)).join(''); });
      return [texts.findIndex((t) => t.includes(hex('DRAFT'))), texts.findIndex((t) => t.includes(hex('Sheet 1')))];
    };
    const [markOver, bodyOver] = await order('over');
    expect(markOver).toBeGreaterThan(bodyOver);
    const [markBehind, bodyBehind] = await order('behind');
    expect(markBehind).toBe(0);
    expect(bodyBehind).toBeGreaterThan(0);
    // Drawing after a behind-pass goes on top again.
    const doc = await PDFDocument.load(await makePdf(1));
    const page = doc.getPage(0);
    drawBehind(page, () => page.drawRectangle({ x: 0, y: 0, width: 10, height: 10 }));
    page.drawRectangle({ x: 5, y: 5, width: 1, height: 1 });
    const n = (page.node.Contents() as PDFArray).size();
    expect(n).toBeGreaterThanOrEqual(4);
  });
  it('flattens annotations into page content without turning pages into images', async () => {
    const src = await PDFDocument.load(await makePdf(1));
    const page = src.getPage(0);
    const ap = src.context.register(src.context.stream('1 1 0 rg 0 0 50 10 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 50, 10] }));
    const mk = (extra: Record<string, unknown>) => src.context.register(src.context.obj({ Type: 'Annot', Rect: [20, 100, 120, 120], ...extra }));
    const annots = src.context.obj([
      mk({ Subtype: 'Highlight', AP: { N: ap } }),
      mk({ Subtype: 'Popup' }),
      mk({ Subtype: 'Text', Contents: PDFString.of('no drawing') }),
      mk({ Subtype: 'Link' }),
      mk({ Subtype: 'Square', F: 2, AP: { N: ap } }),
    ]);
    page.node.set(PDFName.of('Annots'), annots);
    const bytes = await src.save();
    const check = await PDFDocument.load(bytes);
    expect(flattenAnnotations(check)).toEqual({ flattened: 1, removed: 2, kept: 1 });
    const out: any = await run(tool, 'pdf-flatten', { file: [asFile(bytes)] }, { how: 'annots' });
    const doc = await reload(filesOf(out)[0]);
    const left = doc.getPage(0).node.Annots()!;
    expect(left.size()).toBe(2); // the note without a drawing, and the link
    const s = allStreams(doc);
    // The 50 x 10 appearance is scaled to its 100 x 20 rectangle and moved to (20, 100).
    expect(s).toMatch(/2 0 0 2 20 100 cm\s+\/FlatAnnot-?\d* Do/);
    expect(s).toContain(hex('Sheet 1'));
    expect(out.parts[1].output.rows.map((r: any) => r.value)).toEqual(['0', '1', '2', '1']);
    await expect(run(tool, 'pdf-flatten', { file: [asFile(await makePdf(1))] }, { how: 'all' })).rejects.toThrow(/no form fields or annotations/);
  });
  it('flattens form fields', async () => {
    const src = await PDFDocument.create();
    const page = src.addPage([300, 200]);
    const field = src.getForm().createTextField('name');
    field.setText('Grace Hopper');
    field.addToPage(page, { x: 20, y: 100, width: 200, height: 24 });
    const out = await reload(filesOf(await run(tool, 'pdf-flatten', { file: [asFile(await src.save())] }, { how: 'forms' }))[0]);
    expect(out.getForm().getFields().length).toBe(0);
    await expect(run(tool, 'pdf-flatten', { file: [asFile(await makePdf(1))] }, { how: 'forms' })).rejects.toThrow(/no form fields/);
  });
});
