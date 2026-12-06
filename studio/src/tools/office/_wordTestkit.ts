/** Word files for tests: built with the docx library or as raw XML where tracked changes and comments are needed. */
import JSZip from 'jszip';
import { NS, parseXml } from './_ooxml';
import { RED_PNG } from './_testkit';

export const W = NS.w;
const CT = (extra = '') => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${extra}</Types>`;
const RELS = (items: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS.rel}">${items}</Relationships>`;
const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
export const STYLES = (normalFont = 'Calibri', h1Color = '1F3864') => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${normalFont}" w:hAnsi="${normalFont}"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="${h1Color}"/><w:sz w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style></w:styles>`;
export const p = (text: string, style = '', rPr = '') => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
export const SECT = (w = 11906, h = 16838, extra = '') => `<w:sectPr>${extra}<w:pgSz w:w="${w}" w:h="${h}"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>`;

export interface RawOptions { styles?: string; sect?: string; parts?: Record<string, string | Uint8Array>; docRels?: string; types?: string; author?: string }
/** A .docx from a body XML string. */
export async function rawDocx(body: string, o: RawOptions = {}): Promise<Uint8Array> {
  const z = new JSZip();
  z.file('[Content_Types].xml', CT(o.types ?? ''));
  z.file('_rels/.rels', RELS(`<Relationship Id="rId1" Type="${T}officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>`));
  z.file('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="${NS.cp}" xmlns:dc="${NS.dc}" xmlns:dcterms="${NS.dcterms}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Quarterly report</dc:title><dc:creator>${o.author ?? 'Ada Lovelace'}</dc:creator><cp:lastModifiedBy>Grace Hopper</cp:lastModifiedBy><cp:revision>7</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">2024-01-02T03:04:05Z</dcterms:created></cp:coreProperties>`);
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}" xmlns:r="${NS.r}" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}" xmlns:pic="${NS.pic}"><w:body>${body}${o.sect ?? SECT()}</w:body></w:document>`);
  z.file('word/styles.xml', o.styles ?? STYLES());
  z.file('word/_rels/document.xml.rels', RELS(`<Relationship Id="rId1" Type="${T}styles" Target="styles.xml"/>${o.docRels ?? ''}`));
  for (const [k, v] of Object.entries(o.parts ?? {})) z.file(k, v);
  return z.generateAsync({ type: 'uint8array' });
}
/** An inline picture paragraph that uses relationship `rid`. */
export const picPara = (rid: string, id = 1) => `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="952500" cy="952500"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic><a:graphicData uri="${NS.pic}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="p.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
export const withPicture = (body: string, o: RawOptions = {}) => rawDocx(body + picPara('rId9'), { ...o, docRels: `<Relationship Id="rId9" Type="${T}image" Target="media/image1.png"/>${o.docRels ?? ''}`, parts: { 'word/media/image1.png': RED_PNG, ...(o.parts ?? {}) } });

export async function unzip(blob: Blob | Uint8Array): Promise<JSZip> { return JSZip.loadAsync(blob instanceof Blob ? new Uint8Array(await blob.arrayBuffer()) : blob); }
export async function docXml(blob: Blob | Uint8Array, part = 'word/document.xml'): Promise<Document> { return parseXml(await (await unzip(blob)).file(part)!.async('string')); }
/** Text of each body-level paragraph (and any nested ones) in order. */
export async function paragraphs(blob: Blob | Uint8Array, part = 'word/document.xml'): Promise<string[]> {
  const doc = await docXml(blob, part);
  return Array.from(doc.getElementsByTagNameNS(W, 'p')).map((el) => Array.from(el.getElementsByTagNameNS(W, 't')).map((t) => t.textContent).join(''));
}
/** Opens with mammoth as an independent reader, to prove the file is a valid document. */
export async function mammothText(blob: Blob | Uint8Array): Promise<string> {
  const mammoth = await import('mammoth');
  const ab = blob instanceof Blob ? await blob.arrayBuffer() : (blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength) as ArrayBuffer);
  return (await mammoth.extractRawText({ arrayBuffer: ab, buffer: ab } as never)).value;
}
export async function mammothHtml(blob: Blob | Uint8Array): Promise<string> {
  const mammoth = await import('mammoth');
  const ab = blob instanceof Blob ? await blob.arrayBuffer() : (blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength) as ArrayBuffer);
  return (await mammoth.convertToHtml({ arrayBuffer: ab, buffer: ab } as never)).value;
}
