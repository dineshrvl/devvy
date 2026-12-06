import { describe, expect, it } from 'vitest';
import { applyHunk, computeDiff, diffStats, inlineSpans, lineKey, normalizeJson, patchFromDiff, prepare, splitLines, summarize, unifiedPatch } from './_diff';

describe('JSON-aware diff', () => {
  it('ignores key order and formatting', () => {
    const a = '{"b":1,"a":{"y":[1,2],"x":true}}';
    const b = '{\n  "a": { "x": true, "y": [1, 2] },\n  "b": 1\n}';
    const p = prepare(a, b, { json: true });
    expect(p.error).toBeUndefined();
    expect(p.left).toBe(p.right);
    expect(normalizeJson(a)).toBe('{\n  "a": {\n    "x": true,\n    "y": [\n      1,\n      2\n    ]\n  },\n  "b": 1\n}');
  });
  it('still shows real changes, and array order matters', () => {
    const p = prepare('{"a":[1,2]}', '{"a":[2,1]}', { json: true });
    expect(p.left).not.toBe(p.right);
  });
  it('names the side that is not JSON', () => {
    expect(prepare('{"a":1}', '{oops}', { json: true }).error).toMatchObject({ side: 'Changed' });
    expect(prepare('nope', '{}', { json: true }).error!.side).toBe('Original');
    expect(prepare('', '{}', { json: true }).error).toBeUndefined();
  });
});

describe('text clean-ups and stats', () => {
  it('normalises line endings and trailing spaces', () => {
    expect(prepare('a\r\nb  \n', 'a\nb\n', { trimTrailing: true })).toEqual({ left: 'a\nb\n', right: 'a\nb\n' });
    expect(prepare('a ', 'a').left).toBe('a ');
    expect(prepare('ABC', 'abc', { ignoreCase: true }).left).toBe('abc');
  });
  it('counts changed lines', async () => {
    expect(await diffStats('a\nb\nc\n', 'a\nx\nc\nd\n')).toEqual({ added: 2, removed: 1, unchanged: 2, identical: false });
    expect(await diffStats('same\n', 'same\n')).toMatchObject({ identical: true, added: 0, removed: 0 });
  });
  it('writes a unified patch', async () => {
    const patch = await unifiedPatch('a\nb\n', 'a\nc', 'a/f.txt', 'b/f.txt');
    expect(patch).toContain('--- a/f.txt');
    expect(patch).toContain('+++ b/f.txt');
    expect(patch).toContain('@@ -1,2 +1,2 @@');
    expect(patch).toContain('-b\n+c\n');
  });
});

describe('line diff engine', () => {
  const A = 'one\ntwo\nthree\nfour\nfive\n', B = 'one\n2\nthree\nfive\nsix\nseven\n';
  it('pairs replaced lines and groups neighbouring changes', () => {
    const d = computeDiff(A, B);
    expect(d.rows.map((r) => r.kind)).toEqual(['same', 'mod', 'same', 'del', 'same', 'add', 'add']);
    expect(d.hunks.map((h) => [h.leftStart, h.leftCount, h.rightStart, h.rightCount])).toEqual([[1, 1, 1, 1], [3, 1, 3, 0], [5, 0, 4, 2]]);
    expect(d.stats).toMatchObject({ added: 3, removed: 2, modified: 1, unchanged: 3, identical: false });
    expect(computeDiff('', '').stats.identical).toBe(true);
    expect(computeDiff('a', 'a\n').stats.identical).toBe(true);
  });
  it('ignores case, whitespace and blank lines when asked', () => {
    expect(lineKey('  a   b \t', { whitespace: 'trailing' })).toBe('  a   b');
    expect(lineKey('  a   b \t', { whitespace: 'amount' })).toBe('a b');
    expect(lineKey(' A b ', { whitespace: 'all', ignoreCase: true })).toBe('ab');
    expect(computeDiff('Hello  World\n', 'hello world\n').stats.identical).toBe(false);
    expect(computeDiff('Hello  World\n', 'hello world\n', { ignoreCase: true, whitespace: 'amount' }).stats.identical).toBe(true);
    expect(computeDiff('a\tb\n', 'ab\n', { whitespace: 'all' }).stats.identical).toBe(true);
    const d = computeDiff('a\n\n\nb\nc\n', 'a\nb\n\nx\n', { ignoreBlankLines: true });
    expect(d.stats).toMatchObject({ added: 1, removed: 1, modified: 1 });
    // Every line of both sides is still shown exactly once.
    expect(d.rows.filter((r) => r.left >= 0).map((r) => r.left)).toEqual([0, 1, 2, 3, 4]);
    expect(d.rows.filter((r) => r.right >= 0).map((r) => r.right)).toEqual([0, 1, 2, 3]);
    expect(computeDiff('a\n\nb\n', 'a\nb\n', { ignoreBlankLines: true }).stats.identical).toBe(true);
  });
  it('highlights changed words or characters inside a line', () => {
    const w = inlineSpans('pick up before 6 pm', 'pick up before 5 pm', 'word');
    expect(w.left.filter((s) => s.changed).map((s) => s.text)).toEqual(['6']);
    expect(w.right.filter((s) => s.changed).map((s) => s.text)).toEqual(['5']);
    const c = inlineSpans('colour: grey', 'color: gray', 'char');
    expect(c.left.filter((s) => s.changed).map((s) => s.text)).toEqual(['u', 'e']);
    expect(c.right.filter((s) => s.changed).map((s) => s.text)).toEqual(['a']);
    expect(c.left.map((s) => s.text).join('')).toBe('colour: grey');
    expect(inlineSpans('Total Cost', 'total cost now', 'word', true).left.every((s) => !s.changed)).toBe(true);
    expect(inlineSpans('abc', 'xyz', 'word')).toEqual({ left: [{ text: 'abc', changed: true }], right: [{ text: 'xyz', changed: true }] });
    expect(inlineSpans('a b', 'a c', 'line').left).toEqual([{ text: 'a b', changed: true }]);
  });
  it('merges one change at a time in either direction', () => {
    const d = computeDiff(A, B), l = splitLines(A), r = splitLines(B);
    expect(applyHunk(l, r, d.hunks[0], 'toLeft')).toEqual(['one', '2', 'three', 'four', 'five']);
    expect(applyHunk(l, r, d.hunks[0], 'toRight')).toEqual(['one', 'two', 'three', 'five', 'six', 'seven']);
    expect(applyHunk(l, r, d.hunks[1], 'toRight')).toEqual(['one', '2', 'three', 'four', 'five', 'six', 'seven']);
    expect(applyHunk(l, r, d.hunks[2], 'toLeft')).toEqual(['one', 'two', 'three', 'four', 'five', 'six', 'seven']);
    // Accepting every change turns the original into the changed text.
    let cur = l;
    for (let n = 0; n < 5; n++) { const x = computeDiff(cur.join('\n'), B); if (x.stats.identical) break; cur = applyHunk(cur, r, x.hunks[0], 'toLeft'); }
    expect(cur).toEqual(r);
  });
  it('writes a patch that the diff package can apply', async () => {
    const { applyPatch } = await import('diff');
    const d = computeDiff(A, B);
    const patch = patchFromDiff(d, splitLines(A), splitLines(B), 'a/f', 'b/f');
    expect(patch).toContain('--- a/f\n+++ b/f\n@@ -1,5 +1,6 @@');
    expect(applyPatch(A, patch)).toBe(B);
    const far = Array.from({ length: 40 }, (_, i) => `line ${i}`);
    const far2 = far.map((x, i) => (i === 2 || i === 30 ? `${x}!` : x));
    const p2 = patchFromDiff(computeDiff(far.join('\n'), far2.join('\n')), far, far2);
    expect(p2.match(/^@@/gm)).toHaveLength(2);
    expect(applyPatch(`${far.join('\n')}\n`, p2)).toBe(`${far2.join('\n')}\n`);
    // Ignored differences stay out of the patch.
    const a = 'x\nKeep\ny\n', b = 'x\nkeep\nz\n';
    const p3 = patchFromDiff(computeDiff(a, b, { ignoreCase: true }), splitLines(a), splitLines(b));
    expect(p3).toContain(' Keep\n-y\n+z');
    expect(patchFromDiff(computeDiff('a', 'a'), ['a'], ['a'])).toBe('');
    expect(patchFromDiff(computeDiff('', 'a\n'), [], ['a'])).toContain('@@ -0,0 +1,1 @@\n+a');
  });
  it('lists removed, changed and added lines for the summary', () => {
    const s = summarize(computeDiff(A, B), splitLines(A), splitLines(B));
    expect(s.removed).toEqual([{ line: 4, text: 'four' }]);
    expect(s.changed).toEqual([{ left: 2, right: 2, before: 'two', after: '2' }]);
    expect(s.added).toEqual([{ line: 5, text: 'six' }, { line: 6, text: 'seven' }]);
  });
  it('handles a large file with scattered edits quickly', () => {
    const big = Array.from({ length: 60_000 }, (_, i) => `row ${i} ${'x'.repeat(20)}`);
    const edited = big.map((l, i) => (i % 5000 === 7 ? `${l} changed` : l));
    edited.splice(100, 3);
    const t = Date.now();
    const d = computeDiff(big.join('\n'), edited.join('\n'));
    expect(d.stats.modified).toBe(12);
    expect(d.stats.removed).toBe(15);
    expect(Date.now() - t).toBeLessThan(4000);
  });
});
