/**
 * PowerPoint packages (.pptx) edited directly: slide list, text and notes, reorder / duplicate / delete,
 * merge with source formatting, find and replace, added shapes, slide size. Works on the XML parts with
 * JSZip, so everything the code does not touch (animations, charts, media) is carried over byte for byte.
 */
import { NS, type Zip, bytesOf, els, escXml, kid, kids, openPackage, parseXml, readXml, relsPath, resolveTarget, savePackage, writeXml } from './_ooxml';

const PRES = 'ppt/presentation.xml';
const CT_FILE = '[Content_Types].xml';
const RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
export const EMU_IN = 914400;
export const EMU_PT = 12700;

export interface SlideRef { path: string; rid: string; id: number }
export interface Deck { zip: Zip; pres: Document; rels: Document; ct: Document; slides: SlideRef[]; width: number; height: number }

// ---------------------------------------------------------------------------------------------
// Relationships and content types

const relList = (doc: Document) => els(doc, NS.rel, 'Relationship');
const relType = (r: Element) => (r.getAttribute('Type') ?? '').split('/').pop() ?? '';
const relPart = (owner: string, r: Element) => (r.getAttribute('TargetMode') === 'External' ? null : resolveTarget(owner, r.getAttribute('Target') ?? ''));
async function loadRels(zip: Zip, part: string): Promise<Document> {
  return (await readXml(zip, relsPath(part))) ?? parseXml(`<Relationships xmlns="${NS.rel}"/>`);
}
function addRel(doc: Document, type: string, target: string): string {
  const used = new Set(relList(doc).map((r) => r.getAttribute('Id')));
  let n = used.size + 1;
  while (used.has(`rId${n}`)) n++;
  const e = doc.createElementNS(NS.rel, 'Relationship');
  e.setAttribute('Id', `rId${n}`); e.setAttribute('Type', RT + type); e.setAttribute('Target', target);
  doc.documentElement.appendChild(e);
  return `rId${n}`;
}
/** "ppt/slides/slide1.xml" + "ppt/media/a.png" -> "../media/a.png" */
export function relTarget(from: string, to: string): string {
  const a = from.split('/').slice(0, -1), b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}
const extOf = (path: string) => (/\.([^./]+)$/.exec(path)?.[1] ?? '').toLowerCase();
function ctOf(ct: Document, part: string): string | null {
  const o = els(ct, NS.ct, 'Override').find((e) => e.getAttribute('PartName') === `/${part}`);
  if (o) return o.getAttribute('ContentType');
  return els(ct, NS.ct, 'Default').find((e) => (e.getAttribute('Extension') ?? '').toLowerCase() === extOf(part))?.getAttribute('ContentType') ?? null;
}
function setOverride(ct: Document, part: string, type: string) {
  els(ct, NS.ct, 'Override').filter((e) => e.getAttribute('PartName') === `/${part}`).forEach((e) => e.remove());
  const e = ct.createElementNS(NS.ct, 'Override');
  e.setAttribute('PartName', `/${part}`); e.setAttribute('ContentType', type);
  ct.documentElement.appendChild(e);
}
function ensureDefault(ct: Document, ext: string, type: string) {
  if (els(ct, NS.ct, 'Default').some((e) => (e.getAttribute('Extension') ?? '').toLowerCase() === ext.toLowerCase())) return;
  const e = ct.createElementNS(NS.ct, 'Default');
  e.setAttribute('Extension', ext); e.setAttribute('ContentType', type);
  ct.documentElement.insertBefore(e, ct.documentElement.firstChild);
}
export const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/x-emf', wmf: 'image/x-wmf' };

// ---------------------------------------------------------------------------------------------
// Open and save

export async function openDeck(src: Blob | Uint8Array | ArrayBuffer): Promise<Deck> {
  const zip = await openPackage(src, 'pptx');
  const pres = (await readXml(zip, PRES))!;
  const rels = await loadRels(zip, PRES);
  const ct = await readXml(zip, CT_FILE);
  if (!ct) throw new Error('This presentation has no content-type list; the file is damaged.');
  const byId = new Map(relList(rels).map((r) => [r.getAttribute('Id'), relPart(PRES, r)]));
  const slides: SlideRef[] = [];
  for (const e of els(pres, NS.p, 'sldId')) {
    if (e.parentElement?.localName !== 'sldIdLst') continue;
    const rid = e.getAttributeNS(NS.r, 'id') ?? '';
    const path = byId.get(rid);
    if (path && zip.file(path)) slides.push({ path, rid, id: Number(e.getAttribute('id')) || 0 });
  }
  const sz = els(pres, NS.p, 'sldSz')[0];
  return { zip, pres, rels, ct, slides, width: Number(sz?.getAttribute('cx')) || 12192000, height: Number(sz?.getAttribute('cy')) || 6858000 };
}
export async function saveDeck(deck: Deck): Promise<Blob> {
  writeXml(deck.zip, PRES, deck.pres);
  writeXml(deck.zip, relsPath(PRES), deck.rels);
  writeXml(deck.zip, CT_FILE, deck.ct);
  return savePackage(deck.zip, 'pptx');
}

/** Delete every part nothing points to any more, and its content-type entry. Returns how many were removed. */
export async function prune(deck: Deck): Promise<number> {
  const { zip } = deck;
  writeXml(zip, relsPath(PRES), deck.rels);
  const reach = new Set<string>(), keepRels = new Set<string>(['_rels/.rels']);
  const queue: string[] = [];
  const root = await readXml(zip, '_rels/.rels');
  for (const r of root ? relList(root) : []) { const t = relPart('', r); if (t) queue.push(t); }
  while (queue.length) {
    const part = queue.pop()!;
    if (reach.has(part) || !zip.file(part)) continue;
    reach.add(part);
    const rp = relsPath(part);
    const doc = zip.file(rp) ? await readXml(zip, rp).catch(() => null) : null;
    if (!doc) continue;
    keepRels.add(rp);
    for (const r of relList(doc)) { const t = relPart(part, r); if (t && !reach.has(t)) queue.push(t); }
  }
  let removed = 0;
  for (const name of Object.keys(zip.files)) {
    if (zip.files[name].dir || name === CT_FILE || reach.has(name) || keepRels.has(name)) continue;
    zip.remove(name);
    removed++;
  }
  for (const o of els(deck.ct, NS.ct, 'Override')) if (!zip.file((o.getAttribute('PartName') ?? '').slice(1))) o.remove();
  return removed;
}

/**
 * Remove slide masters (with their layouts and theme) that no slide uses, as happens after a merged deck is
 * split again. Layouts of a master that is still in use are all kept. Returns how many masters were removed.
 */
export async function dropUnusedMasters(deck: Deck): Promise<number> {
  const used = new Set<string>();
  for (const s of deck.slides) {
    const layout = await partOfType(deck.zip, s.path, 'slideLayout');
    const master = layout ? await partOfType(deck.zip, layout, 'slideMaster') : null;
    if (master) used.add(master);
  }
  if (!used.size) return 0;
  let removed = 0;
  for (const r of relList(deck.rels)) {
    if (relType(r) !== 'slideMaster' || used.has(relPart(PRES, r) ?? '')) continue;
    const rid = r.getAttribute('Id');
    els(deck.pres, NS.p, 'sldMasterId').filter((e) => e.getAttributeNS(NS.r, 'id') === rid).forEach((e) => e.remove());
    r.remove();
    removed++;
  }
  if (removed) await prune(deck);
  return removed;
}

// ---------------------------------------------------------------------------------------------
// Reading text

export interface Para { text: string; level: number; bullet: boolean; numbered: boolean }
export interface SlideContent { index: number; title: string; paras: Para[]; tables: string[][][]; notes: string; images: string[]; hidden: boolean }

export function paraText(p: Element): string {
  let s = '';
  for (const c of kids(p)) {
    if (c.localName === 'r' || c.localName === 'fld') s += kid(c, 't')?.textContent ?? '';
    else if (c.localName === 'br') s += '\n';
  }
  return s;
}
const SKIP_PH = new Set(['sldNum', 'dt', 'ftr', 'hdr', 'sldImg']);

async function partOfType(zip: Zip, owner: string, type: string): Promise<string | null> {
  const doc = await readXml(zip, relsPath(owner)).catch(() => null);
  if (!doc) return null;
  for (const r of relList(doc)) if (relType(r) === type) { const t = relPart(owner, r); if (t && zip.file(t)) return t; }
  return null;
}
/** Speaker notes of a slide as plain text, one line per paragraph. */
export async function readNotes(zip: Zip, slidePath: string): Promise<string> {
  const path = await partOfType(zip, slidePath, 'notesSlide');
  const doc = path ? await readXml(zip, path).catch(() => null) : null;
  if (!doc) return '';
  const shapes = els(doc, NS.p, 'sp').map((sp) => ({ sp, type: els(sp, NS.p, 'ph')[0]?.getAttribute('type') ?? '' }));
  const body = shapes.filter((s) => s.type === 'body');
  const use = body.length ? body : shapes.filter((s) => !SKIP_PH.has(s.type));
  return use.flatMap((s) => els(s.sp, NS.a, 'p').map(paraText)).join('\n').replace(/\s+$/, '');
}

export async function readSlide(deck: Deck, index: number): Promise<SlideContent> {
  const ref = deck.slides[index];
  const out: SlideContent = { index, title: '', paras: [], tables: [], notes: '', images: [], hidden: false };
  const doc = await readXml(deck.zip, ref.path);
  if (!doc) return out;
  out.hidden = doc.documentElement.getAttribute('show') === '0';
  const rels = await loadRels(deck.zip, ref.path);
  const target = new Map(relList(rels).map((r) => [r.getAttribute('Id'), relPart(ref.path, r)]));
  let firstSolo = false, shapes = 0;
  const walk = (el: Element) => {
    for (const c of kids(el)) {
      if (c.localName === 'grpSp') walk(c);
      else if (c.localName === 'pic') {
        const rid = els(c, NS.a, 'blip')[0]?.getAttributeNS(NS.r, 'embed');
        const p = rid ? target.get(rid) : null;
        if (p) out.images.push(p);
      } else if (c.localName === 'graphicFrame') {
        for (const tbl of els(c, NS.a, 'tbl')) out.tables.push(kids(tbl, 'tr').map((tr) => kids(tr, 'tc').map((tc) => els(tc, NS.a, 'p').map(paraText).join('\n').trim())));
      } else if (c.localName === 'sp') {
        const ph = els(c, NS.p, 'ph')[0];
        const type = ph?.getAttribute('type') ?? '';
        if (SKIP_PH.has(type)) continue;
        const body = kid(c, 'txBody');
        if (!body) continue;
        const paras = kids(body, 'p');
        if ((type === 'title' || type === 'ctrTitle') && !out.title) { out.title = paras.map(paraText).join(' ').replace(/\s+/g, ' ').trim(); continue; }
        if (paras.some((p) => paraText(p).trim()) && shapes++ === 0) firstSolo = paras.filter((p) => paraText(p).trim()).length === 1;
        for (const p of paras) {
          const text = paraText(p);
          if (!text.trim()) continue;
          const pPr = kid(p, 'pPr');
          const auto = !!kid(pPr, 'buAutoNum');
          const bullet = ph && type !== 'subTitle' ? !kid(pPr, 'buNone') : auto || !!kid(pPr, 'buChar');
          out.paras.push({ text, level: Number(pPr?.getAttribute('lvl')) || 0, bullet, numbered: auto });
        }
      }
    }
  };
  const tree = els(doc, NS.p, 'spTree')[0];
  if (tree) walk(tree);
  // A deck made without title placeholders: a first text box holding one short line reads as the title.
  if (!out.title && firstSolo && out.paras.length && !out.paras[0].bullet && out.paras[0].text.length <= 120) out.title = out.paras.shift()!.text.replace(/\s+/g, ' ').trim();
  out.notes = await readNotes(deck.zip, ref.path);
  return out;
}
export async function readSlides(deck: Deck): Promise<SlideContent[]> {
  const out: SlideContent[] = [];
  for (let i = 0; i < deck.slides.length; i++) out.push(await readSlide(deck, i));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Reorder, duplicate, delete

function nextNumbered(zip: Zip, dir: string, stem: string, ext = 'xml'): string {
  let n = 1;
  const re = new RegExp(`^${dir}/${stem}(\\d+)\\.${ext}$`);
  for (const name of Object.keys(zip.files)) { const m = re.exec(name); if (m) n = Math.max(n, Number(m[1]) + 1); }
  return `${dir}/${stem}${n}.${ext}`;
}
async function copyFile(zip: Zip, from: string, to: string) { zip.file(to, await zip.file(from)!.async('uint8array')); }

async function duplicateSlide(deck: Deck, src: string): Promise<string> {
  const { zip, ct } = deck;
  const dst = nextNumbered(zip, 'ppt/slides', 'slide');
  await copyFile(zip, src, dst);
  setOverride(ct, dst, ctOf(ct, src) ?? 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml');
  const rels = await readXml(zip, relsPath(src));
  if (rels) {
    for (const r of relList(rels)) {
      if (relType(r) !== 'notesSlide') continue;
      const notes = relPart(src, r);
      if (!notes || !zip.file(notes)) { r.remove(); continue; }
      const copy = nextNumbered(zip, 'ppt/notesSlides', 'notesSlide');
      await copyFile(zip, notes, copy);
      setOverride(ct, copy, ctOf(ct, notes) ?? 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml');
      const nr = await readXml(zip, relsPath(notes));
      if (nr) {
        for (const x of relList(nr)) if (relType(x) === 'slide') x.setAttribute('Target', relTarget(copy, dst));
        writeXml(zip, relsPath(copy), nr);
      }
      r.setAttribute('Target', relTarget(dst, copy));
    }
    writeXml(zip, relsPath(dst), rels);
  }
  return dst;
}

function slideIdList(deck: Deck): Element {
  const { pres } = deck;
  let list = els(pres, NS.p, 'sldIdLst')[0];
  if (!list) {
    list = pres.createElementNS(NS.p, 'p:sldIdLst');
    pres.documentElement.insertBefore(list, els(pres, NS.p, 'sldSz')[0] ?? null);
  }
  return list;
}
function writeSlideList(deck: Deck) {
  const list = slideIdList(deck);
  kids(list).forEach((e) => e.remove());
  for (const s of deck.slides) {
    const e = deck.pres.createElementNS(NS.p, 'p:sldId');
    e.setAttribute('id', String(s.id));
    e.setAttributeNS(NS.r, 'r:id', s.rid);
    list.appendChild(e);
  }
  // Sections and custom shows list slides by id; they cannot describe the new arrangement, so they go.
  for (const e of Array.from(deck.pres.getElementsByTagName('*'))) if (e.localName === 'sectionLst' || e.localName === 'custShowLst') (e.parentElement?.localName === 'ext' ? e.parentElement : e).remove();
}
const nextSlideId = (deck: Deck) => Math.max(255, ...deck.slides.map((s) => s.id)) + 1;

/**
 * Rebuild the deck from `order`, a list of current slide positions (from 0). A position left out is deleted,
 * a position listed twice is duplicated. Parts no slide uses any more are removed from the file.
 */
export async function arrangeSlides(deck: Deck, order: number[]): Promise<void> {
  if (!order.length) throw new Error('A presentation needs at least one slide.');
  if (order.some((i) => !Number.isInteger(i) || i < 0 || i >= deck.slides.length)) throw new Error('A slide number is out of range.');
  // The same slides in the same order: nothing changes, so sections and custom shows are kept.
  if (order.length === deck.slides.length && order.every((i, k) => i === k)) return;
  const before = deck.slides;
  const used = new Set<number>();
  const next: SlideRef[] = [];
  let id = nextSlideId(deck);
  for (const i of order) {
    if (!used.has(i)) { used.add(i); next.push(before[i]); continue; }
    const path = await duplicateSlide(deck, before[i].path);
    next.push({ path, rid: addRel(deck.rels, 'slide', relTarget(PRES, path)), id: id++ });
  }
  const gone = new Set(before.filter((_, i) => !used.has(i)).map((s) => s.path));
  if (gone.size) {
    const goneRids = new Set(before.filter((s) => gone.has(s.path)).map((s) => s.rid));
    relList(deck.rels).filter((r) => goneRids.has(r.getAttribute('Id') ?? '')).forEach((r) => r.remove());
    // Links from a kept slide to a deleted one would keep the deleted slide in the file.
    for (const s of next) {
      const rels = await readXml(deck.zip, relsPath(s.path));
      if (!rels) continue;
      const dead = relList(rels).filter((r) => relType(r) === 'slide' && gone.has(relPart(s.path, r) ?? ''));
      if (!dead.length) continue;
      const ids = new Set(dead.map((r) => r.getAttribute('Id')));
      dead.forEach((r) => r.remove());
      writeXml(deck.zip, relsPath(s.path), rels);
      const doc = await readXml(deck.zip, s.path);
      if (doc) {
        for (const e of Array.from(doc.getElementsByTagName('*'))) if (ids.has(e.getAttributeNS(NS.r, 'id')) && /^hlink/.test(e.localName)) e.remove();
        writeXml(deck.zip, s.path, doc);
      }
    }
  }
  deck.slides = next;
  writeSlideList(deck);
  if (gone.size) { await prune(deck); await dropUnusedMasters(deck); }
}

// ---------------------------------------------------------------------------------------------
// Merge: append the slides of another deck with their own layouts, masters, themes and media

export interface MergeResult { slides: number; masters: number; sizeDiffers: boolean }

export async function appendDeck(dst: Deck, src: Deck, tag: string): Promise<MergeResult> {
  const map = new Map<string, string>();
  const newMasters: string[] = [];
  let newNotesMaster: string | null = null;
  const dstNotesMaster = await partOfType(dst.zip, PRES, 'notesMaster');
  const srcNotesMaster = await partOfType(src.zip, PRES, 'notesMaster');
  if (dstNotesMaster && srcNotesMaster) map.set(srcNotesMaster, dstNotesMaster);

  const copy = async (path: string, viaType: string): Promise<string> => {
    const hit = map.get(path);
    if (hit) return hit;
    let to: string;
    if (viaType === 'slide') to = nextNumbered(dst.zip, 'ppt/slides', 'slide');
    else {
      const m = /^(.*?)(\.[^./]*)?$/.exec(path)!;
      let n = 0;
      do { to = `${m[1]}_${tag}${n ? `_${n}` : ''}${m[2] ?? ''}`; n++; } while (dst.zip.file(to));
    }
    map.set(path, to);
    dst.zip.file(to, await src.zip.file(path)!.async('uint8array'));
    const type = ctOf(src.ct, path);
    const ext = extOf(path);
    const isDefault = type && !els(src.ct, NS.ct, 'Override').some((e) => e.getAttribute('PartName') === `/${path}`);
    if (type && isDefault && ctOf(dst.ct, to) == null) ensureDefault(dst.ct, ext, type);
    if (type && ctOf(dst.ct, to) !== type) setOverride(dst.ct, to, type);
    if (viaType === 'slideMaster') newMasters.push(to);
    if (viaType === 'notesMaster') newNotesMaster = to;
    const rels = src.zip.file(relsPath(path)) ? await readXml(src.zip, relsPath(path)).catch(() => null) : null;
    if (rels) {
      for (const r of relList(rels)) {
        if (r.getAttribute('TargetMode') === 'External') continue;
        const t = relPart(path, r), kind = relType(r);
        // Review comments point at an author list that belongs to the other deck.
        if (!t || !src.zip.file(t) || kind === 'comments') { r.remove(); continue; }
        r.setAttribute('Target', relTarget(to, await copy(t, kind)));
      }
      writeXml(dst.zip, relsPath(to), rels);
    }
    return to;
  };

  let id = nextSlideId(dst);
  for (const s of src.slides) {
    const path = await copy(s.path, 'slide');
    dst.slides.push({ path, rid: addRel(dst.rels, 'slide', relTarget(PRES, path)), id: id++ });
  }

  // Master and layout ids share one number space across the whole presentation.
  let top = 2147483647;
  for (const e of els(dst.pres, NS.p, 'sldMasterId')) top = Math.max(top, Number(e.getAttribute('id')) || 0);
  for (const name of Object.keys(dst.zip.files)) {
    if (!/^ppt\/slideMasters\/[^/]+\.xml$/.test(name) || newMasters.includes(name)) continue;
    const doc = await readXml(dst.zip, name).catch(() => null);
    for (const e of doc ? els(doc, NS.p, 'sldLayoutId') : []) top = Math.max(top, Number(e.getAttribute('id')) || 0);
  }
  let masterList = els(dst.pres, NS.p, 'sldMasterIdLst')[0];
  if (!masterList) { masterList = dst.pres.createElementNS(NS.p, 'p:sldMasterIdLst'); dst.pres.documentElement.insertBefore(masterList, dst.pres.documentElement.firstElementChild); }
  for (const m of newMasters) {
    const doc = await readXml(dst.zip, m);
    if (!doc) continue;
    const e = dst.pres.createElementNS(NS.p, 'p:sldMasterId');
    e.setAttribute('id', String(++top));
    e.setAttributeNS(NS.r, 'r:id', addRel(dst.rels, 'slideMaster', relTarget(PRES, m)));
    masterList.appendChild(e);
    for (const l of els(doc, NS.p, 'sldLayoutId')) l.setAttribute('id', String(++top));
    writeXml(dst.zip, m, doc);
  }
  if (newNotesMaster) {
    const list = dst.pres.createElementNS(NS.p, 'p:notesMasterIdLst');
    const e = dst.pres.createElementNS(NS.p, 'p:notesMasterId');
    e.setAttributeNS(NS.r, 'r:id', addRel(dst.rels, 'notesMaster', relTarget(PRES, newNotesMaster)));
    list.appendChild(e);
    dst.pres.documentElement.insertBefore(list, masterList.nextSibling);
  }
  writeSlideList(dst);
  return { slides: src.slides.length, masters: newMasters.length, sizeDiffers: src.width !== dst.width || src.height !== dst.height };
}

// ---------------------------------------------------------------------------------------------
// Find and replace that keeps the formatting of each run

/** Replace matches in the text of a list of runs. A match that spans runs lands in the run where it starts. */
export function replaceAcross(texts: string[], re: RegExp, replacement: string, literal: boolean): { texts: string[]; count: number } {
  const full = texts.join('');
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  const one = new RegExp(re.source, re.flags.replace('g', ''));
  const hits: { start: number; end: number; text: string }[] = [];
  for (let m = g.exec(full); m; m = g.exec(full)) {
    if (!m[0].length) { g.lastIndex++; continue; }
    hits.push({ start: m.index, end: m.index + m[0].length, text: literal ? replacement : m[0].replace(one, replacement) });
  }
  if (!hits.length) return { texts, count: 0 };
  const out = texts.slice();
  const starts: number[] = [];
  let at = 0;
  for (const t of texts) { starts.push(at); at += t.length; }
  for (let h = hits.length - 1; h >= 0; h--) {
    const { start, end, text } = hits[h];
    let first = 0;
    for (let i = 0; i < texts.length; i++) if (start >= starts[i] && start < starts[i] + texts[i].length) { first = i; break; }
    for (let i = starts.length - 1; i >= first; i--) {
      const s = starts[i], e = s + texts[i].length;
      if (e <= start || s >= end) continue;
      const a = Math.max(start, s) - s, b = Math.min(end, e) - s;
      // `out[i]` still has its original head because later hits only changed text after this one.
      out[i] = out[i].slice(0, a) + (i === first ? text : '') + out[i].slice(b);
    }
  }
  return { texts: out, count: hits.length };
}

export function buildPattern(find: string, opts: { regex?: boolean; matchCase?: boolean; wholeWord?: boolean }): RegExp {
  if (!find) throw new Error('Enter the text to find.');
  let src = opts.regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (opts.wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
  try { return new RegExp(src, `gu${opts.matchCase ? '' : 'i'}`); } catch (e) { throw new Error(`That pattern is not a valid regular expression: ${(e as Error).message}`); }
}

function replaceInDoc(doc: Document, re: RegExp, replacement: string, literal: boolean): number {
  let count = 0;
  for (const p of els(doc, NS.a, 'p')) {
    const ts = kids(p).filter((c) => c.localName === 'r' || c.localName === 'fld').map((c) => kid(c, 't')).filter((t): t is Element => !!t);
    if (!ts.length) continue;
    const before = ts.map((t) => t.textContent ?? '');
    const r = replaceAcross(before, re, replacement, literal);
    if (!r.count) continue;
    count += r.count;
    ts.forEach((t, i) => { if (r.texts[i] !== before[i]) t.textContent = r.texts[i]; });
  }
  return count;
}

export interface ReplaceReport { slide: number; where: 'slide' | 'notes'; count: number }
export async function replaceText(deck: Deck, re: RegExp, replacement: string, opts: { literal: boolean; notes: boolean }): Promise<ReplaceReport[]> {
  const report: ReplaceReport[] = [];
  for (let i = 0; i < deck.slides.length; i++) {
    const targets: [string | null, 'slide' | 'notes'][] = [[deck.slides[i].path, 'slide']];
    if (opts.notes) targets.push([await partOfType(deck.zip, deck.slides[i].path, 'notesSlide'), 'notes']);
    for (const [path, where] of targets) {
      const doc = path ? await readXml(deck.zip, path) : null;
      if (!doc || !path) continue;
      const count = replaceInDoc(doc, re, replacement, opts.literal);
      if (count) { writeXml(deck.zip, path, doc); report.push({ slide: i + 1, where, count }); }
    }
  }
  return report;
}

// ---------------------------------------------------------------------------------------------
// Shapes added to every slide

const FRAG_NS = `xmlns:p="${NS.p}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"`;
const ADDED = 'Devvy ';

function removeAdded(tree: Element, name: string): number {
  let n = 0;
  for (const c of kids(tree)) {
    const pr = els(c, NS.p, 'cNvPr')[0];
    if ((c.localName === 'sp' || c.localName === 'pic') && pr?.getAttribute('name') === ADDED + name) { c.remove(); n++; }
  }
  return n;
}
function insertShape(doc: Document, tree: Element, xml: string, behind: boolean) {
  let max = 1;
  for (const e of els(doc, NS.p, 'cNvPr')) max = Math.max(max, Number(e.getAttribute('id')) || 0);
  const frag = parseXml(`<x ${FRAG_NS}>${xml.replace('__ID__', String(max + 1))}</x>`);
  const node = doc.importNode(frag.documentElement.firstElementChild!, true);
  if (behind) { const after = kid(tree, 'grpSpPr'); tree.insertBefore(node, after ? after.nextSibling : tree.firstChild); }
  else tree.insertBefore(node, kid(tree, 'extLst'));
}
const hex6 = (c: string) => (/^#?([0-9a-f]{6})$/i.exec(c ?? '')?.[1] ?? '000000').toUpperCase();
const emu = (n: number) => String(Math.round(n));

export interface TextBox { name: string; x: number; y: number; w: number; h: number; align: 'l' | 'ctr' | 'r'; sizePt: number; color: string; opacity?: number; bold?: boolean; rotate?: number; font?: string;
  /** Text with an optional `{n}` that becomes a live slide-number field, or `{date}` for an auto-updating date field. */ text: string }

export function textBoxXml(b: TextBox, slideNo: number): string {
  const fill = `<a:solidFill><a:srgbClr val="${hex6(b.color)}">${b.opacity != null && b.opacity < 1 ? `<a:alpha val="${Math.round(b.opacity * 100000)}"/>` : ''}</a:srgbClr></a:solidFill>`;
  const rPr = `<a:rPr lang="en-US" sz="${Math.round(b.sizePt * 100)}"${b.bold ? ' b="1"' : ''} dirty="0">${fill}${b.font ? `<a:latin typeface="${escXml(b.font)}"/>` : ''}</a:rPr>`;
  const runs = b.text.split(/(\{n\}|\{date\})/).filter(Boolean).map((part) => {
    if (part === '{n}') return `<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum">${rPr}<a:t>${slideNo}</a:t></a:fld>`;
    if (part === '{date}') return `<a:fld id="{5BCAD085-E8A6-8845-BD4E-CB4CCA059FC4}" type="datetime1">${rPr}<a:t>${new Date().toLocaleDateString('en-GB')}</a:t></a:fld>`;
    return `<a:r>${rPr}<a:t>${escXml(part)}</a:t></a:r>`;
  }).join('');
  const rot = b.rotate ? ` rot="${Math.round((((b.rotate % 360) + 360) % 360) * 60000)}"` : '';
  return `<p:sp><p:nvSpPr><p:cNvPr id="__ID__" name="${ADDED}${escXml(b.name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm${rot}><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${emu(b.w)}" cy="${emu(b.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>`
    + `<p:txBody><a:bodyPr wrap="${b.rotate ? 'none' : 'square'}" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="${b.align}"/>${runs}</a:p></p:txBody></p:sp>`;
}

/** Add (or with `box` null, only remove) a named text box on each slide. Running again replaces the earlier box of that name. */
export async function stampText(deck: Deck, name: string, box: ((slideNo: number, total: number) => TextBox | null) | null, behind = false): Promise<{ added: number; removed: number }> {
  let added = 0, removed = 0;
  for (let i = 0; i < deck.slides.length; i++) {
    const doc = await readXml(deck.zip, deck.slides[i].path);
    const tree = doc ? els(doc, NS.p, 'spTree')[0] : null;
    if (!doc || !tree) continue;
    removed += removeAdded(tree, name);
    const b = box?.(i + 1, deck.slides.length);
    if (b) { insertShape(doc, tree, textBoxXml({ ...b, name }, i + 1), behind); added++; }
    writeXml(deck.zip, deck.slides[i].path, doc);
  }
  return { added, removed };
}

export interface PictureBox { x: number; y: number; w: number; h: number; opacity: number }
/** Place one picture on every slide. The image is stored once and shared. */
export async function stampImage(deck: Deck, name: string, image: Uint8Array, ext: string, box: (slideNo: number) => PictureBox | null, behind = false): Promise<number> {
  const e = ext === 'jpeg' ? 'jpg' : ext;
  const type = IMAGE_TYPES[e];
  if (!type || !['png', 'jpg', 'gif'].includes(e)) throw new Error('Use a PNG, JPEG or GIF picture.');
  const media = `ppt/media/devvy-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${e}`;
  deck.zip.file(media, image);
  ensureDefault(deck.ct, e, type);
  let added = 0;
  for (let i = 0; i < deck.slides.length; i++) {
    const path = deck.slides[i].path;
    const doc = await readXml(deck.zip, path);
    const tree = doc ? els(doc, NS.p, 'spTree')[0] : null;
    if (!doc || !tree) continue;
    removeAdded(tree, name);
    const b = box(i + 1);
    if (b) {
      const rels = await loadRels(deck.zip, path);
      const have = relList(rels).find((r) => relType(r) === 'image' && relPart(path, r) === media);
      const rid = have?.getAttribute('Id') ?? addRel(rels, 'image', relTarget(path, media));
      writeXml(deck.zip, relsPath(path), rels);
      const alpha = b.opacity < 1 ? `<a:alphaModFix amt="${Math.round(b.opacity * 100000)}"/>` : '';
      insertShape(doc, tree, `<p:pic><p:nvPicPr><p:cNvPr id="__ID__" name="${ADDED}${escXml(name)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>`
        + `<p:blipFill><a:blip r:embed="${rid}">${alpha}</a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>`
        + `<p:spPr><a:xfrm><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${emu(b.w)}" cy="${emu(b.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`, behind);
      added++;
    }
    writeXml(deck.zip, path, doc);
  }
  return added;
}

/** Where a box of w x h sits for a named position, with a margin from the slide edges. All in EMU. */
export function placeBox(position: string, W: number, H: number, w: number, h: number, margin: number): { x: number; y: number } {
  const [v, hz] = position.split('-');
  const x = hz === 'left' ? margin : hz === 'right' ? W - w - margin : (W - w) / 2;
  const y = v === 'top' ? margin : v === 'bottom' ? H - h - margin : (H - h) / 2;
  return { x, y };
}

// ---------------------------------------------------------------------------------------------
// Slide size

export const SLIDE_SIZES: Record<string, { label: string; w: number; h: number; type?: string }> = {
  '16:9': { label: 'Widescreen 16:9 (13.33 x 7.5 in)', w: 12192000, h: 6858000 },
  '4:3': { label: 'Standard 4:3 (10 x 7.5 in)', w: 9144000, h: 6858000, type: 'screen4x3' },
  '16:10': { label: 'Widescreen 16:10 (10 x 6.25 in)', w: 9144000, h: 5715000, type: 'screen16x10' },
  a4: { label: 'A4 landscape (297 x 210 mm)', w: 10692000, h: 7560000 },
  letter: { label: 'US Letter landscape (11 x 8.5 in)', w: 10058400, h: 7772400 },
};

/**
 * Change the slide size. `content`: 'fit' scales everything evenly and centres it, 'stretch' scales width
 * and height separately to fill, 'keep' leaves shapes where they are (measured from the top left).
 */
export async function resizeDeck(deck: Deck, w: number, h: number, content: 'fit' | 'stretch' | 'keep', type?: string): Promise<{ parts: number; shapes: number }> {
  w = Math.round(w); h = Math.round(h);
  if (!(w >= 914400 && h >= 914400 && w <= 51206400 && h <= 51206400)) throw new Error('A slide side must be between 1 and 56 inches (2.54 and 142 cm).');
  const sxRaw = w / deck.width, syRaw = h / deck.height;
  let sz = els(deck.pres, NS.p, 'sldSz')[0];
  if (!sz) { sz = deck.pres.createElementNS(NS.p, 'p:sldSz'); deck.pres.documentElement.insertBefore(sz, els(deck.pres, NS.p, 'notesSz')[0] ?? null); }
  sz.setAttribute('cx', String(w)); sz.setAttribute('cy', String(h));
  if (type) sz.setAttribute('type', type); else sz.removeAttribute('type');
  let parts = 0, shapes = 0;
  if (content !== 'keep' && (Math.abs(sxRaw - 1) > 1e-6 || Math.abs(syRaw - 1) > 1e-6)) {
    const uni = Math.min(sxRaw, syRaw);
    const sx = content === 'fit' ? uni : sxRaw, sy = content === 'fit' ? uni : syRaw;
    const dx = content === 'fit' ? (w - deck.width * uni) / 2 : 0, dy = content === 'fit' ? (h - deck.height * uni) / 2 : 0;
    const scaleAttr = (e: Element | null, name: string, f: number, add = 0) => { if (e?.hasAttribute(name)) e.setAttribute(name, String(Math.round(Number(e.getAttribute(name)) * f + add))); };
    for (const name of Object.keys(deck.zip.files)) {
      if (!/^ppt\/(slides|slideLayouts|slideMasters)\/[^/]+\.xml$/.test(name)) continue;
      const doc = await readXml(deck.zip, name).catch(() => null);
      if (!doc) continue;
      for (const x of Array.from(doc.getElementsByTagName('*'))) {
        if (x.localName === 'xfrm') {
          // Shapes inside a group live in the group's own coordinates and follow it.
          const owner = x.parentElement?.localName === 'graphicFrame' ? x.parentElement : x.parentElement?.parentElement;
          if (owner?.parentElement?.localName !== 'spTree') continue;
          const off = kid(x, 'off'), ext = kid(x, 'ext');
          scaleAttr(off, 'x', sx, dx); scaleAttr(off, 'y', sy, dy); scaleAttr(ext, 'cx', sx); scaleAttr(ext, 'cy', sy);
          shapes++;
        } else if (x.localName === 'gridCol') scaleAttr(x, 'w', sx);
        else if (x.localName === 'tr' && x.namespaceURI === NS.a) scaleAttr(x, 'h', sy);
        else if ((x.localName === 'rPr' || x.localName === 'defRPr' || x.localName === 'endParaRPr') && x.hasAttribute('sz')) x.setAttribute('sz', String(Math.max(100, Math.round((Number(x.getAttribute('sz')) * Math.min(sx, sy)) / 50) * 50)));
      }
      writeXml(deck.zip, name, doc);
      parts++;
    }
  }
  deck.width = w; deck.height = h;
  return { parts, shapes };
}

// ---------------------------------------------------------------------------------------------
// Notes, comments, media

export async function removeNotes(deck: Deck): Promise<number> {
  let n = 0;
  for (const s of deck.slides) {
    const rels = await readXml(deck.zip, relsPath(s.path));
    if (!rels) continue;
    const dead = relList(rels).filter((r) => relType(r) === 'notesSlide');
    if (!dead.length) continue;
    dead.forEach((r) => r.remove());
    writeXml(deck.zip, relsPath(s.path), rels);
    n++;
  }
  if (n) await prune(deck);
  return n;
}
/** Remove review comments and the list of their authors. Returns the number of comment parts removed. */
export async function removeComments(deck: Deck): Promise<number> {
  let n = 0;
  for (const part of [PRES, ...deck.slides.map((s) => s.path)]) {
    const rels = part === PRES ? deck.rels : await readXml(deck.zip, relsPath(part));
    if (!rels) continue;
    const dead = relList(rels).filter((r) => /^(comments|commentAuthors|authors)$/.test(relType(r)));
    if (!dead.length) continue;
    n += dead.filter((r) => relType(r) === 'comments').length;
    dead.forEach((r) => r.remove());
    if (part !== PRES) writeXml(deck.zip, relsPath(part), rels);
  }
  await prune(deck);
  return n;
}
/** Remove a part the root of the package points to, such as the preview thumbnail. */
export async function removeRootPart(deck: Deck, type: string): Promise<boolean> {
  const root = await readXml(deck.zip, '_rels/.rels');
  const dead = root ? relList(root).filter((r) => relType(r) === type) : [];
  if (!root || !dead.length) return false;
  dead.forEach((r) => r.remove());
  writeXml(deck.zip, '_rels/.rels', root);
  await prune(deck);
  return true;
}

export interface MediaItem { path: string; name: string; bytes: Uint8Array; type: string; kind: 'image' | 'audio' | 'video' | 'embedded' }
export async function listMedia(zip: Zip, withEmbedded: boolean): Promise<MediaItem[]> {
  const out: MediaItem[] = [];
  for (const path of Object.keys(zip.files).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    if (zip.files[path].dir) continue;
    const media = path.startsWith('ppt/media/'), emb = path.startsWith('ppt/embeddings/');
    if (!media && !(emb && withEmbedded)) continue;
    const ext = extOf(path);
    const kind = emb ? 'embedded' : IMAGE_TYPES[ext] ? 'image' : /^(mp3|wav|m4a|wma|aac|ogg|aiff?)$/.test(ext) ? 'audio' : /^(mp4|m4v|mov|wmv|avi|mpe?g|webm)$/.test(ext) ? 'video' : 'image';
    out.push({ path, name: path.split('/').pop()!, bytes: await zip.file(path)!.async('uint8array'), type: IMAGE_TYPES[ext] ?? 'application/octet-stream', kind });
  }
  return out;
}

/** Pixel size of a PNG, JPEG, GIF, BMP or WebP image read from its header, or null. */
export function imageSize(b: Uint8Array): { width: number; height: number; type: string } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1], u16le = (i: number) => b[i] | (b[i + 1] << 8);
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) return { width: ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0, height: ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0, type: 'png' };
  if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { width: u16le(6), height: u16le(8), type: 'gif' };
  if (b.length > 26 && b[0] === 0x42 && b[1] === 0x4d) return { width: u16le(18) | (u16le(20) << 16), height: Math.abs((u16le(22) | (u16le(24) << 16)) | 0), type: 'bmp' };
  if (b.length > 30 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
    const tag = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (tag === 'VP8X') return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)), type: 'webp' };
    if (tag === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff, type: 'webp' };
    if (tag === 'VP8L') { const n = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1, type: 'webp' }; }
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: u16(i + 7), height: u16(i + 5), type: 'jpg' };
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
      i += 2 + u16(i + 2);
    }
  }
  return null;
}

export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export async function fileBytes(f: Blob): Promise<Uint8Array> { return bytesOf(f); }
