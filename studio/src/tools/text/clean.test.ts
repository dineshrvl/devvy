import { describe, expect, it } from 'vitest';
import { cleanText, stripHtml, toStraight } from './clean';
import { findReplace, toCurly } from './_cleanRun';
import { luhn, redact } from './_redact';

describe('clean and replace', () => {
  it('converts quotes both ways', () => {
    const curly = toCurly(`"It's a 'test'," she said -- twice...`, { dashes: true, ellipsis: true });
    expect(curly).toBe('“It’s a ‘test’,” she said — twice…');
    expect(toStraight(curly, { dashes: true, ellipsis: true })).toBe(`"It's a 'test'," she said -- twice...`);
    expect(toCurly("rock 'n' roll in the '90s")).toContain('’90s');
  });
  it('strips HTML and decodes entities', () => {
    expect(stripHtml('<p>Hello <b>world</b> &amp; all</p><script>x()</script><p>Next</p>')).toBe('Hello world & all\n\nNext');
    expect(stripHtml('<div>a<br>b</div>', false)).toBe('a b');
  });
  it('cleans text', () => {
    expect(cleanText('  a\u200B   b  \n\n\n c ', { invisible: true, spaces: true, trim: true, emptyLines: true })).toBe('a b\nc');
    expect(cleanText('café 😀 x', { accents: true, emoji: true, spaces: true })).toBe('cafe x');
    expect(cleanText('wrapped\nline\n\nnext', { lineBreaks: true })).toBe('wrapped line\n\nnext');
    expect(cleanText('see https://a.io/x now', { urls: true, spaces: true })).toBe('see now');
  });
  it('finds and replaces plain text and patterns', () => {
    expect(findReplace('a.b a.b', '.', '$1')).toEqual({ value: 'a$1b a$1b', count: 2 });
    expect(findReplace('Cat cat CAT', 'cat', 'dog', { caseSensitive: true })).toEqual({ value: 'Cat dog CAT', count: 1 });
    expect(findReplace('cat concat', 'cat', 'dog', { wholeWord: true }).value).toBe('dog concat');
    expect(findReplace('2024-01-31', '(\\d+)-(\\d+)-(\\d+)', '$3/$2/$1', { regex: true }).value).toBe('31/01/2024');
    expect(findReplace('a,b', ',', '\\n', { escapes: true }).value).toBe('a\nb');
    expect(() => findReplace('x', '(', '', { regex: true })).toThrow(/not a valid regular expression/);
  });
  it('checks card numbers', () => {
    expect(luhn('4111111111111111')).toBe(true);
    expect(luhn('4111111111111112')).toBe(false);
  });
  it('redacts private details', () => {
    const r = redact('Mail ada@example.com, call +1 (415) 555-0132, card 4111 1111 1111 1111, ip 10.0.0.1, ref 1234 5678 9012 3456, on 2024-01-31.', { emails: true, phones: true, cards: true, ips: true });
    expect(r.value).toContain('[EMAIL]');
    expect(r.value).toContain('[PHONE]');
    expect(r.value).toContain('card [CARD]');
    expect(r.value).toContain('ip [IP]');
    expect(r.value).toContain('2024-01-31');
    expect(r.counts).toMatchObject({ email: 1, card: 1, ip: 1 });
    expect(redact('Agent Smith has ID-42', { custom: 'smith\n/ID-\\d+/', style: 'block' }).value).toBe('Agent █████ has █████');
    expect(redact('a@b.co', { emails: true, style: 'text', replacement: 'X' }).value).toBe('X');
  });
});
