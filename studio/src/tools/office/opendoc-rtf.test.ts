import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { htmlToOdt, ODT_MIME, readOdt } from './_odf';
import { decompressRtf, htmlToRtf, RTF_DICT, rtfToHtml } from './_rtf';
import { htmlToMarkdown, htmlToText } from './_docText';
import { RED_PNG } from './_testkit';

const PNG_URL = `data:image/png;base64,${btoa(String.fromCharCode(...RED_PNG))}`;
const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';

/** A small .odt as LibreOffice writes it: automatic styles for bold and italic spans, a numbered list, a table, a picture and a footnote. */
async function fixtureOdt(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('mimetype', ODT_MIME, { compression: 'STORE' });
  zip.file('content.xml', `<?xml version="1.0"?><office:document-content ${NS}><office:automatic-styles>
<style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="T2" style:family="text"><style:text-properties fo:font-style="italic" style:text-underline-style="solid"/></style:style>
<style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:text-align="center"/></style:style>
<text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1"/></text:list-style>
</office:automatic-styles><office:body><office:text>
<text:h text:outline-level="1">Quarterly <text:span text:style-name="T1">report</text:span></text:h>
<text:p text:style-name="P1">Sales <text:span text:style-name="T2">rose</text:span><text:s text:c="2"/>in <text:a xlink:href="https://example.com/q3">every</text:a> region.<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>Unaudited.</text:p></text:note-body></text:note></text:p>
<text:list text:style-name="L1"><text:list-item><text:p>First</text:p><text:list><text:list-item><text:p>Nested</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>Second</text:p></text:list-item></text:list>
<table:table><table:table-column table:number-columns-repeated="2"/><table:table-header-rows><table:table-row><table:table-cell><text:p>Region</text:p></table:table-cell><table:table-cell><text:p>Units</text:p></table:table-cell></table:table-row></table:table-header-rows>
<table:table-row><table:table-cell table:number-columns-spanned="2"><text:p>All &amp; more</text:p></table:table-cell><table:covered-table-cell/></table:table-row></table:table>
<text:p><draw:frame draw:name="Logo" svg:width="1cm" svg:height="1cm"><draw:image xlink:href="Pictures/logo.png"/></draw:frame></text:p>
</office:text></office:body></office:document-content>`);
  zip.file('Pictures/logo.png', RED_PNG);
  zip.file('meta.xml', `<?xml version="1.0"?><office:document-meta ${NS} xmlns:dc="http://purl.org/dc/elements/1.1/"><office:meta><dc:title>Q3</dc:title></office:meta></office:document-meta>`);
  return zip.generateAsync({ type: 'uint8array' });
}

describe('OpenDocument text', () => {
  it('reads headings, spans, links, spaces, footnotes, nested numbered lists, header rows, merged cells and pictures', async () => {
    const r = await readOdt(await fixtureOdt());
    expect(r.title).toBe('Q3');
    expect(r.html).toContain('<h1>Quarterly <strong>report</strong></h1>');
    expect(r.html).toContain('<p style="text-align:center">Sales <u><em>rose</em></u>');
    expect(r.html).toContain('<a href="https://example.com/q3">every</a>');
    expect(r.html).toMatch(/<ol><li>First<ol><li>Nested<\/li><\/ol><\/li><li>Second<\/li><\/ol>/);
    expect(r.html).toContain('<th>Region</th>');
    expect(r.html).toContain('<td colspan="2">All &amp; more</td>');
    expect(r.html).toContain('<sup>[1]</sup>');
    expect(r.html).toContain('<li>Unaudited.</li>');
    expect(r.html).toMatch(/<img src="data:image\/png;base64,[^"]+" alt="Logo" width="38" height="38">/);
    expect([r.tables, r.images, r.notes]).toEqual([1, 1, 1]);
  });

  it('refuses spreadsheets and presentations with the screen to use', async () => {
    const zip = new JSZip();
    zip.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet');
    await expect(readOdt(await zip.generateAsync({ type: 'uint8array' }))).rejects.toThrow(/Excel Convert/);
    await expect(readOdt(new TextEncoder().encode('hello'))).rejects.toThrow(/not a zip/);
  });

  it('writes an .odt that reads back with the same structure', async () => {
    const html = `<h2>Plan</h2><p>A <strong>bold</strong> and <em>italic</em> <a href="https://example.com">link</a>, x<sup>2</sup>.</p>
<ul><li>one<ul><li>nested</li></ul></li><li>two</li></ul><ol><li>first</li></ol>
<table><tr><th>A</th><th>B</th></tr><tr><td colspan="2">wide</td></tr></table><pre>code  line</pre><p><img src="${PNG_URL}" alt="dot" width="10" height="10"></p>`;
    const out = await htmlToOdt(html, { title: 'Plan' });
    const zip = await JSZip.loadAsync(await out.blob.arrayBuffer());
    // The mimetype comes first and uncompressed, as the OpenDocument format requires.
    expect(Object.keys(zip.files)[0]).toBe('mimetype');
    expect(await zip.file('mimetype')!.async('string')).toBe(ODT_MIME);
    expect(await zip.file('META-INF/manifest.xml')!.async('string')).toContain('Pictures/image1.png');
    const back = await readOdt(new Uint8Array(await out.blob.arrayBuffer()));
    expect(back.title).toBe('Plan');
    expect(back.html).toContain('<h2>Plan</h2>');
    expect(back.html).toContain('<strong>bold</strong>');
    expect(back.html).toContain('<em>italic</em>');
    expect(back.html).toContain('<a href="https://example.com">link</a>');
    expect(back.html).toContain('<sup>2</sup>');
    expect(back.html).toMatch(/<ul><li>one<ul><li>nested<\/li><\/ul><\/li><li>two<\/li><\/ul>\n<ol><li>first<\/li><\/ol>/);
    expect(back.html).toContain('<th>A</th>');
    expect(back.html).toContain('<td colspan="2">wide</td>');
    expect(back.html).toContain('<code>code  line</code>');
    expect(back.images).toBe(1);
    expect(out.tables).toBe(1);
  });

  it('gives Markdown and text through the shared helpers', async () => {
    const r = await readOdt(await fixtureOdt());
    const md = await htmlToMarkdown(r.html);
    expect(md).toContain('# Quarterly **report**');
    expect(md).toContain('[every](https://example.com/q3)');
    expect(md).toContain('| Region | Units |');
    const text = htmlToText(r.html);
    expect(text).toContain('Quarterly report');
    expect(text).toContain('- First');
    expect(text).toContain('Region\tUnits');
  });
});

describe('RTF', () => {
  it('reads formatting, code pages, Unicode, links, headings, lists and tables', () => {
    const rtf = '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Arial;}{\\f1\\fmodern Courier New;}}{\\colortbl;\\red255\\green0\\blue0;}{\\stylesheet{\\s0 Normal;}{\\s1 heading 1;}}{\\info{\\title Notes}}\n' +
      '\\pard\\s1 Title\\par\n' +
      '\\pard\\qc Caf\\\'e9 {\\b bold} {\\i italic} {\\ul under} {\\strike gone} x{\\super 2} {\\cf1 red} \\u8364? {\\f1 code}\\par\n' +
      '\\pard {\\field{\\*\\fldinst{HYPERLINK "https://example.com"}}{\\fldrslt{link}}} and \\{braces\\}\\line next\\par\n' +
      '{\\listtext\\u8226?\\tab}\\pard\\ls1 alpha\\par\n' +
      '{\\listtext 1.\\tab}\\pard\\ls2 one\\par\n' +
      '\\trowd\\cellx2000\\cellx4000\\pard\\intbl A1\\cell B1\\cell\\row\n' +
      '\\trowd\\cellx2000\\cellx4000\\pard\\intbl A2\\cell B2\\cell\\row\n' +
      '\\pard after\\par}';
    const r = rtfToHtml(rtf);
    expect(r.title).toBe('Notes');
    expect(r.html).toContain('<h1>Title</h1>');
    expect(r.html).toContain('<p style="text-align:center">Café <strong>bold</strong> <em>italic</em> <u>under</u> <s>gone</s> x<sup>2</sup> <span style="color:#ff0000">red</span> € <code>code</code></p>');
    expect(r.html).toContain('<a href="https://example.com">link</a> and {braces}<br>next');
    expect(r.html).toContain('<ul><li>alpha</li></ul>');
    expect(r.html).toContain('<ol><li>one</li></ol>');
    expect(r.html).toContain('<table><tr><td>A1</td><td>B1</td></tr><tr><td>A2</td><td>B2</td></tr></table>\n<p>after</p>');
    expect(r.tables).toBe(1);
  });

  it('reads PNG pictures and the HTML Outlook wraps in RTF', () => {
    const hex = Array.from(RED_PNG, (b) => b.toString(16).padStart(2, '0')).join('');
    const pic = rtfToHtml(`{\\rtf1\\ansi {\\pict\\pngblip\\picwgoal150\\pichgoal150 ${hex}}\\par}`);
    expect(pic.html).toMatch(/<img src="data:image\/png;base64,[^"]+" width="10" height="10"/);
    expect(pic.images).toBe(1);
    const wrapped = '{\\rtf1\\ansi\\ansicpg1252\\fromhtml1 \\deff0{\\fonttbl{\\f0 Arial;}}{\\*\\htmltag19 <html>}{\\*\\htmltag50 <body>}\\htmlrtf {\\htmlrtf0 {\\*\\htmltag64 <p>}Hello \\\'e9 world{\\*\\htmltag72 </p>}\\htmlrtf\\par\\htmlrtf0}{\\*\\htmltag58 </body>}}';
    const r = rtfToHtml(wrapped);
    expect(r.fromHtml).toBe(true);
    expect(r.html).toBe('<p>Hello é world</p>');
  });

  it('writes RTF that reads back', () => {
    const { rtf, tables } = htmlToRtf('<h1>Report</h1><p>Price: <b>€5</b> and <i>{x}</i> <a href="https://a.example">site</a></p><ul><li>one</li></ul><table><tr><td>a</td><td>b</td></tr></table>', { title: 'R' });
    expect(rtf.startsWith('{\\rtf1\\ansi')).toBe(true);
    expect(rtf).toContain('\\u8364?');
    expect(tables).toBe(1);
    const back = rtfToHtml(rtf);
    expect(back.title).toBe('R');
    expect(back.html).toContain('<h1>Report</h1>');
    expect(back.html).toContain('<strong>€5</strong>');
    expect(back.html).toContain('<em>{x}</em>');
    expect(back.html).toContain('<a href="https://a.example">');
    expect(back.html).toContain('<li>one</li>');
    expect(back.html).toContain('<td>a</td><td>b</td>');
  });

  it('unpacks compressed RTF from Outlook messages', () => {
    expect(RTF_DICT.length).toBe(207);
    // Literal bytes, then a reference into the starting dictionary ("{\rtf1" at offset 0, length 6), then the end marker.
    const body = new TextEncoder().encode('{\\rtf1 x}');
    const stream: number[] = [];
    const lit = Array.from(body);
    stream.push(0x00, ...lit.slice(0, 8));
    // control byte: bit0 literal ('}'), bit1 reference (dict 0, len 6), bit2 end marker (offset = write position)
    const write = 207 + 9 + 6;
    stream.push(0b110, lit[8], 0x00, 0x04, (write >> 4) & 0xff, (write & 0xf) << 4);
    const header = new Uint8Array(16);
    const dv = new DataView(header.buffer);
    dv.setUint32(0, stream.length + 12, true); dv.setUint32(4, 15, true); dv.setUint32(8, 0x75465a4c, true);
    expect(decompressRtf(Uint8Array.from([...header, ...stream]))).toBe('{\\rtf1 x}{\\rtf1');
    const mela = new Uint8Array(16 + 5);
    new DataView(mela.buffer).setUint32(4, 5, true); new DataView(mela.buffer).setUint32(8, 0x414c454d, true);
    mela.set(new TextEncoder().encode('{\\rtf'), 16);
    expect(decompressRtf(mela)).toBe('{\\rtf');
  });
});
