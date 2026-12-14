/** WSDL 1.1 → operations → SOAP 1.1 / 1.2 envelopes. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildEnvelope, ENV11, ENV12, parseWsdl, parseXml, xmlEscape } from '../src/core/k6/wsdl';

const wsdl = parseWsdl(readFileSync(join(__dirname, 'fixtures', 'calc.wsdl'), 'utf8'));
const find = (n: (x: XNodeLike) => boolean, x: XNodeLike): XNodeLike | undefined => (n(x) ? x : x.children.map((c) => find(n, c)).find(Boolean));
type XNodeLike = ReturnType<typeof parseXml>;

describe('WSDL', () => {
  it('lists each operation per binding with version, action, address and style', () => {
    const ops = wsdl.operations.map((o) => [o.operation, o.version, o.soapAction, o.address, o.style]);
    expect(ops).toEqual([
      ['Add', '1.1', 'http://example.com/calc/Add', 'http://127.0.0.1:8080/calc', 'document'],
      ['Add', '1.2', 'http://example.com/calc/Add', 'http://127.0.0.1:8080/calc', 'document'],
      ['Echo', '1.1', 'urn:echo', 'http://127.0.0.1:8080/echo', 'rpc'],
    ]);
    expect(wsdl.targetNamespace).toBe('http://example.com/calc');
  });

  it('builds a document/literal SOAP 1.1 envelope with sample values from the schema', () => {
    const env = buildEnvelope(wsdl, wsdl.operations[0]);
    const x = parseXml(env);
    const root = x.children[0];
    expect(root.local).toBe('Envelope');
    expect(root.ns).toBe(ENV11);
    const add = find((n) => n.local === 'Add', root)!;
    expect(add.ns).toBe('http://example.com/calc');
    expect(add.children.map((c) => c.local)).toEqual(['intA', 'intB', 'options']);
    expect(find((n) => n.local === 'intA', add)!.text.trim()).toBe('0');
    expect(find((n) => n.local === 'mode', add)!.text.trim()).toBe('fast');
    expect(find((n) => n.local === 'round', add)!.text.trim()).toBe('true');
    for (const c of add.children) expect(c.ns, c.local).toBe('http://example.com/calc');
  });

  it('uses the SOAP 1.2 namespace for 1.2, and can switch versions', () => {
    expect(parseXml(buildEnvelope(wsdl, wsdl.operations[1])).children[0].ns).toBe(ENV12);
    expect(parseXml(buildEnvelope(wsdl, wsdl.operations[0], '1.2')).children[0].ns).toBe(ENV12);
  });

  it('wraps rpc parts in an element named after the operation, in the body namespace', () => {
    const x = parseXml(buildEnvelope(wsdl, wsdl.operations[2]));
    const echo = find((n) => n.local === 'Echo', x)!;
    expect(echo.ns).toBe('urn:echo-ns');
    expect(echo.children.map((c) => c.local)).toEqual(['text', 'count']);
  });

  it('parses XML with namespaces, entities and CDATA, and escapes text', () => {
    const x = parseXml('<?xml version="1.0"?><!-- c --><a xmlns="urn:a" xmlns:b="urn:b"><b:c k="1 &amp; 2">x &lt; y<![CDATA[<z>]]></b:c></a>');
    const c = x.children[0].children[0];
    expect([x.children[0].ns, c.ns, c.local, c.prefix, c.attrs.k, c.text]).toEqual(['urn:a', 'urn:b', 'c', 'b', '1 & 2', 'x < y<z>']);
    expect(xmlEscape('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;');
    expect(() => parseWsdl('<root/>')).toThrow();
  });
});
