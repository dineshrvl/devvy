import { describe, expect, it } from 'vitest';
import { INSTAGRAM_HASHTAG_LIMIT, PLATFORMS, smsInfo, smsLength, charCount, findHashtags, formatCaption, formatHashtags, linkAdjustedLength, preserveBreaks, splitThread, toHashtag, xLength } from './social-text';

describe('counting', () => {
  it('counts what a person sees', () => {
    expect(charCount('héllo')).toBe(5);
    expect(charCount('é')).toBe(1);
    expect(charCount('👨‍👩‍👧 ok')).toBe(4);
  });
  it('counts like X', () => {
    expect(xLength('hello world')).toBe(11);
    expect(xLength('see https://example.com/a/very/long/path?with=query&and=more')).toBe(4 + 23);
    expect(xLength('hi 👍')).toBe(5);
    expect(xLength('👨‍👩‍👧')).toBe(2);
    expect(xLength('日本語')).toBe(6);
    expect(xLength('café')).toBe(4);
  });
  it('counts links as 23 for Mastodon', () => {
    expect(linkAdjustedLength('a https://x.co b')).toBe(4 + 23);
  });
  it('counts SMS parts by encoding', () => {
    expect(smsInfo('Hello')).toMatchObject({ gsm: true, units: 5, parts: 1, perPart: 160 });
    expect(smsInfo('a'.repeat(161))).toMatchObject({ gsm: true, parts: 2, perPart: 153 });
    expect(smsInfo('price €5')).toMatchObject({ gsm: true, units: 9 });
    expect(smsInfo('hi 🌙')).toMatchObject({ gsm: false, units: 5, perPart: 70 });
    expect(smsInfo('я'.repeat(71))).toMatchObject({ gsm: false, parts: 2, perPart: 67 });
    expect(smsLength('я'.repeat(70))).toBe(160);
  });
  it('tracks the limits that changed recently', () => {
    const limit = (n: string) => PLATFORMS.find((p) => p.name === n)!.limit;
    expect(INSTAGRAM_HASHTAG_LIMIT).toBe(5);
    expect(PLATFORMS.find((p) => p.name === 'Instagram caption')!.note).toMatch(/5 hashtags/);
    expect(limit('Threads text attachment')).toBe(10000); expect(limit('Pinterest pin description')).toBe(800);
    expect(limit('Pinterest pin title')).toBe(100); expect(limit('TikTok caption')).toBe(4000);
    expect(new Set(PLATFORMS.map((p) => p.name)).size).toBe(PLATFORMS.length);
  });
  it('has the well-known limits', () => {
    const limit = (n: string) => PLATFORMS.find((p) => p.name === n)!.limit;
    expect(limit('X post')).toBe(280); expect(limit('Instagram caption')).toBe(2200);
    expect(limit('LinkedIn post')).toBe(3000); expect(limit('Bluesky post')).toBe(300); expect(limit('Threads post')).toBe(500);
  });
});

describe('hashtags', () => {
  it('finds hashtags but not anchors or numbers', () => {
    expect(findHashtags('Love #Design and #ux_2025! see example.com/#top, issue #42 #日本')).toEqual(['#Design', '#ux_2025', '#日本']);
  });
  it('formats phrases', () => {
    expect(toHashtag('content marketing')).toBe('#ContentMarketing');
    expect(toHashtag("  #don't quit ")).toBe('#DontQuit');
    expect(toHashtag('UX design')).toBe('#UXDesign');
    expect(toHashtag('SMALL BUSINESS')).toBe('#SmallBusiness');
    expect(toHashtag('iPhone tips', 'keep')).toBe('#iPhonetips');
    expect(toHashtag('Content Marketing', 'lower')).toBe('#contentmarketing');
    expect(toHashtag('2025')).toBe('');
    expect(toHashtag('!!!')).toBe('');
    expect(toHashtag('café society')).toBe('#CaféSociety');
  });
  it('dedupes, sorts and caps', () => {
    expect(formatHashtags('content marketing, Content Marketing\nux, 2025, #UX')).toEqual(['#ContentMarketing', '#Ux']);
    expect(formatHashtags('zebra apple mango')).toEqual(['#Zebra', '#Apple', '#Mango']);
    expect(formatHashtags('zebra, apple, mango', { sort: 'az', limit: 2 })).toEqual(['#Apple', '#Mango']);
    expect(formatHashtags('longer, ab, abc', { sort: 'short' })).toEqual(['#Ab', '#Abc', '#Longer']);
  });
});

describe('line breaks', () => {
  it('fills blank lines and strips trailing spaces', () => {
    expect(preserveBreaks('\n one  \r\n\r\ntwo \n\n\nthree\n\n')).toBe(' one\n⠀\ntwo\n⠀\n⠀\nthree');
    expect(preserveBreaks('a\n\n\n\nb', '.', 1)).toBe('a\n.\nb');
    expect(preserveBreaks('a\nb')).toBe('a\nb');
  });
  it('is stable when run twice', () => {
    const once = preserveBreaks('a\n\nb');
    expect(preserveBreaks(once)).toBe(once);
  });
});

describe('captions', () => {
  const src = 'Hello   world .\n\n\n\nLove #this\n\n#one #two\n#Two #three';
  it('tidies and groups hashtag lines at the end', () => {
    const r = formatCaption(src, { tags: 'end', sep: '⠀' });
    expect(r.caption).toBe('Hello world.\n⠀\nLove #this\n⠀\n#one #two #three');
    expect(r.hashtags).toEqual(['#this', '#one', '#two', '#three']);
  });
  it('can take hashtags out, cap them and add dot lines', () => {
    const out = formatCaption(src, { tags: 'separate', maxTags: 2 });
    expect(out.caption).toBe('Hello world.\n⠀\nLove #this');
    expect(out.hashtags).toEqual(['#one', '#two']);
    expect(out.removed).toBe(1);
    expect(formatCaption('Hi\n#a #b', { tags: 'end', spacer: 3, keepBreaks: false }).caption).toBe('Hi\n.\n.\n.\n#a #b');
  });
  it('can leave everything in place', () => {
    expect(formatCaption('a  b\n\n#x', { tags: 'leave', tidy: false, keepBreaks: false }).caption).toBe('a  b\n\n#x');
  });
});

describe('thread splitter', () => {
  const words = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
  it('returns short text unchanged', () => {
    expect(splitThread('Just one post.', { limit: 280 })).toEqual(['Just one post.']);
    expect(splitThread('   ', { limit: 280 })).toEqual([]);
  });
  it('keeps every post within the limit and loses no words', () => {
    for (const numbering of ['slash', 'paren', 'dot', 'none'] as const) for (const position of ['end', 'start'] as const) {
      const posts = splitThread(words, { limit: 100, numbering, position });
      expect(posts.length).toBeGreaterThan(5);
      expect(posts.every((p) => charCount(p) <= 100)).toBe(true);
      const strip = (p: string) => p.replace(position === 'end' ? /\s*\(?\d+(\/\d+\)?|\.)$/ : /^\(?\d+(\/\d+\)?|\.)\s*/, '');
      expect(posts.map((p) => (numbering === 'none' ? p : strip(p))).join(' ')).toBe(words);
    }
  });
  it('numbers posts with the total', () => {
    const posts = splitThread(words, { limit: 100, numbering: 'slash' });
    expect(posts[0].endsWith(` 1/${posts.length}`)).toBe(true);
    expect(posts[posts.length - 1].endsWith(` ${posts.length}/${posts.length}`)).toBe(true);
    expect(splitThread(words, { limit: 100, numbering: 'dot', position: 'start' })[1].startsWith('2. ')).toBe(true);
  });
  it('prefers sentence and paragraph ends', () => {
    const text = 'First sentence is here. Second sentence follows it closely. Third one is the last and it runs a little longer than the others do.';
    const posts = splitThread(text, { limit: 70, numbering: 'none' });
    expect(posts[0]).toBe('First sentence is here. Second sentence follows it closely.');
    const paras = splitThread('Short opening paragraph that stands alone.\n\nSecond paragraph begins here and carries on for a while longer.', { limit: 80, numbering: 'none' });
    expect(paras[0]).toBe('Short opening paragraph that stands alone.');
  });
  it('never splits a link and counts it as 23 on X', () => {
    const url = 'https://example.com/' + 'a'.repeat(120);
    const posts = splitThread(`${'intro words '.repeat(8)}${url} ${'more words '.repeat(10)}`, { limit: 100, numbering: 'slash', count: xLength });
    expect(posts.filter((p) => p.includes(url))).toHaveLength(1);
    expect(posts.every((p) => xLength(p) <= 100)).toBe(true);
  });
  it('cuts a single run that is longer than a post', () => {
    const posts = splitThread('x'.repeat(250), { limit: 100, numbering: 'none' });
    expect(posts.map((p) => p.length)).toEqual([100, 100, 50]);
  });
  it('rejects limits that cannot work', () => {
    expect(() => splitThread(words, { limit: 5 })).toThrow(/at least 10/);
  });
});
