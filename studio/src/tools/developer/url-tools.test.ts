import { describe, expect, it } from 'vitest';
import { buildQuery, isTracking, isUtm, parseQuery, parseUrl, queryToObject, readPairs, stripParams, toUrl } from './url-tools';
import tool from './url-tools';

const run = (id: string, src: string, opt: Record<string, unknown> = {}) =>
  tool.modes!.find((m) => m.id === id)!.run({ input: { src }, opt, files: {}, api: {} as any, signal: new AbortController().signal }) as any;
const row = (rows: { label: string; value: string }[], label: string) => rows.find((r) => r.label === label)?.value;

describe('parseUrl', () => {
  it('breaks a URL into parts', () => {
    const rows = parseUrl('https://ada:s%40cret@api.example.com:8443/v2/users/42/avatar.png?size=large&q=caf%C3%A9+au+lait#top');
    expect(row(rows, 'Scheme')).toBe('https');
    expect(row(rows, 'Username')).toBe('ada');
    expect(row(rows, 'Password')).toBe('s@cret');
    expect(row(rows, 'Host')).toBe('api.example.com');
    expect(row(rows, 'Subdomain')).toBe('api');
    expect(row(rows, 'Port')).toBe('8443');
    expect(row(rows, 'Path')).toBe('/v2/users/42/avatar.png');
    expect(row(rows, 'File name')).toBe('avatar.png');
    expect(row(rows, '?q')).toBe('café au lait');
    expect(row(rows, 'Fragment')).toBe('top');
  });
  it('adds a scheme when missing and reports the default port', () => {
    const rows = parseUrl('example.com/a');
    expect(row(rows, 'Full URL')).toBe('https://example.com/a');
    expect(row(rows, 'Port')).toBe('443');
    expect(toUrl('localhost:3000/x').port).toBe('3000');
    expect(() => toUrl('not a url')).toThrow(/is not a URL/);
  });
});

describe('query strings', () => {
  it('parses from a URL or a bare string', () => {
    expect(parseQuery('https://x.com/p?a=1&b=two%20words&b=3&flag#h')).toEqual([['a', '1'], ['b', 'two words'], ['b', '3'], ['flag', '']]);
    expect(parseQuery('?a=1&b=x+y')).toEqual([['a', '1'], ['b', 'x y']]);
    expect(parseQuery('a=1&b=%zz')).toEqual([['a', '1'], ['b', '%zz']]);
    expect(parseQuery('https://x.com/p')).toEqual([]);
    expect(queryToObject([['a', '1'], ['t', 'x'], ['t', 'y'], ['f[]', 'only']])).toEqual({ a: '1', t: ['x', 'y'], f: ['only'] });
  });
  it('builds with correct encoding', () => {
    const pairs = readPairs('q=café au lait\npage: 2\n# note\nredirect=https://e.com/?a=1&b=2\nempty=');
    expect(pairs).toEqual([['q', 'café au lait'], ['page', '2'], ['redirect', 'https://e.com/?a=1&b=2'], ['empty', '']]);
    expect(buildQuery(pairs)).toBe('q=caf%C3%A9%20au%20lait&page=2&redirect=https%3A%2F%2Fe.com%2F%3Fa%3D1%26b%3D2&empty=');
    expect(buildQuery(pairs, { spaces: 'plus', skipEmpty: true, sort: true })).toBe('page=2&q=caf%C3%A9+au+lait&redirect=https%3A%2F%2Fe.com%2F%3Fa%3D1%26b%3D2');
  });
  it('handles arrays, JSON input and base URLs', () => {
    const p = readPairs('{"tags":["a","b"],"n":1,"o":{"x":1}}');
    expect(buildQuery(p)).toBe('tags=a&tags=b&n=1&o=%7B%22x%22%3A1%7D');
    expect(buildQuery(p.slice(0, 1), { arrays: 'brackets' })).toBe('tags[]=a&tags[]=b');
    expect(buildQuery(p.slice(0, 1), { arrays: 'index' })).toBe('tags[0]=a&tags[1]=b');
    expect(buildQuery(p.slice(0, 1), { arrays: 'comma' })).toBe('tags=a,b');
    expect(buildQuery([['a', '1']], { base: 'https://x.com/p' })).toBe('https://x.com/p?a=1');
    expect(buildQuery([['a', '1']], { base: 'https://x.com/p?z=9#top' })).toBe('https://x.com/p?z=9&a=1#top');
    expect(() => readPairs('{bad json')).toThrow(/not valid JSON/);
  });
  it('the parser mode returns a table and JSON', () => {
    const out = run('query-string-parser', 'a=1&a=2');
    expect(out.parts[0].output.rows).toEqual([['a', '1'], ['a', '2']]);
    expect(JSON.parse(out.parts[1].output.value)).toEqual({ a: ['1', '2'] });
  });
});

describe('cleaning', () => {
  const url = 'https://shop.example.com/p?color=black&utm_source=news&fbclid=abc&utm_medium=email&id=7#reviews';
  it('removes tracking but keeps everything else as written', () => {
    const r = stripParams(url, isTracking);
    expect(r.url).toBe('https://shop.example.com/p?color=black&id=7#reviews');
    expect(r.removed).toEqual([['utm_source', 'news'], ['fbclid', 'abc'], ['utm_medium', 'email']]);
    expect(stripParams('https://x.com/?gclid=1', isTracking).url).toBe('https://x.com/');
    expect(stripParams('https://x.com/a%20b?q=a+b&UTM_Source=x', isTracking).url).toBe('https://x.com/a%20b?q=a+b');
    expect(stripParams('https://x.com/#utm_source=a&keep=1', isTracking).url).toBe('https://x.com/#keep=1');
    expect(stripParams(url, isTracking, { fragment: true }).url).toBe('https://shop.example.com/p?color=black&id=7');
  });
  it('utm cleaner leaves other trackers', () => {
    expect(stripParams(url, isUtm).url).toBe('https://shop.example.com/p?color=black&fbclid=abc&id=7#reviews');
    expect(run('utm-cleaner', `${url}\nplain text`).parts[0].output.value).toBe('https://shop.example.com/p?color=black&fbclid=abc&id=7#reviews\nplain text');
  });
  it('url cleaner honours the extra and keep lists', () => {
    const out = run('url-cleaner', 'https://x.com/?ref=a&si=b&gclid=c&q=1', { extra: 'ref', keep: 'si' });
    expect(out.parts[0].output.value).toBe('https://x.com/?si=b&q=1');
    expect(out.parts[1].output.rows).toEqual([[1, 'ref', 'a'], [1, 'gclid', 'c']]);
    expect(run('url-cleaner', 'https://x.com/p?a=1&b=2#h', { all: true }).parts[0].output.value).toBe('https://x.com/p#h');
  });
});

describe('utm builder', () => {
  it('builds a campaign URL and replaces old utm values', () => {
    const out = run('utm-builder', '', { url: 'https://example.com/pricing?plan=pro&utm_source=old#faq', source: 'News Letter', medium: 'Email', campaign: 'spring', term: '', content: '', id: '', tidy: true });
    expect(out.rows[0].value).toBe('https://example.com/pricing?plan=pro&utm_source=news_letter&utm_medium=email&utm_campaign=spring#faq');
    expect(out.rows[out.rows.length - 1].value).toBe('utm_source=news_letter&utm_medium=email&utm_campaign=spring');
  });
});

import { hostToUnicode, punycodeDecode, splitHost } from './url-tools';
describe('hosts', () => {
  it('decodes internationalised names', () => {
    expect(punycodeDecode('mnchen-3ya')).toBe('münchen');
    expect(hostToUnicode('xn--mnchen-3ya.de')).toBe('münchen.de');
    expect(hostToUnicode('xn--80akhbyknj4f.xn--p1ai')).toBe('испытание.рф');
    expect(hostToUnicode('xn--fsq.com')).toBe('例.com');
    expect(hostToUnicode('example.com')).toBe('example.com');
    expect(parseUrl('https://münchen.de/x').find((r) => r.label === 'Host (Unicode)')?.value).toBe('münchen.de');
  });
  it('splits subdomain, registrable domain and suffix', () => {
    expect(splitHost('api.example.com')).toEqual({ subdomain: 'api', domain: 'example.com', suffix: 'com' });
    expect(splitHost('www.shop.example.co.uk')).toEqual({ subdomain: 'www.shop', domain: 'example.co.uk', suffix: 'co.uk' });
    expect(splitHost('example.com.au')).toEqual({ subdomain: '', domain: 'example.com.au', suffix: 'com.au' });
    expect(splitHost('co.uk')).toEqual({ subdomain: '', domain: 'co.uk', suffix: 'uk' });
    expect(splitHost('192.168.1.1')).toBeNull();
    expect(splitHost('localhost')).toBeNull();
  });
});
