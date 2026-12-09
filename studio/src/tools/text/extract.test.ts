import { describe, expect, it } from 'vitest';
import { extractEmails, extractHashtags, extractMentions, extractPhones, extractUrls } from './extract';
import { extractMarkdownLinks, extractNumbers, listOutput } from './_extractRun';

describe('extractors', () => {
  it('finds email addresses', () => {
    expect(extractEmails('a.b+c@example.co.uk, <x_y@sub.example.com>; not@valid, @nope')).toEqual(['a.b+c@example.co.uk', 'x_y@sub.example.com']);
  });
  it('finds links without trailing punctuation', () => {
    expect(extractUrls('See https://example.com/a?b=1. Also (www.example.org/path), ftp://files.example.net!')).toEqual(['https://example.com/a?b=1', 'www.example.org/path', 'ftp://files.example.net']);
  });
  it('finds phone numbers and skips dates and short numbers', () => {
    expect(extractPhones('Call +44 20 7946 0958 or (415) 555-0132 or 555-0199. Not 2024-01-31, not 42, not 12345.')).toEqual(['+44 20 7946 0958', '(415) 555-0132', '555-0199']);
  });
  it('finds numbers', () => {
    expect(extractNumbers('1,204 units at 19.99, -5 and 3e8; v2')).toEqual(['1,204', '19.99', '-5', '3e8', '2']);
    expect(extractNumbers('1,204 and 7', { thousands: false })).toEqual(['1', '204', '7']);
    expect(extractNumbers('a-5 b -5', { negative: true })).toEqual(['5', '-5']);
  });
  it('lists only whole numbers when asked, skipping decimals entirely', () => {
    const s = 'Order 1,203 units at 19.99 each, 42 boxes, -7 returned, total -1203.5 and 2.5e3 or 1.5e-3.';
    expect(extractNumbers(s, { integers: true })).toEqual(['1,203', '42', '-7', '2.5e3']);
    expect(extractNumbers(s, { integers: true, negative: false })).toEqual(['1,203', '42', '7', '2.5e3']);
    expect(extractNumbers('1,203 and 1,203.75 and 12,3456', { integers: true })).toEqual(['1,203', '12', '3456']);
    expect(extractNumbers('1,203.5 and 100,200', { integers: true, thousands: false })).toEqual(['1', '100', '200']);
    // Without the option the same text still gives every number in full.
    expect(extractNumbers('19.99 and -1203.5')).toEqual(['19.99', '-1203.5']);
  });
  it('finds hashtags and mentions', () => {
    expect(extractHashtags('#launch day #2024 #v2 a#b &#39; #café')).toEqual(['#launch', '#v2', '#café']);
    expect(extractMentions('hi @maya_dev and @sam.lee. mail me@example.com')).toEqual(['@maya_dev', '@sam.lee']);
  });
  it('lists markdown links of every kind', async () => {
    const links = await extractMarkdownLinks('[a](https://a.io "T") ![img](p.png) <https://auto.io> [ref][r]\n\n[r]: https://r.io');
    expect(links.map((l) => [l.kind, l.url])).toEqual([['link', 'https://a.io'], ['image', 'p.png'], ['autolink', 'https://auto.io'], ['link', 'https://r.io']]);
    expect(links[0].title).toBe('T');
  });
  it('builds a unique, sorted list', () => {
    const o = listOutput(['b', 'A', 'a', 'b'], { unique: true, sort: true, sep: 'comma' }, 'things', true) as any;
    expect(o.parts[0].output.value).toBe('A, b');
    expect(o.parts[1].output.rows).toEqual([['b', 2], ['A', 2]]);
  });
});
