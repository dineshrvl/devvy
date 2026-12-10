/**
 * Rich Text Format on this device: read .rtf into HTML (paragraphs, headings from the style sheet, bold,
 * italic, underline, strikethrough, colours, links, lists, tables, PNG and JPEG pictures, any code page and
 * Unicode), write HTML back out as .rtf, and unpack the compressed RTF bodies of Outlook .msg files
 * (MS-OXRTFCP), including HTML that Outlook wrapped in RTF (MS-OXRTFEX). Plain code, no libraries.
 */
import { escHtml } from './_docText';

// ---------------------------------------------------------------- tokens

type Tok = { t: '{' } | { t: '}' } | { t: 'w'; w: string; n: number | null } | { t: 'hex'; b: number } | { t: 'text'; s: string };

function* tokens(src: string): Generator<Tok> {
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '{') { i++; yield { t: '{' }; continue; }
    if (c === '}') { i++; yield { t: '}' }; continue; }
    if (c === '\r' || c === '\n') { i++; continue; }
    if (c === '\\') {
      const d = src[i + 1];
      if (d === undefined) { i++; continue; }
      if (/[a-zA-Z]/.test(d)) {
        let j = i + 1;
        while (j < n && /[a-zA-Z]/.test(src[j])) j++;
        const w = src.slice(i + 1, j);
        let k = j;
        if (src[k] === '-' || /\d/.test(src[k] ?? '')) { k++; while (k < n && /\d/.test(src[k])) k++; }
        const num = k > j ? Number(src.slice(j, k)) : null;
        if (src[k] === ' ') k++;
        i = k;
        yield { t: 'w', w, n: Number.isFinite(num as number) ? num : null };
        continue;
      }
      if (d === "'") { const h = parseInt(src.slice(i + 2, i + 4), 16); i += 4; if (!Number.isNaN(h)) yield { t: 'hex', b: h }; continue; }
      i += 2;
      if (d === '\\' || d === '{' || d === '}') yield { t: 'text', s: d };
      else if (d === '~') yield { t: 'text', s: '\u00a0' };
      else if (d === '_') yield { t: 'text', s: '\u2011' };
      else if (d === '\r' || d === '\n') yield { t: 'w', w: 'par', n: null };
      else if (d === '*') yield { t: 'w', w: '*', n: null };
      else if (d === '|' || d === ':' || d === '-') { /* formula, index and optional hyphen: nothing to show */ }
      continue;
    }
    let j = i;
    while (j < n && src[j] !== '\\' && src[j] !== '{' && src[j] !== '}' && src[j] !== '\r' && src[j] !== '\n') j++;
    yield { t: 'text', s: src.slice(i, j) };
    i = j;
  }
}

// ---------------------------------------------------------------- reading

interface Chars { b: boolean; i: boolean; u: boolean; s: boolean; sup: boolean; sub: boolean; color: number; font: number }
interface State extends Chars { skip: boolean; dest: string; uc: number; field: '' | 'inst' | 'rslt'; htmltag: boolean; htmlrtf: boolean }
interface Para { html: string; align: string; heading: number; list: { level: number; numbered: boolean } | null; inTable: boolean }

const SKIP_DEST = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf',
  'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'pgdsctbl',
  'object', 'objdata', 'shppict', 'nonshppict', 'bkmkstart', 'bkmkend', 'fldinst', 'pntext', 'listtext', 'pnseclvl', 'mmathPr', 'wgrffmtfilter', 'filetbl', 'revtbl', 'userprops', 'docvar', 'xe', 'tc', 'atnid', 'atnauthor', 'annotation', 'footnote', 'pict']);

const CHARSET_CP: Record<number, string> = { 0: 'windows-1252', 1: 'windows-1252', 2: 'windows-1252', 77: 'macintosh', 128: 'shift_jis', 129: 'euc-kr', 134: 'gbk', 136: 'big5', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250' };
const cpName = (cp: number) => (cp === 65001 ? 'utf-8' : cp === 10000 ? 'macintosh' : cp === 932 ? 'shift_jis' : cp === 936 ? 'gbk' : cp === 949 ? 'euc-kr' : cp === 950 ? 'big5' : cp === 874 ? 'windows-874' : `windows-${cp}`);
const decoderFor = (name: string) => { try { return new TextDecoder(name); } catch { return new TextDecoder('windows-1252'); } };

export interface RtfRead { html: string; title: string; paragraphs: number; tables: number; images: number; fromHtml: boolean }

/** Read RTF text into HTML. With `\fromhtml1` (HTML that Outlook wrapped in RTF), the original HTML is given back. */
export function rtfToHtml(rtf: string): RtfRead {
  if (!/^\s*\{\\rtf/.test(rtf)) throw new Error('This is not an RTF file: it does not start with {\\rtf.');
  let cp = 'windows-1252';
  const fonts = new Map<number, string>();
  const colors: string[] = [];
  let curColor: string | null = null;
  const styles = new Map<number, number>();
  let title = '';
  let fromHtml = false;
  const html: string[] = [];

  const base: State = { b: false, i: false, u: false, s: false, sup: false, sub: false, color: 0, font: -1, skip: false, dest: '', uc: 1, field: '', htmltag: false, htmlrtf: false };
  const stack: State[] = [];
  let st: State = { ...base };
  let ucSkip = 0;
  let pendingBytes: number[] = [];
  let groupText = '';
  let fieldUrl = '';
  let fieldText = '';
  let picHex = '';
  let picType = '';
  let picSize: [number, number] = [0, 0];
  let images = 0;

  // Paragraph being built
  let para: Para = { html: '', align: '', heading: 0, list: null, inTable: false };
  let listNumbered = false;
  let listLevel = 0;
  let inList = false;
  const paras: (Para | { table: string[][] })[] = [];
  let row: string[] = [];
  let rows: string[][] = [];
  let cell = '';
  let tables = 0;
  let open: Chars = { b: false, i: false, u: false, s: false, sup: false, sub: false, color: 0, font: -1 };
  let runText = '';

  const charsKey = (c: Chars) => `${+c.b}${+c.i}${+c.u}${+c.s}${+c.sup}${+c.sub}${c.color}`;
  const wrapRun = (t: string, c: Chars) => {
    let h = t;
    if (!h) return '';
    if (fonts.get(c.font) === 'mono') h = `<code>${h}</code>`;
    if (c.b) h = `<strong>${h}</strong>`;
    if (c.i) h = `<em>${h}</em>`;
    if (c.u) h = `<u>${h}</u>`;
    if (c.s) h = `<s>${h}</s>`;
    if (c.sup) h = `<sup>${h}</sup>`;
    if (c.sub) h = `<sub>${h}</sub>`;
    const col = colors[c.color];
    if (c.color && col && col !== '#000000') h = `<span style="color:${col}">${h}</span>`;
    return h;
  };
  const flushRun = () => {
    if (runText) { const h = wrapRun(runText, open); if (st.field === 'rslt' || fieldDepth) fieldText += h; else if (para.inTable) cell += h; else para.html += h; }
    runText = '';
  };
  let fieldDepth = 0;
  const emit = (s: string) => {
    if (!s) return;
    if (fromHtml) { if (st.htmltag) html.push(s); else if (!st.htmlrtf) html.push(escHtml(s)); return; }
    if (st.skip) { if (st.dest === 'fldinst') fieldUrl += s; else if (st.dest === 'title' || st.dest === 'fonttbl' || st.dest === 'stylesheet' || st.dest === 'listtext' || st.dest === 'pntext') groupText += s; return; }
    const now: Chars = { b: st.b, i: st.i, u: st.u, s: st.s, sup: st.sup, sub: st.sub, color: st.color, font: st.font };
    if (charsKey(now) !== charsKey(open) || now.font !== open.font) { flushRun(); open = now; }
    runText += escHtml(s);
  };
  const flushBytes = () => {
    if (!pendingBytes.length) return;
    const s = decoderFor(cp).decode(Uint8Array.from(pendingBytes));
    pendingBytes = [];
    emit(s);
  };
  // A table ends where the first paragraph outside it ends.
  const closeTable = () => { if (rows.length || row.length) { if (row.length) rows.push(row); paras.push({ table: rows }); tables++; rows = []; row = []; } };
  const endPara = () => {
    flushBytes(); flushRun();
    if (para.inTable) { cell += '<br>'; return; }
    closeTable();
    if (para.html.trim() || para.list) paras.push(para);
    else paras.push({ ...para, html: '' });
    para = { html: '', align: '', heading: para.heading, list: null, inTable: false };
    inList = false;
  };

  for (const tk of tokens(rtf)) {
    if (tk.t === 'hex') {
      if (ucSkip > 0) { ucSkip--; continue; }
      if (st.dest === 'pict') { picHex += tk.b.toString(16).padStart(2, '0'); continue; }
      pendingBytes.push(tk.b);
      continue;
    }
    if (tk.t !== 'w' || tk.w !== 'u') flushBytes();
    if (tk.t === '{') { stack.push(st); st = { ...st }; ucSkip = 0; continue; }
    if (tk.t === '}') {
      flushRun();
      const closing = st;
      st = stack.pop() ?? { ...base };
      if (closing.dest && closing.dest !== st.dest) {
        if (closing.dest === 'title') title = groupText.trim();
        if ((closing.dest === 'listtext' || closing.dest === 'pntext') && !fromHtml) { listNumbered = /^\s*[\dA-Za-z]{1,4}[.)]/.test(groupText); inList = true; }
        if (closing.dest === 'fonttbl' || closing.dest === 'stylesheet') { /* entries closed below */ }
        if (closing.dest === 'pict' && picHex && !fromHtml) {
          if (picType) {
            const bin = picHex.match(/../g)!.map((h) => String.fromCharCode(parseInt(h, 16))).join('');
            const size = picSize[0] && picSize[1] ? ` width="${Math.round(picSize[0] / 15)}" height="${Math.round(picSize[1] / 15)}"` : '';
            const img = `<img src="data:${picType};base64,${btoa(bin)}"${size} alt="">`;
            if (para.inTable) cell += img; else para.html += img;
            images++;
          }
          picHex = ''; picType = ''; picSize = [0, 0];
        }
        if (closing.dest === 'fldrslt') { /* the result text was gathered into fieldText */ }
        if (closing.dest === 'field') {
          const url = /HYPERLINK\s+"([^"]+)"/i.exec(fieldUrl)?.[1] ?? /HYPERLINK\s+(\S+)/i.exec(fieldUrl)?.[1] ?? '';
          // Word underlines and colours link text itself; the link says it is a link.
          const inner = fieldText.replace(/<span style="color:#[0-9a-f]{6}">([\s\S]*?)<\/span>/g, '$1').replace(/<\/?u>/g, '');
          const link = url && /^(https?:|mailto:|tel:)/i.test(url) ? `<a href="${escHtml(url)}">${inner}</a>` : inner;
          fieldDepth--;
          if (fieldDepth > 0) fieldText = link; else { if (para.inTable) cell += link; else para.html += link; fieldText = ''; fieldUrl = ''; }
        }
      }
      // Font and style table entries end with their group.
      if (closing.dest === 'fonttbl' && st.dest === 'fonttbl') groupText = '';
      if (closing.dest === 'stylesheet' && st.dest === 'stylesheet') groupText = '';
      continue;
    }
    if (tk.t === 'text') {
      let s = tk.s;
      if (ucSkip > 0) { const cut = Math.min(ucSkip, s.length); s = s.slice(cut); ucSkip -= cut; }
      if (st.dest === 'pict') { picHex += s.replace(/[^0-9a-f]/gi, ''); continue; }
      if (st.dest === 'fonttbl') {
        groupText += s;
        if (groupText.includes(';')) {
          const name = groupText.replace(/;.*$/, '').trim();
          if (/courier|consolas|mono|menlo|lucida console/i.test(name) && st.font >= 0) fonts.set(st.font, 'mono');
          groupText = '';
        }
        continue;
      }
      if (st.dest === 'stylesheet') {
        groupText += s;
        if (groupText.includes(';')) {
          const name = groupText.replace(/;.*$/, '').trim();
          const m = /^heading\s*(\d)$/i.exec(name);
          if (m && (st as State & { styleNo?: number }).styleNo !== undefined) styles.set((st as State & { styleNo?: number }).styleNo!, Number(m[1]));
          groupText = '';
        }
        continue;
      }
      if (st.dest === 'colortbl') { for (const ch of s) if (ch === ';') { colors.push(curColor ?? '#000000'); curColor = null; } continue; }
      emit(s);
      continue;
    }
    // Control words
    const { w, n } = tk;
    if (w === '*') { st.skip = true; st.dest = st.dest || 'unknown'; if (!fromHtml) continue; }
    if (fromHtml) {
      if (w === 'htmltag') { st.htmltag = true; st.skip = false; st.dest = 'htmltag'; continue; }
      if (w === 'htmlrtf') { st.htmlrtf = n !== 0; continue; }
      if (st.dest === 'unknown' && w !== 'htmltag') { st.skip = true; continue; }
      if (SKIP_DEST.has(w)) { st.skip = true; st.dest = w; continue; }
      if (st.skip && !st.htmltag) continue;
      if (w === 'par' || w === 'line') emit('\r\n');
      else if (w === 'tab') emit('\t');
      else if (w === 'u' && n !== null) { emit(String.fromCharCode(n < 0 ? n + 65536 : n)); ucSkip = st.uc; }
      else if (w === 'uc' && n !== null) st.uc = n;
      else if (w === 'ansicpg' && n) cp = cpName(n);
      continue;
    }
    switch (w) {
      case 'fromhtml': if (n === 1) { fromHtml = true; html.length = 0; } break;
      case 'ansicpg': if (n) cp = cpName(n); break;
      case 'mac': cp = 'macintosh'; break;
      case 'pc': cp = 'ibm437'; break;
      case 'fcharset': if (st.dest === 'fonttbl' && n !== null && CHARSET_CP[n] && n > 2) fonts.set(st.font, fonts.get(st.font) ?? ''); break;
      case 'uc': if (n !== null) st.uc = n; break;
      case 'u': if (n !== null) { if (st.dest === 'pict') break; emit(String.fromCharCode(n < 0 ? n + 65536 : n)); ucSkip = st.uc; } break;
      case 'red': case 'green': case 'blue':
        if (st.dest === 'colortbl') { const cur: string = curColor ?? '#000000'; const hex = Math.max(0, Math.min(255, n ?? 0)).toString(16).padStart(2, '0'); const parts: string[] = [cur.slice(1, 3), cur.slice(3, 5), cur.slice(5, 7)]; parts[w === 'red' ? 0 : w === 'green' ? 1 : 2] = hex; curColor = `#${parts.join('')}`; }
        break;
      case 'colortbl': st.skip = true; st.dest = 'colortbl'; break;
      case 'f': if (n !== null) st.font = n; break;
      case 's': if (n !== null) { if (st.dest === 'stylesheet') (st as State & { styleNo?: number }).styleNo = n; else para.heading = styles.get(n) ?? 0; } break;
      case 'outlinelevel': if (n !== null && n < 6 && st.dest !== 'stylesheet') para.heading = n + 1; break;
      case 'b': st.b = n !== 0; break;
      case 'i': st.i = n !== 0; break;
      case 'ul': case 'uld': case 'uldb': case 'ulw': case 'ulwave': st.u = n !== 0; break;
      case 'ulnone': st.u = false; break;
      case 'strike': case 'striked': st.s = n !== 0; break;
      case 'super': case 'up': st.sup = n !== 0; st.sub = false; break;
      case 'sub': case 'dn': st.sub = n !== 0; st.sup = false; break;
      case 'nosupersub': st.sup = false; st.sub = false; break;
      case 'cf': st.color = n ?? 0; break;
      case 'plain': Object.assign(st, { b: false, i: false, u: false, s: false, sup: false, sub: false, color: 0 }); break;
      case 'pard': para.align = ''; para.heading = 0; para.inTable = false; listLevel = 0; if (!inList) para.list = null; break;
      case 'qc': para.align = 'center'; break;
      case 'qr': para.align = 'right'; break;
      case 'ql': case 'qj': para.align = ''; break;
      case 'ls': para.list = { level: listLevel, numbered: listNumbered }; break;
      case 'ilvl': listLevel = n ?? 0; if (para.list) para.list.level = listLevel; break;
      case 'intbl': para.inTable = true; break;
      case 'par': if (st.skip) break; if (inList && !para.list) para.list = { level: listLevel, numbered: listNumbered }; endPara(); break;
      case 'page': case 'sect': if (!st.skip) endPara(); break;
      case 'line': if (!st.skip) { flushBytes(); flushRun(); if (para.inTable) cell += '<br>'; else para.html += '<br>'; } break;
      case 'tab': emit('\t'); break;
      case 'emdash': emit('\u2014'); break;
      case 'endash': emit('\u2013'); break;
      case 'bullet': emit('\u2022'); break;
      case 'lquote': emit('\u2018'); break;
      case 'rquote': emit('\u2019'); break;
      case 'ldblquote': emit('\u201c'); break;
      case 'rdblquote': emit('\u201d'); break;
      case 'emspace': case 'enspace': case 'qmspace': emit(' '); break;
      case 'cell': if (!st.skip) { flushBytes(); flushRun(); row.push(cell.replace(/(<br>)+$/, '')); cell = ''; } break;
      case 'row': if (!st.skip) { rows.push(row); row = []; } break;
      case 'trowd': break;
      case 'pngblip': picType = 'image/png'; break;
      case 'jpegblip': picType = 'image/jpeg'; break;
      case 'emfblip': case 'wmetafile': case 'macpict': case 'dibitmap': case 'wbitmap': picType = ''; break;
      case 'picwgoal': picSize[0] = n ?? 0; break;
      case 'pichgoal': picSize[1] = n ?? 0; break;
      case 'field': flushRun(); st.dest = 'field'; fieldDepth++; break;
      case 'fldrslt': st.dest = 'fldrslt'; st.field = 'rslt'; break;
      case 'title': st.skip = true; st.dest = 'title'; groupText = ''; break;
      case 'listtext': case 'pntext': st.skip = true; st.dest = w; groupText = ''; break;
      case 'pict': st.skip = true; st.dest = 'pict'; picHex = ''; break;
      case 'shppict': break;
      default:
        if (SKIP_DEST.has(w)) { st.skip = true; st.dest = w; if (w === 'fonttbl' || w === 'stylesheet') groupText = ''; }
    }
  }
  flushBytes(); flushRun();
  closeTable();
  if (para.html.trim()) paras.push(para);

  if (fromHtml) {
    const out = html.join('');
    const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(out)?.[1] ?? out;
    return { html: body, title, paragraphs: 0, tables: 0, images: 0, fromHtml: true };
  }

  // Lists: consecutive list paragraphs become nested ul/ol; a change from bullets to numbers starts a new list.
  const outHtml: string[] = [];
  const listStack: string[] = [];
  let listHtml = '';
  const closeLists = (to: number) => {
    while (listStack.length > to) listHtml += `</li></${listStack.pop()}>`;
    if (!to && listHtml) { outHtml.push(listHtml); listHtml = ''; }
  };
  let count = 0;
  for (const p of paras) {
    if ('table' in p) { closeLists(0); outHtml.push(`<table>${p.table.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`); continue; }
    if (p.list) {
      const lvl = Math.min(8, p.list.level);
      const tag = p.list.numbered ? 'ol' : 'ul';
      const text = p.html.replace(/^\s*(?:\u2022|[\dA-Za-z]{1,4}[.)])\s*(?:\t)?/, '').replace(/\t/g, ' ').trim();
      if (listStack.length > lvl + 1) closeLists(lvl + 1);
      if (listStack.length === lvl + 1 && listStack[lvl] !== tag) closeLists(lvl);
      if (listStack.length === lvl + 1) listHtml += `</li><li>${text}`;
      else while (listStack.length < lvl + 1) { listStack.push(tag); listHtml += `<${tag}><li>${listStack.length === lvl + 1 ? text : ''}`; }
      count++;
      continue;
    }
    closeLists(0);
    if (!p.html.trim()) continue;
    count++;
    const h = p.html.replace(/\t/g, ' ').trim();
    if (p.heading) { const l = Math.min(6, p.heading); outHtml.push(`<h${l}>${h.replace(/^<strong>([\s\S]*)<\/strong>$/, '$1')}</h${l}>`); }
    else outHtml.push(`<p${p.align ? ` style="text-align:${p.align}"` : ''}>${h}</p>`);
  }
  closeLists(0);
  return { html: outHtml.join('\n'), title, paragraphs: count, tables, images, fromHtml: false };
}

/** Plain text of RTF, without going through HTML twice. */
export async function rtfToText(rtf: string): Promise<string> {
  const { htmlToText } = await import('./_docText');
  return htmlToText(rtfToHtml(rtf).html);
}

/** RTF read from file bytes: RTF is 7-bit text, so the bytes are taken as Latin-1 and code pages are applied inside. */
export function rtfFromBytes(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
}

// ---------------------------------------------------------------- writing

const rtfEsc = (s: string) => {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
    else if (ch === '\t') out += '\\tab ';
    else if (ch === '\n') out += '\\line ';
    else if (ch === '\u00a0') out += '\\~';
    else if (c < 0x80) out += ch;
    else if (c <= 0xffff) out += `\\u${c > 32767 ? c - 65536 : c}?`;
    else { const hi = Math.floor((c - 0x10000) / 0x400) + 0xd800, lo = ((c - 0x10000) % 0x400) + 0xdc00; out += `\\u${hi - 65536}?\\u${lo - 65536}?`; }
  }
  return out;
};

/** Write HTML (headings, paragraphs, bold, italic, underline, strikethrough, links, lists, tables, PNG and JPEG pictures) as RTF. */
export function htmlToRtf(html: string, o: { title?: string; font?: string; size?: number } = {}): { rtf: string; paragraphs: number; tables: number; images: number } {
  const root = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html').body;
  const half = Math.round((o.size ?? 11) * 2);
  let paragraphs = 0, tables = 0, images = 0;
  const inline = (n: Node): string => {
    if (n.nodeType === 3) return rtfEsc((n.textContent ?? '').replace(/[ \r\n]+/g, ' '));
    if (n.nodeType !== 1) return '';
    const e = n as HTMLElement;
    const inner = () => Array.from(e.childNodes).map(inline).join('');
    switch (e.tagName) {
      case 'B': case 'STRONG': return `{\\b ${inner()}}`;
      case 'I': case 'EM': return `{\\i ${inner()}}`;
      case 'U': case 'INS': return `{\\ul ${inner()}}`;
      case 'S': case 'DEL': case 'STRIKE': return `{\\strike ${inner()}}`;
      case 'SUP': return `{\\super ${inner()}}`;
      case 'SUB': return `{\\sub ${inner()}}`;
      case 'CODE': case 'KBD': case 'SAMP': return `{\\f1 ${inner()}}`;
      case 'BR': return '\\line ';
      case 'A': {
        const href = e.getAttribute('href') ?? '';
        return /^(https?:|mailto:|tel:)/i.test(href) ? `{\\field{\\*\\fldinst{HYPERLINK "${href.replace(/["\\{}]/g, '')}"}}{\\fldrslt{\\ul\\cf2 ${inner()}}}}` : inner();
      }
      case 'IMG': {
        const m = /^data:image\/(png|jpeg);base64,(.*)$/i.exec(e.getAttribute('src') ?? '');
        if (!m) return '';
        images++;
        const bin = atob(m[2]);
        let hex = '';
        for (let i = 0; i < bin.length; i++) { hex += bin.charCodeAt(i).toString(16).padStart(2, '0'); if (i % 64 === 63) hex += '\n'; }
        const w = Number(e.getAttribute('width')) || 0, h = Number(e.getAttribute('height')) || 0;
        return `{\\pict\\${m[1].toLowerCase() === 'png' ? 'pngblip' : 'jpegblip'}${w && h ? `\\picwgoal${w * 15}\\pichgoal${h * 15}` : ''}\n${hex}}`;
      }
      default: return inner();
    }
  };
  const para = (content: string, fmt = '') => { paragraphs++; return `{\\pard\\sa120${fmt} ${content}\\par}\n`; };
  const list = (el: HTMLElement, level: number): string => {
    let out = '';
    let i = 0;
    for (const li of Array.from(el.children)) {
      if (li.tagName !== 'LI') continue;
      i++;
      const marker = el.tagName === 'OL' ? `${i}.` : '\\u8226?';
      const own = Array.from(li.childNodes).filter((c) => !/^(UL|OL)$/.test((c as HTMLElement).tagName ?? '')).map(inline).join('').trim();
      out += para(`{\\listtext ${marker}\\tab}${own}`, `\\fi-360\\li${720 * (level + 1)}`);
      for (const sub of Array.from(li.children)) if (sub.tagName === 'UL' || sub.tagName === 'OL') out += list(sub as HTMLElement, level + 1);
    }
    return out;
  };
  const table = (el: HTMLElement): string => {
    tables++;
    const rows = Array.from(el.querySelectorAll('tr')).filter((tr) => tr.closest('table') === el);
    const cols = Math.max(1, ...rows.map((r) => r.children.length));
    const width = Math.floor(9360 / cols);
    let out = '';
    for (const tr of rows) {
      out += '\\trowd\\trgaph108';
      for (let c = 1; c <= cols; c++) out += `\\clbrdrt\\brdrs\\clbrdrl\\brdrs\\clbrdrb\\brdrs\\clbrdrr\\brdrs\\cellx${c * width}`;
      out += '\n';
      const cells = Array.from(tr.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
      for (let c = 0; c < cols; c++) { const cell = cells[c]; out += `\\pard\\intbl ${cell ? (cell.tagName === 'TH' ? `{\\b ${inline(cell)}}` : inline(cell)) : ''}\\cell\n`; }
      out += '\\row\n';
    }
    return `${out}\\pard\n`;
  };
  const blocks = (el: HTMLElement): string => {
    let out = '';
    let loose = '';
    const flush = () => { if (loose.trim()) out += para(loose.trim()); loose = ''; };
    for (const n of Array.from(el.childNodes)) {
      const e = n as HTMLElement;
      const tag = n.nodeType === 1 ? e.tagName : '';
      if (/^H[1-6]$/.test(tag)) { flush(); const l = Number(tag[1]); out += para(`{\\b\\fs${[40, 32, 28, 24, 22, 22][l - 1]} ${inline(e)}}`, `\\s${l}\\outlinelevel${l - 1}\\sb240`); }
      else if (tag === 'P') { flush(); const al = /text-align:\s*(center|right)/i.exec(e.getAttribute('style') ?? '')?.[1]?.toLowerCase(); out += para(inline(e), al === 'center' ? '\\qc' : al === 'right' ? '\\qr' : ''); }
      else if (tag === 'UL' || tag === 'OL') { flush(); out += list(e, 0); }
      else if (tag === 'TABLE') { flush(); out += table(e); }
      else if (tag === 'PRE') { flush(); out += para(`{\\f1\\fs${half - 2} ${rtfEsc((e.textContent ?? '').replace(/\n$/, ''))}}`); }
      else if (tag === 'BLOCKQUOTE') { flush(); out += para(inline(e), '\\li720'); }
      else if (tag === 'HR') { flush(); out += para('', '\\brdrb\\brdrs\\brdrw10\\brsp20'); }
      else if (/^(DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|FIGURE|DL)$/.test(tag)) { flush(); out += blocks(e); }
      else if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'HEAD' || tag === 'TITLE') continue;
      else loose += inline(n);
    }
    flush();
    return out;
  };
  const font = (o.font ?? 'Calibri').replace(/[;{}\\]/g, '');
  const head = `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1{\\fonttbl{\\f0\\fswiss\\fcharset0 ${font};}{\\f1\\fmodern\\fcharset0 Courier New;}}{\\colortbl;\\red0\\green0\\blue0;\\red5\\green99\\blue193;}{\\stylesheet{\\s0 Normal;}${[1, 2, 3, 4, 5, 6].map((l) => `{\\s${l}\\outlinelevel${l - 1}\\b heading ${l};}`).join('')}}${o.title ? `{\\info{\\title ${rtfEsc(o.title)}}}` : ''}\\viewkind4\\f0\\fs${half}\n`;
  return { rtf: `${head}${blocks(root)}}`, paragraphs, tables, images };
}

// ---------------------------------------------------------------- compressed RTF (Outlook .msg)

/** The dictionary every compressed RTF stream starts from (MS-OXRTFCP 2.1.3.1.1): 207 bytes. */
export const RTF_DICT = '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx';

/** Unpack PR_RTF_COMPRESSED: the LZ77 variant ("LZFu") or stored ("MELA"). Returns the RTF as a binary string. */
export function decompressRtf(data: Uint8Array): string {
  if (data.length < 16) throw new Error('The compressed RTF body is too short.');
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const compSize = dv.getUint32(0, true), rawSize = dv.getUint32(4, true), type = dv.getUint32(8, true);
  if (type === 0x414c454d) return rtfFromBytes(data.subarray(16, 16 + rawSize));
  if (type !== 0x75465a4c) throw new Error('The RTF body uses an unknown compression.');
  const dict = new Uint8Array(4096);
  for (let i = 0; i < RTF_DICT.length; i++) dict[i] = RTF_DICT.charCodeAt(i);
  let write = RTF_DICT.length;
  const out: number[] = [];
  let p = 16;
  const end = Math.min(data.length, compSize + 4);
  while (p < end && out.length < rawSize) {
    const control = data[p++];
    for (let bit = 0; bit < 8 && p < end; bit++) {
      if (control & (1 << bit)) {
        if (p + 1 >= data.length) return rtfFromBytes(Uint8Array.from(out));
        const ref = (data[p] << 8) | data[p + 1];
        p += 2;
        const offset = ref >> 4, len = (ref & 0xf) + 2;
        if (offset === write) return rtfFromBytes(Uint8Array.from(out));
        for (let k = 0; k < len; k++) { const b = dict[(offset + k) & 0xfff]; out.push(b); dict[write] = b; write = (write + 1) & 0xfff; }
      } else {
        const b = data[p++];
        out.push(b); dict[write] = b; write = (write + 1) & 0xfff;
      }
    }
  }
  return rtfFromBytes(Uint8Array.from(out));
}
