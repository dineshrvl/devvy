import { describe, expect, it } from 'vitest';
import tool, { checkXml, checkYaml, formatXml, formatYaml, xmlSummary } from './yaml-xml';

const run = (id: string, src: string, opt: Record<string, unknown> = {}) =>
  tool.modes!.find((m) => m.id === id)!.run({ input: { src }, opt, files: {}, api: {} as any, signal: new AbortController().signal }) as any;

describe('yaml', () => {
  it('re-indents, sorts keys and keeps documents apart', async () => {
    expect(await formatYaml('b:   2\na:\n    - x\n    - z\n', { sortKeys: true })).toBe('a:\n  - x\n  - z\nb: 2\n');
    expect(await formatYaml('a: {b: 1}', { indent: 4 })).toBe('a:\n    b: 1\n');
    expect(await formatYaml('a: 1\n---\nb: 2\n')).toBe('---\na: 1\n---\nb: 2\n');
    expect(await formatYaml('a: hi', { quotes: 'double' })).toBe('a: "hi"\n');
  });
  it('formats with Prettier and keeps comments and anchors', async () => {
    const src = '# top\nbase:   &b {a: 1}\nlist:\n    - x   # why\n    - "y"\nuse: *b\n';
    expect((await run('yaml-formatter', src, { engine: 'prettier', printWidth: 80, tabWidth: 2, bracketSpacing: true })).value).toBe('# top\nbase: &b { a: 1 }\nlist:\n  - x # why\n  - "y"\nuse: *b\n');
    expect((await run('yaml-formatter', 'a: "x"\n', { engine: 'prettier', singleQuote: true })).value).toBe("a: 'x'\n");
    expect((await run('yaml-formatter', 'b: 1\na: 2\n', { engine: 'rewrite', indent: '2', sortKeys: true, quotes: 'auto' })).value).toBe('a: 2\nb: 1\n');
    await expect(run('yaml-formatter', 'a: [1, 2', { engine: 'prettier' })).rejects.toThrow(/could not be parsed/);
  });
  it('validates and summarises', async () => {
    expect(await checkYaml('a: 1\nb: [x, y]\n---\nc: {d: null}\n')).toMatchObject({ valid: true, documents: 2, keys: 4, values: 4, depth: 2, top: 'mapping (object)' });
    const bad = await checkYaml('a:\n  - 1\n b: 2\n');
    expect(bad.valid).toBe(false);
    expect(bad.line).toBeGreaterThan(1);
    expect((await run('yaml-validator', 'a: 1')).rows[0].value).toBe('Valid YAML');
    expect((await run('yaml-validator', 'a: [1')).rows[0].value).toBe('Not valid YAML');
  });
  it('explains invalid YAML', async () => {
    await expect(formatYaml('a: [1, 2')).rejects.toThrow(/not valid YAML/);
  });
});

describe('xml', () => {
  const xml = '<a x="1"><b>t</b><!-- c --><c><d/></c></a>';
  it('formats and minifies', async () => {
    expect(await formatXml(xml)).toBe('<a x="1">\n  <b>t</b>\n  <!-- c -->\n  <c>\n    <d/>\n  </c>\n</a>');
    expect(await formatXml(xml, { indent: '\t', keepComments: false })).toBe('<a x="1">\n\t<b>t</b>\n\t<c>\n\t\t<d/>\n\t</c>\n</a>');
    expect(await formatXml('<a>\n  <b> t </b>\n</a>', { minify: true })).toBe('<a><b> t </b></a>');
  });
  it('validates with a position', async () => {
    expect(await checkXml(xml)).toEqual({ valid: true });
    const bad = await checkXml('<a>\n  <b>\n</a>');
    expect(bad.valid).toBe(false);
    expect(bad.line).toBeGreaterThan(1);
    await expect(formatXml('<a><b></a>')).rejects.toThrow(/not well-formed/);
  });
  it('summarises a document', async () => {
    expect(await xmlSummary(`<?xml version="1.0"?>${xml}`)).toEqual({ root: 'a', elements: 4, attributes: 1, depth: 3 });
  });
});
