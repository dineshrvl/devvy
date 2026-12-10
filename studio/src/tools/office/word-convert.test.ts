import { describe, expect, it } from 'vitest';
import tool from './word-convert';
import { asFile, filesOf, part, run, RED_PNG } from './_testkit';
import { docXml, mammothHtml, mammothText, p, paragraphs, rawDocx, unzip, W, withPicture } from './_wordTestkit';
import { imageSize, textToHtml } from './_wordBuild';
import { blocksToHtml, bodySizeOf, columnBands, layoutLines, repeatedEdges, toLines, type Item } from './_wordFromPdf';

const docx = (b: Uint8Array, name = 'report.docx') => asFile(b, name);
const PNG_URL = `data:image/png;base64,${btoa(String.fromCharCode(...RED_PNG))}`;

describe('to Word', () => {
  it('Markdown keeps headings, nested lists, tables, links, code and pictures as Word structures', async () => {
    const md = `---\ntitle: Plan\n---\n# Project plan\n\nA **bold** and *italic* [link](https://example.com/a) with \`code\`.\n\n- one\n  - nested\n- two\n\n1. first\n2. second\n\n| Phase | Weeks |\n|---|---|\n| Design | 2 |\n\n\`\`\`js\nconst a = 1;\n  indented();\n\`\`\`\n\n> quoted\n\n![logo](${PNG_URL})\n\n![missing](images/nope.png)\n`;
    const out = await run(tool, 'markdown-to-docx', {}, {}, { src: md });
    const f = filesOf(out)[0];
    expect(f.filename).toBe('document.docx');
    const doc = await docXml(f.blob);
    const styleOf = (el: Element) => el.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val');
    const ps = Array.from(doc.getElementsByTagNameNS(W, 'p'));
    const text = (el: Element) => Array.from(el.getElementsByTagNameNS(W, 't')).map((t) => t.textContent).join('');
    expect(styleOf(ps.find((x) => text(x) === 'Project plan')!)).toBe('Heading1');
    // lists are real numbered paragraphs with levels
    const lvl = (s: string) => { const el = ps.find((x) => text(x) === s)!; return [el.getElementsByTagNameNS(W, 'ilvl')[0]?.getAttributeNS(W, 'val'), !!el.getElementsByTagNameNS(W, 'numId')[0]]; };
    expect(lvl('one')).toEqual(['0', true]);
    expect(lvl('nested')).toEqual(['1', true]);
    expect(lvl('first')).toEqual(['0', true]);
    const numId = (s: string) => ps.find((x) => text(x) === s)!.getElementsByTagNameNS(W, 'numId')[0].getAttributeNS(W, 'val');
    expect(numId('one')).not.toBe(numId('first'));
    // table
    const tbl = doc.getElementsByTagNameNS(W, 'tbl')[0];
    expect(Array.from(tbl.getElementsByTagNameNS(W, 'tc')).map(text)).toEqual(['Phase', 'Weeks', 'Design', '2']);
    // link relationship and code block
    const z = await unzip(f.blob);
    expect(await z.file('word/_rels/document.xml.rels')!.async('string')).toContain('https://example.com/a');
    const code = ps.find((x) => styleOf(x) === 'CodeBlock')!;
    expect(text(code)).toBe('const a = 1;  indented();');
    expect(code.getElementsByTagNameNS(W, 'br')).toHaveLength(1);
    // one picture embedded, one reported as left out
    expect(Object.keys(z.files).filter((n) => n.startsWith('word/media/'))).toHaveLength(1);
    const kv = part(out, 'kv');
    expect(kv.rows.find((r) => r.label === 'Pictures')!.value).toBe('1');
    expect(kv.rows.find((r) => r.label === 'Pictures left out')!.value).toContain('missing');
    expect(await z.file('docProps/core.xml')!.async('string')).toContain('Plan');
    // an independent reader agrees
    const html = await mammothHtml(f.blob);
    expect(html).toContain('<h1>Project plan</h1>');
    expect(html).toMatch(/<ul><li>one<ul><li>nested<\/li><\/ul><\/li><li>two<\/li><\/ul>/);
    expect(html).toContain('<a href="https://example.com/a">link</a>');
    expect(html).toContain('<strong>bold</strong>');
  });

  it('HTML keeps merged cells, alignment, page breaks and page setup', async () => {
    const html = `<html><head><title>My notes</title></head><body><h2 style="text-align:center">Title</h2><table><tr><th colspan="2">Both</th></tr><tr><td rowspan="2">Tall</td><td>a</td></tr><tr><td>b</td></tr></table><p style="page-break-before:always">Next page</p><p>H<sub>2</sub>O and <span style="font-weight:bold;color:#ff0000">red</span></p></body></html>`;
    const out = await run(tool, 'html-to-docx', {}, { page: 'Letter', landscape: true, margin: 10, font: 'Arial', size: 12 }, { src: html });
    const f = filesOf(out)[0];
    expect(f.filename).toBe('My notes.docx');
    const doc = await docXml(f.blob);
    const sz = doc.getElementsByTagNameNS(W, 'pgSz')[0];
    expect([sz.getAttributeNS(W, 'w'), sz.getAttributeNS(W, 'h'), sz.getAttributeNS(W, 'orient')]).toEqual(['15840', '12240', 'landscape']);
    expect(doc.getElementsByTagNameNS(W, 'pgMar')[0].getAttributeNS(W, 'left')).toBe('567');
    expect(doc.getElementsByTagNameNS(W, 'gridSpan')[0].getAttributeNS(W, 'val')).toBe('2');
    expect(doc.getElementsByTagNameNS(W, 'vMerge').length).toBe(2);
    expect(Array.from(doc.getElementsByTagNameNS(W, 'br')).some((b) => b.getAttributeNS(W, 'type') === 'page')).toBe(true);
    expect(doc.getElementsByTagNameNS(W, 'jc')[0].getAttributeNS(W, 'val')).toBe('center');
    const xml = await (await unzip(f.blob)).file('word/document.xml')!.async('string');
    expect(xml).toContain('w:vertAlign w:val="subscript"');
    expect(xml).toContain('w:color w:val="FF0000"');
    expect(await (await unzip(f.blob)).file('word/styles.xml')!.async('string')).toContain('Arial');
    expect(await mammothText(f.blob)).toContain('Next page');
  });

  it('plain text: paragraphs, detected lists and links, exact spacing', async () => {
    expect(textToHtml('a\nb\n\nc')).toBe('<p>a<br>b</p><p>c</p>');
    expect(textToHtml('a\nb', { paragraphs: 'line' })).toBe('<p>a</p><p>b</p>');
    expect(textToHtml('- x\n  - y\n- z\n\n1. one\n2. two', { detect: true })).toBe('<ul><li>x<ul><li>y</li></ul></li><li>z</li></ul><ol><li>one</li><li>two</li></ol>');
    expect(textToHtml('see https://a.example/x.', { detect: true })).toBe('<p>see <a href="https://a.example/x">https://a.example/x</a>.</p>');
    expect(textToHtml('a  <b', { mono: true })).toBe('<pre>a  &lt;b</pre>');
    const out = await run(tool, 'text-to-docx', { file: [asFile('Title\n\n- one\n- two\n', 'notes.txt')] });
    const f = filesOf(out)[0];
    expect(f.filename).toBe('notes.docx');
    expect((await paragraphs(f.blob)).filter(Boolean)).toEqual(['Title', 'one', 'two']);
  });

  it('reads image sizes from headers', () => {
    expect(imageSize(RED_PNG)).toEqual({ type: 'png', width: 1, height: 1 });
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 20, 0, 30, 3, 0, 0, 0]);
    expect(imageSize(jpg)).toEqual({ type: 'jpg', width: 30, height: 20 });
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('from Word', () => {
  const body = p('Annual report', 'Heading1') + p('First <b> paragraph'.replace('<', '&lt;').replace('>', '&gt;')) +
    `<w:p><w:r><w:t xml:space="preserve">Kept </w:t></w:r><w:del w:id="1" w:author="A"><w:r><w:delText>gone</w:delText></w:r></w:del><w:ins w:id="2" w:author="A"><w:r><w:t>added</w:t></w:r></w:ins></w:p>` +
    `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Name</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Qty</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>Bolt</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>4</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`;

  it('plain text: paragraphs as lines, tables as tab rows, deleted text left out, counts', async () => {
    const out = await run(tool, 'docx-to-text', { file: [docx(await rawDocx(body))] });
    const code = part(out, 'code');
    expect(code.value).toBe('Annual report\nFirst <b> paragraph\nKept added\nName\tQty\nBolt\t4');
    expect(code.filename).toBe('report.txt');
    expect(part(out, 'kv').rows[0]).toEqual({ label: 'Words', value: '11' });
  });

  it('Markdown with a pipe table and pictures saved as files', async () => {
    const out = await run(tool, 'docx-to-markdown', { file: [docx(await withPicture(body))] });
    const md = part(out, 'code').value;
    expect(md).toContain('# Annual report');
    expect(md).toContain('| Name | Qty |\n| --- | --- |\n| Bolt | 4 |');
    expect(md).toContain('](images/image1.png)');
    const files = filesOf(out);
    expect(files.map((f) => f.filename)).toEqual(['report-markdown.zip', 'image1.png']);
    const z = await unzip(files[0].blob);
    expect(Object.keys(z.files).filter((n) => !z.files[n].dir).sort()).toEqual(['images/image1.png', 'report.md']);
    const embedded = await run(tool, 'docx-to-markdown', { file: [docx(await withPicture(body))] }, { images: 'embed' });
    expect(part(embedded, 'code').value).toContain('](data:image/png;base64,');
    const none = await run(tool, 'docx-to-markdown', { file: [docx(await withPicture(body))] }, { images: 'drop' });
    expect(part(none, 'code').value).not.toContain('![');
  });

  it('clean HTML as a page or a fragment', async () => {
    const out = await run(tool, 'docx-to-html', { file: [docx(await rawDocx(body))] });
    const html = part(out, 'html');
    expect(html.source).toContain('<!doctype html>');
    expect(html.source).toContain('<h1>Annual report</h1>');
    expect(html.source).toContain('<table>');
    const frag = part(await run(tool, 'docx-to-html', { file: [docx(await rawDocx(body))] }, { page: false }), 'html');
    expect(frag.source!.startsWith('<h1>')).toBe(true);
  });

  it('PDF without a backend or a canvas still gives a real PDF with the text', async () => {
    // Word to PDF is the full PDF-category conversion; on this device it re-flows the text when asked (jsdom cannot lay out pages).
    const out = await run(tool, 'word-to-pdf-office', { file: [docx(await rawDocx(body))] }, { engine: 'device', render: 'text' });
    const f = filesOf(out)[0];
    expect(f.filename).toBe('report.pdf');
    const head = new TextDecoder().decode((new Uint8Array(await f.blob.arrayBuffer())).subarray(0, 5));
    expect(head).toBe('%PDF-');
    expect(part(out, 'kv').rows[0].value).toMatch(/Re-flowed on this device|page images/);
  });

  it('says what is wrong with a file that is not a Word document', async () => {
    await expect(run(tool, 'docx-to-text', { file: [asFile('hello', 'a.docx')] })).rejects.toThrow(/could not be read/);
    const cfb = new Uint8Array(16); cfb.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    await expect(run(tool, 'docx-to-text', { file: [asFile(cfb, 'a.docx')] })).rejects.toThrow(/password protected or in the older binary format/);
  });
});

describe('PDF layout to document structure', () => {
  const it2 = (str: string, x: number, y: number, h = 10, o: Partial<Item> = {}): Item => ({ str, x, y, width: str.length * h * 0.5, height: h, ...o });
  it('joins wrapped lines, finds headings, lists and tables', () => {
    const long = 'x'.repeat(90);
    const items: Item[] = [
      it2('Annual Report', 50, 40, 20),
      it2(long, 50, 80), it2('wrapped end.', 50, 92),
      it2('Short bold line', 50, 120, 10, { bold: true }),
      it2('• first item', 60, 140), it2('2. second', 60, 154),
      it2('Name', 50, 190), it2('Qty', 200, 190), it2('Price', 320, 190),
      it2('Bolt', 50, 204), it2('4', 212, 204), it2('1.50', 325, 204),
      it2('Nut', 50, 218), it2('12', 206, 218), it2('0.20', 325, 218),
      it2('After the table.', 50, 250),
    ];
    const lines = toLines(items);
    expect(lines).toHaveLength(10);
    expect(columnBands(lines.slice(6, 9))).toHaveLength(3);
    const blocks = layoutLines(lines, 595, { bodySize: bodySizeOf([items]) });
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'para', 'heading', 'list', 'list', 'table', 'para']);
    expect(blocks[0]).toMatchObject({ kind: 'heading', level: 1 });
    expect((blocks[1] as any).spans.map((s: any) => s.text).join('')).toBe(`${long} wrapped end.`);
    expect(blocks[2]).toMatchObject({ kind: 'heading', level: 4 });
    expect(blocks[3]).toMatchObject({ kind: 'list', ordered: false });
    expect((blocks[3] as any).spans[0].text).toBe('first item');
    expect(blocks[4]).toMatchObject({ kind: 'list', ordered: true });
    expect((blocks[5] as any).rows).toEqual([['Name', 'Qty', 'Price'], ['Bolt', '4', '1.50'], ['Nut', '12', '0.20']]);
    const html = blocksToHtml(blocks);
    expect(html).toContain('<h1>Annual Report</h1>');
    expect(html).toContain('<ul><li>first item</li></ul>');
    expect(html).toContain('<ol><li>second</li></ol>');
    expect(html).toContain('<tr><td>Bolt</td><td>4</td><td>1.50</td></tr>');
    // with table detection off the rows stay text
    expect(layoutLines(toLines(items), 595, { bodySize: 10, tables: false }).some((b) => b.kind === 'table')).toBe(false);
  });
  it('puts a hyphenated word back together and spots running headers', () => {
    const full = 'y'.repeat(88);
    const blocks = layoutLines(toLines([it2(`${full} inter-`, 50, 80), it2('national rules apply here', 50, 92)]), 595, { bodySize: 10 });
    expect((blocks[0] as any).spans[0].text).toBe(`${full} international rules apply here`);
    const pages = [1, 2, 3].map((n) => ({ height: 800, lines: toLines([it2('ACME confidential', 50, 20), it2(`body ${n}`, 50, 300), it2(`Page ${n}`, 280, 770)]) }));
    const drop = repeatedEdges(pages);
    expect(drop.size).toBe(6);
    expect(repeatedEdges(pages.slice(0, 2)).size).toBe(0);
  });
});
