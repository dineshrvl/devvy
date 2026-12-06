/**
 * Edits to Word packages made on the XML itself, so everything that is not being changed
 * (styles, fonts, pictures, layout) stays exactly as it was.
 */
import { NS, attr, els, escXml, kid, kids, scrubProps } from './_ooxml';
import { Pkg, REL_TYPE, W, WRAP_NS, bodyOf, copyNamespaces, frag, paraOf, relativeTarget, styleInfo, headingLevel, textOf, wAttr, wEl } from './_word';
import { MM_TWIPS, PAGE_TWIPS, imageSize } from './_wordBuild';

// ---------------------------------------------------------------------------------------------
// Find and replace

export interface Hit { part: string; before: string; after: string; context: string }
const partLabel = (p: string) => (/header/.test(p) ? 'Header' : /footer/.test(p) ? 'Footer' : /footnotes/.test(p) ? 'Footnote' : /endnotes/.test(p) ? 'Endnote' : 'Body');

/** A search pattern from the user's options. Plain text is matched literally. */
export function buildPattern(find: string, o: { regex?: boolean; matchCase?: boolean; wholeWord?: boolean }): RegExp {
  let src = o.regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (o.wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
  try { return new RegExp(src, `gu${o.matchCase ? '' : 'i'}`); }
  catch (e) { throw new Error(`The search pattern is not a valid regular expression: ${(e as Error).message.replace(/^Invalid regular expression: /, '')}`); }
}
/** Expand $1, $<name>, $& and $$ in a replacement, as String.replace does. */
export function expand(to: string, m: RegExpMatchArray): string {
  return to.replace(/\$(\$|&|(\d{1,2})|<([^>]+)>)/g, (all, a, n, name) => (a === '$' ? '$' : a === '&' ? m[0] : n !== undefined ? (+n < m.length && +n > 0 ? m[+n] ?? '' : all) : m.groups?.[name] ?? ''));
}

/**
 * Replace text in every paragraph of a part. A match may start in one run and end in another:
 * the replacement goes into the run where the match starts, so it takes that run's formatting,
 * and every other run keeps its own.
 */
export function replaceInDoc(doc: Document, re: RegExp, to: string | null, o: { regex?: boolean; part?: string } = {}): Hit[] {
  const groups = new Map<Element, Element[]>();
  for (const t of els(doc, W, 't')) {
    const p = paraOf(t);
    if (!p) continue;
    (groups.get(p) ?? groups.set(p, []).get(p)!).push(t);
  }
  const hits: Hit[] = [];
  for (const nodes of groups.values()) {
    const texts = nodes.map((n) => n.textContent ?? '');
    const full = texts.join('');
    if (!full) continue;
    const matches = [...full.matchAll(re)].filter((m) => m[0].length > 0);
    if (!matches.length) continue;
    const starts: number[] = [], lens = texts.map((t) => t.length);
    texts.reduce((off, t, i) => { starts[i] = off; return off + t.length; }, 0);
    for (const m of matches) {
      const after = to == null ? m[0] : o.regex ? expand(to, m) : to;
      hits.push({ part: o.part ?? 'Body', before: m[0], after, context: `${full.slice(Math.max(0, m.index! - 30), m.index)}[${m[0]}]${full.slice(m.index! + m[0].length, m.index! + m[0].length + 30)}` });
    }
    if (to == null) continue;
    for (let k = matches.length - 1; k >= 0; k--) {
      const m = matches[k], s = m.index!, e = s + m[0].length;
      const repl = o.regex ? expand(to, m) : to;
      let first = true;
      for (let i = 0; i < nodes.length; i++) {
        const a = starts[i], b = a + lens[i];
        if (b <= s || a >= e) continue;
        const head = texts[i].slice(0, Math.max(0, s - a)), tail = texts[i].slice(Math.max(0, e - a));
        texts[i] = head + (first ? repl : '') + tail;
        first = false;
      }
    }
    nodes.forEach((n, i) => {
      if (n.textContent === texts[i]) return;
      n.textContent = texts[i];
      n.setAttribute('xml:space', 'preserve');
    });
  }
  return hits;
}

export async function findReplace(pkg: Pkg, re: RegExp, to: string | null, o: { regex?: boolean; body?: boolean; headers?: boolean; notes?: boolean }): Promise<Hit[]> {
  const hits: Hit[] = [];
  for (const path of pkg.stories({ body: o.body !== false, headers: o.headers, notes: o.notes })) {
    const doc = await pkg.xml(path);
    if (doc) hits.push(...replaceInDoc(doc, re, to, { regex: o.regex, part: partLabel(path) }));
  }
  return hits;
}

// ---------------------------------------------------------------------------------------------
// Tracked changes and comments

const unwrap = (el: Element) => { const parent = el.parentNode!; while (el.firstChild) parent.insertBefore(el.firstChild, el); parent.removeChild(el); };
const rename = (el: Element, name: string) => {
  const n = el.ownerDocument.createElementNS(W, `w:${name}`);
  for (const a of Array.from(el.attributes)) n.setAttributeNS(a.namespaceURI, a.name, a.value);
  while (el.firstChild) n.appendChild(el.firstChild);
  el.parentNode!.replaceChild(n, el);
  return n;
};
/** Join a paragraph with the one after it, as happens when its paragraph mark goes away. */
function joinNext(p: Element): void {
  let next = p.nextElementSibling;
  while (next && next.namespaceURI === W && /^(bookmarkStart|bookmarkEnd|proofErr|commentRangeStart|commentRangeEnd)$/.test(next.localName)) next = next.nextElementSibling;
  if (!next || next.localName !== 'p' || next.namespaceURI !== W) return;
  const hasContent = kids(p).some((c) => c.localName !== 'pPr');
  if (!hasContent) { p.remove(); return; }
  for (const c of Array.from(next.childNodes)) { if (c.nodeType === 1 && (c as Element).localName === 'pPr') continue; p.appendChild(c); }
  // A section break carried by the removed paragraph must survive.
  const sect = kid(kid(next, 'pPr'), 'sectPr');
  if (sect) { let pPr = kid(p, 'pPr'); if (!pPr) { pPr = wEl(p.ownerDocument, 'pPr'); p.insertBefore(pPr, p.firstChild); } pPr.appendChild(sect); }
  next.remove();
}

const CHANGE_MARKS = ['rPrChange', 'pPrChange', 'sectPrChange', 'tblPrChange', 'tcPrChange', 'trPrChange', 'tblGridChange', 'tblPrExChange', 'numberingChange'];
const MOVE_MARKS = ['moveFromRangeStart', 'moveFromRangeEnd', 'moveToRangeStart', 'moveToRangeEnd', 'customXmlInsRangeStart', 'customXmlInsRangeEnd', 'customXmlDelRangeStart', 'customXmlDelRangeEnd', 'customXmlMoveFromRangeStart', 'customXmlMoveFromRangeEnd', 'customXmlMoveToRangeStart', 'customXmlMoveToRangeEnd'];

/** Accept or reject every tracked change in one part. Returns how many changes were resolved. */
export function resolveRevisions(doc: Document, accept: boolean): number {
  let n = 0;
  const all = (name: string) => els(doc, W, name);
  // Formatting changes: accepting keeps the new formatting, rejecting restores the old one stored inside the mark.
  for (const name of CHANGE_MARKS) for (const mark of all(name)) {
    n++;
    const owner = mark.parentNode as Element;
    if (!accept && name !== 'numberingChange') {
      const old = kids(mark)[0];
      if (name === 'tblGridChange') { for (const c of kids(owner)) if (c !== mark) c.remove(); if (old) for (const c of Array.from(old.childNodes)) owner.appendChild(c); }
      else {
        // Section properties inside pPr and the tracked paragraph mark are not part of the formatting change.
        const keep = kids(owner).filter((c) => c === mark || (name === 'pPrChange' && (c.localName === 'sectPr' || c.localName === 'rPr')) || (name === 'sectPrChange' && /Reference$/.test(c.localName)));
        for (const c of kids(owner)) if (!keep.includes(c)) c.remove();
        const anchor = name === 'pPrChange' ? keep.find((c) => c !== mark) ?? mark : mark;
        if (old) for (const c of Array.from(old.childNodes)) owner.insertBefore(c, anchor);
      }
    }
    mark.remove();
  }
  for (const name of ['cellIns', 'cellDel', 'cellMerge']) for (const mark of all(name)) { n++; mark.remove(); }

  const joins: Element[] = [], rowsGone: Element[] = [];
  for (const [name, isInsert] of [['ins', true], ['del', false], ['moveTo', true], ['moveFrom', false]] as const) for (const el of all(name)) {
    if (!el.parentNode) continue;
    const parent = (el.parentNode as Element).localName;
    const keepContent = accept === isInsert;
    if (parent === 'rPr') {
      // The paragraph mark itself was inserted or deleted.
      n++;
      const p = paraOf(el);
      el.remove();
      if (!keepContent && p) joins.push(p);
    } else if (parent === 'trPr') {
      n++;
      const tr = el.parentNode!.parentNode as Element;
      el.remove();
      if (!keepContent) rowsGone.push(tr);
    } else {
      n++;
      if (keepContent) {
        for (const d of els(el, W, 'delText')) rename(d, 't').setAttribute('xml:space', 'preserve');
        for (const d of els(el, W, 'delInstrText')) rename(d, 'instrText');
        unwrap(el);
      } else el.remove();
    }
  }
  for (const tr of rowsGone) { const tbl = tr.parentNode as Element; tr.remove(); if (tbl && tbl.localName === 'tbl' && !kids(tbl, 'tr').length) tbl.remove(); }
  for (const p of joins) if (p.parentNode) joinNext(p);
  for (const name of MOVE_MARKS) for (const el of all(name)) el.remove();
  return n;
}
export async function resolveAllRevisions(pkg: Pkg, accept: boolean): Promise<number> {
  let n = 0;
  for (const path of pkg.stories()) { const doc = await pkg.xml(path); if (doc) n += resolveRevisions(doc, accept); }
  const settings = await pkg.xml('word/settings.xml');
  if (settings) els(settings, W, 'trackRevisions').forEach((e) => e.remove());
  return n;
}

const COMMENT_PARTS = /^word\/(comments|commentsExtended|commentsIds|commentsExtensible)\.xml$/;
/** Remove every comment: the comment parts, the highlighted ranges and the reference marks. */
export async function removeComments(pkg: Pkg): Promise<number> {
  const cdoc = await pkg.xml('word/comments.xml');
  const count = cdoc ? els(cdoc, W, 'comment').length : 0;
  for (const path of pkg.stories()) {
    const doc = await pkg.xml(path);
    if (!doc) continue;
    for (const name of ['commentRangeStart', 'commentRangeEnd']) els(doc, W, name).forEach((e) => e.remove());
    for (const ref of els(doc, W, 'commentReference')) {
      const run = ref.parentNode as Element;
      ref.remove();
      if (run.localName === 'r' && !kids(run).some((c) => c.localName !== 'rPr')) run.remove();
    }
  }
  for (const p of pkg.paths(COMMENT_PARTS)) await pkg.removePart(p);
  return count;
}

// ---------------------------------------------------------------------------------------------
// Personal metadata

export interface ScrubResult { fields: string[]; authors: number; rsids: number; removedComments: number; resolved: number }
export async function removeMetadata(pkg: Pkg, o: { authors?: boolean; comments?: boolean; accept?: boolean } = {}): Promise<ScrubResult> {
  const out: ScrubResult = { fields: await scrubProps(pkg.zip), authors: 0, rsids: 0, removedComments: 0, resolved: 0 };
  if (o.accept) out.resolved = await resolveAllRevisions(pkg, true);
  if (o.comments) out.removedComments = await removeComments(pkg);
  const names = new Set<string>();
  for (const path of [...pkg.stories(), ...pkg.paths(/^word\/comments\.xml$/)]) {
    const doc = await pkg.xml(path);
    if (!doc) continue;
    for (const el of Array.from(doc.getElementsByTagNameNS('*', '*'))) {
      // Revision save ids (rsid) tie edits to editing sessions.
      for (const a of Array.from(el.attributes)) if (a.namespaceURI === W && /^rsid/.test(a.localName)) { el.removeAttributeNode(a); out.rsids++; }
      if (o.authors !== false && el.namespaceURI === W && el.hasAttributeNS(W, 'author')) {
        names.add(el.getAttributeNS(W, 'author') ?? '');
        el.setAttributeNS(W, 'w:author', 'Author');
        if (el.hasAttributeNS(W, 'initials')) el.setAttributeNS(W, 'w:initials', 'A');
        el.removeAttributeNS(W, 'date');
        for (const a of Array.from(el.attributes)) if (a.localName === 'dateUtc') el.removeAttributeNode(a);
      }
    }
  }
  out.authors = [...names].filter(Boolean).length;
  const settings = await pkg.xml('word/settings.xml');
  if (settings) {
    for (const e of els(settings, W, 'rsids')) { out.rsids += kids(e).length; e.remove(); }
    // The attached template is stored as a path that usually contains a user name.
    if (els(settings, W, 'attachedTemplate').length) { els(settings, W, 'attachedTemplate').forEach((e) => e.remove()); out.fields.push('attached template path'); }
    for (const r of await pkg.relList('word/settings.xml')) if (/attachedTemplate$/.test(r.type)) r.el.remove();
    for (const name of ['documentId', 'docId']) for (const e of Array.from(settings.getElementsByTagNameNS('*', name))) e.remove();
  }
  if (pkg.has('word/people.xml')) { await pkg.removePart('word/people.xml'); out.fields.push('list of people'); }
  // The package properties were written straight to the zip by scrubProps; nothing cached refers to them.
  return out;
}

// ---------------------------------------------------------------------------------------------
// Sections, headers, footers, page setup

const SECT_ORDER = ['headerReference', 'footerReference', 'endnotePr', 'footnotePr', 'type', 'pgSz', 'pgMar', 'paperSrc', 'pgBorders', 'lnNumType', 'pgNumType', 'cols', 'formProt', 'vAlign', 'noEndnote', 'titlePg', 'textDirection', 'bidi', 'rtlGutter', 'docGrid', 'printerSettings', 'sectPrChange'];
export function putOrdered(sect: Element, el: Element): void {
  const rank = SECT_ORDER.indexOf(el.localName);
  const before = kids(sect).find((c) => SECT_ORDER.indexOf(c.localName) > rank);
  sect.insertBefore(el, before ?? null);
}
/** Every section's properties in document order; the last one belongs to the body. A document without one gets Word's default. */
export function sections(doc: Document): Element[] {
  const body = bodyOf(doc);
  let last = kids(body, 'sectPr')[0];
  if (!last) {
    last = wEl(doc, 'sectPr');
    last.appendChild(wEl(doc, 'pgSz', { w: 12240, h: 15840 }));
    last.appendChild(wEl(doc, 'pgMar', { top: 1440, right: 1440, bottom: 1440, left: 1440, header: 720, footer: 720, gutter: 0 }));
    body.appendChild(last);
  }
  return els(doc, W, 'sectPr').filter((s) => (s.parentNode as Element).localName !== 'sectPrChange');
}
export interface PageBox { width: number; height: number; left: number; right: number; top: number; bottom: number }
export function pageBox(sect: Element): PageBox {
  const sz = kid(sect, 'pgSz'), mar = kid(sect, 'pgMar');
  const n = (el: Element | null, a: string, d: number) => { const v = Number(wAttr(el, a)); return isFinite(v) && wAttr(el, a) != null ? v : d; };
  return { width: n(sz, 'w', 12240), height: n(sz, 'h', 15840), left: n(mar, 'left', 1440), right: n(mar, 'right', 1440), top: n(mar, 'top', 1440), bottom: n(mar, 'bottom', 1440) };
}

export interface PageSetup { size?: string; widthMm?: number; heightMm?: number; orientation?: 'keep' | 'portrait' | 'landscape'; top?: number | null; right?: number | null; bottom?: number | null; left?: number | null }
/** Change page size, orientation and margins (millimetres) of every section. Returns the number of sections changed. */
export function setPageSetup(doc: Document, o: PageSetup): number {
  const list = sections(doc);
  for (const sect of list) {
    let sz = kid(sect, 'pgSz');
    if (!sz) { sz = wEl(doc, 'pgSz', { w: 12240, h: 15840 }); putOrdered(sect, sz); }
    let w = Number(wAttr(sz, 'w')) || 12240, h = Number(wAttr(sz, 'h')) || 15840;
    const wasLandscape = w > h;
    if (o.size && o.size !== 'keep') {
      const dims: [number, number] | undefined = o.size === 'custom' ? (o.widthMm && o.heightMm ? [Math.round(o.widthMm * MM_TWIPS), Math.round(o.heightMm * MM_TWIPS)] : undefined) : PAGE_TWIPS[o.size];
      if (!dims) throw new Error('Enter a width and a height for the custom page size.');
      [w, h] = dims;
      if (o.size !== 'custom' && wasLandscape && (o.orientation ?? 'keep') === 'keep') [w, h] = [h, w];
    }
    const want = o.orientation ?? 'keep';
    if ((want === 'landscape' && h > w) || (want === 'portrait' && w > h)) [w, h] = [h, w];
    sz.setAttributeNS(W, 'w:w', String(w)); sz.setAttributeNS(W, 'w:h', String(h));
    if (w > h) sz.setAttributeNS(W, 'w:orient', 'landscape'); else sz.removeAttributeNS(W, 'orient');
    let mar = kid(sect, 'pgMar');
    if (!mar) { mar = wEl(doc, 'pgMar', { top: 1440, right: 1440, bottom: 1440, left: 1440, header: 720, footer: 720, gutter: 0 }); putOrdered(sect, mar); }
    for (const side of ['top', 'right', 'bottom', 'left'] as const) { const v = o[side]; if (v != null && isFinite(v)) mar.setAttributeNS(W, `w:${side}`, String(Math.round(Math.max(0, v) * MM_TWIPS))); }
  }
  return list.length;
}

const HDR_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml';
const FTR_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml';
const DOC = 'word/document.xml';

async function newHeaderFooter(pkg: Pkg, kind: 'header' | 'footer', inner: string): Promise<string> {
  const path = pkg.freePath(`word/${kind}`, '.xml');
  const root = kind === 'header' ? 'hdr' : 'ftr';
  pkg.setXml(path, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:${root} ${WRAP_NS}>${inner || '<w:p/>'}</w:${root}>`);
  await pkg.ensureOverride(path, kind === 'header' ? HDR_TYPE : FTR_TYPE);
  return pkg.addRel(DOC, kind, path);
}
function setRef(doc: Document, sect: Element, kind: 'header' | 'footer', type: string, rid: string): void {
  for (const c of kids(sect, `${kind}Reference`)) if (wAttr(c, 'type') === type) c.remove();
  const ref = wEl(doc, `${kind}Reference`, { type });
  ref.setAttributeNS(NS.r, 'r:id', rid);
  putOrdered(sect, ref);
}
/** Header or footer parts in use, by walking the section references. */
async function partsInUse(pkg: Pkg, doc: Document, kind: 'header' | 'footer'): Promise<string[]> {
  const rels = await pkg.relList(DOC);
  const out = new Set<string>();
  for (const sect of sections(doc)) for (const ref of kids(sect, `${kind}Reference`)) {
    const t = rels.find((r) => r.id === ref.getAttributeNS(NS.r, 'id'))?.target;
    if (t && pkg.has(t)) out.add(t);
  }
  return [...out];
}

export interface Vars { date?: string; title?: string; filename?: string }
const field = (instr: string, rPr: string, shown: string) => `<w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPr}<w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPr}<w:t>${shown}</w:t></w:r><w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`;
/** Runs for a line of header or footer text. {page} and {pages} become live Word fields. */
export function fieldRuns(text: string, rPr: string, vars: Vars = {}): string {
  return text.split(/(\{(?:page|pages|date|title|filename)\})/i).map((part) => {
    const key = /^\{(\w+)\}$/.exec(part)?.[1]?.toLowerCase();
    if (key === 'page') return field('PAGE', rPr, '1');
    if (key === 'pages') return field('NUMPAGES', rPr, '1');
    const t = key === 'date' ? vars.date ?? '' : key === 'title' ? vars.title ?? '' : key === 'filename' ? vars.filename ?? '' : part;
    return t ? `<w:r>${rPr}<w:t xml:space="preserve">${escXml(t)}</w:t></w:r>` : '';
  }).join('');
}
function zoneParagraph(zones: [string, string, string], box: PageBox, rPr: string, vars: Vars): string {
  if (!zones.some((z) => z.trim())) return '';
  const width = box.width - box.left - box.right;
  const tab = `<w:r>${rPr}<w:tab/></w:r>`;
  return `<w:p><w:pPr><w:tabs><w:tab w:val="clear" w:pos="4680"/><w:tab w:val="clear" w:pos="9360"/><w:tab w:val="center" w:pos="${Math.round(width / 2)}"/><w:tab w:val="right" w:pos="${width}"/></w:tabs><w:spacing w:before="0" w:after="0"/></w:pPr>${fieldRuns(zones[0], rPr, vars)}${zones[1] || zones[2] ? tab + fieldRuns(zones[1], rPr, vars) : ''}${zones[2] ? tab + fieldRuns(zones[2], rPr, vars) : ''}</w:p>`;
}

export interface HeaderFooterOptions { header: [string, string, string]; footer: [string, string, string]; mode: 'replace' | 'append'; skipFirst?: boolean; sizePt?: number; color?: string; font?: string; vars?: Vars }
/** Put text and page numbers in the header and footer of every section. */
export async function setHeaderFooter(pkg: Pkg, o: HeaderFooterOptions): Promise<{ header: boolean; footer: boolean }> {
  const doc = await pkg.need(DOC);
  const list = sections(doc);
  const box = pageBox(list[0]);
  const color = (o.color ?? '').replace('#', '').toUpperCase();
  const rPr = `<w:rPr>${o.font ? `<w:rFonts w:ascii="${escXml(o.font)}" w:hAnsi="${escXml(o.font)}" w:cs="${escXml(o.font)}"/>` : ''}${/^[0-9A-F]{6}$/.test(color) ? `<w:color w:val="${color}"/>` : ''}${o.sizePt ? `<w:sz w:val="${Math.round(o.sizePt * 2)}"/><w:szCs w:val="${Math.round(o.sizePt * 2)}"/>` : ''}</w:rPr>`;
  const done = { header: false, footer: false };
  for (const kind of ['header', 'footer'] as const) {
    const para = zoneParagraph(o[kind], box, rPr, o.vars ?? {});
    if (!para) continue;
    done[kind] = true;
    const hasDefault = kids(list[0], `${kind}Reference`).some((r) => wAttr(r, 'type') === 'default');
    if (o.mode === 'append') {
      for (const part of await partsInUse(pkg, doc, kind)) { const d = await pkg.need(part); for (const n of frag(d, para)) d.documentElement.appendChild(n); }
      if (!hasDefault) setRef(doc, list[0], kind, 'default', await newHeaderFooter(pkg, kind, para));
      continue;
    }
    for (const sect of list) kids(sect, `${kind}Reference`).forEach((r) => r.remove());
    const rid = await newHeaderFooter(pkg, kind, para);
    // The same part serves odd, even and first pages so the text shows whatever the document's settings are.
    setRef(doc, list[0], kind, 'default', rid);
    setRef(doc, list[0], kind, 'even', rid);
    setRef(doc, list[0], kind, 'first', o.skipFirst ? await newHeaderFooter(pkg, kind, '') : rid);
  }
  if (o.skipFirst && (done.header || done.footer) && !kid(list[0], 'titlePg')) putOrdered(list[0], wEl(doc, 'titlePg'));
  return done;
}

// ---------------------------------------------------------------------------------------------
// Watermarks

const SHAPETYPE = `<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas><v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>`;

export interface TextMark { text: string; font?: string; color?: string; opacity?: number; diagonal?: boolean; sizePt?: number }
/** The header paragraph Word itself writes for Design > Watermark: a WordArt shape behind the text, centred on the page. */
export function textWatermarkXml(o: TextMark, box: PageBox, n = 1): string {
  const usableW = (box.width - box.left - box.right) / 20, usableH = (box.height - box.top - box.bottom) / 20;
  const font = o.font || 'Calibri';
  // WordArt stretches the text to its box, so the box is sized from the text: about 0.55 em per character.
  const len = Math.max(1, o.text.length);
  const limit = o.diagonal !== false ? Math.min(usableW, usableH) * 1.25 : usableW;
  let h = o.sizePt && o.sizePt > 0 ? o.sizePt : Math.min(limit / (len * 0.55), usableH * 0.3);
  let w = len * h * 0.55;
  if (w > limit) { h = (h * limit) / w; w = limit; }
  const color = /^#?[0-9a-f]{6}$/i.test(o.color ?? '') ? `#${o.color!.replace('#', '')}` : '#C0C0C0';
  const opacity = Math.min(1, Math.max(0.05, o.opacity ?? 0.5));
  const style = `position:absolute;margin-left:0;margin-top:0;width:${w.toFixed(1)}pt;height:${h.toFixed(1)}pt;${o.diagonal !== false ? 'rotation:315;' : ''}z-index:-251658752;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin`;
  return `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:rPr><w:noProof/></w:rPr><w:pict>${SHAPETYPE}<v:shape id="PowerPlusWaterMarkObject${n}" o:spid="_x0000_s${2048 + n}" type="#_x0000_t136" style="${style}" o:allowincell="f" fillcolor="${color}" stroked="f"><v:fill opacity="${opacity}"/><v:textpath style="font-family:&quot;${escXml(font)}&quot;;font-size:1pt" string="${escXml(o.text)}"/><w10:wrap anchorx="margin" anchory="margin"/></v:shape></w:pict></w:r></w:p>`;
}
export interface ImageMark { bytes: Uint8Array; widthPct: number; opacity: number }
function imageWatermarkXml(rid: string, cx: number, cy: number, opacity: number, n: number): string {
  const alpha = Math.round(Math.min(1, Math.max(0.05, opacity)) * 100000);
  return `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:rPr><w:noProof/></w:rPr><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240" behindDoc="1" locked="0" layoutInCell="0" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH><wp:positionV relativeFrom="margin"><wp:align>center</wp:align></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${9000 + n}" name="Watermark ${n}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="${NS.pic}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${9000 + n}" name="Watermark"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"><a:alphaModFix amt="${alpha}"/></a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
}

/** Remove watermarks this tool or Word added earlier. */
async function clearWatermarks(pkg: Pkg, doc: Document): Promise<number> {
  let n = 0;
  for (const part of await partsInUse(pkg, doc, 'header')) {
    const d = await pkg.need(part);
    for (const shape of Array.from(d.getElementsByTagNameNS(NS.v, 'shape'))) if (/WaterMark/i.test(shape.getAttribute('id') ?? '')) { paraOf(shape)?.remove(); n++; }
    for (const pr of Array.from(d.getElementsByTagNameNS(NS.wp, 'docPr'))) if (/^Watermark/i.test(pr.getAttribute('name') ?? '')) { paraOf(pr)?.remove(); n++; }
    if (!d.documentElement.children.length) d.documentElement.appendChild(wEl(d, 'p'));
  }
  return n;
}

/** Add a text or picture watermark behind the text of every page, the way Word stores one: in the headers. */
export async function addWatermark(pkg: Pkg, mark: { text?: TextMark; image?: ImageMark; replace?: boolean }): Promise<{ headers: number; replaced: number }> {
  const doc = await pkg.need(DOC);
  const list = sections(doc);
  const replaced = mark.replace === false ? 0 : await clearWatermarks(pkg, doc);
  // Every section needs a header to carry the mark; one without inherits from the section before it.
  if (!kids(list[0], 'headerReference').some((r) => wAttr(r, 'type') === 'default')) setRef(doc, list[0], 'header', 'default', await newHeaderFooter(pkg, 'header', ''));
  if (kid(list[0], 'titlePg') && !kids(list[0], 'headerReference').some((r) => wAttr(r, 'type') === 'first')) setRef(doc, list[0], 'header', 'first', await newHeaderFooter(pkg, 'header', ''));
  const parts = await partsInUse(pkg, doc, 'header');
  const box = pageBox(list[0]);
  let n = 0;
  for (const part of parts) {
    n++;
    const d = await pkg.need(part);
    let xml: string;
    if (mark.image) {
      const info = imageSize(mark.image.bytes);
      if (!info || !info.width || !info.height) throw new Error('The watermark picture must be a PNG, JPEG or GIF image.');
      const ext = info.type === 'jpg' ? 'jpeg' : info.type;
      const media = pkg.freePath('word/media/watermark', `.${ext}`);
      pkg.zip.file(media, mark.image.bytes);
      await pkg.ensureDefault(ext, `image/${ext}`);
      const rid = await pkg.addRel(part, 'image', media);
      const cx = Math.round(((box.width - box.left - box.right) * 635 * Math.min(200, Math.max(5, mark.image.widthPct))) / 100);
      xml = imageWatermarkXml(rid, cx, Math.round((cx * info.height) / info.width), mark.image.opacity, n);
    } else if (mark.text?.text.trim()) xml = textWatermarkXml(mark.text, box, n);
    else throw new Error('Enter the watermark text or choose a picture.');
    for (const node of frag(d, xml)) d.documentElement.appendChild(node);
  }
  return { headers: n, replaced };
}

// ---------------------------------------------------------------------------------------------
// Split

export interface Piece { name: string; blocks: Element[] }
/** Cut the body into pieces. Returns the pieces as lists of the body's own child elements. */
export async function planSplit(pkg: Pkg, how: 'heading' | 'page' | 'section' | 'rendered', level = 1): Promise<Piece[]> {
  const doc = await pkg.need(DOC);
  const body = bodyOf(doc);
  const styles = how === 'heading' ? await styleInfo(pkg) : new Map();
  const blocks = kids(body).filter((c) => !(c.localName === 'sectPr' && c.namespaceURI === W));
  const pieces: Piece[] = [];
  let cur: Element[] = [], name = '';
  const cut = () => { if (cur.some((b) => textOf(b).trim() || b.getElementsByTagNameNS(NS.a, 'blip').length || b.localName === 'tbl')) pieces.push({ name, blocks: cur }); else if (pieces.length && cur.length) pieces[pieces.length - 1].blocks.push(...cur); cur = []; name = ''; };
  const hasPageBreak = (b: Element) => els(b, W, 'br').some((br) => wAttr(br, 'type') === 'page');
  for (const b of blocks) {
    const isP = b.localName === 'p' && b.namespaceURI === W;
    const pPr = isP ? kid(b, 'pPr') : null;
    if (how === 'heading') {
      const lvl = isP ? headingLevel(b, styles, true) : 0;
      if (lvl && lvl <= level && textOf(b).trim()) { cut(); name = textOf(b).replace(/\s+/g, ' ').trim(); }
      cur.push(b);
    } else if (how === 'page') {
      const before = pPr && kid(pPr, 'pageBreakBefore') && wAttr(kid(pPr, 'pageBreakBefore'), 'val') !== '0' && wAttr(kid(pPr, 'pageBreakBefore'), 'val') !== 'false';
      if (before) cut();
      // A paragraph that is nothing but a page break belongs to neither side.
      if (isP && hasPageBreak(b)) { if (textOf(b).trim()) cur.push(b); cut(); }
      else { cur.push(b); if (pPr && kid(pPr, 'sectPr') && (wAttr(kid(kid(pPr, 'sectPr'), 'type'), 'val') ?? 'nextPage') !== 'continuous') cut(); }
    } else if (how === 'section') {
      cur.push(b);
      if (pPr && kid(pPr, 'sectPr')) cut();
    } else {
      if (b.getElementsByTagNameNS(W, 'lastRenderedPageBreak').length || (isP && hasPageBreak(b))) cut();
      cur.push(b);
    }
  }
  cut();
  return pieces;
}

/** Build one document per piece from the same source bytes. Pictures a piece does not use are left out of it. */
export async function splitDocx(src: Uint8Array, how: 'heading' | 'page' | 'section' | 'rendered', level = 1): Promise<{ name: string; blob: Blob; paragraphs: number }[]> {
  const plan = await planSplit(await Pkg.open(src), how, level);
  const out: { name: string; blob: Blob; paragraphs: number }[] = [];
  for (let i = 0; i < plan.length; i++) {
    const pkg = await Pkg.open(src);
    const doc = await pkg.need(DOC);
    const body = bodyOf(doc);
    const all = kids(body).filter((c) => !(c.localName === 'sectPr' && c.namespaceURI === W));
    // The same split on a fresh copy gives the same pieces, so positions identify the blocks to keep.
    const fresh = await planSplit(pkg, how, level);
    const keep = new Set(fresh[i].blocks);
    // The piece takes the page setup of the section it came from: the next section break at or after its end, else the body's.
    const last = fresh[i].blocks[fresh[i].blocks.length - 1];
    let sect: Element | null = null;
    for (let k = all.indexOf(last); k >= 0 && k < all.length && !sect; k++) sect = kid(kid(all[k], 'pPr'), 'sectPr');
    if (sect) {
      const own = paraOf(sect) === last;
      kids(body, 'sectPr').forEach((f) => f.remove());
      body.appendChild(own ? sect : sect.cloneNode(true));
      if (own && !kids(last).some((c) => c.localName !== 'pPr')) keep.delete(last);
    }
    for (const b of all) if (!keep.has(b)) b.remove();
    // Drop picture relationships the piece no longer uses, then media nothing points at.
    const used = new Set<string>();
    for (const el of Array.from(doc.getElementsByTagNameNS('*', '*'))) for (const a of Array.from(el.attributes)) if (a.namespaceURI === NS.r) used.add(a.value);
    for (const r of await pkg.relList(DOC)) if (/\/image$/.test(r.type) && !used.has(r.id)) r.el.remove();
    const targets = new Set<string>();
    for (const rp of pkg.paths(/(^|\/)_rels\/[^/]+\.rels$/)) { const owner = rp.replace(/_rels\/([^/]+)\.rels$/, '$1'); for (const r of await pkg.relList(owner === '.rels' ? '' : owner)) if (!r.external) targets.add(r.target); }
    for (const m of pkg.paths(/^word\/media\//)) if (!targets.has(m)) pkg.zip.remove(m);
    out.push({ name: plan[i].name, blob: await pkg.save(), paragraphs: fresh[i].blocks.length });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Merge

export interface MergeOptions { separator: 'section' | 'page' | 'none'; styles: 'keep' | 'first' }
export interface MergeReport { documents: number; stylesAdded: number; stylesRenamed: number; lists: number; parts: number; notes: number; commentsDropped: number }
const SKIP_RELS = /\/(styles|numbering|settings|theme|fontTable|webSettings|footnotes|endnotes|comments|commentsExtended|commentsIds|commentsExtensible|people|customXml|glossaryDocument|stylesWithEffects)$/;
const canon = (el: Element) => { const c = el.cloneNode(true) as Element; for (const e of [c, ...Array.from(c.getElementsByTagNameNS('*', '*'))]) for (const a of Array.from(e.attributes)) if (/^rsid/.test(a.localName)) e.removeAttributeNode(a); return new XMLSerializer().serializeToString(c); };

/**
 * Join documents into the first one. Styles that differ between documents are kept under new names,
 * list numbering restarts per document, pictures, charts, headers and footers are carried over.
 */
export async function mergeDocx(files: (Blob | Uint8Array)[], o: MergeOptions): Promise<{ blob: Blob; report: MergeReport }> {
  if (files.length < 2) throw new Error('Add at least two documents to merge.');
  const A = await Pkg.open(files[0]);
  const aDoc = await A.need(DOC), aBody = bodyOf(aDoc);
  const report: MergeReport = { documents: files.length, stylesAdded: 0, stylesRenamed: 0, lists: 0, parts: 0, notes: 0, commentsDropped: 0 };
  sections(aDoc);
  let blank: Record<string, string> = {};

  for (let n = 1; n < files.length; n++) {
    const B = await Pkg.open(files[n]);
    const bDoc = await B.need(DOC), bBody = bodyOf(bDoc);
    const tag = `m${n + 1}`;
    copyNamespaces(bDoc.documentElement, aDoc.documentElement);
    const ig = bDoc.documentElement.getAttributeNS('http://schemas.openxmlformats.org/markup-compatibility/2006', 'Ignorable');
    if (ig) { const cur = aDoc.documentElement.getAttributeNS('http://schemas.openxmlformats.org/markup-compatibility/2006', 'Ignorable') ?? ''; aDoc.documentElement.setAttributeNS('http://schemas.openxmlformats.org/markup-compatibility/2006', 'mc:Ignorable', [...new Set(`${cur} ${ig}`.trim().split(/\s+/))].join(' ')); }

    // Comments of appended documents are not carried over.
    for (const name of ['commentRangeStart', 'commentRangeEnd']) els(bBody, W, name).forEach((e) => e.remove());
    for (const ref of els(bBody, W, 'commentReference')) { report.commentsDropped++; const run = ref.parentNode as Element; ref.remove(); if (run.localName === 'r' && !kids(run).some((c) => c.localName !== 'rPr')) run.remove(); }

    if (o.separator !== 'section') {
      for (const s of els(bBody, W, 'sectPr')) s.remove();
    }

    // --- styles
    const styleMap = new Map<string, string>();
    const aStyles = await A.xml('word/styles.xml'), bStyles = await B.xml('word/styles.xml');
    const added: Element[] = [];
    let defaultPara = '';
    if (aStyles && bStyles) {
      const have = new Map(els(aStyles, W, 'style').map((s) => [wAttr(s, 'styleId') ?? '', s]));
      const defaultsDiffer = o.styles === 'keep' && canon(els(aStyles, W, 'docDefaults')[0] ?? aStyles.createElement('x')) !== canon(els(bStyles, W, 'docDefaults')[0] ?? bStyles.createElement('x'));
      for (const s of els(bStyles, W, 'style')) {
        const id = wAttr(s, 'styleId') ?? '';
        const isDefault = wAttr(s, 'default') === '1' || wAttr(s, 'default') === 'true';
        const mine = have.get(id);
        const forced = defaultsDiffer && isDefault && wAttr(s, 'type') === 'paragraph';
        if (mine && !forced && (o.styles === 'first' || canon(mine) === canon(s))) continue;
        const copy = aStyles.importNode(s, true) as Element;
        copy.removeAttributeNS(W, 'default');
        if (mine) {
          const newId = `${id}${tag}`;
          copy.setAttributeNS(W, 'w:styleId', newId);
          const nm = kid(copy, 'name');
          if (nm) nm.setAttributeNS(W, 'w:val', `${wAttr(nm, 'val')} (${n + 1})`);
          styleMap.set(id, newId);
          report.stylesRenamed++;
          if (isDefault && wAttr(s, 'type') === 'paragraph') defaultPara = newId;
          if (forced) {
            // The document-wide defaults of this file (font, size, spacing) move into its renamed base style.
            const dd = els(bStyles, W, 'docDefaults')[0];
            for (const [holder, prop] of [['rPrDefault', 'rPr'], ['pPrDefault', 'pPr']] as const) {
              const src = kid(kid(dd, holder), prop);
              if (!src) continue;
              let dst = kid(copy, prop);
              if (!dst) { dst = wEl(aStyles, prop); if (prop === 'pPr') copy.insertBefore(dst, kid(copy, 'rPr')); else copy.appendChild(dst); }
              for (const c of kids(src)) if (!kid(dst, c.localName)) dst.appendChild(aStyles.importNode(c, true));
            }
          }
        } else report.stylesAdded++;
        aStyles.documentElement.appendChild(copy);
        added.push(copy);
      }
      for (const copy of added) for (const ref of ['basedOn', 'next', 'link']) { const e = kid(copy, ref); const v = wAttr(e, 'val'); if (e && v && styleMap.has(v)) e.setAttributeNS(W, 'w:val', styleMap.get(v)!); }
    }
    const restyle = (root: Element) => {
      if (!styleMap.size) return;
      for (const name of ['pStyle', 'rStyle', 'tblStyle']) for (const e of els(root, W, name)) { const v = wAttr(e, 'val'); if (v && styleMap.has(v)) e.setAttributeNS(W, 'w:val', styleMap.get(v)!); }
      if (defaultPara) for (const p of els(root, W, 'p')) {
        let pPr = kid(p, 'pPr');
        if (pPr && kid(pPr, 'pStyle')) continue;
        if (!pPr) { pPr = wEl(p.ownerDocument, 'pPr'); p.insertBefore(pPr, p.firstChild); }
        pPr.insertBefore(wEl(p.ownerDocument, 'pStyle', { val: defaultPara }), pPr.firstChild);
      }
    };
    restyle(bBody);

    // --- numbering
    const bNum = await B.xml('word/numbering.xml');
    if (bNum && els(bNum, W, 'num').length) {
      let aNum = await A.xml('word/numbering.xml');
      if (!aNum) {
        aNum = A.setXml('word/numbering.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering xmlns:w="${W}"></w:numbering>`);
        await A.ensureOverride('word/numbering.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml');
        await A.addRel(DOC, 'numbering', 'word/numbering.xml');
      }
      copyNamespaces(bNum.documentElement, aNum.documentElement);
      const max = (name: string, a: string) => Math.max(0, ...els(aNum!, W, name).map((e) => Number(wAttr(e, a)) || 0));
      const offA = max('abstractNum', 'abstractNumId') + 1, offN = max('num', 'numId');
      const firstNum = kids(aNum.documentElement, 'num')[0] ?? kids(aNum.documentElement, 'numIdMacAtCleanup')[0] ?? null;
      for (const an of els(bNum, W, 'abstractNum')) {
        const c = aNum.importNode(an, true) as Element;
        c.setAttributeNS(W, 'w:abstractNumId', String((Number(wAttr(an, 'abstractNumId')) || 0) + offA));
        // Word treats lists with the same nsid as one list; a fresh one keeps numbering separate.
        kids(c, 'nsid').forEach((e) => e.setAttributeNS(W, 'w:val', (0x10000000 + Math.floor(Math.random() * 0x6fffffff)).toString(16).toUpperCase().padStart(8, '0')));
        for (const name of ['pStyle', 'styleLink', 'numStyleLink']) for (const e of els(c, W, name)) { const v = wAttr(e, 'val'); if (v && styleMap.has(v)) e.setAttributeNS(W, 'w:val', styleMap.get(v)!); }
        aNum.documentElement.insertBefore(c, firstNum);
      }
      const tail = kids(aNum.documentElement, 'numIdMacAtCleanup')[0] ?? null;
      for (const num of els(bNum, W, 'num')) {
        const c = aNum.importNode(num, true) as Element;
        c.setAttributeNS(W, 'w:numId', String((Number(wAttr(num, 'numId')) || 0) + offN));
        const ref = kid(c, 'abstractNumId');
        if (ref) ref.setAttributeNS(W, 'w:val', String((Number(wAttr(ref, 'val')) || 0) + offA));
        aNum.documentElement.insertBefore(c, tail);
        report.lists++;
      }
      const renum = (root: Element) => { for (const e of els(root, W, 'numId')) { const v = Number(wAttr(e, 'val')); if (v > 0) e.setAttributeNS(W, 'w:val', String(v + offN)); } };
      // A list that gets its numbering from a style shared with the first document would carry on that
      // document's count, so such paragraphs are given this document's own list directly.
      const byStyle = new Map<string, Element>();
      if (bStyles) for (const st of els(bStyles, W, 'style')) { const npr = kid(kid(st, 'pPr'), 'numPr'); if (npr && Number(wAttr(kid(npr, 'numId'), 'val')) > 0) byStyle.set(wAttr(st, 'styleId') ?? '', npr); }
      for (const p of els(bBody, W, 'p')) {
        const pPr = kid(p, 'pPr'), sid = wAttr(kid(pPr, 'pStyle'), 'val');
        const npr = sid ? byStyle.get(sid) : undefined;
        if (!pPr || !npr || kid(pPr, 'numPr')) continue;
        const c = bDoc.importNode(npr, true) as Element;
        if (!kid(c, 'ilvl')) c.insertBefore(wEl(bDoc, 'ilvl', { val: 0 }), c.firstChild);
        const lead = kids(pPr).filter((e) => ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl'].includes(e.localName));
        pPr.insertBefore(c, lead[lead.length - 1].nextSibling);
      }
      renum(bBody);
      added.forEach(renum);
    }

    // --- parts: pictures, charts, embedded objects, headers and footers
    const copied = new Map<string, string>();
    const copyPart = async (path: string): Promise<string> => {
      const hit = copied.get(path);
      if (hit) return hit;
      const i = path.lastIndexOf('/');
      let target = `${path.slice(0, i + 1)}${tag}_${path.slice(i + 1)}`;
      while (A.has(target)) target = target.replace(/(\.[^.]*)?$/, `_$1`).replace(/_\./, '_.');
      copied.set(path, target);
      const data = await B.bytes(path);
      if (!data) return target;
      A.zip.file(target, data);
      report.parts++;
      const t = await B.typeOf(path);
      if (t.override) await A.ensureOverride(target, t.override); else if (t.def) await A.ensureDefault(t.ext, t.def);
      for (const r of await B.relList(path)) {
        if (r.external) await A.addRelWithId(target, r.id, r.type, r.target, true);
        else if (B.has(r.target)) await A.addRelWithId(target, r.id, r.type, await copyPart(r.target), false);
      }
      if (/\.xml$/.test(target) && /^word\/(header|footer)/.test(path)) { const d = await A.xml(target); if (d) restyle(d.documentElement); }
      return target;
    };
    const usedIds = new Set<string>();
    for (const el of Array.from(bBody.getElementsByTagNameNS('*', '*'))) for (const a of Array.from(el.attributes)) if (a.namespaceURI === NS.r) usedIds.add(a.value);
    const idMap = new Map<string, string>();
    for (const r of await B.relList(DOC)) {
      if (!usedIds.has(r.id) || SKIP_RELS.test(r.type)) continue;
      if (r.external) idMap.set(r.id, await A.addRel(DOC, r.type, r.target, true));
      else if (B.has(r.target)) idMap.set(r.id, await A.addRel(DOC, r.type, await copyPart(r.target)));
    }
    for (const el of Array.from(bBody.getElementsByTagNameNS('*', '*'))) for (const a of Array.from(el.attributes)) if (a.namespaceURI === NS.r && idMap.has(a.value)) a.value = idMap.get(a.value)!;

    // --- footnotes and endnotes
    for (const kind of ['footnote', 'endnote'] as const) {
      const refs = els(bBody, W, `${kind}Reference`);
      if (!refs.length) continue;
      const bPath = (await B.relList(DOC)).find((r) => r.type.endsWith(`/${kind}s`))?.target ?? `word/${kind}s.xml`;
      const bNotes = await B.xml(bPath);
      if (!bNotes) continue;
      let aPath = (await A.relList(DOC)).find((r) => r.type.endsWith(`/${kind}s`))?.target;
      let aNotes = aPath ? await A.xml(aPath) : null;
      let off = 0;
      if (!aNotes) {
        aPath = `word/${kind}s.xml`;
        const root = bNotes.documentElement.cloneNode(false) as Element;
        aNotes = A.setXml(aPath, new XMLSerializer().serializeToString(root));
        for (const sep of els(bNotes, W, kind).filter((x) => wAttr(x, 'type'))) aNotes.documentElement.appendChild(aNotes.importNode(sep, true));
        await A.ensureOverride(aPath, `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}s+xml`);
        await A.addRel(DOC, `${kind}s`, aPath);
      }
      off = Math.max(0, ...els(aNotes, W, kind).map((x) => Number(wAttr(x, 'id')) || 0)) + 1;
      copyNamespaces(bNotes.documentElement, aNotes.documentElement);
      const byId = new Map(els(bNotes, W, kind).map((x) => [wAttr(x, 'id') ?? '', x]));
      for (const ref of refs) {
        const id = wAttr(ref, 'id') ?? '';
        const src = byId.get(id);
        if (!src || wAttr(src, 'type')) continue;
        const c = aNotes.importNode(src, true) as Element;
        c.setAttributeNS(W, 'w:id', String(Number(id) + off));
        restyle(c);
        // Links inside a note point at relationships that are not carried over; the text stays.
        for (const h of els(c, W, 'hyperlink')) h.removeAttributeNS(NS.r, 'id');
        aNotes.documentElement.appendChild(c);
        ref.setAttributeNS(W, 'w:id', String(Number(id) + off));
        report.notes++;
      }
    }

    // --- bookmarks keep unique ids
    const maxBm = Math.max(0, ...els(aBody, W, 'bookmarkStart').map((b) => Number(wAttr(b, 'id')) || 0)) + 1;
    for (const name of ['bookmarkStart', 'bookmarkEnd']) for (const b of els(bBody, W, name)) b.setAttributeNS(W, 'w:id', String((Number(wAttr(b, 'id')) || 0) + maxBm));

    // --- join the bodies
    const aFinal = kids(aBody, 'sectPr')[0]!;
    const incoming = kids(bBody).map((c) => aDoc.importNode(c, true) as Element);
    if (o.separator === 'section') {
      const bFirst = els(bBody, W, 'sectPr')[0];
      const p = wEl(aDoc, 'p'), pPr = wEl(aDoc, 'pPr');
      p.appendChild(pPr); pPr.appendChild(aFinal);
      aBody.appendChild(p);
      for (const c of incoming) aBody.appendChild(c);
      const newSects = incoming.flatMap((c) => (c.localName === 'sectPr' ? [c] : els(c, W, 'sectPr')));
      if (!bFirst || !newSects.length) aBody.appendChild(aFinal.cloneNode(true));
      else {
        // The appended document starts on a new page and must not inherit the headers of the one before it.
        const first = newSects[0];
        kids(first, 'type').forEach((t) => t.remove());
        const prior = els(aBody, W, 'sectPr').filter((s) => !newSects.includes(s));
        for (const kind of ['header', 'footer'] as const) {
          if (kids(first, `${kind}Reference`).some((r) => wAttr(r, 'type') === 'default')) continue;
          if (!prior.some((s) => kids(s, `${kind}Reference`).length)) continue;
          blank[kind] ??= await newHeaderFooter(A, kind, '');
          setRef(aDoc, first, kind, 'default', blank[kind]);
        }
      }
    } else {
      if (o.separator === 'page') { const p = wEl(aDoc, 'p'), r = wEl(aDoc, 'r'); r.appendChild(wEl(aDoc, 'br', { type: 'page' })); p.appendChild(r); aBody.insertBefore(p, aFinal); }
      for (const c of incoming) aBody.insertBefore(c, aFinal);
    }
  }
  // Drawing ids must be unique across the joined document.
  let id = 1;
  for (const pr of Array.from(aDoc.getElementsByTagNameNS(NS.wp, 'docPr'))) pr.setAttribute('id', String(id++));
  blank = {};
  return { blob: await A.save(), report };
}

// ---------------------------------------------------------------------------------------------
// Compare

export interface DiffPart { kind: 'same' | 'ins' | 'del'; text: string }
export interface DiffRow { kind: 'same' | 'ins' | 'del' | 'change'; parts: DiffPart[]; a: number; b: number }
export interface DiffOptions { ignoreCase?: boolean; ignoreSpace?: boolean }

/** Paragraph-level alignment, then a word-level diff inside paragraphs that changed. */
export async function diffParagraphs(a: string[], b: string[], o: DiffOptions = {}): Promise<DiffRow[]> {
  const { diffArrays, diffWordsWithSpace } = await import('diff');
  const key = (s: string) => { let k = o.ignoreSpace ? s.replace(/\s+/g, ' ').trim() : s; if (o.ignoreCase) k = k.toLowerCase(); return k; };
  const rows: DiffRow[] = [];
  let ia = 0, ib = 0;
  const chunks = diffArrays(a, b, { comparator: (x, y) => key(x) === key(y) });
  const words = (x: string, y: string): DiffPart[] => diffWordsWithSpace(x, y, { ignoreCase: !!o.ignoreCase }).map((p) => ({ kind: p.added ? 'ins' : p.removed ? 'del' : 'same', text: p.value }));
  // How alike two paragraphs are, 0 to 1, by shared words.
  const alike = (x: string, y: string) => { const wx = new Set(key(x).split(/\s+/)), wy = key(y).split(/\s+/); if (!wy.length || !wx.size) return 0; return wy.filter((w) => wx.has(w)).length / Math.max(wx.size, wy.length); };
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (!c.added && !c.removed) { for (const t of c.value) rows.push({ kind: 'same', parts: [{ kind: 'same', text: b[ib] ?? t }], a: ia++, b: ib++ }); continue; }
    const next = chunks[i + 1];
    if (c.removed && next?.added) {
      // Pair each removed paragraph with the most similar added one that follows in order.
      const dels = c.value, adds = next.value;
      let j = 0;
      for (const d of dels) {
        let best = -1, score = 0.34;
        for (let k = j; k < adds.length; k++) { const s = alike(d, adds[k]); if (s > score) { score = s; best = k; } }
        if (best < 0) { rows.push({ kind: 'del', parts: [{ kind: 'del', text: d }], a: ia++, b: -1 }); continue; }
        for (; j < best; j++) rows.push({ kind: 'ins', parts: [{ kind: 'ins', text: adds[j] }], a: -1, b: ib++ });
        rows.push({ kind: 'change', parts: words(d, adds[j]), a: ia++, b: ib++ });
        j++;
      }
      for (; j < adds.length; j++) rows.push({ kind: 'ins', parts: [{ kind: 'ins', text: adds[j] }], a: -1, b: ib++ });
      i++;
      continue;
    }
    for (const t of c.value) rows.push(c.added ? { kind: 'ins', parts: [{ kind: 'ins', text: t }], a: -1, b: ib++ } : { kind: 'del', parts: [{ kind: 'del', text: t }], a: ia++, b: -1 });
  }
  return rows;
}

/** A Word document that shows the differences as real tracked changes, which can be accepted or rejected in Word. */
export async function diffToDocx(rows: DiffRow[], names: [string, string], author = 'Compare'): Promise<Blob> {
  const D = await import('docx');
  const date = new Date().toISOString();
  let id = 1;
  const runs = (parts: DiffPart[]) => parts.filter((p) => p.text).map((p) => (p.kind === 'ins' ? new D.InsertedTextRun({ text: p.text, id: id++, author, date }) : p.kind === 'del' ? new D.DeletedTextRun({ text: p.text, id: id++, author, date }) : new D.TextRun({ text: p.text })));
  const doc = new D.Document({
    title: `Comparison of ${names[0]} and ${names[1]}`, creator: '',
    sections: [{ children: rows.map((r) => new D.Paragraph({ children: runs(r.parts) })) }],
  });
  return new Blob([await D.Packer.toArrayBuffer(doc)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

const escH = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!));
export function diffToHtml(rows: DiffRow[], names: [string, string], onlyChanges = false): string {
  const body = rows.filter((r) => !onlyChanges || r.kind !== 'same').map((r) => `<p class="${r.kind}">${r.parts.map((p) => (p.kind === 'ins' ? `<ins>${escH(p.text)}</ins>` : p.kind === 'del' ? `<del>${escH(p.text)}</del>` : escH(p.text))).join('')}</p>`).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Comparison</title><style>body{font:14px/1.55 system-ui,sans-serif;margin:24px;color:#1a1a1a;background:#fff}h1{font-size:16px}p{margin:0 0 8px;padding:2px 8px;border-left:3px solid transparent;white-space:pre-wrap}p.ins{border-color:#2da44e;background:#e6ffec}p.del{border-color:#cf222e;background:#ffebe9}p.change{border-color:#bf8700}ins{background:#abf2bc;text-decoration:none}del{background:#ffc1c0;text-decoration:line-through}.legend{color:#666;font-size:12px;margin-bottom:16px}</style></head><body><h1>${escH(names[0])} compared with ${escH(names[1])}</h1><div class="legend"><del>removed</del> &nbsp; <ins>added</ins></div>\n${body}\n</body></html>`;
}

// re-exported for callers that only need this module
export { attr, REL_TYPE, relativeTarget };
