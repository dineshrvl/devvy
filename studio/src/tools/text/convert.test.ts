import { describe, expect, it } from 'vitest';
import { CHARSETS, itemsToText, parsePages, pixelsToAscii } from './convert';
import { diffStats, lineOps, unifiedDiff, wordChanges } from './_diff';

describe('image to ascii', () => {
  it('maps dark pixels to dense characters', () => {
    const px = [0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255, 0, 0, 0, 0];
    expect(pixelsToAscii(px, 2, 2, CHARSETS.standard)).toBe('@\n=');
    expect(pixelsToAscii(px, 2, 2, CHARSETS.standard, true)).toBe(' @\n+@');
    expect(pixelsToAscii(px, 4, 1, ' #')).toBe('#');
  });
});

describe('pdf to text', () => {
  it('parses page ranges', () => {
    expect(parsePages('', 3)).toEqual([1, 2, 3]);
    expect(parsePages('1-2, 5, 8-', 10)).toEqual([1, 2, 5, 8, 9, 10]);
    expect(parsePages('-2', 10)).toEqual([1, 2]);
    expect(parsePages('3-1', 10)).toEqual([1, 2, 3]);
    expect(() => parsePages('abc', 3)).toThrow(/not a page or a range/);
    expect(() => parsePages('9', 3)).toThrow(/has 3 pages/);
  });
  it('rebuilds lines from positioned text', () => {
    const item = (str: string, x: number, y: number, width: number, hasEOL = false) => ({ str, transform: [1, 0, 0, 1, x, y], width, height: 10, hasEOL });
    expect(itemsToText([item('Hello', 0, 700, 30), item('world', 35, 700, 30), item('Next line', 0, 688, 50), item('New paragraph', 0, 650, 80)])).toBe('Hello world\nNext line\n\nNew paragraph');
    expect(itemsToText([item('joined', 0, 700, 30), item('up', 30, 700, 10)])).toBe('joinedup');
  });
});

describe('text diff', () => {
  const a = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n';
  const b = 'one\ntwo\n3\nfour\nfive\nsix\nseven\neight\nnine\nten\neleven\n';
  it('counts changed lines', () => {
    expect(diffStats(a, b)).toMatchObject({ added: 2, removed: 1, unchanged: 9, identical: false });
    expect(diffStats('A  b\n', 'a b\n')).toMatchObject({ identical: false });
    expect(diffStats('A  b\n', 'a b\n', { ignoreCase: true, ignoreWhitespace: true })).toMatchObject({ identical: true, similarity: 1 });
    expect(diffStats('', '')).toMatchObject({ identical: true });
    expect(lineOps('a\nb', 'a\nc').map((o) => o.type + o.text)).toEqual([' a', '-b', '+c']);
    expect(wordChanges('the quick fox', 'the slow red fox')).toEqual({ added: 2, removed: 1 });
  });
  it('writes a standard unified diff', () => {
    expect(unifiedDiff(a, b, { nameA: 'a.txt', nameB: 'b.txt' })).toBe(
      '--- a.txt\n+++ b.txt\n@@ -1,6 +1,6 @@\n one\n two\n-three\n+3\n four\n five\n six\n@@ -8,3 +8,4 @@\n eight\n nine\n ten\n+eleven\n');
    expect(unifiedDiff('a\nb\nc\n', 'a\nc\n', { context: 0 })).toBe('--- original\n+++ changed\n@@ -2 +1,0 @@\n-b\n');
    expect(unifiedDiff('same', 'same')).toBe('');
  });
});
