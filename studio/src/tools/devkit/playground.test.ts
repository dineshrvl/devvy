import { describe, expect, it } from 'vitest';
import {
  buildDocument, cleanUrls, decodeShare, encodeShare, exportDocument, isExpandable, nodeText, normalizeCode, pushLog, readExported, serializeValue, SAMPLE_CODE,
  type PlayCode,
} from './_playground';

const code: PlayCode = { html: '<p>hi</p>', css: 'p{}', js: 'let x: number = 1;', lang: 'ts', scripts: ['https://cdn.example/a.js', 'javascript:alert(1)', '//cdn.example/b.js'], styles: ['https://cdn.example/a.css?x="1"'], module: true };

describe('playground documents', () => {
  it('keeps only usable resource URLs', () => {
    expect(cleanUrls('https://a/x.js\n\n# note\nfile:///etc/passwd\n//b/y.js, https://a/x.js')).toEqual(['https://a/x.js', 'https://b/y.js']);
    expect(cleanUrls(undefined)).toEqual([]);
  });
  it('adds external files in order and runs compiled output', () => {
    const doc = buildDocument(code, { compiledJs: 'let x = 1;' });
    expect(doc).toContain('<link rel="stylesheet" href="https://cdn.example/a.css?x=&quot;1&quot;">');
    expect(doc).toContain('<script src="https://cdn.example/a.js"></script>\n<script src="https://cdn.example/b.js"></script>\n<script type="module">\nlet x = 1;\n</script>');
    expect(doc).not.toContain('javascript:alert'); expect(doc).not.toContain('x: number');
    expect(doc.indexOf('<link')).toBeLessThan(doc.indexOf('<style>'));
    expect(buildDocument(SAMPLE_CODE)).not.toContain('type="module"');
  });
  it('exported files carry their source and open again', () => {
    const tricky = { ...code, js: 'const s = "</script>";' };
    const file = exportDocument(tricky, { compiledJs: 'const s = "<\\/script>";' });
    expect(readExported(file)).toEqual(normalizeCode(tricky));
    expect(new DOMParser().parseFromString(file, 'text/html').querySelectorAll('script').length).toBe(4);
    expect(readExported(exportDocument(code, { embedSource: false }))).toBeNull();
    expect(readExported('<p>plain</p>')).toBeNull();
  });
});

describe('playground sharing', () => {
  it('round-trips through a share code and a link', () => {
    const s = encodeShare(code);
    expect(s).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(decodeShare(s)).toEqual(normalizeCode(code));
    expect(decodeShare(`https://app.example/tools#play=${s}`)).toEqual(normalizeCode(code));
    const uni = { ...SAMPLE_CODE, html: '<p>héllo ✓ 日本</p>' };
    expect(decodeShare(encodeShare(uni)).html).toBe(uni.html);
    expect(decodeShare(encodeShare(SAMPLE_CODE)).lang).toBe('js');
  });
  it('rejects bad input plainly', () => {
    expect(() => decodeShare('hello')).toThrow('not a playground share code');
    expect(() => decodeShare('v1.AAAA')).toThrow('damaged');
  });
});

describe('playground console values', () => {
  it('serialises nested values for inspection', () => {
    const n = serializeValue({ a: 1, b: 'two', c: [1, 2, { d: null }], e: undefined, f() {} });
    expect(isExpandable(n)).toBe(true);
    expect(nodeText(n)).toBe('{a: 1, b: "two", c: (3) [1, 2, {d: null}], e: undefined, f: ƒ f()}');
    expect(nodeText(serializeValue('plain'), true)).toBe('plain');
    expect(nodeText(serializeValue('q'))).toBe('"q"');
    expect(nodeText(serializeValue(-0))).toBe('-0');
    expect(nodeText(serializeValue(10n))).toBe('10n');
    expect(nodeText(serializeValue(new Map([['k', 1]])))).toBe('Map(1) {k: 1}');
    expect(nodeText(serializeValue(new Set([1, 2])))).toBe('Set(2) {0: 1, 1: 2}');
    expect(nodeText(serializeValue(new Uint8Array([1, 2])))).toBe('Uint8Array (2) [1, 2]');
    expect(nodeText(serializeValue(new Date(0)))).toBe('1970-01-01T00:00:00.000Z');
    expect(serializeValue(new Error('boom')).t).toBe('err');
    expect(isExpandable(serializeValue([]))).toBe(false);
  });
  it('marks circular references and limits depth and size', () => {
    const o: any = { name: 'o' }; o.self = o;
    expect(nodeText(serializeValue(o))).toBe('{name: "o", self: [Circular]}');
    const deep = { a: { b: { c: { d: { e: { f: 1 } } } } } };
    let n: any = serializeValue(deep);
    for (let i = 0; i < 4; i++) n = n.e[0][1];
    expect(n.x).toBe(1); expect(n.e).toEqual([]); expect(n.n).toBe(1);
    const big: any = serializeValue(Array.from({ length: 500 }, (_, i) => i));
    expect(big.n).toBe(500); expect(big.e.length).toBe(100);
    expect(nodeText(big)).toContain('… +492');
    class Point { x = 1; }
    expect(nodeText(serializeValue(new Point()))).toBe('Point {x: 1}');
  });
  it('keeps structured arguments on log lines and never merges console input', () => {
    const args = [serializeValue({ a: 1 })];
    let l = pushLog([], 'log', '{a: 1}', 500, { args });
    expect(l[0].args).toBe(args);
    l = pushLog(l, 'input', '1+1'); l = pushLog(l, 'input', '1+1'); l = pushLog(l, 'result', '2'); l = pushLog(l, 'result', '2');
    expect(l.length).toBe(5);
  });
  it('the capture script parses as JavaScript', () => {
    const doc = buildDocument(SAMPLE_CODE, { captureToken: 't' });
    const src = /<script>([\s\S]*?)<\/script>/.exec(doc)![1];
    expect(() => new Function(src)).not.toThrow();
  });
});
