import { describe, expect, it } from 'vitest';
import { looksLikeRadix, radixToBytes, textToRadix } from './number-bases';
import { asciiRows, fromCodePoints, hexDump, inspect, parseInBase, toBase, toCodePoints, unicodeEscape, unicodeUnescape, visualizeWhitespace } from './_numberBasesRun';
import { charBlock, charCategory, charName } from './_unicode';
import { utf8Decode } from './_bytes';
import tool from './number-bases';

// Binary, octal and ASCII converters are aliases of Text to codes with the base set.
const run = (id: string, src: string, opt: Record<string, unknown> = {}) => {
  const alias = (tool.aliases ?? []).find((a) => a.id === id && a.mode);
  return tool.modes!.find((m) => m.id === (alias?.mode ?? id))!.run({ input: { src }, opt: { ...alias?.opt, ...opt }, files: {}, api: {} as any, signal: new AbortController().signal }) as any;
};

describe('number bases', () => {
  it('parses with prefixes, separators and signs', async () => {
    expect(parseInBase('255')).toEqual({ value: 255n, base: 10 });
    expect(parseInBase('0xFF')).toEqual({ value: 255n, base: 16 });
    expect(parseInBase('0b1111_0000')).toEqual({ value: 240n, base: 2 });
    expect(parseInBase('-0o17')).toEqual({ value: -15n, base: 8 });
    expect(parseInBase('ff', 16).value).toBe(255n);
    expect(parseInBase('zz', 36).value).toBe(1295n);
    expect(parseInBase('1,000,000').value).toBe(1000000n);
    expect(parseInBase('0b11', 16).value).toBe(0xb11n);
  });
  it('handles numbers far beyond 64 bits', async () => {
    const big = '123456789012345678901234567890123456789';
    const hex = toBase(parseInBase(big).value, 16);
    expect(toBase(parseInBase(hex, 16).value, 10)).toBe(big);
  });
  it('formats and groups', async () => {
    expect(toBase(255n, 2, { group: 4 })).toBe('1111 1111');
    expect(toBase(5n, 2, { group: 4 })).toBe('0101');
    expect(toBase(1234567n, 10, { group: 3 })).toBe('1,234,567');
    expect(toBase(-255n, 16, { upper: true })).toBe('-FF');
  });
  it('rejects bad digits clearly', async () => {
    expect(() => parseInBase('129', 2)).toThrow(/"2" is not a digit in base 2/);
    expect(() => parseInBase('1.5')).toThrow(/whole numbers/);
    expect(() => parseInBase('1', 40)).toThrow(/2 to 36/);
  });
  it('the mode lists every base', async () => {
    const rows = (await run('number-base-converter', '', { value: '0xff', from: '0', to: 36 })).rows;
    expect(rows.find((r: any) => r.label === 'Decimal').value).toBe('255');
    expect(rows.find((r: any) => r.label === 'Binary').value).toBe('11111111');
    expect(rows.find((r: any) => r.label === 'Octal').value).toBe('377');
    expect(rows.find((r: any) => r.label === 'Base 36').value).toBe('73');
  });
});

describe('text and byte values', () => {
  it('converts text to binary, octal and decimal and back', async () => {
    expect(textToRadix('Hi', 2)).toBe('01001000 01101001');
    expect(textToRadix('Hi', 8)).toBe('110 151');
    expect(textToRadix('Hi', 10)).toBe('72 105');
    expect(textToRadix('é', 2, { separator: '' })).toBe('1100001110101001');
    expect(utf8Decode(radixToBytes('01001000 01101001', 2))).toBe('Hi');
    expect(utf8Decode(radixToBytes('1100001110101001', 2))).toBe('é');
    expect(utf8Decode(radixToBytes('110, 151', 8))).toBe('Hi');
    expect(utf8Decode(radixToBytes('72 105', 10))).toBe('Hi');
    expect(() => radixToBytes('0100100', 2)).not.toThrow();
    expect(() => radixToBytes('010010001', 2)).toThrow(/8 digits per byte/);
    expect(() => radixToBytes('300', 10)).toThrow(/larger than one byte/);
  });
  it('detects direction', async () => {
    expect(looksLikeRadix('01001000 01101001', 2)).toBe(true);
    expect(looksLikeRadix('hello', 2)).toBe(false);
    expect(looksLikeRadix('72 105', 10)).toBe(true);
    expect(looksLikeRadix('2025', 10)).toBe(false);
    expect((await run('binary-converter', '01001000 01101001', { direction: 'auto' })).value).toBe('Hi');
    expect((await run('ascii-converter', 'Hi', { direction: 'auto', separator: 'comma' })).value).toBe('72, 105');
    expect((await run('octal-converter', 'Hi', { direction: 'encode', separator: 'none' })).value).toBe('110151');
  });
  it('builds the ASCII table', async () => {
    const rows = asciiRows(0, 127);
    expect(rows).toHaveLength(128);
    expect(rows[65]).toEqual([65, '41', '101', '01000001', 'A', '&#65;', 'Latin capital letter a']);
    expect(rows[10].slice(4)).toEqual(['LF', '', 'Line feed']);
    expect((await run('ascii-table', '', { range: 'ascii', find: 'A' })).rows).toHaveLength(1);
    expect((await run('ascii-table', '', { range: 'control' })).rows).toHaveLength(33);
  });
});

describe('unicode', () => {
  it('escapes in each style', async () => {
    expect(unicodeEscape('aé😀')).toBe('a\\u00E9\\uD83D\\uDE00');
    expect(unicodeEscape('aé😀', 'es6')).toBe('a\\u{E9}\\u{1F600}');
    expect(unicodeEscape('é😀', 'python')).toBe('\\u00E9\\U0001F600');
    expect(unicodeEscape('é', 'html-dec')).toBe('&#233;');
    expect(unicodeEscape('a', 'js', true)).toBe('\\u0041'.replace('41', '61'));
  });
  it('unescapes every style', async () => {
    expect(unicodeUnescape('a\\u00E9\\uD83D\\uDE00 \\u{1F600} \\U0001F600 \\x41 &#233; &#xE9; U+00E9')).toBe('aé😀 😀 😀 A é é é');
  });
  it('lists and reads code points', async () => {
    expect(toCodePoints('Hé😀')).toBe('U+0048 U+00E9 U+1F600');
    expect(toCodePoints('Hi', 'decimal', ', ')).toBe('72, 105');
    expect(fromCodePoints('U+0048 U+00E9, 0x1F600 &#x41;')).toBe('Hé😀A');
    expect(fromCodePoints('72 105', true)).toBe('Hi');
    expect(() => fromCodePoints('U+110000')).toThrow(/above/);
    expect(() => fromCodePoints('hello')).toThrow(/not a code point/);
  });
  it('names, categorises and inspects characters', async () => {
    expect(charName(0x41)).toBe('LATIN CAPITAL LETTER A');
    expect(charName(0x200b)).toBe('ZERO WIDTH SPACE');
    expect(charName(0x4e2d)).toBe('CJK UNIFIED IDEOGRAPH-4E2D');
    expect(charName(0xd55c)).toBe('HANGUL SYLLABLE HAN');
    expect(charName(0x3c0)).toBe('GREEK SMALL LETTER PI');
    expect(charName(0xe9)).toBe('LATIN SMALL LETTER E WITH ACUTE');
    expect(charName(0xc5)).toBe('LATIN CAPITAL LETTER A WITH RING ABOVE');
    expect(charName(0xe7)).toBe('LATIN SMALL LETTER C WITH CEDILLA');
    expect(charName(0x301)).toBe('COMBINING ACUTE ACCENT');
    expect(charName(0x308)).toBe('COMBINING DIAERESIS');
    expect(charName(0x212b)).toBe('');
    expect(charCategory(0x41).code).toBe('Lu');
    expect(charCategory(0x20ac).code).toBe('Sc');
    expect(charCategory(0x301).code).toBe('Mn');
    expect(charBlock(0x1f600)).toBe('Emoticons');
    const rows = inspect('A€😀');
    expect(rows[0].slice(0, 2)).toEqual(['A', 'U+0041']);
    expect(rows[1][5]).toBe('E2 82 AC');
    expect(rows[2].slice(5, 8)).toEqual(['F0 9F 98 80', 'D83D DE00', 128512]);
  });
});

describe('file modes', () => {
  it('hex viewer reads a slice of a file', async () => {
    const f = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])], 'pic.png');
    const out = await tool.modes!.find((m) => m.id === 'hex-viewer')!.run({ input: {}, opt: { width: '8', start: '0x8', length: 16, upper: true }, files: { file: [f] }, api: {} as any, signal: new AbortController().signal }) as any;
    expect(out.parts[0].output.rows).toEqual([['00000008', '01 02 03 04 05 06 07 08', '........'], ['00000010', '09 0A', '..']]);
    expect(out.parts[2].output.rows.find((r: any) => r.label === 'Type from first bytes').value).toBe('image/png');
    expect(out.parts[2].output.rows.find((r: any) => r.label === 'Showing').value).toBe('bytes 8 to 17');
  });
});

describe('hex dump and whitespace', () => {
  it('lays out offsets, hex and ASCII', async () => {
    const d = hexDump(new Uint8Array([72, 105, 0, 255, 32, 126, 127, 10, 65, 66]), 0, 8);
    expect(d.rows).toEqual([['00000000', '48 69 00 ff 20 7e 7f 0a', 'Hi.. ~..'], ['00000008', '41 42', 'AB']]);
    expect(d.text.split('\n')[1]).toBe('00000008  41 42                    |AB|');
    expect(hexDump(new Uint8Array(17), 0x10, 16, true).rows[1][0]).toBe('00000020');
  });
  it('marks invisible characters and summarises them', async () => {
    const r = visualizeWhitespace('a b\tc\u00a0d\u200b \r\n\te');
    expect(r.shown).toBe('a·b→\tc[NBSP]d[ZWSP]·␍↵\n→\te');
    expect(r.summary.find((s) => s.label === 'Hidden or unusual characters')!.value).toBe('2');
    expect(r.summary.find((s) => s.label === 'Line endings')!.value).toBe('CRLF (1)');
    expect(r.summary.find((s) => s.label === 'Lines with trailing whitespace')!.value).toBe('1');
    expect(r.found.find((f) => f[1] === 'U+00A0')).toEqual(['No-break space', 'U+00A0', '[NBSP]', 1, '1:6']);
    expect(visualizeWhitespace('a b', { spaces: false }).shown).toBe('a b');
  });
});

import { charInfo, formatNumber, graphemes, ieee754, normalForms, parseNumber, textSummary, twosComplement } from './_numberBasesRun';
import { charScript, loadNames } from './_unicode';
import { allEntities, entityName } from './_entities';
import { htmlDecode } from './encoders';

describe('fractions, negatives and two\'s complement', () => {
  const conv = (src: string, from: number, to: number, o = {}) => formatNumber(parseNumber(src, from), to, o);
  const rows = async (opt: Record<string, unknown>) => (await run('number-base-converter', '', { from: '0', to: 36, ...opt })).rows as { label: string; value: string; hint?: string }[];
  const row = async (opt: Record<string, unknown>, label: string) => (await rows(opt)).find((r) => r.label === label);
  it('converts fractions exactly where they end', async () => {
    expect(conv('10.625', 10, 2)).toEqual({ text: '1010.101', exact: true, repeat: undefined });
    expect(conv('0.1', 2, 10).text).toBe('0.5');
    expect(conv('ff.8', 16, 10).text).toBe('255.5');
    expect(conv('-0x1.8', 0, 10).text).toBe('-1.5');
    expect(conv('.75', 10, 8).text).toBe('0.6');
    expect(conv('0.z', 36, 10, { digits: 40 })).toMatchObject({ text: '0.97222222222222222222222222222222222222' + '22', exact: false, repeat: '2' });
  });
  it('finds the repeating block when a fraction never ends', async () => {
    expect(conv('0.1', 10, 2, { digits: 12 })).toEqual({ text: '0.000110011001', exact: false, repeat: '0011' });
    expect(conv('0.2', 10, 3, { digits: 8 })).toEqual({ text: '0.01210121', exact: false, repeat: '0121' });
    expect(conv('1.3', 10, 16, { digits: 6, upper: true })).toEqual({ text: '1.4CCCCC', exact: false, repeat: 'C' });
  });
  it('keeps huge values and tiny fractions exact', async () => {
    const big = '123456789012345678901234567890.000000000000000000000000000001';
    expect(formatNumber(parseNumber(formatNumber(parseNumber(big), 10, { digits: 60 }).text), 10, { digits: 60 }).text).toBe(big);
    expect(conv('0.' + '0'.repeat(63) + '1', 2, 2, { digits: 100 }).text).toBe('0.' + '0'.repeat(63) + '1');
  });
  it('rejects malformed numbers', async () => {
    expect(() => parseNumber('1.2.3')).toThrow(/only one point/);
    expect(() => parseNumber('12.9', 8)).toThrow(/"9" is not a digit in base 8/);
    expect(() => parseNumber('0x')).toThrow(/after the prefix/);
    expect(() => parseNumber('5', 1)).toThrow(/2 to 36/);
    expect(parseNumber('-0').neg).toBe(false);
  });
  it('two\'s complement at a width', () => {
    expect(twosComplement(-1n, 8)).toMatchObject({ pattern: 255n, signed: -1n, unsigned: 255n });
    expect(twosComplement(-128n, 8)!.pattern).toBe(128n);
    expect(twosComplement(-129n, 8)).toBeNull();
    expect(twosComplement(200n, 8)).toMatchObject({ signed: -56n, unsigned: 200n, fitsSigned: false });
    expect(twosComplement(256n, 8)).toBeNull();
    expect(twosComplement(-(2n ** 63n), 64)!.pattern.toString(16)).toBe('8000000000000000');
  });
  it('the mode shows negative numbers, fractions and bit patterns', async () => {
    expect((await row({ value: '-42', width: '8' }, "Two's complement, 8-bit binary"))!.value).toBe('11010110');
    expect((await row({ value: '-42', width: '16', upper: true }, "Two's complement, 16-bit hex"))!.value).toBe('FFD6');
    expect((await row({ value: '-42' }, 'Binary'))!.value).toBe('-101010');
    expect((await row({ value: '0xff', width: '8', reading: 'bits' }, 'Decimal'))!.value).toBe('-1');
    expect((await row({ value: 'ffffffff', from: '16', width: '32', reading: 'bits' }, 'As signed 32-bit'))!.value).toBe('-1');
    expect((await row({ value: '300', width: '8' }, "Two's complement, 8-bit"))!.hint).toMatch(/-128 to 127/);
    expect((await row({ value: '5', width: 'custom', widthCustom: 3 }, "Two's complement, 3-bit binary"))!.value).toBe('101');
    await expect(rows({ value: '1ff', from: '16', width: '8', reading: 'bits' })).rejects.toThrow(/more than the 8-bit width/);
    const b = (await row({ value: '0.1' }, 'Binary'))!;
    expect(b.value).toBe('0.00011001100110011001…');
    expect(b.hint).toMatch(/0011 repeat forever/);
    expect((await row({ value: '10.625' }, 'Hexadecimal'))!.value).toBe('a.a');
    expect((await row({ value: '120', from: 'custom', fromCustom: 3, to: 7 }, 'Base 7'))!.value).toBe('21');
  });
  it('IEEE 754 bit patterns', async () => {
    expect(ieee754(1)).toMatchObject({ double: '3ff0000000000000', single: '3f800000' });
    expect(ieee754(-2.5)).toMatchObject({ double: 'c004000000000000', single: 'c0200000' });
    expect(ieee754(0.1).double).toBe('3fb999999999999a');
    expect((await row({ value: '0.1', ieee: true }, 'IEEE 754 single (32-bit)'))!.value).toBe('0x3dcccccd');
  });
});

describe('unicode inspector', () => {
  it('names every character from the full table', async () => {
    const name = await loadNames();
    expect(name(0x212b)).toBe('ANGSTROM SIGN');
    expect(name(0x1f600)).toBe('GRINNING FACE');
    expect(name(0x0416)).toBe('CYRILLIC CAPITAL LETTER ZHE');
    expect(name(0x0915)).toBe('DEVANAGARI LETTER KA');
    expect(name(0x20b9)).toBe('INDIAN RUPEE SIGN');
    expect(name(0x0a)).toBe('LINE FEED');
    expect(name(0x4e2d)).toBe('CJK UNIFIED IDEOGRAPH-4E2D');
    expect(name(0xd55c)).toBe('HANGUL SYLLABLE HAN');
    expect(name(0xe000)).toMatch(/private-use/i);
    expect(name(0xd800)).toBe('<surrogate-D800>');
  });
  it('knows scripts and every block', async () => {
    expect(['A', 'Ж', 'Ω', '中', 'あ', 'カ', '한', 'ك', 'ש', 'क', 'ก', '1', '́'].map((c) => charScript(c.codePointAt(0)!)))
      .toEqual(['Latin', 'Cyrillic', 'Greek', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Arabic', 'Hebrew', 'Devanagari', 'Thai', 'Common', 'Inherited']);
    const blocks: [number, string][] = [[0x41, 'Basic Latin'], [0x0750, 'Arabic Supplement'], [0x0d85, 'Sinhala'], [0x1200, 'Ethiopic'], [0x16a0, 'Runic'], [0x2c00, 'Glagolitic'],
      [0xa000, 'Yi Syllables'], [0xd7a3, 'Hangul Syllables'], [0xd800, 'High Surrogates'], [0xdc00, 'Low Surrogates'], [0xfe10, 'Vertical Forms'], [0x10330, 'Gothic'],
      [0x13000, 'Egyptian Hieroglyphs'], [0x1d11e, 'Musical Symbols'], [0x1f0a1, 'Playing Cards'], [0x1fa00, 'Chess Symbols'], [0x2a700, 'CJK Unified Ideographs Extension C'],
      [0x30000, 'CJK Unified Ideographs Extension G'], [0xe0001, 'Tags'], [0x10ffff, 'Supplementary Private Use Area-B'], [0x2fe0, ''], [0xe1000, '']];
    for (const [cp, name] of blocks) expect(charBlock(cp), cp.toString(16)).toBe(name);
  });
  it('gives bytes and escapes for each character', async () => {
    expect(charInfo('é')).toMatchObject({ codePoint: 'U+00E9', utf8: 'C3 A9', utf16: '00E9', html: '&eacute;', css: '\\E9', js: '\\u00E9', url: '%C3%A9', script: 'Latin', block: 'Latin-1 Supplement', category: 'Lowercase letter (Ll)' });
    expect(charInfo('😀')).toMatchObject({ utf8: 'F0 9F 98 80', utf16: 'D83D DE00', html: '&#x1F600;', css: '\\1F600', js: '\\u{1F600}', url: '%F0%9F%98%80', block: 'Emoticons' });
    expect(charInfo('€').html).toBe('&euro;');
    expect(charInfo('<').html).toBe('&lt;');
  });
  it('the entity table matches what browsers decode', async () => {
    expect(allEntities().length).toBeGreaterThan(245);
    for (const [cp, name] of allEntities()) expect(htmlDecode(`&${name};`), name).toBe(String.fromCodePoint(cp));
    expect(entityName(0x3a3)).toBe('Sigma');
    expect(entityName(0x3c2)).toBe('sigmaf');
    expect(entityName(0x3a2)).toBeUndefined();
  });
  it('splits graphemes and normalises', async () => {
    expect(graphemes('é👩‍💻🇮🇳a')).toEqual(['é', '👩‍💻', '🇮🇳', 'a']);
    const f = normalForms('é ﬁ Å');
    expect(f.map((x) => [x.form, x.same, x.text])).toEqual([['NFC', false, 'é ﬁ Å'], ['NFD', false, 'é ﬁ Å'], ['NFKC', false, 'é fi Å'], ['NFKD', false, 'é fi Å']]);
    expect(normalForms('abc').every((x) => x.same)).toBe(true);
  });
  it('summarises and warns', async () => {
    const s = Object.fromEntries(textSummary('pаypal​ ‮evil').map((r) => [r.label, r.value])); // the second letter is Cyrillic
    expect(s['Mixed look-alike scripts']).toBe('Latin + Cyrillic');
    expect(s['Invisible or control characters']).toBe('2');
    expect(s['Direction controls']).toBe('1');
    const t = Object.fromEntries(textSummary('é👩‍💻').map((r) => [r.label, r.value]));
    expect(t).toMatchObject({ 'Characters as a reader sees them': '2', 'Code points': '5', 'UTF-8 bytes': '14', 'UTF-16 code units': '7' });
  });
  it('the mode lists characters, sequences and normal forms', async () => {
    const out = await run('unicode-inspector', '\u212b👩‍💻🇮🇳é', {});
    expect(out.parts.map((p: any) => p.title)).toEqual(['Characters', 'Summary', 'Sequences', 'Normalisation']);
    expect(out.parts[0].output.rows[0].slice(0, 6)).toEqual(['\u212b', 'U+212B', 'ANGSTROM SIGN', 'Uppercase letter (Lu)', 'Latin', 'Letterlike Symbols']);
    const seq = out.parts[2].output.rows;
    expect(seq.map((r: any[]) => r[3])).toEqual(['WOMAN TECHNOLOGIST', 'FLAG: INDIA', 'LATIN SMALL LETTER E + COMBINING ACUTE ACCENT']);
    expect(out.parts[3].output.rows[0].slice(0, 3)).toEqual(['NFC', 'Composed (canonical)', 'No']);
    const uniq = await run('unicode-inspector', 'aab', { show: 'unique' });
    expect(uniq.parts[0].output.rows.map((r: any[]) => [r[0], r[13]])).toEqual([['a', 2], ['b', 1]]);
    const hidden = await run('unicode-inspector', 'a​b ', { show: 'hidden' });
    expect(hidden.parts[0].output.rows.map((r: any[]) => r[1])).toEqual(['U+200B', 'U+00A0']);
  });
});
