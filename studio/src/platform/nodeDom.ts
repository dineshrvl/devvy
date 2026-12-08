/**
 * XML without a page, for the hosts that run tools in Node: the workflow runner (command-line and
 * scheduled runs) and the headless API. Browsers and the desktop app never use this.
 *
 * `installNodeDom()` gives Node a `DOMParser` and `XMLSerializer` built on @xmldom/xmldom, plus the
 * few newer DOM methods the tools use on XML (`children`, `remove`, `append`, `querySelector` with
 * simple selectors, ...). Office files (Word, PowerPoint, Excel), SVG and other XML then work in
 * scheduled runs as they do in the app.
 *
 * HTML is not parsed here: xmldom is not an HTML parser, and a wrong parse would give wrong results
 * quietly. A tool that parses HTML gets a clear "needs the app" error instead (NEEDS_APP).
 */
import { DOMImplementation, DOMParser as XmlDomParser, XMLSerializer as XmlDomSerializer } from '@xmldom/xmldom';

export { NEEDS_APP, NeedsAppError, withoutPage } from './page';
import { NeedsAppError } from './page';

const XML_TYPES = new Set(['application/xml', 'text/xml', 'image/svg+xml', 'application/xhtml+xml']);

class NodeDOMParser {
  parseFromString(text: string, type: string): Document {
    if (!XML_TYPES.has(type)) throw new NeedsAppError('Reading HTML needs a web page.');
    let failure = '';
    const parser = new XmlDomParser({
      // Strict, like a browser: xmldom reports mismatched tags only as warnings.
      errorHandler: { warning: (m: string) => { failure ||= m; }, error: (m: string) => { failure ||= m; }, fatalError: (m: string) => { failure ||= m; } },
    } as never);
    let doc: Document | null = null;
    try { doc = parser.parseFromString(text, type) as unknown as Document; } catch (e) { failure ||= (e as Error)?.message || String(e); }
    // Like a browser: a document whose root is <parsererror> when the text is not well-formed XML.
    if (failure || !doc?.documentElement) {
      return new XmlDomParser().parseFromString(`<parsererror>${escapeXml(failure || 'Not well-formed XML')}</parsererror>`, 'application/xml') as unknown as Document;
    }
    return doc;
  }
}
const escapeXml = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);

// ---- a small selector engine: tag (ns\:tag), *, [attr], [attr="v"], .class, #id, ' ' and '>', ',' ----
type Compound = { tag?: string; attrs: { name: string; value?: string }[] };
type Part = { compound: Compound; combinator: ' ' | '>' | '' };

function parseSelector(sel: string): Part[][] {
  return sel.split(',').map((group) => {
    const parts: Part[] = [];
    const re = /\s*(>)?\s*((?:[A-Za-z_*][\w-]*(?:\\:[\w-]+)?)?(?:\[[^\]]+\]|\.[\w-]+|#[\w-]+)*)/g;
    let m: RegExpExecArray | null;
    const text = group.trim();
    let pos = 0;
    while (pos < text.length && (m = re.exec(text)) && m[0] && m.index === pos) {
      pos += m[0].length;
      const next: ' ' | '>' | '' = m[1] ? '>' : parts.length ? ' ' : '';
      const body = m[2];
      if (!body) throw new SyntaxError(`Unsupported selector: ${sel}`);
      const tag = /^[A-Za-z_*][\w-]*(?:\\:[\w-]+)?/.exec(body)?.[0];
      const attrs: Compound['attrs'] = [];
      for (const a of body.slice(tag?.length ?? 0).matchAll(/\[\s*([\w\-:]+)\s*(?:=\s*["']?([^"'\]]*)["']?)?\s*\]|\.([\w-]+)|#([\w-]+)/g)) {
        if (a[1]) attrs.push({ name: a[1], value: a[2] });
        else if (a[3]) attrs.push({ name: 'class', value: `~${a[3]}` });
        else if (a[4]) attrs.push({ name: 'id', value: a[4] });
      }
      parts.push({ compound: { tag: tag?.replace('\\:', ':'), attrs }, combinator: next });
    }
    if (!parts.length || pos < text.length) throw new SyntaxError(`Unsupported selector: ${sel}`);
    return parts;
  });
}

function matchesCompound(el: Element, c: Compound): boolean {
  if (c.tag && c.tag !== '*' && el.nodeName !== c.tag && el.localName !== c.tag) return false;
  for (const a of c.attrs) {
    if (!el.hasAttribute(a.name)) return false;
    if (a.value === undefined) continue;
    const v = el.getAttribute(a.name) ?? '';
    if (a.value.startsWith('~') && a.name === 'class') { if (!v.split(/\s+/).includes(a.value.slice(1))) return false; }
    else if (v !== a.value) return false;
  }
  return true;
}

const parentEl = (n: Node | null): Element | null => { const p = n?.parentNode; return p && p.nodeType === 1 ? p as Element : null; };

function matchesParts(el: Element, parts: Part[]): boolean {
  let i = parts.length - 1;
  if (!matchesCompound(el, parts[i].compound)) return false;
  let cur: Element | null = el;
  while (i > 0) {
    const comb = parts[i].combinator;
    i--;
    if (comb === '>') { cur = parentEl(cur); if (!cur || !matchesCompound(cur, parts[i].compound)) return false; }
    else {
      cur = parentEl(cur);
      while (cur && !matchesCompound(cur, parts[i].compound)) cur = parentEl(cur);
      if (!cur) return false;
    }
  }
  return true;
}

const elementMatches = (el: Element, sel: string) => parseSelector(sel).some((g) => matchesParts(el, g));

function descendants(root: Node): Element[] {
  const out: Element[] = [];
  const walk = (n: Node) => { for (let c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) { out.push(c as Element); walk(c); } };
  walk(root);
  return out;
}

const kids = (n: Node): Element[] => { const out: Element[] = []; for (let c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) out.push(c as Element); return out; };
const sibling = (n: Node, dir: 'nextSibling' | 'previousSibling'): Element | null => { let c = n[dir]; while (c && c.nodeType !== 1) c = c[dir]; return c as Element | null; };
function toNodes(self: Node, nodes: (Node | string)[]): Node[] {
  const doc = self.nodeType === 9 ? self as Document : self.ownerDocument!;
  return nodes.map((n) => typeof n === 'string' ? doc.createTextNode(n) : n);
}

function define(proto: object, name: string, desc: PropertyDescriptor) {
  if (name in proto) return;
  Object.defineProperty(proto, name, { configurable: true, ...desc });
}

let installed = false;
/** Give Node a DOMParser and XMLSerializer for XML. Does nothing where a page has its own. */
export function installNodeDom(): void {
  if (installed || typeof globalThis.DOMParser !== 'undefined') return;
  installed = true;
  const g = globalThis as Record<string, unknown>;
  g.DOMParser = NodeDOMParser;
  if (typeof g.XMLSerializer === 'undefined') g.XMLSerializer = XmlDomSerializer;

  const doc = new DOMImplementation().createDocument(null, 'a', null);
  const el = doc.documentElement!;
  const nodeProto = Object.getPrototypeOf(Object.getPrototypeOf(el));
  const listProtos = [Object.getPrototypeOf(el.childNodes), Object.getPrototypeOf(doc.getElementsByTagName('a')), Object.getPrototypeOf(el.attributes)];
  for (const p of listProtos) {
    define(p, 'forEach', { value(this: ArrayLike<Node>, fn: (n: Node, i: number, l: unknown) => void) { for (let i = 0; i < this.length; i++) fn(this[i], i, this); } });
    define(p, Symbol.iterator as unknown as string, { value: function* (this: ArrayLike<Node>) { for (let i = 0; i < this.length; i++) yield this[i]; } });
  }
  define(nodeProto, 'children', { get(this: Node) { return kids(this); } });
  define(nodeProto, 'childElementCount', { get(this: Node) { return kids(this).length; } });
  define(nodeProto, 'firstElementChild', { get(this: Node) { return kids(this)[0] ?? null; } });
  define(nodeProto, 'lastElementChild', { get(this: Node) { const k = kids(this); return k[k.length - 1] ?? null; } });
  define(nodeProto, 'nextElementSibling', { get(this: Node) { return sibling(this, 'nextSibling'); } });
  define(nodeProto, 'previousElementSibling', { get(this: Node) { return sibling(this, 'previousSibling'); } });
  define(nodeProto, 'parentElement', { get(this: Node) { return parentEl(this); } });
  define(nodeProto, 'remove', { value(this: Node) { this.parentNode?.removeChild(this); } });
  define(nodeProto, 'append', { value(this: Node, ...n: (Node | string)[]) { for (const x of toNodes(this, n)) this.appendChild(x); } });
  define(nodeProto, 'prepend', { value(this: Node, ...n: (Node | string)[]) { const first = this.firstChild; for (const x of toNodes(this, n)) this.insertBefore(x, first); } });
  define(nodeProto, 'before', { value(this: Node, ...n: (Node | string)[]) { const p = this.parentNode; if (p) for (const x of toNodes(this, n)) p.insertBefore(x, this); } });
  define(nodeProto, 'after', { value(this: Node, ...n: (Node | string)[]) { const p = this.parentNode; if (!p) return; const ref = this.nextSibling; for (const x of toNodes(this, n)) p.insertBefore(x, ref); } });
  define(nodeProto, 'replaceWith', { value(this: Node, ...n: (Node | string)[]) { const p = this.parentNode; if (!p) return; const ref = this.nextSibling; p.removeChild(this); for (const x of toNodes(this, n)) p.insertBefore(x, ref); } });
  define(nodeProto, 'matches', { value(this: Element, sel: string) { return this.nodeType === 1 && elementMatches(this, sel); } });
  define(nodeProto, 'closest', { value(this: Element, sel: string) { for (let c: Element | null = this.nodeType === 1 ? this : parentEl(this); c; c = parentEl(c)) if (elementMatches(c, sel)) return c; return null; } });
  define(nodeProto, 'querySelectorAll', { value(this: Node, sel: string) { const groups = parseSelector(sel); return descendants(this).filter((e) => groups.some((g) => matchesParts(e, g))); } });
  define(nodeProto, 'querySelector', { value(this: Node, sel: string) { const groups = parseSelector(sel); return descendants(this).find((e) => groups.some((g) => matchesParts(e, g))) ?? null; } });
}
