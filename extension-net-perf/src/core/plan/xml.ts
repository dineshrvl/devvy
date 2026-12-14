/**
 * Just enough XML for JMeter's .jmx files: elements, attributes, text and CDATA, with each element's
 * position in the source kept, so an element Dmeter does not understand can be written back exactly as it
 * was read. No DTDs, no external entities (nothing is ever fetched or expanded beyond the five XML
 * entities and character references).
 */

export interface XEl {
  tag: string;
  attrs: Record<string, string>;
  children: XEl[];
  text: string;
  /** Offsets of the element in the source: [start, end). */
  start: number;
  end: number;
}

const decode = (s: string) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e: string) => {
  const named: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  if (named[e.toLowerCase()]) return named[e.toLowerCase()];
  const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
});

export function parseXml(src: string): XEl {
  const root: XEl = { tag: '#doc', attrs: {}, children: [], text: '', start: 0, end: src.length };
  const stack: XEl[] = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) { top.text += m[1]; continue; }
    if (m[6] !== undefined) { top.text += decode(m[6]); continue; }
    if (m[2] !== undefined) {
      if (stack.length > 1) {
        if (top.tag !== m[2]) throw new Error(`Malformed XML: </${m[2]}> closes <${top.tag}> (offset ${m.index}).`);
        top.end = m.index + m[0].length;
        stack.pop();
      }
      continue;
    }
    if (m[3] === undefined) continue;
    const attrs: Record<string, string> = {};
    for (const a of (m[4] ?? '').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[2] ?? a[3] ?? '');
    const el: XEl = { tag: m[3], attrs, children: [], text: '', start: m.index, end: m.index + m[0].length };
    top.children.push(el);
    if (!m[5]) stack.push(el);
  }
  if (stack.length > 1) throw new Error(`Malformed XML: <${stack[stack.length - 1].tag}> is never closed.`);
  return root;
}

export const escXml = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
  // Characters XML 1.0 cannot hold are dropped rather than written as an invalid file.
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

export const kid = (e: XEl | undefined, tag: string) => e?.children.find((c) => c.tag === tag);
