/**
 * Reading Word packages: an editable package wrapper, paragraph text, headings, comments,
 * tracked changes and plain-text extraction. Works on the XML directly, so nothing is re-flowed.
 */
import { NS, attr, bytesOf, els, kid, kids, openPackage, parseXml, relsPath, resolveTarget, savePackage, xmlString, type Zip } from './_ooxml';

export const W = NS.w;
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const CT_PATH = '[Content_Types].xml';
export const REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

/** "word/document.xml" -> "word/media/a.png" becomes "media/a.png". */
export function relativeTarget(fromPart: string, toPart: string): string {
  const a = fromPart.split('/').slice(0, -1), b = toPart.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...Array(a.length - i).fill('..'), ...b.slice(i)].join('/');
}

/** A package with its XML parts parsed once and written back together. */
export class Pkg {
  private cache = new Map<string, Document>();
  constructor(public zip: Zip) {}
  static async open(src: Blob | Uint8Array | ArrayBuffer): Promise<Pkg> { return new Pkg(await openPackage(await bytesOf(src), 'docx')); }
  has(path: string): boolean { return !!this.zip.file(path); }
  paths(re: RegExp): string[] { return Object.keys(this.zip.files).filter((p) => !this.zip.files[p].dir && re.test(p)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); }
  async xml(path: string): Promise<Document | null> {
    const hit = this.cache.get(path);
    if (hit) return hit;
    const f = this.zip.file(path);
    if (!f) return null;
    const doc = parseXml(await f.async('string'));
    this.cache.set(path, doc);
    return doc;
  }
  async need(path: string): Promise<Document> {
    const d = await this.xml(path);
    if (!d) throw new Error(`This document has no ${path} part; it may be damaged.`);
    return d;
  }
  setXml(path: string, text: string): Document { const doc = parseXml(text); this.cache.set(path, doc); this.zip.file(path, text); return doc; }
  async bytes(path: string): Promise<Uint8Array | null> { const f = this.zip.file(path); return f ? f.async('uint8array') : null; }
  /** Story parts that hold text: the body, headers, footers, footnotes and endnotes. */
  stories(which: { body?: boolean; headers?: boolean; notes?: boolean } = { body: true, headers: true, notes: true }): string[] {
    const out: string[] = [];
    if (which.body !== false && this.has('word/document.xml')) out.push('word/document.xml');
    if (which.headers) out.push(...this.paths(/^word\/(header|footer)[^/]*\.xml$/));
    if (which.notes) out.push(...this.paths(/^word\/(footnotes|endnotes)\.xml$/));
    return out;
  }

  async contentTypes(): Promise<Document> { return this.need(CT_PATH); }
  async ensureDefault(ext: string, type: string): Promise<void> {
    const ct = await this.contentTypes();
    if (els(ct, NS.ct, 'Default').some((d) => (d.getAttribute('Extension') ?? '').toLowerCase() === ext.toLowerCase())) return;
    const d = ct.createElementNS(NS.ct, 'Default');
    d.setAttribute('Extension', ext); d.setAttribute('ContentType', type);
    ct.documentElement.insertBefore(d, ct.documentElement.firstChild);
  }
  async ensureOverride(part: string, type: string): Promise<void> {
    const ct = await this.contentTypes();
    if (els(ct, NS.ct, 'Override').some((d) => d.getAttribute('PartName') === `/${part}`)) return;
    const d = ct.createElementNS(NS.ct, 'Override');
    d.setAttribute('PartName', `/${part}`); d.setAttribute('ContentType', type);
    ct.documentElement.appendChild(d);
  }
  /** The content type of a part: its override, or the default for its extension. */
  async typeOf(part: string): Promise<{ override?: string; ext: string; def?: string }> {
    const ct = await this.contentTypes();
    const ext = part.split('.').pop() ?? '';
    return {
      override: els(ct, NS.ct, 'Override').find((d) => d.getAttribute('PartName') === `/${part}`)?.getAttribute('ContentType') ?? undefined,
      ext, def: els(ct, NS.ct, 'Default').find((d) => (d.getAttribute('Extension') ?? '').toLowerCase() === ext.toLowerCase())?.getAttribute('ContentType') ?? undefined,
    };
  }
  async rels(part: string, create = false): Promise<Document | null> {
    const path = relsPath(part);
    const doc = await this.xml(path);
    if (doc || !create) return doc;
    return this.setXml(path, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${NS.rel}"></Relationships>`);
  }
  /** Add a relationship from `owner` and return its id. */
  async addRel(owner: string, type: string, target: string, external = false): Promise<string> {
    const doc = (await this.rels(owner, true))!;
    const used = new Set(els(doc, NS.rel, 'Relationship').map((r) => r.getAttribute('Id')));
    let n = used.size + 1;
    while (used.has(`rId${n}`)) n++;
    const r = doc.createElementNS(NS.rel, 'Relationship');
    r.setAttribute('Id', `rId${n}`); r.setAttribute('Type', type.includes('/') ? type : REL_TYPE + type);
    r.setAttribute('Target', external ? target : relativeTarget(owner, target));
    if (external) r.setAttribute('TargetMode', 'External');
    doc.documentElement.appendChild(r);
    return `rId${n}`;
  }
  /** Add a relationship with a given id, for a part copied from another package whose XML already uses that id. */
  async addRelWithId(owner: string, id: string, type: string, target: string, external: boolean): Promise<void> {
    const doc = (await this.rels(owner, true))!;
    const r = doc.createElementNS(NS.rel, 'Relationship');
    r.setAttribute('Id', id); r.setAttribute('Type', type);
    r.setAttribute('Target', external ? target : relativeTarget(owner, target));
    if (external) r.setAttribute('TargetMode', 'External');
    doc.documentElement.appendChild(r);
  }
  /** Relationship elements of a part with their targets resolved. */
  async relList(part: string): Promise<{ el: Element; id: string; type: string; target: string; external: boolean }[]> {
    const doc = await this.rels(part);
    if (!doc) return [];
    return els(doc, NS.rel, 'Relationship').map((el) => {
      const external = el.getAttribute('TargetMode') === 'External';
      return { el, id: el.getAttribute('Id') ?? '', type: el.getAttribute('Type') ?? '', external, target: external ? el.getAttribute('Target') ?? '' : resolveTarget(part, el.getAttribute('Target') ?? '') };
    });
  }
  /** A new part name that is not in use: ("word/header", ".xml") -> "word/header4.xml". */
  freePath(stem: string, ext: string): string {
    let n = 1;
    while (this.has(`${stem}${n}${ext}`) || this.cache.has(`${stem}${n}${ext}`)) n++;
    return `${stem}${n}${ext}`;
  }
  /** Delete a part with its relationships file, its content-type entry and every relationship that points at it. */
  async removePart(part: string): Promise<void> {
    this.zip.remove(part); this.cache.delete(part);
    this.zip.remove(relsPath(part)); this.cache.delete(relsPath(part));
    const ct = await this.contentTypes();
    els(ct, NS.ct, 'Override').filter((d) => d.getAttribute('PartName') === `/${part}`).forEach((d) => d.remove());
    for (const rp of this.paths(/(^|\/)_rels\/[^/]+\.rels$/)) {
      const doc = await this.xml(rp);
      if (!doc) continue;
      const owner = rp === '_rels/.rels' ? '' : rp.replace(/_rels\/([^/]+)\.rels$/, '$1');
      for (const r of els(doc, NS.rel, 'Relationship')) {
        if (r.getAttribute('TargetMode') === 'External') continue;
        if (resolveTarget(owner, r.getAttribute('Target') ?? '') === part) r.remove();
      }
    }
  }
  /** Write every parsed part back and produce the file. */
  async save(): Promise<Blob> {
    for (const [path, doc] of this.cache) this.zip.file(path, xmlString(doc));
    return savePackage(this.zip, 'docx');
  }
}

/** Input for mammoth: its browser build reads `arrayBuffer`, its Node build (used in tests) reads `buffer`. */
export const mammothInput = (ab: ArrayBuffer) => ({ arrayBuffer: ab, buffer: ab }) as { arrayBuffer: ArrayBuffer };

export const wAttr = (el: Element | null | undefined, name: string): string | null => (el ? el.getAttributeNS(W, name) ?? attr(el, name) : null);
export function wEl(doc: Document, name: string, attrs: Record<string, string | number> = {}): Element {
  const el = doc.createElementNS(W, `w:${name}`);
  for (const [k, v] of Object.entries(attrs)) el.setAttributeNS(W, `w:${k}`, String(v));
  return el;
}
export const WRAP_NS = `xmlns:w="${W}" xmlns:r="${NS.r}" xmlns:v="${NS.v}" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w10="urn:schemas-microsoft-com:office:word" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}" xmlns:pic="${NS.pic}"`;
/** Parse a snippet of WordprocessingML and bring its nodes into `doc`. */
export function frag(doc: Document, xml: string): Element[] {
  const src = parseXml(`<root ${WRAP_NS}>${xml}</root>`);
  return Array.from(src.documentElement.children).map((c) => doc.importNode(c, true) as Element);
}
/** Declare on `to` every namespace prefix that `from` declares, so moved content keeps its prefixes in scope. */
export function copyNamespaces(from: Element, to: Element): void {
  for (const a of Array.from(from.attributes)) {
    if (a.namespaceURI !== XMLNS || a.name === 'xmlns') continue;
    if (!to.hasAttributeNS(XMLNS, a.localName)) to.setAttributeNS(XMLNS, a.name, a.value);
  }
}
export const bodyOf = (doc: Document): Element => {
  const b = els(doc, W, 'body')[0];
  if (!b) throw new Error('This document has no body; it may be damaged.');
  return b;
};
/** The nearest ancestor paragraph of a node. */
export function paraOf(node: Node): Element | null {
  for (let n = node.parentNode; n; n = n.parentNode) if (n.nodeType === 1 && (n as Element).localName === 'p' && (n as Element).namespaceURI === W) return n as Element;
  return null;
}

/** Text of a paragraph or any other element: tabs and line breaks kept, deleted text left out unless asked for. */
export function textOf(el: Element, o: { deleted?: boolean; inserted?: boolean } = {}): string {
  let out = '';
  const walk = (n: Element) => {
    for (const c of Array.from(n.children)) {
      if (c.namespaceURI === W) {
        const l = c.localName;
        if (l === 't') out += c.textContent ?? '';
        else if (l === 'delText') { if (o.deleted) out += c.textContent ?? ''; }
        else if (l === 'tab' && n.localName === 'r') out += '\t';
        else if ((l === 'br' || l === 'cr') && n.localName === 'r') out += wAttr(c, 'type') === 'page' ? '' : '\n';
        else if (l === 'noBreakHyphen') out += '-';
        else if (l === 'instrText' || l === 'delInstrText' || l === 'pPr' || l === 'rPr') continue;
        else if ((l === 'del' || l === 'moveFrom') && !o.deleted) continue;
        else if ((l === 'ins' || l === 'moveTo') && o.inserted === false) continue;
        else walk(c);
      } else if (c.localName === 'Fallback') continue; // mc:Fallback repeats the content of mc:Choice
      else walk(c);
    }
  };
  walk(el);
  return out;
}

export interface StyleInfo { id: string; name: string; type: string; outline: number; basedOn: string; isDefault: boolean }
export async function styleInfo(pkg: Pkg): Promise<Map<string, StyleInfo>> {
  const out = new Map<string, StyleInfo>();
  const doc = await pkg.xml('word/styles.xml');
  if (!doc) return out;
  for (const s of els(doc, W, 'style')) {
    const id = wAttr(s, 'styleId') ?? '';
    const name = wAttr(kid(s, 'name'), 'val') ?? id;
    const lvl = wAttr(kid(kid(s, 'pPr'), 'outlineLvl'), 'val');
    const h = /^heading\s*(\d)$/i.exec(name);
    out.set(id, { id, name, type: wAttr(s, 'type') ?? '', outline: h ? +h[1] : lvl != null && +lvl < 9 ? +lvl + 1 : 0, basedOn: wAttr(kid(s, 'basedOn'), 'val') ?? '', isDefault: wAttr(s, 'default') === '1' || wAttr(s, 'default') === 'true' });
  }
  // A style based on a heading is a heading of the same level.
  for (const s of out.values()) { let b = s, guard = 0; while (!s.outline && b.basedOn && guard++ < 10) { b = out.get(b.basedOn) ?? { ...b, basedOn: '' }; if (b.outline) s.outline = b.outline; } }
  return out;
}
/** Heading level 1 to 9 of a paragraph, or 0. "Title" counts as level 1 when `title` is set. */
export function headingLevel(p: Element, styles: Map<string, StyleInfo>, title = false): number {
  const pPr = kid(p, 'pPr');
  const lvl = wAttr(kid(pPr, 'outlineLvl'), 'val');
  if (lvl != null && +lvl < 9) return +lvl + 1;
  const st = styles.get(wAttr(kid(pPr, 'pStyle'), 'val') ?? '');
  if (!st) return 0;
  if (st.outline) return st.outline;
  return title && /^title$/i.test(st.name) ? 1 : 0;
}

/** Top-level blocks of a container (paragraphs and tables), looking through content controls. */
export function blocksOf(container: Element): Element[] {
  const out: Element[] = [];
  for (const c of kids(container)) {
    if (c.namespaceURI !== W) { if (c.localName === 'AlternateContent') continue; continue; }
    if (c.localName === 'p' || c.localName === 'tbl') out.push(c);
    else if (c.localName === 'sdt') { const content = kid(c, 'sdtContent'); if (content) out.push(...blocksOf(content)); }
    else if (c.localName === 'customXml' || c.localName === 'ins' || c.localName === 'moveTo') out.push(...blocksOf(c));
  }
  return out;
}
export function tableRows(tbl: Element): Element[][] {
  const rows: Element[][] = [];
  const visit = (n: Element) => {
    for (const c of kids(n)) {
      if (c.localName === 'tr') rows.push(cellsOf(c));
      else if (c.localName === 'sdt') { const content = kid(c, 'sdtContent'); if (content) visit(content); }
      else if (c.localName === 'ins' || c.localName === 'customXml') visit(c);
    }
  };
  const cellsOf = (tr: Element): Element[] => {
    const out: Element[] = [];
    for (const c of kids(tr)) {
      if (c.localName === 'tc') out.push(c);
      else if (c.localName === 'sdt') { const content = kid(c, 'sdtContent'); if (content) out.push(...cellsOf(content)); }
    }
    return out;
  };
  visit(tbl);
  return rows;
}

export interface TextOptions { headers?: boolean; notes?: boolean; listMarks?: boolean; tables?: 'tabs' | 'lines' }
/** Plain text of a container: one line per paragraph, table rows as tab-separated lines. */
export function plainText(container: Element, o: TextOptions = {}): string[] {
  const lines: string[] = [];
  for (const b of blocksOf(container)) {
    if (b.localName === 'p') {
      const t = textOf(b);
      const listed = o.listMarks && kid(kid(b, 'pPr'), 'numPr') && t.trim();
      lines.push(listed ? `${'  '.repeat(Number(wAttr(kid(kid(kid(b, 'pPr'), 'numPr'), 'ilvl'), 'val')) || 0)}- ${t}` : t);
    } else {
      for (const row of tableRows(b)) {
        const cells = row.map((tc) => plainText(tc, o).filter((l) => l.trim()).join(o.tables === 'lines' ? '\n' : ' '));
        if (o.tables === 'lines') lines.push(...cells.filter(Boolean)); else lines.push(cells.join('\t'));
      }
      lines.push('');
    }
  }
  return lines;
}

/** Every non-empty paragraph of the body in reading order, including those inside tables. */
export function paragraphTexts(container: Element): string[] {
  const out: string[] = [];
  for (const b of blocksOf(container)) {
    if (b.localName === 'p') { const t = textOf(b).trim(); if (t) out.push(t); }
    else for (const row of tableRows(b)) for (const tc of row) out.push(...paragraphTexts(tc));
  }
  return out;
}

export async function docxText(pkg: Pkg, o: TextOptions = {}): Promise<string> {
  const doc = await pkg.need('word/document.xml');
  const sections: string[] = [];
  const story = async (path: string, rootName: string, label: string) => {
    const d = await pkg.xml(path);
    if (!d) return;
    // The story's own element (w:hdr or w:ftr); when the part wraps it, as a markup-compatibility block does, the first one.
    const root = d.documentElement.localName === rootName ? d.documentElement : els(d, W, rootName)[0] ?? d.documentElement;
    const lines = plainText(root, o);
    if (lines.some((l) => l.trim())) sections.push(`[${label}]\n${lines.join('\n').trim()}`);
  };
  if (o.headers) for (const p of pkg.paths(/^word\/header[^/]*\.xml$/)) await story(p, 'hdr', 'Header');
  sections.push(plainText(bodyOf(doc), o).join('\n').replace(/\n{3,}/g, '\n\n').trim());
  if (o.notes) for (const [path, tag, label] of [['word/footnotes.xml', 'footnote', 'Footnotes'], ['word/endnotes.xml', 'endnote', 'Endnotes']] as const) {
    const d = await pkg.xml(path);
    if (!d) continue;
    const notes = els(d, W, tag).filter((n) => !wAttr(n, 'type')).map((n, i) => `${i + 1}. ${plainText(n, o).join(' ').trim()}`).filter((s) => s.length > 3);
    if (notes.length) sections.push(`[${label}]\n${notes.join('\n')}`);
  }
  if (o.headers) for (const p of pkg.paths(/^word\/footer[^/]*\.xml$/)) await story(p, 'ftr', 'Footer');
  return sections.filter(Boolean).join('\n\n');
}

export interface Outline { level: number; text: string; index: number }
/** Headings of the body in order. `index` counts body paragraphs (including those in tables) from 0. */
export async function outlineOf(pkg: Pkg): Promise<Outline[]> {
  const doc = await pkg.need('word/document.xml');
  const styles = await styleInfo(pkg);
  const out: Outline[] = [];
  els(bodyOf(doc), W, 'p').forEach((p, index) => {
    const level = headingLevel(p, styles, true);
    const text = textOf(p).replace(/\s+/g, ' ').trim();
    if (level && text) out.push({ level, text, index });
  });
  return out;
}

export interface CommentRow { id: string; author: string; initials: string; date: string; text: string; anchor: string; replyTo: string; resolved: boolean }
export async function listComments(pkg: Pkg): Promise<CommentRow[]> {
  const cdoc = await pkg.xml('word/comments.xml');
  if (!cdoc) return [];
  const doc = await pkg.need('word/document.xml');
  // The text each comment is attached to: everything between its range start and end.
  const anchors = new Map<string, string>();
  const open = new Map<string, string>();
  const walk = (n: Element) => {
    for (const c of Array.from(n.children)) {
      if (c.namespaceURI === W && c.localName === 'commentRangeStart') open.set(wAttr(c, 'id') ?? '', '');
      else if (c.namespaceURI === W && c.localName === 'commentRangeEnd') { const id = wAttr(c, 'id') ?? ''; if (open.has(id)) { anchors.set(id, open.get(id)!); open.delete(id); } }
      else if (c.namespaceURI === W && (c.localName === 't' || c.localName === 'delText')) { const t = c.textContent ?? ''; for (const k of open.keys()) open.set(k, open.get(k)! + t); }
      else { if (c.namespaceURI === W && c.localName === 'p') for (const k of open.keys()) if (open.get(k)) open.set(k, open.get(k)! + ' '); walk(c); }
    }
  };
  walk(doc.documentElement);
  // commentsExtended links replies to their parent and records "resolved".
  const ext = await pkg.xml('word/commentsExtended.xml');
  const byPara = new Map<string, { parent: string; done: boolean }>();
  if (ext) for (const e of Array.from(ext.documentElement.children)) byPara.set(attr(e, 'paraId') ?? '', { parent: attr(e, 'paraIdParent') ?? '', done: attr(e, 'done') === '1' });
  const comments = els(cdoc, W, 'comment');
  const lastPara = (c: Element) => { const ps = els(c, W, 'p'); return ps.length ? attr(ps[ps.length - 1], 'paraId') ?? '' : ''; };
  const idByPara = new Map(comments.map((c) => [lastPara(c), wAttr(c, 'id') ?? '']));
  return comments.map((c) => {
    const id = wAttr(c, 'id') ?? '';
    const x = byPara.get(lastPara(c));
    return { id, author: wAttr(c, 'author') ?? '', initials: wAttr(c, 'initials') ?? '', date: wAttr(c, 'date') ?? '', text: els(c, W, 'p').map((p) => textOf(p)).join('\n').trim(), anchor: (anchors.get(id) ?? '').trim(), replyTo: x?.parent ? idByPara.get(x.parent) ?? '' : '', resolved: !!x?.done };
  });
}

export interface RevisionRow { type: string; author: string; date: string; text: string; part: string }
const PART_LABEL = (p: string) => (/header/.test(p) ? 'Header' : /footer/.test(p) ? 'Footer' : /footnotes/.test(p) ? 'Footnotes' : /endnotes/.test(p) ? 'Endnotes' : 'Body');
/** Tracked changes in the body, headers, footers and notes. */
export async function listRevisions(pkg: Pkg): Promise<RevisionRow[]> {
  const out: RevisionRow[] = [];
  const KIND: Record<string, string> = { ins: 'Insertion', del: 'Deletion', moveFrom: 'Moved from', moveTo: 'Moved to', rPrChange: 'Formatting', pPrChange: 'Paragraph formatting', sectPrChange: 'Section formatting', tblPrChange: 'Table formatting', tcPrChange: 'Cell formatting', trPrChange: 'Row formatting', tblGridChange: 'Table grid', numberingChange: 'Numbering', cellIns: 'Cell inserted', cellDel: 'Cell deleted', cellMerge: 'Cells merged' };
  for (const path of pkg.stories()) {
    const doc = await pkg.xml(path);
    if (!doc) continue;
    for (const el of Array.from(doc.getElementsByTagNameNS(W, '*'))) {
      const kind = KIND[el.localName];
      if (!kind || !el.hasAttributeNS(W, 'author') && !attr(el, 'author')) continue;
      const parent = (el.parentNode as Element)?.localName;
      let type = kind, text = '';
      if (el.localName === 'ins' || el.localName === 'del') {
        if (parent === 'rPr') { type = el.localName === 'ins' ? 'Paragraph break inserted' : 'Paragraph break deleted'; text = textOf(paraOf(el) ?? el, { deleted: true }).slice(0, 80); }
        else if (parent === 'trPr') { type = el.localName === 'ins' ? 'Row inserted' : 'Row deleted'; text = textOf(el.parentNode!.parentNode as Element, { deleted: true }).slice(0, 120); }
        else text = textOf(el, { deleted: true });
      } else if (el.localName === 'moveFrom' || el.localName === 'moveTo') text = textOf(el, { deleted: true });
      else if (el.localName === 'rPrChange') text = textOf(el.parentNode!.parentNode as Element, { deleted: true }).slice(0, 120);
      else { const p = paraOf(el); text = p ? textOf(p, { deleted: true }).slice(0, 120) : ''; }
      out.push({ type, author: wAttr(el, 'author') ?? '', date: wAttr(el, 'date') ?? '', text, part: PART_LABEL(path) });
    }
  }
  return out;
}

/** Word count the way word processors count: runs of letters and digits, with CJK characters counted one each. */
export function countWords(s: string): number {
  const cjk = s.match(/[぀-ヿ㐀-䶿一-鿿가-힯]/g)?.length ?? 0;
  const rest = s.replace(/[぀-ヿ㐀-䶿一-鿿가-힯]/g, ' ');
  return cjk + (rest.match(/[\p{L}\p{N}]+(?:['’\-.][\p{L}\p{N}]+)*/gu)?.length ?? 0);
}
