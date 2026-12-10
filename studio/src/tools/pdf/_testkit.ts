/** Helpers for the PDF tests: build small PDFs and run a mode the way the workbench does. */
import { PDFDocument, PDFName, PDFRawStream, PDFString, StandardFonts, decodePDFRawStream } from 'pdf-lib';
import JSZip from 'jszip';
import type { Output, Tool } from '~/core/types';
import { runMode } from '~/core/runner';

/** 1x1 opaque red PNG. */
export const RED_PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

/** A PDF whose page k (from 1) is (200 + 10k) x 300 pt and carries the text "Sheet k". */
export async function makePdf(pages: number, opts: { title?: string; prefix?: string } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let k = 1; k <= pages; k++) doc.addPage([200 + 10 * k, 300]).drawText(`${opts.prefix ?? 'Sheet'} ${k}`, { x: 20, y: 150, size: 18, font });
  if (opts.title) { doc.setTitle(opts.title); doc.setAuthor('Ada'); }
  return doc.save();
}
export const asFile = (bytes: Uint8Array, name = 'doc.pdf', type = 'application/pdf') => new File([bytes as unknown as BlobPart], name, { type });

const api = { base: '', json: async () => { throw new Error('no backend in tests'); }, blob: async () => { throw new Error('no backend in tests'); }, form: async () => { throw new Error('no backend in tests'); }, health: async () => false };

export async function run(tool: Tool, modeId: string, files: Record<string, File[]>, opt: Record<string, unknown> = {}, backend: Record<string, unknown> = {}): Promise<Output> {
  // A slug may be an alias of a mode that opens it with some options set (PDF page count opens Properties showing pages).
  const alias = (tool.aliases ?? []).find((a) => a.id === modeId && a.mode);
  const mode = tool.modes!.find((m) => m.id === (alias?.mode ?? modeId))!;
  const r = await runMode(mode, { input: {}, opt: { ...alias?.opt, ...opt }, files }, [], { ...api, ...backend } as never, new AbortController().signal);
  if (r.error) throw new Error(r.error);
  if (!r.output) throw new Error(`idle: ${r.idle}`);
  return r.output;
}

export function filesOf(o: Output): { blob: Blob; filename: string }[] {
  if (o.kind === 'files') return o.files;
  if (o.kind === 'multi') for (const p of o.parts) { const f = filesOf(p.output); if (f.length) return f; }
  return [];
}
export async function reload(file: { blob: Blob }): Promise<PDFDocument> {
  return PDFDocument.load(new Uint8Array(await file.blob.arrayBuffer()), { updateMetadata: false });
}
export const widths = (doc: PDFDocument) => doc.getPages().map((p) => Math.round(p.getWidth()));

/** Decoded content of every stream in the file as Latin-1 text. Text drawn by pdf-lib appears as hex. */
export function allStreams(doc: PDFDocument): string {
  let out = '';
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream)) continue;
    try { out += Array.from(decodePDFRawStream(o).decode(), (c) => String.fromCharCode(c)).join('') + '\n'; } catch { /* binary */ }
  }
  return out;
}
export const hex = (s: string) => Array.from(s, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase();

/** A two-page Word file and a two-slide 16:9 deck, small but complete enough for the renderers. */
export async function makeDocx(): Promise<Uint8Array> {
  const z = new JSZip();
  z.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  z.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/><w:sz w:val="40"/></w:rPr><w:t>Annual report</w:t></w:r></w:p><w:p><w:r><w:t>Zażółć gęślą jaźń. Привет. 日本語のテキスト. नमस्ते</w:t></w:r></w:p><w:p><w:r><w:br w:type="page"/></w:r></w:p><w:p><w:r><w:t>Second page text</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`);
  return z.generateAsync({ type: 'uint8array' });
}
export async function makePptx(): Promise<Uint8Array> {
  const z = new JSZip();
  const rel = (items: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items}</Relationships>`;
  const ns = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const tree = (inner: string) => `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:spTree></p:cSld>`;
  const box = (id: number, text: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="T${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="6096000" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="3200"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
  z.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>`);
  z.file('_rels/.rels', rel(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>`));
  z.file('ppt/presentation.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${ns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:defaultTextStyle></p:presentation>`);
  z.file('ppt/_rels/presentation.xml.rels', rel(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>`));
  z.file('ppt/theme/theme1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme ${ns} name="T"><a:themeElements><a:clrScheme name="c"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="f"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="x"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`);
  z.file('ppt/slideMasters/slideMaster1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${ns}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2800"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`);
  z.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', rel(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>`));
  z.file('ppt/slideLayouts/slideLayout1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${ns}>${tree('')}</p:sldLayout>`);
  z.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rel(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>`));
  for (const n of [1, 2]) {
    z.file(`ppt/slides/slide${n}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${ns}>${tree(box(2, n === 1 ? 'Quarterly results' : 'Zweite Folie: Größe'))}</p:sld>`);
    z.file(`ppt/slides/_rels/slide${n}.xml.rels`, rel(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`));
  }
  return z.generateAsync({ type: 'uint8array' });
}

/** A one-page form with every field type, on a page that is rotated and cropped to test positions. */
export async function makeForm(opts: { rotate?: number } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 600]);
  const form = doc.getForm();
  const name = form.createTextField('Name'); name.addToPage(page, { x: 50, y: 500, width: 200, height: 20 }); name.enableRequired();
  const notes = form.createTextField('Notes'); notes.enableMultiline(); notes.addToPage(page, { x: 50, y: 400, width: 200, height: 60 });
  const code = form.createTextField('Code'); code.setMaxLength(4); code.addToPage(page, { x: 300, y: 500, width: 60, height: 20 });
  const born = form.createTextField('Born'); born.addToPage(page, { x: 50, y: 360, width: 100, height: 20 });
  born.acroField.dict.set(PDFName.of('AA'), doc.context.obj({ F: { S: 'JavaScript', JS: PDFString.of('AFDate_FormatEx("dd/mm/yyyy");') } }));
  const agree = form.createCheckBox('Agree'); agree.addToPage(page, { x: 50, y: 320, width: 14, height: 14 });
  const plan = form.createRadioGroup('Plan'); plan.addOptionToPage('Free', page, { x: 50, y: 280, width: 14, height: 14 }); plan.addOptionToPage('Pro', page, { x: 90, y: 280, width: 14, height: 14 });
  const country = form.createDropdown('Country'); country.addOptions(['India', 'France', 'Japan']); country.addToPage(page, { x: 50, y: 240, width: 120, height: 20 });
  const likes = form.createOptionList('Likes'); likes.addOptions(['Maths', 'Music', 'Chess']); likes.enableMultiselect(); likes.addToPage(page, { x: 50, y: 150, width: 120, height: 60 });
  const fixed = form.createTextField('Total'); fixed.setText('42'); fixed.enableReadOnly(); fixed.addToPage(page, { x: 300, y: 240, width: 60, height: 20 });
  if (opts.rotate) page.setRotation({ type: 'degrees', angle: opts.rotate } as never);
  return doc.save();
}
