/**
 * EPUB read and write, with JSZip and the browser's XML parser. Reading follows the container, the
 * package (OPF), the spine and the table of contents (EPUB 3 nav or EPUB 2 NCX). Writing makes EPUB 3
 * with an NCX as well, so older readers show the contents too. Books with DRM (encrypted content) are
 * refused. Plain functions; ebooks.test.ts round-trips them.
 */
import type JSZip from 'jszip';

export interface EpubMeta {
  title: string; creators: string[]; language: string; identifier: string;
  description?: string; publisher?: string; date?: string; subjects?: string[];
}
export interface TocEntry { label: string; href: string; depth: number }
export interface ManifestItem { id: string; href: string; type: string; properties: string }
export interface EpubBook {
  zip: JSZip; opfPath: string; opf: Document; meta: EpubMeta;
  manifest: ManifestItem[]; spine: ManifestItem[]; toc: TocEntry[]; cover?: ManifestItem; version: string;
}

const OPF_NS = 'http://www.idpf.org/2007/opf';
const DC_NS = 'http://purl.org/dc/elements/1.1/';

export class DrmError extends Error {}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
/** A path inside the book from `rel`, relative to the file at `from`. */
export function resolvePath(from: string, rel: string): string {
  const clean = decodeURIComponent(rel.split('#')[0]);
  const parts = (clean.startsWith('/') ? clean.slice(1) : dirOf(from) + clean).split('/');
  const out: string[] = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}

function parseXml(text: string, what: string): Document {
  const doc = new DOMParser().parseFromString(text.replace(/^﻿/, ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(`This EPUB is damaged: its ${what} is not valid XML.`);
  return doc;
}
const byLocal = (root: Document | Element, name: string): Element[] => Array.from(root.getElementsByTagName('*')).filter((e) => e.localName === name);

/** True for an EPUB whose content is encrypted (DRM); font obfuscation alone is not DRM. */
export async function hasDrm(zip: JSZip): Promise<boolean> {
  if (zip.file('META-INF/rights.xml')) return true;
  const enc = zip.file('META-INF/encryption.xml');
  if (!enc) return false;
  const doc = new DOMParser().parseFromString(await enc.async('string'), 'application/xml');
  const FONT = /idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/;
  return byLocal(doc, 'EncryptedData').some((d) => {
    const alg = byLocal(d, 'EncryptionMethod')[0]?.getAttribute('Algorithm') ?? '';
    const uri = byLocal(d, 'CipherReference')[0]?.getAttribute('URI') ?? '';
    return !FONT.test(alg) && !/\.(otf|ttf|woff2?)$/i.test(uri);
  });
}

export async function readEpub(data: Uint8Array | ArrayBuffer | Blob): Promise<EpubBook> {
  const { default: JSZip } = await import('jszip');
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(data); } catch { throw new Error('This file is not an EPUB: it is not a ZIP package.'); }
  const container = zip.file('META-INF/container.xml');
  if (!container) throw new Error('This file is not an EPUB: it has no META-INF/container.xml.');
  if (await hasDrm(zip)) throw new DrmError('This EPUB is protected with DRM (its content is encrypted), so it cannot be opened or converted here. Open it in the app it was bought for.');
  const opfPath = byLocal(parseXml(await container.async('string'), 'container'), 'rootfile')[0]?.getAttribute('full-path') ?? '';
  const opfFile = opfPath && zip.file(opfPath);
  if (!opfFile) throw new Error('This EPUB is damaged: its package file is missing.');
  const opf = parseXml(await opfFile.async('string'), 'package file');
  const pkg = byLocal(opf, 'package')[0];
  const version = pkg?.getAttribute('version') ?? '2.0';
  const manifest: ManifestItem[] = byLocal(opf, 'item').map((i) => ({
    id: i.getAttribute('id') ?? '', href: resolvePath(opfPath, i.getAttribute('href') ?? ''), type: i.getAttribute('media-type') ?? '', properties: i.getAttribute('properties') ?? '',
  }));
  const byId = new Map(manifest.map((m) => [m.id, m]));
  const spineEl = byLocal(opf, 'spine')[0];
  const spine = byLocal(opf, 'itemref').filter((r) => r.getAttribute('linear') !== 'no').map((r) => byId.get(r.getAttribute('idref') ?? '')).filter((m): m is ManifestItem => !!m && zip.file(m.href) !== null);
  const dc = (name: string) => byLocal(opf, name).filter((e) => e.namespaceURI === DC_NS).map((e) => (e.textContent ?? '').trim()).filter(Boolean);
  const meta: EpubMeta = {
    title: dc('title')[0] ?? '', creators: dc('creator'), language: dc('language')[0] ?? '', identifier: dc('identifier')[0] ?? '',
    description: dc('description')[0], publisher: dc('publisher')[0], date: dc('date')[0], subjects: dc('subject'),
  };
  const coverId = byLocal(opf, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const cover = manifest.find((m) => /\bcover-image\b/.test(m.properties)) ?? (coverId ? byId.get(coverId) : undefined) ?? manifest.find((m) => /^image\//.test(m.type) && /cover/i.test(m.id + m.href));
  // Contents: the EPUB 3 navigation document, else the NCX.
  let toc: TocEntry[] = [];
  const nav = manifest.find((m) => /\bnav\b/.test(m.properties));
  if (nav && zip.file(nav.href)) {
    const doc = new DOMParser().parseFromString(await zip.file(nav.href)!.async('string'), 'text/html');
    const tocNav = Array.from(doc.querySelectorAll('nav')).find((n) => /\btoc\b/.test(n.getAttribute('epub:type') ?? n.getAttribute('type') ?? '')) ?? doc.querySelector('nav');
    const walk = (ol: Element | null, depth: number) => {
      for (const li of Array.from(ol?.children ?? []).filter((c) => c.localName === 'li')) {
        const a = Array.from(li.children).find((c) => c.localName === 'a' || c.localName === 'span');
        const href = a?.getAttribute('href');
        if (a && href) toc.push({ label: (a.textContent ?? '').replace(/\s+/g, ' ').trim(), href: resolvePath(nav.href, href) + (href.includes('#') ? href.slice(href.indexOf('#')) : ''), depth });
        walk(Array.from(li.children).find((c) => c.localName === 'ol') ?? null, depth + 1);
      }
    };
    walk(tocNav ? Array.from(tocNav.children).find((c) => c.localName === 'ol') ?? null : null, 0);
  }
  const ncx = byId.get(spineEl?.getAttribute('toc') ?? '') ?? manifest.find((m) => m.type === 'application/x-dtbncx+xml');
  if (!toc.length && ncx && zip.file(ncx.href)) {
    try {
      const doc = parseXml(await zip.file(ncx.href)!.async('string'), 'contents (NCX)');
      const walk = (parent: Element, depth: number) => {
        for (const p of Array.from(parent.children).filter((c) => c.localName === 'navPoint')) {
          const label = (byLocal(p, 'text')[0]?.textContent ?? '').replace(/\s+/g, ' ').trim();
          const src = byLocal(p, 'content')[0]?.getAttribute('src') ?? '';
          if (src) toc.push({ label, href: resolvePath(ncx.href, src) + (src.includes('#') ? src.slice(src.indexOf('#')) : ''), depth });
          walk(p, depth + 1);
        }
      };
      const map = byLocal(doc, 'navMap')[0];
      if (map) walk(map, 0);
    } catch { toc = []; }
  }
  if (!toc.length) toc = spine.map((s, i) => ({ label: `Section ${i + 1}`, href: s.href, depth: 0 }));
  return { zip, opfPath, opf, meta, manifest, spine, toc, cover, version };
}

/** A content document as a DOM, read as XHTML and, when that fails (many books are sloppy), as HTML. */
export async function chapterDoc(book: EpubBook, href: string): Promise<Document> {
  const text = await book.zip.file(href)?.async('string') ?? '';
  const x = new DOMParser().parseFromString(text, 'application/xhtml+xml');
  if (!x.getElementsByTagName('parsererror').length && x.body) return x;
  return new DOMParser().parseFromString(text, 'text/html');
}

const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
export const mimeOf = (path: string) => MIME[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
const toBase64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

/**
 * The whole book as one HTML body: each spine document in a <section id="ch-N">, links between them
 * pointing inside the page, pictures as data URLs (`images: 'inline'`), kept as paths (`'path'`) or dropped.
 */
export async function bookHtml(book: EpubBook, images: 'inline' | 'path' | 'drop' = 'inline'): Promise<{ html: string; pictures: { path: string; data: Uint8Array; type: string }[] }> {
  const index = new Map(book.spine.map((s, i) => [s.href, i]));
  const pictures: { path: string; data: Uint8Array; type: string }[] = [];
  const sections: string[] = [];
  for (const [i, item] of book.spine.entries()) {
    const doc = await chapterDoc(book, item.href);
    const body = doc.body ?? doc.documentElement;
    for (const el of Array.from(body.querySelectorAll('script, style, link, iframe, object, embed, form'))) el.remove();
    for (const img of Array.from(body.querySelectorAll('img, image'))) {
      const attr = img.localName === 'image' ? (img.getAttribute('href') !== null ? 'href' : 'xlink:href') : 'src';
      const src = img.getAttribute(attr) ?? img.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? '';
      const path = resolvePath(item.href, src);
      const file = !/^[a-z]+:/i.test(src) ? book.zip.file(path) : null;
      if (!file || images === 'drop') { img.replaceWith(doc.createTextNode(img.getAttribute('alt') ? `[${img.getAttribute('alt')}]` : '')); continue; }
      const data = await file.async('uint8array');
      let url: string;
      if (images === 'inline') url = `data:${mimeOf(path)};base64,${toBase64(data)}`;
      else { const name = `images/${path.split('/').pop()}`; if (!pictures.some((p) => p.path === name)) pictures.push({ path: name, data, type: mimeOf(path) }); url = name; }
      if (img.localName === 'image') {
        const out = doc.createElement('img'); out.setAttribute('src', url); out.setAttribute('alt', '');
        (img.closest('svg') ?? img).replaceWith(out);
      } else img.setAttribute('src', url);
    }
    for (const a of Array.from(body.querySelectorAll('a[href]'))) {
      const href = a.getAttribute('href') ?? '';
      if (/^[a-z]+:/i.test(href)) continue;
      const target = href.startsWith('#') ? item.href : resolvePath(item.href, href);
      const n = index.get(target);
      const frag = href.includes('#') ? href.slice(href.indexOf('#') + 1) : '';
      if (n === undefined) a.removeAttribute('href'); else a.setAttribute('href', frag ? `#${frag}` : `#ch-${n + 1}`);
    }
    for (const el of Array.from(body.querySelectorAll('*'))) for (const at of Array.from(el.attributes)) if (/^on/i.test(at.name) || at.name === 'style' || at.name === 'class') el.removeAttribute(at.name);
    sections.push(`<section id="ch-${i + 1}">${serializeChildren(body)}</section>`);
  }
  return { html: sections.join('\n'), pictures };
}

/** The children of an element as markup, without the XHTML namespace repeated on each. */
export function serializeChildren(el: Element): string {
  const s = new XMLSerializer();
  return Array.from(el.childNodes).map((n) => s.serializeToString(n)).join('').replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '');
}

const BLOCK = new Set(['p', 'div', 'section', 'article', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'tr', 'table', 'ul', 'ol', 'br', 'hr', 'figure', 'figcaption', 'dt', 'dd', 'header', 'footer', 'aside']);
/** Plain text from HTML: one line per block, a blank line between paragraphs, list items with a dash. */
export function htmlText(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  let out = '';
  const walk = (n: Node) => {
    if (n.nodeType === 3) { out += (n.textContent ?? '').replace(/\s+/g, ' '); return; }
    if (n.nodeType !== 1) return;
    const tag = (n as Element).localName;
    if (tag === 'pre') { out += `\n\n${n.textContent ?? ''}\n\n`; return; }
    if (tag === 'br') { out += '\n'; return; }
    const block = BLOCK.has(tag);
    if (block) out += /^h\d$|^p$|^section$|^blockquote$|^table$/.test(tag) ? '\n\n' : '\n';
    if (tag === 'li') out += '- ';
    if (tag === 'td' || tag === 'th') out += '\t';
    n.childNodes.forEach(walk);
    if (block) out += '\n';
  };
  walk(doc.body);
  return out.split('\n').map((l) => l.replace(/^[ \t]+(?=\S)/, (m) => (m.includes('\t') ? m : '')).replace(/[ \t]+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

// ----------------------------------------------------------------------------------------- writing

export interface NewChapter { title: string; /** XHTML for inside <body>. */ body: string }
export interface Resource { path: string; data: Uint8Array; type: string }
export interface NewBook { meta: Partial<EpubMeta> & { title: string }; chapters: NewChapter[]; resources?: Resource[]; cover?: Resource; css?: string }

export const BOOK_CSS = 'body{font-family:serif;line-height:1.5;margin:0 5%}h1,h2,h3{font-family:sans-serif;line-height:1.25}img{max-width:100%;height:auto}pre{white-space:pre-wrap;font-size:.9em}table{border-collapse:collapse}td,th{border:1px solid #999;padding:.2em .4em}blockquote{margin-left:1.5em;font-style:italic}';

const uuid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`);
const xhtml = (title: string, body: string, lang: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${esc(lang)}" lang="${esc(lang)}">
<head><meta charset="UTF-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="../style.css"/></head>
<body>
${body}
</body>
</html>
`;

/** A new EPUB 3 file. Chapters become text/chNNN.xhtml; resources keep their paths under OEBPS/. */
export async function buildEpub(b: NewBook): Promise<Uint8Array> {
  if (!b.chapters.length) throw new Error('There is nothing to put in the book.');
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n');
  const lang = b.meta.language || 'en';
  const id = b.meta.identifier || `urn:uuid:${uuid()}`;
  const names = b.chapters.map((_, i) => `text/ch${String(i + 1).padStart(3, '0')}.xhtml`);
  b.chapters.forEach((c, i) => zip.file(`OEBPS/${names[i]}`, xhtml(c.title, c.body, lang)));
  zip.file('OEBPS/style.css', b.css ?? BOOK_CSS);
  const resources = [...(b.resources ?? [])];
  if (b.cover) {
    resources.push(b.cover);
    zip.file('OEBPS/text/cover.xhtml', xhtml('Cover', `<div style="text-align:center"><img src="../${esc(b.cover.path)}" alt="Cover" style="max-height:95vh"/></div>`, lang));
  }
  for (const r of resources) zip.file(`OEBPS/${r.path}`, r.data);
  const navList = b.chapters.map((c, i) => `<li><a href="${names[i]}">${esc(c.title)}</a></li>`).join('\n');
  zip.file('OEBPS/nav.xhtml', `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${esc(lang)}"><head><meta charset="UTF-8"/><title>Contents</title></head><body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>\n${navList}\n</ol></nav></body></html>\n`);
  zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${esc(id)}"/></head><docTitle><text>${esc(b.meta.title)}</text></docTitle><navMap>\n${b.chapters.map((c, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(c.title)}</text></navLabel><content src="${names[i]}"/></navPoint>`).join('\n')}\n</navMap></ncx>\n`);
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const metaXml = [
    `<dc:identifier id="bookid">${esc(id)}</dc:identifier>`, `<dc:title>${esc(b.meta.title)}</dc:title>`, `<dc:language>${esc(lang)}</dc:language>`,
    ...(b.meta.creators ?? []).filter(Boolean).map((c) => `<dc:creator>${esc(c)}</dc:creator>`),
    ...(b.meta.publisher ? [`<dc:publisher>${esc(b.meta.publisher)}</dc:publisher>`] : []), ...(b.meta.description ? [`<dc:description>${esc(b.meta.description)}</dc:description>`] : []),
    ...(b.meta.date ? [`<dc:date>${esc(b.meta.date)}</dc:date>`] : []), ...(b.meta.subjects ?? []).filter(Boolean).map((s) => `<dc:subject>${esc(s)}</dc:subject>`),
    `<meta property="dcterms:modified">${modified}</meta>`, ...(b.cover ? ['<meta name="cover" content="cover-image"/>'] : []),
  ].join('\n    ');
  const items = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>', '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="style.css" media-type="text/css"/>',
    ...(b.cover ? [`<item id="cover-image" href="${esc(b.cover.path)}" media-type="${esc(b.cover.type)}" properties="cover-image"/>`, '<item id="cover" href="text/cover.xhtml" media-type="application/xhtml+xml"/>'] : []),
    ...names.map((n, i) => `<item id="ch${i + 1}" href="${n}" media-type="application/xhtml+xml"/>`),
    ...(b.resources ?? []).map((r, i) => `<item id="res${i + 1}" href="${esc(r.path)}" media-type="${esc(r.type)}"/>`),
  ].join('\n    ');
  const spine = [...(b.cover ? ['<itemref idref="cover" linear="no"/>'] : []), ...names.map((_, i) => `<itemref idref="ch${i + 1}"/>`)].join('\n    ');
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="${OPF_NS}" version="3.0" unique-identifier="bookid" xml:lang="${esc(lang)}">\n  <metadata xmlns:dc="${DC_NS}">\n    ${metaXml}\n  </metadata>\n  <manifest>\n    ${items}\n  </manifest>\n  <spine toc="ncx">\n    ${spine}\n  </spine>\n</package>\n`);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/epub+zip' });
}

/**
 * Chapters from an HTML document: a new chapter at each top-level heading of the chosen level (the
 * highest one used when 'auto'), pictures given as data URLs moved into the book, scripts, styles and
 * event attributes removed, and the result written as XHTML.
 */
export function htmlToChapters(html: string, fallbackTitle: string, split: 'auto' | 'h1' | 'h2' | 'none' = 'auto'): { chapters: NewChapter[]; resources: Resource[]; missingImages: number } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const body = doc.body;
  for (const el of Array.from(body.querySelectorAll('script, style, link, meta, iframe, object, embed, form, input, button, noscript'))) el.remove();
  for (const el of Array.from(body.querySelectorAll('*'))) {
    for (const at of Array.from(el.attributes)) {
      if (/^on/i.test(at.name) || (/^(href|src)$/i.test(at.name) && /^\s*javascript:/i.test(at.value)) || !/^[a-z_][\w.-]*$/i.test(at.name)) el.removeAttribute(at.name);
    }
  }
  const resources: Resource[] = [];
  let missingImages = 0;
  for (const img of Array.from(body.querySelectorAll('img'))) {
    const src = img.getAttribute('src') ?? '';
    const m = /^data:(image\/[\w.+-]+);base64,(.*)$/i.exec(src.replace(/\s/g, ''));
    if (m) {
      const ext = m[1].split('/')[1].replace('jpeg', 'jpg').replace(/\+.*/, '');
      const path = `images/img${resources.length + 1}.${ext}`;
      resources.push({ path, data: Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), type: m[1] });
      img.setAttribute('src', `../${path}`);
    } else {
      missingImages++;
      img.replaceWith(doc.createTextNode(img.getAttribute('alt') ? `[${img.getAttribute('alt')}]` : ''));
    }
    if (!img.getAttribute('alt')) img.setAttribute('alt', '');
  }
  const top = Array.from(body.children);
  const level = split === 'none' ? null : split !== 'auto' ? split : top.some((e) => e.localName === 'h1') ? 'h1' : top.some((e) => e.localName === 'h2') ? 'h2' : null;
  const groups: { title: string; nodes: Node[] }[] = [];
  let cur: { title: string; nodes: Node[] } = { title: '', nodes: [] };
  for (const n of Array.from(body.childNodes)) {
    if (level && n.nodeType === 1 && (n as Element).localName === level) {
      if (cur.nodes.some((x) => (x.textContent ?? '').trim() || (x as Element).querySelector?.('img'))) groups.push(cur);
      cur = { title: (n.textContent ?? '').replace(/\s+/g, ' ').trim(), nodes: [] };
    }
    cur.nodes.push(n);
  }
  if (cur.nodes.length) groups.push(cur);
  const s = new XMLSerializer();
  const chapters = groups.map((g, i) => ({
    title: g.title || (i === 0 && groups.length > 1 ? 'Opening' : groups.length === 1 ? fallbackTitle : `Part ${i + 1}`),
    body: g.nodes.map((n) => s.serializeToString(n)).join('').replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '') || '<p/>',
  }));
  return { chapters, resources, missingImages };
}

/** Plain text as chapters: paragraphs at blank lines; a line in capitals or starting "Chapter" opens a chapter. */
export function textToChapters(text: string, title: string): NewChapter[] {
  const paras = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chapters: NewChapter[] = [];
  let cur: NewChapter | null = null;
  for (const p of paras) {
    const head = !p.includes('\n') && p.length < 80 && (/^(chapter|part|book|section|prologue|epilogue)\b/i.test(p) || (/^[^a-z]*[A-Z][^a-z]*$/.test(p) && p.length > 2));
    if (head) { cur = { title: p, body: `<h1>${esc(p)}</h1>` }; chapters.push(cur); continue; }
    if (!cur) { cur = { title, body: '' }; chapters.push(cur); }
    cur.body += `<p>${esc(p).replace(/\n/g, '<br/>')}</p>`;
  }
  return chapters.length ? chapters : [{ title, body: '<p/>' }];
}

// ------------------------------------------------------------------------------------------ editing

export interface MetaEdit { title?: string; creators?: string[]; language?: string; description?: string; publisher?: string; date?: string; subjects?: string[]; cover?: { data: Uint8Array; type: string } }

/** A copy of the book with new metadata and, optionally, a new cover. Empty fields are left as they were. */
export async function editEpub(data: Uint8Array, edit: MetaEdit): Promise<{ bytes: Uint8Array; before: EpubMeta; after: EpubMeta }> {
  const book = await readEpub(data);
  const { opf, zip, opfPath } = book;
  const metadata = byLocal(opf, 'metadata')[0];
  if (!metadata) throw new Error('This EPUB is damaged: its package has no metadata.');
  const setDc = (name: string, values: string[] | undefined) => {
    if (!values) return;
    for (const e of byLocal(metadata, name).filter((x) => x.namespaceURI === DC_NS)) {
      const id = e.getAttribute('id');
      if (id) for (const r of byLocal(metadata, 'meta').filter((m) => m.getAttribute('refines') === `#${id}`)) r.remove();
      e.remove();
    }
    for (const v of values) { const e = opf.createElementNS(DC_NS, `dc:${name}`); e.textContent = v; metadata.appendChild(e); }
  };
  const one = (v?: string) => (v && v.trim() ? [v.trim()] : undefined);
  setDc('title', one(edit.title));
  setDc('creator', edit.creators?.filter((c) => c.trim()).length ? edit.creators.map((c) => c.trim()).filter(Boolean) : undefined);
  setDc('language', one(edit.language));
  setDc('description', one(edit.description));
  setDc('publisher', one(edit.publisher));
  setDc('date', one(edit.date));
  setDc('subject', edit.subjects?.filter((s) => s.trim()).length ? edit.subjects.map((s) => s.trim()).filter(Boolean) : undefined);
  if (edit.cover) {
    const ext = edit.cover.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg';
    const old = book.cover;
    if (old && old.type === edit.cover.type) zip.file(old.href, edit.cover.data);
    else {
      const manifestEl = byLocal(opf, 'manifest')[0];
      for (const it of byLocal(manifestEl, 'item')) if (/\bcover-image\b/.test(it.getAttribute('properties') ?? '')) it.setAttribute('properties', (it.getAttribute('properties') ?? '').replace(/\bcover-image\b/, '').trim());
      let id = 'devvy-cover', n = 1;
      while (book.manifest.some((m) => m.id === id)) id = `devvy-cover-${n++}`;
      const href = `${id}.${ext}`;
      const item = opf.createElementNS(OPF_NS, 'item');
      item.setAttribute('id', id); item.setAttribute('href', href); item.setAttribute('media-type', edit.cover.type);
      if (book.version.startsWith('3')) item.setAttribute('properties', 'cover-image');
      manifestEl.appendChild(item);
      zip.file(resolvePath(opfPath, href), edit.cover.data);
      for (const m of byLocal(metadata, 'meta').filter((x) => x.getAttribute('name') === 'cover')) m.remove();
      const meta = opf.createElementNS(OPF_NS, 'meta'); meta.setAttribute('name', 'cover'); meta.setAttribute('content', id); metadata.appendChild(meta);
      // A cover page that showed the old picture now shows the new one.
      if (old) for (const page of book.manifest.filter((m) => /xhtml|html/.test(m.type) && /cover/i.test(m.id + m.href))) {
        const f = zip.file(page.href);
        if (f) { const rel = relPath(page.href, resolvePath(opfPath, href)); zip.file(page.href, (await f.async('string')).split(relPath(page.href, old.href)).join(rel)); }
      }
    }
  }
  const modified = byLocal(metadata, 'meta').find((m) => m.getAttribute('property') === 'dcterms:modified');
  if (modified) modified.textContent = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  zip.file(opfPath, new XMLSerializer().serializeToString(opf));
  const bytes = await repack(zip);
  return { bytes, before: book.meta, after: (await readEpub(bytes)).meta };
}

function relPath(from: string, to: string): string {
  const a = dirOf(from).split('/').filter(Boolean), b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

/** Save a book's ZIP with the mimetype entry first and uncompressed, as the EPUB container requires. */
export async function repack(zip: JSZip): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const out = new JSZip();
  out.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  for (const [name, f] of Object.entries(zip.files)) if (!f.dir && name !== 'mimetype') out.file(name, await f.async('uint8array'));
  return out.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/epub+zip' });
}

