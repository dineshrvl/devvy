import type { OptValues } from '~/core/types';
import type { Adapter } from './types';
import { indentOf } from './types';
import { asTree, isObj, toPlain } from './model';

/**
 * XML through fast-xml-parser. Attributes become keys with a prefix (default "@id") and element text next to
 * attributes or children goes under a text key (default "#text"). Repeated elements become arrays; with
 * "Always lists" every element is an array, so the shape does not depend on how many there happen to be.
 */
const conv = (o: OptValues) => ({ attr: String(o.xmlAttr ?? '@'), text: String(o.xmlText || '#text') });

const NAME = /^[A-Za-z_][\w.-]*$/;
function safeName(k: string, renamed: Set<string>): string {
  if (NAME.test(k) && !/^xml/i.test(k)) return k;
  const n = k.replace(/[^\w.-]/g, '_').replace(/^([^A-Za-z_])/, '_$1') || '_';
  renamed.add(k);
  return n;
}

/** Shapes a tree for the builder: valid element names, lists inside lists wrapped in item elements. */
function prepare(v: unknown, o: OptValues, renamed: Set<string>): unknown {
  const { attr, text } = conv(o);
  const item = String(o.xmlItem || 'item');
  if (Array.isArray(v)) return v.map((x) => (Array.isArray(x) ? { [item]: prepare(x, o, renamed) } : prepare(x, o, renamed)));
  if (isObj(v)) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => {
      if (k === text || (attr && k.startsWith(attr))) return [k, x];
      return [safeName(k, renamed), prepare(x, o, renamed)];
    }));
  }
  return v;
}

export function writeXml(value: unknown, o: OptValues, notes: string[] = [], XMLBuilder: any): string {
  const { attr, text } = conv(o);
  const root = String(o.xmlRoot || 'root'), item = String(o.xmlItem || 'item');
  const renamed = new Set<string>();
  let v = value;
  const keys = isObj(v) ? Object.keys(v).filter((k) => !(attr && k.startsWith(attr)) && k !== text) : [];
  if (isObj(v) && keys.length === 1 && Object.keys(v).length === 1 && !Array.isArray(v[keys[0]])) { /* already one root element */ }
  else if (Array.isArray(v)) v = { [root]: { [item]: v } };
  else v = { [root]: v };
  const prepared = prepare(v, o, renamed);
  if (renamed.size) notes.push(`Names that are not valid XML element names were changed (${[...renamed].slice(0, 5).map((k) => `"${k}"`).join(', ')}${renamed.size > 5 ? '…' : ''}).`);
  const indent = indentOf(o);
  const b = new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: attr, textNodeName: text, format: indent !== 0, indentBy: typeof indent === 'number' ? ' '.repeat(indent) : indent, suppressEmptyNode: false, suppressBooleanAttributes: false });
  return `<?xml version="1.0" encoding="UTF-8"?>\n${String(b.build(prepared)).trim()}\n`;
}

export function xmlParserOptions(o: OptValues) {
  const { attr, text } = conv(o);
  const typed = o.typed !== false;
  return {
    ignoreAttributes: false, attributeNamePrefix: attr, textNodeName: text, ignoreDeclaration: true, ignorePiTags: true,
    parseTagValue: typed, parseAttributeValue: typed, trimValues: true, removeNSPrefix: false,
    numberParseOptions: { hex: false, leadingZeros: false, eNotation: true },
    // The root element stays a single object.
    ...(o.xmlArrays === 'always' ? { isArray: (_name: string, path: unknown, _leaf: boolean, isAttribute: boolean) => !isAttribute && String(path).includes('.') } : {}),
  };
}

export const xml: Adapter = {
  id: 'xml',
  detect: (s) => { const t = s.text().trimStart(); return /^<\?xml\b/.test(t) ? 90 : /^<[A-Za-z_][\w:.-]*[\s>/]/.test(t) && /<\/[\w:.-]+>\s*$|\/>\s*$/.test(t.trimEnd()) ? 70 : 0; },
  read: async (s, o) => {
    const { XMLParser, XMLValidator } = await import('fast-xml-parser');
    const t = s.text();
    const ok = XMLValidator.validate(t);
    if (ok !== true) throw new Error(`This is not valid XML. Line ${ok.err.line}: ${ok.err.msg}`);
    return { kind: 'tree', value: new XMLParser(xmlParserOptions(o) as any).parse(t) };
  },
  write: async (d, o, notes) => {
    const { XMLBuilder } = await import('fast-xml-parser');
    return writeXml(toPlain(asTree(d, o), notes), o, notes, XMLBuilder);
  },
};
