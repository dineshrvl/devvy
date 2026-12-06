/** Read-only analysis of a PDF's objects with pdf-lib. Import inside `run`. */
import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream } from 'pdf-lib';
import type { PDFObject, PDFPage } from 'pdf-lib';
import { colorSpaceOf, listImages, nameOf, numOf } from './_images';

const N = (s: string) => PDFName.of(s);
const textOf = (o: PDFObject | undefined): string => {
  try { return o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : ''; } catch { return ''; }
};
const latin1 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };

const ACROBAT: Record<string, string> = { '1.0': 'Acrobat 1', '1.1': 'Acrobat 2', '1.2': 'Acrobat 3', '1.3': 'Acrobat 4', '1.4': 'Acrobat 5', '1.5': 'Acrobat 6', '1.6': 'Acrobat 7', '1.7': 'Acrobat 8 and later (ISO 32000-1)', '2.0': 'ISO 32000-2' };

export interface VersionInfo { header: string; catalog: string; effective: string; reader: string; linearized: boolean; xrefStream: boolean; encrypted: boolean }

/** PDF version from the file header and the catalog (the higher one applies), plus structural hints. */
export function pdfVersion(bytes: Uint8Array, doc?: PDFDocument): VersionInfo {
  const head = latin1(bytes.subarray(0, 2048));
  const header = /%PDF-(\d\.\d)/.exec(head)?.[1] ?? '';
  if (!header) throw new Error('This file does not start with a PDF header, so it is not a PDF.');
  const catalog = doc ? nameOf(doc.catalog.lookup(N('Version'))) : '';
  const effective = catalog && parseFloat(catalog) > parseFloat(header) ? catalog : header;
  const tail = latin1(bytes.subarray(Math.max(0, bytes.length - 2048)));
  const at = Number(/startxref\s+(\d+)\s*%%EOF\s*$/.exec(tail)?.[1] ?? NaN);
  const xrefStream = isFinite(at) && at < bytes.length ? !/^\s*xref/.test(latin1(bytes.subarray(at, at + 12))) : false;
  return { header, catalog, effective, reader: ACROBAT[effective] ?? 'Unknown', linearized: /\/Linearized\s/.test(head), xrefStream, encrypted: !!doc?.isEncrypted };
}

export interface FontInfo { name: string; type: string; encoding: string; embedded: boolean; subset: boolean; uses: number }

export function listFonts(doc: PDFDocument): FontInfo[] {
  const map = new Map<string, FontInfo>();
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict) || nameOf(obj.lookup(N('Type'))) !== 'Font') continue;
    const type = nameOf(obj.lookup(N('Subtype')));
    if (type.startsWith('CIDFont')) continue;
    let desc = obj.lookup(N('FontDescriptor'));
    let detail = type;
    if (type === 'Type0') {
      const kids = obj.lookup(N('DescendantFonts'));
      const kid = kids instanceof PDFArray ? kids.lookup(0) : undefined;
      if (kid instanceof PDFDict) { desc = kid.lookup(N('FontDescriptor')); detail = `Type0 (${nameOf(kid.lookup(N('Subtype'))) || 'CID'})`; }
    }
    const embedded = type === 'Type3' || (desc instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => desc.has(N(k))));
    const raw = nameOf(obj.lookup(N('BaseFont'))) || (type === 'Type3' ? '(Type 3 font)' : '(unnamed)');
    const subset = /^[A-Z]{6}\+/.test(raw);
    const enc = obj.lookup(N('Encoding'));
    const encoding = enc instanceof PDFName ? enc.decodeText() : enc instanceof PDFDict ? `Custom${nameOf(enc.lookup(N('BaseEncoding'))) ? ` (${nameOf(enc.lookup(N('BaseEncoding')))})` : ''}` : 'Built-in';
    const key = `${raw}|${detail}|${encoding}`;
    const hit = map.get(key);
    if (hit) hit.uses++;
    else map.set(key, { name: subset ? raw.slice(7) : raw, type: detail, encoding, embedded, subset, uses: 1 });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export interface Attachment { name: string; description: string; mime: string; bytes: Uint8Array | null }

export function listAttachments(doc: PDFDocument): Attachment[] {
  const out: Attachment[] = [];
  const seen = new Set<PDFObject>();
  const visit = (obj: PDFObject) => {
    if (!(obj instanceof PDFDict) || seen.has(obj) || !obj.has(N('EF'))) return;
    seen.add(obj);
    const ef = obj.lookup(N('EF'));
    if (!(ef instanceof PDFDict)) return;
    const stream = ef.lookup(N('UF')) ?? ef.lookup(N('F'));
    let bytes: Uint8Array | null = null;
    let mime = '';
    if (stream instanceof PDFRawStream) {
      mime = nameOf(stream.dict.lookup(N('Subtype')));
      try { bytes = decodePDFRawStream(stream).decode(); } catch { bytes = null; }
    } else if (stream instanceof PDFStream) {
      try { bytes = stream.getContents(); } catch { bytes = null; }
    }
    const name = (textOf(obj.lookup(N('UF'))) || textOf(obj.lookup(N('F'))) || `attachment-${out.length + 1}`).split(/[\\/]/).pop()!;
    out.push({ name, description: textOf(obj.lookup(N('Desc'))), mime, bytes });
  };
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    visit(obj);
    // File specifications are often written inline inside annotations and name trees.
    if (obj instanceof PDFDict) { const fs = obj.lookup(N('FS')); if (fs) visit(fs); }
    if (obj instanceof PDFDict) { const names = obj.lookup(N('Names')); if (names instanceof PDFArray) for (let i = 1; i < names.size(); i += 2) { const v = names.lookup(i); if (v) visit(v); } }
  }
  return out;
}

export interface OutlineItem { title: string; page: number | null; depth: number }

export function listOutline(doc: PDFDocument): OutlineItem[] {
  const out: OutlineItem[] = [];
  const root = doc.catalog.lookup(N('Outlines'));
  if (!(root instanceof PDFDict)) return out;
  const pageIndex = new Map(doc.getPages().map((p, i) => [p.ref.toString(), i + 1]));
  const pageOf = (item: PDFDict): number | null => {
    let dest = item.lookup(N('Dest'));
    if (!dest) { const a = item.lookup(N('A')); if (a instanceof PDFDict) dest = a.lookup(N('D')); }
    if (dest instanceof PDFArray) { const first = dest.get(0); if (first instanceof PDFRef) return pageIndex.get(first.toString()) ?? null; }
    return null;
  };
  const seen = new Set<PDFDict>();
  const walk = (first: PDFObject | undefined, depth: number) => {
    let cur = first;
    while (cur instanceof PDFDict && !seen.has(cur) && out.length < 20000) {
      seen.add(cur);
      out.push({ title: textOf(cur.lookup(N('Title'))) || '(untitled)', page: pageOf(cur), depth });
      walk(cur.lookup(N('First')), depth + 1);
      cur = cur.lookup(N('Next'));
    }
  };
  walk(root.lookup(N('First')), 0);
  return out;
}

export const outlineText = (items: OutlineItem[]) =>
  items.map((o) => `${'  '.repeat(o.depth)}- ${o.title}${o.page ? `  (page ${o.page})` : ''}`).join('\n');

/** Indented dump of an object and what it refers to, down to `maxDepth` levels. */
export function dumpTree(doc: PDFDocument, root: PDFObject, maxDepth = 4, maxLines = 4000): string {
  const lines: string[] = [];
  const seen = new Set<string>();
  const scalar = (o: PDFObject): string | null => {
    if (o instanceof PDFString || o instanceof PDFHexString) { const t = textOf(o); return JSON.stringify(t.length > 80 ? `${t.slice(0, 80)}...` : t); }
    if (o instanceof PDFName || o instanceof PDFNumber || o instanceof PDFBool || o === PDFNull) return o.toString();
    return null;
  };
  const walk = (label: string, o: PDFObject, depth: number) => {
    if (lines.length >= maxLines) return;
    const pad = '  '.repeat(depth);
    let refNote = '';
    if (o instanceof PDFRef) {
      const key = o.toString();
      const target = doc.context.lookup(o);
      if (!target) { lines.push(`${pad}${label}${key} (missing)`); return; }
      if (seen.has(key)) { lines.push(`${pad}${label}${key} (shown above)`); return; }
      refNote = `  # ${key}`;
      if (scalar(target) === null) seen.add(key);
      o = target;
    }
    const s = scalar(o);
    if (s !== null) { lines.push(`${pad}${label}${s}${refNote}`); return; }
    if (o instanceof PDFArray) {
      const items = o.asArray();
      if (items.every((i) => scalar(i) !== null) && items.length <= 12) { lines.push(`${pad}${label}[${items.map((i) => scalar(i)).join(' ')}]${refNote}`); return; }
      lines.push(`${pad}${label}[ ${items.length} items ]${refNote}`);
      if (depth >= maxDepth) return;
      items.slice(0, 200).forEach((it, i) => walk(`${i}: `, it, depth + 1));
      if (items.length > 200) lines.push(`${pad}  ... ${items.length - 200} more`);
      return;
    }
    const dict = o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null;
    if (!dict) { lines.push(`${pad}${label}${o.constructor.name}${refNote}`); return; }
    const type = nameOf(dict.lookup(N('Type'))), sub = nameOf(dict.lookup(N('Subtype')));
    const kind = o instanceof PDFStream ? `stream${o instanceof PDFRawStream ? ` ${o.contents.length} bytes` : ''}` : 'dict';
    lines.push(`${pad}${label}<< ${kind}${type ? ` /${type}` : ''}${sub ? ` /${sub}` : ''} >>${refNote}`);
    if (depth >= maxDepth) return;
    for (const [k, v] of dict.entries()) {
      const key = k.decodeText();
      if (key === 'Parent' || key === 'Prev' || key === 'P') { lines.push(`${pad}  /${key}: ${v.toString()}`); continue; }
      walk(`/${key}: `, v, depth + 1);
    }
  };
  walk('', root, 0);
  if (lines.length >= maxLines) lines.push(`... stopped after ${maxLines} lines`);
  return lines.join('\n');
}

export interface ObjectRow { ref: string; kind: string; type: string; bytes: number }
export function listObjects(doc: PDFDocument): ObjectRow[] {
  return doc.context.enumerateIndirectObjects().map(([ref, o]) => {
    const dict = o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null;
    const type = dict ? [nameOf(dict.lookup(N('Type'))), nameOf(dict.lookup(N('Subtype')))].filter(Boolean).join(' / ') : '';
    return { ref: `${ref.objectNumber} ${ref.generationNumber}`, kind: o instanceof PDFStream ? 'Stream' : o instanceof PDFDict ? 'Dictionary' : o instanceof PDFArray ? 'Array' : o.constructor.name.replace(/^PDF/, ''),
      type, bytes: o instanceof PDFRawStream ? o.contents.length : 0 };
  });
}

export function annotationCounts(doc: PDFDocument): Map<string, number> {
  const counts = new Map<string, number>();
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const a = annots.lookup(i);
      if (a instanceof PDFDict) { const t = nameOf(a.lookup(N('Subtype'))) || 'Unknown'; counts.set(t, (counts.get(t) ?? 0) + 1); }
    }
  }
  return counts;
}

function contentStreams(page: PDFPage): PDFRawStream[] {
  const c = page.node.lookup(N('Contents'));
  if (c instanceof PDFRawStream) return [c];
  if (c instanceof PDFArray) return c.asArray().map((x) => page.doc.context.lookup(x)).filter((x): x is PDFRawStream => x instanceof PDFRawStream);
  return [];
}

function pageXObjects(page: PDFPage): { images: Set<PDFRawStream>; forms: Set<PDFRawStream> } {
  const images = new Set<PDFRawStream>(), forms = new Set<PDFRawStream>();
  const visit = (res: PDFObject | undefined, depth: number) => {
    if (!(res instanceof PDFDict) || depth > 4) return;
    const xo = res.lookup(N('XObject'));
    if (!(xo instanceof PDFDict)) return;
    for (const [, v] of xo.entries()) {
      const s = page.doc.context.lookup(v);
      if (!(s instanceof PDFRawStream)) continue;
      const sub = nameOf(s.dict.lookup(N('Subtype')));
      if (sub === 'Image') images.add(s);
      else if (sub === 'Form' && !forms.has(s)) { forms.add(s); visit(s.dict.lookup(N('Resources')), depth + 1); }
    }
  };
  try { visit(page.node.Resources(), 0); } catch { /* no resources */ }
  return { images, forms };
}

export interface SizeRow { category: string; objects: number; bytes: number }
export interface PageSize { page: number; content: number; images: number; imageCount: number }

/** Where the bytes of the file go, by kind of data, plus a per-page view. */
export function sizeBreakdown(doc: PDFDocument, fileSize: number): { rows: SizeRow[]; pages: PageSize[]; largest: ObjectRow[] } {
  const fontFiles = new Set<PDFObject>(), contents = new Set<PDFObject>(), icc = new Set<PDFObject>();
  const all = doc.context.enumerateIndirectObjects();
  for (const [, o] of all) {
    if (o instanceof PDFDict) for (const k of ['FontFile', 'FontFile2', 'FontFile3']) { const f = o.lookup(N(k)); if (f) fontFiles.add(f); }
    if (o instanceof PDFArray && nameOf(o.lookup(0)) === 'ICCBased') { const s = o.lookup(1); if (s) icc.add(s); }
  }
  const pages: PageSize[] = doc.getPages().map((p, i) => {
    const cs = contentStreams(p);
    cs.forEach((c) => contents.add(c));
    const { images, forms } = pageXObjects(p);
    forms.forEach((f) => contents.add(f));
    const sum = (list: Iterable<PDFRawStream>) => { let n = 0; for (const s of list) n += s.contents.length; return n; };
    return { page: i + 1, content: sum(cs) + sum(forms), images: sum(images), imageCount: images.size };
  });
  const cats = new Map<string, SizeRow>();
  const add = (category: string, bytes: number) => { const r = cats.get(category) ?? { category, objects: 0, bytes: 0 }; r.objects++; r.bytes += bytes; cats.set(category, r); };
  let streams = 0;
  for (const [, o] of all) {
    if (!(o instanceof PDFRawStream)) continue;
    const n = o.contents.length;
    streams += n;
    const type = nameOf(o.dict.lookup(N('Type'))), sub = nameOf(o.dict.lookup(N('Subtype')));
    add(sub === 'Image' ? 'Images' : fontFiles.has(o) ? 'Embedded fonts' : contents.has(o) || sub === 'Form' ? 'Page content' : type === 'Metadata' ? 'Metadata (XMP)'
      : type === 'EmbeddedFile' ? 'Attachments' : icc.has(o) ? 'Colour profiles' : 'Other streams', n);
  }
  const rows = [...cats.values()].sort((a, b) => b.bytes - a.bytes);
  rows.push({ category: 'Structure and other objects', objects: all.length - rows.reduce((n, r) => n + r.objects, 0), bytes: Math.max(0, fileSize - streams) });
  const largest = listObjects(doc).filter((o) => o.bytes > 0).sort((a, b) => b.bytes - a.bytes).slice(0, 25);
  return { rows, pages, largest };
}

/** Colour operators used in a content stream: device spaces set directly and named spaces chosen with cs/CS. */
export function scanContentColors(src: string): { device: Set<string>; named: Set<string> } {
  const device = new Set<string>(), named = new Set<string>();
  let i = 0, prev = '';
  const n = src.length;
  const isWs = (c: string) => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
  const isDelim = (c: string) => '()<>[]{}/%'.includes(c);
  while (i < n) {
    const c = src[i];
    if (isWs(c)) { i++; continue; }
    if (c === '%') { while (i < n && src[i] !== '\n' && src[i] !== '\r') i++; continue; }
    if (c === '(') {
      let depth = 1; i++;
      while (i < n && depth > 0) { if (src[i] === '\\') i++; else if (src[i] === '(') depth++; else if (src[i] === ')') depth--; i++; }
      prev = ''; continue;
    }
    if (c === '<' && src[i + 1] !== '<') { while (i < n && src[i] !== '>') i++; i++; prev = ''; continue; }
    if (c === '<' || c === '>') { i += 2; prev = ''; continue; }
    if (c === '[' || c === ']' || c === '{' || c === '}' || c === ')') { i++; continue; }
    let j = i + 1;
    while (j < n && !isWs(src[j]) && !isDelim(src[j])) j++;
    const tok = src.slice(i, j);
    i = j;
    if (tok === 'BI') {
      // Inline image: skip its data up to the EI that ends it.
      const m = /\sID[\s]/.exec(src.slice(i));
      const end = m ? src.indexOf('EI', i + m.index + 3) : -1;
      let e = end;
      while (e !== -1 && !(isWs(src[e - 1] ?? ' ') && (e + 2 >= n || isWs(src[e + 2])))) e = src.indexOf('EI', e + 2);
      i = e === -1 ? n : e + 2; prev = ''; continue;
    }
    if (tok === 'g' || tok === 'G') device.add('DeviceGray');
    else if (tok === 'rg' || tok === 'RG') device.add('DeviceRGB');
    else if (tok === 'k' || tok === 'K') device.add('DeviceCMYK');
    else if ((tok === 'cs' || tok === 'CS') && prev.startsWith('/')) {
      const name = prev.slice(1);
      if (name === 'DeviceGray' || name === 'DeviceRGB' || name === 'DeviceCMYK') device.add(name);
      else if (name !== 'Pattern') named.add(name);
      else device.add('Pattern');
    }
    prev = tok;
  }
  return { device, named };
}

/** Colour spaces used by each page's drawing operators (text, lines, fills). */
export function pageColorSpaces(doc: PDFDocument): string[][] {
  return doc.getPages().map((page) => {
    const found = new Set<string>();
    let csDict: PDFObject | undefined;
    try { csDict = page.node.Resources()?.lookup(N('ColorSpace')); } catch { csDict = undefined; }
    for (const s of contentStreams(page)) {
      let text = '';
      try { text = latin1(decodePDFRawStream(s).decode()); } catch { continue; }
      const { device, named } = scanContentColors(text);
      device.forEach((d) => found.add(d));
      for (const nm of named) found.add(csDict instanceof PDFDict && csDict.has(N(nm)) ? colorSpaceOf(csDict.get(N(nm)), doc).name : nm);
    }
    return [...found].sort();
  });
}

export function imageColorSpaces(doc: PDFDocument): { space: string; count: number; bytes: number }[] {
  const m = new Map<string, { space: string; count: number; bytes: number }>();
  for (const img of listImages(doc)) {
    const r = m.get(img.colorSpace.name) ?? { space: img.colorSpace.name, count: 0, bytes: 0 };
    r.count++; r.bytes += img.bytes; m.set(img.colorSpace.name, r);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}

/** A short verdict for print work from the set of colour space names in use. */
export function colorVerdict(spaces: string[]): string {
  const has = (re: RegExp) => spaces.some((s) => re.test(s));
  const cmyk = has(/CMYK/), rgb = has(/RGB/), spot = has(/Separation|DeviceN/), gray = has(/Gray|Stencil/);
  if (!spaces.length) return 'No colour found';
  if (cmyk && rgb) return 'Mixed RGB and CMYK';
  if (cmyk) return spot ? 'CMYK with spot colours' : 'CMYK';
  if (rgb) return spot ? 'RGB with spot colours' : 'RGB';
  if (spot) return 'Spot colours';
  return gray ? 'Grayscale only' : 'Other colour spaces';
}

export function metadata(doc: PDFDocument): { label: string; value: string }[] {
  const safe = <T,>(f: () => T | undefined): T | undefined => { try { return f(); } catch { return undefined; } };
  const date = (d?: Date) => (d && !isNaN(d.getTime()) ? d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : '');
  return [
    { label: 'Title', value: safe(() => doc.getTitle()) ?? '' }, { label: 'Author', value: safe(() => doc.getAuthor()) ?? '' },
    { label: 'Subject', value: safe(() => doc.getSubject()) ?? '' }, { label: 'Keywords', value: safe(() => doc.getKeywords()) ?? '' },
    { label: 'Creator', value: safe(() => doc.getCreator()) ?? '' }, { label: 'Producer', value: safe(() => doc.getProducer()) ?? '' },
    { label: 'Created', value: date(safe(() => doc.getCreationDate())) }, { label: 'Modified', value: date(safe(() => doc.getModificationDate())) },
  ];
}

export { numOf };
