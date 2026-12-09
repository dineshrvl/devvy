import { defineTool, Idle } from '~/core/types';
import { formatBytes } from '~/lib/util';
import { prettierError, prettierFormat, prettierOptionSpecs, prettierOptionsFrom } from './_prettier';

const need = (s: string | undefined) => { if (!s?.trim()) throw new Idle(); return s; };

export interface YamlOptions { indent?: number; sortKeys?: boolean; quotes?: 'auto' | 'single' | 'double'; flow?: boolean }

/** Re-emit YAML with consistent indentation. Multi-document files keep their --- separators. Comments are not kept. */
export async function formatYaml(src: string, o: YamlOptions = {}): Promise<string> {
  const yaml = await import('js-yaml');
  let docs: unknown[];
  try { docs = yaml.loadAll(src) as unknown[]; }
  catch (e) { throw new Error(`This is not valid YAML. ${(e as Error).message}`); }
  const dump = (d: unknown) => yaml.dump(d, {
    indent: o.indent ?? 2, sortKeys: !!o.sortKeys, lineWidth: -1, noRefs: true,
    flowLevel: o.flow ? 0 : -1,
    ...(o.quotes && o.quotes !== 'auto' ? { quoteStyle: o.quotes, forceQuotes: true } : {}),
  });
  return docs.length === 1 ? dump(docs[0]) : docs.map((d) => `---\n${dump(d)}`).join('');
}

export interface YamlCheck { valid: boolean; message?: string; line?: number; column?: number; near?: string; documents?: number; keys?: number; values?: number; depth?: number; anchors?: number; top?: string }

/** Parse every document in a YAML stream and summarise it, or say where the first problem is. */
export async function checkYaml(src: string): Promise<YamlCheck> {
  const yaml = await import('js-yaml');
  let docs: unknown[];
  try { docs = yaml.loadAll(src) as unknown[]; }
  catch (e) {
    const err = e as { reason?: string; message?: string; mark?: { line: number; column: number; snippet?: string } };
    return { valid: false, message: err.reason ?? err.message ?? String(e), line: err.mark ? err.mark.line + 1 : undefined, column: err.mark ? err.mark.column + 1 : undefined,
      near: err.mark ? (src.split('\n')[err.mark.line] ?? '').trim() : undefined };
  }
  let keys = 0, values = 0, depth = 0;
  const seen = new Set<unknown>();
  const walk = (v: unknown, d: number) => {
    if (d > depth) depth = d;
    if (v && typeof v === 'object') {
      if (seen.has(v)) return;
      seen.add(v);
      if (Array.isArray(v)) v.forEach((x) => walk(x, d + 1));
      else for (const [, x] of Object.entries(v as object)) { keys++; walk(x, d + 1); }
    } else values++;
  };
  docs.forEach((d) => walk(d, 0));
  const t = docs[0];
  return { valid: true, documents: docs.length, keys, values, depth, anchors: (src.match(/(^|[\s:\-,[{])&[^\s,\]}]+/g) ?? []).length,
    top: t === null || t === undefined ? 'empty' : Array.isArray(t) ? 'sequence (list)' : typeof t === 'object' ? 'mapping (object)' : `scalar (${typeof t})` };
}

export interface XmlCheck { valid: boolean; message?: string; line?: number; column?: number }

export async function checkXml(src: string): Promise<XmlCheck> {
  const { XMLValidator } = await import('fast-xml-parser');
  const r = XMLValidator.validate(src, { allowBooleanAttributes: false });
  if (r === true) return { valid: true };
  return { valid: false, message: r.err.msg, line: r.err.line, column: r.err.col };
}

export async function formatXml(src: string, o: { indent?: string; collapse?: boolean; minify?: boolean; keepComments?: boolean } = {}): Promise<string> {
  const check = await checkXml(src);
  if (!check.valid) throw new Error(`This is not well-formed XML. Line ${check.line}, column ${check.column}: ${check.message}`);
  const xmlFormat = (await import('xml-formatter')).default;
  const filter = o.keepComments === false ? (node: any) => node.type !== 'Comment' : undefined;
  if (o.minify) return xmlFormat.minify(src, { collapseContent: true, filter });
  return xmlFormat(src, { indentation: o.indent ?? '  ', collapseContent: o.collapse !== false, lineSeparator: '\n', filter });
}

/** Counts used by the validator summary. */
export async function xmlSummary(src: string): Promise<{ root: string; elements: number; attributes: number; depth: number }> {
  const { XMLParser } = await import('fast-xml-parser');
  const tree = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '@', processEntities: false }).parse(src) as any[];
  let elements = 0, attributes = 0, depth = 0, root = '';
  const walk = (nodes: any[], d: number) => {
    for (const n of nodes) {
      const name = Object.keys(n).find((k) => k !== ':@');
      if (!name || name === '#text' || name === '#comment' || name.startsWith('?') || name === '__cdata') continue;
      elements++;
      if (!root) root = name;
      if (d > depth) depth = d;
      attributes += Object.keys(n[':@'] ?? {}).length;
      if (Array.isArray(n[name])) walk(n[name], d + 1);
    }
  };
  walk(tree, 1);
  return { root, elements, attributes, depth };
}

const YAML_SAMPLE = `# deployment settings
service:   api
replicas: 3
ports: [8080, 8443]
env:
    LOG_LEVEL: "info"
    FEATURES:
        - search
        - export
`;
const XML_SAMPLE = '<?xml version="1.0" encoding="UTF-8"?><catalog><book id="b1" lang="en"><title>Dune</title><author>Frank Herbert</author><price currency="USD">9.99</price></book><book id="b2"><title>Emma</title><author>Jane Austen</author><price currency="GBP">6.50</price></book><!-- more soon --></catalog>';

export default defineTool({
  id: 'yaml-xml', name: 'YAML & XML', category: 'data', icon: 'FileCode',
  description: 'Format and validate YAML and XML. YAML is formatted with Prettier, so comments stay.',
  keywords: ['yaml', 'yml', 'xml', 'beautify', 'lint'],
  modes: [
    { id: 'yaml-formatter', name: 'Format YAML',
      help: {
        summary: 'Tidies the layout of YAML, the indentation-based format used for configuration files (Docker Compose, Kubernetes, CI pipelines). Fixes uneven indentation and spacing without changing the data.',
        steps: [
          'Paste the YAML.',
          'Keep Formatter on Prettier to preserve comments. Choose Rewrite only if you need to sort keys or force a quote style.',
          'Copy the result.',
        ],
        example: { input: 'a:   1\nlist:\n    - x\n    - y', output: 'a: 1\nlist:\n  - x\n  - y' },
        notes: [
          'Rewrite removes every comment, and replaces anchors and aliases (&name and *name) with full copies of the data they point to.',
          'Rewrite does not wrap long lines. Prettier only wraps where the Wrap prose option says so.',
          'Invalid YAML stops with an error that gives the line. Use Validate YAML for a fuller explanation.',
        ],
      },
      keywords: ['yml', 'beautify', 'validate yaml', 'lint', 'prettier'],
      description: 'Prettier keeps comments, anchors and document markers and only fixes the layout. Rewrite parses the YAML and writes it out again, which allows sorting keys and forcing quotes but drops comments and expands anchors.',
      inputs: [{ id: 'src', kind: 'code', language: 'yaml', label: 'YAML', sample: YAML_SAMPLE }],
      options: [
        { id: 'engine', label: 'Formatter', kind: 'select', default: 'prettier', choices: [{ value: 'prettier', label: 'Prettier (keeps comments)' }, { value: 'rewrite', label: 'Rewrite (sort keys, force quotes)' }] },
        ...prettierOptionSpecs(['quotes', 'prose'], (o) => o.engine !== 'rewrite').filter((o) => o.id !== 'useTabs'),
        { id: 'bracketSpacing', label: 'Spaces inside { }', kind: 'toggle', default: true, showIf: (o) => o.engine !== 'rewrite' },
        { id: 'indent', label: 'Indentation', kind: 'select', default: '2', showIf: (o) => o.engine === 'rewrite', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }] },
        { id: 'sortKeys', label: 'Sort keys', kind: 'toggle', showIf: (o) => o.engine === 'rewrite' },
        { id: 'quotes', label: 'String quotes', kind: 'select', default: 'auto', showIf: (o) => o.engine === 'rewrite', choices: [{ value: 'auto', label: 'Only where needed' }, { value: 'single', label: 'Always single' }, { value: 'double', label: 'Always double' }] },
        { id: 'flow', label: 'Compact flow style', kind: 'toggle', showIf: (o) => o.engine === 'rewrite', help: 'Writes everything as { } and [ ] on as few lines as possible.' },
      ],
      run: async ({ input, opt }) => {
        const src = need(input.src);
        if (opt.engine === 'rewrite') return { kind: 'code', language: 'yaml', value: await formatYaml(src, { indent: Number(opt.indent), sortKeys: !!opt.sortKeys, quotes: opt.quotes, flow: !!opt.flow }) };
        try { return { kind: 'code', language: 'yaml', value: await prettierFormat(src, 'yaml', { ...prettierOptionsFrom(opt), useTabs: false }) }; }
        catch (e) { throw prettierError(e, 'YAML'); }
      } },

    { id: 'yaml-validator', name: 'Validate YAML',
      help: {
        summary: 'Checks that YAML can be parsed. If not, it shows the line and column of the first problem. If it can, it reports how many documents, keys and values the file holds.',
        example: { input: 'name: Devvy\n  version: 2\ntags: [a, b', output: 'Result  Not valid YAML: bad indentation of a mapping entry\nLine    2\nColumn  10' },
        notes: [
          'Only the first error is reported.',
          'A key that appears twice in the same mapping is reported as an error.',
          'Tabs used for indentation are a common cause of errors: YAML allows only spaces. The result says so when that is the problem.',
          'This checks syntax only. It does not know whether the file is a correct Kubernetes manifest, Compose file or any other schema.',
          'Values are read by YAML 1.2 rules, so yes, no, on and off are plain text, not true and false.',
        ],
      },
      keywords: ['yml', 'lint', 'check', 'syntax'],
      description: 'Checks the syntax of every document in the file and reports where the first problem is.',
      inputs: [{ id: 'src', kind: 'code', language: 'yaml', label: 'YAML', sample: YAML_SAMPLE }],
      run: async ({ input }) => {
        const src = need(input.src);
        const r = await checkYaml(src);
        if (!r.valid) return { kind: 'kv', hero: true, rows: [
          { label: 'Result', value: 'Not valid YAML', hint: r.message },
          ...(r.line ? [{ label: 'Line', value: String(r.line) }, { label: 'Column', value: String(r.column) }, { label: 'Near', value: r.near || '(end of input)' }] : []),
          ...(/\t/.test(src.split('\n')[(r.line ?? 1) - 1]?.match(/^\s*/)?.[0] ?? '') ? [{ label: 'Hint', value: 'This line is indented with a tab. YAML only allows spaces for indentation.' }] : []),
        ] };
        return { kind: 'kv', hero: true, rows: [
          { label: 'Result', value: 'Valid YAML', hint: `YAML 1.2 core schema. Top level is a ${r.top}.` },
          { label: 'Documents', value: String(r.documents) },
          { label: 'Keys', value: r.keys!.toLocaleString('en-US') },
          { label: 'Scalar values', value: r.values!.toLocaleString('en-US') },
          { label: 'Deepest level', value: String(r.depth) },
          { label: 'Anchors', value: String(r.anchors) },
          { label: 'Size', value: formatBytes(new TextEncoder().encode(src).length) },
        ] };
      } },

    { id: 'xml-formatter', name: 'Format XML',
      help: {
        summary: 'Indents XML so its structure is readable, or removes the whitespace between tags to make it as small as possible.',
        example: { input: '<a><b id="1">x</b><c/></a>', output: '<a>\n  <b id="1">x</b>\n  <c/>\n</a>' },
        notes: [
          'The XML must be well-formed. If it is not, you get the line and column of the first problem and nothing is formatted.',
          'Whitespace inside text is trimmed and re-indented. Do not use this on documents where exact spacing inside elements matters.',
        ],
      },
      keywords: ['beautify', 'pretty print', 'minify xml', 'indent'],
      inputs: [{ id: 'src', kind: 'code', language: 'xml', label: 'XML', sample: XML_SAMPLE }],
      options: [
        { id: 'mode', label: 'Output', kind: 'select', default: 'pretty', choices: [{ value: 'pretty', label: 'Indented' }, { value: 'minify', label: 'Minified' }] },
        { id: 'indent', label: 'Indentation', kind: 'select', default: '2', showIf: (o) => o.mode !== 'minify',
          choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }] },
        { id: 'collapse', label: 'Keep short text on one line', kind: 'toggle', default: true, help: 'On: <title>Dune</title>. Off: the text goes on its own indented line.', showIf: (o) => o.mode !== 'minify' },
        { id: 'comments', label: 'Keep comments', kind: 'toggle', default: true },
      ],
      run: async ({ input, opt }) => ({ kind: 'code', language: 'xml', value: await formatXml(need(input.src), {
        indent: opt.indent === 'tab' ? '\t' : ' '.repeat(Number(opt.indent) || 2), collapse: !!opt.collapse, minify: opt.mode === 'minify', keepComments: !!opt.comments }) }) },

    { id: 'xml-validator', name: 'Validate XML',
      help: {
        summary: 'Checks that XML is well-formed: every tag is closed and correctly nested, attribute values are quoted, and there is a single root element. Reports the line and column of the first problem.',
        example: { input: '<note><to>Ada</to><from>Linus</note>', output: "Result  Not well-formed: expected closing tag 'from' (opened in line 1, col 19) instead of closing tag 'note'.\nLine    1\nColumn  30" },
        notes: [
          'The document is not checked against a DTD or an XSD schema, so it cannot tell you whether the right elements are present.',
          'Only the first error is reported.',
          'An attribute with no value (such as <input disabled>) is an error, as XML requires.',
        ],
      },
      keywords: ['well-formed', 'check', 'lint'],
      description: 'Checks that the document is well-formed: matching tags, quoted attributes, one root element.',
      inputs: [{ id: 'src', kind: 'code', language: 'xml', label: 'XML', sample: XML_SAMPLE }],
      run: async ({ input }) => {
        const src = need(input.src);
        const r = await checkXml(src);
        if (!r.valid) {
          const line = src.split('\n')[(r.line ?? 1) - 1] ?? '';
          return { kind: 'kv', hero: true, rows: [
            { label: 'Result', value: 'Not well-formed', hint: r.message },
            { label: 'Line', value: String(r.line) }, { label: 'Column', value: String(r.column) },
            { label: 'Near', value: line.slice(Math.max(0, (r.column ?? 1) - 31), (r.column ?? 1) + 29).trim() || '(end of input)' },
          ] };
        }
        const s = await xmlSummary(src);
        return { kind: 'kv', hero: true, rows: [
          { label: 'Result', value: 'Well-formed XML', hint: 'Structure only. The document is not checked against a DTD or XSD.' },
          { label: 'Root element', value: s.root || '-' },
          { label: 'Elements', value: s.elements.toLocaleString('en-US') },
          { label: 'Attributes', value: s.attributes.toLocaleString('en-US') },
          { label: 'Deepest level', value: String(s.depth) },
          { label: 'Size', value: formatBytes(new TextEncoder().encode(src).length) },
        ] };
      } },
  ],
});
