/**
 * WSDL 1.1 → SOAP requests: list the services, ports and operations (SOAP 1.1 and 1.2 bindings), and
 * build a request envelope with sample values from the XML Schema in <types>. A small XML parser of its
 * own (no dependency): elements, attributes, text, CDATA, comments, namespaces.
 */

export interface XNode { name: string; local: string; prefix: string; ns: string; attrs: Record<string, string>; children: XNode[]; text: string; nsMap: Record<string, string> }

const decode = (s: string) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_m, e: string) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()] ?? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));
export const xmlEscape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function parseXml(xml: string): XNode {
  const root: XNode = { name: '#doc', local: '#doc', prefix: '', ns: '', attrs: {}, children: [], text: '', nsMap: { xml: 'http://www.w3.org/XML/1998/namespace' } };
  const stack: XNode[] = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) { top.text += m[1]; continue; }
    if (m[6] !== undefined) { top.text += decode(m[6]); continue; }
    if (m[2] !== undefined) { if (stack.length > 1) stack.pop(); continue; }
    if (m[3] === undefined) continue;
    const attrs: Record<string, string> = {};
    for (const a of (m[4] ?? '').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[2] ?? a[3] ?? '');
    const nsMap = { ...top.nsMap };
    for (const [k, v] of Object.entries(attrs)) { if (k === 'xmlns') nsMap[''] = v; else if (k.startsWith('xmlns:')) nsMap[k.slice(6)] = v; }
    const [prefix, local] = m[3].includes(':') ? m[3].split(':', 2) : ['', m[3]];
    const node: XNode = { name: m[3], local, prefix, ns: nsMap[prefix] ?? '', attrs, children: [], text: '', nsMap };
    top.children.push(node);
    if (!m[5]) stack.push(node);
  }
  return root;
}

const kids = (n: XNode | undefined, local: string) => (n?.children ?? []).filter((c) => c.local === local);
const kid = (n: XNode | undefined, local: string) => kids(n, local)[0];
const all = (n: XNode, local: string): XNode[] => n.children.flatMap((c) => [...(c.local === local ? [c] : []), ...all(c, local)]);
/** A QName attribute → { ns, local } in the element's scope. */
function qname(n: XNode, v: string | undefined): { ns: string; local: string } {
  if (!v) return { ns: '', local: '' };
  const [p, l] = v.includes(':') ? v.split(':', 2) : ['', v];
  return { ns: n.nsMap[p] ?? '', local: l };
}

const SOAP11 = 'http://schemas.xmlsoap.org/wsdl/soap/';
const SOAP12 = 'http://schemas.xmlsoap.org/wsdl/soap12/';
export const ENV11 = 'http://schemas.xmlsoap.org/soap/envelope/';
export const ENV12 = 'http://www.w3.org/2003/05/soap-envelope';

export interface SoapOperation {
  id: string; service: string; port: string; binding: string; version: '1.1' | '1.2'; operation: string;
  soapAction: string; address: string; style: 'document' | 'rpc'; bodyNamespace: string;
  input: { element?: { ns: string; local: string }; parts: { name: string; type?: { ns: string; local: string }; element?: { ns: string; local: string } }[] };
}

export interface Wsdl { targetNamespace: string; operations: SoapOperation[]; schemas: XNode[] }

export function parseWsdl(text: string): Wsdl {
  const doc = parseXml(text);
  const defs = doc.children.find((c) => c.local === 'definitions');
  if (!defs) throw new Error(doc.children.some((c) => c.local === 'description') ? 'WSDL 2.0 is not supported: use a WSDL 1.1 document.' : 'This is not a WSDL document (no <definitions>).');
  const tns = defs.attrs.targetNamespace ?? '';
  const schemas = all(defs, 'schema');
  const messages = new Map(kids(defs, 'message').map((m) => [m.attrs.name, kids(m, 'part').map((p) => ({ name: p.attrs.name, element: p.attrs.element ? qname(p, p.attrs.element) : undefined, type: p.attrs.type ? qname(p, p.attrs.type) : undefined }))]));
  const portTypes = new Map(kids(defs, 'portType').map((pt) => [pt.attrs.name, new Map(kids(pt, 'operation').map((op) => [op.attrs.name, qname(op, kid(op, 'input')?.attrs.message).local]))]));
  const ops: SoapOperation[] = [];
  const bindings = new Map(kids(defs, 'binding').map((b) => [b.attrs.name, b]));
  for (const svc of kids(defs, 'service')) for (const port of kids(svc, 'port')) {
    const bname = qname(port, port.attrs.binding).local;
    const b = bindings.get(bname);
    if (!b) continue;
    const sb = b.children.find((c) => c.local === 'binding' && (c.ns === SOAP11 || c.ns === SOAP12));
    if (!sb) continue; // an HTTP binding, not SOAP
    const version = sb.ns === SOAP12 ? '1.2' : '1.1';
    const addr = port.children.find((c) => c.local === 'address')?.attrs.location ?? '';
    const pt = portTypes.get(qname(b, b.attrs.type).local);
    for (const bop of kids(b, 'operation')) {
      const so = bop.children.find((c) => c.local === 'operation' && (c.ns === SOAP11 || c.ns === SOAP12));
      const body = kid(kid(bop, 'input'), 'body');
      const parts = messages.get(pt?.get(bop.attrs.name) ?? '') ?? [];
      ops.push({
        id: `${svc.attrs.name}/${port.attrs.name}/${bop.attrs.name}`, service: svc.attrs.name, port: port.attrs.name, binding: bname, version, operation: bop.attrs.name,
        soapAction: so?.attrs.soapAction ?? '', address: addr, style: (so?.attrs.style ?? sb.attrs.style ?? 'document') === 'rpc' ? 'rpc' : 'document',
        bodyNamespace: body?.attrs.namespace ?? tns,
        input: { element: parts.find((p) => p.element)?.element, parts },
      });
    }
  }
  return { targetNamespace: tns, operations: ops, schemas };
}

const XSD_SAMPLES: Record<string, string> = {
  string: '?', normalizedString: '?', token: '?', int: '0', integer: '0', long: '0', short: '0', byte: '0', decimal: '0', float: '0', double: '0',
  unsignedInt: '0', unsignedLong: '0', unsignedShort: '0', positiveInteger: '1', nonNegativeInteger: '0', boolean: 'true', date: '2026-01-01', dateTime: '2026-01-01T00:00:00Z',
  time: '00:00:00', duration: 'PT1S', base64Binary: '', hexBinary: '', anyURI: 'https://example.com/', QName: 'q', anyType: '?',
};

class Schemas {
  constructor(private list: XNode[]) {}
  private find(kind: string, q: { ns: string; local: string }): { node: XNode; schema: XNode } | undefined {
    for (const s of this.list) {
      if ((s.attrs.targetNamespace ?? '') !== q.ns) continue;
      const n = s.children.find((c) => c.local === kind && c.attrs.name === q.local);
      if (n) return { node: n, schema: s };
    }
    for (const s of this.list) { const n = s.children.find((c) => c.local === kind && c.attrs.name === q.local); if (n) return { node: n, schema: s }; }
    return undefined;
  }

  /** XML for a global element, with sample content. */
  element(q: { ns: string; local: string }, prefixes: Prefixes, depth = 0): string {
    const f = this.find('element', q);
    if (!f) return `<${prefixes.of(q.ns)}${q.local}>?</${prefixes.of(q.ns)}${q.local}>`;
    return this.elementXml(f.node, f.schema, prefixes, true, depth);
  }

  private elementXml(el: XNode, schema: XNode, prefixes: Prefixes, global: boolean, depth: number): string {
    if (el.attrs.ref) return this.element(qname(el, el.attrs.ref), prefixes, depth + 1);
    const tns = schema.attrs.targetNamespace ?? '';
    const qualified = global || schema.attrs.elementFormDefault === 'qualified';
    const tag = `${qualified ? prefixes.of(tns) : ''}${el.attrs.name}`;
    const pad = '  '.repeat(depth + 3);
    if (depth > 8) return `${pad}<${tag}/>`;
    const content = this.content(el, el.attrs.type ? qname(el, el.attrs.type) : undefined, schema, prefixes, depth);
    return content.includes('<') ? `<${tag}>\n${content}\n${pad}</${tag}>` : `<${tag}>${content}</${tag}>`;
  }

  /** Sample content for an element: its inline complex/simple type or its named type. */
  private content(el: XNode, type: { ns: string; local: string } | undefined, schema: XNode, prefixes: Prefixes, depth: number): string {
    const inline = kid(el, 'complexType');
    if (inline) return this.complex(inline, schema, prefixes, depth);
    const simple = kid(el, 'simpleType');
    if (simple) return this.simple(simple);
    if (!type) return '?';
    if (type.ns === 'http://www.w3.org/2001/XMLSchema') return XSD_SAMPLES[type.local] ?? '?';
    const ct = this.find('complexType', type);
    if (ct) return this.complex(ct.node, ct.schema, prefixes, depth);
    const st = this.find('simpleType', type);
    if (st) return this.simple(st.node);
    return XSD_SAMPLES[type.local] ?? '?';
  }

  private simple(st: XNode): string {
    const r = kid(st, 'restriction');
    const en = kid(r, 'enumeration');
    if (en) return en.attrs.value ?? '';
    return r ? XSD_SAMPLES[qname(r, r.attrs.base).local] ?? '?' : '?';
  }

  private complex(ct: XNode, schema: XNode, prefixes: Prefixes, depth: number): string {
    const pad = '  '.repeat(depth + 4);
    const out: string[] = [];
    const visit = (n: XNode) => {
      for (const c of n.children) {
        if (c.local === 'element') out.push(pad + this.elementXml(c, schema, prefixes, false, depth + 1));
        else if (c.local === 'sequence' || c.local === 'all') visit(c);
        else if (c.local === 'choice') { const first = c.children.find((x) => x.local === 'element' || x.local === 'sequence'); if (first) visit({ ...c, children: [first] }); }
        else if (c.local === 'complexContent' || c.local === 'simpleContent') {
          const ext = kid(c, 'extension') ?? kid(c, 'restriction');
          if (ext?.attrs.base) {
            const base = this.find('complexType', qname(ext, ext.attrs.base));
            if (base) visit(base.node);
            else if (c.local === 'simpleContent') out.push(XSD_SAMPLES[qname(ext, ext.attrs.base).local] ?? '?');
          }
          if (ext) visit(ext);
        }
      }
    };
    visit(ct);
    return out.join('\n');
  }
}

class Prefixes {
  map = new Map<string, string>();
  of(ns: string): string {
    if (!ns) return '';
    if (!this.map.has(ns)) this.map.set(ns, this.map.size ? `ns${this.map.size}` : 'tns');
    return `${this.map.get(ns)}:`;
  }
  decl(): string { return [...this.map].map(([ns, p]) => ` xmlns:${p}="${xmlEscape(ns)}"`).join(''); }
}

/** A request envelope for an operation, with sample values to edit. */
export function buildEnvelope(w: Wsdl, op: SoapOperation, version: '1.1' | '1.2' = op.version): string {
  const sch = new Schemas(w.schemas);
  const px = new Prefixes();
  let body: string;
  if (op.style === 'rpc') {
    const pre = px.of(op.bodyNamespace || w.targetNamespace);
    const parts = op.input.parts.map((p) => {
      if (p.element) return `      ${sch.element(p.element, px, 1)}`;
      const t = p.type;
      const v = t && t.ns === 'http://www.w3.org/2001/XMLSchema' ? XSD_SAMPLES[t.local] ?? '?' : '?';
      return `      <${p.name}>${v}</${p.name}>`;
    });
    body = `    <${pre}${op.operation}>\n${parts.join('\n')}\n    </${pre}${op.operation}>`;
  } else {
    body = op.input.element ? `    ${sch.element(op.input.element, px, 0)}` : `    <${px.of(w.targetNamespace)}${op.operation}/>`;
  }
  const envNs = version === '1.2' ? ENV12 : ENV11;
  return `<?xml version="1.0" encoding="utf-8"?>\n<soap:Envelope xmlns:soap="${envNs}"${px.decl()}>\n  <soap:Header/>\n  <soap:Body>\n${body}\n  </soap:Body>\n</soap:Envelope>`;
}
