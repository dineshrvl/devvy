/**
 * OpenDocument text (.odt) on this device: read it into HTML (headings, paragraphs, bold, italic, underline,
 * strikethrough, links, lists, tables with merged cells, pictures, footnotes) and write HTML back out as an
 * .odt that LibreOffice, Word and Google Docs open. Spreadsheets (.ods) are read and written by SheetJS;
 * presentations (.odp) go through LibreOffice on the engine. Import inside `run`.
 */
import { escHtml } from './_docText';

export const ODF_NS = {
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0',
  style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
  text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
  table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0',
  fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
  xlink: 'http://www.w3.org/1999/xlink',
  dc: 'http://purl.org/dc/elements/1.1/',
  meta: 'urn:oasis:names:tc:opendocument:xmlns:meta:1.0',
  svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0',
  manifest: 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0',
} as const;
export const ODT_MIME = 'application/vnd.oasis.opendocument.text';

interface TextStyle { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; sup?: boolean; sub?: boolean; color?: string; align?: string; mono?: boolean; parent?: string; heading?: number; listNumbered?: boolean[] }

export interface OdtRead { html: string; title: string; paragraphs: number; tables: number; images: number; notes: number }

const attr = (el: Element, ns: keyof typeof ODF_NS, name: string) => el.getAttributeNS(ODF_NS[ns], name) ?? el.getAttribute(`${ns}:${name}`);
const kids = (el: Element) => Array.from(el.childNodes);
const local = (n: Node) => (n as Element).localName;

function readStyles(docs: Document[]): Map<string, TextStyle> {
  const map = new Map<string, TextStyle>();
  for (const doc of docs) {
    for (const s of Array.from(doc.getElementsByTagNameNS(ODF_NS.style, 'style'))) {
      const name = attr(s, 'style', 'name');
      if (!name) continue;
      const st: TextStyle = { parent: attr(s, 'style', 'parent-style-name') ?? undefined };
      const tp = s.getElementsByTagNameNS(ODF_NS.style, 'text-properties')[0];
      if (tp) {
        const w = attr(tp, 'fo', 'font-weight'); if (w) st.bold = w === 'bold' || Number(w) >= 600;
        const i = attr(tp, 'fo', 'font-style'); if (i) st.italic = i === 'italic' || i === 'oblique';
        const u = attr(tp, 'style', 'text-underline-style'); if (u) st.underline = u !== 'none';
        const l = attr(tp, 'style', 'text-line-through-style'); if (l) st.strike = l !== 'none';
        const pos = attr(tp, 'style', 'text-position');
        if (pos) { if (/^super|^\d+%/.test(pos) && !/^-/.test(pos) && !/^0%/.test(pos)) st.sup = true; if (/^sub|^-/.test(pos)) st.sub = true; }
        const c = attr(tp, 'fo', 'color'); if (c && c !== '#000000') st.color = c;
        const f = attr(tp, 'style', 'font-name'); if (f && /mono|courier|consol|code/i.test(f)) st.mono = true;
      }
      const pp = s.getElementsByTagNameNS(ODF_NS.style, 'paragraph-properties')[0];
      const al = pp && attr(pp, 'fo', 'text-align');
      if (al && al !== 'start' && al !== 'left' && al !== 'justify') st.align = al === 'end' ? 'right' : al;
      const lvl = attr(s, 'style', 'default-outline-level');
      if (lvl) st.heading = Number(lvl);
      map.set(name, st);
    }
    for (const ls of Array.from(doc.getElementsByTagNameNS(ODF_NS.text, 'list-style'))) {
      const name = attr(ls, 'style', 'name');
      if (!name) continue;
      const levels: boolean[] = [];
      for (const lv of Array.from(ls.children)) levels[Number(attr(lv, 'text', 'level') ?? 1) - 1] = lv.localName === 'list-level-style-number' && !!(attr(lv, 'style', 'num-format') ?? '1');
      map.set(`list:${name}`, { listNumbered: levels });
    }
  }
  return map;
}

/** The style with its parents' properties filled in. */
function resolved(styles: Map<string, TextStyle>, name: string | null): TextStyle {
  const out: TextStyle = {};
  const seen = new Set<string>();
  let n = name;
  while (n && !seen.has(n)) {
    seen.add(n);
    const s = styles.get(n);
    if (!s) {
      const h = /^Heading_20_(\d)$/.exec(n);
      if (h && out.heading === undefined) out.heading = Number(h[1]);
      break;
    }
    for (const k of Object.keys(s) as (keyof TextStyle)[]) if (k !== 'parent' && out[k] === undefined) (out as any)[k] = s[k];
    if (/^Heading_20_(\d)$/.test(n) && out.heading === undefined) out.heading = Number(/(\d)$/.exec(n)![1]);
    n = s.parent ?? null;
  }
  return out;
}

const wrap = (html: string, st: TextStyle) => {
  let h = html;
  if (!h) return h;
  if (st.mono) h = `<code>${h}</code>`;
  if (st.bold) h = `<strong>${h}</strong>`;
  if (st.italic) h = `<em>${h}</em>`;
  if (st.underline) h = `<u>${h}</u>`;
  if (st.strike) h = `<s>${h}</s>`;
  if (st.sup) h = `<sup>${h}</sup>`;
  if (st.sub) h = `<sub>${h}</sub>`;
  if (st.color && /^#[0-9a-f]{6}$/i.test(st.color)) h = `<span style="color:${st.color}">${h}</span>`;
  return h;
};

/** Read an .odt (or a flat .fodt) into HTML. Pictures are embedded as data URLs. */
export async function readOdt(src: Blob | Uint8Array): Promise<OdtRead> {
  const bytes = ArrayBuffer.isView(src) ? new Uint8Array(src.buffer, src.byteOffset, src.byteLength) : new Uint8Array(await (src as Blob).arrayBuffer());
  const parser = new DOMParser();
  let content: Document, styleDoc: Document | null = null, metaDoc: Document | null = null;
  let zip: import('jszip') | null = null;
  const head = new TextDecoder().decode(bytes.subarray(0, 200));
  if (/^\s*<\?xml|^\s*<office:document/.test(head)) {
    content = parser.parseFromString(new TextDecoder().decode(bytes), 'application/xml');
    styleDoc = content; metaDoc = content;
  } else {
    const JSZip = (await import('jszip')).default;
    try { zip = await JSZip.loadAsync(bytes); } catch { throw new Error('This file could not be read as an OpenDocument text (.odt): it is not a zip package.'); }
    const mt = await zip.file('mimetype')?.async('string');
    if (mt && mt.trim() !== ODT_MIME && !mt.includes('opendocument.text')) {
      throw new Error(mt.includes('spreadsheet') ? 'This is an OpenDocument spreadsheet (.ods). Use Excel Convert for it.' : mt.includes('presentation') ? 'This is an OpenDocument presentation (.odp). Use PowerPoint Convert for it.' : `This is not an OpenDocument text file (it says it is ${mt.trim()}).`);
    }
    const c = await zip.file('content.xml')?.async('string');
    if (!c) throw new Error('This file has no content.xml, so it is not an OpenDocument text (.odt).');
    content = parser.parseFromString(c, 'application/xml');
    const s = await zip.file('styles.xml')?.async('string');
    if (s) styleDoc = parser.parseFromString(s, 'application/xml');
    const m = await zip.file('meta.xml')?.async('string');
    if (m) metaDoc = parser.parseFromString(m, 'application/xml');
  }
  if (content.getElementsByTagName('parsererror').length) throw new Error('The text of this OpenDocument file is not valid XML.');
  const styles = readStyles([styleDoc, content].filter(Boolean) as Document[]);
  const title = metaDoc?.getElementsByTagNameNS(ODF_NS.dc, 'title')[0]?.textContent?.trim() ?? '';
  const body = content.getElementsByTagNameNS(ODF_NS.office, 'text')[0];
  if (!body) throw new Error('This OpenDocument file has no text body. Spreadsheets and presentations are converted by Excel Convert and PowerPoint Convert.');
  const notes: string[] = [];
  let paragraphs = 0, tables = 0, images = 0;

  const picture = async (frame: Element): Promise<string> => {
    const img = frame.getElementsByTagNameNS(ODF_NS.draw, 'image')[0];
    if (!img) return '';
    const href = attr(img, 'xlink', 'href') ?? '';
    const alt = frame.getElementsByTagNameNS(ODF_NS.svg, 'title')[0]?.textContent ?? attr(frame, 'draw', 'name') ?? '';
    const bin = img.getElementsByTagNameNS(ODF_NS.office, 'binary-data')[0]?.textContent?.replace(/\s+/g, '');
    let data = '';
    const ext = /\.(\w+)$/.exec(href)?.[1]?.toLowerCase() ?? 'png';
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/png';
    if (bin) data = `data:${mime};base64,${bin}`;
    else if (zip && href && !/^[a-z]+:/i.test(href)) {
      const f = zip.file(href.replace(/^\.\//, ''));
      if (f) data = `data:${mime};base64,${await f.async('base64')}`;
    }
    if (!data) return '';
    images++;
    const w = attr(frame, 'svg', 'width'), h = attr(frame, 'svg', 'height');
    const px = (v: string | null) => { const m = /^([\d.]+)(cm|mm|in|pt|px)?$/.exec(v ?? ''); if (!m) return 0; const n = parseFloat(m[1]); return Math.round(m[2] === 'cm' ? n * 37.8 : m[2] === 'mm' ? n * 3.78 : m[2] === 'in' ? n * 96 : m[2] === 'pt' ? n * 96 / 72 : n); };
    const size = px(w) && px(h) ? ` width="${px(w)}" height="${px(h)}"` : '';
    return `<img src="${data}" alt="${escHtml(alt)}"${size}>`;
  };

  const inline = async (el: Element, outer: TextStyle = {}): Promise<string> => {
    let out = '';
    for (const n of kids(el)) {
      if (n.nodeType === 3) { out += escHtml((n.textContent ?? '').replace(/\s+/g, ' ')); continue; }
      if (n.nodeType !== 1) continue;
      const e = n as Element;
      switch (local(e)) {
        case 's': out += ' '.repeat(Math.max(1, Number(attr(e, 'text', 'c') ?? 1))).replace(/ /g, '&nbsp;').replace(/^&nbsp;/, ' '); break;
        case 'tab': out += '\t'; break;
        case 'line-break': out += '<br>'; break;
        case 'span': {
          const st = resolved(styles, attr(e, 'text', 'style-name'));
          out += wrap(await inline(e, st), { ...st, bold: st.bold && !outer.bold, italic: st.italic && !outer.italic, underline: st.underline && !outer.underline });
          break;
        }
        case 'a': {
          const href = attr(e, 'xlink', 'href') ?? '';
          const inner = await inline(e, outer);
          out += /^(https?:|mailto:|tel:|#)/i.test(href) ? `<a href="${escHtml(href)}">${inner}</a>` : inner;
          break;
        }
        case 'note': {
          const cit = e.getElementsByTagNameNS(ODF_NS.text, 'note-citation')[0]?.textContent ?? String(notes.length + 1);
          const nb = e.getElementsByTagNameNS(ODF_NS.text, 'note-body')[0];
          notes.push(nb ? (await blocks(nb)).replace(/^<p[^>]*>|<\/p>\s*$/g, '') : '');
          out += `<sup>[${escHtml(cit)}]</sup>`;
          break;
        }
        case 'frame': {
          const tb = e.getElementsByTagNameNS(ODF_NS.draw, 'text-box')[0];
          out += tb ? await inline(tb, outer) : await picture(e);
          break;
        }
        case 'p': case 'h': out += ` ${await inline(e, outer)}`; break;
        case 'bookmark': case 'bookmark-start': case 'bookmark-end': case 'soft-page-break': case 'annotation': case 'annotation-end': case 'reference-mark': break;
        default: out += await inline(e, outer);
      }
    }
    return out;
  };

  const listNumbered = (el: Element, level: number, inherited: string | null): boolean => {
    const name = attr(el, 'text', 'style-name') ?? inherited;
    const l = name ? styles.get(`list:${name}`)?.listNumbered : undefined;
    return !!l?.[Math.min(level, (l?.length ?? 1) - 1)];
  };

  const list = async (el: Element, level: number, inheritedStyle: string | null): Promise<string> => {
    const styleName = attr(el, 'text', 'style-name') ?? inheritedStyle;
    const tag = listNumbered(el, level, inheritedStyle) ? 'ol' : 'ul';
    let out = `<${tag}>`;
    for (const item of Array.from(el.children)) {
      if (item.localName !== 'list-item' && item.localName !== 'list-header') continue;
      let li = '';
      for (const c of Array.from(item.children)) {
        if (c.localName === 'list') li += await list(c, level + 1, styleName);
        else if (c.localName === 'p' || c.localName === 'h') { paragraphs++; li += (li && !li.endsWith('>') ? '<br>' : '') + wrap(await inline(c), resolved(styles, attr(c, 'text', 'style-name'))); }
        else li += await blocks(c);
      }
      out += `<li>${li}</li>`;
    }
    return `${out}</${tag}>`;
  };

  const table = async (el: Element): Promise<string> => {
    tables++;
    const rows: Element[] = [];
    const collect = (e: Element, header: boolean) => {
      for (const c of Array.from(e.children)) {
        if (c.localName === 'table-row') { if (header) c.setAttribute('data-header', '1'); rows.push(c); }
        else if (c.localName === 'table-header-rows') collect(c, true);
        else if (c.localName === 'table-rows' || c.localName === 'table-row-group') collect(c, header);
      }
    };
    collect(el, false);
    let out = '<table>';
    for (const r of rows) {
      const header = r.getAttribute('data-header') === '1';
      out += '<tr>';
      for (const c of Array.from(r.children)) {
        if (c.localName !== 'table-cell') continue;
        const cs = Number(attr(c, 'table', 'number-columns-spanned') ?? 1), rs = Number(attr(c, 'table', 'number-rows-spanned') ?? 1);
        const span = `${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}`;
        const repeat = Math.min(50, Number(attr(c, 'table', 'number-columns-repeated') ?? 1));
        // A cell of plain paragraphs is shown as lines; lists and tables inside a cell stay as they are.
        const b = (await blocks(c)).trim();
        const inner = /^<p[^>]*>[\s\S]*<\/p>$/.test(b) && !/<(table|ul|ol|h\d)[\s>]/.test(b) ? b.replace(/<\/p>\s*<p[^>]*>/g, '<br>').replace(/^<p[^>]*>|<\/p>$/g, '') : b;
        for (let i = 0; i < repeat; i++) out += header ? `<th${span}>${inner.replace(/^<strong>([\s\S]*)<\/strong>$/, '$1')}</th>` : `<td${span}>${inner}</td>`;
      }
      out += '</tr>';
    }
    return `${out}</table>`;
  };

  const blocks = async (el: Element): Promise<string> => {
    let out = '';
    for (const c of Array.from(el.children)) {
      switch (c.localName) {
        case 'h': {
          paragraphs++;
          const lvl = Math.min(6, Math.max(1, Number(attr(c, 'text', 'outline-level') ?? resolved(styles, attr(c, 'text', 'style-name')).heading ?? 1)));
          out += `<h${lvl}>${await inline(c)}</h${lvl}>\n`;
          break;
        }
        case 'p': {
          paragraphs++;
          const st = resolved(styles, attr(c, 'text', 'style-name'));
          const inner = wrap(await inline(c), { ...st, align: undefined });
          if (st.heading && inner.trim()) { const l = Math.min(6, st.heading); out += `<h${l}>${inner}</h${l}>\n`; break; }
          out += `<p${st.align ? ` style="text-align:${st.align}"` : ''}>${inner}</p>\n`;
          break;
        }
        case 'list': out += `${await list(c, 0, null)}\n`; break;
        case 'table': out += `${await table(c)}\n`; break;
        case 'section': case 'index-body': case 'text-box': case 'deletion': out += await blocks(c); break;
        case 'table-of-content': case 'alphabetical-index': case 'illustration-index': case 'table-index': case 'bibliography': {
          const b = c.getElementsByTagNameNS(ODF_NS.text, 'index-body')[0];
          if (b) out += await blocks(b);
          break;
        }
        case 'frame': out += `<p>${await picture(c)}</p>\n`; break;
        default: break;
      }
    }
    return out;
  };

  // Tracked deletions are kept in the file but are not part of the text.
  for (const d of Array.from(body.getElementsByTagNameNS(ODF_NS.text, 'tracked-changes'))) d.parentNode?.removeChild(d);
  let html = await blocks(body);
  if (notes.length) html += `<hr>\n<ol class="notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ol>\n`;
  return { html, title, paragraphs, tables, images, notes: notes.length };
}

// ---------------------------------------------------------------- writing

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Run { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; sup?: boolean; sub?: boolean; mono?: boolean }
const runKey = (r: Run) => ['bold', 'italic', 'underline', 'strike', 'sup', 'sub', 'mono'].filter((k) => r[k as keyof Run]).join('-');

/**
 * Write HTML (as made by the readers here: headings, paragraphs, lists, tables, links, pictures as data URLs,
 * bold, italic, underline, strikethrough, superscript, subscript, code) as an .odt package.
 */
export async function htmlToOdt(html: string, o: { title?: string } = {}): Promise<{ blob: Blob; paragraphs: number; tables: number; images: number }> {
  const root = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html').body;
  const runStyles = new Map<string, Run>();
  const pictures: { path: string; data: Uint8Array; mime: string }[] = [];
  let paragraphs = 0, tables = 0, listCount = 0;
  const textStyle = (r: Run) => {
    const k = runKey(r);
    if (!k) return '';
    if (!runStyles.has(k)) runStyles.set(k, r);
    return `T_${k}`;
  };

  const inline = (n: Node, r: Run): string => {
    if (n.nodeType === 3) {
      const t = xmlEsc((n.textContent ?? '').replace(/\s+/g, ' ')).replace(/ {2,}/g, (m) => ` <text:s text:c="${m.length - 1}"/>`).replace(/\t/g, '<text:tab/>');
      const st = textStyle(r);
      return st && t ? `<text:span text:style-name="${st}">${t}</text:span>` : t;
    }
    if (n.nodeType !== 1) return '';
    const e = n as HTMLElement;
    const tag = e.tagName;
    const next: Run = { ...r };
    if (tag === 'B' || tag === 'STRONG' || /font-weight:\s*(bold|[6-9]00)/i.test(e.getAttribute('style') ?? '')) next.bold = true;
    if (tag === 'I' || tag === 'EM' || /font-style:\s*italic/i.test(e.getAttribute('style') ?? '')) next.italic = true;
    if (tag === 'U' || tag === 'INS') next.underline = true;
    if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') next.strike = true;
    if (tag === 'SUP') next.sup = true;
    if (tag === 'SUB') next.sub = true;
    if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') next.mono = true;
    if (tag === 'BR') return '<text:line-break/>';
    if (tag === 'IMG') return image(e as HTMLImageElement);
    const inner = Array.from(e.childNodes).map((c) => inline(c, next)).join('');
    if (tag === 'A') {
      const href = e.getAttribute('href') ?? '';
      return /^(https?:|mailto:|tel:|#)/i.test(href) ? `<text:a xlink:type="simple" xlink:href="${xmlEsc(href)}">${inner}</text:a>` : inner;
    }
    return inner;
  };

  const image = (img: HTMLImageElement): string => {
    const m = /^data:(image\/(png|jpeg|gif|svg\+xml|webp));base64,(.*)$/i.exec(img.getAttribute('src') ?? '');
    if (!m) return '';
    const ext = m[2] === 'jpeg' ? 'jpg' : m[2] === 'svg+xml' ? 'svg' : m[2];
    const bin = atob(m[3]);
    const data = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const path = `Pictures/image${pictures.length + 1}.${ext}`;
    pictures.push({ path, data, mime: m[1] });
    const w = Number(img.getAttribute('width')) || 0, h = Number(img.getAttribute('height')) || 0;
    // Without a stored size, a picture is placed 12 cm wide with a 4:3 shape; Writer keeps the proportions it reads from the file.
    const wcm = w ? Math.min(16, w / 37.8) : 12, hcm = w && h ? (wcm * h) / w : 9;
    return `<draw:frame draw:name="Image${pictures.length}" text:anchor-type="as-char" svg:width="${wcm.toFixed(2)}cm" svg:height="${hcm.toFixed(2)}cm"><draw:image xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${img.alt ? `<svg:title>${xmlEsc(img.alt)}</svg:title>` : ''}</draw:frame>`;
  };

  const para = (style: string, content: string) => { paragraphs++; return `<text:p text:style-name="${style}">${content}</text:p>`; };

  const listXml = (el: HTMLElement): string => {
    const numbered = el.tagName === 'OL';
    let out = `<text:list text:style-name="${numbered ? 'L_num' : 'L_bullet'}">`;
    for (const li of Array.from(el.children)) {
      if (li.tagName !== 'LI') continue;
      let text = '';
      let inner = '';
      const flushText = () => { if (text.trim()) inner += para('P_list', text.trim()); text = ''; };
      for (const c of Array.from(li.childNodes)) {
        const t = (c as HTMLElement).tagName;
        if (t === 'UL' || t === 'OL') { flushText(); inner += listXml(c as HTMLElement); }
        else if (t === 'P' || t === 'DIV') { flushText(); inner += para('P_list', inline(c, {})); }
        else text += inline(c, {});
      }
      flushText();
      out += `<text:list-item>${inner || para('P_list', '')}</text:list-item>`;
    }
    listCount++;
    return `${out}</text:list>`;
  };

  const tableXml = (el: HTMLElement): string => {
    tables++;
    const rows = Array.from(el.querySelectorAll('tr')).filter((tr) => tr.closest('table') === el);
    const cols = Math.max(1, ...rows.map((tr) => Array.from(tr.children).reduce((n, c) => n + (Number(c.getAttribute('colspan')) || 1), 0)));
    let out = `<table:table table:name="Table${tables}" table:style-name="Tbl"><table:table-column table:number-columns-repeated="${cols}"/>`;
    // Leading rows of header cells repeat at the top of each page, as table header rows.
    const isHead = (tr: Element) => Array.from(tr.children).length > 0 && Array.from(tr.children).every((c) => c.tagName === 'TH');
    let head = 0;
    while (head < rows.length && isHead(rows[head])) head++;
    if (head === rows.length) head = 0;
    rows.forEach((tr, ri) => {
      if (ri === 0 && head) out += '<table:table-header-rows>';
      out += '<table:table-row>';
      let used = 0;
      for (const c of Array.from(tr.children)) {
        if (c.tagName !== 'TD' && c.tagName !== 'TH') continue;
        const cs = Number(c.getAttribute('colspan')) || 1, rs = Number(c.getAttribute('rowspan')) || 1;
        const head = c.tagName === 'TH';
        out += `<table:table-cell table:style-name="Cell" office:value-type="string"${cs > 1 ? ` table:number-columns-spanned="${cs}"` : ''}${rs > 1 ? ` table:number-rows-spanned="${rs}"` : ''}>${para(head ? 'P_th' : 'P_td', inline(c, {}))}</table:table-cell>`;
        for (let i = 1; i < cs; i++) out += '<table:covered-table-cell/>';
        used += cs;
      }
      for (; used < cols; used++) out += `<table:table-cell table:style-name="Cell">${para('P_td', '')}</table:table-cell>`;
      out += '</table:table-row>';
      if (head && ri === head - 1) out += '</table:table-header-rows>';
    });
    return `${out}</table:table>`;
  };

  const blocks = (el: HTMLElement): string => {
    let out = '';
    let loose = '';
    const flush = () => { if (loose.trim()) out += para('Standard', loose.trim()); loose = ''; };
    for (const n of Array.from(el.childNodes)) {
      const e = n as HTMLElement;
      const tag = n.nodeType === 1 ? e.tagName : '';
      if (/^H[1-6]$/.test(tag)) { flush(); paragraphs++; out += `<text:h text:style-name="Heading_20_${tag[1]}" text:outline-level="${tag[1]}">${inline(e, {})}</text:h>`; }
      else if (tag === 'P') {
        flush();
        const align = /text-align:\s*(center|right)/i.exec(e.getAttribute('style') ?? '')?.[1]?.toLowerCase();
        out += para(align === 'center' ? 'P_center' : align === 'right' ? 'P_right' : 'Standard', inline(e, {}));
      }
      else if (tag === 'UL' || tag === 'OL') { flush(); out += listXml(e); }
      else if (tag === 'TABLE') { flush(); out += tableXml(e); }
      else if (tag === 'PRE') { flush(); for (const line of (e.textContent ?? '').replace(/\n$/, '').split('\n')) out += para('P_code', xmlEsc(line).replace(/ {2,}/g, (m) => ` <text:s text:c="${m.length - 1}"/>`).replace(/\t/g, '<text:tab/>')); }
      else if (tag === 'BLOCKQUOTE') { flush(); for (const c of Array.from(e.children).length ? Array.from(e.children) : [e]) out += para('P_quote', inline(c, {})); }
      else if (tag === 'HR') { flush(); out += para('P_rule', ''); }
      else if (tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE' || tag === 'MAIN' || tag === 'HEADER' || tag === 'FOOTER' || tag === 'FIGURE' || tag === 'DL') { flush(); out += blocks(e); }
      else if (tag === 'DT' || tag === 'FIGCAPTION') { flush(); out += para('P_caption', inline(e, { bold: tag === 'DT' })); }
      else if (tag === 'DD') { flush(); out += para('P_quote', inline(e, {})); }
      else if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'HEAD' || tag === 'TITLE') continue;
      else loose += inline(n, {});
    }
    flush();
    return out;
  };

  const body = blocks(root);
  const runXml = [...runStyles].map(([k, r]) => `<style:style style:name="T_${k}" style:family="text"><style:text-properties${r.bold ? ' fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"' : ''}${r.italic ? ' fo:font-style="italic" style:font-style-asian="italic" style:font-style-complex="italic"' : ''}${r.underline ? ' style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"' : ''}${r.strike ? ' style:text-line-through-style="solid"' : ''}${r.sup ? ' style:text-position="super 58%"' : r.sub ? ' style:text-position="sub 58%"' : ''}${r.mono ? ' style:font-name="Liberation Mono" fo:font-family="\'Liberation Mono\', monospace"' : ''}/></style:style>`).join('');
  const ns = `xmlns:office="${ODF_NS.office}" xmlns:style="${ODF_NS.style}" xmlns:text="${ODF_NS.text}" xmlns:table="${ODF_NS.table}" xmlns:draw="${ODF_NS.draw}" xmlns:fo="${ODF_NS.fo}" xmlns:xlink="${ODF_NS.xlink}" xmlns:dc="${ODF_NS.dc}" xmlns:meta="${ODF_NS.meta}" xmlns:svg="${ODF_NS.svg}"`;
  const auto = `<office:automatic-styles>${runXml}
<style:style style:name="P_center" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:text-align="center"/></style:style>
<style:style style:name="P_right" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:text-align="end"/></style:style>
<style:style style:name="Tbl" style:family="table"><style:table-properties style:width="17cm" table:align="margins"/></style:style>
<style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties fo:padding="0.1cm" fo:border="0.5pt solid #808080"/></style:style>
<text:list-style style:name="L_bullet">${[1, 2, 3, 4, 5, 6].map((l) => `<text:list-level-style-bullet text:level="${l}" text:bullet-char="${l % 2 ? '•' : '◦'}"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" fo:text-indent="-0.635cm" fo:margin-left="${(0.635 * (l + 1)).toFixed(3)}cm"/></style:list-level-properties></text:list-level-style-bullet>`).join('')}</text:list-style>
<text:list-style style:name="L_num">${[1, 2, 3, 4, 5, 6].map((l) => `<text:list-level-style-number text:level="${l}" style:num-suffix="." style:num-format="${['1', 'a', 'i'][(l - 1) % 3]}"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" fo:text-indent="-0.635cm" fo:margin-left="${(0.635 * (l + 1)).toFixed(3)}cm"/></style:list-level-properties></text:list-level-style-number>`).join('')}</text:list-style>
</office:automatic-styles>`;
  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${ns} office:version="1.3">${auto}<office:body><office:text>${body || '<text:p text:style-name="Standard"/>'}</office:text></office:body></office:document-content>`;
  const heading = (l: number, size: number) => `<style:style style:name="Heading_20_${l}" style:display-name="Heading ${l}" style:family="paragraph" style:parent-style-name="Heading" style:next-style-name="Standard" style:default-outline-level="${l}" style:class="text"><style:text-properties fo:font-size="${size}pt" fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"/></style:style>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-styles ${ns} office:version="1.3"><office:styles>
<style:default-style style:family="paragraph"><style:paragraph-properties fo:margin-bottom="0.21cm" fo:line-height="115%"/><style:text-properties style:font-name="Liberation Sans" fo:font-family="'Liberation Sans', Arial, sans-serif" fo:font-size="11pt" fo:language="en"/></style:default-style>
<style:style style:name="Standard" style:family="paragraph" style:class="text"/>
<style:style style:name="Heading" style:family="paragraph" style:parent-style-name="Standard" style:next-style-name="Standard" style:class="text"><style:paragraph-properties fo:margin-top="0.42cm" fo:margin-bottom="0.21cm" fo:keep-with-next="always"/></style:style>
${heading(1, 20)}${heading(2, 16)}${heading(3, 14)}${heading(4, 12)}${heading(5, 11)}${heading(6, 11)}
<style:style style:name="P_list" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-bottom="0.1cm"/></style:style>
<style:style style:name="P_td" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-bottom="0cm"/></style:style>
<style:style style:name="P_th" style:family="paragraph" style:parent-style-name="P_td"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="P_code" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-bottom="0cm" fo:background-color="#f2f2f2"/><style:text-properties style:font-name="Liberation Mono" fo:font-family="'Liberation Mono', monospace" fo:font-size="10pt"/></style:style>
<style:style style:name="P_quote" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-left="1cm"/><style:text-properties fo:color="#444444"/></style:style>
<style:style style:name="P_caption" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties fo:font-style="italic"/></style:style>
<style:style style:name="P_rule" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:border-bottom="0.5pt solid #999999"/></style:style>
</office:styles><office:automatic-styles><style:page-layout style:name="PM1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2cm" fo:margin-right="2cm"/></style:page-layout></office:automatic-styles>
<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="PM1"/></office:master-styles></office:document-styles>`;
  const metaXml = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-meta ${ns} office:version="1.3"><office:meta><meta:generator>Devvy Studio</meta:generator>${o.title ? `<dc:title>${xmlEsc(o.title)}</dc:title>` : ''}<meta:creation-date>${new Date().toISOString().replace(/\.\d+Z$/, '')}</meta:creation-date></office:meta></office:document-meta>`;
  const manifest = `<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="${ODF_NS.manifest}" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${ODT_MIME}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>${pictures.map((p) => `<manifest:file-entry manifest:full-path="${p.path}" manifest:media-type="${p.mime}"/>`).join('')}</manifest:manifest>`;
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  // The mimetype entry must come first and be stored uncompressed, so other programs can recognise the file.
  zip.file('mimetype', ODT_MIME, { compression: 'STORE' });
  zip.file('content.xml', contentXml);
  zip.file('styles.xml', stylesXml);
  zip.file('meta.xml', metaXml);
  for (const p of pictures) zip.file(p.path, p.data);
  zip.file('META-INF/manifest.xml', manifest);
  const blob = await zip.generateAsync({ type: 'blob', mimeType: ODT_MIME, compression: 'DEFLATE' });
  return { blob, paragraphs, tables, images: pictures.length };
}
