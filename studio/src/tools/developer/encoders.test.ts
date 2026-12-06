import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, base64ToBytes, bytesToBase64, bytesToHex, hexToBytes, sniff, utf8, utf8Decode } from './_bytes';
import { htmlDecode, htmlEncode, looksLikeMorse, morseDecode, morseEncode, rot, urlDecode, urlEncode } from './encoders';
import tool from './encoders';

const run = (id: string, src: string, opt: Record<string, unknown> = {}, files: Record<string, File[]> = {}) =>
  tool.modes!.find((m) => m.id === id)!.run({ input: { src }, opt, files, api: {} as any, signal: new AbortController().signal }) as any;
const text = 'Hello, Devvy! Привет 👋';

describe('base64', () => {
  it('round-trips UTF-8, URL-safe and unpadded forms', () => {
    const b64 = bytesToBase64(utf8(text));
    expect(b64).toBe('SGVsbG8sIERldnZ5ISDQn9GA0LjQstC10YIg8J+Riw==');
    expect(utf8Decode(base64ToBytes(b64))).toBe(text);
    const safe = bytesToBase64(utf8(text), { urlSafe: true, padding: false });
    expect(safe).toBe('SGVsbG8sIERldnZ5ISDQn9GA0LjQstC10YIg8J-Riw');
    expect(utf8Decode(base64ToBytes(safe))).toBe(text);
    expect(utf8Decode(base64ToBytes('data:text/plain;base64,SGk=\n'))).toBe('Hi');
    expect(bytesToBase64(utf8('a'.repeat(10)), { wrap: 4 })).toBe('YWFh\nYWFh\nYWFh\nYQ==');
  });
  it('explains bad input', () => {
    expect(() => base64ToBytes('abc$')).toThrow(/"\$"/);
    expect(() => base64ToBytes('abcde')).toThrow(/cut short/);
  });
  it('the decode mode returns a file for binary data', () => {
    expect(run('base64-decode', 'SGk=', { as: 'auto' })).toEqual({ kind: 'code', value: 'Hi', language: undefined });
    const png = run('base64-decode', bytesToBase64(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255])), { as: 'auto' });
    expect(png.kind).toBe('files');
    expect(png.files[0].filename).toBe('decoded.png');
    expect(() => run('base64-decode', '/w==', { as: 'utf8' })).toThrow(/not UTF-8/);
    expect(run('base64-decode', '6Q==', { as: 'latin1' }).value).toBe('é');
  });
  it('the encode mode prefers a file and can emit a data URI', async () => {
    const f = new File([new Uint8Array([1, 2, 3])], 'a.bin', { type: 'application/x-test' });
    expect((await run('base64', 'ignored', { padding: true, wrap: '0', dataUri: true }, { file: [f] })).value).toBe('data:application/x-test;base64,AQID');
    expect((await run('base64', 'Hi', { padding: true, wrap: '0' })).value).toBe('SGk=');
  });
});

describe('image to base64', () => {
  it('builds a data URI with CSS and HTML snippets', async () => {
    const f = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'dot.svg', { type: 'image/svg+xml' });
    const out = await run('image-to-base64', '', {}, { file: [f] });
    const uri = out.parts[0].output.value as string;
    expect(uri.startsWith('data:image/svg+xml;base64,PHN2Zy')).toBe(true);
    expect(atob(out.parts[1].output.value)).toBe('<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect(out.parts[2].output.value).toContain(`background-image: url("${uri}");`);
    expect(out.parts[3].output.value).toBe(`<img src="${uri}" alt="">\n`);
    expect(out.parts[0].output.filename).toBe('dot.datauri.txt');
  });
});

describe('base32 and hex', () => {
  it('matches the RFC 4648 vectors', () => {
    const v: [string, string][] = [['', ''], ['f', 'MY======'], ['fo', 'MZXQ===='], ['foo', 'MZXW6==='], ['foob', 'MZXW6YQ='], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI======']];
    for (const [plain, enc] of v) {
      expect(base32Encode(utf8(plain))).toBe(enc);
      expect(utf8Decode(base32Decode(enc))).toBe(plain);
    }
    expect(base32Encode(utf8('foobar'), 'hex', false)).toBe('CPNMUOJ1E8');
    expect(utf8Decode(base32Decode('mzxw 6ytb oi'))).toBe('foobar');
    expect(() => base32Decode('MZ1')).toThrow(/"1"/);
  });
  it('encodes and decodes hex in every layout', () => {
    expect(bytesToHex(utf8('Hé'))).toBe('48c3a9');
    expect(bytesToHex(utf8('Hi'), { upper: true, separator: ', ', prefix: '0x' })).toBe('0x48, 0x69');
    for (const s of ['48c3a9', '48 C3 A9', '48:c3:a9', '0x48, 0xc3, 0xa9', '\\x48\\xc3\\xa9', '%48%C3%A9']) expect(utf8Decode(hexToBytes(s))).toBe('Hé');
    expect(() => hexToBytes('abc')).toThrow(/odd/);
    expect(() => hexToBytes('zz')).toThrow(/"z"/);
  });
  it('recognises file types', () => {
    expect(sniff(new Uint8Array([0x25, 0x50, 0x44, 0x46])).ext).toBe('pdf');
    expect(sniff(new Uint8Array([1, 2, 3])).ext).toBe('bin');
  });
});

describe('url and html', () => {
  it('encodes for each context', () => {
    expect(urlEncode("a b&c/d?é!'")).toBe('a%20b%26c%2Fd%3F%C3%A9%21%27');
    expect(urlEncode('https://x.com/a b?q=é&r=1', 'uri')).toBe('https://x.com/a%20b?q=%C3%A9&r=1');
    expect(urlEncode('a b+c', 'form')).toBe('a+b%2Bc');
    expect(urlEncode('aé', 'all')).toBe('%61%C3%A9');
  });
  it('decodes leniently', () => {
    expect(urlDecode('a%20b%26c%2Fd%3F%C3%A9')).toBe('a b&c/d?é');
    expect(urlDecode('a+b%2Bc', true)).toBe('a b+c');
    expect(urlDecode('100% sure %C3%A9 %E9 %zz')).toBe('100% sure é %E9 %zz');
    expect(run('url-decoder', '%2520', { repeat: true }).value).toBe(' ');
  });
  it('encodes and decodes HTML entities', () => {
    expect(htmlEncode('<a href="x">Tom & "Jerry\'s" café</a>')).toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; &quot;Jerry&#39;s&quot; café&lt;/a&gt;');
    expect(htmlEncode('café © 😀', { scope: 'nonascii' })).toBe('caf&eacute; &copy; &#128512;');
    expect(htmlEncode('é<', { scope: 'nonascii', style: 'hex' })).toBe('&#xE9;&lt;');
    expect(htmlEncode('a b', { scope: 'all', style: 'decimal' })).toBe('&#97; &#98;');
    expect(htmlDecode('&lt;p&gt;Caf&eacute; &mdash; 5 &euro; &amp;amp; &#169; &#x27;25 &zzz; &copy')).toBe('<p>Café — 5 € &amp; © \'25 &zzz; ©');
    expect(htmlDecode(htmlEncode('<b>x & y</b>'))).toBe('<b>x & y</b>');
  });
});

describe('rot and morse', () => {
  it('rotates and undoes itself', () => {
    expect(rot('Hello, World! 2025', 'rot13')).toBe('Uryyb, Jbeyq! 2025');
    expect(rot(rot('Hello', 'rot13'), 'rot13')).toBe('Hello');
    expect(rot('2025 abc', 'rot5')).toBe('7570 abc');
    expect(rot('a1', 'rot18')).toBe('n6');
    expect(rot(rot('Hello, World! ~', 'rot47'), 'rot47')).toBe('Hello, World! ~');
    expect(rot('xyz ABC', 'caesar', 3)).toBe('abc DEF');
    expect(rot('abc', 'caesar', -3)).toBe('xyz');
  });
  it('translates morse both ways', () => {
    expect(morseEncode('SOS save é')).toBe('... --- ... / ... .- ...- . / .');
    expect(morseDecode('... --- ... / ... .- ...- .')).toBe('SOS SAVE');
    expect(morseDecode('···  −−−')).toBe('SO');
    expect(morseDecode('.... ..   - .... . .-. .')).toBe('HI THERE');
    expect(looksLikeMorse('... --- ...')).toBe(true);
    expect(looksLikeMorse('hello - there')).toBe(false);
    expect(() => morseEncode('😀')).toThrow(/Morse/);
    expect(run('morse-code', '.- -...', { direction: 'auto' }).value).toBe('AB');
  });
});
