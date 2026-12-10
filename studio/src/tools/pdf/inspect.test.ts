import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import tool from './inspect';
import { diffText, normaliseText, visualReport } from './_inspectRun';
import { COMPRESS_PRESETS, drawnSize, mul, pixelDiff, walkImageOps } from './_pages';
import * as I from './_inspect';
import * as M from './_images';
import { asFile, filesOf, makePdf, run, RED_PNG } from './_testkit';

const part = (o: any, title: string) => o.parts.find((p: any) => p.title.startsWith(title)).output;

describe('pdf internals', () => {
  it('reads the version from header and catalog', async () => {
    const bytes = await makePdf(1);
    const doc = await PDFDocument.load(bytes);
    const v = I.pdfVersion(bytes, doc);
    expect(v.header).toBe('1.7');
    expect(v.reader).toMatch(/Acrobat 8/);
    expect(v.xrefStream).toBe(true);
    const classic = await (await PDFDocument.load(bytes)).save({ useObjectStreams: false });
    expect(I.pdfVersion(classic).xrefStream).toBe(false);
    expect(() => I.pdfVersion(new TextEncoder().encode('hello'))).toThrow(/not a PDF/);
  });
  it('lists fonts, attachments, bookmarks and annotations', async () => {
    const doc = await PDFDocument.load(await makePdf(2));
    expect(I.listFonts(doc)).toEqual([{ name: 'Helvetica', type: 'Type1', encoding: 'WinAnsiEncoding', embedded: false, subset: false, uses: 1 }]);
    await doc.attach(Uint8Array.from('a,b\n1,2', (c) => c.charCodeAt(0)), 'data.csv', { mimeType: 'text/csv', description: 'Numbers' });
    const pages = doc.getPages();
    const item = doc.context.obj({ Title: PDFString.of('Chapter One'), Dest: [pages[1].ref, PDFName.of('Fit')] });
    const itemRef = doc.context.register(item);
    doc.catalog.set(PDFName.of('Outlines'), doc.context.register(doc.context.obj({ Type: 'Outlines', First: itemRef, Last: itemRef, Count: 1 })));
    pages[0].node.set(PDFName.of('Annots'), doc.context.obj([doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10] })]));
    const again = await PDFDocument.load(await doc.save());
    const att = I.listAttachments(again);
    expect(att.map((a) => [a.name, a.description, new TextDecoder().decode(a.bytes!)])).toEqual([['data.csv', 'Numbers', 'a,b\n1,2']]);
    expect(I.listOutline(again)).toEqual([{ title: 'Chapter One', page: 2, depth: 0 }]);
    expect(I.outlineText(I.listOutline(again))).toBe('- Chapter One  (page 2)');
    expect([...I.annotationCounts(again)]).toEqual([['Link', 1]]);
    const tree = I.dumpTree(again, again.catalog, 3);
    expect(tree).toMatch(/^<< dict \/Catalog >>/);
    expect(tree).toContain('/Pages: << dict /Pages >>');
    expect(tree).toContain('"Chapter One"');
  });
  it('accounts for every byte in the size breakdown', async () => {
    const src = await PDFDocument.load(await makePdf(2));
    src.getPage(0).drawImage(await src.embedPng(RED_PNG), { x: 0, y: 0, width: 10, height: 10 });
    const bytes = await src.save();
    const s = I.sizeBreakdown(await PDFDocument.load(bytes), bytes.length);
    expect(s.rows.reduce((n, r) => n + r.bytes, 0)).toBe(bytes.length);
    expect(s.rows.map((r) => r.category)).toEqual(expect.arrayContaining(['Images', 'Page content', 'Structure and other objects']));
    expect(s.pages[0].imageCount).toBe(1);
    expect(s.pages[1].imageCount).toBe(0);
    expect(s.pages[0].content).toBeGreaterThan(0);
  });
  it('finds colour operators without being fooled by strings', () => {
    const r = I.scanContentColors('q 1 0 0 rg (text with k and RG inside \\) g) Tj /Cs1 cs 0.5 g\n0 0 0 1 K % rg comment\n<6B> Tj BI /W 1 ID rg k EI Q');
    expect([...r.device].sort()).toEqual(['DeviceCMYK', 'DeviceGray', 'DeviceRGB']);
    expect([...r.named]).toEqual(['Cs1']);
    expect([...I.scanContentColors('(only g text) Tj').device]).toEqual([]);
    expect(I.colorVerdict(['DeviceRGB', 'DeviceCMYK'])).toBe('Mixed RGB and CMYK');
    expect(I.colorVerdict(['DeviceGray'])).toBe('Grayscale only');
    expect(I.colorVerdict(['ICCBased (CMYK)', 'Separation (Gold)'])).toBe('CMYK with spot colours');
  });
  it('decodes embedded images', async () => {
    const src = await PDFDocument.create();
    src.addPage([50, 50]).drawImage(await src.embedPng(RED_PNG), { x: 0, y: 0, width: 10, height: 10 });
    const doc = await PDFDocument.load(await src.save());
    const imgs = M.listImages(doc);
    expect(imgs.length).toBe(1);
    expect([imgs[0].width, imgs[0].height, imgs[0].colorSpace.name]).toEqual([1, 1, 'DeviceRGB']);
    expect(Array.from(M.decodeImage(imgs[0], doc)!.data)).toEqual([255, 0, 0, 255]);
    expect(I.imageColorSpaces(doc)[0].space).toBe('DeviceRGB');
    expect(I.pageColorSpaces(doc)).toEqual([[]]);
  });
  it('undoes PNG predictors and unpacks sample layouts', () => {
    // Two rows of two gray pixels: row 1 uses Sub, row 2 uses Up.
    expect(Array.from(M.unpredict(Uint8Array.of(1, 10, 5, 2, 1, 1), 15, 1, 8, 2)!)).toEqual([10, 15, 11, 16]);
    expect(Array.from(M.unpredict(Uint8Array.of(10, 5, 3, 1, 1, 1), 2, 3, 8, 2)!)).toEqual([10, 5, 3, 11, 6, 4]);
    const gray = { name: 'DeviceGray', kind: 'gray' as const, comps: 1 };
    expect(Array.from(M.samplesToRgba(Uint8Array.of(0b10100000), 4, 1, 1, gray)!)).toEqual([255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255]);
    const cmyk = { name: 'DeviceCMYK', kind: 'cmyk' as const, comps: 4 };
    expect(Array.from(M.samplesToRgba(Uint8Array.of(0, 255, 255, 0), 1, 1, 8, cmyk)!)).toEqual([255, 0, 0, 255]);
    const indexed = { name: 'Indexed', kind: 'indexed' as const, comps: 1, base: { name: 'DeviceRGB', kind: 'rgb' as const, comps: 3 }, palette: Uint8Array.of(0, 0, 0, 0, 0, 255) };
    expect(Array.from(M.samplesToRgba(Uint8Array.of(1, 0), 2, 1, 8, indexed)!)).toEqual([0, 0, 255, 255, 0, 0, 0, 255]);
    expect(M.samplesToRgba(Uint8Array.of(1), 2, 1, 8, gray)).toBeNull();
  });
});

describe('inspect modes', () => {
  it('shows properties and writes edits', async () => {
    const f = { file: [asFile(await makePdf(2, { title: 'Quarterly' }), 'q.pdf')] };
    const out: any = await run(tool, 'pdf-inspector', f);
    const info = out.kind === 'multi' ? out.parts[0].output : out;
    const get = (l: string) => info.rows.find((r: any) => r.label === l).value;
    expect([get('Pages'), get('Title'), get('Author'), get('Password protected')]).toEqual(['2', 'Quarterly', 'Ada', 'No']);
    expect(get('First page size')).toMatch(/^74\.1 × 105\.8 mm/);
    const edited: any = await run(tool, 'pdf-inspector', f, { title: 'Annual' });
    const doc = await PDFDocument.load(new Uint8Array(await filesOf(edited)[0].blob.arrayBuffer()), { updateMetadata: false });
    expect([doc.getTitle(), doc.getAuthor()]).toEqual(['Annual', 'Ada']);
  });
  it('counts pages across files', async () => {
    const one: any = await run(tool, 'pdf-page-counter', { file: [asFile(await makePdf(4))] });
    expect(one.rows[0].value).toBe('4');
    const many: any = await run(tool, 'pdf-page-counter', { file: [asFile(await makePdf(4), 'a.pdf'), asFile(await makePdf(3), 'b.pdf')] });
    expect(part(many, 'Total').rows[0].value).toBe('7');
    expect(part(many, 'Per file').rows.map((r: any) => r[1])).toEqual([4, 3]);
  });
  it('tabulates page sizes, fonts, version, structure and size', async () => {
    const f = { file: [asFile(await makePdf(2))] };
    const dims: any = await run(tool, 'pdf-page-dimensions', f);
    expect(dims.rows[0].slice(0, 3)).toEqual([1, 210, 300]);
    expect(dims.rows[0].slice(7)).toEqual(['Custom', 'Portrait', '0°']);
    expect(part(await run(tool, 'pdf-fonts', f), 'Fonts').rows).toEqual([['Helvetica', 'Type1', 'WinAnsiEncoding', 'No', 'No', 1]]);
    expect(((await run(tool, 'pdf-version', f)) as any).rows[0].value).toBe('1.7');
    const st: any = await run(tool, 'pdf-structure', f);
    expect(part(st, 'Object tree').value).toContain('/Type: /Catalog');
    expect(part(st, 'Bookmarks').value).toMatch(/no bookmarks/);
    expect(part(st, 'Objects').rows.length).toBeGreaterThan(4);
    const size: any = await run(tool, 'pdf-size-analyzer', f);
    expect(part(size, 'By kind').rows.map((r: any) => r[0])).toContain('Page content');
    const cs: any = await run(tool, 'pdf-color-space', f);
    expect(part(cs, 'Summary').rows[0].value).toBe('RGB');
    expect(part(cs, 'Page content').rows[0]).toEqual([1, 'DeviceRGB']);
    expect(((await run(tool, 'pdf-attachments', f)) as any).rows[0].value).toBe('0');
  });
  it('formats a text diff', () => {
    const d = diffText([{ value: 'a\nb\nc\nd\ne\nf\ng\n' }, { value: 'old\n', removed: true }, { value: 'new\nnewer\n', added: true }, { value: 'z\n' }], 1);
    expect(d.added).toBe(2); expect(d.removed).toBe(1);
    expect(d.text.split('\n')).toEqual(['  ... 6 unchanged lines ...', '  g', '- old', '+ new', '+ newer', '  z']);
    expect(normaliseText('  a   b \n\n c ')).toBe('a b\nc');
  });
});

describe('visual comparison and image placement', () => {
  it('marks pixels that differ beyond the tolerance', () => {
    const a = Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 255, 100, 100, 100, 255, 10, 10, 10, 255]);
    const b = Uint8ClampedArray.from([255, 255, 255, 255, 255, 0, 0, 255, 110, 100, 100, 255, 10, 10, 10, 255]);
    const d = pixelDiff(a, b, 24);
    expect([d.changed, d.total]).toEqual([1, 4]);
    expect([...d.overlay.slice(4, 8)]).toEqual([230, 0, 126, 255]);
    expect([...d.overlay.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    // Unchanged dark pixels are kept as a faded gray so the page stays readable under the marks.
    expect(d.overlay[12]).toBeGreaterThan(150);
    expect(pixelDiff(a, b, 0).changed).toBe(2);
    expect(pixelDiff(a, a, 0).changed).toBe(0);
  });
  it('writes a side by side report', () => {
    const html = visualReport('a<1>.pdf', 'b.pdf', [
      { page: 1, status: 'Same', percent: 0, a: 'data:a', b: 'data:b' },
      { page: 2, status: 'Different', percent: 1.234, a: 'data:a2', b: 'data:b2', diff: 'data:d2' },
      { page: 3, status: 'Only in changed', percent: 0, b: 'data:b3' },
    ]);
    expect(html).toContain('2 of 3 pages look different');
    expect(html).toContain('a&lt;1&gt;.pdf');
    expect(html).toContain('<section class="same" id="page-1">');
    expect(html).toContain('1.23% of the page differs');
    expect(html).toContain('<img src="data:d2" alt="Differences"');
    expect(html.match(/No page/g)!.length).toBe(3);
    expect(visualReport('a', 'b', [{ page: 1, status: 'Same', percent: 0 }])).toContain('The pages look identical');
  });
  it('follows the drawing state to find where images are drawn', () => {
    const OPS = { save: 10, restore: 11, transform: 12, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, paintImageXObject: 85, paintInlineImageXObject: 86, paintImageXObjectRepeat: 88 };
    expect(mul([2, 0, 0, 2, 10, 20], [1, 0, 0, 1, 5, 5])).toEqual([2, 0, 0, 2, 20, 30]);
    const fn = [10, 12, 85, 11, 85, 74, 12, 85, 75, 85];
    const args = [null, [144, 0, 0, 72, 36, 36], ['img_1', 600, 300], null, ['img_2', 10, 10], [[2, 0, 0, 2, 0, 0], null], [50, 0, 0, 50, 0, 0], ['img_3', 100, 100], null, ['img_4', 1, 1]];
    const found = walkImageOps(fn, args, OPS);
    expect(found.map((f) => f.id)).toEqual(['img_1', 'img_2', 'img_3', 'img_4']);
    expect(found[0].matrix).toEqual([144, 0, 0, 72, 36, 36]);
    expect(drawnSize(found[0].matrix)).toEqual({ w: 144, h: 72 });
    // The state is restored after Q, and a form's matrix applies only inside the form.
    expect(found[1].matrix).toEqual([1, 0, 0, 1, 0, 0]);
    expect(found[2].matrix).toEqual([100, 0, 0, 100, 0, 0]);
    expect(found[3].matrix).toEqual([1, 0, 0, 1, 0, 0]);
    expect(drawnSize([0, 72, -144, 0, 0, 0])).toEqual({ w: 72, h: 144 });
    expect(Object.keys(COMPRESS_PRESETS)).toEqual(['screen', 'ebook', 'print']);
  });
});
